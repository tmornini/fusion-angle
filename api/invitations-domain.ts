import type { DbAdapter, VisiblePair } from './db.ts';
import { EntityNotFoundError } from './db.ts';
import { backedWrite } from './db-backed.ts';
import {
    ApiError,
    HTTP_FORBIDDEN,
    HTTP_CONFLICT,
    HTTP_SERVICE_UNAVAILABLE,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    SYSTEM_MEMBER_ID,
    ValidationError,
    invitationExpiredAt,
    nowUtc,
    type Id,
    type IdentityKind,
    type InvitationDelivery,
    type InvitationState,
    type MemberPiiBody,
    type MembershipEntity,
    type MembershipProfileEntity,
} from '../shared/types.ts';
import {
    assertOnlyKeys,
    assertStorableAddress,
    type MembershipCreate,
    SERVICE_ADMIN_REFUSAL,
    SYSTEM_SEAT_REFUSAL,
    validateMemberPiiEntity,
    validateMembershipCreateBody,
    validateMembershipProfileEntity,
    validateEnumField,
    validateMembershipRequest,
    validateTimestampField,
} from './validators.ts';
import { normalizedEmail } from '../shared/mailbox.ts';
import {
    attemptFor,
    canonicalPath,
    formStateWrite,
    formWriteMessagePair,
    httpDateOf,
    membershipProfilePathOf,
    landStateWrite,
    parseEntityTags,
    PII_DOCUMENT_NAME,
    PROFILE_DOCUMENT_NAME,
    runStateWrite,
    runWrite,
    staleIfMatchRefusal,
} from './message-pair.ts';
import { membershipEventFor } from './write-events.ts';
import {
    EVENT_FOR_NOBODY,
    type NotificationEvent,
} from '../shared/notifications.ts';
import {
    fullAsk,
    NO_MAIL,
    type Mail,
    type MailAsk,
    type MailOutcome,
} from './mail.ts';
import { isYoungOrganization } from './derive-organizations.ts';
import {
    invitationMessage,
    invitationNoticeMessage,
    setPasswordLinkOf,
    signInLinkOf,
} from './mail-messages.ts';
import {
    invitationTicketExpiry,
    mintPasswordTicket,
    passwordTicketSibling,
    type PasswordTicket,
} from './password-tickets.ts';
import { ORGANIZATIONS_PATH } from './organization-hold.ts';
import {
    REQUEST_HEADERS,
    requestFieldOf,
} from './request-header-names.ts';
import type {
    FormedStateWrite,
    MessagePair,
    ParentSibling,
    ReceivedRequest,
    SiblingCondition,
    StateAnswerKind,
    StateSibling,
    StateWrite,
    WriteAnswer,
} from './message-pair.ts';
import { bodyOf } from './derive-documents.ts';
import {
    addressHolderOf,
    type AddressHolder,
} from './address-holder.ts';
import {
    currentPasswordCredential,
    deriveCredentialHeadsFor,
    deriveIdentityKind,
    deriveIdentityKindsOf,
    latestPasswordCredential,
    type CredentialHead,
} from './derive-identity-spine.ts';
import { param, withoutId } from './document-family.ts';
import {
    isDeletedHead,
    selectVersionAt,
    selectVersionsAt,
    wholeCollectionSelection,
    wholeHeadSelection,
    type HeadSelection,
} from './head-reads.ts';
import {
    MEMBERSHIP_VIEW_STATES,
    memberPiiServes,
    memberSeesState,
    type ViewQuery,
} from './membership-gate.ts';
import {
    DELIVERIES_SEGMENT,
    lastAdminRefusal,
    membershipOfHead,
    membershipTransition,
    MEMBERSHIPS_PATH,
    validateMembershipBody,
    organizationMembershipHeads,
    identityMembershipHeads,
    storedMembership,
    type MembershipActor,
    type MembershipRequest,
    type MembershipTransitionBody,
} from './memberships.ts';
import {
    membershipNameOf,
    parsedMembershipName,
    type MembershipName,
} from '../shared/membership-name.ts';
import {
    envelopeOf,
    responseOfWire,
    servedResponse,
    type Reader,
} from './served-response.ts';

const ADMIN_WRITE =
    'forbidden: an organization invitation write'
    + ' requires an admin role';
const INVITEE_READ =
    'forbidden: only the invitee'
    + ' may read this invitation';
const LIST_READ =
    'forbidden: invitation list is self';

const OPERATION_PATTERN =
    'invitations/:membership-name/:state';
const OPERATION_SEGMENTS = [
    'invitations', ':membership-name', ':state',
];
const MEMBERSHIP_CREATE_PATTERN =
    'organizations/:id/memberships/';
const MEMBERSHIP_CREATE_SEGMENTS = [
    'organizations', ':id', 'memberships', '',
];

function requireAdmin(
    roles: readonly string[],
    message: string,
): void {
    if (!roles.includes('admin')) {
        throw new ApiError(message, HTTP_FORBIDDEN);
    }
}

function requireSelf(
    actor: Id,
    identityId: Id,
    message: string,
): void {
    if (actor !== identityId) {
        throw new ApiError(message, HTTP_FORBIDDEN);
    }
}

function requireWriteStamp(
    requestAt: string,
    operationId: string,
): void {
    if (requestAt === '' || operationId === '') {
        throw new Error(
            'invitation write missing requestAt'
            + ' or Operation-ID',
        );
    }
}

function requireInvitee(
    actor: Id,
    identityId: Id,
    state: InvitationState,
): void {
    if (actor === identityId) return;
    const verb = state === 'accepted'
        ? 'accept'
        : state === 'declined'
            ? 'decline'
            : 'answer';
    throw new ApiError(
        'forbidden: only the invitee may ' + verb,
        HTTP_FORBIDDEN,
    );
}

function membershipName(params: string[]): string {
    return param(params, 1);
}

function parsedName(name: string): MembershipName {
    const parsed = parsedMembershipName(name);
    if (parsed === undefined) {
        throw new Error(
            'membership-id reached a handler unparsed',
        );
    }
    return parsed;
}

function askedQuery(query: ViewQuery | undefined): ViewQuery {
    return query ?? { kind: 'every' };
}

function pendingMembership(
    next: MembershipTransitionBody,
    expiresAt: string,
): MembershipEntity {
    if (next.state !== 'pending') {
        throw new Error('a grant must land pending');
    }
    return {
        id: next.id,
        organization_id: next.organization_id,
        identity_id: next.identity_id,
        type: next.type,
        state: next.state,
        at: next.at,
        expires_at: expiresAt,
    };
}

function settledMembership(
    next: MembershipTransitionBody,
): MembershipEntity {
    if (next.state === 'pending') {
        throw new Error(
            'a put transition landed pending',
        );
    }
    return {
        id: next.id,
        organization_id: next.organization_id,
        identity_id: next.identity_id,
        type: next.type,
        state: next.state,
        at: next.at,
    };
}

function starCreate(received: ReceivedRequest): boolean {
    const raw = requestFieldOf(
        received.headerFields,
        REQUEST_HEADERS.ifNoneMatch,
    );
    return raw !== undefined && raw.trim() === '*';
}

function matchTags(
    received: ReceivedRequest,
): readonly string[] | undefined {
    const raw = requestFieldOf(
        received.headerFields,
        REQUEST_HEADERS.ifMatch,
    );
    if (raw === undefined) return undefined;
    const tags = parseEntityTags(raw);
    if (tags === undefined) {
        throw new Error(
            'the gate admitted a malformed If-Match',
        );
    }
    return tags;
}

// The latch names the head this handler read. Anything else
// skips the table: the statement refuses it.
function latchAgrees(
    received: ReceivedRequest,
    head: VisiblePair,
): boolean {
    if (starCreate(received)) return false;
    const tags = matchTags(received);
    if (tags === undefined) return false;
    return tags.length === 1 && tags[0] === head.id;
}

