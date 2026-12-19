import {
    assert,
    assertEquals,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import {
    organizationItem,
    type RequestContext,
} from '../client/request-context.ts';
import {
    inPageContext,
    recordedContext,
} from './in-page-facade.ts';
import { organizationToken } from './token-fixtures.ts';
import {
    createWorkOrderFromFlow,
} from
'../web-app/app/work-order-creation.ts';
import {
    postFlowCreation,
    putFlow,
} from
'../client/flow-mutations.ts';
import {
    type WorkOrder,
} from '../client/index.ts';
import {
    buildInboxItems,
    buildInboxLists,
    NO_STEP_TIMES,
    partitionInboxItems,
    type ActiveClaim,
    type InboxLists,
} from
    '../web-app/app/presenters/workbox-inbox.ts';
import { NO_PILL } from
    '../web-app/app/presenters/workbox-pills.ts';
import {
    getInboxRows,
    queryInboxRows,
    type InboxRows,
} from '../web-app/app/workbox-inbox-rows.ts';
import type { Claimant } from '../shared/step-claimants.ts';
import {
    DEFAULT_LOCK_TIMEOUT,
    nowUtc,
} from '../shared/types.ts';
import type {
    GraphNode,
    GraphEdge,
    Id,
    StoredGraph,
} from '../shared/types.ts';
import {
    seedAIMember,
    seedHumanMember,
} from './member-fixtures.ts';
import { seedCreatedWorkOrder } from './work-order-fixtures.ts';
import {
    seedAdminSchema,
} from './test-fixtures.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    postMembershipRemoval,
    getHumanMember,
} from '../client/members.ts';

const N_START = generateIdentifier();
const N_MIDDLE = generateIdentifier();
const N_FINISH = generateIdentifier();
const E2 = generateIdentifier();

// -- Fixtures ---------------------------------

function buildNode(
    id: string,
    name: string,
    overrides?: Partial<GraphNode>,
): GraphNode {
    return {
        id,
        name,
        positionX: 0,
        positionY: 0,
        isCreate: false,
        isArchive: false,
        memberIds: [],
        attributes: [],
        taskInstructions: '',
        ...overrides,
    };
}

function buildEdge(
    id: string,
    fromNodeId: string,
    toNodeId: string,
): GraphEdge {
    return {
        id,
        name: '',
        fromNodeId,
        toNodeId,
    };
}

function buildLinearGraph(
    middleMemberIds: readonly Id[],
): StoredGraph {
    // n-middle carries the members the caller names, so
    // the flow passes the publish gate (zero-member nodes
    // would mark the flow Not Ready).
    return {
        nodes: [
            buildNode(N_START, 'Start', {
                isCreate: true,
            }),
            buildNode(N_MIDDLE, 'Doing work', {
                memberIds: [...middleMemberIds],
            }),
            buildNode(N_FINISH, 'Done', {
                isArchive: true,
            }),
        ],
        edges: [
            buildEdge('YiJPbufDpkyrZcZCYbUJpg', N_START, N_MIDDLE),
            buildEdge(E2, N_MIDDLE, N_FINISH),
        ],
    };
}

// Seed a flow through the SAME gate-driven create/document-PUT
// idiom the live route uses (postFlowCreation + putFlow), so a
// message pair exists at this flow's document — required for the
// flipped GET organizations/:id/flows/:id route (Phase 4 Task 8), which
// postWorkOrderCreation reads before creating (this file's own
// comment names that freeze dependency), to derive it.
// postFlowCreation seeds a default start/complete graph; the
// immediate putFlow overwrites it with the caller's own graph.
async function seedFlow(
    db: MemoryDbAdapter,
    flowId: string,
    graph: StoredGraph,
): Promise<void> {
    const ctx = inPageContext(db, await organizationToken());
    await postFlowCreation(ctx, {
        flowId,
        linkId: generateIdentifier(),
        projectId: generateIdentifier(),
        name: 'Test flow',
    });
    await putFlow(ctx, flowId, {
        name: 'Test flow',
        isLocked: false,
        isAutoLayout: true,
        isAutoFit: true,
        lockTimeout: DEFAULT_LOCK_TIMEOUT,
        nodes: graph.nodes,
        edges: graph.edges,
    });
}

type WoTables = InboxRows;

async function collectTables(
    db: MemoryDbAdapter,
): Promise<WoTables> {
    const ctx = inPageContext(db, await organizationToken());
    return await getInboxRows(ctx);
}

