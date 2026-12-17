import {
    $, $required, getRequiredAttribute,
} from '../app/dom.ts';
import { createPageAbort } from '../app/page-lifecycle.ts';
import {
    buildSkeleton,
    loadInto,
} from '../app/loading-states.ts';
import {
    subscribeOnce,
    subscribeToAny,
} from '../../client/channels.ts';
import { handlePageLoadError } from '../app/page-loader.ts';
import { ICON_SIZE, iconFolderKanban } from '../app/icons.ts';
import { getHref, putAddress } from
    '../app/adapters/location.ts';
import { itemAddress } from '../app/item-address.ts';
import { CardPicker, repaintPanel } from
    '../app/card-picker.ts';
import {
    initProjectPanel,
    leaveProject,
    openProject,
    openProjectId,
    projectIsEditing,
    projectHoldsInput,
    reloadProject,
    ringProjectPanel,
} from './project-panel.ts';
import {
    getProjects,
    postProjectApproval,
    ProjectNotReadyError,
    postProjectArchival,
    projectOf,
    putProjectPosition,
    subscribeProjectChanges,
    subscribeProjectScoreChanges,
    subscribeObjectiveChanges,
} from '../../client/index.ts';
import { sessionContext } from '../app/client.ts';
import type { RequestContext } from '../../client/request-context.ts';
import {
    isProjectState,
    type Project,
} from '../../shared/types.ts';
import { getProjectsScoreColumn } from '../app/scoring-aggregate.ts';
import {
    ProjectListPresenter,
    buildInitialProjectListState,
    applyProjectListUpdate,
    applyProjectFilterToggle,
    applyProjectSearch,
    applyProjectSortToggle,
    type ProjectListState,
} from '../app/presenters/index.ts';
import { bindListSearch } from '../app/list-search.ts';
import {
    initDragReorder,
} from '../app/drag-reorder.ts';
import {
    ListSelection, type MassAction,
} from '../app/list-selection.ts';

const { signal } = createPageAbort();

type ScoreRow = Awaited<
    ReturnType<typeof getProjectsScoreColumn>
>[number];

let projectState: ProjectListState | null = null;
let scoreMap: Map<string, ScoreRow> = new Map();
let projectListEl: HTMLElement | null = null;
let projectBadgesEl: HTMLElement | null = null;
let projectSortControlsEl: HTMLElement | null = null;
let panelEl: HTMLElement | null = null;
let picker: CardPicker | null = null;

async function loadScoreMap(
    ctx: RequestContext,
): Promise<Map<string, ScoreRow>> {
    const scoreColumn =
        await getProjectsScoreColumn(ctx);
    return new Map(
        scoreColumn.map(
            s => [s.projectId, s],
        ),
    );
}

export async function init(
    params?: Record<string, string>,
): Promise<void> {
    const listEl = $required(
        '#projects-list', document,
    );
    const panel = $required('#project-panel', document);
    panelEl = panel;
    // The named project's read, so the page is ready once
    // both sides have painted.
    let opened: Promise<void> = Promise.resolve();

    const ctx = sessionContext();
    await loadInto({
        container: listEl,
        skeleton: buildSkeleton('card-list', 4),
        // Match the refresh idiom: projects + scores in
        // one wave. Return Project[] so the empty-state
        // arc still sees an empty list as empty.
        fetch: async () => {
            const [projects, scores] =
                await Promise.all([
                    getProjects(ctx),
                    loadScoreMap(ctx),
                ]);
            scoreMap = scores;
            return projects;
        },
        retry: () => init(params),
        emptyState: {
            icon: iconFolderKanban(ICON_SIZE['2xl'], ''),
            title: 'No Projects Yet',
            description:
                'Ideas, when promoted, become a project.',
            action: {
                label: 'Create idea',
                href: '../ideas/create.html',
            },
            onEmpty: () => {
                panel.classList.add('hidden');
                subscribeOnce(
                    subscribeProjectChanges,
                    () => init(params),
                    err => handlePageLoadError('projects', err),
                );
            },
        },
        onData: projects => {
            opened = onProjectsLoaded(
                projects, listEl, panel, params,
            );
        },
    });
    await opened;
}

// The address names the project to open; with none named, or
// one not listed, the first card opens.
function onProjectsLoaded(
    projects: Project[],
    listEl: HTMLElement,
    panel: HTMLElement,
    params: Record<string, string> | undefined,
): Promise<void> {
    // scoreMap already filled by the boot fetch wave.
    panel.classList.remove('hidden');
    initProjectPanel(panel, rereadPanel, signal);

    projectState =
        buildInitialProjectListState(projects);
    projectListEl = listEl;
    projectBadgesEl = $(
        '#status-badges', document,
    );
    projectSortControlsEl = $(
        '#sort-controls', document,
    );
    const cards: CardPicker = new CardPicker({
        list: listEl,
        panel,
        cardAttribute: 'data-project-card',
        openId: openProjectId,
        holdsInput: projectHoldsInput,
        pick: (id) => {
            cards.pickBeside(
                id, projectIsEditing,
                (picked) => void openProject(picked),
            );
        },
    }, signal);
    picker = cards;

    rerenderProjects();
    if (projectBadgesEl) {
        projectBadgesEl.addEventListener(
            'click', onBadgeClick,
            { signal },
        );
    }
    if (projectSortControlsEl) {
        projectSortControlsEl.addEventListener(
            'click', onSortClick,
            { signal },
        );
    }
    bindListSearch(
        '#project-search', '#project-search-icon',
        onSearch, signal,
    );

    // A project, a score, or an objective changed: the
    // list, its impact column, and the open project follow.
    subscribeToAny([
        subscribeProjectChanges,
        subscribeProjectScoreChanges,
        subscribeObjectiveChanges,
    ], () => void refresh());

    const selection = new ListSelection<Project>({
        list: listEl,
        cardAttribute: 'data-project-card',
        noun: { one: 'project', many: 'projects' },
        openId: openProjectId,
        itemsOf: listedProjects,
        nameOf: project => project.titleText(),
        actions: PROJECT_ACTIONS,
        save: saveProjectPosition,
        reread: () => void refresh(),
    }, signal);
    initDragReorder(
        listEl,
        '[data-project-card]',
        'data-project-card',
        (id, newPosition) =>
            void saveProjectPosition(id, newPosition),
        selection,
    );

    const named = params?.id;
    const id = named !== undefined && isListed(named)
        ? named
        : cards.firstId();
    if (id === null) return Promise.resolve();
    const opened = openProject(id);
    cards.markOpen();
    return opened;
}

