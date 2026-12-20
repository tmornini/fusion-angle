import {
    html, setHtml, SafeHtml,
} from '../safe-html.ts';
import {
    DISPLAY_ABSENT, formatDate, formatCalendarDate,
    formatDateTime, formatExpiresInDays,
} from '../format.ts';
import { buildPageUrl } from '../navigation.ts';
import {
    INVITATION_STATE_CONFIG,
} from './state-display.ts';
import {
    invitationIsExpired,
    omitExpiredPending,
    type InvitationView,
    type SentInvitation,
} from '../../../client/index.ts';
import {
    type Id,
    type InvitationDelivery,
    type InvitationState,
    type MemberPiiBody,
    nowUtc,
} from '../../../shared/types.ts';
import { ADDRESS_MALFORMED } from '../../../shared/mailbox.ts';
import {
    BIO_REFUSED,
    PERSON_NAME_REFUSED,
    PHONE_REFUSED,
} from '../../../shared/text-rules.ts';
import {
    type IconSize,
    ICON_SIZE,
    iconMail,
    iconXCircle,
} from '../icons.ts';

export type InviteeRow = InvitationView & {
    readonly organizationName?: string;
    readonly inviterName?: string;
};

export function refusedRow(
    row: InviteeRow, current: InvitationView,
): InviteeRow {
    return {
        ...current,
        ...(row.organizationName !== undefined
            ? { organizationName: row.organizationName }
            : {}),
        ...(row.inviterName !== undefined
            ? { inviterName: row.inviterName }
            : {}),
    };
}

function stateBadge(state: InvitationState): SafeHtml {
    const cfg = INVITATION_STATE_CONFIG[state];
    return html`<span class="${
        'badge ' + cfg.className
    }">${cfg.label}</span>`;
}

function inviteeActions(inv: InvitationView): SafeHtml {
    const accept = invitationIsExpired(inv, nowUtc())
        ? html``
        : html`
            <button type="button"
                class="btn btn-primary btn-sm"
                data-invitation-action="accept"
            >Accept</button>`;
    return html`
        <div class="flex items-center gap-2">
            ${accept}
            <button type="button"
                class="btn btn-secondary btn-sm"
                data-invitation-action="decline"
            >Decline</button>
        </div>`;
}

function inviteeDateLine(inv: InvitationView): string {
    const invited = formatDate(inv.invitedAt);
    if (inv.expiresAt === undefined) return invited;
    return invited + ' · '
        + formatExpiresInDays(inv.expiresAt, nowUtc());
}

export type AcceptField = 'name' | 'email' | 'phone' | 'bio';

// The accept form open on one invitation's card: what it
// holds, the server's or the page's words under a field, and
// whether an accept is in flight.
export type AcceptForm = {
    readonly id: Id;
    readonly fields: MemberPiiBody;
    readonly refusals: Readonly<Partial<Record<AcceptField, string>>>;
    readonly sending: boolean;
};

// One field of the accept form: its label, its control, and
// the words the accept's gate refuses it in.
type AcceptControl = {
    readonly field: AcceptField;
    readonly label: string;
    readonly refusal: string;
} & (
    | {
        readonly kind: 'input';
        readonly type: 'text' | 'email' | 'tel';
        readonly autocomplete: string;
        readonly required: boolean;
    }
    | { readonly kind: 'textarea' }
);

const ACCEPT_CONTROLS: readonly AcceptControl[] = [
    {
        field: 'name', label: 'Name', refusal: PERSON_NAME_REFUSED,
        kind: 'input', type: 'text', autocomplete: 'name',
        required: true,
    },
    {
        field: 'email', label: 'Email', refusal: ADDRESS_MALFORMED,
        kind: 'input', type: 'email', autocomplete: 'email',
        required: false,
    },
    {
        field: 'phone', label: 'Phone', refusal: PHONE_REFUSED,
        kind: 'input', type: 'tel', autocomplete: 'tel',
        required: false,
    },
    {
        field: 'bio', label: 'Bio', refusal: BIO_REFUSED,
        kind: 'textarea',
    },
];

