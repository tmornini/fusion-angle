import {
    assertEquals,
    assertInstanceOf,
    assertNotEquals,
    assertRejects,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import { SqliteBackend }
    from '../api/backend-sqlite.ts';
import type { SqliteBackendOptions }
    from '../api/backend-sqlite.ts';
import { SqliteDriverError }
    from '../api/sqlite-protocol.ts';
import { MissingTableError } from '../api/db.ts';
import { SuccessionConflict }
    from '../api/ledger-statement.ts';
import { ORGANIZATIONS_PATH }
    from '../api/organization-hold.ts';
import { ApiError, HTTP_INTERNAL_ERROR }
    from '../shared/http-errors.ts';
import { Octets } from
    '../shared/http-message/octets.ts';
import {
    compareIdentifiers,
    encodeIdentifier,
    generateIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import type { StatementBind }
    from '../shared/ledger-statement.ts';
import type { MessagePairEntity }
    from '../shared/types.ts';
import { ledgerFields } from './ledger-row.ts';

const PATH = '/widgets/';
const STAMP = '2026-04-01T00:00:00.000000Z';
const OPERATION_ID = '0123456789ABCDEFGHIJKw';
const PAIRS_PKEY = 'fa_message_pairs_pkey';

type Settled =
    | { ok: true }
    | { ok: false; error: unknown };

function settle(work: Promise<unknown>): Promise<Settled> {
    return work.then(
        () => ({ ok: true }),
        (error: unknown) => ({ ok: false, error }),
    );
}

function defer(): {
    readonly promise: Promise<void>;
    readonly resolve: () => void;
} {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

// Two turns: checkout's promise has resumed and
// the writer is held inside its begin.
async function yieldTurns(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
}

function delay(ms: number): {
    readonly promise: Promise<void>;
    readonly cancel: () => void;
} {
    let timer: ReturnType<typeof setTimeout>;
    const promise = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
    });
    return {
        promise,
        cancel: () => clearTimeout(timer),
    };
}

async function withBackend(
    fn: (backend: SqliteBackend) => Promise<void>,
    options?: SqliteBackendOptions,
): Promise<void> {
    const backend = new SqliteBackend(options);
    try {
        await fn(backend);
    } finally {
        await backend.close();
    }
}

function textBytes(text: string): Uint8Array {
    const bytes = Octets.fromLatin1(text).asBytes();
    if (bytes.byteLength === 0) return new Uint8Array(0);
    return bytes;
}

async function pair(
    id: string,
    name: string,
    responseAt: string,
    supersedes = NIL_IDENTIFIER,
    path = PATH,
): Promise<MessagePairEntity> {
    const fields = await ledgerFields({
        id,
        path,
        name,
        requester_identity_id: 'fa_owner',
        method: 'PUT',
        response_at: responseAt,
        request: 'PUT ' + path + name + ' HTTP/1.1\r\n\r\n',
        response: 'HTTP/1.1 201 \r\n\r\nok',
        operation_id: OPERATION_ID,
        supersedes,
    });
    return { id, ...fields };
}

function bind(
    id: string,
    name: string,
    path = PATH,
): StatementBind {
    const requestSalt = new Uint8Array(16);
    requestSalt.fill(0x11);
    const responseSalt = new Uint8Array(16);
    responseSalt.fill(0x22);
    return {
        id,
        operationId: OPERATION_ID,
        path,
        name,
        requesterIdentityId: 'fa_owner',
        method: 'PUT',
        request: textBytes('req'),
        requestSalt,
        requestSecrets: new Uint8Array(0),
        responsePrefix: textBytes(
            'HTTP/1.1 201 \r\ndate: ',
        ),
        responseSuffix: textBytes('\r\n\r\nok'),
        responseSalt,
        responseSecrets: new Uint8Array(0),
        ifMatch: null,
        notify: '',
    };
}

function identifierForPrefix(ch: string): string {
    const bytes = new Uint8Array(16);
    const digit: Record<string, number> = {
        A: 0,
        a: 26,
        '0': 52,
        '-': 62,
        _: 63,
    };
    const value = digit[ch];
    if (value === undefined) {
        throw new Error('unknown identifier prefix');
    }
    bytes[0] = value << 2;
    bytes[15] = 1;
    return encodeIdentifier(bytes);
}

function scansPairs(plan: string): boolean {
    for (const line of plan.split('\n')) {
        if (!line.includes('SCAN')) continue;
        if (line.includes('fa_message_pairs_body_entry')) {
            continue;
        }
        if (line.includes('fa_message_pairs')) return true;
    }
    return false;
}

async function rejectCheck(
    mutate: (row: MessagePairEntity) => void,
): Promise<void> {
    await withBackend(async (backend) => {
        await backend.postSchemaCreation();
        const row = await pair(
            generateIdentifier(), 'bad', STAMP,
        );
        mutate(row);
        const error = await assertRejects(() =>
            backend.transaction(
                'readwrite',
                (tx) => tx.append(row),
            ),
        );
        assertInstanceOf(error, ApiError);
        assertStrictEquals(
            error.message, 'check failed',
        );
        assertStrictEquals(
            error.status, HTTP_INTERNAL_ERROR,
        );
        assertEquals(
            await backend.read((tx) => tx.getById(row.id)),
            null,
        );
    });
}

Deno.test(
    'a path CHECK failure maps to check failed',
    async () => {
        await rejectCheck((row) => {
            row.path = 'widgets';
        });
    },
);

Deno.test(
    'a method CHECK failure maps to check failed',
    async () => {
        await rejectCheck((row) => {
            row.method = 'put';
        });
    },
);

Deno.test(
    'a salt CHECK failure maps to check failed',
    async () => {
        await rejectCheck((row) => {
            row.request_salt = 'aa';
        });
    },
);

Deno.test(
    'a hash CHECK failure maps to check failed',
    async () => {
        await rejectCheck((row) => {
            row.request_hash = 'bb';
        });
    },
);

Deno.test(
    'two PUTs in one statement conflict on succession',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const first = bind(
                generateIdentifier(), 'doc',
            );
            const second = bind(
                generateIdentifier(), 'doc',
            );
            await assertRejects(
                () => backend.executeLedger(
                    'blind',
                    [first, second],
                    undefined,
                    undefined,
                ),
                SuccessionConflict,
            );
            assertEquals(
                await backend.read((tx) =>
                    tx.getById(first.id),
                ),
                null,
            );
        });
    },
);

