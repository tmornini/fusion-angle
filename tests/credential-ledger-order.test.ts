import {
    assertEquals,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { messageStore } from '../api/message-store.ts';
import {
    attemptFor,
    formWriteMessagePair,
    runWrite,
} from '../api/message-pair.ts';
import { CREDENTIAL_DETAIL_PATTERN } from
    '../api/family-registry.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { nowUtc, SYSTEM_MEMBER_ID } from '../shared/types.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { setPasswordHasher } from '../shared/password-hash.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { DEV_TOKEN } from './token-fixtures.ts';
import {
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';
import {
    apiRequest,
    framedRequest,
    withoutCredentialFields,
} from './http-fixtures.ts';

// The current password credential is decided by ledger order:
// the head pair's response_at, ties by pair id. The body's
// `at` is the client's word and never ranks a credential
// (design, Stage 0).

const BASE = 'http://localhost';
const ID = 'XXZruirZyAOoRpNxaDnpSA';
const EMAIL = 'ann@example.com';

Deno.test.beforeEach(() => {
    setPasswordHasher(testHashPassword);
});

async function personWithPassword(
    cid: string,
    password: string,
    at: string,
): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await seedPersonIdentity(db, ID, {
        name: 'Ann', email: EMAIL,
        phone: '555-0100', bio: 'ann',
    });
    await seedPasswordSet(db, cid, password, at);
    return db;
}

async function seedPasswordSet(
    db: MemoryDbAdapter,
    cid: string,
    password: string,
    at: string,
): Promise<void> {
    await seedIdentityCredential(db, ID, cid, {
        identity_id: ID, kind: 'password', status: 'set', at,
    }, await testHashPassword(password));
}

async function signIn(
    db: MemoryDbAdapter,
    password: string,
): Promise<Response> {
    const verifier = 'pkce-verifier-test';
    const lifted = withoutCredentialFields({
        method: 'password',
        username: EMAIL,
        password,
        client_id: 'web-app',
        code_challenge: bytesToBase64Url(
            await sha256Bytes(verifier),
        ),
        code_challenge_method: 'S256',
    });
    const raw = JSON.stringify(lifted.body);
    return handleRequest(db, framedRequest(
        BASE + '/authentication/authorize',
        {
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
        },
    ));
}

async function assertSignsIn(
    db: MemoryDbAdapter,
    password: string,
): Promise<void> {
    const response = await signIn(db, password);
    await response.body?.cancel();
    assertStrictEquals(response.status, 200);
    assertMatch(
        response.headers.get('authentication-info') ?? '',
        /(?:^|\s)code="[^"]+"/,
    );
}

async function assertRefused(
    db: MemoryDbAdapter,
    password: string,
): Promise<void> {
    const response = await signIn(db, password);
    await response.body?.cancel();
    assertStrictEquals(response.status, 401);
}

Deno.test('a server-formed set after a wire revocation'
    + ' dated 2999 signs in',
async () => {
    const db = await personWithPassword(
        generateIdentifier(), 'first pass', nowUtc(),
    );
    const revocation = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/identities/' + ID + '/credentials/'
            + generateIdentifier(),
        token: DEV_TOKEN,
        body: {
            identity_id: ID,
            kind: 'password',
            status: 'revoked',
            at: '2999-01-01T00:00:00.000000Z',
        },
    }));
    await revocation.body?.cancel();
    assertStrictEquals(revocation.status, 201);
    await assertRefused(db, 'first pass');
    await seedPasswordSet(
        db, generateIdentifier(), 'second pass', nowUtc(),
    );
    await assertSignsIn(db, 'second pass');
});

Deno.test('a later set stamped earlier in its body still'
    + ' wins by landing',
async () => {
    const db = await personWithPassword(
        generateIdentifier(), 'first pass',
        '2026-06-03T00:00:00.000000Z',
    );
    await seedPasswordSet(
        db, generateIdentifier(), 'later pass',
        '2000-01-01T00:00:00.000000Z',
    );
    await assertSignsIn(db, 'later pass');
    await assertRefused(db, 'first pass');
});

const CREDENTIALS = '/identities/' + ID + '/credentials/';
const OTHER_IDENTITY_REFUSAL =
    'identity_id does not match path identity';

