import type { DbAdapter, VisiblePair } from '../api/db.ts';
import {
    attemptFor,
    formWriteMessagePair,
    membershipProfilePathOf,
    ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
    PII_DOCUMENT_NAME,
    runStateWrite,
    runWrite,
    type ParentSibling,
    type SiblingCondition,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    nowUtc,
    SYSTEM_MEMBER_ID,
    type Id,
    type InvitationState,
    type MemberPiiBody,
    type MembershipType,
} from '../shared/types.ts';
import { seedIdentityDocument } from './identity-fixtures.ts';
import { seedOrganizationDocument } from
    './root-admin-fixture.ts';

const ITEM_ROUTE =
    'organizations/:organization-id/invitations/:membership-id';
const PENDING_EXPIRES_AT =
    '2099-12-31T00:00:00.000000Z';

// The member PII an invitee's accept sends.
export const ACCEPT_PII: MemberPiiBody = {
    name: 'Accepted Member', email: '', phone: '', bio: '',
};

// An invitee's accept body, dated `at`.
export function acceptBodyOf(
    at: string,
): Record<string, unknown> {
    return acceptBodyWith(at, ACCEPT_PII);
}

// An invitee's accept body, dated `at`, sending `pii`.
export function acceptBodyWith(
    at: string,
    pii: MemberPiiBody,
): Record<string, unknown> {
    return { state: 'accepted', at, pii };
}

// A membership PUT landed below the gate and below any
// mirror: no seat moves. In order on the head when one
// exists, genesis otherwise. The ledger refuses a roster
// row for an organization with no document, so the
// organization's document lands first when it is absent.
export async function landMembership(
    db: DbAdapter,
    organizationId: Id,
    identityId: Id,
    state: InvitationState,
    type: MembershipType,
    at: string,
): Promise<VisiblePair> {
    await seedOrganizationDocument(
        db, organizationId, 'Organization ' + organizationId,
    );
    const name = membershipNameOf(organizationId, identityId);
    const body: Record<string, unknown> = {
        id: name,
        organization_id: organizationId,
        identity_id: identityId,
        type,
        state,
        at,
    };
    if (state === 'pending') {
        body['expires_at'] = PENDING_EXPIRES_AT;
    }
    const head = await db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, name,
    );
    const operationId = generateIdentifier();
    const received = await formWriteMessagePair({
        method: 'PUT',
        pathname: '/organizations/' + organizationId
            + '/invitations/' + name,
        routePattern: ITEM_ROUTE,
        routeSegments: ITEM_ROUTE.split('/'),
        pathSegments: [
            'organizations', organizationId, 'invitations',
            name,
        ],
        headerFields: [],
        body,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt: at,
        organization: organizationId,
        event: EVENT_FOR_NOBODY,
        responseBody: body,
        operationId,
        requestId: generateIdentifier(),
    });
    const condition: SiblingCondition = head === null
        ? { kind: 'genesis', declarer: 'handler' }
        : { kind: 'in-order', head: head.id };
    const sibling: ParentSibling = {
        method: 'PUT',
        path: MEMBERSHIPS_PATH,
        name,
        state: body,
        condition,
    };
    const answer = await runStateWrite(db, {
        kind: 'siblings',
        received,
        siblings: [sibling],
        reader: { sees: 'whole' },
        answer: { kind: 'parent' },
    });
    if (answer.outcome !== 'land' || answer.answeredId === null) {
        throw new Error('membership did not land');
    }
    const landed = await db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, name,
    );
    if (landed === null || landed.id !== answer.answeredId) {
        throw new Error('membership head missing');
    }
    return landed;
}

// A seat's member PII landed past the doors: blind, over
// whatever its slot holds, ringing nobody.
export async function landMemberPii(
    db: DbAdapter,
    organizationId: Id,
    identityId: Id,
    body: MemberPiiBody,
): Promise<VisiblePair> {
    return landMemberPiiPair(
        db, organizationId, identityId, 'PUT', { ...body },
    );
}

export async function landMemberPiiRemoval(
    db: DbAdapter,
    organizationId: Id,
    identityId: Id,
): Promise<VisiblePair> {
    return landMemberPiiPair(
        db, organizationId, identityId, 'DELETE', undefined,
    );
}

// An invitee with no identity PII, landed past the doors:
// the person, the pending seat, and its pending-era member
// PII, the typed address and three empty keys. These are the
// rows an invitation of a new address lands, less its
// identity PII and its ticket. The new person's id.
export async function seedUnwrittenInvitee(
    db: DbAdapter,
    organizationId: Id,
    email: string,
    at: string,
): Promise<Id> {
    const id = generateIdentifier();
    await seedIdentityDocument(db, id, 'person');
    await landMembership(db, organizationId, id, 'pending', 'member', at);
    await landMemberPii(db, organizationId, id, {
        name: '', email, phone: '', bio: '',
    });
    return id;
}

// The pair as landMembership forms its received pair, landed
// as the one row of a blind statement; the slot's new head.
async function landMemberPiiPair(
    db: DbAdapter,
    organizationId: Id,
    identityId: Id,
    method: 'PUT' | 'DELETE',
    body: Record<string, unknown> | undefined,
): Promise<VisiblePair> {
    const name = membershipNameOf(organizationId, identityId);
    const pair = await formWriteMessagePair({
        method,
        pathname: '/organizations/' + organizationId
            + '/invitations/' + name + '/' + PII_DOCUMENT_NAME,
        routePattern: ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
        routeSegments: ORGANIZATION_MEMBER_PII_ROUTE_PATTERN.split('/'),
        pathSegments: [
            'organizations', organizationId, 'invitations',
            name, PII_DOCUMENT_NAME,
        ],
        headerFields: [],
        body,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt: nowUtc(),
        organization: organizationId,
        event: EVENT_FOR_NOBODY,
        responseBody: body,
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    const answer = await runWrite(db, attemptFor([pair]), [pair]);
    if (answer.outcome !== 'land') {
        throw new Error('member PII did not land');
    }
    const landed = await db.messagePairs.getHeadPair(
        membershipProfilePathOf(name), PII_DOCUMENT_NAME,
    );
    if (landed === null || landed.id !== pair.id) {
        throw new Error('member PII head missing');
    }
    return landed;
}
