import {
    $, $$, $button, $input,
    $inputRequired, $required,
    createElement, isFormField,
} from '../app/dom.ts';
import { showToast } from '../app/toast.ts';
import { repaintPanel } from '../app/card-picker.ts';
import { bindPageListeners } from
    '../app/page-lifecycle.ts';
import {
    extractErrorMessage,
    reportFault,
} from '../app/error-helpers.ts';
import {
    makeFieldKeyValidator,
} from '../app/field-key-validator.ts';
import {
    buildSkeleton, loadInto,
} from '../app/loading-states.ts';
import { setHtml } from '../app/safe-html.ts';
import { log } from '../app/logger.ts';
import { navigateTo } from '../app/navigation.ts';
import { trimStrings } from '../app/format.ts';
import {
    openDialog,
    closeDialog,
    handleDialogClick,
    initTabs,
    isDialogOpen,
} from '../app/dialog.ts';
import {
    getProjectEntity,
    projectOf,
    putProjectFields,
    postProjectStateChange,
    getFlowsByProject,
    postFlowCreation,
    type RequestContext,
    getProjectScoring,
    postProjectBaselineScoring,
    postProjectActualMeasurement,
    getActiveObjectives,
    getObjectives,
    getCurrentObjectiveDefinitions,
    getObjectiveRevisionsByObjective,
    getObjectiveLifecycleEvents,
    postProjectApproval,
    postProjectArchival,
    validateProjectForApproval,
    validateProjectForArchival,
} from '../../client/index.ts';
import { sessionContext } from '../app/client.ts';
import { generateIdentifier } from '../../shared/identifier.ts';
import { ProjectView } from '../app/project-view.ts';
import type { FlowListItem } from '../../client/index.ts';
import type { ProjectEntity } from '../../shared/types.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';
import {
    getMemberMap,
    memberName,
} from '../../client/members-union.ts';
import { latestPerPair } from '../app/scoring-format.ts';
import {
    ProjectDetailPresenter,
    ProjectDetailEditPresenter,
    projectDraftFromView,
    projectPatchFromDraft,
    type ProjectFieldKey,
    type ProjectDraftFields,
    ProjectActionBarPresenter,
    ProjectObjectivesPresenter,
    ProjectScoreHistoryPresenter,
} from '../app/presenters/index.ts';

// The Projects page's right side: one project at a time,
// read and painted in place beside the list. Each open takes
// a new host element, so a read that lands after another
// project was opened paints into a detached node and changes
// nothing.

type PageState =
    | {
        kind: 'reading';
        view: ProjectView;
        message: HttpMessage<ProjectEntity>;
        flows: FlowListItem[];
    }
    | {
        kind: 'editing';
        view: ProjectView;
        message: HttpMessage<ProjectEntity>;
        flows: FlowListItem[];
        draft: ProjectDraftFields;
    };

let state: PageState | null = null;
let projectId: string | null = null;
let panelEl: HTMLElement | null = null;
let host: HTMLElement | null = null;
// A change landed while the edit form was open: the form
// stays, and closing it reads the project again.
let stale = false;

const FIELDS: ReadonlySet<ProjectFieldKey> =
    new Set([
        'title', 'description', 'state',
        'startDate', 'targetEndDate',
        'costBaseline',
    ]);

const SUBMIT_ON_ENTER_IDS:
    ReadonlySet<string> =
    new Set([
        'project-edit-title',
        'project-edit-cost-baseline',
        'new-flow-name',
    ]);

const isFieldKey = makeFieldKeyValidator(FIELDS);

// DATA-CORRUPTION TRAP: ProjectView's own accessors
// (progressPercent, costActualK) are display-transformed and
// have no position accessor at all — composing a wire body
// from the view would corrupt progress/actual_cost and fail
// to compile on position. So the loader retains the project's
// message beside the view: every write latches it and sends
// its body.
interface ProjectDetailData {
    view: ProjectView;
    message: HttpMessage<ProjectEntity>;
    flows: FlowListItem[];
    active: Awaited<
        ReturnType<typeof getActiveObjectives>
    >;
    scoring: Awaited<
        ReturnType<typeof getProjectScoring>
    >;
}

