import {
    assert,
    assertEquals,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    handleRequest,
    requestHandlerFor,
    type ApiRequestHandler,
} from '../api/api.ts';
import { addressHolderOf } from '../api/address-holder.ts';
import { basicAuthorization } from '../api/authentication.ts';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { DbAdapter } from '../api/db.ts';
import { bodyOf } from '../api/derive-documents.ts';
import {
    deriveIdentityPiiRows,
    identityPrefixFor,
} from '../api/derive-identity-spine.ts';
import { EVERY_YOUNG_ORGANIZATION } from
    '../api/invitations-domain.ts';
import {
    FORGOT_MAIL_LIMIT,
    INVITATION_MAIL_LIMIT,
    MAIL_CAP_WINDOW_MS,
    MAIL_SENDER_THREW,
    mailOf,
    NO_MAIL,
    ORGANIZATION_MAIL_LIMIT,
    YOUNG_ORGANIZATION_MAIL_LIMIT,
    YOUNG_TOTAL_MAIL_LIMIT,
    type Mail,
    type MailCounter,
    type MailMessage,
    type MailOutcome,
} from '../api/mail.ts';
import { alwaysSent, MemoryMailSender } from '../api/mail-memory.ts';
import {
    MEMBERSHIPS_PATH,
    membershipOfHead,
    organizationMembershipHeads,
} from '../api/memberships.ts';
import {
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
    runStateWrite,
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
    MS_PER_DAY,
    MS_PER_SECOND,
    nowUtc,
    resetClock,
    SECONDS_PER_DAY,
    setClockForTest,
    SYSTEM_MEMBER_ID,
    type Id,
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
import { pausedBeforeTransactions } from
    './fixtures/paused-before-transactions.ts';
import { TEST_COMMIT } from './fixtures/running-commit.ts';
import {
    wholeAnswerOf,
    type WholeAnswer,
} from './fixtures/whole-answer.ts';
import {
    apiRequest,
    invitationLatched,
    partBodiesOf,
    refreshTokenFromSetCookie,
} from './http-fixtures.ts';
import {
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import { sharedMockDb, testHashPassword } from './mock-seed.ts';
import {
    acceptBodyWith,
    landMemberPii,
    landMembership,
    seedUnwrittenInvitee,
} from './membership-fixtures.ts';
import {
    putOrganizationDocument,
    seedSeat,
} from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';

// An invitation to an address. An organization admin names
// an address and nothing else. Where no identity holds it,
// one statement lands the identity, the pending membership,
// the seat's member PII of the address, and a set-password
// ticket, and no identity PII, under
// the identity-creation hold; where one does, the
// membership lands as before, with a ticket only when that
// person has no password to sign in with. The mail goes
// after the commit, and its outcome lands as a delivery
// event. Nothing the organization admin is answered says
// which of the two happened.

const FORGOT = '/authentication/password-tickets/';
const AUTHORIZE = '/authentication/authorize';
const TOKEN = '/authentication/token';
const IDENTITIES = '/identities/';
const SET_PASSWORD_LINK = MAIL_TEST_ORIGIN
    + '/auth/set-password.html#token=';
const SIGN_IN_LINK = MAIL_TEST_ORIGIN + '/auth/';
// A link's token: 32 random bytes in unpadded base64url.
const LINK_TOKEN = /#token=([A-Za-z0-9_-]{43})(&name)?$/;
const IDENTIFIER = /^[A-Za-z0-9_-]{22}$/;
const CLIENT = 'web-app';
const VERIFIER = 'pkce-verifier-invitation-address';
const CHALLENGE = {
    code_challenge: bytesToBase64Url(await sha256Bytes(VERIFIER)),
    code_challenge_method: 'S256',
};
// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';
const AT = '2026-02-01T00:00:00.000000Z';
const EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
// The longest an invitation's ticket lives.
const TICKET_CAP_SECONDS = 14 * SECONDS_PER_DAY;
const TOO_MANY = 'too many invitations to that address';
const ORGANIZATION_TOO_MANY =
    'too many invitation mails from this organization today';
const YOUNG_UNAVAILABLE = 'new organizations cannot send'
    + ' invitations right now, try again later';
const YOUNG_CAP_LOGGED = 'young organizations mail cap reached';

const NEW = 'new@example.com';
const ANN = 'ann@example.com';
const BEA = 'bea@example.com';
const PASSWORD = 'a passphrase of her own';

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

// A password credential of `status`, with a verifier.
async function withCredential(
    db: DbAdapter,
    identityId: Id,
    status: 'set' | 'rotated' | 'revoked',
): Promise<void> {
    await seedIdentityCredential(
        db, identityId, generateIdentifier(), {
            identity_id: identityId,
            kind: 'password',
            status,
            at: nowUtc(),
        },
        await testHashPassword('an old password'),
    );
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

function invitationRequest(
    place: Place,
    email: unknown,
    at: string,
): Request {
    return invitationExpiring(place, email, at, EXPIRES_AT);
}

function invitationExpiring(
    place: Place,
    email: unknown,
    at: string,
    expiresAt: string,
): Request {
    return apiRequest({
        method: 'POST',
        path: '/organizations/' + place.organization
            + '/invitations/',
        token: place.token,
        body: { email, at, expiresAt },
    });
}

// The organization admin's revocation of a pending
// invitation, so the address can be invited afresh.
async function revoked(
    fx: World,
    place: Place,
    name: string,
    at: string,
): Promise<void> {
    const answer = await handleRequest(
        fx.db,
        await invitationLatched(fx.db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + place.organization
                + '/invitations/' + name,
            token: place.token,
            body: { state: 'revoked', at },
        })),
    );
    assertStrictEquals(answer.status, 200);
    await answer.body?.cancel();
}

// The i-th second of the invitations' day.
function stampOf(second: number): string {
    return '2026-02-01T00:00:'
        + String(second).padStart(2, '0') + '.000000Z';
}

function deliveriesPath(name: string): string {
    return '/invitations/' + name + '/deliveries/';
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

// Each row's verb and collection, for rows named by an id
// the server minted.
function placesOf(
    rows: readonly Pick<Document, 'method' | 'path'>[],
): string[] {
    return inOrder(rows.map((row) => row.method + ' ' + row.path));
}

function rowAt(
    rows: readonly MessagePairEntity[],
    path: string,
): MessagePairEntity {
    const found = rows.filter((row) => row.path === path);
    assertStrictEquals(found.length, 1, 'one row at ' + path);
    return found[0]!;
}

// The moment the server stamped an invitation's request
// with: the `at` of the delivery event among `rows`.
function requestAtOf(
    rows: readonly MessagePairEntity[],
    name: string,
): string {
    const at = bodyOf(rowAt(rows, deliveriesPath(name)).response)['at'];
    if (typeof at !== 'string') throw new Error('an event with no at');
    return at;
}

// Every stored pair under the ticket path.
async function ticketsOf(
    db: BackedDbAdapter,
): Promise<MessagePairEntity[]> {
    return (await ownerPairsOf(db)).filter(
        (row) => row.path === PASSWORD_TICKETS_PATH,
    );
}

// The identities whose live PII holds `email`.
async function holdersOf(db: DbAdapter, email: string): Promise<Id[]> {
    return (await deriveIdentityPiiRows(db))
        .filter((row) => row.email === email)
        .map((row) => row.id);
}

async function invitationStateOf(
    db: DbAdapter,
    name: string,
): Promise<string | undefined> {
    const head = await db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, name,
    );
    if (head === null) return undefined;
    const state = bodyOf(head.response)['state'];
    return typeof state === 'string' ? state : undefined;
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

// How many more invitations the counter admits for the
// address in the organization. Asking spends them, so a
// test asks last.
function admitsLeft(
    mail: Mail,
    organization: Id,
    email: string,
): number {
    let left = 0;
    while (
        left <= INVITATION_MAIL_LIMIT
        && mail.caps.invitation.admits(organization + ' ' + email)
    ) {
        left += 1;
    }
    return left;
}

// Spends `times` of what `counter` admits under `key`.
function spent(counter: MailCounter, key: string, times: number): void {
    for (let asked = 0; asked < times; asked += 1) {
        assert(counter.admits(key), 'admitted ' + asked);
    }
}

// How many `counter` admits under `key` before it refuses,
// up to `limit` and one more. Asking spends them, so a test
// asks last.
function roomOf(
    counter: MailCounter,
    key: string,
    limit: number,
): number {
    let left = 0;
    while (left <= limit && counter.admits(key)) left += 1;
    return left;
}

// The caps' own moment, which a test moves; the request's
// stamp stays the server's.
type Clock = { at: number };

// The API over a memory sender whose caps read `clock`.
function clockedDoor(clock: Clock): {
    readonly handle: ApiRequestHandler;
    readonly mail: Mail;
    readonly sender: MemoryMailSender;
} {
    const sender = new MemoryMailSender(alwaysSent);
    const mail = mailOf(sender, MAIL_TEST_ORIGIN, () => clock.at);
    return {
        handle: requestHandlerFor(TEST_COMMIT, mail),
        mail,
        sender,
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

// The i-th of many addresses, each new.
function inviteeOf(i: number): string {
    return 'invitee-' + i + '@example.com';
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

function authorizeWith(
    authorization: string,
    body: Record<string, unknown>,
): Request {
    return apiRequest({
        method: 'POST',
        path: AUTHORIZE,
        headers: { authorization },
        body,
    });
}

function authParamOf(response: Response, name: string): string {
    const info = response.headers.get('authentication-info');
    assert(info !== null, 'the answer carries authentication-info');
    const match = new RegExp(
        '(?:^|\\s)' + name + '="([^"]*)"',
    ).exec(info);
    if (match === null || match[1] === undefined) {
        throw new Error('authentication-info lacks ' + name);
    }
    return match[1];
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

Deno.test('an invitation to a new address lands one statement',
async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const known = new Set(
        (await ownerPairsOf(fx.db))
            .filter((row) => row.path === IDENTITIES)
            .map((row) => row.name),
    );
    const statements = fx.backend.statementExecutions();
    const rung = fx.bells.length;
    const before = nowUtc();
    const { result: answer, lines } = await logged(
        () => door.handle(fx.db, invitationRequest(fx, NEW, AT)),
    );
    const after = nowUtc();
    assertStrictEquals(answer.status, 201);
    const membership = await answer.json() as MembershipEntity;
    const identityId = membership.identity_id;
    assertMatch(identityId, IDENTIFIER);
    assert(!known.has(identityId), 'the identity is fresh');
    const name = membershipNameOf(fx.organization, identityId);
    assertEquals(membership, {
        id: name,
        organization_id: fx.organization,
        identity_id: identityId,
        type: 'member',
        state: 'pending',
        at: AT,
        expires_at: EXPIRES_AT,
    });
    assertStrictEquals(
        answer.headers.get('location'),
        '/organizations/' + fx.organization + '/invitations/' + name,
    );
    // The mail: one, to the address, a set-password link that
    // asks for a name.
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    const message = door.sender.messages[0]!;
    assertStrictEquals(message.to, NEW);
    const token = tokenOf(message);
    assert(linkOf(message).endsWith('&name'));
    // The statement: the received request and four documents,
    // and after it the delivery event, alone.
    const rows = await landedBy(fx.db, answer);
    const deliveries = deliveriesPath(name);
    const stated = rows.filter((row) => row.path !== deliveries);
    const ticketName = await passwordTicketNameOf(token);
    assertEquals(shapesOf(stated), shapesOf([
        { method: 'POST', path: MEMBERSHIPS_PATH + name + '/',
            name: 'pending' },
        { method: 'PUT', path: MEMBERSHIPS_PATH, name },
        { method: 'PUT', path: IDENTITIES, name: identityId },
        { method: 'PUT', path: PASSWORD_TICKETS_PATH,
            name: ticketName },
        { method: 'PUT', path: membershipProfilePathOf(name),
            name: PII_DOCUMENT_NAME },
    ]));
    assertEquals(
        bodyOf(rowAt(stated, IDENTITIES).response),
        { id: identityId, kind: 'person' },
    );
    // The received request shares the seat's path; the member
    // PII is the one named pii there.
    assertEquals(
        bodyOf(rowAt(
            stated.filter((row) => row.name === PII_DOCUMENT_NAME),
            membershipProfilePathOf(name),
        ).response),
        { name: '', email: NEW, phone: '', bio: '' },
    );
    assertStrictEquals(
        await fx.db.messagePairs.getHeadPair(
            identityPrefixFor(identityId), PII_DOCUMENT_NAME,
        ),
        null,
    );
    assertEquals(
        await addressHolderOf(fx.db, NEW),
        { id: identityId, source: 'member-pii' },
    );
    assertEquals(
        bodyOf(rowAt(stated, MEMBERSHIPS_PATH).response),
        { ...membership },
    );
    assertEquals(
        bodyOf(rowAt(stated, PASSWORD_TICKETS_PATH).response),
        {
            identity_id: identityId,
            expires_at: addUtcSeconds(
                requestAtOf(rows, name), TICKET_CAP_SECONDS,
            ),
        },
    );
    assertStrictEquals(
        new Set(rows.map((row) => row.operation_id)).size, 1,
    );
    assertEquals(
        [...new Set(rows.map((row) => row.requester_identity_id))],
        [ADMIN],
    );
    assertStrictEquals(
        fx.backend.statementExecutions() - statements, 2,
    );
    // The event: when, and what the sender said. Nothing of
    // the address, the ticket, or the link.
    const event = rowAt(rows, deliveries);
    assertStrictEquals(event.method, 'PUT');
    assertMatch(event.name, IDENTIFIER);
    const delivered = bodyOf(event.response);
    assertEquals(Object.keys(delivered).sort(), ['at', 'outcome']);
    assertStrictEquals(delivered['outcome'], 'sent');
    const at = delivered['at'];
    assert(typeof at === 'string' && before <= at && at <= after);
    for (const secret of [NEW, token, ticketName]) {
        for (const column of [
            event.request, event.request_secrets,
            event.response, event.response_secrets,
        ]) {
            assert(!column.includes(secret), 'the event holds more');
        }
    }
    // The token is at rest nowhere: its digest names the
    // ticket, and that is all the ledger keeps of it.
    for (const row of await ownerPairsOf(fx.db)) {
        for (const column of [
            row.path, row.name, row.request, row.request_secrets,
            row.response, row.response_secrets,
        ]) {
            assert(!column.includes(token), 'a row holds the token');
        }
    }
    // Each statement rings the membership's organization, its
    // invitee, and the actor: the invitation's, then the
    // delivery event's.
    const ring: NotificationEvent = {
        kind: 'scoped',
        organizationIds: [fx.organization],
        identityIds: [identityId, ADMIN],
    };
    assertEquals(fx.bells.slice(rung), [ring, ring]);
    assertEquals(lines, []);
});

Deno.test('that link with a name, then sign-in, then Accept,'
    + ' makes a member the roster names', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const invited = await door.handle(
        fx.db, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(invited.status, 201);
    const pending = await invited.json() as MembershipEntity;
    const identityId = pending.identity_id;
    const token = tokenOf(door.sender.messages[0]!);
    const { result: access } = await logged(async () => {
        const redeemed = await door.handle(fx.db, authorizeWith(
            basicAuthorization(token, PASSWORD), {
                method: 'set-password',
                client_id: CLIENT,
                ...CHALLENGE,
                name: 'Ann Lee',
            },
        ));
        assertStrictEquals(redeemed.status, 200);
        await redeemed.body?.cancel();
        // The redemption's own code, which names the first
        // credential this person ever held, is the session the
        // page signs in with: no second sign-in.
        const granted = await door.handle(fx.db, apiRequest({
            method: 'POST',
            path: TOKEN,
            headers: {
                authorization: basicAuthorization(
                    authParamOf(redeemed, 'code'), VERIFIER,
                ),
            },
            body: {
                grant_type: 'authorization_code',
                client_id: CLIENT,
            },
        }));
        assertStrictEquals(granted.status, 200);
        await granted.body?.cancel();
        const refreshed = await door.handle(fx.db, apiRequest({
            method: 'POST',
            path: TOKEN,
            headers: {
                cookie: 'refresh_token='
                    + refreshTokenFromSetCookie(granted),
            },
            body: { grant_type: 'refresh' },
        }));
        assertStrictEquals(refreshed.status, 200);
        await refreshed.body?.cancel();
        return authParamOf(refreshed, 'access_token');
    });
    const acceptedAt = stampOf(1);
    const accepted = await door.handle(
        fx.db,
        await invitationLatched(fx.db, apiRequest({
            method: 'PUT',
            path: '/identities/' + identityId + '/invitations/'
                + pending.id,
            token: access,
            body: acceptBodyWith(acceptedAt, {
                name: 'Ann Lee', email: NEW, phone: '', bio: '',
            }),
        })),
    );
    assertStrictEquals(accepted.status, 200);
    await accepted.body?.cancel();
    const roster = await partBodiesOf<MembershipReadEntity>(
        await door.handle(fx.db, apiRequest({
            method: 'GET',
            path: '/organizations/' + fx.organization
                + '/memberships/',
            token: fx.token,
        })),
    );
    assertEquals(
        roster.filter((seat) => seat.identity_id === identityId),
        [{
            id: pending.id,
            organization_id: fx.organization,
            identity_id: identityId,
            type: 'member',
            state: 'accepted',
            at: acceptedAt,
            identity_kind: 'person',
            pii: { name: 'Ann Lee', email: NEW, phone: '', bio: '' },
        }],
    );
});

Deno.test('an existing identity with a password gets a notice'
    + ' and no ticket', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    const statements = fx.backend.statementExecutions();
    const { result: answer, lines } = await logged(
        () => door.handle(fx.db, invitationRequest(fx, ANN, AT)),
    );
    assertStrictEquals(answer.status, 201);
    const membership = await answer.json() as MembershipEntity;
    assertStrictEquals(membership.identity_id, ann);
    const name = membershipNameOf(fx.organization, ann);
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    const message = door.sender.messages[0]!;
    assertStrictEquals(message.to, ANN);
    assertStrictEquals(linkOf(message), SIGN_IN_LINK);
    assert(!message.text.includes('#token='));
    // The statement is three rows, the seat's member PII the
    // third; the event follows.
    const rows = await landedBy(fx.db, answer);
    const event = rowAt(rows, deliveriesPath(name));
    assertEquals(
        shapesOf(rows.filter((row) => row !== event)),
        shapesOf([
            { method: 'POST', path: MEMBERSHIPS_PATH + name + '/',
                name: 'pending' },
            { method: 'PUT', path: MEMBERSHIPS_PATH, name },
            { method: 'PUT', path: membershipProfilePathOf(name),
                name: PII_DOCUMENT_NAME },
        ]),
    );
    assertEquals(
        Object.keys(bodyOf(event.response)).sort(), ['at', 'outcome'],
    );
    assertStrictEquals(bodyOf(event.response)['outcome'], 'sent');
    assertEquals(await ticketsOf(fx.db), []);
    assertEquals(await holdersOf(fx.db, ANN), [ann]);
    assertStrictEquals(
        fx.backend.statementExecutions() - statements, 2,
    );
    assertEquals(lines, []);
});

// No password to sign in with: none at all, or a latest
// password head that is not a set, which no session's code
// exchange honors.
Deno.test('without a password it gets a ticket', async () => {
    const cases: readonly {
        readonly email: string;
        readonly name: string;
        readonly status: 'rotated' | 'revoked' | undefined;
    }[] = [
        { email: BEA, name: 'Bea', status: undefined },
        { email: 'cid@example.com', name: '', status: undefined },
        { email: 'dee@example.com', name: 'Dee', status: 'revoked' },
        { email: 'eve@example.com', name: 'Eve', status: 'rotated' },
    ];
    for (const { email, name, status } of cases) {
        const fx = await world();
        const door = mailHandler(alwaysSent);
        const id = await personHolding(fx.db, name, email);
        if (status !== undefined) {
            await withCredential(fx.db, id, 'set');
            await withCredential(fx.db, id, status);
        }
        const answer = await door.handle(
            fx.db, invitationRequest(fx, email, AT),
        );
        assertStrictEquals(answer.status, 201, email);
        const membership = await answer.json() as MembershipEntity;
        assertStrictEquals(membership.identity_id, id);
        await door.mail.supervisor.settled();
        assertStrictEquals(door.sender.messages.length, 1);
        const message = door.sender.messages[0]!;
        assertStrictEquals(message.to, email);
        // Each holds identity PII, an empty name among them,
        // so the link asks for no name.
        assertStrictEquals(
            linkOf(message).endsWith('&name'), false, email,
        );
        const tickets = await ticketsOf(fx.db);
        const rows = await landedBy(fx.db, answer);
        assertEquals(
            tickets.map((ticket) => [
                ticket.name,
                ticket.operation_id,
                bodyOf(ticket.response),
            ]),
            [[
                await passwordTicketNameOf(tokenOf(message)),
                rowAt(rows, MEMBERSHIPS_PATH).operation_id,
                {
                    identity_id: id,
                    expires_at: addUtcSeconds(
                        requestAtOf(rows, membership.id),
                        TICKET_CAP_SECONDS,
                    ),
                },
            ]],
        );
        assertEquals(await holdersOf(fx.db, email), [id]);
    }
});

// An invitation's ticket lives at most fourteen days: it
// expires at the earlier of the invitation's expires_at and
// the request's moment plus fourteen days. The invitation
// keeps the lifetime its client chose.
Deno.test('an invitation\'s ticket expires at the earlier of the'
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
        const answer = await door.handle(
            fx.db, invitationExpiring(fx, NEW, AT, expiresAt),
        );
        assertStrictEquals(answer.status, 201, days + ' days');
        const membership = await answer.json() as MembershipEntity;
        assert(membership.state === 'pending', days + ' days');
        assertStrictEquals(membership.expires_at, expiresAt);
        await door.mail.supervisor.settled();
        const rows = await landedBy(fx.db, answer);
        const requestAt = requestAtOf(rows, membership.id);
        assertEquals(
            bodyOf(rowAt(rows, PASSWORD_TICKETS_PATH).response),
            {
                identity_id: membership.identity_id,
                expires_at: capped
                    ? addUtcSeconds(requestAt, TICKET_CAP_SECONDS)
                    : expiresAt,
            },
            days + ' days',
        );
    }
});

// Past its fourteen days a link is dead, though its
// invitation is still pending: the redemption answers
// sign-in's own 401, whole, lands nothing, and logs the
// kind alone.
Deno.test('a link past its fourteen days is the uniform 401 while'
    + ' its invitation is pending', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const { result: refusal } = await logged(() => door.handle(
        fx.db,
        authorizeWith(
            basicAuthorization('nobody@example.com', 'not it'),
            { method: 'password', client_id: CLIENT, ...CHALLENGE },
        ),
    ));
    const expected = await wholeAnswerOf(refusal, new Map());
    assertStrictEquals(expected.status, 401);
    assertStrictEquals(expected.body, '{"error":"invalid_grant"}');
    const expiresAt = addUtcSeconds(nowUtc(), 30 * SECONDS_PER_DAY);
    const answer = await door.handle(
        fx.db, invitationExpiring(fx, NEW, AT, expiresAt),
    );
    assertStrictEquals(answer.status, 201);
    const membership = await answer.json() as MembershipEntity;
    await door.mail.supervisor.settled();
    const token = tokenOf(door.sender.messages[0]!);
    const before = await pairCount(fx.db);
    const late = Date.now()
        + (TICKET_CAP_SECONDS + 1) * MS_PER_SECOND;
    assert(late < Date.parse(expiresAt), 'the invitation outlives it');
    setClockForTest(() => late);
    let redeemed: { result: Response; lines: unknown[][] };
    try {
        redeemed = await logged(() => door.handle(
            fx.db,
            authorizeWith(basicAuthorization(token, PASSWORD), {
                method: 'set-password',
                client_id: CLIENT,
                ...CHALLENGE,
                name: 'Ann Lee',
            }),
        ));
    } finally {
        resetClock();
    }
    assertEquals(
        await wholeAnswerOf(redeemed.result, new Map()), expected,
    );
    assertStrictEquals(await pairCount(fx.db), before);
    assertEquals(
        redeemed.lines.map(
            (line) => (line[1] as { reason: string }).reason,
        ),
        ['invalid ticket: expired'],
    );
    assertStrictEquals(
        await invitationStateOf(fx.db, membership.id), 'pending',
    );
});

Deno.test('a case variant attaches', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    const answer = await door.handle(
        fx.db, invitationRequest(fx, '  Ann@Example.com', AT),
    );
    assertStrictEquals(answer.status, 201);
    const membership = await answer.json() as MembershipEntity;
    assertStrictEquals(membership.identity_id, ann);
    assertEquals(await holdersOf(fx.db, ANN), [ann]);
    await door.mail.supervisor.settled();
    assertEquals(
        door.sender.messages.map((message) => message.to), [ANN],
    );
});

