import {
    assert,
    assertEquals,
    assertMatch,
    assertNotStrictEquals,
    assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { basicAuthorization } from '../api/authentication.ts';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { DbAdapter } from '../api/db.ts';
import { bodyOf } from '../api/derive-documents.ts';
import {
    credentialsPrefixFor,
    identityPrefixFor,
} from '../api/derive-identity-spine.ts';
import {
    deliveriesPathOf,
    EVERY_YOUNG_ORGANIZATION,
} from '../api/invitations-domain.ts';
import {
    MAIL_SENDER_THREW,
    NO_MAIL,
    ORGANIZATION_MAIL_LIMIT,
    RESEND_MAIL_LIMIT,
    YOUNG_ORGANIZATION_MAIL_LIMIT,
    YOUNG_TOTAL_MAIL_LIMIT,
    type Mail,
    type MailCounter,
    type MailMessage,
    type MailOutcome,
} from '../api/mail.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import {
    getSentInvitations,
    postInvitationDelivery,
} from '../client/index.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import {
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
    runStateWrite,
    type StateSibling,
} from '../api/message-pair.ts';
import {
    PASSWORD_TICKETS_PATH,
    passwordTicketNameOf,
} from '../api/password-tickets.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import {
    EVENT_FOR_NOBODY,
    notificationEventFromWire,
    type NotificationEvent,
} from '../shared/notifications.ts';
import {
    nowUtc,
    SECONDS_PER_DAY,
    SYSTEM_MEMBER_ID,
    type Id,
    type InvitationDelivery,
    type MembershipEntity,
    type MembershipReadEntity,
    type MessagePairEntity,
} from '../shared/types.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    MAIL_TEST_ORIGIN,
    mailHandler,
} from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import {
    wholeAnswerOf,
    type WholeAnswer,
} from './fixtures/whole-answer.ts';
import {
    apiRequest,
    deliveryEventsOf,
    invitationLatched,
} from './http-fixtures.ts';
import {
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import { inPageMailClient } from './in-page-facade.ts';
import {
    ACCEPT_PII,
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
    seedUnwrittenInvitee,
} from './membership-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';
import {
    putOrganizationDocument,
    seedSeat,
} from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// Resend. An organization admin asks that a pending
// invitation's mail go again. A person with no password to
// sign in with gets a new set-password link, and every link
// mailed before stays good until it expires; a person with
// one gets the sign-in notice again. Either way the outcome
// lands as a delivery event, which the answer is, and which
// becomes the invitation's latest delivery. Nothing the
// organization admin is answered says which mail went.

const AUTHORIZE = '/authentication/authorize';
const IDENTITIES = '/identities/';
const SET_PASSWORD_LINK = MAIL_TEST_ORIGIN
    + '/auth/set-password.html#token=';
const SIGN_IN_LINK = MAIL_TEST_ORIGIN + '/auth/';
// A link's token: 32 random bytes in unpadded base64url.
const LINK_TOKEN = /#token=([A-Za-z0-9_-]{43})(&name)?$/;
const IDENTIFIER = /^[A-Za-z0-9_-]{22}$/;
const API_ORIGIN = 'http://localhost';
const CLIENT = 'web-app';
const VERIFIER = 'pkce-verifier-invitation-resend';
const CHALLENGE = {
    code_challenge: bytesToBase64Url(await sha256Bytes(VERIFIER)),
    code_challenge_method: 'S256',
};
// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';
const AT = '2026-02-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
const EXPIRED_AT = '2026-02-02T00:00:00.000000Z';
// The longest an invitation's ticket lives.
const TICKET_CAP_SECONDS = 14 * SECONDS_PER_DAY;
const TOO_MANY = 'too many resends of that invitation';
const ORGANIZATION_TOO_MANY =
    'too many invitation mails from this organization today';
const YOUNG_UNAVAILABLE = 'new organizations cannot send'
    + ' invitations right now, try again later';
const YOUNG_CAP_LOGGED = 'young organizations mail cap reached';

const NEW = 'new@example.com';
const ANN = 'ann@example.com';
const BEA = 'bea@example.com';
const PASSWORD = 'a passphrase of her own';

const SENT: MailOutcome = { kind: 'sent' };

type Pii = {
    name: string; email: string; phone: string; bio: string;
};

function piiOf(name: string, email: string): Pii {
    return { name, email, phone: '', bio: '' };
}

// An organization, and its organization admin's token.
type Place = {
    readonly organization: Id;
    readonly token: string;
};

type World = Place & {
    readonly db: BackedDbAdapter;
    readonly backend: MemoryStorageBackend;
    // Every notification the adapter posted, in order.
    readonly bells: NotificationEvent[];
};

async function placeIn(db: DbAdapter): Promise<Place> {
    const organization = generateIdentifier();
    await seedSeat(db, organization, ADMIN, 'admin', SEATED_AT);
    return {
        organization,
        token: await organizationToken(ADMIN, organization),
    };
}

// An organization a sign-up made a moment ago: its
// document's first row was asked for by its organization
// admin, a person, and not by the system identity.
async function youngPlaceIn(db: DbAdapter): Promise<Place> {
    const organization = generateIdentifier();
    await putOrganizationDocument(
        db, organization, 'Signed up ' + organization, ADMIN, nowUtc(),
    );
    await seedSeat(db, organization, ADMIN, 'admin', SEATED_AT);
    return {
        organization,
        token: await organizationToken(ADMIN, organization),
    };
}

async function world(): Promise<World> {
    const backend = new MemoryStorageBackend();
    const bells: NotificationEvent[] = [];
    const db = new BackedDbAdapter(backend, async () => {});
    // What the backend's bell rings, each commit's payload
    // read back as the event it names.
    await backend.subscribeBell({
        ring: (payload) => {
            bells.push(notificationEventFromWire(JSON.parse(payload)));
        },
        lost: () => {
            throw new Error('the memory bell is never lost');
        },
    });
    await db.postSchemaCreation();
    await seedPersonIdentity(
        db, ADMIN, piiOf('Admin', 'admin@example.com'),
    );
    return { db, backend, bells, ...(await placeIn(db)) };
}

async function personHolding(
    db: DbAdapter,
    name: string,
    email: string,
): Promise<Id> {
    const id = generateIdentifier();
    await seedPersonIdentity(db, id, piiOf(name, email));
    return id;
}

// A password credential of `status`, with a verifier; its id.
async function withCredential(
    db: DbAdapter,
    identityId: Id,
    status: 'set' | 'revoked',
): Promise<Id> {
    const cid = generateIdentifier();
    await seedIdentityCredential(
        db, identityId, cid, {
            identity_id: identityId,
            kind: 'password',
            status,
            at: nowUtc(),
        },
        await testHashPassword('an old password'),
    );
    return cid;
}

// One sibling landed below the gate, by the system identity.
async function landedBelowTheGate(
    db: DbAdapter,
    sibling: StateSibling,
): Promise<void> {
    const answer = await runStateWrite(db, {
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
    assertStrictEquals(answer.outcome, 'land');
}

async function piiHeadOf(db: DbAdapter, identityId: Id): Promise<Id> {
    const head = await db.messagePairs.getHead(
        identityPrefixFor(identityId), PII_DOCUMENT_NAME,
    );
    if (head === null) throw new Error('no PII head');
    return head.id;
}

// The PII slot's DELETE, as a removal lands it.
async function removedPii(db: DbAdapter, identityId: Id): Promise<void> {
    await landedBelowTheGate(db, {
        method: 'DELETE',
        path: identityPrefixFor(identityId),
        name: PII_DOCUMENT_NAME,
        condition: {
            kind: 'in-order', head: await piiHeadOf(db, identityId),
        },
    });
}

// The PII slot holding the no-address value, which no door
// writes over an address.
async function blankedPii(db: DbAdapter, identityId: Id): Promise<void> {
    await landedBelowTheGate(db, {
        method: 'PUT',
        path: identityPrefixFor(identityId),
        name: PII_DOCUMENT_NAME,
        state: piiOf('', ''),
        condition: {
            kind: 'in-order', head: await piiHeadOf(db, identityId),
        },
    });
}

// A credential's DELETE, which no door lands.
async function deletedCredential(
    db: DbAdapter,
    identityId: Id,
    cid: Id,
): Promise<void> {
    const prefix = credentialsPrefixFor(identityId);
    const head = await db.messagePairs.getHead(prefix, cid);
    if (head === null) throw new Error('no credential head');
    await landedBelowTheGate(db, {
        method: 'DELETE',
        path: prefix,
        name: cid,
        condition: { kind: 'in-order', head: head.id },
    });
}

function invitationRequest(
    place: Place,
    email: string,
    expiresAt: string,
): Request {
    return apiRequest({
        method: 'POST',
        path: '/organizations/' + place.organization
            + '/invitations/',
        token: place.token,
        body: { email, at: AT, expiresAt },
    });
}

type Door = ReturnType<typeof mailHandler>;

// A fresh invitation of `email`, sent through `door`.
async function invited(
    db: DbAdapter,
    door: Door,
    place: Place,
    email: string,
    expiresAt: string,
): Promise<MembershipEntity> {
    const answer = await door.handle(
        db, invitationRequest(place, email, expiresAt),
    );
    assertStrictEquals(answer.status, 201, email);
    const membership = await answer.json() as MembershipEntity;
    await door.mail.supervisor.settled();
    return membership;
}

function resendPath(place: Place, name: string): string {
    return '/organizations/' + place.organization
        + '/invitations/' + name + '/deliveries/';
}

// A Resend whose If-Match lists `tags`, none when empty.
function resendRequest(
    place: Place,
    name: string,
    tags: readonly string[],
    body: unknown,
): Request {
    return apiRequest({
        method: 'POST',
        path: resendPath(place, name),
        token: place.token,
        body,
        headers: tags.length === 0
            ? {}
            : {
                'If-Match': tags.map((tag) => '"' + tag + '"')
                    .join(', '),
            },
    });
}

async function invitationHeadOf(
    db: DbAdapter,
    name: string,
): Promise<Id> {
    const head = await db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, name,
    );
    if (head === null) throw new Error('no invitation ' + name);
    return head.id;
}

// A Resend latched on the invitation's head as it stands.
async function resendOf(
    db: DbAdapter,
    place: Place,
    name: string,
): Promise<Request> {
    return resendRequest(
        place, name, [await invitationHeadOf(db, name)], { at: AT },
    );
}

async function resent(
    db: DbAdapter,
    door: Door,
    place: Place,
    name: string,
): Promise<Response> {
    const answer = await door.handle(
        db, await resendOf(db, place, name),
    );
    await door.mail.supervisor.settled();
    return answer;
}

// The organization admin's revocation of a pending
// invitation.
async function revoked(
    fx: World,
    place: Place,
    name: string,
): Promise<void> {
    const answer = await handleRequest(
        fx.db,
        await invitationLatched(fx.db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + place.organization
                + '/invitations/' + name,
            token: place.token,
            body: { state: 'revoked', at: nowUtc() },
        })),
    );
    assertStrictEquals(answer.status, 200);
    await answer.body?.cancel();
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

type Document = Pick<MessagePairEntity, 'method' | 'path' | 'name'>;

function inOrder(texts: readonly string[]): string[] {
    return [...texts].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}

// Each row's verb and document, in one order.
function shapesOf(rows: readonly Document[]): string[] {
    return inOrder(rows.map(
        (row) => row.method + ' ' + row.path + row.name,
    ));
}

function rowAt(
    rows: readonly MessagePairEntity[],
    path: string,
): MessagePairEntity {
    const found = rows.filter((row) => row.path === path);
    assertStrictEquals(found.length, 1, 'one row at ' + path);
    return found[0]!;
}

// Every stored pair under the ticket path.
async function ticketsOf(
    db: BackedDbAdapter,
): Promise<MessagePairEntity[]> {
    return (await ownerPairsOf(db)).filter(
        (row) => row.path === PASSWORD_TICKETS_PATH,
    );
}

// The one link a mail holds.
function linkOf(message: MailMessage): string {
    const links = message.text.split(/\s+/).filter(
        (word) => word.startsWith(MAIL_TEST_ORIGIN),
    );
    assertStrictEquals(links.length, 1, 'the mail holds one link');
    return links[0]!;
}

function tokenOf(message: MailMessage): string {
    const link = linkOf(message);
    assert(link.startsWith(SET_PASSWORD_LINK), 'a set-password link');
    const match = LINK_TOKEN.exec(link);
    if (match === null || match[1] === undefined) {
        throw new Error('no token in the link');
    }
    return match[1];
}

// How many more Resends the counter admits for the
// invitation. Asking spends them, so a test asks last.
function resendsLeft(mail: Mail, name: string): number {
    let left = 0;
    while (
        left <= RESEND_MAIL_LIMIT
        && mail.caps.resend.admits(name)
    ) {
        left += 1;
    }
    return left;
}

// Every argument of every captured line, as one text each.
function textsOf(calls: readonly unknown[][]): string[] {
    return calls.flat().map((argument) => Deno.inspect(argument, {
        depth: Infinity,
        iterableLimit: Infinity,
        strAbbreviateSize: Infinity,
    }));
}

// Runs `body` with console.info, warn, and error captured.
async function logged<T>(
    body: () => Promise<T>,
): Promise<{ result: T; lines: unknown[][] }> {
    const { calls: errors, result: inner } = await captureConsole(
        'error', () => captureConsole(
            'warn', () => captureConsole('info', body),
        ),
    );
    return {
        result: inner.result.result,
        lines: [...inner.result.calls, ...inner.calls, ...errors],
    };
}

// `db`, noting the path of every pair read through it or
// through a read transaction's view of it.
function notingReads(db: DbAdapter, paths: string[]): DbAdapter {
    const pairs = new Proxy(db.messagePairs, {
        get(target, key) {
            const value: unknown = Reflect.get(target, key, target);
            if (typeof value !== 'function') return value;
            return (...args: unknown[]): unknown => {
                if (typeof args[0] === 'string') paths.push(args[0]);
                return Reflect.apply(value, target, args);
            };
        },
    });
    return new Proxy(db, {
        get(target, key) {
            if (key === 'messagePairs') return pairs;
            if (key === 'readTransaction') {
                return <R>(
                    fn: (view: DbAdapter) => Promise<R>,
                ): Promise<R> => target.readTransaction(
                    (view) => fn(notingReads(view, paths)),
                );
            }
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

// Waits out the millisecond the clock reads now, so what
// lands next is stamped after what landed before: two
// events stamped alike order by their random ids.
async function nextMillisecond(): Promise<void> {
    const now = Date.now();
    while (Date.now() <= now) {
        await new Promise((resolve) => setTimeout(resolve, 1));
    }
}

// The event a 201 names in its Location: its id alone, a
// relative reference that resolves against the Resend's own
// target, as every created answer's does.
function eventNameOf(answer: Response): string {
    const location = answer.headers.get('location');
    assert(location !== null, 'the answer names its event');
    assertMatch(location, IDENTIFIER);
    return location;
}

// What the organization admin reads of the invitation.
async function invitationRead(
    db: DbAdapter,
    door: Door,
    place: Place,
    name: string,
): Promise<MembershipReadEntity> {
    const answer = await door.handle(db, apiRequest({
        method: 'GET',
        path: '/organizations/' + place.organization
            + '/invitations/' + name,
        token: place.token,
    }));
    assertStrictEquals(answer.status, 200);
    return await answer.json() as MembershipReadEntity;
}

function setPasswordWith(token: string, name: string): Request {
    return apiRequest({
        method: 'POST',
        path: AUTHORIZE,
        headers: {
            authorization: basicAuthorization(token, PASSWORD),
        },
        body: {
            method: 'set-password',
            client_id: CLIENT,
            ...CHALLENGE,
            name,
        },
    });
}

Deno.test('Resend to a new address mints a ticket and lands an'
    + ' event', async () => {
    const fx = await world();
    // The invitation's own mail is refused; the Resend's goes.
    let sends = 0;
    const door = mailHandler((): MailOutcome =>
        sends++ === 0 ? { kind: 'refused', reason: 'test' } : SENT
    );
    const membership = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    const identityId = membership.identity_id;
    const name = membership.id;
    const first = tokenOf(door.sender.messages[0]!);
    await nextMillisecond();
    const request = await resendOf(fx.db, fx, name);
    const statements = fx.backend.statementExecutions();
    const rung = fx.bells.length;
    const before = nowUtc();
    const { result: answer, lines } = await logged(
        () => door.handle(fx.db, request),
    );
    const after = nowUtc();
    assertStrictEquals(answer.status, 201);
    const eventName = eventNameOf(answer);
    // Under the API nest it names the event in the Resend's
    // own collection.
    const nest = API_ORIGIN + '/api' + resendPath(fx, name);
    assertStrictEquals(
        new URL(eventName, nest).href, nest + eventName,
    );
    const delivered = await answer.json() as Record<
        string, unknown
    >;
    assertEquals(Object.keys(delivered).sort(), ['at', 'outcome']);
    assertStrictEquals(delivered['outcome'], 'sent');
    const at = delivered['at'];
    assert(typeof at === 'string' && before <= at && at <= after);
    // The mail: a second, to the address, a new set-password
    // link that asks for a name.
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 2);
    const message = door.sender.messages[1]!;
    assertStrictEquals(message.to, NEW);
    assert(linkOf(message).endsWith('&name'));
    const token = tokenOf(message);
    assertNotStrictEquals(token, first);
    const ticketName = await passwordTicketNameOf(token);
    // Two statements: the ticket, then the request and its
    // event, under one operation.
    const rows = await landedBy(fx.db, answer);
    assertEquals(shapesOf(rows), shapesOf([
        { method: 'POST', path: MEMBERSHIPS_PATH + name + '/',
            name: 'deliveries' },
        { method: 'PUT', path: PASSWORD_TICKETS_PATH,
            name: ticketName },
        { method: 'PUT', path: deliveriesPathOf(name),
            name: eventName },
    ]));
    assertStrictEquals(
        fx.backend.statementExecutions() - statements, 2,
    );
    assertStrictEquals(
        new Set(rows.map((row) => row.operation_id)).size, 1,
    );
    assertEquals(
        [...new Set(rows.map((row) => row.requester_identity_id))],
        [ADMIN],
    );
    assertEquals(
        bodyOf(rowAt(rows, PASSWORD_TICKETS_PATH).response),
        {
            identity_id: identityId,
            expires_at: addUtcSeconds(at, TICKET_CAP_SECONDS),
        },
    );
    const event = rowAt(rows, deliveriesPathOf(name));
    assertStrictEquals(
        answer.headers.get('etag'), '"' + event.id + '"',
    );
    assertEquals(bodyOf(event.response), delivered);
    for (const secret of [NEW, token, ticketName]) {
        for (const column of [
            event.request, event.request_secrets,
            event.response, event.response_secrets,
        ]) {
            assert(!column.includes(secret), 'the event holds more');
        }
    }
    // The tokens are at rest nowhere: their digests name the
    // tickets, and that is all the ledger keeps of them.
    assertEquals(
        inOrder((await ticketsOf(fx.db)).map((row) => row.name)),
        inOrder([await passwordTicketNameOf(first), ticketName]),
    );
    for (const row of await ownerPairsOf(fx.db)) {
        for (const column of [
            row.path, row.name, row.request, row.request_secrets,
            row.response, row.response_secrets,
        ]) {
            for (const secret of [first, token]) {
                assert(!column.includes(secret), 'a row holds a token');
            }
        }
    }
    // The event is the latest delivery the organization admin
    // reads.
    const events: InvitationDelivery[] = await deliveryEventsOf(
        fx.db, name,
    );
    assertEquals(events.map((each) => each.outcome), ['refused', 'sent']);
    assertEquals(events.at(-1), delivered);
    assertEquals(
        (await invitationRead(fx.db, door, fx, name)).latest_delivery,
        delivered,
    );
    // The ticket's statement names nobody; the delivery
    // event's rings the membership's organization, its
    // invitee, and the actor.
    const ring: NotificationEvent = {
        kind: 'scoped',
        organizationIds: [fx.organization],
        identityIds: [identityId, ADMIN],
    };
    assertEquals(fx.bells.slice(rung), [EVENT_FOR_NOBODY, ring]);
    assertEquals(lines, []);
    // The first link still sets a password.
    const { result: redeemed } = await logged(
        () => door.handle(fx.db, setPasswordWith(first, 'Ann Lee')),
    );
    assertStrictEquals(redeemed.status, 200);
    await redeemed.body?.cancel();
});

Deno.test('Resend to an identity with a password sends a notice'
    + ' and mints none', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    const { id: name } = await invited(
        fx.db, door, fx, ANN, EXPIRES_AT,
    );
    const statements = fx.backend.statementExecutions();
    const { result: answer, lines } = await logged(
        () => resent(fx.db, door, fx, name),
    );
    assertStrictEquals(answer.status, 201);
    const eventName = eventNameOf(answer);
    const delivered = await answer.json() as Record<string, unknown>;
    assertStrictEquals(delivered['outcome'], 'sent');
    assertEquals(
        door.sender.messages.map((message) => [
            message.to, linkOf(message),
        ]),
        [[ANN, SIGN_IN_LINK], [ANN, SIGN_IN_LINK]],
    );
    assertEquals(await ticketsOf(fx.db), []);
    assertEquals(shapesOf(await landedBy(fx.db, answer)), shapesOf([
        { method: 'POST', path: MEMBERSHIPS_PATH + name + '/',
            name: 'deliveries' },
        { method: 'PUT', path: deliveriesPathOf(name),
            name: eventName },
    ]));
    assertStrictEquals(
        fx.backend.statementExecutions() - statements, 1,
    );
    assertEquals(lines, []);
});

// No password to sign in with: a latest password head
// revoked is none.
Deno.test('Resend to an identity whose password is revoked mints'
    + ' a ticket', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const bea = await personHolding(fx.db, 'Bea', BEA);
    await withCredential(fx.db, bea, 'revoked');
    const { id: name } = await invited(
        fx.db, door, fx, BEA, EXPIRES_AT,
    );
    const answer = await resent(fx.db, door, fx, name);
    assertStrictEquals(answer.status, 201);
    const { at } = await answer.json() as InvitationDelivery;
    const message = door.sender.messages[1]!;
    assertStrictEquals(message.to, BEA);
    assert(!linkOf(message).endsWith('&name'), 'Bea has a name');
    const ticket = rowAt(
        await landedBy(fx.db, answer), PASSWORD_TICKETS_PATH,
    );
    assertStrictEquals(
        ticket.name, await passwordTicketNameOf(tokenOf(message)),
    );
    assertEquals(
        bodyOf(ticket.response),
        {
            identity_id: bea,
            expires_at: addUtcSeconds(at, TICKET_CAP_SECONDS),
        },
    );
});

// Resend's ticket lives at most fourteen days too: it
// expires at the earlier of the invitation's expires_at and
// the Resend's moment plus fourteen days.
Deno.test('Resend\'s ticket expires at the earlier of the'
    + ' invitation and fourteen days', async () => {
    for (const { days, capped } of [
        { days: 30, capped: true },
        { days: 7, capped: false },
    ]) {
        const fx = await world();
        const door = mailHandler(alwaysSent);
        const expiresAt = addUtcSeconds(
            nowUtc(), days * SECONDS_PER_DAY,
        );
        const membership = await invited(
            fx.db, door, fx, NEW, expiresAt,
        );
        await nextMillisecond();
        const answer = await resent(fx.db, door, fx, membership.id);
        assertStrictEquals(answer.status, 201, days + ' days');
        const { at } = await answer.json() as InvitationDelivery;
        assertEquals(
            bodyOf(rowAt(
                await landedBy(fx.db, answer), PASSWORD_TICKETS_PATH,
            ).response),
            {
                identity_id: membership.identity_id,
                expires_at: capped
                    ? addUtcSeconds(at, TICKET_CAP_SECONDS)
                    : expiresAt,
            },
            days + ' days',
        );
    }
});

// The ticket path's first bell names nobody, and the hub
// delivers that event to no stream; each path's one ring that
// reaches anybody is its delivery event's, so a stream hears
// nothing of whether the invitee holds a live password.
Deno.test('Resend\'s answer is equal for the two paths, and only'
    + ' its delivery event rings anybody', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    const answers: WholeAnswer[] = [];
    // Each path, and what its bells hold before its ring.
    const paths: [string, NotificationEvent[]][] = [
        [NEW, [EVENT_FOR_NOBODY]],
        [ANN, []],
    ];
    for (const [email, nobody] of paths) {
        const { id: name, identity_id: invitee } = await invited(
            fx.db, door, fx, email, EXPIRES_AT,
        );
        const rung = fx.bells.length;
        const answer = await resent(fx.db, door, fx, name);
        assertStrictEquals(answer.status, 201, email);
        const ring: NotificationEvent = {
            kind: 'scoped',
            organizationIds: [fx.organization],
            identityIds: [invitee, ADMIN],
        };
        assertEquals(
            fx.bells.slice(rung), [...nobody, ring], email,
        );
        const { at } = await answer.clone().json() as {
            at: string;
        };
        answers.push(await wholeAnswerOf(answer, new Map([
            [eventNameOf(answer), '<event-name-000000000>'],
            [name, '<invitation>'],
            [at, '<at>'],
        ])));
    }
    assertEquals(answers[0], answers[1]);
});

Deno.test('a stale If-Match is 412 and sends nothing', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const { id: name } = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    const before = await pairCount(fx.db);
    const answer = await door.handle(fx.db, resendRequest(
        fx, name, [generateIdentifier()], { at: AT },
    ));
    assertStrictEquals(answer.status, 412);
    assertEquals(await answer.json(), {
        error: 'If-Match does not match the current document at '
            + MEMBERSHIPS_PATH + name,
    });
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(
        resendsLeft(door.mail, name), RESEND_MAIL_LIMIT,
    );
});

