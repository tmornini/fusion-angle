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
import type { DbAdapter } from '../api/db.ts';
import { handleRequest } from '../api/api.ts';
import { basicAuthorization } from '../api/authentication.ts';
import {
    FORGOT_MAIL_LIMIT,
    MAIL_SENDER_THREW,
    NO_MAIL,
    YOUNG_ORGANIZATION_MAIL_LIMIT,
    type MailMessage,
    type MailOutcome,
    type MailPurpose,
} from '../api/mail.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { PII_DOCUMENT_NAME, runStateWrite } from
    '../api/message-pair.ts';
import { identityPrefixFor } from '../api/derive-identity-spine.ts';
import { bodyOf } from '../api/derive-documents.ts';
import {
    judgePasswordTicket,
    PASSWORD_TICKETS_PATH,
    passwordTicketNameOf,
} from '../api/password-tickets.ts';
import { ADDRESS_FROZEN } from '../api/routes.ts';
import { withApiResponseDefaults } from '../server/http-server.ts';
import { decodeAccessToken } from
    '../shared/access-token-decode.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import {
    nowUtc,
    SECONDS_PER_DAY,
    SYSTEM_MEMBER_ID,
    type Id,
    type MembershipEntity,
} from '../shared/types.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    MAIL_TEST_ORIGIN,
    mailHandler,
} from './fixtures/mail-handler.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { apiRequest, invitationLatched } from './http-fixtures.ts';
import {
    seedIdentityCredential,
    seedIdentityPii,
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { seedOrganizationDocument } from './test-fixtures.ts';
import { organizationToken } from './token-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';

// Forgot password: anyone asks for a link for an address.
// The answer is formed before any read, so nothing in it can
// depend on whether the address names anyone; the work runs
// after it, mails a person with an account at the live
// address they hold, and logs its outcome by kind and never
// the address or the link.

const PATH = '/authentication/password-tickets/';
const LINK_START = MAIL_TEST_ORIGIN
    + '/auth/set-password.html#token=';
// A link's token: 32 random bytes in unpadded base64url.
const LINK_TOKEN = /#token=([A-Za-z0-9_-]{43})(&name)?$/;
// The longest address the door takes (RFC 5321 §4.5.3.1.3).
const LONGEST_ADDRESS = 254;
// How long a forgot ticket lives.
const TICKET_LIFETIME_SECONDS = 60 * 60;
// What each answer may carry that no two answers share: the
// id the server mints for each request, and the listener's
// clock. Each is normalized to its name, never dropped.
const VARYING: ReadonlySet<string> = new Set(['request-id', 'date']);
const IDENTIFIER = /^[A-Za-z0-9_-]{22}$/;
// fixtureRoles makes this id the organization admin.
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const SEATED_AT = '2026-01-01T00:00:00.000000Z';

const ANN = 'ann@example.com';
const BEA = 'bea@example.com';
const CID = 'cid@example.com';
const SERVICE = 'service@example.com';
const NOBODY = 'nobody@example.com';
const OFFERED = 'mallory@example.com';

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

type People = {
    readonly ann: Id;
    readonly bea: Id;
    readonly cid: Id;
    readonly dee: Id;
    readonly service: Id;
};

// Ann has a password; Bea, an invitee, has none; Cid's PII
// was removed; Dee's address is ''; and a service holds an
// address in a PII slot of its own.
async function people(db: MemoryDbAdapter): Promise<People> {
    const ann = generateIdentifier();
    const bea = generateIdentifier();
    const cid = generateIdentifier();
    const dee = generateIdentifier();
    const service = generateIdentifier();
    await seedPersonIdentity(db, ann, piiOf('Ann', ANN));
    await withPassword(db, ann);
    await seedPersonIdentity(db, bea, piiOf('Bea', BEA));
    await seedPersonIdentity(db, cid, piiOf('Cid', CID));
    await withPassword(db, cid);
    await removedPii(db, cid);
    await seedPersonIdentity(db, dee, piiOf('Dee', ''));
    await seedServiceIdentity(db, service);
    await seedIdentityPii(db, service, piiOf('Bot', SERVICE));
    return { ann, bea, cid, dee, service };
}

function forgotRequest(body: unknown): Request {
    return apiRequest({ method: 'POST', path: PATH, body });
}

type WholeAnswer = {
    readonly status: number;
    readonly headers: readonly (readonly [string, string])[];
    readonly body: string;
};

// The whole answer a caller sees, as the listener sends it,
// with each varying header's value replaced by its name.
async function wholeAnswerOf(response: Response): Promise<WholeAnswer> {
    const sent = withApiResponseDefaults(response);
    const requestId = sent.headers.get('request-id');
    assert(requestId !== null && IDENTIFIER.test(requestId));
    return {
        status: sent.status,
        headers: [...sent.headers].map(
            ([name, value]): readonly [string, string] => [
                name, VARYING.has(name) ? '<' + name + '>' : value,
            ],
        ).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
        body: await sent.text(),
    };
}

function requestIdOf(response: Response): string {
    const requestId = response.headers.get('request-id');
    if (requestId === null) throw new Error('no request id');
    return requestId;
}

// The ledger rows a request landed, by the id the server
// minted for it, which every row it forms carries.
async function rowsOf(
    db: MemoryDbAdapter,
    requestId: string,
): Promise<number> {
    return (await ownerPairsOf(db)).filter(
        (row) => row.response.includes(requestId),
    ).length;
}

function linkOf(message: MailMessage): string {
    const start = message.text.indexOf(LINK_START);
    assert(start >= 0, 'the message holds a link');
    return message.text.slice(start).split(/\s/)[0]!;
}

function tokenOf(message: MailMessage): string {
    const match = LINK_TOKEN.exec(linkOf(message));
    if (match === null || match[1] === undefined) {
        throw new Error('no token in the link');
    }
    return match[1];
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

// A mail's recipient, and what its ticket names.
type Mailed = readonly [recipient: string, verdict: string];

Deno.test('the answer is the same whether or not the address'
    + ' names anyone', async () => {
    const db = await freshDb();
    const who = await people(db);
    const { handle, mail, sender } = mailHandler(alwaysSent);
    // A password, none, a removed PII, a service's address,
    // no one, an address offered to no avail, and a case
    // and space variant of a held one. Dee's '' is refused
    // before any work (below).
    const asked = [
        ANN, BEA, CID, SERVICE, NOBODY, OFFERED,
        '  Bea@Example.COM ',
    ];
    const answers: Response[] = [];
    for (const email of asked) {
        answers.push(await handle(db, forgotRequest({ email })));
    }
    await mail.supervisor.settled();
    const wholes = await Promise.all(answers.map(wholeAnswerOf));
    for (const whole of wholes) {
        assertEquals(whole, wholes[0]);
    }
    assertEquals(wholes[0], {
        status: 202,
        headers: [
            ['cache-control', 'no-store'],
            ['content-type', 'application/json'],
            ['request-id', '<request-id>'],
        ],
        body: '{}',
    });
    // Ann alone: a person with an account is mailed at the
    // address she holds. Bea, an invitee who has never set a
    // password, is mailed nothing, however her address is
    // typed.
    assertEquals(
        sender.messages.map((message) => message.to), [ANN],
    );
    for (const message of sender.messages) {
        assert(linkOf(message).startsWith(LINK_START));
    }
    // The mailed request landed its received pair and its
    // ticket; every other landed nothing.
    const landed = await Promise.all(answers.map(
        (answer) => rowsOf(db, requestIdOf(answer)),
    ));
    assertEquals(landed, [2, 0, 0, 0, 0, 0, 0]);
    const named = await Promise.all(sender.messages.map(
        async (message): Promise<Mailed> => {
            const verdict = await judgePasswordTicket(
                db, await passwordTicketNameOf(tokenOf(message)),
                nowUtc(),
            );
            return [
                message.to,
                verdict.kind === 'live'
                    ? verdict.identityId
                    : verdict.reason,
            ];
        },
    ));
    assertEquals(named, [[ANN, who.ann]]);
});

Deno.test('the ticket lives an hour, is asked for by the system,'
    + ' and its token rests nowhere', async () => {
    const db = await freshDb();
    const who = await people(db);
    const { handle, mail, sender } = mailHandler(alwaysSent);
    const before = nowUtc();
    const answer = await handle(db, forgotRequest({ email: ANN }));
    const after = nowUtc();
    await mail.supervisor.settled();
    assertStrictEquals(answer.status, 202);
    const [message] = sender.messages;
    assert(message !== undefined);
    const token = tokenOf(message);
    const name = await passwordTicketNameOf(token);
    const ticket = await db.messagePairs.getHeadPair(
        PASSWORD_TICKETS_PATH, name,
    );
    assert(ticket !== null && ticket.method === 'PUT');
    const body = bodyOf(ticket.response);
    assertStrictEquals(body['identity_id'], who.ann);
    const expiresAt = String(body['expires_at']);
    assert(
        expiresAt >= addUtcSeconds(before, TICKET_LIFETIME_SECONDS)
            && expiresAt
                <= addUtcSeconds(after, TICKET_LIFETIME_SECONDS),
        'the ticket expires an hour after its request',
    );
    const rows = await ownerPairsOf(db);
    const requestId = requestIdOf(answer);
    const mine = rows.filter((row) =>
        row.response.includes(requestId));
    assertEquals(
        mine.map((row) => [
            row.method, row.path, row.name,
            row.requester_identity_id,
        ]).sort(),
        [
            ['POST', PASSWORD_TICKETS_PATH, '', SYSTEM_MEMBER_ID],
            ['PUT', PASSWORD_TICKETS_PATH, name, SYSTEM_MEMBER_ID],
        ],
    );
    const received = mine.find((row) => row.method === 'POST')!;
    assertMatch(received.response, /^HTTP\/1\.1 202 /);
    assert(received.response.endsWith('{}'));
    // The received POST never reads as a ticket.
    assertStrictEquals(
        await db.messagePairs.getHeadPair(PASSWORD_TICKETS_PATH, ''),
        null,
    );
    for (const row of rows) {
        assert(
            !JSON.stringify(row).includes(token),
            'a ledger row holds the token',
        );
    }
});

Deno.test('forgot password\'s link hints no name, whatever the'
    + ' person\'s name', async () => {
    const db = await freshDb();
    const { handle, mail, sender } = mailHandler(alwaysSent);
    for (const [name, email] of [['', ANN], ['Bea', BEA]] as const) {
        const person = generateIdentifier();
        await seedPersonIdentity(db, person, piiOf(name, email));
        await withPassword(db, person);
        const before = sender.messages.length;
        await handle(db, forgotRequest({ email }));
        await mail.supervisor.settled();
        const message = sender.messages[before];
        assert(message !== undefined, email);
        assert(!linkOf(message).endsWith('&name'), email);
    }
});

Deno.test('the link\'s origin is the configured one whatever'
    + ' Host the request carried', async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = mailHandler(alwaysSent);
    const body = JSON.stringify({ email: ANN });
    const answer = await handle(db, new Request(
        'http://evil.example' + PATH,
        {
            method: 'POST',
            headers: {
                'host': 'evil.example',
                'content-type': 'application/json',
                'content-length': String(body.length),
                'operation-id': generateIdentifier(),
            },
            body,
        },
    ));
    await mail.supervisor.settled();
    assertStrictEquals(answer.status, 202);
    const [message] = sender.messages;
    assert(message !== undefined);
    assert(linkOf(message).startsWith(LINK_START));
    assert(!message.text.includes('evil.example'));
});

Deno.test('the forgot counter refuses past its limit, for an'
    + ' address that names no one as for one that does',
async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = mailHandler(alwaysSent);
    const lasts: Response[] = [];
    for (const email of [ANN, NOBODY]) {
        // A case and space variant counts as the address.
        for (let sent = 0; sent < FORGOT_MAIL_LIMIT; sent += 1) {
            const answer = await handle(db, forgotRequest({
                email: sent === 0 ? ' ' + email.toUpperCase() : email,
            }));
            assertStrictEquals(answer.status, 202);
        }
        lasts.push(await handle(db, forgotRequest({ email })));
    }
    await mail.supervisor.settled();
    const [annLast, nobodyLast] = await Promise.all(
        lasts.map(wholeAnswerOf),
    );
    assertStrictEquals(annLast!.status, 429);
    assertEquals(annLast, nobodyLast);
    assertEquals(
        sender.messages.map((message) => message.to),
        Array(FORGOT_MAIL_LIMIT).fill(ANN),
    );
    for (const last of lasts) {
        assertStrictEquals(await rowsOf(db, requestIdOf(last)), 0);
    }
    // Another address is counted apart.
    const other = await handle(db, forgotRequest({ email: BEA }));
    assertStrictEquals(other.status, 202);
    await mail.supervisor.settled();
});

