import {
    initState,
    initListeners,
} from './state.ts';
import {
    getPageName,
    buildPageUrl,
} from './navigation.ts';
import {
    initSidebarLayout,
} from './layout.ts';
import {
    initPageModule,
    handlePageLoadError,
} from './page-loader.ts';
import { log } from './logger.ts';
import { UnauthorizedError } from '../../shared/http-errors.ts';
import {
    RequestError,
    HTTP_FORBIDDEN,
} from '../../shared/http-errors.ts';
import { principalFromToken } from
    '../../shared/access-token-decode.ts';
import {
    getClient,
    sessionContext,
    signedOutContext,
} from './client.ts';
import {
    getOrganizations,
} from '../../client/organizations.ts';
import type {
    OrganizationEntity,
} from '../../shared/types.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';
import {
    resolveActiveOrganization,
    postOrganizationSessionExchange,
    ACTIVE_ORGANIZATION_ID,
} from '../../client/organization-session.ts';
import {
    getIdentityDefaultOrganization,
} from '../../client/identity-default-organization.ts';
import {
    nowEpochSeconds,
} from '../../shared/types.ts';
import {
    getPreference,
    putPreference,
    deletePreference,
} from './adapters/preferences.ts';
import type {
    SessionCredentials,
} from '../../client/session-credentials.ts';
import {
    resolveCredentialDecision,
    resolveOrganizationGate,
    resolveBootOrganizationBranch,
} from '../../client/credential-resolution.ts';
import {
    postSessionRefresh,
} from '../../client/session-refresh.ts';
import { initErrorSurfacing } from './error-helpers.ts';
import { $required } from './dom.ts';
import { setHtml } from './safe-html.ts';
import {
    buildSwitchOfferState,
    buildNoAccessState,
} from './loading-states.ts';
import {
    ORGANIZATION_PARAM,
    resolvePageArrival,
    resolveOrganizationMismatch,
    stampOrganization,
} from './organization-address.ts';
import {
    switchToOrganization,
} from './organization-switcher.ts';
import { getUrlParam } from './adapters/url-params.ts';
import {
    getHref,
    putAddress,
    skipViewTransitionsIntoRoot,
} from './adapters/location.ts';
import { replayPendingToast } from './toast.ts';
import { redirectToLogin } from './auth-redirect.ts';
import { navigateTo } from './navigation.ts';
import {
    PAGE_REGISTRY,
    pageAuthMode,
} from './page-registry.ts';
import {
    startLiveUpdates,
    handOverLiveUpdates,
} from './live-updates.ts';
import {
    markStart,
    markEnd,
    recordPageReady,
    MEASURE_BOOT_AUTH_GATE,
    MEASURE_BOOT_ORGANIZATION_SCOPE,
    MEASURE_BOOT_SIDEBAR_CHROME,
    MEASURE_BOOT_COMMAND_PALETTE,
} from './page-performance.ts';

async function loadAndInitCommandPalette(): Promise<void> {
    const cp = await import('./command-palette.ts');
    cp.initCommandPalette();
}

// Navigate to `page` unless already there. Returns true when
// it redirected (the caller must stop booting), false when
// the current page IS the target — the loop-guard that keeps
// a boot redirect from bouncing to itself forever.
function bounceTo(
    page: string,
    params?: Record<string, string>,
): boolean {
    if (getPageName() === page) return false;
    navigateTo(page, params);
    return true;
}

// Scope the session to an active organization. A token
// already scoped to a reachable tenant, or a flat token
// whose organizations claim contains the persisted choice,
// ends here with no GETs (null = sidebar self-fetches).
// Otherwise walk today's path: enumerate reachable
// organizations, resolve the active one (persisted, else
// the identity's default, else the first reachable), and
// exchange. Empty walk rows = unscoped. Callers that need
// a bounce decision treat empty reachable as fail;
// auth-exempt pages degrade anonymously.
async function scopeBootToActiveOrganization(
): Promise<
    readonly HttpMessage<OrganizationEntity>[] | null
