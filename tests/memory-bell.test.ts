import {
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { notifyPayload } from '../api/advisory-lock.ts';
import { MemoryStorageBackend }
    from '../api/backend-memory.ts';
import type { BellHearer, VisiblePair } from '../api/db.ts';
import { rootBind } from '../api/ledger-root.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import type { StatementBind } from
    '../shared/ledger-statement.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { captureConsole } from './fixtures/console-capture.ts';

// The memory backend rings as Postgres does: once a commit
// adopts its rows, each distinct payload those rows named,
// once. A hearer hears no uncommitted write, none that
// rolled back, and none after its release.

const FULL = '{"kind":"full"}';
const NOBODY = notifyPayload(EVENT_FOR_NOBODY);

async function tabledBackend(): Promise<MemoryStorageBackend> {
    const backend = new MemoryStorageBackend();
    await backend.ensureTable();
    return backend;
}

// A blind first version of a document of its own, whose
// row rings `notify`.
function bindRinging(notify: string): StatementBind {
    const id = generateIdentifier();
    return {
        ...rootBind(generateIdentifier()),
        id,
        path: '/bell/',
        name: id,
        notify,
    };
}

// A hearer that keeps what it heard, in order. Memory has
// no connection to lose, so a `lost` call fails its test.
function recordingHearer(): {
    readonly hearer: BellHearer;
    readonly heard: string[];
} {
    const heard: string[] = [];
    return {
        hearer: {
            ring(payload: string): void {
                heard.push(payload);
            },
            lost(): void {
                throw new Error('the memory bell is never lost');
            },
        },
        heard,
    };
}

Deno.test(
    'a committed statement rings each hearer once',
    async () => {
        const backend = await tabledBackend();
        const first = recordingHearer();
        const second = recordingHearer();
        const releaseFirst =
            await backend.subscribeBell(first.hearer);
        const releaseSecond =
            await backend.subscribeBell(second.hearer);
        const answers = await backend.executeLedger(
            'blind',
            [bindRinging(FULL), bindRinging(FULL)],
            undefined,
            undefined,
        );
        assertEquals(
            answers.map((answer) => answer.inserted),
            [true, true],
        );
        assertEquals(first.heard, [FULL]);
        assertEquals(second.heard, [FULL]);
        releaseFirst();
        releaseSecond();
    },
);

Deno.test(
    'distinct payloads of one commit each ring',
    async () => {
        const backend = await tabledBackend();
        const { hearer, heard } = recordingHearer();
        const release = await backend.subscribeBell(hearer);
        await backend.executeLedger(
            'blind',
            [
                bindRinging(FULL),
                bindRinging(NOBODY),
                bindRinging(FULL),
            ],
            undefined,
            undefined,
        );
        assertEquals(heard, [FULL, NOBODY]);
        release();
    },
);

Deno.test(
    'a transaction rings only after it adopts its rows',
    async () => {
        const backend = await tabledBackend();
        const { hearer, heard } = recordingHearer();
        const release = await backend.subscribeBell(hearer);
        const heardInside = await backend.transaction(
            'readwrite',
            async (tx) => {
                await backend.executeLedger(
                    'blind', [bindRinging(FULL)], undefined, tx,
                );
                await backend.executeLedger(
                    'blind', [bindRinging(FULL)], undefined, tx,
                );
                return [...heard];
            },
        );
        assertEquals(heardInside, []);
        assertEquals(heard, [FULL]);
        release();
    },
);

Deno.test(
    'a seed transaction rings only after it adopts its rows',
    async () => {
        const backend = await tabledBackend();
        const { hearer, heard } = recordingHearer();
        const release = await backend.subscribeBell(hearer);
        const heardInside = await backend.seedTransaction(
            async (tx) => {
                await backend.executeLedger(
                    'blind', [bindRinging(FULL)], undefined, tx,
                );
                await backend.executeLedger(
                    'blind', [bindRinging(FULL)], undefined, tx,
                );
                return [...heard];
            },
        );
        assertEquals(heardInside, []);
        assertEquals(heard, [FULL]);
        release();
    },
);

// The three ways a statement commits, each with a ring of
// its own in the backend, so each has a pin of its own: a
// commit through one never passes another's ring.
const COMMITS: ReadonlyArray<{
    readonly name: string;
    readonly commit: (
        backend: MemoryStorageBackend,
        bind: StatementBind,
    ) => Promise<unknown>;
}> = [
    {
        name: 'a standalone statement',
        commit: (backend, bind) => backend.executeLedger(
            'blind', [bind], undefined, undefined,
        ),
    },
    {
        name: 'a transaction',
        commit: (backend, bind) => backend.transaction(
            'readwrite',
            (tx) => backend.executeLedger(
                'blind', [bind], undefined, tx,
            ),
        ),
    },
    {
        name: 'a seed transaction',
        commit: (backend, bind) => backend.seedTransaction(
            (tx) => backend.executeLedger(
                'blind', [bind], undefined, tx,
            ),
        ),
    },
];

// The hearer reads as it is rung and keeps the read. Rung
// before its commit was adopted, it would read the table
// from before that commit and find no row.
for (const { name, commit } of COMMITS) {
    Deno.test(
        `${name} rings after its row can be read`,
        async () => {
            const backend = await tabledBackend();
            const bind = bindRinging(FULL);
            const reads: Promise<VisiblePair | null>[] = [];
            const release = await backend.subscribeBell({
                ring(): void {
                    reads.push(backend.read(
                        (tx) => tx.getById(bind.id),
                    ));
                },
                lost(): void {
                    throw new Error('the memory bell is never lost');
                },
            });
            await commit(backend, bind);
            const read = await Promise.all(reads);
            assertEquals(read.map((pair) => pair?.id), [bind.id]);
            release();
        },
    );
}

// Not when it rolls back, and not with a later commit: the
// payloads a transaction gathers are its own.
Deno.test(
    'a rolled-back transaction rings nothing',
    async () => {
        const backend = await tabledBackend();
        const { hearer, heard } = recordingHearer();
        const release = await backend.subscribeBell(hearer);
        const rolledBack = bindRinging(FULL);
        await assertRejects(
            () => backend.transaction(
                'readwrite',
                async (tx) => {
                    await backend.executeLedger(
                        'blind', [rolledBack], undefined, tx,
                    );
                    throw new Error('rolled back');
                },
            ),
            Error,
            'rolled back',
        );
        assertEquals(heard, []);
        assertStrictEquals(
            await backend.read((tx) => tx.getById(rolledBack.id)),
            null,
        );
        await backend.executeLedger(
            'blind', [bindRinging(NOBODY)], undefined, undefined,
        );
        assertEquals(heard, [NOBODY]);
        release();
    },
);

// The thrown message is the payload, which the log must
// not carry: it names the error's class alone.
Deno.test(
    'a hearer that throws fails no write',
    async () => {
        const backend = await tabledBackend();
        const releaseThrowing = await backend.subscribeBell({
            ring(payload: string): void {
                throw new Error(payload);
            },
            lost(): void {},
        });
        const { hearer, heard } = recordingHearer();
        const release = await backend.subscribeBell(hearer);
        const bind = bindRinging(FULL);
        const { result: answers, calls } = await captureConsole(
            'error',
            () => backend.executeLedger(
                'blind', [bind], undefined, undefined,
            ),
        );
        assertEquals(
            answers.map((answer) => answer.inserted),
            [true],
        );
        const stored = await backend.read(
            (tx) => tx.getById(bind.id),
        );
        assertStrictEquals(stored?.id, bind.id);
        assertEquals(heard, [FULL]);
        assertEquals(
            calls,
            [['bell hearer failed', { error: 'Error' }]],
        );
        releaseThrowing();
        release();
    },
);

Deno.test(
    'a released hearer hears nothing',
    async () => {
        const backend = await tabledBackend();
        const released = recordingHearer();
        const kept = recordingHearer();
        const release =
            await backend.subscribeBell(released.hearer);
        const releaseKept =
            await backend.subscribeBell(kept.hearer);
        await backend.executeLedger(
            'blind', [bindRinging(FULL)], undefined, undefined,
        );
        release();
        await backend.executeLedger(
            'blind', [bindRinging(NOBODY)], undefined, undefined,
        );
        assertEquals(released.heard, [FULL]);
        assertEquals(kept.heard, [FULL, NOBODY]);
        releaseKept();
    },
);

// The hearer is still subscribed as the test ends, so a
// timer its subscription started would still be running,
// and the op sanitizer fails a test that leaves one.
Deno.test(
    'subscribing starts no timer',
    async () => {
        const backend = await tabledBackend();
        const { hearer, heard } = recordingHearer();
        await backend.subscribeBell(hearer);
        assertEquals(heard, []);
    },
);
