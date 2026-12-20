import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { addressHolderOf } from '../api/address-holder.ts';
import { bodyOf } from '../api/derive-documents.ts';
import { deriveIdentityPiiRows } from
    '../api/derive-identity-spine.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import {
    SERVICE_SEAT_MEMBER_PII_REFUSAL,
    unacceptedMemberPiiRefusal,
    unremovableMemberPiiRefusal,
} from '../api/member-pii.ts';
import {
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
} from '../api/message-pair.ts';
import { ADDRESS_MALFORMED } from '../shared/mailbox.ts';
import {
    BIO_REFUSED,
    PERSON_NAME_REFUSED,
    PHONE_REFUSED,
} from '../shared/text-rules.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import type {
    Id,
    InvitationState,
    MemberPiiBody,
} from '../shared/types.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import {
    wholeAnswerOf,
    type WholeAnswer,
} from './fixtures/whole-answer.ts';
import { apiRequest, invitationLatched } from './http-fixtures.ts';
import {
    seedIdentityCredential,
    seedIdentityDocument,
    seedIdentityPii,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import { firstProviderModel } from './member-fixtures.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
} from './membership-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';
import { seedSeat } from './root-admin-fixture.ts';
import {
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';

// A seat's member PII on the organization's door: every
// member reads a member's; an organization admin reads every
// seat's, and alone writes and removes it.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw';
// fixtureRoles makes this id the organization admin.
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH = 'MQFcPtrZPIGjMCRAXtZUnA';
const PERSON = generateIdentifier();
// Seated nowhere.
const OUTSIDER = generateIdentifier();
// A plain member of Wayne alone.
const WAYNE_MEMBER = generateIdentifier();
const AT = '2026-04-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';

const MEMBER_BODY: MemberPiiBody = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+44 20 7946 0000',
    bio: 'Counts.',
};
// A second member's document, over which the first is stale.
const REWRITTEN: MemberPiiBody = { ...MEMBER_BODY, bio: 'Computes.' };
const PENDING_ERA: MemberPiiBody = {
    name: '', email: 'ada@example.com', phone: '', bio: '',
};
const CREATE = { 'If-None-Match': '*' };
const STATES: readonly InvitationState[] = [
    'pending', 'accepted', 'declined', 'revoked', 'removed',
];
const VERBS = ['GET', 'PUT', 'DELETE'] as const;

const PATH =
    'forbidden: path organization does not match the token'
    + ' organization';
const SEATLESS = 'forbidden: identity has no organization';
const MALFORMED =
    'membership-id must be two identifiers joined by one colon';

function role(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' requires a role this principal lacks';
}

function half(name: string): string {
    return 'forbidden: invitations/' + name
        + ' belongs to a different organization';
}

function piiPath(organization: Id, id: Id): string {
    return '/organizations/' + organization + '/invitations/'
        + membershipNameOf(organization, id) + '/pii';
}

