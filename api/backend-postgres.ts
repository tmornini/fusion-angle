// Fourth StorageBackend. postgres.js stays behind
// postgres-client. A statement inside an open client
// runs in a savepoint so a succession 23505 does not
// abort the caller. Notify stays on the write client.

import {
    type CollectionHeadRead,
    type StorageBackend,
    type Tx,
    type TxMode,
    VISIBLE_PAIR_COLUMNS,
    type VisiblePair,
} from './db.ts';
import type { MessagePairEntity } from '../shared/types.ts';
import type { SqlClient } from './postgres-client.ts';
import {
    BODY_INDEXED_PATH,
    FA_ROLES,
    POSTGRES_FENCE,
    POSTGRES_OWNER_ROLE,
    POSTGRES_SCHEMA,
    POSTGRES_SCHEMA_FENCE,
} from './schema-postgres.ts';
import { serializeRecord } from './storage-serialize.ts';
import { mapPostgresError } from './errors-postgres.ts';
import { probePostgres } from './postgres-probe.ts';
import type { ComponentState } from
    '../shared/system-status.ts';
import { Octets } from '../shared/http-message/octets.ts';
import type { NotificationEvent } from
    '../shared/notifications.ts';
import {
    FA_EVENTS_CHANNEL,
    notifyPayload,
} from './advisory-lock.ts';
import {
    identifierOfUuidText,
    uuidTextOfIdentifier,
} from '../shared/identifier.ts';
import {
    noOrganizationDocument,
    ownOrganizationDocumentsOf,
    rosterOrganizationsOf,
} from './organization-hold.ts';
import {
    isInserted,
    type Attempt,
    type StatementAnswer,
    type StatementBind,
} from '../shared/ledger-statement.ts';
import {
    mintRootBind,
    ROOT_ID,
    ROOT_NAME,
    ROOT_PATH,
} from './ledger-root.ts';
import { statementText } from
    './ledger-statement-sql.ts';
import {
    mapStatementError,
} from './ledger-statement.ts';

export const POSTGRES_DROP_SCHEMA =
    'DROP SCHEMA public CASCADE;\n'
    + 'CREATE SCHEMA public;\n'
    + 'GRANT ALL ON SCHEMA public TO CURRENT_USER;';

// A name as a Postgres quoted identifier: double quotes
// around it, each embedded double quote doubled.
export function quotedIdentifier(name: string): string {
    return '"' + name.replaceAll('"', '""') + '"';
}

// An owner verb's transaction: fa_owner's session role
// first, as its own statement, then the body.
export function ownerTransaction<R>(
    sql: SqlClient,
    fn: (tx: SqlClient) => Promise<R>,
): Promise<R> {
    return sql.begin(async (tx) => {
        await tx.unsafe(POSTGRES_OWNER_ROLE);
        return fn(tx);
    });
}

// What the reduction takes from PUBLIC, each right as the
// seed's refusal names it.
export type ReducedRight =
    | 'database CONNECT'
    | 'database TEMPORARY'
    | 'schema public USAGE'
    | 'schema public CREATE';

// A reduction that did not take. Postgres answers a REVOKE
// by a role that does not own the object with a warning,
// not a refusal, so the seed asks what PUBLIC holds after.
// The message holds only the rights' fixed names.
export class PublicStillHoldsError extends Error {
    constructor(held: readonly ReducedRight[]) {
        super(
            'PUBLIC still holds ' + held.join(', ')
            + '; refuse to seed',
        );
    }
}

