import {
    $required,
    getRequiredAttribute,
} from '../app/dom.ts';
import {
    html,
    setHtml,
} from '../app/safe-html.ts';
import {
    buildSkeleton,
    loadInto,
} from '../app/loading-states.ts';
import { subscribeOnce } from '../../client/channels.ts';
import { handlePageLoadError } from '../app/page-loader.ts';
import {
    ICON_SIZE,
    iconGitBranch,
} from '../app/icons.ts';
import { navigateTo } from '../app/navigation.ts';
import { subscribeResize } from '../app/adapters/index.ts';
import { CardPicker, repaintPanel } from
    '../app/card-picker.ts';
import { createPageAbort } from '../app/page-lifecycle.ts';
import { reportFault } from '../app/error-helpers.ts';
import {
    subscribeFlowChanges,
    getFlowsWithProjectNames,
    getRecordEntities,
    getRecordForFlow,
    type FlowWithProjectName,
    type RequestContext,
} from '../../client/index.ts';
import type { FlowGraph } from '../../client/flow-queries.ts';
import type {
    RecordEntity,
    RecordId,
} from '../../shared/types.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';
import { sessionContext } from '../app/client.ts';
import { getRenderableFlowGraph } from '../app/flow-graph-layout.ts';
import { arrangeFlow } from '../app/flow-arrangement.ts';
import { buildGraphSvg } from '../app/flow-graph.ts';
import { validateFlowForCreation } from '../app/flow-publish.ts';
import { nodeBoundsBox } from '../app/flow-interactions.ts';
import {
    FlowPresenter,
    buildFlowPanel,
    type FlowPanelProblem,
} from '../app/presenters/index.ts';

const { signal } = createPageAbort();

// Room around the states for the curves and labels that
// reach past them.
const PREVIEW_MARGIN = 48;

const REFRESH_FAILED = 'Flow refresh failed';

// What the page holds: the flows as listed, and the flow the
// panel shows, with the graph its drawing is painted from.
let flows: readonly FlowWithProjectName[] = [];
let openId: string | null = null;
let openGraph: FlowGraph | null = null;
let listEl: HTMLElement | null = null;
let panelEl: HTMLElement | null = null;
let picker: CardPicker | null = null;
let stopPreviewResize: (() => void) | null = null;

export async function init(
    params?: Record<string, string>,
): Promise<void> {
    const flowListEl = $required(
        '#flow-list', document,
    );
    const panel = $required('#flow-panel', document);
    panelEl = panel;
    // The named flow's read, so the page is ready once both
    // sides have painted.
    let opened: Promise<void> = Promise.resolve();

    const ctx = sessionContext();
    await loadInto({
        container: flowListEl,
        skeleton: buildSkeleton('card-list', 4),
        fetch: () => getFlowsWithProjectNames(ctx),
        retry: () => void init(params),
        emptyState: {
            icon: iconGitBranch(ICON_SIZE['2xl'], ''),
            title: 'No Flows Yet',
            description:
                'Flows are created'
                + ' from the project'
                + ' detail page.',
            action: {
                label: 'View Projects',
                href:
                    '../projects/'
                    + 'index.html',
            },
            onEmpty: () => {
                panel.classList.add('hidden');
                subscribeOnce(
                    subscribeFlowChanges, init,
                    err => handlePageLoadError('flows', err),
                );
            },
        },
        onData: result => {
            opened = onFlowsLoaded(
                result, flowListEl, panel, params,
            );
        },
    });
    await opened;
}

// The address names the flow to open; with none named, or
// one no longer listed, the first one listed opens.
async function onFlowsLoaded(
    result: FlowWithProjectName[],
    flowListEl: HTMLElement,
    panel: HTMLElement,
    params: Record<string, string> | undefined,
): Promise<void> {
    flows = result;
    listEl = flowListEl;
    panel.classList.remove('hidden');
    const cards: CardPicker = new CardPicker({
        list: flowListEl,
        panel,
        cardAttribute: 'data-flow-card',
        openId: () => openId,
        holdsInput: holdsNothing,
        pick: (id) => {
            cards.pickBeside(
                id, holdsNothing,
                (picked) => void openFlow(picked),
            );
        },
    }, signal);
    picker = cards;
    renderList();

    flowListEl.addEventListener(
        'click', onStatsClick, { signal },
    );
    panel.addEventListener(
        'click', onStatsClick, { signal },
    );
    subscribeFlowChanges(() => void refresh());

    const named = params?.id;
    const id = named !== undefined && isListed(named)
        ? named
        : flows[0]?.summary.id;
    if (id === undefined) return;
    await openFlow(id);
}

// The flow's panel is read-only: no form, and nothing typed.
function holdsNothing(): boolean {
    return false;
}

function isListed(id: string): boolean {
    return flows.some(f => f.summary.id === id);
}

function renderList(): void {
    const list = listEl;
    if (!list || !picker) return;
    const cards = html`${flows.map(({ summary, projectName }) =>
        new FlowPresenter(summary, projectName).render())}`;
    picker.repaintCards(() => setHtml(list, cards));
    picker.markOpen();
}

// Open a flow in the panel: its graph for the readiness and
// the drawing, and its bound record, read beside the
// organization's records for its name as the designer reads
// them. A slower answer for a flow since left behind is
// dropped.
async function openFlow(id: string): Promise<void> {
    const panel = panelEl;
    if (!panel || !picker) return;
    openId = id;
    openGraph = null;
    picker.markOpen();
    const listed = flows.find(f => f.summary.id === id);
    if (!listed) return;
    const ctx = sessionContext();
    await repaintPanel(panel, () => loadInto({
        container: panel,
        skeleton: buildSkeleton('detail', 1),
        fetch: () => readFlow(ctx, id),
        retry: () => void openFlow(id),
        onData: (read) => {
            if (openId !== id) return;
            paintFlow(panel, id, listed, read);
        },
    }));
}