async function loadProjectDetailData(
    projectId: string,
    ctx: RequestContext,
): Promise<ProjectDetailData> {
    // One wave: the project + objectives + scoring + flows
    // + active.
    const [
        message,
        objectives,
        scoring,
        flows,
        active,
    ] = await Promise.all([
        getProjectEntity(ctx, projectId),
        getObjectives(ctx),
        getProjectScoring(ctx, projectId),
        getFlowsByProject(ctx, projectId),
        getActiveObjectives(ctx),
    ]);
    const view = new ProjectView(
        projectOf(message),
        objectives,
        scoring.baseline,
        scoring.actual,
    );
    return {
        view, message, flows, active, scoring,
    };
}

export function reduceProjectSave(
    data: Pick<
        ProjectDetailData,
        'view' | 'message' | 'flows'
    >,
): Extract<PageState, { kind: 'reading' }> {
    return {
        kind: 'reading',
        view: data.view,
        message: data.message,
        flows: data.flows,
    };
}

// The page goes on holding this project, so its next write
// latches the head the last write made.
function holdProject(
    message: HttpMessage<ProjectEntity>,
): void {
    if (state) state = { ...state, message };
}

// The events are bound once, to the panel and the dialogs
// no repaint replaces.
export function initProjectPanel(
    panel: HTMLElement, signal: AbortSignal,
): void {
    panelEl = panel;
    host = null;
    projectId = null;
    state = null;
    stale = false;
    bindPageListeners(panel, {
        click: e => onClick(e),
        input: e => onInput(e),
        change: e => onInput(e),
        keydown: e => onContainerKeydown(e),
    }, signal);
    document.addEventListener(
        'keydown',
        e => onDocumentKeydown(e),
        { signal },
    );
    $required('#approve-dialog', document).addEventListener(
        'click',
        e => onConfirmClick(
            e, 'approve', postProjectApproval,
        ),
        { signal },
    );
    $required('#archive-dialog', document).addEventListener(
        'click',
        e => onConfirmClick(
            e, 'archive', postProjectArchival,
        ),
        { signal },
    );
    $required('#history-dialog', document).addEventListener(
        'click',
        (e) => {
            const target = e.target;
            if (target instanceof Element) {
                handleDialogClick(target, e);
            }
        },
        { signal },
    );
}

export function openProjectId(): string | null {
    return projectId;
}

// Whether the edit form is open, whose typed values opening
// another project would drop.
export function projectIsEditing(): boolean {
    return state?.kind === 'editing';
}

// Whether anything typed or dragged here is unsaved.
export function projectHoldsInput(): boolean {
    return projectIsEditing()
        || (host !== null && slidersMoved(host));
}

export async function openProject(id: string): Promise<void> {
    const panel = panelEl;
    if (panel === null) {
        throw new Error(
            'projects: a project opened before the panel',
        );
    }
    projectId = id;
    state = null;
    stale = false;
    const next = createElement('div');
    // The id names this load's phases in the page's
    // measurements.
    next.id = 'project-panel-content';
    host = next;
    repaintPanel(panel, () => panel.replaceChildren(next));
    // A project opens at its top, wherever the panel's own
    // scroll left the last one.
    panel.scrollTop = 0;
    const ctx = sessionContext();
    // The objectives' definitions load before the first
    // paint, so the buttons they decide arrive with the
    // card and nothing below them jumps.
    await loadInto({
        container: next,
        skeleton: buildSkeleton('detail', 4),
        fetch: async () => {
            const data = await loadProjectDetailData(id, ctx);
            return {
                data,
                defs: await readObjectiveDefinitions(data),
            };
        },
        retry: () => void openProject(id),
        onData: ({ data, defs }) => {
            if (host !== next) return;
            state = {
                kind: 'reading',
                view: data.view,
                message: data.message,
                flows: data.flows,
            };
            buildPresenter().renderShell(next);
            initTabs('[data-tab]', '.tab-panel', 'active');
            paintActionBar(next, data, defs);
        },
    });
}