// The field a refusal's words name, or undefined.
export function acceptFieldOf(error: string): AcceptField | undefined {
    return ACCEPT_CONTROLS.find(
        (control) => control.refusal === error,
    )?.field;
}

// The field a control's name is, or undefined.
export function acceptFieldNamed(
    value: string | undefined,
): AcceptField | undefined {
    return ACCEPT_CONTROLS.find(
        (control) => control.field === value,
    )?.field;
}

// A field's label, the box that holds its text, and the line
// under it that names what is wrong with it. Every value is
// text: the html tag escapes it.
function buildAcceptControl(
    control: AcceptControl,
    form: AcceptForm,
): SafeHtml {
    const id = 'accept-' + control.field;
    const refusal = form.refusals[control.field];
    const value = form.fields[control.field];
    const refused = refusal !== undefined;
    const invalid = refused ? html` aria-invalid="true"` : html``;
    const box = control.kind === 'textarea'
        ? html`<textarea class="${
            refused ? 'textarea input-error' : 'textarea'
        }" id="${id}" rows="3" data-accept-field="${
            control.field
        }" aria-describedby="${id}-error"${invalid}>${
            value
        }</textarea>`
        : html`<input class="${
            refused ? 'input input-error' : 'input'
        }" id="${id}" type="${control.type}" autocomplete="${
            control.autocomplete
        }" data-accept-field="${control.field}" value="${
            value
        }" aria-describedby="${id}-error"${
            control.required ? html` aria-required="true"` : html``
        }${invalid} />`;
    return html`
        <div>
            <label class="label mb-2 block" for="${id}">${
                control.label
            }</label>
            ${box}
            <p class="${
                refused
                    ? 'text-sm text-error mt-1'
                    : 'text-sm text-error mt-1 hidden'
            }" id="${id}-error" role="alert">${
                refused ? refusal : ''
            }</p>
        </div>`;
}

// The invitee's details for the organization, filled from
// their own and sent with the accept; it stands in the card
// in place of Accept and Decline. Its submit is disabled
// while an accept is in flight.
function buildAcceptForm(
    inv: InviteeRow,
    form: AcceptForm,
): SafeHtml {
    const organization = inv.organizationName !== undefined
        ? inv.organizationName
        : 'this organization';
    return html`
        <form data-accept-form novalidate class="flex flex-col gap-3">
            <p class="text-sm text-muted">The members of ${
                organization
            } read these details.</p>
            ${ACCEPT_CONTROLS.map(
                (control) => buildAcceptControl(control, form),
            )}
            <div class="flex items-center gap-2">
                <button type="submit"
                    class="btn btn-primary btn-sm" id="accept-submit"
                    data-invitation-action="send-accept"${
                        form.sending ? html` disabled` : html``
                    }
                >Accept invitation</button>
                <button type="button"
                    class="btn btn-secondary btn-sm"
                    data-invitation-action="cancel-accept"
                >Cancel</button>
            </div>
        </form>`;
}

function inviteeHeader(inv: InviteeRow): SafeHtml {
    return html`
        <div class="flex-fill min-w-0">
            <p class="font-medium truncate">
                ${
                    inv.organizationName !== undefined
                        ? inv.organizationName
                        : DISPLAY_ABSENT
                }
            </p>
            <p class="${
                'text-xs text-muted truncate'
            }">${
                inv.inviterName !== undefined
                    ? 'Invited by ' + inv.inviterName + ' · '
                    : ''
            }${inviteeDateLine(inv)}</p>
        </div>
        ${stateBadge(inv.state)}`;
}

function buildInviteeRow(
    inv: InviteeRow,
    form: AcceptForm | undefined,
): SafeHtml {
    if (
        form !== undefined
        && form.id === inv.id
        && inv.state === 'pending'
    ) {
        return html`
            <div class="${
                'list-detail-row flex flex-col gap-3'
            }" data-invitation-id="${inv.id}">
                <div class="flex items-center gap-4 w-full">
                    ${inviteeHeader(inv)}
                </div>
                ${buildAcceptForm(inv, form)}
            </div>`;
    }
    return html`
        <div class="${
            'list-detail-row flex items-center gap-4'
        }" data-invitation-id="${inv.id}">
            ${inviteeHeader(inv)}
            ${
                inv.state === 'pending'
                    ? inviteeActions(inv)
                    : html``
            }
        </div>`;
}

