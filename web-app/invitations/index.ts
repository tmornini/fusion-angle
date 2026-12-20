import { $required } from '../app/dom.ts';
import { showToast } from '../app/toast.ts';
import { createPageAbort } from '../app/page-lifecycle.ts';
import {
    extractErrorMessage, refusalWordOf,
} from '../app/error-helpers.ts';
import {
    buildSkeleton, loadInto,
} from '../app/loading-states.ts';
import { log } from '../app/logger.ts';
import {
    getInvitationInviter,
    getInvitationOrganization,
    getInvitations,
    getIdentityPii,
    InvitationChangedError,
    invitationIsExpired,
    omitExpiredPending,
    postInvitationAcceptance,
    postInvitationDecline,
    subscribeInvitationChanges,
    type InvitationView,
    type RequestContext,
} from '../../client/index.ts';
import {
    HTTP_BAD_REQUEST, HTTP_GONE, HTTP_NOT_FOUND, RequestError,
} from '../../shared/http-errors.ts';
import type { HttpMessage } from '../../shared/http-message/http-message.ts';
import {
    nowUtc, type Id, type MemberPiiBody,
} from '../../shared/types.ts';
import { PERSON_NAME_REFUSED } from '../../shared/text-rules.ts';
import { sessionContext } from '../app/client.ts';
import {
    acceptFieldNamed,
    acceptFieldOf,
    InvitationListPresenter,
    refusedRow,
    type AcceptField,
    type AcceptForm,
    type InviteeRow,
} from '../app/presenters/index.ts';

const { signal } = createPageAbort();

const INVITATION_CHANGED_NOTICE =
    'This invitation changed — your answer did not land';

// The accept form as the page holds it: whether it may send
// is acceptInFlight's to say.
type HeldForm = Omit<AcceptForm, 'sending'>;

let listEl: HTMLElement | null = null;
let invitations: InviteeRow[] = [];
// The accept form open on one invitation's card, or none.
let form: HeldForm | undefined;
// Whether an accept is in flight.
let inFlight = false;
// The invitation whose Accept was pressed last while its fill
// is read, or none: only its fill opens the form.
let opening: Id | undefined;

// While any accept is in flight, no form sends: the open
// form's submit is drawn disabled, and a submit sends
// nothing.
function acceptInFlight(): boolean {
    return inFlight;
}

// A 404 is an offer that ended or expired after the list
// was read, or an inviter who has no details at all; a 410
// is an inviter who removed theirs. Either leaves the row
// without that name, and so does an empty one; any other
// failure surfaces.
async function nameOrAbsent(
    read: Promise<HttpMessage<{ readonly name: string }>>,
): Promise<string | undefined> {
    let message: HttpMessage<{ readonly name: string }>;
    try {
        message = await read;
    } catch (err) {
        if (err instanceof RequestError
            && (err.status === HTTP_NOT_FOUND
                || err.status === HTTP_GONE)) {
            return undefined;
        }
        throw err;
    }
    const { name } = message.body().toValue();
    return name === '' ? undefined : name;
}

// The card paints once, with both names.
export async function readInviteeRows(
    ctx: RequestContext,
): Promise<InviteeRow[]> {
    const views = await getInvitations(ctx, 'pending');
    return Promise.all(views.map(async (view) => {
        const [organizationName, inviterName] = await Promise.all([
            nameOrAbsent(getInvitationOrganization(ctx, view.id)),
            nameOrAbsent(getInvitationInviter(ctx, view.id)),
        ]);
        return {
            ...view,
            ...(organizationName !== undefined ? { organizationName } : {}),
            ...(inviterName !== undefined ? { inviterName } : {}),
        };
    }));
}

export async function init(): Promise<void> {
    const container = $required(
        '#invitations-list', document,
    );
    listEl = container;
    await loadInto({
        container,
        skeleton: buildSkeleton('table', 3),
        fetch: () => readInviteeRows(sessionContext()),
        retry: init,
        onData: loaded => {
            invitations = loaded;
            rerender();
            container.addEventListener(
                'click', onListClick, { signal });
            container.addEventListener(
                'input', onFormInput, { signal });
            container.addEventListener(
                'submit', onFormSubmit, { signal });
            subscribeInvitationChanges(
                () => void refresh(),
            );
        },
    });
}

