import {
    html, setHtml, SafeHtml,
} from '../safe-html.ts';
import {
    type IconSize,
    ICON_SIZE,
    iconClock,
    iconGripVertical,
    iconCheckCircle2,
    iconXCircle,
    iconLightbulb,
    iconClipboardCheck,
    iconArrowLeft,
} from '../icons.ts';
import {
    toggleStatusFilter,
} from './list-filter.ts';
import { buildPageUrl } from '../navigation.ts';
import { stateBadge } from './state-badge.ts';
import {
    buildStateFilterBadges,
    filteredSortedList,
    searchedItems,
} from './list-choreography.ts';
import {
    PROJECT_STATE_CONFIG,
} from './state-display.ts';
import {
    COST_DIVISOR,
    type Project,
    type ProjectState,
} from '../../../shared/types.ts';
import {
    elapsedDays, figureText, plannedDays, varianceTone,
} from '../project-view.ts';
import {
    formatSigned, toneForScore,
} from '../scoring-format.ts';
import { DISPLAY_ABSENT } from '../format.ts';

type ScoreRow = {
    projectId: string;
    baselineAvg: number | undefined;
    latestActualAvg: number | undefined;
    baselineCount: number;
    totalActiveObjectives: number;
};

const STATE_ICONS: Record<
    ProjectState,
    (
        size: IconSize,
        cssClass: string,
    ) => SafeHtml
> = {
    'submitted': iconClock,
    'under_review': iconClipboardCheck,
    'sent_back': iconArrowLeft,
    'approved': iconCheckCircle2,
    'declined': iconXCircle,
    'archived': iconLightbulb,
    'deleted': iconXCircle,
};

// "Cost $51k/$88k": actual over baseline, toned as the
// panel tones its variance.
function buildFigure(
    label: string,
    baseline: number | null,
    actual: number | null,
    isLowerBetter: boolean,
    prefix: string,
    unit: string,
): SafeHtml {
    const shown = (value: number | null): string =>
        figureText(value, prefix, unit);
    return html`<span>${label} <strong data-tone="${
        varianceTone(baseline, actual, isLowerBetter)
    }">${shown(actual)}</strong>/${shown(baseline)}</span>`;
}

export class ProjectPresenter {
    readonly #project: Project;

    constructor(project: Project) {
        this.#project = project;
    }

    idForLink(): string {
        return this.#project.idForLink();
    }

    searchFields(): readonly string[] {
        return [
            this.#project.titleText(),
            this.#project.descriptionText(),
        ];
    }

    positionSortKey(): number {
        return this.#project
            .positionSortKey();
    }

    stateGroup(): ProjectState {
        return this.#project
            .stateValue();
    }

    buildStateBadge(
        isActive: boolean | null,
    ): SafeHtml {
        const s = this.#project.stateValue();
        return stateBadge(
            s, PROJECT_STATE_CONFIG[s]!,
            STATE_ICONS[s]!, isActive,
        );
    }

    buildCard(
        showGrip: boolean,
        score?: ScoreRow,
    ): SafeHtml {
        const stateIcon = STATE_ICONS[
            this.#project.stateValue()
        ]!;
        const cfg = PROJECT_STATE_CONFIG[
            this.#project.stateValue()
        ];
        return html`
    <div class="list-detail-row"
        data-project-card="${
            this.#project.idForLink()
        }"
        data-position="${
            this.#project.positionSortKey()
        }">
        <div class="${
            'flex items-start gap-3'
        }">
            ${showGrip ? html`<button
                type="button"
                class="${
                    'hidden-mobile text-muted'
                    + ' drag-handle'
                }"
                aria-label="${
                    'Reorder ' + this
                        .#project.titleText()
                }">${
                iconGripVertical(ICON_SIZE.base, '')
            }</button>` : html``}
            <div class="flex-fill min-w-0">
                <div class="${
                    'flex items-start gap-3'
                }">
                    <h3 class="${
                        'list-detail-row-title'
                        + ' flex-fill min-w-0'
                    }"><a href="${
                        buildPageUrl(
                            'projects',
                            {
                                id: this
                                    .#project
                                    .idForLink(),
                            },
                        )
                    }">${
                        this.#project
                            .titleText()
                    }</a></h3>
                    ${this.#buildScoreCell(score)}
                </div>
                <div class="list-detail-row-badges">
                    <span class="${
                        'badge '
                        + cfg.className
                        + ' text-xs'
                        + ' badge-fixed-w'
                    }">${
                        stateIcon(
                            14, '',
                        )
                    } ${cfg.label}</span>
                </div>
                <p class="list-detail-row-meta">${
                    score
                        ? html`${
                            score.baselineCount
                        }/${
                            score.totalActiveObjectives
                        } objectives scored · `
                        : html``
                }${
                    this.#project.timelineProgress()
                }% of timeline</p>
                ${this.#buildFigures(score)}
            </div>
        </div>
    </div>`;
    }

    // Time, cost and impact against their baselines, on
    // one line: the panel's figures at a glance.
    #buildFigures(score: ScoreRow | undefined): SafeHtml {
        const project = this.#project;
        const figures = [
            buildFigure('Time', plannedDays(project),
                elapsedDays(project), true, '', 'd'),
            buildFigure('Cost',
                project.estimatedCostAmount() / COST_DIVISOR,
                project.actualCostAmount() / COST_DIVISOR,
                true, '$', 'k'),
            buildFigure('Impact', score?.baselineAvg ?? null,
                score?.latestActualAvg ?? null,
                false, '', ''),
        ];
        return html`<p class="project-row-figures">${
            figures
        }</p>`;
    }

    #buildScoreCell(
        score: ScoreRow | undefined,
    ): SafeHtml {
        const projected = score?.baselineAvg;
        const hasScore = projected !== undefined;
        const tone = hasScore
            ? toneForScore(projected)
            : 'muted';
        const display = hasScore
            ? formatSigned(projected)
            : DISPLAY_ABSENT;
        return html`
    <div class="list-detail-row-aside projected-impact-cell"
        data-score-present="${hasScore}"
        data-score-value="${
            hasScore ? projected : ''
        }">
        <strong data-tone="${tone}">${
            display
        }</strong>
    </div>`;
    }

}

