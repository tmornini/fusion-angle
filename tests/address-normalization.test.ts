import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { DEV_TOKEN, organizationToken } from
    './token-fixtures.ts';
import { apiRequest, framedRequest } from './http-fixtures.ts';
import { basicAuthorization } from
    '../api/authentication.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import {
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';

// An address is trimmed and lowercased at every gate that
// takes one, before it is stored or compared: two spellings
// of one address are one person.

const BASE = 'http://localhost';
const AT = '2026-01-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
// The caller's own slot. The fence admits self.
const SELF = 'XXZruirZyAOoRpNxaDnpSA';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const PASSWORD = 's3cret-password-ok';

async function freshDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return db;
}

function piiOf(email: string) {
    return { name: 'Ann', email, phone: '', bio: '' };
}

async function signIn(
    db: MemoryDbAdapter,
    username: string,
): Promise<Response> {
    return handleRequest(db, framedRequest(
        BASE + '/authentication/authorize', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                authorization: basicAuthorization(
                    username, PASSWORD,
                ),
            },
            body: JSON.stringify({
                method: 'password',
                client_id: 'web',
                code_challenge: bytesToBase64Url(
                    await sha256Bytes('pkce-verifier-test'),
                ),
                code_challenge_method: 'S256',
            }),
        },
    ));
}

Deno.test('a PII PUT stores the normalized address', async () => {
    const db = await freshDb();
    const path = '/identities/' + SELF + '/pii';
    const put = await handleRequest(db, apiRequest({
        method: 'PUT', path, token: DEV_TOKEN,
        body: piiOf('Ann@Example.COM '),
    }));
    assertStrictEquals(put.status, 201);
    assertStrictEquals(
        (await put.json()).email, 'ann@example.com',
    );
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path, token: DEV_TOKEN,
    }));
    assertStrictEquals(got.status, 200);
    assertStrictEquals(
        (await got.json()).email, 'ann@example.com',
    );
});

Deno.test('sign-in matches in any case', async () => {
    const db = await freshDb();
    const put = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/identities/' + SELF + '/pii',
        token: DEV_TOKEN,
        body: piiOf('ann@example.com'),
    }));
    assertStrictEquals(put.status, 201);
    await put.body?.cancel();
    await seedIdentityCredential(
        db, SELF, generateIdentifier(), {
            identity_id: SELF, kind: 'password',
            status: 'set', at: AT,
        },
        await testHashPassword(PASSWORD),
    );
    for (
        const username of ['ANN@example.com', ' ann@EXAMPLE.com']
    ) {
        const answer = await signIn(db, username);
        assertStrictEquals(answer.status, 200, username);
        await answer.body?.cancel();
    }
});

// `''` is the no-address value, never an address: an
// identity whose stored address is `''` is found by no
// username, and the refusal is the uniform 401.
Deno.test('an empty username finds no identity', async () => {
    const db = await freshDb();
    const put = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/identities/' + SELF + '/pii',
        token: DEV_TOKEN,
        body: piiOf('   '),
    }));
    assertStrictEquals(put.status, 201);
    assertStrictEquals((await put.json()).email, '');
    await seedIdentityCredential(
        db, SELF, generateIdentifier(), {
            identity_id: SELF, kind: 'password',
            status: 'set', at: AT,
        },
        await testHashPassword(PASSWORD),
    );
    const unknown = await signIn(db, 'nobody@example.com');
    assertStrictEquals(unknown.status, 401);
    const uniform = await unknown.text();
    for (const username of ['', '   ']) {
        const answer = await signIn(db, username);
        assertStrictEquals(
            answer.status, 401, JSON.stringify(username),
        );
        assertStrictEquals(await answer.text(), uniform);
    }
});

Deno.test('an invitation finds the identity in any case',
async () => {
    const db = await freshDb();
    const ann = generateIdentifier();
    await seedPersonIdentity(db, ann, piiOf('ann@example.com'));
    const answer = await handleRequest(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + STARK + '/invitations/',
        token: await organizationToken(),
        body: {
            email: 'ANN@EXAMPLE.COM', at: AT,
            expiresAt: EXPIRES_AT,
        },
    }));
    assertStrictEquals(answer.status, 201);
    const body = await answer.json() as {
        id: string; identity_id: string;
    };
    assertEquals(
        { id: body.id, identity_id: body.identity_id },
        { id: membershipNameOf(STARK, ann), identity_id: ann },
    );
});

Deno.test('an invitation to a whitespace address is refused'
    + ' and stores nothing', async () => {
    const db = await freshDb();
    const before = await db.messagePairs.getAll();
    const answer = await handleRequest(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + STARK + '/invitations/',
        token: await organizationToken(),
        body: { email: '   ', at: AT, expiresAt: EXPIRES_AT },
    }));
    assertStrictEquals(answer.status, 400);
    assertEquals(await answer.json(), {
        error: 'an "email" is required',
    });
    assertEquals(await db.messagePairs.getAll(), before);
});

// Stage 2 retires this door; T2.6 deletes this case with it.
Deno.test('the members statement stores the normalized address',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const bo = generateIdentifier();
    const created = await handleRequest(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + STARK + '/memberships/',
        token,
        body: {
            id: bo,
            kind: 'human',
            membership: { type: 'member', at: AT },
            identity: {
                title: 'Engineer',
                department: 'Product',
                strengths: [],
                team_dimensions: {},
            },
            pii: {
                name: 'Bo', email: ' Bo@Example.com',
                phone: '', bio: '',
            },
        },
    }));
    assertStrictEquals(created.status, 201);
    await created.body?.cancel();
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + bo + '/pii',
        token,
    }));
    assertStrictEquals(got.status, 200);
    assertStrictEquals(
        (await got.json()).email, 'bo@example.com',
    );
});