// The list repaints with the form it holds, its submit
// disabled while any accept is in flight. A form whose
// invitation the list no longer shows (a revocation, an
// expiry) closes with its row. A field that held focus keeps
// it across the repaint.
function rerender(): void {
    if (!listEl) return;
    const open = form;
    if (
        open !== undefined
        && !omitExpiredPending(invitations, nowUtc())
            .some(inv => inv.id === open.id)
    ) {
        form = undefined;
    }
    const held = focusedId();
    const drawn = form === undefined
        ? undefined
        : { ...form, sending: acceptInFlight() };
    new InvitationListPresenter(invitations, drawn).render(listEl);
    if (held !== undefined) document.getElementById(held)?.focus();
}

// The id of the list's control that holds focus, or
// undefined.
function focusedId(): string | undefined {
    const active = document.activeElement;
    return active instanceof HTMLElement
        && active.id !== ''
        && listEl !== null
        && listEl.contains(active)
        ? active.id
        : undefined;
}

function focusIn(selector: string): void {
    listEl?.querySelector<HTMLElement>(selector)?.focus();
}

async function refresh(): Promise<void> {
    if (!listEl) return;
    invitations = await readInviteeRows(sessionContext());
    rerender();
}

// The accept's fill: the person's own identity PII, or four
// empty keys where they hold none.
async function acceptFillOf(
    ctx: RequestContext,
): Promise<MemberPiiBody> {
    const pii = await getIdentityPii(ctx, ctx.identity.id, 'held');
    if (pii.deleted) {
        return { name: '', email: '', phone: '', bio: '' };
    }
    const { name, email, phone, bio } = pii;
    return { name, email, phone, bio };
}

async function onListClick(e: MouseEvent): Promise<void> {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest('[data-invitation-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-invitation-action');
    const id = target
        .closest('[data-invitation-id]')
        ?.getAttribute('data-invitation-id');
    if (!id) return;
    const invitation = invitations.find(
        inv => inv.id === id,
    );
    if (invitation === undefined) return;
    if (action === 'cancel-accept') {
        opening = undefined;
        form = undefined;
        rerender();
        focusIn(
            `[data-invitation-id="${CSS.escape(id)}"]`
                + ' [data-invitation-action="accept"]',
        );
        return;
    }
    try {
        if (action === 'accept') {
            if (refusedAsExpired(invitation)) return;
            opening = id;
            const fields = await acceptFillOf(sessionContext());
            // A fill that answers after a later press, or a
            // Cancel, opens nothing.
            if (opening !== id) return;
            opening = undefined;
            form = { id, fields, refusals: {} };
            rerender();
            focusIn('#accept-name');
            return;
        } else if (action === 'decline') {
            await postInvitationDecline(
                sessionContext(), invitation,
            );
            showToast('Invitation declined', 'success');
        } else {
            return;
        }
    } catch (err) {
        if (err instanceof InvitationChangedError) {
            repaintChanged(err.current);
            return;
        }
        log.error(
            'invitation action failed', 'invitations', err);
        showToast(
            'Failed: ' + extractErrorMessage(err), 'error');
    }
    // The list re-renders via the change subscription the post*
    // adapters notify — no explicit refresh, no double read.
}

// An invitation past its expiry says so and repaints: the
// list drops its row, and a form open on it closes with it.
function refusedAsExpired(invitation: InvitationView): boolean {
    if (!invitationIsExpired(invitation, nowUtc())) return false;
    showToast(
        'the invitation expired at ' + invitation.expiresAt,
        'error',
    );
    rerender();
    return true;
}