// Inside an owner transaction: each absent fa_ role, then
// the database and schema public reduced to what fa_api
// needs. A racing seed's role CREATE fails and rolls its
// whole transaction back.
async function postDatabaseReduction(
    tx: SqlClient,
): Promise<void> {
    for (const role of FA_ROLES) {
        const found = await tx.query<{ absent: boolean }>`
            SELECT to_regrole(${role.name}) IS NULL AS absent
        `;
        if (found[0]?.absent === true) {
            await tx.unsafe(role.create);
        }
    }
    const named = await tx.query<{ name: string }>`
        SELECT current_database() AS name
    `;
    const database = quotedIdentifier(named[0]!.name);
    await tx.unsafe(
        'REVOKE CONNECT, TEMPORARY ON DATABASE ' + database
        + ' FROM PUBLIC;\n'
        + 'GRANT CONNECT ON DATABASE ' + database
        + ' TO fa_api;',
    );
    await tx.unsafe(POSTGRES_SCHEMA_FENCE);
    const rights = await tx.query<{
        readonly database_connect: boolean;
        readonly database_temporary: boolean;
        readonly schema_usage: boolean;
        readonly schema_create: boolean;
    }>`
        SELECT
            has_database_privilege('public', current_database(),
                'CONNECT') AS database_connect,
            has_database_privilege('public', current_database(),
                'TEMPORARY') AS database_temporary,
            has_schema_privilege('public', 'public', 'USAGE')
                AS schema_usage,
            has_schema_privilege('public', 'public', 'CREATE')
                AS schema_create
    `;
    const row = rights[0]!;
    const asked: readonly [ReducedRight, boolean][] = [
        ['database CONNECT', row.database_connect],
        ['database TEMPORARY', row.database_temporary],
        ['schema public USAGE', row.schema_usage],
        ['schema public CREATE', row.schema_create],
    ];
    const held = asked
        .filter(([, holds]) => holds)
        .map(([right]) => right);
    if (held.length > 0) throw new PublicStillHoldsError(held);
}

// Inside an owner transaction, after the DDL: the fence,
// rebuilt whole. Its one caller is seed.
export async function postFence(sql: SqlClient): Promise<void> {
    await sql.unsafe(POSTGRES_FENCE);
}

// The organization's genesis row for $1 the organization,
// locked through the owner's function (spec decision 5): a
// row lock needs UPDATE, which the api role does not hold.
// The function's set column takes the function's name, so
// the alias names it id.
export const ORGANIZATION_ROW_FOR_SHARE_SQL =
    'SELECT id FROM fa_organization_row_for_share($1) AS id';
export const ORGANIZATION_ROW_FOR_UPDATE_SQL =
    'SELECT id FROM fa_organization_row_for_update($1) AS id';

// The ledger root, locked FOR UPDATE through the owner's
// function, as the organization's row is: the hold a write
// that may mint an identity for an address takes first.
export const IDENTITY_CREATION_HOLD_SQL =
    'SELECT id FROM fa_identity_creation_hold() AS id';

// The owner's function reads the one fenced column the api
// role needs (spec decision 6): one row, the bytea or null.
const CREDENTIAL_SECRETS_SQL =
    'SELECT fa_credential_secrets($1, $2) AS secrets';

export interface PostgresTx extends Tx {
    getDocumentHistory(
        path: string,
        name: string,
    ): Promise<VisiblePair[]>;
    getHead(path: string, name: string): Promise<{
        readonly id: string;
        readonly method: string;
    } | null>;
    notify(event: NotificationEvent): Promise<void>;
}

export class PostgresBackend implements StorageBackend {
    readonly #sql: SqlClient;

    constructor(sql: SqlClient) {
        this.#sql = sql;
    }

