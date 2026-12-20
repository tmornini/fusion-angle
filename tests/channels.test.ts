import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    createChannel,
    createSubscriptionChannel,
    ringSubscriptionChannels,
    subscribeOnce,
    subscribeToAny,
    type SubscriptionChannel,
} from '../client/channels.ts';
import { withinDeadline } from './fixtures/notification-stream.ts';
import {
    REJECTION_REPORT_WAIT_MS,
    timerDueAtFirstPoll,
} from './fixtures/rejection-report.ts';

Deno.test('subscribe receives subsequent send', () => {
    const ch = createChannel<number>();
    let received: number | null = null;
    ch.subscribe(v => { received = v; });
    ch.send(42);
    assertStrictEquals(received, 42);
});

Deno.test('multiple subscribers all receive', () => {
    const ch = createChannel<string>();
    const seen: string[] = [];
    ch.subscribe(v => seen.push('a:' + v));
    ch.subscribe(v => seen.push('b:' + v));
    ch.send('hi');
    assertEquals(
        seen,
        ['a:hi', 'b:hi'],
    );
});

Deno.test('unsubscribe stops delivery', () => {
    const ch = createChannel<number>();
    let count = 0;
    const unsub = ch.subscribe(() => {
        count += 1;
    });
    ch.send(1);
    unsub();
    ch.send(2);
    assertStrictEquals(count, 1);
});

Deno.test('subscribe after send does not get past values', () => {
    const ch = createChannel<number>();
    ch.send(1);
    let received: number | null = null;
    ch.subscribe(v => { received = v; });
    assertStrictEquals(received, null);
});

Deno.test('unsubscribe is idempotent', () => {
    const ch = createChannel<void>();
    let survivorCalls = 0;
    const unsub = ch.subscribe(() => {});
    ch.subscribe(() => { survivorCalls += 1; });
    unsub();
    unsub();
    ch.send();
    // the second unsubscribe must not evict the
    // other subscriber
    assertStrictEquals(survivorCalls, 1);
});

Deno.test('send with no subscribers is a no-op', () => {
    const ch = createChannel<number>();
    ch.send(1);
});

Deno.test('subscribeOnce delivers exactly once', () => {
    const ch = createChannel<void>();
    let calls = 0;
    const errors: unknown[] = [];
    subscribeOnce(ch.subscribe, () => {
        calls += 1;
    }, err => { errors.push(err); });
    ch.send();
    ch.send();
    assertStrictEquals(calls, 1);
    assertEquals(errors, []);
});

Deno.test(
    'subscribeOnce tears down before fn runs',
    () => {
        const ch = createChannel<void>();
        let calls = 0;
        const errors: unknown[] = [];
        subscribeOnce(ch.subscribe, () => {
            calls += 1;
            // A send from inside fn must not
            // recurse: the one-shot is already
            // gone.
            ch.send();
        }, err => { errors.push(err); });
        ch.send();
        assertStrictEquals(calls, 1);
        assertEquals(errors, []);
    },
);

Deno.test(
    'subscribeOnce hands a throwing or rejecting fn to onError',
    async () => {
        const ch = createChannel<void>();
        const errors: unknown[] = [];
        subscribeOnce(ch.subscribe, () => {
            throw new Error('sync');
        }, err => { errors.push(err); });
        ch.send();
        subscribeOnce(
            ch.subscribe,
            () => Promise.reject(new Error('async')),
            err => { errors.push(err); },
        );
        ch.send();
        await new Promise(r => setImmediate(r));
        assertEquals(
            errors.map(e => (e as Error).message),
            ['sync', 'async'],
        );
    },
);

// A notify is this tab's own write: its channel paints at
// once, and no other channel hears of it.
Deno.test('a notify reaches its own channel alone', () => {
    const written = createSubscriptionChannel();
    const other = createSubscriptionChannel();
    let writtenFired = 0;
    let otherFired = 0;
    written.subscribe(() => { writtenFired += 1; });
    other.subscribe(() => { otherFired += 1; });
    written.notify();
    assertEquals([writtenFired, otherFired], [1, 0]);
});

// A ring is the stream's "read again": it reaches every
// subscription channel's subscribers at once.
Deno.test('a ring reaches every subscription channel', () => {
    const first = createSubscriptionChannel();
    const second = createSubscriptionChannel();
    let firstFired = 0;
    let secondFired = 0;
    first.subscribe(() => { firstFired += 1; });
    second.subscribe(() => { secondFired += 1; });
    second.subscribe(() => { secondFired += 1; });
    ringSubscriptionChannels();
    assertEquals([firstFired, secondFired], [1, 2]);
    ringSubscriptionChannels();
    assertEquals([firstFired, secondFired], [2, 4]);
});

// What reached the platform's uncaught-error floor while a
// body ran, each taken off it, where an error nobody took
// fails the file.
function reportedDuring(body: () => void): unknown[] {
    const errors: unknown[] = [];
    const take = (event: Event): void => {
        event.preventDefault();
        errors.push((event as ErrorEvent).error);
    };
    globalThis.addEventListener('error', take);
    try {
        body();
    } finally {
        globalThis.removeEventListener('error', take);
    }
    return errors;
}

// One turn of the event loop: every microtask queued
// before it has run. A rejection none handled is reported
// in a turn of its own, which this timer can precede.
function turn(): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
}