function staleCondition(
    received: ReceivedRequest,
    head: VisiblePair,
): SiblingCondition {
    if (starCreate(received)) {
        return { kind: 'never-written', declarer: 'client' };
    }
    const tags = matchTags(received) ?? [];
    const other = tags.find((tag) => tag !== head.id);
    const tag = other ?? tags[0];
    if (tag === undefined) {
        throw new Error('a stale latch named no tag');
    }
    return { kind: 'in-order', head: tag };
}

function servedHead(
    head: VisiblePair,
    requestId: string,
): Response {
    return responseOfWire(servedResponse(
        head.response,
        {
            date: httpDateOf(nowUtc()),
            requestId,
        },
        envelopeOf(head),
        { sees: 'whole' },
    ));
}

// The column is the verb that was received. Succession
// is unique only for PUT and DELETE, so a later POST
// named pending does not conflict.
async function operationPair(
    method: string,
    actor: Id,
    requestAt: string,
    operationId: string,
    received: ReceivedRequest,
    body: Record<string, unknown>,
    name: string,
    state: string,
    event: NotificationEvent,
): Promise<MessagePair> {
    const formed = await formWriteMessagePair({
        method,
        pathname: received.target,
        routePattern: OPERATION_PATTERN,
        routeSegments: OPERATION_SEGMENTS,
        pathSegments: ['invitations', name, state],
        headerFields: received.headerFields,
        body,
        bodyBytes: received.bodyBytes,
        requesterIdentityId: actor,
        requestAt,
        organization: undefined,
        event,
        responseBody: undefined,
        operationId,
        requestId: received.requestId,
    });
    return formed;
}

async function landMembership(
    db: DbAdapter,
    method: string,
    actor: Id,
    requestAt: string,
    operationId: string,
    received: ReceivedRequest,
    body: Record<string, unknown>,
    name: string,
    stateName: string,
    parentState: Record<string, unknown>,
    condition: SiblingCondition,
    later: readonly StateSibling[],
    answer: StateAnswerKind,
    event: NotificationEvent,
): Promise<WriteAnswer> {
    const receivedPair = await operationPair(
        method, actor, requestAt, operationId, received,
        body, name, stateName, event,
    );
    const parent = {
        method: 'PUT' as const,
        path: MEMBERSHIPS_PATH,
        name,
        state: parentState,
        condition,
    };
    return runStateWrite(db, {
        kind: 'siblings',
        received: receivedPair,
        siblings: [parent, ...later],
        reader: { sees: 'whole' },
        answer,
    });
}

function guardsLastAdmin(
    next: MembershipEntity,
): boolean {
    return next.state === 'removed'
        || (
            next.state === 'accepted'
            && next.type !== 'admin'
        );
}

async function refuseLastAdmin(
    db: DbAdapter,
    from: MembershipEntity,
    next: MembershipEntity,
): Promise<void> {
    if (!guardsLastAdmin(next)) return;
    const accepted = await db.readTransaction(
        async (view) => {
            const heads = await organizationMembershipHeads(
                view,
                from.organization_id,
                { kind: 'state', state: 'accepted' },
            );
            return heads.map(membershipOfHead);
        },
    );
    const refusal = lastAdminRefusal(accepted, from, next);
    if (refusal !== undefined) {
        throw new ApiError(refusal, HTTP_CONFLICT);
    }
}

async function readHead(
    db: DbAdapter,
    name: string,
): Promise<VisiblePair | null> {
    return db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, name,
    );
}

function miss(name: string): never {
    throw new EntityNotFoundError('invitations', name);
}

export async function visibleHead(
    db: DbAdapter,
    name: string,
    roles: readonly string[],
    nest: 'organization' | 'identity',
): Promise<VisiblePair> {
    const head = await readHead(db, name);
    if (head === null) miss(name);
    if (nest === 'organization') {
        const state = membershipOfHead(head).state;
        if (!memberSeesState(roles, state)) miss(name);
    }
    return head;
}

// GET /identities/:id/invitations/
export async function getIdentityInvitations(
    db: DbAdapter,
    params: string[],
    actor: Id,
    _organization: Id | undefined,
    _roles: readonly string[],
    query?: ViewQuery,
): Promise<HeadSelection> {
    const identityId = param(params, 0);
    requireSelf(actor, identityId, LIST_READ);
    return wholeCollectionSelection(
        await identityMembershipHeads(
            db, identityId, askedQuery(query),
        ),
        'stateless',
    );
}

// GET /identities/:id/invitations/:membership-id
export async function getInvitationOnIdentityNest(
    db: DbAdapter,
    params: string[],
    actor: Id,
    _organization: Id | undefined,
    roles: readonly string[],
): Promise<HeadSelection> {
    const identityId = param(params, 0);
    const name = membershipName(params);
    requireSelf(actor, identityId, INVITEE_READ);
    const head = await visibleHead(
        db, name, roles, 'identity',
    );
    return wholeHeadSelection(
        head, 'stateless', 'invitations', name,
    );
}

// An invitation names its organization and its inviter only
// while it stands: pending and unexpired at the request.
async function standingInvitation(
    view: DbAdapter,
    name: string,
    requestAt: string,
): Promise<VisiblePair> {
    const head = await readHead(view, name);
    if (head === null) miss(name);
    const invitation = membershipOfHead(head);
    if (invitation.state !== 'pending') miss(name);
    if (invitationExpiredAt(invitation.expires_at, requestAt)) {
        miss(name);
    }
    return head;
}

// A name read serves the stored name beside the id its
// handler resolved. A stored id is no authority
// (piiEntityOf), and the details an invitation or a first
// password writes store none.
function nameReader(id: Id): Reader {
    return { sees: 'keys', keys: ['name'], stamped: { id } };
}

// GET /identities/:id/invitations/:membership-id/organization
export async function getInvitationOrganizationOnIdentityNest(
    db: DbAdapter,
    params: string[],
    actor: Id,
    _organization: Id | undefined,
    _roles: readonly string[],
    _query: ViewQuery | undefined,
    requestAt: string,
): Promise<HeadSelection> {
    const name = membershipName(params);
    requireSelf(actor, param(params, 0), INVITEE_READ);
    const { organizationId } = parsedName(name);
    const head = await db.readTransaction(async (view) => {
        await standingInvitation(view, name, requestAt);
        return view.messagePairs.getHeadPair(
            ORGANIZATIONS_PATH, organizationId,
        );
    });
    if (head === null) {
        throw new Error('no organization head for ' + name);
    }
    return {
        kind: 'document',
        head,
        lifecycle: 'stateless',
        table: 'organization',
        id: name,
        reader: nameReader(organizationId),
    };
}

// GET /identities/:id/invitations/:membership-id/inviter
// The inviter is the pending head's writer, the original
// sender: a resend lands a delivery event and leaves that
// head as it stands. G3: an inviter is named only while
// their seat in the inviting organization is accepted or
// removed, by that seat's member PII as a reader who is not
// an organization admin is served it. An inviter whose seat
// there is pending, declined, or revoked, or who holds none,
// is the 404 an inviter with no details is, and the seat's
// document is not read. The seat and the document are two
// statements, each seeing what is committed when it runs: a
// re-invitation that lands between them replaces the
// document with its pending-era one, which memberPiiServes
// refuses, so the answer is that 404.
export async function getInvitationInviterOnIdentityNest(
    db: DbAdapter,
    params: string[],
    actor: Id,
    _organization: Id | undefined,
    _roles: readonly string[],
    _query: ViewQuery | undefined,
    requestAt: string,
): Promise<HeadSelection> {
    const name = membershipName(params);
    requireSelf(actor, param(params, 0), INVITEE_READ);
    const { organizationId } = parsedName(name);
    const { inviterId, pii } = await db.readTransaction(async (view) => {
        const head = await standingInvitation(view, name, requestAt);
        const inviterId = head.requester_identity_id;
        const inviterSeat = membershipNameOf(organizationId, inviterId);
        const seat = await readHead(view, inviterSeat);
        if (
            seat === null
            || !MEMBERSHIP_VIEW_STATES.includes(
                membershipOfHead(seat).state,
            )
        ) {
            return { inviterId, pii: null };
        }
        const pii = await view.messagePairs.getHeadPair(
            membershipProfilePathOf(inviterSeat), PII_DOCUMENT_NAME,
        );
        return { inviterId, pii };
    });
    if (pii === null || !memberPiiServes(pii, false)) {
        throw new EntityNotFoundError('inviter', name);
    }
    return {
        kind: 'document',
        head: pii,
        lifecycle: 'stateless',
        table: 'inviter',
        id: name,
        reader: nameReader(inviterId),
    };
}

