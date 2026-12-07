import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import postgres from 'postgres';
import {
    PostgresBackend,
    quotedIdentifier,
} from '../api/backend-postgres.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import { errorCodeOf } from '../api/errors-postgres.ts';
import {
    connectPostgres,
    type SqlClient,
} from '../api/postgres-client.ts';
import {
    type HostStepLine,
    hostStepStatements,
    scramVerifier,
    StepFailure,
} from '../bin/render-host-step.ts';
import {
    rotatePasswords,
    rotationErrorLineOf,
} from '../bin/render-rotate-passwords.ts';
import { seedPostgres } from '../server/seed.ts';
import { ROOT_URL } from './fixtures/postgres-logins.ts';
import { testHashPassword } from './mock-seed.ts';

// The rotation's oracle, against the test cluster's Postgres:
// the program's own run, on a host and database shaped like
// Render's. Each test makes its own: a host login that is no
// superuser and owns its database and that database's schema
// public, the host step landed as that login, then the
// product's bootstrap seed landed as the owner login. Every
// password is generated per run and none is printed: where a
// test compares verifiers it asserts a boolean, and it asks
// that a line names no secret before it compares the line.
// Skip when FA_POSTGRES_ROOT_URL is unset, so ./bin/test stays
// Postgres-free.

const OWNER = 'FA_POSTGRES_OWNER_URL';
const PREVIOUS = 'FA_POSTGRES_PREVIOUS_OWNER_URL';
const API = 'FA_POSTGRES_API_URL';

const SALT_BYTES = 16;
const BAD_PASSWORD = '28P01';
// The role may not log in, whatever its password.
const NO_LOGIN = '28000';
// What a RAISE EXCEPTION carries.
const RAISED = 'P0001';
// The role lacks the privilege its statement needs.
const NO_PRIVILEGE = '42501';
const API_PROOF_MESSAGE =
    `${API} login is no fa_api member that can log in`;
// How a verifier begins, in a statement and in pg_authid.
const VERIFIER_MARK = 'SCRAM-SHA-256';