Deno.test('the answer is formed before any read', async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = mailHandler(alwaysSent);
    class ReadRefused extends Error {
        override name = 'ReadRefused';
    }
    // Every touch of this adapter throws, naming the address,
    // so a read before the answer would fail the request, and
    // a log that kept the error's words would hold it.
    const untouchable = new Proxy(db, {
        get() {
            throw new ReadRefused('read for ' + ANN);
        },
    }) as DbAdapter;
    const { result: answer, lines } = await logged(async () => {
        const answered = await handle(
            untouchable, forgotRequest({ email: ANN }),
        );
        await mail.supervisor.settled();
        return answered;
    });
    assertStrictEquals(answer.status, 202);
    assertStrictEquals(await answer.text(), '{}');
    assertEquals(sender.messages, []);
    assertEquals(lines, [[
        'supervised work failed',
        {
            label: 'password ticket',
            requestId: requestIdOf(answer),
            error: 'ReadRefused',
        },
    ]]);
});

Deno.test('each outcome is logged by kind with the request id,'
    + ' and no line holds the address or the link', async () => {
    const outcomes: readonly [string, MailOutcome][] = [
        ['sent', { kind: 'sent' }],
        ['refused', { kind: 'refused', reason: 'over quota' }],
        ['unreachable', { kind: 'unreachable', reason: 'timeout' }],
    ];
    for (const [kind, outcome] of outcomes) {
        const db = await freshDb();
        await people(db);
        const { handle, mail, sender } = mailHandler(() => outcome);
        const { result: answers, lines } = await logged(async () => {
            const asked = [
                await handle(db, forgotRequest({ email: ANN })),
                await handle(db, forgotRequest({ email: NOBODY })),
                await handle(db, forgotRequest({ email: SERVICE })),
                await handle(db, forgotRequest({ email: CID })),
            ];
            await mail.supervisor.settled();
            return asked;
        });
        // In the order each work ended, which is not the
        // order of the requests.
        const byRequestId = (line: unknown[]) =>
            JSON.stringify(line[1]);
        const sorted = (rows: unknown[][]) => [...rows].sort(
            (a, b) => byRequestId(a) < byRequestId(b) ? -1 : 1,
        );
        assertEquals(
            sorted(lines),
            sorted(answers.map((answer, index) => [
                'password ticket request',
                {
                    requestId: requestIdOf(answer),
                    outcome: index === 0 ? kind : 'no-match',
                },
            ])),
        );
        const [message] = sender.messages;
        assert(message !== undefined);
        const texts = textsOf(lines);
        for (const secret of [
            ANN, NOBODY, SERVICE, CID, tokenOf(message),
            linkOf(message),
        ]) {
            assert(
                !texts.some((text) => text.includes(secret)),
                kind + ': a log line holds the address or the link',
            );
        }
    }
});

