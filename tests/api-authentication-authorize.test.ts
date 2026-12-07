import {
    assert,
    assertEquals,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import './hmac-test-key.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { GET } from './in-page-facade.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    attemptFor,
    canonicalPath,
    formWriteMessagePair,
    runWrite,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { verifierLine } from '../shared/http-message/credentials.ts';
import type { FieldLine } from '../shared/http-message/types.ts';
import {
    setPasswordHasher,
    setScryptDerive,
} from '../shared/password-hash.ts';
import { seedRootAdmin } from './root-admin-fixture.ts';
import {
    credentialVerifierOf,
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import {
    MS_PER_SECOND, SYSTEM_MEMBER_ID, setClockForTest, resetClock,
} from '../shared/types.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { deriveCredentialsFor } from
    '../api/derive-identity-spine.ts';
import {
    scryptHash,
    scryptDerive,
} from '../server/scrypt-hash.ts';
import { testHashPassword } from './mock-seed.ts';
import {
    framedRequest,
    presentedFields,
    withoutCredentialFields,
} from './http-fixtures.ts';
import { operationIdHeader } from './operation-id-header.ts';

const BASE = 'http://localhost';

Deno.test.afterEach(() => {
    setPasswordHasher(testHashPassword);
    setScryptDerive(null);
});

Deno.test.beforeEach(() => {
    setPasswordHasher(testHashPassword);
});

function jsonPost(path: string, body: unknown): Request {
    const record = body !== null
        && typeof body === 'object'
        && !Array.isArray(body)
        ? body as Record<string, unknown>
        : {};
    const lifted = withoutCredentialFields(record);
    const raw = JSON.stringify(lifted.body);
    return framedRequest(`${BASE}/${path}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'content-length': String(
                new TextEncoder().encode(raw).byteLength,
            ),
            'operation-id': generateIdentifier(),
            ...lifted.headers,
        },
        body: raw,
    });
}

const authorize = (b: unknown) =>
    jsonPost('authentication/authorize', b);
const token = (b: unknown) =>
    jsonPost('authentication/token', b);

async function s256Fields(): Promise<{
    readonly verifier: string;
    readonly code_challenge: string;
    readonly code_challenge_method: 'S256';
}> {
    const verifier = 'pkce-verifier-test';
    return {
        verifier,
        code_challenge: bytesToBase64Url(
            await sha256Bytes(verifier),
        ),
        code_challenge_method: 'S256',
    };
}

// The surviving-plane counterpart of the retired authorization_
// codes row check (Phase 13 Task 9): a failed login appends NO
// stored '/authentication/authorize/' response — authorizePassword
// forms and stores its pair ONLY on the success branch (grant-
// first), so a miss here is the SAME covenant the row-plane count
// used to pin.
async function noStoredAuthorizeResponse(
    db: MemoryDbAdapter,
): Promise<boolean> {
    const responses = await db.messagePairs.getCollectionPairs(
        canonicalPath(undefined, '/authentication/authorize/'),
    );
    return responses.length === 0;
}

async function dbWithPasswordUser(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedPersonIdentity(db, 'XXZruirZyAOoRpNxaDnpSA', {
        name: 'Demo', email: 'demo@example.com',
        phone: '555-0100', bio: 'demo user',
    });
    const phc = await testHashPassword('s3cret');
    await seedIdentityCredential(db, 'XXZruirZyAOoRpNxaDnpSA'
        , 'WeXjAaAxGSpLpamfEuvcww', {
        identity_id: 'XXZruirZyAOoRpNxaDnpSA', kind: 'password',
        status: 'set',
        at: '2026-06-03T00:00:00.000000Z',
    }, phc);
    return db;
}

Deno.test('password login issues a code exchangeable for a token',
async () => {
    const db = await dbWithPasswordUser();
    await seedRootAdmin(db);   // 'XXZruirZyAOoRpNxaDnpSA' is admin
    const pkce = await s256Fields();
    const res = await handleRequest(db, authorize({
        method: 'password', username: 'demo@example.com',
        password: 's3cret', client_id: 'web',
        code_challenge: pkce.code_challenge,
        code_challenge_method: pkce.code_challenge_method,
    }));
    assertStrictEquals(res.status, 200);
    const { code } = await presentedFields(res) as { code: string };
    assert(code.length > 0);
    const tok = await handleRequest(db, token({
        grant_type: 'authorization_code', code,
        client_id: 'web',
        code_verifier: pkce.verifier,
    }));
    assertStrictEquals(tok.status, 200);
    const body = await presentedFields(tok) as { access_token: string };
    assertStrictEquals((await GET(
        db, 'organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/ideas/',
        body.access_token, operationIdHeader(),
    )).query('status').toNumber(), 204);
});

// authorization_code TTL: a code older than
// AUTHORIZATION_CODE_TTL_SECONDS (10 min) is the same shared
// 401 as unknown/spent — grant-first, no mint, no append.
// Clock seam (Task 1) advances past the TTL without sleeping.
Deno.test('an expired authorization code is a 401', async () => {
    const db = await dbWithPasswordUser();
    await seedRootAdmin(db);
    const pkce = await s256Fields();
    const res = await handleRequest(db, authorize({
        method: 'password', username: 'demo@example.com',
        password: 's3cret', client_id: 'web',
        code_challenge: pkce.code_challenge,
        code_challenge_method: pkce.code_challenge_method,
    }));
    assertStrictEquals(res.status, 200);
    const { code } = await presentedFields(res) as { code: string };
    // 10 min TTL + 1 s past the bound.
    setClockForTest(() =>
        Date.now() + (10 * 60 + 1) * MS_PER_SECOND);
    try {
        const tok = await handleRequest(db, token({
            grant_type: 'authorization_code', code,
            client_id: 'web',
        }));
        assertStrictEquals(tok.status, 401);
        assertEquals(
            await presentedFields(tok),
            { error: 'invalid_grant' },
        );
    } finally {
        resetClock();
    }
});

Deno.test('a wrong password is a 401 with no code issued',
async () => {
    const db = await dbWithPasswordUser();
    const pkce = await s256Fields();
    const res = await handleRequest(db, authorize({
        method: 'password', username: 'demo@example.com',
        password: 'WRONG', client_id: 'web',
        code_challenge: pkce.code_challenge,
        code_challenge_method: pkce.code_challenge_method,
    }));
    assertStrictEquals(res.status, 401);
    assertEquals(
        await presentedFields(res), { error: 'invalid_grant' });
    assert(await noStoredAuthorizeResponse(db));
});

Deno.test('an unknown username is the same 401 (no enumeration)',
async () => {
    const db = await dbWithPasswordUser();
    const pkce = await s256Fields();
    const res = await handleRequest(db, authorize({
        method: 'password', username: 'nobody@example.com',
        password: 's3cret', client_id: 'web',
        code_challenge: pkce.code_challenge,
        code_challenge_method: pkce.code_challenge_method,
    }));
    assertStrictEquals(res.status, 401);
});

// A KNOWN user whose only password credential is revoked has
// no live secret: the login pays the same equalizing PBKDF2
// cost and returns the identical 401. Pins the secret===null
// miss path (the second arm of the no-enumeration timing
// equalizer) that the identity_id credential narrow flows
// through.
Deno.test('a revoked password credential is the same 401',
async () => {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedPersonIdentity(db, 'XXZruirZyAOoRpNxaDnpSA', {
        name: 'Demo', email: 'demo@example.com',
        phone: '555-0100', bio: 'demo user',
    });
    const phc = await testHashPassword('s3cret');
    await seedIdentityCredential(db, 'XXZruirZyAOoRpNxaDnpSA'
        , 'WeXjAaAxGSpLpamfEuvcww', {
        identity_id: 'XXZruirZyAOoRpNxaDnpSA', kind: 'password',
        status: 'revoked',
        at: '2026-06-03T00:00:00.000000Z',
    }, phc);
    const pkce = await s256Fields();
    const res = await handleRequest(db, authorize({
        method: 'password', username: 'demo@example.com',
        password: 's3cret', client_id: 'web',
        code_challenge: pkce.code_challenge,
        code_challenge_method: pkce.code_challenge_method,
    }));
    assertStrictEquals(res.status, 401);
    assert(await noStoredAuthorizeResponse(db));
});

Deno.test('passkey, provider, and oidc are 501 seams', async () => {
    const db = await dbWithPasswordUser();
    for (const method of ['passkey', 'provider', 'oidc']) {
        const res = await handleRequest(db, authorize({
            method, client_id: 'web',
        }));
        assertStrictEquals(res.status, 501);
    }
});

Deno.test('an unknown authorize method is a 400', async () => {
    const db = await dbWithPasswordUser();
    const res = await handleRequest(db, authorize({
        method: 'telepathy',
    }));
    assertStrictEquals(res.status, 400);
});

// Authorize without S256 is a request fault (400),
// grant-first — no code, no stored pair.
Deno.test('authorize without S256 is rejected',
async () => {
    const db = await dbWithPasswordUser();
    const res = await handleRequest(db, authorize({
        method: 'password', username: 'demo@example.com',
        password: 's3cret', client_id: 'web',
    }));
    assertStrictEquals(res.status, 400);
    assertEquals(
        await presentedFields(res),
        { error: 'S256 code_challenge is required' },
    );
    assert(await noStoredAuthorizeResponse(db));
});

Deno.test('authorize with S256 issues a code',
async () => {
    const db = await dbWithPasswordUser();
    const verifier = 'pkce-verifier-server-tier';
    const res = await handleRequest(db, authorize({
        method: 'password', username: 'demo@example.com',
        password: 's3cret', client_id: 'web',
        code_challenge: bytesToBase64Url(
            await sha256Bytes(verifier),
        ),
        code_challenge_method: 'S256',
    }));
    assertStrictEquals(res.status, 200);
    const { code } = await presentedFields(res) as { code: string };
    assert(code.length > 0);
});

Deno.test('PBKDF2 login appends a scrypt secret',
async () => {
    const db = await dbWithPasswordUser();
    setPasswordHasher(scryptHash);
    setScryptDerive(scryptDerive);
    const verifier = 'pkce-verifier-rehash';
    const res = await handleRequest(db, authorize({
        method: 'password', username: 'demo@example.com',
        password: 's3cret', client_id: 'web',
        code_challenge: bytesToBase64Url(
            await sha256Bytes(verifier),
        ),
        code_challenge_method: 'S256',
    }));
    assertStrictEquals(res.status, 200);
    const rows = await deriveCredentialsFor(db, 'XXZruirZyAOoRpNxaDnpSA');
    const passwords = rows.filter(
        row => row.kind === 'password',
    );
    assert(passwords.length > 0);
    const latest = passwords.reduce((a, b) => {
        if (a.at > b.at) return a;
        if (a.at < b.at) return b;
        return a.id > b.id ? a : b;
    });
    const latestVerifier = await credentialVerifierOf(
        db, latest.identity_id, latest.id,
    );
    assert(latestVerifier !== null);
    assertMatch(latestVerifier, /^\$scrypt\$/);
    const verifiers = await Promise.all(passwords.map((row) =>
        credentialVerifierOf(db, row.identity_id, row.id)));
    assert(verifiers.some(
        (verifier) => verifier?.startsWith('$pbkdf2-sha256$'),
    ));
});

// Spec decision 6: sign-in reads the verifier from the
// credential pair's secrets line; the state holds none.

const LINED_IDENTITY = 'XXZruirZyAOoRpNxaDnpSA';
const LINED_CREDENTIAL = 'WeXjAaAxGSpLpamfEuvcww';

async function dbWithCredentialLines(
    lines: readonly FieldLine[],
): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedPersonIdentity(db, LINED_IDENTITY, {
        name: 'Demo', email: 'demo@example.com',
        phone: '555-0100', bio: 'demo user',
    });
    const state = {
        identity_id: LINED_IDENTITY, kind: 'password',
        status: 'set', at: '2026-06-03T00:00:00.000000Z',
    };
    const pair = await formWriteMessagePair({
        method: 'PUT',
        pathname: '/identities/' + LINED_IDENTITY
            + '/credentials/' + LINED_CREDENTIAL,
        routePattern: 'identities/:id/credentials/:cid',
        routeSegments: [
            'identities', ':id', 'credentials', ':cid',
        ],
        pathSegments: [
            'identities', LINED_IDENTITY,
            'credentials', LINED_CREDENTIAL,
        ],
        headerFields: [],
        body: state,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt: '2026-06-03T00:00:00.000000Z',
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: { id: LINED_CREDENTIAL, ...state },
        responseFields: lines,
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(db, attemptFor([pair]), [pair]);
    return db;
}

async function signInAs(
    db: MemoryDbAdapter,
    password: string,
): Promise<Response> {
    const pkce = await s256Fields();
    return handleRequest(db, authorize({
        method: 'password', username: 'demo@example.com',
        password, client_id: 'web',
        code_challenge: pkce.code_challenge,
        code_challenge_method: pkce.code_challenge_method,
    }));
}

Deno.test('a verifier line signs in a state with no secret',
async () => {
    const db = await dbWithCredentialLines(
        [verifierLine(await testHashPassword('s3cret'))],
    );
    const res = await signInAs(db, 's3cret');
    assertStrictEquals(res.status, 200);
    const { code } = await presentedFields(res) as { code: string };
    assert(code.length > 0);
});

Deno.test('a verifier line refuses the wrong password',
async () => {
    const db = await dbWithCredentialLines(
        [verifierLine(await testHashPassword('s3cret'))],
    );
    const res = await signInAs(db, 'WRONG');
    assertStrictEquals(res.status, 401);
    await res.body?.cancel();
    assert(await noStoredAuthorizeResponse(db));
});

Deno.test('a credential with no verifier line refuses',
async () => {
    const db = await dbWithCredentialLines([]);
    const res = await signInAs(db, 's3cret');
    assertStrictEquals(res.status, 401);
    await res.body?.cancel();
    assert(await noStoredAuthorizeResponse(db));
});