// RFC 9110 §13.1.1: a list holds when any tag it names is
// the current one.
Deno.test('an If-Match list that names the head is admitted',
async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const { id: name } = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    const answer = await door.handle(fx.db, resendRequest(
        fx, name,
        [generateIdentifier(), await invitationHeadOf(fx.db, name)],
        { at: AT },
    ));
    assertStrictEquals(answer.status, 201);
    await answer.body?.cancel();
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 2);
});

Deno.test('none is 428', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const { id: name } = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    const before = await pairCount(fx.db);
    const answer = await door.handle(
        fx.db, resendRequest(fx, name, [], { at: AT }),
    );
    assertStrictEquals(answer.status, 428);
    const { error } = await answer.json() as { error: string };
    assert(error.startsWith('If-Match is required'), error);
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(
        resendsLeft(door.mail, name), RESEND_MAIL_LIMIT,
    );
});

Deno.test('a body other than { at } is 400 before any read of an'
    + ' identity', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const { id: name } = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    const head = await invitationHeadOf(fx.db, name);
    const paths: string[] = [];
    const before = await pairCount(fx.db);
    for (const body of [
        {}, { at: AT, email: NEW }, { at: 'yesterday' },
    ]) {
        const answer = await door.handle(
            notingReads(fx.db, paths),
            resendRequest(fx, name, [head], body),
        );
        assertStrictEquals(answer.status, 400, JSON.stringify(body));
        await answer.body?.cancel();
    }
    assertEquals(
        paths.filter((path) => path.startsWith(IDENTITIES)), [],
    );
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(
        resendsLeft(door.mail, name), RESEND_MAIL_LIMIT,
    );
});

