import {
    assert,
    assertEquals,
    assertMatch,
    assertNotStrictEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    generateIdentifier,
    isIdentifier,
} from '../shared/identifier.ts';
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SqliteBackend } from
    '../api/backend-sqlite.ts';
import type { BackedDbAdapter } from '../api/db-backed.ts';
import { handleRequest } from '../api/api.ts';
import {
    organizationToken,
} from './token-fixtures.ts';
import {
    seedAdminSchema,
    seedOrganizationDocument,
} from './test-fixtures.ts';
import { seedCurrentMember } from './member-fixtures.ts';
import {
    IF_MATCH_HEADER,
    strongEtagOf,
    IF_NONE_MATCH_HEADER,
} from '../api/message-pair.ts';
import {
    DEFAULT_ATTRIBUTE_ACL_ROLES,
    DEFAULT_LOCK_TIMEOUT,
    nowUtc,
} from '../shared/types.ts';
import {
    instancesUriPrefix,
    deriveInstanceHead,
} from '../api/derive-record-instances.ts';
import {
    apiRequest,
} from './http-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { seedCreatedWorkOrder } from
    './work-order-fixtures.ts';
import { createArchiveDelta } from
    './fixtures/create-archive-graph.ts';

const opened = new AsyncLocalStorage<SqliteBackend[]>();

function track(backend: SqliteBackend): void {
    const list = opened.getStore();
    if (list === undefined) {
        throw new Error(
            'sqlite backend opened outside its test',
        );
    }
    list.push(backend);
}

function test(
    name: string,
    fn: () => void | Promise<void>,
): void {
    Deno.test(name, async () => {
        const backends: SqliteBackend[] = [];
        try {
            await opened.run(backends, fn);
        } finally {
            for (const backend of backends) {
                await backend.close();
            }
        }
    });
}


// POST organizations/:id/work-orders/:id/transition — instance-head shape
// (Task 4 dual-accept; Task 8 gate cut). Value-bearing
// set/clear dialect + If-Match ladder against the bound
// instance head; pure moves remain one-pair; legacy
// fieldValues is rejected at the gate.

const AT = '2026-01-01T00:00:00.000000Z';
const ORGANIZATION = 'AjdvjuECVZEgZoFajaIEkg';
const ORGANIZATION_B = generateIdentifier();
const FLOW_ID = generateIdentifier();
const WO_ID = generateIdentifier();
const WO_UNBOUND = generateIdentifier();
const TYPE_ID = generateIdentifier();
const ATTR_ID = generateIdentifier();
const ATTR_LOCKED = generateIdentifier();
const ATTR_NUM = generateIdentifier();
const INSTANCE_ID = generateIdentifier();
const FR_ID = generateIdentifier();
const NODE_CREATE = generateIdentifier();
const NODE_NEXT = generateIdentifier();
const INSTANCE_OTHER = generateIdentifier();

const TYPE_DETAIL =
    '/organizations/' + ORGANIZATION
    + '/record-types/' + TYPE_ID;
const ATTRS = TYPE_DETAIL + '/attributes/';
const INSTANCES = TYPE_DETAIL + '/instances/';
const INSTANCE_DETAIL = INSTANCES + INSTANCE_ID;
const TRANSITION =
    '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/' + WO_ID
        + '/transition';

function req(
    method: string,
    path: string,
    token: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
    operationId?: string,
): Request {
    return apiRequest({
        method,
        path,
        token,
        body,
        ...(extraHeaders !== undefined
            ? { headers: extraHeaders } : {}),
        ...(operationId !== undefined ? { operationId } : {}),
    });
}

// A client reads the work order's tag before an operation
// on it.
async function workOrderTag(
    db: BackedDbAdapter,
    token: string,
    woId: string = WO_ID,
): Promise<string> {
    const res = await handleRequest(db, req(
        'GET', '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
            + woId,
        token,
    ));
    assertStrictEquals(res.status, 200);
    await res.body?.cancel();
    return res.headers.get('ETag')!;
}

// The If-Match a transition sends: the work order's tag,
// then the instance's when it bears values.
async function latched(
    db: BackedDbAdapter,
    token: string,
    instanceEtag?: string,
): Promise<Record<string, string>> {
    const tag = await workOrderTag(db, token);
    return {
        [IF_MATCH_HEADER]: instanceEtag === undefined
            ? tag
            : tag + ', ' + instanceEtag,
    };
}

