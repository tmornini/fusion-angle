import type {
    Id,
    MemberId,
    MemberEntity,
    MembershipProfileEntity,
    MembershipProfile,
    MemberPii,
    MemberPiiBody,
    MembershipEntity,
    MembershipReadEntity,
    SeatedMember,
} from '../shared/types.ts';
import {
    HumanMember,
    nowUtc,
} from '../shared/types.ts';
import type {
    Latch,
    RequestContext,
} from './request-context.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import { byAtThenIdAscending } from '../shared/identifier.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    notifyAIMemberChanges,
    notifyHumanMemberChanges,
    notifyMembershipChanges,
    notifyServiceMemberChanges,
} from './membership-changes.ts';
export {
    subscribeHumanMemberChanges,
} from './membership-changes.ts';
import {
    RequestError,
    HTTP_GONE,
    HTTP_NOT_FOUND,
} from '../shared/http-errors.ts';

export type HumanMemberDraft =
    Omit<MembershipProfileEntity, 'id'>
    & {
        name: string;
        email: string;
        phone: string;
        bio: string;
    };

function sessionOrganization(
    ctx: RequestContext,
): string | undefined {
    return ctx.identity.organization
        ?? ctx.identity.organizations?.[0];
}

export function requireOrganization(ctx: RequestContext): string {
    const organization = sessionOrganization(ctx);
    if (organization === undefined) {
        throw new Error(
            'no organization on the session for memberships',
        );
    }
    return organization;
}

export function acceptedMemberships(ctx: RequestContext): string {
    return 'organizations/' + requireOrganization(ctx)
        + '/memberships/?state=accepted';
}

function membershipItem(
    ctx: RequestContext,
    identityId: string,
): string {
    const organization = requireOrganization(ctx);
    return 'organizations/' + organization
        + '/invitations/'
        + membershipNameOf(organization, identityId);
}

function membershipProfileItem(
    ctx: RequestContext,
    identityId: string,
): string {
    return membershipItem(ctx, identityId) + '/profile';
}

function memberPiiItem(
    ctx: RequestContext,
    identityId: string,
): string {
    return membershipItem(ctx, identityId) + '/pii';
}

function byAtThenIdentity(
    a: HttpMessage<MembershipEntity>,
    b: HttpMessage<MembershipEntity>,
): number {
    const left = a.body().toValue();
    const right = b.body().toValue();
    return byAtThenIdAscending(
        { at: left.at, id: left.identity_id },
        { at: right.at, id: right.identity_id },
    );
}

// A seat's member PII as the roster joined it: whole, or
// absent where it joined none.
export function memberPiiOf(pii: MemberPiiBody | undefined): MemberPii {
    return pii === undefined
        ? { present: false }
        : { present: true, ...pii };
}

export function seatedHumanParent(
    id: MemberId,
): MemberEntity {
    return { id, type: 'human' };
}

// The human seats as members. The roster serves in write
// order; the members page and the palette's featured six
// read memberships in grant order: at, then identity. Each
// profile and each member PII is the one the roster joined;
// a seat it joined none to reads absent. Every roster
// (members, designer, workbox, ideas) names its people
// through this, and sends no PII request.
export function buildHumanMemberMap(
    memberships: readonly HttpMessage<MembershipReadEntity>[],
): Map<MemberId, HumanMember> {
    const map = new Map<MemberId, HumanMember>();
    const granted = memberships.toSorted(byAtThenIdentity);
    for (const membership of granted) {
        const { identity_id: identityId, profile, pii } =
            membership.body().toValue();
        map.set(
            identityId,
            new HumanMember(
                seatedHumanParent(identityId),
                profile === undefined
                    ? { present: false }
                    : { present: true, ...profile },
                memberPiiOf(pii),
                membership,
            ),
        );
    }
    return map;
}

// The one member-kind rule: a member is human if and only
// if its identity's kind is 'person', which a membership
// read carries.
export function isHumanSeat(
    seat: HttpMessage<MembershipReadEntity>,
): boolean {
    return seat.body().toValue().identity_kind === 'person';
}

export async function getHumanMemberMap(
    ctx: RequestContext,
): Promise<Map<MemberId, HumanMember>> {
    const memberships = await ctx.GETCollection<
        MembershipReadEntity
    >(acceptedMemberships(ctx));
    return buildHumanMemberMap(memberships.filter(isHumanSeat));
}

export async function getCurrentHumanMember(
    ctx: RequestContext,
): Promise<{ id: string }> {
    return { id: ctx.identity.id };
}

const TOP_HUMAN_MEMBER_COUNT = 6;

export async function getHumanMembers(
    ctx: RequestContext,
): Promise<HumanMember[]> {
    const memberMap = await getHumanMemberMap(ctx);
    return Array.from(memberMap.values());
}

export function featuredHumanMembers(
    members: HumanMember[],
): HumanMember[] {
    return members
        .filter(member => member.department().present)
        .slice(0, TOP_HUMAN_MEMBER_COUNT);
}

// A membership's profile with the latch a save over it
// sends: the read it came from, or a create where the read
// found none, never written (404) or removed (410).
type HeldMembershipProfile = {
    readonly profile: MembershipProfile;
    readonly latch: Latch;
};

