import { assertEquals, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { DEV_TOKEN } from './token-fixtures.ts';
import { apiRequest } from './http-fixtures.ts';
import { messageStore } from '../api/message-store.ts';
import { bodyOf } from '../api/derive-documents.ts';

const IDENTITY = 'XXZruirZyAOoRpNxaDnpSA';
const CREDENTIAL = 'CrCrCrCrCrCrCrCrCrCrCQ';
const BODY = {
    identity_id: IDENTITY,
    kind: 'password',
    status: 'revoked',
    at: '2026-09-30T00:00:00.000000Z',
};
const STATE_KEYS = ['at', 'id', 'identity_id', 'kind', 'status'];

async function put(body: unknown) {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const response = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/identities/' + IDENTITY + '/credentials/'
            + CREDENTIAL,
        token: DEV_TOKEN,
        body,
    }));
    return { db, response };
}

Deno.test('a credential write answers its state',
async () => {
    const { response } = await put(BODY);
    assertStrictEquals(response.status, 201);
    assertEquals(
        Object.keys(await response.json()).sort(),
        STATE_KEYS,
    );
});

async function assertNothingStored(
    db: Awaited<ReturnType<typeof put>>['db'],
) {
    assertStrictEquals(
        await messageStore(db).getDocumentHead(
            '/identities/' + IDENTITY + '/credentials/',
            CREDENTIAL,
        ),
        null,
    );
}

const SERVER_FORMED_ONLY = 'a credential written over the'
    + ' wire is revoked; a set or rotated credential is'
    + ' server-formed';

Deno.test('a wire revocation lands', async () => {
    const { db, response } = await put(BODY);
    assertStrictEquals(response.status, 201);
    await response.body?.cancel();
    const head = await messageStore(db).getDocumentHead(
        '/identities/' + IDENTITY + '/credentials/',
        CREDENTIAL,
    );
    assertEquals(
        head === null ? null : bodyOf(head.response),
        { id: CREDENTIAL, ...BODY },
    );
});

Deno.test('a wire set is refused and stores nothing',
async () => {
    const { db, response } = await put({
        ...BODY,
        status: 'set',
    });
    assertStrictEquals(response.status, 400);
    assertEquals(await response.json(), {
        error: SERVER_FORMED_ONLY,
    });
    await assertNothingStored(db);
});

Deno.test('a wire rotated is refused and stores nothing',
async () => {
    const { db, response } = await put({
        ...BODY,
        status: 'rotated',
    });
    assertStrictEquals(response.status, 400);
    assertEquals(await response.json(), {
        error: SERVER_FORMED_ONLY,
    });
    await assertNothingStored(db);
});

// The server mints every verifier (spec decision 6): a
// client that sends one is refused at the gate.
Deno.test('a credential write carrying a secret is refused',
async () => {
    const { db, response } = await put({
        ...BODY,
        secret: '$scrypt$ln=17,r=8,p=1$c2FsdA$aGFzaA',
    });
    assertStrictEquals(response.status, 400);
    assertEquals(await response.json(), {
        error: 'unexpected key "secret"'
            + ' for IdentityCredentialEntity',
    });
    assertStrictEquals(
        await messageStore(db).getDocumentHead(
            '/identities/' + IDENTITY + '/credentials/',
            CREDENTIAL,
        ),
        null,
    );
});

Deno.test('a resent credential write answers its head',
async () => {
    const { db } = await put(BODY);
    const again = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/identities/' + IDENTITY + '/credentials/'
            + CREDENTIAL,
        token: DEV_TOKEN,
        body: BODY,
    }));
    assertStrictEquals(again.status, 200);
    assertEquals(
        Object.keys(await again.json()).sort(),
        STATE_KEYS,
    );
});

Deno.test('a client_secret credential is refused at the gate',
async () => {
    const { db, response } = await put({
        identity_id: IDENTITY,
        kind: 'client_secret',
        status: 'revoked',
        at: '2026-09-30T00:00:00.000000Z',
    });
    assertStrictEquals(response.status, 400);
    assertEquals(await response.json(), {
        error: 'invalid credential kind "client_secret"'
            + ' on IdentityCredentialEntity',
    });
    assertStrictEquals(
        await messageStore(db).getDocumentHead(
            '/identities/' + IDENTITY + '/credentials/',
            CREDENTIAL,
        ),
        null,
    );
});
