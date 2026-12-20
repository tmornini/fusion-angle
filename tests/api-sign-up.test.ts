import {
    assert,
    assertEquals,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import {
    memoryDbAdapter,
    memoryDbAdapterOver,
    servedMemoryDbAdapterOver,
} from '../api/db-memory.ts';
import type { BackedDbAdapter } from '../api/db-backed.ts';
import {
    type DbAdapter,
    type Tx,
    type TxMode,
    VISIBLE_PAIR_COLUMNS,
} from '../api/db.ts';
import { hmacSigningKeyMaterial } from '../api/access-token.ts';
import { addressHolderOf } from '../api/address-holder.ts';
import { basicAuthorization } from '../api/authentication.ts';
import { defaultOrganizationPrefix } from
    '../api/derive-default-organization.ts';
import { bodyOf } from '../api/derive-documents.ts';
import {
    credentialsPrefixFor,
    deriveCredentialHeadsFor,
    deriveIdentityPiiRows,
    identityPrefixFor,
} from '../api/derive-identity-spine.ts';
import { isYoungOrganization } from '../api/derive-organizations.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import {
    attemptFor,
    type MessagePair,
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
    runWrite,
} from '../api/message-pair.ts';
import { ORGANIZATIONS_PATH } from '../api/organization-hold.ts';
import {
    mintSignUpToken,
    SIGN_UP_LINKS_PATH,
} from '../api/sign-up-links.ts';
import { decodeAccessToken } from
    '../shared/access-token-decode.ts';
