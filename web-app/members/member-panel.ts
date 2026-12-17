import {
    createElement,
    isFormField,
    $required,
} from '../app/dom.ts';
import { setHtml } from '../app/safe-html.ts';
import { repaintPanel } from '../app/card-picker.ts';
import {
    HumanMemberDetailPresenter,
    HumanMemberDetailEditPresenter,
    humanMemberDraftFromMember,
    humanMemberPatchFromDraft,
    isHumanMemberFieldKey,
    type HumanMemberDraftFields,
    AIMemberDetailPresenter,
    AIMemberDetailEditPresenter,
    aiMemberDraftFromMember,
    aiMemberPatchFromDraft,
    isAIMemberFieldKey,
    type AIMemberDraftFields,
    ServiceMemberDetailPresenter,
    ServiceMemberDetailEditPresenter,
    serviceMemberDraftFromMember,
    serviceMemberPatchFromDraft,
    isServiceMemberFieldKey,
    type ServiceMemberDraftFields,
    seatRemovalOf, type SeatRemoval,
} from '../app/presenters/index.ts';
import { showToast } from '../app/toast.ts';
import { bindPageListeners } from '../app/page-lifecycle.ts';
import { reportFault } from '../app/error-helpers.ts';
import {
    buildSkeleton,
    loadInto,
    buildErrorState,
} from '../app/loading-states.ts';
import { navigateTo } from '../app/navigation.ts';
import { trimStrings } from '../app/format.ts';
import {
    closeDialog,
    handleDialogClick,
    isDialogOpen,
} from '../app/dialog.ts';
import {
    RequestError,
    HTTP_NOT_FOUND,
    HTTP_GONE,
} from '../../shared/http-errors.ts';
import {
    getHumanMember,
    putMemberPii,
    putMembershipProfile,
    seatedHumanParent,
    type HumanMemberDetail,
    type Latch,
    subscribeHumanMemberChanges,
    aiMemberOf,
    getAIMember,
    putAIMember,
    type AIMemberDetail,
    subscribeAIMemberChanges,
    getServiceMember,
    putServiceMember,
    type ServiceMemberDetail,
    subscribeServiceMemberChanges,
    getAdminSeatIds,
    postMembershipRemoval,
    type RequestContext,
} from '../../client/index.ts';
import { subscribeToAny } from '../../client/channels.ts';
import { sessionContext } from '../app/client.ts';
import {
    HumanMember,
    AIMember,
    ServiceMember,
    type AIAgentEntity,
    type MemberId,
    type MemberPii,
    type IdentityPiiEntity,
    type MembershipProfileEntity,
    type ServiceEntity,
} from '../../shared/types.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';

// A human member holds the latch its profile save sends:
// the read it was formed from, or the head the page's own
// save last landed.
type HumanState =
    | {
        kind: 'reading';
        variant: 'human';
        member: HumanMember;
        profileLatch: Latch;
    }
    | {
        kind: 'editing';
        variant: 'human';
        member: HumanMember;
        profileLatch: Latch;
        draft: HumanMemberDraftFields;
    };

// An AI or service member holds the document its save
// latches: the read it was formed from, or the head the
// page's own save last landed.
type AIState =
    | {
        kind: 'reading';
        variant: 'ai';
        member: AIMember;
        document: HttpMessage<AIAgentEntity>;
    }
    | {
        kind: 'editing';
        variant: 'ai';
        member: AIMember;
        document: HttpMessage<AIAgentEntity>;
        draft: AIMemberDraftFields;
    };

type ServiceState =
    | {
        kind: 'reading';
        variant: 'service';
        member: ServiceMember;
        document: HttpMessage<ServiceEntity>;
    }
    | {
        kind: 'editing';
        variant: 'service';
        member: ServiceMember;
        document: HttpMessage<ServiceEntity>;
        draft: ServiceMemberDraftFields;
    };

type PageState = HumanState | AIState | ServiceState;

// A member as the page reads one: a human with its profile
// latch, or an AI or service member with its document.
type MemberRead =
    | HumanMemberDetail
    | AIMemberDetail
    | ServiceMemberDetail;

