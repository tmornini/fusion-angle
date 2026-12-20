import {
    assert,
    assertEquals,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import {
    VISIBLE_PAIR_COLUMNS,
    type DbAdapter,
} from '../api/db.ts';
import {
    mintAccessToken,
    TOKEN_AUDIENCE,
} from '../api/access-token.ts';
import { addressHolderOf } from '../api/address-holder.ts';
import { basicAuthorization } from '../api/authentication.ts';
import type { MailMessage } from '../api/mail.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import {
    attemptFor,
    formWriteMessagePair,
    type MessagePair,
    PII_DOCUMENT_NAME,
    runWrite,
} from '../api/message-pair.ts';
import { CREDENTIAL_DETAIL_PATTERN } from '../api/family-registry.ts';
import {
    credentialsPrefixFor,
    currentPasswordCredential,
    deriveCredentialHeadsFor,
    deriveIdentityPiiRows,
    identityPrefixFor,
} from '../api/derive-identity-spine.ts';
import {
    tokenHeadsFor,
    tokensPrefixFor,
} from '../api/derive-identity-tokens.ts';
import { bodyOf } from '../api/derive-documents.ts';
import {
    PASSWORD_TICKETS_PATH,
    passwordTicketNameOf,
} from '../api/password-tickets.ts';
import { mintSignUpToken } from '../api/sign-up-links.ts';
import { withApiResponseDefaults } from '../server/http-server.ts';
import { decodeAccessToken } from
    '../shared/access-token-decode.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { sha256Bytes, sha256Hex } from '../shared/digest.ts';
import { verifierOf } from '../shared/http-message/credentials.ts';
import {
    generateIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import {
    NEW_PASSWORD_MIN_LENGTH,
    setPasswordHasher,
    verifyPassword,
} from '../shared/password-hash.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { generateSecret } from '../shared/secret.ts';
import { PERSON_NAME_REFUSED } from '../shared/text-rules.ts';
import {
    MS_PER_SECOND,
    nowEpochSeconds,
    nowUtc,
    resetClock,
    setClockForTest,
    SYSTEM_MEMBER_ID,
    type Id,
    type MessagePairEntity,
} from '../shared/types.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    NAMES_ACCEPTED,
    NAMES_REFUSED,
} from './fixtures/display-names.ts';
import { insideHold } from './fixtures/inside-hold.ts';
import {
    MAIL_TEST_ORIGIN,
    mailHandler,
} from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { pausedBeforeTransactions } from
    './fixtures/paused-before-transactions.ts';
import {
    apiRequest,
    invitationLatched,
    refreshTokenFromSetCookie,
} from './http-fixtures.ts';
import {
    identityPiiRemovalOf,
    seedIdentityCredential,
    seedIdentityPii,
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
    seedUnwrittenInvitee,
} from './membership-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { testScryptHash } from './scrypt-test-hash.ts';
import { seedOrganizationDocument } from './test-fixtures.ts';
import { organizationToken } from './token-fixtures.ts';

// The set-password redemption: the holder of a mailed link
// presents its token and a new password at authorize, and one
// statement lands the credential, the code, the ticket's
// DELETE, and their identity PII where the person held none.
// The credential it lands ends every other session: each
// token names the credential its session was born from, and
// the refresh, exchange, and code doors refuse one that is no
// longer current. Each ticket here is minted through the
// forgot door, or for a person with no identity PII through a
// Resend, and read from the mail it sends.

const FORGOT = '/authentication/password-tickets/';
const AUTHORIZE = '/authentication/authorize';
const TOKEN = '/authentication/token';
const AUTHORIZE_PATH = '/authentication/authorize/';
const CODES_PATH = '/authentication/authorization-codes/';
const LINK_START = MAIL_TEST_ORIGIN
    + '/auth/set-password.html#token=';
// A link's token: 32 random bytes in unpadded base64url.
const LINK_TOKEN = /#token=([A-Za-z0-9_-]{43})(&name)?$/;
const CLIENT = 'web-app';
const VERIFIER = 'pkce-verifier-set-password';
const CHALLENGE = {
    code_challenge: bytesToBase64Url(await sha256Bytes(VERIFIER)),
    code_challenge_method: 'S256',
};
// How long a forgot ticket lives, and an access token.
const TICKET_LIFETIME_SECONDS = 60 * 60;
const ACCESS_TTL_SECONDS = 15 * 60;
// What each answer may carry that no two answers share: the
// id the server mints for each request, and the listener's
// clock. Each is normalized to its name, never dropped.
const VARYING: ReadonlySet<string> = new Set(['request-id', 'date']);
const IDENTIFIER = /^[A-Za-z0-9_-]{22}$/;
// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';

const ANN = 'ann@example.com';
const BO = 'bo@example.com';
const PHONE = '555-0100';
const BIO = 'Ann bio';
const OLD = 'an old password';
const NEW = 'a new passphrase';
// The least a new password holds, in code points.
const MINIMUM = 15;
const SHORT = 'fourteen chars';

Deno.test.afterEach(() => {
    resetClock();
    setPasswordHasher(testScryptHash);
});

type Door = ReturnType<typeof mailHandler>;

type Pii = {
    name: string; email: string; phone: string; bio: string;
};

function piiOf(name: string): Pii {
    return { name, email: ANN, phone: PHONE, bio: BIO };
}

async function freshDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    return db;
}

// A person holding `email`, with the old password.
async function personNamed(
    db: MemoryDbAdapter,
    name: string,
    email = ANN,
): Promise<Id> {
    const id = generateIdentifier();
    await seedPersonIdentity(db, id, { ...piiOf(name), email });
    await seedIdentityCredential(
        db, id, generateIdentifier(), {
            identity_id: id,
            kind: 'password',
            status: 'set',
            at: '2026-06-03T00:00:00.000000Z',
        },
        await testHashPassword(OLD),
    );
    return id;
}

type World = {
    readonly db: MemoryDbAdapter;
    readonly door: Door;
    readonly ann: Id;
};

async function world(name: string): Promise<World> {
    const db = await freshDb();
    return {
        db,
        door: mailHandler(alwaysSent),
        ann: await personNamed(db, name),
    };
}

// A world whose person is a member of an organization that
// has an organization admin, who reaches her credentials as
// a co-member.
async function seatedWorld(name: string): Promise<World & {
    readonly organization: Id;
    readonly adminToken: string;
}> {
    const fx = await world(name);
    const organization = generateIdentifier();
    await seedOrganizationDocument(fx.db, organization, 'Alpha');
    await seedPersonIdentity(fx.db, ADMIN, {
        name: 'Admin', email: 'admin@example.com',
        phone: '', bio: '',
    });
    await seedSeat(fx.db, organization, ADMIN, 'admin', SEATED_AT);
    await seedSeat(fx.db, organization, fx.ann, 'member', SEATED_AT);
    return {
        ...fx,
        organization,
        adminToken: await organizationToken(ADMIN, organization),
    };
}

// A world whose person holds no identity PII: invited to
// Alpha, whose organization admin is ADMIN, as an invitation
// of a new address leaves them, and `token`, the link a Resend
// of that invitation mails them. `resend` sends the same Resend
// again and answers the token of the link it mails.
async function unwrittenWorld(): Promise<World & {
    readonly organization: Id;
    readonly adminToken: string;
    readonly token: string;
    resend(): Promise<string>;
}> {
    const db = await freshDb();
    const door = mailHandler(alwaysSent);
    const organization = generateIdentifier();
    await seedOrganizationDocument(db, organization, 'Alpha');
    await seedPersonIdentity(db, ADMIN, {
        name: 'Admin', email: 'admin@example.com',
        phone: '', bio: '',
    });
    await seedSeat(db, organization, ADMIN, 'admin', SEATED_AT);
    const ann = await seedUnwrittenInvitee(db, organization, ANN, SEATED_AT);
    const adminToken = await organizationToken(ADMIN, organization);
    const name = membershipNameOf(organization, ann);
    const resend = async (): Promise<string> => {
        const head = await db.messagePairs.getHeadPair(
            MEMBERSHIPS_PATH, name,
        );
        if (head === null) throw new Error('no invitation ' + name);
        const before = door.sender.messages.length;
        const { result: response } = await logged(async () => {
            const answer = await door.handle(db, apiRequest({
                method: 'POST',
                path: '/organizations/' + organization
                    + '/invitations/' + name + '/deliveries/',
                token: adminToken,
                headers: { 'If-Match': '"' + head.id + '"' },
                body: { at: nowUtc() },
            }));
            await door.mail.supervisor.settled();
            return answer;
        });
        assertStrictEquals(response.status, 201);
        await response.body?.cancel();
        assertStrictEquals(door.sender.messages.length, before + 1);
        return tokenOf(door.sender.messages.at(-1)!);
    };
    return {
        db,
        door,
        ann,
        organization,
        adminToken,
        token: await resend(),
        resend,
    };
}

// The organization admin's revocation of the unwritten
// person's invitation, through the door.
async function invitationRevoked(
    fx: Awaited<ReturnType<typeof unwrittenWorld>>,
): Promise<void> {
    const revoked = await fx.door.handle(
        fx.db,
        await invitationLatched(fx.db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + fx.organization
                + '/invitations/'
                + membershipNameOf(fx.organization, fx.ann),
            token: fx.adminToken,
            body: { state: 'revoked', at: nowUtc() },
        })),
    );
    assertStrictEquals(revoked.status, 200);
    await revoked.body?.cancel();
}

