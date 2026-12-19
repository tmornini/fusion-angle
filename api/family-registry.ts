// The per-family registry: the single source of truth for a
// family's cross-cutting properties — organization-nesting
// tier and create-document body field —
// that Phase 1 spread across parallel literal tables in
// message-pair.ts (ORGANIZATION_NESTED_FIRST_SEGMENTS,
// CREATE_BODY_ID_FIELDS). Ideas is the FIRST registered family
// (Phase 2 Task 1); each later family's registration retires
// its OWN entries from those literals, never both at once — a
// registered family answers ONLY from here.
//
// The standing rule: this registry is the single source of
// family wiring. Slots grow only on per-family evidence — two
// instances are coincidence, three is pattern — never ahead of
// it. Aspirational families (policy, transform, ownership,
// among others) wait for their own demand before a slot, a
// registration, or a helper is added on their behalf.

export interface FamilyRegistration {
    readonly family: string;        // first path segment
    readonly organizationNested: boolean; // path tier
    readonly createBodyIdField: string; // genesis document
}

export const FAMILY_REGISTRY: readonly FamilyRegistration[] = [
    {
        family: 'ideas',
        organizationNested: true,
        createBodyIdField: 'id',
    },
    {
        family: 'projects',
        organizationNested: true,
        createBodyIdField: 'id',
    },
    {
        family: 'flows',
        organizationNested: true,
        createBodyIdField: 'id',
    },
    {
        family: 'work-orders',
        organizationNested: true,
        createBodyIdField: 'id',
    },
    {
        family: 'record-types',
        organizationNested: true,
        createBodyIdField: 'id',
    },
    {
        // Nested attributes under a type share storage under
        // the type prefix; this row remains for registry
        // completeness (stateless sub-family).
        family: 'record-attributes',
        organizationNested: true,
        createBodyIdField: 'id',
    },
    {
        family: 'objectives',
        organizationNested: true,
        createBodyIdField: 'id',
    },
    {
        family: 'identities',
        organizationNested: false, // GLOBAL plane: the
            // identity spine spans every organization,
            // never scoped to one.
        createBodyIdField: 'id', // INERT — no collection
            // POST exists for identities (route(
            // 'identities/', {get}) is GET-only).
    },
    {
        family: 'organizations',
        organizationNested: false, // the tenant ROOT
            // itself: an organization can never be nested
            // under another organization — global plane,
            // like identities.
        createBodyIdField: 'id', // INERT — no collection
            // POST exists for organizations (route(
            // 'organizations', {get}) is GET-only).
    },
    {
        family: 'ai-agents',
        organizationNested: true, // organization plane:
            // one document per organization; genesis is
            // the members statement (Task 6).
        createBodyIdField: 'id', // INERT — no collection
            // POST exists; genesis is the members
            // statement (Task 6).
    },
    {
        family: 'services',
        organizationNested: true, // organization plane:
            // one document per organization.
        createBodyIdField: 'id', // INERT — no collection
            // POST exists; genesis is the members
            // statement.
    },
    {
        family: 'invitations',
        organizationNested: false, // GLOBAL plane:
            // one document per membership, never
            // nested under an organization.
        createBodyIdField: 'id', // INERT — no
            // collection POST at /invitations/; the
            // HTTP views POST at the organization nest.
    },
];

export function familyRegistration(
    family: string,
): FamilyRegistration | undefined {
    return FAMILY_REGISTRY.find(
        (entry) => entry.family === family,
    );
}

// Org-nested record-types wire paths (Task 2). Nested-
// primary; the path org is never authorization alone — the
// gate's org-match arm compares it to the fenced token org.
export const RECORD_TYPES_COLLECTION_PATTERN =
    'organizations/:organization-id/record-types/';
export const RECORD_TYPE_DETAIL_PATTERN =
    RECORD_TYPES_COLLECTION_PATTERN + ':record-type-id';
export const RECORD_TYPE_VERSIONS_PATTERN =
    RECORD_TYPE_DETAIL_PATTERN + '/versions/';
export const RECORD_TYPE_VERSION_PATTERN =
    RECORD_TYPE_VERSIONS_PATTERN + ':etag';
// Nested attributes under a record type (Task 7).
export const ATTRIBUTES_COLLECTION_PATTERN =
    RECORD_TYPE_DETAIL_PATTERN + '/attributes/';
export const ATTRIBUTE_DETAIL_PATTERN =
    ATTRIBUTES_COLLECTION_PATTERN + ':attribute-id';
// Nested instances under a record type (Task 20: public
// PUT is 405; PATCH creates and updates).
export const INSTANCES_COLLECTION_PATTERN =
    RECORD_TYPE_DETAIL_PATTERN + '/instances/';
export const INSTANCE_DETAIL_PATTERN =
    INSTANCES_COLLECTION_PATTERN + ':instance-id';
export const INSTANCE_VERSIONS_PATTERN =
    INSTANCE_DETAIL_PATTERN + '/versions/';
export const INSTANCE_VERSION_PATTERN =
    INSTANCE_VERSIONS_PATTERN + ':etag';
// A chat nests under each document a member works on: its
// messages are stateless documents at the parent's own
// path, in a table of their own.
export const CHAT_PARENT_PATTERNS: readonly string[] = [
    'organizations/:id/ideas/:id',
    'organizations/:id/projects/:id',
    'organizations/:id/flows/:id',
    'organizations/:id/objectives/:id',
    'organizations/:id/work-orders/:id',
    INSTANCE_DETAIL_PATTERN,
];
export const CHAT_COLLECTION_PATTERNS: readonly string[] =
    CHAT_PARENT_PATTERNS.map((parent) => parent + '/chat/');
export const CHAT_MESSAGE_PATTERNS: readonly string[] =
    CHAT_PARENT_PATTERNS.map(
        (parent) => parent + '/chat/:message-id',
    );
export const CHAT_MESSAGES_TABLE = 'chat_messages';
// A credential nests under its identity.
export const CREDENTIALS_COLLECTION_PATTERN =
    'identities/:id/credentials/';
export const CREDENTIAL_DETAIL_PATTERN =
    CREDENTIALS_COLLECTION_PATTERN + ':cid';
