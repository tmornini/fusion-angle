// SQLite StorageBackend. Each connection is a worker.
// The pool waits on a timer; busy_timeout stays on the
// worker. A statement does not yield.

import {
    MissingTableError,
    type CollectionHeadRead,
    type StorageBackend,
    type Tx,
    type TxMode,
} from './db.ts';
import {
    SQLITE_READER_BUSY_TIMEOUT_MS,
    SQLITE_READER_COUNT,
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SQLITE_WRITER_COUNT,
    SQLITE_ACQUIRE_TIMEOUT_MS,
    SqliteConnection,
    SqliteDriverError,
    type SqliteBind,
    type SqliteRow,
} from './sqlite-protocol.ts';
import {
    SQLITE_DROP_SCHEMA,
    SQLITE_SCHEMA,
} from './schema-sqlite.ts';
import {
    SQLITE_LEADING_PARAMETERS,
    SQLITE_PARAMETERS_PER_ROW,
    sqliteStatementText,
} from './ledger-statement-sqlite.ts';
import { serializeRecord } from './storage-serialize.ts';
import { mapPostgresError } from './errors-postgres.ts';
import { Octets } from '../shared/http-message/octets.ts';
import { nowUtc } from '../shared/types.ts';
import type { ComponentState } from
    '../shared/system-status.ts';
