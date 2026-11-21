// The request isolate posts here. DatabaseSync runs
// on the calling thread, so it stays in the worker
// module and this file never imports it.

export const SQLITE_WRITER_BUSY_TIMEOUT_MS = 30_000;
export const SQLITE_READER_BUSY_TIMEOUT_MS = 0;
export const SQLITE_ACQUIRE_TIMEOUT_MS = 5_000;
export const SQLITE_WRITER_COUNT = 2;
export const SQLITE_READER_COUNT = 1;

export type SqliteBind =
    | string
    | number
    | bigint
    | Uint8Array
    | null;

export type SqliteRow = Readonly<
    Record<string, SqliteBind>
>;

export type SqliteWorkerRequest =
    | {
        id: number;
        kind: 'open';
        file: string;
        role: 'writer' | 'reader';
        busyTimeoutMs: number;
    }
    | {
        id: number;
        kind: 'exec';
        sql: string;
        params: readonly SqliteBind[];
    }
    | {
        id: number;
        kind: 'query';
        sql: string;
        params: readonly SqliteBind[];
    }
    | {
        id: number;
        kind: 'begin';
        immediate: boolean;
    }
    | { id: number; kind: 'commit' }
    | { id: number; kind: 'rollback' }
    | {
        id: number;
        kind: 'savepoint';
        name: string;
    }
    | {
        id: number;
        kind: 'release';
        name: string;
    }
    | {
        id: number;
        kind: 'rollbackTo';
        name: string;
    }
    | {
        id: number;
        kind: 'guardedQuery';
        name: string;
        sql: string;
        params: readonly SqliteBind[];
    }
    | {
        id: number;
        kind: 'backup';
        file: string;
    }
    | { id: number; kind: 'close' };

export type SqliteWorkerReply =
    | {
        id: number;
        ok: true;
        rows: readonly SqliteRow[];
    }
    | {
        id: number;
        ok: false;
        message: string;
        errcode: number;
        causeMessage?: string;
        causeErrcode?: number;
    };

export class SqliteDriverError extends Error {
    readonly errcode: number;

    constructor(message: string, errcode: number) {
        super(message);
        this.name = 'SqliteDriverError';
        this.errcode = errcode;
    }
}

type DropId<T> = T extends unknown
    ? Omit<T, 'id'>
    : never;

type SqliteWorkerCall = DropId<SqliteWorkerRequest>;

type Waiter = {
    resolve: (
        rows: readonly SqliteRow[],
    ) => void;
    reject: (caught: unknown) => void;
};

function isRecord(
    value: unknown,
): value is Record<string, unknown> {
    return typeof value === 'object'
        && value !== null;
}

function replyOf(data: unknown): SqliteWorkerReply {
    if (!isRecord(data)) {
        throw new Error('sqlite reply is malformed');
    }
    const id = data['id'];
    const ok = data['ok'];
    if (
        typeof id !== 'number'
        || typeof ok !== 'boolean'
    ) {
        throw new Error('sqlite reply is malformed');
    }
    if (ok) {
        const rows = data['rows'];
        if (!Array.isArray(rows)) {
            throw new Error(
                'sqlite reply is malformed',
            );
        }
        return {
            id,
            ok: true,
            rows: rows as readonly SqliteRow[],
        };
    }
    const message = data['message'];
    const errcode = data['errcode'];
    if (
        typeof message !== 'string'
        || typeof errcode !== 'number'
    ) {
        throw new Error('sqlite reply is malformed');
    }
    const cause = causePair(data);
    if (cause === undefined) {
        return { id, ok: false, message, errcode };
    }
    return {
        id,
        ok: false,
        message,
        errcode,
        causeMessage: cause.message,
        causeErrcode: cause.errcode,
    };
}

// Both cause fields travel together. A half
// pair, or a field of the wrong type, is not a
// statement failure.
function causePair(
    data: Record<string, unknown>,
): {
    readonly message: string;
    readonly errcode: number;
} | undefined {
    const hasMessage = 'causeMessage' in data;
    const hasErrcode = 'causeErrcode' in data;
    if (!hasMessage && !hasErrcode) return undefined;
    const causeMessage = data['causeMessage'];
    const causeErrcode = data['causeErrcode'];
    if (
        !hasMessage
        || !hasErrcode
        || typeof causeMessage !== 'string'
        || typeof causeErrcode !== 'number'
    ) {
        throw new Error('sqlite reply is malformed');
    }
    return {
        message: causeMessage,
        errcode: causeErrcode,
    };
}

