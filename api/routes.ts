import {
    EntityNotFoundError,
    RetiredEntityError,
} from './db.ts';
import type {
    DbAdapter,
    VisiblePair,
} from './db.ts';
import { missedReadError } from './derive-states.ts';
import type {
    FlowCreateBody,
    FlowUndoBody,
    RecordWriteBody,
    RecordWriteEditBody,
    ObjectiveCreateBody,
    WorkOrderTransitionRelease,
} from './validators.ts';
import type {
    Id,
    AIAgentEntity,
    ServiceEntity,
    FlowEntity,
    FlowWorkOrderEntity,
    FlowRecordEntity,
    IdentityEntityFields,
    IdentityKind,
    IdentityPiiEntity,
    IdentityCredentialEntity,
    ClientRegistrationEntity,
    IdeaEntity,
    IdeaSubmissionEntity,
    ObjectiveEntity,
    ProjectEntity,
    ProjectObjectiveBaselineScoreEntity,
    ProjectObjectiveActualScoreEntity,
    RecordEntity,
    IdentityProviderEntity,
    TransitionFieldValueEntity,
    AttributeType,
    Constraint,
    GraphNode,
    StoredGraph,
} from '../shared/types.ts';
import {
    DEFAULT_ATTRIBUTE_ACL_ROLES,
    ValidationError,
} from '../shared/types.ts';
import {
    validateAiAgentDocumentBody,
    validateServiceDocumentBody,
    assertFlowGraphWriteLaw,
    validateFlowCreateBody,
    validateFlowDocumentBody,
    validateFlowWorkOrderEntity,
    validateFlowUndoBody,
    validateIdeaConversionBody,
    validateIdeaDocumentBody,
    validateIdentityDocumentBody,
    validateMembershipProfileEntity,
    validateMemberPiiWrite,
    validateChatMessageEntity,
    validateCredentialRevocationBody,
    validateObjectiveCreateBody,
    validateObjectiveDocumentBody,
    validateObjectiveRevisionEntity,
    validateBaselineScoreEntity,
    validateActualScoreEntity,
    validateProjectDocumentBody,
    validateProjectFlowEntity,
    validateFlowTagName,
    validateAttributeDocument,
    validateInstancePutBody,
    validateInstancePatchBody,
    validateRecordDocumentBody,
    validateRecordWriteBody,
    validateWorkOrderBindingBody,
    validateWorkOrderClaimBody,
    validateWorkOrderCreateBody,
    type WorkOrderCreateInstance,
    validateWorkOrderDocumentBody,
    validateWorkOrderTransitionBody,
    validateDefaultOrganizationBody,
    pickString,
    pickStringArray,
    pickBoolean,
    pickNumber,
    assertStorableAddress,
    assertStorableText,
    validateOrganizationEntity,
} from './validators.ts';
import {
    AI_MEMBER_NAME_REFUSED,
    BIO_REFUSED,
    bioOf,
    displayNameOf,
    ORGANIZATION_NAME_REFUSED,
    PERSON_NAME_REFUSED,
    PHONE_REFUSED,
    phoneOf,
    SERVICE_MEMBER_NAME_REFUSED,
} from '../shared/text-rules.ts';
import {
    asWorkOrderFlowGraph,
    asStoredGraph,
} from '../shared/flow-graph-body.ts';
import { asObject } from '../shared/json-assert.ts';
import {
    attemptFor,
    isStalePairLatch,
    staleAnswerAhead,
    runWrite,
    runStateWrite,
    formStateWrite,
    landStateWrite,
    sameAsHead,
    entityTagsOf,
    latchesOf,
    canonicalPath,
    documentHeadAt,
    ifMatchFromMessagePair,
    rawIfMatchFromMessagePair,
    PII_DOCUMENT_NAME,
    PROFILE_ROUTE_PATTERN,
    IDENTITY_MEMBER_PII_ROUTE_PATTERN,
    MEMBER_PII_ROUTE_PATTERNS,
    ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
    requirePair,
} from './message-pair.ts';
import type {
    MessagePair,
    ReceivedRequest,
    StateSibling,
} from './message-pair.ts';
import type { Mail } from './mail.ts';
import type { Reader } from './served-response.ts';
import {
    selectHeadAtPath,
    selectHeadsAtPath,
    selectVersionAt,
    selectVersionsAt,
    wholeCollectionSelection,
    wholeHeadSelection,
    type HeadSelection,
} from './head-reads.ts';
import { messageStore } from './message-store.ts';
import {
    generateIdentifier,
} from '../shared/identifier.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import { mayClaim } from '../shared/step-claimants.ts';
import { withWorkOrderSearch } from './work-order-search.ts';
import { withMembershipSearch } from './membership-search.ts';
import { organizationSearch } from './organization-search.ts';
import {
    collectAttributeReferrers,
    hasReferrers,
    describeReferrers,
    deleteRecordAttributeSafe,
} from './record-attribute-refs.ts';
import {
    collectRecordTypeReferrers,
    hasTypeReferrers,
    describeTypeReferrers,
} from './record-type-refs.ts';
import {
    rotateRefreshJti,
    revokeTokenChain,
} from './authentication.ts';
import { STATUS_ROUTE } from './request-auth.ts';
import {
    backedWrite,
    notificationHubOf,
} from './db-backed.ts';
import {
    ApiError,
    HTTP_BAD_REQUEST,
    HTTP_CONFLICT,
    HTTP_FORBIDDEN,
    HTTP_PRECONDITION_FAILED,
    HTTP_PRECONDITION_REQUIRED,
} from '../shared/http-errors.ts';
import {
    reduceCreateGraphDelta,
} from './flow-graph-relations.ts';
import {
    storedGraph,
} from '../shared/types.ts';
import {
    ideaEntityOf,
    ideaSubmissionEntityOf,
    submissionsUriPrefix,
} from './derive-ideas.ts';
import {
    projectEntityOf,
} from './derive-projects.ts';
import {
    RECORD_TYPES_TABLE,
    recordTypeEntityOf,
    recordTypeHeadFor,
    recordTypesUriPrefix,
    requireRecordTypeExists,
} from './derive-record-types.ts';
import {
    RECORD_TYPES_COLLECTION_PATTERN,
    RECORD_TYPE_DETAIL_PATTERN,
    RECORD_TYPE_VERSIONS_PATTERN,
    RECORD_TYPE_VERSION_PATTERN,
    ATTRIBUTES_COLLECTION_PATTERN,
    ATTRIBUTE_DETAIL_PATTERN,
    INSTANCES_COLLECTION_PATTERN,
    INSTANCE_DETAIL_PATTERN,
    INSTANCE_VERSIONS_PATTERN,
    INSTANCE_VERSION_PATTERN,
    CREDENTIALS_COLLECTION_PATTERN,
    CREDENTIAL_DETAIL_PATTERN,
    CHAT_MESSAGE_PATTERNS,
} from './family-registry.ts';
import {
    deriveDocumentsAt,
    byIdAscending,
    headDocumentOf,
    bodyOf,
} from './derive-documents.ts';
import {
    instancesUriPrefix,
    deriveInstanceHead,
    mergeInstanceValues,
    revisionValuesOf,
    type InstanceValue,
} from './derive-record-instances.ts';
import {
    assertWritableAttributeIds,
} from './attribute-acl.ts';
import {
    validateInstanceValues,
    type AttributeSchemaRow,
} from '../shared/record-constraints.ts';
import {
    flowEntityOf,
    flowStoredEntityOf,
    resolveFlowUndoTarget,
    type FlowUndoResolution,
} from './derive-flows.ts';
import {
    buildFlowGraphDelta,
    buildFlowGraphRevivals,
} from './flow-graph-diff.ts';
import {
    projectFlowEntityOf,
    projectFlowsUriPrefix,
} from './derive-project-flows.ts';
import {
    flowWorkOrderEntityOf,
    flowWorkOrdersUriPrefix,
} from './derive-flow-work-orders.ts';
import {
    deriveFlowRecords,
    flowRecordEntityOf,
    flowRecordsUriPrefix,
    recordTypeIdsForWorkOrder,
} from './derive-flow-records.ts';
import {
    flowTagEntityOf,
    flowTagsUriPrefix,
} from './derive-flow-tags.ts';
import {
    objectiveRevisionEntityOf,
    objectiveRevisionsUriPrefix,
} from './derive-objective-revisions.ts';
import {
    scoreEntityOf,
    scoresUriPrefix,
} from './derive-project-scores.ts';
import {
    credentialsPrefixFor,
    deriveIdentityKind,
    deriveIdentityPiiOf,
    providersPrefixFor,
    tokenRevocationsPrefixFor,
    piiEntityOf,
    registrationEntityOf,
    identityProviderEntityOf,
    tokenRevocationEntityOf,
    identityPrefixFor,
    registrationPrefixFor,
} from './derive-identity-spine.ts';
import {
    workOrderHeadFor,
} from './derive-states.ts';
import {
    boundVersion,
    claimedVersion,
    createdVersion,
    fieldsVersion,
    isClaimUnlapsedAt,
    releasedVersion,
    transitionedVersion,
    type BirthBinding,
    type WorkOrderVersion,
} from './work-order-version.ts';
import {
    deriveOrganization,
    organizationEntityOf,
} from './derive-organizations.ts';
import {
    identityTokenEntityOf,
    IDENTITY_TOKENS_TABLE,
    tokensPrefixFor,
} from './derive-identity-tokens.ts';
import {
    param,
    requireOrganization,
    withoutId,
    collectionSelect,
    documentCollectionRoute,
    documentEditHandler,
    documentEntityRoute,
    entityIdParam,
    documentPutHandler,
    documentSelect,
    documentVersionSelectRoute,
    documentVersionsSelectRoute,
    documentWriteResponseSpec,
    registerDocumentFamilyWiring,
    chatRoutes,
    documentChatParent,
    type ChatParent,
    liveDocumentIdsOf,
    organizationDocumentsRead,
    type DocumentFamilyWiring,
} from './document-family.ts';
import {
    AI_AGENTS_FAMILY,
    PROGRAM_FAMILIES,
} from './organization-hold.ts';
import {
    selectIdentityOrganizations,
    putIdentityDefaultOrganization,
    selectIdentityDefaultOrganization,
} from './organization-requests.ts';
import {
    getOrganizationInvitations,
    postOrganizationInvitation,
    postOrganizationMembership,
    getInvitationOnOrganizationNest,
    putInvitationOnOrganizationNest,
    getInvitationVersionsOnOrganizationNest,
    getInvitationVersionOnOrganizationNest,
    postInvitationDelivery,
    getIdentityInvitations,
    getInvitationOnIdentityNest,
    putInvitationOnIdentityNest,
    getInvitationVersionsOnIdentityNest,
    getInvitationVersionOnIdentityNest,
    getInvitationOrganizationOnIdentityNest,
    getInvitationInviterOnIdentityNest,
} from './invitations-domain.ts';
import {
    deleteMembershipProfile,
    putMembershipProfile,
    selectMembershipProfile,
} from './membership-profile.ts';
import {
    deleteMemberPiiOnIdentityNest,
    deleteMemberPiiOnOrganizationNest,
    putMemberPii,
    selectMemberPiiOnIdentityNest,
    selectMemberPiiOnOrganizationNest,
} from './member-pii.ts';
import {
    currentMemberIdsAt,
    headsAdmitting,
    membershipOfHead,
    organizationMembershipHeads,
    organizationMembershipsRead,
} from './memberships.ts';
import {
    invitationsViewQueryOf,
    membershipsViewQueryOf,
    viewQueryOf,
    type QueryRefusal,
    type ViewQuery,
} from './membership-gate.ts';
import type {
    DerivedDocument, DocumentMessagePair,
} from './derive-documents.ts';
// Re-exported: param/requireOrganization/withoutId moved to
// document-family.ts (see the import above and its own
// comment), but api.ts and existing tests still import them
// FROM here — this keeps that surface stable rather than
// touching every external call site for an internal move.
export { param, requireOrganization, withoutId };

// The ideas/projects wiring rows — the ONE copy, built HERE
// beside the ops/validators/entity-mappers they reference (all
// local bindings, so no cycle), then handed to
// registerDocumentFamilyWiring so document-family.ts's own
// table (api.ts's gate consult, and every documentEntityRoute/
// documentCollectionRoute/documentWriteResponseSpec call below)
// sees the SAME row rather than a hand-maintained duplicate.
// This import is a ONE-WAY dependency, not a cycle:
// param/requireOrganization/withoutId now live IN
// document-family.ts (moved there — see its own comment) rather
// than being re-imported from here, so document-family.ts has NO
// runtime import of routes.ts left (only the type-only Route/
// GetHandler/PutHandler/WriteResponseSpec import, erased by
// --strip-types) — document-family.ts is therefore always fully
// evaluated before ANY of this module's own top-level code runs,
// regardless of which of the two a future entry point happens to
// reach first, so registerDocumentFamilyWiring below is safe to
// call at module scope. (An earlier attempt that left
// param/requireOrganization/withoutId here, calling
// registerDocumentFamilyWiring across a genuine two-way value
// cycle, reproduced the exact TDZ ReferenceError the ORIGINAL
// lazy design existed to avoid — order-dependent on which module
// an entry point reached first; see the fix report.)
//
// Decision 7 state-in-entity (Phase 2/3): the PUT body is the
// FULL document — the entity's own fields plus state —
// validated once at the gate (documentWriteResponseSpec, via
// validateDocument). Phase Final Task 2: the ideas ROW half is
// stripped; the pair + states.postEvent land in ONE transaction
// (states ROW half stripped (message plane only)). Genesis
// is head-presence-defined — a fresh id's PUT simply finds no
// head, so it authors like any other transition.
const IDEAS_WIRING: DocumentFamilyWiring = {
    family: 'ideas',
    httpNest: 'organization',
    lifecycle: 'state',
    notFoundTable: 'ideas',
    validateDocument: validateIdeaDocumentBody,
    documentOp: postIdeaDocumentOp,
    entityOf: ideaEntityOf,
};
const PROJECTS_WIRING: DocumentFamilyWiring = {
    family: 'projects',
    httpNest: 'organization',
    lifecycle: 'state',
    notFoundTable: 'projects',
    validateDocument: validateProjectDocumentBody,
    documentOp: postProjectDocumentOp,
    entityOf: projectEntityOf,
};
// The GET serves the stored head, which carries the flow's
// state, sidecars, and trio; a state-'deleted' head is Gone
// (spec §5).
const FLOWS_WIRING: DocumentFamilyWiring = {
    family: 'flows',
    httpNest: 'organization',
    lifecycle: 'state',
    notFoundTable: 'flows',
    validateDocument: validateFlowDocumentBody,
    documentOp: postFlowDocumentOp,
    entityOf: flowEntityOf,
};
// The work-orders wiring row — the fourth family, and the
// FIRST 'stateless' one (Decision 7's state-in-entity design
// does not apply to a work-order document: its lifecycle rides
// its operations). The GETs stream the stored head, which is
// the whole version (api/api.ts), its events' values
// projected by withWorkOrderValueReader. notFoundTable is
// 'work_orders' — the first family whose storage table
// name (db-backed.ts's EntityStore key) differs from its
// family name.
function workOrderDocumentEntityOf(
    document: DerivedDocument,
    organization: Id,
): object {
    return {
        id: document.name,
        organization_id: organization,
        ...document.body,
    };
}
const WORK_ORDERS_WIRING: DocumentFamilyWiring = {
    family: 'work-orders',
    httpNest: 'organization',
    lifecycle: 'stateless',
    notFoundTable: 'work_orders',
    validateDocument: validateWorkOrderDocumentBody,
    documentOp: postWorkOrderDocumentOp,
    entityOf: workOrderDocumentEntityOf,
};
// Objectives wiring follows; record-types and nested
// attributes use inline handlers (Task 23 retired flat
// RECORDS_WIRING / RECORD_ATTRIBUTES_WIRING).
//
// The wire row is constructed ID FIRST — {id,
// organization_id, position} — the SAME seven-sibling
// convention every shipped entityOf follows; picked
// explicitly (pickNumber) rather than a body spread: the
// wire body tolerates an organization_id key alongside
// position, and a spread would let that raw, unstamped
// key leak into the read path ahead of the fenced
// `organization` argument — picking only `position`
// closes that off by construction. Head document → wire
// ObjectiveEntity. Entity fields and domain `state`
// alike come from the head body.
function objectiveDocumentEntityOf(
    document: DerivedDocument,
    organization: Id,
): ObjectiveEntity {
    return {
        id: document.name,
        organization_id: organization,
        position: pickNumber(document.body, 'position'),
        state: pickString(document.body, 'state'),
    };
}
// The objectives wiring row — the seventh family, now the
// FIFTH 'state' one (states-document retirement). Its three
// old 'stateless' rationales are all RETIRED with the
// states/:id document that anchored them: the wire body DOES
// grow state (the zero-delta covenant died with the
// document), genesis IS an explicit minted event (the seed
// re-baselined its pins — no 911 pin survives), and
// absence-as-active (R2) is retired — a fresh objective now
// carries a genesis event like every other state family.
// notFoundTable is 'objectives' — its storage table name
// matches its family name, like ideas/projects/flows/records
// (work-orders/record-attributes are the two whose names
// diverge).
const OBJECTIVES_WIRING: DocumentFamilyWiring = {
    family: 'objectives',
    httpNest: 'organization',
    lifecycle: 'state',
    notFoundTable: 'objectives',
    validateDocument: validateObjectiveDocumentBody,
    documentOp: postObjectiveDocumentOp,
    entityOf: objectiveDocumentEntityOf,
};
// The bare identities row spreads safely (no organization_id,
// no state). `_organization` stays unused: identities is
// GLOBAL plane (family-registry.ts: organizationNested:false).
export function identityDocumentEntityOf(
    document: DerivedDocument,
    _organization: Id,
): object {
    return {
        id: document.name,
        ...document.body,
    };
}
// The identities wiring row — the TWELFTH registered family, and
// the FOURTH member of MEMBERS_WIRING's shared-log-with-genesis
// 'stateless' bucket (see its own comment above for the full
// rationale-contrast): the shared id (member.id === identity.id,
// always) has its ACTIVE/ARCHIVED lifecycle carried by the
// membership SEAT itself, added and removed by a PUT of its
// state at organizations/:id/invitations/:membership-id, so
// the identities document plane carries NO lifecycle of its
// own. A 'stateless' family's ONLY tombstone signal is a DELETE-method
// head, already 404-absent via deriveDocumentsAt with no further
// walk needed (document-family.ts's derivedDocumentEntity) — the
// SAME deleted-filter escape hatch every 'stateless' family
// before it accepted. notFoundTable is 'identities' — its
// storage table name matches its family name, like ideas/
// projects/flows/records/objectives/memberships/members (work-
// orders and record-attributes are the families whose names
// diverge).
const IDENTITIES_WIRING: DocumentFamilyWiring = {
    family: 'identities',
    httpNest: 'global',
    lifecycle: 'stateless',
    notFoundTable: 'identities',
    validateDocument: validateIdentityDocumentBody,
    documentOp: postIdentityDocumentOp,
    entityOf: identityDocumentEntityOf,
};
export function aiAgentDocumentEntityOf(
    document: DerivedDocument,
    _organization: Id,
): object {
    // A PUT stores this over the incoming body (a stream
    // family, api/document-family.ts), so the trim here is
    // what stores the name trimmed.
    return {
        id: document.name,
        ...document.body,
        name: pickString(document.body, 'name').trim(),
    };
}
// The ai-agents wiring row — the FOURTEENTH registered
// family: an organization's AI member document; its
// identity is a `service` identity (Task 6). The members
// statement creates; the PUT edits a live head. Stateless:
// no lifecycle state. notFoundTable matches the family
// name.
const AI_AGENTS_WIRING: DocumentFamilyWiring = {
    family: 'ai-agents',
    httpNest: 'organization',
    lifecycle: 'stateless',
    notFoundTable: 'ai-agents',
    validateDocument: validateAiAgentDocumentBody,
    documentOp: postAiAgentDocumentOp,
    entityOf: aiAgentDocumentEntityOf,
};
export function serviceDocumentEntityOf(
    document: DerivedDocument,
    _organization: Id,
): object {
    // A PUT stores this over the incoming body (a stream
    // family, api/document-family.ts), so the trim here is
    // what stores the name trimmed.
    return {
        id: document.name,
        ...document.body,
        name: pickString(document.body, 'name').trim(),
    };
}
// The services wiring row: an organization's service member
// document; its identity is a `service` identity. Stateless:
// no lifecycle state. notFoundTable matches the family name.
const SERVICES_WIRING: DocumentFamilyWiring = {
    family: 'services',
    httpNest: 'organization',
    lifecycle: 'stateless',
    notFoundTable: 'services',
    validateDocument: validateServiceDocumentBody,
    documentOp: postServiceDocumentOp,
    entityOf: serviceDocumentEntityOf,
};
registerDocumentFamilyWiring(IDEAS_WIRING);
registerDocumentFamilyWiring(PROJECTS_WIRING);
registerDocumentFamilyWiring(FLOWS_WIRING);
registerDocumentFamilyWiring(WORK_ORDERS_WIRING);
registerDocumentFamilyWiring(OBJECTIVES_WIRING);
registerDocumentFamilyWiring(IDENTITIES_WIRING);
registerDocumentFamilyWiring(AI_AGENTS_WIRING);
registerDocumentFamilyWiring(SERVICES_WIRING);

// Every handler receives the verified caller's id (actor) as
// its final argument — the one place authorship is sourced.
// The gate resolves it from the token; handlers that author
// state events or identify the caller stamp it, and the rest
// (the makeIdRoute closures) simply ignore the extra arg. A GET
// handler also receives the fence organization — the verified
// token claim the gate resolved, never the path — undefined for
// a bearer-exempt or global route; a ledger-derived, org-owned
// read requires it (see requireOrganization) while every other
// GET handler ignores the extra trailing arg, the same
// fewer-parameter-closure precedent actor already established.
// Exported so api/document-family.ts's generic constructors
// declare their return types with the SAME handler vocabulary
// routes.ts itself uses, rather than a structurally-duplicated
// alias.
// GetHandler trails organization + roles (the fenced claim
// projection). Existing handlers may ignore trailing args —
// fewer-parameter closures are assignable. No Route slot takes
// one: a GET selects (SelectHandler), streams
// (StreamHandler), or is 405, so GetHandler serves only
// documentGetHandler and documentCollectionGetHandler.
export type GetHandler = (
    adapter: DbAdapter,
    params: string[],
    actor: Id,
    organization: Id | undefined,
    roles: readonly string[],
) => Promise<unknown>;

// A GET that serves stored responses (spec §2): the handler
// fences and selects; the gate serves what it selected.
// `query` is the route's parsed search, undefined when the
// route declares no query slot. Fewer parameters still
// type-check.
export type RouteQuery = ViewQuery;

export type SelectHandler = (
    adapter: DbAdapter,
    params: string[],
    actor: Id,
    organization: Id | undefined,
    roles: readonly string[],
    query: RouteQuery | undefined,
    requestAt: string,
) => Promise<HeadSelection>;

