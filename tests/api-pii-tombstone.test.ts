import {
    assert,
    assertEquals,
    assertNotStrictEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import {
    claimToken,
    DEV_TOKEN,
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';
import {
    apiRequest, pairIdOf, storedPutBodyText,
    framedRequest, partBodiesOf,
} from './http-fixtures.ts';
import { basicAuthorization } from
    '../api/authentication.ts';
import {
    deriveIdentityPii,
    deriveIdentityPiiRows,
    piiEntityOf,
} from '../api/derive-identity-spine.ts';
import { documentHeadAt } from '../api/message-pair.ts';
import {
    seedAdminSchema,
} from './test-fixtures.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import {
    seedIdentityCredential,
    seedIdentityPii,
} from './identity-fixtures.ts';
import { buildMembers } from '../api/mock-data/members.ts';
import { seededMockDb, testHashPassword } from './mock-seed.ts';
import { STARK_ORGANIZATION } from
    '../api/mock-data/seed-constants.ts';
import type { MemberPiiBody } from '../shared/types.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';

// PII writes append. DELETE is a marked tombstone; derive
// treats a DELETE head as absence. Deleted values remain in
// superseded pairs.

const BASE = 'http://localhost';
const AT = '2026-01-01T00:00:00.000000Z';
// The caller's own slot. The fence admits self.
const SELF = 'XXZruirZyAOoRpNxaDnpSA';

function req(
    method: string,
    path: string,
    token: string,
    body?: unknown,
    operationId?: string,
): Request {
    return apiRequest({
        method,
        path,
        token,
        body,
        ...(operationId !== undefined ? { operationId } : {}),
    });
}

async function freshDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return db;
}

// The caller's slot starts empty, and an empty slot takes
// only an empty address (the address freeze), so each edit
// keeps the '' it read.
function humanPii(name: string) {
    return { name, email: '', phone: '', bio: '' };
}

function piiPath(id: string): string {
    return '/identities/' + id + '/';
}

async function pairsAtPii(
    db: MemoryDbAdapter,
    id: string,
) {
    const messagePairs = await ownerPairsOf(db);
    return messagePairs.filter(
        r => r.path === piiPath(id) && r.name === 'pii',
    );
}

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

async function assertOrphanPiiForbidden(
    db: MemoryDbAdapter,
    id: string,
): Promise<void> {
    const before = (await db.messagePairs.getAll()).length;
    const path = '/identities/' + id + '/pii';
    const res = await handleRequest(db, req(
        'PUT', path, DEV_TOKEN, humanPii('Ann'),
    ));
    assertStrictEquals(res.status, 403);
    assertEquals(await res.json(), {
        error: outside('PUT', path),
    });
    assertStrictEquals((await pairsAtPii(db, id)).length, 0);
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
}

async function loginPassword(
    db: MemoryDbAdapter,
    username: string,
): Promise<Response> {
    return handleRequest(db, framedRequest(
        BASE + '/authentication/authorize', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                authorization: basicAuthorization(
                    username, 's3cret-password-ok',
                ),
            },
            body: JSON.stringify({
                method: 'password',
                client_id: 'web',
                code_challenge: bytesToBase64Url(
                    await sha256Bytes('pkce-verifier-test'),
                ),
                code_challenge_method: 'S256',
            }),
        },
    ));
}

// ── 1. PUT-PUT: two pairs, the head supersedes ──

Deno.test('PUT-PUT leaves two pairs and Supersedes', async () => {
    const db = await freshDb();
    const id = SELF;
    const first = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Ann'),
    ));
    assertStrictEquals(first.status, 201);
    const firstId = pairIdOf(first);
    const second = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Ann Marie'),
    ));
    assertStrictEquals(second.status, 200);
    const secondId = pairIdOf(second);
    assertNotStrictEquals(secondId, firstId);
    const pairsAt = await pairsAtPii(db, id);
    assertStrictEquals(pairsAt.length, 2);
    assert(pairsAt.some(r => r.id === firstId));
    assert(pairsAt.some(r => r.id === secondId));
    const head = await documentHeadAt(
        db, piiPath(id), 'pii',
    );
    assertStrictEquals(head?.id, secondId);
    assertStrictEquals(head?.method, 'PUT');
    const domainRow = await deriveIdentityPii(db, id);
    assertStrictEquals(domainRow.name, 'Ann Marie');
});

