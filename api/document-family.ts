import type {
    CollectionHeadRead,
    DbAdapter,
    VisiblePair,
} from './db.ts';
import { EntityNotFoundError, RetiredEntityError } from './db.ts';
import type { Id } from '../shared/types.ts';
import type { MessagePair } from './message-pair.ts';
import {
    attemptFor,
    canonicalPath,
    requirePair,
    runWrite,
} from './message-pair.ts';
import {
    CHAT_MESSAGES_TABLE,
    familyRegistration,
} from './family-registry.ts';
import { ApiError, HTTP_FORBIDDEN } from '../shared/http-errors.ts';
import { missedReadError } from './derive-states.ts';
import {
    headDocumentOf,
    documentIsTombstone,
    type DerivedDocument,
} from './derive-documents.ts';
import type {
    Route,
    GetHandler,
    PutHandler,
    SelectHandler,
    WriteResponseSpec,
} from './routes.ts';
import { entitiesOf, liveHeadId, messageStore } from
    './message-store.ts';
import { flowStoredEntityOf } from './derive-flows.ts';
import {
    isDeletedHead,
    selectHeadsAtPath,
    selectVersionAt,
    selectVersionsAt,
    wholeHeadSelection,
    type Lifecycle,
} from './head-reads.ts';

// param/requireOrganization/withoutId live HERE, not in
// routes.ts, so this module has NO runtime (value) dependency on
// routes.ts — only the type-only import above, which
// `--strip-types` erases entirely, so it never enters the
// runtime module graph. routes.ts imports them back (a one-way
// dependency): it needs the generic constructors below plus
// registerDocumentFamilyWiring, so SOMETHING must break the
// cycle, and these three small, self-contained request helpers
// (no dependency on routes.ts's own route table) are the
// smallest thing that can move. This is load-bearing: routes.ts
// calls registerDocumentFamilyWiring at ITS OWN module scope
// (below), which requires this module to be fully evaluated
// first — true only because this module no longer has a value
// import that could pause ITS evaluation partway through waiting
// on routes.ts.

export function param(
    params: string[],
    index: number,
): string {
    const value = params[index];
    if (value === undefined || value === '') {
        throw new Error(
            'Missing route param at index '
            + index,
        );
    }
    return value;
}

// The fence organization a ledger-derived, org-owned GET
// handler requires: the verified token claim the gate resolved,
// never the path. Its absence is a wiring bug — a bearer-exempt
// or global route reaching a handler that must derive org-
// scoped state — never a valid contingency, so this crashes
// loud rather than deriving cross-tenant or falling back to an
// empty read.
export function requireOrganization(
    organization: Id | undefined,
): Id {
    if (organization === undefined) {
        throw new Error(
            'organization-owned read dispatched with no'
            + ' fence organization',
        );
    }
    return organization;
}

// Strip `id` from a body (a request's, or a
// stored response's wire) before passing it to
// entity validators. `id` is a routing/storage
// key, not a body field; validators enforce the
// exact body key set.
export function withoutId(
    body: Record<string, unknown>,
): Record<string, unknown> {
    const { id: _id, ...rest } = body;
    return rest;
}