    async read<R>(
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R> {
        try {
            return await fn(
                postgresTx(this.#sql, 'readonly', false),
            );
        } catch (error) {
            throw mapPostgresError(error);
        }
    }

    async transaction<R>(
        mode: TxMode,
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R> {
        try {
            return await this.#sql.begin(
                (sql) => fn(
                    postgresTx(sql, mode, true),
                ),
            );
        } catch (error) {
            throw mapPostgresError(error);
        }
    }

    // The seed is an operator verb, never a wire answer, so
    // its refusal keeps the SQLSTATE the operator reads.
    seedTransaction<R>(
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R> {
        return ownerTransaction(this.#sql, async (sql) => {
            await postDatabaseReduction(sql);
            await sql.unsafe(POSTGRES_SCHEMA);
            await postFence(sql);
            return fn(postgresTx(sql, 'readwrite', true));
        });
    }

    async ensureTable(): Promise<void> {
        try {
            await ownerTransaction(this.#sql, async (sql) => {
                await sql.unsafe(POSTGRES_SCHEMA);
                const root = await sql.query<{
                    id: string;
                }>`
                    SELECT id FROM fa_message_pairs
                    WHERE path = ${ROOT_PATH}
                      AND name = ${ROOT_NAME}
                      AND id = ${uuidTextOfIdentifier(ROOT_ID)}
                    LIMIT 1
                `;
                if (root.length > 0) return;
                await queryStatement(
                    sql, 'blind', [mintRootBind()],
                );
            });
        } catch (error) {
            throw mapPostgresError(error);
        }
    }

    async executeLedger(
        attempt: Attempt,
        rows: readonly StatementBind[],
        _now: string | undefined,
        tx: Tx | undefined,
    ): Promise<StatementAnswer[]> {
        const organizations = rosterOrganizationsOf(rows);
        const own = ownOrganizationDocumentsOf(rows);
        try {
            if (tx === undefined) {
                if (organizations.length === 0) {
                    return await queryStatement(
                        this.#sql, attempt, rows,
                    );
                }
                // A roster write's take must outlive its
                // statement, so a bare one gets a
                // transaction of its own.
                return await this.#sql.begin(async (sql) => {
                    await takeOrganizations(
                        sql, organizations, own,
                    );
                    return queryStatement(sql, attempt, rows);
                });
            }
            // A 23505 aborts the surrounding transaction,
            // and postgres.js rethrows that error after
            // the caller catches it. A savepoint keeps
            // the refusal on the statement; the take runs
            // before it, on the transaction itself.
            const sql = clientOf(tx);
            await takeOrganizations(sql, organizations, own);
            return await sql.begin((sp) =>
                queryStatement(sp, attempt, rows),
            );
        } catch (error) {
            throw mapStatementError(error);
        }
    }

    async hasSchema(): Promise<boolean> {
        try {
            const rows = await this.#sql.query<{
                present: boolean;
            }>`
                SELECT to_regclass('fa_message_pairs') IS NOT NULL
                    AS present
            `;
            return rows[0]!.present;
        } catch (error) {
            throw mapPostgresError(error);
        }
    }

    postSchemaCreation(): Promise<void> {
        return this.ensureTable();
    }

    async deleteSchema(): Promise<void> {
        try {
            await ownerTransaction(
                this.#sql,
                (sql) => sql.unsafe(POSTGRES_DROP_SCHEMA),
            );
        } catch (error) {
            throw mapPostgresError(error);
        }
    }

    probe(): Promise<ComponentState> {
        return probePostgres(this.#sql);
    }
}

// Notify needs an open write client. Standalone read
// passes false; transaction() passes true.
const clients = new WeakMap<Tx, SqlClient>();

function clientOf(tx: Tx): SqlClient {
    const sql = clients.get(tx);
    if (sql === undefined) {
        throw new Error('ledger client missing');
    }
    return sql;
}

