import {
    assert,
    assertEquals,
    assertFalse,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { dirname, fromFileUrl, join, relative } from '@std/path';
import { memoryDbAdapter } from '../api/db-memory.ts';
import {
    fullAsk,
    FORGOT_MAIL_LIMIT,
    INVITATION_MAIL_LIMIT,
    MAIL_CAP_WINDOW_MS,
    MAIL_COUNTER_MAX_KEYS,
    MAIL_SENDER_THREW,
    mailCounterOf,
    mailOf,
    ORGANIZATION_MAIL_LIMIT,
    RESEND_MAIL_LIMIT,
    SIGN_UP_MAIL_LIMIT,
    SIGN_UP_TOTAL_MAIL_LIMIT,
    YOUNG_ORGANIZATION_MAIL_LIMIT,
    YOUNG_TOTAL_MAIL_LIMIT,
    type Mail,
    type MailCounter,
    type MailMessage,
    type MailOutcome,
    type MailSender,
} from '../api/mail.ts';
import { MS_PER_DAY } from '../shared/types.ts';
import { alwaysSent, MemoryMailSender } from '../api/mail-memory.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    MAIL_TEST_ORIGIN,
    mailHandler,
} from './fixtures/mail-handler.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';

// The mail value: its caps, its supervisor, and the memory
// sender. No door sends mail yet; each door pins its own use.

type Clock = { at: number };

// A mail whose caps read a clock the test moves.
function mailAt(clock: Clock): Mail {
    return mailOf(
        new MemoryMailSender(alwaysSent),
        MAIL_TEST_ORIGIN,
        () => clock.at,
    );
}

// What a counter answers to `times` requests under one key.
function answersOf(
    counter: MailCounter,
    key: string,
    times: number,
): boolean[] {
    return Array.from({ length: times }, () => counter.admits(key));
}

// `admitted` admissions, then one refusal.
function admittedThenRefused(admitted: number): boolean[] {
    return [...Array<boolean>(admitted).fill(true), false];
}

function fill(counter: MailCounter): void {
    for (let index = 0; index < MAIL_COUNTER_MAX_KEYS; index += 1) {
        assert(counter.admits('k' + String(index)));
    }
}

