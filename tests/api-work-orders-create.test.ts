import { assertEquals, assertStrictEquals } from '@std/assert';
import { getWorkOrderEvents } from
    './fixtures/work-order-events.ts';
import { handleRequest } from '../api/api.ts';
import { GET, GETCollection, POST } from './in-page-facade.ts';
import { apiRequest, pairIdOf } from './http-fixtures.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { DEV_TOKEN, organizationToken } from './token-fixtures.ts';
import {
    seedAdminSchema,
} from './test-fixtures.ts';
import { seedOrganizationMember } from './root-admin-fixture.ts';
import {
    nowUtc,
    DEFAULT_LOCK_TIMEOUT,
} from '../shared/types.ts';
import type {
    WorkOrderFlowGraph,
} from '../shared/types.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { operationIdHeader } from
    './operation-id-header.ts';


const WO_ID = generateIdentifier();
const FWO_ID = generateIdentifier();
const NODE_START = generateIdentifier();
const NODE_MIDDLE = generateIdentifier();
const NODE_FINISH = generateIdentifier();
const EDGE_2 = generateIdentifier();
const EV_1 = generateIdentifier();
const EV_2 = generateIdentifier();
const EV_3 = generateIdentifier();

async function freshDb() {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return db;
}

// The frozen flow graph a work order captures at creation. A
// linear start → middle → finish, stored as a native object on
// the work_orders.flow_graph document field.
function flowGraph(): Record<string, unknown> {
    const graph: WorkOrderFlowGraph = {
        name: 'Test flow',
        lockTimeout: DEFAULT_LOCK_TIMEOUT,
        nodes: [
            {
                id: NODE_START, name: 'Start',
                positionX: 0, positionY: 0,
                isCreate: true, isArchive: false,
                memberIds: [], attributes: [],
                taskInstructions: '',
            },
            {
                id: NODE_MIDDLE, name: 'Doing work',
                positionX: 0, positionY: 0,
                isCreate: false, isArchive: false,
                memberIds: ['XXZruirZyAOoRpNxaDnpSA'], attributes: [],
                taskInstructions: '',
            },
            {
                id: NODE_FINISH, name: 'Done',
                positionX: 0, positionY: 0,
                isCreate: false, isArchive: true,
                memberIds: [], attributes: [],
                taskInstructions: '',
            },
        ],
        edges: [
            {
                id: 'YiJPbufDpkyrZcZCYbUJpg', name: '',
                fromNodeId: NODE_START, toNodeId: NODE_MIDDLE,
            },
            {
                id: EDGE_2, name: '',
                fromNodeId: NODE_MIDDLE, toNodeId: NODE_FINISH,
            },
        ],
    };
    return graph as unknown as Record<string, unknown>;
}

// The work-order body OMITS organization_id — the org fence
// stamps it from the verified token before the store validates.
function workOrderFields() {
    return {
        flow_graph: flowGraph(),
        position: 1,
    };
}

function createBody() {
    return {
        id: WO_ID,
        workOrder: workOrderFields(),
        flowWorkOrderId: FWO_ID,
        flowWorkOrder: {
            flow_id: 'ZOousbbnzpqlxJExVAruYQ',
            work_order_id: WO_ID,
            at: nowUtc(),
        },
        stateEventIds: [EV_1, EV_2, EV_3],
        states: [NODE_START, NODE_MIDDLE, 'claimed'],
        stateEventAts: [
            // Three distinct increasing values — distinct because
            // latest-wins on entity state must be deterministic;
            // far-future to prove the caller's at is threaded, not
            // server-stamped.
            '2099-01-01T00:00:00.000000Z',
            '2099-01-01T00:00:00.000001Z',
            '2099-01-01T00:00:00.000002Z',
        ],
    };
}

