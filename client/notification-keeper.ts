import {
    HTTP_INTERNAL_ERROR,
    HTTP_TOO_MANY_REQUESTS,
    HTTP_UNAUTHORIZED,
} from '../shared/http-errors.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    HEARTBEAT_FRAME,
    RING_FRAME,
} from '../shared/notification-frames.ts';
import { MS_PER_SECOND } from '../shared/types.ts';
import type { HttpStream } from './http-facade.ts';

// The page's half of the notification stream: a keeper
// holds one stream open while the tab is shown, rings the
// tab's channels when the stream says "read again", and
// reopens it when it ends. Everything it touches comes
// through its hands, so it holds no timer, no clock, no
// document, and no transport of its own, and every state
// it keeps is one keeper's.
//
// It holds one thing at a time: an open in flight, an open
// stream, or a wait before a reopen. An open lets go of
// what an earlier call held. A hand-over keeps an open
// stream reading until its own open is answered, then lets
// go of it, and lets go of anything else at once. Hide and
// end let go and open nothing. Letting go aborts the open,
// cancels the body, abandons the wait, and releases the
// bound, and counts nothing.
//
// A head rings where it opens over a gap, in which a ring
// may have been missed: every head's but the boot open's,
// which the page's first reads cover, and a hand-over's
// that finds its first stream still open, which closes it
// having missed nothing.
//
// A failed open is counted: a rejected open, one the bound
// aborts, a 401, a 429, a 5xx, a stream that ends before
// its first heartbeat, and a stream that passes
// UNENDED_FRAME_MAX_LENGTH without ending a frame. Each
// waits and reopens; the third with no heartbeat between
// stops the keeper. A heartbeat resets the count. A stream
// that ends after one counts nothing, and waits one backoff
// before it reopens, so the wait is what paces a keeper
// whose streams keep ending.
//
// Beside that it holds at most one fold, which every ring
// goes through. With none running a ring rings at once and
// starts one, a wait of RING_FOLD_MS. A ring inside it is
// owed, however many, and paid as it ends, which starts the
// next; with none owed the fold is over. So the page reads
// at once, then at most once a fold while rings keep
// arriving. Hide, end, and a fault drop the fold and the
// ring it owes. Nothing else the keeper does touches it: a
// ring owed as a stream ends, a hand-over opens, or the
// keeper stops, told through `stopped`, is still paid.

export interface Bound {
    readonly signal: AbortSignal;   // aborts at the bound
    release(): void;                // clears its timer
}

// What the keeper asks of its hands. `open` may ignore its
// signal: an answer that comes after the keeper left is
// dropped, and its body cancelled. `wait` may resolve or
// reject as its signal aborts: either is ignored. Each
// `Bound` is released exactly once, and one that fires
// after its release ends nothing. A hand that throws, or a
// `wait` that rejects while the keeper still waits on it,
// is the caller's bug: the keeper lets go of everything,
// its fold too, stops, and hands the error to
// `reportError`. `open` is the exception: one that throws
// has rejected, and a rejection is a failed open.
export interface KeeperHands {
    // Rejects only with a failure the hand has already
    // reported: the keeper counts it and keeps no reason.
    open(signal: AbortSignal): Promise<HttpStream>;
    hidden(): boolean;              // document.hidden
    ring(): void;                   // ringSubscriptionChannels
    wait(ms: number, signal: AbortSignal): Promise<void>;
    bound(ms: number): Bound;
    random(): number;               // [0, 1)
    stopped(why: 'failed' | 'refused' | 'session-ended'): void;
}

// open: a head arrived; refused: a non-2xx, or a
// session-ended; bounded: the bound fired first; failed:
// the open rejected; hidden: nothing opened (a hand-over
// while hidden, or a hide before the head); stopped: the
// keeper has stopped or ended
export type HeadOutcome =
    | 'open' | 'refused' | 'bounded' | 'failed'
    | 'hidden' | 'stopped';

export interface NotificationKeeper {
    // Opens; resolves at the head, a refusal, or the
    // bound. 'boot' rings nothing on open; 'shown' and
    // every reopen ring once on open. The count starts
    // afresh.
    open(cause: 'boot' | 'shown'): Promise<HeadOutcome>;
    // Opens a second stream under the hands' current
    // token, to the same bound, then closes the first;
    // no ring, unless no first stream was open at the
    // second head. The count carries on.
    handOver(): Promise<HeadOutcome>;
    hide(): void;    // closes; abandons a wait; no count
    end(): void;     // closes and stays closed
}

