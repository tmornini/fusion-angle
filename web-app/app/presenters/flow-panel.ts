import { html, type SafeHtml } from '../safe-html.ts';
import {
    ICON_SIZE,
    iconBarChart,
    iconFolderKanban,
    iconMinus,
    iconPlus,
} from '../icons.ts';
import { buildPageUrl } from '../navigation.ts';

// A state that keeps the flow from taking work orders, by
// name: flow-publish.ts's problems, which name nodes by id.
export interface FlowPanelProblem {
    readonly kind: 'zero_members' | 'dead_end';
    readonly stateName: string;
}

export interface FlowPanelView {
    readonly id: string;
    readonly name: string;
    readonly projectName: string | undefined;
    readonly nodeCount: number;
    readonly edgeCount: number;
    readonly recordName: string | null;
    readonly problems: readonly FlowPanelProblem[];
}

function counted(n: number, one: string, many: string): string {
    return `${n} ${n === 1 ? one : many}`;
}

// One entry per kind of problem, naming its states in the
// order the flow holds them.
const PROBLEM_LINES: readonly {
    readonly kind: FlowPanelProblem['kind'];
    readonly label: string;
}[] = [
    { kind: 'zero_members', label: 'No members' },
    { kind: 'dead_end', label: 'No way out' },
];

// The problems on one line along the drawing's top. Where
// they run past it the line scrolls, by swipe or by the
// arrow keys, so every state is reachable; the whole of it
// is also the line's title. The heading's badge counts the
// states.
function buildProblems(
    problems: readonly FlowPanelProblem[],
): SafeHtml {
    const entries = PROBLEM_LINES.map(({ kind, label }) => ({
        kind,
        label,
        names: problems
            .filter(p => p.kind === kind)
            .map(p => p.stateName),
    })).filter(e => e.names.length > 0);
    const whole = entries
        .map(e => `${e.label}: ${e.names.join(', ')}`)
        .join(' · ');
    return html`<p class="flow-preview-problems" tabindex="0"
        title="${whole}">${entries.map(({ kind, label, names }) =>
            html`<span data-flow-problem="${kind}"><span
                class="font-semibold">${label}:</span> ${
                names.join(', ')
            }</span>`)}</p>`;
}

// The Flows page's open flow: its name, readiness and the
// ways into its designer and statistics, then its drawing,
// with its problems along the drawing's top. The drawing
// is painted into #flow-preview after the panel is in the
// page, when its box can be measured.
export function buildFlowPanel(v: FlowPanelView): SafeHtml {
    const ready = v.problems.length === 0;
    const states = counted(v.nodeCount, 'state', 'states');
    const transitions = counted(
        v.edgeCount, 'transition', 'transitions',
    );
    return html`<div class="${
        'list-detail-head flex flex-wrap items-start'
        + ' justify-between gap-4 mb-4'
    }">
        <div class="list-detail-title min-w-0 flex flex-col gap-2">
            <h2 class="text-xl font-display font-bold">${
                v.name
            }</h2>
            <div class="${
                'flex flex-wrap items-center gap-2'
                + ' text-sm text-muted'
            }">
                <span class="${
                    ready
                        ? 'badge badge-success'
                        : 'badge badge-warning'
                }" data-flow-readiness="${
                    ready ? 'ready' : 'not-ready'
                }">${
                    ready
                        ? 'Ready for work orders'
                        : counted(
                            v.problems.length,
                            'state needs',
                            'states need',
                        ) + ' attention'
                }</span>
                ${v.projectName === undefined
                    ? html``
                    : html`<span class="${
                        'badge badge-outline text-xs'
                    }">${
                        iconFolderKanban(ICON_SIZE.xs, '')
                    } ${v.projectName}</span>`}
                <span>${states} · ${transitions}</span>
                <span>${
                    v.recordName === null
                        ? 'No record bound'
                        : 'Record: ' + v.recordName
                }</span>
            </div>
        </div>
        <div class="list-detail-actions flex gap-2">
            <button class="btn btn-outline gap-2"
                data-flow-stats="${v.id}"
                >${
                iconBarChart(ICON_SIZE.base, '')
            } Statistics</button>
            <a id="flow-designer-link" class="btn btn-primary"
                href="${buildPageUrl(
                    'flow-detail', { flowId: v.id },
                )}">Open in designer</a>
        </div>
    </div>
    <div class="list-detail-body">
        <div class="flow-preview-frame">
            <div class="flow-preview-bar">
                ${ready ? html`` : buildProblems(v.problems)}
                ${buildZoomBar()}
            </div>
            <div id="flow-preview" class="flow-preview"
                role="img" aria-label="${
                    `Drawing of ${v.name}: ${states}, ${transitions}`
                }"><div class="flow-preview-canvas" inert></div></div>
        </div>
    </div>`;
}

// The drawing's zoom, beside it rather than in it: the
// drawing is one image to assistive technology. The level
// is filled in once the drawing is measured.
function buildZoomBar(): SafeHtml {
    return html`<div class="flow-preview-zoom" role="toolbar"
        aria-label="Zoom the drawing">
        <button type="button" class="btn btn-ghost btn-icon btn-sm"
            data-flow-zoom="out" title="Zoom out"
            aria-label="Zoom out"
            >${iconMinus(ICON_SIZE.base, '')}</button>
        <span class="flow-preview-zoom-level"
            data-flow-zoom-level aria-live="polite"></span>
        <button type="button" class="btn btn-ghost btn-icon btn-sm"
            data-flow-zoom="in" title="Zoom in"
            aria-label="Zoom in"
            >${iconPlus(ICON_SIZE.base, '')}</button>
        <button type="button" class="btn btn-ghost btn-sm"
            data-flow-zoom="fit"
            title="Show the whole flow">Fit</button>
        <button type="button" class="btn btn-ghost btn-sm"
            data-flow-zoom="actual"
            title="Show at the designer's size">Full size</button>
    </div>`;
}
