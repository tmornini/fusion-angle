import {
    html, setHtml, SafeHtml, trusted,
} from '../safe-html.ts';
import { mutateSlot } from '../dom.ts';
import {
    type IconSize,
    ICON_SIZE,
    iconClock,
    iconDollarSign,
    iconCheckCircle2,
    iconPlus,
    iconArrowUpRight, iconArrowDownRight,
    iconMinus,
    iconGitBranch, iconInfo,
    iconEdit, iconSave, iconX,
    iconTrendingUp,
} from '../icons.ts';
import {
    formatCalendarDate,
    toDateInputValue,
    DISPLAY_ABSENT,
} from '../format.ts';
import type { ProjectFieldsPatch } from '../../../client/index.ts';
import type { ProjectState } from '../../../shared/types.ts';
import {
    type ProjectView, figureText, varianceTone,
} from '../project-view.ts';
import {
    PROJECT_STATE_CONFIG,
} from './state-display.ts';
import {
    COST_DIVISOR,
    isProjectState,
} from '../../../shared/types.ts';
import type {
    FlowListItem,
} from '../../../client/flows.ts';

export interface ProjectDraftFields {
    title: string;
    description: string;
    state: string;
    startDate: string;
    targetEndDate: string;
    costBaseline: string;
}

export type ProjectFieldKey =
    keyof ProjectDraftFields;

export interface ProjectPatch {
    fields: ProjectFieldsPatch;
    state: ProjectState;
}

export function projectDraftFromView(
    view: ProjectView,
): ProjectDraftFields {
    return {
        title: view.titleText(),
        description: view.descriptionText(),
        state: view.stateValue(),
        startDate: toDateInputValue(
            view.startDateValue(),
        ),
        targetEndDate: toDateInputValue(
            view.targetEndDateValue(),
        ),
        costBaseline: String(
            view.costBaselineK(),
        ),
    };
}

export function projectPatchFromDraft(
    view: ProjectView,
    draft: ProjectDraftFields,
): ProjectPatch {
    const fallbackState = view.stateValue();
    const state = isProjectState(draft.state)
        ? draft.state
        : fallbackState;
    // An empty or non-numeric cost is a MISSING value, not
    // zero — Number('') is 0, and storing it would fabricate
    // a $0k baseline. Throw; the save path's catch surfaces
    // the message as a toast.
    const costK = Number(draft.costBaseline);
    if (
        draft.costBaseline.trim() === ''
        || Number.isNaN(costK)
    ) {
        throw new Error(
            'estimated cost must be a number, got "'
            + draft.costBaseline + '"',
        );
    }
    return {
        fields: {
            title: draft.title,
            description: draft.description,
            startDate: draft.startDate,
            targetEndDate: draft.targetEndDate,
            estimatedCost: costK * COST_DIVISOR,
        },
        state,
    };
}

function buildShell(
    container: HTMLElement,
): void {
    setHtml(container, html`
<div class="project-detail-host">
    <div class="${
        'list-detail-head flex flex-wrap items-start'
        + ' justify-between gap-4 mb-4'
    }">
        <div class="list-detail-title project-title-slot">
        </div>
        <div class="${
            'list-detail-actions flex flex-wrap'
            + ' items-start gap-2'
        }">
            <div id="project-review-actions">
            </div>
            <div id="project-lifecycle-actions">
            </div>
            <div class="${
                'flex gap-2'
                + ' project-actions-slot'
            }"></div>
        </div>
    </div>

    ${buildTabButtons()}
    <div class="list-detail-body">
        <div class="tab-panel stack-lg"
            id="tab-project-overview">
            <div class="project-metrics-slot"></div>
            <div class="project-summary-slot"></div>
        </div>
        <div class="tab-panel hidden"
            id="tab-project-objectives">
            <div id="project-objectives-section"></div>
        </div>
        <div class="tab-panel hidden"
            id="tab-project-flows">
            <div class="project-sidebar-slot"></div>
        </div>
    </div>
    ${buildNewFlowDialog()}
</div>`);
}

