import {
    html, setHtml, SafeHtml, trusted,
} from '../safe-html.ts';
import { mutateSlot } from '../dom.ts';
import {
    makeFieldKeyValidator,
} from '../field-key-validator.ts';
import { initials } from '../format.ts';
import { displayText } from '../format.ts';
import {
    ICON_SIZE,
    iconArrowLeft,
    iconEdit,
    iconSave,
    iconX,
    iconMail,
    iconPhone,
    iconBriefcase,
    iconStar,
    iconCheckCircle2,
    iconTrash,
} from '../icons.ts';
import {
    type HumanMemberDraft,
    MEMBER_WITHOUT_PII_NAME,
} from '../../../client/index.ts';
import { HumanMember } from '../../../shared/types.ts';
import {
    WorkingStylesPresenter,
} from './working-styles.ts';
import { buildReadonlyField } from './detail-field.ts';

const ALL_STRENGTHS: readonly string[] = [
    'Strategic Planning',
    'Data Analysis',
    'Stakeholder Management',
    'Agile Methods',
    'Team Leadership',
    'Risk Management',
    'Budget Planning',
    'Technical Writing',
    'User Research',
    'Prototyping',
];

const DEPARTMENTS: readonly string[] = [
    'Product',
    'Engineering',
    'Design',
    'Sales',
    'Operations',
    'Analytics',
];

// The address is frozen at the PII PUT, so no draft holds
// one: the page shows the held address as text, and the save
// sends that address back.
export interface HumanMemberDraftFields {
    name: string;
    phone: string;
    title: string;
    department: string;
    bio: string;
    strengths: readonly string[];
}

export type HumanMemberFieldKey =
    | 'name'
    | 'phone'
    | 'title'
    | 'department'
    | 'bio';

const FIELD_KEYS:
    ReadonlySet<HumanMemberFieldKey> =
    new Set([
        'name',
        'phone', 'title', 'department',
        'bio',
    ]);

export const isHumanMemberFieldKey =
    makeFieldKeyValidator(FIELD_KEYS);

export function humanMemberDraftFromMember(
    member: HumanMember,
): HumanMemberDraftFields {
    const pii = member.pii();
    const profile = member.profile();
    return {
        name: pii.deleted ? '' : pii.name,
        phone: pii.deleted ? '' : pii.phone,
        title: profile.present ? profile.title : '',
        department: profile.present
            ? profile.department
            : '',
        bio: pii.deleted ? '' : pii.bio,
        strengths: profile.present
            ? [...profile.strengths]
            : [],
    };
}

export function humanMemberPatchFromDraft(
    draft: HumanMemberDraftFields,
): Omit<HumanMemberDraft, 'team_dimensions' | 'email'> {
    return {
        name: draft.name,
        phone: draft.phone,
        title: draft.title,
        department: draft.department,
        bio: draft.bio,
        strengths: [...draft.strengths],
    };
}

// The Add Member dialog's fields, as the roster collects
// them.
export interface HumanMemberCreationDraft {
    name: string;
    email: string;
    title: string;
    department: string;
    phone: string;
    bio: string;
}

// The create body from the dialog's draft — the sibling of
// humanMemberPatchFromDraft for the roster's Add Member.
export function humanMemberCreationFromDraft(
    draft: HumanMemberCreationDraft,
): HumanMemberDraft {
    return {
        name: draft.name,
        email: draft.email,
        title: draft.title,
        department: draft.department,
        strengths: [],
        // No page collects an assessment, so none is
        // recorded — an empty map, never a fabricated
        // score.
        team_dimensions: {},
        phone: draft.phone,
        bio: draft.bio,
    };
}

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

