import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    createChannel,
    createSubscriptionChannel,
    ringSubscriptionChannels,
    subscribeOnce,
} from '../client/channels.ts';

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