async function requestCount(
    db: BackedDbAdapter,
): Promise<number> {
    return (await db.messagePairs.getAll()).length;
}

async function instancePairCount(
    db: BackedDbAdapter,
): Promise<number> {
    const prefix = instancesUriPrefix(
        ORGANIZATION, TYPE_ID,
    );
    const responses = await db.messagePairs.getCollectionPairs(prefix,
    );
    return responses.filter(
        (r) => r.name === INSTANCE_ID,
    ).length;
}

function graphJson(): Record<string, unknown> {
    return {
        name: 'Tx Inst Flow',
        lockTimeout: DEFAULT_LOCK_TIMEOUT,
        nodes: [],
        edges: [],
    };
}

function pureMoveBody(
    eventId: string = 'te-pure',
): Record<string, unknown> {
    return {
        transitionEventId: eventId,
        targetState: NODE_NEXT,
        release: null,
        transitionAt: nowUtc(),
    };
}

function valueBody(
    opts: {
        eventId?: string;
        set?: {
            attribute_id: string;
            value: string;
        }[];
        clear?: string[];
        instanceId?: string;
        recordTypeId?: string;
        includeSet?: boolean;
        includeClear?: boolean;
        includeInstanceId?: boolean;
        includeRecordTypeId?: boolean;
    } = {},
): Record<string, unknown> {
    const body: Record<string, unknown> = {
        transitionEventId: opts.eventId ?? 'te-val',
        targetState: NODE_NEXT,
        release: null,
        transitionAt: nowUtc(),
    };
    const includeInstanceId =
        opts.includeInstanceId !== false;
    const includeRecordTypeId =
        opts.includeRecordTypeId !== false;
    if (includeInstanceId) {
        body['instance_id'] =
            opts.instanceId ?? INSTANCE_ID;
    }
    if (includeRecordTypeId) {
        body['record_type_id'] =
            opts.recordTypeId ?? TYPE_ID;
    }
    const includeSet = opts.includeSet !== false
        || opts.set !== undefined;
    const includeClear = opts.includeClear === true
        || opts.clear !== undefined;
    if (includeSet) {
        body['set'] = opts.set ?? [
            {
                attribute_id: ATTR_ID,
                value: 'updated',
            },
        ];
    }
    if (includeClear) {
        body['clear'] = opts.clear ?? [];
    }
    return body;
}

async function seedOrganizationB(
    db: BackedDbAdapter,
): Promise<void> {
    await seedOrganizationDocument(
        db, ORGANIZATION_B, 'Beta',
    );
    const memBody = {
        organization_id: ORGANIZATION_B,
        identity_id: 'XXZruirZyAOoRpNxaDnpSA',
        type: 'admin',
        at: AT,
    };
    await seedSeat(
        db,
        String(memBody['organization_id'] ?? memBody.organization_id),
        String(memBody['identity_id'] ?? memBody.identity_id),
        (memBody['type'] ?? memBody.type) as 'admin' | 'member',
        String(memBody['at'] ?? memBody.at),
    );

}

async function seedMember1(
    db: BackedDbAdapter,
): Promise<void> {
    const memBody = {
        organization_id: ORGANIZATION,
        identity_id: 'nkgaOHZISTQrILTfPThWCA',
        type: 'member',
        at: AT,
    };
    await seedSeat(
        db,
        String(memBody['organization_id'] ?? memBody.organization_id),
        String(memBody['identity_id'] ?? memBody.identity_id),
        (memBody['type'] ?? memBody.type) as 'admin' | 'member',
        String(memBody['at'] ?? memBody.at),
    );

}

async function seedFlow(
    db: BackedDbAdapter,
    token: string,
): Promise<void> {
    const res = await handleRequest(db, req(
        'POST', '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/', token, {
            id: FLOW_ID,
            flow: {
                name: 'Tx Inst Flow',
                is_locked: false,
                is_auto_layout: false,
                is_auto_fit: false,
                lock_timeout: DEFAULT_LOCK_TIMEOUT,
            },
            projectFlowId: generateIdentifier(),
            projectFlow: {
                project_id: generateIdentifier(),
                flow_id: FLOW_ID,
                at: AT,
            },
            initialState: 'active',
            initialStateEventId: generateIdentifier(),
            initialStateAt: AT,
            graphDelta: createArchiveDelta(FLOW_ID, AT),
        },
    ));
    assertStrictEquals(res.status, 201);
}

