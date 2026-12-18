import {
    assert,
    assertEquals,
    assertMatch,
    assertNotStrictEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { GET } from './in-page-facade.ts';
import { seedRootAdmin } from './root-admin-fixture.ts';
import {
    claimToken, devToken, FIXTURE_CREDENTIAL, reachableToken,
} from './token-fixtures.ts';
import {
    seededMockDb, testHashPassword,
} from './mock-seed.ts';
import {
    compareIdentifiers,
    generateIdentifier,
} from '../shared/identifier.ts';
import { partBodiesOf } from './http-fixtures.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    makeAssertionSigner,
} from './client-assertion-fixtures.ts';
import {
    decodeAccessToken,
    mintAccessToken,
    TOKEN_AUDIENCE,
} from '../api/access-token.ts';
import {
    runWrite,
    attemptFor,
    formWriteMessagePair,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import {
    nowEpochSeconds,
    nowUtc,
    resetClock,
    setClockForTest,
} from '../shared/types.ts';
import { seedOrganizationDocument } from './test-fixtures.ts';
import {
    basicAuthorization,
    deriveAuthorizationCodeId,
    subjectClaims,
} from '../api/authentication.ts';
import { membershipOf } from '../api/memberships.ts';
import { landMembership } from
    './membership-fixtures.ts';
import {
    deriveIdentityTokensFor,
} from '../api/derive-identity-tokens.ts';
import { sha256Bytes } from '../shared/digest.ts';
import {
    seedAuthorizationCodeMessagePair,
} from './authorization-code-fixtures.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import {
    seedClientRegistration,
    seedClientRegistrationTombstone,
    seedFixtureCredential,
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import {
    framedRequest,
    presentedFields,
    withoutCredentialFields,
} from './http-fixtures.ts';
import { operationIdHeader } from './operation-id-header.ts';

const BASE = 'http://localhost';

const INVALID_CODE_ERROR = 'invalid_grant';

async function freshDb() {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    return db;
}

// Below-facade pair formation (the member-fixtures.ts idiom):
// the token-exchange org-scoping tests below authorize through
// memberships/role_grants once they derive from the message plane,
// so a raw row here would go derivation-invisible. Every
// id/field value stays IDENTICAL to the raw puts these replace —
// only the write mechanism changes.
async function seedMembershipMessagePair(
    db: MemoryDbAdapter,
    _id: string,
    body: Record<string, unknown>,
): Promise<void> {
    const organization = body.organization_id as string;
    // A real organizations/:id document (Phase 13 Task 3's
    // fixture prerequisite; seedOrganizationDocument is idempotent
    // — a no-op on a repeat organization id) — a membership pair
    // with no document for its own org stays derivation-invisible
    // to deriveMembershipsForIdentity's own enumerate-then-probe
    // (via deriveOrganizations).
    await seedOrganizationDocument(db, organization, organization);
    await seedSeat(
        db,
        String(body['organization_id'] ?? body.organization_id),
        String(body['identity_id'] ?? body.identity_id),
        (body['type'] ?? body.type) as 'admin' | 'member',
        String(body['at'] ?? body.at),
    );

}

function tokenRequest(
    body: Record<string, unknown>,
): Request {
    const lifted = withoutCredentialFields(body);
    const raw = JSON.stringify(lifted.body);
    return framedRequest(`${BASE}/authentication/token`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...lifted.headers,
        },
        body: raw,
    });
}

Deno.test('a missing bearer is 401 invalid_token', async () => {
    const db = await freshDb();
    const res = await handleRequest(
        db, framedRequest(`${BASE}/members`));
    assertStrictEquals(res.status, 401);
    assertEquals(
        await presentedFields(res), { error: 'invalid_token' });
});

Deno.test('a failed client assertion is 401 invalid_client',
async () => {
    const db = await freshDb();
    await seedClientRegistration(
        db, 'uYaHKbNeVUcsFjuooOjMew', activeClient,
    );
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: 'not-a-jwt',
    }));
    assertStrictEquals(res.status, 401);
    assertEquals(
        await presentedFields(res), { error: 'invalid_client' });
});

Deno.test('an unknown authorization code is 401 invalid_grant',
async () => {
    const db = await freshDb();
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code', code: 'ghost',
    }));
    assertStrictEquals(res.status, 401);
    assertEquals(
        await presentedFields(res), { error: 'invalid_grant' });
});

Deno.test('the token endpoint is reachable without a Bearer',
async () => {
    const db = await freshDb();
    // exempt route: no Authorization header still reaches the
    // handler — a 400 from the grant, not a 401 from the gate
    const res = await handleRequest(db, tokenRequest({}));
    assertStrictEquals(res.status, 400);
});

Deno.test('an unknown grant_type is a 400 with no side effects',
async () => {
    const db = await freshDb();
    const before = (await db.messagePairs.getAll()).length;
    const res = await handleRequest(
        db, tokenRequest({ grant_type: 'wat' }));
    assertStrictEquals(res.status, 400);
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before);
});

// authorization_code client binding: a code issued under
// client_id A is not redeemable under client_id B. Same shared
// 401 as unknown/spent/expired — grant-first, no mint.
// Two codes: mismatch first (codes are single-use), then match.
Deno.test('an authorization code is bound to its issuing client',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    await seedAuthorizationCodeMessagePair(
        db, 'code-for-a', 'XXZruirZyAOoRpNxaDnpSA', 'client-a');
    await seedAuthorizationCodeMessagePair(
        db, 'code-for-match', 'XXZruirZyAOoRpNxaDnpSA', 'client-a');
    const mismatch = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code',
        code: 'code-for-a',
        client_id: 'client-b',
    }));
    assertStrictEquals(mismatch.status, 401);
    assertEquals(
        await presentedFields(mismatch),
        { error: INVALID_CODE_ERROR },
    );
    const match = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code',
        code: 'code-for-match',
        client_id: 'client-a',
    }));
    assertStrictEquals(match.status, 200);
});

// PKCE S256 (RFC 7636): when authorize stored a code_challenge,
// redeem requires code_verifier whose S256 matches. Missing or
// wrong verifier is the same shared 401 as unknown/spent —
// grant-first, no mint. No challenge stored = current behavior
// (password-loop demo keeps working without PKCE).
async function s256Challenge(
    verifier: string,
): Promise<string> {
    return bytesToBase64Url(await sha256Bytes(verifier));
}

Deno.test('authorization_code with PKCE accepts a matching verifier',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const verifier = 'pkce-verifier-correct-value';
    const challenge = await s256Challenge(verifier);
    await seedAuthorizationCodeMessagePair(
        db, 'pkce-code-ok', 'XXZruirZyAOoRpNxaDnpSA', 'web',
        { code_challenge: challenge },
    );
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code',
        code: 'pkce-code-ok',
        client_id: 'web',
        code_verifier: verifier,
    }));
    assertStrictEquals(res.status, 200);
});

Deno.test('authorization_code with PKCE rejects a wrong verifier',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const challenge = await s256Challenge(
        'pkce-verifier-correct-value',
    );
    await seedAuthorizationCodeMessagePair(
        db, 'pkce-code-bad', 'XXZruirZyAOoRpNxaDnpSA', 'web',
        { code_challenge: challenge },
    );
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code',
        code: 'pkce-code-bad',
        client_id: 'web',
        code_verifier: 'pkce-verifier-WRONG',
    }));
    assertStrictEquals(res.status, 401);
    assertEquals(
        await presentedFields(res),
        { error: INVALID_CODE_ERROR },
    );
});

