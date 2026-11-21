import {
    assertEquals,
    assertNotEquals,
    assertStrictEquals,
    assertStringIncludes,
    assertThrows,
} from '@std/assert';
import { SQLITE_SCHEMA } from '../api/schema-sqlite.ts';
import {
    SQLITE_LEADING_PARAMETERS,
    SQLITE_PARAMETERS_PER_ROW,
    sqliteStatementText,
} from '../api/ledger-statement-sqlite.ts';
import {
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SqliteConnection,
    SqliteDriverError,
    type SqliteBind,
    type SqliteRow,
} from '../api/sqlite-protocol.ts';
import {
    decodeIdentifier,
    encodeIdentifier,
    NEVER_WRITTEN_IDENTIFIER,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';

const PATH = '/ledgers/';
const PREFIX = textBytes('HTTP/1.1 201 \r\ndate: ');
const EMPTY = new Uint8Array(0);
const REQUEST_SALT = new Uint8Array(16).fill(0x11);
const RESPONSE_SALT = new Uint8Array(16).fill(0x22);
const CLOCK = '1111-01-01T00:00:00.000000Z';
const FUTURE = '2999-01-01T00:00:00.000000Z';
const FUTURE_NEXT = '2999-01-01T00:00:00.000001Z';
// The request isolate's mint, bound as $2.
const MINT = '2020-01-01T00:00:00.000000Z';
const NIL = decodeIdentifier(NIL_IDENTIFIER);
const NEVER = decodeIdentifier(
    NEVER_WRITTEN_IDENTIFIER,
);
const STAMP = new RegExp(
    '^\\d{4}-\\d{2}-\\d{2}'
    + 'T\\d{2}:\\d{2}:\\d{2}\\.\\d{6}Z$',
);

const PLANT =
    'INSERT INTO fa_message_pairs ('
    + 'id, operation_id, path, name, supersedes, '
    + 'requester_identity_id, method, response_at, '
    + 'request, request_salt, request_hash, '
    + 'request_secrets, request_secrets_hash, '
    + 'response, response_salt, response_hash, '
    + 'response_secrets, response_secrets_hash, '
    + 'pair_hash) VALUES ('
    + '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '
    + '?, ?, ?, ?, ?, ?)';

type LedgerRow = {
    id: Uint8Array,
    operationId: Uint8Array,
    path: string,
    name: string,
    requesterIdentityId: string,
    method: string,
    request: Uint8Array,
    requestSalt: Uint8Array,
    requestSecrets: Uint8Array,
    responsePrefix: Uint8Array,
    responseSuffix: Uint8Array,
    responseSalt: Uint8Array,
    responseSecrets: Uint8Array,
    ifMatch: Uint8Array | null,
    notify: string,
};

function textBytes(text: string): Uint8Array {
    return new TextEncoder().encode(text);
}

function identifierAt(byte: number): Uint8Array {
    const bytes = new Uint8Array(16);
    bytes[15] = byte;
    return decodeIdentifier(encodeIdentifier(bytes));
}

function ledgerRow(fields: {
    id: Uint8Array,
    operationId: Uint8Array,
    name: string,
    method: string,
    body: string,
    ifMatch: Uint8Array | null,
}): LedgerRow {
    return {
        id: fields.id,
        operationId: fields.operationId,
        path: PATH,
        name: fields.name,
        requesterIdentityId: 'fa_owner',
        method: fields.method,
        request: textBytes('req'),
        requestSalt: REQUEST_SALT,
        requestSecrets: EMPTY,
        responsePrefix: PREFIX,
        responseSuffix: textBytes(
            '\r\n\r\n' + fields.body,
        ),
        responseSalt: RESPONSE_SALT,
        responseSecrets: EMPTY,
        ifMatch: fields.ifMatch,
        notify: 'ignored',
    };
}

function binds(
    attempt: string,
    rows: readonly LedgerRow[],
): SqliteBind[] {
    const params: SqliteBind[] = [attempt, MINT];
    for (const row of rows) {
        params.push(
            row.id,
            row.operationId,
            row.path,
            row.name,
            row.requesterIdentityId,
            row.method,
            row.request,
            row.requestSalt,
            row.requestSecrets,
            row.responsePrefix,
            row.responseSuffix,
            row.responseSalt,
            row.responseSecrets,
            row.ifMatch,
            row.notify,
        );
    }
    return params;
}

function at(
    rows: readonly SqliteRow[],
    index: number,
): SqliteRow {
    const row = rows[index];
    if (row === undefined) {
        throw new Error('expected a row');
    }
    return row;
}

function one(rows: readonly SqliteRow[]): SqliteRow {
    if (rows.length !== 1) {
        throw new Error('expected one row');
    }
    return at(rows, 0);
}

function asBlob(
    row: SqliteRow,
    column: string,
): Uint8Array {
    const value = row[column];
    if (!(value instanceof Uint8Array)) {
        throw new Error('expected blob ' + column);
    }
    return value;
}

function asText(
    row: SqliteRow,
    column: string,
): string {
    const value = row[column];
    if (typeof value !== 'string') {
        throw new Error('expected text ' + column);
    }
    return value;
}

function asOrd(row: SqliteRow): number {
    const value = row['ord'];
    if (typeof value !== 'number') {
        throw new Error('expected ord');
    }
    return value;
}

function statusLine(response: Uint8Array): string {
    const decoded = new TextDecoder().decode(response);
    const end = decoded.indexOf('\r\n');
    if (end < 0) {
        throw new Error('expected a status line');
    }
    return decoded.slice(0, end);
}

function assertHashes(row: SqliteRow): void {
    for (const column of [
        'request_hash',
        'request_secrets_hash',
        'response_hash',
        'response_secrets_hash',
        'pair_hash',
    ]) {
        assertStrictEquals(
            asBlob(row, column).byteLength,
            32,
        );
    }
}

async function withDb(
    body: (db: SqliteConnection) => Promise<void>,
): Promise<void> {
    const file = await Deno.makeTempFile({
        prefix: 'fa-ledger-',
    });
    let db: SqliteConnection | undefined;
    try {
        db = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        await db.exec(SQLITE_SCHEMA, []);
        await body(db);
    } finally {
        if (db === undefined) {
            await Deno.remove(file);
            return;
        }
        await db.close();
    }
}

async function countPairs(
    db: SqliteConnection,
): Promise<number> {
    const row = one(await db.query(
        'SELECT count(*) AS n'
        + ' FROM fa_message_pairs',
        [],
    ));
    const n = row['n'];
    if (typeof n !== 'number') {
        throw new Error('expected a count');
    }
    return n;
}

async function plantHead(
    db: SqliteConnection,
    fields: {
        id: Uint8Array,
        name: string,
        method: string,
        responseAt: string,
        body: string,
    },
): Promise<void> {
    const hash = new Uint8Array(32).fill(0x44);
    await db.exec(PLANT, [
        fields.id,
        identifierAt(250),
        PATH,
        fields.name,
        NIL,
        'fa_owner',
        fields.method,
        fields.responseAt,
        textBytes('head'),
        REQUEST_SALT,
        hash,
        EMPTY,
        hash,
        textBytes(
            'HTTP/1.1 201 \r\ndate: X\r\n\r\n'
            + fields.body,
        ),
        RESPONSE_SALT,
        hash,
        EMPTY,
        hash,
        hash,
    ]);
}

async function ask(
    db: SqliteConnection,
    attempt: string,
    rows: readonly LedgerRow[],
): Promise<readonly SqliteRow[]> {
    await db.begin(true);
    try {
        const answered = await db.query(
            sqliteStatementText(rows.length),
            binds(attempt, rows),
        );
        await db.commit();
        return answered;
    } catch (caught) {
        await db.rollback();
        throw caught;
    }
}

async function constraint(
    db: SqliteConnection,
    attempt: string,
    rows: readonly LedgerRow[],
): Promise<{
    error: SqliteDriverError,
    landed: readonly SqliteRow[],
}> {
    await db.begin(true);
    try {
        await db.query(
            sqliteStatementText(rows.length),
            binds(attempt, rows),
        );
        throw new Error(
            'statement did not reject',
        );
    } catch (caught) {
        if (!(caught instanceof SqliteDriverError)) {
            throw caught;
        }
        const landed = await db.query(
            'SELECT id, supersedes'
            + ' FROM fa_message_pairs'
            + ' WHERE id IN ('
            + rows.map(() => '?').join(', ')
            + ')',
            rows.map((row) => row.id),
        );
        return { error: caught, landed };
    } finally {
        await db.rollback();
    }
}

Deno.test(
    'sqliteStatementText requires a row',
    () => {
        assertThrows(
            () => sqliteStatementText(0),
            Error,
            'ledger statement requires a row',
        );
    },
);

Deno.test(
    'the attempt class and the mint lead the binds',
    () => {
        assertStrictEquals(
            SQLITE_LEADING_PARAMETERS,
            2,
        );
        assertStrictEquals(
            SQLITE_PARAMETERS_PER_ROW,
            15,
        );
        const oneRow = sqliteStatementText(1);
        const twoRows = sqliteStatementText(2);
        assertStringIncludes(
            oneRow,
            'SELECT $1 AS class',
        );
        assertStringIncludes(
            oneRow,
            'fa_later_stamp($2, NULL)',
        );
        assertStringIncludes(oneRow, '$17');
        assertStrictEquals(oneRow.includes('$18'), false);
        assertStringIncludes(twoRows, '$32');
        assertStrictEquals(
            twoRows.includes('$33'),
            false,
        );
        for (const sql of [oneRow, twoRows]) {
            assertStringIncludes(
                sql,
                'stamped AS MATERIALIZED',
            );
            assertStrictEquals(
                sql.includes(CLOCK),
                false,
            );
            assertStrictEquals(
                sql.includes('pg_notify'),
                false,
            );
            assertStrictEquals(
                sql.includes('notified'),
                false,
            );
            assertStrictEquals(
                sql.includes('clock_timestamp'),
                false,
            );
            assertStrictEquals(
                sql.includes('to_char'),
                false,
            );
            assertStrictEquals(
                sql.includes('bool_or'),
                false,
            );
            assertStrictEquals(
                sql.includes('LATERAL'),
                false,
            );
            assertStrictEquals(
                sql.includes('PLACING'),
                false,
            );
            assertStrictEquals(
                sql.includes('greatest'),
                false,
            );
            assertStrictEquals(
                sql.includes('inserted'),
                false,
            );
        }
    },
);

Deno.test(
    'two document rows that share a head'
    + ' insert nothing',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: FUTURE,
                body: 'kept',
            });
            const failed = await constraint(
                db,
                'in-order',
                [
                    ledgerRow({
                        id: identifierAt(1),
                        operationId: identifierAt(2),
                        name: 'note',
                        method: 'PUT',
                        body: 'one',
                        ifMatch: null,
                    }),
                    ledgerRow({
                        id: identifierAt(3),
                        operationId: identifierAt(4),
                        name: 'note',
                        method: 'PUT',
                        body: 'two',
                        ifMatch: null,
                    }),
                ],
            );
            assertStrictEquals(
                failed.error.errcode,
                2067,
            );
            assertStringIncludes(
                failed.error.message,
                'fa_message_pairs.path, '
                + 'fa_message_pairs.name, '
                + 'fa_message_pairs.supersedes',
            );
            assertEquals(
                asBlob(
                    one(failed.landed),
                    'supersedes',
                ),
                head,
            );
            assertStrictEquals(
                await countPairs(db),
                1,
            );
        });
    },
);

