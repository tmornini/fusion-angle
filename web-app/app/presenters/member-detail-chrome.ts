import { html, SafeHtml, setHtml } from '../safe-html.ts';
import {
    ICON_SIZE,
    iconArrowLeft,
    iconEdit,
    iconSave,
    iconTrash,
    iconX,
} from '../icons.ts';

// Whether this seat may be removed from member detail, and
// whose it is — the dialog's copy differs for the viewer's
// own seat. The API refuses the last admin seat (409); the
// page mirrors the guard by not offering the button.
export interface SeatRemoval {
    readonly removable: boolean;
    readonly isSelf: boolean;
}

export function seatRemovalOf(
    adminSeatIds: readonly string[],
    memberId: string,
    viewerId: string,
): SeatRemoval {
    const lastAdmin = adminSeatIds.length === 1
        && adminSeatIds[0] === memberId;
    return {
        removable: !lastAdmin,
        isSelf: viewerId === memberId,
    };
}

// Remove and its confirm, the identities page's alertdialog
// shape (web-app/identities/detail.html). Rendered inside
// the page container so the page's own click delegate
// drives open, cancel, and backdrop through
// handleDialogClick. Absent for the last admin seat.
function buildRemoveAffordance(
    removal: SeatRemoval,
): SafeHtml {
    if (!removal.removable) {
        return html``;
    }
    const consequence = removal.isSelf
        ? 'You lose access to this organization at your'
            + ' next token refresh.'
        : 'Their access to this organization ends at'
            + ' their next token refresh.';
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
                    Remove this member?</h3>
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

export function buildMemberShell(
    container: HTMLElement,
): void {
    setHtml(container, html`
<div class="member-detail-host">
    <div class="entity">
        <div class="${
            'flex items-start'
            + ' justify-between gap-4 mb-6'
        }">
            <div class="${
                'flex items-center gap-4'
            }">
                <button
                    class="${
                        'btn btn-ghost btn-icon'
                    }"
                    id="member-back-btn"
                    data-member-action="back"
                    aria-label="Back">
                    ${iconArrowLeft(ICON_SIZE.xl, '')}
                </button>
                <div class="member-title-slot">
                </div>
            </div>
            <div class="${
                'flex items-center gap-2'
                + ' member-actions-slot'
            }"></div>
        </div>
        <div class="${
            'stack-lg member-cards-slot'
        }"></div>
    </div>
</div>`);
}

export function buildMemberReadonlyActions(
    removal: SeatRemoval,
): SafeHtml {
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