// A QUERY (RFC 10008) selects as its GET does, then keeps
// the heads whose served bodies match `text`, best first.
// The gate has already judged the body's `q` a string, so
// `text` is trusted here.
export type MatchingSelectHandler = (
    adapter: DbAdapter,
    params: string[],
    actor: Id,
    organization: Id | undefined,
    roles: readonly string[],
    query: RouteQuery | undefined,
    text: string,
    requestAt: string,
) => Promise<HeadSelection>;

// A GET whose answer does not end: the handler answers the
// response itself, and the gate serves that very object.
// `adapter` is the base, never a transaction's view.
// `organization` is the one the fence resolved for the
// token, undefined where it resolved none. `tokenExpiresAt`
// is the verified token's `exp`, in seconds.
export type StreamHandler = (
    adapter: DbAdapter,
    params: string[],
    actor: Id,
    organization: Id | undefined,
    tokenExpiresAt: number,
) => Promise<Response>;

// PutHandler, PatchHandler, PostHandler, and DeleteHandler
// carry a trailing pair: it is undefined for bearer-exempt and
// not-yet-wired writes (TypeScript cannot prove bearerExempt
// was false inside the gate's one shared dispatch switch), and
// defined for a route named in message-pair.ts's
// MESSAGE_PAIR_WIRED_ROUTE_PATTERNS. A wired handler's LAST in-tx act
// is appending it (absence there is a wiring bug — crash
// loud); an unwired handler ignores the extra argument
// (TypeScript permits a closure with fewer declared
// parameters than its assigned type). Organization + roles
// trail every write verb (reconciliation 5 / Task 10).
export type PutHandler = (
    adapter: DbAdapter,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair | undefined,
    organization: Id | undefined,
    roles: readonly string[],
    requestAt: string,
    operationId: string,
    received?: ReceivedRequest,
) => Promise<unknown>;

// Task 10: PATCH joins the verb alphabet. No route carries a
// patch handler yet — the type + Route slot land so later
// instance routes can wire without another alphabet widen.
export type PatchHandler = (
    adapter: DbAdapter,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair | undefined,
    organization: Id | undefined,
    roles: readonly string[],
    received?: ReceivedRequest,
) => Promise<unknown>;

export type DeleteHandler = (
    adapter: DbAdapter,
    params: string[],
    actor: Id,
    messagePair: MessagePair | undefined,
    organization: Id | undefined,
    roles: readonly string[],
    received?: ReceivedRequest,
) => Promise<void>;

// PostHandler also carries fence organization + roles,
// mirroring GetHandler's rationale: the verified token claim
// the gate resolved, never the path. Undefined organization
// for a bearer-exempt or global route. Only the conversion
// handler consults organization today (to form the created
// project's OWN document pair beside the operation
// message pair above); every other POST handler ignores the extra
// trailing args, the same fewer-parameter-closure precedent
// `messagePair` already established. The handler's mail
// trails the same way, undefined in a handler built without
// one: a door that needs it throws NO_MAIL. `received` is
// required so that `mail` can follow it.
type PostHandler = (
    adapter: DbAdapter,
    params: string[],
    payload: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair | undefined,
    organization: Id | undefined,
    roles: readonly string[],
    requestAt: string,
    operationId: string,
    received: ReceivedRequest | undefined,
    mail: Mail | undefined,
) => Promise<unknown>;

export interface Route {
    segments: string[];
    select?: SelectHandler;
    stream?: StreamHandler;
    selectMatching?: MatchingSelectHandler;
    put?: PutHandler;
    patch?: PatchHandler;
    delete?: DeleteHandler;
    post?: PostHandler;
    query?: (
        search: string,
    ) => ViewQuery | QueryRefusal;
}

export function route(
    pattern: string,
    handlers: {
        select?: SelectHandler;
        stream?: StreamHandler;
        selectMatching?: MatchingSelectHandler;
        put?: PutHandler;
        patch?: PatchHandler;
        delete?: DeleteHandler;
        post?: PostHandler;
        query?: (
            search: string,
        ) => ViewQuery | QueryRefusal;
    },
): Route {
    return {
        segments: pattern.split('/'),
        ...handlers,
    };
}

// The bundle a live POST /records forms (Phase 6 Task 4, the
// migration's first VARIABLE-CARDINALITY synthesis): the gate's
// own operation message pair, the synthesized document message pair (at the
// record's own records/:id document — the SAME document the
// operation message pair shares, since records' createBodyIdField
// override collapses the two onto one name, the flows
// precedent), one synthesized attribute-PUT pair per
// attributes[] entry, and one synthesized attribute-DELETE pair
// per removedAttributeIds entry (edit only — removedAttributeIds
// does not exist on RecordWriteCreateBody, so a create's
// attributeDeletes is always empty). All pairs share ONE
// requestAt (the write's own origination) yet strictly-later
// RESPONSE `at` stamps (appendMessagePairOnce's nowUtc() is
// monotonic), so the document message pair — appended after the
// operation message pair — becomes the document's head. A live
// create or edit lands through the former instead; only the
// seed's creates form this bundle.
export interface RecordWriteMessagePairs {
    readonly operation: MessagePair;
    readonly document: MessagePair;
    readonly attributePuts: readonly MessagePair[];
    readonly attributeDeletes: readonly MessagePair[];
}

// The shared BODY builders — the ONE-voice seam: pure functions
// consumed by BOTH the live route-inline formation
// (nested POST .../record-types) and the seed's invocation
// construction (api/mock-data/seed-message-pairs.ts). NOT a
// shared pair-FORMER (Premature Generalization, verification-
// corrected against an earlier draft): the route needs the
// fence organization and the response specs to form a pair; the
// seed needs neither. Pair formation stays two pipelines,
// sharing only these bodies.

// The wire body a live PUT .../record-types/:id would carry
// for this
// SAME write: the entity fields (organization_id excluded, like
// every genuine client PUT — validateRecordDocumentBody's own
// comment) plus `state`, mapped from initialState on create
// and echoed verbatim (never re-derived) on edit, so a
// synthesized document message pair is byte-indistinguishable
// from what a live PUT would have stored for the identical
// write.
export function recordDocumentBodyOf(
    writeBody: RecordWriteBody,
): Record<string, unknown> {
    const {
        organization_id: _organizationId, ...entity
    } = writeBody.record;
    return writeBody.kind === 'create'
        ? {
            ...entity,
            state: writeBody.initialState,
        }
        : {
            ...entity,
            state: writeBody.state,
        };
}

// Nested attribute storage body: strip id /
// organization_id / record_id (parentage is the URI
// under the type). ACL arrays pass through when given;
// DEFAULT_ATTRIBUTE_ACL_ROLES stamps only a body that
// carries none — a genuinely NEW attribute. The
// composed edit hands each existing attribute its
// stored arrays (postRecordTypeEditOp), so the
// nested attribute PUT stays the only ACL writer.
export function recordAttributeDocumentBodyOf(
    row: Record<string, unknown>,
): Record<string, unknown> {
    const {
        id: _id,
        organization_id: _organizationId,
        record_id: _recordId,
        ...rest
    } = row;
    const defaultRoles: string[] = [
        ...DEFAULT_ATTRIBUTE_ACL_ROLES,
    ];
    return {
        ...rest,
        read_roles:
            Array.isArray(rest['read_roles'])
                ? rest['read_roles']
                : [...defaultRoles],
        write_roles:
            Array.isArray(rest['write_roles'])
                ? rest['write_roles']
                : [...defaultRoles],
    };
}

// Nested attributes URI prefix under a live type.
function attributesUriPrefix(
    organization: Id,
    recordTypeId: Id,
): string {
    return '/organizations/' + organization
        + '/record-types/' + recordTypeId
        + '/attributes/';
}

// Live attribute heads → AttributeSchemaRow map for
// instance ACL + value gates (Tasks 15/17). Roles and
// type fields ride the stored nested document body; a
// head without its role arrays is a breach proclaimed
// here, never a case handled.
function attributeSchemaOf(
    id: string,
    body: Record<string, unknown>,
): AttributeSchemaRow {
    const optionsRaw = body['options'];
    const constraintsRaw = body['constraints'];
    return {
        id,
        name: pickString(body, 'name'),
        attributeType: pickString(
            body, 'attribute_type',
        ) as AttributeType,
        options: Array.isArray(optionsRaw)
            ? optionsRaw as string[]
            : [],
        constraints: Array.isArray(constraintsRaw)
            ? constraintsRaw as Constraint[]
            : [],
        readRoles: pickStringArray(body, 'read_roles'),
        writeRoles: pickStringArray(body, 'write_roles'),
    };
}

export async function loadAttributeSchemaById(
    db: DbAdapter,
    organization: Id,
    recordTypeId: Id,
): Promise<Map<string, AttributeSchemaRow>> {
    const prefix = attributesUriPrefix(
        organization, recordTypeId,
    );
    const messagePairs = await db.messagePairs.getCollectionPairs(prefix,
    );
    const documents = deriveDocumentsAt(
        messagePairs, prefix,
    );
    const map = new Map<string, AttributeSchemaRow>();
    for (const [id, document] of documents) {
        map.set(
            id,
            attributeSchemaOf(id, document.body),
        );
    }
    return map;
}

// G6: the stored PUT body, which a GET serves. Document
// echoes plus the stored nested document body (both ACL
// keys required).
export function nestedAttributeWireOf(
    organization: Id,
    recordTypeId: Id,
    attributeId: Id,
    requestBody: Record<string, unknown>,
): Record<string, unknown> {
    const entity = validateAttributeDocument(
        withoutId(requestBody),
    );
    return {
        id: attributeId,
        organization_id: organization,
        record_type_id: recordTypeId,
        ...entity,
    };
}

// The seed's record-type create: the bundle it formed lands
// as one statement. A live create or edit lands through the
// former.
export async function postRecordWriteOp(
    db: DbAdapter,
    payload: Record<string, unknown>,
    _actor: Id,
    messagePairs: RecordWriteMessagePairs,
): Promise<void> {
    validateRecordWriteBody(payload);
    const rows = [
        messagePairs.operation,
        messagePairs.document,
        ...messagePairs.attributePuts,
        ...messagePairs.attributeDeletes,
    ];
    await runWrite(db, attemptFor(rows), rows);
}

// The composed edit (§1 C), an operation on the type: the
// type lands in order on the client's tag; each attribute in
// order on the live head read here, or as a declared genesis
// when it has none; each removal as a DELETE in order on its
// live head. An attribute equal to its head is left out
// (§7), and a removal with no live head has nothing to
// remove. Removed attributes are RESTRICTED before the
// statement (409).
async function postRecordTypeEditOp(
    db: DbAdapter,
    received: MessagePair,
    b: RecordWriteEditBody,
    organization: Id,
): Promise<void> {
    const documentBody = recordDocumentBodyOf(b);
    validateRecordDocumentBody(documentBody);
    const typeHead = await recordTypeHeadFor(
        db, organization, b.id,
    );
    const latches = latchesOf(
        entityTagsOf(received), [typeHead.id],
    );
    if (latches.kind === 'missing') {
        throw new ApiError(
            'If-Match is required for '
                + recordTypesUriPrefix(organization) + b.id,
            HTTP_PRECONDITION_REQUIRED,
        );
    }
    if (latches.kind === 'extra') {
        throw new ApiError(
            'If-Match names no document this operation'
                + ' derives from',
            HTTP_PRECONDITION_FAILED,
        );
    }
    const attributes = attributesUriPrefix(organization, b.id);
    const heads = new Map(
        (await db.messagePairs.getCollectionHeadPairs(attributes))
            .map((head) => [head.name, head]),
    );
    // Covenant: an ACL is set only by the nested attribute
    // PUT; the edit carries each stored ACL forward, and a
    // new attribute takes the default.
    const puts: StateSibling[] = [];
    for (const attr of b.attributes) {
        const head = heads.get(attr.id);
        const raw = attr as unknown as Record<string, unknown>;
        const stored = head === undefined
            ? undefined
            : attributeSchemaOf(
                attr.id, headDocumentOf(head).body,
            );
        const state = nestedAttributeWireOf(
            organization, b.id, attr.id,
            recordAttributeDocumentBodyOf(
                stored === undefined
                    ? raw
                    : {
                        ...raw,
                        read_roles: [...stored.readRoles],
                        write_roles: [...stored.writeRoles],
                    },
            ),
        );
        if (head !== undefined && sameAsHead(head, state)) {
            continue;
        }
        puts.push({
            method: 'PUT',
            path: attributes,
            name: attr.id,
            state,
            condition: head === undefined
                ? { kind: 'genesis', declarer: 'handler' }
                : { kind: 'in-order', head: head.id },
        });
    }
    const deletes: StateSibling[] = [];
    for (const id of b.removedAttributeIds) {
        const head = heads.get(id);
        if (head === undefined) continue;
        deletes.push({
            method: 'DELETE',
            path: attributes,
            name: id,
            condition: { kind: 'in-order', head: head.id },
        });
    }
    if (b.removedAttributeIds.length > 0) {
        await db.readTransaction(async (view) => {
            const referrers = await collectAttributeReferrers(
                view, organization, b.removedAttributeIds, b.id,
            );
            for (const [id, refs] of referrers) {
                if (hasReferrers(refs)) {
                    throw new ApiError(
                        describeReferrers(id, refs),
                        HTTP_CONFLICT,
                    );
                }
            }
        });
    }
    const type = {
        method: 'PUT',
        path: recordTypesUriPrefix(organization),
        name: b.id,
        state: {
            ...recordTypeEntityOf({
                name: b.id,
                messagePairId: b.id,
                method: 'PUT',
                body: documentBody,
            }, organization),
        },
    } as const;
    const latch = latches.heads[0]!;
    // An unchanged type beside a changed attribute is skipped,
    // so the answer and the received pair name the head read.
    const [first, ...rest] = [...puts, ...deletes];
    await runStateWrite(db, {
        kind: 'siblings',
        received,
        siblings: first === undefined
            ? [{
                ...type,
                condition: { kind: 'in-order', head: latch },
            }]
            : [
                {
                    ...type,
                    condition: {
                        kind: 'in-order',
                        head: latch,
                        read: typeHead,
                    },
                },
                first,
                ...rest,
            ],
        reader: { sees: 'whole' },
        answer: { kind: 'parent' },
    });
}

// Phase Final Task 2: writeFlowGraphDelta RETIRED. The four
// graph relation tables no longer receive dual-write puts;
// graphDelta/revivals stay in document-pair bodies
// (SIDECAR-KEEP) feeding deriveFlowGraphStates. Flow lifecycle
// Phase Final Task 2: states ROW half stripped.

// The organization_id extraction/merge shape every document op
// below needs: the org-scoped store stamps organization_id from
// the verified token and re-validates through its own entity
// validator, so a fenced write's `doc.entity` never carries it;
// the below-facade seed path (no scoping wrapper) has no such
// stamp, so it embeds organization_id in the RAW request body
// instead, and this helper reads it straight back so the seed's
// write still carries it — inert for the fenced route
// (overwritten either way regardless of what this returns),
// load-bearing for the seed. Six sites now share this exact
// shape (ideas, projects, flows, records, record-attributes,
// objectives) — past the rule-of-three, so it is extracted
// once rather than duplicated a sixth time.
function documentOperationOrganization(
    body: Record<string, unknown>,
): Record<string, unknown> {
    const organizationId = body['organization_id'];
    return typeof organizationId === 'string'
        ? { organization_id: organizationId }
        : {};
}

// Idea document write (Decision 7): ONE shape serves create,
// edit, and transition — genesis is head-presence-defined (a
// fresh id's PUT simply finds no head, authoring the birth
// like any other transition). Phase Final Task 2: the ideas
// ROW half is stripped — the pair + states.postEvent commit as
// ONE transaction (states ROW half stripped — message plane
// only).
// WRITE_RESPONSE_SPECS successBody forms the wire
// bytes; the reconstructed return is for below-facade callers
// and type parity. `messagePair` is optional so the seed's
// below-facade call keeps compiling unchanged; the route always
// supplies one, since 'ideas/:id' is pair-wired and never
// bearer-exempt.
export async function postIdeaDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<IdeaEntity> {
    const doc = validateIdeaDocumentBody(withoutId(body));
    const entity = {
        ...doc.entity,
        ...documentOperationOrganization(body),
    } as unknown as Omit<IdeaEntity, 'id'>;
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return { id, ...entity };
}

// Project document write (Decision 7): ONE shape serves
// create, edit, and transition — genesis is head-presence-
// defined (a fresh id's PUT simply finds no head, authoring
// the birth like any other transition). Phase Final Task 2:
// the projects ROW half is stripped — the pair +
// states.postEvent commit as ONE transaction (states ROW half
// stripped — message plane only).
// WRITE_RESPONSE_SPECS successBody forms the wire
// bytes; the reconstructed return is for below-facade callers
// and type parity. `messagePair` is optional so the seed's
// below-facade call keeps compiling unchanged; the route always
// supplies one, since 'projects/:id' is pair-wired and never
// bearer-exempt.
export async function postProjectDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<ProjectEntity> {
    const doc = validateProjectDocumentBody(withoutId(body));
    const entity = {
        ...doc.entity,
        ...documentOperationOrganization(body),
    } as unknown as Omit<ProjectEntity, 'id'>;
    // Phase Final Task 2: projects ROW half stripped;
    // states ROW half stripped (message plane only).
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return { id, ...entity };
}

// Record document write (Decision 7, the fifth family): ONE
// shape serves create, edit, and transition — genesis is
// head-presence-defined, byte-identical to postIdeaDocumentOp/
// postProjectDocumentOp. UNLIKE those two, a record's genesis
// normally arrives through the composed create
// (postRecordWriteOp, POST .../record-types) rather than
// this PUT —
// this op's genesis arm exists for a live PUT-first flow.
// Phase Final Task 2: the records ROW half is stripped — the
// pair + states.postEvent commit as ONE transaction (states
// row half strips with the states-trace group).
// WRITE_RESPONSE_SPECS successBody forms the wire bytes; the
// reconstructed return is for below-facade callers and type
// parity. `messagePair` is optional so the seed's below-facade call
// keeps compiling; the route always supplies one.
export async function postRecordDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<RecordEntity> {
    const doc = validateRecordDocumentBody(withoutId(body));
    const entity = {
        ...doc.entity,
        ...documentOperationOrganization(body),
    } as unknown as Omit<RecordEntity, 'id'>;
    // Phase Final Task 2: records ROW half stripped;
    // states ROW half stripped (message plane only).
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return { id, ...entity };
}

// Idea submission write: a genesis-only document (an
// idea is submitted once per sid; no edit/transition case
// exists for this family). Phase Final Task 2: the
// idea_submissions ROW half is stripped — pure message-plane
// write (postFlowTagDocumentOp shape). WRITE_RESPONSE_SPECS
// successBody forms the wire bytes via ideaSubmissionEntityOf
// (GET derive). Exported so the seed can
// drive submission creation through the same op the route
// uses (Decision 6's below-facade carve-out). `messagePair` is
// optional so a future below-facade caller with no pair keeps
// compiling; the live route always supplies one, since
// 'ideas/:id/submissions/:sid' is pair-wired and never
// bearer-exempt.
export async function postIdeaSubmissionOp(
    db: DbAdapter,
    sid: Id,
    body: Record<string, unknown>,
    messagePair?: MessagePair,
): Promise<IdeaSubmissionEntity> {
    const entity = ideaSubmissionEntityOf({
        name: sid,
        messagePairId: sid,
        method: 'PUT',
        body: withoutId(body),
    });
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// The create's synthesized document body (Task 5): the SAME
// shape a live genesis PUT /flows/:id would carry — the flow's
// own five fields, the initial-state trio, the reduced graph
// (via reduceCreateGraphDelta, the ONE shared reduction the
// live route and the seed both call — never two hand-rolled
// constructions), and the two transitional decomposition
// sidecars (graphDelta verbatim; revivals empty — a fresh flow
// revives nothing). Exported so the seed's pass-1 pair
// body-builder (api/mock-data/seed-message-pairs.ts) calls this
// SAME function rather than reconstructing the document by
// hand. Entity fields are picked directly (mirroring
// flowEntityOf below) rather than spread from `b.flow` verbatim
// — the seed's own `b.flow` also carries a tolerated
// organization_id (validateFlowDocumentBody's optional extra)
// that must never leak into the byte-compared document, so both
// callers converge on the identical five-key shape regardless.
export function flowCreateDocumentBody(
    b: FlowCreateBody,
): Record<string, unknown> {
    return {
        name: pickString(b.flow, 'name'),
        is_locked: pickBoolean(b.flow, 'is_locked'),
        is_auto_layout: pickBoolean(b.flow, 'is_auto_layout'),
        is_auto_fit: pickBoolean(b.flow, 'is_auto_fit'),
        lock_timeout: pickNumber(b.flow, 'lock_timeout'),
        state: b.initialState,
        state_at: b.initialStateAt,
        state_event_id: b.initialStateEventId,
        graph: storedGraph(
            reduceCreateGraphDelta(b.graphDelta),
        ),
        graphDelta: b.graphDelta,
        revivals: [],
    };
}

// The three pairs the seed forms for one flow (pass 1,
// seed-message-pairs.ts): the operation pair, the flow
// document, and its project join, sharing one requestAt.
export interface FlowCreationMessagePairs {
    readonly operation: MessagePair;
    readonly document: MessagePair;
    readonly join: MessagePair;
}

// The seed's below-facade flow creation (Decision 6's
// carve-out): its pairs were formed before the rehearsal's
// writes, so it lands them as formed. A create submits
// every row; the live route lands through the former.
export async function postFlowCreationOp(
    db: DbAdapter,
    body: Record<string, unknown>,
    _actor: Id,
    messagePairs: FlowCreationMessagePairs,
): Promise<void> {
    validateFlowCreateBody(body);
    const rows = [
        messagePairs.operation,
        messagePairs.document,
        messagePairs.join,
    ];
    await runWrite(db, attemptFor(rows), rows);
}

// `view` is the write's transaction. On Postgres it holds
// the organization row shared, and every roster write takes
// it exclusive first, so the roster the law reads is the one
// the write lands against. Memory transactions run one at a
// time, so there the hold is only the existence check.
async function assertLiveFlowGraphWriteLaw(
    view: DbAdapter,
    organization: Id,
    graph: StoredGraph,
): Promise<void> {
    const [membershipHeads, ...programHeads] =
        await view.messagePairs.getCollectionHeadPairsBatch([
            organizationMembershipsRead(organization),
            ...PROGRAM_FAMILIES.map((family) =>
                organizationDocumentsRead(organization, family)
            ),
        ]);
    const aiHeads = programHeads[
        PROGRAM_FAMILIES.indexOf(AI_AGENTS_FAMILY)
    ];
    if (aiHeads === undefined) {
        throw new Error('no ai-agents program family');
    }
    const aiIds = liveDocumentIdsOf(aiHeads);
    const programIds = new Set(
        programHeads.flatMap((heads) => [
            ...liveDocumentIdsOf(heads),
        ]),
    );
    const accepted = headsAdmitting(
        membershipHeads!, { kind: 'state', state: 'accepted' },
    );
    const seated = new Set(accepted.map(
        (head) => membershipOfHead(head).identity_id,
    ));
    const liveAgentIds = new Set(
        [...aiIds].filter((id) => seated.has(id)),
    );
    assertFlowGraphWriteLaw(graph, programIds, liveAgentIds);
}

function flowGraphOf(graph: unknown): StoredGraph {
    return asStoredGraph(graph, 'FlowDocumentBody.graph');
}

// Flow document write (Decision 7, class B). Phase
// Final Task 2: flows + graph relation ROW halves stripped —
// the graph law's reads and the pair commit as ONE
// transaction. graphDelta/revivals stay in the
// document-pair body (SIDECAR-KEEP → deriveFlowGraphStates);
// graph is the client-authored snapshot carried on the pair
// for GET reassembly via flowEntityOf. UNLIKE ideas/projects,
// this op carries NO member_id ternary: flows mint a FRESH
// trio on every PUT (design decision 2). version-publish
// (flow_versions) is NOT part of this op — no writers remain.
// WRITE_RESPONSE_SPECS successBody forms the wire bytes; the
// reconstructed return is for below-facade callers and type
// parity. `messagePair` is optional so a below-facade caller with no
// pair keeps compiling; the live route always supplies one.
export async function postFlowDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
    organization?: Id,
): Promise<FlowEntity> {
    const doc = validateFlowDocumentBody(withoutId(body));
    const graph = flowGraphOf(doc.graph);
    const organizationId = requireOrganization(organization);
    const backed = backedWrite(db);
    const entity = {
        ...doc.entity,
        ...documentOperationOrganization(body),
    } as unknown as Omit<FlowEntity, 'id'>;
    // Phase Final Task 2: flows + graph ROW halves
    // stripped; states ROW half stripped (message plane only).
    // Revival states events dual-write until the
    // states-trace strip; pair body also carries
    // revivals for deriveFlowGraphStates (SIDECAR-KEEP).
    // The statement judges the received PUT's own tag.
    // Preconditions precede the content (RFC 9110 §13.2.2):
    // a latch the head already refuses skips the law, and
    // the statement answers it. A stale verdict stays stale:
    // pair ids are minted fresh, and a flow takes no DELETE
    // (pinned by that name in tests/api-ai-agents.test.ts).
    await backed.backend.transaction('readwrite', async (tx) => {
        // First: a roster write of this organization then
        // lands before the law's read or after this commit.
        await tx.holdOrganization(organizationId);
        const view = backed.clientOn(tx);
        if (messagePair === undefined) {
            await assertLiveFlowGraphWriteLaw(
                view, organizationId, graph,
            );
            return;
        }
        const head = await view.messagePairs.getHead(
            messagePair.path, messagePair.name,
        );
        if (!isStalePairLatch(messagePair, head)) {
            await assertLiveFlowGraphWriteLaw(
                view, organizationId, graph,
            );
        }
        await runWrite(
            view,
            attemptFor([messagePair]),
            [messagePair],
        );
    });
    return { id, ...entity };
}