Deno.test('authorization_code with PKCE rejects a missing verifier',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const challenge = await s256Challenge(
        'pkce-verifier-correct-value',
    );
    await seedAuthorizationCodeMessagePair(
        db, 'pkce-code-none', 'XXZruirZyAOoRpNxaDnpSA', 'web',
        { code_challenge: challenge },
    );
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code',
        code: 'pkce-code-none',
        client_id: 'web',
    }));
    assertStrictEquals(res.status, 401);
    assertEquals(
        await presentedFields(res),
        { error: INVALID_CODE_ERROR },
    );
});

function setCookieHeader(res: Response): string {
    const cookies = typeof res.headers.getSetCookie
        === 'function'
        ? res.headers.getSetCookie()
        : [];
    if (cookies.length > 0) {
        return cookies.join('\n');
    }
    return res.headers.get('Set-Cookie') ?? '';
}

function refreshTokenFromSetCookie(res: Response): string {
    const cookie = setCookieHeader(res);
    const match = /(?:^|[\n,])\s*refresh_token=([^;\n]+)/
        .exec(cookie);
    assert(match, 'Set-Cookie missing refresh_token');
    return match[1]!.trim();
}

Deno.test('token JSON has no refresh_token; Set-Cookie is HttpOnly',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    await seedAuthorizationCodeMessagePair(
        db, 'the-code', 'XXZruirZyAOoRpNxaDnpSA', 'web');
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code', code: 'the-code',
        client_id: 'web',
    }));
    assertStrictEquals(res.status, 200);
    const text = await res.text();
    const body = JSON.parse(text) as Record<string, unknown>;
    assertStrictEquals(body['refresh_token'], undefined);
    assertStrictEquals(body['access_token'], undefined);
    assert(
        (res.headers.get('authentication-info') ?? '')
            .includes('access_token="'),
    );
    const cookie = setCookieHeader(res);
    assertMatch(cookie, /refresh_token=/);
    assertMatch(cookie, /HttpOnly/i);
    assertMatch(cookie, /Path=\/api\/authentication/);
    assertMatch(cookie, /SameSite=Strict/i);
});

Deno.test('authorization_code grant issues a gate-valid token pair',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);   // 'XXZruirZyAOoRpNxaDnpSA' is admin
    await seedAuthorizationCodeMessagePair(
        db, 'the-code', 'XXZruirZyAOoRpNxaDnpSA', 'web');
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code', code: 'the-code',
        client_id: 'web',
    }));
    assertStrictEquals(res.status, 200);
    const body = await presentedFields(res) as {
        access_token: string;
        token_type: string; expires_in: number;
    };
    assertStrictEquals(body.token_type, 'Bearer');
    assert(body.access_token.length > 0);
    assertStrictEquals(
        (body as { refresh_token?: unknown }).refresh_token,
        undefined,
    );
    const refreshToken = refreshTokenFromSetCookie(res);
    assert(refreshToken.length > 0);
    // act.sub carries the acting client (RFC 8693 shape,
    // mirroring token-exchange); sub stays the user. The
    // refresh token never carries act.
    const claims = decodeAccessToken(body.access_token);
    assertStrictEquals(claims.sub, 'XXZruirZyAOoRpNxaDnpSA');
    assertStrictEquals(claims.act?.sub, 'web');
    assertStrictEquals(
        decodeAccessToken(refreshToken).act,
        undefined,
    );
    // the minted access token passes the SP-3 gate
    assertStrictEquals((await GET(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/ideas/',
        body.access_token, operationIdHeader(),
    )).query('status').toNumber(), 204);
});

Deno.test('replaying a consumed code is a 401 no-op', async () => {
    const db = await freshDb();
    await seedAuthorizationCodeMessagePair(
        db, 'the-code', 'XXZruirZyAOoRpNxaDnpSA', 'web');
    const first = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code', code: 'the-code',
        client_id: 'web',
    }));
    assertStrictEquals(first.status, 200);
    const before = (await deriveIdentityTokensFor(
        db, 'XXZruirZyAOoRpNxaDnpSA',
    )).length;
    const replay = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code', code: 'the-code',
        client_id: 'web',
    }));
    assertStrictEquals(replay.status, 401);
    // no new token chain minted on the replay
    assertStrictEquals(
        (await deriveIdentityTokensFor(
            db, 'XXZruirZyAOoRpNxaDnpSA',
        )).length, before);
});

Deno.test(
    'concurrent authorization_code grants spend the'
    + ' code exactly once',
    async () => {
        const db = await freshDb();
        await seedRootAdmin(db);
        await seedAuthorizationCodeMessagePair(
            db, 'the-code', 'XXZruirZyAOoRpNxaDnpSA', 'web');
        const [a, b] = await Promise.all([
            handleRequest(db, tokenRequest({
                grant_type: 'authorization_code',
                code: 'the-code',
                client_id: 'web',
            })),
            handleRequest(db, tokenRequest({
                grant_type: 'authorization_code',
                code: 'the-code',
                client_id: 'web',
            })),
        ]);
        assertEquals(
            [a.status, b.status].sort(), [200, 401],
        );
        assertStrictEquals(
            (await deriveIdentityTokensFor(
                db, 'XXZruirZyAOoRpNxaDnpSA',
            )).length, 1,
            'exactly one token chain minted',
        );
    },
);

// Unknown, spent, and raced codes answer the same 401
// body. The grant does not distinguish them on the wire.
Deno.test('GATE 3: unknown / spent / raced code all 401 with the'
+ ' SAME byte-exact body', async () => {
    const db = await freshDb();
    await seedRootAdmin(db);

    const unknown = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code', code: 'ghost',
    }));
    assertStrictEquals(unknown.status, 401);
    assertEquals(
        await presentedFields(unknown), { error: INVALID_CODE_ERROR });

    await seedAuthorizationCodeMessagePair(
        db, 'the-code-spent', 'XXZruirZyAOoRpNxaDnpSA', 'web');
    const first = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code',
        code: 'the-code-spent',
        client_id: 'web',
    }));
    assertStrictEquals(first.status, 200);
    const spent = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code',
        code: 'the-code-spent',
        client_id: 'web',
    }));
    assertStrictEquals(spent.status, 401);
    assertEquals(
        await presentedFields(spent), { error: INVALID_CODE_ERROR });

    await seedAuthorizationCodeMessagePair(
        db, 'the-code-raced', 'XXZruirZyAOoRpNxaDnpSA', 'web');
    const [a, b] = await Promise.all([
        handleRequest(db, tokenRequest({
            grant_type: 'authorization_code',
            code: 'the-code-raced',
            client_id: 'web',
        })),
        handleRequest(db, tokenRequest({
            grant_type: 'authorization_code',
            code: 'the-code-raced',
            client_id: 'web',
        })),
    ]);
    assertEquals([a.status, b.status].sort(), [200, 401]);
    const raced = a.status === 401 ? a : b;
    assertEquals(
        await presentedFields(raced), { error: INVALID_CODE_ERROR });

    const derivedId =
        await deriveAuthorizationCodeId('the-code-spent');
    const spentHead = await db.messagePairs.getHead(
        '/authentication/authorization-codes/',
        derivedId,
    );
    assertStrictEquals(spentHead?.method, 'DELETE');
});

