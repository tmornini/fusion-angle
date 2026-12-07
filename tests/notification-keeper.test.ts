import { assert, assertEquals, assertStrictEquals } from
    '@std/assert';
import {
    createSubscriptionChannel,
    ringSubscriptionChannels,
} from '../client/channels.ts';
import type { HttpStream } from '../client/http-facade.ts';
import {
    createNotificationKeeper,
    type KeeperHands,
    type NotificationKeeper,
    UNENDED_FRAME_MAX_LENGTH,
} from '../client/notification-keeper.ts';
import {
    HTTP_FORBIDDEN,
    HTTP_NOT_FOUND,
    HTTP_SERVICE_UNAVAILABLE,
    HTTP_TOO_MANY_REQUESTS,
    HTTP_UNAUTHORIZED,
} from '../shared/http-errors.ts';
import { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    EVENT_STREAM_TYPE,
    HEARTBEAT_FRAME,
    OPEN_FRAME,
    RING_FRAME,
} from '../shared/notification-frames.ts';
import { responseMessage } from './fixtures/response-message.ts';

// The keeper, driven by scripted hands alone: no fetch, no
// timer, no document. An open stays pending until the test
// answers it; a wait runs out at once, or stays pending
// where a test holds it; a bound fires when the test says;
// random is 0.5, so every jitter is 500 ms. A stream's body
// is a ReadableStream the test writes, ends, or fails, and
// it records its cancel. Every test ends its keeper and
// proves each bound it took was released once.
//
// The wait hand serves two callers, and the script keeps
// them apart by what they ask: a wait of FOLD_MS is a ring
// fold's, in `folds`, and any other is a backoff, in
// `waits`. With this jitter no backoff is a whole second,
// so a fold of any other length would show among the
// backoffs.

const HEAD_BOUND_MS = 5_000;
const FOLD_MS = 1_000;

interface OpenCall {
    readonly signal: AbortSignal;
    answer(stream: HttpStream): void;
    reject(error: unknown): void;
}

interface WaitCall {
    readonly ms: number;
    readonly signal: AbortSignal;
    finish(): void;
    fail(error: unknown): void;
}

interface BoundCall {
    readonly ms: number;
    released: number;
    // Aborts the bound's signal, released or not: a bound
    // whose release did not stop it.
    fire(): void;
}

interface Script {
    readonly hands: KeeperHands;
    readonly opens: OpenCall[];
    readonly waits: WaitCall[];
    readonly folds: WaitCall[];
    readonly bounds: BoundCall[];
    readonly stops: string[];
    rings: number;
    hidden: boolean;
    // A wait stays pending until the test finishes it.
    holdWaits: boolean;
    // And so does a fold.
    holdFolds: boolean;
    ringFailure: Error | undefined;
    stopFailure: Error | undefined;
}

function scriptedHands(): Script {
    const script: Script = {
        opens: [],
        waits: [],
        folds: [],
        bounds: [],
        stops: [],
        rings: 0,
        hidden: false,
        holdWaits: false,
        holdFolds: false,
        ringFailure: undefined,
        stopFailure: undefined,
        hands: {
            open: (signal) => new Promise((answer, reject) => {
                script.opens.push({ signal, answer, reject });
            }),
            hidden: () => script.hidden,
            ring: () => {
                script.rings += 1;
                if (script.ringFailure !== undefined) {
                    throw script.ringFailure;
                }
            },
            wait: (ms, signal) => new Promise((finish, fail) => {
                const call = { ms, signal, finish, fail };
                if (ms === FOLD_MS) {
                    script.folds.push(call);
                    if (!script.holdFolds) finish();
                    return;
                }
                script.waits.push(call);
                if (!script.holdWaits) finish();
            }),
            bound: (ms) => {
                const controller = new AbortController();
                const call: BoundCall = {
                    ms,
                    released: 0,
                    fire: () => {
                        controller.abort();
                    },
                };
                script.bounds.push(call);
                return {
                    signal: controller.signal,
                    release: () => {
                        call.released += 1;
                    },
                };
            },
            random: () => 0.5,
            stopped: (why) => {
                script.stops.push(why);
                if (script.stopFailure !== undefined) {
                    throw script.stopFailure;
                }
            },
        },
    };
    return script;
}

function keeperOver(script: Script): NotificationKeeper {
    return createNotificationKeeper(script.hands, HEAD_BOUND_MS);
}

function nth<T>(
    calls: readonly T[],
    index: number,
    what: string,
): T {
    const call = calls[index];
    assert(call !== undefined, 'no ' + what + ' ' + String(index));
    return call;
}

function openOf(script: Script, index: number): OpenCall {
    return nth(script.opens, index, 'open');
}

function waitOf(script: Script, index: number): WaitCall {
    return nth(script.waits, index, 'wait');
}

function foldOf(script: Script, index: number): WaitCall {
    return nth(script.folds, index, 'fold');
}

function boundOf(script: Script, index: number): BoundCall {
    return nth(script.bounds, index, 'bound');
}

function waitsOf(script: Script): number[] {
    return script.waits.map((wait) => wait.ms);
}

// The hands settle no timer of their own, so every promise
// job the keeper and its streams have queued has run once
// one macrotask turn has passed.
function settled(): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
}

// End the keeper, then prove what it took it gave back:
// each bound released exactly once.
async function ended(
    keeper: NotificationKeeper,
    script: Script,
): Promise<void> {
    keeper.end();
    await settled();
    assertEquals(
        script.bounds.map((bound) => bound.released),
        script.bounds.map(() => 1),
    );
    assertEquals(
        script.bounds.map((bound) => bound.ms),
        script.bounds.map(() => HEAD_BOUND_MS),
    );
}

interface ScriptedBody {
    // The open answer whose body this is.
    readonly answer: HttpStream;
    // One chunk, of these frames end to end.
    write(...frames: string[]): void;
    end(): void;
    fail(error: unknown): void;
    cancelled(): boolean;
}

const ENCODER = new TextEncoder();

function openBody(): ScriptedBody {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
        start(started) {
            controller = started;
        },
        cancel() {
            cancelled = true;
        },
    });
    return {
        answer: {
            kind: 'open',
            message: HttpMessage.fromModel<void>({
                startLine: {
                    kind: 'response', version: 'HTTP/1.1',
                    status: 200, reason: '',
                },
                fields: [{
                    name: 'content-type',
                    value: EVENT_STREAM_TYPE,
                }],
                body: undefined,
                trailer: undefined,
            }),
            body,
        },
        write: (...frames) => {
            controller.enqueue(ENCODER.encode(frames.join('')));
        },
        end: () => {
            controller.close();
        },
        fail: (error) => {
            controller.error(error);
        },
        cancelled: () => cancelled,
    };
}

function refused(status: number): HttpStream {
    return {
        kind: 'refused',
        message: responseMessage({ error: 'refused' }, {}, status),
    };
}

