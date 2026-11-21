// Sync twins of the Postgres ledger functions.
// The worker registers them. pairRootHex is
// async, so the worker hashes this plaintext.

import { laterStamp } from '../shared/pair-root.ts';

const CR = 13;
const LF = 10;
const NUL = '\u0000';
const NUL_HEX = '0000';

const JSON_CONTENT_TYPE = new TextEncoder().encode(
    '\r\ncontent-type: application/json\r\n',
);

const REQUEST_ID = new RegExp(
    '\\r\\nrequest-id: ([^\\r]*)',
);

// id, operationId, and supersedes are canonical
// uuid text, the text pairRootHex hashes.
export type PairRootPlaintextFields = {
    id: string,
    operationId: string,
    path: string,
    name: string,
    supersedes: string,
    requesterIdentityId: string,
    method: string,
    responseAt: string,
    requestHashHex: string,
    requestSecretsHashHex: string,
    responseHashHex: string,
    responseSecretsHashHex: string,
};

function netstring(text: string): string {
    const length = new TextEncoder().encode(text).length;
    return String(length) + ':' + text + ',';
}

export function pairRootPlaintext(
    fields: PairRootPlaintextFields,
): string {
    const parts = [
        fields.id,
        fields.operationId,
        fields.path,
        fields.name,
        fields.supersedes,
        fields.requesterIdentityId,
        fields.method,
        fields.responseAt,
        fields.requestHashHex,
        fields.requestSecretsHashHex,
        fields.responseHashHex,
        fields.responseSecretsHashHex,
    ];
    let joined = '';
    for (const text of parts) {
        joined += netstring(text);
    }
    return joined;
}

const STATUS_OK = new TextEncoder().encode('200');

export function overlayPutStatus(
    prefix: Uint8Array,
): Uint8Array {
    const copy = new Uint8Array(prefix);
    copy.set(STATUS_OK, 9);
    return copy;
}

function crlfCrlfAt(message: Uint8Array): number {
    for (let at = 0; at + 3 < message.length; at++) {
        if (
            message[at] === CR
            && message[at + 1] === LF
            && message[at + 2] === CR
            && message[at + 3] === LF
        ) {
            return at;
        }
    }
    return -1;
}

export function messageBodyBytes(
    message: Uint8Array,
): Uint8Array {
    const at = crlfCrlfAt(message);
    if (at < 0) {
        return new Uint8Array(0);
    }
    return new Uint8Array(message.subarray(at + 4));
}

function hasBytes(
    haystack: Uint8Array,
    needle: Uint8Array,
): boolean {
    const last = haystack.length - needle.length;
    for (let at = 0; at <= last; at++) {
        let found = true;
        for (let i = 0; i < needle.length; i++) {
            if (haystack[at + i] !== needle[i]) {
                found = false;
                break;
            }
        }
        if (found) {
            return true;
        }
    }
    return false;
}

function hasJsonContentType(
    header: Uint8Array,
): boolean {
    const wrapped = new Uint8Array(header.length + 4);
    wrapped[0] = CR;
    wrapped[1] = LF;
    wrapped.set(header, 2);
    wrapped[header.length + 2] = CR;
    wrapped[header.length + 3] = LF;
    return hasBytes(wrapped, JSON_CONTENT_TYPE);
}

// JSON.parse drops a duplicate key, so a tree walk
// never sees a NUL in the losing value. jsonb
// rejects \u0000 while lexing the original text.
// An escaped backslash does not start an escape.
function jsonTextHasNul(text: string): boolean {
    let quoted = false;
    for (let at = 0; at < text.length; at++) {
        const char = text[at];
        if (!quoted) {
            if (char === '"') {
                quoted = true;
            }
            continue;
        }
        if (char === '\\') {
            const escaped = text[at + 1];
            if (
                escaped === 'u'
                && text.slice(at + 2, at + 6) === NUL_HEX
            ) {
                return true;
            }
            if (escaped !== undefined) {
                at += 1;
            }
            continue;
        }
        if (char === '"') {
            quoted = false;
            continue;
        }
        if (char === NUL) {
            return true;
        }
    }
    return false;
}

function utf8(bytes: Uint8Array): string {
    return new TextDecoder('utf-8', { fatal: true })
        .decode(bytes);
}

export function messageBodyJson(
    response: Uint8Array,
): string | null {
    const at = crlfCrlfAt(response);
    if (at < 0) {
        return null;
    }
    if (!hasJsonContentType(
        response.subarray(0, at),
    )) {
        return null;
    }
    let text: string;
    try {
        text = utf8(response.subarray(at + 4));
    } catch (error) {
        if (error instanceof TypeError) {
            return null;
        }
        throw error;
    }
    if (jsonTextHasNul(text)) {
        return null;
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        if (error instanceof SyntaxError) {
            return null;
        }
        throw error;
    }
    if (
        parsed === null
        || typeof parsed !== 'object'
        || Array.isArray(parsed)
    ) {
        return null;
    }
    try {
        return JSON.stringify(parsed);
    } catch (error) {
        if (error instanceof TypeError) {
            return null;
        }
        throw error;
    }
}

