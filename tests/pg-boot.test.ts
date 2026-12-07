import {
    assert,
    assertEquals,
    assertFalse,
    assertInstanceOf,
    assertMatch,
    assertNotMatch,
    assertRejects,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { join } from '@std/path';
import { mailOf, type Mail } from '../api/mail.ts';
import { alwaysSent, MemoryMailSender } from '../api/mail-memory.ts';
import {
    boot,
    readListenEnv,
    resolveBuild,
} from '../server/boot.ts';
import {
    assertBootable,
    assertLedgerRoot,
    assertNoLegacyMessageTables,
    assertServingPrivileges,
    assertUtf8,
    bootErrorMessage,
    LEDGER_ROOT_ABSENT,
    LEGACY_MESSAGE_TABLES,
    NO_ARGUMENTS,
    SERVING_LOGIN_HOLDS,
    UTF8_REQUIRED,
} from '../server/postgres-gate.ts';
import { connectPostgres } from
    '../api/postgres-client.ts';
import { BuildMismatch } from '../server/git-sha.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { MAIL_TEST_ORIGIN } from './fixtures/mail-handler.ts';
import {
    TEST_COMMIT,
    TEST_GIT_SHA,
} from './fixtures/running-commit.ts';
import { toolchainEnv } from './fixtures/toolchain-env.ts';
import type { SqlClient } from
    '../api/postgres-client.ts';
import {
    API_URL,
    createOwnerSchema,
    dropOwnerSchema,
    OWNER_URL,
} from './fixtures/postgres-logins.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import {
    ownerTransaction,
    PostgresBackend,
    quotedIdentifier,
} from '../api/backend-postgres.ts';
import {
    FENCED_PAIR_COLUMNS,
    VISIBLE_PAIR_COLUMNS,
} from '../api/db.ts';
import { seedPostgres } from '../server/seed.ts';
import { testHashPassword } from './mock-seed.ts';

// The serve verb's main, as the compiled binary calls it.
const MAIN_PROGRAM = 'import { main } from '
    + `'${import.meta.resolve('../server/boot.ts')}';\n`
    + 'Deno.exit(await main('
    + `new URL('file:///nowhere/site/'), Deno.args));\n`;

// main in a child, as the compiled binary runs it. The
// child is `deno run` with the program on stdin, and never
// `deno eval`, which holds every permission whatever flags
// it is given: `writeGrant` is all this child may write.
// It gets only the toolchain's variables and `env`.
async function mainChild(
    env: Readonly<Record<string, string>>,
    writeGrant: readonly string[],
): Promise<Deno.ChildProcess> {
    const child = new Deno.Command('deno', {
        args: [
            'run', '--frozen', '--config', 'deno.json',
            '--no-prompt',
            '--allow-env', '--allow-net', '--allow-read',
            ...writeGrant, '-',
        ],
        signal: AbortSignal.timeout(60_000),
        clearEnv: true,
        env: { ...toolchainEnv(), ...env },
        stdin: 'piped',
        stdout: 'piped',
        stderr: 'piped',
    }).spawn();
    const stdin = child.stdin.getWriter();
    await stdin.write(new TextEncoder().encode(MAIN_PROGRAM));
    await stdin.close();
    return child;
}

// The three mail names a serve needs, its mail an outbox
// at `outbox`.
function mailEnvOver(outbox: string): Record<string, string> {
    return {
        FA_MAIL_TRANSPORT: 'outbox:' + outbox,
        FA_MAIL_FROM: 'boot@localhost',
        FA_PUBLIC_ORIGIN: 'http://localhost:8080',
    };
}

// A mail for a boot run in this process: the Postgres
// suite pins statements, the gates, and the listen, never
// delivery.
function recordingMail(): Mail {
    return mailOf(
        new MemoryMailSender(alwaysSent),
        MAIL_TEST_ORIGIN,
        Date.now,
    );
}

// Unit pins stay Postgres-free. Live SHOW runs only
// when FA_POSTGRES_OWNER_URL is set (./test-postgres), and
// the live boot only when FA_POSTGRES_API_URL is set, too.

function fakeClient(
    rows: Record<string, unknown>[],
): {
    readonly sql: SqlClient;
    readonly texts: string[];
    readonly values: unknown[][];
} {
    const texts: string[] = [];
    const values: unknown[][] = [];
    const sql: SqlClient = {
        query: <T>(
            strings: TemplateStringsArray,
            ...bound: unknown[]
        ) => {
            texts.push(strings.join(''));
            values.push(bound);
            return Promise.resolve(rows as T[]);
        },
        begin: async (fn) => fn(sql),
        unsafe: async <T>(query: string) => {
            texts.push(query);
            return [] as T[];
        },
        end: async () => {},
    };
    return { sql, texts, values };
}

