import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { RequestError } from '../shared/http-errors.ts';
import {
    validateIdentityEntity,
    validateIdentityPiiEntity,
} from '../api/validators.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { PUT, GET, DELETE } from './in-page-facade.ts';
import { SYSTEM_MEMBER_ID } from '../shared/types.ts';
import {
    generateIdentifier, NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import {
    DEV_TOKEN, devToken, organizationToken,
} from './token-fixtures.ts';
import {
    seedAdminSchema,
} from './test-fixtures.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { operationIdHeader } from
    './operation-id-header.ts';
import {
    apiRequest, framedRequest, partBodiesOf,
} from './http-fixtures.ts';
import { bodyOf } from '../api/derive-documents.ts';
import { seededMockDb } from './mock-seed.ts';
import { STARK_ORGANIZATION } from
    '../api/mock-data/seed-constants.ts';


Deno.test('SYSTEM_MEMBER_ID is NIL_IDENTIFIER', () => {
    assertStrictEquals(SYSTEM_MEMBER_ID, NIL_IDENTIFIER);
});

Deno.test('validateIdentityEntity accepts person/service', () => {
    assertEquals(
        validateIdentityEntity({ kind: 'person' }),
        { kind: 'person' },
    );
    assertEquals(
        validateIdentityEntity({ kind: 'service' }),
        { kind: 'service' },
    );
});

Deno.test('validateIdentityEntity rejects bad kind', () => {
    assertThrows(() =>
        validateIdentityEntity({ kind: 'robot' }));
});

Deno.test('validateIdentityEntity rejects extra keys', () => {
    assertThrows(() =>
        validateIdentityEntity({ kind: 'person', name: 'x' }));
});

Deno.test('validateIdentityPiiEntity requires four fields', () => {
    assertEquals(
        validateIdentityPiiEntity({
            name: 'Tony Stark',
            email: 'demo@example.com',
            phone: '+1 (555) 123-4567',
            bio: 'Builder.',
        }),
        {
            name: 'Tony Stark',
            email: 'demo@example.com',
            phone: '+1 (555) 123-4567',
            bio: 'Builder.',
        },
    );
});

Deno.test('validateIdentityPiiEntity rejects missing field', () => {
    assertThrows(() =>
        validateIdentityPiiEntity({
            name: 'x', email: 'y', phone: 'z',
        }));
});

async function freshDb() {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return db;
}

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

Deno.test('an admin cannot round-trip a membership-less'
    + ' identity', async () => {
    const db = await freshDb();
    const id = generateIdentifier();
    const before = (await db.messagePairs.getAll()).length;
    const put = await assertRejects(
        () => PUT(
            db, 'identities/' + id, { kind: 'person' },
            DEV_TOKEN, operationIdHeader(),
        ),
        RequestError,
    );
    assertStrictEquals(put.status, 403);
    assertStrictEquals(
        put.message,
        outside('PUT', '/identities/' + id) + ' ()',
    );
    const got = await assertRejects(
        () => GET(
            db, 'identities/' + id, DEV_TOKEN,
            operationIdHeader(),
        ),
        RequestError,
    );
    assertStrictEquals(got.status, 403);
    assertStrictEquals(
        got.message,
        outside('GET', '/identities/' + id) + ' ()',
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

// The identity is its kind alone: each of the three keys a
// membership's profile carries is refused on it, and the
// refusal stores nothing.
Deno.test('an identity body naming a profile key is refused',
async (t) => {
    const profile: Readonly<Record<string, unknown>> = {
        title: 'x',
        department: 'x',
        strengths: ['x'],
    };
    for (const [key, value] of Object.entries(profile)) {
        await t.step(key, async () => {
            const db = await freshDb();
            const before = (await db.messagePairs.getAll()).length;
            const refused = await handleRequest(db, apiRequest({
                method: 'PUT',
                path: '/identities/XXZruirZyAOoRpNxaDnpSA',
                token: DEV_TOKEN,
                body: { kind: 'person', [key]: value },
            }));
            assertStrictEquals(refused.status, 400);
            assertEquals(await refused.json(), {
                error: 'unexpected key "' + key
                    + '" for IdentityEntity',
            });
            assertStrictEquals(
                (await db.messagePairs.getAll()).length, before,
            );
        });
    }
});

Deno.test('bootstrap keeps the caller identity and fences'
    + ' the system identity',
async () => {
    const db = memoryDbAdapter();
    const { postBootstrap } =
        await import('../api/mock-data.ts');
    await postBootstrap(db);
    const sys = await assertRejects(
        () => GET(
            db, 'identities/' + SYSTEM_MEMBER_ID,
            DEV_TOKEN, operationIdHeader(),
        ),
        RequestError,
    );
    assertStrictEquals(sys.status, 403);
    assertStrictEquals(
        sys.message,
        outside(
            'GET', '/identities/' + SYSTEM_MEMBER_ID,
        ) + ' ()',
    );
    const cur = (await GET<{ kind: string }>(
        db, 'identities/XXZruirZyAOoRpNxaDnpSA', DEV_TOKEN,
        operationIdHeader())).body().toValue();
    assertStrictEquals(cur.kind, 'person');
});

// ---- /identities/:id/pii subtree authz ----
// The route answers its own identity alone: a member reads
// and writes its OWN pii, and every other caller, an
// organization admin included, is refused. The flat
// identity-pii collection is retired (router 404).

const PII = {
    name: 'Sarah', email: 's@x.io', phone: 'p', bio: 'b',
};

// Below-facade pair formation (the member-fixtures.ts idiom):
// the pii-subtree authz below reads through the membership
// message plane once memberships flips, so a raw row here would go
// derivation-invisible. Every id/field value stays IDENTICAL to
// the raw put this replaces — only the write mechanism changes.
async function seedMembershipPair(
    db: MemoryDbAdapter,
    _id: string,
    organization: string,
    identityId: string,
    at: string,
): Promise<void> {
    const body = {
        organization_id: organization,
        identity_id: identityId,
        type: identityId === 'XXZruirZyAOoRpNxaDnpSA' ? 'admin' : 'member',
        at,
    };
    await seedSeat(
        db,
        String(body['organization_id'] ?? body.organization_id),
        String(body['identity_id'] ?? body.identity_id),
        (body['type'] ?? body.type) as 'admin' | 'member',
        String(body['at'] ?? body.at),
    );

}

async function dbWithMember() {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await seedMembershipPair(
        db, generateIdentifier(), 'AjdvjuECVZEgZoFajaIEkg',
        'toccYYkLEABmlbpHJalgtQ',
        '2026-06-08T00:00:00.000000Z',
    );
    await seedPersonIdentity(db, 'toccYYkLEABmlbpHJalgtQ', PII);
    return db;
}

function refusal(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' answers its own identity alone';
}

function piiReq(
    method: string, path: string, token: string,
    body?: unknown,
): Request {
    return framedRequest('http://localhost' + path, {
        method,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + token,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
}

Deno.test('a member reads its own pii on the subtree', async () => {
    const db = await dbWithMember();
    const pii = (await GET<{ name: string }>(
        db, 'identities/toccYYkLEABmlbpHJalgtQ/pii'
            , await devToken('toccYYkLEABmlbpHJalgtQ'), operationIdHeader()))
        .body().toValue();
    assertStrictEquals(pii.name, 'Sarah');
});

Deno.test('a member cannot read another identity pii',
async () => {
    const db = await dbWithMember();
    const res = await handleRequest(db, piiReq(
        'GET', '/identities/XXZruirZyAOoRpNxaDnpSA/pii',
        await devToken('toccYYkLEABmlbpHJalgtQ')));
    assertStrictEquals(res.status, 403);
});

Deno.test('an organization admin cannot read another identity'
    + ' pii', async () => {
    const db = await dbWithMember();
    const path = '/identities/toccYYkLEABmlbpHJalgtQ/pii';
    const before = (await db.messagePairs.getAll()).length;
    const res = await handleRequest(db, piiReq('GET', path, DEV_TOKEN));
    assertStrictEquals(res.status, 403);
    assertEquals(await res.json(), { error: refusal('GET', path) });
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test('a member writes its own pii', async () => {
    const db = await dbWithMember();
    await PUT(db, 'identities/toccYYkLEABmlbpHJalgtQ/pii',
        { ...PII, name: 'Sarah Lee' }
            , await devToken('toccYYkLEABmlbpHJalgtQ'),
        operationIdHeader());
    const pii = (await GET<{ name: string }>(
        db, 'identities/toccYYkLEABmlbpHJalgtQ/pii'
            , await devToken('toccYYkLEABmlbpHJalgtQ'), operationIdHeader()))
        .body().toValue();
    assertStrictEquals(pii.name, 'Sarah Lee');
});

Deno.test('an organization admin cannot write another identity'
    + ' pii', async () => {
    const db = await dbWithMember();
    const path = '/identities/toccYYkLEABmlbpHJalgtQ/pii';
    const before = (await db.messagePairs.getAll()).length;
    const res = await handleRequest(db, piiReq(
        'PUT', path, DEV_TOKEN, { ...PII, name: 'By Admin' },
    ));
    assertStrictEquals(res.status, 403);
    assertEquals(await res.json(), { error: refusal('PUT', path) });
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
    const pii = (await GET<{ name: string }>(
        db, 'identities/toccYYkLEABmlbpHJalgtQ/pii'
            , await devToken('toccYYkLEABmlbpHJalgtQ'), operationIdHeader()))
        .body().toValue();
    assertStrictEquals(pii.name, PII.name);
});

Deno.test('a non-admin cannot write another identity pii',
async () => {
    const db = await dbWithMember();
    const res = await handleRequest(db, piiReq(
        'PUT', '/identities/XXZruirZyAOoRpNxaDnpSA/pii',
        await devToken('toccYYkLEABmlbpHJalgtQ'), PII));
    assertStrictEquals(res.status, 403);
});

Deno.test('deleting pii on the subtree leaves the identity',
async () => {
    const db = await dbWithMember();
    await DELETE(db, 'identities/toccYYkLEABmlbpHJalgtQ/pii',
        await devToken('toccYYkLEABmlbpHJalgtQ'), operationIdHeader());
    const gone = await handleRequest(db, piiReq(
        'GET', '/identities/toccYYkLEABmlbpHJalgtQ/pii',
        await devToken('toccYYkLEABmlbpHJalgtQ')));
    assertStrictEquals(gone.status, 410);
    const id = (await GET<{ id: string }>(
        db, 'identities/toccYYkLEABmlbpHJalgtQ', DEV_TOKEN,
            operationIdHeader())).body().toValue();
    assertStrictEquals(id.id, 'toccYYkLEABmlbpHJalgtQ');
});

// ---- An identity read serves the stored identity ----

// The seed's Sarah Chen and Jessica Park, Stark co-members
// of Tony Stark, the organization admin.
const SARAH_CHEN = 'MQFcPtrZPIGjMCRAXtZUnA';
const JESSICA_PARK = 'zyGBRshxOnKHUfcyFRqowg';

// The identity's head as stored: its body, `{ id, kind }`.
async function storedIdentityOf(
    db: MemoryDbAdapter,
    id: string,
): Promise<Record<string, unknown>> {
    const head = await db.messagePairs.getHeadPair('/identities/', id);
    assert(head !== null, 'the seed lands ' + id);
    return bodyOf(head.response);
}

Deno.test('an identity is served as stored, with no pii key',
async () => {
    const db = await seededMockDb();
    const own = (id: string) =>
        organizationToken(id, STARK_ORGANIZATION);
    const removed = await handleRequest(db, apiRequest({
        method: 'DELETE',
        path: '/identities/' + JESSICA_PARK + '/pii',
        token: await own(JESSICA_PARK),
    }));
    assertStrictEquals(removed.status, 204);
    const gone = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + JESSICA_PARK + '/pii',
        token: await own(JESSICA_PARK),
    }));
    assertStrictEquals(gone.status, 410);
    await gone.body?.cancel();
    const held = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + SARAH_CHEN + '/pii',
        token: await own(SARAH_CHEN),
    }));
    assertStrictEquals(held.status, 200);
    await held.body?.cancel();
    const tony = await organizationToken();
    const listed = await partBodiesOf<{ id: string }>(
        await handleRequest(db, apiRequest({
            method: 'GET', path: '/identities/', token: tony,
        })),
    );
    for (const row of listed) {
        assertEquals(row, await storedIdentityOf(db, row.id));
    }
    for (const id of [SARAH_CHEN, JESSICA_PARK]) {
        const stored = await storedIdentityOf(db, id);
        assertEquals(stored, { id, kind: 'person' });
        assertEquals(
            listed.filter((row) => row.id === id), [stored],
        );
        const got = await handleRequest(db, apiRequest({
            method: 'GET', path: '/identities/' + id, token: tony,
        }));
        assertStrictEquals(got.status, 200);
        assertEquals(await got.json(), stored);
    }
});
