import {
    assert,
    assertEquals,
    assertFalse,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { MemoryStorageBackend } from '../api/backend-memory.ts';
import { PostgresBackend } from '../api/backend-postgres.ts';
import {
    BackedDbAdapter,
    type ServedDbAdapter,
    servedDbAdapter,
} from '../api/db-backed.ts';
import { BellUnavailable } from '../api/db.ts';
import type { BellHearer } from '../api/db.ts';
import {
    type NotificationStreamEnd,
    notificationStreamEndOf,
} from '../api/notification-hub.ts';
import {
    connectPostgres,
    listenConnectorFor,
    PostgresBell,
} from '../api/postgres-client.ts';
import type {
    ListenConnection,
    ListenConnector,
    ListenEvents,
} from '../api/postgres-client.ts';
import {
    POOL_ACQUIRE_TIMEOUT_MS,
    STATEMENT_TIMEOUT_MS,
} from '../server/postgres-gate.ts';
import { seedEmptyDatabase } from '../server/seed.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    OPEN_FRAME,
    RING_FRAME,
} from '../shared/notification-frames.ts';
import { type Id, nowUtc } from '../shared/types.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    nextFrame,
    readerPastOpen,
    streamToken,
    TEST_NOTIFICATION_LIMITS,
    withinDeadline,
} from './fixtures/notification-stream.ts';
import {
    API_URL,
    createOwnerSchema,
    dropOwnerSchema,
    OWNER_URL,
    ROOT_URL,
} from './fixtures/postgres-logins.ts';
import { apiRequest } from './http-fixtures.ts';
import { testHashPassword } from './mock-seed.ts';

// The Postgres bell holds one LISTEN connection for the
// process, made by the first subscribe and by none before
// it. The pins on its states run against a connector the
// test scripts; the live pins run only when the logins they
// need are set (./bin/test postgres).

// One attempt, which the test opens or refuses by hand.
interface ScriptedAttempt {
    readonly events: ListenEvents;
    open(): void;
    // Opens a connection whose `end` stays pending until
    // the release this returns is called.
    openHoldingEnd(): () => void;
    refuse(error: unknown): void;
    // How many times the connection it opened was ended.
    ended(): number;
}

// How long a test lets a bell's end take; and the bound a
// test of the bound names, which an attempt held open
// outlasts.
const END_TIMEOUT_MS = 5_000;
const STALLED_END_TIMEOUT_MS = 10;

// A connector that keeps each attempt for the test to
// settle. A connection's `end` reports a close, as
// postgres.js reports every close, the one its own `end`
// asks for included.
function scriptedConnector(): {
    readonly connect: ListenConnector;
    calls(): number;
    latest(): ScriptedAttempt;
} {
    const attempts: ScriptedAttempt[] = [];
    return {
        connect: (events) => {
            const opening =
                Promise.withResolvers<ListenConnection>();
            let ended = 0;
            const connectionClosedBy = (
                close: () => Promise<void>,
            ): ListenConnection => ({
                end: () => {
                    ended += 1;
                    return close();
                },
            });
            attempts.push({
                events,
                open: () => opening.resolve(connectionClosedBy(
                    async () => {
                        events.close();
                    },
                )),
                openHoldingEnd: () => {
                    const held = Promise.withResolvers<void>();
                    opening.resolve(connectionClosedBy(
                        async () => {
                            await held.promise;
                            events.close();
                        },
                    ));
                    return () => held.resolve();
                },
                refuse: (error) => opening.reject(error),
                ended: () => ended,
            });
            return opening.promise;
        },
        calls: () => attempts.length,
        latest: () => {
            const attempt = attempts.at(-1);
            if (attempt === undefined) {
                throw new Error('the bell made no attempt');
            }
            return attempt;
        },
    };
}

// A hearer that keeps what it heard, in order, and counts
// how often it was told the bell was lost.
function recordingHearer(): {
    readonly hearer: BellHearer;
    readonly heard: string[];
    lostCalls(): number;
} {
    const heard: string[] = [];
    let lost = 0;
    return {
        hearer: {
            ring(payload: string): void {
                heard.push(payload);
            },
            lost(): void {
                lost += 1;
            },
        },
        heard,
        lostCalls: () => lost,
    };
}