Deno.test('assertUtf8 accepts UTF8', async () => {
    const fake = fakeClient([
        { server_encoding: 'UTF8' },
    ]);
    await assertUtf8(fake.sql);
    assertMatch(
        fake.texts[0] ?? '',
        /SHOW server_encoding/,
    );
});

Deno.test('assertUtf8 rejects SQL_ASCII', async () => {
    const fake = fakeClient([
        { server_encoding: 'SQL_ASCII' },
    ]);
    const error = await assertRejects(
        () => assertUtf8(fake.sql),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(error.message, UTF8_REQUIRED);
});

Deno.test('assertUtf8 rejects a missing encoding row',
async () => {
    const fake = fakeClient([]);
    const error = await assertRejects(
        () => assertUtf8(fake.sql),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(error.message, UTF8_REQUIRED);
});

Deno.test('assertLedgerRoot reads the root row', async () => {
    const empty = fakeClient([]);
    const error = await assertRejects(
        () => assertLedgerRoot(empty.sql),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(error.message, LEDGER_ROOT_ABSENT);
    const rooted = fakeClient([
        { id: '00000000-0000-0000-0000-000000000000' },
    ]);
    await assertLedgerRoot(rooted.sql);
    assertEquals(rooted.values[0], [
        '/migrations/', '0000-root',
        '00000000-0000-0000-0000-000000000000',
    ]);
});

Deno.test('readListenEnv requires the three secrets', () => {
    assertThrows(
        () => readListenEnv((name) => ({
            FA_JWT_HMAC_SIGNING_KEY: 'k',
            FA_PORT: '8080',
        }[name])),
        Error, 'missing required env FA_POSTGRES_API_URL',
    );
    assertThrows(
        () => readListenEnv((name) => ({
            FA_POSTGRES_API_URL: 'postgres://x',
            FA_PORT: '8080',
        }[name])),
        Error, 'missing required env FA_JWT_HMAC_SIGNING_KEY',
    );
    assertThrows(
        () => readListenEnv((name) => ({
            FA_POSTGRES_API_URL: 'postgres://x',
            FA_JWT_HMAC_SIGNING_KEY: 'k',
        }[name])),
        Error, 'missing required env FA_PORT',
    );
    assertThrows(
        () => readListenEnv((name) => ({
            FA_POSTGRES_API_URL: 'postgres://x',
            FA_JWT_HMAC_SIGNING_KEY: 'k',
            FA_PORT: 'nope',
        }[name])),
        Error, 'FA_PORT must be an integer',
    );
    const env = readListenEnv((name) => ({
        FA_POSTGRES_API_URL: 'postgres://x',
        FA_JWT_HMAC_SIGNING_KEY: 'k',
        FA_PORT: '8080',
        FA_TRUSTED_PROXY_HOPS: '10.0.0.1',
    }[name]));
    assertStrictEquals(env.port, 8080);
    assertStrictEquals(env.trustedProxyHops, '10.0.0.1');
});

Deno.test('readListenEnv reads by name, never the bag', () => {
    const seen: string[] = [];
    const read = (name: string): string | undefined => {
        seen.push(name);
        return {
            FA_POSTGRES_API_URL: 'postgres://u@h/d',
            FA_JWT_HMAC_SIGNING_KEY: 'k',
            FA_PORT: '8080',
        }[name];
    };
    const env = readListenEnv(read);
    assertStrictEquals(env.port, 8080);
    assertStrictEquals(env.trustedProxyHops, undefined);
    assertEquals(seen.sort(), [
        'FA_JWT_HMAC_SIGNING_KEY',
        'FA_PORT',
        'FA_POSTGRES_API_URL',
        'FA_TRUSTED_PROXY_HOPS',
    ]);
});

Deno.test('assertLedgerRoot treats 42P01 as absent',
async () => {
    const err = Object.assign(
        new Error('undefined_table'),
        { code: '42P01' },
    );
    const sql: SqlClient = {
        query: () => Promise.reject(err),
        begin: async (fn) => fn(sql),
        unsafe: async () => [],
        end: async () => {},
    };
    const error = await assertRejects(
        () => assertLedgerRoot(sql),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(error.message, LEDGER_ROOT_ABSENT);
});

Deno.test('assertLedgerRoot rethrows any error but 42P01',
async () => {
    const err = Object.assign(
        new Error('insufficient_privilege'),
        { code: '42501' },
    );
    const sql: SqlClient = {
        query: () => Promise.reject(err),
        begin: async (fn) => fn(sql),
        unsafe: async () => [],
        end: async () => {},
    };
    const error = await assertRejects(
        () => assertLedgerRoot(sql),
    );
    assertStrictEquals(error, err);
});

Deno.test('LEDGER_ROOT_ABSENT says to seed', () => {
    assertStrictEquals(
        LEDGER_ROOT_ABSENT,
        'ledger root absent; seed with ./bin/postgres-seed',
    );
});

Deno.test('bootErrorMessage never echoes a URL', () => {
    assertStrictEquals(
        bootErrorMessage(new Error(
            'connect postgres://user:pw@h/db',
        )),
        'boot failed',
    );
    assertStrictEquals(
        bootErrorMessage(new Error(LEDGER_ROOT_ABSENT)),
        LEDGER_ROOT_ABSENT,
    );
    assertStrictEquals(
        bootErrorMessage(
            new Error(LEGACY_MESSAGE_TABLES),
        ),
        LEGACY_MESSAGE_TABLES,
    );
});

Deno.test('bootErrorMessage passes the port refusal through',
() => {
    const refusal = 'FA_PORT must be an integer 1-65535';
    assertStrictEquals(
        bootErrorMessage(new Error(refusal)),
        refusal,
    );
});

Deno.test('bootErrorMessage passes the privilege refusal through',
() => {
    assertStrictEquals(
        bootErrorMessage(new Error(SERVING_LOGIN_HOLDS + 'UPDATE')),
        SERVING_LOGIN_HOLDS + 'UPDATE',
    );
    assertStrictEquals(
        bootErrorMessage(new Error('serving login')),
        'boot failed',
    );
});

// What a login the fence binds answers: no fenced right.
const NO_FENCED_RIGHT = {
    selects: [false, false, false, false, false, false, false],
    update: false,
    delete: false,
    temporary: false,
} as const;

Deno.test('assertServingPrivileges serves a login holding none',
async () => {
    await assertServingPrivileges(
        fakeClient([{ ...NO_FENCED_RIGHT }]).sql,
    );
});

Deno.test('assertServingPrivileges names the right it holds',
async () => {
    const fake = fakeClient([{ ...NO_FENCED_RIGHT, update: true }]);
    const error = await assertRejects(
        () => assertServingPrivileges(fake.sql),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(error.message, SERVING_LOGIN_HOLDS + 'UPDATE');
});

Deno.test('assertServingPrivileges names every right in order',
async () => {
    const all = {
        selects: [true, true, true, true, true, true, true],
        update: true,
        delete: true,
        temporary: true,
    };
    const error = await assertRejects(
        () => assertServingPrivileges(fakeClient([all]).sql),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(
        error.message,
        SERVING_LOGIN_HOLDS
        + 'SELECT request, SELECT request_salt,'
        + ' SELECT request_secrets, SELECT request_secrets_hash,'
        + ' SELECT response_secrets, SELECT response_secrets_hash,'
        + ' SELECT pair_hash, UPDATE, DELETE, TEMPORARY',
    );
});

Deno.test('boot gates before it listens', () => {
    const src = Deno.readTextFileSync('server/boot.ts');
    const gates = src.indexOf('assertBootable(');
    const listen = src.indexOf('listenHttp(');
    assert(gates >= 0);
    assert(listen >= 0);
    assert(gates < listen);
});

Deno.test('boot refuses legacy message tables',
async () => {
    const present = fakeClient([
        { rel: 'requests' },
    ]);
    const error = await assertRejects(
        () => assertNoLegacyMessageTables(
            present.sql,
        ),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(error.message, LEGACY_MESSAGE_TABLES);
    const absent = fakeClient([
        { rel: null },
        { rel: null },
    ]);
    await assertNoLegacyMessageTables(
        absent.sql,
    );
});

Deno.test('boot refuses leftover pairs table',
async () => {
    const present = fakeClient([
        { rel: 'pairs' },
    ]);
    const error = await assertRejects(
        () => assertNoLegacyMessageTables(
            present.sql,
        ),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(error.message, LEGACY_MESSAGE_TABLES);
});

Deno.test('boot refuses argv before connecting', async () => {
    const error = await assertRejects(
        () => resolveBuild(
            (name) => ({
                FA_POSTGRES_API_URL: 'postgres://user:pw@h/db',
                FA_JWT_HMAC_SIGNING_KEY: 'k',
                FA_PORT: '8080',
            }[name]),
            ['--seed-mock-data'],
        ),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(error.message, NO_ARGUMENTS);
    assertStrictEquals(
        bootErrorMessage(new Error(NO_ARGUMENTS)),
        NO_ARGUMENTS,
    );
});

// Port 1 refuses at once, so a boot that reached the
// connection would reject with another error.
Deno.test('boot refuses a worktree that is not FA_GIT_SHA'
    + ' before connecting',
async () => {
    const otherBuildSha = 'fedcba9876543210fedcba9876543210fedcba98';
    const error = await assertRejects(
        () => resolveBuild(
            (name) => ({
                FA_POSTGRES_API_URL: 'postgres://user:pw@127.0.0.1:1/db',
                FA_JWT_HMAC_SIGNING_KEY: 'k',
                FA_PORT: '8080',
                FA_GIT_SHA: TEST_GIT_SHA,
                FA_GIT_COMMIT_LOG: otherBuildSha + ' 1795240408 Other',
            }[name]),
            [],
        ),
    );
    assertInstanceOf(error, BuildMismatch);
    assertStrictEquals(error.gitSha, TEST_GIT_SHA);
    assertStrictEquals(error.buildSha, otherBuildSha);
});

// Port 1 refuses at once, and a refused connection reads
// 'boot failed': a boot that names the absent variable
// stopped before it connected. The child may write
// nothing, and needs to: no outbox is made for an env
// that is refused.
for (const absent of [
    'FA_MAIL_TRANSPORT', 'FA_MAIL_FROM', 'FA_PUBLIC_ORIGIN',
]) {
    Deno.test('a boot without ' + absent + ' refuses before'
        + ' connecting',
    async () => {
        const env: Record<string, string> = {
            FA_POSTGRES_API_URL: 'postgres://user:pw@127.0.0.1:1/db',
            FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
            FA_PORT: '8080',
            FA_GIT_SHA: TEST_GIT_SHA,
            FA_GIT_COMMIT_LOG: TEST_GIT_SHA + ' 1795240408',
            ...mailEnvOver('/nowhere/fa-outbox'),
        };
        delete env[absent];
        const run = await (await mainChild(env, [])).output();
        const stderr = new TextDecoder().decode(run.stderr);
        assertStrictEquals(run.code, 1, stderr);
        assertStrictEquals(run.stdout.length, 0);
        const lines = stderr.split('\n')
            .filter((line) => line !== '');
        assertStrictEquals(lines.length, 1, stderr);
        const line = JSON.parse(lines[0]!) as Record<string, unknown>;
        assertEquals(
            [line['level'], line['message'], line['gitSha']],
            ['error', 'missing required env ' + absent, TEST_GIT_SHA],
        );
    });
}

Deno.test('bootErrorMessage maps seed leftovers to boot failed',
() => {
    assertStrictEquals(
        bootErrorMessage(new Error(
            'database is not empty; refuse to seed',
        )),
        'boot failed',
    );
});

if (OWNER_URL === undefined || OWNER_URL === '') {
    Deno.test(
        'live SHOW skipped without FA_POSTGRES_OWNER_URL',
        { ignore: true }, // FA_POSTGRES_OWNER_URL is unset
        () => {},
    );
} else {
    // A local const keeps its narrowing inside closures;
    // an import does not.
    const ownerUrl = OWNER_URL;
    Deno.test('live SHOW server_encoding is UTF8',
    async () => {
        const sql = connectPostgres(ownerUrl);
        try {
            await assertUtf8(sql);
        } finally {
            await sql.end();
        }
    });
    if (API_URL === undefined || API_URL === '') {
        Deno.test(
            'live boot as api skipped without FA_POSTGRES_API_URL',
            { ignore: true }, // FA_POSTGRES_API_URL is unset
            () => {},
        );
    } else {
        const apiUrl = API_URL;

        function urlWithSearchPath(
            url: string,
            schema: string,
        ): string {
            const parsed = new URL(url);
            parsed.searchParams.set('search_path', schema);
            return parsed.href;
        }

        // A port the kernel just handed out and took back.
        function vacantPort(): number {
            const listener = Deno.listen({
                hostname: '127.0.0.1',
                port: 0,
            });
            const port = listener.addr.port;
            listener.close();
            return port;
        }

        // A fenced schema a bootstrap seed filled, as the
        // api login sees it, for one body; dropped after.
        async function withSeededSchema(
            suffix: string,
            body: (apiSchemaUrl: string) => Promise<void>,
        ): Promise<void> {
            const schema = (
                Deno.env.get('FA_SCHEMA_NAME')
                ?? 'fa_test_' + String(Date.now()) + '_'
                    + String(Deno.pid)
            ) + suffix;
            const owner = connectPostgres(
                urlWithSearchPath(ownerUrl, schema),
            );
            try {
                await createOwnerSchema(owner, schema);
                await seedPostgres(
                    owner,
                    new BackedDbAdapter(
                        new PostgresBackend(owner),
                        async () => {},
                        () => {},
                    ),
                    'bootstrap',
                    {
                        hashPassword: testHashPassword,
                        write: () => {},
                    },
                );
                await body(urlWithSearchPath(apiUrl, schema));
            } finally {
                try {
                    await dropOwnerSchema(owner, schema);
                } finally {
                    await owner.end();
                }
            }
        }

        // A ground its serve child never made is no error
        // here: what that child did wrong is its test's to
        // say.
        const REMOVE_PROGRAM = 'try {\n'
            + '    Deno.removeSync(Deno.args[0], { recursive: true });\n'
            + '} catch (error) {\n'
            + '    if (!(error instanceof Deno.errors.NotFound)) {\n'
            + '        throw error;\n'
            + '    }\n'
            + '}\n';

        // bin/test-postgres grants this process no write, so
        // it can make no directory of its own. A serve
        // child's ground is a path under the temp directory
        // that names nothing yet: it is all the child may
        // write, and boot makes the outbox there. A second
        // child, granted that path and nothing else, removes
        // it, so the run leaves nothing behind. The path is
        // canonical: a symlinked spelling of a granted path
        // is not granted.
        async function withChildGround(
            body: (ground: string) => Promise<void>,
        ): Promise<void> {
            const ground = join(
                Deno.realPathSync(Deno.env.get('TMPDIR') ?? '/tmp'),
                'fa-pg-boot-' + generateIdentifier(),
            );
            try {
                await body(ground);
            } finally {
                const removal = await new Deno.Command('deno', {
                    args: [
                        'run', '--no-prompt',
                        '--allow-write=' + ground,
                        '-', ground,
                    ],
                    signal: AbortSignal.timeout(60_000),
                    clearEnv: true,
                    env: toolchainEnv(),
                    stdin: 'piped',
                    stdout: 'null',
                    stderr: 'piped',
                }).spawn();
                const stdin = removal.stdin.getWriter();
                await stdin.write(
                    new TextEncoder().encode(REMOVE_PROGRAM),
                );
                await stdin.close();
                const removed = await removal.output();
                assertStrictEquals(
                    removed.code, 0,
                    new TextDecoder().decode(removed.stderr),
                );
            }
        }

        // Boot's SHOW, to_regclass, and root-row reads, and
        // /status's probe, as the api login on a schema a
        // seed filled and fenced.
        Deno.test('live boot as api listens and answers /status',
        async () => {
            await withSeededSchema('_boot', async (postgresUrl) => {
                const env: Record<string, string> = {
                    FA_POSTGRES_API_URL: postgresUrl,
                    FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
                    FA_PORT: String(vacantPort()),
                    FA_GIT_SHA: TEST_GIT_SHA,
                };
                const read = (name: string) => env[name];
                const running = await boot(
                    readListenEnv(read),
                    '/unused',
                    await resolveBuild(read, [], TEST_COMMIT),
                    recordingMail(),
                );
                try {
                    const answer = await fetch(
                        'http://127.0.0.1:' + String(running.port)
                        + '/status',
                        { headers: { accept: 'application/json' } },
                    );
                    const body = await answer.json() as {
                        readonly up: boolean;
                    };
                    assertStrictEquals(answer.status, 200);
                    assertStrictEquals(body.up, true);
                } finally {
                    await running.close();
                }
            });
        });

        // A held port fails the listen after the gates opened
        // the pool: boot ends the pool and rethrows the
        // listen's own error. pg_stat_activity counts the
        // backends the pool left, by the application name.
        Deno.test('a boot on a held port ends its pool',
        async () => {
            await withSeededSchema('_held', async (postgresUrl) => {
                const application = 'fa-test-held-port-'
                    + String(Deno.pid);
                const named = new URL(postgresUrl);
                named.searchParams.set(
                    'application_name', application,
                );
                const held = Deno.listen({ port: 0 });
                try {
                    const env: Record<string, string> = {
                        FA_POSTGRES_API_URL: named.href,
                        FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
                        FA_PORT: String(held.addr.port),
                        FA_GIT_SHA: TEST_GIT_SHA,
                    };
                    const read = (name: string) => env[name];
                    const build = await resolveBuild(
                        read, [], TEST_COMMIT,
                    );
                    const error = await assertRejects(
                        () => boot(
                            readListenEnv(read), '/unused', build,
                            recordingMail(),
                        ),
                    );
                    assertInstanceOf(error, Deno.errors.AddrInUse);
                } finally {
                    held.close();
                }
                const probe = connectPostgres(ownerUrl);
                try {
                    const rows = await probe.query<{
                        backends: number;
                    }>`
                        SELECT count(*)::int AS backends
                        FROM pg_stat_activity
                        WHERE application_name = ${application}
                    `;
                    assertEquals(rows.map((row) => row.backends), [0]);
                } finally {
                    await probe.end();
                }
            });
        });

        // main as the serve verb runs it, in a child, so its
        // stdout is the listening line itself. The log names
        // the build, so the child never reads the worktree.
        // With the mail names set it listens, and the line
        // names the transport's kind and nothing else of the
        // mail env.
        Deno.test('the listening line names the build', async () => {
            await withSeededSchema('_listening', (postgresUrl) =>
                withChildGround(async (ground) => {
                    const child = await mainChild({
                        FA_POSTGRES_API_URL: postgresUrl,
                        FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
                        FA_PORT: String(vacantPort()),
                        FA_GIT_SHA: TEST_GIT_SHA,
                        FA_GIT_COMMIT_LOG: TEST_GIT_SHA + ' 1795240408',
                        ...mailEnvOver(join(ground, 'fa-outbox')),
                    }, ['--allow-write=' + ground]);
                    const stderr = new Response(child.stderr).text();
                    const reader = child.stdout
                        .pipeThrough(new TextDecoderStream())
                        .getReader();
                    let stdout = '';
                    while (!stdout.includes('\n')) {
                        const chunk = await reader.read();
                        if (chunk.done) break;
                        stdout += chunk.value;
                    }
                    if (stdout.includes('\n')) child.kill('SIGTERM');
                    await reader.cancel();
                    const status = await child.status;
                    const failure = await stderr;
                    assertStrictEquals(status.code, 0, failure);
                    const line = JSON.parse(
                        stdout.slice(0, stdout.indexOf('\n')),
                    ) as Record<string, unknown>;
                    assertStrictEquals(line['message'], 'listening');
                    assertStrictEquals(line['gitSha'], TEST_GIT_SHA);
                    assertStrictEquals(line['mailTransport'], 'outbox');
                    assertEquals(Object.keys(line), [
                        'at', 'level', 'message', 'port', 'gitSha',
                        'mailTransport',
                    ]);
                }));
        });

        // Boot's gates as the api login, on one schema the
        // owner empties before each test; do not share it.
        const gatesSchema = (
            Deno.env.get('FA_SCHEMA_NAME')
            ?? 'fa_test_' + String(Date.now()) + '_'
                + String(Deno.pid)
        ) + '_gates';
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, gatesSchema),
        );
        const api = connectPostgres(
            urlWithSearchPath(apiUrl, gatesSchema),
        );
        const ownerAdapter = new BackedDbAdapter(
            new PostgresBackend(owner),
            async () => {},
            () => {},
        );

        Deno.test.beforeAll(async () => {
            // A pooled connection starts a max_lifetime timer
            // when its socket connects; open both before
            // test one (see pg-ledger-seed.test.ts).
            await owner.query`SELECT 1`;
            await api.query`SELECT 1`;
        });

        Deno.test.afterAll(async () => {
            try {
                await dropOwnerSchema(owner, gatesSchema);
            } finally {
                try {
                    await owner.end();
                } finally {
                    await api.end();
                }
            }
        });

        async function emptySchema(): Promise<void> {
            await dropOwnerSchema(owner, gatesSchema);
            await createOwnerSchema(owner, gatesSchema);
        }

        // The master era: message_pairs and its marker row.
        async function masterEraSchema(): Promise<void> {
            await emptySchema();
            await owner.unsafe(
                'CREATE TABLE message_pairs (id integer);'
                + ' CREATE TABLE schema_marker ('
                + ' "only" boolean PRIMARY KEY CHECK ("only"));'
                + ' INSERT INTO schema_marker VALUES (true);'
                + ' GRANT SELECT ON schema_marker TO fa_api;',
            );
        }

        Deno.test('boot refuses a master-era database', async () => {
            await masterEraSchema();
            const error = await assertRejects(
                () => assertBootable(api),
            ) as Error;
            assertStrictEquals(
                error.message,
                LEGACY_MESSAGE_TABLES,
            );
        });

        // Each legacy name alone in an empty schema.
        Deno.test('boot refuses each legacy table alone',
        async () => {
            for (const name of [
                'pairs', 'requests', 'responses',
                'message_pairs', 'schema_marker',
            ]) {
                await emptySchema();
                await owner.unsafe(
                    'CREATE TABLE ' + quotedIdentifier(name)
                    + ' (id integer)',
                );
                const error = await assertRejects(
                    () => assertBootable(api),
                ) as Error;
                assertStrictEquals(
                    error.message,
                    LEGACY_MESSAGE_TABLES,
                    name,
                );
            }
        });

        Deno.test('the seed refuses a master-era database',
        async () => {
            await masterEraSchema();
            const error = await assertRejects(
                () => assertNoLegacyMessageTables(owner),
            ) as Error;
            assertStrictEquals(
                error.message,
                LEGACY_MESSAGE_TABLES,
            );
        });

        // What a pre-0h ledger binary's seed left: a fenced
        // ledger with its root, and a marker row fa_api reads.
        Deno.test('a pre-0h ledger database is legacy', async () => {
            await emptySchema();
            await seedPostgres(owner, ownerAdapter, 'bootstrap', {
                hashPassword: testHashPassword,
                write: () => {},
            });
            await owner.unsafe(
                'CREATE TABLE schema_marker ('
                + ' "only" boolean PRIMARY KEY CHECK ("only"));'
                + ' INSERT INTO schema_marker VALUES (true);'
                + ' GRANT SELECT ON schema_marker TO fa_api;',
            );
            const error = await assertRejects(
                () => assertBootable(api),
            ) as Error;
            assertStrictEquals(
                error.message,
                LEGACY_MESSAGE_TABLES,
            );
        });

        Deno.test('a fresh seed passes the legacy gate', async () => {
            await emptySchema();
            await seedPostgres(owner, ownerAdapter, 'bootstrap', {
                hashPassword: testHashPassword,
                write: () => {},
            });
            await assertNoLegacyMessageTables(api);
        });

        Deno.test('boot refuses a table with no root', async () => {
            await emptySchema();
            await seedPostgres(owner, ownerAdapter, 'bootstrap', {
                hashPassword: testHashPassword,
                write: () => {},
            });
            await owner.unsafe(
                "DELETE FROM fa_message_pairs"
                + " WHERE path = '/migrations/'",
            );
            const error = await assertRejects(
                () => assertBootable(api),
            ) as Error;
            assertStrictEquals(error.message, LEDGER_ROOT_ABSENT);
        });

        Deno.test('boot serves a fresh seed', async () => {
            await emptySchema();
            await seedPostgres(owner, ownerAdapter, 'bootstrap', {
                hashPassword: testHashPassword,
                write: () => {},
            });
            await assertBootable(api);
            const marker = await owner.query<{
                rel: string | null;
            }>`
                SELECT to_regclass('schema_marker')::text AS rel
            `;
            assertEquals(marker.map((row) => row.rel), [null]);
        });

        // A table's owner passes every row policy, so an owner
        // login serving voids the fence: boot names its rights.
        Deno.test('boot as an owner member is refused,'
            + ' naming its rights',
        async () => {
            await emptySchema();
            await seedPostgres(owner, ownerAdapter, 'bootstrap', {
                hashPassword: testHashPassword,
                write: () => {},
            });
            const error = await assertRejects(
                () => assertBootable(owner),
            ) as Error;
            assertInstanceOf(error, Error);
            assertStrictEquals(
                error.message,
                SERVING_LOGIN_HOLDS
                + 'SELECT request, SELECT request_salt,'
                + ' SELECT request_secrets, SELECT request_secrets_hash,'
                + ' SELECT response_secrets, SELECT response_secrets_hash,'
                + ' SELECT pair_hash, UPDATE, DELETE, TEMPORARY',
            );
            assertFalse(/postgres:\/\//.test(error.message));
            assertStrictEquals(
                bootErrorMessage(error),
                error.message,
            );
        });

        // The fenced and the visible columns are the table's,
        // each once, so a new column cannot fall outside both
        // and go unmeasured; the fenced in table order.
        Deno.test('fenced and visible columns are the table\'s',
        async () => {
            await emptySchema();
            await seedPostgres(owner, ownerAdapter, 'bootstrap', {
                hashPassword: testHashPassword,
                write: () => {},
            });
            const rows = await owner.query<{
                column_name: string;
            }>`
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = 'fa_message_pairs'
                ORDER BY ordinal_position
            `;
            const columns = rows.map((row) => row.column_name);
            assertEquals(
                [...columns].sort(),
                [...VISIBLE_PAIR_COLUMNS, ...FENCED_PAIR_COLUMNS]
                    .sort(),
            );
            const fenced: readonly string[] = FENCED_PAIR_COLUMNS;
            assertEquals(
                columns.filter((column) => fenced.includes(column)),
                [...FENCED_PAIR_COLUMNS],
            );
        });

        // Each fenced column alone, hand-granted to fa_api by
        // fa_owner and revoked after: boot names that right.
        Deno.test('boot names each fenced column fa_api reads',
        async () => {
            await emptySchema();
            await seedPostgres(owner, ownerAdapter, 'bootstrap', {
                hashPassword: testHashPassword,
                write: () => {},
            });
            for (const column of FENCED_PAIR_COLUMNS) {
                const quoted = quotedIdentifier(column);
                await ownerTransaction(owner, (tx) => tx.unsafe(
                    'GRANT SELECT (' + quoted + ')'
                    + ' ON fa_message_pairs TO fa_api',
                ));
                try {
                    const error = await assertRejects(
                        () => assertBootable(api),
                    ) as Error;
                    assertStrictEquals(
                        error.message,
                        SERVING_LOGIN_HOLDS + 'SELECT ' + column,
                    );
                } finally {
                    await ownerTransaction(owner, (tx) => tx.unsafe(
                        'REVOKE SELECT (' + quoted + ')'
                        + ' ON fa_message_pairs FROM fa_api',
                    ));
                }
            }
            await assertBootable(api);
        });

        // The serve verb's one failure line, from main in a
        // child, as the compiled binary writes it. The mail
        // names are set and the outbox is the child's to
        // write, so the boot reaches the gates.
        async function failedServeLine(
            postgresUrl: string,
        ): Promise<Readonly<Record<string, unknown>>> {
            let stderr = '';
            await withChildGround(async (ground) => {
                const child = await mainChild({
                    FA_POSTGRES_API_URL: postgresUrl,
                    FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
                    FA_PORT: String(vacantPort()),
                    FA_GIT_SHA: TEST_GIT_SHA,
                    FA_GIT_COMMIT_LOG: TEST_GIT_SHA + ' 1795240408',
                    ...mailEnvOver(join(ground, 'fa-outbox')),
                }, ['--allow-write=' + ground]);
                const run = await child.output();
                stderr = new TextDecoder().decode(run.stderr);
                assertStrictEquals(run.code, 1, stderr);
            });
            assertNotMatch(stderr, /postgres:\/\//);
            const lines = stderr.split('\n')
                .filter((line) => line !== '');
            assertStrictEquals(lines.length, 1, stderr);
            return JSON.parse(lines[0]!) as Record<string, unknown>;
        }

        // A masked boot failure keeps the fault's code, as
        // the seed's does, and nothing else of the fault.
        function assertFailedWith(
            line: Readonly<Record<string, unknown>>,
            code: string,
        ): void {
            assertEquals(
                [line['level'], line['message'], line['gitSha'],
                    line['code']],
                ['error', 'boot failed', TEST_GIT_SHA, code],
            );
        }

        Deno.test('a boot refused the root read names 42501',
        async () => {
            await emptySchema();
            await seedPostgres(owner, ownerAdapter, 'bootstrap', {
                hashPassword: testHashPassword,
                write: () => {},
            });
            await ownerTransaction(owner, (tx) => tx.unsafe(
                'REVOKE ALL ON fa_message_pairs FROM fa_api',
            ));
            assertFailedWith(
                await failedServeLine(
                    urlWithSearchPath(apiUrl, gatesSchema),
                ),
                '42501',
            );
        });

        Deno.test('a boot with a wrong password names 28P01',
        async () => {
            const wrongPassword = 'not-the-api-password';
            const wrong = new URL(apiUrl);
            wrong.password = wrongPassword;
            const line = await failedServeLine(wrong.href);
            assertFailedWith(line, '28P01');
            assertNotMatch(
                JSON.stringify(line), new RegExp(wrongPassword),
            );
        });
    }
}
