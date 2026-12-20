import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { organizationToken } from './token-fixtures.ts';
import {
    apiRequest,
    invitationLatched,
} from './http-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import {
    seedIdentityDocument,
    seedIdentityPii,
} from './identity-fixtures.ts';
import { landMembership } from './membership-fixtures.ts';
import { firstProviderModel } from './member-fixtures.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';

// The profile beside a membership: what one organization
// says about the person in one seat. It is read by every
// member of its organization, and written and removed by an
// organization admin alone.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const MEMBER = 'MQFcPtrZPIGjMCRAXtZUnA';
const AT = '2026-04-01T00:00:00.000000Z';

const B = {
    title: 'Chief Executive Officer',
    department: 'Product',
    strengths: ['Strategic Planning'],
};
const CONTRACTOR = { ...B, title: 'Contractor' };
const CREATE = { 'If-None-Match': '*' };
const VERBS = ['GET', 'PUT', 'DELETE', 'QUERY'] as const;

const SERVICE_SEAT =
    'a profile is for a human seat; an AI or a service'
    + ' member has its own document';
const PATH =
    'forbidden: path organization does not match the token'
    + ' organization';

function unaccepted(state: string): string {
    return 'a profile is written for an accepted'
        + ' membership; this one is ' + state;
}

function role(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' requires a role this principal lacks';
}

function half(name: string): string {
    return 'forbidden: invitations/' + name
        + ' belongs to a different organization';
}

function profilePath(organization: string, id: string): string {
    return `/organizations/${organization}/invitations/`
        + `${organization}:${id}/profile`;
}

function profileOf(
    organization: string,
    id: string,
    body: typeof B,
): Record<string, unknown> {
    return { id: membershipNameOf(organization, id), ...body };
}

// Stark and Wayne; Tony an organization admin at both; a
// plain member at Stark.
async function world(): Promise<{
    db: MemoryDbAdapter;
    stark: string;
    wayne: string;
    member: string;
}> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedSeat(db, STARK, TONY, 'admin');
    await seedSeat(db, WAYNE, TONY, 'admin');
    await seedSeat(db, STARK, MEMBER, 'member');
    return {
        db,
        stark: await organizationToken(TONY, STARK),
        wayne: await organizationToken(TONY, WAYNE),
        member: await organizationToken(MEMBER, STARK),
    };
}

function send(
    db: MemoryDbAdapter,
    method: string,
    path: string,
    token: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method, path, token,
        ...(body !== undefined ? { body } : {}),
        ...(headers !== undefined ? { headers } : {}),
    }));
}

// One request per verb, each formed so that nothing but the
// refusal under test stands between it and the profile.
function sendVerb(
    db: MemoryDbAdapter,
    verb: typeof VERBS[number],
    path: string,
    token: string,
): Promise<Response> {
    if (verb === 'PUT') {
        return send(db, verb, path, token, CONTRACTOR, CREATE);
    }
    if (verb === 'QUERY') {
        return send(db, verb, path, token, { q: 'Chief' });
    }
    return send(db, verb, path, token);
}

async function assertError(
    response: Response,
    status: number,
    error: string,
): Promise<void> {
    assertStrictEquals(response.status, status);
    assertEquals(await response.json(), { error });
}

async function assertStatus(
    response: Response,
    status: number,
): Promise<void> {
    assertStrictEquals(response.status, status);
    await response.body?.cancel();
}

// A profile written new: the entity tag its 201 names.
async function written(
    db: MemoryDbAdapter,
    path: string,
    token: string,
    body: typeof B = B,
): Promise<string> {
    const response = await send(
        db, 'PUT', path, token, body, CREATE,
    );
    await assertStatus(response, 201);
    const tag = response.headers.get('etag');
    if (tag === null) {
        throw new Error('a profile write named no entity tag');
    }
    return tag;
}

async function read(
    db: MemoryDbAdapter,
    path: string,
    token: string,
): Promise<unknown> {
    const response = await send(db, 'GET', path, token);
    assertStrictEquals(response.status, 200);
    return response.json();
}

// The owner's pairs at one profile, hidden ones included.
async function profilePairCount(
    db: MemoryDbAdapter,
    name: string,
): Promise<number> {
    return (await ownerPairsOf(db)).filter((pair) =>
        pair.path === '/invitations/' + name + '/'
        && pair.name === 'profile'
    ).length;
}