// Seat `id` in an organization of its own. An exchange that
// names no organization is scoped to the subject's seat, and
// refused to a subject with none.
async function seatAlone(db: MemoryDbAdapter, id: Id): Promise<void> {
    const organization = generateIdentifier();
    await seedOrganizationDocument(db, organization, 'Own');
    await seedSeat(db, organization, id, 'member', SEATED_AT);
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

// One request through the door, and what it logged.
async function sent(
    fx: { readonly door: Door },
    db: DbAdapter,
    request: Request,
): Promise<{ response: Response; lines: unknown[][] }> {
    const { result, lines } = await logged(
        () => fx.door.handle(db, request),
    );
    return { response: result, lines };
}

// The token of a link the forgot door mails for `email`.
async function linkToken(fx: World, email = ANN): Promise<string> {
    const before = fx.door.sender.messages.length;
    const { result: response } = await logged(async () => {
        const answer = await fx.door.handle(fx.db, apiRequest({
            method: 'POST', path: FORGOT, body: { email },
        }));
        await fx.door.mail.supervisor.settled();
        return answer;
    });
    assertStrictEquals(response.status, 202);
    const message = fx.door.sender.messages[before];
    assert(message !== undefined, 'the door mailed a link');
    return tokenOf(message);
}

// The token of the set-password link `message` holds.
function tokenOf(message: MailMessage): string {
    const start = message.text.indexOf(LINK_START);
    assert(start >= 0, 'the message holds a link');
    const link = message.text.slice(start).split(/\s/)[0]!;
    const match = LINK_TOKEN.exec(link);
    if (match === null || match[1] === undefined) {
        throw new Error('no token in the link');
    }
    return match[1];
}

function authorizeWith(
    authorization: string | undefined,
    body: Record<string, unknown>,
): Request {
    return apiRequest({
        method: 'POST',
        path: AUTHORIZE,
        headers: authorization === undefined
            ? {}
            : { authorization },
        body,
    });
}

function redemption(
    token: string,
    password: string,
    extra: Record<string, unknown>,
): Request {
    return authorizeWith(basicAuthorization(token, password), {
        method: 'set-password',
        client_id: CLIENT,
        ...CHALLENGE,
        ...extra,
    });
}

function signIn(email: string, password: string): Request {
    return authorizeWith(basicAuthorization(email, password), {
        method: 'password', client_id: CLIENT, ...CHALLENGE,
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

type Session = {
    readonly access: string;
    readonly refresh: string;
};

function codeGrant(code: string): Request {
    return apiRequest({
        method: 'POST',
        path: TOKEN,
        headers: { authorization: basicAuthorization(code, VERIFIER) },
        body: { grant_type: 'authorization_code', client_id: CLIENT },
    });
}

// The code grant an authorize answer's code redeems.
async function sessionOf(
    fx: World,
    authorized: Response,
): Promise<Session> {
    assertStrictEquals(authorized.status, 200);
    const code = authParamOf(authorized, 'code');
    const { response } = await sent(fx, fx.db, codeGrant(code));
    assertStrictEquals(response.status, 200);
    return {
        access: authParamOf(response, 'access_token'),
        refresh: refreshTokenFromSetCookie(response),
    };
}

function refreshWith(refresh: string): Request {
    return apiRequest({
        method: 'POST',
        path: TOKEN,
        headers: { cookie: 'refresh_token=' + refresh },
        body: { grant_type: 'refresh' },
    });
}

// The exchange door: a bearer exchanged for a pair of its
// own, as the web client does at boot.
function exchangeWith(bearer: string): Request {
    return apiRequest({
        method: 'POST',
        path: TOKEN,
        token: bearer,
        body: { grant_type: 'token-exchange' },
    });
}

type WholeAnswer = {
    readonly status: number;
    readonly headers: readonly (readonly [string, string])[];
    readonly body: string;
};

// The whole answer a caller sees, as the listener sends it,
// with each varying header's value replaced by its name.
async function wholeAnswerOf(response: Response): Promise<WholeAnswer> {
    const answered = withApiResponseDefaults(response);
    const requestId = answered.headers.get('request-id');
    assert(requestId !== null && IDENTIFIER.test(requestId));
    return {
        status: answered.status,
        headers: [...answered.headers].map(
            ([name, value]): readonly [string, string] => [
                name, VARYING.has(name) ? '<' + name + '>' : value,
            ],
        ).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
        body: await answered.text(),
    };
}

// Sign-in's refusal, whole: a password that matches nothing.
async function signInRefusal(fx: World): Promise<WholeAnswer> {
    const { response } = await sent(
        fx, fx.db, signIn('nobody@example.com', 'not the password'),
    );
    return wholeAnswerOf(response);
}

function requestIdOf(response: Response): string {
    const requestId = response.headers.get('request-id');
    if (requestId === null) throw new Error('no request id');
    return requestId;
}

// The ledger rows a request landed, by the id the server
// minted for it, which every row it forms carries.
async function landedBy(
    db: MemoryDbAdapter,
    response: Response,
): Promise<MessagePairEntity[]> {
    const requestId = requestIdOf(response);
    return (await ownerPairsOf(db)).filter(
        (row) => row.response.includes(requestId),
    );
}

async function pairCount(db: MemoryDbAdapter): Promise<number> {
    return (await ownerPairsOf(db)).length;
}

async function piiHead(
    db: MemoryDbAdapter,
    id: Id,
): Promise<{
    readonly id: Id;
    readonly method: string;
    readonly requester: Id;
    readonly state: Record<string, unknown>;
}> {
    const head = await db.messagePairs.getHeadPair(
        identityPrefixFor(id), PII_DOCUMENT_NAME,
    );
    if (head === null) throw new Error('no PII head');
    return {
        id: head.id,
        method: head.method,
        requester: head.requester_identity_id,
        state: head.method === 'PUT' ? bodyOf(head.response) : {},
    };
}

async function ticketMethod(
    db: MemoryDbAdapter,
    token: string,
): Promise<string> {
    const head = await db.messagePairs.getHeadPair(
        PASSWORD_TICKETS_PATH, await passwordTicketNameOf(token),
    );
    if (head === null) throw new Error('no ticket');
    return head.method;
}

// The adapter as the door sees it, except that each of the
// first `times` statements it runs first runs `between`. A
// redemption runs one statement an attempt, after its
// verdict, so `between` is a write that lands between the
// two. `between` writes through `db` itself.
function interleaved(
    db: MemoryDbAdapter,
    times: number,
    between: () => Promise<void>,
): DbAdapter {
    let left = times;
    return new Proxy(db, {
        get(target, key) {
            if (key === 'executeLedger') {
                return async (
                    ...statement: Parameters<DbAdapter['executeLedger']>
                ) => {
                    if (left > 0) {
                        left -= 1;
                        await between();
                    }
                    return target.executeLedger(...statement);
                };
            }
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

function piiPath(id: Id): string {
    return '/identities/' + id + '/pii';
}

// The person removes their own PII.
async function piiRemoved(
    fx: {
        readonly door: Door;
        readonly db: MemoryDbAdapter;
        readonly organization: Id;
    },
    id: Id,
): Promise<void> {
    const erased = await fx.door.handle(fx.db, apiRequest({
        method: 'DELETE', path: piiPath(id),
        token: await organizationToken(id, fx.organization),
    }));
    assertStrictEquals(erased.status, 204);
}

Deno.test('the link sets the password: the new one signs in,'
    + ' the old one stops, and the new credential is current',
async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    const before = nowUtc();
    const { response, lines } = await sent(
        fx, fx.db, redemption(token, NEW, {}),
    );
    const after = nowUtc();
    assertStrictEquals(response.status, 200);
    assertEquals(lines, []);
    // The statement's rows, each with its latch: the
    // credential and the code are born, and the ticket's
    // DELETE follows the head the verdict read.
    const rows = await landedBy(fx.db, response);
    const code = authParamOf(response, 'code');
    const ticket = (await ownerPairsOf(fx.db)).find((row) =>
        row.path === PASSWORD_TICKETS_PATH && row.method === 'PUT');
    assert(ticket !== undefined);
    const credential = rows.find(
        (row) => row.path === credentialsPrefixFor(fx.ann),
    );
    assert(credential !== undefined);
    assertEquals(
        rows.map((row) => [
            row.method, row.path, row.name, row.supersedes,
            row.requester_identity_id,
        ]).sort(),
        [
            [
                'DELETE', PASSWORD_TICKETS_PATH,
                await passwordTicketNameOf(token), ticket.id, fx.ann,
            ],
            ['POST', AUTHORIZE_PATH, '', NIL_IDENTIFIER, fx.ann],
            [
                'PUT', CODES_PATH, await sha256Hex(code),
                NIL_IDENTIFIER, fx.ann,
            ],
            [
                'PUT', credentialsPrefixFor(fx.ann), credential.name,
                NIL_IDENTIFIER, fx.ann,
            ],
        ].sort(),
    );
    // The credential is server-formed: a set under a fresh
    // cid at the ticket's identity, with an empty request,
    // stamped with the request, its verifier in its
    // response secrets.
    assertMatch(credential.name, IDENTIFIER);
    assertStrictEquals(credential.request, '');
    const state = bodyOf(credential.response);
    const { at, ...rest } = state;
    assertEquals(rest, {
        id: credential.name,
        identity_id: fx.ann,
        kind: 'password',
        status: 'set',
    });
    assert(typeof at === 'string' && at > before && at < after);
    const verifier = verifierOf(
        new TextEncoder().encode(credential.response_secrets),
    );
    assert(verifier !== null);
    assert(await verifyPassword(NEW, verifier));
    // By ledger order the new credential is current.
    const current = currentPasswordCredential(
        await deriveCredentialHeadsFor(fx.db, fx.ann),
    );
    assert(current !== null);
    assertStrictEquals(current.entity.id, credential.name);
    assertStrictEquals(current.pairId, credential.id);
    // The code names the credential beside it, and is the
    // person's session, which names it too.
    const stored = rows.find((row) => row.path === CODES_PATH);
    assert(stored !== undefined);
    assertEquals(bodyOf(stored.response), {
        client_id: CLIENT,
        credential_id: credential.name,
        code_challenge: CHALLENGE.code_challenge,
    });
    const session = await sessionOf(fx, response);
    assertStrictEquals(decodeAccessToken(session.access).sub, fx.ann);
    for (const minted of [session.access, session.refresh]) {
        assertStrictEquals(
            decodeAccessToken(minted).credential, credential.name,
        );
    }
    // The old password stops; the new one signs in.
    const stale = await sent(fx, fx.db, signIn(ANN, OLD));
    assertStrictEquals(stale.response.status, 401);
    const fresh = await sent(fx, fx.db, signIn(ANN, NEW));
    assertStrictEquals(fresh.response.status, 200);
});

Deno.test('a second redemption is the uniform 401 and stores'
    + ' nothing', async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    const first = await sent(fx, fx.db, redemption(token, NEW, {}));
    assertStrictEquals(first.response.status, 200);
    const before = await pairCount(fx.db);
    const second = await sent(
        fx, fx.db, redemption(token, 'another passphrase', {}),
    );
    assertEquals(
        await wholeAnswerOf(second.response),
        await signInRefusal(fx),
    );
    assertStrictEquals(await pairCount(fx.db), before);
    // The password the first redemption set still stands.
    const kept = await sent(fx, fx.db, signIn(ANN, NEW));
    assertStrictEquals(kept.response.status, 200);
});

Deno.test('two concurrent redemptions of one token land one'
    + ' session and one credential', async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    const credentialsBefore =
        (await deriveCredentialHeadsFor(fx.db, fx.ann)).length;
    const { result: answers } = await logged(() => Promise.all([
        fx.door.handle(fx.db, redemption(token, NEW, {})),
        fx.door.handle(
            fx.db, redemption(token, 'another passphrase', {}),
        ),
    ]));
    assertEquals(
        answers.map((answer) => answer.status).sort(), [200, 401],
    );
    const loser = answers.find((answer) => answer.status === 401)!;
    assertEquals(await landedBy(fx.db, loser), []);
    assertEquals(
        await wholeAnswerOf(loser), await signInRefusal(fx),
    );
    assertStrictEquals(
        (await deriveCredentialHeadsFor(fx.db, fx.ann)).length,
        credentialsBefore + 1,
    );
    const codes = (await ownerPairsOf(fx.db)).filter(
        (row) => row.path === CODES_PATH,
    );
    assertStrictEquals(codes.length, 1);
});

// The loser's statement is refused by the ticket's latch,
// and its retry reads a spent ticket.
Deno.test('a redemption whose ticket is spent between its'
    + ' verdict and its statement is the uniform 401 and lands'
    + ' nothing', async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    let winner: Response | undefined;
    const raced = interleaved(fx.db, 1, async () => {
        winner = await fx.door.handle(
            fx.db, redemption(token, NEW, {}),
        );
    });
    const loser = await sent(
        fx, raced, redemption(token, 'another passphrase', {}),
    );
    assert(winner !== undefined);
    assertStrictEquals(winner.status, 200);
    assertEquals(await landedBy(fx.db, loser.response), []);
    assertEquals(loser.lines.map((line) => line[0]), [
        'authentication failed',
    ]);
    assertEquals(
        await wholeAnswerOf(loser.response), await signInRefusal(fx),
    );
    const current = currentPasswordCredential(
        await deriveCredentialHeadsFor(fx.db, fx.ann),
    );
    assert(current !== null);
    const [credential] = (await landedBy(fx.db, winner)).filter(
        (row) => row.path === credentialsPrefixFor(fx.ann),
    );
    assertStrictEquals(current.pairId, credential?.id);
    const kept = await sent(fx, fx.db, signIn(ANN, NEW));
    assertStrictEquals(kept.response.status, 200);
});

// Two live links for one named person, the second redeemed
// between the first's verdict and its statement. Each ticket
// is its own, so both land; the first lands later, so its
// credential stands by ledger order. Exactly one code
// exchanges, and the other is the code door's one 401.
Deno.test('two live links redeemed at once both set, and only'
    + ' one code exchanges', async () => {
    const fx = await world('Ann');
    const first = await linkToken(fx);
    const second = await linkToken(fx);
    let inner: Response | undefined;
    const raced = interleaved(fx.db, 1, async () => {
        inner = await fx.door.handle(
            fx.db, redemption(second, 'the second passphrase', {}),
        );
    });
    const outer = await sent(
        fx, raced, redemption(first, 'the first passphrase', {}),
    );
    assert(inner !== undefined);
    assertStrictEquals(outer.response.status, 200);
    assertStrictEquals(inner.status, 200);
    const exchanged: Response[] = [];
    for (const authorized of [outer.response, inner]) {
        const { response } = await sent(
            fx, fx.db, codeGrant(authParamOf(authorized, 'code')),
        );
        exchanged.push(response);
    }
    assertEquals(
        exchanged.map((response) => response.status),
        [200, 401],
    );
    await exchanged[0]?.body?.cancel();
    const unknown = await sent(
        fx, fx.db, codeGrant('no-such-code'),
    );
    assertEquals(
        await wholeAnswerOf(exchanged[1]!),
        await wholeAnswerOf(unknown.response),
    );
});

// Unknown, the empty token, spent, expired, superseded, and
// a person whose address is gone: one answer, sign-in's own,
// and the kind in the log alone, with a name sent or none.
// The ticket is judged before the name rule, whose 400 would
// say the person holds identity PII.
Deno.test('every refused ticket answers sign-in\'s 401, whole,'
    + ' stores nothing, and logs its kind', async () => {
    const fx = await seatedWorld('Ann');
    const expected = await signInRefusal(fx);
    assertStrictEquals(expected.status, 401);
    assertStrictEquals(expected.body, '{"error":"invalid_grant"}');
    const superseded = await linkToken(fx);
    const spent = await linkToken(fx);
    const redeemed = await sent(
        fx, fx.db, redemption(spent, NEW, {}),
    );
    assertStrictEquals(redeemed.response.status, 200);
    const cases: [string, string][] = [
        ['unknown', generateSecret()],
        ['unknown', ''],
        ['spent', spent],
        ['superseded', superseded],
    ];
    const password = 'yet another passphrase';
    const extras = [{}, { name: 'Ann Lee' }];
    for (const [kind, token] of cases) {
        for (const extra of extras) {
            const said = kind + ' ' + JSON.stringify(extra);
            const before = await pairCount(fx.db);
            const { response, lines } = await sent(
                fx, fx.db, redemption(token, password, extra),
            );
            const requestId = requestIdOf(response);
            assertStrictEquals(response.status, 401, said);
            assertEquals(await wholeAnswerOf(response), expected, said);
            assertStrictEquals(await pairCount(fx.db), before, said);
            assertEquals(lines.length, 1, said);
            const [message, detail] = lines[0]!;
            assertStrictEquals(message, 'authentication failed');
            const { operationId, ...named } =
                detail as Record<string, unknown>;
            assertMatch(String(operationId), IDENTIFIER);
            assertEquals(
                named, { requestId, reason: 'invalid ticket: ' + kind },
            );
        }
    }
    // A live ticket, then her address removed: a tombstone.
    const orphaned = await linkToken(fx);
    await piiRemoved(fx, fx.ann);
    for (const extra of extras) {
        const said = JSON.stringify(extra);
        const gone = await sent(
            fx, fx.db, redemption(orphaned, password, extra),
        );
        assertStrictEquals(gone.response.status, 401, said);
        assertEquals(await wholeAnswerOf(gone.response), expected, said);
        assertEquals(
            gone.lines.map((line) => (
                line[1] as { reason: string }
            ).reason),
            ['invalid ticket: no-address'],
            said,
        );
    }
});

Deno.test('an expired ticket is the uniform 401', async () => {
    const fx = await world('Ann');
    const expected = await signInRefusal(fx);
    const token = await linkToken(fx);
    const before = await pairCount(fx.db);
    const late = Date.now()
        + (TICKET_LIFETIME_SECONDS + 1) * MS_PER_SECOND;
    setClockForTest(() => late);
    const { response, lines } = await sent(
        fx, fx.db, redemption(token, NEW, {}),
    );
    resetClock();
    assertEquals(await wholeAnswerOf(response), expected);
    assertStrictEquals(await pairCount(fx.db), before);
    assertEquals(
        lines.map((line) => (line[1] as { reason: string }).reason),
        ['invalid ticket: expired'],
    );
    // The ticket was refused, not spent, and the old
    // password still signs in.
    assertStrictEquals(await ticketMethod(fx.db, token), 'PUT');
    const kept = await sent(fx, fx.db, signIn(ANN, OLD));
    assertStrictEquals(kept.response.status, 200);
});

Deno.test('an earlier ticket after a later one was redeemed is'
    + ' 401', async () => {
    const fx = await world('Ann');
    const earlier = await linkToken(fx);
    const later = await linkToken(fx);
    const redeemed = await sent(
        fx, fx.db, redemption(later, NEW, {}),
    );
    assertStrictEquals(redeemed.response.status, 200);
    const before = await pairCount(fx.db);
    const { response } = await sent(
        fx, fx.db, redemption(earlier, 'another passphrase', {}),
    );
    assertStrictEquals(response.status, 401);
    assertEquals(await response.json(), { error: 'invalid_grant' });
    assertStrictEquals(await pairCount(fx.db), before);
    // The earlier ticket rests unspent: refused by the
    // credential that landed after it.
    assertStrictEquals(await ticketMethod(fx.db, earlier), 'PUT');
});

Deno.test('the link refuses each refused name', async () => {
    const fx = await unwrittenWorld();
    const before = await pairCount(fx.db);
    for (const name of NAMES_REFUSED) {
        const { response, lines } = await sent(
            fx, fx.db, redemption(fx.token, NEW, { name }),
        );
        assertStrictEquals(response.status, 400, JSON.stringify(name));
        assertEquals(
            await response.json(), { error: PERSON_NAME_REFUSED },
        );
        assertEquals(lines, []);
    }
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(await ticketMethod(fx.db, fx.token), 'PUT');
});

Deno.test('the link lands each accepted name trimmed', async () => {
    for (const name of NAMES_ACCEPTED) {
        const fx = await unwrittenWorld();
        const { response } = await sent(
            fx, fx.db,
            redemption(fx.token, NEW, { name: ' ' + name + ' ' }),
        );
        assertStrictEquals(response.status, 200, JSON.stringify(name));
        await response.body?.cancel();
        assertStrictEquals(
            (await piiHead(fx.db, fx.ann)).state['name'], name,
        );
    }
});

// The link never writes the name of a person who holds
// identity PII, an empty one among them: their own door is
// where a name is written.
Deno.test('a person who holds identity PII refuses name, whatever'
    + ' it holds', async () => {
    for (const name of ['Ann', '']) {
        const fx = await world(name);
        const token = await linkToken(fx);
        const held = await piiHead(fx.db, fx.ann);
        const before = await pairCount(fx.db);
        for (const given of ['Mallory', '', null]) {
            const { response, lines } = await sent(
                fx, fx.db, redemption(token, NEW, { name: given }),
            );
            assertStrictEquals(response.status, 400, name);
            assertEquals(
                await response.json(),
                { error: 'the name is already set' },
            );
            assertEquals(lines, []);
        }
        assertStrictEquals(await pairCount(fx.db), before);
        assertStrictEquals(await ticketMethod(fx.db, token), 'PUT');
        // Without a name the link redeems, and writes no PII.
        const { response } = await sent(
            fx, fx.db, redemption(token, NEW, {}),
        );
        assertStrictEquals(response.status, 200, name);
        assertEquals(await piiHead(fx.db, fx.ann), held);
    }
});

// The ticket is judged before the name rule, so only the
// holder of a live ticket learns whether the person holds
// identity PII.
Deno.test('a refused ticket is 401 whatever the name rule would'
    + ' say', async () => {
    const fx = await unwrittenWorld();
    const redeemed = await sent(
        fx, fx.db, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assertStrictEquals(redeemed.response.status, 200);
    for (const extra of [{}, { name: 'Ann Lee' }]) {
        for (const presented of [fx.token, generateSecret()]) {
            const { response } = await sent(
                fx, fx.db, redemption(presented, NEW, extra),
            );
            assertStrictEquals(response.status, 401);
        }
    }
});

// The operator removes the revoked seat's member PII between
// the verdict and the hold. The address is freed, so the
// hold's read again finds no holder and lands nothing, and the
// retry's verdict finds no address: no identity PII is born
// of an address the person no longer holds.
Deno.test('a PII removed between the verdict and the statement'
    + ' refuses the redemption', async () => {
    const fx = await unwrittenWorld();
    await invitationRevoked(fx);
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        await landMemberPiiRemoval(fx.db, fx.organization, fx.ann);
    }]);
    const { response, lines } = await sent(
        fx, raced, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assertStrictEquals(response.status, 401);
    assertEquals(
        await wholeAnswerOf(response), await signInRefusal(fx),
    );
    assertEquals(
        lines.map((line) => (line[1] as { reason: string }).reason),
        ['invalid ticket: no-address'],
    );
    assertEquals(await landedBy(fx.db, response), []);
    assertStrictEquals(
        await fx.db.messagePairs.getHeadPair(
            identityPrefixFor(fx.ann), PII_DOCUMENT_NAME,
        ),
        null,
    );
    assertStrictEquals(await ticketMethod(fx.db, fx.token), 'PUT');
});

// A person with a name is written no PII, so nothing of
// hers is there to latch: the removal stands, and the
// redemption lands beside it. It never restores an address.
Deno.test('a named person\'s PII removed between the verdict and'
    + ' the statement is not restored', async () => {
    const fx = await seatedWorld('Ann');
    const token = await linkToken(fx);
    const raced = interleaved(fx.db, 1, async () => {
        await piiRemoved(fx, fx.ann);
    });
    const { response } = await sent(
        fx, raced, redemption(token, NEW, {}),
    );
    assertStrictEquals(response.status, 200);
    assertEquals(
        (await landedBy(fx.db, response)).filter(
            (row) => row.name === PII_DOCUMENT_NAME,
        ),
        [],
    );
    assertStrictEquals((await piiHead(fx.db, fx.ann)).method, 'DELETE');
    // With no address, the password she set signs no one in.
    const refused = await sent(fx, fx.db, signIn(ANN, NEW));
    assertStrictEquals(refused.response.status, 401);
});

// No door writes the identity PII of a person who holds none
// but their own first password, yet each attempt rules on the
// name again. A slot written past the doors before the hold,
// with no newer credential, makes the genesis stale, and the
// retry's verdict finds the written name: the name rule's 400.
// A name the store holds is never overwritten by a link, and
// the link stays live.
Deno.test('an identity PII written between a first password\'s'
    + ' verdict and its hold is the name rule\'s 400 on the retry',
async () => {
    const fx = await unwrittenWorld();
    let planted: Awaited<ReturnType<typeof piiHead>> | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        await seedIdentityPii(fx.db, fx.ann, {
            name: 'Planted', email: ANN, phone: '', bio: '',
        });
        planted = await piiHead(fx.db, fx.ann);
    }]);
    const { response } = await sent(
        fx, raced, redemption(fx.token, NEW, { name: 'Mallory' }),
    );
    assertStrictEquals(response.status, 400);
    assertEquals(
        await response.json(), { error: 'the name is already set' },
    );
    assertEquals(await landedBy(fx.db, response), []);
    assertStrictEquals(await ticketMethod(fx.db, fx.token), 'PUT');
    assert(planted !== undefined, 'the between ran');
    assertStrictEquals(planted.state['name'], 'Planted');
    assertEquals(await piiHead(fx.db, fx.ann), planted);
});