import {
    base64UrlEncode,
    bytesToBase64Url,
} from '../shared/base64url.ts';
import { sha256Bytes, sha256Hex } from '../shared/digest.ts';
import { verifierOf } from '../shared/http-message/credentials.ts';
import {
    generateIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import {
    NEW_PASSWORD_TOO_SHORT,
    setPasswordHasher,
    verifyPassword,
} from '../shared/password-hash.ts';
import {
    decodeSignUpClaims,
    SIGN_UP_AUDIENCE,
} from '../shared/sign-up-token-decode.ts';
import {
    ORGANIZATION_NAME_REFUSED,
    PERSON_NAME_REFUSED,
} from '../shared/text-rules.ts';
import {
    MS_PER_DAY,
    MS_PER_SECOND,
    resetClock,
    SECONDS_PER_DAY,
    setClockForTest,
    SYSTEM_MEMBER_ID,
    type Id,
    type MessagePairEntity,
} from '../shared/types.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { NAMES_REFUSED } from './fixtures/display-names.ts';
import { insideHold } from './fixtures/inside-hold.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { TEST_NOTIFICATION_LIMITS } from
    './fixtures/notification-stream.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { pausedBeforeTransactions } from
    './fixtures/paused-before-transactions.ts';
import { wholeAnswerOf } from './fixtures/whole-answer.ts';
import {
    apiRequest,
    invitationLatched,
    refreshTokenFromSetCookie,
} from './http-fixtures.ts';
import {
    identityPiiRemovalOf,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import {
    acceptBodyOf,
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
    seedUnwrittenInvitee,
} from './membership-fixtures.ts';
import { testScryptHash } from './scrypt-test-hash.ts';
import { seedOrganizationDocument } from './test-fixtures.ts';
import { devToken, organizationToken } from './token-fixtures.ts';

// The sign-up redemption: the holder of a mailed sign-up link
// presents its token, a new password, their name, and an
// organization's name at authorize, and one statement makes
// the account and the organization, seats them as its
// organization admin, marks the link used, and answers a
// code. Each token here is minted with mintSignUpToken, at
// the fixed clock every test sets.

const AUTHORIZE = '/authentication/authorize';
const TOKEN = '/authentication/token';
const AUTHORIZE_PATH = '/authentication/authorize/';
const CODES_PATH = '/authentication/authorization-codes/';
const IDENTITIES_PATH = '/identities/';
const CLIENT = 'web-app';
const VERIFIER = 'pkce-verifier-sign-up';
const CHALLENGE = {
    code_challenge: bytesToBase64Url(await sha256Bytes(VERIFIER)),
    code_challenge_method: 'S256',
};
const IDENTIFIER = /^[A-Za-z0-9_-]{22}$/;
// A set-password link's token: 32 random bytes, base64url.
const TICKET_TOKEN = /#token=([A-Za-z0-9_-]{43})/;
// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';

// The clock every test reads: the request's own stamp is
// taken from it, and so is each link's expiry.
const NOW = '2026-12-17T12:00:00.000000Z';
const NOW_MS = Date.parse(NOW);
const A_YEAR_AGO = '2025-12-17T12:00:00.000000Z';
const NEXT_WEEK = '2026-12-24T12:00:00.000000Z';
const TWO_DAYS_AGO = new Date(NOW_MS - 2 * MS_PER_DAY).toISOString();

const ADA = 'ada@example.com';
const NEW = 'a new passphrase';
const SHORT = 'fourteen chars';
const NAME = 'Ada Lovelace';
const ORGANIZATION_NAME = 'Analytical Engines';

// The two standings a link may redeem at.
const STANDINGS = ['free', 'unclaimed'] as const;
type Standing = (typeof STANDINGS)[number];

Deno.test.afterEach(() => {
    resetClock();
    setPasswordHasher(testScryptHash);
});

type Door = ReturnType<typeof mailHandler>;

type World = {
    readonly db: BackedDbAdapter;
    readonly door: Door;
    // The organization that invites, and its organization
    // admin's token.
    readonly alpha: Id;
    readonly adminToken: string;
};

async function world(): Promise<World> {
    setClockForTest(() => NOW_MS);
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    const alpha = generateIdentifier();
    await seedOrganizationDocument(db, alpha, 'Alpha');
    await seedPersonIdentity(db, ADMIN, {
        name: 'Admin', email: 'admin@example.com',
        phone: '', bio: '',
    });
    await seedSeat(db, alpha, ADMIN, 'admin', SEATED_AT);
    return {
        db,
        door: mailHandler(alwaysSent),
        alpha,
        adminToken: await organizationToken(ADMIN, alpha),
    };
}

// Every argument of every captured line, as one text each.
function textsOf(calls: readonly unknown[][]): string[] {
    return calls.flat().map((argument) => Deno.inspect(argument, {
        depth: Infinity,
        iterableLimit: Infinity,
        strAbbreviateSize: Infinity,
    }));
}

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

// Alpha's organization admin invites `email`, dated `at`;
// the invitation makes a person with no identity PII where
// no one holds the address.
async function invited(
    fx: World,
    email: string,
    at: string,
): Promise<{ readonly identityId: Id; readonly name: string }> {
    const { response } = await sent(fx, fx.db, apiRequest({
        method: 'POST',
        path: '/organizations/' + fx.alpha + '/invitations/',
        token: fx.adminToken,
        body: { email, at, expiresAt: NEXT_WEEK },
    }));
    assertStrictEquals(response.status, 201);
    const { identity_id: identityId } = await response.json() as {
        identity_id: Id;
    };
    await fx.door.mail.supervisor.settled();
    return {
        identityId,
        name: membershipNameOf(fx.alpha, identityId),
    };
}

// The set-password token the last invitation mail carried.
function ticketTokenOf(fx: World): string {
    const message = fx.door.sender.messages.at(-1);
    assert(message !== undefined, 'the door mailed a link');
    const match = TICKET_TOKEN.exec(message.text);
    if (match === null || match[1] === undefined) {
        throw new Error('no ticket in the mail');
    }
    return match[1];
}

// The address's standing before the link redeems: nobody
// holds it, or an invitation made a person with no identity
// PII.
async function standingAt(
    fx: World,
    standing: Standing,
    email = ADA,
    at = NOW,
): Promise<Id | undefined> {
    if (standing === 'free') return undefined;
    const { identityId } = await invited(fx, email, at);
    return identityId;
}

// The header every sign-up token carries, and the HKDF info
// its key is derived under (api/sign-up-links.ts).
const SIGN_UP_HEADER = base64UrlEncode(
    JSON.stringify({ alg: 'HS256', typ: 'sign-up+jwt' }),
);
const SIGN_UP_KEY_INFO = 'fusion-angle sign-up link';

// A token signed as mint signs one, over claims mint refuses
// to sign: what a forger with the key could make, and what
// verify must still judge.
async function signedSignUpToken(email: string): Promise<string> {
    const base = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(hmacSigningKeyMaterial()),
        'HKDF', false, ['deriveKey'],
    );
    const key = await crypto.subtle.deriveKey(
        {
            name: 'HKDF', hash: 'SHA-256',
            salt: new Uint8Array(),
            info: new TextEncoder().encode(SIGN_UP_KEY_INFO),
        },
        base,
        { name: 'HMAC', hash: 'SHA-256', length: 256 },
        false, ['sign'],
    );
    const signingInput = SIGN_UP_HEADER + '.' + base64UrlEncode(
        JSON.stringify({
            aud: SIGN_UP_AUDIENCE,
            email,
            exp: NOW_MS / MS_PER_SECOND + SECONDS_PER_DAY,
            jti: generateIdentifier(),
        }),
    );
    const mac = await crypto.subtle.sign(
        'HMAC', key, new TextEncoder().encode(signingInput),
    );
    return signingInput + '.' + bytesToBase64Url(new Uint8Array(mac));
}

// Every password the hasher is asked for from here on.
function countingHashes(): string[] {
    const hashed: string[] = [];
    setPasswordHasher((plaintext) => {
        hashed.push(plaintext);
        return testScryptHash(plaintext);
    });
    return hashed;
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

function signUp(
    token: string,
    password = NEW,
    extra: Record<string, unknown> = {},
): Request {
    return authorizeWith(basicAuthorization(token, password), {
        method: 'sign-up',
        client_id: CLIENT,
        ...CHALLENGE,
        name: '  ' + NAME + '  ',
        organization_name: ' ' + ORGANIZATION_NAME + ' ',
        ...extra,
    });
}

function setPassword(token: string, password: string): Request {
    return authorizeWith(basicAuthorization(token, password), {
        method: 'set-password',
        client_id: CLIENT,
        ...CHALLENGE,
        name: 'Ann Lee',
    });
}

function signIn(email: string, password: string): Request {
    return authorizeWith(basicAuthorization(email, password), {
        method: 'password', client_id: CLIENT, ...CHALLENGE,
    });
}

function linkFor(email = ADA): Promise<string> {
    return mintSignUpToken(email, NOW);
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

function codeGrant(code: string): Request {
    return apiRequest({
        method: 'POST',
        path: TOKEN,
        headers: { authorization: basicAuthorization(code, VERIFIER) },
        body: { grant_type: 'authorization_code', client_id: CLIENT },
    });
}

type Session = { readonly access: string; readonly refresh: string };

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

// The bearer exchanged for one naming no organization, as
// the web client does at boot: where the person lands.
async function landed(fx: World, bearer: string): Promise<{
    readonly organization: Id | undefined;
    readonly roles: readonly string[];
}> {
    const { response } = await sent(fx, fx.db, apiRequest({
        method: 'POST',
        path: TOKEN,
        token: bearer,
        body: { grant_type: 'token-exchange' },
    }));
    assertStrictEquals(response.status, 200);
    await response.body?.cancel();
    const claims = decodeAccessToken(
        authParamOf(response, 'access_token'),
    );
    return { organization: claims.organization, roles: claims.roles };
}

// Signs in with the password and lands.
async function signedIn(
    fx: World,
    email: string,
    password: string,
): Promise<{ readonly session: Session; readonly organization: Id }> {
    const { response } = await sent(fx, fx.db, signIn(email, password));
    const session = await sessionOf(fx, response);
    const { organization } = await landed(fx, session.access);
    assert(organization !== undefined);
    return { session, organization };
}

function requestIdOf(response: Response): string {
    const requestId = response.headers.get('request-id');
    if (requestId === null) throw new Error('no request id');
    return requestId;
}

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

// The identities whose live PII holds `email`.
async function holdersOf(db: DbAdapter, email = ADA): Promise<Id[]> {
    return (await deriveIdentityPiiRows(db))
        .filter((pii) => pii.email === email)
        .map((pii) => pii.id);
}

// Every organization's document but the world's own.
async function madeOrganizations(fx: World): Promise<Id[]> {
    return [...new Set((await ownerPairsOf(fx.db))
        .filter((row) => row.path === ORGANIZATIONS_PATH
            && row.name !== fx.alpha)
        .map((row) => row.name))];
}

async function credentialCount(db: DbAdapter, id: Id): Promise<number> {
    return (await deriveCredentialHeadsFor(db, id)).length;
}

// The 401 sign-in answers a password that matches nothing,
// whole.
async function signInRefusal(fx: World) {
    const { response } = await sent(
        fx, fx.db, signIn('nobody@example.com', 'not the password'),
    );
    return wholeAnswerOf(response, new Map());
}

// The one line a refused link logs, naming its kind.
function refusalLogged(lines: unknown[][], kind: string): void {
    assertStrictEquals(lines.length, 1);
    const [message, fields] = lines[0]!;
    assertStrictEquals(message, 'authentication failed');
    assertEquals(
        (fields as Record<string, unknown>)['reason'],
        'invalid sign-up link: ' + kind,
    );
}

for (const standing of STANDINGS) {
    Deno.test('the link makes the account and signs it in ('
        + standing + ')', async () => {
        const fx = await world();
        const held = await standingAt(fx, standing);
        const { response, lines } = await sent(
            fx, fx.db, signUp(await linkFor()),
        );
        assertStrictEquals(response.status, 200);
        assertEquals(lines, []);
        const [identityId] = await holdersOf(fx.db);
        assert(identityId !== undefined);
        if (held !== undefined) assertStrictEquals(identityId, held);
        const [organizationId] = await madeOrganizations(fx);
        assert(organizationId !== undefined);
        const session = await sessionOf(fx, response);
        const flat = decodeAccessToken(session.access);
        assertStrictEquals(flat.sub, identityId);
        assertEquals(flat.organizations, [organizationId]);
        const scoped = await landed(fx, session.access);
        assertStrictEquals(scoped.organization, organizationId);
        assertEquals(scoped.roles, ['admin:' + organizationId]);
        const again = await signedIn(fx, ADA, NEW);
        assertStrictEquals(again.organization, organizationId);
    });

    Deno.test('one statement lands exactly these rows ('
        + standing + ')', async () => {
        const fx = await world();
        await standingAt(fx, standing);
        const token = await linkFor();
        const claims = decodeSignUpClaims(token);
        assert(claims !== null);
        const { response } = await sent(fx, fx.db, signUp(token));
        assertStrictEquals(response.status, 200);
        const code = authParamOf(response, 'code');
        const rows = await landedBy(fx.db, response);
        const [identityId] = await holdersOf(fx.db);
        assert(identityId !== undefined);
        const [organizationId] = await madeOrganizations(fx);
        assert(organizationId !== undefined);
        const credential = rows.find(
            (row) => row.path === credentialsPrefixFor(identityId),
        );
        assert(credential !== undefined);
        assertMatch(credential.name, IDENTIFIER);
        const seat = membershipNameOf(organizationId, identityId);
        const expected: [string, string, string][] = [
            ['POST', AUTHORIZE_PATH, ''],
            ['PUT', credentialsPrefixFor(identityId), credential.name],
            ['PUT', CODES_PATH, await sha256Hex(code)],
            ['PUT', SIGN_UP_LINKS_PATH, claims.jti],
            ['PUT', identityPrefixFor(identityId), PII_DOCUMENT_NAME],
            ['PUT', ORGANIZATIONS_PATH, organizationId],
            ['PUT', MEMBERSHIPS_PATH, seat],
            ['PUT', membershipProfilePathOf(seat), PII_DOCUMENT_NAME],
            ['PUT', defaultOrganizationPrefix(identityId), ''],
        ];
        if (standing === 'free') {
            expected.push(['PUT', IDENTITIES_PATH, identityId]);
        }
        assertEquals(
            rows.map((row) => [row.method, row.path, row.name]).sort(),
            expected.sort(),
        );
        assertStrictEquals(rows.length, standing === 'free' ? 10 : 9);
        // One request, asked by the person it makes or
        // completes.
        assertEquals(
            [...new Set(rows.map((row) => row.requester_identity_id))],
            [identityId],
        );
        assertStrictEquals(
            new Set(rows.map((row) => row.operation_id)).size, 1,
        );
        const stateAt = (path: string): Record<string, unknown> => {
            const row = rows.find((candidate) => candidate.path === path);
            assert(row !== undefined, 'a row at ' + path);
            return bodyOf(row.response);
        };
        const { at: requestAt, ...credentialRest } =
            stateAt(credentialsPrefixFor(identityId));
        assert(typeof requestAt === 'string');
        // The fixed clock's millisecond; the three digits
        // below it are nowUtc's same-millisecond sequence.
        assertMatch(
            requestAt,
            new RegExp('^' + NOW.slice(0, -4).replace(/\./g, '\\.')
                + '\\d{3}Z$'),
        );
        assertEquals(credentialRest, {
            id: credential.name,
            identity_id: identityId,
            kind: 'password',
            status: 'set',
        });
        const verifier = verifierOf(
            new TextEncoder().encode(credential.response_secrets),
        );
        assert(verifier !== null);
        assert(await verifyPassword(NEW, verifier));
        assertEquals(stateAt(CODES_PATH), {
            client_id: CLIENT,
            credential_id: credential.name,
            code_challenge: CHALLENGE.code_challenge,
        });
        // The used mark is named by the verified jti and
        // holds the expiry alone.
        assertEquals(stateAt(SIGN_UP_LINKS_PATH), { exp: claims.exp });
        assertEquals(stateAt(identityPrefixFor(identityId)), {
            name: NAME,
            email: ADA,
            phone: '',
            bio: '',
        });
        assertEquals(stateAt(ORGANIZATIONS_PATH), {
            id: organizationId,
            name: ORGANIZATION_NAME,
            domain: '',
            next_billing: '',
            seats: 200,
            projects_limit: 50,
            ideas_limit: 1000,
        });
        assertEquals(stateAt(MEMBERSHIPS_PATH), {
            id: seat,
            organization_id: organizationId,
            identity_id: identityId,
            type: 'admin',
            state: 'accepted',
            at: requestAt,
        });
        // The seat's member PII is a genesis whose phone and
        // bio are empty in both standings.
        assertEquals(stateAt(membershipProfilePathOf(seat)), {
            name: NAME,
            email: ADA,
            phone: '',
            bio: '',
        });
        assertEquals(stateAt(defaultOrganizationPrefix(identityId)), {
            id: identityId,
            organization_id: organizationId,
        });
        if (standing === 'free') {
            assertEquals(stateAt(IDENTITIES_PATH), {
                id: identityId, kind: 'person',
            });
        }
        // Every document is born here.
        for (const row of rows) {
            assertStrictEquals(
                row.supersedes, NIL_IDENTIFIER, row.path + row.name,
            );
        }
        // The organization's first row names the person, so
        // it is young at the request's own stamp.
        const young = await fx.db.backend.read((tx) =>
            isYoungOrganization(
                tx, organizationId, Date.parse(requestAt),
            ));
        assert(young, 'the new organization is young');
        const [genesis] = await fx.db.backend.read((tx) =>
            tx.getDocumentHistory(ORGANIZATIONS_PATH, organizationId));
        assert(genesis !== undefined);
        assertStrictEquals(genesis.requester_identity_id, identityId);
        assert(genesis.requester_identity_id !== SYSTEM_MEMBER_ID);
    });
}

Deno.test('a sign-up\'s founder holds a member PII of the typed'
    + ' name and the link\'s address', async () => {
    const fx = await world();
    const { response } = await sent(
        fx, fx.db, signUp(await linkFor()),
    );
    assertStrictEquals(response.status, 200);
    const rows = await landedBy(fx.db, response);
    const [identityId] = await holdersOf(fx.db);
    assert(identityId !== undefined);
    const [organizationId] = await madeOrganizations(fx);
    assert(organizationId !== undefined);
    const slot = membershipProfilePathOf(
        membershipNameOf(organizationId, identityId),
    );
    const held = rows.filter((row) => row.path === slot);
    assertStrictEquals(held.length, 1);
    assertStrictEquals(held[0]?.method, 'PUT');
    assertStrictEquals(held[0]?.name, PII_DOCUMENT_NAME);
    assertEquals(bodyOf(held[0]!.response), {
        name: NAME, email: ADA, phone: '', bio: '',
    });
});

// A link's address is the one verify admits: a mailbox as
// normalizedEmail leaves it. One signed otherwise is
// damaged, and a body's address is nobody's.
Deno.test('a link whose address is not normalized is refused, and'
    + ' a body\'s address is never stored', async () => {
    const fx = await world();
    const refusal = await signInRefusal(fx);
    const before = await pairCount(fx.db);
    const hashed = countingHashes();
    const unnormalized = [
        'Ada@Example.COM',
        ' ada@example.com',
        // A mailbox of 254 units whose lowercase is 255.
        '\u0130' + 'a'.repeat(241) + '@example.com',
    ];
    for (const email of unnormalized) {
        const { response, lines } = await sent(
            fx, fx.db, signUp(await signedSignUpToken(email)),
        );
        assertEquals(
            await wholeAnswerOf(response, new Map()), refusal, email,
        );
        refusalLogged(lines, 'malformed');
    }
    assertStrictEquals(await pairCount(fx.db), before);
    assertEquals(hashed, []);
    const { response } = await sent(fx, fx.db, signUp(
        await linkFor(), NEW, { email: 'eve@example.com' },
    ));
    assertStrictEquals(response.status, 200);
    await response.body?.cancel();
    assertStrictEquals((await holdersOf(fx.db)).length, 1);
    assertEquals(await holdersOf(fx.db, 'eve@example.com'), []);
});

for (const standing of STANDINGS) {
    Deno.test('an earlier seat does not move where they land ('
        + standing + ')', async () => {
        const fx = await world();
        // An unclaimed person's invitation is already dated a
        // year back; a free address's comes after.
        const held = await standingAt(fx, standing, ADA, A_YEAR_AGO);
        const { response } = await sent(
            fx, fx.db, signUp(await linkFor()),
        );
        const session = await sessionOf(fx, response);
        const [own] = await madeOrganizations(fx);
        assert(own !== undefined);
        const { identityId, name } = held === undefined
            ? await invited(fx, ADA, A_YEAR_AGO)
            : { identityId: held, name: membershipNameOf(fx.alpha, held) };
        const accepted = await fx.door.handle(
            fx.db,
            await invitationLatched(fx.db, apiRequest({
                method: 'PUT',
                path: '/identities/' + identityId + '/invitations/'
                    + name,
                token: session.access,
                body: acceptBodyOf(A_YEAR_AGO),
            })),
        );
        assertStrictEquals(accepted.status, 200);
        const seat = await accepted.json() as { at: string };
        assertStrictEquals(seat.at, A_YEAR_AGO);
        const again = await signedIn(fx, ADA, NEW);
        assertStrictEquals(again.organization, own);
    });
}

Deno.test('an invited person keeps their invitation (unclaimed)',
async () => {
    const fx = await world();
    const identityId = await standingAt(fx, 'unclaimed');
    assert(identityId !== undefined);
    const name = membershipNameOf(fx.alpha, identityId);
    const { response } = await sent(fx, fx.db, signUp(await linkFor()));
    const session = await sessionOf(fx, response);
    const [own] = await madeOrganizations(fx);
    assert(own !== undefined);
    const pending = await fx.db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, name,
    );
    assert(pending !== null);
    assertStrictEquals(bodyOf(pending.response)['state'], 'pending');
    const accepted = await fx.door.handle(
        fx.db,
        await invitationLatched(fx.db, apiRequest({
            method: 'PUT',
            path: '/identities/' + identityId + '/invitations/' + name,
            token: session.access,
            body: acceptBodyOf(NOW),
        })),
    );
    assertStrictEquals(accepted.status, 200);
    await accepted.body?.cancel();
    const again = await signedIn(fx, ADA, NEW);
    assertStrictEquals(again.organization, own);
});

const USED = 'used@example.com';

for (const standing of STANDINGS) {
    Deno.test('every refused link answers sign-in\'s 401, whole,'
        + ' and stores nothing (' + standing + ')', async () => {
        const fx = await world();
        const refusal = await signInRefusal(fx);
        const live = await linkFor();
        const [head, claims, signature] = live.split('.');
        // The first character carries six bits of the MAC;
        // the last carries four, and two the decoder drops.
        const flipped = (signature!.startsWith('A') ? 'B' : 'A')
            + signature!.slice(1);
        // A link already redeemed, and one for an address that
        // has an account since.
        await standingAt(fx, standing, USED);
        const used = await linkFor(USED);
        const usedFirst = await sent(fx, fx.db, signUp(used));
        assertStrictEquals(usedFirst.response.status, 200);
        const cases: [string, string][] = [
            ['malformed', 'not a token'],
            ['malformed', head + '.' + claims],
            ['bad-signature', head + '.' + claims + '.' + flipped],
            ['malformed', await devToken()],
            ['expired', await mintSignUpToken(ADA, TWO_DAYS_AGO)],
            ['used', used],
            ['has-account', await linkFor(USED)],
        ];
        const before = await pairCount(fx.db);
        // A refusal buys no hash.
        const hashed = countingHashes();
        for (const [kind, token] of cases) {
            const { response, lines } = await sent(
                fx, fx.db, signUp(token),
            );
            assertEquals(
                await wholeAnswerOf(response, new Map()), refusal, kind,
            );
            refusalLogged(lines, kind);
        }
        assertStrictEquals(await pairCount(fx.db), before);
        assertEquals(hashed, []);
    });
}

for (const standing of STANDINGS) {
    Deno.test('a used link stays used after the person removes their'
        + ' PII (' + standing + ')', async () => {
        const fx = await world();
        await standingAt(fx, standing);
        const token = await linkFor();
        const { response } = await sent(fx, fx.db, signUp(token));
        const session = await sessionOf(fx, response);
        const { organization } = await landed(fx, session.access);
        assert(organization !== undefined);
        const [identityId] = await holdersOf(fx.db);
        assert(identityId !== undefined);
        const scoped = await sent(fx, fx.db, apiRequest({
            method: 'POST', path: TOKEN, token: session.access,
            body: { grant_type: 'token-exchange', organization },
        }));
        const bearer = authParamOf(scoped.response, 'access_token');
        await scoped.response.body?.cancel();
        const removed = await fx.door.handle(fx.db, apiRequest({
            method: 'DELETE',
            path: '/identities/' + identityId + '/pii',
            token: bearer,
        }));
        assertStrictEquals(removed.status, 204);
        assertEquals(await holdersOf(fx.db), []);
        const before = await pairCount(fx.db);
        const replay = await sent(
            fx, fx.db, signUp(token, 'another passphrase'),
        );
        assertStrictEquals(replay.response.status, 401);
        refusalLogged(replay.lines, 'used');
        assertStrictEquals(await pairCount(fx.db), before);
        assertEquals(await holdersOf(fx.db), []);
    });
}

// One 200 and one 401, one person at the address, and one
// organization.
async function assertOneAccount(
    fx: World,
    responses: readonly Response[],
): Promise<void> {
    assertEquals(responses.map((r) => r.status).sort(), [200, 401]);
    for (const response of responses) await response.body?.cancel();
    assertStrictEquals((await holdersOf(fx.db)).length, 1);
    assertStrictEquals((await madeOrganizations(fx)).length, 1);
    const people = (await ownerPairsOf(fx.db)).filter(
        (row) => row.path === IDENTITIES_PATH && row.name !== ADMIN,
    );
    assertStrictEquals(people.length, 1);
}

for (const standing of STANDINGS) {
    Deno.test('two redemptions of one link make one account ('
        + standing + ')', async () => {
        const fx = await world();
        await standingAt(fx, standing);
        const token = await linkFor();
        const answers = await logged(() => Promise.all([
            fx.door.handle(fx.db, signUp(token)),
            fx.door.handle(fx.db, signUp(token, 'another passphrase')),
        ]));
        await assertOneAccount(fx, answers.result);
    });

    Deno.test('two links for one address make one account ('
        + standing + ')', async () => {
        const fx = await world();
        await standingAt(fx, standing);
        const [first, second] = [await linkFor(), await linkFor()];
        const answers = await logged(() => Promise.all([
            fx.door.handle(fx.db, signUp(first)),
            fx.door.handle(fx.db, signUp(second, 'another passphrase')),
        ]));
        await assertOneAccount(fx, answers.result);
    });

    // The second link redeems whole between the first's read
    // and its transaction: only the hold and the read again
    // inside it keep one account.
    Deno.test('two links for one address make one account, the'
        + ' second landing between the first\'s read and its'
        + ' statement (' + standing + ')', async () => {
        const fx = await world();
        await standingAt(fx, standing);
        const [first, second] = [await linkFor(), await linkFor()];
        let between: Response | undefined;
        const raced = pausedBeforeTransactions(fx.db, [async () => {
            between = (await sent(fx, fx.db, signUp(second))).response;
        }]);
        const { response, lines } = await sent(
            fx, raced, signUp(first),
        );
        assert(between !== undefined);
        refusalLogged(lines, 'has-account');
        await assertOneAccount(fx, [between, response]);
    });
}

// What a sign-up and a set-password link of one person leave:
// one 200, one 401, one credential, and an organization only
// where the sign-up won.
async function assertOnePassword(
    fx: World,
    identityId: Id,
    signUpAnswer: Response,
    setAnswer: Response,
): Promise<void> {
    assertEquals(
        [signUpAnswer.status, setAnswer.status].sort(), [200, 401],
    );
    assertStrictEquals(await credentialCount(fx.db, identityId), 1);
    assertStrictEquals(
        (await madeOrganizations(fx)).length,
        signUpAnswer.status === 200 ? 1 : 0,
    );
    assertEquals(await holdersOf(fx.db), [identityId]);
    await signUpAnswer.body?.cancel();
    await setAnswer.body?.cancel();
}

Deno.test('a sign-up and a set-password link for one person leave'
    + ' one password (unclaimed), at once', async () => {
    const fx = await world();
    const { identityId } = await invited(fx, ADA, NOW);
    const ticket = ticketTokenOf(fx);
    const link = await linkFor();
    const { result } = await logged(() => Promise.all([
        fx.door.handle(fx.db, signUp(link)),
        fx.door.handle(fx.db, setPassword(ticket, 'a ticket passphrase')),
    ]));
    await assertOnePassword(fx, identityId, result[0], result[1]);
});

// The invitation leaves a person whose identity PII was never
// written. Set-password and sign-up both write its genesis, so
// the later statement goes stale, lands nothing, and reads
// again: sign-in's 401.
Deno.test('a sign-up and a set-password link for one person leave'
    + ' one password (unclaimed), the set landing first',
async () => {
    const fx = await world();
    const refusal = await signInRefusal(fx);
    const { identityId } = await invited(fx, ADA, NOW);
    assertStrictEquals(
        await fx.db.messagePairs.getHeadPair(
            identityPrefixFor(identityId), PII_DOCUMENT_NAME,
        ),
        null,
    );
    const ticket = ticketTokenOf(fx);
    let set: Response | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        set = (await sent(
            fx, fx.db, setPassword(ticket, 'a ticket passphrase'),
        )).response;
    }]);
    const { response, lines } = await sent(
        fx, raced, signUp(await linkFor()),
    );
    assert(set !== undefined);
    assertStrictEquals(set.status, 200);
    assertStrictEquals(response.status, 401);
    assertEquals(
        await wholeAnswerOf(response.clone(), new Map()), refusal,
    );
    refusalLogged(lines, 'has-account');
    assertEquals(await landedBy(fx.db, response), []);
    await assertOnePassword(fx, identityId, response, set);
});