Deno.test('a PUT with If-None-Match: * creates the profile',
async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    const created = await send(
        db, 'PUT', path, stark, B, CREATE,
    );
    assertStrictEquals(created.status, 201);
    const profile = {
        id: 'AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA',
        ...B,
    };
    assertEquals(await created.json(), profile);
    assertEquals(await read(db, path, stark), profile);
});

Deno.test('a sent id is dropped for the path\'s membership name',
async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    const created = await send(
        db, 'PUT', path, stark,
        { id: membershipNameOf(WAYNE, TONY), ...B }, CREATE,
    );
    assertStrictEquals(created.status, 201);
    const profile = profileOf(STARK, TONY, B);
    assertEquals(await created.json(), profile);
    assertEquals(await read(db, path, stark), profile);
});

Deno.test('a PUT with If-Match replaces the profile',
async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    const first = await written(db, path, stark);
    const replaced = await send(
        db, 'PUT', path, stark, CONTRACTOR,
        { 'If-Match': first },
    );
    await assertStatus(replaced, 200);
    assertEquals(
        await read(db, path, stark),
        profileOf(STARK, TONY, CONTRACTOR),
    );
});

Deno.test('a PUT with no precondition is 428 and stores'
+ ' nothing', async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    await assertStatus(
        await send(db, 'PUT', path, stark, B), 428,
    );
    await assertStatus(
        await send(db, 'GET', path, stark), 404,
    );
});

Deno.test('a PUT with a stale If-Match is 412', async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    const first = await written(db, path, stark);
    await assertStatus(
        await send(
            db, 'PUT', path, stark, CONTRACTOR,
            { 'If-Match': first },
        ),
        200,
    );
    await assertStatus(
        await send(
            db, 'PUT', path, stark,
            { ...B, title: 'Advisor' },
            { 'If-Match': first },
        ),
        412,
    );
    assertEquals(
        await read(db, path, stark),
        profileOf(STARK, TONY, CONTRACTOR),
    );
});

Deno.test('an If-Match on a profile never written is 412',
async () => {
    const { db, stark } = await world();
    const other = await written(
        db, profilePath(STARK, TONY), stark,
    );
    const path = profilePath(STARK, MEMBER);
    await assertStatus(
        await send(
            db, 'PUT', path, stark, B, { 'If-Match': other },
        ),
        412,
    );
    await assertStatus(
        await send(db, 'GET', path, stark), 404,
    );
});

Deno.test('a second create over a live profile is 412',
async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    await written(db, path, stark);
    await assertStatus(
        await send(
            db, 'PUT', path, stark, CONTRACTOR, CREATE,
        ),
        412,
    );
    assertEquals(
        await read(db, path, stark),
        profileOf(STARK, TONY, B),
    );
});

Deno.test('a PUT missing a key is 400', async () => {
    const { db, stark } = await world();
    await assertError(
        await send(
            db, 'PUT', profilePath(STARK, TONY), stark,
            {
                title: B.title,
                department: B.department,
            },
            CREATE,
        ),
        400,
        'missing required key "strengths" for'
            + ' MembershipProfileEntity',
    );
});

Deno.test('a PUT naming a key the profile does not hold is 400'
+ ' and stores nothing', async () => {
    const { db, stark } = await world();
    await assertError(
        await send(
            db, 'PUT', profilePath(STARK, TONY), stark,
            { ...B, team_dimensions: { drive: 80 } },
            CREATE,
        ),
        400,
        'unexpected key "team_dimensions" for'
            + ' MembershipProfileEntity',
    );
    assertStrictEquals(
        await profilePairCount(
            db, membershipNameOf(STARK, TONY),
        ),
        0,
    );
});

Deno.test('a PUT on an AI seat is 409', async () => {
    const { db, stark } = await world();
    const id = generateIdentifier();
    await assertStatus(
        await send(
            db, 'POST',
            '/organizations/' + STARK + '/memberships/',
            stark,
            {
                id,
                kind: 'ai',
                ai: {
                    name: 'Ops Assistant',
                    description: 'Triage',
                    skill_focus: 'routing',
                    model: firstProviderModel().id,
                },
                membership: { type: 'member', at: AT },
            },
        ),
        201,
    );
    await assertError(
        await send(
            db, 'PUT', profilePath(STARK, id), stark, B,
            CREATE,
        ),
        409,
        SERVICE_SEAT,
    );
    assertStrictEquals(
        await profilePairCount(
            db, membershipNameOf(STARK, id),
        ),
        0,
    );
});

