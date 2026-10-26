import {
    assertEquals,
    assertInstanceOf,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    SQLITE_READER_BUSY_TIMEOUT_MS,
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SqliteConnection,
    SqliteDriverError,
    type SqliteBind,
    type SqliteRow,
} from '../api/sqlite-protocol.ts';

function cell(
    rows: readonly SqliteRow[],
    column: string,
): SqliteBind {
    const row = rows[0];
    if (row === undefined) {
        throw new Error('expected a sqlite row');
    }
    const value = row[column];
    if (value === undefined) {
        throw new Error(
            'expected sqlite column ' + column,
        );
    }
    return value;
}

async function closeBoth(
    reader: SqliteConnection | undefined,
    writer: SqliteConnection | undefined,
): Promise<void> {
    const errors: unknown[] = [];
    for (const connection of [reader, writer]) {
        if (connection === undefined) continue;
        try {
            await connection.close();
        } catch (caught) {
            errors.push(caught);
        }
    }
    const first = errors[0];
    if (first !== undefined) throw first;
}

async function removeIfPresent(
    path: string,
): Promise<void> {
    try {
        await Deno.remove(path);
    } catch (caught) {
        if (caught instanceof Deno.errors.NotFound) {
            return;
        }
        throw caught;
    }
}

async function assertGone(
    path: string,
): Promise<void> {
    await assertRejects(
        () => Deno.stat(path),
        Deno.errors.NotFound,
    );
}

Deno.test('sqlite worker seat opens wal and hides'
    + ' an uncommitted insert', async () => {
    const file = await Deno.makeTempFile({
        prefix: 'fa-sqlite-',
    });
    let writer: SqliteConnection | undefined;
    let reader: SqliteConnection | undefined;
    try {
        writer = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        reader = await SqliteConnection.open(
            file,
            'reader',
            SQLITE_READER_BUSY_TIMEOUT_MS,
        );
        assertStrictEquals(
            cell(
                await writer.query(
                    'PRAGMA journal_mode',
                    [],
                ),
                'journal_mode',
            ),
            'wal',
        );
        assertStrictEquals(
            cell(
                await writer.query(
                    'PRAGMA synchronous',
                    [],
                ),
                'synchronous',
            ),
            0,
        );
        // SQLite names this result column timeout,
        // not busy_timeout.
        assertStrictEquals(
            cell(
                await writer.query(
                    'PRAGMA busy_timeout',
                    [],
                ),
                'timeout',
            ),
            30_000,
        );
        assertStrictEquals(
            cell(
                await reader.query(
                    'PRAGMA query_only',
                    [],
                ),
                'query_only',
            ),
            1,
        );
        assertStrictEquals(
            cell(
                await reader.query(
                    'PRAGMA busy_timeout',
                    [],
                ),
                'timeout',
            ),
            0,
        );
        // Create outside the transaction so the
        // reader sees the table and not the row.
        await writer.exec(
            'CREATE TABLE probe (n INTEGER)',
            [],
        );
        await writer.begin(true);
        await writer.exec(
            'INSERT INTO probe (n) VALUES (?)',
            [1],
        );
        assertStrictEquals(
            cell(
                await reader.query(
                    'SELECT count(*) AS n FROM probe',
                    [],
                ),
                'n',
            ),
            0,
        );
        await writer.commit();
        assertStrictEquals(
            cell(
                await reader.query(
                    'SELECT count(*) AS n FROM probe',
                    [],
                ),
                'n',
            ),
            1,
        );
        await Deno.stat(file);
        await Deno.stat(file + '-wal');
        await Deno.stat(file + '-shm');
        // Reader first. The last close unlinks
        // after its database close, so a sidecar
        // that close recreates is removed too.
        await reader.close();
        await writer.close();
        await assertGone(file);
        await assertGone(file + '-wal');
        await assertGone(file + '-shm');
    } finally {
        await closeBoth(reader, writer);
        await removeIfPresent(file);
        await removeIfPresent(file + '-wal');
        await removeIfPresent(file + '-shm');
    }
});

