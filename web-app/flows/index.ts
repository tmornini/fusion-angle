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
import {
    CardPicker, repaintInPlace, repaintPanel,
} from '../app/card-picker.ts';
import { RingReader } from '../app/ring-reader.ts';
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
import { MAX_ZOOM, ZOOM_STEP } from '../app/flow-camera.ts';
import { buildGraphSvg } from '../app/flow-graph.ts';
import { validateFlowForCreation } from '../app/flow-publish.ts';
import { nodeBoundsBox } from '../app/flow-interactions.ts';
import {
    FlowPresenter,
    buildFlowPanel,
    searchedItems,
    type FlowPanelProblem,
} from '../app/presenters/index.ts';
import { bindListSearch } from '../app/list-search.ts';

const { signal } = createPageAbort();

// Room around the states for the curves and labels that
// reach past them.
const PREVIEW_MARGIN = 48;

const REFRESH_FAILED = 'Flow refresh failed';

// The drawing at the designer's own size.
const PREVIEW_ACTUAL_ZOOM = 1;

// What the page holds: the flows as listed, and the flow the
// panel shows, with the graph its drawing is painted from.
let flows: readonly FlowWithProjectName[] = [];
let searchText = '';
let openId: string | null = null;
let openGraph: FlowGraph | null = null;
let listEl: HTMLElement | null = null;
let panelEl: HTMLElement | null = null;
let picker: CardPicker | null = null;
let stopPreviewResize: (() => void) | null = null;
let rings: RingReader | null = null;
// The open drawing's zoom: it opens showing the whole flow
// (its fit), never larger than the designer draws it, and
// the zoom bar steps it by the designer's step between its
// fit and the designer's largest. The box's size it was
// fitted to, so only a change of size fits it again.
let previewFit = PREVIEW_ACTUAL_ZOOM;
let previewZoom = PREVIEW_ACTUAL_ZOOM;
let paintedSize = '';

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
                label: 'View projects',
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
    bindListSearch(
        '#flow-search', '#flow-search-icon',
        onSearch, signal,
    );
    panel.addEventListener(
        'click', onStatsClick, { signal },
    );
    panel.addEventListener('click', onZoomClick, { signal });
    panel.addEventListener(
        'pointerdown', onPreviewPress, { signal },
    );
    rings = new RingReader({
        // The panel holds no form.
        holdsRead: () => false,
        holdsPaint: () =>
            panel.querySelector('[data-panning]') !== null,
        reread: rereadPanel,
        closes: document,
    }, signal);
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

// A search narrows the list only: the open flow stays open.
function onSearch(text: string): void {
    searchText = text;
    renderList();
}

