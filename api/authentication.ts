import {
    EntityNotFoundError,
} from './db.ts';
import type {
    DbAdapter,
} from './db.ts';
import { backedWrite } from './db-backed.ts';
import {
    verifyClientAssertion,
} from './client-assertion.ts';
import {
    type AccessTokenClaims,
    mintAccessToken,
    TOKEN_AUDIENCE,
    verifyAccessToken,
    revokedThroughSeconds,
} from './access-token.ts';
import {
    byAtThenIdAscending,
    generateIdentifier,
} from '../shared/identifier.ts';
import { generateSecret } from
    '../shared/secret.ts';
import { sha256Bytes, sha256Hex } from '../shared/digest.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import {
    nowUtc,
    nowEpochSeconds,
    msSinceUtc,
    MS_PER_SECOND,
    type Id,
    type IdentityTokenEntity,
    type ClientRegistrationEntity,
    type IdentityCredentialEntity,
    type IdentityPiiEntity,
} from '../shared/types.ts';
import {
    pickString,
    validateIdentityCredentialEntity,
    validateDefaultOrganizationBody,
    validateIdentityPiiEntity,
    validateMemberPiiEntity,
    validateOrganizationEntity,
} from './validators.ts';
import { normalizedEmail } from '../shared/mailbox.ts';
import { bodyOf } from './derive-documents.ts';
import {
    planRotation,
    isTokenRevoked,
    chainIdForJti,
    revocationAppends,
    jtiSetsEqual,
} from '../shared/identity-tokens.ts';
import type { RotationPlan } from '../shared/identity-tokens.ts';
import {
    hashPassword,
    NAME_ALREADY_SET,
    NEW_PASSWORD_MIN_LENGTH,
    NEW_PASSWORD_TOO_SHORT,
    verifyPassword,
} from '../shared/password-hash.ts';
import {
    displayNameOf,
    ORGANIZATION_NAME_REFUSED,
    PERSON_NAME_REFUSED,
} from '../shared/text-rules.ts';
import {
    TIER_IDEAS_LIMIT,
    TIER_PROJECTS_LIMIT,
    TIER_SEATS_LIMIT,
} from '../shared/organization-limits.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import {
    quotedAuthParam,
    verifierLine,
    verifierOf,
} from '../shared/http-message/credentials.ts';
import {
    composeClaimRole,
    currentDefaultOrganizationFor,
} from './authorization.ts';
import {
    defaultOrganizationPrefix,
    deriveDefaultOrganization,
} from './derive-default-organization.ts';
import { findFirstByKey } from '../shared/ledger-reduction.ts';
import {
    attemptFor,
    canonicalPath,
    documentHeadAt,
    formStateWrite,
    formWriteMessagePair,
    landStateWrite,
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
    runStateWrite,
    runWrite,
    ownWireOf,
    formAuthMessagePair,
} from './message-pair.ts';
import type {
    AuthMessagePairSeed,
    MessagePair,
    ParentSibling,
    SiblingContext,
    StateAnswerKind,
    StateSibling,
    StateWrite,
    WriteAnswer,
} from './message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import {
    membershipOf,
    membershipsOfIdentity,
    MEMBERSHIPS_PATH,
    storedMembership,
} from './memberships.ts';
import { ORGANIZATIONS_PATH } from './organization-hold.ts';
import {
    landHoldingAddress,
    newPersonSiblings,
} from './invitations-domain.ts';
import {
    addressStandingOf,
    type AddressStanding,
    signUpLinkIsUsed,
    type SignUpRefusal,
    type SignUpToken,
    usedSignUpLinkSibling,
    verifySignUpToken,
} from './sign-up-links.ts';
import {
    credentialsPrefixFor,
    currentPasswordCredential,
    deriveCredentialHeadsFor,
    deriveClientRegistration,
    deriveIdentityKind,
    deriveIdentityPii,
    deriveIdentityPiiRows,
    deriveTokenRevocationsFor,
    identityPrefixFor,
} from './derive-identity-spine.ts';
import {
    IDENTITY_TOKENS_TABLE,
    tokenHeadFor,
    tokenHeadsFor,
    type TokenHead,
} from './derive-identity-tokens.ts';
import {
    judgePasswordTicket,
    PASSWORD_TICKETS_PATH,
    passwordTicketNameOf,
    type TicketAddress,
    type TicketRefusal,
    type TicketVerdict,
} from './password-tickets.ts';
import {
    ApiError,
    HTTP_BAD_REQUEST,
    HTTP_CONFLICT,
    HTTP_UNAUTHORIZED,
    HTTP_FORBIDDEN,
    HTTP_NOT_IMPLEMENTED,
} from '../shared/http-errors.ts';
import {
    REQUEST_HEADERS,
    requestHeaderOf,
} from './request-header-names.ts';
import {
    ACCESS_TTL_SECONDS,
    SESSION_TTL_SECONDS,
} from './token-lifetimes.ts';

// The OAuth 2.1 token + authorize logic, kept out of the route
// table. Each function returns a RESULT (success | failure) — an
// expected grant failure is a handled outcome, not a crash — and
// the route handler maps a failure to its HTTP status. GRANT-
// FIRST: every primitive authenticates the presented grant
// BEFORE any side effect, so a failed grant appends zero rows and
// mints nothing.

export interface TokenResponse {
    readonly access_token: string;
    readonly token_type: 'Bearer';
    readonly expires_in: number;
}

export type TokenResult =
    | {
        readonly ok: true;
        readonly response: TokenResponse;
        // Minted refresh JWT — send-time Set-Cookie only.
        // Never serialized into the stored pair / wire JSON.
        readonly refreshToken: string;
        // The just-stored AUTH pair's id — undefined only for
        // exchangeBearerForOrganization's internal, seedless hop
        // (never a real /authentication/token request, so it
        // forms no AUTH pair; its issued root's OWN event pair
        // still lands, Phase 13 Task 5, but this field tracks
        // the auth-pair id specifically). The dedicated gate
        // arm (api.ts) always supplies a seed, so a result it
        // sees always carries one — resolved by getById.
        readonly messagePairId: string | undefined;
        readonly wire: Response | undefined;
    }
    | {
        readonly ok: false;
        readonly status: number;
        readonly error: string;
    };

function failure(status: number, error: string): TokenResult {
    return { ok: false, status, error };
}

// The two refusals that keep a session inside its end: a
// refresh token signed for longer than a session, and a
// refresh token presented where only an access token may be.
const REFRESH_OUTLIVES_SESSION =
    'refresh token outlives its session';
const REFRESH_IS_NO_EXCHANGE_SUBJECT =
    'refresh token is not an exchange subject';

// An exchange naming no organization, by a subject seated in
// none: there is nowhere to scope its token.
const SUBJECT_HAS_NO_SEAT = 'subject is a member of no organization';

// A set-password ticket's refusal, as the door's result
// carries it: this, then the verdict's kind.
const INVALID_TICKET = 'invalid ticket: ';

// A sign-up link's refusal, as the door's result carries
// it: this, then why (SignUpRefusal).
const INVALID_SIGN_UP_LINK = 'invalid sign-up link: ';

// A revoked chain's refusal, and the two refusals of a
// token by the credential it names, which the wire answers
// as that one: which of the three it was is the log's.
const TOKEN_CHAIN_REVOKED = 'token chain revoked';
const TOKEN_CREDENTIAL_NOT_CURRENT =
    'token credential is not current';
const TOKEN_NAMES_NO_CREDENTIAL = 'token names no credential';

// Grant 401s: named class on the wire; reason stays on the
// TokenResult / AuthorizeResult for logs at the HTTP arm.
// A refused ticket, and a refused sign-up link, is one
// class whatever its kind.
export function wireGrantError(error: string): string {
    if (error.startsWith('invalid client_assertion')) {
        return 'invalid_client';
    }
    if (
        error === TOKEN_CREDENTIAL_NOT_CURRENT
        || error === TOKEN_NAMES_NO_CREDENTIAL
    ) {
        return TOKEN_CHAIN_REVOKED;
    }
    if (
        error === 'invalid credentials'
        || error === 'invalid or used authorization code'
        || error === 'invalid_grant'
        || error === 'missing refresh token'
        || error === REFRESH_OUTLIVES_SESSION
        || error.startsWith(INVALID_TICKET)
        || error.startsWith(INVALID_SIGN_UP_LINK)
    ) {
        return 'invalid_grant';
    }
    // RFC 8693 §2.2.2: an unacceptable subject token is
    // invalid_request.
    if (error === REFRESH_IS_NO_EXCHANGE_SUBJECT) {
        return 'invalid_request';
    }
    return error;
}

const AUTHORIZATION_CODE_TTL_SECONDS = 10 * 60;

// A document the handler mints under a fresh name: it lands
// only where none stands.
const HANDLER_GENESIS = {
    kind: 'genesis', declarer: 'handler',
} as const;

const REFRESH_COOKIE_NAME = 'refresh_token';
const REFRESH_COOKIE_PATH = '/api/authentication';

function refreshCookieAttributes(
    request: Request,
    extra: readonly string[],
): string {
    void request;
    return [
        'HttpOnly',
        'SameSite=Strict',
        'Path=' + REFRESH_COOKIE_PATH,
        ...extra,
        'Secure',
    ].join('; ');
}

export function refreshSetCookie(
    refreshToken: string,
    request: Request,
): string {
    return REFRESH_COOKIE_NAME + '=' + refreshToken
        + '; ' + refreshCookieAttributes(request, []);
}

export function refreshClearCookie(
    request: Request,
): string {
    return REFRESH_COOKIE_NAME + '=; '
        + refreshCookieAttributes(request, ['Max-Age=0']);
}

export function refreshTokenFromCookieHeader(
    header: string | null,
): string {
    if (header === null || header === '') {
        return '';
    }
    for (const part of header.split(';')) {
        const trimmed = part.trim();
        const eq = trimmed.indexOf('=');
        if (eq <= 0) continue;
        const name = trimmed.slice(0, eq).trim();
        if (name !== REFRESH_COOKIE_NAME) continue;
        return trimmed.slice(eq + 1).trim();
    }
    return '';
}

export function basicAuthorization(
    userId: string,
    password: string,
): string {
    if (userId.includes(':')) {
        throw new Error('user-id contains a colon');
    }
    const bytes = new TextEncoder().encode(
        userId + ':' + password,
    );
    let binary = '';
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return 'Basic ' + btoa(binary);
}

