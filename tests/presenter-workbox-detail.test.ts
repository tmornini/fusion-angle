import {
    assert,
    assertEquals,
    assertMatch,
    assertStrictEquals,
    assertStringIncludes,
    assertThrows,
} from '@std/assert';
import { buildPageUrl } from '../web-app/app/navigation.ts';
import { escapeForHtml } from '../web-app/app/safe-html.ts';
import { idLabel } from '../web-app/app/presenters/id-label.ts';
import {
    nowUtc,
    storedWorkOrderFlowGraph,
    DEFAULT_LOCK_TIMEOUT,
    type WorkOrderFlowGraph,
    type GraphNode,
    type GraphEdge,
    type NodeAttribute,
    type AttributeType,
    type Id,
    type Member,
    type WorkOrderEventEntity,
} from '../shared/types.ts';
import {
    fieldValuesByEventFromHistory,
    type CreationTransition,
    type StepTransition,
    type TransitionEvent,
    type StateFieldValue,
    type WorkOrder,
} from
'../client/work-orders-queries.ts';
import type {
    RecordAttribute,
} from '../client/record-attributes.ts';
import type {
    ConstraintViolation,
} from '../shared/record-constraints.ts';
import {
    WorkboxDetailPresenter,
    buildAttributeInputHtml,
    buildWorkOrderBoxEmpty,
    buildWorkOrderBoxFailed,
    buildWorkOrderBoxLoading,
} from
'../web-app/app/presenters/workbox-detail.ts';
import {
    makeHumanMember,
} from './member-fixtures.ts';
import { responseMessage } from './fixtures/response-message.ts';

// WorkboxDetailPresenter is pure: the constructor
// takes the work order, transition events, per-event
// field values, the active claim (or null), a
// memberMap, the current member id, whether the
// rule lets that member claim, and the attribute
// map; buildPage() returns SafeHtml.
// The work order arrives as the parsed domain model
// — the adapter already validated the flow graph.

function makeAttributeRef(
    overrides: Partial<NodeAttribute> = {},
): NodeAttribute {
    return {
        attributeId: 'UQBiHFcwJeCDSnmkPBoYRA',
        mode: 'editable',
        isRequired: false,
        ...overrides,
    };
}

function makeAttribute(
    overrides: Partial<RecordAttribute> = {},
): RecordAttribute {
    const attributeType: AttributeType =
        overrides.attributeType ?? 'text';
    return {
        id: 'UQBiHFcwJeCDSnmkPBoYRA',
        organizationId: 'AjdvjuECVZEgZoFajaIEkg',
        recordId: 'rbfHGatkwQzGZJVXKJEeyw',
        name: 'Notes',
        attributeType,
        sortOrder: 0,
        options: [],
        constraints: [],
        readRoles: ['member', 'admin'],
        writeRoles: ['member', 'admin'],
        ...overrides,
    };
}

