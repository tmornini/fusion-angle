import { bodyOf } from './derive-documents.ts';
import type {
    CollectionHeadRead,
    DbAdapter,
    VisiblePair,
} from './db.ts';
import type { ViewQuery } from './membership-gate.ts';
import { BODY_INDEXED_PATH } from './schema-postgres.ts';
import {
    membershipNameOf,
    type MembershipName,
} from '../shared/membership-name.ts';
import {
    membershipTransitionRefusal,
    type MembershipActor,
} from '../shared/membership-refusal.ts';
import {
    assertInvitationState,
    type Id,
    type InvitationState,
    type MembershipEntity,
    type MembershipType,
    ValidationError,
} from '../shared/types.ts';
import {
    assertOnlyKeys,
    pickIdentifier,
    pickString,
    validateEnumField,
    validateTimestampField,
} from './validators.ts';

export const MEMBERSHIPS_PATH = BODY_INDEXED_PATH;

export const DELIVERIES_SEGMENT = 'deliveries';

const MEMBERSHIP_BODY_KEYS: readonly string[] = [
    'id',
    'organization_id',
    'identity_id',
    'type',
    'state',
    'at',
];

const MEMBERSHIP_TYPES = ['admin', 'member'] as const;

// The store edge. Pending carries expires_at. Every
// other state is the six keys. `id` equals the name of
// its two ids. Type and state are known. `at` and
// `expires_at` are RFC-3339 zulu.
export function validateMembershipBody(
    body: Record<string, unknown>,
): MembershipEntity {
    const keys = body['state'] === 'pending'
        ? [...MEMBERSHIP_BODY_KEYS, 'expires_at']
        : MEMBERSHIP_BODY_KEYS;
    assertOnlyKeys(body, keys, 'MembershipEntity');
    const organizationId = pickIdentifier(
        body, 'organization_id',
    );
    const identityId = pickIdentifier(body, 'identity_id');
    const id = pickString(body, 'id');
    const name = membershipNameOf(organizationId, identityId);
    if (id !== name) {
        throw new ValidationError(
            'id must be the membership name',
        );
    }
    const type = validateEnumField(
        body, 'type', MEMBERSHIP_TYPES,
        'membership type', 'MembershipEntity',
    );
    const state = assertInvitationState(
        pickString(body, 'state'), 'MembershipEntity',
    );
    const at = validateTimestampField(
        body, 'at', 'MembershipEntity',
    );
    if (state === 'pending') {
        return {
            id,
            organization_id: organizationId,
            identity_id: identityId,
            type,
            state,
            at,
            expires_at: validateTimestampField(
                body, 'expires_at', 'MembershipEntity',
            ),
        };
    }
    return {
        id,
        organization_id: organizationId,
        identity_id: identityId,
        type,
        state,
        at,
    };
}

export function membershipOfHead(
    head: VisiblePair,
): MembershipEntity {
    return validateMembershipBody(bodyOf(head.response));
}

export type { MembershipActor };

export type MembershipRequest = {
    readonly state: InvitationState,
    readonly type?: MembershipType,
    readonly at: string,
};

// The transition result. It never carries expires_at:
// a grant's handler adds that key, and a move out of
// pending drops it by building this shape.
export type MembershipTransitionBody = {
    readonly id: string;
    readonly organization_id: Id;
    readonly identity_id: Id;
    readonly type: MembershipType;
    readonly state: InvitationState;
    readonly at: string;
};

export type MembershipOutcome =
    | {
        readonly kind: 'lands',
        readonly next: MembershipTransitionBody,
    }
    | { readonly kind: 'unchanged' }
    | { readonly kind: 'refused', readonly error: string };

type Typed = 'keeps' | 'requires' | 'retypes';

type Row = {
    readonly actor: MembershipActor,
    readonly from: InvitationState | 'none',
    readonly to: InvitationState,
    readonly typed: Typed,
};

const MEMBERSHIP_TRANSITIONS: readonly Row[] = [
    // the grant
    { actor: 'admin', from: 'none', to: 'pending',
        typed: 'requires' },
    { actor: 'admin', from: 'declined', to: 'pending',
        typed: 'requires' },
    { actor: 'admin', from: 'revoked', to: 'pending',
        typed: 'requires' },
    { actor: 'admin', from: 'removed', to: 'pending',
        typed: 'requires' },
    // the invitee
    { actor: 'invitee', from: 'pending', to: 'accepted',
        typed: 'keeps' },
    { actor: 'invitee', from: 'pending', to: 'declined',
        typed: 'keeps' },
    // the admin
    { actor: 'admin', from: 'pending', to: 'revoked',
        typed: 'keeps' },
    { actor: 'admin', from: 'accepted', to: 'removed',
        typed: 'keeps' },
    { actor: 'admin', from: 'accepted', to: 'accepted',
        typed: 'retypes' },
    { actor: 'admin', from: 'removed', to: 'accepted',
        typed: 'requires' },
];

function refused(
    from: InvitationState | 'none',
    to: InvitationState,
    actor: MembershipActor,
): MembershipOutcome {
    return {
        kind: 'refused',
        error: membershipTransitionRefusal(from, to, actor),
    };
}

function typeFor(
    typed: Typed,
    from: MembershipEntity | null,
    request: MembershipRequest,
): MembershipType | undefined {
    if (typed === 'requires') return request.type;
    if (from === null) return undefined;
    if (typed === 'keeps') {
        if (
            request.type !== undefined
            && request.type !== from.type
        ) {
            return undefined;
        }
        return from.type;
    }
    if (
        request.type === undefined
        || request.type === from.type
    ) {
        return undefined;
    }
    return request.type;
}

