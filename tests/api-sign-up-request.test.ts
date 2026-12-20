import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import type { DbAdapter } from '../api/db.ts';
import { handleRequest, requestHandlerFor } from '../api/api.ts';
import {
    mailCounterOf,
    mailOf,
    MAIL_SENDER_THREW,
    NO_MAIL,
    SIGN_UP_MAIL_LIMIT,
    SIGN_UP_TOTAL_MAIL_LIMIT,
    type Mail,
    type MailMessage,
    type MailOutcome,
    type MailSender,
} from '../api/mail.ts';
import { alwaysSent, MemoryMailSender } from '../api/mail-memory.ts';
import {
    accountExistsMessage,
    forgotLinkOf,
    signInLinkOf,
    signUpLinkOf,
    signUpMessage,
} from '../api/mail-messages.ts';
import { PII_DOCUMENT_NAME, runStateWrite } from
    '../api/message-pair.ts';
import { identityPrefixFor } from '../api/derive-identity-spine.ts';
import {
    SIGN_UP_STAMP_UNREADABLE,
    verifySignUpToken,
} from '../api/sign-up-links.ts';
import { receiveSignUpRequest } from '../api/sign-up-request.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { decodeSignUpClaims } from '../shared/sign-up-token-decode.ts';
import {
    MS_PER_DAY,
    MS_PER_SECOND,
    SYSTEM_MEMBER_ID,
    type Id,
} from '../shared/types.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { MAIL_TEST_ORIGIN } from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { TEST_COMMIT } from './fixtures/running-commit.ts';
import {
    wholeAnswerOf,
    type WholeAnswer,
} from './fixtures/whole-answer.ts';
import { apiRequest } from './http-fixtures.ts';
import {
    seedIdentityCredential,
    seedIdentityPii,
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import {
    landMemberPii,
    seedUnwrittenInvitee,
} from './membership-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { organizationToken } from './token-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';

// Sign-up: anyone asks for a link for an address. The
// answer is formed before any read and is the same whatever
// the address is; the work after it mails a sign-up link to
// an address no account holds, and a notice to one that
// has an account. Nothing is stored, and no log line holds
// the address or the link.

const PATH = '/authentication/sign-ups/';
const FORGOT = '/authentication/password-tickets/';
const LINK_START = MAIL_TEST_ORIGIN
    + '/auth/set-password.html#sign-up=';
// The longest address the door takes (RFC 5321 §4.5.3.1.3).
const LONGEST_ADDRESS = 254;
const DOMAIN = '@example.com';
// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';
const INVITED_AT = '2026-02-01T00:00:00.000000Z';
const INVITATION_EXPIRES_AT = '2099-12-31T00:00:00.000000Z';
const SIGN_UP_REQUEST_LOGGED = 'sign-up request';
const SIGN_UP_CAP_LOGGED = 'sign-up mail cap reached';
const SIGN_UP_UNAVAILABLE = 'sign-up is unavailable, try again later';
const TOO_MANY_REQUESTS = 'too many requests';
// The caps' clock, which no test reads from the wall: a
// day's window counts an ask while it is at most a day old.
const DAY_START = 0;
const STILL = () => DAY_START;

// Ann has a password; Bea is an invitee whose identity PII
// was never written; Cid's PII was removed while his seat's
// member PII still holds his address; Dee holds an accepted
// seat and no password; Fay holds a nameless identity PII and
// neither a password nor a seat; a service holds an address
// in a PII slot of its own; and nobody holds the last.
const ANN = 'ann@example.com';
const BEA = 'bea@example.com';
const CID = 'cid@example.com';
const DEE = 'dee@example.com';
const FAY = 'fay@example.com';
const SERVICE = 'service@example.com';
const NOBODY = 'nobody@example.com';
const ADMIN_ADDRESS = 'admin@example.com';
const INVITEE = 'invitee@example.com';

// What each address is to sign-up, and so which mail it gets.
const FREE = [CID, NOBODY];
const UNCLAIMED = [BEA];
const ACCOUNT = [ANN, DEE, FAY, SERVICE];
const EVERY_KIND = [...FREE, ...UNCLAIMED, ...ACCOUNT];

// The 202 every well-formed ask gets, as the listener sends it.
const ACCEPTED: WholeAnswer = {
    status: 202,
    headers: [
        ['cache-control', 'no-store'],
        ['content-type', 'application/json'],
        ['request-id', '<request-id>'],
    ],
    body: '{}',
};

const NOTHING_NAMED: ReadonlyMap<string, string> = new Map();

type Pii = {
    name: string; email: string; phone: string; bio: string;
};

function piiOf(name: string, email: string): Pii {
    return { name, email, phone: '555-0100', bio: '' };
}

async function freshDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    return db;
}