// What a refused connection throws: the driver's code, and
// a message that names the login the log must never carry.
const REFUSAL = Object.assign(
    new Error(
        'connect ECONNREFUSED'
        + ' postgres://fa_api:secret@127.0.0.1:5432/fa_ledger',
    ),
    { code: 'ECONNREFUSED' },
);

Deno.test('building a bell connects nothing', () => {
    const script = scriptedConnector();
    new PostgresBell(script.connect);
    assertStrictEquals(script.calls(), 0);
});

Deno.test('ten subscribes make one attempt', async () => {
    const script = scriptedConnector();
    const bell = new PostgresBell(script.connect);
    const hearers = Array.from({ length: 10 }, recordingHearer);
    const subscribing = hearers.map(
        ({ hearer }) => bell.subscribeBell(hearer),
    );
    assertStrictEquals(script.calls(), 1);
    script.latest().open();
    const releases = await Promise.all(subscribing);
    assertStrictEquals(script.calls(), 1);
    script.latest().events.notify('x');
    assertEquals(
        hearers.map(({ heard }) => heard),
        hearers.map(() => ['x']),
    );
    for (const release of releases) {
        release();
    }
    script.latest().events.notify('y');
    assertEquals(
        hearers.map(({ heard }) => heard),
        hearers.map(() => ['x']),
    );
    await bell.end(END_TIMEOUT_MS);
});

Deno.test(
    'a refused attempt rejects every waiter and the next retries',
    async () => {
        const script = scriptedConnector();
        const bell = new PostgresBell(script.connect);
        const refusals = Array.from({ length: 3 }, () =>
            assertRejects(
                () => bell.subscribeBell(recordingHearer().hearer),
                BellUnavailable,
            ));
        assertStrictEquals(script.calls(), 1);
        const { calls } = await captureConsole(
            'error',
            async () => {
                script.latest().refuse(REFUSAL);
                await Promise.all(refusals);
            },
        );
        assertEquals(calls, [[
            'notification bell refused',
            { code: 'ECONNREFUSED', error: 'Error' },
        ]]);
        const { hearer, heard } = recordingHearer();
        const subscribing = bell.subscribeBell(hearer);
        script.latest().open();
        const release = await subscribing;
        assertStrictEquals(script.calls(), 2);
        script.latest().events.notify('x');
        assertEquals(heard, ['x']);
        release();
        await bell.end(END_TIMEOUT_MS);
    },
);

Deno.test(
    'a close while listening calls lost and logs it',
    async () => {
        const script = scriptedConnector();
        const bell = new PostgresBell(script.connect);
        const first = recordingHearer();
        const second = recordingHearer();
        const subscribing = bell.subscribeBell(first.hearer);
        script.latest().open();
        await subscribing;
        await bell.subscribeBell(second.hearer);
        assertStrictEquals(script.calls(), 1);
        const { calls } = await captureConsole(
            'error',
            () => script.latest().events.close(),
        );
        assertEquals(calls, [['notification bell closed', {}]]);
        assertStrictEquals(first.lostCalls(), 1);
        assertStrictEquals(second.lostCalls(), 1);
        // The bell is idle again: the next subscribe makes
        // an attempt, and the hearers that were told the
        // bell was lost hear nothing of the new connection.
        const third = recordingHearer();
        const again = bell.subscribeBell(third.hearer);
        script.latest().open();
        const release = await again;
        assertStrictEquals(script.calls(), 2);
        script.latest().events.notify('x');
        assertEquals(third.heard, ['x']);
        assertEquals(first.heard, []);
        assertEquals(second.heard, []);
        release();
        await bell.end(END_TIMEOUT_MS);
    },
);

// The client a lost connection was made on still holds
// what the driver gave it: it is ended, as every client
// the bell made is, by the bell that made it.
Deno.test('a close while listening ends the lost connection',
async () => {
    const script = scriptedConnector();
    const bell = new PostgresBell(script.connect);
    const subscribing = bell.subscribeBell(recordingHearer().hearer);
    script.latest().open();
    await subscribing;
    const { calls } = await captureConsole(
        'error',
        async () => {
            script.latest().events.close();
            await new Promise((resolve) => setTimeout(resolve, 0));
        },
    );
    assertStrictEquals(script.latest().ended(), 1);
    assertEquals(calls, [['notification bell closed', {}]]);
    await bell.end(END_TIMEOUT_MS);
    assertStrictEquals(script.latest().ended(), 1);
});

