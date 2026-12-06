import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import {
    organizationToken,
} from './token-fixtures.ts';
import {
    seedAdminSchema,
    seedOrganizationDocument,
} from './test-fixtures.ts';
import {
    runWrite,
    attemptFor,
    formWriteMessagePair,
    strongEtagOf,
    IF_NONE_MATCH_HEADER,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import {
    INSTANCE_DETAIL_PATTERN,
} from '../api/family-registry.ts';
import {
    deriveInstanceHead,
} from '../api/derive-record-instances.ts';
import {
    SYSTEM_MEMBER_ID,
    DEFAULT_ATTRIBUTE_ACL_ROLES,
} from '../shared/types.ts';
import {
    apiRequest,
    assertPartsAreHeads,
    partsOf,
} from './http-fixtures.ts';
import {
    instanceReader,
    loadAttributeSchemaById,
} from '../api/routes.ts';
import { seedSeat } from './root-admin-fixture.ts';
import {
    compareIdentifiers,
    generateIdentifier,
    isIdentifier,
} from '../shared/identifier.ts';

// Instance GET detail + list: read projection by attribute
// ACL; advertised ETag is the head pair id, shared by every
// caller. Each list part carries its head's ETag line.
// Full-state head only (R5 — no fold).

const AT = '2026-01-01T00:00:00.000000Z';
const AT2 = '2026-01-02T00:00:00.000000Z';
const ORGANIZATION = 'AjdvjuECVZEgZoFajaIEkg';
const TYPE_ID = 'sleWPUnGznNnXLzcfFswjg';
const ATTR_PUBLIC = generateIdentifier();
const ATTR_SECRET = generateIdentifier();
const INSTANCE_A = generateIdentifier();
const INSTANCE_B = generateIdentifier();
const INSTANCE_C = generateIdentifier();
const ORGANIZATION_B = generateIdentifier();
const FOREIGN_TYPE_ID = generateIdentifier();

const TYPE_DETAIL =
    '/organizations/' + ORGANIZATION
    + '/record-types/' + TYPE_ID;
const ATTRS = TYPE_DETAIL + '/attributes/';
const INSTANCES = TYPE_DETAIL + '/instances/';

function detailPath(instanceId: string): string {
    return INSTANCES + instanceId;
}

function req(
    method: string,
    path: string,
    token: string,
    body?: unknown,
): Request {
    return apiRequest({
        method,
        path,
        token,
        body,
    });
}

async function seedMembershipMessagePair(
    db: MemoryDbAdapter,
    _id: string,
    body: Record<string, unknown>,
): Promise<void> {
    await seedSeat(
        db,
        String(body['organization_id'] ?? body.organization_id),
        String(body['identity_id'] ?? body.identity_id),
        (body['type'] ?? body.type) as 'admin' | 'member',
        String(body['at'] ?? body.at),
    );
}

async function adminDb(): Promise<{
    db: MemoryDbAdapter;
    adminToken: string;
    memberToken: string;
}> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    await seedMembershipMessagePair(db, generateIdentifier(), {
        organization_id: ORGANIZATION,
        identity_id: 'nkgaOHZISTQrILTfPThWCA',
        type: 'member',
        at: AT,
    });
    return {
        db,
        adminToken: await organizationToken(
            'XXZruirZyAOoRpNxaDnpSA', ORGANIZATION,
        ),
        memberToken: await organizationToken(
            'nkgaOHZISTQrILTfPThWCA', ORGANIZATION,
        ),
    };
}

function typeBody(): Record<string, unknown> {
    return {
        name: 'Rental',
        description: 'Rental desc',
        position: 1,
        state: 'active',
    };
}

async function putLiveType(
    db: MemoryDbAdapter,
    adminToken: string,
): Promise<void> {
    const put = await handleRequest(db, req(
        'PUT', TYPE_DETAIL, adminToken, typeBody(),
    ));
    assertStrictEquals(put.status, 201);
}

async function putAttribute(
    db: MemoryDbAdapter,
    adminToken: string,
    attrId: string,
    body: Record<string, unknown>,
): Promise<void> {
    const put = await handleRequest(db, req(
        'PUT', ATTRS + attrId, adminToken, body,
    ));
    assertStrictEquals(put.status, 201);
}