// Phase Final Task 2: work_orders + flow_work_orders ROW
// halves stripped — GET derives the document; join is
// message-plane; three state events still dual-write until
// states-trace.
Deno.test(
    'POST work-orders writes three state events and pair-'
    + 'plane document + join in one operation',
    async () => {
        const db = await freshDb();
        await POST(db, 'organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
            , createBody(),
            DEV_TOKEN,
            operationIdHeader());

        const wo = (await GET<{
            id: string;
            position: number;
            organization_id: string;
        }>(
            db,
            'organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
                + WO_ID,
            DEV_TOKEN,
            operationIdHeader())).body().toValue();
        assertStrictEquals(wo.position, 1);
        // The fence stamped the bound org — never the body.
        assertStrictEquals(wo.organization_id, 'AjdvjuECVZEgZoFajaIEkg');

        // Row plane empty; join lives on the message plane.
        // Phase Final Stage B: work_orders +
        // flow_work_orders tables retired.
        const links = (await GETCollection<{
            id: string;
            flow_id: string;
            work_order_id: string;
        }>(db, 'organizations/AjdvjuECVZEgZoFajaIEkg/flows/'
            + 'ZOousbbnzpqlxJExVAruYQ/work-orders/', DEV_TOKEN,
                operationIdHeader())).map((m) => m.body().toValue());
        assertStrictEquals(links.length, 1);
        assertStrictEquals(links[0]!.id, FWO_ID);
        assertStrictEquals(links[0]!.flow_id, 'ZOousbbnzpqlxJExVAruYQ');
        assertStrictEquals(links[0]!.work_order_id, WO_ID);

        const events = await getWorkOrderEvents(
            db, DEV_TOKEN, 'AjdvjuECVZEgZoFajaIEkg', WO_ID,
        );
        // Phase Final Stage B: states table retired.
        assertStrictEquals(events.length, 3);
        // The three events land IN ORDER: start, post-start,
        // then the creation-time claim.
        const byId = new Map(events.map(e => [e.id, e]));
        assertStrictEquals(byId.get(EV_1)!.state, NODE_START);
        assertStrictEquals(byId.get(EV_2)!.state, NODE_MIDDLE);
        assertStrictEquals(byId.get(EV_3)!.state, 'claimed');
        // Every event is authored by the verified caller, never
        // the body.
        for (const ev of events) {
            assertStrictEquals(ev.member_id, 'XXZruirZyAOoRpNxaDnpSA');
        }
    },
);

Deno.test(
    'POST work-orders threads the caller stateEventAts onto'
    + ' each state event',
    async () => {
        const db = await freshDb();
        await POST(db, 'organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
            , createBody(),
            DEV_TOKEN,
            operationIdHeader());

        const events = await getWorkOrderEvents(
            db, DEV_TOKEN, 'AjdvjuECVZEgZoFajaIEkg', WO_ID,
        );
        // Phase Final Stage B: states table retired.
        assertStrictEquals(events.length, 3);
        const byId = new Map(events.map(e => [e.id, e]));
        // Each event must carry the exact caller-supplied at,
        // not a server-stamped value.
        assertStrictEquals(
            byId.get(EV_1)!.at,
            '2099-01-01T00:00:00.000000Z',
        );
        assertStrictEquals(
            byId.get(EV_2)!.at,
            '2099-01-01T00:00:00.000001Z',
        );
        assertStrictEquals(
            byId.get(EV_3)!.at,
            '2099-01-01T00:00:00.000002Z',
        );
    },
);

Deno.test(
    'POST work-orders ignores a raw colliding states row'
    + ' (states ROW half stripped)',
    async () => {
        const db = await freshDb();
        // Phase Final Task 2: states ROW half stripped —
        // a raw colliding states row no longer aborts the
        // message-plane create.
    // Phase Final Stage B: states table retired.
        await POST(
            db, 'organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
                , createBody(), DEV_TOKEN,
            operationIdHeader());
        const wo = (await GET<{ id: string }>(
            db, 'organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
                + WO_ID, DEV_TOKEN,
                operationIdHeader())).body().toValue();
        assertStrictEquals(wo.id, WO_ID);
        const woEvents = await getWorkOrderEvents(
            db, DEV_TOKEN, 'AjdvjuECVZEgZoFajaIEkg', WO_ID,
        );
        assertStrictEquals(woEvents.length, 3);
    },
);

