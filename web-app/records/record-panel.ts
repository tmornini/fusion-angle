import { $, createElement } from '../app/dom.ts';
import { setHtml, type SafeHtml } from '../app/safe-html.ts';
import { repaintInPlace, repaintPanel } from
    '../app/card-picker.ts';
import { RingReader } from '../app/ring-reader.ts';
import { showToast } from '../app/toast.ts';
import {
    readIsGone,
    reportFault,
} from '../app/error-helpers.ts';
import {
    buildSkeleton,
    loadInto,
    paintLoadFailure,
} from '../app/loading-states.ts';
import { navigateTo } from '../app/navigation.ts';
import {
    handleDialogClick,
    closeDialog,
    initTabs,
} from '../app/dialog.ts';
import {
    getRecordModel,
    getRecordAttributesByRecord,
    loadRecordFlowJoins,
    putRecord,
    postRecordChange,
    postRecordStateChange,
    subscribeRecordChanges,
    getRecordInstances,
    getRecordInstance,
    putRecordInstance,
    patchRecordInstance,
    deleteRecordInstance,
    activeOrganization,
} from '../../client/index.ts';
import { sessionContext } from '../app/client.ts';
import { generateIdentifier } from '../../shared/identifier.ts';
import { getFlowEntities } from '../../client/flows.ts';
import {
    RecordDetailPresenter,
    RecordDetailEditPresenter,
    recordDraftFromView,
    isRecordTab,
    allowedConstraintKinds,
    projectInstanceFields,
    instanceListItems,
    INSTANCE_CONFLICT_NOTICE,
    type RecordDetailDraft,
    type AttributeDraft,
    type RecordDetailView,
    type RecordTab,
    type InstancesSectionView,
    type InstanceFieldView,
} from '../app/presenters/index.ts';
import type {
    RecordEntity,
    RecordAttributeEntity,
    Constraint,
} from '../../shared/types.ts';
import type {
    RecordAttribute,
    RecordInstance,
    RequestContext,
} from '../../client/index.ts';
import {
    RequestError,
    HTTP_PRECONDITION_FAILED,
} from '../../shared/http-errors.ts';
import {
    projectClaimRolesForOrganization,
} from '../../api/authorization.ts';

// The Records page's right side: one record at a time,
// read and painted in place beside the list. Each open
// takes a new host element, so a read that lands after
// another record was opened paints into a detached node
// and changes nothing.

type PageState =
    | { kind: 'reading' }
    | {
        kind: 'editing';
        draft: RecordDetailDraft;
        originalAttributes:
            readonly RecordAttribute[];
        pendingAttributeName: string;
    }
    | {
        kind: 'instances-editing';
        instance: RecordInstance;
        draft: Record<string, string>;
        fields: readonly InstanceFieldView[];
        conflictNotice: string | null;
    };

let pageState: PageState = { kind: 'reading' };
let currentView: RecordDetailView | null = null;
let recordId: string | null = null;
let saveInProgress = false;
let pendingDeleteInstanceId: string | null = null;
// The view the person left showing; a repaint keeps it.
let shownTab: RecordTab = 'record-attributes';
let loadedInstances: RecordInstance[] = [];

let panelEl: HTMLElement | null = null;
let host: HTMLElement | null = null;
let rings: RingReader | null = null;

const REFRESH_FAILED = 'Record refresh failed';

// The events are bound once, to the panel no repaint
// replaces.
export function initRecordPanel(
    panel: HTMLElement, signal: AbortSignal,
): void {
    panelEl = panel;
    host = null;
    recordId = null;
    bindActions(panel, signal);
    const reader = new RingReader({
        holdsRead: recordIsEditing,
        // The confirm dialogs live outside the panel.
        holdsPaint: () => false,
        reread,
        closes: document,
    }, signal);
    rings = reader;
    subscribeRecordChanges(() => reader.ring());
}

// A painted record repaints in place; one not painted yet
// loads.
async function reread(): Promise<void> {
    if (host === null) return;
    await (currentView === null ? load(host) : reloadRecord(host));
}

export function openRecordId(): string | null {
    return recordId;
}