import { ApiError } from '../shared/http-errors.ts';
import {
    decodeIdentifier,
    encodeIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import {
    noOrganizationDocument,
    ORGANIZATIONS_PATH,
    ownOrganizationDocumentsOf,
    rosterOrganizationsOf,
} from './organization-hold.ts';
import {
    isInserted,
    type Attempt,
    type Outcome,
    type StatementAnswer,
    type StatementBind,
} from '../shared/ledger-statement.ts';
import { mintRootBind } from './ledger-root.ts';
import {
    mapStatementError,
    SUCCESSION_CONSTRAINT,
    SuccessionConflict,
} from './ledger-statement.ts';

export type SqliteBackendOptions = {
    writerCount?: number;
    readerCount?: number;
    writerBusyTimeoutMs?: number;
    readerBusyTimeoutMs?: number;
    acquireTimeoutMs?: number;
};

const TABLE = 'fa_message_pairs';
const PAIRS_PKEY = 'fa_message_pairs_pkey';
const INVITATIONS = '/invitations/';
const ROOT_PATH = '/migrations/';
const ROOT_NAME = '0000-root';
const UNIQUE_ERRCODE = 2067;
const PRIMARY_KEY_ERRCODE = 1555;
const CHECK_ERRCODE = 275;

const PAIR_FIELDS = [
    'id',
    'operation_id',
    'path',
    'name',
    'supersedes',
    'requester_identity_id',
    'method',
    'response_at',
    'request',
    'request_salt',
    'request_hash',
    'request_secrets',
    'request_secrets_hash',
    'response',
    'response_salt',
    'response_hash',
    'response_secrets',
    'response_secrets_hash',
    'pair_hash',
] as const;

type BoundQuery = {
    readonly text: string;
    readonly parameters: readonly SqliteBind[];
};

type Waiter = {
    readonly resolve: (connection: SqliteConnection) => void;
    readonly reject: (error: Error) => void;
    readonly timer: ReturnType<typeof setTimeout>;
};

type OpenTx = {
    readonly connection: SqliteConnection;
    readonly mode: TxMode;
};

const WRITERS = new WeakMap<Tx, OpenTx>();

const ORGANIZATION_ROW_SQL =
    'SELECT id FROM fa_message_pairs\n'
    + 'WHERE path = ?\n'
    + '  AND name = ?\n'
    + '  AND supersedes = ?\n'
    + "  AND method = 'PUT'\n"
    + 'LIMIT 1';

// A copy's seed: the backend whose rows it starts with.
// Not exported, so only copy() can pass one.
class SnapshotOf {
    readonly source: SqliteBackend;

    constructor(source: SqliteBackend) {
        this.source = source;
    }
}

export class SqliteBackend
    implements StorageBackend, Disposable
{
    readonly #options: SqliteBackendOptions | undefined;
    readonly #file: string;
    readonly #writers: SeatPool;
    readonly #readerCount: number;
    readonly #readerBusyTimeoutMs: number;
    readonly #acquireTimeoutMs: number;
    readonly #ready: Promise<void>;
    // close awaits the worker replies. The
    // isolate yields, so each reply can arrive.
    #finished: Promise<void> | undefined;
    #readers: SeatPool | undefined;
    #refusals = 0;
    #savepoints = 0;
    #closed = false;

    constructor(
        options?: SqliteBackendOptions,
        snapshot?: SnapshotOf,
    ) {
        this.#options = options;
        const writerCount = options?.writerCount
            ?? SQLITE_WRITER_COUNT;
        const readerCount = options?.readerCount
            ?? SQLITE_READER_COUNT;
        const writerBusy = options?.writerBusyTimeoutMs
            ?? SQLITE_WRITER_BUSY_TIMEOUT_MS;
        const readerBusy = options?.readerBusyTimeoutMs
            ?? SQLITE_READER_BUSY_TIMEOUT_MS;
        const acquire = options?.acquireTimeoutMs
            ?? SQLITE_ACQUIRE_TIMEOUT_MS;
        this.#file = Deno.makeTempFileSync({
            prefix: 'fa-sqlite-',
            suffix: '.db',
        });
        this.#readerCount = readerCount;
        this.#readerBusyTimeoutMs = readerBusy;
        this.#acquireTimeoutMs = acquire;
        this.#writers = new SeatPool(
            'writer',
            writerCount,
            this.#file,
            writerBusy,
            acquire,
        );
        this.#ready = snapshot === undefined
            ? this.#open()
            : snapshot.source.#snapshotInto(this.#file)
                .then(() => this.#open());
    }

    // The committed rows under a backend of its own, on
    // a file of its own: a write on either is never seen
    // by the other. The copy opens once the snapshot
    // lands, so its first op waits on it; close it like
    // any other backend.
    copy(): SqliteBackend {
        return new SqliteBackend(
            this.#options, new SnapshotOf(this),
        );
    }

    // The next `count` statement executions throw
    // before any SQL, and write nothing.
    refuseNextSuccessions(count: number): void {
        this.#refusals = count;
    }

    async read<R>(
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R> {
        await this.#ready;
        const readers = this.#readerPool();
        const reader = await readers.checkout();
        try {
            return await fn(this.#handle(
                reader, 'readonly',
            ));
        } catch (error) {
            throw mapAccess(error);
        } finally {
            readers.release(reader);
        }
    }

    async transaction<R>(
        mode: TxMode,
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R> {
        await this.#ready;
        const writer = await this.#writers.checkout();
        try {
            await writer.begin(mode === 'readwrite');
            try {
                const result = await fn(this.#handle(
                    writer, mode,
                ));
                await writer.commit();
                return result;
            } catch (error) {
                await rollback(writer, error);
                throw mapAccess(error);
            }
        } finally {
            this.#writers.release(writer);
        }
    }

    async seedTransaction<R>(
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R> {
        await this.#ready;
        const writer = await this.#writers.checkout();
        try {
            await writer.begin(true);
            try {
                await writer.exec(SQLITE_SCHEMA, []);
                const result = await fn(this.#handle(
                    writer, 'readwrite',
                ));
                await writer.exec(
                    'INSERT INTO schema_marker ("only")\n'
                    + 'VALUES (1)',
                    [],
                );
                await writer.commit();
                return result;
            } catch (error) {
                await rollback(writer, error);
                throw mapAccess(error);
            }
        } finally {
            this.#writers.release(writer);
        }
    }

    async ensureTable(): Promise<void> {
        await this.#ready;
        const writer = await this.#writers.checkout();
        try {
            await writer.exec(SQLITE_SCHEMA, []);
        } finally {
            this.#writers.release(writer);
        }
        const present = await this.read((tx) =>
            tx.getDocumentHistory(ROOT_PATH, ROOT_NAME),
        );
        if (present.length > 0) return;
        await this.executeLedger(
            'blind',
            [mintRootBind()],
            undefined,
            undefined,
        );
    }

    async executeLedger(
        attempt: Attempt,
        rows: readonly StatementBind[],
        now: string | undefined,
        tx: Tx | undefined,
    ): Promise<StatementAnswer[]> {
        await this.#ready;
        if (this.#refusals > 0) {
            this.#refusals -= 1;
            throw new SuccessionConflict();
        }
        // One mint per statement, in this isolate. An
        // injected stamp still wins, so a successor pin
        // can sit behind the head.
        const mint = now ?? nowUtc();
        if (tx === undefined) {
            return this.#ledgerAlone(attempt, mint, rows);
        }
        const writer = writerOf(tx);
        await gate(writer, rows);
        return this.#ledgerNested(
            writer, attempt, mint, rows,
        );
    }

    async hasSchema(): Promise<boolean> {
        await this.#ready;
        const readers = this.#readerPool();
        const reader = await readers.checkout();
        try {
            const rows = await reader.query(
                'SELECT "only" AS marker\n'
                + 'FROM schema_marker\n'
                + 'WHERE "only" = 1\n'
                + 'LIMIT 1',
                [],
            );
            return rows.length > 0;
        } catch (error) {
            if (isNoSuchTable(error)) return false;
            throw error;
        } finally {
            readers.release(reader);
        }
    }

    async postSchemaCreation(): Promise<void> {
        await this.ensureTable();
        const writer = await this.#writers.checkout();
        try {
            await writer.exec(
                'INSERT INTO schema_marker ("only")\n'
                + 'VALUES (1)\n'
                + 'ON CONFLICT DO NOTHING',
                [],
            );
        } finally {
            this.#writers.release(writer);
        }
    }

    async deleteSchema(): Promise<void> {
        await this.#ready;
        const writer = await this.#writers.checkout();
        try {
            await writer.exec(SQLITE_DROP_SCHEMA, []);
        } finally {
            this.#writers.release(writer);
        }
    }

    // The one-key invitation plan, from the same text
    // the containing read runs.
    async explainContaining(
        path: string,
        contains: Readonly<Record<string, string>>,
    ): Promise<string> {
        await this.#ready;
        const query = containingHeads(path, contains);
        const readers = this.#readerPool();
        const reader = await readers.checkout();
        try {
            const rows = await reader.query(
                'EXPLAIN QUERY PLAN\n' + query.text,
                query.parameters,
            );
            return planText(rows);
        } finally {
            readers.release(reader);
        }
    }

    get path(): string {
        return this.#file;
    }

    // SELECT 1 on one reader. A reader that cannot be
    // had within the acquire budget is a timeout; any
    // other failure is down. Only the state leaves.
    async probe(): Promise<ComponentState> {
        try {
            await this.#ready;
            const readers = this.#readerPool();
            const reader = await readers.checkout();
            try {
                const rows = await reader.query(
                    'SELECT 1 AS up', [],
                );
                return rows.length === 1 ? 'up' : 'down';
            } finally {
                readers.release(reader);
            }
        } catch (error) {
            return isAcquireTimeout(error)
                ? 'timeout'
                : 'down';
        }
    }

    async close(): Promise<void> {
        if (this.#finished === undefined) {
            this.#closed = true;
            this.#finished = this.#stop();
        }
        await this.#finished;
    }

    [Symbol.dispose](): void {
        void this.close();
    }

    async #open(): Promise<void> {
        await this.#writers.open();
        if (this.#closed) return;
        const readers = new SeatPool(
            'reader',
            this.#readerCount,
            this.#file,
            this.#readerBusyTimeoutMs,
            this.#acquireTimeoutMs,
        );
        this.#readers = readers;
        await readers.open();
    }

    async #stop(): Promise<void> {
        let openError: unknown;
        try {
            await this.#ready;
        } catch (caught) {
            openError = caught;
        }
        await this.#writers.close();
        await this.#readers?.close();
        await removeFile(this.#file);
        await removeFile(this.#file + '-wal');
        await removeFile(this.#file + '-shm');
        if (openError !== undefined) {
            throw openError;
        }
    }

    // The backup reads committed pages into the empty
    // file. A writer is checked out for it, so no other
    // post reaches that seat while the backup steps.
    async #snapshotInto(file: string): Promise<void> {
        await this.#ready;
        const writer = await this.#writers.checkout();
        try {
            await writer.backup(file);
        } finally {
            this.#writers.release(writer);
        }
    }

    #readerPool(): SeatPool {
        const readers = this.#readers;
        if (readers === undefined) {
            throw new Error('sqlite readers are not open');
        }
        return readers;
    }

    #handle(connection: SqliteConnection, mode: TxMode): Tx {
        const tx = handle(connection, mode);
        WRITERS.set(tx, { connection, mode });
        return tx;
    }

    async #ledgerAlone(
        attempt: Attempt,
        mint: string,
        rows: readonly StatementBind[],
    ): Promise<StatementAnswer[]> {
        const writer = await this.#writers.checkout();
        try {
            await writer.begin(true);
            try {
                await gate(writer, rows);
                const answers = await statementOn(
                    writer, attempt, mint, rows,
                );
                await writer.commit();
                return answers;
            } catch (error) {
                await rollback(writer, error);
                throw mapLedger(error);
            }
        } finally {
            this.#writers.release(writer);
        }
    }

    // A failed statement must not abort the caller's
    // transaction. One worker turn opens the
    // savepoint, runs the statement, and releases
    // it, so two nested statements cannot release
    // each other's savepoint.
    async #ledgerNested(
        writer: SqliteConnection,
        attempt: Attempt,
        mint: string,
        rows: readonly StatementBind[],
    ): Promise<StatementAnswer[]> {
        this.#savepoints += 1;
        const name = 'fa_sp_' + String(this.#savepoints);
        try {
            const text = sqliteStatementText(rows.length);
            const parameters = parametersOf(
                attempt, mint, rows,
            );
            const result = await writer.guardedQuery(
                name, text, parameters,
            );
            return answersOf(rows, result);
        } catch (error) {
            if (savepointRollbackFailed(error)) {
                throw error;
            }
            throw mapLedger(error);
        }
    }
}

