import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { organizationToken } from './token-fixtures.ts';
import { seedOrganizationDocument } from './test-fixtures.ts';
import {
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { apiRequest, pairIdOf } from './http-fixtures.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { generateIdentifier } from '../shared/identifier.ts';

// An identity's kind does not change: a PUT naming a kind
// other than the stored one is refused and lands nothing. A
// person made a service could have keys registered in their
// name and be signed in as by client_credentials, with
// their roles in every organization.

// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const AT = '2026-01-01T00:00:00.000000Z';
const KIND_FROZEN = 'the kind cannot be changed';
const NOT_A_SERVICE =
    'client registration requires a kind-\'service\' identity';
const REGISTRATION = {
    grant_types: 'client_credentials',
    redirect_uris: '',
    jwks: '{"keys":[]}',
    aud: 'fusion-angle',
    status: 'active',
};

type World = {
    readonly db: MemoryDbAdapter;
    readonly person: string;
    readonly service: string;
    readonly adminToken: string;
};

async function world(): Promise<World> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    const organization = generateIdentifier();
    const person = generateIdentifier();
    const service = generateIdentifier();
    await seedOrganizationDocument(db, organization, 'Alpha');
    await seedPersonIdentity(db, ADMIN, {
        name: 'Admin', email: 'admin@example.com',
        phone: '', bio: '',
    });
    await seedPersonIdentity(db, person, {
        name: 'Ann', email: 'ann@example.com',
        phone: '', bio: '',
    });
    await seedServiceIdentity(db, service);
    await seedSeat(db, organization, ADMIN, 'admin', AT);
    await seedSeat(db, organization, person, 'member', AT);
    await seedSeat(db, organization, service, 'member', AT);
    return {
        db, person, service,
        adminToken: await organizationToken(ADMIN, organization),
    };
}

function putWith(
    fx: World,
    path: string,
    token: string,
    body: unknown,
    headers: Readonly<Record<string, string>>,
): Promise<Response> {
    return handleRequest(fx.db, apiRequest({
        method: 'PUT', path, token, body, headers,
    }));
}

function put(
    fx: World,
    path: string,
    body: unknown,
): Promise<Response> {
    return putWith(fx, path, fx.adminToken, body, {});
}

async function kindOf(fx: World, id: string): Promise<string> {
    const got = await handleRequest(fx.db, apiRequest({
        method: 'GET', path: '/identities/' + id,
        token: fx.adminToken,
    }));
    assertStrictEquals(got.status, 200);
    return (await got.json() as { kind: string }).kind;
}

// A person's identity document with its profile, `title`
// telling one version from another.
function profiledPerson(title: string): Record<string, unknown> {
    return {
        kind: 'person', title, department: 'R&D',
        strengths: [], team_dimensions: {},
    };
}

async function pairCount(db: MemoryDbAdapter): Promise<number> {
    return (await ownerPairsOf(db)).length;
}

async function assertFrozen(response: Response): Promise<void> {
    assertStrictEquals(response.status, 409);
    assertEquals(await response.json(), { error: KIND_FROZEN });
}

Deno.test('an organization admin cannot make a co-member person'
+ ' a service, so cannot register keys in their name',
async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    await assertFrozen(await put(
        fx, '/identities/' + fx.person, { kind: 'service' },
    ));
    assertStrictEquals(await kindOf(fx, fx.person), 'person');
    assertStrictEquals(await pairCount(fx.db), before);
    const registered = await put(
        fx, '/identities/' + fx.person + '/registration',
        { ...REGISTRATION },
    );
    assertStrictEquals(registered.status, 400);
    assertEquals(await registered.json(), { error: NOT_A_SERVICE });
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test('an organization admin cannot make a co-member service'
+ ' a person', async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    await assertFrozen(await put(
        fx, '/identities/' + fx.service, { kind: 'person' },
    ));
    assertStrictEquals(await kindOf(fx, fx.service), 'service');
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test('a service cannot be made a person with a profile'
+ ' either', async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    await assertFrozen(await put(
        fx, '/identities/' + fx.service, profiledPerson('Engineer'),
    ));
    assertStrictEquals(await kindOf(fx, fx.service), 'service');
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test('any other kind is refused and lands nothing',
async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    for (const [id, stored] of [
        [fx.person, 'person'], [fx.service, 'service'],
    ] as const) {
        for (const kind of ['human', 'ai', 'robot', '']) {
            const refused = await put(
                fx, '/identities/' + id, { kind },
            );
            assertStrictEquals(refused.status, 400, kind);
            await refused.body?.cancel();
            assertStrictEquals(await kindOf(fx, id), stored);
        }
    }
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test('a PUT that restates the kind answers as before',
async () => {
    const fx = await world();
    for (const [id, kind] of [
        [fx.person, 'person'], [fx.service, 'service'],
    ] as const) {
        const restated = await put(fx, '/identities/' + id, { kind });
        assertStrictEquals(restated.status, 200, kind);
        assertEquals(await restated.json(), { id, kind });
        assertStrictEquals(await kindOf(fx, id), kind);
    }
});

Deno.test('a person\'s profile still lands under its kind',
async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    const profiled = await put(
        fx, '/identities/' + fx.person, profiledPerson('Engineer'),
    );
    assertStrictEquals(profiled.status, 200);
    assertEquals(
        await profiled.json(),
        { id: fx.person, ...profiledPerson('Engineer') },
    );
    assertStrictEquals(await pairCount(fx.db), before + 1);
});

// A tag that names the current head passes the
// precondition, and the kind is still frozen: the refusal
// is the content's, not the conditional's.
Deno.test('a current If-Match with another kind answers 409'
+ ' and stores nothing', async () => {
    const fx = await world();
    const first = await put(
        fx, '/identities/' + fx.person, profiledPerson('First'),
    );
    assertStrictEquals(first.status, 200);
    const currentTag = '"' + pairIdOf(first) + '"';
    await first.body?.cancel();
    const before = await pairCount(fx.db);
    await assertFrozen(await putWith(
        fx, '/identities/' + fx.person, fx.adminToken,
        { kind: 'service' }, { 'If-Match': currentTag },
    ));
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(await kindOf(fx, fx.person), 'person');
});

// Preconditions precede the content (RFC 9110 §13.2.2): a
// tag the head refuses is the precondition's 412, whatever
// kind the body names, and nothing is written.
for (const [label, kind] of [
    ['another kind', 'service'],
    ['the same kind', 'person'],
] as const) {
    Deno.test('a stale If-Match with ' + label + ' answers 412'
    + ' and stores nothing', async () => {
        const fx = await world();
        const first = await put(
            fx, '/identities/' + fx.person, profiledPerson('First'),
        );
        assertStrictEquals(first.status, 200);
        const staleTag = '"' + pairIdOf(first) + '"';
        await first.body?.cancel();
        const second = await put(
            fx, '/identities/' + fx.person, profiledPerson('Second'),
        );
        assertStrictEquals(second.status, 200);
        await second.body?.cancel();
        const before = await pairCount(fx.db);
        const stale = await putWith(
            fx, '/identities/' + fx.person, fx.adminToken,
            { kind }, { 'If-Match': staleTag },
        );
        assertStrictEquals(stale.status, 412);
        assertEquals(await stale.json(), {
            error: 'If-Match does not match the current'
                + ' document at /identities/' + fx.person,
        });
        assertStrictEquals(await pairCount(fx.db), before);
        assertStrictEquals(await kindOf(fx, fx.person), 'person');
    });
}