// The person's set-password link lands their identity PII
// between the sign-up's read and its hold; then, under the
// hold, after its read again found them and before its
// statement, their removal of it lands in the hold's
// transaction, past the doors. The completion's genesis is
// stale over the tombstone, so it lands nothing, and its retry
// reads the address free: the link makes a new person, and the
// erased one keeps their tombstone and their one password.
Deno.test('a sign-up whose person removes the identity PII their link'
    + ' landed inside its hold completes no one', async () => {
    const fx = await world();
    const { identityId } = await invited(fx, ADA, NOW);
    const ticket = ticketTokenOf(fx);
    let set: Response | undefined;
    let removal: MessagePair | undefined;
    const paused = pausedBeforeTransactions(fx.db, [async () => {
        set = (await sent(
            fx, fx.db, setPassword(ticket, 'a ticket passphrase'),
        )).response;
        const head = await fx.db.messagePairs.getHeadPair(
            identityPrefixFor(identityId), PII_DOCUMENT_NAME,
        );
        assert(head !== null);
        removal = await identityPiiRemovalOf(identityId, head.id);
    }]);
    let removed: string | undefined;
    const raced = insideHold(paused, async (view) => {
        assert(removal !== undefined);
        removed = (await runWrite(
            view, attemptFor([removal]), [removal],
        )).outcome;
    });
    const { response, lines } = await sent(
        fx, raced, signUp(await linkFor()),
    );
    assert(set !== undefined);
    assertStrictEquals(set.status, 200);
    await set.body?.cancel();
    assertStrictEquals(removed, 'land');
    assertStrictEquals(response.status, 200);
    assertEquals(lines, []);
    const rows = await landedBy(fx.db, response);
    const made = rows.find((row) => row.path === IDENTITIES_PATH);
    assert(made !== undefined, 'the sign-up made no person');
    assert(made.name !== identityId);
    assertEquals(
        rows.filter((row) => row.path === identityPrefixFor(identityId)
            || row.path === credentialsPrefixFor(identityId)),
        [],
    );
    assert(removal !== undefined);
    const head = await fx.db.messagePairs.getHeadPair(
        identityPrefixFor(identityId), PII_DOCUMENT_NAME,
    );
    assertEquals([head?.id, head?.method], [removal.id, 'DELETE']);
    assertStrictEquals(await credentialCount(fx.db, identityId), 1);
    assertEquals(await holdersOf(fx.db), [made.name]);
    const organizations = await madeOrganizations(fx);
    assertStrictEquals(organizations.length, 1);
    const session = await sessionOf(fx, response);
    assertEquals(
        await landed(fx, session.access),
        { organization: organizations[0], roles: [
            'admin:' + organizations[0],
        ] },
    );
    assertStrictEquals(decodeAccessToken(session.access).sub, made.name);
});