// Whether a form is open whose typed values opening another
// record would drop.
export function recordIsEditing(): boolean {
    return pageState.kind !== 'reading';
}

export async function openRecord(
    id: string, instanceId?: string,
): Promise<void> {
    const panel = requirePanel();
    recordId = id;
    pageState = { kind: 'reading' };
    currentView = null;
    pendingDeleteInstanceId = null;
    loadedInstances = [];
    // A link to one instance opens on the instances.
    shownTab = instanceId ? 'record-instances' : 'record-attributes';
    const next = createElement('div');
    // The id names this load's phases in the page's
    // measurements.
    next.id = 'record-panel-content';
    host = next;
    repaintPanel(panel, () => panel.replaceChildren(next));
    // A record opens at its top, wherever the panel's own
    // scroll left the last one.
    panel.scrollTop = 0;
    await load(next);
    if (instanceId && host === next) {
        scrollToInstance(next, instanceId);
    }
}

// A linked instance may have been deleted since the link was
// drawn; with no row to show, the page stays where it opened.
function scrollToInstance(
    root: HTMLElement,
    instanceId: string,
): void {
    $(
        '.record-instance-row[data-instance-id="'
        + CSS.escape(instanceId) + '"]',
        root,
    )?.scrollIntoView({ block: 'center' });
}

function heldRoles(): readonly string[] {
    const ctx = sessionContext();
    return projectClaimRolesForOrganization(
        ctx.identity.roles,
        activeOrganization(ctx),
    );
}

function buildInstancesSection(
    instances: readonly RecordInstance[],
    attributes: readonly RecordAttribute[],
    editing: PageState & {
        kind: 'instances-editing';
    } | null,
): InstancesSectionView {
    if (editing !== null) {
        return {
            instances: [],
            editing: {
                instanceId: editing.instance.id,
                fields: editing.fields.map(f => ({
                    ...f,
                    value: f.access === 'writable'
                        ? (editing.draft[
                            f.attributeId
                        ] ?? f.value)
                        : f.value,
                })),
                conflictNotice:
                    editing.conflictNotice,
            },
        };
    }
    return {
        instances: instanceListItems(
            instances, attributes,
        ),
        editing: null,
    };
}

function composeView(
    base: Omit<RecordDetailView, 'instances'>,
): RecordDetailView {
    const editing =
        pageState.kind === 'instances-editing'
            ? pageState
            : null;
    return {
        ...base,
        instances: buildInstancesSection(
            loadedInstances,
            base.attributes,
            editing,
        ),
    };
}

// Everything the panel paints of one record.
async function readRecord(
    ctx: RequestContext,
    id: string,
) {
    const [
        record,
        attributes,
        instances,
        flows,
    ] = await Promise.all([
        getRecordModel(ctx, id),
        getRecordAttributesByRecord(
            ctx, id,
        ),
        getRecordInstances(ctx, id),
        getFlowEntities(ctx),
    ]);
    const { summaries, workOrders } =
        await loadRecordFlowJoins(
            ctx, id, flows,
        );
    return {
        record,
        attributes,
        flows: summaries,
        workOrders,
        instances,
    };
}

type RecordRead = Awaited<ReturnType<typeof readRecord>>;

function paintRead(root: HTMLElement, loaded: RecordRead): void {
    loadedInstances = [...loaded.instances];
    currentView = composeView({
        record: loaded.record,
        attributes: loaded.attributes,
        boundFlows: loaded.flows,
        workOrders: loaded.workOrders,
        roles: heldRoles(),
    });
    render(root);
}

async function load(
    root: HTMLElement,
): Promise<void> {
    const id = recordId;
    if (!id) return;
    // Before the skeleton takes the tabs' place.
    rememberTab(root);
    await rings?.reading(() => repaintPanel(
        requirePanel(), () => loadInto({
            container: root,
            skeleton: buildSkeleton('detail', 1),
            fetch: () => readRecord(sessionContext(), id),
            retry: () => load(root),
            onData: loaded => {
                if (root !== host) return;
                paintRead(root, loaded);
            },
        }),
    ));
}