// Undo-as-replay through the former (§1 C): the flow's
// restored state lands in-order on the client's tag. At
// exhaustion the flow's current state is the sibling, so
// the statement answers the head and stores nothing.
export async function postFlowUndoOp(
    db: DbAdapter,
    id: Id,
    organization: Id,
    messagePair: MessagePair,
    resolution: FlowUndoResolution,
    b: FlowUndoBody,
): Promise<void> {
    const { current, target } = resolution;
    const latches = latchesOf(
        entityTagsOf(messagePair), [current.id],
    );
    if (latches.kind === 'missing') {
        throw new ApiError(
            'If-Match is required for /flows/' + id,
            HTTP_PRECONDITION_REQUIRED,
        );
    }
    if (latches.kind === 'extra') {
        throw new ApiError(
            'If-Match names no document this operation'
                + ' derives from',
            HTTP_PRECONDITION_FAILED,
        );
    }
    const body = target === undefined
        ? current.body
        : undoneFlowBody(id, current, target, b);
    await runStateWrite(db, {
        kind: 'siblings',
        received: messagePair,
        siblings: [{
            method: 'PUT',
            path: canonicalPath(organization, '/flows/'),
            name: id,
            state: flowStoredEntityOf({
                name: id,
                messagePairId: current.id,
                method: 'PUT',
                body,
            }, organization),
            condition: {
                kind: 'in-order', head: latches.heads[0]!,
            },
        }],
        reader: { sees: 'whole' },
        answer: { kind: 'parent' },
    });
}

function undoneFlowBody(
    id: Id,
    current: DocumentMessagePair,
    target: DocumentMessagePair,
    b: FlowUndoBody,
): Record<string, unknown> {
    const currentGraph = asStoredGraph(
        current.body['graph'],
        'flows/:id/undo current.graph',
    );
    const targetGraph = asStoredGraph(
        target.body['graph'],
        'flows/:id/undo target.graph',
    );
    // graphDelta/revivals still computed for the document-pair
    // body (SIDECAR-KEEP → deriveFlowGraphStates); no row-plane
    // graph writer remains after writeFlowGraphDelta's strip.
    const delta = buildFlowGraphDelta(
        currentGraph, targetGraph, id,
        generateIdentifier, b.at,
    );
    const revivals = buildFlowGraphRevivals(
        currentGraph, targetGraph,
        generateIdentifier, b.at,
    );
    const flowFields = {
        name: pickString(target.body, 'name'),
        is_locked:
            pickBoolean(current.body, 'is_locked'),
        is_auto_layout:
            pickBoolean(
                current.body, 'is_auto_layout',
            ),
        is_auto_fit:
            pickBoolean(
                current.body, 'is_auto_fit',
            ),
        lock_timeout:
            pickNumber(target.body, 'lock_timeout'),
    };
    const documentBody = {
        ...flowFields,
        state: 'updated',
        state_at: b.at,
        state_event_id: b.eventId,
        graph: asObject(
            target.body['graph'],
            'flows/:id/undo target.graph',
        ),
        graphDelta: delta,
        revivals,
    };
    validateFlowDocumentBody(documentBody);
    return documentBody;
}

// The three pairs the seed forms for one objective (pass 1,
// seed-message-pairs.ts): the operation pair, the objective
// document, and its first revision, sharing one requestAt.
export interface ObjectiveCreationMessagePairs {
    readonly operation: MessagePair;
    readonly document: MessagePair;
    readonly revision: MessagePair;
}

// The shared BODY builders — the ONE-voice seam both the live
// route-inline formation (route('objectives', ...) below) and
// the seed's invocation construction
// (api/mock-data/seed-message-pairs.ts) consume — the
// recordDocumentBodyOf precedent.

// The wire body a live PUT objectives/:id would carry for
// this SAME write: the entity field (organization_id
// STRIPPED — the org rides the path) plus state mapped
// from the create body's initialState* — the
// recordDocumentBodyOf shape, so a synthesized document message pair
// is byte-indistinguishable from what a live PUT would have
// stored for the identical write.
export function objectiveDocumentBodyOf(
    createBody: ObjectiveCreateBody,
): Record<string, unknown> {
    const {
        organization_id: _organizationId, ...entity
    } = createBody.objective;
    return {
        ...entity,
        state: createBody.initialState,
    };
}

// The wire body a live PUT objectives/:id/revisions/:rid would
// carry for this SAME write: the create body's revision
// sub-object VERBATIM — already the exact {objective_id, name,
// description, member_id, at} shape validateObjectiveRevisionEntity
// admits (objective revisions carry no organization_id column at
// all), so no stripping is needed here.
export function objectiveRevisionBodyOf(
    createBody: ObjectiveCreateBody,
): Record<string, unknown> {
    return createBody.revision;
}

// The seed's below-facade objective creation (Decision 6's
// carve-out): its pairs were formed before the rehearsal's
// writes, so it lands them as formed. The genesis state
// folds onto the document via objectiveDocumentBodyOf; the
// live route lands through the former.
export async function postObjectiveCreationOp(
    db: DbAdapter,
    body: Record<string, unknown>,
    messagePairs: ObjectiveCreationMessagePairs,
): Promise<void> {
    validateObjectiveCreateBody(body);
    const pairs = [
        messagePairs.operation,
        messagePairs.document,
        messagePairs.revision,
    ];
    await runWrite(db, attemptFor(pairs), pairs);
}

// Objective document write — the fifth lifecycle-state family
// (states-document retirement). Phase Final Task 2: the
// objectives ROW half is stripped — pure message-plane write
// (postFlowTagDocumentOp shape). WRITE_RESPONSE_SPECS
// successBody forms the wire bytes; the reconstructed return
// is for below-facade callers and type parity.
// validateObjectiveDocumentBody admits entity field plus
// state; Task 1 widens the gate only — state-event
// minting lands with later tasks. `messagePair` is optional so a
// future below-facade caller keeps compiling; the live route
// always supplies one, since 'objectives/:id' is pair-wired
// and never bearer-exempt. The actor parameter is spelled
// `_actor` while state-event authorship is still pending.
export async function postObjectiveDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<ObjectiveEntity> {
    const doc = validateObjectiveDocumentBody(withoutId(body));
    const entity = {
        ...doc.entity,
        ...documentOperationOrganization(body),
    } as unknown as Omit<ObjectiveEntity, 'id'>;
    // Phase Final Task 2: objectives ROW half stripped.
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return { id, ...entity };
}

// The wire body a synthesized PUT identities/:id carries:
// `kind` alone, as every identity body is. The identity
// kind is a server-supplied fact the caller pins, never
// read off a request body — the builder the seed uses.
export function identityDocumentBodyOf(
    kind: IdentityKind,
): Record<string, unknown> {
    return { kind };
}

// The create's gate: a flow that names a record type
// requires an instance of a joined type, and a flow that
// names none takes none. Any joined type is accepted, as
// the binding op accepts it.
function birthBindingOf(
    joinedTypeIds: readonly Id[],
    instance: WorkOrderCreateInstance,
): BirthBinding {
    if (instance.kind === 'absent') {
        if (joinedTypeIds.length > 0) {
            throw new ValidationError(
                'WorkOrderCreateBody.instance is required:'
                + ' the flow names a record type',
            );
        }
        return { kind: 'unbound' };
    }
    if (!joinedTypeIds.includes(instance.binding.recordTypeId)) {
        throw new ValidationError(
            'record_type_id is not joined to'
            + ' the work order\'s flow',
        );
    }
    return { kind: 'bound', ...instance.binding };
}

// Work-order creation (§5): one version carrying its two
// births, start and post-start, and the creator's claim
// when the body carries a third, the flow join, and — on a
// flow that names a record type — the empty instance the
// work order is born bound to, in one statement. Each
// declares its genesis, so a resent create answers 409 and
// stores nothing, and so does one whose instance id is
// already written; a retired instance name stays retired
// (410). The creator's claim asks the claim's rule of the
// post-start step in the body's own graph: refused, the
// create is 403 and stores nothing, before the statement,
// so a refused create sent again is 403 again. The flow's
// record joins, the type, and the memberships are read
// before the statement. Every event is authored by the
// verified caller.
export async function postWorkOrderCreationOp(
    db: DbAdapter,
    body: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair | undefined,
    organization: Id | undefined,
    roles: readonly string[],
): Promise<void> {
    const org = requireOrganization(organization);
    const b = validateWorkOrderCreateBody(body);
    const fields = validateWorkOrderDocumentBody(
        withoutId(b.workOrder),
    ).entity;
    const graph = asWorkOrderFlowGraph(
        fields.flow_graph, 'WorkOrderCreateBody',
    );
    validateFlowWorkOrderEntity(b.flowWorkOrder);
    const flowId = pickString(b.flowWorkOrder, 'flow_id');
    const binding = birthBindingOf(
        (await deriveFlowRecords(db, org, flowId)).map(
            (join) => join.record_id,
        ),
        b.instance,
    );
    if (binding.kind === 'bound') {
        await requireRecordTypeExists(
            db, org, binding.recordTypeId,
        );
    }
    if (b.states.length === 3) {
        await admitClaimant(
            db, org, roles, actor, graph.nodes, b.states[1]!,
        );
    }
    await runStateWrite(db, {
        kind: 'siblings',
        received: requirePair(messagePair),
        siblings: [
            {
                method: 'PUT',
                path: canonicalPath(org, '/work-orders/'),
                name: b.id,
                state: createdVersion({
                    id: b.id,
                    organization_id: org,
                    fields,
                    births: b.stateEventIds.map(
                        (id, i) => ({
                            id,
                            state: b.states[i]!,
                            at: b.stateEventAts[i]!,
                        }),
                    ),
                    creator: actor,
                    lockTimeoutSeconds: graph.lockTimeout,
                    binding,
                }),
                condition: {
                    kind: 'genesis', declarer: 'handler',
                },
            },
            {
                method: 'PUT',
                path: canonicalPath(
                    org, '/flows/' + flowId + '/work-orders/',
                ),
                name: b.flowWorkOrderId,
                state: {
                    ...flowWorkOrderEntityOf({
                        name: b.flowWorkOrderId,
                        messagePairId: b.flowWorkOrderId,
                        method: 'PUT',
                        body: b.flowWorkOrder,
                    }),
                },
                condition: {
                    kind: 'genesis', declarer: 'handler',
                },
            },
            ...(binding.kind === 'bound'
                ? [{
                    method: 'PUT' as const,
                    path: instancesUriPrefix(
                        org, binding.recordTypeId,
                    ),
                    name: binding.instanceId,
                    state: instanceStateOf(
                        org, binding.recordTypeId,
                        binding.instanceId, [],
                    ),
                    // Tombstone-wins, the instance
                    // family's rule: a retired name
                    // never comes back.
                    condition: {
                        kind: 'never-written' as const,
                        declarer: 'handler' as const,
                    },
                }]
                : []),
        ],
        reader: { sees: 'whole' },
        answer: { kind: 'created', location: b.id },
    });
}

// Whether the caller may operate on the head it is given;
// it refuses by throwing.
type WorkOrderAdmission = (head: WorkOrderVersion) => Promise<void>;

const ADMIT_EVERY_MEMBER: WorkOrderAdmission = async () => {};

// The claim's admission, and the create's when it carries
// the creator's claim: the one rule, asked of the step on
// the organization's accepted memberships as read now.
async function admitClaimant(
    db: DbAdapter,
    organization: Id,
    roles: readonly string[],
    actor: Id,
    nodes: readonly GraphNode[],
    nodeId: Id,
): Promise<void> {
    const admitted = mayClaim(
        nodes, nodeId,
        await currentMemberIdsAt(db, organization),
        {
            identityId: actor,
            isOrganizationAdmin: roles.includes('admin'),
        },
    );
    if (!admitted) {
        throw new ApiError(
            'work order is not assigned to you', HTTP_FORBIDDEN,
        );
    }
}

// Claim, release, and binding (§5): each reads the head,
// matches the client's tag to it, and lands the next
// version in order on that head. The statement judges the
// latch. `validate` forms the operation's input once the
// fence has passed, so a malformed body answers 400 whatever
// its tag; `next` may refuse from the head it is given.
// `admit` judges the caller on the head it read, after the
// 428 and before either 412, so a refused caller is 403
// whatever its tag (RFC 9110 §13.2.1). A tag naming another
// head is then refused by the statement.
async function workOrderOperation<Input>(
    db: DbAdapter,
    organization: Id,
    roles: readonly string[],
    workOrderId: Id,
    messagePair: MessagePair,
    admit: WorkOrderAdmission,
    validate: () => Input,
    next: (
        head: WorkOrderVersion,
        input: Input,
    ) => WorkOrderVersion | Promise<WorkOrderVersion>,
): Promise<void> {
    const head = await workOrderHeadFor(
        db, organization, workOrderId,
    );
    if (head === null) {
        throw await missedReadError(
            db, workOrderId, organization, 'work_orders',
        );
    }
    const input = validate();
    const latches = latchesOf(
        entityTagsOf(messagePair), [head.pair.id],
    );
    if (latches.kind === 'missing') {
        throw new ApiError(
            'If-Match is required for '
                + head.pair.path + workOrderId,
            HTTP_PRECONDITION_REQUIRED,
        );
    }
    await admit(head.version);
    if (latches.kind === 'extra') {
        throw new ApiError(
            'If-Match names no document this operation'
                + ' derives from',
            HTTP_PRECONDITION_FAILED,
        );
    }
    const latch = latches.heads[0]!;
    await runStateWrite(db, {
        kind: 'siblings',
        received: messagePair,
        siblings: [{
            method: 'PUT',
            path: head.pair.path,
            name: workOrderId,
            state: latch === head.pair.id
                ? await next(head.version, input)
                : head.version,
            condition: { kind: 'in-order', head: latch },
        }],
        reader: await workOrderValueReader(db, organization, roles),
        answer: { kind: 'parent' },
    });
}

// Claim a work order. A live claim by another member is a
// 409 from the head; the holder resending its claim is the
// head, so nothing lands. A lapsed claim is recorded as
// expired, authored by its holder, before the new claim.
export async function postWorkOrderClaimOp(
    db: DbAdapter,
    workOrderId: Id,
    body: Record<string, unknown>,
    actor: Id,
    organization: Id,
    roles: readonly string[],
    messagePair: MessagePair | undefined,
): Promise<void> {
    const claim = validateWorkOrderClaimBody(body);
    const received = requirePair(messagePair);
    await workOrderOperation(
        db, organization, roles, workOrderId, received,
        (version) => admitClaimant(
            db, organization, roles, actor,
            asWorkOrderFlowGraph(
                version.flow_graph, 'work_orders.flow_graph',
            ).nodes,
            version.state,
        ),
        () => claim,
        (head) => {
            const change = claimedVersion(head, {
                member: actor,
                claimEventId: claim.claimEventId,
                claimAt: claim.claimAt,
                expireEventId: claim.expireEventId,
                expireAt: claim.expireAt,
                expiresAt: claim.expiresAt !== undefined
                    ? claim.expiresAt
                    : addUtcSeconds(
                        claim.claimAt,
                        asWorkOrderFlowGraph(
                            head.flow_graph,
                            'work_orders.flow_graph',
                        ).lockTimeout,
                    ),
                now: received.requestAt,
            });
            if (change.kind === 'held') {
                throw new ApiError(
                    'work order is already claimed',
                    HTTP_CONFLICT,
                );
            }
            return change.version;
        },
    );
}

// DELETE work-orders/:id/claim releases the live claim: an
// operation on the work order, answering its state. The
// release event takes the DELETE's own id and arrival. With
// no live claim the version is the head, and nothing lands.
// A live claim held by another member is released only by an
// organization admin; any other member gets a 403.
export async function deleteWorkOrderClaimOp(
    db: DbAdapter,
    workOrderId: Id,
    actor: Id,
    organization: Id,
    roles: readonly string[],
    messagePair: MessagePair | undefined,
): Promise<void> {
    const received = requirePair(messagePair);
    await workOrderOperation(
        db, organization, roles, workOrderId, received,
        // 403 follows 428 and precedes 412.
        async (head) => {
            if (
                head.claim !== undefined
                && isClaimUnlapsedAt(
                    head.claim, received.requestAt,
                )
                && head.claim.member_id !== actor
                && !roles.includes('admin')
            ) {
                throw new ApiError(
                    'only the holder or an organization admin'
                        + ' can release a claim',
                    HTTP_FORBIDDEN,
                );
            }
        },
        () => ({
            eventId: received.id,
            member: actor,
            at: received.requestAt,
            now: received.requestAt,
        }),
        (head, release) => releasedVersion(head, release),
    );
}

// W10 required-at-exit: every gate-tier leave of a node
// with isRequired refs validates MERGED state (head +
// this delta). Unbound → 400 naming the bind (A3).
// Preloaded values and schema reuse the value-bearing
// path's already-read rows (ONE head read).
async function assertRequiredAttributesAtExit(
    db: DbAdapter,
    organization: Id,
    version: WorkOrderVersion,
    delta: {
        readonly set: readonly {
            readonly attribute_id: string;
            readonly value: string;
        }[];
        readonly clear: readonly string[];
    },
    preloaded?: {
        headValues: readonly InstanceValue[];
        attributesById: ReadonlyMap<
            string, AttributeSchemaRow
        >;
    },
): Promise<void> {
    const graph = asWorkOrderFlowGraph(
        version.flow_graph, 'work_orders.flow_graph',
    );
    const nodeId = version.state;
    const node = graph.nodes.find(
        (candidate) => candidate.id === nodeId,
    );
    if (node === undefined) {
        return;
    }
    const required = node.attributes.filter(
        (ref) => ref.isRequired,
    );
    if (required.length === 0) {
        return;
    }
    if (
        version.instance_id === undefined
        || version.record_type_id === undefined
    ) {
        throw new ValidationError(
            'work order has no instance binding',
        );
    }
    let headValues = preloaded?.headValues;
    let attributesById = preloaded?.attributesById;
    if (headValues === undefined) {
        const head = await deriveInstanceHead(
            db, organization,
            version.record_type_id, version.instance_id,
        );
        headValues = head?.values ?? [];
    }
    if (attributesById === undefined) {
        attributesById = await loadAttributeSchemaById(
            db, organization, version.record_type_id,
        );
    }
    const merged = mergeInstanceValues(
        headValues, {
            set: delta.set,
            clear: delta.clear,
        },
    );
    const present = new Map<string, string>();
    for (const entry of merged) {
        present.set(entry.attribute_id, entry.value);
    }
    const missing: string[] = [];
    for (const ref of required) {
        const value = present.get(ref.attributeId);
        if (value === undefined || value === '') {
            const row = attributesById.get(
                ref.attributeId,
            );
            missing.push(
                row !== undefined
                    ? row.name
                    : ref.attributeId,
            );
        }
    }
    if (missing.length > 0) {
        throw new ValidationError(
            'required attribute(s) missing at exit: '
            + missing.join(', '),
        );
    }
}

// One transition lands one work-order version and, when it
// bears values, the bound instance's revision, in one
// statement (§5). The work order is the parent; the tags
// latch the documents the transition derives from, parent
// first (Interpretation J). An instance revision equal to
// its head still latches it: the statement judges its tag
// and skips the matched row (§7).
async function landWorkOrderTransition(
    db: DbAdapter,
    head: {
        readonly version: WorkOrderVersion,
        readonly pair: VisiblePair,
    },
    messagePair: MessagePair,
    event: Parameters<typeof transitionedVersion>[1],
    instance:
        | { readonly kind: 'none' }
        | {
            readonly kind: 'revised',
            readonly head: VisiblePair,
            readonly state: Record<string, unknown>,
        },
    tags: readonly string[],
    reader: Reader,
): Promise<void> {
    const documents = instance.kind === 'none'
        ? [head.pair.id]
        : [head.pair.id, instance.head.id];
    const latches = latchesOf(tags, documents);
    if (latches.kind === 'missing') {
        throw new ApiError(
            'If-Match is required for '
                + latches.documents.map((index) => index === 0
                    ? head.pair.path + head.version.id
                    : 'the bound instance').join(' and '),
            HTTP_PRECONDITION_REQUIRED,
        );
    }
    if (latches.kind === 'extra') {
        throw new ApiError(
            'If-Match names no document this operation'
                + ' derives from',
            HTTP_PRECONDITION_FAILED,
        );
    }
    const workOrder = {
        method: 'PUT' as const,
        path: head.pair.path,
        name: head.version.id,
        state: transitionedVersion(head.version, event),
    };
    const latch = latches.heads[0]!;
    await runStateWrite(db, {
        kind: 'siblings',
        received: messagePair,
        siblings: instance.kind === 'none'
            ? [{
                ...workOrder,
                condition: { kind: 'in-order', head: latch },
            }]
            : [
                {
                    ...workOrder,
                    condition: {
                        kind: 'in-order',
                        head: latch,
                        read: head.pair,
                    },
                },
                {
                    method: 'PUT',
                    path: instance.head.path,
                    name: instance.head.name,
                    state: instance.state,
                    condition: {
                        kind: 'in-order',
                        head: latches.heads[1]!,
                    },
                },
            ],
        reader,
        answer: { kind: 'parent' },
    });
}

