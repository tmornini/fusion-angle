import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { buildGoalRow, GaugePresenter } from
    '../web-app/app/presenters/gauge.ts';
import type {
    GaugeData,
    RatioGauge,
    BipolarGauge,
} from '../web-app/app/dashboard.ts';
import { FlowPresenter } from
    '../web-app/app/presenters/flow.ts';
import type { FlowSummary } from
    '../client/flows.ts';
import { WorkingStylesPresenter } from
    '../web-app/app/presenters/working-styles.ts';
import {
    bindableRecords,
    buildAttributeRefRow,
    buildFlowNameHeader,
    buildNodePanel,
    buildEdgePanel,
    buildToolbar,
} from
    '../web-app/app/presenters/flow-designer-view.ts';
import { toggleStatusFilter } from
    '../web-app/app/presenters/list-filter.ts';
import { orderedKeys } from
    '../web-app/app/presenters/ordered-keys.ts';
import {
    HumanMember, AIMember,
} from '../shared/types.ts';
import type {
    GraphNode, GraphEdge, RecordEntity,
    NodeAttribute,
} from '../shared/types.ts';
import type { RecordAttribute } from '../client/index.ts';
import {
    makeHumanMember as buildHumanMember,
    makeAIMember as buildAIMember,
    makeRefusedHumanMember,
} from './member-fixtures.ts';
import {
    formatSigned,
} from '../web-app/app/scoring-format.ts';
import {
    DISPLAY_ABSENT,
} from '../web-app/app/format.ts';
import { responseMessage } from './fixtures/response-message.ts';

// helpers

function makeArc(
    value: number,
    max: number,
    label: string,
    display: string,
) {
    return { value, max, label, display };
}

function makeGauge(
    over: { value: number; max: number },
    inner: { value: number; max: number },
): GaugeData {
    return {
        kind: 'ratio',
        title: 'Cost Baseline',
        icon: 'dollarSign',
        iconCssClass: 'text-primary',
        theme: 'blue',
        better: 'lower',
        outer: makeArc(
            over.value, over.max, 'Baseline', '$10k',
        ),
        inner: makeArc(
            inner.value, inner.max, 'Actual', '$8k',
        ),
    } satisfies RatioGauge;
}

// Mirrors the production display rule
// (adapters/dashboard.ts impactDisplay): absent
// renders DISPLAY_ABSENT, present renders signed.
function impactDisplay(
    v: number | undefined,
): string {
    return v === undefined
        ? DISPLAY_ABSENT
        : formatSigned(v);
}

function makeBipolarGauge(
    outerValue: number | undefined,
    innerValue: number | undefined,
): GaugeData {
    return {
        kind: 'bipolar',
        title: 'Impact',
        icon: 'zap',
        iconCssClass: 'text-warning',
        theme: 'amber',
        better: 'higher',
        outer: {
            value: outerValue,
            label: 'Baseline',
            display: impactDisplay(outerValue),
        },
        inner: {
            value: innerValue,
            label: 'Actual',
            display: impactDisplay(innerValue),
        },
    } satisfies BipolarGauge;
}

function makeFlowSummary(
    over: Partial<FlowSummary> = {},
): FlowSummary {
    return {
        id: 'aEsGMmBEFaVdWihhHXwCbw',
        name: 'Onboarding',
        nodeCount: 3,
        edgeCount: 2,
        ...over,
    };
}

function makeNode(
    over: Partial<GraphNode> = {},
): GraphNode {
    return {
        id: 'n-1',
        name: 'Review',
        positionX: 0,
        positionY: 0,
        isCreate: false,
        isArchive: false,
        memberIds: [],
        attributes: [],
        taskInstructions: '',
        ...over,
    };
}

function makeEdge(
    over: Partial<GraphEdge> = {},
): GraphEdge {
    return {
        id: 'e-1',
        name: 'Approve',
        fromNodeId: 'n-1',
        toNodeId: 'n-2',
        ...over,
    };
}

function makeHumanMember(
    id: string, first: string, last: string,
): HumanMember {
    return buildHumanMember(id, `${first} ${last}`);
}

