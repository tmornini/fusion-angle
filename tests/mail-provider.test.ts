import {
    assert,
    assertEquals,
    assertFalse,
    assertStrictEquals,
} from '@std/assert';
import type {
    MailMessage,
    MailOutcome,
    MailPurpose,
    MailSender,
} from '../api/mail.ts';
import {
    forgotPasswordMessage,
    invitationMessage,
    invitationNoticeMessage,
} from '../api/mail-messages.ts';
import {
    MAIL_ATTEMPT_TIMEOUT_MS,
    MAIL_ATTEMPTS,
    MAIL_BACKOFF_BASE_MS,
    MAIL_BACKOFF_CAP_MS,
    MAIL_ENDPOINT,
    MAIL_USER_AGENT,
    MAIL_VENDOR_NAME,
    providerMailSender,
} from '../server/mail-provider.ts';
import { captureConsole } from './fixtures/console-capture.ts';

// The provider adapter against a stub Postmark on a
// loopback port: no test ever reaches Postmark. Each
// request is pinned as its documentation forms it, each
// answer mapped to an outcome with its attempts counted,
// and the key, the address, and the text kept out of every
// outcome and every console line.

const KEY = 'key-that-rides-one-header-alone';
const FROM = 'mail@fusionangle.test';
const TO = 'person@example.test';
const MESSAGE: MailMessage = {
    to: TO,
    purpose: 'password-reset',
    subject: 'Set your password',
    text: 'Open https://fusionangle.test/set-password/'
        + '#ticket=live-secret to set it.',
};
// A stream for each purpose, each named apart, so a body
// shows which purpose chose it.
const STREAMS: Readonly<Record<MailPurpose, string>> = {
    'sign-up': 'a',
    'invitation': 'b',
    'password-reset': 'c',
};
// An attempt's bound here: long enough for a loopback
// answer, short enough that a held one aborts at once.
const TEST_ATTEMPT_TIMEOUT_MS = 50;

// What a stub vendor saw of one request.
interface Seen {
    readonly method: string;
    readonly path: string;
    readonly headers: Headers;
    readonly body: string;
}

interface Stub {
    // The answer to the request at `index`, from 0.
    readonly answer: (index: number) => Promise<Response>;
    // Lets go of every answer still held, before shutdown.
    readonly release: () => void;
}

const NOTHING_HELD = (): void => {};

function answering(
    answers: readonly (() => Response)[],
): Stub {
    return {
        answer: (index) => {
            const answer = answers[index];
            assert(answer !== undefined, 'no answer ' + index);
            return Promise.resolve(answer());
        },
        release: NOTHING_HELD,
    };
}

const LET_GO = (): Response => new Response(null, { status: 503 });

// A vendor that never answers: every request is held until
// the test lets go of it, and any request after that is
// answered at once, so a sender that outlived its test
// cannot hold the stub open.
function holding(): Stub {
    const held: ((response: Response) => void)[] = [];
    let released = false;
    return {
        answer: () => released
            ? Promise.resolve(LET_GO())
            : new Promise((resolve) => held.push(resolve)),
        release: () => {
            released = true;
            for (const resolve of held) resolve(LET_GO());
        },
    };
}

// A vendor that answers 200 at once, with its headers and
// the first byte of a body that never closes, until the
// test lets go of it; any request after that is answered
// whole at once.
function stalling(): Stub {
    const open = new Set<ReadableStreamDefaultController<Uint8Array>>();
    let released = false;
    const opening = new TextEncoder().encode('{');
    return {
        answer: () => {
            if (released) return Promise.resolve(LET_GO());
            let held: ReadableStreamDefaultController<Uint8Array>;
            const body = new ReadableStream<Uint8Array>({
                start: (controller) => {
                    held = controller;
                    open.add(controller);
                    controller.enqueue(opening);
                },
                cancel: () => {
                    open.delete(held);
                },
            });
            return Promise.resolve(new Response(body, {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }));
        },
        release: () => {
            released = true;
            for (const controller of open) controller.close();
            open.clear();
        },
    };
}