Deno.test(
    'two rows with one id insert nothing',
    async () => {
        await withDb(async (db) => {
            const failed = await constraint(
                db,
                'blind',
                [
                    ledgerRow({
                        id: identifierAt(1),
                        operationId: identifierAt(2),
                        name: 'left',
                        method: 'PUT',
                        body: 'one',
                        ifMatch: null,
                    }),
                    ledgerRow({
                        id: identifierAt(1),
                        operationId: identifierAt(4),
                        name: 'right',
                        method: 'PUT',
                        body: 'two',
                        ifMatch: null,
                    }),
                ],
            );
            assertStrictEquals(
                failed.error.errcode,
                1555,
            );
            assertStringIncludes(
                failed.error.message,
                'fa_message_pairs.id',
            );
            assertStrictEquals(
                await countPairs(db),
                0,
            );
        });
    },
);

Deno.test(
    'a later row does not insert after'
    + ' a primary key failure',
    async () => {
        await withDb(async (db) => {
            const first = identifierAt(1);
            const third = identifierAt(5);
            const failed = await constraint(
                db,
                'blind',
                [
                    ledgerRow({
                        id: first,
                        operationId: identifierAt(2),
                        name: 'left',
                        method: 'PUT',
                        body: 'one',
                        ifMatch: null,
                    }),
                    ledgerRow({
                        id: first,
                        operationId: identifierAt(4),
                        name: 'right',
                        method: 'PUT',
                        body: 'two',
                        ifMatch: null,
                    }),
                    ledgerRow({
                        id: third,
                        operationId: identifierAt(6),
                        name: 'later',
                        method: 'PUT',
                        body: 'three',
                        ifMatch: null,
                    }),
                ],
            );
            assertStrictEquals(
                failed.error.errcode,
                1555,
            );
            assertStringIncludes(
                failed.error.message,
                'fa_message_pairs.id',
            );
            assertStrictEquals(
                failed.landed.length,
                1,
            );
            assertEquals(
                asBlob(at(failed.landed, 0), 'id'),
                first,
            );
            assertStrictEquals(
                await countPairs(db),
                0,
            );
        });
    },
);

