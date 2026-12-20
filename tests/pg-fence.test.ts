import {
    assert,
    assertEquals,
    assertMatch,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    connectPostgres,
    type SqlClient,
} from '../api/postgres-client.ts';
import {
    ORGANIZATION_ROW_FOR_SHARE_SQL,
    ORGANIZATION_ROW_FOR_UPDATE_SQL,
    ownerTransaction,
    PostgresBackend,
    quotedIdentifier,
    statementParametersOf,
} from '../api/backend-postgres.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import { errorCodeOf } from '../api/errors-postgres.ts';
import postgres from 'postgres';
import {
    ADVISORY_LOCK_FUNCTIONS,
    LARGE_OBJECT_CREATORS,
    publicHoldings,
} from '../server/postgres-holdings.ts';
import { SEED_NONEMPTY, seedPostgres } from '../server/seed.ts';
import { SEED_HOLDINGS_FAILED } from '../server/postgres-seed.ts';
import { wipePostgres } from '../server/postgres-wipe.ts';
import { testHashPassword } from './mock-seed.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';
import {
    API_URL,
    createFencedSchema,
    createOwnerSchema,
    dropOwnerSchema,
    OWNER_URL,
    ROOT_URL,
} from './fixtures/postgres-logins.ts';
import {
    type Tx,
    VISIBLE_PAIR_COLUMNS,
    type VisiblePair,
} from '../api/db.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import { rootBind } from '../api/ledger-root.ts';
import type { StatementBind } from
    '../shared/ledger-statement.ts';
