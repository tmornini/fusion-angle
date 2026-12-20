import {
    assert,
    assertEquals,
    assertMatch,
    assertNotMatch,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import {
    VISIBLE_PAIR_COLUMNS,
    type CollectionHeadRead,
    type VisiblePair,
} from '../api/db.ts';
import { BODY_INDEXED_PATH } from '../api/schema-postgres.ts';
import { handleRequest } from '../api/api.ts';
import { postIdentityCredentialDocumentOp } from '../api/routes.ts';
import {
    formSeedCredentialMessagePairs,
    identityCredentialSeedBody,
} from '../api/mock-data/seed-message-pairs.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { basicAuthorization } from '../api/authentication.ts';
import { postMockDataLoad } from '../api/mock-data.ts';
import {
    attemptFor,
    membershipProfilePathOf,
    ownWireOf,
    PII_DOCUMENT_NAME,
    PROFILE_DOCUMENT_NAME,
    runWrite,
    writeAnswerOf,
    type MessagePair,
} from '../api/message-pair.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import { setPasswordHasher } from '../shared/password-hash.ts';
import { verifierOf } from '../shared/http-message/credentials.ts';
import { scryptHash } from '../server/scrypt-hash.ts';
import {
    DEFAULT_LOCK_TIMEOUT,
    SYSTEM_MEMBER_ID,
} from '../shared/types.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { Octets } from '../shared/http-message/octets.ts';
import { ledgerFields } from './ledger-row.ts';
import { ownerPairsOf } from './fixtures/owner-pairs.ts';
import {
    apiRequest,
    pairIdOf,
    presentedFields,
    refreshTokenFromSetCookie,
    storedMessageBodyText,
} from './http-fixtures.ts';
import { DEV_TOKEN, organizationToken } from './token-fixtures.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { testHashPassword } from './mock-seed.ts';
import {
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import {
    createArchiveDeltaOf,
    createArchiveGraph,
} from './fixtures/create-archive-graph.ts';

// The memory backend answers what the api role may read
// (spec decision 2): every read, through the store and
// through a backend read, carries the twelve visible
// fields and no more.

const ID = 'MemFenceMemFenceMemFeQ';
const NAME = 'MemFenceNameMemFenceNQ';
const TOKEN_LINE = 'authorization: Bearer t0k3n\r\n';
const BODY = { state: 'open' };
const VISIBLE = [...VISIBLE_PAIR_COLUMNS].sort();

function jsonResponse(body: Record<string, unknown>): string {
    const text = JSON.stringify(body);
    return 'HTTP/1.1 200 OK\r\n'
        + 'content-type: application/json\r\n'
        + 'content-length: ' + String(text.length)
        + '\r\n\r\n'
        + text;
}

// One landed PUT whose request carries a bearer line.
async function landed(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await db.messagePairs.append(ID, await ledgerFields({
        id: ID,
        path: BODY_INDEXED_PATH,
        name: NAME,
        requester_identity_id: 'XXZruirZyAOoRpNxaDnpSA',
        method: 'PUT',
        response_at: '2026-01-01T00:00:00.000001Z',
        request: 'PUT ' + BODY_INDEXED_PATH + NAME
            + ' HTTP/1.1\r\n\r\n',
        request_secrets: TOKEN_LINE,
        response: jsonResponse(BODY),
        operation_id: '0123456789ABCDEFGHIJKw',
    }));
    return db;
}

type Reads = {
    getById(id: string): Promise<VisiblePair | null>;
    getAll(): Promise<VisiblePair[]>;
    getCollectionPairs(path: string): Promise<VisiblePair[]>;
    getDocumentHistory(
        path: string,
        name: string,
    ): Promise<VisiblePair[]>;
    getHeadPair(
        path: string,
        name: string,
    ): Promise<VisiblePair | null>;
    getCollectionHeadPairs(path: string): Promise<VisiblePair[]>;
    getCollectionHeadPairsContaining(
        path: string,
        contains: Readonly<Record<string, string>>,
    ): Promise<VisiblePair[]>;
    getCollectionHeadPairsBatch(
        reads: readonly CollectionHeadRead[],
    ): Promise<VisiblePair[][]>;
};

function one(row: VisiblePair | null): VisiblePair[] {
    return row === null ? [] : [row];
}

const READS: readonly [
    string,
    (reads: Reads) => Promise<VisiblePair[]>,
][] = [
    ['getById', async (r) => one(await r.getById(ID))],
    ['getAll', (r) => r.getAll()],
    [
        'getCollectionPairs',
        (r) => r.getCollectionPairs(BODY_INDEXED_PATH),
    ],
    [
        'getDocumentHistory',
        (r) => r.getDocumentHistory(BODY_INDEXED_PATH, NAME),
    ],
    [
        'getHeadPair',
        async (r) => one(
            await r.getHeadPair(BODY_INDEXED_PATH, NAME),
        ),
    ],
    [
        'getCollectionHeadPairs',
        (r) => r.getCollectionHeadPairs(BODY_INDEXED_PATH),
    ],
    [
        'getCollectionHeadPairsContaining',
        (r) => r.getCollectionHeadPairsContaining(
            BODY_INDEXED_PATH, BODY,
        ),
    ],
    [
        'getCollectionHeadPairsBatch',
        async (r) => (await r.getCollectionHeadPairsBatch([
            { path: BODY_INDEXED_PATH },
            { path: BODY_INDEXED_PATH, contains: BODY },
        ])).flat(),
    ],
];

function assertVisible(rows: readonly VisiblePair[]): void {
    assertStrictEquals(
        rows.some((row) => row.id === ID), true,
    );
    for (const row of rows) {
        assertEquals(Object.keys(row).sort(), VISIBLE);
    }
}

for (const [name, read] of READS) {
    Deno.test(
        'the store ' + name + ' answers the twelve fields',
        async () => {
            const db = await landed();
            assertVisible(await read(db.messagePairs));
        },
    );
    Deno.test(
        'a backend read ' + name + ' answers the twelve fields',
        async () => {
            const db = await landed();
            assertVisible(
                await db.backend.read((tx) => read(tx)),
            );
        },
    );
}

Deno.test(
    'the owner still reads the bearer line',
    async () => {
        const db = await landed();
        const owned = (await ownerPairsOf(db)).filter(
            (row) => row.id === ID,
        );
        assertStrictEquals(owned.length, 1);
        assertStrictEquals(
            owned[0]!.request_secrets, TOKEN_LINE,
        );
    },
);

// Spec decision 4, as memory applies it: a pii pair under
// /identities/ with a later pii DELETE at its path is
// hidden from every product read. The latest DELETE and
// any PUT after it stay visible; the owner sees all.

// The caller's own slot. The fence admits self.
const SELF = 'XXZruirZyAOoRpNxaDnpSA';
const PII_PATH = '/identities/' + SELF + '/';
const PII_URL = PII_PATH + 'pii';

// The slot starts empty, and an empty slot takes only an
// empty address (the address freeze): each PUT keeps the ''
// it read.
function piiOf(name: string) {
    return { name, email: '', phone: '', bio: '' };
}

async function seeded(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return db;
}

async function putPii(
    db: MemoryDbAdapter,
    name: string,
    headers?: Readonly<Record<string, string>>,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'PUT',
        path: PII_URL,
        token: DEV_TOKEN,
        body: piiOf(name),
        ...(headers !== undefined ? { headers } : {}),
    }));
}