function refusedAfter(
    status: number,
    retryAfter: string,
): HttpStream {
    return {
        kind: 'refused',
        message: responseMessage(
            { error: 'refused' }, { 'retry-after': retryAfter },
            status,
        ),
    };
}

function sessionEnded(): HttpStream {
    return {
        kind: 'session-ended',
        message: responseMessage(
            { error: 'unauthorized' }, {}, HTTP_UNAUTHORIZED,
        ),
    };
}

function aborted(): DOMException {
    return new DOMException('The open was aborted', 'AbortError');
}

// What reached the platform's uncaught-error floor while a
// body ran: the keeper reports a hand's own failure there.
// Each is taken off the floor, where an error nobody took
// fails the file.
async function uncaughtDuring(
    body: () => Promise<void>,
): Promise<unknown[]> {
    const errors: unknown[] = [];
    const take = (event: Event): void => {
        event.preventDefault();
        errors.push((event as ErrorEvent).error);
    };
    globalThis.addEventListener('error', take);
    try {
        await body();
    } finally {
        globalThis.removeEventListener('error', take);
    }
    return errors;
}

// A keeper holding one open stream that the boot open
// opened.
async function keepingOne(script: Script): Promise<{
    keeper: NotificationKeeper;
    first: ScriptedBody;
}> {
    const keeper = keeperOver(script);
    const first = openBody();
    const head = keeper.open('boot');
    openOf(script, 0).answer(first.answer);
    assertStrictEquals(await head, 'open');
    return { keeper, first };
}

// That keeper once its stream has rung twice: the first
// rang, its fold is held open, and the second is owed.
async function owingOne(script: Script): Promise<{
    keeper: NotificationKeeper;
    first: ScriptedBody;
}> {
    script.holdFolds = true;
    const kept = await keepingOne(script);
    kept.first.write(OPEN_FRAME, RING_FRAME);
    await settled();
    kept.first.write(RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(script.folds.length, 1);
    return kept;
}

Deno.test('three failed opens stop and say so', async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    assertStrictEquals(await head, 'refused');
    await settled();
    openOf(script, 1).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    await settled();
    assertEquals(script.stops, []);
    openOf(script, 2).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    await settled();
    assertStrictEquals(script.opens.length, 3);
    assertEquals(script.stops, ['failed']);
    assertEquals(waitsOf(script), [1_500, 2_500]);
    assertStrictEquals(script.rings, 0);
    // Stopped: a hand-over opens nothing and says so.
    assertStrictEquals(await keeper.handOver(), 'stopped');
    assertStrictEquals(script.opens.length, 3);
    await ended(keeper, script);
});

Deno.test('a rejected open and a 401 are failed opens',
async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).reject(new TypeError('network'));
    assertStrictEquals(await head, 'failed');
    await settled();
    openOf(script, 1).answer(refused(HTTP_UNAUTHORIZED));
    await settled();
    assertEquals(script.stops, []);
    assertEquals(waitsOf(script), [1_500, 2_500]);
    openOf(script, 2).reject(new TypeError('network'));
    await settled();
    assertEquals(script.stops, ['failed']);
    assertStrictEquals(script.opens.length, 3);
    await ended(keeper, script);
});

Deno.test(
    'an open the bound aborts is a failed open whose reopen rings',
    async () => {
        const script = scriptedHands();
        const keeper = keeperOver(script);
        const head = keeper.open('boot');
        boundOf(script, 0).fire();
        assertStrictEquals(await head, 'bounded');
        assert(openOf(script, 0).signal.aborted);
        await settled();
        assertEquals(waitsOf(script), [1_500]);
        // The aborted open's own rejection arrives late: it
        // was counted at the bound, and is not counted twice.
        openOf(script, 0).reject(aborted());
        await settled();
        assertEquals(waitsOf(script), [1_500]);
        assertStrictEquals(script.opens.length, 2);
        const reopened = openBody();
        openOf(script, 1).answer(reopened.answer);
        await settled();
        assertStrictEquals(script.rings, 1);
        await ended(keeper, script);
        assert(reopened.cancelled());
    },
);

Deno.test('a stream that ends before a heartbeat counts',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    first.write(OPEN_FRAME);
    first.end();
    await settled();
    assertEquals(waitsOf(script), [1_500]);
    const second = openBody();
    openOf(script, 1).answer(second.answer);
    await settled();
    // A heartbeat that never ended its frame is none.
    second.write(OPEN_FRAME, HEARTBEAT_FRAME.slice(0, -1));
    second.end();
    await settled();
    assertEquals(waitsOf(script), [1_500, 2_500]);
    const third = openBody();
    openOf(script, 2).answer(third.answer);
    await settled();
    // A ring is no heartbeat.
    third.write(OPEN_FRAME, RING_FRAME);
    third.end();
    await settled();
    assertEquals(script.stops, ['failed']);
    assertStrictEquals(script.opens.length, 3);
    assertEquals(waitsOf(script), [1_500, 2_500]);
    // Each reopen rang as it opened, and the ring frame rang.
    assertStrictEquals(script.rings, 3);
    await ended(keeper, script);
});

Deno.test('a heartbeat resets the count', async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    assertStrictEquals(await head, 'refused');
    await settled();
    openOf(script, 1).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    await settled();
    assertEquals(waitsOf(script), [1_500, 2_500]);
    const body = openBody();
    openOf(script, 2).answer(body.answer);
    await settled();
    body.write(OPEN_FRAME, HEARTBEAT_FRAME);
    await settled();
    body.end();
    await settled();
    // An end past a heartbeat is no failed open: the stream
    // waits the first backoff and reopens, and counts
    // nothing.
    assertStrictEquals(script.opens.length, 4);
    assertEquals(waitsOf(script), [1_500, 2_500, 1_500]);
    openOf(script, 3).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    await settled();
    // The first failure again, where it would have been the
    // third.
    assertEquals(script.stops, []);
    assertEquals(waitsOf(script), [1_500, 2_500, 1_500, 1_500]);
    await ended(keeper, script);
});

// A stream that reached a heartbeat and ends is no failed
// open, so no count bounds its reopen: the wait does. It is
// one backoff with jitter, in the wait a hide abandons.
Deno.test(
    'an established stream that ends waits before it reopens',
    async () => {
        const script = scriptedHands();
        script.holdWaits = true;
        const { keeper, first } = await keepingOne(script);
        first.write(OPEN_FRAME, HEARTBEAT_FRAME);
        await settled();
        first.end();
        await settled();
        // Nothing reopens until the wait runs out.
        assertStrictEquals(script.opens.length, 1);
        assertEquals(waitsOf(script), [1_500]);
        waitOf(script, 0).finish();
        await settled();
        assertStrictEquals(script.opens.length, 2);
        const second = openBody();
        openOf(script, 1).answer(second.answer);
        await settled();
        assertStrictEquals(script.rings, 1);
        // Every such end waits the one backoff.
        second.write(OPEN_FRAME, HEARTBEAT_FRAME);
        await settled();
        second.end();
        await settled();
        assertEquals(waitsOf(script), [1_500, 1_500]);
        // And a hide abandons it: nothing reopens.
        keeper.hide();
        assert(waitOf(script, 1).signal.aborted);
        waitOf(script, 1).finish();
        await settled();
        assertStrictEquals(script.opens.length, 2);
        assertEquals(script.stops, []);
        await ended(keeper, script);
    },
);

