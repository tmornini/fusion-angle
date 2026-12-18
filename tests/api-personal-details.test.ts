import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import {
    BIO_MAX_LENGTH,
    BIO_REFUSED,
    PHONE_MAX_LENGTH,
    PHONE_REFUSED,
} from '../shared/display-name.ts';
import { DEV_TOKEN } from './token-fixtures.ts';
import { apiRequest } from './http-fixtures.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { seedIdentityPii } from './identity-fixtures.ts';

// A person's phone and bio, which enter beside the name by
// PUT identities/:id/pii, each held to its own rule
// (shared/display-name.ts): a length in code points and no
// formatting characters, a phone on one line and a bio with
// line feeds. Each is stored trimmed; a value already held
// is not judged again.

// The caller, an organization admin of STARK (DEV_TOKEN).
const SELF = 'XXZruirZyAOoRpNxaDnpSA';
const PII_PATH = '/identities/' + SELF + '/pii';
const ADDRESS = 'ann@example.com';
// One code point, two UTF-16 units.
const ASTRAL = '\u{1f600}';

type Pii = {
    name: string; email: string; phone: string; bio: string;
};

function piiWith(fields: Partial<Pii>): Pii {
    return {
        name: 'Ann', email: ADDRESS, phone: '', bio: '', ...fields,
    };
}

// Text of `length` code points, one of them astral.
function textOf(length: number): string {
    return ASTRAL + 'a'.repeat(length - 1);
}

async function freshDb(held: Pii): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await seedIdentityPii(db, SELF, held);
    return db;
}

async function piiAt(db: MemoryDbAdapter): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'GET', path: PII_PATH, token: DEV_TOKEN,
    }));
}

async function storedPii(
    db: MemoryDbAdapter,
): Promise<Pii & { id: string }> {
    const got = await piiAt(db);
    assertStrictEquals(got.status, 200);
    return await got.json() as Pii & { id: string };
}

// A PUT on the PII as it now stands.
async function latchedPut(
    db: MemoryDbAdapter,
    body: Pii,
): Promise<Response> {
    const got = await piiAt(db);
    assertStrictEquals(got.status, 200);
    await got.body?.cancel();
    const etag = got.headers.get('etag');
    if (etag === null) throw new Error('no ETag at ' + PII_PATH);
    return handleRequest(db, apiRequest({
        method: 'PUT', path: PII_PATH, token: DEV_TOKEN, body,
        headers: { 'if-match': etag },
    }));
}

// Each field's refused values, with the reason they meet.
const REFUSALS: readonly (readonly [
    keyof Pii, string, readonly string[],
])[] = [
    ['phone', PHONE_REFUSED, [
        textOf(PHONE_MAX_LENGTH + 1),
        '+1 555\n0100',
        '+1 555\r0100',
        '+1 555\u20280100',
        '+1 555\u202e0100',
        '+1 555\u00000100',
        'x'.repeat(200_000),
    ]],
    ['bio', BIO_REFUSED, [
        textOf(BIO_MAX_LENGTH + 1),
        'Leads\rthe team',
        'Leads\r\nthe team',
        'Leads\u2028the team',
        'Leads\u202ethe team',
        'Leads\u0000the team',
        'Leads \ud83d\n\ude00 the team',
        'x'.repeat(200_000),
    ]],
];

for (const [field, refusal, values] of REFUSALS) {
    Deno.test(`a ${field} the rule refuses is 400 and stores`
        + ' nothing', async () => {
        const db = await freshDb(piiWith({}));
        const before = await db.messagePairs.getAll();
        for (const value of values) {
            const answer = await latchedPut(
                db, piiWith({ [field]: value }),
            );
            assertStrictEquals(
                answer.status, 400, JSON.stringify(value),
            );
            assertEquals(await answer.json(), { error: refusal });
        }
        assertEquals(await db.messagePairs.getAll(), before);
    });
}

// Each field's accepted values, as sent and as stored.
const ACCEPTED: readonly (readonly [
    keyof Pii, readonly (readonly [string, string])[],
])[] = [
    ['phone', [
        [' +1 (555) 201-3847 ', '+1 (555) 201-3847'],
        [textOf(PHONE_MAX_LENGTH), textOf(PHONE_MAX_LENGTH)],
        [' ' + textOf(PHONE_MAX_LENGTH) + '\n',
            textOf(PHONE_MAX_LENGTH)],
        ['', ''],
    ]],
    ['bio', [
        [' Leads the team. ', 'Leads the team.'],
        ['Leads the team.\n\nAnd the next.',
            'Leads the team.\n\nAnd the next.'],
        [textOf(BIO_MAX_LENGTH), textOf(BIO_MAX_LENGTH)],
        ['\n' + textOf(BIO_MAX_LENGTH) + '\n ',
            textOf(BIO_MAX_LENGTH)],
        ['', ''],
    ]],
];

for (const [field, values] of ACCEPTED) {
    Deno.test(`a ${field} the rule accepts is stored`
        + ' trimmed', async () => {
        const db = await freshDb(piiWith({}));
        for (const [sent, stored] of values) {
            const answer = await latchedPut(
                db, piiWith({ [field]: sent }),
            );
            assertStrictEquals(
                answer.status, 200, JSON.stringify(sent),
            );
            assertStrictEquals(
                (await answer.json() as Pii)[field], stored,
            );
            assertStrictEquals((await storedPii(db))[field], stored);
        }
    });
}

// A phone or a bio stored before the rule still reads, and a
// write that keeps it lands: a person whose details predate
// the rule can still edit the rest of them.
Deno.test('a held phone and bio the rule refuses do not block'
    + ' an edit of the name', async () => {
    const held = piiWith({
        phone: textOf(PHONE_MAX_LENGTH + 1),
        bio: 'Leads\u202ethe team' + textOf(BIO_MAX_LENGTH),
    });
    const db = await freshDb(held);
    assertEquals(await storedPii(db), { id: SELF, ...held });
    const renamed = await latchedPut(
        db, { ...held, name: 'Ann Lee' },
    );
    assertStrictEquals(renamed.status, 200);
    await renamed.body?.cancel();
    assertEquals(
        await storedPii(db), { id: SELF, ...held, name: 'Ann Lee' },
    );
    const phoned = await latchedPut(
        db, { ...held, phone: held.phone + 'a' },
    );
    assertStrictEquals(phoned.status, 400);
    assertEquals(await phoned.json(), { error: PHONE_REFUSED });
    const bioed = await latchedPut(
        db, { ...held, bio: held.bio + 'a' },
    );
    assertStrictEquals(bioed.status, 400);
    assertEquals(await bioed.json(), { error: BIO_REFUSED });
});

// A slot with no PII yet has nothing held: every value is
// judged.
Deno.test('PII written where none is held judges every'
    + ' value', async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const before = await db.messagePairs.getAll();
    const fresh = { name: '', email: '', phone: '', bio: '' };
    for (const [body, refusal] of [
        [{ ...fresh, phone: textOf(PHONE_MAX_LENGTH + 1) },
            PHONE_REFUSED],
        [{ ...fresh, bio: textOf(BIO_MAX_LENGTH + 1) }, BIO_REFUSED],
    ] as const) {
        const answer = await handleRequest(db, apiRequest({
            method: 'PUT', path: PII_PATH, token: DEV_TOKEN, body,
        }));
        assertStrictEquals(answer.status, 400);
        assertEquals(await answer.json(), { error: refusal });
    }
    assertEquals(await db.messagePairs.getAll(), before);
});