async function seedWorkOrder(
    db: BackedDbAdapter,
    token: string,
    woId: string,
): Promise<void> {
    await seedCreatedWorkOrder(db, {
        organization: ORGANIZATION,
        id: woId,
        fields: {
            flow_graph: graphJson(),
            position: 1,
        },
        flowId: FLOW_ID,
        births: [NODE_CREATE, NODE_CREATE],
        at: AT,
        token,
        claim: 'released',
    });
}

async function seedLiveType(
    db: BackedDbAdapter,
    token: string,
): Promise<void> {
    const put = await handleRequest(db, req(
        'PUT', TYPE_DETAIL, token, {
            name: 'Tx Inst Type',
            description: '',
            position: 1,
            state: 'active',
        },
    ));
    assertStrictEquals(put.status, 201);
}

async function seedAttribute(
    db: BackedDbAdapter,
    token: string,
    attrId: string,
    body: Record<string, unknown>,
): Promise<void> {
    const put = await handleRequest(db, req(
        'PUT', ATTRS + attrId, token, body,
    ));
    assertStrictEquals(put.status, 201);
}

async function seedWritableText(
    db: BackedDbAdapter,
    token: string,
): Promise<void> {
    await seedAttribute(db, token, ATTR_ID, {
        name: 'Title',
        attribute_type: 'text',
        sort_order: 0,
        options: [],
        constraints: [],
        read_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
        write_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
    });
}

async function seedInstance(
    db: BackedDbAdapter,
    token: string,
    set: readonly {
        attribute_id: string;
        value: string;
    }[] = [
        { attribute_id: ATTR_ID, value: 'Hello' },
    ],
): Promise<string> {
    const put = await handleRequest(db, req(
        'PATCH', INSTANCE_DETAIL, token,
        { set: [...set] },
        { [IF_NONE_MATCH_HEADER]: '*' },
    ));
    assertStrictEquals(put.status, 201);
    return put.headers.get('ETag')!;
}

async function seedFlowTypeJoin(
    db: BackedDbAdapter,
    token: string,
): Promise<void> {
    const put = await handleRequest(db, req(
        'PUT',
        '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/' + FLOW_ID + '/records/'
            + '' + FR_ID,
        token,
        {
            id: FR_ID,
            flow_id: FLOW_ID,
            record_id: TYPE_ID,
            at: AT,
        },
    ));
    assertStrictEquals(put.status, 201);
}

async function bindInstance(
    db: BackedDbAdapter,
    token: string,
    woId: string = WO_ID,
    instanceId: string = INSTANCE_ID,
    recordTypeId: string = TYPE_ID,
): Promise<void> {
    const res = await handleRequest(db, req(
        'PUT',
        '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/' + woId
            + '/binding',
        token,
        {
            instance_id: instanceId,
            record_type_id: recordTypeId,
        },
        { [IF_MATCH_HEADER]: await workOrderTag(db, token, woId) },
    ));
    assertStrictEquals(res.status, 200);
    await res.body?.cancel();
}

async function seededBound(): Promise<{
    db: BackedDbAdapter;
    adminToken: string;
    memberToken: string;
    tokenB: string;
    etag: string;
}> {
    const db = sqliteDbAdapter();
    track(db.backend as SqliteBackend);
    await seedAdminSchema(db);
    await seedCurrentMember(db);
    await seedMember1(db);
    await seedOrganizationB(db);
    const adminToken = await organizationToken(
        'XXZruirZyAOoRpNxaDnpSA', ORGANIZATION,
    );
    const memberToken = await organizationToken(
        'nkgaOHZISTQrILTfPThWCA', ORGANIZATION,
    );
    const tokenB = await organizationToken(
        'XXZruirZyAOoRpNxaDnpSA', ORGANIZATION_B,
    );
    await seedFlow(db, adminToken);
    // Both before the flow's record join below: a work
    // order created ahead of it is unbound, which
    // WO_UNBOUND stays.
    await seedWorkOrder(db, adminToken, WO_ID);
    await seedWorkOrder(db, adminToken, WO_UNBOUND);
    await seedLiveType(db, adminToken);
    await seedWritableText(db, adminToken);
    const etag = await seedInstance(db, adminToken);
    await seedFlowTypeJoin(db, adminToken);
    await bindInstance(db, adminToken);
    return {
        db, adminToken, memberToken, tokenB, etag,
    };
}