> {
    const principal = principalFromToken(
        getClient().getSessionToken(),
    );
    const branch = resolveBootOrganizationBranch(
        principal.organization,
        principal.organizations,
        getPreference(ACTIVE_ORGANIZATION_ID),
    );
    if (branch.kind === 'scoped') {
        putPreference(
            ACTIVE_ORGANIZATION_ID, branch.id,
        );
        return null;
    }
    if (branch.kind === 'exchange') {
        const ctx = sessionContext();
        getClient().putSessionToken(
            await postOrganizationSessionExchange(
                ctx, getClient().getSessionToken(), branch.id,
            ),
        );
        await handOverLiveUpdates();
        putPreference(
            ACTIVE_ORGANIZATION_ID, branch.id,
        );
        return null;
    }
    const ctx = sessionContext();
    // getIdentityDefaultOrganization returns null when no
    // default is set (never throws on absence) — both reads
    // are independent and join before the empty-reachable
    // guard and the exchange.
    const [
        organizations, defaultOrganization,
    ] = await Promise.all([
        getOrganizations(ctx),
        getIdentityDefaultOrganization(ctx),
    ]);
    const reachable = organizations.map(
        o => o.body().toValue().id,
    );
    if (reachable.length === 0) return [];
    const active = resolveActiveOrganization(
        reachable,
        getPreference(ACTIVE_ORGANIZATION_ID),
        defaultOrganization,
    );
    getClient().putSessionToken(
        await postOrganizationSessionExchange(
            ctx, getClient().getSessionToken(), active));
    await handOverLiveUpdates();
    putPreference(ACTIVE_ORGANIZATION_ID, active);
    // Pre/post-exchange rows equal: getOrganizations is
    // identity-scoped (membership filter), not
    // organization-fenced.
    return organizations;
}

// Best-effort scoping for an auth-EXEMPT page that still
// renders the shared sidebar (design-system). A
// logged-in visitor gets an organization-scoped session so
// the sidebar shows their real member and organization —
// installing a live access token OR silently refreshing a
// dead one, exactly as the auth gate does, so an expired
// access token no longer renders these pages anonymously.
// Everyone else keeps the anonymous seed and the sidebar
// renders without a member chip — the organization-bound
// reads gate on sessionIsOrganizationScoped(). Never
// bounces and never scrubs (the page is reachable without
// auth); a dead or failed refresh degrades to the unscoped
// state rather than aborting boot. A stream's refused
// refresh, later, stops live updates instead.
async function scopeBootIfCredentialed(
): Promise<
    readonly HttpMessage<OrganizationEntity>[] | null
> {
    let creds: SessionCredentials | null;
    try {
        creds = getClient().getSessionCredentials();
    } catch (err) {
        // a corrupt blob here just stays anonymous
        log.warn('corrupt session credential', 'core', err);
        return [];
    }
    if (getClient().isCookieSession()) {
        if (!(await cookieRefreshAndInstall())) {
            return [];
        }
        await startLiveUpdates();
        try {
            return await scopeBootToActiveOrganization();
        } catch (err) {
            return unscopedAfter(err);
        }
    }
    const now = nowEpochSeconds();
    const decision = resolveCredentialDecision(creds, now);
    if (decision.kind === 'login') {
        return [];   // nothing usable — keep the anonymous seed
    }
    try {
        if (decision.kind === 'install') {
            getClient().putSessionToken(decision.accessToken);
        } else if (
            !(await refreshAndInstall(decision.refreshToken))
        ) {
            return [];   // dead refresh — stay anonymous, no scrub
        }
    } catch (err) {
        log.warn('opportunistic org scope failed', 'core', err);
        return [];
    }
    await startLiveUpdates();
    try {
        return await scopeBootToActiveOrganization();
    } catch (err) {
        return unscopedAfter(err);
    }
}

// An auth-exempt page's scoping failed. An exchange refused
// 401 means the session has ended (a credential replaced or
// revoked, ARCHITECTURE.md ## Tenancy), so the token the
// refresh installed goes, and the page renders as a
// signed-out visitor sees it, with no member chip. Any other
// failure keeps the unscoped session, logged.
function unscopedAfter(
    err: unknown,
): readonly HttpMessage<OrganizationEntity>[] {
    if (err instanceof UnauthorizedError) {
        getClient().deleteSessionToken();
        return [];
    }
    log.warn('opportunistic org scope failed', 'core', err);
    return [];
}

// Resolve the boot session from the persisted credential:
// install a live access token, silently refresh a dead one,
// or bounce to login when there is nothing usable. Returns
// false once it has redirected — the caller must stop
// booting.
async function cookieRefreshAndInstall(
): Promise<boolean> {
    const ctx = signedOutContext();
    const persisted = getPreference(
        ACTIVE_ORGANIZATION_ID,
    );
    try {
        const access = await getClient().runSingleFlightRefresh(
            async () => {
                try {
                    const creds = await postSessionRefresh(
                        ctx, '', persisted ?? undefined,
                    );
                    getClient().putSessionToken(creds.accessToken);
                    return creds.accessToken;
                } catch (err) {
                    if (err instanceof RequestError
                        && err.status === HTTP_FORBIDDEN
                        && persisted !== null) {
                        deletePreference(
                            ACTIVE_ORGANIZATION_ID,
                        );
                        const creds =
                            await postSessionRefresh(
                                ctx, '',
                            );
                        getClient().putSessionToken(creds.accessToken);
                        return creds.accessToken;
                    }
                    if (err instanceof UnauthorizedError) {
                        return null;
                    }
                    throw err;
                }
            },
        );
        if (access === null) {
            return false;
        }
        getClient().putSessionToken(access);
        return true;
    } catch (err) {
        if (err instanceof UnauthorizedError) {
            return false;
        }
        throw err;
    }
}

