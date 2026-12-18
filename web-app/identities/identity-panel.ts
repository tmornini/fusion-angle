import { $required, createElement } from '../app/dom.ts';
import { repaintInPlace, repaintPanel } from
    '../app/card-picker.ts';
import { RingReader } from '../app/ring-reader.ts';
import { reportFault } from '../app/error-helpers.ts';
import { showToast } from '../app/toast.ts';
import { log } from '../app/logger.ts';
import {
    buildSkeleton, loadInto,
} from '../app/loading-states.ts';
import { navigateTo } from '../app/navigation.ts';
import {
    openDialog, closeDialog, handleDialogClick,
} from '../app/dialog.ts';
import {
    getIdentity,
    getMemberPii,
    getServiceFacet,
    deleteIdentityPii,
    getClientRegistration,
    putClientRegistration,
    deleteClientRegistration,
    subscribeIdentityChanges,
    getOrganizations,
    getIdentityDefaultOrganization,
    putIdentityDefaultOrganization,
    type ServiceFacet,
    type ClientRegistration,
} from '../../client/index.ts';
import {
    commitDefaultOrganization,
    readDefaultOrganizationField,
} from '../app/default-organization-field.ts';
import { sessionContext } from '../app/client.ts';
import {
    Identity,
    type MemberPii,
} from '../../shared/types.ts';
import {
    IdentityDetailPresenter,
} from '../app/presenters/index.ts';
import {
    HTTP_FORBIDDEN,
    RequestError,
} from '../../shared/http-errors.ts';

// The panel the identities page opens an identity in, and
// the container the open identity paints into.
let panelEl: HTMLElement | null = null;
let pageContainer: HTMLElement | null = null;
let currentId: string | null = null;
let lastLoaded: LoadedIdentity | null = null;
let rings: RingReader | null = null;

function requirePanel(): HTMLElement {
    if (panelEl === null) {
        throw new Error('identity panel not initialized');
    }
    return panelEl;
}

interface LoadedIdentity {
    identity: Identity;
    pii: MemberPii;
    service: ServiceFacet;
    registration: ClientRegistration;
}

async function loadIdentity(
    identityId: string,
): Promise<LoadedIdentity> {
    const ctx = sessionContext();
    // Wave 1: identity + PII (all identities).
    const [identity, pii] = await Promise.all([
        getIdentity(ctx, identityId),
        getMemberPii(ctx, identityId),
    ]);
    // Wave 2: service facets only when kind is service.
    if (!identity.isService()) {
        return {
            identity,
            pii,
            service: { named: false },
            registration: { registered: false },
        };
    }
    const [service, registration] =
        await Promise.all([
            getServiceFacet(ctx, identityId),
            getClientRegistration(ctx, identityId),
        ]);
    return {
        identity,
        pii,
        service,
        registration,
    };
}

type IdentityRead = {
    readonly loaded: LoadedIdentity;
    readonly defaultOrganization: Awaited<
        ReturnType<typeof defaultOrganizationHtml>
    >;
};

// Everything the panel paints of one identity.
async function readIdentity(id: string): Promise<IdentityRead> {
    const [loaded, defaultOrganization] = await Promise.all([
        loadIdentity(id),
        defaultOrganizationHtml(id),
    ]);
    return { loaded, defaultOrganization };
}

function presenterOf(read: IdentityRead): IdentityDetailPresenter {
    const { identity, pii, service, registration } = read.loaded;
    return new IdentityDetailPresenter({
        identity, pii, service, registration,
        defaultOrganization: read.defaultOrganization,
    });
}

async function defaultOrganizationHtml(
    pageIdentityId: string,
) {
    const ctx = sessionContext();
    return readDefaultOrganizationField(
        pageIdentityId,
        ctx.identity.id,
        async () => {
            const messages = await getOrganizations(ctx);
            return messages.map(message => {
                const organization =
                    message.body().toValue();
                return {
                    id: organization.id,
                    name: organization.name,
                };
            });
        },
        () => getIdentityDefaultOrganization(ctx),
        err => {
            log.warn(
                'default organization field omitted',
                'identities',
                err,
            );
        },
    );
}

