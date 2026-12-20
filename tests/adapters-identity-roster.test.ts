import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { inPageContext, recordedContext } from './in-page-facade.ts';
import { devToken, organizationToken } from './token-fixtures.ts';
import { sharedMockDb } from './mock-seed.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import {
    seedBarePerson,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import {
    getIdentityRoster,
} from '../client/identities.ts';
import {
    getProviderEvents,
} from '../client/identity-providers.ts';
import {
    getTokenChainsFor,
} from '../client/identity-tokens.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { RequestError } from '../shared/http-errors.ts';
import { getOrganizationSeats } from '../client/admin.ts';
import { STARK_ORGANIZATION } from
    '../api/mock-data/seed-constants.ts';

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

function refusal(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' answers its own identity alone';
}

async function setup() {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return {
        db,
        ctx: inPageContext(db, await devToken()),
    };
}

const PERSON = 'pnXmXrxOWayANgDLdCjuBw';
const SERVICE = 'syWUUcdBSbBgMwBiCrgbDw';
const ROSTER = 'organizations/' + STARK_ORGANIZATION
    + '/memberships/';

Deno.test('the roster names each person by their seat\'s member'
    + ' PII and sends no identity PII request',
async () => {
    const db = await sharedMockDb();
    const token = await organizationToken();
    const seats = (await getOrganizationSeats(
        inPageContext(db, token),
    ))
        .map((seat) => seat.body().toValue())
        .filter((seat) => seat.identity_kind === 'person');
    const { ctx, sent } = recordedContext(db, token);
    const people = (await getIdentityRoster(ctx)).flatMap((row) =>
        row.kind === 'person' ? [{ id: row.id, pii: row.pii }] : []);
    assert(seats.some((seat) => seat.pii !== undefined));
    assertEquals(
        people,
        seats.map((seat) => ({
            id: seat.identity_id,
            pii: seat.pii === undefined
                ? { present: false }
                : { present: true, ...seat.pii },
        })),
    );
    assertEquals(
        sent.map((request) => [request.method, request.path]),
        [['GET', '/api/' + ROSTER]],
    );
});

Deno.test('getIdentityRoster omits a membership-less person',
async () => {
    const { db, ctx } = await setup();
    await seedBarePerson(db, PERSON);
    const err = await assertRejects(
        () => ctx.PUT('identities/' + PERSON + '/pii', {
            name: 'Ada', email: 'ada@x.io',
            phone: '555', bio: 'builds',
        }),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message,
        refusal('PUT', '/identities/' + PERSON + '/pii')
            + ' ()',
    );
    const roster = await getIdentityRoster(ctx);
    assertEquals(
        roster.find((row) => row.id === PERSON),
        undefined,
    );
});

Deno.test('getIdentityRoster omits a membership-less service',
async () => {
    const { db, ctx } = await setup();
    await seedServiceIdentity(db, SERVICE);
    const roster = await getIdentityRoster(ctx);
    assertEquals(
        roster.find((row) => row.id === SERVICE),
        undefined,
    );
    const err = await assertRejects(
        () => ctx.GET('identities/' + SERVICE),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message,
        outside('GET', '/identities/' + SERVICE) + ' ()',
    );
});

Deno.test('getIdentityRoster omits a fresh membership-less'
    + ' service',
async () => {
    const { db, ctx } = await setup();
    const serviceId = generateIdentifier();
    await seedServiceIdentity(db, serviceId);
    const roster = await getIdentityRoster(ctx);
    assertEquals(
        roster.find((row) => row.id === serviceId),
        undefined,
    );
    const err = await assertRejects(
        () => ctx.GET('identities/' + serviceId),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message,
        outside('GET', '/identities/' + serviceId) + ' ()',
    );
});

