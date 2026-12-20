import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { DbAdapter, VisiblePair } from '../api/db.ts';
import { bodyOf } from '../api/derive-documents.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { memberNamesOf } from '../api/member-names.ts';
import {
    PENDING_MEMBER_PII_REFUSAL,
    unacceptedMemberPiiRefusal,
} from '../api/member-pii.ts';
import {
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
} from '../api/message-pair.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import { PERSON_NAME_REFUSED } from '../shared/text-rules.ts';
import {
    type Id,
    type InvitationState,
    type MemberPiiBody,
    type MembershipReadEntity,
    SYSTEM_MEMBER_ID,
} from '../shared/types.ts';
import {
    callLogBackend,
    type LoggedCall,
} from './fixtures/call-log-backend.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { pausedBeforeTransactions } from
    './fixtures/paused-before-transactions.ts';
import {
    wholeAnswerOf,
    type WholeAnswer,
} from './fixtures/whole-answer.ts';
import { apiRequest, partBodiesOf } from './http-fixtures.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
} from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import {
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';

// A seat's member PII on the person's own door: the person
// reads it in every seat state, replaces it on an accepted
// seat, and removes it in every state but pending, whatever
// organization their token names, and with no seat at all.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
const ELSEWHERE = generateIdentifier();
// fixtureRoles makes this id the organization admin.
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH = 'MQFcPtrZPIGjMCRAXtZUnA';
const PERSON = generateIdentifier();
const NAME = membershipNameOf(STARK, PERSON);
const SLOT = membershipProfilePathOf(NAME);
const AT = '2026-04-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';

const MEMBER_BODY: MemberPiiBody = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+44 20 7946 0000',
    bio: 'Counts.',
};
const REWRITTEN: MemberPiiBody = { ...MEMBER_BODY, bio: 'Computes.' };
const SARAH_BODY: MemberPiiBody = {
    name: 'Sarah Connor',
    email: 'sarah@example.com',
    phone: '+1 555 0100',
    bio: 'Runs.',
};
const SARAH_REWRITTEN: MemberPiiBody = { ...SARAH_BODY, bio: 'Hides.' };
const PENDING_ERA: MemberPiiBody = {
    name: '', email: MEMBER_BODY.email, phone: '', bio: '',
};
const CREATE = { 'If-None-Match': '*' };
const STATES: readonly InvitationState[] = [
    'pending', 'accepted', 'declined', 'revoked', 'removed',
];
const MALFORMED =
    'membership-id must be two identifiers joined by one colon';

function own(name: string): string {
    return '/identities/' + PERSON + '/invitations/' + name + '/pii';
}

function tagOf(pair: { readonly id: string }): string {
    return '"' + pair.id + '"';
}

// The document a seat in `state` holds: an invitation's
// pending-era one until it is accepted.
function bodyFor(state: InvitationState): MemberPiiBody {
    return state === 'accepted' || state === 'removed'
        ? MEMBER_BODY
        : PENDING_ERA;
}

type World = {
    readonly db: BackedDbAdapter;
    readonly calls: () => readonly LoggedCall[];
    readonly stark: string;
    readonly person: string;
};

// Stark, Wayne, and ELSEWHERE; Tony an organization admin
// at Stark; PERSON a person with an address of their own,
// seated nowhere yet; every call the backend takes, logged.
async function world(): Promise<World> {
    const log = callLogBackend(new MemoryStorageBackend());
    const db = new BackedDbAdapter(log.backend, async () => {});
    await db.postSchemaCreation();
    await seedSeat(db, STARK, TONY, 'admin');
    await seedSeat(db, WAYNE, TONY, 'admin');
    await seedPersonIdentity(db, PERSON, {
        name: 'Ada King', email: MEMBER_BODY.email,
        phone: '', bio: '',
    });
    return {
        db,
        calls: () => log.calls(),
        stark: await organizationToken(TONY, STARK),
        person: await reachableToken(PERSON, []),
    };
}

