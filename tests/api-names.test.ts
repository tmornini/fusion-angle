import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { deriveOrganization } from '../api/derive-organizations.ts';
import {
    AI_MEMBER_NAME_REFUSED,
    ORGANIZATION_NAME_REFUSED,
    PERSON_NAME_REFUSED,
    SERVICE_MEMBER_NAME_REFUSED,
} from '../shared/display-name.ts';
import {
    attemptFor,
    formWriteMessagePair,
    runWrite,
} from '../api/message-pair.ts';
import { WRITE_RESPONSE_SPECS } from '../api/routes.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { nowUtc, SYSTEM_MEMBER_ID } from '../shared/types.ts';
import { firstProviderModel } from './member-fixtures.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { DEV_TOKEN, organizationToken } from './token-fixtures.ts';
import { apiRequest } from './http-fixtures.ts';
import {
    organizationRow,
    seedAdminSchema,
    seedOrganizationDocument,
} from './test-fixtures.ts';
import { seedIdentityPii } from './identity-fixtures.ts';
import {
    NAMES_ACCEPTED,
    NAMES_REFUSED,
} from './fixtures/display-names.ts';

// One rule for a name, shared/display-name.ts, at each door
// a name is written by: an organization's rename, a person's
// PII, and an AI or service member's making and rename, over
// the lists every door's test reads (the set-password link's
// are in tests/api-set-password.test.ts). A name is stored as
// judged, trimmed; a name already held is not judged again,
// and a set one is never emptied.

// The caller, an organization admin of STARK (DEV_TOKEN).
const SELF = 'XXZruirZyAOoRpNxaDnpSA';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const ORGANIZATION_PATH = '/organizations/' + STARK;
const PII_PATH = '/identities/' + SELF + '/pii';
const ADDRESS = 'ann@example.com';
// A name the rule refuses, held below the gate.
const HELD_REFUSED = 'a\u202ea';

async function freshDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return db;
}

function piiOf(name: string) {
    return { name, email: ADDRESS, phone: '', bio: '' };
}

async function etagOf(
    db: MemoryDbAdapter,
    path: string,
): Promise<string> {
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path, token: DEV_TOKEN,
    }));
    assertStrictEquals(got.status, 200, path);
    await got.body?.cancel();
    const etag = got.headers.get('etag');
    if (etag === null) throw new Error('no ETag at ' + path);
    return etag;
}

// A PUT on the document as it now stands.
async function latchedPut(
    db: MemoryDbAdapter,
    path: string,
    body: unknown,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'PUT', path, token: DEV_TOKEN, body,
        headers: { 'if-match': await etagOf(db, path) },
    }));
}

async function nameAt(
    db: MemoryDbAdapter,
    path: string,
): Promise<string> {
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path, token: DEV_TOKEN,
    }));
    assertStrictEquals(got.status, 200, path);
    return (await got.json() as { name: string }).name;
}

Deno.test('a rename is held to the name rule', async () => {
    const db = await freshDb();
    const before = await db.messagePairs.getAll();
    for (const name of NAMES_REFUSED) {
        const answer = await latchedPut(
            db, ORGANIZATION_PATH, organizationRow(name),
        );
        assertStrictEquals(answer.status, 400, JSON.stringify(name));
        assertEquals(
            await answer.json(), { error: ORGANIZATION_NAME_REFUSED },
        );
    }
    assertEquals(await db.messagePairs.getAll(), before);
    for (const name of NAMES_ACCEPTED) {
        const answer = await latchedPut(
            db, ORGANIZATION_PATH, organizationRow(' ' + name + ' '),
        );
        assertStrictEquals(answer.status, 200, JSON.stringify(name));
        assertStrictEquals(
            (await answer.json() as { name: string }).name, name,
        );
        assertStrictEquals(await nameAt(db, ORGANIZATION_PATH), name);
        assertStrictEquals(
            (await deriveOrganization(db, STARK)).name, name,
        );
    }
});

// The 404 and the fence come first: a bad name tells nothing
// of an organization the caller cannot rename.
Deno.test('a rename of an absent or foreign organization is 404'
    + ' or 403 whatever its name', async () => {
    const db = await freshDb();
    const absent = generateIdentifier();
    const missing = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/organizations/' + absent,
        token: await organizationToken(SELF, absent),
        body: organizationRow(HELD_REFUSED),
        headers: { 'if-match': '"' + generateIdentifier() + '"' },
    }));
    assertStrictEquals(missing.status, 404);
    await missing.body?.cancel();
    const foreign = generateIdentifier();
    await seedOrganizationDocument(db, foreign, 'Wayne');
    const fenced = await handleRequest(db, apiRequest({
        method: 'PUT',
        path: '/organizations/' + foreign,
        token: DEV_TOKEN,
        body: organizationRow(HELD_REFUSED),
        headers: { 'if-match': '"' + generateIdentifier() + '"' },
    }));
    assertStrictEquals(fenced.status, 403);
    await fenced.body?.cancel();
});