// A painted record, read again and painted over in place,
// unless another record opened or a form did meanwhile. A
// record gone since reads as a first load of it would; any
// other failed read keeps what is painted and says so.
async function reloadRecord(root: HTMLElement): Promise<void> {
    const id = recordId;
    if (id === null) return;
    const ctx = sessionContext();
    let loaded: RecordRead;
    try {
        loaded = await readRecord(ctx, id);
    } catch (err) {
        if (root !== host || !rings?.mayTake()) return;
        if (readIsGone(err)) {
            repaintPanel(requirePanel(), () => paintLoadFailure(
                root, err, () => load(root),
            ));
            return;
        }
        reportFault(ctx, REFRESH_FAILED, err);
        return;
    }
    if (root !== host || !rings?.mayTake()) return;
    rings.paint(() => {
        // Another record opened while this paint waited.
        if (root !== host) return;
        repaintInPlace(
            requirePanel(), () => paintRead(root, loaded),
        );
    });
}

// A form closes: the record as last read shows again, and a
// change that rang meanwhile is read now.
function closeForm(root: HTMLElement): void {
    pageState = { kind: 'reading' };
    render(root);
    rings?.release();
}

function render(root: HTMLElement): void {
    if (!currentView) return;
    if (pageState.kind === 'editing') {
        const presenter =
            new RecordDetailEditPresenter(
                pageState.draft,
                pageState.pendingAttributeName,
            );
        paint(root, presenter.buildPage());
        return;
    }
    // Refresh instances section projection for
    // reading and instances-editing states.
    currentView = composeView({
        record: currentView.record,
        attributes: currentView.attributes,
        boundFlows: currentView.boundFlows,
        workOrders: currentView.workOrders,
        roles: currentView.roles,
    });
    rememberTab(root);
    const presenter =
        new RecordDetailPresenter(currentView);
    paint(root, presenter.buildPage(shownTab));
}

function paint(root: HTMLElement, page: SafeHtml): void {
    repaintPanel(requirePanel(), () => {
        setHtml(root, page);
        initTabs('[data-tab]', '.tab-panel', 'active');
    });
}

// Read off the page before it is replaced; the edit form
// has no tabs and leaves the last one standing.
function rememberTab(root: HTMLElement): void {
    const shown = $('[data-tab].active', root)?.dataset['tab'];
    if (shown !== undefined && isRecordTab(shown)) {
        shownTab = shown;
    }
}

// A record opens only in the panel the page bound.
function requirePanel(): HTMLElement {
    if (panelEl === null) {
        throw new Error('records: a record opened before the panel');
    }
    return panelEl;
}

function bindActions(
    panel: HTMLElement, signal: AbortSignal,
): void {
    panel.addEventListener(
        'click',
        e => onClick(requireHost(), e),
        { signal },
    );
    panel.addEventListener(
        'change',
        e => onChange(requireHost(), e),
        { signal },
    );
    panel.addEventListener(
        'input',
        e => onInput(e),
        { signal },
    );
    panel.addEventListener(
        'keydown',
        e => onKeydown(requireHost(), e),
        { signal },
    );
    // The confirm dialogs live outside the panel.
    document.addEventListener(
        'click',
        e => {
            if (host !== null) onDocumentClick(host, e);
        },
        { signal },
    );
}

// The panel's events fire only on a record it holds.
function requireHost(): HTMLElement {
    if (host === null) {
        throw new Error('records: a gesture before any record');
    }
    return host;
}

function onDocumentClick(
    root: HTMLElement, e: MouseEvent,
): void {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const openEl = target.closest(
        '[data-dialog-open='
        + '"confirm-delete-instance"]',
    );
    if (openEl) {
        pendingDeleteInstanceId =
            openEl.getAttribute(
                'data-instance-id',
            );
    }
    if (handleDialogClick(target, e)) {
        return;
    }
    const confirm = target.closest(
        '[data-action='
        + '"confirm-delete-instance"]',
    );
    if (confirm) {
        closeDialog('confirm-delete-instance');
        void handleDeleteInstance(root);
    }
    const archive = target.closest(
        '[data-action="confirm-archive"]',
    );
    if (archive) {
        closeDialog('confirm-archive');
        void handleArchive();
    }
}