async function withPassword(
    db: MemoryDbAdapter,
    identityId: Id,
): Promise<void> {
    await seedIdentityCredential(
        db, identityId, generateIdentifier(), {
            identity_id: identityId,
            kind: 'password',
            status: 'set',
            at: '2026-06-03T00:00:00.000000Z',
        },
        await testHashPassword('an old password'),
    );
}

// The PII slot's DELETE, as a removal lands it.
async function removedPii(
    db: MemoryDbAdapter,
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
            requestAt: SEATED_AT,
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

// The organization the organization admin seats Dee in.
type People = { readonly organization: Id };

async function people(db: MemoryDbAdapter): Promise<People> {
    const organization = generateIdentifier();
    const ann = generateIdentifier();
    const cid = generateIdentifier();
    const dee = generateIdentifier();
    const fay = generateIdentifier();
    const service = generateIdentifier();
    await seedPersonIdentity(db, ADMIN, piiOf('Admin', ADMIN_ADDRESS));
    await seedSeat(db, organization, ADMIN, 'admin', SEATED_AT);
    await seedPersonIdentity(db, ann, piiOf('Ann', ANN));
    await withPassword(db, ann);
    await seedUnwrittenInvitee(db, organization, BEA, SEATED_AT);
    await seedPersonIdentity(db, cid, piiOf('Cid', CID));
    await withPassword(db, cid);
    await seedSeat(db, organization, cid, 'member', SEATED_AT);
    await landMemberPii(db, organization, cid, piiOf('Cid', CID));
    await removedPii(db, cid);
    await seedPersonIdentity(db, dee, piiOf('Dee', DEE));
    await seedSeat(db, organization, dee, 'member', SEATED_AT);
    await seedPersonIdentity(db, fay, piiOf('', FAY));
    await seedServiceIdentity(db, service);
    await seedIdentityPii(db, service, piiOf('Bot', SERVICE));
    return { organization };
}

// The API over `sender`, its caps on `now` but sign-up's
// total, which keeps its own clock, so a day may pass for the
// total alone.
function handlerOver(
    sender: MailSender,
    now: () => number,
    totalNow: () => number,
): { readonly handle: ReturnType<typeof requestHandlerFor>;
     readonly mail: Mail } {
    const made = mailOf(sender, MAIL_TEST_ORIGIN, now);
    const mail: Mail = {
        ...made,
        caps: {
            ...made.caps,
            signUpTotal: mailCounterOf(
                SIGN_UP_TOTAL_MAIL_LIMIT, MS_PER_DAY, totalNow,
            ),
        },
    };
    return { handle: requestHandlerFor(TEST_COMMIT, mail), mail };
}

function stillHandler(answer: (message: MailMessage) => MailOutcome): {
    readonly handle: ReturnType<typeof requestHandlerFor>;
    readonly mail: Mail;
    readonly sender: MemoryMailSender;
} {
    const sender = new MemoryMailSender(answer);
    return { ...handlerOver(sender, STILL, STILL), sender };
}

function signUpRequest(body: unknown): Request {
    return apiRequest({ method: 'POST', path: PATH, body });
}

function requestIdOf(response: Response): string {
    const requestId = response.headers.get('request-id');
    if (requestId === null) throw new Error('no request id');
    return requestId;
}

function wholeOf(response: Response): Promise<WholeAnswer> {
    return wholeAnswerOf(response, NOTHING_NAMED);
}

// The i-th of many addresses nobody holds.
function askerOf(index: number): string {
    return 'asker-' + String(index) + DOMAIN;
}

// Asks for `count` addresses nobody holds, from `first` on,
// each answered 202.
async function askedForMany(
    handle: ReturnType<typeof requestHandlerFor>,
    db: DbAdapter,
    first: number,
    count: number,
): Promise<void> {
    for (let index = first; index < first + count; index += 1) {
        const answer = await handle(
            db, signUpRequest({ email: askerOf(index) }),
        );
        assertStrictEquals(answer.status, 202, askerOf(index));
        await answer.body?.cancel();
    }
}

function linkOf(message: MailMessage): string {
    const start = message.text.indexOf(LINK_START);
    assert(start >= 0, 'the message holds a sign-up link');
    return message.text.slice(start).split(/\s/)[0]!;
}

function tokenOf(message: MailMessage): string {
    return linkOf(message).slice(LINK_START.length);
}

// A second before the token's expiry, read from the token
// itself, so the check reads no clock.
function liveStampOf(token: string): string {
    const claims = decodeSignUpClaims(token);
    if (claims === null) throw new Error('the token states no claims');
    return new Date((claims.exp - 1) * MS_PER_SECOND).toISOString();
}

// Every argument of every captured line, as one text each.
function textsOf(calls: readonly unknown[][]): string[] {
    return calls.flat().map((argument) => Deno.inspect(argument, {
        depth: Infinity,
        iterableLimit: Infinity,
        strAbbreviateSize: Infinity,
    }));
}

// Log lines in an order of their own: each request's work
// runs on its own after its answer, so its line may come in
// any order.
function inAnyOrder(lines: readonly unknown[][]): unknown[][] {
    return [...lines].sort((a, b) => {
        const [left, right] = [JSON.stringify(a), JSON.stringify(b)];
        return left < right ? -1 : left > right ? 1 : 0;
    });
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

function assertHoldsNone(
    lines: readonly unknown[][],
    secrets: readonly string[],
    what: string,
): void {
    const texts = textsOf(lines);
    for (const secret of secrets) {
        assert(
            !texts.some((text) => text.includes(secret)),
            what + ': a log line holds the address or the link',
        );
    }
}

function byRecipient(a: MailMessage, b: MailMessage): number {
    return a.to < b.to ? -1 : a.to > b.to ? 1 : 0;
}

Deno.test('the answer is the same whatever the address', async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail } = stillHandler(alwaysSent);
    const before = (await ownerPairsOf(db)).length;
    // Each kind, and a case and space variant of an unclaimed
    // one.
    const asked = [...EVERY_KIND, '  Bea@Example.COM '];
    const answers: Response[] = [];
    for (const email of asked) {
        answers.push(await handle(db, signUpRequest({ email })));
    }
    await mail.supervisor.settled();
    for (const answer of answers) {
        assertEquals(await wholeOf(answer), ACCEPTED);
    }
    // Not one row, for any of them: neither the request nor
    // anything its work read.
    assertStrictEquals((await ownerPairsOf(db)).length, before);
    // Forgot password's 202, byte for byte.
    const forgot = await handle(db, apiRequest({
        method: 'POST', path: FORGOT, body: { email: NOBODY },
    }));
    await mail.supervisor.settled();
    assertEquals(await wholeOf(forgot), ACCEPTED);
});

