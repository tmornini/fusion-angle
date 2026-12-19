import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../api/api.ts';
import type { MemoryStorageBackend } from '../api/backend-memory.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { StorageBackend } from '../api/db.ts';
import type { MemoryDbAdapter } from '../api/db-memory.ts';
import { CHAT_MESSAGE_FORBIDDEN } from '../api/document-family.ts';
import {
    CHAT_COLLECTION_PATTERNS,
    CHAT_MESSAGE_PATTERNS,
} from '../api/family-registry.ts';
import {
    attemptFor,
    formWriteMessagePair,
    runWrite,
} from '../api/message-pair.ts';
import { buildMembers } from '../api/mock-data/members.ts';
import {
    assignOrganization,
    ORGANIZATION_TWO,
    STARK_ORGANIZATION,
} from '../api/mock-data/seed-constants.ts';
import {
    SEED_INSTANCE_ID,
    SEED_RECORD_TYPE_ID,
    WO01_ID,
} from '../api/mock-data/seed-message-pairs.ts';
import { routePatternOf } from '../api/route-surface.ts';
import { routes } from '../api/routes.ts';
import type { HttpMessage } from
    '../shared/http-message/http-message.ts';
import {
    generateIdentifier,
    NEVER_WRITTEN_IDENTIFIER,
} from '../shared/identifier.ts';
import type { StatementBind } from '../shared/ledger-statement.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { CHAT_TEXT_REFUSED } from '../shared/text-rules.ts';
import {
    type ChatMessageEntity,
    DEFAULT_LOCK_TIMEOUT,
    type Id,
    nowUtc,
} from '../shared/types.ts';
import { createArchiveGraph } from
    './fixtures/create-archive-graph.ts';
import {
    recordingBackend,
    type RecordedStatement,
} from './fixtures/recording-backend.ts';
import { apiRequest, pairIdOf, partsOf } from './http-fixtures.ts';
import { seededMockDb } from './mock-seed.ts';
import { organizationToken } from './token-fixtures.ts';

// The chat under each of the six kinds, through the gate:
// a message is sent with If-None-Match: *, edited with
// If-Match, and deleted to a tombstone, under a parent the
// route reads first. Each test sends its requests to its
// own copy of the seed.

const STARK = STARK_ORGANIZATION;
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const T0 = '2026-01-01T00:00:00.000000Z';
const T1 = '2026-01-01T00:05:00.000000Z';
const MESSAGES_TABLE = 'chat_messages';

// The seed's members of one organization and no other.
function membersOf(organization: Id): readonly Id[] {
    return buildMembers()
        .filter((member, index) => member.id !== ADMIN
            && assignOrganization(index) === organization)
        .map((member) => member.id);
}

const MEMBER = membersOf(STARK)[0]!;
const BYSTANDER = membersOf(STARK)[1]!;
const WAYNE_MEMBER = membersOf(ORGANIZATION_TWO)[0]!;

const ADMIN_TOKEN = await organizationToken(ADMIN, STARK);
const MEMBER_TOKEN = await organizationToken(MEMBER, STARK);
const BYSTANDER_TOKEN = await organizationToken(BYSTANDER, STARK);
const WAYNE_TOKEN = await organizationToken(
    WAYNE_MEMBER, ORGANIZATION_TWO,
);

function call(
    db: MemoryDbAdapter,
    method: string,
    path: string,
    token: string,
    body?: unknown,
    headers?: Record<string, string>,
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method,
        path,
        token,
        ...(body !== undefined ? { body } : {}),
        ...(headers !== undefined ? { headers } : {}),
    }));
}

function send(
    db: MemoryDbAdapter,
    token: string,
    chat: string,
    id: Id,
    text: string,
): Promise<Response> {
    return call(
        db, 'PUT', chat + id, token,
        { text, sent_at: T0, at: T0 },
        { 'If-None-Match': '*' },
    );
}

function edit(
    db: MemoryDbAdapter,
    token: string,
    url: string,
    etag: string,
    text: string,
): Promise<Response> {
    return call(
        db, 'PUT', url, token,
        { text, sent_at: T0, at: T1 },
        { 'If-Match': '"' + etag + '"' },
    );
}