// Each refusal below lands nothing, sends nothing, and spends
// no Resend.
async function refusedResend(
    fx: World,
    door: Door,
    place: Place,
    name: string,
    status: number,
    error: string,
): Promise<void> {
    const sent = door.sender.messages.length;
    const before = await pairCount(fx.db);
    const tickets = (await ticketsOf(fx.db)).length;
    const answer = await door.handle(fx.db, resendRequest(
        place, name, [await invitationHeadOf(fx.db, name)],
        { at: AT },
    ));
    assertStrictEquals(answer.status, status, name);
    assertEquals(await answer.json(), { error });
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, sent);
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals((await ticketsOf(fx.db)).length, tickets);
    assertStrictEquals(
        resendsLeft(door.mail, name), RESEND_MAIL_LIMIT,
    );
}

Deno.test('an accepted invitation is 409', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await seedSeat(fx.db, fx.organization, ann, 'member', SEATED_AT);
    await refusedResend(
        fx, door, fx, membershipNameOf(fx.organization, ann), 409,
        'the invitation is accepted, not pending',
    );
});

Deno.test('a revoked invitation is 409', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const { id: name } = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    await revoked(fx, fx, name);
    await refusedResend(
        fx, door, fx, name, 409,
        'the invitation is revoked, not pending',
    );
});

