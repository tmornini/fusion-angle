import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import { memoryDbAdapter } from '../api/db-memory.ts';
import type { DbAdapter } from '../api/db.ts';
import { mailOf } from '../api/mail.ts';
import { alwaysSent, MemoryMailSender } from '../api/mail-memory.ts';
import {
    HTTP_ACCEPTED,
    HTTP_BAD_REQUEST,
    HTTP_INTERNAL_ERROR,
    HTTP_METHOD_NOT_ALLOWED,
    HTTP_NOT_IMPLEMENTED,
    HTTP_OK,
    HTTP_PAYLOAD_TOO_LARGE,
    HTTP_SERVICE_UNAVAILABLE,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { MS_PER_DAY } from '../shared/types.ts';
import {
    AUTHENTICATION_BODY_MAX_BYTES,
    listenHttp,
    type HttpListener,
    type RequestHandler,
    type RequestLog,
} from '../server/http-server.ts';
import {
    AUTH_THROTTLE_LIMIT,
    AUTH_THROTTLE_WINDOW_MS,
    createAuthThrottle,
    SIGN_UP_CLIENT_LIMIT,
    SIGN_UP_SITE_LIMIT,
    signUpLimitsOf,
    type SignUpLimits,
} from '../server/throttle.ts';
import type {
    ClientAddressSource,
    ClientNetwork,
} from '../server/client-address.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { rawExchange } from './fixtures/raw-request.ts';
import { withinDeadline } from './fixtures/notification-stream.ts';
import { fetchDiscardingBody } from
    './fixtures/fetch-discarding-body.ts';
import { MAIL_TEST_ORIGIN } from './fixtures/mail-handler.ts';
import { TEST_COMMIT } from './fixtures/running-commit.ts';

// A listener over `adapter` with the test's mail, answering
// through `handle`, or, with none, the API's own handler, and
// writing its records to `log`.
async function withListener(
    adapter: DbAdapter,
    handle: RequestHandler | undefined,
    run: (base: string) => Promise<void>,
    clientAddress: ClientAddressSource,
    log: RequestLog,
): Promise<void> {
    const root = await Deno.makeTempDir({
        prefix: 'fusion-throttle-',
    });
    let listener: HttpListener | undefined;
    try {
        listener = await listenHttp({
            adapter,
            staticRoot: root,
            port: 0,
            host: '127.0.0.1',
            ...(handle === undefined ? {} : { handle }),
            log,
            commit: TEST_COMMIT,
            mail: mailOf(
                new MemoryMailSender(alwaysSent),
                MAIL_TEST_ORIGIN,
                Date.now,
            ),
            clientAddress,
        });
        await run(
            'http://127.0.0.1:' + String(listener.port),
        );
    } finally {
        if (listener !== undefined) await listener.close();
        await Deno.remove(root, { recursive: true });
    }
}

function withServer(
    handle: RequestHandler,
    run: (base: string) => Promise<void>,
    clientAddress: ClientAddressSource,
): Promise<void> {
    return withListener(
        memoryDbAdapter(), handle, run, clientAddress, () => {},
    );
}

// fetch's own URL parsing normalizes a dot-segment out of
// `path` client-side, so the literal string never reaches
// the wire — but that no longer matters either way:
// server/http-server.ts:466-467 unconditionally re-parses
// `request.url` through `new URL(...)`, which normalizes
// it again server-side regardless of transport. Measured
// directly (raw socket vs. fetch, same listener): the
// server-observed path was identical both ways. So the
// throttle-keying this test proves is unchanged by
// dropping the raw socket.
function postRaw(
    base: string,
    path: string,
): Promise<number> {
    return fetchDiscardingBody(base + path, {
        method: 'POST',
    }).then((res) => res.status);
}

Deno.test('sixth authorize in a minute is 429', async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('ok', { status: 200 });
    };
    await withServer(handle, async (base) => {
        const url = base + '/api/authentication/authorize';
        for (let i = 0; i < 5; i++) {
            const res = await fetchDiscardingBody(url, { method: 'POST' });
            assertStrictEquals(res.status, 200);
        }
        const sixth = await fetchDiscardingBody(url, { method: 'POST' });
        assertStrictEquals(sixth.status, HTTP_TOO_MANY_REQUESTS);
        assertStrictEquals(handled, 5);
    }, 'socket');
});

// One limit per client address across every sign-in door:
// forgot password spends what authorize left.
Deno.test('forgot password shares the authorize limit',
async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('ok', { status: 200 });
    };
    await withServer(handle, async (base) => {
        const authorize = base + '/api/authentication/authorize';
        const forgot = base
            + '/api/authentication/password-tickets/';
        for (let i = 0; i < 4; i++) {
            const res = await fetchDiscardingBody(authorize, {
                method: 'POST',
            });
            assertStrictEquals(res.status, 200);
        }
        const fifth = await fetchDiscardingBody(forgot, {
            method: 'POST',
        });
        assertStrictEquals(fifth.status, 200);
        const sixth = await fetchDiscardingBody(forgot, {
            method: 'POST',
        });
        assertStrictEquals(sixth.status, HTTP_TOO_MANY_REQUESTS);
        assertStrictEquals(handled, 5);
    }, 'socket');
});

