import type { DbAdapter, VisiblePair } from './db.ts';
import {
    EntityNotFoundError,
} from './db.ts';
import type {
    Id,
    IdentityPiiEntity,
    IdentityCredentialEntity,
    IdentityCredentialKind,
    IdentityCredentialStatus,
    IdentityProviderEntity,
    IdentityTokenRevocationEntity,
    ClientRegistrationEntity,
    IdentityKind,
} from '../shared/types.ts';
import {
    pickString,
    validateIdentityPiiEntity,
    validateClientRegistrationEntity,
    validateIdentityProviderEntity,
    validateIdentityTokenRevocationEntity,
} from './validators.ts';
import {
    canonicalPath,
    PII_DOCUMENT_NAME,
} from './message-pair.ts';
import { withoutId } from './document-family.ts';
import {
    bodyOf,
    deriveDocumentsAt,
    documentMessagePairsAt,
    byIdAscending,
    type DerivedDocument,
} from './derive-documents.ts';
import { compareIdentifiers } from '../shared/identifier.ts';
import { latestByKey } from '../shared/ledger-reduction.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';

// The identity spine's reduction over the message ledger. The
// facets: identity_pii, identity_credentials,
// identity_providers, identity_token_revocations, and
// client_registration — each a document or a collection of
// documents under the identity's own path — plus the identity
// document's own kind.
//
// Every read below is an exact read: a collection read on one
// path, or a document read on one (path, name). Nothing here
// scans the ledger and nothing matches a path by pattern.
//
// deriveIdentityPiiRows and deriveIdentityPii each read
// inside one readonly transaction. Rows needs it: the
// identities collection and then one document per id
// agree only as one snapshot. The single-slot read
// cannot tear. deriveIdentityPiiOf reads one history
// per given id inside one readonly transaction and
// validates after that transaction returns.
//
// Role-grants RETIRED: membership `type` bakes claim roles at
// mint; Gate-16 response-body deviation deleted with the family.
//
// Reads below use db.messagePairs (+
// pickString over their decoded bodies) ONLY, mirroring
// api/derive-invitations.ts. Production
// reads this module today: the identity facet routes
// (api/routes.ts), api/authentication.ts, and the
// organization invitation reads.

// ---- identity_pii — the identities collection lists the ids, --
// ---- then one document read each; 'pii' does not pluralize as -
// ---- a count noun, so the one accommodation to the bare- -------
// ---- plural/bare-singular naming rule is -----------------------
// ---- deriveIdentityPiiRows/deriveIdentityPii, never ------------
// ---- deriveIdentityPiis/deriveIdentityPiiRow ---------------------

const IDENTITIES_PREFIX = canonicalPath(
    undefined, '/identities/',
);

export function identityPrefixFor(identityId: Id): string {
    return canonicalPath(
        undefined, '/identities/' + identityId + '/',
    );
}

// G5: GET derive is the stored PUT. id-first via
// validateIdentityPiiEntity (withoutId first). A leaked
// operation-pair body throws rather than mis-deriving.
export function piiEntityOf(
    identityId: Id,
    document: DerivedDocument,
): IdentityPiiEntity {
    return {
        id: identityId,
        ...validateIdentityPiiEntity(withoutId(document.body)),
    };
}

// Every LIVE PII slot, id-lex: the identities collection
// lists the ids (ONE collection read), then ONE document
// read per identity — O(identities), never O(ledger). A
// DELETE-head slot (an erasure tombstone) is absent
// (deriveDocumentsAt's own head-absence rule). An identity
// with no identities/:id document has no slot to read: PII
// rides its identity. One readonly transaction so the list
// and its reads see one snapshot.
export async function deriveIdentityPiiRows(
    db: DbAdapter,
): Promise<IdentityPiiEntity[]> {
    return db.readTransaction(async (view) => {
            const identities = deriveDocumentsAt(
                await view.messagePairs.getCollectionPairs(
                    IDENTITIES_PREFIX,
                ),
                IDENTITIES_PREFIX,
            );
            const rows: IdentityPiiEntity[] = [];
            for (const identityId of identities.keys()) {
                const prefix = identityPrefixFor(identityId);
                const document = deriveDocumentsAt(
                    await view.messagePairs.getDocumentHistory(
                        prefix, PII_DOCUMENT_NAME,
                    ),
                    prefix,
                ).get(PII_DOCUMENT_NAME);
                if (document === undefined) continue;
                rows.push(piiEntityOf(identityId, document));
            }
            return rows.sort(byIdAscending);
        },
    );
}