async function bootAuthGate(): Promise<boolean> {
    if (getClient().isCookieSession()) {
        if (await cookieRefreshAndInstall()) {
            return true;
        }
        redirectToLogin();
        return false;
    }
    let creds: SessionCredentials | null;
    try {
        creds = getClient().getSessionCredentials();
    } catch (err) {
        // a corrupt blob is unrecoverable — scrub and bounce
        log.warn('corrupt session credential', 'core', err);
        getClient().deleteSessionCredentials();
        redirectToLogin();
        return false;
    }
    const now = nowEpochSeconds();
    const decision = resolveCredentialDecision(creds, now);
    if (decision.kind === 'install') {
        getClient().putSessionToken(decision.accessToken);
        return true;
    }
    if (decision.kind === 'refresh') {
        return installRefreshedSession(decision.refreshToken);
    }
    redirectToLogin();   // decision.kind === 'login'
    return false;
}

// Resolve the boot's organization scope, or bounce a
// zero-membership identity to its only reachable surface —
// pending invitations, or a session the exchange refuses
// to login. Sibling to bootAuthGate: returns null once it
// has redirected, so the caller stops booting. Accepting
// an invitation grants the first membership and unblocks
// every organization-scoped route.
// organizations is null when the sidebar should self-fetch.
async function bootOrganizationGate(
): Promise<{
    readonly organizations:
        readonly HttpMessage<OrganizationEntity>[] | null;
} | null> {
    let organizations:
        readonly HttpMessage<OrganizationEntity>[] | null;
    try {
        organizations = await scopeBootToActiveOrganization();
    } catch (err) {
        // The exchange refused the session the gate let
        // through, whether a refresh had just renewed it (a
        // cookie session) or a live access token was
        // installed with no refresh: it has ended since, as
        // a credential replaced or revoked ends one
        // (ARCHITECTURE.md ## Tenancy). Signed out, as after
        // a dead refresh.
        if (!(err instanceof UnauthorizedError)) throw err;
        getClient().deleteSessionCredentials();
        redirectToLogin();
        return null;
    }
    const principal = principalFromToken(
        getClient().getSessionToken(),
    );
    const reachable = organizations === null
        ? (principal.organizations ?? [])
        : organizations.map(o => o.body().toValue().id);
    const decided = resolveOrganizationGate(
        reachable, getPageName(),
    );
    if (decided === null) {
        bounceTo('invitations');
        return null;
    }
    return { organizations };
}

// Refresh a dead-access / live-refresh session and install
// the new token. Returns true on success, false when the
// refresh itself is unauthorized (401 — terminal). NEVER
// scrubs or redirects: the CALLER decides what a failed
// refresh means — the auth gate bounces, an auth-exempt
// page degrades to anonymous. One refresh voice for both
// callers (Generality). A non-401 fault rethrows.
async function refreshAndInstall(
    refreshToken: string,
): Promise<boolean> {
    const ctx = getClient().requestContext(
        getClient().getSessionToken());
    try {
        const access = await getClient().runSingleFlightRefresh(
            async () => {
                try {
                    const creds = await postSessionRefresh(
                        ctx, refreshToken);
                    getClient().putSessionCredentials(creds);
                    getClient().putSessionToken(creds.accessToken);
                    return creds.accessToken;
                } catch (err) {
                    if (err instanceof UnauthorizedError) {
                        return null;
                    }
                    throw err;
                }
            },
        );
        if (access === null) {
            return false;
        }
        getClient().putSessionToken(access);
        return true;
    } catch (err) {
        if (err instanceof UnauthorizedError) {
            return false;
        }
        throw err;
    }
}

// The auth gate's refresh: install the new session, or —
// on a dead refresh (recovery-FREE context, a 401 is
// terminal) — scrub and bounce to login.
// scopeBootToActiveOrganization then re-scopes the
// organization.
async function installRefreshedSession(
    refreshToken: string,
): Promise<boolean> {
    if (await refreshAndInstall(refreshToken)) {
        return true;
    }
    getClient().deleteSessionCredentials();
    redirectToLogin();
    return false;
}