// The limit keys on the path and the client address, never
// on the body's method: a link's token is tried no oftener
// than a password, and the two spend one budget.
Deno.test('set-password shares the authorize limit',
async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('ok', { status: 200 });
    };
    await withServer(handle, async (base) => {
        const url = base + '/api/authentication/authorize';
        const post = (method: string): Promise<Response> =>
            fetchDiscardingBody(url, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                },
                body: JSON.stringify({ method }),
            });
        for (let i = 0; i < 2; i++) {
            const res = await post('password');
            assertStrictEquals(res.status, 200);
        }
        for (let i = 0; i < 3; i++) {
            const res = await post('set-password');
            assertStrictEquals(res.status, 200);
        }
        for (const method of ['set-password', 'password']) {
            const res = await post(method);
            assertStrictEquals(res.status, HTTP_TOO_MANY_REQUESTS);
        }
        assertStrictEquals(handled, 5);
    }, 'socket');
});

Deno.test('six set-password posts: the sixth is 429',
async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('ok', { status: 200 });
    };
    await withServer(handle, async (base) => {
        const url = base + '/api/authentication/authorize';
        const post = (): Promise<Response> =>
            fetchDiscardingBody(url, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                },
                body: JSON.stringify({ method: 'set-password' }),
            });
        for (let i = 0; i < 5; i++) {
            const res = await post();
            assertStrictEquals(res.status, 200);
        }
        const sixth = await post();
        assertStrictEquals(sixth.status, HTTP_TOO_MANY_REQUESTS);
        assertStrictEquals(handled, 5);
    }, 'socket');
});

Deno.test('six refresh token grants reach the handler',
async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('ok', { status: 200 });
    };
    await withServer(handle, async (base) => {
        const url = base + '/api/authentication/token';
        const body = JSON.stringify({
            grant_type: 'refresh',
        });
        for (let i = 0; i < 6; i++) {
            const res = await fetchDiscardingBody(url, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                },
                body,
            });
            assertStrictEquals(res.status, 200);
        }
        assertStrictEquals(handled, 6);
    }, 'socket');
});

Deno.test('six token-exchange grants reach the handler',
async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('ok', { status: 200 });
    };
    await withServer(handle, async (base) => {
        const url = base + '/api/authentication/token';
        const body = JSON.stringify({
            grant_type: 'token-exchange',
        });
        for (let i = 0; i < 6; i++) {
            const res = await fetchDiscardingBody(url, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                },
                body,
            });
            assertStrictEquals(res.status, 200);
        }
        assertStrictEquals(handled, 6);
    }, 'socket');
});

Deno.test('sixth non-refresh token grant in a minute is 429',
async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('ok', { status: 200 });
    };
    await withServer(handle, async (base) => {
        const url = base + '/api/authentication/token';
        const body = JSON.stringify({
            grant_type: 'client_credentials',
        });
        for (let i = 0; i < 5; i++) {
            const res = await fetchDiscardingBody(url, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                },
                body,
            });
            assertStrictEquals(res.status, 200);
        }
        const sixth = await fetchDiscardingBody(url, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
            },
            body,
        });
        assertStrictEquals(sixth.status, HTTP_TOO_MANY_REQUESTS);
        assertStrictEquals(handled, 5);
    }, 'socket');
});

Deno.test('sixth authorize with a trailing slash is 429',
async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('ok', { status: 200 });
    };
    await withServer(handle, async (base) => {
        const url = base + '/api/authentication/authorize/';
        for (let i = 0; i < 5; i++) {
            const res = await fetchDiscardingBody(url, { method: 'POST' });
            assertStrictEquals(res.status, 200);
        }
        const sixth = await fetchDiscardingBody(url, { method: 'POST' });
        assertStrictEquals(sixth.status, HTTP_TOO_MANY_REQUESTS);
        assertStrictEquals(handled, 5);
    }, 'socket');
});

Deno.test('sixth dot-segment authorize is 429', async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response('ok', { status: 200 });
    };
    await withServer(handle, async (base) => {
        const path = '/api/authentication/./authorize';
        for (let i = 0; i < 5; i++) {
            const status = await postRaw(base, path);
            assertStrictEquals(status, 200);
        }
        const sixth = await postRaw(base, path);
        assertStrictEquals(sixth, HTTP_TOO_MANY_REQUESTS);
        assertStrictEquals(handled, 5);
    }, 'socket');
});

Deno.test('injected clock expires the 60s throttle window',
() => {
    let now = 1_000_000;
    const throttle = createAuthThrottle(() => now);
    const client = '127.0.0.1';
    for (let i = 0; i < 5; i++) {
        assertStrictEquals(throttle.limited(client), false);
    }
    assertStrictEquals(throttle.limited(client), true);
    now += 60_000;
    assertStrictEquals(throttle.limited(client), false);
});

// The throttle's own clock, which a test moves, from a
// moment that is no edge case.
const CREATED_AT = 1_000_000;
const WINDOW = AUTH_THROTTLE_WINDOW_MS;
const HALF_WINDOW = WINDOW / 2;

// What `limited` answers `client`, asked `count` times.
function answers(
    throttle: ReturnType<typeof createAuthThrottle>,
    client: string,
    count: number,
): boolean[] {
    return Array.from({ length: count }, () => throttle.limited(client));
}

// The table is read by its size alone: a client whose window
// has passed holds no entry, so a day of distinct addresses
// costs no more than one window of them.
Deno.test('the table forgets a client once its window has passed',
() => {
    let now = CREATED_AT;
    const throttle = createAuthThrottle(() => now);
    throttle.limited('203.0.113.1');
    throttle.limited('203.0.113.2');
    assertStrictEquals(throttle.size, 2);
    now += WINDOW;
    throttle.limited('203.0.113.3');
    assertStrictEquals(throttle.size, 1);
});