class SeatPool {
    readonly #role: 'writer' | 'reader';
    readonly #count: number;
    readonly #file: string;
    readonly #busyTimeoutMs: number;
    readonly #free: SqliteConnection[] = [];
    readonly #all: SqliteConnection[] = [];
    readonly #waiters: Waiter[] = [];
    readonly #acquireTimeoutMs: number;
    #closed = false;

    constructor(
        role: 'writer' | 'reader',
        count: number,
        file: string,
        busyTimeoutMs: number,
        acquireTimeoutMs: number,
    ) {
        this.#role = role;
        this.#count = count;
        this.#file = file;
        this.#busyTimeoutMs = busyTimeoutMs;
        this.#acquireTimeoutMs = acquireTimeoutMs;
    }

    // One open at a time. The backend opens every
    // writer before it constructs a reader.
    async open(): Promise<void> {
        for (let i = 0; i < this.#count; i++) {
            if (this.#closed) return;
            const connection = await SqliteConnection.open(
                this.#file,
                this.#role,
                this.#busyTimeoutMs,
            );
            if (this.#closed) {
                await connection.close();
                return;
            }
            this.#all.push(connection);
            this.#free.push(connection);
        }
    }

    checkout(): Promise<SqliteConnection> {
        if (this.#closed) {
            return Promise.reject(closedError());
        }
        const ready = this.#free.pop();
        if (ready !== undefined) {
            return Promise.resolve(ready);
        }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                const index = this.#waiters.findIndex(
                    (waiter) => waiter.timer === timer,
                );
                if (index >= 0) {
                    this.#waiters.splice(index, 1);
                }
                reject(new Error(this.#timeoutMessage()));
            }, this.#acquireTimeoutMs);
            this.#waiters.push({ resolve, reject, timer });
        });
    }

    release(connection: SqliteConnection): void {
        if (this.#closed) return;
        const waiter = this.#waiters.shift();
        if (waiter !== undefined) {
            clearTimeout(waiter.timer);
            waiter.resolve(connection);
            return;
        }
        this.#free.push(connection);
    }

    async close(): Promise<void> {
        if (this.#closed) return;
        this.#closed = true;
        for (const waiter of this.#waiters) {
            clearTimeout(waiter.timer);
            waiter.reject(closedError());
        }
        this.#waiters.length = 0;
        const connections = this.#all.splice(0);
        this.#free.length = 0;
        for (const connection of connections) {
            await connection.close();
        }
    }

    #timeoutMessage(): string {
        return this.#role === 'writer'
            ? 'sqlite writer acquire timed out'
            : 'sqlite reader acquire timed out';
    }
}

