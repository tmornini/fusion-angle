import {
    createElement,
    isFormField,
    $required,
} from '../app/dom.ts';
import { setHtml } from '../app/safe-html.ts';
import { repaintInPlace, repaintPanel } from
    '../app/card-picker.ts';
import { RingReader } from '../app/ring-reader.ts';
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
    changedFields, contactFailedWords, profileFailedWords,
} from '../app/human-save-words.ts';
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
    holdsOpenDialog,
    isDialogOpen,
} from '../app/dialog.ts';
import {
    RequestError,
    HTTP_NOT_FOUND,
    HTTP_GONE,
} from '../../shared/http-errors.ts';
import {
    deleteMemberPii,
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
    activeOrganization,
    type RequestContext,
} from '../../client/index.ts';
import { projectClaimRolesForOrganization } from
    '../../api/authorization.ts';
import { subscribeToAny } from '../../client/channels.ts';
import { sessionContext } from '../app/client.ts';
import {
    HumanMember,
    AIMember,
    ServiceMember,
    type AIAgentEntity,
    type MemberId,
    type MemberPiiBody,
    type MembershipProfileEntity,
    type ServiceEntity,
} from '../../shared/types.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';

// A human member holds the latches its profile save and its
// member PII save send: each the read it was formed from, or
// the head the page's own save last landed.
type HumanState =
    | {
        kind: 'reading';
        variant: 'human';
        member: HumanMember;
        profileLatch: Latch;
        piiLatch: Latch;
    }
    | {
        kind: 'editing';
        variant: 'human';
        member: HumanMember;
        profileLatch: Latch;
        piiLatch: Latch;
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
let rings: RingReader | null = null;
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
    const at = pageContainer;
    if (!at) return;
    repaintInPlace(
        requirePanel(), () => buildPresenter().renderUpdate(at),
    );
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

// The member, then its seats. An absent member answers
// null.
export async function loadMemberDetail(
    ctx: RequestContext,
    memberId: string,
): Promise<MemberDetailLoad | null> {
    const read = await loadMemberByEitherKind(ctx, memberId);
    if (read === null) return null;
    return withSeats(ctx, read);
}

// For a human alone, the organization's admin seats. An AI
// or a service cannot hold one, so its seats are the empty
// list, unread (member-detail-cleanup design, Decision 8).
async function withSeats(
    ctx: RequestContext,
    read: MemberRead,
): Promise<MemberDetailLoad> {
    const adminSeatIds = 'profileLatch' in read
        ? await getAdminSeatIds(ctx)
        : [];
    return { read, adminSeatIds };
}

// Whether the viewer is an organization admin. The roles are
// the token's, projected onto the active organization: the
// server reads the same roles from the same token, so the
// page and the gate judge one viewer.
function viewerIsOrganizationAdmin(ctx: RequestContext): boolean {
    return projectClaimRolesForOrganization(
        ctx.identity.roles,
        activeOrganization(ctx),
    ).includes('admin');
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
    bindStableListeners(panel, signal);
    const reader = new RingReader({
        holdsRead: memberIsEditing,
        holdsPaint: () => holdsOpenDialog(panel),
        reread: reloadMember,
        closes: document,
    }, signal);
    rings = reader;
    subscribeToAny([
        subscribeHumanMemberChanges,
        subscribeAIMemberChanges,
        subscribeServiceMemberChanges,
    ], () => reader.ring());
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
    const ctx = sessionContext();
    await rings?.reading(() => repaintPanel(panel, () => loadInto({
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
                viewerIsOrganizationAdmin(ctx),
            );
            state = reduceSave(load.read);
            buildPresenter().renderShell(next);
        },
    })));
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
            piiLatch: fresh.piiLatch,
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