function seatPath(organization: Id, id: Id): string {
    return '/organizations/' + organization + '/invitations/'
        + membershipNameOf(organization, id);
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
// refusal under test stands between it and the document.
function sendVerb(
    db: MemoryDbAdapter,
    verb: typeof VERBS[number],
    path: string,
    token: string,
): Promise<Response> {
    if (verb === 'PUT') {
        return send(db, verb, path, token, MEMBER_BODY, CREATE);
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

async function assertServes(
    response: Response,
    body: MemberPiiBody,
): Promise<void> {
    assertStrictEquals(response.status, 200);
    assertEquals(await response.json(), body);
}

// The owner's pairs at one seat's member PII slot.
async function slotPairCount(
    db: MemoryDbAdapter,
    name: string,
): Promise<number> {
    return (await ownerPairsOf(db)).filter((pair) =>
        pair.path === membershipProfilePathOf(name)
        && pair.name === PII_DOCUMENT_NAME
    ).length;
}

// The body the slot's head stored.
async function storedBody(
    db: MemoryDbAdapter,
    name: string,
): Promise<Record<string, unknown>> {
    const head = await db.messagePairs.getHeadPair(
        membershipProfilePathOf(name), PII_DOCUMENT_NAME,
    );
    if (head === null) throw new Error('the slot holds no pair');
    return bodyOf(head.response);
}

Deno.test('each seat state answers each reader by the tables',
async () => {
    const sarahAnswers: Record<InvitationState, number> = {
        pending: 404,
        accepted: 200,
        declined: 404,
        revoked: 404,
        removed: 200,
    };
    for (const state of STATES) {
        const { db, stark, sarah } = await world();
        await seated(db, STARK, PERSON, state);
        const body = bodyFor(state);
        await landMemberPii(db, STARK, PERSON, body);
        const path = piiPath(STARK, PERSON);
        const name = membershipNameOf(STARK, PERSON);
        const asSarah = await send(db, 'GET', path, sarah);
        assertStrictEquals(
            asSarah.status, sarahAnswers[state], state,
        );
        if (sarahAnswers[state] === 200) {
            assertEquals(await asSarah.json(), body, state);
        } else {
            assertEquals(
                await asSarah.json(),
                { error: 'Not found: invitations/' + name },
                state,
            );
        }
        await assertServes(await send(db, 'GET', path, stark), body);
    }
});

Deno.test('each seat state answers the PUT and the DELETE by the'
+ ' tables', async () => {
    for (const state of STATES) {
        const { db, stark } = await world();
        await seated(db, STARK, PERSON, state);
        const head = await landMemberPii(
            db, STARK, PERSON, bodyFor(state),
        );
        const path = piiPath(STARK, PERSON);
        const before = await ownerPairsOf(db);
        const put = await send(
            db, 'PUT', path, stark, MEMBER_BODY,
            { 'If-Match': tagOf(head) },
        );
        if (state === 'accepted') {
            await assertStatus(put, 200);
        } else {
            await assertError(
                put, 409, unacceptedMemberPiiRefusal(state),
            );
            assertEquals(await ownerPairsOf(db), before, state);
        }
        const removedBefore = await ownerPairsOf(db);
        const removal = await send(db, 'DELETE', path, stark);
        if (state === 'accepted' || state === 'removed') {
            await assertStatus(removal, 204);
        } else {
            await assertError(
                removal, 409, unremovableMemberPiiRefusal(state),
            );
            assertEquals(
                await ownerPairsOf(db), removedBefore, state,
            );
        }
    }
});

Deno.test('a PUT lands on an accepted seat and answers the stored'
+ ' four keys', async () => {
    const { db, stark } = await world();
    await seated(db, STARK, PERSON, 'accepted');
    const path = piiPath(STARK, PERSON);
    const name = membershipNameOf(STARK, PERSON);
    const created = await send(
        db, 'PUT', path, stark,
        {
            name: '  Ada Lovelace ',
            email: ' Ada@Example.com ',
            phone: ' +44 20 7946 0000 ',
            bio: ' Counts. ',
        },
        CREATE,
    );
    assertStrictEquals(created.status, 201);
    assertEquals(await created.json(), MEMBER_BODY);
    assertEquals(await storedBody(db, name), { ...MEMBER_BODY });
    await assertServes(
        await send(db, 'GET', path, stark), MEMBER_BODY,
    );
});

Deno.test('a PUT over a removed member PII lands under the create'
+ ' precondition', async () => {
    const { db, stark } = await world();
    await seated(db, STARK, PERSON, 'accepted');
    await landMemberPii(db, STARK, PERSON, MEMBER_BODY);
    const path = piiPath(STARK, PERSON);
    const name = membershipNameOf(STARK, PERSON);
    await assertStatus(await send(db, 'DELETE', path, stark), 204);
    const removed = await slotPairCount(db, name);
    await assertStatus(
        await send(db, 'PUT', path, stark, MEMBER_BODY), 428,
    );
    assertStrictEquals(await slotPairCount(db, name), removed);
    await assertStatus(
        await send(db, 'PUT', path, stark, MEMBER_BODY, CREATE),
        201,
    );
    await assertServes(
        await send(db, 'GET', path, stark), MEMBER_BODY,
    );
});

Deno.test('a GET of a removed member PII is 410, and of one never'
+ ' written 404', async () => {
    const { db, stark } = await world();
    await seated(db, STARK, PERSON, 'accepted');
    const path = piiPath(STARK, PERSON);
    const name = membershipNameOf(STARK, PERSON);
    await assertError(
        await send(db, 'GET', path, stark),
        404,
        'Not found: member_pii/' + name,
    );
    await landMemberPii(db, STARK, PERSON, MEMBER_BODY);
    await assertStatus(await send(db, 'DELETE', path, stark), 204);
    await assertError(
        await send(db, 'GET', path, stark),
        410,
        'Gone: member_pii/' + name,
    );
});

Deno.test('the preconditions answer what the client declared',
async () => {
    const { db, stark } = await world();
    await seated(db, STARK, PERSON, 'accepted');
    const path = piiPath(STARK, PERSON);
    const name = membershipNameOf(STARK, PERSON);
    await assertError(
        await send(db, 'DELETE', path, stark),
        404,
        'Not found: ' + path,
    );
    const stale = await landMemberPii(db, STARK, PERSON, MEMBER_BODY);
    await landMemberPii(db, STARK, PERSON, REWRITTEN);
    const live = await slotPairCount(db, name);
    await assertStatus(
        await send(
            db, 'PUT', path, stark, MEMBER_BODY,
            { 'If-Match': tagOf(stale) },
        ),
        412,
    );
    await assertStatus(
        await send(db, 'PUT', path, stark, MEMBER_BODY, CREATE),
        412,
    );
    await assertStatus(
        await send(
            db, 'DELETE', path, stark, undefined,
            { 'If-Match': tagOf(stale) },
        ),
        412,
    );
    assertStrictEquals(await slotPairCount(db, name), live);
    await assertStatus(await send(db, 'DELETE', path, stark), 204);
    const removed = await slotPairCount(db, name);
    await assertStatus(await send(db, 'DELETE', path, stark), 204);
    assertStrictEquals(await slotPairCount(db, name), removed);

    const pending = generateIdentifier();
    await seated(db, STARK, pending, 'pending');
    const pendingPath = piiPath(STARK, pending);
    const pendingName = membershipNameOf(STARK, pending);
    const old = await landMemberPii(db, STARK, pending, PENDING_ERA);
    const head = await landMemberPii(
        db, STARK, pending, { ...PENDING_ERA, email: 'ada@example.org' },
    );
    const before = await ownerPairsOf(db);
    await assertError(
        await send(
            db, 'DELETE', pendingPath, stark, undefined,
            { 'If-Match': tagOf(old) },
        ),
        409,
        unremovableMemberPiiRefusal('pending'),
    );
    for (
        const headers of [
            { 'If-Match': tagOf(old) },
            { 'If-Match': tagOf(head) },
            CREATE,
        ]
    ) {
        await assertError(
            await send(
                db, 'PUT', pendingPath, stark, MEMBER_BODY, headers,
            ),
            409,
            unacceptedMemberPiiRefusal('pending'),
        );
    }
    assertEquals(await ownerPairsOf(db), before);
    assertStrictEquals(await slotPairCount(db, pendingName), 2);
});

Deno.test('a PUT whose seat stands nowhere is 404', async () => {
    const { db, stark } = await world();
    const id = generateIdentifier();
    const name = membershipNameOf(STARK, id);
    await assertError(
        await send(
            db, 'PUT', piiPath(STARK, id), stark, MEMBER_BODY,
            CREATE,
        ),
        404,
        'Not found: invitations/' + name,
    );
    assertStrictEquals(await slotPairCount(db, name), 0);
});

Deno.test('each field the rule refuses is 400 on the door',
async () => {
    const { db, stark } = await world();
    await seated(db, STARK, PERSON, 'accepted');
    const path = piiPath(STARK, PERSON);
    const name = membershipNameOf(STARK, PERSON);
    const nameless = { ...MEMBER_BODY, name: '' };
    await assertError(
        await send(db, 'PUT', path, stark, nameless, CREATE),
        400,
        PERSON_NAME_REFUSED,
    );
    assertStrictEquals(await slotPairCount(db, name), 0);
    const refused: readonly [Record<string, unknown>, string][] = [
        [{ ...MEMBER_BODY, phone: '+1 555\n0100' }, PHONE_REFUSED],
        [{ ...MEMBER_BODY, bio: 'Leads\u202ethe team' }, BIO_REFUSED],
        [{ ...MEMBER_BODY, email: 'not a mailbox' }, ADDRESS_MALFORMED],
        [
            { ...MEMBER_BODY, title: 'Engineer' },
            'unexpected key "title" for MemberPii',
        ],
    ];
    for (const [body, error] of refused) {
        await assertError(
            await send(db, 'PUT', path, stark, body, CREATE),
            400,
            error,
        );
    }
    assertStrictEquals(await slotPairCount(db, name), 0);
    const live = await landMemberPii(db, STARK, PERSON, MEMBER_BODY);
    await assertError(
        await send(
            db, 'PUT', path, stark, nameless,
            { 'If-Match': tagOf(live) },
        ),
        400,
        PERSON_NAME_REFUSED,
    );
    assertStrictEquals(await slotPairCount(db, name), 1);
    await landMemberPiiRemoval(db, STARK, PERSON);
    await assertError(
        await send(db, 'PUT', path, stark, nameless, CREATE),
        400,
        PERSON_NAME_REFUSED,
    );
    assertStrictEquals(await slotPairCount(db, name), 2);
});

Deno.test('an AI seat and a service seat take no member PII',
async () => {
    const { db, stark } = await world();
    const members: readonly Record<string, unknown>[] = [
        {
            kind: 'ai',
            ai: {
                name: 'Ops Assistant',
                description: 'Triage',
                skill_focus: 'routing',
                model: firstProviderModel().id,
            },
        },
        {
            kind: 'service',
            service: {
                name: 'Ledger sync',
                description: 'Syncs the ledger',
            },
        },
    ];
    for (const member of members) {
        const id = generateIdentifier();
        await assertStatus(
            await send(
                db, 'POST',
                '/organizations/' + STARK + '/memberships/',
                stark,
                {
                    id,
                    ...member,
                    membership: { type: 'member', at: AT },
                },
            ),
            201,
        );
        const path = piiPath(STARK, id);
        const name = membershipNameOf(STARK, id);
        await assertError(
            await send(db, 'GET', path, stark),
            404,
            'Not found: member_pii/' + name,
        );
        await assertError(
            await send(db, 'PUT', path, stark, MEMBER_BODY, CREATE),
            409,
            SERVICE_SEAT_MEMBER_PII_REFUSAL,
        );
        assertStrictEquals(await slotPairCount(db, name), 0);
    }
});

Deno.test('a plain member is answered a pending seat\'s 404 for a'
+ ' pending-era document', async () => {
    const { db, stark, sarah } = await world();
    await seated(db, STARK, PERSON, 'removed');
    await landMemberPii(db, STARK, PERSON, PENDING_ERA);
    const pending = generateIdentifier();
    await seated(db, STARK, pending, 'pending');
    await landMemberPii(db, STARK, pending, PENDING_ERA);
    const name = membershipNameOf(STARK, PERSON);
    const pendingName = membershipNameOf(STARK, pending);
    const removed = await send(
        db, 'GET', piiPath(STARK, PERSON), sarah,
    );
    const whole = await wholeAnswerOf(
        removed.clone(), new Map([[name, '<seat>']]),
    );
    await assertError(
        removed, 404, 'Not found: invitations/' + name,
    );
    assertEquals(
        await wholeAnswerOf(
            await send(db, 'GET', piiPath(STARK, pending), sarah),
            new Map([[pendingName, '<seat>']]),
        ),
        whole,
    );
    await assertServes(
        await send(db, 'GET', piiPath(STARK, PERSON), stark),
        PENDING_ERA,
    );
});

Deno.test('a plain member\'s GET of a declined or a revoked seat is'
+ ' 404 whether its document stands or not', async () => {
    for (const state of ['declined', 'revoked'] as const) {
        const { db, sarah } = await world();
        await seated(db, STARK, PERSON, state);
        await landMemberPii(db, STARK, PERSON, PENDING_ERA);
        const path = piiPath(STARK, PERSON);
        const miss = 'Not found: invitations/'
            + membershipNameOf(STARK, PERSON);
        await assertError(
            await send(db, 'GET', path, sarah), 404, miss,
        );
        await landMemberPiiRemoval(db, STARK, PERSON);
        await assertError(
            await send(db, 'GET', path, sarah), 404, miss,
        );
    }
});

Deno.test('a plain member\'s GET of a removed document is 410 on'
+ ' an accepted seat and on a removed one', async () => {
    for (const state of ['accepted', 'removed'] as const) {
        const { db, sarah } = await world();
        await seated(db, STARK, PERSON, state);
        await landMemberPii(db, STARK, PERSON, MEMBER_BODY);
        await landMemberPiiRemoval(db, STARK, PERSON);
        await assertError(
            await send(db, 'GET', piiPath(STARK, PERSON), sarah),
            410,
            'Gone: member_pii/' + membershipNameOf(STARK, PERSON),
        );
    }
});

Deno.test('a plain member\'s GET on a pending seat that holds no'
+ ' document is 404', async () => {
    const { db, sarah } = await world();
    await seated(db, STARK, PERSON, 'pending');
    await assertError(
        await send(db, 'GET', piiPath(STARK, PERSON), sarah),
        404,
        'Not found: invitations/' + membershipNameOf(STARK, PERSON),
    );
});

Deno.test('an organization admin\'s GET of a removed document is'
+ ' 410 on a seat that is not accepted', async () => {
    for (const state of ['declined', 'revoked', 'removed'] as const) {
        const { db, stark } = await world();
        await seated(db, STARK, PERSON, state);
        await landMemberPii(db, STARK, PERSON, PENDING_ERA);
        await landMemberPiiRemoval(db, STARK, PERSON);
        await assertError(
            await send(db, 'GET', piiPath(STARK, PERSON), stark),
            410,
            'Gone: member_pii/' + membershipNameOf(STARK, PERSON),
        );
    }
});

Deno.test('each refusal of a caller is the same whole answer'
+ ' whatever the document holds', async () => {
    const documents = ['live', 'removed', 'never written'] as const;
    const answers: WholeAnswer[][] = [];
    for (const document of documents) {
        const { db, stark, sarah } = await world();
        await seedSeat(db, WAYNE, WAYNE_MEMBER, 'member');
        for (const organization of [STARK, WAYNE]) {
            await seated(db, organization, PERSON, 'accepted');
            if (document === 'never written') continue;
            await landMemberPii(db, organization, PERSON, MEMBER_BODY);
            if (document === 'removed') {
                await landMemberPiiRemoval(db, organization, PERSON);
            }
        }
        const seatless = await reachableToken(OUTSIDER, []);
        const wayneMember = await organizationToken(
            WAYNE_MEMBER, WAYNE,
        );
        const path = piiPath(STARK, PERSON);
        const wayneName = membershipNameOf(WAYNE, PERSON);
        const foreign = '/organizations/' + STARK + '/invitations/'
            + wayneName + '/pii';
        const refusals: [typeof VERBS[number], string, string][] = [];
        for (const verb of VERBS) {
            refusals.push([verb, seatless, SEATLESS]);
            refusals.push([verb, wayneMember, PATH]);
        }
        const before = await ownerPairsOf(db);
        const whole: WholeAnswer[] = [];
        for (const [verb, token, error] of refusals) {
            const response = await sendVerb(db, verb, path, token);
            whole.push(await wholeAnswerOf(response.clone(), new Map()));
            await assertError(response, 403, error);
        }
        for (const verb of ['PUT', 'DELETE'] as const) {
            const response = await sendVerb(db, verb, path, sarah);
            whole.push(await wholeAnswerOf(response.clone(), new Map()));
            await assertError(response, 403, role(verb, path));
        }
        for (const verb of VERBS) {
            const response = await sendVerb(db, verb, foreign, stark);
            whole.push(await wholeAnswerOf(response.clone(), new Map()));
            await assertError(response, 403, half(wayneName));
        }
        assertEquals(await ownerPairsOf(db), before, document);
        answers.push(whole);
    }
    assertEquals(answers[1], answers[0]);
    assertEquals(answers[2], answers[0]);
});

Deno.test('an organization admin\'s DELETE on a declined or a'
+ ' revoked seat tells nothing of its person', async () => {
    const invited = 'newcomer@example.com';
    const account = 'accounts@example.com';
    for (const state of ['declined', 'revoked'] as const) {
        const { db, stark } = await world();
        const accountId = generateIdentifier();
        await seedPersonIdentity(db, accountId, {
            name: 'Ann Account', email: account, phone: '', bio: '',
        });
        await seedIdentityCredential(
            db, accountId, generateIdentifier(),
            {
                identity_id: accountId,
                kind: 'password',
                status: 'set',
                at: AT,
            },
            await testHashPassword('a passphrase of her own'),
        );
        const door = mailHandler(alwaysSent);
        for (const email of [invited, account]) {
            const answer = await door.handle(db, apiRequest({
                method: 'POST',
                path: '/organizations/' + STARK + '/invitations/',
                token: stark,
                body: { email, at: AT, expiresAt: EXPIRES_AT },
            }));
            await assertStatus(answer, 201);
        }
        await door.mail.supervisor.settled();
        const holders = (await deriveIdentityPiiRows(db)).filter(
            (row) => row.email === invited,
        );
        assertStrictEquals(holders.length, 0);
        const holder = await addressHolderOf(db, invited);
        assert(holder !== undefined, 'the invitation made a holder');
        assertStrictEquals(holder.source, 'member-pii');
        const invitedId = holder.id;
        const seats: readonly [Id, string][] = [
            [invitedId, invited],
            [accountId, account],
        ];
        for (const [id, email] of seats) {
            await landMembership(db, STARK, id, state, 'member', AT);
            assertEquals(
                await storedBody(db, membershipNameOf(STARK, id)),
                { ...PENDING_ERA, email },
            );
        }
        const before = await ownerPairsOf(db);
        for (const conditioned of [true, false]) {
            const whole: WholeAnswer[] = [];
            for (const [id, email] of seats) {
                const name = membershipNameOf(STARK, id);
                const head = await db.messagePairs.getHeadPair(
                    membershipProfilePathOf(name), PII_DOCUMENT_NAME,
                );
                if (head === null) throw new Error('no member PII');
                const response = await send(
                    db, 'DELETE', piiPath(STARK, id), stark, undefined,
                    conditioned ? { 'If-Match': tagOf(head) } : {},
                );
                whole.push(await wholeAnswerOf(
                    response.clone(),
                    new Map([[name, '<seat>'], [email, '<address>']]),
                ));
                await assertError(
                    response, 409, unremovableMemberPiiRefusal(state),
                );
            }
            assertEquals(whole[1], whole[0], state);
        }
        assertEquals(await ownerPairsOf(db), before, state);
    }
});

Deno.test('the organization\'s door answers 401 with no bearer and'
+ ' 400 for an id that does not parse', async () => {
    const { db, stark } = await world();
    await seated(db, STARK, PERSON, 'accepted');
    await landMemberPii(db, STARK, PERSON, MEMBER_BODY);
    const { result: unauthorized, calls } = await captureConsole(
        'warn',
        () => handleRequest(db, apiRequest({
            method: 'GET', path: piiPath(STARK, PERSON),
        })),
    );
    assertEquals(calls, [[
        'authentication failed', { reason: 'missing bearer token' },
    ]]);
    await assertError(unauthorized, 401, 'invalid_token');
    await assertError(
        await send(
            db, 'GET',
            '/organizations/' + STARK
                + '/invitations/not-a-membership-id/pii',
            stark,
        ),
        400,
        MALFORMED,
    );
});

Deno.test('a removed member\'s member PII stays readable, and a'
+ ' restore writes nothing', async () => {
    const { db, stark, sarah } = await world();
    await seated(db, STARK, PERSON, 'accepted');
    await landMemberPii(db, STARK, PERSON, MEMBER_BODY);
    const path = piiPath(STARK, PERSON);
    const name = membershipNameOf(STARK, PERSON);
    // A restore names the type the seat takes again.
    const moves: readonly Record<string, unknown>[] = [
        { state: 'removed', at: AT },
        { state: 'accepted', type: 'member', at: AT },
    ];
    for (const body of moves) {
        await assertStatus(
            await handleRequest(db, await invitationLatched(
                db,
                apiRequest({
                    method: 'PUT',
                    path: seatPath(STARK, PERSON),
                    token: stark,
                    body,
                }),
            )),
            200,
        );
        await assertServes(
            await send(db, 'GET', path, sarah), MEMBER_BODY,
        );
        assertStrictEquals(await slotPairCount(db, name), 1);
    }
});

Deno.test('erasing identity PII leaves every member PII as it was',
async () => {
    const { db, stark } = await world();
    await seated(db, STARK, PERSON, 'accepted');
    await seedIdentityPii(db, PERSON, {
        name: 'Ada King', email: 'ada.king@example.com',
        phone: '', bio: '',
    });
    await landMemberPii(db, STARK, PERSON, MEMBER_BODY);
    await assertStatus(
        await send(
            db, 'DELETE', '/identities/' + PERSON + '/pii',
            await organizationToken(PERSON, STARK),
        ),
        204,
    );
    await assertServes(
        await send(db, 'GET', piiPath(STARK, PERSON), stark),
        MEMBER_BODY,
    );
    assertStrictEquals(
        await slotPairCount(db, membershipNameOf(STARK, PERSON)), 1,
    );
});
