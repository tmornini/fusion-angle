import { assertEquals, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { DEV_TOKEN } from './token-fixtures.ts';
import { apiRequest } from './http-fixtures.ts';
import { messageStore } from '../api/message-store.ts';

const IDENTITY = 'XXZruirZyAOoRpNxaDnpSA';
const CREDENTIAL = 'CrCrCrCrCrCrCrCrCrCrCQ';
const BODY = {
    identity_id: IDENTITY,
    kind: 'password',
    status: 'set',
    at: '2026-09-30T00:00:00.000000Z',
};
const STATE_KEYS = ['at', 'id', 'identity_id', 'kind', 'status'];

async function put(body: unknown) {
    const db = sqliteDbAdapter();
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
        status: 'set',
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