function remove(
    db: MemoryDbAdapter,
    token: string,
    url: string,
    etag?: string,
): Promise<Response> {
    return call(
        db, 'DELETE', url, token, undefined,
        etag === undefined
            ? undefined
            : { 'If-Match': '"' + etag + '"' },
    );
}

function get(
    db: MemoryDbAdapter,
    token: string,
    url: string,
): Promise<Response> {
    return call(db, 'GET', url, token);
}

async function answered(
    response: Response,
    status: number,
): Promise<void> {
    const text = await response.text();
    assertStrictEquals(response.status, status, text);
}

async function refused(
    response: Response,
    status: number,
    error: string,
): Promise<void> {
    assertStrictEquals(response.status, status);
    assertEquals(await response.json(), { error });
}

// The pair id an answer names, which it must name.
async function tagOf(response: Response): Promise<string> {
    const tag = pairIdOf(response);
    await response.body?.cancel();
    assert(tag !== null, 'the answer names no pair');
    return tag;
}

function tagOfPart(part: HttpMessage): string {
    return part.query('header.etag').toText().slice(1, -1);
}

function requesterOf(part: HttpMessage): string {
    return part.query('header.requester-identity-id').toText();
}

function textOf(part: HttpMessage<ChatMessageEntity>): string {
    return part.body().toValue().text;
}

// The stored head's pair id: a chat URL is its own stored
// path, so the message URL splits into the two halves.
async function headIdOf(
    db: MemoryDbAdapter,
    url: string,
): Promise<string> {
    const cut = url.lastIndexOf('/') + 1;
    const head = await db.messagePairs.getHeadPair(
        url.slice(0, cut), url.slice(cut),
    );
    assert(head !== null, 'no head at ' + url);
    return head.id;
}

// A document of a state family, landed through its own
// route by the organization admin.
async function documentPath(
    db: MemoryDbAdapter,
    family: string,
    body: Record<string, unknown>,
    headers?: Record<string, string>,
): Promise<string> {
    const path = '/organizations/' + STARK + '/' + family + '/'
        + generateIdentifier();
    await answered(
        await call(db, 'PUT', path, ADMIN_TOKEN, body, headers),
        201,
    );
    return path;
}

// A state family's alphabet need not admit `deleted`, so
// the state-deleted head is formed below the facade.
function stateDeleted(
    family: string,
): (db: MemoryDbAdapter, path: string) => Promise<void> {
    return async (db, path) => {
        const pathSegments = path.split('/').slice(1);
        const id = pathSegments[3]!;
        const deleted = { position: 1, state: 'deleted' };
        const pair = await formWriteMessagePair({
            method: 'PUT',
            pathname: path,
            routePattern: 'organizations/:id/' + family + '/:id',
            routeSegments: ['organizations', ':id', family, ':id'],
            pathSegments,
            headerFields: [],
            body: deleted,
            requesterIdentityId: ADMIN,
            requestAt: nowUtc(),
            organization: STARK,
            event: EVENT_FOR_NOBODY,
            responseBody: { id, ...deleted },
            operationId: generateIdentifier(),
            requestId: generateIdentifier(),
        });
        await runWrite(db, attemptFor([pair]), [pair]);
    };
}

interface Kind {
    readonly name: string;
    // The table a parent's miss names.
    readonly table: string;
    // The URL of a live parent.
    readonly parentPath: (db: MemoryDbAdapter) => Promise<string>;
    // Deletes the parent at that URL; a work order is never
    // deleted.
    readonly deleteParent:
        | ((db: MemoryDbAdapter, path: string) => Promise<void>)
        | null;
}

