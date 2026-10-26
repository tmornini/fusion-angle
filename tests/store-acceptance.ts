import {
    assert, assertEquals, assertRejects, assertStrictEquals,
} from '@std/assert';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
    VISIBLE_PAIR_COLUMNS,
    type DbAdapter,
    type VisiblePair,
} from '../api/db.ts';
import { backedWrite } from '../api/db-backed.ts';

// The sqlite seat returns every column. This comparison
// is the api role's twelve, the projection the memory
// tx used to apply itself.
function visiblePairOf(row: object): VisiblePair {
    const source = row as Record<string, unknown>;
    const visible: Record<string, unknown> = {};
    for (const column of VISIBLE_PAIR_COLUMNS) {
        visible[column] = source[column];
    }
    return visible as VisiblePair;
}
import { BODY_INDEXED_PATH } from
    '../api/schema-postgres.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import { handleRequest } from '../api/api.ts';
import { messageStore } from '../api/message-store.ts';
import { organizationToken } from './token-fixtures.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import {
    apiRequest,
    pairIdOf,
    partsOf,
} from './http-fixtures.ts';
import {
    NIL_IDENTIFIER,
    compareIdentifiers,
    generateIdentifier,
} from '../shared/identifier.ts';
import { DATE_PLACEHOLDER } from
    '../api/ledger-root.ts';
import { notifyPayload } from '../api/advisory-lock.ts';
import { eventForMessagePair } from
    '../api/message-pair.ts';
import type { StatementBind } from
    '../shared/ledger-statement.ts';
import { DEFAULT_LOCK_TIMEOUT } from '../shared/types.ts';
import type { MessagePairEntity } from '../shared/types.ts';
import { ledgerFields } from './ledger-row.ts';
import { seedCreatedWorkOrder } from
    './work-order-fixtures.ts';
import {
    createArchiveDelta,
    createArchiveGraph,
} from './fixtures/create-archive-graph.ts';

// Parameterized store acceptance. ./test-postgres will
// invoke this factory; the memory runner keeps ./validate
// covering the cases without Postgres.

const AT = '2026-01-01T00:00:00.000000Z';
const ORGANIZATION = 'AjdvjuECVZEgZoFajaIEkg';
const IDEA_PREFIX = '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/';
const FLOW_PREFIX = '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/';
const WORK_ORDER_PREFIX =
    '/organizations/AjdvjuECVZEgZoFajaIEkg/work-orders/';

function req(
    method: string,
    path: string,
    token?: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
    operationId?: string,
): Request {
    return apiRequest({
        method,
        path,
        ...(token !== undefined ? { token } : {}),
        body,
        ...(headers !== undefined
            ? { headers } : {}),
        ...(operationId !== undefined ? { operationId } : {}),
    });
}

function ideaDocument(title: string): Record<string, unknown> {
    return {
        title,
        position: 1,
        problem_statement: 'p',
        target_users: 't',
        proposed_solution: 's',
        expected_outcome: 'o',
        success_metrics: 'm',
        state: 'active',
    };
}

function projectDocument(title: string): Record<string, unknown> {
    return {
        title,
        description: 'd',
        progress: 0,
        start_date: '2026-01-01',
        target_end_date: '2026-06-01',
        estimated_cost: 1000,
        actual_cost: 0,
        position: 1,
        state: 'submitted',
    };
}

function emptyDelta(): Record<string, unknown> {
    return {
        nodes: [],
        edges: [],
        deletions: [],
        memberEvents: [],
        attributeEvents: [],
    };
}

function flowFields(name: string): Record<string, unknown> {
    return {
        name,
        is_locked: false,
        is_auto_layout: false,
        is_auto_fit: false,
        lock_timeout: DEFAULT_LOCK_TIMEOUT,
    };
}

function flowCreate(
    id: string,
    name: string,
): Record<string, unknown> {
    return {
        id,
        flow: flowFields(name),
        projectFlowId: generateIdentifier(),
        projectFlow: {
            project_id: generateIdentifier(),
            flow_id: id,
            at: AT,
        },
        initialState: 'active',
        initialStateEventId: generateIdentifier(),
        initialStateAt: AT,
        graphDelta: createArchiveDelta(id, AT),
    };
}

function flowDocument(
    name: string,
    stateEventId: string,
): Record<string, unknown> {
    return {
        ...flowFields(name),
        state: 'updated',
        state_at: AT,
        state_event_id: stateEventId,
        graph: createArchiveGraph(),
        graphDelta: emptyDelta(),
        revivals: [],
    };
}

async function messagePairsAt(
    db: DbAdapter,
    collection: string,
    name: string,
): Promise<number> {
    const rows = await db.messagePairs.getCollectionPairs(collection,
    );
    return rows.filter((row) => row.name === name)
        .length;
}

const ORDER_PATH = '/order-pin/';
const ORDER_REQUESTER = 'XXZruirZyAOoRpNxaDnpSA';
const ORDER_OPERATION = '0123456789ABCDEFGHIJKw';