// A write changed the open project: read it again and
// repaint. An open edit form keeps its fields and the head
// they were read from; the actions and objectives repaint.
export async function reloadProject(): Promise<void> {
    const id = projectId;
    const at = host;
    if (id === null || at === null || state === null) return;
    const data = await loadProjectDetailData(
        id, sessionContext(),
    );
    if (host !== at || state === null) return;
    if (state.kind === 'editing') {
        stale = true;
    } else {
        state = {
            kind: 'reading',
            view: data.view,
            message: data.message,
            flows: data.flows,
        };
        rerender();
    }
    await paintActionBarAndObjectives(at, data);
}

function buildPresenter():
    | ProjectDetailPresenter
    | ProjectDetailEditPresenter
{
    if (state === null) {
        throw new Error(
            'state not initialized',
        );
    }
    return state.kind === 'reading'
        ? new ProjectDetailPresenter(
            state.view, state.flows,
        )
        : new ProjectDetailEditPresenter(
            state.view, state.flows, state.draft,
        );
}

function rerender(): void {
    const at = host;
    if (!at || !panelEl) return;
    repaintPanel(panelEl, () => {
        buildPresenter().renderUpdate(at);
    });
    reconcileActionBarVisibility();
}

function reconcileActionBarVisibility(): void {
    if (!host) return;
    const editing = state?.kind === 'editing';
    for (const sel of [
        '#project-review-actions',
        '#project-lifecycle-actions',
    ]) {
        const el = $(sel, host);
        if (el) el.classList.toggle('hidden', editing);
    }
}

// Back to reading, from Cancel or Escape.
function closeEditForm(): void {
    if (!state || state.kind !== 'editing') return;
    state = {
        kind: 'reading',
        view: state.view,
        message: state.message,
        flows: state.flows,
    };
    rerender();
    if (stale) {
        stale = false;
        void reloadProject();
    }
}

async function onConfirmClick(
    e: Event,
    dialog: 'approve' | 'archive',
    write: typeof postProjectApproval,
): Promise<void> {
    const target = e.target as Element;
    if (handleDialogClick(target, e as MouseEvent)) return;
    const action = target
        .closest('[data-action]')
        ?.getAttribute('data-action');
    if (action !== 'confirm-' + dialog) return;
    if (!state) return;
    const ctx = sessionContext();
    try {
        holdProject(await write(ctx, state.message));
        closeDialog(dialog);
    } catch (err) {
        const message = extractErrorMessage(err);
        showToast(message, 'error');
        closeDialog(dialog);
        throw err;
    }
}

function onClick(
    e: MouseEvent,
): void {
    const target = e.target as Element | null;
    if (!target) return;

    if (handleDialogClick(target, e)) {
        return;
    }
    if (handleFlowCardClick(e, target)) {
        return;
    }
    if (handleScoringActions(target)) {
        return;
    }
    handleProjectActions(target);
}

// The action bar's buttons and the objectives' Save.
function handleScoringActions(target: Element): boolean {
    if (!state) return false;
    const action = target
        .closest('[data-action]')
        ?.getAttribute('data-action');
    const id = state.view.idForLink();
    switch (action) {
        case 'approve':
            openApproveConfirmation();
            return true;
        case 'archive':
            openArchiveConfirmation();
            return true;
        case 'view-history':
            void openHistoryModal(sessionContext(), id);
            return true;
        case 'save-objectives':
            void handleSaveObjectives(id);
            return true;
        default:
            return false;
    }
}

function handleFlowCardClick(
    e: MouseEvent,
    target: Element,
): boolean {
    if (!state) return false;
    const card = target.closest(
        '[data-flow-id]',
    );
    if (!card) return false;
    e.preventDefault();
    const flowId = card.getAttribute(
        'data-flow-id',
    );
    if (!flowId) return true;
    navigateTo('flow-detail', {
        flowId,
        projectId: state.view.idForLink(),
    });
    return true;
}

// Press the Overview tab unless it already shows: a press
// takes focus, which the panel otherwise keeps.
function showOverview(at: HTMLElement): void {
    const tab = $required('[data-tab="project-overview"]', at);
    if (tab.getAttribute('aria-selected') !== 'true') tab.click();
}