// The project's views: one shows at a time, so its
// objectives and flows are a click away, not a scroll.
const PROJECT_TABS = [
    { id: 'project-overview', label: 'Overview' },
    { id: 'project-objectives', label: 'Objectives' },
    { id: 'project-flows', label: 'Flows' },
] as const;

function buildTabButtons(): SafeHtml {
    return html`<div class="list-detail-tabs"
        aria-label="Project views">${PROJECT_TABS.map(
            ({ id, label }, index) => html`<button
                type="button"
                class="list-detail-tab${
                    index === 0 ? ' active' : ''
                }"
                data-tab="${id}">${label}</button>`,
        )}</div>`;
}

function buildReadonlyTitleSection(
    view: ProjectView,
): SafeHtml {
    const cfg = PROJECT_STATE_CONFIG[view.stateValue()];
    return html`
        <h2 class="${
            'text-xl font-display'
            + ' font-bold mb-2'
        }">
            ${view.titleText()}
        </h2>
        <div class="${
            'flex flex-wrap items-center gap-3'
        }">
            <span class="${
                'badge '
                + cfg.className
                + ' text-xs'
            }">
                ${iconCheckCircle2(ICON_SIZE.sm, '')}
                ${cfg.label}
            </span>
        </div>`;
}

function buildEditableTitleSection(
    draft: ProjectDraftFields,
): SafeHtml {
    const stateOptions =
        Object.entries(
            PROJECT_STATE_CONFIG,
        ).map(([key, cfg]) =>
            html`<option
                value="${key}"
                ${trusted(
                    key === draft.state
                        ? 'selected'
                        : '',
                )}>${cfg.label}</option>`,
        );
    return html`
        <div class="${
            'flex flex-wrap items-center'
            + ' gap-3 mb-2'
        }">
            <input class="${
                'input input-md-bold'
            }"
                id="project-edit-title"
                data-project-field="title"
                value="${draft.title}" />
            <select class="${
                'input select-auto'
            }"
                id="project-edit-state"
                data-project-field="state">
                ${stateOptions}
            </select>
        </div>`;
}

function buildReadonlyActionButtons(
): SafeHtml {
    return html`
        <button
            class="${
                'btn btn-outline gap-2'
            }"
            id="project-edit-btn"
            data-project-action="edit">
            ${iconEdit(ICON_SIZE.base, '')} Edit
        </button>`;
}

function buildEditableActionButtons(
): SafeHtml {
    return html`
        <button
            class="${
                'btn btn-outline gap-2'
            }"
            id="project-cancel-btn"
            data-project-action="cancel">
            ${iconX(ICON_SIZE.base, '')} Cancel
        </button>
        <button
            class="${
                'btn btn-primary gap-2'
            }"
            id="project-save-btn"
            data-project-action="save">
            ${iconSave(ICON_SIZE.base, '')} Save
        </button>`;
}

function buildReadonlyDateCell(
    label: string,
    savedDate: string,
): SafeHtml {
    return html`
        <div>
            <p class="text-xs text-muted">${label}</p>
            <p class="text-sm font-medium">${
                formatCalendarDate(savedDate)
            }</p>
        </div>`;
}

function buildEditableDateCell(
    label: string,
    id: string,
    field: ProjectFieldKey,
    value: string,
): SafeHtml {
    return html`
        <div>
            <label class="text-xs text-muted"
                for="${id}">${label}</label>
            <input type="date"
                id="${id}"
                data-project-field="${field}"
                value="${value}"
                class="input mt-1" />
        </div>`;
}

function buildScheduleProgress(
    view: ProjectView,
): SafeHtml {
    return html`
        <div class="project-schedule-progress">
            <div class="progress flex-fill"
                role="progressbar"
                aria-label="Schedule progress"
                aria-valuemin="0" aria-valuemax="100"
                aria-valuenow="${view.progressPercent()}"
            ><div class="progress-fill"
                style="--progress-fill:${
                    view.progressPercent()
                }%"></div></div>
            <span class="text-sm font-bold text-primary">${
                view.progressPercent()
            }%</span>
        </div>`;
}

