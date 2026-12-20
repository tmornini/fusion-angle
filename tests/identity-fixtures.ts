import type { DbAdapter } from '../api/db.ts';
import { nowUtc, SYSTEM_MEMBER_ID, type Id } from '../shared/types.ts';
import {
    postIdentityDocumentOp,
    postIdentityPiiDocumentOp,
    postIdentityCredentialDocumentOp,
    postIdentityProviderDocumentOp,
    identityDocumentBodyOf,
    withoutId,
    WRITE_RESPONSE_SPECS,
} from '../api/routes.ts';
import { validateIdentityCredentialEntity } from
    '../api/validators.ts';
import {
    runWrite,
    attemptFor,
    formWriteMessagePair,
    type MessagePair,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    verifierLine,
    verifierOf,
} from '../shared/http-message/credentials.ts';
import {
    credentialsPrefixFor,
    currentPasswordCredential,
    deriveCredentialHeadsFor,
} from '../api/derive-identity-spine.ts';
import type { FieldLine } from '../shared/http-message/types.ts';
import { FIXTURE_CREDENTIAL } from './token-fixtures.ts';

// Below-facade pair formation for the seeded writes below
// (Phase 10 Task 8's fixture budget, finding 18) — the SAME
// mechanism tests/member-fixtures.ts uses: every write rides
// the SAME exported api/routes.ts op a live PUT would, with a
// pair formed from the SAME WRITE_RESPONSE_SPECS entry (a
// credential's from the state former, below), so a
// message-derived read sees a fixture-seeded identity exactly
// as it would a live-written one. Every id and field value
// stays IDENTICAL to the raw puts these replace — only the
// write MECHANISM changes. identities is GLOBAL plane (family-
// registry.ts: organizationNested:false), so `organization`
// stays undefined throughout, the drift-identities.test.ts
// GLOBAL_PLANE_PLACEHOLDER precedent.

