import { assertEquals, assertStrictEquals } from
    '@std/assert';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { VisiblePair } from '../api/db.ts';
import {
    invitationsViewQueryOf,
    memberPiiServes,
    memberSeesState,
    membershipNameRefusal,
    membershipsViewQueryOf,
    viewQueryOf,
} from '../api/membership-gate.ts';
import {
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
} from '../api/message-pair.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
} from './membership-fixtures.ts';

const O = 'AjdvjuECVZEgZoFajaIEkg';
const I = 'XXZruirZyAOoRpNxaDnpSA';
const OTHER = 'zyGBRshxOnKHUfcyFRqowg';

Deno.test('a view with no query selects every state', () => {
    assertEquals(viewQueryOf(''), { kind: 'every' });
    assertEquals(viewQueryOf('?'), { kind: 'every' });
});

Deno.test('a view takes exactly one state of the five',
() => {
    for (const state of [
        'pending', 'accepted', 'declined', 'revoked',
        'removed',
    ] as const) {
        assertEquals(
            viewQueryOf('?state=' + state),
            { kind: 'state', state },
        );
    }
});

Deno.test('a repeated, unknown, or empty state, or any'
    + ' other parameter, is refused', () => {
    const parsers = [
        viewQueryOf,
        invitationsViewQueryOf,
        membershipsViewQueryOf,
    ];
    for (const search of [
        '?state=pending&state=accepted', '?state=deleted',
        '?state=', '?state', '?STATE=pending',
        '?state=pending&page=2', '?page=2',
    ]) {
        for (const parse of parsers) {
            assertStrictEquals(
                parse(search).kind, 'refused', search,
            );
        }
    }
});

Deno.test('invitations view defaults to pending', () => {
    assertEquals(
        invitationsViewQueryOf(''),
        { kind: 'state', state: 'pending' },
    );
});

Deno.test('invitations view names its alphabet on a'
    + ' foreign state', () => {
    const judged = invitationsViewQueryOf(
        '?state=accepted',
    );
    assertStrictEquals(judged.kind, 'refused');
    if (judged.kind === 'refused') {
        assertEquals(
            judged.error,
            'state must be one of pending, declined,'
                + ' revoked',
        );
    }
});

Deno.test('memberships view defaults to accepted', () => {
    assertEquals(
        membershipsViewQueryOf(''),
        { kind: 'state', state: 'accepted' },
    );
});

Deno.test('memberships view names its alphabet on a'
    + ' foreign state', () => {
    const judged = membershipsViewQueryOf(
        '?state=pending',
    );
    assertStrictEquals(judged.kind, 'refused');
    if (judged.kind === 'refused') {
        assertEquals(
            judged.error,
            'state must be one of accepted, removed',
        );
    }
});

Deno.test('a member reads accepted and removed only',
() => {
    for (const state of ['accepted', 'removed'] as const) {
        assertStrictEquals(
            memberSeesState(['member'], state), true,
        );
    }
    for (const state of [
        'pending', 'declined', 'revoked',
    ] as const) {
        assertStrictEquals(
            memberSeesState(['member'], state), false,
        );
    }
});

Deno.test('a membership name is the path\'s, foreign, or'
    + ' absent by nest', () => {
    const name = { organizationId: O, identityId: I };
    assertStrictEquals(
        membershipNameRefusal('organization', O, name),
        undefined,
    );
    assertStrictEquals(
        membershipNameRefusal('organization', OTHER, name),
        'foreign',
    );
    assertStrictEquals(
        membershipNameRefusal('identity', I, name),
        undefined,
    );
    assertStrictEquals(
        membershipNameRefusal('identity', OTHER, name),
        'absent',
    );
});

async function memberPiiHead(
    land: (db: BackedDbAdapter) => Promise<VisiblePair>,
): Promise<VisiblePair> {
    const db = new BackedDbAdapter(
        new MemoryStorageBackend(), async () => {},
    );
    await db.postSchemaCreation();
    await land(db);
    const head = await db.messagePairs.getHeadPair(
        membershipProfilePathOf(membershipNameOf(O, I)),
        PII_DOCUMENT_NAME,
    );
    if (head === null) throw new Error('the slot holds no pair');
    return head;
}

Deno.test('a pending-era member PII serves an organization admin'
    + ' alone', async () => {
    const head = await memberPiiHead((db) => landMemberPii(
        db, O, I,
        { name: '', email: 'a@example.com', phone: '', bio: '' },
    ));
    assertStrictEquals(memberPiiServes(head, true), true);
    assertStrictEquals(memberPiiServes(head, false), false);
});

Deno.test("a member's member PII serves every reader",
async () => {
    const head = await memberPiiHead((db) => landMemberPii(
        db, O, I,
        { name: 'Ada', email: '', phone: '', bio: '' },
    ));
    assertStrictEquals(memberPiiServes(head, true), true);
    assertStrictEquals(memberPiiServes(head, false), true);
});

Deno.test('a removed member PII serves every reader', async () => {
    const head = await memberPiiHead(async (db) => {
        await landMemberPii(
            db, O, I,
            { name: 'Ada', email: '', phone: '', bio: '' },
        );
        return await landMemberPiiRemoval(db, O, I);
    });
    assertStrictEquals(head.method, 'DELETE');
    assertStrictEquals(memberPiiServes(head, true), true);
    assertStrictEquals(memberPiiServes(head, false), true);
});