Deno.test('an organization admin cannot erase another person\'s'
    + ' identity PII',
async () => {
    const { db, ctx } = await setup();
    await seedBarePerson(db, PERSON);
    await assertRejects(
        () => ctx.PUT('identities/' + PERSON + '/pii', {
            name: 'Ada', email: 'ada@x.io',
            phone: '555', bio: 'builds',
        }),
        RequestError,
    );
    const err = await assertRejects(
        () => ctx.DELETE('identities/' + PERSON + '/pii'),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message,
        refusal(
            'DELETE', '/identities/' + PERSON + '/pii',
        ) + ' ()',
    );
    const roster = await getIdentityRoster(ctx);
    assertEquals(
        roster.find((row) => row.id === PERSON),
        undefined,
    );
});

Deno.test('an admin cannot read a membership-less'
    + ' provider log',
async () => {
    const { ctx } = await setup();
    const cid = 'YiJPbufDpkyrZcZCYbUJpg';
    const item = '/identities/' + PERSON
        + '/providers/' + cid;
    const err = await assertRejects(
        () => ctx.PUT(
            'identities/' + PERSON + '/providers/' + cid,
            {
                identity_id: PERSON, provider: 'google',
                provider_subject: 'g-1', action: 'linked',
                at: '2026-01-01T00:00:00.000000Z',
            },
        ),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message, outside('PUT', item) + ' ()',
    );
    const read = await assertRejects(
        () => getProviderEvents(ctx, PERSON),
        RequestError,
    );
    assertStrictEquals(read.status, 403);
    assertStrictEquals(
        read.message,
        outside(
            'GET',
            '/identities/' + PERSON + '/providers/',
        ) + ' ()',
    );
});

Deno.test('an admin cannot read a membership-less'
    + ' token chain',
async () => {
    const { ctx } = await setup();
    const jti = 'jmvogLnzTmiQlAkVvDHrvQ';
    const item = '/identities/' + PERSON + '/tokens/' + jti;
    const err = await assertRejects(
        () => ctx.PUT(
            'identities/' + PERSON + '/tokens/' + jti,
            {
                jti, identity_id: PERSON, action: 'issued',
                chain_id: 'WeXjAaAxGSpLpamfEuvcww',
                at: '2026-01-01T00:00:00.000000Z',
            },
        ),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message, outside('PUT', item) + ' ()',
    );
    const read = await assertRejects(
        () => getTokenChainsFor(ctx, PERSON),
        RequestError,
    );
    assertStrictEquals(read.status, 403);
    assertStrictEquals(
        read.message,
        outside(
            'GET', '/identities/' + PERSON + '/tokens/',
        ) + ' ()',
    );
});

Deno.test('an admin cannot rotate a membership-less'
    + ' token chain',
async () => {
    const { ctx } = await setup();
    const root = generateIdentifier();
    const item = '/identities/' + PERSON + '/tokens/' + root;
    const err = await assertRejects(
        () => ctx.PUT(
            'identities/' + PERSON + '/tokens/' + root,
            {
                jti: root, identity_id: PERSON,
                action: 'issued',
                chain_id: generateIdentifier(),
                at: '2026-01-01T00:00:00.000000Z',
            },
        ),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message, outside('PUT', item) + ' ()',
    );
});

Deno.test('an admin cannot order a membership-less'
    + ' token chain',
async () => {
    const { ctx } = await setup();
    const identity = generateIdentifier();
    const jti = generateIdentifier();
    const item = '/identities/' + identity
        + '/tokens/' + jti;
    const err = await assertRejects(
        () => ctx.PUT(
            'identities/' + identity + '/tokens/' + jti,
            {
                jti, identity_id: identity, action: 'issued',
                chain_id: generateIdentifier(),
                at: '2026-01-02T00:00:00.000000Z',
            },
        ),
        RequestError,
    );
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message, outside('PUT', item) + ' ()',
    );
    const read = await assertRejects(
        () => getTokenChainsFor(ctx, identity),
        RequestError,
    );
    assertStrictEquals(read.status, 403);
    assertStrictEquals(
        read.message,
        outside(
            'GET', '/identities/' + identity + '/tokens/',
        ) + ' ()',
    );
});
