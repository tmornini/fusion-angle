import type {
    MemberId,
    MemberEntity,
    AIAgentEntity,
    MembershipEntity,
} from '../shared/types.ts';
import { AIMember, nowUtc } from '../shared/types.ts';
import type { RequestContext } from './request-context.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    acceptedMemberships,
    requireOrganization,
} from './members.ts';
import {
    notifyAIMemberChanges,
    notifyMembershipChanges,
} from './membership-changes.ts';
export {
    subscribeAIMemberChanges,
} from './membership-changes.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    RequestError,
    HTTP_NOT_FOUND,
} from '../shared/http-errors.ts';

export type AIMemberDraft =
    Omit<AIAgentEntity, 'id'>;

function agentParent(id: MemberId): MemberEntity {
    return { id, type: 'ai' };
}

function aiAgentsPath(ctx: RequestContext): string {
    return 'organizations/' + requireOrganization(ctx)
        + '/ai-agents/';
}

function membershipItemPath(
    ctx: RequestContext,
    id: MemberId,
): string {
    const organization = requireOrganization(ctx);
    return 'organizations/' + organization
        + '/invitations/'
        + membershipNameOf(organization, id);
}

export function aiMemberOf(
    agent: AIAgentEntity,
    membership: HttpMessage<MembershipEntity>,
): AIMember {
    return new AIMember(
        agentParent(agent.id),
        {
            id: agent.id,
            name: agent.name,
            description: agent.description,
            skill_focus: agent.skill_focus,
            model: agent.model,
        },
        membership,
    );
}

// An AI is a member while its membership is accepted: an
// agent document with no seat among the memberships given
// is not a member.
export function buildAIAgentMap(
    agents: readonly AIAgentEntity[],
    memberships: readonly HttpMessage<MembershipEntity>[],
): Map<MemberId, AIMember> {
    const seats = new Map(memberships.map(
        (membership) => [
            membership.body().toValue().identity_id,
            membership,
        ],
    ));
    const map = new Map<MemberId, AIMember>();
    for (const agent of agents) {
        const membership = seats.get(agent.id);
        if (membership === undefined) continue;
        map.set(agent.id, aiMemberOf(agent, membership));
    }
    return map;
}

export async function getAIMemberMap(
    ctx: RequestContext,
): Promise<Map<MemberId, AIMember>> {
    const [memberships, agents] = await Promise.all([
        ctx.GETCollection<MembershipEntity>(
            acceptedMemberships(ctx),
        ),
        ctx.GETCollection<AIAgentEntity>(
            aiAgentsPath(ctx),
        ).then((parts) => parts.map((m) => m.body().toValue())),
    ]);
    return buildAIAgentMap(agents, memberships);
}

// An AI member as the detail page reads one: the member and
// the agent document it was built from, which a save
// latches.
export type AIMemberDetail = {
    readonly kind: 'ai';
    readonly member: AIMember;
    readonly document: HttpMessage<AIAgentEntity>;
};

export async function getAIMembers(
    ctx: RequestContext,
): Promise<AIMember[]> {
    const map = await getAIMemberMap(ctx);
    return Array.from(map.values());
}

// A membership that is not accepted is absence, as a
// missing document is.
export async function getAIMember(
    ctx: RequestContext,
    id: MemberId,
): Promise<AIMemberDetail> {
    const [agent, membership] = await Promise.all([
        ctx.GET<AIAgentEntity>(aiAgentsPath(ctx) + id),
        ctx.GET<MembershipEntity>(
            membershipItemPath(ctx, id),
        ),
    ]);
    if (membership.body().toValue().state !== 'accepted') {
        throw new RequestError(
            'no live AI member ' + id,
            HTTP_NOT_FOUND,
            membership,
        );
    }
    return {
        kind: 'ai',
        member: aiMemberOf(agent.body().toValue(), membership),
        document: agent,
    };
}

// A save from the held agent names the head it replaces,
// so a write over a newer head is refused rather than lost.
export async function putAIMember(
    ctx: RequestContext,
    held: HttpMessage<AIAgentEntity>,
    input: AIMemberDraft,
): Promise<HttpMessage<AIAgentEntity>> {
    const saved = await ctx.PUT<AIAgentEntity>(
        aiAgentsPath(ctx) + held.body().toValue().id,
        {
            name: input.name,
            description: input.description,
            skill_focus: input.skill_focus,
            model: input.model,
        },
        [held],
    );
    notifyAIMemberChanges();
    return saved;
}

export async function postAIMemberCreation(
    ctx: RequestContext,
    id: MemberId,
    input: AIMemberDraft,
): Promise<void> {
    await ctx.POST(
        'organizations/' + requireOrganization(ctx)
            + '/memberships/',
        {
            id,
            kind: 'ai',
            membership: {
                type: 'member',
                at: nowUtc(),
            },
            ai: {
                name: input.name,
                description: input.description,
                skill_focus: input.skill_focus,
                model: input.model,
            },
        },
    );
    notifyMembershipChanges();
    notifyAIMemberChanges();
}
