import {
    assert,
    assertEquals,
    assertMatch,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { seededMockDb } from './mock-seed.ts';
import { devToken, organizationToken } from './token-fixtures.ts';
import {
    seedAdminSchema,
    seedOrganizationDocument,
} from './test-fixtures.ts';
import {
    apiRequest,
    assertPartIsDocumentGet,
    assertPartsAreHeads,
    membershipJoinReader,
    partsOf,
} from './http-fixtures.ts';
import {
    instanceReader,
    loadAttributeSchemaById,
} from '../api/routes.ts';
import {
    servedBodyOf,
    type Reader,
} from '../api/served-response.ts';
import {
    matchingCollection,
    servedSelection,
    wholeCollectionSelection,
    wholeHeadSelection,
} from '../api/head-reads.ts';
import { ledgerFields } from './ledger-row.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { landMembership } from './membership-fixtures.ts';
import { membershipOf } from '../api/memberships.ts';
import { ORGANIZATION_TWO } from '../api/mock-data/seed-constants.ts';
import { nowUtc, type MessagePairEntity } from '../shared/types.ts';
import {
    attemptFor,
    canonicalPath,
    formWriteMessagePair,
    runWrite,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { captureConsole } from './fixtures/console-capture.ts';

const STARK = 'AjdvjuECVZEgZoFajaIEkg';

const STREAM: readonly [string, (id: string) => string][] = [
    ['/identities/', (id) => '/identities/' + id],
    ...['ideas', 'projects', 'work-orders', 'objectives', 'ai-agents'].map(
        (family) => [
            '/organizations/' + STARK + '/' + family + '/',
            (id: string) => '/organizations/' + STARK + '/'
                + family + '/' + id,
        ] as [string, (id: string) => string],
    ),
];

for (const [collection, documentOf] of STREAM) {
    Deno.test(collection + ' serves its heads as parts',
    async () => {
        const db = await seededMockDb();
        const token = await organizationToken();
        const got = await handleRequest(db, apiRequest({
            method: 'GET', path: collection, token,
        }));
        assertStrictEquals(got.status, 200);
        assertMatch(
            got.headers.get('content-type')!,
            /^multipart\/mixed; boundary=[0-9a-f-]{36}$/,
        );
        assertStrictEquals(got.headers.get('etag'), null);
        const parts = await partsOf<{ id: string }>(got);
        await assertPartsAreHeads(db, parts, { sees: 'whole' });
        const first = parts[0]!;
        await assertPartIsDocumentGet(
            db, token, first, documentOf(first.body().toValue().id),
        );
    });
}

Deno.test('an empty collection answers 204', async () => {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    const token = await organizationToken();
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/organizations/' + STARK + '/ideas/',
        token,
    }));
    assertStrictEquals(got.status, 204);
    assertStrictEquals(await got.text(), '');
    assertMatch(got.headers.get('date')!, /GMT$/);
    assert(got.headers.get('request-id') !== null);
});

const ME = 'XXZruirZyAOoRpNxaDnpSA';
const AT = '2026-01-01T00:00:00.000000Z';

// The seed writes no token or provider of the admin's, so
// each collection gets two documents written through the
// gate before it is read.
async function identityCollectionsDb(token: string) {
    const db = await seededMockDb();
    const chain = generateIdentifier();
    for (const jti of [generateIdentifier(), generateIdentifier()]) {
        const put = await handleRequest(db, apiRequest({
            method: 'PUT',
            path: '/identities/' + ME + '/tokens/' + jti,
            token,
            body: {
                jti, identity_id: ME, action: 'issued',
                chain_id: chain, at: AT,
            },
        }));
        assert(put.ok, 'token PUT ' + put.status);
        await put.body?.cancel();
    }
    for (const provider of ['google', 'github']) {
        const put = await handleRequest(db, apiRequest({
            method: 'PUT',
            path: '/identities/' + ME + '/providers/'
                + generateIdentifier(),
            token,
            body: {
                identity_id: ME, provider,
                provider_subject: 'sub-' + provider,
                action: 'linked', at: AT,
            },
        }));
        assert(put.ok, 'provider PUT ' + put.status);
        await put.body?.cancel();
    }
    return db;
}

const IDENTITY_COLLECTIONS: readonly [string, Reader][] = [
    ['credentials', { sees: 'whole' }],
    ['tokens', { sees: 'whole' }],
    ['providers', { sees: 'whole' }],
];