async function seedPublicAndSecretAttrs(
    db: MemoryDbAdapter,
    adminToken: string,
): Promise<void> {
    await putAttribute(db, adminToken, ATTR_PUBLIC, {
        name: 'Title',
        attribute_type: 'text',
        sort_order: 0,
        options: [],
        constraints: [],
        read_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
        write_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
    });
    await putAttribute(db, adminToken, ATTR_SECRET, {
        name: 'Secret',
        attribute_type: 'text',
        sort_order: 1,
        options: [],
        constraints: [],
        read_roles: ['admin'],
        write_roles: ['admin'],
    });
}

async function putInstance(
    db: MemoryDbAdapter,
    token: string,
    instanceId: string,
    set: readonly {
        attribute_id: string;
        value: string;
    }[],
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'PATCH',
        path: detailPath(instanceId),
        token,
        body: { set: [...set] },
        headers: { [IF_NONE_MATCH_HEADER]: '*' },
    }));
}

// Below-gate revision / tombstone seeds — PATCH and DELETE
// handlers land later; GET must still prove one-head-read
// and tombstone-as-absent via synthetic PUT|DELETE pairs.
async function appendInstanceMessagePair(
    db: MemoryDbAdapter,
    organization: string,
    typeId: string,
    instanceId: string,
    method: 'PUT' | 'DELETE',
    body: Record<string, unknown> | undefined,
    requestAt: string,
): Promise<string> {
    const pathname = '/organizations/' + organization
        + '/record-types/' + typeId
        + '/instances/' + instanceId;
    const messagePair = await formWriteMessagePair({
        method,
        pathname,
        routePattern: INSTANCE_DETAIL_PATTERN,
        routeSegments: INSTANCE_DETAIL_PATTERN.split('/'),
        pathSegments: pathname.slice(1).split('/'),
        headerFields: [],
        body: body ?? {},
        requesterIdentityId: SYSTEM_MEMBER_ID,
        requestAt,
        organization,
        event: EVENT_FOR_NOBODY,
        responseBody: method === 'DELETE'
            ? undefined
            : body,
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    await runWrite(
        db,
        attemptFor([messagePair]),
        [messagePair],
    )
    return messagePair.id;
}

interface InstanceDetailWire {
    id: string;
    organization_id: string;
    record_type_id: string;
    values: { attribute_id: string; value: string }[];
}

Deno.test('GET detail member → 200; only read-permitted '
+ 'values; ETag is the quoted head pair id',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    await seedPublicAndSecretAttrs(db, adminToken);
    const put = await putInstance(
        db, adminToken, INSTANCE_A, [
            {
                attribute_id: ATTR_PUBLIC,
                value: 'Hello',
            },
            {
                attribute_id: ATTR_SECRET,
                value: 'hidden',
            },
        ],
    );
    assertStrictEquals(put.status, 201);
    const res = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), memberToken,
    ));
    assertStrictEquals(res.status, 200);
    const etag = res.headers.get('ETag');
    const head = await deriveInstanceHead(
        db, ORGANIZATION, TYPE_ID, INSTANCE_A,
    );
    assert(head !== undefined);
    assert(
        etag !== null && isIdentifier(etag.slice(1, -1)),
    );
    assertStrictEquals(etag, strongEtagOf(head.messagePairId));
    const body = await res.json() as InstanceDetailWire;
    assertEquals(body, {
        id: INSTANCE_A,
        organization_id: ORGANIZATION,
        record_type_id: TYPE_ID,
        values: [
            {
                attribute_id: ATTR_PUBLIC,
                value: 'Hello',
            },
        ],
    });
    assertStrictEquals(
        'etag' in body,
        false,
        'detail embeds no etag field (header only)',
    );
});

Deno.test('GET detail, caller reads ZERO → 200 values: []',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    await putAttribute(db, adminToken, ATTR_SECRET, {
        name: 'Secret',
        attribute_type: 'text',
        sort_order: 0,
        options: [],
        constraints: [],
        read_roles: ['admin'],
        write_roles: ['admin'],
    });
    const put = await putInstance(
        db, adminToken, INSTANCE_A, [
            {
                attribute_id: ATTR_SECRET,
                value: 'hidden',
            },
        ],
    );
    assertStrictEquals(put.status, 201);
    const res = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), memberToken,
    ));
    assertStrictEquals(res.status, 200);
    const body = await res.json() as InstanceDetailWire;
    assertEquals(body, {
        id: INSTANCE_A,
        organization_id: ORGANIZATION,
        record_type_id: TYPE_ID,
        values: [],
    });
});

