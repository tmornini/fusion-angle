import type {
    HumanMember,
    MemberId,
    MemberPii,
    Member,
    MembershipEntity,
    MembershipReadEntity,
    AIAgentEntity,
    ServiceEntity,
} from '../shared/types.ts';
import {
    SystemMember,
    FormerMember,
    SYSTEM_MEMBER_ID,
} from '../shared/types.ts';
import type { RequestContext } from './request-context.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    acceptedMemberships,
    buildHumanMemberMap,
    isHumanSeat,
    requireOrganization,
} from './members.ts';
import {
    buildAIAgentMap,
} from './ai-members.ts';
import { buildServiceMembers } from './service-members.ts';

function getSystemMembers(): SystemMember[] {
    return [
        new SystemMember(
            {
                id: SYSTEM_MEMBER_ID,
                type: 'system',
            },
        ),
    ];
}

export async function getMembers(
    ctx: RequestContext,
): Promise<Member[]> {
    const organization = ctx.identity.organization
        ?? ctx.identity.organizations?.[0];
    const [memberships, agents, services] = await Promise.all([
        organization === undefined
            ? Promise.resolve(
                [] as HttpMessage<MembershipReadEntity>[],
            )
            : ctx.GETCollection<MembershipReadEntity>(
                acceptedMemberships(ctx),
            ),
        organization === undefined
            ? Promise.resolve([] as AIAgentEntity[])
            : ctx.GETCollection<AIAgentEntity>(
                'organizations/' + organization
                    + '/ai-agents/',
            ).then(parts => parts.map((m) => m.body().toValue())),
        organization === undefined
            ? Promise.resolve([] as ServiceEntity[])
            : ctx.GETCollection<ServiceEntity>(
                'organizations/' + organization
                    + '/services/',
            ).then(parts => parts.map((m) => m.body().toValue())),
    ]);
    const humans = buildHumanMemberMap(
        memberships.filter(isHumanSeat),
    );
    const ais = buildAIAgentMap(agents, memberships);
    const serviceMembers = buildServiceMembers(
        services, memberships,
    );
    return [
        ...humans.values(),
        ...ais.values(),
        ...serviceMembers,
    ];
}

// Removed memberships for this organization, resolved
// beside the live roster so an author who has left still
// names. A flat session with no organization has none.
export async function getFormerMembers(
    ctx: RequestContext,
): Promise<FormerMember[]> {
    const organization = ctx.identity.organization
        ?? ctx.identity.organizations?.[0];
    if (organization === undefined) return [];
    const removed = await ctx.GETCollection<
        MembershipEntity
    >(
        'organizations/' + organization
            + '/memberships/?state=removed',
    );
    return removed.map(
        part => new FormerMember(part.body().toValue()),
    );
}

// The organization's memberships in `state` matching
// `text`, best match first, each joined as the memberships
// GET serves it.
export async function queryMembershipEntities(
    ctx: RequestContext,
    text: string,
    state: 'accepted' | 'removed',
): Promise<HttpMessage<MembershipReadEntity>[]> {
    return await ctx.QUERY<MembershipReadEntity>(
        'organizations/' + requireOrganization(ctx)
            + '/memberships/?state=' + state,
        { q: text },
    );
}

export async function getMemberMap(
    ctx: RequestContext,
): Promise<Map<MemberId, Member>> {
    const [members, former] = await Promise.all([
        getMembers(ctx),
        getFormerMembers(ctx),
    ]);
    const system = getSystemMembers();
    return new Map(
        [...members, ...former, ...system].map(
            member => [member.idForLink(), member],
        ),
    );
}

export const MEMBER_WITHOUT_PII_NAME = 'Member without PII';

// The one name a member reads by: their member PII's name,
// or Member without PII where the seat holds none, or one
// with an empty name.
export function memberPiiName(pii: MemberPii): string {
    return pii.present && pii.name !== ''
        ? pii.name
        : MEMBER_WITHOUT_PII_NAME;
}

// A seat reads by the member PII the roster joined to it.
export function membershipReadName(
    membership: MembershipReadEntity,
): string {
    const { pii } = membership;
    return memberPiiName(
        pii === undefined
            ? { present: false }
            : { present: true, ...pii },
    );
}

export function humanMemberName(member: HumanMember): string {
    return memberPiiName(member.pii());
}

// A person's address is their member PII's, else none. An
// empty address is none.
export function humanMemberEmail(
    member: HumanMember,
): { present: true; address: string } | { present: false } {
    const pii = member.pii();
    return pii.present && pii.email !== ''
        ? { present: true, address: pii.email }
        : { present: false };
}

export function memberName(
    memberMap: Map<MemberId, Member>,
    memberId: MemberId,
): string {
    const member = memberMap.get(memberId);
    if (!member) {
        throw new Error(
            'memberName: unknown member '
            + memberId,
        );
    }
    if (member.kind === 'human') return humanMemberName(member);
    return member.name();
}