async function deletePii(db: MemoryDbAdapter): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'DELETE', path: PII_URL, token: DEV_TOKEN,
    }));
}

async function piiMethods(db: MemoryDbAdapter): Promise<string[]> {
    return (await db.messagePairs.getDocumentHistory(
        PII_PATH, 'pii',
    )).map((pair) => pair.method);
}

async function ownedPii(db: MemoryDbAdapter) {
    return (await ownerPairsOf(db)).filter(
        (pair) => pair.path === PII_PATH && pair.name === 'pii',
    );
}

Deno.test(
    'a pii history shows the latest DELETE and later PUTs',
    async () => {
        const db = await seeded();
        assertStrictEquals((await putPii(db, 'One')).status, 201);
        assertStrictEquals((await putPii(db, 'Two')).status, 200);
        assertStrictEquals((await deletePii(db)).status, 204);
        assertStrictEquals(
            (await putPii(db, 'Three')).status, 201,
        );
        assertEquals(await piiMethods(db), ['DELETE', 'PUT']);
        assertEquals(
            (await ownedPii(db)).map((pair) => pair.method),
            ['PUT', 'PUT', 'DELETE', 'PUT'],
        );
    },
);

Deno.test(
    'deleted pii leaves the DELETE as its history and head',
    async () => {
        const db = await seeded();
        assertStrictEquals((await putPii(db, 'One')).status, 201);
        const erase = await deletePii(db);
        assertStrictEquals(erase.status, 204);
        assertEquals(await piiMethods(db), ['DELETE']);
        const head = await db.messagePairs.getHeadPair(
            PII_PATH, 'pii',
        );
        assertStrictEquals(head?.id, pairIdOf(erase));
        assertStrictEquals(head?.method, 'DELETE');
    },
);

Deno.test(
    'another family keeps its history past a DELETE',
    async () => {
        const db = await seeded();
        const token = await organizationToken();
        const flows = '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/';
        const flowId = generateIdentifier();
        const at = '2026-01-01T00:00:00.000000Z';
        const created = await handleRequest(db, apiRequest({
            method: 'POST',
            path: flows,
            token,
            body: {
                id: flowId,
                flow: {
                    name: 'Fenced Flow',
                    is_locked: false,
                    is_auto_layout: false,
                    is_auto_fit: false,
                    lock_timeout: DEFAULT_LOCK_TIMEOUT,
                },
                projectFlowId: generateIdentifier(),
                projectFlow: {
                    project_id: 'qfhFObbtDfxUZwEGxySBoQ',
                    flow_id: flowId,
                    at,
                },
                initialState: 'active',
                initialStateEventId: generateIdentifier(),
                initialStateAt: at,
                graphDelta: createArchiveDeltaOf(
                    createArchiveGraph(), flowId, at,
                ),
            },
        }));
        await created.body?.cancel();
        const head = await handleRequest(db, apiRequest({
            method: 'GET', path: flows + flowId, token,
        }));
        await head.body?.cancel();
        const tags = flows + flowId + '/tags/';
        const tagId = generateIdentifier();
        const put = await handleRequest(db, apiRequest({
            method: 'PUT',
            path: tags + tagId,
            token,
            body: { flow_response_id: pairIdOf(head) },
        }));
        assertStrictEquals(put.status, 201);
        const del = await handleRequest(db, apiRequest({
            method: 'DELETE', path: tags + tagId, token,
        }));
        assertStrictEquals(del.status, 204);
        const history = await db.messagePairs.getDocumentHistory(
            tags, tagId,
        );
        assertEquals(
            history.map((pair) => pair.id),
            [pairIdOf(put), pairIdOf(del)],
        );
    },
);