for (
    const state of [
        'pending', 'declined', 'revoked', 'removed',
    ] as const
) {
    Deno.test('a PUT on a ' + state + ' membership is 409',
    async () => {
        const { db, stark } = await world();
        const id = generateIdentifier();
        await seedIdentityDocument(db, id, 'person');
        await landMembership(
            db, STARK, id, state, 'member', AT,
        );
        await assertError(
            await send(
                db, 'PUT', profilePath(STARK, id), stark, B,
                CREATE,
            ),
            409,
            unaccepted(state),
        );
        assertStrictEquals(
            await profilePairCount(
                db, membershipNameOf(STARK, id),
            ),
            0,
        );
    });
}

Deno.test('a PUT on a membership never written is 404',
async () => {
    const { db, stark } = await world();
    const id = generateIdentifier();
    await assertError(
        await send(
            db, 'PUT', profilePath(STARK, id), stark, B,
            CREATE,
        ),
        404,
        'Not found: invitations/'
            + membershipNameOf(STARK, id),
    );
});

Deno.test('a stale If-Match on a pending membership is 409,'
+ ' not 412', async () => {
    const { db, stark } = await world();
    const stale = await written(
        db, profilePath(STARK, TONY), stark,
    );
    const id = generateIdentifier();
    await seedIdentityDocument(db, id, 'person');
    await landMembership(db, STARK, id, 'pending', 'member', AT);
    await assertError(
        await send(
            db, 'PUT', profilePath(STARK, id), stark, B,
            { 'If-Match': stale },
        ),
        409,
        unaccepted('pending'),
    );
});

Deno.test('a stale If-Match on a membership never written is'
+ ' 404, not 412', async () => {
    const { db, stark } = await world();
    const stale = await written(
        db, profilePath(STARK, TONY), stark,
    );
    const id = generateIdentifier();
    await assertError(
        await send(
            db, 'PUT', profilePath(STARK, id), stark, B,
            { 'If-Match': stale },
        ),
        404,
        'Not found: invitations/'
            + membershipNameOf(STARK, id),
    );
});

Deno.test('a member reads a profile as an organization admin'
+ ' does, on its own seat and on another', async () => {
    const { db, stark, member } = await world();
    for (const id of [MEMBER, TONY]) {
        const path = profilePath(STARK, id);
        await written(db, path, stark);
        const served = await send(db, 'GET', path, stark);
        assertStrictEquals(served.status, 200);
        const response = await send(db, 'GET', path, member);
        assertStrictEquals(response.status, 200);
        const body = await response.json();
        assertEquals(body, profileOf(STARK, id, B));
        assertEquals(body, await served.json());
        assertStrictEquals(
            response.headers.get('etag'),
            served.headers.get('etag'),
        );
    }
});

Deno.test('a member\'s PUT and DELETE are 403 and store'
+ ' nothing', async () => {
    const { db, stark, member } = await world();
    for (const id of [MEMBER, TONY]) {
        const path = profilePath(STARK, id);
        await written(db, path, stark);
        for (const verb of ['PUT', 'DELETE'] as const) {
            await assertError(
                await sendVerb(db, verb, path, member),
                403,
                role(verb, path),
            );
        }
        assertEquals(
            await read(db, path, stark),
            profileOf(STARK, id, B),
        );
        assertStrictEquals(
            await profilePairCount(
                db, membershipNameOf(STARK, id),
            ),
            1,
        );
    }
});

Deno.test('a member\'s QUERY is 405, as an organization'
+ ' admin\'s is', async () => {
    const { db, stark, member } = await world();
    const path = profilePath(STARK, MEMBER);
    await written(db, path, stark);
    for (const token of [member, stark]) {
        await assertError(
            await send(db, 'QUERY', path, token, { q: 'Chief' }),
            405,
            'Method QUERY not allowed on ' + path,
        );
    }
});

Deno.test('a member still reads the versions of its own seat',
async () => {
    const { db, member } = await world();
    await assertStatus(
        await send(
            db, 'GET',
            '/organizations/' + STARK + '/invitations/'
                + membershipNameOf(STARK, MEMBER)
                + '/versions/',
            member,
        ),
        200,
    );
});

