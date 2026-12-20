import { assert, assertEquals, assertStrictEquals } from '@std/assert';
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
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import type { Id, InvitationState } from '../shared/types.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { pausedBeforeTransactions } from
    './fixtures/paused-before-transactions.ts';
import { apiRequest } from './http-fixtures.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
} from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// An invitation writes the seat's member PII, pending-era:
// the typed address and three empty keys, in order on
// whatever the slot holds, a genesis where it holds no pair,
// and skipped where it repeats that head.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
// fixtureRoles makes this id the organization admin.
const TONY = 'XXZruirZyAOoRpNxaDnpSA';
const PERSON = generateIdentifier();
const PERSON_EMAIL = 'person@example.com';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';
const AT = '2026-02-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
const NAME = membershipNameOf(STARK, PERSON);
const SLOT = membershipProfilePathOf(NAME);
const PENDING_ERA = {
    name: '', email: PERSON_EMAIL, phone: '', bio: '',
};
const KEPT = {
    name: 'Kept Name',
    email: 'kept@example.com',
    phone: '+1 555 0100',
    bio: 'Kept.',
};

type World = {
    readonly db: BackedDbAdapter;
    readonly token: string;
};

async function world(): Promise<World> {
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
        name: 'Person', email: PERSON_EMAIL, phone: '', bio: '',
    });
    return { db, token: await organizationToken(TONY, STARK) };
}

// The organization admin invites PERSON_EMAIL through `db`.
async function invited(
    fx: World,
    db: DbAdapter,
): Promise<Response> {
    const door = mailHandler(alwaysSent);
    const answer = await door.handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + STARK + '/invitations/',
        token: fx.token,
        body: { email: PERSON_EMAIL, at: AT, expiresAt: EXPIRES_AT },
    }));
    await answer.body?.cancel();
    await door.mail.supervisor.settled();
    return answer;
}

async function slotHead(db: DbAdapter): Promise<VisiblePair> {
    const head = await db.messagePairs.getHeadPair(
        SLOT, PII_DOCUMENT_NAME,
    );
    if (head === null) throw new Error('the slot holds no pair');
    return head;
}

async function slotHistory(db: DbAdapter): Promise<VisiblePair[]> {
    return db.messagePairs.getDocumentHistory(SLOT, PII_DOCUMENT_NAME);
}

async function seatHead(db: DbAdapter): Promise<VisiblePair> {
    const head = await db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, NAME,
    );
    if (head === null) throw new Error('no seat');
    return head;
}

Deno.test('an invitation of an account lands the pending-era'
    + ' member PII', async () => {
    const fx = await world();
    const answer = await invited(fx, fx.db);
    assertStrictEquals(answer.status, 201);
    const head = await slotHead(fx.db);
    assertStrictEquals(head.method, 'PUT');
    assertEquals(bodyOf(head.response), PENDING_ERA);
    assertStrictEquals(
        head.operation_id, (await seatHead(fx.db)).operation_id,
    );
});

Deno.test('a removed member invited again holds the pending-era'
    + ' document over the kept one', async () => {
    const fx = await world();
    await landMembership(
        fx.db, STARK, PERSON, 'removed', 'member', SEATED_AT,
    );
    const kept = await landMemberPii(fx.db, STARK, PERSON, KEPT);
    const keptRow = (await ownerPairsOf(fx.db))
        .find((row) => row.id === kept.id);
    assert(keptRow !== undefined, 'the kept pair is stored');
    const answer = await invited(fx, fx.db);
    assertStrictEquals(answer.status, 201);
    const head = await slotHead(fx.db);
    assertStrictEquals(head.method, 'PUT');
    assertEquals(bodyOf(head.response), PENDING_ERA);
    assertStrictEquals(head.supersedes, kept.id);
    assertEquals(
        (await ownerPairsOf(fx.db)).find((row) => row.id === kept.id),
        keptRow,
    );
    assertEquals(
        (await slotHistory(fx.db)).map((pair) => pair.id),
        [kept.id, head.id],
    );
});

Deno.test('an invitee invited again after a revocation keeps the'
    + ' pending-era head', async () => {
    const ended: readonly InvitationState[] = ['revoked', 'declined'];
    for (const state of ended) {
        const fx = await world();
        await landMembership(
            fx.db, STARK, PERSON, state, 'member', SEATED_AT,
        );
        const before = await landMemberPii(
            fx.db, STARK, PERSON, PENDING_ERA,
        );
        const answer = await invited(fx, fx.db);
        assertStrictEquals(answer.status, 201, state);
        assertStrictEquals((await slotHead(fx.db)).id, before.id, state);
        assertStrictEquals((await slotHistory(fx.db)).length, 1, state);
        assertStrictEquals(
            bodyOf((await seatHead(fx.db)).response)['state'],
            'pending',
            state,
        );
    }
});

Deno.test('an invitation over a removed member PII lands in order'
    + ' on the tombstone', async () => {
    const fx = await world();
    await landMembership(
        fx.db, STARK, PERSON, 'removed', 'member', SEATED_AT,
    );
    await landMemberPii(fx.db, STARK, PERSON, KEPT);
    const tombstone = await landMemberPiiRemoval(fx.db, STARK, PERSON);
    const answer = await invited(fx, fx.db);
    assertStrictEquals(answer.status, 201);
    const head = await slotHead(fx.db);
    assertStrictEquals(head.method, 'PUT');
    assertEquals(bodyOf(head.response), PENDING_ERA);
    assertStrictEquals(head.supersedes, tombstone.id);
});

Deno.test('a pending invitation sent again writes no member PII',
async () => {
    const fx = await world();
    const first = await invited(fx, fx.db);
    const second = await invited(fx, fx.db);
    assertStrictEquals(first.status, 201);
    assertStrictEquals(second.status, 200);
    assertStrictEquals((await slotHistory(fx.db)).length, 1);
});

Deno.test('an invitation whose member PII head moved starts again',
async () => {
    const fx = await world();
    await landMembership(
        fx.db, STARK, PERSON, 'removed', 'member', SEATED_AT,
    );
    await landMemberPii(fx.db, STARK, PERSON, KEPT);
    let ran = false;
    let tombstone: Id | undefined;
    const raced = pausedBeforeTransactions(fx.db, [
        () => landMemberPiiRemoval(fx.db, STARK, PERSON).then(
            (pair) => {
                ran = true;
                tombstone = pair.id;
            },
        ),
    ]);
    const answer = await invited(fx, raced);
    assertStrictEquals(answer.status, 201);
    assert(ran, 'the between ran');
    const head = await slotHead(fx.db);
    assertStrictEquals(head.method, 'PUT');
    assertEquals(bodyOf(head.response), PENDING_ERA);
    assertStrictEquals(head.supersedes, tombstone);
});