function postgresTx(
    sql: SqlClient,
    mode: TxMode,
    coordination: boolean,
): Tx {
    const assertWritable = (): void => {
        if (mode === 'readonly') {
            throw new Error(
                'Cannot write in a readonly transaction.',
            );
        }
    };
    const tx: Tx = {
        async getById(
            id: string,
        ): Promise<VisiblePair | null> {
            const rows = await selectPairById(sql, id);
            const row = rows[0];
            return row === undefined
                ? null
                : entityOf(row);
        },
        async getAll(): Promise<VisiblePair[]> {
            const rows = await selectAll(sql);
            return rows.map((row) => entityOf(row));
        },
        async getCollectionPairs(
            path: string,
        ): Promise<VisiblePair[]> {
            const rows = await selectCollectionPairs(
                sql, path,
            );
            return rows.map((row) => entityOf(row));
        },
        async getDocumentHistory(
            path: string,
            name: string,
        ): Promise<VisiblePair[]> {
            const rows = await selectDocumentHistory(
                sql, path, name,
            );
            return rows.map((row) => entityOf(row));
        },
        async getHeadPair(
            path: string,
            name: string,
        ): Promise<VisiblePair | null> {
            const rows = await selectHeadPair(sql, path, name);
            const row = rows[0];
            return row === undefined
                ? null
                : entityOf(row);
        },
        async getCollectionHeadPairs(path: string): Promise<VisiblePair[]> {
            const rows = await selectCollectionHeadPairs(
                sql, path,
            );
            return rows.map((row) => entityOf(row));
        },
        async getCollectionHeadPairsContaining(
            path: string,
            contains: Readonly<Record<string, string>>,
        ): Promise<VisiblePair[]> {
            assertBodyIndexed(path);
            // npm:postgres describes $2::jsonb, then
            // JSON.stringifies the value. A string is
            // encoded twice and matches nothing.
            const rows = await sql.unsafe<
                Record<string, unknown>
            >(
                COLLECTION_HEAD_PAIRS_CONTAINING_SQL,
                [path, contains],
            );
            return rows.map((row) => entityOf(row));
        },
        async getCollectionHeadPairsBatch(
            reads: readonly CollectionHeadRead[],
        ): Promise<VisiblePair[][]> {
            if (reads.length === 0) {
                return [];
            }
            const statement = collectionHeadBatchStatement(reads);
            const rows = await sql.unsafe<
                Record<string, unknown>
            >(statement.text, statement.parameters);
            return batchAnswers(reads.length, rows);
        },
        async getCredentialSecrets(
            path: string,
            name: string,
        ): Promise<Uint8Array | null> {
            const rows = await sql.unsafe<{ secrets: unknown }>(
                CREDENTIAL_SECRETS_SQL, [path, name],
            );
            const secrets = rows[0]!.secrets;
            return secrets === null
                ? null
                : bytesOfBytea(secrets);
        },
        async append(
            row: MessagePairEntity,
        ): Promise<boolean> {
            assertWritable();
            const written = serializeRecord(
                row as unknown as Record<string, unknown>,
                'fa_message_pairs',
            );
            return insertPair(sql, written);
        },
        ...(coordination
            ? {
                async notify(
                    event: NotificationEvent,
                ): Promise<void> {
                    const payload = notifyPayload(event);
                    await sql.query`
                        SELECT pg_notify(
                            ${FA_EVENTS_CHANNEL},
                            ${payload}
                        )
                    `;
                },
            }
            : {}),
        async getHead(
            path: string,
            name: string,
        ): Promise<{
            readonly id: string;
            readonly method: string;
        } | null> {
            const rows = await selectHead(sql, path, name);
            const row = rows[0];
            if (row === undefined) {
                return null;
            }
            return {
                id: identifierOfUuidText(row.id),
                method: row.method,
            };
        },
        async holdOrganization(
            organizationId: string,
        ): Promise<void> {
            assertWritable();
            const rows = await sql.unsafe<{ id: string }>(
                ORGANIZATION_ROW_FOR_SHARE_SQL, [organizationId],
            );
            if (rows.length === 0) {
                throw noOrganizationDocument(organizationId);
            }
        },
        // No answer is judged here, where an organization's
        // is: boot listens only on a ledger that holds its
        // root (assertLedgerRoot), so the row is there.
        async holdIdentityCreation(): Promise<void> {
            assertWritable();
            await sql.unsafe(IDENTITY_CREATION_HOLD_SQL);
        },
    };
    clients.set(tx, sql);
    return tx;
}

// FOR UPDATE on each organization's genesis row, in the
// order given, before the roster statement: two roster
// writers queue, and a flow write's share waits or is
// waited on. An absent row refuses the write unless the
// statement itself PUTs that organization's document — then
// the statement is the genesis, and no one else can see it.
async function takeOrganizations(
    sql: SqlClient,
    organizations: readonly string[],
    own: ReadonlySet<string>,
): Promise<void> {
    for (const organizationId of organizations) {
        const rows = await sql.unsafe<{ id: string }>(
            ORGANIZATION_ROW_FOR_UPDATE_SQL, [organizationId],
        );
        if (rows.length === 0 && !own.has(organizationId)) {
            throw noOrganizationDocument(organizationId);
        }
    }
}

// The twelve visible columns, decoded; any other column the
// row carries is not the api role's and is not kept. An
// absent column throws.
function entityOf(
    row: Record<string, unknown>,
): VisiblePair {
    return {
        id: identifierOfUuidText(textField(row, 'id')),
        operation_id: identifierOfUuidText(
            textField(row, 'operation_id'),
        ),
        path: textField(row, 'path'),
        name: textField(row, 'name'),
        supersedes: identifierOfUuidText(
            textField(row, 'supersedes'),
        ),
        requester_identity_id: textField(
            row, 'requester_identity_id',
        ),
        method: textField(row, 'method'),
        response_at: textField(row, 'response_at'),
        request_hash: hexOfBytea(row.request_hash),
        response: latin1OfBytea(row.response),
        response_salt: hexOfBytea(row.response_salt),
        response_hash: hexOfBytea(row.response_hash),
    };
}