let state: PageState | null = null;
let pageContainer: HTMLElement | null = null;
let removal: SeatRemoval | null = null;
// Each read of the member takes a ticket as it is sent, and
// lands only if no read sent after it has landed: a bell's
// read sent before the page's own write never replaces the
// save's reload, or a later bell's read. A refresh that edit
// mode ignores lands nothing.
let readsSent = 0;
let readLanded = 0;
// A read the edit form ignored, or a save that failed,
// left the member stale: the form stays, and closing it
// reads the member again.
let stale = false;
let panelEl: HTMLElement | null = null;
let memberId: string | null = null;

function requirePanel(): HTMLElement {
    if (panelEl === null) {
        throw new Error('member panel not initialized');
    }
    return panelEl;
}

function removalOf(): SeatRemoval {
    if (removal === null) {
        throw new Error('seat removal not resolved');
    }
    return removal;
}

function buildPresenter():
    | HumanMemberDetailPresenter
    | HumanMemberDetailEditPresenter
    | AIMemberDetailPresenter
    | AIMemberDetailEditPresenter
    | ServiceMemberDetailPresenter
    | ServiceMemberDetailEditPresenter
{
    if (state === null) {
        throw new Error(
            'state not initialized',
        );
    }
    if (state.variant === 'human') {
        return state.kind === 'reading'
            ? new HumanMemberDetailPresenter(
                state.member, removalOf(),
            )
            : new HumanMemberDetailEditPresenter(
                state.member, state.draft,
            );
    }
    if (state.variant === 'ai') {
        return state.kind === 'reading'
            ? new AIMemberDetailPresenter(
                state.member, removalOf(),
            )
            : new AIMemberDetailEditPresenter(
                state.member, state.draft,
            );
    }
    return state.kind === 'reading'
        ? new ServiceMemberDetailPresenter(
            state.member, removalOf(),
        )
        : new ServiceMemberDetailEditPresenter(
            state.member, state.draft,
        );
}

function rerender(): void {
    if (!pageContainer) return;
    buildPresenter()
        .renderUpdate(pageContainer);
}

// Try human, then AI, then service. A null human read, a
// 404, or a 410 on any kind is expected absence for that
// kind: a removed membership is not a member, as a
// never-seated one is not. Only absence on every kind is
// genuine not-found (return null → caller redirects). Any
// other status is a real fault and must surface — never
// collapse into the silent redirect that absence uses.
export function isAbsentMember(err: unknown): boolean {
    if (err === null) return true;
    return err instanceof RequestError
        && (err.status === HTTP_NOT_FOUND
            || err.status === HTTP_GONE);
}

async function loadMemberByEitherKind(
    ctx: RequestContext,
    memberId: string,
): Promise<MemberRead | null> {
    try {
        const human = await getHumanMember(
            ctx, memberId,
        );
        if (!isAbsentMember(human)) return human;
    } catch (errHuman) {
        if (!isAbsentMember(errHuman)) {
            throw errHuman;
        }
    }
    try {
        return await getAIMember(
            ctx, memberId,
        );
    } catch (errAi) {
        if (!isAbsentMember(errAi)) {
            throw errAi;
        }
    }
    try {
        return await getServiceMember(
            ctx, memberId,
        );
    } catch (errService) {
        if (isAbsentMember(errService)) {
            return null;
        }
        throw errService;
    }
}

export type MemberDetailLoad = {
    readonly read: MemberRead;
    readonly adminSeatIds: readonly MemberId[];
};

// The member, then, for a human alone, the organization's
// admin seats. An AI or a service cannot hold one, so its
// seats are the empty list, unread (member-detail-cleanup
// design, Decision 8). An absent member answers null.
export async function loadMemberDetail(
    ctx: RequestContext,
    memberId: string,
): Promise<MemberDetailLoad | null> {
    const read = await loadMemberByEitherKind(ctx, memberId);
    if (read === null) return null;
    const adminSeatIds = 'profileLatch' in read
        ? await getAdminSeatIds(ctx)
        : [];
    return { read, adminSeatIds };
}