// A member PII save that landed, the twin of a profile
// save: the page holds the head it wrote, in either mode,
// so the next save replaces that head and Cancel shows what
// is stored. The draft stays.
export function reduceMemberPiiSave(
    current: PageState,
    saved: HttpMessage<MemberPiiBody>,
): PageState {
    if (current.variant !== 'human') return current;
    return {
        ...current,
        member: new HumanMember(
            seatedHumanParent(current.member.idForLink()),
            current.member.profile(),
            { present: true, ...saved.body().toValue() },
            current.member.membership,
        ),
        piiLatch: [saved],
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

// The open member, read again and painted over in place.
async function reloadMember(): Promise<void> {
    const id = memberId;
    const container = pageContainer;
    if (!container || !state || id === null) return;
    const ctx = sessionContext();
    const load = await loadMemberDetail(ctx, id);
    // Another member opened while this one was read.
    if (pageContainer !== container || !state) return;
    if (load === null || !rings?.mayTake()) return;
    removal = seatRemovalOf(
        load.adminSeatIds, id, ctx.identity.id,
        viewerIsOrganizationAdmin(ctx),
    );
    state = reduceRefresh(state, load.read);
    rings.paint(() => {
        // Another member opened while this paint waited.
        if (pageContainer === container) rerender();
    });
}

// A save's request failed, so the page may hold a head that
// is no longer stored and is owed a read: an open form
// stays, and closing it reads again.
function reportSaveFault(
    ctx: RequestContext,
    container: HTMLElement | null,
    title: string,
    err: unknown,
    words?: string,
): void {
    reportFault(ctx, title, err, words);
    // Another member opened while this one saved.
    if (pageContainer === container) rings?.ring();
}

// A save's reload closes its form on what is stored now,
// the seats too: it pays a ring heard while the form was
// open, which may have been theirs.
async function showSaved(
    ctx: RequestContext,
    container: HTMLElement | null,
    failure: string,
    read: () => Promise<MemberRead>,
): Promise<void> {
    await rings?.reading(async () => {
        let fresh: MemberDetailLoad;
        try {
            fresh = await withSeats(ctx, await read());
        } catch (err) {
            reportSaveFault(ctx, container, failure, err);
            return;
        }
        // Another member opened while this one saved.
        if (pageContainer !== container) return;
        removal = seatRemovalOf(
            fresh.adminSeatIds,
            fresh.read.member.idForLink(),
            ctx.identity.id,
            viewerIsOrganizationAdmin(ctx),
        );
        state = reduceSave(fresh.read);
        rerender();
    });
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
    if (action === 'confirm-remove-details') {
        closeDialog('confirm-remove-details');
        void performRemoveDetails();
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
            piiLatch: state.piiLatch,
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
    rings?.release();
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
        // Read again, so the next try names the newest head.
        rings?.ring();
        return;
    }
    showToast('Member removed', 'success');
    navigateTo('members');
}

// The seat's member PII goes, and the seat stays: the panel
// and the list read again on the change it rings. The
// affordance is drawn only where member PII stands, and a
// dialog open in the panel holds the paint and not the read,
// so a create latch at the confirm is a removal that landed
// under it: the panel shows that read as the confirm closes.
async function performRemoveDetails(): Promise<void> {
    if (
        !state
        || state.kind !== 'reading'
        || state.variant !== 'human'
    ) {
        return;
    }
    const latch = state.piiLatch;
    if (latch === 'creates') {
        showToast('Details removed', 'success');
        return;
    }
    const id = state.member.idForLink();
    const ctx = sessionContext();
    try {
        await deleteMemberPii(ctx, id, latch);
    } catch (err) {
        reportFault(ctx, 'Failed to remove details', err);
        // Read again, so the next try names the newest head.
        rings?.ring();
        return;
    }
    showToast('Details removed', 'success');
}

// How the log names either half of a person's save that
// failed; the toast says which half.
const SAVE_FAILED = 'Failed to save member';

async function saveHumanMember(
    s: Extract<
        HumanState,
        { kind: 'editing' }
    >,
): Promise<void> {
    const container = pageContainer;
    const memberId = s.member.idForLink();
    const ctx = sessionContext();
    const patch = trimStrings(
        humanMemberPatchFromDraft(s.draft),
    );
    const {
        name, email, phone, bio, ...detailPatch
    } = patch;
    const changed = changedFields(patch, s.member);
    let saved;
    try {
        saved = await putMembershipProfile(
            ctx, memberId,
            { latch: s.profileLatch, body: detailPatch },
        );
    } catch (err) {
        reportSaveFault(
            ctx, container, SAVE_FAILED, err,
            profileFailedWords(err),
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
        if (state.kind === 'reading') rerender();
    }
    // A save that changes none of them sends one write.
    if (changed.contact.length > 0) {
        let savedPii;
        try {
            savedPii = await putMemberPii(ctx, memberId, {
                latch: s.piiLatch,
                body: { name, email, phone, bio },
            });
        } catch (err) {
            reportSaveFault(
                ctx, container, SAVE_FAILED, err,
                contactFailedWords(changed, err),
            );
            return;
        }
        // The page holds this head too before the reload:
        // a reload that fails leaves a retry its own head
        // to replace.
        if (pageContainer === container) {
            if (state === null) {
                throw new Error('state not initialized');
            }
            state = reduceMemberPiiSave(state, savedPii);
            if (state.kind === 'reading') rerender();
        }
    }
    showToast('Member saved', 'success');
    await showSaved(
        ctx, container, 'Failed to reload member',
        async () => {
            const fresh = await getHumanMember(ctx, memberId);
            if (fresh === null) {
                throw new Error(
                    'the member read returned nothing',
                );
            }
            return fresh;
        },
    );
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
        if (state.kind === 'reading') rerender();
    }
    showToast(
        'AI member saved', 'success',
    );
    await showSaved(
        ctx, container, 'Failed to reload AI member',
        () => getAIMember(ctx, memberId),
    );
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
        if (state.kind === 'reading') rerender();
    }
    showToast(
        'Service member saved', 'success',
    );
    await showSaved(
        ctx, container, 'Failed to reload service member',
        () => getServiceMember(ctx, memberId),
    );
}
