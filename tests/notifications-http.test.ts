import { assert, assertEquals, assertStrictEquals } from
    '@std/assert';
import type { MemoryStorageBackend } from
    '../api/backend-memory.ts';
import type { ServedDbAdapter } from '../api/db-backed.ts';
import { servedMemoryDbAdapterOver } from '../api/db-memory.ts';
import type { NotificationLimits } from
    '../api/notification-hub.ts';
import { mailOf } from '../api/mail.ts';
import { alwaysSent, MemoryMailSender } from '../api/mail-memory.ts';
import { listenHttp } from '../server/http-server.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    EVENT_STREAM_TYPE,
    OPEN_FRAME,
} from '../shared/notification-frames.ts';
import type { Id } from '../shared/types.ts';
import {
    readerPastOpen,
    streamToken,
    TEST_NOTIFICATION_LIMITS,
    withinDeadline,
} from './fixtures/notification-stream.ts';
import { TEST_COMMIT, TEST_GIT_SHA } from
    './fixtures/running-commit.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import { MAIL_TEST_ORIGIN } from './fixtures/mail-handler.ts';
import { scratchDirectories } from
    './fixtures/scratch-directory.ts';
import { seededMockDb } from './mock-seed.ts';

// GET identities/:id/notifications over real HTTP: a
// listener on a loopback port, a served memory adapter,
// and the product's request log recorded. The in-process
// tests reach the hub's cancel by calling it; here only the
// socket does, so a stream that is never freed shows as a
// place still held and an end never logged. Each server
// releases its hub before it closes, as an origin does, so
// no close waits on a stream.

const STREAM_ENDED = 'notification stream ended';
// The bound on any one wait of a test: a stream's end
// arrives in milliseconds, and an end that never comes
// fails by name instead of stalling the file.
const ARRIVAL_WAIT_MS = 5_000;
const ZULU_6 =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const HEAD_END = '\r\n\r\n';
const CRLF = '\r\n';

// The end record's fields, and no more.
const END_FIELDS = [
    'at', 'durationMs', 'gitSha', 'level', 'message',
    'method', 'path', 'reason', 'requestId',
].sort();

const scratch = scratchDirectories('fusion-notifications-');

type LogRecord = Record<string, unknown>;

type Served = {
    readonly base: string;
    readonly records: readonly LogRecord[];
    // The next end record, in the order the ends arrive.
    nextEnd(): Promise<LogRecord>;
};

// What the server's `log` does with an end record: write
// it, or record it and then throw, as a log whose output
// has gone away would.
type EndRecordWrite = 'written' | 'thrown';

// The class a thrown end record names.
class LogUnwritable extends Error {
    override name = 'LogUnwritable';
}

// One server for one body, over its own copy of the seed:
// the fence reads a flat token's default organization.
async function withStreamServer(
    limits: NotificationLimits,
    endRecord: EndRecordWrite,
    body: (served: Served) => Promise<void>,
): Promise<void> {
    const seeded = await seededMockDb();
    const db: ServedDbAdapter = servedMemoryDbAdapterOver(
        seeded.backend as MemoryStorageBackend, limits,
    );
    const records: LogRecord[] = [];
    // The nth end record, whether it is logged or awaited
    // first.
    const ends: PromiseWithResolvers<LogRecord>[] = [];
    const endAt = (index: number): PromiseWithResolvers<LogRecord> => {
        while (ends.length <= index) {
            ends.push(Promise.withResolvers());
        }
        return ends[index]!;
    };
    let logged = 0;
    let taken = 0;
    const listener = await listenHttp({
        adapter: db,
        staticRoot: scratch(),
        port: 0,
        host: '127.0.0.1',
        log: (fields) => {
            records.push(fields);
            if (fields['message'] === STREAM_ENDED) {
                endAt(logged++).resolve(fields);
                if (endRecord === 'thrown') {
                    throw new LogUnwritable('the log is closed');
                }
            }
        },
        clientAddress: 'socket',
        commit: TEST_COMMIT,
        mail: mailOf(
            new MemoryMailSender(alwaysSent),
            MAIL_TEST_ORIGIN,
            Date.now,
        ),
    });
    try {
        await body({
            base: `http://127.0.0.1:${listener.port}`,
            records,
            nextEnd: () => withinDeadline(
                endAt(taken++).promise, 'no end record',
                ARRIVAL_WAIT_MS,
            ),
        });
    } finally {
        try {
            db.notifications.release();
        } finally {
            await listener.close();
        }
    }
}

function streamPath(identity: Id): string {
    return '/api/identities/' + identity + '/notifications';
}

async function openStream(
    base: string,
    identity: Id,
): Promise<Response> {
    return fetch(base + streamPath(identity), {
        headers: {
            authorization: 'Bearer ' + await streamToken(identity),
            'operation-id': generateIdentifier(),
        },
    });
}