// An end that fails is logged by its class and code, never
// by its message, which can carry the login's URL.
Deno.test('a lost connection that will not end is logged',
async () => {
    const lost = Promise.withResolvers<ListenEvents>();
    const bell = new PostgresBell((events) => {
        lost.resolve(events);
        return Promise.resolve({ end: () => Promise.reject(REFUSAL) });
    });
    await bell.subscribeBell(recordingHearer().hearer);
    const events = await lost.promise;
    const { calls } = await captureConsole(
        'error',
        async () => {
            events.close();
            await new Promise((resolve) => setTimeout(resolve, 0));
        },
    );
    assertEquals(calls, [
        ['notification bell closed', {}],
        [
            'notification bell end failed',
            { code: 'ECONNREFUSED', error: 'Error' },
        ],
    ]);
    await bell.end(END_TIMEOUT_MS);
});

// A loss reaches every hearer: each is told in a `try` of
// its own, and the log names the thrown error's class, not
// its message.
Deno.test(
    'a hearer whose lost throws silences no later hearer',
    async () => {
        const script = scriptedConnector();
        const bell = new PostgresBell(script.connect);
        const later = recordingHearer();
        const subscribing = bell.subscribeBell({
            ring(): void {},
            lost(): void {
                throw new Error('the first hearer failed');
            },
        });
        script.latest().open();
        await subscribing;
        await bell.subscribeBell(later.hearer);
        const { calls } = await captureConsole(
            'error',
            () => script.latest().events.close(),
        );
        assertStrictEquals(later.lostCalls(), 1);
        assertEquals(calls, [
            ['notification bell closed', {}],
            ['bell hearer failed', { error: 'Error' }],
        ]);
    },
);

Deno.test(
    'ending a listening bell logs nothing and calls no lost',
    async () => {
        const script = scriptedConnector();
        const bell = new PostgresBell(script.connect);
        const { hearer, lostCalls } = recordingHearer();
        const subscribing = bell.subscribeBell(hearer);
        script.latest().open();
        await subscribing;
        const { calls } = await captureConsole(
            'error',
            () => bell.end(END_TIMEOUT_MS),
        );
        assertStrictEquals(script.latest().ended(), 1);
        assertStrictEquals(lostCalls(), 0);
        assertEquals(calls, []);
    },
);

// The attempt opens after the bell began ending, so what
// it opened is ended, and its waiter is refused.
Deno.test('ending awaits an attempt in flight', async () => {
    const script = scriptedConnector();
    const bell = new PostgresBell(script.connect);
    const { hearer, lostCalls } = recordingHearer();
    const refused = assertRejects(
        () => bell.subscribeBell(hearer),
        BellUnavailable,
    );
    let ended = false;
    const { calls } = await captureConsole(
        'error',
        async () => {
            const ending = bell.end(END_TIMEOUT_MS).then(() => {
                ended = true;
            });
            await new Promise((resolve) => setTimeout(resolve, 0));
            assertFalse(ended);
            script.latest().open();
            await ending;
            await refused;
        },
    );
    assertStrictEquals(script.latest().ended(), 1);
    assertStrictEquals(lostCalls(), 0);
    assertEquals(calls, []);
});