function onKeydown(
    root: HTMLElement, e: KeyboardEvent,
): void {
    if (pageState.kind !== 'editing') return;
    if (e.key !== 'Enter') return;
    const target = e.target;
    if (!(target instanceof HTMLInputElement)) {
        return;
    }
    if (
        target.id
            !== 'record-pending-attribute-name'
    ) return;
    e.preventDefault();
    commitPendingAttribute();
    render(root);
    const next = $(
        '#record-pending-attribute-name', root,
    );
    if (next instanceof HTMLInputElement) {
        next.focus();
    }
}

function onClick(
    root: HTMLElement, e: MouseEvent,
): void {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (handleDialogClick(target, e)) {
        const openEl = target.closest(
            '[data-dialog-open='
            + '"confirm-delete-instance"]',
        );
        if (openEl) {
            pendingDeleteInstanceId =
                openEl.getAttribute(
                    'data-instance-id',
                );
        }
        return;
    }
    const btn = target.closest('button, a');
    if (!btn) return;
    const flowLink = btn.getAttribute(
        'data-flow-id',
    );
    if (flowLink) {
        e.preventDefault();
        navigateTo('flow-detail', {
            flowId: flowLink,
        });
        return;
    }
    const woLink = btn.getAttribute(
        'data-work-order-id',
    );
    if (woLink) {
        e.preventDefault();
        navigateTo('workbox', {
            id: woLink,
        });
        return;
    }
    if (btn.id === 'record-cancel-btn') {
        closeForm(root);
        return;
    }
    if (btn.id === 'record-edit-btn') {
        if (!currentView) return;
        if (pageState.kind !== 'reading') {
            return;
        }
        const draft = recordDraftFromView(
            currentView,
        );
        pageState = {
            kind: 'editing',
            draft,
            originalAttributes:
                currentView.attributes,
            pendingAttributeName: '',
        };
        render(root);
        return;
    }
    if (btn.id === 'record-save-btn') {
        void handleSave(root);
        return;
    }
    if (
        btn.id === 'record-add-attribute-btn'
    ) {
        if (pageState.kind !== 'editing') {
            return;
        }
        commitPendingAttribute();
        render(root);
        return;
    }
    if (btn.id === 'record-new-instance-btn') {
        void handleNewInstance(root);
        return;
    }
    if (btn.id === 'record-instance-save-btn') {
        void handleInstanceSave(root);
        return;
    }
    if (
        btn.id === 'record-instance-cancel-btn'
    ) {
        closeForm(root);
        return;
    }
    const action = btn.getAttribute(
        'data-action',
    );
    if (action === 'edit-instance') {
        const id = btn.getAttribute(
            'data-instance-id',
        );
        if (!id) return;
        void handleEditInstance(root, id);
        return;
    }
    if (action === 'remove-attribute') {
        const row = btn.closest(
            '[data-attribute-id]',
        );
        if (!(row instanceof HTMLElement)) {
            return;
        }
        const id = row.getAttribute(
            'data-attribute-id',
        );
        if (!id) return;
        removeAttribute(id);
        render(root);
        return;
    }
    if (action === 'remove-constraint') {
        const row = btn.closest(
            '[data-constraint-index]',
        );
        const attrRow = btn.closest(
            '[data-attribute-id]',
        );
        if (
            !(row instanceof HTMLElement)
            || !(attrRow instanceof HTMLElement)
        ) return;
        const idx = Number(
            row.getAttribute(
                'data-constraint-index',
            ),
        );
        const attrId = attrRow.getAttribute(
            'data-attribute-id',
        );
        if (!attrId || Number.isNaN(idx)) {
            return;
        }
        removeConstraint(attrId, idx);
        render(root);
    }
}

function fieldsFromAttributes(
    attributes: readonly RecordAttribute[],
    values: ReadonlyMap<string, string>,
): InstanceFieldView[] {
    return projectInstanceFields(
        attributes.map(a => ({
            id: a.id,
            name: a.name,
            readRoles: a.readRoles,
            writeRoles: a.writeRoles,
            attributeType: a.attributeType,
            options: a.options,
        })),
        values,
        heldRoles(),
    );
}

