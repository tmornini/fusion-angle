import { assert, assertEquals, assertStrictEquals } from
    '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { organizationToken } from './token-fixtures.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import {
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { firstProviderModel } from './member-fixtures.ts';
import { landMembership } from './membership-fixtures.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import {
    apiRequest,
    partBodiesOf,
} from './http-fixtures.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import { SYSTEM_MEMBER_ID } from '../shared/types.ts';

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const SARAH = 'toccYYkLEABmlbpHJalgtQ';
const DAVE = generateIdentifier();
// organizationToken's subject.
const ORGANIZATION_ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const AT = '2026-01-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
const INVITATION_ALPHABET =
    'state must be one of pending, declined, revoked';
const MEMBERSHIP_ALPHABET =
    'state must be one of accepted, removed';
const SYSTEM_SEAT =
    'the system identity cannot hold a seat';

function nest(
    view: 'memberships' | 'invitations',
    search = '',
): string {
    return '/organizations/' + STARK + '/' + view + '/'
        + search;
}

async function seeded(): Promise<{
    db: MemoryDbAdapter;
    admin: string;
    member: string;
}> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await seedPersonIdentity(db, SARAH, {
        name: 'Sarah',
        email: 'sarah@x.com',
        phone: '',
        bio: '',
    });
    await seedSeat(db, STARK, SARAH, 'member', AT);
    await seedPersonIdentity(db, DAVE, {
        name: 'Dave',
        email: 'dave@x.com',
        phone: '',
        bio: '',
    });
    const admin = await organizationToken();
    const invited = await handleRequest(db, apiRequest({
        method: 'POST',
        path: nest('invitations'),
        token: admin,
        body: {
            email: 'dave@x.com',
            at: AT,
            expiresAt: EXPIRES_AT,
        },
    }));
    assertStrictEquals(invited.status, 201);
    await invited.body?.cancel();
    return {
        db,
        admin,
        member: await organizationToken(SARAH, STARK),
    };
}

async function statesOf(
    db: MemoryDbAdapter,
    path: string,
    token: string,
): Promise<{ status: number; states: string[] }> {
    const response = await handleRequest(db, apiRequest({
        method: 'GET', path, token,
    }));
    if (response.status !== 200) {
        const text = await response.text();
        return { status: response.status, states: [text] };
    }
    const rows = await partBodiesOf<{ state: string }>(
        response,
    );
    return {
        status: response.status,
        states: rows.map((row) => row.state),
    };
}

function aiBody(id: string) {
    return {
        id,
        kind: 'ai',
        membership: { type: 'member', at: AT },
        ai: {
            name: 'Ops Assistant',
            description: 'Triage',
            skill_focus: 'routing',
            model: firstProviderModel().id,
        },
    };
}

function serviceBody(id: string) {
    return {
        id,
        kind: 'service',
        membership: { type: 'member', at: AT },
        service: {
            name: 'Nightly import',
            description: 'Loads the ledger export',
        },
    };
}

async function post(
    db: MemoryDbAdapter, token: string, body: unknown,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'POST', path: nest('memberships'),
        token, body,
    }));
}

async function read(
    db: MemoryDbAdapter, token: string, path: string,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'GET', path, token,
    }));
}

Deno.test('admin GET memberships defaults to accepted',
async () => {
    const { db, admin } = await seeded();
    const got = await statesOf(
        db, nest('memberships'), admin,
    );
    assertStrictEquals(got.status, 200);
    assert(got.states.length > 0);
    assert(got.states.every(
        (state) => state === 'accepted',
    ));
});

Deno.test('member GET memberships ?state=removed is'
    + ' the removed view', async () => {
    const { db, member } = await seeded();
    const response = await handleRequest(
        db, apiRequest({
            method: 'GET',
            path: nest('memberships', '?state=removed'),
            token: member,
        }),
    );
    assert(
        response.status === 200
            || response.status === 204,
    );
    if (response.status === 204) {
        await response.body?.cancel();
        return;
    }
    const rows = await partBodiesOf<{ state: string }>(
        response,
    );
    assert(rows.every((row) => row.state === 'removed'));
});