Deno.test('GET detail admin → 200 all values (bypass)',
async () => {
    const { db, adminToken } = await adminDb();
    await putLiveType(db, adminToken);
    await seedPublicAndSecretAttrs(db, adminToken);
    const put = await putInstance(
        db, adminToken, INSTANCE_A, [
            {
                attribute_id: ATTR_PUBLIC,
                value: 'Hello',
            },
            {
                attribute_id: ATTR_SECRET,
                value: 'hidden',
            },
        ],
    );
    assertStrictEquals(put.status, 201);
    const res = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), adminToken,
    ));
    assertStrictEquals(res.status, 200);
    const body = await res.json() as InstanceDetailWire;
    assertStrictEquals(body.values.length, 2);
    const byId = new Map(
        body.values.map((v) => [v.attribute_id, v.value]),
    );
    assertStrictEquals(byId.get(ATTR_PUBLIC), 'Hello');
    assertStrictEquals(byId.get(ATTR_SECRET), 'hidden');
});

Deno.test('member and admin share the head pair id as ETag',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    await seedPublicAndSecretAttrs(db, adminToken);
    const put = await putInstance(
        db, adminToken, INSTANCE_A, [
            {
                attribute_id: ATTR_PUBLIC,
                value: 'Hello',
            },
            {
                attribute_id: ATTR_SECRET,
                value: 'hidden',
            },
        ],
    );
    assertStrictEquals(put.status, 201);
    const head = await deriveInstanceHead(
        db, ORGANIZATION, TYPE_ID, INSTANCE_A,
    );
    assert(head !== undefined);
    const expected = strongEtagOf(head.messagePairId);
    const memberGet = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), memberToken,
    ));
    const adminGet = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), adminToken,
    ));
    assertStrictEquals(memberGet.status, 200);
    assertStrictEquals(adminGet.status, 200);
    assertStrictEquals(memberGet.headers.get('ETag'), expected);
    assertStrictEquals(adminGet.headers.get('ETag'), expected);
    assertStrictEquals(memberGet.headers.get('Response-ID'), null);
    assertStrictEquals(adminGet.headers.get('Response-ID'), null);
    assertStrictEquals(
        memberGet.headers.get(
            'Authorization-Limited-Attributes',
        ),
        null,
    );
    const text = await memberGet.text();
    assertStrictEquals(text.includes('hidden'), false);
    assertStrictEquals(text.includes('Hello'), true);
    assertStrictEquals(
        memberGet.headers.get('content-length'),
        String(new TextEncoder().encode(text).byteLength),
    );
    await adminGet.body?.cancel();
    const listMember = await handleRequest(db, req(
        'GET', INSTANCES, memberToken,
    ));
    const listAdmin = await handleRequest(db, req(
        'GET', INSTANCES, adminToken,
    ));
    assertStrictEquals(listMember.status, 200);
    assertStrictEquals(listAdmin.status, 200);
    const memberRow = (await partsOf<InstanceDetailWire>(
        listMember,
    )).find((part) => part.body().toValue().id === INSTANCE_A);
    const adminRow = (await partsOf<InstanceDetailWire>(
        listAdmin,
    )).find((part) => part.body().toValue().id === INSTANCE_A);
    assert(memberRow !== undefined);
    assert(adminRow !== undefined);
    assertStrictEquals(
        memberRow.query('header.etag').toText(), expected,
    );
    assertStrictEquals(
        adminRow.query('header.etag').toText(), expected,
    );
});

Deno.test('GET detail absent → 404 record_instances '
+ '(missedReadError)',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    const missing = generateIdentifier();
    const res = await handleRequest(db, req(
        'GET', detailPath(missing), memberToken,
    ));
    assertStrictEquals(res.status, 404);
    assertEquals(await res.json(), {
        error: 'Not found: record_instances/' + missing,
    });
});