// The sign-up lands the genesis first, so the first password's
// goes stale, lands nothing, and its retry reads the sign-up's
// credential: superseded, sign-in's 401.
Deno.test('a sign-up and a set-password link for one person leave'
    + ' one password (unclaimed), the sign-up landing first',
async () => {
    const fx = await world();
    const refusal = await signInRefusal(fx);
    const { identityId } = await invited(fx, ADA, NOW);
    assertStrictEquals(
        await fx.db.messagePairs.getHeadPair(
            identityPrefixFor(identityId), PII_DOCUMENT_NAME,
        ),
        null,
    );
    const ticket = ticketTokenOf(fx);
    const link = await linkFor();
    let up: Response | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        up = (await sent(fx, fx.db, signUp(link))).response;
    }]);
    const { response, lines } = await sent(
        fx, raced, setPassword(ticket, 'a ticket passphrase'),
    );
    assert(up !== undefined);
    assertStrictEquals(up.status, 200);
    assertStrictEquals(response.status, 401);
    assertEquals(
        await wholeAnswerOf(response.clone(), new Map()), refusal,
    );
    assertEquals(
        lines.map((line) => (line[1] as { reason: string }).reason),
        ['invalid ticket: superseded'],
    );
    assertEquals(await landedBy(fx.db, response), []);
    await assertOnePassword(fx, identityId, up, response);
});