// What is typed is held, not repainted, so the field keeps its
// caret; a repaint draws what the form holds.
function onFormInput(e: Event): void {
    const target = e.target;
    if (
        !(target instanceof HTMLInputElement)
        && !(target instanceof HTMLTextAreaElement)
    ) return;
    const field = acceptFieldNamed(target.dataset.acceptField);
    if (field === undefined || form === undefined) return;
    form = {
        ...form,
        fields: { ...form.fields, [field]: target.value },
    };
}

// The form open on this invitation, marked with one refusal,
// repainted, and its field focused. A form closed or replaced
// meanwhile stays as it is.
function refuseField(
    id: string,
    field: AcceptField,
    words: string,
): void {
    if (form === undefined || form.id !== id) return;
    form = { ...form, refusals: { [field]: words } };
    rerender();
    focusIn('#accept-' + field);
}

// A 400 whose words are a field's refusal: that field and the
// words, or undefined for any other answer.
function fieldRefusedBy(
    err: unknown,
): { readonly field: AcceptField; readonly words: string } | undefined {
    if (
        !(err instanceof RequestError)
        || err.status !== HTTP_BAD_REQUEST
    ) return undefined;
    const words = refusalWordOf(err);
    if (words === undefined) return undefined;
    const field = acceptFieldOf(words);
    return field === undefined ? undefined : { field, words };
}

// Accept invitation sends what the form holds, one accept at
// a time: a submit while one is in flight sends nothing. An
// empty name is refused here and sends nothing; the API
// judges the rest, and its refusal of a field shows under
// that field. Whatever answers, the list repaints with its
// submit enabled. The submit, drawn disabled while its accept
// is in flight, cannot hold focus; where focus falls to the
// document and the form that sent still stands, it returns to
// the control that held it when the send began.
async function onFormSubmit(e: SubmitEvent): Promise<void> {
    const target = e.target;
    if (
        !(target instanceof HTMLFormElement)
        || !target.hasAttribute('data-accept-form')
    ) return;
    e.preventDefault();
    if (acceptInFlight()) return;
    const open = form;
    if (open === undefined) return;
    const invitation = invitations.find(inv => inv.id === open.id);
    if (invitation === undefined) return;
    if (open.fields.name.trim() === '') {
        refuseField(open.id, 'name', PERSON_NAME_REFUSED);
        return;
    }
    if (refusedAsExpired(invitation)) return;
    const sentFrom = focusedId();
    inFlight = true;
    rerender();
    try {
        await sendAccept(open, invitation);
    } finally {
        inFlight = false;
        rerender();
        if (
            sentFrom !== undefined
            && form?.id === open.id
            && document.activeElement === document.body
        ) {
            document.getElementById(sentFrom)?.focus();
        }
    }
}

// The accept's PUT and what its answer shows.
async function sendAccept(
    open: HeldForm,
    invitation: InvitationView,
): Promise<void> {
    try {
        await postInvitationAcceptance(
            sessionContext(), invitation, open.fields,
        );
    } catch (err) {
        if (err instanceof InvitationChangedError) {
            closeForm(open.id);
            repaintChanged(err.current);
            return;
        }
        const refused = fieldRefusedBy(err);
        if (refused !== undefined) {
            refuseField(open.id, refused.field, refused.words);
            return;
        }
        log.error('invitation accept failed', 'invitations', err);
        showToast('Failed: ' + extractErrorMessage(err), 'error');
        return;
    }
    closeForm(open.id);
    showToast('Invitation accepted', 'success');
}

// The form that sent closes; one opened on another
// invitation meanwhile stays.
function closeForm(id: string): void {
    if (form !== undefined && form.id === id) form = undefined;
}

// A refused answer repaints its row as it now stands —
// revoked, declined, or pending at a fresh tag — in
// place. The pending-only list drops it on the next
// read.
function repaintChanged(current: InvitationView): void {
    invitations = invitations.map(
        inv => inv.id === current.id ? refusedRow(inv, current) : inv,
    );
    rerender();
    showToast(INVITATION_CHANGED_NOTICE, 'warning');
}