Deno.test('member GET memberships ?state=pending names'
    + ' the memberships alphabet', async () => {
    const { db, member } = await seeded();
    const response = await handleRequest(
        db, apiRequest({
            method: 'GET',
            path: nest('memberships', '?state=pending'),
            token: member,
        }),
    );
    assertStrictEquals(response.status, 400);
    assertEquals(await response.json(), {
        error: MEMBERSHIP_ALPHABET,
    });
});

Deno.test('admin GET invitations defaults to pending',
async () => {
    const { db, admin } = await seeded();
    const got = await statesOf(
        db, nest('invitations'), admin,
    );
    assert(
        got.status === 200 || got.status === 204,
    );
    if (got.status === 204) return;
    assert(got.states.length > 0);
    assert(got.states.every(
        (state) => state === 'pending',
    ));
});

Deno.test('member GET invitations is forbidden',
async () => {
    const { db, member } = await seeded();
    const response = await handleRequest(
        db, apiRequest({
            method: 'GET',
            path: nest('invitations'),
            token: member,
        }),
    );
    assertStrictEquals(response.status, 403);
    await response.body?.cancel();
});

Deno.test('admin GET invitations ?state=declined is'
    + ' the declined view', async () => {
    const { db, admin } = await seeded();
    const response = await handleRequest(
        db, apiRequest({
            method: 'GET',
            path: nest('invitations', '?state=declined'),
            token: admin,
        }),
    );
    assert(
        response.status === 200
            || response.status === 204,
    );
    if (response.status === 204) {
        await response.body?.cancel();
        return;
    }
    const rows = await partBodiesOf<{ state: string }>(
        response,
    );
    assert(rows.every((row) => row.state === 'declined'));
});

Deno.test('admin GET invitations ?state=accepted names'
    + ' the invitations alphabet', async () => {
    const { db, admin } = await seeded();
    const response = await handleRequest(
        db, apiRequest({
            method: 'GET',
            path: nest('invitations', '?state=accepted'),
            token: admin,
        }),
    );
    assertStrictEquals(response.status, 400);
    assertEquals(await response.json(), {
        error: INVITATION_ALPHABET,
    });
});

Deno.test(
    'admin POST memberships creates one accepted'
    + ' person',
    async () => {
        const { db, admin, member } = await seeded();
        const id = generateIdentifier();
        const name = membershipNameOf(STARK, id);
        const body = {
            id,
            kind: 'human',
            membership: { type: 'member', at: AT },
            profile: {
                title: 'Engineer',
                department: 'Product',
                strengths: [],
                team_dimensions: {},
            },
            pii: {
                name: 'Ada',
                email: 'ada@x.com',
                phone: '',
                bio: '',
            },
        };
        const created = await handleRequest(
            db, apiRequest({
                method: 'POST',
                path: nest('memberships'),
                token: admin,
                body,
            }),
        );
        assertStrictEquals(created.status, 201);
        assertStrictEquals(
            created.headers.get('location'),
            '/organizations/' + STARK
                + '/invitations/' + name,
        );
        const etag = created.headers.get('etag');
        assert(etag !== null && etag !== '');
        assertEquals(await created.json(), {
            id: name,
            organization_id: STARK,
            identity_id: id,
            type: 'member',
            state: 'accepted',
            at: AT,
        });
        const membership = await db.messagePairs
            .getHeadPair('/invitations/', name);
        assert(membership !== null);
        assertStrictEquals(
            etag, '"' + membership.id + '"',
        );
        const identity = await db.messagePairs
            .getHeadPair('/identities/', id);
        assert(identity !== null);
        const pii = await db.messagePairs.getHeadPair(
            '/identities/' + id + '/', 'pii',
        );
        assert(pii !== null);
        const count = (
            await db.messagePairs.getAll()
        ).length;
        const resent = await handleRequest(
            db, apiRequest({
                method: 'POST',
                path: nest('memberships'),
                token: admin,
                body,
            }),
        );
        assertStrictEquals(resent.status, 409);
        await resent.body?.cancel();
        assertStrictEquals(
            (await db.messagePairs.getAll()).length,
            count,
        );
        const forbidden = await handleRequest(
            db, apiRequest({
                method: 'POST',
                path: nest('memberships'),
                token: member,
                body: {
                    ...body,
                    id: generateIdentifier(),
                },
            }),
        );
        assertStrictEquals(forbidden.status, 403);
        await forbidden.body?.cancel();
        const incomplete = await handleRequest(
            db, apiRequest({
                method: 'POST',
                path: nest('memberships'),
                token: admin,
                body: {
                    ...body,
                    id: generateIdentifier(),
                    profile: {
                        department: 'Product',
                        strengths: [],
                        team_dimensions: {},
                    },
                },
            }),
        );
        assertStrictEquals(incomplete.status, 400);
        await incomplete.body?.cancel();
        const listed = await handleRequest(
            db, apiRequest({
                method: 'GET',
                path: nest('memberships'),
                token: admin,
            }),
        );
        assertStrictEquals(listed.status, 200);
        const rows = await partBodiesOf<{
            identity_id: string;
        }>(listed);
        assert(rows.some(
            (row) => row.identity_id === id,
        ));
    },
);