// ── 2. PUT-DELETE: bodyless DELETE head, derive absent ──

Deno.test('PUT-DELETE leaves a bodyless DELETE head and an'
+ ' absent derive', async () => {
    const db = await freshDb();
    const id = SELF;
    const put = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Bob'),
    ));
    assertStrictEquals(put.status, 201);
    const putId = pairIdOf(put);
    const del = await handleRequest(db, req(
        'DELETE', '/identities/' + id + '/pii', DEV_TOKEN,
    ));
    assertStrictEquals(del.status, 204);
    const delId = pairIdOf(del);
    assertNotStrictEquals(delId, putId);
    const pairsAt = await pairsAtPii(db, id);
    assertStrictEquals(pairsAt.length, 2);
    const delRow = pairsAt.find(r => r.id === delId);
    assert(delRow);
    assertStrictEquals(delRow!.method, 'DELETE');
    assert(!delRow!.request.includes('Bob'));
    assert(pairsAt.some(r => r.id === putId
        && r.request.includes('Bob')));
    const head = await documentHeadAt(
        db, piiPath(id), 'pii',
    );
    assertStrictEquals(head?.id, delId);
    assertStrictEquals(head?.method, 'DELETE');
    await assertRejects(() => deriveIdentityPii(db, id));
});

// ── 3. DELETE-PUT: live again at three pairs ──

Deno.test('DELETE-PUT is live again at three pairs', async () => {
    const db = await freshDb();
    const id = SELF;
    const first = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Cara'),
    ));
    assertStrictEquals(first.status, 201);
    const del = await handleRequest(db, req(
        'DELETE', '/identities/' + id + '/pii', DEV_TOKEN,
    ));
    assertStrictEquals(del.status, 204);
    await assertRejects(() => deriveIdentityPii(db, id));
    const put = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Cara Restored'),
    ));
    assertStrictEquals(put.status, 201);
    const pairsAt = await pairsAtPii(db, id);
    assertStrictEquals(pairsAt.length, 3);
    const head = await documentHeadAt(
        db, piiPath(id), 'pii',
    );
    assertStrictEquals(head?.id, pairIdOf(put));
    assertStrictEquals(head?.method, 'PUT');
    const domainRow = await deriveIdentityPii(db, id);
    assertStrictEquals(domainRow.name, 'Cara Restored');
});

// ── 4. Ordinary document replay ──

Deno.test('a byte-identical resend against the LIVE slot replays'
+ ' the stored response and appends nothing', async () => {
    const db = await freshDb();
    const id = SELF;
    const operationId = generateIdentifier();
    const first = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Dana'), operationId,
    ));
    assertStrictEquals(first.status, 201);
    const firstId = pairIdOf(first);
    const countAfterFirst = (await db.messagePairs.getAll())
        .length;
    const resend = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Dana'), operationId,
    ));
    assertStrictEquals(resend.status, 200);
    assertStrictEquals(pairIdOf(resend), firstId);
    assertStrictEquals(
        (await db.messagePairs.getAll()).length,
        countAfterFirst,
    );
});

Deno.test('a superseded body put again stores a new row',
async () => {
    const db = await freshDb();
    const id = SELF;
    const operationId = generateIdentifier();
    const first = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Erin'), operationId,
    ));
    assertStrictEquals(first.status, 201);
    const firstId = pairIdOf(first);
    const second = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Erin Marie'),
    ));
    assertStrictEquals(second.status, 200);
    assertNotStrictEquals(pairIdOf(second), firstId);
    const countAfterSecond = (await db.messagePairs.getAll())
        .length;
    const resend = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Erin'), operationId,
    ));
    assertStrictEquals(resend.status, 200);
    assertNotStrictEquals(pairIdOf(resend), firstId);
    assertStrictEquals(
        (await db.messagePairs.getAll()).length,
        countAfterSecond + 1,
    );
    const pairsAt = await pairsAtPii(db, id);
    assertStrictEquals(pairsAt.length, 3);
    const domainRow = await deriveIdentityPii(db, id);
    assertStrictEquals(domainRow.name, 'Erin');
});