function orderRow(
    id: string,
    name: string,
    responseAt: string,
    n: number,
): Promise<Omit<MessagePairEntity, 'id'>> {
    return ledgerFields({
        id,
        path: ORDER_PATH,
        name,
        requester_identity_id: ORDER_REQUESTER,
        method: 'PUT',
        response_at: responseAt,
        request: 'PUT ' + ORDER_PATH + name
            + ' HTTP/1.1\r\n'
            + 'x-n: ' + String(n) + '\r\n\r\n',
        response: 'HTTP/1.1 200 OK\r\n\r\n',
        operation_id: ORDER_OPERATION,
        // Distinct supersedes: one PUT or DELETE per
        // (path, name, supersedes).
        supersedes: id,
    });
}

const HEAD_PATH = '/head-pin/';
const OTHER_HEAD_PATH = '/head-batch-pin-other/';
const EMPTY_HEAD_PATH = '/head-batch-pin-empty/';
const FRESH_PATH = '/fresh-open-pin/';

function pairRow(
    id: string,
    path: string,
    name: string,
    method: string,
    responseAt: string,
    n: number,
    supersedes?: string,
): Promise<Omit<MessagePairEntity, 'id'>> {
    return ledgerFields({
        id,
        path,
        name,
        requester_identity_id: ORDER_REQUESTER,
        method,
        response_at: responseAt,
        request: method + ' ' + path + name
            + ' HTTP/1.1\r\n'
            + 'x-n: ' + String(n) + '\r\n\r\n',
        response: 'HTTP/1.1 200 OK\r\n\r\n',
        operation_id: ORDER_OPERATION,
        // Distinct supersedes: one PUT or DELETE per
        // (path, name, supersedes).
        supersedes: supersedes ?? id,
    });
}

function bodyPairRow(
    id: string,
    name: string,
    method: string,
    responseAt: string,
    n: number,
    body: string,
    contentType: string,
): Promise<Omit<MessagePairEntity, 'id'>> {
    return ledgerFields({
        id,
        path: BODY_INDEXED_PATH,
        name,
        requester_identity_id: ORDER_REQUESTER,
        method,
        response_at: responseAt,
        request: method + ' ' + BODY_INDEXED_PATH + name
            + ' HTTP/1.1\r\n'
            + 'x-n: ' + String(n) + '\r\n\r\n',
        response: 'HTTP/1.1 200 OK\r\n'
            + 'content-type: ' + contentType + '\r\n\r\n'
            + body,
        operation_id: ORDER_OPERATION,
        supersedes: id,
    });
}

function stamp(k: number): string {
    return '2026-01-01T00:00:00.00000' + String(k) + 'Z';
}

const ENVELOPE_PATH = '/envelope-pin/';
const ENVELOPE_NAME = 'doc';

type BindFields = {
    id: string,
    operationId: string,
    requesterIdentityId: string,
    body: string,
    ifMatch: string | null,
};

function envelopeBind(fields: BindFields): StatementBind {
    return bindAt(ENVELOPE_PATH, ENVELOPE_NAME, fields);
}

// Same date split bindOf uses: the statement splices
// the stamp into the value and matches on the body.
function bindAt(
    path: string,
    name: string,
    fields: BindFields,
): StatementBind {
    const wire = 'HTTP/1.1 201 \r\n'
        + 'date: ' + DATE_PLACEHOLDER + '\r\n'
        + '\r\n'
        + fields.body;
    const mark = '\r\ndate: ';
    const valueAt = wire.indexOf(mark) + mark.length;
    const bytes = new TextEncoder().encode(wire);
    const salt = new Uint8Array(16);
    return {
        id: fields.id,
        operationId: fields.operationId,
        path,
        name,
        requesterIdentityId: fields.requesterIdentityId,
        method: 'PUT',
        request: new TextEncoder().encode('req'),
        requestSalt: salt,
        requestSecrets: new Uint8Array(0),
        responsePrefix: bytes.slice(0, valueAt),
        responseSuffix: bytes.slice(
            valueAt + DATE_PLACEHOLDER.length,
        ),
        responseSalt: salt.slice(),
        responseSecrets: new Uint8Array(0),
        ifMatch: fields.ifMatch,
        notify: notifyPayload(eventForMessagePair({
            path,
            requesterIdentityId:
                fields.requesterIdentityId,
        })),
    };
}