Deno.test('a foreign organization half is 403 on every verb',
async () => {
    const { db, stark, wayne } = await world();
    const name = membershipNameOf(WAYNE, TONY);
    await written(
        db, profilePath(WAYNE, TONY), wayne, CONTRACTOR,
    );
    const path = '/organizations/' + STARK + '/invitations/'
        + name + '/profile';
    for (const verb of VERBS) {
        await assertError(
            await sendVerb(db, verb, path, stark),
            403,
            half(name),
        );
    }
    assertEquals(
        await read(db, profilePath(WAYNE, TONY), wayne),
        profileOf(WAYNE, TONY, CONTRACTOR),
    );
});

Deno.test('a foreign path organization is 403 on every verb',
async () => {
    const { db, stark, wayne } = await world();
    const path = profilePath(WAYNE, TONY);
    await written(db, path, wayne);
    for (const verb of VERBS) {
        await assertError(
            await sendVerb(db, verb, path, stark),
            403,
            PATH,
        );
    }
    assertEquals(
        await read(db, path, wayne),
        profileOf(WAYNE, TONY, B),
    );
});

Deno.test('a member\'s foreign organization half meets the'
+ ' name gate', async () => {
    const { db, wayne, member } = await world();
    const name = membershipNameOf(WAYNE, TONY);
    await written(
        db, profilePath(WAYNE, TONY), wayne, CONTRACTOR,
    );
    const path = '/organizations/' + STARK + '/invitations/'
        + name + '/profile';
    for (const verb of ['GET', 'QUERY'] as const) {
        await assertError(
            await sendVerb(db, verb, path, member),
            403,
            half(name),
        );
    }
    for (const verb of ['PUT', 'DELETE'] as const) {
        await assertError(
            await sendVerb(db, verb, path, member),
            403,
            role(verb, path),
        );
    }
    for (const verb of VERBS) {
        await assertError(
            await sendVerb(
                db, verb, profilePath(WAYNE, TONY), member,
            ),
            403,
            PATH,
        );
    }
    assertEquals(
        await read(db, profilePath(WAYNE, TONY), wayne),
        profileOf(WAYNE, TONY, CONTRACTOR),
    );
});

Deno.test('a member reads a former member\'s profile until it'
+ ' is removed', async () => {
    const { db, stark, member } = await world();
    const former = generateIdentifier();
    await seedSeat(db, STARK, former, 'member');
    const name = membershipNameOf(STARK, former);
    const path = profilePath(STARK, former);
    await written(db, path, stark);
    await assertStatus(
        await handleRequest(db, await invitationLatched(
            db,
            apiRequest({
                method: 'PUT',
                path: '/organizations/' + STARK
                    + '/invitations/' + name,
                token: stark,
                body: { state: 'removed', at: AT },
            }),
        )),
        200,
    );
    assertEquals(
        await read(db, path, member),
        profileOf(STARK, former, B),
    );
    await assertStatus(
        await send(db, 'DELETE', path, stark), 204,
    );
    await assertError(
        await send(db, 'GET', path, member),
        410,
        'Gone: membership_profile/' + name,
    );
    await assertError(
        await send(db, 'GET', profilePath(STARK, TONY), member),
        404,
        'Not found: membership_profile/'
            + membershipNameOf(STARK, TONY),
    );
});

Deno.test('a GET of a profile never written is 404',
async () => {
    const { db, stark } = await world();
    await assertError(
        await send(
            db, 'GET', profilePath(STARK, MEMBER), stark,
        ),
        404,
        'Not found: membership_profile/'
            + membershipNameOf(STARK, MEMBER),
    );
});

Deno.test('a DELETE removes the profile and its GET is 410',
async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    await written(db, path, stark);
    await assertStatus(
        await send(db, 'DELETE', path, stark), 204,
    );
    await assertError(
        await send(db, 'GET', path, stark),
        410,
        'Gone: membership_profile/'
            + membershipNameOf(STARK, TONY),
    );
});

Deno.test('a DELETE with a stale If-Match is 412',
async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    const first = await written(db, path, stark);
    await assertStatus(
        await send(
            db, 'PUT', path, stark, CONTRACTOR,
            { 'If-Match': first },
        ),
        200,
    );
    await assertStatus(
        await send(
            db, 'DELETE', path, stark, undefined,
            { 'If-Match': first },
        ),
        412,
    );
    assertEquals(
        await read(db, path, stark),
        profileOf(STARK, TONY, CONTRACTOR),
    );
});