async function setupOneWorkOrder(): Promise<{
    db: MemoryDbAdapter;
    ctx: RequestContext;
    woId: string;
    tables: () => Promise<WoTables>;
}> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await seedHumanMember(db, 'XXZruirZyAOoRpNxaDnpSA', 'Demo Test');
    const ctx = inPageContext(db, await organizationToken());
    await seedFlow(
        db, 'ZOousbbnzpqlxJExVAruYQ', buildLinearGraph([DEMO]),
    );
    const woId = generateIdentifier();
    await createWorkOrderFromFlow(ctx, {
        workOrderId: woId,
        flowLinkId: generateIdentifier(),
        flowId: 'ZOousbbnzpqlxJExVAruYQ',
    });
    const tables = () => collectTables(db);
    return { db, ctx, woId, tables };
}

const DEMO = 'XXZruirZyAOoRpNxaDnpSA';

function member(identityId: Id): Claimant {
    return { identityId, isOrganizationAdmin: false };
}

function admin(identityId: Id): Claimant {
    return { identityId, isOrganizationAdmin: true };
}

function listsOf(
    workOrders: readonly WorkOrder[],
    claims: ReadonlyMap<string, { memberId: string; at: string }>,
    currentMemberIds: ReadonlySet<Id>,
    claimant: Claimant,
): InboxLists {
    return buildInboxItems(
        workOrders, claims, currentMemberIds, claimant,
    );
}

// A work order born at the step `step` describes, created
// by one the rule admits there, its claim released: no
// claim holds it.
async function bornAt(
    db: MemoryDbAdapter,
    creator: Id,
    name: string,
    step: Partial<GraphNode>,
): Promise<Id> {
    const id = generateIdentifier();
    await seedCreatedWorkOrder(db, {
        organization: 'AjdvjuECVZEgZoFajaIEkg',
        id,
        fields: {
            flow_graph: {
                name,
                lockTimeout: DEFAULT_LOCK_TIMEOUT,
                nodes: [
                    buildNode(N_START, 'Start', {
                        isCreate: true,
                    }),
                    buildNode(N_MIDDLE, 'Doing work', step),
                    buildNode(N_FINISH, 'Done', {
                        isArchive: true,
                    }),
                ],
                edges: [],
            },
            position: 1,
        },
        flowId: generateIdentifier(),
        births: [N_START, N_MIDDLE],
        at: nowUtc(),
        token: await organizationToken(creator),
        claim: 'released',
    });
    return id;
}

// Tony, the organization admin, seated as a member, and
// each person named, seated as a member.
async function seatedWorld(
    people: readonly Id[],
): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await seedHumanMember(db, DEMO, 'Demo Test');
    for (const id of people) {
        await seedHumanMember(db, id, 'Seated Member');
    }
    return db;
}

async function removeMember(
    db: MemoryDbAdapter,
    id: Id,
): Promise<void> {
    const ctx = inPageContext(db, await organizationToken());
    const seat = await getHumanMember(ctx, id);
    assert(seat !== null);
    await postMembershipRemoval(ctx, seat.member);
}

function ids(
    items: readonly { id: string }[],
): string[] {
    return items.map(i => i.id);
}

// -- Tests ------------------------------------

Deno.test(
    'buildInboxItems returns three empty lists'
    + ' when there are no work orders',
    () => {
        const lists = buildInboxItems(
            [], new Map(), new Set([DEMO]), admin(DEMO),
        );
        assertEquals(lists.available, []);
        assertEquals(lists.claimed, []);
        assertEquals(lists.archivedByMe, []);
    },
);

Deno.test(
    'an unclaimed active work order is available',
    async () => {
        const { tables } =
            await setupOneWorkOrder();
        const {
            workOrders, memberMap,
        } = await tables();
        const lists = listsOf(
            workOrders, new Map(), new Set([DEMO]), admin(DEMO),
        );
        assertStrictEquals(
            lists.available.length, 1,
        );
        assertEquals(lists.claimed, []);
        assertEquals(lists.archivedByMe, []);
        const item = lists.available[0]!;
        assert(item.kind === 'placed');
        assertStrictEquals(
            item.flowName, 'Test flow',
        );
        assertStrictEquals(
            item.stateName, 'Doing work',
        );
        assertStrictEquals(item.completed, false);
        assertStrictEquals(
            typeof item.lastTransitionedAt,
            'string',
        );
        assertEquals(memberMap.size > 0, true);
    },
);

Deno.test(
    'this member\'s live claim is claimed',
    async () => {
        const { tables, woId } =
            await setupOneWorkOrder();
        const t = await tables();
        assertStrictEquals(
            t.activeClaimsByWo.size, 1,
        );
        const lists = listsOf(
            t.workOrders,
            t.activeClaimsByWo,
            new Set([DEMO]), admin(DEMO),
        );
        assertEquals(ids(lists.available), []);
        assertEquals(ids(lists.claimed), [woId]);
        assertEquals(ids(lists.archivedByMe), []);
    },
);