// Whether a membership read joins each seat's profile:
// every roster read does; a read that serves no profile
// omits it.
export type ProfileJoin = 'joined' | 'omitted';

// A membership read on the organization nest joins each
// seat's identity kind, the one rule every roster reader
// sorts members by. A pending invitation joins its
// latest delivery, when one landed, and a seat its profile,
// when it has one. A seat joins `pii`, its member PII
// whole, where that document is a live PUT the reader may
// be served: H1 withholds an invitation's pending-era
// document from every reader but an organization admin.
// Every seat's identity has a document (memberGeneses, the
// invitation, and postBootstrapIn write both), so a seat
// without one is the store's bug, never served bare.
function identityKindJoin(
    heads: readonly VisiblePair[],
    kinds: ReadonlyMap<Id, IdentityKind>,
    memberPiis: ReadonlyMap<string, MemberPiiBody>,
    profiles: ReadonlyMap<
        string, Omit<MembershipProfileEntity, 'id'>
    >,
    deliveries: ReadonlyMap<string, InvitationDelivery>,
): Reader {
    return {
        sees: 'joined',
        joined: new Map(heads.map((head) => {
            const membership = membershipOfHead(head);
            const kind = kinds.get(membership.identity_id);
            if (kind === undefined) {
                throw new Error(
                    'no identity document for '
                        + membership.identity_id,
                );
            }
            const extra: Record<string, unknown> = {
                identity_kind: kind,
            };
            const memberPii = memberPiis.get(membership.id);
            if (memberPii !== undefined) {
                extra.pii = memberPii;
            }
            const profile = profiles.get(membership.id);
            if (profile !== undefined) {
                extra.profile = profile;
            }
            const delivery = deliveries.get(membership.id);
            if (delivery !== undefined) {
                extra.latest_delivery = delivery;
            }
            return [membership.id, extra];
        })),
    };
}

// The seats' identity kinds, read in the caller's
// transaction. Under READ COMMITTED the reads are not one
// snapshot; the order closes the race: seats are read
// before kinds, and a seat lands in the same commit as its
// identity document, so a service member landing between
// the two reads is never read as a person.
function seatedIdentityKinds(
    view: DbAdapter,
    heads: readonly VisiblePair[],
): Promise<ReadonlyMap<Id, IdentityKind>> {
    return deriveIdentityKindsOf(view, new Set(
        heads.map((head) => membershipOfHead(head).identity_id),
    ));
}

// The seats' profile heads, read in the caller's
// transaction: one head read per seat at the profile's
// name, never a collection read of its path, where the
// seat's transition pairs would read as heads. 'omitted'
// reads none.
async function seatedProfileHeads(
    view: DbAdapter,
    heads: readonly VisiblePair[],
    profileJoin: ProfileJoin,
): Promise<[string, VisiblePair | null][]> {
    if (profileJoin === 'omitted') return [];
    const read: [string, VisiblePair | null][] = [];
    for (const head of heads) {
        read.push([
            head.name,
            await view.messagePairs.getHeadPair(
                membershipProfilePathOf(head.name),
                PROFILE_DOCUMENT_NAME,
            ),
        ]);
    }
    return read;
}

// Decoded and validated after the transaction returns. A
// seat never written a profile, or one whose profile was
// removed, has none.
function profilesOf(
    read: readonly (readonly [string, VisiblePair | null])[],
): ReadonlyMap<string, Omit<MembershipProfileEntity, 'id'>> {
    const profiles = new Map<
        string, Omit<MembershipProfileEntity, 'id'>
    >();
    for (const [name, head] of read) {
        if (head === null || isDeletedHead(head, 'stateless')) {
            continue;
        }
        profiles.set(name, validateMembershipProfileEntity(
            withoutId(bodyOf(head.response)),
        ));
    }
    return profiles;
}

// The seats' member PII heads, read in the caller's
// transaction: one head read per seat at the document's
// name, in every roster read.
async function seatedMemberPiiHeads(
    view: DbAdapter,
    heads: readonly VisiblePair[],
): Promise<[string, VisiblePair | null][]> {
    const read: [string, VisiblePair | null][] = [];
    for (const head of heads) {
        read.push([
            head.name,
            await view.messagePairs.getHeadPair(
                membershipProfilePathOf(head.name),
                PII_DOCUMENT_NAME,
            ),
        ]);
    }
    return read;
}

// Judged, decoded, and validated after the transaction
// returns. A seat never written a member PII, one whose
// document was removed, and one whose document H1 withholds
// from this reader have none.
function memberPiisOf(
    read: readonly (readonly [string, VisiblePair | null])[],
    readerIsOrganizationAdmin: boolean,
): ReadonlyMap<string, MemberPiiBody> {
    const memberPiis = new Map<string, MemberPiiBody>();
    for (const [name, head] of read) {
        if (
            head === null
            || isDeletedHead(head, 'stateless')
            || !memberPiiServes(head, readerIsOrganizationAdmin)
        ) {
            continue;
        }
        memberPiis.set(
            name, validateMemberPiiEntity(bodyOf(head.response)),
        );
    }
    return memberPiis;
}

// The delivery events of each pending invitation among the
// heads, read in the caller's transaction by one statement
// for them all; none is read when no head is pending.
// Decode runs after that transaction returns.
async function pendingDeliveryEvents(
    view: DbAdapter,
    heads: readonly VisiblePair[],
): Promise<[string, VisiblePair[]][]> {
    const names = heads.map(membershipOfHead)
        .filter((membership) => membership.state === 'pending')
        .map((membership) => membership.id);
    if (names.length === 0) return [];
    const events = await view.messagePairs.getCollectionHeadPairsBatch(
        names.map((name) => ({ path: deliveriesPathOf(name) })),
    );
    return names.map((name, index) => [name, events[index]!]);
}

const DELIVERY_KEYS: readonly string[] = ['at', 'outcome'];
const DELIVERY_OUTCOMES: readonly InvitationDelivery['outcome'][] = [
    'sent', 'refused', 'unreachable',
];

// One delivery event's body, as deliveryEventSibling forms
// it, judged as it leaves the store.
function deliveryOf(
    body: Record<string, unknown>,
): InvitationDelivery {
    assertOnlyKeys(body, DELIVERY_KEYS, 'InvitationDelivery');
    return {
        at: validateTimestampField(body, 'at', 'InvitationDelivery'),
        outcome: validateEnumField(
            body, 'outcome', DELIVERY_OUTCOMES,
            'delivery outcome', 'InvitationDelivery',
        ),
    };
}

// Each invitation's latest delivery: its last event in the
// store's (response_at, id) order. An invitation with none
// is absent, read as not delivered.
function latestDeliveriesOf(
    events: readonly (readonly [string, readonly VisiblePair[]])[],
): ReadonlyMap<string, InvitationDelivery> {
    const latest = new Map<string, InvitationDelivery>();
    for (const [name, landed] of events) {
        const last = landed.at(-1);
        if (last === undefined) continue;
        latest.set(name, deliveryOf(bodyOf(last.response)));
    }
    return latest;
}

