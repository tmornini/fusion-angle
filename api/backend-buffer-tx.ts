import {
    serializeRecord,
} from './storage-serialize.ts';
import {
    UniqueConstraintError,
    uniqueColumns,
    VISIBLE_PAIR_COLUMNS,
    type CollectionHeadRead,
    type Tx,
    type TxMode,
    type VisiblePair,
} from './db.ts';
import type { MessagePairEntity } from '../shared/types.ts';
import { BODY_INDEXED_PATH } from './schema-postgres.ts';
import {
    noOrganizationDocument,
    ORGANIZATIONS_PATH,
} from './organization-hold.ts';
import {
    compareIdentifiers,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import { Octets } from '../shared/http-message/octets.ts';
import { latestByKey } from '../shared/ledger-reduction.ts';
import {
    PII_DOCUMENT_NAME,
    PROFILE_DOCUMENT_NAME,
} from './message-pair.ts';

function compareResponseAtThenId(
    left: { id: string },
    right: { id: string },
    atL: string,
    atR: string,
): number {
    if (atL < atR) return -1;
    if (atL > atR) return 1;
    return compareIdentifiers(left.id, right.id);
}

function byResponseAtThenId(
    left: { id: string },
    right: { id: string },
): number {
    const l = left as Record<string, unknown>;
    const r = right as Record<string, unknown>;
    return compareResponseAtThenId(
        left, right,
        String(l['response_at'] ?? ''),
        String(r['response_at'] ?? ''),
    );
}

const PUT_METHOD = 'PUT';
const DELETE_METHOD = 'DELETE';

function isDocumentMethod(method: unknown): boolean {
    return method === PUT_METHOD || method === DELETE_METHOD;
}

// The (at, id) key latestByKey reduces over, beside the row
// it came from. response_at is NOT NULL past the seam.
function keyedByResponseAt(row: { id: string }): {
    readonly at: string;
    readonly id: string;
    readonly row: Record<string, unknown> & { id: string };
} {
    const rec = row as Record<string, unknown> & { id: string };
    return { at: String(rec['response_at']), id: row.id, row: rec };
}

// The latest PUT or DELETE among `rows` by (response_at, id).
function headOf(
    rows: readonly { id: string }[],
): (Record<string, unknown> & { id: string }) | null {
    const head = latestByKey(
        rows.map(keyedByResponseAt), () => 'head',
    ).get('head');
    return head === undefined ? null : head.row;
}

// The erasure row policy, as the fa_api_select policy draws
// it, in three cases: a pii pair under /identities/ (ledger
// fence, spec decision 4), a profile pair under
// /invitations/ (membership profile, spec decision 7), or a
// pii pair under /invitations/ (member PII) is hidden when a
// DELETE with its path and name has a later response_at.
// Stamps strictly increase within a succession, so the
// latest DELETE and every PUT after it stay visible, and a
// hidden pair is never a head. Every other name at those
// paths, a membership's transitions among them, stays.
const IDENTITIES_PREFIX = '/identities/';
const INVITATIONS_PREFIX = '/invitations/';

function isErased(
    row: { id: string },
    rows: readonly { id: string }[],
): boolean {
    const rec = row as Record<string, unknown>;
    const name = rec['name'];
    const path = String(rec['path']);
    const erasable = (name === PII_DOCUMENT_NAME
            && path.startsWith(IDENTITIES_PREFIX))
        || (name === PROFILE_DOCUMENT_NAME
            && path.startsWith(INVITATIONS_PREFIX))
        || (name === PII_DOCUMENT_NAME
            && path.startsWith(INVITATIONS_PREFIX));
    if (!erasable) return false;
    const at = String(rec['response_at']);
    return rows.some((other) => {
        const deletion = other as Record<string, unknown>;
        return deletion['path'] === path
            && deletion['name'] === name
            && deletion['method'] === DELETE_METHOD
            && String(deletion['response_at']) > at;
    });
}

// The credentials paths, as fa_credential_secrets matches
// them with LIKE '/identities/%/credentials/'.
const CREDENTIALS_PATH = /^\/identities\/.*\/credentials\/$/;

// The pair as the api role reads it: a new object holding
// the twelve visible columns and no more (spec decision 2).
export function visiblePairOf(
    row: Record<string, unknown>,
): VisiblePair {
    const visible: Record<string, unknown> = {};
    for (const column of VISIBLE_PAIR_COLUMNS) {
        visible[column] = row[column];
    }
    return visible as VisiblePair;
}

const JSON_CONTENT_TYPE =
    '\r\ncontent-type: application/json\r\n';

// A match is every contains field held as that string.
// No content-type, or a body that is not JSON, is no
// match. Only a SyntaxError is that miss: any other
// throw is a store bug and still surfaces. The header
// test is the index function's, including its case.
function bodyContains(
    row: { id: string },
    contains: Readonly<Record<string, string>>,
): boolean {
    const response = (
        row as Record<string, unknown>
    )['response'];
    if (typeof response !== 'string') {
        throw new Error('response is not a wire');
    }
    const splitAt = response.indexOf('\r\n\r\n');
    if (splitAt < 0) return false;
    const header = response.slice(0, splitAt);
    const wrapped = '\r\n' + header + '\r\n';
    if (!wrapped.includes(JSON_CONTENT_TYPE)) return false;
    const bytes = Octets.fromLatin1(
        response.slice(splitAt + 4),
    ).asBytes();
    const text = new TextDecoder('utf-8', { fatal: true })
        .decode(bytes);
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        if (error instanceof SyntaxError) return false;
        throw error;
    }
    if (
        parsed === null
        || typeof parsed !== 'object'
        || Array.isArray(parsed)
    ) {
        return false;
    }
    const record = parsed as Record<string, unknown>;
    for (const [key, value] of Object.entries(contains)) {
        if (record[key] !== value) return false;
    }
    return true;
}