async function identityDocumentMessagePair(
    id: Id,
    body: Record<string, unknown>,
    requestAt: string,
): Promise<MessagePair> {
    const spec = WRITE_RESPONSE_SPECS['identities/:id'];
    if (spec === undefined || !('conditional' in spec)) {
        throw new Error(
            'no per-write response spec for identities/:id',
        );
    }
    return formWriteMessagePair({
        method: 'PUT',
        pathname: `/identities/${id}`,
        routePattern: 'identities/:id',
        routeSegments: ['identities', ':id'],
        pathSegments: ['identities', id],
        headerFields: [],
        body,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt,
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: spec.successBody?.(
            [id], body, SYSTEM_MEMBER_ID, undefined,
        ),
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
}

async function identityPiiDocumentMessagePair(
    id: Id,
    pii: Record<string, unknown>,
    requestAt: string,
): Promise<MessagePair> {
    const spec = WRITE_RESPONSE_SPECS['identities/:id/pii'];
    if (spec === undefined || !('conditional' in spec)) {
        throw new Error(
            'no per-write response spec for'
            + ' identities/:id/pii',
        );
    }
    return formWriteMessagePair({
        method: 'PUT',
        pathname: `/identities/${id}/pii`,
        routePattern: 'identities/:id/pii',
        routeSegments: ['identities', ':id', 'pii'],
        pathSegments: ['identities', id, 'pii'],
        headerFields: [],
        body: pii,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt,
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: spec.successBody?.(
            [id], pii, SYSTEM_MEMBER_ID, undefined,
        ),
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
}

// A set credential is server-formed (the wire gate admits a
// revocation alone), so its state is formed by the state
// former, as the sign-in rehash and the seed form it.
async function identityCredentialDocumentMessagePair(
    id: Id,
    cid: Id,
    fields: Record<string, unknown>,
    responseFields: readonly FieldLine[],
    requestAt: string,
): Promise<MessagePair> {
    return formWriteMessagePair({
        method: 'PUT',
        pathname: `/identities/${id}/credentials/${cid}`,
        routePattern: 'identities/:id/credentials/:cid',
        routeSegments: [
            'identities', ':id', 'credentials', ':cid',
        ],
        pathSegments: ['identities', id, 'credentials', cid],
        headerFields: [],
        body: fields,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt,
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: {
            id: cid,
            ...validateIdentityCredentialEntity(
                withoutId(fields),
            ),
        },
        responseFields,
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
}

async function identityProviderDocumentMessagePair(
    identityId: Id,
    id: Id,
    body: Record<string, unknown>,
    requestAt: string,
): Promise<MessagePair> {
    const spec =
        WRITE_RESPONSE_SPECS['identities/:id/providers/:eid'];
    if (spec === undefined || !('conditional' in spec)) {
        throw new Error(
            'no per-write response spec for'
            + ' identities/:id/providers/:eid',
        );
    }
    return formWriteMessagePair({
        method: 'PUT',
        pathname:
            `/identities/${identityId}/providers/${id}`,
        routePattern: 'identities/:id/providers/:eid',
        routeSegments: [
            'identities', ':id', 'providers', ':eid',
        ],
        pathSegments: [
            'identities', identityId, 'providers', id,
        ],
        headerFields: [],
        body,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt,
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: spec.successBody?.(
            [identityId, id], body, SYSTEM_MEMBER_ID,
            undefined,
        ),
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
}

// One identities/:id/providers/:eid document — a link/unlink
// event, GLOBAL plane (no organization_id field).
export async function seedIdentityProvider(
    db: DbAdapter,
    identityId: string,
    id: string,
    body: Record<string, unknown>,
): Promise<void> {
    const requestAt = nowUtc();
    await postIdentityProviderDocumentOp(
        db, identityId, id, body, SYSTEM_MEMBER_ID,
        await identityProviderDocumentMessagePair(
            identityId, id, body, requestAt,
        ),
    );
}

// The PII facet alone — the pii document with NO identities/:id
// document beside it. deriveIdentityPiiRows lists identities
// and reads one document each, so a slot seeded this way is
// unlisted by construction: that is what the orphan-slot pin
// (tests/drift-identities.test.ts) proves. seedPersonIdentity
// below is what a caller whose PII must be visible uses.
export async function seedIdentityPii(
    db: DbAdapter,
    id: string,
    pii: {
        name: string; email: string;
        phone: string; bio: string;
    },
): Promise<void> {
    const requestAt = nowUtc();
    await postIdentityPiiDocumentOp(
        db, id, pii, SYSTEM_MEMBER_ID,
        await identityPiiDocumentMessagePair(id, pii, requestAt),
    );
}

// One identities/:id/credentials/:cid document. `id` is the
// owning identity; `cid` is the credential's own row id (the
// storage key raw puts keyed as e.g. 'cred-' + id). A given
// `secret` (a PHC) rides the pair as its verifier line, as
// the server forms one; without it the pair holds none.
export async function seedIdentityCredential(
    db: DbAdapter,
    id: string,
    cid: string,
    fields: Record<string, unknown>,
    secret?: string,
): Promise<void> {
    const requestAt = nowUtc();
    await postIdentityCredentialDocumentOp(
        db, cid, fields, SYSTEM_MEMBER_ID,
        await identityCredentialDocumentMessagePair(
            id, cid, fields,
            secret === undefined ? [] : [verifierLine(secret)],
            requestAt,
        ),
    );
}

// The credential every fixture token names
// (FIXTURE_CREDENTIAL), landed as `id`'s password
// credential, a set: what a test lands before it takes a
// fixture token to the refresh or exchange door. It holds
// no verifier, so no password signs in with it.
export async function seedFixtureCredential(
    db: DbAdapter,
    id: string,
): Promise<void> {
    await seedIdentityCredential(db, id, FIXTURE_CREDENTIAL, {
        identity_id: id,
        kind: 'password',
        status: 'set',
        at: nowUtc(),
    });
}

// The id of `id`'s current password credential, for a
// token that names a seeded person's own: the mock seed
// gives each person one under an id of its making.
export async function currentCredentialIdOf(
    db: DbAdapter,
    id: string,
): Promise<string> {
    const current = currentPasswordCredential(
        await deriveCredentialHeadsFor(db, id),
    );
    if (current === null) {
        throw new Error('no current password credential: ' + id);
    }
    return current.entity.id;
}

// A credential's verifier, read through its secrets line as
// sign-in reads it (spec decision 6); null when it has none.
export async function credentialVerifierOf(
    db: DbAdapter,
    identityId: Id,
    cid: Id,
): Promise<string | null> {
    const secrets = await db.messagePairs.getCredentialSecrets(
        credentialsPrefixFor(identityId), cid,
    );
    return secrets === null ? null : verifierOf(secrets);
}

// The identities/:id document of one kind: the write every
// seated identity has.
export async function seedIdentityDocument(
    db: DbAdapter,
    id: string,
    kind: 'person' | 'service',
): Promise<void> {
    const body = identityDocumentBodyOf(kind);
    await postIdentityDocumentOp(
        db, id, body, SYSTEM_MEMBER_ID,
        await identityDocumentMessagePair(id, body, nowUtc()),
    );
}

export async function seedPersonIdentity(
    db: DbAdapter,
    id: string,
    pii: {
        name: string; email: string;
        phone: string; bio: string;
    },
): Promise<void> {
    await seedIdentityDocument(db, id, 'person');
    await seedIdentityPii(db, id, pii);
}

export async function seedServiceIdentity(
    db: DbAdapter,
    id: string,
): Promise<void> {
    await seedIdentityDocument(db, id, 'service');
}

// A person with no PII and no seat: the orphan a test needs
// to show what no organization admin may reach.
export async function seedBarePerson(
    db: DbAdapter,
    id: string,
): Promise<void> {
    await seedIdentityDocument(db, id, 'person');
}

// One identities/:id/registration document message pair — the
// clients-elimination facet. Chainless below-facade append
// (headPairId undefined): deriveDocumentsAt's (at, id)
// reduction decides currency; Supersedes is provenance-only.
async function clientRegistrationDocumentMessagePair(
    id: Id,
    fields: Record<string, unknown>,
    requestAt: string,
): Promise<MessagePair> {
    const spec =
        WRITE_RESPONSE_SPECS['identities/:id/registration'];
    if (spec === undefined || !('conditional' in spec)) {
        throw new Error(
            'no per-write response spec for'
            + ' identities/:id/registration',
        );
    }
    return formWriteMessagePair({
        method: 'PUT',
        pathname: `/identities/${id}/registration`,
        routePattern: 'identities/:id/registration',
        routeSegments: ['identities', ':id', 'registration'],
        pathSegments: ['identities', id, 'registration'],
        headerFields: [],
        body: fields,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt,
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: spec.successBody?.(
            [id], fields, SYSTEM_MEMBER_ID, undefined,
        ),
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
}

export async function seedClientRegistration(
    db: DbAdapter,
    id: string,
    fields: Record<string, unknown>,
): Promise<void> {
    const messagePair = await clientRegistrationDocumentMessagePair(
        id, fields, nowUtc(),
    );
    await runWrite(
        db,
        attemptFor([messagePair]),
        [messagePair],
    );
}

// The person's removal of their identity PII, asked for by
// them and in order on `head`: a tombstone at the slot their
// door's DELETE lands, naming no organization and ringing
// nobody, which no latch reads. Formed here and landed by the
// caller's runWrite, so a test may land it inside a
// transaction that awaits row ops alone.
export function identityPiiRemovalOf(
    id: Id,
    head: Id,
): Promise<MessagePair> {
    return formWriteMessagePair({
        method: 'DELETE',
        pathname: `/identities/${id}/pii`,
        routePattern: 'identities/:id/pii',
        routeSegments: ['identities', ':id', 'pii'],
        pathSegments: ['identities', id, 'pii'],
        headerFields: [],
        body: undefined,
        requesterIdentityId: id,
        requestAt: nowUtc(),
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: undefined,
        latchedHeadMessagePairId: head,
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
}

// A deregistration tombstone: a DELETE-method pair at the
// slot — deriveDocumentsAt excludes a DELETE head, so the
// facet reads as absent afterward.
export async function seedClientRegistrationTombstone(
    db: DbAdapter,
    id: string,
): Promise<void> {
    const messagePair = await formWriteMessagePair({
        method: 'DELETE',
        pathname: `/identities/${id}/registration`,
        routePattern: 'identities/:id/registration',
        routeSegments: ['identities', ':id', 'registration'],
        pathSegments: ['identities', id, 'registration'],
        headerFields: [],
        body: undefined,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt: nowUtc(),
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: undefined,
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(
        db,
        attemptFor([messagePair]),
        [messagePair],
    );
}
