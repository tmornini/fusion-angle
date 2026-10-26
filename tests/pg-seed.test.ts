import {
    assert,
    assertEquals,
    assertInstanceOf,
    assertMatch,
    assertNotMatch,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    assertLedgerRoot,
} from '../server/boot.ts';
import {
    assertEmptyDatabase,
    formatSeededCredentials,
    isDatabaseEmpty,
    parseSeedArgv,
    SEED_EXCLUSIVE_FLAGS,
    SEED_NONEMPTY,
    SEED_REVEAL_HEADER,
    seedErrorMessage,
    seedPostgres,
    serialPasswordHasher,
} from '../server/seed.ts';
import { LEGACY_MESSAGE_TABLES } from
    '../server/postgres-gate.ts';
import { connectPostgres } from
    '../api/postgres-client.ts';
import type { SqlClient } from
    '../api/postgres-client.ts';
import {
    PostgresBackend,
    PublicStillHoldsError,
} from '../api/backend-postgres.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { testHashPassword } from './mock-seed.ts';
import {
    createOwnerSchema,
    dropOwnerSchema,
    OWNER_URL,
} from './fixtures/postgres-logins.ts';

function fakeClient(
    rows: Record<string, unknown>[],
): {
    readonly sql: SqlClient;
    readonly texts: string[];
} {
    const texts: string[] = [];
    const sql: SqlClient = {
        query: <T>(
            strings: TemplateStringsArray,
            ..._values: unknown[]
        ) => {
            texts.push(strings.join(''));
            return Promise.resolve(rows as T[]);
        },
        begin: async (fn) => fn(sql),
        unsafe: async <T>(query: string) => {
            texts.push(query);
            return [] as T[];
        },
        end: async () => {},
    };
    return { sql, texts };
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function schemaName(): string {
    const base = Deno.env.get('FA_SCHEMA_NAME')
        ?? (
            'fa_test_'
            + String(Date.now())
            + '_'
            + String(Deno.pid)
        );
    const name = base + '_seed';
    if (!IDENT.test(name)) {
        throw new Error('invalid FA_SCHEMA_NAME');
    }
    return name;
}

function urlWithSearchPath(
    url: string,
    schema: string,
): string {
    const parsed = new URL(url);
    parsed.searchParams.set('search_path', schema);
    return parsed.href;
}

Deno.test('parseSeedArgv accepts one mode flag', () => {
    assertEquals(
        parseSeedArgv(['--bootstrap']),
        { kind: 'ok', mode: 'bootstrap' },
    );
    assertEquals(
        parseSeedArgv(['--mock-data']),
        { kind: 'ok', mode: 'mock-data' },
    );
});

Deno.test('parseSeedArgv help is kind help', () => {
    assertEquals(
        parseSeedArgv(['--help']),
        { kind: 'help' },
    );
    assertEquals(
        parseSeedArgv(['-h']),
        { kind: 'help' },
    );
});

Deno.test('parseSeedArgv none two unknown', () => {
    const none = parseSeedArgv([]);
    assertStrictEquals(none.kind, 'error');
    if (none.kind !== 'error') return;
    assertStrictEquals(
        none.message,
        SEED_EXCLUSIVE_FLAGS,
    );
    const two = parseSeedArgv([
        '--bootstrap', '--mock-data',
    ]);
    assertStrictEquals(two.kind, 'error');
    if (two.kind !== 'error') return;
    assertStrictEquals(
        two.message,
        SEED_EXCLUSIVE_FLAGS,
    );
    const unknown = parseSeedArgv(['--pristine']);
    assertStrictEquals(unknown.kind, 'error');
    if (unknown.kind !== 'error') return;
    assertMatch(unknown.message, /unknown/i);
});

Deno.test('seedErrorMessage never echoes a URL', () => {
    assertStrictEquals(
        seedErrorMessage(new Error(
            'connect postgres://user:pw@h/db',
        )),
        'seed failed',
    );
    assertStrictEquals(
        seedErrorMessage(new Error(SEED_NONEMPTY)),
        SEED_NONEMPTY,
    );
    assertStrictEquals(
        seedErrorMessage(
            new Error(SEED_EXCLUSIVE_FLAGS),
        ),
        SEED_EXCLUSIVE_FLAGS,
    );
});

Deno.test('seedErrorMessage says to wipe a legacy database',
() => {
    assertStrictEquals(
        seedErrorMessage(new Error(LEGACY_MESSAGE_TABLES)),
        LEGACY_MESSAGE_TABLES,
    );
});

Deno.test('seedErrorMessage names what PUBLIC still holds', () => {
    assertStrictEquals(
        seedErrorMessage(new PublicStillHoldsError([
            'database CONNECT', 'schema public CREATE',
        ])),
        'PUBLIC still holds database CONNECT,'
        + ' schema public CREATE; refuse to seed',
    );
});

Deno.test('isDatabaseEmpty is true when the table is absent',
async () => {
    const empty = fakeClient([{ message_pairs: false }]);
    assertStrictEquals(await isDatabaseEmpty(empty.sql), true);
    assertMatch(
        empty.texts[0] ?? '',
        /to_regclass\('fa_message_pairs'\)/,
    );
    assertNotMatch(empty.texts[0] ?? '', /0000-root/);
});

Deno.test('assertEmptyDatabase refuses an existing table',
async () => {
    const nonempty = fakeClient([{ message_pairs: true }]);
    const error = await assertRejects(
        () => assertEmptyDatabase(nonempty.sql),
    ) as Error;
    assertInstanceOf(error, Error);
    assertStrictEquals(error.message, SEED_NONEMPTY);
});

Deno.test('postgres-seed refuses leftover pairs before seeding',
() => {
    const src = Deno.readTextFileSync(
        'server/postgres-seed.ts',
    );
    const legacy = src.indexOf(
        'assertNoLegacyMessageTables',
    );
    const seed = src.indexOf('seedPostgres(');
    assert(legacy >= 0);
    assert(seed >= 0);
    assert(legacy < seed);
    assertStrictEquals(src.indexOf('ensureTable'), -1);
});

Deno.test('serial hasher never overlaps', async () => {
    let current = 0;
    let max = 0;
    const hash = serialPasswordHasher(async (text) => {
        current += 1;
        max = Math.max(max, current);
        await new Promise((resolve) => {
            setTimeout(resolve, 5);
        });
        current -= 1;
        return text;
    });
    await Promise.all(['a', 'b', 'c'].map((text) =>
        hash(text),
    ));
    assertStrictEquals(max, 1);
});

Deno.test('formatSeededCredentials is terminal text', () => {
    const text = formatSeededCredentials({
        identities: [{
            identityId: 'XXZruirZyAOoRpNxaDnpSA',
            username: 'demo@example.com',
            password: 'secret-once',
        }],
    });
    assert(text.includes(SEED_REVEAL_HEADER));
    assertMatch(text, /demo@example.com\tsecret-once/);
    assertNotMatch(text, /"level":/);
});

Deno.test('non-empty refuses without seeding or printing',
async () => {
    const db = sqliteDbAdapter();
    try {

        const nonempty = fakeClient([{
            message_pairs: true,
        }]);
        let wrote = false;
        const error = await assertRejects(
            () => seedPostgres(
                nonempty.sql, db, 'bootstrap', {
                    hashPassword: testHashPassword,
                    write: () => {
                        wrote = true;
                    },
                },
            ),
        ) as Error;
        assertInstanceOf(error, Error);
        assertStrictEquals(error.message, SEED_NONEMPTY);
        assertStrictEquals(wrote, false);
        assertStrictEquals(await db.hasSchema(), false);
    } finally {
        await (db.backend as SqliteBackend).close();
    }
});

Deno.test(
    'a failed landing prints no credential',
    async () => {
        const backend = new SqliteBackend();
        const db = new BackedDbAdapter(
            backend, async () => {}, () => {},
        );
        try {
            const empty = fakeClient([{
                message_pairs: false,
            }]);
            backend.refuseNextSuccessions(1);
            let wrote = false;
            await assertRejects(
                () => seedPostgres(
                    empty.sql, db, 'bootstrap', {
                        hashPassword: testHashPassword,
                        write: () => {
                            wrote = true;
                        },
                    },
                ),
            );
            assertStrictEquals(wrote, false);
            assertStrictEquals(
                await db.hasSchema(), false,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test('seedPostgres seeds when mode is required',
async () => {
    const db = sqliteDbAdapter();
    try {

        const empty = fakeClient([{
            message_pairs: false,
        }]);
        const chunks: string[] = [];
        await seedPostgres(
            empty.sql, db, 'bootstrap', {
                hashPassword: testHashPassword,
                write: (chunk) => {
                    chunks.push(chunk);
                },
            },
        );
        const printed = chunks.join('');
        assertMatch(printed, /demo@example.com\t/);
        assert(printed.includes(SEED_REVEAL_HEADER));
        assertStrictEquals(await db.hasSchema(), true);
        assertStrictEquals(chunks.length, 1);
    } finally {
        await (db.backend as SqliteBackend).close();
    }
});

Deno.test('bootstrap seed prints credentials once',
async () => {
    const db = sqliteDbAdapter();
    try {

        const empty = fakeClient([{
            message_pairs: false,
        }]);
        const chunks: string[] = [];
        await seedPostgres(
            empty.sql, db, 'bootstrap', {
                hashPassword: testHashPassword,
                write: (chunk) => {
                    chunks.push(chunk);
                },
            },
        );
        const printed = chunks.join('');
        assertMatch(printed, /demo@example.com\t/);
        assert(printed.includes(SEED_REVEAL_HEADER));
        assertStrictEquals(await db.hasSchema(), true);
        assertStrictEquals(chunks.length, 1);
    } finally {
        await (db.backend as SqliteBackend).close();
    }
});

Deno.test('mock-data seed prints every human sign-in',
async () => {
    const db = sqliteDbAdapter();
    try {

        const empty = fakeClient([{
            message_pairs: false,
        }]);
        const chunks: string[] = [];
        await seedPostgres(
            empty.sql, db, 'mock-data', {
                hashPassword: testHashPassword,
                write: (chunk) => {
                    chunks.push(chunk);
                },
            },
        );
        const printed = chunks.join('');
        assertStrictEquals(
            printed.split('\n').filter((line) =>
                line.includes('\t'),
            ).length,
            12,
        );
        assert(printed.includes(SEED_REVEAL_HEADER));
        assertStrictEquals(await db.hasSchema(), true);
    } finally {
        await (db.backend as SqliteBackend).close();
    }
});

if (OWNER_URL === undefined || OWNER_URL === '') {
    Deno.test(
        'live seed skipped without FA_POSTGRES_OWNER_URL',
        { ignore: true }, // FA_POSTGRES_OWNER_URL is unset
        () => {},
    );
} else {
    const schema = schemaName();
    const sql = connectPostgres(
        urlWithSearchPath(OWNER_URL, schema),
    );
    const backend = new PostgresBackend(sql);
    const adapter = new BackedDbAdapter(
        backend,
        async () => {},
        () => {},
    );

    Deno.test.beforeAll(async () => {
        await createOwnerSchema(sql, schema);
    });

    Deno.test.afterAll(async () => {
        try {
            await dropOwnerSchema(sql, schema);
        } finally {
            await sql.end();
        }
    });

    Deno.test('live empty bootstrap seeds then refuses',
    async () => {
        assertStrictEquals(await isDatabaseEmpty(sql), true);
        const chunks: string[] = [];
        await seedPostgres(sql, adapter, 'bootstrap', {
            hashPassword: testHashPassword,
            write: (chunk) => {
                chunks.push(chunk);
            },
        });
        await assertLedgerRoot(sql);
        assertStrictEquals(await isDatabaseEmpty(sql), false);
        assertMatch(
            chunks.join(''),
            /demo@example.com\t/,
        );
        const error = await assertRejects(
            () => seedPostgres(
                sql, adapter, 'bootstrap', {
                    hashPassword: testHashPassword,
                    write: () => {},
                },
            ),
        ) as Error;
        assertInstanceOf(error, Error);
        assertStrictEquals(error.message, SEED_NONEMPTY);
    });
}

// The seed's oracle: neither mode reads the environment.
// A Deno.test permission set denies what it omits, so
// `env: false` is the whole environment gone. read and
// write are only so the temp file can open, and
// access-token.ts's signingKey() memoizes only when
// something mints — nothing here does, so a key read
// cannot be masked by an earlier test.
Deno.test({
    name: 'seedPostgres needs no environment in'
        + ' either mode',
    permissions: {
        env: false,
        read: true,
        write: true,
    },
    fn: async () => {
        for (const mode of [
            'bootstrap', 'mock-data',
        ] as const) {
            const db = sqliteDbAdapter();
            try {
                const empty = fakeClient([{
                    message_pairs: false,
                }]);
                await seedPostgres(
                    empty.sql, db, mode, {
                        hashPassword: testHashPassword,
                        write: () => {},
                    },
                );
                assertStrictEquals(
                    await db.hasSchema(), true,
                );
            } finally {
                await (db.backend as SqliteBackend)
                    .close();
            }
        }
    },
});

Deno.test('the seed wrapper runs without the signing key',
() => {
    const src = Deno.readTextFileSync('bin/postgres-seed');
    assertNotMatch(src, /(FA_)?JWT_HMAC_SIGNING_KEY/);
});