Deno.test(
    'two new rows in one statement conflict'
    + ' on the primary key',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            const error = await assertRejects(() =>
                backend.executeLedger(
                    'blind',
                    [bind(id, 'left'), bind(id, 'right')],
                    undefined,
                    undefined,
                ),
            );
            assertEquals(
                error instanceof SuccessionConflict,
                false,
            );
            const fault = error as {
                code?: string;
                constraint?: string;
            };
            assertEquals(fault.code, '23505');
            assertEquals(fault.constraint, PAIRS_PKEY);
        });
    },
);

Deno.test(
    'a standalone read during an open write sees'
    + ' committed rows, then the write commits',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const idA = generateIdentifier();
            const nextId = generateIdentifier();
            const rowA = await pair(idA, 'seen', STAMP);
            const rowB = await pair(nextId, 'hidden', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(rowA),
            );
            const release = defer();
            const entered = defer();
            let writing = settle(Promise.resolve());
            try {
                writing = settle(backend.transaction(
                    'readwrite',
                    async (tx) => {
                        await tx.append(rowB);
                        entered.resolve();
                        await release.promise;
                    },
                ));
                await entered.promise;
                const during = await backend.read((tx) =>
                    tx.getAll(),
                );
                const duringIds = during.map((row) =>
                    row.id,
                );
                assertEquals(
                    duringIds.includes(idA), true,
                );
                assertEquals(
                    duringIds.includes(nextId), false,
                );
                release.resolve();
                const done = await writing;
                if (!done.ok) throw done.error;
                const after = await backend.read((tx) =>
                    tx.getAll(),
                );
                const afterIds = after.map((row) => row.id);
                assertEquals(afterIds.includes(idA), true);
                assertEquals(afterIds.includes(nextId), true);
            } finally {
                release.resolve();
                await writing;
            }
        });
    },
);