// Every caller of `end` waits on the one ending: a second
// call asks the connection to end no second time, and
// settles no sooner than the first.
Deno.test(
    'two ends settle only once the connection has ended',
    async () => {
        const script = scriptedConnector();
        const bell = new PostgresBell(script.connect);
        const subscribing =
            bell.subscribeBell(recordingHearer().hearer);
        const releaseEnd = script.latest().openHoldingEnd();
        await subscribing;
        const settled: string[] = [];
        const first = bell.end(END_TIMEOUT_MS).then(() => {
            settled.push('first');
        });
        const second = bell.end(END_TIMEOUT_MS).then(() => {
            settled.push('second');
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
        assertEquals(settled, []);
        assertStrictEquals(script.latest().ended(), 1);
        releaseEnd();
        await Promise.all([first, second]);
        assertStrictEquals(script.latest().ended(), 1);
    },
);

// A database that stalls the attempt holds no close past
// the bound its caller names: the end settles there and
// says so, and the connection the attempt opens later is
// ended as it lands.
Deno.test('an end past its bound settles and logs it',
async () => {
    const script = scriptedConnector();
    const bell = new PostgresBell(script.connect);
    const refused = assertRejects(
        () => bell.subscribeBell(recordingHearer().hearer),
        BellUnavailable,
    );
    const { calls } = await captureConsole(
        'error',
        () => withinDeadline(
            bell.end(STALLED_END_TIMEOUT_MS),
            'no end past its bound',
            END_TIMEOUT_MS,
        ),
    );
    assertEquals(calls, [[
        'notification bell end timed out',
        { timeoutMs: STALLED_END_TIMEOUT_MS },
    ]]);
    script.latest().open();
    await refused;
    assertStrictEquals(script.latest().ended(), 1);
});

// An ended bell stays ended: a connection made after the
// process's close would have nobody to end it.
Deno.test(
    'an ended bell refuses a subscribe and connects nothing',
    async () => {
        const script = scriptedConnector();
        const bell = new PostgresBell(script.connect);
        await bell.end(END_TIMEOUT_MS);
        const refused = assertRejects(
            () => bell.subscribeBell(recordingHearer().hearer),
            BellUnavailable,
        );
        assertStrictEquals(script.calls(), 0);
        await refused;
    },
);

// The bounds boot hands the connector: the pool's own.
const LISTEN_BOUNDS = {
    statementTimeoutMs: STATEMENT_TIMEOUT_MS,
    acquireTimeoutMs: POOL_ACQUIRE_TIMEOUT_MS,
};
const RING_DEADLINE_MS = 5_000;

// The pins below serve streams through the gate, as boot
// does. Each stream is a fresh identity's, under a token
// that lists no organization: NOTIFY is database-wide, and
// no other test can write for an identity minted here, so
// what a stream hears is what its own test wrote.

const NO_LATENCY = async (): Promise<void> => {};
const OPENS = 10;
const RETRY_AFTER =
    String(TEST_NOTIFICATION_LIMITS.heartbeatSeconds);

function streamRequest(identity: Id, token: string): Request {
    return apiRequest({
        method: 'GET',
        path: '/identities/' + identity + '/notifications',
        token,
    });
}

// Every frame a stream sent, as one text, read to its end.
async function textToEnd(
    reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<string> {
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) {
            return text + decoder.decode();
        }
        text += decoder.decode(value, { stream: true });
    }
}

// Why the stream `response` carries ended.
function streamEnd(
    response: Response,
): Promise<NotificationStreamEnd> {
    const ended = notificationStreamEndOf(response);
    assert(ended !== undefined);
    return withinDeadline(ended, 'no stream end', RING_DEADLINE_MS);
}

// A loopback port nothing listens on: the kernel refuses a
// connect to it at once, and the connect timeout bounds the
// attempt should anything bind it meanwhile.
function vacantPort(): number {
    const listener = Deno.listen({ hostname: '127.0.0.1', port: 0 });
    try {
        return listener.addr.port;
    } finally {
        listener.close();
    }
}

// No database: the storage is memory, and the bell's URL
// names a vacant port, so every LISTEN attempt is refused.
// Each attempt is held until all ten opens wait on the hub,
// so none comes too late to share the first.
Deno.test(
    'a refused LISTEN answers 503 and ten opens make one attempt',
    async () => {
        const refusing = listenConnectorFor(
            'postgres://x@127.0.0.1:' + vacantPort() + '/x',
            LISTEN_BOUNDS,
        );
        const allWaiting = Promise.withResolvers<void>();
        let attempts = 0;
        const bell = new PostgresBell(async (events) => {
            attempts += 1;
            try {
                return await refusing(events);
            } finally {
                await allWaiting.promise;
            }
        });
        const backend = new MemoryStorageBackend();
        await backend.ensureTable();
        const db = servedDbAdapter(
            backend, NO_LATENCY, TEST_NOTIFICATION_LIMITS, bell,
        );
        const hub = db.notifications;
        const open = hub.open.bind(hub);
        let arrived = 0;
        hub.open = (opening) => {
            arrived += 1;
            if (arrived === OPENS) {
                allWaiting.resolve();
            }
            return open(opening);
        };
        try {
            const requests = await Promise.all(
                Array.from({ length: OPENS }, async () => {
                    const identity = generateIdentifier();
                    return streamRequest(
                        identity,
                        await streamToken(identity, undefined, []),
                    );
                }),
            );
            const { result: responses, calls } =
                await captureConsole('error', () =>
                    withinDeadline(
                        Promise.all(requests.map(
                            (request) => handleRequest(db, request),
                        )),
                        () => String(arrived) + ' of '
                            + String(OPENS)
                            + ' opens reached the hub; no answer'
                            + ' to every open',
                        RING_DEADLINE_MS,
                    ));
            for (const response of responses) {
                assertStrictEquals(response.status, 503);
                assertStrictEquals(
                    response.headers.get('retry-after'),
                    RETRY_AFTER,
                );
                assertEquals(await response.json(), {
                    error: 'notification streams are unavailable',
                });
            }
            assertStrictEquals(attempts, 1);
            assertEquals(calls, [[
                'notification bell refused',
                { code: 'ECONNREFUSED', error: 'Error' },
            ]]);
        } finally {
            allWaiting.resolve();
            hub.release();
            await bell.end(END_TIMEOUT_MS);
        }
    },
);

if (API_URL === undefined || API_URL === '') {
    Deno.test(
        'live bell skipped without FA_POSTGRES_API_URL',
        { ignore: true }, // FA_POSTGRES_API_URL is unset
        () => {},
    );
} else {
    // A local const keeps its narrowing inside closures;
    // an import does not.
    const apiUrl = API_URL;
    // NOTIFY is database-wide, so the hearer may hear other
    // writes too: the pin is that this one arrives.
    Deno.test('a bell hears a write on another pool',
    async () => {
        const bell = new PostgresBell(
            listenConnectorFor(apiUrl, LISTEN_BOUNDS),
        );
        const pool = connectPostgres(apiUrl);
        try {
            const heard: string[] = [];
            const rung = Promise.withResolvers<void>();
            const release = await bell.subscribeBell({
                ring(payload: string): void {
                    heard.push(payload);
                    if (payload === 'x') {
                        rung.resolve();
                    }
                },
                lost(): void {
                    rung.reject(new Error('the bell was lost'));
                },
            });
            await withinDeadline(
                Promise.all([
                    rung.promise,
                    pool.unsafe("SELECT pg_notify('fa_events', 'x')"),
                ]),
                'no ring',
                RING_DEADLINE_MS,
            );
            assert(heard.includes('x'));
            release();
        } finally {
            await bell.end(END_TIMEOUT_MS);
            await pool.end();
        }
    });
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function schemaName(): string {
    const base = Deno.env.get('FA_SCHEMA_NAME')
        ?? (
            'fa_test_'
            + String(Date.now())
            + '_'
            + String(Deno.pid)
        );
    const name = base + '_notifications';
    if (!IDENT.test(name)) {
        throw new Error('invalid FA_SCHEMA_NAME');
    }
    return name;
}

function urlWith(url: string, name: string, value: string): string {
    const parsed = new URL(url);
    parsed.searchParams.set(name, value);
    return parsed.href;
}

// A served adapter as boot builds one: its own pool in the
// file's schema and its own bell.
interface ServedOverPostgres {
    readonly db: ServedDbAdapter;
    // Hub, bell, pool, in that order: ending the bell tells
    // no hearer, so the hub's streams end first.
    end(): Promise<void>;
}

function servedOverPostgres(
    poolUrl: string,
    bellUrl: string,
): ServedOverPostgres {
    const pool = connectPostgres(poolUrl);
    const bell = new PostgresBell(
        listenConnectorFor(bellUrl, LISTEN_BOUNDS),
    );
    const db = servedDbAdapter(
        new PostgresBackend(pool),
        NO_LATENCY,
        TEST_NOTIFICATION_LIMITS,
        bell,
    );
    return {
        db,
        end: async () => {
            try {
                db.notifications.release();
                await bell.end(END_TIMEOUT_MS);
            } finally {
                await pool.end();
            }
        },
    };
}

if (ROOT_URL === undefined || ROOT_URL === ''
    || OWNER_URL === undefined || OWNER_URL === ''
    || API_URL === undefined || API_URL === '') {
    Deno.test(
        'live streams skipped without the root, owner, and api'
            + ' URLs',
        { ignore: true }, // a login's URL is unset
        () => {},
    );
} else {
    // Local consts keep their narrowing inside closures;
    // imports do not.
    const rootUrl = ROOT_URL;
    const apiUrl = API_URL;
    const schema = schemaName();
    const apiInSchema = urlWith(apiUrl, 'search_path', schema);
    const owner = connectPostgres(
        urlWith(OWNER_URL, 'search_path', schema),
    );

    Deno.test.beforeAll(async () => {
        await createOwnerSchema(owner, schema);
        await seedEmptyDatabase(
            new BackedDbAdapter(new PostgresBackend(owner), NO_LATENCY),
            'bootstrap',
            { hashPassword: testHashPassword },
        );
    });

    Deno.test.afterAll(async () => {
        try {
            await dropOwnerSchema(owner, schema);
        } finally {
            await owner.end();
        }
    });

    // The write is the stream's own identity's: an identity
    // with no seat may revoke its own tokens, and the write
    // rings its actor.
    Deno.test(
        'a write on one pool rings a stream served from another',
        async () => {
            const listening = servedOverPostgres(apiInSchema, apiUrl);
            const writing = servedOverPostgres(apiInSchema, apiUrl);
            try {
                const identity = generateIdentifier();
                const token = await streamToken(identity, undefined, []);
                const reader = await readerPastOpen(
                    await handleRequest(
                        listening.db, streamRequest(identity, token),
                    ),
                );
                const written = await handleRequest(
                    writing.db,
                    apiRequest({
                        method: 'PUT',
                        path: '/identities/' + identity
                            + '/token-revocations/'
                            + generateIdentifier(),
                        token,
                        body: { at: nowUtc() },
                    }),
                );
                assertStrictEquals(
                    written.status, 201, await written.text(),
                );
                assertStrictEquals(
                    await withinDeadline(
                        nextFrame(reader), 'no ring',
                        RING_DEADLINE_MS,
                    ),
                    RING_FRAME,
                );
                await reader.cancel();
            } finally {
                try {
                    await listening.end();
                } finally {
                    await writing.end();
                }
            }
        },
    );

    // The bell's connection alone carries this name, so the
    // root terminates it and no other.
    Deno.test(
        'a terminated LISTEN ends every stream and the next open'
            + ' listens',
        async () => {
            const bellName = 'fa_bell_' + generateIdentifier();
            const served = servedOverPostgres(
                apiInSchema,
                urlWith(apiUrl, 'application_name', bellName),
            );
            const root = connectPostgres(rootUrl);
            try {
                const identities = [
                    generateIdentifier(), generateIdentifier(),
                ];
                const tokens = await Promise.all(identities.map(
                    (identity) => streamToken(identity, undefined, []),
                ));
                const responses = await Promise.all(
                    identities.map((identity, index) =>
                        handleRequest(served.db, streamRequest(
                            identity, tokens[index]!,
                        ))),
                );
                for (const response of responses) {
                    assertStrictEquals(response.status, 200);
                }
                const { result: ends, calls } = await captureConsole(
                    'error',
                    async () => {
                        const terminated = await root.unsafe(
                            'SELECT pg_terminate_backend(pid)'
                            + ' AS terminated'
                            + ' FROM pg_stat_activity'
                            + ' WHERE application_name = $1',
                            [bellName],
                        );
                        assertEquals(
                            [...terminated], [{ terminated: true }],
                        );
                        return Promise.all(responses.map(streamEnd));
                    },
                );
                assertEquals(
                    ends.map(({ reason }) => reason),
                    ['bell-lost', 'bell-lost'],
                );
                assertEquals(calls, [['notification bell closed', {}]]);
                // NOTIFY is database-wide, and a foreign `full`
                // event rings every stream: a ring may follow
                // the open frame, and nothing else may.
                for (const response of responses) {
                    assert(response.body !== null);
                    const sent = await withinDeadline(
                        textToEnd(response.body.getReader()),
                        'no stream done',
                        RING_DEADLINE_MS,
                    );
                    assert(sent.startsWith(OPEN_FRAME), sent);
                    assertStrictEquals(
                        sent.slice(OPEN_FRAME.length)
                            .replaceAll(RING_FRAME, ''),
                        '',
                    );
                }
                const reader = await readerPastOpen(
                    await handleRequest(served.db, streamRequest(
                        identities[0]!, tokens[0]!,
                    )),
                );
                await reader.cancel();
            } finally {
                try {
                    await served.end();
                } finally {
                    await root.end();
                }
            }
        },
    );
}