// The organization's genesis row, as the Postgres hold
// selects it: path, name, the nil predecessor, PUT.
export function hasOrganizationGenesis(
    buffer: readonly { id: string }[],
    organizationId: string,
): boolean {
    return buffer.some((row) => {
        const rec = row as Record<string, unknown>;
        return rec['path'] === ORGANIZATIONS_PATH
            && rec['name'] === organizationId
            && rec['method'] === PUT_METHOD
            && rec['supersedes'] === NIL_IDENTIFIER;
    });
}

function documentRows(
    buffer: readonly { id: string }[],
    path: string,
    name: string,
): { id: string }[] {
    return buffer.filter((row) => {
        const rec = row as Record<string, unknown>;
        return rec['path'] === path
            && rec['name'] === name
            && isDocumentMethod(rec['method'])
            && !isErased(row, buffer);
    });
}

// The live PUT heads among a collection's PUT and DELETE
// rows, one per name, as visible pairs in (response_at, id)
// order.
function liveHeadsOf(
    documents: readonly { id: string }[],
): VisiblePair[] {
    const heads = latestByKey(
        documents.map(keyedByResponseAt),
        (keyed) => String(keyed.row['name']),
    );
    const live: { id: string }[] = [];
    for (const head of heads.values()) {
        if (head.row['method'] === PUT_METHOD) {
            live.push(head.row);
        }
    }
    return live
        .sort(byResponseAtThenId)
        .map(visiblePairOf);
}

function collectionHeadPairs(
    buffer: readonly { id: string }[],
    path: string,
): VisiblePair[] {
    return liveHeadsOf(buffer.filter((row) => {
        const rec = row as Record<string, unknown>;
        return rec['path'] === path
            && isDocumentMethod(rec['method'])
            && !isErased(row, buffer);
    }));
}

function collectionHeadPairsContaining(
    buffer: readonly { id: string }[],
    path: string,
    contains: Readonly<Record<string, string>>,
): VisiblePair[] {
    if (path !== BODY_INDEXED_PATH) {
        throw new Error('no body index at ' + path);
    }
    const names = new Set<string>();
    for (const row of buffer) {
        const rec = row as Record<string, unknown>;
        if (rec['path'] !== path) continue;
        if (isErased(row, buffer)) continue;
        if (!bodyContains(row, contains)) continue;
        names.add(String(rec['name']));
    }
    return liveHeadsOf(buffer.filter((row) => {
        const rec = row as Record<string, unknown>;
        return rec['path'] === path
            && names.has(String(rec['name']))
            && isDocumentMethod(rec['method'])
            && !isErased(row, buffer);
    }));
}