// The release a transition carries, as the version records
// it.
function transitionReleaseOf(
    release: WorkOrderTransitionRelease | null,
): Parameters<typeof transitionedVersion>[1]['release'] {
    return release === null
        ? { kind: 'kept' }
        : { kind: 'released', id: release.id, at: release.at };
}

// The event's field values, from the instance delta it
// carries: a set row per value, a clear row per attribute.
function deltaFieldValueEntities(
    set: readonly { attribute_id: string, value: string }[],
    clear: readonly string[],
): TransitionFieldValueEntity[] {
    return [
        ...set.map((entry) => ({
            id: entry.attribute_id,
            attribute_id: entry.attribute_id,
            value: entry.value,
        })),
        ...clear.map((attributeId):
            TransitionFieldValueEntity => ({
            id: attributeId,
            attribute_id: attributeId,
            cleared: true,
        })),
    ].sort(byIdAscending);
}

// The work order's head, or its miss.
async function requireWorkOrderHead(
    db: DbAdapter,
    organization: Id,
    workOrderId: Id,
): Promise<{
    readonly version: WorkOrderVersion,
    readonly pair: VisiblePair,
}> {
    const head = await workOrderHeadFor(
        db, organization, workOrderId,
    );
    if (head === null) {
        throw await missedReadError(
            db, workOrderId, organization, 'work_orders',
        );
    }
    return head;
}

// Transition a work order along an edge (§5). A pure move
// latches the work order; a value-bearing one also latches
// the bound instance and revises it in the same statement.
// The checks run in their covenant order: the fence, the
// binding, ACL, constraints, then required-at-exit against
// the head's own frozen graph. Authorship is the verified
// caller's.
export async function postWorkOrderTransitionOp(
    db: DbAdapter,
    workOrderId: Id,
    body: Record<string, unknown>,
    actor: Id,
    organization: Id,
    roles: readonly string[],
    messagePair: MessagePair | undefined,
): Promise<void> {
    const validated = validateWorkOrderTransitionBody(body);
    if (validated.kind !== 'instance') {
        throw new Error(
            'the gate admitted a retired transition body',
        );
    }
    const received = requirePair(messagePair);
    const head = await requireWorkOrderHead(
        db, organization, workOrderId,
    );
    const event = {
        eventId: validated.transitionEventId,
        targetState: validated.targetState,
        member: actor,
        at: validated.transitionAt,
        fieldValueEntities: deltaFieldValueEntities(
            validated.set, validated.clear,
        ),
        release: transitionReleaseOf(validated.release),
    };
    const valueBearing =
        validated.set.length + validated.clear.length > 0;
    if (!valueBearing) {
        await assertRequiredAttributesAtExit(
            db, organization, head.version,
            { set: [], clear: [] },
        );
        await landWorkOrderTransition(
            db, head, received, event, { kind: 'none' },
            entityTagsOf(received),
            await workOrderValueReader(db, organization, roles),
        );
        return;
    }
    const typeId = head.version.record_type_id;
    const instanceId = head.version.instance_id;
    if (typeId === undefined || instanceId === undefined) {
        throw new ValidationError(
            'work order has no instance binding',
        );
    }
    if (
        instanceId !== validated.instanceId
        || typeId !== validated.recordTypeId
    ) {
        throw new ValidationError(
            'instance_id/record_type_id do not match'
            + ' the work order\'s binding',
        );
    }
    const instanceHead = await db.messagePairs.getHeadPair(
        instancesUriPrefix(organization, typeId), instanceId,
    );
    if (instanceHead === null || instanceHead.method !== 'PUT') {
        throw new ApiError(
            'If-Match does not match the current instance at '
                + '/organizations/' + organization
                + '/record-types/' + typeId
                + '/instances/' + instanceId,
            HTTP_PRECONDITION_FAILED,
        );
    }
    const headValues = revisionValuesOf(
        bodyOf(instanceHead.response),
    );
    const attributesById = await loadAttributeSchemaById(
        db, organization, typeId,
    );
    assertWritableAttributeIds(
        [
            ...validated.set.map((entry) => entry.attribute_id),
            ...validated.clear,
        ],
        attributesById,
        roles,
    );
    validateInstanceValues(validated.set, attributesById);
    await assertRequiredAttributesAtExit(
        db, organization, head.version,
        { set: validated.set, clear: validated.clear },
        { headValues, attributesById },
    );
    await landWorkOrderTransition(
        db, head, received, event,
        {
            kind: 'revised',
            head: instanceHead,
            state: instanceStateOf(
                organization, typeId, instanceId,
                mergeInstanceValues(headValues, {
                    set: validated.set,
                    clear: validated.clear,
                }),
            ),
        },
        entityTagsOf(received),
        await workOrderValueReader(db, organization, roles),
    );
}

// A seeded historical move (W10: historical seed moves are
// not re-gated): no ACL, constraint, or required-at-exit
// check, and no instance read. No client sends the seed a
// tag, so the handler latches the head it read
// (Interpretation N). A legacy body's values are recorded
// on its own event.
export async function postSeedWorkOrderTransitionOp(
    db: DbAdapter,
    organization: Id,
    workOrderId: Id,
    body: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair,
): Promise<void> {
    const validated = validateWorkOrderTransitionBody(body);
    const head = await requireWorkOrderHead(
        db, organization, workOrderId,
    );
    await landWorkOrderTransition(
        db, head, messagePair,
        {
            eventId: validated.transitionEventId,
            targetState: validated.targetState,
            member: actor,
            at: validated.transitionAt,
            fieldValueEntities: validated.kind === 'legacy'
                ? validated.fieldValues.map((row) => ({
                    id: row.id,
                    attribute_id: pickString(
                        row.fields, 'attribute_id',
                    ),
                    value: pickString(row.fields, 'value'),
                })).sort(byIdAscending)
                : deltaFieldValueEntities(
                    validated.set, validated.clear,
                ),
            release: transitionReleaseOf(validated.release),
        },
        { kind: 'none' },
        [head.pair.id],
        { sees: 'whole' },
    );
}

// Bind a work order to one org-owned instance of one record
// type (spec W1). Claim-agnostic (A7). The covenant ladder
// is fence → body → instance → join → 409: the instance
// miss is EntityNotFoundError, never missedReadError (a
// foreign 403 would be an existence oracle; W1 / W7). A
// rebind to another instance is 409; the same binding is
// the head, so nothing lands.
export async function postWorkOrderBindingOp(
    db: DbAdapter,
    workOrderId: Id,
    body: Record<string, unknown>,
    _actor: Id,
    organization: Id,
    roles: readonly string[],
    messagePair: MessagePair | undefined,
): Promise<void> {
    await workOrderOperation(
        db, organization, roles, workOrderId,
        requirePair(messagePair),
        ADMIT_EVERY_MEMBER,
        () => validateWorkOrderBindingBody(body),
        async (head, bind) => {
            const instance = await deriveInstanceHead(
                db, organization,
                bind.recordTypeId, bind.instanceId,
            );
            if (instance === undefined) {
                throw new EntityNotFoundError(
                    'record_instances', bind.instanceId,
                );
            }
            const chain = await recordTypeIdsForWorkOrder(
                db, organization, workOrderId,
            );
            if (
                chain === null
                || !chain.recordTypeIds.includes(
                    bind.recordTypeId,
                )
            ) {
                throw new ValidationError(
                    'record_type_id is not joined to'
                    + ' the work order\'s flow',
                );
            }
            const change = boundVersion(
                head, bind.instanceId, bind.recordTypeId,
            );
            if (change.kind === 'rebound') {
                throw new ApiError(
                    'work order is already bound to'
                    + ' a different instance',
                    HTTP_CONFLICT,
                );
            }
            return change.version;
        },
    );
}

// Work-order document PUT (§1): the request's fields over
// the head's facets, with no event of its own. Only the
// POST creates, so a conditional PUT on an absent work
// order is the head read's miss, 404, whichever
// conditional it carries (RFC 9110 §13.2.1); a foreign
// path is the fence's 403 before this runs. Its own tag
// latches it; If-None-Match: * on a work order that
// exists is the statement's 412.
export async function postWorkOrderDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair: MessagePair | undefined,
    organization: Id | undefined,
    roles: readonly string[],
): Promise<void> {
    const org = requireOrganization(organization);
    const fields = validateWorkOrderDocumentBody(
        withoutId(body),
    ).entity;
    const head = await requireWorkOrderHead(db, org, id);
    await runStateWrite(db, {
        kind: 'own',
        received: requirePair(messagePair),
        state: fieldsVersion(head.version, fields),
        reader: await workOrderValueReader(db, org, roles),
    });
}