Deno.test('an invitation that lands first is completed, not'
    + ' duplicated (free)', async () => {
    const fx = await world();
    let person: Id | undefined;
    const raced = pausedBeforeTransactions(fx.db, [async () => {
        person = (await invited(fx, ADA, NOW)).identityId;
    }]);
    const { response } = await sent(fx, raced, signUp(await linkFor()));
    assertStrictEquals(response.status, 200);
    assert(person !== undefined);
    assertEquals(await holdersOf(fx.db), [person]);
    const rows = await landedBy(fx.db, response);
    assertStrictEquals(rows.length, 9);
    assert(!rows.some((row) => row.path === IDENTITIES_PATH));
    const pending = await fx.db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, membershipNameOf(fx.alpha, person),
    );
    assert(pending !== null);
    assertStrictEquals(bodyOf(pending.response)['state'], 'pending');
    await signedIn(fx, ADA, NEW);
});

Deno.test('a sign-up completes a person with no identity PII by its'
    + ' genesis', async () => {
    const fx = await world();
    const id = await seedUnwrittenInvitee(fx.db, fx.alpha, ADA, NOW);
    const { response } = await sent(fx, fx.db, signUp(await linkFor()));
    assertStrictEquals(response.status, 200);
    const rows = await landedBy(fx.db, response);
    assertStrictEquals(rows.length, 9);
    assert(!rows.some((row) => row.path === IDENTITIES_PATH));
    const pii = rows.filter((row) => row.path === identityPrefixFor(id));
    assertStrictEquals(pii.length, 1);
    assertStrictEquals(pii[0]!.method, 'PUT');
    assertStrictEquals(pii[0]!.name, PII_DOCUMENT_NAME);
    assertStrictEquals(pii[0]!.supersedes, NIL_IDENTIFIER);
    assertEquals(bodyOf(pii[0]!.response), {
        name: NAME, email: ADA, phone: '', bio: '',
    });
    const holder = await addressHolderOf(fx.db, ADA);
    assertStrictEquals(holder?.id, id);
    assertStrictEquals(holder?.source, 'identity-pii');
    const pending = await fx.db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, membershipNameOf(fx.alpha, id),
    );
    assert(pending !== null);
    assertStrictEquals(bodyOf(pending.response)['state'], 'pending');
    // An account: the new password signs the person in, and
    // lands them in the organization they found, as its
    // organization admin.
    const { organization } = await signedIn(fx, ADA, NEW);
    assertEquals(await madeOrganizations(fx), [organization]);
    const founder = await fx.db.messagePairs.getHeadPair(
        MEMBERSHIPS_PATH, membershipNameOf(organization, id),
    );
    assert(founder !== null);
    assertEquals(
        [
            bodyOf(founder.response)['state'],
            bodyOf(founder.response)['type'],
        ],
        ['accepted', 'admin'],
    );
});