import {
    generateIdentifier,
    identifierOfUuidText,
    NIL_IDENTIFIER,
    uuidTextOfIdentifier,
} from '../shared/identifier.ts';
import { Octets } from '../shared/http-message/octets.ts';
import { statementText } from '../api/ledger-statement-sql.ts';
import { handleRequest } from '../api/api.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { apiRequest, pairIdOf } from './http-fixtures.ts';
import {
    DEV_TOKEN,
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import {
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
    PROFILE_DOCUMENT_NAME,
} from '../api/message-pair.ts';
import { ownerPairRowsOf } from './fixtures/owner-pairs.ts';
import { seedSeat } from './root-admin-fixture.ts';

// The fence's oracle, against compose's live Postgres. Group
// `seed`: the database ./bin/test postgres has seeded, and
// scratch databases for what a seed does to a fresh one.
// Group `owner`: what an owner verb creates belongs to
// fa_owner, and run as the api login it changes nothing.
// Group `platform`: the Postgres 18.7 facts the fence rests
// on, pinned on a scratch schema. Group `driver`: the
// product's own connect as the api login. Group `oracle`:
// the fence, as the api login meets it on a fenced schema.
// Group `reads`: the backend's eight reads, as the api
// login, on that schema. Group `pii`: the row policy
// through the product, as the api login, a schema a case.
// Group `profile`: the same policy over a removed profile.
// Group `member PII`: the same policy over a removed member
// PII.
// Skip when FA_POSTGRES_OWNER_URL, FA_POSTGRES_ROOT_URL, or
// FA_POSTGRES_API_URL is unset so ./bin/test validate stays
// Postgres-free.

// The race's holding client announces itself, so the probe
// below can tell a waiter it blocks from any other lock wait
// in this database.
const RACE_HOLDER = 'fa-test-race-holder';
// A cap only a hang reaches: each probe is one round trip
// and the code decides the outcome, so the bound is a count
// of probes, never a timer.
const PROBE_LIMIT = 10_000;
// A role made twice: the unique index refuses the second
// (23505) when the two raced, the existence check (42710)
// when the second began after the first committed.
const ROLE_TAKEN_CODES: ReadonlySet<string> =
    new Set(['23505', '42710']);

// The application names of the backends in this database
// waiting on a lock a backend named `holder` holds.
// pg_stat_activity decides, never elapsed time. The probe
// connects as root, which sees every role's waits.
async function lockWaitersBlockedBy(
    probe: SqlClient,
    holder: string,
): Promise<string[]> {
    const rows = await probe.query<{ application_name: string }>`
        SELECT waiter.application_name
        FROM pg_stat_activity AS waiter
        WHERE waiter.datname = current_database()
          AND waiter.wait_event_type = 'Lock'
          AND EXISTS (
              SELECT 1 FROM pg_stat_activity AS holding
              WHERE holding.pid = ANY (
                  pg_blocking_pids(waiter.pid)
              )
                AND holding.application_name = ${holder}
          )
    `;
    return rows.map((row) => row.application_name);
}

function urlNamed(url: string, application: string): string {
    const parsed = new URL(url);
    parsed.searchParams.set('application_name', application);
    return parsed.href;
}

function urlAs(
    url: string,
    user: string,
    password: string,
): string {
    const parsed = new URL(url);
    parsed.username = user;
    parsed.password = password;
    return parsed.href;
}

function randomHex(): string {
    return Array.from(
        crypto.getRandomValues(new Uint8Array(16)),
        (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
}

async function faRoleCount(sql: SqlClient): Promise<number> {
    const rows = await sql.query<{ count: number }>`
        SELECT count(*)::int AS count FROM pg_roles
        WHERE starts_with(rolname, 'fa_')
    `;
    return rows[0]!.count;
}

function urlOnDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = '/' + database;
    return parsed.href;
}

// The database's ACL as text: null while it holds the
// defaults, which no GRANT or REVOKE has yet written down.
async function databaseAcl(
    root: SqlClient,
    database: string,
): Promise<string | null> {
    const rows = await root.query<{ acl: string | null }>`
        SELECT datacl::text AS acl FROM pg_database
        WHERE datname = ${database}
    `;
    return rows[0]!.acl;
}

interface DatabaseRights {
    readonly connect: boolean;
    readonly temporary: boolean;
}

async function publicDatabaseRights(
    root: SqlClient,
    database: string,
): Promise<DatabaseRights> {
    const rows = await root.query<DatabaseRights>`
        SELECT
            has_database_privilege('public', ${database},
                'CONNECT') AS connect,
            has_database_privilege('public', ${database},
                'TEMPORARY') AS temporary
    `;
    return rows[0]!;
}

// A bootstrap seed through the product's own backend, its
// credentials written nowhere.
async function seedBootstrap(sql: SqlClient): Promise<void> {
    const adapter = new BackedDbAdapter(
        new PostgresBackend(sql),
        async () => {},
    );
    await seedPostgres(sql, adapter, 'bootstrap', {
        hashPassword: testHashPassword,
        write: () => {},
    });
}

function scratchSchemaName(suffix: string): string {
    const base = Deno.env.get('FA_SCHEMA_NAME')
        ?? (
            'fa_test_'
            + String(Date.now())
            + '_'
            + String(Deno.pid)
        );
    return base + suffix;
}

function urlWithSearchPath(url: string, schema: string): string {
    const parsed = new URL(url);
    parsed.searchParams.set('search_path', schema);
    return parsed.href;
}

// The scratch the platform group reads: fa_api may read the
// id column and insert, and may lock a row only through the
// owner's SECURITY DEFINER function.
const SCRATCH_SQL = `
    CREATE TABLE fa_scratch (id int PRIMARY KEY, v text);
    INSERT INTO fa_scratch (id, v) VALUES (1, 'one'), (2, 'two');
    GRANT SELECT (id), INSERT ON fa_scratch TO fa_api;
    CREATE FUNCTION fa_scratch_lock(i int) RETURNS SETOF int
        LANGUAGE sql VOLATILE SECURITY DEFINER
        SET search_path FROM CURRENT
        AS $$ SELECT id FROM fa_scratch WHERE id = $1 FOR SHARE $$;
    REVOKE EXECUTE ON FUNCTION fa_scratch_lock(int) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION fa_scratch_lock(int) TO fa_api;
`;

const SCRATCH_LOCK_NOWAIT_SQL =
    'SELECT id FROM fa_scratch WHERE id = 1 FOR UPDATE NOWAIT';

const PLPGSQL_FUNCTION_SQL =
    'CREATE FUNCTION fa_scratch_pl() RETURNS int'
    + ' LANGUAGE plpgsql AS $$ BEGIN RETURN 1; END $$';

if (OWNER_URL === undefined || OWNER_URL === ''
    || ROOT_URL === undefined || ROOT_URL === ''
    || API_URL === undefined || API_URL === '') {
    Deno.test(
        'pg-fence skipped without the owner, root, and api URLs',
        { ignore: true }, // a login's URL is unset
        () => {},
    );
} else {
    // Local consts keep their narrowing inside closures;
    // imports do not.
    const ownerUrl = OWNER_URL;
    const rootUrl = ROOT_URL;
    const apiUrl = API_URL;

    Deno.test('seed: a foreign login cannot connect',
    async () => {
        const root = connectPostgres(rootUrl);
        const login = 'fa_test_foreign_' + String(Deno.pid);
        const password = randomHex();
        try {
            await root.unsafe(
                'CREATE ROLE ' + login
                + " LOGIN PASSWORD '" + password + "'",
            );
            const foreign = connectPostgres(
                urlAs(rootUrl, login, password),
            );
            try {
                const error = await assertRejects(
                    () => foreign.query`SELECT 1`,
                );
                assertStrictEquals(errorCodeOf(error), '42501');
            } finally {
                await foreign.end();
            }
        } finally {
            await root.unsafe('DROP ROLE IF EXISTS ' + login);
            await root.end();
        }
    });

    Deno.test('seed: publicHoldings names a re-granted right',
    async () => {
        const owner = connectPostgres(ownerUrl);
        const root = connectPostgres(rootUrl);
        try {
            assertEquals(await publicHoldings(owner), []);
            await root.unsafe(
                'GRANT USAGE ON LANGUAGE plpgsql TO PUBLIC',
            );
            assertEquals(await publicHoldings(owner), ['plpgsql']);
        } finally {
            await root.unsafe(
                'REVOKE USAGE ON LANGUAGE plpgsql FROM PUBLIC',
            );
            await root.end();
            await owner.end();
        }
    });

    // Two owner transactions create one role. The first holds
    // its transaction open; the second's CREATE waits on it,
    // as the probe sees; the first commits, and the second
    // is refused and rolls back. A scratch role stands in
    // for fa_api, which this file never drops.
    Deno.test('seed: a racing role creation waits, then fails',
    async () => {
        const role = 'fa_test_race_' + String(Deno.pid);
        const create = 'CREATE ROLE ' + role + ' NOLOGIN';
        const holder = connectPostgres(
            urlNamed(ownerUrl, RACE_HOLDER),
        );
        const racer = connectPostgres(ownerUrl);
        const root = connectPostgres(rootUrl);
        const created = Promise.withResolvers<void>();
        const released = Promise.withResolvers<void>();
        const first = ownerTransaction(holder, async (tx) => {
            await tx.unsafe(create);
            created.resolve();
            await released.promise;
        });
        let second: Promise<unknown> = Promise.resolve();
        try {
            // The first's own refusal ends the wait, too.
            await Promise.race([created.promise, first]);
            let settled = false;
            second = ownerTransaction(
                racer, (tx) => tx.unsafe(create),
            );
            second.then(
                () => {
                    settled = true;
                },
                () => {
                    settled = true;
                },
            );
            let blocked = false;
            let probes = 0;
            while (!settled && !blocked) {
                if (probes === PROBE_LIMIT) {
                    throw new Error(
                        'the racing CREATE ROLE neither settled'
                        + ' nor waited on the holder within '
                        + String(PROBE_LIMIT) + ' probes',
                    );
                }
                probes += 1;
                blocked = (
                    await lockWaitersBlockedBy(root, RACE_HOLDER)
                ).length > 0;
            }
            assert(blocked, 'the racing CREATE ROLE did not wait');
            released.resolve();
            await first;
            const error = await assertRejects(() => second);
            const code = String(errorCodeOf(error));
            assert(
                ROLE_TAKEN_CODES.has(code),
                'unexpected code ' + code,
            );
        } finally {
            released.resolve();
            await Promise.allSettled([first, second]);
            await root.unsafe('DROP ROLE IF EXISTS ' + role);
            await root.end();
            await racer.end();
            await holder.end();
        }
    });

    // A seed case that needs a fresh database gets one root
    // makes for fa_owner and drops, whatever the case's
    // outcome, so the cluster is left as it was.
    const seedDatabase = 'fa_test_seed_' + String(Deno.pid);
    const quotedSeedDatabase = quotedIdentifier(seedDatabase);

    async function withSeedDatabase(
        fn: (root: SqlClient, ownerOnSeed: string) => Promise<void>,
    ): Promise<void> {
        const root = connectPostgres(rootUrl);
        try {
            await root.unsafe(
                'CREATE DATABASE ' + quotedSeedDatabase
                + ' OWNER fa_owner',
            );
            try {
                await fn(root, urlOnDatabase(ownerUrl, seedDatabase));
            } finally {
                await root.unsafe(
                    'DROP DATABASE IF EXISTS ' + quotedSeedDatabase
                    + ' WITH (FORCE)',
                );
            }
        } finally {
            await root.end();
        }
    }

    Deno.test('seed: role and database grants roll back with it',
    async () => {
        const role = 'fa_test_rollback_' + String(Deno.pid);
        await withSeedDatabase(async (root, ownerOnSeed) => {
            const owner = connectPostgres(ownerOnSeed);
            try {
                const before = await databaseAcl(root, seedDatabase);
                assertStrictEquals(before, null);
                await assertRejects(
                    () => ownerTransaction(owner, async (tx) => {
                        await tx.unsafe(
                            'CREATE ROLE ' + role + ' NOLOGIN',
                        );
                        await tx.unsafe(
                            'REVOKE CONNECT, TEMPORARY ON DATABASE '
                            + quotedSeedDatabase + ' FROM PUBLIC',
                        );
                        await tx.unsafe(
                            'GRANT CONNECT ON DATABASE '
                            + quotedSeedDatabase + ' TO fa_api',
                        );
                        throw new Error('the seed failed');
                    }),
                    Error,
                    'the seed failed',
                );
                const found = await root.query<{ absent: boolean }>`
                    SELECT to_regrole(${role}) IS NULL AS absent
                `;
                assertStrictEquals(found[0]?.absent, true);
                assertEquals(
                    await publicDatabaseRights(root, seedDatabase),
                    { connect: true, temporary: true },
                );
                assertStrictEquals(
                    await databaseAcl(root, seedDatabase), before,
                );
            } finally {
                await owner.end();
                await root.unsafe('DROP ROLE IF EXISTS ' + role);
            }
        });
    });

    Deno.test('seed: a failed seed leaves the database as it was',
    async () => {
        await withSeedDatabase(async (root, ownerOnSeed) => {
            const owner = connectPostgres(ownerOnSeed);
            try {
                const before = await databaseAcl(root, seedDatabase);
                await assertRejects(
                    () => new PostgresBackend(owner).seedTransaction(
                        () => {
                            throw new Error('the seed failed');
                        },
                    ),
                    Error,
                    'the seed failed',
                );
                assertStrictEquals(
                    await databaseAcl(root, seedDatabase), before,
                );
                const table = await owner.query<{ absent: boolean }>`
                    SELECT to_regclass('fa_message_pairs') IS NULL
                        AS absent
                `;
                assertStrictEquals(table[0]?.absent, true);
            } finally {
                await owner.end();
            }
        });
    });

    // A schema public fa_owner does not own: its REVOKE and
    // GRANT are warnings that change nothing, so the seed
    // refuses, naming the right, and leaves nothing behind.
    Deno.test('seed: a reduction that did not take refuses',
    async () => {
        await withSeedDatabase(async (root, ownerOnSeed) => {
            const rootOnSeed = connectPostgres(
                urlOnDatabase(rootUrl, seedDatabase),
            );
            try {
                await rootOnSeed.unsafe(
                    'ALTER SCHEMA public OWNER TO CURRENT_USER;\n'
                    + 'GRANT CREATE ON SCHEMA public TO fa_owner;',
                );
            } finally {
                await rootOnSeed.end();
            }
            const before = await databaseAcl(root, seedDatabase);
            const run = await verbRun(
                'server/postgres-seed.ts',
                ['--bootstrap'],
                ownerOnSeed,
            );
            assertStrictEquals(run.code, 1);
            assertNamesBuild(run.records);
            assertEquals(
                run.records.map((record) => [
                    record.level, record.message, record.code,
                ]),
                [[
                    'error',
                    'PUBLIC still holds schema public USAGE;'
                    + ' refuse to seed',
                    undefined,
                ]],
            );
            assertStrictEquals(
                await databaseAcl(root, seedDatabase), before,
            );
            const owner = connectPostgres(ownerOnSeed);
            try {
                assertStrictEquals(await tableAbsent(owner), true);
            } finally {
                await owner.end();
            }
        });
    });

    Deno.test('seed: seed reduces the database and the schema',
    async () => {
        await withSeedDatabase(async (root, ownerOnSeed) => {
            const owner = connectPostgres(ownerOnSeed);
            try {
                await seedBootstrap(owner);
                const found = await owner.query<{ absent: boolean }>`
                    SELECT to_regrole('fa_api') IS NULL AS absent
                `;
                assertStrictEquals(found[0]?.absent, false);
                assertEquals(
                    await publicDatabaseRights(root, seedDatabase),
                    { connect: false, temporary: false },
                );
                const entries = await root.query<{ count: number }>`
                    SELECT count(*)::int AS count
                    FROM pg_database AS d,
                        aclexplode(d.datacl) AS entry
                    WHERE d.datname = ${seedDatabase}
                      AND entry.grantee = 'fa_api'::regrole
                      AND entry.privilege_type = 'CONNECT'
                `;
                assertStrictEquals(entries[0]?.count, 1);
                assertEquals([...await owner.query`
                    SELECT
                        has_schema_privilege('public', 'public',
                            'USAGE') AS public_usage,
                        has_schema_privilege('public', 'public',
                            'CREATE') AS public_create,
                        has_schema_privilege('fa_api', 'public',
                            'USAGE') AS api_usage
                `], [{
                    public_usage: false,
                    public_create: false,
                    api_usage: true,
                }]);
            } finally {
                await owner.end();
            }
        });
    });

    Deno.test('seed: a seed after a wipe creates no role',
    async () => {
        await withSeedDatabase(async (root, ownerOnSeed) => {
            const owner = connectPostgres(ownerOnSeed);
            try {
                const before = await faRoleCount(root);
                await wipePostgres(owner);
                await seedBootstrap(owner);
                assertStrictEquals(await faRoleCount(root), before);
                // The schema the wipe made anew is reduced, too.
                assertEquals([...await owner.query`
                    SELECT
                        has_schema_privilege('public', 'public',
                            'USAGE') AS public_usage,
                        has_schema_privilege('public', 'public',
                            'CREATE') AS public_create
                `], [{ public_usage: false, public_create: false }]);
            } finally {
                await owner.end();
            }
        });
    });

    Deno.test('seed: seed reports what PUBLIC still holds',
    async () => {
        await withSeedDatabase(async (_root, ownerOnSeed) => {
            const seeded = await new Deno.Command(Deno.execPath(), {
                args: [
                    'run', '--frozen', '--allow-net', '--allow-env',
                    'server/postgres-seed.ts', '--bootstrap',
                ],
                // The program is an expression, so it is
                // handed /dev/null for the result cache's
                // root and for the timer's ledger
                // (tests/sha-result-cache-isolation.test.ts).
                env: {
                    FA_POSTGRES_OWNER_URL: ownerOnSeed,
                    FA_GIT_SHA: TEST_GIT_SHA,
                    FA_SHA_RESULT_CACHE_ROOT: '/dev/null',
                    FA_TOOL_DURATIONS_PATH: '/dev/null',
                },
                stdout: 'null',
                stderr: 'piped',
            }).output();
            const stderr = new TextDecoder().decode(seeded.stderr);
            assert(seeded.success, stderr);
            const records = stderr.split('\n')
                .filter((line) => line.startsWith('{'))
                .map((line) => JSON.parse(line) as {
                    readonly level: string;
                    readonly message: string;
                    readonly gitSha?: string;
                    readonly holding?: string;
                });
            assertNamesBuild(records);
            const seededAt = records.findIndex(
                (record) => record.message === 'seeded',
            );
            assert(seededAt !== -1, stderr);
            assertEquals(
                records.slice(seededAt + 1).map((record) => [
                    record.level, record.message, record.holding,
                ]),
                [
                    ['info', 'public holds', 'plpgsql'],
                    ['info', 'public holds', 'large-objects'],
                    ['info', 'public holds', 'advisory-locks'],
                    ['info', 'public holds', 'catalog'],
                ],
            );
            assertEquals(
                records.filter((record) =>
                    record.level === 'error'
                    || record.level === 'drift'),
                [],
            );
        });
    });

    // The report reads the catalog. Without it the seed has
    // still committed, so the verb says so and succeeds.
    Deno.test('seed: a failed report after the seed says seeded',
    async () => {
        await withSeedDatabase(async (_root, ownerOnSeed) => {
            const rootOnSeed = connectPostgres(
                urlOnDatabase(rootUrl, seedDatabase),
            );
            try {
                await rootOnSeed.unsafe(
                    'REVOKE SELECT ON pg_catalog.pg_class FROM PUBLIC',
                );
            } finally {
                await rootOnSeed.end();
            }
            const run = await verbRun(
                'server/postgres-seed.ts',
                ['--bootstrap'],
                ownerOnSeed,
            );
            assertStrictEquals(run.code, 0);
            assertNamesBuild(run.records);
            assertEquals(
                run.records.map((record) => [
                    record.level, record.message, record.code,
                ]),
                [
                    ['info', 'seeded', undefined],
                    ['warn', SEED_HOLDINGS_FAILED, '42501'],
                ],
            );
            const owner = connectPostgres(ownerOnSeed);
            try {
                assertStrictEquals(await tableAbsent(owner), false);
            } finally {
                await owner.end();
            }
        });
    });

    // The seed's one `seeded` line names the root it landed:
    // its path and name, and its stored pair hash in hex.
    Deno.test('seed: the seeded line names the root it landed',
    async () => {
        await withSeedDatabase(async (_root, ownerOnSeed) => {
            const run = await verbRun(
                'server/postgres-seed.ts',
                ['--bootstrap'],
                ownerOnSeed,
            );
            assertStrictEquals(run.code, 0);
            assertNamesBuild(run.records);
            const seeded = run.records.filter(
                (record) => record.message === 'seeded',
            );
            assertStrictEquals(seeded.length, 1);
            const line = seeded[0]!;
            assertEquals(Object.keys(line).sort(), [
                'at', 'gitSha', 'level', 'message', 'mode',
                'pairHash', 'root',
            ]);
            const owner = connectPostgres(ownerOnSeed);
            let stored: readonly { pair_hash: string }[];
            try {
                stored = [...await owner.query<{ pair_hash: string }>`
                    SELECT encode(pair_hash, 'hex') AS pair_hash
                    FROM fa_message_pairs
                    WHERE path = '/migrations/'
                      AND name = '0000-root'
                `];
            } finally {
                await owner.end();
            }
            assertStrictEquals(stored.length, 1);
            assertEquals(
                [line.level, line.mode, line.root, line.pairHash],
                [
                    'info',
                    'bootstrap',
                    '/migrations/0000-root',
                    stored[0]!.pair_hash,
                ],
            );
        });
    });

    // The deploy finds the seed's root line by the lib's mark,
    // then requires the run's build and mode in it: the raw
    // bytes the seed writes must hold all three as written.
    Deno.test('seed: the raw seeded line holds the deploy\'s marks',
    async () => {
        await withSeedDatabase(async (_root, ownerOnSeed) => {
            const run = await verbRun(
                'server/postgres-seed.ts',
                ['--bootstrap'],
                ownerOnSeed,
            );
            assertStrictEquals(run.code, 0);
            const marked = run.lines.filter((line) =>
                line.includes(rootLineMark()));
            assertStrictEquals(marked.length, 1);
            for (const field of [
                `"gitSha":"${TEST_GIT_SHA}"`,
                '"mode":"bootstrap"',
            ]) {
                assert(marked[0]!.includes(field), field);
            }
        });
    });

    // A guard that stays green: a seed refused on a non-empty
    // database lands no root, so it writes no `seeded` line.
    Deno.test('seed: a non-empty database writes no seeded line',
    async () => {
        await withSeedDatabase(async (_root, ownerOnSeed) => {
            const owner = connectPostgres(ownerOnSeed);
            try {
                await seedBootstrap(owner);
            } finally {
                await owner.end();
            }
            const run = await verbRun(
                'server/postgres-seed.ts',
                ['--bootstrap'],
                ownerOnSeed,
            );
            assertStrictEquals(run.code, 1);
            assertNamesBuild(run.records);
            assertEquals(
                run.records.map((record) => [
                    record.level, record.message,
                ]),
                [['error', SEED_NONEMPTY]],
            );
        });
    });

    // Group `owner`. What an owner verb creates, fa_owner
    // owns; run with the api login, it changes nothing.
    // The mark bin/postgres-lib greps a seed job's log for.
    function rootLineMark(): string {
        const found = Deno.readTextFileSync('bin/postgres-lib')
            .match(/^ROOT_LINE_MARK='([^']+)'$/m);
        if (found === null) {
            throw new Error('bin/postgres-lib has no ROOT_LINE_MARK');
        }
        return found[1]!;
    }

    async function verbRun(
        script: string,
        args: readonly string[],
        postgresUrl: string,
    ): Promise<{
        readonly code: number;
        readonly lines: readonly string[];
        readonly records: readonly {
            readonly level: string;
            readonly message: string;
            readonly gitSha?: string;
            readonly code?: string;
            readonly mode?: string;
            readonly root?: string;
            readonly pairHash?: string;
        }[];
    }> {
        const ran = await new Deno.Command(Deno.execPath(), {
            args: [
                'run', '--frozen', '--allow-net', '--allow-env',
                script, ...args,
            ],
            env: {
                FA_POSTGRES_OWNER_URL: postgresUrl,
                FA_GIT_SHA: TEST_GIT_SHA,
                FA_SHA_RESULT_CACHE_ROOT: '/dev/null',
                FA_TOOL_DURATIONS_PATH: '/dev/null',
            },
            stdout: 'null',
            stderr: 'piped',
        }).output();
        const lines = new TextDecoder().decode(ran.stderr)
            .split('\n')
            .filter((line) => line.startsWith('{'));
        const records = lines
            .map((line) => JSON.parse(line) as {
                readonly level: string;
                readonly message: string;
                readonly gitSha?: string;
                readonly code?: string;
                readonly mode?: string;
                readonly root?: string;
                readonly pairHash?: string;
            });
        return { code: ran.code, lines, records };
    }

    // Every line an owner verb writes once it has read
    // FA_GIT_SHA names the build.
    function assertNamesBuild(
        records: readonly { readonly gitSha?: string }[],
    ): void {
        assertEquals(
            records.map((record) => record.gitSha),
            records.map(() => TEST_GIT_SHA),
        );
    }

    async function tableAbsent(sql: SqlClient): Promise<boolean> {
        const rows = await sql.query<{ absent: boolean }>`
            SELECT to_regclass('fa_message_pairs') IS NULL
                AS absent
        `;
        return rows[0]!.absent;
    }

    Deno.test('owner: a seeded table belongs to fa_owner',
    async () => {
        const ownerSchema = scratchSchemaName('_owner');
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, ownerSchema),
        );
        try {
            await createOwnerSchema(owner, ownerSchema);
            await seedPostgres(
                owner,
                new BackedDbAdapter(
                    new PostgresBackend(owner),
                    async () => {},
                ),
                'mock-data',
                { hashPassword: testHashPassword, write: () => {} },
            );
            assertEquals([...await owner.query`
                SELECT tableowner FROM pg_tables
                WHERE tablename = 'fa_message_pairs'
                  AND schemaname = current_schema()
            `], [{ tableowner: 'fa_owner' }]);
        } finally {
            try {
                await dropOwnerSchema(owner, ownerSchema);
            } finally {
                await owner.end();
            }
        }
    });

    Deno.test('owner: seed as the api login changes nothing',
    async () => {
        await withSeedDatabase(async (_root, ownerOnSeed) => {
            const run = await verbRun(
                'server/postgres-seed.ts',
                ['--bootstrap'],
                urlOnDatabase(apiUrl, seedDatabase),
            );
            assertStrictEquals(run.code, 1);
            assertNamesBuild(run.records);
            assertEquals(
                run.records.map((record) => [
                    record.level, record.message, record.code,
                ]),
                [['error', 'seed failed', '42501']],
            );
            const owner = connectPostgres(ownerOnSeed);
            try {
                assertStrictEquals(await tableAbsent(owner), true);
            } finally {
                await owner.end();
            }
        });
    });

    Deno.test('owner: wipe as the api login fails',
    async () => {
        await withSeedDatabase(async (_root, ownerOnSeed) => {
            const run = await verbRun(
                'server/postgres-wipe.ts',
                [],
                urlOnDatabase(apiUrl, seedDatabase),
            );
            assertStrictEquals(run.code, 1);
            assertNamesBuild(run.records);
            assertEquals(
                run.records.map((record) => [
                    record.level, record.message, record.code,
                ]),
                [['error', 'wipe failed', '42501']],
            );
            const owner = connectPostgres(ownerOnSeed);
            try {
                assertEquals([...await owner.query`
                    SELECT to_regnamespace('public') IS NOT NULL
                        AS present
                `], [{ present: true }]);
            } finally {
                await owner.end();
            }
        });
    });

    // Group `platform`. One scratch schema the owner makes
    // and drops; each case opens and ends its own clients.
    const schema = scratchSchemaName('_platform');

    // The api login, without the driver's type lookup at
    // connect: that lookup reads the catalogs the superuser
    // step revoked.
    function connectApi(): postgres.Sql {
        return postgres(urlWithSearchPath(apiUrl, schema), {
            max: 1,
            fetch_types: false,
        });
    }

    // These hooks serve two groups: the platform group's
    // scratch schema, and the oracle group's rows, which
    // landOracleRows lands in oracleSchema (declared with
    // the oracle group, below). afterAll drops both.
    Deno.test.beforeAll(async () => {
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, schema),
        );
        try {
            await createFencedSchema(owner, schema);
            await ownerTransaction(
                owner, (tx) => tx.unsafe(SCRATCH_SQL),
            );
        } finally {
            await owner.end();
        }
        await landOracleRows();
    });

    Deno.test.afterAll(async () => {
        const owner = connectPostgres(ownerUrl);
        try {
            try {
                await dropOwnerSchema(owner, schema);
            } finally {
                await dropOwnerSchema(owner, oracleSchema);
            }
        } finally {
            await owner.end();
        }
    });

    // The read admitted first, on the same client, so the
    // refusals below are the lock's, never the login's.
    Deno.test('platform: a row lock as api needs UPDATE',
    async () => {
        const api = connectApi();
        try {
            assertEquals(
                [...await api`SELECT id FROM fa_scratch WHERE id = 1`],
                [{ id: 1 }],
            );
            const share = await assertRejects(() => api`
                SELECT id FROM fa_scratch WHERE id = 1 FOR SHARE
            `);
            assertStrictEquals(errorCodeOf(share), '42501');
            assertMatch(String(share), /table fa_scratch/);
            const update = await assertRejects(() => api`
                SELECT id FROM fa_scratch WHERE id = 1 FOR UPDATE
            `);
            assertStrictEquals(errorCodeOf(update), '42501');
            assertMatch(String(update), /table fa_scratch/);
        } finally {
            await api.end();
        }
    });

    // The definer's FOR SHARE belongs to the caller's
    // transaction, so it holds until the api commits.
    Deno.test('platform: a definer lock outlives its call',
    async () => {
        const api = connectApi();
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, schema),
        );
        const taken = Promise.withResolvers<void>();
        const released = Promise.withResolvers<void>();
        const holding = api.begin(async (tx) => {
            await tx`SELECT fa_scratch_lock(1)`;
            taken.resolve();
            await released.promise;
        });
        try {
            // The holder's own refusal ends the wait, too.
            await Promise.race([taken.promise, holding]);
            const error = await assertRejects(
                () => ownerTransaction(
                    owner,
                    (tx) => tx.unsafe(SCRATCH_LOCK_NOWAIT_SQL),
                ),
            );
            assertStrictEquals(errorCodeOf(error), '55P03');
            released.resolve();
            await holding;
            const rows = await ownerTransaction(
                owner,
                (tx) => tx.unsafe(SCRATCH_LOCK_NOWAIT_SQL),
            );
            assertEquals([...rows], [{ id: 1 }]);
        } finally {
            released.resolve();
            await Promise.allSettled([holding]);
            await owner.end();
            await api.end();
        }
    });

    Deno.test('platform: api runs boot reads, not catalog reads',
    async () => {
        const api = connectApi();
        try {
            // postgres.js rows carry result metadata; spread
            // compares the rows alone.
            assertEquals(
                [...await api`SELECT to_regclass('pairs') AS found`],
                [{ found: null }],
            );
            // A real lookup, not a blinded one: the scratch
            // table is found.
            assertEquals(
                [...await api`
                    SELECT to_regclass('fa_scratch')::text AS found
                `],
                [{ found: 'fa_scratch' }],
            );
            assertEquals(
                [...await api`SHOW server_encoding`],
                [{ server_encoding: 'UTF8' }],
            );
            const error = await assertRejects(() => api`
                SELECT relname FROM pg_class LIMIT 1
            `);
            assertStrictEquals(errorCodeOf(error), '42501');
        } finally {
            await api.end();
        }
    });

    Deno.test('platform: PUBLIC holds no lo_create, no plpgsql',
    async () => {
        const root = connectPostgres(rootUrl);
        try {
            assertEquals([...await root.query`
                SELECT
                    has_function_privilege(
                        'public', 'lo_create(oid)', 'EXECUTE'
                    ) AS lo_create,
                    has_language_privilege(
                        'public', 'plpgsql', 'USAGE'
                    ) AS plpgsql
            `], [{ lo_create: false, plpgsql: false }]);
        } finally {
            await root.end();
        }
    });

    // COLLATE "C" orders by byte, as JavaScript's default
    // sort orders ASCII; the database's collation need not.
    Deno.test('platform: the revoked lists match the catalog',
    async () => {
        const root = connectPostgres(rootUrl);
        try {
            const creators = await root.query<{ name: string }>`
                SELECT oid::regprocedure::text AS name
                FROM pg_proc
                WHERE proname IN (
                    'lo_creat', 'lo_create',
                    'lo_from_bytea', 'lo_import'
                )
                ORDER BY oid::regprocedure::text COLLATE "C"
            `;
            assertEquals(
                creators.map((row) => row.name),
                [...LARGE_OBJECT_CREATORS].sort(),
            );
            const locks = await root.query<{ name: string }>`
                SELECT oid::regprocedure::text AS name
                FROM pg_proc
                WHERE proname LIKE 'pg\\_%advisory\\_%'
                ORDER BY oid::regprocedure::text COLLATE "C"
            `;
            assertEquals(
                locks.map((row) => row.name),
                [...ADVISORY_LOCK_FUNCTIONS].sort(),
            );
            assertStrictEquals(locks.length, 21);
        } finally {
            await root.end();
        }
    });

    // The read admitted first, on the same client, so each
    // refusal below is its function's or language's.
    Deno.test('platform: api has no large objects, locks, or DO',
    async () => {
        const api = connectApi();
        try {
            assertEquals(
                [...await api`SELECT id FROM fa_scratch WHERE id = 1`],
                [{ id: 1 }],
            );
            const largeObject = await assertRejects(
                () => api`SELECT lo_create(0)`,
            );
            assertStrictEquals(errorCodeOf(largeObject), '42501');
            assertMatch(
                String(largeObject), /function lo_create/,
            );
            const advisory = await assertRejects(
                () => api`SELECT pg_advisory_lock(1)`,
            );
            assertStrictEquals(errorCodeOf(advisory), '42501');
            assertMatch(
                String(advisory), /function pg_advisory_lock/,
            );
            const anonymous = await assertRejects(
                () => api.unsafe('DO $$ BEGIN END $$'),
            );
            assertStrictEquals(errorCodeOf(anonymous), '42501');
            assertMatch(String(anonymous), /language plpgsql/);
        } finally {
            await api.end();
        }
    });

    Deno.test('platform: the owner creates a plpgsql function',
    async () => {
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, schema),
        );
        try {
            await ownerTransaction(owner, async (tx) => {
                await tx.unsafe(PLPGSQL_FUNCTION_SQL);
                await tx.unsafe('DROP FUNCTION fa_scratch_pl()');
            });
        } finally {
            await owner.end();
        }
    });

    // Why the superuser step grants plpgsql back to fa_owner:
    // without it the owner's CREATE is refused. The throw
    // after the CREATE rolls back whichever way it goes, so
    // the revoke never commits.
    Deno.test('platform: without plpgsql the owner is refused',
    async () => {
        const root = connectPostgres(
            urlWithSearchPath(rootUrl, schema),
        );
        try {
            const error = await assertRejects(() => root.begin(
                async (tx) => {
                    await tx.unsafe(
                        'REVOKE USAGE ON LANGUAGE plpgsql'
                        + ' FROM fa_owner',
                    );
                    await tx.unsafe('SET LOCAL ROLE fa_owner');
                    await tx.unsafe(PLPGSQL_FUNCTION_SQL);
                    throw new Error('the CREATE was admitted');
                },
            ));
            assertStrictEquals(errorCodeOf(error), '42501');
            assertMatch(String(error), /language plpgsql/);
        } finally {
            await root.end();
        }
    });

    // Group `driver`. The product's own connect, as the api
    // login, whose catalog reads the superuser step revoked.
    Deno.test('driver: the api login connects with the product',
    async () => {
        const api = connectPostgres(apiUrl);
        try {
            assertEquals(
                [...await api.unsafe('SELECT 1 AS up')],
                [{ up: 1 }],
            );
        } finally {
            await api.end();
        }
    });

    // Group `oracle`. The fence as the api login meets it, on
    // a fenced schema whose rows the owner lands with the
    // product's ledger statement.
    const oracleSchema = scratchSchemaName('_oracle');
    const identity = generateIdentifier();
    const credentialsPath = '/identities/' + identity
        + '/credentials/';
    const liveCredential = generateIdentifier();
    const deletedCredential = generateIdentifier();
    const rotatedCredential = generateIdentifier();
    const flow = generateIdentifier();
    const organization = generateIdentifier();
    const credentialSecrets = Octets.fromLatin1(
        'authentication-info: secret="oracle"\r\n',
    ).asBytes();
    // A rotated credential's verifiers: the superseded one,
    // then its successor.
    const supersededSecrets = Octets.fromLatin1(
        'authentication-info: secret="superseded"\r\n',
    ).asBytes();
    const rotatedSecrets = Octets.fromLatin1(
        'authentication-info: secret="rotated"\r\n',
    ).asBytes();
    // The organization's genesis row, and the one pii row a
    // later DELETE leaves visible, as their uuid text.
    let genesisUuid = '';
    let piiDeleteUuid = '';

    function oracleBind(fields: {
        readonly path: string;
        readonly name: string;
        readonly method: string;
        readonly body: string;
        readonly secrets: Uint8Array;
    }): StatementBind {
        return {
            ...rootBind(generateIdentifier()),
            id: generateIdentifier(),
            path: fields.path,
            name: fields.name,
            method: fields.method,
            responsePrefix: Octets.fromLatin1(
                'HTTP/1.1 200 \r\n'
                + 'content-type: application/json\r\n'
                + 'request-id: ' + generateIdentifier() + '\r\n'
                + 'date: ',
            ).asBytes(),
            responseSuffix: Octets.fromLatin1(
                '\r\n\r\n' + fields.body,
            ).asBytes(),
            responseSecrets: fields.secrets,
        };
    }

    // One blind statement through the product's backend; the
    // bind's id as uuid text once it has landed.
    async function land(
        sql: SqlClient,
        bind: StatementBind,
    ): Promise<string> {
        const answers = await new PostgresBackend(sql)
            .executeLedger('blind', [bind], undefined, undefined);
        assertStrictEquals(answers[0]?.inserted, true);
        return uuidTextOfIdentifier(bind.id);
    }

    async function landOracleRows(): Promise<void> {
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, oracleSchema),
        );
        const none = new Uint8Array(0);
        try {
            await createFencedSchema(owner, oracleSchema);
            const backend = new PostgresBackend(owner);
            await backend.ensureTable();
            await land(owner, oracleBind({
                path: credentialsPath, name: liveCredential,
                method: 'PUT', body: '{"live":true}',
                secrets: credentialSecrets,
            }));
            await land(owner, oracleBind({
                path: credentialsPath, name: deletedCredential,
                method: 'PUT', body: '{"live":true}',
                secrets: credentialSecrets,
            }));
            await land(owner, oracleBind({
                path: credentialsPath, name: deletedCredential,
                method: 'DELETE', body: '{}', secrets: none,
            }));
            await land(owner, oracleBind({
                path: credentialsPath, name: rotatedCredential,
                method: 'PUT', body: '{"version":1}',
                secrets: supersededSecrets,
            }));
            await land(owner, oracleBind({
                path: credentialsPath, name: rotatedCredential,
                method: 'PUT', body: '{"version":2}',
                secrets: rotatedSecrets,
            }));
            await land(owner, oracleBind({
                path: '/flows/', name: flow, method: 'PUT',
                body: '{}', secrets: credentialSecrets,
            }));
            genesisUuid = await land(owner, oracleBind({
                path: '/organizations/', name: organization,
                method: 'PUT', body: '{}', secrets: none,
            }));
            await land(owner, oracleBind({
                path: MEMBERSHIPS_PATH,
                name: membershipNameOf(organization, identity),
                method: 'PUT',
                body: JSON.stringify({
                    organization_id: organization,
                }),
                secrets: none,
            }));
            await land(owner, oracleBind({
                path: '/identities/' + identity + '/',
                name: 'pii', method: 'PUT',
                body: '{"email":"oracle@example.com"}',
                secrets: none,
            }));
            piiDeleteUuid = await land(owner, oracleBind({
                path: '/identities/' + identity + '/',
                name: 'pii', method: 'DELETE', body: '{}',
                secrets: none,
            }));
        } finally {
            await owner.end();
        }
    }

    function connectOracleApi(): SqlClient {
        return connectPostgres(
            urlWithSearchPath(apiUrl, oracleSchema),
        );
    }

    const VISIBLE_READ_SQL = 'SELECT '
        + VISIBLE_PAIR_COLUMNS.join(', ')
        + ' FROM fa_message_pairs';

    const FENCED_COLUMNS = [
        'request', 'request_salt', 'request_secrets',
        'request_secrets_hash', 'response_secrets',
        'response_secrets_hash', 'pair_hash',
    ] as const;

    // Each statement the api login is refused, and the object
    // the refusal names.
    const REFUSED: readonly (readonly [string, RegExp])[] = [
        ...FENCED_COLUMNS.map((column) => [
            'SELECT ' + column + ' FROM fa_message_pairs',
            /table fa_message_pairs/,
        ] as const),
        ['SELECT * FROM fa_message_pairs', /table fa_message_pairs/],
        [
            'INSERT INTO fa_message_pairs (id)'
            + ' VALUES (gen_random_uuid()) RETURNING request',
            /table fa_message_pairs/,
        ],
        [
            "UPDATE fa_message_pairs SET method = 'PUT'",
            /table fa_message_pairs/,
        ],
        ['DELETE FROM fa_message_pairs', /table fa_message_pairs/],
        ['TRUNCATE fa_message_pairs', /table fa_message_pairs/],
        [
            'SELECT id FROM fa_message_pairs FOR SHARE',
            /table fa_message_pairs/,
        ],
        [
            'SELECT id FROM fa_message_pairs FOR UPDATE',
            /table fa_message_pairs/,
        ],
        ['CREATE TEMP TABLE t (i int)', /temporary tables/],
        [
            'CREATE TABLE fa_x (i int)',
            new RegExp(
                'for schema '
                + oracleSchema.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                + '$',
            ),
        ],
        ['SELECT relname FROM pg_class', /table pg_class/],
        ['SELECT pg_advisory_lock(1)', /function pg_advisory_lock/],
        ['SELECT lo_create(0)', /function lo_create/],
        ['DO $$ BEGIN END $$', /language plpgsql/],
    ];

    // The read admitted first, on the same client, so each
    // refusal below is the fence's, never the login's.
    Deno.test('oracle: api reads the twelve, nothing more',
    async () => {
        const api = connectOracleApi();
        try {
            const rows = await api.unsafe<Record<string, unknown>>(
                VISIBLE_READ_SQL,
            );
            assert(rows.length > 0, 'the api login read no row');
            assertEquals(
                Object.keys(rows[0]!).sort(),
                [...VISIBLE_PAIR_COLUMNS].sort(),
            );
            for (const [statement, names] of REFUSED) {
                const error = await assertRejects(
                    () => api.unsafe(statement),
                );
                assertStrictEquals(
                    errorCodeOf(error), '42501', statement,
                );
                assertMatch(String(error), names);
            }
        } finally {
            await api.end();
        }
    });

    // The INSERT lands a PUT at the body-indexed path, so
    // both index functions run as the api login (gap 2), and
    // its RETURNING id reads the one column it names. The
    // statement runs bare: a PUT there is a roster row, and
    // the backend's roster take is not this pin's.
    Deno.test('oracle: api lands a pair with the ledger statement',
    async () => {
        const api = connectOracleApi();
        const bind = oracleBind({
            path: '/invitations/', name: generateIdentifier(),
            method: 'PUT', body: '{"email":"x@example.com"}',
            secrets: new Uint8Array(0),
        });
        const landed = uuidTextOfIdentifier(bind.id);
        try {
            const answers = await api.unsafe<{
                outcome: string;
                raw_outcome: string;
            }>(statementText(1), statementParametersOf('blind', [bind]));
            assertEquals(
                answers.map((answer) => [
                    answer.outcome, answer.raw_outcome,
                ]),
                [['land', 'land']],
            );
            assertEquals(
                [...await api.query`
                    SELECT id FROM fa_message_pairs
                    WHERE id = ${landed}
                `],
                [{ id: landed }],
            );
        } finally {
            await api.end();
        }
    });

    // Boot's root-row gate
    // (docs/superpowers/specs/ledger-migrations-design.md),
    // as the api login, through the row policy.
    Deno.test('oracle: api reads the root row', async () => {
        const api = connectOracleApi();
        try {
            assertEquals([...await api.query`
                SELECT id, path, name FROM fa_message_pairs
                WHERE path = '/migrations/' AND name = '0000-root'
            `], [{
                id: uuidTextOfIdentifier(NIL_IDENTIFIER),
                path: '/migrations/',
                name: '0000-root',
            }]);
        } finally {
            await api.end();
        }
    });

    // The api's lock, taken through the owner's function,
    // holds until the api commits: until then the owner's
    // NOWAIT on the genesis row is refused.
    async function assertLockOutlivesCall(
        lockSql: string,
    ): Promise<void> {
        const api = connectOracleApi();
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, oracleSchema),
        );
        const nowait = 'SELECT id FROM fa_message_pairs'
            + ' WHERE id = $1 FOR UPDATE NOWAIT';
        const taken = Promise.withResolvers<void>();
        const released = Promise.withResolvers<void>();
        const holding = api.begin(async (tx) => {
            const rows = await tx.unsafe(lockSql, [organization]);
            assertEquals([...rows], [{ id: genesisUuid }]);
            taken.resolve();
            await released.promise;
        });
        try {
            // The holder's own refusal ends the wait, too.
            await Promise.race([taken.promise, holding]);
            const error = await assertRejects(
                () => ownerTransaction(
                    owner, (tx) => tx.unsafe(nowait, [genesisUuid]),
                ),
            );
            assertStrictEquals(errorCodeOf(error), '55P03');
            released.resolve();
            await holding;
            const rows = await ownerTransaction(
                owner, (tx) => tx.unsafe(nowait, [genesisUuid]),
            );
            assertEquals([...rows], [{ id: genesisUuid }]);
        } finally {
            released.resolve();
            await Promise.allSettled([holding]);
            await owner.end();
            await api.end();
        }
    }

    Deno.test('oracle: api shares the organization row',
    async () => {
        await assertLockOutlivesCall(ORGANIZATION_ROW_FOR_SHARE_SQL);
    });

    Deno.test('oracle: api takes the organization row',
    async () => {
        await assertLockOutlivesCall(ORGANIZATION_ROW_FOR_UPDATE_SQL);
    });

    // The identity-creation hold, as the api login calls it,
    // and the boot gate's read of the row it locks.
    const CREATION_HOLD_SQL =
        'SELECT id FROM fa_identity_creation_hold() AS id';
    const ROOT_ROW_SQL = 'SELECT id FROM fa_message_pairs'
        + " WHERE path = '/migrations/' AND name = '0000-root'";
    const rootUuid = uuidTextOfIdentifier(NIL_IDENTIFIER);

    // One api transaction that waits 200 ms at most on a
    // lock: a wait on a held lock ends as 55P03, and a
    // statement the hold does not block never meets it.
    function impatiently<R>(
        api: SqlClient,
        body: (tx: SqlClient) => Promise<R>,
    ): Promise<R> {
        return api.begin(async (tx) => {
            await tx.unsafe("SET LOCAL lock_timeout = '200ms'");
            return body(tx);
        });
    }

    // How a case takes the hold: on `api`, in a transaction
    // it keeps open until `released`, calling `taken` once
    // the hold is its own.
    type CreationHolder = (
        api: SqlClient,
        taken: () => void,
        released: Promise<void>,
    ) => Promise<void>;

    // The hold is the root row's FOR UPDATE, the caller's
    // until its transaction ends. While it is held a second
    // holder waits, and here runs out its lock timeout. The
    // root row still reads and a pair still lands: the hold
    // is one row lock, which no read and no insert takes.
    // Once the holder has committed, the second holds.
    async function assertCreationHoldOutlivesCall(
        take: CreationHolder,
    ): Promise<void> {
        const holder = connectOracleApi();
        const other = connectOracleApi();
        const hold = (): Promise<unknown[]> => impatiently(
            other,
            async (tx) => [...await tx.unsafe(CREATION_HOLD_SQL)],
        );
        const taken = Promise.withResolvers<void>();
        const released = Promise.withResolvers<void>();
        const holding = take(
            holder, () => taken.resolve(), released.promise,
        );
        try {
            // The holder's own refusal ends the wait, too.
            await Promise.race([taken.promise, holding]);
            const error = await assertRejects(hold);
            assertStrictEquals(errorCodeOf(error), '55P03');
            assertEquals(
                await impatiently(
                    other,
                    async (tx) => [...await tx.unsafe(ROOT_ROW_SQL)],
                ),
                [{ id: rootUuid }],
            );
            const bind = oracleBind({
                path: '/flows/', name: generateIdentifier(),
                method: 'PUT', body: '{}',
                secrets: new Uint8Array(0),
            });
            const answers = await impatiently(
                other,
                (tx) => tx.unsafe<{ outcome: string }>(
                    statementText(1),
                    statementParametersOf('blind', [bind]),
                ),
            );
            assertEquals(
                answers.map((answer) => answer.outcome), ['land'],
            );
            released.resolve();
            await holding;
            assertEquals(await hold(), [{ id: rootUuid }]);
        } finally {
            released.resolve();
            await Promise.allSettled([holding]);
            await other.end();
            await holder.end();
        }
    }

    Deno.test('oracle: the creation hold blocks a second holder'
    + ' until commit', async () => {
        await assertCreationHoldOutlivesCall(
            (api, taken, released) => api.begin(async (tx) => {
                const rows = await tx.unsafe(CREATION_HOLD_SQL);
                assertEquals([...rows], [{ id: rootUuid }]);
                taken();
                await released;
            }),
        );
    });

    // The product's own hold, through its backend, is that
    // lock, held as long as the backend's transaction.
    Deno.test('oracle: the backend holds identity creation',
    async () => {
        await assertCreationHoldOutlivesCall(
            (api, taken, released) => new PostgresBackend(api)
                .transaction('readwrite', async (tx) => {
                    await tx.holdIdentityCreation();
                    taken();
                    await released;
                }),
        );
    });

    // A read handle opens no transaction, so a lock taken on
    // it would end with its own statement: the hold is
    // refused there, as the organization hold is.
    Deno.test('oracle: the backend refuses the hold on a read',
    async () => {
        const api = connectOracleApi();
        const backend = new PostgresBackend(api);
        try {
            const organizationRefusal = await assertRejects(
                () => backend.read(
                    (tx) => tx.holdOrganization(organization),
                ),
                Error,
                'readonly transaction',
            );
            await assertRejects(
                () => backend.read((tx) => tx.holdIdentityCreation()),
                Error,
                organizationRefusal.message,
            );
        } finally {
            await api.end();
        }
    });

    Deno.test('oracle: api reads only a live credential secret',
    async () => {
        const api = connectOracleApi();
        const secretsAt = async (
            path: string,
            name: string,
        ): Promise<unknown> => {
            const rows = await api.unsafe<{ secrets: unknown }>(
                'SELECT fa_credential_secrets($1, $2) AS secrets',
                [path, name],
            );
            return rows[0]!.secrets;
        };
        try {
            const live = await secretsAt(
                credentialsPath, liveCredential,
            );
            assert(live instanceof Uint8Array);
            assertEquals(new Uint8Array(live), credentialSecrets);
            assertStrictEquals(await secretsAt('/flows/', flow), null);
            assertStrictEquals(
                await secretsAt(credentialsPath, deletedCredential),
                null,
            );
            // The head's verifier, never the one it superseded.
            const rotated = await secretsAt(
                credentialsPath, rotatedCredential,
            );
            assert(rotated instanceof Uint8Array);
            assertEquals(new Uint8Array(rotated), rotatedSecrets);
        } finally {
            await api.end();
        }
    });

    // The SELECT policy reads fa_erasure_deletes as the api
    // login: the DELETE stays, the PUT before it is hidden.
    // The read needs SELECT on the view, which shows the api
    // login a path, a name, and a stamp, nothing more.
    Deno.test('oracle: the policy reads its view', async () => {
        const api = connectOracleApi();
        try {
            assertEquals([...await api.query`
                SELECT id FROM fa_message_pairs WHERE name = 'pii'
            `], [{ id: piiDeleteUuid }]);
            const deletes = await api.query<Record<string, unknown>>`
                SELECT * FROM fa_erasure_deletes
            `;
            assertEquals(
                deletes.map((row) => Object.keys(row).sort()),
                [['name', 'path', 'response_at']],
            );
            assertStrictEquals(
                deletes[0]?.path, '/identities/' + identity + '/',
            );
        } finally {
            await api.end();
        }
    });

    // Every function of ours: PUBLIC runs none, fa_api runs
    // each. The owner reads the catalog the api login cannot.
    Deno.test('oracle: fa_api, not PUBLIC, runs our functions',
    async () => {
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, oracleSchema),
        );
        try {
            const rows = await owner.query<{
                name: string;
                public: boolean;
                api: boolean;
            }>`
                SELECT p.proname AS name,
                    has_function_privilege('public', p.oid,
                        'EXECUTE') AS public,
                    has_function_privilege('fa_api', p.oid,
                        'EXECUTE') AS api
                FROM pg_proc AS p
                WHERE p.pronamespace = current_schema()::regnamespace
                ORDER BY p.proname COLLATE "C"
            `;
            assertEquals(rows.map((row) => [
                row.name, row.public, row.api,
            ]), [
                ['fa_credential_secrets', false, true],
                ['fa_identity_creation_hold', false, true],
                ['fa_imf_fixdate', false, true],
                ['fa_message_body_bytes', false, true],
                ['fa_message_body_json', false, true],
                ['fa_organization_row_for_share', false, true],
                ['fa_organization_row_for_update', false, true],
                ['fa_pair_root', false, true],
                ['fa_request_id_of', false, true],
            ]);
        } finally {
            await owner.end();
        }
    });

    // The three lock functions are declared alike: fa_owner's,
    // run with its rights, VOLATILE so every call locks,
    // LANGUAGE sql, and their search path fixed to the schema
    // they were created in.
    Deno.test('oracle: the lock functions are declared alike',
    async () => {
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, oracleSchema),
        );
        const declared = {
            owner: 'fa_owner',
            definer: true,
            volatility: 'v',
            language: 'sql',
            config: 'search_path=' + oracleSchema,
        };
        try {
            const rows = await owner.query<{
                name: string;
                owner: string;
                definer: boolean;
                volatility: string;
                language: string;
                config: string;
            }>`
                SELECT p.proname AS name,
                    pg_get_userbyid(p.proowner) AS owner,
                    p.prosecdef AS definer,
                    p.provolatile AS volatility,
                    l.lanname AS language,
                    array_to_string(p.proconfig, ',') AS config
                FROM pg_proc AS p
                JOIN pg_language AS l ON l.oid = p.prolang
                WHERE p.pronamespace = current_schema()::regnamespace
                  AND p.proname IN (
                      'fa_identity_creation_hold',
                      'fa_organization_row_for_share',
                      'fa_organization_row_for_update'
                  )
                ORDER BY p.proname COLLATE "C"
            `;
            assertEquals(rows.map((row) => ({ ...row })), [
                { name: 'fa_identity_creation_hold', ...declared },
                { name: 'fa_organization_row_for_share', ...declared },
                {
                    name: 'fa_organization_row_for_update',
                    ...declared,
                },
            ]);
        } finally {
            await owner.end();
        }
    });

    // The rights a role holds on our relations, table-wide or
    // on any column, as the owner reads the catalog.
    async function relationRights(
        owner: SqlClient,
        role: string,
    ): Promise<string[]> {
        const rows = await owner.query<{ held: string }>`
            SELECT o.relation || ' ' || p.privilege AS held
            FROM unnest(ARRAY[
                'fa_message_pairs', 'fa_erasure_deletes'
            ]) AS o(relation)
            CROSS JOIN unnest(ARRAY[
                'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
                'REFERENCES', 'TRIGGER', 'MAINTAIN'
            ]) AS p(privilege)
            WHERE has_table_privilege(
                    ${role}::name, o.relation, p.privilege
                )
               OR (
                    p.privilege IN (
                        'SELECT', 'INSERT', 'UPDATE', 'REFERENCES'
                    )
                    AND has_any_column_privilege(
                        ${role}::name, o.relation, p.privilege
                    )
                )
            ORDER BY (o.relation || ' ' || p.privilege) COLLATE "C"
        `;
        return rows.map((row) => row.held);
    }

    // fa_api holds its grants and nothing more: no UPDATE,
    // DELETE, TRUNCATE, REFERENCES, TRIGGER, or MAINTAIN, on
    // the table or any column. PUBLIC holds nothing at all;
    // the function pin above covers its EXECUTE.
    Deno.test('oracle: the catalog holds only the fence\'s rights',
    async () => {
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, oracleSchema),
        );
        try {
            assertEquals(await relationRights(owner, 'fa_api'), [
                'fa_erasure_deletes SELECT',
                'fa_message_pairs INSERT',
                'fa_message_pairs SELECT',
            ]);
            assertEquals(await relationRights(owner, 'public'), []);
        } finally {
            await owner.end();
        }
    });

    // Group `reads`. Each of the backend's eight reads, as
    // the api login, answers rows of the twelve columns.
    const membershipsOfOrganization = {
        path: MEMBERSHIPS_PATH,
        contains: { organization_id: organization },
    } as const;
    const READS: readonly (readonly [
        string,
        (tx: Tx) => Promise<readonly VisiblePair[]>,
    ])[] = [
        ['getById', async (tx) => {
            const pair = await tx.getById(
                identifierOfUuidText(genesisUuid),
            );
            return pair === null ? [] : [pair];
        }],
        ['getAll', (tx) => tx.getAll()],
        [
            'getCollectionPairs',
            (tx) => tx.getCollectionPairs(credentialsPath),
        ],
        ['getDocumentHistory', (tx) => tx.getDocumentHistory(
            credentialsPath, rotatedCredential,
        )],
        ['getHeadPair', async (tx) => {
            const pair = await tx.getHeadPair(
                credentialsPath, liveCredential,
            );
            return pair === null ? [] : [pair];
        }],
        [
            'getCollectionHeadPairs',
            (tx) => tx.getCollectionHeadPairs(credentialsPath),
        ],
        [
            'getCollectionHeadPairsContaining',
            (tx) => tx.getCollectionHeadPairsContaining(
                membershipsOfOrganization.path,
                membershipsOfOrganization.contains,
            ),
        ],
        ['getCollectionHeadPairsBatch', async (tx) => {
            const answers = await tx.getCollectionHeadPairsBatch([
                { path: credentialsPath },
                membershipsOfOrganization,
            ]);
            assert(
                answers.every((answer) => answer.length > 0),
                'a batch entry answered no row',
            );
            return answers.flat();
        }],
    ];

    for (const [read, rowsOf] of READS) {
        Deno.test('reads: ' + read + ' answers the twelve',
        async () => {
            const api = connectOracleApi();
            try {
                const rows = await new PostgresBackend(api)
                    .read(rowsOf);
                assert(rows.length > 0, read + ' answered no row');
                for (const row of rows) {
                    assertEquals(
                        Object.keys(row),
                        [...VISIBLE_PAIR_COLUMNS],
                    );
                }
            } finally {
                await api.end();
            }
        });
    }

    // Group `pii`. Spec decision 4 through the product: each
    // case meets a fenced schema of its own, seeded by the
    // owner, as the api login, through handleRequest.
    interface PiiFence {
        readonly schema: string;
        readonly db: BackedDbAdapter;
        readonly api: SqlClient;
        readonly owner: SqlClient;
    }

    async function withPiiFence(
        suffix: string,
        body: (fence: PiiFence) => Promise<void>,
    ): Promise<void> {
        const schema = scratchSchemaName('_pii_' + suffix);
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, schema),
        );
        const api = connectPostgres(
            urlWithSearchPath(apiUrl, schema),
        );
        try {
            await createFencedSchema(owner, schema);
            const ownerBackend = new PostgresBackend(owner);
            await ownerBackend.ensureTable();
            await seedAdminSchema(new BackedDbAdapter(
                ownerBackend,
                async () => {},
            ));
            await body({
                schema,
                db: new BackedDbAdapter(
                    new PostgresBackend(api),
                    async () => {},
                ),
                api,
                owner,
            });
        } finally {
            await api.end();
            try {
                await dropOwnerSchema(owner, schema);
            } finally {
                await owner.end();
            }
        }
    }

    // The token's own identity: the organization fence admits
    // self to its pii.
    const SELF = 'XXZruirZyAOoRpNxaDnpSA';
    const PII_PATH = '/identities/' + SELF + '/';
    const PII_METHODS_SQL = 'SELECT method FROM fa_message_pairs'
        + " WHERE path = $1 AND name = 'pii'"
        + ' ORDER BY response_at';

    async function statusOf(response: Response): Promise<number> {
        await response.body?.cancel();
        return response.status;
    }

    // The slot starts empty, and an empty slot takes only an
    // empty address (the address freeze): each PUT keeps the
    // '' it read.
    async function putPii(
        db: BackedDbAdapter,
        name: string,
        headers?: Readonly<Record<string, string>>,
    ): Promise<Response> {
        return handleRequest(db, apiRequest({
            method: 'PUT',
            path: PII_PATH + 'pii',
            token: DEV_TOKEN,
            body: { name, email: '', phone: '', bio: '' },
            ...(headers !== undefined ? { headers } : {}),
        }));
    }

    async function deletePii(db: BackedDbAdapter): Promise<Response> {
        return handleRequest(db, apiRequest({
            method: 'DELETE',
            path: PII_PATH + 'pii',
            token: DEV_TOKEN,
        }));
    }

    async function piiMethodsAsApi(api: SqlClient): Promise<string[]> {
        const rows = await api.unsafe<{ method: string }>(
            PII_METHODS_SQL, [PII_PATH],
        );
        return rows.map((row) => row.method);
    }

    Deno.test('pii: api sees the DELETE and the PUT after it',
    async () => {
        await withPiiFence('history', async ({ db, api, owner }) => {
            assertStrictEquals(await statusOf(await putPii(db, 'One')), 201);
            assertStrictEquals(await statusOf(await putPii(db, 'Two')), 200);
            assertStrictEquals(await statusOf(await deletePii(db)), 204);
            assertStrictEquals(
                await statusOf(await putPii(db, 'Three')), 201,
            );
            assertEquals(await piiMethodsAsApi(api), ['DELETE', 'PUT']);
            assertEquals(
                (await ownerPairRowsOf(owner, PII_PATH, 'pii'))
                    .map((pair) => pair.method),
                ['PUT', 'PUT', 'DELETE', 'PUT'],
            );
        });
    });

    Deno.test('pii: an If-Match naming hidden pii answers 412',
    async () => {
        await withPiiFence('stale', async ({ db, owner }) => {
            const first = await putPii(db, 'One');
            assertStrictEquals(await statusOf(first), 201);
            const etag = first.headers.get('ETag');
            assert(etag !== null, 'the PUT answered no ETag');
            assertStrictEquals(await statusOf(await deletePii(db)), 204);
            const before = await ownerPairRowsOf(owner, PII_PATH);
            assertStrictEquals(
                await statusOf(
                    await putPii(db, 'Two', { 'If-Match': etag }),
                ),
                412,
            );
            assertEquals(
                await ownerPairRowsOf(owner, PII_PATH), before,
            );
        });
    });

    Deno.test('pii: a blind PUT after the DELETE finds the head',
    async () => {
        await withPiiFence('blind', async ({ db, api }) => {
            assertStrictEquals(await statusOf(await putPii(db, 'One')), 201);
            const erase = await deletePii(db);
            assertStrictEquals(await statusOf(erase), 204);
            const blind = await putPii(db, 'Two');
            assertStrictEquals(await statusOf(blind), 201);
            assertEquals([...await api.query`
                SELECT supersedes::text AS supersedes
                FROM fa_message_pairs
                WHERE id = ${uuidTextOfIdentifier(pairIdOf(blind)!)}
            `], [{
                supersedes: uuidTextOfIdentifier(pairIdOf(erase)!),
            }]);
        });
    });

    // The invitee's two name reads, as api: the inviter's
    // member PII is hidden to api once removed, and the read
    // answers 410 from the DELETE head, not 404.
    Deno.test('member PII: the invitee reads its inviter as api, and'
        + ' 410 once removed', async () => {
        await withPiiFence('invitee', async ({ db }) => {
            assertStrictEquals(await statusOf(await putMemberPii(
                db, MEMBER_PII_URL, 'One', CREATE,
            )), 201);
            const person = generateIdentifier();
            await seedPersonIdentity(db, person, {
                name: 'Person',
                email: 'person@x.com',
                phone: '',
                bio: '',
            });
            const invited = await mailHandler(alwaysSent).handle(
                db, apiRequest({
                    method: 'POST',
                    path: '/organizations/' + STARK + '/invitations/',
                    token: DEV_TOKEN,
                    body: {
                        email: 'person@x.com',
                        at: '2020-01-01T00:00:00.000000Z',
                        expiresAt: '2099-01-01T00:00:00.000000Z',
                    },
                }),
            );
            assertStrictEquals(invited.status, 201);
            const { id: name } = await invited.json() as { id: string };
            const token = await reachableToken(person, []);
            const read = (noun: string): Promise<Response> =>
                handleRequest(db, apiRequest({
                    method: 'GET',
                    path: '/identities/' + person + '/invitations/'
                        + name + '/' + noun,
                    token,
                }));
            const organization = await read('organization');
            assertStrictEquals(organization.status, 200);
            await organization.body?.cancel();
            const inviter = await read('inviter');
            assertStrictEquals(inviter.status, 200);
            assertEquals(
                await inviter.json(), { id: SELF, name: 'One' },
            );
            assertStrictEquals(
                await statusOf(await deleteMemberPii(db)), 204,
            );
            assertStrictEquals(await statusOf(await read('inviter')), 410);
            assertStrictEquals(
                await statusOf(await read('organization')), 200,
            );
        });
    });

    // Boot's root-row gate
    // (docs/superpowers/specs/ledger-migrations-design.md)
    // still reads after a pii DELETE: the policy hides
    // only pii rows under /identities/.
    Deno.test('pii: api reads the root row after a pii DELETE',
    async () => {
        await withPiiFence('root', async ({ db, api }) => {
            assertStrictEquals(await statusOf(await putPii(db, 'One')), 201);
            assertStrictEquals(await statusOf(await deletePii(db)), 204);
            assertEquals([...await api.query`
                SELECT id, path, name FROM fa_message_pairs
                WHERE path = '/migrations/' AND name = '0000-root'
            `], [{
                id: uuidTextOfIdentifier(NIL_IDENTIFIER),
                path: '/migrations/',
                name: '0000-root',
            }]);
        });
    });

    // Names enough beside the pii at its path that walking
    // the path's own index is the costlier plan, as in any
    // populated collection.
    const EXPLAIN_NEIGHBORS = 300;

    // The head read's own text and binds, as the driver sent
    // them, planned again under EXPLAIN as the api login, on
    // statistics the owner gathers.
    Deno.test('pii: the head read walks the document index',
    async () => {
        await withPiiFence('explain', async ({ schema, db, owner }) => {
            assertStrictEquals(await statusOf(await putPii(db, 'One')), 201);
            assertStrictEquals(await statusOf(await deletePii(db)), 204);
            assertStrictEquals(await statusOf(await putPii(db, 'Two')), 201);
            const neighbors = Array.from(
                { length: EXPLAIN_NEIGHBORS },
                () => oracleBind({
                    path: PII_PATH, name: generateIdentifier(),
                    method: 'PUT', body: '{}',
                    secrets: new Uint8Array(0),
                }),
            );
            const landed = await new PostgresBackend(owner)
                .executeLedger('blind', neighbors, undefined, undefined);
            assert(
                landed.every((answer) => answer.inserted),
                'a neighbor did not land',
            );
            await owner.unsafe('ANALYZE fa_message_pairs');
            const sent: {
                readonly query: string;
                readonly parameters: readonly unknown[];
            }[] = [];
            const recorded = connectPostgres(
                urlWithSearchPath(apiUrl, schema),
                {
                    debug: (_connection, query, parameters) => {
                        sent.push({ query, parameters });
                    },
                },
            );
            try {
                const head = await new PostgresBackend(recorded)
                    .read((tx) => tx.getHeadPair(PII_PATH, 'pii'));
                assertStrictEquals(head?.method, 'PUT');
                const reads = sent.filter(
                    ({ query }) => /FROM fa_message_pairs/.test(query),
                );
                assertStrictEquals(reads.length, 1);
                const plans = await recorded.unsafe<
                    Record<string, unknown>
                >('EXPLAIN ' + reads[0]!.query, reads[0]!.parameters);
                assertMatch(
                    plans.map((row) => String(row['QUERY PLAN']))
                        .join('\n'),
                    /Index Scan Backward using fa_message_pairs_document/,
                );
            } finally {
                await recorded.end();
            }
        });
    });

    // Rows the owner lands with the ledger statement, a PUT
    // and the DELETE after it at `path` under `name`.
    async function landErased(
        owner: SqlClient,
        path: string,
        name: string,
    ): Promise<void> {
        const none = new Uint8Array(0);
        await land(owner, oracleBind({
            path, name, method: 'PUT', body: '{"live":true}',
            secrets: none,
        }));
        await land(owner, oracleBind({
            path, name, method: 'DELETE', body: '{}', secrets: none,
        }));
    }

    Deno.test('pii: another family keeps its deleted history',
    async () => {
        await withPiiFence('family', async ({ api, owner }) => {
            const flowName = generateIdentifier();
            await landErased(owner, '/flows/', flowName);
            assertEquals(
                (await new PostgresBackend(api).read(
                    (tx) => tx.getDocumentHistory('/flows/', flowName),
                )).map((pair) => pair.method),
                ['PUT', 'DELETE'],
            );
        });
    });

    // Each condition of the policy alone: a later pii DELETE
    // at the same path hides neither a pii pair outside
    // /identities/ nor another name's pair inside it.
    Deno.test('pii: a pii pair outside /identities/ stays',
    async () => {
        await withPiiFence('outside', async ({ api, owner }) => {
            const path = '/profiles/' + generateIdentifier() + '/';
            await landErased(owner, path, 'pii');
            assertEquals(
                [...await api.unsafe<{ method: string }>(
                    PII_METHODS_SQL, [path],
                )].map((row) => row.method),
                ['PUT', 'DELETE'],
            );
        });
    });

    Deno.test('pii: another name under /identities/ stays',
    async () => {
        await withPiiFence('named', async ({ api, owner }) => {
            const path = '/identities/' + generateIdentifier() + '/';
            await land(owner, oracleBind({
                path, name: 'avatar', method: 'PUT',
                body: '{"avatar":true}',
                secrets: new Uint8Array(0),
            }));
            await landErased(owner, path, 'pii');
            assertEquals([...await api.query<{
                name: string;
                method: string;
            }>`
                SELECT name, method FROM fa_message_pairs
                WHERE path = ${path}
                ORDER BY response_at
            `].map((row) => [row.name, row.method]), [
                ['avatar', 'PUT'],
                ['pii', 'DELETE'],
            ]);
        });
    });

    // Group `profile`. Spec decision 7 through the product: a
    // removed profile's history hides from the api login as
    // removed pii does, on the pii group's fenced schema,
    // where the token's identity is an organization admin.
    const STARK = 'AjdvjuECVZEgZoFajaIEkg';
    const PROFILE_PATH = membershipProfilePathOf(
        membershipNameOf(STARK, SELF),
    );
    const PROFILE_URL = '/organizations/' + STARK
        + '/invitations/' + membershipNameOf(STARK, SELF)
        + '/profile';
    const CREATE = { 'If-None-Match': '*' };

    async function putProfile(
        db: BackedDbAdapter,
        title: string,
        headers: Readonly<Record<string, string>>,
    ): Promise<Response> {
        return handleRequest(db, apiRequest({
            method: 'PUT',
            path: PROFILE_URL,
            token: await organizationToken(),
            body: {
                title,
                department: 'Product',
                strengths: ['Strategic Planning'],
            },
            headers,
        }));
    }

    async function deleteProfile(
        db: BackedDbAdapter,
    ): Promise<Response> {
        return handleRequest(db, apiRequest({
            method: 'DELETE',
            path: PROFILE_URL,
            token: await organizationToken(),
        }));
    }

    function etagOf(response: Response): string {
        const etag = response.headers.get('ETag');
        assert(etag !== null, 'the PUT answered no ETag');
        return etag;
    }

    async function profileMethodsAsApi(
        api: SqlClient,
    ): Promise<string[]> {
        const rows = await api.query<{ method: string }>`
            SELECT method FROM fa_message_pairs
            WHERE path = ${PROFILE_PATH}
              AND name = ${PROFILE_DOCUMENT_NAME}
            ORDER BY response_at
        `;
        return rows.map((row) => row.method);
    }

    Deno.test('profile: api sees the DELETE and the PUT after it',
    async () => {
        await withPiiFence('profile_history', async ({
            db, api, owner,
        }) => {
            const one = await putProfile(db, 'One', CREATE);
            assertStrictEquals(await statusOf(one), 201);
            assertStrictEquals(await statusOf(
                await putProfile(db, 'Two', { 'If-Match': etagOf(one) }),
            ), 200);
            assertStrictEquals(await statusOf(await deleteProfile(db)), 204);
            assertStrictEquals(
                await statusOf(await putProfile(db, 'Three', CREATE)),
                201,
            );
            assertEquals(
                await profileMethodsAsApi(api), ['DELETE', 'PUT'],
            );
            assertEquals(
                (await ownerPairRowsOf(
                    owner, PROFILE_PATH, PROFILE_DOCUMENT_NAME,
                )).map((pair) => pair.method),
                ['PUT', 'PUT', 'DELETE', 'PUT'],
            );
        });
    });

    Deno.test('profile: an If-Match naming a hidden profile answers 412',
    async () => {
        await withPiiFence('profile_stale', async ({ db, owner }) => {
            const first = await putProfile(db, 'One', CREATE);
            assertStrictEquals(await statusOf(first), 201);
            const etag = etagOf(first);
            assertStrictEquals(await statusOf(await deleteProfile(db)), 204);
            const before = await ownerPairRowsOf(owner, PROFILE_PATH);
            assertStrictEquals(
                await statusOf(
                    await putProfile(db, 'Two', { 'If-Match': etag }),
                ),
                412,
            );
            assertEquals(
                await ownerPairRowsOf(owner, PROFILE_PATH), before,
            );
        });
    });

    // Each membership transition is stored at the profile's
    // path under its state's name: a profile DELETE hides
    // none of them.
    Deno.test('profile: a transition pair at its path stays',
    async () => {
        await withPiiFence('profile_transition', async ({
            api, owner,
        }) => {
            const path = membershipProfilePathOf(
                membershipNameOf(STARK, generateIdentifier()),
            );
            for (const name of ['accepted', 'removed']) {
                await land(owner, oracleBind({
                    path, name, method: 'PUT', body: '{}',
                    secrets: new Uint8Array(0),
                }));
            }
            await landErased(owner, path, PROFILE_DOCUMENT_NAME);
            assertEquals([...await api.query<{
                name: string;
                method: string;
            }>`
                SELECT name, method FROM fa_message_pairs
                WHERE path = ${path}
                  AND name <> ${PROFILE_DOCUMENT_NAME}
                ORDER BY response_at
            `].map((row) => [row.name, row.method]), [
                ['accepted', 'PUT'],
                ['removed', 'PUT'],
            ]);
        });
    });

    // The policy's path clause: a pair named profile outside
    // /invitations/ is no membership's profile, so its DELETE
    // hides nothing.
    Deno.test('profile: a profile pair outside /invitations/ stays',
    async () => {
        await withPiiFence('profile_outside', async ({
            api, owner,
        }) => {
            const path = '/identities/' + generateIdentifier() + '/';
            await landErased(owner, path, PROFILE_DOCUMENT_NAME);
            assertEquals([...await api.query<{ method: string }>`
                SELECT method FROM fa_message_pairs
                WHERE path = ${path}
                  AND name = ${PROFILE_DOCUMENT_NAME}
                ORDER BY response_at
            `].map((row) => row.method), ['PUT', 'DELETE']);
        });
    });

    // The pii group's plan pin, over the profile's case of
    // the policy.
    Deno.test('profile: the head read walks the document index',
    async () => {
        await withPiiFence('profile_explain', async ({
            schema, db, owner,
        }) => {
            assertStrictEquals(
                await statusOf(await putProfile(db, 'One', CREATE)),
                201,
            );
            assertStrictEquals(await statusOf(await deleteProfile(db)), 204);
            assertStrictEquals(
                await statusOf(await putProfile(db, 'Two', CREATE)),
                201,
            );
            const neighbors = Array.from(
                { length: EXPLAIN_NEIGHBORS },
                () => oracleBind({
                    path: PROFILE_PATH, name: generateIdentifier(),
                    method: 'PUT', body: '{}',
                    secrets: new Uint8Array(0),
                }),
            );
            const landed = await new PostgresBackend(owner)
                .executeLedger('blind', neighbors, undefined, undefined);
            assert(
                landed.every((answer) => answer.inserted),
                'a neighbor did not land',
            );
            await owner.unsafe('ANALYZE fa_message_pairs');
            const sent: {
                readonly query: string;
                readonly parameters: readonly unknown[];
            }[] = [];
            const recorded = connectPostgres(
                urlWithSearchPath(apiUrl, schema),
                {
                    debug: (_connection, query, parameters) => {
                        sent.push({ query, parameters });
                    },
                },
            );
            try {
                const head = await new PostgresBackend(recorded)
                    .read((tx) => tx.getHeadPair(
                        PROFILE_PATH, PROFILE_DOCUMENT_NAME,
                    ));
                assertStrictEquals(head?.method, 'PUT');
                const reads = sent.filter(
                    ({ query }) => /FROM fa_message_pairs/.test(query),
                );
                assertStrictEquals(reads.length, 1);
                const plans = await recorded.unsafe<
                    Record<string, unknown>
                >('EXPLAIN ' + reads[0]!.query, reads[0]!.parameters);
                assertMatch(
                    plans.map((row) => String(row['QUERY PLAN']))
                        .join('\n'),
                    /Index Scan Backward using fa_message_pairs_document/,
                );
            } finally {
                await recorded.end();
            }
        });
    });

    // Group `member PII`. The policy's member PII case through
    // the product: a seat's member PII, stored beside its
    // profile at the seat's path, hides from the api login once
    // removed, on the pii group's fenced schema, written by the
    // organization's door. The profile, the transitions at that
    // path, and another seat's member PII stay.
    const MEMBER_PII_URL = '/organizations/' + STARK
        + '/invitations/' + membershipNameOf(STARK, SELF)
        + '/' + PII_DOCUMENT_NAME;

    async function putMemberPii(
        db: BackedDbAdapter,
        url: string,
        name: string,
        headers: Readonly<Record<string, string>>,
    ): Promise<Response> {
        return handleRequest(db, apiRequest({
            method: 'PUT',
            path: url,
            token: await organizationToken(),
            body: { name, email: '', phone: '', bio: '' },
            headers,
        }));
    }

    async function deleteMemberPii(
        db: BackedDbAdapter,
    ): Promise<Response> {
        return handleRequest(db, apiRequest({
            method: 'DELETE',
            path: MEMBER_PII_URL,
            token: await organizationToken(),
        }));
    }

    // The member PII pairs at `path` the api login reads, as
    // identifiers in (response_at, id) order.
    async function memberPiiIdsAsApi(
        api: SqlClient,
        path: string,
    ): Promise<string[]> {
        const rows = await api.query<{ id: string }>`
            SELECT id::text AS id FROM fa_message_pairs
            WHERE path = ${path}
              AND name = ${PII_DOCUMENT_NAME}
            ORDER BY response_at, id
        `;
        return rows.map((row) => identifierOfUuidText(row.id));
    }

    Deno.test('member PII: api sees the DELETE and the PUT after it',
    async () => {
        await withPiiFence('member_pii_history', async ({
            db, api, owner,
        }) => {
            const first = await putMemberPii(
                db, MEMBER_PII_URL, 'One', CREATE,
            );
            assertStrictEquals(await statusOf(first), 201);
            const erase = await deleteMemberPii(db);
            assertStrictEquals(await statusOf(erase), 204);
            const last = await putMemberPii(
                db, MEMBER_PII_URL, 'Two', CREATE,
            );
            assertStrictEquals(await statusOf(last), 201);
            assertEquals(
                await memberPiiIdsAsApi(api, PROFILE_PATH),
                [pairIdOf(erase), pairIdOf(last)],
            );
            assertEquals(
                (await ownerPairRowsOf(
                    owner, PROFILE_PATH, PII_DOCUMENT_NAME,
                )).map((pair) => pair.id),
                [pairIdOf(first), pairIdOf(erase), pairIdOf(last)],
            );
        });
    });

    Deno.test('member PII: a second removal hides the first and what'
        + ' lay between', async () => {
        await withPiiFence('member_pii_second', async ({
            db, api, owner,
        }) => {
            const landed: Response[] = [];
            landed.push(await putMemberPii(
                db, MEMBER_PII_URL, 'One', CREATE,
            ));
            landed.push(await deleteMemberPii(db));
            landed.push(await putMemberPii(
                db, MEMBER_PII_URL, 'Two', CREATE,
            ));
            landed.push(await deleteMemberPii(db));
            landed.push(await putMemberPii(
                db, MEMBER_PII_URL, 'Three', CREATE,
            ));
            assertEquals(
                landed.map((response) => response.status),
                [201, 204, 201, 204, 201],
            );
            const ids = landed.map((response) => pairIdOf(response));
            assertEquals(
                await memberPiiIdsAsApi(api, PROFILE_PATH),
                [ids[3], ids[4]],
            );
            assertEquals(
                (await ownerPairRowsOf(
                    owner, PROFILE_PATH, PII_DOCUMENT_NAME,
                )).map((pair) => pair.id),
                ids,
            );
        });
    });

    // This pin guards the statement's head check, which the fence
    // does not decide: it stays green under any fence.
    Deno.test('member PII: an If-Match naming a hidden member PII'
        + ' answers 412', async () => {
        await withPiiFence('member_pii_stale', async ({
            db, owner,
        }) => {
            const first = await putMemberPii(
                db, MEMBER_PII_URL, 'One', CREATE,
            );
            assertStrictEquals(await statusOf(first), 201);
            assertStrictEquals(
                await statusOf(await deleteMemberPii(db)), 204,
            );
            assertStrictEquals(await statusOf(await putMemberPii(
                db, MEMBER_PII_URL, 'Two', CREATE,
            )), 201);
            const before = await ownerPairRowsOf(owner, PROFILE_PATH);
            assertStrictEquals(await statusOf(await putMemberPii(
                db, MEMBER_PII_URL, 'Three',
                { 'If-Match': etagOf(first) },
            )), 412);
            assertEquals(
                await ownerPairRowsOf(owner, PROFILE_PATH), before,
            );
        });
    });

    Deno.test('member PII: the profile and the transitions at its'
        + ' path stay', async () => {
        await withPiiFence('member_pii_beside', async ({
            db, api, owner,
        }) => {
            for (const name of ['accepted', 'removed']) {
                await land(owner, oracleBind({
                    path: PROFILE_PATH, name, method: 'PUT',
                    body: '{}', secrets: new Uint8Array(0),
                }));
            }
            const profile = await putProfile(db, 'One', CREATE);
            assertStrictEquals(await statusOf(profile), 201);
            assertStrictEquals(await statusOf(await putMemberPii(
                db, MEMBER_PII_URL, 'One', CREATE,
            )), 201);
            assertStrictEquals(
                await statusOf(await deleteMemberPii(db)), 204,
            );
            assertEquals([...await api.query<{
                id: string;
                name: string;
                method: string;
            }>`
                SELECT id::text AS id, name, method
                FROM fa_message_pairs
                WHERE path = ${PROFILE_PATH}
                  AND name <> ${PII_DOCUMENT_NAME}
                ORDER BY response_at, id
            `].map((row) => [row.name, row.method]), [
                ['accepted', 'PUT'],
                ['removed', 'PUT'],
                [PROFILE_DOCUMENT_NAME, 'PUT'],
            ]);
            assertStrictEquals(
                (await new PostgresBackend(api).read(
                    (tx) => tx.getHeadPair(
                        PROFILE_PATH, PROFILE_DOCUMENT_NAME,
                    ),
                ))?.id,
                pairIdOf(profile),
            );
        });
    });

    Deno.test('member PII: another seat\'s member PII stays',
    async () => {
        await withPiiFence('member_pii_neighbor', async ({
            db, api,
        }) => {
            const neighbor = generateIdentifier();
            await seedSeat(db, STARK, neighbor, 'member');
            const name = membershipNameOf(STARK, neighbor);
            const landed = await putMemberPii(
                db,
                '/organizations/' + STARK + '/invitations/' + name
                    + '/' + PII_DOCUMENT_NAME,
                'Neighbor',
                CREATE,
            );
            assertStrictEquals(await statusOf(landed), 201);
            assertStrictEquals(await statusOf(await putMemberPii(
                db, MEMBER_PII_URL, 'One', CREATE,
            )), 201);
            assertStrictEquals(
                await statusOf(await deleteMemberPii(db)), 204,
            );
            assertEquals(
                await memberPiiIdsAsApi(
                    api, membershipProfilePathOf(name),
                ),
                [pairIdOf(landed)],
            );
        });
    });
}