export type ProjectListFilter =
    | { kind: 'all' }
    | { kind: 'filtered'; status: ProjectState };

export type ProjectListSort =
    | { kind: 'position' }
    | { kind: 'projected-impact-desc' };

export type ProjectListState = {
    projects: Project[];
    filter: ProjectListFilter;
    sort: ProjectListSort;
    search: string;
};

export function buildInitialProjectListState(
    projects: Project[],
): ProjectListState {
    return {
        projects,
        filter: { kind: 'all' },
        sort: { kind: 'position' },
        search: '',
    };
}

export function applyProjectListUpdate(
    state: ProjectListState,
    projects: Project[],
): ProjectListState {
    return { ...state, projects };
}

export function applyProjectFilterToggle(
    listState: ProjectListState,
    projectState: ProjectState,
): ProjectListState {
    const next: ProjectListFilter =
        toggleStatusFilter(
            listState.filter, projectState,
        );
    return { ...listState, filter: next };
}

export function applyProjectSortToggle(
    state: ProjectListState,
): ProjectListState {
    const next: ProjectListSort =
        state.sort.kind === 'position'
            ? { kind: 'projected-impact-desc' }
            : { kind: 'position' };
    return { ...state, sort: next };
}

export function applyProjectSearch(
    state: ProjectListState,
    search: string,
): ProjectListState {
    return { ...state, search };
}

export class ProjectListPresenter {
    #projects: ProjectPresenter[];
    #filter: ProjectListFilter;
    #sort: ProjectListSort;
    #search: string;
    readonly #scoreMap: ReadonlyMap<
        string, ScoreRow
    >;

    constructor(
        state: ProjectListState,
        scoreMap: ReadonlyMap<
            string, ScoreRow
        >,
    ) {
        this.#projects = state.projects.map(
            p => new ProjectPresenter(p),
        );
        this.#filter = state.filter;
        this.#sort = state.sort;
        this.#search = state.search;
        this.#scoreMap = scoreMap;
    }

    activeFilter():
        ProjectState | null {
        return this.#filter.kind
            === 'filtered'
            ? this.#filter.status
            : null;
    }

    activeSort(): ProjectListSort {
        return this.#sort;
    }

    renderBadges(
        container: HTMLElement,
    ): void {
        setHtml(
            container, this.#buildBadges(),
        );
    }

    renderSortControls(
        container: HTMLElement,
    ): void {
        setHtml(
            container, this.#buildSortToggle(),
        );
    }

    renderList(
        container: HTMLElement,
    ): void {
        setHtml(container, this.#buildList());
    }

    #buildBadges(): SafeHtml {
        return buildStateFilterBadges(
            this.#projects,
            p => p.stateGroup(),
            ['archived', 'under_review', 'sent_back', 'approved'],
            this.activeFilter(),
            (item, isActive) =>
                item.buildStateBadge(isActive),
        );
    }

    #buildList(): SafeHtml {
        const hasGrip = this.#filter.kind === 'all'
            && this.#sort.kind === 'position'
            && this.#search.trim() === '';
        return filteredSortedList(
            searchedItems(
                this.#projects, this.#search,
                p => p.searchFields(),
            ),
            this.#filter,
            (p, status) => p.stateGroup() === status,
            items => this.#sortProjects([...items]),
            p => p.buildCard(
                hasGrip,
                this.#scoreMap.get(p.idForLink()),
            ),
        );
    }

    #sortProjects(
        items: ProjectPresenter[],
    ): ProjectPresenter[] {
        if (this.#sort.kind === 'position') {
            return [...items].sort(
                (a, b) =>
                    a.positionSortKey()
                    - b.positionSortKey(),
            );
        }
        const scoreOf = (
            p: ProjectPresenter,
        ): number | undefined =>
            this.#scoreMap.get(
                p.idForLink(),
            )?.baselineAvg;
        return [...items].sort((a, b) => {
            const av = scoreOf(a);
            const bv = scoreOf(b);
            if (av === undefined && bv === undefined) {
                return a.positionSortKey()
                    - b.positionSortKey();
            }
            if (av === undefined) return 1;
            if (bv === undefined) return -1;
            if (av !== bv) return bv - av;
            return a.positionSortKey()
                - b.positionSortKey();
        });
    }

    #buildSortToggle(): SafeHtml {
        if (this.#projects.length === 0) {
            return html``;
        }
        const active =
            this.#sort.kind
            === 'projected-impact-desc';
        return html`<button type="button"
            class="badge badge-default
                cursor-pointer text-xs
                badge-fixed-w"
            data-sort-toggle="projected-impact-desc"
            aria-pressed="${active}"
            data-active="${active}">${
                active
                    ? 'Most impactful first ↓'
                    : 'Sort by projected impact'
            }</button>`;
    }
}