async function withStub(
    stub: Stub,
    run: (origin: string, seen: readonly Seen[]) => Promise<void>,
): Promise<void> {
    const seen: Seen[] = [];
    const server = Deno.serve({
        hostname: '127.0.0.1',
        port: 0,
        onListen: () => {},
    }, async (request) => {
        const body = await request.text();
        const index = seen.length;
        seen.push({
            method: request.method,
            path: new URL(request.url).pathname,
            headers: request.headers,
            body,
        });
        return await stub.answer(index);
    });
    try {
        await run('http://127.0.0.1:' + server.addr.port, seen);
    } finally {
        stub.release();
        await server.shutdown();
    }
}

// Postmark's sender aimed at the stub, at the documented
// path; each backoff it asks for is recorded, never slept.
function senderAt(origin: string, sleeps: number[]): MailSender {
    return providerMailSender({
        apiKey: KEY,
        from: FROM,
        streams: STREAMS,
        endpoint: origin + new URL(MAIL_ENDPOINT).pathname,
        attempts: MAIL_ATTEMPTS,
        attemptTimeoutMs: TEST_ATTEMPT_TIMEOUT_MS,
        backoffCapMs: MAIL_BACKOFF_CAP_MS,
        fetch: globalThis.fetch,
        sleep: (ms) => {
            sleeps.push(ms);
            return Promise.resolve();
        },
    });
}

// The longest a send that every attempt bounds may take
// here: past it, the test fails rather than waits.
const SEND_DEADLINE_MS = 1_000;

// `send`, raced against the deadline, whose timer is
// cleared however the race ends.
async function withinDeadline<T>(send: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () => reject(new Error(
                'the send outlived ' + SEND_DEADLINE_MS + ' ms',
            )),
            SEND_DEADLINE_MS,
        );
    });
    try {
        return await Promise.race([send, late]);
    } finally {
        clearTimeout(timer);
    }
}

// Full jitter: the wait before retry n is within
// [0, min(cap, base * 2^(n-1))].
function assertBackoffs(sleeps: readonly number[]): void {
    sleeps.forEach((ms, index) => {
        assert(ms >= 0, 'a backoff of ' + ms);
        assert(
            ms <= Math.min(
                MAIL_BACKOFF_CAP_MS,
                MAIL_BACKOFF_BASE_MS * 2 ** index,
            ),
            'a backoff of ' + ms + ' before retry ' + (index + 1),
        );
    });
}

// A reason is ours: it never holds the key, the address,
// the subject, the text, or the vendor's own words.
function assertReasonHoldsNothing(
    outcome: MailOutcome,
    vendorWords: readonly string[],
): void {
    if (outcome.kind === 'sent') return;
    for (const secret of [
        KEY, TO, FROM, MESSAGE.subject, MESSAGE.text,
        'live-secret', ...vendorWords,
    ]) {
        assertFalse(
            outcome.reason.includes(secret),
            outcome.reason + ' holds ' + secret,
        );
    }
}

// Every console method a sender could reach.
const CONSOLE_METHODS = [
    'debug', 'log', 'info', 'warn', 'error',
] as const;

// Runs `body` with every console method a sender could
// reach recorded, and proves no line holds the key, the
// address, or the text.
async function quietly<T>(body: () => Promise<T>): Promise<T> {
    const lines: unknown[][] = [];
    const recorded = CONSOLE_METHODS.reduce<() => Promise<T>>(
        (inner, method) => async () => {
            const { result, calls } = await captureConsole(
                method, inner,
            );
            lines.push(...calls);
            return result;
        },
        body,
    );
    const result = await recorded();
    const text = JSON.stringify(lines);
    for (const secret of [KEY, TO, 'live-secret']) {
        assertFalse(text.includes(secret), 'a console line: ' + text);
    }
    return result;
}

// A refusal body echoes the address, as Postmark's do.
const ECHO = 'Invalid recipient ' + TO;