Deno.test('an empty or whitespace email is 400 and lands nothing,'
    + ' sends nothing, and spends no cap', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    // A person whose address is the no-address value.
    const blank = await personHolding(fx.db, 'Blank', '');
    const paths: string[] = [];
    const before = await pairCount(fx.db);
    for (const email of ['', '   ']) {
        for (
            let asked = 0;
            asked <= INVITATION_MAIL_LIMIT;
            asked += 1
        ) {
            const answer = await door.handle(
                notingReads(fx.db, paths),
                invitationRequest(fx, email, AT),
            );
            assertStrictEquals(answer.status, 400);
            assertEquals(await answer.json(), {
                error: 'an "email" is required',
            });
        }
    }
    await door.mail.supervisor.settled();
    assertEquals(door.sender.messages, []);
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(
        await invitationStateOf(
            fx.db, membershipNameOf(fx.organization, blank),
        ),
        undefined,
    );
    // Refused before any read of an identity.
    assertEquals(
        paths.filter((path) => path.startsWith(IDENTITIES)), [],
    );
    assertStrictEquals(
        admitsLeft(door.mail, fx.organization, ''),
        INVITATION_MAIL_LIMIT,
    );
});

Deno.test('a resent POST lands nothing, sends nothing, and spends'
    + ' no cap', async () => {
    const fx = await world();
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    for (const email of [NEW, ANN]) {
        const door = mailHandler(alwaysSent);
        const first = await door.handle(
            fx.db, invitationRequest(fx, email, AT),
        );
        assertStrictEquals(first.status, 201);
        const landed = await first.json() as MembershipEntity;
        await door.mail.supervisor.settled();
        const before = await pairCount(fx.db);
        const again = await door.handle(
            fx.db, invitationRequest(fx, email, stampOf(1)),
        );
        assertStrictEquals(again.status, 200, email);
        assertEquals(await again.json(), landed);
        await door.mail.supervisor.settled();
        assertStrictEquals(await pairCount(fx.db), before);
        assertStrictEquals(door.sender.messages.length, 1);
        assertStrictEquals(
            admitsLeft(door.mail, fx.organization, email),
            INVITATION_MAIL_LIMIT - 1,
            email,
        );
    }
});

