import { $, $required } from '../app/dom.ts';
import {
    createPageAbort,
    bindPageListeners,
} from '../app/page-lifecycle.ts';
import {
    makeFieldKeyValidator,
} from '../app/field-key-validator.ts';
import { setHtml } from '../app/safe-html.ts';
import {
    buildSkeleton, buildErrorState, buildEmptyState,
} from '../app/loading-states.ts';
import { iconShield, ICON_SIZE } from '../app/icons.ts';
import {
    RequestError, HTTP_FORBIDDEN,
    HTTP_CONFLICT, HTTP_PRECONDITION_FAILED,
    HTTP_TOO_MANY_REQUESTS,
} from '../../shared/http-errors.ts';
import { showToast } from '../app/toast.ts';
import { log } from '../app/logger.ts';
import { extractErrorMessage } from '../app/error-helpers.ts';
import { trimStrings } from '../app/format.ts';
import {
    openDialog, closeDialog,
    handleDialogClick,
} from '../app/dialog.ts';
import {
    getOrganizationSeats,
    getOrganizationStats,
    putOrganizationGeneralInfo,
    type OrganizationStats,
    type GeneralInfoDraft,
    getObjectives,
    activeObjectivesOf,
    getCurrentObjectiveDefinition,
    getCurrentObjectiveDefinitions,
    postObjectiveCreation,
    postObjectiveRevision,
    postObjectiveArchival,
    postObjectiveReactivation,
    putObjectivePosition,
    subscribeObjectiveChanges,
    getSentInvitations,
    postInvitationRevocation,
    postInvitationDelivery,
    subscribeInvitationChanges,
    type SentInvitation,
} from '../../client/index.ts';
import { sessionContext } from '../app/client.ts';
import { generateIdentifier } from '../../shared/identifier.ts';
import type {
    InvitationDelivery,
    ObjectiveEntity,
    OrganizationEntity,
} from '../../shared/types.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';
import {
    getOrganization,
    Organization,
    organizationSaveFailedWords,
} from '../app/organization-view.ts';
import {
    fetchMeasureName,
    markEnd,
    markStart,
    renderMeasureName,
} from '../app/page-performance.ts';
import { initDragReorder } from '../app/drag-reorder.ts';
import { ListSelection } from '../app/list-selection.ts';
import { repaintInPlace } from '../app/card-picker.ts';
import {
    nextPosition,
} from '../app/drag-reorder-positions.ts';
import {
    OrganizationPresenter,
    OrganizationEditPresenter,
    type GeneralInfoFieldKey,
    OrganizationObjectivesPresenter,
    SentInvitationsPresenter,
    INVITATION_NO_LONGER_PENDING,
    invitationDeliverySentence,
} from '../app/presenters/index.ts';

const { signal } = createPageAbort();

type PageState =
    | {
        kind: 'reading';
        organization: Organization;
        stats: OrganizationStats;
    }
    | {
        kind: 'editing';
        organization: Organization;
        stats: OrganizationStats;
        draft: GeneralInfoDraft;
    };

type SentInvitationState =
    'pending' | 'declined' | 'revoked';

let state: PageState | null = null;
let pageContainer: HTMLElement | null = null;
let sentInvitations: readonly SentInvitation[] = [];
let sentInvitationState: SentInvitationState = 'pending';
// List on screen. A failed click restores the button
// here when no different state was pressed since.
let paintedSentInvitationState: SentInvitationState =
    'pending';
type SentRead = {
    readonly selected: SentInvitationState;
    readonly rows: readonly SentInvitation[];
    readonly painted: boolean;
};

// Bumped by every read of the sent list: a read that
// finishes under an older number paints nothing, so the
// last read started is the last one painted.
let sentSequence = 0;

// Resend's answers the page says in words of its own.
const RESEND_REFUSED = 'This invitation can no longer be'
    + ' resent. The list is refreshed.';
const RESEND_STALE = 'This invitation changed. The list is'
    + ' refreshed.';
const RESEND_LIMIT = 'The resend limit is reached for now.'
    + ' Try again later.';

const FIELDS: ReadonlySet<GeneralInfoFieldKey> =
    new Set(['name', 'domain']);

const isFieldKey = makeFieldKeyValidator(FIELDS);