// The generic verb-class components (spec verb-class addendum):
// by the third registered family, the hand-written per-family
// route scaffolding (a GET deriving the head document, a PUT
// dispatching to the family's own decompose op, a
// WRITE_RESPONSE_SPECS entry re-deriving the same successBody)
// is ONE shape, parameterized by exactly three per-family
// facts — never grown beyond them without a fourth family's
// evidence.
export interface DocumentFamilyWiring {
    readonly family: string;
    // HTTP nest. Storage prefix is still
    // /${family}/ under the fenced organization.
    readonly httpNest: 'global' | 'organization';
    // A 'state' family carries domain `state` in every
    // document body; a head whose state is `deleted` is a
    // tombstone. A 'stateless' family carries entity fields
    // only; its lifecycle, if any, lives in operation-path
    // event pairs, never the document.
    readonly lifecycle: Lifecycle;
    // The identifier the wire 404 body speaks —
    // EntityNotFoundError's table. Family name for ideas/
    // projects/flows; 'work_orders' for work-orders (the
    // first family whose storage table name differs from its
    // family name).
    readonly notFoundTable: string;
    // Validates the full wire document (entity + state [+
    // family extras]); throws ValidationError.
    readonly validateDocument:
        (body: Record<string, unknown>) => unknown;
    // The family's decompose op (old-plane rows + pair). The
    // fenced organization is for a family whose version
    // carries it; the others ignore it.
    readonly documentOp: (
        db: DbAdapter, id: Id,
        body: Record<string, unknown>, actor: Id,
        messagePair: MessagePair | undefined,
        organization: Id | undefined,
        roles: readonly string[],
    ) => Promise<unknown>;
    // Head-pair body -> wire entity (id + organization_id
    // stamped by the caller). A 'state' family's mapper reads
    // `state` from the body like every other field.
    readonly entityOf: (
        document: DerivedDocument,
        organization: Id,
    ) => object;
}

// The per-family wiring table — grown family by family (ideas,
// projects, flows, work-orders, records, record-attributes) —
// never consulted through anything but documentFamilyWiring: the
// gate (api.ts) treats membership here as "this route is
// served via documentPutHandler". Exported (a mutable table,
// like FAMILY_REGISTRY) so tests can register a SYNTHETIC
// family for the duration of a test.
export const DOCUMENT_FAMILY_WIRINGS:
    Record<string, DocumentFamilyWiring> = {};

// The ONE place a family's wiring row is written. routes.ts
// builds each row from ITS OWN local bindings (the ops, the
// validators, the entity mappers all live there) and calls this
// at module scope, once, right after defining the row — this
// module never constructs ideas/projects' own rows itself, and
// (per the comment above) has no runtime import of routes.ts to
// race against, only the erased type-only import of the Route
// family of types the generic constructors below need. A future
// family (Task 3's flows row) registers the same way, beside
// ITS OWN ops.
export function registerDocumentFamilyWiring(
    wiring: DocumentFamilyWiring,
): void {
    DOCUMENT_FAMILY_WIRINGS[wiring.family] = wiring;
}

export function documentFamilyWiring(
    family: string,
): DocumentFamilyWiring | undefined {
    return DOCUMENT_FAMILY_WIRINGS[family];
}

// The read of an organization's family prefix
// (/organizations/<organization>/<family>/), and the live
// document ids its heads name. The flow write-path graph
// law reads the ai-agents and services families and the
// accepted seats to tell program ids from person members
// and to confirm an agentId names a seated, live AI
// document.
export function organizationDocumentsRead(
    organization: Id,
    family: string,
): CollectionHeadRead {
    return {
        path: canonicalPath(organization, '/' + family + '/'),
    };
}

export function liveDocumentIdsOf(
    heads: readonly VisiblePair[],
): Set<string> {
    return new Set(entitiesOf(heads).map(liveHeadId));
}

// Organization-nested miss path: probe the bound
// organization's own collection (missedReadError). A
// foreign id is absent there, so it 404s like a genuine
// absence; no path through here reaches missedReadError's
// 403, which only a global-plane table (organizations)
// could. Global-plane families (members, identities, …)
// stay EntityNotFoundError only — they must not probe.
export async function throwDocumentMiss(
    wiring: DocumentFamilyWiring,
    db: DbAdapter,
    organization: Id,
    id: Id,
): Promise<never> {
    const nested =
        familyRegistration(wiring.family)?.organizationNested
            !== false;
    if (!nested) {
        throw new EntityNotFoundError(wiring.notFoundTable, id);
    }
    throw await missedReadError(
        db, id, organization, wiring.notFoundTable,
    );
}