Deno.test('a sender that throws changes no answer, and its'
    + ' words reach no log', async () => {
    const db = await freshDb();
    await people(db);
    class LeakyFailure extends Error {
        override name = 'LeakyFailure';
    }
    const thrown: string[] = [];
    const { handle, mail } = mailHandler((message) => {
        thrown.push(message.to, linkOf(message));
        throw new LeakyFailure(message.to + ' ' + message.text);
    });
    const { result: answer, lines } = await logged(async () => {
        const answered = await handle(
            db, forgotRequest({ email: ANN }),
        );
        await mail.supervisor.settled();
        return answered;
    });
    assertEquals(
        await wholeAnswerOf(answer),
        {
            status: 202,
            headers: [
                ['cache-control', 'no-store'],
                ['content-type', 'application/json'],
                ['request-id', '<request-id>'],
            ],
            body: '{}',
        },
    );
    assertEquals(lines, [[
        'supervised work failed',
        {
            label: 'password ticket',
            requestId: requestIdOf(answer),
            error: 'LeakyFailure',
        },
    ]]);
    assertEquals(thrown.length, 2);
    const texts = textsOf(lines);
    for (const secret of [...thrown, MAIL_SENDER_THREW]) {
        assert(
            !texts.some((text) => text.includes(secret)),
            'a log line holds what the sender threw',
        );
    }
});