for (const [family, reader] of IDENTITY_COLLECTIONS) {
    const collection = '/identities/' + ME + '/' + family + '/';
    Deno.test(collection + ' serves its heads as parts',
    async () => {
        const token = await organizationToken();
        const db = await identityCollectionsDb(token);
        const got = await handleRequest(db, apiRequest({
            method: 'GET', path: collection, token,
        }));
        assertStrictEquals(got.status, 200);
        assertMatch(
            got.headers.get('content-type')!,
            /^multipart\/mixed; boundary=[0-9a-f-]{36}$/,
        );
        assertStrictEquals(got.headers.get('etag'), null);
        const parts = await partsOf<{ id: string }>(got);
        await assertPartsAreHeads(db, parts, reader);
        for (const part of parts) {
            await assertPartIsDocumentGet(
                db, token, part,
                collection + part.body().toValue().id,
            );
        }
    });
}

// A credential's state holds no secret (spec decision 6), so
// no part serves one, to admins included.
Deno.test('no credential part holds its secret', async () => {
    const db = await seededMockDb();
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + ME + '/credentials/',
        token: await organizationToken(),
    }));
    const parts = await partsOf(got);
    assert(parts.length > 0, 'the admin holds credentials');
    for (const part of parts) {
        assert(!part.body().toText().includes('"secret"'));
    }
});

Deno.test('an identity\'s organizations are the organizations'
    + ' it holds an accepted membership in', async () => {
    const db = await seededMockDb();
    const id = generateIdentifier();
    await seedPersonIdentity(db, id, {
        name: 'Seated', email: id.toLowerCase() + '@example.com',
        phone: '', bio: '',
    });
    await seedSeat(db, STARK, id, 'member');
    const token = await devToken(id);
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + id + '/organizations/',
        token,
    }));
    assertStrictEquals(got.status, 200);
    const parts = await partsOf<{ id: string }>(got);
    await assertPartsAreHeads(db, parts, { sees: 'whole' });
    assertEquals(
        parts.map((part) => part.body().toValue().id),
        [STARK],
    );
    await assertPartIsDocumentGet(
        db, await organizationToken(id), parts[0]!,
        '/organizations/' + STARK,
    );
});

Deno.test('an identity with no seat has no organizations',
async () => {
    const db = await seededMockDb();
    const id = generateIdentifier();
    await seedPersonIdentity(db, id, {
        name: 'Unseated', email: id.toLowerCase() + '@example.com',
        phone: '', bio: '',
    });
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + id + '/organizations/',
        token: await devToken(id),
    }));
    assertStrictEquals(got.status, 204);
    assertStrictEquals(await got.text(), '');
});

Deno.test('an accepted membership with no seat lists'
    + ' that organization', async () => {
    const db = await seededMockDb();
    const id = generateIdentifier();
    await seedPersonIdentity(db, id, {
        name: 'Member', email: id.toLowerCase() + '@example.com',
        phone: '', bio: '',
    });
    await seedOrganizationDocument(db, STARK, 'Stark');
    await landMembership(
        db, STARK, id, 'accepted', 'member', AT,
    );
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + id + '/organizations/',
        token: await devToken(id),
    }));
    assertStrictEquals(got.status, 200);
    const parts = await partsOf<{ id: string }>(got);
    await assertPartsAreHeads(db, parts, { sees: 'whole' });
    assertEquals(
        parts.map((part) => part.body().toValue().id),
        [STARK],
    );
    await assertPartIsDocumentGet(
        db, await organizationToken(id), parts[0]!,
        '/organizations/' + STARK,
    );
});

// seedSeat's accepted mirror, then a head that is not
// accepted. The seat stays; the list does not keep it.
const NON_ACCEPTED = [
    'pending', 'declined', 'revoked', 'removed',
] as const;

for (const state of NON_ACCEPTED) {
    Deno.test('a ' + state
        + ' membership head lists no organization',
    async () => {
        const db = await seededMockDb();
        const id = generateIdentifier();
        await seedPersonIdentity(db, id, {
            name: 'Head',
            email: id.toLowerCase() + '@example.com',
            phone: '', bio: '',
        });
        await seedOrganizationDocument(db, STARK, 'Stark');
        await seedSeat(db, STARK, id, 'member');
        await landMembership(
            db, STARK, id, state, 'member',
            '2026-07-01T00:00:00.000000Z',
        );
        assertStrictEquals(
            await membershipOf(db, STARK, id),
            null,
        );
        const got = await handleRequest(db, apiRequest({
            method: 'GET',
            path: '/identities/' + id + '/organizations/',
            token: await devToken(id),
        }));
        assertStrictEquals(got.status, 204);
        assertStrictEquals(await got.text(), '');
    });
}