Deno.test('an expired one is 409', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const { id: name } = await invited(
        fx.db, door, fx, NEW, EXPIRED_AT,
    );
    await refusedResend(
        fx, door, fx, name, 409,
        'the invitation expired at ' + EXPIRED_AT,
    );
});

// Resend mails the seat's member PII address and reads no
// identity PII: an invitee whose identity PII lives, was
// never written, was removed, or holds no address is
// answered, mailed, and rung alike.
Deno.test('Resend answers and rings alike whatever the invitee\'s'
    + ' identity PII holds', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const live = await personHolding(fx.db, 'Ann', ANN);
    await invited(fx.db, door, fx, ANN, EXPIRES_AT);
    const unwritten = await seedUnwrittenInvitee(
        fx.db, fx.organization, NEW, AT,
    );
    const removed = await personHolding(fx.db, 'Bea', BEA);
    await invited(fx.db, door, fx, BEA, EXPIRES_AT);
    await removedPii(fx.db, removed);
    const blanked = await personHolding(fx.db, 'Cy', 'cy@example.com');
    await invited(fx.db, door, fx, 'cy@example.com', EXPIRES_AT);
    await blankedPii(fx.db, blanked);
    const answers: WholeAnswer[] = [];
    for (const [invitee, email] of [
        [live, ANN],
        [unwritten, NEW],
        [removed, BEA],
        [blanked, 'cy@example.com'],
    ] as const) {
        const name = membershipNameOf(fx.organization, invitee);
        await nextMillisecond();
        const request = await resendOf(fx.db, fx, name);
        const paths: string[] = [];
        const sent = door.sender.messages.length;
        const rung = fx.bells.length;
        const statements = fx.backend.statementExecutions();
        const answer = await door.handle(
            notingReads(fx.db, paths), request,
        );
        assertStrictEquals(answer.status, 201, email);
        const delivered = await answer.clone().json() as Record<
            string, unknown
        >;
        assertEquals(Object.keys(delivered).sort(), ['at', 'outcome']);
        assertStrictEquals(delivered['outcome'], 'sent', email);
        answers.push(await wholeAnswerOf(answer, new Map([
            [eventNameOf(answer), '<event-name-000000000>'],
            [name, '<invitation>'],
            [String(delivered['at']), '<at>'],
        ])));
        await door.mail.supervisor.settled();
        assertStrictEquals(door.sender.messages.length, sent + 1, email);
        const message = door.sender.messages.at(-1)!;
        assertStrictEquals(message.to, email);
        const link = linkOf(message);
        assert(link.startsWith(SET_PASSWORD_LINK), email);
        assert(link.endsWith('&name'), email);
        assertEquals(
            (await deliveryEventsOf(fx.db, name)).at(-1), delivered,
        );
        assertStrictEquals(
            fx.backend.statementExecutions() - statements, 2, email,
        );
        const ring: NotificationEvent = {
            kind: 'scoped',
            organizationIds: [fx.organization],
            identityIds: [invitee, ADMIN],
        };
        assertEquals(
            fx.bells.slice(rung), [EVENT_FOR_NOBODY, ring], email,
        );
        assertStrictEquals(
            resendsLeft(door.mail, name), RESEND_MAIL_LIMIT - 1, email,
        );
        // The reads ran, and none was the invitee's identity PII.
        assert(!paths.includes(identityPrefixFor(invitee)), email);
        assert(paths.includes(credentialsPrefixFor(invitee)), email);
    }
    for (const answer of answers.slice(1)) {
        assertEquals(answer, answers[0]);
    }
});