Deno.test(
    'authorization-code issued event is named by jti',
    async () => {
        const db = await freshDb();
        await seedRootAdmin(db);
        await seedAuthorizationCodeMessagePair(
            db, 'the-code-spent',
            'XXZruirZyAOoRpNxaDnpSA', 'web',
        );
        const first = await handleRequest(
            db, tokenRequest({
                grant_type: 'authorization_code',
                code: 'the-code-spent',
                client_id: 'web',
            }),
        );
        assertStrictEquals(first.status, 200);
        const identityId = 'XXZruirZyAOoRpNxaDnpSA';
        const derivedId =
            await deriveAuthorizationCodeId(
                'the-code-spent',
            );
        const prefix = '/identities/'
            + identityId + '/tokens/';
        const spentHead = await db.messagePairs.getHead(
            '/authentication/authorization-codes/',
            derivedId,
        );
        assertStrictEquals(spentHead?.method, 'DELETE');
        const issued = (await deriveIdentityTokensFor(
            db, identityId,
        )).filter(r => r.action === 'issued');
        assertEquals(
            new Set(issued.map(r => r.jti)).size,
            issued.length,
            'one head per jti',
        );
        const old = await db.messagePairs
            .getDocumentHistory(prefix, derivedId);
        assertEquals(old.length, 0);
    },
);

async function initialPair(
    db: MemoryDbAdapter,
): Promise<{ access_token: string; refresh_token: string }> {
    await seedAuthorizationCodeMessagePair(
        db, 'the-code', 'XXZruirZyAOoRpNxaDnpSA', 'web');
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code', code: 'the-code',
        client_id: 'web',
    }));
    const body = await presentedFields(res) as { access_token: string };
    return {
        access_token: body.access_token,
        refresh_token: refreshTokenFromSetCookie(res),
    };
}

Deno.test('refresh grant rotates from the Cookie, not the body',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const pair1 = await initialPair(db);
    const res = await handleRequest(db, framedRequest(
        `${BASE}/authentication/token`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: 'refresh_token=' + pair1.refresh_token,
            },
            body: JSON.stringify({ grant_type: 'refresh' }),
        }));
    assertStrictEquals(res.status, 200);
    const body = await presentedFields(res) as Record<string, unknown>;
    assertStrictEquals(body['refresh_token'], undefined);
    assert(typeof body['access_token'] === 'string');
    assertNotStrictEquals(
        refreshTokenFromSetCookie(res), pair1.refresh_token);
    assertStrictEquals((await GET(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/ideas/',
        body['access_token'] as string, operationIdHeader(),
    )).query('status').toNumber(), 204);
});

const HOUR_SECONDS = 60 * 60;
const SESSION_SECONDS = 12 * HOUR_SECONDS;
const ACCESS_SECONDS = 15 * 60;
const THIRTY_DAYS_SECONDS = 30 * 24 * HOUR_SECONDS;
const SIGNED_IN = 'XXZruirZyAOoRpNxaDnpSA';

// Run `body` on a clock held still at a whole second no
// earlier than the wall clock; `at(seconds)` moves it to that
// many seconds past the start.
async function onHeldClock(
    body: (
        at: (seconds: number) => void,
        start: number,
    ) => Promise<void>,
): Promise<void> {
    const start = Math.ceil(Date.now() / 1000);
    let nowMs = start * 1000;
    setClockForTest(() => nowMs);
    try {
        await body((seconds) => {
            nowMs = (start + seconds) * 1000;
        }, start);
    } finally {
        resetClock();
    }
}

function refreshRequest(refreshToken: string): Request {
    return framedRequest(`${BASE}/authentication/token`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Cookie: 'refresh_token=' + refreshToken,
        },
        body: JSON.stringify({ grant_type: 'refresh' }),
    });
}

function exchangeRequest(bearer: string): Request {
    return framedRequest(`${BASE}/authentication/token`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + bearer,
        },
        body: JSON.stringify({ grant_type: 'token-exchange' }),
    });
}

// The reasons the token endpoint's refusals logged.
function refusalReasons(calls: unknown[][]): unknown[] {
    return calls
        .filter((args) => args[0] === 'authentication failed')
        .map((args) => (args[1] as { reason: unknown }).reason);
}

// A token for the sign-in's own refresh jti, signed now for
// `ttlSeconds`.
async function refreshTokenSpanning(
    signInRefreshToken: string,
    ttlSeconds: number,
): Promise<string> {
    const signIn = decodeAccessToken(signInRefreshToken);
    // A person's session names the credential it was born
    // from; a token that names none is refused for a person.
    const credential = signIn.credential;
    if (credential === undefined) {
        throw new Error('a sign-in names no credential');
    }
    return mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub: signIn.sub, roles: [], name: signIn.name,
        iat: nowEpochSeconds(),
        ttlSeconds,
        jti: signIn.jti,
        credential,
    });
}

// Signed for 30 days: the lifetime every refresh token had
// before a session ended 12 hours after sign-in.
function thirtyDayRefreshToken(
    signInRefreshToken: string,
): Promise<string> {
    return refreshTokenSpanning(
        signInRefreshToken, THIRTY_DAYS_SECONDS,
    );
}

Deno.test('an authorization-code sign-in ends 12 hours on',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const pair = await initialPair(db);
    const refresh = decodeAccessToken(pair.refresh_token);
    const access = decodeAccessToken(pair.access_token);
    assertStrictEquals(refresh.exp - refresh.iat, SESSION_SECONDS);
    assertStrictEquals(access.iat, refresh.iat);
    assertStrictEquals(access.exp - access.iat, ACCESS_SECONDS);
});

Deno.test('a client-credentials sign-in ends 12 hours on',
async () => {
    const db = await freshDb();
    const { client, assertion } = await signedClientSetup();
    await seedClientRegistration(db, 'uYaHKbNeVUcsFjuooOjMew', client);
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: assertion,
    }));
    assertStrictEquals(res.status, 200);
    const body = await presentedFields(res) as {
        access_token: string;
        expires_in: number;
    };
    const refresh = decodeAccessToken(refreshTokenFromSetCookie(res));
    const access = decodeAccessToken(body.access_token);
    assertStrictEquals(refresh.exp - refresh.iat, SESSION_SECONDS);
    assertStrictEquals(access.iat, refresh.iat);
    assertStrictEquals(access.exp - access.iat, ACCESS_SECONDS);
    assertStrictEquals(body.expires_in, ACCESS_SECONDS);
});

Deno.test("a refresh at 11 hours keeps the sign-in's end",
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    await onHeldClock(async (at) => {
        const pair = await initialPair(db);
        at(11 * HOUR_SECONDS);
        const res = await handleRequest(
            db, refreshRequest(pair.refresh_token),
        );
        assertStrictEquals(res.status, 200);
        const signIn = decodeAccessToken(pair.refresh_token);
        const successor = decodeAccessToken(
            refreshTokenFromSetCookie(res),
        );
        assertStrictEquals(successor.exp, signIn.exp);
        assertStrictEquals(
            successor.iat, signIn.iat + 11 * HOUR_SECONDS,
        );
    });
});

Deno.test('an access token never outlives its session',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    await onHeldClock(async (at) => {
        const pair = await initialPair(db);
        at(SESSION_SECONDS - 5 * 60);
        const res = await handleRequest(
            db, refreshRequest(pair.refresh_token),
        );
        assertStrictEquals(res.status, 200);
        const body = await presentedFields(res) as {
            access_token: string;
            expires_in: number;
        };
        assertStrictEquals(
            decodeAccessToken(body.access_token).exp,
            decodeAccessToken(pair.refresh_token).exp,
        );
        assertStrictEquals(body.expires_in, 300);
    });
});

Deno.test('no pair is born expired', async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    await onHeldClock(async (at) => {
        const pair = await initialPair(db);
        at(SESSION_SECONDS - 1);
        const last = await handleRequest(
            db, refreshRequest(pair.refresh_token),
        );
        assertStrictEquals(last.status, 200);
        const body = await presentedFields(last) as {
            expires_in: number;
        };
        assertStrictEquals(body.expires_in, 1);
        at(SESSION_SECONDS);
        const { result: ended, calls } = await captureConsole(
            'warn',
            () => handleRequest(
                db, refreshRequest(refreshTokenFromSetCookie(last)),
            ),
        );
        assertStrictEquals(ended.status, 401);
        assertEquals(
            refusalReasons(calls),
            ['invalid refresh token: expired'],
        );
    });
});

