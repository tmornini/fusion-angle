import {
    PAGE_REGISTRY,
    pageAuthMode,
} from './page-registry.ts';
import { getPageName, navigateTo } from './navigation.ts';
import {
    getUrlParams,
    paramsFromQueryString,
    buildQueryString,
} from './adapters/url-params.ts';

// Where a login with no usable ?return= lands. A named
// constant, never a buried ?? 'dashboard': the destination is a
// decision, not a fallback masking absence.
export const DEFAULT_POST_LOGIN_PAGE = 'dashboard';

// The sign-in page's mode parameter: `?mode=forgot` opens it
// in forgot password, where a set-password link that is no
// longer valid sends a person to ask for a new one, and
// `?mode=sign-up` opens it in sign-up, where the landing
// button sends a person, and a sign-up link that is no
// longer valid sends them to ask again.
export const AUTH_MODE_PARAM = 'mode';
export const FORGOT_MODE = 'forgot';
export const SIGN_UP_MODE = 'sign-up';

export interface ReturnTarget {
    readonly page: string;
    readonly params: Record<string, string>;
}

// Encode the current location as one ?return= value: the page
// key, plus its query string when present. navigateTo applies
// the percent-encoding, so this stays the raw "page?a=b" form.
export function encodeReturnTarget(
    page: string,
    params: Record<string, string>,
): string {
    const query = buildQueryString(params);
    return query === '' ? page : `${page}?${query}`;
}

// Decode a ?return= value to a destination, defending against
// open redirects: only a KNOWN, auth-gated page is honored — a
// raw URL, an unknown key, or an exempt page falls to
// DEFAULT_POST_LOGIN_PAGE. An absent return likewise defaults.
export function decodeReturnTarget(
    raw: string | null,
): ReturnTarget {
    if (raw === null) {
        return defaultTarget();
    }
    const queryAt = raw.indexOf('?');
    const page = queryAt === -1 ? raw : raw.slice(0, queryAt);
    const query =
        queryAt === -1 ? '' : raw.slice(queryAt + 1);
    if (!isGatedPage(page)) {
        return defaultTarget();
    }
    return {
        page,
        params: paramsFromQueryString(query),
    };
}

// Bounce an auth-required page to login, carrying a ?return= so
// the user lands back where they started. No-ops on an exempt
// page — the second deadlock / re-entrancy guard: a login-free
// page must never redirect to itself.
export function redirectToLogin(): void {
    const page = getPageName();
    const mode = pageAuthMode(page);
    if (mode === 'public') {
        return;
    }
    if (mode !== 'gated') {
        navigateTo('auth');
        return;
    }
    navigateTo('auth', {
        return: encodeReturnTarget(page, getUrlParams()),
    });
}

function defaultTarget(): ReturnTarget {
    return { page: DEFAULT_POST_LOGIN_PAGE, params: {} };
}

function isGatedPage(page: string): boolean {
    const entry = PAGE_REGISTRY[page];
    return entry !== undefined && entry.requiresAuth !== false;
}