function buildPresenter():
    | OrganizationPresenter
    | OrganizationEditPresenter
{
    if (state === null) {
        throw new Error(
            'state not initialized',
        );
    }
    return state.kind === 'reading'
        ? new OrganizationPresenter(
            state.organization, state.stats,
        )
        : new OrganizationEditPresenter(
            state.organization, state.stats, state.draft,
        );
}

async function rerenderShellOnly(): Promise<void> {
    if (!pageContainer) return;
    pageContainer.toggleAttribute(
        'data-page-editing',
        state?.kind === 'editing',
    );
    setHtml(
        pageContainer,
        buildPresenter().buildPage(),
    );
}

async function rerender(): Promise<void> {
    await rerenderShellOnly();
    await renderObjectives();
}

interface ObjectivesData {
    active: ReturnType<typeof activeObjectivesOf>;
    archived: Awaited<
        ReturnType<typeof getObjectives>
    >;
    defs: Awaited<
        ReturnType<
            typeof getCurrentObjectiveDefinitions
        >
    >;
    archivedAt: Map<string, string>;
}

async function fetchObjectivesData(
    ctx: ReturnType<typeof sessionContext>,
): Promise<ObjectivesData> {
    const allObjs = await getObjectives(ctx);
    const active = activeObjectivesOf(allObjs);
    const archived = allObjs.filter(
        m => m.body().toValue().state === 'archived',
    );
    const defs =
        await getCurrentObjectiveDefinitions(
            ctx,
            [...active, ...archived]
                .map(m => m.body().toValue().id),
        );
    return {
        active,
        archived,
        defs,
        archivedAt: new Map<string, string>(),
    };
}

// The objectives the page last painted. A write from one of
// them latches its held head, and the head the write answers
// replaces it, so the next write names the head this one made.
let heldObjectives: ObjectivesData | null = null;

function heldObjective(
    id: string,
): HttpMessage<ObjectiveEntity> | undefined {
    if (!heldObjectives) return undefined;
    return [...heldObjectives.active, ...heldObjectives.archived]
        .find(m => m.body().toValue().id === id);
}

function holdObjective(
    saved: HttpMessage<ObjectiveEntity>,
): void {
    if (!heldObjectives) return;
    const id = saved.body().toValue().id;
    const swap = (m: HttpMessage<ObjectiveEntity>) =>
        m.body().toValue().id === id ? saved : m;
    heldObjectives = {
        ...heldObjectives,
        active: heldObjectives.active.map(swap),
        archived: heldObjectives.archived.map(swap),
    };
}

function organizationAndStats(
    ctx: ReturnType<typeof sessionContext>,
) {
    const seatsP = getOrganizationSeats(ctx);
    return Promise.all([
        getOrganization(ctx, seatsP),
        getOrganizationStats(ctx, seatsP),
    ]);
}

// The active objectives as first drawn: the list, which the
// reorder and the selection are bound to, and the announcer
// beside it.
type ActiveObjectives = {
    readonly frame: HTMLElement;
    readonly list: HTMLElement;
};

let activeObjectives: ActiveObjectives | null = null;

// A later paint gives the first one's list its rows, so the
// group selected in it stays selected.
function paintObjectives(
    data: ObjectivesData,
): void {
    heldObjectives = data;
    const presenter =
        new OrganizationObjectivesPresenter(
            data.active,
            data.archived,
            data.defs,
            data.archivedAt,
        );
    const box = $('#objectives-box', document);
    if (!box) return;
    repaintInPlace(box, () => {
        setHtml(box, presenter.buildBox());
        const frame = $('[data-active-objectives]', box);
        if (activeObjectives === null) {
            if (frame !== null) activeObjectives = bindActive(frame);
            return;
        }
        const { frame: kept, list } = activeObjectives;
        if (frame === null) {
            list.replaceChildren();
            return;
        }
        list.replaceChildren(
            ...$required('[data-list="active"]', frame).children,
        );
        frame.replaceWith(kept);
    });
}

function bindActive(frame: HTMLElement): ActiveObjectives {
    const list = $required('[data-list="active"]', frame);
    // Objectives open nothing, and have no action that runs
    // on many: a group only moves.
    const selection = new ListSelection<
        HttpMessage<ObjectiveEntity>
    >({
        list,
        cardAttribute: 'data-objective-id',
        noun: { one: 'objective', many: 'objectives' },
        openId: () => null,
        itemsOf: ids => ids.flatMap(id => {
            const held = heldObjective(id);
            return held === undefined ? [] : [held];
        }),
        nameOf: objectiveName,
        actions: [],
        save: saveObjectivePosition,
        reread: () => void renderObjectives(),
    }, signal);
    initDragReorder(
        list,
        '[data-objective-id]',
        'data-objective-id',
        (id, newPosition) =>
            void saveObjectivePosition(id, newPosition),
        selection,
    );
    return { frame, list };
}

