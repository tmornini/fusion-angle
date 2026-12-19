import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import { seededMockDb } from './mock-seed.ts';
import { inPageContext } from './in-page-facade.ts';
import { organizationToken } from './token-fixtures.ts';
import type { RequestContext } from
    '../client/request-context.ts';
import {
    getWorkOrder,
    getWorkOrders,
    type WorkOrder,
} from '../client/work-orders-queries.ts';
import {
    postWorkOrderTransition,
    putWorkOrderClaim,
} from '../client/work-orders-mutations.ts';
import { getRecordInstance } from
    '../client/record-instances.ts';
import { customerProfileRecordId } from
    '../api/mock-data/records.ts';
import type { Id } from '../shared/types.ts';

// A seeded work order waiting at a step that takes values
// is one a person can claim, fill, and send on, as one made
// in the Workbox is. The gate-violation work order alone
// stays unbound (TEST-PLAN.md, R13).

const GATE_VIOLATION = 'eOlNZpGQfmCdpSFWXGkzFQ';
const AT_REVIEW = 'HxoTWjMKYqZWVZZGzxYjXA';
const AT_DATA_CAPTURE = 'gButmqAicxcpsNuiTYQNKA';
const COMPANY_NAME = 'CPJmMPXRaBIiNdGBofUPVg';
const CONTACT_EMAIL = 'oeqelDVElwxHYWkWRVTCYw';
const REVIEWER_NOTES = 'ElVKgkCreTEHQXJZPBJDKw';
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH = 'MQFcPtrZPIGjMCRAXtZUnA';

async function seededContext(identity: Id): Promise<RequestContext> {
    return inPageContext(
        await seededMockDb(), await organizationToken(identity),
    );
}

// In flight at a node that names an attribute: the step
// shows a form, so its work order needs an instance.
function takesValues(workOrder: WorkOrder): boolean {
    const node = workOrder.flowGraph.nodes.find(
        (candidate) => candidate.id === workOrder.nodeId,
    );
    assert(node !== undefined, workOrder.id);
    return !node.isArchive && node.attributes.length > 0;
}

function edgeNamed(workOrder: WorkOrder, name: string): string {
    const edge = workOrder.flowGraph.edges.find(
        (candidate) => candidate.fromNodeId === workOrder.nodeId
            && candidate.name === name,
    );
    assert(edge !== undefined, name);
    return edge.id;
}

function nodeNameOf(workOrder: WorkOrder): string {
    const node = workOrder.flowGraph.nodes.find(
        (candidate) => candidate.id === workOrder.nodeId,
    );
    assert(node !== undefined, workOrder.id);
    return node.name;
}

Deno.test(
    'every seeded work order waiting at a step that takes'
    + ' values is bound, but the gate-violation work order',
    async () => {
        const waiting = (await getWorkOrders(
            await seededContext(TONY),
        )).filter(takesValues);
        assert(waiting.length > 1, 'no seeded step takes values');
        assertEquals(
            waiting
                .filter((wo) => wo.instanceId === undefined)
                .map((wo) => wo.id),
            [GATE_VIOLATION],
        );
    },
);

Deno.test(
    'each bound seeded work order waiting at a step has an'
    + ' empty Customer Profile instance of its own',
    async () => {
        const ctx = await seededContext(TONY);
        const bound = (await getWorkOrders(ctx)).filter(
            (wo) => takesValues(wo) && wo.instanceId !== undefined,
        );
        assert(bound.length > 1, 'no seeded step is bound');
        const instanceIds = bound.map((wo) => wo.instanceId);
        assertStrictEquals(
            new Set(instanceIds).size, instanceIds.length,
        );
        for (const wo of bound) {
            assertStrictEquals(
                wo.recordTypeId, customerProfileRecordId,
            );
            const instance = await getRecordInstance(
                ctx, customerProfileRecordId, wo.instanceId!,
            );
            assertEquals([...instance.values], [], wo.id);
        }
    },
);

Deno.test(
    'a seeded work order at Review is claimed, given its'
    + ' Reviewer Notes, and approved',
    async () => {
        const ctx = await seededContext(SARAH);
        const claimed = await putWorkOrderClaim(
            ctx, await getWorkOrder(ctx, AT_REVIEW),
        );
        assertStrictEquals(nodeNameOf(claimed), 'Review');
        await postWorkOrderTransition(ctx, {
            workOrder: claimed,
            edgeId: edgeNamed(claimed, 'approve'),
            values: { [REVIEWER_NOTES]: 'Looks right.' },
        });
        const moved = await getWorkOrder(ctx, AT_REVIEW);
        assertStrictEquals(nodeNameOf(moved), 'Archive');
        const instance = await getRecordInstance(
            ctx, customerProfileRecordId, moved.instanceId!,
        );
        assertStrictEquals(
            instance.values.get(REVIEWER_NOTES), 'Looks right.',
        );
    },
);

Deno.test(
    'a seeded work order at Data Capture is claimed, given'
    + ' its Company Name and Contact Email, and submitted',
    async () => {
        const ctx = await seededContext(TONY);
        const claimed = await putWorkOrderClaim(
            ctx, await getWorkOrder(ctx, AT_DATA_CAPTURE),
        );
        assertStrictEquals(nodeNameOf(claimed), 'Data Capture');
        await postWorkOrderTransition(ctx, {
            workOrder: claimed,
            edgeId: edgeNamed(claimed, 'submit'),
            values: {
                [COMPANY_NAME]: 'Walk Co',
                [CONTACT_EMAIL]: 'walk@example.com',
            },
        });
        const moved = await getWorkOrder(ctx, AT_DATA_CAPTURE);
        assertStrictEquals(nodeNameOf(moved), 'Review');
        const instance = await getRecordInstance(
            ctx, customerProfileRecordId, moved.instanceId!,
        );
        assertEquals(
            [
                instance.values.get(COMPANY_NAME),
                instance.values.get(CONTACT_EMAIL),
            ],
            ['Walk Co', 'walk@example.com'],
        );
    },
);