export function parseBasic(
    header: string | null,
): {
    readonly userId: string;
    readonly password: string;
} | null {
    if (header === null || header === '') return null;
    const space = header.indexOf(' ');
    if (space <= 0) return null;
    if (header.slice(0, space).toLowerCase() !== 'basic') {
        return null;
    }
    const token = header.slice(space + 1).trim();
    if (token === '') return null;
    let binary: string;
    try {
        binary = atob(token);
    } catch {
        return null;
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    const colon = bytes.indexOf(0x3a);
    if (colon < 0) return null;
    const decoder = new TextDecoder();
    return {
        userId: decoder.decode(bytes.subarray(0, colon)),
        password: decoder.decode(
            bytes.subarray(colon + 1),
        ),
    };
}

function bearerCredential(header: string | null): string {
    if (header === null) return '';
    const space = header.indexOf(' ');
    if (space <= 0) return '';
    if (header.slice(0, space).toLowerCase() !== 'bearer') {
        return '';
    }
    return header.slice(space + 1).trim();
}

const AUTHORIZATION_BODY_FIELDS = [
    'username',
    'password',
    'code',
    'code_verifier',
    'subject_token',
    'actor_token',
    'client_assertion',
] as const;

function credentialRides(
    body: Record<string, unknown>,
): string | null {
    for (const name of AUTHORIZATION_BODY_FIELDS) {
        if (name in body) {
            return name + ' rides the Authorization line';
        }
    }
    if ('refresh_token' in body) {
        return 'refresh_token rides the Cookie line';
    }
    return null;
}

function publicTokenBody(
    response: TokenResponse,
): {
    readonly token_type: 'Bearer';
    readonly expires_in: number;
} {
    return {
        token_type: response.token_type,
        expires_in: response.expires_in,
    };
}

function tokenAnswerFields(
    accessToken: string,
    refreshCookie: string | undefined,
): { readonly name: string; readonly value: string }[] {
    const fields: {
        readonly name: string;
        readonly value: string;
    }[] = [{
        name: 'authentication-info',
        value: quotedAuthParam(
            'access_token', accessToken,
        ),
    }];
    if (refreshCookie !== undefined) {
        fields.push({
            name: 'set-cookie',
            value: refreshCookie,
        });
    }
    return fields;
}

export function attachSetCookie(
    response: Response,
    cookie: string,
): Response {
    const headers = new Headers(response.headers);
    headers.append('Set-Cookie', cookie);
    return new Response(response.body, {
        status: response.status,
        headers,
    });
}

// A token's display name = the identity's PII name when present,
// else the id (a presentation transform at the call site — a
// service identity has no PII). Never a stored default.
async function nameFor(
    adapter: DbAdapter,
    identityId: Id,
): Promise<string> {
    // FLIPPED (Phase 13 Task 8): deriveIdentityPii reads the
    // identity's own /pii prefix — a targeted, identity-keyed
    // read, never a full-ledger scan — and throws
    // EntityNotFoundError('identity_pii', id) on absence (a
    // service identity has no PII) exactly as the row-plane
    // point read it replaces did, so the catch below is
    // unchanged.
    try {
        return (
            await deriveIdentityPii(adapter, identityId)
        ).name;
    } catch (e) {
        if (e instanceof EntityNotFoundError) return identityId;
        throw e;
    }
}

// The subject's reachable orgs and mint-time claim roles —
// one `{type}:{organization_id}` per accepted membership.
// Source of the token's `orgs` claim and the exchange's
// member-check. Mint-time only — the gate reads claims.
export async function subjectClaims(
    adapter: DbAdapter,
    identityId: Id,
): Promise<{
    readonly organizations: Id[];
    readonly roles: string[];
}> {
    const rows = await membershipsOfIdentity(
        adapter, identityId,
    );
    // The name is `<organization>:<identity>`. Equal `at`
    // ties on the organization, which is the chronology
    // already minted from seats.
    rows.sort((left, right) => byAtThenIdAscending(
        { at: left.at, id: left.organization_id },
        { at: right.at, id: right.organization_id },
    ));
    return {
        organizations: rows.map(
            m => m.organization_id,
        ),
        roles: rows.map(
            m => composeClaimRole(
                m.type, m.organization_id,
            ),
        ),
    };
}

// Thin wrapper over subjectClaims for callers that need
// only the reachable organization ids.
export async function subjectOrganizations(
    adapter: DbAdapter,
    identityId: Id,
): Promise<Id[]> {
    return (await subjectClaims(adapter, identityId))
        .organizations;
}

// The org a flat (un-exchanged) token resolves to, server-side,
// and the one an exchange naming none is scoped to — where a
// person with no saved choice lands at sign-in:
// the SET default-organization document if that organization
// is an accepted membership, else PRIMARY (earliest remaining join `at`,
// lex organization id on tie), else null. The gate denies a
// null — there is no global default left to fall back on.
// Revoke does not rewrite the SET document; this read skips
// a SET that is no longer an accepted membership.
export async function identityDefaultOrganization(
    adapter: DbAdapter,
    identityId: Id,
): Promise<Id | null> {
    const events = await deriveDefaultOrganization(
        adapter, identityId,
    );
    const chosen = currentDefaultOrganizationFor(
        events, identityId,
    );
    if (
        chosen !== null
        && await membershipOf(
            adapter, chosen, identityId,
        ) !== null
    ) {
        return chosen;
    }
    return await primaryMembershipOrganization(
        adapter, identityId,
    );
}

// The earliest org an identity joined. Equal join moments
// tie-break to the lowest org id by identifier order, so
// resolution is deterministic.
async function primaryMembershipOrganization(
    adapter: DbAdapter,
    identityId: Id,
): Promise<Id | null> {
    const rows = await membershipsOfIdentity(
        adapter, identityId,
    );
    rows.sort((left, right) => byAtThenIdAscending(
        { at: left.at, id: left.organization_id },
        { at: right.at, id: right.organization_id },
    ));
    const earliest = rows[0];
    return earliest === undefined
        ? null
        : earliest.organization_id;
}

// Where a pair's session ends. A sign-in starts the session,
// so it ends SESSION_TTL_SECONDS after the pair's `iat`; every
// later pair inherits the `exp` of the token it was minted
// from, so no rotation or exchange slides the end.
type SessionEnd =
    | { readonly kind: 'sign-in' }
    | { readonly kind: 'inherited'; readonly expiresAt: number };

function sessionEndAt(iat: number, end: SessionEnd): number {
    switch (end.kind) {
        case 'sign-in':
            return iat + SESSION_TTL_SECONDS;
        case 'inherited':
            return end.expiresAt;
    }
}

// Mint an access + refresh JWT pair. The access token gets a
// fresh short-lived jti; the refresh token carries `refreshJti`
// (its lifecycle is tracked separately in identity_tokens). The
// access token carries claim roles (`{type}:{org}`), the active
// `org` (when exchanged into a tenant), and the reachable
// `orgs` set; the refresh token stays org/role-agnostic so a
// tenant switch re-exchanges and the next access mint re-bakes.
// `iat` is the moment the caller verified its grant at, read
// once; the refresh token lives to the session's end, and the
// access token to the earlier of its own lifetime and that
// end. An inherited end is the `exp` of a token verified at
// `iat`, which verification holds after `iat`, so no pair is
// born expired. Both tokens name `credential`, the password
// credential the session was born from, and every caller
// says which: undefined is a service's token, and no
// person's.
async function mintPair(
    identityId: Id,
    name: string,
    refreshJti: string,
    iat: number,
    end: SessionEnd,
    credential: Id | undefined,
    act?: { sub: Id },
    scope?: {
        organization?: Id;
        organizations?: readonly Id[];
        roles?: readonly string[];
    },
): Promise<{
    readonly response: TokenResponse;
    readonly refreshToken: string;
}> {
    const sessionEnd = sessionEndAt(iat, end);
    const accessExpiresAt = Math.min(
        iat + ACCESS_TTL_SECONDS, sessionEnd,
    );
    const roles = scope?.roles ?? [];
    const accessToken = await mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub: identityId, roles, name, iat,
        ttlSeconds: accessExpiresAt - iat,
        jti: generateIdentifier(),
        ...(act ? { act } : {}),
        ...(scope?.organization ? { organization: scope.organization } : {}),
        ...(scope?.organizations && scope.organizations.length > 0
            ? { organizations: scope.organizations } : {}),
        ...(credential === undefined ? {} : { credential }),
    });
    const refreshToken = await mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub: identityId, roles: [], name, iat,
        ttlSeconds: sessionEnd - iat, jti: refreshJti,
        ...(credential === undefined ? {} : { credential }),
    });
    return {
        response: {
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: accessExpiresAt - iat,
        },
        refreshToken,
    };
}

// Issue a pair on a NEW chain: the refresh jti anchors a fresh
// chain root. Used by grants that start a session without
// consuming a single-use resource. All crypto (jti generation,
// mintPair's HMAC signing, the pairs' hashing) runs before the
// one statement, which lands the root's issued event beside
// the auth pair when seeded. `seed` is undefined for
// exchangeBearerForOrganization's internal, non-route hop (the
// org-switch facade never was an /authentication/token
// request), so that caller lands its chain root with no AUTH
// pair. A fresh jti cannot be taken, so any answer but a
// landing is a fault. `credential` is the presented token's
// own, copied.
async function issueTokenPair(
    adapter: DbAdapter,
    identityId: Id,
    name: string,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed | undefined,
    iat: number,
    end: SessionEnd,
    credential: Id | undefined,
    act?: { sub: Id },
    organization?: Id,
    claims?: {
        readonly organizations: readonly Id[];
        readonly roles: readonly string[];
    },
): Promise<{
    readonly response: TokenResponse;
    readonly refreshToken: string;
    readonly messagePairId: string | undefined;
    readonly wire: Response | undefined;
}> {
    const refreshJti = generateIdentifier();
    const chainId = generateIdentifier();
    const at = nowUtc();
    const resolved = claims ?? await subjectClaims(
        adapter, identityId,
    );
    const minted = await mintPair(
        identityId, name, refreshJti, iat, end, credential, act, {
            ...(organization ? { organization } : {}),
            organizations: resolved.organizations,
            roles: resolved.roles,
        },
    );
    const response = minted.response;
    const messagePair = seed === undefined
        ? undefined
        : await formAuthMessagePair(
            seed, body, identityId,
            publicTokenBody(response),
            seed.operationId, seed.requestId,
            tokenAnswerFields(
                response.access_token, undefined,
            ),
        );
    const issued = tokenSiblingOf({
        jti: refreshJti, identity_id: identityId,
        action: 'issued', chain_id: chainId, at,
    }, []);
    const answer = await runStateWrite(
        adapter,
        messagePair === undefined
            ? {
                kind: 'events',
                context: tokenContextOf(undefined, identityId),
                siblings: [issued],
            }
            : grantWrite(messagePair, [issued]),
    );
    if (answer.outcome !== 'land') {
        throw new Error(
            'a fresh refresh jti was not taken: ' + refreshJti,
        );
    }
    return {
        response,
        refreshToken: minted.refreshToken,
        messagePairId: messagePair?.id,
        wire: messagePair === undefined
            ? undefined
            : ownWireOf(messagePair),
    };
}