// A sweep for others drops no hit the window still counts:
// a client at its limit stays there, and one with a hit that
// has passed keeps the four that have not.
Deno.test('a sweep leaves a client its hits inside the window',
() => {
    let now = CREATED_AT;
    const throttle = createAuthThrottle(() => now);
    now += 1;
    throttle.limited('203.0.113.9');
    now += HALF_WINDOW;
    assertEquals(
        answers(throttle, '203.0.113.9', AUTH_THROTTLE_LIMIT - 1),
        [false, false, false, false],
    );
    assertEquals(
        answers(throttle, '203.0.113.7', AUTH_THROTTLE_LIMIT + 1),
        [false, false, false, false, false, true],
    );
    now = CREATED_AT + WINDOW + 1;
    throttle.limited('198.51.100.1');
    assertEquals(answers(throttle, '203.0.113.7', 1), [true]);
    assertEquals(
        answers(throttle, '203.0.113.9', 2), [false, true],
    );
});

// One sweep a window: a hit that passes between two sweeps
// stays in the table until the next, so no request walks
// the whole table but the first a window after the last
// sweep.
Deno.test('the table is swept at most once a window', () => {
    let now = CREATED_AT;
    const throttle = createAuthThrottle(() => now);
    now = CREATED_AT + HALF_WINDOW;
    throttle.limited('203.0.113.1');
    now = CREATED_AT + WINDOW;
    throttle.limited('203.0.113.2');
    assertStrictEquals(throttle.size, 2);
    now = CREATED_AT + WINDOW + HALF_WINDOW + 1;
    throttle.limited('203.0.113.3');
    assertStrictEquals(throttle.size, 3);
    now = CREATED_AT + 2 * WINDOW;
    throttle.limited('203.0.113.4');
    assertStrictEquals(throttle.size, 2);
});

// The statuses of POSTs to authorize, one for each set of
// headers, in order.
async function authorizeStatuses(
    base: string,
    sends: readonly Readonly<Record<string, string>>[],
): Promise<number[]> {
    const statuses: number[] = [];
    for (const headers of sends) {
        const res = await fetchDiscardingBody(
            base + '/api/authentication/authorize',
            { method: 'POST', headers },
        );
        statuses.push(res.status);
    }
    return statuses;
}

function times<T>(count: number, value: T): T[] {
    return Array.from({ length: count }, () => value);
}

const CF = 'cf-connecting-ip';
const answersOk: RequestHandler = async () =>
    new Response('ok', { status: HTTP_OK });

// Each IPv4 address is a client, and so is each IPv6 /64:
// another address in it shares its count, and the next /64
// has its own.
Deno.test('two header addresses count apart, and one /64 together',
async () => {
    await withServer(answersOk, async (base) => {
        assertEquals(
            await authorizeStatuses(base, [
                ...times(5, { [CF]: '203.0.113.10' }),
                { [CF]: '203.0.113.20' },
                { [CF]: '203.0.113.10' },
            ]),
            [...times(6, HTTP_OK), HTTP_TOO_MANY_REQUESTS],
        );
        assertEquals(
            await authorizeStatuses(base, [
                ...times(5, { [CF]: '2001:db8:1:2::9' }),
                { [CF]: '2001:db8:1:2:ffff::1' },
                { [CF]: '2001:db8:1:3::9' },
            ]),
            [...times(5, HTTP_OK), HTTP_TOO_MANY_REQUESTS, HTTP_OK],
        );
    }, 'header');
});

// Headers a client may write, each naming another address
// every time. Under the header the edge's one counts; under
// the socket the edge's header is one of them.
function forged(n: number): Record<string, string> {
    const address = '198.51.100.' + String(n + 1);
    return {
        'x-forwarded-for': address,
        'forwarded': 'for=' + address,
        'true-client-ip': address,
        'x-real-ip': address,
    };
}

Deno.test('forged forwarding headers change no count', async () => {
    const sends = (edge: (n: number) => Record<string, string>) =>
        Array.from({ length: 6 }, (_, n) => ({
            ...forged(n), ...edge(n),
        }));
    const counted = [...times(5, HTTP_OK), HTTP_TOO_MANY_REQUESTS];
    await withServer(answersOk, async (base) => {
        assertEquals(
            await authorizeStatuses(
                base, sends(() => ({ [CF]: '203.0.113.10' })),
            ),
            counted,
        );
    }, 'header');
    await withServer(answersOk, async (base) => {
        assertEquals(
            await authorizeStatuses(
                base,
                sends((n) => ({ [CF]: '203.0.113.' + String(n + 1) })),
            ),
            counted,
        );
    }, 'socket');
});

// Absent, empty, or no address: each is the one unnamed
// client, so hiding the address gains no fresh count, and
// headers a client writes in its place name no other.
Deno.test('a request with no header shares one count', async () => {
    const edges: readonly Readonly<Record<string, string>>[] = [
        {},
        { [CF]: '' },
        { [CF]: 'nonsense' },
        { [CF]: '203.0.113.10, 203.0.113.20' },
        { [CF]: '203.0.113.10:443' },
        {},
        { [CF]: '203.0.113.10' },
    ];
    await withServer(answersOk, async (base) => {
        assertEquals(
            await authorizeStatuses(
                base,
                edges.map((edge, n) => ({ ...forged(n), ...edge })),
            ),
            [...times(5, HTTP_OK), HTTP_TOO_MANY_REQUESTS, HTTP_OK],
        );
    }, 'header');
});

