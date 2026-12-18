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
    HEARTBEAT_NOT_BELOW_ACCESS_TTL,
    HEARTBEAT_SECONDS_MALFORMED,
    LEDGER_ROOT_ABSENT,
    LEGACY_MESSAGE_TABLES,
    NO_ARGUMENTS,
    SERVING_LOGIN_HOLDS,
    SIGNING_KEY_TOO_SHORT,
    STREAMS_PER_IDENTITY_ABOVE_PROCESS,
    STREAMS_PER_IDENTITY_MALFORMED,
    STREAMS_PER_PROCESS_MALFORMED,
    UTF8_REQUIRED,
} from '../server/postgres-gate.ts';
import { CLIENT_ADDRESS_MALFORMED } from '../server/client-address.ts';
import { DRAIN_TIMEOUT_MS } from '../server/http-server.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { OPEN_FRAME } from '../shared/notification-frames.ts';
import {
    nextFrame,
    streamToken,
    withinDeadline,
} from './fixtures/notification-stream.ts';
import { connectPostgres } from
    '../api/postgres-client.ts';
import { BuildMismatch } from '../server/git-sha.ts';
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
import { WRITE_BUDGET_SPENT } from '../api/write-budget.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// The serve verb's main, as the compiled binary calls it.
const MAIN_PROGRAM = 'import { main } from '
    + `'${import.meta.resolve('../server/boot.ts')}';\n`
    + 'Deno.exit(await main('
    + `new URL('file:///nowhere/site/'), Deno.args));\n`;

// The three notification limits at their ruled values, as
// an operator's environment supplies them.
const NOTIFICATION_ENV = {
    FA_NOTIFICATION_STREAMS_PER_IDENTITY: '16',
    FA_NOTIFICATION_STREAMS_PER_PROCESS: '1024',
    FA_NOTIFICATION_HEARTBEAT_SECONDS: '20',
} as const;

// Where a served caller's address is read: the socket, as on
// every stack but production's.
const CLIENT_ADDRESS_ENV = { FA_CLIENT_ADDRESS: 'socket' } as const;

// Everything readListenEnv reads, at a value it reads.
const LISTEN_ENV: Readonly<Record<string, string>> = {
    FA_POSTGRES_API_URL: 'postgres://u@h/d',
    FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
    FA_PORT: '8080',
    ...NOTIFICATION_ENV,
    ...CLIENT_ADDRESS_ENV,
};

// What readListenEnv refuses LISTEN_ENV with the given
// values in place, or undefined when it reads it.
function listenRefusal(
    changes: Readonly<Record<string, string | undefined>>,
): string | undefined {
    const env = { ...LISTEN_ENV, ...changes };
    try {
        readListenEnv((name) => env[name]);
    } catch (error: unknown) {
        assertInstanceOf(error, Error);
        return error.message;
    }
    return undefined;
}

// Each limit's name and the refusal of a value that is not
// an integer of at least one.
const NOTIFICATION_LIMITS = [
    [
        'FA_NOTIFICATION_STREAMS_PER_IDENTITY',
        STREAMS_PER_IDENTITY_MALFORMED,
    ],
    [
        'FA_NOTIFICATION_STREAMS_PER_PROCESS',
        STREAMS_PER_PROCESS_MALFORMED,
    ],
    [
        'FA_NOTIFICATION_HEARTBEAT_SECONDS',
        HEARTBEAT_SECONDS_MALFORMED,
    ],
] as const;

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
            FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
            FA_PORT: '8080',
            ...NOTIFICATION_ENV,
            ...CLIENT_ADDRESS_ENV,
        }[name])),
        Error, 'missing required env FA_POSTGRES_API_URL',
    );
    assertThrows(
        () => readListenEnv((name) => ({
            FA_POSTGRES_API_URL: 'postgres://x',
            FA_PORT: '8080',
            ...NOTIFICATION_ENV,
            ...CLIENT_ADDRESS_ENV,
        }[name])),
        Error, 'missing required env FA_JWT_HMAC_SIGNING_KEY',
    );
    assertThrows(
        () => readListenEnv((name) => ({
            FA_POSTGRES_API_URL: 'postgres://x',
            FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
            ...NOTIFICATION_ENV,
            ...CLIENT_ADDRESS_ENV,
        }[name])),
        Error, 'missing required env FA_PORT',
    );
    assertThrows(
        () => readListenEnv((name) => ({
            FA_POSTGRES_API_URL: 'postgres://x',
            FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
            FA_PORT: 'nope',
            ...NOTIFICATION_ENV,
            ...CLIENT_ADDRESS_ENV,
        }[name])),
        Error, 'FA_PORT must be an integer',
    );
    const env = readListenEnv((name) => ({
        FA_POSTGRES_API_URL: 'postgres://x',
        FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
        FA_PORT: '8080',
        ...NOTIFICATION_ENV,
        ...CLIENT_ADDRESS_ENV,
    }[name]));
    assertStrictEquals(env.port, 8080);
    assertStrictEquals(env.clientAddressSource, 'socket');
});

