// The preload `./bin/test` gives every memory file, taken
// here by import: `./bin/test postgres` runs none, and a
// minted token needs the signing key.
import '../hmac-test-key.ts';
import { assert, assertStrictEquals } from '@std/assert';
import {
    mintAccessToken,
    TOKEN_AUDIENCE,
} from '../../api/access-token.ts';
import type { NotificationLimits } from
    '../../api/notification-hub.ts';
import { ACCESS_TTL_SECONDS } from
    '../../api/token-lifetimes.ts';
import { OPEN_FRAME } from '../../shared/notification-frames.ts';
import { type Id, nowEpochSeconds } from
    '../../shared/types.ts';

// Caps small enough to reach in a test: a third stream of
// one identity is refused, and a fourth in the process.
export const TEST_NOTIFICATION_LIMITS: NotificationLimits = {
    streamsPerIdentity: 2,
    streamsPerProcess: 3,
    heartbeatSeconds: 20,
};

// A bearer for a stream: issued now, for one access
// lifetime, so its `exp` is the bound a stream ends at. A
// test that ticks installs its fake time before it mints.
// `organization` is the claim the fence resolves; with
// none the token is flat. `organizations` is what the
// claims list: the one organization unless a test names
// its own, and the token holds the member role in each,
// which is all a stream's open asks.
export function streamToken(
    sub: Id,
    organization?: Id,
    organizations?: readonly Id[],
): Promise<string> {
    const listed = organizations
        ?? (organization === undefined ? [] : [organization]);
    return mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub,
        roles: listed.map((id) => 'member:' + id),
        name: 'Demo',
        ...(organization !== undefined ? { organization } : {}),
        organizations: listed,
        iat: nowEpochSeconds(),
        ttlSeconds: ACCESS_TTL_SECONDS,
        jti: 'stream-' + sub,
    });
}

const FRAME_END = '\n\n';

// Stateless: every frame is ASCII, so no read ends inside a
// character.
const FRAME_DECODER = new TextDecoder();

// What each reader was handed past the frame it last
// returned: real HTTP keeps no chunk boundary, so one read
// can end mid-frame or hold the start of the next.
const unreturned = new WeakMap<
    ReadableStreamDefaultReader<Uint8Array>, string
>();

// One frame, through its blank line. A stream that ends
// before one fails the test that asked.
export async function nextFrame(
    reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<string> {
    let text = unreturned.get(reader) ?? '';
    for (;;) {
        const end = text.indexOf(FRAME_END);
        if (end !== -1) {
            const through = end + FRAME_END.length;
            unreturned.set(reader, text.slice(through));
            return text.slice(0, through);
        }
        const { done, value } = await reader.read();
        if (done) {
            throw new Error('the stream ended before a frame');
        }
        text += FRAME_DECODER.decode(value);
    }
}

// What `pending` settles to, or a failure once `ms` pass: a
// live wait that never ends fails its test by name instead
// of stalling the file. A `what` that is a function is read
// as the deadline passes, so it can name what the wait came
// to. The deadline's timer is cleared however the race
// settles.
export async function withinDeadline<T>(
    pending: Promise<T>,
    what: string | (() => string),
    ms: number,
): Promise<T> {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const expiry = new Promise<never>((_resolve, reject) => {
        deadline = setTimeout(() => {
            const failure = typeof what === 'string' ? what : what();
            reject(new Error(
                failure + ' within ' + String(ms) + ' ms',
            ));
        }, ms);
    });
    try {
        return await Promise.race([pending, expiry]);
    } finally {
        clearTimeout(deadline);
    }
}

// The bound on a stream's open frame, which the hub writes
// as the stream opens.
const OPEN_FRAME_WAIT_MS = 5_000;

// A stream's reader with its open frame already read.
export async function readerPastOpen(
    response: Response,
): Promise<ReadableStreamDefaultReader<Uint8Array>> {
    assertStrictEquals(response.status, 200);
    assert(response.body !== null);
    const reader = response.body.getReader();
    assertStrictEquals(
        await withinDeadline(
            nextFrame(reader), 'no open frame', OPEN_FRAME_WAIT_MS,
        ),
        OPEN_FRAME,
    );
    return reader;
}