Deno.test(
    'a future head stamps one microsecond later',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: FUTURE,
                body: 'kept',
            });
            const answered = await ask(db, 'in-order', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'new',
                    ifMatch: null,
                }),
            ]);
            const row = one(answered);
            assertStrictEquals(
                asText(row, 'stamp'),
                FUTURE_NEXT,
            );
            assertStrictEquals(
                asText(row, 'outcome'),
                'land',
            );
            assertStrictEquals(
                asText(row, 'head_response_at'),
                FUTURE,
            );
            assertStrictEquals(
                asText(row, 'head_method'),
                'PUT',
            );
            assertEquals(asBlob(row, 'head_id'), head);
            assertEquals(
                asBlob(row, 'supersedes'),
                head,
            );
            assertStrictEquals(
                await countPairs(db),
                2,
            );
        });
    },
);

Deno.test(
    'a stale latch inserts nothing',
    async () => {
        await withDb(async (db) => {
            await plantHead(db, {
                id: identifierAt(9),
                name: 'note',
                method: 'PUT',
                responseAt: FUTURE,
                body: 'kept',
            });
            const first = identifierAt(1);
            const second = identifierAt(3);
            const answered = await ask(db, 'blind', [
                ledgerRow({
                    id: first,
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'new',
                    ifMatch: NEVER,
                }),
                ledgerRow({
                    id: second,
                    operationId: identifierAt(4),
                    name: 'note',
                    method: 'PUT',
                    body: 'also',
                    ifMatch: null,
                }),
            ]);
            assertStrictEquals(answered.length, 2);
            assertEquals(
                asBlob(at(answered, 0), 'id'),
                first,
            );
            assertEquals(
                asBlob(at(answered, 1), 'id'),
                second,
            );
            assertStrictEquals(
                asOrd(at(answered, 0)),
                1,
            );
            assertStrictEquals(
                asOrd(at(answered, 1)),
                2,
            );
            assertStrictEquals(
                asText(at(answered, 0), 'outcome'),
                'stale',
            );
            assertStrictEquals(
                asText(at(answered, 1), 'outcome'),
                'stale',
            );
            assertStrictEquals(
                asText(at(answered, 0), 'raw_outcome'),
                'stale',
            );
            assertStrictEquals(
                asText(at(answered, 1), 'raw_outcome'),
                'land',
            );
            assertStrictEquals(
                await countPairs(db),
                1,
            );
        });
    },
);

