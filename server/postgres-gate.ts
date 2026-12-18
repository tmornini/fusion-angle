// Shared Postgres entry gates. boot.ts and
// postgres-seed.ts import this and never
// import each other.

import { FENCED_PAIR_COLUMNS } from '../api/db.ts';
import { isUndefinedTable } from
    '../api/errors-postgres.ts';
import {
    ROOT_ID,
    ROOT_NAME,
    ROOT_PATH,
} from '../api/ledger-root.ts';
import { uuidTextOfIdentifier } from
    '../shared/identifier.ts';
import type { SqlClient } from
    '../api/postgres-client.ts';
import {
    BUILD_MISMATCH,
    MALFORMED_GIT_SHA,
    MISSING_GIT_SHA,
} from './git-sha.ts';
import {
    MAIL_API_KEY_MALFORMED,
    MAIL_API_KEY_REFUSED,
    MAIL_FROM_MALFORMED,
    MAIL_STREAM_INVITATION_REFUSED,
    MAIL_STREAM_PASSWORD_RESET_REFUSED,
    MAIL_STREAM_SIGN_UP_REFUSED,
    MAIL_TRANSPORT_MALFORMED,
    MAIL_VENDOR_MISSING,
    MAIL_VENDOR_UNKNOWN,
    OUTBOX_NOT_PRIVATE,
    OUTBOX_NOT_WRITABLE,
    PUBLIC_ORIGIN_MALFORMED,
} from './mail-refusals.ts';
import { CLIENT_ADDRESS_MALFORMED } from './client-address.ts';

export const STATEMENT_TIMEOUT_MS = 30_000;
export const POOL_ACQUIRE_TIMEOUT_MS = 5_000;
export const UTF8_REQUIRED =
    'Postgres server_encoding must be UTF8';
export const LEDGER_ROOT_ABSENT =
    'ledger root absent; seed with ./bin/postgres-seed';
export const NO_ARGUMENTS =
    'fusion-angle serve takes no arguments; seed with '
    + './bin/postgres-seed';
// RFC 7518 section 3.2 sets the floor for an HS256 key.
export const SIGNING_KEY_MIN_BYTES = 32;
export const SIGNING_KEY_TOO_SHORT =
    'FA_JWT_HMAC_SIGNING_KEY must be at least 32 bytes';
export const LEGACY_MESSAGE_TABLES =
    'legacy message tables present; wipe with '
    + './bin/postgres-wipe';
export const SERVING_LOGIN_HOLDS = 'serving login holds ';
// The notification limits' refusals name the variable and
// never the value it held.
export const STREAMS_PER_IDENTITY_MALFORMED =
    'FA_NOTIFICATION_STREAMS_PER_IDENTITY must be an integer'
    + ' of at least 1';
export const STREAMS_PER_PROCESS_MALFORMED =
    'FA_NOTIFICATION_STREAMS_PER_PROCESS must be an integer'
    + ' of at least 1';
export const HEARTBEAT_SECONDS_MALFORMED =
    'FA_NOTIFICATION_HEARTBEAT_SECONDS must be an integer'
    + ' of at least 1';
export const STREAMS_PER_IDENTITY_ABOVE_PROCESS =
    'FA_NOTIFICATION_STREAMS_PER_IDENTITY must not exceed'
    + ' FA_NOTIFICATION_STREAMS_PER_PROCESS';
export const HEARTBEAT_NOT_BELOW_ACCESS_TTL =
    'FA_NOTIFICATION_HEARTBEAT_SECONDS must be less than the'
    + " access token's lifetime";

export function requiredEnvBy(
    name: string,
    read: (name: string) => string | undefined,
): string {
    const value = read(name);
    if (value === undefined || value === '') {
        throw new Error('missing required env ' + name);
    }
    return value;
}

export async function assertUtf8(
    sql: SqlClient,
): Promise<void> {
    const rows = await sql.query<{
        server_encoding: string;
    }>`
        SHOW server_encoding
    `;
    if (rows[0]?.server_encoding !== 'UTF8') {
        throw new Error(UTF8_REQUIRED);
    }
}

// The root at its address with the nil id; 42P01
// (undefined table) reads as absent. A seed lands the root
// in its one transaction, so no root, no listen.
export async function assertLedgerRoot(
    sql: SqlClient,
): Promise<void> {
    let rows: readonly { id: string }[];
    try {
        rows = await sql.query<{ id: string }>`
            SELECT id FROM fa_message_pairs
            WHERE path = ${ROOT_PATH}
              AND name = ${ROOT_NAME}
              AND id = ${uuidTextOfIdentifier(ROOT_ID)}
            LIMIT 1
        `;
    } catch (error) {
        if (isUndefinedTable(error)) {
            throw new Error(LEDGER_ROOT_ABSENT);
        }
        throw error;
    }
    if (rows.length === 0) {
        throw new Error(LEDGER_ROOT_ABSENT);
    }
}