function draftFromFields(
    fields: readonly InstanceFieldView[],
): Record<string, string> {
    const draft: Record<string, string> = {};
    for (const f of fields) {
        if (f.access === 'writable') {
            draft[f.attributeId] = f.value;
        }
    }
    return draft;
}

async function handleNewInstance(
    root: HTMLElement,
): Promise<void> {
    if (!recordId || !currentView) return;
    if (pageState.kind !== 'reading') return;
    if (saveInProgress) return;
    const ctx = sessionContext();
    const instanceId = generateIdentifier();
    saveInProgress = true;
    try {
        const created = await putRecordInstance(
            ctx, recordId, instanceId, [],
        );
        if (root !== host) return;
        const fields = fieldsFromAttributes(
            currentView.attributes,
            created.values,
        );
        pageState = {
            kind: 'instances-editing',
            instance: created,
            draft: draftFromFields(fields),
            fields,
            conflictNotice: null,
        };
        loadedInstances = [...loadedInstances, created];
        render(root);
    } catch (err) {
        reportFault(
            ctx, 'Failed to create instance', err,
        );
    } finally {
        saveInProgress = false;
    }
}

async function handleEditInstance(
    root: HTMLElement,
    instanceId: string,
): Promise<void> {
    if (!recordId || !currentView) return;
    if (pageState.kind !== 'reading') return;
    const ctx = sessionContext();
    try {
        const instance = await getRecordInstance(
            ctx, recordId, instanceId,
        );
        if (root !== host) return;
        const fields = fieldsFromAttributes(
            currentView.attributes,
            instance.values,
        );
        pageState = {
            kind: 'instances-editing',
            instance,
            draft: draftFromFields(fields),
            fields,
            conflictNotice: null,
        };
        render(root);
    } catch (err) {
        reportFault(
            ctx, 'Failed to load instance', err,
        );
    }
}

async function handleInstanceSave(
    root: HTMLElement,
): Promise<void> {
    if (pageState.kind !== 'instances-editing') {
        return;
    }
    if (!recordId) return;
    if (saveInProgress) return;
    const ctx = sessionContext();
    const { instance, draft, fields } = pageState;
    // Empty string is rejected at the gate; only ship
    // non-empty writable values in this minimal UI
    // (no clear-on-blank path yet).
    const set = fields
        .filter(f => f.access === 'writable')
        .map(f => ({
            attributeId: f.attributeId,
            value: (draft[f.attributeId] ?? '')
                .trim(),
        }))
        .filter(entry => entry.value !== '');
    saveInProgress = true;
    try {
        await patchRecordInstance(
            ctx,
            recordId,
            instance.id,
            instance.message,
            { set },
        );
        pageState = { kind: 'reading' };
        showToast('Instance saved', 'success');
        await load(root);
    } catch (err) {
        if (
            err instanceof RequestError
            && err.status
                === HTTP_PRECONDITION_FAILED
        ) {
            try {
                const fresh =
                    await getRecordInstance(
                        ctx,
                        recordId,
                        instance.id,
                    );
                if (!currentView) return;
                const freshFields =
                    fieldsFromAttributes(
                        currentView.attributes,
                        fresh.values,
                    );
                // A later delete latches the head this
                // list holds, so the stale row yields.
                loadedInstances = loadedInstances.map(
                    (row) => row.id === fresh.id
                        ? fresh : row,
                );
                pageState = {
                    kind: 'instances-editing',
                    instance: fresh,
                    draft: draftFromFields(
                        freshFields,
                    ),
                    fields: freshFields,
                    conflictNotice:
                        INSTANCE_CONFLICT_NOTICE,
                };
                render(root);
                showToast(
                    INSTANCE_CONFLICT_NOTICE,
                    'warning',
                );
            } catch (regetErr) {
                reportFault(
                    ctx,
                    'Failed to refresh instance',
                    regetErr,
                );
            }
            return;
        }
        reportFault(
            ctx, 'Failed to save instance', err,
        );
    } finally {
        saveInProgress = false;
    }
}