// Node Buffer.toString('latin1') — never TextDecoder.
function latin1OfBytea(value: unknown): string {
    const asBuffer = value as {
        toString?: (encoding: string) => string;
    };
    if (
        value instanceof Uint8Array
        && typeof asBuffer.toString === 'function'
        && asBuffer.toString
            !== Uint8Array.prototype.toString
    ) {
        return asBuffer.toString('latin1');
    }
    if (value instanceof Uint8Array) {
        return Octets.fromBytes(value).toLatin1();
    }
    throw new Error('message is not BYTEA');
}

function byteaOfWire(message: unknown): Uint8Array {
    if (typeof message !== 'string') {
        throw new Error(
            'message must be a Latin-1 wire',
        );
    }
    return Octets.fromLatin1(message).asBytes();
}

function bytesOfBytea(value: unknown): Uint8Array {
    if (value instanceof Uint8Array) return value;
    throw new Error('message is not BYTEA');
}

function hexOfBytea(value: unknown): string {
    let hex = '';
    for (const byte of bytesOfBytea(value)) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

function byteaOfHex(hex: string): Uint8Array {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(
            hex.slice(i * 2, i * 2 + 2), 16,
        );
    }
    return bytes;
}

function textField(
    row: Record<string, unknown>,
    name: string,
): string {
    const value = row[name];
    if (typeof value !== 'string') {
        throw new Error(
            `NOT NULL violation: "${name}" is`
            + ` ${String(value)}.`,
        );
    }
    return value;
}

// Every pair read names the twelve visible columns, never a
// star: the api role may read no other. The stamp comes back
// as the six-digit zulu text the gate minted: the column is
// timestamptz, the seam speaks RFC-3339. The list is written
// per statement — the SqlClient seam carries no fragments —
// and ORDER BY qualifies the native column, because a bare
// name binds to the alias.

async function selectPairById(
    sql: SqlClient,
    id: string,
): Promise<Record<string, unknown>[]> {
    return sql.query`
        SELECT id, operation_id, path, name, supersedes,
            requester_identity_id, method,
            to_char(response_at AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                AS response_at,
            request_hash, response, response_salt,
            response_hash
        FROM fa_message_pairs
        WHERE id = ${uuidTextOfIdentifier(id)}
    `;
}

async function selectAll(
    sql: SqlClient,
): Promise<Record<string, unknown>[]> {
    return sql.query`
        SELECT id, operation_id, path, name, supersedes,
            requester_identity_id, method,
            to_char(response_at AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                AS response_at,
            request_hash, response, response_salt,
            response_hash
        FROM fa_message_pairs
        ORDER BY fa_message_pairs.response_at, fa_message_pairs.id
    `;
}

async function selectCollectionPairs(
    sql: SqlClient,
    path: string,
): Promise<Record<string, unknown>[]> {
    return sql.query`
        SELECT id, operation_id, path, name, supersedes,
            requester_identity_id, method,
            to_char(response_at AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                AS response_at,
            request_hash, response, response_salt,
            response_hash
        FROM fa_message_pairs
        WHERE path = ${path}
        ORDER BY fa_message_pairs.response_at, fa_message_pairs.id
    `;
}

async function selectDocumentHistory(
    sql: SqlClient,
    path: string,
    name: string,
): Promise<Record<string, unknown>[]> {
    return sql.query`
        SELECT id, operation_id, path, name, supersedes,
            requester_identity_id, method,
            to_char(response_at AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                AS response_at,
            request_hash, response, response_salt,
            response_hash
        FROM fa_message_pairs
        WHERE path = ${path}
          AND name = ${name}
        ORDER BY fa_message_pairs.response_at, fa_message_pairs.id
    `;
}

async function selectHead(
    sql: SqlClient,
    path: string,
    name: string,
): Promise<{ id: string; method: string }[]> {
    return sql.query<{ id: string; method: string }>`
        SELECT id, method
        FROM fa_message_pairs
        WHERE path = ${path}
          AND name = ${name}
          AND method IN ('PUT', 'DELETE')
        ORDER BY response_at DESC, id DESC
        LIMIT 1
    `;
}

// One backward walk of the document index under a Limit.
async function selectHeadPair(
    sql: SqlClient,
    path: string,
    name: string,
): Promise<Record<string, unknown>[]> {
    return sql.query`
        SELECT id, operation_id, path, name, supersedes,
            requester_identity_id, method,
            to_char(response_at AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                AS response_at,
            request_hash, response, response_salt,
            response_hash
        FROM fa_message_pairs
        WHERE path = ${path}
          AND name = ${name}
          AND method IN ('PUT', 'DELETE')
        ORDER BY fa_message_pairs.response_at DESC,
            fa_message_pairs.id DESC
        LIMIT 1
    `;
}