// Another identity holds the person's address by identity PII,
// past the doors, so each attempt's hold reads again a holder
// who is not this person and lands nothing: three in a row are
// the 409, the password hashed once. Each hold is a
// transaction, counted by a tick before it; one tick more than
// the attempts, so a fourth would count. Once that identity
// PII is removed, the link redeems.
Deno.test('a first password whose address another identity holds'
    + ' answers 409 after three attempts, stores nothing, and'
    + ' hashes once', async () => {
    const fx = await unwrittenWorld();
    const stranger = generateIdentifier();
    await seedPersonIdentity(fx.db, stranger, {
        name: 'Stranger', email: ANN, phone: '', bio: '',
    });
    const hashed: string[] = [];
    setPasswordHasher((plaintext) => {
        hashed.push(plaintext);
        return testScryptHash(plaintext);
    });
    let holds = 0;
    const tick = (): Promise<void> => {
        holds += 1;
        return Promise.resolve();
    };
    const counted = pausedBeforeTransactions(
        fx.db, [tick, tick, tick, tick],
    );
    const { response, lines } = await sent(
        fx, counted, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assertStrictEquals(response.status, 409);
    assertEquals(
        await response.json(), { error: 'set-password contended' },
    );
    assertEquals(lines, []);
    assertStrictEquals(holds, 3);
    assertEquals(hashed, [NEW]);
    assertEquals(await landedBy(fx.db, response), []);
    assertStrictEquals(await ticketMethod(fx.db, fx.token), 'PUT');
    const removal = await identityPiiRemovalOf(
        stranger, (await piiHead(fx.db, stranger)).id,
    );
    assertStrictEquals(
        (await runWrite(fx.db, attemptFor([removal]), [removal]))
            .outcome,
        'land',
    );
    const { response: again } = await sent(
        fx, fx.db, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assertStrictEquals(again.status, 200);
    await again.body?.cancel();
});

// A person whose identity PII was never written is given one
// by their first password, in its one statement: a genesis of
// the typed name and the address their seat's member PII
// holds.
Deno.test('a first password lands the identity PII genesis of the'
    + ' typed name and the invited address in its statement',
async () => {
    const fx = await unwrittenWorld();
    const ticketName = await passwordTicketNameOf(fx.token);
    const ticket = await fx.db.messagePairs.getHeadPair(
        PASSWORD_TICKETS_PATH, ticketName,
    );
    assert(ticket !== null);
    const { response, lines } = await sent(
        fx, fx.db, redemption(fx.token, NEW, { name: ' Ann Lee ' }),
    );
    assertStrictEquals(response.status, 200);
    assertEquals(lines, []);
    const rows = await landedBy(fx.db, response);
    const code = authParamOf(response, 'code');
    const credential = rows.find(
        (row) => row.path === credentialsPrefixFor(fx.ann),
    );
    assert(credential !== undefined);
    assertEquals(
        rows.map((row) => [
            row.method, row.path, row.name, row.supersedes,
            row.requester_identity_id,
        ]).sort(),
        [
            [
                'DELETE', PASSWORD_TICKETS_PATH, ticketName, ticket.id,
                fx.ann,
            ],
            ['POST', AUTHORIZE_PATH, '', NIL_IDENTIFIER, fx.ann],
            [
                'PUT', CODES_PATH, await sha256Hex(code),
                NIL_IDENTIFIER, fx.ann,
            ],
            [
                'PUT', credentialsPrefixFor(fx.ann), credential.name,
                NIL_IDENTIFIER, fx.ann,
            ],
            [
                'PUT', identityPrefixFor(fx.ann), PII_DOCUMENT_NAME,
                NIL_IDENTIFIER, fx.ann,
            ],
        ].sort(),
    );
    assertStrictEquals(
        new Set(rows.map((row) => row.operation_id)).size, 1,
    );
    const pii = rows.find(
        (row) => row.path === identityPrefixFor(fx.ann),
    );
    assert(pii !== undefined);
    assertEquals(bodyOf(pii.response), {
        name: 'Ann Lee', email: ANN, phone: '', bio: '',
    });
    const session = await sessionOf(fx, response);
    assertStrictEquals(
        decodeAccessToken(session.access).name, 'Ann Lee',
    );
    const signedIn = await sent(fx, fx.db, signIn(ANN, NEW));
    assertStrictEquals(signedIn.response.status, 200);
});

Deno.test('a first password with no name is 400 and its link stays'
    + ' live', async () => {
    const fx = await unwrittenWorld();
    const before = await pairCount(fx.db);
    for (const extra of [{}, { name: '' }, { name: '  ' }, { name: 7 }]) {
        const { response, lines } = await sent(
            fx, fx.db, redemption(fx.token, NEW, extra),
        );
        assertStrictEquals(response.status, 400);
        assertEquals(
            await response.json(), { error: PERSON_NAME_REFUSED },
        );
        assertEquals(lines, []);
    }
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(await ticketMethod(fx.db, fx.token), 'PUT');
    assertStrictEquals(
        await fx.db.messagePairs.getHeadPair(
            identityPrefixFor(fx.ann), PII_DOCUMENT_NAME,
        ),
        null,
    );
});

// The verdict reads no seat's state, so a revoked seat's
// address still sets a first password. The person then holds
// an account and no seat, and their own door removes the
// details the revoked seat kept.
Deno.test('a revoked invitation\'s link still sets a first password,'
    + ' and its person removes the revoked seat\'s details',
async () => {
    const fx = await unwrittenWorld();
    await invitationRevoked(fx);
    const { response } = await sent(
        fx, fx.db, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assertStrictEquals(response.status, 200);
    const session = await sessionOf(fx, response);
    const own = '/identities/' + fx.ann + '/invitations/'
        + membershipNameOf(fx.organization, fx.ann) + '/pii';
    const read = await sent(fx, fx.db, apiRequest({
        method: 'GET', path: own, token: session.access,
    }));
    assertStrictEquals(read.response.status, 200);
    assertEquals(await read.response.json(), {
        name: '', email: ANN, phone: '', bio: '',
    });
    const removed = await sent(fx, fx.db, apiRequest({
        method: 'DELETE', path: own, token: session.access,
    }));
    assertStrictEquals(removed.response.status, 204);
    const holder = await addressHolderOf(fx.db, ANN);
    assertEquals(
        [holder?.id, holder?.source], [fx.ann, 'identity-pii'],
    );
    const signedIn = await sent(fx, fx.db, signIn(ANN, NEW));
    assertStrictEquals(signedIn.response.status, 200);
});

// The person's second link redeemed whole between the first's
// verdict and its hold: the first's genesis of the identity
// PII goes stale, and its retry reads the second's password.
Deno.test('an identity PII landed between a first password\'s'
    + ' verdict and its hold refuses the retry', async () => {
    const fx = await unwrittenWorld();
    const second = await fx.resend();
    let between: Response | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        between = await fx.door.handle(fx.db, redemption(
            second, 'the second passphrase', { name: 'Ann Second' },
        ));
    }]);
    const first = await sent(
        fx, raced, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assert(between !== undefined);
    assertStrictEquals(between.status, 200);
    await between.body?.cancel();
    assertEquals(
        await wholeAnswerOf(first.response), await signInRefusal(fx),
    );
    assertEquals(reasonsOf(first.lines), ['invalid ticket: superseded']);
    assertEquals(await landedBy(fx.db, first.response), []);
    assertStrictEquals(
        (await deriveCredentialHeadsFor(fx.db, fx.ann)).length, 1,
    );
    assertStrictEquals(
        (await piiHead(fx.db, fx.ann)).state['name'], 'Ann Second',
    );
});

// The person's second link redeemed whole between the first's
// verdict and its hold; then, under the first's hold, after
// its read again found them and before its statement, the
// person's removal of the identity PII the second landed
// lands in the hold's transaction, past the doors. The
// first's genesis is stale over the tombstone, so nothing
// lands, and its retry reads the second's password.
Deno.test('a first password whose identity PII is removed inside its'
    + ' hold is refused, and the tombstone stands', async () => {
    const fx = await unwrittenWorld();
    const second = await fx.resend();
    let between: Response | undefined;
    let removal: MessagePair | undefined;
    const paused = pausedBeforeTransactions(fx.db, [async () => {
        between = await fx.door.handle(fx.db, redemption(
            second, 'the second passphrase', { name: 'Ann Second' },
        ));
        removal = await identityPiiRemovalOf(
            fx.ann, (await piiHead(fx.db, fx.ann)).id,
        );
    }]);
    let removed: string | undefined;
    const raced = insideHold(paused, async (view) => {
        assert(removal !== undefined);
        removed = (await runWrite(
            view, attemptFor([removal]), [removal],
        )).outcome;
    });
    const first = await sent(
        fx, raced, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assert(between !== undefined);
    assertStrictEquals(between.status, 200);
    await between.body?.cancel();
    assertStrictEquals(removed, 'land');
    assertEquals(
        await wholeAnswerOf(first.response), await signInRefusal(fx),
    );
    assertEquals(reasonsOf(first.lines), ['invalid ticket: superseded']);
    assertEquals(await landedBy(fx.db, first.response), []);
    assert(removal !== undefined);
    const head = await piiHead(fx.db, fx.ann);
    assertEquals([head.id, head.method], [removal.id, 'DELETE']);
    const [credential] = (await landedBy(fx.db, between)).filter(
        (row) => row.path === credentialsPrefixFor(fx.ann),
    );
    assert(credential !== undefined);
    assertEquals(
        (await deriveCredentialHeadsFor(fx.db, fx.ann))
            .map((held) => held.pairId),
        [credential.id],
    );
    assertStrictEquals(await ticketMethod(fx.db, fx.token), 'PUT');
    assertStrictEquals(await addressHolderOf(fx.db, ANN), undefined);
});

// A second pending seat, past the doors, whose member PII
// holds another address: the store's fault, which the verdict
// throws, since it names the person. The redemption is the
// 500, logs neither address, and lands nothing.
Deno.test('a first password for a person with two addresses is a'
    + ' store fault', async () => {
    const fx = await unwrittenWorld();
    const other = generateIdentifier();
    await landMembership(
        fx.db, other, fx.ann, 'pending', 'member', SEATED_AT,
    );
    await landMemberPii(fx.db, other, fx.ann, {
        name: '', email: BO, phone: '', bio: '',
    });
    const before = await pairCount(fx.db);
    const { response, lines } = await sent(
        fx, fx.db, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assertEquals(await wholeAnswerOf(response), {
        status: 500,
        headers: [
            ['cache-control', 'no-store'],
            ['content-type', 'application/json'],
            ['request-id', '<request-id>'],
        ],
        body: '{"error":"internal error"}',
    });
    assertEquals(lines.map((line) => line[0]), ['request failed']);
    for (const text of textsOf(lines)) {
        assert(!text.includes(ANN), 'a log holds the address');
        assert(!text.includes(BO), 'a log holds the other address');
    }
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(await ticketMethod(fx.db, fx.token), 'PUT');
});

// Before each attempt's hold another person comes to hold the
// address by identity PII, past the doors, so each hold's read
// again diverges and lands nothing: three in a row are the
// 409 the identity PII path answers, the password hashed once.
Deno.test('three attempts each diverged at the hold answer 409 and'
    + ' land nothing', async () => {
    const fx = await unwrittenWorld();
    const hashed: string[] = [];
    setPasswordHasher((plaintext) => {
        hashed.push(plaintext);
        return testScryptHash(plaintext);
    });
    const strangers: Id[] = [];
    const stranger = async () => {
        const id = generateIdentifier();
        await seedPersonIdentity(fx.db, id, {
            name: 'Stranger', email: ANN, phone: '', bio: '',
        });
        strangers.push(id);
    };
    const raced = pausedBeforeTransactions(
        fx.db, [stranger, stranger, stranger],
    );
    const { response, lines } = await sent(
        fx, raced, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assertStrictEquals(response.status, 409);
    assertEquals(
        await response.json(), { error: 'set-password contended' },
    );
    assertEquals(lines, []);
    assertStrictEquals(strangers.length, 3);
    assertEquals(hashed, [NEW]);
    assertEquals(await landedBy(fx.db, response), []);
    assertStrictEquals(await ticketMethod(fx.db, fx.token), 'PUT');
    assertStrictEquals(
        await fx.db.messagePairs.getHeadPair(
            identityPrefixFor(fx.ann), PII_DOCUMENT_NAME,
        ),
        null,
    );
    assertEquals(await deriveCredentialHeadsFor(fx.db, fx.ann), []);
});

// Between the verdict and the hold the seat's address is
// removed and a stranger signs up at it. The hold's read again
// finds the stranger, so the redemption lands nothing, and its
// next verdict finds no address.
Deno.test('a first password whose address is freed and signed up at'
    + ' before its hold is refused, and one identity holds the'
    + ' address', async () => {
    const fx = await unwrittenWorld();
    await invitationRevoked(fx);
    let stranger: Response | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        await landMemberPiiRemoval(fx.db, fx.organization, fx.ann);
        stranger = await fx.door.handle(fx.db, authorizeWith(
            basicAuthorization(
                await mintSignUpToken(ANN, nowUtc()),
                'a stranger passphrase',
            ),
            {
                method: 'sign-up', client_id: CLIENT, ...CHALLENGE,
                name: 'Stranger', organization_name: 'Elsewhere',
            },
        ));
    }]);
    const { response, lines } = await sent(
        fx, raced, redemption(fx.token, NEW, { name: 'Ann Lee' }),
    );
    assert(stranger !== undefined);
    assertStrictEquals(stranger.status, 200);
    const made = (await landedBy(fx.db, stranger)).find(
        (row) => row.path === '/identities/',
    );
    assert(made !== undefined, 'the sign-up made no person');
    await stranger.body?.cancel();
    assertEquals(
        await wholeAnswerOf(response), await signInRefusal(fx),
    );
    assertEquals(reasonsOf(lines), ['invalid ticket: no-address']);
    assertEquals(await landedBy(fx.db, response), []);
    assertEquals(
        (await deriveIdentityPiiRows(fx.db))
            .filter((pii) => pii.email === ANN)
            .map((pii) => pii.id),
        [made.name],
    );
    assertStrictEquals(
        await fx.db.messagePairs.getHeadPair(
            identityPrefixFor(fx.ann), PII_DOCUMENT_NAME,
        ),
        null,
    );
    assertEquals(await deriveCredentialHeadsFor(fx.db, fx.ann), []);
});

// What each refusal logged as its reason.
function reasonsOf(lines: readonly unknown[][]): string[] {
    return lines.map((line) => (line[1] as { reason: string }).reason);
}

// The reasons the log keeps for a token refused by the
// credential it names. The wire answers neither.
const NOT_CURRENT = 'token credential is not current';
const NO_CREDENTIAL = 'token names no credential';

// A revoked chain's refusal at each door, whole. A rotated
// refresh token replayed revokes its chain; the chain's live
// token is then refused with this, as a cookie at the refresh
// door and as a bearer at the exchange door.
async function revokedChainRefusals(): Promise<{
    readonly refresh: WholeAnswer;
    readonly exchange: WholeAnswer;
}> {
    const fx = await world('Ann');
    const session = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    const rotated = await sent(fx, fx.db, refreshWith(session.refresh));
    assertStrictEquals(rotated.response.status, 200);
    const live = refreshTokenFromSetCookie(rotated.response);
    const replayed = await sent(
        fx, fx.db, refreshWith(session.refresh),
    );
    assertStrictEquals(replayed.response.status, 401);
    const refresh = await sent(fx, fx.db, refreshWith(live));
    const exchange = await sent(fx, fx.db, exchangeWith(live));
    for (const refused of [refresh, exchange]) {
        assertStrictEquals(refused.response.status, 401);
        assertEquals(reasonsOf(refused.lines), ['token chain revoked']);
    }
    return {
        refresh: await wholeAnswerOf(refresh.response),
        exchange: await wholeAnswerOf(exchange.response),
    };
}

// A token refused by the credential it names: the revoked
// chain's answer, whole, and the reason in the log alone.
async function assertEnded(
    refused: { response: Response; lines: unknown[][] },
    revokedChain: WholeAnswer,
    reason: string,
): Promise<void> {
    assertStrictEquals(refused.response.status, 401);
    assertEquals(reasonsOf(refused.lines), [reason]);
    const whole = await wholeAnswerOf(refused.response);
    assertEquals(whole, revokedChain);
    assert(!whole.body.includes('credential'));
}

async function currentCredentialId(
    db: MemoryDbAdapter,
    id: Id,
): Promise<Id> {
    const current = currentPasswordCredential(
        await deriveCredentialHeadsFor(db, id),
    );
    assert(current !== null);
    return current.entity.id;
}

// A session's own refreshes, each presenting the cookie the
// last one answered: every one is 200.
async function rotatedTimes(
    fx: World,
    refresh: string,
    times: number,
): Promise<string> {
    let live = refresh;
    for (let turn = 0; turn < times; turn += 1) {
        const rotated = await sent(fx, fx.db, refreshWith(live));
        assertStrictEquals(rotated.response.status, 200);
        live = refreshTokenFromSetCookie(rotated.response);
    }
    return live;
}

Deno.test('a session names the credential it was born from, and'
    + ' refresh and exchange copy it', async () => {
    const fx = await world('Ann');
    await seatAlone(fx.db, fx.ann);
    const seeded = await currentCredentialId(fx.db, fx.ann);
    const authorized = await sent(fx, fx.db, signIn(ANN, OLD));
    assertStrictEquals(authorized.response.status, 200);
    // The seeded verifier is pbkdf2, so this sign-in rehashed
    // it under a fresh cid: the code names that credential,
    // which is the current one, and not the one it replaced.
    const credential = await currentCredentialId(fx.db, fx.ann);
    assert(credential !== seeded);
    const code = await fx.db.messagePairs.getHeadPair(
        CODES_PATH,
        await sha256Hex(authParamOf(authorized.response, 'code')),
    );
    assert(code !== null);
    assertStrictEquals(
        bodyOf(code.response).credential_id, credential,
    );
    const session = await sessionOf(fx, authorized.response);
    const refreshed = await sent(
        fx, fx.db, refreshWith(session.refresh),
    );
    assertStrictEquals(refreshed.response.status, 200);
    const exchanged = await sent(
        fx, fx.db, exchangeWith(session.access),
    );
    assertStrictEquals(exchanged.response.status, 200);
    for (const minted of [
        session.access,
        session.refresh,
        authParamOf(refreshed.response, 'access_token'),
        refreshTokenFromSetCookie(refreshed.response),
        authParamOf(exchanged.response, 'access_token'),
    ]) {
        assertStrictEquals(
            decodeAccessToken(minted).credential, credential,
        );
    }
    // The next sign-in verifies the rehashed credential and
    // names it: no second rehash, so the first session lives.
    const again = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    assertStrictEquals(
        decodeAccessToken(again.access).credential, credential,
    );
    const kept = await sent(
        fx, fx.db,
        refreshWith(refreshTokenFromSetCookie(refreshed.response)),
    );
    assertStrictEquals(kept.response.status, 200);
});

Deno.test('the redemption ends the other sessions', async () => {
    const fx = await seatedWorld('Ann');
    const first = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    const second = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    // The first session rotates once, so its chain holds a
    // rotated jti and a live one.
    const firstLive = await rotatedTimes(fx, first.refresh, 1);
    const before = await tokenHeadsFor(fx.db, fx.ann);
    assertEquals(
        before.map((head) => head.entity.action).sort(),
        ['issued', 'issued', 'rotated'],
    );
    const token = await linkToken(fx);
    const redeemed = await sent(fx, fx.db, redemption(token, NEW, {}));
    assertStrictEquals(redeemed.response.status, 200);
    // The statement writes no token row: every head stands
    // as it stood.
    assertEquals(await tokenHeadsFor(fx.db, fx.ann), before);
    assertEquals(
        (await landedBy(fx.db, redeemed.response))
            .filter((row) => row.path === tokensPrefixFor(fx.ann)),
        [],
    );
    // The session the redemption mints lives; the others end
    // at their next refresh, a spent token's included, each
    // answered as a revoked chain is.
    const minted = await sessionOf(fx, redeemed.response);
    const revokedChain = await revokedChainRefusals();
    for (const refresh of [first.refresh, firstLive, second.refresh]) {
        await assertEnded(
            await sent(fx, fx.db, refreshWith(refresh)),
            revokedChain.refresh, NOT_CURRENT,
        );
    }
    // A refused refresh rotates nothing and revokes nothing.
    assertEquals(
        (await tokenHeadsFor(fx.db, fx.ann))
            .map((head) => head.entity.action).sort(),
        ['issued', 'issued', 'issued', 'rotated'],
    );
    const kept = await sent(fx, fx.db, refreshWith(minted.refresh));
    assertStrictEquals(kept.response.status, 200);
    // An access token minted before lives out its TTL and
    // no longer: the named covenant.
    const read = (): Request => apiRequest({
        method: 'GET',
        path: '/organizations/' + fx.organization,
        token: second.access,
    });
    const served = await sent(fx, fx.db, read());
    assertStrictEquals(served.response.status, 200);
    const expiry = decodeAccessToken(second.access).exp;
    assert(
        expiry <= Math.floor(Date.now() / MS_PER_SECOND)
            + ACCESS_TTL_SECONDS,
    );
    setClockForTest(() => expiry * MS_PER_SECOND);
    const expired = await sent(fx, fx.db, read());
    assertStrictEquals(expired.response.status, 401);
});

// The door the web client renews an access token through
// holds no refresh token, so no chain's end reaches it: the
// credential the access token names does.
Deno.test('an access token from before a redemption cannot be'
    + ' exchanged after it', async () => {
    const fx = await world('Ann');
    await seatAlone(fx.db, fx.ann);
    const session = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    // Before, an access token renews itself by exchange.
    const renewed = await sent(fx, fx.db, exchangeWith(session.access));
    assertStrictEquals(renewed.response.status, 200);
    const token = await linkToken(fx);
    const redeemed = await sent(fx, fx.db, redemption(token, NEW, {}));
    assertStrictEquals(redeemed.response.status, 200);
    const revokedChain = await revokedChainRefusals();
    const before = await pairCount(fx.db);
    for (const access of [
        session.access,
        authParamOf(renewed.response, 'access_token'),
    ]) {
        await assertEnded(
            await sent(fx, fx.db, exchangeWith(access)),
            revokedChain.exchange, NOT_CURRENT,
        );
    }
    assertStrictEquals(await pairCount(fx.db), before);
});

// KNOWN seam (ARCHITECTURE.md): an access token's jti holds
// no token document, so its chain's revocation does not
// reach it at the exchange door, where it renews itself.
// The chain's own refresh token is refused at both doors.
Deno.test('an access token still renews by exchange after its'
    + ' chain is revoked', async () => {
    const fx = await world('Ann');
    await seatAlone(fx.db, fx.ann);
    const session = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    const live = await rotatedTimes(fx, session.refresh, 1);
    // A spent refresh token replayed revokes its chain.
    const replayed = await sent(
        fx, fx.db, refreshWith(session.refresh),
    );
    assertStrictEquals(replayed.response.status, 401);
    for (const request of [refreshWith(live), exchangeWith(live)]) {
        const refused = await sent(fx, fx.db, request);
        assertStrictEquals(refused.response.status, 401);
        assertEquals(
            reasonsOf(refused.lines), ['token chain revoked'],
        );
    }
    let access = session.access;
    for (let turn = 0; turn < 2; turn += 1) {
        const renewed = await sent(fx, fx.db, exchangeWith(access));
        assertStrictEquals(renewed.response.status, 200);
        access = authParamOf(renewed.response, 'access_token');
    }
});

Deno.test('a code held from before a redemption mints nothing'
    + ' after it', async () => {
    const fx = await world('Ann');
    const held = await sent(fx, fx.db, signIn(ANN, OLD));
    assertStrictEquals(held.response.status, 200);
    const token = await linkToken(fx);
    const redeemed = await sent(fx, fx.db, redemption(token, NEW, {}));
    assertStrictEquals(redeemed.response.status, 200);
    const before = await pairCount(fx.db);
    // The uniform 401 of a code that names nothing.
    const unknown = await sent(fx, fx.db, codeGrant(generateSecret()));
    assertStrictEquals(unknown.response.status, 401);
    const refused = await sent(
        fx, fx.db, codeGrant(authParamOf(held.response, 'code')),
    );
    assertEquals(
        await wholeAnswerOf(refused.response),
        await wholeAnswerOf(unknown.response),
    );
    assertEquals(
        reasonsOf(refused.lines), reasonsOf(unknown.lines),
    );
    assertStrictEquals(await pairCount(fx.db), before);
    assertEquals(await tokenHeadsFor(fx.db, fx.ann), []);
    // The redemption's own code names the credential it set.
    const minted = await sessionOf(fx, redeemed.response);
    assertStrictEquals(
        decodeAccessToken(minted.access).credential,
        await currentCredentialId(fx.db, fx.ann),
    );
});

Deno.test('the session a redemption mints refreshes and'
    + ' exchanges', async () => {
    const fx = await world('Ann');
    await seatAlone(fx.db, fx.ann);
    const token = await linkToken(fx);
    const redeemed = await sent(fx, fx.db, redemption(token, NEW, {}));
    const minted = await sessionOf(fx, redeemed.response);
    assertStrictEquals(
        decodeAccessToken(minted.refresh).credential,
        await currentCredentialId(fx.db, fx.ann),
    );
    await rotatedTimes(fx, minted.refresh, 3);
    const exchanged = await sent(fx, fx.db, exchangeWith(minted.access));
    assertStrictEquals(exchanged.response.status, 200);
});

// The statement reads no token head and writes no token
// row, so the sessions that stand neither grow it nor latch
// it. A first password lands the person's identity PII as a
// fifth row, and no token row either.
const ROTATIONS = 12;

Deno.test('the redemption lands the same four rows whatever'
    + ' sessions stand, and five for a first password', async () => {
    const fx = await world('Ann');
    const first = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    await rotatedTimes(fx, first.refresh, ROTATIONS);
    const heads = await tokenHeadsFor(fx.db, fx.ann);
    assertStrictEquals(heads.length, ROTATIONS + 2);
    const token = await linkToken(fx);
    const redeemed = await sent(fx, fx.db, redemption(token, NEW, {}));
    assertStrictEquals(redeemed.response.status, 200);
    assertEquals(
        (await landedBy(fx.db, redeemed.response))
            .map((row) => [row.method, row.path]).sort(),
        [
            ['DELETE', PASSWORD_TICKETS_PATH],
            ['POST', AUTHORIZE_PATH],
            ['PUT', CODES_PATH],
            ['PUT', credentialsPrefixFor(fx.ann)],
        ],
    );
    assertEquals(await tokenHeadsFor(fx.db, fx.ann), heads);
    const unwritten = await unwrittenWorld();
    assertEquals(await tokenHeadsFor(unwritten.db, unwritten.ann), []);
    const set = await sent(
        unwritten, unwritten.db,
        redemption(unwritten.token, NEW, { name: 'Ann Lee' }),
    );
    assertStrictEquals(set.response.status, 200);
    assertEquals(
        (await landedBy(unwritten.db, set.response))
            .map((row) => [row.method, row.path]).sort(),
        [
            ['DELETE', PASSWORD_TICKETS_PATH],
            ['POST', AUTHORIZE_PATH],
            ['PUT', CODES_PATH],
            ['PUT', credentialsPrefixFor(unwritten.ann)],
            ['PUT', identityPrefixFor(unwritten.ann)],
        ].sort(),
    );
    assertEquals(await tokenHeadsFor(unwritten.db, unwritten.ann), []);
});

Deno.test('a session that rotates under the redemption cannot'
    + ' refuse it', async () => {
    const fx = await world('Ann');
    const session = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    const token = await linkToken(fx);
    let live = session.refresh;
    let rotations = 0;
    // Every attempt the redemption could make is raced.
    const raced = interleaved(fx.db, 3, async () => {
        live = await rotatedTimes(fx, live, 1);
        rotations += 1;
    });
    const { response, lines } = await sent(
        fx, raced, redemption(token, NEW, {}),
    );
    assertStrictEquals(response.status, 200);
    assertEquals(lines, []);
    // Its first statement landed: one rotation ran before it.
    assertStrictEquals(rotations, 1);
    // The session that rotated ends all the same.
    const revokedChain = await revokedChainRefusals();
    await assertEnded(
        await sent(fx, fx.db, refreshWith(live)),
        revokedChain.refresh, NOT_CURRENT,
    );
});

Deno.test('a session survives its own refreshes and another'
    + ' person\'s redemption', async () => {
    const fx = await world('Ann');
    await seatAlone(fx.db, fx.ann);
    await personNamed(fx.db, 'Bo', BO);
    const session = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    const live = await rotatedTimes(fx, session.refresh, 3);
    const token = await linkToken(fx, BO);
    const redeemed = await sent(fx, fx.db, redemption(token, NEW, {}));
    assertStrictEquals(redeemed.response.status, 200);
    await rotatedTimes(fx, live, 1);
    const exchanged = await sent(
        fx, fx.db, exchangeWith(session.access),
    );
    assertStrictEquals(exchanged.response.status, 200);
});

Deno.test('an organization admin\'s revocation of a credential'
    + ' ends the person\'s sessions', async () => {
    const fx = await seatedWorld('Ann');
    const held = await sent(fx, fx.db, signIn(ANN, OLD));
    assertStrictEquals(held.response.status, 200);
    const session = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    const revoked = await fx.door.handle(fx.db, apiRequest({
        method: 'PUT',
        path: '/identities/' + fx.ann + '/credentials/'
            + generateIdentifier(),
        token: fx.adminToken,
        headers: { 'if-none-match': '*' },
        body: {
            identity_id: fx.ann, kind: 'password',
            status: 'revoked', at: nowUtc(),
        },
    }));
    assertStrictEquals(revoked.status, 201);
    const revokedChain = await revokedChainRefusals();
    await assertEnded(
        await sent(fx, fx.db, refreshWith(session.refresh)),
        revokedChain.refresh, NOT_CURRENT,
    );
    await assertEnded(
        await sent(fx, fx.db, exchangeWith(session.access)),
        revokedChain.exchange, NOT_CURRENT,
    );
    // The code she held mints nothing, and no password of
    // hers signs in.
    const refused = await sent(
        fx, fx.db, codeGrant(authParamOf(held.response, 'code')),
    );
    assertStrictEquals(refused.response.status, 401);
    assertEquals(
        reasonsOf(refused.lines),
        ['invalid or used authorization code'],
    );
    const denied = await sent(fx, fx.db, signIn(ANN, OLD));
    assertStrictEquals(denied.response.status, 401);
});

// Two sign-ins that both read the pbkdf2 verifier both
// rehash it. By ledger order the later credential stands,
// and the session born from the other ends with it.
Deno.test('a rehash ends a session born from the credential it'
    + ' replaces', async () => {
    const fx = await world('Ann');
    let other: Session | undefined;
    const raced = interleaved(fx.db, 1, async () => {
        other = await sessionOf(
            fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
        );
    });
    const authorized = await sent(fx, raced, signIn(ANN, OLD));
    const session = await sessionOf(fx, authorized.response);
    assert(other !== undefined);
    assertStrictEquals(
        (await deriveCredentialHeadsFor(fx.db, fx.ann)).length, 3,
    );
    const current = await currentCredentialId(fx.db, fx.ann);
    assertStrictEquals(
        decodeAccessToken(session.access).credential, current,
    );
    assert(decodeAccessToken(other.access).credential !== current);
    const revokedChain = await revokedChainRefusals();
    await assertEnded(
        await sent(fx, fx.db, refreshWith(other.refresh)),
        revokedChain.refresh, NOT_CURRENT,
    );
    await rotatedTimes(fx, session.refresh, 1);
});

// A token minted by the server's own key that names no
// credential: one a build before the claim minted, or a
// service's.
function unnamedToken(sub: Id, jti: string): Promise<string> {
    return mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub,
        roles: [],
        name: 'Unnamed',
        iat: nowEpochSeconds(),
        ttlSeconds: ACCESS_TTL_SECONDS,
        jti,
    });
}