export function requestIdOf(
    response: Uint8Array,
): string | null {
    const at = crlfCrlfAt(response);
    const header = at < 0
        ? response
        : response.subarray(0, at);
    let text: string;
    try {
        text = utf8(header);
    } catch (error) {
        if (error instanceof TypeError) {
            return null;
        }
        throw error;
    }
    const match = REQUEST_ID.exec('\r\n' + text);
    if (match === null) {
        return null;
    }
    const value = match[1];
    return value === undefined ? null : value;
}

// The statement's mint, or one microsecond past the
// head. The mint is $2, read in the request isolate
// by nowUtc, as the memory backend read it: a worker
// clock is not the product clock a pin replaces.
export function stampText(
    now: string,
    head: string | null,
): string {
    return laterStamp(now, head);
}

export const SQLITE_LEADING_PARAMETERS = 2;
export const SQLITE_PARAMETERS_PER_ROW = 15;

const NIL_BLOB =
    "x'00000000000000000000000000000000'";
const NEVER_BLOB =
    "x'ffffffffffffffffffffffffffffffff'";

// SQLite WITH accepts only SELECT, so the land
// write is fa_insert_message_pair in the final
// WHERE. Head reads are materialized first: a
// row this statement inserts is not a head.
// node:sqlite binds $n by name, so $1 is the
// first token: $1 the attempt, $2 the mint. The IMF date is text and ||
// yields text; CAST the response to BLOB for
// the STRICT column.

function sqliteTuples(rowCount: number): string {
    const rows: string[] = [];
    for (let row = 0; row < rowCount; row++) {
        const binds: string[] = [];
        for (
            let field = 0;
            field < SQLITE_PARAMETERS_PER_ROW;
            field++
        ) {
            const n = SQLITE_LEADING_PARAMETERS + 1
                + row * SQLITE_PARAMETERS_PER_ROW
                + field;
            binds.push('$' + String(n));
        }
        rows.push(
            '        (' + String(row + 1) + ',\n'
            + '            '
            + binds.slice(0, 4).join(', ')
            + ',\n'
            + '            '
            + binds.slice(4, 8).join(', ')
            + ',\n'
            + '            '
            + binds.slice(8, 12).join(', ')
            + ',\n'
            + '            '
            + binds.slice(12).join(', ')
            + ')',
        );
    }
    return rows.join(',\n');
}

