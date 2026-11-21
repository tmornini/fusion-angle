import { assertEquals } from '@std/assert';
import { SQLITE_SCHEMA } from '../api/schema-sqlite.ts';
import {
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SqliteConnection,
    type SqliteBind,
} from '../api/sqlite-protocol.ts';
import { stampText } from
    '../api/ledger-statement-sqlite.ts';
import {
    decodeIdentifier,
    identifierOfUuidText,
} from '../shared/identifier.ts';
import { pairRootHex } from '../shared/pair-root.ts';

const REQUEST_HASH =
    'bf60c6295dfe880bfc15db7af6ee2acc'
    + '1991cf793a765123e035e9c54326ab39';
const SECRETS_HASH =
    'e3b0c44298fc1c149afbf4c8996fb924'
    + '27ae41e4649b934ca495991b7852b855';
const RESPONSE_HASH =
    '2f3231e1a728bf8d8997752e308dd9e2'
    + 'adbb14dc83fb76d9ee23d7208d6c5f87';
const PAIR_HASH =
    '22e77480cc694d64d95a938e584337e5'
    + '76af2cb6aec1eec755401b1574ef5b66';
const REQUEST_SECRETS_HASH =
    'd4aadadce5d1b534fbb86391cee4b8e1'
    + '8cb7ea81773b88df88998625274bd654';
const RESPONSE_SECRETS_HASH =
    '5c5e8214d509be5f783d90e4913ce28a'
    + '0e9d97d8bd4465c05bceb62e54eaa67e';
const ORDERED_PAIR_HASH =
    '861114d59c2019cb8435ac96e5540f49'
    + '769563a92da2b53538afaafa49a38a9e';

const ID = '00000000-0000-0000-0000-000000000001';
const OPERATION_ID =
    '00000000-0000-0000-0000-000000000002';
const NIL_UUID =
    '00000000-0000-0000-0000-000000000000';
const PATH = '/migrations/';
const NAME = '0001-example';
const REQUESTER = 'fa_owner';
const METHOD = 'PUT';
const STAMP = '2026-09-23T00:00:00.000000Z';
const FUTURE_HEAD = '2999-01-01T00:00:00.000000Z';
const FUTURE_NEXT = '2999-01-01T00:00:00.000001Z';
const PAST_MINT = '2020-01-01T00:00:00.000000Z';

const NIL = new Uint8Array(16);
const SALT = new Uint8Array(16);
const HASH = new Uint8Array(32);
const EMPTY = new Uint8Array(0);

const LEAF_SQL =
    'SELECT lower(hex(fa_leaf_hash(?, ?))) AS digest';
const SECRETS_SQL =
    'SELECT lower(hex(fa_secrets_hash(?))) AS digest';
const PAIR_SQL =
    'SELECT lower(hex(fa_pair_root('
    + '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?'
    + '))) AS digest';

const INSERT_SQL =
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

async function withDb(
    body: (db: SqliteConnection) => Promise<void>,
): Promise<void> {
    const file = await Deno.makeTempFile({
        prefix: 'fa-fn-',
    });
    const db = await SqliteConnection.open(
        file,
        'writer',
        SQLITE_WRITER_BUSY_TIMEOUT_MS,
    );
    try {
        await db.exec(SQLITE_SCHEMA);
        await body(db);
    } finally {
        await db.close();
    }
}

async function cell(
    db: SqliteConnection,
    sql: string,
    params: readonly SqliteBind[],
): Promise<unknown> {
    const rows = await db.query(sql, params);
    if (rows.length !== 1) {
        throw new Error('expected one row');
    }
    const row = rows[0];
    if (row === undefined) {
        throw new Error('expected one row');
    }
    const key = Object.keys(row)[0];
    if (key === undefined) {
        throw new Error('expected one column');
    }
    return row[key];
}

function textBytes(text: string): Uint8Array {
    return new TextEncoder().encode(text);
}