// The events are bound once, to the panel no repaint
// replaces.
export function initIdentityPanel(
    panel: HTMLElement, signal: AbortSignal,
): void {
    panelEl = panel;
    pageContainer = null;
    currentId = null;
    lastLoaded = null;
    bindListeners(panel, signal);
    const reader = new RingReader({
        // Filled from the held registration.
        holdsRead: () => document.querySelector(
            '#client-registration-dialog[open]',
        ) !== null,
        // The panel draws no dialog.
        holdsPaint: () => false,
        reread: rereadIdentity,
        closes: document,
    }, signal);
    rings = reader;
    subscribeIdentityChanges(() => reader.ring());
}

export function openIdentityId(): string | null {
    return currentId;
}

export async function openIdentity(id: string): Promise<void> {
    const panel = requirePanel();
    currentId = id;
    lastLoaded = null;
    const next = createElement('div');
    next.id = 'identity-detail-content';
    pageContainer = next;
    repaintPanel(panel, () => panel.replaceChildren(next));
    // An identity opens at its top, wherever the panel's
    // own scroll left the last one.
    panel.scrollTop = 0;
    await rings?.reading(() => repaintPanel(panel, () => loadInto({
        container: next,
        skeleton: buildSkeleton('detail', 4),
        fetch: () => readIdentity(id),
        retry: () => openIdentity(id),
        onData: read => {
            // A later pick has opened another identity.
            if (pageContainer !== next) return;
            lastLoaded = read.loaded;
            presenterOf(read).renderShell(next);
        },
    })));
}

// The open identity, read again and painted over in place.
async function rereadIdentity(): Promise<void> {
    const id = currentId;
    const container = pageContainer;
    if (id === null || !container || !lastLoaded) return;
    const read = await readIdentity(id);
    // Another identity opened while this one was read.
    if (pageContainer !== container || !rings?.mayTake()) return;
    lastLoaded = read.loaded;
    rings.paint(() => {
        // Another identity opened while this paint waited.
        if (pageContainer !== container) return;
        repaintInPlace(
            requirePanel(),
            () => presenterOf(read).renderUpdate(container),
        );
    });
}

function bindListeners(
    container: HTMLElement, signal: AbortSignal,
): void {
    container.addEventListener(
        'click', e => void onClick(e),
        { signal },
    );
    // The remove dialog sits outside the page container, so its
    // cancel/backdrop clicks route through a document delegate —
    // one voice with every other dialog surface.
    document.addEventListener(
        'click',
        e => {
            const target = e.target;
            if (target instanceof Element) {
                handleDialogClick(target, e);
            }
        },
        { signal },
    );
    $required(
        '[data-action="confirm-remove"]',
        document,
    ).addEventListener(
        'click',
        () => {
            closeDialog('confirm-remove');
            void performRemove();
        },
        { signal },
    );
    $required(
        '#client-registration-submit', document,
    ).addEventListener(
        'click', () => void saveRegistration(), { signal },
    );
    $required(
        '#client-registration-deregister', document,
    ).addEventListener(
        'click', () => void deregisterClient(), { signal },
    );
    container.addEventListener(
        'change',
        event => {
            const target = event.target;
            if (!(
                target instanceof HTMLSelectElement
            )) return;
            if (target.id !== 'default-organization') {
                return;
            }
            void commitDefaultOrganization(
                target,
                organization =>
                    putIdentityDefaultOrganization(
                        sessionContext(),
                        organization,
                    ),
                (message, tone) => {
                    showToast(message, tone);
                },
            );
        },
        { signal },
    );
}