// The date a move lands with. A retype keeps the one its
// seat began with, and no move is dated before the head it
// follows. A person with no default organization lands in
// their earliest seat (primaryMembershipOrganization), so an
// organization admin must not be able to make theirs the
// earliest. A date behind the head's is carried forward, not
// refused: two honest clocks differ, and a seat accepted
// with a date far ahead must still be removable.
function movedAt(
    typed: Typed,
    from: MembershipEntity | null,
    request: MembershipRequest,
): string {
    if (from === null) return request.at;
    return typed === 'retypes' || request.at < from.at
        ? from.at
        : request.at;
}

// §1's table. `from` is the head's body, or null when
// the name was never written.
export function membershipTransition(
    actor: MembershipActor,
    name: MembershipName,
    from: MembershipEntity | null,
    request: MembershipRequest,
): MembershipOutcome {
    const fromState = from === null ? 'none' : from.state;
    // A pending invite posted again changes nothing.
    if (
        actor === 'admin'
        && fromState === 'pending'
        && request.state === 'pending'
    ) {
        return { kind: 'unchanged' };
    }
    const row = MEMBERSHIP_TRANSITIONS.find((candidate) =>
        candidate.actor === actor
        && candidate.from === fromState
        && candidate.to === request.state
    );
    const type = row === undefined
        ? undefined
        : typeFor(row.typed, from, request);
    if (row === undefined || type === undefined) {
        return refused(fromState, request.state, actor);
    }
    return {
        kind: 'lands',
        next: {
            id: membershipNameOf(
                name.organizationId, name.identityId,
            ),
            organization_id: name.organizationId,
            identity_id: name.identityId,
            type,
            state: request.state,
            at: movedAt(row.typed, from, request),
        },
    };
}

// undefined: the write keeps an accepted admin.
export function lastAdminRefusal(
    accepted: readonly MembershipEntity[],
    from: MembershipEntity,
    next: MembershipEntity,
): string | undefined {
    if (from.type !== 'admin' || from.state !== 'accepted') {
        return undefined;
    }
    if (next.type === 'admin' && next.state === 'accepted') {
        return undefined;
    }
    const another = accepted.some((membership) =>
        membership.type === 'admin'
        && membership.state === 'accepted'
        && membership.organization_id
            === from.organization_id
        && membership.identity_id !== from.identity_id
    );
    return another
        ? undefined
        : 'the last accepted admin cannot be'
            + ' removed or demoted';
}

export async function membershipOf(
    db: DbAdapter,
    organizationId: Id,
    identityId: Id,
): Promise<MembershipEntity | null> {
    const head = await db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH,
        membershipNameOf(organizationId, identityId),
    );
    if (head === null) return null;
    const membership = membershipOfHead(head);
    return membership.state === 'accepted'
        ? membership
        : null;
}

export async function membershipsOfIdentity(
    db: DbAdapter,
    identityId: Id,
): Promise<MembershipEntity[]> {
    const heads = await db.messagePairs
        .getCollectionHeadPairsContaining(
            MEMBERSHIPS_PATH,
            { identity_id: identityId },
        );
    const accepted: MembershipEntity[] = [];
    for (const head of heads) {
        const membership = membershipOfHead(head);
        if (membership.state === 'accepted') {
            accepted.push(membership);
        }
    }
    return accepted;
}

export function headsAdmitting(
    heads: readonly VisiblePair[],
    query: ViewQuery,
): VisiblePair[] {
    const admitted: VisiblePair[] = [];
    for (const head of heads) {
        const state = membershipOfHead(head).state;
        if (query.kind === 'every' || query.state === state) {
            admitted.push(head);
        }
    }
    return admitted;
}

export function organizationMembershipsRead(
    organizationId: Id,
): Extract<CollectionHeadRead, { readonly contains: unknown }> {
    return {
        path: MEMBERSHIPS_PATH,
        contains: { organization_id: organizationId },
    };
}

export async function organizationMembershipHeads(
    db: DbAdapter,
    organizationId: Id,
    query: ViewQuery,
): Promise<VisiblePair[]> {
    const { path, contains } = organizationMembershipsRead(
        organizationId,
    );
    const heads = await db.messagePairs
        .getCollectionHeadPairsContaining(path, contains);
    return headsAdmitting(heads, query);
}

// The identities of the organization's accepted
// memberships, of every kind, read now.
export async function currentMemberIdsAt(
    db: DbAdapter, organizationId: Id,
): Promise<ReadonlySet<Id>> {
    const heads = await organizationMembershipHeads(
        db, organizationId, { kind: 'state', state: 'accepted' },
    );
    return new Set(
        heads.map((head) => membershipOfHead(head).identity_id),
    );
}

export async function identityMembershipHeads(
    db: DbAdapter,
    identityId: Id,
    query: ViewQuery,
): Promise<VisiblePair[]> {
    const heads = await db.messagePairs
        .getCollectionHeadPairsContaining(
            MEMBERSHIPS_PATH,
            { identity_id: identityId },
        );
    return headsAdmitting(heads, query);
}

export function storedMembership(
    membership: MembershipEntity,
): Record<string, unknown> {
    const stored: Record<string, unknown> = {
        id: membership.id,
        organization_id: membership.organization_id,
        identity_id: membership.identity_id,
        type: membership.type,
        state: membership.state,
        at: membership.at,
    };
    if (membership.state === 'pending') {
        stored['expires_at'] = membership.expires_at;
    }
    return stored;
}