// What the bar offers a group of projects: each action the
// panel offers one, under the panel's own rule. A project
// whose scores are not ready is refused by the write, as
// it is for one.
const PROJECT_ACTIONS: readonly MassAction<Project>[] = [
    {
        id: 'approve',
        label: 'Approve',
        done: 'Approved',
        can: project => project.stateValue() === 'submitted'
            || project.stateValue() === 'under_review'
            || project.stateValue() === 'sent_back',
        why: 'not in review',
        run: project => postProjectApproval(
            sessionContext(), project.message,
        ),
        warning: 'Approving records the baseline scores as'
            + ' final and marks each project as approved.',
        passOver: err => err instanceof ProjectNotReadyError
            ? 'an objective has no baseline score'
            : null,
        danger: false,
    },
    {
        id: 'archive',
        label: 'Archive',
        done: 'Archived',
        can: project => project.stateValue() === 'approved',
        why: 'not approved',
        run: project => postProjectArchival(
            sessionContext(), project.message,
        ),
        warning: 'Every baseline-scored objective must have'
            + ' at least one actual measurement.',
        passOver: err => err instanceof ProjectNotReadyError
            ? 'a scored objective has no actual measurement'
            : null,
        danger: true,
    },
];

function listedProjects(
    ids: readonly string[],
): readonly Project[] {
    if (!projectState) return [];
    const projects = projectState.projects;
    return ids.flatMap(id =>
        projects.filter(p => p.idForLink() === id));
}

// One card's new place in the list, from a drag, the
// handle's arrow keys, or the selection bar.
async function saveProjectPosition(
    id: string, position: number,
): Promise<void> {
    if (!projectState) return;
    const project = projectState.projects
        .find(p => p.idForLink() === id);
    if (!project) return;
    const saved = await putProjectPosition(
        sessionContext(), project.message, position,
    );
    // The next drag of this card latches the head this
    // save made, not the one it replaced.
    if (!projectState) return;
    projectState = applyProjectListUpdate(
        projectState,
        projectState.projects.map(p =>
            p.idForLink() === id ? projectOf(saved) : p),
    );
}

function isListed(id: string): boolean {
    return projectState!.projects.some(
        p => p.idForLink() === id,
    );
}

// A write here or in another tab: list again, then ring the
// panel, which reads now or when its form closes.
async function refresh(): Promise<void> {
    const ctx = sessionContext();
    const [projects, scores] = await Promise.all([
        getProjects(ctx),
        loadScoreMap(ctx),
    ]);
    projectState = applyProjectListUpdate(
        projectState!, projects,
    );
    scoreMap = scores;
    rerenderProjects();
    ringProjectPanel();
}

// The open project again. One that is gone gives way to the
// first card.
async function rereadPanel(): Promise<void> {
    const open = openProjectId();
    if (open !== null && isListed(open)) {
        await reloadProject();
        return;
    }
    leaveProject(openFirstProject);
}

function openFirstProject(): void {
    const first = picker!.firstId();
    if (first === null) {
        repaintPanel(panelEl!, () => panelEl!.replaceChildren());
        return;
    }
    putAddress(itemAddress(getHref(), first));
    void openProject(first);
    picker!.markOpen();
}

function rerenderProjects(): void {
    const presenter = new ProjectListPresenter(
        projectState!, scoreMap,
    );
    if (projectBadgesEl) {
        presenter.renderBadges(projectBadgesEl);
    }
    if (projectSortControlsEl) {
        presenter.renderSortControls(
            projectSortControlsEl,
        );
    }
    picker!.repaintCards(() => {
        presenter.renderList(projectListEl!);
    });
    picker!.markOpen();
}

// A search narrows the list only, as a filter does.
function onSearch(text: string): void {
    projectState = applyProjectSearch(projectState!, text);
    rerenderProjects();
}

function onSortClick(e: MouseEvent): void {
    if (
        !(e.target instanceof HTMLElement)
    ) return;
    const toggle = e.target.closest<HTMLElement>(
        '[data-sort-toggle]',
    );
    if (!toggle) return;
    projectState = applyProjectSortToggle(
        projectState!,
    );
    rerenderProjects();
}

function onBadgeClick(e: MouseEvent): void {
    if (
        !(e.target instanceof HTMLElement)
    ) return;
    const badge = e.target.closest<HTMLElement>(
        '[data-state]',
    );
    if (!badge) return;
    const s = getRequiredAttribute(badge, 'data-state');
    if (!isProjectState(s)) return;
    projectState = applyProjectFilterToggle(
        projectState!, s,
    );
    rerenderProjects();
}