// Postmark's request as its documentation forms it, and
// its answers.
const PATH = '/email';
const KEY_HEADER = 'x-postmark-server-token';
const BODY = {
    From: FROM,
    To: TO,
    Subject: MESSAGE.subject,
    TextBody: MESSAGE.text,
    MessageStream: STREAMS[MESSAGE.purpose],
};

const accepted = (): Response => Response.json({
    To: TO,
    SubmittedAt: '2026-12-06T00:00:00Z',
    MessageID: 'b7bc2f4a-e38e-4336-af7d-e6c392c2f817',
    ErrorCode: 0,
    Message: 'OK',
});

const refused = (): Response => Response.json(
    { ErrorCode: 300, Message: ECHO }, { status: 422 },
);

const transient = (): Response => new Response(null, { status: 503 });

Deno.test('the adapter sends to Postmark at its endpoint', () => {
    assertStrictEquals(MAIL_VENDOR_NAME, 'postmark');
    assertStrictEquals(
        MAIL_ENDPOINT, 'https://api.postmarkapp.com/email',
    );
});

Deno.test('the adapter tries three times, each for ten seconds,'
    + ' backing off from 250 ms to at most 2 s',
() => {
    assertEquals(
        [
            MAIL_ATTEMPTS,
            MAIL_ATTEMPT_TIMEOUT_MS,
            MAIL_BACKOFF_BASE_MS,
            MAIL_BACKOFF_CAP_MS,
        ],
        [3, 10_000, 250, 2_000],
    );
});

// Names the product and nothing of its version or host.
Deno.test('the user agent names the product alone', () => {
    assertStrictEquals(MAIL_USER_AGENT, 'fusion-angle');
});

Deno.test('postmark: an accepted message is sent in one'
    + ' attempt, formed as the vendor documents it',
async () => {
    await withStub(
        answering([accepted]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            const outcome = await quietly(() =>
                senderAt(origin, sleeps).postMailMessage(MESSAGE));
            assertEquals(outcome, { kind: 'sent' });
            assertStrictEquals(seen.length, 1);
            assertEquals(sleeps, []);
            const request = seen[0]!;
            assertStrictEquals(request.method, 'POST');
            assertStrictEquals(request.path, PATH);
            assertStrictEquals(
                request.headers.get('content-type'),
                'application/json',
            );
            assertStrictEquals(
                request.headers.get('accept'), 'application/json',
            );
            assertStrictEquals(
                request.headers.get('user-agent'), MAIL_USER_AGENT,
            );
            assertStrictEquals(request.headers.get(KEY_HEADER), KEY);
            assertEquals(JSON.parse(request.body), BODY);
            // The key rides its one header and nothing else.
            const carriers = [...request.headers]
                .filter(([, value]) => value.includes(KEY))
                .map(([name]) => name);
            assertEquals(carriers, [KEY_HEADER]);
            assertFalse(request.body.includes(KEY));
        },
    );
});

// What each request named as its stream, in order.
function streamsOf(seen: readonly Seen[]): unknown[] {
    return seen.map((request) => {
        const body = JSON.parse(request.body) as
            Record<string, unknown>;
        return body['MessageStream'];
    });
}

// Postmark pauses one stream at a time, so each purpose
// leaves on the stream configured for it and on no other.
Deno.test('each purpose leaves on its configured stream',
async () => {
    const purposes: readonly MailPurpose[] = [
        'sign-up', 'invitation', 'password-reset',
    ];
    await withStub(
        answering(purposes.map(() => accepted)),
        async (origin, seen) => {
            const sender = senderAt(origin, []);
            for (const purpose of purposes) {
                assertEquals(
                    await sender.postMailMessage(
                        { ...MESSAGE, purpose },
                    ),
                    { kind: 'sent' },
                );
            }
            assertEquals(streamsOf(seen), ['a', 'b', 'c']);
        },
    );
});