// A token event is the next version of its jti's document
// (§6). An issued jti is a handler genesis; a later event
// latches the head its plan read.
function tokenSiblingOf(
    event: Omit<IdentityTokenEntity, 'id'>,
    heads: readonly TokenHead[],
): ParentSibling {
    const path = canonicalPath(
        undefined,
        '/identities/' + event.identity_id + '/tokens/',
    );
    const state = { id: event.jti, ...event };
    if (event.action === 'issued') {
        return {
            method: 'PUT', path, name: event.jti, state,
            condition: HANDLER_GENESIS,
        };
    }
    const head = heads.find(
        (candidate) => candidate.entity.jti === event.jti,
    );
    if (head === undefined) {
        throw new Error(
            'a token event has no head to follow: ' + event.jti,
        );
    }
    return {
        method: 'PUT', path, name: event.jti, state,
        condition: { kind: 'in-order', head: head.pairId },
    };
}

// The ids and the bell a token write shares: the request's
// when one arrived, else fresh ids stamped now for the
// token's own identity, ringing nobody.
function tokenContextOf(
    received: MessagePair | undefined,
    identityId: Id,
): SiblingContext {
    if (received !== undefined) return received;
    return {
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
        requesterIdentityId: identityId,
        requestAt: nowUtc(),
        event: EVENT_FOR_NOBODY,
    };
}

// A grant keeps OAuth's response; its documents ride beside
// it, the token event first.
function grantWrite(
    messagePair: MessagePair,
    siblings: readonly [ParentSibling, ...StateSibling[]],
): StateWrite {
    return {
        kind: 'siblings',
        received: messagePair,
        siblings,
        reader: { sees: 'whole' },
        answer: { kind: 'received' },
    };
}

// Whether `credential` is the identity's current password
// credential and a set: the latest password head by ledger
// order (currentPasswordCredential), never a comparison of
// stamps across documents.
async function isCurrentCredential(
    adapter: DbAdapter,
    identityId: Id,
    credential: Id,
): Promise<boolean> {
    const current = currentPasswordCredential(
        await deriveCredentialHeadsFor(adapter, identityId),
    );
    return current !== null
        && current.entity.id === credential
        && current.entity.status === 'set';
}

// The credential a token names, judged: null when it is
// still the subject's current password credential. A token
// that names none is honored only for a service identity,
// which signs in with its key and holds no password; for a
// person, or for no identity at all, it is refused.
async function tokenCredentialReason(
    adapter: DbAdapter,
    sub: string,
    credential: string | undefined,
): Promise<string | null> {
    if (credential === undefined) {
        return await deriveIdentityKind(adapter, sub) === 'service'
            ? null
            : TOKEN_NAMES_NO_CREDENTIAL;
    }
    return await isCurrentCredential(adapter, sub, credential)
        ? null
        : TOKEN_CREDENTIAL_NOT_CURRENT;
}

// The three revocation controls the refresh and exchange
// doors enforce, in ONE place so every token-accepting mint
// path honors them: the coarse logout-everywhere stamp (a
// token whose iat does not postdate the revocation second is
// dead — shared seconds fail closed), the per-jti chain, and
// the credential the token names, which a set-password, a
// rehash, or a revocation replaces. A mint path that skips
// these would launder a revoked-but-unexpired token into a
// fresh valid pair the gate then accepts. The claims are a
// VERIFIED token's: the credential is the server's own word,
// which no caller can write.
export async function tokenRevocationReason(
    adapter: DbAdapter,
    claims: AccessTokenClaims,
): Promise<string | null> {
    return (await tokenStanding(adapter, claims)).revoked;
}

// A presented token's standing, from its reads: why it is
// revoked, if it is, and whether its jti has a token head.
// Only a refresh token's jti is written to a token document,
// so a head marks a refresh token.
async function tokenStanding(
    adapter: DbAdapter,
    claims: AccessTokenClaims,
): Promise<{
    readonly revoked: string | null;
    readonly headed: boolean;
}> {
    const { sub, iat, jti } = claims;
    // The first read: derived via deriveTokenRevocationsFor,
    // each stamp's `at` no later than the time its pair
    // landed plus the sign-out clock allowance.
    const revs = await deriveTokenRevocationsFor(adapter, sub);
    // The second read is the jti's head: a chain-wide revoke
    // writes a 'revoked' version of every jti, so the
    // presented jti's own head already reflects it.
    const head = await tokenHeadFor(adapter, sub, jti);
    const headed = head !== null;
    const revokedThrough = revokedThroughSeconds(revs, sub);
    if (revokedThrough !== null && iat <= revokedThrough) {
        return { revoked: 'token revoked', headed };
    }
    if (head !== null && isTokenRevoked([head.entity], jti)) {
        return { revoked: TOKEN_CHAIN_REVOKED, headed };
    }
    return {
        revoked: await tokenCredentialReason(
            adapter, sub, claims.credential,
        ),
        headed,
    };
}

// The chain a replay rotation and an explicit revocation
// share: one read of the identity's own token heads, filtered
// to the presented jti's chain. A replay and a revocation act
// on every jti the chain holds, so a jti-only read would
// under-revoke. A jti absent from this identity's collection
// is unknown: chainId null, no heads. The refresh grant
// already verified the JWT (claims.sub); the rotation and
// revocation routes carry the identity on their path. Never
// the whole plane (spec 2026-09-15 exact-read folds § 1).
async function readTokenChainFromLedger(
    db: DbAdapter,
    identityId: Id,
    jti: string,
): Promise<{
    readonly chainId: string | null;
    readonly heads: readonly TokenHead[];
}> {
    const collection = await tokenHeadsFor(db, identityId);
    const chainId = chainIdForJti(
        collection.map((head) => head.entity), jti,
    );
    const heads = chainId === null
        ? []
        : collection.filter(
            (head) => head.entity.chain_id === chainId,
        );
    return { chainId, heads };
}

// The retry budget shared by rotation and revocation (the
// doctrine's default): a diverged or refused attempt retries
// wholly fresh — re-reading, re-planning, and re-forming —
// never reusing a prior attempt's stale snapshot.
const MAX_TOKEN_WRITE_ATTEMPTS = 3;

// Thrown INSIDE an attempt's transaction body when the in-tx
// re-read's jti SET differs from the set the formed write
// covers: a concurrent writer grew the chain between the two
// reads, and a jti the write does not latch would escape it.
// The throw aborts the transaction; the loops below catch
// ONLY this class and retry — any other throw is a real
// failure and must surface, never be mistaken for contention.
class TokenPlanDivergedError extends Error {}

// The outcome of a rotation. 'rotate' carries the successor
// jti and the statement's answer; 'fail' covers reuse and
// unknown — on reuse the whole chain's revocation has
// already landed; 'contended' is three attempts that each
// diverged or did not land.
export type RotationOutcome =
    | {
        readonly kind: 'rotate';
        readonly newJti: string;
        readonly answer: WriteAnswer;
    }
    | { readonly kind: 'fail' }
    | { readonly kind: 'contended' };

// The request a rotation answers: the route answers the
// successor's state, the refresh grant OAuth's response.
export type RotationRequest = {
    readonly received: MessagePair;
    readonly answer: StateAnswerKind;
};

// The heads a rotation plans from: the presented jti's own
// head while it is live or unknown, else its whole chain,
// which a replay revokes.
async function rotationHeads(
    db: DbAdapter,
    identityId: Id,
    presentedJti: string,
): Promise<readonly TokenHead[]> {
    const head = await tokenHeadFor(db, identityId, presentedJti);
    if (head === null) return [];
    if (head.entity.action === 'issued') return [head];
    return (await readTokenChainFromLedger(
        db, identityId, presentedJti,
    )).heads;
}

async function planFromHeads(
    db: DbAdapter,
    identityId: Id,
    presentedJti: string,
    newJti: string,
): Promise<{
    readonly plan: RotationPlan;
    readonly heads: readonly TokenHead[];
    readonly jtis: readonly string[];
}> {
    const heads = await rotationHeads(db, identityId, presentedJti);
    const plan = planRotation(
        heads.map((head) => head.entity),
        presentedJti, newJti, nowUtc(),
    );
    const appends = plan.kind === 'unknown' ? [] : plan.appends;
    return {
        plan,
        heads,
        jtis: appends.map((event) => event.jti),
    };
}

// One attempt's groundwork, outside any transaction: the
// plan from heads and a sibling per event it writes. `newJti`
// survives every attempt unchanged; the chain id is read, not
// minted; only `at` and the pairs are fresh per attempt.
async function planRotationAttempt(
    adapter: DbAdapter,
    identityId: Id,
    presentedJti: string,
    newJti: string,
): Promise<{
    readonly plan: RotationPlan;
    readonly jtis: readonly string[];
    readonly siblings: readonly ParentSibling[];
}> {
    const planned = await planFromHeads(
        adapter, identityId, presentedJti, newJti,
    );
    const appends = planned.plan.kind === 'unknown'
        ? []
        : planned.plan.appends;
    return {
        plan: planned.plan,
        jtis: planned.jtis,
        siblings: appends.map(
            (event) => tokenSiblingOf(event, planned.heads),
        ),
    };
}

// A rotation lands the successor's issued version first, as
// the state the route answers, then the presented jti's
// rotated version.
function rotationWrite(
    request: RotationRequest,
    siblings: readonly ParentSibling[],
): StateWrite {
    const successor = siblings.find(
        (sibling) => sibling.condition.kind === 'genesis',
    );
    const presented = siblings.find(
        (sibling) => sibling.condition.kind === 'in-order',
    );
    if (successor === undefined || presented === undefined) {
        throw new Error(
            'a rotation writes a successor and its parent',
        );
    }
    return {
        kind: 'siblings',
        received: request.received,
        siblings: [successor, presented],
        reader: { sees: 'whole' },
        answer: request.answer,
    };
}