// --- 1. set/clear dialect ---

test('duplicate attribute_id in set → 400',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            set: [
                { attribute_id: ATTR_ID, value: 'a' },
                { attribute_id: ATTR_ID, value: 'b' },
            ],
        }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(err.error, /duplicate attribute_id/);
});

test('set∩clear overlap → 400',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            set: [
                { attribute_id: ATTR_ID, value: 'x' },
            ],
            clear: [ATTR_ID],
            includeClear: true,
        }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(err.error, /set and clear/);
});

test("set value '' → 400",
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            set: [
                { attribute_id: ATTR_ID, value: '' },
            ],
        }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(err.error, /empty/i);
});

test('set+clear keys present but both empty → 400',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            set: [],
            clear: [],
            includeClear: true,
        }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(
        err.error,
        /non-empty set or clear/,
    );
});

// --- 2. If-Match ladder ---

test('value-bearing missing If-Match → 428',
async () => {
    const { db, adminToken } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody(),
    ));
    assertStrictEquals(res.status, 428);
    assertEquals(await res.json(), {
        error:
            'If-Match is required to POST ' + TRANSITION,
    });
});

test('value-bearing malformed If-Match → 400',
async () => {
    const { db, adminToken } = await seededBound();
    const malformed = [
        'W/"x"',
        '*',
        '"a", "b"',
        'unquoted',
        '"' + 'a'.repeat(64) + '"',
    ];
    for (const raw of malformed) {
        const res = await handleRequest(db, req(
            'POST', TRANSITION, adminToken,
            valueBody({ eventId: 'te-mal-' + raw }),
            { [IF_MATCH_HEADER]: raw },
        ));
        assertStrictEquals(
            res.status, 400,
            'malformed If-Match: ' + raw,
        );
        assertEquals(await res.json(), {
            error:
                'If-Match must carry exactly one'
                + ' strong validator',
        });
    }
});

test('value-bearing stale If-Match → 412',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const first = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            eventId: 'te-stale-1',
            set: [
                {
                    attribute_id: ATTR_ID,
                    value: 'B',
                },
            ],
        }),
        await latched(db, adminToken, etag),
    ));
    assertStrictEquals(first.status, 200);
    await first.body?.cancel();
    const stale = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            eventId: 'te-stale-2',
            set: [
                {
                    attribute_id: ATTR_ID,
                    value: 'C',
                },
            ],
        }),
        await latched(db, adminToken, etag),
    ));
    assertStrictEquals(stale.status, 412);
    assertEquals(await stale.json(), {
        error:
            'If-Match does not match the current '
            + 'document at ' + INSTANCE_DETAIL,
    });
});

test('value-bearing fresh If-Match → 200; head advances',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const before = await instancePairCount(db);
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            set: [
                {
                    attribute_id: ATTR_ID,
                    value: 'World',
                },
            ],
        }),
        await latched(db, adminToken, etag),
    ));
    assertStrictEquals(res.status, 200);
    await res.body?.cancel();
    const get = await handleRequest(db, req(
        'GET', INSTANCE_DETAIL, adminToken,
    ));
    assertStrictEquals(get.status, 200);
    const body = await get.json() as {
        values: { attribute_id: string; value: string }[];
    };
    assertEquals(body.values, [
        { attribute_id: ATTR_ID, value: 'World' },
    ]);
    const head = await deriveInstanceHead(
        db, ORGANIZATION, TYPE_ID, INSTANCE_ID,
    );
    assert(head !== undefined);
    const getEtag = get.headers.get('ETag');
    assert(
        getEtag !== null
        && isIdentifier(getEtag.slice(1, -1)),
    );
    assertStrictEquals(getEtag, strongEtagOf(head.messagePairId));
    assertNotStrictEquals(
        get.headers.get('ETag'),
        etag,
    );
    assertStrictEquals(
        await instancePairCount(db),
        before + 1,
        'one revision pair on the instance',
    );
});