function makeAIMember(id: string, name: string): AIMember {
    return buildAIMember(id, name);
}

function noUnknownMagic(s: string): void {
    assertStrictEquals(
        /\bUnknown\b/.test(s), false,
        'output must not contain "Unknown"',
    );
}

// GaugePresenter

function gaugeStatus(out: string): string {
    return /data-status="([^"]*)"/.exec(out)?.[1] ?? '';
}

Deno.test(
    'GaugePresenter shows the title, the actual'
    + ' value and the baseline in words',
    () => {
        const out = new GaugePresenter(
            makeGauge(
                { value: 5, max: 5 },
                { value: 4, max: 5 },
            ),
        ).render().toString();
        assertMatch(out, /Cost Baseline<\/h3>/);
        assertMatch(out, /class="icon-box"/);
        assertMatch(out, />\$8k<\/text>/);
        assertMatch(
            out,
            /Baseline \$10k · 20% under baseline/,
        );
        assertMatch(out, /lower is better/);
        noUnknownMagic(out);
    },
);

Deno.test(
    'GaugePresenter reads under the baseline as good'
    + ' when lower is better, over it as bad',
    () => {
        const under = new GaugePresenter(makeGauge(
            { value: 10, max: 10 },
            { value: 6, max: 10 },
        )).render().toString();
        const over = new GaugePresenter(makeGauge(
            { value: 10, max: 10 },
            { value: 14, max: 10 },
        )).render().toString();
        assertStrictEquals(gaugeStatus(under), 'success');
        assertStrictEquals(gaugeStatus(over), 'error');
        assertMatch(over, /40% over baseline/);
    },
);

Deno.test(
    'GaugePresenter reads within a tenth of the'
    + ' baseline as on track',
    () => {
        const out = new GaugePresenter(makeGauge(
            { value: 10, max: 10 },
            { value: 11, max: 10 },
        )).render().toString();
        assertStrictEquals(gaugeStatus(out), 'warning');
        assertMatch(out, /on baseline/);
    },
);

Deno.test(
    'GaugePresenter reads over the baseline as good'
    + ' when higher is better',
    () => {
        const out = new GaugePresenter(
            makeBipolarGauge(50, 78),
        ).render().toString();
        assertStrictEquals(gaugeStatus(out), 'success');
        assertMatch(out, /56% over baseline/);
        assertNotMatch(out, /lower is better/);
    },
);

Deno.test(
    'GaugePresenter fills the arc to the actual'
    + ' value on a scale a quarter past the larger',
    () => {
        const out = new GaugePresenter(makeGauge(
            { value: 5, max: 5 },
            { value: 4, max: 5 },
        )).render().toString();
        // 4 of 6.25 fills 0.64 of the arc.
        assertMatch(out, /stroke-dashoffset="0.3600"/);
    },
);

Deno.test(
    'GaugePresenter with no scores draws an empty'
    + ' track and no verdict',
    () => {
        const out = new GaugePresenter(
            makeBipolarGauge(undefined, undefined),
        ).render().toString();
        assertStrictEquals(gaugeStatus(out), 'none');
        assertNotMatch(out, /gauge-goal-fill/);
        assertNotMatch(out, /gauge-goal-mark/);
        assertMatch(
            out,
            new RegExp('Baseline ' + DISPLAY_ABSENT
                + '</p>'),
        );
    },
);

Deno.test(
    'GaugePresenter at a zero baseline and zero'
    + ' value is on track and draws real numbers',
    () => {
        const out = new GaugePresenter(makeGauge(
            { value: 0, max: 0 },
            { value: 0, max: 0 },
        )).render().toString();
        assertStrictEquals(gaugeStatus(out), 'warning');
        assertNotMatch(out, /NaN|Infinity/);
    },
);

// FlowPresenter

Deno.test(
    'FlowPresenter renders the flow name'
    + ' and a data-flow-card hook',
    () => {
        const out = new FlowPresenter(
            makeFlowSummary(), undefined,
        ).render().toString();
        assertMatch(out, /Onboarding/);
        assertMatch(out, /data-flow-card="aEsGMmBEFaVdWihhHXwCbw"/);
        noUnknownMagic(out);
    },
);