Deno.test('the answer is formed before any read', async () => {
    const db = await freshDb();
    await people(db);
    const sender = new MemoryMailSender(alwaysSent);
    const mail = mailOf(sender, MAIL_TEST_ORIGIN, STILL);
    // Every property this adapter is asked for is counted, so a
    // read the door only begins counts as surely as one it
    // awaits. Methods run on the adapter itself.
    let reads = 0;
    const counted = new Proxy(db, {
        get(target, key) {
            reads += 1;
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    }) as DbAdapter;
    // No await between the asks, so no work runs before the
    // last answer is counted.
    const answers = EVERY_KIND.map((email) => {
        const answer = receiveSignUpRequest(
            counted, mail, { email },
            { requestAt: SEATED_AT, requestId: generateIdentifier() },
        );
        assertStrictEquals(reads, 0, email);
        return answer;
    });
    for (const answer of answers) {
        assertStrictEquals(answer.status, 202);
        assertStrictEquals(await answer.text(), '{}');
    }
    await mail.supervisor.settled();
    // The work, after the answers, read through it.
    assert(reads > 0);
    assertStrictEquals(sender.messages.length, EVERY_KIND.length);
});

Deno.test('a read that fails changes no answer, and logs no'
    + ' address', async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = stillHandler(alwaysSent);
    class ReadRefused extends Error {
        override name = 'ReadRefused';
    }
    // Every touch of this adapter throws, naming the address,
    // so a log that kept the error's words would hold it.
    const untouchable = new Proxy(db, {
        get() {
            throw new ReadRefused('read for ' + ANN);
        },
    }) as DbAdapter;
    const { result: answer, lines } = await logged(async () => {
        const answered = await handle(
            untouchable, signUpRequest({ email: ANN }),
        );
        await mail.supervisor.settled();
        return answered;
    });
    const requestId = requestIdOf(answer);
    assertEquals(await wholeOf(answer), ACCEPTED);
    assertEquals(sender.messages, []);
    assertEquals(lines, [[
        'supervised work failed',
        { label: SIGN_UP_REQUEST_LOGGED, requestId, error: 'ReadRefused' },
    ]]);
});