// Resend mails a pending invitation again; Revoke ends it.
function pendingActions(): SafeHtml {
    return html`
        <div class="flex items-center gap-2">
            <button type="button"
                class="btn btn-secondary btn-sm"
                data-invitation-action="resend"
            >Resend</button>
            <button type="button"
                class="btn btn-ghost btn-sm"
                data-invitation-action="revoke"
            >Revoke</button>
        </div>`;
}

// An invitation's latest delivery, or none: no event landed.
type DeliveryOrNone = InvitationDelivery | undefined;

// A pending invitation with no delivery event was not
// delivered: the work stopped between the invitation and its
// mail. Each outcome is the mail provider's answer for that
// address, so the words say only what it said.
function deliveryLabel(delivery: DeliveryOrNone): string {
    if (delivery === undefined) return 'Not delivered';
    switch (delivery.outcome) {
        case 'sent':
            return 'Sent';
        case 'refused':
            return 'Refused by the mail provider';
        case 'unreachable':
            return 'Could not reach the mail provider';
    }
}

// The latest delivery as a sentence, for the invite dialog's
// report and Resend's answer.
export function invitationDeliverySentence(
    delivery: DeliveryOrNone,
): string {
    if (delivery === undefined) {
        return 'The invitation is not delivered yet.';
    }
    switch (delivery.outcome) {
        case 'sent':
            return 'The invitation is sent.';
        case 'refused':
            return 'The invitation is refused by the mail'
                + ' provider.';
        case 'unreachable':
            return 'The invitation could not reach the mail'
                + ' provider.';
    }
}

// What the invite dialog says when the invitation it made
// is no longer among the pending ones.
export const INVITATION_NO_LONGER_PENDING =
    'The invitation is no longer pending.';

// The invite dialog's report: the delivery of the invitation
// the sent list holds under the answered id. A delivery that
// did not go out points to Resend; it is news, not a fault.
export function buildInviteReport(
    row: SentInvitation | undefined,
): SafeHtml {
    if (row === undefined) {
        return html`<p>${INVITATION_NO_LONGER_PENDING}</p>`;
    }
    const said = invitationDeliverySentence(row.latestDelivery);
    if (
        row.latestDelivery !== undefined
        && row.latestDelivery.outcome === 'sent'
    ) {
        return html`<p>${said}</p>`;
    }
    return html`<p>${said} Resend it from the <a href="${
        buildPageUrl('organization')
    }">Organization page</a>.</p>`;
}

function deliveryLine(inv: SentInvitation): SafeHtml {
    const delivery = inv.latestDelivery;
    const said = delivery === undefined
        ? deliveryLabel(delivery)
        : deliveryLabel(delivery) + ' · '
            + formatDateTime(delivery.at);
    return html`<p class="${
        'text-xs text-muted break-anywhere'
    }" data-delivery="${
        delivery === undefined ? 'none' : delivery.outcome
    }">${said}</p>`;
}

// The address the invitation was sent to; the view joins
// no name.
function sentInviteeTitle(inv: SentInvitation): string {
    return inv.inviteeEmail ?? DISPLAY_ABSENT;
}

function sentInviteeSub(inv: SentInvitation): string {
    const invited = 'Invited '
        + formatCalendarDate(inv.invitedAt);
    return inv.expiresAt === undefined
        ? invited
        : invited + ' · '
            + formatExpiresInDays(inv.expiresAt, nowUtc());
}

function buildSentRow(inv: SentInvitation): SafeHtml {
    return html`
        <div class="${
            'list-detail-row flex flex-wrap items-center gap-4'
        }" data-invitation-id="${inv.id}">
            <div class="sent-invitation-words">
                <p class="font-medium break-anywhere">
                    ${sentInviteeTitle(inv)}
                </p>
                <p class="${
                    'text-xs text-muted break-anywhere'
                }">${sentInviteeSub(inv)}</p>
                ${
                    inv.state === 'pending'
                        ? deliveryLine(inv)
                        : html``
                }
            </div>
            ${stateBadge(inv.state)}
            ${
                inv.state === 'pending'
                    ? pendingActions()
                    : html``
            }
        </div>`;
}