function objectiveName(
    message: HttpMessage<ObjectiveEntity>,
): string {
    const id = message.body().toValue().id;
    const def = heldObjectives?.defs.get(id);
    if (!def) {
        throw new Error(`objective definition missing for ${id}`);
    }
    return def.name;
}

// One objective's new place, from a drag, the handle's
// arrow keys, or the selection bar.
async function saveObjectivePosition(
    id: string, position: number,
): Promise<void> {
    const held = heldObjective(id);
    if (!held) return;
    holdObjective(await putObjectivePosition(
        sessionContext(), held, position,
    ));
}

async function renderObjectives(): Promise<void> {
    const data = await fetchObjectivesData(
        sessionContext(),
    );
    paintObjectives(data);
}

async function onObjectiveAction(
    e: MouseEvent,
): Promise<void> {
    const target = e.target as HTMLElement;
    const action = target
        .closest('[data-action]')
        ?.getAttribute('data-action');
    if (!action) return;
    const objectiveId = target
        .closest('[data-objective-id]')
        ?.getAttribute('data-objective-id');
    const ctx = sessionContext();
    if (action === 'add-objective') {
        ($(
            '#add-obj-name', document,
        ) as HTMLInputElement).value = '';
        ($(
            '#add-obj-description', document,
        ) as HTMLTextAreaElement).value = '';
        openDialog('add-objective');
    } else if (
        action === 'edit'
        && objectiveId
    ) {
        const def =
            await getCurrentObjectiveDefinition(
                ctx, objectiveId,
            );
        ($(
            '#edit-obj-id', document,
        ) as HTMLInputElement)
            .value = objectiveId;
        ($(
            '#edit-obj-name', document,
        ) as HTMLInputElement)
            .value = def.name;
        ($(
            '#edit-obj-description', document,
        ) as HTMLTextAreaElement)
            .value = def.description;
        openDialog('edit-objective');
    } else if (
        action === 'archive'
        && objectiveId
    ) {
        ($(
            '#confirm-archive-id', document,
        ) as HTMLInputElement)
            .value = objectiveId;
        openDialog('confirm-archive');
    } else if (
        action === 'reactivate'
        && objectiveId
    ) {
        const held = heldObjective(objectiveId);
        if (!held) return;
        holdObjective(await postObjectiveReactivation(
            ctx, held,
        ));
    }
}

export async function init(): Promise<void> {
    const container =
        $('#organization-content', document);
    if (!container) return;
    pageContainer = container;
    bindStableListeners(container);
    await load(container);
}