Deno.test('the answer does not wait for the mail', async () => {
    const db = await freshDb();
    await people(db);
    const { promise: released, resolve: release } =
        Promise.withResolvers<void>();
    const { promise: reached, resolve: reach } =
        Promise.withResolvers<void>();
    const sender: MailSender = {
        async postMailMessage() {
            reach();
            await released;
            return { kind: 'sent' };
        },
    };
    const { handle, mail } = handlerOver(sender, STILL, STILL);
    let settled = false;
    const answer = await handle(db, signUpRequest({ email: NOBODY }));
    assertEquals(await wholeOf(answer), ACCEPTED);
    await reached;
    const settling = mail.supervisor.settled().then(() => {
        settled = true;
    });
    // The answer is whole while its mail is still being sent.
    assertStrictEquals(settled, false);
    release();
    await settling;
    assertStrictEquals(settled, true);
});

Deno.test('each address gets exactly one mail of its kind',
async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = stillHandler(alwaysSent);
    const { result: answers, lines } = await logged(async () => {
        const asked: Response[] = [];
        for (const email of EVERY_KIND) {
            asked.push(await handle(db, signUpRequest({ email })));
        }
        await mail.supervisor.settled();
        return asked;
    });
    const messages = [...sender.messages].sort(byRecipient);
    assertEquals(
        messages.map((message) => message.to),
        [...EVERY_KIND].sort(),
    );
    for (const message of messages) {
        if (ACCOUNT.includes(message.to)) {
            // The notice: where to sign in and where to set a
            // new password, and no token at all. Its subject
            // first, so a link mailed in its place prints no
            // token.
            const notice = accountExistsMessage(
                message.to,
                signInLinkOf(MAIL_TEST_ORIGIN),
                forgotLinkOf(MAIL_TEST_ORIGIN),
            );
            assertStrictEquals(message.subject, notice.subject);
            assertEquals(message, notice);
            assert(!message.text.includes('#'), message.to);
            continue;
        }
        const token = tokenOf(message);
        assertEquals(message, signUpMessage(
            message.to, signUpLinkOf(MAIL_TEST_ORIGIN, token),
        ));
        const verified = await verifySignUpToken(
            token, liveStampOf(token),
        );
        assertEquals(
            verified.kind === 'live' ? verified.email : verified,
            message.to,
        );
    }
    // One line a request, naming which mail went and how the
    // sender took it.
    const mailedOf = (email: string) =>
        ACCOUNT.includes(email) ? 'notice' : 'link';
    assertEquals(
        inAnyOrder(lines),
        inAnyOrder(answers.map((answer, index) => [
            SIGN_UP_REQUEST_LOGGED,
            {
                requestId: requestIdOf(answer),
                mailed: mailedOf(EVERY_KIND[index]!),
                outcome: 'sent',
            },
        ])),
    );
});