// The schedule, then the description: what the project is
// reads under how it is doing.
function buildProjectSummary(
    view: ProjectView,
    dates: SafeHtml,
    description: SafeHtml,
): SafeHtml {
    return html`
        <section class="project-summary">
            <h2 class="sr-only">Project Summary</h2>
            <div class="grid grid-cols-2 gap-4">${dates}</div>
            ${buildScheduleProgress(view)}
            ${description}
        </section>`;
}

function buildReadonlyProjectSummary(
    view: ProjectView,
): SafeHtml {
    return buildProjectSummary(
        view,
        html`${buildReadonlyDateCell(
            'Start Date', view.startDateValue(),
        )}${buildReadonlyDateCell(
            'Target End', view.targetEndDateValue(),
        )}`,
        html`<p class="text-sm text-muted">${
            view.descriptionText()
        }</p>`,
    );
}

function buildEditableProjectSummary(
    view: ProjectView,
    draft: ProjectDraftFields,
): SafeHtml {
    return buildProjectSummary(
        view,
        html`${buildEditableDateCell(
            'Start Date', 'project-edit-start-date',
            'startDate', draft.startDate,
        )}${buildEditableDateCell(
            'Target End', 'project-edit-end-date',
            'targetEndDate', draft.targetEndDate,
        )}`,
        html`<textarea class="textarea resize-none"
            id="project-edit-description"
            data-project-field="description"
            aria-label="Description"
            rows="3">${draft.description}</textarea>`,
    );
}

interface MetricArgs {
    label: string;
    inputId: string;
    field: ProjectFieldKey | null;
    icon: (
        s: IconSize, c: string,
    ) => SafeHtml;
    baseline: number | null;
    actual: number | null;
    unit: string;
    prefix: string;
    isLowerBetter: boolean;
}

function buildVariance(
    baseline: number | null,
    actual: number | null,
    isLowerBetter: boolean,
    unit: string,
    prefix: string,
): SafeHtml {
    const tone = varianceTone(
        baseline, actual, isLowerBetter,
    );
    if (baseline === null || actual === null) {
        return html`<span class="text-muted"
            >${DISPLAY_ABSENT}</span>`;
    }
    const diff = actual - baseline;
    if (tone === 'even')
        return html`<span class="text-muted"
            >${iconMinus(ICON_SIZE.base, '')} 0</span>`;
    const icon = diff < 0
        ? iconArrowDownRight(ICON_SIZE.base, '')
        : iconArrowUpRight(ICON_SIZE.base, '');
    return html`<span class="${
        'flex items-center gap-1'
        + ' font-bold text-sm '
        + 'variance-' + tone
    }">${icon} ${prefix}${
        Math.abs(diff)
    }${unit}</span>`;
}

// The actual figure first and large, then what it is
// measured against and by how much it differs.
function buildMetricCell(
    m: MetricArgs,
    baselineCell: SafeHtml,
): SafeHtml {
    return html`
        <div class="metric-cell">
            <p class="metric-cell-label">
                ${m.icon(ICON_SIZE.base, 'text-primary')}
                ${m.label}
            </p>
            <p class="metric-cell-actual">${
                figureText(m.actual, m.prefix, m.unit)
            }</p>
            <div class="metric-cell-plan">
                <span class="text-muted">of</span>
                ${baselineCell}
                ${buildVariance(
                    m.baseline,
                    m.actual,
                    m.isLowerBetter,
                    m.unit,
                    m.prefix,
                )}
            </div>
        </div>`;
}

function buildReadonlyBaselineCell(
    m: MetricArgs,
): SafeHtml {
    return html`<span class="${
        'text-sm font-medium'
    }">${
        figureText(m.baseline, m.prefix, m.unit)
    }</span>`;
}

function buildEditableBaselineCell(
    m: MetricArgs,
): SafeHtml {
    if (!m.field) {
        return buildReadonlyBaselineCell(m);
    }
    return html`<input
        type="number"
        id="${
            'project-edit-'
            + m.inputId
            + '-baseline'
        }"
        data-project-field="${m.field}"
        value="${String(m.baseline)}"
        class="${
            'input input-narrow-num'
        }"
        min="0"
        step="any" />`;
}

