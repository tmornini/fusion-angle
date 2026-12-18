import {
    nowEpochSeconds,
    type Id,
} from '../shared/types.ts';
import {
    verifyAccessToken,
    principalFromClaims,
    ANONYMOUS_ID,
    type Principal,
} from './access-token.ts';
import type {
    FramedContext,
    AuthenticatedContext,
    RequestContext,
} from './request-context.ts';
import {
    REQUEST_HEADERS,
    requestHeaderOf,
} from './request-header-names.ts';
import {
    HTTP_FORBIDDEN,
} from '../shared/http-errors.ts';
import { MISSING_BEARER_TOKEN } from './bearer-challenge.ts';
import {
    projectClaimRolesForOrganization,
    isPermitted,
} from './authorization.ts';
import {
    identityDefaultOrganization,
} from './authentication.ts';

// Forgot password: anyone asks for a set-password link for
// an address (api/forgot-password.ts).
export const PASSWORD_TICKETS_ROUTE =
    'authentication/password-tickets/';

// Sign-up: anyone asks for a sign-up link for an address
// (api/sign-up-request.ts).
export const SIGN_UPS_ROUTE = 'authentication/sign-ups/';

// The doors that take { email } from anyone, answer before
// any read, and mail a link: forgot password and sign-up.
// Each reads no credential, takes POST alone, and refuses a
// body in the same words.
export const MAILED_LINK_ROUTES: ReadonlySet<string> = new Set([
    PASSWORD_TICKETS_ROUTE,
    SIGN_UPS_ROUTE,
]);

// Authenticate at the one chokepoint. Match is pure and
// first, but authentication runs BEFORE the no-match 404 —
// an unauthenticated caller to ANY non-exempt path
// (including unknown and retired) gets 401, never a route-
// topology oracle. A 401 states only "no valid credentials."
// Resource existence (404) is shown only to an authenticated
// caller (or on a bearer-exempt route). The authentication
// grant surface is permanently exempt — a caller cannot hold
// a token before minting one, and neither can one who has
// lost the password that mints it, so forgot password is
// exempt too, and so is sign-up, asked before an account
// exists. Exempt-from-the-gate is NOT the same as
// unauthenticated — it is a single audited surface; any
// addition here is security-sensitive. Each member is
// throttled per client address (server/throttle.ts).
export const AUTHENTICATION_ROUTES: ReadonlySet<string> =
    new Set([
        'authentication/token',
        'authentication/authorize',
        PASSWORD_TICKETS_ROUTE,
        SIGN_UPS_ROUTE,
    ]);

// The gate answers this route before authentication. It is
// not in AUTHENTICATION_ROUTES, so it is not throttled and
// reads no proxy line.
export const STATUS_ROUTE = 'status';

export async function authenticateRequest(
    ctx: FramedContext,
    request: Request,
): Promise<AuthenticatedContext | string> {
    const header = requestHeaderOf(
        request.headers,
        REQUEST_HEADERS.authorization,
    );
    if (header === null
        || !header.startsWith('Bearer ')) {
        return MISSING_BEARER_TOKEN;
    }
    const token = header.slice('Bearer '.length);
    const now = nowEpochSeconds();
    const result = await verifyAccessToken(token, now);
    if (!result.valid) {
        return result.reason;
    }
    if (result.claims.sub === ANONYMOUS_ID) {
        return 'anonymous principal not authenticated';
    }
    // Per-request revocation retired: mint/refresh/exchange
    // still consult the revocation ledger. A revoked access
    // token works until exp (≤ ACCESS_TTL_SECONDS) — the
    // NAMED ≤15-min staleness covenant.
    return {
        ...ctx,
        principal: principalFromClaims(result.claims),
        tokenExpiresAt: result.claims.exp,
    };
}

type FenceResult =
    | { ok: true; ctx: RequestContext }
    | { ok: false; error: string; status: number };

// The fence step: every authenticated request resolves an
// organization ONCE here — the verified token claim, else the
// identity's default (its set choice, else primary membership)
// — and rides the vessel for authz. A flat token whose
// identity resolves to no organization is DENIED: there is no
// global default to fall back on.
//
// NAMED COVENANT (membership/role/revocation staleness):
// membership and roles come from token claims, not live
// identity-spine reads. De-membership, demotion, and
// logout-everywhere bite at the next mint/refresh/exchange
// or access-token expiry — ≤ ACCESS_TTL_SECONDS (15 min) —
// not on the very next request. Ownership probes
// (resolveGlobalOwner) remain
// message-plane reads. Phase Final Task 5 retired the
// store decorator: handlers receive ctx.base;
// message-plane tenancy rides path.
export async function fenceRequest(
    ctx: AuthenticatedContext,
): Promise<FenceResult> {
    const organization = ctx.principal.organization
        ?? await identityDefaultOrganization(
            ctx.base, ctx.principal.id,
        );
    if (organization === null) {
        return {
            ok: false,
            error: 'forbidden: identity has no'
                + ' organization',
            status: HTTP_FORBIDDEN,
        };
    }
    const memberOrganizations =
        callerOrganizationIdsFromClaims(ctx.principal);
    if (!memberOrganizations.has(organization)) {
        return {
            ok: false,
            error: 'forbidden: no longer a member'
                + ' of this organization',
            status: HTTP_FORBIDDEN,
        };
    }
    const roles = projectClaimRolesForOrganization(
        ctx.principal.roles, organization,
    );
    return {
        ok: true,
        ctx: {
            ...ctx,
            organization,
            memberOrganizations,
            roles,
        },
    };
}

export function authorizeRequest(
    ctx: RequestContext,
): string | null {
    if (isPermitted(ctx.method, ctx.pathname, ctx.roles)) {
        return null;
    }
    return 'forbidden: ' + ctx.method + ' ' + ctx.pathname
        + ' requires a role this principal lacks';
}

// The PII facet of an identity's subtree. GET is self or
// admin; writes are self or admin (member management).
// Mirrors the tree-ownership check of
// /identities/:id/default-organization, widened to admin.
export function authorizeIdentityPii(
    ctx: RequestContext,
    targetId: string,
): string | null {
    if (ctx.principal.id === targetId) {
        return null;
    }
    if (ctx.roles.includes('admin')) {
        return null;
    }
    if (ctx.method === 'GET') {
        return 'forbidden: an identity may read only'
            + ' its own pii';
    }
    return "forbidden: writing another identity's"
        + ' pii requires an admin role';
}

// The orgs a caller can reach, from the token's organizations
// claim (mint-time membership snapshot). Shared by the
// organizations/:id read fence in handleRequest.
// Staleness is the NAMED ≤15-min covenant.
export function callerOrganizationIdsFromClaims(
    principal: Principal,
): Set<Id> {
    return new Set(principal.organizations ?? []);
}

// Parse a request body that must be a JSON OBJECT. Valid JSON
// that is not an object (null, number, string, array) is the
// same client fault as malformed JSON — both stop at the 400
// gate, neither reaches the domain boundary.
type ParsedBody =
    | { ok: true; body: Record<string, unknown> }
    | { ok: false };

function parseObjectText(
    text: string,
): ParsedBody {
    if (text === '') {
        return { ok: false };
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return { ok: false };
    }
    if (
        typeof parsed !== 'object'
        || parsed === null
        || Array.isArray(parsed)
    ) {
        return { ok: false };
    }
    return {
        ok: true,
        body: parsed as Record<string, unknown>,
    };
}

export function parseObjectBody(
    bytes: Uint8Array,
): ParsedBody {
    return parseObjectText(
        new TextDecoder().decode(bytes),
    );
}