Deno.test('the 11-hour successor is refused after 12 hours',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    await onHeldClock(async (at) => {
        const pair = await initialPair(db);
        at(11 * HOUR_SECONDS);
        const rotated = await handleRequest(
            db, refreshRequest(pair.refresh_token),
        );
        assertStrictEquals(rotated.status, 200);
        const successor = refreshTokenFromSetCookie(rotated);
        at(SESSION_SECONDS + 1);
        const { result: refused, calls } = await captureConsole(
            'warn',
            () => handleRequest(db, refreshRequest(successor)),
        );
        assertStrictEquals(refused.status, 401);
        assertEquals(
            refusalReasons(calls),
            ['invalid refresh token: expired'],
        );
        const heads = await deriveIdentityTokensFor(db, SIGNED_IN);
        assert(heads.length > 0);
        assert(
            heads.every((head) => head.action !== 'revoked'),
            'an expiry lands no revocation',
        );
    });
});

Deno.test('a refresh token that outlives its session is refused',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const pair = await initialPair(db);
    const overLong = [
        await thirtyDayRefreshToken(pair.refresh_token),
        // One second past the session's span.
        await refreshTokenSpanning(pair.refresh_token, 43_201),
    ];
    for (const longLived of overLong) {
        const { result: refused, calls } = await captureConsole(
            'warn',
            () => handleRequest(db, refreshRequest(longLived)),
        );
        assertStrictEquals(refused.status, 401);
        assertEquals(
            await presentedFields(refused),
            { error: 'invalid_grant' },
        );
        assertEquals(
            refusalReasons(calls),
            ['refresh token outlives its session'],
        );
    }
    // Exactly the session's span is no refusal, and both
    // refusals wrote nothing: the sign-in's jti still rotates.
    const exact = await refreshTokenSpanning(
        pair.refresh_token, 43_200,
    );
    assertStrictEquals(
        (await handleRequest(db, refreshRequest(exact))).status,
        200,
    );
});

Deno.test('an exchange never outlives its presented token',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    await seedFixtureCredential(db, SIGNED_IN);
    await onHeldClock(async (_at, start) => {
        const subject = await mintAccessToken({
            aud: TOKEN_AUDIENCE,
            sub: SIGNED_IN, roles: [], name: 'Demo',
            iat: start, ttlSeconds: 100,
            jti: generateIdentifier(),
            credential: FIXTURE_CREDENTIAL,
        });
        const res = await handleRequest(db, exchangeRequest(subject));
        assertStrictEquals(res.status, 200);
        const body = await presentedFields(res) as {
            access_token: string;
            expires_in: number;
        };
        assertStrictEquals(
            decodeAccessToken(body.access_token).exp, start + 100,
        );
        assertStrictEquals(body.expires_in, 100);
    });
});

Deno.test('a 30-day refresh token is refused as an exchange subject',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const pair = await initialPair(db);
    const longLived = await thirtyDayRefreshToken(pair.refresh_token);
    for (const subject of [longLived, pair.refresh_token]) {
        const { result: refused, calls } = await captureConsole(
            'warn',
            () => handleRequest(db, exchangeRequest(subject)),
        );
        assertStrictEquals(refused.status, 401);
        assertEquals(
            await presentedFields(refused),
            { error: 'invalid_request' },
        );
        assertEquals(
            refusalReasons(calls),
            ['refresh token is not an exchange subject'],
        );
    }
});

Deno.test('a spent refresh token is refused as an exchange subject',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const pair = await initialPair(db);
    const rotated = await handleRequest(
        db, refreshRequest(pair.refresh_token),
    );
    assertStrictEquals(rotated.status, 200);
    const live = refreshTokenFromSetCookie(rotated);
    // The spent token answers as the live one does, so the
    // refusal tells nobody whether a token was spent.
    for (const subject of [pair.refresh_token, live]) {
        const { result: refused, calls } = await captureConsole(
            'warn',
            () => handleRequest(db, exchangeRequest(subject)),
        );
        assertStrictEquals(refused.status, 401);
        assertEquals(
            await presentedFields(refused),
            { error: 'invalid_request' },
        );
        assertEquals(
            refusalReasons(calls),
            ['refresh token is not an exchange subject'],
        );
    }
});

Deno.test(
    'a body refresh_token is refused beside a live cookie',
    async () => {
        const db = await freshDb();
        await seedRootAdmin(db);
        const pair1 = await initialPair(db);
        const rotated = await handleRequest(db, tokenRequest({
            grant_type: 'refresh',
            refresh_token: pair1.refresh_token,
        }));
        assertStrictEquals(rotated.status, 200);
        const liveCookie = refreshTokenFromSetCookie(rotated);
        const before = (
            await db.messagePairs.getAll()
        ).length;
        const res = await handleRequest(db, framedRequest(
            `${BASE}/authentication/token`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Cookie: 'refresh_token=' + liveCookie,
                },
                body: JSON.stringify({
                    grant_type: 'refresh',
                    refresh_token: pair1.refresh_token,
                }),
            }));
        const body = await presentedFields(res) as {
            error: string,
        };
        assertStrictEquals(res.status, 400);
        assertStrictEquals(
            body.error,
            'refresh_token rides the Cookie line',
        );
        assertStrictEquals(
            (await db.messagePairs.getAll()).length,
            before,
        );
    },
);

Deno.test('refresh rotates to a new pair', async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const pair1 = await initialPair(db);
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'refresh',
        refresh_token: pair1.refresh_token,
    }));
    assertStrictEquals(res.status, 200);
    const pair2 = await presentedFields(res) as {
        access_token: string;
    };
    assertNotStrictEquals(
        refreshTokenFromSetCookie(res), pair1.refresh_token);
    assertStrictEquals((await GET(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/ideas/',
        pair2.access_token, operationIdHeader(),
    )).query('status').toNumber(), 204);
});

Deno.test('replaying a rotated refresh token revokes the chain',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const pair1 = await initialPair(db);
    const rotated = await handleRequest(db, tokenRequest({
        grant_type: 'refresh',
        refresh_token: pair1.refresh_token,
    }));
    const pair2 = {
        refresh_token: refreshTokenFromSetCookie(rotated),
    };
    // replay the now-rotated pair1 token → reuse detected
    const replay = await handleRequest(db, tokenRequest({
        grant_type: 'refresh',
        refresh_token: pair1.refresh_token,
    }));
    assertStrictEquals(replay.status, 401);
    // the whole chain is dead — even the new refresh fails
    const after = await handleRequest(db, tokenRequest({
        grant_type: 'refresh',
        refresh_token: pair2.refresh_token,
    }));
    assertStrictEquals(after.status, 401);
});

Deno.test('an invalid refresh token is a 401 no-op', async () => {
    const db = await freshDb();
    const before = (await db.messagePairs.getAll()).length;
    const { result: res, calls } = await captureConsole(
        'warn',
        () => handleRequest(db, tokenRequest({
            grant_type: 'refresh',
            refresh_token: 'not.a.jwt',
        })),
    );
    assertStrictEquals(res.status, 401);
    assertEquals(
        await presentedFields(res),
        { error: 'invalid refresh token: bad signature' },
    );
    assert(
        calls.some(args =>
            args.includes('authentication failed')),
        'a presented bad refresh token must warn',
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before);
});