function humanBody(id: string) {
    return {
        id,
        kind: 'human',
        membership: { type: 'member', at: AT },
        profile: {
            title: 'QA Lead',
            department: 'Operations',
            strengths: [],
            team_dimensions: {},
        },
        pii: {
            name: 'Ada',
            email: 'ada@x.com',
            phone: '',
            bio: '',
        },
    };
}

// One statement, four geneses: each lands one pair, all at
// one stamp.
Deno.test('a human statement lands the membership, the'
    + ' identity, the PII, and the profile', async () => {
    const { db, admin } = await seeded();
    const id = generateIdentifier();
    const name = membershipNameOf(STARK, id);
    const created = await post(db, admin, humanBody(id));
    assertStrictEquals(created.status, 201);
    await created.body?.cancel();
    const profile = await read(
        db, admin, nest('invitations') + name + '/profile',
    );
    assertStrictEquals(profile.status, 200);
    assertEquals(await profile.json(), {
        id: name,
        title: 'QA Lead',
        department: 'Operations',
        strengths: [],
        team_dimensions: {},
    });
    const identity = await read(db, admin, '/identities/' + id);
    assertStrictEquals(identity.status, 200);
    assertEquals(await identity.json(), { id, kind: 'person' });
    const pairs = await ownerPairsOf(db);
    const landed = [
        ['/invitations/', name],
        ['/identities/', id],
        ['/identities/' + id + '/', 'pii'],
        ['/invitations/' + name + '/', 'profile'],
    ].map(([path, document]) => pairs.filter(
        (pair) => pair.path === path && pair.name === document,
    ));
    assertEquals(
        landed.map((found) => found.length), [1, 1, 1, 1],
    );
    assertStrictEquals(
        new Set(landed.map((found) => found[0]!.response_at))
            .size,
        1,
    );
    // The identity's pair is stamped with the token's
    // identity, the organization admin who sent the statement.
    assertStrictEquals(
        landed[1]![0]!.requester_identity_id, ORGANIZATION_ADMIN,
    );
});

