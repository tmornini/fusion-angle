import {
    assertEquals,
    assertNotStrictEquals,
    assertRejects,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import {
    attemptFor,
    formWriteMessagePair,
    PII_DOCUMENT_NAME,
    runStateWrite,
    runWrite,
    type StateSibling,
    type WriteAnswer,
} from '../api/message-pair.ts';
import { CREDENTIAL_DETAIL_PATTERN } from
    '../api/family-registry.ts';
import { bodyOf } from '../api/derive-documents.ts';
import {
    credentialsPrefixFor,
    identityPrefixFor,
} from '../api/derive-identity-spine.ts';
import {
    judgePasswordTicket,
    mintPasswordTicket,
    PASSWORD_TICKETS_PATH,
    passwordTicketNameOf,
    passwordTicketSibling,
    type PasswordTicket,
    type TicketRefusal,
    type TicketVerdict,
} from '../api/password-tickets.ts';
import {
    accountExistsMessage,
    forgotLinkOf,
    forgotPasswordMessage,
    invitationMessage,
    invitationNoticeMessage,
    setPasswordLinkOf,
    signInLinkOf,
    signUpLinkOf,
    signUpMessage,
} from '../api/mail-messages.ts';
import { sha256Hex } from '../shared/digest.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import {
    nowUtc,
    SYSTEM_MEMBER_ID,
    ValidationError,
    type Id,
} from '../shared/types.ts';
import {
    seedIdentityCredential,
    seedIdentityDocument,
    seedIdentityPii,
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
    seedUnwrittenInvitee,
} from './membership-fixtures.ts';

// The set-password ticket: a document named by the sha256
// of its token, and the verdict a redemption reads. Spent,
// expired, and superseded are derived from the ledger; no
// flag is stored, and the token rests nowhere.

const EXPIRES_AT = '2027-01-01T00:00:00.000000Z';
const BEFORE_EXPIRY = '2026-12-31T23:59:59.999999Z';
const AFTER_EXPIRY = '2027-01-01T00:00:00.000001Z';
// 32 random bytes in unpadded base64url, and a sha256 in hex.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const NAME_SHAPE = /^[0-9a-f]{64}$/;

type Pii = {
    name: string; email: string; phone: string; bio: string;
};

function piiOf(email: string): Pii {
    return { name: 'Ann', email, phone: '555-0100', bio: 'ann' };
}

async function freshDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    return db;
}

// One sibling as its own statement, below every gate.
function stated(
    db: MemoryDbAdapter,
    sibling: StateSibling,
): Promise<WriteAnswer> {
    return runStateWrite(db, {
        kind: 'events',
        context: {
            operationId: generateIdentifier(),
            requestId: generateIdentifier(),
            requesterIdentityId: SYSTEM_MEMBER_ID,
            requestAt: nowUtc(),
            event: EVENT_FOR_NOBODY,
        },
        siblings: [sibling],
    });
}

async function landed(
    db: MemoryDbAdapter,
    sibling: StateSibling,
): Promise<void> {
    assertStrictEquals((await stated(db, sibling)).outcome, 'land');
}

async function seededPerson(db: MemoryDbAdapter): Promise<Id> {
    const identityId = generateIdentifier();
    await seedPersonIdentity(
        db, identityId, piiOf('ann@example.com'),
    );
    return identityId;
}

async function landedTicket(
    db: MemoryDbAdapter,
    identityId: Id,
): Promise<PasswordTicket> {
    const ticket = await mintPasswordTicket();
    await landed(db, passwordTicketSibling(
        ticket.name, identityId, EXPIRES_AT,
    ));
    return ticket;
}

async function headIdAt(
    db: MemoryDbAdapter,
    path: string,
    name: string,
): Promise<Id> {
    const head = await db.messagePairs.getHead(path, name);
    if (head === null) throw new Error('no head at ' + path);
    return head.id;
}

function deletionOf(
    path: string,
    name: string,
    head: Id,
): StateSibling {
    return {
        method: 'DELETE', path, name,
        condition: { kind: 'in-order', head },
    };
}