// The instance head returns to 'Hello' under a new tag, so a
// revision to 'Hello' equals the head: the statement skips
// it, but still judges the tag the client read.
async function instanceReturnedToHello(
    db: BackedDbAdapter,
    token: string,
    etag: string,
): Promise<string> {
    const away = await handleRequest(db, req(
        'PATCH', INSTANCE_DETAIL, token,
        { set: [{ attribute_id: ATTR_ID, value: 'Away' }] },
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(away.status, 200);
    await away.body?.cancel();
    const back = await handleRequest(db, req(
        'PATCH', INSTANCE_DETAIL, token,
        { set: [{ attribute_id: ATTR_ID, value: 'Hello' }] },
        { [IF_MATCH_HEADER]: away.headers.get('ETag')! },
    ));
    assertStrictEquals(back.status, 200);
    await back.body?.cancel();
    return back.headers.get('ETag')!;
}

test('an unchanged revision with a stale instance tag'
+ ' → 412; nothing stored', async () => {
    const { db, adminToken, etag } = await seededBound();
    await instanceReturnedToHello(db, adminToken, etag);
    const workOrderBefore = await workOrderTag(db, adminToken);
    const before = await requestCount(db);
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            eventId: 'te-same-stale',
            set: [{ attribute_id: ATTR_ID, value: 'Hello' }],
        }),
        await latched(db, adminToken, etag),
    ));
    assertStrictEquals(res.status, 412);
    assertEquals(await res.json(), {
        error:
            'If-Match does not match the current '
            + 'document at ' + INSTANCE_DETAIL,
    });
    assertStrictEquals(await requestCount(db), before);
    assertStrictEquals(
        await workOrderTag(db, adminToken), workOrderBefore,
    );
});

test('an unchanged revision with the current instance'
+ ' tag lands; no instance version', async () => {
    const { db, adminToken, etag } = await seededBound();
    const current = await instanceReturnedToHello(
        db, adminToken, etag,
    );
    const workOrderBefore = await workOrderTag(db, adminToken);
    const before = await instancePairCount(db);
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            eventId: 'te-same-current',
            set: [{ attribute_id: ATTR_ID, value: 'Hello' }],
        }),
        await latched(db, adminToken, current),
    ));
    assertStrictEquals(res.status, 200);
    await res.body?.cancel();
    assertStrictEquals(await instancePairCount(db), before);
    assertNotStrictEquals(
        await workOrderTag(db, adminToken), workOrderBefore,
    );
});

test('pure move with the instance If-Match → 412',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        pureMoveBody('te-pure-if'),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 412);
    await res.body?.cancel();
});

test(
    'pure move does not advance instance etag; '
    + 'held If-Match PATCH is 200',
    async () => {
        const { db, adminToken, etag } =
            await seededBound();
        const move = await handleRequest(db, req(
            'POST', TRANSITION, adminToken,
            pureMoveBody('te-pure-etag'),
            await latched(db, adminToken),
        ));
        assertStrictEquals(move.status, 200);
        await move.body?.cancel();
        const patch = await handleRequest(db, req(
            'PATCH', INSTANCE_DETAIL, adminToken,
            {
                set: [
                    {
                        attribute_id: ATTR_ID,
                        value: 'AfterPure',
                    },
                ],
            },
            { [IF_MATCH_HEADER]: etag },
        ));
        assertStrictEquals(patch.status, 200);
    },
);

test(
    'value-bearing transition then stale instance '
    + 'PATCH is 412',
    async () => {
        const { db, adminToken, etag } =
            await seededBound();
        const tx = await handleRequest(db, req(
            'POST', TRANSITION, adminToken,
            valueBody({
                eventId: 'te-val-etag',
                set: [
                    {
                        attribute_id: ATTR_ID,
                        value: 'ViaTx',
                    },
                ],
            }),
            await latched(db, adminToken, etag),
        ));
        assertStrictEquals(tx.status, 200);
        await tx.body?.cancel();
        const patch = await handleRequest(db, req(
            'PATCH', INSTANCE_DETAIL, adminToken,
            {
                set: [
                    {
                        attribute_id: ATTR_ID,
                        value: 'Stale',
                    },
                ],
            },
            { [IF_MATCH_HEADER]: etag },
        ));
        assertStrictEquals(patch.status, 412);
    },
);

// --- 3. A2 presence ---

test('set present + missing instance_id → 400',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({ includeInstanceId: false }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(
        err.error,
        /instance_id and.*record_type_id are required/,
    );
});

test('set present + missing record_type_id → 400',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({ includeRecordTypeId: false }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(
        err.error,
        /instance_id and.*record_type_id are required/,
    );
});

test('pure move carrying instance_id → 400',
async () => {
    const { db, adminToken } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken, {
            ...pureMoveBody('te-pure-assert'),
            instance_id: INSTANCE_ID,
        },
        await latched(db, adminToken),
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(err.error, /forbidden on a pure move/);
});