Deno.test('a person\'s name is held to the same rule', async () => {
    const db = await freshDb();
    await seedIdentityPii(db, SELF, piiOf('Ann'));
    const before = await db.messagePairs.getAll();
    for (const name of NAMES_REFUSED) {
        const answer = await latchedPut(db, PII_PATH, piiOf(name));
        assertStrictEquals(answer.status, 400, JSON.stringify(name));
        assertEquals(
            await answer.json(), { error: PERSON_NAME_REFUSED },
        );
    }
    assertEquals(await db.messagePairs.getAll(), before);
    for (const name of NAMES_ACCEPTED) {
        const answer = await latchedPut(
            db, PII_PATH, piiOf(' ' + name + ' '),
        );
        assertStrictEquals(answer.status, 200, JSON.stringify(name));
        assertStrictEquals(
            (await answer.json() as { name: string }).name, name,
        );
        assertStrictEquals(await nameAt(db, PII_PATH), name);
    }
});

// '' is no name: a person not yet named keeps it, and spaces
// alone are it. A name once set is edited, never erased, by
// the person and an organization admin alike.
Deno.test('an empty name stays empty, and a set one is never'
    + ' emptied', async () => {
    const db = await freshDb();
    await seedIdentityPii(db, SELF, piiOf(''));
    for (const name of ['', '  ']) {
        const answer = await latchedPut(db, PII_PATH, piiOf(name));
        assertStrictEquals(answer.status, 200, JSON.stringify(name));
        assertStrictEquals(
            (await answer.json() as { name: string }).name, '',
        );
        assertStrictEquals(await nameAt(db, PII_PATH), '');
    }
    const named = await latchedPut(
        db, PII_PATH, piiOf('Marcus Johnson'),
    );
    assertStrictEquals(named.status, 200);
    await named.body?.cancel();
    const before = await db.messagePairs.getAll();
    for (const name of ['', '  ']) {
        const answer = await latchedPut(db, PII_PATH, piiOf(name));
        assertStrictEquals(answer.status, 400, JSON.stringify(name));
        assertEquals(
            await answer.json(), { error: PERSON_NAME_REFUSED },
        );
        const renamed = await latchedPut(
            db, ORGANIZATION_PATH, organizationRow(name),
        );
        assertStrictEquals(renamed.status, 400, JSON.stringify(name));
        assertEquals(
            await renamed.json(), { error: ORGANIZATION_NAME_REFUSED },
        );
    }
    assertEquals(await db.messagePairs.getAll(), before);
    assertStrictEquals(await nameAt(db, PII_PATH), 'Marcus Johnson');
});

// A name stored before the rule still reads, and a write that
// keeps it lands; only a new name is judged.
Deno.test('a held name the rule refuses still reads and is kept'
    + ' by a write that does not change it', async () => {
    const db = await freshDb();
    const organization = generateIdentifier();
    await seedOrganizationDocument(db, organization, HELD_REFUSED);
    await seedIdentityPii(db, SELF, piiOf(HELD_REFUSED));
    const token = await organizationToken(SELF, organization);
    const path = '/organizations/' + organization;
    const read = await handleRequest(db, apiRequest({
        method: 'GET', path, token,
    }));
    assertStrictEquals(read.status, 200);
    assertStrictEquals(
        (await read.json() as { name: string }).name, HELD_REFUSED,
    );
    const etag = read.headers.get('etag');
    if (etag === null) throw new Error('no ETag at ' + path);
    const kept = await handleRequest(db, apiRequest({
        method: 'PUT', path, token,
        body: { ...organizationRow(HELD_REFUSED), seats: 11 },
        headers: { 'if-match': etag },
    }));
    assertStrictEquals(kept.status, 200);
    await kept.body?.cancel();
    assertStrictEquals(await nameAt(db, PII_PATH), HELD_REFUSED);
    const phoned = await latchedPut(db, PII_PATH, {
        ...piiOf(HELD_REFUSED), phone: '+1 555 0100',
    });
    assertStrictEquals(phoned.status, 200);
    await phoned.body?.cancel();
    const changed = await latchedPut(
        db, PII_PATH, piiOf(HELD_REFUSED + 'a'),
    );
    assertStrictEquals(changed.status, 400);
    assertEquals(await changed.json(), { error: PERSON_NAME_REFUSED });
});

// The two kinds of member an organization admin names: each
// family's body around a name, and the words its refusal says.
const MEMBER_KINDS = [
    {
        kind: 'ai',
        label: 'an AI member',
        family: 'ai-agents',
        refusal: AI_MEMBER_NAME_REFUSED,
        bodyOf: (name: string) => ({
            name,
            description: 'A standing agent',
            skill_focus: 'drafting',
            model: firstProviderModel().id,
        }),
    },
    {
        kind: 'service',
        label: 'a service member',
        family: 'services',
        refusal: SERVICE_MEMBER_NAME_REFUSED,
        bodyOf: (name: string) => ({
            name,
            description: 'Loads the ledger export',
        }),
    },
] as const;

type MemberKind = typeof MEMBER_KINDS[number];