// GET /organizations/:id/invitations/
export async function getOrganizationInvitations(
    db: DbAdapter,
    params: string[],
    _actor: Id,
    _organization: Id | undefined,
    roles: readonly string[],
    query?: ViewQuery,
): Promise<HeadSelection> {
    return await selectOrganizationMemberships(
        db, param(params, 0), askedQuery(query), 'joined',
        roles.includes('admin'),
    );
}

// The organization's memberships in the asked state, each
// joined as the memberships GET serves it to a reader who
// is, or is not, an organization admin.
export async function selectOrganizationMemberships(
    db: DbAdapter,
    organization: Id,
    query: ViewQuery,
    profileJoin: ProfileJoin,
    readerIsOrganizationAdmin: boolean,
): Promise<HeadSelection> {
    const { heads, kinds, profiles, memberPiis, events } =
        await db.readTransaction(async (view) => {
            const heads = await organizationMembershipHeads(
                view, organization, query,
            );
            return {
                heads,
                kinds: await seatedIdentityKinds(view, heads),
                profiles: await seatedProfileHeads(
                    view, heads, profileJoin,
                ),
                memberPiis: await seatedMemberPiiHeads(view, heads),
                events: await pendingDeliveryEvents(view, heads),
            };
        });
    return {
        ...wholeCollectionSelection(heads, 'stateless'),
        reader: identityKindJoin(
            heads,
            kinds,
            memberPiisOf(memberPiis, readerIsOrganizationAdmin),
            profilesOf(profiles),
            latestDeliveriesOf(events),
        ),
    };
}

// GET /organizations/:id/invitations/:membership-id
export async function getInvitationOnOrganizationNest(
    db: DbAdapter,
    params: string[],
    _actor: Id,
    _organization: Id | undefined,
    roles: readonly string[],
): Promise<HeadSelection> {
    const name = membershipName(params);
    const { head, kinds, profiles, memberPiis, events } =
        await db.readTransaction(async (view) => {
            const head = await visibleHead(
                view, name, roles, 'organization',
            );
            return {
                head,
                kinds: await seatedIdentityKinds(
                    view, [head],
                ),
                profiles: await seatedProfileHeads(
                    view, [head], 'joined',
                ),
                memberPiis: await seatedMemberPiiHeads(
                    view, [head],
                ),
                events: await pendingDeliveryEvents(
                    view, [head],
                ),
            };
        });
    return {
        ...wholeHeadSelection(
            head, 'stateless', 'invitations', name,
        ),
        reader: identityKindJoin(
            [head],
            kinds,
            memberPiisOf(memberPiis, roles.includes('admin')),
            profilesOf(profiles),
            latestDeliveriesOf(events),
        ),
    };
}

// GET .../versions/
export async function getInvitationVersionsOnIdentityNest(
    db: DbAdapter,
    params: string[],
    actor: Id,
    _organization: Id | undefined,
    roles: readonly string[],
): Promise<HeadSelection> {
    const identityId = param(params, 0);
    const name = membershipName(params);
    requireSelf(actor, identityId, INVITEE_READ);
    await visibleHead(db, name, roles, 'identity');
    return selectVersionsAt(
        db, MEMBERSHIPS_PATH, name, 'stateless',
        'invitations', { sees: 'whole' },
        () => Promise.reject(
            new EntityNotFoundError('invitations', name),
        ),
    );
}

export async function getInvitationVersionOnIdentityNest(
    db: DbAdapter,
    params: string[],
    actor: Id,
    _organization: Id | undefined,
    roles: readonly string[],
): Promise<HeadSelection> {
    const identityId = param(params, 0);
    const name = membershipName(params);
    const tag = param(params, params.length - 1);
    requireSelf(actor, identityId, INVITEE_READ);
    await visibleHead(db, name, roles, 'identity');
    return selectVersionAt(
        db, MEMBERSHIPS_PATH, name, tag, 'stateless',
        'invitations', { sees: 'whole' },
        () => Promise.reject(
            new EntityNotFoundError('invitations', name),
        ),
    );
}

export async function getInvitationVersionsOnOrganizationNest(
    db: DbAdapter,
    params: string[],
    _actor: Id,
    _organization: Id | undefined,
    roles: readonly string[],
): Promise<HeadSelection> {
    const name = membershipName(params);
    await visibleHead(db, name, roles, 'organization');
    return selectVersionsAt(
        db, MEMBERSHIPS_PATH, name, 'stateless',
        'invitations', { sees: 'whole' },
        () => Promise.reject(
            new EntityNotFoundError('invitations', name),
        ),
    );
}

export async function getInvitationVersionOnOrganizationNest(
    db: DbAdapter,
    params: string[],
    _actor: Id,
    _organization: Id | undefined,
    roles: readonly string[],
): Promise<HeadSelection> {
    const name = membershipName(params);
    const tag = param(params, params.length - 1);
    await visibleHead(db, name, roles, 'organization');
    return selectVersionAt(
        db, MEMBERSHIPS_PATH, name, tag, 'stateless',
        'invitations', { sees: 'whole' },
        () => Promise.reject(
            new EntityNotFoundError('invitations', name),
        ),
    );
}

function invitationFields(
    body: Record<string, unknown>,
): { email: string; at: string; expiresAt: string } {
    const raw = body['email'];
    const email = typeof raw === 'string'
        ? normalizedEmail(raw)
        : undefined;
    if (email === undefined || email === '') {
        throw new ValidationError(
            'an "email" is required',
        );
    }
    assertStorableAddress(email);
    assertOnlyKeys(
        body, ['email', 'at', 'expiresAt'], 'Invitation',
    );
    const at = validateTimestampField(
        body, 'at', 'Invitation',
    );
    const expiresAt = validateTimestampField(
        body, 'expiresAt', 'Invitation',
    );
    if (expiresAt <= at) {
        throw new ValidationError(
            'expiresAt must be after at',
        );
    }
    return { email, at, expiresAt };
}

// What an invitation of `name` comes to against the head
// read there: that head again, a refusal, or the pending
// membership its statement lands, latched on what was read.
type InvitationParent =
    | { readonly kind: 'unchanged'; readonly head: VisiblePair }
    | { readonly kind: 'refused'; readonly error: string }
    | { readonly kind: 'lands'; readonly parent: ParentSibling };

function invitationParentOf(
    name: string,
    head: VisiblePair | null,
    at: string,
    expiresAt: string,
): InvitationParent {
    const request: MembershipRequest = {
        state: 'pending', type: 'member', at,
    };
    const outcome = membershipTransition(
        'admin',
        parsedName(name),
        head === null ? null : membershipOfHead(head),
        request,
    );
    if (outcome.kind === 'unchanged') {
        if (head === null) {
            throw new Error('an unchanged grant has no head');
        }
        return { kind: 'unchanged', head };
    }
    if (outcome.kind === 'refused') return outcome;
    return {
        kind: 'lands',
        parent: {
            method: 'PUT',
            path: MEMBERSHIPS_PATH,
            name,
            state: storedMembership(
                pendingMembership(outcome.next, expiresAt),
            ),
            condition: head === null
                ? { kind: 'genesis', declarer: 'handler' }
                : { kind: 'in-order', head: head.id },
        },
    };
}

// An invitation's statement: the received request and its
// siblings, the pending membership first, answered 201 with
// the invitation's Location.
function invitationWriteOf(
    received: MessagePair,
    organizationId: Id,
    name: string,
    siblings: readonly [ParentSibling, ...StateSibling[]],
): StateWrite {
    return {
        kind: 'siblings',
        received,
        siblings,
        reader: { sees: 'whole' },
        answer: {
            kind: 'created',
            location: '/organizations/' + organizationId
                + '/invitations/' + name,
        },
    };
}