Deno.test(
    'FlowPresenter pluralizes states and'
    + ' transitions for counts other than one',
    () => {
        const out = new FlowPresenter(
            makeFlowSummary(
                { nodeCount: 3, edgeCount: 2 },
            ),
            undefined,
        ).render().toString();
        assertMatch(out, /3 states/);
        assertMatch(out, /2 transitions/);
    },
);

Deno.test(
    'FlowPresenter uses singular labels when'
    + ' there is exactly one state and transition',
    () => {
        const out = new FlowPresenter(
            makeFlowSummary(
                { nodeCount: 1, edgeCount: 1 },
            ),
            undefined,
        ).render().toString();
        assertMatch(out, /1 state\b/);
        assertMatch(out, /1 transition\b/);
        assertStrictEquals(out.includes('states'), false);
        assertStrictEquals(
            out.includes('transitions'), false,
        );
    },
);

Deno.test(
    'FlowPresenter leads the row\'s line with the project'
    + ' only when a project name is supplied',
    () => {
        const withName = new FlowPresenter(
            makeFlowSummary(), 'Apollo',
        ).render().toString();
        assertMatch(withName, /row-meta">Apollo · \d/);
        const without = new FlowPresenter(
            makeFlowSummary(), undefined,
        ).render().toString();
        assertMatch(without, /row-meta">\d/);
    },
);

Deno.test(
    'FlowPresenter escapes a flow name that'
    + ' contains HTML metacharacters',
    () => {
        const out = new FlowPresenter(
            makeFlowSummary(
                { name: '<b>x</b>' },
            ),
            undefined,
        ).render().toString();
        assertMatch(out, /&lt;b&gt;x&lt;\/b&gt;/);
        assertStrictEquals(/<b>x<\/b>/.test(out), false);
    },
);

// WorkingStylesPresenter

Deno.test(
    'WorkingStylesPresenter buildCard renders the'
    + ' Working Styles heading and a card wrapper',
    () => {
        const out = new WorkingStylesPresenter(
            { driver: 50 },
        ).buildCard().toString();
        assertMatch(out, /Working Styles/);
        assertMatch(out, /class="card/);
    },
);

Deno.test(
    'WorkingStylesPresenter renders friendly'
    + ' dimension labels in canonical order',
    () => {
        const out = new WorkingStylesPresenter({
            amiable: 10,
            driver: 40,
            expressive: 30,
            analytical: 20,
        }).buildRows().toString();
        for (
            const label of
            ['Mover', 'Shaker', 'Prover', 'Maker']
        ) {
            assert(
                out.includes(label),
                `missing label ${label}`,
            );
        }
        assert(
            out.indexOf('Mover')
            < out.indexOf('Shaker'),
        );
        assert(
            out.indexOf('Shaker')
            < out.indexOf('Prover'),
        );
        assert(
            out.indexOf('Prover')
            < out.indexOf('Maker'),
        );
    },
);

Deno.test(
    'WorkingStylesPresenter passes each percent'
    + ' through as a progress-fill CSS variable',
    () => {
        const out = new WorkingStylesPresenter(
            { driver: 73 },
        ).buildRows().toString();
        assertMatch(out, /73%/);
        assertMatch(out, /--progress-fill:73%/);
    },
);

Deno.test(
    'WorkingStylesPresenter constructor rejects an'
    + ' unknown dimension key',
    () => {
        assertThrows(
            () => new WorkingStylesPresenter(
                { bogus: 12 },
            ),
            Error,
            'Unknown dimension key: bogus',
        );
    },
);

Deno.test(
    'WorkingStylesPresenter renders only the'
    + ' dimensions that were provided',
    () => {
        const out = new WorkingStylesPresenter(
            { driver: 60 },
        ).buildRows().toString();
        assertMatch(out, /Mover/);
        assertStrictEquals(/Shaker/.test(out), false);
        assertStrictEquals(/Prover/.test(out), false);
        assertStrictEquals(/Maker/.test(out), false);
    },
);

Deno.test(
    'WorkingStylesPresenter says why an empty map renders'
    + ' no rows',
    () => {
        const out = new WorkingStylesPresenter({})
            .buildRows().toString();
        assertMatch(out, /No working-styles assessment yet\./);
        assertStrictEquals(/user-dim-row/.test(out), false);
    },
);

// flow-designer-view builders

Deno.test(
    'buildFlowNameHeader shows a heading and edit'
    + ' button in read mode',
    () => {
        const out = buildFlowNameHeader(
            'My Flow', false,
        ).toString();
        assertMatch(out, /My Flow/);
        assertMatch(out, /id="flow-name-edit-btn"/);
        assertStrictEquals(
            /id="flow-name-input"/.test(out), false,
        );
    },
);

Deno.test(
    'buildFlowNameHeader shows an input plus save'
    + ' and cancel buttons in edit mode',
    () => {
        const out = buildFlowNameHeader(
            'My Flow', true,
        ).toString();
        assertMatch(out, /id="flow-name-input"/);
        assertMatch(
            out, /id="flow-name-save-btn"/,
        );
        assertMatch(
            out, /id="flow-name-cancel-btn"/,
        );
    },
);

Deno.test(
    'buildNodePanel renders the start node with'
    + ' its display label, not its stored name',
    () => {
        const out = buildNodePanel(
            makeNode({
                isCreate: true,
                name: 'Create',
            }),
            [], false,
            [], [], [],
        ).toString();
        assertMatch(out, /Create/);
        assertStrictEquals(/State Properties/.test(out),
            false);
        noUnknownMagic(out);
    },
);

Deno.test(
    'buildNodePanel renders the complete node as'
    + ' Archive',
    () => {
        const out = buildNodePanel(
            makeNode({
                isArchive: true,
                name: 'Archive',
            }),
            [], false,
            [], [], [],
        ).toString();
        assertMatch(out, /Archive/);
    },
);

Deno.test(
    'buildNodePanel for a regular node lists the'
    + ' member checkboxes grouped Humans / AIs',
    () => {
        const humans = [
            makeHumanMember('hw_1', 'Ada', 'L'),
        ];
        const ais = [
            makeAIMember('ai_1', 'Sonnet'),
        ];
        const out = buildNodePanel(
            makeNode(), [], false,
            humans, ais, [],
        ).toString();
        assertMatch(out, /State Properties/);
        assertMatch(out, /id="prop-node-members"/);
        assertMatch(out, /member-group-label[^>]*>HUMANS</);
        assertMatch(out, /member-group-label[^>]*>AIs</);
        assertMatch(out, /data-member-id="hw_1"/);
        assertMatch(out, /data-ai-member-id="ai_1"/);
        assertMatch(out, /Ada L/);
        assertMatch(out, /Sonnet/);
    },
);

Deno.test(
    'buildNodePanel keeps unlocked AI checkboxes'
    + ' display-only',
    () => {
        const humans = [
            makeHumanMember('hw_1', 'Ada', 'L'),
        ];
        const ais = [
            makeAIMember('ai_1', 'Sonnet'),
            makeAIMember('ai_2', 'Haiku'),
        ];
        const out = buildNodePanel(
            makeNode({ agentIds: ['ai_1'] }),
            [], false,
            humans, ais, [],
        ).toString();
        assertMatch(
            out,
            /data-ai-member-id="ai_1"[^>]*checked/,
        );
        assertMatch(
            out,
            /data-ai-member-id="ai_1"[^>]*disabled/,
        );
        assertMatch(
            out,
            /data-ai-member-id="ai_2"[^>]*disabled/,
        );
        assertNotMatch(
            out,
            /data-ai-member-id="ai_2"[^>]*checked/,
        );
        assertNotMatch(
            out,
            /data-member-id="hw_1"[^>]*disabled/,
        );
    },
);

Deno.test(
    'buildNodePanel names a co-member whose PII read was'
    + ' refused by the roster\'s name, in name order',
    () => {
        const humans = [
            makeRefusedHumanMember('hw_2', 'Bea M'),
            makeRefusedHumanMember('hw_1', 'Ada L'),
        ];
        const out = buildNodePanel(
            makeNode(), [], false, humans, [], [],
        ).toString();
        const ada = out.indexOf('Ada L');
        const bea = out.indexOf('Bea M');
        assert(ada !== -1 && bea !== -1, 'both named');
        assert(ada < bea, 'Ada before Bea');
    },
);

Deno.test(
    'buildNodePanel marks currently assigned'
    + ' member checkboxes as checked',
    () => {
        const humans = [
            makeHumanMember('hw_1', 'Ada', 'L'),
            makeHumanMember('hw_2', 'Bea', 'M'),
        ];
        const out = buildNodePanel(
            makeNode({ memberIds: ['hw_1'] }),
            [], false, humans, [], [],
        ).toString();
        assertMatch(
            out,
            /data-member-id="hw_1"[^>]*checked/,
        );
        assertNotMatch(
            out,
            /data-member-id="hw_2"[^>]*checked/,
        );
    },
);

Deno.test(
    'buildNodePanel disables inputs when the flow'
    + ' is locked',
    () => {
        const humans = [
            makeHumanMember('hw_1', 'Ada', 'L'),
        ];
        const out = buildNodePanel(
            makeNode(), [], true,
            humans, [], [],
        ).toString();
        assertMatch(
            out, /id="prop-node-name"[^>]*disabled/,
        );
        assertMatch(
            out,
            /data-member-id="hw_1"[^>]*disabled/,
        );
    },
);

Deno.test(
    'buildNodePanel renders outgoing transitions'
    + ' by name and falls back to None when empty',
    () => {
        const withEdges = buildNodePanel(
            makeNode(),
            [makeEdge({ name: 'Approve' })],
            false, [], [], [],
        ).toString();
        assertMatch(withEdges, /Approve/);
        const none = buildNodePanel(
            makeNode(), [], false,
            [], [], [],
        ).toString();
        assertMatch(none, /None/);
    },
);

function makeRecordAttribute(
    over: Partial<RecordAttribute> = {},
): RecordAttribute {
    return {
        id: 'attr-company',
        organizationId: 'AjdvjuECVZEgZoFajaIEkg',
        recordId: 'rbfHGatkwQzGZJVXKJEeyw',
        name: 'Company Name',
        attributeType: 'text',
        sortOrder: 0,
        options: [],
        constraints: [],
        readRoles: ['member', 'admin'],
        writeRoles: ['member', 'admin'],
        ...over,
    };
}

Deno.test(
    'buildAttributeRefRow renders name, mode,'
    + ' required, and remove (R12)',
    () => {
        const ref: NodeAttribute = {
            attributeId: 'attr-company',
            mode: 'readonly',
            isRequired: true,
        };
        const out = buildAttributeRefRow(
            ref, makeRecordAttribute(), false,
        ).toString();
        assertMatch(
            out, /class="[^"]*flow-attribute-ref-row/,
        );
        assertMatch(
            out, /data-attribute-id="attr-company"/,
        );
        assertMatch(out, /Company Name/);
        assertMatch(
            out,
            /data-action="update-attribute-mode"/,
        );
        assertMatch(
            out,
            /<option value="readonly"[^>]*selected/,
        );
        assertMatch(
            out,
            /data-action="update-attribute-required"[^>]*checked/,
        );
        assertMatch(
            out,
            /data-action="remove-attribute-ref"/,
        );
        assertNotMatch(out, / disabled/);
    },
);

Deno.test(
    'buildAttributeRefRow disables controls'
    + ' when the flow is locked (R12)',
    () => {
        const ref: NodeAttribute = {
            attributeId: 'attr-company',
            mode: 'editable',
            isRequired: false,
        };
        const out = buildAttributeRefRow(
            ref, makeRecordAttribute(), true,
        ).toString();
        assertMatch(
            out,
            /data-action="update-attribute-mode"[^>]*disabled/,
        );
        assertMatch(
            out,
            /data-action="update-attribute-required"[^>]*disabled/,
        );
        assertMatch(
            out,
            /data-action="remove-attribute-ref"[^>]*disabled/,
        );
    },
);

Deno.test(
    'buildNodePanel picker lists only'
    + ' unreferenced attributes (R12)',
    () => {
        const referenced = makeRecordAttribute({
            id: 'attr-company',
            name: 'Company Name',
        });
        const free = makeRecordAttribute({
            id: 'attr-industry',
            name: 'Industry',
        });
        const node = makeNode({
            attributes: [{
                attributeId: 'attr-company',
                mode: 'editable',
                isRequired: true,
            }],
        });
        const out = buildNodePanel(
            node, [], false, [], [],
            [referenced, free],
        ).toString();
        assertMatch(
            out, /data-attribute-id="attr-company"/,
        );
        assertMatch(
            out,
            /id="prop-node-attribute-picker"/,
        );
        assertMatch(
            out,
            /option[^>]*value="attr-industry"/,
        );
        assertNotMatch(
            out,
            /option[^>]*value="attr-company"/,
        );
    },
);

Deno.test(
    'buildEdgePanel shows the transition name plus'
    + ' resolved From and To node names',
    () => {
        const out = buildEdgePanel(
            makeEdge({ name: 'Approve' }),
            makeNode({ id: 'n-1', name: 'Review' }),
            makeNode({ id: 'n-2', name: 'Done' }),
            false,
        ).toString();
        assertMatch(out, /Transition Properties/);
        assertMatch(out, /Approve/);
        assertMatch(out, /Review/);
        assertMatch(out, /Done/);
        noUnknownMagic(out);
    },
);

Deno.test(
    'buildEdgePanel disables its inputs when the'
    + ' flow is locked',
    () => {
        const out = buildEdgePanel(
            makeEdge(),
            makeNode({ id: 'n-1' }),
            makeNode({ id: 'n-2' }),
            true,
        ).toString();
        assertMatch(
            out, /id="prop-edge-name"[^>]*disabled/,
        );
    },
);

Deno.test(
    'buildToolbar disables undo, redo, and delete'
    + ' buttons when their actions are unavailable',
    () => {
        const out = buildToolbar(
            false, false, false,
        ).toString();
        assertMatch(
            out,
            /data-action="undo"[^>]*disabled/,
        );
        assertMatch(
            out,
            /data-action="redo"[^>]*disabled/,
        );
        assertMatch(
            out,
            /data-action="delete-selected"[^>]*disabled/,
        );
    },
);

Deno.test(
    'buildToolbar leaves undo, redo, and delete'
    + ' enabled when their actions are available',
    () => {
        const out = buildToolbar(
            true, true, true,
        ).toString();
        assertMatch(out, /data-action="undo"/);
        assertMatch(out, /data-action="redo"/);
        assertMatch(out, /data-action="delete-selected"/);
        assertStrictEquals(/disabled/.test(out), false);
    },
);

// list-filter: toggleStatusFilter

Deno.test(
    'toggleStatusFilter from all moves to filtered'
    + ' on the clicked status',
    () => {
        const next = toggleStatusFilter(
            { kind: 'all' as const }, 'active',
        );
        assertEquals(
            next, { kind: 'filtered', statuses: ['active'] },
        );
    },
);

Deno.test(
    'toggleStatusFilter clears back to all when'
    + ' the active status is clicked again',
    () => {
        const filtered = {
            kind: 'filtered' as const,
            statuses: ['active'],
        };
        assertEquals(
            toggleStatusFilter(filtered, 'active'),
            { kind: 'all' },
        );
    },
);

Deno.test(
    'toggleStatusFilter presses a second status'
    + ' beside the first',
    () => {
        const filtered = {
            kind: 'filtered' as const,
            statuses: ['active'],
        };
        assertEquals(
            toggleStatusFilter(filtered, 'archived'),
            {
                kind: 'filtered',
                statuses: ['active', 'archived'],
            },
        );
    },
);

Deno.test(
    'toggleStatusFilter releases one status and keeps'
    + ' the other pressed',
    () => {
        const filtered = {
            kind: 'filtered' as const,
            statuses: ['active', 'archived'],
        };
        assertEquals(
            toggleStatusFilter(filtered, 'active'),
            { kind: 'filtered', statuses: ['archived'] },
        );
    },
);

// ordered-keys: orderedKeys

Deno.test(
    'orderedKeys returns present keys in the'
    + ' supplied order',
    () => {
        const groups = { b: 1, a: 1, c: 1 };
        assertEquals(
            orderedKeys(groups, ['a', 'b', 'c']),
            ['a', 'b', 'c'],
        );
    },
);

Deno.test(
    'orderedKeys skips ordered keys absent from'
    + ' the group object',
    () => {
        const groups = { a: 1, c: 1 };
        assertEquals(
            orderedKeys(groups, ['a', 'b', 'c']),
            ['a', 'c'],
        );
    },
);

Deno.test(
    'orderedKeys appends keys not named in the'
    + ' order list after the ordered ones',
    () => {
        const groups = { z: 1, a: 1, m: 1 };
        assertEquals(
            orderedKeys(groups, ['a']),
            ['a', 'z', 'm'],
        );
    },
);

Deno.test(
    'orderedKeys treats falsy group values as'
    + ' absent',
    () => {
        const groups = { a: 0, b: 1, c: undefined };
        assertEquals(
            orderedKeys(
                groups as Record<string, unknown>,
                ['a', 'b', 'c'],
            ),
            ['b'],
        );
    },
);

Deno.test(
    'bindableRecords drops archived records but keeps'
    + ' the one currently bound',
    () => {
        const record = (
            id: string, state: string,
        ): RecordEntity => ({
            id,
            organization_id: 'AjdvjuECVZEgZoFajaIEkg',
            name: 'Record ' + id,
            description: '',
            position: 0,
            state,
        });
        const active = record(
            'rbfHGatkwQzGZJVXKJEeyw', 'active',
        );
        const archived = record(
            'dCnpryxCNwuTnCrBBDIMOw', 'archived',
        );
        const boundArchived = record(
            'aEsGMmBEFaVdWihhHXwCbw', 'archived',
        );
        assertEquals(
            bindableRecords(
                [active, archived, boundArchived]
                    .map((r) => responseMessage(r)),
                boundArchived.id,
            ).map(r => r.body().toValue().id),
            [active.id, boundArchived.id],
        );
        assertEquals(
            bindableRecords(
                [active, archived].map((r) => responseMessage(r)),
                null,
            ).map(r => r.body().toValue().id),
            [active.id],
        );
    },
);

Deno.test(
    'a goal gauge below zero still fills toward its value',
    () => {
        const out = buildGoalRow(-40, -50, 'neg').gauge
            .toString();
        const offset = Number(
            out.match(/stroke-dashoffset="([\d.]+)"/)![1],
        );
        assert(offset > 0 && offset < 1);
        assertMatch(out, /data-status="success"/);
    },
);

// The Impact card and an Objectives row weigh a value
// against its baseline the same way, so the row names the
// score it weighs and neither verdict reads as the other.
Deno.test(
    'a score row names its score, never the Impact'
    + ' card\'s words',
    () => {
        const card = new GaugePresenter(
            makeBipolarGauge(50, 78),
        ).render().toString();
        const row = buildGoalRow(78, 50, 'named');
        const onTrack = buildGoalRow(52, 50, 'on-track');
        assertMatch(
            card, /Baseline \+50 · 56% over baseline</,
        );
        // The muted line ends the verdict's sentence.
        assertMatch(
            row.words.toString(),
            new RegExp(
                'data-status="success">↑ score 56% over</span>'
                + '\\s*<span class="text-muted">baseline score \\+50<',
            ),
        );
        assertMatch(
            row.gauge.toString(),
            /aria-label="\+78, baseline \+50 · score 56% over baseline"/,
        );
        assertMatch(
            onTrack.words.toString(),
            /data-status="warning">→ score on baseline</,
        );
        assertNotMatch(card, /score/);
    },
);
