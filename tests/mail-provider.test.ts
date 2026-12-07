import {
    assert,
    assertEquals,
    assertFalse,
    assertNotStrictEquals,
    assertStrictEquals,
} from '@std/assert';
import type {
    MailMessage,
    MailOutcome,
    MailSender,
} from '../api/mail.ts';
import {
    MAIL_ATTEMPT_TIMEOUT_MS,
    MAIL_ATTEMPTS,
    MAIL_BACKOFF_BASE_MS,
    MAIL_BACKOFF_CAP_MS,
    MAIL_USER_AGENT,
    MAIL_VENDOR_ENDPOINTS,
    MAIL_VENDOR_NAMES,
    type MailVendorName,
    providerMailSender,
} from '../server/mail-provider.ts';
import { captureConsole } from './fixtures/console-capture.ts';

// The provider adapter against a stub vendor on a loopback
// port: no test ever reaches a vendor. Each request is
// pinned as the vendor's documentation forms it, each
// answer mapped to an outcome with its attempts counted,
// and the key, the address, and the text kept out of every
// outcome and every console line.

const KEY = 'key-that-rides-one-header-alone';
const FROM = 'mail@fusionangle.test';
const TO = 'person@example.test';
const MESSAGE: MailMessage = {
    to: TO,
    subject: 'Set your password',
    text: 'Open https://fusionangle.test/set-password/'
        + '#ticket=live-secret to set it.',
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

// The vendor's sender aimed at the stub, at the documented
// path; each backoff it asks for is recorded, never slept.
function senderAt(
    vendor: MailVendorName,
    origin: string,
    sleeps: number[],
): MailSender {
    return providerMailSender({
        vendor,
        apiKey: KEY,
        from: FROM,
        endpoint: origin
            + new URL(MAIL_VENDOR_ENDPOINTS[vendor]).pathname,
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

// A vendor's refusal body echoes the address, as theirs do.
const ECHO = 'Invalid recipient ' + TO;

interface VendorCase {
    readonly vendor: MailVendorName;
    readonly endpoint: string;
    readonly path: string;
    readonly keyHeader: string;
    readonly keyValue: string;
    readonly body: unknown;
    readonly accepted: () => Response;
    readonly refused: () => Response;
    readonly refusedStatus: number;
    readonly transient: () => Response;
    readonly transientStatus: number;
}

const SENDGRID_BODY = {
    personalizations: [{ to: [{ email: TO }] }],
    from: { email: FROM },
    subject: MESSAGE.subject,
    content: [{ type: 'text/plain', value: MESSAGE.text }],
};

const sendgridRefusal = (): Response => Response.json(
    { errors: [{ message: ECHO, field: 'to', help: null }] },
    { status: 400 },
);

const VENDOR_CASES: readonly VendorCase[] = [
    {
        vendor: 'postmark',
        endpoint: 'https://api.postmarkapp.com/email',
        path: '/email',
        keyHeader: 'x-postmark-server-token',
        keyValue: KEY,
        body: {
            From: FROM,
            To: TO,
            Subject: MESSAGE.subject,
            TextBody: MESSAGE.text,
        },
        accepted: () => Response.json({
            To: TO,
            SubmittedAt: '2026-12-06T00:00:00Z',
            MessageID: 'b7bc2f4a-e38e-4336-af7d-e6c392c2f817',
            ErrorCode: 0,
            Message: 'OK',
        }),
        refused: () => Response.json(
            { ErrorCode: 300, Message: ECHO }, { status: 422 },
        ),
        refusedStatus: 422,
        transient: () => new Response(null, { status: 503 }),
        transientStatus: 503,
    },
    {
        vendor: 'resend',
        endpoint: 'https://api.resend.com/emails',
        path: '/emails',
        keyHeader: 'authorization',
        keyValue: 'Bearer ' + KEY,
        body: {
            from: FROM,
            to: TO,
            subject: MESSAGE.subject,
            text: MESSAGE.text,
        },
        accepted: () => Response.json({
            id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794',
        }),
        refused: () => Response.json({
            statusCode: 422, name: 'validation_error', message: ECHO,
        }, { status: 422 }),
        refusedStatus: 422,
        transient: () => Response.json({
            statusCode: 503,
            name: 'service_unavailable',
            message: 'unavailable',
        }, { status: 503 }),
        transientStatus: 503,
    },
    {
        vendor: 'sendgrid',
        endpoint: 'https://api.sendgrid.com/v3/mail/send',
        path: '/v3/mail/send',
        keyHeader: 'authorization',
        keyValue: 'Bearer ' + KEY,
        body: SENDGRID_BODY,
        accepted: () => new Response(null, { status: 202 }),
        refused: sendgridRefusal,
        refusedStatus: 400,
        transient: () => new Response(null, { status: 500 }),
        transientStatus: 500,
    },
    {
        vendor: 'sendgrid-eu',
        endpoint: 'https://api.eu.sendgrid.com/v3/mail/send',
        path: '/v3/mail/send',
        keyHeader: 'authorization',
        keyValue: 'Bearer ' + KEY,
        body: SENDGRID_BODY,
        accepted: () => new Response(null, { status: 202 }),
        refused: sendgridRefusal,
        refusedStatus: 400,
        transient: () => new Response(null, { status: 500 }),
        transientStatus: 500,
    },
];

Deno.test('the adapter knows these vendors at their endpoints',
() => {
    assertEquals(
        [...MAIL_VENDOR_NAMES],
        VENDOR_CASES.map((vendorCase) => vendorCase.vendor),
    );
    for (const vendorCase of VENDOR_CASES) {
        assertStrictEquals(
            MAIL_VENDOR_ENDPOINTS[vendorCase.vendor],
            vendorCase.endpoint,
        );
    }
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

for (const vendorCase of VENDOR_CASES) {
    const { vendor } = vendorCase;

    Deno.test(vendor + ': an accepted message is sent in one'
        + ' attempt, formed as the vendor documents it',
    async () => {
        await withStub(
            answering([vendorCase.accepted]),
            async (origin, seen) => {
                const sleeps: number[] = [];
                const outcome = await quietly(() =>
                    senderAt(vendor, origin, sleeps)
                        .postMailMessage(MESSAGE));
                assertEquals(outcome, { kind: 'sent' });
                assertStrictEquals(seen.length, 1);
                assertEquals(sleeps, []);
                const request = seen[0]!;
                assertStrictEquals(request.method, 'POST');
                assertStrictEquals(request.path, vendorCase.path);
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
                assertStrictEquals(
                    request.headers.get(vendorCase.keyHeader),
                    vendorCase.keyValue,
                );
                assertEquals(JSON.parse(request.body), vendorCase.body);
                // The key rides its one header and nothing else.
                const carriers = [...request.headers]
                    .filter(([, value]) => value.includes(KEY))
                    .map(([name]) => name);
                assertEquals(carriers, [vendorCase.keyHeader]);
                assertFalse(request.body.includes(KEY));
            },
        );
    });

    Deno.test(vendor + ': a refusal is refused in one attempt',
    async () => {
        await withStub(
            answering([vendorCase.refused]),
            async (origin, seen) => {
                const sleeps: number[] = [];
                const outcome = await quietly(() =>
                    senderAt(vendor, origin, sleeps)
                        .postMailMessage(MESSAGE));
                assertEquals(outcome, {
                    kind: 'refused',
                    reason: vendor + ' refused the message: '
                        + vendorCase.refusedStatus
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
        Deno.test(vendor + ': ' + what + ' is unreachable after'
            + ' every attempt, each aborted',
        async () => {
            await withStub(stub(), async (origin, seen) => {
                const sleeps: number[] = [];
                const started = performance.now();
                const outcome = await quietly(() => withinDeadline(
                    senderAt(vendor, origin, sleeps)
                        .postMailMessage(MESSAGE),
                ));
                const elapsed = performance.now() - started;
                assertEquals(outcome, {
                    kind: 'unreachable',
                    reason: vendor
                        + ' unreachable after 3 attempts: TimeoutError',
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
                    elapsed
                        < MAIL_ATTEMPTS * TEST_ATTEMPT_TIMEOUT_MS * 4,
                    'elapsed ' + elapsed,
                );
            });
        });
    }

    Deno.test(vendor + ': a vendor fault then an acceptance is'
        + ' sent in two attempts',
    async () => {
        await withStub(
            answering([vendorCase.transient, vendorCase.accepted]),
            async (origin, seen) => {
                const sleeps: number[] = [];
                const outcome = await quietly(() =>
                    senderAt(vendor, origin, sleeps)
                        .postMailMessage(MESSAGE));
                assertEquals(outcome, { kind: 'sent' });
                assertStrictEquals(seen.length, 2);
                assertStrictEquals(sleeps.length, 1);
                assertBackoffs(sleeps);
                assertStrictEquals(seen[1]!.body, seen[0]!.body);
            },
        );
    });

    Deno.test(vendor + ': a fault on every attempt is'
        + ' unreachable, naming the last status',
    async () => {
        await withStub(
            answering([
                vendorCase.transient,
                vendorCase.transient,
                vendorCase.transient,
            ]),
            async (origin, seen) => {
                const sleeps: number[] = [];
                const outcome = await quietly(() =>
                    senderAt(vendor, origin, sleeps)
                        .postMailMessage(MESSAGE));
                assertEquals(outcome, {
                    kind: 'unreachable',
                    reason: vendor + ' unreachable after 3 attempts: '
                        + vendorCase.transientStatus,
                });
                assertStrictEquals(seen.length, MAIL_ATTEMPTS);
                assertBackoffs(sleeps);
            },
        );
    });

    Deno.test(vendor + ': throttling is retried', async () => {
        await withStub(
            answering([
                () => Response.json({
                    statusCode: 429,
                    name: 'rate_limit_exceeded',
                    message: 'slow down',
                }, { status: 429 }),
                vendorCase.accepted,
            ]),
            async (origin, seen) => {
                const sleeps: number[] = [];
                assertEquals(
                    await senderAt(vendor, origin, sleeps)
                        .postMailMessage(MESSAGE),
                    { kind: 'sent' },
                );
                assertStrictEquals(seen.length, 2);
            },
        );
    });

    // A redirect followed would carry the key to wherever the
    // answer pointed. It is a refusal, and nothing follows it.
    Deno.test(vendor + ': a redirect is refused, never followed',
    async () => {
        await withStub(
            answering([
                () => new Response(null, {
                    status: 307,
                    headers: { location: '/elsewhere' },
                }),
                vendorCase.accepted,
            ]),
            async (origin, seen) => {
                const sleeps: number[] = [];
                const outcome = await senderAt(vendor, origin, sleeps)
                    .postMailMessage(MESSAGE);
                assertEquals(outcome, {
                    kind: 'refused',
                    reason: vendor
                        + ' refused the message: 307 on attempt 1 of 3',
                });
                assertStrictEquals(seen.length, 1);
            },
        );
    });
}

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
        senderAt('postmark', origin, sleeps).postMailMessage(MESSAGE));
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

// Any 5xx is the vendor's own fault, and is retried, not
// the 500 and 503 of the vendors' cases alone.
Deno.test('postmark: a 502 then an acceptance is sent in two'
    + ' attempts',
async () => {
    const postmark = VENDOR_CASES[0]!;
    await withStub(
        answering([
            () => new Response(null, { status: 502 }),
            postmark.accepted,
        ]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            const outcome = await quietly(() =>
                senderAt('postmark', origin, sleeps)
                    .postMailMessage(MESSAGE));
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
            const outcome = await senderAt('postmark', origin, sleeps)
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

function resendError(status: number, name: string): () => Response {
    return () => Response.json(
        { statusCode: status, name, message: ECHO }, { status },
    );
}

const resendAccepted = VENDOR_CASES[1]!.accepted;

Deno.test('resend: a concurrent idempotent request is retried'
    + ' under the same key',
async () => {
    await withStub(
        answering([
            resendError(409, 'concurrent_idempotent_requests'),
            resendAccepted,
        ]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            assertEquals(
                await senderAt('resend', origin, sleeps)
                    .postMailMessage(MESSAGE),
                { kind: 'sent' },
            );
            assertStrictEquals(seen.length, 2);
            assertStrictEquals(sleeps.length, 1);
            assertStrictEquals(
                seen[1]!.headers.get('idempotency-key'),
                seen[0]!.headers.get('idempotency-key'),
            );
        },
    );
});

Deno.test('resend: an invalid idempotent request is refused',
async () => {
    await withStub(
        answering([resendError(409, 'invalid_idempotent_request')]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            const outcome = await senderAt('resend', origin, sleeps)
                .postMailMessage(MESSAGE);
            assertEquals(outcome, {
                kind: 'refused',
                reason: 'resend refused the message: 409'
                    + ' on attempt 1 of 3',
            });
            assertStrictEquals(seen.length, 1);
        },
    );
});

// No backoff clears a spent quota: the outcome is at once.
for (const quota of ['daily_quota_exceeded', 'monthly_quota_exceeded']) {
    Deno.test('resend: ' + quota + ' is unreachable after one'
        + ' attempt',
    async () => {
        await withStub(
            answering([resendError(429, quota), resendAccepted]),
            async (origin, seen) => {
                const sleeps: number[] = [];
                const outcome = await quietly(() =>
                    senderAt('resend', origin, sleeps)
                        .postMailMessage(MESSAGE));
                assertEquals(outcome, {
                    kind: 'unreachable',
                    reason: 'resend answered 429 on attempt 1 of 3:'
                        + ' its sending quota is spent',
                });
                assertReasonHoldsNothing(outcome, [ECHO, quota]);
                assertStrictEquals(seen.length, 1);
                assertEquals(sleeps, []);
            },
        );
    });
}

// One key per message, the same on every attempt of it, so
// Resend sends a message once however often it is asked.
Deno.test('resend: every attempt of a message carries one'
    + ' idempotency key, and the next message another',
async () => {
    const fault = VENDOR_CASES[1]!.transient;
    await withStub(
        answering([fault, fault, resendAccepted, resendAccepted]),
        async (origin, seen) => {
            const sleeps: number[] = [];
            const sender = senderAt('resend', origin, sleeps);
            assertEquals(
                await sender.postMailMessage(MESSAGE),
                { kind: 'sent' },
            );
            assertEquals(
                await sender.postMailMessage(MESSAGE),
                { kind: 'sent' },
            );
            assertStrictEquals(seen.length, 4);
            const keys = seen.map((request) =>
                request.headers.get('idempotency-key'));
            const first = keys[0];
            assert(
                typeof first === 'string'
                    && first.length >= 1 && first.length <= 256,
                'an idempotency key of ' + first,
            );
            assertStrictEquals(keys[1], first);
            assertStrictEquals(keys[2], first);
            assertNotStrictEquals(keys[3], first);
            assertFalse(first.includes(KEY));
        },
    );
});

// Only Resend offers idempotency; no other vendor is sent a
// header it does not document.
for (const vendor of ['postmark', 'sendgrid', 'sendgrid-eu'] as const) {
    Deno.test(vendor + ': no idempotency key is sent', async () => {
        const vendorCase = VENDOR_CASES.find((each) =>
            each.vendor === vendor)!;
        await withStub(
            answering([vendorCase.accepted]),
            async (origin, seen) => {
                await senderAt(vendor, origin, [])
                    .postMailMessage(MESSAGE);
                assertStrictEquals(
                    seen[0]!.headers.get('idempotency-key'), null,
                );
            },
        );
    });
}