const KINDS: readonly Kind[] = [
    {
        name: 'ideas',
        table: 'ideas',
        parentPath: (db) => documentPath(db, 'ideas', {
            title: 'Chatty',
            position: 1,
            problem_statement: 'p',
            target_users: 't',
            proposed_solution: 's',
            expected_outcome: 'o',
            success_metrics: 'm',
            state: 'active',
        }),
        deleteParent: stateDeleted('ideas'),
    },
    {
        name: 'projects',
        table: 'projects',
        parentPath: (db) => documentPath(db, 'projects', {
            title: 'Chatty',
            description: 'd',
            progress: 0,
            start_date: '2026-01-01',
            target_end_date: '2026-06-01',
            estimated_cost: 1000,
            actual_cost: 0,
            position: 1,
            state: 'submitted',
        }),
        deleteParent: stateDeleted('projects'),
    },
    {
        name: 'flows',
        table: 'flows',
        parentPath: (db) => documentPath(db, 'flows', {
            name: 'Chatty',
            is_locked: false,
            is_auto_layout: false,
            is_auto_fit: false,
            lock_timeout: DEFAULT_LOCK_TIMEOUT,
            state: 'active',
            state_at: T0,
            state_event_id: generateIdentifier(),
            graph: createArchiveGraph(),
            graphDelta: {
                nodes: [],
                edges: [],
                deletions: [],
                memberEvents: [],
                attributeEvents: [],
            },
            revivals: [],
        }, { 'If-None-Match': '*' }),
        deleteParent: stateDeleted('flows'),
    },
    {
        name: 'objectives',
        table: 'objectives',
        parentPath: (db) => documentPath(db, 'objectives', {
            position: 3,
            state: 'active',
        }),
        deleteParent: stateDeleted('objectives'),
    },
    {
        name: 'work orders',
        table: 'work_orders',
        parentPath: () => Promise.resolve(
            '/organizations/' + STARK + '/work-orders/' + WO01_ID,
        ),
        deleteParent: null,
    },
    {
        name: 'record instances',
        table: 'record_instances',
        parentPath: () => Promise.resolve(
            '/organizations/' + STARK + '/record-types/'
                + SEED_RECORD_TYPE_ID + '/instances/'
                + SEED_INSTANCE_ID,
        ),
        deleteParent: async (db, path) => {
            await answered(
                await call(db, 'DELETE', path, ADMIN_TOKEN),
                204,
            );
        },
    },
];

interface Chat {
    readonly db: MemoryDbAdapter;
    readonly parent: string;
    readonly chat: string;
}

// A chat over `backend`, which holds its own copy of the
// seed.
async function chatOn(
    kind: Kind,
    backend: StorageBackend,
): Promise<Chat> {
    const db = new BackedDbAdapter(backend, async () => {});
    const parent = await kind.parentPath(db);
    return { db, parent, chat: parent + '/chat/' };
}

async function chatOf(kind: Kind): Promise<Chat> {
    return chatOn(kind, (await seededMockDb()).backend);
}

// The backend `inner`, which hands each ledger statement's
// binds to `before` and runs it ahead of the statement.
function backendBefore(
    inner: StorageBackend,
    before: (rows: readonly StatementBind[]) => Promise<void>,
): StorageBackend {
    return {
        read: (fn) => inner.read(fn),
        transaction: (mode, fn) => inner.transaction(mode, fn),
        seedTransaction: (fn) => inner.seedTransaction(fn),
        ensureTable: () => inner.ensureTable(),
        executeLedger: async (attempt, rows, now, tx) => {
            await before(rows);
            return inner.executeLedger(attempt, rows, now, tx);
        },
        hasSchema: () => inner.hasSchema(),
        postSchemaCreation: () => inner.postSchemaCreation(),
        deleteSchema: () => inner.deleteSchema(),
        probe: () => inner.probe(),
    };
}

// The If-Match each statement bound for the message at
// `url`, in statement order.
function latchesAt(
    statements: readonly RecordedStatement[],
    url: string,
): readonly (string | null)[] {
    return statements
        .flatMap((statement) => statement.binds)
        .filter((bind) => bind.path + bind.name === url)
        .map((bind) => bind.ifMatch);
}

// MEMBER's message, sent: its URL and its first tag.
async function sentByMember(
    { db, chat }: Chat,
    text: string,
): Promise<{ readonly url: string; readonly tag: string }> {
    const id = generateIdentifier();
    const sent = await send(db, MEMBER_TOKEN, chat, id, text);
    assertStrictEquals(sent.status, 201);
    return { url: chat + id, tag: await tagOf(sent) };
}

// The parent's URL with its own id replaced by one never
// written.
function neverWrittenParentOf(parent: string): string {
    return parent.slice(0, parent.lastIndexOf('/') + 1)
        + generateIdentifier();
}