// Plan the rotation, form it, and land it in ONE transaction
// that re-reads the heads first — a concurrent reuse of the
// same jti can not double-rotate. Shared by the refresh grant
// and the POST identities/:id/tokens/:jti/rotation route: one
// truth for the atomic rotate. The received pair lands only
// on the 'rotate' branch; a replay lands the chain's
// revocation alone, and an unknown jti lands nothing. The
// gate serves no stored response for a resend, so a resent
// reuse attempt genuinely re-enters this function and
// re-fails — this function's own re-check IS the reuse
// guard; it must stay live on every call.
//
// The write is formed outside the transaction, which awaits
// only row ops (AGENTS.md). Inside it, the heads are read
// again and their jti SET compared with the formed write's —
// never `kind` alone, since two replays can cover different
// sets if a sibling rotation grew the chain between reads.
// Equal lands the formed write; its latches then judge every
// head it read. A diverged set, or a stale or refused
// statement, is a divergence: re-read, re-plan, three
// attempts, then 'contended' (§6). The view is clientOn, so
// the answer, not a thrown error, carries a refusal.
export async function rotateRefreshJti(
    adapter: DbAdapter,
    identityId: Id,
    presentedJti: string,
    newJti: string,
    request?: RotationRequest,
): Promise<RotationOutcome> {
    const backed = backedWrite(adapter);
    const context = tokenContextOf(request?.received, identityId);
    for (
        let attempt = 0;
        attempt < MAX_TOKEN_WRITE_ATTEMPTS;
        attempt++
    ) {
        const provisional = await planRotationAttempt(
            adapter, identityId, presentedJti, newJti,
        );
        const [first, ...rest] = provisional.siblings;
        if (first === undefined) {
            return { kind: 'fail' as const };
        }
        const formed = await formStateWrite(
            provisional.plan.kind === 'rotate'
                && request !== undefined
                ? rotationWrite(request, provisional.siblings)
                : {
                    kind: 'events',
                    context,
                    siblings: [first, ...rest],
                },
        );
        let answer: WriteAnswer;
        try {
            answer = await backed.backend.transaction(
                'readwrite',
                async (tx) => {
                    const view = backed.clientOn(tx);
                    const fresh = await planFromHeads(
                        view, identityId, presentedJti, newJti,
                    );
                    if (!jtiSetsEqual(
                        fresh.jtis, provisional.jtis,
                    )) {
                        throw new TokenPlanDivergedError();
                    }
                    return landStateWrite(view, formed);
                },
            );
        } catch (e) {
            if (!(e instanceof TokenPlanDivergedError)) {
                throw e;
            }
            continue;
        }
        if (answer.outcome !== 'land') {
            continue;
        }
        return provisional.plan.kind === 'rotate'
            ? {
                kind: 'rotate' as const,
                newJti: provisional.plan.newJti,
                answer,
            }
            : { kind: 'fail' as const };
    }
    return { kind: 'contended' as const };
}

// One revocation attempt's groundwork, outside any
// transaction: the chain's heads and one revoked version per
// jti, the presented jti's first, since the route answers its
// state. An unknown jti plans none.
async function planRevocationAttempt(
    adapter: DbAdapter,
    identityId: Id,
    jti: string,
): Promise<{
    readonly jtis: readonly string[];
    readonly siblings: readonly ParentSibling[];
}> {
    const { chainId, heads } = await readTokenChainFromLedger(
        adapter, identityId, jti,
    );
    const appends = chainId === null
        ? []
        : revocationAppends(
            heads.map((head) => head.entity),
            chainId, identityId, nowUtc(),
        );
    const ordered = [
        ...appends.filter((event) => event.jti === jti),
        ...appends.filter((event) => event.jti !== jti),
    ];
    return {
        jtis: ordered.map((event) => event.jti),
        siblings: ordered.map(
            (event) => tokenSiblingOf(event, heads),
        ),
    };
}

// Revoke every jti in the chain `jti` belongs to (logging out
// one session), answering the presented token's state. The
// write is formed outside, and one transaction re-reads the
// chain's jti set and lands it, so a concurrent rotation
// cannot slip a fresh successor past the revoke: a grown set
// throws and retries, and a successor minted after the read
// moves a head the write latches, so the statement answers
// stale and the attempt retries. Three attempts end in a 409,
// never a silent, incomplete success. A jti this identity
// never held is a refusal: 404, and nothing lands.
export async function revokeTokenChain(
    adapter: DbAdapter,
    identityId: Id,
    jti: string,
    received?: MessagePair,
): Promise<void> {
    const backed = backedWrite(adapter);
    const context = tokenContextOf(received, identityId);
    for (
        let attempt = 0;
        attempt < MAX_TOKEN_WRITE_ATTEMPTS;
        attempt++
    ) {
        const provisional = await planRevocationAttempt(
            adapter, identityId, jti,
        );
        const [first, ...rest] = provisional.siblings;
        if (first === undefined) {
            throw new EntityNotFoundError(
                IDENTITY_TOKENS_TABLE, jti,
            );
        }
        const formed = await formStateWrite(
            received === undefined
                ? {
                    kind: 'events',
                    context,
                    siblings: [first, ...rest],
                }
                : {
                    kind: 'siblings',
                    received,
                    siblings: [first, ...rest],
                    reader: { sees: 'whole' },
                    answer: { kind: 'parent' },
                },
        );
        let answer: WriteAnswer;
        try {
            answer = await backed.backend.transaction(
                'readwrite',
                async (tx) => {
                    const view = backed.clientOn(tx);
                    const fresh = await readTokenChainFromLedger(
                        view, identityId, jti,
                    );
                    if (!jtiSetsEqual(
                        fresh.heads.map(
                            (head) => head.entity.jti,
                        ),
                        provisional.jtis,
                    )) {
                        throw new TokenPlanDivergedError();
                    }
                    return landStateWrite(view, formed);
                },
            );
        } catch (e) {
            if (!(e instanceof TokenPlanDivergedError)) {
                throw e;
            }
            continue;
        }
        if (answer.outcome === 'land') {
            return;
        }
    }
    throw new ApiError(
        'Token chain remained contended at ' + jti,
        HTTP_CONFLICT,
    );
}