export const FAILED_OPENS_BEFORE_STOP = 3;
export const REOPEN_BACKOFF_MS = 1_000;
export const REOPEN_JITTER_MS = 1_000;

// The longest wait a Retry-After is given. The number
// comes from outside, and a shown tab that waits on it has
// no stream and no toast.
export const RETRY_AFTER_MAX_MS = 300_000;

// How long after a ring the next waits. A chunk joins only
// the rings the transport joined, and each ring starts a
// read in every subscriber, so across chunks time is what
// says a run of rings is one.
export const RING_FOLD_MS = 1_000;

// The most of a frame not yet ended that a drain keeps. The
// server's longest frame is 24 characters, so a stream past
// this with no blank line is broken, and nothing it sends
// makes the keeper hold more.
export const UNENDED_FRAME_MAX_LENGTH = 1_024;

// The blank line that ends a frame.
const FRAME_END = '\n\n';

// Retry-After's delay-seconds form (RFC 9110 §10.2.3).
const DELAY_SECONDS = /^[0-9]+$/;

type Stop = Parameters<KeeperHands['stopped']>[0];

type Answer = (outcome: HeadOutcome) => void;

// An open stream: its body's reader, and the controller
// whose signal opened it and can still abort it.
interface Stream {
    readonly reader: ReadableStreamDefaultReader<Uint8Array>;
    readonly controller: AbortController;
}

// An open in flight, to its bound. `rings` says its head
// rings where it finds no stream open: every open's does
// but the boot's.
interface Opening {
    readonly controller: AbortController;
    readonly bound: Bound;
    readonly onBound: () => void;
    readonly rings: boolean;
}

// What the keeper holds. `idle` holds nothing and has not
// stopped: before the first open, and while hidden. An
// opening's `first` is the stream a hand-over is replacing:
// it stays held, and still rings, until the open is
// answered or the stream itself is over.
type State =
    | { readonly kind: 'idle' }
    | {
        readonly kind: 'opening';
        readonly opening: Opening;
        readonly first: Stream | undefined;
    }
    | { readonly kind: 'open'; readonly stream: Stream }
    | { readonly kind: 'waiting'; readonly wait: AbortController }
    | { readonly kind: 'stopped' }
    | { readonly kind: 'ended' };

// The fold a ring started: its wait, and whether a ring
// given since is owed.
interface Fold {
    readonly wait: AbortController;
    readonly owed: boolean;
}

const IDLE: State = { kind: 'idle' };
const STOPPED: State = { kind: 'stopped' };
const ENDED: State = { kind: 'ended' };

// A refusal the server may answer otherwise next time, and
// so a failed open. Any other refusal is final for this
// session.
function refusalIsTransient(status: number): boolean {
    return status === HTTP_UNAUTHORIZED
        || status === HTTP_TOO_MANY_REQUESTS
        || status >= HTTP_INTERNAL_ERROR;
}

// The wait a refusal asks for, where it asks in seconds,
// and RETRY_AFTER_MAX_MS at most: digits past what a number
// holds read as Infinity, which the cap takes too. Its
// other form is a date, which needs a clock the keeper does
// not hold: that refusal backs off as one with no
// Retry-After does.
function retryAfterMsOf(
    message: HttpMessage<unknown>,
): number | undefined {
    const field = message.query('header.retry-after');
    if (!field.exists()) return undefined;
    const text = field.toText();
    return DELAY_SECONDS.test(text)
        ? Math.min(Number(text) * MS_PER_SECOND, RETRY_AFTER_MAX_MS)
        : undefined;
}

// Stop reading a body the keeper is leaving. A cancel
// rejects only with the error of a body that had already
// failed, which is the end the keeper asked for, or with
// its source's own failure to cancel, where the abort its
// caller makes beside it is the release that still holds.
// Either way the keeper has left the body and counts
// nothing for it.
function cancelBody(body: { cancel(): Promise<void> }): void {
    body.cancel().catch(() => {});
}