// L1: Resend reads the seat's member PII, then the
// invitation's head, and judges the seat on the later read.
Deno.test('an accept between Resend\'s two reads is the seat\'s 409'
    + ' and sends nothing', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const { id: name, identity_id: invitee } = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    const request = await resendOf(fx.db, fx, name);
    const tickets = await ticketsOf(fx.db);
    let accepted = false;
    const pairs = new Proxy(fx.db.messagePairs, {
        get(target, key) {
            if (key !== 'getHeadPair') {
                const value: unknown = Reflect.get(target, key, target);
                return typeof value === 'function'
                    ? value.bind(target)
                    : value;
            }
            return async (path: string, document: string) => {
                const read = await target.getHeadPair(path, document);
                if (
                    !accepted
                    && path === membershipProfilePathOf(name)
                    && document === PII_DOCUMENT_NAME
                ) {
                    await landMembership(
                        fx.db, fx.organization, invitee,
                        'accepted', 'member', AT,
                    );
                    await landMemberPii(
                        fx.db, fx.organization, invitee, ACCEPT_PII,
                    );
                    accepted = true;
                }
                return read;
            };
        },
    });
    const db = new Proxy(fx.db, {
        get(target, key) {
            if (key === 'messagePairs') return pairs;
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
    const answer = await door.handle(db, request);
    assert(accepted, 'the accept landed between the reads');
    assertStrictEquals(answer.status, 409);
    assertEquals(await answer.json(), {
        error: 'the invitation is accepted, not pending',
    });
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    assertEquals(await landedBy(fx.db, answer), []);
    assertEquals(await ticketsOf(fx.db), tickets);
    assertStrictEquals(
        resendsLeft(door.mail, name), RESEND_MAIL_LIMIT,
    );
});

// A pending seat always holds its pending-era member PII, so
// one under the tag a Resend names that holds a tombstone, a
// member's document, or a body the gate refuses is the
// store's fault. A tag that names another head is the 412
// first, as for any seat.
Deno.test('a pending seat whose member PII is not the pending-era'
    + ' document is a 500 that sends nothing', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const first = await invited(
        fx.db, door, fx, 'first@example.com', EXPIRES_AT,
    );
    const second = await invited(
        fx.db, door, fx, 'second@example.com', EXPIRES_AT,
    );
    const third = await invited(
        fx.db, door, fx, 'third@example.com', EXPIRES_AT,
    );
    await landMemberPiiRemoval(
        fx.db, fx.organization, first.identity_id,
    );
    await landMemberPii(fx.db, fx.organization, second.identity_id, {
        name: 'Ann', email: 'second@example.com', phone: '', bio: '',
    });
    const thirdPii = await fx.db.messagePairs.getHeadPair(
        membershipProfilePathOf(third.id), PII_DOCUMENT_NAME,
    );
    if (thirdPii === null) throw new Error('no member PII head');
    // No `bio`: validateMemberPiiEntity refuses it.
    await landedBelowTheGate(fx.db, {
        method: 'PUT',
        path: membershipProfilePathOf(third.id),
        name: PII_DOCUMENT_NAME,
        state: { name: '', email: 'third@example.com', phone: '' },
        condition: { kind: 'in-order', head: thirdPii.id },
    });
    for (const [{ id: name }, email] of [
        [first, 'first@example.com'],
        [second, 'second@example.com'],
        [third, 'third@example.com'],
    ] as const) {
        const stale = resendRequest(
            fx, name, [generateIdentifier()], { at: AT },
        );
        const staleSent = door.sender.messages.length;
        const { result: refusal, lines: staleLines } = await logged(
            () => door.handle(fx.db, stale),
        );
        assertStrictEquals(refusal.status, 412, email);
        await refusal.body?.cancel();
        assertEquals(staleLines, [], email);
        await door.mail.supervisor.settled();
        assertStrictEquals(
            door.sender.messages.length, staleSent, email,
        );
        assertEquals(await landedBy(fx.db, refusal), []);
        const request = await resendOf(fx.db, fx, name);
        const sent = door.sender.messages.length;
        const tickets = await ticketsOf(fx.db);
        const { result: answer, lines } = await logged(
            () => door.handle(fx.db, request),
        );
        assertStrictEquals(answer.status, 500, email);
        assertEquals(await answer.json(), { error: 'internal error' });
        assertStrictEquals(lines.length, 1, email);
        const [label, , failure] = lines[0]!;
        assertStrictEquals(label, 'request failed');
        assert(failure instanceof Error, email);
        assertStrictEquals(
            failure.message,
            'a pending invitation holds no pending-era member PII: '
                + name,
        );
        assert(!textsOf(lines).some((text) => text.includes(email)));
        await door.mail.supervisor.settled();
        assertStrictEquals(door.sender.messages.length, sent, email);
        assertEquals(await landedBy(fx.db, answer), []);
        assertEquals(await ticketsOf(fx.db), tickets);
        assertStrictEquals(
            resendsLeft(door.mail, name), RESEND_MAIL_LIMIT, email,
        );
    }
});

Deno.test('a foreign membership name is 404', async () => {
    const fx = await world();
    const elsewhere = await placeIn(fx.db);
    const door = mailHandler(alwaysSent);
    // An invitation of the address at another organization:
    // under this organization's path its identity holds none.
    const there = await invited(
        fx.db, door, elsewhere, NEW, EXPIRES_AT,
    );
    const here = membershipNameOf(
        fx.organization, there.identity_id,
    );
    for (const name of [
        here, membershipNameOf(fx.organization, generateIdentifier()),
    ]) {
        const before = await pairCount(fx.db);
        const answer = await door.handle(fx.db, resendRequest(
            fx, name, [await invitationHeadOf(fx.db, there.id)],
            { at: AT },
        ));
        assertStrictEquals(answer.status, 404, name);
        await answer.body?.cancel();
        assertStrictEquals(await pairCount(fx.db), before);
    }
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    assertStrictEquals(
        resendsLeft(door.mail, here), RESEND_MAIL_LIMIT,
    );
});

Deno.test('a member, a foreign path, and a foreign name are 403'
    + ' before any read of an identity', async () => {
    const fx = await world();
    const elsewhere = await placeIn(fx.db);
    const door = mailHandler(alwaysSent);
    const member = await personHolding(fx.db, 'Bea', BEA);
    await seedSeat(fx.db, fx.organization, member, 'member', SEATED_AT);
    const { id: name } = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    const { id: theirs } = await invited(
        fx.db, door, elsewhere, ANN, EXPIRES_AT,
    );
    const head = await invitationHeadOf(fx.db, name);
    const paths: string[] = [];
    const noted = notingReads(fx.db, paths);
    const before = await pairCount(fx.db);
    const asMember = await door.handle(noted, resendRequest({
        organization: fx.organization,
        token: await organizationToken(member, fx.organization),
    }, name, [head], { at: AT }));
    assertStrictEquals(asMember.status, 403);
    assertEquals(await asMember.json(), {
        error: 'forbidden: POST ' + resendPath(fx, name)
            + ' requires a role this principal lacks',
    });
    const foreignPath = await door.handle(noted, resendRequest({
        organization: elsewhere.organization,
        token: fx.token,
    }, theirs, [head], { at: AT }));
    assertStrictEquals(foreignPath.status, 403);
    assertEquals(await foreignPath.json(), {
        error: 'forbidden: path organization does not match'
            + ' the token organization',
    });
    const foreignName = await door.handle(
        noted, resendRequest(fx, theirs, [head], { at: AT }),
    );
    assertStrictEquals(foreignName.status, 403);
    await foreignName.body?.cancel();
    assertEquals(
        paths.filter((path) => path.startsWith(IDENTITIES)), [],
    );
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 2);
    assertStrictEquals(await pairCount(fx.db), before);
    // The note is live: an admitted Resend reads them.
    const admitted = await door.handle(
        noted, await resendOf(fx.db, fx, name),
    );
    assertStrictEquals(admitted.status, 201);
    await admitted.body?.cancel();
    assert(paths.some((path) => path.startsWith(IDENTITIES)));
    // Only it spent a Resend.
    assertStrictEquals(
        resendsLeft(door.mail, name), RESEND_MAIL_LIMIT - 1,
    );
    assertStrictEquals(
        resendsLeft(door.mail, theirs), RESEND_MAIL_LIMIT,
    );
});