Deno.test('organizations follow head order, not'
    + ' membership at', async () => {
    const db = await seededMockDb();
    const id = generateIdentifier();
    await seedPersonIdentity(db, id, {
        name: 'Ordered',
        email: id.toLowerCase() + '@example.com',
        phone: '', bio: '',
    });
    const heads = await db.messagePairs
        .getCollectionHeadPairs(
            canonicalPath(undefined, '/organizations/'),
        );
    const storeOrder = heads
        .map((head) => head.name)
        .filter((name) =>
            name === STARK || name === ORGANIZATION_TWO
        );
    const leading = storeOrder[0];
    const trailing = storeOrder[1];
    assert(leading !== undefined);
    assert(trailing !== undefined);
    assert(leading !== trailing);
    await landMembership(
        db, leading, id, 'accepted', 'member',
        '2026-06-01T00:00:00.000000Z',
    );
    await landMembership(
        db, trailing, id, 'accepted', 'member',
        '2026-01-01T00:00:00.000000Z',
    );
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + id + '/organizations/',
        token: await devToken(id),
    }));
    assertStrictEquals(got.status, 200);
    const parts = await partsOf<{ id: string }>(got);
    await assertPartsAreHeads(db, parts, { sees: 'whole' });
    const ids = parts.map(
        (part) => part.body().toValue().id,
    );
    assertEquals(ids, [leading, trailing]);
    assert(
        ids[0] !== trailing,
        'parts follow organization heads, not at',
    );
});

const FLOWS = '/organizations/' + STARK + '/flows/';
// Customer Onboarding carries a record binding and 39 work
// orders; Fusion Angle Flow carries no work order.
const ONBOARDING = 'esKujtyQFYUJaVSXWwavzA';
const UNWORKED = 'GgfDbXOJUvvaCekCTcvhuw';

Deno.test(FLOWS + ' serves its heads as parts, each its'
    + ' document GET', async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path: FLOWS, token,
    }));
    assertStrictEquals(got.status, 200);
    assertMatch(
        got.headers.get('content-type')!,
        /^multipart\/mixed; boundary=[0-9a-f-]{36}$/,
    );
    assertStrictEquals(got.headers.get('etag'), null);
    const parts = await partsOf<{ id: string }>(got);
    await assertPartsAreHeads(db, parts, { sees: 'whole' });
    for (const part of parts) {
        await assertPartIsDocumentGet(
            db, token, part, FLOWS + part.body().toValue().id,
        );
    }
});

Deno.test('a state-deleted flow is no part of its collection',
async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const partsNamed = async (): Promise<string[]> => {
        const parts = await partsOf<{ id: string }>(
            await handleRequest(db, apiRequest({
                method: 'GET', path: FLOWS, token,
            })),
        );
        await assertPartsAreHeads(db, parts, { sees: 'whole' });
        return parts
            .map((part) => part.body().toValue().id)
            .filter((id) => id === ONBOARDING);
    };
    assertEquals(await partsNamed(), [ONBOARDING]);
    const read = await handleRequest(db, apiRequest({
        method: 'GET', path: FLOWS + ONBOARDING, token,
    }));
    assertStrictEquals(read.status, 200);
    const stored = await read.json() as Record<string, unknown>;
    const { id: _id, ...body } = stored;
    const deleted = await handleRequest(db, apiRequest({
        method: 'PUT', path: FLOWS + ONBOARDING, token,
        headers: { 'if-match': read.headers.get('etag')! },
        body: {
            ...body,
            state: 'deleted', state_at: AT,
            state_event_id: generateIdentifier(),
            graphDelta: {
                nodes: [], edges: [], deletions: [],
                memberEvents: [], attributeEvents: [],
            },
            revivals: [],
        },
    }));
    assertStrictEquals(deleted.status, 200);
    await deleted.body?.cancel();
    assertEquals(await partsNamed(), []);
});

for (const join of ['records', 'work-orders']) {
    const collection = FLOWS + ONBOARDING + '/' + join + '/';
    Deno.test(collection + ' serves its join heads as parts',
    async () => {
        const db = await seededMockDb();
        const got = await handleRequest(db, apiRequest({
            method: 'GET', path: collection,
            token: await organizationToken(),
        }));
        assertStrictEquals(got.status, 200);
        assertMatch(
            got.headers.get('content-type')!,
            /^multipart\/mixed; boundary=[0-9a-f-]{36}$/,
        );
        assertStrictEquals(got.headers.get('etag'), null);
        const parts = await partsOf<{ flow_id: string }>(got);
        await assertPartsAreHeads(db, parts, { sees: 'whole' });
        for (const part of parts) {
            assertStrictEquals(
                part.body().toValue().flow_id, ONBOARDING,
            );
        }
    });
}

