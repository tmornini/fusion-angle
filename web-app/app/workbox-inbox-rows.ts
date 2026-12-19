import {
    currentMemberIdsOf,
    getOrganizationSeats,
    getWorkOrders,
    getMemberMap,
    isClaimedAndUnlapsed,
    queryWorkOrders,
    type RequestContext,
    type WorkOrder,
} from '../../client/index.ts';
import { type Member } from '../../shared/types.ts';
import type { Id } from '../../shared/types.ts';
import type { ActiveClaim } from
    './presenters/workbox-inbox.ts';

export interface InboxRows {
    workOrders: WorkOrder[];
    activeClaimsByWo: Map<Id, ActiveClaim>;
    memberMap: Map<string, Member>;
    currentMemberIds: ReadonlySet<Id>;
}

function inboxRowsOf(
    workOrders: WorkOrder[],
    memberMap: InboxRows['memberMap'],
    currentMemberIds: InboxRows['currentMemberIds'],
): InboxRows {
    const activeClaimsByWo = new Map<Id, ActiveClaim>();
    for (const wo of workOrders) {
        if (isClaimedAndUnlapsed(wo.claim)) {
            activeClaimsByWo.set(wo.id, {
                memberId: wo.claim.memberId,
                at: wo.claim.at,
            });
        }
    }
    return {
        workOrders, activeClaimsByWo, memberMap, currentMemberIds,
    };
}

// The inbox reads heads only (spec §4): each work order's
// node, last move, and claim ride its head, so one
// collection read serves every row. The accepted
// memberships read beside them are the roster the lists
// are judged on.
export async function getInboxRows(
    ctx: RequestContext,
): Promise<InboxRows> {
    const [workOrders, memberMap, seats] = await Promise.all([
        getWorkOrders(ctx),
        getMemberMap(ctx),
        getOrganizationSeats(ctx),
    ]);
    return inboxRowsOf(
        workOrders, memberMap, currentMemberIdsOf(seats),
    );
}

// The heads the work-orders QUERY matches, best match
// first, each keeping the message it was read as.
// The members are the last full read's: the answer
// changes which work orders show, not who the members are.
export async function queryInboxRows(
    ctx: RequestContext,
    text: string,
    memberMap: InboxRows['memberMap'],
    currentMemberIds: InboxRows['currentMemberIds'],
): Promise<InboxRows> {
    return inboxRowsOf(
        await queryWorkOrders(ctx, text),
        memberMap,
        currentMemberIds,
    );
}
