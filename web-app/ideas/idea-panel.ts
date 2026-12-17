import {
    createElement, isFormField,
} from '../app/dom.ts';
import {
    IdeaPresenter,
    IdeaEditPresenter,
    ideaDraftFromIdea,
    ideaPatchFromDraft,
    type IdeaFieldKey,
    type IdeaDraftFields,
} from '../app/presenters/index.ts';
import { showToast } from '../app/toast.ts';
import { repaintInPlace, repaintPanel } from
    '../app/card-picker.ts';
import { RingReader } from '../app/ring-reader.ts';
import { bindPageListeners } from '../app/page-lifecycle.ts';
import { reportFault } from '../app/error-helpers.ts';
import { log } from '../app/logger.ts';
import {
    buildSkeleton,
    loadInto,
} from '../app/loading-states.ts';
import { navigateTo } from '../app/navigation.ts';
import { trimStrings } from '../app/format.ts';
import {
    closeDialog,
    handleDialogClick,
    holdsOpenDialog,
    isDialogOpen,
} from '../app/dialog.ts';
import {
    getIdea,
    ideaOf,
    postIdeaStateChange,
    putIdea,
    putIdeaGenesisSubmission,
    type IdeaWithSubmission,
} from '../../client/index.ts';
import { sessionContext } from '../app/client.ts';
import type { IdeaEntity } from '../../shared/types.ts';
import { documentFieldsOf } from '../../shared/types.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';

// The Ideas page's right side: one idea at a time, read and
// painted in place beside the list. Each open takes a new
// host element, so a read that lands after another idea was
// opened paints into a detached node and changes nothing.

type PanelState =
    | {
        kind: 'reading';
        view: IdeaWithSubmission;
    }
    | {
        kind: 'editing';
        view: IdeaWithSubmission;
        draft: IdeaDraftFields;
    };

let state: PanelState | null = null;
let ideaId: string | null = null;
let panelEl: HTMLElement | null = null;
let host: HTMLElement | null = null;
let rings: RingReader | null = null;

const FIELDS: ReadonlySet<IdeaFieldKey> =
    new Set([
        'title', 'problemStatement',
        'targetUsers', 'proposedSolution',
        'expectedOutcome', 'successMetrics',
    ]);

function isFieldKey(
    s: string | null,
): s is IdeaFieldKey {
    return s !== null
        && FIELDS.has(s as IdeaFieldKey);
}

type IdeaTransition =
    | 'in_review'
    | 'approved'
    | 'sent_back'
    | 'archived';

interface TransitionConfig {
    failureToast: string;
    successToast: string;
    successVariant: 'success' | 'info';
}

const TRANSITION_CONFIG:
    Record<IdeaTransition, TransitionConfig> = {
    'in_review': {
        failureToast: 'Failed to submit',
        successToast:
            'Submitted for review',
        successVariant: 'success',
    },
    'approved': {
        failureToast: 'Failed to approve',
        successToast:
            'Idea approved successfully',
        successVariant: 'success',
    },
    'sent_back': {
        failureToast: 'Failed to send back',
        successToast:
            'Idea sent back for revision',
        successVariant: 'info',
    },
    'archived': {
        failureToast: 'Failed to archive',
        successToast: 'Idea archived',
        successVariant: 'info',
    },
};

// The events are bound once, to the panel no repaint
// replaces. reread is the page's: it reads the open idea
// again, or opens another where that one left the list.
export function initIdeaPanel(
    panel: HTMLElement,
    reread: () => Promise<void>,
    signal: AbortSignal,
): void {
    panelEl = panel;
    rings = new RingReader({
        holdsRead: ideaIsEditing,
        holdsPaint: () => holdsOpenDialog(panel),
        reread,
        closes: document,
    }, signal);
    host = null;
    ideaId = null;
    state = null;
    bindPageListeners(panel, {
        click: e => onClick(e),
        input: e => onInput(e),
        keydown: e => onContainerKeydown(e),
    }, signal);
    document.addEventListener(
        'keydown',
        e => onDocumentKeydown(e),
        { signal },
    );
}

export function openIdeaId(): string | null {
    return ideaId;
}

// Whether a form is open whose typed values opening another
// idea would drop.
export function ideaIsEditing(): boolean {
    return state?.kind === 'editing';
}

// The ideas changed: the panel reads again, now or when the
// form closes.
export function ringIdeaPanel(): void {
    rings?.ring();
}

// Gives the panel to something other than the open idea, once
// no dialog of that idea's is open in it.
export function leaveIdea(leave: () => void): void {
    rings?.paint(leave);
}

export async function openIdea(id: string): Promise<void> {
    const panel = panelEl;
    const reader = rings;
    if (panel === null || reader === null) {
        throw new Error('ideas: an idea opened before the panel');
    }
    ideaId = id;
    state = null;
    const next = createElement('div');
    // The id names this load's phases in the page's
    // measurements.
    next.id = 'idea-panel-content';
    host = next;
    repaintPanel(panel, () => panel.replaceChildren(next));
    // An idea opens at its top, wherever the panel's own
    // scroll left the last one.
    panel.scrollTop = 0;
    const ctx = sessionContext();
    await reader.reading(() => loadInto({
        container: next,
        skeleton: buildSkeleton('detail', 1),
        fetch: () => getIdea(ctx, id),
        retry: () => void openIdea(id),
        onData: view => {
            if (host !== next) return;
            state = { kind: 'reading', view };
            buildPresenter().renderShell(next);
        },
    }));
}

