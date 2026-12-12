import {
    generateIdentifier,
    isIdentifier,
} from '../shared/identifier.ts';
import {
    nowUtc,
    type Id,
    type IdentityCredentialEntity,
    type IdentityCredentialKind,
    type IdentityCredentialStatus,
} from '../shared/types.ts';
import {
    latestByKey,
} from '../shared/ledger-reduction.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import type { RequestContext } from './request-context.ts';

async function appendCredentialEvent(
    ctx: RequestContext,
    identityId: Id,
    kind: IdentityCredentialKind,
    status: IdentityCredentialStatus,
): Promise<void> {
    const id = generateIdentifier();
    await ctx.PUT(
        `identities/${identityId}/credentials/${id}`,
        {
            identity_id: identityId,
            kind,
            status,
            at: nowUtc(),
        },
    );
}

export async function
postIdentityCredentialRevocation(
    ctx: RequestContext,
    identityId: Id,
    kind: IdentityCredentialKind,
): Promise<void> {
    // A revocation is a new event that marks the kind
    // revoked; the server mints every verifier, so the
    // client sends none.
    await appendCredentialEvent(ctx, identityId, kind, 'revoked');
}

export interface IdentityCredentialState {
    active: IdentityCredentialKind[];
}

// The pair id a served credential names in its strong ETag.
// A part without one is a server fault, not a credential.
function pairIdOf(message: HttpMessage): string {
    const tag = message.query('header.etag').toText();
    const pairId = tag.slice(1, -1);
    if (
        !tag.startsWith('"')
        || !tag.endsWith('"')
        || !isIdentifier(pairId)
    ) {
        throw new Error(
            'a served credential carries no pair ETag: ' + tag,
        );
    }
    return pairId;
}

// The stamp the server gave a served credential when it
// landed: its head pair's response_at, six-digit zulu at one
// fixed width, so string order is the ledger's order. A part
// without one is a server fault, not a credential.
function landedAtOf(message: HttpMessage): string {
    const stamp = message.query('header.response-at');
    if (!stamp.exists()) {
        throw new Error(
            'a served credential carries no response-at line',
        );
    }
    return stamp.toText();
}

// Reduce the ledger to the CURRENT validity per kind.
export async function getIdentityCredentialState(
    ctx: RequestContext,
    identityId: Id,
): Promise<IdentityCredentialState> {
    // The server serves every head under the identity's
    // prefix, and the path decides whose a credential is, so
    // no client filter is needed.
    const messages = await ctx.GETCollection<
        IdentityCredentialEntity
    >('identities/' + identityId + '/credentials/');
    // Latest by the order the credentials landed: each part's
    // response-at, ties by its ETag's pair id, the server's
    // own (landedAt, pairId) order. Never by the body's `at`,
    // which is the writer's word.
    const landed = messages.map((message) => ({
        at: landedAtOf(message),
        id: pairIdOf(message),
        credential: message.body().toValue(),
    }));
    const latestByKind = latestByKey(
        landed, (part) => part.credential.kind,
    );
    const active: IdentityCredentialKind[] = [];
    for (const [kind, last] of latestByKind) {
        if (last.credential.status !== 'revoked') {
            active.push(kind);
        }
    }
    return { active };
}