Deno.test('a token that names no credential is honored for a'
    + ' service alone', async () => {
    const fx = await world('Ann');
    const service = generateIdentifier();
    await seedServiceIdentity(fx.db, service);
    await seatAlone(fx.db, service);
    const honored = await sent(fx, fx.db, exchangeWith(
        await unnamedToken(service, generateIdentifier()),
    ));
    assertStrictEquals(honored.response.status, 200);
    assert(!('credential' in decodeAccessToken(
        authParamOf(honored.response, 'access_token'),
    )));
    const revokedChain = await revokedChainRefusals();
    // A person, and an id that names no identity.
    for (const sub of [fx.ann, generateIdentifier()]) {
        const before = await pairCount(fx.db);
        await assertEnded(
            await sent(fx, fx.db, exchangeWith(
                await unnamedToken(sub, generateIdentifier()),
            )),
            revokedChain.exchange, NO_CREDENTIAL,
        );
        assertStrictEquals(await pairCount(fx.db), before);
    }
    // At the refresh door too, on a live jti: nothing rotates,
    // and the session's own cookie still refreshes.
    const session = await sessionOf(
        fx, (await sent(fx, fx.db, signIn(ANN, OLD))).response,
    );
    await assertEnded(
        await sent(fx, fx.db, refreshWith(await unnamedToken(
            fx.ann, decodeAccessToken(session.refresh).jti,
        ))),
        revokedChain.refresh, NO_CREDENTIAL,
    );
    await rotatedTimes(fx, session.refresh, 1);
});