// The seed's door: the invitation of an address a seeded
// identity holds, and nothing else. No hold, since the
// rehearsal's transaction is the ledger's only writer; no
// ticket, no mail, and no delivery event, since a seed has
// no sender. An address no identity holds is the seed's
// own fault.
export async function postSeedInvitation(
    db: DbAdapter,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    _messagePair: MessagePair | undefined,
    _organization: Id | undefined,
    roles: readonly string[],
    requestAt: string,
    operationId: string,
    received: ReceivedRequest | undefined,
): Promise<unknown> {
    requireWriteStamp(requestAt, operationId);
    requireAdmin(roles, ADMIN_WRITE);
    if (received === undefined) {
        throw new Error('requestId is required');
    }
    const organizationId = param(params, 0);
    const { email, at, expiresAt } = invitationFields(
        payload,
    );
    const holder = await addressHolderOf(db, email);
    if (holder === undefined) {
        throw new Error(
            'a seeded invitation names a seeded identity',
        );
    }
    const name = membershipNameOf(organizationId, holder.id);
    const judged = invitationParentOf(
        name, await readHead(db, name), at, expiresAt,
    );
    if (judged.kind === 'unchanged') {
        return servedHead(judged.head, received.requestId);
    }
    if (judged.kind === 'refused') {
        throw new ApiError(judged.error, HTTP_CONFLICT);
    }
    const memberPiiHead = await db.messagePairs.getHeadPair(
        membershipProfilePathOf(name), PII_DOCUMENT_NAME,
    );
    const answer = await runStateWrite(db, invitationWriteOf(
        await operationPair(
            'POST', actor, requestAt, operationId, received,
            payload, name, 'pending',
            membershipEventFor(organizationId, holder.id, actor),
        ),
        organizationId, name, [
            judged.parent,
            pendingEraMemberPiiSibling(name, email, memberPiiHead),
        ],
    ));
    return answer.response;
}

// Whether the set-password page should ask for a name: the
// person is new, or holds the address by member PII alone. A
// person who holds identity PII is asked none, whatever it
// holds.
function lacksName(holder: AddressHolder | undefined): boolean {
    return holder === undefined || holder.source === 'member-pii';
}

// An invitation's attempts, as a token write's
// (api/authentication.ts): each starts again from its reads.
const MAX_INVITATION_ATTEMPTS = 3;

const INVITATION_CAP_REFUSAL = 'too many invitations to that address';
const INVITATION_CONTENDED = 'the invitation contended; retry';
const ORGANIZATION_CAP_REFUSAL =
    'too many invitation mails from this organization today';
const YOUNG_CAP_REFUSAL = 'new organizations cannot send'
    + ' invitations right now, try again later';
const YOUNG_CAP_LOGGED = 'young organizations mail cap reached';

// The one key of the day all young organizations share.
export const EVERY_YOUNG_ORGANIZATION = 'every young organization';

// One invitation mail, asked of the door's own counter
// (`door`, refused with `doorRefusal`) and then of the
// organization's day: an established organization's own,
// or a young one's and the day all young ones share. The
// age is read first, at the request's own stamp, so the
// ask itself awaits nothing. A refusal counts nothing; the
// shared day's is a 503, since this organization did not
// spend it, and is logged with no address.
async function askInvitationMail(
    db: DbAdapter,
    mail: Mail,
    door: MailAsk,
    doorRefusal: string,
    organizationId: Id,
    requestAt: string,
    requestId: string,
): Promise<void> {
    const { caps } = mail;
    const young = await isYoungOrganization(
        db.messagePairs, organizationId, Date.parse(requestAt),
    );
    const organizationAsks: readonly MailAsk[] = young
        ? [
            { counter: caps.youngOrganization, key: organizationId },
            { counter: caps.youngTotal, key: EVERY_YOUNG_ORGANIZATION },
        ]
        : [{ counter: caps.organization, key: organizationId }];
    const full = fullAsk([door, ...organizationAsks]);
    if (full === undefined) return;
    if (full === door) {
        throw new ApiError(doorRefusal, HTTP_TOO_MANY_REQUESTS);
    }
    if (full.counter === caps.youngTotal) {
        console.warn(YOUNG_CAP_LOGGED, { requestId });
        throw new ApiError(
            YOUNG_CAP_REFUSAL, HTTP_SERVICE_UNAVAILABLE,
        );
    }
    throw new ApiError(
        ORGANIZATION_CAP_REFUSAL, HTTP_TOO_MANY_REQUESTS,
    );
}

// Whether a person signs in with a password today: their
// current password credential's status is `set`, the rule
// a session's credential is judged by
// (isCurrentCredential, api/authentication.ts). No
// password head, a latest one revoked, and a latest one
// of any other status each mean no: the code exchange
// honors none of them. Such a person is mailed a link
// that sets a password, never a notice to sign in.
function holdsLivePassword(
    heads: readonly CredentialHead[],
): boolean {
    const current = currentPasswordCredential(heads);
    return current !== null && current.entity.status === 'set';
}

// A person born at an address no identity holds: the
// identity alone, a handler genesis. Their identity PII is
// their own first statement's, the first password's or
// sign-up's.
export function newPersonSiblings(identityId: Id): StateSibling[] {
    return [{
        method: 'PUT',
        path: canonicalPath(undefined, '/identities/'),
        name: identityId,
        state: { id: identityId, kind: 'person' },
        condition: { kind: 'genesis', declarer: 'handler' },
    }];
}

// The seat's member PII as an invitation writes it: the typed
// address and three empty keys, in order on whatever the
// slot holds, a genesis where it holds no pair.
function pendingEraMemberPiiSibling(
    name: string,
    email: string,
    head: VisiblePair | null,
): StateSibling {
    return {
        method: 'PUT',
        path: membershipProfilePathOf(name),
        name: PII_DOCUMENT_NAME,
        state: {
            ...validateMemberPiiEntity({
                name: '', email, phone: '', bio: '',
            }),
        },
        condition: head === null
            ? { kind: 'genesis', declarer: 'handler' }
            : { kind: 'in-order', head: head.id },
    };
}

// Lands `formed` in one transaction that first takes the
// identity-creation hold and reads again who holds `email`.
// Where that is no longer `holder` (undefined: no one), it
// lands nothing and answers 'diverged', and the caller reads
// again. The body awaits row ops alone; `formed` was formed
// before it.
export function landHoldingAddress(
    backed: ReturnType<typeof backedWrite>,
    email: string,
    holder: Id | undefined,
    formed: FormedStateWrite,
): Promise<WriteAnswer | 'diverged'> {
    return backed.backend.transaction('readwrite', async (tx) => {
        await tx.holdIdentityCreation();
        const view = backed.clientOn(tx);
        const held = await addressHolderOf(view, email);
        if (held?.id !== holder) return 'diverged';
        return landStateWrite(view, formed);
    });
}

// '/invitations/<membership-name>/deliveries/': where an
// invitation's delivery events rest, one document a send.
export function deliveriesPathOf(name: string): string {
    return MEMBERSHIPS_PATH + name + '/' + DELIVERIES_SEGMENT + '/';
}

// One send's outcome: PUT <deliveriesPathOf(name)><id>, a
// handler genesis under an id minted here, { at, outcome }.
// It holds no address, no token, and nothing that says
// whether a ticket rode the mail: a notice goes only to a
// person with a password, so the kind of mail would tell an
// organization admin that an account exists.
export function deliveryEventSibling(
    name: string,
    at: string,
    outcome: MailOutcome['kind'],
): ParentSibling {
    return {
        method: 'PUT',
        path: deliveriesPathOf(name),
        name: generateIdentifier(),
        state: { at, outcome },
        condition: { kind: 'genesis', declarer: 'handler' },
    };
}