Deno.test(
    'a one-key containing read searches the entry'
    + ' index on key and value',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const plan = await backend.explainContaining(
                '/invitations/',
                { token: 'abc' },
            );
            const entry = plan.split('\n').find((line) =>
                line.includes(
                    'fa_message_pairs_body_entry',
                ),
            );
            assertNotEquals(entry, undefined);
            if (entry === undefined) return;
            assertStringIncludes(entry, 'key');
            assertStringIncludes(entry, 'value');
            assertEquals(scansPairs(plan), false);
        });
    },
);

Deno.test(
    'a second write waits on another worker while'
    + ' a read during that wait returns',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const idA = generateIdentifier();
            const nextId = generateIdentifier();
            const idC = generateIdentifier();
            const rowA = await pair(idA, 'committed', STAMP);
            const rowB = await pair(nextId, 'open', STAMP);
            const rowC = await pair(idC, 'second', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(rowA),
            );
            const entered = defer();
            const allowAppend = defer();
            const appended = defer();
            const release = defer();
            let first = settle(Promise.resolve());
            let second = settle(Promise.resolve());
            let secondDone = false;
            try {
                first = settle(backend.transaction(
                    'readwrite',
                    async (tx) => {
                        entered.resolve();
                        await allowAppend.promise;
                        await tx.append(rowB);
                        appended.resolve();
                        await release.promise;
                    },
                ));
                await entered.promise;
                second = settle(backend.transaction(
                    'readwrite',
                    async (tx) => {
                        secondDone = true;
                        await tx.append(rowC);
                    },
                ));
                await yieldTurns();
                assertEquals(secondDone, false);
                allowAppend.resolve();
                const bound = delay(500);
                const winner = await Promise.race([
                    appended.promise.then(
                        () => 'appended' as const,
                    ),
                    bound.promise.then(
                        () => 'blocked' as const,
                    ),
                ]);
                bound.cancel();
                assertEquals(winner, 'appended');
                assertEquals(secondDone, false);
                const during = await backend.read((tx) =>
                    tx.getAll(),
                );
                const duringIds = during.map((row) =>
                    row.id,
                );
                assertEquals(
                    duringIds.includes(idA), true,
                );
                assertEquals(
                    duringIds.includes(nextId), false,
                );
                release.resolve();
                const firstDone = await first;
                const secondDoneResult = await second;
                if (!firstDone.ok) throw firstDone.error;
                if (!secondDoneResult.ok) {
                    throw secondDoneResult.error;
                }
                const after = await backend.read((tx) =>
                    tx.getAll(),
                );
                const afterIds = after.map((row) => row.id);
                assertEquals(afterIds.includes(nextId), true);
                assertEquals(afterIds.includes(idC), true);
            } finally {
                allowAppend.resolve();
                release.resolve();
                await first;
                await second;
            }
        });
    },
);

Deno.test(
    'a short writer busy timeout rejects the'
    + ' second begin',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const release = defer();
            const entered = defer();
            let appended = false;
            let secondRan = false;
            const id = generateIdentifier();
            const row = await pair(id, 'held', STAMP);
            let holding = settle(Promise.resolve());
            try {
                holding = settle(backend.transaction(
                    'readwrite',
                    async (tx) => {
                        entered.resolve();
                        await release.promise;
                        await tx.append(row);
                        appended = true;
                    },
                ));
                await entered.promise;
                await assertRejects(
                    () => backend.transaction(
                        'readwrite',
                        async () => {
                            secondRan = true;
                        },
                    ),
                    SqliteDriverError,
                );
                assertEquals(secondRan, false);
                release.resolve();
                const done = await holding;
                if (!done.ok) throw done.error;
                assertEquals(appended, true);
                const stored = await backend.read((tx) =>
                    tx.getById(id),
                );
                assertEquals(stored?.id, id);
            } finally {
                release.resolve();
                await holding;
            }
        }, { writerBusyTimeoutMs: 50 });
    },
);