Deno.test(
    'a matched latch with no landing'
    + ' document row inserts nothing',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: '2020-01-01T00:00:00.000000Z',
                body: 'kept',
            });
            const answered = await ask(db, 'in-order', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'kept',
                    ifMatch: head,
                }),
                ledgerRow({
                    id: identifierAt(3),
                    operationId: identifierAt(4),
                    name: 'note',
                    method: 'PUT',
                    body: 'sibling',
                    ifMatch: null,
                }),
            ]);
            assertStrictEquals(answered.length, 2);
            assertStrictEquals(
                asText(at(answered, 0), 'outcome'),
                'matched',
            );
            assertStrictEquals(
                asText(at(answered, 1), 'outcome'),
                'matched',
            );
            assertStrictEquals(
                asText(at(answered, 0), 'raw_outcome'),
                'matched',
            );
            assertStrictEquals(
                asText(at(answered, 1), 'raw_outcome'),
                'land',
            );
            assertStrictEquals(
                await countPairs(db),
                1,
            );
        });
    },
);

Deno.test(
    'a put over a put head stores status 200',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: '2020-01-01T00:00:00.000000Z',
                body: 'kept',
            });
            const row = one(await ask(db, 'in-order', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'new',
                    ifMatch: null,
                }),
            ]));
            assertStrictEquals(
                statusLine(asBlob(row, 'response')),
                'HTTP/1.1 200 ',
            );
            assertStrictEquals(
                asText(row, 'outcome'),
                'land',
            );
            assertEquals(
                asBlob(row, 'supersedes'),
                head,
            );
            assertStrictEquals(
                await countPairs(db),
                2,
            );
        });
    },
);

