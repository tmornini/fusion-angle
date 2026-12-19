import { assert } from '@std/assert';
import {
    getRecordInstance,
    getWorkOrders,
    postWorkOrderTransition,
    type RequestContext,
    type WorkOrder,
} from '../../client/index.ts';
import { getFlowGraph } from '../../client/flow-queries.ts';
import { putFlow } from '../../client/flow-mutations.ts';
import { createWorkOrderFromFlow } from
    '../../web-app/app/work-order-creation.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';

export const ONBOARDING_FLOW_ID =
    'esKujtyQFYUJaVSXWwavzA';
// The seed lists Sarah Chen and Emily Rodriguez at Review.
export const REVIEW_NODE_ID =
    'xmghdGZDgLKilxByetrBoA';
// Data Capture → Review: Review does not list the organization admin.
export const SUBMIT_EDGE_ID =
    'JZJrLAteZStrqAvzZiamtA';
export const COMPANY_NAME_ID =
    'CPJmMPXRaBIiNdGBofUPVg';
export const CONTACT_EMAIL_ID =
    'oeqelDVElwxHYWkWRVTCYw';

export async function workOrderOf(
    ctx: RequestContext,
    workOrderId: string,
): Promise<WorkOrder> {
    const found = (await getWorkOrders(ctx)).find(
        (wo) => wo.id === workOrderId,
    );
    assert(found !== undefined, workOrderId);
    return found;
}

// The flow saved behind the page with the caller listed at
// Review too. A work order keeps the graph it was born
// with, so only work orders created after this take it.
export async function listTheCallerAtReview(
    ctx: RequestContext,
): Promise<void> {
    const graph = await getFlowGraph(ctx, ONBOARDING_FLOW_ID);
    await putFlow(ctx, ONBOARDING_FLOW_ID, {
        name: graph.name,
        isLocked: graph.isLocked,
        isAutoLayout: graph.isAutoLayout,
        isAutoFit: graph.isAutoFit,
        lockTimeout: graph.lockTimeout,
        nodes: graph.nodes.map((n) => n.id === REVIEW_NODE_ID
            ? { ...n, memberIds: [...n.memberIds, ctx.identity.id] }
            : n),
        edges: graph.edges,
    });
}

// Through the API: a fresh Customer Onboarding work order,
// filled at Data Capture and submitted to Review; the move
// released the organization admin's birth claim.
export async function submittedToReview(
    ctx: RequestContext,
): Promise<string> {
    const workOrderId = generateIdentifier();
    await createWorkOrderFromFlow(ctx, {
        workOrderId,
        flowLinkId: generateIdentifier(),
        flowId: ONBOARDING_FLOW_ID,
    });
    const created = await workOrderOf(ctx, workOrderId);
    assert(
        created.instanceId !== undefined
        && created.recordTypeId !== undefined,
    );
    const instance = await getRecordInstance(
        ctx, created.recordTypeId, created.instanceId,
    );
    await postWorkOrderTransition(ctx, {
        workOrder: created,
        edgeId: SUBMIT_EDGE_ID,
        values: {
            [COMPANY_NAME_ID]: 'Acme Corp',
            [CONTACT_EMAIL_ID]: 'ops@acme.example',
        },
        instance: instance.message,
    });
    return workOrderId;
}