// The page's reads, which Try Again runs again; what init
// binds stays bound once.
async function load(container: HTMLElement): Promise<void> {
    setHtml(
        container,
        buildSkeleton('detail', 4),
    );

    const ctx = sessionContext();
    // Wave 1: org shell + objectives + sent invitations
    // in parallel. Org-pair rejection takes precedence
    // (403 notice / error body) before other failures.
    const fetchName = fetchMeasureName(
        'organization-content',
    );
    markStart(fetchName);
    const [
        organizationPair, objectivesResult, sentResult,
    ] = await Promise.allSettled([
        organizationAndStats(ctx),
        fetchObjectivesData(ctx),
        getSentInvitations(ctx, sentInvitationState),
    ]);
    markEnd(fetchName);

    if (organizationPair.status === 'rejected') {
        const err = organizationPair.reason;
        if (err instanceof RequestError
            && err.status === HTTP_FORBIDDEN) {
            // The organization page is admin-only. A non-admin
            // member who reaches it gets an honest notice, not a
            // generic error whose Try Again can only 403 again.
            setHtml(
                container,
                buildEmptyState(
                    iconShield(ICON_SIZE['2xl'], ''),
                    'Admin access required',
                    'Organization settings are available'
                    + ' to organization admins.',
                ),
            );
            return;
        }
        log.error(
            'organization page load failed',
            'organization',
            err,
        );
        setHtml(
            container,
            buildErrorState(
                'Failed to load'
                + ' organization data.',
                'Try Again',
            ),
        );
        $('[data-retry-btn]', container)
            ?.addEventListener(
                'click', () => void load(container),
                { signal },
            );
        return;
    }

    const [organization, stats] =
        organizationPair.value;
    state = { kind: 'reading', organization, stats };
    subscribeObjectiveChanges(renderObjectives);
    subscribeInvitationChanges(
        () => void renderSentInvitations());
    // Shell render first (objectives box is empty shell);
    // then paint the parallel-fetched side panels.
    const renderName = renderMeasureName(
        'organization-content',
    );
    markStart(renderName);
    await rerenderShellOnly();
    if (objectivesResult.status === 'fulfilled') {
        paintObjectives(objectivesResult.value);
    } else {
        log.error(
            'organization objectives load failed',
            'organization',
            objectivesResult.reason,
        );
    }
    if (sentResult.status === 'fulfilled') {
        paintSentInvitations(
            sentResult.value, sentInvitationState,
        );
    } else {
        log.error(
            'organization invitations load failed',
            'organization',
            sentResult.reason,
        );
    }
    markEnd(renderName);
    $('#sent-invitations-box', document)
        ?.addEventListener(
            'click',
            e => void onSentBoxClick(e),
            { signal },
        );

    // Add-Objective dialog wiring
    $(
        '[data-action="confirm-add-objective"]',
        document,
    )!.addEventListener('click', async () => {
        const name = ($(
            '#add-obj-name', document,
        ) as HTMLInputElement).value;
        const desc = ($(
            '#add-obj-description', document,
        ) as HTMLTextAreaElement).value;
        const ctx = sessionContext();
        const objs = await getObjectives(ctx);
        const position = nextPosition(
            objs.map(m => m.body().toValue().position),
        );
        const newId = generateIdentifier();
        await postObjectiveCreation(
            ctx, newId, name, desc, position,
        );
        closeDialog('add-objective');
    }, { signal });

    // Edit-Objective dialog wiring
    $(
        '[data-action="confirm-edit-objective"]',
        document,
    )!.addEventListener('click', async () => {
        const id = ($(
            '#edit-obj-id', document,
        ) as HTMLInputElement).value;
        const name = ($(
            '#edit-obj-name', document,
        ) as HTMLInputElement).value;
        const desc = ($(
            '#edit-obj-description', document,
        ) as HTMLTextAreaElement).value;
        const ctx = sessionContext();
        await postObjectiveRevision(
            ctx, id, name, desc,
        );
        closeDialog('edit-objective');
    }, { signal });

    // Confirm-archive dialog wiring
    $(
        '[data-action="confirm-archive"]',
        document,
    )!.addEventListener('click', async () => {
        const id = ($(
            '#confirm-archive-id', document,
        ) as HTMLInputElement).value;
        const held = heldObjective(id);
        if (!held) return;
        holdObjective(await postObjectiveArchival(
            sessionContext(), held,
        ));
        closeDialog('confirm-archive');
    }, { signal });
}

function paintSentInvitations(
    sent: readonly SentInvitation[],
    selected: SentInvitationState,
): void {
    const box = $('#sent-invitations-box', document);
    sentInvitations = sent;
    if (!box) return;
    new SentInvitationsPresenter(
        sent, selected,
    ).render(box);
    box.classList.remove('hidden');
    paintedSentInvitationState = selected;
}

// Reads the selected state's list and paints it, unless a
// later read or another state has taken the list since.
// Answers the state read, its rows, and whether they were
// painted.
async function renderSentInvitations(): Promise<SentRead> {
    sentSequence += 1;
    const sequence = sentSequence;
    const selected = sentInvitationState;
    const rows = await getSentInvitations(
        sessionContext(), selected,
    );
    const painted = selected === sentInvitationState
        && sequence === sentSequence;
    if (painted) paintSentInvitations(rows, selected);
    return { selected, rows, painted };
}

// After a repaint, focus goes back to the row's Resend, or
// to the list where the row or its Resend is gone.
function focusSentInvitation(id: string): void {
    const list = $('#sent-invitations-list', document);
    if (!list) return;
    const row = [...list.querySelectorAll('[data-invitation-id]')]
        .find((el) => el.getAttribute('data-invitation-id') === id);
    const resend = row?.querySelector(
        '[data-invitation-action="resend"]',
    );
    if (resend instanceof HTMLElement) {
        resend.focus();
        return;
    }
    list.focus();
}