type SentListState = 'pending' | 'declined' | 'revoked';

const SENT_FILTER_STATES: readonly SentListState[] = [
    'pending', 'declined', 'revoked',
];

const SENT_FILTER_ICONS: Record<
    SentListState,
    (size: IconSize, className: string) => SafeHtml
> = {
    pending: iconMail,
    declined: iconXCircle,
    revoked: iconXCircle,
};

function emptySentMessage(state: SentListState): string {
    switch (state) {
        case 'pending':
            return 'No pending invitations.';
        case 'declined':
            return 'No declined invitations.';
        case 'revoked':
            return 'No revoked invitations.';
    }
}

function emptyState(message: string): SafeHtml {
    return html`<div class="${
        'p-4 text-sm text-muted text-center'
    }">${message}</div>`;
}

function sentFilterChip(
    state: SentListState,
    selected: SentListState,
): SafeHtml {
    const cfg = INVITATION_STATE_CONFIG[state];
    const isActive = state === selected;
    const icon = SENT_FILTER_ICONS[state];
    return html`<button type="button" class="${
        'badge '
        + cfg.className
        + ' text-xs badge-fixed-w'
        + ' cursor-pointer'
    }" data-invitation-state="${state}" data-state="${
        state
    }" data-dimmed="${
        isActive ? 'false' : 'true'
    }" aria-pressed="${
        isActive ? 'true' : 'false'
    }">${icon(ICON_SIZE.sm, '')} ${cfg.label}</button>`;
}

function buildSentFilters(
    selected: SentListState,
): SafeHtml {
    return html`
        <div class="flex items-center gap-2"
            role="group"
            aria-label="Filter invitations by state"
        >${SENT_FILTER_STATES.map(
            (state) => sentFilterChip(state, selected),
        )}</div>`;
}

// The invitee's own invitations, each with Accept / Decline on
// the pending ones, and the accept form, where one is open, in
// its invitation's card. Empty → "No invitations."
export class InvitationListPresenter {
    readonly #rows: readonly InviteeRow[];
    readonly #form: AcceptForm | undefined;

    constructor(
        rows: readonly InviteeRow[],
        form: AcceptForm | undefined,
    ) {
        this.#rows = rows;
        this.#form = form;
    }

    render(container: HTMLElement): void {
        const rows = omitExpiredPending(
            this.#rows, nowUtc(),
        );
        setHtml(container, html`${
            rows.length === 0
                ? emptyState('No invitations.')
                : html`${rows.map(
                    (row) => buildInviteeRow(row, this.#form),
                )}`
        }`);
    }
}

// The inviting organization's invitations in one state.
// Resend, Revoke, and the latest delivery are on a pending
// row only. An empty list names the state, which the rows
// cannot. The list takes focus where a repaint drops the
// control that held it.
export class SentInvitationsPresenter {
    readonly #rows: readonly SentInvitation[];
    readonly #state: SentListState;

    constructor(
        rows: readonly SentInvitation[],
        state: SentListState,
    ) {
        this.#rows = rows;
        this.#state = state;
    }

    buildBox(): SafeHtml {
        const rows = omitExpiredPending(
            this.#rows, nowUtc(),
        );
        const list = rows.length === 0
            ? emptyState(emptySentMessage(this.#state))
            : html`${rows.map(buildSentRow)}`;
        return html`
            <div class="card card-hover p-6">
                <div class="${
                    'flex items-center'
                    + ' justify-between mb-4'
                    + ' flex-wrap gap-2'
                }">
                    <h3 class="${
                        'text-lg font-display'
                        + ' font-semibold'
                        + ' flex items-center gap-2'
                    }">Sent invitations</h3>
                    ${buildSentFilters(this.#state)}
                </div>
                <div id="sent-invitations-list"
                    class="flex flex-col gap-3"
                    tabindex="-1"
                >${list}</div>
            </div>`;
    }

    render(container: HTMLElement): void {
        setHtml(container, this.buildBox());
    }
}