// The people whose identity PII was never written, which an
// invitation made and nobody has claimed, id-lex: the
// identities collection lists the ids (ONE collection read),
// then ONE head read of each person's PII slot. A slot that
// holds no pair joins; a tombstone is written, so an erased
// person does not. One readonly transaction so the list and
// its reads see one snapshot.
export async function deriveUnwrittenPersonIds(
    db: DbAdapter,
): Promise<Id[]> {
    return db.readTransaction(async (view) => {
        const identities = deriveDocumentsAt(
            await view.messagePairs.getCollectionPairs(
                IDENTITIES_PREFIX,
            ),
            IDENTITIES_PREFIX,
        );
        const unwritten: Id[] = [];
        for (const [identityId, document] of identities) {
            if (pickString(document.body, 'kind') !== 'person') {
                continue;
            }
            const head = await view.messagePairs.getHeadPair(
                identityPrefixFor(identityId), PII_DOCUMENT_NAME,
            );
            if (head === null) unwritten.push(identityId);
        }
        return unwritten.sort(compareIdentifiers);
    });
}

// The single-slot read: ONE document read of (the identity's
// prefix, 'pii'). Throws EntityNotFoundError('identity_pii',
// id) on absence OR a DELETE-head slot (an erasure
// tombstone) — the 404-byte anchor
// tests/drift-identities.test.ts pins.
export async function deriveIdentityPii(
    db: DbAdapter,
    id: Id,
): Promise<IdentityPiiEntity> {
    const prefix = identityPrefixFor(id);
    return db.readTransaction(async (view) => {
            const history = await view.messagePairs.getDocumentHistory(
                prefix, PII_DOCUMENT_NAME,
            );
            const document = deriveDocumentsAt(
                history, prefix,
            ).get(PII_DOCUMENT_NAME);
            if (document === undefined) {
                throw new EntityNotFoundError(
                    'identity_pii', id,
                );
            }
            return piiEntityOf(id, document);
        },
    );
}

// Row reads only: no derive and no validator. A caller
// inside a transaction passes that view.
async function identityPiiHistories(
    db: DbAdapter,
    identityIds: ReadonlySet<Id>,
): Promise<[Id, VisiblePair[]][]> {
    const read: [Id, VisiblePair[]][] = [];
    for (const identityId of identityIds) {
        const prefix = identityPrefixFor(identityId);
        read.push([
            identityId,
            await db.messagePairs.getDocumentHistory(
                prefix, PII_DOCUMENT_NAME,
            ),
        ]);
    }
    return read;
}

// A DELETE-head slot (erasure) or an identity with no
// slot is absent.
function identityPiiFromHistories(
    histories: readonly (readonly [
        Id,
        readonly VisiblePair[],
    ])[],
): ReadonlyMap<Id, IdentityPiiEntity> {
    const pii = new Map<Id, IdentityPiiEntity>();
    for (const [identityId, history] of histories) {
        const document = deriveDocumentsAt(
            history, identityPrefixFor(identityId),
        ).get(PII_DOCUMENT_NAME);
        if (document === undefined) continue;
        pii.set(
            identityId, piiEntityOf(identityId, document),
        );
    }
    return pii;
}

// Live PII for the given ids. One history per identity
// is read inside one readonly transaction. A DELETE-head
// slot (erasure) or an identity with no slot is absent.
// Derive and validate run after that transaction
// returns.
export async function deriveIdentityPiiOf(
    db: DbAdapter,
    identityIds: ReadonlySet<Id>,
): Promise<ReadonlyMap<Id, IdentityPiiEntity>> {
    return identityPiiFromHistories(
        await db.readTransaction((view) =>
            identityPiiHistories(view, identityIds),
        ),
    );
}

// ---- identity_credentials — a per-identity nested collection, --
// ---- the deriveBaselineScores/deriveActualScores precedent -----
// ---- (api/derive-project-scores.ts) ------------------------------

export function credentialsPrefixFor(identityId: Id): string {
    return canonicalPath(
        undefined,
        '/identities/' + identityId + '/credentials/',
    );
}

// FULL rows from the stored response (the wire). The state
// holds no secret; the verifier rides the pair's secrets
// line (spec decision 6).
function credentialEntityOf(
    name: string,
    body: Record<string, unknown>,
): IdentityCredentialEntity {
    return {
        id: name,
        identity_id: pickString(body, 'identity_id'),
        kind: pickString(body, 'kind') as IdentityCredentialKind,
        status:
            pickString(body, 'status') as IdentityCredentialStatus,
        at: pickString(body, 'at'),
    };
}