// The events are bound once, to the panel no repaint
// replaces.
export function initMemberPanel(
    panel: HTMLElement, signal: AbortSignal,
): void {
    panelEl = panel;
    pageContainer = null;
    memberId = null;
    state = null;
    stale = false;
    bindStableListeners(panel, signal);
    subscribeToAny([
        subscribeHumanMemberChanges,
        subscribeAIMemberChanges,
        subscribeServiceMemberChanges,
    ], () => void refresh());
}

export function openMemberId(): string | null {
    return memberId;
}

// Whether a form is open whose typed values opening another
// member would drop.
export function memberIsEditing(): boolean {
    return state?.kind === 'editing';
}

export async function openMember(id: string): Promise<void> {
    const panel = requirePanel();
    memberId = id;
    state = null;
    removal = null;
    const next = createElement('div');
    next.id = 'member-detail-content';
    pageContainer = next;
    repaintPanel(panel, () => panel.replaceChildren(next));
    // A member opens at its top, wherever the panel's own
    // scroll left the last one.
    panel.scrollTop = 0;
    stale = false;
    const ctx = sessionContext();
    await repaintPanel(panel, () => loadInto({
        container: next,
        skeleton: buildSkeleton('detail', 4),
        fetch: () => loadMemberDetail(ctx, id),
        retry: () => openMember(id),
        onData: (load) => {
            // A later pick has opened another member.
            if (pageContainer !== next) return;
            // Removed since the list was drawn: say so, and
            // offer the list as it now stands.
            if (load === null) {
                showMemberGone(next);
                return;
            }
            removal = seatRemovalOf(
                load.adminSeatIds, id, ctx.identity.id,
            );
            state = reduceSave(load.read);
            buildPresenter().renderShell(next);
        },
    }));
}

function showMemberGone(at: HTMLElement): void {
    setHtml(at, buildErrorState(
        'That member is no longer here.', 'Reload the list',
    ));
    $required('[data-retry-btn]', at).addEventListener(
        'click', () => navigateTo('members'),
    );
}

export function reduceSave(
    fresh: MemberRead,
): PageState {
    if ('profileLatch' in fresh) {
        return {
            kind: 'reading',
            variant: 'human',
            member: fresh.member,
            profileLatch: fresh.profileLatch,
        };
    }
    if (fresh.kind === 'ai') {
        return {
            kind: 'reading',
            variant: 'ai',
            member: fresh.member,
            document: fresh.document,
        };
    }
    return {
        kind: 'reading',
        variant: 'service',
        member: fresh.member,
        document: fresh.document,
    };
}

export function reduceRefresh(
    current: PageState,
    fresh: MemberRead | null,
): PageState {
    if (current.kind === 'editing') return current;
    if (fresh === null) return current;
    return reduceSave(fresh);
}

// A profile save that landed: the page holds the head it
// wrote, in read mode or in edit mode, so the next save
// replaces that head and Cancel shows what is stored. The
// draft stays: the person may have typed since the save
// was sent.
export function reduceProfileSave(
    current: PageState,
    saved: HttpMessage<MembershipProfileEntity>,
): PageState {
    if (current.variant !== 'human') return current;
    const { id: _id, ...profile } = saved.body().toValue();
    return {
        ...current,
        member: new HumanMember(
            seatedHumanParent(current.member.idForLink()),
            { present: true, ...profile },
            current.member.pii(),
            current.member.membership,
        ),
        profileLatch: [saved],
    };
}

// A document save that landed, the twin of a profile save:
// the page holds the head it wrote, in either mode, so the
// next save replaces that head. The draft stays.
export function reduceAIMemberSave(
    current: PageState,
    saved: HttpMessage<AIAgentEntity>,
): PageState {
    if (current.variant !== 'ai') return current;
    return {
        ...current,
        member: aiMemberOf(
            saved.body().toValue(), current.member.membership,
        ),
        document: saved,
    };
}