test('pure move carrying record_type_id → 400',
async () => {
    const { db, adminToken } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken, {
            ...pureMoveBody('te-pure-rt'),
            record_type_id: TYPE_ID,
        },
        await latched(db, adminToken),
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(err.error, /forbidden on a pure move/);
});

// --- 4. bind assert ---

test('body bind ≠ current bind → 400',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({ instanceId: INSTANCE_OTHER }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(
        err.error,
        /do not match the work order's binding/,
    );
});

test('value-bearing on UNBOUND WO → 400',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST',
        '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/' + WO_UNBOUND
            + '/transition',
        adminToken,
        valueBody({ eventId: 'te-unbound' }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    assertEquals(await res.json(), {
        error: 'work order has no instance binding',
    });
});

// --- 5. ACL ---

test('set naming role-locked attribute → 403',
async () => {
    const {
        db, adminToken, memberToken, etag,
    } = await seededBound();
    await seedAttribute(db, adminToken, ATTR_LOCKED, {
        name: 'Ops Only',
        attribute_type: 'text',
        sort_order: 1,
        options: [],
        constraints: [],
        read_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
        write_roles: ['ops'],
    });
    // Re-seed instance so locked attr can be written by
    // admin first if needed; head etag from genesis.
    const res = await handleRequest(db, req(
        'POST', TRANSITION, memberToken,
        valueBody({
            eventId: 'te-acl-set',
            set: [
                {
                    attribute_id: ATTR_ID,
                    value: 'ok',
                },
                {
                    attribute_id: ATTR_LOCKED,
                    value: 'secret',
                },
            ],
        }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 403);
    assertEquals(await res.json(), {
        error:
            'forbidden: attribute '
            + ATTR_LOCKED
            + ' is not writable with the held roles',
    });
});

test('CLEAR naming role-locked attribute → 403',
async () => {
    const {
        db, adminToken, memberToken,
    } = await seededBound();
    await seedAttribute(db, adminToken, ATTR_LOCKED, {
        name: 'Ops Only',
        attribute_type: 'text',
        sort_order: 1,
        options: [],
        constraints: [],
        read_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
        write_roles: ['ops'],
    });
    const put = await handleRequest(db, req(
        'PATCH', INSTANCE_DETAIL, adminToken, {
            set: [
                {
                    attribute_id: ATTR_ID,
                    value: 'Hello',
                },
                {
                    attribute_id: ATTR_LOCKED,
                    value: 'secret',
                },
            ],
        },
    ));
    // Instance already live from seed — PATCH create
    // is 428; GET + If-Match PATCH to set the lock.
    let headEtag = put.headers.get('ETag');
    if (put.status !== 200) {
        const get = await handleRequest(db, req(
            'GET', INSTANCE_DETAIL, adminToken,
        ));
        headEtag = get.headers.get('ETag');
        const patch = await handleRequest(db, req(
            'PATCH', INSTANCE_DETAIL, adminToken, {
                set: [
                    {
                        attribute_id: ATTR_LOCKED,
                        value: 'secret',
                    },
                ],
            },
            { [IF_MATCH_HEADER]: headEtag! },
        ));
        assertStrictEquals(patch.status, 200);
        headEtag = patch.headers.get('ETag');
    }
    const res = await handleRequest(db, req(
        'POST', TRANSITION, memberToken,
        valueBody({
            eventId: 'te-acl-clear',
            set: [],
            clear: [ATTR_LOCKED],
            includeClear: true,
        }),
        { [IF_MATCH_HEADER]: headEtag! },
    ));
    assertStrictEquals(res.status, 403);
    assertEquals(await res.json(), {
        error:
            'forbidden: attribute '
            + ATTR_LOCKED
            + ' is not writable with the held roles',
    });
});

test('admin bypasses role-locked attribute ACL',
async () => {
    const { db, adminToken, etag } = await seededBound();
    await seedAttribute(db, adminToken, ATTR_LOCKED, {
        name: 'Ops Only',
        attribute_type: 'text',
        sort_order: 1,
        options: [],
        constraints: [],
        read_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
        write_roles: ['ops'],
    });
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            eventId: 'te-acl-admin',
            set: [
                {
                    attribute_id: ATTR_LOCKED,
                    value: 'by-admin',
                },
            ],
        }),
        await latched(db, adminToken, etag),
    ));
    assertStrictEquals(res.status, 200);
    await res.body?.cancel();
});