async function fetchCredentialDocuments(
    db: DbAdapter,
    identityId: Id,
): Promise<Map<string, DerivedDocument>> {
    const prefix = credentialsPrefixFor(identityId);
    const messagePairs = await db.messagePairs.getCollectionPairs(prefix,
    );
    return deriveDocumentsAt(messagePairs, prefix);
}

// id-lex ordered. Pairs at the exact credentials prefix;
// latest-per-name (deriveDocumentsAt) — a re-PUT of the same cid
// overwrites, matching the row plane's own put() semantics.
export async function deriveCredentialsFor(
    db: DbAdapter,
    identityId: Id,
): Promise<IdentityCredentialEntity[]> {
    const documents =
        await fetchCredentialDocuments(db, identityId);
    const rows: IdentityCredentialEntity[] = [];
    for (const document of documents.values()) {
        rows.push(credentialEntityOf(document.name, document.body));
    }
    return rows.sort(byIdAscending);
}

// One credential document's head: its state, its pair id,
// and the stamp the server gave it (response_at).
export interface CredentialHead {
    readonly entity: IdentityCredentialEntity;
    readonly pairId: Id;
    readonly landedAt: string;
}

// The head of each credential document at the identity's
// prefix, by the ledger's own (response_at, pair id) order.
// The body's `at` is the writer's word and ranks nothing.
// No route deletes a credential, so a DELETE head is the
// store's fault, never the reader's: it throws an Error
// naming the path, the name, and the pair id, which fails
// the request as a 500. Skipping it would make an older
// set current.
export async function deriveCredentialHeadsFor(
    db: DbAdapter,
    identityId: Id,
): Promise<readonly CredentialHead[]> {
    const prefix = credentialsPrefixFor(identityId);
    const documentMessagePairs = documentMessagePairsAt(
        await db.messagePairs.getCollectionPairs(prefix), prefix,
    );
    const heads = latestByKey(
        documentMessagePairs, (messagePair) => messagePair.name,
    );
    return [...heads.values()].map((head) => {
        if (head.method !== 'PUT') {
            throw new Error(
                'stored credential head is a ' + head.method
                    + ': ' + prefix + head.name
                    + ' (' + head.id + ')',
            );
        }
        return {
            entity: credentialEntityOf(head.name, head.body),
            pairId: head.id,
            landedAt: head.at,
        };
    });
}

// The latest password head, of any status, by (landedAt,
// pairId); null when none. The path decides whose a head
// is: the heads come from one identity's prefix, and the
// wire gate refuses a body naming another identity, so no
// stored identity_id is read here. A mismatched revocation
// that landed below the gate still revokes.
export function latestPasswordCredential(
    heads: readonly CredentialHead[],
): CredentialHead | null {
    const ranked = heads.map((head) => ({
        at: head.landedAt, id: head.pairId, head,
    }));
    const latest = latestByKey(
        ranked, (row) => row.head.entity.kind,
    ).get('password');
    return latest === undefined ? null : latest.head;
}

// The latest password head by the same order; null when
// none, or when that head is revoked.
export function currentPasswordCredential(
    heads: readonly CredentialHead[],
): CredentialHead | null {
    const latest = latestPasswordCredential(heads);
    return latest === null || latest.entity.status === 'revoked'
        ? null
        : latest;
}

export async function deriveCredential(
    db: DbAdapter,
    identityId: Id,
    cid: Id,
): Promise<IdentityCredentialEntity> {
    const documents =
        await fetchCredentialDocuments(db, identityId);
    const document = documents.get(cid);
    if (document === undefined) {
        throw new EntityNotFoundError(
            'identity_credentials', cid,
        );
    }
    return credentialEntityOf(document.name, document.body);
}

// ---- identity_providers — nested under the identity.

export function providersPrefixFor(identityId: Id): string {
    return canonicalPath(
        undefined,
        '/identities/' + identityId + '/providers/',
    );
}

export function identityProviderEntityOf(
    document: DerivedDocument,
): IdentityProviderEntity {
    return {
        id: document.name,
        ...validateIdentityProviderEntity(
            withoutId(document.body),
        ),
    };
}

// Nested document is the source of truth — fill or overwrite
// the stored wire's identity_id from the path.
function nestedProviderEntityOf(
    identityId: Id,
    document: DerivedDocument,
): IdentityProviderEntity {
    return identityProviderEntityOf({
        ...document,
        body: {
            ...withoutId(document.body),
            identity_id: identityId,
        },
    });
}

