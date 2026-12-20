import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { DbAdapter, VisiblePair } from '../api/db.ts';
import { bodyOf } from '../api/derive-documents.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import {
    unacceptedMemberPiiRefusal,
    unremovableMemberPiiRefusal,
} from '../api/member-pii.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import {
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
} from '../api/message-pair.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import type {
    InvitationState,
    MemberPiiBody,
} from '../shared/types.ts';
import {
    callLogBackend,
    type LoggedCall,
} from './fixtures/call-log-backend.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { pausedBeforeTransactions } from
    './fixtures/paused-before-transactions.ts';
import { wholeAnswerOf } from './fixtures/whole-answer.ts';
import { apiRequest } from './http-fixtures.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
} from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// A member PII write holds its organization, reads its seat
// again under the hold, judges that read, and lands its
// statement in the same transaction: a seat move lands
// before the hold or after the commit, never between the
// read that judges the write and the write.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
// fixtureRoles makes this id the organization admin.
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH = 'MQFcPtrZPIGjMCRAXtZUnA';
const PERSON = generateIdentifier();
const NAME = membershipNameOf(STARK, PERSON);
const SLOT = membershipProfilePathOf(NAME);
const PII_PATH = '/organizations/' + STARK + '/invitations/' + NAME
    + '/pii';
// The same document on the person's own door.
const OWN_PATH = '/identities/' + PERSON + '/invitations/' + NAME
    + '/pii';
const AT = '2026-04-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';

const MEMBER_BODY: MemberPiiBody = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+44 20 7946 0000',
    bio: 'Counts.',
};
const REWRITTEN: MemberPiiBody = { ...MEMBER_BODY, phone: '+1 555 0199' };
const PENDING_ERA: MemberPiiBody = {
    name: '', email: MEMBER_BODY.email, phone: '', bio: '',
};

type World = {
    readonly db: BackedDbAdapter;
    readonly calls: () => readonly LoggedCall[];
    readonly stark: string;
};

// Stark and Wayne; Tony an organization admin at both;
// Sarah a plain member at Stark; every call the backend
// takes, logged.
async function world(): Promise<World> {
    const log = callLogBackend(new MemoryStorageBackend());
    const db = new BackedDbAdapter(log.backend, async () => {});
    await db.postSchemaCreation();
    await seedSeat(db, STARK, TONY, 'admin');
    await seedSeat(db, WAYNE, TONY, 'admin');
    await seedSeat(db, STARK, SARAH, 'member');
    return {
        db,
        calls: () => log.calls(),
        stark: await organizationToken(TONY, STARK),
    };
}

// PERSON seated in `state` at Stark, with an address of
// their own, and the seat's document holding `body`.
async function seated(
    db: DbAdapter,
    state: InvitationState,
    body: MemberPiiBody,
): Promise<VisiblePair> {
    await seedPersonIdentity(db, PERSON, {
        name: 'Ada King', email: MEMBER_BODY.email,
        phone: '', bio: '',
    });
    await landMembership(db, STARK, PERSON, state, 'member', AT);
    return landMemberPii(db, STARK, PERSON, body);
}

function send(
    db: DbAdapter,
    method: string,
    token: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method, path: PII_PATH, token,
        ...(body !== undefined ? { body } : {}),
        ...(headers !== undefined ? { headers } : {}),
    }));
}

