import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    IDENTITY_CREATION_HOLD_BODY,
    ORGANIZATION_ROW_FOR_SHARE_BODY,
    ORGANIZATION_ROW_FOR_UPDATE_BODY,
    POSTGRES_FENCE,
    POSTGRES_MESSAGE_PAIRS_TABLE,
} from '../api/schema-postgres.ts';
import { ROOT_NAME, ROOT_PATH } from '../api/ledger-root.ts';
import { ORGANIZATIONS_PATH } from '../api/organization-hold.ts';
import { sha256Hex } from '../shared/digest.ts';

// The table's DDL digest on master. The fence never
// alters the table, so a deployed table and this DDL stay
// one table (spec decision 11).
const MESSAGE_PAIRS_TABLE_DIGEST =
    'daef81cf3dc3e143fb087c5c629b872ba7199bdbf725c99928a47954d72d8da9';

const CREATE = /\bCREATE\b/gi;
const DDL = new RegExp(
    String.raw`\bCREATE\s+(?:UNIQUE\s+)?(?:OR\s+REPLACE\s+)?`
    + String.raw`(?:TABLE|INDEX|FUNCTION|VIEW|ROLE|POLICY|SCHEMA`
    + String.raw`|TRIGGER)\s+(?:IF\s+NOT\s+EXISTS\s+)?`
    + String.raw`([A-Za-z_][\w.]*)`,
    'gi',
);

Deno.test('the table DDL is byte-identical to master\'s DDL',
async () => {
    assertStrictEquals(
        await sha256Hex(POSTGRES_MESSAGE_PAIRS_TABLE),
        MESSAGE_PAIRS_TABLE_DIGEST,
    );
});

// FOR UPDATE and the view's method = 'DELETE' are not
// statements, so none of these match them.
// COLUMN is optional after ADD and DROP; a table may be
// named with its schema.
const COLUMN_CHANGE =
    /ALTER\s+TABLE[^;]*\b(?:(?:ADD|DROP)\b|(?:ALTER|RENAME)\s+COLUMN\b)/i;
const ROW_UPDATE = /\bUPDATE\s+[\w.]+\s+SET\b/i;
const ROW_DELETE = /\bDELETE\s+FROM\b/i;

Deno.test('the fence shapes catch every form they name', () => {
    for (
        const statement of [
            'ALTER TABLE fa_message_pairs ADD COLUMN n int;',
            'ALTER TABLE fa_message_pairs ADD n int;',
            'ALTER TABLE fa_message_pairs DROP n;',
            'ALTER TABLE fa_message_pairs RENAME COLUMN n TO m;',
        ]
    ) {
        assertMatch(statement, COLUMN_CHANGE);
    }
    assertMatch('UPDATE fa_message_pairs SET n = 1;', ROW_UPDATE);
    assertMatch(
        'UPDATE public.fa_message_pairs SET n = 1;', ROW_UPDATE,
    );
    assertMatch('DELETE FROM fa_message_pairs;', ROW_DELETE);
});

Deno.test('the fence alters no column and changes no row',
() => {
    assertNotMatch(POSTGRES_FENCE, COLUMN_CHANGE);
    assertNotMatch(POSTGRES_FENCE, ROW_UPDATE);
    assertNotMatch(POSTGRES_FENCE, ROW_DELETE);
});

Deno.test('every CREATE in the fence names an fa_ object', () => {
    const named = [...POSTGRES_FENCE.matchAll(DDL)]
        .map((match) => match[1]!);
    assert(named.length > 0, 'the fence creates nothing');
    assertStrictEquals(
        named.length,
        [...POSTGRES_FENCE.matchAll(CREATE)].length,
    );
    assertEquals(
        named.filter((name) => !name.startsWith('fa_')),
        [],
    );
});

// The row functions write the organizations path as a
// literal; a bound path could name another family.
Deno.test('the organization row functions read ORGANIZATIONS_PATH',
() => {
    const path = "path = '" + ORGANIZATIONS_PATH + "'";
    for (const body of [
        ORGANIZATION_ROW_FOR_SHARE_BODY,
        ORGANIZATION_ROW_FOR_UPDATE_BODY,
    ]) {
        assert(body.includes(path), body);
    }
});

// The hold writes the root's address as literals too, and
// takes the row whole: a share would let two holders in.
Deno.test('the creation hold reads the ledger root', () => {
    const body = IDENTITY_CREATION_HOLD_BODY;
    assert(body.includes("path = '" + ROOT_PATH + "'"), body);
    assert(body.includes("name = '" + ROOT_NAME + "'"), body);
    assert(body.endsWith(' FOR UPDATE'), body);
});