// What the panel paints of one flow.
function readFlow(ctx: RequestContext, id: string) {
    return Promise.all([
        getRenderableFlowGraph(ctx, id),
        getRecordForFlow(ctx, id),
        getRecordEntities(ctx),
    ]);
}

type FlowRead = Awaited<ReturnType<typeof readFlow>>;

function paintFlow(
    panel: HTMLElement,
    id: string,
    listed: FlowWithProjectName,
    [graph, recordId, records]: FlowRead,
): void {
    openGraph = graph;
    setHtml(panel, buildFlowPanel({
        id,
        name: graph.name,
        projectName: listed.projectName,
        nodeCount: graph.nodes.length,
        edgeCount: graph.edges.length,
        recordName: recordId === null
            ? null
            : recordNameOf(records, recordId),
        problems: problemsOf(graph),
    }));
    paintPreview();
    stopPreviewResize?.();
    const preview = panel.querySelector('#flow-preview');
    stopPreviewResize = preview === null
        ? null
        : subscribeResize(preview, paintPreview);
}

// The painted flow, read again and painted over in place,
// so the panel keeps its height and where it was scrolled,
// unless another flow opened meanwhile or a later list no
// longer holds it. A failed read keeps what is painted and
// says so.
async function reloadFlow(id: string): Promise<void> {
    const panel = panelEl;
    if (!panel) return;
    const ctx = sessionContext();
    let read: FlowRead;
    try {
        read = await readFlow(ctx, id);
    } catch (err) {
        if (openId !== id) return;
        reportFault(ctx, REFRESH_FAILED, err);
        return;
    }
    const listed = flows.find(f => f.summary.id === id);
    if (openId !== id || listed === undefined) return;
    repaintPanel(panel, () => paintFlow(panel, id, listed, read));
}

// A bound record is one of the organization's: a record a
// flow names cannot be deleted (api/record-type-refs.ts).
function recordNameOf(
    records: readonly HttpMessage<RecordEntity>[],
    id: RecordId,
): string {
    return records
        .map(message => message.body().toValue())
        .find(record => record.id === id)!
        .name;
}

// The designer's readiness rule (flow-publish.ts), with each
// problem's state named rather than numbered.
function problemsOf(graph: FlowGraph): FlowPanelProblem[] {
    const names = new Map(graph.nodes.map(n => [n.id, n.name]));
    return validateFlowForCreation(graph.message).problems
        .map(p => ({
            kind: p.kind,
            stateName: names.get(p.nodeId)!,
        }));
}

// Draw the open flow to fit its box, read-only: the
// designer's own renderer with nothing selected, inside an
// inert wrapper so none of it takes focus. Drawn unlocked so
// it wears the designer's usual colours; its connection
// ports are hidden (pages-flows.css).
function paintPreview(): void {
    const graph = openGraph;
    const host = panelEl?.querySelector<HTMLElement>(
        '.flow-preview-canvas',
    );
    if (!graph || !host) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w <= 0 || h <= 0) return;
    const arranged = arrangeFlow(
        graph, { kind: 'measured', w, h },
    );
    const box = nodeBoundsBox(arranged.nodes.map(n => ({
        x: n.positionX, y: n.positionY,
    })));
    if (box === null) {
        setHtml(host, html``);
        return;
    }
    setHtml(host, buildGraphSvg(
        [...arranged.nodes],
        graph.edges,
        box.minX - PREVIEW_MARGIN,
        box.minY - PREVIEW_MARGIN,
        box.maxX - box.minX + 2 * PREVIEW_MARGIN,
        box.maxY - box.minY + 2 * PREVIEW_MARGIN,
        { kind: 'none' },
        false,
        false,
        null,
        arranged.edgeWaypoints,
        '',
    ));
    fitToDrawing(host);
}

// Widen the view to what was actually drawn — loop-backs
// and labels can reach past the states' box.
function fitToDrawing(host: HTMLElement): void {
    const svg = host.querySelector('svg');
    const content = host.querySelector('.flow-content');
    if (
        !(svg instanceof SVGSVGElement)
        || !(content instanceof SVGGraphicsElement)
    ) return;
    const b = content.getBBox();
    if (b.width <= 0 || b.height <= 0) return;
    svg.setAttribute('viewBox', [
        b.x - PREVIEW_MARGIN / 2,
        b.y - PREVIEW_MARGIN / 2,
        b.width + PREVIEW_MARGIN,
        b.height + PREVIEW_MARGIN,
    ].join(' '));
}

// A Statistics button, on a card or in the panel, goes to
// the flow's statistics.
function onStatsClick(e: MouseEvent): void {
    if (!(e.target instanceof Element)) return;
    const stats = e.target.closest<HTMLElement>('[data-flow-stats]');
    if (!stats) return;
    navigateTo('flow-stats', {
        flowId: getRequiredAttribute(stats, 'data-flow-stats'),
    });
}

// A write changed what the page shows: list again. The
// painted flow, still listed, repaints in place; one not yet
// painted opens; with the open one gone, the first listed
// opens, or with none the panel empties.
async function refresh(): Promise<void> {
    flows = await getFlowsWithProjectNames(sessionContext());
    renderList();
    if (openId !== null && isListed(openId) && openGraph !== null) {
        await reloadFlow(openId);
        return;
    }
    const id = openId !== null && isListed(openId)
        ? openId
        : flows[0]?.summary.id;
    if (id === undefined) {
        openId = null;
        const panel = panelEl;
        if (panel) repaintPanel(panel, () => setHtml(panel, html``));
        return;
    }
    await openFlow(id);
}