// ── 5. Seam: deleted PII remains in superseded pairs ──

const ERASED_NAME = 'Erasable Person';
const ERASED_EMAIL = 'erasable@example.com';
const ERASED_PHONE = '555-0100';
const ERASED_BIO = 'the erasure-completeness pin body text';
const EDITED_NAME = 'Erasable Renamed';
const EDITED_PHONE = '555-0199';
const EDITED_BIO = 'the edited erasure-completeness pin text';

// The first address is the seed's to land (the PII PUT
// takes none on an empty slot); the edit keeps it.
Deno.test('deleted PII remains in superseded pairs; login is 401',
async () => {
    const db = await freshDb();
    const id = SELF;
    await seedIdentityPii(db, id, {
        name: ERASED_NAME, email: ERASED_EMAIL,
        phone: ERASED_PHONE, bio: ERASED_BIO,
    });
    const phc = await testHashPassword('s3cret-password-ok');
    await seedIdentityCredential(
        db, id, generateIdentifier(), {
            identity_id: id, kind: 'password',
            status: 'set',
            at: AT,
        },
        phc,
    );
    const edit = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        {
            name: EDITED_NAME, email: ERASED_EMAIL,
            phone: EDITED_PHONE, bio: EDITED_BIO,
        },
    ));
    assertStrictEquals(edit.status, 200);
    const erase = await handleRequest(db, req(
        'DELETE', '/identities/' + id + '/pii', DEV_TOKEN,
    ));
    assertStrictEquals(erase.status, 204);
    await assertRejects(() => deriveIdentityPii(db, id));

    const pairsAt = await pairsAtPii(db, id);
    assertStrictEquals(pairsAt.length, 3);
    const piiText = pairsAt
        .map(r => r.request + r.response).join('');
    assert(piiText.includes(ERASED_NAME));
    assert(piiText.includes(ERASED_EMAIL));
    assert(piiText.includes(EDITED_NAME));
    const livePii = await deriveIdentityPiiRows(db);
    assert(!livePii.some(r => r.id === id));
    assert(!livePii.some(r =>
        r.name === ERASED_NAME
            || r.name === EDITED_NAME
            || r.email === ERASED_EMAIL));
    const login = await loginPassword(db, ERASED_EMAIL);
    assertStrictEquals(login.status, 401);
    assertEquals(
        await login.json(), { error: 'invalid_grant' },
    );
});

// ── 6. Confinement: no document splices ──

Deno.test('PUT-PUT-DELETE adds exactly three pairs (no document'
+ ' splices)', async () => {
    const db = await freshDb();
    const id = SELF;
    const first = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Ann'),
    ));
    assertStrictEquals(first.status, 201);
    const second = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii', DEV_TOKEN,
        humanPii('Ann Marie'),
    ));
    assertStrictEquals(second.status, 200);
    const del = await handleRequest(db, req(
        'DELETE', '/identities/' + id + '/pii', DEV_TOKEN,
    ));
    assertStrictEquals(del.status, 204);
    const pairsAt = await pairsAtPii(db, id);
    assertStrictEquals(pairsAt.length, 3);
    const head = await documentHeadAt(
        db, piiPath(id), 'pii',
    );
    assertStrictEquals(head?.id, pairIdOf(del));
    assertStrictEquals(head?.method, 'DELETE');
});

// An unseated id never reaches the tombstone story.
Deno.test('a membership-less identity PII put is forbidden',
async () => {
    await assertOrphanPiiForbidden(
        await freshDb(), 'tyqfBGunVEufdtzApefuyw',
    );
});