Deno.test('a refused send lands a refused event', async () => {
    const outcomes: readonly MailOutcome[] = [
        { kind: 'refused', reason: 'test' },
        { kind: 'unreachable', reason: 'test' },
    ];
    for (const outcome of outcomes) {
        const fx = await world();
        const door = mailHandler(() => outcome);
        const { result: answer, lines } = await logged(
            () => door.handle(fx.db, invitationRequest(fx, NEW, AT)),
        );
        assertStrictEquals(answer.status, 201, outcome.kind);
        const membership = await answer.json() as MembershipEntity;
        const event = rowAt(
            await landedBy(fx.db, answer),
            deliveriesPath(membership.id),
        );
        const delivered = bodyOf(event.response);
        assertEquals(Object.keys(delivered).sort(), ['at', 'outcome']);
        assertStrictEquals(delivered['outcome'], outcome.kind);
        // The invitation stands, and so does its ticket.
        assertStrictEquals(
            await invitationStateOf(fx.db, membership.id), 'pending',
        );
        assertStrictEquals((await ticketsOf(fx.db)).length, 1);
        assertEquals(lines, []);
    }
});

Deno.test('the mail is sent after the statement commits, and the'
    + ' event lands after the mail', async () => {
    const fx = await world();
    const seen: {
        state: string | undefined;
        tickets: number;
        events: number;
    }[] = [];
    // Reads outside any transaction: what is committed.
    const mail = mailOf({
        async postMailMessage(): Promise<MailOutcome> {
            const holder = await addressHolderOf(fx.db, NEW);
            assert(holder !== undefined, 'the identity landed');
            assertStrictEquals(holder.source, 'member-pii');
            const name = membershipNameOf(fx.organization, holder.id);
            seen.push({
                state: await invitationStateOf(fx.db, name),
                tickets: (await ticketsOf(fx.db)).length,
                events: (await ownerPairsOf(fx.db)).filter(
                    (row) => row.path === deliveriesPath(name),
                ).length,
            });
            return { kind: 'sent' };
        },
    }, MAIL_TEST_ORIGIN, Date.now);
    const answer = await requestHandlerFor(TEST_COMMIT, mail)(
        fx.db, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(answer.status, 201);
    const membership = await answer.json() as MembershipEntity;
    assertEquals(seen, [{ state: 'pending', tickets: 1, events: 0 }]);
    assertStrictEquals(
        (await landedBy(fx.db, answer)).filter(
            (row) => row.path === deliveriesPath(membership.id),
        ).length,
        1,
    );
});

Deno.test('a sender that throws is a 500 whose words reach no'
    + ' log, and the invitation stands undelivered', async () => {
    const fx = await world();
    class LeakyFailure extends Error {
        override name = 'LeakyFailure';
    }
    const thrown: string[] = [];
    const door = mailHandler((message) => {
        thrown.push(message.to, linkOf(message), tokenOf(message));
        throw new LeakyFailure(message.to + ' ' + message.text);
    });
    const rung = fx.bells.length;
    const { result: answer, lines } = await logged(
        () => door.handle(fx.db, invitationRequest(fx, NEW, AT)),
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
    // The statement had committed: the invitation is pending,
    // its ticket rests, and no event says a mail went.
    const holder = await addressHolderOf(fx.db, NEW);
    assert(holder !== undefined);
    assertStrictEquals(holder.source, 'member-pii');
    const identityId = holder.id;
    const name = membershipNameOf(fx.organization, identityId);
    assertStrictEquals(await invitationStateOf(fx.db, name), 'pending');
    assertStrictEquals((await ticketsOf(fx.db)).length, 1);
    assertEquals(
        (await ownerPairsOf(fx.db)).filter(
            (row) => row.path === deliveriesPath(name),
        ),
        [],
    );
    // The invitation's statement rings; no event's does.
    assertEquals(fx.bells.slice(rung), [{
        kind: 'scoped',
        organizationIds: [fx.organization],
        identityIds: [identityId, ADMIN],
    }]);
});

Deno.test('the invitation counter answers 429 per organization'
    + ' and address, on both paths alike, and a forgot flood does'
    + ' not move it', async () => {
    const fx = await world();
    const elsewhere = await placeIn(fx.db);
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    // The forgot door, past its own limit for each address.
    await logged(async () => {
        for (const email of [NEW, ANN]) {
            for (
                let asked = 0;
                asked <= FORGOT_MAIL_LIMIT;
                asked += 1
            ) {
                const answer = await door.handle(fx.db, apiRequest({
                    method: 'POST', path: FORGOT, body: { email },
                }));
                await answer.body?.cancel();
            }
        }
        await door.mail.supervisor.settled();
    });
    const forgotten = door.sender.messages.length;
    // A new address in one organization; a person with a
    // password in another. Each invitation is a fresh one:
    // the last is revoked first.
    const paths: readonly (readonly [Place, string])[] = [
        [fx, NEW], [elsewhere, ANN],
    ];
    const refusals: WholeAnswer[] = [];
    for (const [place, email] of paths) {
        for (
            let sent = 0;
            sent < INVITATION_MAIL_LIMIT;
            sent += 1
        ) {
            const answer = await door.handle(fx.db, invitationRequest(
                place, email, stampOf(2 * sent),
            ));
            assertStrictEquals(answer.status, 201, email);
            const { id } = await answer.json() as MembershipEntity;
            await revoked(fx, place, id, stampOf(2 * sent + 1));
        }
        const before = await pairCount(fx.db);
        const refused = await door.handle(fx.db, invitationRequest(
            place, email, stampOf(2 * INVITATION_MAIL_LIMIT),
        ));
        refusals.push(await wholeAnswerOf(refused, new Map()));
        assertStrictEquals(await pairCount(fx.db), before, email);
    }
    await door.mail.supervisor.settled();
    assertStrictEquals(refusals[0]!.status, 429);
    assertEquals(refusals[0]!.body, JSON.stringify({ error: TOO_MANY }));
    assertEquals(refusals[0], refusals[1]);
    assertStrictEquals(
        door.sender.messages.length,
        forgotten + 2 * INVITATION_MAIL_LIMIT,
    );
    // The key holds the organization: the address refused in
    // one is still invited to the other.
    const other = await door.handle(
        fx.db, invitationRequest(elsewhere, NEW, AT),
    );
    assertStrictEquals(other.status, 201);
    await other.body?.cancel();
});

Deno.test('an organization past its daily mail is 429 for a new'
    + ' address', async () => {
    const fx = await world();
    const elsewhere = await placeIn(fx.db);
    const clock: Clock = { at: 0 };
    const door = clockedDoor(clock);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    spent(
        door.mail.caps.organization, fx.organization,
        ORGANIZATION_MAIL_LIMIT,
    );
    const before = await pairCount(fx.db);
    const refused = await door.handle(
        fx.db, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(refused.status, 429);
    assertEquals(
        await refused.json(), { error: ORGANIZATION_TOO_MANY },
    );
    await door.mail.supervisor.settled();
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(door.sender.messages.length, 0);
    // The refusal spent none of the address's own count.
    assertStrictEquals(
        admitsLeft(door.mail, fx.organization, NEW),
        INVITATION_MAIL_LIMIT,
    );
    // A day's limit outlives the hour.
    clock.at += MAIL_CAP_WINDOW_MS + 1;
    const later = await door.handle(
        fx.db, invitationRequest(fx, NEW, stampOf(1)),
    );
    assertStrictEquals(later.status, 429);
    await later.body?.cancel();
    // Another organization still invites the same address.
    const other = await door.handle(
        fx.db, invitationRequest(elsewhere, NEW, AT),
    );
    assertStrictEquals(other.status, 201);
    await other.body?.cancel();
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    // And forgot password still mails.
    await logged(async () => {
        const forgot = await door.handle(fx.db, apiRequest({
            method: 'POST', path: FORGOT, body: { email: ANN },
        }));
        assertStrictEquals(forgot.status, 202);
        await forgot.body?.cancel();
        await door.mail.supervisor.settled();
    });
    assertStrictEquals(door.sender.messages.length, 2);
    assertStrictEquals(door.sender.messages[1]!.to, ANN);
    // A day on, the organization invites again.
    clock.at += MS_PER_DAY;
    const tomorrow = await door.handle(
        fx.db, invitationRequest(fx, NEW, stampOf(2)),
    );
    assertStrictEquals(tomorrow.status, 201);
    await tomorrow.body?.cancel();
    await door.mail.supervisor.settled();
});

Deno.test('a pending invitation served again is not counted',
async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    spent(
        door.mail.caps.organization, fx.organization,
        ORGANIZATION_MAIL_LIMIT - 1,
    );
    const first = await door.handle(
        fx.db, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(first.status, 201);
    const landed = await first.json() as MembershipEntity;
    const again = await door.handle(
        fx.db, invitationRequest(fx, NEW, stampOf(1)),
    );
    assertStrictEquals(again.status, 200);
    assertEquals(await again.json(), landed);
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    assertStrictEquals(
        door.mail.caps.organization.hasRoom(fx.organization), false,
    );
    assertStrictEquals(
        admitsLeft(door.mail, fx.organization, NEW),
        INVITATION_MAIL_LIMIT - 1,
    );
});

Deno.test('a young organization stops at twenty', async () => {
    const fx = await world();
    const young = await youngPlaceIn(fx.db);
    const clock: Clock = { at: 0 };
    const door = clockedDoor(clock);
    for (const place of [young, fx]) {
        for (let i = 0; i < YOUNG_ORGANIZATION_MAIL_LIMIT; i += 1) {
            const answer = await door.handle(fx.db, invitationRequest(
                place, inviteeOf(i), AT,
            ));
            assertStrictEquals(answer.status, 201, inviteeOf(i));
            await answer.body?.cancel();
        }
    }
    await door.mail.supervisor.settled();
    const sent = door.sender.messages.length;
    assertStrictEquals(sent, 2 * YOUNG_ORGANIZATION_MAIL_LIMIT);
    const before = await pairCount(fx.db);
    const twentyFirst = inviteeOf(YOUNG_ORGANIZATION_MAIL_LIMIT);
    const refused = await door.handle(
        fx.db, invitationRequest(young, twentyFirst, AT),
    );
    assertStrictEquals(refused.status, 429);
    assertEquals(
        await refused.json(), { error: ORGANIZATION_TOO_MANY },
    );
    // A day's limit outlives the hour.
    clock.at += MAIL_CAP_WINDOW_MS + 1;
    const later = await door.handle(
        fx.db, invitationRequest(young, twentyFirst, AT),
    );
    assertStrictEquals(later.status, 429);
    await later.body?.cancel();
    await door.mail.supervisor.settled();
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(door.sender.messages.length, sent);
    // An established organization sends its twenty-first.
    const established = await door.handle(
        fx.db, invitationRequest(fx, twentyFirst, AT),
    );
    assertStrictEquals(established.status, 201);
    await established.body?.cancel();
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, sent + 1);
});

Deno.test('young organizations share one total', async () => {
    const fx = await world();
    const first = await youngPlaceIn(fx.db);
    const second = await youngPlaceIn(fx.db);
    const door = mailHandler(alwaysSent);
    // The first young organization's invitation is one of the
    // total; the rest is spent below the door.
    const theirs = await door.handle(
        fx.db, invitationRequest(first, NEW, AT),
    );
    assertStrictEquals(theirs.status, 201);
    await theirs.body?.cancel();
    spent(
        door.mail.caps.youngTotal, EVERY_YOUNG_ORGANIZATION,
        YOUNG_TOTAL_MAIL_LIMIT - 1,
    );
    await door.mail.supervisor.settled();
    const sent = door.sender.messages.length;
    const before = await pairCount(fx.db);
    const { result: refused, calls } = await captureConsole(
        'warn', () => door.handle(
            fx.db, invitationRequest(second, NEW, AT),
        ),
    );
    assertStrictEquals(refused.status, 503);
    assertEquals(await refused.json(), { error: YOUNG_UNAVAILABLE });
    assertStrictEquals(calls.length, 1);
    assertStrictEquals(calls[0]![0], YOUNG_CAP_LOGGED);
    const texts = textsOf(calls);
    assert(texts.some((text) => text.includes(requestIdOf(refused))));
    assert(!texts.some((text) => text.includes(NEW)));
    await door.mail.supervisor.settled();
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(door.sender.messages.length, sent);
    // An established organization still invites.
    const established = await door.handle(
        fx.db, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(established.status, 201);
    await established.body?.cancel();
    await door.mail.supervisor.settled();
    // The refusal spent none of the second organization's
    // counters: its address's, and its own.
    assertStrictEquals(
        admitsLeft(door.mail, second.organization, NEW),
        INVITATION_MAIL_LIMIT,
    );
    assertStrictEquals(
        roomOf(
            door.mail.caps.youngOrganization, second.organization,
            YOUNG_ORGANIZATION_MAIL_LIMIT,
        ),
        YOUNG_ORGANIZATION_MAIL_LIMIT,
    );
});

Deno.test('an already-accepted identity is 409, as today',
async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await seedSeat(fx.db, fx.organization, ann, 'member', SEATED_AT);
    const before = await pairCount(fx.db);
    const answer = await door.handle(
        fx.db, invitationRequest(fx, ANN, AT),
    );
    assertStrictEquals(answer.status, 409);
    assertEquals(await answer.json(), {
        error: 'no transition from accepted to pending'
            + ' for the admin',
    });
    await door.mail.supervisor.settled();
    assertEquals(door.sender.messages, []);
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(
        admitsLeft(door.mail, fx.organization, ANN),
        INVITATION_MAIL_LIMIT,
    );
});

Deno.test('a member, and a foreign path, are 403 before any read'
    + ' of an identity', async () => {
    const fx = await world();
    const elsewhere = await placeIn(fx.db);
    const door = mailHandler(alwaysSent);
    const member = await personHolding(fx.db, 'Bea', BEA);
    await seedSeat(fx.db, fx.organization, member, 'member', SEATED_AT);
    await personHolding(fx.db, 'Ann', ANN);
    const paths: string[] = [];
    const noted = notingReads(fx.db, paths);
    const before = await pairCount(fx.db);
    const asMember = await door.handle(noted, invitationRequest({
        organization: fx.organization,
        token: await organizationToken(member, fx.organization),
    }, NEW, AT));
    assertStrictEquals(asMember.status, 403);
    assertEquals(await asMember.json(), {
        error: 'forbidden: POST /organizations/' + fx.organization
            + '/invitations/ requires a role this principal lacks',
    });
    const foreign = await door.handle(noted, invitationRequest({
        organization: elsewhere.organization,
        token: fx.token,
    }, NEW, AT));
    assertStrictEquals(foreign.status, 403);
    assertEquals(await foreign.json(), {
        error: 'forbidden: path organization does not match'
            + ' the token organization',
    });
    assertEquals(
        paths.filter((path) => path.startsWith(IDENTITIES)), [],
    );
    await door.mail.supervisor.settled();
    assertEquals(door.sender.messages, []);
    assertStrictEquals(await pairCount(fx.db), before);
    for (const place of [fx, elsewhere]) {
        assertStrictEquals(
            admitsLeft(door.mail, place.organization, NEW),
            INVITATION_MAIL_LIMIT,
        );
    }
    // The note is live: an admitted invitation reads them.
    const admitted = await door.handle(
        noted, invitationRequest(fx, ANN, AT),
    );
    assertStrictEquals(admitted.status, 201);
    await admitted.body?.cancel();
    assert(paths.some((path) => path.startsWith(IDENTITIES)));
});

Deno.test('a handler that holds no mail answers 500 and lands'
    + ' nothing', async () => {
    const fx = await world();
    const before = await pairCount(fx.db);
    const { calls } = await captureConsole('error', async () => {
        const answer = await handleRequest(
            fx.db, invitationRequest(fx, NEW, AT),
        );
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

Deno.test('the 201 says the same of a new address as of a person'
    + ' with a password, but for the ids it names', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    const answers: WholeAnswer[] = [];
    for (const email of [NEW, ANN]) {
        const answer = await door.handle(
            fx.db, invitationRequest(fx, email, AT),
        );
        assertStrictEquals(answer.status, 201, email);
        const { identity_id: identityId } =
            await answer.clone().json() as MembershipEntity;
        assertMatch(identityId, IDENTIFIER);
        answers.push(await wholeAnswerOf(
            answer, new Map([[identityId, '<identity>']]),
        ));
    }
    assertEquals(answers[0], answers[1]);
});

// An invitee's identity PII slot is their own first
// statement's. A pending seat is no seat at the identity
// fence, so the organization admin who invited them names an
// identity outside the organization: neither a planted
// address nor an empty one lands, nor does a removal, and
// the address's holder stays the invitee by their seat's
// member PII.
Deno.test('an organization admin writes no identity PII for an'
    + ' invitee', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const invited = await door.handle(
        fx.db, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(invited.status, 201);
    const { identity_id: invitee } =
        await invited.json() as MembershipEntity;
    await door.mail.supervisor.settled();
    const planted = 'planted@example.com';
    const path = IDENTITIES + invitee + '/pii';
    const before = await ownerPairsOf(fx.db);
    for (const email of [planted, '']) {
        const answer = await door.handle(fx.db, apiRequest({
            method: 'PUT',
            path,
            token: fx.token,
            headers: { 'If-None-Match': '*' },
            body: { name: 'Planted', email, phone: '', bio: '' },
        }));
        assertStrictEquals(answer.status, 403, email);
        assertEquals(await answer.clone().json(), {
            error: 'forbidden: PUT ' + path
                + ' names an identity outside this organization',
        }, email);
        assertEquals(await landedBy(fx.db, answer), [], email);
    }
    const removal = await door.handle(fx.db, apiRequest({
        method: 'DELETE', path, token: fx.token,
    }));
    assertStrictEquals(removal.status, 403);
    assertEquals(await removal.clone().json(), {
        error: 'forbidden: DELETE ' + path
            + ' names an identity outside this organization',
    });
    assertEquals(await landedBy(fx.db, removal), []);
    assertEquals(await ownerPairsOf(fx.db), before);
    assertStrictEquals(
        await fx.db.messagePairs.getHeadPair(
            identityPrefixFor(invitee), PII_DOCUMENT_NAME,
        ),
        null,
    );
    assertEquals(
        await addressHolderOf(fx.db, NEW),
        { id: invitee, source: 'member-pii' },
    );
    assertStrictEquals(await addressHolderOf(fx.db, planted), undefined);
});

// A person an invitation made holds no password and no
// identity PII, so sign-in and forgot password, which read
// live identity PII alone, find no account at the address.
Deno.test('an invited person with no password is answered sign-in\'s'
    + ' 401 and forgot password\'s 202 with no mail', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    const invited = await door.handle(
        fx.db, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(invited.status, 201);
    await invited.body?.cancel();
    await door.mail.supervisor.settled();
    const invitations = door.sender.messages.length;
    assertStrictEquals(invitations, 1);
    const signInAs = (email: string): Promise<Response> => door.handle(
        fx.db,
        authorizeWith(
            basicAuthorization(email, PASSWORD),
            { method: 'password', client_id: CLIENT, ...CHALLENGE },
        ),
    );
    const { result: refusal } = await logged(
        () => signInAs('nobody@example.com'),
    );
    const expected = await wholeAnswerOf(refusal, new Map());
    assertStrictEquals(expected.status, 401);
    assertStrictEquals(expected.body, '{"error":"invalid_grant"}');
    const { result: signIn } = await logged(() => signInAs(NEW));
    assertEquals(await wholeAnswerOf(signIn, new Map()), expected);
    const forgot = (email: string): Promise<Response> => door.handle(
        fx.db, apiRequest({
            method: 'POST', path: FORGOT, body: { email },
        }),
    );
    await logged(async () => {
        const unmatched = await forgot(NEW);
        assertStrictEquals(unmatched.status, 202);
        await unmatched.body?.cancel();
        await door.mail.supervisor.settled();
    });
    assertStrictEquals(door.sender.messages.length, invitations);
    // The door is live: an account's address is mailed.
    await logged(async () => {
        const known = await forgot(ANN);
        assertStrictEquals(known.status, 202);
        await known.body?.cancel();
        await door.mail.supervisor.settled();
    });
    assertEquals(
        door.sender.messages.slice(invitations)
            .map((message) => message.to),
        [ANN],
    );
});

// The race the creation hold decides, ordered by the test:
// another organization's whole invitation lands after this
// one has read that no identity holds the address and
// before it takes the hold. Under the hold it reads again,
// finds that identity, lands nothing, and starts over: it
// attaches.
Deno.test('an invitation whose address gains an identity between'
    + ' its read and its hold attaches to it', async () => {
    const fx = await world();
    const elsewhere = await placeIn(fx.db);
    const door = mailHandler(alwaysSent);
    let winner: Response | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        winner = await door.handle(
            fx.db, invitationRequest(elsewhere, NEW, AT),
        );
    }]);
    const loser = await door.handle(
        raced, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(loser.status, 201);
    assert(winner !== undefined);
    assertStrictEquals(winner.status, 201);
    const won = await winner.json() as MembershipEntity;
    const lost = await loser.json() as MembershipEntity;
    assertStrictEquals(lost.identity_id, won.identity_id);
    assertEquals(
        await addressHolderOf(fx.db, NEW),
        { id: won.identity_id, source: 'member-pii' },
    );
    // The loser lands its own membership, its seat's member
    // PII, and a ticket of its own, and no identity.
    assertEquals(placesOf(await landedBy(fx.db, loser)), placesOf([
        { method: 'POST', path: MEMBERSHIPS_PATH + lost.id + '/' },
        { method: 'PUT', path: MEMBERSHIPS_PATH },
        { method: 'PUT', path: membershipProfilePathOf(lost.id) },
        { method: 'PUT', path: PASSWORD_TICKETS_PATH },
        { method: 'PUT', path: deliveriesPath(lost.id) },
    ]));
    await door.mail.supervisor.settled();
    assertEquals(
        door.sender.messages.map((message) => [
            message.to, linkOf(message).endsWith('&name'),
        ]),
        [[NEW, true], [NEW, true]],
    );
    assertStrictEquals(
        new Set(door.sender.messages.map(tokenOf)).size, 2,
    );
    // Counted once, whatever the attempts.
    assertStrictEquals(
        admitsLeft(door.mail, fx.organization, NEW),
        INVITATION_MAIL_LIMIT - 1,
    );
});

// The race of the same hold against a person with no
// identity PII: another organization's seat comes to hold the
// address after this invitation has read that no one does and
// before it takes the hold. Under the hold it reads again by
// member PII too, and attaches.
Deno.test('an invitation whose address gains a holder with no'
    + ' identity PII between its read and its hold attaches to them',
async () => {
    const fx = await world();
    const other = (await placeIn(fx.db)).organization;
    const door = mailHandler(alwaysSent);
    let seeded: Id | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        seeded = await seedUnwrittenInvitee(fx.db, other, NEW, AT);
    }]);
    const answer = await door.handle(
        raced, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(answer.status, 201);
    assert(seeded !== undefined);
    const membership = await answer.json() as MembershipEntity;
    assertStrictEquals(membership.identity_id, seeded);
    assertEquals(
        (await organizationMembershipHeads(
            fx.db, fx.organization, { kind: 'every' },
        ))
            .map((head) => membershipOfHead(head).identity_id)
            .filter((identityId) => identityId !== ADMIN),
        [seeded],
    );
    assertEquals(await holdersOf(fx.db, NEW), []);
});

// One person with no identity PII whose two seats hold two
// addresses is the store's fault: an invitation of either is a
// 500 that lands and sends nothing, and one of an address that
// names neither is answered as if the fault were not there.
Deno.test('an invitation of an address two seats of one person'
    + ' disagree on is a 500 that lands and sends nothing', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const first = 'first@example.com';
    const second = 'second@example.com';
    const third = 'third@example.com';
    const faulted = await seedUnwrittenInvitee(
        fx.db, (await placeIn(fx.db)).organization, first, AT,
    );
    const elsewhere = (await placeIn(fx.db)).organization;
    await landMembership(
        fx.db, elsewhere, faulted, 'pending', 'member', AT,
    );
    await landMemberPii(fx.db, elsewhere, faulted, {
        name: '', email: second, phone: '', bio: '',
    });
    const fault = 'identity ' + faulted
        + ' holds member PII of two addresses';
    for (const email of [first, second]) {
        const before = await ownerPairsOf(fx.db);
        const { result: answer, lines } = await logged(
            () => door.handle(fx.db, invitationRequest(fx, email, AT)),
        );
        assertStrictEquals(answer.status, 500, email);
        assertEquals(await answer.json(), { error: 'internal error' });
        assertStrictEquals(lines.length, 1, email);
        const [label, , failure] = lines[0]!;
        assertStrictEquals(label, 'request failed');
        assert(failure instanceof Error);
        assertStrictEquals(failure.message, fault);
        const texts = textsOf(lines);
        for (const address of [first, second]) {
            assert(
                !texts.some((text) => text.includes(address)),
                'a log line holds an address',
            );
        }
        assertEquals(await ownerPairsOf(fx.db), before, email);
        await door.mail.supervisor.settled();
        assertEquals(door.sender.messages, [], email);
    }
    const { result: answer, lines } = await logged(
        () => door.handle(fx.db, invitationRequest(fx, third, AT)),
    );
    assertStrictEquals(answer.status, 201);
    const membership = await answer.clone().json() as MembershipEntity;
    assert(membership.identity_id !== faulted, 'the faulted person');
    assertStrictEquals(
        (await landedBy(fx.db, answer))
            .filter((row) => row.path === IDENTITIES).length,
        1,
    );
    assertEquals(lines, []);
    await door.mail.supervisor.settled();
    assertEquals(
        door.sender.messages.map((message) => message.to), [third],
    );
});

