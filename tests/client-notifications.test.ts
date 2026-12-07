import { assert, assertRejects, assertStrictEquals } from
    '@std/assert';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import type { ServedDbAdapter } from '../api/db-backed.ts';
import { servedMemoryDbAdapterOver } from '../api/db-memory.ts';
import {
    notificationStreamEndOf,
    type NotificationLimits,
} from '../api/notification-hub.ts';
import { createHttpFacade } from '../client/http-facade.ts';
import { getNotifications } from '../client/notifications.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    EVENT_STREAM_TYPE,
    OPEN_FRAME,
} from '../shared/notification-frames.ts';
import { createAppClient } from '../web-app/app/client.ts';
import {
    nextFrame,
    streamToken,
    TEST_NOTIFICATION_LIMITS,
    withinDeadline,
} from './fixtures/notification-stream.ts';
import { TEST_GIT_SHA } from './fixtures/running-commit.ts';
import { inPageClient, inProcessFetch } from './in-page-facade.ts';

// getNotifications, from the client's verb to the hub: the
// real transport over the in-process fetch, and once over a
// socket, where an abort is the platform's own. Each test
// serves an adapter of its own over an empty ledger, which
// is all an open needs: its token is flat, and the fence
// finds it no organization. Every stream a test opens is
// cancelled or aborted inside it, and its hub is released
// before it ends, on the failing path too.

// One place for an identity, and a process cap above it: a
// second open is refused unless the first has left.
const ONE_PLACE: NotificationLimits = {
    streamsPerIdentity: 1,
    streamsPerProcess: 3,
    heartbeatSeconds: 20,
};

// The bound on any one wait of a test: a frame or an end
// arrives in milliseconds, and one that never comes fails
// by name instead of stalling the file.
const ARRIVAL_WAIT_MS = 5_000;

// A served adapter for one body, its hub released as the
// body ends.
async function withServedDb(
    limits: NotificationLimits,
    body: (db: ServedDbAdapter) => Promise<void>,
): Promise<void> {
    const db = servedMemoryDbAdapterOver(
        new MemoryStorageBackend(), limits,
    );
    await db.postSchemaCreation();
    try {
        await body(db);
    } finally {
        db.notifications.release();
    }
}

// A caller that never aborts.
function neverAborted(): AbortSignal {
    return new AbortController().signal;
}

// The body's cancel, bounded: a body that was wrapped or
// teed on its way here never finishes one.
function cancelled(
    cancel: Promise<void>,
): Promise<void> {
    return withinDeadline(
        cancel, 'the body never cancelled', ARRIVAL_WAIT_MS,
    );
}

Deno.test('getNotifications resolves at the stream head',
async () => {
    await withServedDb(TEST_NOTIFICATION_LIMITS, async (db) => {
        const identity = generateIdentifier();
        const ctx = inPageClient(db).requestContext(
            await streamToken(identity),
        );
        const stream = await getNotifications(ctx, neverAborted());
        assert(stream.kind === 'open', stream.kind);
        // The head arrived with the body unread: the reader
        // below is the first the body has had.
        assertStrictEquals(stream.body.locked, false);
        const reader = stream.body.getReader();
        try {
            assertStrictEquals(
                stream.message.query('status').toNumber(), 200,
            );
            assertStrictEquals(
                stream.message.query('header.content-type')
                    .toText(),
                EVENT_STREAM_TYPE,
            );
            assertStrictEquals(
                await withinDeadline(
                    nextFrame(reader), 'no open frame',
                    ARRIVAL_WAIT_MS,
                ),
                OPEN_FRAME,
            );
        } finally {
            await cancelled(reader.cancel());
        }
    });
});

Deno.test('a refused stream keeps its message', async () => {
    await withServedDb(ONE_PLACE, async (db) => {
        const identity = generateIdentifier();
        const client = inPageClient(db);
        const token = await streamToken(identity);
        const held = await getNotifications(
            client.requestContext(token), neverAborted(),
        );
        assert(held.kind === 'open', held.kind);
        try {
            const second = await getNotifications(
                client.requestContext(token), neverAborted(),
            );
            assertStrictEquals(second.kind, 'refused');
            assertStrictEquals(
                second.message.query('status').toNumber(), 429,
            );
            assertStrictEquals(
                second.message.query('header.retry-after').toText(),
                '20',
            );
            // The refusal's body was read whole: the message
            // holds it, and nothing is left open behind it.
            assertStrictEquals(
                second.message.query('body.error').toText(),
                'too many notification streams for this identity',
            );
        } finally {
            await cancelled(held.body.cancel());
        }
    });
});

// The signal reaches the fetch that answered the head, and
// the body is that fetch's own, so what an abort does after
// the head is the platform's: the body errors with the
// abort, the socket closes, and the server's stream ends as
// a client that went away, its place free. Only a socket
// shows it: the in-process fetch honours no signal.
Deno.test('an abort after the head ends the body and frees its place',
async () => {
    await withServedDb(ONE_PLACE, async (db) => {
        const handle = inProcessFetch(db);
        const served: Response[] = [];
        const server = Deno.serve({
            hostname: '127.0.0.1',
            port: 0,
            onListen: () => {},
        }, async (request) => {
            // A stream's open is a GET with no body. The
            // server's request is not handed on whole: a
            // copy would read its signal.
            const response = await handle(request.url, {
                method: request.method,
                headers: request.headers,
            });
            served.push(response);
            return response;
        });
        const caller = new AbortController();
        try {
            const client = createAppClient(createHttpFacade(
                'http://127.0.0.1:' + String(server.addr.port),
                fetch, TEST_GIT_SHA,
            ));
            const token = await streamToken(generateIdentifier());
            const stream = await getNotifications(
                client.requestContext(token), caller.signal,
            );
            assert(stream.kind === 'open', stream.kind);
            const reader = stream.body.getReader();
            assertStrictEquals(
                await withinDeadline(
                    nextFrame(reader), 'no open frame',
                    ARRIVAL_WAIT_MS,
                ),
                OPEN_FRAME,
            );
            caller.abort();
            const failure = await assertRejects(
                () => withinDeadline(
                    reader.read(), 'the body outlived its abort',
                    ARRIVAL_WAIT_MS,
                ),
                DOMException,
            );
            assertStrictEquals(failure.name, 'AbortError');
            const ended = notificationStreamEndOf(served[0]!);
            assert(ended !== undefined);
            assertStrictEquals(
                (await withinDeadline(
                    ended, 'the aborted stream never ended',
                    ARRIVAL_WAIT_MS,
                )).reason,
                'client',
            );
            // The one place is free again.
            const again = await getNotifications(
                client.requestContext(token), neverAborted(),
            );
            assert(again.kind === 'open', again.kind);
            await cancelled(again.body.cancel());
            const left = notificationStreamEndOf(served[1]!);
            assert(left !== undefined);
            await withinDeadline(
                left, 'the cancelled stream never ended',
                ARRIVAL_WAIT_MS,
            );
        } finally {
            // A failed assertion leaves nothing open: the
            // caller's fetch is aborted, and the hub ends
            // its streams before the server waits on them.
            caller.abort();
            db.notifications.release();
            await server.shutdown();
        }
    });
});