function seated(
    db: DbAdapter,
    organization: Id,
    state: InvitationState,
): Promise<VisiblePair> {
    return landMembership(db, organization, PERSON, state, 'member', AT);
}

function send(
    db: DbAdapter,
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

// The owner's pairs at one seat's member PII slot.
async function slotPairsOf(
    db: BackedDbAdapter,
    name: string,
): Promise<readonly { readonly requester_identity_id: string }[]> {
    return (await ownerPairsOf(db)).filter((pair) =>
        pair.path === membershipProfilePathOf(name)
        && pair.name === PII_DOCUMENT_NAME
    );
}

// What the slot holds, as the Own GET table names it.
type Slot = MemberPiiBody | 'removed' | 'never written';

// The Own GET table: the seat's state, what its slot holds,
// and what the person's GET answers.
const OWN_GETS: readonly [InvitationState, Slot, number][] = [
    ['pending', PENDING_ERA, 200],
    ['declined', PENDING_ERA, 200],
    ['revoked', PENDING_ERA, 200],
    ['declined', 'removed', 410],
    ['revoked', 'removed', 410],
    ['accepted', MEMBER_BODY, 200],
    ['removed', MEMBER_BODY, 200],
    ['accepted', 'removed', 410],
    ['removed', 'removed', 410],
    ...STATES.map((state): [InvitationState, Slot, number] =>
        [state, 'never written', 404]),
];

Deno.test('the person reads their own in every seat state, seated'
+ ' anywhere or nowhere', async () => {
    for (const [state, slot, status] of OWN_GETS) {
        const what = state + ' ' + JSON.stringify(slot);
        const answers: WholeAnswer[] = [];
        for (const elsewhere of [false, true]) {
            const fx = await world();
            await seated(fx.db, STARK, state);
            if (elsewhere) await seated(fx.db, ELSEWHERE, 'accepted');
            if (slot !== 'never written') {
                await landMemberPii(
                    fx.db, STARK, PERSON,
                    slot === 'removed' ? bodyFor(state) : slot,
                );
            }
            if (slot === 'removed') {
                await landMemberPiiRemoval(fx.db, STARK, PERSON);
            }
            const tokens = [
                fx.person,
                ...(state === 'accepted'
                    ? [await organizationToken(PERSON, STARK)]
                    : []),
                ...(elsewhere
                    ? [await organizationToken(PERSON, ELSEWHERE)]
                    : []),
            ];
            for (const token of tokens) {
                const response = await send(
                    fx.db, 'GET', own(NAME), token,
                );
                answers.push(
                    await wholeAnswerOf(response.clone(), new Map()),
                );
                assertStrictEquals(response.status, status, what);
                const body = await response.json();
                if (status === 200) {
                    assertEquals(body, slot, what);
                    assertEquals(
                        Object.keys(body).sort(),
                        ['bio', 'email', 'name', 'phone'],
                        what,
                    );
                } else {
                    assertEquals(
                        body,
                        {
                            error: (status === 410
                                ? 'Gone: member_pii/'
                                : 'Not found: member_pii/') + NAME,
                        },
                        what,
                    );
                }
            }
        }
        for (const answer of answers) {
            assertEquals(answer, answers[0], what);
        }
    }
});

Deno.test('the person\'s PUT lands on an accepted seat alone',
async () => {
    for (const state of STATES) {
        const fx = await world();
        await seated(fx.db, STARK, state);
        const head = await landMemberPii(
            fx.db, STARK, PERSON, bodyFor(state),
        );
        const before = await ownerPairsOf(fx.db);
        const put = await send(
            fx.db, 'PUT', own(NAME), fx.person, REWRITTEN,
            { 'If-Match': tagOf(head) },
        );
        if (state === 'accepted') {
            assertStrictEquals(put.status, 200);
            assertEquals(await put.json(), REWRITTEN);
            continue;
        }
        await assertError(put, 409, unacceptedMemberPiiRefusal(state));
        assertEquals(await ownerPairsOf(fx.db), before, state);
    }
});

Deno.test('an organization admin\'s PUT over a member\'s own removal'
+ ' lands, and the member may remove again', async () => {
    const fx = await world();
    await seated(fx.db, STARK, 'accepted');
    await landMemberPii(fx.db, STARK, PERSON, MEMBER_BODY);
    await assertStatus(
        await send(fx.db, 'DELETE', own(NAME), fx.person), 204,
    );
    await assertStatus(
        await send(
            fx.db, 'PUT',
            '/organizations/' + STARK + '/invitations/' + NAME + '/pii',
            fx.stark, REWRITTEN, CREATE,
        ),
        201,
    );
    const listed = await send(
        fx.db, 'GET', '/organizations/' + STARK + '/memberships/',
        fx.stark,
    );
    assertStrictEquals(listed.status, 200);
    const parts = (await partBodiesOf<MembershipReadEntity>(listed))
        .filter((part) => part.identity_id === PERSON);
    assertStrictEquals(parts.length, 1);
    assertEquals(parts[0]!.pii, REWRITTEN);
    assertStrictEquals(
        (await memberNamesOf(fx.db, STARK)).get(PERSON),
        REWRITTEN.name,
    );
    await assertStatus(
        await send(fx.db, 'DELETE', own(NAME), fx.person), 204,
    );
    assertEquals(
        (await slotPairsOf(fx.db, NAME)).map(
            (pair) => pair.requester_identity_id,
        ),
        [SYSTEM_MEMBER_ID, PERSON, TONY, PERSON],
    );
});

Deno.test('the person\'s DELETE lands in every state but pending',
async () => {
    for (const state of STATES) {
        const fx = await world();
        await seated(fx.db, STARK, state);
        await landMemberPii(fx.db, STARK, PERSON, bodyFor(state));
        const before = await ownerPairsOf(fx.db);
        const removal = await send(
            fx.db, 'DELETE', own(NAME), fx.person,
        );
        if (state === 'pending') {
            await assertError(removal, 409, PENDING_MEMBER_PII_REFUSAL);
            assertEquals(await ownerPairsOf(fx.db), before);
            continue;
        }
        await assertStatus(removal, 204);
        const head = await fx.db.messagePairs.getHeadPair(
            SLOT, PII_DOCUMENT_NAME,
        );
        assert(head !== null, state);
        assertStrictEquals(head.method, 'DELETE', state);
    }
});

Deno.test('a former member with no seat anywhere reads and removes'
+ ' their own, and replaces nothing', async () => {
    const fx = await world();
    await seated(fx.db, STARK, 'removed');
    const head = await landMemberPii(fx.db, STARK, PERSON, MEMBER_BODY);
    const read = await send(fx.db, 'GET', own(NAME), fx.person);
    assertStrictEquals(read.status, 200);
    assertEquals(await read.json(), MEMBER_BODY);
    const before = await ownerPairsOf(fx.db);
    await assertError(
        await send(
            fx.db, 'PUT', own(NAME), fx.person, REWRITTEN,
            { 'If-Match': tagOf(head) },
        ),
        409,
        unacceptedMemberPiiRefusal('removed'),
    );
    assertEquals(await ownerPairsOf(fx.db), before);
    await assertStatus(
        await send(fx.db, 'DELETE', own(NAME), fx.person), 204,
    );
});

Deno.test('a PUT naming an organization with no document is 404 and'
+ ' opens no transaction', async () => {
    const fx = await world();
    await seated(fx.db, STARK, 'accepted');
    const name = membershipNameOf(generateIdentifier(), PERSON);
    const mark = fx.calls().length;
    await assertError(
        await send(
            fx.db, 'PUT', own(name),
            await organizationToken(PERSON, STARK), MEMBER_BODY, CREATE,
        ),
        404,
        'Not found: invitations/' + name,
    );
    assertEquals(
        fx.calls().slice(mark).filter((call) =>
            call.scope === 'transaction' && call.method === 'begin'
        ),
        [],
    );
    assertEquals(await slotPairsOf(fx.db, name), []);
});

Deno.test('an id whose identity half is not the path\'s is 404 for'
+ ' anyone', async () => {
    const fx = await world();
    await seated(fx.db, STARK, 'accepted');
    const path = own(membershipNameOf(STARK, SARAH));
    for (const token of [fx.person, fx.stark]) {
        await assertError(
            await send(fx.db, 'GET', path, token),
            404,
            'Not found: ' + path,
        );
    }
});

// One request on a member PII door: what it is called, its
// method, its body, and its preconditions.
type Probe = readonly [
    string, string, MemberPiiBody | undefined, Record<string, string>,
];

// Every request the person's door takes, over a slot whose
// head is `head`, or under a tag no pair holds where there
// is none.
function probesOver(head: VisiblePair | undefined): readonly Probe[] {
    const ifMatch = {
        'If-Match': head === undefined
            ? '"' + generateIdentifier() + '"'
            : tagOf(head),
    };
    return [
        ['GET', 'GET', undefined, {}],
        ['PUT under If-Match', 'PUT', SARAH_REWRITTEN, ifMatch],
        ['PUT under If-None-Match', 'PUT', SARAH_REWRITTEN, CREATE],
        ['DELETE', 'DELETE', undefined, {}],
        ['DELETE under If-Match', 'DELETE', undefined, ifMatch],
    ];
}

Deno.test('the person\'s door to a co-member\'s seat is 404 on every'
+ ' verb and touches nothing of the co-member\'s', async () => {
    const sarahName = membershipNameOf(STARK, SARAH);
    const path = own(sarahName);
    const sarahsDoor = '/identities/' + SARAH + '/invitations/'
        + sarahName + '/pii';
    const documents = ['live', 'removed', 'never written'] as const;
    const answers: [string, WholeAnswer][] = [];
    for (const document of documents) {
        const fx = await world();
        await seated(fx.db, STARK, 'accepted');
        await seedPersonIdentity(fx.db, SARAH, SARAH_BODY);
        await landMembership(
            fx.db, STARK, SARAH, 'accepted', 'member', AT,
        );
        const live = document === 'never written'
            ? undefined
            : await landMemberPii(fx.db, STARK, SARAH, SARAH_BODY);
        const head = document === 'removed'
            ? await landMemberPiiRemoval(fx.db, STARK, SARAH)
            : live;
        const tokens: readonly [string, string][] = [
            ['seatless', fx.person],
            ['at Stark', await organizationToken(PERSON, STARK)],
        ];
        const before = await ownerPairsOf(fx.db);
        for (const [scope, token] of tokens) {
            for (const [shape, method, body, headers] of
                probesOver(head)) {
                const what = document + ', ' + shape + ', ' + scope;
                const mark = fx.calls().length;
                const response = await send(
                    fx.db, method, path, token, body, headers,
                );
                answers.push([
                    shape + ', ' + scope,
                    await wholeAnswerOf(response.clone(), new Map()),
                ]);
                assertStrictEquals(response.status, 404, what);
                assertEquals(
                    await response.json(),
                    { error: 'Not found: ' + path },
                    what,
                );
                assert(
                    !JSON.stringify(fx.calls().slice(mark))
                        .includes(SARAH),
                    what + ' read something of Sarah\'s',
                );
            }
        }
        assertEquals(await ownerPairsOf(fx.db), before, document);
        // The same route matches on Sarah's own path, so the 404
        // above is the name gate's and never the unmatched
        // route's: her GET reaches the handler in every state,
        // and over the live document her PUT and DELETE land.
        const sarah = await reachableToken(SARAH, []);
        const read = await send(fx.db, 'GET', sarahsDoor, sarah);
        if (document === 'removed') {
            await assertError(read, 410, 'Gone: member_pii/' + sarahName);
            continue;
        }
        if (live === undefined) {
            await assertError(
                read, 404, 'Not found: member_pii/' + sarahName,
            );
            continue;
        }
        assertStrictEquals(read.status, 200);
        assertEquals(await read.json(), SARAH_BODY);
        const put = await send(
            fx.db, 'PUT', sarahsDoor, sarah, SARAH_REWRITTEN,
            { 'If-Match': tagOf(live) },
        );
        assertStrictEquals(put.status, 200);
        assertEquals(await put.json(), SARAH_REWRITTEN);
        await assertStatus(
            await send(fx.db, 'DELETE', sarahsDoor, sarah), 204,
        );
        assertEquals(
            (await slotPairsOf(fx.db, sarahName)).map(
                (pair) => pair.requester_identity_id,
            ),
            [SYSTEM_MEMBER_ID, SARAH, SARAH],
        );
    }
    for (const [key, answer] of answers) {
        const first = answers.find(([other]) => other === key);
        assert(first !== undefined, key);
        assertEquals(answer, first[1], key);
    }
    assertStrictEquals(
        answers.length,
        documents.length * 2 * probesOver(undefined).length,
    );
});

Deno.test('a revoked seat whose person is invited in the gap refuses'
+ ' their DELETE', async () => {
    const fx = await world();
    await seated(fx.db, STARK, 'revoked');
    await landMemberPii(fx.db, STARK, PERSON, PENDING_ERA);
    const door = mailHandler(alwaysSent);
    let invited: Response | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        invited = await door.handle(fx.db, apiRequest({
            method: 'POST',
            path: '/organizations/' + STARK + '/invitations/',
            token: fx.stark,
            body: {
                email: MEMBER_BODY.email,
                at: AT,
                expiresAt: EXPIRES_AT,
            },
        }));
    }]);
    await assertError(
        await send(raced, 'DELETE', own(NAME), fx.person),
        409,
        PENDING_MEMBER_PII_REFUSAL,
    );
    await door.mail.supervisor.settled();
    assert(invited !== undefined, 'no invitation ran in the gap');
    await assertStatus(invited, 201);
    const history = await fx.db.messagePairs.getDocumentHistory(
        SLOT, PII_DOCUMENT_NAME,
    );
    assert(
        history.every((pair) => pair.method === 'PUT'),
        'the slot holds a tombstone',
    );
    const head = history[history.length - 1];
    assert(head !== undefined, 'the slot holds no pair');
    assertEquals(bodyOf(head.response), { ...PENDING_ERA });
});