Deno.test('a retired instance GET is 410',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    await appendInstanceMessagePair(
        db, ORGANIZATION, TYPE_ID, INSTANCE_A,
        'PUT', {
            set: [
                {
                    attribute_id: ATTR_PUBLIC,
                    value: 'gone',
                },
            ],
        },
        AT,
    );
    await appendInstanceMessagePair(
        db, ORGANIZATION, TYPE_ID, INSTANCE_A,
        'DELETE', undefined, AT2,
    );
    const res = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), memberToken,
    ));
    assertStrictEquals(res.status, 410);
    assertEquals(await res.json(), {
        error: 'Gone: record_instances/' + INSTANCE_A,
    });
});

Deno.test('GET detail foreign instance id under own org path '
+ '→ 404 (missedReadError R2)',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    // Below-gate pair under org B: resolveGlobalOwner reads
    // path org segment. Same instance id must not be
    // live under org 1 (head miss → missedReadError probe).
    await seedOrganizationDocument(db, ORGANIZATION_B, 'Beta');
    await appendInstanceMessagePair(
        db, ORGANIZATION_B, FOREIGN_TYPE_ID, INSTANCE_A,
        'PUT', {
            set: [
                {
                    attribute_id: ATTR_PUBLIC,
                    value: 'foreign',
                },
            ],
        },
        AT,
    );
    const res = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), memberToken,
    ));
    assertStrictEquals(res.status, 404);
    assertEquals(await res.json(), {
        error:
            'Not found: record_instances/' + INSTANCE_A,
    });
});

Deno.test('a retired foreign instance GET answers as a live'
+ ' one does, never 410',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    await seedOrganizationDocument(db, ORGANIZATION_B, 'Beta');
    await appendInstanceMessagePair(
        db, ORGANIZATION_B, FOREIGN_TYPE_ID, INSTANCE_A,
        'PUT', {
            set: [
                {
                    attribute_id: ATTR_PUBLIC,
                    value: 'foreign',
                },
            ],
        },
        AT,
    );
    const live = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), memberToken,
    ));
    const liveBody = await live.json();
    await appendInstanceMessagePair(
        db, ORGANIZATION_B, FOREIGN_TYPE_ID, INSTANCE_A,
        'DELETE', undefined, AT2,
    );
    const retired = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), memberToken,
    ));
    assertStrictEquals(retired.status, live.status);
    assertEquals(await retired.json(), liveBody);
    assertStrictEquals(retired.status, 404);
});

Deno.test('GET list → 200 in (response_at, id) order;'
+ ' tombstones omitted; part etag == detail ETag',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    await putAttribute(db, adminToken, ATTR_PUBLIC, {
        name: 'Title',
        attribute_type: 'text',
        sort_order: 0,
        options: [],
        constraints: [],
        read_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
        write_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
    });
    // Seed out of identifier order; include a tombstone.
    const putB = await putInstance(
        db, memberToken, INSTANCE_B, [
            {
                attribute_id: ATTR_PUBLIC,
                value: 'B',
            },
        ],
    );
    assertStrictEquals(putB.status, 201);
    const putA = await putInstance(
        db, memberToken, INSTANCE_A, [
            {
                attribute_id: ATTR_PUBLIC,
                value: 'A',
            },
        ],
    );
    assertStrictEquals(putA.status, 201);
    await appendInstanceMessagePair(
        db, ORGANIZATION, TYPE_ID, INSTANCE_C,
        'PUT', {
            set: [
                {
                    attribute_id: ATTR_PUBLIC,
                    value: 'C',
                },
            ],
        },
        AT,
    );
    await appendInstanceMessagePair(
        db, ORGANIZATION, TYPE_ID, INSTANCE_C,
        'DELETE', undefined, AT2,
    );
    const list = await handleRequest(db, req(
        'GET', INSTANCES, memberToken,
    ));
    assertStrictEquals(list.status, 200);
    const parts = await partsOf<InstanceDetailWire>(list);
    await assertPartsAreHeads(db, parts, instanceReader(
        await loadAttributeSchemaById(db, ORGANIZATION, TYPE_ID),
        ['member'],
    ));
    const rows = parts.map((part) => part.body().toValue());
    assertEquals(
        rows.map((row) => row.id).sort(compareIdentifiers),
        [INSTANCE_A, INSTANCE_B].sort(compareIdentifiers),
    );
    for (const part of parts) {
        assert(isIdentifier(
            part.query('header.etag').toText().slice(1, -1),
        ));
    }
    const firstId = rows[0]!.id;
    const detailFirst = await handleRequest(db, req(
        'GET', detailPath(firstId), memberToken,
    ));
    assertStrictEquals(detailFirst.status, 200);
    const detailEtag = detailFirst.headers.get('ETag');
    assert(detailEtag !== null);
    assertStrictEquals(
        parts[0]!.query('header.etag').toText(),
        detailEtag,
    );
    assertEquals(rows[0]!.values, [
        {
            attribute_id: ATTR_PUBLIC,
            value: firstId === INSTANCE_A ? 'A' : 'B',
        },
    ]);
});