Deno.test('a malformed body is 400', async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = mailHandler(alwaysSent);
    const local = 'a'.repeat(LONGEST_ADDRESS - '@example.com'.length);
    const longest = local + '@example.com';
    const refusedBodies = [
        {},
        { email: 42 },
        { email: ANN, name: 'Ann' },
        { email: 'a' + longest },
        { email: '' },
        { email: '   ' },
    ];
    const refusals: WholeAnswer[] = [];
    const before = (await ownerPairsOf(db)).length;
    for (const body of refusedBodies) {
        refusals.push(
            await wholeAnswerOf(await handle(db, forgotRequest(body))),
        );
    }
    for (const refusal of refusals) {
        assertStrictEquals(refusal.status, 400);
        assertEquals(refusal, refusals[0]);
    }
    const error: unknown = JSON.parse(refusals[0]!.body).error;
    assert(typeof error === 'string' && error !== '');
    // Not JSON at all: the gate's own 400.
    const unparsed = await handle(db, new Request(
        'http://localhost' + PATH,
        {
            method: 'POST',
            headers: {
                'content-length': '1',
                'operation-id': generateIdentifier(),
            },
            body: '{',
        },
    ));
    assertStrictEquals(unparsed.status, 400);
    await unparsed.body?.cancel();
    const admitted = await handle(
        db, forgotRequest({ email: longest }),
    );
    assertStrictEquals(admitted.status, 202);
    await mail.supervisor.settled();
    assertEquals(sender.messages, []);
    assertStrictEquals(
        (await ownerPairsOf(db)).length, before,
    );
});