function memberPath(member: MemberKind, id: string): string {
    return ORGANIZATION_PATH + '/' + member.family + '/' + id;
}

// The members statement: the one door that creates either.
async function memberCreated(
    db: MemoryDbAdapter,
    member: MemberKind,
    id: string,
    name: string,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'POST',
        path: ORGANIZATION_PATH + '/memberships/',
        token: DEV_TOKEN,
        body: {
            id,
            kind: member.kind,
            membership: { type: 'member', at: nowUtc() },
            [member.kind]: member.bodyOf(name),
        },
    }));
}

// A member document stored below the gate, as the seed lands
// one: the way a name from before the rule is held.
async function memberHeld(
    db: MemoryDbAdapter,
    member: MemberKind,
    id: string,
    name: string,
): Promise<void> {
    const pattern = 'organizations/:id/' + member.family + '/:id';
    const spec = WRITE_RESPONSE_SPECS[pattern];
    if (spec === undefined || !('conditional' in spec)) {
        throw new Error('no per-write response spec for ' + pattern);
    }
    const body = member.bodyOf(name);
    const at = nowUtc();
    const messagePair = await formWriteMessagePair({
        method: 'PUT',
        pathname: memberPath(member, id),
        routePattern: pattern,
        routeSegments: ['organizations', ':id', member.family, ':id'],
        pathSegments: ['organizations', STARK, member.family, id],
        headerFields: [],
        body,
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt: at,
        organization: STARK,
        event: EVENT_FOR_NOBODY,
        responseBody: spec.successBody?.(
            [STARK, id], body, SYSTEM_MEMBER_ID, STARK,
        ),
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    const answer = await runWrite(
        db, attemptFor([messagePair]), [messagePair], at,
    );
    if (answer.outcome !== 'land') {
        throw new Error('a member document did not land');
    }
}

for (const member of MEMBER_KINDS) {
    Deno.test(member.label + '\'s name is held to the rule'
        + ' where it is made', async () => {
        const db = await freshDb();
        const before = await db.messagePairs.getAll();
        for (const name of NAMES_REFUSED) {
            const answer = await memberCreated(
                db, member, generateIdentifier(), name,
            );
            assertStrictEquals(
                answer.status, 400, JSON.stringify(name),
            );
            assertEquals(
                await answer.json(), { error: member.refusal },
            );
        }
        assertEquals(await db.messagePairs.getAll(), before);
        for (const name of NAMES_ACCEPTED) {
            const id = generateIdentifier();
            const answer = await memberCreated(
                db, member, id, ' ' + name + ' ',
            );
            assertStrictEquals(
                answer.status, 201, JSON.stringify(name),
            );
            await answer.body?.cancel();
            assertStrictEquals(
                await nameAt(db, memberPath(member, id)), name,
            );
        }
    });

    Deno.test(member.label + '\'s rename is held to the'
        + ' rule', async () => {
        const db = await freshDb();
        const id = generateIdentifier();
        const created = await memberCreated(db, member, id, 'Bot');
        assertStrictEquals(created.status, 201);
        await created.body?.cancel();
        const path = memberPath(member, id);
        const before = await db.messagePairs.getAll();
        for (const name of NAMES_REFUSED) {
            const answer = await latchedPut(
                db, path, member.bodyOf(name),
            );
            assertStrictEquals(
                answer.status, 400, JSON.stringify(name),
            );
            assertEquals(
                await answer.json(), { error: member.refusal },
            );
        }
        // An absent one is the family's miss, whatever its name.
        const absent = await handleRequest(db, apiRequest({
            method: 'PUT',
            path: memberPath(member, generateIdentifier()),
            token: DEV_TOKEN,
            body: member.bodyOf(HELD_REFUSED),
            headers: { 'if-match': '"' + generateIdentifier() + '"' },
        }));
        assertStrictEquals(absent.status, 404);
        await absent.body?.cancel();
        assertEquals(await db.messagePairs.getAll(), before);
        for (const name of NAMES_ACCEPTED) {
            const answer = await latchedPut(
                db, path, member.bodyOf(' ' + name + ' '),
            );
            assertStrictEquals(
                answer.status, 200, JSON.stringify(name),
            );
            assertStrictEquals(
                (await answer.json() as { name: string }).name, name,
            );
            assertStrictEquals(await nameAt(db, path), name);
        }
    });

    Deno.test(member.label + '\'s held name the rule refuses'
        + ' still reads and is kept', async () => {
        const db = await freshDb();
        const id = generateIdentifier();
        await memberHeld(db, member, id, HELD_REFUSED);
        const path = memberPath(member, id);
        assertStrictEquals(await nameAt(db, path), HELD_REFUSED);
        const kept = await latchedPut(db, path, {
            ...member.bodyOf(HELD_REFUSED), description: 'Kept',
        });
        assertStrictEquals(kept.status, 200);
        await kept.body?.cancel();
        const changed = await latchedPut(
            db, path, member.bodyOf(HELD_REFUSED + 'a'),
        );
        assertStrictEquals(changed.status, 400);
        assertEquals(await changed.json(), { error: member.refusal });
    });
}