function randomHex(): string {
    return Array.from(
        crypto.getRandomValues(new Uint8Array(SALT_BYTES)),
        (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
}

function urlAs(
    url: string,
    login: string,
    password: string,
    database: string,
): string {
    const parsed = new URL(url);
    parsed.username = login;
    parsed.password = password;
    parsed.pathname = database;
    return parsed.href;
}

// `url` naming another login, its password kept.
function urlNaming(url: string, login: string): string {
    const parsed = new URL(url);
    parsed.username = login;
    return parsed.href;
}

// `url` carrying another password, its login kept.
function urlCarrying(url: string, password: string): string {
    const parsed = new URL(url);
    parsed.password = password;
    return parsed.href;
}

type CurrentUserRow = { readonly login: string };

// Render's host logins, which the host step grants CONNECT.
const HOST_CONNECT_LOGINS = ['datadog', 'primaryuser', 'render_conn'];

// A failed statement, named without its verifier.
const VERIFIER_TEXT = /'SCRAM-SHA-256\$[^']*'/g;

function shownStatement(text: string): string {
    return text.replace(VERIFIER_TEXT, "'<verifier>'");
}

// The host step's statements in one transaction, as its
// program runs them; a failure names its statement and
// SQLSTATE.
async function runHostStep(
    sql: SqlClient,
    statements: readonly string[],
): Promise<void> {
    await sql.begin(async (tx) => {
        for (const text of statements) {
            try {
                await tx.unsafe(text);
            } catch (error) {
                throw new Error(
                    `${shownStatement(text)}: ${errorCodeOf(error)}`
                        + ` ${error instanceof Error ? error.message : ''}`,
                );
            }
        }
    });
}

// A bootstrap seed through the product's own backend, its
// credentials written nowhere.
async function seedBootstrap(sql: SqlClient): Promise<void> {
    const adapter = new BackedDbAdapter(
        new PostgresBackend(sql),
        async () => {},
        () => {},
    );
    await seedPostgres(sql, adapter, 'bootstrap', {
        hashPassword: testHashPassword,
        write: () => {},
    });
}

async function signsIn(url: string): Promise<string[]> {
    const signedIn = connectPostgres(url);
    try {
        const rows = await signedIn.query<CurrentUserRow>`
            SELECT current_user AS login
        `;
        return rows.map((row) => row.login);
    } finally {
        await signedIn.end();
    }
}

// The SQLSTATE Postgres refuses the URL's sign-in with.
async function refusalOf(url: string): Promise<string | undefined> {
    const refused = connectPostgres(url);
    try {
        const error = await assertRejects(() => refused.query`SELECT 1`);
        return errorCodeOf(error);
    } finally {
        await refused.end();
    }
}

type MembershipRow = {
    readonly role: string;
    readonly member: string;
    readonly grantor: string;
    readonly admin: boolean;
    readonly inherit: boolean;
    readonly set: boolean;
};

function membershipKey(row: MembershipRow): string {
    return [row.member, row.role, row.grantor].join(' ');
}

function sortedMemberships(
    rows: readonly MembershipRow[],
): MembershipRow[] {
    return [...rows].sort((a, b) =>
        membershipKey(a) < membershipKey(b) ? -1 : 1);
}

// Every membership whose member is one of `members`, sorted.
async function membershipsOf(
    sql: SqlClient,
    members: readonly string[],
): Promise<MembershipRow[]> {
    const rows = await sql.query<MembershipRow>`
        SELECT r.rolname AS role, m.rolname AS member,
            g.rolname AS grantor, a.admin_option AS admin,
            a.inherit_option AS inherit, a.set_option AS set
        FROM pg_auth_members a
        JOIN pg_roles r ON r.oid = a.roleid
        JOIN pg_roles m ON m.oid = a.member
        JOIN pg_roles g ON g.oid = a.grantor
    `;
    return sortedMemberships(rows
        .filter((row) => members.includes(row.member))
        .map((row) => ({ ...row })));
}

type RoleRow = {
    readonly role: string;
    readonly attributes: string;
};

// Every pg_roles column but rolpassword, of each of `roles`.
async function rolesOf(
    sql: SqlClient,
    roles: readonly string[],
): Promise<RoleRow[]> {
    const rows = await sql.query<RoleRow>`
        SELECT r.rolname AS role,
            (to_jsonb(r) - 'rolpassword')::text AS attributes
        FROM pg_roles r
        ORDER BY r.rolname
    `;
    return rows
        .filter((row) => roles.includes(row.role))
        .map((row) => ({ ...row }));
}

type VerifierRow = {
    readonly role: string;
    readonly verifier: string | null;
};

// The stored verifier of each of `roles`, read by the root
// login from pg_authid, as one text: a test compares two and
// prints neither.
async function verifiersOf(
    root: SqlClient,
    roles: readonly string[],
): Promise<string> {
    const rows = await root.query<VerifierRow>`
        SELECT rolname AS role, rolpassword AS verifier
        FROM pg_authid
        ORDER BY rolname
    `;
    return JSON.stringify(
        rows.filter((row) => roles.includes(row.role)),
    );
}

// Every stored pair, every column, in id order: the test's
// own read as the owner login, with no filter. The columns
// are ownerPairRowsOf's (tests/fixtures/owner-pairs.ts).
async function storedPairs(
    ownerUrl: string,
): Promise<Record<string, unknown>[]> {
    const owner = connectPostgres(ownerUrl);
    try {
        const rows = await owner.query<Record<string, unknown>>`
            SELECT id::text AS id,
                operation_id::text AS operation_id,
                path, name,
                supersedes::text AS supersedes,
                requester_identity_id, method,
                to_char(response_at AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                    AS response_at,
                request, request_salt, request_hash,
                request_secrets, request_secrets_hash,
                response, response_salt, response_hash,
                response_secrets, response_secrets_hash,
                pair_hash
            FROM fa_message_pairs
            ORDER BY fa_message_pairs.id
        `;
        return rows.map((row) => ({ ...row }));
    } finally {
        await owner.end();
    }
}

type PidRow = { readonly pid: number };

async function backendPid(sql: postgres.Sql): Promise<number> {
    const rows = await sql<PidRow[]>`SELECT pg_backend_pid() AS pid`;
    return rows[0]!.pid;
}

type AbsentRow = { readonly absent: boolean };

// Runs every release in order, each whatever the ones before
// it did, then throws the first failure: a drop that fails
// keeps no later drop, and no connection's end, from running.
async function releaseAll(
    releases: readonly (() => Promise<unknown>)[],
): Promise<void> {
    const failures: unknown[] = [];
    for (const release of releases) {
        try {
            await release();
        } catch (failure) {
            failures.push(failure);
        }
    }
    if (failures.length > 0) {
        throw failures[0];
    }
}

// One test's host: its logins and database, and each login's
// URL as it stands before a rotation and as the operator saves
// it for one.
type Scene = {
    readonly root: SqlClient;
    readonly ownerLogin: string;
    readonly apiLogin: string;
    readonly database: string;
    readonly previousOwnerUrl: string;
    readonly previousApiUrl: string;
    readonly ownerUrl: string;
    readonly apiUrl: string;
    // The host, both logins, fa_owner, and fa_api.
    readonly roles: readonly string[];
    // The host and both logins.
    readonly members: readonly string[];
    // What no line may name: each password, a URL's scheme,
    // and a verifier's mark.
    readonly secrets: readonly string[];
};

function readerOf(
    values: Readonly<Record<string, string>>,
): (name: string) => string | undefined {
    return (name) => values[name];
}

// The three inputs the operator saves for a rotation.
function inputsOf(scene: Scene): Record<string, string> {
    return {
        [OWNER]: scene.ownerUrl,
        [PREVIOUS]: scene.previousOwnerUrl,
        [API]: scene.apiUrl,
    };
}

// The lines of a rotation that signed in with `variable`.
function linesOf(scene: Scene, variable: string): HostStepLine[] {
    const role = (step: string, name: string) =>
        ({ level: 'info', step, role: name });
    return [
        {
            level: 'info',
            step: 'sign in',
            variable,
            role: scene.ownerLogin,
            database: scene.database,
        },
        role('api proof', scene.apiLogin),
        role('owner password', scene.ownerLogin),
        role('owner session', 'fa_owner'),
        role('api password', scene.apiLogin),
        { level: 'info', step: 'commit', database: scene.database },
    ];
}

// Asked as a boolean, and before any comparison that would
// print the lines.
function assertNamesNoSecret(
    secrets: readonly string[],
    lines: unknown,
): void {
    const text = JSON.stringify(lines);
    assert(
        secrets.every((secret) => !text.includes(secret)),
        'a line names a password, a URL, or a verifier',
    );
}

// Both logins sign in with their new URLs and are refused
// with their old ones.
async function assertRotated(scene: Scene): Promise<void> {
    assertEquals(await signsIn(scene.ownerUrl), [scene.ownerLogin]);
    assertEquals(await signsIn(scene.apiUrl), [scene.apiLogin]);
    assertStrictEquals(
        await refusalOf(scene.previousOwnerUrl),
        BAD_PASSWORD,
    );
    assertStrictEquals(
        await refusalOf(scene.previousApiUrl),
        BAD_PASSWORD,
    );
}

if (ROOT_URL === undefined || ROOT_URL === '') {
    Deno.test(
        'pg-render-rotate-passwords skipped without the root URL',
        { ignore: true }, // the root login's URL is unset
        () => {},
    );
} else {
    // A local const keeps its narrowing inside closures.
    const rootUrl = ROOT_URL;

    // Render's shape, as tests/pg-render-host-step.test.ts
    // makes it: the host login is no superuser, holds
    // CREATEROLE and CREATEDB, owns its database and that
    // database's schema public, and holds ADMIN on fa_owner.
    // The host step lands as that login, then the seed as the
    // owner login it made. The database and every role made
    // here go, and the root connection ends, whatever the
    // body's outcome and whichever drop fails.
    async function withScene(
        suffix: string,
        body: (scene: Scene) => Promise<void>,
    ): Promise<void> {
        const root = connectPostgres(rootUrl);
        const rootLogin = new URL(rootUrl).username;
        const named = (part: string) =>
            `fa_test_rotate_${suffix}_${part}_${Deno.pid}`;
        const host = named('host');
        const ownerLogin = named('owner');
        const apiLogin = named('api');
        const database = named('db');
        const hostPassword = randomHex();
        const previousOwnerPassword = randomHex();
        const previousApiPassword = randomHex();
        const ownerPassword = randomHex();
        const apiPassword = randomHex();
        const salt = () =>
            crypto.getRandomValues(new Uint8Array(SALT_BYTES));
        const urlOf = (login: string, password: string) =>
            urlAs(rootUrl, login, password, `/${database}`);
        const madeLogins: string[] = [];
        try {
            await root.unsafe(
                `CREATE ROLE ${quotedIdentifier(host)} LOGIN`
                    + ' NOSUPERUSER CREATEROLE CREATEDB PASSWORD'
                    + ` '${await scramVerifier(hostPassword, salt())}'`,
            );
            await root.unsafe(
                `GRANT fa_owner TO ${quotedIdentifier(host)}`
                    + ' WITH ADMIN TRUE, INHERIT FALSE, SET FALSE',
            );
            await root.unsafe(
                `CREATE DATABASE ${quotedIdentifier(database)}`
                    + ` OWNER ${quotedIdentifier(host)}`,
            );
            for (const login of HOST_CONNECT_LOGINS) {
                const rows = await root.query<AbsentRow>`
                    SELECT to_regrole(${login}) IS NULL AS absent
                `;
                if (rows[0]!.absent) {
                    await root.unsafe(
                        `CREATE ROLE ${quotedIdentifier(login)} LOGIN`,
                    );
                    madeLogins.push(login);
                }
            }
            const rootAtDatabase = connectPostgres(urlOf(
                rootLogin,
                decodeURIComponent(new URL(rootUrl).password),
            ));
            try {
                await rootAtDatabase.unsafe(
                    'ALTER SCHEMA public OWNER TO '
                        + quotedIdentifier(host),
                );
            } finally {
                await rootAtDatabase.end();
            }
            const asHost = connectPostgres(urlOf(host, hostPassword));
            try {
                await runHostStep(asHost, hostStepStatements({
                    ownerLogin,
                    apiLogin,
                    ownerVerifier: await scramVerifier(
                        previousOwnerPassword,
                        salt(),
                    ),
                    apiVerifier: await scramVerifier(
                        previousApiPassword,
                        salt(),
                    ),
                    database,
                }));
            } finally {
                await asHost.end();
            }
            const previousOwnerUrl = urlOf(
                ownerLogin,
                previousOwnerPassword,
            );
            const asOwner = connectPostgres(previousOwnerUrl);
            try {
                await seedBootstrap(asOwner);
            } finally {
                await asOwner.end();
            }
            await body({
                root,
                ownerLogin,
                apiLogin,
                database,
                previousOwnerUrl,
                previousApiUrl: urlOf(apiLogin, previousApiPassword),
                ownerUrl: urlOf(ownerLogin, ownerPassword),
                apiUrl: urlOf(apiLogin, apiPassword),
                roles: [host, ownerLogin, apiLogin, 'fa_owner', 'fa_api'],
                members: [host, ownerLogin, apiLogin],
                secrets: [
                    previousOwnerPassword,
                    previousApiPassword,
                    ownerPassword,
                    apiPassword,
                    `${new URL(rootUrl).protocol}//`,
                    VERIFIER_MARK,
                ],
            });
        } finally {
            const dropRole = (login: string) => () => root.unsafe(
                `DROP ROLE IF EXISTS ${quotedIdentifier(login)}`,
            );
            await releaseAll([
                () => root.unsafe(
                    'DROP DATABASE IF EXISTS '
                        + `${quotedIdentifier(database)} WITH (FORCE)`,
                ),
                ...[ownerLogin, apiLogin, host].map(dropRole),
                ...madeLogins.map(dropRole),
                () => root.end(),
            ]);
        }
    }

    Deno.test('each login signs in with its new password and is'
        + ' refused with its old one', async () => {
        await withScene('signs', async (scene) => {
            const lines = await rotatePasswords(
                readerOf(inputsOf(scene)),
            );
            assertNamesNoSecret(scene.secrets, lines);
            // A first run finds the new password refused, so it
            // signs in with the previous URL.
            assertEquals(lines, linesOf(scene, PREVIOUS));
            // The gun reads the job's log for this mark: the
            // commit line, as JSON, must carry it.
            const mark = Deno.readTextFileSync(
                'bin/render-rotate-passwords',
            ).match(/^ROTATE_PASSWORDS_COMMIT_MARK='([^']+)'$/m);
            assert(mark !== null, 'the gun defines no commit mark');
            assert(
                JSON.stringify(lines.at(-1)).includes(mark[1]!),
                'the commit line lacks the gun\'s commit mark',
            );
            await assertRotated(scene);
        });
    });

    Deno.test('a rotation leaves every pair, role, and membership as'
        + ' it was', async () => {
        await withScene('ledger', async (scene) => {
            const pairs = await storedPairs(scene.previousOwnerUrl);
            const roles = await rolesOf(scene.root, scene.roles);
            const memberships = await membershipsOf(
                scene.root,
                scene.members,
            );
            // Each read found what it compares.
            assert(pairs.length > 0, 'the seed landed no pair');
            assertEquals(
                roles.map((row) => row.role),
                [...scene.roles].sort(),
            );
            assert(memberships.length > 0, 'no membership was read');
            await rotatePasswords(readerOf(inputsOf(scene)));
            assertEquals(await storedPairs(scene.ownerUrl), pairs);
            assertEquals(await rolesOf(scene.root, scene.roles), roles);
            assertEquals(
                await membershipsOf(scene.root, scene.members),
                memberships,
            );
        });
    });

    Deno.test('a rerun signs in with the new URL and changes nothing'
        + ' a sign-in can see', async () => {
        await withScene('rerun', async (scene) => {
            const read = readerOf(inputsOf(scene));
            await rotatePasswords(read);
            const lines = await rotatePasswords(read);
            assertNamesNoSecret(scene.secrets, lines);
            // The new password already stands, so it signs in
            // and both statements still run.
            assertEquals(lines, linesOf(scene, OWNER));
            await assertRotated(scene);
        });
    });

    // The login pattern also admits fa_api and fa_owner, and
    // the operator may paste the owner URL where the api URL
    // belongs: the proof refuses each before the first ALTER
    // ROLE, so the transaction rolls back with nothing set.
    Deno.test('an api login that is no fa_api login is refused before'
        + ' any role changes', async () => {
        await withScene('proof', async (scene) => {
            const before = await verifiersOf(scene.root, scene.roles);
            const absent = `fa_test_rotate_proof_absent_${Deno.pid}`;
            // The scene's own api login, set NOLOGIN: an fa_api
            // member fa_owner holds ADMIN on, which the proof
            // refuses for its LOGIN alone.
            await scene.root.unsafe(
                `ALTER ROLE ${quotedIdentifier(scene.apiLogin)}`
                    + ' NOLOGIN',
            );
            for (const login of [
                absent, 'fa_api', 'fa_owner', scene.ownerLogin,
                scene.apiLogin,
            ]) {
                const failure = await assertRejects(
                    () => rotatePasswords(readerOf({
                        ...inputsOf(scene),
                        [API]: urlNaming(scene.apiUrl, login),
                    })),
                    StepFailure,
                );
                assertStrictEquals(failure.step, 'api proof', login);
                const line = rotationErrorLineOf(
                    failure.step,
                    failure.failure,
                );
                assertNamesNoSecret(scene.secrets, line);
                assertEquals(line, {
                    level: 'error',
                    step: 'api proof',
                    code: RAISED,
                    message: API_PROOF_MESSAGE,
                }, login);
                assert(
                    await verifiersOf(scene.root, scene.roles) === before,
                    'a verifier changed',
                );
                assertEquals(
                    await signsIn(scene.previousOwnerUrl),
                    [scene.ownerLogin],
                    login,
                );
            }
        });
    });

    // Both logins change, or neither does. The root login
    // makes this api login: an fa_api member that can log in,
    // so the proof passes, and one fa_owner holds no ADMIN on,
    // so its ALTER ROLE is refused after the owner's own has
    // run. The transaction takes the owner's new password
    // back with it.
    Deno.test('an api password that is refused takes the owner'
        + ' password back with it', async () => {
        await withScene('atomic', async (scene) => {
            const stranger = `fa_test_rotate_atomic_stranger_${Deno.pid}`;
            const roles = [...scene.roles, stranger];
            try {
                await scene.root.unsafe(
                    `CREATE ROLE ${quotedIdentifier(stranger)}`
                        + ' LOGIN IN ROLE fa_api',
                );
                const before = await verifiersOf(scene.root, roles);
                const failure = await assertRejects(
                    () => rotatePasswords(readerOf({
                        ...inputsOf(scene),
                        [API]: urlNaming(scene.apiUrl, stranger),
                    })),
                    StepFailure,
                );
                assertStrictEquals(failure.step, 'api password');
                const line = rotationErrorLineOf(
                    failure.step,
                    failure.failure,
                );
                assertNamesNoSecret(scene.secrets, line);
                assertEquals(line, {
                    level: 'error',
                    step: 'api password',
                    code: NO_PRIVILEGE,
                    message: 'permission denied to alter role',
                });
                assert(
                    await verifiersOf(scene.root, roles) === before,
                    'a verifier changed',
                );
                assertEquals(
                    await signsIn(scene.previousOwnerUrl),
                    [scene.ownerLogin],
                );
                assertStrictEquals(
                    await refusalOf(scene.ownerUrl),
                    BAD_PASSWORD,
                );
            } finally {
                await scene.root.unsafe(
                    `DROP ROLE IF EXISTS ${quotedIdentifier(stranger)}`,
                );
            }
        });
    });

    Deno.test('a run whose owner URLs are both refused prints the'
        + ' 28P01 line and changes nothing', async () => {
        await withScene('refused', async (scene) => {
            const before = await verifiersOf(scene.root, scene.roles);
            const wrong = [randomHex(), randomHex()];
            const [wrongOwner, wrongPrevious] = wrong.map((password) =>
                urlCarrying(scene.ownerUrl, password));
            const failure = await assertRejects(
                () => rotatePasswords(readerOf({
                    [OWNER]: wrongOwner!,
                    [PREVIOUS]: wrongPrevious!,
                    [API]: scene.apiUrl,
                })),
                StepFailure,
            );
            assertStrictEquals(failure.step, 'connect');
            const line = rotationErrorLineOf(
                failure.step,
                failure.failure,
            );
            assertNamesNoSecret([...scene.secrets, ...wrong], line);
            assertEquals(line, {
                level: 'error',
                step: 'connect',
                code: BAD_PASSWORD,
                message: 'password authentication failed for user'
                    + ` "${scene.ownerLogin}"`,
            });
            assert(
                await verifiersOf(scene.root, scene.roles) === before,
                'a verifier changed',
            );
            assertEquals(
                await signsIn(scene.previousOwnerUrl),
                [scene.ownerLogin],
            );
            assertEquals(
                await signsIn(scene.previousApiUrl),
                [scene.apiLogin],
            );
        });
    });

    // The fallback takes 28P01 alone. Once a rotation has made
    // the new password live, a login set NOLOGIN passes its
    // password check and is refused for the role: 28000. A
    // wider catch would sign in with the previous URL, whose
    // password no longer stands, and report 28P01.
    Deno.test('a sign-in refused for a reason not its password never'
        + ' falls back', async () => {
        await withScene('nologin', async (scene) => {
            const read = readerOf(inputsOf(scene));
            await rotatePasswords(read);
            await scene.root.unsafe(
                `ALTER ROLE ${quotedIdentifier(scene.ownerLogin)}`
                    + ' NOLOGIN',
            );
            const failure = await assertRejects(
                () => rotatePasswords(read),
                StepFailure,
            );
            assertStrictEquals(failure.step, 'connect');
            const line = rotationErrorLineOf(
                failure.step,
                failure.failure,
            );
            assertNamesNoSecret(scene.secrets, line);
            assertEquals(line, {
                level: 'error',
                step: 'connect',
                code: NO_LOGIN,
                message: `role "${scene.ownerLogin}" is not permitted`
                    + ' to log in',
            });
            // What a fallback would have met: Postgres asks the
            // password before the role's LOGIN, so the previous
            // URL is refused for its password even now.
            assertStrictEquals(
                await refusalOf(scene.previousOwnerUrl),
                BAD_PASSWORD,
            );
        });
    });

    Deno.test('an open api connection survives a rotation and a new'
        + ' one is refused', async () => {
        await withScene('open', async (scene) => {
            // One connection: were it closed, the second read
            // would open another with the old password and be
            // refused, never answered from another backend.
            const open = postgres(scene.previousApiUrl, {
                max: 1,
                fetch_types: false,
                onnotice: () => {},
            });
            try {
                const before = await backendPid(open);
                await rotatePasswords(readerOf(inputsOf(scene)));
                assertStrictEquals(await backendPid(open), before);
                assertStrictEquals(
                    await refusalOf(scene.previousApiUrl),
                    BAD_PASSWORD,
                );
            } finally {
                await open.end();
            }
        });
    });
}