Deno.test('a non-PUT credential head is a 500, and nothing is'
    + ' sent', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const bea = await personHolding(fx.db, 'Bea', BEA);
    const { id: name } = await invited(
        fx.db, door, fx, BEA, EXPIRES_AT,
    );
    const cid = await withCredential(fx.db, bea, 'set');
    await deletedCredential(fx.db, bea, cid);
    const before = await pairCount(fx.db);
    const tickets = (await ticketsOf(fx.db)).length;
    const { result: answer, lines } = await logged(
        () => resent(fx.db, door, fx, name),
    );
    assertStrictEquals(answer.status, 500);
    assertEquals(await answer.json(), { error: 'internal error' });
    assertStrictEquals(lines.length, 1);
    assertStrictEquals(lines[0]![0], 'request failed');
    assert(!textsOf(lines).some((text) => text.includes(BEA)));
    assertStrictEquals(door.sender.messages.length, 1);
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals((await ticketsOf(fx.db)).length, tickets);
    assertStrictEquals((await deliveryEventsOf(fx.db, name)).length, 1);
    assertStrictEquals(
        resendsLeft(door.mail, name), RESEND_MAIL_LIMIT,
    );
});

Deno.test('a refused or unreachable send lands that event and'
    + ' answers 201', async () => {
    const outcomes: readonly MailOutcome[] = [
        { kind: 'refused', reason: 'test' },
        { kind: 'unreachable', reason: 'test' },
    ];
    for (const outcome of outcomes) {
        const fx = await world();
        let sends = 0;
        const door = mailHandler(
            (): MailOutcome => sends++ === 0 ? SENT : outcome,
        );
        const { id: name } = await invited(
            fx.db, door, fx, NEW, EXPIRES_AT,
        );
        await nextMillisecond();
        const { result: answer, lines } = await logged(
            () => resent(fx.db, door, fx, name),
        );
        assertStrictEquals(answer.status, 201, outcome.kind);
        const delivered = await answer.json() as Record<
            string, unknown
        >;
        assertStrictEquals(delivered['outcome'], outcome.kind);
        assertEquals((await deliveryEventsOf(fx.db, name)).at(-1), {
            at: delivered['at'], outcome: outcome.kind,
        });
        // The ticket stands, as the invitation's does.
        assertStrictEquals((await ticketsOf(fx.db)).length, 2);
        assertEquals(lines, []);
    }
});