// --- 6. constraints ---

test('type-nonconforming value → 400',
async () => {
    const { db, adminToken, etag } = await seededBound();
    await seedAttribute(db, adminToken, ATTR_NUM, {
        name: 'Amount',
        attribute_type: 'number',
        sort_order: 2,
        options: [],
        constraints: [],
        read_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
        write_roles: [...DEFAULT_ATTRIBUTE_ACL_ROLES],
    });
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            eventId: 'te-type',
            set: [
                {
                    attribute_id: ATTR_NUM,
                    value: 'not-a-number',
                },
            ],
        }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    const err = await res.json() as { error: string };
    assertMatch(err.error, /finite number/);
});

// --- 7. one tx ---

test('fresh success grows requests by EXACTLY 3',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const before = await requestCount(db);
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({ eventId: 'te-tx-2' }),
        await latched(db, adminToken, etag),
    ));
    assertStrictEquals(res.status, 200);
    await res.body?.cancel();
    assertStrictEquals(
        await requestCount(db),
        before + 3,
    );
});

test('pre-tx failure grows requests by 0',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const before = await requestCount(db);
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            set: [
                {
                    attribute_id: ATTR_ID,
                    value: '',
                },
            ],
        }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 400);
    assertStrictEquals(
        await requestCount(db),
        before,
    );
});

// --- 8. race ---

test('two concurrent value-bearing same If-Match → '
+ '[200, 412] and one revision',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const tags = await latched(db, adminToken, etag);
    const beforePairs = await instancePairCount(db);
    const [a, b] = await Promise.all([
        handleRequest(db, req(
            'POST', TRANSITION, adminToken,
            valueBody({
                eventId: 'te-race-a',
                set: [
                    {
                        attribute_id: ATTR_ID,
                        value: 'race-a',
                    },
                ],
            }),
            tags,
        )),
        handleRequest(db, req(
            'POST', TRANSITION, adminToken,
            valueBody({
                eventId: 'te-race-b',
                set: [
                    {
                        attribute_id: ATTR_ID,
                        value: 'race-b',
                    },
                ],
            }),
            tags,
        )),
    ]);
    assertEquals(
        [a.status, b.status].sort(),
        [200, 412],
    );
    await a.body?.cancel();
    await b.body?.cancel();
    assertStrictEquals(
        await instancePairCount(db),
        beforePairs + 1,
        'exactly one revision pair',
    );
});

// --- 9. same response body ---

test('same response body with the current latch is'
+ ' 200 and stores nothing',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const body = valueBody({
        eventId: 'te-replay',
        set: [
            {
                attribute_id: ATTR_ID,
                value: 'replay-val',
            },
        ],
    });
    body['transitionAt'] =
        '2026-06-01T00:00:00.000000Z';
    const operationId = generateIdentifier();
    const first = await handleRequest(db, req(
        'POST', TRANSITION, adminToken, body,
        await latched(db, adminToken, etag),
        operationId,
    ));
    assertStrictEquals(first.status, 200);
    await first.body?.cancel();
    const afterFirst = await instancePairCount(db);
    const afterFirstReq = await requestCount(db);
    const head = await handleRequest(db, req(
        'GET', INSTANCE_DETAIL, adminToken,
    ));
    const fresh = head.headers.get('ETag');
    assert(fresh !== null && fresh !== etag);
    const replay = await handleRequest(db, req(
        'POST', TRANSITION, adminToken, body,
        await latched(db, adminToken, fresh),
        operationId,
    ));
    assertStrictEquals(replay.status, 200);
    await replay.body?.cancel();
    assertStrictEquals(
        await instancePairCount(db),
        afterFirst,
        'no second revision on replay',
    );
    assertStrictEquals(
        await requestCount(db),
        afterFirstReq,
        'no second operation message pair on replay',
    );
});

// --- 10. honest miss ---

test('absent WO transition (instance shape) → 404',
async () => {
    const { db, adminToken, etag } = await seededBound();
    const res = await handleRequest(db, req(
        'POST',
        '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
            + 'xuMWXmMtPdenikPwsAUujg/transition',
        adminToken,
        valueBody({ eventId: 'te-absent' }),
        { [IF_MATCH_HEADER]: etag },
    ));
    assertStrictEquals(res.status, 404);
});