Deno.test(
    'another member\'s live claim is omitted',
    async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        await seedHumanMember(db, DEMO, 'Demo Test');
        const otherId = generateIdentifier();
        await seedHumanMember(
            db, otherId, 'Other Member',
        );
        await seedFlow(
            db, 'ZOousbbnzpqlxJExVAruYQ',
            buildLinearGraph([DEMO, otherId]),
        );
        const other = inPageContext(
            db, await organizationToken(otherId),
        );
        const woId = generateIdentifier();
        await createWorkOrderFromFlow(other, {
            workOrderId: woId,
            flowLinkId: generateIdentifier(),
            flowId: 'ZOousbbnzpqlxJExVAruYQ',
        });
        const t = await collectTables(db);
        const lists = listsOf(
            t.workOrders,
            t.activeClaimsByWo,
            new Set([DEMO, otherId]), admin(DEMO),
        );
        assertEquals(ids(lists.available), []);
        assertEquals(ids(lists.claimed), []);
        assertEquals(ids(lists.archivedByMe), []);
    },
);

Deno.test(
    'this member\'s archive transition is'
    + ' archived-by-me',
    async () => {
        const { ctx, woId, tables } =
            await setupOneWorkOrder();
        const read = await ctx.GET(
            'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/work-orders/' + woId,
        );
        await ctx.POST(
            'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/work-orders/' + woId
            + '/transition', {
                transitionEventId: 'extra',
                targetState: N_FINISH,
                release: null,
                transitionAt:
                    '2030-01-01T00:00:00.000000Z',
            },
            [read],
        );
        const t = await tables();
        const lists = listsOf(
            t.workOrders,
            t.activeClaimsByWo,
            new Set([DEMO]), admin(DEMO),
        );
        assertEquals(ids(lists.available), []);
        assertEquals(ids(lists.claimed), []);
        assertEquals(ids(lists.archivedByMe), [woId]);
        assert(lists.archivedByMe[0]!.kind === 'placed');
        assertStrictEquals(
            lists.archivedByMe[0]!.completed, true,
        );
    },
);

Deno.test(
    'another member\'s archive is omitted',
    async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        await seedHumanMember(db, DEMO, 'Demo Test');
        const otherId = generateIdentifier();
        await seedHumanMember(
            db, otherId, 'Other Member',
        );
        await seedFlow(
            db, 'ZOousbbnzpqlxJExVAruYQ',
            buildLinearGraph([DEMO, otherId]),
        );
        const other = inPageContext(
            db, await organizationToken(otherId),
        );
        const woId = generateIdentifier();
        await createWorkOrderFromFlow(other, {
            workOrderId: woId,
            flowLinkId: generateIdentifier(),
            flowId: 'ZOousbbnzpqlxJExVAruYQ',
        });
        const read = await other.GET(
            'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/work-orders/' + woId,
        );
        await other.POST(
            'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/work-orders/' + woId
            + '/transition', {
                transitionEventId: 'extra',
                targetState: N_FINISH,
                release: null,
                transitionAt:
                    '2030-01-01T00:00:00.000000Z',
            },
            [read],
        );
        const t = await collectTables(db);
        const lists = listsOf(
            t.workOrders,
            t.activeClaimsByWo,
            new Set([DEMO, otherId]), admin(DEMO),
        );
        assertEquals(ids(lists.available), []);
        assertEquals(ids(lists.claimed), []);
        assertEquals(ids(lists.archivedByMe), []);
    },
);

Deno.test(
    'an unplaced unclaimed head is available',
    async () => {
        const { tables, woId } =
            await setupOneWorkOrder();
        const t = await tables();
        const placed = t.workOrders.find(
            w => w.id === woId,
        )!;
        const unplaced = {
            ...placed,
            id: generateIdentifier(),
            nodeId: generateIdentifier(),
            position: placed.position + 1,
            claim: { state: 'unclaimed' as const },
        };
        const lists = listsOf(
            [placed, unplaced],
            new Map(),
            new Set([DEMO]), admin(DEMO),
        );
        assertEquals(
            lists.available.map(i => [i.id, i.kind]),
            [
                [placed.id, 'placed'],
                [unplaced.id, 'unplaced'],
            ],
        );
        assertEquals(lists.claimed, []);
        assertEquals(lists.archivedByMe, []);
    },
);