async function onSentBoxClick(
    e: MouseEvent,
): Promise<void> {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const stateBtn = target.closest(
        '[data-invitation-state]',
    );
    if (stateBtn instanceof HTMLElement) {
        await onSentInvitationStateClick(stateBtn);
        return;
    }
    const btn = target.closest('[data-invitation-action]');
    if (!(btn instanceof HTMLElement)) return;
    const action = btn.getAttribute('data-invitation-action');
    const id = target
        .closest('[data-invitation-id]')
        ?.getAttribute('data-invitation-id');
    if (!id) return;
    const invitation = sentInvitations.find(
        (row) => row.id === id,
    );
    if (invitation === undefined) return;
    if (action === 'resend') {
        await resendInvitation(btn, invitation);
        return;
    }
    if (action !== 'revoke') return;
    try {
        await postInvitationRevocation(
            sessionContext(), invitation);
        showToast('Invitation revoked', 'success');
    } catch (err) {
        log.error(
            'postInvitationRevocation failed',
            'organization', err,
        );
        showToast(
            'Failed to revoke: '
            + extractErrorMessage(err), 'error',
        );
        return;
    }
}

// How a Resend left the list on screen: as it was, after a
// 429 or a fault, or read again.
type ResendEnd = 'list-kept' | 'list-read';

// Resend latches the row's held invitation. Its button is
// disabled while the request is in flight and given back
// however it ends; where the list was not read again, focus
// returns to it.
async function resendInvitation(
    button: HTMLElement,
    invitation: SentInvitation,
): Promise<void> {
    button.toggleAttribute('disabled', true);
    let end: ResendEnd;
    try {
        end = await resendAndSay(invitation);
    } finally {
        button.toggleAttribute('disabled', false);
    }
    if (end === 'list-kept') button.focus();
}

// The answer is told from the list read after it, as the
// invite dialog tells its own; a refusal refreshes the list
// and says why.
async function resendAndSay(
    invitation: SentInvitation,
): Promise<ResendEnd> {
    let answer: HttpMessage<InvitationDelivery>;
    try {
        answer = await postInvitationDelivery(
            sessionContext(), invitation.message,
        );
    } catch (err) {
        return refuseResend(invitation.id, err);
    }
    return sayResent(invitation.id, answer.body().toValue());
}

// Where the list cannot tell the Resend (it was not read
// again, or a list of another state was pressed since), the
// event the Resend answered tells it, in the same words.
async function sayResent(
    id: string,
    answered: InvitationDelivery,
): Promise<ResendEnd> {
    const read = await rereadSentInvitations();
    if (read === null) {
        sayDelivery(answered);
        return 'list-kept';
    }
    if (read.selected !== 'pending') {
        sayDelivery(answered);
        return 'list-read';
    }
    if (read.painted) focusSentInvitation(id);
    const row = read.rows.find((r) => r.id === id);
    if (row === undefined) {
        showToast(INVITATION_NO_LONGER_PENDING, 'info');
        return 'list-read';
    }
    sayDelivery(row.latestDelivery);
    return 'list-read';
}

function sayDelivery(delivery: InvitationDelivery | undefined): void {
    showToast(
        invitationDeliverySentence(delivery),
        delivery !== undefined && delivery.outcome === 'sent'
            ? 'success'
            : 'info',
    );
}

async function refuseResend(
    id: string,
    err: unknown,
): Promise<ResendEnd> {
    if (
        err instanceof RequestError
        && err.status === HTTP_TOO_MANY_REQUESTS
    ) {
        showToast(RESEND_LIMIT, 'warning');
        return 'list-kept';
    }
    if (
        !(err instanceof RequestError)
        || (
            err.status !== HTTP_CONFLICT
            && err.status !== HTTP_PRECONDITION_FAILED
        )
    ) {
        log.error(
            'postInvitationDelivery failed',
            'organization', err,
        );
        showToast(
            'Failed to resend: ' + extractErrorMessage(err),
            'error',
        );
        return 'list-kept';
    }
    const read = await rereadSentInvitations();
    if (read !== null && read.painted) focusSentInvitation(id);
    showToast(
        err.status === HTTP_CONFLICT
            ? RESEND_REFUSED
            : RESEND_STALE,
        'warning',
    );
    return read === null ? 'list-kept' : 'list-read';
}

