import {
    ideaIsVisible,
    assertIdeaState,
    type Id,
    type OrganizationEntity,
    type MembershipReadEntity,
} from '../shared/types.ts';
import { byAtThenIdAscending } from '../shared/identifier.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    getOrganization as fetchOrganization,
    putOrganization,
} from './organizations.ts';
import {
    activeOrganization,
    type RequestContext,
} from './request-context.ts';
import { getProjects } from './projects.ts';
import { getIdeaEntities } from './ideas.ts';
import {
    acceptedMemberships,
    getHumanMembers,
    isHumanSeat,
} from './members.ts';

export function getOrganizationEntity(
    ctx: RequestContext,
): Promise<HttpMessage<OrganizationEntity>> {
    // The active org — the tenant the session is scoped to —
    // so the org page reflects an org switch. The session token
    // always carries it post-boot (activeOrganization crashes otherwise).
    return fetchOrganization(ctx, activeOrganization(ctx));
}

export async function getOrganizationSeats(
    ctx: RequestContext,
): Promise<HttpMessage<MembershipReadEntity>[]> {
    const organization = ctx.identity.organization
        ?? ctx.identity.organizations?.[0];
    if (organization === undefined) {
        return [];
    }
    // The roster serves in write order; memberships read
    // in grant order (at, then identity), the one order a
    // member list has (see buildHumanMemberMap), and the
    // order the Identities list shows them in.
    return (await ctx.GETCollection<MembershipReadEntity>(
        acceptedMemberships(ctx),
    )).toSorted((a, b) => {
        const left = a.body().toValue();
        const right = b.body().toValue();
        return byAtThenIdAscending(
            { at: left.at, id: left.identity_id },
            { at: right.at, id: right.identity_id },
        );
    });
}

// The identities of the seats read now: every kind,
// accepted only, as getOrganizationSeats reads them.
export function currentMemberIdsOf(
    seats: readonly HttpMessage<MembershipReadEntity>[],
): ReadonlySet<Id> {
    return new Set(
        seats.map((seat) => seat.body().toValue().identity_id),
    );
}

export interface OrganizationStats {
    projectsCurrent: number;
    ideasCurrent: number;
    activePeopleCount: number;
}

// Live counts from the source collections. getProjects
// drops deleted rows; we further exclude declined
// projects, non-visible ideas, and the AI and service
// seats (every member kind uses a seat; only a person
// is a person), or count the human roster when seats
// are not already in hand. The log is the truth — no
// stale denormalized counter sits between this reader
// and the entities it counts.
export async function getOrganizationStats(
    ctx: RequestContext,
    seatsP?: Promise<
        readonly HttpMessage<MembershipReadEntity>[]
    >,
): Promise<OrganizationStats> {
    const [projects, ideaMessages, activePeopleCount] =
        await Promise.all([
            getProjects(ctx),
            getIdeaEntities(ctx),
            seatsP !== undefined
                ? seatsP.then(seats => new Set(
                    seats.filter(isHumanSeat)
                        .map(m => m.body().toValue().identity_id),
                ).size)
                : getHumanMembers(ctx).then(
                    humans => humans.length,
                ),
        ]);
    const projectsCurrent = projects.filter(
        p => p.stateValue() !== 'declined',
    ).length;
    const ideaRows = ideaMessages.map(m => m.body().toValue());
    const ideasCurrent = ideaRows.filter(row =>
        ideaIsVisible(
            assertIdeaState(
                row.state, 'idea ' + row.id,
            ),
        ),
    ).length;
    return {
        projectsCurrent,
        ideasCurrent,
        activePeopleCount,
    };
}

export interface GeneralInfoDraft {
    name: string;
    domain: string;
}

// Merges the draft onto the held organization's body, so the
// save reads nothing first and latches the head the page
// shows.
export function putOrganizationGeneralInfo(
    ctx: RequestContext,
    held: HttpMessage<OrganizationEntity>,
    draft: GeneralInfoDraft,
): Promise<HttpMessage<OrganizationEntity>> {
    const { id: _id, ...rest } = held.body().toValue();
    return putOrganization(ctx, held, {
        ...rest,
        name: draft.name,
        domain: draft.domain,
    });
}