Deno.test('a Retry-After sets the wait', async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(
        refusedAfter(HTTP_TOO_MANY_REQUESTS, '20'),
    );
    assertStrictEquals(await head, 'refused');
    await settled();
    assertEquals(waitsOf(script), [20_500]);
    assertEquals(script.stops, []);
    await ended(keeper, script);
});

// The number is whatever answered, the server or something
// in front of it, and a tab that waits on it has no stream
// and no toast: past five minutes it waits five minutes.
Deno.test('a Retry-After past the cap waits the cap', async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(
        refusedAfter(HTTP_TOO_MANY_REQUESTS, '86400'),
    );
    assertStrictEquals(await head, 'refused');
    await settled();
    assertEquals(waitsOf(script), [300_500]);
    // More digits than a number holds are no finite wait,
    // which a timer would run out at once.
    openOf(script, 1).answer(refusedAfter(
        HTTP_SERVICE_UNAVAILABLE, '9'.repeat(400),
    ));
    await settled();
    assertEquals(waitsOf(script), [300_500, 300_500]);
    assertEquals(script.stops, []);
    await ended(keeper, script);
});

// The other form of Retry-After is a date (RFC 9110
// §10.2.3), which needs a clock the keeper does not hold.
Deno.test('a Retry-After that is a date backs off', async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(refusedAfter(
        HTTP_SERVICE_UNAVAILABLE, 'Sun, 06 Dec 2026 07:28:00 GMT',
    ));
    assertStrictEquals(await head, 'refused');
    await settled();
    assertEquals(waitsOf(script), [1_500]);
    await ended(keeper, script);
});

Deno.test('a 403 stops at once and says it is refused',
async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(refused(HTTP_FORBIDDEN));
    assertStrictEquals(await head, 'refused');
    await settled();
    assertEquals(script.stops, ['refused']);
    assertEquals(waitsOf(script), []);
    assertStrictEquals(script.opens.length, 1);
    await ended(keeper, script);
});

Deno.test('another 4xx stops at once', async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(refused(HTTP_NOT_FOUND));
    assertStrictEquals(await head, 'refused');
    await settled();
    assertEquals(script.stops, ['refused']);
    assertEquals(waitsOf(script), []);
    assertStrictEquals(script.opens.length, 1);
    await ended(keeper, script);
});

Deno.test('a reopen rings once and the boot open does not',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    first.write(OPEN_FRAME, HEARTBEAT_FRAME);
    await settled();
    assertStrictEquals(script.rings, 0);
    first.end();
    await settled();
    const second = openBody();
    openOf(script, 1).answer(second.answer);
    await settled();
    assertStrictEquals(script.rings, 1);
    second.write(OPEN_FRAME, HEARTBEAT_FRAME);
    await settled();
    assertStrictEquals(script.rings, 1);
    assertEquals(waitsOf(script), [1_500]);
    await ended(keeper, script);
});

// The ring hand here is the product's own, so the frame is
// followed to a subscription channel's subscriber.
Deno.test('a ring frame rings the channels', async () => {
    const script = scriptedHands();
    const channel = createSubscriptionChannel();
    let read = 0;
    const release = channel.subscribe(() => {
        read += 1;
    });
    const keeper = createNotificationKeeper(
        { ...script.hands, ring: ringSubscriptionChannels },
        HEAD_BOUND_MS,
    );
    try {
        const body = openBody();
        const head = keeper.open('boot');
        openOf(script, 0).answer(body.answer);
        assertStrictEquals(await head, 'open');
        body.write(OPEN_FRAME);
        await settled();
        assertStrictEquals(read, 0);
        body.write(RING_FRAME);
        await settled();
        assertStrictEquals(read, 1);
        body.write(HEARTBEAT_FRAME);
        await settled();
        assertStrictEquals(read, 1);
        body.write(RING_FRAME);
        await settled();
        assertStrictEquals(read, 2);
        await ended(keeper, script);
    } finally {
        release();
    }
});

Deno.test('a run of ring frames in one chunk rings once',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    first.write(OPEN_FRAME, RING_FRAME, RING_FRAME, RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 1);
    // A frame split across two chunks rings as it completes.
    const cut = 7;
    first.write(RING_FRAME.slice(0, cut));
    await settled();
    assertStrictEquals(script.rings, 1);
    first.write(RING_FRAME.slice(cut));
    await settled();
    assertStrictEquals(script.rings, 2);
    // And one split inside its blank line.
    first.write(RING_FRAME.slice(0, -1));
    await settled();
    assertStrictEquals(script.rings, 2);
    first.write(RING_FRAME.slice(-1), RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 3);
    // A heartbeat between two rings makes no second ring.
    first.write(RING_FRAME, HEARTBEAT_FRAME, RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 4);
    await ended(keeper, script);
});

// A chunk holds only the rings the transport joined. Across
// chunks the fold says what a run is: the first ring rings
// at once, and every ring inside the fold after it is one
// owed ring, paid as the fold ends.
Deno.test(
    'a burst of rings rings at once and once when the fold ends',
    async () => {
        const script = scriptedHands();
        script.holdFolds = true;
        const { keeper, first } = await keepingOne(script);
        first.write(OPEN_FRAME);
        for (let chunk = 0; chunk < 10; chunk += 1) {
            first.write(RING_FRAME);
        }
        await settled();
        assertStrictEquals(script.rings, 1);
        assertStrictEquals(script.folds.length, 1);
        foldOf(script, 0).finish();
        await settled();
        assertStrictEquals(script.rings, 2);
        assertStrictEquals(script.folds.length, 2);
        // The paid ring's own fold ends with nothing owed:
        // no ring, and no further wait.
        foldOf(script, 1).finish();
        await settled();
        assertStrictEquals(script.rings, 2);
        assertStrictEquals(script.folds.length, 2);
        assertEquals(waitsOf(script), []);
        await ended(keeper, script);
    },
);