Deno.test('an address empty after normalization is 400 and'
    + ' starts no work', async () => {
    const db = await freshDb();
    const who = await people(db);
    const { handle, mail, sender } = mailHandler(alwaysSent);
    const before = (await ownerPairsOf(db)).length;
    const { result: answers, lines } = await logged(async () => {
        const asked = [
            await handle(db, forgotRequest({ email: '' })),
            await handle(db, forgotRequest({ email: '   ' })),
        ];
        await mail.supervisor.settled();
        return asked;
    });
    for (const answer of answers) {
        assertStrictEquals(answer.status, 400);
        await answer.body?.cancel();
    }
    assertEquals(lines, []);
    assertEquals(sender.messages, []);
    const rows = await ownerPairsOf(db);
    assertStrictEquals(rows.length, before);
    assert(!rows.some((row) =>
        row.path === PASSWORD_TICKETS_PATH
        && row.response.includes(who.dee)));
});

Deno.test('any other verb is 405 with Allow: POST', async () => {
    const db = await freshDb();
    await people(db);
    const { handle, mail, sender } = mailHandler(alwaysSent);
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
        await answer.body?.cancel();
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
            db, forgotRequest({ email: ANN }),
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

Deno.test('the takeover: an offered address mails no one, the'
    + ' held one mails its holder', async () => {
    const db = await freshDb();
    const organization = generateIdentifier();
    const member = generateIdentifier();
    await seedOrganizationDocument(db, organization, 'Alpha');
    await seedPersonIdentity(db, ADMIN, piiOf('Admin', 'admin@x.test'));
    await seedPersonIdentity(db, member, piiOf('Ann', ANN));
    await withPassword(db, member);
    await seedSeat(db, organization, ADMIN, 'admin', SEATED_AT);
    await seedSeat(db, organization, member, 'member', SEATED_AT);
    const { handle, mail, sender } = mailHandler(alwaysSent);
    const changed = await handle(db, apiRequest({
        method: 'PUT',
        path: '/identities/' + member + '/pii',
        token: await organizationToken(ADMIN, organization),
        body: piiOf('Ann', OFFERED),
    }));
    assertStrictEquals(changed.status, 409);
    assertEquals(await changed.json(), { error: ADDRESS_FROZEN });
    const offered = await handle(
        db, forgotRequest({ email: OFFERED }),
    );
    assertStrictEquals(offered.status, 202);
    await mail.supervisor.settled();
    assertEquals(sender.messages, []);
    const tickets = (await ownerPairsOf(db)).filter((row) =>
        row.path === PASSWORD_TICKETS_PATH && row.method === 'PUT');
    assertEquals(tickets, []);
    const held = await handle(db, forgotRequest({ email: ANN }));
    assertStrictEquals(held.status, 202);
    await mail.supervisor.settled();
    assertEquals(
        sender.messages.map((message) => message.to), [ANN],
    );
    const verdict = await judgePasswordTicket(
        db,
        await passwordTicketNameOf(tokenOf(sender.messages[0]!)),
        nowUtc(),
    );
    assertStrictEquals(
        verdict.kind === 'live' ? verdict.identityId : verdict.kind,
        member,
    );
});

// ------------------------------------------------------------
// Who has an account. An invitation makes a person out of an
// address before anyone proves it; forgot password mails that
// person only once they have an account (api/sign-up-links.ts):
// a password of any status, or an accepted seat.
// ------------------------------------------------------------

const INVITEE = 'invitee@example.com';
const SEATED = 'seated@example.com';
const PASSWORD = 'a new passphrase';
const AUTHORIZE = '/authentication/authorize';
const TOKEN = '/authentication/token';
const SIGN_UPS = '/authentication/sign-ups/';
const CLIENT = 'web-app';
const VERIFIER = 'pkce-verifier-forgot-password';
const CHALLENGE = {
    code_challenge: bytesToBase64Url(await sha256Bytes(VERIFIER)),
    code_challenge_method: 'S256',
};
// A sign-up mail's link carries its token after #sign-up=.
const SIGN_UP_TOKEN = /#sign-up=([A-Za-z0-9_.-]+)/;
const INVITATION_LIFETIME_SECONDS = 7 * SECONDS_PER_DAY;

type Door = ReturnType<typeof mailHandler>;

// An organization, and its organization admin's token.
type Inviter = { readonly organization: Id; readonly token: string };

async function seededInviter(db: MemoryDbAdapter): Promise<Inviter> {
    const organization = generateIdentifier();
    await seedOrganizationDocument(db, organization, 'Alpha');
    await seedPersonIdentity(db, ADMIN, piiOf('Admin', 'admin@x.test'));
    await seedSeat(db, organization, ADMIN, 'admin', SEATED_AT);
    return {
        organization,
        token: await organizationToken(ADMIN, organization),
    };
}

// The inviter invites `email`: where no one holds it, that
// makes a nameless person with no password, and mails them a
// set-password link.
async function invitedBy(
    door: Door,
    db: MemoryDbAdapter,
    inviter: Inviter,
    email: string,
): Promise<MembershipEntity> {
    const at = nowUtc();
    const answer = await door.handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + inviter.organization
            + '/invitations/',
        token: inviter.token,
        body: {
            email,
            at,
            expiresAt: addUtcSeconds(at, INVITATION_LIFETIME_SECONDS),
        },
    }));
    assertStrictEquals(answer.status, 201, email);
    const membership = await answer.json() as MembershipEntity;
    await door.mail.supervisor.settled();
    return membership;
}