Deno.test('an anonymous refresh probe is a quiet 401',
async () => {
    const db = await freshDb();
    const before = (await db.messagePairs.getAll()).length;
    const { result: res, calls } = await captureConsole(
        'warn',
        () => handleRequest(db, tokenRequest({
            grant_type: 'refresh',
        })),
    );
    assertStrictEquals(res.status, 401);
    assertEquals(
        await presentedFields(res),
        { error: 'invalid_grant' },
    );
    assert(
        !calls.some(args =>
            args.includes('authentication failed')),
        'an anonymous refresh probe must stay quiet',
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before);
});

Deno.test(
    'refresh with a live seat scopes the access token',
    async () => {
        const db = await freshDb();
        await seedRootAdmin(db);
        const pair1 = await initialPair(db);
        const before = decodeAccessToken(pair1.access_token);
        const organization = 'AjdvjuECVZEgZoFajaIEkg';
        const res = await handleRequest(db, tokenRequest({
            grant_type: 'refresh',
            refresh_token: pair1.refresh_token,
            organization,
        }));
        assertStrictEquals(res.status, 200);
        const body = await presentedFields(res) as {
            access_token: string;
        };
        const claims = decodeAccessToken(body.access_token);
        assertStrictEquals(
            claims.organization, organization,
        );
        assertEquals(
            claims.organizations, before.organizations,
        );
    },
);

Deno.test(
    'a membership with no seat mints its organization'
        + ' and type role',
    async () => {
        const db = await freshDb();
        const organization = generateIdentifier();
        const identity = generateIdentifier();
        await landMembership(
            db, organization, identity, 'accepted',
            'member', '2026-10-01T12:00:00.000000Z',
        );
        assertEquals(await subjectClaims(db, identity), {
            organizations: [organization],
            roles: ['member:' + organization],
        });
    },
);

Deno.test(
    'a removed membership head mints neither claim',
    async () => {
        const db = await freshDb();
        const organization = 'BAAAAAAAAAAAAAAAAAAAAA';
        const identity = 'CAAAAAAAAAAAAAAAAAAAAA';
        await seedOrganizationDocument(
            db, organization, 'Removed',
        );
        await seedSeat(
            db, organization, identity, 'admin',
            '2026-10-01T12:00:00.000000Z',
        );
        await landMembership(
            db, organization, identity, 'removed',
            'admin', '2026-10-02T12:00:00.000000Z',
        );
        assertEquals(await subjectClaims(db, identity), {
            organizations: [],
            roles: [],
        });
        assertStrictEquals(
            await membershipOf(db, organization, identity),
            null,
        );
    },
);

Deno.test(
    'equal at memberships mint in organization id order',
    async () => {
        const db = await freshDb();
        // Identifier order is not code-point order: 'B'
        // precedes '0', so a string sort inverts these.
        const earlier = 'BAAAAAAAAAAAAAAAAAAAAA';
        const later = '0AAAAAAAAAAAAAAAAAAAAA';
        const identity = 'DAAAAAAAAAAAAAAAAAAAAA';
        const at = '2026-10-01T12:00:00.000000Z';
        assertStrictEquals(
            compareIdentifiers(earlier, later) < 0, true,
        );
        assertStrictEquals(earlier < later, false);
        await seedOrganizationDocument(
            db, later, 'Later',
        );
        await seedOrganizationDocument(
            db, earlier, 'Earlier',
        );
        await seedSeat(db, later, identity, 'member', at);
        await seedSeat(db, earlier, identity, 'admin', at);
        assertEquals(await subjectClaims(db, identity), {
            organizations: [earlier, later],
            roles: [
                'admin:' + earlier,
                'member:' + later,
            ],
        });
    },
);

Deno.test(
    'pending, declined, and revoked mint nothing',
    async () => {
        const db = await freshDb();
        const organization = 'EAAAAAAAAAAAAAAAAAAAAA';
        const identity = 'FAAAAAAAAAAAAAAAAAAAAA';
        const at = '2026-10-01T12:00:00.000000Z';
        for (const state of [
            'pending', 'declined', 'revoked',
        ] as const) {
            await landMembership(
                db, organization, identity, state,
                'admin', at,
            );
            assertEquals(
                await subjectClaims(db, identity), {
                    organizations: [],
                    roles: [],
                },
                state,
            );
        }
    },
);

Deno.test(
    'an accepted version under a removed head'
        + ' mints nothing',
    async () => {
        const db = await freshDb();
        const organization = 'GAAAAAAAAAAAAAAAAAAAAA';
        const identity = 'HAAAAAAAAAAAAAAAAAAAAA';
        await landMembership(
            db, organization, identity, 'accepted',
            'member', '2026-10-01T12:00:00.000000Z',
        );
        await landMembership(
            db, organization, identity, 'removed',
            'member', '2026-10-02T12:00:00.000000Z',
        );
        assertEquals(await subjectClaims(db, identity), {
            organizations: [],
            roles: [],
        });
    },
);

Deno.test(
    'refresh with a foreign organization is 403',
    async () => {
        const db = await freshDb();
        await seedRootAdmin(db);
        const pair1 = await initialPair(db);
        const before =
            (await deriveIdentityTokensFor(
                db, 'XXZruirZyAOoRpNxaDnpSA',
            )).length;
        const res = await handleRequest(db, tokenRequest({
            grant_type: 'refresh',
            refresh_token: pair1.refresh_token,
            organization: '7',
        }));
        assertStrictEquals(res.status, 403);
        const body = await presentedFields(res) as { error: string };
        assertMatch(body.error, /not a member/);
        assertStrictEquals(
            (await deriveIdentityTokensFor(
                db, 'XXZruirZyAOoRpNxaDnpSA',
            )).length, before);
        const stillLive = await handleRequest(
            db, tokenRequest({
                grant_type: 'refresh',
                refresh_token: pair1.refresh_token,
            }),
        );
        assertStrictEquals(stillLive.status, 200);
    },
);

Deno.test(
    'refresh without organization stays a flat token',
    async () => {
        const db = await freshDb();
        await seedRootAdmin(db);
        const pair1 = await initialPair(db);
        const res = await handleRequest(db, tokenRequest({
            grant_type: 'refresh',
            refresh_token: pair1.refresh_token,
        }));
        assertStrictEquals(res.status, 200);
        const body = await presentedFields(res) as {
            access_token: string;
        };
        const claims = decodeAccessToken(body.access_token);
        assertStrictEquals(
            claims.organization, undefined,
        );
    },
);

Deno.test('token-exchange shapes sub=subject and act=actor',
async () => {
    const db = await freshDb();
    await seedFixtureCredential(db, 'XXZruirZyAOoRpNxaDnpSA');
    await seedRootAdmin(db);
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'token-exchange',
        subject_token: await devToken('XXZruirZyAOoRpNxaDnpSA'),
        actor_token: await devToken('XXZruirZyAOoRpNxaDnpSA'),
    }));
    assertStrictEquals(res.status, 200);
    const body = await presentedFields(res) as { access_token: string };
    const claims = decodeAccessToken(body.access_token);
    assertStrictEquals(claims.sub, 'XXZruirZyAOoRpNxaDnpSA');
    assertStrictEquals(claims.act?.sub, 'XXZruirZyAOoRpNxaDnpSA');
    // the delegated token passes the gate (current = admin)
    assertStrictEquals((await GET(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/ideas/',
        body.access_token, operationIdHeader(),
    )).query('status').toNumber(), 204);
});