Deno.test('a token that names a credential the person does not'
    + ' hold is refused', async () => {
    const fx = await world('Ann');
    const bo = await personNamed(fx.db, 'Bo', BO);
    const revokedChain = await revokedChainRefusals();
    for (const credential of [
        generateIdentifier(),
        await currentCredentialId(fx.db, bo),
    ]) {
        await assertEnded(
            await sent(fx, fx.db, exchangeWith(await mintAccessToken({
                aud: TOKEN_AUDIENCE,
                sub: fx.ann,
                roles: [],
                name: 'Ann',
                iat: nowEpochSeconds(),
                ttlSeconds: ACCESS_TTL_SECONDS,
                jti: generateIdentifier(),
                credential,
            }))),
            revokedChain.exchange, NOT_CURRENT,
        );
    }
});

// Every code this build writes names a credential, so one
// that names none is the store's fault: a 500, never a
// session, and never the code in a log.
Deno.test('a stored code that names no credential is a 500, never'
    + ' a session', async () => {
    const fx = await world('Ann');
    const code = generateSecret();
    const name = await sha256Hex(code);
    const stored = await formWriteMessagePair({
        method: 'PUT',
        pathname: CODES_PATH + name,
        routePattern: 'authentication/authorization-codes/:hash',
        routeSegments: ['authentication', 'authorization-codes', ':hash'],
        pathSegments: ['authentication', 'authorization-codes', name],
        headerFields: [],
        body: undefined,
        requesterIdentityId: fx.ann,
        requestAt: nowUtc(),
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: {
            client_id: CLIENT,
            code_challenge: CHALLENGE.code_challenge,
        },
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
        genesis: 'handler',
        emptyRequest: true,
    });
    await runWrite(fx.db, attemptFor([stored]), [stored]);
    const before = await pairCount(fx.db);
    const { response, lines } = await sent(fx, fx.db, codeGrant(code));
    assertStrictEquals(response.status, 500);
    assertEquals(await response.json(), { error: 'internal error' });
    assertStrictEquals(await pairCount(fx.db), before);
    assertEquals(lines.map((line) => line[0]), ['request failed']);
    for (const text of textsOf(lines)) {
        assert(!text.includes(code), 'a log holds the code');
    }
});