// The accept form fills from the person's own PII before any
// seat exists; its writes and every other identity stay shut.
Deno.test("a seatless person reads their own PII and no one else's",
async () => {
    const db = await freshDb();
    const SARAH = 'MQFcPtrZPIGjMCRAXtZUnA';
    const PERSON = generateIdentifier();
    const fields = humanPii('Tony');
    const put = await handleRequest(db, req(
        'PUT', '/identities/' + PERSON + '/pii',
        await organizationToken(PERSON), fields,
    ));
    assertStrictEquals(put.status, 201);
    const seatless = await reachableToken(PERSON, []);
    const own = await handleRequest(db, req(
        'GET', '/identities/' + PERSON + '/pii', seatless,
    ));
    assertStrictEquals(own.status, 200);
    const body = await own.json();
    assertEquals(
        ['name', 'email', 'phone', 'bio'].map(k => body[k]),
        ['Tony', '', '', ''],
    );
    const sarahPath = '/identities/' + SARAH + '/pii';
    const other = await handleRequest(db, req(
        'GET', sarahPath, seatless,
    ));
    assertStrictEquals(other.status, 403);
    assertEquals(await other.json(), {
        error: outside('GET', sarahPath),
    });
    const write = await handleRequest(db, req(
        'PUT', '/identities/' + PERSON + '/pii',
        seatless, humanPii('Changed'),
    ));
    assertStrictEquals(write.status, 403);
    assertEquals(await write.json(), {
        error: 'forbidden: identity has no organization',
    });
});

// What the fence answers a caller it refuses, by the token
// that is seatless: one that names no organization, and one
// that names a default organization it no longer reaches.
const SEATLESS_FENCES: readonly [
    string,
    (id: string) => Promise<string>,
    string,
][] = [
    [
        'no organization',
        (id) => reachableToken(id, []),
        'forbidden: identity has no organization',
    ],
    [
        'a default organization',
        (id) => claimToken({
            sub: id,
            organization: STARK_ORGANIZATION,
            organizations: [],
            roles: [],
        }),
        'forbidden: no longer a member of this organization',
    ],
];

Deno.test('a seatless caller\'s own PII answers its GET and no'
+ ' write, as the fence gives', async () => {
    for (const [label, tokenOf, fenced] of SEATLESS_FENCES) {
        const db = await freshDb();
        const person = generateIdentifier();
        const never = generateIdentifier();
        const path = '/identities/' + person + '/pii';
        const put = await handleRequest(db, req(
            'PUT', path, await organizationToken(person),
            humanPii('Tony'),
        ));
        assertStrictEquals(put.status, 201);
        const seatless = await tokenOf(person);
        const own = await handleRequest(db, req(
            'GET', path, seatless,
        ));
        assertStrictEquals(own.status, 200, label);
        assertEquals(await own.json(), {
            id: person, ...humanPii('Tony'),
        }, label);
        for (const method of ['PUT', 'DELETE']) {
            const refused = await handleRequest(db, req(
                method, path, seatless,
                method === 'PUT' ? humanPii('Changed') : undefined,
            ));
            assertStrictEquals(refused.status, 403, label + method);
            assertEquals(
                await refused.json(), { error: fenced },
                label + method,
            );
        }
        assertStrictEquals(
            (await pairsAtPii(db, person)).length, 1, label,
        );
        // Where no PII was ever written.
        const none = await handleRequest(db, req(
            'GET', '/identities/' + never + '/pii',
            await tokenOf(never),
        ));
        assertStrictEquals(none.status, 404, label);
        await none.body?.cancel();
        // Where it is removed.
        await handleRequest(db, req(
            'DELETE', path, await organizationToken(person),
        )).then((answer) => answer.body?.cancel());
        const gone = await handleRequest(db, req(
            'GET', path, seatless,
        ));
        assertStrictEquals(gone.status, 410, label);
        await gone.body?.cancel();
    }
});