// The mail an invitation sends, and its outcome as a
// delivery event in a statement of its own, after whatever
// the request landed first and outside any transaction. A
// ticket rides a set-password link; without one the mail is
// a notice with the sign-in link. `recorded` forms the
// statement that lands the event of the outcome: the event
// alone after an invitation, the received request beside it
// after a Resend. A sender that throws fails the request
// here: no event lands, which reads as not delivered. The
// event's statement rings as the received pair it carries
// names: the membership's organization, its invitee, and
// the actor.
async function deliverInvitation(
    db: DbAdapter,
    mail: Mail,
    email: string,
    ticket: PasswordTicket | undefined,
    asksName: boolean,
    recorded: (outcome: MailOutcome['kind']) => StateWrite,
): Promise<WriteAnswer> {
    const outcome = await mail.sender.postMailMessage(
        ticket === undefined
            ? invitationNoticeMessage(
                email, signInLinkOf(mail.publicOrigin),
            )
            : invitationMessage(email, setPasswordLinkOf(
                mail.publicOrigin, ticket.token, asksName,
            )),
    );
    const delivered = await runStateWrite(
        db, recorded(outcome.kind),
    );
    if (delivered.outcome !== 'land') {
        throw new Error(
            'an invitation delivery event did not land',
        );
    }
    return delivered;
}

// POST /organizations/:id/invitations/ — invite an address,
// { email, at, expiresAt }. An organization admin's.
//
// The gate comes first, on the request alone and before any
// read: the tier, then the body, whose address is
// normalized and must be a mailbox (400).
//
// Each attempt then reads who holds the address, and where
// no identity does, mints the id of a new one. Either way
// it reads the same things next. The membership is judged
// as it always was: a pending one is served again (no
// statement, no mail, no count) and a refused transition
// is 409. A ticket rides where the person has no live
// password, as a new one has none.
//
// The counters are asked once, by the first attempt that
// reaches them: the address's in the path organization,
// then the organization's day, or for a young one its own
// day and the day all young ones share. Past the address's
// or the organization's own the answer is 429, past the
// shared one 503, each with nothing landed and nothing
// counted.
//
// ONE statement lands, in a transaction that first takes
// the identity-creation hold and reads again who holds the
// address:
//   the received pair, asked for by the organization admin;
//   the pending membership, the parent the 201 answers;
//   the seat's member PII, pending-era: the typed address
//     and three empty keys, in order on whatever its slot
//     holds;
//   for a new address, the identity, a handler genesis, and
//     no identity PII;
//   the ticket, where one rides, which expires with the
//     invitation or fourteen days after the request,
//     whichever is earlier (invitationTicketExpiry).
// An attempt whose second read differs from its first lands
// nothing and starts again, as does one whose statement
// finds the membership head moved since its read: three
// attempts, then 409. So two invitations of one new address
// make one identity, and the second attaches to it; and a
// double submit is served the first one's invitation on
// every path.
//
// The mail goes after the commit (deliverInvitation). The
// answer is the statement's, the same whichever way the
// address was read.
export async function postOrganizationInvitation(
    db: DbAdapter,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    _messagePair: MessagePair | undefined,
    _organization: Id | undefined,
    roles: readonly string[],
    requestAt: string,
    operationId: string,
    received: ReceivedRequest | undefined,
    mail: Mail | undefined,
): Promise<unknown> {
    requireWriteStamp(requestAt, operationId);
    requireAdmin(roles, ADMIN_WRITE);
    if (received === undefined) {
        throw new Error('requestId is required');
    }
    const organizationId = param(params, 0);
    const { email, at, expiresAt } = invitationFields(
        payload,
    );
    if (mail === undefined) throw new Error(NO_MAIL);
    const backed = backedWrite(db);
    let counted = false;
    for (
        let attempt = 0;
        attempt < MAX_INVITATION_ATTEMPTS;
        attempt++
    ) {
        const holder = await addressHolderOf(db, email);
        // An address no one holds names a new identity, read
        // as any other: no membership and no credential.
        const identityId = holder === undefined
            ? generateIdentifier()
            : holder.id;
        const name = membershipNameOf(organizationId, identityId);
        const judged = invitationParentOf(
            name, await readHead(db, name), at, expiresAt,
        );
        if (judged.kind === 'unchanged') {
            return servedHead(judged.head, received.requestId);
        }
        if (judged.kind === 'refused') {
            throw new ApiError(judged.error, HTTP_CONFLICT);
        }
        const memberPiiHead = await db.messagePairs.getHeadPair(
            membershipProfilePathOf(name), PII_DOCUMENT_NAME,
        );
        const ticketRides = !holdsLivePassword(
            await deriveCredentialHeadsFor(db, identityId),
        );
        if (!counted) {
            await askInvitationMail(
                db, mail,
                {
                    counter: mail.caps.invitation,
                    key: organizationId + ' ' + email,
                },
                INVITATION_CAP_REFUSAL,
                organizationId, requestAt, received.requestId,
            );
            counted = true;
        }
        const ticket = ticketRides
            ? await mintPasswordTicket()
            : undefined;
        const receivedPair = await operationPair(
            'POST', actor, requestAt, operationId, received,
            payload, name, 'pending',
            membershipEventFor(organizationId, identityId, actor),
        );
        const formed = await formStateWrite(invitationWriteOf(
            receivedPair, organizationId, name, [
                judged.parent,
                pendingEraMemberPiiSibling(name, email, memberPiiHead),
                ...(holder === undefined
                    ? newPersonSiblings(identityId)
                    : []),
                ...(ticket === undefined
                    ? []
                    : [passwordTicketSibling(
                        ticket.name,
                        identityId,
                        invitationTicketExpiry(expiresAt, requestAt),
                    )]),
            ],
        ));
        const answer = await landHoldingAddress(
            backed, email, holder?.id, formed,
        );
        // A stale or refused statement met a membership head
        // or a member PII head that moved since the read; its
        // other rows are geneses at ids minted here. So it
        // diverged too: the next attempt reads those heads
        // and is served the membership's, answers its
        // transition's refusal, or lands in order on the
        // member PII's.
        if (
            answer === 'diverged'
            || answer.outcome === 'stale'
            || answer.outcome === 'refused'
        ) {
            continue;
        }
        if (answer.outcome === 'land') {
            await deliverInvitation(
                db, mail, email, ticket, lacksName(holder),
                (outcome) => ({
                    kind: 'events',
                    context: receivedPair,
                    siblings: [deliveryEventSibling(
                        name, requestAt, outcome,
                    )],
                }),
            );
        }
        return answer.response;
    }
    throw new ApiError(INVITATION_CONTENDED, HTTP_CONFLICT);
}

const RESEND_KEYS: readonly string[] = ['at'];
const RESEND_CAP_REFUSAL = 'too many resends of that invitation';

// The Resend body: its moment, and nothing else.
function validateResendBody(body: Record<string, unknown>): void {
    assertOnlyKeys(body, RESEND_KEYS, 'Resend');
    validateTimestampField(body, 'at', 'Resend');
}

// Whether the If-Match names the head read: a list holds when
// any tag it names is that head's (RFC 9110 §13.1.1). The
// route's conditional is in-order, so the gate has answered
// 428 for none and 400 for a malformed one.
function latchHolds(
    received: ReceivedRequest,
    head: VisiblePair,
): boolean {
    const tags = matchTags(received);
    if (tags === undefined) {
        throw new Error('the gate admitted a Resend with no If-Match');
    }
    return tags.includes(head.id);
}

// The address a pending seat's member PII holds: the `email`
// of the pending-era document an invitation writes, a PUT
// whose `name`, `phone`, and `bio` are '' and whose `email`
// is not. An empty slot, a tombstone, a member's document,
// and a stored body the gate refuses hold none, and each is
// the store's fault, as storedTicketOf's is: an Error, so
// the request is a 500. A ValidationError would answer 400
// with its words on the wire. The Error names the seat and
// repeats nothing the pair holds.
function pendingEraAddressOf(
    head: VisiblePair | null,
    membership: string,
): string {
    if (head !== null && head.method === 'PUT') {
        const body = bodyOf(head.response);
        try {
            const { name, email, phone, bio } =
                validateMemberPiiEntity(body);
            if (
                name === '' && phone === '' && bio === ''
                && email !== ''
            ) {
                return email;
            }
        } catch (fault) {
            if (!(fault instanceof ValidationError)) throw fault;
        }
    }
    throw new Error(
        'a pending invitation holds no pending-era member PII: '
            + membership,
    );
}

