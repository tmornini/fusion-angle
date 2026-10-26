// DatabaseSync runs on this thread. The parent
// spawns this module by URL and never imports it.

import { DatabaseSync } from 'node:sqlite';
import type {
    SqliteBind,
    SqliteRow,
    SqliteWorkerReply,
    SqliteWorkerRequest,
} from './sqlite-protocol.ts';

const ERRCODE_UNREPORTED = 0;
const MISSING_REQUEST_ID = 0;

const KINDS = [
    'open',
    'exec',
    'query',
    'begin',
    'commit',
    'rollback',
    'savepoint',
    'release',
    'rollbackTo',
    'close',
] as const;

const SAVEPOINT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The database field keeps the connection alive.
// A statement alone is a weak reference in Deno,
// and collecting the connection throws
// "Database is already in use".
class SqliteWorkerSeat {
    readonly #database: DatabaseSync;
    readonly #statements = new Map<
        string,
        ReturnType<DatabaseSync['prepare']>
    >();

    constructor(database: DatabaseSync) {
        this.#database = database;
    }

    query(
        sql: string,
        params: readonly SqliteBind[],
    ): readonly SqliteRow[] {
        const prepared = this.#statement(sql);
        return prepared.all(
            ...binds(params),
        ) as readonly SqliteRow[];
    }

    exec(
        sql: string,
        params: readonly SqliteBind[],
    ): readonly SqliteRow[] {
        const prepared = this.#statement(sql);
        prepared.run(...binds(params));
        return [];
    }

    execLiteral(sql: string): readonly SqliteRow[] {
        this.#database.exec(sql);
        return [];
    }

    shutdown(): void {
        this.#statements.clear();
        this.#database.close();
    }

    #statement(sql: string) {
        const cached = this.#statements.get(sql);
        if (cached !== undefined) return cached;
        const prepared = this.#database.prepare(sql);
        this.#statements.set(sql, prepared);
        return prepared;
    }
}

let seat: SqliteWorkerSeat | undefined;

function knownKind(
    kind: string,
): kind is SqliteWorkerRequest['kind'] {
    return (
        KINDS as readonly string[]
    ).includes(kind);
}

function messageOf(caught: unknown): string {
    if (caught instanceof Error) {
        return caught.message;
    }
    return 'sqlite failed';
}

function errcodeOf(caught: unknown): number {
    if (
        typeof caught === 'object'
        && caught !== null
        && 'errcode' in caught
        && typeof caught.errcode === 'number'
    ) {
        return caught.errcode;
    }
    return ERRCODE_UNREPORTED;
}

function requestId(data: unknown): number {
    if (
        typeof data === 'object'
        && data !== null
        && 'id' in data
        && typeof data.id === 'number'
    ) {
        return data.id;
    }
    return MISSING_REQUEST_ID;
}

function isRequest(
    data: unknown,
): data is SqliteWorkerRequest {
    if (typeof data !== 'object' || data === null) {
        return false;
    }
    if (!('kind' in data) || !('id' in data)) {
        return false;
    }
    if (
        typeof data.kind !== 'string'
        || typeof data.id !== 'number'
    ) {
        return false;
    }
    return knownKind(data.kind);
}

// A zero-length copy stays a blob. Null is a
// different bind, and an empty blob is not null.
function binds(
    params: readonly SqliteBind[],
): SqliteBind[] {
    if (!Array.isArray(params)) {
        throw new Error(
            'sqlite params are not an array',
        );
    }
    return params.map((value) => {
        if (value === null) return null;
        if (typeof value === 'string') return value;
        if (typeof value === 'number') return value;
        if (typeof value === 'bigint') return value;
        if (value instanceof Uint8Array) {
            return new Uint8Array(value);
        }
        throw new Error(
            'sqlite bind is not a value',
        );
    });
}

function requireTimeout(
    busyTimeoutMs: number,
): void {
    if (
        Number.isInteger(busyTimeoutMs)
        && busyTimeoutMs >= 0
    ) {
        return;
    }
    throw new Error(
        'busy timeout must be a non-negative'
        + ' integer',
    );
}