Deno.test(
    'ORDER BY id matches compareIdentifiers',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const chars = ['-', 'A', '_', '0', 'a'];
            const ids = chars.map(identifierForPrefix);
            for (let i = 0; i < ids.length; i++) {
                const id = ids[i];
                if (id === undefined) {
                    throw new Error('missing id');
                }
                const row = await pair(
                    id, 'n' + String(i), STAMP,
                );
                await backend.transaction(
                    'readwrite',
                    (tx) => tx.append(row),
                );
            }
            const read = await backend.read((tx) =>
                tx.getCollectionPairs(PATH),
            );
            const got = read.map((row) => row.id);
            const expected = [...ids].sort(
                compareIdentifiers,
            );
            const ascii = [...ids].sort((left, right) =>
                left < right ? -1 : left > right ? 1 : 0,
            );
            assertNotEquals(expected, ascii);
            assertEquals(got, expected);
        });
    },
);

Deno.test(
    'a head at 2999 stamps one microsecond later',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const clock = '/clock/';
            const headAt = '2999-01-01T00:00:00.000000Z';
            const head = await pair(
                generateIdentifier(),
                'hand',
                headAt,
                NIL_IDENTIFIER,
                clock,
            );
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(head),
            );
            const answer = await backend.executeLedger(
                'blind',
                [bind(
                    generateIdentifier(), 'hand', clock,
                )],
                '1999-01-01T00:00:00.000000Z',
                undefined,
            );
            assertEquals(answer.length, 1);
            assertEquals(
                answer[0]?.stamp,
                '2999-01-01T00:00:00.000001Z',
            );
        });
    },
);

Deno.test(
    'a seed that throws leaves no schema',
    async () => {
        await withBackend(async (backend) => {
            await assertRejects(
                () => backend.seedTransaction(async () => {
                    throw new Error('boom');
                }),
                Error,
                'boom',
            );
            assertEquals(await backend.hasSchema(), false);
            await assertRejects(
                () => backend.read((tx) => tx.getAll()),
                MissingTableError,
                'fa_message_pairs',
            );
        });
    },
);

Deno.test(
    'a seed that commits marks the schema',
    async () => {
        await withBackend(async (backend) => {
            const value = await backend.seedTransaction(
                async () => 'seeded',
            );
            assertEquals(value, 'seeded');
            assertEquals(await backend.hasSchema(), true);
        });
    },
);

Deno.test(
    'a succession failure inside a transaction'
    + ' can still append another id',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const kept = generateIdentifier();
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    await assertRejects(
                        () => backend.executeLedger(
                            'blind',
                            [
                                bind(
                                    generateIdentifier(),
                                    'doc',
                                ),
                                bind(
                                    generateIdentifier(),
                                    'doc',
                                ),
                            ],
                            undefined,
                            tx,
                        ),
                        SuccessionConflict,
                    );
                    const row = await pair(
                        kept, 'other', STAMP,
                    );
                    assertEquals(
                        await tx.append(row), true,
                    );
                },
            );
            const stored = await backend.read((tx) =>
                tx.getById(kept),
            );
            assertEquals(stored?.id, kept);
        });
    },
);

