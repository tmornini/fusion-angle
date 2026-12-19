import { assert } from '@std/assert';
import {
    getRecordInstance,
    getWorkOrders,
    postWorkOrderTransition,
    type RequestContext,
    type WorkOrder,
} from '../../client/index.ts';
import { createWorkOrderFromFlow } from
    '../../web-app/app/work-order-creation.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';

export const ONBOARDING_FLOW_ID =
    'esKujtyQFYUJaVSXWwavzA';
// Data Capture → Review: Review does not list the admin.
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

// Through the API: a fresh Customer Onboarding work order,
// filled at Data Capture and submitted to Review, where the
// admin is not on the roster; the move released the
// admin's birth claim.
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