// Sign-up's own path, as the API routes it.
const SIGN_UPS = '/api/authentication/sign-ups/';
const MINUTE = AUTH_THROTTLE_WINDOW_MS;

// Sign-up spends what the sign-in throttle has: one limit a
// minute per client across every door that takes no bearer.
Deno.test('sign-up shares the authorize limit', async () => {
    let handled = 0;
    const handle: RequestHandler = async () => {
        handled += 1;
        return new Response(null, { status: HTTP_ACCEPTED });
    };
    await withClock(() => withServer(handle, async (base) => {
        for (let i = 0; i < AUTH_THROTTLE_LIMIT; i++) {
            const res = await fetchDiscardingBody(base + SIGN_UPS, {
                method: 'POST',
            });
            assertStrictEquals(res.status, HTTP_ACCEPTED);
        }
        const sixth = await fetchDiscardingBody(
            base + '/api/authentication/authorize',
            { method: 'POST' },
        );
        assertStrictEquals(sixth.status, HTTP_TOO_MANY_REQUESTS);
        assertStrictEquals(handled, AUTH_THROTTLE_LIMIT);
    }, 'socket'));
});

// A clock the test moves.
type Clock = { advance(ms: number): void };

// Date.now as a clock the test moves, from CREATED_AT, set
// before the listener starts so its throttle and sign-up's
// limits read it, and restored after.
async function withClock(
    run: (clock: Clock) => Promise<void>,
): Promise<void> {
    const wallClock = Date.now;
    let at = CREATED_AT;
    Date.now = () => at;
    try {
        await run({ advance: (ms) => { at += ms; } });
    } finally {
        Date.now = wallClock;
    }
}

// The statuses of one request to `path` for each init, in
// order, a POST unless it names a method. The clock moves a
// minute before every five, so the sign-in throttle never
// answers in place of the day's limits.
async function statusesOf(
    base: string,
    clock: Clock,
    path: string,
    inits: readonly RequestInit[],
): Promise<number[]> {
    const statuses: number[] = [];
    for (const [n, init] of inits.entries()) {
        if (n % AUTH_THROTTLE_LIMIT === 0) clock.advance(MINUTE);
        const res = await fetchDiscardingBody(base + path, {
            method: 'POST', ...init,
        });
        statuses.push(res.status);
    }
    return statuses;
}

// A handler that answers every request 202, as sign-up's
// door does, and counts what reached it.
function acceptingHandler(): {
    readonly handle: RequestHandler;
    handled(): number;
} {
    let handled = 0;
    return {
        handle: async () => {
            handled += 1;
            return new Response(null, { status: HTTP_ACCEPTED });
        },
        handled: () => handled,
    };
}

// What `limits` answers `client` for `count` reservations.
function reserved(
    limits: SignUpLimits,
    client: ClientNetwork,
    count: number,
): boolean[] {
    return Array.from(
        { length: count }, () => limits.reserve(client),
    );
}

const IPV4_CLIENT: ClientNetwork = {
    network: '203.0.113.7', site: '203.0.113.7',
};

Deno.test('the eleventh sign-up in a day is 429', async () => {
    let at = CREATED_AT;
    const limits = signUpLimitsOf(() => at);
    assertEquals(
        reserved(limits, IPV4_CLIENT, SIGN_UP_CLIENT_LIMIT + 1),
        [...times(SIGN_UP_CLIENT_LIMIT, true), false],
    );
    // A place given back is free again, and only one.
    limits.giveBack(IPV4_CLIENT);
    assertEquals(reserved(limits, IPV4_CLIENT, 2), [true, false]);
    // An ask counts for a day, its last millisecond too.
    at += MS_PER_DAY;
    assertEquals(reserved(limits, IPV4_CLIENT, 1), [false]);
    at += 1;
    assertEquals(reserved(limits, IPV4_CLIENT, 1), [true]);

    const door = acceptingHandler();
    await withClock(async (clock) => {
        await withServer(door.handle, async (base) => {
            assertEquals(
                await statusesOf(
                    base, clock, SIGN_UPS,
                    times(SIGN_UP_CLIENT_LIMIT + 1, {}),
                ),
                [
                    ...times(SIGN_UP_CLIENT_LIMIT, HTTP_ACCEPTED),
                    HTTP_TOO_MANY_REQUESTS,
                ],
            );
            assertStrictEquals(door.handled(), SIGN_UP_CLIENT_LIMIT);
            const signIn = await fetchDiscardingBody(
                base + '/api/authentication/authorize',
                { method: 'POST' },
            );
            assertStrictEquals(signIn.status, HTTP_ACCEPTED);
            assertStrictEquals(
                door.handled(), SIGN_UP_CLIENT_LIMIT + 1,
            );
        }, 'socket');
    });
});