Deno.test(
    'an If-Match naming deleted pii is 412 and lands nothing',
    async () => {
        const db = await seeded();
        const first = await putPii(db, 'One');
        assertStrictEquals(first.status, 201);
        const etag = first.headers.get('ETag');
        assertStrictEquals(typeof etag, 'string');
        assertStrictEquals((await deletePii(db)).status, 204);
        const before = (await ownerPairsOf(db)).length;
        const stale = await putPii(db, 'Two', {
            'If-Match': etag!,
        });
        assertStrictEquals(stale.status, 412);
        await stale.body?.cancel();
        assertStrictEquals(
            (await ownerPairsOf(db)).length, before,
        );
    },
);

Deno.test(
    'a blind pii PUT after erasure supersedes the DELETE',
    async () => {
        const db = await seeded();
        assertStrictEquals((await putPii(db, 'One')).status, 201);
        const erase = await deletePii(db);
        assertStrictEquals(erase.status, 204);
        const blind = await putPii(db, 'Two');
        assertStrictEquals(blind.status, 201);
        const landed = await db.messagePairs.getById(
            pairIdOf(blind)!,
        );
        assertStrictEquals(landed.supersedes, pairIdOf(erase));
    },
);

// Each condition of the rule alone: a later pii DELETE at
// the same path hides neither a pii pair outside
// /identities/ nor another name's pair inside it.

async function appendPair(
    db: MemoryDbAdapter,
    fields: {
        readonly path: string;
        readonly name: string;
        readonly method: 'PUT' | 'DELETE';
        readonly at: string;
        readonly supersedes?: string;
    },
): Promise<string> {
    const id = generateIdentifier();
    await db.messagePairs.append(id, await ledgerFields({
        id,
        path: fields.path,
        name: fields.name,
        ...(fields.supersedes !== undefined
            ? { supersedes: fields.supersedes }
            : {}),
        requester_identity_id: SELF,
        method: fields.method,
        response_at: fields.at,
        request: fields.method + ' ' + fields.path + fields.name
            + ' HTTP/1.1\r\n\r\n',
        response: fields.method === 'PUT'
            ? jsonResponse({ name: 'One' })
            : 'HTTP/1.1 204 No Content\r\n\r\n',
        operation_id: generateIdentifier(),
    }));
    return id;
}

// A pii PUT and the pii DELETE after it, at `path`.
async function erasedPiiAt(
    db: MemoryDbAdapter,
    path: string,
): Promise<void> {
    const put = await appendPair(db, {
        path, name: 'pii', method: 'PUT',
        at: '2026-01-01T00:00:00.000002Z',
    });
    await appendPair(db, {
        path, name: 'pii', method: 'DELETE',
        at: '2026-01-01T00:00:00.000003Z', supersedes: put,
    });
}

Deno.test(
    'a pii pair outside /identities/ outlives its DELETE',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        const path = '/profiles/' + SELF + '/';
        await erasedPiiAt(db, path);
        assertEquals(
            (await db.messagePairs.getDocumentHistory(path, 'pii'))
                .map((pair) => pair.method),
            ['PUT', 'DELETE'],
        );
    },
);

Deno.test(
    'another name under /identities/ outlives a pii DELETE',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        await appendPair(db, {
            path: PII_PATH, name: 'avatar', method: 'PUT',
            at: '2026-01-01T00:00:00.000001Z',
        });
        await erasedPiiAt(db, PII_PATH);
        assertEquals(
            (await db.messagePairs.getCollectionPairs(PII_PATH))
                .map((pair) => [pair.name, pair.method]),
            [['avatar', 'PUT'], ['pii', 'DELETE']],
        );
    },
);

// Spec decision 7, as memory applies it: a profile pair
// under /invitations/ with a later profile DELETE at its
// path is hidden from every product read, as removed pii
// is. The transitions stored at that path stay.

const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const PROFILE_PATH = membershipProfilePathOf(
    membershipNameOf(STARK, SELF),
);
const PROFILE_URL = '/organizations/' + STARK + '/invitations/'
    + membershipNameOf(STARK, SELF) + '/profile';
const CREATE = { 'If-None-Match': '*' };

function profileBody(title: string) {
    return {
        title,
        department: 'Product',
        strengths: ['Strategic Planning'],
    };
}