// The pre-ledger tables, the master era's message_pairs,
// and the marker a pre-0h ledger seed left: wipe, never
// seed beside them.
export async function assertNoLegacyMessageTables(
    sql: SqlClient,
): Promise<void> {
    const names = [
        'pairs', 'requests', 'responses',
        'message_pairs', 'schema_marker',
    ] as const;
    for (const name of names) {
        const rows = await sql.query<{
            rel: string | null;
        }>`
            SELECT to_regclass(${name}) AS rel
        `;
        if (rows[0]?.rel !== null
            && rows[0]?.rel !== undefined) {
            throw new Error(LEGACY_MESSAGE_TABLES);
        }
    }
}

// The rights 0f's fence keeps from fa_api, as the one row
// the privilege functions answer; they read no catalog
// table, so fa_api may ask them. selects answers
// FENCED_PAIR_COLUMNS in its order, from the constant
// itself, so no second list pairs a column with its right.
type ServingRights = {
    readonly selects: readonly boolean[];
    readonly update: boolean;
    readonly delete: boolean;
    readonly temporary: boolean;
};

const TABLE_RIGHTS: readonly (
    readonly [string, Exclude<keyof ServingRights, 'selects'>]
)[] = [
    ['UPDATE', 'update'],
    ['DELETE', 'delete'],
    ['TEMPORARY', 'temporary'],
];

// A table's owner passes every row policy, so an owner
// login serving voids the fence: refuse, naming each
// right held. Only false is not held, so a right the
// row fails to answer refuses too.
export async function assertServingPrivileges(
    sql: SqlClient,
): Promise<void> {
    const rows = await sql.query<ServingRights>`
        SELECT
            ARRAY(
                SELECT has_column_privilege('fa_message_pairs',
                    c.name, 'SELECT')
                FROM unnest(string_to_array(
                    ${FENCED_PAIR_COLUMNS.join(' ')}, ' '
                )) WITH ORDINALITY AS c(name, position)
                ORDER BY c.position
            ) AS selects,
            has_any_column_privilege('fa_message_pairs',
                'UPDATE') AS update,
            has_table_privilege('fa_message_pairs',
                'DELETE') AS delete,
            has_database_privilege(current_database(),
                'TEMPORARY') AS temporary
    `;
    const row = rows[0];
    const held = [
        ...FENCED_PAIR_COLUMNS
            .filter((_column, i) => row?.selects[i] !== false)
            .map((column) => 'SELECT ' + column),
        ...TABLE_RIGHTS
            .filter(([, key]) => row?.[key] !== false)
            .map(([right]) => right),
    ];
    if (held.length > 0) {
        throw new Error(SERVING_LOGIN_HOLDS + held.join(', '));
    }
}

// Boot's gates in order: UTF-8, legacy, root, privileges.
// Boot calls this and nothing else before listening.
export async function assertBootable(
    sql: SqlClient,
): Promise<void> {
    await assertUtf8(sql);
    await assertNoLegacyMessageTables(sql);
    await assertLedgerRoot(sql);
    await assertServingPrivileges(sql);
}

const SAFE_BOOT_MESSAGES: ReadonlySet<string> = new Set([
    UTF8_REQUIRED,
    LEDGER_ROOT_ABSENT,
    NO_ARGUMENTS,
    SIGNING_KEY_TOO_SHORT,
    LEGACY_MESSAGE_TABLES,
    MISSING_GIT_SHA,
    MALFORMED_GIT_SHA,
    BUILD_MISMATCH,
    STREAMS_PER_IDENTITY_MALFORMED,
    STREAMS_PER_PROCESS_MALFORMED,
    HEARTBEAT_SECONDS_MALFORMED,
    STREAMS_PER_IDENTITY_ABOVE_PROCESS,
    HEARTBEAT_NOT_BELOW_ACCESS_TTL,
    CLIENT_ADDRESS_MALFORMED,
    // The mail refusals: each a constant that names a
    // variable and its rule and holds no value.
    MAIL_TRANSPORT_MALFORMED,
    MAIL_API_KEY_REFUSED,
    MAIL_API_KEY_MALFORMED,
    MAIL_FROM_MALFORMED,
    PUBLIC_ORIGIN_MALFORMED,
    OUTBOX_NOT_WRITABLE,
    OUTBOX_NOT_PRIVATE,
    MAIL_VENDOR_MISSING,
    MAIL_VENDOR_UNKNOWN,
    MAIL_STREAM_SIGN_UP_REFUSED,
    MAIL_STREAM_INVITATION_REFUSED,
    MAIL_STREAM_PASSWORD_RESET_REFUSED,
]);

export function safeErrorMessage(
    error: unknown,
    allowlist: ReadonlySet<string>,
    fallback: string,
): string {
    if (!(error instanceof Error)) return fallback;
    if (allowlist.has(error.message)) {
        return error.message;
    }
    if (error.message.startsWith(
        'missing required env ',
    )) {
        return error.message;
    }
    if (error.message.startsWith(
        'FA_PORT ',
    )) {
        return error.message;
    }
    return fallback;
}

// The privilege refusal names rights and columns, never a
// URL or a secret, so boot passes it whole.
export function bootErrorMessage(
    error: unknown,
): string {
    if (error instanceof Error
        && error.message.startsWith(SERVING_LOGIN_HOLDS)) {
        return error.message;
    }
    return safeErrorMessage(
        error,
        SAFE_BOOT_MESSAGES,
        'boot failed',
    );
}