Deno.test('sqlite close unlinks only after the'
    + ' last connection', async () => {
    const file = await Deno.makeTempFile({
        prefix: 'fa-sqlite-',
    });
    let writer: SqliteConnection | undefined;
    let survivor: SqliteConnection | undefined;
    let reader: SqliteConnection | undefined;
    let closing: Promise<void> | undefined;
    try {
        writer = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        await writer.exec(
            'CREATE TABLE probe (n INTEGER)',
            [],
        );
        await writer.exec(
            'INSERT INTO probe (n) VALUES (?)',
            [1],
        );
        closing = writer.close();
        survivor = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        await survivor.exec(
            'INSERT INTO probe (n) VALUES (?)',
            [2],
        );
        await closing;
        await Deno.stat(file);
        reader = await SqliteConnection.open(
            file,
            'reader',
            SQLITE_READER_BUSY_TIMEOUT_MS,
        );
        assertStrictEquals(
            cell(
                await reader.query(
                    'SELECT count(*) AS n FROM probe',
                    [],
                ),
                'n',
            ),
            2,
        );
        await reader.close();
        reader = undefined;
        await survivor.close();
        survivor = undefined;
        await assertGone(file);
        await assertGone(file + '-wal');
        await assertGone(file + '-shm');
    } finally {
        let closeError: unknown;
        if (closing !== undefined) {
            try {
                await closing;
            } catch (caught) {
                closeError = caught;
            }
        }
        await closeBoth(reader, survivor);
        await closeBoth(writer, undefined);
        await removeIfPresent(file);
        await removeIfPresent(file + '-wal');
        await removeIfPresent(file + '-shm');
        if (closeError !== undefined) throw closeError;
    }
});

Deno.test('a guarded query rejects a bad'
    + ' savepoint name before rollback', async () => {
    const file = await Deno.makeTempFile({
        prefix: 'fa-sqlite-',
    });
    let writer: SqliteConnection | undefined;
    try {
        writer = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        const connection = writer;
        const error = await assertRejects(
            () => connection.guardedQuery(
                '9bad',
                'SELECT 1',
                [],
            ),
            SqliteDriverError,
            'savepoint name is not an identifier',
        );
        assertEquals(
            error.message.startsWith(
                'sqlite savepoint rollback failed:',
            ),
            false,
        );
    } finally {
        await closeBoth(undefined, writer);
        await removeIfPresent(file);
        await removeIfPresent(file + '-wal');
        await removeIfPresent(file + '-shm');
    }
});

Deno.test('a failed savepoint undo keeps the'
    + ' statement error', async () => {
    const file = await Deno.makeTempFile({
        prefix: 'fa-sqlite-',
    });
    let writer: SqliteConnection | undefined;
    try {
        writer = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        const connection = writer;
        const name = 'fa_gone';
        // The statement releases the savepoint, so
        // ROLLBACK TO cannot find it. That undo
        // failure must still carry the release.
        const error = await assertRejects(
            () => connection.guardedQuery(
                name,
                'RELEASE ' + name,
                [],
            ),
            SqliteDriverError,
            'sqlite savepoint rollback failed:',
        );
        const released = 'no such savepoint: ' + name;
        assertEquals(
            error.message,
            'sqlite savepoint rollback failed: '
            + released,
        );
        assertStrictEquals(error.errcode, 0);
        assertInstanceOf(
            error.cause, SqliteDriverError,
        );
        assertEquals(error.cause.message, released);
        assertStrictEquals(error.cause.errcode, 0);
    } finally {
        await closeBoth(undefined, writer);
        await removeIfPresent(file);
        await removeIfPresent(file + '-wal');
        await removeIfPresent(file + '-shm');
    }
});

// A shell grep that fails looks like no matches.
// Read the modules and fail in the test instead.
const IMPORT_NODE_SQLITE = new RegExp(
    String.raw`(?:from|import)\s*\(?\s*`
        + String.raw`['"]node:sqlite['"]`,
);
const IMPORT_WORKER = new RegExp(
    String.raw`(?:from|import)\s*\(?\s*['"]`
        + String.raw`[^'"]*sqlite-worker\.ts['"]`,
);

function codeOf(source: string): string {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n')
        .map((line) => line.replace(/\/\/.*$/, ''))
        .join('\n');
}

async function walkTs(root: string): Promise<string[]> {
    const files: string[] = [];
    for await (const entry of Deno.readDir(root)) {
        const path = root + '/' + entry.name;
        if (entry.isDirectory) {
            files.push(...await walkTs(path));
        } else if (
            entry.isFile && entry.name.endsWith('.ts')
        ) {
            files.push(path);
        }
    }
    return files;
}

Deno.test('only the sqlite worker imports'
    + ' node:sqlite', async () => {
    const hits: string[] = [];
    const importers: string[] = [];
    const roots = [
        'api',
        'server',
        'shared',
        'web-app',
    ];
    for (const root of roots) {
        for (const path of await walkTs(root)) {
            const code = codeOf(
                await Deno.readTextFile(path),
            );
            if (IMPORT_NODE_SQLITE.test(code)) {
                hits.push(path);
            }
            if (IMPORT_WORKER.test(code)) {
                importers.push(path);
            }
        }
    }
    hits.sort();
    importers.sort();
    assertEquals(hits, ['api/sqlite-worker.ts']);
    assertEquals(importers, []);
});