Deno.test('a case and space variant is mailed at the normalized'
    + ' address', async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = stillHandler(alwaysSent);
    const answer = await handle(
        db, signUpRequest({ email: '  NoBody@Example.COM ' }),
    );
    await answer.body?.cancel();
    await mail.supervisor.settled();
    assertEquals(
        sender.messages.map((message) => message.to), [NOBODY],
    );
    const token = tokenOf(sender.messages[0]!);
    const verified = await verifySignUpToken(token, liveStampOf(token));
    assertEquals(
        verified.kind === 'live' ? verified.email : verified, NOBODY,
    );
});

Deno.test('the fourth ask in a day is refused, account or not',
async () => {
    const db = await freshDb();
    await people(db);
    let now = DAY_START;
    const sender = new MemoryMailSender(alwaysSent);
    const { handle, mail } = handlerOver(sender, () => now, STILL);
    const refusals: WholeAnswer[] = [];
    for (const email of [NOBODY, BEA, ANN]) {
        // A case and space variant counts as the address.
        for (let ask = 0; ask < SIGN_UP_MAIL_LIMIT; ask += 1) {
            const answer = await handle(db, signUpRequest({
                email: ask === 0 ? ' ' + email.toUpperCase() : email,
            }));
            assertEquals(await wholeOf(answer), ACCEPTED, email);
        }
        refusals.push(await wholeOf(
            await handle(db, signUpRequest({ email })),
        ));
    }
    await mail.supervisor.settled();
    for (const refusal of refusals) {
        assertEquals(refusal, refusals[0]);
    }
    assertStrictEquals(refusals[0]!.status, 429);
    assertEquals(
        JSON.parse(String(refusals[0]!.body)),
        { error: TOO_MANY_REQUESTS },
    );
    assertEquals(
        sender.messages.map((message) => message.to).sort(),
        [NOBODY, BEA, ANN].flatMap(
            (email) => Array<string>(SIGN_UP_MAIL_LIMIT).fill(email),
        ).sort(),
    );
    // A day: still refused at its last instant, and asked
    // again after it.
    now = DAY_START + MS_PER_DAY;
    const last = await handle(db, signUpRequest({ email: ANN }));
    assertStrictEquals(last.status, 429);
    await last.body?.cancel();
    now = DAY_START + MS_PER_DAY + 1;
    const next = await handle(db, signUpRequest({ email: ANN }));
    assertEquals(await wholeOf(next), ACCEPTED);
    await mail.supervisor.settled();
});

Deno.test('past the total every address is 503, and nothing else'
    + ' is', async () => {
    const db = await freshDb();
    const { organization } = await people(db);
    const { handle, mail, sender } = stillHandler(alwaysSent);
    await askedForMany(handle, db, 0, SIGN_UP_TOTAL_MAIL_LIMIT);
    await mail.supervisor.settled();
    const mailedBefore = sender.messages.length;
    assertStrictEquals(mailedBefore, SIGN_UP_TOTAL_MAIL_LIMIT);
    const before = (await ownerPairsOf(db)).length;
    const { result: refusals, lines } = await logged(async () => {
        const refused: Response[] = [];
        for (const email of [NOBODY, BEA, ANN]) {
            refused.push(await handle(db, signUpRequest({ email })));
        }
        await mail.supervisor.settled();
        return refused;
    });
    const wholes = await Promise.all(refusals.map(wholeOf));
    for (const whole of wholes) assertEquals(whole, wholes[0]);
    assertStrictEquals(wholes[0]!.status, 503);
    assertEquals(
        JSON.parse(String(wholes[0]!.body)),
        { error: SIGN_UP_UNAVAILABLE },
    );
    // One warning a refusal, with the request id alone.
    assertEquals(lines, refusals.map((refusal) => [
        SIGN_UP_CAP_LOGGED, { requestId: requestIdOf(refusal) },
    ]));
    assertHoldsNone(lines, [NOBODY, BEA, ANN], 'the cap');
    assertStrictEquals(sender.messages.length, mailedBefore);
    assertStrictEquals((await ownerPairsOf(db)).length, before);
    // An invitation and a forgotten password still mail.
    const invited = await handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + organization + '/invitations/',
        token: await organizationToken(ADMIN, organization),
        body: {
            email: INVITEE,
            at: INVITED_AT,
            expiresAt: INVITATION_EXPIRES_AT,
        },
    }));
    assertStrictEquals(invited.status, 201);
    await invited.body?.cancel();
    const forgot = await handle(db, apiRequest({
        method: 'POST', path: FORGOT, body: { email: ANN },
    }));
    assertStrictEquals(forgot.status, 202);
    await forgot.body?.cancel();
    await mail.supervisor.settled();
    assertEquals(
        sender.messages.slice(mailedBefore).map((message) => [
            message.to, message.purpose,
        ]).sort(),
        [[ANN, 'password-reset'], [INVITEE, 'invitation']],
    );
});