// Every pending microtask and promise job has run.
function turn(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

const ADDRESS = 'ann@example.com';
// Shaped as a ticket's token is: a live secret in a link.
const TOKEN = 'kT3vQ9wZpL2mX8sR5nB7yA';
const LINK = MAIL_TEST_ORIGIN + '/auth/set-password.html#token='
    + TOKEN;

function messageTo(to: string): MailMessage {
    return {
        to,
        purpose: 'password-reset',
        subject: 'Set your password',
        text: LINK,
    };
}

// What a defective sender might say as it throws.
const SAID = 'no route for ' + LINK + ' to ' + ADDRESS;

// Neither the token nor the address, anywhere in `text`.
function assertSaysNeither(text: string): void {
    assertFalse(text.includes(TOKEN));
    assertFalse(text.includes(ADDRESS));
}

// What left the mail's sender is its own error: the constant
// under the thrown error's name, with no cause, and nothing
// of SAID in its message, its stack, or the whole of it as a
// log prints it.
function assertSenderThrew(thrown: unknown, name: string): void {
    assert(thrown instanceof Error);
    assertEquals(thrown.message, MAIL_SENDER_THREW);
    assertEquals(thrown.name, name);
    assertEquals(thrown.cause, undefined);
    assertSaysNeither(String(thrown.stack));
    assertSaysNeither(Deno.inspect(thrown));
}

Deno.test('the caps are three, five, and three an hour', () => {
    assertEquals(
        [
            FORGOT_MAIL_LIMIT,
            INVITATION_MAIL_LIMIT,
            RESEND_MAIL_LIMIT,
            MAIL_CAP_WINDOW_MS,
        ],
        [3, 5, 3, 3_600_000],
    );
});

Deno.test('a counter admits its limit, then refuses', () => {
    const clock: Clock = { at: 1_000 };
    const { forgot } = mailAt(clock).caps;
    assertEquals(
        answersOf(forgot, 'a', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
    assert(forgot.admits('b'));
    // A refusal counts nothing: asked again half a window on,
    // 'a' still reopens when its admitted stamps age out.
    clock.at += MAIL_CAP_WINDOW_MS / 2;
    assertFalse(forgot.admits('a'));
    // A stamp exactly one window old still counts.
    clock.at += MAIL_CAP_WINDOW_MS / 2;
    assertFalse(forgot.admits('a'));
    clock.at += 1;
    assertEquals(
        answersOf(forgot, 'a', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
});

Deno.test('the counters are independent', () => {
    const {
        forgot,
        invitation,
        resend,
        organization,
        youngOrganization,
        youngTotal,
        signUp,
        signUpTotal,
    } = mailAt({ at: 0 }).caps;
    const counters: [MailCounter, number][] = [
        [forgot, FORGOT_MAIL_LIMIT],
        [invitation, INVITATION_MAIL_LIMIT],
        [resend, RESEND_MAIL_LIMIT],
        [organization, ORGANIZATION_MAIL_LIMIT],
        [youngOrganization, YOUNG_ORGANIZATION_MAIL_LIMIT],
        [youngTotal, YOUNG_TOTAL_MAIL_LIMIT],
        [signUp, SIGN_UP_MAIL_LIMIT],
        [signUpTotal, SIGN_UP_TOTAL_MAIL_LIMIT],
    ];
    for (const [counter, limit] of counters) {
        assertEquals(
            answersOf(counter, 'k', limit + 1),
            admittedThenRefused(limit),
        );
    }
});

Deno.test('the daily limits', () => {
    assertEquals(
        [
            ORGANIZATION_MAIL_LIMIT,
            YOUNG_ORGANIZATION_MAIL_LIMIT,
            YOUNG_TOTAL_MAIL_LIMIT,
            SIGN_UP_MAIL_LIMIT,
            SIGN_UP_TOTAL_MAIL_LIMIT,
        ],
        [50, 20, 100, 3, 100],
    );
});

Deno.test('a daily counter outlasts the hour', () => {
    const clock: Clock = { at: 0 };
    const {
        organization,
        youngOrganization,
        youngTotal,
        signUp,
        signUpTotal,
    } = mailAt(clock).caps;
    const counters: [MailCounter, number][] = [
        [organization, ORGANIZATION_MAIL_LIMIT],
        [youngOrganization, YOUNG_ORGANIZATION_MAIL_LIMIT],
        [youngTotal, YOUNG_TOTAL_MAIL_LIMIT],
        [signUp, SIGN_UP_MAIL_LIMIT],
        [signUpTotal, SIGN_UP_TOTAL_MAIL_LIMIT],
    ];
    for (const [counter, limit] of counters) {
        assertEquals(
            answersOf(counter, 'k', limit),
            Array<boolean>(limit).fill(true),
        );
    }
    clock.at = MAIL_CAP_WINDOW_MS + 1;
    for (const [counter] of counters) assertFalse(counter.admits('k'));
    clock.at = MS_PER_DAY;
    for (const [counter] of counters) assertFalse(counter.admits('k'));
    clock.at = MS_PER_DAY + 1;
    for (const [counter, limit] of counters) {
        assertEquals(
            answersOf(counter, 'k', limit + 1),
            admittedThenRefused(limit),
        );
    }
});

Deno.test('hasRoom counts nothing', () => {
    const { forgot } = mailAt({ at: 0 }).caps;
    for (let index = 0; index < 1000; index += 1) {
        assert(forgot.hasRoom('k'));
    }
    for (let spent = 0; spent < FORGOT_MAIL_LIMIT; spent += 1) {
        assert(forgot.hasRoom('k'));
        assert(forgot.admits('k'));
    }
    assertFalse(forgot.hasRoom('k'));
    assertFalse(forgot.admits('k'));
});

Deno.test('a refused ask spends no counter', () => {
    const clock = () => 0;
    const first = mailCounterOf(2, MS_PER_DAY, clock);
    const second = mailCounterOf(1, MS_PER_DAY, clock);
    assert(second.admits('b'));
    const asks = [
        { counter: first, key: 'a' },
        { counter: second, key: 'b' },
    ];
    assertStrictEquals(fullAsk(asks), asks[1]);
    assertEquals(answersOf(first, 'a', 3), [true, true, false]);

    const open = mailCounterOf(2, MS_PER_DAY, clock);
    const other = mailCounterOf(2, MS_PER_DAY, clock);
    assertEquals(
        fullAsk([
            { counter: open, key: 'a' },
            { counter: other, key: 'b' },
        ]),
        undefined,
    );
    assertEquals(answersOf(open, 'a', 2), [true, false]);
    assertEquals(answersOf(other, 'b', 2), [true, false]);
});

Deno.test('two mails share no counter', () => {
    const clock: Clock = { at: 0 };
    const spent = mailAt(clock).caps.forgot;
    assertEquals(
        answersOf(spent, 'k', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
    assert(mailAt(clock).caps.forgot.admits('k'));
});

Deno.test('a full counter evicts its stalest key', () => {
    const { forgot } = mailAt({ at: 0 }).caps;
    fill(forgot);
    // 'k0' was the stalest; admitted again it is the freshest,
    // with two counted.
    assert(forgot.admits('k0'));
    assert(forgot.admits('new'));
    // 'k1' was evicted for 'new': it starts over.
    assertEquals(
        answersOf(forgot, 'k1', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
    // 'k0' kept its count.
    assertEquals(
        answersOf(forgot, 'k0', FORGOT_MAIL_LIMIT - 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT - 2),
    );
});

Deno.test('a full counter whose stamps all expired evicts no'
    + ' live key',
() => {
    const clock: Clock = { at: 0 };
    const { forgot } = mailAt(clock).caps;
    fill(forgot);
    clock.at = MAIL_CAP_WINDOW_MS + 1;
    assertEquals(
        answersOf(forgot, 'live', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
    assert(forgot.admits('other'));
    assertFalse(forgot.admits('live'));
    // An expired key starts over.
    assertEquals(
        answersOf(forgot, 'k0', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
});

// A count given back is the newest the key holds: the next
// ask has its place, and the oldest still expires first.
Deno.test('a count given back admits one more', () => {
    const counter = mailCounterOf(2, MS_PER_DAY, () => 0);
    assertEquals(answersOf(counter, 'a', 3), admittedThenRefused(2));
    counter.giveBack('a');
    assertEquals(answersOf(counter, 'a', 2), admittedThenRefused(1));
});

// A key that holds no count, never counted, expired, or
// evicted, gives back nothing, and no later ask gains a place
// by it; nor does giving back more than was counted.
Deno.test('giving back what a key does not hold is nothing',
() => {
    const clock: Clock = { at: 0 };
    const { forgot } = mailAt(clock).caps;
    forgot.giveBack('never');
    assertEquals(
        answersOf(forgot, 'never', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
    assert(forgot.admits('once'));
    forgot.giveBack('once');
    forgot.giveBack('once');
    assertEquals(
        answersOf(forgot, 'once', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
    assert(forgot.admits('expired'));
    clock.at = MAIL_CAP_WINDOW_MS + 1;
    forgot.giveBack('expired');
    assertEquals(
        answersOf(forgot, 'expired', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );

    const full = mailAt({ at: 0 }).caps.forgot;
    fill(full);
    assert(full.admits('new'));
    full.giveBack('k0');
    // The survivor first: a new key in a full counter evicts
    // the stalest.
    assertEquals(
        answersOf(full, 'k1', FORGOT_MAIL_LIMIT),
        admittedThenRefused(FORGOT_MAIL_LIMIT - 1),
    );
    assertEquals(
        answersOf(full, 'k0', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
});

// Stamps at 0, 10, and 20; the one at 20 is given back. Past
// the window from 0 the stamp at 10 still counts, and past it
// from 10 none does.
Deno.test('giving back keeps a key\'s older stamps', () => {
    const clock: Clock = { at: 0 };
    const counter = mailCounterOf(3, MAIL_CAP_WINDOW_MS, () => clock.at);
    for (const at of [0, 10, 20]) {
        clock.at = at;
        assert(counter.admits('a'));
    }
    counter.giveBack('a');
    clock.at = MAIL_CAP_WINDOW_MS + 5;
    assertEquals(answersOf(counter, 'a', 3), admittedThenRefused(2));
    clock.at = 2 * MAIL_CAP_WINDOW_MS + 11;
    assertEquals(answersOf(counter, 'a', 4), admittedThenRefused(3));
});

// Keys given back hold no place past MAIL_COUNTER_MAX_KEYS:
// a counter filled again evicts its stalest as before.
Deno.test('a counter given back keeps its bound', () => {
    const { forgot } = mailAt({ at: 0 }).caps;
    fill(forgot);
    for (let index = 0; index < MAIL_COUNTER_MAX_KEYS; index += 1) {
        forgot.giveBack('k' + String(index));
    }
    for (let index = 0; index < MAIL_COUNTER_MAX_KEYS; index += 1) {
        assert(forgot.admits('j' + String(index)));
    }
    assert(forgot.admits('new'));
    // The survivor first: a new key in a full counter evicts
    // the stalest.
    assertEquals(
        answersOf(forgot, 'j1', FORGOT_MAIL_LIMIT),
        admittedThenRefused(FORGOT_MAIL_LIMIT - 1),
    );
    assertEquals(
        answersOf(forgot, 'j0', FORGOT_MAIL_LIMIT + 1),
        admittedThenRefused(FORGOT_MAIL_LIMIT),
    );
});

Deno.test('settled waits for supervised work, and a failure is'
    + ' logged by label and request id',
async () => {
    const { supervisor } = mailAt({ at: 0 });
    const held = Promise.withResolvers<void>();
    let settled = false;
    const { calls } = await captureConsole('error', async () => {
        supervisor.run('held', 'request-1', () => held.promise);
        supervisor.run(
            'rejecting', 'request-2',
            () => Promise.reject(new Error('rejected')),
        );
        const settling = supervisor.settled().then(() => {
            settled = true;
        });
        await turn();
        assertFalse(settled);
        held.resolve();
        await settling;
    });
    assert(settled);
    assertEquals(calls, [
        ['supervised work failed', {
            label: 'rejecting',
            requestId: 'request-2',
            error: 'Error',
        }],
    ]);
});

// run never throws into the door that called it.
Deno.test('work that throws before it returns a promise fails'
    + ' the same way',
async () => {
    const { supervisor } = mailAt({ at: 0 });
    const { calls } = await captureConsole('error', async () => {
        supervisor.run('throwing', 'request-3', () => {
            throw new RangeError('thrown');
        });
        await supervisor.settled();
    });
    assertEquals(calls, [
        ['supervised work failed', {
            label: 'throwing',
            requestId: 'request-3',
            error: 'RangeError',
        }],
    ]);
});

Deno.test('settled with no work run resolves', async () => {
    await mailAt({ at: 0 }).supervisor.settled();
});

Deno.test('a memory sender records in order and answers as told',
async () => {
    const first = messageTo(ADDRESS);
    const second = messageTo('bo@example.com');
    const refused: MailOutcome = { kind: 'refused', reason: 'test' };
    const sender = new MemoryMailSender(
        (message) => message.to === second.to
            ? refused
            : alwaysSent(message),
    );
    assertEquals(await sender.postMailMessage(first), { kind: 'sent' });
    assertEquals(await sender.postMailMessage(second), refused);
    assertEquals(sender.messages, [first, second]);
});

// A sender answers an outcome. One that throws has a defect:
// its failure is never read as an outcome, and what it threw
// may hold the address or the link, a live secret. So the
// mail's sender throws an error of its own in its place,
// which whatever catches it may log whole.
//
// No door sends mail yet, so the send a request makes is the
// call a door will make: mail.sender.postMailMessage, on the
// mail of a handler whose sender throws.
Deno.test("a throwing sender's words never leave the mail's"
    + ' sender',
async () => {
    const { mail, sender } = mailHandler(() => {
        throw new TypeError(SAID);
    });
    const message = messageTo(ADDRESS);
    // The memory sender itself rejects with its answer's throw.
    await assertRejects(
        () => sender.postMailMessage(message), TypeError, SAID,
    );
    assertSenderThrew(
        await assertRejects(
            () => mail.sender.postMailMessage(message),
        ),
        'TypeError',
    );
});

const THROWERS: readonly (readonly [string, MailSender, string])[] = [
    [
        'throws before it returns a promise',
        {
            postMailMessage: () => {
                throw new RangeError(SAID);
            },
        },
        'RangeError',
    ],
    [
        'throws no Error',
        { postMailMessage: () => Promise.reject(SAID) },
        'string',
    ],
];

for (const [how, sender, name] of THROWERS) {
    Deno.test('a sender that ' + how + ' is guarded the same way',
    async () => {
        const mail = mailOf(sender, MAIL_TEST_ORIGIN, Date.now);
        assertSenderThrew(
            await assertRejects(
                () => mail.sender.postMailMessage(messageTo(ADDRESS)),
            ),
            name,
        );
    });
}

Deno.test('a sender that throws fails its supervised work, and'
    + ' its words reach no log',
async () => {
    const { mail } = mailHandler(() => {
        throw new TypeError(SAID);
    });
    const outcomes: MailOutcome[] = [];
    const left: unknown[] = [];
    let ranAfter = false;
    const { calls } = await captureConsole('error', async () => {
        mail.supervisor.run('password ticket', 'request-4', async () => {
            try {
                outcomes.push(
                    await mail.sender.postMailMessage(
                        messageTo(ADDRESS),
                    ),
                );
            } catch (thrown) {
                left.push(thrown);
                throw thrown;
            }
        });
        await mail.supervisor.settled();
        // The failure ends that work alone.
        mail.supervisor.run('later', 'request-5', () => {
            ranAfter = true;
            return Promise.resolve();
        });
        await mail.supervisor.settled();
    });
    assertEquals(outcomes, []);
    assert(ranAfter);
    assertEquals(left.length, 1);
    assertSenderThrew(left[0], 'TypeError');
    // The whole line: the label, the request id, and the
    // error's name. No message, so no address and no link.
    assertEquals(calls, [
        ['supervised work failed', {
            label: 'password ticket',
            requestId: 'request-4',
            error: 'TypeError',
        }],
    ]);
    assertSaysNeither(Deno.inspect(calls));
});

Deno.test("an outcome passes the mail's sender as it is",
async () => {
    const outcomes: readonly MailOutcome[] = [
        { kind: 'sent' },
        { kind: 'refused', reason: 'no such mailbox' },
        { kind: 'unreachable', reason: 'timed out' },
    ];
    for (const outcome of outcomes) {
        const { mail } = mailHandler(() => outcome);
        assertStrictEquals(
            await mail.sender.postMailMessage(messageTo(ADDRESS)),
            outcome,
        );
    }
});

Deno.test('a mail handler is the API under the test commit, over'
    + ' the sender it returns',
async () => {
    const { handle, mail, sender } = mailHandler(alwaysSent);
    const response = await handle(
        memoryDbAdapter(), new Request('http://x/status'),
    );
    assertEquals(response.status, 200);
    assertEquals((await response.json())['git-sha'], TEST_GIT_SHA);
    assertEquals(mail.publicOrigin, MAIL_TEST_ORIGIN);
    const message = messageTo(ADDRESS);
    assertEquals(
        await mail.sender.postMailMessage(message),
        { kind: 'sent' },
    );
    assertEquals(sender.messages, [message]);
});

// A build that serves sends only through a sender boot made
// from the env. So no module under server/, an entry or
// what one imports, reaches the memory sender's module by
// any chain of static, export-from, or dynamic imports.
const ROOT = fromFileUrl(new URL('..', import.meta.url));
const MEMORY_SENDER = 'api/mail-memory.ts';
const SPECIFIER = new RegExp(
    String.raw`(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)`
        + String.raw`(['"])([^'"\n]+)\1`,
    'g',
);

function isComment(source: string, index: number): boolean {
    const lineStart = source.lastIndexOf('\n', index) + 1;
    const lead = source.slice(lineStart, index).trimStart();
    return lead.startsWith('//') || lead.startsWith('*');
}

// Each file `roots` reach, with the file that imported it.
function importersFrom(roots: string[]): Map<string, string> {
    const importers = new Map<string, string>();
    const queue = roots.map((root) => ({ file: root, from: root }));
    while (queue.length > 0) {
        const { file, from } = queue.pop()!;
        if (importers.has(file)) continue;
        importers.set(file, from);
        const source = Deno.readTextFileSync(join(ROOT, file));
        for (const match of source.matchAll(SPECIFIER)) {
            if (isComment(source, match.index!)) continue;
            const specifier = match[2]!;
            if (!specifier.startsWith('.')) continue;
            queue.push({
                file: relative(
                    ROOT, join(ROOT, dirname(file), specifier),
                ),
                from: file,
            });
        }
    }
    return importers;
}

Deno.test('no server module reaches the memory sender', () => {
    const roots = [...Deno.readDirSync(join(ROOT, 'server'))]
        .filter((entry) => entry.name.endsWith('.ts'))
        .map((entry) => 'server/' + entry.name);
    assert(roots.includes('server/main.ts'));
    assertEquals(importersFrom(roots).get(MEMORY_SENDER), undefined);
});
