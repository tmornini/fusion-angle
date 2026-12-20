import {
    html, setHtml, SafeHtml,
} from '../safe-html.ts';
import { mutateSlot } from '../dom.ts';
import { initials } from '../format.ts';
import { displayText } from '../format.ts';
import {
    ICON_SIZE,
    iconExternalLink,
    iconMail,
    iconPhone,
} from '../icons.ts';
import {
    IDENTITY_WITHOUT_PII_NAME,
    UNNAMED_SERVICE_NAME,
    memberPiiName,
    type OwnIdentityPii,
    type ServiceFacet,
    type ClientRegistration,
} from '../../../client/index.ts';
import {
    Identity,
    type IdentityPii,
    type IdentityKind,
    type ClientStatus,
    type MemberPii,
} from '../../../shared/types.ts';
import { buildReadonlyField } from './detail-field.ts';

const KIND_LABEL: Readonly<
    Record<IdentityKind, string>
> = {
    person: 'Person',
    service: 'Service',
};

export interface IdentityDetailView {
    readonly identity: Identity;
    readonly memberPii: MemberPii;
    readonly own: OwnIdentityPii;
    readonly service: ServiceFacet;
    readonly registration: ClientRegistration;
    readonly defaultOrganization?: SafeHtml;
}

function buildShell(container: HTMLElement): void {
    setHtml(container, html`
<div class="identity-detail-host">
    <div class="entity">
        <div class="${
            'list-detail-head flex flex-wrap items-start'
            + ' justify-between gap-4 mb-4'
        }">
            <div class="list-detail-title identity-title-slot min-w-0">
            </div>
            <div class="${
                'list-detail-actions flex flex-wrap'
                + ' items-center gap-2 identity-actions-slot'
            }"></div>
        </div>
        <div class="${
            'list-detail-body stack-lg identity-cards-slot'
        }"></div>
    </div>
</div>`);
}

function buildAvatar(initialsStr: string): SafeHtml {
    return html`
        <div class="identity-avatar">
            <span class="${
                'text-3xl font-bold'
                + ' text-primary'
            }">${initialsStr}</span>
        </div>`;
}

function buildTitleSection(
    view: IdentityDetailView,
): SafeHtml {
    const kind = view.identity.kindValue();
    const name = view.identity.isPerson()
        ? memberPiiName(view.memberPii)
        : (view.service.named
            ? view.service.name
            : UNNAMED_SERVICE_NAME);
    return html`
        <div class="${
            'flex flex-wrap items-center gap-3'
        }">
            <h2 class="${
                'text-xl font-display font-bold'
            }">
                ${name}
            </h2>
            <span class="badge badge-secondary text-xs">
                ${KIND_LABEL[kind]}
            </span>
        </div>`;
}

function buildBio(value: string): SafeHtml {
    return html`
        <div>
            <p class="label mb-2 block">Bio</p>
            <p class="text-sm">
                ${displayText(value)}
            </p>
        </div>`;
}

// The caller's own identity PII, which their own detail
// alone draws.
function buildPersonalInfoCard(pii: IdentityPii): SafeHtml {
    const name = pii.deleted
        ? IDENTITY_WITHOUT_PII_NAME
        : pii.name;
    const email = pii.deleted ? '' : pii.email;
    const phone = pii.deleted ? '' : pii.phone;
    const bio = pii.deleted ? '' : pii.bio;
    return html`
        <div class="card p-6">
            <h3 class="${
                'text-lg font-display font-semibold mb-4'
            }">Personal Information</h3>
            <div class="${
                'flex items-start gap-6 mb-6'
            }">
                ${buildAvatar(initials(name))}
                <div class="flex-1">
                    ${buildReadonlyField('Name', name)}
                </div>
            </div>
            <div class="${
                'grid grid-cols-2 gap-4 mb-4'
            }">
                ${buildReadonlyField(
                    'Email', email, iconMail(ICON_SIZE.base, ''),
                )}
                ${buildReadonlyField(
                    'Phone', phone, iconPhone(ICON_SIZE.base, ''),
                )}
            </div>
            ${buildBio(bio)}
        </div>`;
}