Deno.test('a flow with no work orders answers 204', async () => {
    const db = await seededMockDb();
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: FLOWS + UNWORKED + '/work-orders/',
        token: await organizationToken(),
    }));
    assertStrictEquals(got.status, 204);
    assertStrictEquals(await got.text(), '');
    assertMatch(got.headers.get('date')!, /GMT$/);
});

const RECORD_TYPES = '/organizations/' + STARK + '/record-types/';
// Customer Profile carries seeded attributes.
const CUSTOMER_PROFILE = 'sJxkGGTrPegHqFbQAkXnjw';

async function putRecordType(
    db: MemoryDbAdapter,
    token: string,
    id: string,
    state: string,
    ifMatch?: string,
): Promise<Response> {
    const put = await handleRequest(db, apiRequest({
        method: 'PUT', path: RECORD_TYPES + id, token,
        ...(ifMatch !== undefined
            ? { headers: { 'if-match': ifMatch } } : {}),
        body: {
            name: 'Rental', description: 'Rental desc',
            position: 3, state,
        },
    }));
    await put.body?.cancel();
    return put;
}

Deno.test(RECORD_TYPES + ' serves its heads as parts, each its'
    + ' document GET', async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path: RECORD_TYPES, token,
    }));
    assertStrictEquals(got.status, 200);
    assertMatch(
        got.headers.get('content-type')!,
        /^multipart\/mixed; boundary=[0-9a-f-]{36}$/,
    );
    assertStrictEquals(got.headers.get('etag'), null);
    const parts = await partsOf<{ id: string }>(got);
    await assertPartsAreHeads(db, parts, { sees: 'whole' });
    for (const part of parts) {
        await assertPartIsDocumentGet(
            db, token, part,
            RECORD_TYPES + part.body().toValue().id,
        );
    }
});

Deno.test('a state-deleted record type is no part of its'
    + ' collection', async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const id = generateIdentifier();
    const partsNamed = async (): Promise<string[]> => {
        const parts = await partsOf<{ id: string }>(
            await handleRequest(db, apiRequest({
                method: 'GET', path: RECORD_TYPES, token,
            })),
        );
        await assertPartsAreHeads(db, parts, { sees: 'whole' });
        return parts
            .map((part) => part.body().toValue().id)
            .filter((named) => named === id);
    };
    const created = await putRecordType(db, token, id, 'active');
    assertStrictEquals(created.status, 201);
    assertEquals(await partsNamed(), [id]);
    const deleted = await putRecordType(
        db, token, id, 'deleted', created.headers.get('etag')!,
    );
    assertStrictEquals(deleted.status, 200);
    assertEquals(await partsNamed(), []);
});

Deno.test(RECORD_TYPES + CUSTOMER_PROFILE + '/attributes/'
    + ' serves its heads as parts, each its document GET',
async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const attributes = RECORD_TYPES + CUSTOMER_PROFILE
        + '/attributes/';
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path: attributes, token,
    }));
    assertStrictEquals(got.status, 200);
    assertMatch(
        got.headers.get('content-type')!,
        /^multipart\/mixed; boundary=[0-9a-f-]{36}$/,
    );
    assertStrictEquals(got.headers.get('etag'), null);
    const parts = await partsOf<{
        id: string; record_type_id: string;
    }>(got);
    await assertPartsAreHeads(db, parts, { sees: 'whole' });
    for (const part of parts) {
        const attribute = part.body().toValue();
        assertStrictEquals(
            attribute.record_type_id, CUSTOMER_PROFILE,
        );
        await assertPartIsDocumentGet(
            db, token, part, attributes + attribute.id,
        );
    }
});

Deno.test('a record type with no attributes answers 204',
async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const id = generateIdentifier();
    const created = await putRecordType(db, token, id, 'active');
    assertStrictEquals(created.status, 201);
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path: RECORD_TYPES + id + '/attributes/',
        token,
    }));
    assertStrictEquals(got.status, 204);
    assertStrictEquals(await got.text(), '');
    assertMatch(got.headers.get('date')!, /GMT$/);
});

Deno.test('attributes under a record type never written'
    + ' answer 404', async () => {
    const db = await seededMockDb();
    const id = generateIdentifier();
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path: RECORD_TYPES + id + '/attributes/',
        token: await organizationToken(),
    }));
    assertStrictEquals(got.status, 404);
    assertEquals(await got.json(), {
        error: 'Not found: record_types/' + id,
    });
});

// An instance list: each part is a live head, projected by
// its reader's attribute roles as the document GET projects
// it.
const ADMIN_ONLY = generateIdentifier();
const EVERYONE = generateIdentifier();

type InstanceWire = {
    id: string;
    values: { attribute_id: string; value: string }[];
};