// The minimum is judged on the caller's input alone, before
// any read, so its answer says nothing of the token.
Deno.test('a short password is 400 and stores nothing',
async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    const before = await pairCount(fx.db);
    assertStrictEquals(NEW_PASSWORD_MIN_LENGTH, MINIMUM);
    assertStrictEquals(SHORT.length, MINIMUM - 1);
    // Fourteen characters each: ASCII, and astral, which
    // UTF-16 counts as twenty-eight.
    const astral = '\u{1F512}'.repeat(MINIMUM - 1);
    for (const presented of [token, generateSecret(), '']) {
        for (const password of [SHORT, astral, '']) {
            const { response, lines } = await sent(
                fx, fx.db, redemption(presented, password, {}),
            );
            assertStrictEquals(response.status, 400);
            assertEquals(await response.json(), {
                error: 'a new password is at least 15 characters',
            });
            assertEquals(lines, []);
        }
    }
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(await ticketMethod(fx.db, token), 'PUT');
    // Fifteen code points set.
    const { response } = await sent(
        fx, fx.db, redemption(token, astral + '\u{1F512}', {}),
    );
    assertStrictEquals(response.status, 200);
});

// A header that carries no password is under the minimum.
Deno.test('a missing or malformed Authorization is 400 and'
    + ' stores nothing', async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    const before = await pairCount(fx.db);
    const body = {
        method: 'set-password', client_id: CLIENT, ...CHALLENGE,
    };
    const headers = [
        undefined,
        'Basic',
        'Basic not base64!',
        // No colon: a user-id and no password (RFC 7617 §2).
        'Basic ' + btoa(token),
        'Bearer ' + token,
    ];
    for (const authorization of headers) {
        const { response } = await sent(
            fx, fx.db, authorizeWith(authorization, body),
        );
        assertStrictEquals(response.status, 400);
        assertEquals(await response.json(), {
            error: 'a new password is at least 15 characters',
        });
    }
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test('a redemption with no S256 challenge is 400 and'
    + ' stores nothing', async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    const before = await pairCount(fx.db);
    const bodies = [
        { method: 'set-password', client_id: CLIENT },
        {
            method: 'set-password', client_id: CLIENT,
            code_challenge: CHALLENGE.code_challenge,
            code_challenge_method: 'plain',
        },
    ];
    for (const body of bodies) {
        const { response } = await sent(fx, fx.db, authorizeWith(
            basicAuthorization(token, NEW), body,
        ));
        assertStrictEquals(response.status, 400);
        assertEquals(await response.json(), {
            error: 'S256 code_challenge is required',
        });
    }
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(await ticketMethod(fx.db, token), 'PUT');
});