// The generic per-id read: the live PUT head at this
// document. No head is a miss. For a 'state' family a head
// whose body says `deleted` is a miss too. Both take the
// throwDocumentMiss ladder, so the 404 is unchanged.
async function derivedDocumentEntity(
    wiring: DocumentFamilyWiring,
    db: DbAdapter,
    organization: Id,
    id: Id,
): Promise<unknown> {
    const prefix = canonicalPath(
        organization, '/' + wiring.family + '/',
    );
    const head = await messageStore(db).getDocumentHead(
        prefix, id,
    );
    if (head === null) {
        throw await throwDocumentMiss(
            wiring, db, organization, id,
        );
    }
    const document = headDocumentOf(head);
    if (
        wiring.lifecycle === 'state'
        && documentIsTombstone(document)
    ) {
        throw await throwDocumentMiss(
            wiring, db, organization, id,
        );
    }
    return wiring.entityOf(document, organization);
}

function collectionSegments(
    wiring: DocumentFamilyWiring,
): string[] {
    if (wiring.httpNest === 'organization') {
        return [
            'organizations', ':id',
            wiring.family, '',
        ];
    }
    return [wiring.family, ''];
}

function entitySegments(
    wiring: DocumentFamilyWiring,
): string[] {
    if (wiring.httpNest === 'organization') {
        return [
            'organizations', ':id',
            wiring.family, ':id',
        ];
    }
    return [wiring.family, ':id'];
}

export function entityIdParam(
    wiring: DocumentFamilyWiring,
    params: string[],
): string {
    const index =
        wiring.httpNest === 'organization' ? 1 : 0;
    return param(params, index);
}

export function documentGetHandler(
    wiring: DocumentFamilyWiring,
): GetHandler {
    return (db, params, _actor, organization) =>
        derivedDocumentEntity(
            wiring, db, requireOrganization(organization),
            entityIdParam(wiring, params),
        );
}

// A family's document head (spec §5, rungs 1–2): the
// gate's fence has run; no head is this family's miss,
// 404 for a foreign id and for a genuine absence alike
// (the probe reads the bound organization's own
// collection). Whether the head is deleted is the gate's
// to judge.
export function documentSelect(
    wiring: DocumentFamilyWiring,
): SelectHandler {
    return async (db, params, _actor, organization) => {
        const organizationId = requireOrganization(
            organization,
        );
        const id = entityIdParam(wiring, params);
        const head = await db.messagePairs.getHeadPair(
            canonicalPath(
                organizationId, '/' + wiring.family + '/',
            ),
            id,
        );
        if (head === null) {
            throw await throwDocumentMiss(
                wiring, db, organizationId, id,
            );
        }
        return wholeHeadSelection(
            head, wiring.lifecycle, wiring.notFoundTable, id,
        );
    };
}

// The route body is plain dispatch to the documentOp for
// every conditional: the gate refuses by form before this
// handler runs, and the statement judges the latch, so
// documentPutHandler carries no conditional branch of its
// own.
export function documentPutHandler(
    wiring: DocumentFamilyWiring,
): PutHandler {
    return (
        db, params, body, actor, messagePair, organization, roles,
    ) => wiring.documentOp(
        db, entityIdParam(wiring, params),
        body, actor, messagePair, organization, roles,
    );
}

// Only a statement creates this family, so its PUT edits a
// live head: a miss is the family's own 404 whatever
// conditional the request carries (RFC 9110 §13.2.1).
export function documentEditHandler(
    wiring: DocumentFamilyWiring,
): PutHandler {
    return async (
        db, params, body, actor, messagePair, organization, roles,
    ) => {
        const organizationId = requireOrganization(
            organization,
        );
        const id = entityIdParam(wiring, params);
        const head = await db.messagePairs.getHeadPair(
            canonicalPath(
                organizationId, '/' + wiring.family + '/',
            ),
            id,
        );
        if (head === null) {
            throw await throwDocumentMiss(
                wiring, db, organizationId, id,
            );
        }
        return wiring.documentOp(
            db, id, body, actor, messagePair, organization,
            roles,
        );
    };
}

export function documentEntityRoute(
    wiring: DocumentFamilyWiring,
): Route {
    return {
        segments: entitySegments(wiring),
        select: documentSelect(wiring),
        put: documentPutHandler(wiring),
    };
}

const PUT_METHOD = 'PUT';