Deno.test(
    'available sorts by transition.at ascending',
    async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        await seedHumanMember(db, DEMO, 'Demo Test');
        const ctx = inPageContext(
            db, await organizationToken(),
        );
        await seedFlow(
            db, 'ZOousbbnzpqlxJExVAruYQ',
            buildLinearGraph([DEMO]),
        );
        const first = generateIdentifier();
        const second = generateIdentifier();
        await createWorkOrderFromFlow(ctx, {
            workOrderId: first,
            flowLinkId: generateIdentifier(),
            flowId: 'ZOousbbnzpqlxJExVAruYQ',
        });
        await createWorkOrderFromFlow(ctx, {
            workOrderId: second,
            flowLinkId: generateIdentifier(),
            flowId: 'ZOousbbnzpqlxJExVAruYQ',
        });
        const t = await collectTables(db);
        const lists = listsOf(
            t.workOrders, new Map(), new Set([DEMO]), admin(DEMO),
        );
        assertEquals(ids(lists.available), [
            first, second,
        ]);
    },
);

Deno.test(
    'archived-by-me sorts by transition.at'
    + ' descending',
    async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        await seedHumanMember(db, DEMO, 'Demo Test');
        const ctx = inPageContext(
            db, await organizationToken(),
        );
        await seedFlow(
            db, 'ZOousbbnzpqlxJExVAruYQ',
            buildLinearGraph([DEMO]),
        );
        const older = generateIdentifier();
        const newer = generateIdentifier();
        await createWorkOrderFromFlow(ctx, {
            workOrderId: older,
            flowLinkId: generateIdentifier(),
            flowId: 'ZOousbbnzpqlxJExVAruYQ',
        });
        await createWorkOrderFromFlow(ctx, {
            workOrderId: newer,
            flowLinkId: generateIdentifier(),
            flowId: 'ZOousbbnzpqlxJExVAruYQ',
        });
        async function finish(
            id: string, at: string,
        ): Promise<void> {
            const read = await ctx.GET(
                'organizations/AjdvjuECVZEgZoFajaIEkg'
                + '/work-orders/' + id,
            );
            await ctx.POST(
                'organizations/AjdvjuECVZEgZoFajaIEkg'
                + '/work-orders/' + id
                + '/transition', {
                    transitionEventId: generateIdentifier(),
                    targetState: N_FINISH,
                    release: null,
                    transitionAt: at,
                },
                [read],
            );
        }
        await finish(
            older, '2030-01-01T00:00:00.000000Z',
        );
        await finish(
            newer, '2031-01-01T00:00:00.000000Z',
        );
        const t = await collectTables(db);
        const lists = listsOf(
            t.workOrders,
            t.activeClaimsByWo,
            new Set([DEMO]), admin(DEMO),
        );
        assertEquals(ids(lists.archivedByMe), [
            newer, older,
        ]);
    },
);

Deno.test(
    'buildInboxItems carries the current'
    + " node's task instructions",
    async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        await seedHumanMember(db, DEMO, 'Demo Test');
        const ctx = inPageContext(
            db, await organizationToken(),
        );
        await seedFlow(db, 'ZOousbbnzpqlxJExVAruYQ', {
            nodes: [
                buildNode(N_START, 'Start', {
                    isCreate: true,
                }),
                buildNode(N_MIDDLE, 'Doing work', {
                    memberIds: [DEMO],
                    taskInstructions:
                        '# Verify totals',
                }),
                buildNode(N_FINISH, 'Done', {
                    isArchive: true,
                }),
            ],
            edges: [
                buildEdge(
                    'YiJPbufDpkyrZcZCYbUJpg',
                    N_START, N_MIDDLE,
                ),
                buildEdge(E2, N_MIDDLE, N_FINISH),
            ],
        });
        await createWorkOrderFromFlow(ctx, {
            workOrderId: generateIdentifier(),
            flowLinkId: generateIdentifier(),
            flowId: 'ZOousbbnzpqlxJExVAruYQ',
        });
        const t = await collectTables(db);
        const lists = listsOf(
            t.workOrders, new Map(), new Set([DEMO]), admin(DEMO),
        );
        assert(lists.available[0]!.kind === 'placed');
        assertStrictEquals(
            lists.available[0]!.taskInstructions,
            '# Verify totals',
        );
    },
);

Deno.test(
    'buildInboxItems leaves taskInstructions'
    + ' empty when the node has none',
    async () => {
        const { tables } =
            await setupOneWorkOrder();
        const t = await tables();
        const lists = listsOf(
            t.workOrders, new Map(), new Set([DEMO]), admin(DEMO),
        );
        assert(lists.available[0]!.kind === 'placed');
        assertStrictEquals(
            lists.available[0]!.taskInstructions, '',
        );
    },
);