Deno.test('a hide drops an owed ring; shown rings once',
async () => {
    const script = scriptedHands();
    const { keeper } = await owingOne(script);
    keeper.hide();
    assert(foldOf(script, 0).signal.aborted);
    await settled();
    assertStrictEquals(script.rings, 1);
    // Shown: the open's own ring, at once, and no second
    // for the ring the hide dropped.
    const second = openBody();
    const shown = keeper.open('shown');
    openOf(script, 1).answer(second.answer);
    assertStrictEquals(await shown, 'open');
    await settled();
    assertStrictEquals(script.rings, 2);
    assertStrictEquals(script.folds.length, 2);
    // The dropped fold's wait runs out anyway, inside the
    // fold that open began: it pays nothing, and that fold
    // still runs, so a ring now is owed to it.
    foldOf(script, 0).finish();
    await settled();
    second.write(OPEN_FRAME, RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 2);
    assertStrictEquals(script.folds.length, 2);
    foldOf(script, 1).finish();
    await settled();
    assertStrictEquals(script.rings, 3);
    await ended(keeper, script);
});

Deno.test('a ring after the fold ended rings at once', async () => {
    const script = scriptedHands();
    script.holdFolds = true;
    const { keeper, first } = await keepingOne(script);
    first.write(OPEN_FRAME, RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 1);
    foldOf(script, 0).finish();
    await settled();
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(script.folds.length, 1);
    first.write(RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 2);
    assertStrictEquals(script.folds.length, 2);
    await ended(keeper, script);
});

// Every ring goes through the fold, an open's as a frame's.
Deno.test('an open that rings inside a fold is owed', async () => {
    const script = scriptedHands();
    script.holdFolds = true;
    const { keeper, first } = await keepingOne(script);
    first.write(OPEN_FRAME, RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 1);
    // The stream ends, and its reopen opens inside the fold,
    // which neither touched.
    first.end();
    await settled();
    const second = openBody();
    openOf(script, 1).answer(second.answer);
    await settled();
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(foldOf(script, 0).signal.aborted, false);
    foldOf(script, 0).finish();
    await settled();
    assertStrictEquals(script.rings, 2);
    assertStrictEquals(script.folds.length, 2);
    await ended(keeper, script);
});

// A hand-over changes the stream, not what the page is owed.
Deno.test('a hand-over leaves an owed ring to its fold',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await owingOne(script);
    const handed = keeper.handOver();
    const second = openBody();
    openOf(script, 1).answer(second.answer);
    assertStrictEquals(await handed, 'open');
    await settled();
    assert(first.cancelled());
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(foldOf(script, 0).signal.aborted, false);
    foldOf(script, 0).finish();
    await settled();
    assertStrictEquals(script.rings, 2);
    await ended(keeper, script);
});

// A stopped keeper holds no stream, and the page has still
// not read for the ring it was owed.
Deno.test('an owed ring is paid after a stop', async () => {
    const script = scriptedHands();
    const { keeper } = await owingOne(script);
    const handed = keeper.handOver();
    openOf(script, 1).answer(refused(HTTP_FORBIDDEN));
    assertStrictEquals(await handed, 'refused');
    await settled();
    assertEquals(script.stops, ['refused']);
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(foldOf(script, 0).signal.aborted, false);
    foldOf(script, 0).finish();
    await settled();
    assertStrictEquals(script.rings, 2);
    foldOf(script, 1).finish();
    await settled();
    assertStrictEquals(script.rings, 2);
    assertStrictEquals(script.folds.length, 2);
    await ended(keeper, script);
});

// Nothing rings a hidden tab, stopped or not.
Deno.test('a hide after a stop drops an owed ring', async () => {
    const script = scriptedHands();
    const { keeper } = await owingOne(script);
    const handed = keeper.handOver();
    openOf(script, 1).answer(refused(HTTP_FORBIDDEN));
    assertStrictEquals(await handed, 'refused');
    await settled();
    keeper.hide();
    assert(foldOf(script, 0).signal.aborted);
    foldOf(script, 0).finish();
    await settled();
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(script.folds.length, 1);
    // And the keeper is stopped still.
    assertStrictEquals(await keeper.handOver(), 'stopped');
    await ended(keeper, script);
});

Deno.test('an end drops an owed ring', async () => {
    const script = scriptedHands();
    const { keeper } = await owingOne(script);
    keeper.end();
    assert(foldOf(script, 0).signal.aborted);
    // A wait hand that rejects as it is aborted is the
    // abort's own echo: nothing rings and nothing is
    // reported.
    const reported = await uncaughtDuring(async () => {
        foldOf(script, 0).fail(aborted());
        await settled();
    });
    assertEquals(reported, []);
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(script.folds.length, 1);
    await ended(keeper, script);
});

// The fold's wait is the keeper's own, as a backoff's is:
// one that fails while the fold runs is the hand's failure.
Deno.test('a fold whose wait fails is reported', async () => {
    const script = scriptedHands();
    script.holdFolds = true;
    const failure = new Error('the timer threw');
    const { keeper, first } = await keepingOne(script);
    first.write(OPEN_FRAME, RING_FRAME);
    await settled();
    const reported = await uncaughtDuring(async () => {
        foldOf(script, 0).fail(failure);
        await settled();
    });
    assertEquals(reported, [failure]);
    assert(first.cancelled());
    assertStrictEquals(await keeper.handOver(), 'stopped');
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(script.folds.length, 1);
    await ended(keeper, script);
});

// A hand that throws leaves nothing held, the fold's wait
// with the rest: the hands are not called again for a ring
// that was owed.
Deno.test('a hand that throws leaves no fold running', async () => {
    const script = scriptedHands();
    const failure = new Error('the toast threw');
    const { keeper } = await owingOne(script);
    script.stopFailure = failure;
    const reported = await uncaughtDuring(async () => {
        const handed = keeper.handOver();
        openOf(script, 1).answer(refused(HTTP_FORBIDDEN));
        assertStrictEquals(await handed, 'refused');
        await settled();
    });
    assertEquals(reported, [failure]);
    assert(foldOf(script, 0).signal.aborted);
    foldOf(script, 0).finish();
    await settled();
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(script.folds.length, 1);
    await ended(keeper, script);
});

Deno.test('hide closes without counting; shown opens and rings',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    keeper.hide();
    await settled();
    assert(first.cancelled());
    assert(openOf(script, 0).signal.aborted);
    assertStrictEquals(script.opens.length, 1);
    assertEquals(waitsOf(script), []);
    assertEquals(script.stops, []);
    const second = openBody();
    const shown = keeper.open('shown');
    assertStrictEquals(script.opens.length, 2);
    openOf(script, 1).answer(second.answer);
    assertStrictEquals(await shown, 'open');
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(second.cancelled(), false);
    await ended(keeper, script);
});

