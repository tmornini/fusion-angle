// The scoped-notification matching logic lives inside the
// callback createSubscriptionChannel registers with
// subscribeNotificationEvents, so exercising it needs a REAL
// BroadcastChannel — shim `window` (the adapter's browser
// guard) so the divorce point's getChannel() creates one via
// Node's global BroadcastChannel (worker_threads).
// @ts-expect-error — Node global stub
globalThis.window = {};

import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    createChannel,
    createSubscriptionChannel,
    deleteBellSession,
    putBellSession,
    subscribeOnce,
} from '../client/channels.ts';
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { inPageClient } from './in-page-facade.ts';
import {
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';
import { deleteNotificationChannel } from
    '../client/broadcast-channel.ts';

// The divorce point opens ONE channel per process, lazily,
// and a test process has no unload to reclaim it. Release
// after each test, so the handle never outlives the test
// that opened it; the next subscription reopens it and
// getChannel re-registers dispatch on the new handle.
Deno.test.afterEach(() => {
    deleteNotificationChannel();
    deleteBellSession();
});

// The bell reads this tab's session from the client the app
// puts; each test below puts this one, holding its token.
const client = inPageClient(sqliteDbAdapter());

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

// The notification matching-behavior suite below posts from a
// SEPARATE BroadcastChannel object sharing the same name — the
// same-object exclusion (BroadcastChannel never echoes to its
// own poster) means the module's own postNotificationEvent
// cannot reach a subscriber created in the same process, so a
// second handle mirrors another tab posting the event.
const CHANNEL_NAME = 'fusion-angle:data';

async function deliver(): Promise<void> {
    // Deno dispatches every BroadcastChannel message in this
    // isolate from one queue, in post order: once a fence
    // posted now arrives, every message posted before it has
    // been dispatched. A fixed count of turns is a guess
    // that a loaded machine loses.
    const fenceName = CHANNEL_NAME + ':fence';
    const receiver = new BroadcastChannel(fenceName);
    const sender = new BroadcastChannel(fenceName);
    try {
        const arrived = new Promise<void>((resolve) => {
            receiver.onmessage = () => resolve();
        });
        sender.postMessage(null);
        await arrived;
    } finally {
        receiver.close();
        sender.close();
    }
    // Then a handful of macrotask turns for a handler's own
    // async work (mirrors the drain loop in
    // tests/command-palette-init.test.ts).
    for (let i = 0; i < 5; i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
}

Deno.test('a full event fires regardless of session', async () => {
    const ch = createSubscriptionChannel();
    let fired = 0;
    ch.subscribe(() => { fired += 1; });
    const poster = new BroadcastChannel(CHANNEL_NAME);
    poster.postMessage({ kind: 'full' });
    await deliver();
    poster.close();
    assertStrictEquals(fired, 1);
});

Deno.test(
    'before this tab has a client, a scoped event is silent',
    async () => {
        deleteBellSession();
        const ch = createSubscriptionChannel();
        let fired = 0;
        ch.subscribe(() => { fired += 1; });
        const poster = new BroadcastChannel(CHANNEL_NAME);
        poster.postMessage({
            kind: 'scoped',
            organizationIds: ['AjdvjuECVZEgZoFajaIEkg'],
            identityIds: ['XXZruirZyAOoRpNxaDnpSA'],
        });
        await deliver();
        assertStrictEquals(fired, 0);
        poster.postMessage({ kind: 'full' });
        await deliver();
        poster.close();
        assertStrictEquals(fired, 1);
    },
);

Deno.test(
    'a full event fires during an unseeded session',
    async () => {
        // Mirrors the boot-time race: another tab posts before
        // this tab's postSessionSeed() has run.
        client.deleteSessionToken();
        putBellSession(client);
        const ch = createSubscriptionChannel();
        let fired = 0;
        ch.subscribe(() => { fired += 1; });
        const poster = new BroadcastChannel(CHANNEL_NAME);
        poster.postMessage({ kind: 'full' });
        await deliver();
        poster.close();
        assertStrictEquals(fired, 1);
    },
);

Deno.test(
    'a scoped event during an unseeded session does not throw'
    + ' and does not fire',
    async () => {
        client.deleteSessionToken();
        putBellSession(client);
        const ch = createSubscriptionChannel();
        let fired = 0;
        ch.subscribe(() => { fired += 1; });
        const poster = new BroadcastChannel(CHANNEL_NAME);
        poster.postMessage({
            kind: 'scoped',
            organizationIds: ['AjdvjuECVZEgZoFajaIEkg'],
            identityIds: ['XXZruirZyAOoRpNxaDnpSA'],
        });
        await deliver();
        poster.close();
        assertStrictEquals(fired, 0);
    },
);

Deno.test(
    'a scoped event naming the active organization fires',
    async () => {
        client.putSessionToken(
            await organizationToken('XXZruirZyAOoRpNxaDnpSA'
                , 'AjdvjuECVZEgZoFajaIEkg'),
        );
        putBellSession(client);
        const ch = createSubscriptionChannel();
        let fired = 0;
        ch.subscribe(() => { fired += 1; });
        const poster = new BroadcastChannel(CHANNEL_NAME);
        poster.postMessage({
            kind: 'scoped',
            organizationIds: ['AjdvjuECVZEgZoFajaIEkg'],
            identityIds: [],
        });
        await deliver();
        poster.close();
        assertStrictEquals(fired, 1);
    },
);

Deno.test('a scoped event naming this identity fires', async () => {
    client.putSessionToken(
        await reachableToken('XXZruirZyAOoRpNxaDnpSA', []),
    );
    putBellSession(client);
    const ch = createSubscriptionChannel();
    let fired = 0;
    ch.subscribe(() => { fired += 1; });
    const poster = new BroadcastChannel(CHANNEL_NAME);
    poster.postMessage({
        kind: 'scoped',
        organizationIds: [],
        identityIds: ['XXZruirZyAOoRpNxaDnpSA'],
    });
    await deliver();
    poster.close();
    assertStrictEquals(fired, 1);
});

// K29: a flat (un-exchanged) login token has reachable orgs
// but no active org claim. Score writes post org ids with
// empty identityIds; the tab must still refresh.
Deno.test(
    'a scoped event naming a reachable org fires'
    + ' on a flat session',
    async () => {
        client.putSessionToken(
            await reachableToken('XXZruirZyAOoRpNxaDnpSA'
                , ['AjdvjuECVZEgZoFajaIEkg', 'BBjWJsjYIDkTRKIIPrzWRw']),
        );
        putBellSession(client);
        const ch = createSubscriptionChannel();
        let fired = 0;
        ch.subscribe(() => { fired += 1; });
        const poster = new BroadcastChannel(CHANNEL_NAME);
        poster.postMessage({
            kind: 'scoped',
            organizationIds: ['AjdvjuECVZEgZoFajaIEkg'],
            identityIds: [],
        });
        await deliver();
        poster.close();
        assertStrictEquals(fired, 1);
    },
);

Deno.test(
    'a scoped event naming neither is a miss',
    async () => {
        client.putSessionToken(
            await organizationToken('XXZruirZyAOoRpNxaDnpSA'
                , 'AjdvjuECVZEgZoFajaIEkg'),
        );
        putBellSession(client);
        const ch = createSubscriptionChannel();
        let fired = 0;
        ch.subscribe(() => { fired += 1; });
        const poster = new BroadcastChannel(CHANNEL_NAME);
        poster.postMessage({
            kind: 'scoped',
            organizationIds: ['BBjWJsjYIDkTRKIIPrzWRw'],
            identityIds: ['uTGrEpVpODbNhDhDVdWeqQ'],
        });
        await deliver();
        poster.close();
        assertStrictEquals(fired, 0);
    },
);

Deno.test('notify posts a scoped event other tabs hear',
async () => {
    client.putSessionToken(
        await organizationToken('XXZruirZyAOoRpNxaDnpSA'
            , 'AjdvjuECVZEgZoFajaIEkg'),
    );
    putBellSession(client);
    const seen: unknown[] = [];
    const listener = new BroadcastChannel(
        CHANNEL_NAME,
    );
    listener.addEventListener('message', (event) => {
        seen.push(event.data);
    });
    const ch = createSubscriptionChannel();
    let local = 0;
    ch.subscribe(() => {
        local += 1;
    });
    ch.notify();
    await deliver();
    listener.close();
    assertStrictEquals(local, 1);
    assertEquals(seen, [{
        kind: 'scoped',
        organizationIds: ['AjdvjuECVZEgZoFajaIEkg'],
        identityIds: ['XXZruirZyAOoRpNxaDnpSA'],
    }]);
});

Deno.test('notify on a flat session names reachable orgs',
async () => {
    client.putSessionToken(
        await reachableToken('XXZruirZyAOoRpNxaDnpSA'
            , ['AjdvjuECVZEgZoFajaIEkg', 'BBjWJsjYIDkTRKIIPrzWRw']),
    );
    putBellSession(client);
    const seen: unknown[] = [];
    const listener = new BroadcastChannel(
        CHANNEL_NAME,
    );
    listener.addEventListener('message', (event) => {
        seen.push(event.data);
    });
    createSubscriptionChannel().notify();
    await deliver();
    listener.close();
    assertEquals(seen, [{
        kind: 'scoped',
        organizationIds: ['AjdvjuECVZEgZoFajaIEkg', 'BBjWJsjYIDkTRKIIPrzWRw'],
        identityIds: ['XXZruirZyAOoRpNxaDnpSA'],
    }]);
});

Deno.test('notify with a non-jwt seed posts full',
async () => {
    client.putSessionToken('reminted-access');
    putBellSession(client);
    const seen: unknown[] = [];
    const listener = new BroadcastChannel(
        CHANNEL_NAME,
    );
    listener.addEventListener('message', (event) => {
        seen.push(event.data);
    });
    createSubscriptionChannel().notify();
    await deliver();
    listener.close();
    assertEquals(seen, [{ kind: 'full' }]);
});

Deno.test('a scoped event with a non-jwt seed does not throw'
    + ' and does not fire',
async () => {
    client.putSessionToken('reminted-access');
    putBellSession(client);
    const ch = createSubscriptionChannel();
    let fired = 0;
    ch.subscribe(() => { fired += 1; });
    const poster = new BroadcastChannel(
        CHANNEL_NAME,
    );
    poster.postMessage({
        kind: 'scoped',
        organizationIds: ['AjdvjuECVZEgZoFajaIEkg'],
        identityIds: ['XXZruirZyAOoRpNxaDnpSA'],
    });
    await deliver();
    poster.close();
    assertStrictEquals(fired, 0);
});