Deno.test(
    'a genesis put keeps the prefix status',
    async () => {
        await withDb(async (db) => {
            const id = identifierAt(1);
            const row = one(await ask(db, 'blind', [
                ledgerRow({
                    id,
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'born',
                    ifMatch: null,
                }),
            ]));
            assertStrictEquals(
                statusLine(asBlob(row, 'response')),
                'HTTP/1.1 201 ',
            );
            assertEquals(
                asBlob(row, 'supersedes'),
                NIL,
            );
            const stamp = asText(row, 'stamp');
            assertStrictEquals(STAMP.test(stamp), true);
            assertNotEquals(stamp, CLOCK);
            assertHashes(row);
            assertStrictEquals(row['head_id'], null);
            assertStrictEquals(
                row['head_response'],
                null,
            );
            assertStrictEquals(
                row['head_method'],
                null,
            );
            assertStrictEquals(
                row['head_response_at'],
                null,
            );
            assertStrictEquals(
                row['head_requester_identity_id'],
                null,
            );
            assertStrictEquals(
                asText(row, 'requester_identity_id'),
                'fa_owner',
            );
            assertStrictEquals(asText(row, 'path'), PATH);
            assertStrictEquals(
                asText(row, 'name'),
                'note',
            );
            assertStrictEquals(
                asText(row, 'method'),
                'PUT',
            );
            assertStrictEquals(asOrd(row), 1);
            const stored = one(await db.query(
                'SELECT response_at, pair_hash'
                + ' FROM fa_message_pairs'
                + ' WHERE id = ?',
                [id],
            ));
            assertStrictEquals(
                asText(stored, 'response_at'),
                stamp,
            );
            assertEquals(
                asBlob(stored, 'pair_hash'),
                asBlob(row, 'pair_hash'),
            );
            assertStrictEquals(
                asBlob(stored, 'pair_hash').byteLength,
                32,
            );
            assertStrictEquals(await countPairs(db), 1);
        });
    },
);