// RFC 7518 section 3.2: an HS256 key is at least 32 bytes,
// counted in UTF-8, so eleven three-byte characters pass.
Deno.test('readListenEnv refuses a signing key under 32 bytes',
() => {
    const key = (value: string) => listenRefusal({
        FA_JWT_HMAC_SIGNING_KEY: value,
    });
    assertStrictEquals(key('k'.repeat(31)), SIGNING_KEY_TOO_SHORT);
    assertStrictEquals(key('k'.repeat(32)), undefined);
    assertStrictEquals(key('\u20ac'.repeat(11)), undefined);
    assertStrictEquals(
        bootErrorMessage(new Error(SIGNING_KEY_TOO_SHORT)),
        SIGNING_KEY_TOO_SHORT,
    );
});

Deno.test('readListenEnv reads by name, never the bag', () => {
    const seen: string[] = [];
    const read = (name: string): string | undefined => {
        seen.push(name);
        return {
            FA_POSTGRES_API_URL: 'postgres://u@h/d',
            FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
            FA_PORT: '8080',
            ...NOTIFICATION_ENV,
            ...CLIENT_ADDRESS_ENV,
        }[name];
    };
    const env = readListenEnv(read);
    assertStrictEquals(env.port, 8080);
    assertEquals(seen.sort(), [
        'FA_CLIENT_ADDRESS',
        'FA_JWT_HMAC_SIGNING_KEY',
        'FA_NOTIFICATION_HEARTBEAT_SECONDS',
        'FA_NOTIFICATION_STREAMS_PER_IDENTITY',
        'FA_NOTIFICATION_STREAMS_PER_PROCESS',
        'FA_PORT',
        'FA_POSTGRES_API_URL',
    ]);
});

// No limit has a default: an absent or empty one refuses
// as FA_PORT's does.
Deno.test('readListenEnv requires the three notification limits',
() => {
    for (const [name] of NOTIFICATION_LIMITS) {
        for (const absent of [undefined, '']) {
            assertStrictEquals(
                listenRefusal({ [name]: absent }),
                'missing required env ' + name,
                name,
            );
        }
    }
    assertEquals(
        readListenEnv((name) => LISTEN_ENV[name]).notifications,
        {
            streamsPerIdentity: 16,
            streamsPerProcess: 1024,
            heartbeatSeconds: 20,
        },
    );
});

// 2^53 + 1 is digits alone, but no safe integer.
Deno.test('readListenEnv refuses a limit below one or not an integer',
() => {
    for (const [name, refusal] of NOTIFICATION_LIMITS) {
        for (const value of [
            '0', '1.5', 'x', '-3', '9007199254740993',
        ]) {
            assertStrictEquals(
                listenRefusal({ [name]: value }),
                refusal,
                name + '=' + value,
            );
        }
    }
});

Deno.test('readListenEnv refuses an identity cap above the process cap',
() => {
    assertStrictEquals(
        listenRefusal({
            FA_NOTIFICATION_STREAMS_PER_IDENTITY: '1025',
        }),
        STREAMS_PER_IDENTITY_ABOVE_PROCESS,
    );
    assertStrictEquals(
        listenRefusal({
            FA_NOTIFICATION_STREAMS_PER_IDENTITY: '1024',
        }),
        undefined,
    );
});

// A stream that never reaches a heartbeat is a failed open
// to the client, so the heartbeat comes inside one access
// lifetime.
Deno.test('readListenEnv refuses a heartbeat as long as the access token',
() => {
    assertStrictEquals(
        listenRefusal({ FA_NOTIFICATION_HEARTBEAT_SECONDS: '900' }),
        HEARTBEAT_NOT_BELOW_ACCESS_TTL,
    );
    const env = readListenEnv((name) => ({
        ...LISTEN_ENV,
        FA_NOTIFICATION_HEARTBEAT_SECONDS: '899',
    })[name]);
    assertStrictEquals(env.notifications.heartbeatSeconds, 899);
});