// The person's seats hold two addresses: the store's fault,
// which the standing throws for either address, naming
// neither. Each completion is the 500, logs one line that
// holds no address, and hashes and lands nothing.
Deno.test('a link for a person with no identity PII whose seats hold'
    + ' two addresses is a store fault', async () => {
    const fx = await world();
    const id = await seedUnwrittenInvitee(fx.db, fx.alpha, ADA, NOW);
    const other = generateIdentifier();
    const elsewhere = 'other@example.com';
    await landMembership(fx.db, other, id, 'pending', 'member', NOW);
    await landMemberPii(fx.db, other, id, {
        name: '', email: elsewhere, phone: '', bio: '',
    });
    const fault = 'identity ' + id + ' holds member PII of two addresses';
    const hashed = countingHashes();
    const asked = [['first', ADA], ['other', elsewhere]] as const;
    for (const [said, email] of asked) {
        const before = await pairCount(fx.db);
        const { response, lines } = await sent(
            fx, fx.db, signUp(await linkFor(email)),
        );
        assertStrictEquals(response.status, 500, said);
        assertEquals(await wholeAnswerOf(response, new Map()), {
            status: 500,
            headers: [
                ['cache-control', 'no-store'],
                ['content-type', 'application/json'],
                ['request-id', '<request-id>'],
            ],
            body: '{"error":"internal error"}',
        });
        assertEquals(lines.map((line) => line[0]), ['request failed']);
        const error = lines[0]![2];
        assert(error instanceof Error, 'the line keeps the fault');
        assertStrictEquals(error.message, fault);
        for (const text of textsOf(lines)) {
            assert(!text.includes(ADA), 'a log holds the address');
            assert(!text.includes(elsewhere), 'a log holds the other');
        }
        assertStrictEquals(await pairCount(fx.db), before);
    }
    assertEquals(hashed, []);
});

