import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { DbAdapter, VisiblePair } from '../api/db.ts';
import { bodyOf } from '../api/derive-documents.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import {
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
} from '../api/message-pair.ts';
import {
    ACCEPT_WITHOUT_PII,
    PII_BESIDE_ANOTHER_REQUEST,
    PII_NOT_AN_OBJECT,
} from '../api/validators.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { ADDRESS_MALFORMED } from '../shared/mailbox.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import {
    BIO_MAX_LENGTH,
    BIO_REFUSED,
    PERSON_NAME_REFUSED,
    PHONE_MAX_LENGTH,
    PHONE_REFUSED,
} from '../shared/text-rules.ts';
import type {
    MemberPiiBody,
    MessagePairEntity,
} from '../shared/types.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { apiRequest } from './http-fixtures.ts';
import {
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import {
    ACCEPT_PII,
    acceptBodyOf,
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
} from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken, reachableToken } from './token-fixtures.ts';

// An invitee's accept lands the seat and the seat's member
// PII in one statement: the received pair, the membership in
// order on the head the If-Match names, and the member's
// document in order on the pending-era head. `pii` rides that
// accept and nothing else, and is judged before any read.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
// fixtureRoles makes this id the organization admin.
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const PERSON = generateIdentifier();
const PERSON_EMAIL = 'person@example.com';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';
const AT = '2026-02-01T00:00:00.000000Z';
const ACCEPTED_AT = '2026-02-02T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
const NAME = membershipNameOf(STARK, PERSON);
const SLOT = membershipProfilePathOf(NAME);
const SEAT_PATH = '/organizations/' + STARK + '/invitations/' + NAME;
const OWN_SEAT_PATH = '/identities/' + PERSON + '/invitations/' + NAME;
const NO_LIVE_MEMBER_PII =
    'a pending seat holds no live member PII: ' + NAME;

type World = {
    readonly db: BackedDbAdapter;
    readonly token: string;
    readonly personToken: string;
};

async function world(personName: string): Promise<World> {
    const db = new BackedDbAdapter(
        new MemoryStorageBackend(), async () => {},
    );
    await db.postSchemaCreation();
    await seedPersonIdentity(db, TONY, {
        name: 'Tony Stark', email: 'tony@example.com',
        phone: '', bio: '',
    });
    await seedSeat(db, STARK, TONY, 'admin', SEATED_AT);
    await seedPersonIdentity(db, PERSON, {
        name: personName, email: PERSON_EMAIL, phone: '', bio: '',
    });
    return {
        db,
        token: await organizationToken(TONY, STARK),
        personToken: await organizationToken(PERSON, STARK),
    };
}

// The organization admin invites PERSON_EMAIL, so the seat is
// pending and its slot holds the pending-era document.
async function invited(fx: World): Promise<void> {
    const door = mailHandler(alwaysSent);
    const answer = await door.handle(fx.db, apiRequest({
        method: 'POST',
        path: '/organizations/' + STARK + '/invitations/',
        token: fx.token,
        body: { email: PERSON_EMAIL, at: AT, expiresAt: EXPIRES_AT },
    }));
    assertStrictEquals(answer.status, 201);
    await answer.body?.cancel();
    await door.mail.supervisor.settled();
}

async function seatHead(db: DbAdapter): Promise<VisiblePair> {
    const head = await db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, NAME,
    );
    if (head === null) throw new Error('no seat');
    return head;
}

async function slotHead(db: DbAdapter): Promise<VisiblePair> {
    const head = await db.messagePairs.getHeadPair(
        SLOT, PII_DOCUMENT_NAME,
    );
    if (head === null) throw new Error('the slot holds no pair');
    return head;
}

function tagOf(pair: { readonly id: string }): string {
    return '"' + pair.id + '"';
}

// A membership PUT on `path` by `token`, under `tag`.
function seatPut(
    fx: World,
    path: string,
    token: string,
    tag: string,
    body: Record<string, unknown>,
): Promise<Response> {
    return handleRequest(fx.db, apiRequest({
        method: 'PUT',
        path,
        token,
        headers: { 'if-match': tag },
        body,
    }));
}

// The invitee's PUT on their own door, under the seat's head.
async function accepted(
    fx: World,
    body: Record<string, unknown>,
): Promise<Response> {
    return seatPut(
        fx, OWN_SEAT_PATH, fx.personToken,
        tagOf(await seatHead(fx.db)), body,
    );
}