// POST /organizations/:id/invitations/:membership-id/deliveries/
// — Resend, { at }. An organization admin's.
//
// The tier and the body come first, before any read; the
// gate has fenced the path and its membership name. Then
// the seat's member PII is read, and the invitation's head
// after it, and the seat is judged on that later read (L1):
// none here is 404; one not pending, or expired by the
// request's moment, is 409. An If-Match naming another head
// is 412; the 404 and the 409s answer first, as RFC 9110
// §13.2.1 has a server ignore a precondition then.
//
// The address is the pending seat's member PII's, which a
// pending seat always holds: a seat whose document is not
// the pending-era one under the tag named is the store's
// fault, an Error before anything is counted or sent. No
// identity PII is read, so nothing answered tells whether
// the invitee erased their details (K1).
//
// The invitee's credential heads are read next, on every
// path, and choose the mail and the hint: no live password,
// a ticket that expires with the invitation or fourteen days
// after the Resend, whichever is earlier; one, the sign-in
// notice. The link asks for a name where no password
// credential was ever written. Then
// the counters are asked once: the invitation's, then the
// organization's day, or for a young one its own day and
// the day all young ones share. Past the invitation's or
// the organization's own the answer is 429, past the shared
// one 503, with nothing counted. Nothing before them spends
// them.
//
// A ticket lands alone, in a statement before the send, so
// the link mailed is live; earlier tickets stand to their
// own expiry. Its mint rings nobody, as forgot password's
// does, so no stream hears whether the invitee holds a live
// password. Then the send (deliverInvitation), then ONE
// statement: the received request and its delivery event,
// the parent the 201 answers, and the Resend's one ring. Its
// Location is the event's id, which resolves against the
// Resend's own target; no GET serves that URL.
export async function postInvitationDelivery(
    db: DbAdapter,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    _messagePair: MessagePair | undefined,
    _organization: Id | undefined,
    roles: readonly string[],
    requestAt: string,
    operationId: string,
    received: ReceivedRequest | undefined,
    mail: Mail | undefined,
): Promise<unknown> {
    requireWriteStamp(requestAt, operationId);
    requireAdmin(roles, ADMIN_WRITE);
    if (received === undefined) {
        throw new Error('requestId is required');
    }
    validateResendBody(payload);
    if (mail === undefined) throw new Error(NO_MAIL);
    const name = membershipName(params);
    const { organizationId, identityId } = parsedName(name);
    const memberPiiHead = await db.messagePairs.getHeadPair(
        membershipProfilePathOf(name), PII_DOCUMENT_NAME,
    );
    const head = await readHead(db, name);
    if (head === null) miss(name);
    const invitation = membershipOfHead(head);
    if (invitation.state !== 'pending') {
        throw new ApiError(
            'the invitation is ' + invitation.state + ', not pending',
            HTTP_CONFLICT,
        );
    }
    if (invitationExpiredAt(invitation.expires_at, requestAt)) {
        throw new ApiError(
            'the invitation expired at ' + invitation.expires_at,
            HTTP_CONFLICT,
        );
    }
    if (!latchHolds(received, head)) {
        return staleIfMatchRefusal(MEMBERSHIPS_PATH + name);
    }
    const email = pendingEraAddressOf(memberPiiHead, name);
    const heads = await deriveCredentialHeadsFor(db, identityId);
    // The seat's address is the invitee's own, so a ticket may
    // be mailed to it. No door moves an identity PII address
    // (ADDRESS_FROZEN): a live identity PII holds the address
    // its holder was found by, which the invitation wrote to
    // the seat, or none. A person whose identity PII was never
    // written holds no other address. And a ticket for a person
    // whose identity PII is a tombstone, or holds no address,
    // is refused at its verdict (judgePasswordTicket).
    const ticketRides = !holdsLivePassword(heads);
    const asksName = latestPasswordCredential(heads) === null;
    await askInvitationMail(
        db, mail, { counter: mail.caps.resend, key: name },
        RESEND_CAP_REFUSAL,
        organizationId, requestAt, received.requestId,
    );
    const receivedPair = await operationPair(
        'POST', actor, requestAt, operationId, received,
        payload, name, DELIVERIES_SEGMENT,
        membershipEventFor(organizationId, identityId, actor),
    );
    const ticket = ticketRides
        ? await mintPasswordTicket()
        : undefined;
    if (ticket !== undefined) {
        // A ticket's mint rings nobody, as forgot password's
        // does: the delivery event is the Resend's one ring.
        const minted = await runStateWrite(db, {
            kind: 'events',
            context: {
                operationId: receivedPair.operationId,
                requestId: receivedPair.requestId,
                requesterIdentityId: receivedPair.requesterIdentityId,
                requestAt: receivedPair.requestAt,
                event: EVENT_FOR_NOBODY,
            },
            siblings: [passwordTicketSibling(
                ticket.name,
                identityId,
                invitationTicketExpiry(
                    invitation.expires_at, requestAt,
                ),
            )],
        });
        if (minted.outcome !== 'land') {
            throw new Error('a resent invitation\'s ticket did not land');
        }
    }
    const answer = await deliverInvitation(
        db, mail, email, ticket, asksName,
        (outcome) => {
            const event = deliveryEventSibling(
                name, requestAt, outcome,
            );
            return {
                kind: 'siblings',
                received: receivedPair,
                siblings: [event],
                reader: { sees: 'whole' },
                answer: { kind: 'created', location: event.name },
            };
        },
    );
    return answer.response;
}

// POST /organizations/:id/memberships/ — one accepted
// member of any kind; the handler declares the membership
// and its member's geneses in one statement.
export async function postOrganizationMembership(
    db: DbAdapter,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    _messagePair: MessagePair | undefined,
    _organization: Id | undefined,
    roles: readonly string[],
    requestAt: string,
    operationId: string,
    received?: ReceivedRequest,
): Promise<unknown> {
    requireWriteStamp(requestAt, operationId);
    requireAdmin(roles, ADMIN_WRITE);
    if (received === undefined) {
        throw new Error('requestId is required');
    }
    const organizationId = param(params, 0);
    const created = validateMembershipCreateBody(payload);
    // The system identity authors the seed and holds no
    // seat. The statement's own identity genesis would
    // collide with the seed's document; the rule answers
    // first, so the refusal names it and depends on no
    // seed.
    if (created.id === SYSTEM_MEMBER_ID) {
        throw new ApiError(SYSTEM_SEAT_REFUSAL, HTTP_CONFLICT);
    }
    const name = membershipNameOf(
        organizationId, created.id,
    );
    const receivedPair = await formWriteMessagePair({
        method: 'POST',
        pathname: received.target,
        routePattern: MEMBERSHIP_CREATE_PATTERN,
        routeSegments: MEMBERSHIP_CREATE_SEGMENTS,
        pathSegments: [
            'organizations', organizationId,
            'memberships', '',
        ],
        headerFields: received.headerFields,
        body: payload,
        bodyBytes: received.bodyBytes,
        requesterIdentityId: actor,
        requestAt,
        organization: undefined,
        event: membershipEventFor(
            organizationId, created.id, actor,
        ),
        responseBody: undefined,
        operationId,
        requestId: received.requestId,
    });
    const answer = await runStateWrite(db, {
        kind: 'siblings',
        received: receivedPair,
        siblings: [
            {
                method: 'PUT',
                path: MEMBERSHIPS_PATH,
                name,
                state: storedMembership({
                    id: name,
                    organization_id: organizationId,
                    identity_id: created.id,
                    type: created.membership.type,
                    state: 'accepted',
                    at: created.membership.at,
                }),
                condition: {
                    kind: 'genesis',
                    declarer: 'handler',
                },
            },
            ...memberGeneses(organizationId, created),
        ],
        reader: { sees: 'whole' },
        answer: {
            kind: 'created',
            location: '/organizations/'
                + organizationId
                + '/invitations/' + name,
        },
    });
    return answer.response;
}