// Versions ride the head's ladder. The whole reader is
// the family's: only a credential, an instance, or a work
// order's event values project, the last by its route.
// The miss is the family's own, so a foreign id and a
// name never written both stay 404.
export function documentVersionsSelectRoute(
    wiring: DocumentFamilyWiring,
): Route {
    return {
        segments: [
            ...entitySegments(wiring),
            'versions', '',
        ],
        select: async (
            db, params, _actor, organization,
        ) => {
            const organizationId = requireOrganization(
                organization,
            );
            const id = entityIdParam(wiring, params);
            return selectVersionsAt(
                db,
                canonicalPath(
                    organizationId,
                    '/' + wiring.family + '/',
                ),
                id,
                wiring.lifecycle,
                wiring.notFoundTable,
                { sees: 'whole' },
                () => throwDocumentMiss(
                    wiring, db, organizationId, id,
                ),
            );
        },
    };
}

export function documentVersionSelectRoute(
    wiring: DocumentFamilyWiring,
): Route {
    return {
        segments: [
            ...entitySegments(wiring),
            'versions', ':etag',
        ],
        select: async (
            db, params, _actor, organization,
        ) => {
            const organizationId = requireOrganization(
                organization,
            );
            const id = entityIdParam(wiring, params);
            return selectVersionAt(
                db,
                canonicalPath(
                    organizationId,
                    '/' + wiring.family + '/',
                ),
                id,
                param(params, params.length - 1),
                wiring.lifecycle,
                wiring.notFoundTable,
                { sees: 'whole' },
                () => throwDocumentMiss(
                    wiring, db, organizationId, id,
                ),
            );
        },
    };
}

// The document a chat nests under: its route segments, the
// read that refuses a parent absent at the fenced path (404)
// or deleted (410), and the stored path of its chat.
export interface ChatParent {
    readonly segments: readonly string[];
    probe(
        db: DbAdapter,
        params: string[],
        organization: Id,
    ): Promise<void>;
    chatPathOf(params: string[], organization: Id): string;
}

// A wired family's document as a chat's parent. The probe is
// documentSelect's read with the 410 decided here, since the
// gate answers 410 only for the head a selection serves.
export function documentChatParent(
    wiring: DocumentFamilyWiring,
): ChatParent {
    return {
        segments: entitySegments(wiring),
        probe: async (db, params, organization) => {
            const id = entityIdParam(wiring, params);
            const head = await db.messagePairs.getHeadPair(
                canonicalPath(
                    organization, '/' + wiring.family + '/',
                ),
                id,
            );
            if (head === null) {
                throw await throwDocumentMiss(
                    wiring, db, organization, id,
                );
            }
            if (isDeletedHead(head, wiring.lifecycle)) {
                throw new RetiredEntityError(
                    wiring.notFoundTable, id,
                );
            }
        },
        chatPathOf: (params, organization) => canonicalPath(
            organization,
            '/' + wiring.family + '/'
                + entityIdParam(wiring, params) + '/chat/',
        ),
    };
}

// Whose a chat message is: whoever wrote its current text,
// or an organization admin.
export const CHAT_MESSAGE_FORBIDDEN =
    'forbidden: a message is its writer\'s or an organization'
    + ' admin\'s';

// A chat write, after the gate has judged the body and the
// precondition's form: the parent first, then the message's
// head. A tombstone is Gone whoever writes and whatever the
// precondition, so a deleted message never comes back; a
// live head takes a write from its writer or an organization
// admin alone, ahead of any latch (RFC 9110 §13.2.1). The
// statement judges every latch.
async function guardChatWrite(
    parent: ChatParent,
    db: DbAdapter,
    params: string[],
    organization: Id,
    roles: readonly string[],
    pair: MessagePair,
): Promise<void> {
    await parent.probe(db, params, organization);
    const head = await db.messagePairs.getHeadPair(
        pair.path, pair.name,
    );
    if (head?.method === 'DELETE') {
        throw new RetiredEntityError(CHAT_MESSAGES_TABLE, pair.name);
    }
    if (
        head !== null
        && head.requester_identity_id !== pair.requesterIdentityId
        && !roles.includes('admin')
    ) {
        throw new ApiError(CHAT_MESSAGE_FORBIDDEN, HTTP_FORBIDDEN);
    }
    await runWrite(db, attemptFor([pair]), [pair]);
}