const REGISTRATION_TONE: Readonly<
    Record<ClientStatus, string>
> = {
    active: 'success',
    disabled: 'warning',
};

function buildRegistrationFields(
    registration: Extract<
        ClientRegistration, { registered: true }
    >,
): SafeHtml {
    return html`
        <div class="flex items-center gap-2 mb-4">
            <span class="pill" data-tone="${
                REGISTRATION_TONE[registration.status]
            }">${registration.status}</span>
        </div>
        <div class="grid grid-cols-2 gap-4 mb-4">
            ${buildReadonlyField(
                'Grant types', registration.grantTypes,
            )}
            ${buildReadonlyField(
                'Redirect URIs',
                registration.redirectUris,
            )}
            ${buildReadonlyField(
                'Audience', registration.aud,
            )}
            ${buildReadonlyField(
                'JWKS', registration.jwks,
            )}
        </div>`;
}

function buildRegistrationCard(
    view: IdentityDetailView,
): SafeHtml {
    const registration = view.registration;
    return html`
        <div class="card p-6">
            <h3 class="${
                'text-lg font-display font-semibold mb-4'
            }">Client registration</h3>
            ${
                registration.registered
                    ? buildRegistrationFields(registration)
                    : html`<p class="${
                        'text-sm text-muted mb-4'
                    }">Not registered.</p>`
            }
            <button
                class="btn btn-outline"
                data-identity-action="registration">
                ${
                    registration.registered
                        ? 'Manage registration'
                        : 'Register client'
                }
            </button>
        </div>`;
}

function buildLinksCard(
    view: IdentityDetailView,
): SafeHtml {
    const id = view.identity.idForLink();
    return html`
        <div class="card p-6">
            <h3 class="${
                'text-lg font-display font-semibold mb-4'
            }">Connections</h3>
            <div class="flex flex-col gap-3">
                <button
                    class="btn btn-outline gap-2"
                    data-identity-link="providers"
                    data-identity-id="${id}">
                    ${iconExternalLink(ICON_SIZE.base, '')}
                    Identity providers
                </button>
                <button
                    class="btn btn-outline gap-2"
                    data-identity-link="tokens"
                    data-identity-id="${id}">
                    ${iconExternalLink(ICON_SIZE.base, '')}
                    Tokens
                </button>
            </div>
        </div>`;
}

function buildRemoveButton(): SafeHtml {
    return html`
        <button
            class="btn btn-outline gap-2"
            id="identity-remove-btn"
            data-identity-action="remove">
            Remove PII
        </button>`;
}

function identityCardsHtml(
    view: IdentityDetailView,
): SafeHtml {
    const cards = view.identity.isPerson()
        ? html`${
            view.own.mine
                ? buildPersonalInfoCard(view.own.pii)
                : html``
        }${buildLinksCard(view)}`
        : html`${buildRegistrationCard(view)}${
            buildLinksCard(view)}`;
    const field = view.defaultOrganization;
    if (
        field === undefined
        || field.toString() === ''
    ) return cards;
    return html`${cards}${field}`;
}

export class IdentityDetailPresenter {
    readonly #view: IdentityDetailView;

    constructor(view: IdentityDetailView) {
        this.#view = view;
    }

    idForLink(): string {
        return this.#view.identity.idForLink();
    }

    renderShell(container: HTMLElement): void {
        buildShell(container);
        this.renderUpdate(container);
    }

    renderUpdate(container: HTMLElement): void {
        mutateSlot(
            container,
            '.identity-title-slot',
            buildTitleSection(this.#view),
        );
        mutateSlot(
            container,
            '.identity-actions-slot',
            this.#view.identity.isPerson() && this.#view.own.mine
                ? buildRemoveButton()
                : html``,
        );
        mutateSlot(
            container,
            '.identity-cards-slot',
            identityCardsHtml(this.#view),
        );
    }
}