// The identity and the member document: the two geneses
// beside the membership, one pair per kind. An AI's or a
// service's document is the organization-scoped document
// its family's PUT edits. A person joins by invitation.
function memberGeneses(
    organizationId: Id,
    created: MembershipCreate,
): StateSibling[] {
    const genesis: SiblingCondition = {
        kind: 'genesis',
        declarer: 'handler',
    };
    const identities = canonicalPath(
        undefined, '/identities/',
    );
    switch (created.kind) {
        case 'ai':
            return [
                {
                    method: 'PUT',
                    path: identities,
                    name: created.id,
                    state: { id: created.id, kind: 'service' },
                    condition: genesis,
                },
                {
                    method: 'PUT',
                    path: canonicalPath(
                        organizationId, '/ai-agents/',
                    ),
                    name: created.id,
                    state: { id: created.id, ...created.ai },
                    condition: genesis,
                },
            ];
        case 'service':
            return [
                {
                    method: 'PUT',
                    path: identities,
                    name: created.id,
                    state: { id: created.id, kind: 'service' },
                    condition: genesis,
                },
                {
                    method: 'PUT',
                    path: canonicalPath(
                        organizationId, '/services/',
                    ),
                    name: created.id,
                    state: {
                        id: created.id,
                        ...created.service,
                    },
                    condition: genesis,
                },
            ];
        default: {
            const unreachable: never = created;
            return unreachable;
        }
    }
}

async function putMembership(
    db: DbAdapter,
    actorKind: MembershipActor,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    roles: readonly string[],
    requestAt: string,
    operationId: string,
    received: ReceivedRequest | undefined,
): Promise<Response> {
    requireWriteStamp(requestAt, operationId);
    const request = validateMembershipRequest(payload, actorKind);
    const name = membershipName(params);
    const parsed = parsedName(name);
    if (received === undefined) {
        throw new Error('requestId is required');
    }
    const event = membershipEventFor(
        parsed.organizationId, parsed.identityId, actor,
    );
    if (actorKind === 'invitee') {
        requireInvitee(
            actor, parsed.identityId, request.state,
        );
    } else {
        requireAdmin(roles, ADMIN_WRITE);
    }
    const head = await readHead(db, name);
    if (head === null) miss(name);
    // A tag that names another head stores nothing, once
    // the actor rule has passed.
    if (!latchAgrees(received, head)) {
        const stale = await landMembership(
            db, 'PUT', actor, requestAt, operationId,
            received, payload, name, request.state,
            bodyOf(head.response),
            staleCondition(received, head),
            [],
            { kind: 'parent' },
            event,
        );
        return stale.response;
    }
    const from = membershipOfHead(head);
    // Pending belongs to the email POST. An item PUT
    // must not mint one.
    if (request.state === 'pending') {
        throw new ApiError(
            'no transition from ' + from.state
                + ' to pending for the ' + actorKind,
            HTTP_CONFLICT,
        );
    }
    if (
        from.state === 'pending'
        && request.state === 'accepted'
        && invitationExpiredAt(from.expires_at, requestAt)
    ) {
        throw new ApiError(
            'the invitation expired at ' + from.expires_at,
            HTTP_CONFLICT,
        );
    }
    const outcome = membershipTransition(
        actorKind, parsed, from, request,
    );
    if (outcome.kind === 'refused') {
        throw new ApiError(outcome.error, HTTP_CONFLICT);
    }
    if (outcome.kind === 'unchanged') {
        return servedHead(head, received.requestId);
    }
    const next = settledMembership(outcome.next);
    // The system identity authors the seed and holds no
    // seat in any organization. A reinstatement or a retype
    // to accepted is a conflict, refused before the
    // identity read. A removal stays open, so such a seat
    // can be cleared.
    if (
        next.state === 'accepted'
        && parsed.identityId === SYSTEM_MEMBER_ID
    ) {
        throw new ApiError(SYSTEM_SEAT_REFUSAL, HTTP_CONFLICT);
    }
    // An identity that signs in by client credentials is
    // never an organization admin (spec decision 11), by
    // reinstatement or by retype.
    const identityKind = await deriveIdentityKind(
        db, parsed.identityId,
    );
    if (next.type === 'admin' && identityKind === 'service') {
        throw new ApiError(SERVICE_ADMIN_REFUSAL, HTTP_CONFLICT);
    }
    await refuseLastAdmin(db, from, next);
    const condition: SiblingCondition = {
        kind: 'in-order', head: head.id,
    };
    const later = request.pii === undefined
        ? []
        : [await acceptedMemberPiiSibling(db, name, request.pii)];
    const answer = await landMembership(
        db, 'PUT', actor, requestAt, operationId,
        received, payload, name, request.state,
        storedMembership(next), condition, later,
        { kind: 'parent' },
        event,
    );
    return answer.response;
}

// The member's document an accept lands, in order on the
// pending-era document its invitation wrote. A pending seat
// whose slot holds none, or a removed one, is the store's
// fault.
async function acceptedMemberPiiSibling(
    db: DbAdapter,
    name: string,
    pii: MemberPiiBody,
): Promise<StateSibling> {
    const path = membershipProfilePathOf(name);
    const head = await db.messagePairs.getHeadPair(
        path, PII_DOCUMENT_NAME,
    );
    if (head === null || head.method === 'DELETE') {
        throw new Error(
            'a pending seat holds no live member PII: ' + name,
        );
    }
    return {
        method: 'PUT',
        path,
        name: PII_DOCUMENT_NAME,
        state: { ...pii },
        condition: { kind: 'in-order', head: head.id },
    };
}

// PUT /identities/:id/invitations/:membership-id
export async function putInvitationOnIdentityNest(
    db: DbAdapter,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    _messagePair: MessagePair | undefined,
    _organization: Id | undefined,
    roles: readonly string[],
    requestAt: string,
    operationId: string,
    received?: ReceivedRequest,
): Promise<unknown> {
    return putMembership(
        db, 'invitee', params, payload, actor, roles,
        requestAt, operationId, received,
    );
}

// A seed supplies the membership document it formed. The
// live route does not: it is exempt from pair wiring and
// forms the operation and the document itself. The
// supplied document is the one row.
async function writeSuppliedMembership(
    db: DbAdapter,
    messagePair: MessagePair,
): Promise<void> {
    if (
        messagePair.path !== MEMBERSHIPS_PATH
        || messagePair.method !== 'PUT'
    ) {
        throw new Error(
            'a supplied membership is a PUT at '
            + MEMBERSHIPS_PATH,
        );
    }
    const next = validateMembershipBody(
        bodyOf(messagePair.responseMessage),
    );
    if (next.id !== messagePair.name) {
        throw new Error(
            'a supplied membership name disagrees'
            + ' with its body',
        );
    }
    await runWrite(
        db, attemptFor([messagePair]), [messagePair],
    );
}

// PUT /organizations/:id/invitations/:membership-id
export async function putInvitationOnOrganizationNest(
    db: DbAdapter,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair | undefined,
    _organization: Id | undefined,
    roles: readonly string[],
    requestAt: string,
    operationId: string,
    received?: ReceivedRequest,
): Promise<unknown> {
    if (messagePair !== undefined) {
        await writeSuppliedMembership(db, messagePair);
        return;
    }
    return putMembership(
        db, 'admin', params, payload, actor, roles,
        requestAt, operationId, received,
    );
}