async function putProfile(
    db: MemoryDbAdapter,
    title: string,
    headers: Readonly<Record<string, string>>,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'PUT',
        path: PROFILE_URL,
        token: await organizationToken(),
        body: profileBody(title),
        headers,
    }));
}

async function deleteProfile(db: MemoryDbAdapter): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'DELETE',
        path: PROFILE_URL,
        token: await organizationToken(),
    }));
}

function etagOf(response: Response): string {
    const etag = response.headers.get('ETag');
    assert(etag !== null, 'the PUT answered no ETag');
    return etag;
}

async function ownedProfile(db: MemoryDbAdapter) {
    return (await ownerPairsOf(db)).filter(
        (pair) => pair.path === PROFILE_PATH
            && pair.name === PROFILE_DOCUMENT_NAME,
    );
}

Deno.test(
    'a profile history shows the latest DELETE and later PUTs',
    async () => {
        const db = await seeded();
        const one = await putProfile(db, 'One', CREATE);
        assertStrictEquals(one.status, 201);
        const two = await putProfile(db, 'Two', {
            'If-Match': etagOf(one),
        });
        assertStrictEquals(two.status, 200);
        assertStrictEquals((await deleteProfile(db)).status, 204);
        assertStrictEquals(
            (await putProfile(db, 'Three', CREATE)).status, 201,
        );
        assertEquals(
            (await db.messagePairs.getDocumentHistory(
                PROFILE_PATH, PROFILE_DOCUMENT_NAME,
            )).map((pair) => pair.method),
            ['DELETE', 'PUT'],
        );
        assertEquals(
            (await ownedProfile(db)).map((pair) => pair.method),
            ['PUT', 'PUT', 'DELETE', 'PUT'],
        );
    },
);

Deno.test(
    'an If-Match naming a removed profile is 412 and lands nothing',
    async () => {
        const db = await seeded();
        const first = await putProfile(db, 'One', CREATE);
        assertStrictEquals(first.status, 201);
        const etag = etagOf(first);
        assertStrictEquals((await deleteProfile(db)).status, 204);
        const before = (await ownerPairsOf(db)).length;
        const stale = await putProfile(db, 'Two', {
            'If-Match': etag,
        });
        assertStrictEquals(stale.status, 412);
        await stale.body?.cancel();
        assertStrictEquals(
            (await ownerPairsOf(db)).length, before,
        );
    },
);

// A profile PUT and the profile DELETE after it, at `path`.
async function erasedProfileAt(
    db: MemoryDbAdapter,
    path: string,
): Promise<void> {
    const put = await appendPair(db, {
        path, name: PROFILE_DOCUMENT_NAME, method: 'PUT',
        at: '2026-01-01T00:00:00.000004Z',
    });
    await appendPair(db, {
        path, name: PROFILE_DOCUMENT_NAME, method: 'DELETE',
        at: '2026-01-01T00:00:00.000005Z', supersedes: put,
    });
}

// The pairs at the profile's path other than the profile,
// as the product reads them: what its DELETE leaves alone.
async function besideProfile(
    db: MemoryDbAdapter,
): Promise<string[][]> {
    return (await db.messagePairs.getCollectionPairs(PROFILE_PATH))
        .filter((pair) => pair.name !== PROFILE_DOCUMENT_NAME)
        .map((pair) => [pair.name, pair.method]);
}

Deno.test(
    'a profile DELETE hides no transition pair at its path',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        await appendPair(db, {
            path: PROFILE_PATH, name: 'accepted', method: 'PUT',
            at: '2026-01-01T00:00:00.000001Z',
        });
        await appendPair(db, {
            path: PROFILE_PATH, name: 'removed', method: 'PUT',
            at: '2026-01-01T00:00:00.000002Z',
        });
        await erasedProfileAt(db, PROFILE_PATH);
        assertEquals(await besideProfile(db), [
            ['accepted', 'PUT'],
            ['removed', 'PUT'],
        ]);
    },
);

Deno.test(
    'a profile pair outside /invitations/ outlives its DELETE',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        await erasedProfileAt(db, PII_PATH);
        assertEquals(
            (await db.messagePairs.getDocumentHistory(
                PII_PATH, PROFILE_DOCUMENT_NAME,
            )).map((pair) => pair.method),
            ['PUT', 'DELETE'],
        );
    },
);

// The other name has a DELETE of its own, so a rule that
// joined the DELETE on its name but skipped the name
// condition would hide that name's PUT.
Deno.test(
    'another name under /invitations/ outlives a profile DELETE',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        const put = await appendPair(db, {
            path: PROFILE_PATH, name: 'avatar', method: 'PUT',
            at: '2026-01-01T00:00:00.000001Z',
        });
        await appendPair(db, {
            path: PROFILE_PATH, name: 'avatar', method: 'DELETE',
            at: '2026-01-01T00:00:00.000002Z', supersedes: put,
        });
        await erasedProfileAt(db, PROFILE_PATH);
        assertEquals(await besideProfile(db), [
            ['avatar', 'PUT'],
            ['avatar', 'DELETE'],
        ]);
    },
);

// The member PII's case of the rule, as memory applies it: a
// seat's member PII, stored beside its profile at the seat's
// path, is hidden once a later member PII DELETE lands there.
// The profile, the transitions at that path, and another
// seat's member PII stay.