function handleProjectActions(
    target: Element,
): void {
    if (!state) return;
    const actionEl = target.closest(
        '[data-project-action]',
    );
    const action = actionEl?.getAttribute(
        'data-project-action',
    );
    if (!action) return;
    switch (action) {
        case 'edit':
            if (state.kind !== 'reading') {
                return;
            }
            state = {
                kind: 'editing',
                view: state.view,
                message: state.message,
                flows: state.flows,
                draft: projectDraftFromView(
                    state.view,
                ),
            };
            rerender();
            // The form is on Overview, whichever tab Edit
            // was pressed from.
            showOverview(host!);
            return;
        case 'cancel':
            closeEditForm();
            return;
        case 'save':
            void handleSave();
            return;
        case 'new-flow-submit':
            void handleNewFlowSubmit(
                state.view.idForLink(),
            );
            return;
    }
}

function onInput(
    e: Event,
): void {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (target.matches('input[type="range"]')) {
        onSliderInput(target as HTMLInputElement);
        return;
    }
    if (!state || state.kind !== 'editing') {
        return;
    }
    if (!isFormField(target)) return;
    const field = target.getAttribute(
        'data-project-field',
    );
    if (!isFieldKey(field)) return;
    state = {
        ...state,
        draft: {
            ...state.draft,
            [field]: target.value,
        },
    };
}

// A dragged objective slider reads out its signed value, and
// Save enables while any slider sits off the value it was
// painted with.
function onSliderInput(slider: HTMLInputElement): void {
    const row = slider.closest('.project-objective-row');
    if (!row || !host) return;
    const sliderContainer = slider.closest(
        '.project-objective-slider',
    );
    const valueEl = sliderContainer
        ? $('.slider-value', sliderContainer)
        : null;
    if (valueEl) {
        const v = Number(slider.value);
        const sign = v > 0 ? '+' : '';
        valueEl.textContent = sign + String(v);
    }
    const saveBtn = $button(
        '[data-action="save-objectives"]', host,
    );
    if (saveBtn) {
        saveBtn.disabled = !slidersMoved(host);
    }
}

function slidersMoved(container: HTMLElement): boolean {
    return $$('input[type="range"]', container).some(s => {
        const input = s as HTMLInputElement;
        return !input.disabled
            && Number(input.value)
                !== Number(input.dataset['initialValue']);
    });
}

function onContainerKeydown(
    e: KeyboardEvent,
): void {
    if (e.key !== 'Enter') return;
    const target = e.target as HTMLElement;
    if (
        !SUBMIT_ON_ENTER_IDS.has(target.id)
    ) return;
    e.preventDefault();
    e.stopPropagation();
    if (target.id === 'new-flow-name') {
        if (!state) return;
        void handleNewFlowSubmit(
            state.view.idForLink(),
        );
        return;
    }
    void handleSave();
}

function onDocumentKeydown(
    e: KeyboardEvent,
): void {
    if (e.key !== 'Escape' || isDialogOpen()) return;
    if (!state || state.kind !== 'editing') {
        return;
    }
    e.preventDefault();
    closeEditForm();
}

async function handleSave(): Promise<void> {
    if (!state || state.kind !== 'editing') {
        return;
    }
    const at = host;
    const projectId = state.view.idForLink();
    const held = state.message;
    const ctx = sessionContext();
    // Inside the first try: a draft with an empty/invalid
    // cost throws here and surfaces as the toast. The put
    // and the lifecycle hop are separate tries — put
    // success + post failure must not share one catch.
    let fields;
    let nextState;
    let stateChanged;
    let saved: HttpMessage<ProjectEntity>;
    try {
        const patch = projectPatchFromDraft(
            state.view,
            state.draft,
        );
        fields = trimStrings(patch.fields);
        nextState = patch.state;
        stateChanged =
            patch.state !== state.view.stateValue();
        saved = await putProjectFields(ctx, held, fields);
    } catch (err) {
        reportFault(
            ctx, 'Failed to save project', err,
        );
        return;
    }
    holdProject(saved);
    // Fields are now patched. If the lifecycle hop
    // fails, the entity carries new fields with a
    // stale state — name the half-state explicitly.
    if (stateChanged) {
        // The state change latches the fields save's answer:
        // the head read before the save is already replaced.
        try {
            holdProject(await postProjectStateChange(
                ctx, saved, nextState,
            ));
        } catch (err) {
            reportFault(
                ctx,
                'Project fields saved, but state'
                + ' change failed',
                err,
            );
            return;
        }
    }
    showToast('Project saved', 'success');
    let data;
    try {
        data = await loadProjectDetailData(
            projectId, ctx,
        );
    } catch (err) {
        reportFault(
            ctx, 'Failed to reload project', err,
        );
        return;
    }
    if (host !== at || at === null) return;
    stale = false;
    state = reduceProjectSave(data);
    rerender();
    await paintActionBarAndObjectives(at, data);
}