export function createNotificationKeeper(
    hands: KeeperHands,
    headTimeoutMs: number,
): NotificationKeeper {
    let state: State = IDLE;
    // Consecutive failed opens.
    let failures = 0;
    // Who awaits the next head: the callers of open and
    // handOver not yet answered. An open that supersedes
    // one in flight inherits its callers.
    let heads: readonly Answer[] = [];
    // The fold that is running, where one is.
    let fold: Fold | undefined;

    function answerHeads(outcome: HeadOutcome): void {
        const awaiting = heads;
        heads = [];
        for (const answer of awaiting) {
            answer(outcome);
        }
    }

    // Nobody awaits what the keeper starts for itself. An
    // expected failure never reaches here: each is judged
    // where it happens. What does is a hand that threw, and
    // `fault` answers it. A fault that itself fails is
    // reported too, so no promise here rejects unheard.
    function detached(work: Promise<void>): void {
        work.catch(fault).catch(reportError);
    }

    // A hand that threw is its caller's bug: let go of
    // everything, the fold and a ring it owes with the
    // rest, stop, and report the error where an uncaught
    // one goes. The stopped hand is not told: no reason it
    // takes names this, and it may be the hand that threw.
    function fault(error: unknown): void {
        try {
            answerHeads('stopped');
            dropFold();
            leaveHeld(state.kind === 'ended' ? ENDED : STOPPED);
        } finally {
            reportError(error);
        }
    }

    // Cancel before abort: the pending read then ends
    // rather than fails, and the abort still releases a
    // request whose body would not cancel.
    function leave(stream: Stream): void {
        cancelBody(stream.reader);
        stream.controller.abort();
    }

    // A stream the keeper still reads: the open one, or the
    // one a hand-over has not yet replaced.
    function holds(stream: Stream): boolean {
        return (state.kind === 'open' && state.stream === stream)
            || (state.kind === 'opening' && state.first === stream);
    }

    // An opening is over, however it went: its bound can no
    // longer fire, and the stream it was replacing is left.
    // The release comes last, being a hand's.
    function settle(
        opening: Opening,
        first: Stream | undefined,
    ): void {
        opening.bound.signal.removeEventListener(
            'abort', opening.onBound,
        );
        if (first !== undefined) {
            leave(first);
        }
        opening.bound.release();
    }

    // Let go of whatever is held and move to `next`.
    function leaveHeld(next: State): void {
        const held = state;
        state = next;
        if (held.kind === 'opening') {
            held.opening.controller.abort();
            settle(held.opening, held.first);
        } else if (held.kind === 'open') {
            leave(held.stream);
        } else if (held.kind === 'waiting') {
            held.wait.abort();
        }
    }

    // An open hand that throws is one that rejected, and
    // under the same contract: the hand has reported why.
    function opened(signal: AbortSignal): Promise<HttpStream> {
        return new Promise((resolve) => {
            resolve(hands.open(signal));
        });
    }

    function waited(
        ms: number,
        signal: AbortSignal,
    ): Promise<void> {
        return new Promise((resolve) => {
            resolve(hands.wait(ms, signal));
        });
    }

    // Every ring the keeper gives, a frame's or an open's.
    // With no fold running it rings, and a fold runs from
    // then; inside one it is owed. A fold starts only where
    // none runs, so there is never a second. Its wait is
    // begun before the hand is called, so whatever the hand
    // does, a drop finds a wait to abandon.
    function ring(): void {
        if (fold !== undefined) {
            fold = { wait: fold.wait, owed: true };
            return;
        }
        const wait = new AbortController();
        fold = { wait, owed: false };
        // This fold, while it is the one that runs.
        const running = (): Fold | undefined =>
            fold !== undefined && fold.wait === wait
                ? fold
                : undefined;
        detached(waited(RING_FOLD_MS, wait.signal).then(
            () => {
                // The fold's time ran out. An owed ring is
                // paid, and starts the next fold; with none
                // owed there is no fold. So a fold follows
                // a fold only where a ring arrived inside
                // it.
                const ended = running();
                if (ended === undefined) return;
                fold = undefined;
                if (ended.owed) {
                    ring();
                }
            },
            (error: unknown) => {
                // As a backoff's wait: the echo of a drop's
                // abort, or the hand's failure while the
                // fold still runs.
                if (running() !== undefined) {
                    throw error;
                }
            },
        ));
        hands.ring();
    }

    // Stop folding, and drop a ring that was owed.
    function dropFold(): void {
        const held = fold;
        fold = undefined;
        if (held !== undefined) {
            held.wait.abort();
        }
    }

    // Begin an open under `bound`. The signal the open is
    // handed is the keeper's own, since it aborts the body
    // too once the head arrives: the bound reaches it only
    // through a listener that `settle` removes.
    function start(
        bound: Bound,
        rings: boolean,
        first: Stream | undefined,
    ): void {
        const controller = new AbortController();
        const opening: Opening = {
            controller,
            bound,
            rings,
            onBound: () => {
                try {
                    boundFired();
                } catch (error) {
                    fault(error);
                }
            },
        };
        state = { kind: 'opening', opening, first };
        bound.signal.addEventListener('abort', opening.onBound);
        detached(opened(controller.signal).then(
            (answered) => {
                headArrived(opening, answered);
            },
            () => {
                // The reason is dropped here on purpose.
                // The hand reported it before it rejected,
                // and all the keeper does with a failed
                // open is count it.
                openRejected(opening);
            },
        ));
    }

    function headArrived(
        opening: Opening,
        answered: HttpStream,
    ): void {
        if (state.kind !== 'opening' || state.opening !== opening) {
            // The keeper left this open before its head. A
            // body it is handed anyway is still its own to
            // cancel.
            if (answered.kind === 'open') {
                cancelBody(answered.body);
            }
            return;
        }
        const { first } = state;
        if (answered.kind === 'open') {
            const stream: Stream = {
                reader: answered.body.getReader(),
                controller: opening.controller,
            };
            state = { kind: 'open', stream };
            settle(opening, first);
            answerHeads('open');
            // A head that finds a stream open closes it, and
            // no ring was missed between the two. One that
            // finds none opens over a gap, and rings for
            // what the gap may have missed.
            if (opening.rings && first === undefined) {
                ring();
            }
            detached(drain(stream));
            return;
        }
        state = IDLE;
        settle(opening, first);
        answerHeads('refused');
        if (answered.kind === 'session-ended') {
            stop('session-ended');
            return;
        }
        const status = answered.message.query('status').toNumber();
        if (refusalIsTransient(status)) {
            failed(retryAfterMsOf(answered.message));
            return;
        }
        stop('refused');
    }

    // Whatever an open rejects with, it is a failed open,
    // and the count is what says so: saying why is the
    // hand's, and done. One the keeper had already left
    // rejects with its own abort.
    function openRejected(opening: Opening): void {
        if (state.kind !== 'opening' || state.opening !== opening) {
            return;
        }
        const { first } = state;
        state = IDLE;
        settle(opening, first);
        answerHeads('failed');
        failed(undefined);
    }

    // Only the opening in flight has a listener on its
    // bound, so the one held is the one whose bound fired.
    function boundFired(): void {
        leaveHeld(IDLE);
        answerHeads('bounded');
        failed(undefined);
    }

    // Count a failed open, then wait and reopen, or stop at
    // the third in a row. The count bounds the reopens that
    // follow a failed open.
    function failed(retryAfterMs: number | undefined): void {
        failures += 1;
        if (failures >= FAILED_OPENS_BEFORE_STOP) {
            stop('failed');
            return;
        }
        reopenAfter(retryAfterMs === undefined
            ? REOPEN_BACKOFF_MS * 2 ** (failures - 1)
            : retryAfterMs);
    }

    // Wait a backoff and its jitter, then reopen, ringing
    // on open. The keeper reopens nowhere else, so each of
    // its own opens costs a wait: that is the bound on the
    // reopens a heartbeat keeps the count from bounding.
    function reopenAfter(backoffMs: number): void {
        const ms = backoffMs + hands.random() * REOPEN_JITTER_MS;
        const wait = new AbortController();
        state = { kind: 'waiting', wait };
        const waiting = (): boolean =>
            state.kind === 'waiting' && state.wait === wait;
        detached(waited(ms, wait.signal).then(
            () => {
                if (waiting()) {
                    start(
                        hands.bound(headTimeoutMs), true, undefined,
                    );
                }
            },
            (error: unknown) => {
                // An abandoned wait may reject as its
                // signal aborts, which is the abort's own
                // echo. One that rejects while the keeper
                // still waits is the hand's failure.
                if (waiting()) {
                    throw error;
                }
            },
        ));
    }

    // The state says the keeper holds nothing before the
    // hand is told, so a hand that throws leaves nothing
    // held.
    function stop(why: Stop): void {
        state = STOPPED;
        hands.stopped(why);
    }

    // Read frames until the body ends or the keeper leaves
    // it. A chunk that completes one ring frame or more
    // rings once: past the transport a reader may find a
    // run of rings, and reads once for them, as the fold
    // then does for a run across chunks. The loop ends
    // with the body: at its close, its error, its cancel,
    // or the bound on an unended frame.
    async function drain(stream: Stream): Promise<void> {
        const decoder = new TextDecoder();
        let unended = '';
        let heard = false;
        for (;;) {
            let chunk: ReadableStreamReadResult<Uint8Array>;
            try {
                chunk = await stream.reader.read();
            } catch {
                // A body that errors has ended, and is
                // judged as one that closed.
                streamEnded(stream, heard);
                return;
            }
            if (!holds(stream)) return;
            if (chunk.done) {
                streamEnded(stream, heard);
                return;
            }
            const text = unended
                + decoder.decode(chunk.value, { stream: true });
            // Through its last blank line the text is whole
            // frames; the rest is a frame not yet ended.
            const lastEnd = text.lastIndexOf(FRAME_END);
            const whole = lastEnd === -1
                ? 0
                : lastEnd + FRAME_END.length;
            const frames = text.slice(0, whole).split(FRAME_END)
                .map((frame) => frame + FRAME_END);
            unended = text.slice(whole);
            if (frames.includes(HEARTBEAT_FRAME)) {
                heard = true;
                failures = 0;
            }
            if (frames.includes(RING_FRAME)) {
                ring();
            }
            if (unended.length > UNENDED_FRAME_MAX_LENGTH) {
                streamBroke(stream);
                return;
            }
        }
    }

    // A stream ended. The open one, before a heartbeat, is
    // a failed open; after one it counts nothing, and waits
    // the first backoff all the same. One a hand-over is
    // replacing counts nothing and waits nothing, since the
    // hand-over is its reopen: it is forgotten, so the
    // second head finds no stream open.
    function streamEnded(stream: Stream, heard: boolean): void {
        if (state.kind === 'opening' && state.first === stream) {
            state = {
                kind: 'opening',
                opening: state.opening,
                first: undefined,
            };
            return;
        }
        if (state.kind !== 'open' || state.stream !== stream) {
            return;
        }
        state = IDLE;
        if (heard) {
            reopenAfter(REOPEN_BACKOFF_MS);
            return;
        }
        failed(undefined);
    }

    // A stream that sends no blank line is left, and is
    // then one that ended before a heartbeat, whatever it
    // sent before.
    function streamBroke(stream: Stream): void {
        leave(stream);
        streamEnded(stream, false);
    }

    return {
        open(cause) {
            return new Promise<HeadOutcome>((answer) => {
                if (state.kind === 'ended') {
                    answer('stopped');
                    return;
                }
                const bound = hands.bound(headTimeoutMs);
                leaveHeld(IDLE);
                failures = 0;
                start(bound, cause === 'shown', undefined);
                heads = [...heads, answer];
            });
        },
        handOver() {
            return new Promise<HeadOutcome>((answer) => {
                if (state.kind === 'ended'
                    || state.kind === 'stopped') {
                    answer('stopped');
                    return;
                }
                if (hands.hidden()) {
                    answer('hidden');
                    return;
                }
                const bound = hands.bound(headTimeoutMs);
                if (state.kind === 'open') {
                    start(bound, true, state.stream);
                } else {
                    leaveHeld(IDLE);
                    start(bound, true, undefined);
                }
                heads = [...heads, answer];
            });
        },
        hide() {
            // Nothing rings a hidden tab, stopped or not.
            dropFold();
            if (state.kind === 'stopped' || state.kind === 'ended') {
                return;
            }
            answerHeads('hidden');
            leaveHeld(IDLE);
        },
        end() {
            answerHeads('stopped');
            dropFold();
            leaveHeld(ENDED);
        },
    };
}