Deno.test(
    'getAll orders by response_at then id,'
    + ' not insertion',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const late = generateIdentifier();
            const early = generateIdentifier();
            const mid = generateIdentifier();
            const rows = [
                await pair(
                    late, 'late',
                    '2024-03-01T00:00:00.000000Z',
                ),
                await pair(
                    early, 'early',
                    '2024-01-01T00:00:00.000000Z',
                ),
                await pair(
                    mid, 'mid',
                    '2024-02-01T00:00:00.000000Z',
                ),
            ];
            for (const row of rows) {
                await backend.transaction(
                    'readwrite',
                    (tx) => tx.append(row),
                );
            }
            const read = await backend.read((tx) =>
                tx.getAll<MessagePairEntity>(),
            );
            const ours = read
                .filter((row) => row.path === PATH)
                .map((row) => row.id);
            assertEquals(ours, [early, mid, late]);
            assertNotEquals(ours, [late, early, mid]);
        });
    },
);

Deno.test(
    'an empty head batch is [] with no schema',
    async () => {
        await withBackend(async (backend) => {
            assertEquals(await backend.hasSchema(), false);
            assertEquals(
                await backend.read((tx) =>
                    tx.getCollectionHeadPairsBatch([]),
                ),
                [],
            );
        });
    },
);

Deno.test(
    'mutating a fetched row does not change'
    + ' the next read',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            const row = await pair(id, 'kept', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(row),
            );
            const fetched = await backend.read((tx) =>
                tx.getAll<MessagePairEntity>(),
            );
            const mine = fetched.find((item) =>
                item.id === id,
            );
            if (mine === undefined) {
                throw new Error('missing row');
            }
            mine.path = '/mutated/';
            mine.request_salt = 'ff';
            const again = await backend.read((tx) =>
                tx.getById<MessagePairEntity>(id),
            );
            assertEquals(again?.path, row.path);
            assertEquals(again?.request, row.request);
            assertEquals(
                again?.request_salt, row.request_salt,
            );
            assertEquals(again?.response, row.response);
        });
    },
);

Deno.test(
    'read and write handles omit notify',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            await backend.read((tx) => {
                assertEquals(tx.notify, undefined);
                return Promise.resolve();
            });
            await backend.transaction(
                'readwrite',
                (tx) => {
                    assertEquals(tx.notify, undefined);
                    return Promise.resolve();
                },
            );
            await backend.transaction(
                'readonly',
                (tx) => {
                    assertEquals(tx.notify, undefined);
                    return Promise.resolve();
                },
            );
        });
    },
);

Deno.test(
    'postSchemaCreation twice keeps an appended row',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            const row = await pair(id, 'kept', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(row),
            );
            await backend.postSchemaCreation();
            assertEquals(await backend.hasSchema(), true);
            const stored = await backend.read((tx) =>
                tx.getById<MessagePairEntity>(id),
            );
            assertEquals(stored?.name, 'kept');
            assertEquals(stored?.response_at, STAMP);
        });
    },
);

Deno.test(
    'checkout waits, then times out, when every'
    + ' writer is held',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const entered = defer();
            const release = defer();
            let first = settle(Promise.resolve());
            let second = settle(Promise.resolve());
            try {
                first = settle(backend.transaction(
                    'readwrite',
                    async () => {
                        entered.resolve();
                        await release.promise;
                    },
                ));
                await entered.promise;
                second = settle(backend.transaction(
                    'readwrite',
                    async () => {
                        await release.promise;
                    },
                ));
                await yieldTurns();
                const error = await assertRejects(() =>
                    backend.transaction(
                        'readwrite',
                        async () => undefined,
                    ),
                );
                assertEquals(
                    error instanceof Error
                        ? error.message
                        : '',
                    'sqlite writer acquire timed out',
                );
                release.resolve();
                const firstDone = await first;
                const secondDone = await second;
                if (!firstDone.ok) throw firstDone.error;
                if (!secondDone.ok) throw secondDone.error;
            } finally {
                release.resolve();
                await first;
                await second;
            }
        }, {
            writerCount: 2,
            acquireTimeoutMs: 80,
            writerBusyTimeoutMs: 2000,
        });
    },
);