Deno.test(
    'buildInboxItems keeps deriving after an'
    + ' edge delete and undo restore the graph',
    async () => {
        const { ctx, tables } =
            await setupOneWorkOrder();
        const graph = buildLinearGraph([DEMO]);
        await putFlow(
            ctx, 'ZOousbbnzpqlxJExVAruYQ',
            {
                name: 'Test flow',
                isLocked: false,
                isAutoLayout: true,
                isAutoFit: true,
                lockTimeout: DEFAULT_LOCK_TIMEOUT,
                nodes: graph.nodes,
                edges: graph.edges.filter(
                    e => e.id !== E2,
                ),
            },
        );
        const undoHead = await ctx.GET<unknown>(
            organizationItem(
                ctx, 'flows',
                'ZOousbbnzpqlxJExVAruYQ',
            ),
        );
        await ctx.POST(
            organizationItem(
                ctx, 'flows',
                'ZOousbbnzpqlxJExVAruYQ',
            ) + '/undo',
            {
                eventId: generateIdentifier(),
                at: nowUtc(),
            },
            [undoHead],
        );
        await createWorkOrderFromFlow(ctx, {
            workOrderId: generateIdentifier(),
            flowLinkId: generateIdentifier(),
            flowId: 'ZOousbbnzpqlxJExVAruYQ',
        });
        const t = await tables();
        assertStrictEquals(t.workOrders.length, 2);
        const lists = listsOf(
            t.workOrders, new Map(), new Set([DEMO]), admin(DEMO),
        );
        assertStrictEquals(
            lists.available.length, 2,
        );
    },
);

Deno.test(
    'a former member\'s live claim is omitted'
    + ' and derivation does not throw (WB3)',
    async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        await seedHumanMember(db, DEMO, 'Demo Test');
        const leaverId = generateIdentifier();
        await seedHumanMember(
            db, leaverId, 'Lisa Leaver',
        );
        const flowId = generateIdentifier();
        await seedFlow(db, flowId, {
            nodes: [
                buildNode(N_START, 'Start', {
                    isCreate: true,
                }),
                buildNode(N_MIDDLE, 'Doing work', {
                    memberIds: [leaverId],
                }),
                buildNode(N_FINISH, 'Done', {
                    isArchive: true,
                }),
            ],
            edges: [
                buildEdge(
                    generateIdentifier(),
                    N_START, N_MIDDLE,
                ),
                buildEdge(E2, N_MIDDLE, N_FINISH),
            ],
        });
        const leaverCtx = inPageContext(
            db, await organizationToken(leaverId),
        );
        await createWorkOrderFromFlow(leaverCtx, {
            workOrderId: generateIdentifier(),
            flowLinkId: generateIdentifier(),
            flowId,
        });
        const admin = inPageContext(
            db, await organizationToken(),
        );
        const leaver = await getHumanMember(
            admin, leaverId,
        );
        assert(leaver !== null);
        await postMembershipRemoval(admin, leaver.member);
        const t = await collectTables(db);
        const lists = listsOf(
            t.workOrders,
            t.activeClaimsByWo,
            new Set([DEMO]),
            { identityId: DEMO, isOrganizationAdmin: true },
        );
        assertEquals(lists.available, []);
        assertEquals(lists.claimed, []);
        assertEquals(lists.archivedByMe, []);
    },
);