async function instancesDb() {
    const db = await seededMockDb();
    const token = await organizationToken();
    const typeId = generateIdentifier();
    const created = await putRecordType(
        db, token, typeId, 'active',
    );
    assertStrictEquals(created.status, 201);
    const type = RECORD_TYPES + typeId;
    for (const [id, readRoles] of [
        [EVERYONE, ['member', 'admin']],
        [ADMIN_ONLY, ['admin']],
    ] as const) {
        const put = await handleRequest(db, apiRequest({
            method: 'PUT', path: type + '/attributes/' + id,
            token,
            body: {
                name: 'Field ' + id, attribute_type: 'text',
                sort_order: 0, options: [], constraints: [],
                read_roles: [...readRoles],
                write_roles: ['admin'],
            },
        }));
        assertStrictEquals(put.status, 201);
        await put.body?.cancel();
    }
    const instances = type + '/instances/';
    const ids = [generateIdentifier(), generateIdentifier()];
    for (const id of ids) {
        const put = await handleRequest(db, apiRequest({
            method: 'PATCH', path: instances + id, token,
            headers: { 'if-none-match': '*' },
            body: {
                set: [
                    { attribute_id: EVERYONE, value: 'open' },
                    { attribute_id: ADMIN_ONLY, value: 'held' },
                ],
            },
        }));
        assertStrictEquals(put.status, 201);
        await put.body?.cancel();
    }
    const member = generateIdentifier();
    await seedSeat(db, STARK, member, 'member');
    return {
        db, token, typeId, instances, ids,
        memberToken: await organizationToken(member),
    };
}

Deno.test('an instance list serves its heads as parts, each'
    + ' projected for its reader as its document GET',
async () => {
    const { db, token, typeId, instances, ids, memberToken } =
        await instancesDb();
    const schema = await loadAttributeSchemaById(
        db, STARK, typeId,
    );
    for (const [reader, roles, sees] of [
        [token, ['admin'], [EVERYONE, ADMIN_ONLY]],
        [memberToken, ['member'], [EVERYONE]],
    ] as const) {
        const got = await handleRequest(db, apiRequest({
            method: 'GET', path: instances, token: reader,
        }));
        assertStrictEquals(got.status, 200);
        assertMatch(
            got.headers.get('content-type')!,
            /^multipart\/mixed; boundary=[0-9a-f-]{36}$/,
        );
        assertStrictEquals(got.headers.get('etag'), null);
        const parts = await partsOf<InstanceWire>(got);
        await assertPartsAreHeads(
            db, parts, instanceReader(schema, roles),
        );
        assertEquals(
            parts.map((part) => part.body().toValue().id).sort(),
            [...ids].sort(),
        );
        for (const part of parts) {
            const instance = part.body().toValue();
            assertEquals(
                instance.values.map((v) => v.attribute_id).sort(),
                [...sees].sort(),
            );
            await assertPartIsDocumentGet(
                db, reader, part, instances + instance.id,
            );
        }
    }
});

Deno.test('a retired instance is no part of its list',
async () => {
    const { db, token, typeId, instances, ids } =
        await instancesDb();
    const retired = ids[0]!;
    const deleted = await handleRequest(db, apiRequest({
        method: 'DELETE', path: instances + retired, token,
    }));
    assertStrictEquals(deleted.status, 204);
    const parts = await partsOf<InstanceWire>(
        await handleRequest(db, apiRequest({
            method: 'GET', path: instances, token,
        })),
    );
    await assertPartsAreHeads(db, parts, instanceReader(
        await loadAttributeSchemaById(db, STARK, typeId),
        ['admin'],
    ));
    assertEquals(
        parts.map((part) => part.body().toValue().id),
        [ids[1]!],
    );
});

Deno.test('a record type with no instances answers 204',
async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const id = generateIdentifier();
    const created = await putRecordType(db, token, id, 'active');
    assertStrictEquals(created.status, 201);
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path: RECORD_TYPES + id + '/instances/',
        token,
    }));
    assertStrictEquals(got.status, 204);
    assertStrictEquals(await got.text(), '');
    assertMatch(got.headers.get('date')!, /GMT$/);
});

const ORGANIZATION = '/organizations/' + STARK;
// The first seeded idea carries a submission; the two-flows
// project carries two flow joins, four baselines, and five
// actuals; every seeded objective carries one revision.
const SUBMITTED_IDEA = 'YvOylAxOjQcgmNmsSoVBPQ';
const TWO_FLOWS_PROJECT = 'wqGTTFdYUGnmBxWCppmkOQ';
const REVISED_OBJECTIVE = 'JobGWBxUTEBusPcVhYEKtA';
// A submitted project is scored by no one yet.
const SUBMITTED_PROJECT = 'PIfhHMLQQxTxKFDdabXbOw';