Deno.test('token-exchange 201 has no refresh Set-Cookie',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const pair = await initialPair(db);
    const rotated = await handleRequest(db, framedRequest(
        `${BASE}/authentication/token`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Cookie: 'refresh_token=' + pair.refresh_token,
            },
            body: JSON.stringify({ grant_type: 'refresh' }),
        }));
    assertStrictEquals(rotated.status, 200);
    assertMatch(setCookieHeader(rotated), /refresh_token=/);
    const access = (await presentedFields(rotated) as {
        access_token: string;
    }).access_token;
    const exchange = await handleRequest(db, tokenRequest({
        grant_type: 'token-exchange',
        subject_token: access,
        actor_token: access,
    }));
    assertStrictEquals(exchange.status, 200);
    const body = await presentedFields(exchange) as Record<
        string, unknown
    >;
    assertStrictEquals(body['refresh_token'], undefined);
    assertStrictEquals(setCookieHeader(exchange), '');
});

Deno.test('token-exchange denies cross-party delegation',
async () => {
    const db = await freshDb();
    await seedRootAdmin(db);
    const before =
        (await deriveIdentityTokensFor(
            db, 'XXZruirZyAOoRpNxaDnpSA',
        )).length;
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'token-exchange',
        subject_token: await devToken('XXZruirZyAOoRpNxaDnpSA'),
        actor_token: await devToken('agent-7'),
    }));
    assertStrictEquals(res.status, 400);
    const body = await presentedFields(res) as { error: string };
    assertStrictEquals(
        body.error,
        'subject_token rides the Authorization line',
    );
    // grant-first: a denied exchange mints nothing
    assertStrictEquals(
        (await deriveIdentityTokensFor(
            db, 'XXZruirZyAOoRpNxaDnpSA',
        )).length, before);
});

Deno.test('token-exchange rejects unverifiable tokens with 401',
async () => {
    const db = await freshDb();
    // missing tokens, and a structurally-present but unsigned
    // token, both fail verification (signature/exp/aud)
    assertStrictEquals((await handleRequest(db, tokenRequest({
        grant_type: 'token-exchange',
    }))).status, 401);
    assertStrictEquals((await handleRequest(db, tokenRequest({
        grant_type: 'token-exchange',
        subject_token: 'a.b.c', actor_token: 'a.b.c',
    }))).status, 401);
});

Deno.test('token-exchange into a member org carries org + orgs',
async () => {
    const db = await freshDb();
    await seedFixtureCredential(db, 'XXZruirZyAOoRpNxaDnpSA');
    await seedMembershipMessagePair(db, 'm-current', {
        organization_id: 'AjdvjuECVZEgZoFajaIEkg',
        identity_id: 'XXZruirZyAOoRpNxaDnpSA',
        type: 'admin',
        at: '2026-06-04T00:00:00.000000Z',
    });
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'token-exchange',
        subject_token: await devToken('XXZruirZyAOoRpNxaDnpSA'),
        actor_token: await devToken('XXZruirZyAOoRpNxaDnpSA'),
        organization: 'AjdvjuECVZEgZoFajaIEkg',
    }));
    assertStrictEquals(res.status, 200);
    const body = await presentedFields(res) as { access_token: string };
    const claims = decodeAccessToken(body.access_token);
    assertStrictEquals(claims.organization, 'AjdvjuECVZEgZoFajaIEkg');
    assertEquals(claims.organizations, ['AjdvjuECVZEgZoFajaIEkg']);
});

Deno.test('token-exchange into a non-member org is 403',
async () => {
    const db = await freshDb();
    await seedFixtureCredential(db, 'XXZruirZyAOoRpNxaDnpSA');
    // current is a member of 'AjdvjuECVZEgZoFajaIEkg' but not org '7'
    await seedMembershipMessagePair(db, 'm-current', {
        organization_id: 'AjdvjuECVZEgZoFajaIEkg',
        identity_id: 'XXZruirZyAOoRpNxaDnpSA',
        type: 'admin',
        at: '2026-06-04T00:00:00.000000Z',
    });
    const before =
        (await deriveIdentityTokensFor(
            db, 'XXZruirZyAOoRpNxaDnpSA',
        )).length;
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'token-exchange',
        subject_token: await devToken('XXZruirZyAOoRpNxaDnpSA'),
        actor_token: await devToken('XXZruirZyAOoRpNxaDnpSA'),
        organization: '7',
    }));
    assertStrictEquals(res.status, 403);
    // grant-first: a denied exchange mints nothing
    assertStrictEquals(
        (await deriveIdentityTokensFor(
            db, 'XXZruirZyAOoRpNxaDnpSA',
        )).length, before);
});

// A person seated first at the higher organization id, so an
// order by id would land them in the later seat. GONE was
// their first seat of all, and is removed where a test says.
const EXCHANGER = 'XXZruirZyAOoRpNxaDnpSA';
const EARLIER_SEAT = '0AAAAAAAAAAAAAAAAAAAAA';
const LATER_SEAT = 'BAAAAAAAAAAAAAAAAAAAAA';
const GONE_SEAT = 'CAAAAAAAAAAAAAAAAAAAAA';

async function seatedTwice(): Promise<MemoryDbAdapter> {
    assert(compareIdentifiers(LATER_SEAT, EARLIER_SEAT) < 0);
    const db = await freshDb();
    await seedFixtureCredential(db, EXCHANGER);
    for (const [organization, at] of [
        [EARLIER_SEAT, '2026-06-04T00:00:00.000000Z'],
        [LATER_SEAT, '2026-06-05T00:00:00.000000Z'],
    ] as const) {
        await seedMembershipMessagePair(db, organization, {
            organization_id: organization,
            identity_id: EXCHANGER,
            type: 'member',
            at,
        });
    }
    return db;
}

// The exchanger chooses a default through the live route.
async function chooseDefault(
    db: MemoryDbAdapter,
    organization: string,
): Promise<void> {
    const put = await handleRequest(db, framedRequest(
        `${BASE}/identities/${EXCHANGER}/default-organization`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + await reachableToken(
                    EXCHANGER, [EARLIER_SEAT, LATER_SEAT, GONE_SEAT],
                ),
                'operation-id': generateIdentifier(),
            },
            body: JSON.stringify({ organization_id: organization }),
        }));
    assertStrictEquals(put.status, 201);
}

async function exchangeNamingNone(
    db: MemoryDbAdapter,
): Promise<Response> {
    const token = await devToken(EXCHANGER);
    return handleRequest(db, tokenRequest({
        grant_type: 'token-exchange',
        subject_token: token,
        actor_token: token,
    }));
}

async function scopedClaims(
    res: Response,
): Promise<ReturnType<typeof decodeAccessToken>> {
    assertStrictEquals(res.status, 200);
    const body = await presentedFields(res) as { access_token: string };
    return decodeAccessToken(body.access_token);
}

Deno.test(
    'an exchange naming no organization is scoped to the'
        + ' earliest seat',
    async () => {
        const db = await seatedTwice();
        const claims = await scopedClaims(
            await exchangeNamingNone(db),
        );
        assertStrictEquals(claims.organization, EARLIER_SEAT);
        assertEquals(
            claims.organizations, [EARLIER_SEAT, LATER_SEAT],
        );
    },
);

Deno.test(
    'an exchange naming no organization is scoped to the'
        + ' chosen default',
    async () => {
        const db = await seatedTwice();
        await chooseDefault(db, LATER_SEAT);
        const claims = await scopedClaims(
            await exchangeNamingNone(db),
        );
        assertStrictEquals(claims.organization, LATER_SEAT);
    },
);

