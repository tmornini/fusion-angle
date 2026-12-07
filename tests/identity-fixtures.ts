import type { DbAdapter } from '../api/db.ts';
import { nowUtc, SYSTEM_MEMBER_ID, type Id } from '../shared/types.ts';
import {
    postIdentityDocumentOp,
    postIdentityPiiDocumentOp,
    postIdentityCredentialDocumentOp,
    postIdentityProviderDocumentOp,
    identityDocumentBodyOf,
    WRITE_RESPONSE_SPECS,
} from '../api/routes.ts';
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
import { credentialsPrefixFor } from
    '../api/derive-identity-spine.ts';
import type { FieldLine } from '../shared/http-message/types.ts';

// Below-facade pair formation for the seeded writes below
// (Phase 10 Task 8's fixture budget, finding 18) — the SAME
// mechanism tests/member-fixtures.ts uses: every write rides
// the SAME exported api/routes.ts op a live PUT would, with a
// pair formed from the SAME WRITE_RESPONSE_SPECS entry, so a
// message-derived read sees a fixture-seeded identity exactly
// as it would a live-written one. Every id and field value
// stays IDENTICAL to the raw puts these replace — only the
// write MECHANISM changes. identities is GLOBAL plane (family-
// registry.ts: organizationNested:false), so `organization`
// stays undefined throughout, the drift-identities.test.ts
// GLOBAL_PLANE_PLACEHOLDER precedent.

async function identityDocumentMessagePair(
    id: Id,
    kind: 'person' | 'service',
    requestAt: string,
): Promise<MessagePair> {
    const spec = WRITE_RESPONSE_SPECS['identities/:id'];
    if (spec === undefined || !('conditional' in spec)) {
        throw new Error(
            'no per-write response spec for identities/:id',
        );
    }
    const body = identityDocumentBodyOf(kind);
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

async function identityCredentialDocumentMessagePair(
    id: Id,
    cid: Id,
    fields: Record<string, unknown>,
    responseFields: readonly FieldLine[],
    requestAt: string,
): Promise<MessagePair> {
    const spec =
        WRITE_RESPONSE_SPECS['identities/:id/credentials/:cid'];
    if (spec === undefined || !('conditional' in spec)) {
        throw new Error(
            'no per-write response spec for'
            + ' identities/:id/credentials/:cid',
        );
    }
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
        responseBody: spec.successBody?.(
            [id, cid], fields, SYSTEM_MEMBER_ID, undefined,
        ),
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
    await postIdentityDocumentOp(
        db, id, identityDocumentBodyOf(kind),
        SYSTEM_MEMBER_ID,
        await identityDocumentMessagePair(id, kind, nowUtc()),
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