// The collection head reads' projection: the pair's twelve
// visible columns, its stamp rendered as RFC 3339 text in
// UTC.
const HEAD_COLUMNS: readonly string[] = [
    'heads.id, heads.operation_id, heads.path,',
    '    heads.name, heads.supersedes,',
    '    heads.requester_identity_id, heads.method,',
    "    to_char(response_at AT TIME ZONE 'UTC',",
    `        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    '        AS response_at,',
    '    heads.request_hash, heads.response,',
    '    heads.response_salt, heads.response_hash',
];

// The twelve as the row `head` stores them: the head reads
// order on the native stamp before rendering it.
const HEAD_PAIR_COLUMNS = VISIBLE_PAIR_COLUMNS
    .map((column) => 'head.' + column)
    .join(', ');

const HEADS_ORDER = 'ORDER BY heads.response_at, heads.id';

// A skip walk of the document index (spec §6): one probe
// per document, however many versions it holds. A name
// with no PUT or DELETE pair has no head. `path` is the
// placeholder its value binds to; `columns` the
// projection. Unordered: the reader orders the heads.
function collectionHeadsSelect(
    path: string,
    columns: readonly string[],
): string {
    return [
        'WITH RECURSIVE names AS (',
        '    (',
        '        SELECT name FROM fa_message_pairs',
        '        WHERE path = ' + path,
        '        ORDER BY name',
        '        LIMIT 1',
        '    )',
        '    UNION ALL',
        '    SELECT (',
        '        SELECT later.name FROM fa_message_pairs later',
        '        WHERE later.path = ' + path,
        '          AND later.name > names.name',
        '        ORDER BY later.name',
        '        LIMIT 1',
        '    )',
        '    FROM names',
        '    WHERE names.name IS NOT NULL',
        ')',
        'SELECT ' + columns.join('\n'),
        'FROM names',
        'CROSS JOIN LATERAL (',
        '    SELECT ' + HEAD_PAIR_COLUMNS,
        '    FROM fa_message_pairs head',
        '    WHERE head.path = ' + path,
        '      AND head.name = names.name',
        "      AND head.method IN ('PUT', 'DELETE')",
        '    ORDER BY head.response_at DESC, head.id DESC',
        '    LIMIT 1',
        ') heads',
        'WHERE names.name IS NOT NULL',
        "  AND heads.method = 'PUT'",
    ].join('\n');
}

// The walked heads, a small set, sort in memory.
export const COLLECTION_HEAD_PAIRS_SQL = collectionHeadsSelect(
    '$1', HEAD_COLUMNS,
) + '\n' + HEADS_ORDER;

// Prepared, as the tagged query it replaced was: one
// round trip against the cached statement.
async function selectCollectionHeadPairs(
    sql: SqlClient,
    path: string,
): Promise<Record<string, unknown>[]> {
    return sql.unsafe<Record<string, unknown>>(
        COLLECTION_HEAD_PAIRS_SQL, [path], { prepare: true },
    );
}

// '/invitations/' is the partial index's predicate,
// written in the statement. A bound path alone cannot
// prove it, so a generic plan would not use the index.
if (BODY_INDEXED_PATH !== '/invitations/') {
    throw new Error(
        'BODY_INDEXED_PATH and its index predicate differ',
    );
}

function assertBodyIndexed(path: string): void {
    if (path !== BODY_INDEXED_PATH) {
        throw new Error('no body index at ' + path);
    }
}

// `path` is the caller's path's placeholder; `contains`
// the containment object's. Neither value is written into
// the SQL. `columns` is the projection. Unordered: the
// reader orders the heads.
function containingHeadsSelect(
    path: string,
    contains: string,
    columns: readonly string[],
): string {
    return [
        'SELECT ' + columns.join('\n'),
        'FROM (',
        '    SELECT DISTINCT ON (head.name) ' + HEAD_PAIR_COLUMNS,
        '    FROM fa_message_pairs head',
        "    WHERE head.path = '/invitations/'",
        '      AND head.path = ' + path,
        "      AND head.method IN ('PUT', 'DELETE')",
        '      AND head.name IN (',
        '          SELECT version.name',
        '          FROM fa_message_pairs version',
        "          WHERE version.path = '/invitations/'",
        '            AND version.path = ' + path,
        '            AND fa_message_body_json(version.response)',
        '                @> ' + contains + '::jsonb',
        '      )',
        '    ORDER BY head.name, head.response_at DESC,',
        '        head.id DESC',
        ') heads',
        "WHERE heads.method = 'PUT'",
    ].join('\n');
}

export const COLLECTION_HEAD_PAIRS_CONTAINING_SQL =
    containingHeadsSelect('$1', '$2', HEAD_COLUMNS)
    + '\n' + HEADS_ORDER;

// Each entry is its single read's statement, tagged with
// its index and its raw stamp, under UNION ALL: one
// statement, one snapshot. Each branch keeps its single
// read's plan; the result sorts by (entry, the single
// read's order).
export function collectionHeadBatchStatement(
    reads: readonly CollectionHeadRead[],
): {
    readonly text: string;
    readonly parameters: readonly unknown[];
} {
    const parameters: unknown[] = [];
    const bind = (value: unknown): string => {
        parameters.push(value);
        return '$' + String(parameters.length);
    };
    const branches = reads.map((read, entry) => {
        const columns = [
            String(entry) + ' AS batch_entry,',
            'heads.response_at AS batch_at,',
            ...HEAD_COLUMNS,
        ];
        if (!('contains' in read)) {
            return collectionHeadsSelect(
                bind(read.path), columns,
            );
        }
        assertBodyIndexed(read.path);
        // The object itself, as the single read binds it:
        // a JSON string would be encoded twice.
        return containingHeadsSelect(
            bind(read.path), bind(read.contains), columns,
        );
    });
    return {
        text: branches.map((branch) => '(' + branch + ')')
            .join('\nUNION ALL\n')
            + '\nORDER BY batch_entry, batch_at, id',
        parameters,
    };
}

// One answer per entry; a row names its entry.
function batchAnswers(
    count: number,
    rows: readonly Record<string, unknown>[],
): VisiblePair[][] {
    const answers: VisiblePair[][] = Array.from(
        { length: count }, () => [],
    );
    for (const row of rows) {
        const {
            batch_entry: entry,
            batch_at: _at,
            ...pair
        } = row;
        const answer = typeof entry === 'number'
            ? answers[entry]
            : undefined;
        if (answer === undefined) {
            throw new Error('head batch row outside its entries');
        }
        answer.push(entityOf(pair));
    }
    return answers;
}

async function insertPair(
    sql: SqlClient,
    row: Record<string, unknown>,
): Promise<boolean> {
    const id = uuidTextOfIdentifier(
        textField(row, 'id'),
    );
    const path = textField(row, 'path');
    const name = textField(row, 'name');
    const requester = textField(
        row, 'requester_identity_id',
    );
    const method = textField(row, 'method');
    const supersedes = uuidTextOfIdentifier(
        textField(row, 'supersedes'),
    );
    const request = byteaOfWire(row.request);
    const requestSalt = byteaOfHex(
        textField(row, 'request_salt'),
    );
    const requestHash = byteaOfHex(
        textField(row, 'request_hash'),
    );
    const requestSecrets = byteaOfWire(row.request_secrets);
    const requestSecretsHash = byteaOfHex(
        textField(row, 'request_secrets_hash'),
    );
    const responseAt = textField(row, 'response_at');
    const response = byteaOfWire(row.response);
    const responseSalt = byteaOfHex(
        textField(row, 'response_salt'),
    );
    const responseHash = byteaOfHex(
        textField(row, 'response_hash'),
    );
    const responseSecrets = byteaOfWire(row.response_secrets);
    const responseSecretsHash = byteaOfHex(
        textField(row, 'response_secrets_hash'),
    );
    const pairHash = byteaOfHex(
        textField(row, 'pair_hash'),
    );
    const operationId = uuidTextOfIdentifier(
        textField(row, 'operation_id'),
    );
    // ::text before ::timestamptz, measured: npm:postgres
    // infers a bound parameter's wire type from the cast (or
    // the destination column) and round-trips a bare
    // ${x}::timestamptz through its own encoder, which drops
    // sub-millisecond digits. Landing the parameter as text
    // first keeps the driver out of the way; Postgres itself
    // then parses the full six-digit microsecond text at
    // full resolution, server-side.
    const inserted = await sql.query<{ id: string }>`
        INSERT INTO fa_message_pairs (
            id, operation_id, path, name, supersedes,
            requester_identity_id, method, response_at,
            request, request_salt, request_hash,
            request_secrets, request_secrets_hash,
            response, response_salt, response_hash,
            response_secrets, response_secrets_hash,
            pair_hash
        ) VALUES (
            ${id}, ${operationId}, ${path}, ${name},
            ${supersedes},
            ${requester}, ${method},
            ${responseAt}::text::timestamptz,
            ${request}, ${requestSalt}, ${requestHash},
            ${requestSecrets}, ${requestSecretsHash},
            ${response}, ${responseSalt}, ${responseHash},
            ${responseSecrets}, ${responseSecretsHash},
            ${pairHash}
        )
        ON CONFLICT (id) DO NOTHING
        RETURNING id
    `;
    return inserted.length === 1;
}

type StatementResult = {
    id: string,
    path: string,
    name: string,
    method: string,
    outcome: string,
    raw_outcome: string,
    stamp: string,
    response: unknown,
    head_id: string | null,
    head_response: unknown,
    head_method: string | null,
    requester_identity_id: string,
    head_response_at: string | null,
    head_requester_identity_id: string | null,
    supersedes: string,
    request_hash: string,
    request_secrets_hash: string,
    response_hash: string,
    response_secrets_hash: string,
    pair_hash: string,
};

// The ledger statement's binds: the attempt class, then
// each row's, in the order statementText declares them.
export function statementParametersOf(
    attempt: Attempt,
    rows: readonly StatementBind[],
): unknown[] {
    const parameters: unknown[] = [attempt];
    for (const row of rows) {
        parameters.push(
            uuidTextOfIdentifier(row.id),
            uuidTextOfIdentifier(row.operationId),
            row.path,
            row.name,
            row.requesterIdentityId,
            row.method,
            row.request,
            row.requestSalt,
            row.requestSecrets,
            row.responsePrefix,
            row.responseSuffix,
            row.responseSalt,
            row.responseSecrets,
            row.ifMatch === null
                ? null
                : uuidTextOfIdentifier(row.ifMatch),
            row.notify,
        );
    }
    return parameters;
}

async function queryStatement(
    sql: SqlClient,
    attempt: Attempt,
    rows: readonly StatementBind[],
): Promise<StatementAnswer[]> {
    let result: StatementResult[];
    try {
        result = await sql.unsafe<StatementResult>(
            statementText(rows.length),
            statementParametersOf(attempt, rows),
        );
    } catch (error) {
        throw mapStatementError(error);
    }
    if (result.length !== rows.length) {
        throw new Error(
            'ledger statement returned '
            + String(result.length) + ' rows',
        );
    }
    return result.map((row, index) => {
        const source = rows[index]!;
        const outcome = row.outcome;
        if (
            outcome !== 'land'
            && outcome !== 'matched'
            && outcome !== 'stale'
        ) {
            throw new Error(
                'ledger statement outcome ' + outcome,
            );
        }
        const rawOutcome = row.raw_outcome;
        if (
            rawOutcome !== 'land'
            && rawOutcome !== 'matched'
            && rawOutcome !== 'stale'
        ) {
            throw new Error(
                'ledger statement outcome ' + rawOutcome,
            );
        }
        const headMethod = row.head_method;
        if (
            headMethod !== null
            && headMethod !== 'PUT'
            && headMethod !== 'DELETE'
        ) {
            throw new Error(
                'ledger statement head method ' + headMethod,
            );
        }
        return {
            id: source.id,
            path: row.path,
            name: row.name,
            method: row.method,
            outcome,
            rawOutcome,
            stamp: row.stamp,
            response: bytesOfBytea(row.response),
            headId: row.head_id === null
                ? null
                : identifierOfUuidText(row.head_id),
            headResponse: row.head_response === null
                ? null
                : bytesOfBytea(row.head_response),
            headMethod,
            requesterIdentityId: row.requester_identity_id,
            headResponseAt: row.head_response_at,
            headRequesterIdentityId:
                row.head_requester_identity_id,
            inserted: isInserted(outcome, rawOutcome),
            supersedes: identifierOfUuidText(
                row.supersedes,
            ),
            requestHashHex: row.request_hash,
            requestSecretsHashHex: row.request_secrets_hash,
            responseHashHex: row.response_hash,
            responseSecretsHashHex: row.response_secrets_hash,
            pairHashHex: row.pair_hash,
        };
    });
}