export function sqliteStatementText(
    rowCount: number,
): string {
    if (rowCount < 1) {
        throw new Error(
            'ledger statement requires a row',
        );
    }
    return [
        'WITH attempt AS (',
        '    SELECT $1 AS class',
        '),',
        'input(',
        '    ord, id, operation_id, path, name,',
        '    requester_identity_id, method,',
        '    request, request_salt, request_secrets,',
        '    response_prefix, response_suffix,',
        '    response_salt, response_secrets,',
        '    if_match, notify',
        ') AS (',
        '    VALUES',
        sqliteTuples(rowCount),
        '),',
        'headed AS MATERIALIZED (',
        '    SELECT i.*,',
        '        h.id AS head_id,',
        '        h.response_at AS head_response_at,',
        '        h.response AS head_response,',
        '        h.method AS head_method,',
        '        h.requester_identity_id',
        '            AS head_requester_identity_id',
        '    FROM input i',
        '    LEFT JOIN fa_message_pairs h',
        '        ON h.id = (',
        '            SELECT p.id',
        '            FROM fa_message_pairs p',
        '            WHERE p.path = i.path',
        '              AND p.name = i.name',
        "              AND p.method IN ('PUT', 'DELETE')",
        '            ORDER BY p.response_at DESC,',
        '                p.id DESC',
        '            LIMIT 1',
        '        )',
        '),',
        'stamped AS MATERIALIZED (',
        '    SELECT h.*,',
        '        CASE',
        '            WHEN h.head_id IS NULL',
        '                AND (',
        '                    SELECT class FROM attempt',
        "                ) = 'blind'",
        '            THEN fa_later_stamp($2, NULL)',
        '            ELSE fa_later_stamp(',
        '                $2, h.head_response_at',
        '            )',
        '        END AS stamp',
        '    FROM headed h',
        '),',
        'spliced AS (',
        '    SELECT s.*,',
        '        CAST(',
        '            CASE',
        "                WHEN s.method <> 'PUT'",
        '                    OR s.head_id IS NULL',
        "                    OR s.head_method = 'DELETE'",
        '                THEN s.response_prefix',
        '                ELSE fa_overlay_put_status(',
        '                    s.response_prefix',
        '                )',
        '            END',
        '            || fa_imf_fixdate(s.stamp)',
        '            || s.response_suffix',
        '            AS BLOB',
        '        ) AS response,',
        '        COALESCE(s.head_id, ' + NIL_BLOB + ')',
        '            AS supersedes',
        '    FROM stamped s',
        '),',
        'hashed AS (',
        '    SELECT sp.*,',
        '        fa_leaf_hash(',
        '            sp.request_salt, sp.request',
        '        ) AS request_hash,',
        '        fa_secrets_hash(sp.request_secrets)',
        '            AS request_secrets_hash,',
        '        fa_leaf_hash(',
        '            sp.response_salt, sp.response',
        '        ) AS response_hash,',
        '        fa_secrets_hash(sp.response_secrets)',
        '            AS response_secrets_hash',
        '    FROM spliced sp',
        '),',
        'rooted AS (',
        '    SELECT hs.*,',
        '        fa_pair_root(',
        '            hs.id, hs.operation_id,',
        '            hs.path, hs.name, hs.supersedes,',
        '            hs.requester_identity_id,',
        '            hs.method, hs.stamp,',
        '            hs.request_hash,',
        '            hs.request_secrets_hash,',
        '            hs.response_hash,',
        '            hs.response_secrets_hash',
        '        ) AS pair_hash',
        '    FROM hashed hs',
        '),',
        'classed AS (',
        '    SELECT r.*,',
        '        CASE',
        '            WHEN r.if_match = ' + NEVER_BLOB,
        '                AND r.head_id IS NOT NULL',
        "            THEN 'stale'",
        '            WHEN r.if_match = ' + NEVER_BLOB,
        "            THEN 'land'",
        '            WHEN r.if_match = ' + NIL_BLOB,
        "                AND r.head_method = 'PUT'",
        "            THEN 'stale'",
        '            WHEN r.if_match = ' + NIL_BLOB,
        "            THEN 'land'",
        '            WHEN r.if_match IS NOT NULL',
        '                AND (',
        '                    r.head_id IS NULL',
        '                    OR r.head_id',
        '                        IS NOT r.if_match',
        '                )',
        "            THEN 'stale'",
        '            WHEN r.head_id IS NOT NULL',
        "                AND r.method IN ('PUT', 'DELETE')",
        '                AND fa_message_body_bytes(',
        '                    r.head_response',
        '                ) = fa_message_body_bytes(',
        '                    r.response',
        '                )',
        "            THEN 'matched'",
        "            ELSE 'land'",
        '        END AS raw_outcome,',
        '        r.if_match IS NOT NULL',
        '            AS document_row',
        '    FROM rooted r',
        '),',
        'reported AS (',
        '    SELECT c.*,',
        '        CASE',
        '            WHEN max(CASE',
        "                WHEN c.raw_outcome = 'stale'",
        '                THEN 1 ELSE 0 END) OVER ()',
        "            THEN 'stale'",
        '            WHEN max(CASE',
        "                WHEN c.raw_outcome = 'matched'",
        '                THEN 1 ELSE 0 END) OVER ()',
        '                AND NOT max(CASE',
        "                    WHEN c.raw_outcome = 'land'",
        '                        AND c.document_row',
        '                    THEN 1 ELSE 0 END)',
        '                    OVER ()',
        "            THEN 'matched'",
        "            ELSE 'land'",
        '        END AS outcome',
        '    FROM classed c',
        ')',
        'SELECT',
        '    rep.id,',
        '    rep.path,',
        '    rep.name,',
        '    rep.method,',
        '    rep.outcome,',
        '    rep.raw_outcome,',
        '    rep.stamp,',
        '    rep.response,',
        '    rep.head_id,',
        '    rep.head_response,',
        '    rep.head_method,',
        '    rep.supersedes,',
        '    rep.request_hash,',
        '    rep.request_secrets_hash,',
        '    rep.response_hash,',
        '    rep.response_secrets_hash,',
        '    rep.pair_hash,',
        '    rep.requester_identity_id,',
        '    rep.head_response_at,',
        '    rep.head_requester_identity_id,',
        '    rep.ord',
        'FROM reported rep',
        'WHERE fa_insert_message_pair(',
        '    rep.outcome,',
        '    rep.raw_outcome,',
        '    rep.id,',
        '    rep.operation_id,',
        '    rep.path,',
        '    rep.name,',
        '    rep.supersedes,',
        '    rep.requester_identity_id,',
        '    rep.method,',
        '    rep.stamp,',
        '    rep.request,',
        '    rep.request_salt,',
        '    rep.request_hash,',
        '    rep.request_secrets,',
        '    rep.request_secrets_hash,',
        '    rep.response,',
        '    rep.response_salt,',
        '    rep.response_hash,',
        '    rep.response_secrets,',
        '    rep.response_secrets_hash,',
        '    rep.pair_hash',
        ') >= 0',
        'ORDER BY rep.ord',
    ].join('\n');
}