async function unlinkIfPresent(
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

// The sibling close, or SQLite's own checkpoint,
// may already have unlinked a sidecar. Any other
// error is a real failure.
async function unlinkTrio(
    file: string,
): Promise<void> {
    await unlinkIfPresent(file);
    await unlinkIfPresent(file + '-wal');
    await unlinkIfPresent(file + '-shm');
}

// One file, several workers. Unlink on the last
// close, after that worker has closed its handle.
const openCounts = new Map<string, number>();

function retainFile(file: string): void {
    const count = openCounts.get(file) ?? 0;
    openCounts.set(file, count + 1);
}

function releaseFile(file: string): boolean {
    const left = (openCounts.get(file) ?? 1) - 1;
    if (left <= 0) {
        openCounts.delete(file);
        return true;
    }
    openCounts.set(file, left);
    return false;
}

export class SqliteConnection {
    readonly file: string;
    readonly #worker: Worker;
    #nextId = 1;
    #closed = false;
    readonly #pending = new Map<number, Waiter>();

    private constructor(
        file: string,
        worker: Worker,
    ) {
        this.file = file;
        this.#worker = worker;
        this.#worker.onmessage = (
            event: MessageEvent,
        ): void => {
            this.#receive(event.data);
        };
        this.#worker.onmessageerror = (): void => {
            this.#fail(new Error(
                'sqlite reply did not clone',
            ));
        };
        this.#worker.onerror = (
            event: ErrorEvent,
        ): void => {
            event.preventDefault();
            this.#fail(new Error(event.message));
        };
    }

    static async open(
        file: string,
        role: 'writer' | 'reader',
        busyTimeoutMs: number,
    ): Promise<SqliteConnection> {
        const worker = new Worker(
            new URL(
                './sqlite-worker.ts',
                import.meta.url,
            ),
            {
                type: 'module',
                name: 'sqlite-' + role,
            },
        );
        const connection = new SqliteConnection(
            file,
            worker,
        );
        retainFile(file);
        try {
            await connection.#post({
                kind: 'open',
                file,
                role,
                busyTimeoutMs,
            });
        } catch (caught) {
            connection.#closed = true;
            worker.terminate();
            connection.#fail(caught);
            releaseFile(file);
            throw caught;
        }
        return connection;
    }

    async query(
        sql: string,
        params: readonly SqliteBind[] = [],
    ): Promise<readonly SqliteRow[]> {
        this.#requireOpen();
        return await this.#post({
            kind: 'query',
            sql,
            params,
        });
    }

    async exec(
        sql: string,
        params: readonly SqliteBind[] = [],
    ): Promise<readonly SqliteRow[]> {
        this.#requireOpen();
        return await this.#post({
            kind: 'exec',
            sql,
            params,
        });
    }

    async begin(immediate: boolean): Promise<void> {
        this.#requireOpen();
        await this.#post({
            kind: 'begin',
            immediate,
        });
    }

    async commit(): Promise<void> {
        this.#requireOpen();
        await this.#post({ kind: 'commit' });
    }

    async rollback(): Promise<void> {
        this.#requireOpen();
        await this.#post({ kind: 'rollback' });
    }

    async savepoint(name: string): Promise<void> {
        this.#requireOpen();
        await this.#post({
            kind: 'savepoint',
            name,
        });
    }

    async release(name: string): Promise<void> {
        this.#requireOpen();
        await this.#post({ kind: 'release', name });
    }

    async rollbackTo(name: string): Promise<void> {
        this.#requireOpen();
        await this.#post({
            kind: 'rollbackTo',
            name,
        });
    }

    async guardedQuery(
        name: string,
        sql: string,
        params: readonly SqliteBind[] = [],
    ): Promise<readonly SqliteRow[]> {
        this.#requireOpen();
        return await this.#post({
            kind: 'guardedQuery',
            name,
            sql,
            params,
        });
    }

    // An online backup of this connection's database
    // into `file`, which exists and is empty.
    async backup(file: string): Promise<void> {
        this.#requireOpen();
        await this.#post({ kind: 'backup', file });
    }

    async close(): Promise<void> {
        if (this.#closed) return;
        this.#closed = true;
        try {
            await this.#post({ kind: 'close' });
        } finally {
            this.#worker.terminate();
            this.#fail(new Error(
                'sqlite connection closed',
            ));
            if (releaseFile(this.file)) {
                await unlinkTrio(this.file);
            }
        }
    }

    #requireOpen(): void {
        if (this.#closed) {
            throw new Error(
                'sqlite connection closed',
            );
        }
    }

    #post(
        call: SqliteWorkerCall,
    ): Promise<readonly SqliteRow[]> {
        const id = this.#nextId;
        this.#nextId += 1;
        const request = { ...call, id };
        return new Promise((resolve, reject) => {
            this.#pending.set(id, {
                resolve,
                reject,
            });
            this.#worker.postMessage(request);
        });
    }

    #receive(data: unknown): void {
        let reply: SqliteWorkerReply;
        try {
            reply = replyOf(data);
        } catch (caught) {
            this.#fail(caught);
            return;
        }
        const waiter = this.#pending.get(reply.id);
        this.#pending.delete(reply.id);
        if (waiter === undefined) {
            this.#fail(reply.ok
                ? new Error(
                    'sqlite reply '
                    + String(reply.id)
                    + ' has no waiter',
                )
                : new SqliteDriverError(
                    reply.message,
                    reply.errcode,
                ));
            return;
        }
        if (reply.ok) {
            waiter.resolve(reply.rows);
            return;
        }
        const error = new SqliteDriverError(
            reply.message,
            reply.errcode,
        );
        if (
            reply.causeMessage !== undefined
            && reply.causeErrcode !== undefined
        ) {
            error.cause = new SqliteDriverError(
                reply.causeMessage,
                reply.causeErrcode,
            );
        }
        waiter.reject(error);
    }

    #fail(caught: unknown): void {
        const error = caught instanceof Error
            ? caught
            : new Error('sqlite worker failed');
        const waiters = [
            ...this.#pending.values(),
        ];
        this.#pending.clear();
        for (const waiter of waiters) {
            waiter.reject(error);
        }
    }
}