Deno.test(
    'a put over a delete head keeps the prefix',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'DELETE',
                responseAt: FUTURE,
                body: 'gone',
            });
            const row = one(await ask(db, 'in-order', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'back',
                    ifMatch: null,
                }),
            ]));
            assertStrictEquals(
                statusLine(asBlob(row, 'response')),
                'HTTP/1.1 201 ',
            );
            assertEquals(
                asBlob(row, 'supersedes'),
                head,
            );
            assertStrictEquals(
                asText(row, 'stamp'),
                FUTURE_NEXT,
            );
            assertStrictEquals(
                await countPairs(db),
                2,
            );
        });
    },
);

Deno.test(
    'a delete over a put head keeps the prefix',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: '2020-01-01T00:00:00.000000Z',
                body: 'kept',
            });
            const row = one(await ask(db, 'blind', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'DELETE',
                    body: 'gone',
                    ifMatch: null,
                }),
            ]));
            assertStrictEquals(
                statusLine(asBlob(row, 'response')),
                'HTTP/1.1 201 ',
            );
            assertStrictEquals(
                asText(row, 'method'),
                'DELETE',
            );
            assertEquals(
                asBlob(row, 'supersedes'),
                head,
            );
            assertStrictEquals(
                await countPairs(db),
                2,
            );
        });
    },
);

Deno.test(
    'two posts with one supersedes both insert',
    async () => {
        await withDb(async (db) => {
            const first = identifierAt(1);
            const second = identifierAt(3);
            const posted = await ask(db, 'blind', [
                ledgerRow({
                    id: first,
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'POST',
                    body: 'a',
                    ifMatch: null,
                }),
                ledgerRow({
                    id: second,
                    operationId: identifierAt(4),
                    name: 'note',
                    method: 'POST',
                    body: 'b',
                    ifMatch: null,
                }),
            ]);
            assertStrictEquals(posted.length, 2);
            assertEquals(
                asBlob(at(posted, 0), 'id'),
                first,
            );
            assertEquals(
                asBlob(at(posted, 1), 'id'),
                second,
            );
            assertStrictEquals(asOrd(at(posted, 0)), 1);
            assertStrictEquals(asOrd(at(posted, 1)), 2);
            for (const index of [0, 1]) {
                const row = at(posted, index);
                assertStrictEquals(
                    asText(row, 'outcome'),
                    'land',
                );
                assertStrictEquals(
                    asText(row, 'raw_outcome'),
                    'land',
                );
                assertEquals(
                    asBlob(row, 'supersedes'),
                    NIL,
                );
                assertStrictEquals(
                    statusLine(asBlob(row, 'response')),
                    'HTTP/1.1 201 ',
                );
            }
            assertStrictEquals(await countPairs(db), 2);
            const put = one(await ask(db, 'blind', [
                ledgerRow({
                    id: identifierAt(5),
                    operationId: identifierAt(6),
                    name: 'note',
                    method: 'PUT',
                    body: 'c',
                    ifMatch: null,
                }),
            ]));
            assertEquals(asBlob(put, 'supersedes'), NIL);
            assertStrictEquals(
                statusLine(asBlob(put, 'response')),
                'HTTP/1.1 201 ',
            );
            assertStrictEquals(asOrd(put), 1);
            assertStrictEquals(await countPairs(db), 3);
        });
    },
);
