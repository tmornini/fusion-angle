import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { addressHolderOf } from '../api/address-holder.ts';
import { deriveIdentityPiiRows } from
    '../api/derive-identity-spine.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { memberNamesOf } from '../api/member-names.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import type {
    Id,
    InvitationState,
    MemberPiiBody,
    MembershipReadEntity,
} from '../shared/types.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { apiRequest, partBodiesOf } from './http-fixtures.ts';
import { seedIdentityDocument } from './identity-fixtures.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
} from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// The roster joins each seat's member PII whole where its
// head is a live PUT the reader may be served (H1), and
// nothing of it otherwise: a plain member reads no
// pending-era document there, and an organization admin
// reads every live one.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
// fixtureRoles makes this id the organization admin.
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH = 'MQFcPtrZPIGjMCRAXtZUnA';
const PERSON = generateIdentifier();
const AT = '2026-04-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
const TYPED = 'typed@example.com';

const PENDING_ERA: MemberPiiBody = {
    name: '', email: TYPED, phone: '', bio: '',
};
const MEMBER_BODY: MemberPiiBody = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+44 20 7946 0000',
    bio: 'Counts.',
};

const MEMBERSHIPS = '/organizations/' + STARK + '/memberships/';
const REMOVED = MEMBERSHIPS + '?state=removed';
const INVITATIONS = '/organizations/' + STARK + '/invitations/';

type World = {
    readonly db: MemoryDbAdapter;
    readonly stark: string;
    readonly wayne: string;
    readonly sarah: string;
};

// Stark and Wayne; Tony an organization admin at both;
// Sarah a plain member at Stark.
async function world(): Promise<World> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedSeat(db, STARK, TONY, 'admin');
    await seedSeat(db, WAYNE, TONY, 'admin');
    await seedSeat(db, STARK, SARAH, 'member');
    return {
        db,
        stark: await organizationToken(TONY, STARK),
        wayne: await organizationToken(TONY, WAYNE),
        sarah: await organizationToken(SARAH, STARK),
    };
}

// `id` seated in `state` at `organization`, a person.
async function seated(
    db: MemoryDbAdapter,
    organization: Id,
    id: Id,
    state: InvitationState,
): Promise<void> {
    await seedIdentityDocument(db, id, 'person');
    await landMembership(db, organization, id, state, 'member', AT);
}

function get(
    db: MemoryDbAdapter,
    path: string,
    token: string,
): Promise<Response> {
    return handleRequest(db, apiRequest({ method: 'GET', path, token }));
}

// The part the collection at `path` serves of `id`'s seat.
async function partOf(
    db: MemoryDbAdapter,
    path: string,
    token: string,
    id: Id,
): Promise<MembershipReadEntity> {
    const response = await get(db, path, token);
    assertStrictEquals(response.status, 200);
    const parts = (await partBodiesOf<MembershipReadEntity>(response))
        .filter((part) => part.identity_id === id);
    assertStrictEquals(parts.length, 1, 'one part of ' + id);
    return parts[0]!;
}

// The item GET of `id`'s seat on the organization nest.
async function itemOf(
    db: MemoryDbAdapter,
    token: string,
    id: Id,
): Promise<MembershipReadEntity> {
    const response = await get(
        db, INVITATIONS + membershipNameOf(STARK, id), token,
    );
    assertStrictEquals(response.status, 200);
    return await response.json();
}

// PERSON removed at Stark, then an invitation's pending-era
// document landed on the seat.
async function removedUnderPendingEra(w: World): Promise<void> {
    await seated(w.db, STARK, PERSON, 'removed');
    await landMemberPii(w.db, STARK, PERSON, PENDING_ERA);
}

Deno.test('a plain member reads no pending-era document on the'
+ ' roster', async () => {
    const w = await world();
    await removedUnderPendingEra(w);
    const part = await partOf(w.db, REMOVED, w.sarah, PERSON);
    assertStrictEquals('pii' in part, false);
    const item = await itemOf(w.db, w.sarah, PERSON);
    assertStrictEquals('pii' in item, false);
    assertStrictEquals(
        (await memberNamesOf(w.db, STARK)).has(PERSON), false,
    );
});

Deno.test('an organization admin reads the pending-era document'
+ ' whole on the roster', async () => {
    const w = await world();
    await removedUnderPendingEra(w);
    const part = await partOf(w.db, REMOVED, w.stark, PERSON);
    assertEquals(part.pii, PENDING_ERA);
    const item = await itemOf(w.db, w.stark, PERSON);
    assertEquals(item.pii, PENDING_ERA);
});

Deno.test('a seat\'s member PII joins whole where its head is a'
+ ' live PUT', async () => {
    const w = await world();
    const written = generateIdentifier();
    const removed = generateIdentifier();
    const never = generateIdentifier();
    for (const id of [written, removed, never]) {
        await seated(w.db, STARK, id, 'accepted');
    }
    await landMemberPii(w.db, STARK, written, MEMBER_BODY);
    await landMemberPii(w.db, STARK, removed, MEMBER_BODY);
    await landMemberPiiRemoval(w.db, STARK, removed);
    for (const token of [w.sarah, w.stark]) {
        assertEquals(
            (await partOf(w.db, MEMBERSHIPS, token, written)).pii,
            MEMBER_BODY,
        );
        for (const id of [removed, never]) {
            const part = await partOf(w.db, MEMBERSHIPS, token, id);
            assertStrictEquals('pii' in part, false, id);
        }
    }
    const names = await memberNamesOf(w.db, STARK);
    assertStrictEquals(names.get(written), 'Ada Lovelace');
    assertStrictEquals(names.has(removed), false);
    assertStrictEquals(names.has(never), false);
});

Deno.test('the invitations view joins a pending seat\'s document'
+ ' for an organization admin', async () => {
    const w = await world();
    const door = mailHandler(alwaysSent);
    const invited = await door.handle(w.db, apiRequest({
        method: 'POST',
        path: INVITATIONS,
        token: w.stark,
        body: { email: TYPED, at: AT, expiresAt: EXPIRES_AT },
    }));
    assertStrictEquals(invited.status, 201);
    await invited.body?.cancel();
    await door.mail.supervisor.settled();
    const holders = (await deriveIdentityPiiRows(w.db)).filter(
        (row) => row.email === TYPED,
    );
    assertStrictEquals(holders.length, 0);
    const holder = await addressHolderOf(w.db, TYPED);
    assert(holder !== undefined, 'the invitation made a holder');
    assertStrictEquals(holder.source, 'member-pii');
    const part = await partOf(w.db, INVITATIONS, w.stark, holder.id);
    assertStrictEquals(part.state, 'pending');
    assertEquals(part.pii, PENDING_ERA);
});