async function assertRefused(
    answer: Response,
    status: number,
    error: string,
): Promise<void> {
    assertStrictEquals(answer.status, status, error);
    assertEquals(await answer.json(), { error }, error);
}

function requestIdOf(response: Response): string {
    const requestId = response.headers.get('request-id');
    if (requestId === null) throw new Error('no request id');
    return requestId;
}

// The ledger rows a request landed, by the id the server
// minted for it, which every row it forms carries.
async function landedBy(
    db: BackedDbAdapter,
    response: Response,
): Promise<MessagePairEntity[]> {
    const requestId = requestIdOf(response);
    return (await ownerPairsOf(db)).filter(
        (row) => row.response.includes(requestId),
    );
}

async function pairCount(db: BackedDbAdapter): Promise<number> {
    return (await ownerPairsOf(db)).length;
}

function rowAt(
    rows: readonly MessagePairEntity[],
    path: string,
    name: string,
): MessagePairEntity {
    const found = rows.filter(
        (row) => row.path === path && row.name === name,
    );
    assertStrictEquals(found.length, 1, path + ' ' + name);
    return found[0]!;
}

Deno.test('an accept lands the seat and the member PII in one'
    + ' statement', async () => {
    const fx = await world('Person');
    await invited(fx);
    const pendingEra = await slotHead(fx.db);
    const answer = await accepted(fx, acceptBodyOf(ACCEPTED_AT));
    assertStrictEquals(answer.status, 200);
    await answer.body?.cancel();
    const rows = await landedBy(fx.db, answer);
    assertStrictEquals(rows.length, 3);
    const receivedRow = rowAt(
        rows, MEMBERSHIPS_PATH + NAME + '/', 'accepted',
    );
    const seat = rowAt(rows, MEMBERSHIPS_PATH, NAME);
    assertStrictEquals(bodyOf(seat.response)['state'], 'accepted');
    const memberPii = rowAt(rows, SLOT, PII_DOCUMENT_NAME);
    assertStrictEquals(memberPii.method, 'PUT');
    assertEquals(bodyOf(memberPii.response), { ...ACCEPT_PII });
    assertStrictEquals(memberPii.supersedes, pendingEra.id);
    assertEquals(
        new Set(rows.map((row) => row.operation_id)),
        new Set([receivedRow.operation_id]),
    );
});

// Only the slot's own response may hold the accepted text: a
// removal hides that slot alone. The request column is the
// owner's, so the accept's body is there. The address
// accepted differs from the one invited, PERSON_EMAIL, so
// the invitation's rows cannot hold it by another route.
Deno.test('the accepted details are stored in the seat\'s member PII'
    + ' and in no other response', async () => {
    const fx = await world('Person');
    await invited(fx);
    const details: MemberPiiBody = {
        name: 'Riley O.', email: 'riley@example.com',
        phone: '+1 555 0100', bio: 'Leads ops',
    };
    const values = Object.values(details);
    const answer = await accepted(fx, {
        state: 'accepted', at: ACCEPTED_AT, pii: details,
    });
    assertStrictEquals(answer.status, 200);
    const answered = await answer.text();
    for (const value of values) {
        assertStrictEquals(answered.includes(value), false, value);
    }
    const rows = await ownerPairsOf(fx.db);
    for (const row of rows) {
        if (row.path === SLOT && row.name === PII_DOCUMENT_NAME) {
            continue;
        }
        for (const value of values) {
            assertStrictEquals(
                row.response.includes(value), false,
                row.method + ' ' + row.path + ' ' + row.name
                    + ' response holds ' + value,
            );
        }
    }
    const slotRows = rows.filter(
        (row) => row.path === SLOT && row.name === PII_DOCUMENT_NAME,
    );
    const latest = slotRows[slotRows.length - 1]!;
    for (const value of values) {
        assert(latest.response.includes(value), value);
    }
    const received = rowAt(
        rows, MEMBERSHIPS_PATH + NAME + '/', 'accepted',
    );
    for (const value of values) {
        assert(received.request.includes(value), value);
    }
});

Deno.test('a stale accept lands neither', async () => {
    const fx = await world('Person');
    await invited(fx);
    const pendingEra = await slotHead(fx.db);
    const answer = await seatPut(
        fx, OWN_SEAT_PATH, fx.personToken,
        tagOf({ id: generateIdentifier() }),
        acceptBodyOf(ACCEPTED_AT),
    );
    assertStrictEquals(answer.status, 412);
    await answer.body?.cancel();
    assertStrictEquals(
        bodyOf((await seatHead(fx.db)).response)['state'], 'pending',
    );
    const head = await slotHead(fx.db);
    assertStrictEquals(head.id, pendingEra.id);
    assertStrictEquals(head.method, 'PUT');
});