for (const kind of KINDS) {
    Deno.test(kind.name + ': a send is 201 and the chat serves it'
        + ' as its sender\'s', async () => {
        const world = await chatOf(kind);
        const { url } = await sentByMember(world, 'Hello');
        const read = await get(world.db, MEMBER_TOKEN, world.chat);
        assertStrictEquals(read.status, 200);
        assert(
            read.headers.get('content-type')!
                .startsWith('multipart/mixed'),
        );
        const parts = await partsOf<ChatMessageEntity>(read);
        assertStrictEquals(parts.length, 1);
        assertStrictEquals(requesterOf(parts[0]!), MEMBER);
        assertEquals(parts[0]!.body().toValue(), {
            id: url.slice(world.chat.length),
            text: 'Hello',
            sent_at: T0,
            at: T0,
        });
    });

    Deno.test(kind.name + ': the same send again is 412 and'
        + ' stores nothing', async () => {
        const world = await chatOf(kind);
        const { url, tag } = await sentByMember(world, 'Hello');
        const id = url.slice(world.chat.length);
        await refused(
            await send(world.db, MEMBER_TOKEN, world.chat, id, 'Hello'),
            412,
            'Document already exists at ' + url,
        );
        const parts = await partsOf(
            await get(world.db, MEMBER_TOKEN, world.chat),
        );
        assertStrictEquals(parts.length, 1);
        assertStrictEquals(tagOfPart(parts[0]!), tag);
    });

    Deno.test(kind.name + ': its writer\'s edit is 200 and a'
        + ' version', async () => {
        const world = await chatOf(kind);
        const { url, tag } = await sentByMember(world, 'Hello');
        await answered(
            await edit(world.db, MEMBER_TOKEN, url, tag, 'Hi'),
            200,
        );
        const versions = await partsOf<ChatMessageEntity>(
            await get(world.db, MEMBER_TOKEN, url + '/versions/'),
        );
        assertEquals(versions.map(textOf), ['Hello', 'Hi']);
        assertStrictEquals(tagOfPart(versions[0]!), tag);
        const first = await get(
            world.db, MEMBER_TOKEN, url + '/versions/' + tag,
        );
        assertStrictEquals(first.status, 200);
        assertStrictEquals(
            (await first.json() as { text: string }).text, 'Hello',
        );
    });

    Deno.test(kind.name + ': a PUT equal to the head stores'
        + ' nothing and is 200', async () => {
        const world = await chatOf(kind);
        const { url, tag } = await sentByMember(world, 'Hello');
        await answered(
            await call(
                world.db, 'PUT', url, MEMBER_TOKEN,
                { text: 'Hello', sent_at: T0, at: T0 },
                { 'If-Match': '"' + tag + '"' },
            ),
            200,
        );
        assertStrictEquals(await headIdOf(world.db, url), tag);
        const versions = await partsOf(
            await get(world.db, MEMBER_TOKEN, url + '/versions/'),
        );
        assertStrictEquals(versions.length, 1);
    });

    Deno.test(kind.name + ': a member who did not write it is 403'
        + ' on PUT and DELETE', async () => {
        const world = await chatOf(kind);
        const { url, tag } = await sentByMember(world, 'Hello');
        await refused(
            await edit(world.db, BYSTANDER_TOKEN, url, tag, 'Mine'),
            403,
            CHAT_MESSAGE_FORBIDDEN,
        );
        await refused(
            await remove(world.db, BYSTANDER_TOKEN, url, tag),
            403,
            CHAT_MESSAGE_FORBIDDEN,
        );
        await refused(
            await remove(world.db, BYSTANDER_TOKEN, url),
            403,
            CHAT_MESSAGE_FORBIDDEN,
        );
        assertStrictEquals(await headIdOf(world.db, url), tag);
    });

    Deno.test(kind.name + ': an organization admin\'s edit makes'
        + ' the message theirs', async () => {
        const world = await chatOf(kind);
        const { url, tag } = await sentByMember(world, 'Hello');
        const edited = await edit(
            world.db, MEMBER_TOKEN, url, tag, 'Hi',
        );
        assertStrictEquals(edited.status, 200);
        const second = await tagOf(edited);
        const rewritten = await edit(
            world.db, ADMIN_TOKEN, url, second, 'Kind words',
        );
        assertStrictEquals(rewritten.status, 200);
        const third = await tagOf(rewritten);
        const parts = await partsOf(
            await get(world.db, MEMBER_TOKEN, world.chat),
        );
        assertStrictEquals(parts.length, 1);
        assertStrictEquals(requesterOf(parts[0]!), ADMIN);
        const versions = await partsOf(
            await get(world.db, MEMBER_TOKEN, url + '/versions/'),
        );
        assertEquals(
            versions.map(requesterOf), [MEMBER, MEMBER, ADMIN],
        );
        await refused(
            await edit(world.db, MEMBER_TOKEN, url, third, 'Mine'),
            403,
            CHAT_MESSAGE_FORBIDDEN,
        );
        await refused(
            await remove(world.db, MEMBER_TOKEN, url, third),
            403,
            CHAT_MESSAGE_FORBIDDEN,
        );
        assertStrictEquals(await headIdOf(world.db, url), third);
    });

    Deno.test(kind.name + ': an organization admin deletes a'
        + ' member\'s message', async () => {
        const world = await chatOf(kind);
        const { url, tag } = await sentByMember(world, 'Hello');
        await answered(
            await remove(world.db, ADMIN_TOKEN, url, tag), 204,
        );
        await answered(await get(world.db, MEMBER_TOKEN, url), 410);
    });

    Deno.test(kind.name + ': a PUT with neither precondition is'
        + ' 428', async () => {
        const world = await chatOf(kind);
        await answered(
            await call(
                world.db, 'PUT', world.chat + generateIdentifier(),
                MEMBER_TOKEN, { text: 'Hello', sent_at: T0, at: T0 },
            ),
            428,
        );
    });

    Deno.test(kind.name + ': a deleted message is Gone and the'
        + ' chat omits it', async () => {
        const world = await chatOf(kind);
        const { url, tag } = await sentByMember(world, 'Hello');
        const id = url.slice(world.chat.length);
        const deleted = await remove(world.db, MEMBER_TOKEN, url, tag);
        assertStrictEquals(deleted.status, 204);
        const tombstone = await tagOf(deleted);
        const gone = 'Gone: ' + MESSAGES_TABLE + '/' + id;
        for (
            const target of [
                url, url + '/versions/', url + '/versions/' + tag,
            ]
        ) {
            await refused(
                await get(world.db, MEMBER_TOKEN, target), 410, gone,
            );
        }
        await answered(
            await get(world.db, MEMBER_TOKEN, world.chat), 204,
        );
        await answered(
            await remove(world.db, MEMBER_TOKEN, url, tag), 204,
        );
        assertStrictEquals(await headIdOf(world.db, url), tombstone);
    });

    Deno.test(kind.name + ': over a tombstone, each write is 410'
        + ' Gone for writer, member, and organization admin',
    async () => {
        const world = await chatOf(kind);
        const { url, tag } = await sentByMember(world, 'Hello');
        const id = url.slice(world.chat.length);
        const deleted = await remove(world.db, MEMBER_TOKEN, url, tag);
        assertStrictEquals(deleted.status, 204);
        const tombstone = await tagOf(deleted);
        const gone = 'Gone: ' + MESSAGES_TABLE + '/' + id;
        for (
            const token of [MEMBER_TOKEN, BYSTANDER_TOKEN, ADMIN_TOKEN]
        ) {
            await refused(
                await send(world.db, token, world.chat, id, 'Again'),
                410,
                gone,
            );
            await refused(
                await edit(world.db, token, url, tombstone, 'Back'),
                410,
                gone,
            );
            await answered(await remove(world.db, token, url), 204);
            await answered(await get(world.db, token, url), 410);
        }
        assertStrictEquals(await headIdOf(world.db, url), tombstone);
    });

    Deno.test(kind.name + ': a send latches never-written, and an'
        + ' edit its head', async () => {
        const recording = recordingBackend(
            (await seededMockDb()).backend as MemoryStorageBackend,
        );
        const world = await chatOn(kind, recording.backend);
        const { url, tag } = await sentByMember(world, 'Hello');
        await answered(
            await edit(world.db, MEMBER_TOKEN, url, tag, 'Hi'), 200,
        );
        assertEquals(
            latchesAt(recording.statements(), url),
            [NEVER_WRITTEN_IDENTIFIER, tag],
        );
    });

    // The handler reads a live head, and the message is
    // deleted before the send's statement runs: the latch
    // alone keeps the deleted message from coming back.
    Deno.test(kind.name + ': a send over a tombstone laid after'
        + ' its handler\'s read is Gone', async () => {
        const races: {
            readonly url: string;
            readonly lay: () => Promise<void>;
        }[] = [];
        const world = await chatOn(kind, backendBefore(
            (await seededMockDb()).backend,
            async (rows) => {
                const at = races.findIndex((race) => rows.some(
                    (bind) => bind.method === 'PUT'
                        && bind.path + bind.name === race.url,
                ));
                if (at === -1) return;
                const [race] = races.splice(at, 1);
                await race!.lay();
            },
        ));
        const { url, tag } = await sentByMember(world, 'Hello');
        const tombstones: string[] = [];
        races.push({
            url,
            lay: async () => {
                const deleted = await remove(
                    world.db, MEMBER_TOKEN, url, tag,
                );
                assertStrictEquals(deleted.status, 204);
                tombstones.push(await tagOf(deleted));
            },
        });
        await refused(
            await send(
                world.db, MEMBER_TOKEN, world.chat,
                url.slice(world.chat.length), 'Hello',
            ),
            410,
            'Document is gone at ' + url,
        );
        assertStrictEquals(races.length, 0);
        assertEquals([await headIdOf(world.db, url)], tombstones);
        await answered(await get(world.db, MEMBER_TOKEN, url), 410);
        await answered(
            await get(world.db, MEMBER_TOKEN, world.chat), 204,
        );
    });

    Deno.test(kind.name + ': a stale If-Match from another member'
        + ' is 403, not 412', async () => {
        const world = await chatOf(kind);
        const { url, tag } = await sentByMember(world, 'Hello');
        const edited = await edit(
            world.db, MEMBER_TOKEN, url, tag, 'Hi',
        );
        assertStrictEquals(edited.status, 200);
        const head = await tagOf(edited);
        await refused(
            await edit(world.db, BYSTANDER_TOKEN, url, tag, 'Mine'),
            403,
            CHAT_MESSAGE_FORBIDDEN,
        );
        assertStrictEquals(await headIdOf(world.db, url), head);
    });

    Deno.test(kind.name + ': a parent never written, and another'
        + ' organization\'s under my path, are 404', async () => {
        const world = await chatOf(kind);
        const absent = neverWrittenParentOf(world.parent);
        const foreign = world.parent.replace(
            '/organizations/' + STARK + '/',
            '/organizations/' + ORGANIZATION_TWO + '/',
        );
        for (
            const [parent, token] of [
                [absent, MEMBER_TOKEN],
                [foreign, WAYNE_TOKEN],
            ] as const
        ) {
            const chat = parent + '/chat/';
            const id = generateIdentifier();
            const url = chat + id;
            const answers = [
                ...await Promise.all([
                    chat,
                    url,
                    url + '/versions/',
                    url + '/versions/' + generateIdentifier(),
                ].map((target) => get(world.db, token, target))),
                await send(world.db, token, chat, id, 'Hello'),
            ];
            for (const answer of answers) {
                assertStrictEquals(answer.status, 404);
                const { error } = await answer.json() as {
                    error: string;
                };
                // The parent's miss, never the chat's.
                assert(!error.includes('/chat/'), error);
                if (parent === absent) {
                    assertStrictEquals(
                        error,
                        'Not found: ' + kind.table + '/'
                            + parent.slice(parent.lastIndexOf('/') + 1),
                    );
                }
            }
            await refused(
                await remove(world.db, token, url),
                404,
                'Not found: ' + url,
            );
        }
    });

    const deleteParent = kind.deleteParent;
    if (deleteParent !== null) {
        Deno.test(kind.name + ': a deleted parent is Gone, but the'
            + ' gate answers a DELETE it can', async () => {
            const world = await chatOf(kind);
            const live = await sentByMember(world, 'Hello');
            const gone = await sentByMember(world, 'Bye');
            await answered(
                await remove(world.db, MEMBER_TOKEN, gone.url), 204,
            );
            await deleteParent(world.db, world.parent);
            await answered(
                await get(world.db, MEMBER_TOKEN, world.chat), 410,
            );
            await answered(
                await send(
                    world.db, MEMBER_TOKEN, world.chat,
                    generateIdentifier(), 'Late',
                ),
                410,
            );
            await answered(
                await remove(world.db, MEMBER_TOKEN, live.url), 410,
            );
            await answered(
                await remove(
                    world.db, MEMBER_TOKEN,
                    world.chat + generateIdentifier(),
                ),
                404,
            );
            await answered(
                await remove(world.db, MEMBER_TOKEN, gone.url), 204,
            );
        });

        Deno.test(kind.name + ': under a deleted parent, an edit by'
            + ' a member who did not write it is 410, not 403',
        async () => {
            const world = await chatOf(kind);
            const { url, tag } = await sentByMember(world, 'Hello');
            await deleteParent(world.db, world.parent);
            await answered(
                await edit(world.db, BYSTANDER_TOKEN, url, tag, 'Mine'),
                410,
            );
            assertStrictEquals(await headIdOf(world.db, url), tag);
        });
    }

    Deno.test(kind.name + ': a chat with no message is 204',
    async () => {
        const world = await chatOf(kind);
        await answered(
            await get(world.db, MEMBER_TOKEN, world.chat), 204,
        );
    });

    Deno.test(kind.name + ': a malformed message id is 400',
    async () => {
        const world = await chatOf(kind);
        await refused(
            await send(world.db, MEMBER_TOKEN, world.chat, 'short', 'Hi'),
            400,
            'message-id must be a 22-character identifier',
        );
    });

    Deno.test(kind.name + ': a weak If-Match is 400, and both'
        + ' preconditions 412', async () => {
        const world = await chatOf(kind);
        const url = world.chat + generateIdentifier();
        const body = { text: 'Hello', sent_at: T0, at: T0 };
        await answered(
            await call(
                world.db, 'PUT', url, MEMBER_TOKEN, body,
                { 'If-Match': 'W/"x"' },
            ),
            400,
        );
        await answered(
            await call(
                world.db, 'PUT', url, MEMBER_TOKEN, body,
                {
                    'If-Match': '"' + generateIdentifier() + '"',
                    'If-None-Match': '*',
                },
            ),
            412,
        );
    });

    Deno.test(kind.name + ': an empty text is 400 before the'
        + ' parent is read', async () => {
        const world = await chatOf(kind);
        for (
            const chat of [
                world.chat,
                neverWrittenParentOf(world.parent) + '/chat/',
            ]
        ) {
            await refused(
                await send(
                    world.db, MEMBER_TOKEN, chat,
                    generateIdentifier(), '',
                ),
                400,
                CHAT_TEXT_REFUSED,
            );
        }
    });

    Deno.test(kind.name + ': a text is stored as sent, its blanks'
        + ' included', async () => {
        const world = await chatOf(kind);
        const text = '    code\n\nand a line  ';
        const { url } = await sentByMember(world, text);
        const read = await get(world.db, MEMBER_TOKEN, url);
        assertStrictEquals(read.status, 200);
        assertStrictEquals(
            (await read.json() as { text: string }).text, text,
        );
    });
}