Deno.test(
    'an exchange naming no organization passes over a chosen'
        + ' default that is no longer a seat',
    async () => {
        const db = await seatedTwice();
        await seedMembershipMessagePair(db, GONE_SEAT, {
            organization_id: GONE_SEAT,
            identity_id: EXCHANGER,
            type: 'member',
            at: '2026-06-01T00:00:00.000000Z',
        });
        await chooseDefault(db, GONE_SEAT);
        await landMembership(
            db, GONE_SEAT, EXCHANGER, 'removed', 'member',
            '2026-06-06T00:00:00.000000Z',
        );
        const claims = await scopedClaims(
            await exchangeNamingNone(db),
        );
        assertStrictEquals(claims.organization, EARLIER_SEAT);
        assertEquals(
            claims.organizations, [EARLIER_SEAT, LATER_SEAT],
        );
    },
);

Deno.test(
    'an exchange naming no organization is 403 for a person'
        + ' with no seat, and mints nothing',
    async () => {
        const db = await freshDb();
        await seedFixtureCredential(db, EXCHANGER);
        const before =
            (await deriveIdentityTokensFor(db, EXCHANGER)).length;
        const res = await exchangeNamingNone(db);
        assertStrictEquals(res.status, 403);
        const body = await presentedFields(res) as { error: string };
        assertStrictEquals(
            body.error, 'subject is a member of no organization',
        );
        assertStrictEquals(
            (await deriveIdentityTokensFor(db, EXCHANGER)).length,
            before,
        );
    },
);

const activeClient = {
    grant_types: 'client_credentials',
    redirect_uris: '', jwks: '{"keys":[]}',
    aud: 'fusion-angle', status: 'active',
};

// A really-signed assertion: fresh in-test key pair, public
// JWKS registered on the client row, RFC 7523 claims.
async function signedClientSetup() {
    const signer = await makeAssertionSigner('ES256');
    const now = Math.floor(Date.now() / 1000);
    const assertion = await signer.sign({
        iss: 'uYaHKbNeVUcsFjuooOjMew', sub: 'uYaHKbNeVUcsFjuooOjMew',
        aud: 'fusion-angle',
        exp: now + 300, iat: now, jti: 'assert-1',
    });
    return {
        client: { ...activeClient, jwks: signer.jwks },
        assertion,
    };
}

Deno.test('client_credentials issues a gate-valid token', async () => {
    const db = await freshDb();
    // the service principal (client id) holds an admin role
    await seedMembershipMessagePair(db, 'm-svc', {
        organization_id: 'AjdvjuECVZEgZoFajaIEkg',
        identity_id: 'uYaHKbNeVUcsFjuooOjMew',
        type: 'member',
        at: '2020-01-01T00:00:00.000000Z',
    });
    const { client, assertion } =
        await signedClientSetup();
    await seedClientRegistration(db, 'uYaHKbNeVUcsFjuooOjMew', client);
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: assertion,
    }));
    assertStrictEquals(res.status, 200);
    const body = await presentedFields(res) as { access_token: string };
    assertStrictEquals((await GET(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/ideas/',
        body.access_token, operationIdHeader(),
    )).query('status').toNumber(), 204);
    assertNotStrictEquals(
        decodeAccessToken(body.access_token).jti, 'assert-1',
    );
});

Deno.test('a second client_credentials grant with the same jti'
+ ' is 401 invalid_grant and mints nothing', async () => {
    const db = await freshDb();
    await seedMembershipMessagePair(db, 'm-svc-replay', {
        organization_id: 'AjdvjuECVZEgZoFajaIEkg',
        identity_id: 'uYaHKbNeVUcsFjuooOjMew',
        type: 'member',
        at: '2020-01-01T00:00:00.000000Z',
    });
    const { client, assertion } =
        await signedClientSetup();
    await seedClientRegistration(db, 'uYaHKbNeVUcsFjuooOjMew', client);
    const first = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: assertion,
    }));
    assertStrictEquals(first.status, 200);
    const before = await db.messagePairs.getAll();
    const grantCount = before.filter((row) =>
        row.path === '/authentication/token/',
    ).length;
    const eventCount = before.filter((row) =>
        row.path === '/identities/uYaHKbNeVUcsFjuooOjMew/tokens/',
    ).length;
    const second = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: assertion,
    }));
    assertStrictEquals(second.status, 401);
    assertEquals(
        await presentedFields(second), { error: 'invalid_grant' },
    );
    const after = await db.messagePairs.getAll();
    assertStrictEquals(
        after.filter((row) =>
            row.path === '/authentication/token/',
        ).length,
        grantCount,
    );
    assertStrictEquals(
        after.filter((row) =>
            row.path ===
                '/identities/uYaHKbNeVUcsFjuooOjMew/tokens/'
                + '',
        ).length,
        eventCount,
    );
});

Deno.test('an expired assertion-jti ticket is still spent',
async () => {
    const db = await freshDb();
    await seedMembershipMessagePair(db, 'm-svc-expired', {
        organization_id: 'AjdvjuECVZEgZoFajaIEkg',
        identity_id: 'uYaHKbNeVUcsFjuooOjMew',
        type: 'member',
        at: '2020-01-01T00:00:00.000000Z',
    });
    const signer = await makeAssertionSigner('ES256');
    const now = Math.floor(Date.now() / 1000);
    const jti = 'assert-expired-spent';
    await seedClientRegistration(db, 'uYaHKbNeVUcsFjuooOjMew', {
        ...activeClient, jwks: signer.jwks,
    });
    const ticket = await formWriteMessagePair({
        method: 'PUT',
        pathname:
            '/authentication/assertion-jtis/' + jti,
        routePattern:
            'authentication/assertion-jtis/:jti',
        routeSegments: [
            'authentication', 'assertion-jtis', ':jti',
        ],
        pathSegments: [
            'authentication', 'assertion-jtis', jti,
        ],
        headerFields: [],
        body: { exp: now - 60 },
        requesterIdentityId: 'uYaHKbNeVUcsFjuooOjMew',
        requestAt: nowUtc(),
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: { exp: now - 60 },
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(
        db,
        attemptFor([ticket]),
        [ticket],
    );
    const assertion = await signer.sign({
        iss: 'uYaHKbNeVUcsFjuooOjMew', sub: 'uYaHKbNeVUcsFjuooOjMew',
        aud: 'fusion-angle',
        exp: now + 300, iat: now, jti,
    });
    const before = (await db.messagePairs.getAll()).length;
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: assertion,
    }));
    assertStrictEquals(res.status, 401);
    assertEquals(
        await presentedFields(res), { error: 'invalid_grant' },
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test('client_credentials refuses an unsigned assertion',
async () => {
    const db = await freshDb();
    const { client } = await signedClientSetup();
    await seedClientRegistration(db, 'uYaHKbNeVUcsFjuooOjMew', client);
    // Well-formed JWT shape, right claims, NO valid
    // signature from the registered key.
    const impostor = await makeAssertionSigner('ES256');
    const now = Math.floor(Date.now() / 1000);
    const forged = await impostor.sign({
        iss: 'uYaHKbNeVUcsFjuooOjMew', sub: 'uYaHKbNeVUcsFjuooOjMew',
        aud: 'fusion-angle',
        exp: now + 300, iat: now, jti: 'assert-2',
    });
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: forged,
    }));
    assertStrictEquals(res.status, 401);
    const body = await presentedFields(res) as { error: string };
    assertStrictEquals(body.error, 'invalid_client');
});

Deno.test('client_credentials with a malformed assertion is 401',
async () => {
    const db = await freshDb();
    await seedClientRegistration(
        db, 'uYaHKbNeVUcsFjuooOjMew', activeClient,
    );
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: 'not-a-jwt',
    }));
    assertStrictEquals(res.status, 401);
});

Deno.test('client_credentials for an unknown client is 401',
async () => {
    const db = await freshDb();
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'ghost', client_assertion: 'a.b.c',
    }));
    assertStrictEquals(res.status, 401);
});