function buildShell(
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

function buildAvatar(
    initialsStr: string,
): SafeHtml {
    return html`
        <div class="member-avatar">
            <span class="${
                'text-3xl font-bold'
                + ' text-primary'
            }">${initialsStr}</span>
        </div>`;
}

function buildReadonlyTitleSection(
    member: HumanMember,
): SafeHtml {
    const pii = member.pii();
    const profile = member.profile();
    const name = pii.deleted
        ? MEMBER_WITHOUT_PII_NAME
        : pii.name;
    return html`
        <div class="${
            'flex flex-wrap items-center'
            + ' gap-3 mb-2'
        }">
            <h1 class="${
                'text-xl'
                + ' font-display'
                + ' font-bold'
            }">
                ${name}
            </h1>
        </div>
        <p class="text-sm text-muted">
            ${profile.present ? profile.title : ''}
            •
            ${profile.present ? profile.department : ''}
        </p>`;
}

function buildEditableTitleSection(
    member: HumanMember,
    draft: HumanMemberDraftFields,
): SafeHtml {
    const pii = member.pii();
    const name = pii.deleted
        ? MEMBER_WITHOUT_PII_NAME
        : pii.name;
    return html`
        <div class="${
            'flex flex-wrap items-center'
            + ' gap-3 mb-2'
        }">
            <h1 class="${
                'text-xl'
                + ' font-display'
                + ' font-bold'
            }">
                ${name}
            </h1>
        </div>
        <p class="text-sm text-muted">
            ${draft.title}
            • ${draft.department}
        </p>`;
}

function buildEditableField(
    id: string,
    field: HumanMemberFieldKey,
    label: string,
    value: string,
    inputType: string,
    icon?: SafeHtml,
): SafeHtml {
    return html`
        <div>
            <label class="${
                'label mb-2 flex'
                + ' items-center gap-2'
            }" for="${id}">${
                icon ?? html``
            } ${label}</label>
            <input class="input"
                id="${id}"
                type="${inputType}"
                data-member-field="${field}"
                value="${value}" />
        </div>`;
}

function buildEditableDepartment(
    value: string,
): SafeHtml {
    return html`
        <div>
            <label class="${
                'label mb-2 block'
            }" for="member-department"
            >Department</label>
            <select class="input"
                id="member-department"
                data-member-field="department"
            >${DEPARTMENTS.map(d =>
                html`<option
                    value="${d}"
                    ${trusted(
                        value === d
                            ? 'selected'
                            : '',
                    )}
                >${d}</option>`)
            }</select>
        </div>`;
}

function buildReadonlyBio(
    value: string,
): SafeHtml {
    return html`
        <div>
            <p class="${
                'label mb-2 block'
            }">Bio</p>
            <p class="text-sm">
                ${displayText(value)}
            </p>
        </div>`;
}

function buildEditableBio(
    value: string,
): SafeHtml {
    return html`
        <div>
            <label class="${
                'label mb-2 block'
            }" for="member-bio">Bio</label>
            <textarea class="textarea"
                rows="3"
                id="member-bio"
                data-member-field="bio"
            >${value}</textarea>
        </div>`;
}

function buildPersonalInfoCard(
    body: SafeHtml,
): SafeHtml {
    return html`
        <div class="card p-6">
            <h3 class="${
                'font-display'
                + ' font-semibold mb-4'
            }">Personal Information</h3>
            ${body}
        </div>`;
}

function buildReadonlyPersonalInfoBody(
    member: HumanMember,
): SafeHtml {
    const pii = member.pii();
    const profile = member.profile();
    const name = pii.deleted
        ? MEMBER_WITHOUT_PII_NAME
        : pii.name;
    const email = pii.deleted ? '' : pii.email;
    const phone = pii.deleted ? '' : pii.phone;
    const bio = pii.deleted ? '' : pii.bio;
    return html`
        <div class="${
            'flex items-start gap-6 mb-6'
        }">
            ${buildAvatar(
                initials(name),
            )}
            <div class="flex-1">
                ${buildReadonlyField(
                    'Name',
                    name,
                )}
            </div>
        </div>
        <div class="${
            'grid grid-cols-2 gap-4 mb-4'
        }">
            ${buildReadonlyField(
                'Email',
                email,
                iconMail(ICON_SIZE.base, ''),
            )}
            ${buildReadonlyField(
                'Phone',
                phone,
                iconPhone(ICON_SIZE.base, ''),
            )}
        </div>
        <div class="${
            'grid grid-cols-2 gap-4 mb-4'
        }">
            ${buildReadonlyField(
                'Title',
                profile.present ? profile.title : '',
                iconBriefcase(ICON_SIZE.base, ''),
            )}
            ${buildReadonlyField(
                'Department',
                profile.present
                    ? profile.department
                    : '',
            )}
        </div>
        ${buildReadonlyBio(bio)}`;
}

function buildEditablePersonalInfoBody(
    member: HumanMember,
    draft: HumanMemberDraftFields,
): SafeHtml {
    const pii = member.pii();
    const name = pii.deleted
        ? MEMBER_WITHOUT_PII_NAME
        : pii.name;
    const email = pii.deleted ? '' : pii.email;
    return html`
        <div class="${
            'flex items-start gap-6 mb-6'
        }">
            ${buildAvatar(
                initials(name),
            )}
            <div class="flex-1">
                ${buildEditableField(
                    'member-name',
                    'name',
                    'Name',
                    draft.name,
                    'text',
                )}
            </div>
        </div>
        <div class="${
            'grid grid-cols-2 gap-4 mb-4'
        }">
            ${buildReadonlyField(
                'Email',
                email,
                iconMail(ICON_SIZE.base, ''),
            )}
            ${buildEditableField(
                'member-phone',
                'phone',
                'Phone',
                draft.phone,
                'text',
                iconPhone(ICON_SIZE.base, ''),
            )}
        </div>
        <div class="${
            'grid grid-cols-2 gap-4 mb-4'
        }">
            ${buildEditableField(
                'member-title',
                'title',
                'Title',
                draft.title,
                'text',
                iconBriefcase(ICON_SIZE.base, ''),
            )}
            ${buildEditableDepartment(
                draft.department,
            )}
        </div>
        ${buildEditableBio(draft.bio)}`;
}

function buildStrengthsCard(
    chips: SafeHtml,
): SafeHtml {
    return html`
        <div class="card p-6">
            <h3 class="${
                'font-display font-semibold'
                + ' mb-4 flex items-center gap-2'
            }">${
                iconStar(ICON_SIZE.xl, 'text-primary')
            } Strengths</h3>
            <div class="${
                'flex flex-wrap gap-2'
            }" id="member-strengths">
                ${chips}
            </div>
        </div>`;
}

function buildSelectedStrengthChips(
    strengths: readonly string[],
): SafeHtml {
    return html`${strengths.map(
        name => html`<span class="${
            'pill-tag'
            + ' pill-tag-strength'
        }">${
            iconStar(ICON_SIZE['2xs'], '')
        } ${name}</span>`,
    )}`;
}