// The code is bound to a client, and the new password rides
// the Authorization line alone: both are judged on the body,
// before any read.
Deno.test('a redemption with no client, or with a password in'
    + ' its body, is 400 and stores nothing', async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    const before = await pairCount(fx.db);
    const cases: [Record<string, unknown>, string][] = [
        [
            { method: 'set-password', ...CHALLENGE },
            'expected string for client_id, got undefined',
        ],
        [
            {
                method: 'set-password', client_id: CLIENT,
                ...CHALLENGE, password: NEW,
            },
            'password rides the Authorization line',
        ],
    ];
    for (const [body, error] of cases) {
        for (const presented of [token, generateSecret()]) {
            const { response } = await sent(fx, fx.db, authorizeWith(
                basicAuthorization(presented, NEW), body,
            ));
            assertStrictEquals(response.status, 400);
            assertEquals(await response.json(), { error });
        }
    }
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(await ticketMethod(fx.db, token), 'PUT');
});

// RFC 7617 §2: the user-id holds no colon, so the first
// colon ends it and every later one is the password's.
Deno.test('a colon and non-ASCII password sets', async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    const password = 'correct:horse battery staple é';
    const { response } = await sent(
        fx, fx.db, redemption(token, password, {}),
    );
    assertStrictEquals(response.status, 200);
    const whole = await sent(fx, fx.db, signIn(ANN, password));
    assertStrictEquals(whole.response.status, 200);
    for (const part of ['correct', 'horse battery staple é']) {
        const partial = await sent(fx, fx.db, signIn(ANN, part));
        assertStrictEquals(partial.response.status, 401);
    }
});