// FA_CLIENT_ADDRESS has no default, and names the socket or
// the edge's one header, spelled as the edge's documentation
// does: any other value would let a client choose its count.
// FA_TRUSTED_PROXY_HOPS, which it replaced, is never read.
Deno.test('readListenEnv requires where a client address is read',
() => {
    for (const absent of [undefined, '']) {
        assertStrictEquals(
            listenRefusal({ FA_CLIENT_ADDRESS: absent }),
            'missing required env FA_CLIENT_ADDRESS',
        );
        assertStrictEquals(
            listenRefusal({
                FA_CLIENT_ADDRESS: absent,
                FA_TRUSTED_PROXY_HOPS: '10.0.0.1',
            }),
            'missing required env FA_CLIENT_ADDRESS',
        );
    }
    for (const value of [
        'Socket', 'header', 'header:x-forwarded-for',
        'header:CF-Connecting-IP', ' socket',
    ]) {
        assertStrictEquals(
            listenRefusal({ FA_CLIENT_ADDRESS: value }),
            CLIENT_ADDRESS_MALFORMED,
            value,
        );
    }
    assertStrictEquals(
        bootErrorMessage(new Error(CLIENT_ADDRESS_MALFORMED)),
        CLIENT_ADDRESS_MALFORMED,
    );
    for (const [given, source] of [
        ['socket', 'socket'],
        ['header:cf-connecting-ip', 'header'],
    ] as const) {
        const env = readListenEnv((name) => ({
            ...LISTEN_ENV,
            FA_CLIENT_ADDRESS: given,
            FA_TRUSTED_PROXY_HOPS: '10.0.0.1',
        })[name]);
        assertStrictEquals(env.clientAddress, given);
        assertStrictEquals(env.clientAddressSource, source);
    }
});

Deno.test('bootErrorMessage passes each notification refusal through',
() => {
    for (const refusal of [
        STREAMS_PER_IDENTITY_MALFORMED,
        STREAMS_PER_PROCESS_MALFORMED,
        HEARTBEAT_SECONDS_MALFORMED,
        STREAMS_PER_IDENTITY_ABOVE_PROCESS,
        HEARTBEAT_NOT_BELOW_ACCESS_TTL,
    ]) {
        assertStrictEquals(
            bootErrorMessage(new Error(refusal)), refusal,
        );
    }
});