// A second organization invites a person with no identity
// PII, typed in another case: it attaches to the identity the
// first one's seat holds, mints none, and the link asks for a
// name. Revoked and invited again, it is the same identity.
Deno.test('an invitation finds a person with no identity PII by'
    + ' another organization\'s seat, in any case', async () => {
    const fx = await world();
    const other = (await placeIn(fx.db)).organization;
    const door = mailHandler(alwaysSent);
    const seeded = await seedUnwrittenInvitee(fx.db, other, NEW, AT);
    const answer = await door.handle(
        fx.db, invitationRequest(fx, NEW.toUpperCase(), stampOf(1)),
    );
    assertStrictEquals(answer.status, 201);
    const membership = await answer.clone().json() as MembershipEntity;
    assertStrictEquals(membership.identity_id, seeded);
    const rows = await landedBy(fx.db, answer);
    assertEquals(rows.filter((row) => row.path === IDENTITIES), []);
    assertEquals(
        rows.filter((row) => row.path === identityPrefixFor(seeded)),
        [],
    );
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 1);
    const message = door.sender.messages[0]!;
    assertStrictEquals(message.to, NEW);
    assert(linkOf(message).endsWith('&name'), 'the link asks a name');
    await revoked(fx, fx, membership.id, stampOf(2));
    const again = await door.handle(
        fx.db, invitationRequest(fx, NEW, stampOf(3)),
    );
    assertStrictEquals(again.status, 201);
    const reinvited = await again.json() as MembershipEntity;
    assertStrictEquals(reinvited.identity_id, seeded);
});

