// Sync twins of the Postgres ledger functions.
// The worker registers them. pairRootHex is
// async, so the worker hashes this plaintext.

import {
    laterStamp,
    stampOfMicros,
} from '../shared/pair-root.ts';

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

// Milliseconds padded to six digits. nowUtc's
// process-local counter is not this clock.
export function stampText(
    head: string | null,
): string {
    const now = stampOfMicros(
        BigInt(Date.now()) * 1000n,
    );
    return laterStamp(now, head);
}
