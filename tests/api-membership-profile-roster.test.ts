import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { membershipProfilePathOf } from '../api/message-pair.ts';
import { organizationToken } from './token-fixtures.ts';
import {
    apiRequest,
    invitationLatched,
    partsOf,
} from './http-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import type { MembershipProfileEntity } from '../shared/types.ts';

// The roster joins each human seat's profile for an
// organization admin, and for no other caller: the
// memberships and invitations views, the single-seat read,
// and the organization QUERY's people parts. A seat with
// no profile carries no key.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const MEMBER = 'MQFcPtrZPIGjMCRAXtZUnA';
const AT = '2026-04-01T00:00:00.000000Z';

const ROOT = '/organizations/' + STARK;
const MEMBERSHIPS = ROOT + '/memberships/';
const TONY_SEAT = membershipNameOf(STARK, TONY);
const MEMBER_SEAT = membershipNameOf(STARK, MEMBER);

const B = {
    title: 'Chief Executive Officer',
    department: 'Product',
    strengths: ['Strategic Planning'],
    team_dimensions: { drive: 80 },
};
const ANALYST = {
    title: 'Analyst',
    department: 'Finance',
    strengths: ['Modeling'],
    team_dimensions: { focus: 70 },
};
const CREATE = { 'If-None-Match': '*' };

type Part = HttpMessage<Record<string, unknown>>;