// K2: a person who erased their identity PII is never found
// by a seat's member PII. Invited again at their old address,
// the address is a new person's, and the erased account's
// password signs no one in.
Deno.test('an erased person invited again at their old address is a'
    + ' new person', async () => {
    const fx = await world();
    const other = (await placeIn(fx.db)).organization;
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    await landMembership(fx.db, other, ann, 'accepted', 'member', AT);
    await landMemberPii(fx.db, other, ann, {
        name: 'Ann', email: ANN, phone: '', bio: '',
    });
    await removedPii(fx.db, ann);
    const answer = await door.handle(
        fx.db, invitationRequest(fx, ANN, AT),
    );
    assertStrictEquals(answer.status, 201);
    const membership = await answer.json() as MembershipEntity;
    assertMatch(membership.identity_id, IDENTIFIER);
    assert(membership.identity_id !== ann, 'the erased account');
    const { result: signIn } = await logged(() => door.handle(
        fx.db,
        authorizeWith(
            basicAuthorization(ANN, 'an old password'),
            { method: 'password', client_id: CLIENT, ...CHALLENGE },
        ),
    ));
    assertStrictEquals(signIn.status, 401);
    assertStrictEquals(await signIn.text(), '{"error":"invalid_grant"}');
});

Deno.test('an address that changes hands under three attempts is'
    + ' 409 and lands nothing', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const taken = generateIdentifier();
    const retaken = generateIdentifier();
    const raced = pausedBeforeTransactions(fx.db, [
        () => seedPersonIdentity(fx.db, taken, piiOf('', NEW)),
        () => removedPii(fx.db, taken),
        () => seedPersonIdentity(fx.db, retaken, piiOf('', NEW)),
    ]);
    const { result: answer, lines } = await logged(
        () => door.handle(raced, invitationRequest(fx, NEW, AT)),
    );
    assertStrictEquals(answer.status, 409);
    assertEquals(await answer.json(), {
        error: 'the invitation contended; retry',
    });
    assertEquals(await landedBy(fx.db, answer), []);
    await door.mail.supervisor.settled();
    assertEquals(door.sender.messages, []);
    assertEquals(await ticketsOf(fx.db), []);
    for (const identityId of [taken, retaken]) {
        assertStrictEquals(
            await invitationStateOf(
                fx.db, membershipNameOf(fx.organization, identityId),
            ),
            undefined,
        );
    }
    assertEquals(lines, []);
    assertStrictEquals(
        admitsLeft(door.mail, fx.organization, NEW),
        INVITATION_MAIL_LIMIT - 1,
    );
});

