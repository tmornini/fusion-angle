import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import {
    addressHolderOf,
    memberPiiAddressesOf,
    memberPiiAddressOf,
} from '../api/address-holder.ts';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { DbAdapter } from '../api/db.ts';
import { identityPrefixFor } from '../api/derive-identity-spine.ts';
import {
    PII_DOCUMENT_NAME,
    runStateWrite,
} from '../api/message-pair.ts';
import {
    compareIdentifiers,
    generateIdentifier,
} from '../shared/identifier.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import {
    nowUtc,
    SYSTEM_MEMBER_ID,
    type Id,
    type InvitationState,
} from '../shared/types.ts';
import {
    seedIdentityDocument,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
    seedUnwrittenInvitee,
} from './membership-fixtures.ts';

// Who holds an address: the identity whose live identity PII
// holds it, else a person whose identity PII was never
// written whose seats' member PII hold it.

const AT = '2026-02-01T00:00:00.000000Z';
const ANN = 'ann@example.com';
const FIRST = 'first@example.com';
const SECOND = 'second@example.com';
const FREE = 'free@example.com';

async function freshDb(): Promise<DbAdapter> {
    const db = new BackedDbAdapter(
        new MemoryStorageBackend(), async () => {},
    );
    await db.postSchemaCreation();
    return db;
}

// The PII slot's DELETE, as a removal lands it.
async function removedPii(
    db: DbAdapter,
    identityId: Id,
): Promise<void> {
    const prefix = identityPrefixFor(identityId);
    const head = await db.messagePairs.getHead(
        prefix, PII_DOCUMENT_NAME,
    );
    if (head === null) throw new Error('no PII to remove');
    const answer = await runStateWrite(db, {
        kind: 'events',
        context: {
            operationId: generateIdentifier(),
            requestId: generateIdentifier(),
            requesterIdentityId: SYSTEM_MEMBER_ID,
            requestAt: nowUtc(),
            event: EVENT_FOR_NOBODY,
        },
        siblings: [{
            method: 'DELETE',
            path: prefix,
            name: PII_DOCUMENT_NAME,
            condition: { kind: 'in-order', head: head.id },
        }],
    });
    assertStrictEquals(answer.outcome, 'land');
}

// What `read` rejects with; a failure when it answers.
async function rejectionOf(
    read: () => Promise<unknown>,
): Promise<Error> {
    try {
        await read();
    } catch (error) {
        assert(error instanceof Error, 'an Error');
        return error;
    }
    throw new Error('the read answered');
}

// A person with no identity PII whose second seat, at
// another organization, holds `second`.
async function seatedTwice(
    db: DbAdapter,
    first: string,
    second: string,
): Promise<Id> {
    const id = await seedUnwrittenInvitee(
        db, generateIdentifier(), first, AT,
    );
    const other = generateIdentifier();
    await landMembership(db, other, id, 'pending', 'member', AT);
    await landMemberPii(db, other, id, {
        name: '', email: second, phone: '', bio: '',
    });
    return id;
}

Deno.test('an address is held first by the live identity PII that'
    + ' holds it', async () => {
    const db = await freshDb();
    const ann = generateIdentifier();
    await seedPersonIdentity(db, ann, {
        name: 'Ann', email: ANN, phone: '', bio: '',
    });
    await seedUnwrittenInvitee(db, generateIdentifier(), ANN, AT);
    assertEquals(
        await addressHolderOf(db, ANN),
        { id: ann, source: 'identity-pii' },
    );
});

// A door leaves such a person pending, or revoked by an
// organization admin. Declining and accepting are their own
// door, which needs a password, and a password writes their
// identity PII; a removal follows an acceptance. So the
// declined, accepted, and removed seats here are planted past
// the doors, and the holder reads every state alike.
Deno.test('a person with no identity PII holds their seat\'s address'
    + ' in every seat state', async () => {
    const db = await freshDb();
    const states: readonly InvitationState[] = [
        'pending', 'declined', 'revoked', 'accepted', 'removed',
    ];
    for (const state of states) {
        const organization = generateIdentifier();
        const email = state + '@example.com';
        const id = await seedUnwrittenInvitee(
            db, organization, email, AT,
        );
        if (state !== 'pending') {
            await landMembership(
                db, organization, id, state, 'member', AT,
            );
        }
        assertEquals(
            await addressHolderOf(db, email),
            { id, source: 'member-pii' },
            state,
        );
    }
});

