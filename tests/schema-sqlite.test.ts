import {
    assert,
    assertEquals,
    assertRejects,
    assertStringIncludes,
} from '@std/assert';
import { BODY_INDEXED_PATH } from
    '../api/schema-postgres.ts';
import {
    SQLITE_DROP_SCHEMA,
    SQLITE_SCHEMA,
} from '../api/schema-sqlite.ts';
import {
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SqliteConnection,
    type SqliteBind,
    type SqliteRow,
} from '../api/sqlite-protocol.ts';
import {
    decodeIdentifier,
    generateIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';

const STAMP = '2026-10-25T00:00:00.000000Z';

const INSERT_PAIR =
    `INSERT INTO fa_message_pairs (
        id, operation_id, path, name, supersedes,
        requester_identity_id, method, response_at,
        request, request_salt, request_hash,
        request_secrets, request_secrets_hash,
        response, response_salt, response_hash,
        response_secrets, response_secrets_hash,
        pair_hash
    ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, ?,
        ?, ?, ?,
        ?, ?,
        ?
    )`;

const CATALOG =
    `SELECT type, name, sql
    FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'`;

const PAIR_COLUMNS = [
    ['id', 'BLOB'],
    ['operation_id', 'BLOB'],
    ['path', 'TEXT'],
    ['name', 'TEXT'],
    ['supersedes', 'BLOB'],
    ['requester_identity_id', 'TEXT'],
    ['method', 'TEXT'],
    ['response_at', 'TEXT'],
    ['request', 'BLOB'],
    ['request_salt', 'BLOB'],
    ['request_hash', 'BLOB'],
    ['request_secrets', 'BLOB'],
    ['request_secrets_hash', 'BLOB'],
    ['response', 'BLOB'],
    ['response_salt', 'BLOB'],
    ['response_hash', 'BLOB'],
    ['response_secrets', 'BLOB'],
    ['response_secrets_hash', 'BLOB'],
    ['pair_hash', 'BLOB'],
] as const;

function pairBinds(
    path: string,
    method: string,
    requestSalt: Uint8Array,
    pairHash: Uint8Array,
): SqliteBind[] {
    return [
        decodeIdentifier(generateIdentifier()),
        decodeIdentifier(generateIdentifier()),
        path,
        'pair',
        decodeIdentifier(NIL_IDENTIFIER),
        generateIdentifier(),
        method,
        STAMP,
        new Uint8Array(0),
        requestSalt,
        new Uint8Array(32),
        new Uint8Array(0),
        new Uint8Array(32),
        new Uint8Array(0),
        new Uint8Array(16),
        new Uint8Array(32),
        new Uint8Array(0),
        new Uint8Array(32),
        pairHash,
    ];
}

async function removeQuiet(
    path: string,
): Promise<void> {
    try {
        await Deno.remove(path);
    } catch (error) {
        if (!(error instanceof Deno.errors.NotFound)) {
            throw error;
        }
    }
}

async function withWriter(
    body: (
        db: SqliteConnection,
        file: string,
    ) => Promise<void>,
): Promise<void> {
    const file = await Deno.makeTempFile({
        prefix: 'fa-schema-',
        suffix: '.sqlite',
    });
    let db: SqliteConnection | undefined;
    try {
        db = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        await body(db, file);
    } finally {
        try {
            await db?.close();
        } finally {
            await removeQuiet(file);
            await removeQuiet(`${file}-wal`);
            await removeQuiet(`${file}-shm`);
        }
    }
}

async function catalog(
    db: SqliteConnection,
): Promise<readonly SqliteRow[]> {
    return await db.query(CATALOG, []);
}

function sqlOf(
    rows: readonly SqliteRow[],
    name: string,
): string {
    const row = rows.find((item) =>
        item['name'] === name
    );
    assert(row !== undefined, name);
    const sql = row['sql'];
    assert(typeof sql === 'string', name);
    return sql;
}

function assertObjects(
    rows: readonly SqliteRow[],
): void {
    assert(rows.some((row) =>
        row['type'] === 'table'
        && row['name'] === 'fa_message_pairs'
    ));
    assert(rows.some((row) =>
        row['type'] === 'table'
        && row['name'] === 'fa_message_pairs_body_entry'
    ));
    assert(rows.some((row) =>
        row['type'] === 'table'
        && row['name'] === 'schema_marker'
    ));
    assert(rows.some((row) =>
        row['type'] === 'index'
        && row['name'] === 'fa_message_pairs_document'
    ));
    assert(rows.some((row) =>
        row['type'] === 'index'
        && row['name'] === 'fa_message_pairs_collection'
    ));
    assert(rows.some((row) =>
        row['type'] === 'index'
        && row['name'] === 'fa_message_pairs_succession'
    ));
    assert(rows.some((row) =>
        row['type'] === 'trigger'
        && row['name']
            === 'fa_message_pairs_body_entry_insert'
    ));
    for (const row of rows) {
        assert(
            row['name'] !== 'fa_message_pairs_request_id',
        );
        assert(row['name'] !== 'fa_message_pairs_body');
    }
    const pairs = sqlOf(rows, 'fa_message_pairs');
    assertStringIncludes(
        pairs,
        'CONSTRAINT fa_message_pairs_pkey'
            + ' PRIMARY KEY (id)',
    );
    assertStringIncludes(pairs, 'STRICT');
    assertStringIncludes(
        sqlOf(rows, 'fa_message_pairs_body_entry'),
        'PRIMARY KEY (key, value, pair_id)',
    );
    assert(
        !sqlOf(rows, 'fa_message_pairs_body_entry')
            .includes('REFERENCES'),
    );
    assertStringIncludes(
        sqlOf(rows, 'schema_marker'),
        'CHECK ("only" = 1)',
    );
    const succession = sqlOf(
        rows,
        'fa_message_pairs_succession',
    );
    assertStringIncludes(
        succession,
        'CREATE UNIQUE INDEX',
    );
    assertStringIncludes(
        succession,
        "WHERE method IN ('PUT', 'DELETE')",
    );
    const trigger = sqlOf(
        rows,
        'fa_message_pairs_body_entry_insert',
    );
    assertStringIncludes(
        trigger,
        `NEW.path = '${BODY_INDEXED_PATH}'`,
    );
    assertStringIncludes(
        trigger,
        'fa_message_body_json(NEW.response)',
    );
    assertStringIncludes(
        trigger,
        "je.type = 'text'",
    );
}

async function insertPair(
    db: SqliteConnection,
    path: string,
    method: string,
    requestSalt: Uint8Array,
    pairHash: Uint8Array,
): Promise<void> {
    await db.query(
        INSERT_PAIR,
        pairBinds(
            path,
            method,
            requestSalt,
            pairHash,
        ),
    );
}

// Preparing an INSERT resolves
// fa_message_body_json even when WHEN is
// false. Drop the trigger until Task 3
// registers that function.
async function withChecks(
    body: (db: SqliteConnection) => Promise<void>,
): Promise<void> {
    await withWriter(async (db) => {
        await db.exec(SQLITE_SCHEMA);
        await db.exec(
            'DROP TRIGGER'
                + ' fa_message_pairs_body_entry_insert',
        );
        await body(db);
    });
}

Deno.test('the schema script cites no default', () => {
    assert(!SQLITE_SCHEMA.includes('DEFAULT'));
    assert(!SQLITE_SCHEMA.includes('COLLATE'));
    assert(!SQLITE_SCHEMA.includes('USING gin'));
    assert(!SQLITE_SCHEMA.includes(
        'fa_message_pairs_request_id',
    ));
    assertStringIncludes(
        SQLITE_SCHEMA,
        `NEW.path = '${BODY_INDEXED_PATH}'`,
    );
    assertStringIncludes(
        SQLITE_DROP_SCHEMA,
        'DROP TABLE IF EXISTS'
            + ' fa_message_pairs_body_entry;',
    );
    assertStringIncludes(
        SQLITE_DROP_SCHEMA,
        'DROP TABLE IF EXISTS fa_message_pairs;',
    );
    assertStringIncludes(
        SQLITE_DROP_SCHEMA,
        'DROP TABLE IF EXISTS schema_marker;',
    );
});

Deno.test(
    'sqlite master lists the ledger objects',
    async () => {
        await withWriter(async (db) => {
            await db.exec(SQLITE_SCHEMA);
            await db.exec(SQLITE_SCHEMA);
            const rows = await catalog(db);
            assertObjects(rows);
            const described = await db.query(
                `SELECT name, type,
                    "notnull" AS not_null
                FROM pragma_table_info(
                    'fa_message_pairs'
                )
                ORDER BY cid`,
                [],
            );
            assertEquals(
                described.length,
                PAIR_COLUMNS.length,
            );
            for (
                let i = 0;
                i < PAIR_COLUMNS.length;
                i++
            ) {
                const expected = PAIR_COLUMNS[i]!;
                const row = described[i]!;
                assertEquals(row['name'], expected[0]);
                assertEquals(row['type'], expected[1]);
                assertEquals(row['not_null'], 1);
            }
            const entry = await db.query(
                `SELECT name, type,
                    "notnull" AS not_null, pk
                FROM pragma_table_info(
                    'fa_message_pairs_body_entry'
                )
                ORDER BY cid`,
                [],
            );
            assertEquals(entry.length, 3);
            assertEquals(entry[0]!['name'], 'pair_id');
            assertEquals(entry[0]!['type'], 'BLOB');
            assertEquals(entry[0]!['not_null'], 1);
            assertEquals(entry[0]!['pk'], 3);
            assertEquals(entry[1]!['name'], 'key');
            assertEquals(entry[1]!['type'], 'TEXT');
            assertEquals(entry[1]!['not_null'], 1);
            assertEquals(entry[1]!['pk'], 1);
            assertEquals(entry[2]!['name'], 'value');
            assertEquals(entry[2]!['type'], 'TEXT');
            assertEquals(entry[2]!['not_null'], 1);
            assertEquals(entry[2]!['pk'], 2);
            const marker = await db.query(
                `SELECT name, type, pk
                FROM pragma_table_info(
                    'schema_marker'
                )`,
                [],
            );
            assertEquals(marker.length, 1);
            assertEquals(marker[0]!['name'], 'only');
            assertEquals(marker[0]!['type'], 'INTEGER');
            assertEquals(marker[0]!['pk'], 1);
            const fks = await db.query(
                `SELECT count(*) AS n
                FROM pragma_foreign_key_list(
                    'fa_message_pairs_body_entry'
                )`,
                [],
            );
            assertEquals(fks[0]!['n'], 0);
        });
    },
);

Deno.test('a valid pair row inserts', async () => {
    await withChecks(async (db) => {
        await insertPair(
            db,
            '/checks/',
            'PUT',
            new Uint8Array(16),
            new Uint8Array(32),
        );
        const rows = await db.query(
            `SELECT path, method,
                length(id) AS id_length,
                length(request) AS request_length,
                length(request_secrets)
                    AS request_secrets_length,
                length(response) AS response_length,
                length(response_secrets)
                    AS response_secrets_length,
                length(request_salt) AS salt_length,
                length(pair_hash) AS hash_length
            FROM fa_message_pairs`,
            [],
        );
        assertEquals(rows.length, 1);
        const row = rows[0]!;
        assertEquals(row['path'], '/checks/');
        assertEquals(row['method'], 'PUT');
        assertEquals(row['id_length'], 16);
        assertEquals(row['request_length'], 0);
        assertEquals(row['request_secrets_length'], 0);
        assertEquals(row['response_length'], 0);
        assertEquals(
            row['response_secrets_length'],
            0,
        );
        assertEquals(row['salt_length'], 16);
        assertEquals(row['hash_length'], 32);
    });
});

Deno.test(
    'fa_message_pairs_path_chk rejects path x',
    async () => {
        await withChecks(async (db) => {
            const error = await assertRejects(
                () => insertPair(
                    db,
                    'x',
                    'PUT',
                    new Uint8Array(16),
                    new Uint8Array(32),
                ),
                Error,
            );
            assertStringIncludes(
                error.message,
                'fa_message_pairs_path_chk',
            );
        });
    },
);

Deno.test(
    'fa_message_pairs_method_chk rejects put',
    async () => {
        await withChecks(async (db) => {
            const error = await assertRejects(
                () => insertPair(
                    db,
                    '/checks/',
                    'put',
                    new Uint8Array(16),
                    new Uint8Array(32),
                ),
                Error,
            );
            assertStringIncludes(
                error.message,
                'fa_message_pairs_method_chk',
            );
        });
    },
);

Deno.test(
    'fa_message_pairs_request_salt_chk rejects'
        + ' a 15-byte salt',
    async () => {
        await withChecks(async (db) => {
            const error = await assertRejects(
                () => insertPair(
                    db,
                    '/checks/',
                    'PUT',
                    new Uint8Array(15),
                    new Uint8Array(32),
                ),
                Error,
            );
            assertStringIncludes(
                error.message,
                'fa_message_pairs_request_salt_chk',
            );
        });
    },
);

Deno.test(
    'fa_message_pairs_pair_hash_chk rejects'
        + ' a 31-byte digest',
    async () => {
        await withChecks(async (db) => {
            const error = await assertRejects(
                () => insertPair(
                    db,
                    '/checks/',
                    'PUT',
                    new Uint8Array(16),
                    new Uint8Array(31),
                ),
                Error,
            );
            assertStringIncludes(
                error.message,
                'fa_message_pairs_pair_hash_chk',
            );
        });
    },
);

Deno.test(
    'drop removes the tables and keeps the file',
    async () => {
        await withWriter(async (db, file) => {
            await db.exec(SQLITE_SCHEMA);
            await db.exec(SQLITE_DROP_SCHEMA);
            const gone = await catalog(db);
            assertEquals(gone.length, 0);
            const stat = await Deno.stat(file);
            assert(stat.isFile);
            await db.exec(SQLITE_SCHEMA);
            assertObjects(await catalog(db));
        });
    },
);