export function defineStoreAcceptance(
    name: string,
    open: () => Promise<DbAdapter>,
): void {
    const opened = new AsyncLocalStorage<{
        close(): Promise<void>,
    }[]>();

    function test(
        testName: string,
        fn: () => Promise<void>,
    ): void {
        Deno.test(testName, async () => {
            const backends: {
                close(): Promise<void>,
            }[] = [];
            try {
                await opened.run(backends, fn);
            } finally {
                for (const backend of backends) {
                    await backend.close();
                }
            }
        });
    }

    async function ready(): Promise<{
        readonly db: DbAdapter;
        readonly token: string;
    }> {
        const db = await open();
        const backend = (
            db as {
                backend?: {
                    close?: () => Promise<void>,
                },
            }
        ).backend;
        const close = backend?.close?.bind(backend);
        if (typeof close === 'function') {
            const list = opened.getStore();
            if (list === undefined) {
                throw new Error(
                    'sqlite adapter opened outside its test',
                );
            }
            list.push({ close });
        }
        await seedAdminSchema(db);
        return {
            db,
            token: await organizationToken(),
        };
    }

    test(name + ': get live PUT', async () => {
        const { db, token } = await ready();
        const put = await handleRequest(db, req(
            'PUT', '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                + 'tcoFxeBipRIaYftXqNfjIg', token,
            ideaDocument('Live'),
        ));
        assertStrictEquals(put.status, 201);
        const putEtag = put.headers.get('ETag');
        assert(putEtag !== null && putEtag !== '');
        const got = await handleRequest(
            db, req('GET'
                , '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                + 'tcoFxeBipRIaYftXqNfjIg', token),
        );
        assertStrictEquals(got.status, 200);
        assertStrictEquals(got.headers.get('ETag'), putEtag);
        const body = await got.json() as { title: string };
        assertStrictEquals(body.title, 'Live');
    });

    test(name + ': DELETE head is gone', async () => {
        const { db, token } = await ready();
        const tag = '/organizations/AjdvjuECVZEgZoFajaIEkg'
            + '/flows/yNqCXXgKLCqDESGScIzYrQ/tags/'
            + 'tOGidMXUNrBnbXkIQWSpag';
        const put = await handleRequest(db, req(
            'PUT', tag, token,
            {
                flow_response_id: 'yNqCXXgKLCqDESGScIzYrQ',
            },
        ));
        assertStrictEquals(put.status, 201);
        const del = await handleRequest(
            db, req('DELETE', tag, token),
        );
        assertStrictEquals(del.status, 204);
        const got = await handleRequest(
            db, req('GET', tag, token),
        );
        assertStrictEquals(got.status, 410);
    });

    test(name + ': same-body PUT is 200', async () => {
        const { db, token } = await ready();
        const body = ideaDocument('Same');
        const first = await handleRequest(
            db, req('PUT'
                , '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                + 'tlQsXUYcTRtLtuHsWqBJBQ', token, body),
        );
        assertStrictEquals(first.status, 201);
        const firstEtag = first.headers.get('ETag');
        assertStrictEquals(
            await messagePairsAt(db, IDEA_PREFIX, 'tlQsXUYcTRtLtuHsWqBJBQ'),
            1,
        );
        const second = await handleRequest(db, req(
            'PUT', '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                + 'tlQsXUYcTRtLtuHsWqBJBQ', token, body,
            undefined, generateIdentifier(),
        ));
        assertStrictEquals(second.status, 200);
        assertStrictEquals(second.headers.get('ETag'), firstEtag);
        assertStrictEquals(
            await messagePairsAt(db, IDEA_PREFIX, 'tlQsXUYcTRtLtuHsWqBJBQ'),
            1,
        );
    });

    test(name + ': exact retry replays as 200', async () => {
        const { db, token } = await ready();
        const body = ideaDocument('Retry');
        const operationId = generateIdentifier();
        const first = await handleRequest(
            db, req('PUT'
                , '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                + 'tjrZLujBtBVqFwOsBDWdQQ', token, body,
                undefined, operationId),
        );
        assertStrictEquals(first.status, 201);
        const firstId = pairIdOf(first);
        const firstOp = first.headers.get('Operation-ID');
        const firstBytes = await first.text();
        const second = await handleRequest(
            db, req('PUT'
                , '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                + 'tjrZLujBtBVqFwOsBDWdQQ', token, body,
                undefined, operationId),
        );
        assertStrictEquals(second.status, 200);
        assertStrictEquals(
            second.headers.get('Operation-ID'), firstOp,
        );
        assertStrictEquals(
            pairIdOf(second), firstId,
        );
        assertStrictEquals(await second.text(), firstBytes);
        assertStrictEquals(
            await messagePairsAt(db, IDEA_PREFIX, 'tjrZLujBtBVqFwOsBDWdQQ'),
            1,
        );
    });

    test(name + ': a write carries the stored etag',
    async () => {
        const { db, token } = await ready();
        const put = await handleRequest(db, req(
            'PUT', '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                + 'tWirePinAAAAAAAAAAAAAw', token,
            ideaDocument('Wire'),
        ));
        assertStrictEquals(put.status, 201);
        const etag = put.headers.get('ETag');
        assert(etag !== null && etag.startsWith('"'));
        assertStrictEquals(
            put.headers.get('Response-ID'), null,
        );
        const stored = await db.messagePairs.getById(
            etag.slice(1, -1),
        );
        if (stored === undefined) {
            throw new Error('stored pair missing');
        }
        assertStrictEquals(
            stored.response.includes('etag: ' + etag),
            true,
        );
    });

    test(name + ': document miss is 404', async () => {
        const { db, token } = await ready();
        const put = await handleRequest(db, req(
            'PUT', '/organizations/AjdvjuECVZEgZoFajaIEkg/projects/'
                + 'tiYxjzuiloksGbOADnuMWA', token,
            projectDocument('Other'),
        ));
        assertStrictEquals(put.status, 201);
        const got = await handleRequest(
            db, req('GET'
                , '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                + 'tiYxjzuiloksGbOADnuMWA', token),
        );
        assertStrictEquals(got.status, 404);
    });

    test(name + ': If-Match stale is 412', async () => {
        const { db, token } = await ready();
        const created = await handleRequest(db, req(
            'POST', '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/', token
                , flowCreate('tYhGBKEoBjBYeqTcJWMNVQ', 'Acceptance'),
        ));
        assertStrictEquals(created.status, 201);
        const live = await handleRequest(
            db, req('GET'
                , '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/'
                + 'tYhGBKEoBjBYeqTcJWMNVQ', token),
        );
        assertStrictEquals(live.status, 200);
        const liveEtag = live.headers.get('ETag');
        const liveBody = await live.json() as {
            name: string;
        };
        assertStrictEquals(liveBody.name, 'Acceptance');
        const before = await messagePairsAt(
            db, FLOW_PREFIX, 'tYhGBKEoBjBYeqTcJWMNVQ',
        );
        const stale = await handleRequest(db, req(
            'PUT', '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/'
                + 'tYhGBKEoBjBYeqTcJWMNVQ', token,
            flowDocument('Stale', generateIdentifier()),
            { 'if-match': '"' + generateIdentifier() + '"' },
        ));
        assertStrictEquals(stale.status, 412);
        assertStrictEquals(
            await messagePairsAt(db, FLOW_PREFIX, 'tYhGBKEoBjBYeqTcJWMNVQ'),
            before,
        );
        const again = await handleRequest(
            db, req('GET'
                , '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/'
                + 'tYhGBKEoBjBYeqTcJWMNVQ', token),
        );
        assertStrictEquals(again.status, 200);
        assertStrictEquals(again.headers.get('ETag'), liveEtag);
        const againBody = await again.json() as {
            name: string;
        };
        assertStrictEquals(againBody.name, liveBody.name);
    });

    test(name + ': seam reads are (response_at, id)'
    + ' order', async () => {
        const { db } = await ready();
        const sorted = [
            generateIdentifier(),
            generateIdentifier(),
            generateIdentifier(),
        ].sort(compareIdentifiers);
        const first = sorted[0]!;
        const second = sorted[1]!;
        const third = sorted[2]!;
        const early = '2026-01-01T00:00:00.000001Z';
        const late = '2026-01-01T00:00:00.000002Z';
        // Appended newest-first, so insertion order
        // disagrees with the promised order on every row.
        await db.messagePairs.append(
            third, await orderRow(third, 'doc', late, 3),
        );
        await db.messagePairs.append(
            second, await orderRow(second, 'doc', early, 2),
        );
        await db.messagePairs.append(
            first, await orderRow(first, 'doc', early, 1),
        );
        const history = await db.messagePairs
            .getDocumentHistory(ORDER_PATH, 'doc');
        assertEquals(
            history.map((row) => row.id),
            [first, second, third],
        );
        const collection = await db.messagePairs
            .getCollectionPairs(ORDER_PATH);
        assertEquals(
            collection.map((row) => row.id),
            [first, second, third],
        );
    });

    test(name + ': collection head pairs are the live'
    + ' PUT heads in (response_at, id) order', async () => {
        const { db } = await ready();
        const revised1 = generateIdentifier();
        const revised2 = generateIdentifier();
        const deleted1 = generateIdentifier();
        const deleted2 = generateIdentifier();
        const posted1 = generateIdentifier();
        const posted2 = generateIdentifier();
        const posted3 = generateIdentifier();
        const untouched = generateIdentifier();
        const operated = generateIdentifier();
        const rows: [string, string, string, number][] = [
            [revised1, 'revised', 'PUT', 1],
            [deleted1, 'deleted', 'PUT', 2],
            [revised2, 'revised', 'PUT', 3],
            [deleted2, 'deleted', 'DELETE', 4],
            [posted1, 'posted', 'PUT', 5],
            [posted2, 'posted', 'POST', 6],
            [posted3, 'posted', 'PATCH', 7],
            [untouched, 'untouched', 'PUT', 8],
            [operated, 'operated', 'POST', 9],
        ];
        for (const [id, docName, method, k] of rows) {
            await db.messagePairs.append(
                id,
                await pairRow(
                    id, HEAD_PATH, docName, method, stamp(k), k,
                ),
            );
        }
        const heads = await db.messagePairs
            .getCollectionHeadPairs(HEAD_PATH);
        assertEquals(
            heads.map((row) => row.id),
            [revised2, posted1, untouched],
        );
        assertEquals(
            heads.map((row) => row.name),
            ['revised', 'posted', 'untouched'],
        );
        assert(heads.every((row) => row.method === 'PUT'));
    });

    test(name + ': containing heads are the live PUT'
    + ' heads of documents with a matching version',
    async () => {
        const { db } = await ready();
        const json = 'application/json';
        const id = (): string => generateIdentifier();
        const [a1, a2, b1, c1, c2, d1, e1, f1] =
            [id(), id(), id(), id(), id(), id(), id(), id()];
        const rows: [
            string, string, string, string, string,
        ][] = [
            // An older version matches; the head does not.
            // The document is selected and its head served.
            [a1, 'a', 'PUT', '{"k":"v","s":"old"}', json],
            [a2, 'a', 'PUT', '{"k":"w","s":"new"}', json],
            // Never matches.
            [b1, 'b', 'PUT', '{"k":"x"}', json],
            // Matches, then a DELETE head: not live.
            [c1, 'c', 'PUT', '{"k":"v"}', json],
            [c2, 'c', 'DELETE', '', json],
            // A POST matches; there is no PUT head.
            [d1, 'd', 'POST', '{"k":"v"}', json],
            // Not JSON: it inserts and never matches.
            [e1, 'e', 'PUT', 'k=v', 'text/plain'],
            // Content type says JSON; the body does not.
            [f1, 'f', 'PUT', '{"k":"v"', json],
        ];
        let k = 1;
        for (
            const [rowId, docName, method, body, type] of rows
        ) {
            await db.messagePairs.append(
                rowId,
                // Each row supersedes itself, as pairRow's
                // do: one PUT or DELETE per
                // (path, name, supersedes).
                await bodyPairRow(
                    rowId, docName, method, stamp(k), k,
                    body, type,
                ),
            );
            k += 1;
        }
        const heads = await db.messagePairs
            .getCollectionHeadPairsContaining(
                BODY_INDEXED_PATH, { k: 'v' },
            );
        assertEquals(heads.map((row) => row.id), [a2]);
        assertEquals(
            (await db.messagePairs
                .getCollectionHeadPairsContaining(
                    BODY_INDEXED_PATH, { k: 'w', s: 'new' },
                )).map((row) => row.id),
            [a2],
        );
        assertEquals(
            await db.messagePairs
                .getCollectionHeadPairsContaining(
                    BODY_INDEXED_PATH, { k: 'w', s: 'old' },
                ),
            [],
        );
    });

    test(name + ': containing heads refuse a path with'
    + ' no body index', async () => {
        const { db } = await ready();
        await assertRejects(
            () => db.messagePairs
                .getCollectionHeadPairsContaining(
                    HEAD_PATH, { k: 'v' },
                ),
            Error,
            'no body index at ' + HEAD_PATH,
        );
    });

    test(name + ': a head batch answers each entry as'
    + ' its single read, in entry order', async () => {
        const { db } = await ready();
        const json = 'application/json';
        const id = (): string => generateIdentifier();
        const [kept, gone1, revised1, gone2, revised2] =
            [id(), id(), id(), id(), id()];
        const other = id();
        const headRows: [string, string, string, number][] = [
            [kept, 'kept', 'PUT', 1],
            [gone1, 'gone', 'PUT', 2],
            [revised1, 'revised', 'PUT', 3],
            [gone2, 'gone', 'DELETE', 4],
            [revised2, 'revised', 'PUT', 5],
        ];
        for (const [rowId, docName, method, k] of headRows) {
            await db.messagePairs.append(
                rowId,
                await pairRow(
                    rowId, HEAD_PATH, docName, method,
                    stamp(k), k,
                ),
            );
        }
        await db.messagePairs.append(
            other,
            await pairRow(
                other, OTHER_HEAD_PATH, 'other', 'PUT',
                stamp(6), 6,
            ),
        );
        const [a1, b1, c1, c2] = [id(), id(), id(), id()];
        const bodyRows: [string, string, string, string][] = [
            [a1, 'batch-a', 'PUT', '{"batch":"v"}'],
            [b1, 'batch-b', 'PUT', '{"batch":"x"}'],
            // Matches, then a DELETE head: not live.
            [c1, 'batch-c', 'PUT', '{"batch":"v"}'],
            [c2, 'batch-c', 'DELETE', ''],
        ];
        let k = 1;
        for (const [rowId, docName, method, body] of bodyRows) {
            await db.messagePairs.append(
                rowId,
                await bodyPairRow(
                    rowId, docName, method, stamp(k), k,
                    body, json,
                ),
            );
            k += 1;
        }
        const contains = { batch: 'v' };
        const batch = await db.messagePairs
            .getCollectionHeadPairsBatch([
                { path: HEAD_PATH },
                { path: BODY_INDEXED_PATH, contains },
                { path: OTHER_HEAD_PATH },
                { path: EMPTY_HEAD_PATH },
            ]);
        assertEquals(
            batch.map((entry) => entry.map((row) => row.id)),
            [[kept, revised2], [a1], [other], []],
        );
        assertEquals(batch, [
            await db.messagePairs
                .getCollectionHeadPairs(HEAD_PATH),
            await db.messagePairs
                .getCollectionHeadPairsContaining(
                    BODY_INDEXED_PATH, contains,
                ),
            await db.messagePairs
                .getCollectionHeadPairs(OTHER_HEAD_PATH),
            await db.messagePairs
                .getCollectionHeadPairs(EMPTY_HEAD_PATH),
        ]);
    });

    // The flows' current names reach the match through
    // their work-order joins, one head batch on each store.
    test(name + ': work-orders QUERY ranks by flow name',
    async () => {
        const { db, token } = await ready();
        const ids: string[] = [];
        for (const flowName of ['Aproval', 'Approval']) {
            const flowId = generateIdentifier();
            const flow = await handleRequest(db, req(
                'POST', FLOW_PREFIX, token,
                flowCreate(flowId, flowName),
            ));
            assertStrictEquals(flow.status, 201);
            await flow.body?.cancel();
            const id = generateIdentifier();
            const node = generateIdentifier();
            await seedCreatedWorkOrder(db, {
                organization: ORGANIZATION,
                id,
                fields: {
                    flow_graph: {
                        name: 'Frozen',
                        lockTimeout: DEFAULT_LOCK_TIMEOUT,
                        nodes: [],
                        edges: [],
                    },
                    position: 1,
                },
                flowId,
                births: [node, node],
                at: AT,
                token,
                claim: 'released',
            });
            ids.push(id);
        }
        const searched = await handleRequest(db, req(
            'QUERY', WORK_ORDER_PREFIX, token, { q: 'approval' },
        ));
        assertStrictEquals(searched.status, 200);
        assertEquals(
            (await partsOf<{ id: string }>(searched))
                .map((part) => part.body().toValue().id),
            [ids[1], ids[0]],
        );
    });

    // The join's names ride the body-indexed seat read and
    // the PII histories on each store.
    test(name + ': memberships QUERY matches by name',
    async () => {
        const { db, token } = await ready();
        const memberships = '/organizations/' + ORGANIZATION
            + '/memberships/';
        const ids: string[] = [];
        for (const personName of ['Kestral Moss', 'Kestrel Moss']) {
            const id = generateIdentifier();
            const seated = await handleRequest(db, req(
                'POST', memberships, token, {
                    id,
                    kind: 'human',
                    membership: { type: 'member', at: AT },
                    identity: {
                        title: 'Engineer',
                        department: 'Product',
                        strengths: [],
                        team_dimensions: {},
                    },
                    pii: {
                        name: personName,
                        email: id.toLowerCase() + '@example.com',
                        phone: '',
                        bio: '',
                    },
                },
            ));
            assertStrictEquals(seated.status, 201);
            await seated.body?.cancel();
            ids.push(membershipNameOf(ORGANIZATION, id));
        }
        const searched = await handleRequest(db, req(
            'QUERY', memberships, token, { q: 'kestrel' },
        ));
        assertStrictEquals(searched.status, 200);
        assertEquals(
            (await partsOf<{ id: string }>(searched))
                .map((part) => part.body().toValue().id),
            [ids[1], ids[0]],
        );
    });

    // Ideas, projects, and the seats' joined names, each
    // family read on each store, answer grouped by family.
    test(name + ': organization QUERY groups by family',
    async () => {
        const { db, token } = await ready();
        const root = '/organizations/' + ORGANIZATION;
        const member = generateIdentifier();
        const seated = await handleRequest(db, req(
            'POST', root + '/memberships/', token, {
                id: member,
                kind: 'human',
                membership: { type: 'member', at: AT },
                identity: {
                    title: 'Engineer',
                    department: 'Product',
                    strengths: [],
                    team_dimensions: {},
                },
                pii: {
                    name: 'Kestrel Moss',
                    email: 'moss@example.com',
                    phone: '',
                    bio: '',
                },
            },
        ));
        assertStrictEquals(seated.status, 201);
        await seated.body?.cancel();
        const project = generateIdentifier();
        const projected = await handleRequest(db, req(
            'PUT', root + '/projects/' + project, token, {
                title: 'Kestrel rollout',
                description: 'd',
                progress: 0,
                start_date: '2026-01-01',
                target_end_date: '2026-06-01',
                estimated_cost: 1000,
                actual_cost: 0,
                position: 1,
                state: 'submitted',
            },
        ));
        assertStrictEquals(projected.status, 201);
        await projected.body?.cancel();
        const idea = generateIdentifier();
        const ideated = await handleRequest(db, req(
            'PUT', IDEA_PREFIX + idea, token,
            ideaDocument('Kestrel plan'),
        ));
        assertStrictEquals(ideated.status, 201);
        await ideated.body?.cancel();
        const searched = await handleRequest(db, req(
            'QUERY', root, token, { q: 'kestrel' },
        ));
        assertStrictEquals(searched.status, 200);
        assertEquals(
            (await partsOf<{ id: string }>(searched))
                .map((part) => part.body().toValue().id),
            [idea, project, membershipNameOf(ORGANIZATION, member)],
        );
    });

    test(name + ': an empty head batch answers no'
    + ' entries', async () => {
        const { db } = await ready();
        assertEquals(
            await db.messagePairs.getCollectionHeadPairsBatch([]),
            [],
        );
    });

    test(name + ': each open is a fresh store', async () => {
        const { db: first } = await ready();
        const id = generateIdentifier();
        await first.messagePairs.append(
            id,
            await pairRow(
                id, FRESH_PATH, 'doc', 'PUT', stamp(1), 1,
            ),
        );
        assertStrictEquals(
            (await first.messagePairs.getHeadPair(
                FRESH_PATH, 'doc',
            ))?.id,
            id,
        );
        const { db: second } = await ready();
        assertStrictEquals(
            await second.messagePairs.getHeadPair(
                FRESH_PATH, 'doc',
            ),
            null,
        );
        assertEquals(
            await second.messagePairs
                .getCollectionHeadPairs(FRESH_PATH),
            [],
        );
    });

    test(name + ': a head batch refuses a containing'
    + ' entry with no body index', async () => {
        const { db } = await ready();
        await assertRejects(
            () => db.messagePairs.getCollectionHeadPairsBatch([
                { path: OTHER_HEAD_PATH },
                { path: HEAD_PATH, contains: { k: 'v' } },
            ]),
            Error,
            'no body index at ' + HEAD_PATH,
        );
    });

    test(name + ': head pair is the latest PUT or'
    + ' DELETE; POST and PATCH never displace it', async () => {
        const { db } = await ready();
        const put1 = generateIdentifier();
        const put2 = generateIdentifier();
        const post = generateIdentifier();
        const patch = generateIdentifier();
        const del = generateIdentifier();
        await db.messagePairs.append(
            put1,
            await pairRow(
                put1, HEAD_PATH, 'doc', 'PUT', stamp(1), 1,
            ),
        );
        assertStrictEquals(
            (await db.messagePairs.getHeadPair(HEAD_PATH, 'doc'))
                ?.id,
            put1,
        );
        await db.messagePairs.append(
            put2,
            await pairRow(
                put2, HEAD_PATH, 'doc', 'PUT', stamp(2), 2,
            ),
        );
        await db.messagePairs.append(
            post,
            await pairRow(
                post, HEAD_PATH, 'doc', 'POST', stamp(3), 3,
            ),
        );
        await db.messagePairs.append(
            patch,
            await pairRow(
                patch, HEAD_PATH, 'doc', 'PATCH', stamp(4), 4,
            ),
        );
        const afterOps = await db.messagePairs.getHeadPair(
            HEAD_PATH, 'doc',
        );
        assertStrictEquals(afterOps?.id, put2);
        assertStrictEquals(afterOps?.method, 'PUT');
        assertEquals(
            await db.messagePairs.getHead(HEAD_PATH, 'doc'),
            { id: put2, method: 'PUT' },
        );
        await db.messagePairs.append(
            del,
            await pairRow(
                del, HEAD_PATH, 'doc', 'DELETE', stamp(5), 5,
            ),
        );
        const afterDelete = await db.messagePairs.getHeadPair(
            HEAD_PATH, 'doc',
        );
        assertStrictEquals(afterDelete?.id, del);
        assertStrictEquals(afterDelete?.method, 'DELETE');
        assertStrictEquals(
            await messageStore(db).getDocumentHead(HEAD_PATH, 'doc'),
            null,
        );
        assertStrictEquals(
            await db.messagePairs.getHeadPair(HEAD_PATH, 'nothing'),
            null,
        );
        assertStrictEquals(
            await db.messagePairs.getHead(HEAD_PATH, 'nothing'),
            null,
        );
    });

    test(name + ': a second append of an id changes'
    + ' nothing and says so', async () => {
        const { db } = await ready();
        const id = generateIdentifier();
        const first = await pairRow(
            id, HEAD_PATH, 'once', 'PUT', stamp(1), 1,
        );
        // A different predecessor so only the primary
        // key conflicts. ON CONFLICT (id) does not
        // cover the succession index.
        const second = await pairRow(
            id, HEAD_PATH, 'once', 'PUT', stamp(2), 2,
            generateIdentifier(),
        );
        assertStrictEquals(
            await db.messagePairs.append(id, first), true,
        );
        assertStrictEquals(
            await db.messagePairs.append(id, second), false,
        );
        assertEquals(
            visiblePairOf(await db.messagePairs.getById(id)),
            visiblePairOf({ id, ...first }),
        );
    });

    test(name + ': padded stamps round-trip byte for'
    + ' byte', async () => {
        const { db } = await ready();
        const id = generateIdentifier();
        const row = await pairRow(
            id, HEAD_PATH, 'stamp', 'PUT',
            '2026-03-04T05:06:07.100000Z', 1,
        );
        await db.messagePairs.append(id, row);
        const stored = await db.messagePairs.getById(id);
        assertStrictEquals(
            stored.response_at,
            '2026-03-04T05:06:07.100000Z',
        );
    });

    test(name + ': a statement answers each row\'s'
        + ' envelope and its head\'s', async () => {
        const { db } = await ready();
        const requesterA = generateIdentifier();
        const requesterB = generateIdentifier();
        const requesterC = generateIdentifier();
        const firstId = generateIdentifier();
        const secondId = generateIdentifier();
        const thirdId = generateIdentifier();
        const now = '2026-10-01T00:00:00.000000Z';
        const genesis = await db.executeLedger(
            'in-order',
            [envelopeBind({
                id: firstId,
                operationId: generateIdentifier(),
                requesterIdentityId: requesterA,
                body: 'alpha',
                ifMatch: NIL_IDENTIFIER,
            })],
            now,
        );
        const opened = genesis[0]!;
        assertStrictEquals(opened.outcome, 'land');
        assertStrictEquals(opened.inserted, true);
        assertStrictEquals(
            opened.requesterIdentityId, requesterA,
        );
        assertStrictEquals(opened.headResponseAt, null);
        assertStrictEquals(
            opened.headRequesterIdentityId, null,
        );

        const first = await db.messagePairs.getHeadPair(
            ENVELOPE_PATH, ENVELOPE_NAME,
        );
        assert(first !== null);
        const followed = await db.executeLedger(
            'in-order',
            [envelopeBind({
                id: secondId,
                operationId: generateIdentifier(),
                requesterIdentityId: requesterB,
                body: 'beta',
                ifMatch: firstId,
            })],
            now,
        );
        const wrote = followed[0]!;
        assertStrictEquals(wrote.outcome, 'land');
        assertStrictEquals(wrote.inserted, true);
        assertStrictEquals(
            wrote.requesterIdentityId, requesterB,
        );
        assertStrictEquals(
            wrote.headResponseAt, first.response_at,
        );
        assertStrictEquals(
            wrote.headRequesterIdentityId, requesterA,
        );

        const second = await db.messagePairs.getHeadPair(
            ENVELOPE_PATH, ENVELOPE_NAME,
        );
        assert(second !== null);
        assertStrictEquals(second.id, secondId);
        const before = await messagePairsAt(
            db, ENVELOPE_PATH, ENVELOPE_NAME,
        );
        const matched = await db.executeLedger(
            'in-order',
            [envelopeBind({
                id: thirdId,
                operationId: generateIdentifier(),
                requesterIdentityId: requesterC,
                body: 'beta',
                ifMatch: secondId,
            })],
            now,
        );
        const skipped = matched[0]!;
        assertStrictEquals(skipped.outcome, 'matched');
        assertStrictEquals(skipped.inserted, false);
        assertStrictEquals(
            skipped.requesterIdentityId, requesterC,
        );
        assertStrictEquals(
            skipped.headResponseAt, second.response_at,
        );
        assertStrictEquals(
            skipped.headRequesterIdentityId, requesterB,
        );
        assertStrictEquals(
            await messagePairsAt(
                db, ENVELOPE_PATH, ENVELOPE_NAME,
            ),
            before,
        );
    });

    // An organization with no document cannot be held: the
    // hold refuses it by name, never silently holding
    // nothing. The seeded organization holds.
    test(name + ': holding an absent organization is'
    + ' refused', async () => {
        const { db } = await ready();
        const absent = generateIdentifier();
        await backedWrite(db).backend.transaction(
            'readwrite',
            async (tx) => {
                await tx.holdOrganization(ORGANIZATION);
                await assertRejects(
                    () => tx.holdOrganization(absent),
                    Error,
                    absent,
                );
            },
        );
    });

    // The writer's half of the hold: a roster statement for an
    // organization with no document is refused by name and
    // lands nothing. The same row seats the seeded one.
    test(name + ': a roster write for an absent'
    + ' organization is refused', async () => {
        const { db } = await ready();
        const identity = generateIdentifier();
        const absent = generateIdentifier();
        const now = '2026-10-01T00:00:00.000000Z';
        const seatOf = (organization: string): StatementBind =>
            bindAt(
                MEMBERSHIPS_PATH,
                membershipNameOf(organization, identity),
                {
                    id: generateIdentifier(),
                    operationId: generateIdentifier(),
                    requesterIdentityId: identity,
                    body: 'seat',
                    ifMatch: NIL_IDENTIFIER,
                },
            );
        const seated = await db.executeLedger(
            'in-order', [seatOf(ORGANIZATION)], now,
        );
        assertStrictEquals(seated[0]!.outcome, 'land');
        await assertRejects(
            () => db.executeLedger(
                'in-order', [seatOf(absent)], now,
            ),
            Error,
            absent,
        );
        assertStrictEquals(
            await db.messagePairs.getHeadPair(
                MEMBERSHIPS_PATH,
                membershipNameOf(absent, identity),
            ),
            null,
        );
    });
}