Deno.test(
    'refuseNextSuccessions throws and does not'
    + ' write',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            backend.refuseNextSuccessions(1);
            await assertRejects(
                () => backend.executeLedger(
                    'blind',
                    [bind(id, 'nope')],
                    undefined,
                    undefined,
                ),
                SuccessionConflict,
            );
            assertEquals(
                await backend.read((tx) => tx.getById(id)),
                null,
            );
            const later = generateIdentifier();
            const answer = await backend.executeLedger(
                'blind',
                [bind(later, 'later')],
                undefined,
                undefined,
            );
            assertEquals(answer.length, 1);
            assertEquals(
                (await backend.read((tx) =>
                    tx.getById(later),
                ))?.id,
                later,
            );
        });
    },
);

Deno.test(
    'a second append of the same id returns false',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const row = await pair(
                generateIdentifier(), 'once', STAMP,
            );
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    assertEquals(
                        await tx.append(row), true,
                    );
                    assertEquals(
                        await tx.append(row), false,
                    );
                },
            );
            const rows = await backend.read((tx) =>
                tx.getDocumentHistory(PATH, 'once'),
            );
            assertEquals(rows.length, 1);
        });
    },
);

Deno.test(
    'append maps a second succession to unique'
    + ' constraint',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const first = await pair(
                generateIdentifier(), 'same', STAMP,
            );
            const second = await pair(
                generateIdentifier(), 'same', STAMP,
            );
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    assertEquals(
                        await tx.append(first), true,
                    );
                    const error = await assertRejects(
                        () => tx.append(second),
                    );
                    assertInstanceOf(error, ApiError);
                    assertStrictEquals(
                        error.message, 'unique constraint',
                    );
                    assertEquals(
                        error instanceof SuccessionConflict,
                        false,
                    );
                },
            );
        });
    },
);

Deno.test(
    'a readonly transaction refuses append and'
    + ' holdOrganization',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const row = await pair(
                generateIdentifier(), 'ro', STAMP,
            );
            await assertRejects(
                () => backend.transaction(
                    'readonly',
                    (tx) => tx.append(row),
                ),
                Error,
                'Cannot write in a readonly'
                + ' transaction.',
            );
            await assertRejects(
                () => backend.transaction(
                    'readonly',
                    (tx) => tx.holdOrganization(
                        generateIdentifier(),
                    ),
                ),
                Error,
                'Cannot write in a readonly'
                + ' transaction.',
            );
        });
    },
);

Deno.test(
    'holdOrganization requires the genesis PUT',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const organizationId = generateIdentifier();
            await assertRejects(
                () => backend.transaction(
                    'readwrite',
                    (tx) => tx.holdOrganization(
                        organizationId,
                    ),
                ),
                Error,
                'no document for organization '
                + organizationId,
            );
            const genesis = await pair(
                generateIdentifier(),
                organizationId,
                STAMP,
                NIL_IDENTIFIER,
                ORGANIZATIONS_PATH,
            );
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    assertEquals(
                        await tx.append(genesis), true,
                    );
                    await tx.holdOrganization(
                        organizationId,
                    );
                },
            );
        });
    },
);

Deno.test(
    'containing reads refuse any other path',
    async () => {
        await withBackend(async (backend) => {
            await assertRejects(
                () => backend.read((tx) =>
                    tx.getCollectionHeadPairsContaining(
                        '/ideas/',
                        { a: 'b' },
                    ),
                ),
                Error,
                'no body index at /ideas/',
            );
        });
    },
);