const CHILDREN: readonly [string, string, string][] = [
    [
        ORGANIZATION + '/ideas/' + SUBMITTED_IDEA + '/submissions/',
        'idea_id', SUBMITTED_IDEA,
    ],
    [
        ORGANIZATION + '/projects/' + TWO_FLOWS_PROJECT + '/flows/',
        'project_id', TWO_FLOWS_PROJECT,
    ],
    [
        ORGANIZATION + '/objectives/' + REVISED_OBJECTIVE
            + '/revisions/',
        'objective_id', REVISED_OBJECTIVE,
    ],
    [
        ORGANIZATION + '/projects/' + TWO_FLOWS_PROJECT
            + '/objective-baseline-scores/',
        'project_id', TWO_FLOWS_PROJECT,
    ],
    [
        ORGANIZATION + '/projects/' + TWO_FLOWS_PROJECT
            + '/objective-actual-scores/',
        'project_id', TWO_FLOWS_PROJECT,
    ],
];

for (const [collection, parentField, parentId] of CHILDREN) {
    Deno.test(collection + ' serves its heads as parts',
    async () => {
        const db = await seededMockDb();
        const got = await handleRequest(db, apiRequest({
            method: 'GET', path: collection,
            token: await organizationToken(),
        }));
        assertStrictEquals(got.status, 200);
        assertMatch(
            got.headers.get('content-type')!,
            /^multipart\/mixed; boundary=[0-9a-f-]{36}$/,
        );
        assertStrictEquals(got.headers.get('etag'), null);
        const parts = await partsOf<Record<string, unknown>>(got);
        await assertPartsAreHeads(db, parts, { sees: 'whole' });
        for (const part of parts) {
            assertStrictEquals(
                part.body().toValue()[parentField], parentId,
            );
        }
    });
}

Deno.test('a submitted project\'s baseline scores answer 204',
async () => {
    const db = await seededMockDb();
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: ORGANIZATION + '/projects/' + SUBMITTED_PROJECT
            + '/objective-baseline-scores/',
        token: await organizationToken(),
    }));
    assertStrictEquals(got.status, 204);
    assertStrictEquals(await got.text(), '');
    assertMatch(got.headers.get('date')!, /GMT$/);
});

// The path fence admits the caller's own organization; the
// foreign objective's revisions live under another prefix.
Deno.test('a foreign objective\'s revisions answer 204',
async () => {
    const db = await seededMockDb();
    const got = await handleRequest(db, apiRequest({
        method: 'GET',
        path: '/organizations/' + ORGANIZATION_TWO
            + '/objectives/' + REVISED_OBJECTIVE + '/revisions/',
        token: await organizationToken(ME, ORGANIZATION_TWO),
    }));
    assertStrictEquals(got.status, 204);
    assertStrictEquals(await got.text(), '');
    assertMatch(got.headers.get('date')!, /GMT$/);
});

const ACCEPTED = ORGANIZATION
    + '/memberships/?state=accepted';

Deno.test(ACCEPTED + ' serves its accepted heads as parts,'
    + ' each its document GET', async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const got = await handleRequest(db, apiRequest({
        method: 'GET', path: ACCEPTED, token,
    }));
    assertStrictEquals(got.status, 200);
    assertMatch(
        got.headers.get('content-type')!,
        /^multipart\/mixed; boundary=[0-9a-f-]{36}$/,
    );
    assertStrictEquals(got.headers.get('etag'), null);
    const parts = await partsOf<{
        id: string;
        identity_id: string;
    }>(got);
    await assertPartsAreHeads(
        db, parts, await membershipJoinReader(db, parts, 'joined'),
    );
    for (const part of parts) {
        await assertPartIsDocumentGet(
            db, token, part,
            ORGANIZATION + '/invitations/'
                + part.body().toValue().id,
        );
    }
});

Deno.test('a removed membership is no part of the'
    + ' accepted view', async () => {
    const db = await seededMockDb();
    const id = generateIdentifier();
    await seedSeat(db, STARK, id, 'member');
    const token = await organizationToken();
    const acceptedOf = async (): Promise<string[]> => {
        const parts = await partsOf<{
            id: string;
            identity_id: string;
        }>(
            await handleRequest(db, apiRequest({
                method: 'GET', path: ACCEPTED, token,
            })),
        );
        await assertPartsAreHeads(
            db, parts, await membershipJoinReader(db, parts, 'joined'),
        );
        return parts
            .map((part) => part.body().toValue().identity_id)
            .filter((seated) => seated === id);
    };
    assertEquals(await acceptedOf(), [id]);
    await landMembership(
        db, STARK, id, 'removed', 'member',
        '2026-07-01T00:00:00.000000Z',
    );
    assertEquals(await acceptedOf(), []);
});