test('absent WO pure-move transition → 404',
async () => {
    const { db, adminToken } = await seededBound();
    const res = await handleRequest(db, req(
        'POST',
        '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/'
            + 'xuMWXmMtPdenikPwsAUujg/transition',
        adminToken,
        pureMoveBody('te-absent-pure'),
        { [IF_MATCH_HEADER]: strongEtagOf(generateIdentifier()) },
    ));
    assertStrictEquals(res.status, 404);
});


// --- 11. the work order's latch ---

test('a pure move sends the work order\'s tag', async () => {
    const { db, adminToken } = await seededBound();
    const bare = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        pureMoveBody('te-pure-bare'),
    ));
    assertStrictEquals(bare.status, 428);
    await bare.body?.cancel();
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        pureMoveBody('te-pure-tag'),
        await latched(db, adminToken),
    ));
    assertStrictEquals(res.status, 200);
    const version = await res.json() as { state: string };
    assertStrictEquals(version.state, NODE_NEXT);
});

test(
    'a value-bearing transition names both heads',
    async () => {
        const { db, adminToken, etag } =
            await seededBound();
        const tags = await latched(
            db, adminToken, etag,
        );
        const beforePairs = await instancePairCount(db);
        const res = await handleRequest(db, req(
            'POST', TRANSITION, adminToken,
            valueBody({ eventId: 'te-both' }),
            tags,
        ));
        assertStrictEquals(res.status, 200);
        const version = await res.json() as {
            state: string;
            events: { id: string }[];
        };
        assertStrictEquals(version.state, NODE_NEXT);
        assertEquals(
            version.events.map((event) => event.id),
            ['te-both'],
        );
        assertStrictEquals(
            await instancePairCount(db),
            beforePairs + 1,
        );
        assertNotStrictEquals(
            await workOrderTag(db, adminToken),
            tags[IF_MATCH_HEADER]!.split(',')[0],
        );
    },
);

test(
    'a value-bearing transition missing the instance tag'
        + ' is 428 naming the instance',
    async () => {
        const { db, adminToken } = await seededBound();
        const before = await requestCount(db);
        const res = await handleRequest(db, req(
            'POST', TRANSITION, adminToken,
            valueBody({ eventId: 'te-no-instance' }),
            await latched(db, adminToken),
        ));
        assertStrictEquals(res.status, 428);
        assertEquals(await res.json(), {
            error: 'If-Match is required for the bound instance',
        });
        assertStrictEquals(await requestCount(db), before);
    },
);

test('a third tag is 412', async () => {
    const { db, adminToken, etag } = await seededBound();
    const two = await latched(db, adminToken, etag);
    const before = await requestCount(db);
    const res = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({ eventId: 'te-third' }),
        {
            [IF_MATCH_HEADER]: two[IF_MATCH_HEADER]! + ', '
                + strongEtagOf(generateIdentifier()),
        },
    ));
    assertStrictEquals(res.status, 412);
    assertEquals(await res.json(), {
        error: 'If-Match names no document this operation'
            + ' derives from',
    });
    assertStrictEquals(await requestCount(db), before);
});

// Review Focus 3: two members hold both tags; one lands, the
// other's tags are stale, and the instance is revised once.
// Sequenced, so the pin cannot flake.
test('racing value-bearing transitions land once', async () => {
    const {
        db, adminToken, memberToken, etag,
    } = await seededBound();
    const adminTags = await latched(db, adminToken, etag);
    const memberTags = await latched(db, memberToken, etag);
    assertEquals(memberTags, adminTags);
    const beforePairs = await instancePairCount(db);
    const first = await handleRequest(db, req(
        'POST', TRANSITION, adminToken,
        valueBody({
            eventId: 'te-race-first',
            set: [{ attribute_id: ATTR_ID, value: 'first' }],
        }),
        adminTags,
    ));
    assertStrictEquals(first.status, 200);
    await first.body?.cancel();
    const second = await handleRequest(db, req(
        'POST', TRANSITION, memberToken,
        valueBody({
            eventId: 'te-race-second',
            set: [{ attribute_id: ATTR_ID, value: 'second' }],
        }),
        memberTags,
    ));
    assertStrictEquals(second.status, 412);
    assertEquals(await second.json(), {
        error: 'If-Match does not match the current document at'
            + ' /organizations/' + ORGANIZATION
            + '/work-orders/' + WO_ID,
    });
    assertStrictEquals(
        await instancePairCount(db), beforePairs + 1,
    );
});