// The day's 429 and the sign-in throttle's say the same, so
// a caller cannot tell which limit it met.
// The day's 429 and the sign-in throttle's say the same, so
// a caller cannot tell which limit it met; the listener's
// record of each says which, and, where the caller's address
// could not be read, that it was counted as unnamed. A
// caller the socket names is counted under no other name.
Deno.test('the day\'s 429 is the sign-in throttle\'s own',
async () => {
    // Status, every header but the date, and the body.
    const formOf = async (res: Response) => ({
        status: res.status,
        headers: [...res.headers].filter(([name]) => name !== 'date'),
        body: await res.text(),
    });
    // What a record says of a refusal.
    const refusalOf = (record: Record<string, unknown> | undefined) => ({
        status: record?.['status'],
        limit: record?.['limit'],
        countedAs: record?.['counted-as'],
    });
    const readings: readonly [ClientAddressSource, string | undefined][] =
        [['socket', undefined], ['header', 'unnamed']];
    for (const [clientAddress, countedAs] of readings) {
        const door = acceptingHandler();
        const records: Record<string, unknown>[] = [];
        const log: RequestLog = (fields) => {
            records.push(fields);
        };
        await withClock(async (clock) => {
            await withListener(memoryDbAdapter(), door.handle,
            async (base) => {
                await statusesOf(
                    base, clock, SIGN_UPS,
                    times(SIGN_UP_CLIENT_LIMIT, {}),
                );
                clock.advance(MINUTE);
                const day = await fetch(base + SIGN_UPS, {
                    method: 'POST',
                });
                const dayRecord = records.at(-1);
                for (let i = 0; i < AUTH_THROTTLE_LIMIT - 1; i++) {
                    await fetchDiscardingBody(
                        base + '/api/authentication/authorize',
                        { method: 'POST' },
                    );
                }
                const minute = await fetch(
                    base + '/api/authentication/authorize',
                    { method: 'POST' },
                );
                const minuteRecord = records.at(-1);
                const dayForm = await formOf(day);
                assertStrictEquals(
                    dayForm.status, HTTP_TOO_MANY_REQUESTS,
                );
                assertEquals(dayForm, await formOf(minute));
                assertEquals(
                    [refusalOf(dayRecord), refusalOf(minuteRecord)],
                    [
                        {
                            status: HTTP_TOO_MANY_REQUESTS,
                            limit: 'day',
                            countedAs,
                        },
                        {
                            status: HTTP_TOO_MANY_REQUESTS,
                            limit: 'minute',
                            countedAs,
                        },
                    ],
                    clientAddress,
                );
            }, clientAddress, log);
        });
    }
});

const CF_HEADER = 'cf-connecting-ip';

// A POST's init from the client the edge names.
function fromAddress(address: string): RequestInit {
    return { headers: { [CF_HEADER]: address } };
}

// Three /64s of one /48 spend its thirty; a fourth /64 of
// it is refused, and a /64 of another /48 is not.
Deno.test('a /48 has thirty', async () => {
    const door = acceptingHandler();
    const networks = ['2001:db8:1:1::1', '2001:db8:1:2::1',
        '2001:db8:1:3::1'];
    assertStrictEquals(
        networks.length * SIGN_UP_CLIENT_LIMIT, SIGN_UP_SITE_LIMIT,
    );
    await withClock(async (clock) => {
        await withServer(door.handle, async (base) => {
            assertEquals(
                await statusesOf(
                    base, clock, SIGN_UPS,
                    networks.flatMap((address) => times(
                        SIGN_UP_CLIENT_LIMIT, fromAddress(address),
                    )),
                ),
                times(SIGN_UP_SITE_LIMIT, HTTP_ACCEPTED),
            );
            assertEquals(
                await statusesOf(base, clock, SIGN_UPS, [
                    fromAddress('2001:db8:1:4::1'),
                    fromAddress('2001:db8:2:1::1'),
                ]),
                [HTTP_TOO_MANY_REQUESTS, HTTP_ACCEPTED],
            );
            assertStrictEquals(
                door.handled(), SIGN_UP_SITE_LIMIT + 1,
            );
        }, 'header');
    });
    // A place given back is the site's too.
    const limits = signUpLimitsOf(() => CREATED_AT);
    const site = '2001:db8:1::/48';
    const networkOf = (n: number): ClientNetwork => ({
        network: '2001:db8:1:' + String(n) + '::/64', site,
    });
    for (let n = 0; n < networks.length; n++) {
        assertEquals(
            reserved(limits, networkOf(n), SIGN_UP_CLIENT_LIMIT),
            times(SIGN_UP_CLIENT_LIMIT, true),
        );
    }
    const fourth = networkOf(networks.length);
    assertEquals(reserved(limits, fourth, 1), [false]);
    limits.giveBack(networkOf(0));
    assertEquals(reserved(limits, fourth, 2), [true, false]);
});

// The header a stub handler answers with, standing in for
// the door's own refusals.
const ANSWER = 'answer-status';

