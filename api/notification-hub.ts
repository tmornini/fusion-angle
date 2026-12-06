// The notification hub: the one object a served adapter
// holds for its open streams. It subscribes to the bell
// once, on the first open that needs it; judges both caps;
// rings each stream an event names; and ends every stream
// at its bound, at drain, and when the bell is lost.

import { unauthorizedBearerResponse } from
    './bearer-challenge.ts';
import {
    type Bell,
    type BellHearer,
    BellUnavailable,
} from './db.ts';
import { ACCESS_TTL_SECONDS } from './token-lifetimes.ts';
import {
    HTTP_SERVICE_UNAVAILABLE,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';
import {
    EVENT_STREAM_TYPE,
    HEARTBEAT_FRAME,
    OPEN_FRAME,
    RING_FRAME,
} from '../shared/notification-frames.ts';
import {
    type NotificationEvent,
    notificationEventFromWire,
} from '../shared/notifications.ts';
import {
    type Id,
    MS_PER_SECOND,
    msSinceMonotonic,
} from '../shared/types.ts';

export interface NotificationLimits {
    readonly streamsPerIdentity: number;
    readonly streamsPerProcess: number;
    readonly heartbeatSeconds: number;
}

// What a stream hears for: its token's identity, and the
// one organization the request fence resolved for that
// token, or none.
export interface StreamOpening {
    readonly identityId: Id;
    readonly organizationId: Id | undefined;
    // The token's `exp`, in seconds.
    readonly expiresAt: number;
}

export type StreamEndReason =
    | 'client' | 'expired' | 'drained' | 'bell-lost';

export interface NotificationStreamEnd {
    readonly reason: StreamEndReason;
    readonly durationMs: number;
}

// The ends the server starts; the client's is its cancel.
type ServerEndReason = Exclude<StreamEndReason, 'client'>;

// Set here alone, so it stays out of RESPONSE_HEADERS: no
// replayed sample holds a 429 or a 503.
const RETRY_AFTER_HEADER = 'retry-after';

// `no-transform` asks the edge to pass the stream as it is
// written (RFC 9111 §5.2.2.6).
const STREAM_CACHE_CONTROL = 'no-store, no-transform';

const STREAMS_UNAVAILABLE =
    'notification streams are unavailable';
const IDENTITY_AT_ITS_CAP =
    'too many notification streams for this identity';
const PROCESS_AT_ITS_CAP =
    'too many notification streams in this process';

const FRAME_ENCODER = new TextEncoder();

// Each stream's ending, keyed to the response that carries
// the stream: the listener that logs the request reads it
// from the response it was handed.
const streamEnds =
    new WeakMap<Response, Promise<NotificationStreamEnd>>();

export function notificationStreamEndOf(
    response: Response,
): Promise<NotificationStreamEnd> | undefined {
    return streamEnds.get(response);
}

// One open stream: its frames, its two timers, and its one
// way out. The queue holds one chunk, so the hub holds one
// ring, and no queue, for a stream whose writer has not
// taken the last. The server's writer takes each frame as
// it is enqueued, so a reader past the transport may still
// find a run of rings. Two flags coalesce: `owed` is a ring
// not yet enqueued, `unread` a ring enqueued and not yet
// taken by the writer.
class Stream {
    readonly identityId: Id;
    readonly organizationId: Id | undefined;
    readonly body: ReadableStream<Uint8Array>;
    readonly ended: Promise<NotificationStreamEnd>;
    readonly #openedMs = performance.now();
    readonly #settle: (end: NotificationStreamEnd) => void;
    readonly #forget: (stream: Stream) => void;
    readonly #heartbeat: ReturnType<typeof setInterval>;
    readonly #lifetime: ReturnType<typeof setTimeout>;
    // Assigned by `start`, which the ReadableStream
    // constructor calls before it returns.
    #controller!: ReadableStreamDefaultController<Uint8Array>;
    #owed = false;
    #unread = false;
    #left = false;

    constructor(
        opening: StreamOpening,
        lifeMs: number,
        heartbeatMs: number,
        forget: (stream: Stream) => void,
    ) {
        this.identityId = opening.identityId;
        this.organizationId = opening.organizationId;
        this.#forget = forget;
        const ending =
            Promise.withResolvers<NotificationStreamEnd>();
        this.ended = ending.promise;
        this.#settle = ending.resolve;
        this.body = new ReadableStream<Uint8Array>(
            {
                start: (controller) => {
                    this.#controller = controller;
                    this.#send(OPEN_FRAME);
                },
                pull: () => {
                    this.#pulled();
                },
                cancel: () => {
                    this.#leave('client');
                },
            },
            { highWaterMark: 1 },
        );
        this.#heartbeat = setInterval(() => {
            this.#beat();
        }, heartbeatMs);
        this.#lifetime = setTimeout(() => {
            this.end('expired');
        }, lifeMs);
    }

    // One ring waiting is enough: a second before the
    // writer takes the first is dropped.
    ring(): void {
        if (this.#owed || this.#unread) {
            return;
        }
        if (!this.#hasRoom()) {
            this.#owed = true;
            return;
        }
        // Set before the enqueue: `pull` can run inside
        // it, and clears the flag for a ring handed
        // straight to a waiting read.
        this.#unread = true;
        this.#send(RING_FRAME);
    }

    // The server ends the stream. It cannot cancel a body
    // the response has locked, so it closes the controller
    // and then leaves.
    end(reason: ServerEndReason): void {
        this.#controller.close();
        this.#leave(reason);
    }

    // The writer took the queue's chunk, so no ring is
    // unread, and an owed one goes now.
    #pulled(): void {
        this.#unread = false;
        if (this.#owed) {
            this.#owed = false;
            this.#unread = true;
            this.#send(RING_FRAME);
        }
    }

    // A write to a silent stream: it keeps the edge from
    // closing the stream and finds a peer that has gone. A
    // full queue already holds a frame nobody has taken.
    #beat(): void {
        if (this.#hasRoom()) {
            this.#send(HEARTBEAT_FRAME);
        }
    }

    // Every end comes here: the client's cancel, the
    // bound, the drain, and a lost bell. A second call for
    // one stream returns at once, as when a client cancels
    // a stream the server closed behind an unread frame.
    #leave(reason: StreamEndReason): void {
        if (this.#left) {
            return;
        }
        this.#left = true;
        clearInterval(this.#heartbeat);
        clearTimeout(this.#lifetime);
        this.#forget(this);
        this.#settle({
            reason,
            durationMs: msSinceMonotonic(this.#openedMs),
        });
    }

    // A full queue has no room, and neither has a stream
    // that is closed or, at null, errored.
    #hasRoom(): boolean {
        const room = this.#controller.desiredSize;
        return room !== null && room > 0;
    }

    // Each frame is encoded for its own chunk: a reader
    // owns the bytes it is handed.
    #send(frame: string): void {
        this.#controller.enqueue(FRAME_ENCODER.encode(frame));
    }
}

