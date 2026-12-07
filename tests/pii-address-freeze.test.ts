import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import type { DbAdapter } from '../api/db.ts';
import { handleRequest } from '../api/api.ts';
import { ADDRESS_FROZEN } from '../api/routes.ts';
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

// Once an identity's PII holds an address, no PII PUT
// changes it: a changed address plus forgot password is a
// takeover. One 409 and one body whatever is stored or
// offered, so the refusal says nothing about either.

// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const AT = '2026-01-01T00:00:00.000000Z';
const MEMBER_EMAIL = 'ann@example.com';
const OTHER_EMAIL = 'other@example.com';
const FRESH_EMAIL = 'fresh@example.com';
const OUTSIDER_EMAIL = 'outsider@example.com';

type World = {
    readonly db: MemoryDbAdapter;
    readonly organization: string;
    readonly member: string;
    readonly outsider: string;
    readonly service: string;
    readonly adminToken: string;
    readonly memberToken: string;
};

async function world(): Promise<World> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    const organization = generateIdentifier();
    const member = generateIdentifier();
    const other = generateIdentifier();
    const outsider = generateIdentifier();
    const service = generateIdentifier();
    await seedOrganizationDocument(db, organization, 'Alpha');
    await seedPersonIdentity(db, ADMIN, {
        name: 'Admin', email: 'admin@example.com',
        phone: '', bio: '',
    });
    await seedPersonIdentity(db, member, {
        name: 'Ann', email: MEMBER_EMAIL,
        phone: '555-0100', bio: 'Ann bio',
    });
    await seedPersonIdentity(db, other, {
        name: 'Other', email: OTHER_EMAIL,
        phone: '', bio: '',
    });
    await seedPersonIdentity(db, outsider, {
        name: 'Outsider', email: OUTSIDER_EMAIL,
        phone: '', bio: '',
    });
    await seedServiceIdentity(db, service);
    await seedSeat(db, organization, ADMIN, 'admin', AT);
    await seedSeat(db, organization, member, 'member', AT);
    await seedSeat(db, organization, other, 'member', AT);
    await seedSeat(db, organization, service, 'member', AT);
    return {
        db, organization, member, outsider, service,
        adminToken: await organizationToken(ADMIN, organization),
        memberToken: await organizationToken(
            member, organization,
        ),
    };
}

function piiPath(id: string): string {
    return '/identities/' + id + '/pii';
}

function piiOf(name: string, email: string) {
    return { name, email, phone: '555-0100', bio: 'Ann bio' };
}

async function putWith(
    db: DbAdapter,
    id: string,
    token: string,
    body: unknown,
    headers: Readonly<Record<string, string>>,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'PUT', path: piiPath(id), token, body, headers,
    }));
}

function put(
    db: MemoryDbAdapter,
    id: string,
    token: string,
    body: unknown,
): Promise<Response> {
    return putWith(db, id, token, body, {});
}

async function liveEmail(
    fx: World,
    id: string,
): Promise<string> {
    const got = await handleRequest(fx.db, apiRequest({
        method: 'GET', path: piiPath(id), token: fx.adminToken,
    }));
    assertStrictEquals(got.status, 200);
    return (await got.json() as { email: string }).email;
}

async function pairCount(db: MemoryDbAdapter): Promise<number> {
    return (await ownerPairsOf(db)).length;
}

async function assertFrozen(response: Response): Promise<void> {
    assertStrictEquals(response.status, 409);
    assertEquals(await response.json(), { error: ADDRESS_FROZEN });
}

