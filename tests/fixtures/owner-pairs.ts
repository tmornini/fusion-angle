import type { BackedDbAdapter } from '../../api/db-backed.ts';
import type { SqlClient } from '../../api/postgres-client.ts';
import { Octets } from '../../shared/http-message/octets.ts';
import {
    compareIdentifiers,
    identifierOfUuidText,
} from '../../shared/identifier.ts';
import type { MessagePairEntity } from '../../shared/types.ts';

// The owner's view of the ledger, for a test that pins a
// field the api role cannot read: every column of every
// stored pair, in (response_at, id) order. Product reads
// never come through here.

function byResponseAtThenId(
    left: MessagePairEntity,
    right: MessagePairEntity,
): number {
    if (left.response_at < right.response_at) return -1;
    if (left.response_at > right.response_at) return 1;
    return compareIdentifiers(left.id, right.id);
}

// Every committed row of the sqlite seat, whole, as copies.
// The tx type names the api role's columns; this seat
// returns every column, which is what these pins read.
export async function ownerPairsOf(
    db: BackedDbAdapter,
): Promise<MessagePairEntity[]> {
    const rows = await db.backend.read((tx) => tx.getAll());
    return (rows as MessagePairEntity[])
        .map((row) => ({ ...row }))
        .sort(byResponseAtThenId);
}

function bytesOf(value: unknown): Uint8Array {
    if (value instanceof Uint8Array) return value;
    throw new Error('column is not BYTEA');
}

function latin1Of(value: unknown): string {
    return Octets.fromBytes(bytesOf(value)).toLatin1();
}

function hexOf(value: unknown): string {
    let hex = '';
    for (const byte of bytesOf(value)) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

function textOf(value: unknown): string {
    if (typeof value === 'string') return value;
    throw new Error('column is not text');
}

function ownerPairOf(
    row: Record<string, unknown>,
): MessagePairEntity {
    return {
        id: identifierOfUuidText(textOf(row.id)),
        operation_id: identifierOfUuidText(
            textOf(row.operation_id),
        ),
        path: textOf(row.path),
        name: textOf(row.name),
        supersedes: identifierOfUuidText(
            textOf(row.supersedes),
        ),
        requester_identity_id: textOf(
            row.requester_identity_id,
        ),
        method: textOf(row.method),
        response_at: textOf(row.response_at),
        request: latin1Of(row.request),
        request_salt: hexOf(row.request_salt),
        request_hash: hexOf(row.request_hash),
        request_secrets: latin1Of(row.request_secrets),
        request_secrets_hash: hexOf(row.request_secrets_hash),
        response: latin1Of(row.response),
        response_salt: hexOf(row.response_salt),
        response_hash: hexOf(row.response_hash),
        response_secrets: latin1Of(row.response_secrets),
        response_secrets_hash: hexOf(
            row.response_secrets_hash,
        ),
        pair_hash: hexOf(row.pair_hash),
    };
}

// Every stored pair at `path` (and `name`, when given), all
// nineteen columns, decoded as the Postgres backend decodes
// them. `sql` is an owner client.
export async function ownerPairRowsOf(
    sql: SqlClient,
    path: string,
    name?: string,
): Promise<MessagePairEntity[]> {
    const rows = await sql.query<Record<string, unknown>>`
        SELECT id::text AS id,
            operation_id::text AS operation_id,
            path, name,
            supersedes::text AS supersedes,
            requester_identity_id, method,
            to_char(response_at AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                AS response_at,
            request, request_salt, request_hash,
            request_secrets, request_secrets_hash,
            response, response_salt, response_hash,
            response_secrets, response_secrets_hash,
            pair_hash
        FROM fa_message_pairs
        WHERE path = ${path}
        ORDER BY fa_message_pairs.response_at,
            fa_message_pairs.id
    `;
    return rows
        .map(ownerPairOf)
        .filter((pair) => name === undefined || pair.name === name);
}