Deno.test('the statement refuses an identity body',
async () => {
    const { db, admin } = await seeded();
    const id = generateIdentifier();
    const { profile: identity, ...rest } = humanBody(id);
    const before = (await db.messagePairs.getAll()).length;
    const refused = await post(db, admin, { ...rest, identity });
    assertStrictEquals(refused.status, 400);
    assertEquals(await refused.json(), {
        error: 'unexpected key "identity" for MembershipCreate',
    });
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test('a human statement without a profile is 400',
async () => {
    const { db, admin } = await seeded();
    const { profile: _profile, ...rest } = humanBody(
        generateIdentifier(),
    );
    const before = (await db.messagePairs.getAll()).length;
    const refused = await post(db, admin, rest);
    assertStrictEquals(refused.status, 400);
    assertEquals(await refused.json(), {
        error: 'missing required key "profile" for MembershipCreate',
    });
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test('an AI or service statement carrying a profile is 400',
async () => {
    const { db, admin } = await seeded();
    const { profile } = humanBody(generateIdentifier());
    for (
        const body of [
            aiBody(generateIdentifier()),
            serviceBody(generateIdentifier()),
        ]
    ) {
        const before = (await db.messagePairs.getAll()).length;
        const refused = await post(db, admin, { ...body, profile });
        assertStrictEquals(refused.status, 400);
        assertEquals(await refused.json(), {
            error: 'unexpected key "profile" for MembershipCreate',
        });
        assertStrictEquals(
            (await db.messagePairs.getAll()).length, before,
        );
    }
});

Deno.test('admin POST memberships creates one accepted AI',
async () => {
    const { db, admin, member } = await seeded();
    const id = generateIdentifier();
    const name = membershipNameOf(STARK, id);
    const body = aiBody(id);
    const created = await post(db, admin, body);
    assertStrictEquals(created.status, 201);
    assertStrictEquals(
        created.headers.get('location'),
        '/organizations/' + STARK + '/invitations/' + name,
    );
    assertEquals(await created.json(), {
        id: name, organization_id: STARK, identity_id: id,
        type: 'member', state: 'accepted', at: AT,
    });
    const identity = await read(
        db, admin, '/identities/' + id,
    );
    assertStrictEquals(identity.status, 200);
    assertEquals(
        await identity.json(), { id, kind: 'service' },
    );
    const agent = await read(
        db, admin,
        '/organizations/' + STARK + '/ai-agents/' + id,
    );
    assertStrictEquals(agent.status, 200);
    assertEquals(await agent.json(), { id, ...body.ai });
    assertStrictEquals(
        await db.messagePairs.getHeadPair(
            '/identities/' + id + '/', 'pii',
        ),
        null,
    );
    const count = (await db.messagePairs.getAll()).length;
    const resent = await post(db, admin, body);
    assertStrictEquals(resent.status, 409);
    await resent.body?.cancel();
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, count,
    );
    const forbidden = await post(
        db, member, aiBody(generateIdentifier()),
    );
    assertStrictEquals(forbidden.status, 403);
    await forbidden.body?.cancel();
});

Deno.test('admin POST memberships creates one accepted service',
async () => {
    const { db, admin, member } = await seeded();
    const id = generateIdentifier();
    const name = membershipNameOf(STARK, id);
    const body = serviceBody(id);
    const created = await post(db, admin, body);
    assertStrictEquals(created.status, 201);
    assertStrictEquals(
        created.headers.get('location'),
        '/organizations/' + STARK + '/invitations/' + name,
    );
    assertEquals(await created.json(), {
        id: name, organization_id: STARK, identity_id: id,
        type: 'member', state: 'accepted', at: AT,
    });
    const identity = await read(
        db, admin, '/identities/' + id,
    );
    assertStrictEquals(identity.status, 200);
    assertEquals(
        await identity.json(), { id, kind: 'service' },
    );
    const service = await read(
        db, admin,
        '/organizations/' + STARK + '/services/' + id,
    );
    assertStrictEquals(service.status, 200);
    assertEquals(
        await service.json(), { id, ...body.service },
    );
    assertStrictEquals(
        await db.messagePairs.getHeadPair(
            '/identities/' + id + '/', 'pii',
        ),
        null,
    );
    const count = (await db.messagePairs.getAll()).length;
    const resent = await post(db, admin, body);
    assertStrictEquals(resent.status, 409);
    await resent.body?.cancel();
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, count,
    );
    const forbidden = await post(
        db, member, serviceBody(generateIdentifier()),
    );
    assertStrictEquals(forbidden.status, 403);
    await forbidden.body?.cancel();
});

// No default member kind: a body that names none is
// refused, never read as a human.
Deno.test('a memberships POST names its member kind',
async () => {
    const { db, admin } = await seeded();
    const { kind: _kind, ...kindless } = aiBody(
        generateIdentifier(),
    );
    for (const body of [
        kindless,
        { ...aiBody(generateIdentifier()), kind: 'robot' },
        { ...aiBody(generateIdentifier()), kind: 'service' },
    ]) {
        const res = await post(db, admin, body);
        assertStrictEquals(res.status, 400);
        await res.body?.cancel();
    }
});

Deno.test('a service member PUT edits its live document',
async () => {
    const { db, admin } = await seeded();
    const id = generateIdentifier();
    const created = await post(db, admin, serviceBody(id));
    assertStrictEquals(created.status, 201);
    await created.body?.cancel();
    const path = '/organizations/' + STARK + '/services/' + id;
    const held = await read(db, admin, path);
    assertStrictEquals(held.status, 200);
    await held.body?.cancel();
    const edited = { name: 'Nightly import', description: 'v2' };
    const put = await handleRequest(db, apiRequest({
        method: 'PUT', path, token: admin, body: edited,
        headers: { 'If-Match': held.headers.get('ETag')! },
    }));
    assertStrictEquals(put.status, 200);
    assertEquals(await put.json(), { id, ...edited });
});

Deno.test('an AI or service member is never created an'
    + ' organization admin', async () => {
    const { db, admin } = await seeded();
    for (const body of [
        aiBody(generateIdentifier()),
        serviceBody(generateIdentifier()),
    ]) {
        const res = await post(db, admin, {
            ...body, membership: { type: 'admin', at: AT },
        });
        assertStrictEquals(res.status, 400);
        assertEquals(await res.json(), {
            error: 'an AI or service member cannot be an'
                + ' organization admin',
        });
        assertStrictEquals(
            await db.messagePairs.getHeadPair(
                '/invitations/',
                membershipNameOf(STARK, body.id),
            ),
            null,
        );
    }
});

// A membership read carries its identity's kind, derived
// when served and never stored: the one rule every roster
// reader sorts members by.
Deno.test('a membership read carries its identity\'s kind',
async () => {
    const { db, admin } = await seeded();
    const id = generateIdentifier();
    const name = membershipNameOf(STARK, id);
    const created = await post(db, admin, serviceBody(id));
    assertStrictEquals(created.status, 201);
    const stored = await created.json() as Record<
        string, unknown
    >;
    assertStrictEquals(stored['identity_kind'], undefined);
    const listed = await read(db, admin, nest('memberships'));
    assertStrictEquals(listed.status, 200);
    const rows = await partBodiesOf<{
        identity_id: string;
        identity_kind?: string;
    }>(listed);
    assertEquals(
        Object.fromEntries(rows.map(
            (row) => [row.identity_id, row.identity_kind],
        )),
        {
            XXZruirZyAOoRpNxaDnpSA: 'person',
            [SARAH]: 'person',
            [id]: 'service',
        },
    );
    const item = await read(
        db, admin, nest('invitations') + name,
    );
    assertStrictEquals(item.status, 200);
    const seat = await item.json() as Record<string, unknown>;
    assertStrictEquals(seat['identity_kind'], 'service');
});

// A seat names an identity with its document (memberGeneses
// and postBootstrapIn write both), so an organization
// admin's genesis naming an unknown identity is refused as
// absent (RFC 9110 §15.5.5): it appends nothing, and every
// membership read of the organization still answers.
Deno.test('a seat for an identity with no document is'
    + ' refused',
async () => {
    const { db, admin } = await seeded();
    const ghost = generateIdentifier();
    const name = membershipNameOf(STARK, ghost);
    const before = (await db.messagePairs.getAll()).length;
    const seated = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: nest('invitations') + name,
        token: admin,
        body: { state: 'accepted', type: 'member', at: AT },
        headers: { 'If-None-Match': '*' },
    }));
    assertStrictEquals(seated.status, 404);
    assertEquals(await seated.json(), {
        error: 'Not found: identities/' + ghost,
    });
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
    const item = await read(
        db, admin, nest('invitations') + name,
    );
    assertStrictEquals(item.status, 404);
    await item.body?.cancel();
    const listed = await read(db, admin, nest('memberships'));
    assertStrictEquals(listed.status, 200);
    const rows = await partBodiesOf<{
        identity_id: string;
        identity_kind?: string;
    }>(listed);
    assertEquals(
        Object.fromEntries(rows.map(
            (row) => [row.identity_id, row.identity_kind],
        )),
        {
            XXZruirZyAOoRpNxaDnpSA: 'person',
            [SARAH]: 'person',
        },
    );
});