function buildMetrics(
    view: ProjectView,
    costBaseline: number,
    baselineCell: (
        m: MetricArgs,
    ) => SafeHtml,
): SafeHtml {
    const metrics: MetricArgs[] = [
        {
            label: 'Time',
            inputId: 'time',
            field: null,
            icon: iconClock,
            baseline: view.timeBaselineDays(),
            actual: view.timeActualDays(),
            unit: 'd',
            prefix: '',
            isLowerBetter: true,
        },
        {
            label: 'Cost',
            inputId: 'cost',
            field: 'costBaseline',
            icon: iconDollarSign,
            baseline: costBaseline,
            actual: view.costActualK(),
            unit: 'k',
            prefix: '$',
            isLowerBetter: true,
        },
        {
            label: 'Impact',
            inputId: 'impact',
            field: null,
            icon: iconTrendingUp,
            baseline: view.impactBaselineMean(),
            actual: view.impactActualMean(),
            unit: ' pts',
            prefix: '',
            isLowerBetter: false,
        },
    ];
    return html`
        <section>
            <h2 class="sr-only">Project Metrics</h2>
            <div class="score-grid">
                ${metrics.map(m =>
                    buildMetricCell(
                        m,
                        baselineCell(m),
                    ))}
            </div>
        </section>`;
}

function buildFlowCard(
    flow: FlowListItem,
): SafeHtml {
    return html`
        <button
            type="button"
            data-flow-id="${flow.id}"
            class="${
                'card card-hover'
                + ' flow-card-link'
            }">
            <div class="${
                'flex items-center gap-3'
            }">
                <div class="flow-icon-pill">
                    ${iconGitBranch(
                        ICON_SIZE.xl, 'text-primary',
                    )}
                </div>
                <div class="flex-fill">
                    <p class="${
                        'font-medium text-sm'
                    }">${flow.name}</p>
                </div>
                <div class="flex gap-3">
                    <span class="${
                        'badge badge-muted'
                        + ' text-xs'
                    }">${String(
                        flow.nodeCount,
                    )} nodes</span>
                    <span class="${
                        'badge badge-muted'
                        + ' text-xs'
                    }">${String(
                        flow.edgeCount,
                    )} edges</span>
                </div>
            </div>
        </button>`;
}

function buildFlowsSection(
    isApproved: boolean,
    flows: FlowListItem[],
): SafeHtml {
    const header = html`
        <div class="${
            'flex items-center'
            + ' justify-between mb-4'
        }">
            <h2 class="${
                'text-lg font-display'
                + ' font-semibold'
            }">Flows</h2>
            ${isApproved
                ? html`<button
                    id="new-flow-btn"
                    data-dialog-open="${
                        'new-flow'
                    }"
                    class="${
                        'btn btn-primary'
                        + ' btn-sm gap-2'
                    }">
                    ${iconPlus(ICON_SIZE.sm, '')}
                    Create flow
                </button>`
                : html`<span class="${
                    'status-badge'
                    + ' status-badge-info'
                }">
                    ${iconInfo(ICON_SIZE.sm, '')}
                    Approve to add flows
                </span>`}
        </div>`;

    if (flows.length === 0) {
        return html`
            <div class="card p-6">
                ${header}
                <div class="${
                    'text-center py-8'
                }">
                    ${iconGitBranch(
                        ICON_SIZE['6xl'], 'text-muted',
                    )}
                    <p class="${
                        'text-muted mt-4'
                    }">
                        ${isApproved
                            ? 'No flows yet'
                            : 'Flow creation'
                            + ' limited to'
                            + ' approved'
                            + ' projects only'}
                    </p>
                </div>
            </div>`;
    }

    return html`
        <div class="card p-6">
            ${header}
            <div class="${
                'flex flex-col gap-3'
            }">
                ${flows.map(
                    f => buildFlowCard(f),
                )}
            </div>
        </div>`;
}

function buildSidebar(
    flows: FlowListItem[],
    isApproved: boolean,
): SafeHtml {
    return html`
        <div class="stack-lg">
            ${buildFlowsSection(
                isApproved, flows,
            )}
        </div>`;
}