function createRequest(
    body: Record<string, unknown>,
    operationId: string,
): Request {
    return apiRequest({
        method: 'POST',
        path: '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/',
        token: DEV_TOKEN,
        body,
        operationId,
    });
}

Deno.test(
    'a work-order create lands one version with three births',
    async () => {
        const db = await freshDb();
        const body = createBody();
        const res = await handleRequest(
            db, createRequest(body, generateIdentifier()),
        );
        assertStrictEquals(res.status, 201);
        assertStrictEquals(res.headers.get('location'), WO_ID);
        const at = body.stateEventAts;
        assertEquals(await res.json(), {
            id: WO_ID,
            organization_id: 'AjdvjuECVZEgZoFajaIEkg',
            flow_graph: flowGraph(),
            position: 1,
            state: NODE_MIDDLE,
            transition: {
                member_id: 'XXZruirZyAOoRpNxaDnpSA',
                at: at[1],
            },
            claim: {
                member_id: 'XXZruirZyAOoRpNxaDnpSA',
                at: at[2],
                expires_at: addUtcSeconds(
                    at[2]!, DEFAULT_LOCK_TIMEOUT,
                ),
            },
            events: [
                [EV_1, NODE_START, at[0]],
                [EV_2, NODE_MIDDLE, at[1]],
                [EV_3, 'claimed', at[2]],
            ].map(([id, state, eventAt]) => ({
                id,
                state,
                member_id: 'XXZruirZyAOoRpNxaDnpSA',
                at: eventAt,
                field_values: [],
            })),
        });
        const head = await db.messagePairs.getHeadPair(
            '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/',
            WO_ID,
        );
        assertStrictEquals(head?.id, pairIdOf(res));
        const claims = await db.messagePairs.getCollectionPairs(
            '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
                + WO_ID + '/claim/',
        );
        assertStrictEquals(claims.length, 0);
    },
);

Deno.test(
    'a create whose workOrder carries display_id answers 400',
    async () => {
        const db = await freshDb();
        const body = createBody();
        const res = await handleRequest(db, createRequest(
            {
                ...body,
                workOrder: {
                    ...body.workOrder,
                    display_id: 'abcd',
                },
            },
            generateIdentifier(),
        ));
        assertStrictEquals(res.status, 400);
        await res.body?.cancel();
        const get = await handleRequest(db, apiRequest({
            method: 'GET',
            path: '/organizations/AjdvjuECVZEgZoFajaIEkg'
                + '/work-orders/' + WO_ID,
            token: DEV_TOKEN,
        }));
        assertStrictEquals(get.status, 404);
        await get.body?.cancel();
    },
);