// The list read again after a Resend; a failed read keeps
// the list on screen and says so.
async function rereadSentInvitations(
): Promise<SentRead | null> {
    try {
        return await renderSentInvitations();
    } catch (err) {
        log.error(
            'getSentInvitations failed',
            'organization', err,
        );
        showToast(
            'Failed to load invitations: '
            + extractErrorMessage(err), 'error',
        );
        return null;
    }
}

async function onSentInvitationStateClick(
    target: HTMLElement,
): Promise<void> {
    const selected = target.getAttribute(
        'data-invitation-state',
    );
    if (
        selected !== 'pending'
        && selected !== 'declined'
        && selected !== 'revoked'
    ) return;
    const previous = paintedSentInvitationState;
    sentInvitationState = selected;
    try {
        await renderSentInvitations();
    } catch (err) {
        log.error(
            'getSentInvitations failed',
            'organization', err,
        );
        if (sentInvitationState !== selected) return;
        sentInvitationState = previous;
        paintSentInvitations(sentInvitations, previous);
        showToast(
            'Failed to load invitations: '
            + extractErrorMessage(err), 'error',
        );
    }
}

function bindStableListeners(
    container: HTMLElement,
): void {
    bindPageListeners(container, {
        click: e => onClick(e),
        input: e => onInput(e),
        keydown: e => onContainerKeydown(e),
    }, signal);
    // The objective dialogs sit outside the page container, so
    // their open/cancel/backdrop clicks route through a document
    // delegate — one voice with every other dialog surface.
    document.addEventListener(
        'click',
        e => {
            const target = e.target;
            if (target instanceof Element) {
                handleDialogClick(target, e);
            }
        },
        { signal },
    );
    document.addEventListener(
        'keydown',
        e => onDocumentKeydown(e),
        { signal },
    );
}

function onClick(e: MouseEvent): void {
    const target = e.target as Element | null;
    if (!target) return;
    const organizationAction = target
        .closest('[data-org-action]')
        ?.getAttribute('data-org-action');
    if (organizationAction === 'edit') {
        if (!state || state.kind !== 'reading') {
            return;
        }
        state = {
            kind: 'editing',
            organization: state.organization,
            stats: state.stats,
            draft: state.organization
                .toGeneralInfoDraft(),
        };
        void rerender();
        return;
    }
    if (organizationAction === 'cancel') {
        if (!state || state.kind !== 'editing') {
            return;
        }
        state = {
            kind: 'reading',
            organization: state.organization,
            stats: state.stats,
        };
        void rerender();
        return;
    }
    if (organizationAction === 'save') {
        void handleSave();
        return;
    }
    void onObjectiveAction(e);
}

function onInput(e: Event): void {
    if (!state || state.kind !== 'editing') {
        return;
    }
    const target = e.target as
        | HTMLInputElement | null;
    if (!target) return;
    const field = target.getAttribute(
        'data-org-field',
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

function onContainerKeydown(
    e: KeyboardEvent,
): void {
    if (e.key !== 'Enter') return;
    const target = e.target as HTMLElement;
    if (!target.matches('input.input')) return;
    e.preventDefault();
    e.stopPropagation();
    void handleSave();
}

function onDocumentKeydown(
    e: KeyboardEvent,
): void {
    if (e.key !== 'Escape') return;
    if (!state || state.kind !== 'editing') {
        return;
    }
    e.preventDefault();
    state = {
        kind: 'reading',
        organization: state.organization,
        stats: state.stats,
    };
    void rerender();
}

async function handleSave(): Promise<void> {
    if (!state || state.kind !== 'editing') {
        return;
    }
    const trimmed = trimStrings(state.draft);
    const { organization: held, stats } = state;
    const ctx = sessionContext();
    let saved: HttpMessage<OrganizationEntity>;
    try {
        saved = await putOrganizationGeneralInfo(
            ctx, held.message, trimmed,
        );
    } catch (err) {
        log.error(
            'putOrganizationGeneralInfo failed',
            'organization',
            err,
        );
        showToast(organizationSaveFailedWords(err), 'error');
        return;
    }
    showToast('Organization saved', 'success');
    // The page goes on holding this organization, so its next
    // save latches the head this one made. A name or domain
    // moves no seat, so the derived usage carries over.
    state = {
        kind: 'reading',
        organization: new Organization(saved, {
            usedSeats: held.usedSeats(),
        }),
        stats,
    };
    await rerender();
}