async function handleNewFlowSubmit(
    projectId: string,
): Promise<void> {
    const name = $inputRequired(
        '#new-flow-name', document,
    ).value.trim();
    if (name.length === 0) {
        showToast(
            'Flow name is required', 'error',
        );
        return;
    }
    const flowId = generateIdentifier();
    const linkId = generateIdentifier();
    try {
        await postFlowCreation(
            sessionContext(),
            {
                flowId,
                linkId,
                projectId,
                name,
            },
        );
    } catch (err) {
        log.error(
            'postFlowCreation failed',
            'projects', err,
        );
        showToast(
            'Failed to create flow', 'error',
        );
        return;
    }
    closeDialog('new-flow');
    navigateTo('flow-detail', {
        flowId, projectId,
    });
}

// Paint the action bar + objectives section from already-
// held rows. Only getCurrentObjectiveDefinitions is a
// dependent follow-up fetch (needs active objective ids).
async function paintActionBarAndObjectives(
    at: HTMLElement,
    data: ActionBarData,
): Promise<void> {
    const defs = await readObjectiveDefinitions(data);
    if (host !== at) return;
    paintActionBar(at, data, defs);
}

type ActionBarData = Pick<
    ProjectDetailData,
    'view' | 'active' | 'scoring'
>;

type ObjectiveDefinitions = Awaited<
    ReturnType<typeof getCurrentObjectiveDefinitions>
>;

function readObjectiveDefinitions(
    data: ActionBarData,
): Promise<ObjectiveDefinitions> {
    return getCurrentObjectiveDefinitions(
        sessionContext(),
        data.active.map(m => m.body().toValue().id),
    );
}

function paintActionBar(
    at: HTMLElement,
    data: ActionBarData,
    defs: ObjectiveDefinitions,
): void {
    const pid = projectId;
    if (!pid || !panelEl) return;
    const { active, scoring, view } = data;
    const latestBaselines = latestPerPair(
        scoring.baseline,
    );
    const latestActuals = latestPerPair(
        scoring.actual,
    );

    const approvalCheck = validateProjectForApproval(
        active, latestBaselines,
    );
    const archivalCheck =
        validateProjectForArchival(
            latestBaselines, latestActuals,
        );

    const objectiveNames = new Map(
        Array.from(defs.entries())
            .map(([id, def]) => [id, def.name]),
    );
    const stateValue = view.stateValue();
    const actionBar = new ProjectActionBarPresenter(
        pid, stateValue,
        approvalCheck, archivalCheck,
        objectiveNames,
    );
    const objSection = new ProjectObjectivesPresenter(
        active, defs, latestBaselines, latestActuals,
        stateValue,
    );
    repaintPanel(panelEl, () => {
        const reviewEl =
            $('#project-review-actions', at);
        if (reviewEl) {
            setHtml(
                reviewEl,
                actionBar.buildReviewActions(),
            );
        }
        const lifecycleEl =
            $('#project-lifecycle-actions', at);
        if (lifecycleEl) {
            setHtml(
                lifecycleEl,
                actionBar.buildLifecycleActions(),
            );
        }
        const objEl =
            $('#project-objectives-section', at);
        if (objEl) {
            setHtml(objEl, objSection.buildSection());
        }
    });
}