function savepointSql(
    verb: 'SAVEPOINT' | 'RELEASE' | 'ROLLBACK TO',
    name: string,
): string {
    if (!SAVEPOINT_NAME.test(name)) {
        throw new Error(
            'savepoint name is not an identifier',
        );
    }
    return verb + ' ' + name;
}

function requireSeat(): SqliteWorkerSeat {
    if (seat === undefined) {
        throw new Error(
            'sqlite worker has no connection',
        );
    }
    return seat;
}

function openSeat(
    file: string,
    role: 'writer' | 'reader',
    busyTimeoutMs: number,
): void {
    if (seat !== undefined) {
        throw new Error(
            'sqlite worker is already open',
        );
    }
    if (role !== 'writer' && role !== 'reader') {
        throw new Error('sqlite role is unknown');
    }
    requireTimeout(busyTimeoutMs);
    const database = new DatabaseSync(file);
    try {
        database.exec('PRAGMA journal_mode = WAL');
        database.exec('PRAGMA synchronous = OFF');
        database.exec(
            'PRAGMA busy_timeout = '
            + busyTimeoutMs,
        );
        // query_only last, so the journal and
        // timeout pragmas still run on a reader.
        if (role === 'reader') {
            database.exec(
                'PRAGMA query_only = ON',
            );
        }
    } catch (caught) {
        database.close();
        throw caught;
    }
    seat = new SqliteWorkerSeat(database);
}

function rowsOf(
    request: SqliteWorkerRequest,
): readonly SqliteRow[] {
    if (!knownKind(request.kind)) {
        throw new Error(
            'sqlite request kind is unknown',
        );
    }
    switch (request.kind) {
        case 'open':
            openSeat(
                request.file,
                request.role,
                request.busyTimeoutMs,
            );
            return [];
        case 'exec':
            if (request.params.length === 0) {
                return requireSeat().execLiteral(
                    request.sql,
                );
            }
            return requireSeat().exec(
                request.sql,
                request.params,
            );
        case 'query':
            return requireSeat().query(
                request.sql,
                request.params,
            );
        case 'begin':
            if (
                typeof request.immediate
                    !== 'boolean'
            ) {
                throw new Error(
                    'sqlite begin is not a boolean',
                );
            }
            return requireSeat().execLiteral(
                request.immediate
                    ? 'BEGIN IMMEDIATE'
                    : 'BEGIN',
            );
        case 'commit':
            return requireSeat().execLiteral(
                'COMMIT',
            );
        case 'rollback':
            return requireSeat().execLiteral(
                'ROLLBACK',
            );
        case 'savepoint':
            return requireSeat().execLiteral(
                savepointSql(
                    'SAVEPOINT',
                    request.name,
                ),
            );
        case 'release':
            return requireSeat().execLiteral(
                savepointSql(
                    'RELEASE',
                    request.name,
                ),
            );
        case 'rollbackTo':
            return requireSeat().execLiteral(
                savepointSql(
                    'ROLLBACK TO',
                    request.name,
                ),
            );
        case 'close': {
            const open = seat;
            seat = undefined;
            if (open !== undefined) {
                open.shutdown();
            }
            return [];
        }
    }
}

const scope = self as unknown as Worker;

scope.onmessage = (event: MessageEvent): void => {
    const data: unknown = event.data;
    const id = requestId(data);
    try {
        if (!isRequest(data)) {
            throw new Error(
                'sqlite request is malformed',
            );
        }
        const reply: SqliteWorkerReply = {
            id: data.id,
            ok: true,
            rows: rowsOf(data),
        };
        scope.postMessage(reply);
    } catch (caught) {
        const reply: SqliteWorkerReply = {
            id,
            ok: false,
            message: messageOf(caught),
            errcode: errcodeOf(caught),
        };
        scope.postMessage(reply);
    }
};