export function reduceServiceMemberSave(
    current: PageState,
    saved: HttpMessage<ServiceEntity>,
): PageState {
    if (current.variant !== 'service') return current;
    return {
        ...current,
        member: new ServiceMember(
            saved.body().toValue(), current.member.membership,
        ),
        document: saved,
    };
}

async function refresh(): Promise<void> {
    const id = memberId;
    const container = pageContainer;
    if (!container || !state || id === null) return;
    const ctx = sessionContext();
    const ticket = ++readsSent;
    const load = await loadMemberDetail(ctx, id);
    // Another member opened while this one was read.
    if (pageContainer !== container || !state) return;
    if (load !== null) {
        removal = seatRemovalOf(
            load.adminSeatIds, id, ctx.identity.id,
        );
    }
    if (ticket > readLanded) {
        const next = reduceRefresh(
            state, load === null ? null : load.read,
        );
        if (next !== state) {
            readLanded = ticket;
            stale = false;
        } else if (state.kind === 'editing') {
            stale = true;
        }
        state = next;
    }
    rerender();
}

// A save's request failed, so the page may hold a head that
// is no longer stored. An open form stays, and Cancel reads
// again; a form Cancel has already closed reads again now.
function reportSaveFault(
    ctx: RequestContext,
    container: HTMLElement | null,
    title: string,
    err: unknown,
): void {
    reportFault(ctx, title, err);
    // Another member opened while this one saved.
    if (pageContainer !== container) return;
    if (state?.kind === 'editing') {
        stale = true;
        return;
    }
    void refresh();
}