const MEMBER_PII_URL = '/organizations/' + STARK + '/invitations/'
    + membershipNameOf(STARK, SELF) + '/' + PII_DOCUMENT_NAME;
// Seated at Stark beside the token's identity.
const NEIGHBOR = 'MemFenceSeatMemFenceSQ';
const NEIGHBOR_PATH = membershipProfilePathOf(
    membershipNameOf(STARK, NEIGHBOR),
);

function memberPiiOf(name: string) {
    return { name, email: '', phone: '', bio: '' };
}

async function putMemberPii(
    db: MemoryDbAdapter,
    url: string,
    name: string,
    headers: Readonly<Record<string, string>>,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'PUT',
        path: url,
        token: await organizationToken(),
        body: memberPiiOf(name),
        headers,
    }));
}

async function deleteMemberPii(
    db: MemoryDbAdapter,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'DELETE',
        path: MEMBER_PII_URL,
        token: await organizationToken(),
    }));
}

async function ownedMemberPii(db: MemoryDbAdapter) {
    return (await ownerPairsOf(db)).filter(
        (pair) => pair.path === PROFILE_PATH
            && pair.name === PII_DOCUMENT_NAME,
    );
}

Deno.test(
    'member PII: api sees the DELETE and the PUT after it',
    async () => {
        const db = await seeded();
        const first = await putMemberPii(
            db, MEMBER_PII_URL, 'One', CREATE,
        );
        assertStrictEquals(first.status, 201);
        const erase = await deleteMemberPii(db);
        assertStrictEquals(erase.status, 204);
        const last = await putMemberPii(
            db, MEMBER_PII_URL, 'Two', CREATE,
        );
        assertStrictEquals(last.status, 201);
        assertEquals(
            (await db.messagePairs.getDocumentHistory(
                PROFILE_PATH, PII_DOCUMENT_NAME,
            )).map((pair) => pair.id),
            [pairIdOf(erase), pairIdOf(last)],
        );
        assertEquals(
            (await ownedMemberPii(db)).map((pair) => pair.id),
            [pairIdOf(first), pairIdOf(erase), pairIdOf(last)],
        );
    },
);

Deno.test(
    'member PII: a second removal hides the first and what lay'
        + ' between',
    async () => {
        const db = await seeded();
        const landed: Response[] = [];
        landed.push(await putMemberPii(
            db, MEMBER_PII_URL, 'One', CREATE,
        ));
        landed.push(await deleteMemberPii(db));
        landed.push(await putMemberPii(
            db, MEMBER_PII_URL, 'Two', CREATE,
        ));
        landed.push(await deleteMemberPii(db));
        landed.push(await putMemberPii(
            db, MEMBER_PII_URL, 'Three', CREATE,
        ));
        assertEquals(
            landed.map((response) => response.status),
            [201, 204, 201, 204, 201],
        );
        assertEquals(
            (await db.messagePairs.getDocumentHistory(
                PROFILE_PATH, PII_DOCUMENT_NAME,
            )).map((pair) => pair.id),
            [pairIdOf(landed[3]!), pairIdOf(landed[4]!)],
        );
        assertEquals(
            (await ownedMemberPii(db)).map((pair) => pair.id),
            landed.map((response) => pairIdOf(response)),
        );
    },
);

// This pin guards the statement's head check, which the fence
// does not decide: it stays green under any fence.
Deno.test(
    'member PII: an If-Match naming a hidden member PII answers 412',
    async () => {
        const db = await seeded();
        const first = await putMemberPii(
            db, MEMBER_PII_URL, 'One', CREATE,
        );
        assertStrictEquals(first.status, 201);
        assertStrictEquals((await deleteMemberPii(db)).status, 204);
        assertStrictEquals((await putMemberPii(
            db, MEMBER_PII_URL, 'Two', CREATE,
        )).status, 201);
        const before = (await ownerPairsOf(db)).length;
        const stale = await putMemberPii(db, MEMBER_PII_URL, 'Three', {
            'If-Match': etagOf(first),
        });
        assertStrictEquals(stale.status, 412);
        await stale.body?.cancel();
        assertStrictEquals(
            (await ownerPairsOf(db)).length, before,
        );
    },
);

Deno.test(
    'member PII: the profile and the transitions at its path stay',
    async () => {
        const db = await seeded();
        await appendPair(db, {
            path: PROFILE_PATH, name: 'accepted', method: 'PUT',
            at: '2026-01-01T00:00:00.000001Z',
        });
        await appendPair(db, {
            path: PROFILE_PATH, name: 'removed', method: 'PUT',
            at: '2026-01-01T00:00:00.000002Z',
        });
        const profile = await putProfile(db, 'One', CREATE);
        assertStrictEquals(profile.status, 201);
        assertStrictEquals((await putMemberPii(
            db, MEMBER_PII_URL, 'One', CREATE,
        )).status, 201);
        assertStrictEquals((await deleteMemberPii(db)).status, 204);
        assertEquals(
            (await db.messagePairs.getCollectionPairs(PROFILE_PATH))
                .filter((pair) => pair.name !== PII_DOCUMENT_NAME)
                .map((pair) => [pair.name, pair.method]),
            [
                ['accepted', 'PUT'],
                ['removed', 'PUT'],
                [PROFILE_DOCUMENT_NAME, 'PUT'],
            ],
        );
        assertStrictEquals(
            (await db.messagePairs.getHeadPair(
                PROFILE_PATH, PROFILE_DOCUMENT_NAME,
            ))?.id,
            pairIdOf(profile),
        );
    },
);

