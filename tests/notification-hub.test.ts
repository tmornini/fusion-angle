import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { FakeTime } from '@std/testing/time';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import {
    type Bell,
    type BellHearer,
    BellUnavailable,
} from '../api/db.ts';
import {
    notificationHubOf,
    servedDbAdapter,
} from '../api/db-backed.ts';
import {
    memoryDbAdapter,
    servedMemoryDbAdapterOver,
} from '../api/db-memory.ts';
import {
    NotificationHub,
    notificationStreamEndOf,
    type StreamEndReason,
    type StreamOpening,
} from '../api/notification-hub.ts';
import { ACCESS_TTL_SECONDS } from
    '../api/token-lifetimes.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    HEARTBEAT_FRAME,
    OPEN_FRAME,
    RING_FRAME,
} from '../shared/notification-frames.ts';
import type { NotificationEvent } from
    '../shared/notifications.ts';
import {
    type Id,
    MS_PER_SECOND,
    nowEpochSeconds,
    SECONDS_PER_DAY,
} from '../shared/types.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    nextFrame,
    readerPastOpen,
    TEST_NOTIFICATION_LIMITS,
} from './fixtures/notification-stream.ts';
import { withPerformanceNow } from
    './fixtures/performance-now.ts';

// The hub holds every open stream of one served adapter:
// it subscribes to the bell on the first open, judges both
// caps, rings a stream an event names, coalesces, and ends
// each stream once. Every test here cancels each reader it
// opens, so both sanitizers see what a stream leaves
// behind; a test that ticks asks its fake time instead,
// which the sanitizers cannot see into.

const TONY = generateIdentifier();
const BRUCE = generateIdentifier();
const PEPPER = generateIdentifier();
const STARK = generateIdentifier();
const WAYNE = generateIdentifier();

const FULL: NotificationEvent = { kind: 'full' };

const HEARTBEAT_MS =
    TEST_NOTIFICATION_LIMITS.heartbeatSeconds * MS_PER_SECOND;
const ACCESS_TTL_MS = ACCESS_TTL_SECONDS * MS_PER_SECOND;

const RETRY_AFTER = String(
    TEST_NOTIFICATION_LIMITS.heartbeatSeconds,
);

// A subscribe the bell answers at once.
function lands(): Promise<void> {
    return Promise.resolve();
}

// A bell the test holds. It keeps the hearer the hub
// subscribes, from the moment it is asked, so a test rings
// and loses the bell itself; counts each subscribe; and
// keeps, by its subscribe's number, each release the hub
// calls. `answer` settles each subscribe: resolved, it
// lands; rejected, it is refused.
class StubBell implements Bell {
    subscribes = 0;
    readonly released: number[] = [];
    readonly #answer: () => Promise<void>;
    #hearer: BellHearer | undefined;

    constructor(answer: () => Promise<void>) {
        this.#answer = answer;
    }

    async subscribeBell(
        hearer: BellHearer,
    ): Promise<() => void> {
        this.subscribes += 1;
        const subscribe = this.subscribes;
        this.#hearer = hearer;
        await this.#answer();
        return () => {
            this.released.push(subscribe);
        };
    }