// The system identity authors the seed and holds no seat
// in any organization. Its document is the seed's (kind
// service), so the unknown-identity 404 does not speak;
// an organization admin's genesis naming it is refused as
// a conflict, appends nothing, and leaves no item to read.
Deno.test('a seat for the system identity is refused',
async () => {
    const { db, admin } = await seeded();
    await seedServiceIdentity(db, SYSTEM_MEMBER_ID);
    const name = membershipNameOf(STARK, SYSTEM_MEMBER_ID);
    const before = (await db.messagePairs.getAll()).length;
    const seated = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: nest('invitations') + name,
        token: admin,
        body: { state: 'accepted', type: 'member', at: AT },
        headers: { 'If-None-Match': '*' },
    }));
    assertStrictEquals(seated.status, 409);
    assertEquals(await seated.json(), { error: SYSTEM_SEAT });
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
    const item = await read(
        db, admin, nest('invitations') + name,
    );
    assertStrictEquals(item.status, 404);
    await item.body?.cancel();
});

// Below the gate a store bug can leave the system identity
// a removed seat. The table moves a removed seat back to
// accepted for an organization admin; the rule refuses
// any accepted seat for it, so the reinstatement is the
// same conflict and appends nothing.
Deno.test('a removed system seat is never reinstated',
async () => {
    const { db, admin } = await seeded();
    await seedServiceIdentity(db, SYSTEM_MEMBER_ID);
    await landMembership(
        db, STARK, SYSTEM_MEMBER_ID, 'removed', 'member', AT,
    );
    const path = nest('invitations')
        + membershipNameOf(STARK, SYSTEM_MEMBER_ID);
    const held = await read(db, admin, path);
    assertStrictEquals(held.status, 200);
    await held.body?.cancel();
    const before = (await db.messagePairs.getAll()).length;
    const reinstated = await handleRequest(db, apiRequest({
        method: 'PUT',
        path,
        token: admin,
        body: { state: 'accepted', type: 'member', at: AT },
        headers: { 'If-Match': held.headers.get('ETag')! },
    }));
    assertStrictEquals(reinstated.status, 409);
    assertEquals(
        await reinstated.json(), { error: SYSTEM_SEAT },
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

// The statement declares its own identity genesis, so on
// a seeded db it would collide with the seed's document;
// the refusal is the rule, not the collision, and answers
// the same conflict before any write.
Deno.test('the memberships statement refuses the system'
    + ' identity', async () => {
    const { db, admin } = await seeded();
    await seedServiceIdentity(db, SYSTEM_MEMBER_ID);
    const before = (await db.messagePairs.getAll()).length;
    const created = await post(
        db, admin, serviceBody(SYSTEM_MEMBER_ID),
    );
    assertStrictEquals(created.status, 409);
    assertEquals(await created.json(), { error: SYSTEM_SEAT });
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

// On the seeded state — the system identity's document
// present, no seat — no organization-nest read names it:
// a seat row by its identity_id, an identity row by its id.
Deno.test('no organization-nest read lists the system'
    + ' identity', async () => {
    const { db, admin } = await seeded();
    await seedServiceIdentity(db, SYSTEM_MEMBER_ID);
    for (const path of [
        nest('memberships', '?state=accepted'),
        nest('invitations'),
        '/identities/',
    ]) {
        const listed = await read(db, admin, path);
        assertStrictEquals(listed.status, 200, path);
        const rows = await partBodiesOf<{
            id: string;
            identity_id?: string;
        }>(listed);
        assert(rows.length > 0, path);
        assert(
            rows.every((row) =>
                row.id !== SYSTEM_MEMBER_ID
                && row.identity_id !== SYSTEM_MEMBER_ID),
            path,
        );
    }
});

// Below the gate a store bug can still seat an identity with
// no document; an organization-nest roster read then fails
// loudly, never reading the seat as a person. Identity-nest
// reads serve as stored.
Deno.test('a read of a seat with no identity fails loudly',
async () => {
    const { db, admin } = await seeded();
    const ghost = generateIdentifier();
    await landMembership(
        db, STARK, ghost, 'accepted', 'member', AT,
    );
    for (const path of [
        nest('memberships'),
        nest('invitations') + membershipNameOf(STARK, ghost),
    ]) {
        const { result: got, calls } = await captureConsole(
            'error', () => read(db, admin, path),
        );
        assertStrictEquals(got.status, 500, path);
        assertEquals(
            await got.json(), { error: 'internal error' },
        );
        assertStrictEquals(calls.length, 1, path);
        const [event, , error] = calls[0]!;
        assertStrictEquals(event, 'request failed');
        assertStrictEquals(
            (error as Error).message,
            'no identity document for ' + ghost,
        );
    }
});