// The event a payload names. undefined: our own producer
// malformed it, as text that is no JSON or as JSON that is
// no event. Neither error is kept: the second's message
// carries the payload.
function eventOf(
    payload: string,
): NotificationEvent | undefined {
    let wire: unknown;
    try {
        wire = JSON.parse(payload);
    } catch {
        return undefined;
    }
    try {
        return notificationEventFromWire(wire);
    } catch {
        return undefined;
    }
}

// A stream hears three things and no more: its identity,
// its one organization, and a `full` event, which names
// everybody.
function hears(
    stream: Stream,
    event: NotificationEvent,
): boolean {
    if (event.kind === 'full') {
        return true;
    }
    return event.identityIds.includes(stream.identityId)
        || (stream.organizationId !== undefined
            && event.organizationIds.includes(
                stream.organizationId,
            ));
}

export class NotificationHub {
    readonly #limits: NotificationLimits;
    readonly #bell: Bell;
    // Every open stream, by identity. This is the record a
    // cap reads: nothing counts beside it.
    readonly #streams = new Map<Id, Set<Stream>>();
    // The hub's one subscription: the attempt the first
    // open in need makes and every open awaits. Forgotten
    // when it is refused, when the bell is lost, and at
    // release, so an open that awaited it can tell.
    #subscription: Promise<() => void> | undefined;
    #released = false;
    // One hearer for the hub's life: the bell releases by
    // the hearer's identity.
    readonly #hearer: BellHearer = {
        ring: (payload) => {
            this.#ring(payload);
        },
        lost: () => {
            this.#lost();
        },
    };

    constructor(limits: NotificationLimits, bell: Bell) {
        this.#limits = limits;
        this.#bell = bell;
    }

    // A 200 whose body is the stream; a 429 over a cap; a
    // 503 while the bell cannot be heard or once the hub
    // is released; the gate's 401 for a token that expired
    // while the open waited. Each 429 and 503 carries
    // Retry-After.
    async open(opening: StreamOpening): Promise<Response> {
        if (this.#released) {
            return this.#refusal(
                HTTP_SERVICE_UNAVAILABLE, STREAMS_UNAVAILABLE,
            );
        }
        this.#subscription ??=
            this.#bell.subscribeBell(this.#hearer);
        const subscription = this.#subscription;
        try {
            await subscription;
        } catch (error) {
            // A refused attempt holds no place and is
            // forgotten, so the next open attempts anew.
            if (this.#subscription === subscription) {
                this.#subscription = undefined;
            }
            if (error instanceof BellUnavailable) {
                return this.#refusal(
                    HTTP_SERVICE_UNAVAILABLE,
                    STREAMS_UNAVAILABLE,
                );
            }
            throw error;
        }
        // The hub was released, or the bell lost, during
        // the wait: each forgot this subscription.
        if (this.#subscription !== subscription) {
            return this.#refusal(
                HTTP_SERVICE_UNAVAILABLE, STREAMS_UNAVAILABLE,
            );
        }
        // Read once, on the clock the stream's timers run
        // on: the gate's own rule, `now >= exp`, and the
        // delay the stream ends after.
        const remainingMs =
            opening.expiresAt * MS_PER_SECOND - Date.now();
        if (remainingMs <= 0) {
            return unauthorizedBearerResponse('expired');
        }
        // No await from here to the stream's entry, so no
        // other open is judged between the two.
        const identityStreams =
            this.#streams.get(opening.identityId);
        if (identityStreams !== undefined
            && identityStreams.size
                >= this.#limits.streamsPerIdentity) {
            return this.#refusal(
                HTTP_TOO_MANY_REQUESTS, IDENTITY_AT_ITS_CAP,
            );
        }
        if (this.#streamCount()
            >= this.#limits.streamsPerProcess) {
            return this.#refusal(
                HTTP_TOO_MANY_REQUESTS, PROCESS_AT_ITS_CAP,
            );
        }
        return this.#enter(opening, Math.min(
            remainingMs, ACCESS_TTL_SECONDS * MS_PER_SECOND,
        ));
    }

    // Ends every stream, releases the bell, and refuses
    // every later open.
    release(): void {
        this.#released = true;
        for (const stream of this.#everyStream()) {
            stream.end('drained');
        }
        const subscription = this.#subscription;
        this.#subscription = undefined;
        // An attempt still in flight is released when it
        // lands. One that is refused holds nothing: the
        // open that awaited it answers the refusal.
        subscription?.then(
            (releaseBell) => {
                releaseBell();
            },
            () => {},
        );
    }

    // The stream lives to the earlier of its token's `exp`
    // and one access lifetime from now, so no bearer holds
    // a stream longer than an access token lives.
    #enter(opening: StreamOpening, lifeMs: number): Response {
        const stream = new Stream(
            opening,
            lifeMs,
            this.#limits.heartbeatSeconds * MS_PER_SECOND,
            (left) => {
                this.#forget(left);
            },
        );
        const identityStreams =
            this.#streams.get(opening.identityId);
        if (identityStreams === undefined) {
            this.#streams.set(
                opening.identityId, new Set([stream]),
            );
        } else {
            identityStreams.add(stream);
        }
        const response = new Response(stream.body, {
            headers: {
                'content-type': EVENT_STREAM_TYPE,
                'cache-control': STREAM_CACHE_CONTROL,
            },
        });
        streamEnds.set(response, stream.ended);
        return response;
    }

    // An identity with no stream left keeps no entry.
    #forget(stream: Stream): void {
        const identityStreams =
            this.#streams.get(stream.identityId)!;
        identityStreams.delete(stream);
        if (identityStreams.size === 0) {
            this.#streams.delete(stream.identityId);
        }
    }

    // The record's size, summed where it lies: the hub
    // keeps no counter beside it.
    #streamCount(): number {
        let count = 0;
        for (const identityStreams of this.#streams.values()) {
            count += identityStreams.size;
        }
        return count;
    }

    // A copy: a stream that ends leaves the record this
    // reads.
    #everyStream(): Stream[] {
        return [...this.#streams.values()].flatMap(
            (identityStreams) => [...identityStreams],
        );
    }

    #ring(payload: string): void {
        const event = eventOf(payload);
        if (event === undefined) {
            // The length alone: the payload can carry ids.
            console.error('notification payload malformed', {
                length: payload.length,
            });
            return;
        }
        for (const stream of this.#everyStream()) {
            if (hears(stream, event)) {
                stream.ring();
            }
        }
    }

    // The bell released this hearer as it lost it. The
    // release the hub held is dropped and never called: it
    // releases by the hearer, and would silence the next
    // subscription.
    #lost(): void {
        this.#subscription = undefined;
        for (const stream of this.#everyStream()) {
            stream.end('bell-lost');
        }
    }

    // A refused client waits one heartbeat before it asks
    // again.
    #refusal(status: number, error: string): Response {
        return Response.json({ error }, {
            status,
            headers: {
                [RETRY_AFTER_HEADER]:
                    String(this.#limits.heartbeatSeconds),
            },
        });
    }
}