function makeNode(
    overrides: Partial<GraphNode> = {},
): GraphNode {
    return {
        id: 'n-1',
        name: 'Triage',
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

function makeEdge(
    overrides: Partial<GraphEdge> = {},
): GraphEdge {
    return {
        id: 'e-1',
        name: 'Approve',
        fromNodeId: 'n-1',
        toNodeId: 'n-2',
        ...overrides,
    };
}

function makeFlowGraph(
    overrides: Partial<WorkOrderFlowGraph> = {},
): WorkOrderFlowGraph {
    return {
        name: 'Expense approval',
        lockTimeout: DEFAULT_LOCK_TIMEOUT,
        nodes: [
            makeNode({
                id: 'n-1', name: 'Triage',
            }),
            makeNode({
                id: 'n-2', name: 'Done',
                isArchive: true,
            }),
        ],
        edges: [
            makeEdge({
                id: 'e-1', name: 'Approve',
                fromNodeId: 'n-1', toNodeId: 'n-2',
            }),
        ],
        ...overrides,
    };
}

function makeWorkOrder(
    graph: WorkOrderFlowGraph,
    overrides: Partial<WorkOrder> = {},
): WorkOrder {
    return {
        message: responseMessage({
            id: 'wo-1',
            organization_id: 'AjdvjuECVZEgZoFajaIEkg',
            flow_graph: storedWorkOrderFlowGraph(graph),
            position: 0,
            state: graph.nodes[0]!.id,
            transition: {
                member_id: 'pjQzgITAPDQVyvCVpzpIfQ',
                at: '2026-04-01T12:00:00.000000Z',
            },
            events: [],
        }),
        id: 'wo-1',
        organizationId: 'AjdvjuECVZEgZoFajaIEkg',
        flowGraph: graph,
        position: 0,
        nodeId: graph.nodes[0]!.id,
        transition: {
            memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
            at: '2026-04-01T12:00:00.000000Z',
        },
        claim: { state: 'unclaimed' },
        ...overrides,
    };
}

function makeCreation(
    overrides: Partial<CreationTransition> = {},
): TransitionEvent {
    return {
        kind: 'creation',
        id: 't-1',
        workOrderId: 'wo-1',
        toNodeId: 'n-1',
        memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
        at: '2026-04-01T12:00:00.000000Z',
        ...overrides,
    };
}

function makeStep(
    overrides: Partial<StepTransition> = {},
): TransitionEvent {
    return {
        kind: 'step',
        id: 't-2',
        workOrderId: 'wo-1',
        fromNodeId: 'n-1',
        toNodeId: 'n-2',
        memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
        at: '2026-04-01T12:00:00.000000Z',
        ...overrides,
    };
}

function makeMemberMap(
    members: Member[],
): Map<Id, Member> {
    return new Map(
        members.map(
            w => [w.idForLink(), w],
        ),
    );
}

function makeAttributeMap(
    attributes: RecordAttribute[],
): ReadonlyMap<string, RecordAttribute> {
    return new Map(
        attributes.map(
            a => [a.id, a] as const,
        ),
    );
}

const MEMBER_MAP = makeMemberMap([
    makeHumanMember('pjQzgITAPDQVyvCVpzpIfQ', 'Ada Park'),
    makeHumanMember('pnKMhTzcIZVQQBIoQlyAfw', 'Bo Park'),
]);

function makePresenter(
    args: {
        graph?: WorkOrderFlowGraph;
        workOrder?: WorkOrder;
        transitions?: TransitionEvent[];
        fieldValues?:
            Map<Id, StateFieldValue[]>;
        activeClaim?:
            { memberId: Id; at: string } | null;
        currentMemberId?: string;
        claimable: boolean;
        isAdmin?: boolean;
        attributes?: RecordAttribute[];
        instanceValues?:
            ReadonlyMap<string, string> | null;
        binding?: {
            instanceId: string;
            recordTypeId: string;
        } | null;
        pickerItems?: readonly {
            id: string;
            fields: readonly {
                name: string;
                value: string;
            }[];
        }[];
        conflictNotice?: string | null;
    },
): WorkboxDetailPresenter {
    const graph = args.graph ?? makeFlowGraph();
    const workOrder =
        args.workOrder ?? makeWorkOrder(graph);
    const transitions = args.transitions ?? [
        makeCreation(),
    ];
    const attributes = args.attributes ?? [];
    // Default bound with empty head so existing
    // attribute-input tests keep fields enabled.
    const instanceValues =
        args.instanceValues !== undefined
            ? args.instanceValues
            : new Map<string, string>();
    const binding = args.binding !== undefined
        ? args.binding
        : {
            instanceId: 'inst-1',
            recordTypeId: 'sjWcXwYGlgxxJOHxzMoUow',
        };
    return new WorkboxDetailPresenter(
        workOrder,
        transitions,
        args.fieldValues ?? new Map(),
        args.activeClaim ?? null,
        MEMBER_MAP,
        args.currentMemberId ?? 'pjQzgITAPDQVyvCVpzpIfQ',
        args.claimable,
        args.isAdmin ?? false,
        makeAttributeMap(attributes),
        instanceValues,
        binding,
        args.pickerItems ?? [],
        args.conflictNotice ?? null,
    );
}

// buildAttributeInputHtml (the exported helper)

Deno.test(
    'buildAttributeInputHtml renders a text input'
    + ' carrying the attribute id',
    () => {
        const ref = makeAttributeRef({
            attributeId: 'a-x',
        });
        const attribute = makeAttribute({
            id: 'a-x', attributeType: 'text',
        });
        const out = buildAttributeInputHtml(
            ref, attribute,
        ).toString();
        assertMatch(out, /<input/);
        assertMatch(out, /type="text"/);
        assertMatch(
            out, /data-attribute-id="a-x"/,
        );
        assert(!out.includes('required'));
    },
);

Deno.test(
    'buildAttributeInputHtml pre-fills value from'
    + ' the instance head',
    () => {
        const ref = makeAttributeRef({
            attributeId: 'a-x',
        });
        const attribute = makeAttribute({
            id: 'a-x', attributeType: 'text',
        });
        const out = buildAttributeInputHtml(
            ref, attribute, 'hello',
        ).toString();
        assertMatch(out, /value="hello"/);
    },
);

Deno.test(
    'buildAttributeInputHtml force-disables'
    + ' without bind-prompt copy',
    () => {
        const ref = makeAttributeRef();
        const attribute = makeAttribute();
        const out = buildAttributeInputHtml(
            ref, attribute, 'kept', true,
        ).toString();
        assertMatch(out, /disabled/);
        assertMatch(out, /value="kept"/);
        assert(
            !out.includes('Bind an instance'),
        );
    },
);

Deno.test(
    'buildPage pre-fills inputs from instance'
    + ' values and shows a bound badge',
    () => {
        const attr = makeAttribute({
            id: 'UQBiHFcwJeCDSnmkPBoYRA',
            name: 'Notes',
            attributeType: 'text',
        });
        const graph = makeFlowGraph({
            nodes: [
                makeNode({
                    id: 'n-1',
                    name: 'Triage',
                    attributes: [
                        makeAttributeRef({
                            attributeId: 'UQBiHFcwJeCDSnmkPBoYRA',
                        }),
                    ],
                }),
            ],
        });
        const presenter = makePresenter({
            claimable: true,
            graph,
            attributes: [attr],
            instanceValues: new Map([
                ['UQBiHFcwJeCDSnmkPBoYRA', 'from-head'],
            ]),
            binding: {
                instanceId: 'inst-xyz',
                recordTypeId: 'rt-cust',
            },
            activeClaim: {
                memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
                at: '2026-04-01T12:00:00.000000Z',
            },
        });
        const out = presenter.buildPage('review')
            .toString();
        assertMatch(out, /value="from-head"/);
        assertMatch(out, /data-binding="bound"/);
        assertMatch(
            out,
            /Instance <code class="displayed-id">inst-xyz<\/code>/,
        );
        assertMatch(out, /title="type rt-cust"/);
    },
);

Deno.test('the binding badge links to its instance', () => {
    const out = makePresenter({
        claimable: true,
        binding: {
            instanceId: 'inst-xyz',
            recordTypeId: 'rt-cust',
        },
    }).buildPage('review').toString();
    const badge = out.match(
        /<a\b([^>]*data-binding="bound"[^>]*)>([\s\S]*?)<\/a>/,
    );
    assert(badge !== null, 'the bound badge is an <a>');
    const [, attributes, text] = badge;
    const href = escapeForHtml(buildPageUrl('records', {
        id: 'rt-cust',
        instance: 'inst-xyz',
    }));
    assertStringIncludes(attributes!, `href="${href}"`);
    assertStringIncludes(
        attributes!, 'class="badge badge-success"',
    );
    assertStringIncludes(
        text!, idLabel('Instance', 'inst-xyz').toString(),
    );
});

Deno.test(
    'buildPage claimed-by-me enables fields'
    + ' and omits bind chrome',
    () => {
        const attr = makeAttribute({
            id: 'UQBiHFcwJeCDSnmkPBoYRA',
            name: 'Notes',
            attributeType: 'text',
        });
        const graph = makeFlowGraph({
            nodes: [
                makeNode({
                    id: 'n-1',
                    name: 'Triage',
                    attributes: [
                        makeAttributeRef({
                            attributeId:
                                'UQBiHFcwJeCDSnmkPBoYRA',
                        }),
                    ],
                }),
            ],
        });
        const presenter = makePresenter({
            claimable: true,
            graph,
            attributes: [attr],
            instanceValues: new Map([
                ['UQBiHFcwJeCDSnmkPBoYRA', 'from-head'],
            ]),
            binding: null,
            activeClaim: {
                memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
                at: '2026-04-01T12:00:00.000000Z',
            },
            currentMemberId:
                'pjQzgITAPDQVyvCVpzpIfQ',
        });
        const out = presenter.buildPage('review')
            .toString();
        assert(
            !out.includes('data-dialog-open="bind-instance"'),
        );
        assert(
            !out.includes('id="bind-instance-dialog"'),
        );
        assert(!out.includes('Bind instance'));
        assert(!out.includes('unclaim-btn'));
        assert(!out.includes('Release Work Order'));
        assert(
            !out.includes('Bind an instance before'),
        );
        assertMatch(out, /value="from-head"/);
        const notes = out.match(
            /id="wo-attr-UQBiHFcwJeCDSnmkPBoYRA"[\s\S]*?>/,
        );
        assert(notes);
        assertEquals(
            notes[0]!.includes('disabled'), false,
        );
    },
);

Deno.test(
    'buildAttributeInputHtml adds the required'
    + ' attribute for required refs',
    () => {
        const ref = makeAttributeRef({
            isRequired: true,
        });
        const attribute = makeAttribute();
        const out = buildAttributeInputHtml(
            ref, attribute,
        ).toString();
        assertMatch(out, /required/);
    },
);

Deno.test(
    'buildAttributeInputHtml renders a number'
    + ' input for the number attribute type',
    () => {
        const ref = makeAttributeRef();
        const attribute = makeAttribute({
            attributeType: 'number',
        });
        const out = buildAttributeInputHtml(
            ref, attribute,
        ).toString();
        assertMatch(out, /<input/);
        assertMatch(out, /type="number"/);
    },
);

Deno.test(
    'buildAttributeInputHtml renders a date input'
    + ' for the date attribute type',
    () => {
        const ref = makeAttributeRef();
        const attribute = makeAttribute({
            attributeType: 'date',
        });
        const out = buildAttributeInputHtml(
            ref, attribute,
        ).toString();
        assertMatch(out, /<input/);
        assertMatch(out, /type="date"/);
    },
);

Deno.test(
    'buildAttributeInputHtml renders a select with'
    + ' one option per choice plus a placeholder',
    () => {
        const ref = makeAttributeRef();
        const attribute = makeAttribute({
            attributeType: 'select',
            options: ['Low', 'High'],
        });
        const out = buildAttributeInputHtml(
            ref, attribute,
        ).toString();
        assertMatch(out, /<select/);
        assertMatch(out, /Select\.\.\./);
        assertMatch(out, /value="Low"/);
        assertMatch(out, /value="High"/);
    },
);

Deno.test(
    'buildAttributeInputHtml renders a radio group'
    + ' with one collectable input per option',
    () => {
        const ref = makeAttributeRef();
        const attribute = makeAttribute({
            attributeType: 'radio',
            options: ['Low', 'High'],
        });
        const out = buildAttributeInputHtml(
            ref, attribute,
        ).toString();
        assertMatch(out, /type="radio"/);
        assertMatch(out, /name="UQBiHFcwJeCDSnmkPBoYRA"/);
        assertMatch(out, /data-attribute-id="UQBiHFcwJeCDSnmkPBoYRA"/);
        assertMatch(out, /value="Low"/);
        assertMatch(out, /value="High"/);
    },
);

Deno.test(
    'buildAttributeInputHtml renders a bare'
    + ' checkbox input for the checkbox type',
    () => {
        const ref = makeAttributeRef();
        const attribute = makeAttribute({
            attributeType: 'checkbox',
        });
        const out = buildAttributeInputHtml(
            ref, attribute,
        ).toString();
        assertMatch(out, /type="checkbox"/);
        assert(!out.includes('class="input"'));
    },
);

Deno.test(
    'buildAttributeInputHtml renders readonly and'
    + ' disabled attributes for a readonly ref',
    () => {
        const ref = makeAttributeRef({
            mode: 'readonly',
        });
        const attribute = makeAttribute();
        const out = buildAttributeInputHtml(
            ref, attribute,
        ).toString();
        assertMatch(out, /readonly/);
    },
);

Deno.test(
    'buildAttributeInputHtml on a readonly select'
    + ' emits the disabled attribute',
    () => {
        const ref = makeAttributeRef({
            mode: 'readonly',
        });
        const attribute = makeAttribute({
            attributeType: 'select',
            options: ['A'],
        });
        const out = buildAttributeInputHtml(
            ref, attribute,
        ).toString();
        assertMatch(out, /disabled/);
    },
);

// WorkboxDetailPresenter: getters + buildPage

Deno.test(
    'WorkboxDetailPresenter exposes id and flow'
    + ' name from the work order',
    () => {
        const presenter = makePresenter({ claimable: true });
        assertStrictEquals(presenter.idValue(), 'wo-1');
        assertStrictEquals(
            presenter.flowNameText(),
            'Expense approval',
        );
    },
);

Deno.test(
    'renderableAttributes are the current node'
    + ' refs and buildPage renders a labeled input'
    + ' per required attribute with a marker',
    () => {
        const amountAttr = makeAttribute({
            id: 'a-amt',
            name: 'Amount',
            attributeType: 'number',
            sortOrder: 0,
        });
        const noteAttr = makeAttribute({
            id: 'a-note',
            name: 'Note',
            attributeType: 'text',
            sortOrder: 1,
        });
        const graph = makeFlowGraph({
            nodes: [
                makeNode({
                    id: 'n-1', name: 'Triage',
                    attributes: [
                        makeAttributeRef({
                            attributeId: 'a-amt',
                            isRequired: true,
                        }),
                        makeAttributeRef({
                            attributeId: 'a-note',
                            isRequired: false,
                        }),
                    ],
                }),
                makeNode({
                    id: 'n-2', name: 'Done',
                    isArchive: true,
                }),
            ],
        });
        const presenter = makePresenter({
            claimable: true,
            graph,
            attributes: [amountAttr, noteAttr],
        });
        assertStrictEquals(
            presenter
                .renderableAttributes()
                .length,
            2,
        );
        const out = presenter
            .buildPage('review').toString();
        assertMatch(out, /Attributes/);
        assertMatch(out, /Amount \*/);
        assertMatch(out, /Note/);
        assertMatch(
            out, /data-attribute-id="a-amt"/,
        );
        assertMatch(out, /type="number"/);
        assert(!out.includes('undefined'));
    },
);

Deno.test(
    'buildPage unclaimed shows disabled fields'
    + ' with values and disabled transitions',
    () => {
        const attr = makeAttribute({
            id: 'UQBiHFcwJeCDSnmkPBoYRA',
            name: 'Notes',
        });
        const graph = makeFlowGraph({
            nodes: [
                makeNode({
                    id: 'n-1',
                    name: 'Triage',
                    attributes: [
                        makeAttributeRef({
                            attributeId:
                                'UQBiHFcwJeCDSnmkPBoYRA',
                        }),
                    ],
                }),
                makeNode({
                    id: 'n-2', name: 'Approved',
                }),
            ],
            edges: [
                makeEdge({
                    id: 'e-ok', name: 'Approve',
                    fromNodeId: 'n-1',
                    toNodeId: 'n-2',
                }),
            ],
        });
        const presenter = makePresenter({
            claimable: true,
            graph,
            attributes: [attr],
            instanceValues: new Map([
                ['UQBiHFcwJeCDSnmkPBoYRA', 'kept'],
            ]),
            binding: {
                instanceId: 'inst-1',
                recordTypeId: 'sjWcXwYGlgxxJOHxzMoUow',
            },
            activeClaim: null,
        });
        const out = presenter.buildPage('review')
            .toString();
        assertMatch(out, /value="kept"/);
        assertMatch(out, /disabled/);
        assertMatch(out, /data-edge-id="e-ok"/);
        assertMatch(
            out,
            /data-edge-id="e-ok"[^>]*disabled/,
        );
        assert(!out.includes('unclaim-btn'));
        assert(!out.includes('Bind instance'));
    },
);

Deno.test(
    'buildPage claimed-by-me enables'
    + ' transitions',
    () => {
        const graph = makeFlowGraph({
            nodes: [
                makeNode({
                    id: 'n-1', name: 'Triage',
                }),
                makeNode({
                    id: 'n-2', name: 'Approved',
                }),
            ],
            edges: [
                makeEdge({
                    id: 'e-ok', name: 'Approve',
                    fromNodeId: 'n-1',
                    toNodeId: 'n-2',
                }),
            ],
        });
        const presenter = makePresenter({
            claimable: true,
            graph,
            activeClaim: {
                memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
                at: '2026-04-01T12:00:00.000000Z',
            },
        });
        const out = presenter.buildPage('review')
            .toString();
        const btn = out.match(
            /data-edge-id="e-ok"[^>]*>/,
        );
        assert(btn);
        assertEquals(
            btn[0]!.includes('disabled'), false,
        );
        assert(!out.includes('unclaim-btn'));
    },
);

Deno.test(
    'buildPage on a complete work order hides the'
    + ' attributes card, transition buttons, and'
    + ' release button',
    () => {
        const graph = makeFlowGraph();
        const presenter = makePresenter({
            claimable: true,
            graph,
            workOrder: makeWorkOrder(
                graph, { nodeId: 'n-2' },
            ),
            transitions: [
                makeCreation({
                    id: 't-1',
                    toNodeId: 'n-2',
                }),
            ],
        });
        const out = presenter.buildPage('review').toString();
        assert(!out.includes('work-order-fields'));
        assert(!out.includes(
            'work-order-transitions',
        ));
        assert(!out.includes('unclaim-btn'));
        assertMatch(
            out,
            /Work order <code class="displayed-id">wo-1<\/code>/,
        );
        assertMatch(out, /Done/);
    },
);

Deno.test(
    'buildPage shows a single Created -> Triage'
    + ' history row for a freshly created work order',
    () => {
        const presenter = makePresenter({ claimable: true });
        const out = presenter.buildPage('review').toString();
        assertMatch(out, /History/);
        assertMatch(out, /Created/);
        assertMatch(out, /Triage/);
        assertMatch(out, /Ada Park/);
        assert(!out.includes('Unknown'));
    },
);

Deno.test(
    'buildPage history lists transitions newest'
    + ' first with their attribute values',
    () => {
        const amountAttr = makeAttribute({
            id: 'a-amt',
            name: 'Amount',
            attributeType: 'number',
        });
        const graph = makeFlowGraph({
            nodes: [
                makeNode({
                    id: 'n-1', name: 'Triage',
                    attributes: [
                        makeAttributeRef({
                            attributeId: 'a-amt',
                        }),
                    ],
                }),
                makeNode({
                    id: 'n-2', name: 'Approved',
                }),
            ],
        });
        const fieldValues = new Map<
            Id, StateFieldValue[]
        >([
            ['t-2', [{
                attributeId: 'a-amt',
                value: '1200',
            }]],
        ]);
        const presenter = makePresenter({
            claimable: true,
            graph,
            workOrder: makeWorkOrder(
                graph, { nodeId: 'n-2' },
            ),
            transitions: [
                makeCreation({
                    id: 't-1',
                    toNodeId: 'n-1',
                    memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
                    at:
                        '2026-04-01T12:00:00.000000Z',
                }),
                makeStep({
                    id: 't-2', fromNodeId: 'n-1',
                    toNodeId: 'n-2',
                    memberId: 'pnKMhTzcIZVQQBIoQlyAfw',
                    at:
                        '2026-04-03T08:00:00.000000Z',
                }),
            ],
            fieldValues,
            attributes: [amountAttr],
        });
        const out = presenter.buildPage('review').toString();
        // newest (Triage -> Approved) appears before
        // the creation entry (Created -> Triage).
        assert(
            out.indexOf('Approved')
            < out.indexOf('Created'),
        );
        assertMatch(out, /Amount/);
        assertMatch(out, /1200/);
        assertMatch(out, /Bo Park/);
        assertMatch(out, /Ada Park/);
    },
);

Deno.test(
    'buildPage history follows the chain when a'
    + ' later move carries an earlier clock',
    () => {
        const graph = makeFlowGraph({
            nodes: [
                makeNode({ id: 'n-1', name: 'Triage' }),
                makeNode({ id: 'n-2', name: 'Review' }),
                makeNode({
                    id: 'n-3', name: 'Done',
                    isArchive: true,
                }),
            ],
        });
        const presenter = makePresenter({
            claimable: true,
            graph,
            workOrder: makeWorkOrder(
                graph, { nodeId: 'n-3' },
            ),
            transitions: [
                makeCreation({
                    id: 't-1',
                    toNodeId: 'n-1',
                    memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
                    at:
                        '2026-04-01T12:00:00.000000Z',
                }),
                makeStep({
                    id: 't-2', fromNodeId: 'n-1',
                    toNodeId: 'n-2',
                    memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
                    at:
                        '2026-04-01T14:00:00.000000Z',
                }),
                makeStep({
                    id: 't-3', fromNodeId: 'n-2',
                    toNodeId: 'n-3',
                    memberId: 'pnKMhTzcIZVQQBIoQlyAfw',
                    at:
                        '2026-04-01T13:00:00.000000Z',
                }),
            ],
        });
        const out = presenter.buildPage('review').toString();
        // Newest-first in chain order: Bo's move, the
        // chain's last, leads though its clock is
        // earlier than Ada's.
        assert(
            out.indexOf('Bo Park')
            < out.indexOf('Ada Park'),
        );
    },
);

Deno.test(
    'buildPage history shows a cleared field value'
    + ' as cleared',
    () => {
        const notesAttr = makeAttribute({
            id: 'a-notes', name: 'Notes',
        });
        const graph = makeFlowGraph({
            nodes: [
                makeNode({ id: 'n-1', name: 'Triage' }),
            ],
        });
        const events: WorkOrderEventEntity[] = [{
            id: 't-1',
            state: 'n-1',
            member_id: 'pjQzgITAPDQVyvCVpzpIfQ',
            at: '2026-04-01T12:00:00.000000Z',
            field_values: [{
                id: 'fv-1',
                attribute_id: 'a-notes',
                cleared: true,
            }],
        }];
        const presenter = makePresenter({
            claimable: true,
            graph,
            transitions: [makeCreation()],
            fieldValues:
                fieldValuesByEventFromHistory(events),
            attributes: [notesAttr],
        });
        const out = presenter.buildPage('review').toString();
        assertMatch(
            out,
            new RegExp(
                '>Notes</span>\\s*<span class="text-muted'
                + ' italic">cleared</span>',
            ),
        );
    },
);

Deno.test(
    'an active claim by the current member is'
    + ' reported as claimed with byCurrentMember',
    () => {
        const presenter = makePresenter({
            claimable: true,
            activeClaim: {
                memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
                at: nowUtc(),
            },
            currentMemberId: 'pjQzgITAPDQVyvCVpzpIfQ',
        });
        const status = presenter.claimStatus();
        assertStrictEquals(status.state, 'claimed');
        if (status.state === 'claimed') {
            assertStrictEquals(
                status.byCurrentMember, true,
            );
        }
    },
);

Deno.test(
    'an active claim by another member is claimed'
    + ' but not by the current member',
    () => {
        const presenter = makePresenter({
            claimable: true,
            activeClaim: {
                memberId: 'pnKMhTzcIZVQQBIoQlyAfw',
                at: nowUtc(),
            },
            currentMemberId: 'pjQzgITAPDQVyvCVpzpIfQ',
        });
        const status = presenter.claimStatus();
        assertStrictEquals(status.state, 'claimed');
        if (status.state === 'claimed') {
            assertStrictEquals(
                status.byCurrentMember, false,
            );
        }
    },
);

Deno.test(
    'a null active claim leaves the work order'
    + ' unclaimed',
    () => {
        const presenter = makePresenter({
            claimable: true,
            activeClaim: null,
        });
        assertStrictEquals(
            presenter.claimStatus().state, 'unclaimed',
        );
    },
);

// buildViolations: the rejected-transition banner

Deno.test(
    'buildViolations names each failed attribute,'
    + ' phrasing range bounds by attribute type',
    () => {
        const amount = makeAttribute({
            id: 'a-amt', name: 'Amount',
            attributeType: 'number',
        });
        const due = makeAttribute({
            id: 'a-when', name: 'Due date',
            attributeType: 'date',
        });
        const presenter = makePresenter({
            claimable: true,
            attributes: [amount, due],
        });
        const violations: ConstraintViolation[] = [
            {
                kind: 'required',
                attributeId: 'a-amt',
                attributeName: 'Amount',
            },
            {
                kind: 'range_min',
                attributeId: 'a-when',
                attributeName: 'Due date',
                min: '2026-01-01',
            },
        ];
        const out = presenter
            .buildViolations(violations)
            .toString();
        assertMatch(out, /violations-banner/);
        assertMatch(out, /role="alert"/);
        assertMatch(out, /Amount is required/);
        // Date-aware phrasing proves the presenter
        // resolved the attribute by id for its type.
        assertMatch(
            out,
            /Due date must be on or after 2026-01-01/,
        );
        assertStrictEquals(
            out.match(/<li>/g)?.length, 2,
        );
        assert(!out.includes('undefined'));
    },
);

Deno.test(
    'buildViolations throws when a violation names'
    + ' an attribute absent from the Record',
    () => {
        const presenter = makePresenter({
            claimable: true,
            attributes: [],
        });
        assertThrows(
            () => presenter.buildViolations([
                {
                    kind: 'required',
                    attributeId: 'ghost',
                    attributeName: 'Ghost',
                },
            ]),
            Error,
            'unknown attributeId: ghost',
        );
    },
);

Deno.test('the detail reads its node from the head', () => {
    const graph = makeFlowGraph();
    const presenter = makePresenter({
        claimable: true,
        graph,
        workOrder: makeWorkOrder(graph, { nodeId: 'n-2' }),
        transitions: [],
    });
    assertStrictEquals(presenter.currentNodeId(), 'n-2');
});

// The box claims by its claim button; the bind picker and
// the old unclaim button stay retired.
Deno.test(
    'the work order box has no bind or unclaim chrome',
    async () => {
        const src = await Deno.readTextFile(
            new URL(
                '../web-app/workbox/work-order-box.ts',
                import.meta.url,
            ),
        );
        assertEquals(
            src.includes('unclaim-btn'),
            false,
        );
        assertEquals(
            src.includes('putWorkOrderBinding'),
            false,
        );
        assertEquals(
            src.includes('initBindPicker'),
            false,
        );
        assertEquals(
            src.includes('initUnclaimButton'),
            false,
        );
    },
);

Deno.test(
    'the header labels the work order by its id',
    () => {
        const out = makePresenter({ claimable: true })
            .buildPage('review').toString();
        assertMatch(
            out,
            /Work order <code class="displayed-id">wo-1<\/code>/,
        );
    },
);

// The box before anything is opened, and while its read
// is in flight or has failed.

Deno.test('a box with nothing open says so', () => {
    const out = buildWorkOrderBoxEmpty().toString();
    assertMatch(out, /<h2[^>]*>Work Order<\/h2>/);
    assertStringIncludes(out, 'No work order is open');
});

Deno.test('a loading box is a skeleton', () => {
    const out = buildWorkOrderBoxLoading().toString();
    assertStringIncludes(out, 'skeleton-shimmer');
    assert(!out.includes('<button'));
});

Deno.test('a failed box offers Try Again', () => {
    const out = buildWorkOrderBoxFailed('No route').toString();
    assertStringIncludes(out, 'No route');
    assertStringIncludes(out, 'data-retry-btn');
    assertStringIncludes(out, 'Try Again');
});

// The claim place: Claim, a holder and Release, a holder,
// or nothing.
function claimPlaceOf(out: string): string | null {
    const place = out.match(
        /<span\s+id="work-order-claim"[\s\S]*?<\/span>/,
    );
    return place === null ? null : place[0];
}

Deno.test('the box has no close or back control', () => {
    const out = makePresenter({ claimable: true })
        .buildPage('review').toString();
    assert(!out.includes('work-order-close'));
    assert(!out.includes('work-order-back-btn'));
    assert(!out.includes('aria-label="Back"'));
});

Deno.test(
    'an unclaimed work order offers Claim',
    () => {
        const place = claimPlaceOf(
            makePresenter({ activeClaim: null, claimable: true })
                .buildPage('review').toString(),
        );
        assert(place !== null);
        assertStringIncludes(place, 'data-claim="claim"');
        assertMatch(place, />Claim<\/button>/);
        assert(!place.includes('Claimed by'));
    },
);

Deno.test('my claim shows my name and Release', () => {
    const place = claimPlaceOf(makePresenter({
        claimable: true,
        activeClaim: {
            memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
            at: nowUtc(),
        },
        currentMemberId: 'pjQzgITAPDQVyvCVpzpIfQ',
    }).buildPage('review').toString());
    assert(place !== null);
    assertStringIncludes(place, 'Claimed by Ada Park');
    assertStringIncludes(place, 'data-claim="release"');
    assertMatch(place, />Release<\/button>/);
});

Deno.test(
    'a member sees another member\'s claim with no button',
    () => {
        const place = claimPlaceOf(makePresenter({
            claimable: true,
            activeClaim: {
                memberId: 'pnKMhTzcIZVQQBIoQlyAfw',
                at: nowUtc(),
            },
            currentMemberId: 'pjQzgITAPDQVyvCVpzpIfQ',
        }).buildPage('review').toString());
        assert(place !== null);
        assertStringIncludes(place, 'Claimed by Bo Park');
        assert(!place.includes('<button'));
    },
);

Deno.test(
    'an admin sees another member\'s claim with Release',
    () => {
        const place = claimPlaceOf(makePresenter({
            claimable: true,
            activeClaim: {
                memberId: 'pnKMhTzcIZVQQBIoQlyAfw',
                at: nowUtc(),
            },
            currentMemberId: 'pjQzgITAPDQVyvCVpzpIfQ',
            isAdmin: true,
        }).buildPage('review').toString());
        assert(place !== null);
        assertStringIncludes(place, 'Claimed by Bo Park');
        assertStringIncludes(place, 'data-claim="release"');
        assertMatch(place, />Release<\/button>/);
    },
);

Deno.test('an archived work order has no claim place', () => {
    const graph = makeFlowGraph();
    const out = makePresenter({
        claimable: true,
        graph,
        workOrder: makeWorkOrder(graph, { nodeId: 'n-2' }),
        transitions: [
            makeCreation({ id: 't-1', toNodeId: 'n-2' }),
        ],
        activeClaim: {
            memberId: 'pjQzgITAPDQVyvCVpzpIfQ',
            at: nowUtc(),
        },
    }).buildPage('review').toString();
    assertStrictEquals(claimPlaceOf(out), null);
    assert(!out.includes('work-order-claim-btn'));
});

Deno.test(
    'an unclaimed work order I may not claim shows Not'
    + ' assigned to you and no Claim',
    () => {
        const out = makePresenter({
            activeClaim: null,
            claimable: false,
        }).buildPage('review').toString();
        const place = claimPlaceOf(out);
        assert(place !== null);
        assertStringIncludes(place, 'Not assigned to you');
        assert(!out.includes('work-order-claim-btn'));
        assertMatch(out, /data-edge-id="e-1"[^>]*disabled/);
    },
);

Deno.test(
    'an unclaimed work order I may claim offers Claim',
    () => {
        const place = claimPlaceOf(makePresenter({
            activeClaim: null,
            claimable: true,
        }).buildPage('review').toString());
        assert(place !== null);
        assertStringIncludes(place, 'data-claim="claim"');
    },
);

Deno.test('the box shows one of its two views', () => {
    const presenter = makePresenter({ claimable: true });
    const review = presenter.buildPage('review').toString();
    assertMatch(
        review, /class="list-detail-tab active"\s+data-tab="review"/,
    );
    assertMatch(review, /class="tab-panel hidden"\s+id="tab-history"/);
    const history = presenter.buildPage('history').toString();
    assertMatch(
        history,
        /class="list-detail-tab active"\s+data-tab="history"/,
    );
    assertMatch(history, /class="tab-panel hidden"\s+id="tab-review"/);
    assert(!history.includes('<details'));
});

const COMPLETE_NOTE = 'This work order is complete';

Deno.test('a complete work order\'s Review view says so', () => {
    const graph = makeFlowGraph();
    const complete = makePresenter({
        claimable: true,
        graph,
        workOrder: makeWorkOrder(graph, { nodeId: 'n-2' }),
        transitions: [
            makeCreation({ id: 't-1', toNodeId: 'n-2' }),
        ],
    }).buildPage('review').toString();
    assertStringIncludes(
        complete.slice(
            complete.indexOf('id="tab-review"'),
            complete.indexOf('id="tab-history"'),
        ),
        COMPLETE_NOTE,
    );
    const open = makePresenter({ claimable: true })
        .buildPage('review').toString();
    assert(!open.includes(COMPLETE_NOTE));
});
