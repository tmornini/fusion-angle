import type {
    MemberId,
    ServiceEntity,
    MembershipEntity,
    MembershipReadEntity,
} from '../shared/types.ts';
import { ServiceMember, nowUtc } from '../shared/types.ts';
import type { RequestContext } from './request-context.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import { requireOrganization } from './members.ts';
import {
    notifyMembershipChanges,
    notifyServiceMemberChanges,
} from './membership-changes.ts';
export {
    subscribeServiceMemberChanges,
} from './membership-changes.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    RequestError,
    HTTP_NOT_FOUND,
} from '../shared/http-errors.ts';

export type ServiceMemberDraft =
    Omit<ServiceEntity, 'id'>;

function servicesPath(ctx: RequestContext): string {
    return 'organizations/' + requireOrganization(ctx)
        + '/services/';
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

// A service is a member while its membership is accepted:
// a service document with no seat among the memberships
// given is not a member.
export function buildServiceMembers(
    services: readonly ServiceEntity[],
    memberships: readonly HttpMessage<MembershipEntity>[],
): ServiceMember[] {
    const seats = new Map(memberships.map(
        (membership) => [
            membership.body().toValue().identity_id,
            membership,
        ],
    ));
    return services.flatMap((service) => {
        const membership = seats.get(service.id);
        return membership === undefined
            ? []
            : [new ServiceMember(service, membership)];
    });
}

// A service member as the detail page reads one: the
// member and the service document it was built from, which
// a save latches.
export type ServiceMemberDetail = {
    readonly kind: 'service';
    readonly member: ServiceMember;
    readonly document: HttpMessage<ServiceEntity>;
};

// A membership that is not accepted is absence, as a
// missing document is.
export async function getServiceMember(
    ctx: RequestContext,
    id: MemberId,
): Promise<ServiceMemberDetail> {
    const [service, membership] = await Promise.all([
        ctx.GET<ServiceEntity>(servicesPath(ctx) + id),
        ctx.GET<MembershipReadEntity>(
            membershipItemPath(ctx, id),
        ),
    ]);
    if (membership.body().toValue().state !== 'accepted') {
        throw new RequestError(
            'no live service member ' + id,
            HTTP_NOT_FOUND,
            membership,
        );
    }
    return {
        kind: 'service',
        member: new ServiceMember(
            service.body().toValue(), membership,
        ),
        document: service,
    };
}

export async function postServiceMemberCreation(
    ctx: RequestContext,
    id: MemberId,
    input: ServiceMemberDraft,
): Promise<void> {
    await ctx.POST(
        'organizations/' + requireOrganization(ctx)
            + '/memberships/',
        {
            id,
            kind: 'service',
            membership: {
                type: 'member',
                at: nowUtc(),
            },
            service: {
                name: input.name,
                description: input.description,
            },
        },
    );
    notifyMembershipChanges();
    notifyServiceMemberChanges();
}

// A save from the held service names the head it
// replaces, so a write over a newer head is refused
// rather than lost.
export async function putServiceMember(
    ctx: RequestContext,
    held: HttpMessage<ServiceEntity>,
    input: ServiceMemberDraft,
): Promise<HttpMessage<ServiceEntity>> {
    const saved = await ctx.PUT<ServiceEntity>(
        servicesPath(ctx) + held.body().toValue().id,
        {
            name: input.name,
            description: input.description,
        },
        [held],
    );
    notifyServiceMemberChanges();
    return saved;
}