type InstanceToDelete =
    | {
        readonly kind: 'present';
        readonly instance: RecordInstance;
    }
    | { readonly kind: 'gone' };

// A reload since the dialog opened may have dropped the
// row: the instance is already gone from this list.
export function instanceToDelete(
    loaded: readonly RecordInstance[],
    id: string,
): InstanceToDelete {
    const instance = loaded.find((row) => row.id === id);
    return instance === undefined
        ? { kind: 'gone' }
        : { kind: 'present', instance };
}

async function handleDeleteInstance(
    root: HTMLElement,
): Promise<void> {
    const instanceId = pendingDeleteInstanceId;
    pendingDeleteInstanceId = null;
    if (!instanceId) return;
    if (saveInProgress) return;
    const target = instanceToDelete(
        loadedInstances, instanceId,
    );
    if (target.kind === 'gone') {
        // Say so and show the list as it stands, rather than
        // let a confirmed delete do nothing.
        showToast('Instance already deleted', 'info');
        await load(root);
        return;
    }
    const instance = target.instance;
    const ctx = sessionContext();
    saveInProgress = true;
    try {
        await deleteRecordInstance(ctx, instance);
        if (
            pageState.kind === 'instances-editing'
            && pageState.instance.id === instanceId
        ) {
            pageState = { kind: 'reading' };
        }
        showToast('Instance deleted', 'success');
        await load(root);
    } catch (err) {
        reportFault(
            ctx, 'Failed to delete instance', err,
        );
        rings?.ring();
    } finally {
        saveInProgress = false;
    }
}

async function handleArchive(): Promise<void> {
    if (pageState.kind !== 'reading') return;
    if (!currentView) return;
    const ctx = sessionContext();
    try {
        await postRecordStateChange(
            ctx, currentView.record.message, 'archived',
        );
    } catch (err) {
        reportFault(
            ctx, 'Failed to archive Record', err,
        );
        // Read again, so the next try names the newest head.
        rings?.ring();
        return;
    }
    showToast('Record archived', 'success');
}

function applyInstanceFieldDraft(
    target:
        | HTMLInputElement
        | HTMLTextAreaElement
        | HTMLSelectElement,
): void {
    if (pageState.kind !== 'instances-editing') {
        return;
    }
    const action = target.getAttribute(
        'data-action',
    );
    if (action !== 'instance-field-value') {
        return;
    }
    const attrId = target.getAttribute(
        'data-attribute-id',
    );
    if (!attrId) return;
    if (
        target instanceof HTMLInputElement
        && target.type === 'radio'
        && !target.checked
    ) {
        return;
    }
    pageState.draft[attrId] = target.value;
}

function onChange(
    root: HTMLElement, e: Event,
): void {
    const changed = e.target;
    if (
        pageState.kind === 'instances-editing'
        && (
            changed instanceof HTMLSelectElement
            || changed instanceof HTMLInputElement
        )
    ) {
        applyInstanceFieldDraft(changed);
        return;
    }
    if (pageState.kind !== 'editing') return;
    const target = e.target;
    if (
        !(target instanceof HTMLSelectElement)
        && !(target instanceof
            HTMLInputElement)
    ) return;
    const attrRow = target.closest(
        '[data-attribute-id]',
    );
    if (!(attrRow instanceof HTMLElement)) {
        return;
    }
    const attrId = attrRow.getAttribute(
        'data-attribute-id',
    );
    if (!attrId) return;
    const action = target.getAttribute(
        'data-action',
    );
    if (action === 'attribute-type'
        && target instanceof HTMLSelectElement
    ) {
        updateAttributeType(
            attrId,
            target.value as AttributeDraft[
                'attributeType'
            ],
        );
        render(root);
        return;
    }
    if (action === 'constraint-kind'
        && target instanceof HTMLSelectElement
        && target.value !== ''
    ) {
        addConstraint(
            attrId,
            target.value as Constraint['kind'],
        );
        target.value = '';
        render(root);
    }
}