function tagOf(pair: { readonly id: string }): string {
    return '"' + pair.id + '"';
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

async function slotPairCount(db: BackedDbAdapter): Promise<number> {
    return (await ownerPairsOf(db)).filter((pair) =>
        pair.path === SLOT && pair.name === PII_DOCUMENT_NAME
    ).length;
}

function isSeatRead(call: LoggedCall): boolean {
    return call.method === 'getHeadPair'
        && call.args[0] === MEMBERSHIPS_PATH
        && call.args[1] === NAME;
}

// One write's calls after `mark`: one read-write
// transaction, whose first row operations are the hold of
// `organization` and the seat's read again, and whose one
// statement is the write; the seat read first outside it.
function assertHeldBeforeReadAgain(
    fx: World,
    mark: number,
    method: 'PUT' | 'DELETE',
    organization: string,
): void {
    const calls = fx.calls().slice(mark);
    const opened = calls.filter((call) =>
        call.scope === 'transaction' && call.method === 'begin'
    );
    assertEquals(
        opened.map((call) => call.args), [['readwrite']], method,
    );
    const begin = opened[0]!;
    const held = calls.filter((call) =>
        call.scope === 'transaction'
        && call.ordinal === begin.ordinal
    );
    assertEquals(
        held.slice(1, 3).map((call) => [call.method, call.args]),
        [
            ['holdOrganization', [organization]],
            ['getHeadPair', [MEMBERSHIPS_PATH, NAME]],
        ],
        method,
    );
    assertEquals(
        held.filter((call) => call.method === 'executeLedger')
            .map((call) => call.args),
        [[[[method, SLOT, PII_DOCUMENT_NAME]]]],
        method,
    );
    const firstRead = calls.findIndex((call) =>
        call.scope === 'read' && isSeatRead(call)
    );
    assert(
        firstRead !== -1 && firstRead < calls.indexOf(begin),
        method + ' read its seat outside a transaction before it'
        + ' opened',
    );
}

Deno.test('each member PII write holds the organization before it'
+ ' reads the seat again', async () => {
    const writes: readonly ['PUT' | 'DELETE', number][] = [
        ['PUT', 200],
        ['DELETE', 204],
    ];
    for (const [method, status] of writes) {
        const fx = await world();
        const head = await seated(fx.db, 'accepted', MEMBER_BODY);
        const mark = fx.calls().length;
        await assertStatus(
            method === 'PUT'
                ? await send(
                    fx.db, method, fx.stark, REWRITTEN,
                    { 'If-Match': tagOf(head) },
                )
                : await send(fx.db, method, fx.stark),
            status,
        );
        assertHeldBeforeReadAgain(fx, mark, method, STARK);
    }
});

Deno.test('each member PII write on the person\'s door holds the'
+ ' organization before it reads the seat again', async () => {
    const writes: readonly ['PUT' | 'DELETE', number][] = [
        ['PUT', 200],
        ['DELETE', 204],
    ];
    for (const [method, status] of writes) {
        const fx = await world();
        const head = await seated(fx.db, 'accepted', MEMBER_BODY);
        await landMembership(
            fx.db, WAYNE, PERSON, 'accepted', 'member', AT,
        );
        const token = await organizationToken(PERSON, WAYNE);
        const mark = fx.calls().length;
        await assertStatus(
            method === 'PUT'
                ? await handleRequest(fx.db, apiRequest({
                    method, path: OWN_PATH, token, body: REWRITTEN,
                    headers: { 'If-Match': tagOf(head) },
                }))
                : await handleRequest(fx.db, apiRequest({
                    method, path: OWN_PATH, token,
                })),
            status,
        );
        assertHeldBeforeReadAgain(fx, mark, method, STARK);
    }
});

Deno.test('a PUT whose seat is removed after its first read answers'
+ ' 409', async () => {
    const fx = await world();
    const head = await seated(fx.db, 'accepted', MEMBER_BODY);
    let ran = false;
    const removeTheSeat = async () => {
        await landMembership(
            fx.db, STARK, PERSON, 'removed', 'member', AT,
        );
        ran = true;
    };
    const raced = pausedBeforeTransactions(fx.db, [removeTheSeat]);
    await assertError(
        await send(
            raced, 'PUT', fx.stark, REWRITTEN,
            { 'If-Match': tagOf(head) },
        ),
        409,
        unacceptedMemberPiiRefusal('removed'),
    );
    assertStrictEquals(await slotPairCount(fx.db), 1);
    assert(ran, 'the seat was not removed in the gap');
});

Deno.test('a DELETE whose document another removal took in the gap'
+ ' answers by its precondition', async () => {
    const conditions: readonly [boolean, number][] = [
        [false, 204],
        [true, 412],
    ];
    for (const [conditioned, status] of conditions) {
        const fx = await world();
        const head = await seated(fx.db, 'accepted', MEMBER_BODY);
        let ran = false;
        const raced = pausedBeforeTransactions(fx.db, [async () => {
            await landMemberPiiRemoval(fx.db, STARK, PERSON);
            ran = true;
        }]);
        const answer = await send(
            raced, 'DELETE', fx.stark, undefined,
            conditioned ? { 'If-Match': tagOf(head) } : {},
        );
        assert(ran, 'the document was not removed in the gap');
        assertStrictEquals(
            await slotPairCount(fx.db), 2, String(conditioned),
        );
        if (conditioned) {
            await assertError(
                answer,
                status,
                'If-Match does not match the current document at '
                    + SLOT + PII_DOCUMENT_NAME,
            );
            continue;
        }
        await assertStatus(answer.clone(), status);
        // The same DELETE sent once more meets the gate's
        // table, which answers it as the statement did.
        assertEquals(
            await wholeAnswerOf(answer, new Map()),
            await wholeAnswerOf(
                await send(fx.db, 'DELETE', fx.stark), new Map(),
            ),
        );
    }
});

Deno.test('a removal of a document already removed opens no'
+ ' transaction', async () => {
    const fx = await world();
    await seated(fx.db, 'accepted', MEMBER_BODY);
    await landMemberPiiRemoval(fx.db, STARK, PERSON);
    const mark = fx.calls().length;
    await assertStatus(await send(fx.db, 'DELETE', fx.stark), 204);
    const calls = fx.calls().slice(mark);
    assertEquals(
        calls.filter((call) => call.scope === 'transaction'), [],
    );
    assertEquals(
        calls.filter((call) => call.method === 'executeLedger'), [],
    );
});

Deno.test('a removed seat invited again in the gap refuses the'
+ ' organization\'s DELETE', async () => {
    const fx = await world();
    await seated(fx.db, 'removed', MEMBER_BODY);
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
        await send(raced, 'DELETE', fx.stark),
        409,
        unremovableMemberPiiRefusal('pending'),
    );
    await door.mail.supervisor.settled();
    assert(invited !== undefined, 'no invitation ran in the gap');
    await assertStatus(invited, 201);
    const head = await fx.db.messagePairs.getHeadPair(
        SLOT, PII_DOCUMENT_NAME,
    );
    assert(head !== null, 'the slot holds no pair');
    assertStrictEquals(head.method, 'PUT');
    assertEquals(bodyOf(head.response), { ...PENDING_ERA });
});