Deno.test('a hide during a wait reopens nothing', async () => {
    const script = scriptedHands();
    script.holdWaits = true;
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    assertStrictEquals(await head, 'refused');
    await settled();
    assertEquals(waitsOf(script), [1_500]);
    keeper.hide();
    assert(waitOf(script, 0).signal.aborted);
    // A wait hand that runs out anyway reopens nothing.
    waitOf(script, 0).finish();
    await settled();
    assertStrictEquals(script.opens.length, 1);
    // Shown: one open, under a count that starts afresh.
    const shown = keeper.open('shown');
    openOf(script, 1).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    assertStrictEquals(await shown, 'refused');
    await settled();
    assertEquals(waitsOf(script), [1_500, 1_500]);
    keeper.hide();
    // A wait hand that rejects as it is aborted is the
    // abort's own echo: nothing reopens and nothing is
    // reported.
    waitOf(script, 1).fail(aborted());
    await settled();
    assertStrictEquals(script.opens.length, 2);
    assertEquals(script.stops, []);
    await ended(keeper, script);
});

Deno.test('shown again after a stop starts the count afresh',
async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    assertStrictEquals(await head, 'refused');
    await settled();
    openOf(script, 1).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    await settled();
    openOf(script, 2).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    await settled();
    assertEquals(script.stops, ['failed']);
    const shown = keeper.open('shown');
    openOf(script, 3).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    assertStrictEquals(await shown, 'refused');
    await settled();
    // The first failure of three, with its first wait.
    assertEquals(script.stops, ['failed']);
    assertEquals(waitsOf(script), [1_500, 2_500, 1_500]);
    const body = openBody();
    openOf(script, 4).answer(body.answer);
    await settled();
    assertStrictEquals(script.rings, 1);
    await ended(keeper, script);
});

Deno.test('end closes and stays closed', async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    keeper.end();
    await settled();
    assert(first.cancelled());
    assert(openOf(script, 0).signal.aborted);
    // A hide changes nothing: the keeper is ended still.
    keeper.hide();
    assertStrictEquals(await keeper.open('shown'), 'stopped');
    assertStrictEquals(await keeper.handOver(), 'stopped');
    await settled();
    assertStrictEquals(script.opens.length, 1);
    assertEquals(waitsOf(script), []);
    assertEquals(script.stops, []);
    assertStrictEquals(script.rings, 0);
    await ended(keeper, script);
});

Deno.test(
    'hand-over closes the first stream after the second head',
    async () => {
        const script = scriptedHands();
        const { keeper, first } = await keepingOne(script);
        const handed = keeper.handOver();
        assertStrictEquals(script.opens.length, 2);
        // The first stream is the live one until the second
        // answers: it is open, and its ring still rings.
        assertStrictEquals(first.cancelled(), false);
        first.write(OPEN_FRAME, RING_FRAME);
        await settled();
        assertStrictEquals(script.rings, 1);
        const second = openBody();
        openOf(script, 1).answer(second.answer);
        assertStrictEquals(await handed, 'open');
        await settled();
        assert(first.cancelled());
        // The hand-over's own open rings nothing.
        assertStrictEquals(script.rings, 1);
        second.write(OPEN_FRAME, RING_FRAME);
        await settled();
        assertStrictEquals(script.rings, 2);
        assertEquals(waitsOf(script), []);
        assertEquals(script.stops, []);
        await ended(keeper, script);
        assert(second.cancelled());
    },
);

Deno.test(
    'a refused hand-over still closes the first and counts',
    async () => {
        const script = scriptedHands();
        const { keeper, first } = await keepingOne(script);
        const handed = keeper.handOver();
        openOf(script, 1).answer(
            refused(HTTP_SERVICE_UNAVAILABLE),
        );
        assertStrictEquals(await handed, 'refused');
        await settled();
        assert(first.cancelled());
        assertEquals(waitsOf(script), [1_500]);
        // The reopen after it rings as it opens.
        const third = openBody();
        openOf(script, 2).answer(third.answer);
        await settled();
        assertStrictEquals(script.rings, 1);
        await ended(keeper, script);
    },
);

Deno.test('hand-over resolves at the bound', async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    const handed = keeper.handOver();
    boundOf(script, 1).fire();
    assertStrictEquals(await handed, 'bounded');
    await settled();
    assert(openOf(script, 1).signal.aborted);
    assert(first.cancelled());
    assertEquals(waitsOf(script), [1_500]);
    assertStrictEquals(script.opens.length, 3);
    await ended(keeper, script);
});

Deno.test('a hand-over while hidden opens nothing', async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    script.hidden = true;
    assertStrictEquals(await keeper.handOver(), 'hidden');
    assertStrictEquals(script.opens.length, 0);
    assertStrictEquals(script.bounds.length, 0);
    script.hidden = false;
    const body = openBody();
    const shown = keeper.open('shown');
    assertStrictEquals(script.opens.length, 1);
    openOf(script, 0).answer(body.answer);
    assertStrictEquals(await shown, 'open');
    assertStrictEquals(script.rings, 1);
    await ended(keeper, script);
});

// A hand-over on a shown keeper that holds nothing opens,
// as any that finds no stream open does. The page opens
// before it exchanges, so its wiring does not come here;
// the keeper does not lean on that.
Deno.test('a hand-over on an idle keeper opens and rings',
async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const body = openBody();
    const handed = keeper.handOver();
    assertStrictEquals(script.opens.length, 1);
    openOf(script, 0).answer(body.answer);
    assertStrictEquals(await handed, 'open');
    await settled();
    assertStrictEquals(script.rings, 1);
    // And after a hide, which counted nothing: the open
    // that fails here is the first failed open.
    keeper.hide();
    assert(body.cancelled());
    const again = keeper.handOver();
    assertStrictEquals(script.opens.length, 2);
    openOf(script, 1).reject(new TypeError('network'));
    assertStrictEquals(await again, 'failed');
    await settled();
    assertEquals(waitsOf(script), [1_500]);
    await ended(keeper, script);
});

Deno.test(
    'a session-ended open stops at once and says the session'
    + ' ended',
    async () => {
        const script = scriptedHands();
        const keeper = keeperOver(script);
        const head = keeper.open('boot');
        openOf(script, 0).answer(sessionEnded());
        assertStrictEquals(await head, 'refused');
        await settled();
        assertEquals(script.stops, ['session-ended']);
        assertEquals(waitsOf(script), []);
        assertStrictEquals(script.opens.length, 1);
        // Shown again, where the page did not navigate: as
        // after any stop, the count starts afresh.
        const shown = keeper.open('shown');
        openOf(script, 1).answer(
            refused(HTTP_SERVICE_UNAVAILABLE),
        );
        assertStrictEquals(await shown, 'refused');
        await settled();
        assertEquals(script.stops, ['session-ended']);
        assertEquals(waitsOf(script), [1_500]);
        await ended(keeper, script);
    },
);

Deno.test(
    'a session-ended hand-over stops and says the session ended',
    async () => {
        const script = scriptedHands();
        const { keeper, first } = await keepingOne(script);
        const handed = keeper.handOver();
        openOf(script, 1).answer(sessionEnded());
        assertStrictEquals(await handed, 'refused');
        await settled();
        assert(first.cancelled());
        assertEquals(script.stops, ['session-ended']);
        assertEquals(waitsOf(script), []);
        assertStrictEquals(script.opens.length, 2);
        await ended(keeper, script);
    },
);