// The head of a stream as the socket carries it, and the
// text after it through the open frame. fetch decodes a
// coded body and drops the coding from its headers, so only
// the socket can show one.
async function rawStreamHead(
    conn: Deno.Conn,
    host: string,
    identity: Id,
): Promise<{ head: string; afterHead: string }> {
    const request = [
        'GET ' + streamPath(identity) + ' HTTP/1.1',
        'Host: ' + host,
        'Authorization: Bearer ' + await streamToken(identity),
        'Operation-ID: ' + generateIdentifier(),
        'Accept-Encoding: gzip, deflate, br, zstd',
    ].join(CRLF) + HEAD_END;
    await conn.write(new TextEncoder().encode(request));
    const decoder = new TextDecoder();
    const buffer = new Uint8Array(8192);
    let text = '';
    for (;;) {
        const split = text.indexOf(HEAD_END);
        if (split !== -1
            && text.slice(split).includes(OPEN_FRAME)) {
            return {
                head: text.slice(0, split),
                afterHead: text.slice(split + HEAD_END.length),
            };
        }
        const read = await conn.read(buffer);
        if (read === null) {
            throw new Error('the socket closed before the open');
        }
        text += decoder.decode(buffer.subarray(0, read), {
            stream: true,
        });
    }
}

function headerOf(head: string, name: string): string | null {
    for (const line of head.split(CRLF).slice(1)) {
        const colon = line.indexOf(':');
        if (line.slice(0, colon).trim().toLowerCase() === name) {
            return line.slice(colon + 1).trim();
        }
    }
    return null;
}

Deno.test('a client that goes away frees its place over HTTP',
async () => {
    // One place for the identity, and a process cap above
    // it: a second open is refused unless the first left.
    await withStreamServer({
        streamsPerIdentity: 1,
        streamsPerProcess: 3,
        heartbeatSeconds: 20,
    }, 'written', async ({ base, nextEnd }) => {
        const identity = generateIdentifier();
        const first = await readerPastOpen(
            await openStream(base, identity),
        );
        await first.cancel();
        assertStrictEquals((await nextEnd())['reason'], 'client');
        const second = await readerPastOpen(
            await openStream(base, identity),
        );
        await second.cancel();
        assertStrictEquals((await nextEnd())['reason'], 'client');
    });
});

Deno.test('a stream logs its open and its end', async () => {
    await withStreamServer(
        TEST_NOTIFICATION_LIMITS,
        'written',
        async ({ base, records, nextEnd }) => {
            const identity = generateIdentifier();
            const path = streamPath(identity);
            const response = await openStream(base, identity);
            const reader = await readerPastOpen(response);
            assertEquals(
                records.map((record) => [
                    record['path'], record['status'],
                ]),
                [[path, 200]],
            );
            const requestId = response.headers.get('request-id');
            assert(requestId !== null && requestId !== '');
            assertStrictEquals(
                records[0]!['requestId'], requestId,
            );
            await reader.cancel();
            const end = await nextEnd();
            assertEquals(Object.keys(end).sort(), END_FIELDS);
            assert(ZULU_6.test(String(end['at'])));
            assertStrictEquals(end['level'], 'info');
            assertStrictEquals(end['message'], STREAM_ENDED);
            assertStrictEquals(end['method'], 'GET');
            assertStrictEquals(end['path'], path);
            assertStrictEquals(end['gitSha'], TEST_GIT_SHA);
            assertStrictEquals(end['requestId'], requestId);
            assertStrictEquals(end['reason'], 'client');
            const durationMs = end['durationMs'];
            assert(typeof durationMs === 'number');
            assert(Number.isFinite(durationMs) && durationMs >= 0);
            assertStrictEquals(records.length, 2);
        },
    );
});

// A guard (Decision 7): Deno.serve codes no event stream,
// whatever the client accepts. The server's close ends the
// stream the closed socket left.
Deno.test('a stream is never content-coded', async () => {
    await withStreamServer(
        TEST_NOTIFICATION_LIMITS,
        'written',
        async ({ base }) => {
            const url = new URL(base);
            const conn = await Deno.connect({
                hostname: url.hostname,
                port: Number(url.port),
            });
            try {
                const { head, afterHead } = await withinDeadline(
                    rawStreamHead(
                        conn, url.host, generateIdentifier(),
                    ),
                    'no stream head',
                    ARRIVAL_WAIT_MS,
                );
                assert(head.startsWith('HTTP/1.1 200'), head);
                assertStrictEquals(
                    headerOf(head, 'content-type'),
                    EVENT_STREAM_TYPE,
                );
                assertStrictEquals(
                    headerOf(head, 'content-encoding'), null,
                );
                assert(afterHead.includes(OPEN_FRAME));
            } finally {
                conn.close();
            }
        },
    );
});

// A log that throws on an end record fails that record
// alone: the server names the failure's class, never its
// message, and serves the next stream.
Deno.test('a failed end record ends no other stream', async () => {
    const { calls } = await captureConsole('error', () =>
        withStreamServer(
            TEST_NOTIFICATION_LIMITS,
            'thrown',
            async ({ base, nextEnd }) => {
                const first = await readerPastOpen(
                    await openStream(base, generateIdentifier()),
                );
                await first.cancel();
                await nextEnd();
                const second = await readerPastOpen(
                    await openStream(base, generateIdentifier()),
                );
                await second.cancel();
                await nextEnd();
            },
        ));
    const failed = [
        'notification stream end record failed',
        { error: 'LogUnwritable' },
    ];
    assertEquals(calls, [failed, failed]);
});