Deno.test('GET list under absent type → 404 record_types',
async () => {
    const { db, memberToken } = await adminDb();
    const res = await handleRequest(db, req(
        'GET', INSTANCES, memberToken,
    ));
    assertStrictEquals(res.status, 404);
    assertEquals(await res.json(), {
        error: 'Not found: record_types/' + TYPE_ID,
    });
});

Deno.test('instance ETag is the head pair id',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    await putAttribute(db, adminToken, ATTR_PUBLIC, {
        name: 'Title',
        attribute_type: 'text',
        sort_order: 0,
        options: [],
        constraints: [],
        read_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
        write_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
    });
    const put = await putInstance(
        db, memberToken, INSTANCE_A, [
            {
                attribute_id: ATTR_PUBLIC,
                value: 'Hello',
            },
        ],
    );
    assertStrictEquals(put.status, 201);
    const res = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), memberToken,
    ));
    assertStrictEquals(res.status, 200);
    const header = res.headers.get('ETag');
    const head = await deriveInstanceHead(
        db, ORGANIZATION, TYPE_ID, INSTANCE_A,
    );
    assert(head !== undefined);
    assert(header !== null);
    assert(isIdentifier(header.slice(1, -1)));
    assertStrictEquals(header, strongEtagOf(head.messagePairId));
});

Deno.test('GET after full-state revision pair → values from '
+ 'ONE head (no fold across genesis)',
async () => {
    const { db, adminToken, memberToken } =
        await adminDb();
    await putLiveType(db, adminToken);
    await seedPublicAndSecretAttrs(db, adminToken);
    // Genesis delta (set only) — incomplete vs later head.
    await appendInstanceMessagePair(
        db, ORGANIZATION, TYPE_ID, INSTANCE_A,
        'PUT', {
            set: [
                {
                    attribute_id: ATTR_PUBLIC,
                    value: 'old',
                },
            ],
        },
        AT,
    );
    // Synthetic full-state revision (Task 17 will write
    // this shape from PATCH). GET must return THIS head
    // only — not merge with genesis.
    const revisionId = await appendInstanceMessagePair(
        db, ORGANIZATION, TYPE_ID, INSTANCE_A,
        'PUT', {
            values: [
                {
                    attribute_id: ATTR_PUBLIC,
                    value: 'new',
                },
                {
                    attribute_id: ATTR_SECRET,
                    value: 'sec',
                },
            ],
        },
        AT2,
    );
    const res = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), adminToken,
    ));
    assertStrictEquals(res.status, 200);
    const revEtag = res.headers.get('ETag');
    assert(
        revEtag !== null
        && isIdentifier(revEtag.slice(1, -1)),
    );
    assertStrictEquals(revEtag, strongEtagOf(revisionId));
    const body = await res.json() as InstanceDetailWire;
    const byId = new Map(
        body.values.map((v) => [v.attribute_id, v.value]),
    );
    assertStrictEquals(byId.get(ATTR_PUBLIC), 'new');
    assertStrictEquals(byId.get(ATTR_SECRET), 'sec');
    assertStrictEquals(byId.has('missing'), false);
    // Member projection still applies on the revision head.
    const memberRes = await handleRequest(db, req(
        'GET', detailPath(INSTANCE_A), memberToken,
    ));
    assertStrictEquals(memberRes.status, 200);
    const memberBody =
        await memberRes.json() as InstanceDetailWire;
    assertEquals(memberBody.values, [
        {
            attribute_id: ATTR_PUBLIC,
            value: 'new',
        },
    ]);
});