// A 'state' family's PUT validator makes a stored head with
// no `state` impossible, and the credential PUT's one with no
// `identity_id`; a head formed below the facade is a bug the
// collection's request crashes on, never the reader's fault.
Deno.test('a collection holding a corrupt head answers 500',
async () => {
    const db = await seededMockDb();
    const token = await organizationToken();
    const ideas = '/organizations/' + STARK + '/ideas/';
    const ideaId = generateIdentifier();
    const stateless = {
        title: 'Served', position: 1,
        problem_statement: 'p', target_users: 't',
        proposed_solution: 's', expected_outcome: 'o',
        success_metrics: 'm',
    };
    const messagePair = await formWriteMessagePair({
        method: 'PUT',
        pathname: ideas + ideaId,
        routePattern: 'organizations/:id/ideas/:id',
        routeSegments: ['organizations', ':id', 'ideas', ':id'],
        pathSegments: ['organizations', STARK, 'ideas', ideaId],
        headerFields: [],
        body: stateless,
        requesterIdentityId: ME,
        requestAt: nowUtc(),
        organization: STARK,
        event: EVENT_FOR_NOBODY,
        responseBody: { id: ideaId, ...stateless },
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(db, attemptFor([messagePair]), [messagePair]);
    const cid = generateIdentifier();
    const orphan = {
        kind: 'password', status: 'set', at: nowUtc(),
    };
    const credentialPair = await formWriteMessagePair({
        method: 'PUT',
        pathname: '/identities/' + ME + '/credentials/' + cid,
        routePattern: 'identities/:id/credentials/:cid',
        routeSegments: ['identities', ':id', 'credentials', ':cid'],
        pathSegments: ['identities', ME, 'credentials', cid],
        headerFields: [],
        body: orphan,
        requesterIdentityId: ME,
        requestAt: nowUtc(),
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: { id: cid, ...orphan },
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(
        db, attemptFor([credentialPair]), [credentialPair],
    );
    const legs: readonly [string, string][] = [
        [ideas, 'stored head has no state: '],
        [
            '/identities/' + ME + '/credentials/',
            'stored credential has no identity_id: ',
        ],
    ];
    for (const [path, offence] of legs) {
        const { result: got, calls } = await captureConsole(
            'error',
            () => handleRequest(db, apiRequest({
                method: 'GET', path, token,
            })),
        );
        assertStrictEquals(got.status, 500, path);
        assertEquals(await got.json(), { error: 'internal error' });
        assertStrictEquals(calls.length, 1, path);
        const [event, , error] = calls[0]!;
        assertStrictEquals(event, 'request failed');
        assertMatch(
            (error as Error).message, new RegExp('^' + offence),
        );
    }
});

const SEARCH_PREFIX = '/search-pin/';

async function searchRow(
    id: string,
    method: string,
    response: string,
    at: number,
): Promise<MessagePairEntity> {
    return {
        id,
        ...await ledgerFields({
            id,
            path: SEARCH_PREFIX,
            name: id,
            requester_identity_id: ME,
            method,
            response_at: '2026-01-01T00:00:00.00000'
                + String(at) + 'Z',
            request: method + ' ' + SEARCH_PREFIX + id
                + ' HTTP/1.1\r\n\r\n',
            response,
            operation_id: generateIdentifier(),
            supersedes: id,
        }),
    };
}

function searchHead(
    title: string,
    state: string,
    at: number,
): Promise<MessagePairEntity> {
    const id = generateIdentifier();
    const text = JSON.stringify({ id, title, state });
    return searchRow(
        id,
        'PUT',
        'HTTP/1.1 200 OK\r\n'
            + 'content-length: ' + String(text.length) + '\r\n'
            + 'content-type: application/json\r\n\r\n' + text,
        at,
    );
}

// A DELETE head is a tombstone: no body to match on.
function tombstoneHead(at: number): Promise<MessagePairEntity> {
    return searchRow(
        generateIdentifier(),
        'DELETE',
        'HTTP/1.1 204 No Content\r\n\r\n',
        at,
    );
}

const SEARCH_TX = {
    date: 'Wed, 30 Sep 2026 12:00:00 GMT',
    requestId: generateIdentifier(),
};

function titleOf(body: Record<string, unknown>): string[] {
    return [body['title'] as string];
}

async function searchHeads(): Promise<MessagePairEntity[]> {
    return [
        await searchHead('Approvel queue', 'active', 1),
        await searchHead('Approval gone', 'deleted', 2),
        await searchHead('Approval desk', 'active', 3),
    ];
}

Deno.test('a matching collection drops the deleted, best first',
async () => {
    const [near, deleted, exact] = await searchHeads();
    const tombstone = await tombstoneHead(4);
    const matched = matchingCollection(
        wholeCollectionSelection(
            [near!, deleted!, exact!, tombstone], 'state',
        ),
        'approval',
        titleOf,
    );
    assert(matched.kind === 'collection');
    assertEquals(
        matched.heads.map((head) => head.id),
        [exact!.id, near!.id],
    );
    const parts = await partsOf<{ id: string }>(
        servedSelection(matched, SEARCH_TX),
    );
    assertEquals(
        parts.map((part) => part.body().toValue().id),
        [exact!.id, near!.id],
    );
});

Deno.test('a matching collection that matches none is 204',
async () => {
    const heads = await searchHeads();
    const response = servedSelection(
        matchingCollection(
            wholeCollectionSelection(heads, 'state'),
            'zebra',
            titleOf,
        ),
        SEARCH_TX,
    );
    assertStrictEquals(response.status, 204);
    assertStrictEquals(await response.text(), '');
});

Deno.test('a matching collection matches what its reader serves',
async () => {
    const heads = await searchHeads();
    const [near, , exact] = heads;
    // The reader serves each title as 'zebra', which no stored
    // title holds.
    const reader: Reader = {
        sees: 'joined',
        joined: new Map(heads.map((head) =>
            [head.id, { title: 'zebra' }])),
    };
    const matched = matchingCollection(
        { kind: 'collection', heads, lifecycle: 'state', reader },
        'zebra',
        titleOf,
    );
    assert(matched.kind === 'collection');
    assertStrictEquals(matched.reader, reader);
    assertEquals(
        matched.heads.map((head) => head.id).sort(),
        [exact!.id, near!.id].sort(),
    );
});

Deno.test('a matching collection refuses a document', async () => {
    const [head] = await searchHeads();
    assertThrows(
        () => matchingCollection(
            wholeHeadSelection(head!, 'state', 'ideas', head!.id),
            'approval',
            titleOf,
        ),
        Error,
        'matchingCollection needs a collection',
    );
});

Deno.test('servedBodyOf serves the body its reader serves',
async () => {
    const [head] = await searchHeads();
    const body = servedBodyOf(head!, {
        sees: 'joined',
        joined: new Map([[head!.id, { joined_key: 'joined' }]]),
    });
    assertEquals(body, {
        id: head!.id, title: 'Approvel queue', state: 'active',
        joined_key: 'joined',
    });
});

// Each part of a mixed selection carries its own reader
// and names its document; a deleted part is dropped.
Deno.test('a mixed selection serves each part through its own'
+ ' reader', async () => {
    const [near, deleted, exact] = await searchHeads();
    const joined: Reader = {
        sees: 'joined',
        joined: new Map([[near!.id, { joined_key: 'joined' }]]),
    };
    const parts = await partsOf<Record<string, unknown>>(
        servedSelection({
            kind: 'mixed',
            parts: [
                {
                    head: exact!, lifecycle: 'state',
                    reader: { sees: 'whole' },
                    location: SEARCH_PREFIX + exact!.id,
                },
                {
                    head: deleted!, lifecycle: 'state',
                    reader: { sees: 'whole' },
                    location: SEARCH_PREFIX + deleted!.id,
                },
                {
                    head: near!, lifecycle: 'state',
                    reader: joined,
                    location: SEARCH_PREFIX + near!.id,
                },
            ],
        }, SEARCH_TX),
    );
    assertEquals(
        parts.map((part) => part.body().toValue()),
        [
            { id: exact!.id, title: 'Approval desk', state: 'active' },
            {
                id: near!.id,
                title: 'Approvel queue',
                state: 'active',
                joined_key: 'joined',
            },
        ],
    );
    assertEquals(
        parts.map((part) =>
            part.query('header.content-location').toText()),
        [SEARCH_PREFIX + exact!.id, SEARCH_PREFIX + near!.id],
    );
});

Deno.test('a mixed selection of deleted parts is 204',
async () => {
    const [, deleted] = await searchHeads();
    const response = servedSelection({
        kind: 'mixed',
        parts: [{
            head: deleted!, lifecycle: 'state',
            reader: { sees: 'whole' },
            location: SEARCH_PREFIX + deleted!.id,
        }],
    }, SEARCH_TX);
    assertStrictEquals(response.status, 204);
    assertStrictEquals(await response.text(), '');
});