async function fetchProviderDocumentsAt(
    db: DbAdapter,
    prefix: string,
): Promise<Map<string, DerivedDocument>> {
    const messagePairs = await db.messagePairs.getCollectionPairs(prefix,
    );
    return deriveDocumentsAt(messagePairs, prefix);
}

export async function deriveIdentityProvider(
    db: DbAdapter,
    identityId: Id,
    eid: Id,
): Promise<IdentityProviderEntity> {
    const document = (await fetchProviderDocumentsAt(
        db, providersPrefixFor(identityId),
    )).get(eid);
    if (document === undefined) {
        throw new EntityNotFoundError('identity_providers', eid);
    }
    return nestedProviderEntityOf(identityId, document);
}

// ---- identity_token_revocations — nested under the identity.
// ---- No collection route. No leftover flat scan: writers
// ---- are nested-only and snapshots reject the retired
// ---- prefix. Path stamps identity_id. deriveTokenRevocationsFor
// ---- is the coarse 'sign out everywhere' gate's
// ---- (tokenRevocationReason's FIRST read) one production
// ---- reader.

export function tokenRevocationsPrefixFor(identityId: Id): string {
    return canonicalPath(
        undefined,
        '/identities/' + identityId + '/token-revocations/',
    );
}

export function tokenRevocationEntityOf(
    document: DerivedDocument,
): IdentityTokenRevocationEntity {
    return {
        id: document.name,
        ...validateIdentityTokenRevocationEntity(
            withoutId(document.body),
        ),
    };
}

// Nested document is the source of truth — fill or overwrite
// the stored wire's identity_id from the path.
function nestedTokenRevocationEntityOf(
    identityId: Id,
    document: DerivedDocument,
): IdentityTokenRevocationEntity {
    return tokenRevocationEntityOf({
        ...document,
        body: {
            ...withoutId(document.body),
            identity_id: identityId,
        },
    });
}

async function fetchRevocationDocumentsFor(
    db: DbAdapter,
    identityId: Id,
): Promise<Map<string, DerivedDocument>> {
    const prefix = tokenRevocationsPrefixFor(identityId);
    const messagePairs = await db.messagePairs.getCollectionPairs(prefix,
    );
    return deriveDocumentsAt(messagePairs, prefix);
}

// What the bound below adds to the time a stamp landed, in
// seconds. A token's `iat` is the app's clock; the landing
// time is the ledger's (the database's, on Postgres). An
// honest stamp is never cut back below its landing plus this
// allowance, so it covers what it covered before the bound
// wherever the ledger's clock is within the allowance of the
// writer's; past that, the tokens minted in the excess
// stand. It is also the whole of what a stamp dated ahead
// can refuse: a person such a stamp was planted on is
// refused until the end of the second the allowance after it
// lands, by the ledger's clock. The gate does not simply
// refuse a stamp dated ahead, because the page's own Sign
// out sends the browser's clock, and a browser a few
// minutes fast would lose it.
export const SIGN_OUT_CLOCK_ALLOWANCE_SECONDS = 5;

// A stamp's body `at` is its writer's word. It may only
// shorten what the stamp covers: the row answers the
// earlier of that time and the time the pair landed plus the
// allowance above, the landing being the ledger's own clock
// (the database's, on Postgres). The bound only ever narrows
// the body's `at`. The instants are compared, not the
// strings; a capped `at` is rendered by addUtcSeconds, in
// the six-digit zulu form the reduce orders by. A stamp
// dated ahead therefore counts as of its landing plus the
// allowance, and a token minted after that stands. Only the
// gate reads these rows; the GET serves the document as
// written, through deriveTokenRevocation.
export async function deriveTokenRevocationsFor(
    db: DbAdapter,
    identityId: Id,
): Promise<IdentityTokenRevocationEntity[]> {
    const prefix = tokenRevocationsPrefixFor(identityId);
    const heads = latestByKey(
        documentMessagePairsAt(
            await db.messagePairs.getCollectionPairs(prefix),
            prefix,
        ),
        (messagePair) => messagePair.name,
    );
    const rows: IdentityTokenRevocationEntity[] = [];
    for (const head of heads.values()) {
        if (head.method !== 'PUT') continue;
        const entity = nestedTokenRevocationEntityOf(
            identityId, {
                name: head.name,
                messagePairId: head.id,
                method: head.method,
                body: head.body,
            },
        );
        const ceiling = addUtcSeconds(
            head.at, SIGN_OUT_CLOCK_ALLOWANCE_SECONDS,
        );
        rows.push({
            ...entity,
            at: Date.parse(entity.at) > Date.parse(ceiling)
                ? ceiling
                : entity.at,
        });
    }
    return rows.sort(byIdAscending);
}