function isAcquireTimeout(error: unknown): boolean {
    return error instanceof Error
        && error.message.endsWith('acquire timed out');
}

function closedError(): Error {
    return new Error('sqlite backend closed');
}

function writerOf(tx: Tx): SqliteConnection {
    const open = WRITERS.get(tx);
    if (open === undefined) {
        throw new Error('ledger client missing');
    }
    return open.connection;
}

// fa_credential_secrets matches this shape.
const CREDENTIALS_PATH =
    /^\/identities\/.*\/credentials\/$/;

function handle(
    connection: SqliteConnection,
    mode: TxMode,
): Tx {
    const assertWritable = (): void => {
        if (mode === 'readonly') {
            throw new Error(
                'Cannot write in a readonly transaction.',
            );
        }
    };
    return {
        async getById<T extends { id: string }>(
            id: string,
        ): Promise<T | null> {
            const rows = await connection.query(
                selectPairs('id = ?', ''),
                [blobOfIdentifier(id)],
            );
            const row = rows[0];
            return row === undefined
                ? null
                : entityOf<T>(row);
        },
        async getAll<T extends { id: string }>(): Promise<T[]> {
            const rows = await connection.query(
                selectPairs('', pairOrder()),
                [],
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getCollectionPairs<T extends { id: string }>(
            path: string,
        ): Promise<T[]> {
            const rows = await connection.query(
                selectPairs('path = ?', pairOrder()),
                [path],
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getDocumentHistory<T extends { id: string }>(
            path: string,
            name: string,
        ): Promise<T[]> {
            const rows = await connection.query(
                selectPairs(
                    'path = ?\n  AND name = ?',
                    pairOrder(),
                ),
                [path, name],
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getHeadPair<T extends { id: string }>(
            path: string,
            name: string,
        ): Promise<T | null> {
            const rows = await connection.query(
                selectPairs(
                    'path = ?\n'
                    + '  AND name = ?\n'
                    + "  AND method IN ('PUT', 'DELETE')",
                    headOrder() + '\nLIMIT 1',
                ),
                [path, name],
            );
            const row = rows[0];
            return row === undefined
                ? null
                : entityOf<T>(row);
        },
        async getCollectionHeadPairs<
            T extends { id: string },
        >(path: string): Promise<T[]> {
            const query = liveHeads(path, '', []);
            const rows = await connection.query(
                query.text, query.parameters,
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getCollectionHeadPairsContaining<
            T extends { id: string },
        >(
            path: string,
            contains: Readonly<Record<string, string>>,
        ): Promise<T[]> {
            const query = containingHeads(path, contains);
            const rows = await connection.query(
                query.text, query.parameters,
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getCollectionHeadPairsBatch<
            T extends { id: string },
        >(
            reads: readonly CollectionHeadRead[],
        ): Promise<T[][]> {
            if (reads.length === 0) return [];
            const query = batchQuery(reads);
            const rows = await connection.query(
                query.text, query.parameters,
            );
            return batchAnswers<T>(reads.length, rows);
        },
        async append<T extends { id: string }>(
            row: T,
        ): Promise<boolean> {
            assertWritable();
            const written = serializeRecord(
                row as Record<string, unknown>,
                TABLE,
            );
            try {
                return await insertPair(connection, written);
            } catch (error) {
                throw mapPostgresError(presentSqlite(error));
            }
        },
        async getHead(
            path: string,
            name: string,
        ): Promise<{
            readonly id: string;
            readonly method: string;
        } | null> {
            const rows = await connection.query(
                'SELECT id, method\n'
                + 'FROM fa_message_pairs\n'
                + 'WHERE path = ?\n'
                + '  AND name = ?\n'
                + "  AND method IN ('PUT', 'DELETE')\n"
                + 'ORDER BY response_at DESC, id DESC\n'
                + 'LIMIT 1',
                [path, name],
            );
            const row = rows[0];
            if (row === undefined) return null;
            return {
                id: identifierOf(row['id']),
                method: textOf(row['method'], 'method'),
            };
        },
        async getCredentialSecrets(
            path: string,
            name: string,
        ): Promise<Uint8Array | null> {
            if (!CREDENTIALS_PATH.test(path)) return null;
            const rows = await connection.query(
                'SELECT method, response_secrets\n'
                + 'FROM fa_message_pairs\n'
                + 'WHERE path = ?\n'
                + '  AND name = ?\n'
                + "  AND method IN ('PUT', 'DELETE')\n"
                + 'ORDER BY response_at DESC, id DESC\n'
                + 'LIMIT 1',
                [path, name],
            );
            const row = rows[0];
            if (row === undefined) return null;
            if (textOf(row['method'], 'method') !== 'PUT') {
                return null;
            }
            const secrets = row['response_secrets'];
            if (!(secrets instanceof Uint8Array)) {
                throw new Error('message is not BYTEA');
            }
            return new Uint8Array(secrets);
        },
        async holdOrganization(
            organizationId: string,
        ): Promise<void> {
            assertWritable();
            const found = await organizationRow(
                connection, organizationId,
            );
            if (!found) {
                throw noOrganizationDocument(organizationId);
            }
        },
    };
}

function columnList(alias?: string): string {
    return PAIR_FIELDS.map((field) =>
        alias === undefined ? field : alias + '.' + field,
    ).join(', ');
}

function selectPairs(where: string, order: string): string {
    const filter = where === ''
        ? ''
        : 'WHERE ' + where + '\n';
    const tail = order === '' ? '' : order + '\n';
    return 'SELECT ' + columnList() + '\n'
        + 'FROM fa_message_pairs\n'
        + filter
        + tail;
}

function pairOrder(): string {
    return 'ORDER BY fa_message_pairs.response_at,'
        + ' fa_message_pairs.id';
}

function headOrder(): string {
    return 'ORDER BY fa_message_pairs.response_at DESC,'
        + ' fa_message_pairs.id DESC';
}

function liveHeads(
    path: string,
    nameIn: string,
    nameParameters: readonly SqliteBind[],
): BoundQuery {
    const text = 'SELECT ' + columnList('heads') + '\n'
        + 'FROM (\n'
        + '    SELECT ranked.*,\n'
        + '        row_number() OVER (\n'
        + '            PARTITION BY name\n'
        + '            ORDER BY response_at DESC, id DESC\n'
        + '        ) AS rn\n'
        + '    FROM (\n'
        + '        SELECT ' + columnList() + '\n'
        + '        FROM fa_message_pairs\n'
        + '        WHERE path = ?\n'
        + "          AND method IN ('PUT', 'DELETE')\n"
        + nameIn
        + '    ) ranked\n'
        + ') heads\n'
        + 'WHERE heads.rn = 1\n'
        + "  AND heads.method = 'PUT'\n"
        + 'ORDER BY heads.response_at, heads.id';
    return {
        text,
        parameters: [path, ...nameParameters],
    };
}

function containingHeads(
    path: string,
    contains: Readonly<Record<string, string>>,
): BoundQuery {
    if (path !== INVITATIONS) {
        throw new Error('no body index at ' + path);
    }
    const keys = Object.entries(contains);
    if (keys.length === 0) {
        return liveHeads(
            path,
            '          AND name IN (\n'
            + '              SELECT version.name\n'
            + '              FROM fa_message_pairs version\n'
            + '              WHERE version.path = ?\n'
            + '                AND fa_message_body_json(\n'
            + '                    version.response\n'
            + '                ) IS NOT NULL\n'
            + '          )\n',
            [path],
        );
    }
    return entryHeads(path, keys);
}

// Drive from the entry primary key so the filter is a
// seek on (key, value), then the document head by id.
function entryHeads(
    path: string,
    keys: readonly (readonly [string, string])[],
): BoundQuery {
    const first = keys[0];
    if (first === undefined) {
        throw new Error('entry filter needs a key');
    }
    const parameters: SqliteBind[] = [
        first[0], first[1], path,
    ];
    let extra = '';
    for (let i = 1; i < keys.length; i++) {
        const pair = keys[i];
        if (pair === undefined) {
            throw new Error('entry filter needs a key');
        }
        extra += '      AND version.id IN (\n'
            + '          SELECT pair_id\n'
            + '          FROM fa_message_pairs_body_entry\n'
            + '          WHERE key = ? AND value = ?\n'
            + '      )\n';
        parameters.push(pair[0], pair[1]);
    }
    parameters.push(path);
    const text = 'SELECT ' + columnList('head') + '\n'
        + 'FROM (\n'
        + '    SELECT DISTINCT version.name AS name\n'
        + '    FROM fa_message_pairs_body_entry entry\n'
        + '    JOIN fa_message_pairs version\n'
        + '        ON version.id = entry.pair_id\n'
        + '    WHERE entry.key = ?\n'
        + '      AND entry.value = ?\n'
        + '      AND version.path = ?\n'
        + extra
        + ') matched\n'
        + 'JOIN fa_message_pairs head\n'
        + '    ON head.id = (\n'
        + '        SELECT later.id\n'
        + '        FROM fa_message_pairs later\n'
        + '        WHERE later.path = ?\n'
        + '          AND later.name = matched.name\n'
        + "          AND later.method IN ('PUT', 'DELETE')\n"
        + '        ORDER BY later.response_at DESC,\n'
        + '            later.id DESC\n'
        + '        LIMIT 1\n'
        + '    )\n'
        + "WHERE head.method = 'PUT'\n"
        + 'ORDER BY head.response_at, head.id';
    return { text, parameters };
}

function batchQuery(
    reads: readonly CollectionHeadRead[],
): BoundQuery {
    const parts: string[] = [];
    const parameters: SqliteBind[] = [];
    for (let entry = 0; entry < reads.length; entry++) {
        const read = reads[entry];
        if (read === undefined) {
            throw new Error('head batch lost an entry');
        }
        const branch = 'contains' in read
            ? containingHeads(read.path, read.contains)
            : liveHeads(read.path, '', []);
        parameters.push(...branch.parameters);
        parts.push(batchBranch(entry, branch.text));
    }
    return {
        text: parts.join('\nUNION ALL\n')
            + '\nORDER BY batch_entry, batch_at, id',
        parameters,
    };
}

function batchBranch(entry: number, text: string): string {
    return 'SELECT ' + String(entry) + ' AS batch_entry,\n'
        + '    inner_head.response_at AS batch_at,\n'
        + '    ' + columnList('inner_head') + '\n'
        + 'FROM (\n'
        + text
        + '\n) inner_head';
}

function batchAnswers<T extends { id: string }>(
    count: number,
    rows: readonly SqliteRow[],
): T[][] {
    const answers: T[][] = Array.from(
        { length: count }, () => [],
    );
    for (const row of rows) {
        const index = entryIndex(row['batch_entry']);
        const answer = index === undefined
            ? undefined
            : answers[index];
        if (answer === undefined) {
            throw new Error(
                'head batch row outside its entries',
            );
        }
        answer.push(entityOf<T>(row));
    }
    return answers;
}

function entryIndex(value: unknown): number | undefined {
    if (typeof value === 'number' && Number.isInteger(value)) {
        return value;
    }
    if (typeof value === 'bigint') return Number(value);
    return undefined;
}

function planText(
    rows: readonly SqliteRow[],
): string {
    return rows.map((row) => {
        const detail = row['detail'];
        if (typeof detail === 'string') return detail;
        return Object.values(row).map((value) =>
            String(value),
        ).join(' ');
    }).join('\n');
}

async function gate(
    connection: SqliteConnection,
    rows: readonly StatementBind[],
): Promise<void> {
    const own = ownOrganizationDocumentsOf(rows);
    for (const organizationId of rosterOrganizationsOf(rows)) {
        const found = await organizationRow(
            connection, organizationId,
        );
        if (!found && !own.has(organizationId)) {
            throw noOrganizationDocument(organizationId);
        }
    }
}

async function organizationRow(
    connection: SqliteConnection,
    organizationId: string,
): Promise<boolean> {
    const rows = await connection.query(
        ORGANIZATION_ROW_SQL,
        [
            ORGANIZATIONS_PATH,
            organizationId,
            blobOfIdentifier(NIL_IDENTIFIER),
        ],
    );
    return rows.length > 0;
}

async function statementOn(
    connection: SqliteConnection,
    attempt: Attempt,
    mint: string,
    rows: readonly StatementBind[],
): Promise<StatementAnswer[]> {
    const text = sqliteStatementText(rows.length);
    const parameters = parametersOf(attempt, mint, rows);
    const result = await connection.query(text, parameters);
    return answersOf(rows, result);
}

function parametersOf(
    attempt: Attempt,
    mint: string,
    rows: readonly StatementBind[],
): SqliteBind[] {
    const parameters: SqliteBind[] = [attempt, mint];
    for (const row of rows) {
        parameters.push(
            blobOfIdentifier(row.id),
            blobOfIdentifier(row.operationId),
            row.path,
            row.name,
            row.requesterIdentityId,
            row.method,
            bytesOfBind(row.request),
            bytesOfBind(row.requestSalt),
            bytesOfBind(row.requestSecrets),
            bytesOfBind(row.responsePrefix),
            bytesOfBind(row.responseSuffix),
            bytesOfBind(row.responseSalt),
            bytesOfBind(row.responseSecrets),
            row.ifMatch === null
                ? null
                : blobOfIdentifier(row.ifMatch),
            row.notify,
        );
    }
    const width = SQLITE_LEADING_PARAMETERS
        + rows.length * SQLITE_PARAMETERS_PER_ROW;
    if (parameters.length !== width) {
        throw new Error(
            'ledger row width '
            + String(parameters.length)
            + ' is not ' + String(width),
        );
    }
    return parameters;
}

function answersOf(
    rows: readonly StatementBind[],
    result: readonly SqliteRow[],
): StatementAnswer[] {
    if (result.length !== rows.length) {
        throw new Error(
            'ledger statement returned '
            + String(result.length) + ' rows',
        );
    }
    return result.map((row, index) => {
        const source = rows[index];
        if (source === undefined) {
            throw new Error('ledger statement lost a row');
        }
        const outcome = outcomeOf(row['outcome']);
        const rawOutcome = outcomeOf(row['raw_outcome']);
        const headMethod = headMethodOf(row['head_method']);
        return {
            id: source.id,
            path: textOf(row['path'], 'path'),
            name: textOf(row['name'], 'name'),
            method: textOf(row['method'], 'method'),
            outcome,
            rawOutcome,
            stamp: textOf(row['stamp'], 'stamp'),
            response: bytesOf(row['response']),
            headId: identifierOrNull(row['head_id']),
            headResponse: row['head_response'] === null
                ? null
                : bytesOf(row['head_response']),
            headMethod,
            requesterIdentityId: textOf(
                row['requester_identity_id'],
                'requester',
            ),
            headResponseAt: textOrNull(
                row['head_response_at'],
                'head stamp',
            ),
            headRequesterIdentityId: textOrNull(
                row['head_requester_identity_id'],
                'head requester',
            ),
            inserted: isInserted(outcome, rawOutcome),
            supersedes: identifierOf(row['supersedes']),
            requestHashHex: hashText(
                row['request_hash'], 'request hash',
            ),
            requestSecretsHashHex: hashText(
                row['request_secrets_hash'],
                'request secrets hash',
            ),
            responseHashHex: hashText(
                row['response_hash'], 'response hash',
            ),
            responseSecretsHashHex: hashText(
                row['response_secrets_hash'],
                'response secrets hash',
            ),
            pairHashHex: hashText(
                row['pair_hash'], 'pair hash',
            ),
        };
    });
}

async function insertPair(
    connection: SqliteConnection,
    row: Record<string, unknown>,
): Promise<boolean> {
    const inserted = await connection.query(
        'INSERT INTO fa_message_pairs (\n'
        + '    id, operation_id, path, name, supersedes,\n'
        + '    requester_identity_id, method, response_at,\n'
        + '    request, request_salt, request_hash,\n'
        + '    request_secrets, request_secrets_hash,\n'
        + '    response, response_salt, response_hash,\n'
        + '    response_secrets, response_secrets_hash,\n'
        + '    pair_hash\n'
        + ') VALUES (\n'
        + '    ?, ?, ?, ?, ?,\n'
        + '    ?, ?, ?,\n'
        + '    ?, ?, ?,\n'
        + '    ?, ?,\n'
        + '    ?, ?, ?,\n'
        + '    ?, ?,\n'
        + '    ?\n'
        + ')\n'
        + 'ON CONFLICT (id) DO NOTHING\n'
        + 'RETURNING id',
        [
            blobOfIdentifier(textField(row, 'id')),
            blobOfIdentifier(textField(row, 'operation_id')),
            textField(row, 'path'),
            textField(row, 'name'),
            blobOfIdentifier(textField(row, 'supersedes')),
            textField(row, 'requester_identity_id'),
            textField(row, 'method'),
            textField(row, 'response_at'),
            bytesOfWire(row['request']),
            bytesOfHex(textField(row, 'request_salt')),
            bytesOfHex(textField(row, 'request_hash')),
            bytesOfWire(row['request_secrets']),
            bytesOfHex(textField(
                row, 'request_secrets_hash',
            )),
            bytesOfWire(row['response']),
            bytesOfHex(textField(row, 'response_salt')),
            bytesOfHex(textField(row, 'response_hash')),
            bytesOfWire(row['response_secrets']),
            bytesOfHex(textField(
                row, 'response_secrets_hash',
            )),
            bytesOfHex(textField(row, 'pair_hash')),
        ],
    );
    return inserted.length === 1;
}

function entityOf<T extends { id: string }>(
    row: SqliteRow,
): T {
    const entity: Record<string, string> = {
        id: identifierOf(row['id']),
        operation_id: identifierOf(row['operation_id']),
        path: textOf(row['path'], 'path'),
        name: textOf(row['name'], 'name'),
        supersedes: identifierOf(row['supersedes']),
        requester_identity_id: textOf(
            row['requester_identity_id'],
            'requester',
        ),
        method: textOf(row['method'], 'method'),
        response_at: textOf(row['response_at'], 'stamp'),
        request: latin1Of(row['request']),
        request_salt: hexOf(row['request_salt']),
        request_hash: hexOf(row['request_hash']),
        request_secrets: latin1Of(row['request_secrets']),
        request_secrets_hash: hexOf(
            row['request_secrets_hash'],
        ),
        response: latin1Of(row['response']),
        response_salt: hexOf(row['response_salt']),
        response_hash: hexOf(row['response_hash']),
        response_secrets: latin1Of(row['response_secrets']),
        response_secrets_hash: hexOf(
            row['response_secrets_hash'],
        ),
        pair_hash: hexOf(row['pair_hash']),
    };
    return entity as unknown as T;
}

async function rollback(
    connection: SqliteConnection,
    error: unknown,
): Promise<void> {
    try {
        await connection.rollback();
    } catch (rollbackError) {
        throw new Error(
            'sqlite rollback failed: '
            + errorText(rollbackError),
            { cause: error },
        );
    }
}

function savepointRollbackFailed(
    error: unknown,
): boolean {
    return error instanceof Error
        && error.message.startsWith(
            'sqlite savepoint rollback failed:',
        );
}

function mapAccess(error: unknown): unknown {
    if (error instanceof ApiError) return error;
    if (error instanceof SuccessionConflict) return error;
    if (error instanceof MissingTableError) return error;
    if (isNoSuchTable(error)) {
        return new MissingTableError(TABLE);
    }
    return mapPostgresError(presentSqlite(error));
}

function mapLedger(error: unknown): unknown {
    const presented = presentSqlite(error);
    if (codeOf(presented) === '23514') {
        return mapPostgresError(presented);
    }
    return mapStatementError(presented);
}

function presentSqlite(error: unknown): unknown {
    if (!(error instanceof SqliteDriverError)) return error;
    if (
        error.errcode === UNIQUE_ERRCODE
        || error.errcode === PRIMARY_KEY_ERRCODE
    ) {
        if (isSuccession(error.message)) {
            return constraintError(
                '23505', SUCCESSION_CONSTRAINT,
            );
        }
        if (
            error.errcode === PRIMARY_KEY_ERRCODE
            || namesPrimaryKey(error.message)
        ) {
            return constraintError('23505', PAIRS_PKEY);
        }
        throw new Error(
            'unique constraint has no name',
        );
    }
    if (error.errcode === CHECK_ERRCODE) {
        return constraintError(
            '23514', checkName(error.message),
        );
    }
    return error;
}

// A primary key may arrive as 1555, or as 2067
// whose message names id and not the succession
// columns. Either presents as the pairs key.
function namesPrimaryKey(message: string): boolean {
    return message.includes('.id')
        && !isSuccession(message);
}

function isSuccession(message: string): boolean {
    if (message.includes(SUCCESSION_CONSTRAINT)) {
        return true;
    }
    return message.includes('.path')
        && message.includes('.name')
        && message.includes('.supersedes');
}

function checkName(message: string): string {
    const marked = message.match(
        /CHECK constraint failed: "?([A-Za-z0-9_]+)"?/,
    );
    const name = marked?.[1];
    if (name === undefined) {
        throw new Error('check constraint has no name');
    }
    return name;
}

function constraintError(
    code: string,
    constraint: string,
): Error {
    const error = new Error(constraint);
    return Object.assign(error, { code, constraint });
}

function codeOf(error: unknown): string | undefined {
    if (error === null || typeof error !== 'object') {
        return undefined;
    }
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
}

function isNoSuchTable(error: unknown): boolean {
    return error instanceof SqliteDriverError
        && error.message.includes('no such table');
}

async function removeFile(path: string): Promise<void> {
    try {
        await Deno.remove(path);
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) return;
        throw error;
    }
}

function errorText(error: unknown): string {
    return error instanceof Error
        ? error.message
        : String(error);
}

function blobOfIdentifier(text: string): Uint8Array {
    return new Uint8Array(decodeIdentifier(text));
}

function bytesOfBind(bytes: Uint8Array): Uint8Array {
    if (bytes.byteLength === 0) return new Uint8Array(0);
    return new Uint8Array(bytes);
}

function bytesOfWire(message: unknown): Uint8Array {
    if (typeof message !== 'string') {
        throw new Error(
            'message must be a Latin-1 wire',
        );
    }
    if (message.length === 0) return new Uint8Array(0);
    return Octets.fromLatin1(message).asBytes();
}

function bytesOfHex(hex: string): Uint8Array {
    if (hex.length % 2 !== 0) {
        throw new Error('hex length is odd');
    }
    if (hex.length === 0) return new Uint8Array(0);
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        const pair = hex.slice(i * 2, i * 2 + 2);
        const value = Number.parseInt(pair, 16);
        if (Number.isNaN(value)) {
            throw new Error('hex is not digits');
        }
        bytes[i] = value;
    }
    return bytes;
}

function textField(
    row: { readonly [key: string]: unknown },
    name: string,
): string {
    const value = row[name];
    if (typeof value !== 'string') {
        throw new Error(
            'NOT NULL violation: "' + name + '" is'
            + ' ' + String(value) + '.',
        );
    }
    return value;
}

function textOf(value: unknown, label: string): string {
    if (typeof value !== 'string') {
        throw new Error(label + ' is not text');
    }
    return value;
}

function textOrNull(
    value: unknown,
    label: string,
): string | null {
    if (value === null) return null;
    return textOf(value, label);
}

function identifierOf(value: unknown): string {
    if (!(value instanceof Uint8Array)) {
        throw new Error('identifier is not a blob');
    }
    return encodeIdentifier(value);
}

function identifierOrNull(value: unknown): string | null {
    if (value === null) return null;
    return identifierOf(value);
}

function latin1Of(value: unknown): string {
    if (!(value instanceof Uint8Array)) {
        throw new Error('message is not BYTEA');
    }
    if (value.byteLength === 0) return '';
    return Octets.fromBytes(value).toLatin1();
}

function hexOf(value: unknown): string {
    if (!(value instanceof Uint8Array)) {
        throw new Error('message is not BYTEA');
    }
    let hex = '';
    for (const byte of value) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

function hashText(value: unknown, label: string): string {
    if (typeof value === 'string') return value;
    if (value instanceof Uint8Array) return hexOf(value);
    throw new Error(label + ' is not a hash');
}

function bytesOf(value: unknown): Uint8Array {
    if (!(value instanceof Uint8Array)) {
        throw new Error('message is not BYTEA');
    }
    if (value.byteLength === 0) return new Uint8Array(0);
    return new Uint8Array(value);
}

function outcomeOf(value: unknown): Outcome {
    if (
        value === 'land'
        || value === 'matched'
        || value === 'stale'
    ) {
        return value;
    }
    throw new Error(
        'ledger statement outcome ' + String(value),
    );
}

function headMethodOf(
    value: unknown,
): 'PUT' | 'DELETE' | null {
    if (value === null) return null;
    if (value === 'PUT' || value === 'DELETE') return value;
    throw new Error(
        'ledger statement head method ' + String(value),
    );
}