Deno.test('a DELETE of a removed profile is 204 and stores'
+ ' nothing', async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    const name = membershipNameOf(STARK, TONY);
    await written(db, path, stark);
    await assertStatus(
        await send(db, 'DELETE', path, stark), 204,
    );
    const before = await profilePairCount(db, name);
    assertStrictEquals(before, 2);
    await assertStatus(
        await send(db, 'DELETE', path, stark), 204,
    );
    assertStrictEquals(
        await profilePairCount(db, name), before,
    );
});

Deno.test('a DELETE of a profile never written is 404 and'
+ ' stores nothing', async () => {
    const { db, stark } = await world();
    const name = membershipNameOf(STARK, MEMBER);
    const path = profilePath(STARK, MEMBER);
    await assertError(
        await send(db, 'GET', path, stark),
        404,
        'Not found: membership_profile/' + name,
    );
    await assertError(
        await send(db, 'DELETE', path, stark),
        404,
        'Not found: ' + path,
    );
    assertStrictEquals(await profilePairCount(db, name), 0);
});

Deno.test('a removed profile is written again with'
+ ' If-None-Match: *', async () => {
    const { db, stark } = await world();
    const path = profilePath(STARK, TONY);
    await written(db, path, stark);
    await assertStatus(
        await send(db, 'DELETE', path, stark), 204,
    );
    await written(db, path, stark, CONTRACTOR);
    assertEquals(
        await read(db, path, stark),
        profileOf(STARK, TONY, CONTRACTOR),
    );
});

Deno.test('one identity reads a different profile at each'
+ ' organization', async () => {
    const { db, stark, wayne } = await world();
    const first = await written(
        db, profilePath(STARK, TONY), stark,
    );
    await written(
        db, profilePath(WAYNE, TONY), wayne, CONTRACTOR,
    );
    const promoted = { ...B, title: 'Chairman' };
    await assertStatus(
        await send(
            db, 'PUT', profilePath(STARK, TONY), stark,
            promoted, { 'If-Match': first },
        ),
        200,
    );
    assertEquals(
        await read(db, profilePath(WAYNE, TONY), wayne),
        profileOf(WAYNE, TONY, CONTRACTOR),
    );
    assertEquals(
        await read(db, profilePath(STARK, TONY), stark),
        profileOf(STARK, TONY, promoted),
    );
});

Deno.test('the profile outlives the removal of its seat',
async () => {
    const { db, stark } = await world();
    const name = membershipNameOf(STARK, MEMBER);
    const path = profilePath(STARK, MEMBER);
    await written(db, path, stark);
    await assertStatus(
        await handleRequest(db, await invitationLatched(
            db,
            apiRequest({
                method: 'PUT',
                path: '/organizations/' + STARK
                    + '/invitations/' + name,
                token: stark,
                body: { state: 'removed', at: AT },
            }),
        )),
        200,
    );
    assertEquals(
        await read(db, path, stark),
        profileOf(STARK, MEMBER, B),
    );
    await assertStatus(
        await send(db, 'DELETE', path, stark), 204,
    );
    await assertStatus(
        await send(db, 'GET', path, stark), 410,
    );
});

Deno.test('the profile outlives the removal of the PII',
async () => {
    const { db, stark, member } = await world();
    const path = profilePath(STARK, MEMBER);
    await seedIdentityPii(db, MEMBER, {
        name: 'Sarah Chen',
        email: 'sarah.chen@example.com',
        phone: '',
        bio: '',
    });
    await written(db, path, stark);
    await assertStatus(
        await send(
            db, 'DELETE', '/identities/' + MEMBER + '/pii',
            member,
        ),
        204,
    );
    assertEquals(
        await read(db, path, stark),
        profileOf(STARK, MEMBER, B),
    );
});

Deno.test('the profile is stored beside its membership',
async () => {
    const { db, stark } = await world();
    await written(db, profilePath(STARK, TONY), stark);
    const profiles = (await ownerPairsOf(db)).filter(
        (pair) => pair.name === 'profile',
    );
    assertEquals(
        profiles.map((pair) => [pair.method, pair.path]),
        [[
            'PUT',
            '/invitations/AjdvjuECVZEgZoFajaIEkg'
                + ':XXZruirZyAOoRpNxaDnpSA/',
        ]],
    );
});