Deno.test('a rejected open answers failed', async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).reject(new TypeError('network'));
    assertStrictEquals(await head, 'failed');
    await settled();
    assertEquals(waitsOf(script), [1_500]);
    const handed = keeper.handOver();
    openOf(script, 2).reject(new TypeError('network'));
    assertStrictEquals(await handed, 'failed');
    await ended(keeper, script);
});

// A hand-over is no fresh start: its failed open is the
// next in the row it joined, so a token that keeps changing
// over a server that keeps failing still stops at the third.
Deno.test('a failed hand-over carries the count', async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).reject(new TypeError('network'));
    assertStrictEquals(await head, 'failed');
    await settled();
    assertEquals(waitsOf(script), [1_500]);
    // Open 1 is the reopen in flight; the hand-over's open
    // replaces it, and is the second to fail.
    const handed = keeper.handOver();
    openOf(script, 2).reject(new TypeError('network'));
    assertStrictEquals(await handed, 'failed');
    await settled();
    assertEquals(waitsOf(script), [1_500, 2_500]);
    assertEquals(script.stops, []);
    // And over the reopen after that, the third.
    const again = keeper.handOver();
    openOf(script, 4).reject(new TypeError('network'));
    assertStrictEquals(await again, 'failed');
    await settled();
    assertEquals(script.stops, ['failed']);
    assertEquals(waitsOf(script), [1_500, 2_500]);
    assertStrictEquals(script.opens.length, 5);
    await ended(keeper, script);
});

// The signal an open is handed aborts the body too, once
// the head has arrived, so the head's bound must not reach
// it: the bound is released at the head, and one that
// fires anyway ends nothing.
Deno.test('a stream whose head arrived stays open past the bound',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    assertStrictEquals(boundOf(script, 0).released, 1);
    boundOf(script, 0).fire();
    await settled();
    assertStrictEquals(openOf(script, 0).signal.aborted, false);
    assertStrictEquals(first.cancelled(), false);
    first.write(OPEN_FRAME, RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(script.opens.length, 1);
    assertEquals(waitsOf(script), []);
    await ended(keeper, script);
});

// A read that rejects is an end of the stream, judged as a
// close is: a failed open before a heartbeat, and one
// backoff and a reopen after one. Either way it waits, so
// the count shows in the wait after: a second failure in a
// row waits 2 500 ms, and a first 1 500.
Deno.test('a body that errors ends as one that closes does',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    first.write(OPEN_FRAME);
    first.fail(new TypeError('network'));
    await settled();
    assertEquals(waitsOf(script), [1_500]);
    // Before a heartbeat again: the second failed open.
    const second = openBody();
    openOf(script, 1).answer(second.answer);
    await settled();
    assertStrictEquals(script.rings, 1);
    second.fail(new TypeError('network'));
    await settled();
    assertEquals(waitsOf(script), [1_500, 2_500]);
    // After a heartbeat: no failed open, and one backoff.
    const third = openBody();
    openOf(script, 2).answer(third.answer);
    await settled();
    third.write(OPEN_FRAME, HEARTBEAT_FRAME);
    await settled();
    third.fail(new TypeError('network'));
    await settled();
    assertStrictEquals(script.opens.length, 4);
    assertEquals(waitsOf(script), [1_500, 2_500, 1_500]);
    // It counted nothing: the next failure is the first.
    const fourth = openBody();
    openOf(script, 3).answer(fourth.answer);
    await settled();
    assertStrictEquals(script.rings, 3);
    fourth.fail(new TypeError('network'));
    await settled();
    assertEquals(waitsOf(script), [1_500, 2_500, 1_500, 1_500]);
    assertEquals(script.stops, []);
    await ended(keeper, script);
});

// A stream that sends bytes and never a blank line is
// broken: the keeper keeps no more of it than the bound,
// stops reading it, and counts a failed open, a heartbeat
// before it or not. The count shows in the wait after.
Deno.test('a stream that never ends a frame is broken and counts',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    first.write('x'.repeat(UNENDED_FRAME_MAX_LENGTH));
    await settled();
    assertStrictEquals(first.cancelled(), false);
    assertEquals(waitsOf(script), []);
    first.write('x');
    await settled();
    assert(first.cancelled());
    assert(openOf(script, 0).signal.aborted);
    assertEquals(waitsOf(script), [1_500]);
    // Broken again: the second failed open in a row.
    const second = openBody();
    openOf(script, 1).answer(second.answer);
    await settled();
    second.write('x'.repeat(UNENDED_FRAME_MAX_LENGTH + 1));
    await settled();
    assert(second.cancelled());
    assertEquals(waitsOf(script), [1_500, 2_500]);
    // Broken after a heartbeat, which reset the count: the
    // first failed open again.
    const third = openBody();
    openOf(script, 2).answer(third.answer);
    await settled();
    third.write(
        OPEN_FRAME, HEARTBEAT_FRAME,
        'x'.repeat(UNENDED_FRAME_MAX_LENGTH + 1),
    );
    await settled();
    assert(third.cancelled());
    assertEquals(waitsOf(script), [1_500, 2_500, 1_500]);
    // And it was counted: an end before a heartbeat is now
    // the second.
    const fourth = openBody();
    openOf(script, 3).answer(fourth.answer);
    await settled();
    fourth.end();
    await settled();
    assertEquals(waitsOf(script), [1_500, 2_500, 1_500, 2_500]);
    assertEquals(script.stops, []);
    await ended(keeper, script);
});

Deno.test(
    'an open closed before its head answers why, and its late'
    + ' body is cancelled',
    async () => {
        const script = scriptedHands();
        const keeper = keeperOver(script);
        const boot = keeper.open('boot');
        keeper.hide();
        assertStrictEquals(await boot, 'hidden');
        assert(openOf(script, 0).signal.aborted);
        assertStrictEquals(boundOf(script, 0).released, 1);
        // An open hand that answers after its abort hands
        // over a body nobody will read.
        const late = openBody();
        openOf(script, 0).answer(late.answer);
        await settled();
        assert(late.cancelled());
        assertStrictEquals(script.rings, 0);
        assertStrictEquals(script.opens.length, 1);
        const shown = keeper.open('shown');
        keeper.end();
        assertStrictEquals(await shown, 'stopped');
        assert(openOf(script, 1).signal.aborted);
        // The aborted open's own rejection counts nothing.
        openOf(script, 1).reject(aborted());
        await settled();
        assertEquals(waitsOf(script), []);
        assertEquals(script.stops, []);
        await ended(keeper, script);
    },
);

