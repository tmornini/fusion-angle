// DatabaseSync runs on this thread. The parent
// spawns this module by URL and never imports it.

import { createHash } from 'node:crypto';
import {
    backup,
    DatabaseSync,
    type SQLInputValue,
    type SQLOutputValue,
} from 'node:sqlite';
import {
    encodeIdentifier,
    uuidTextOfIdentifier,
} from '../shared/identifier.ts';
import { imfFixdate } from '../shared/pair-root.ts';
import type {
    SqliteBind,
    SqliteRow,
    SqliteWorkerReply,
    SqliteWorkerRequest,
} from './sqlite-protocol.ts';
import {
    messageBodyBytes,
    messageBodyJson,
    overlayPutStatus,
    pairRootPlaintext,
    requestIdOf,
    stampText,
} from './ledger-statement-sqlite.ts';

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
    'guardedQuery',
    'backup',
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
        insertFailure = undefined;
        const prepared = this.#statement(sql);
        try {
            if (sql.includes('$1')) {
                return prepared.all(
                    namedBinds(params),
                ) as readonly SqliteRow[];
            }
            return prepared.all(
                ...binds(params),
            ) as readonly SqliteRow[];
        } finally {
            raiseInsertFailure();
        }
    }

    exec(
        sql: string,
        params: readonly SqliteBind[],
    ): readonly SqliteRow[] {
        insertFailure = undefined;
        try {
            if (params.length === 0) {
                this.#database.exec(sql);
                return [];
            }
            const prepared = this.#statement(sql);
            if (sql.includes('$1')) {
                prepared.run(namedBinds(params));
                return [];
            }
            prepared.run(...binds(params));
            return [];
        } finally {
            raiseInsertFailure();
        }
    }

    execLiteral(sql: string): readonly SqliteRow[] {
        this.#database.exec(sql);
        return [];
    }

    // Deno's node:sqlite refuses ATTACH, and with it
    // VACUUM INTO, so a copy rides the backup API.
    async backup(file: string): Promise<readonly SqliteRow[]> {
        await backup(this.#database, file);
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

// Deno's node:sqlite sets ignore_next_sqlite_error
// when a function throws, then the calling
// statement returns success. The insert keeps
// that error. query raises it afterward, so the
// SQLite message and errcode stay intact.
let insertFailure: unknown;

function raiseInsertFailure(): void {
    const caught = insertFailure;
    insertFailure = undefined;
    if (caught !== undefined) {
        throw caught;
    }
}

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

function causeOf(
    caught: unknown,
): {
    readonly message: string;
    readonly errcode: number;
} | undefined {
    if (!(caught instanceof Error)) return undefined;
    const cause = caught.cause;
    if (cause === undefined) return undefined;
    return {
        message: messageOf(cause),
        errcode: errcodeOf(cause),
    };
}

function failureReply(
    id: number,
    caught: unknown,
): SqliteWorkerReply {
    const message = messageOf(caught);
    const errcode = errcodeOf(caught);
    const cause = causeOf(caught);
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

function namedBinds(
    params: readonly SqliteBind[],
): Record<string, SqliteBind> {
    const named: Record<string, SqliteBind> = {};
    const values = binds(params);
    for (let i = 0; i < values.length; i++) {
        const value = values[i];
        if (value === undefined) {
            throw new Error(
                'sqlite bind is not a value',
            );
        }
        named['$' + String(i + 1)] = value;
    }
    return named;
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

function concatBytes(
    left: Uint8Array,
    right: Uint8Array,
): Uint8Array {
    const out = new Uint8Array(
        left.length + right.length,
    );
    out.set(left, 0);
    out.set(right, left.length);
    return out;
}

function sha256Bytes(bytes: Uint8Array): Uint8Array {
    const digest = createHash('sha256')
        .update(bytes)
        .digest();
    return new Uint8Array(digest);
}

function hexOf(bytes: Uint8Array): string {
    let hex = '';
    for (const byte of bytes) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

function uuidText(bytes: Uint8Array): string {
    return uuidTextOfIdentifier(
        encodeIdentifier(bytes),
    );
}

function asBlob(value: SQLOutputValue): Uint8Array {
    if (value instanceof Uint8Array) {
        return value;
    }
    throw new Error(
        'ledger function expected a blob',
    );
}

function asText(value: SQLOutputValue): string {
    if (typeof value === 'string') {
        return value;
    }
    throw new Error(
        'ledger function expected text',
    );
}

function leafHash(
    salt: SQLOutputValue,
    bytes: SQLOutputValue,
): SQLInputValue {
    if (salt === null || bytes === null) {
        return null;
    }
    return sha256Bytes(concatBytes(
        asBlob(salt),
        asBlob(bytes),
    ));
}

function secretsHash(
    secrets: SQLOutputValue,
): SQLInputValue {
    if (secrets === null) {
        return null;
    }
    return sha256Bytes(asBlob(secrets));
}

function pairRoot(
    id: SQLOutputValue,
    operationId: SQLOutputValue,
    path: SQLOutputValue,
    name: SQLOutputValue,
    supersedes: SQLOutputValue,
    requesterIdentityId: SQLOutputValue,
    method: SQLOutputValue,
    responseAt: SQLOutputValue,
    requestHash: SQLOutputValue,
    requestSecretsHash: SQLOutputValue,
    responseHash: SQLOutputValue,
    responseSecretsHash: SQLOutputValue,
): SQLInputValue {
    if (
        id === null
        || operationId === null
        || path === null
        || name === null
        || supersedes === null
        || requesterIdentityId === null
        || method === null
        || responseAt === null
        || requestHash === null
        || requestSecretsHash === null
        || responseHash === null
        || responseSecretsHash === null
    ) {
        return null;
    }
    const plaintext = pairRootPlaintext({
        id: uuidText(asBlob(id)),
        operationId: uuidText(asBlob(operationId)),
        path: asText(path),
        name: asText(name),
        supersedes: uuidText(asBlob(supersedes)),
        requesterIdentityId: asText(
            requesterIdentityId,
        ),
        method: asText(method),
        responseAt: asText(responseAt),
        requestHashHex: hexOf(asBlob(requestHash)),
        requestSecretsHashHex: hexOf(
            asBlob(requestSecretsHash),
        ),
        responseHashHex: hexOf(asBlob(responseHash)),
        responseSecretsHashHex: hexOf(
            asBlob(responseSecretsHash),
        ),
    });
    return sha256Bytes(
        new TextEncoder().encode(plaintext),
    );
}

function imfFixdateOf(
    stamp: SQLOutputValue,
): SQLInputValue {
    if (stamp === null) {
        return null;
    }
    return imfFixdate(asText(stamp));
}

function overlayOf(
    prefix: SQLOutputValue,
): SQLInputValue {
    if (prefix === null) {
        return null;
    }
    return overlayPutStatus(asBlob(prefix));
}

function bodyBytesOf(
    message: SQLOutputValue,
): SQLInputValue {
    if (message === null) {
        return null;
    }
    return messageBodyBytes(asBlob(message));
}

function bodyJsonOf(
    response: SQLOutputValue,
): SQLInputValue {
    if (response === null) {
        return null;
    }
    return messageBodyJson(asBlob(response));
}

function requestIdOfRow(
    response: SQLOutputValue,
): SQLInputValue {
    if (response === null) {
        return null;
    }
    return requestIdOf(asBlob(response));
}

function laterStampOf(
    now: SQLOutputValue,
    head: SQLOutputValue,
): SQLInputValue {
    return stampText(
        asText(now),
        head === null ? null : asText(head),
    );
}

// directOnly stays off: the invitation trigger
// calls fa_message_body_json. fa_later_stamp
// takes the mint as $2, so it reads no clock.
function registerLedgerFunctions(
    db: DatabaseSync,
): void {
    db.function(
        'fa_leaf_hash',
        { deterministic: true },
        leafHash,
    );
    db.function(
        'fa_secrets_hash',
        { deterministic: true },
        secretsHash,
    );
    db.function(
        'fa_pair_root',
        { deterministic: true },
        pairRoot,
    );
    db.function(
        'fa_imf_fixdate',
        { deterministic: true },
        imfFixdateOf,
    );
    db.function(
        'fa_overlay_put_status',
        { deterministic: true },
        overlayOf,
    );
    db.function(
        'fa_message_body_bytes',
        { deterministic: true },
        bodyBytesOf,
    );
    db.function(
        'fa_message_body_json',
        { deterministic: true },
        bodyJsonOf,
    );
    db.function(
        'fa_request_id_of',
        { deterministic: true },
        requestIdOfRow,
    );
    db.function(
        'fa_later_stamp',
        { deterministic: true },
        laterStampOf,
    );
    // One call per answer row. The formal count is
    // the registered arity. The INSERT is prepared
    // on first land, on this connection, so it joins
    // the open transaction. A constraint error keeps
    // the SQLite message and errcode. Throwing here
    // is swallowed by the statement, so the error is
    // held and raised when that statement returns.
    const insertSql =
        'INSERT INTO fa_message_pairs ('
        + 'id, operation_id, path, name, supersedes, '
        + 'requester_identity_id, method, '
        + 'response_at, request, request_salt, '
        + 'request_hash, request_secrets, '
        + 'request_secrets_hash, response, '
        + 'response_salt, response_hash, '
        + 'response_secrets, '
        + 'response_secrets_hash, pair_hash'
        + ') VALUES ('
        + '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '
        + '?, ?, ?, ?, ?, ?, ?, ?, ?)';
    let insertPair:
        | ReturnType<DatabaseSync['prepare']>
        | undefined;
    function insertMessagePair(
        outcome: SQLOutputValue,
        rawOutcome: SQLOutputValue,
        id: SQLOutputValue,
        operationId: SQLOutputValue,
        path: SQLOutputValue,
        name: SQLOutputValue,
        supersedes: SQLOutputValue,
        requesterIdentityId: SQLOutputValue,
        method: SQLOutputValue,
        responseAt: SQLOutputValue,
        request: SQLOutputValue,
        requestSalt: SQLOutputValue,
        requestHash: SQLOutputValue,
        requestSecrets: SQLOutputValue,
        requestSecretsHash: SQLOutputValue,
        response: SQLOutputValue,
        responseSalt: SQLOutputValue,
        responseHash: SQLOutputValue,
        responseSecrets: SQLOutputValue,
        responseSecretsHash: SQLOutputValue,
        pairHash: SQLOutputValue,
    ): SQLInputValue {
        // The predicate stays true, so SQLite keeps
        // scanning. A stored failure ends the write.
        if (insertFailure !== undefined) {
            return 0;
        }
        if (
            outcome !== 'land'
            || rawOutcome !== 'land'
        ) {
            return 0;
        }
        if (insertPair === undefined) {
            insertPair = db.prepare(insertSql);
        }
        try {
            insertPair.run(
                id,
                operationId,
                path,
                name,
                supersedes,
                requesterIdentityId,
                method,
                responseAt,
                request,
                requestSalt,
                requestHash,
                requestSecrets,
                requestSecretsHash,
                response,
                responseSalt,
                responseHash,
                responseSecrets,
                responseSecretsHash,
                pairHash,
            );
        } catch (caught) {
            if (insertFailure === undefined) {
                insertFailure = caught;
            }
            return 0;
        }
        return 0;
    }
    db.function(
        'fa_insert_message_pair',
        insertMessagePair,
    );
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
        registerLedgerFunctions(database);
    } catch (caught) {
        database.close();
        throw caught;
    }
    seat = new SqliteWorkerSeat(database);
}

// Every kind answers in the turn it arrives in but a
// backup, which steps through pages. Its caller holds
// the seat checked out, so no post interleaves.
function rowsOf(
    request: SqliteWorkerRequest,
): readonly SqliteRow[] | Promise<readonly SqliteRow[]> {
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
        case 'guardedQuery': {
            // No await. Another post stays queued
            // until this savepoint closes, so two
            // nested statements cannot release
            // each other. The open stays outside
            // the undo: a savepoint that did not
            // open has nothing to roll back.
            const openSql = savepointSql(
                'SAVEPOINT', request.name,
            );
            const done = savepointSql(
                'RELEASE', request.name,
            );
            const back = savepointSql(
                'ROLLBACK TO', request.name,
            );
            const current = requireSeat();
            current.execLiteral(openSql);
            try {
                const rows = current.query(
                    request.sql,
                    request.params,
                );
                current.execLiteral(done);
                return rows;
            } catch (caught) {
                try {
                    current.execLiteral(back);
                    current.execLiteral(done);
                } catch (rollbackError) {
                    throw new Error(
                        'sqlite savepoint rollback failed: '
                        + messageOf(rollbackError),
                        { cause: caught },
                    );
                }
                throw caught;
            }
        }
        case 'backup':
            if (typeof request.file !== 'string') {
                throw new Error(
                    'sqlite backup file is not a string',
                );
            }
            return requireSeat().backup(request.file);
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

scope.onmessage = async (
    event: MessageEvent,
): Promise<void> => {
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
            rows: await rowsOf(data),
        };
        scope.postMessage(reply);
    } catch (caught) {
        scope.postMessage(failureReply(id, caught));
    }
};