async function putRevocation(
    db: MemoryDbAdapter,
    cid: string,
    identityId: string,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'PUT',
        path: CREDENTIALS + cid,
        token: DEV_TOKEN,
        body: {
            identity_id: identityId,
            kind: 'password',
            status: 'revoked',
            at: nowUtc(),
        },
    }));
}

// The hostile PUT is refused at the gate and appends no
// pair. Neither test signs in successfully before it: a
// successful sign-in rehashes the test verifier and lands
// a newer credential, which would hide the defect.
async function assertRefusedAndUnstored(
    db: MemoryDbAdapter,
    cid: string,
): Promise<void> {
    const before = await messageStore(db).getDocumentHistory(
        CREDENTIALS, cid,
    );
    const response = await putRevocation(
        db, cid, generateIdentifier(),
    );
    assertStrictEquals(response.status, 400);
    assertEquals(await response.json(), {
        error: OTHER_IDENTITY_REFUSAL,
    });
    assertEquals(
        await messageStore(db).getDocumentHistory(
            CREDENTIALS, cid,
        ),
        before,
    );
}

Deno.test('a revocation re-sent naming another identity does'
    + ' not restore the password',
async () => {
    const db = await personWithPassword(
        generateIdentifier(), 'first pass', nowUtc(),
    );
    const cid = generateIdentifier();
    const revocation = await putRevocation(db, cid, ID);
    await revocation.body?.cancel();
    assertStrictEquals(revocation.status, 201);
    await assertRefused(db, 'first pass');
    await assertRefusedAndUnstored(db, cid);
    await assertRefused(db, 'first pass');
});

Deno.test('a revocation of the current credential naming'
    + ' another identity does not restore an older password',
async () => {
    const db = await personWithPassword(
        generateIdentifier(), 'first pass', nowUtc(),
    );
    const current = generateIdentifier();
    await seedPasswordSet(db, current, 'second pass', nowUtc());
    await assertRefusedAndUnstored(db, current);
    await assertRefused(db, 'first pass');
    await assertSignsIn(db, 'second pass');
});

// The path decides whose a head is. A revocation that names
// another identity can land only below the wire gate, and
// it still revokes the credential it heads: it is never read
// as absent, so no older password comes back.
Deno.test('a revocation below the gate naming another'
    + ' identity refuses both passwords', async () => {
    const db = await personWithPassword(
        generateIdentifier(), 'first pass', nowUtc(),
    );
    const current = generateIdentifier();
    await seedPasswordSet(db, current, 'second pass', nowUtc());
    await seedIdentityCredential(db, ID, current, {
        identity_id: generateIdentifier(), kind: 'password',
        status: 'revoked', at: nowUtc(),
    });
    await assertRefused(db, 'first pass');
    await assertRefused(db, 'second pass');
});

// No route deletes a credential, so a DELETE head under the
// prefix is the store's fault: it fails the request as one,
// and never ranks as the absence of the newest set.
Deno.test('a deleted credential head fails sign-in as the'
    + ' store\'s fault', async () => {
    const cid = generateIdentifier();
    const db = await personWithPassword(cid, 'first pass', nowUtc());
    const deletion = await formWriteMessagePair({
        method: 'DELETE',
        pathname: CREDENTIALS + cid,
        routePattern: CREDENTIAL_DETAIL_PATTERN,
        routeSegments: [
            'identities', ':id', 'credentials', ':cid',
        ],
        pathSegments: ['identities', ID, 'credentials', cid],
        headerFields: [],
        body: undefined,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt: nowUtc(),
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: undefined,
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(db, attemptFor([deletion]), [deletion]);
    const { result: response, calls } = await captureConsole(
        'error', () => signIn(db, 'first pass'),
    );
    assertStrictEquals(response.status, 500);
    assertEquals(await response.json(), {
        error: 'internal error',
    });
    assertStrictEquals(calls.length, 1);
    const fault = calls[0]?.[2];
    assertStrictEquals(fault instanceof Error, true);
    assertMatch(
        (fault as Error).message,
        new RegExp(CREDENTIALS + cid + ' \\(' + deletion.id + '\\)'),
    );
});