// Builds a row-granular Tx handle over a pre-loaded copy
// of the table. The buffer IS the unit of atomicity: every
// op mutates only the buffer, so a backend commits by
// adopting it and rolls back by discarding it. The memory
// backend fills and drains this buffer; Postgres does not
// use it. The NOT-NULL gate runs at `append` time, so a
// bad row throws inside `fn` and the whole transaction
// rolls back. An existing id is left as it is and reported
// `false` — the buffer is append-only like the table.
//
// Reads hand out visible pairs — new objects holding the
// twelve columns the api role reads, never the buffered or
// committed row objects. Postgres materializes a fresh row
// of those columns per read, and the test backend must not
// be weaker: a fenced read fails here first, and a caller
// mutating a fetched row can never rewrite committed state.
// Every read also leaves out the pii pairs the row policy
// hides; `ledgerBuffer` alone hands out the whole buffer,
// for the statement and the owner's reader.
export function bufferTx(
    buffer: { id: string }[],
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
        async getById(
            id: string,
        ): Promise<VisiblePair | null> {
            const row = buffer.find(
                r => r.id === id,
            );
            return row === undefined || isErased(row, buffer)
                ? null
                : visiblePairOf(row);
        },
        async getAll(): Promise<VisiblePair[]> {
            return buffer
                .filter((row) => !isErased(row, buffer))
                .map(visiblePairOf);
        },
        async getCollectionPairs(
            path: string,
        ): Promise<VisiblePair[]> {
            return buffer
                .filter(row => (
                    row as Record<string, unknown>
                )['path'] === path
                    && !isErased(row, buffer))
                .sort(byResponseAtThenId)
                .map(visiblePairOf);
        },
        async getDocumentHistory(
            path: string,
            name: string,
        ): Promise<VisiblePair[]> {
            return buffer
                .filter((row) => {
                    const rec = row as
                        Record<string, unknown>;
                    return rec['path']
                        === path
                        && rec['name'] === name
                        && !isErased(row, buffer);
                })
                .sort(byResponseAtThenId)
                .map(visiblePairOf);
        },
        async getHead(
            path: string,
            name: string,
        ): Promise<{
            readonly id: string;
            readonly method: string;
        } | null> {
            const head = headOf(documentRows(buffer, path, name));
            return head === null
                ? null
                : { id: head.id, method: String(head['method']) };
        },
        async getHeadPair(
            path: string,
            name: string,
        ): Promise<VisiblePair | null> {
            const head = headOf(documentRows(buffer, path, name));
            return head === null
                ? null
                : visiblePairOf(head);
        },
        async getCollectionHeadPairs(
            path: string,
        ): Promise<VisiblePair[]> {
            return collectionHeadPairs(buffer, path);
        },
        async getCollectionHeadPairsContaining(
            path: string,
            contains: Readonly<Record<string, string>>,
        ): Promise<VisiblePair[]> {
            return collectionHeadPairsContaining(
                buffer, path, contains,
            );
        },
        async getCollectionHeadPairsBatch(
            reads: readonly CollectionHeadRead[],
        ): Promise<VisiblePair[][]> {
            return reads.map((read) => (
                'contains' in read
                    ? collectionHeadPairsContaining(
                        buffer, read.path, read.contains,
                    )
                    : collectionHeadPairs(buffer, read.path)
            ));
        },
        async getCredentialSecrets(
            path: string,
            name: string,
        ): Promise<Uint8Array | null> {
            if (!CREDENTIALS_PATH.test(path)) return null;
            const head = headOf(documentRows(buffer, path, name));
            return head === null || head['method'] !== PUT_METHOD
                ? null
                : Octets.fromLatin1(
                    String(head['response_secrets']),
                ).asBytes();
        },
        async append(
            row: MessagePairEntity,
        ): Promise<boolean> {
            assertWritable();
            if (buffer.some((existing) => existing.id === row.id)) {
                return false;
            }
            const record =
                row as unknown as Record<string, unknown>;
            // Scan BEFORE serializeRecord/splice: absence
            // is unindexed, so a row lacking the column
            // never collides (genesis rows coexist).
            for (
                const column of uniqueColumns(
                    'fa_message_pairs',
                )
            ) {
                const value = record[column];
                if (value === undefined) continue;
                const collision = buffer.find(
                    (existing) =>
                        existing.id !== row.id
                        && (
                            existing as Record<
                                string, unknown
                            >
                        )[column] === value,
                );
                if (collision !== undefined) {
                    throw new UniqueConstraintError(
                        'fa_message_pairs', column,
                    );
                }
            }
            const written = {
                ...serializeRecord(
                    record,
                    'fa_message_pairs',
                ),
                id: row.id,
            } as { id: string };
            buffer.push(written);
            return true;
        },
        // Memory transactions are already serial, so the hold
        // is the existence check alone — the twin of the
        // Postgres row share.
        async holdOrganization(
            organizationId: string,
        ): Promise<void> {
            assertWritable();
            if (!hasOrganizationGenesis(buffer, organizationId)) {
                throw noOrganizationDocument(organizationId);
            }
        },
        // Serial transactions already decide one after the
        // other, so this hold has nothing to take: the twin of
        // the Postgres root lock is the writable check alone.
        async holdIdentityCreation(): Promise<void> {
            assertWritable();
        },
        ledgerBuffer(): { id: string }[] {
            return buffer;
        },
    };
}