export async function deriveTokenRevocation(
    db: DbAdapter,
    identityId: Id,
    id: Id,
): Promise<IdentityTokenRevocationEntity> {
    const document = (await fetchRevocationDocumentsFor(
        db, identityId,
    )).get(id);
    if (document === undefined) {
        throw new EntityNotFoundError(
            'identity_token_revocations', id,
        );
    }
    return nestedTokenRevocationEntityOf(identityId, document);
}

// ---- client_registration — the clients-table replacement: a ----
// ---- singleton document at the identity's own nested path ---
// ---- (literal last segment, name ''), Supersedes-chained -----
// ---- like /credentials. PII no longer shares that shape —
// ---- its slot is ('/identities/<id>/', 'pii'), spec ----------
// ---- 2026-09-15 § 3. NOT a delete zone — a DELETE head is a --
// ---- deregistration tombstone, not an erasure — so one -------
// ---- getCollectionPairs read of this prefix suffices (the ----
// ---- module header's readonly-transaction wrapper stays ------
// ---- pii-only) -----------------------------------------------

export function registrationPrefixFor(identityId: Id): string {
    return canonicalPath(
        undefined,
        '/identities/' + identityId + '/registration/',
    );
}

// G5: GET derive is the stored PUT. id-first via
// validateClientRegistrationEntity (withoutId first).
export function registrationEntityOf(
    identityId: Id,
    document: DerivedDocument,
): ClientRegistrationEntity {
    return {
        id: identityId,
        ...validateClientRegistrationEntity(
            withoutId(document.body),
        ),
    };
}

// The single-slot read at the identity's exact registration
// prefix. Throws EntityNotFoundError('client_registration',
// id) on absence OR a DELETE-head slot (deregistration
// tombstone) — grantClientCredentials maps both to the same
// 401 'unknown client'.
export async function deriveClientRegistration(
    db: DbAdapter,
    identityId: Id,
): Promise<ClientRegistrationEntity> {
    const prefix = registrationPrefixFor(identityId);
    const messagePairs = await db.messagePairs.getCollectionPairs(prefix,
    );
    const document = deriveDocumentsAt(
        messagePairs, prefix,
    ).get('');
    if (document === undefined) {
        throw new EntityNotFoundError(
            'client_registration', identityId,
        );
    }
    return registrationEntityOf(identityId, document);
}

// One identity's document kind, or undefined when no identity
// document exists — the registration route's kind gate reads
// this (absent -> 404, person -> 400) before every verb.
export async function deriveIdentityKind(
    db: DbAdapter,
    identityId: Id,
): Promise<IdentityKind | undefined> {
    return (
        await deriveIdentityKindsOf(db, new Set([identityId]))
    ).get(identityId);
}

// The given identities' document kinds by id: ONE head read
// per identity inside one readonly transaction, never the
// identities collection. Under READ COMMITTED the reads
// are not one snapshot: a membership read takes its seats
// before their kinds, and a seat lands in the same commit
// as its identity document. An identity with no
// document, or a DELETE head, is absent.
// The transaction awaits only the head reads; the bodies
// decode after it.
export async function deriveIdentityKindsOf(
    db: DbAdapter,
    identityIds: ReadonlySet<Id>,
): Promise<ReadonlyMap<Id, IdentityKind>> {
    const heads = await db.readTransaction(async (view) => {
        const read: [Id, VisiblePair | null][] = [];
        for (const identityId of identityIds) {
            read.push([
                identityId,
                await view.messagePairs.getHeadPair(
                    IDENTITIES_PREFIX, identityId,
                ),
            ]);
        }
        return read;
    });
    const kinds = new Map<Id, IdentityKind>();
    for (const [identityId, head] of heads) {
        if (head === null || head.method !== 'PUT') continue;
        kinds.set(
            identityId,
            pickString(bodyOf(head.response), 'kind') as IdentityKind,
        );
    }
    return kinds;
}

// The identity whose live PII holds `email`: the first in id
// order, the one sign-in matches by that address.
export function holderOf(
    rows: readonly IdentityPiiEntity[],
    email: string,
): IdentityPiiEntity | undefined {
    return rows.find((person) => person.email === email);
}