// The person erased their identity PII while their seat's
// member PII still holds the address. A tombstone is written,
// so the address is free: the link makes a new person, and
// nothing of the erased one is handed over or written.
Deno.test('a link for an erased person\'s address makes a new person'
    + ' and hands nothing of theirs over', async () => {
    const fx = await world();
    const erased = generateIdentifier();
    await seedPersonIdentity(fx.db, erased, {
        name: 'Ada', email: ADA, phone: '', bio: '',
    });
    await seedSeat(fx.db, fx.alpha, erased, 'member', SEATED_AT);
    const seatPii = await landMemberPii(fx.db, fx.alpha, erased, {
        name: 'Ada', email: ADA, phone: '', bio: '',
    });
    const held = await fx.db.messagePairs.getHeadPair(
        identityPrefixFor(erased), PII_DOCUMENT_NAME,
    );
    assert(held !== null);
    const removal = await identityPiiRemovalOf(erased, held.id);
    assertStrictEquals(
        (await runWrite(fx.db, attemptFor([removal]), [removal])).outcome,
        'land',
    );
    const { response, lines } = await sent(
        fx, fx.db, signUp(await linkFor()),
    );
    assertStrictEquals(response.status, 200);
    assertEquals(lines, []);
    const rows = await landedBy(fx.db, response);
    assertStrictEquals(rows.length, 10);
    const made = rows.find((row) => row.path === IDENTITIES_PATH);
    assert(made !== undefined, 'the sign-up made no person');
    assert(made.name !== erased, 'the erased person is handed over');
    assertEquals(
        rows.filter((row) => row.path.includes(erased)
            || row.name.includes(erased)
            || row.requester_identity_id === erased),
        [],
    );
    const slot = await fx.db.messagePairs.getHeadPair(
        identityPrefixFor(erased), PII_DOCUMENT_NAME,
    );
    assertEquals([slot?.id, slot?.method], [removal.id, 'DELETE']);
    const seat = await fx.db.messagePairs.getHeadPair(
        membershipProfilePathOf(membershipNameOf(fx.alpha, erased)),
        PII_DOCUMENT_NAME,
    );
    assertStrictEquals(seat?.id, seatPii.id);
    assertEquals(await holdersOf(fx.db), [made.name]);
    const session = await sessionOf(fx, response);
    assertStrictEquals(decodeAccessToken(session.access).sub, made.name);
});

Deno.test('a link for a person who holds identity PII and no account'
    + ' is refused as an account', async () => {
    const fx = await world();
    const refusal = await signInRefusal(fx);
    const id = generateIdentifier();
    await seedPersonIdentity(fx.db, id, {
        name: '', email: ADA, phone: '', bio: '',
    });
    const { response, lines } = await sent(
        fx, fx.db, signUp(await linkFor()),
    );
    assertStrictEquals(response.status, 401);
    assertEquals(await wholeAnswerOf(response, new Map()), refusal);
    refusalLogged(lines, 'has-account');
    assertEquals(await landedBy(fx.db, response), []);
    assertEquals(await holdersOf(fx.db), [id]);
});