// A refusal spends nothing of the client's ten: the door's
// 400, its 429 for an address, its 503 for the total, the
// listener's 413, and a 405. A refused ask never reaches the
// handler.
Deno.test('only an ask that was answered 202 is counted',
async () => {
    let handled = 0;
    const handle: RequestHandler = async (_adapter, request) => {
        handled += 1;
        return new Response(null, {
            status: Number(request.headers.get(ANSWER)),
        });
    };
    const answered = (status: number): RequestInit => ({
        headers: { [ANSWER]: String(status) },
    });
    const refusals = [
        HTTP_BAD_REQUEST,
        HTTP_TOO_MANY_REQUESTS,
        HTTP_SERVICE_UNAVAILABLE,
        HTTP_METHOD_NOT_ALLOWED,
    ];
    await withClock(async (clock) => {
        await withServer(handle, async (base) => {
            assertEquals(
                await statusesOf(base, clock, SIGN_UPS, [
                    ...refusals.map(answered),
                    {
                        ...answered(HTTP_ACCEPTED),
                        body: 'x'.repeat(
                            AUTHENTICATION_BODY_MAX_BYTES + 1,
                        ),
                    },
                ]),
                [...refusals, HTTP_PAYLOAD_TOO_LARGE],
            );
            assertStrictEquals(handled, refusals.length);
            assertEquals(
                await statusesOf(base, clock, SIGN_UPS, [
                    ...times(
                        SIGN_UP_CLIENT_LIMIT, answered(HTTP_ACCEPTED),
                    ),
                    answered(HTTP_BAD_REQUEST),
                ]),
                [
                    ...times(SIGN_UP_CLIENT_LIMIT, HTTP_ACCEPTED),
                    HTTP_TOO_MANY_REQUESTS,
                ],
            );
            assertStrictEquals(
                handled, refusals.length + SIGN_UP_CLIENT_LIMIT,
            );
        }, 'socket');
    });
});

// Only a POST asks for sign-up: any other verb spends none of
// the client's ten, and is answered by the API once they are
// spent.
Deno.test('a GET does not count as a sign-up', async () => {
    const door = acceptingHandler();
    const otherVerbs = ['GET', 'PUT', 'DELETE', 'PATCH'];
    await withClock(async (clock) => {
        await withServer(door.handle, async (base) => {
            const others = otherVerbs.flatMap((method) =>
                times(SIGN_UP_CLIENT_LIMIT, { method }));
            assertEquals(
                await statusesOf(base, clock, SIGN_UPS, [
                    ...others, ...times(SIGN_UP_CLIENT_LIMIT, {}),
                ]),
                times(
                    others.length + SIGN_UP_CLIENT_LIMIT,
                    HTTP_ACCEPTED,
                ),
            );
            assertEquals(
                await statusesOf(base, clock, SIGN_UPS, [
                    {}, ...otherVerbs.map((method) => ({ method })),
                ]),
                [
                    HTTP_TOO_MANY_REQUESTS,
                    ...times(otherVerbs.length, HTTP_ACCEPTED),
                ],
            );
        }, 'socket');
    });
});

// Spellings of sign-up's path, each with what the API's
// router makes of it: the door, or not. The listener counts
// each by the URL it hands the API, so what reaches the door
// is counted and what is counted reached it.
const DOOR_SPELLINGS = [
    SIGN_UPS,
    SIGN_UPS + '?x=1',
    '/api/authentication/./sign-ups/',
    '/api/authentication/x/../sign-ups/',
    '/api//authentication/sign-ups/',
];
const OTHER_SPELLINGS = [
    '/api/authentication/sign-ups',
    '/api/authentication/Sign-Ups/',
    '/api/Authentication/sign-ups/',
    '/api/authentication/sign%2Dups/',
    '/api/authentication/sign-ups%2F',
    '/api/authentication//sign-ups/',
    '/api/authentication/sign-ups//',
    '/api//x/authentication/sign-ups/',
    '/api//127.0.0.1/authentication/sign-ups/',
    '/api/\\x/authentication/sign-ups/',
];

// A sign-up ask the door takes, for an address of its own,
// so no address's three binds.
function signUpAsk(): RequestInit {
    return {
        headers: {
            'content-type': 'application/json',
            'operation-id': generateIdentifier(),
        },
        body: JSON.stringify({
            email: 'ann+' + generateIdentifier() + '@example.com',
        }),
    };
}

Deno.test('a spelling of the path counts as the door takes it',
async () => {
    const spelled = async (path: string, door: boolean) => {
        const adapter = memoryDbAdapter();
        await adapter.postSchemaCreation();
        await withClock(async (clock) => {
            await withListener(adapter, undefined, async (base) => {
                const ask = (at: string, count: number) =>
                    statusesOf(
                        base, clock, at,
                        Array.from({ length: count }, signUpAsk),
                    );
                const spare = SIGN_UP_CLIENT_LIMIT - 1;
                assertEquals(
                    await ask(SIGN_UPS, spare),
                    times(spare, HTTP_ACCEPTED),
                    path,
                );
                const [first] = await ask(path, 1);
                assertStrictEquals(
                    first === HTTP_ACCEPTED, door, path,
                );
                if (!door) {
                    assertEquals(
                        await ask(SIGN_UPS, 1), [HTTP_ACCEPTED], path,
                    );
                }
                assertEquals(
                    await ask(SIGN_UPS, 1),
                    [HTTP_TOO_MANY_REQUESTS],
                    path,
                );
                assertEquals(
                    await ask(path, 1),
                    [door ? HTTP_TOO_MANY_REQUESTS : first],
                    path,
                );
            }, 'socket', () => {});
        });
    };
    const { calls, result } = await captureConsole('info', () =>
        captureConsole('warn', async () => {
            for (const path of DOOR_SPELLINGS) {
                await spelled(path, true);
            }
            for (const path of OTHER_SPELLINGS) {
                await spelled(path, false);
            }
        }));
    // One line of the door's work for every ask it answered,
    // and a bearer's absence the only other thing said.
    assertStrictEquals(
        calls.length,
        (DOOR_SPELLINGS.length + OTHER_SPELLINGS.length)
            * SIGN_UP_CLIENT_LIMIT,
    );
    assert(result.calls.every(
        ([message]) => message === 'authentication failed',
    ));
});