// The chat under a parent: the chat, a message, and the
// message's versions, in the versions routes' voice. Every
// route reads its parent before anything of the chat's,
// reads and writes alike. No probe is inherited: a parent's
// own nested collections do not probe it, and a chat that
// did not would answer 204 for a parent never written and
// take a message for it (spec "The parent probe"). A
// message never written is the chat's own 404.
export function chatRoutes(parent: ChatParent): Route[] {
    const messageIndex = parent.segments.filter(
        (segment) => segment.startsWith(':'),
    ).length;
    const messageSegments = [
        ...parent.segments, 'chat', ':message-id',
    ];
    return [
        {
            segments: [...parent.segments, 'chat', ''],
            select: async (db, params, _actor, organization) => {
                const organizationId = requireOrganization(
                    organization,
                );
                await parent.probe(db, params, organizationId);
                return selectHeadsAtPath(
                    db,
                    parent.chatPathOf(params, organizationId),
                    'stateless',
                );
            },
        },
        {
            segments: messageSegments,
            select: async (db, params, _actor, organization) => {
                const organizationId = requireOrganization(
                    organization,
                );
                await parent.probe(db, params, organizationId);
                const id = param(params, messageIndex);
                const head = await db.messagePairs.getHeadPair(
                    parent.chatPathOf(params, organizationId), id,
                );
                if (head === null) {
                    throw new EntityNotFoundError(
                        CHAT_MESSAGES_TABLE, id,
                    );
                }
                return wholeHeadSelection(
                    head, 'stateless', CHAT_MESSAGES_TABLE, id,
                );
            },
            put: (
                db, params, _body, _actor, messagePair,
                organization, roles,
            ) => guardChatWrite(
                parent, db, params,
                requireOrganization(organization), roles,
                requirePair(messagePair),
            ),
            delete: (
                db, params, _actor, messagePair, organization,
                roles,
            ) => guardChatWrite(
                parent, db, params,
                requireOrganization(organization), roles,
                requirePair(messagePair),
            ),
        },
        {
            segments: [...messageSegments, 'versions', ''],
            select: async (db, params, _actor, organization) => {
                const organizationId = requireOrganization(
                    organization,
                );
                await parent.probe(db, params, organizationId);
                const id = param(params, messageIndex);
                return selectVersionsAt(
                    db,
                    parent.chatPathOf(params, organizationId),
                    id,
                    'stateless',
                    CHAT_MESSAGES_TABLE,
                    { sees: 'whole' },
                    async () => {
                        throw new EntityNotFoundError(
                            CHAT_MESSAGES_TABLE, id,
                        );
                    },
                );
            },
        },
        {
            segments: [...messageSegments, 'versions', ':etag'],
            select: async (db, params, _actor, organization) => {
                const organizationId = requireOrganization(
                    organization,
                );
                await parent.probe(db, params, organizationId);
                const id = param(params, messageIndex);
                return selectVersionAt(
                    db,
                    parent.chatPathOf(params, organizationId),
                    id,
                    param(params, messageIndex + 1),
                    'stateless',
                    CHAT_MESSAGES_TABLE,
                    { sees: 'whole' },
                    async () => {
                        throw new EntityNotFoundError(
                            CHAT_MESSAGES_TABLE, id,
                        );
                    },
                );
            },
        },
    ];
}