Deno.test('a sender that throws is a 500 whose words reach no'
    + ' log, and the Resend stands undelivered', async () => {
    const fx = await world();
    class LeakyFailure extends Error {
        override name = 'LeakyFailure';
    }
    const thrown: string[] = [];
    let sends = 0;
    const door = mailHandler((message): MailOutcome => {
        if (sends++ === 0) return SENT;
        thrown.push(message.to, linkOf(message), tokenOf(message));
        throw new LeakyFailure(message.to + ' ' + message.text);
    });
    const membership = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    const name = membership.id;
    const rung = fx.bells.length;
    const { result: answer, lines } = await logged(
        () => resent(fx.db, door, fx, name),
    );
    assertStrictEquals(answer.status, 500);
    assertEquals(await answer.json(), { error: 'internal error' });
    assertStrictEquals(lines.length, 1);
    const [label, context, failure] = lines[0]!;
    assertStrictEquals(label, 'request failed');
    assertEquals(
        (context as Record<string, unknown>)['requestId'],
        requestIdOf(answer),
    );
    assert(failure instanceof Error);
    assertStrictEquals(failure.message, MAIL_SENDER_THREW);
    assertStrictEquals(failure.name, 'LeakyFailure');
    assertStrictEquals(failure.cause, undefined);
    assertStrictEquals(thrown.length, 3);
    const texts = textsOf(lines);
    for (const secret of thrown) {
        assert(
            !texts.some((text) => text.includes(secret)),
            'a log line holds what the sender threw',
        );
    }
    // The ticket had landed before the send: it rests, and no
    // event says the Resend's mail went.
    assertStrictEquals((await ticketsOf(fx.db)).length, 2);
    assertStrictEquals((await deliveryEventsOf(fx.db, name)).length, 1);
    // The ticket's statement names nobody, and no event
    // landed.
    assertEquals(fx.bells.slice(rung), [EVENT_FOR_NOBODY]);
});