// A variable set to another's value: the refusal names the
// variable it read, and nothing of what it held.
Deno.test('a notification refusal never echoes its value', () => {
    const misplaced = 'postgres://u:secret@h/d';
    const error = assertThrows(() => readListenEnv((name) => ({
        ...LISTEN_ENV,
        FA_NOTIFICATION_STREAMS_PER_IDENTITY: misplaced,
    })[name]));
    const message = bootErrorMessage(error);
    assertStrictEquals(message, STREAMS_PER_IDENTITY_MALFORMED);
    assertNotMatch(message, /secret/);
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
                FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
                FA_PORT: '8080',
                ...NOTIFICATION_ENV,
                ...CLIENT_ADDRESS_ENV,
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
                FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
                FA_PORT: '8080',
                FA_GIT_SHA: TEST_GIT_SHA,
                ...NOTIFICATION_ENV,
                ...CLIENT_ADDRESS_ENV,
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
            ...NOTIFICATION_ENV,
            ...CLIENT_ADDRESS_ENV,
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
        // api login sees it, and the owner's adapter over it,
        // for one body; dropped after.
        async function withSeededSchema(
            suffix: string,
            body: (
                apiSchemaUrl: string,
                owner: BackedDbAdapter,
            ) => Promise<void>,
        ): Promise<void> {
            const schema = (
                Deno.env.get('FA_SCHEMA_NAME')
                ?? 'fa_test_' + String(Date.now()) + '_'
                    + String(Deno.pid)
            ) + suffix;
            const owner = connectPostgres(
                urlWithSearchPath(ownerUrl, schema),
            );
            const ownerDb = new BackedDbAdapter(
                new PostgresBackend(owner),
                async () => {},
            );
            try {
                await createOwnerSchema(owner, schema);
                await seedPostgres(
                    owner,
                    ownerDb,
                    'bootstrap',
                    {
                        hashPassword: testHashPassword,
                        write: () => {},
                    },
                );
                await body(urlWithSearchPath(apiUrl, schema), ownerDb);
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
                    ...NOTIFICATION_ENV,
                    ...CLIENT_ADDRESS_ENV,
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

        // A body just under the listener's edge, and the most
        // requests this pin sends before it gives up on a
        // refusal. A person's day of writes is 32 MiB, and each
        // padded idea keeps its body twice, in its request and
        // in its response, so the 18th is refused. Boot counts
        // on the real clock, and a run that crosses midnight UTC
        // starts the count again: twice that many still meets a
        // refusal.
        const EDGE_PADDING = 1_000_000;
        const LISTENER_TRIES = 40;

        // Boot hands its listener the served adapter, so what a
        // request writes is counted: a member who PUTs padded
        // ideas is refused once their day is spent. The memory
        // suite's twin is 'a spent identity is refused through
        // the listener' (tests/write-budget.test.ts).
        Deno.test('boot counts what a request writes', async () => {
            await withSeededSchema('_budget', async (postgresUrl, owner) => {
                const organization = generateIdentifier();
                const member = generateIdentifier();
                await seedPersonIdentity(owner, member, {
                    name: 'Member',
                    email: member.toLowerCase() + '@budget.test',
                    phone: '', bio: '',
                });
                await seedSeat(owner, organization, member, 'member');
                const token = await organizationToken(
                    member, organization,
                );
                const env: Record<string, string> = {
                    FA_POSTGRES_API_URL: postgresUrl,
                    FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
                    FA_PORT: String(vacantPort()),
                    FA_GIT_SHA: TEST_GIT_SHA,
                    ...NOTIFICATION_ENV,
                    ...CLIENT_ADDRESS_ENV,
                };
                const read = (name: string) => env[name];
                const running = await boot(
                    readListenEnv(read),
                    '/unused',
                    await resolveBuild(read, [], TEST_COMMIT),
                    recordingMail(),
                );
                try {
                    const { result: refusal } = await captureConsole(
                        'warn', async () => {
                            for (
                                let sent = 0;
                                sent < LISTENER_TRIES;
                                sent++
                            ) {
                                const response = await fetch(
                                    'http://127.0.0.1:'
                                        + String(running.port)
                                        + '/api/organizations/'
                                        + organization + '/ideas/'
                                        + generateIdentifier(),
                                    {
                                        method: 'PUT',
                                        headers: {
                                            'authorization':
                                                'Bearer ' + token,
                                            'content-type':
                                                'application/json',
                                            'operation-id':
                                                generateIdentifier(),
                                        },
                                        body: JSON.stringify(
                                            paddedIdea(),
                                        ),
                                    },
                                );
                                if (response.status !== 201) {
                                    return {
                                        status: response.status,
                                        retryAfter: response.headers
                                            .get('retry-after'),
                                        body: await response.json(),
                                    };
                                }
                                await response.body?.cancel();
                            }
                            throw new Error(
                                String(LISTENER_TRIES)
                                    + ' padded ideas all landed',
                            );
                        },
                    );
                    assertStrictEquals(refusal.status, 429);
                    assert(refusal.retryAfter !== null);
                    assertEquals(
                        refusal.body, { error: WRITE_BUDGET_SPENT },
                    );
                } finally {
                    await running.close();
                }
            });
        });

        // An idea whose problem statement is EDGE_PADDING bytes.
        function paddedIdea(): Record<string, unknown> {
            return {
                title: 'A padded idea',
                position: 1,
                problem_statement: 'x'.repeat(EDGE_PADDING),
                target_users: 't',
                proposed_solution: 's',
                expected_outcome: 'o',
                success_metrics: 'm',
                state: 'active',
            };
        }

        // Streams end before HTTP closes (spec D8), so a
        // close with a stream open waits out no drain: it
        // settles inside half of DRAIN_TIMEOUT_MS, and the
        // stream's reader is handed its end.
        Deno.test('closing a booted server with a stream open'
            + ' drains first',
        async () => {
            await withSeededSchema('_drain', async (postgresUrl) => {
                const env: Record<string, string> = {
                    FA_POSTGRES_API_URL: postgresUrl,
                    FA_JWT_HMAC_SIGNING_KEY: 'k'.repeat(64),
                    FA_PORT: String(vacantPort()),
                    FA_GIT_SHA: TEST_GIT_SHA,
                    ...NOTIFICATION_ENV,
                    ...CLIENT_ADDRESS_ENV,
                };
                const read = (name: string) => env[name];
                const running = await boot(
                    readListenEnv(read),
                    '/unused',
                    await resolveBuild(read, [], TEST_COMMIT),
                    recordingMail(),
                );
                let closing: Promise<void> | undefined;
                try {
                    const identity = generateIdentifier();
                    const response = await fetch(
                        'http://127.0.0.1:' + String(running.port)
                        + '/api/identities/' + identity
                        + '/notifications',
                        {
                            headers: {
                                authorization: 'Bearer '
                                    + await streamToken(identity),
                                'operation-id': generateIdentifier(),
                            },
                        },
                    );
                    assert(response.body !== null);
                    const reader = response.body.getReader();
                    try {
                        assertStrictEquals(response.status, 200);
                        assertStrictEquals(
                            await nextFrame(reader), OPEN_FRAME,
                        );
                        closing = running.close();
                        await withinDeadline(
                            closing, 'no close',
                            DRAIN_TIMEOUT_MS / 2,
                        );
                        assertEquals(
                            await reader.read(),
                            { done: true, value: undefined },
                        );
                    } finally {
                        await reader.cancel();
                    }
                } finally {
                    await (closing ?? running.close());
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
                        ...NOTIFICATION_ENV,
                        ...CLIENT_ADDRESS_ENV,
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
                        ...NOTIFICATION_ENV,
                        ...CLIENT_ADDRESS_ENV,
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
                    assertEquals(
                        [
                            line['streamsPerIdentity'],
                            line['streamsPerProcess'],
                            line['heartbeatSeconds'],
                        ],
                        [16, 1024, 20],
                    );
                    assertStrictEquals(line['clientAddress'], 'socket');
                    assertStrictEquals(line['mailTransport'], 'outbox');
                    assertEquals(Object.keys(line), [
                        'at', 'level', 'message', 'port', 'gitSha',
                        'streamsPerIdentity', 'streamsPerProcess',
                        'heartbeatSeconds', 'clientAddress',
                        'mailTransport',
                    ]);
                }));
        });

        // A provider's listening line comes from
        // listeningMailFieldsOf: it names the provider and
        // each purpose's stream, and holds neither the API key
        // nor the signing key. Nothing is sent: boot sends no
        // mail.
        Deno.test('the listening line names a provider and'
            + ' its streams',
        async () => {
            const apiKey = 'mail-key-that-reaches-no-log';
            const signingKey = 'signing-key-that-reaches-no-log'
                .padEnd(64, 'k');
            await withSeededSchema('_provider', async (postgresUrl) => {
                const child = await mainChild({
                    FA_POSTGRES_API_URL: postgresUrl,
                    FA_JWT_HMAC_SIGNING_KEY: signingKey,
                    FA_PORT: String(vacantPort()),
                    FA_GIT_SHA: TEST_GIT_SHA,
                    ...NOTIFICATION_ENV,
                    // Production's, and logged as given.
                    FA_CLIENT_ADDRESS: 'header:cf-connecting-ip',
                    FA_GIT_COMMIT_LOG: TEST_GIT_SHA + ' 1795240408',
                    FA_MAIL_TRANSPORT: 'provider:postmark',
                    FA_MAIL_API_KEY: apiKey,
                    FA_MAIL_STREAM_SIGN_UP: 'stream-one',
                    FA_MAIL_STREAM_INVITATION: 'stream-two',
                    FA_MAIL_STREAM_PASSWORD_RESET: 'stream-three',
                    FA_MAIL_FROM: 'boot@localhost',
                    FA_PUBLIC_ORIGIN: 'http://localhost:8080',
                }, []);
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
                const text = stdout.slice(0, stdout.indexOf('\n'));
                const line = JSON.parse(text) as
                    Record<string, unknown>;
                assertStrictEquals(line['message'], 'listening');
                assertStrictEquals(
                    line['mailTransport'], 'provider',
                );
                assertEquals(line['mailStreams'], {
                    'sign-up': 'stream-one',
                    'invitation': 'stream-two',
                    'password-reset': 'stream-three',
                });
                assertStrictEquals(
                    line['clientAddress'], 'header:cf-connecting-ip',
                );
                assertEquals(Object.keys(line), [
                    'at', 'level', 'message', 'port', 'gitSha',
                    'streamsPerIdentity', 'streamsPerProcess',
                    'heartbeatSeconds', 'clientAddress',
                    'mailTransport', 'mailStreams',
                ]);
                assertNotMatch(text, new RegExp(apiKey));
                assertNotMatch(text, new RegExp(signingKey));
                assertNotMatch(failure, new RegExp(apiKey));
                assertNotMatch(failure, new RegExp(signingKey));
            });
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
                    ...NOTIFICATION_ENV,
                    ...CLIENT_ADDRESS_ENV,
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