Deno.test(
    'member PII: another seat\'s member PII stays',
    async () => {
        const db = await seeded();
        await seedSeat(db, STARK, NEIGHBOR, 'member');
        const neighbor = await putMemberPii(
            db,
            '/organizations/' + STARK + '/invitations/'
                + membershipNameOf(STARK, NEIGHBOR) + '/'
                + PII_DOCUMENT_NAME,
            'Neighbor',
            CREATE,
        );
        assertStrictEquals(neighbor.status, 201);
        assertStrictEquals((await putMemberPii(
            db, MEMBER_PII_URL, 'One', CREATE,
        )).status, 201);
        assertStrictEquals((await deleteMemberPii(db)).status, 204);
        assertEquals(
            (await db.messagePairs.getDocumentHistory(
                NEIGHBOR_PATH, PII_DOCUMENT_NAME,
            )).map((pair) => pair.id),
            [pairIdOf(neighbor)],
        );
    },
);

// Spec decision 6, as memory reads it: a credential's live
// secrets are the response secrets of the head PUT at
// (path, name), and only under a credentials path.

const SELF_CREDENTIALS_PATH = '/identities/' + SELF + '/credentials/';
const CREDENTIAL = 'CredFenceCredFenceCreQ';
const ERASER = 'CredFenceEraseFenceErQ';
const VERIFIER_LINE = 'authentication-info: secret="'
    + '$scrypt$ln=17,r=8,p=1$c2FsdA$aGFzaA"\r\n';

async function credentialPut(
    db: MemoryDbAdapter,
    path: string,
): Promise<void> {
    await db.messagePairs.append(CREDENTIAL, await ledgerFields({
        id: CREDENTIAL,
        path,
        name: CREDENTIAL,
        requester_identity_id: SELF,
        method: 'PUT',
        response_at: '2026-01-01T00:00:00.000001Z',
        request: 'PUT ' + path + CREDENTIAL
            + ' HTTP/1.1\r\n\r\n',
        response: jsonResponse({ kind: 'password' }),
        response_secrets: VERIFIER_LINE,
        operation_id: '0123456789ABCDEFGHIJKw',
    }));
}

async function credentialDelete(db: MemoryDbAdapter): Promise<void> {
    await db.messagePairs.append(ERASER, await ledgerFields({
        id: ERASER,
        path: SELF_CREDENTIALS_PATH,
        name: CREDENTIAL,
        supersedes: CREDENTIAL,
        requester_identity_id: SELF,
        method: 'DELETE',
        response_at: '2026-01-01T00:00:00.000002Z',
        request: 'DELETE ' + SELF_CREDENTIALS_PATH + CREDENTIAL
            + ' HTTP/1.1\r\n\r\n',
        response: 'HTTP/1.1 204 No Content\r\n\r\n',
        operation_id: '0123456789ABCDEFGHIJKA',
    }));
}

async function credentialDb(path: string): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await credentialPut(db, path);
    return db;
}

Deno.test(
    'a credential head PUT answers its response secrets',
    async () => {
        const db = await credentialDb(SELF_CREDENTIALS_PATH);
        assertEquals(
            await db.messagePairs.getCredentialSecrets(
                SELF_CREDENTIALS_PATH, CREDENTIAL,
            ),
            Octets.fromLatin1(VERIFIER_LINE).asBytes(),
        );
    },
);

Deno.test(
    'a backend read answers a credential\'s secrets',
    async () => {
        const db = await credentialDb(SELF_CREDENTIALS_PATH);
        assertEquals(
            await db.backend.read((tx) => tx.getCredentialSecrets(
                SELF_CREDENTIALS_PATH, CREDENTIAL,
            )),
            Octets.fromLatin1(VERIFIER_LINE).asBytes(),
        );
    },
);

Deno.test(
    'the same pair outside a credentials path answers null',
    async () => {
        const db = await credentialDb('/flows/');
        assertStrictEquals(
            await db.messagePairs.getCredentialSecrets(
                '/flows/', CREDENTIAL,
            ),
            null,
        );
    },
);

Deno.test(
    'a credential whose head is a DELETE answers null',
    async () => {
        const db = await credentialDb(SELF_CREDENTIALS_PATH);
        await credentialDelete(db);
        assertStrictEquals(
            await db.messagePairs.getCredentialSecrets(
                SELF_CREDENTIALS_PATH, CREDENTIAL,
            ),
            null,
        );
    },
);

// A later PUT supersedes the credential: only its secrets
// are live, never the superseded PUT's.
const SUCCESSOR = 'CredFenceNextFenceNexQ';
const SUCCESSOR_LINE = 'authentication-info: secret="'
    + '$scrypt$ln=17,r=8,p=1$bmV4dA$bmV4dA"\r\n';