Deno.test('an accept with no pii is 400 and stores nothing',
async () => {
    const fx = await world('Person');
    await invited(fx);
    const stored = await pairCount(fx.db);
    await assertRefused(
        await accepted(fx, { state: 'accepted', at: ACCEPTED_AT }),
        400, ACCEPT_WITHOUT_PII,
    );
    assertStrictEquals(await pairCount(fx.db), stored);
});

// The identity fence refuses a caller who shares no
// organization with the path's identity, before anything of
// the body is read. A caller it admits reaches the body's
// validator, which runs before the invitee is required: one
// answer for the invitee and for a co-member of theirs
// elsewhere, and none that tells either whether an invitation
// exists.
Deno.test('an accept with no pii is refused from its body alone, the'
    + ' same to the invitee and to a co-member of theirs elsewhere;'
    + ' a caller the fence refuses never reaches it', async () => {
    const fx = await world('Person');
    await invited(fx);
    const stranger = generateIdentifier();
    await seedPersonIdentity(fx.db, stranger, {
        name: 'Stranger', email: 'stranger@example.com',
        phone: '', bio: '',
    });
    const service = generateIdentifier();
    await seedServiceIdentity(fx.db, service);
    await seedSeat(fx.db, STARK, service, 'member');
    const stored = await pairCount(fx.db);
    const tag = tagOf(await seatHead(fx.db));
    const bare = { state: 'accepted', at: ACCEPTED_AT };
    const outside = 'forbidden: PUT ' + OWN_SEAT_PATH
        + ' names an identity outside this organization';
    // The service's token carries the fixture credential: no
    // fixture mints one without.
    for (
        const token of [
            fx.token,
            await organizationToken(stranger, STARK),
            await reachableToken(stranger),
            await organizationToken(service, STARK),
        ]
    ) {
        await assertRefused(
            await seatPut(fx, OWN_SEAT_PATH, token, tag, bare),
            403, outside,
        );
    }
    const { result: anonymous, calls } = await captureConsole(
        'warn', () => seatPut(fx, OWN_SEAT_PATH, '', tag, bare),
    );
    assertStrictEquals(anonymous.status, 401);
    await anonymous.body?.cancel();
    assertEquals(
        calls,
        [['authentication failed', { reason: 'missing bearer token' }]],
    );
    assertStrictEquals(await pairCount(fx.db), stored);
    // A plain member of another organization, where the
    // invitee holds an accepted seat, shares it with them.
    const coMember = generateIdentifier();
    await seedPersonIdentity(fx.db, coMember, {
        name: 'Co-member', email: 'co-member@example.com',
        phone: '', bio: '',
    });
    await seedSeat(fx.db, WAYNE, TONY, 'admin', SEATED_AT);
    await seedSeat(fx.db, WAYNE, coMember, 'member', SEATED_AT);
    await landMembership(
        fx.db, WAYNE, PERSON, 'accepted', 'member', SEATED_AT,
    );
    const coMemberToken = await organizationToken(coMember, WAYNE);
    const seated = await pairCount(fx.db);
    const neverWritten = '/identities/' + PERSON + '/invitations/'
        + membershipNameOf(generateIdentifier(), PERSON);
    const withPii = { ...bare, pii: ACCEPT_PII };
    const refusedBody = await (await seatPut(
        fx, OWN_SEAT_PATH, fx.personToken, tag, bare,
    )).text();
    assertEquals(
        JSON.parse(refusedBody), { error: ACCEPT_WITHOUT_PII },
    );
    for (const path of [OWN_SEAT_PATH, neverWritten]) {
        const without = await seatPut(
            fx, path, coMemberToken, tag, bare,
        );
        assertStrictEquals(without.status, 400, path);
        assertStrictEquals(await without.text(), refusedBody, path);
        await assertRefused(
            await seatPut(fx, path, coMemberToken, tag, withPii),
            403, 'forbidden: only the invitee may accept',
        );
    }
    assertStrictEquals(await pairCount(fx.db), seated);
    await assertRefused(
        await seatPut(fx, OWN_SEAT_PATH, fx.personToken, tag, bare),
        400, ACCEPT_WITHOUT_PII,
    );
    assertStrictEquals(await pairCount(fx.db), seated);
});