// Postmark's default stream, which cannot be deleted, is
// sent nothing: every mail the product forms names one of
// the configured streams.
Deno.test('no request leaves without a stream', async () => {
    const link = 'https://fusionangle.test/auth/';
    const messages = [
        forgotPasswordMessage(TO, link),
        invitationMessage(TO, link),
        invitationNoticeMessage(TO, link),
    ];
    await withStub(
        answering(messages.map(() => accepted)),
        async (origin, seen) => {
            const sender = senderAt(origin, []);
            for (const message of messages) {
                await sender.postMailMessage(message);
            }
            assertStrictEquals(seen.length, messages.length);
            const configured = Object.values(STREAMS);
            for (const stream of streamsOf(seen)) {
                assert(
                    configured.some((name) => name === stream),
                    'a request on ' + JSON.stringify(stream),
                );
            }
        },
    );
});

Deno.test('postmark: a refusal is refused in one attempt',
async () => {
    await withStub(
        answering([refused]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            const outcome = await quietly(() =>
                senderAt(origin, sleeps).postMailMessage(MESSAGE));
            assertEquals(outcome, {
                kind: 'refused',
                reason: 'postmark refused the message: 422'
                    + ' on attempt 1 of 3',
            });
            assertReasonHoldsNothing(outcome, [ECHO]);
            assertStrictEquals(seen.length, 1);
            assertEquals(sleeps, []);
        },
    );
});

for (const [what, stub] of [
    ['an answer that never comes', holding],
    ['a body that never ends', stalling],
] as const) {
    Deno.test('postmark: ' + what + ' is unreachable after'
        + ' every attempt, each aborted',
    async () => {
        await withStub(stub(), async (origin, seen) => {
            const sleeps: number[] = [];
            const started = performance.now();
            const outcome = await quietly(() => withinDeadline(
                senderAt(origin, sleeps).postMailMessage(MESSAGE),
            ));
            const elapsed = performance.now() - started;
            assertEquals(outcome, {
                kind: 'unreachable',
                reason: 'postmark unreachable after 3 attempts:'
                    + ' TimeoutError',
            });
            assertReasonHoldsNothing(outcome, []);
            assertStrictEquals(seen.length, MAIL_ATTEMPTS);
            assertStrictEquals(sleeps.length, MAIL_ATTEMPTS - 1);
            assertBackoffs(sleeps);
            // Each attempt was aborted by its own 50 ms
            // bound, which covers the body as well as the
            // headers, and whose fault is a TimeoutError.
            assert(
                elapsed >= MAIL_ATTEMPTS * TEST_ATTEMPT_TIMEOUT_MS,
                'elapsed ' + elapsed,
            );
            assert(
                elapsed < MAIL_ATTEMPTS * TEST_ATTEMPT_TIMEOUT_MS * 4,
                'elapsed ' + elapsed,
            );
        });
    });
}

Deno.test('postmark: a vendor fault then an acceptance is'
    + ' sent in two attempts',
async () => {
    await withStub(
        answering([transient, accepted]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            const outcome = await quietly(() =>
                senderAt(origin, sleeps).postMailMessage(MESSAGE));
            assertEquals(outcome, { kind: 'sent' });
            assertStrictEquals(seen.length, 2);
            assertStrictEquals(sleeps.length, 1);
            assertBackoffs(sleeps);
            assertStrictEquals(seen[1]!.body, seen[0]!.body);
        },
    );
});

Deno.test('postmark: a fault on every attempt is'
    + ' unreachable, naming the last status',
async () => {
    await withStub(
        answering([transient, transient, transient]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            const outcome = await quietly(() =>
                senderAt(origin, sleeps).postMailMessage(MESSAGE));
            assertEquals(outcome, {
                kind: 'unreachable',
                reason: 'postmark unreachable after 3 attempts: 503',
            });
            assertStrictEquals(seen.length, MAIL_ATTEMPTS);
            assertBackoffs(sleeps);
        },
    );
});