Deno.test('a resent work-order create is 409', async () => {
    const db = await freshDb();
    const body = createBody();
    const first = await handleRequest(
        db, createRequest(body, generateIdentifier()),
    );
    assertStrictEquals(first.status, 201);
    await first.body?.cancel();
    const before = (await db.messagePairs.getAll()).length;
    const second = await handleRequest(
        db, createRequest(body, generateIdentifier()),
    );
    assertStrictEquals(second.status, 409);
    assertEquals(await second.json(), {
        error: 'Document already exists at '
            + '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
            + WO_ID,
    });
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test(
    'a create with two births is born unclaimed',
    async () => {
        const db = await freshDb();
        const body = {
            ...createBody(),
            stateEventIds: [EV_1, EV_2],
            states: [NODE_START, NODE_MIDDLE],
            stateEventAts: [
                '2099-01-01T00:00:00.000000Z',
                '2099-01-01T00:00:00.000001Z',
            ],
        };
        const res = await handleRequest(
            db, createRequest(body, generateIdentifier()),
        );
        assertStrictEquals(res.status, 201);
        await res.body?.cancel();
        const head = (await GET<Record<string, unknown>>(
            db,
            'organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
                + WO_ID,
            DEV_TOKEN,
            operationIdHeader())).body().toValue();
        assertStrictEquals('claim' in head, false);
        const events = await getWorkOrderEvents(
            db, DEV_TOKEN, 'AjdvjuECVZEgZoFajaIEkg', WO_ID,
        );
        assertEquals(
            events.map((row) => row.state),
            [NODE_START, NODE_MIDDLE],
        );
    },
);

Deno.test(
    'a third birth other than claimed is 400 and stores nothing',
    async () => {
        const db = await freshDb();
        const body = {
            ...createBody(),
            states: [NODE_START, NODE_MIDDLE, 'claim_released'],
        };
        const res = await handleRequest(
            db, createRequest(body, generateIdentifier()),
        );
        assertStrictEquals(res.status, 400);
        await res.body?.cancel();
        const get = await handleRequest(db, apiRequest({
            method: 'GET',
            path: '/organizations/AjdvjuECVZEgZoFajaIEkg'
                + '/work-orders/' + WO_ID,
            token: DEV_TOKEN,
        }));
        assertStrictEquals(get.status, 404);
        await get.body?.cancel();
    },
);

Deno.test('one birth or four is 400', async () => {
    const base = createBody();
    const ids = [EV_1, EV_2, EV_3, generateIdentifier()];
    const ats = [
        ...base.stateEventAts,
        '2099-01-01T00:00:00.000003Z',
    ];
    const states = [NODE_START, NODE_MIDDLE, 'claimed', 'claimed'];
    for (const count of [1, 4]) {
        const db = await freshDb();
        const res = await handleRequest(db, createRequest({
            ...base,
            stateEventIds: ids.slice(0, count),
            stateEventAts: ats.slice(0, count),
            states: states.slice(0, count),
        }, generateIdentifier()));
        assertStrictEquals(res.status, 400);
        await res.body?.cancel();
    }
});

// The create asks the claim's rule (shared/step-claimants.ts)
// of the post-start step in the body's own graph, only when
// the body carries the creator's claim. LISTED and UNLISTED
// are both seated members, neither an organization admin;
// the post-start step lists LISTED alone.
const LISTED = generateIdentifier();
const UNLISTED = generateIdentifier();
const WORK_ORDER_PATH = '/organizations/AjdvjuECVZEgZoFajaIEkg'
    + '/work-orders/' + WO_ID;

async function seatedDb() {
    const db = await freshDb();
    await seedOrganizationMember(db, LISTED);
    await seedOrganizationMember(db, UNLISTED);
    return db;
}

// createBody, its post-start step listing exactly memberIds.
function listedBody(
    memberIds: readonly string[],
): ReturnType<typeof createBody> {
    const body = createBody();
    const graph = flowGraph() as unknown as WorkOrderFlowGraph;
    const nodes = graph.nodes.map((node) =>
        node.id === NODE_MIDDLE
            ? { ...node, memberIds: [...memberIds] }
            : node
    );
    return {
        ...body,
        workOrder: {
            ...body.workOrder,
            flow_graph: { ...graph, nodes } as unknown as Record<
                string, unknown
            >,
        },
    };
}

// listedBody(LISTED) with its start and post-start births alone.
function listedBodyBornUnclaimed(): ReturnType<typeof createBody> {
    const body = listedBody([LISTED]);
    return {
        ...body,
        stateEventIds: body.stateEventIds.slice(0, 2),
        states: body.states.slice(0, 2),
        stateEventAts: body.stateEventAts.slice(0, 2),
    };
}

async function createAs(
    db: Awaited<ReturnType<typeof freshDb>>,
    creator: string,
    body: Record<string, unknown>,
): Promise<Response> {
    return await handleRequest(db, apiRequest({
        method: 'POST',
        path: '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/',
        token: await organizationToken(creator),
        body,
        operationId: generateIdentifier(),
    }));
}

async function workOrderReadStatus(
    db: Awaited<ReturnType<typeof freshDb>>,
): Promise<number> {
    const get = await handleRequest(db, apiRequest({
        method: 'GET', path: WORK_ORDER_PATH, token: DEV_TOKEN,
    }));
    await get.body?.cancel();
    return get.status;
}

Deno.test(
    'an unlisted creator sending three births is 403 and'
    + ' stores nothing',
    async () => {
        const db = await seatedDb();
        const before = (await db.messagePairs.getAll()).length;
        const res = await createAs(db, UNLISTED, listedBody([LISTED]));
        assertStrictEquals(res.status, 403);
        assertEquals(await res.json(), {
            error: 'work order is not assigned to you',
        });
        assertStrictEquals(await workOrderReadStatus(db), 404);
        assertStrictEquals(
            (await db.messagePairs.getAll()).length, before,
        );
    },
);

Deno.test(
    'an unlisted creator sending two births creates unclaimed',
    async () => {
        const db = await seatedDb();
        const res = await createAs(
            db, UNLISTED, listedBodyBornUnclaimed(),
        );
        assertStrictEquals(res.status, 201);
        const head: Record<string, unknown> = await res.json();
        assertStrictEquals('claim' in head, false);
        const read = await handleRequest(db, apiRequest({
            method: 'GET', path: WORK_ORDER_PATH, token: DEV_TOKEN,
        }));
        await read.body?.cancel();
        const tag = read.headers.get('etag');
        if (tag === null) throw new Error('the head carried no ETag');
        const at = nowUtc();
        const claim = await handleRequest(db, apiRequest({
            method: 'PUT',
            path: WORK_ORDER_PATH + '/claim',
            token: await organizationToken(UNLISTED),
            headers: { 'If-Match': tag },
            body: {
                claimEventId: generateIdentifier(),
                claimAt: at,
                expireEventId: generateIdentifier(),
                expireAt: at,
            },
        }));
        assertStrictEquals(claim.status, 403);
        await claim.body?.cancel();
        const listedClaim = await handleRequest(db, apiRequest({
            method: 'PUT',
            path: WORK_ORDER_PATH + '/claim',
            token: await organizationToken(LISTED),
            headers: { 'If-Match': tag },
            body: {
                claimEventId: generateIdentifier(),
                claimAt: at,
                expireEventId: generateIdentifier(),
                expireAt: at,
            },
        }));
        assertStrictEquals(listedClaim.status, 200);
        await listedClaim.body?.cancel();
    },
);

Deno.test(
    'a member who is not an organization admin may not be born'
    + ' claiming a step that lists nobody',
    async () => {
        const db = await seatedDb();
        const before = (await db.messagePairs.getAll()).length;
        const res = await createAs(db, UNLISTED, listedBody([]));
        assertStrictEquals(res.status, 403);
        assertEquals(await res.json(), {
            error: 'work order is not assigned to you',
        });
        assertStrictEquals(await workOrderReadStatus(db), 404);
        assertStrictEquals(
            (await db.messagePairs.getAll()).length, before,
        );
    },
);

Deno.test(
    'a listed creator sending three births is born claimed',
    async () => {
        const db = await seatedDb();
        const res = await createAs(db, LISTED, listedBody([LISTED]));
        assertStrictEquals(res.status, 201);
        const head: { claim: { member_id: string } } =
            await res.json();
        assertStrictEquals(head.claim.member_id, LISTED);
    },
);

Deno.test(
    'a refused creator resending the same create is 403 again',
    async () => {
        const db = await seatedDb();
        const body = listedBody([LISTED]);
        const first = await createAs(db, UNLISTED, body);
        assertStrictEquals(first.status, 403);
        await first.body?.cancel();
        const second = await createAs(db, UNLISTED, body);
        assertStrictEquals(second.status, 403);
        await second.body?.cancel();
        assertStrictEquals(await workOrderReadStatus(db), 404);
    },
);
