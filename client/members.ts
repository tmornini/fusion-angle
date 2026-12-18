import type {
    Id,
    MemberId,
    MemberEntity,
    MembershipProfileEntity,
    MembershipProfile,
    IdentityPiiEntity,
    MemberPii,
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
import { getMemberPii } from './identities.ts';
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

export function seatedHumanParent(
    id: MemberId,
): MemberEntity {
    return { id, type: 'human' };
}

// The roster serves in write order; the members page and
// the palette's featured six read memberships in grant
// order: at, then identity. Each profile is the one the
// roster joined; a seat it joined none to reads absent.
export function buildHumanMemberMap(
    memberships: readonly HttpMessage<MembershipReadEntity>[],
): Map<MemberId, HumanMember> {
    const map = new Map<MemberId, HumanMember>();
    const granted = memberships.toSorted(byAtThenIdentity);
    for (const membership of granted) {
        const { identity_id: identityId, profile } =
            membership.body().toValue();
        map.set(
            identityId,
            new HumanMember(
                seatedHumanParent(identityId),
                profile === undefined
                    ? { present: false }
                    : { present: true, ...profile },
                { deleted: true },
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

// The human seats as members, in grant order, each with its
// PII: read where the seat's read says it is held, and
// absent, never asked for, where it says it is not. Every
// roster (members, designer, workbox, ideas) names its
// people through this.
export async function getSeatedHumanMembers(
    ctx: RequestContext,
    seats: readonly HttpMessage<MembershipReadEntity>[],
): Promise<Map<MemberId, HumanMember>> {
    const pii = new Map(await Promise.all(seats.map(
        async (seat) => {
            const { identity_id: id, identity_pii: presence } =
                seat.body().toValue();
            return [
                id, await getMemberPii(ctx, id, presence),
            ] as const;
        },
    )));
    return new Map([...buildHumanMemberMap(seats)].map(
        ([id, member]) => [
            id,
            new HumanMember(
                seatedHumanParent(id),
                member.profile(),
                pii.get(id)!,
                member.membership,
            ),
        ],
    ));
}

export async function getHumanMemberMap(
    ctx: RequestContext,
): Promise<Map<MemberId, HumanMember>> {
    const memberships = await ctx.GETCollection<
        MembershipReadEntity
    >(acceptedMemberships(ctx));
    return getSeatedHumanMembers(
        ctx, memberships.filter(isHumanSeat),
    );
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

// A human member's detail, with the latch its profile save
// sends.
export type HumanMemberDetail = {
    readonly member: HumanMember;
    readonly profileLatch: Latch;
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
    const [held, pii] = await Promise.all([
        getMembershipProfile(ctx, id),
        getMemberPii(ctx, id, body.identity_pii),
    ]);
    return {
        member: new HumanMember(
            seatedHumanParent(id),
            held.profile,
            pii,
            membership,
        ),
        profileLatch: held.latch,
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

// A PII save latches the held PII, and goes unlatched when
// the member had none (a singleton's first write). The
// address is frozen at the PII PUT, so the save sends back
// the address it holds, or '' where it holds none; no caller
// can name another.
export async function putMemberPii(
    ctx: RequestContext,
    id: string,
    pii: {
        readonly current: MemberPii;
        readonly body: Omit<IdentityPiiEntity, 'id' | 'email'>;
    },
): Promise<HttpMessage<IdentityPiiEntity>> {
    const saved = await ctx.PUT<IdentityPiiEntity>(
        `identities/${id}/pii`,
        {
            ...pii.body,
            email: pii.current.deleted ? '' : pii.current.email,
        },
        pii.current.deleted ? undefined : [pii.current.message],
    );
    notifyHumanMemberChanges();
    return saved;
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