function renderList(): void {
    const list = listEl;
    if (!list || !picker) return;
    const shown = searchedItems(
        flows, searchText,
        ({ summary, projectName }) => [
            summary.name, projectName ?? '',
        ],
    );
    const cards = html`${shown.map(({ summary, projectName }) =>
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
    await rings?.reading(() => repaintPanel(panel, () => loadInto({
        container: panel,
        skeleton: buildSkeleton('detail', 1),
        fetch: () => readFlow(ctx, id),
        retry: () => void openFlow(id),
        onData: (read) => {
            if (openId !== id) return;
            paintFlow(panel, id, listed, read);
        },
    })));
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
    const preview = panel.querySelector<HTMLElement>(
        '#flow-preview',
    );
    stopPreviewResize = preview === null
        ? null
        : subscribeResize(preview, () => {
            if (sizeOf(preview) !== paintedSize) {
                paintPreview();
            }
        });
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
    rings?.paint(() => {
        // Another flow opened while this paint waited.
        if (openId !== id) return;
        const camera = previewCamera(panel);
        repaintInPlace(
            panel, () => paintFlow(panel, id, listed, read),
        );
        if (camera !== null) keepCamera(panel, camera);
    });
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
    const preview = host?.parentElement;
    if (!graph || !host || !preview) return;
    paintedSize = sizeOf(preview);
    // Measured with nothing drawn, so a drawing too big for
    // the box takes no scrollbar's width from it.
    setHtml(host, html``);
    const w = preview.clientWidth;
    const h = preview.clientHeight;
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
    fitToDrawing(host, preview);
}

// Widen the view to what was actually drawn — loop-backs
// and labels can reach past the states' box — and open it
// at its fit: the whole flow in the box, no larger than
// the designer's size.
function fitToDrawing(
    host: HTMLElement, preview: HTMLElement,
): void {
    const svg = host.querySelector('svg');
    const content = host.querySelector('.flow-content');
    if (
        !(svg instanceof SVGSVGElement)
        || !(content instanceof SVGGraphicsElement)
    ) return;
    const b = content.getBBox();
    if (b.width <= 0 || b.height <= 0) return;
    const width = b.width + PREVIEW_MARGIN;
    const height = b.height + PREVIEW_MARGIN;
    svg.setAttribute('viewBox', [
        b.x - PREVIEW_MARGIN / 2,
        b.y - PREVIEW_MARGIN / 2,
        width,
        height,
    ].join(' '));
    sizeDrawing(svg, 0);
    preview.dataset.fitted = '';
    previewFit = Math.min(
        PREVIEW_ACTUAL_ZOOM,
        preview.clientWidth / width,
        preview.clientHeight / height,
    );
    zoomPreview(preview, previewFit);
}

// The box's outer size, which no scrollbar changes.
function sizeOf(preview: HTMLElement): string {
    return `${preview.offsetWidth}x${preview.offsetHeight}`;
}

// The drawing's size at a zoom, from its view.
function sizeDrawing(svg: SVGSVGElement, zoom: number): void {
    const view = svg.viewBox.baseVal;
    svg.setAttribute('width', String(Math.round(view.width * zoom)));
    svg.setAttribute(
        'height', String(Math.round(view.height * zoom)),
    );
}

// Zoom the drawing about the middle of what the box shows,
// and set the bar: its level, and each button that would
// change nothing turned off. A drawing larger than its box
// can be dragged.
function zoomPreview(preview: HTMLElement, zoom: number): void {
    const svg = preview.querySelector('svg');
    const frame = preview.parentElement;
    if (!(svg instanceof SVGSVGElement) || !frame) return;
    const midX = (preview.scrollLeft + preview.clientWidth / 2)
        / preview.scrollWidth;
    const midY = (preview.scrollTop + preview.clientHeight / 2)
        / preview.scrollHeight;
    previewZoom = zoom;
    sizeDrawing(svg, zoom);
    preview.scrollLeft =
        midX * preview.scrollWidth - preview.clientWidth / 2;
    preview.scrollTop =
        midY * preview.scrollHeight - preview.clientHeight / 2;
    preview.toggleAttribute(
        'data-pannable',
        preview.scrollWidth > preview.clientWidth
            || preview.scrollHeight > preview.clientHeight,
    );
    const level = frame.querySelector('[data-flow-zoom-level]');
    if (level) level.textContent = `${Math.round(zoom * 100)}%`;
    const unchanged: Record<string, boolean> = {
        out: zoom <= previewFit,
        in: zoom >= MAX_ZOOM,
        fit: zoom === previewFit,
        actual: zoom === PREVIEW_ACTUAL_ZOOM,
    };
    for (
        const button of frame.querySelectorAll<HTMLButtonElement>(
            '[data-flow-zoom]',
        )
    ) {
        button.disabled = unchanged[
            getRequiredAttribute(button, 'data-flow-zoom')
        ]!;
    }
}

// Where the person has the drawing: its zoom, and the point
// of it, in its own units, at the middle of the box.
type PreviewCamera = {
    readonly zoom: number;
    readonly x: number;
    readonly y: number;
};

// Where the box's middle is, and how far it sits into the
// drawing, on the screen.
function previewMiddle(
    preview: HTMLElement, svg: SVGSVGElement,
): { readonly x: number; readonly y: number } {
    const box = preview.getBoundingClientRect();
    const drawing = svg.getBoundingClientRect();
    return {
        x: box.left + preview.clientWidth / 2 - drawing.left,
        y: box.top + preview.clientHeight / 2 - drawing.top,
    };
}

function previewParts(panel: HTMLElement) {
    const preview = panel.querySelector<HTMLElement>(
        '#flow-preview',
    );
    const svg = preview?.querySelector('svg');
    return preview && svg instanceof SVGSVGElement
        ? { preview, svg }
        : null;
}

// Null at the fit, which shows the whole drawing: nobody
// moved it, and a repaint fits it again.
function previewCamera(panel: HTMLElement): PreviewCamera | null {
    const parts = previewParts(panel);
    if (parts === null || previewZoom === previewFit) return null;
    const { preview, svg } = parts;
    const view = svg.viewBox.baseVal;
    const middle = previewMiddle(preview, svg);
    return {
        zoom: previewZoom,
        x: view.x + middle.x / previewZoom,
        y: view.y + middle.y / previewZoom,
    };
}

function keepCamera(
    panel: HTMLElement, camera: PreviewCamera,
): void {
    const parts = previewParts(panel);
    if (parts === null) return;
    const { preview, svg } = parts;
    zoomPreview(preview, Math.max(previewFit, camera.zoom));
    const view = svg.viewBox.baseVal;
    const middle = previewMiddle(preview, svg);
    preview.scrollLeft +=
        (camera.x - view.x) * previewZoom - middle.x;
    preview.scrollTop +=
        (camera.y - view.y) * previewZoom - middle.y;
}

// A zoom bar button: a step out or in, the whole flow, or
// the designer's size.
function onZoomClick(e: MouseEvent): void {
    if (!(e.target instanceof Element)) return;
    const button = e.target.closest<HTMLElement>('[data-flow-zoom]');
    const preview = panelEl?.querySelector<HTMLElement>(
        '#flow-preview',
    );
    if (!button || !preview) return;
    // A step out that would stop short of the fit by less
    // than half a step lands on it.
    const out = previewZoom - ZOOM_STEP;
    const steps: Record<string, number> = {
        out: out < previewFit + ZOOM_STEP / 2 ? previewFit : out,
        in: Math.min(MAX_ZOOM, previewZoom + ZOOM_STEP),
        fit: previewFit,
        actual: PREVIEW_ACTUAL_ZOOM,
    };
    zoomPreview(
        preview,
        steps[getRequiredAttribute(button, 'data-flow-zoom')]!,
    );
}

// A drag across a drawing larger than its box moves it,
// as the scrollbars and the wheel do.
function onPreviewPress(e: PointerEvent): void {
    if (!e.isPrimary || e.button !== 0) return;
    if (!(e.target instanceof Element)) return;
    const preview = e.target.closest<HTMLElement>(
        '#flow-preview[data-pannable]',
    );
    if (!preview) return;
    e.preventDefault();
    preview.setPointerCapture(e.pointerId);
    preview.dataset.panning = '';
    const press = new AbortController();
    let lastX = e.clientX;
    let lastY = e.clientY;
    preview.addEventListener('pointermove', (m) => {
        preview.scrollLeft -= m.clientX - lastX;
        preview.scrollTop -= m.clientY - lastY;
        lastX = m.clientX;
        lastY = m.clientY;
    }, { signal: press.signal });
    for (const type of ['pointerup', 'pointercancel'] as const) {
        preview.addEventListener(type, () => {
            delete preview.dataset.panning;
            press.abort();
            rings?.release();
        }, { signal: press.signal });
    }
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

// A write changed what the page shows: list again, then
// ring the panel.
async function refresh(): Promise<void> {
    flows = await getFlowsWithProjectNames(sessionContext());
    renderList();
    rings?.ring();
}

// The painted flow, still listed, repaints in place; one not
// yet painted opens; with the open one gone, the first
// listed opens, or with none the panel empties.
async function rereadPanel(): Promise<void> {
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