// The generic per-family list derivation: a family's live
// heads as wire entities, oldest first, a 'state' tombstone
// omitted. No route serves it (a collection GET selects);
// the derive, drift, and mock-data tests read a family's
// entities through it, below the gate.
export function documentCollectionGetHandler(
    wiring: DocumentFamilyWiring,
): GetHandler {
    return async (db, _params, _actor, organization) => {
        const organizationId = requireOrganization(
            organization,
        );
        const prefix = canonicalPath(
            organizationId, '/' + wiring.family + '/',
        );
        const heads =
            await db.messagePairs.getCollectionHeadPairs(
                prefix,
            );
        // Oldest live head (response_at, id) first. A 'state'
        // tombstone is omitted.
        const rows: unknown[] = [];
        for (const head of heads) {
            const document = headDocumentOf(head);
            if (
                wiring.lifecycle === 'state'
                && documentIsTombstone(document)
            ) continue;
            rows.push(wiring.entityOf(document, organizationId));
        }
        return rows;
    };
}

// A family's collection (spec §1 B): the live heads at
// its prefix, (response_at, id). A deleted head is the
// gate's to drop.
export function collectionSelect(
    wiring: DocumentFamilyWiring,
): SelectHandler {
    return (db, _params, _actor, organization) =>
        selectHeadsAtPath(
            db,
            canonicalPath(
                requireOrganization(organization),
                '/' + wiring.family + '/',
            ),
            wiring.lifecycle,
        );
}

export function documentCollectionRoute(
    wiring: DocumentFamilyWiring,
): Route {
    return {
        segments: collectionSegments(wiring),
        select: collectionSelect(wiring),
    };
}

// Stream families: the stored PUT body is the family's own
// entityOf over the incoming body — the same object GET
// reads from the head. Flows keeps flowStoredEntityOf.
const STREAM_FAMILIES: ReadonlySet<string> = new Set([
    'ideas',
    'projects',
    'objectives',
    'identities',
    'ai-agents',
    'services',
]);

function documentFromBody(
    id: Id,
    body: Record<string, unknown>,
): DerivedDocument {
    return {
        name: id,
        messagePairId: id,
        method: PUT_METHOD,
        body,
    };
}

// The registration-first consult (Phase 8 Task 3, the first
// global-plane families: identities/ai-agents,
// organizationNested:false) — mirrors canonicalPath's own
// registration-first pattern (message-pair.ts): a family's
// registration decides whether organization_id belongs on the
// wire response AT ALL, never a blanket stamp. One clause
// overstates the mirror: their UNREGISTERED-family fallbacks
// point opposite ways — this consult defaults to STAMPING
// organization_id, while canonicalPath defaults per its
// own tier rule instead (dead code today — every wired family
// is registered). For the eight org-nested families registered
// before this task, the stamp below was a no-op — their
// entities already carry organization_id, so the spread
// overwrote the stamp with the SAME value the fence resolved
// (Step 0(a) of the task that added this consult re-confirmed
// key-set/value equality against today's hand-written bodies).
// But for a organizationNested: false family, the entity
// carries NO such field, so the unconditional stamp was a
// wire-visible EXTRA KEY with no hand-written counterpart —
// this consult omits the line entirely for that class instead
// of spreading over it.
//
// Stream families emit wiring.entityOf over the incoming
// body (id first, as GET does) instead of the entity-only
// echo — live writes included, the same object GET reads
// from the head.
// Flows emits flowStoredEntityOf over the incoming body.
export function documentWriteResponseSpec(
    wiring: DocumentFamilyWiring,
): WriteResponseSpec {
    const organizationNested =
        familyRegistration(wiring.family)?.organizationNested
            !== false;
    return {
        conditional: 'optional',
        successBody: (params, body, _actor, organization) => {
            const raw = withoutId(body ?? {});
            const doc = wiring.validateDocument(raw) as {
                entity: Record<string, unknown>;
            };
            const id = entityIdParam(wiring, params);
            if (STREAM_FAMILIES.has(wiring.family)) {
                return wiring.entityOf(
                    documentFromBody(id, raw),
                    organization ?? '',
                );
            }
            if (wiring.family === 'flows') {
                return flowStoredEntityOf(
                    documentFromBody(id, raw),
                    organization ?? '',
                );
            }
            return organizationNested
                ? {
                    id,
                    organization_id: organization,
                    ...doc.entity,
                }
                : {
                    id,
                    ...doc.entity,
                };
        },
    };
}