function authorizeRequest(
    authorization: string,
    body: Record<string, unknown>,
): Request {
    return apiRequest({
        method: 'POST',
        path: AUTHORIZE,
        headers: { authorization },
        body: { client_id: CLIENT, ...CHALLENGE, ...body },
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

// A stranger signs up with `email` as the page does: asks the
// sign-up door, redeems the mailed link, trades the code for
// a session, and lands in the organization sign-up made.
async function signedUp(
    door: Door,
    db: MemoryDbAdapter,
    email: string,
): Promise<Inviter> {
    const asked = await door.handle(db, apiRequest({
        method: 'POST', path: SIGN_UPS, body: { email },
    }));
    assertStrictEquals(asked.status, 202);
    await asked.body?.cancel();
    await door.mail.supervisor.settled();
    const mailed = door.sender.messages.at(-1);
    assert(mailed !== undefined && mailed.purpose === 'sign-up');
    const link = SIGN_UP_TOKEN.exec(mailed.text);
    if (link === null || link[1] === undefined) {
        throw new Error('no sign-up link in the mail');
    }
    const up = await door.handle(db, authorizeRequest(
        basicAuthorization(link[1], PASSWORD),
        {
            method: 'sign-up',
            name: 'Mallory',
            organization_name: 'Mallory Works',
        },
    ));
    assertStrictEquals(up.status, 200);
    await up.body?.cancel();
    const granted = await door.handle(db, apiRequest({
        method: 'POST',
        path: TOKEN,
        headers: {
            authorization: basicAuthorization(
                authParamOf(up, 'code'), VERIFIER,
            ),
        },
        body: { grant_type: 'authorization_code', client_id: CLIENT },
    }));
    assertStrictEquals(granted.status, 200);
    await granted.body?.cancel();
    const exchanged = await door.handle(db, apiRequest({
        method: 'POST',
        path: TOKEN,
        token: authParamOf(granted, 'access_token'),
        body: { grant_type: 'token-exchange' },
    }));
    assertStrictEquals(exchanged.status, 200);
    await exchanged.body?.cancel();
    const token = authParamOf(exchanged, 'access_token');
    const { organization } = decodeAccessToken(token);
    assert(organization !== undefined, 'sign-up made an organization');
    return { organization, token };
}

// How many mails of each purpose the door has sent.
function purposesOf(
    messages: readonly MailMessage[],
): Partial<Record<MailPurpose, number>> {
    const counted: Partial<Record<MailPurpose, number>> = {};
    for (const { purpose } of messages) {
        counted[purpose] = (counted[purpose] ?? 0) + 1;
    }
    return counted;
}

// The line each forgot work logged, by its request's id.
function outcomesOf(
    lines: readonly unknown[][],
): ReadonlyMap<string, unknown> {
    return new Map(lines.map((line) => {
        assertStrictEquals(line[0], 'password ticket request');
        const fields = line[1] as { requestId: string; outcome: unknown };
        return [fields.requestId, fields.outcome];
    }));
}

// Asks forgot password once for each address in turn, then
// waits for every work to end.
async function forgotFor(
    door: Door,
    db: MemoryDbAdapter,
    emails: readonly string[],
): Promise<{ answers: Response[]; lines: unknown[][] }> {
    const { result: answers, lines } = await logged(async () => {
        const asked: Response[] = [];
        for (const email of emails) {
            asked.push(await door.handle(db, forgotRequest({ email })));
        }
        await door.mail.supervisor.settled();
        return asked;
    });
    return { answers, lines };
}

Deno.test('an invited person who has never set a password is'
    + ' mailed nothing, and the answer says nothing of it',
async () => {
    const db = await freshDb();
    await people(db);
    const inviter = await seededInviter(db);
    const door = mailHandler(alwaysSent);
    const { identity_id: invitee } = await invitedBy(
        door, db, inviter, INVITEE,
    );
    const ticketsOfInvitee = async () => (await ownerPairsOf(db))
        .filter((row) => row.path === PASSWORD_TICKETS_PATH
            && row.response.includes(invitee)).length;
    const ticketsBefore = await ticketsOfInvitee();
    const mailedBefore = door.sender.messages.length;
    // The invitee, an account, and a free address.
    const { answers, lines } = await forgotFor(
        door, db, [INVITEE, ANN, NOBODY],
    );
    const [invited, account, free] = await Promise.all(
        answers.map(wholeAnswerOf),
    );
    assertEquals(invited, account);
    assertEquals(invited, free);
    assertEquals(
        door.sender.messages.slice(mailedBefore).map(
            (message) => [message.to, message.purpose],
        ),
        [[ANN, 'password-reset']],
    );
    assertStrictEquals(await rowsOf(db, requestIdOf(answers[0]!)), 0);
    assertStrictEquals(await ticketsOfInvitee(), ticketsBefore);
    assertEquals(
        outcomesOf(lines),
        new Map([
            [requestIdOf(answers[0]!), 'no-match'],
            [requestIdOf(answers[1]!), 'sent'],
            [requestIdOf(answers[2]!), 'no-match'],
        ]),
    );
});

Deno.test('an organization made by sign-up invites its day, and'
    + ' forgot password mails none of them', async () => {
    const db = await freshDb();
    const door = mailHandler(alwaysSent);
    const inviter = await signedUp(door, db, 'mallory@example.com');
    const invitees = Array.from(
        { length: YOUNG_ORGANIZATION_MAIL_LIMIT },
        (_, index) => 'invitee' + index + '@example.com',
    );
    for (const email of invitees) {
        await invitedBy(door, db, inviter, email);
    }
    // That was the young organization's whole day.
    const next = await door.handle(db, apiRequest({
        method: 'POST',
        path: '/organizations/' + inviter.organization
            + '/invitations/',
        token: inviter.token,
        body: {
            email: 'one-more@example.com',
            at: nowUtc(),
            expiresAt: addUtcSeconds(
                nowUtc(), INVITATION_LIFETIME_SECONDS,
            ),
        },
    }));
    assertStrictEquals(next.status, 429);
    await next.body?.cancel();
    const rowsBefore = (await ownerPairsOf(db)).length;
    const asks = invitees.flatMap(
        (email) => Array<string>(FORGOT_MAIL_LIMIT).fill(email),
    );
    const { answers, lines } = await forgotFor(door, db, asks);
    for (const answer of answers) {
        assertStrictEquals(answer.status, 202);
        await answer.body?.cancel();
    }
    assertEquals(purposesOf(door.sender.messages), {
        'sign-up': 1,
        invitation: YOUNG_ORGANIZATION_MAIL_LIMIT,
    });
    assertStrictEquals((await ownerPairsOf(db)).length, rowsBefore);
    assertEquals(
        [...outcomesOf(lines).values()],
        Array(asks.length).fill('no-match'),
    );
});

Deno.test('an invited person who sets a password through the'
    + ' invitation is mailed', async () => {
    const db = await freshDb();
    const inviter = await seededInviter(db);
    const door = mailHandler(alwaysSent);
    const { identity_id: invitee } = await invitedBy(
        door, db, inviter, INVITEE,
    );
    const invitation = door.sender.messages.at(-1);
    assert(invitation !== undefined);
    assertStrictEquals(invitation.purpose, 'invitation');
    const set = await door.handle(db, authorizeRequest(
        basicAuthorization(tokenOf(invitation), PASSWORD),
        { method: 'set-password', name: 'Ivy' },
    ));
    assertStrictEquals(set.status, 200);
    await set.body?.cancel();
    const mailedBefore = door.sender.messages.length;
    const { answers } = await forgotFor(door, db, [INVITEE]);
    await answers[0]!.body?.cancel();
    const mailed = door.sender.messages.slice(mailedBefore);
    assertEquals(
        mailed.map((message) => [message.to, message.purpose]),
        [[INVITEE, 'password-reset']],
    );
    const verdict = await judgePasswordTicket(
        db, await passwordTicketNameOf(tokenOf(mailed[0]!)), nowUtc(),
    );
    assertStrictEquals(
        verdict.kind === 'live' ? verdict.identityId : verdict.kind,
        invitee,
    );
});

// A password credential of any status is an account, and so
// is a seat: a seated person whose password was revoked has
// one twice over.
Deno.test('a seated person whose password was revoked is mailed',
async () => {
    const db = await freshDb();
    const seated = generateIdentifier();
    await seedPersonIdentity(db, seated, piiOf('Sam', SEATED));
    const credential = generateIdentifier();
    for (const status of ['set', 'revoked'] as const) {
        await seedIdentityCredential(db, seated, credential, {
            identity_id: seated,
            kind: 'password',
            status,
            at: nowUtc(),
        }, await testHashPassword('an old password'));
    }
    await seedSeat(
        db, generateIdentifier(), seated, 'member', SEATED_AT,
    );
    const door = mailHandler(alwaysSent);
    const { answers } = await forgotFor(door, db, [SEATED]);
    await answers[0]!.body?.cancel();
    assertEquals(
        door.sender.messages.map(
            (message) => [message.to, message.purpose],
        ),
        [[SEATED, 'password-reset']],
    );
    assertStrictEquals(await rowsOf(db, requestIdOf(answers[0]!)), 2);
});

Deno.test('a person whose invitation was revoked is mailed'
    + ' nothing', async () => {
    const db = await freshDb();
    const inviter = await seededInviter(db);
    const door = mailHandler(alwaysSent);
    const { id } = await invitedBy(door, db, inviter, INVITEE);
    const revoked = await door.handle(db, await invitationLatched(
        db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + inviter.organization
                + '/invitations/' + id,
            token: inviter.token,
            body: { state: 'revoked', at: nowUtc() },
        }),
    ));
    assertStrictEquals(revoked.status, 200);
    await revoked.body?.cancel();
    const mailedBefore = door.sender.messages.length;
    const { answers, lines } = await forgotFor(door, db, [INVITEE]);
    await answers[0]!.body?.cancel();
    assertEquals(door.sender.messages.slice(mailedBefore), []);
    assertStrictEquals(await rowsOf(db, requestIdOf(answers[0]!)), 0);
    assertEquals(
        outcomesOf(lines),
        new Map([[requestIdOf(answers[0]!), 'no-match']]),
    );
});