Deno.test('the identity cannot change its own address',
async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    await assertFrozen(await put(
        fx.db, fx.member, fx.memberToken,
        piiOf('Ann', FRESH_EMAIL),
    ));
    assertStrictEquals(
        await liveEmail(fx, fx.member), MEMBER_EMAIL,
    );
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test('an organization admin cannot change a co-member'
+ ' address, so cannot take the account over', async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    await assertFrozen(await put(
        fx.db, fx.member, fx.adminToken,
        piiOf('Ann', 'attacker@example.com'),
    ));
    assertStrictEquals(
        await liveEmail(fx, fx.member), MEMBER_EMAIL,
    );
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test('a co-member organization admin is answered the same'
+ ' bytes whether or not the address is in use', async () => {
    const fx = await world();
    const inUse = await put(
        fx.db, fx.member, fx.adminToken,
        piiOf('Ann', OTHER_EMAIL),
    );
    const fresh = await put(
        fx.db, fx.member, fx.adminToken,
        piiOf('Ann', FRESH_EMAIL),
    );
    assertStrictEquals(inUse.status, fresh.status);
    assertStrictEquals(inUse.status, 409);
    assertEquals(await inUse.text(), await fresh.text());
});

Deno.test('name, phone, and bio stay editable', async () => {
    const fx = await world();
    const edited = await put(
        fx.db, fx.member, fx.memberToken,
        {
            name: 'Ann Marie', email: MEMBER_EMAIL,
            phone: '555-0199', bio: 'edited',
        },
    );
    assertStrictEquals(edited.status, 200);
    const got = await handleRequest(fx.db, apiRequest({
        method: 'GET', path: piiPath(fx.member),
        token: fx.memberToken,
    }));
    assertStrictEquals(got.status, 200);
    assertEquals(await got.json(), {
        id: fx.member, name: 'Ann Marie', email: MEMBER_EMAIL,
        phone: '555-0199', bio: 'edited',
    });
});

Deno.test('a case variant of the live address is the same'
+ ' address', async () => {
    const fx = await world();
    const same = await put(
        fx.db, fx.member, fx.memberToken,
        piiOf('Ann', '  ANN@Example.com '),
    );
    assertStrictEquals(same.status, 200);
    assertStrictEquals(
        await liveEmail(fx, fx.member), MEMBER_EMAIL,
    );
});

Deno.test('after a DELETE, only an empty address lands',
async () => {
    const fx = await world();
    const erased = await handleRequest(fx.db, apiRequest({
        method: 'DELETE', path: piiPath(fx.member),
        token: fx.adminToken,
    }));
    assertStrictEquals(erased.status, 204);
    const before = await pairCount(fx.db);
    for (const email of [MEMBER_EMAIL, 'x@example.com']) {
        await assertFrozen(await put(
            fx.db, fx.member, fx.adminToken, piiOf('Ann', email),
        ));
    }
    assertStrictEquals(await pairCount(fx.db), before);
    const empty = await put(
        fx.db, fx.member, fx.adminToken, piiOf('Ann', ''),
    );
    assertStrictEquals(empty.status, 201);
    assertStrictEquals(await liveEmail(fx, fx.member), '');
});

Deno.test('a slot written empty takes no address', async () => {
    const fx = await world();
    const empty = await put(
        fx.db, fx.service, fx.adminToken, piiOf('Bot', ''),
    );
    assertStrictEquals(empty.status, 201);
    await assertFrozen(await put(
        fx.db, fx.service, fx.adminToken,
        piiOf('Bot', FRESH_EMAIL),
    ));
    assertStrictEquals(await liveEmail(fx, fx.service), '');
});

Deno.test('a service co-member takes no address', async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    await assertFrozen(await put(
        fx.db, fx.service, fx.adminToken,
        piiOf('Bot', FRESH_EMAIL),
    ));
    assertStrictEquals(await pairCount(fx.db), before);
    const empty = await put(
        fx.db, fx.service, fx.adminToken, piiOf('Bot', ''),
    );
    assertStrictEquals(empty.status, 201);
});

// Preconditions precede the content (RFC 9110 §13.2.2): a
// tag the slot's head refuses is the precondition's 412,
// whatever address the body offers, and nothing is written.
for (const [label, email] of [
    ['a new address', FRESH_EMAIL],
    ['the same address', MEMBER_EMAIL],
] as const) {
    Deno.test('a stale If-Match with ' + label + ' answers 412'
    + ' and stores nothing', async () => {
        const fx = await world();
        const first = await put(
            fx.db, fx.member, fx.memberToken,
            piiOf('Ann Marie', MEMBER_EMAIL),
        );
        assertStrictEquals(first.status, 200);
        const staleTag = '"' + pairIdOf(first) + '"';
        const second = await put(
            fx.db, fx.member, fx.memberToken,
            piiOf('Ann', MEMBER_EMAIL),
        );
        assertStrictEquals(second.status, 200);
        const before = await pairCount(fx.db);
        const stale = await putWith(
            fx.db, fx.member, fx.memberToken,
            piiOf('Ann', email), { 'If-Match': staleTag },
        );
        assertStrictEquals(stale.status, 412);
        assertEquals(await stale.json(), {
            error: 'If-Match does not match the current'
                + ' document at /identities/' + fx.member + '/pii',
        });
        assertStrictEquals(await pairCount(fx.db), before);
        assertStrictEquals(
            await liveEmail(fx, fx.member), MEMBER_EMAIL,
        );
    });
}

// The adapter as a handler sees it, except that the first
// read of a PII head runs `between` once the read is done,
// before the handler goes on: a write landing between the
// freeze's read and the statement.
function interleaved(
    db: MemoryDbAdapter,
    between: () => Promise<void>,
): DbAdapter {
    let armed = true;
    const stores = db.messagePairs;
    const messagePairs = new Proxy(stores, {
        get(target, key) {
            if (key === 'getHeadPair') {
                return async (path: string, name: string) => {
                    const head = await target.getHeadPair(
                        path, name,
                    );
                    if (armed && name === 'pii') {
                        armed = false;
                        await between();
                    }
                    return head;
                };
            }
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
    return new Proxy(db, {
        get(target, key) {
            if (key === 'messagePairs') return messagePairs;
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

function piiPairsHolding(
    pairs: readonly { path: string; name: string;
        request: string; response: string }[],
    id: string,
    email: string,
): number {
    return pairs.filter((pair) =>
        pair.path === '/identities/' + id + '/'
        && pair.name === 'pii'
        && (pair.request + pair.response).includes(email)
    ).length;
}

// If-None-Match: * over a live slot is stale at the freeze's
// read. A DELETE landing before the statement must not let
// the create through with an address the freeze never
// judged: the takeover the freeze exists to stop.
Deno.test('a create latch raced by a DELETE lands no new'
+ ' address', async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    const raced = interleaved(fx.db, async () => {
        const erased = await handleRequest(fx.db, apiRequest({
            method: 'DELETE', path: piiPath(fx.member),
            token: fx.adminToken,
        }));
        assertStrictEquals(erased.status, 204);
    });
    const create = await putWith(
        raced, fx.member, fx.adminToken,
        piiOf('Ann', 'attacker@example.com'),
        { 'If-None-Match': '*' },
    );
    assertStrictEquals(create.status, 412);
    assertEquals(await create.json(), {
        error: 'Document already exists at /identities/'
            + fx.member + '/pii',
    });
    const pairs = await ownerPairsOf(fx.db);
    assertStrictEquals(pairs.length, before + 1);
    assertStrictEquals(
        piiPairsHolding(
            pairs, fx.member, 'attacker@example.com',
        ),
        0,
    );
});

// The 412 a stale latch gets at the freeze's read is the one
// the statement gives when the head moves after that read.
Deno.test('the 412 at the freeze read is the statement own',
async () => {
    const fx = await world();
    const first = await put(
        fx.db, fx.member, fx.memberToken,
        piiOf('Ann Marie', MEMBER_EMAIL),
    );
    assertStrictEquals(first.status, 200);
    const tag = '"' + pairIdOf(first) + '"';
    const moved = interleaved(fx.db, async () => {
        const renamed = await put(
            fx.db, fx.member, fx.memberToken,
            piiOf('Ann', MEMBER_EMAIL),
        );
        assertStrictEquals(renamed.status, 200);
    });
    const byStatement = await putWith(
        moved, fx.member, fx.memberToken,
        piiOf('Ann B', MEMBER_EMAIL), { 'If-Match': tag },
    );
    const before = await pairCount(fx.db);
    const atRead = await putWith(
        fx.db, fx.member, fx.memberToken,
        piiOf('Ann B', MEMBER_EMAIL), { 'If-Match': tag },
    );
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(byStatement.status, 412);
    assertStrictEquals(atRead.status, byStatement.status);
    assertEquals(
        headerNamesOf(atRead), headerNamesOf(byStatement),
    );
    assertStrictEquals(
        atRead.headers.get('content-type'),
        byStatement.headers.get('content-type'),
    );
    assertStrictEquals(await atRead.text(), await byStatement.text());
});

function headerNamesOf(response: Response): string[] {
    return [...response.headers.keys()].sort();
}

// The identity genesis is stale over the live identity, so
// the statement lands nothing, its PII included.
Deno.test('the members statement cannot reach an existing'
+ ' identity PII', async () => {
    const fx = await world();
    const before = await ownerPairsOf(fx.db);
    const refused = await handleRequest(fx.db, apiRequest({
        method: 'POST',
        path: '/organizations/' + fx.organization
            + '/memberships/',
        token: fx.adminToken,
        body: {
            id: fx.outsider,
            kind: 'human',
            membership: { type: 'member', at: AT },
            identity: {
                title: '', department: '',
                strengths: [], team_dimensions: {},
            },
            pii: {
                name: 'Ann', email: FRESH_EMAIL,
                phone: '', bio: '',
            },
        },
    }));
    assertStrictEquals(refused.status, 409);
    assertEquals(await refused.json(), {
        error: 'Document already exists at /identities/'
            + fx.outsider,
    });
    assertEquals(await ownerPairsOf(fx.db), before);
});