for (const standing of STANDINGS) {
    Deno.test('three attempts each raced are 409 and store nothing ('
        + standing + ')', async () => {
        const fx = await world();
        let person = await standingAt(fx, standing);
        const hashed = countingHashes();
        // Before each attempt's statement the seat's member PII
        // is removed past the doors, which frees the address,
        // and the address is invited again: each read again
        // finds a new holder. A free address is first invited.
        const moved = async () => {
            if (person !== undefined) {
                await landMemberPiiRemoval(fx.db, fx.alpha, person);
            }
            person = (await invited(fx, ADA, NOW)).identityId;
        };
        const raced = pausedBeforeTransactions(
            fx.db, [moved, moved, moved],
        );
        const { response } = await sent(
            fx, raced, signUp(await linkFor()),
        );
        assertStrictEquals(response.status, 409);
        assertEquals(await response.json(), {
            error: 'sign-up contended',
        });
        assertEquals(hashed, [NEW]);
        assertEquals(await landedBy(fx.db, response), []);
        assertEquals(await madeOrganizations(fx), []);
        assert(person !== undefined);
        assertStrictEquals(await credentialCount(fx.db, person), 0);
    });
}

// `db`, noting whether one of its transactions is open.
function notingTransactions(
    db: BackedDbAdapter,
    open: { count: number },
): DbAdapter {
    const backend = new Proxy(db.backend, {
        get(target, key) {
            if (key === 'transaction') {
                return <R>(
                    mode: TxMode,
                    fn: (tx: Tx) => Promise<R>,
                ): Promise<R> => target.transaction(mode, async (tx) => {
                    open.count += 1;
                    try {
                        return await fn(tx);
                    } finally {
                        open.count -= 1;
                    }
                });
            }
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
    return new Proxy(db, {
        get(target, key) {
            if (key === 'backend') return backend;
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

// A transaction holds its connection and the hold for its
// whole body, so the hash runs before one opens.
Deno.test('the password is hashed outside the transaction',
async () => {
    const fx = await world();
    const open = { count: 0 };
    const hashedIn: number[] = [];
    setPasswordHasher((plaintext) => {
        hashedIn.push(open.count);
        return testScryptHash(plaintext);
    });
    const { response } = await sent(
        fx, notingTransactions(fx.db, open), signUp(await linkFor()),
    );
    assertStrictEquals(response.status, 200);
    await response.body?.cancel();
    assertEquals(hashedIn, [0]);
});

// A served adapter counts each statement against the write
// budget (api/write-budget.ts). The redemption's first row
// rings no organization, so it is the person's sign-in, and
// the budget reads the requester inside the transaction.
Deno.test('a served adapter lands the redemption', async () => {
    setClockForTest(() => NOW_MS);
    const backend = new MemoryStorageBackend();
    const db = memoryDbAdapterOver(backend);
    await db.postSchemaCreation();
    const served = servedMemoryDbAdapterOver(
        backend, TEST_NOTIFICATION_LIMITS,
    );
    const door = mailHandler(alwaysSent);
    const { response } = await sent(
        { door }, served, signUp(await linkFor()),
    );
    assertStrictEquals(response.status, 200);
    await response.body?.cancel();
    assertStrictEquals((await landedBy(db, response)).length, 10);
});

Deno.test('the request is judged before the link', async () => {
    const fx = await world();
    const dead = await mintSignUpToken(ADA, TWO_DAYS_AGO);
    const live = await linkFor();
    const before = await pairCount(fx.db);
    const hashed = countingHashes();
    const full = {
        method: 'sign-up', client_id: CLIENT, ...CHALLENGE,
        name: NAME, organization_name: ORGANIZATION_NAME,
    };
    const without = (key: string): Record<string, unknown> =>
        Object.fromEntries(
            Object.entries(full).filter(([name]) => name !== key),
        );
    const cases: [Record<string, unknown>, string, string][] = [
        [without('code_challenge'), NEW,
            'S256 code_challenge is required'],
        [without('client_id'), NEW,
            'expected string for client_id, got undefined'],
        [full, SHORT, NEW_PASSWORD_TOO_SHORT],
        [without('name'), NEW, PERSON_NAME_REFUSED],
        [without('organization_name'), NEW, ORGANIZATION_NAME_REFUSED],
        ...NAMES_REFUSED.map((name): [
            Record<string, unknown>, string, string,
        ] => [{ ...full, name }, NEW, PERSON_NAME_REFUSED]),
        ...NAMES_REFUSED.map((name): [
            Record<string, unknown>, string, string,
        ] => [
            { ...full, organization_name: name }, NEW,
            ORGANIZATION_NAME_REFUSED,
        ]),
    ];
    for (const [body, password, error] of cases) {
        for (const token of [dead, live]) {
            const { response } = await sent(fx, fx.db, authorizeWith(
                basicAuthorization(token, password), body,
            ));
            assertStrictEquals(response.status, 400);
            assertEquals(await response.json(), { error });
        }
    }
    assertStrictEquals(await pairCount(fx.db), before);
    assertEquals(hashed, []);
});

Deno.test('no visible column and no log line holds the token or'
    + ' the password', async () => {
    const fx = await world();
    const lines: unknown[][] = [];
    const through = async (request: Request): Promise<Response> => {
        const answered = await sent(fx, fx.db, request);
        lines.push(...answered.lines);
        return answered.response;
    };
    const token = await linkFor();
    const password = 'a passphrase: rests nowhere';
    const basic = basicAuthorization(token, password)
        .slice('Basic '.length);
    const redeemed = await through(signUp(token, password));
    assertStrictEquals(redeemed.status, 200);
    const replayed = await through(signUp(token, password));
    assertStrictEquals(replayed.status, 401);
    await replayed.body?.cancel();
    await through(signUp(token, SHORT));
    const session = await sessionOf(fx, redeemed);
    await landed(fx, session.access);
    const rows = await ownerPairsOf(fx.db);
    const secrets = [token, password, basic];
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
    const logText = textsOf(lines).join('\n');
    assert(lines.length > 0, 'the replay logged its reason');
    for (const secret of [...secrets, token.split('.')[2]!]) {
        assert(!logText.includes(secret), 'a log line holds a secret');
    }
    // The token and the password rest in one place, the
    // redemption's request secrets, as the Authorization line
    // it carried, and nowhere as their own text.
    const holders = (secret: string): string[] => rows.flatMap(
        (row) => Object.entries(row)
            .filter(([, value]) => String(value).includes(secret))
            .map(([column]) => row.path + '.' + column),
    );
    assertEquals(holders(basic), [AUTHORIZE_PATH + '.request_secrets']);
    assertEquals(holders(token), []);
    assertEquals(holders(password), []);
});