Deno.test('a 503 spends none of an address\'s three', async () => {
    const db = await freshDb();
    await people(db);
    let totalNow = DAY_START;
    const sender = new MemoryMailSender(alwaysSent);
    const { handle, mail } = handlerOver(
        sender, STILL, () => totalNow,
    );
    await askedForMany(handle, db, 0, SIGN_UP_TOTAL_MAIL_LIMIT);
    for (let ask = 0; ask < SIGN_UP_MAIL_LIMIT; ask += 1) {
        const { result: refused } = await logged(
            () => handle(db, signUpRequest({ email: NOBODY })),
        );
        assertStrictEquals(refused.status, 503);
        await refused.body?.cancel();
    }
    // A day passes for the total, and for nothing else.
    totalNow = DAY_START + MS_PER_DAY + 1;
    for (let ask = 0; ask < SIGN_UP_MAIL_LIMIT; ask += 1) {
        const answer = await handle(
            db, signUpRequest({ email: NOBODY }),
        );
        assertEquals(await wholeOf(answer), ACCEPTED);
    }
    const fourth = await handle(db, signUpRequest({ email: NOBODY }));
    assertStrictEquals(fourth.status, 429);
    await fourth.body?.cancel();
    await mail.supervisor.settled();
    assertStrictEquals(
        sender.messages.filter((message) => message.to === NOBODY)
            .length,
        SIGN_UP_MAIL_LIMIT,
    );
});

Deno.test('asking again for one address does not spend the total',
async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail } = stillHandler(alwaysSent);
    const asked = 10;
    const statuses: number[] = [];
    for (let ask = 0; ask < asked; ask += 1) {
        const answer = await handle(db, signUpRequest({ email: ANN }));
        statuses.push(answer.status);
        await answer.body?.cancel();
    }
    assertEquals(statuses, [
        ...Array<number>(SIGN_UP_MAIL_LIMIT).fill(202),
        ...Array<number>(asked - SIGN_UP_MAIL_LIMIT).fill(429),
    ]);
    // The total is down by three: every other mail it holds
    // still goes, and the next is refused.
    await askedForMany(
        handle, db, 0, SIGN_UP_TOTAL_MAIL_LIMIT - SIGN_UP_MAIL_LIMIT,
    );
    const { result: past } = await logged(() => handle(
        db, signUpRequest({ email: NOBODY }),
    ));
    assertStrictEquals(past.status, 503);
    await past.body?.cancel();
    await mail.supervisor.settled();
});