function onInput(e: Event): void {
    const target = e.target;
    if (
        !(target instanceof HTMLInputElement)
        && !(target instanceof
            HTMLTextAreaElement)
        && !(target instanceof
            HTMLSelectElement)
    ) return;
    if (
        pageState.kind === 'instances-editing'
    ) {
        applyInstanceFieldDraft(target);
        return;
    }
    if (pageState.kind !== 'editing') return;
    if (target.id === 'record-edit-name') {
        pageState.draft.name = target.value;
        return;
    }
    if (target.id === 'record-edit-desc') {
        pageState.draft.description =
            target.value;
        return;
    }
    if (
        target.id
            === 'record-pending-attribute-name'
    ) {
        pageState.pendingAttributeName =
            target.value;
        return;
    }
    const attrRow = target.closest(
        '[data-attribute-id]',
    );
    if (!(attrRow instanceof HTMLElement)) {
        return;
    }
    const attrId = attrRow.getAttribute(
        'data-attribute-id',
    );
    if (!attrId) return;
    const action = target.getAttribute(
        'data-action',
    );
    if (action === 'attribute-name') {
        updateAttributeName(
            attrId, target.value,
        );
        return;
    }
    if (action === 'attribute-options') {
        updateAttributeOptions(
            attrId, target.value,
        );
        return;
    }
    if (action === 'constraint-value') {
        const cRow = target.closest(
            '[data-constraint-index]',
        );
        if (!(cRow instanceof HTMLElement)) {
            return;
        }
        const idx = Number(
            cRow.getAttribute(
                'data-constraint-index',
            ),
        );
        if (Number.isNaN(idx)) return;
        updateConstraintValue(
            attrId, idx, target.value,
        );
    }
}

function commitPendingAttribute(): void {
    if (pageState.kind !== 'editing') return;
    const name =
        pageState.pendingAttributeName.trim();
    if (name === '') return;
    pageState.draft.attributes.push({
        id: generateIdentifier(),
        name,
        attributeType: 'text',
        sortOrder:
            pageState.draft.attributes.length,
        options: [],
        constraints: [],
    });
    pageState.pendingAttributeName = '';
}

function removeAttribute(id: string): void {
    if (pageState.kind !== 'editing') return;
    pageState.draft.attributes =
        pageState.draft.attributes.filter(
            a => a.id !== id,
        );
}

function updateAttributeName(
    id: string, name: string,
): void {
    if (pageState.kind !== 'editing') return;
    const attr = pageState.draft.attributes
        .find(a => a.id === id);
    if (attr) attr.name = name;
}

function updateAttributeType(
    id: string,
    type: AttributeDraft['attributeType'],
): void {
    if (pageState.kind !== 'editing') return;
    const attr = pageState.draft.attributes
        .find(a => a.id === id);
    if (!attr) return;
    attr.attributeType = type;
    const allowed = new Set(
        allowedConstraintKinds(type),
    );
    attr.constraints = attr.constraints.filter(
        c => allowed.has(c.kind),
    );
}

function updateAttributeOptions(
    id: string, raw: string,
): void {
    if (pageState.kind !== 'editing') return;
    const attr = pageState.draft.attributes
        .find(a => a.id === id);
    if (!attr) return;
    attr.options = raw
        .split('\n')
        .map(s => s.trim())
        .filter(s => s.length > 0);
}

function addConstraint(
    id: string, kind: Constraint['kind'],
): void {
    if (pageState.kind !== 'editing') return;
    const attr = pageState.draft.attributes
        .find(a => a.id === id);
    if (!attr) return;
    if (kind === 'regex') {
        attr.constraints.push(
            { kind: 'regex', pattern: '' },
        );
    } else if (kind === 'range_min') {
        attr.constraints.push(
            { kind: 'range_min', min: '' },
        );
    } else {
        attr.constraints.push(
            { kind: 'range_max', max: '' },
        );
    }
}

function updateConstraintValue(
    id: string, idx: number, value: string,
): void {
    if (pageState.kind !== 'editing') return;
    const attr = pageState.draft.attributes
        .find(a => a.id === id);
    if (!attr) return;
    const c = attr.constraints[idx];
    if (!c) return;
    if (c.kind === 'regex') {
        c.pattern = value;
    } else if (c.kind === 'range_min') {
        c.min = value;
    } else {
        c.max = value;
    }
}