function hexOf(bytes: Uint8Array): string {
    let hex = '';
    for (const byte of bytes) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

function uuidBlob(uuid: string): Uint8Array {
    return decodeIdentifier(
        identifierOfUuidText(uuid),
    );
}

function hexBlob(hex: string): Uint8Array {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(
            hex.slice(i * 2, i * 2 + 2),
            16,
        );
    }
    return bytes;
}

async function pairDigest(
    db: SqliteConnection,
    requestSecretsHashHex: string,
    responseSecretsHashHex: string,
): Promise<string> {
    const value = await cell(db, PAIR_SQL, [
        uuidBlob(ID),
        uuidBlob(OPERATION_ID),
        PATH,
        NAME,
        uuidBlob(NIL_UUID),
        REQUESTER,
        METHOD,
        STAMP,
        hexBlob(REQUEST_HASH),
        hexBlob(requestSecretsHashHex),
        hexBlob(RESPONSE_HASH),
        hexBlob(responseSecretsHashHex),
    ]);
    if (typeof value !== 'string') {
        throw new Error('digest is not text');
    }
    return value;
}

async function expectPair(
    db: SqliteConnection,
    requestSecretsHashHex: string,
    responseSecretsHashHex: string,
    pin: string,
): Promise<void> {
    const digest = await pairDigest(
        db,
        requestSecretsHashHex,
        responseSecretsHashHex,
    );
    assertEquals(digest, pin);
    assertEquals(digest, await pairRootHex({
        id: ID,
        operationId: OPERATION_ID,
        path: PATH,
        name: NAME,
        supersedes: NIL_UUID,
        requesterIdentityId: REQUESTER,
        method: METHOD,
        responseAt: STAMP,
        requestHashHex: REQUEST_HASH,
        requestSecretsHashHex,
        responseHashHex: RESPONSE_HASH,
        responseSecretsHashHex,
    }));
}

function idAt(last: number): Uint8Array {
    const bytes = new Uint8Array(16);
    bytes[15] = last;
    return bytes;
}

const JSON_HEAD = textBytes(
    'HTTP/1.1 201 \r\n'
    + 'content-type: application/json\r\n'
    + '\r\n',
);

function jsonResponse(body: Uint8Array): Uint8Array {
    const out = new Uint8Array(
        JSON_HEAD.length + body.length,
    );
    out.set(JSON_HEAD, 0);
    out.set(body, JSON_HEAD.length);
    return out;
}

async function insertPair(
    db: SqliteConnection,
    id: Uint8Array,
    name: string,
    response: Uint8Array,
): Promise<void> {
    await db.exec(INSERT_SQL, [
        id, id, '/invitations/', name, NIL,
        REQUESTER, METHOD, STAMP,
        EMPTY, SALT, HASH,
        EMPTY, HASH,
        response, SALT, HASH,
        EMPTY, HASH,
        HASH,
    ]);
}

Deno.test(
    'registered leaf and pair digests match the pins',
    async () => {
        await withDb(async (db) => {
            const request = textBytes('req');
            const requestSalt = new Uint8Array(16);
            requestSalt.fill(0x11);
            const response = textBytes(
                'HTTP/1.1 201 \r\n'
                + 'content-length: 5\r\n'
                + 'date: Wed, 23 Sep 2026 00:00:00 GMT\r\n'
                + 'etag: "AAAAAAAAAAAAAAAAAAAAAA"\r\n'
                + '\r\n'
                + 'hello',
            );
            const responseSalt = new Uint8Array(16);
            responseSalt.fill(0x22);
            assertEquals(
                await cell(db, LEAF_SQL, [
                    requestSalt, request,
                ]),
                REQUEST_HASH,
            );
            assertEquals(
                await cell(db, SECRETS_SQL, [EMPTY]),
                SECRETS_HASH,
            );
            assertEquals(
                await cell(db, LEAF_SQL, [
                    responseSalt, response,
                ]),
                RESPONSE_HASH,
            );
            await expectPair(
                db,
                SECRETS_HASH,
                SECRETS_HASH,
                PAIR_HASH,
            );
        });
    },
);