Deno.test('a malformed body is 400 in forgot password\'s words,'
    + ' and nothing is counted', async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = stillHandler(alwaysSent);
    const local = 'a'.repeat(LONGEST_ADDRESS - DOMAIN.length);
    const longest = local + DOMAIN;
    // A mailbox as sent, and one unit too long once
    // lowercased: İ (U+0130) lowercases to two units.
    const lengthened = 'İ'
        + 'a'.repeat(LONGEST_ADDRESS - 1 - DOMAIN.length) + DOMAIN;
    assertStrictEquals(lengthened.length, LONGEST_ADDRESS);
    assertStrictEquals(
        lengthened.toLowerCase().length, LONGEST_ADDRESS + 1,
    );
    const refusedBodies = [
        {},
        { email: 42 },
        { email: ANN, name: 'Ann' },
        { email: 'a' + longest },
        { email: '' },
        { email: '   ' },
        { email: 'ann' },
        { email: 'ann@example.com, bea@example.com' },
        { email: lengthened },
    ];
    const before = (await ownerPairsOf(db)).length;
    const { result: refusals, lines } = await logged(async () => {
        const refused: WholeAnswer[] = [];
        for (const body of refusedBodies) {
            refused.push(await wholeOf(
                await handle(db, signUpRequest(body)),
            ));
        }
        await mail.supervisor.settled();
        return refused;
    });
    // Forgot password's refusal of the same body, byte for
    // byte.
    const forgot = await wholeOf(await handle(db, apiRequest({
        method: 'POST', path: FORGOT, body: { email: lengthened },
    })));
    for (const refusal of refusals) assertEquals(refusal, forgot);
    assertStrictEquals(forgot.status, 400);
    assertEquals(lines, []);
    assertEquals(sender.messages, []);
    // Nothing was counted: Ann still has her three.
    for (let ask = 0; ask < SIGN_UP_MAIL_LIMIT; ask += 1) {
        const answer = await handle(db, signUpRequest({ email: ANN }));
        assertStrictEquals(answer.status, 202);
        await answer.body?.cancel();
    }
    const fourth = await handle(db, signUpRequest({ email: ANN }));
    assertStrictEquals(fourth.status, 429);
    await fourth.body?.cancel();
    const admitted = await handle(
        db, signUpRequest({ email: longest }),
    );
    assertStrictEquals(admitted.status, 202);
    await admitted.body?.cancel();
    await mail.supervisor.settled();
    assertEquals(
        sender.messages.map((message) => message.to).sort(),
        [...Array<string>(SIGN_UP_MAIL_LIMIT).fill(ANN), longest]
            .sort(),
    );
    assertStrictEquals((await ownerPairsOf(db)).length, before);
});

Deno.test('no log line holds the address or the link', async () => {
    const outcomes: readonly [string, MailOutcome][] = [
        ['sent', { kind: 'sent' }],
        ['refused', { kind: 'refused', reason: 'over quota' }],
        ['unreachable', { kind: 'unreachable', reason: 'timeout' }],
    ];
    for (const [kind, outcome] of outcomes) {
        const db = await freshDb();
        await people(db);
        const { handle, mail, sender } = stillHandler(() => outcome);
        const asked = [NOBODY, BEA, ANN];
        const { result: answers, lines } = await logged(async () => {
            const answered: Response[] = [];
            for (const email of asked) {
                answered.push(
                    await handle(db, signUpRequest({ email })),
                );
            }
            await mail.supervisor.settled();
            return answered;
        });
        for (const answer of answers) {
            assertEquals(await wholeOf(answer), ACCEPTED, kind);
        }
        assertEquals(
            inAnyOrder(lines),
            inAnyOrder(answers.map((answer, index) => [
                SIGN_UP_REQUEST_LOGGED,
                {
                    requestId: requestIdOf(answer),
                    mailed: asked[index] === ANN ? 'notice' : 'link',
                    outcome: kind,
                },
            ])),
        );
        const links = sender.messages
            .filter((message) => !ACCOUNT.includes(message.to))
            .flatMap((message) => [linkOf(message), tokenOf(message)]);
        assertStrictEquals(links.length, 4);
        assertHoldsNone(lines, [...asked, ...links], kind);
    }
});

