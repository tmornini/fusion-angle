import { html, SafeHtml, setHtml } from '../safe-html.ts';
import {
    ICON_SIZE,
    iconEdit,
    iconSave,
    iconTrash,
    iconX,
} from '../icons.ts';

// What member detail reads of this seat and its viewer:
// whether the seat may be removed, whether it is the
// viewer's own, and whether the viewer is an organization
// admin. The viewer's role offers Edit and Remove, and
// the role or the seat being their own draws Phone and
// Bio; the dialog's copy differs for the viewer's own
// seat. The API refuses the last admin seat (409); the
// page mirrors the guard by not offering the button.
export interface SeatRemoval {
    readonly removable: boolean;
    readonly isSelf: boolean;
    readonly viewerIsOrganizationAdmin: boolean;
}

export function seatRemovalOf(
    adminSeatIds: readonly string[],
    memberId: string,
    viewerId: string,
    viewerIsOrganizationAdmin: boolean,
): SeatRemoval {
    const lastAdmin = adminSeatIds.length === 1
        && adminSeatIds[0] === memberId;
    return {
        removable: !lastAdmin,
        isSelf: viewerId === memberId,
        viewerIsOrganizationAdmin,
    };
}

// Remove and its confirm, the identities page's alertdialog
// shape (web-app/identities/index.html). Rendered inside
// the page container so the page's own click delegate
// drives open, cancel, and backdrop through
// handleDialogClick. Absent for the last admin seat.
function buildRemoveAffordance(
    removal: SeatRemoval,
): SafeHtml {
    if (!removal.removable) {
        return html``;
    }
    const { title, consequence } = removal.isSelf
        ? {
            title: html`Remove yourself?`,
            consequence: 'You lose access to this organization at'
                + ' your next token refresh.',
        }
        : {
            title: html`Remove this member?`,
            consequence: 'Their access to this organization ends at'
                + ' their next token refresh.',
        };
    return html`
        <button
            class="${
                'btn btn-destructive gap-2'
            }"
            id="member-remove-btn"
            data-dialog-open="confirm-remove">
            ${iconTrash(ICON_SIZE.base, '')} Remove
        </button>
        <dialog id="confirm-remove-dialog"
            class="dialog dialog-narrow"
            role="alertdialog"
            aria-labelledby="confirm-remove-title"
            aria-describedby="confirm-remove-message">
            <div class="dialog-header">
                <h3 id="confirm-remove-title"
                    class="dialog-title">
                    ${title}</h3>
            </div>
            <p id="confirm-remove-message"
                class="text-sm text-muted">
                ${consequence}
            </p>
            <div class="dialog-footer">
                <button class="btn btn-outline"
                    data-dialog-cancel="confirm-remove">
                    Cancel
                </button>
                <button class="btn btn-destructive"
                    data-member-action="confirm-remove">
                    Remove
                </button>
            </div>
        </dialog>`;
}

// Remove details and its confirm, Remove's shape: the
// seat's member PII goes, and the seat and the person's
// identity stay. Offered to an organization admin on a
// member whose member PII stands, the last admin seat
// among them; the dialog speaks to the viewer on their own
// seat.
export function buildRemoveDetailsAffordance(
    offered: boolean,
    isSelf: boolean,
): SafeHtml {
    if (!offered) {
        return html``;
    }
    const { title, consequence } = isSelf
        ? {
            title: html`Remove your details?`,
            consequence: 'Your name, email, phone, and bio are'
                + ' removed from this organization. Your'
                + ' membership and your own account stay.',
        }
        : {
            title: html`Remove this member's details?`,
            consequence: 'Their name, email, phone, and bio are'
                + ' removed from this organization. Their'
                + ' membership and their own account stay.',
        };
    return html`
        <button
            class="${
                'btn btn-destructive gap-2'
            }"
            id="member-remove-details-btn"
            data-dialog-open="confirm-remove-details">
            ${iconTrash(ICON_SIZE.base, '')} Remove details
        </button>
        <dialog id="confirm-remove-details-dialog"
            class="dialog dialog-narrow"
            role="alertdialog"
            aria-labelledby="confirm-remove-details-title"
            aria-describedby="confirm-remove-details-message">
            <div class="dialog-header">
                <h3 id="confirm-remove-details-title"
                    class="dialog-title">
                    ${title}</h3>
            </div>
            <p id="confirm-remove-details-message"
                class="text-sm text-muted">
                ${consequence}
            </p>
            <div class="dialog-footer">
                <button class="btn btn-outline"
                    data-dialog-cancel="confirm-remove-details">
                    Cancel
                </button>
                <button class="btn btn-destructive"
                    data-member-action="confirm-remove-details">
                    Remove details
                </button>
            </div>
        </dialog>`;
}

export function buildMemberShell(
    container: HTMLElement,
): void {
    setHtml(container, html`
<div class="member-detail-host">
    <div class="entity">
        <div class="${
            'list-detail-head flex flex-wrap items-start'
            + ' justify-between gap-4 mb-4'
        }">
            <div class="list-detail-title member-title-slot min-w-0">
            </div>
            <div class="${
                'list-detail-actions flex flex-wrap'
                + ' items-center gap-2 member-actions-slot'
            }"></div>
        </div>
        <div class="${
            'list-detail-body stack-lg member-cards-slot'
        }"></div>
    </div>
</div>`);
}

// The API admits an organization admin alone to edit or
// remove a seat, so the panel offers neither to anyone else.
export function buildMemberReadonlyActions(
    removal: SeatRemoval,
): SafeHtml {
    if (!removal.viewerIsOrganizationAdmin) {
        return html``;
    }
    return html`
        <button
            class="${
                'btn btn-outline gap-2'
            }"
            id="member-edit-btn"
            data-member-action="edit">
            ${iconEdit(ICON_SIZE.base, '')} Edit
        </button>
        ${buildRemoveAffordance(removal)}`;
}

export function buildMemberEditActions(
): SafeHtml {
    return html`
        <button
            class="${
                'btn btn-outline gap-2'
            }"
            id="member-cancel-btn"
            data-member-action="cancel">
            ${iconX(ICON_SIZE.base, '')} Cancel
        </button>
        <button
            class="${
                'btn btn-primary gap-2'
            }"
            id="member-save-btn"
            data-member-action="save">
            ${iconSave(ICON_SIZE.base, '')} Save
        </button>`;
}