function judged(
    db: MemoryDbAdapter,
    ticket: PasswordTicket,
): Promise<TicketVerdict> {
    return judgePasswordTicket(db, ticket.name, BEFORE_EXPIRY);
}

// The whole of a refusal: its reason, and nothing a door
// could answer with.
function refused(reason: TicketRefusal): TicketVerdict {
    return { kind: 'refused', reason };
}

async function landedPassword(
    db: MemoryDbAdapter,
    identityId: Id,
    status: 'set' | 'revoked',
    at: string,
): Promise<void> {
    await seedIdentityCredential(
        db, identityId, generateIdentifier(),
        { identity_id: identityId, kind: 'password', status, at },
    );
}

Deno.test('a minted token is 32 random bytes in base64url,'
    + ' named by its sha256', async () => {
    const ticket = await mintPasswordTicket();
    const other = await mintPasswordTicket();
    assertStrictEquals(TOKEN_SHAPE.test(ticket.token), true);
    assertStrictEquals(NAME_SHAPE.test(ticket.name), true);
    assertStrictEquals(ticket.name, await sha256Hex(ticket.token));
    assertStrictEquals(
        await passwordTicketNameOf(ticket.token), ticket.name,
    );
    assertStrictEquals(ticket.token === other.token, false);
    assertNotStrictEquals(ticket.name, other.name);
});

Deno.test('a fresh ticket is live', async () => {
    const db = await freshDb();
    const identityId = await seededPerson(db);
    const ticket = await landedTicket(db, identityId);
    assertEquals(await judged(db, ticket), {
        kind: 'live',
        identityId,
        ticketHeadId: await headIdAt(
            db, PASSWORD_TICKETS_PATH, ticket.name,
        ),
        address: { source: 'identity-pii' },
    });
});

// The verdict reads the seat's member PII where no identity PII
// was ever written, and no seat's state: a revoked seat's
// address is the same address.
Deno.test('a ticket for a person with no identity PII is live with'
    + ' their seat\'s address', async () => {
    const db = await freshDb();
    const organizationId = generateIdentifier();
    const identityId = await seedUnwrittenInvitee(
        db, organizationId, 'ann@example.com', EXPIRES_AT,
    );
    const ticket = await landedTicket(db, identityId);
    const live: TicketVerdict = {
        kind: 'live',
        identityId,
        ticketHeadId: await headIdAt(
            db, PASSWORD_TICKETS_PATH, ticket.name,
        ),
        address: { source: 'member-pii', email: 'ann@example.com' },
    };
    assertEquals(await judged(db, ticket), live);
    await landMembership(
        db, organizationId, identityId, 'revoked', 'member', EXPIRES_AT,
    );
    assertEquals(await judged(db, ticket), live);
});

Deno.test('two addresses under a person with no identity PII throw'
    + ' at the verdict', async () => {
    const db = await freshDb();
    const identityId = await seedUnwrittenInvitee(
        db, generateIdentifier(), 'ann@example.com', EXPIRES_AT,
    );
    const other = generateIdentifier();
    await landMembership(
        db, other, identityId, 'pending', 'member', EXPIRES_AT,
    );
    await landMemberPii(db, other, identityId, {
        name: '', email: 'bo@example.com', phone: '', bio: '',
    });
    const ticket = await landedTicket(db, identityId);
    const fault = await assertRejects(() => judged(db, ticket), Error);
    assertStrictEquals(
        fault.message,
        'identity ' + identityId + ' holds member PII of two addresses',
    );
    assertStrictEquals(fault instanceof ValidationError, false);
    for (const address of ['ann@example.com', 'bo@example.com']) {
        assertStrictEquals(fault.message.includes(address), false);
    }
});

Deno.test('a name never written is unknown', async () => {
    const db = await freshDb();
    await landedTicket(db, await seededPerson(db));
    const stranger = await mintPasswordTicket();
    assertEquals(await judged(db, stranger), refused('unknown'));
});