Deno.test(
    'a superseded credential PUT answers none of its secrets',
    async () => {
        const db = await credentialDb(SELF_CREDENTIALS_PATH);
        await db.messagePairs.append(SUCCESSOR, await ledgerFields({
            id: SUCCESSOR,
            path: SELF_CREDENTIALS_PATH,
            name: CREDENTIAL,
            supersedes: CREDENTIAL,
            requester_identity_id: SELF,
            method: 'PUT',
            response_at: '2026-01-01T00:00:00.000002Z',
            request: 'PUT ' + SELF_CREDENTIALS_PATH + CREDENTIAL
                + ' HTTP/1.1\r\n\r\n',
            response: jsonResponse({ kind: 'password' }),
            response_secrets: SUCCESSOR_LINE,
            operation_id: '0123456789ABCDEFGHIJKg',
        }));
        assertEquals(
            await db.messagePairs.getCredentialSecrets(
                SELF_CREDENTIALS_PATH, CREDENTIAL,
            ),
            Octets.fromLatin1(SUCCESSOR_LINE).asBytes(),
        );
    },
);

Deno.test(
    'an absent credential answers null',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        assertStrictEquals(
            await db.messagePairs.getCredentialSecrets(
                SELF_CREDENTIALS_PATH, CREDENTIAL,
            ),
            null,
        );
    },
);

// Spec decision 6: every credential pair the server forms
// carries its verifier as a response secrets line.

const CREDENTIALS_PATH = /^\/identities\/[^/]+\/credentials\/$/;
const DEMO_EMAIL = 'demo@example.com';
const DEMO_PASSWORD = 's3cret';
const DEMO_CREDENTIAL = 'WeXjAaAxGSpLpamfEuvcww';
const PKCE_VERIFIER = 'pkce-verifier-ledger-fence';

function assertScryptVerifier(
    row: { response_secrets: string },
): void {
    const verifier = verifierOf(
        Octets.fromLatin1(row.response_secrets).asBytes(),
    );
    assert(verifier !== null, 'the row holds no verifier line');
    assertMatch(verifier, /^\$scrypt\$/);
}

async function credentialRows(db: MemoryDbAdapter) {
    return (await ownerPairsOf(db)).filter((row) =>
        CREDENTIALS_PATH.test(row.path) && row.method === 'PUT');
}

// One person, DEMO_EMAIL, holding a PBKDF2 password.
async function pbkdf2Db(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedPersonIdentity(db, SELF, {
        name: 'Demo', email: DEMO_EMAIL,
        phone: '555-0100', bio: 'demo user',
    });
    const phc = await testHashPassword(DEMO_PASSWORD);
    await seedIdentityCredential(db, SELF, DEMO_CREDENTIAL, {
        identity_id: SELF, kind: 'password', status: 'set',
        at: '2026-06-03T00:00:00.000000Z',
    }, phc);
    return db;
}

async function signIn(
    db: MemoryDbAdapter,
    password: string,
): Promise<Response> {
    const challenge = bytesToBase64Url(
        await sha256Bytes(PKCE_VERIFIER),
    );
    return handleRequest(db, apiRequest({
        method: 'POST',
        path: '/authentication/authorize',
        headers: {
            authorization: basicAuthorization(DEMO_EMAIL, password),
        },
        body: {
            method: 'password',
            client_id: 'web',
            code_challenge: challenge,
            code_challenge_method: 'S256',
        },
    }));
}

// Sign in once with scrypt as the hasher, so the PBKDF2
// credential rehashes; answers the served response.
async function rehashSignIn(db: MemoryDbAdapter): Promise<Response> {
    setPasswordHasher(scryptHash);
    try {
        return await signIn(db, DEMO_PASSWORD);
    } finally {
        setPasswordHasher(testHashPassword);
    }
}

Deno.test(
    'each seeded password credential stores a scrypt verifier',
    async () => {
        const db = memoryDbAdapter();
        const seeded = await postMockDataLoad(db, {
            hashPassword: scryptHash,
        });
        const rows = await credentialRows(db);
        assertStrictEquals(
            rows.length, seeded.identities.length,
        );
        for (const row of rows) assertScryptVerifier(row);
    },
);

Deno.test(
    'a sign-in rehash stores its scrypt verifier as a line',
    async () => {
        const db = await pbkdf2Db();
        const res = await rehashSignIn(db);
        assertStrictEquals(res.status, 200);
        await res.body?.cancel();
        const rehashed = (await credentialRows(db)).filter(
            (row) => row.name !== DEMO_CREDENTIAL,
        );
        assertStrictEquals(rehashed.length, 1);
        assertScryptVerifier(rehashed[0]!);
    },
);

// Spec decision 6: no served answer carries a verifier, and
// the code and refresh token documents hold no secret.

// Every header line and the body of a served response.
async function servedText(response: Response): Promise<string> {
    let text = '';
    for (const [name, value] of response.headers) {
        text += name + ': ' + value + '\r\n';
    }
    return text + '\r\n' + await response.text();
}

function storedBody(row: { response: string }): Record<string, unknown> {
    return JSON.parse(storedMessageBodyText(row.response)) as
        Record<string, unknown>;
}