// Stark and Wayne; Tony an organization admin at both; a
// plain member at Stark.
async function world(): Promise<{
    db: MemoryDbAdapter;
    stark: string;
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

function profileUrl(seat: string): string {
    return ROOT + '/invitations/' + seat + '/profile';
}

function seatUrl(seat: string): string {
    return ROOT + '/invitations/' + seat;
}

// A profile written through its route: the entity tag its
// answer names.
async function written(
    db: MemoryDbAdapter,
    token: string,
    seat: string,
    body: Omit<MembershipProfileEntity, 'id'>,
    headers: Readonly<Record<string, string>> = CREATE,
): Promise<string> {
    const response = await send(
        db, 'PUT', profileUrl(seat), token, body, headers,
    );
    assert(
        response.status === 201 || response.status === 200,
        'a profile write answered ' + response.status,
    );
    await response.body?.cancel();
    const tag = response.headers.get('etag');
    if (tag === null) {
        throw new Error('a profile write named no entity tag');
    }
    return tag;
}

async function moved(
    db: MemoryDbAdapter,
    token: string,
    seat: string,
    body: Record<string, unknown>,
): Promise<void> {
    const response = await handleRequest(db, await invitationLatched(
        db, apiRequest({
            method: 'PUT', path: seatUrl(seat), token, body,
        }),
    ));
    assertStrictEquals(response.status, 200);
    await response.body?.cancel();
}

async function rosterOf(
    db: MemoryDbAdapter,
    token: string,
    path: string = MEMBERSHIPS,
): Promise<Part[]> {
    const response = await send(db, 'GET', path, token);
    assertStrictEquals(response.status, 200);
    return await partsOf<Record<string, unknown>>(response);
}

function bodyAt(
    parts: readonly Part[],
    seat: string,
): Record<string, unknown> {
    const body = parts
        .map((part) => part.body().toValue())
        .find((candidate) => candidate['id'] === seat);
    if (body === undefined) {
        throw new Error('no part for ' + seat);
    }
    return body;
}

function assertNoProfile(body: Record<string, unknown>): void {
    assert(
        !('profile' in body),
        'a part carries a profile: ' + String(body['id']),
    );
}

Deno.test('an organization admin\'s roster joins each seat\'s'
+ ' profile', async () => {
    const { db, stark } = await world();
    await written(db, stark, TONY_SEAT, B);
    const parts = await rosterOf(db, stark);
    assertEquals(bodyAt(parts, TONY_SEAT)['profile'], B);
    assertNoProfile(bodyAt(parts, MEMBER_SEAT));
});

Deno.test('a member reads no profile from any read', async () => {
    const { db, stark, member } = await world();
    await written(db, stark, TONY_SEAT, B);
    for (const part of await rosterOf(db, member)) {
        assertNoProfile(part.body().toValue());
    }
    const one = await send(db, 'GET', seatUrl(TONY_SEAT), member);
    assertStrictEquals(one.status, 200);
    assertNoProfile(await one.json());
    // A match would be an oracle even with no key served.
    const searched = await send(
        db, 'QUERY', ROOT, member, { q: 'Chief' },
    );
    assertStrictEquals(searched.status, 204);
    await searched.body?.cancel();
});

Deno.test('an organization admin\'s single-seat read joins its'
+ ' profile', async () => {
    const { db, stark } = await world();
    await written(db, stark, TONY_SEAT, B);
    const one = await send(db, 'GET', seatUrl(TONY_SEAT), stark);
    assertStrictEquals(one.status, 200);
    assertEquals(
        (await one.json() as Record<string, unknown>)['profile'],
        B,
    );
});

Deno.test('an organization admin\'s QUERY joins a person\'s'
+ ' profile', async () => {
    const { db, stark } = await world();
    await written(db, stark, TONY_SEAT, B);
    const response = await send(
        db, 'QUERY', ROOT, stark, { q: TONY_SEAT },
    );
    assertStrictEquals(response.status, 200);
    const tony = (await partsOf<Record<string, unknown>>(response))
        .find((part) =>
            part.query('header.content-location').toText()
                === seatUrl(TONY_SEAT));
    assert(tony !== undefined, 'the QUERY served no part for Tony');
    assertEquals(tony.body().toValue()['profile'], B);
});

Deno.test('a removed seat\'s profile is joined', async () => {
    const { db, stark } = await world();
    await written(db, stark, MEMBER_SEAT, ANALYST);
    await moved(db, stark, MEMBER_SEAT, {
        state: 'removed', at: '2026-04-01T00:00:09.000000Z',
    });
    const parts = await rosterOf(
        db, stark, MEMBERSHIPS + '?state=removed',
    );
    assertEquals(bodyAt(parts, MEMBER_SEAT)['profile'], ANALYST);
});

Deno.test('a reinstated seat has its profile again', async () => {
    const { db, stark } = await world();
    await written(db, stark, MEMBER_SEAT, ANALYST);
    await moved(db, stark, MEMBER_SEAT, {
        state: 'removed', at: '2026-04-01T00:00:09.000000Z',
    });
    await moved(db, stark, MEMBER_SEAT, {
        state: 'accepted',
        type: 'member',
        at: '2026-04-01T00:00:10.000000Z',
    });
    const parts = await rosterOf(db, stark);
    assertEquals(bodyAt(parts, MEMBER_SEAT)['profile'], ANALYST);
});

Deno.test('a deleted profile is no profile', async () => {
    const { db, stark } = await world();
    await written(db, stark, TONY_SEAT, B);
    const removed = await send(
        db, 'DELETE', profileUrl(TONY_SEAT), stark,
    );
    assertStrictEquals(removed.status, 204);
    await removed.body?.cancel();
    assertNoProfile(bodyAt(await rosterOf(db, stark), TONY_SEAT));
});

// The profile's path also holds the seat's transition
// pairs, each named by its state; none of them is a
// profile.
Deno.test('a seat with transitions and no profile has none',
async () => {
    const { db, stark } = await world();
    await moved(db, stark, MEMBER_SEAT, {
        state: 'removed', at: '2026-04-01T00:00:09.000000Z',
    });
    await moved(db, stark, MEMBER_SEAT, {
        state: 'accepted',
        type: 'member',
        at: '2026-04-01T00:00:10.000000Z',
    });
    const names = (await db.messagePairs.getCollectionPairs(
        membershipProfilePathOf(MEMBER_SEAT),
    )).map((pair) => pair.name);
    assert(names.includes('accepted'), 'no accepted transition');
    assert(names.includes('removed'), 'no removed transition');
    assertNoProfile(bodyAt(await rosterOf(db, stark), MEMBER_SEAT));
});

Deno.test('profiles add no part to the roster', async () => {
    const { db, stark } = await world();
    const before = (await rosterOf(db, stark)).length;
    const tag = await written(db, stark, TONY_SEAT, B);
    await written(db, stark, MEMBER_SEAT, ANALYST);
    await written(
        db, stark, TONY_SEAT, ANALYST, { 'If-Match': tag },
    );
    assertStrictEquals((await rosterOf(db, stark)).length, before);
});

// The identity still carries the statement's title until
// its four keys go; the search reads the profile alone.
Deno.test('the search matches the profile, not the identity',
async () => {
    const { db, stark } = await world();
    const id = 'SearchSeatXxxxxxxxxxxA';
    const seat = membershipNameOf(STARK, id);
    const created = await send(db, 'POST', MEMBERSHIPS, stark, {
        id,
        kind: 'human',
        membership: { type: 'member', at: AT },
        profile: { ...ANALYST, title: 'Old Title' },
        pii: {
            name: 'Search Seat',
            email: 'search@example.com',
            phone: '',
            bio: '',
        },
    });
    assertStrictEquals(created.status, 201);
    await created.body?.cancel();
    const read = await send(db, 'GET', profileUrl(seat), stark);
    assertStrictEquals(read.status, 200);
    await read.body?.cancel();
    const tag = read.headers.get('etag');
    assert(tag !== null, 'the profile read named no entity tag');
    await written(
        db, stark, seat, { ...ANALYST, title: 'New Title' },
        { 'If-Match': tag },
    );
    const matched = async (text: string): Promise<unknown[]> =>
        (await partsOf<Record<string, unknown>>(
            await send(db, 'QUERY', MEMBERSHIPS, stark, { q: text }),
        )).map((part) => part.body().toValue()['id']);
    assertEquals(await matched('New Title'), [seat]);
    assertEquals(await matched('Old Title'), []);
});