Deno.test('a registration-read fault is a 500, never 401',
async () => {
    const db = await freshDb();
    // Only an EntityNotFoundError means 'unknown client';
    // any other fault is a bug and must surface, not wear a
    // 401 mask. The derive's first read is
    // requests.getAllWhere — the fault-injection point that
    // replaced the retired rawReadRow stub.
    (db.messagePairs as unknown as {
        getCollectionPairs: () => Promise<never>;
    }).getCollectionPairs = async () => {
        throw new Error('store exploded');
    };
    const { result: res, calls } = await captureConsole(
        'error',
        () => handleRequest(db, tokenRequest({
            grant_type: 'client_credentials',
            client_id: 'uYaHKbNeVUcsFjuooOjMew',
            client_assertion: 'a.b.c',
        })),
    );
    assertStrictEquals(res.status, 500);
    assert(
        calls.some(args =>
            args.includes('request failed')),
        'the domain-boundary catch must keep'
        + ' console evidence',
    );
});

Deno.test('client_credentials for a disabled registration is 401',
async () => {
    const db = await freshDb();
    const { client, assertion } =
        await signedClientSetup();
    await seedClientRegistration(db, 'uYaHKbNeVUcsFjuooOjMew', {
        ...client, status: 'disabled',
    });
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: assertion,
    }));
    assertStrictEquals(res.status, 401);
    const body = await presentedFields(res) as { error: string };
    assertMatch(body.error, /client is disabled/);
});

Deno.test('client_credentials without the grant type is 400',
async () => {
    const db = await freshDb();
    const { client, assertion } =
        await signedClientSetup();
    await seedClientRegistration(db, 'uYaHKbNeVUcsFjuooOjMew', {
        ...client, grant_types: 'authorization_code',
    });
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: assertion,
    }));
    assertStrictEquals(res.status, 400);
});

Deno.test('client_credentials for a deregistered client is 401',
async () => {
    const db = await freshDb();
    const { client, assertion } =
        await signedClientSetup();
    await seedClientRegistration(db, 'uYaHKbNeVUcsFjuooOjMew', client);
    await seedClientRegistrationTombstone(db, 'uYaHKbNeVUcsFjuooOjMew');
    const res = await handleRequest(db, tokenRequest({
        grant_type: 'client_credentials',
        client_id: 'uYaHKbNeVUcsFjuooOjMew',
        client_assertion: assertion,
    }));
    assertStrictEquals(res.status, 401);
    const body = await presentedFields(res) as { error: string };
    assertMatch(body.error, /unknown client/);
});

// A person identity with a password and no seat anywhere,
// minted on top of the mock seed. The slice seed used to
// supply one; the covenant is the token's silence about
// organizations, not where the identity came from.
const UNSEATED = 'dtmZgnDBlVcoyjxKzlaKgA';
const UNSEATED_CREDENTIAL = 'CYr8sAaDTpCQEUSZUqUxOg';
const UNSEATED_EMAIL = 'unseated@example.com';
const UNSEATED_PASSWORD = 'unseated-s3cret';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const STARK_ADMIN = 'XXZruirZyAOoRpNxaDnpSA';

Deno.test('unseated password grant has no org claims',
async () => {
    const db = await seededMockDb();
    await seedPersonIdentity(db, UNSEATED, {
        name: 'Unseated Person',
        email: UNSEATED_EMAIL,
        phone: '+1 (555) 000-0000',
        bio: 'Invited, not yet seated.',
    });
    const phc = await testHashPassword(UNSEATED_PASSWORD);
    await seedIdentityCredential(
        db, UNSEATED, UNSEATED_CREDENTIAL, {
            identity_id: UNSEATED,
            kind: 'password',
            status: 'set',
            at: '2026-06-03T00:00:00.000000Z',
        },
        phc,
    );
    const password = UNSEATED_PASSWORD;
    const starkOrganization = STARK;
    const starkAdmin = STARK_ADMIN;
    const verifier = 'pkce-verifier-unseated';
    const challenge = await s256Challenge(verifier);
    const authorized = await handleRequest(
        db,
        framedRequest(`${BASE}/authentication/authorize`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                authorization: basicAuthorization(
                    UNSEATED_EMAIL, password,
                ),
            },
            body: JSON.stringify({
                method: 'password',
                client_id: 'web',
                code_challenge: challenge,
                code_challenge_method: 'S256',
            }),
        }),
    );
    assertStrictEquals(authorized.status, 200);
    const { code } = await presentedFields(authorized) as {
        code: string;
    };
    const exchanged = await handleRequest(
        db, tokenRequest({
            grant_type: 'authorization_code',
            code, client_id: 'web',
            code_verifier: verifier,
        }),
    );
    assertStrictEquals(exchanged.status, 200);
    const exchangedBody = await presentedFields(exchanged) as {
        access_token: string;
    };
    const exchangedClaims = decodeAccessToken(
        exchangedBody.access_token,
    );
    assertStrictEquals(
        exchangedClaims.organization, undefined,
    );
    assertStrictEquals(
        exchangedClaims.organizations, undefined,
    );
    const seats = await handleRequest(db, framedRequest(
        `${BASE}/identities/` + UNSEATED
            + '/organizations/',
        {
            headers: {
                Authorization: 'Bearer '
                    + exchangedBody.access_token,
            },
        },
    ));
    assertStrictEquals(seats.status, 204);
    assertStrictEquals(await seats.text(), '');
    const refreshToken =
        refreshTokenFromSetCookie(exchanged);
    const refreshed = await handleRequest(
        db, framedRequest(
            `${BASE}/authentication/token`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Cookie: 'refresh_token='
                        + refreshToken,
                },
                body: JSON.stringify({
                    grant_type: 'refresh',
                }),
            },
        ),
    );
    assertStrictEquals(refreshed.status, 200);
    const refreshedBody = await presentedFields(refreshed) as {
        access_token: string;
    };
    const refreshedClaims = decodeAccessToken(
        refreshedBody.access_token,
    );
    assertStrictEquals(
        refreshedClaims.organization, undefined,
    );
    assertStrictEquals(
        refreshedClaims.organizations, undefined,
    );
    const starkAdminToken = await claimToken({
        sub: starkAdmin,
        organization: starkOrganization,
        organizations: [starkOrganization],
        roles: ['admin:' + starkOrganization],
    });
    const granted = await mailHandler(alwaysSent).handle(db, framedRequest(
        `${BASE}/organizations/` + starkOrganization
            + '/invitations/',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer ' + starkAdminToken,
                'operation-id': generateIdentifier(),
            },
            body: JSON.stringify({
                email: UNSEATED_EMAIL,
                at: nowUtc(),
                expiresAt: '2099-12-31T00:00:00.000000Z',
            }),
        },
    ));
    assertStrictEquals(granted.status, 201);
    const pending = await handleRequest(db, framedRequest(
        `${BASE}/identities/` + UNSEATED
            + '/invitations/',
        {
            headers: {
                Authorization: 'Bearer '
                    + refreshedBody.access_token,
            },
        },
    ));
    assertStrictEquals(pending.status, 200);
    const invitations = await partBodiesOf<{
        state: string;
    }>(pending);
    assertStrictEquals(invitations.length, 1);
    assertStrictEquals(invitations[0]!.state, 'pending');
    const reachableClaims = decodeAccessToken(
        await reachableToken(UNSEATED, []),
    );
    assertEquals(
        reachableClaims.organizations, [],
    );
    assertEquals(
        exchangedClaims.organizations ?? [],
        reachableClaims.organizations ?? [],
    );
    assertEquals(
        refreshedClaims.organizations ?? [],
        reachableClaims.organizations ?? [],
    );
});