Deno.test('the inbox reads heads only', async () => {
    const { db } = await setupOneWorkOrder();
    const { ctx, sent } = recordedContext(
        db, await organizationToken(),
    );
    await getInboxRows(ctx);
    assertEquals(
        sent.filter((request) =>
            /\/work-orders\/[^/]+\//.test(request.path)),
        [],
    );
});

Deno.test(
    'an inbox item names the head\'s node and'
    + ' last transition time',
    async () => {
        const { tables, woId } =
            await setupOneWorkOrder();
        const t = await tables();
        const wo = t.workOrders.find(
            w => w.id === woId,
        )!;
        const lists = listsOf(
            [wo], t.activeClaimsByWo, new Set([DEMO]), admin(DEMO),
        );
        const item = lists.claimed[0]!;
        const node = wo.flowGraph.nodes.find(
            n => n.id === wo.nodeId,
        )!;
        assert(item.kind === 'placed');
        assertStrictEquals(item.stateName, node.name);
        assertStrictEquals(
            item.lastTransitionedAt, wo.transition.at,
        );
    },
);

Deno.test(
    'a lapsed claim is available, not claimed',
    async () => {
        const db = memoryDbAdapter();
        await seedAdminSchema(db);
        await seedHumanMember(db, DEMO, 'Demo Test');
        const ctx = inPageContext(
            db, await organizationToken(),
        );
        await seedFlow(
            db, 'ZOousbbnzpqlxJExVAruYQ',
            buildLinearGraph([DEMO]),
        );
        const graph = buildLinearGraph([DEMO]);
        await putFlow(ctx, 'ZOousbbnzpqlxJExVAruYQ', {
            name: 'Test flow',
            isLocked: false,
            isAutoLayout: true,
            isAutoFit: true,
            lockTimeout: 0,
            nodes: graph.nodes,
            edges: graph.edges,
        });
        const woId = generateIdentifier();
        await createWorkOrderFromFlow(ctx, {
            workOrderId: woId,
            flowLinkId: generateIdentifier(),
            flowId: 'ZOousbbnzpqlxJExVAruYQ',
        });
        const t = await getInboxRows(ctx);
        const wo = t.workOrders.find(
            w => w.id === woId,
        )!;
        assertStrictEquals(wo.claim.state, 'claimed');
        assertEquals(
            t.activeClaimsByWo.has(woId), false,
        );
        const lists = listsOf(
            [wo], t.activeClaimsByWo, new Set([DEMO]), admin(DEMO),
        );
        assertEquals(ids(lists.available), [woId]);
        assertEquals(ids(lists.claimed), []);
    },
);

Deno.test(
    'an unplaced head renders as a degraded row'
    + ' and the inbox still renders',
    async () => {
        const { tables, woId } =
            await setupOneWorkOrder();
        const t = await tables();
        const placed = t.workOrders.find(
            w => w.id === woId,
        )!;
        const unplaced = {
            ...placed,
            id: generateIdentifier(),
            nodeId: generateIdentifier(),
            position: placed.position + 1,
            claim: { state: 'unclaimed' as const },
        };
        const lists = listsOf(
            [placed, unplaced],
            new Map(),
            new Set([DEMO]), admin(DEMO),
        );
        const items = [
            ...lists.available,
            ...lists.claimed,
        ];
        const captured = buildInboxLists(
            [{ kind: 'available', items }],
            { kind: 'none' },
            NO_PILL,
            NO_STEP_TIMES,
        ).toString();
        const [, firstRow, secondRow] =
            captured.split('class="list-detail-row ');
        assert(firstRow !== undefined);
        assert(secondRow !== undefined);
        const placedRow = firstRow.includes(
            'data-work-order-card="' + placed.id + '"',
        ) ? firstRow : secondRow;
        const unplacedRow = placedRow === firstRow
            ? secondRow : firstRow;
        for (const present of [
            'data-work-order-card="' + placed.id + '"',
            'href=', 'cursor-pointer',
            'Doing work',
        ]) {
            assertStringIncludes(placedRow, present);
        }
        for (const present of [
            'class="badge badge-warning text-xs"',
            'State unknown', 'Test flow',
            'Work order <code class="displayed-id">'
            + unplaced.id + '</code>',
        ]) {
            assertStringIncludes(unplacedRow, present);
        }
        for (const absent of [
            'data-work-order-card', 'href=',
            'cursor-pointer',
        ]) {
            assertEquals(
                unplacedRow.includes(absent),
                false, absent,
            );
        }
    },
);

// Three work orders per list, each list's input in the
// reverse of the order its sort would give.
async function reversedWorkOrders(): Promise<{
    workOrders: WorkOrder[];
    claims: Map<string, ActiveClaim>;
}> {
    const { tables, woId } = await setupOneWorkOrder();
    const t = await tables();
    const base = t.workOrders.find((w) => w.id === woId)!;
    const claims = new Map<string, ActiveClaim>();
    function variant(
        id: string,
        nodeId: string,
        at: string,
        position: number,
    ): WorkOrder {
        return {
            ...base,
            id,
            nodeId,
            position,
            transition: { memberId: DEMO, at },
            claim: { state: 'unclaimed' },
        };
    }
    const available = ['av-3', 'av-2', 'av-1'].map(
        (id, i) => variant(
            id, N_MIDDLE,
            '2030-01-0' + (3 - i) + 'T00:00:00.000000Z',
            10 + i,
        ),
    );
    const claimed = ['cl-3', 'cl-2', 'cl-1'].map(
        (id, i) => {
            claims.set(id, {
                memberId: DEMO,
                at: '2030-01-01T00:00:00.000000Z',
            });
            return variant(
                id, N_MIDDLE,
                '2030-01-0' + (3 - i) + 'T00:00:00.000000Z',
                i + 1,
            );
        },
    );
    const archived = ['ar-3', 'ar-2', 'ar-1'].map(
        (id, i) => variant(
            id, N_FINISH,
            '2030-01-0' + (i + 1) + 'T00:00:00.000000Z',
            20 + i,
        ),
    );
    return {
        workOrders: [
            available[0]!, claimed[0]!, archived[0]!,
            available[1]!, claimed[1]!, archived[1]!,
            available[2]!, claimed[2]!, archived[2]!,
        ],
        claims,
    };
}

Deno.test(
    'partitionInboxItems keeps input order',
    async () => {
        const { workOrders, claims } =
            await reversedWorkOrders();
        const lists = partitionInboxItems(
            workOrders, claims, new Set([DEMO]), admin(DEMO),
        );
        assertEquals(
            ids(lists.available),
            ['av-3', 'av-2', 'av-1'],
        );
        assertEquals(
            ids(lists.claimed),
            ['cl-3', 'cl-2', 'cl-1'],
        );
        assertEquals(
            ids(lists.archivedByMe),
            ['ar-3', 'ar-2', 'ar-1'],
        );
    },
);

Deno.test(
    'buildInboxItems still sorts',
    async () => {
        const { workOrders, claims } =
            await reversedWorkOrders();
        const lists = buildInboxItems(
            workOrders, claims, new Set([DEMO]), admin(DEMO),
        );
        assertEquals(
            ids(lists.available),
            ['av-1', 'av-2', 'av-3'],
        );
        assertEquals(
            ids(lists.claimed),
            ['cl-1', 'cl-2', 'cl-3'],
        );
        assertEquals(
            ids(lists.archivedByMe),
            ['ar-1', 'ar-2', 'ar-3'],
        );
    },
);

// -- The rule ---------------------------------
// Available holds an unclaimed work order only at a step
// where the rule (shared/step-claimants.ts) lets me claim,
// judged on the full read's own roster.

// The ids in a claimant's Available.
function availableTo(t: WoTables, claimant: Claimant): string[] {
    return ids(listsOf(
        t.workOrders, t.activeClaimsByWo,
        t.currentMemberIds, claimant,
    ).available);
}

Deno.test(
    'a step listing only Sarah is in her Available, not in'
    + ' an organization admin\'s',
    async () => {
        const sarah = generateIdentifier();
        const db = await seatedWorld([sarah]);
        const woId = await bornAt(
            db, sarah, 'Test flow', { memberIds: [sarah] },
        );
        const t = await collectTables(db);
        assertEquals(availableTo(t, member(sarah)), [woId]);
        assertEquals(availableTo(t, admin(DEMO)), []);
    },
);

Deno.test(
    'a step that lists nobody is in an organization admin\'s'
    + ' Available, not in a member\'s',
    async () => {
        const lisa = generateIdentifier();
        const db = await seatedWorld([lisa]);
        const woId = await bornAt(
            db, DEMO, 'Test flow', { memberIds: [] },
        );
        const t = await collectTables(db);
        assertEquals(availableTo(t, admin(DEMO)), [woId]);
        assertEquals(availableTo(t, member(lisa)), []);
    },
);

Deno.test(
    'where a step lists only a person who has left, an'
    + ' organization admin sees the row and a member does not',
    async () => {
        const gone = generateIdentifier();
        const lisa = generateIdentifier();
        const db = await seatedWorld([gone, lisa]);
        await removeMember(db, gone);
        const woId = await bornAt(
            db, DEMO, 'Test flow', { memberIds: [gone] },
        );
        const t = await collectTables(db);
        assertEquals(availableTo(t, admin(DEMO)), [woId]);
        assertEquals(availableTo(t, member(lisa)), []);
    },
);

Deno.test(
    'a departed person and a current AI seat: an organization'
    + ' admin sees the row, the AI seat sees it, a member does'
    + ' not',
    async () => {
        const gone = generateIdentifier();
        const lisa = generateIdentifier();
        const ai = generateIdentifier();
        const db = await seatedWorld([gone, lisa]);
        await seedAIMember(db, ai, 'Claude');
        await removeMember(db, gone);
        const woId = await bornAt(db, DEMO, 'Test flow', {
            memberIds: [gone],
            agentIds: [ai],
        });
        const t = await collectTables(db);
        assertEquals(availableTo(t, admin(DEMO)), [woId]);
        assertEquals(availableTo(t, member(ai)), [woId]);
        assertEquals(availableTo(t, member(lisa)), []);
    },
);

Deno.test(
    'work under a lapsed claim at a step that lists me is'
    + ' available to me',
    async () => {
        const sarah = generateIdentifier();
        const lisa = generateIdentifier();
        const jessica = generateIdentifier();
        const db = await seatedWorld([sarah, lisa, jessica]);
        const graph = buildLinearGraph([sarah, lisa]);
        await seedFlow(db, 'ZOousbbnzpqlxJExVAruYQ', graph);
        await putFlow(
            inPageContext(db, await organizationToken()),
            'ZOousbbnzpqlxJExVAruYQ',
            {
                name: 'Test flow',
                isLocked: false,
                isAutoLayout: true,
                isAutoFit: true,
                lockTimeout: 0,
                nodes: graph.nodes,
                edges: graph.edges,
            },
        );
        const woId = generateIdentifier();
        await createWorkOrderFromFlow(
            inPageContext(db, await organizationToken(sarah)),
            {
                workOrderId: woId,
                flowLinkId: generateIdentifier(),
                flowId: 'ZOousbbnzpqlxJExVAruYQ',
            },
        );
        const t = await collectTables(db);
        const wo = t.workOrders.find((w) => w.id === woId)!;
        assertStrictEquals(wo.claim.state, 'claimed');
        assertEquals(t.activeClaimsByWo.has(woId), false);
        assertEquals(availableTo(t, member(lisa)), [woId]);
        assertEquals(availableTo(t, member(jessica)), []);
    },
);

Deno.test(
    'my live claim at a step that lists only Sarah stays in my'
    + ' Claimed and is in nobody\'s Available',
    async () => {
        const sarah = generateIdentifier();
        const lisa = generateIdentifier();
        const db = await seatedWorld([sarah, lisa]);
        const woId = await bornAt(
            db, sarah, 'Test flow', { memberIds: [sarah] },
        );
        const t = await collectTables(db);
        const mine = new Map([
            [woId, { memberId: lisa, at: nowUtc() }],
        ]);
        const lists = listsOf(
            t.workOrders, mine, t.currentMemberIds, member(lisa),
        );
        assertEquals(ids(lists.claimed), [woId]);
        assertEquals(ids(lists.available), []);
        for (const claimant of [member(sarah), admin(DEMO)]) {
            assertEquals(ids(listsOf(
                t.workOrders, mine, t.currentMemberIds, claimant,
            ).available), []);
        }
    },
);

Deno.test(
    'a work order born with two births at a step that lists'
    + ' LISTED is in their Available',
    async () => {
        const listed = generateIdentifier();
        const creator = generateIdentifier();
        const db = await seatedWorld([listed, creator]);
        await seedFlow(
            db, 'ZOousbbnzpqlxJExVAruYQ',
            buildLinearGraph([listed]),
        );
        const woId = generateIdentifier();
        await createWorkOrderFromFlow(
            inPageContext(db, await organizationToken(creator)),
            {
                workOrderId: woId,
                flowLinkId: generateIdentifier(),
                flowId: 'ZOousbbnzpqlxJExVAruYQ',
            },
        );
        const t = await collectTables(db);
        const wo = t.workOrders.find((w) => w.id === woId)!;
        assertStrictEquals(wo.claim.state, 'unclaimed');
        assertEquals(availableTo(t, member(listed)), [woId]);
        assertEquals(availableTo(t, member(creator)), []);
    },
);

Deno.test(
    'a search answer\'s rows split by the rule, with the'
    + ' current members of the last full read: a matched row'
    + ' at a step that does not admit me is in no list',
    async () => {
        const sarah = generateIdentifier();
        const db = await seatedWorld([sarah]);
        const mine = await bornAt(
            db, DEMO, 'Intake', { memberIds: [DEMO] },
        );
        const hers = await bornAt(
            db, sarah, 'Intake', { memberIds: [sarah] },
        );
        const ctx = inPageContext(db, await organizationToken());
        const all = await getInboxRows(ctx);
        const rows = await queryInboxRows(
            ctx, 'intake', all.memberMap, all.currentMemberIds,
        );
        assertStrictEquals(
            rows.currentMemberIds, all.currentMemberIds,
        );
        assertEquals(
            ids(rows.workOrders).toSorted(),
            [mine, hers].toSorted(),
        );
        const lists = partitionInboxItems(
            rows.workOrders, rows.activeClaimsByWo,
            rows.currentMemberIds, admin(DEMO),
        );
        assertEquals(ids(lists.available), [mine]);
        assertEquals(ids(lists.claimed), []);
        assertEquals(ids(lists.archivedByMe), []);
    },
);