// What a held handler is told to do by the header HOLD: wait
// until the test releases it.
const HOLD = 'hold';
// What ANSWER names for a handler that throws.
const THROWS = 'throw';

// A handler that answers each request the status its ANSWER
// header names, or throws where it names THROWS; one that
// carries HOLD waits first until `release`. `nextEntry`
// settles when it next takes a request.
function heldHandler(): {
    readonly handle: RequestHandler;
    release(): void;
    nextEntry(): Promise<void>;
} {
    const gate = Promise.withResolvers<void>();
    let entry = Promise.withResolvers<void>();
    return {
        handle: async (_adapter, request) => {
            entry.resolve();
            entry = Promise.withResolvers<void>();
            if (request.headers.has(HOLD)) await gate.promise;
            const answer = request.headers.get(ANSWER);
            if (answer === THROWS) throw new Error('the handler threw');
            return new Response(null, { status: Number(answer) });
        },
        release: () => gate.resolve(),
        nextEntry: () => entry.promise,
    };
}

// A listener over a held handler, released however `run`
// ends, so no held request outlives the test.
function withHeld(
    run: (
        base: string,
        door: ReturnType<typeof heldHandler>,
    ) => Promise<void>,
): Promise<void> {
    const door = heldHandler();
    return withServer(door.handle, async (base) => {
        try {
            await run(base, door);
        } finally {
            door.release();
        }
    }, 'header');
}

// A sign-up ask the handler answers `answer`, held until
// released where `held`, from the edge's `address`.
function askOf(
    answer: number | typeof THROWS,
    held: boolean,
    address: string,
): RequestInit {
    return {
        headers: {
            [ANSWER]: String(answer),
            [CF_HEADER]: address,
            ...(held ? { [HOLD]: 'yes' } : {}),
        },
    };
}

// One ask sent: whether the handler took it before it was
// answered, and its status once it is.
async function sent(
    base: string,
    door: ReturnType<typeof heldHandler>,
    init: RequestInit,
): Promise<{ readonly taken: boolean; readonly status: Promise<number> }> {
    const entered = door.nextEntry();
    const status = fetchDiscardingBody(base + SIGN_UPS, {
        method: 'POST', ...init,
    }).then((res) => res.status);
    const taken = await Promise.race([
        entered.then(() => true),
        status.then(() => false),
    ]);
    return { taken, status };
}

// Asks held open together never land more than the limit:
// one network's past its ten, and a /48's many /64s past its
// thirty, are refused at once, while the others are held.
Deno.test('asks in flight together never pass a limit', async () => {
    const extra = AUTH_THROTTLE_LIMIT;
    await withClock(async (clock) => {
        await withHeld(async (base, door) => {
            const asks = [];
            for (let n = 0; n < SIGN_UP_CLIENT_LIMIT + extra; n++) {
                if (n % AUTH_THROTTLE_LIMIT === 0) clock.advance(MINUTE);
                asks.push(await sent(
                    base, door, askOf(HTTP_ACCEPTED, true, '203.0.113.9'),
                ));
            }
            assertEquals(
                asks.map(({ taken }) => taken),
                [
                    ...times(SIGN_UP_CLIENT_LIMIT, true),
                    ...times(extra, false),
                ],
            );
            door.release();
            assertEquals(
                await Promise.all(asks.map(({ status }) => status)),
                [
                    ...times(SIGN_UP_CLIENT_LIMIT, HTTP_ACCEPTED),
                    ...times(extra, HTTP_TOO_MANY_REQUESTS),
                ],
            );
        });
    });
    await withClock(async (clock) => {
        await withHeld(async (base, door) => {
            clock.advance(MINUTE);
            const networks = 8;
            const asks = [];
            for (let n = 0; n < networks; n++) {
                for (let i = 0; i < AUTH_THROTTLE_LIMIT; i++) {
                    asks.push(await sent(base, door, askOf(
                        HTTP_ACCEPTED, true,
                        '2001:db8:7:' + String(n) + '::1',
                    )));
                }
            }
            const refused = networks * AUTH_THROTTLE_LIMIT
                - SIGN_UP_SITE_LIMIT;
            assertEquals(
                asks.map(({ taken }) => taken),
                [
                    ...times(SIGN_UP_SITE_LIMIT, true),
                    ...times(refused, false),
                ],
            );
            door.release();
            assertEquals(
                await Promise.all(asks.map(({ status }) => status)),
                [
                    ...times(SIGN_UP_SITE_LIMIT, HTTP_ACCEPTED),
                    ...times(refused, HTTP_TOO_MANY_REQUESTS),
                ],
            );
        });
    });
});