// A double submit: two invitations of one address from one
// organization, the second read before the first takes the
// hold, which the test orders by landing the first whole
// between the second's read and its transaction. The second
// finds the first one's pending invitation and is served it,
// whether the address was new or held by a person with a
// password, so the two late answers say the same.
async function doubleSubmitted(
    fx: World,
    door: ReturnType<typeof mailHandler>,
    email: string,
    at: string,
): Promise<{ first: Response; late: Response }> {
    let first: Response | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        first = await door.handle(
            fx.db, invitationRequest(fx, email, at),
        );
    }]);
    const late = await door.handle(
        raced, invitationRequest(fx, email, at),
    );
    assert(first !== undefined);
    return { first, late };
}

Deno.test('a double-submitted invitation is served the first one'
    + ' alike for a new address and a person with a password',
async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    await withCredential(fx.db, ann, 'set');
    const lates: WholeAnswer[] = [];
    for (const email of [NEW, ANN]) {
        const { first, late } = await doubleSubmitted(
            fx, door, email, AT,
        );
        assertStrictEquals(first.status, 201, email);
        const won = await first.json() as MembershipEntity;
        assertStrictEquals(late.status, 200, email);
        assertEquals(await landedBy(fx.db, late), [], email);
        lates.push(await wholeAnswerOf(
            late, new Map([[won.identity_id, '<identity>']]),
        ));
    }
    assertEquals(lates[0], lates[1]);
    await door.mail.supervisor.settled();
    assertEquals(
        door.sender.messages.map((message) => message.to),
        [NEW, ANN],
    );
});