Deno.test('work orders: a complete work order takes a send',
async () => {
    const db = await seededMockDb();
    const parent = '/organizations/' + STARK + '/work-orders/'
        + WO01_ID;
    const read = await get(db, MEMBER_TOKEN, parent);
    assertStrictEquals(read.status, 200);
    const workOrder = await read.json() as {
        state: string;
        flow_graph: {
            nodes: { id: string; isArchive: boolean }[];
        };
    };
    const at = workOrder.flow_graph.nodes.find(
        (node) => node.id === workOrder.state,
    );
    assertStrictEquals(at?.isArchive, true);
    await answered(
        await send(
            db, MEMBER_TOKEN, parent + '/chat/',
            generateIdentifier(), 'Done and dusted',
        ),
        201,
    );
});

Deno.test('the chat routes are the registry\'s', () => {
    const patterns = new Set(routes.map(routePatternOf));
    for (
        const pattern of [
            ...CHAT_COLLECTION_PATTERNS,
            ...CHAT_MESSAGE_PATTERNS,
        ]
    ) {
        assert(patterns.has(pattern), pattern);
    }
    for (const pattern of CHAT_MESSAGE_PATTERNS) {
        assert(
            routes.some((row) => routePatternOf(row) === pattern
                && row.put !== undefined),
            pattern,
        );
    }
});
