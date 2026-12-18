import type { RequestContext } from './request-context.ts';
import type { Id, OrganizationEntity } from '../shared/types.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import { principalFromToken } from
    '../shared/access-token-decode.ts';
import {
    STORAGE_KEY_ACTIVE_ORGANIZATION_ID,
} from './session-storage-keys.ts';
import {
    authParam,
    refusedDoor,
} from './authentication.ts';
import { getOrganizations } from './organizations.ts';

// localStorage slot for the active organization id — the
// CLIENT-side org vessel. We persist the org id, NEVER the
// token (a 15-min TTL would rot it); boot re-exchanges a
// fresh scoped token from this id. Alias of
// STORAGE_KEY_ACTIVE_ORGANIZATION_ID for call sites that
// speak the domain name.
export const ACTIVE_ORGANIZATION_ID =
    STORAGE_KEY_ACTIVE_ORGANIZATION_ID;

// Exchange the held bearer for a token scoped to
// `organization` via the real OAuth token-exchange (RFC 8693
// self-delegation: subject == actor == the caller), or, where
// it is null, to the identity's default, which the server
// resolves. The server fences on membership — a non-member
// exchange is a 403 that mints nothing, surfaced here as a
// thrown error. Returns the scoped access token; the caller
// installs it as the per-tab session, kept free of that global
// side effect so it stays testable (mirrors postPasswordLogin).
export async function postOrganizationSessionExchange(
    ctx: RequestContext,
    subjectToken: string,
    organization: Id | null,
): Promise<string> {
    const answered = await ctx.POSTUnauthenticated(
        'authentication/token', {
            grant_type: 'token-exchange',
            ...(organization === null ? {} : { organization }),
        },
        [[
            'authorization',
            'Bearer ' + subjectToken,
        ]],
    );
    const refused = refusedDoor(answered);
    if (refused !== null) throw refused;
    const accessToken = authParam(answered, 'access_token');
    if (accessToken === null) {
        throw new Error(
            'authentication-info lacks access_token',
        );
    }
    return accessToken;
}

// The switcher is an honest affordance only when there is a
// real choice — two or more reachable orgs.
export function shouldShowOrganizationSwitcher(
    organizations: readonly { id: string }[],
): boolean {
    return organizations.length >= 2;
}

// A flat session, scoped: the token, the organization it names,
// and the identity's live seats as getOrganizations reads them.
export interface ActiveOrganizationSession {
    readonly token: string;
    readonly organization: Id;
    readonly organizations: readonly HttpMessage<OrganizationEntity>[];
}

// Scope a flat session, at boot and in recovery. The exchange
// names `chosen` — the browser's saved choice, or a recovering
// request's own organization — while it is still a seat, and
// otherwise names none, so the server scopes the token to where
// the person lands (identityDefaultOrganization): the chosen
// default while it is a seat, else the earliest seat. That rule
// has one home, and the client keeps no copy of it. An
// identity with no seat exchanges nothing: null.
export async function postActiveOrganizationExchange(
    ctx: RequestContext,
    flatToken: string,
    chosen: Id | null,
): Promise<ActiveOrganizationSession | null> {
    const organizations = await getOrganizations(ctx);
    const reachable = organizations.map(o => o.body().toValue().id);
    if (reachable.length === 0) return null;
    const token = await postOrganizationSessionExchange(
        ctx, flatToken,
        chosen !== null && reachable.includes(chosen) ? chosen : null,
    );
    const organization = principalFromToken(token).organization;
    if (organization === undefined) {
        throw new Error(
            'a session exchange answered a token scoped to no'
            + ' organization',
        );
    }
    return { token, organization, organizations };
}