// The quick tab flip: hidden and shown again before the
// first open answered. That open's head is stale when it
// comes, with a new open in flight: it is dropped, and the
// new open is the one whose stream the keeper reads.
Deno.test('a stale head after a hide and a new open is dropped',
async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const boot = keeper.open('boot');
    keeper.hide();
    assertStrictEquals(await boot, 'hidden');
    const shown = keeper.open('shown');
    assertStrictEquals(script.opens.length, 2);
    const stale = openBody();
    openOf(script, 0).answer(stale.answer);
    await settled();
    assert(stale.cancelled());
    assertStrictEquals(script.rings, 0);
    // The open in flight is untouched: its bound is armed.
    assertStrictEquals(boundOf(script, 1).released, 0);
    assertStrictEquals(openOf(script, 1).signal.aborted, false);
    const live = openBody();
    openOf(script, 1).answer(live.answer);
    assertStrictEquals(await shown, 'open');
    await settled();
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(live.cancelled(), false);
    // And it is the stream the keeper reads.
    live.write(OPEN_FRAME, RING_FRAME);
    await settled();
    assertStrictEquals(script.rings, 2);
    assertStrictEquals(script.opens.length, 2);
    await ended(keeper, script);
    assert(live.cancelled());
});

// A chunk the body had already handed over when the keeper
// left it is not read for rings: nothing rings a hidden
// tab.
Deno.test('a frame read as the keeper leaves rings nothing',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    await settled();
    first.write(OPEN_FRAME, RING_FRAME);
    keeper.hide();
    await settled();
    assertStrictEquals(script.rings, 0);
    assertStrictEquals(script.opens.length, 1);
    await ended(keeper, script);
});

// And a body that fails in the turn the keeper leaves it
// rejects its read after the keeper has gone: that end is
// not the keeper's to judge, and reopens nothing.
Deno.test('a body that errors as the keeper leaves counts nothing',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    await settled();
    first.fail(new TypeError('network'));
    keeper.hide();
    await settled();
    assertEquals(waitsOf(script), []);
    assertStrictEquals(script.opens.length, 1);
    assertEquals(script.stops, []);
    await ended(keeper, script);
});

// An open over anything still held lets go of it first: a
// tab told twice that it is shown keeps one stream, and
// whoever awaited the open it replaced is answered by its
// own head.
Deno.test('an open lets go of what an earlier open held',
async () => {
    const script = scriptedHands();
    script.holdWaits = true;
    const { keeper, first } = await keepingOne(script);
    // Over an open stream.
    const second = keeper.open('shown');
    assert(first.cancelled());
    assert(openOf(script, 0).signal.aborted);
    assertStrictEquals(script.opens.length, 2);
    // Over an open in flight.
    const third = keeper.open('shown');
    assert(openOf(script, 1).signal.aborted);
    assertStrictEquals(boundOf(script, 1).released, 1);
    assertStrictEquals(script.opens.length, 3);
    openOf(script, 2).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    assertEquals(
        await Promise.all([second, third]), ['refused', 'refused'],
    );
    await settled();
    // Over a wait.
    assertEquals(waitsOf(script), [1_500]);
    const fourth = keeper.open('shown');
    assert(waitOf(script, 0).signal.aborted);
    assertStrictEquals(script.opens.length, 4);
    waitOf(script, 0).finish();
    await settled();
    assertStrictEquals(script.opens.length, 4);
    const body = openBody();
    openOf(script, 3).answer(body.answer);
    assertStrictEquals(await fourth, 'open');
    await settled();
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(body.cancelled(), false);
    await ended(keeper, script);
    assert(body.cancelled());
});

Deno.test('a hide during a hand-over closes both streams',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    const handed = keeper.handOver();
    keeper.hide();
    assertStrictEquals(await handed, 'hidden');
    await settled();
    assert(first.cancelled());
    assert(openOf(script, 1).signal.aborted);
    assertStrictEquals(script.opens.length, 2);
    assertEquals(waitsOf(script), []);
    await ended(keeper, script);
});

// While a second stream opens, the first's end is no gap
// of its own: the hand-over is its reopen. It counts
// nothing and waits nothing, and the second head, finding
// no stream open, rings as that reopen would have.
Deno.test('a first stream that ends during a hand-over counts'
    + ' nothing',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    const handed = keeper.handOver();
    first.end();
    await settled();
    assertStrictEquals(script.opens.length, 2);
    assertEquals(waitsOf(script), []);
    assertStrictEquals(script.rings, 0);
    const second = openBody();
    openOf(script, 1).answer(second.answer);
    assertStrictEquals(await handed, 'open');
    await settled();
    assertStrictEquals(script.rings, 1);
    assertEquals(script.stops, []);
    await ended(keeper, script);
});

// And so for a first stream that breaks: it is left at
// once, and the hand-over stands, uncounted.
Deno.test('a first stream that breaks during a hand-over counts'
    + ' nothing',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    const handed = keeper.handOver();
    first.write('x'.repeat(UNENDED_FRAME_MAX_LENGTH + 1));
    await settled();
    assert(first.cancelled());
    assert(openOf(script, 0).signal.aborted);
    // The second open is still in flight, to its bound.
    assertStrictEquals(script.opens.length, 2);
    assertStrictEquals(openOf(script, 1).signal.aborted, false);
    assertStrictEquals(boundOf(script, 1).released, 0);
    assertEquals(waitsOf(script), []);
    assertEquals(script.stops, []);
    const second = openBody();
    openOf(script, 1).answer(second.answer);
    assertStrictEquals(await handed, 'open');
    await settled();
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(second.cancelled(), false);
    // Nothing was counted: the second stream's own end,
    // before a heartbeat, is the first failed open.
    second.end();
    await settled();
    assertEquals(waitsOf(script), [1_500]);
    assertEquals(script.stops, []);
    await ended(keeper, script);
});

// A hand-over that finds a stream open closes it and rings
// nothing: no ring was missed. One that finds none stands
// where a reopen would, over a gap in which a ring may have
// been missed, and rings as the reopen would have.
Deno.test('a hand-over that finds no stream open rings',
async () => {
    const script = scriptedHands();
    const { keeper, first } = await keepingOne(script);
    // The stream ends, and its reopen is in flight as the
    // token changes.
    first.end();
    await settled();
    assertStrictEquals(script.opens.length, 2);
    const handed = keeper.handOver();
    assert(openOf(script, 1).signal.aborted);
    const second = openBody();
    openOf(script, 2).answer(second.answer);
    assertStrictEquals(await handed, 'open');
    await settled();
    assertStrictEquals(script.rings, 1);
    // A hand-over that finds that stream open rings nothing.
    const third = openBody();
    const again = keeper.handOver();
    openOf(script, 3).answer(third.answer);
    assertStrictEquals(await again, 'open');
    await settled();
    assert(second.cancelled());
    assertStrictEquals(script.rings, 1);
    // And one over a hand-over still in flight drops the
    // stream that one was keeping, so its head finds none.
    const before = keeper.handOver();
    const over = keeper.handOver();
    assert(third.cancelled());
    assert(openOf(script, 4).signal.aborted);
    const fourth = openBody();
    openOf(script, 5).answer(fourth.answer);
    assertEquals(
        await Promise.all([before, over]), ['open', 'open'],
    );
    await settled();
    assertStrictEquals(script.rings, 2);
    assertStrictEquals(script.opens.length, 6);
    await ended(keeper, script);
});

