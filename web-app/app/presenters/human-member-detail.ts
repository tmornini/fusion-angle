import {
    html, SafeHtml, trusted,
} from '../safe-html.ts';
import { mutateSlot } from '../dom.ts';
import {
    makeFieldKeyValidator,
} from '../field-key-validator.ts';
import { initials } from '../format.ts';
import { displayText } from '../format.ts';
import {
    ICON_SIZE,
    iconMail,
    iconPhone,
    iconBriefcase,
    iconStar,
    iconCheckCircle2,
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
import {
    buildMemberEditActions,
    buildMemberReadonlyActions,
    buildMemberShell,
    type SeatRemoval,
} from './member-detail-chrome.ts';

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
    const line = [
        profile.present ? profile.title : '',
        profile.present ? profile.department : '',
    ].filter(part => part !== '').join(' • ');
    return html`
        <div class="${
            'flex flex-wrap items-center'
            + ' gap-3 mb-2'
        }">
            <h2 class="${
                'text-xl'
                + ' font-display'
                + ' font-bold'
            }">
                ${name}
            </h2>
        </div>
        ${line === ''
            ? html``
            : html`<p class="text-sm text-muted">
                ${line}
            </p>`}`;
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
            <h2 class="${
                'text-xl'
                + ' font-display'
                + ' font-bold'
            }">
                ${name}
            </h2>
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

// A profile holds no department as ''; the blank option
// shows that, and choosing it clears one held.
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
            ><option value="" ${trusted(
                value === '' ? 'selected' : '',
            )}>(none)</option>${DEPARTMENTS.map(d =>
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
                'text-lg font-display'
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
                'text-lg font-display font-semibold'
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
        buildMemberShell(container);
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
            buildMemberReadonlyActions(this.#removal),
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
        buildMemberShell(container);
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
            buildMemberEditActions(),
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