// Three channels, a handler that counts its runs heard on
// all of them, and that handler's unsubscribe.
function heardOnThree(): {
    readonly channels: readonly SubscriptionChannel[];
    runs(): number;
    unsubscribe(): void;
} {
    const channels = [
        createSubscriptionChannel(),
        createSubscriptionChannel(),
        createSubscriptionChannel(),
    ];
    let runs = 0;
    const unsubscribe = subscribeToAny(
        channels.map((channel) => channel.subscribe),
        () => {
            runs += 1;
        },
    );
    return { channels, runs: () => runs, unsubscribe };
}

// A ring reaches every channel in one synchronous loop: a
// handler heard on three runs once, not three times.
Deno.test('one ring runs a handler of many channels once', async () => {
    const heard = heardOnThree();
    try {
        ringSubscriptionChannels();
        await turn();
        assertStrictEquals(heard.runs(), 1);
        ringSubscriptionChannels();
        await turn();
        assertStrictEquals(heard.runs(), 2);
    } finally {
        heard.unsubscribe();
    }
});

// This tab's own write paints at once whichever of the
// channels it names.
Deno.test('a notify on any one channel runs the handler', async () => {
    const heard = heardOnThree();
    try {
        const runs: number[] = [];
        for (const channel of heard.channels) {
            channel.notify();
            await turn();
            runs.push(heard.runs());
        }
        assertEquals(runs, [1, 2, 3]);
    } finally {
        heard.unsubscribe();
    }
});

// A write that names two channels notifies both in one
// burst, which is one change to read.
Deno.test('notifies in one burst run the handler once', async () => {
    const heard = heardOnThree();
    try {
        heard.channels[0]!.notify();
        heard.channels[1]!.notify();
        heard.channels[0]!.notify();
        await turn();
        assertStrictEquals(heard.runs(), 1);
    } finally {
        heard.unsubscribe();
    }
});

// The writer's local send and the stream's echo of it come
// in different turns, and each runs the handler (D11).
Deno.test('a notify, then a ring a turn later, runs it twice',
    async () => {
        const heard = heardOnThree();
        try {
            heard.channels[2]!.notify();
            await turn();
            ringSubscriptionChannels();
            await turn();
            assertStrictEquals(heard.runs(), 2);
        } finally {
            heard.unsubscribe();
        }
    },
);

// A handler that throws is reported where an uncaught
// error goes, and one that rejects where an unhandled
// rejection goes, as a handler on one channel is; another
// subscriber of the channel still hears. The throw is
// reported inside the handler's run, and the rejection
// later, after a timer already due, so the test listens
// past that timer until the rejection comes.
Deno.test('a handler of many channels reports its own failure',
    async () => {
        const first = createSubscriptionChannel();
        const second = createSubscriptionChannel();
        const thrown = new Error('a page failed to read');
        const rejected = new Error('a page read failed');
        const errors: unknown[] = [];
        const reasons: unknown[] = [];
        const rejectionReported = Promise.withResolvers<void>();
        const takeError = (event: Event): void => {
            event.preventDefault();
            errors.push((event as ErrorEvent).error);
        };
        const takeRejection = (
            event: PromiseRejectionEvent,
        ): void => {
            event.preventDefault();
            reasons.push(event.reason);
            rejectionReported.resolve();
        };
        let othersHeard = 0;
        const detach = [
            subscribeToAny(
                [first.subscribe, second.subscribe],
                () => {
                    throw thrown;
                },
            ),
            subscribeToAny(
                [first.subscribe, second.subscribe],
                () => Promise.reject(rejected),
            ),
            first.subscribe(() => {
                othersHeard += 1;
            }),
        ];
        globalThis.addEventListener('error', takeError);
        globalThis.addEventListener(
            'unhandledrejection', takeRejection,
        );
        try {
            first.notify();
            second.notify();
            await timerDueAtFirstPoll();
            await withinDeadline(
                rejectionReported.promise,
                'no unhandled rejection reported',
                REJECTION_REPORT_WAIT_MS,
            );
        } finally {
            globalThis.removeEventListener('error', takeError);
            globalThis.removeEventListener(
                'unhandledrejection', takeRejection,
            );
            for (const unsubscribe of detach) unsubscribe();
        }
        assertEquals(errors, [thrown]);
        assertEquals(reasons, [rejected]);
        assertStrictEquals(othersHeard, 1);
    },
);

// Unsubscribing detaches every channel, and a run a burst
// already owed does not happen.
Deno.test('unsubscribe ends every run, one already owed too',
    async () => {
        const heard = heardOnThree();
        heard.channels[0]!.notify();
        heard.unsubscribe();
        await turn();
        ringSubscriptionChannels();
        for (const channel of heard.channels) channel.notify();
        await turn();
        assertStrictEquals(heard.runs(), 0);
    },
);

// A subscriber that throws is its page's fault and no
// other's: it is reported where an uncaught error goes, and
// every other subscriber, of its channel and of the rest,
// still hears the ring, as the ring's sender never hears
// the throw.
Deno.test('a subscriber that throws silences no other', () => {
    const first = createSubscriptionChannel();
    const second = createSubscriptionChannel();
    const failure = new Error('a page failed to read again');
    const heard: string[] = [];
    first.subscribe(() => {
        throw failure;
    });
    first.subscribe(() => {
        heard.push('first');
    });
    second.subscribe(() => {
        heard.push('second');
    });
    const reported = reportedDuring(() => {
        ringSubscriptionChannels();
    });
    assertEquals(heard, ['first', 'second']);
    assertEquals(reported, [failure]);
});