Deno.test('a double-submitted invitation of a revoked one is served'
    + ' the first, never 412', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const ann = await personHolding(fx.db, 'Ann', ANN);
    const name = membershipNameOf(fx.organization, ann);
    const invited = await door.handle(
        fx.db, invitationRequest(fx, ANN, stampOf(1)),
    );
    assertStrictEquals(invited.status, 201);
    await invited.body?.cancel();
    await revoked(fx, fx, name, stampOf(2));
    const { first, late } = await doubleSubmitted(
        fx, door, ANN, stampOf(3),
    );
    assertStrictEquals(first.status, 201);
    const won = await first.json() as MembershipEntity;
    assertStrictEquals(won.state, 'pending');
    assert(late.status !== 412, 'a POST that sent no precondition');
    assertStrictEquals(late.status, 200);
    assertEquals(await late.json(), won);
    assertEquals(await landedBy(fx.db, late), []);
    await door.mail.supervisor.settled();
    assertStrictEquals(door.sender.messages.length, 2);
});

// The statement is whole or absent: the ledger refuses each
// attempt's execution and its one retry, three attempts in
// all, and no part of it rests.
const REFUSED_EVERY_ATTEMPT = 3 * 2;

Deno.test('a statement the ledger refuses lands no part of it and'
    + ' sends nothing', async () => {
    const fx = await world();
    const door = mailHandler(alwaysSent);
    const rung = fx.bells.length;
    fx.backend.refuseNextSuccessions(REFUSED_EVERY_ATTEMPT);
    const answer = await door.handle(
        fx.db, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(answer.status, 409);
    assertEquals(await landedBy(fx.db, answer), []);
    assertEquals(await answer.json(), {
        error: 'the invitation contended; retry',
    });
    assertStrictEquals(await addressHolderOf(fx.db, NEW), undefined);
    assertEquals(await ticketsOf(fx.db), []);
    await door.mail.supervisor.settled();
    assertEquals(door.sender.messages, []);
    assertEquals(fx.bells.slice(rung), []);
    // The same request, sent again, lands whole.
    const again = await door.handle(
        fx.db, invitationRequest(fx, NEW, AT),
    );
    assertStrictEquals(again.status, 201);
    const { identity_id: identityId } =
        await again.json() as MembershipEntity;
    assertEquals(
        await addressHolderOf(fx.db, NEW),
        { id: identityId, source: 'member-pii' },
    );
});

// The seed's one pending invitation lands through a door of
// its own, with no mail: its statement is the received
// pair, the pending membership, and the seat's member PII.
Deno.test('the seed\'s invitation lands as its pair, its pending seat,'
    + ' and the seat\'s member PII, with no ticket or delivery',
async () => {
    const db = await sharedMockDb();
    const rows = await ownerPairsOf(db);
    const pending = rows.filter((row) =>
        row.path === MEMBERSHIPS_PATH
        && row.method === 'PUT'
        && bodyOf(row.response)['state'] === 'pending'
    );
    assertStrictEquals(pending.length, 1);
    const invitation = pending[0]!;
    assertEquals(
        shapesOf(rows.filter(
            (row) => row.operation_id === invitation.operation_id,
        )),
        shapesOf([
            { method: 'POST',
                path: MEMBERSHIPS_PATH + invitation.name + '/',
                name: 'pending' },
            { method: 'PUT', path: MEMBERSHIPS_PATH,
                name: invitation.name },
            { method: 'PUT',
                path: membershipProfilePathOf(invitation.name),
                name: PII_DOCUMENT_NAME },
        ]),
    );
    assertEquals(
        rows.filter((row) => row.path === PASSWORD_TICKETS_PATH),
        [],
    );
    assertEquals(
        rows.filter((row) => row.path.endsWith('/deliveries/')),
        [],
    );
});