Deno.test(
    'a DELETE head is absent from the collection',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const put = await pair(
                generateIdentifier(), 'gone',
                '2024-01-01T00:00:00.000000Z',
            );
            const removed = await pair(
                generateIdentifier(), 'gone',
                '2024-02-01T00:00:00.000000Z',
                put.id,
            );
            removed.method = 'DELETE';
            const kept = await pair(
                generateIdentifier(), 'stay',
                '2024-03-01T00:00:00.000000Z',
            );
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    assertEquals(await tx.append(put), true);
                    assertEquals(
                        await tx.append(removed), true,
                    );
                    assertEquals(
                        await tx.append(kept), true,
                    );
                },
            );
            const heads = await backend.read((tx) =>
                tx.getCollectionHeadPairs<
                    MessagePairEntity
                >(PATH),
            );
            const names = heads.map((row) => row.name);
            assertEquals(names.includes('gone'), false);
            assertEquals(names.includes('stay'), true);
        });
    },
);

Deno.test(
    'ensureTable plants the root and not the marker',
    async () => {
        await withBackend(async (backend) => {
            await backend.ensureTable();
            assertEquals(
                await backend.hasSchema(), false,
            );
            const history = await backend.read((tx) =>
                tx.getDocumentHistory(
                    '/migrations/', '0000-root',
                ),
            );
            assertEquals(history.length, 1);
            await backend.postSchemaCreation();
            assertEquals(await backend.hasSchema(), true);
            const again = await backend.read((tx) =>
                tx.getDocumentHistory(
                    '/migrations/', '0000-root',
                ),
            );
            assertEquals(again.length, 1);
        });
    },
);

Deno.test(
    'deleteSchema drops the tables and keeps'
    + ' the file',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            const row = await pair(id, 'temp', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(row),
            );
            await backend.deleteSchema();
            assertEquals(
                await backend.hasSchema(), false,
            );
            await assertRejects(
                () => backend.read((tx) => tx.getAll()),
                MissingTableError,
                'fa_message_pairs',
            );
            await backend.postSchemaCreation();
            assertEquals(await backend.hasSchema(), true);
            assertEquals(
                await backend.read((tx) => tx.getById(id)),
                null,
            );
        });
    },
);

Deno.test(
    'a roster write without genesis writes nothing',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const organizationId = generateIdentifier();
            const identityId = generateIdentifier();
            const id = generateIdentifier();
            const name = organizationId + ':' + identityId;
            await assertRejects(
                () => backend.executeLedger(
                    'blind',
                    [bind(id, name, '/invitations/')],
                    undefined,
                    undefined,
                ),
                Error,
                'no document for organization '
                + organizationId,
            );
            assertEquals(
                await backend.read((tx) => tx.getById(id)),
                null,
            );
        });
    },
);

Deno.test(
    'an organization document is its own genesis',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const organizationId = generateIdentifier();
            const answer = await backend.executeLedger(
                'blind',
                [bind(
                    generateIdentifier(),
                    organizationId,
                    ORGANIZATIONS_PATH,
                )],
                undefined,
                undefined,
            );
            assertEquals(answer.length, 1);
            assertEquals(answer[0]?.outcome, 'land');
        });
    },
);

Deno.test(
    'two nested ledger statements in one'
    + ' transaction both land',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const leftId = generateIdentifier();
            const rightId = generateIdentifier();
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    const answers = await Promise.all([
                        backend.executeLedger(
                            'blind',
                            [bind(leftId, 'left')],
                            undefined,
                            tx,
                        ),
                        backend.executeLedger(
                            'blind',
                            [bind(rightId, 'right')],
                            undefined,
                            tx,
                        ),
                    ]);
                    assertEquals(answers[0]?.length, 1);
                    assertEquals(
                        answers[0]?.[0]?.rawOutcome,
                        'land',
                    );
                    assertEquals(answers[1]?.length, 1);
                    assertEquals(
                        answers[1]?.[0]?.rawOutcome,
                        'land',
                    );
                },
            );
            const seen = await backend.read(
                async (tx) => [
                    (await tx.getById(leftId))?.id,
                    (await tx.getById(rightId))?.id,
                ],
            );
            assertEquals(seen, [leftId, rightId]);
        });
    },
);