Deno.test('postmark: throttling is retried', async () => {
    await withStub(
        answering([
            () => Response.json({
                statusCode: 429,
                name: 'rate_limit_exceeded',
                message: 'slow down',
            }, { status: 429 }),
            accepted,
        ]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            assertEquals(
                await senderAt(origin, sleeps).postMailMessage(MESSAGE),
                { kind: 'sent' },
            );
            assertStrictEquals(seen.length, 2);
        },
    );
});

// A redirect followed would carry the key to wherever the
// answer pointed. It is a refusal, and nothing follows it.
Deno.test('postmark: a redirect is refused, never followed',
async () => {
    await withStub(
        answering([
            () => new Response(null, {
                status: 307,
                headers: { location: '/elsewhere' },
            }),
            accepted,
        ]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            const outcome = await senderAt(origin, sleeps)
                .postMailMessage(MESSAGE);
            assertEquals(outcome, {
                kind: 'refused',
                reason: 'postmark refused the message: 307'
                    + ' on attempt 1 of 3',
            });
            assertStrictEquals(seen.length, 1);
        },
    );
});

// Nothing listens on the port: every attempt fails to
// connect, and the reason names the fault's kind alone.
Deno.test('a vendor no connection reaches is unreachable after'
    + ' every attempt',
async () => {
    const server = Deno.serve({
        hostname: '127.0.0.1', port: 0, onListen: () => {},
    }, () => new Response(null));
    const origin = 'http://127.0.0.1:' + server.addr.port;
    await server.shutdown();
    const sleeps: number[] = [];
    const outcome = await quietly(() =>
        senderAt(origin, sleeps).postMailMessage(MESSAGE));
    assertStrictEquals(outcome.kind, 'unreachable');
    assertReasonHoldsNothing(outcome, [origin]);
    assert(
        outcome.kind === 'unreachable'
            && outcome.reason.startsWith(
                'postmark unreachable after 3 attempts: ',
            ),
        JSON.stringify(outcome),
    );
    assertStrictEquals(sleeps.length, MAIL_ATTEMPTS - 1);
});

// Any 5xx is Postmark's own fault, and is retried, not the
// 503 of its transient answer alone.
Deno.test('postmark: a 502 then an acceptance is sent in two'
    + ' attempts',
async () => {
    await withStub(
        answering([
            () => new Response(null, { status: 502 }),
            accepted,
        ]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            const outcome = await quietly(() =>
                senderAt(origin, sleeps).postMailMessage(MESSAGE));
            assertEquals(outcome, { kind: 'sent' });
            assertStrictEquals(seen.length, 2);
            assertStrictEquals(sleeps.length, 1);
            assertBackoffs(sleeps);
        },
    );
});

// Postmark answers 200 for some refusals and says so in
// ErrorCode; only ErrorCode 0 is a message taken.
for (const [what, answer] of [
    ['a nonzero ErrorCode', () => Response.json({
        ErrorCode: 406, Message: ECHO,
    })],
    ['no ErrorCode', () => Response.json({ Message: 'OK' })],
    ['a body that is no JSON', () => new Response('OK')],
] as const) {
    Deno.test('postmark: a 200 with ' + what + ' is refused',
    async () => {
        await withStub(answering([answer]), async (origin, seen) => {
            const sleeps: number[] = [];
            const outcome = await senderAt(origin, sleeps)
                .postMailMessage(MESSAGE);
            assertEquals(outcome, {
                kind: 'refused',
                reason: 'postmark refused the message: 200'
                    + ' on attempt 1 of 3',
            });
            assertReasonHoldsNothing(outcome, [ECHO]);
            assertStrictEquals(seen.length, 1);
        });
    });
}

// Postmark documents no idempotency key, and is sent no
// header it does not document.
Deno.test('postmark: no idempotency key is sent', async () => {
    await withStub(
        answering([accepted]),
        async (origin, seen) => {
            await senderAt(origin, []).postMailMessage(MESSAGE);
            assertStrictEquals(
                seen[0]!.headers.get('idempotency-key'), null,
            );
        },
    );
});