async function onClick(e: MouseEvent): Promise<void> {
    const target = e.target as Element | null;
    if (!target) return;

    const linkEl = target.closest('[data-identity-link]');
    const link = linkEl?.getAttribute(
        'data-identity-link',
    );
    if (link === 'providers' && currentId) {
        navigateTo('identity-providers', {
            identityId: currentId,
        });
        return;
    }
    if (link === 'tokens' && currentId) {
        navigateTo('identity-tokens', {
            identityId: currentId,
        });
        return;
    }

    const actionEl = target.closest(
        '[data-identity-action]',
    );
    const action = actionEl?.getAttribute(
        'data-identity-action',
    );
    
    if (action === 'remove') {
        openDialog('confirm-remove');
        return;
    }
    if (action === 'registration') {
        prefillRegistrationDialog();
        openDialog('client-registration');
    }
}

// What the page says when a removal fails. Each 403 means
// the removal is not this caller's, and the person can
// always make their own.
export function removeFailedWords(err: unknown): string {
    return err instanceof RequestError
        && err.status === HTTP_FORBIDDEN
        ? 'You cannot remove this person\'s personal'
            + ' information; they can.'
        : 'Failed to remove PII';
}

async function performRemove(): Promise<void> {
    if (!currentId || !pageContainer || !lastLoaded) return;
    try {
        await deleteIdentityPii(
            sessionContext(), currentId, lastLoaded.pii,
        );
    } catch (err) {
        log.error(
            'deleteIdentityPii failed',
            'identities', err,
        );
        showToast(removeFailedWords(err), 'error');
        // The next try names the newest head.
        rings?.ring();
        return;
    }
    showToast('Personal information removed', 'success');
}

function registrationField(
    selector: string,
): HTMLInputElement {
    return $required(
        selector, document,
    ) as HTMLInputElement;
}

function prefillRegistrationDialog(): void {
    const registration = lastLoaded?.registration;
    const filled = registration?.registered === true
        ? registration
        : undefined;
    registrationField('#reg-grant-types').value =
        filled?.grantTypes ?? '';
    registrationField('#reg-redirect-uris').value =
        filled?.redirectUris ?? '';
    registrationField('#reg-aud').value =
        filled?.aud ?? '';
    registrationField('#reg-jwks').value =
        filled?.jwks ?? '';
    registrationField('#reg-status').value =
        filled?.status ?? 'active';
    $required(
        '#client-registration-deregister', document,
    ).classList.toggle('hidden', filled === undefined);
}

async function saveRegistration(): Promise<void> {
    if (!currentId || !lastLoaded) return;
    const grantTypes =
        registrationField('#reg-grant-types').value.trim();
    const aud = registrationField('#reg-aud').value.trim();
    const jwks = registrationField('#reg-jwks').value.trim();
    if (grantTypes === '' || aud === '' || jwks === '') {
        showToast(
            'Grant types, audience, and JWKS are required',
            'error',
        );
        return;
    }
    const ctx = sessionContext();
    try {
        await putClientRegistration(
            ctx, currentId, {
                grantTypes,
                redirectUris: registrationField(
                    '#reg-redirect-uris',
                ).value.trim(),
                jwks,
                aud,
                status: registrationField('#reg-status')
                    .value as 'active' | 'disabled',
            },
            lastLoaded.registration,
        );
    } catch (err) {
        reportFault(ctx, 'Failed to save registration', err);
        // Closing the form reads what is stored now.
        rings?.ring();
        return;
    }
    showToast('Client registration saved', 'success');
    closeDialog('client-registration');
}

async function deregisterClient(): Promise<void> {
    if (!currentId || !lastLoaded) return;
    const ctx = sessionContext();
    try {
        await deleteClientRegistration(
            ctx, currentId, lastLoaded.registration,
        );
    } catch (err) {
        reportFault(ctx, 'Failed to deregister client', err);
        rings?.ring();
        return;
    }
    showToast('Client registration removed', 'success');
    closeDialog('client-registration');
}