async function handleSaveObjectives(
    projectId: string,
): Promise<void> {
    const section = host && $(
        '#project-objectives-section', host,
    );
    if (!section) return;
    const rows = $$(
        '.project-objective-row', section,
    );
    const baselineMoves: {
        objectiveId: string;
        score: number;
    }[] = [];
    const actualMoves: {
        objectiveId: string;
        score: number;
    }[] = [];
    rows.forEach(row => {
        const objectiveId = row.getAttribute(
            'data-objective-id',
        );
        if (!objectiveId) return;
        const baseSlider = $input(
            'input.baseline-slider', row,
        );
        const actSlider = $input(
            'input.actual-slider', row,
        );
        if (baseSlider && !baseSlider.disabled) {
            const initial = Number(
                baseSlider.dataset['initialValue'],
            );
            const value = Number(baseSlider.value);
            if (value !== initial) {
                baselineMoves.push({
                    objectiveId, score: value,
                });
            }
        }
        if (actSlider && !actSlider.disabled) {
            const initial = Number(
                actSlider.dataset['initialValue'],
            );
            const value = Number(actSlider.value);
            if (value !== initial) {
                actualMoves.push({
                    objectiveId, score: value,
                });
            }
        }
    });
    const ctx = sessionContext();
    // Disjoint payloads; Promise.all keeps baselineAt <
    // actualAt via the same-ms sequence counter when both
    // fire in the same tick.
    await Promise.all([
        baselineMoves.length > 0
            ? postProjectBaselineScoring(
                ctx, projectId, baselineMoves,
            )
            : Promise.resolve(),
        actualMoves.length > 0
            ? postProjectActualMeasurement(
                ctx, projectId, actualMoves,
            )
            : Promise.resolve(),
    ]);
}

function openApproveConfirmation(): void {
    const msgEl =
        $('#approve-message', document);
    if (msgEl) {
        msgEl.textContent =
            'Approve this project? This action '
            + 'records the baseline scores as '
            + 'final and marks the project as '
            + 'approved.';
    }
    openDialog('approve');
}

function openArchiveConfirmation(): void {
    const msgEl =
        $('#archive-message', document);
    if (msgEl) {
        msgEl.textContent =
            'Archive this project? '
            + 'Every baseline-scored objective '
            + 'must have at least one actual '
            + 'measurement.';
    }
    openDialog('archive');
}

async function openHistoryModal(
    ctx: RequestContext,
    openId: string,
): Promise<void> {
    // Wave 1: scoring + lifecycle + member map.
    const [scoring, allLifecycle, memberMap] =
        await Promise.all([
            getProjectScoring(ctx, openId),
            getObjectiveLifecycleEvents(ctx),
            getMemberMap(ctx),
        ]);
    const baselineObjIds = new Set(
        scoring.baseline.map(b => b.objectiveId),
    );
    for (const a of scoring.actual) {
        baselineObjIds.add(a.objectiveId);
    }
    const lifecycle = allLifecycle.filter(
        d => baselineObjIds.has(d.objectiveId),
    );
    // Wave 2: revisions need the scoring-derived ids.
    const revsByObj =
        await getObjectiveRevisionsByObjective(
            ctx, Array.from(baselineObjIds),
        );
    const revisions = Array.from(
        baselineObjIds,
    ).flatMap(id => revsByObj.get(id) ?? []);
    const resolver = (
        objId: string, atTime: string,
    ) => {
        const arr =
            revsByObj.get(objId) ?? [];
        const eligible = arr.filter(
            r => r.at <= atTime,
        );
        if (eligible.length === 0) {
            return undefined;
        }
        eligible.sort((a, b) =>
            b.at.localeCompare(
                a.at,
            ),
        );
        return {
            name: eligible[0]!.name,
            description: eligible[0]!.description,
        };
    };
    const presenter =
        new ProjectScoreHistoryPresenter(
            scoring.baseline, scoring.actual,
            revisions, lifecycle, resolver,
            memberId => memberName(memberMap, memberId),
        );
    // Another project may have been opened while it read.
    if (projectId !== openId) return;
    const bodyEl =
        $('#history-modal-body', document);
    if (bodyEl) {
        setHtml(bodyEl, presenter.buildBody());
    }
    openDialog('history');
}