Deno.test('a tombstone is not never written', async () => {
    const db = await freshDb();
    const ann = generateIdentifier();
    const organization = generateIdentifier();
    await seedPersonIdentity(db, ann, {
        name: 'Ann', email: ANN, phone: '', bio: '',
    });
    await landMembership(db, organization, ann, 'accepted', 'member', AT);
    await landMemberPii(db, organization, ann, {
        name: 'Ann', email: ANN, phone: '', bio: '',
    });
    assertEquals(
        await addressHolderOf(db, ANN),
        { id: ann, source: 'identity-pii' },
    );
    await removedPii(db, ann);
    assertStrictEquals(await addressHolderOf(db, ANN), undefined);
});

Deno.test('a free address, a removed seat document, and a service hold'
    + ' nothing', async () => {
    const db = await freshDb();
    assertStrictEquals(await addressHolderOf(db, FREE), undefined);
    const removedAt = generateIdentifier();
    const removed = await seedUnwrittenInvitee(db, removedAt, FIRST, AT);
    assertEquals(
        await addressHolderOf(db, FIRST),
        { id: removed, source: 'member-pii' },
    );
    await landMemberPiiRemoval(db, removedAt, removed);
    assertStrictEquals(await addressHolderOf(db, FIRST), undefined);
    const service = generateIdentifier();
    const serviceAt = generateIdentifier();
    await seedIdentityDocument(db, service, 'service');
    await landMembership(
        db, serviceAt, service, 'accepted', 'member', AT,
    );
    await landMemberPii(db, serviceAt, service, {
        name: '', email: SECOND, phone: '', bio: '',
    });
    assertStrictEquals(await addressHolderOf(db, SECOND), undefined);
});

Deno.test('one address across two seats is that address', async () => {
    const db = await freshDb();
    const id = await seatedTwice(db, FIRST, FIRST);
    assertEquals(await memberPiiAddressesOf(db, id), [FIRST]);
    assertStrictEquals(await memberPiiAddressOf(db, id), FIRST);
});

Deno.test('a seat whose member PII holds no address gives its person'
    + ' none', async () => {
    const db = await freshDb();
    const id = await seatedTwice(db, FIRST, '');
    assertEquals(await memberPiiAddressesOf(db, id), [FIRST]);
    assertStrictEquals(await memberPiiAddressOf(db, id), FIRST);
    assertEquals(
        await addressHolderOf(db, FIRST), { id, source: 'member-pii' },
    );
    const empty = await seedUnwrittenInvitee(
        db, generateIdentifier(), '', AT,
    );
    assertEquals(await memberPiiAddressesOf(db, empty), []);
    assertStrictEquals(await memberPiiAddressOf(db, empty), undefined);
});

Deno.test('of two people with no identity PII at one address, the'
    + ' first in id order holds it', async () => {
    const db = await freshDb();
    const people = [
        await seedUnwrittenInvitee(db, generateIdentifier(), FIRST, AT),
        await seedUnwrittenInvitee(db, generateIdentifier(), FIRST, AT),
    ].sort(compareIdentifiers);
    assertEquals(
        await addressHolderOf(db, FIRST),
        { id: people[0]!, source: 'member-pii' },
    );
});

// The most people seeded beside the faulted one before one id
// sorts on each side of it: a bound a run never meets.
const MOST_BESIDE = 64;

Deno.test('two addresses under a person with no identity PII are the'
    + ' store\'s fault', async () => {
    const db = await freshDb();
    const id = await seatedTwice(db, SECOND, FIRST);
    assertEquals(await memberPiiAddressesOf(db, id), [FIRST, SECOND]);
    const fault = 'identity ' + id + ' holds member PII of two addresses';
    for (const read of [
        () => addressHolderOf(db, FIRST),
        () => addressHolderOf(db, SECOND),
        () => memberPiiAddressOf(db, id),
    ]) {
        const { message } = await rejectionOf(read);
        assertStrictEquals(message, fault);
        for (const address of [FIRST, SECOND]) {
            assert(!message.includes(address), 'the fault names it');
        }
    }
    // A request that names neither the person nor either of
    // their addresses is answered as if the fault were not
    // there: a free address, and people beside the faulted one
    // until one sorts before it and one after, so the scan
    // stops short of the fault for one and passes it for the
    // other.
    assertStrictEquals(await addressHolderOf(db, FREE), undefined);
    const beside: (readonly [Id, string])[] = [];
    const sides = (): Set<number> => new Set(beside.map(
        ([other]) => Math.sign(compareIdentifiers(other, id)),
    ));
    while (sides().size < 2) {
        assert(beside.length < MOST_BESIDE, 'no id on each side');
        const email = 'beside-' + beside.length + '@example.com';
        const other = await seedUnwrittenInvitee(
            db, generateIdentifier(), email, AT,
        );
        beside.push([other, email]);
    }
    for (const [other, email] of beside) {
        assertEquals(
            await addressHolderOf(db, email),
            { id: other, source: 'member-pii' },
            other,
        );
    }
});