Deno.test('a ticket is spent after a latched DELETE of its'
    + ' head', async () => {
    const db = await freshDb();
    const ticket = await landedTicket(db, await seededPerson(db));
    await landed(db, deletionOf(
        PASSWORD_TICKETS_PATH, ticket.name,
        await headIdAt(db, PASSWORD_TICKETS_PATH, ticket.name),
    ));
    assertEquals(await judged(db, ticket), refused('spent'));
});

// A name lands one ticket. A second cannot name another
// identity over the live head, and none revives a spent one.
Deno.test('a ticket\'s name lands once: not over its live'
    + ' head, not over its tombstone', async () => {
    const db = await freshDb();
    const identityId = await seededPerson(db);
    const ticket = await landedTicket(db, identityId);
    const live = await judged(db, ticket);
    const second = passwordTicketSibling(
        ticket.name, generateIdentifier(), AFTER_EXPIRY,
    );
    assertStrictEquals((await stated(db, second)).outcome, 'stale');
    assertEquals(await judged(db, ticket), live);
    await landed(db, deletionOf(
        PASSWORD_TICKETS_PATH, ticket.name,
        await headIdAt(db, PASSWORD_TICKETS_PATH, ticket.name),
    ));
    assertStrictEquals((await stated(db, second)).outcome, 'stale');
    assertEquals(await judged(db, ticket), refused('spent'));
});

Deno.test('a ticket is expired at its expires_at and after'
    + ' it, live one microsecond before', async () => {
    const db = await freshDb();
    const ticket = await landedTicket(db, await seededPerson(db));
    assertStrictEquals(
        (await judgePasswordTicket(
            db, ticket.name, BEFORE_EXPIRY,
        )).kind,
        'live',
    );
    assertEquals(
        await judgePasswordTicket(db, ticket.name, EXPIRES_AT),
        refused('expired'),
    );
    assertEquals(
        await judgePasswordTicket(db, ticket.name, AFTER_EXPIRY),
        refused('expired'),
    );
});

// Ledger order decides, never the body's `at`: the earlier
// credential is stamped 2999 and the later one 2000.
Deno.test('a password credential landed after the ticket'
    + ' supersedes it', async () => {
    const db = await freshDb();
    const identityId = await seededPerson(db);
    const ticket = await landedTicket(db, identityId);
    await landedPassword(
        db, identityId, 'set', '2000-01-01T00:00:00.000000Z',
    );
    assertEquals(await judged(db, ticket), refused('superseded'));
});

Deno.test('a revocation landed after the ticket supersedes'
    + ' it', async () => {
    const db = await freshDb();
    const identityId = await seededPerson(db);
    const ticket = await landedTicket(db, identityId);
    await landedPassword(db, identityId, 'revoked', nowUtc());
    assertEquals(await judged(db, ticket), refused('superseded'));
});

Deno.test('a ticket stays live over a credential landed'
    + ' before it, and over another identity\'s', async () => {
    const db = await freshDb();
    const identityId = await seededPerson(db);
    await landedPassword(
        db, identityId, 'set', '2999-01-01T00:00:00.000000Z',
    );
    const ticket = await landedTicket(db, identityId);
    await landedPassword(
        db, generateIdentifier(), 'set', nowUtc(),
    );
    assertStrictEquals((await judged(db, ticket)).kind, 'live');
});

Deno.test('a ticket for an identity with no live address is'
    + ' no-address', async () => {
    const db = await freshDb();
    const service = generateIdentifier();
    await seedServiceIdentity(db, service);
    await seedIdentityPii(db, service, piiOf('bot@example.com'));
    const undocumented = generateIdentifier();
    await seedIdentityPii(
        db, undocumented, piiOf('slot@example.com'),
    );
    // A person with no identity PII whose seats hold no
    // address: here, no seat at all.
    const unaddressed = generateIdentifier();
    await seedIdentityDocument(db, unaddressed, 'person');
    const removed = await seededPerson(db);
    await landed(db, deletionOf(
        identityPrefixFor(removed), PII_DOCUMENT_NAME,
        await headIdAt(
            db, identityPrefixFor(removed), PII_DOCUMENT_NAME,
        ),
    ));
    const blank = generateIdentifier();
    await seedPersonIdentity(db, blank, piiOf(''));
    // A person with no identity PII whose revoked seat's
    // address the operator removed.
    const seatOrganization = generateIdentifier();
    const erased = await seedUnwrittenInvitee(
        db, seatOrganization, 'erased@example.com', EXPIRES_AT,
    );
    await landMembership(
        db, seatOrganization, erased, 'revoked', 'member', EXPIRES_AT,
    );
    await landMemberPiiRemoval(db, seatOrganization, erased);
    for (const identityId of [
        service, undocumented, unaddressed, removed, blank, erased,
    ]) {
        const ticket = await landedTicket(db, identityId);
        assertEquals(
            await judged(db, ticket), refused('no-address'),
        );
    }
});