Deno.test(
    'a rehashing sign-in serves no verifier',
    async () => {
        const db = await pbkdf2Db();
        const res = await rehashSignIn(db);
        assertStrictEquals(res.status, 200);
        const served = await servedText(res);
        assertStrictEquals(
            (await credentialRows(db)).filter(
                (row) => row.name !== DEMO_CREDENTIAL,
            ).length,
            1,
        );
        assertStrictEquals(served.includes('secret='), false);
        assertStrictEquals(served.includes('$scrypt$'), false);
    },
);

Deno.test(
    'a credential PUT answers no authentication-info line',
    async () => {
        const db = await seeded();
        const res = await handleRequest(db, apiRequest({
            method: 'PUT',
            path: SELF_CREDENTIALS_PATH + generateIdentifier(),
            token: DEV_TOKEN,
            body: {
                identity_id: SELF, kind: 'password',
                status: 'revoked',
                at: '2026-06-03T00:00:00.000000Z',
            },
        }));
        assertStrictEquals(res.status, 201);
        assertStrictEquals(
            (await servedText(res)).includes('authentication-info'),
            false,
        );
    },
);

// The verifier rides no answer the product forms, served or
// not: a statement's answer and each pair's own wire.
async function assertNoVerifierAnswered(pair: MessagePair) {
    const answer = writeAnswerOf(pair);
    const wire = ownWireOf(pair);
    assert(answer !== undefined && wire !== undefined);
    assertStrictEquals(
        (await servedText(answer.response)).includes('secret='),
        false,
    );
    assertStrictEquals(
        (await servedText(wire)).includes('secret='), false,
    );
}

async function seededCredentialPair(
    id: string,
    secret: string,
): Promise<MessagePair> {
    const pairs = await formSeedCredentialMessagePairs(
        [{ id, identityId: SELF, secret }],
        '2026-06-03T00:00:00.000000Z',
    );
    return [...pairs.values()][0]!;
}

Deno.test(
    'the seed answers no verifier for its credentials',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        const secret = await testHashPassword(DEMO_PASSWORD);
        const pair = await seededCredentialPair(
            DEMO_CREDENTIAL, secret,
        );
        await postIdentityCredentialDocumentOp(
            db,
            DEMO_CREDENTIAL,
            identityCredentialSeedBody(SELF, 'password'),
            SYSTEM_MEMBER_ID,
            pair,
        );
        await assertNoVerifierAnswered(pair);
    },
);

Deno.test(
    'the mock-data seed reports no verifier',
    async () => {
        const seeded = await postMockDataLoad(memoryDbAdapter(), {
            hashPassword: testHashPassword,
        });
        const reported = JSON.stringify(seeded);
        assertStrictEquals(reported.includes('secret='), false);
        assertStrictEquals(reported.includes('$pbkdf2'), false);
    },
);

// Sign-in's shape: the rehashed credential is the first PUT
// of a composed statement, so it is the statement's answer.
Deno.test(
    'a composed answer led by a credential holds no verifier',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        const secret = await testHashPassword(DEMO_PASSWORD);
        const credential = await seededCredentialPair(
            DEMO_CREDENTIAL, secret,
        );
        const sibling = await seededCredentialPair(CREDENTIAL, secret);
        const pairs = [credential, sibling];
        const answer = await runWrite(db, attemptFor(pairs), pairs);
        assertStrictEquals(answer.outcome, 'land');
        assertStrictEquals(
            (await servedText(answer.response)).includes('secret='),
            false,
        );
    },
);

Deno.test(
    'code and refresh token documents hold no secret',
    async () => {
        const db = await pbkdf2Db();
        const authorized = await signIn(db, DEMO_PASSWORD);
        assertStrictEquals(authorized.status, 200);
        const { code } = await presentedFields(authorized) as {
            code: string;
        };
        const granted = await handleRequest(db, apiRequest({
            method: 'POST',
            path: '/authentication/token',
            headers: {
                authorization: basicAuthorization(code, PKCE_VERIFIER),
            },
            body: { grant_type: 'authorization_code', client_id: 'web' },
        }));
        assertStrictEquals(granted.status, 200);
        const refresh = refreshTokenFromSetCookie(granted);
        await granted.body?.cancel();
        const rows = await ownerPairsOf(db);
        const codes = rows.filter((row) =>
            row.path === '/authentication/authorization-codes/');
        const issued = codes.filter((row) => row.method === 'PUT');
        assertStrictEquals(issued.length, 1);
        const codeBody = storedBody(issued[0]!);
        assertStrictEquals(codeBody.client_id, 'web');
        assertStrictEquals('code' in codeBody, false);
        for (const row of codes) {
            assertStrictEquals(row.response.includes(code), false);
        }
        const tokens = rows.filter((row) =>
            row.path === '/identities/' + SELF + '/tokens/');
        assert(tokens.length > 0);
        for (const row of tokens) {
            assertNotMatch(
                storedMessageBodyText(row.response),
                /eyJ[\w-]+\.[\w-]+\.[\w-]+/,
            );
            assertStrictEquals(row.response.includes(refresh), false);
        }
    },
);