function bindStableListeners(
    container: HTMLElement,
    signal: AbortSignal,
): void {
    bindPageListeners(container, {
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
}

function onClick(e: MouseEvent): void {
    const target = e.target as Element | null;
    if (!target) return;

    // The Remove dialog lives inside the container, so its
    // open, cancel, and backdrop clicks arrive here — one
    // voice with every other dialog surface.
    if (handleDialogClick(target, e)) return;

    const actionEl = target.closest(
        '[data-member-action]',
    );
    const action = actionEl?.getAttribute(
        'data-member-action',
    );
    
    if (action === 'edit') {
        beginEdit();
        return;
    }
    if (action === 'cancel') {
        cancelEdit();
        return;
    }
    if (action === 'save') {
        void handleSave();
        return;
    }
    if (action === 'confirm-remove') {
        closeDialog('confirm-remove');
        void performRemove();
        return;
    }

    const chip = target.closest(
        '.strength-chip',
    );
    if (
        chip
        && state
        && state.kind === 'editing'
        && state.variant === 'human'
    ) {
        const name = chip.getAttribute(
            'data-strength',
        );
        if (name) {
            const cur = state.draft.strengths;
            const i = cur.indexOf(name);
            const next = i >= 0
                ? cur.filter(
                    (_, idx) => idx !== i,
                )
                : [...cur, name];
            state = {
                ...state,
                draft: {
                    ...state.draft,
                    strengths: next,
                },
            };
            rerender();
        }
    }
}

function beginEdit(): void {
    if (!state || state.kind !== 'reading') {
        return;
    }
    if (state.variant === 'human') {
        state = {
            kind: 'editing',
            variant: 'human',
            member: state.member,
            profileLatch: state.profileLatch,
            draft: humanMemberDraftFromMember(
                state.member,
            ),
        };
    } else if (state.variant === 'ai') {
        state = {
            kind: 'editing',
            variant: 'ai',
            member: state.member,
            document: state.document,
            draft: aiMemberDraftFromMember(
                state.member,
            ),
        };
    } else {
        state = {
            kind: 'editing',
            variant: 'service',
            member: state.member,
            document: state.document,
            draft: serviceMemberDraftFromMember(
                state.member,
            ),
        };
    }
    rerender();
}

function cancelEdit(): void {
    if (!state || state.kind !== 'editing') {
        return;
    }
    const { draft: _draft, ...held } = state;
    state = { ...held, kind: 'reading' };
    rerender();
    if (stale) {
        stale = false;
        void refresh();
    }
}

function onInput(e: Event): void {
    if (!state || state.kind !== 'editing') {
        return;
    }
    const target = e.target;
    if (!isFormField(target)) return;
    const field = target.getAttribute(
        'data-member-field',
    );
    if (state.variant === 'human') {
        if (!isHumanMemberFieldKey(field)) return;
        state = {
            ...state,
            draft: {
                ...state.draft,
                [field]: target.value,
            },
        };
        return;
    }
    if (state.variant === 'ai') {
        if (!isAIMemberFieldKey(field)) return;
        state = {
            ...state,
            draft: {
                ...state.draft,
                [field]: target.value,
            },
        };
        return;
    }
    if (!isServiceMemberFieldKey(field)) return;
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
    cancelEdit();
}

async function handleSave(): Promise<void> {
    if (!state || state.kind !== 'editing') {
        return;
    }
    if (state.variant === 'human') {
        await saveHumanMember(state);
    } else if (state.variant === 'ai') {
        await saveAIMember(state);
    } else {
        await saveServiceMember(state);
    }
}

async function performRemove(): Promise<void> {
    if (!state) return;
    const ctx = sessionContext();
    try {
        await postMembershipRemoval(ctx, state.member);
    } catch (err) {
        reportFault(ctx, 'Failed to remove member', err);
        return;
    }
    showToast('Member removed', 'success');
    navigateTo('members');
}

// The detail save's dirty check for the PII second hop (Phase
// 10 Task 2, delta 4): compares the draft's three editable
// contact fields — already normalized by the SAME trimStrings
// the save applies — against the member's FETCHED pii. The
// address is frozen, so no draft holds one and putHumanMember
// sends back the held one. A deleted original has no stored
// fields to compare, so it baselines against blank strings —
// the SAME fallback humanMemberDraftFromMember uses to seed
// the draft in the first place, so an untouched deleted
// member never fires a spurious PUT. Returns the pii patch to
// send, or undefined when nothing differs — the detail-only
// save stays ONE hop.
export function humanMemberPiiPatchIfDirty(
    patch: { name: string; phone: string; bio: string },
    original: MemberPii,
): Omit<IdentityPiiEntity, 'id' | 'email'> | undefined {
    const baseline = original.deleted
        ? { name: '', phone: '', bio: '' }
        : original;
    const dirty =
        patch.name !== baseline.name
        || patch.phone !== baseline.phone
        || patch.bio !== baseline.bio;
    return dirty ? { ...patch } : undefined;
}

async function saveHumanMember(
    s: Extract<
        HumanState,
        { kind: 'editing' }
    >,
): Promise<void> {
    const container = pageContainer;
    const memberId = s.member.idForLink();
    const ctx = sessionContext();
    const profile = s.member.profile();
    const patch = trimStrings(
        humanMemberPatchFromDraft(s.draft),
    );
    const {
        name, phone, bio, ...detailPatch
    } = patch;
    // The form edits no dimensions: a replace keeps the ones
    // its read carried, and a create starts with none.
    const nextDetail = {
        ...detailPatch,
        team_dimensions: profile.present
            ? { ...profile.team_dimensions }
            : {},
    };
    const piiPatch = humanMemberPiiPatchIfDirty(
        { name, phone, bio }, s.member.pii(),
    );
    let saved;
    try {
        saved = await putMembershipProfile(
            ctx, memberId,
            { latch: s.profileLatch, body: nextDetail },
        );
    } catch (err) {
        reportSaveFault(
            ctx, container, 'Failed to save member', err,
        );
        return;
    }
    // The page holds the head it landed before the save
    // goes on: a PII hop or a reload that fails leaves a
    // retry its own head to replace.
    // Another member opened while this one saved: the open
    // member holds no head of this one's.
    if (pageContainer === container) {
        if (state === null) {
            throw new Error('state not initialized');
        }
        state = reduceProfileSave(state, saved);
        rerender();
    }
    if (piiPatch !== undefined) {
        try {
            await putMemberPii(
                ctx, memberId,
                { current: s.member.pii(), body: piiPatch },
            );
        } catch (err) {
            reportSaveFault(
                ctx, container, 'Failed to save member', err,
            );
            return;
        }
    }
    showToast('Member saved', 'success');
    const ticket = ++readsSent;
    let fresh;
    try {
        fresh = await getHumanMember(ctx, memberId);
    } catch (err) {
        reportSaveFault(
            ctx, container, 'Failed to reload member', err,
        );
        return;
    }
    if (fresh === null) {
        reportSaveFault(
            ctx, container, 'Failed to reload member',
            new Error('the member read returned nothing'),
        );
        return;
    }
    // Another member opened while this one saved.
    if (pageContainer !== container) return;
    // A later read has landed, which only a page in read
    // mode takes: it is newer than this one.
    if (ticket < readLanded) return;
    readLanded = ticket;
    stale = false;
    state = reduceSave(fresh);
    rerender();
}

async function saveAIMember(
    s: Extract<
        AIState,
        { kind: 'editing' }
    >,
): Promise<void> {
    const container = pageContainer;
    const memberId = s.member.idForLink();
    const ctx = sessionContext();
    let saved;
    try {
        saved = await putAIMember(
            ctx, s.document,
            trimStrings(aiMemberPatchFromDraft(s.draft)),
        );
    } catch (err) {
        reportSaveFault(
            ctx, container, 'Failed to save AI member', err,
        );
        return;
    }
    // The page holds the head it landed before the reload
    // goes on: a reload that fails leaves a retry its own
    // head to replace.
    // Another member opened while this one saved: the open
    // member holds no head of this one's.
    if (pageContainer === container) {
        if (state === null) {
            throw new Error('state not initialized');
        }
        state = reduceAIMemberSave(state, saved);
        rerender();
    }
    showToast(
        'AI member saved', 'success',
    );
    const ticket = ++readsSent;
    let fresh;
    try {
        fresh = await getAIMember(ctx, memberId);
    } catch (err) {
        reportSaveFault(
            ctx, container, 'Failed to reload AI member', err,
        );
        return;
    }
    // Another member opened while this one saved.
    if (pageContainer !== container) return;
    // A later read has landed, which only a page in read
    // mode takes: it is newer than this one.
    if (ticket < readLanded) return;
    readLanded = ticket;
    stale = false;
    state = reduceSave(fresh);
    rerender();
}

async function saveServiceMember(
    s: Extract<
        ServiceState,
        { kind: 'editing' }
    >,
): Promise<void> {
    const container = pageContainer;
    const patch = trimStrings(
        serviceMemberPatchFromDraft(s.draft),
    );
    if (patch.name === '' || patch.description === '') {
        showToast(
            'Name and description are required',
            'error',
        );
        return;
    }
    const memberId = s.member.idForLink();
    const ctx = sessionContext();
    let saved;
    try {
        saved = await putServiceMember(
            ctx, s.document, patch,
        );
    } catch (err) {
        reportSaveFault(
            ctx, container, 'Failed to save service member', err,
        );
        return;
    }
    // The page holds the head it landed before the reload
    // goes on: a reload that fails leaves a retry its own
    // head to replace.
    // Another member opened while this one saved: the open
    // member holds no head of this one's.
    if (pageContainer === container) {
        if (state === null) {
            throw new Error('state not initialized');
        }
        state = reduceServiceMemberSave(state, saved);
        rerender();
    }
    showToast(
        'Service member saved', 'success',
    );
    const ticket = ++readsSent;
    let fresh;
    try {
        fresh = await getServiceMember(ctx, memberId);
    } catch (err) {
        reportSaveFault(
            ctx, container,
            'Failed to reload service member', err,
        );
        return;
    }
    // Another member opened while this one saved.
    if (pageContainer !== container) return;
    // A later read has landed, which only a page in read
    // mode takes: it is newer than this one.
    if (ticket < readLanded) return;
    readLanded = ticket;
    stale = false;
    state = reduceSave(fresh);
    rerender();
}