// Returns true when the page may init (the address now
// carries the active organization), false once it has
// rendered the switch offer or no-access.
async function bootPageOrganization(
    bootOrganizations:
        readonly HttpMessage<OrganizationEntity>[] | null,
): Promise<boolean> {
    const active = principalFromToken(
        getClient().getSessionToken(),
    ).organization;
    if (active === undefined) {
        throw new Error(
            'boot left an organization-scoped page unscoped',
        );
    }
    const arrival = resolvePageArrival(
        getUrlParam(ORGANIZATION_PARAM), active,
    );
    if (arrival.kind === 'proceed') {
        putAddress(stampOrganization(getHref(), active));
        return true;
    }
    // The token's organizations claim lags membership by
    // up to the access TTL, so only fresh rows decide.
    const rows = bootOrganizations
        ?? await getOrganizations(sessionContext());
    const content = $required('.page-content', document);
    const mismatch = resolveOrganizationMismatch(
        arrival.organization,
        rows.map(o => o.body().toValue().id),
    );
    if (mismatch === 'no-access') {
        setHtml(
            content,
            buildNoAccessState(buildPageUrl('dashboard')),
        );
        return false;
    }
    const nameOf = (id: string): string => {
        const row = rows.find(
            o => o.body().toValue().id === id,
        );
        if (row === undefined) {
            throw new Error(
                'switch offer names an unreachable'
                + ' organization',
            );
        }
        return row.body().toValue().name;
    };
    const target = arrival.organization;
    setHtml(
        content,
        buildSwitchOfferState(nameOf(target), nameOf(active)),
    );
    $required('[data-switch-organization-btn]', content)
        .addEventListener(
            'click',
            () => switchToOrganization(
                target, () => location.reload(),
            ),
        );
    return false;
}

export async function bootApp(): Promise<void> {
    initErrorSurfacing();
    skipViewTransitionsIntoRoot();
    initState();
    initListeners();
    replayPendingToast();

    const pageName = getPageName();

    if (pageAuthMode(pageName) === 'missing') {
        bounceTo('not-found');
        return;
    }

    let bootOrganizations:
        readonly HttpMessage<OrganizationEntity>[] | null = [];
    if (
        PAGE_REGISTRY[pageName]?.requiresAuth
            !== false
    ) {
        markStart(MEASURE_BOOT_AUTH_GATE);
        const authOk = await bootAuthGate();
        markEnd(MEASURE_BOOT_AUTH_GATE);
        if (!authOk) {
            return;   // bounced to login
        }
        await startLiveUpdates();
        markStart(MEASURE_BOOT_ORGANIZATION_SCOPE);
        const scoped = await bootOrganizationGate();
        markEnd(MEASURE_BOOT_ORGANIZATION_SCOPE);
        if (scoped === null) {
            return;   // bounced to invitations or login
        }
        bootOrganizations = scoped.organizations;
    } else {
        markStart(MEASURE_BOOT_ORGANIZATION_SCOPE);
        bootOrganizations =
            await scopeBootIfCredentialed();
        markEnd(MEASURE_BOOT_ORGANIZATION_SCOPE);
    }

    let mayInit = true;
    if (PAGE_REGISTRY[pageName]?.organizationScoped === true) {
        try {
            mayInit = await bootPageOrganization(
                bootOrganizations,
            );
        } catch (err) {
            mayInit = false;
            handlePageLoadError(pageName, err);
        }
    }

    // Three self-contained branches — sidebar chrome,
    // palette, and module-import + page-init — each keeps
    // its own marks and error handler. Joined by bare
    // Promise.all before recordPageReady so readyMs still
    // covers chrome (Commandment I). NOT fire-and-forget.
    // Gated pageReady so aborted boots never record
    // ready. Boot spans may overlap (see
    // page-performance.ts); readyMs is the summable truth.
    let pageReady = false;
    const branches: Array<Promise<void>> = [];

    if (PAGE_REGISTRY[pageName]?.layout === 'sidebar') {
        branches.push((async () => {
            markStart(MEASURE_BOOT_SIDEBAR_CHROME);
            try {
                await initSidebarLayout(
                    bootOrganizations,
                );
                markEnd(MEASURE_BOOT_SIDEBAR_CHROME);
            } catch (err) {
                log.warn(
                    'sidebar layout init failed',
                    'core',
                    err,
                );
            }
        })());
    }

    branches.push((async () => {
        markStart(MEASURE_BOOT_COMMAND_PALETTE);
        try {
            await loadAndInitCommandPalette();
            markEnd(MEASURE_BOOT_COMMAND_PALETTE);
        } catch (err) {
            log.warn(
                'command palette init failed',
                'core',
                err,
            );
        }
    })());

    if (mayInit) {
        branches.push((async () => {
            try {
                await initPageModule(pageName);
                pageReady = true;
            } catch (err) {
                handlePageLoadError(pageName, err);
            }
        })());
    }

    await Promise.all(branches);
    if (pageReady) {
        recordPageReady(pageName);
    }
}