Deno.test('a sender that throws changes no answer, and its words'
    + ' reach no log', async () => {
    class LeakyFailure extends Error {
        override name = 'LeakyFailure';
    }
    const db = await freshDb();
    await people(db);
    const thrown: string[] = [];
    const { handle, mail } = stillHandler((message) => {
        thrown.push(message.to, message.text);
        throw new LeakyFailure(message.to + ' ' + message.text);
    });
    const { result: answers, lines } = await logged(async () => {
        const answered: Response[] = [];
        for (const email of [NOBODY, ANN]) {
            answered.push(await handle(db, signUpRequest({ email })));
        }
        await mail.supervisor.settled();
        return answered;
    });
    for (const answer of answers) {
        assertEquals(await wholeOf(answer), ACCEPTED);
    }
    assertEquals(
        inAnyOrder(lines),
        inAnyOrder(answers.map((answer) => [
            'supervised work failed',
            {
                label: SIGN_UP_REQUEST_LOGGED,
                requestId: requestIdOf(answer),
                error: 'LeakyFailure',
            },
        ])),
    );
    assertStrictEquals(thrown.length, 4);
    assertHoldsNone(
        lines, [NOBODY, ANN, ...thrown, MAIL_SENDER_THREW], 'thrown',
    );
    // The door still answers, and still mails.
    const after = await handle(db, signUpRequest({ email: BEA }));
    assertEquals(await wholeOf(after), ACCEPTED);
    await logged(() => mail.supervisor.settled());
    assertStrictEquals(thrown.length, 6);
});

Deno.test('a mint that throws changes no answer, and logs no'
    + ' address', async () => {
    const db = await freshDb();
    await people(db);
    const sender = new MemoryMailSender(alwaysSent);
    const mail = mailOf(sender, MAIL_TEST_ORIGIN, STILL);
    // A stamp mint cannot read, which no request carries: the
    // gate stamps each itself.
    const unreadable = { requestAt: 'not a stamp' };
    const asked = [NOBODY, ANN].map((email) => ({
        email, requestId: generateIdentifier(),
    }));
    const { result: answers, lines } = await logged(async () => {
        const answered = asked.map(({ email, requestId }) =>
            receiveSignUpRequest(
                db, mail, { email }, { ...unreadable, requestId },
            ));
        await mail.supervisor.settled();
        return answered;
    });
    for (const answer of answers) {
        assertStrictEquals(answer.status, 202);
        assertStrictEquals(await answer.text(), '{}');
    }
    // The free address's mint threw, and its error's name
    // alone was logged; the notice needs no mint, and went.
    assertEquals(inAnyOrder(lines), inAnyOrder([
        [
            'supervised work failed',
            {
                label: SIGN_UP_REQUEST_LOGGED,
                requestId: asked[0]!.requestId,
                error: 'Error',
            },
        ],
        [
            SIGN_UP_REQUEST_LOGGED,
            {
                requestId: asked[1]!.requestId,
                mailed: 'notice',
                outcome: 'sent',
            },
        ],
    ]));
    assertHoldsNone(
        lines, [NOBODY, ANN, SIGN_UP_STAMP_UNREADABLE], 'mint',
    );
    assertEquals(
        sender.messages.map((message) => message.to), [ANN],
    );
});

Deno.test('any other verb is 405 with Allow: POST', async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = stillHandler(alwaysSent);
    for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
        const answer = await handle(db, apiRequest({
            method,
            path: PATH,
            ...(method === 'GET' || method === 'DELETE'
                ? {}
                : { body: { email: ANN } }),
        }));
        assertStrictEquals(answer.status, 405, method);
        assertStrictEquals(answer.headers.get('allow'), 'POST');
        assertEquals(await answer.json(), {
            error: 'Method ' + method + ' not allowed on ' + PATH,
        });
    }
    await mail.supervisor.settled();
    assertEquals(sender.messages, []);
});

Deno.test('through handleRequest the door answers 500',
async () => {
    const db = await freshDb();
    await people(db);
    const { calls } = await captureConsole('error', async () => {
        const answer = await handleRequest(
            db, signUpRequest({ email: ANN }),
        );
        assertStrictEquals(answer.status, 500);
        await answer.body?.cancel();
    });
    const texts = textsOf(calls);
    assertStrictEquals(calls.length, 1);
    assertStrictEquals(calls[0]![0], 'request failed');
    assert(texts.some((text) => text.includes(NO_MAIL)));
    assert(!texts.some((text) => text.includes(ANN)));
});