Deno.test('a seatless caller is refused another identity\'s GET'
+ ' by one body, whether it exists, is removed, or is live',
async () => {
    for (const [label, tokenOf] of SEATLESS_FENCES) {
        const db = await freshDb();
        const live = generateIdentifier();
        const removed = generateIdentifier();
        const absent = generateIdentifier();
        for (const id of [live, removed]) {
            const put = await handleRequest(db, req(
                'PUT', '/identities/' + id + '/pii',
                await organizationToken(id), humanPii('Ann'),
            ));
            assertStrictEquals(put.status, 201);
        }
        const erased = await handleRequest(db, req(
            'DELETE', '/identities/' + removed + '/pii',
            await organizationToken(removed),
        ));
        assertStrictEquals(erased.status, 204);
        const caller = await tokenOf(generateIdentifier());
        const answers: unknown[] = [];
        for (const id of [live, removed, absent]) {
            const path = '/identities/' + id + '/pii';
            const answer = await handleRequest(db, req(
                'GET', path, caller,
            ));
            assertStrictEquals(answer.status, 403, label + id);
            answers.push(
                (await answer.json() as { error: string })
                    .error.replace(id, '<id>'),
            );
        }
        assertEquals(
            answers,
            [answers[0], answers[0], answers[0]],
            label,
        );
        assertEquals(
            answers[0],
            outside('GET', '/identities/<id>/pii'),
            label,
        );
    }
});

// G5: stored PUT = piiEntityOf (GET derive). GET self-only
// so this pin writes and reads the caller's own slot.
Deno.test('stored PUT body equals piiEntityOf', async () => {
    const db = await freshDb();
    const id = SELF;
    const fields = humanPii('Gina');
    const put = await handleRequest(db, req(
        'PUT', '/identities/' + id + '/pii',
        DEV_TOKEN, fields,
    ));
    assertStrictEquals(put.status, 201);
    const stored = JSON.parse(
        await storedPutBodyText(
            db, '/identities/' + id + '/', 'pii',
        ),
    );
    const expected = piiEntityOf(id, {
        name: 'pii',
        messagePairId: id,
        method: 'PUT',
        body: fields,
    });
    assertStrictEquals(Object.keys(expected)[0], 'id');
    assertEquals(stored, expected);
    assertEquals(stored, await deriveIdentityPii(db, id));
    assertEquals(stored, await put.json());
    const got = await handleRequest(db, req(
        'GET', '/identities/' + id + '/pii', DEV_TOKEN,
    ));
    assertStrictEquals(got.status, 200);
    assertEquals(stored, await got.json());
});

// ── A removed identity PII reads absent on its identity ──

// The seed's Jessica Park, a Stark co-member of SELF.
const JESSICA_PARK = 'zyGBRshxOnKHUfcyFRqowg';

Deno.test('a removed identity PII reads absent on its identity,'
+ ' held PII reads held, and the roster still names its person',
async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const removed = await handleRequest(db, req(
        'DELETE', '/identities/' + JESSICA_PARK + '/pii', token,
    ));
    assertStrictEquals(removed.status, 204);
    const gone = await handleRequest(db, req(
        'GET', '/identities/' + JESSICA_PARK + '/pii', token,
    ));
    assertStrictEquals(gone.status, 410);
    await gone.body?.cancel();
    const presence = async (id: string) => {
        const got = await handleRequest(db, req(
            'GET', '/identities/' + id, token,
        ));
        assertStrictEquals(got.status, 200);
        return (await got.json()).pii;
    };
    assertStrictEquals(await presence(JESSICA_PARK), 'absent');
    assertStrictEquals(await presence(SELF), 'held');
    const identities = await partBodiesOf<{
        id: string; pii: string;
    }>(await handleRequest(db, req('GET', '/identities/', token)));
    const listed = new Map(
        identities.map((row) => [row.id, row.pii]),
    );
    assertStrictEquals(listed.get(JESSICA_PARK), 'absent');
    assertStrictEquals(listed.get(SELF), 'held');
    const seats = await partBodiesOf<{
        identity_id: string; pii?: MemberPiiBody;
    }>(await handleRequest(db, req(
        'GET',
        '/organizations/' + STARK_ORGANIZATION
            + '/memberships/?state=accepted',
        token,
    )));
    const seated = new Map(
        seats.map((row) => [row.identity_id, row.pii]),
    );
    const seeded = buildMembers().find(
        (member) => member.id === JESSICA_PARK,
    )!;
    assertEquals(seated.get(JESSICA_PARK), {
        name: seeded.name,
        email: seeded.email,
        phone: seeded.phone,
        bio: seeded.bio,
    });
});