    hearer(): BellHearer {
        assert(this.#hearer !== undefined);
        return this.#hearer;
    }

    ring(event: NotificationEvent): void {
        this.hearer().ring(JSON.stringify(event));
    }
}

// A bell whose first `refusals` subscribes are refused.
function refusingBell(refusals: number): StubBell {
    let remaining = refusals;
    return new StubBell(() => {
        if (remaining === 0) {
            return Promise.resolve();
        }
        remaining -= 1;
        return Promise.reject(new BellUnavailable());
    });
}

function testHub(bell: Bell): NotificationHub {
    return new NotificationHub(TEST_NOTIFICATION_LIMITS, bell);
}

// An opening whose token has a whole access lifetime left.
function openingFor(
    identityId: Id,
    organizationId: Id | undefined,
): StreamOpening {
    return {
        identityId,
        organizationId,
        expiresAt: nowEpochSeconds() + ACCESS_TTL_SECONDS,
    };
}

function scopedTo(
    organizationIds: readonly Id[],
    identityIds: readonly Id[],
): NotificationEvent {
    return { kind: 'scoped', organizationIds, identityIds };
}

function readerOf(
    response: Response,
): ReadableStreamDefaultReader<Uint8Array> {
    assertStrictEquals(response.status, 200);
    assert(response.body !== null);
    return response.body.getReader();
}

async function assertDone(
    reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<void> {
    assertEquals(
        await reader.read(), { done: true, value: undefined },
    );
}

// Why a stream ended, or 'open' while it has not. An
// ending already settled wins the race; one still pending
// loses it to the settled stand-in.
async function endOf(
    response: Response,
): Promise<StreamEndReason | 'open'> {
    const ended = notificationStreamEndOf(response);
    assert(ended !== undefined);
    const end = await Promise.race([
        ended, Promise.resolve(undefined),
    ]);
    return end === undefined ? 'open' : end.reason;
}

// Lets every promise already settled run its reactions.
function settled(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

Deno.test(
    'an open answers the event stream and its open frame',
    async () => {
        const hub = testHub(new StubBell(lands));
        const response =
            await hub.open(openingFor(TONY, STARK));
        assertStrictEquals(response.status, 200);
        assertStrictEquals(
            response.headers.get('content-type'),
            'text/event-stream',
        );
        assertStrictEquals(
            response.headers.get('cache-control'),
            'no-store, no-transform',
        );
        const reader = readerOf(response);
        const frame = await nextFrame(reader);
        assertStrictEquals(frame, OPEN_FRAME);
        assertStrictEquals(frame, 'event: open\ndata: open\n\n');
        await reader.cancel();
    },
);

Deno.test('a ring names nothing but itself', async () => {
    const bell = new StubBell(lands);
    const hub = testHub(bell);
    const reader = await readerPastOpen(
        await hub.open(openingFor(TONY, STARK)),
    );
    // Its identity alone is what this event names of it.
    bell.ring(scopedTo([WAYNE], [TONY]));
    const frame = await nextFrame(reader);
    assertStrictEquals(frame, RING_FRAME);
    // No `id:` line, no `retry:` line, and neither id the
    // event named.
    assertEquals(
        frame.split('\n'), ['event: ring', 'data: ring', '', ''],
    );
    await reader.cancel();
});

Deno.test('two rings before a read deliver one', async () => {
    using time = new FakeTime();
    const bell = new StubBell(lands);
    const hub = testHub(bell);
    const reader = await readerPastOpen(
        await hub.open(openingFor(TONY, STARK)),
    );
    bell.ring(FULL);
    bell.ring(FULL);
    assertStrictEquals(await nextFrame(reader), RING_FRAME);
    // A second ring would be read here, ahead of the beat.
    time.tick(HEARTBEAT_MS);
    assertStrictEquals(await nextFrame(reader), HEARTBEAT_FRAME);
    await reader.cancel();
    assertStrictEquals(time.next(), false);
});

Deno.test('a ring after a held heartbeat arrives', async () => {
    using time = new FakeTime();
    const bell = new StubBell(lands);
    const hub = testHub(bell);
    const reader = await readerPastOpen(
        await hub.open(openingFor(TONY, STARK)),
    );
    bell.ring(FULL);
    // The beat finds the queue full and writes nothing.
    time.tick(HEARTBEAT_MS);
    assertStrictEquals(await nextFrame(reader), RING_FRAME);
    bell.ring(FULL);
    assertStrictEquals(await nextFrame(reader), RING_FRAME);
    await reader.cancel();
    assertStrictEquals(time.next(), false);
});

Deno.test(
    'three rings behind an unread open frame deliver one',
    async () => {
        using time = new FakeTime();
        const bell = new StubBell(lands);
        const hub = testHub(bell);
        const response =
            await hub.open(openingFor(TONY, STARK));
        bell.ring(FULL);
        bell.ring(FULL);
        bell.ring(FULL);
        const reader = await readerPastOpen(response);
        assertStrictEquals(await nextFrame(reader), RING_FRAME);
        time.tick(HEARTBEAT_MS);
        assertStrictEquals(
            await nextFrame(reader), HEARTBEAT_FRAME,
        );
        await reader.cancel();
        assertStrictEquals(time.next(), false);
    },
);

Deno.test(
    'a ring that meets a pending read arrives',
    async () => {
        const bell = new StubBell(lands);
        const hub = testHub(bell);
        const reader = await readerPastOpen(
            await hub.open(openingFor(TONY, STARK)),
        );
        const pending = nextFrame(reader);
        // The read is waiting in the stream before the
        // ring, so the ring is handed straight to it.
        await settled();
        bell.ring(FULL);
        assertStrictEquals(await pending, RING_FRAME);
        // That ring was read, so the next is no second
        // one waiting: it arrives.
        bell.ring(FULL);
        assertStrictEquals(await nextFrame(reader), RING_FRAME);
        await reader.cancel();
    },
);

Deno.test(
    'an event for another tenant rings nothing',
    async () => {
        using time = new FakeTime();
        const bell = new StubBell(lands);
        const hub = testHub(bell);
        const reader = await readerPastOpen(
            await hub.open(openingFor(TONY, STARK)),
        );
        bell.ring(scopedTo([WAYNE], [BRUCE]));
        time.tick(HEARTBEAT_MS);
        assertStrictEquals(
            await nextFrame(reader), HEARTBEAT_FRAME,
        );
        // Its organization alone is what this one names
        // of it.
        bell.ring(scopedTo([STARK], [BRUCE]));
        assertStrictEquals(await nextFrame(reader), RING_FRAME);
        await reader.cancel();
        assertStrictEquals(time.next(), false);
    },
);

Deno.test('a full event rings every stream', async () => {
    const bell = new StubBell(lands);
    const hub = testHub(bell);
    const readers = [
        await readerPastOpen(
            await hub.open(openingFor(TONY, STARK)),
        ),
        await readerPastOpen(
            await hub.open(openingFor(BRUCE, WAYNE)),
        ),
        await readerPastOpen(
            await hub.open(openingFor(PEPPER, undefined)),
        ),
    ];
    bell.ring(FULL);
    for (const reader of readers) {
        assertStrictEquals(await nextFrame(reader), RING_FRAME);
        await reader.cancel();
    }
});

Deno.test(
    'a malformed payload rings nobody and is logged',
    async () => {
        using time = new FakeTime();
        const bell = new StubBell(lands);
        const hub = testHub(bell);
        const reader = await readerPastOpen(
            await hub.open(openingFor(TONY, STARK)),
        );
        const { calls: records } = await captureConsole(
            'error',
            () => bell.hearer().ring('not json'),
        );
        assertEquals(
            records,
            [['notification payload malformed', { length: 8 }]],
        );
        // JSON, and no event: the same record, and never
        // the payload.
        const shapeless = JSON.stringify({ kind: 'scoped' });
        const { calls: more } = await captureConsole(
            'error',
            () => bell.hearer().ring(shapeless),
        );
        assertEquals(more, [[
            'notification payload malformed',
            { length: shapeless.length },
        ]]);
        time.tick(HEARTBEAT_MS);
        assertStrictEquals(
            await nextFrame(reader), HEARTBEAT_FRAME,
        );
        await reader.cancel();
        assertStrictEquals(time.next(), false);
    },
);

Deno.test(
    'the identity cap refuses the next open',
    async () => {
        const hub = testHub(new StubBell(lands));
        const first = await hub.open(openingFor(TONY, STARK));
        const second = await hub.open(openingFor(TONY, STARK));
        const third = await hub.open(openingFor(TONY, STARK));
        assertStrictEquals(third.status, 429);
        assertStrictEquals(
            third.headers.get('retry-after'), RETRY_AFTER,
        );
        assertStrictEquals(RETRY_AFTER, '20');
        assertEquals(await third.json(), {
            error: 'too many notification streams for this'
                + ' identity',
        });
        // The cap is the identity's: another still opens.
        const other = await hub.open(openingFor(BRUCE, STARK));
        for (const response of [first, second, other]) {
            await readerOf(response).cancel();
        }
    },
);

Deno.test('the process cap refuses the next open', async () => {
    const hub = testHub(new StubBell(lands));
    // Two of one identity and one of another: the cap is
    // of streams, not of identities, and the fourth is
    // refused though its own identity holds none.
    const held = [
        await hub.open(openingFor(TONY, STARK)),
        await hub.open(openingFor(TONY, STARK)),
        await hub.open(openingFor(BRUCE, WAYNE)),
    ];
    const fourth = await hub.open(openingFor(PEPPER, STARK));
    assertStrictEquals(fourth.status, 429);
    assertStrictEquals(
        fourth.headers.get('retry-after'), RETRY_AFTER,
    );
    assertEquals(await fourth.json(), {
        error: 'too many notification streams in this process',
    });
    for (const response of held) {
        await readerOf(response).cancel();
    }
});

Deno.test(
    'ten concurrent opens of one identity answer two and eight',
    async () => {
        const bell = new StubBell(lands);
        const hub = testHub(bell);
        const responses = await Promise.all(
            Array.from(
                { length: 10 },
                () => hub.open(openingFor(TONY, STARK)),
            ),
        );
        assertEquals(
            responses.map((response) => response.status).sort(),
            [200, 200, 429, 429, 429, 429, 429, 429, 429, 429],
        );
        // One attempt, shared by all ten.
        assertStrictEquals(bell.subscribes, 1);
        for (const response of responses) {
            if (response.status === 200) {
                await readerOf(response).cancel();
            }
        }
    },
);

Deno.test('refused opens hold no place', async () => {
    const bell = refusingBell(2);
    const hub = testHub(bell);
    for (const _refusal of [1, 2]) {
        const refused = await hub.open(openingFor(TONY, STARK));
        assertStrictEquals(refused.status, 503);
        assertStrictEquals(
            refused.headers.get('retry-after'), RETRY_AFTER,
        );
        assertEquals(await refused.json(), {
            error: 'notification streams are unavailable',
        });
    }
    // Both places of the identity's cap are still free,
    // and each refusal was forgotten: the third open asks
    // the bell again.
    const first = await hub.open(openingFor(TONY, STARK));
    const second = await hub.open(openingFor(TONY, STARK));
    assertStrictEquals(bell.subscribes, 3);
    await readerOf(first).cancel();
    await readerOf(second).cancel();
});

Deno.test(
    'an over-cap open while the bell is down answers 503',
    async () => {
        const landing = Promise.withResolvers<void>();
        const bell = new StubBell(() => landing.promise);
        const hub = testHub(bell);
        // Three of one identity, one over its cap, all
        // waiting on the one attempt.
        const opens = [
            hub.open(openingFor(TONY, STARK)),
            hub.open(openingFor(TONY, STARK)),
            hub.open(openingFor(TONY, STARK)),
        ];
        landing.reject(new BellUnavailable());
        const responses = await Promise.all(opens);
        assertEquals(
            responses.map((response) => response.status),
            [503, 503, 503],
        );
        assertEquals(
            responses.map(
                (response) => response.headers.get('retry-after'),
            ),
            [RETRY_AFTER, RETRY_AFTER, RETRY_AFTER],
        );
        assertStrictEquals(bell.subscribes, 1);
    },
);

Deno.test(
    'a refused attempt forgets no attempt made after it',
    async () => {
        const first = Promise.withResolvers<void>();
        const second = Promise.withResolvers<void>();
        const attempts = [first.promise, second.promise];
        const bell = new StubBell(() => {
            const attempt = attempts.shift();
            assert(attempt !== undefined);
            return attempt;
        });
        const hub = testHub(bell);
        const waiting = hub.open(openingFor(TONY, STARK));
        // The hub forgets the attempt that open waits on,
        // so the next open makes a second.
        bell.hearer().lost();
        const next = hub.open(openingFor(BRUCE, WAYNE));
        assertStrictEquals(bell.subscribes, 2);
        first.reject(new BellUnavailable());
        assertStrictEquals((await waiting).status, 503);
        // The first open forgot only what it awaited: the
        // second attempt is still the hub's when it lands.
        second.resolve();
        const reader = await readerPastOpen(await next);
        await reader.cancel();
        hub.release();
        await settled();
        assertEquals(bell.released, [2]);
    },
);

Deno.test(
    'a bell fault that is no refusal is thrown, and the next'
    + ' open subscribes',
    async () => {
        const fault = new Error('boom');
        let thrown = false;
        const bell = new StubBell(() => {
            if (thrown) {
                return Promise.resolve();
            }
            thrown = true;
            return Promise.reject(fault);
        });
        const hub = testHub(bell);
        const rejection = await assertRejects(
            () => hub.open(openingFor(TONY, STARK)),
        );
        assertStrictEquals(rejection, fault);
        // The fault went with its attempt: the next open
        // asks the bell again.
        const response = await hub.open(openingFor(TONY, STARK));
        assertStrictEquals(bell.subscribes, 2);
        await readerOf(response).cancel();
    },
);

Deno.test('a cancelled stream frees its place', async () => {
    // The monotonic clock, in the test's hands: a stream's
    // duration is what it read at its end less what it
    // read at its open.
    let nowMs = 1_000;
    await withPerformanceNow(() => nowMs, async () => {
        const hub = testHub(new StubBell(lands));
        const first = await hub.open(openingFor(TONY, STARK));
        const second = await hub.open(openingFor(TONY, STARK));
        const refused = await hub.open(openingFor(TONY, STARK));
        assertStrictEquals(refused.status, 429);
        assertStrictEquals(await endOf(first), 'open');
        nowMs += 4_321;
        await readerOf(first).cancel();
        assertEquals(
            await notificationStreamEndOf(first),
            { reason: 'client', durationMs: 4_321 },
        );
        const third = await hub.open(openingFor(TONY, STARK));
        await readerOf(second).cancel();
        await readerOf(third).cancel();
    });
});

Deno.test('the stream ends at its token expiry', async () => {
    using time = new FakeTime();
    const hub = testHub(new StubBell(lands));
    const response = await hub.open({
        identityId: TONY,
        organizationId: STARK,
        expiresAt: nowEpochSeconds() + 60,
    });
    const reader = await readerPastOpen(response);
    // `exp` is a whole second, and now is some way into
    // one: a second short of sixty the token still lives.
    time.tick(59 * MS_PER_SECOND);
    assertStrictEquals(await endOf(response), 'open');
    time.tick(MS_PER_SECOND);
    assertStrictEquals(await endOf(response), 'expired');
    // The first beat was written, and the stream closed
    // behind it.
    assertStrictEquals(await nextFrame(reader), HEARTBEAT_FRAME);
    await assertDone(reader);
    assertStrictEquals(time.next(), false);
});

Deno.test(
    "a far-exp bearer's stream ends one access lifetime on",
    async () => {
        using time = new FakeTime();
        const hub = testHub(new StubBell(lands));
        const response = await hub.open({
            identityId: TONY,
            organizationId: STARK,
            expiresAt: nowEpochSeconds() + 10 * SECONDS_PER_DAY,
        });
        const reader = await readerPastOpen(response);
        time.tick(ACCESS_TTL_MS - 1);
        assertStrictEquals(await endOf(response), 'open');
        time.tick(1);
        assertStrictEquals(await endOf(response), 'expired');
        assertStrictEquals(
            await nextFrame(reader), HEARTBEAT_FRAME,
        );
        await assertDone(reader);
        assertStrictEquals(time.next(), false);
    },
);

Deno.test(
    'releasing the hub ends every stream and refuses opens',
    async () => {
        const bell = new StubBell(lands);
        const hub = testHub(bell);
        const read = await hub.open(openingFor(TONY, STARK));
        const unread = await hub.open(openingFor(BRUCE, WAYNE));
        const reader = await readerPastOpen(read);
        hub.release();
        assertStrictEquals(await endOf(read), 'drained');
        assertStrictEquals(await endOf(unread), 'drained');
        await assertDone(reader);
        // A frame still waits in this one, so its cancel
        // reaches the stream a second time: it stays
        // drained.
        await readerOf(unread).cancel();
        assertStrictEquals(await endOf(unread), 'drained');
        await settled();
        assertEquals(bell.released, [1]);
        const later = await hub.open(openingFor(TONY, STARK));
        assertStrictEquals(later.status, 503);
        assertStrictEquals(
            later.headers.get('retry-after'), RETRY_AFTER,
        );
        assertStrictEquals(bell.subscribes, 1);
    },
);

Deno.test(
    'an open waiting on the bell when the hub is released'
    + ' answers 503',
    async () => {
        const landing = Promise.withResolvers<void>();
        const bell = new StubBell(() => landing.promise);
        const hub = testHub(bell);
        const opened = hub.open(openingFor(TONY, STARK));
        hub.release();
        assertEquals(bell.released, []);
        landing.resolve();
        const response = await opened;
        assertStrictEquals(response.status, 503);
        assertStrictEquals(
            response.headers.get('retry-after'), RETRY_AFTER,
        );
        // No stream was entered: nothing ends, and the
        // sanitizers see no timer.
        assertStrictEquals(
            notificationStreamEndOf(response), undefined,
        );
        // The subscription that landed late is released.
        await settled();
        assertEquals(bell.released, [1]);
    },
);

Deno.test(
    'a token that expires while its open waits is 401 with'
    + ' no timer',
    async () => {
        using time = new FakeTime();
        const landing = Promise.withResolvers<void>();
        const bell = new StubBell(() => landing.promise);
        const hub = testHub(bell);
        const opened = hub.open({
            identityId: TONY,
            organizationId: STARK,
            expiresAt: nowEpochSeconds() + 5,
        });
        time.tick(6 * MS_PER_SECOND);
        landing.resolve();
        const { result: response, calls } = await captureConsole(
            'warn', () => opened,
        );
        assertStrictEquals(response.status, 401);
        assertStrictEquals(
            response.headers.get('www-authenticate'),
            'Bearer realm="api", error="invalid_token"',
        );
        assertEquals(
            calls,
            [['authentication failed', { reason: 'expired' }]],
        );
        assertStrictEquals(
            notificationStreamEndOf(response), undefined,
        );
        // Fake time holds every timer armed under it, where
        // the sanitizers cannot look: it holds none.
        assertStrictEquals(time.next(), false);
    },
);

Deno.test(
    'a token at its exp when its open stops waiting is 401',
    async () => {
        // On a whole second, so a tick lands on `exp` to
        // the millisecond: the gate's `now >= exp`.
        using time = new FakeTime('2026-12-06T00:00:00Z');
        const landing = Promise.withResolvers<void>();
        const hub = testHub(new StubBell(() => landing.promise));
        const opened = hub.open({
            identityId: TONY,
            organizationId: STARK,
            expiresAt: nowEpochSeconds() + 5,
        });
        time.tick(5 * MS_PER_SECOND);
        landing.resolve();
        const { result: response, calls } = await captureConsole(
            'warn', () => opened,
        );
        assertStrictEquals(response.status, 401);
        assertStrictEquals(
            response.headers.get('www-authenticate'),
            'Bearer realm="api", error="invalid_token"',
        );
        assertEquals(
            calls,
            [['authentication failed', { reason: 'expired' }]],
        );
        assertStrictEquals(time.next(), false);
    },
);

Deno.test(
    'a lost bell ends every stream and the next open'
    + ' subscribes',
    async () => {
        const bell = new StubBell(lands);
        const hub = testHub(bell);
        const read = await hub.open(openingFor(TONY, STARK));
        const unread = await hub.open(openingFor(BRUCE, WAYNE));
        const reader = await readerPastOpen(read);
        bell.hearer().lost();
        assertStrictEquals(await endOf(read), 'bell-lost');
        assertStrictEquals(await endOf(unread), 'bell-lost');
        await assertDone(reader);
        await readerOf(unread).cancel();
        const again = await hub.open(openingFor(TONY, STARK));
        assertStrictEquals(bell.subscribes, 2);
        const next = await readerPastOpen(again);
        bell.ring(FULL);
        assertStrictEquals(await nextFrame(next), RING_FRAME);
        await next.cancel();
        // The lost subscription's release was dropped: only
        // the second is ever called.
        hub.release();
        await settled();
        assertEquals(bell.released, [2]);
    },
);

Deno.test(
    'building a hub subscribes nothing and starts no timer',
    () => {
        const bell = new StubBell(lands);
        testHub(bell);
        assertStrictEquals(bell.subscribes, 0);
    },
);

const NO_SERVED_ADAPTER =
    'a notification stream requires a served adapter';

Deno.test(
    'a served adapter carries its hub; a view does not',
    async () => {
        const adapter = servedMemoryDbAdapterOver(
            new MemoryStorageBackend(), TEST_NOTIFICATION_LIMITS,
        );
        assert(adapter.notifications instanceof NotificationHub);
        assertStrictEquals(
            notificationHubOf(adapter), adapter.notifications,
        );
        // A transaction opens only on a table.
        await adapter.ensureTable();
        await adapter.readTransaction((view) => {
            assertThrows(
                () => notificationHubOf(view),
                Error,
                NO_SERVED_ADAPTER,
            );
            return Promise.resolve();
        });
    },
);

Deno.test('an unserved adapter has no hub', () => {
    assertThrows(
        () => notificationHubOf(memoryDbAdapter()),
        Error,
        NO_SERVED_ADAPTER,
    );
});

Deno.test('building a served adapter subscribes nothing', () => {
    const bell = new StubBell(lands);
    servedDbAdapter(
        new MemoryStorageBackend(),
        () => Promise.resolve(),
        TEST_NOTIFICATION_LIMITS,
        bell,
    );
    assertStrictEquals(bell.subscribes, 0);
});