// The open idea, read again and painted over in place.
export async function reloadIdea(): Promise<void> {
    const id = ideaId;
    const at = host;
    const panel = panelEl;
    if (
        id === null || at === null || panel === null
        || state === null
    ) return;
    const fresh = await getIdea(sessionContext(), id);
    if (host !== at || !rings?.mayTake()) return;
    state = { kind: 'reading', view: fresh };
    rings.paint(() => {
        // Another idea opened while this paint waited.
        if (host !== at) return;
        repaintInPlace(
            panel, () => buildPresenter().renderUpdate(at),
        );
    });
}

// The form closes: the idea as last read shows again, and a
// change that rang meanwhile is read now.
function closeForm(view: IdeaWithSubmission): void {
    state = { kind: 'reading', view };
    rerender();
    rings?.release();
}

// Whether the transition landed. The idea stays open in its
// new state: the list and the panel repaint from the change
// notice the write sends.
async function transitionIdea(
    held: HttpMessage<IdeaEntity>,
    toState: IdeaTransition,
): Promise<boolean> {
    const ctx = sessionContext();
    const cfg = TRANSITION_CONFIG[toState]!;
    try {
        await postIdeaStateChange(
            ctx, held, toState,
        );
    } catch (err) {
        reportFault(ctx, cfg.failureToast, err);
        // Read again, so the next try names the newest head.
        ringIdeaPanel();
        return false;
    }
    showToast(
        cfg.successToast,
        cfg.successVariant,
    );
    return true;
}

function buildPresenter():
    IdeaPresenter | IdeaEditPresenter
{
    if (state === null) {
        throw new Error(
            'state not initialized',
        );
    }
    const v = state.view;
    return state.kind === 'reading'
        ? new IdeaPresenter(v.idea, v.submission)
        : new IdeaEditPresenter(
            v.idea, state.draft, v.submission,
        );
}

function rerender(): void {
    const at = host;
    if (!at || !panelEl) return;
    repaintPanel(panelEl, () => {
        buildPresenter().renderUpdate(at);
    });
}

function onClick(
    e: MouseEvent,
): void {
    const target = e.target as Element | null;
    if (!target) return;

    if (handleDialogClick(target, e)) {
        return;
    }
    if (handleIdeaActions(target)) {
        return;
    }
}

function handleIdeaActions(
    target: Element,
): boolean {
    if (!state) return false;
    const actionEl = target.closest(
        '[data-idea-action]',
    );
    const action = actionEl?.getAttribute(
        'data-idea-action',
    );
    if (!action) return false;
    const id = state.view.idea.idForLink();
    switch (action) {
        case 'edit':
            if (state.kind !== 'reading') {
                return true;
            }
            state = {
                kind: 'editing',
                view: state.view,
                draft: ideaDraftFromIdea(
                    state.view.idea,
                ),
            };
            rerender();
            return true;
        case 'cancel':
            if (state.kind !== 'editing') {
                return true;
            }
            closeForm(state.view);
            return true;
        case 'save':
            void handleSave();
            return true;
        case 'convert':
            navigateTo('idea-convert', { ideaId: id });
            return true;
        case 'submit-review':
            void transitionIdea(
                state.view.idea.message, 'in_review',
            );
            return true;
        case 'approve':
            void transitionIdea(
                state.view.idea.message, 'approved',
            );
            return true;
        case 'archive-confirm':
            closeDialog('idea-archive');
            void transitionIdea(
                state.view.idea.message, 'archived',
            );
            return true;
        case 'send-back-confirm':
            void handleSendBackConfirm(
                state.view.idea.message,
                actionEl?.closest('dialog') ?? null,
            );
            return true;
        default:
            return false;
    }
}

let sendingBack = false;

// The dialog closes once the idea is sent back: a refusal
// leaves it open with the reason typed in it.
async function handleSendBackConfirm(
    held: HttpMessage<IdeaEntity>,
    dialog: HTMLDialogElement | null,
): Promise<void> {
    if (sendingBack) return;
    sendingBack = true;
    try {
        if (await transitionIdea(held, 'sent_back')) {
            dialog?.close();
        }
    } finally {
        sendingBack = false;
    }
}

function onInput(
    e: Event,
): void {
    if (!state || state.kind !== 'editing') {
        return;
    }
    const target = e.target;
    if (!isFormField(target)) return;
    const field = target.getAttribute(
        'data-idea-field',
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
    if (e.key !== 'Escape' || isDialogOpen()) return;
    if (!state || state.kind !== 'editing') {
        return;
    }
    e.preventDefault();
    closeForm(state.view);
}

async function handleSave(): Promise<void> {
    if (!state || state.kind !== 'editing') {
        return;
    }
    const at = host;
    const patch = ideaPatchFromDraft(
        state.draft,
    );
    const held = state.view.idea.message;
    const ctx = sessionContext();
    // A save finishes an idea whose submission write was
    // lost, naming its creator. That submission is right
    // whatever the edit does, so it lands first.
    if (state.view.submission.kind === 'missing') {
        try {
            await putIdeaGenesisSubmission(
                ctx, held.body().toValue().id,
            );
        } catch (err) {
            reportFault(
                ctx, 'Failed to record idea submission', err,
            );
            return;
        }
    }
    let saved: HttpMessage<IdeaEntity>;
    // Inside the reader: a read sent before the save, which
    // could land after it, is dropped and read again.
    try {
        saved = await rings!.reading(() => putIdea(ctx, held, {
            ...documentFieldsOf(held),
            ...trimStrings(patch),
        }));
    } catch (err) {
        log.error(
            'putIdea failed', 'ideas', err,
        );
        showToast(
            'Failed to save idea', 'error',
        );
        return;
    }
    showToast('Idea saved', 'success');
    // The panel goes on holding this idea, so its next write
    // latches the head this save made. It returns to reading;
    // the change notice the save sent reads the idea again,
    // with any submission the save recorded.
    if (!state || host !== at) return;
    closeForm({ ...state.view, idea: ideaOf(saved) });
}