Deno.test(
    'registered pair root orders the secret hashes',
    async () => {
        await withDb(async (db) => {
            await expectPair(
                db,
                REQUEST_SECRETS_HASH,
                RESPONSE_SECRETS_HASH,
                ORDERED_PAIR_HASH,
            );
        });
    },
);

Deno.test(
    'fa_imf_fixdate renders the pinned instant',
    async () => {
        await withDb(async (db) => {
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_imf_fixdate(?) AS text',
                    [STAMP],
                ),
                'Wed, 23 Sep 2026 00:00:00 GMT',
            );
        });
    },
);

Deno.test(
    'invitation trigger stores text fields only',
    async () => {
        await withDb(async (db) => {
            const good = idAt(1);
            const bad = idAt(2);
            const array = idAt(3);
            const binary = idAt(4);
            await insertPair(
                db,
                good,
                'text-and-number',
                jsonResponse(textBytes(
                    '{"b":"two","a":"one","n":1}',
                )),
            );
            await insertPair(
                db,
                bad,
                'bad-json',
                jsonResponse(textBytes('not-json')),
            );
            await insertPair(
                db,
                array,
                'json-array',
                jsonResponse(textBytes('["ada"]')),
            );
            await insertPair(
                db,
                binary,
                'bad-utf8',
                jsonResponse(new Uint8Array([0xff])),
            );
            assertEquals(
                await db.query(
                    'SELECT key, value'
                        + ' FROM fa_message_pairs_body_entry'
                        + ' WHERE pair_id = ?'
                        + ' ORDER BY key',
                    [good],
                ),
                [
                    { key: 'a', value: 'one' },
                    { key: 'b', value: 'two' },
                ],
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs_body_entry'
                        + ' WHERE pair_id IN (?, ?, ?)',
                    [bad, array, binary],
                ),
                0,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs',
                    [],
                ),
                4,
            );
        });
    },
);

const ENTRY_SQL =
    'SELECT key, value'
    + ' FROM fa_message_pairs_body_entry'
    + ' WHERE pair_id = ?'
    + ' ORDER BY key';

Deno.test(
    'duplicate invitation keys keep the last value',
    async () => {
        await withDb(async (db) => {
            const id = idAt(1);
            await insertPair(
                db,
                id,
                'duplicate-key',
                jsonResponse(textBytes(
                    '{"a":"one","a":"one"}',
                )),
            );
            assertEquals(
                await db.query(ENTRY_SQL, [id]),
                [{ key: 'a', value: 'one' }],
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs',
                    [],
                ),
                1,
            );
        });
    },
);

Deno.test(
    'duplicate organization id keeps the last value',
    async () => {
        await withDb(async (db) => {
            const id = idAt(1);
            await insertPair(
                db,
                id,
                'duplicate-organization',
                jsonResponse(textBytes(
                    '{"organization_id":"wrong",'
                    + '"organization_id":"right"}',
                )),
            );
            assertEquals(
                await db.query(ENTRY_SQL, [id]),
                [{
                    key: 'organization_id',
                    value: 'right',
                }],
            );
        });
    },
);

Deno.test(
    'a nul in an invitation string indexes nothing',
    async () => {
        await withDb(async (db) => {
            const id = idAt(1);
            await insertPair(
                db,
                id,
                'nul-string',
                jsonResponse(textBytes(
                    '{"organization_id":"abc\\u0000victim"}',
                )),
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs_body_entry'
                        + ' WHERE pair_id = ?',
                    [id],
                ),
                0,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs',
                    [],
                ),
                1,
            );
        });
    },
);