Deno.test('the Resend counter answers 429 per invitation, on both'
    + ' paths alike, and a 412 spends none of it', async () => {
    const fx = await world();
    const elsewhere = await placeIn(fx.db);
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    const refusals: WholeAnswer[] = [];
    for (const email of [NEW, ANN]) {
        const { id: name } = await invited(
            fx.db, door, fx, email, EXPIRES_AT,
        );
        const stale = await door.handle(fx.db, resendRequest(
            fx, name, [generateIdentifier()], { at: AT },
        ));
        assertStrictEquals(stale.status, 412, email);
        await stale.body?.cancel();
        for (let sent = 0; sent < RESEND_MAIL_LIMIT; sent += 1) {
            const answer = await resent(fx.db, door, fx, name);
            assertStrictEquals(answer.status, 201, email);
            await answer.body?.cancel();
        }
        const before = await pairCount(fx.db);
        const refused = await resent(fx.db, door, fx, name);
        refusals.push(await wholeAnswerOf(refused, new Map()));
        assertStrictEquals(await pairCount(fx.db), before, email);
    }
    assertStrictEquals(refusals[0]!.status, 429);
    assertEquals(refusals[0]!.body, JSON.stringify({ error: TOO_MANY }));
    assertEquals(refusals[0], refusals[1]);
    assertStrictEquals(
        door.sender.messages.length, 2 + 2 * RESEND_MAIL_LIMIT,
    );
    // The key is the invitation: the address invited at another
    // organization is still resent there.
    const { id: theirs } = await invited(
        fx.db, door, elsewhere, NEW, EXPIRES_AT,
    );
    const other = await resent(fx.db, door, elsewhere, theirs);
    assertStrictEquals(other.status, 201);
    await other.body?.cancel();
});

Deno.test('a Resend counts against the same limits', async () => {
    const fx = await world();
    const young = await youngPlaceIn(fx.db);
    const other = await youngPlaceIn(fx.db);
    // Each limit with a door of its own, so no other counter
    // is near its own: the organization's day, a young one's,
    // and the young ones' shared total.
    const limits: readonly {
        readonly place: Place;
        readonly counterOf: (mail: Mail) => MailCounter;
        readonly key: string;
        readonly limit: number;
        readonly status: number;
        readonly error: string;
    }[] = [{
        place: fx,
        counterOf: (mail) => mail.caps.organization,
        key: fx.organization,
        limit: ORGANIZATION_MAIL_LIMIT,
        status: 429,
        error: ORGANIZATION_TOO_MANY,
    }, {
        place: young,
        counterOf: (mail) => mail.caps.youngOrganization,
        key: young.organization,
        limit: YOUNG_ORGANIZATION_MAIL_LIMIT,
        status: 429,
        error: ORGANIZATION_TOO_MANY,
    }, {
        place: other,
        counterOf: (mail) => mail.caps.youngTotal,
        key: EVERY_YOUNG_ORGANIZATION,
        limit: YOUNG_TOTAL_MAIL_LIMIT,
        status: 503,
        error: YOUNG_UNAVAILABLE,
    }];
    for (const { place, counterOf, key, limit, status, error } of limits) {
        const door = mailHandler(alwaysSent);
        const counter = counterOf(door.mail);
        // The invitation is one; one more is left for a Resend.
        const { id: name } = await invited(
            fx.db, door, place, NEW, EXPIRES_AT,
        );
        for (let asked = 0; asked < limit - 2; asked += 1) {
            assert(counter.admits(key), error + ' ' + asked);
        }
        const counted = await resent(fx.db, door, place, name);
        assertStrictEquals(counted.status, 201, error);
        await counted.body?.cancel();
        assertStrictEquals(counter.hasRoom(key), false, error);
        const sent = door.sender.messages.length;
        const before = await pairCount(fx.db);
        const request = await resendOf(fx.db, place, name);
        const { result: refused, calls } = await captureConsole(
            'warn', () => door.handle(fx.db, request),
        );
        assertStrictEquals(refused.status, status, error);
        assertEquals(await refused.json(), { error });
        await door.mail.supervisor.settled();
        assertStrictEquals(await pairCount(fx.db), before, error);
        assertStrictEquals(door.sender.messages.length, sent, error);
        // Only the shared total's refusal is logged, with the
        // request's id and no address.
        const texts = textsOf(calls);
        assertStrictEquals(calls.length, status === 503 ? 1 : 0);
        if (status === 503) {
            assertStrictEquals(calls[0]![0], YOUNG_CAP_LOGGED);
            assert(texts.some(
                (text) => text.includes(requestIdOf(refused)),
            ));
        }
        assert(!texts.some((text) => text.includes(NEW)), error);
        // The refusal spent none of the invitation's own count.
        assertStrictEquals(
            resendsLeft(door.mail, name), RESEND_MAIL_LIMIT - 1, error,
        );
    }
});

Deno.test('a handler that holds no mail answers 500 and lands'
    + ' nothing', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const { id: name } = await invited(
        fx.db, door, fx, NEW, EXPIRES_AT,
    );
    const before = await pairCount(fx.db);
    const request = await resendOf(fx.db, fx, name);
    const { calls } = await captureConsole('error', async () => {
        const answer = await handleRequest(fx.db, request);
        assertStrictEquals(answer.status, 500);
        await answer.body?.cancel();
    });
    assertStrictEquals(calls.length, 1);
    assertStrictEquals(calls[0]![0], 'request failed');
    const texts = textsOf(calls);
    assert(texts.some((text) => text.includes(NO_MAIL)));
    assert(!texts.some((text) => text.includes(NEW)));
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test('the client resends the held invitation and answers its'
    + ' event, which the sent list then reports', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    await invited(fx.db, door, fx, NEW, EXPIRES_AT);
    const { client, mail, sender } = inPageMailClient(fx.db);
    const ctx = client.requestContext(fx.token);
    const [held] = await getSentInvitations(ctx, 'pending');
    assert(held !== undefined, 'the invitation is listed');
    await nextMillisecond();
    const delivery = await postInvitationDelivery(ctx, held.message);
    await mail.supervisor.settled();
    const event = delivery.body().toValue() as Record<string, unknown>;
    assertEquals(Object.keys(event).sort(), ['at', 'outcome']);
    assertStrictEquals(event['outcome'], 'sent');
    assertEquals(
        sender.messages.map((message) => message.to), [NEW],
    );
    const [after] = await getSentInvitations(ctx, 'pending');
    assertEquals(after?.latestDelivery, event);
});