function buildEditableStrengthChips(
    strengths: readonly string[],
): SafeHtml {
    const draftSet = new Set(strengths);
    return html`${ALL_STRENGTHS.map(name => {
        const isActive = draftSet.has(name);
        const variant = isActive
            ? 'btn-primary'
            : 'btn-secondary';
        return html`<button class="${
            'strength-chip btn '
            + variant
            + ' btn-sm'
        }" data-strength="${name}">${
            isActive
                ? html`${
                    iconCheckCircle2(ICON_SIZE.xs, '')
                } `
                : html``
        }${name}</button>`;
    })}`;
}

function buildReadonlyActionButtons(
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

// Remove and its confirm, the identities page's alertdialog
// shape (web-app/identities/detail.html). Rendered inside
// the page container so the page's own click delegate
// drives open, cancel, and backdrop through
// handleDialogClick. Absent for the last admin seat.
export function buildRemoveAffordance(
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

function buildEditableActionButtons(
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

function buildTeamDimensionsCard(
    member: HumanMember,
): SafeHtml {
    const profile = member.profile();
    return new WorkingStylesPresenter(
        profile.present ? profile.team_dimensions : {},
    ).buildCard();
}

export class HumanMemberDetailPresenter {
    readonly #member: HumanMember;
    readonly #removal: SeatRemoval;

    constructor(member: HumanMember, removal: SeatRemoval) {
        this.#member = member;
        this.#removal = removal;
    }

    idForLink(): string {
        return this.#member.idForLink();
    }

    renderShell(
        container: HTMLElement,
    ): void {
        buildShell(container);
        this.renderUpdate(container);
    }

    renderUpdate(
        container: HTMLElement,
    ): void {
        const profile = this.#member.profile();
        mutateSlot(
            container,
            '.member-title-slot',
            buildReadonlyTitleSection(
                this.#member,
            ),
        );
        mutateSlot(
            container,
            '.member-actions-slot',
            buildReadonlyActionButtons(this.#removal),
        );
        mutateSlot(
            container,
            '.member-cards-slot',
            html`
                ${buildPersonalInfoCard(
                    buildReadonlyPersonalInfoBody(
                        this.#member,
                    ),
                )}
                ${buildTeamDimensionsCard(
                    this.#member,
                )}
                ${buildStrengthsCard(
                    buildSelectedStrengthChips(
                        profile.present ? profile.strengths : [],
                    ),
                )}`,
        );
    }
}

export class HumanMemberDetailEditPresenter {
    readonly #member: HumanMember;
    readonly #draft: HumanMemberDraftFields;

    constructor(
        member: HumanMember,
        draft: HumanMemberDraftFields,
    ) {
        this.#member = member;
        this.#draft = draft;
    }

    idForLink(): string {
        return this.#member.idForLink();
    }

    draft(): HumanMemberDraftFields {
        return this.#draft;
    }

    renderShell(
        container: HTMLElement,
    ): void {
        buildShell(container);
        this.renderUpdate(container);
    }

    renderUpdate(
        container: HTMLElement,
    ): void {
        mutateSlot(
            container,
            '.member-title-slot',
            buildEditableTitleSection(
                this.#member, this.#draft,
            ),
        );
        mutateSlot(
            container,
            '.member-actions-slot',
            buildEditableActionButtons(),
        );
        // Strengths are editable; Working Styles are
        // not. Keep the chips with the other edit
        // fields so they stay in the viewport.
        mutateSlot(
            container,
            '.member-cards-slot',
            html`
                ${buildPersonalInfoCard(
                    buildEditablePersonalInfoBody(
                        this.#member,
                        this.#draft,
                    ),
                )}
                ${buildStrengthsCard(
                    buildEditableStrengthChips(
                        this.#draft.strengths,
                    ),
                )}
                ${buildTeamDimensionsCard(
                    this.#member,
                )}`,
        );
    }
}