// Flow work-order join document write. Phase Final Task 2:
// the flow_work_orders ROW half is stripped — pure message-plane
// write. WRITE_RESPONSE_SPECS successBody forms the wire
// bytes; the reconstructed return is for below-facade
// callers and type parity. `messagePair` is optional. The actor
// parameter is spelled `_actor`: no state event here to author.
async function postFlowWorkOrderDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<FlowWorkOrderEntity> {
    const entity = flowWorkOrderEntityOf({
        name: id,
        messagePairId: id,
        method: 'PUT',
        body: withoutId(body),
    });
    // Phase Final Task 2: flow_work_orders ROW half stripped.
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// Flow record join document write. Phase Final Task 2: the
// flow_records ROW half is stripped — pure message-plane write
// (postFlowWorkOrderDocumentOp shape). WRITE_RESPONSE_SPECS
// successBody forms the wire bytes; the reconstructed return
// is for below-facade callers and type parity. `messagePair` is
// optional. The actor parameter is spelled `_actor`: no state
// event here to author. `organization` is the verified token
// claim the record probe reads in.
export async function postFlowRecordDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    organization: Id,
    messagePair?: MessagePair,
): Promise<FlowRecordEntity> {
    const entity = flowRecordEntityOf({
        name: id,
        messagePairId: id,
        method: 'PUT',
        body: withoutId(body),
    });
    const recordsPrefix = recordTypesUriPrefix(organization);
    // Phase Final Task 2: flow_records ROW half stripped.
    // Record miss is EntityNotFoundError (404) —
    // never missedReadError (would 403 foreign and
    // create an existence oracle; W1 / W7), the
    // work-order binding's instance-probe posture.
    const recordHead = await db.readTransaction(
        async (view) => deriveDocumentsAt(
            await view.messagePairs.getDocumentHistory(
                recordsPrefix, entity.record_id,
            ),
            recordsPrefix,
        ).get(entity.record_id),
    );
    if (recordHead === undefined) {
        throw new EntityNotFoundError(
            'records', entity.record_id,
        );
    }
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// Flow tag document write — the codebase's FIRST message-plane-ONLY
// write (Phase 14 Task 9): no table, no row, no dual-write. The
// pair alone carries everything (path/name encode the
// document; the stored request's method distinguishes a PUT tag
// from a DELETE tombstone), so this op needs neither `id`
// nor `body` — the
// SAME shape identity-tokens/:id's own pair-only PUT rides (Phase
// 13 Task 9). `messagePair` is optional so a below-facade caller with no
// pair keeps compiling; ZERO seed tags means no such caller
// exists today (Step 0), but the shape stays uniform with every
// sibling op above.
export async function postFlowTagDocumentOp(
    db: DbAdapter,
    messagePair?: MessagePair,
): Promise<void> {
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return;
}

// Objective baseline-score document write. Phase Final Task 2:
// the project_objective_baseline_scores ROW half is stripped —
// pure message-plane write (postIdeaSubmissionOp shape).
// WRITE_RESPONSE_SPECS successBody forms the wire bytes.
// Exported so the seed can drive the same write path (Decision
// 6's below-facade carve-out). `messagePair` is optional so a
// below-facade caller with no pair keeps compiling; the live
// route always supplies one. `_actor` is unused: there is no
// state event here to author.
export async function postBaselineScoreDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<
    ProjectObjectiveBaselineScoreEntity
> {
    const entity = scoreEntityOf({
        name: id,
        messagePairId: id,
        method: 'PUT',
        body: withoutId(body),
    });
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// Objective actual-score document write. Phase Final Task 2:
// the project_objective_actual_scores ROW half is stripped —
// pure message-plane write, byte-twin of
// postBaselineScoreDocumentOp. WRITE_RESPONSE_SPECS forms the
// wire bytes. `_actor` is unused: no state event to author.
export async function postActualScoreDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<ProjectObjectiveActualScoreEntity> {
    const entity = scoreEntityOf({
        name: id,
        messagePairId: id,
        method: 'PUT',
        body: withoutId(body),
    });
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

export const ADDRESS_FROZEN =
    'the address cannot be changed here';

// What a PII slot holds: '' each when its head is absent or
// a DELETE, else the head PUT's, normalized.
function livePiiOf(
    id: Id,
    head: VisiblePair | null,
): Omit<IdentityPiiEntity, 'id'> {
    if (head === null || head.method === 'DELETE') {
        return { name: '', email: '', phone: '', bio: '' };
    }
    return piiEntityOf(id, headDocumentOf(head));
}

// The route's PUT. The address is frozen, since a changed
// address plus forgot password is a takeover: a body whose
// normalized address is not the slot's live one is 409, for
// every caller, and an empty slot admits only ''. It reads
// no other identity, so the answer never says whether an
// address is in use. Preconditions precede the content (RFC
// 9110 §13.2.2): a latch the head read refuses is answered
// as the statement answers it, and never written, so only
// an address the freeze admitted reaches the statement.
// Whatever lands in between, a PUT can land only the
// address that read saw, or '' where it saw none. An
// address that is no mailbox is 400 before any read, so
// that answer says nothing of what is stored. The name, the
// phone, and the bio are judged last, each against what the
// slot holds; the gate admits only the slot's self or an
// organization admin, who may read it. '' is no name: a
// slot that holds it may keep it, and no slot that holds a
// name is emptied.
export async function putIdentityPii(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair | undefined,
): Promise<IdentityPiiEntity> {
    const entity = piiEntityOf(id, {
        name: PII_DOCUMENT_NAME,
        messagePairId: id,
        method: 'PUT',
        body: withoutId(body),
    });
    assertStorableAddress(entity.email);
    const head = await db.messagePairs.getHeadPair(
        identityPrefixFor(id), PII_DOCUMENT_NAME,
    );
    if (
        messagePair !== undefined
        && isStalePairLatch(messagePair, head)
    ) {
        staleAnswerAhead(messagePair);
        return entity;
    }
    const live = livePiiOf(id, head);
    if (entity.email !== live.email) {
        throw new ApiError(ADDRESS_FROZEN, HTTP_CONFLICT);
    }
    assertStorableText(
        entity.name, live.name, displayNameOf, PERSON_NAME_REFUSED,
    );
    assertStorableText(
        entity.phone, live.phone, phoneOf, PHONE_REFUSED,
    );
    assertStorableText(entity.bio, live.bio, bioOf, BIO_REFUSED);
    return postIdentityPiiDocumentOp(
        db, id, body, actor, messagePair,
    );
}
// Identity PII document write — Phase Final Task 2: the
// identity_pii ROW half is stripped — pure message-plane write.
// No states interaction. `messagePair` is optional so a below-
// facade caller keeps compiling; the live route always
// supplies one. The seed lands each address through here,
// so the address gate is here too: the seed is no way
// around it.
export async function postIdentityPiiDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<IdentityPiiEntity> {
    const entity = piiEntityOf(id, {
        name: PII_DOCUMENT_NAME,
        messagePairId: id,
        method: 'PUT',
        body: withoutId(body),
    });
    assertStorableAddress(entity.email);
    // Phase Final Task 2: identity_pii ROW half stripped.
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// Identity document write — Phase Final Task 2: the
// identities ROW half is stripped — pure message-plane write.
// No states interaction. `messagePair` is optional so a below-
// facade caller keeps compiling; the live route always
// supplies one.
export async function postIdentityDocumentOp(
    db: DbAdapter,
    _id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<IdentityEntityFields> {
    const entity = withoutId(body) as unknown as
        IdentityEntityFields;
    // Phase Final Task 2: identities ROW half stripped.
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

export const KIND_FROZEN = 'the kind cannot be changed';

// The route's PUT. An identity's kind is frozen, since a
// person made a service could have keys registered in their
// name (requireServiceIdentity) and be signed in as by
// client_credentials, with their roles in every
// organization; and a session that names no credential is
// honored only for a service. A body whose kind is not the
// live head's is 409, for every caller; a PUT over no head
// takes either. Preconditions precede the content (RFC 9110
// §13.2.2), as at the PII PUT: a latch the head read refuses
// is answered as the statement answers it, and never
// written. Nothing else writes over an identity's head: the
// seed, the members statement, and the invitation each land
// a genesis. So the kind this read
// sees is the kind of every head the statement can land
// over.
export async function putIdentityDocument(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair | undefined,
): Promise<IdentityEntityFields> {
    const entity = withoutId(body) as unknown as
        IdentityEntityFields;
    const head = await db.messagePairs.getHeadPair(
        canonicalPath(undefined, '/identities/'), id,
    );
    if (
        messagePair !== undefined
        && isStalePairLatch(messagePair, head)
    ) {
        staleAnswerAhead(messagePair);
        return entity;
    }
    if (
        head !== null
        && head.method === 'PUT'
        && headDocumentOf(head).body['kind'] !== entity.kind
    ) {
        throw new ApiError(KIND_FROZEN, HTTP_CONFLICT);
    }
    return postIdentityDocumentOp(db, id, body, actor, messagePair);
}

// An AI or service member's PUT: the family's miss first,
// then a changed name is judged against the one the head
// holds (assertStorableText).
function memberDocumentEdit(
    wiring: DocumentFamilyWiring,
    refusal: string,
): PutHandler {
    const edit = documentEditHandler(wiring);
    return async (
        db, params, body, actor, messagePair, organization,
        ...rest
    ) => {
        const head = await db.messagePairs.getHeadPair(
            canonicalPath(
                requireOrganization(organization),
                '/' + wiring.family + '/',
            ),
            entityIdParam(wiring, params),
        );
        if (head !== null) {
            assertStorableText(
                pickString(withoutId(body), 'name').trim(),
                pickString(headDocumentOf(head).body, 'name').trim(),
                displayNameOf,
                refusal,
            );
        }
        return edit(
            db, params, body, actor, messagePair, organization,
            ...rest,
        );
    };
}

// AI-agent document write — message-plane only. It writes
// the AI member document alone; the statement writes its
// identity and membership. `messagePair` is optional so a
// below-facade caller keeps compiling.
export async function postAiAgentDocumentOp(
    db: DbAdapter,
    _id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<Omit<AIAgentEntity, 'id'>> {
    const entity = withoutId(body) as unknown as
        Omit<AIAgentEntity, 'id'>;
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// Service document write — message-plane only. It writes the
// service member document alone; the statement writes its
// identity and membership. `messagePair` is optional so a
// below-facade caller keeps compiling.
export async function postServiceDocumentOp(
    db: DbAdapter,
    _id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<Omit<ServiceEntity, 'id'>> {
    const entity = withoutId(body) as unknown as
        Omit<ServiceEntity, 'id'>;
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// Identity credential document write — Phase Final Task 2:
// the identity_credentials ROW half is stripped — pure
// message-plane write. No states interaction. A below-facade
// caller passes no `messagePair` and stores nothing.
export async function postIdentityCredentialDocumentOp(
    db: DbAdapter,
    _id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<Omit<IdentityCredentialEntity, 'id'>> {
    const entity = withoutId(body) as unknown as
        Omit<IdentityCredentialEntity, 'id'>;
    // Phase Final Task 2: identity_credentials ROW half
    // stripped.
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// Client-registration document write (clients elimination) —
// pure message-plane write, the postIdentityCredentialDocumentOp
// shape: Supersedes-chained appendMessagePairOnce. `messagePair`
// is optional so a below-facade caller keeps compiling; the
// live route always supplies one. WRITE_RESPONSE_SPECS
// successBody forms the wire bytes via registrationEntityOf
// (GET derive). DELETE stays a marked tombstone (append).
export async function postClientRegistrationDocumentOp(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<ClientRegistrationEntity> {
    const entity = registrationEntityOf(id, {
        name: '',
        messagePairId: id,
        method: 'PUT',
        body: withoutId(body),
    });
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// The registration facet's kind gate (validators at the
// gate, never downstream): the facet exists only under a
// kind-'service' identity. Absent identity -> 404; person
// -> 400. Runs before every verb on
// identities/:id/registration.
async function requireServiceIdentity(
    db: DbAdapter,
    identityId: Id,
): Promise<void> {
    const kind = await deriveIdentityKind(db, identityId);
    if (kind === undefined) {
        throw new EntityNotFoundError(
            'identities', identityId,
        );
    }
    if (kind !== 'service') {
        throw new ApiError(
            'client registration requires a'
            + " kind-'service' identity",
            HTTP_BAD_REQUEST,
        );
    }
}


// One condition, one text: a body naming an identity other
// than its path's, at every identity-nested write.
const PATH_IDENTITY_MISMATCH =
    'identity_id does not match path identity';

// Identity provider document write — Phase Final Task 2: the
// identity_providers ROW half is stripped (gate 1 DEFAULT:
// DELETE at Stage B) — pure message-plane write. Extracted so
// below-facade fixtures form pairs derivation can see.
export async function postIdentityProviderDocumentOp(
    db: DbAdapter,
    identityId: Id,
    id: Id,
    body: Record<string, unknown>,
    _actor: Id,
    messagePair?: MessagePair,
): Promise<IdentityProviderEntity> {
    const raw = withoutId(body);
    if (
        'identity_id' in raw
        && raw['identity_id'] !== identityId
    ) {
        throw new ApiError(
            PATH_IDENTITY_MISMATCH,
            HTTP_BAD_REQUEST,
        );
    }
    const stamped = { ...raw, identity_id: identityId };
    const entity = identityProviderEntityOf({
        name: id,
        messagePairId: id,
        method: 'PUT',
        body: stamped,
    });
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// The conditional a write takes (§2): optional for class A
// and every DELETE, required (If-Match or If-None-Match: *)
// for class B, in-order (If-Match) for class C, none for
// class D creates and class E operations.
export type Conditional =
    | 'optional'
    | 'required'
    | 'in-order'
    | 'none';

export type WriteMethod = 'PUT' | 'POST' | 'PATCH' | 'DELETE';

// The pre-tx response body for each pair-wired write —
// computed through the SAME validator/stamp its own handler
// applies, so the gate's precomputed body is byte-identical to
// the message plane's stored response
// (WRITE_RESPONSE_SPECS). A spec with no successBody forms no
// response body. Keyed by route pattern, not verb: a DELETE
// never consults its successBody (the gate forms no body for
// any DELETE — see api/api.ts), so a pattern that carries both
// a PUT and a DELETE needs one entry here, whose conditional
// governs both. A pattern whose verbs take different
// conditionals carries one per verb instead
// (PerVerbWriteResponseSpec, below): the membership profile
// requires one to PUT and takes one or none to DELETE.
export interface WriteResponseSpec {
    readonly conditional: Conditional;
    readonly successBody?: (
        params: string[],
        body: Record<string, unknown> | undefined,
        actor: Id,
        organization: Id | undefined,
    ) => unknown;
}

// Almost every wired pattern exposes exactly one non-DELETE
// verb, so a single WriteResponseSpec fully describes its
// success shape. A pattern whose verbs diverge supplies a spec
// per verb instead: the membership profile (a PUT that requires
// a conditional, a DELETE that takes one or none) and the
// patterns that wire a PUT beside a POST with another shape.
// Distinguished from a plain WriteResponseSpec by the absence
// of `conditional` at the top level (see writeResponseSpecFor
// in api.ts).
export interface PerVerbWriteResponseSpec {
    readonly put?: WriteResponseSpec;
    readonly patch?: WriteResponseSpec;
    readonly post?: WriteResponseSpec;
    readonly delete?: WriteResponseSpec;
}

export const WRITE_RESPONSE_SPECS:
    Readonly<
        Record<string, WriteResponseSpec | PerVerbWriteResponseSpec>
    > = {
    // The generic document-form builder (api/document-family.ts)
    // absorbs the hand-written successBody: it validates the
    // full wire document (entity + state) through the wiring's
    // OWN validator. G1 state families emit wiring.entityOf
    // (id first, state last — the GET derive), live writes
    // included: entityOf runs over the incoming body and
    // yields the same object GET derives from the head.
    'organizations/:id/ideas/:id':
        documentWriteResponseSpec(IDEAS_WIRING),
    'organizations/:id/ideas/:id/conversion': {
        conditional: 'in-order',
    },
    'organizations/:id/ideas/:id/submissions/:sid': {
        conditional: 'optional',
        successBody: (params, body) =>
            ideaSubmissionEntityOf({
                name: param(params, 2),
                messagePairId: param(params, 2),
                method: 'PUT',
                body: withoutId(body ?? {}),
            }),
    },
    // The generic document-form builder (api/document-family.ts)
    // absorbs the hand-written successBody — see the ideas/:id
    // entry above for the shared rationale.
    'organizations/:id/projects/:id':
        documentWriteResponseSpec(PROJECTS_WIRING),
    'organizations/:id/projects/:id/flows/:pfid': {
        conditional: 'optional',
        successBody: (params, body) =>
            projectFlowEntityOf({
                name: param(params, 2),
                messagePairId: param(params, 2),
                method: 'PUT',
                body: withoutId(body ?? {}),
            }),
    },
    'organizations/:id/flows/': {
        conditional: 'none',
    },
    // The generic document-form builder (api/document-family.ts)
    // absorbs the hand-written successBody — see the ideas/:id
    // entry above for the shared rationale. A flow is class B:
    // every PUT names the head it replaces or declares its
    // genesis.
    'organizations/:id/flows/:id': {
        ...documentWriteResponseSpec(FLOWS_WIRING),
        conditional: 'required',
    },
    'organizations/:id/flows/:id/undo': {
        conditional: 'in-order',
    },
    // flows/:id/versions[+/:vid] WRITE_RESPONSE_SPECS RETIRED
    // (Phase 15 Task 7): ZERO seed pairs at those documents.
    // A work order's writes answer its version, which the
    // former writes; none echoes its request (§5).
    'organizations/:id/work-orders/': {
        conditional: 'none',
    },
    'organizations/:id/work-orders/:id': {
        conditional: 'required',
    },
    'organizations/:id/work-orders/:id/claim': {
        conditional: 'in-order',
    },
    'organizations/:id/work-orders/:id/transition': {
        conditional: 'in-order',
    },
    'organizations/:id/work-orders/:id/binding': {
        conditional: 'in-order',
    },
    'organizations/:id/flows/:id/work-orders/:woid': {
        conditional: 'optional',
        successBody: (params, body) =>
            flowWorkOrderEntityOf({
                name: param(params, 2),
                messagePairId: param(params, 2),
                method: 'PUT',
                body: withoutId(body ?? {}),
            }),
    },
    // Nested composed POST: a create and an edit each land
    // through the former, which writes its own answer.
    [RECORD_TYPES_COLLECTION_PATTERN]: {
        conditional: 'optional',
    },
    // Nested record-types detail (Task 3): put-only per-verb
    // entry. Id is param 1 (:record-type-id); organization_id
    // is param 0 (path org, already org-matched at the gate).
    [RECORD_TYPE_DETAIL_PATTERN]: {
        put: {
            conditional: 'optional',
            successBody: (params, body) => {
                const raw = withoutId(body ?? {});
                validateRecordDocumentBody(raw);
                const id = param(params, 1);
                const organization = param(params, 0);
                return recordTypeEntityOf(
                    {
                        name: id,
                        messagePairId: id,
                        method: 'PUT',
                        body: raw,
                    },
                    organization,
                );
            },
        },
        delete: { conditional: 'optional' },
    },
    // Nested attributes detail (Task 7): put-only. Params:
    // 0=org, 1=type, 2=attribute. Path-derived echoes for
    // organization_id / record_type_id. Create stamps ACL
    // defaults when keys omitted; replace requires both —
    // successBody picks by key presence for the response
    // shape; the handler re-checks against head presence.
    [ATTRIBUTE_DETAIL_PATTERN]: {
        put: {
            conditional: 'optional',
            successBody: (params, body) =>
                nestedAttributeWireOf(
                    param(params, 0),
                    param(params, 1),
                    param(params, 2),
                    withoutId(body ?? {}),
                ),
        },
        delete: { conditional: 'optional' },
    },
    // Instances: a PATCH declares a create with
    // If-None-Match: *; If-Match names the head it follows.
    // The former answers the state.
    [INSTANCE_DETAIL_PATTERN]: {
        patch: { conditional: 'required' },
        delete: { conditional: 'optional' },
    },
    'organizations/:id/flows/:id/records/:frid': {
        conditional: 'optional',
        successBody: (params, body) =>
            flowRecordEntityOf({
                name: param(params, 2),
                messagePairId: param(params, 2),
                method: 'PUT',
                body: withoutId(body ?? {}),
            }),
    },
    // The ONE validation site for a tag PUT (Phase 14 Task 9):
    // the tag NAME (param 2, the document's own name) through
    // validateFlowTagName; the body through flowTagEntityOf.
    // Both run pre-tx while the pair is formed, so a
    // malformed name or body throws BEFORE anything is stored
    // (the ideas/:id/submissions/:sid precedent above). GET/DELETE
    // never re-validate the name (route comment); `flow_id` is
    // stamped from the document here, never a client body key.
    'organizations/:id/flows/:id/tags/:name': {
        conditional: 'optional',
        successBody: (params, body) =>
            flowTagEntityOf(param(params, 1), {
                name: validateFlowTagName(param(params, 2)),
                messagePairId: param(params, 2),
                method: 'PUT',
                body: withoutId(body ?? {}),
            }),
    },
    'organizations/:id/objectives/': {
        conditional: 'none',
    },
    // The generic document-form builder (api/document-family.ts)
    // absorbs the hand-written successBody — see the ideas/:id
    // entry above for the shared rationale. G1: objectives/:id
    // emits objectiveDocumentEntityOf (id first, state last).
    'organizations/:id/objectives/:id':
        documentWriteResponseSpec(OBJECTIVES_WIRING),
    'organizations/:id/objectives/:id/revisions/:rid': {
        conditional: 'optional',
        successBody: (params, body) =>
            objectiveRevisionEntityOf({
                name: param(params, 2),
                messagePairId: param(params, 2),
                method: 'PUT',
                body: withoutId(body ?? {}),
            }),
    },
    ['organizations/:id/projects/:id'
        + '/objective-baseline-scores/:sid']: {
        conditional: 'optional',
        successBody: (params, body) => {
            const raw = withoutId(body ?? {});
            validateBaselineScoreEntity(raw);
            return scoreEntityOf({
                name: param(params, 2),
                messagePairId: param(params, 2),
                method: 'PUT',
                body: raw,
            });
        },
    },
    ['organizations/:id/projects/:id'
        + '/objective-actual-scores/:sid']: {
        conditional: 'optional',
        successBody: (params, body) => {
            const raw = withoutId(body ?? {});
            validateActualScoreEntity(raw);
            return scoreEntityOf({
                name: param(params, 2),
                messagePairId: param(params, 2),
                method: 'PUT',
                body: raw,
            });
        },
    },
    // G3: identities/:id emits identityDocumentEntityOf
    // (GET derive).
    'identities/:id': documentWriteResponseSpec(IDENTITIES_WIRING),
    // Only the members statement creates an AI or a
    // service, so each PUT is class B: it names the head
    // it replaces.
    'organizations/:id/ai-agents/:id': {
        ...documentWriteResponseSpec(AI_AGENTS_WIRING),
        conditional: 'required',
    },
    'organizations/:id/services/:id': {
        ...documentWriteResponseSpec(SERVICES_WIRING),
        conditional: 'required',
    },
    // G5: piiEntityOf (GET derive). DELETE is a marked
    // tombstone pair; PUT appends.
    'identities/:id/pii': {
        conditional: 'optional',
        successBody: (params, body) => piiEntityOf(
            param(params, 0),
            {
                name: PII_DOCUMENT_NAME,
                messagePairId: param(params, 0),
                method: 'PUT',
                body: withoutId(body ?? {}),
            },
        ),
    },
    // The membership's profile. Class B: a PUT declares its
    // genesis or names the head it replaces. Its id is the
    // membership name (param 1), as PII's is its identity's.
    // DELETE is a tombstone, its precondition optional.
    [PROFILE_ROUTE_PATTERN]: {
        put: {
            conditional: 'required',
            successBody: (params, body) => ({
                id: param(params, 1),
                ...validateMembershipProfileEntity(
                    withoutId(body ?? {}),
                ),
            }),
        },
        delete: { conditional: 'optional' },
    },
    // A seat's member PII, on each of its two doors. Class B,
    // as the profile is. The body is the four keys and no id,
    // so it is judged as it came.
    ...Object.fromEntries([...MEMBER_PII_ROUTE_PATTERNS].map(
        (pattern): [string, PerVerbWriteResponseSpec] => [pattern, {
            put: {
                conditional: 'required',
                successBody: (_params, body) =>
                    validateMemberPiiWrite(body ?? {}),
            },
            delete: { conditional: 'optional' },
        }],
    )),
    // A chat message, under each of its parents. Class B: a
    // send declares its genesis, an edit names the head it
    // replaces. Its id is the last param. DELETE is a
    // tombstone, its precondition optional.
    ...Object.fromEntries(CHAT_MESSAGE_PATTERNS.map(
        (pattern): [string, PerVerbWriteResponseSpec] => [pattern, {
            put: {
                conditional: 'required',
                successBody: (params, body) => ({
                    id: param(params, params.length - 1),
                    ...validateChatMessageEntity(
                        withoutId(body ?? {}),
                    ),
                }),
            },
            delete: { conditional: 'optional' },
        }],
    )),
    // The state holds no secret (spec decision 6). Over
    // the wire it is a revocation; a set is server-formed.
    [CREDENTIAL_DETAIL_PATTERN]: {
        conditional: 'optional',
        successBody: (params, body) => ({
            id: param(params, 1),
            ...pathCredentialRevocationOf(
                param(params, 0), withoutId(body ?? {}),
            ),
        }),
    },
    // G5: registrationEntityOf (GET derive). DELETE is a
    // marked tombstone (append), not a slot replace.
    'identities/:id/registration': {
        conditional: 'optional',
        successBody: (params, body) =>
            registrationEntityOf(param(params, 0), {
                name: '',
                messagePairId: param(params, 0),
                method: 'PUT',
                body: withoutId(body ?? {}),
            }),
    },
    // The default organization's state: the identity's id
    // and the organization it names (§4), the singleton
    // shape pii and registration use.
    'identities/:id/default-organization': {
        conditional: 'optional',
        successBody: (params, body) => ({
            id: param(params, 0),
            ...validateDefaultOrganizationBody(body ?? {}),
        }),
    },
    // G4: GET wins. identityTokenEntityOf is id-first;
    // identity_id is stamped from the path so stored PUT
    // = GET (omit-PUT cannot poison GET).
    'identities/:id/tokens/:jti': {
        conditional: 'optional',
        successBody: (params, body) =>
            identityTokenEntityOf({
                name: param(params, 1),
                messagePairId: param(params, 1),
                method: 'PUT',
                body: {
                    ...withoutId(body ?? {}),
                    identity_id: param(params, 0),
                    jti: param(params, 1),
                },
            }),
    },
    // G4: tokenRevocationEntityOf (GET derive). identity_id
    // is stamped from the path so stored PUT = GET
    // (omit-PUT cannot poison GET).
    'identities/:id/token-revocations/:rid': {
        conditional: 'optional',
        successBody: (params, body) =>
            tokenRevocationEntityOf({
                name: param(params, 1),
                messagePairId: param(params, 1),
                method: 'PUT',
                body: {
                    ...withoutId(body ?? {}),
                    identity_id: param(params, 0),
                },
            }),
    },
    'identities/:id/tokens/:jti/rotation': {
        conditional: 'none',
    },
    'identities/:id/tokens/:jti/revocation': {
        conditional: 'none',
    },
    // G3: GET wins. Stored PUT = GET, `id` first. Class B: a
    // PUT only rewrites the live head and never creates the
    // document; the operator's seed does.
    'organizations/:id': {
        conditional: 'required',
        successBody: (params, body) => organizationEntityOf({
            name: param(params, 0),
            messagePairId: param(params, 0),
            method: 'PUT',
            body: withoutId(body ?? {}),
        }),
    },
    // G4: identityProviderEntityOf (GET derive). identity_id
    // is stamped from the path so stored PUT = GET.
    'identities/:id/providers/:eid': {
        conditional: 'optional',
        successBody: (params, body) =>
            identityProviderEntityOf({
                name: param(params, 1),
                messagePairId: param(params, 1),
                method: 'PUT',
                body: {
                    ...withoutId(body ?? {}),
                    identity_id: param(params, 0),
                },
            }),
    },
    // The grants and the invitation routes form their own
    // pairs; their conditional is still the gate's.
    'authentication/token': { conditional: 'none' },
    'authentication/authorize': { conditional: 'none' },
    'authentication/password-tickets/': { conditional: 'none' },
    'authentication/sign-ups/': { conditional: 'none' },
    'organizations/:id/invitations/': {
        conditional: 'none',
    },
    'organizations/:id/memberships/': {
        conditional: 'none',
    },
    'identities/:id/invitations/:membership-id': {
        conditional: 'in-order',
    },
    'organizations/:id/invitations/:membership-id': {
        conditional: 'required',
    },
    // Resend latches the invitation it sends again.
    'organizations/:id/invitations/:membership-id/deliveries/': {
        conditional: 'in-order',
    },
};

// Every write route declares its conditional. A route that
// does not is a fault in this table, never an unguarded
// write.
export function conditionalOf(
    routePattern: string,
    method: WriteMethod,
): Conditional {
    const entry = WRITE_RESPONSE_SPECS[routePattern];
    if (entry === undefined) {
        throw new Error(
            'no conditional for write route: ' + routePattern,
        );
    }
    if ('conditional' in entry) {
        return entry.conditional;
    }
    const spec = method === 'PUT'
        ? entry.put
        : method === 'PATCH'
            ? entry.patch
            : method === 'DELETE'
                ? entry.delete
                : entry.post;
    if (spec === undefined) {
        throw new Error(
            'no conditional for ' + method + ' '
                + routePattern,
        );
    }
    return spec.conditional;
}

// Instance DELETE tombstone append (Task 18 / R4 / R9).
// Spent document = any prior response at the instance
// name (live head OR existing tombstone). Virgin
// document → missedReadError (R2). Spent → append the
// gate-formed DELETE pair in one statement (R4 tombstone-wins
// is ledger-complete — every non-replay DELETE appends,
// including over an already-tombstoned head). In-tx
// re-probe (R9) closes a concurrent un-spend race:
// never treat a virgin document as tombstonable. W5
// placement RESTRICT: any org WO whose CURRENT bind
// names this instance AND whose current node is
// non-terminal in its OWN frozen flow_graph → 409.
// No attribute ACL — path-tier only (existence, not
// values). If-Match is optional: the gate checks its
// form, and the statement judges its value.
export async function postInstanceDeleteOp(
    db: DbAdapter,
    p: string[],
    _actor: Id,
    messagePair: MessagePair | undefined,
    organization: Id | undefined,
    _roles: readonly string[],
): Promise<void> {
    const org = requireOrganization(organization);
    const typeId = param(p, 1);
    const instanceId = param(p, 2);
    await requireRecordTypeExists(db, org, typeId);
    if (messagePair === undefined) {
        throw new Error(
            'instance DELETE requires a formed pair',
        );
    }
    const prefix = instancesUriPrefix(org, typeId);
    const spentPre = await instanceDocumentSpent(
        db, prefix, instanceId,
    );
    if (!spentPre) {
        throw await missedReadError(
            db, instanceId, org, 'record_instances',
        );
    }
    // Re-probe spent before the statement so a
    // concurrent writer cannot leave us appending a
    // tombstone onto a virgin document.
    await db.readTransaction(async (view) => {
        const spent = await instanceDocumentSpent(
            view, prefix, instanceId,
        );
        if (!spent) {
            throw await missedReadError(
                view, instanceId, org,
                'record_instances',
            );
        }
        // W5: RESTRICT while any bind is in-flight
        // (non-terminal current node on that WO's
        // frozen graph). Terminal + unbound free.
        const blockers =
            await inFlightPlacementBlockersFor(
                view, org, instanceId,
            );
        if (blockers.length > 0) {
            throw new ApiError(
                'record instance ' + instanceId
                + ' is placed in-flight on work'
                + ' order(s) '
                + blockers.join(', '),
                HTTP_CONFLICT,
            );
        }
    });
    await runWrite(
        db, attemptFor([messagePair]), [messagePair],
    );
}

// A record instance as a chat's parent: its type, then its
// head under the type, read as the instance's own routes
// read them. A DELETE head is Gone.
const instanceChatParent: ChatParent = {
    segments: INSTANCE_DETAIL_PATTERN.split('/'),
    probe: async (db, params, organization) => {
        const typeId = param(params, 1);
        const instanceId = param(params, 2);
        await requireRecordTypeExists(db, organization, typeId);
        const head = await db.messagePairs.getHeadPair(
            instancesUriPrefix(organization, typeId), instanceId,
        );
        if (head === null) {
            throw await missedReadError(
                db, instanceId, organization, 'record_instances',
            );
        }
        if (head.method === 'DELETE') {
            throw new RetiredEntityError(
                'record_instances', instanceId,
            );
        }
    },
    chatPathOf: (params, organization) =>
        instancesUriPrefix(organization, param(params, 1))
            + param(params, 2) + '/chat/',
};

// Org WOs whose CURRENT bind names `instanceId` AND
// whose current node is non-terminal in that WO's own
// frozen flow_graph. Entity-scoped in-tx reads only
// (collectAttributeReferrers shape): ONE collection-prefix
// read names the work orders; each head version carries
// its binding and its node. Terminal = no
// outgoing edge.
async function inFlightPlacementBlockersFor(
    view: DbAdapter,
    organization: Id,
    instanceId: Id,
): Promise<string[]> {
    const workOrdersPrefix = canonicalPath(
        organization, '/work-orders/',
    );
    const woMessagePairs = await view.messagePairs.getCollectionPairs(
        workOrdersPrefix,
    );
    const woHeads = deriveDocumentsAt(
        woMessagePairs, workOrdersPrefix,
    );
    const blockers: string[] = [];
    for (const woId of woHeads.keys()) {
        const head = await workOrderHeadFor(
            view, organization, woId,
        );
        if (
            head === null
            || head.version.instance_id !== instanceId
        ) {
            continue;
        }
        const graph = asWorkOrderFlowGraph(
            head.version.flow_graph,
            'work_orders.flow_graph',
        );
        const nodeId = head.version.state;
        const inFlight = graph.edges.some(
            (edge) => edge.fromNodeId === nodeId,
        );
        if (inFlight) {
            blockers.push(woId);
        }
    }
    return blockers;
}

async function instanceDocumentSpent(
    db: DbAdapter,
    prefix: string,
    instanceId: Id,
): Promise<boolean> {
    const messagePairs =
        await db.messagePairs.getDocumentHistory(
            prefix, instanceId,
        );
    return messagePairs.length > 0;
}

// An instance's whole state (§4): the GET's shape with
// every value, stored on each revision.
export function instanceStateOf(
    organization: Id,
    typeId: Id,
    instanceId: Id,
    values: readonly InstanceValue[],
): Record<string, unknown> {
    return {
        id: instanceId,
        organization_id: organization,
        record_type_id: typeId,
        values,
    };
}

// What this requester may read of an instance's values.
export function instanceReader(
    attributesById: ReadonlyMap<string, AttributeSchemaRow>,
    roles: readonly string[],
): Reader {
    return { sees: 'values', attributesById, roles };
}

// What this requester may read of a work order's event
// values. A value is judged by the attributes of the record
// type its work order is bound to; a legacy value recorded
// on an unbound work order, by the one attribute of that id
// in the organization, and an id two record types share
// judges it unreadable.
async function workOrderValueReader(
    db: DbAdapter,
    organization: Id,
    roles: readonly string[],
): Promise<Reader> {
    const types = await db.messagePairs.getCollectionHeadPairs(
        recordTypesUriPrefix(organization),
    );
    const boundSchemas = new Map(await Promise.all(
        types.map(async (type) => [
            type.name,
            await loadAttributeSchemaById(
                db, organization, type.name,
            ),
        ] as const),
    ));
    const typesNaming = Map.groupBy(
        [...boundSchemas.values()].flatMap((schema) => [
            ...schema,
        ]),
        ([id]) => id,
    );
    const unboundSchema = new Map(
        [...typesNaming].filter(([, named]) => named.length === 1)
            .map(([id, named]) => [id, named[0]![1]] as const),
    );
    return {
        sees: 'event-values', boundSchemas, unboundSchema, roles,
    };
}

// A work order's reads serve each event's values under the
// rule its record's instance GETs keep.
function withWorkOrderValueReader(route: Route): Route {
    const select = route.select;
    if (select === undefined) {
        throw new Error('a work-order read route has no select');
    }
    return {
        ...route,
        select: async (
            db, params, actor, organization, roles, query, requestAt,
        ) => {
            const [selection, reader] = await Promise.all([
                select(
                    db, params, actor, organization, roles, query,
                    requestAt,
                ),
                workOrderValueReader(
                    db, requireOrganization(organization), roles,
                ),
            ]);
            return { ...selection, reader };
        },
    };
}

// The wire gate for a credential: a revocation naming the
// path's identity. The path decides whose a head is, so no
// reader filters heads by the stored identity_id.
function pathCredentialRevocationOf(
    identityId: Id,
    body: Record<string, unknown>,
): Omit<IdentityCredentialEntity, 'id'> {
    const entity = validateCredentialRevocationBody(body);
    if (entity.identity_id !== identityId) {
        throw new ValidationError(PATH_IDENTITY_MISMATCH);
    }
    return entity;
}

// Instance create: PATCH with If-None-Match: * (§3). The
// client declares the genesis; the statement judges it.
// Tombstone-wins is this family's rule, not the ledger's:
// the statement refuses a never-written create over a
// tombstone, so a retired name never comes back.
async function postInstanceCreateOp(
    db: DbAdapter,
    p: string[],
    body: Record<string, unknown>,
    messagePair: MessagePair,
    organization: Id | undefined,
    roles: readonly string[],
): Promise<void> {
    const org = requireOrganization(organization);
    const typeId = param(p, 1);
    const instanceId = param(p, 2);
    await requireRecordTypeExists(db, org, typeId);
    const validated = validateInstancePutBody(body);
    const attributesById = await loadAttributeSchemaById(
        db, org, typeId,
    );
    assertWritableAttributeIds(
        validated.set.map((entry) => entry.attribute_id),
        attributesById,
        roles,
    );
    validateInstanceValues(validated.set, attributesById);
    const prefix = instancesUriPrefix(org, typeId);
    await runStateWrite(db, {
        kind: 'siblings',
        received: messagePair,
        siblings: [{
            method: 'PUT',
            path: prefix,
            name: instanceId,
            state: instanceStateOf(
                org, typeId, instanceId,
                mergeInstanceValues([], { set: validated.set }),
            ),
            condition: {
                kind: 'never-written', declarer: 'client',
            },
        }],
        reader: instanceReader(attributesById, roles),
        answer: { kind: 'parent' },
    });
}

// Instance update: PATCH with If-Match (§1 C). The handler
// reads the head to merge; the statement judges the tag.
export async function postInstancePatchOp(
    db: DbAdapter,
    p: string[],
    body: Record<string, unknown>,
    _actor: Id,
    messagePair: MessagePair | undefined,
    organization: Id | undefined,
    roles: readonly string[],
): Promise<void> {
    if (messagePair === undefined) {
        throw new Error(
            'instance PATCH requires a formed pair',
        );
    }
    if (messagePair.genesis === 'client') {
        return postInstanceCreateOp(
            db, p, body, messagePair, organization, roles,
        );
    }
    const tag = ifMatchFromMessagePair(messagePair);
    if (tag === undefined) {
        throw new Error(
            'the gate admitted an instance PATCH with no'
                + ' conditional',
        );
    }
    const org = requireOrganization(organization);
    const typeId = param(p, 1);
    const instanceId = param(p, 2);
    const prefix = instancesUriPrefix(org, typeId);
    const head = await deriveInstanceHead(
        db, org, typeId, instanceId,
    );
    if (
        head === undefined
        && await documentHeadAt(db, prefix, instanceId) !== null
    ) {
        throw new RetiredEntityError(
            'record_instances', instanceId,
        );
    }
    const attributesById = await loadAttributeSchemaById(
        db, org, typeId,
    );
    const validated = validateInstancePatchBody(body);
    assertWritableAttributeIds(
        [
            ...validated.set.map((entry) => entry.attribute_id),
            ...validated.clear,
        ],
        attributesById,
        roles,
    );
    validateInstanceValues(validated.set, attributesById);
    // A never-written instance merges onto no values; the
    // tag names no head, so the statement answers 412.
    const values = head === undefined ? [] : head.values;
    await runStateWrite(db, {
        kind: 'siblings',
        received: messagePair,
        siblings: [{
            method: 'PUT',
            path: prefix,
            name: instanceId,
            state: instanceStateOf(
                org, typeId, instanceId,
                mergeInstanceValues(values, {
                    set: validated.set,
                    clear: validated.clear,
                }),
            ),
            condition: { kind: 'in-order', head: tag },
        }],
        reader: instanceReader(attributesById, roles),
        answer: { kind: 'parent' },
    });
}

// Offer only: the dedicated arm in handleRequest
// intercepts these patterns before matched.post.
// Reaching this function is a wiring bug.
async function authGrantOffered(): Promise<never> {
    throw new Error(
        'authentication grant is dispatched by'
        + ' the dedicated arm',
    );
}

// Offer only: forgot password's arm in api.ts answers this
// pattern before matched.post. Reaching this function is a
// wiring bug.
async function passwordTicketRequestOffered(): Promise<never> {
    throw new Error(
        'forgot password is dispatched by its own arm',
    );
}

// Offer only: sign-up's arm in api.ts answers this pattern
// before matched.post. Reaching this function is a wiring
// bug.
async function signUpRequestOffered(): Promise<never> {
    throw new Error(
        'sign-up is dispatched by its own arm',
    );
}

// Offer only: the gate answers this pattern before it
// matches a route. Reaching this function is a wiring
// bug.
async function statusOffered(): Promise<never> {
    throw new Error(
        'system status is answered by the gate',
    );
}

// The tenant root's document, a pure message-plane write:
// the operator's seed writes its genesis here, below the
// route. The response is the entity organizationEntityOf
// forms.
export async function postOrganizationDocumentOp(
    db: DbAdapter,
    p: string[],
    body: Record<string, unknown>,
    _actor: Id,
    messagePair: MessagePair | undefined,
) {
    const id = param(p, 0);
    const entity = organizationEntityOf({
        name: id,
        messagePairId: id,
        method: 'PUT',
        body: withoutId(body),
    });
    // Phase Final Task 2: organizations ROW half
    // stripped.
    if (messagePair !== undefined) {
        await runWrite(
            db,
            attemptFor([messagePair]),
            [messagePair],
        );
    }
    return entity;
}

// PUT /organizations/:id only rewrites the live head; no
// request creates an organization. A claim organization
// with no document is the head read's miss, 404, whichever
// conditional the PUT carries (RFC 9110 §13.2.1); a foreign
// path is the fence's 403 before this runs. A rename is
// judged after the miss, so a name says nothing of an
// organization that is not there.
async function putLiveOrganizationDocumentOp(
    db: DbAdapter,
    p: string[],
    body: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair | undefined,
) {
    const live = await deriveOrganization(db, param(p, 0));
    assertStorableText(
        validateOrganizationEntity(withoutId(body)).name,
        live.name,
        displayNameOf,
        ORGANIZATION_NAME_REFUSED,
    );
    return postOrganizationDocumentOp(
        db, p, body, actor, messagePair,
    );
}

// GET /identities/:id/notifications opens the stream of the
// token's own identity. The identity fence has already
// refused a path identity outside the organization, so this
// 403 answers a caller who names a co-member, an
// organization admin included. The stream hears the actor,
// the one organization the fence resolved for the token,
// and a `full` event, and no more. The hub trusts what it
// is handed, so neither identity nor organization is read
// from a claim here.
const openNotificationStream: StreamHandler = async (
    adapter, params, actor, organization, tokenExpiresAt,
) => {
    if (param(params, 0) !== actor) {
        throw new ApiError(
            "forbidden: a stream is its own identity's",
            HTTP_FORBIDDEN,
        );
    }
    return notificationHubOf(adapter).open({
        identityId: actor,
        organizationId: organization,
        expiresAt: tokenExpiresAt,
    });
};

// Each identity's PII presence, derived from its slot when
// served: a reader that holds 'absent' never asks for PII
// the API would answer 410 or 404.
async function identityPiiJoin(
    db: DbAdapter,
    identityIds: ReadonlySet<Id>,
): Promise<Reader> {
    const live = await deriveIdentityPiiOf(db, identityIds);
    return {
        sees: 'joined',
        joined: new Map([...identityIds].map((id) => [
            id, { pii: live.has(id) ? 'held' : 'absent' },
        ])),
    };
}

export const routes: Route[] = [
    route('identities/', {
        // Accepted seats of the fenced organization,
        // intersected with identity heads by identity
        // id. Seated AI and service members appear too.
        select: async (db, _params, _actor, organization) => {
            const org = requireOrganization(organization);
            const [heads, memberships] = await Promise.all([
                db.messagePairs.getCollectionHeadPairs(
                    '/identities/',
                ),
                organizationMembershipHeads(db, org, {
                    kind: 'state',
                    state: 'accepted',
                }),
            ]);
            const seated = new Set<string>();
            for (const head of memberships) {
                seated.add(
                    membershipOfHead(head).identity_id,
                );
            }
            const listed = heads.filter((head) =>
                seated.has(head.name));
            return {
                ...wholeCollectionSelection(listed, 'stateless'),
                reader: await identityPiiJoin(
                    db, new Set(listed.map((head) => head.name)),
                ),
            };
        },
    }),
    // GET rides the generic documentSelect(IDENTITIES_WIRING)
    // and serves the stored head, joined with its PII's
    // presence. PUT is putIdentityDocument, which refuses a
    // change of kind before postIdentityDocumentOp writes.
    // Verbs stay {get, put}.
    route('identities/:id', {
        select: async (db, p, ...rest) => ({
            ...await documentSelect(IDENTITIES_WIRING)(
                db, p, ...rest,
            ),
            reader: await identityPiiJoin(
                db, new Set([param(p, 0)]),
            ),
        }),
        put: (db, p, body, actor, messagePair) =>
            putIdentityDocument(
                db, param(p, 0), body, actor, messagePair,
            ),
    }),
    // Singleton SET document. Self-only in the handler
    // (actor === :id); admin-everywhere is not a
    // substitute. Storage prefix stays
    // /identities/:id/default-organization/.
    route('identities/:id/default-organization', {
        select: selectIdentityDefaultOrganization,
        put: putIdentityDefaultOrganization,
    }),
    route('identities/:id/organizations/', {
        select: selectIdentityOrganizations,
    }),
    // Invitation receive nest. Storage prefix stays
    // /invitations/. Two HTTP nests are filters and
    // authorization, not two documents.
    route('identities/:id/invitations/', {
        query: viewQueryOf,
        select: getIdentityInvitations,
    }),
    route('identities/:id/invitations/:membership-id', {
        select: getInvitationOnIdentityNest,
        put: putInvitationOnIdentityNest,
    }),
    route(
        'identities/:id/invitations/:membership-id/versions/',
        {
            select: getInvitationVersionsOnIdentityNest,
        },
    ),
    route(
        'identities/:id/invitations/:membership-id'
            + '/versions/:etag',
        {
            select: getInvitationVersionOnIdentityNest,
        },
    ),
    route(
        'identities/:id/invitations/:membership-id'
            + '/organization',
        {
            select: getInvitationOrganizationOnIdentityNest,
        },
    ),
    route(
        'identities/:id/invitations/:membership-id'
            + '/inviter',
        {
            select: getInvitationInviterOnIdentityNest,
        },
    ),
    // The person's own door to a seat's member PII, whatever
    // organization their token names, and with no seat at
    // all.
    route(IDENTITY_MEMBER_PII_ROUTE_PATTERN, {
        select: selectMemberPiiOnIdentityNest,
        put: putMemberPii,
        delete: deleteMemberPiiOnIdentityNest,
    }),
    // The notification stream: no document and no storage
    // prefix. An identity with no organization reaches it,
    // as it reaches its invitations.
    route('identities/:id/notifications', {
        stream: openNotificationStream,
    }),
    documentVersionsSelectRoute(IDENTITIES_WIRING),
    documentVersionSelectRoute(IDENTITIES_WIRING),
    // PII is a facet of the identity's own subtree: GET is
    // self-or-admin, PUT/DELETE self-or-admin (enforced in
    // the request gate, mirroring
    // /identities/:id/default-organization). There is no
    // flat identity-pii collection (retired, router 404).
    // PUT/DELETE each append a message pair in the same
    // transaction as the write. DELETE is a marked tombstone.
    // The pattern's last segment ('pii') is not a :param:
    // storedPathAndNameOf keeps the document at the identity's
    // own prefix under the name 'pii'. GET serves the stored
    // head.
    // authorizeIdentityPii restricts a GET to self or
    // admin. The identity fence has already refused a
    // path identity outside the organization, so this
    // selector reads the head as a document.
    route('identities/:id/pii', {
        select: async (db, p) => {
            const identityId = param(p, 0);
            const head = await db.messagePairs.getHeadPair(
                identityPrefixFor(identityId), PII_DOCUMENT_NAME,
            );
            if (head === null) {
                throw new EntityNotFoundError(
                    'identity_pii', identityId,
                );
            }
            return wholeHeadSelection(
                head, 'stateless', 'identity_pii', identityId,
            );
        },
        put: (db, p, body, actor, messagePair) =>
            putIdentityPii(
                db, param(p, 0), body, actor, messagePair,
            ),
        delete: async (db, _p, _actor, messagePair) => {
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
        },
    }),
    // Credentials nest under their parent identity: the
    // identity id is param 0, and the path decides whose a
    // head is, as it does for tokens and providers. The wire
    // gate (pathCredentialRevocationOf) refuses a body whose
    // identity_id is not the path's, and the collection
    // serves every head at the prefix. The identity fence
    // is the organization gate. ADMIN-ONLY: /identities is
    // not member-tier, so these fall to the root admin
    // entries — NO MEMBER_VERBS entry. The state holds no
    // secret, so it serves whole.
    route(CREDENTIALS_COLLECTION_PATTERN, {
        select: (db, p) => selectHeadsAtPath(
            db, credentialsPrefixFor(param(p, 0)), 'stateless',
        ),
    }),
    // The path :id keys the prefix, and the wire gate ties
    // body.identity_id to it. The identity fence has
    // already refused a foreign path. An absent credential
    // 404s.
    route(CREDENTIAL_DETAIL_PATTERN, {
        select: async (db, p) => {
            const identityId = param(p, 0);
            const cid = param(p, 1);
            const head = await db.messagePairs.getHeadPair(
                credentialsPrefixFor(identityId), cid,
            );
            if (head === null) {
                throw new EntityNotFoundError(
                    'identity_credentials', cid,
                );
            }
            return wholeHeadSelection(
                head, 'stateless', 'identity_credentials', cid,
            );
        },
        put: (db, p, body, actor, messagePair) =>
            postIdentityCredentialDocumentOp(
                db, param(p, 1), body, actor, messagePair,
            ),
    }),
    // The client-registration facet (clients elimination):
    // client = kind-'service' identity + this single-slot
    // PUT-overwrite document. Hand-written closure — the
    // pii/credentials precedent; documentGet/PutHandler only
    // serve 2-segment family/:id patterns. ADMIN-ONLY via
    // deny-by-default (/identities has no MEMBER_VERBS
    // entry); GLOBAL plane (no org nesting). DELETE is a
    // marked tombstone =
    // deregistration; the gate forms the 204 pair, the
    // handler appends it — idempotent by construction.
    route('identities/:id/registration', {
        select: async (db, p) => {
            const identityId = param(p, 0);
            await requireServiceIdentity(db, identityId);
            const head = await db.messagePairs.getHeadPair(
                registrationPrefixFor(identityId), '',
            );
            if (head === null) {
                throw new EntityNotFoundError(
                    'client_registration', identityId,
                );
            }
            return wholeHeadSelection(
                head, 'stateless', 'client_registration',
                identityId,
            );
        },
        put: async (db, p, body, actor, messagePair) => {
            const identityId = param(p, 0);
            await requireServiceIdentity(db, identityId);
            return postClientRegistrationDocumentOp(
                db, identityId, body, actor, messagePair,
            );
        },
        delete: async (db, p, _actor, messagePair) => {
            await requireServiceIdentity(db, param(p, 0));
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
            return;
        },
    }),
    // Nested token-revocations (tokens/providers shape). No
    // collection route. GET is admin-only (not in
    // MEMBER_VERBS). PUT is member-legal via
    // '/identities/:id/token-revocations' PUT; Region B
    // keeps it self-only (path identity vs actor). Flat
    // /identity-token-revocations is retired (router 404).
    // EVENT-APPEND: no head-read, no Supersedes. Path
    // identity is the document — stamped on write, so the
    // stored head carries it.
    route('identities/:id/token-revocations/:rid', {
        select: (db, p) => selectHeadAtPath(
            db, tokenRevocationsPrefixFor(param(p, 0)),
            param(p, 1), 'identity_token_revocations',
        ),
        put: async (db, p, body, _actor, messagePair) => {
            const identityId = param(p, 0);
            const id = param(p, 1);
            const raw = withoutId(body);
            if (
                'identity_id' in raw
                && raw['identity_id'] !== identityId
            ) {
                throw new ApiError(
                    PATH_IDENTITY_MISMATCH,
                    HTTP_BAD_REQUEST,
                );
            }
            const stamped = {
                ...raw, identity_id: identityId,
            };
            const entity = tokenRevocationEntityOf({
                name: id,
                messagePairId: id,
                method: 'PUT',
                body: stamped,
            });
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
            return entity;
        },
    }),
    // Nested token events (credentials/providers shape).
    // GET is admin-only (not in MEMBER_VERBS). POST on
    // rotation/revocation stays member-legal via
    // '/identities/:id/tokens' POST. Flat /identity-tokens
    // is retired (router 404).
    route('identities/:id/tokens/', {
        select: (db, p) => selectHeadsAtPath(
            db, tokensPrefixFor(param(p, 0)), 'stateless',
        ),
    }),
    // Hand-written so PUT can stamp identity_id from the
    // path (the Task 3 hole: omit-PUT must not poison GET)
    // and append its message pair without a row write.
    // GET serves the stored head — 404 body unchanged. PUT
    // is PAIR-ONLY.
    route('identities/:id/tokens/:jti', {
        select: (db, p) => selectHeadAtPath(
            db, tokensPrefixFor(param(p, 0)), param(p, 1),
            IDENTITY_TOKENS_TABLE,
        ),
        put: async (db, p, body, _actor, messagePair) => {
            const identityId = param(p, 0);
            const jti = param(p, 1);
            const raw = withoutId(body);
            if (
                'identity_id' in raw
                && raw['identity_id'] !== identityId
            ) {
                throw new ApiError(
                    PATH_IDENTITY_MISMATCH,
                    HTTP_BAD_REQUEST,
                );
            }
            if ('jti' in raw && raw['jti'] !== jti) {
                throw new ApiError(
                    'jti does not match path jti',
                    HTTP_BAD_REQUEST,
                );
            }
            const stamped = {
                ...raw, identity_id: identityId, jti,
            };
            const entity = identityTokenEntityOf({
                name: jti,
                messagePairId: jti,
                method: 'PUT',
                body: stamped,
            });
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
            return entity;
        },
    }),
    // Rotate a refresh jti. The path identity's own tokens
    // collection is the only ledger this reads: a jti outside
    // it is unknown — 409, the same status as reuse (spec
    // 2026-09-15 § 1). The heads are re-read and the
    // rotation lands in ONE transaction (rotateRefreshJti —
    // the same body the refresh grant runs), so two
    // concurrent rotations of one chain cannot both observe
    // the live jti (the lost-rotation TOCTOU). A live jti
    // answers its successor's state; a known-but-not-live
    // jti is reuse — the whole chain's revocation has already
    // landed atomically — then 409. Operation path (name
    // ''). A byte-identical resend re-enters this handler,
    // which re-checks the reuse guard for real. The
    // received pair lands only on the 'rotate'
    // branch, so a 409 (reuse, unknown, or contention)
    // stores no pair even though the reuse branch still
    // revokes the chain for real.
    route('identities/:id/tokens/:jti/rotation', {
        post: async (db, p, _body, _actor, messagePair) => {
            const identityId = param(p, 0);
            const presented = param(p, 1);
            const outcome = await rotateRefreshJti(
                db, identityId, presented, generateIdentifier(),
                messagePair === undefined
                    ? undefined
                    : {
                        received: messagePair,
                        answer: { kind: 'parent' },
                    },
            );
            if (outcome.kind === 'rotate') return;
            throw new ApiError(
                outcome.kind === 'contended'
                    ? 'refresh token rotation remained'
                        + ' contended: ' + presented
                    : 'refresh token is not live (reuse): '
                        + presented,
                HTTP_CONFLICT,
            );
        },
    }),
    // Revoke the whole chain a jti belongs to (log out one
    // session), answering the presented token's state. A jti
    // outside the path identity's own collection is unknown:
    // 404, and nothing lands. The re-read and the revocation
    // ride one transaction (revokeTokenChain).
    route('identities/:id/tokens/:jti/revocation', {
        post: async (db, p, _body, _actor, messagePair) => {
            const identityId = param(p, 0);
            const presented = param(p, 1);
            await revokeTokenChain(
                db, identityId, presented, messagePair,
            );
        },
    }),
    // Nested provider events (credentials shape). Both reads
    // see the nested prefix alone. No fence:
    // GLOBAL-plane (no organization_id). ADMIN-ONLY — not in
    // MEMBER_VERBS. Flat /identity-providers is retired
    // (router 404).
    route('identities/:id/providers/', {
        select: (db, p) => selectHeadsAtPath(
            db, providersPrefixFor(param(p, 0)), 'stateless',
        ),
    }),
    route('identities/:id/providers/:eid', {
        select: (db, p) => selectHeadAtPath(
            db, providersPrefixFor(param(p, 0)), param(p, 1),
            'identity_providers',
        ),
        put: (db, p, body, actor, messagePair) =>
            postIdentityProviderDocumentOp(
                db, param(p, 0), param(p, 1),
                body, actor, messagePair,
            ),
    }),
    // The grant closures retire into api.ts's dedicated
    // authentication POST arm (Task 3, C1 discharge): both
    // routes are bearerExempt and form their own pair deep
    // inside postToken/postAuthorize, pre-tx, since only the
    // grant can resolve the requester identity. The table
    // offers POST so the generator advertises the verb.
    // matchRoute matches both patterns or returns null;
    // api.ts answers a null match 404 (401 before auth) and
    // a matched route without the verb's handler 405.
    route('authentication/token', {
        post: authGrantOffered,
    }),
    route('authentication/authorize', {
        post: authGrantOffered,
    }),
    // Forgot password, answered by its own arm in api.ts
    // before matched.post, which it offers only so the
    // generator advertises the verb.
    route('authentication/password-tickets/', {
        post: passwordTicketRequestOffered,
    }),
    // Sign-up, answered by its own arm in api.ts as forgot
    // password is.
    route('authentication/sign-ups/', {
        post: signUpRequestOffered,
    }),
    // The gate answers the status route itself, ahead
    // of the Operation-ID and bearer checks (api.ts
    // dispatched). The table offers GET so the generator
    // documents the verb.
    route(STATUS_ROUTE, {
        select: statusOffered,
    }),
    // Create retired into the SAME document PUT ideas/:id
    // already serves (Decision 7, Phase 2 Task 3, R1): genesis
    // is head-presence-defined, so there is no longer a
    // separate create verb here — POST now 405s exactly like
    // any other method-absent route. GET is FLIPPED (Phase 2
    // Task 5): the list derives from the message ledger rather
    // than the old ideas table. Absorbed (Phase 4 Task 2) into
    // the generic documentCollectionRoute — wire-identical to
    // the hand-written dispatch it replaces.
    documentCollectionRoute(IDEAS_WIRING),
    // Convert an idea to a project (promotion): the LONE
    // cross-aggregate write, an operation on the idea (§1 C).
    // The promoted idea lands in order on the client's tag, and
    // the project and each baseline land as declared geneses,
    // all in one statement: a project never exists without its
    // baselines, nor an idea promoted without its project. The
    // answer is the idea's state. Member-tier POST —
    // isPermitted matches /ideas on the segment prefix, so
    // /ideas/:id/conversion is member-permitted.
    route('organizations/:id/ideas/:id/conversion', {
        post: async (
            db, p, body, _actor, messagePair, organization,
        ) => {
            const fenced = requireOrganization(organization);
            const received = requirePair(messagePair);
            const ideaId = param(p, 1);
            const b = validateIdeaConversionBody(body);
            const projectDocument = {
                ...b.project,
                state: b.projectState,
            };
            validateProjectDocumentBody(projectDocument);
            const ideaDocument = {
                ...b.idea,
                state: b.ideaState,
            };
            validateIdeaDocumentBody(ideaDocument);
            for (const baseline of b.baselines) {
                validateBaselineScoreEntity(baseline.fields);
            }
            const ideas = canonicalPath(fenced, '/ideas/');
            const head = await messageStore(db).getDocumentHead(
                ideas, ideaId,
            );
            if (head === null) {
                throw await missedReadError(
                    db, ideaId, fenced, 'ideas',
                );
            }
            const latches = latchesOf(
                entityTagsOf(received), [head.id],
            );
            if (latches.kind === 'missing') {
                throw new ApiError(
                    'If-Match is required for ' + ideas + ideaId,
                    HTTP_PRECONDITION_REQUIRED,
                );
            }
            if (latches.kind === 'extra') {
                throw new ApiError(
                    'If-Match names no document this operation'
                        + ' derives from',
                    HTTP_PRECONDITION_FAILED,
                );
            }
            const baselines = canonicalPath(
                fenced,
                '/projects/' + b.projectId
                    + '/objective-baseline-scores/',
            );
            await runStateWrite(db, {
                kind: 'siblings',
                received,
                siblings: [
                    {
                        method: 'PUT',
                        path: ideas,
                        name: ideaId,
                        state: {
                            ...ideaEntityOf({
                                name: ideaId,
                                messagePairId: ideaId,
                                method: 'PUT',
                                body: ideaDocument,
                            }, fenced),
                        },
                        condition: {
                            kind: 'in-order',
                            head: latches.heads[0]!,
                            read: head,
                        },
                    },
                    {
                        method: 'PUT',
                        path: canonicalPath(fenced, '/projects/'),
                        name: b.projectId,
                        state: {
                            ...projectEntityOf({
                                name: b.projectId,
                                messagePairId: b.projectId,
                                method: 'PUT',
                                body: projectDocument,
                            }, fenced),
                        },
                        condition: {
                            kind: 'genesis', declarer: 'handler',
                        },
                    },
                    ...b.baselines.map((baseline) => ({
                        method: 'PUT' as const,
                        path: baselines,
                        name: baseline.id,
                        state: scoreEntityOf({
                            name: baseline.id,
                            messagePairId: baseline.id,
                            method: 'PUT',
                            body: baseline.fields,
                        }),
                        condition: {
                            kind: 'genesis' as const,
                            declarer: 'handler' as const,
                        },
                    })),
                ],
                reader: { sees: 'whole' },
                answer: { kind: 'parent' },
            });
        },
    }),
    // GET is FLIPPED (Phase 3 Task 6): the list derives from
    // the message ledger rather than the old projects table.
    // Absorbed (Phase 4 Task 2) into the generic
    // documentCollectionRoute — wire-identical to the
    // hand-written dispatch it replaces.
    documentCollectionRoute(PROJECTS_WIRING),
    // Idea submissions nest under their parent idea: param 0 is
    // the path org, param 1 is the idea, so the SERVER filters
    // the collection to that idea (the org fence still rides
    // the facade re-entry). GET serves the stored heads at
    // this idea's prefix. The leaf id is param 2; only PUT
    // is exposed on ideas/:id/submissions/:sid, exactly as the
    // flat makeIdRoute carried it.
    route('organizations/:id/ideas/:id/submissions/', {
        select: (db, p, _actor, organization) =>
            selectHeadsAtPath(
                db,
                submissionsUriPrefix(
                    requireOrganization(organization),
                    param(p, 1),
                ),
                'stateless',
            ),
    }),
    route('organizations/:id/ideas/:id/submissions/:sid', {
        put: (db, p, body, _actor, messagePair) =>
            postIdeaSubmissionOp(db, param(p, 2), body, messagePair),
    }),
    route('organizations/:id/flows/', {
        // GET serves the stored heads; the gate drops a
        // state-'deleted' one.
        select: collectionSelect(FLOWS_WIRING),
        // POST stays this hand-written create — unlike
        // ideas/projects, flows never folded genesis into
        // the document PUT (Decision 6).
        // Member-tier POST — /flows carries POST in
        // MEMBER_VERBS. The flow and its project join are
        // declared geneses in one statement, the shape a
        // genesis PUT /flows/:id and a PUT
        // /projects/:id/flows/:pfid would each carry, so a
        // resent create answers 409 and stores nothing. The
        // seed forms its own pairs (postFlowCreationOp).
        post: async (
            db, _p, body, _actor, messagePair, organization,
        ) => {
            const org = requireOrganization(organization);
            const b = validateFlowCreateBody(body);
            const documentBody = flowCreateDocumentBody(b);
            validateFlowDocumentBody(documentBody);
            const graph = flowGraphOf(documentBody.graph);
            // validateProjectFlowEntity accepts EXACTLY
            // project_id/flow_id/at — the keys b.projectFlow
            // already carries, so it is the join's body
            // verbatim.
            validateProjectFlowEntity(b.projectFlow);
            const projectId = pickString(
                b.projectFlow, 'project_id',
            );
            const formed = await formStateWrite({
                kind: 'siblings',
                received: requirePair(messagePair),
                siblings: [
                    {
                        method: 'PUT',
                        path: canonicalPath(org, '/flows/'),
                        name: b.id,
                        state: flowStoredEntityOf({
                            name: b.id,
                            messagePairId: b.id,
                            method: 'PUT',
                            body: documentBody,
                        }, org),
                        condition: {
                            kind: 'genesis', declarer: 'handler',
                        },
                    },
                    {
                        method: 'PUT',
                        path: canonicalPath(
                            org, '/projects/' + projectId + '/flows/',
                        ),
                        name: b.projectFlowId,
                        state: {
                            ...projectFlowEntityOf({
                                name: b.projectFlowId,
                                messagePairId: b.projectFlowId,
                                method: 'PUT',
                                body: b.projectFlow,
                            }),
                        },
                        condition: {
                            kind: 'genesis', declarer: 'handler',
                        },
                    },
                ],
                reader: { sees: 'whole' },
                answer: { kind: 'created', location: b.id },
            });
            const backed = backedWrite(db);
            await backed.backend.transaction(
                'readwrite',
                async (tx) => {
                    await tx.holdOrganization(org);
                    const view = backed.clientOn(tx);
                    await assertLiveFlowGraphWriteLaw(
                        view, org, graph,
                    );
                    return landStateWrite(view, formed);
                },
            );
        },
    }),
    // flows/:id takes a conditional PUT ('required'); the
    // statement judges its latch. Member-tier PUT.
    // The GET serves the stored head, which carries the
    // flow's state, sidecars, and trio; a state-'deleted'
    // head is Gone (spec §5).
    {
        segments: [
            'organizations', ':id', 'flows', ':id',
        ],
        select: documentSelect(FLOWS_WIRING),
        put: documentPutHandler(FLOWS_WIRING),
    },
    documentVersionsSelectRoute(FLOWS_WIRING),
    documentVersionSelectRoute(FLOWS_WIRING),
    ...chatRoutes(documentChatParent(FLOWS_WIRING)),
    // Undo-as-replay (Phase 14 Task 8): the restored state,
    // graphDelta/revivals server-computed into it
    // (SIDECAR-KEEP → deriveFlowGraphStates), lands through
    // the former on the client's tag. No flow_versions row
    // is read or written.
    route('organizations/:id/flows/:id/undo', {
        post: async (
            db, p, body, _actor, messagePair, organization,
        ) => {
            const id = param(p, 1);
            const b = validateFlowUndoBody(body);
            if (messagePair === undefined || organization === undefined) {
                // Never live for flows (member-tier POST, always
                // pair-wired) — kept so this handler's control
                // flow matches every other wired route's
                // defensive shape (TypeScript cannot prove
                // bearerExempt was false at this depth).
                return undefined;
            }
            const resolution = await resolveFlowUndoTarget(
                db, organization, id, messagePair.path,
            );
            if (resolution === undefined) {
                throw await missedReadError(
                    db, id, organization, 'flows',
                );
            }
            await postFlowUndoOp(
                db, id, organization, messagePair, resolution, b,
            );
            return undefined;
        },
    }),
    // Pair-chain GET flows/:id/versions[/]:etag is
    // registered above. Old table-backed :vid is a miss.
    // Project↔flow joins nest under their parent project:
    // param 0 is the path org, param 1 is the project, so the
    // SERVER filters the collection to that project (the org
    // fence still rides the facade re-entry). The leaf id is
    // param 2; PUT and DELETE are exposed exactly as the
    // flat makeIdRoute carried them. GET serves the stored
    // join heads at this project's prefix, in write order (a
    // join row carries no lifecycle state of its own).
    route('organizations/:id/projects/:id/flows/', {
        select: (db, p, _actor, organization) =>
            selectHeadsAtPath(
                db,
                projectFlowsUriPrefix(
                    requireOrganization(organization),
                    param(p, 1),
                ),
                'stateless',
            ),
    }),
    route('organizations/:id/projects/:id/flows/:pfid', {
        // Phase Final Task 2: project_flows ROW half stripped —
        // pure message-plane write (join derives from the ledger).
        // G6: reconstructed return is projectFlowEntityOf.
        put: async (db, p, body, _actor, messagePair) => {
            const pfid = param(p, 2);
            const entity = projectFlowEntityOf({
                name: pfid,
                messagePairId: pfid,
                method: 'PUT',
                body: withoutId(body),
            });
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
            return entity;
        },
        delete: async (db, _p, _actor, messagePair) => {
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
        },
    }),
    // The collection and entity GETs serve the stored heads:
    // a work order's head is its whole state.
    // POST stays this hand-written create — unlike
    // ideas/projects, work-orders never folded genesis into
    // the document PUT (Decision 6), mirroring flows' own
    // precedent, so a separate create verb remains here.
    // Member-tier POST — /work-orders carries POST in
    // MEMBER_VERBS.
    withWorkOrderSearch(withWorkOrderValueReader(route(
        'organizations/:id/work-orders/', {
            select: collectionSelect(WORK_ORDERS_WIRING),
            post: (
                db, _p, body, actor, messagePair, organization,
                roles,
            ) => postWorkOrderCreationOp(
                db, body, actor, messagePair, organization, roles,
            ),
        },
    ))),
    // work-orders/:id is the fourth family. PUT rides
    // documentPutHandler(WORK_ORDERS_WIRING) — member-tier
    // via MEMBER_VERBS['/work-orders']. Verbs stay
    // {get, put} — no DELETE.
    withWorkOrderValueReader(route('organizations/:id/work-orders/:id', {
        select: documentSelect(WORK_ORDERS_WIRING),
        put: documentPutHandler(WORK_ORDERS_WIRING),
    })),
    // A work order's history is its versions (spec §3):
    // every PUT, oldest first, each as stored; the
    // create's received POST is not a version.
    withWorkOrderValueReader(
        documentVersionsSelectRoute(WORK_ORDERS_WIRING),
    ),
    withWorkOrderValueReader(
        documentVersionSelectRoute(WORK_ORDERS_WIRING),
    ),
    ...chatRoutes(documentChatParent(WORK_ORDERS_WIRING)),
    // PUT claims and DELETE releases: operations on the work
    // order, answering its state. Member-tier via MEMBER_VERBS
    // GET/PUT/DELETE on /work-orders.
    route('organizations/:id/work-orders/:id/claim', {
        put: (
            db, p, body, actor, messagePair, organization, roles,
        ) => postWorkOrderClaimOp(
            db, param(p, 1), body, actor,
            requireOrganization(organization), roles, messagePair,
        ),
        delete: (
            db, p, actor, messagePair, organization, roles,
        ) => deleteWorkOrderClaimOp(
            db, param(p, 1), actor,
            requireOrganization(organization), roles, messagePair,
        ),
    }),
    // Member-tier POST — /work-orders carries POST in
    // MEMBER_VERBS, and isPermitted matches on the segment
    // prefix, so the sub-route is member-permitted like
    // /claim. Task 8 CUT: the gate rejects the legacy
    // fieldValues key here; only the seed lands it.
    route('organizations/:id/work-orders/:id/transition', {
        post: (
            db, p, body, actor, messagePair,
            organization, roles,
        ) => {
            if ('fieldValues' in body) {
                throw new ValidationError(
                    'WorkOrderTransitionBody.fieldValues'
                    + ' is retired: send set/clear against'
                    + ' the bound instance',
                );
            }
            return postWorkOrderTransitionOp(
                db, param(p, 1), body, actor,
                requireOrganization(organization), roles,
                messagePair,
            );
        },
    }),
    // A bind answers the work order's state; a rebind to
    // another instance is 409; no DELETE. Member-tier via
    // MEMBER_VERBS PUT on /work-orders.
    route('organizations/:id/work-orders/:id/binding', {
        put: (
            db, p, body, actor, messagePair, organization, roles,
        ) => postWorkOrderBindingOp(
            db, param(p, 1), body, actor,
            requireOrganization(organization), roles, messagePair,
        ),
    }),
    // Flow work-order joins nest under their parent flow:
    // param 0 is the path org, param 1 is the flow, so the
    // SERVER filters the collection to that flow. The leaf
    // id is param 2; only PUT is exposed (the
    // flat route never carried GET/DELETE on the leaf). GET
    // serves the stored join heads at this flow's prefix; a
    // join row carries no lifecycle state of its own.
    route('organizations/:id/flows/:id/work-orders/', {
        select: (db, p, _actor, organization) =>
            selectHeadsAtPath(
                db,
                flowWorkOrdersUriPrefix(
                    requireOrganization(organization),
                    param(p, 1),
                ),
                'stateless',
            ),
    }),
    route('organizations/:id/flows/:id/work-orders/:woid', {
        put: (db, p, body, actor, messagePair) =>
            postFlowWorkOrderDocumentOp(
                db, param(p, 2), body, actor, messagePair,
            ),
    }),
    // GET states/:id/field-values RETIRED (states-URI
    // elimination C4): field values ride the events of
    // GET organizations/:id/work-orders/:id/versions/.
    // PUT/DELETE states/:id/field-values/:fvid RETIRED
    // (Phase 15 Task 7): live writes ride the transition
    // fold only. WRITE_RESPONSE_SPECS entry + seed document
    // formation SURVIVE (finding 7).
    // Nested record-types surface (Task 2 READ + Task 3
    // WRITE + Task 9 composed POST). Org-nested primary
    // documents; member GET via MEMBER_VERBS
    // '/organizations/:id/record-types'; mutations stay admin
    // by absence. Handlers are inline (param index 1 is
    // :record-type-id) rather than the document-family
    // factories — documentPutHandler takes param 1 as id
    // on an org nest (param 0 is the path org). PUT
    // reuses postRecordDocumentOp (same state body /
    // pair append). POST lands a create or an edit through
    // the former, split by the body's kind.
    // DELETE is inline records/:id posture plus type RESTRICT.
    route(RECORD_TYPES_COLLECTION_PATTERN, {
        // The stored heads; the gate drops a state-'deleted'
        // one.
        select: (db, _p, _actor, organization) =>
            selectHeadsAtPath(
                db,
                recordTypesUriPrefix(
                    requireOrganization(organization),
                ),
                'state',
            ),
        // Admin-only composed create/edit (MEMBER_VERBS has
        // GET only). A create lands the type and each
        // attribute as declared geneses in one statement, so a
        // resent create answers 409 and stores nothing. An
        // edit is an operation on the type, latched on its
        // head (postRecordTypeEditOp).
        post: async (
            db, _p, body, _actor, messagePair, organization,
        ) => {
            const org = requireOrganization(organization);
            const received = requirePair(messagePair);
            const b = validateRecordWriteBody(body);
            if (b.kind === 'edit') {
                return postRecordTypeEditOp(db, received, b, org);
            }
            // Interpretation T: the one presence check a
            // handler makes. A create names no head.
            if (rawIfMatchFromMessagePair(received) !== undefined) {
                throw new ApiError(
                    'POST ' + recordTypesUriPrefix(org)
                        + ' takes no If-Match on a create',
                    HTTP_BAD_REQUEST,
                );
            }
            const documentBody = recordDocumentBodyOf(b);
            validateRecordDocumentBody(documentBody);
            const attributes: StateSibling[] = b.attributes.map(
                (attr) => {
                    return {
                        method: 'PUT',
                        path: attributesUriPrefix(org, b.id),
                        name: attr.id,
                        state: nestedAttributeWireOf(
                            org, b.id, attr.id,
                            recordAttributeDocumentBodyOf(
                                attr as unknown as
                                    Record<string, unknown>,
                            ),
                        ),
                        condition: {
                            kind: 'genesis', declarer: 'handler',
                        },
                    };
                },
            );
            await runStateWrite(db, {
                kind: 'siblings',
                received,
                siblings: [
                    {
                        method: 'PUT',
                        path: recordTypesUriPrefix(org),
                        name: b.id,
                        state: {
                            ...recordTypeEntityOf({
                                name: b.id,
                                messagePairId: b.id,
                                method: 'PUT',
                                body: documentBody,
                            }, org),
                        },
                        condition: {
                            kind: 'genesis', declarer: 'handler',
                        },
                    },
                    ...attributes,
                ],
                reader: { sees: 'whole' },
                answer: { kind: 'created', location: b.id },
            });
        },
    }),
    route(RECORD_TYPE_DETAIL_PATTERN, {
        // The stored head's ETag is the tag a composed edit
        // latches; a deleted type is Gone (spec §5).
        select: async (db, p, _actor, organization) => {
            const organizationId = requireOrganization(
                organization,
            );
            const id = param(p, 1);
            const head = await db.messagePairs.getHeadPair(
                recordTypesUriPrefix(organizationId), id,
            );
            if (head === null) {
                throw await missedReadError(
                    db, id, organizationId, RECORD_TYPES_TABLE,
                );
            }
            return wholeHeadSelection(
                head, 'state', RECORD_TYPES_TABLE, id,
            );
        },
        put: (db, p, body, actor, messagePair) =>
            postRecordDocumentOp(
                db, param(p, 1), body, actor, messagePair,
            ),
        // Admin DELETE with NET-NEW type RESTRICT. RESTRICT
        // check and tombstone append share one tx; referrer
        // scan awaits only row ops on the view (AGENTS.md §
        // Transaction bodies await only row ops). Path org
        // is already gate-matched to
        // the token org; DeleteHandler has no fence arg.
        delete: async (db, params, _actor, messagePair) => {
            const organization = requireOrganization(
                param(params, 0),
            );
            const id = param(params, 1);
            await db.readTransaction(async (view) => {
                const refs =
                    await collectRecordTypeReferrers(
                        view, organization, id,
                    );
                if (hasTypeReferrers(refs)) {
                    throw new ApiError(
                        describeTypeReferrers(id, refs),
                        HTTP_CONFLICT,
                    );
                }
            });
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
        },
    }),
    route(RECORD_TYPE_VERSIONS_PATTERN, {
        select: async (db, p, _actor, organization) => {
            const organizationId = requireOrganization(
                organization,
            );
            const id = param(p, 1);
            return selectVersionsAt(
                db,
                recordTypesUriPrefix(organizationId),
                id,
                'state',
                'record_types',
                { sees: 'whole' },
                async () => {
                    throw await missedReadError(
                        db, id, organizationId,
                        'record_types',
                    );
                },
            );
        },
    }),
    route(RECORD_TYPE_VERSION_PATTERN, {
        select: async (db, p, _actor, organization) => {
            const organizationId = requireOrganization(
                organization,
            );
            const id = param(p, 1);
            const etag = param(p, 2);
            return selectVersionAt(
                db,
                recordTypesUriPrefix(organizationId),
                id,
                etag,
                'state',
                'record_types',
                { sees: 'whole' },
                async () => {
                    throw await missedReadError(
                        db, id, organizationId,
                        'record_types',
                    );
                },
            );
        },
    }),
    // Nested attributes collection (Task 7): member GET under
    // a live type. Parent probe first (record_types 404);
    // then the stored heads at .../attributes/. No POST
    // (parity with the flat family — composed op + PUT are
    // the creators).
    route(ATTRIBUTES_COLLECTION_PATTERN, {
        select: async (db, p, _actor, organization) => {
            const organizationId = requireOrganization(
                organization,
            );
            const typeId = param(p, 1);
            await requireRecordTypeExists(
                db, organizationId, typeId,
            );
            return selectHeadsAtPath(
                db,
                attributesUriPrefix(organizationId, typeId),
                'stateless',
            );
        },
    }),
    // Nested attribute detail (Task 7): member GET, admin
    // PUT (create vs replace by head presence), admin DELETE
    // with four-leg RESTRICT. A deep sub-family: parent
    // type 404 + path org gate.
    route(ATTRIBUTE_DETAIL_PATTERN, {
        // A missing or deleted parent type stays 404; the
        // stored body already carries the path keys the PUT
        // stamped, and a removed attribute is Gone (spec §5).
        select: async (db, p, _actor, organization) => {
            const organizationId = requireOrganization(
                organization,
            );
            const typeId = param(p, 1);
            const attrId = param(p, 2);
            await requireRecordTypeExists(
                db, organizationId, typeId,
            );
            const head = await db.messagePairs.getHeadPair(
                attributesUriPrefix(organizationId, typeId),
                attrId,
            );
            if (head === null) {
                throw await missedReadError(
                    db, attrId, organizationId,
                    'record_attributes',
                );
            }
            return wholeHeadSelection(
                head, 'stateless', 'record_attributes', attrId,
            );
        },
        put: async (db, p, body, _actor, messagePair) => {
            const org = param(p, 0);
            const typeId = param(p, 1);
            await requireRecordTypeExists(db, org, typeId);
            validateAttributeDocument(withoutId(body));
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
            return;
        },
        delete: async (db, p, _actor, messagePair) => {
            const org = param(p, 0);
            const typeId = param(p, 1);
            const attrId = param(p, 2);
            await requireRecordTypeExists(db, org, typeId);
            if (messagePair === undefined) {
                throw new Error(
                    'nested attribute DELETE without pair',
                );
            }
            const prefix = attributesUriPrefix(org, typeId);
            const messagePairs = await db.messagePairs.getCollectionPairs(
                prefix,
            );
            if (!deriveDocumentsAt(
                messagePairs, prefix,
            ).has(attrId)) {
                throw await missedReadError(
                    db, attrId, org, 'record_attributes',
                );
            }
            await db.readTransaction(async (view) => {
                await deleteRecordAttributeSafe(
                    view, org, attrId, typeId,
                );
            });
            await runWrite(
                db,
                attemptFor([messagePair]),
                [messagePair],
            );
        },
    }),
    // Nested instances collection: member GET under a live
    // type. Parent probe first, so a type never written
    // answers 404; each live head is served as its document
    // GET serves it, projected by the reader's attribute
    // roles.
    route(INSTANCES_COLLECTION_PATTERN, {
        select: async (
            db, p, _actor, organization, roles,
        ) => {
            const organizationId = requireOrganization(
                organization,
            );
            const typeId = param(p, 1);
            await requireRecordTypeExists(
                db, organizationId, typeId,
            );
            return {
                ...await selectHeadsAtPath(
                    db,
                    instancesUriPrefix(organizationId, typeId),
                    'stateless',
                ),
                reader: instanceReader(
                    await loadAttributeSchemaById(
                        db, organizationId, typeId,
                    ),
                    roles,
                ),
            };
        },
    }),
    // Nested instance versions. Each stored PUT is served
    // as the detail GET serves the head, projected by the
    // reader's current attribute schema, oldest first.
    // Parent type miss first. A tombstone is Gone.
    route(INSTANCE_VERSIONS_PATTERN, {
        select: async (
            db, p, _actor, organization, roles,
        ) => {
            const organizationId = requireOrganization(
                organization,
            );
            const typeId = param(p, 1);
            const instanceId = param(p, 2);
            await requireRecordTypeExists(
                db, organizationId, typeId,
            );
            const selection = await selectVersionsAt(
                db,
                instancesUriPrefix(organizationId, typeId),
                instanceId,
                'stateless',
                'record_instances',
                instanceReader(
                    await loadAttributeSchemaById(
                        db, organizationId, typeId,
                    ),
                    roles,
                ),
                async () => {
                    throw await missedReadError(
                        db, instanceId, organizationId,
                        'record_instances',
                    );
                },
            );
            if (
                selection.kind === 'versions'
                && selection.head.method === 'DELETE'
            ) {
                throw new RetiredEntityError(
                    'record_instances', instanceId,
                );
            }
            return selection;
        },
    }),
    route(INSTANCE_VERSION_PATTERN, {
        select: async (
            db, p, _actor, organization, roles,
        ) => {
            const organizationId = requireOrganization(
                organization,
            );
            const typeId = param(p, 1);
            const instanceId = param(p, 2);
            const etag = param(p, 3);
            await requireRecordTypeExists(
                db, organizationId, typeId,
            );
            const selection = await selectVersionAt(
                db,
                instancesUriPrefix(organizationId, typeId),
                instanceId,
                etag,
                'stateless',
                'record_instances',
                instanceReader(
                    await loadAttributeSchemaById(
                        db, organizationId, typeId,
                    ),
                    roles,
                ),
                async () => {
                    throw await missedReadError(
                        db, instanceId, organizationId,
                        'record_instances',
                    );
                },
            );
            if (
                selection.kind === 'version'
                && selection.head.method === 'DELETE'
            ) {
                throw new RetiredEntityError(
                    'record_instances', instanceId,
                );
            }
            return selection;
        },
    }),
    ...chatRoutes(instanceChatParent),
    // Nested instance detail (Task 20): public PUT is
    // 405. A PATCH with If-None-Match: * declares a new
    // instance; one with If-Match names the head it
    // follows. Task 16 GET projection: never written
    // 404 (missedReadError R2), retired 410. Task 18
    // DELETE tombstone-wins R4/R9. Ladder PATCH
    // declared: parent type 404 → body 400 (set
    // required; clear forbidden) → write-ACL 403 →
    // value 400 → one statement (received PATCH +
    // revision PUT), whose never-written latch answers
    // 412 over a live instance and 410 over a
    // tombstone. Ladder PATCH in order: tombstone 410
    // → shape → unknown attr → ACL on set∪clear →
    // value on set → one statement, which judges the
    // tag.
    // Ladder DELETE: parent type 404 → document spent
    // (any pair, including tombstone) else missedReadError;
    // in-tx re-probe + append tombstone (R4 ledger-
    // complete).
    // DELETE takes its conditional from the spec's delete
    // slot and forms no response body.
    route(INSTANCE_DETAIL_PATTERN, {
        select: async (
            db, p, _actor, organization, roles,
        ) => {
            const organizationId = requireOrganization(
                organization,
            );
            const typeId = param(p, 1);
            const instanceId = param(p, 2);
            await requireRecordTypeExists(
                db, organizationId, typeId,
            );
            const head = await db.messagePairs.getHeadPair(
                instancesUriPrefix(organizationId, typeId),
                instanceId,
            );
            if (head === null) {
                throw await missedReadError(
                    db, instanceId, organizationId,
                    'record_instances',
                );
            }
            if (head.method === 'DELETE') {
                throw new RetiredEntityError(
                    'record_instances', instanceId,
                );
            }
            return {
                kind: 'document', head,
                lifecycle: 'stateless',
                table: 'record_instances', id: instanceId,
                reader: instanceReader(
                    await loadAttributeSchemaById(
                        db, organizationId, typeId,
                    ),
                    roles,
                ),
            };
        },
        patch: (db, p, body, actor, messagePair, organization,
            roles,
        ) => postInstancePatchOp(
            db, p, body, actor, messagePair, organization, roles,
        ),
        delete: (db, p, actor, messagePair, organization, roles,
        ) => postInstanceDeleteOp(
            db, p, actor, messagePair, organization, roles,
        ),
    }),
    // Flow↔record bindings nest under their parent flow:
    // param 0 is the path org, param 1 is the flow, so the
    // SERVER filters the collection to that flow. The leaf
    // id is param 2. The collection serves the stored join
    // heads at this flow's prefix (a join row carries no
    // lifecycle state of its own); the by-id GET serves one
    // of them, and a DELETE head is Gone (spec §5).
    // flows/:id/versions table-backed nested read RETIRED
    // Phase 15 Task 7 (zero callers).
    route('organizations/:id/flows/:id/records/', {
        select: (db, p, _actor, organization) =>
            selectHeadsAtPath(
                db,
                flowRecordsUriPrefix(
                    requireOrganization(organization),
                    param(p, 1),
                ),
                'stateless',
            ),
    }),
    route('organizations/:id/flows/:id/records/:frid', {
        select: async (db, p, _actor, organization) => {
            const organizationId = requireOrganization(
                organization,
            );
            const flowId = param(p, 1);
            const joinId = param(p, 2);
            const head = await db.messagePairs.getHeadPair(
                flowRecordsUriPrefix(organizationId, flowId),
                joinId,
            );
            if (head === null) {
                // Probe the parent flow: a foreign flow's
                // join 403s; a miss on an own or absent flow
                // stays 404.
                throw await missedReadError(
                    db, joinId, organizationId, 'flow_records',
                    flowId,
                );
            }
            return wholeHeadSelection(
                head, 'stateless', 'flow_records', joinId,
            );
        },
        put: (db, p, body, actor, messagePair, organization) =>
            postFlowRecordDocumentOp(
                db, param(p, 2), body, actor,
                requireOrganization(organization), messagePair,
            ),
        // Phase Final Task 2: flow_records ROW half stripped —
        // DELETE is a pure message-plane tombstone append.
        delete: async (db, _p, _actor, messagePair) => {
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
        },
    }),
    // Flow tags: the codebase's FIRST message-plane-ONLY document
    // family (Phase 14 Task 9, election #2's companion) — no
    // backing table, no dual-write, derived entirely from message
    // pairs. Bespoke route() wiring reusing deriveDocumentsAt/
    // documentMessagePairsAt exactly like the identities/:id/pii analog
    // (gate 8); a repeat PUT records Supersedes. The tags
    // route takes its own entry's conditional, never the
    // flow entity's: its pattern never equals
    // organizations/:id/flows/:id. The
    // tag NAME (param 2) is the document's own name — the FIRST
    // user-authored path segment in this codebase
    // (validateFlowTagName, api/validators.ts), validated ONLY at
    // the write gate below (WRITE_RESPONSE_SPECS), never re-checked
    // on GET/DELETE — mirroring how every sibling family's :id
    // param is unchecked on read (a document that never validly
    // wrote can never be found either way). DELETE is MARKED, not
    // physical: postFlowTagDocumentOp appends a DELETE pair at the
    // SAME document, and the GET serves the tag's stored head,
    // so a DELETE head is Gone (spec §5), exactly like every
    // other document family. PUT and DELETE share ONE op
    // (postFlowTagDocumentOp) since NEITHER needs `id` or `body` —
    // the pair alone (formed by the gate from the matched route)
    // carries the document and the method; a hand-written DELETE
    // closure calling the SAME op keeps the PUT-only op's own name
    // honest (it writes a tag document, never a tombstone) while
    // avoiding a second, byte-identical transaction body.
    // Member-tier — '/flows/:id/tags' carries GET/PUT/DELETE in
    // MEMBER_VERBS (api/authorization.ts), mirroring
    // '/flows/:id/records'.
    route('organizations/:id/flows/:id/tags/:name', {
        select: async (db, p, _actor, organization) => {
            const organizationId = requireOrganization(
                organization,
            );
            const flowId = param(p, 1);
            const name = param(p, 2);
            const head = await db.messagePairs.getHeadPair(
                flowTagsUriPrefix(organizationId, flowId), name,
            );
            if (head === null) {
                // Probe the parent flow: a foreign flow's tag
                // 403s; a miss on an own or absent flow stays
                // 404.
                throw await missedReadError(
                    db, name, organizationId, 'flow_tags', flowId,
                );
            }
            return wholeHeadSelection(
                head, 'stateless', 'flow_tags', name,
            );
        },
        put: (db, _p, _body, _actor, messagePair) =>
            postFlowTagDocumentOp(db, messagePair),
        delete: (db, _p, _actor, messagePair) =>
            postFlowTagDocumentOp(db, messagePair),
    }),

    // Hand-written in place of makeIdRoute<OrganizationEntity>
    // so PUT can append its message pair — the factory's fixed
    // closures have no per-family pair selector (see
    // message-pair.ts). Verbs stay {get, put}. organizations
    // is DOCUMENT-class: a repeat PUT records Supersedes.
    // GLOBAL plane — no organization_id stamp (this table IS
    // the tenant root). A bespoke selector, not the generic
    // documentSelect(wiring): that machinery requires a wiring
    // row's documentOp, and organizations has none. The gate's
    // membership fence answers a foreign organization 403
    // before this selector runs, so a miss here is genuine
    // absence. Phase Final Task 2: the organizations ROW half
    // is stripped — pure message-plane write
    // (postFlowTagDocumentOp shape). WRITE_RESPONSE_SPECS
    // successBody forms the stored bytes via
    // organizationEntityOf; GET serves them as stored.
    // Its QUERY searches the organization's ideas, projects,
    // and people through their own collection GETs'
    // selects; the fence has matched the path to the token.
    route('organizations/:id', {
        select: (db, p) => selectHeadAtPath(
            db, canonicalPath(undefined, '/organizations/'),
            param(p, 0), 'organizations',
        ),
        selectMatching: organizationSearch({
            ideas: collectionSelect(IDEAS_WIRING),
            projects: collectionSelect(PROJECTS_WIRING),
        }),
        put: putLiveOrganizationDocumentOp,
    }),
    route('organizations/:id/versions/', {
        select: (db, p) => {
            const id = param(p, 0);
            const prefix = canonicalPath(
                undefined, '/organizations/',
            );
            return selectVersionsAt(
                db, prefix, id, 'stateless',
                'organizations', { sees: 'whole' },
                async () => {
                    throw new EntityNotFoundError(
                        'organizations', id,
                    );
                },
            );
        },
    }),
    route('organizations/:id/versions/:etag', {
        select: (db, p) => {
            const id = param(p, 0);
            const etag = param(p, p.length - 1);
            return selectVersionAt(
                db,
                canonicalPath(
                    undefined, '/organizations/',
                ),
                id, etag, 'stateless', 'organizations',
                { sees: 'whole' },
                async () => {
                    throw new EntityNotFoundError(
                        'organizations', id,
                    );
                },
            );
        },
    }),
    // Invitation send nest. POST grants pending. PUT
    // revokes. Storage prefix stays /invitations/.
    route('organizations/:id/invitations/', {
        query: invitationsViewQueryOf,
        select: getOrganizationInvitations,
        post: postOrganizationInvitation,
    }),
    withMembershipSearch(route('organizations/:id/memberships/', {
        query: membershipsViewQueryOf,
        select: getOrganizationInvitations,
        post: postOrganizationMembership,
    })),
    route(
        'organizations/:id/invitations/:membership-id',
        {
            select: getInvitationOnOrganizationNest,
            put: putInvitationOnOrganizationNest,
        },
    ),
    // The membership's profile: what this organization
    // says about the person in the seat. Every member reads
    // it; an organization admin alone writes and removes it.
    // The pattern's last segment ('profile') is a document
    // name, as PII's is: storedPathAndNameOf keeps the
    // document beside its membership.
    route(PROFILE_ROUTE_PATTERN, {
        select: selectMembershipProfile,
        put: putMembershipProfile,
        delete: deleteMembershipProfile,
    }),
    // The seat's member PII: what this organization's members
    // read of the person in the seat. Every member reads a
    // member's; an organization admin reads every seat's, and
    // alone writes and removes it on this door. The pattern's
    // last segment is the document's name, as the profile's
    // is.
    route(ORGANIZATION_MEMBER_PII_ROUTE_PATTERN, {
        select: selectMemberPiiOnOrganizationNest,
        put: putMemberPii,
        delete: deleteMemberPiiOnOrganizationNest,
    }),
    route(
        'organizations/:id/invitations/:membership-id'
            + '/versions/',
        {
            select: getInvitationVersionsOnOrganizationNest,
        },
    ),
    // Resend: the invitation's mail again, and its delivery
    // event.
    route(
        'organizations/:id/invitations/:membership-id'
            + '/deliveries/',
        {
            post: postInvitationDelivery,
        },
    ),
    route(
        'organizations/:id/invitations/:membership-id'
            + '/versions/:etag',
        {
            select: getInvitationVersionOnOrganizationNest,
        },
    ),
    // Absorbed (Phase 4 Task 2) into the generic
    // documentEntityRoute — GET dispatches to the derived
    // entity, PUT to postIdeaDocumentOp, wire-identical to the
    // hand-written {get, put} pair it replaces. The Decision-7/
    // MEMBER_ID-CAVEAT prose that lived here moved to the
    // IDEAS_WIRING block above.
    documentEntityRoute(IDEAS_WIRING),
    documentVersionsSelectRoute(IDEAS_WIRING),
    documentVersionSelectRoute(IDEAS_WIRING),
    ...chatRoutes(documentChatParent(IDEAS_WIRING)),
    // Absorbed (Phase 4 Task 2) into the generic
    // documentEntityRoute — see the ideas/:id entry above for
    // the shared rationale; the Decision-7/MEMBER_ID-CAVEAT
    // prose moved to the PROJECTS_WIRING block above.
    documentEntityRoute(PROJECTS_WIRING),
    documentVersionsSelectRoute(PROJECTS_WIRING),
    documentVersionSelectRoute(PROJECTS_WIRING),
    ...chatRoutes(documentChatParent(PROJECTS_WIRING)),
    // GET serves the stored heads through the generic
    // collectionSelect. POST stays this hand-written
    // create — objectives' own create lands the document PLUS
    // its first revision in one statement, mirroring
    // records'/work-orders' own precedent.
    route('organizations/:id/objectives/', {
        select: collectionSelect(OBJECTIVES_WIRING),
        // The objective and its first revision are declared
        // geneses in one statement, the shape a genesis PUT
        // /objectives/:id and a PUT
        // /objectives/:id/revisions/:rid would each carry, so
        // a resent create answers 409 and stores nothing. The
        // seed forms its own pairs (postObjectiveCreationOp).
        post: async (
            db, _p, body, _actor, messagePair, organization,
        ) => {
            const org = requireOrganization(organization);
            const b = validateObjectiveCreateBody(body);
            const documentBody = objectiveDocumentBodyOf(b);
            validateObjectiveDocumentBody(documentBody);
            const revisionBody = objectiveRevisionBodyOf(b);
            validateObjectiveRevisionEntity(revisionBody);
            await runStateWrite(db, {
                kind: 'siblings',
                received: requirePair(messagePair),
                siblings: [
                    {
                        method: 'PUT',
                        path: canonicalPath(org, '/objectives/'),
                        name: b.id,
                        state: {
                            ...objectiveDocumentEntityOf({
                                name: b.id,
                                messagePairId: b.id,
                                method: 'PUT',
                                body: documentBody,
                            }, org),
                        },
                        condition: {
                            kind: 'genesis', declarer: 'handler',
                        },
                    },
                    {
                        method: 'PUT',
                        path: canonicalPath(
                            org,
                            '/objectives/' + b.id + '/revisions/',
                        ),
                        name: b.revisionId,
                        state: {
                            ...objectiveRevisionEntityOf({
                                name: b.revisionId,
                                messagePairId: b.revisionId,
                                method: 'PUT',
                                body: revisionBody,
                            }),
                        },
                        condition: {
                            kind: 'genesis', declarer: 'handler',
                        },
                    },
                ],
                reader: { sees: 'whole' },
                answer: { kind: 'created', location: b.id },
            });
        },
    }),
    // objectives/:id is the seventh family. GET is FLIPPED
    // (Task 7): absorbed into the generic documentEntityRoute —
    // GET dispatches to documentSelect(OBJECTIVES_WIRING) and
    // serves the stored head. PUT stays
    // documentPutHandler(OBJECTIVES_WIRING), unchanged from
    // before this flip (Task 2); objectives/:id has no DELETE
    // today, mirroring the ideas/projects/work-orders
    // precedent that already rides this same
    // documentEntityRoute shape.
    documentEntityRoute(OBJECTIVES_WIRING),
    documentVersionsSelectRoute(OBJECTIVES_WIRING),
    documentVersionSelectRoute(OBJECTIVES_WIRING),
    ...chatRoutes(documentChatParent(OBJECTIVES_WIRING)),
    documentCollectionRoute(AI_AGENTS_WIRING),
    route('organizations/:id/ai-agents/:id', {
        select: documentSelect(AI_AGENTS_WIRING),
        put: memberDocumentEdit(
            AI_AGENTS_WIRING, AI_MEMBER_NAME_REFUSED,
        ),
    }),
    documentVersionsSelectRoute(AI_AGENTS_WIRING),
    documentVersionSelectRoute(AI_AGENTS_WIRING),
    documentCollectionRoute(SERVICES_WIRING),
    route('organizations/:id/services/:id', {
        select: documentSelect(SERVICES_WIRING),
        put: memberDocumentEdit(
            SERVICES_WIRING, SERVICE_MEMBER_NAME_REFUSED,
        ),
    }),
    documentVersionsSelectRoute(SERVICES_WIRING),
    documentVersionSelectRoute(SERVICES_WIRING),
    // Objective revisions nest under their parent objective:
    // param 0 is the path org, param 1 is the objective, so
    // the SERVER filters the collection to that objective
    // (the org fence still rides the facade re-entry). GET
    // serves the stored heads at this objective's prefix (a
    // nested document carries no lifecycle state of its
    // own). The leaf id is param 2; only PUT is exposed.
    route('organizations/:id/objectives/:id/revisions/', {
        select: (db, p, _actor, organization) =>
            selectHeadsAtPath(
                db,
                objectiveRevisionsUriPrefix(
                    requireOrganization(organization),
                    param(p, 1),
                ),
                'stateless',
            ),
    }),
    // Hand-written so PUT can append its message pair in the
    // same transaction (see message-pair.ts). Phase Final
    // Task 2: objective_revisions ROW half stripped — pure
    // message-plane write. WRITE_RESPONSE_SPECS successBody forms
    // the wire bytes; the reconstructed return is for type
    // parity with the former store put.
    route('organizations/:id/objectives/:id/revisions/:rid', {
        put: async (db, p, body, _actor, messagePair) => {
            const id = param(p, 2);
            const entity = objectiveRevisionEntityOf({
                name: id,
                messagePairId: id,
                method: 'PUT',
                body: withoutId(body),
            });
            // Phase Final Task 2: objective_revisions ROW
            // half stripped.
            if (messagePair !== undefined) {
                await runWrite(
                    db,
                    attemptFor([messagePair]),
                    [messagePair],
                );
            }
            return entity;
        },
    }),
    // Objective baseline scores nest under their parent
    // project: param 0 is the path org, param 1 is the
    // project, so the SERVER filters the collection to that
    // project (the org fence still rides the facade
    // re-entry). GET serves the stored heads at this
    // project's prefix, as the revisions above do. The leaf
    // id is param 2; only PUT is exposed.
    route(
        'organizations/:id/projects/:id'
        + '/objective-baseline-scores/',
        {
        select: (db, p, _actor, organization) =>
            selectHeadsAtPath(
                db,
                scoresUriPrefix(
                    requireOrganization(organization),
                    param(p, 1),
                    'objective-baseline-scores',
                ),
                'stateless',
            ),
    }),
    route(
        'organizations/:id/projects/:id'
        + '/objective-baseline-scores/:sid',
        {
        put: (db, p, body, actor, messagePair) =>
            postBaselineScoreDocumentOp(
                db, param(p, 2), body, actor, messagePair,
            ),
    }),
    // Objective actual scores nest under their parent project,
    // identically: param 0 is the path org, param 1 is the
    // project (server filter), leaf id is param 2, PUT only.
    // GET serves the stored heads at this project's prefix.
    route(
        'organizations/:id/projects/:id'
        + '/objective-actual-scores/',
        {
        select: (db, p, _actor, organization) =>
            selectHeadsAtPath(
                db,
                scoresUriPrefix(
                    requireOrganization(organization),
                    param(p, 1),
                    'objective-actual-scores',
                ),
                'stateless',
            ),
    }),
    route(
        'organizations/:id/projects/:id'
        + '/objective-actual-scores/:sid',
        {
        put: (db, p, body, actor, messagePair) =>
            postActualScoreDocumentOp(
                db, param(p, 2), body, actor, messagePair,
            ),
    }),
    // Bulk lifecycle collection RETIRED (states-URI
    // elimination C3): the five-source union is gone.
    // Per-entity history lives on GET <family>/:id/versions/.
    // Nested field-values collection retired with C4
    // (events carry them). bare states/:id
    // is already a router 404 (states-document retirement
    // Task 13). Per-entity history alias retired with C2.
];

export function matchRoute(
    table: readonly Route[],
    pathSegments: string[],
): { route: Route; params: string[] } | null {
    for (
        const routeDefinition of table
    ) {
        if (
            routeDefinition.segments.length
            !== pathSegments.length
        ) {
            continue;
        }
        const params: string[] = [];
        let matched = true;
        for (
            let i = 0;
            i
                < routeDefinition.segments
                    .length;
            i++
        ) {
            if (
                routeDefinition
                    .segments[i]!
                    .startsWith(':')
            ) {
                // A trailing / is a collection
                // segment, never an :id.
                const captured =
                    pathSegments[i]!;
                if (captured === '') {
                    matched = false;
                    break;
                }
                params.push(captured);
            } else if (
                routeDefinition.segments[i]
                !== pathSegments[i]
            ) {
                matched = false;
                break;
            }
        }
        if (matched) {
            return {
                route: routeDefinition,
                params,
            };
        }
    }
    return null;
}