// No route deletes a credential, so a DELETE head is the
// store's fault. The derive's Error passes through the
// verdict untouched: a 500, never a refusal.
Deno.test('a non-PUT credential head throws', async () => {
    const db = await freshDb();
    const identityId = await seededPerson(db);
    const cid = generateIdentifier();
    await seedIdentityCredential(db, identityId, cid, {
        identity_id: identityId, kind: 'password',
        status: 'set', at: nowUtc(),
    });
    const ticket = await landedTicket(db, identityId);
    const deletion = await formWriteMessagePair({
        method: 'DELETE',
        pathname: credentialsPrefixFor(identityId) + cid,
        routePattern: CREDENTIAL_DETAIL_PATTERN,
        routeSegments: [
            'identities', ':id', 'credentials', ':cid',
        ],
        pathSegments: [
            'identities', identityId, 'credentials', cid,
        ],
        headerFields: [],
        body: undefined,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt: nowUtc(),
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: undefined,
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(db, attemptFor([deletion]), [deletion]);
    const fault = await assertRejects(
        () => judged(db, ticket), Error,
        'stored credential head is a DELETE: '
            + credentialsPrefixFor(identityId) + cid
            + ' (' + deletion.id + ')',
    );
    assertStrictEquals(fault instanceof ValidationError, false);
});

// A stored ticket the validator refuses is the store's
// fault too. A ValidationError would answer 400 with its
// words on the wire, so the fault is a plain Error.
Deno.test('a malformed stored ticket throws', async () => {
    const db = await freshDb();
    const identityId = await seededPerson(db);
    const malformed: Record<string, unknown>[] = [
        { identity_id: identityId },
        {
            identity_id: identityId, expires_at: EXPIRES_AT,
            email: 'ann@example.com',
        },
        {
            identity_id: identityId,
            expires_at: '2027-01-01T00:00:00Z',
        },
        { identity_id: 'ann', expires_at: EXPIRES_AT },
    ];
    for (const state of malformed) {
        const ticket = await mintPasswordTicket();
        await landed(db, {
            method: 'PUT',
            path: PASSWORD_TICKETS_PATH,
            name: ticket.name,
            state,
            condition: { kind: 'genesis', declarer: 'handler' },
        });
        const fault = await assertRejects(
            () => judged(db, ticket), Error,
            'stored password ticket is malformed: '
                + PASSWORD_TICKETS_PATH + ' ('
                + await headIdAt(
                    db, PASSWORD_TICKETS_PATH, ticket.name,
                ) + ')',
        );
        assertStrictEquals(
            fault instanceof ValidationError, false,
        );
        assertStrictEquals(fault.cause, undefined);
    }
});

Deno.test('the ticket\'s stored pair holds no token', async () => {
    const db = await freshDb();
    const identityId = await seededPerson(db);
    const ticket = await landedTicket(db, identityId);
    const rows = await ownerPairsOf(db);
    for (const row of rows) {
        for (const [column, value] of Object.entries(row)) {
            assertStrictEquals(
                String(value).includes(ticket.token), false,
                column + ' holds the token',
            );
        }
    }
    const stored = rows.filter(
        (row) => row.path === PASSWORD_TICKETS_PATH,
    );
    assertStrictEquals(stored.length, 1);
    const pair = stored[0]!;
    assertStrictEquals(pair.name, ticket.name);
    assertStrictEquals(pair.method, 'PUT');
    assertStrictEquals(pair.request, '');
    assertStrictEquals(pair.request_secrets, '');
    assertStrictEquals(pair.response_secrets, '');
    assertEquals(bodyOf(pair.response), {
        identity_id: identityId, expires_at: EXPIRES_AT,
    });
});

// A token handed over as the name would rest in a column
// fa_api reads. The former refuses it without repeating it.
Deno.test('a ticket is named by a sha256, never by its'
    + ' token', async () => {
    const ticket = await mintPasswordTicket();
    const identityId = generateIdentifier();
    const fault = assertThrows(
        () => passwordTicketSibling(
            ticket.token, identityId, EXPIRES_AT,
        ),
        Error,
    );
    assertStrictEquals(fault.message.includes(ticket.token), false);
    assertThrows(
        () => passwordTicketSibling(
            ticket.name.toUpperCase(), identityId, EXPIRES_AT,
        ),
        Error,
    );
    assertThrows(
        () => passwordTicketSibling(
            ticket.name, identityId, '2027-01-01T00:00:00Z',
        ),
        ValidationError,
    );
    assertThrows(
        () => passwordTicketSibling(
            ticket.name, 'ann', EXPIRES_AT,
        ),
        ValidationError,
    );
});

Deno.test('the link carries the token in the fragment', () => {
    assertStrictEquals(
        setPasswordLinkOf('https://fusionangle.com', 't', true),
        'https://fusionangle.com/auth/set-password.html'
            + '#token=t&name',
    );
    assertStrictEquals(
        setPasswordLinkOf('https://fusionangle.com', 't', false),
        'https://fusionangle.com/auth/set-password.html#token=t',
    );
});

// Each mail says what it is for, which chooses the stream
// it leaves on: a reset never shares a stream an
// invitation's pause would stop.
Deno.test('each mail states its purpose', () => {
    const to = 'ann@example.com';
    const link = signInLinkOf('https://fusionangle.com');
    assertEquals(
        [
            forgotPasswordMessage(to, link),
            invitationMessage(to, link),
            invitationNoticeMessage(to, link),
        ].map((message) => message.purpose),
        ['password-reset', 'invitation', 'invitation'],
    );
});

Deno.test('the sign-in link names the auth page', () => {
    assertStrictEquals(
        signInLinkOf('https://fusionangle.com'),
        'https://fusionangle.com/auth/',
    );
});

Deno.test('the sign-up links name the auth pages', () => {
    assertStrictEquals(
        signUpLinkOf('https://fusionangle.com', 't'),
        'https://fusionangle.com/auth/set-password.html'
            + '#sign-up=t',
    );
    assertStrictEquals(
        forgotLinkOf('https://fusionangle.com'),
        'https://fusionangle.com/auth/?mode=forgot',
    );
});

Deno.test('the sign-up mail says what it says', () => {
    assertEquals(signUpMessage('ann@example.com', 'LINK'), {
        to: 'ann@example.com',
        purpose: 'sign-up',
        subject: 'Finish signing up for Fusion Angle',
        text: 'Someone asked to sign up for Fusion Angle with'
            + ' this address.\n'
            + '\n'
            + 'To choose a password and name your organization,'
            + ' open this link within 24 hours:\n'
            + '\n'
            + 'LINK\n'
            + '\n'
            + 'If you did not ask, ignore this mail. Nothing is'
            + ' created unless the link is followed.\n',
    });
});

Deno.test('the account-exists mail says what it says', () => {
    assertEquals(
        accountExistsMessage('ann@example.com', 'IN', 'FORGOT'),
        {
            to: 'ann@example.com',
            purpose: 'sign-up',
            subject: 'You already have a Fusion Angle account',
            text: 'Someone asked to sign up for Fusion Angle with'
                + ' this address, which already has an'
                + ' account.\n'
                + '\n'
                + 'To sign in:\n'
                + '\n'
                + 'IN\n'
                + '\n'
                + 'To set a new password:\n'
                + '\n'
                + 'FORGOT\n'
                + '\n'
                + 'If you did not ask, ignore this mail. Nothing'
                + ' has changed.\n',
        },
    );
});