Deno.test(
    'a nul in a discarded key indexes nothing',
    async () => {
        await withDb(async (db) => {
            const id = idAt(1);
            await insertPair(
                db,
                id,
                'nul-discarded-key',
                jsonResponse(textBytes(
                    '{"organization_id":"abc\\u0000victim",'
                    + '"organization_id":"right"}',
                )),
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs_body_entry'
                        + ' WHERE pair_id = ?',
                    [id],
                ),
                0,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs',
                    [],
                ),
                1,
            );
        });
    },
);

Deno.test(
    'a nul in a discarded nested key indexes nothing',
    async () => {
        await withDb(async (db) => {
            const id = idAt(1);
            await insertPair(
                db,
                id,
                'nul-discarded-nested',
                jsonResponse(textBytes(
                    '{"ok":"yes","nested":'
                    + '{"a":"x\\u0000","a":"y"}}',
                )),
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs_body_entry'
                        + ' WHERE pair_id = ?',
                    [id],
                ),
                0,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs',
                    [],
                ),
                1,
            );
        });
    },
);

Deno.test(
    'fa_later_stamp steps one microsecond past'
        + ' the head',
    async () => {
        await withDb(async (db) => {
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_later_stamp(?, ?) AS stamp',
                    [PAST_MINT, FUTURE_HEAD],
                ),
                FUTURE_NEXT,
            );
            assertEquals(
                stampText(PAST_MINT, FUTURE_HEAD),
                FUTURE_NEXT,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_later_stamp(?, NULL) AS stamp',
                    [PAST_MINT],
                ),
                PAST_MINT,
            );
        });
    },
);

Deno.test(
    'message readers follow the postgres contracts',
    async () => {
        await withDb(async (db) => {
            const prefix = textBytes('HTTP/1.1 201 X');
            assertEquals(
                await cell(
                    db,
                    'SELECT lower(hex('
                        + 'fa_overlay_put_status(?)'
                        + ')) AS h',
                    [prefix],
                ),
                hexOf(textBytes('HTTP/1.1 200 X')),
            );
            const split = textBytes('AB\r\n\r\nXYZ');
            assertEquals(
                await cell(
                    db,
                    'SELECT lower(hex('
                        + 'fa_message_body_bytes(?)'
                        + ')) AS h',
                    [split],
                ),
                hexOf(textBytes('XYZ')),
            );
            assertEquals(
                await db.query(
                    'SELECT typeof('
                        + 'fa_message_body_bytes(?)) AS t, '
                        + 'length('
                        + 'fa_message_body_bytes(?)) AS n',
                    [textBytes('hello'), textBytes('hello')],
                ),
                [{ t: 'blob', n: 0 }],
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT typeof('
                        + 'fa_message_body_bytes(NULL)'
                        + ') AS t',
                    [],
                ),
                'null',
            );
            const object = jsonResponse(textBytes(
                '{"a":"one"}',
            ));
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_message_body_json(?)'
                        + ' AS body',
                    [object],
                ),
                '{"a":"one"}',
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_message_body_json(?)'
                        + ' AS body',
                    [jsonResponse(textBytes('["ada"]'))],
                ),
                null,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_message_body_json(?)'
                        + ' AS body',
                    [jsonResponse(textBytes('not-json'))],
                ),
                null,
            );
            const charset = textBytes(
                'HTTP/1.1 201 \r\n'
                + 'content-type: application/json;'
                + ' charset=utf-8\r\n'
                + '\r\n'
                + '{"a":"one"}',
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_message_body_json(?)'
                        + ' AS body',
                    [charset],
                ),
                null,
            );
            const tagged = textBytes(
                'HTTP/1.1 200 \r\n'
                + 'request-id: abc-123\r\n'
                + '\r\n'
                + '{}',
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_request_id_of(?) AS id',
                    [tagged],
                ),
                'abc-123',
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_request_id_of(?) AS id',
                    [textBytes(
                        'HTTP/1.1 200 \r\n\r\n{}',
                    )],
                ),
                null,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_request_id_of(?) AS id',
                    [new Uint8Array([
                        0xff, 13, 10, 13, 10,
                    ])],
                ),
                null,
            );
        });
    },
);