Deno.test('no column fa_api reads holds the token, and no served'
    + ' answer carries a verifier', async () => {
    const fx = await unwrittenWorld();
    const answers: Response[] = [];
    const lines: unknown[][] = [];
    const through = async (request: Request): Promise<Response> => {
        const answered = await sent(fx, fx.db, request);
        answers.push(answered.response);
        lines.push(...answered.lines);
        return answered.response;
    };
    const { token } = fx;
    const password = 'a passphrase: rests nowhere';
    const basic = basicAuthorization(token, password)
        .slice('Basic '.length);
    await through(redemption(token, password, {}));
    const redeemed = await through(
        redemption(token, password, { name: 'Ann Lee' }),
    );
    assertStrictEquals(redeemed.status, 200);
    const [credential] = (await landedBy(fx.db, redeemed)).filter(
        (row) => row.path === credentialsPrefixFor(fx.ann),
    );
    assert(credential !== undefined);
    const verifier = verifierOf(
        new TextEncoder().encode(credential.response_secrets),
    );
    assert(verifier !== null);
    await through(redemption(token, password, { name: 'Ann Lee' }));
    const session = await sessionOf(fx, redeemed);
    await through(refreshWith(session.refresh));
    const rows = await ownerPairsOf(fx.db);
    const secrets = [token, password, basic, verifier];
    // Nothing fa_api reads holds the token, the password,
    // the credential that carried them, or the verifier.
    for (const row of rows) {
        for (const column of VISIBLE_PAIR_COLUMNS) {
            for (const secret of secrets) {
                assert(
                    !String(row[column]).includes(secret),
                    column + ' of ' + row.path + row.name
                        + ' holds a secret',
                );
            }
        }
    }
    // The token and the password rest in one place, as
    // sign-in's password does: the redemption's request
    // secrets, as the Authorization line it carried. Its
    // stored request holds neither.
    const received = rows.find(
        (row) => row.id !== credential.id
            && row.path === AUTHORIZE_PATH
            && row.response.includes(requestIdOf(redeemed)),
    );
    assert(received !== undefined);
    assert(!received.request.includes('authorization'));
    assertStrictEquals(
        received.request_secrets,
        'authorization: Basic ' + basic + '\r\n',
    );
    const holders = (secret: string): string[] => rows.flatMap(
        (row) => Object.entries(row)
            .filter(([, value]) => String(value).includes(secret))
            .map(([column]) => row.id + '.' + column),
    );
    assertEquals(holders(token), []);
    assertEquals(holders(password), []);
    assertEquals(holders(basic), [received.id + '.request_secrets']);
    // The verifier rests in the credential's response
    // secrets and nowhere else.
    assertEquals(
        holders(verifier), [credential.id + '.response_secrets'],
    );
    // No answer carries a verifier, the token, the password,
    // or the address.
    for (const answer of answers) {
        const whole = await wholeAnswerOf(answer);
        const text = JSON.stringify(whole);
        assert(!text.includes('secret='));
        for (const secret of [...secrets, ANN]) {
            assert(!text.includes(secret), 'an answer holds a secret');
        }
    }
    // Nor does a log line.
    for (const text of textsOf(lines)) {
        for (const secret of [...secrets, ANN]) {
            assert(!text.includes(secret), 'a log holds a secret');
        }
    }
});

// No route deletes a credential, so a DELETE head is the
// store's fault: a 500, never the ticket's 401.
Deno.test('a non-PUT credential head is a 500, never the 401',
async () => {
    const fx = await world('Ann');
    const token = await linkToken(fx);
    const [head] = await deriveCredentialHeadsFor(fx.db, fx.ann);
    assert(head !== undefined);
    const cid = head.entity.id;
    const deletion = await formWriteMessagePair({
        method: 'DELETE',
        pathname: credentialsPrefixFor(fx.ann) + cid,
        routePattern: CREDENTIAL_DETAIL_PATTERN,
        routeSegments: ['identities', ':id', 'credentials', ':cid'],
        pathSegments: ['identities', fx.ann, 'credentials', cid],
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
    await runWrite(fx.db, attemptFor([deletion]), [deletion]);
    const before = await pairCount(fx.db);
    const { response, lines } = await sent(
        fx, fx.db, redemption(token, NEW, {}),
    );
    assertStrictEquals(response.status, 500);
    assertEquals(await response.json(), { error: 'internal error' });
    assertStrictEquals(await pairCount(fx.db), before);
    assertStrictEquals(await ticketMethod(fx.db, token), 'PUT');
    assertEquals(lines.map((line) => line[0]), ['request failed']);
    for (const text of textsOf(lines)) {
        for (const secret of [token, NEW, ANN]) {
            assert(!text.includes(secret), 'a log holds a secret');
        }
    }
});

// The design's residual, named and not closed: no latch
// covers the ticket's third liveness condition. A revocation
// that lands after the verdict is not seen, and the set
// lands after it.
Deno.test('a revocation between the verdict and the statement'
    + ' does not refuse the redemption', async () => {
    const fx = await seatedWorld('Ann');
    const token = await linkToken(fx);
    const revoked = generateIdentifier();
    const raced = interleaved(fx.db, 1, async () => {
        const answer = await fx.door.handle(fx.db, apiRequest({
            method: 'PUT',
            path: '/identities/' + fx.ann + '/credentials/' + revoked,
            token: fx.adminToken,
            headers: { 'if-none-match': '*' },
            body: {
                identity_id: fx.ann, kind: 'password',
                status: 'revoked', at: nowUtc(),
            },
        }));
        assertStrictEquals(answer.status, 201);
    });
    const { response } = await sent(
        fx, raced, redemption(token, NEW, {}),
    );
    assertStrictEquals(response.status, 200);
    const current = currentPasswordCredential(
        await deriveCredentialHeadsFor(fx.db, fx.ann),
    );
    assert(current !== null);
    assertStrictEquals(current.entity.status, 'set');
    const revocation = await fx.db.messagePairs.getHeadPair(
        credentialsPrefixFor(fx.ann), revoked,
    );
    assert(revocation !== null);
    assert(current.landedAt > revocation.response_at);
    const signedIn = await sent(fx, fx.db, signIn(ANN, NEW));
    assertStrictEquals(signedIn.response.status, 200);
});