Deno.test('a hand-over during a wait abandons the wait',
async () => {
    const script = scriptedHands();
    script.holdWaits = true;
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    assertStrictEquals(await head, 'refused');
    await settled();
    const handed = keeper.handOver();
    assert(waitOf(script, 0).signal.aborted);
    assertStrictEquals(script.opens.length, 2);
    waitOf(script, 0).finish();
    await settled();
    assertStrictEquals(script.opens.length, 2);
    const body = openBody();
    openOf(script, 1).answer(body.answer);
    assertStrictEquals(await handed, 'open');
    // It stands where the wait's reopen would have, and
    // rings as that would.
    assertStrictEquals(script.rings, 1);
    await ended(keeper, script);
});

// An open still in flight when a hand-over begins is under
// a token that is gone: it is aborted, and whoever awaits
// its head is answered by the hand-over's. That head finds
// no stream open, so it rings, the boot open's too: a
// hand-over does not ask what it replaced.
Deno.test('an open a hand-over supersedes answers as it does',
async () => {
    const script = scriptedHands();
    const keeper = keeperOver(script);
    const boot = keeper.open('boot');
    const handed = keeper.handOver();
    assert(openOf(script, 0).signal.aborted);
    assertStrictEquals(boundOf(script, 0).released, 1);
    const body = openBody();
    openOf(script, 1).answer(body.answer);
    assertEquals(await Promise.all([boot, handed]), ['open', 'open']);
    assertStrictEquals(script.rings, 1);
    assertStrictEquals(script.opens.length, 2);
    await ended(keeper, script);
});

// A hand that throws is its caller's bug. The keeper lets
// go of what it holds, stops, and reports the error where
// an uncaught one goes; it calls no hand again for it.
Deno.test('a ring hand that throws is reported and nothing'
    + ' stays held',
async () => {
    const script = scriptedHands();
    const failure = new Error('a subscriber threw');
    const { keeper, first } = await keepingOne(script);
    script.ringFailure = failure;
    const inDrain = await uncaughtDuring(async () => {
        first.write(OPEN_FRAME, RING_FRAME);
        await settled();
    });
    assertEquals(inDrain, [failure]);
    assert(first.cancelled());
    assert(openOf(script, 0).signal.aborted);
    assertStrictEquals(await keeper.handOver(), 'stopped');
    // And on the ring an open makes.
    const second = openBody();
    const onOpen = await uncaughtDuring(async () => {
        const shown = keeper.open('shown');
        openOf(script, 1).answer(second.answer);
        assertStrictEquals(await shown, 'open');
        await settled();
    });
    assertEquals(onOpen, [failure]);
    assert(second.cancelled());
    assertStrictEquals(await keeper.handOver(), 'stopped');
    assertStrictEquals(script.opens.length, 2);
    assertEquals(script.stops, []);
    assertEquals(waitsOf(script), []);
    await ended(keeper, script);
});

// The first stream still rings while a second opens, so
// its ring hand can throw with a bound armed.
Deno.test('a hand that throws during a hand-over leaves no'
    + ' bound armed',
async () => {
    const script = scriptedHands();
    const failure = new Error('a subscriber threw');
    const { keeper, first } = await keepingOne(script);
    script.ringFailure = failure;
    const handed = keeper.handOver();
    assertStrictEquals(boundOf(script, 1).released, 0);
    const reported = await uncaughtDuring(async () => {
        first.write(OPEN_FRAME, RING_FRAME);
        assertStrictEquals(await handed, 'stopped');
        await settled();
    });
    assertEquals(reported, [failure]);
    assertStrictEquals(boundOf(script, 1).released, 1);
    assert(openOf(script, 1).signal.aborted);
    assert(first.cancelled());
    // The open the keeper left answers late, with a body.
    const late = openBody();
    openOf(script, 1).answer(late.answer);
    await settled();
    assert(late.cancelled());
    assertStrictEquals(script.opens.length, 2);
    assertEquals(script.stops, []);
    await ended(keeper, script);
});

Deno.test('a stopped hand that throws is reported and nothing'
    + ' stays held',
async () => {
    const script = scriptedHands();
    const failure = new Error('the toast threw');
    script.stopFailure = failure;
    const { keeper, first } = await keepingOne(script);
    const reported = await uncaughtDuring(async () => {
        const handed = keeper.handOver();
        openOf(script, 1).answer(refused(HTTP_FORBIDDEN));
        assertStrictEquals(await handed, 'refused');
        await settled();
    });
    assertEquals(reported, [failure]);
    assertEquals(script.stops, ['refused']);
    assert(first.cancelled());
    assertStrictEquals(await keeper.handOver(), 'stopped');
    assertStrictEquals(script.opens.length, 2);
    await ended(keeper, script);
});

// Where a stop is final the page ends its keeper, and may
// do it from the stopped hand. If that hand then throws,
// the keeper is ended still: being shown again opens
// nothing.
Deno.test('a stopped hand that ends the keeper and throws leaves'
    + ' it ended',
async () => {
    const script = scriptedHands();
    const failure = new Error('the toast threw');
    const keeper: NotificationKeeper = createNotificationKeeper({
        ...script.hands,
        stopped: (why) => {
            script.stops.push(why);
            keeper.end();
            throw failure;
        },
    }, HEAD_BOUND_MS);
    const reported = await uncaughtDuring(async () => {
        const head = keeper.open('boot');
        openOf(script, 0).answer(refused(HTTP_FORBIDDEN));
        assertStrictEquals(await head, 'refused');
        await settled();
    });
    assertEquals(reported, [failure]);
    assertEquals(script.stops, ['refused']);
    assertStrictEquals(await keeper.open('shown'), 'stopped');
    assertStrictEquals(script.opens.length, 1);
    await ended(keeper, script);
});

Deno.test('a wait that fails while the keeper waits is reported',
async () => {
    const script = scriptedHands();
    script.holdWaits = true;
    const failure = new Error('the timer threw');
    const keeper = keeperOver(script);
    const head = keeper.open('boot');
    openOf(script, 0).answer(refused(HTTP_SERVICE_UNAVAILABLE));
    assertStrictEquals(await head, 'refused');
    const reported = await uncaughtDuring(async () => {
        await settled();
        waitOf(script, 0).fail(failure);
        await settled();
    });
    assertEquals(reported, [failure]);
    assertStrictEquals(script.opens.length, 1);
    assertStrictEquals(await keeper.handOver(), 'stopped');
    await ended(keeper, script);
});