function buildNewFlowDialog(): SafeHtml {
    return html`<dialog class="${
    'dialog dialog-narrow'
}"
    id="new-flow-dialog"
    aria-labelledby="new-flow-title">
<div class="${
    'dialog-section'
    + ' dialog-section-divider-bottom'
}">
<h3 id="new-flow-title" class="${
    'text-lg font-display'
    + ' font-semibold'
}">New Flow</h3>
<p class="text-sm text-muted"
    >Name this flow</p>
</div>
<div class="${
    'dialog-section flex flex-col gap-4'
}">
<div>
<label class="label mb-1"
    for="new-flow-name"
    >Flow Name</label>
<input class="input"
    id="new-flow-name"
    placeholder="${
        'e.g., Customer Onboarding'
    }" />
</div>
</div>
<div class="${
    'dialog-actions-row'
    + ' dialog-section-divider-top'
}">
<button class="btn btn-outline"
    id="new-flow-cancel"
    data-dialog-cancel="new-flow"
    >Cancel</button>
<button class="btn btn-primary"
    id="new-flow-submit"
    data-project-action="${
        'new-flow-submit'
    }"
    >Create</button>
</div>
</dialog>`;
}

export class ProjectDetailPresenter {
    readonly #view: ProjectView;
    readonly #flows: FlowListItem[];

    constructor(
        view: ProjectView,
        flows: FlowListItem[],
    ) {
        this.#view = view;
        this.#flows = flows;
    }

    idForLink(): string {
        return this.#view.idForLink();
    }

    isApproved(): boolean {
        return this.#view.isApproved();
    }

    renderShell(
        container: HTMLElement,
    ): void {
        buildShell(container);
        this.renderUpdate(container);
    }

    renderUpdate(
        container: HTMLElement,
    ): void {
        mutateSlot(
            container,
            '.project-title-slot',
            buildReadonlyTitleSection(
                this.#view,
            ),
        );
        mutateSlot(
            container,
            '.project-actions-slot',
            buildReadonlyActionButtons(),
        );
        mutateSlot(
            container,
            '.project-summary-slot',
            buildReadonlyProjectSummary(
                this.#view,
            ),
        );
        mutateSlot(
            container,
            '.project-metrics-slot',
            buildMetrics(
                this.#view,
                this.#view.costBaselineK(),
                buildReadonlyBaselineCell,
            ),
        );
        mutateSlot(
            container,
            '.project-sidebar-slot',
            buildSidebar(
                this.#flows,
                this.isApproved(),
            ),
        );
    }
}

export class ProjectDetailEditPresenter {
    readonly #view: ProjectView;
    readonly #flows: FlowListItem[];
    readonly #draft: ProjectDraftFields;

    constructor(
        view: ProjectView,
        flows: FlowListItem[],
        draft: ProjectDraftFields,
    ) {
        this.#view = view;
        this.#flows = flows;
        this.#draft = draft;
    }

    idForLink(): string {
        return this.#view.idForLink();
    }

    isApproved(): boolean {
        return this.#view.isApproved();
    }

    draft(): ProjectDraftFields {
        return this.#draft;
    }

    renderShell(
        container: HTMLElement,
    ): void {
        buildShell(container);
        this.renderUpdate(container);
    }

    renderUpdate(
        container: HTMLElement,
    ): void {
        mutateSlot(
            container,
            '.project-title-slot',
            buildEditableTitleSection(this.#draft),
        );
        mutateSlot(
            container,
            '.project-actions-slot',
            buildEditableActionButtons(),
        );
        mutateSlot(
            container,
            '.project-summary-slot',
            buildEditableProjectSummary(
                this.#view, this.#draft,
            ),
        );
        mutateSlot(
            container,
            '.project-metrics-slot',
            buildMetrics(
                this.#view,
                Number(this.#draft.costBaseline),
                buildEditableBaselineCell,
            ),
        );
        mutateSlot(
            container,
            '.project-sidebar-slot',
            buildSidebar(
                this.#flows,
                this.isApproved(),
            ),
        );
    }
}