// A held ask holds the last of a client's ten: an ask beside
// it is refused at once. Once the held one is answered with
// anything but 202, or its handler throws, its place is free.
Deno.test('a place held for a refused ask is free again', async () => {
    const outcomes: readonly [number | typeof THROWS, number][] = [
        [HTTP_BAD_REQUEST, HTTP_BAD_REQUEST],
        [HTTP_TOO_MANY_REQUESTS, HTTP_TOO_MANY_REQUESTS],
        [HTTP_SERVICE_UNAVAILABLE, HTTP_SERVICE_UNAVAILABLE],
        [HTTP_METHOD_NOT_ALLOWED, HTTP_METHOD_NOT_ALLOWED],
        [THROWS, HTTP_INTERNAL_ERROR],
    ];
    const address = '203.0.113.9';
    for (const [answer, status] of outcomes) {
        await withClock(async (clock) => {
            await withHeld(async (base, door) => {
                const spare = SIGN_UP_CLIENT_LIMIT - 1;
                assertEquals(
                    await statusesOf(
                        base, clock, SIGN_UPS,
                        times(spare, askOf(HTTP_ACCEPTED, false, address)),
                    ),
                    times(spare, HTTP_ACCEPTED),
                );
                clock.advance(MINUTE);
                const held = await sent(
                    base, door, askOf(answer, true, address),
                );
                const beside = await sent(
                    base, door, askOf(HTTP_ACCEPTED, false, address),
                );
                assertEquals(
                    [held.taken, beside.taken], [true, false], String(answer),
                );
                assertStrictEquals(
                    await beside.status, HTTP_TOO_MANY_REQUESTS,
                );
                door.release();
                assertStrictEquals(await held.status, status);
                assertEquals(
                    await statusesOf(
                        base, clock, SIGN_UPS,
                        times(2, askOf(HTTP_ACCEPTED, false, address)),
                    ),
                    [HTTP_ACCEPTED, HTTP_TOO_MANY_REQUESTS],
                    String(answer),
                );
            });
        });
    }
});

// How long an ask beside a held one may take: far more than
// an answer that waits on nothing needs.
const BESIDE_MS = 2_000;

// An ask whose handler is slow holds its own place and no
// other ask: one from its network and one from its site are
// answered while it is held.
Deno.test('a slow ask delays no other ask', async () => {
    await withClock(async (clock) => {
        await withHeld(async (base, door) => {
            clock.advance(MINUTE);
            const held = await sent(
                base, door, askOf(HTTP_ACCEPTED, true, '2001:db8:5:1::1'),
            );
            assert(held.taken);
            for (const address of ['2001:db8:5:1::2', '2001:db8:5:2::1']) {
                const beside = fetchDiscardingBody(base + SIGN_UPS, {
                    method: 'POST',
                    ...askOf(HTTP_ACCEPTED, false, address),
                });
                const answered = await withinDeadline(
                    beside, 'an ask beside a held one', BESIDE_MS,
                );
                assertStrictEquals(answered.status, HTTP_ACCEPTED);
            }
            door.release();
            assertStrictEquals(await held.status, HTTP_ACCEPTED);
        });
    });
});

// A reservation refused by either count is counted in
// neither: a /64 past its ten spends nothing of its /48's
// thirty, and a give-back frees the site as well.
Deno.test('a refused reservation counts in neither', () => {
    const limits = signUpLimitsOf(() => CREATED_AT);
    const site = '2001:db8:9::/48';
    const networkOf = (n: number): ClientNetwork => ({
        network: '2001:db8:9:' + String(n) + '::/64', site,
    });
    reserved(limits, networkOf(0), SIGN_UP_CLIENT_LIMIT);
    assertEquals(
        reserved(limits, networkOf(0), SIGN_UP_SITE_LIMIT),
        times(SIGN_UP_SITE_LIMIT, false),
    );
    for (const n of [1, 2]) {
        assertEquals(
            reserved(limits, networkOf(n), SIGN_UP_CLIENT_LIMIT),
            times(SIGN_UP_CLIENT_LIMIT, true),
        );
    }
    assertEquals(
        reserved(limits, networkOf(3), SIGN_UP_CLIENT_LIMIT),
        times(SIGN_UP_CLIENT_LIMIT, false),
    );
    for (let i = 0; i < SIGN_UP_CLIENT_LIMIT; i++) {
        limits.giveBack(networkOf(0));
    }
    assertEquals(
        reserved(limits, networkOf(3), SIGN_UP_CLIENT_LIMIT),
        times(SIGN_UP_CLIENT_LIMIT, true),
    );
});

// A POST spelled otherwise is a method this server does not
// implement (RFC 9110 §9.1): the listener answers 501 before
// the door, so it reaches no handler, sends no mail, and
// spends nothing of the client's ten.
Deno.test('a POST in another case is no sign-up', async () => {
    const door = acceptingHandler();
    const respelled = ['post', 'Post', 'pOsT'];
    const asks = SIGN_UP_CLIENT_LIMIT + respelled.length;
    await withClock(async (clock) => {
        await withServer(door.handle, async (base) => {
            const refused: number[] = [];
            for (let n = 0; n < asks; n++) {
                const answer = await rawExchange(
                    base, respelled[n % respelled.length]!, SIGN_UPS,
                    { 'Content-Length': '0' }, new Uint8Array(),
                );
                refused.push(answer.status);
            }
            assertEquals(refused, times(asks, HTTP_NOT_IMPLEMENTED));
            assertStrictEquals(door.handled(), 0);
            assertEquals(
                await statusesOf(
                    base, clock, SIGN_UPS,
                    times(SIGN_UP_CLIENT_LIMIT + 1, {}),
                ),
                [
                    ...times(SIGN_UP_CLIENT_LIMIT, HTTP_ACCEPTED),
                    HTTP_TOO_MANY_REQUESTS,
                ],
            );
            assertStrictEquals(door.handled(), SIGN_UP_CLIENT_LIMIT);
        }, 'socket');
    });
});