async function getMembershipProfile(
    ctx: RequestContext,
    identityId: Id,
): Promise<HeldMembershipProfile> {
    let read: HttpMessage<MembershipProfileEntity>;
    try {
        read = await ctx.GET<MembershipProfileEntity>(
            membershipProfileItem(ctx, identityId),
        );
    } catch (err) {
        if (
            err instanceof RequestError
            && (err.status === HTTP_NOT_FOUND
                || err.status === HTTP_GONE)
        ) {
            return { profile: { present: false }, latch: 'creates' };
        }
        throw err;
    }
    const { id: _id, ...profile } = read.body().toValue();
    return { profile: { present: true, ...profile }, latch: [read] };
}

// A seat's member PII with the latch a save over it sends:
// the read it came from, or a create where the read found
// none, never written (404) or removed (410).
type HeldMemberPii = {
    readonly pii: MemberPii;
    readonly latch: Latch;
};

export async function getSeatMemberPii(
    ctx: RequestContext,
    identityId: Id,
): Promise<HeldMemberPii> {
    let read: HttpMessage<MemberPiiBody>;
    try {
        read = await ctx.GET<MemberPiiBody>(
            memberPiiItem(ctx, identityId),
        );
    } catch (err) {
        if (
            err instanceof RequestError
            && (err.status === HTTP_NOT_FOUND
                || err.status === HTTP_GONE)
        ) {
            return { pii: { present: false }, latch: 'creates' };
        }
        throw err;
    }
    return {
        pii: { present: true, ...read.body().toValue() },
        latch: [read],
    };
}

// A human member's detail, with the latches its profile
// save and its member PII save send.
export type HumanMemberDetail = {
    readonly member: HumanMember;
    readonly profileLatch: Latch;
    readonly piiLatch: Latch;
};

export async function getHumanMember(
    ctx: RequestContext,
    id: string,
): Promise<HumanMemberDetail | null> {
    let membership: HttpMessage<MembershipReadEntity>;
    try {
        membership = await ctx.GET<MembershipReadEntity>(
            membershipItem(ctx, id),
        );
    } catch (err) {
        if (
            err instanceof RequestError
            && err.status === HTTP_NOT_FOUND
        ) {
            return null;
        }
        throw err;
    }
    const body = membership.body().toValue();
    if (body.state !== 'accepted' || !isHumanSeat(membership)) {
        return null;
    }
    const [held, heldPii] = await Promise.all([
        getMembershipProfile(ctx, id),
        getSeatMemberPii(ctx, id),
    ]);
    return {
        member: new HumanMember(
            seatedHumanParent(id),
            held.profile,
            heldPii.pii,
            membership,
        ),
        profileLatch: held.latch,
        piiLatch: heldPii.latch,
    };
}

// A profile save sends the latch of the read, or of the
// save, it was formed from: the head it replaces, or a
// create where the read found none. It answers the head it
// landed, which the next save from the same page latches.
export async function putMembershipProfile(
    ctx: RequestContext,
    id: string,
    profile: {
        readonly latch: Latch;
        readonly body: Omit<MembershipProfileEntity, 'id'>;
    },
): Promise<HttpMessage<MembershipProfileEntity>> {
    const saved = await ctx.PUT<MembershipProfileEntity>(
        membershipProfileItem(ctx, id),
        { ...profile.body },
        profile.latch,
    );
    notifyHumanMemberChanges();
    return saved;
}

// A member PII save on the organization's door sends the
// latch of the read, or of the save, it was formed from:
// the head it replaces, or a create where the read found
// none. It answers the head it landed, which the next save
// from the same page latches.
export async function putMemberPii(
    ctx: RequestContext,
    id: string,
    pii: {
        readonly latch: Latch;
        readonly body: MemberPiiBody;
    },
): Promise<HttpMessage<MemberPiiBody>> {
    const saved = await ctx.PUT<MemberPiiBody>(
        memberPiiItem(ctx, id),
        { ...pii.body },
        pii.latch,
    );
    notifyHumanMemberChanges();
    return saved;
}

// A member PII removal on the organization's door names the
// head it removes: the read, or the save, it was formed
// from. Only a document that stands is removed, so the
// latch is never a create.
export async function deleteMemberPii(
    ctx: RequestContext,
    id: Id,
    latch: Exclude<Latch, 'creates'>,
): Promise<void> {
    await ctx.DELETE(memberPiiItem(ctx, id), latch);
    notifyHumanMemberChanges();
}

// The membership PUT that ends the seat — the identity
// and the member's document survive. The API refuses the
// last admin (409); the page mirrors that guard through
// getAdminSeatIds rather than discovering it here. The
// removal names the membership the member was read
// through, then rings the member's own kind; the
// membership bell already carries the human channel.
export async function postMembershipRemoval(
    ctx: RequestContext,
    member: SeatedMember,
): Promise<void> {
    await ctx.PUT(
        membershipItem(ctx, member.idForLink()),
        { state: 'removed', at: nowUtc() },
        [member.membership],
    );
    notifyMembershipChanges();
    if (member.kind === 'ai') notifyAIMemberChanges();
    if (member.kind === 'service') notifyServiceMemberChanges();
}

export async function getAdminSeatIds(
    ctx: RequestContext,
): Promise<MemberId[]> {
    const memberships = (
        await ctx.GETCollection<MembershipEntity>(
            acceptedMemberships(ctx),
        )
    ).map((m) => m.body().toValue());
    return memberships
        .filter(membership => membership.type === 'admin')
        .map(membership => membership.identity_id);
}