Deno.test('pii rides an invitee\'s accept alone', async () => {
    const fx = await world('Person');
    await invited(fx);
    const stored = await pairCount(fx.db);
    const tag = tagOf(await seatHead(fx.db));
    await assertRefused(
        await accepted(fx, {
            state: 'declined', at: ACCEPTED_AT, pii: ACCEPT_PII,
        }),
        400, PII_BESIDE_ANOTHER_REQUEST,
    );
    for (const state of ['revoked', 'removed']) {
        await assertRefused(
            await seatPut(fx, SEAT_PATH, fx.token, tag, {
                state, at: ACCEPTED_AT, pii: ACCEPT_PII,
            }),
            400, PII_BESIDE_ANOTHER_REQUEST,
        );
    }
    await assertRefused(
        await accepted(fx, {
            state: 'accepted', at: ACCEPTED_AT, pii: 'Ada',
        }),
        400, PII_NOT_AN_OBJECT,
    );
    assertStrictEquals(await pairCount(fx.db), stored);
});

Deno.test('an accept with an empty name is 400 and stores nothing',
async () => {
    const fx = await world('Person');
    await invited(fx);
    const stored = await pairCount(fx.db);
    const refused: readonly [MemberPiiBody, string][] = [
        [{ ...ACCEPT_PII, name: '' }, PERSON_NAME_REFUSED],
        [
            { ...ACCEPT_PII, phone: '5'.repeat(PHONE_MAX_LENGTH + 1) },
            PHONE_REFUSED,
        ],
        [
            { ...ACCEPT_PII, bio: 'b'.repeat(BIO_MAX_LENGTH + 1) },
            BIO_REFUSED,
        ],
        [{ ...ACCEPT_PII, email: 'not a mailbox' }, ADDRESS_MALFORMED],
    ];
    for (const [pii, error] of refused) {
        await assertRefused(
            await accepted(fx, {
                state: 'accepted', at: ACCEPTED_AT, pii,
            }),
            400, error,
        );
    }
    assertStrictEquals(await pairCount(fx.db), stored);
});

Deno.test('an accept on a pending seat with no live member PII'
    + ' throws', async () => {
    const slots: readonly [string, (fx: World) => Promise<void>][] = [
        ['an empty slot', async () => {}],
        ['a removed document', async (fx) => {
            await landMemberPii(fx.db, STARK, PERSON, {
                name: '', email: PERSON_EMAIL, phone: '', bio: '',
            });
            await landMemberPiiRemoval(fx.db, STARK, PERSON);
        }],
    ];
    for (const [slot, landed] of slots) {
        const fx = await world('Person');
        await landMembership(
            fx.db, STARK, PERSON, 'pending', 'member', SEATED_AT,
        );
        await landed(fx);
        const stored = await pairCount(fx.db);
        const { result: answer, calls } = await captureConsole(
            'error', () => accepted(fx, acceptBodyOf(ACCEPTED_AT)),
        );
        assertStrictEquals(answer.status, 500, slot);
        assertEquals(
            await answer.json(), { error: 'internal error' }, slot,
        );
        assertStrictEquals(calls.length, 1, slot);
        const [label, , failure] = calls[0]!;
        assertStrictEquals(label, 'request failed', slot);
        assert(failure instanceof Error, slot);
        assertStrictEquals(failure.message, NO_LIVE_MEMBER_PII, slot);
        assertStrictEquals(await pairCount(fx.db), stored, slot);
        assertStrictEquals(
            bodyOf((await seatHead(fx.db)).response)['state'],
            'pending',
            slot,
        );
    }
});

Deno.test('accepting overrides the identity PII\'s name in the'
    + ' seat\'s document', async () => {
    const fx = await world('Riley Okafor');
    await invited(fx);
    const answer = await accepted(fx, {
        state: 'accepted',
        at: ACCEPTED_AT,
        pii: { ...ACCEPT_PII, name: 'Riley O.' },
    });
    assertStrictEquals(answer.status, 200);
    await answer.body?.cancel();
    const document = await handleRequest(fx.db, apiRequest({
        method: 'GET',
        path: SEAT_PATH + '/' + PII_DOCUMENT_NAME,
        token: fx.token,
    }));
    assertStrictEquals(document.status, 200);
    assertEquals(
        await document.json(), { ...ACCEPT_PII, name: 'Riley O.' },
    );
    const own = await handleRequest(fx.db, apiRequest({
        method: 'GET',
        path: '/identities/' + PERSON + '/pii',
        token: fx.personToken,
    }));
    assertStrictEquals(own.status, 200);
    const identityPii = await own.json() as { name: string };
    assertStrictEquals(identityPii.name, 'Riley Okafor');
});