Deno.test('the person\'s PUT with an empty name is 400 on their door',
async () => {
    const fx = await world();
    await seated(fx.db, STARK, 'accepted');
    const nameless = { ...MEMBER_BODY, name: '' };
    await assertError(
        await send(fx.db, 'PUT', own(NAME), fx.person, nameless, CREATE),
        400,
        PERSON_NAME_REFUSED,
    );
    assertEquals(await slotPairsOf(fx.db, NAME), []);
    const live = await landMemberPii(fx.db, STARK, PERSON, MEMBER_BODY);
    await assertError(
        await send(
            fx.db, 'PUT', own(NAME), fx.person, nameless,
            { 'If-Match': tagOf(live) },
        ),
        400,
        PERSON_NAME_REFUSED,
    );
    assertStrictEquals((await slotPairsOf(fx.db, NAME)).length, 1);
    await landMemberPiiRemoval(fx.db, STARK, PERSON);
    await assertError(
        await send(fx.db, 'PUT', own(NAME), fx.person, nameless, CREATE),
        400,
        PERSON_NAME_REFUSED,
    );
    assertStrictEquals((await slotPairsOf(fx.db, NAME)).length, 2);
});

Deno.test('the person\'s door answers 401 with no bearer and 400 for'
+ ' an id that does not parse', async () => {
    const fx = await world();
    await seated(fx.db, STARK, 'accepted');
    await landMemberPii(fx.db, STARK, PERSON, MEMBER_BODY);
    const { result: unauthorized, calls } = await captureConsole(
        'warn',
        () => handleRequest(fx.db, apiRequest({
            method: 'GET', path: own(NAME),
        })),
    );
    assertEquals(calls, [[
        'authentication failed', { reason: 'missing bearer token' },
    ]]);
    await assertError(unauthorized, 401, 'invalid_token');
    await assertError(
        await send(fx.db, 'GET', own('not-a-membership-id'), fx.person),
        400,
        MALFORMED,
    );
});
