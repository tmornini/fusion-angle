import { assertEquals, assertStrictEquals } from '@std/assert';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { mailOf } from '../api/mail.ts';
import { alwaysSent, MemoryMailSender } from '../api/mail-memory.ts';
import {
    HTTP_OK,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';
import {
    listenHttp,
    type HttpListener,
    type RequestHandler,
} from '../server/http-server.ts';
import {
    AUTH_THROTTLE_LIMIT,
    AUTH_THROTTLE_WINDOW_MS,
    createAuthThrottle,
} from '../server/throttle.ts';
import type { ClientAddressSource } from
    '../server/client-address.ts';
import { fetchDiscardingBody } from
    './fixtures/fetch-discarding-body.ts';
import { MAIL_TEST_ORIGIN } from './fixtures/mail-handler.ts';
import { TEST_COMMIT } from './fixtures/running-commit.ts';

async function withServer(
    handle: RequestHandler,
    run: (base: string) => Promise<void>,
    clientAddress: ClientAddressSource,
): Promise<void> {
    const root = await Deno.makeTempDir({
        prefix: 'fusion-throttle-',
    });
    let listener: HttpListener | undefined;
    try {
        listener = await listenHttp({
            adapter: memoryDbAdapter(),
            staticRoot: root,
            port: 0,
            host: '127.0.0.1',
            handle,
            log: () => {},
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