// refresh grant: rotate a live refresh jti (retire it, issue a
// successor in the same chain) and mint a new pair. A non-live
// jti is reuse — the whole chain is revoked, then 401. An
// invalid/unknown token mints nothing and appends nothing. The
// successor jti, the TokenResponse (mintPair's HMAC signing),
// and the pair are all resolved PRE-tx — rotateRefreshJti
// already accepts a caller-supplied jti and an optional
// pre-formed pair, appending the pair itself ONLY on the
// 'rotate' branch of its own transaction, so a reuse re-check
// that loses the race discards the pre-minted pair (wasted
// crypto, never observed) rather than ever storing it.
async function grantRefresh(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<TokenResult> {
    const token = refreshTokenFromCookieHeader(
        requestHeaderOf(
            request.headers,
            REQUEST_HEADERS.cookie,
        ),
    );
    // An empty cookie is the anonymous probe. It is not
    // a malformed credential.
    if (token === '') {
        return failure(
            HTTP_UNAUTHORIZED, 'missing refresh token',
        );
    }
    const now = nowEpochSeconds();
    const verified = await verifyAccessToken(token, now);
    if (!verified.valid) {
        return failure(
            HTTP_UNAUTHORIZED, 'invalid refresh token: ' + verified.reason,
        );
    }
    if (
        verified.claims.exp - verified.claims.iat
        > SESSION_TTL_SECONDS
    ) {
        return failure(HTTP_UNAUTHORIZED, REFRESH_OUTLIVES_SESSION);
    }
    const refreshRev = await tokenRevocationReason(
        adapter, verified.claims,
    );
    if (refreshRev !== null) {
        return failure(HTTP_UNAUTHORIZED, refreshRev);
    }
    const claims = await subjectClaims(
        adapter, verified.claims.sub,
    );
    const organization =
        typeof body.organization === 'string'
            ? body.organization
            : '';
    if (organization !== '') {
        if (!claims.organizations.includes(
            organization,
        )) {
            return failure(
                HTTP_FORBIDDEN,
                'subject is not a member of'
                    + ' the organization',
            );
        }
    }
    const newJti = generateIdentifier();
    const name = await nameFor(adapter, verified.claims.sub);
    const minted = await mintPair(
        verified.claims.sub, name, newJti, now,
        { kind: 'inherited', expiresAt: verified.claims.exp },
        verified.claims.credential, undefined, {
            organizations: claims.organizations,
            roles: claims.roles,
            ...(organization !== ''
                ? { organization }
                : {}),
        },
    );
    const response = minted.response;
    const messagePair = await formAuthMessagePair(
        seed, body, verified.claims.sub,
        publicTokenBody(response),
        seed.operationId, seed.requestId,
        tokenAnswerFields(
            response.access_token,
            refreshSetCookie(
                minted.refreshToken, request,
            ),
        ),
    );
    const outcome = await rotateRefreshJti(
        adapter, verified.claims.sub, verified.claims.jti,
        newJti, {
            received: messagePair,
            answer: { kind: 'received' },
        },
    );
    if (outcome.kind === 'rotate') {
        return {
            ok: true,
            response,
            refreshToken: minted.refreshToken,
            messagePairId: messagePair.id,
            wire: ownWireOf(messagePair),
        };
    }
    return failure(HTTP_UNAUTHORIZED, 'refresh token reuse or unknown');
}

// token-exchange (RFC 8693): mint a delegated token where sub =
// the subject and act = the acting party. Both tokens are
// VERIFIED (signature/exp/nbf/aud). Subject equals actor is
// checked next — a cross-party exchange 403s before any
// revocation check. Same-string tokens share one revocation
// check; distinct strings with equal sub check both jtis.
// DELEGATION POLICY: self-delegation ONLY (subject === actor).
// A cross-party exchange has no delegation ledger to authorize
// act-as, so it fails closed — 403, minting nothing — until
// that ledger lands with the server tier.
// The claim shape (sub, act.sub) is frozen now.
async function grantTokenExchange(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed | undefined,
    authorization: string | null,
): Promise<TokenResult> {
    const presented = bearerCredential(authorization);
    const subjectToken = presented;
    const actorToken = presented;
    const now = nowEpochSeconds();
    const sameToken = subjectToken === actorToken;
    const subjectV = await verifyAccessToken(
        subjectToken, now,
    );
    const actorV = sameToken
        ? subjectV
        : await verifyAccessToken(actorToken, now);
    if (!subjectV.valid || !actorV.valid) {
        return failure(
            HTTP_UNAUTHORIZED,
            'token-exchange needs valid'
                + ' subject/actor tokens',
        );
    }
    const subject = subjectV.claims.sub;
    const actor = actorV.claims.sub;
    if (subject !== actor) {
        return failure(
            HTTP_FORBIDDEN,
            'token-exchange is limited to'
                + ' self-delegation'
                + ' (subject must equal actor)',
        );
    }
    // A revocation answers first; then a subject whose jti
    // has a head, which only a refresh token has, is refused.
    const subjectStanding = await tokenStanding(
        adapter, subjectV.claims,
    );
    if (subjectStanding.revoked !== null) {
        return failure(
            HTTP_UNAUTHORIZED, subjectStanding.revoked,
        );
    }
    if (subjectStanding.headed) {
        return failure(
            HTTP_UNAUTHORIZED, REFRESH_IS_NO_EXCHANGE_SUBJECT,
        );
    }
    if (!sameToken) {
        const actorRev = await tokenRevocationReason(
            adapter, actorV.claims,
        );
        if (actorRev !== null) {
            return failure(
                HTTP_UNAUTHORIZED, actorRev,
            );
        }
    }
    const claims = await subjectClaims(
        adapter, subject,
    );
    const named =
        typeof body.organization === 'string'
            ? body.organization
            : '';
    if (named !== '' && !claims.organizations.includes(named)) {
        return failure(
            HTTP_FORBIDDEN,
            'subject is not a member of'
            + ' the organization',
        );
    }
    // An exchange that names no organization is scoped to
    // where the subject lands (identityDefaultOrganization),
    // so a browser with no choice of its own asks the one
    // rule's one home rather than keep a copy of it.
    const organization = named !== ''
        ? named
        : await identityDefaultOrganization(adapter, subject);
    if (organization === null) {
        return failure(HTTP_FORBIDDEN, SUBJECT_HAS_NO_SEAT);
    }
    const name = await nameFor(adapter, subject);
    const issued = await issueTokenPair(
        adapter, subject, name, body, seed, now,
        { kind: 'inherited', expiresAt: subjectV.claims.exp },
        subjectV.claims.credential,
        { sub: actor },
        organization,
        claims,
    );
    return {
        ok: true,
        response: issued.response,
        refreshToken: issued.refreshToken,
        messagePairId: issued.messagePairId,
        wire: issued.wire,
    };
}

// The facade's self-delegation: a caller exchanges its own
// bearer for a token scoped to `org` (subject == actor == the
// caller). Returns 403, minting nothing, when the caller is
// not a member — the gate's tenant fence. This is an INTERNAL
// hop, never a real
// /authentication/token request, so it supplies no seed —
// issueTokenPair forms no AUTH pair for it, exactly as before
// Task 3. Its issued root STILL gets its own event pair (Phase
// 13 Task 5): the row is written either way, so the ledger
// visibility the event pair grants must too.
export async function exchangeBearerForOrganization(
    adapter: DbAdapter,
    bearer: string,
    organization: Id,
): Promise<TokenResult> {
    return grantTokenExchange(
        adapter,
        { organization },
        undefined,
        'Bearer ' + bearer,
    );
}

// A spent assertion's ticket: one document per assertion jti.
const ASSERTION_JTIS_PATH = '/authentication/assertion-jtis/';

// client_credentials via private_key_jwt: a headless client
// authenticates as itself. The client_assertion is REALLY
// verified — JWS signature against the client's registered
// JWKS (RS256/ES256, WebCrypto) plus the RFC 7523 claim
// checks, in api/client-assertion.ts. The spent-jti ticket is
// a handler genesis in the grant's own statement, so a
// replayed assertion finds its ticket taken: the statement
// answers stale, and replay is 401 invalid_grant, nothing
// stored. The token's sub is the client id (a service
// principal).
async function grantClientCredentials(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<TokenResult> {
    const clientId = typeof body.client_id === 'string'
        ? body.client_id
        : '';
    const assertion = bearerCredential(
        requestHeaderOf(
            request.headers,
            REQUEST_HEADERS.authorization,
        ),
    );
    // FLIPPED (clients elimination): the registration facet
    // derive replaces the raw clients row read. An absent OR
    // tombstoned facet ≡ the old null row -> the same 401
    // 'unknown client'; any other fault surfaces (500).
    let client: ClientRegistrationEntity;
    try {
        client = await deriveClientRegistration(
            adapter, clientId,
        );
    } catch (e) {
        if (e instanceof EntityNotFoundError) {
            return failure(
                HTTP_UNAUTHORIZED, 'unknown client',
            );
        }
        throw e;
    }
    if (client.status !== 'active') {
        return failure(HTTP_UNAUTHORIZED, 'client is disabled');
    }
    if (!client.grant_types.split(' ')
        .includes('client_credentials')) {
        return failure(
            HTTP_BAD_REQUEST, 'client may not use client_credentials',
        );
    }
    const now = nowEpochSeconds();
    const verdict = await verifyClientAssertion(
        assertion, client, now,
    );
    if (!verdict.valid) {
        return failure(
            HTTP_UNAUTHORIZED,
            'invalid client_assertion: ' + verdict.reason,
        );
    }
    const replay: TokenResult = failure(
        HTTP_UNAUTHORIZED, 'invalid_grant',
    );
    const name = await nameFor(adapter, clientId);
    const refreshJti = generateIdentifier();
    const chainId = generateIdentifier();
    const at = nowUtc();
    const claims = await subjectClaims(adapter, clientId);
    // A service signs in with its key and holds no password
    // credential, so its tokens name none.
    const minted = await mintPair(
        clientId, name, refreshJti, now, { kind: 'sign-in' },
        undefined, undefined, {
            organizations: claims.organizations,
            roles: claims.roles,
        },
    );
    const response = minted.response;
    const messagePair = await formAuthMessagePair(
        seed, body, clientId, publicTokenBody(response),
        seed.operationId, seed.requestId,
        tokenAnswerFields(
            response.access_token,
            refreshSetCookie(
                minted.refreshToken, request,
            ),
        ),
    );
    const written = await runStateWrite(
        adapter,
        grantWrite(messagePair, [
            tokenSiblingOf({
                jti: refreshJti, identity_id: clientId,
                action: 'issued', chain_id: chainId, at,
            }, []),
            {
                method: 'PUT',
                path: ASSERTION_JTIS_PATH,
                name: verdict.jti,
                state: { exp: verdict.exp },
                condition: HANDLER_GENESIS,
            },
        ]),
    );
    return written.outcome === 'land'
        ? {
            ok: true,
            response,
            refreshToken: minted.refreshToken,
            messagePairId: messagePair.id,
            wire: ownWireOf(messagePair),
        }
        : replay;
}

// sha256(code), the name of the code document at
// /authentication/authorization-codes/.
export async function deriveAuthorizationCodeId(
    code: string,
): Promise<string> {
    return sha256Hex(code);
}

const AUTHORIZATION_CODES_PATH =
    '/authentication/authorization-codes/';
const AUTHORIZATION_CODE_ROUTE =
    'authentication/authorization-codes/:hash';
const AUTHORIZATION_CODE_SEGMENTS: readonly string[] = [
    'authentication',
    'authorization-codes',
    ':hash',
];

// The credential a stored code names. Every code this build
// writes names one, so a code that names none is the
// store's fault, never the redeemer's: it throws, which
// fails the request as a 500, as a malformed stored
// credential does. The error names the pair, never the code.
function storedCodeCredentialOf(
    storedBody: Record<string, unknown>,
    pairId: Id,
): Id {
    const { credential_id: credential } = storedBody;
    if (typeof credential !== 'string' || credential === '') {
        throw new Error(
            'stored authorization code names no credential ('
                + pairId + ')',
        );
    }
    return credential;
}

// authorization_code grant: one redemption of the code
// document. No head, or a DELETE head, is 401 before
// mint. The spend is a latched DELETE in the same
// statement as the issued event and this grant. A code is
// bound to the credential its authorize verified or set:
// where that is no longer the identity's current password
// credential, the code is the same 401, so a code held from
// before a set-password, a rehash, or a revocation mints
// nothing after it. The pair it mints names that credential.
async function grantAuthorizationCode(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<TokenResult> {
    const basic = parseBasic(
        requestHeaderOf(
            request.headers,
            REQUEST_HEADERS.authorization,
        ),
    );
    const code = basic === null ? '' : basic.userId;
    const verifier = basic === null
        ? ''
        : basic.password;
    const now = nowEpochSeconds();
    const invalid: TokenResult = failure(
        HTTP_UNAUTHORIZED, 'invalid or used authorization code',
    );
    const derivedId = await deriveAuthorizationCodeId(code);
    const head = await documentHeadAt(
        adapter, AUTHORIZATION_CODES_PATH, derivedId,
    );
    if (head === null || head.method === 'DELETE') {
        return invalid;
    }
    const stored = await adapter.messagePairs.getById(
        head.id,
    );
    if (
        msSinceUtc(stored.response_at)
        >= AUTHORIZATION_CODE_TTL_SECONDS * MS_PER_SECOND
    ) {
        return invalid;
    }
    const storedBody = bodyOf(stored.response);
    const issuerId = stored.requester_identity_id;
    const clientId = pickString(storedBody, 'client_id');
    const challenge = storedBody.code_challenge;
    const codeChallenge =
        typeof challenge === 'string' && challenge !== ''
            ? challenge
            : undefined;
    // Bind the code to the client that issued it (OAuth 2.1
    // §4.1.3). Absent or wrong client_id is the same 401
    // as unknown, spent, or expired. No mint.
    const redeemingClientId =
        typeof body.client_id === 'string'
            ? body.client_id
            : '';
    if (redeemingClientId !== clientId) {
        return invalid;
    }
    // PKCE S256 (RFC 7636): a stored code_challenge requires
    // code_verifier. Missing or mismatch is the same 401.
    // No challenge preserves redeem without PKCE.
    if (codeChallenge !== undefined) {
        if (verifier === '') return invalid;
        const derived = bytesToBase64Url(
            await sha256Bytes(verifier),
        );
        if (derived !== codeChallenge) {
            return invalid;
        }
    }
    const credential = storedCodeCredentialOf(storedBody, head.id);
    if (!(await isCurrentCredential(adapter, issuerId, credential))) {
        return invalid;
    }
    const refreshJti = generateIdentifier();
    const chainId = generateIdentifier();
    const at = nowUtc();
    const name = await nameFor(adapter, issuerId);
    const claims = await subjectClaims(adapter, issuerId);
    // act.sub = the acting client (RFC 8693). sub stays
    // the user. clientId is already the redeeming client.
    const minted = await mintPair(
        issuerId, name, refreshJti, now, { kind: 'sign-in' },
        credential,
        { sub: clientId }, {
            organizations: claims.organizations,
            roles: claims.roles,
        },
    );
    const response = minted.response;
    const messagePair = await formAuthMessagePair(
        seed, body, issuerId,
        publicTokenBody(response),
        seed.operationId, seed.requestId,
        tokenAnswerFields(
            response.access_token,
            refreshSetCookie(
                minted.refreshToken, request,
            ),
        ),
    );
    const written = await runStateWrite(
        adapter,
        grantWrite(messagePair, [
            tokenSiblingOf({
                jti: refreshJti, identity_id: issuerId,
                action: 'issued', chain_id: chainId, at,
            }, []),
            {
                method: 'DELETE',
                path: AUTHORIZATION_CODES_PATH,
                name: derivedId,
                condition: { kind: 'in-order', head: head.id },
            },
        ]),
    );
    if (written.outcome !== 'land') return invalid;
    return {
        ok: true,
        response,
        refreshToken: minted.refreshToken,
        messagePairId: messagePair.id,
        wire: ownWireOf(messagePair),
    };
}

export const GRANT_TYPES = [
    'authorization_code',
    'refresh',
    'token-exchange',
    'client_credentials',
] as const;
export type GrantType = (typeof GRANT_TYPES)[number];

function isGrantType(value: string): value is GrantType {
    return (GRANT_TYPES as readonly string[]).includes(value);
}

// Dispatch on grant_type. Single-grant primitives are added one
// per commit; an unsupported grant is a clean 400 with no side
// effects. `seed` seeds every grant's own pair — see
// AuthMessagePairSeed and api.ts's dedicated authentication arm.
export async function postToken(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<TokenResult> {
    const ridden = credentialRides(body);
    if (ridden !== null) {
        return failure(HTTP_BAD_REQUEST, ridden);
    }
    const grantType = typeof body.grant_type === 'string'
        ? body.grant_type
        : '';
    if (!isGrantType(grantType)) {
        return failure(
            HTTP_BAD_REQUEST, 'unsupported grant_type: ' + grantType,
        );
    }
    switch (grantType) {
        case 'authorization_code':
            return grantAuthorizationCode(
                adapter, body, seed, request,
            );
        case 'refresh':
            return grantRefresh(
                adapter, body, seed, request,
            );
        case 'token-exchange':
            return grantTokenExchange(
                adapter, body, seed,
                requestHeaderOf(
                    request.headers,
                    REQUEST_HEADERS.authorization,
                ),
            );
        case 'client_credentials':
            return grantClientCredentials(
                adapter, body, seed, request,
            );
    }
}

export interface AuthorizeResponse {
    readonly code: string;
}

export type AuthorizeResult =
    | {
        readonly ok: true;
        readonly response: AuthorizeResponse;
        readonly messagePairId: string;
        readonly wire: Response | undefined;
    }
    | {
        readonly ok: false;
        readonly status: number;
        readonly error: string;
    };

// The identity that owns an email login (null if none).
// Exported so tests/drift-identities.test.ts can prove the
// derived-plane pii rows resolve the SAME identity id this
// reducer would resolve from the row plane — the reducer's own
// bytes are unchanged either way (Phase 13 Task 8).
export function identityByEmail(
    rows: readonly IdentityPiiEntity[],
    email: string,
): Id | null {
    return findFirstByKey(
        rows, p => p.email === email, p => p.id,
    );
}

// A credential's PHC, read through its secrets line (spec
// decision 6), never its state; null when the head carries
// no verifier.
async function passwordVerifierOf(
    adapter: DbAdapter,
    identityId: Id,
    credential: IdentityCredentialEntity,
): Promise<string | null> {
    const secrets = await adapter.messagePairs.getCredentialSecrets(
        credentialsPrefixFor(identityId), credential.id,
    );
    return secrets === null ? null : verifierOf(secrets);
}

// A real PHC over a throwaway secret, hashed ONCE then cached.
// The unknown-user and missing-secret paths verify the
// presented password against THIS before the identical 401, so
// a failed login costs the same PBKDF2 work whether or not the
// user exists — closing the timing channel a uniform 401 body
// cannot. Lazy-init of a derived constant, not a measured cache.
let timingEqualizerPhc: string | null = null;
async function equalizeFailureTiming(
    password: string,
): Promise<void> {
    if (timingEqualizerPhc === null) {
        timingEqualizerPhc =
            await hashPassword('timing-equalizer');
    }
    await verifyPassword(password, timingEqualizerPhc);
}

// Every method answers a code only to a request that binds
// it to a PKCE S256 challenge: a request fault, judged on
// the body alone.
function challengeRefusal(
    body: Record<string, unknown>,
): AuthorizeResult | null {
    const challenge =
        typeof body.code_challenge === 'string'
            ? body.code_challenge
            : '';
    const method =
        typeof body.code_challenge_method === 'string'
            ? body.code_challenge_method
            : '';
    if (challenge === '' || method !== 'S256') {
        return {
            ok: false,
            status: HTTP_BAD_REQUEST,
            error: 'S256 code_challenge is required',
        };
    }
    return null;
}

// The code a method answers, on its authentication-info
// line.
function codeAnswerFields(
    code: string,
): { readonly name: string; readonly value: string }[] {
    return [{
        name: 'authentication-info',
        value: quotedAuthParam('code', code),
    }];
}

// A code document's state: the client it is bound to, the
// credential its authorize verified or set, and the
// challenge its redemption must answer.
function codeStateOf(
    body: Record<string, unknown>,
    credential: Id,
): Record<string, unknown> {
    const state: Record<string, unknown> = {
        client_id: pickString(body, 'client_id'),
        credential_id: credential,
    };
    const presentedChallenge = body.code_challenge;
    if (
        typeof presentedChallenge === 'string'
        && presentedChallenge !== ''
    ) {
        state.code_challenge = presentedChallenge;
    }
    return state;
}

// The password loop: verify username + password, and on success
// issue an authorization code bound to (identity, client). A
// request that lacks S256 is a 400 request fault, no pair.
// Every credential failure returns the SAME 401 (no user
// enumeration) and appends nothing — grant-first, no-op on
// failure. The code is recorded PAIR-ONLY (Phase 13 Task 9:
// the row half retires here — nothing has read
// authorization_codes rows since Task 7). The stored pair
// holds the request and response verbatim (password, code,
// and all) — accepted dev-tier plaintext ledger cost.
async function authorizePassword(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<AuthorizeResult> {
    const unchallenged = challengeRefusal(body);
    if (unchallenged !== null) return unchallenged;
    const basic = parseBasic(
        requestHeaderOf(
            request.headers,
            REQUEST_HEADERS.authorization,
        ),
    );
    const username = normalizedEmail(
        basic === null ? '' : basic.userId,
    );
    const password = basic === null ? '' : basic.password;
    const denied: AuthorizeResult = {
        ok: false, status: HTTP_UNAUTHORIZED, error: 'invalid credentials',
    };
    // FLIPPED (Phase 13 Task 8): the row source is
    // deriveIdentityPiiRows (derive-identity-spine.ts) — one
    // identities collection read plus one PII document read
    // per identity (spec 2026-09-15 § 3), never the whole
    // ledger. Email carries no dedicated index either plane,
    // so the match is still found by walking every live slot.
    // identityByEmail (the reducer) is BYTE-UNCHANGED. An
    // empty username names no one: `''` is the no-address
    // value, never an address to match. The read and the
    // equalizer still run, so its 401 costs what any other
    // does.
    const piiRows = await deriveIdentityPiiRows(adapter);
    const identityId = username === ''
        ? null
        : identityByEmail(piiRows, username);
    if (identityId === null) {
        await equalizeFailureTiming(password);
        return denied;
    }
    // deriveCredentialHeadsFor reads the identity's own
    // /credentials prefix — a targeted, identity-keyed read,
    // never a full-ledger scan. The current password
    // credential is the latest head by ledger order; its
    // verifier comes through the credential's secrets line.
    const credentialHeads =
        await deriveCredentialHeadsFor(adapter, identityId);
    const credential =
        currentPasswordCredential(credentialHeads);
    const secret = credential === null
        ? null
        : await passwordVerifierOf(
            adapter, identityId, credential.entity,
        );
    if (credential === null || secret === null) {
        await equalizeFailureTiming(password);
        return denied;
    }
    if (!(await verifyPassword(password, secret))) {
        return denied;
    }
    // A pbkdf2 verifier is rehashed under a fresh cid in
    // this statement, which becomes the current credential:
    // the code names that one, else the one just verified.
    const rehashCid = secret.startsWith('$pbkdf2-sha256$')
        ? generateIdentifier()
        : undefined;
    const code = generateSecret();
    const response: AuthorizeResponse = { code };
    const messagePair = await formAuthMessagePair(
        seed, body, identityId, undefined,
        seed.operationId, seed.requestId,
        codeAnswerFields(code),
    );
    const codeName = await deriveAuthorizationCodeId(code);
    const codeBody = codeStateOf(
        body, rehashCid ?? credential.entity.id,
    );
    const codePair = await formWriteMessagePair({
        method: 'PUT',
        pathname: AUTHORIZATION_CODES_PATH + codeName,
        routePattern: AUTHORIZATION_CODE_ROUTE,
        routeSegments: AUTHORIZATION_CODE_SEGMENTS,
        pathSegments: [
            'authentication',
            'authorization-codes',
            codeName,
        ],
        headerFields: [],
        body: undefined,
        requesterIdentityId: identityId,
        requestAt: seed.requestAt,
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: codeBody,
        operationId: messagePair.operationId,
        requestId: messagePair.requestId,
        genesis: 'handler',
        emptyRequest: true,
    });
    let rehashMessagePair: MessagePair | undefined;
    if (rehashCid !== undefined) {
        const at = nowUtc();
        const cid = rehashCid;
        const hashed = await hashPassword(password);
        const credBody: Record<string, unknown> = {
            identity_id: identityId,
            kind: 'password',
            status: 'set',
            at,
        };
        rehashMessagePair = await formWriteMessagePair({
            method: 'PUT',
            pathname: '/identities/' + identityId
                + '/credentials/' + cid,
            routePattern:
                'identities/:id/credentials/:cid',
            routeSegments: [
                'identities', ':id', 'credentials', ':cid',
            ],
            pathSegments: [
                'identities', identityId,
                'credentials', cid,
            ],
            headerFields: [],
            body: undefined,
            requesterIdentityId: identityId,
            requestAt: at,
            organization: undefined,
            event: EVENT_FOR_NOBODY,
            responseBody: {
                id: cid,
                ...validateIdentityCredentialEntity(
                    credBody,
                ),
            },
            responseFields: [verifierLine(hashed)],
            operationId: messagePair.operationId,
            requestId: messagePair.requestId,
            genesis: 'handler',
            emptyRequest: true,
        });
    }
    const pairs = rehashMessagePair === undefined
        ? [codePair, messagePair]
        : [rehashMessagePair, codePair, messagePair];
    const written = await runWrite(
        adapter, attemptFor(pairs), pairs,
    );
    // A stale answer names the first stale row; a refused
    // statement states no row, so it cannot say which.
    if (written.outcome === 'stale') {
        throw new Error(
            'authorize statement answered stale: '
                + await written.response.text(),
        );
    }
    if (written.outcome !== 'land') {
        throw new Error(
            'authorize statement answered ' + written.outcome
                + ' for the code document or the rehashed'
                + ' credential',
        );
    }
    return {
        ok: true,
        response,
        messagePairId: messagePair.id,
        wire: ownWireOf(messagePair),
    };
}

const SET_PASSWORD_CONTENDED = 'set-password contended';

function badRequest(error: string): AuthorizeResult {
    return { ok: false, status: HTTP_BAD_REQUEST, error };
}

// Every refusal of a ticket is one 401. The verdict's kind
// rides the result's error to the log the HTTP arm writes;
// wireGrantError answers its class, as sign-in's 401 does.
function ticketRefused(reason: TicketRefusal): AuthorizeResult {
    return {
        ok: false,
        status: HTTP_UNAUTHORIZED,
        error: INVALID_TICKET + reason,
    };
}

type LiveTicket = Extract<TicketVerdict, { kind: 'live' }>;

// A text field of the body as a name rule reads it: the
// string, or '' for anything else, which no name rule
// accepts.
function textField(
    body: Record<string, unknown>,
    key: string,
): string {
    const value = body[key];
    return typeof value === 'string' ? value : '';
}

type NameRuling =
    | {
        readonly ok: true;
        readonly identityPii: Omit<IdentityPiiEntity, 'id'> | undefined;
    }
    | { readonly ok: false; readonly error: string };

// The name rule: a person who holds no identity PII gives a
// name, trimmed, that shared/text-rules.ts accepts, and a
// person who holds identity PII gives none, whatever it
// holds: the link never writes their name. Only a live
// verdict is ruled on, so only the holder of a live ticket
// learns which the person is. The ruling carries the
// identity PII the statement writes, formed here, before any
// transaction: for a person who holds none, the given name,
// the address their seats hold, and an empty phone and bio;
// for one who holds one, none.
function nameRuling(
    body: Record<string, unknown>,
    address: TicketAddress,
): NameRuling {
    if (address.source === 'identity-pii') {
        return 'name' in body
            ? { ok: false, error: NAME_ALREADY_SET }
            : { ok: true, identityPii: undefined };
    }
    const given = displayNameOf(textField(body, 'name'));
    if (given === undefined) {
        return { ok: false, error: PERSON_NAME_REFUSED };
    }
    return {
        ok: true,
        identityPii: validateIdentityPiiEntity({
            name: given, email: address.email, phone: '', bio: '',
        }),
    };
}

// An identity's PII born at its slot, a handler genesis: the
// four keys without `id`, as sign-up stores them. `pii` has
// passed validateIdentityPiiEntity. The slot is a person's,
// not a fresh name, so the genesis is latched never-written:
// stale over any head, a tombstone included. A removed
// identity PII is written, and no statement writes an
// address back over it.
function identityPiiGenesisSibling(
    identityId: Id,
    pii: Omit<IdentityPiiEntity, 'id'>,
): StateSibling {
    return {
        method: 'PUT',
        path: identityPrefixFor(identityId),
        name: PII_DOCUMENT_NAME,
        state: { ...pii },
        condition: { kind: 'never-written', declarer: 'handler' },
    };
}

// The new password's credential, a set under a fresh cid
// with its verifier in its response secrets, and the code
// document that names it: what each redemption lands first.
// The credential leads, since a received answer's parent is
// a handler genesis.
function passwordCodeSiblings(input: {
    readonly identityId: Id,
    readonly cid: Id,
    readonly hashed: string,
    readonly codeName: string,
    readonly codeState: Record<string, unknown>,
    readonly requestAt: string,
}): readonly [ParentSibling, StateSibling] {
    return [
        {
            method: 'PUT',
            path: credentialsPrefixFor(input.identityId),
            name: input.cid,
            state: {
                id: input.cid,
                ...validateIdentityCredentialEntity({
                    identity_id: input.identityId,
                    kind: 'password',
                    status: 'set',
                    at: input.requestAt,
                }),
            },
            responseFields: [verifierLine(input.hashed)],
            condition: HANDLER_GENESIS,
        },
        {
            method: 'PUT',
            path: AUTHORIZATION_CODES_PATH,
            name: input.codeName,
            state: input.codeState,
            condition: HANDLER_GENESIS,
        },
    ];
}

// What one attempt lands beside the received pair, formed
// from the verdict that attempt read.
function redemptionSiblings(input: {
    readonly verdict: LiveTicket,
    readonly ticketName: string,
    readonly identityPii: Omit<IdentityPiiEntity, 'id'> | undefined,
    readonly cid: Id,
    readonly hashed: string,
    readonly codeName: string,
    readonly codeState: Record<string, unknown>,
    readonly requestAt: string,
}): readonly [ParentSibling, ...StateSibling[]] {
    const { verdict, identityPii } = input;
    const { identityId } = verdict;
    const named: StateSibling[] = identityPii === undefined
        ? []
        : [identityPiiGenesisSibling(identityId, identityPii)];
    return [
        ...passwordCodeSiblings({ ...input, identityId }),
        {
            method: 'DELETE',
            path: PASSWORD_TICKETS_PATH,
            name: input.ticketName,
            condition: {
                kind: 'in-order', head: verdict.ticketHeadId,
            },
        },
        ...named,
    ];
}

// method 'set-password': the holder of a mailed link sets
// the password of the ticket's identity, and is answered a
// code as the password method answers. The credential is
// Basic <token>:<new password>. The token is base64url and
// holds no colon, so the first colon ends it and every
// later one is the password's (RFC 7617 §2).
//
// The gate comes first, on the request alone and before any
// read, so no 400 it answers says anything of a token: the
// S256 challenge, the client the code is bound to, and the
// password's length in code points. A header that carries
// no password is under the minimum.
//
// Then the ticket. Every refusal is the one 401, sign-in's
// own bytes, with its kind in the log and nowhere else. It
// is judged before the name rule. The password is hashed
// once, after both, outside any transaction.
//
// Each attempt judges the ticket again, rules on the name
// again, and lands ONE statement: of four rows for a person
// who holds identity PII, or of five for one who holds none:
//   the received pair, asked for by the ticket's identity;
//   the credential, a set under a fresh cid, its verifier
//     in its response secrets (a handler genesis);
//   the code document, which names that credential (a
//     handler genesis);
//   the ticket's DELETE, in order on the head the verdict
//     read, so a ticket redeems once;
//   for a person who holds no identity PII, their identity
//     PII, a handler genesis of the given name and the
//     address their seats' member PII hold.
// A person who holds identity PII lands their statement
// alone, and it writes no identity PII. A person who holds
// none gives a sign-in address, so theirs lands under the
// identity-creation hold, in the one transaction that first
// reads again who holds the address: where that is no longer
// this person, nothing lands. A stale row refuses every row.
// Either way the attempt starts again from the verdict: three
// attempts, then 409. A ticket head that moved is a ticket
// redeemed, which the next verdict refuses with the 401; the
// person's second link redeemed first is a password the next
// verdict refuses as superseded; an address freed and taken
// by another holder is no-address there; a live identity PII
// with an address, landed with no newer credential, is the
// name rule's 400 there, and a tombstone or one with no
// address is no-address. So the 409 is a holder moved under
// the first two attempts, and a third that lands nothing for
// either reason: no verdict follows it.
//
// The statement writes no token row and reads none, so no
// session of the identity can refuse it or grow it. The
// credential it lands ends them instead: every token names
// the credential its session was born from, and the refresh
// and exchange doors refuse one that is no longer current
// (tokenRevocationReason), as the code exchange refuses a
// code from before (grantAuthorizationCode). The session
// this redemption's code mints names the new credential.
// An access token minted before lives out its TTL at the
// bearer gate, which reads claims alone.
//
// RESIDUAL, named and not closed here. For a person who
// holds identity PII, no row latches the ticket's third
// liveness condition, that no password credential of the
// identity landed after it: the credential is a genesis
// under a fresh cid, and no head stands for "the identity's
// latest credential". A credential that lands after this
// attempt's verdict and before its statement is not seen,
// so this set lands after it and, by ledger order,
// outranks it: a revocation an organization admin landed in
// that window, or a set from a second live ticket of the
// same identity. The mailbox's holder could ask for a link
// after either and set a password anyway. For a person who
// holds none, a second ticket's set lands their identity
// PII, so this statement's genesis is stale and its next
// verdict is `superseded`.
//
// Nor is the statement in order on the identity PII head of
// a person who holds one: it writes them none, so a removal
// in that same window does not refuse it.
async function authorizeSetPassword(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<AuthorizeResult> {
    const unchallenged = challengeRefusal(body);
    if (unchallenged !== null) return unchallenged;
    const cid = generateIdentifier();
    const codeState = codeStateOf(body, cid);
    const basic = parseBasic(
        requestHeaderOf(
            request.headers,
            REQUEST_HEADERS.authorization,
        ),
    );
    const token = basic === null ? '' : basic.userId;
    const password = basic === null ? '' : basic.password;
    if ([...password].length < NEW_PASSWORD_MIN_LENGTH) {
        return badRequest(NEW_PASSWORD_TOO_SHORT);
    }
    const ticketName = await passwordTicketNameOf(token);
    const first = await judgePasswordTicket(
        adapter, ticketName, seed.requestAt,
    );
    if (first.kind === 'refused') return ticketRefused(first.reason);
    const firstName = nameRuling(body, first.address);
    if (!firstName.ok) return badRequest(firstName.error);
    const hashed = await hashPassword(password);
    const code = generateSecret();
    const codeName = await deriveAuthorizationCodeId(code);
    const backed = backedWrite(adapter);
    for (
        let attempt = 0;
        attempt < MAX_TOKEN_WRITE_ATTEMPTS;
        attempt++
    ) {
        const verdict = await judgePasswordTicket(
            adapter, ticketName, seed.requestAt,
        );
        if (verdict.kind === 'refused') {
            return ticketRefused(verdict.reason);
        }
        const named = nameRuling(body, verdict.address);
        if (!named.ok) return badRequest(named.error);
        const messagePair = await formAuthMessagePair(
            seed, body, verdict.identityId, undefined,
            seed.operationId, seed.requestId,
            codeAnswerFields(code),
        );
        const write = grantWrite(messagePair, redemptionSiblings({
            verdict,
            ticketName,
            identityPii: named.identityPii,
            cid,
            hashed,
            codeName,
            codeState,
            requestAt: seed.requestAt,
        }));
        const { address } = verdict;
        const answer = address.source === 'member-pii'
            ? await landHoldingAddress(
                backed, address.email, verdict.identityId,
                await formStateWrite(write),
            )
            : await runStateWrite(adapter, write);
        if (answer !== 'diverged' && answer.outcome === 'land') {
            return {
                ok: true,
                response: { code },
                messagePairId: messagePair.id,
                wire: ownWireOf(messagePair),
            };
        }
    }
    return {
        ok: false,
        status: HTTP_CONFLICT,
        error: SET_PASSWORD_CONTENDED,
    };
}

const SIGN_UP_CONTENDED = 'sign-up contended';

// Every refusal of a sign-up link is one 401, as a refused
// ticket is: its reason rides the result's error to the log,
// and wireGrantError answers sign-in's class.
function signUpRefused(reason: SignUpRefusal): AuthorizeResult {
    return {
        ok: false,
        status: HTTP_UNAUTHORIZED,
        error: INVALID_SIGN_UP_LINK + reason,
    };
}

type LiveSignUpLink = Extract<SignUpToken, { kind: 'live' }>;

type SignUpJudgment =
    | { readonly kind: 'refused'; readonly reason: SignUpRefusal }
    | Exclude<AddressStanding, { kind: 'account' }>;

// What the ledger says of a verified link: used, then an
// address with an account, then the standing it redeems at.
async function judgeSignUp(
    db: DbAdapter,
    link: LiveSignUpLink,
): Promise<SignUpJudgment> {
    if (await signUpLinkIsUsed(db, link.jti)) {
        return { kind: 'refused', reason: 'used' };
    }
    const standing = await addressStandingOf(db, link.email);
    return standing.kind === 'account'
        ? { kind: 'refused', reason: 'has-account' }
        : standing;
}

// What one attempt lands beside the received pair, formed
// from the standing that attempt read.
function signUpSiblings(input: {
    readonly standing: Exclude<SignUpJudgment, { kind: 'refused' }>,
    readonly identityId: Id,
    readonly organizationId: Id,
    readonly link: LiveSignUpLink,
    readonly email: string,
    readonly name: string,
    readonly organizationName: string,
    readonly cid: Id,
    readonly hashed: string,
    readonly codeName: string,
    readonly codeState: Record<string, unknown>,
    readonly requestAt: string,
}): readonly [ParentSibling, ...StateSibling[]] {
    const { standing, identityId, organizationId, email } = input;
    const seat = membershipNameOf(organizationId, identityId);
    const pii = identityPiiGenesisSibling(
        identityId,
        validateIdentityPiiEntity({
            name: input.name, email, phone: '', bio: '',
        }),
    );
    const person: StateSibling[] = standing.kind === 'free'
        ? [...newPersonSiblings(identityId), pii]
        : [pii];
    return [
        ...passwordCodeSiblings(input),
        usedSignUpLinkSibling(input.link.jti, input.link.exp),
        ...person,
        {
            method: 'PUT',
            path: ORGANIZATIONS_PATH,
            name: organizationId,
            state: {
                id: organizationId,
                ...validateOrganizationEntity({
                    name: input.organizationName,
                    domain: '',
                    next_billing: '',
                    seats: TIER_SEATS_LIMIT,
                    projects_limit: TIER_PROJECTS_LIMIT,
                    ideas_limit: TIER_IDEAS_LIMIT,
                }),
            },
            condition: HANDLER_GENESIS,
        },
        {
            method: 'PUT',
            path: MEMBERSHIPS_PATH,
            name: seat,
            state: storedMembership({
                id: seat,
                organization_id: organizationId,
                identity_id: identityId,
                type: 'admin',
                state: 'accepted',
                at: input.requestAt,
            }),
            condition: HANDLER_GENESIS,
        },
        {
            method: 'PUT',
            path: membershipProfilePathOf(seat),
            name: PII_DOCUMENT_NAME,
            state: {
                ...validateMemberPiiEntity({
                    name: input.name, email, phone: '', bio: '',
                }),
            },
            condition: HANDLER_GENESIS,
        },
        {
            method: 'PUT',
            path: defaultOrganizationPrefix(identityId),
            name: '',
            state: {
                id: identityId,
                ...validateDefaultOrganizationBody({
                    organization_id: organizationId,
                }),
            },
            condition: HANDLER_GENESIS,
        },
    ];
}

// method 'sign-up': the holder of a mailed sign-up link
// makes an account at the link's address, and an
// organization they administer, and is answered a code as
// the password method answers. The credential is Basic
// <token>:<new password>; the token is a JWT, whose three
// base64url segments hold no colon (RFC 7617 §2). The body
// names the person and the organization.
//
// The gate comes first, on the request alone and before any
// read, so no 400 it answers says anything of a link: the
// S256 challenge, the client the code is bound to, the
// password's length in code points, the person's name, and
// the organization's name (shared/text-rules.ts).
//
// Then the token, with no read until its signature holds
// (api/sign-up-links.ts), then the ledger: the link used,
// then an address with an account. Every refusal is the one
// 401, sign-in's own bytes, with its kind in the log and
// nowhere else. The address is the verified link's, which
// verify admits only normalized; the request never names
// one. The password is
// hashed once, after all of that, outside any transaction.
//
// Each attempt judges the link again, forms its rows, and
// lands them in one transaction that first takes the
// identity-creation hold and reads again who holds the
// address. ONE statement, of ten rows for a free address
// or nine for an invitation's person:
//   the received pair, asked for by the person it makes or
//     completes;
//   the credential, a set under a fresh cid, its verifier
//     in its response secrets (a handler genesis);
//   the code document, which names that credential;
//   the used mark, named by the verified jti, a genesis, so
//     a link redeems once even after its account's PII is
//     removed;
//   for a free address, the identity and its PII, each a
//     genesis; for an invitation's person, whose identity
//     PII was never written, that PII alone. Either PII is
//     a genesis of the typed name, the link's address, and
//     an empty phone and bio;
//   the organization's document, whose first row names the
//     person, so it is young (isYoungOrganization);
//   the membership, accepted, `admin`, dated the request's
//     stamp;
//   the seat's member PII, a genesis: the typed name, the
//     link's address, and an empty phone and bio;
//   the default-organization document, naming the new
//     organization, so no earlier seat moves where they
//     land.
// An attempt whose second read finds another holder, or
// whose statement goes stale, lands nothing and starts
// again: three attempts, then 409. So two redemptions of one
// link land one mark, and the loser reads it used; two links
// for one address are put in order by the hold, and the
// loser reads an account; an invitation that lands first
// made the person this completes; and a set-password link
// of the same person writes the identity PII genesis this
// latches, so whichever lands second goes stale and is
// refused: a sign-up reads an account, and a set-password
// the other's credential.
//
// The statement's first row rings no organization, so the
// write budget charges it to the person's sign-ins
// (api/write-budget.ts).
//
// RESIDUAL, named and not closed here. Sign-up does not
// complete an unclaimed person who already holds a
// default-organization document: that row is a genesis
// here, so every attempt goes stale and the answer is 409,
// the link still live. No door makes such a person
// today; one that seats a person with no password must make
// this statement latch or leave that head.
async function authorizeSignUp(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<AuthorizeResult> {
    const unchallenged = challengeRefusal(body);
    if (unchallenged !== null) return unchallenged;
    const cid = generateIdentifier();
    const codeState = codeStateOf(body, cid);
    const basic = parseBasic(
        requestHeaderOf(
            request.headers,
            REQUEST_HEADERS.authorization,
        ),
    );
    const token = basic === null ? '' : basic.userId;
    const password = basic === null ? '' : basic.password;
    if ([...password].length < NEW_PASSWORD_MIN_LENGTH) {
        return badRequest(NEW_PASSWORD_TOO_SHORT);
    }
    const name = displayNameOf(textField(body, 'name'));
    if (name === undefined) return badRequest(PERSON_NAME_REFUSED);
    const organizationName = displayNameOf(
        textField(body, 'organization_name'),
    );
    if (organizationName === undefined) {
        return badRequest(ORGANIZATION_NAME_REFUSED);
    }
    const link = await verifySignUpToken(token, seed.requestAt);
    if (link.kind === 'refused') return signUpRefused(link.reason);
    const { email } = link;
    const first = await judgeSignUp(adapter, link);
    if (first.kind === 'refused') return signUpRefused(first.reason);
    const hashed = await hashPassword(password);
    const code = generateSecret();
    const codeName = await deriveAuthorizationCodeId(code);
    const organizationId = generateIdentifier();
    const newIdentityId = generateIdentifier();
    const backed = backedWrite(adapter);
    for (
        let attempt = 0;
        attempt < MAX_TOKEN_WRITE_ATTEMPTS;
        attempt++
    ) {
        const standing = await judgeSignUp(adapter, link);
        if (standing.kind === 'refused') {
            return signUpRefused(standing.reason);
        }
        const heldBy = standing.kind === 'unclaimed'
            ? standing.identityId
            : undefined;
        const identityId = heldBy ?? newIdentityId;
        const messagePair = await formAuthMessagePair(
            seed, body, identityId, undefined,
            seed.operationId, seed.requestId,
            codeAnswerFields(code),
        );
        const formed = await formStateWrite(grantWrite(
            messagePair,
            signUpSiblings({
                standing, identityId, organizationId, link, email,
                name, organizationName, cid, hashed,
                codeName, codeState,
                requestAt: seed.requestAt,
            }),
        ));
        const answer = await landHoldingAddress(
            backed, email, heldBy, formed,
        );
        if (answer !== 'diverged' && answer.outcome === 'land') {
            return {
                ok: true,
                response: { code },
                messagePairId: messagePair.id,
                wire: ownWireOf(messagePair),
            };
        }
    }
    return {
        ok: false,
        status: HTTP_CONFLICT,
        error: SIGN_UP_CONTENDED,
    };
}

// Interactive front door. The password loop, the
// set-password redemption, and the sign-up redemption are
// real; passkey, provider-IdP,
// and corporate-OIDC are documented 501 SEAMS — the real
// ceremony lands with the server tier.
export async function postAuthorize(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<AuthorizeResult> {
    const ridden = credentialRides(body);
    if (ridden !== null) {
        return {
            ok: false,
            status: HTTP_BAD_REQUEST,
            error: ridden,
        };
    }
    const method = typeof body.method === 'string'
        ? body.method
        : '';
    switch (method) {
        case 'password':
            return authorizePassword(
                adapter, body, seed, request,
            );
        case 'set-password':
            return authorizeSetPassword(
                adapter, body, seed, request,
            );
        case 'sign-up':
            return authorizeSignUp(
                adapter, body, seed, request,
            );
        case 'passkey':
        case 'provider':
        case 'oidc':
            return {
                ok: false, status: HTTP_NOT_IMPLEMENTED,
                error: method + ' auth is a server-tier seam',
            };
        default:
            return {
                ok: false, status: HTTP_BAD_REQUEST,
                error: 'unsupported method: ' + method,
            };
    }
}