function removeConstraint(
    id: string, idx: number,
): void {
    if (pageState.kind !== 'editing') return;
    const attr = pageState.draft.attributes
        .find(a => a.id === id);
    if (!attr) return;
    attr.constraints.splice(idx, 1);
}

async function handleSave(
    root: HTMLElement,
): Promise<void> {
    if (pageState.kind !== 'editing') return;
    if (!recordId) return;
    if (!currentView) return;
    if (saveInProgress) return;
    commitPendingAttribute();
    const draft = pageState.draft;
    const originalAttrs = pageState.originalAttributes;
    const originalRecord = currentView.record;
    if (draft.name.trim() === '') {
        showToast(
            'Record name is required',
            'error',
        );
        return;
    }
    const recordFields: Omit<
        RecordEntity,
        | 'id'
        | 'organization_id'
        | 'state'
    > = {
        name: draft.name.trim(),
        description: draft.description,
        position:
            originalRecord.positionSortKey(),
    };
    const draftEntities = draftToEntities(
        draft, recordId,
    );
    const removedAttributeIds = originalAttrs
        .filter(a =>
            !draftEntities.some(
                d => d.id === a.id,
            ),
        )
        .map(a => a.id);
    const attributesChanged =
        removedAttributeIds.length > 0
        || draftAttributesDifferFromOriginal(
            draftEntities, originalAttrs,
        );
    const recordChanged =
        originalRecord.nameText()
            !== recordFields.name
        || originalRecord.descriptionText()
            !== recordFields.description;
    if (!attributesChanged && !recordChanged) {
        closeForm(root);
        return;
    }
    const ctx = sessionContext();
    saveInProgress = true;
    try {
        if (attributesChanged) {
            // Echo the state from the already-loaded model —
            // zero extra fetch, same source the no-attribute-
            // change branch below already uses.
            await postRecordChange(
                ctx, recordId,
                {
                    kind: 'edit',
                    record: recordFields,
                    attributes: draftEntities,
                    removedAttributeIds,
                    state: originalRecord.stateValue(),
                    held: originalRecord.message,
                },
            );
        } else {
            await putRecord(
                ctx, originalRecord.message,
                {
                    ...recordFields,
                    state: originalRecord.stateValue(),
                },
            );
        }
    } catch (err) {
        reportFault(
            ctx, 'Failed to save Record', err,
        );
        return;
    } finally {
        saveInProgress = false;
    }
    pageState = { kind: 'reading' };
    showToast('Record saved', 'success');
    await load(root);
}

function draftToEntities(
    draft: RecordDetailDraft,
    recordId: string,
): Omit<RecordAttributeEntity, 'organization_id'>[] {
    return draft.attributes
        .filter(a => a.name.trim() !== '')
        .map((a, i) => ({
            id: a.id,
            record_id: recordId,
            name: a.name.trim(),
            attribute_type: a.attributeType,
            sort_order: i,
            options: a.options,
            constraints: a.constraints
                .filter(isValidConstraint),
        }));
}

function sameJson(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

function draftAttributesDifferFromOriginal(
    draftEntities: readonly Omit<
        RecordAttributeEntity, 'organization_id'
    >[],
    originalAttrs: readonly RecordAttribute[],
): boolean {
    const originalById = new Map(
        originalAttrs.map(
            a => [a.id, a] as const,
        ),
    );
    for (const d of draftEntities) {
        const o = originalById.get(d.id);
        if (
            o === undefined
            || o.name !== d.name
            || o.attributeType !== d.attribute_type
            || o.sortOrder !== d.sort_order
            || !sameJson(o.options, d.options)
            || !sameJson(o.constraints, d.constraints)
        ) {
            return true;
        }
    }
    return false;
}

function isValidConstraint(
    c: Constraint,
): boolean {
    if (c.kind === 'regex') {
        return c.pattern.length > 0;
    }
    if (c.kind === 'range_min') {
        return c.min.length > 0;
    }
    return c.max.length > 0;
}
