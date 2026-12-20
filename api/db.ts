import type {
    MessagePairEntity,
} from '../shared/types.ts';
import type {
    Attempt,
    StatementAnswer,
    StatementBind,
} from '../shared/ledger-statement.ts';
import type { ComponentState } from
    '../shared/system-status.ts';

export class EntityNotFoundError extends Error {
    readonly table: string;
    readonly id: string;
    constructor(
        table: string,
        id: string,
    ) {
        super(`Not found: ${table}/${id}`);
        this.name = 'EntityNotFoundError';
        this.table = table;
        this.id = id;
    }
}

// A retired id: the entity existed and its removal is for
// good, so the wire answers 410, not 404 (RFC 9110
// §15.5.11). HTTP-agnostic like EntityNotFoundError.
export class RetiredEntityError extends Error {
    readonly table: string;
    readonly id: string;
    constructor(
        table: string,
        id: string,
    ) {
        super(`Gone: ${table}/${id}`);
        this.name = 'RetiredEntityError';
        this.table = table;
        this.id = id;
    }
}

// Cross-tenant ownership breach: the entity exists, but under
// a different organization. Mapped once at the domain-boundary
// catch to HTTP 403. HTTP-agnostic like EntityNotFoundError.
export function foreignOrganizationMessage(
    table: string,
    id: string,
): string {
    return `forbidden: ${table}/${id}`
        + ' belongs to a different organization';
}

export class ForeignOrganizationError extends Error {
    readonly table: string;
    readonly id: string;
    constructor(
        table: string,
        id: string,
    ) {
        super(foreignOrganizationMessage(table, id));
        this.name = 'ForeignOrganizationError';
        this.table = table;
        this.id = id;
    }
}

export class MissingTableError extends Error {
    readonly table: string;
    constructor(table: string) {
        super(
            `Schema is missing table "${table}".`
            + ' Seed with ./bin/postgres-seed.',
        );
        this.table = table;
        this.name = 'MissingTableError';
    }
}

// A unique-column collision on a declared unique column;
// the memory backend scans the declared unique columns
// before buffering. No table declares one today.
// handleRequest maps it to 412.
export class UniqueConstraintError extends Error {
    readonly table: string;
    readonly column: string;
    constructor(table: string, column: string) {
        super(
            `Unique column ${table}.${column}`
            + ' already holds this value',
        );
        this.table = table;
        this.column = column;
        this.name = 'UniqueConstraintError';
    }
}

// One entry of a head batch: a collection's live PUT heads,
// or, with contains, those of its documents with a matching
// version. Each entry keeps its single read's contract.
export type CollectionHeadRead =
    | { readonly path: string }
    | {
        readonly path: string;
        readonly contains: Readonly<Record<string, string>>;
    };

// The columns the api role may read (spec decision 2), in
// spec order. Every read answers these and no more; the
// seven fenced columns are the owner's.
export const VISIBLE_PAIR_COLUMNS = [
    'id', 'operation_id', 'path', 'name', 'supersedes',
    'requester_identity_id', 'method', 'response_at',
    'request_hash', 'response', 'response_salt',
    'response_hash',
] as const;
export type VisiblePairColumn =
    typeof VISIBLE_PAIR_COLUMNS[number];
// The seven columns the fence keeps from the api role, in
// table order; boot refuses a serving login that reads one.
export const FENCED_PAIR_COLUMNS = [
    'request', 'request_salt', 'request_secrets',
    'request_secrets_hash', 'response_secrets',
    'response_secrets_hash', 'pair_hash',
] as const;
// The pair as the api role sees it: what every read
// returns. MessagePairEntity stays the write row.
export type VisiblePair =
    Pick<MessagePairEntity, VisiblePairColumn>;

export interface EntityStore {
    // The keyed sub-collection read: the literal `WHERE
    // path = $1`: every pair of every document in the
    // collection.
    getCollectionPairs(path: string): Promise<VisiblePair[]>;
    getDocumentHistory(
        path: string,
        name: string,
    ): Promise<VisiblePair[]>;
    // The latest PUT or DELETE at the document, projected
    // to what the write gate compares; null when none.
    getHead(path: string, name: string): Promise<{
        readonly id: string;
        readonly method: string;
    } | null>;
    // The head pair itself, PUT or DELETE; null when none.
    getHeadPair(
        path: string,
        name: string,
    ): Promise<VisiblePair | null>;
    // The live PUT heads of a collection, (response_at, id).
    getCollectionHeadPairs(path: string): Promise<VisiblePair[]>;
    // The heads of the documents at path any of whose
    // pairs' JSON bodies contain every field of contains,
    // live PUT heads only, in (response_at, id) order. Only
    // BODY_INDEXED_PATH has a body index; any other path is
    // refused.
    getCollectionHeadPairsContaining(
        path: string,
        contains: Readonly<Record<string, string>>,
    ): Promise<VisiblePair[]>;
    // Several head reads answered by one statement, so every
    // entry sees one snapshot: one answer per entry, in entry
    // order, each what its single read would return.
    getCollectionHeadPairsBatch(
        reads: readonly CollectionHeadRead[],
    ): Promise<VisiblePair[][]>;
    getById(id: string): Promise<VisiblePair>;
    // A credential's live secrets (spec decision 6): the
    // response secrets of the head PUT at (path, name),
    // and only under /identities/<x>/credentials/; null
    // otherwise.
    getCredentialSecrets(
        path: string,
        name: string,
    ): Promise<Uint8Array | null>;
    // Writes the row if its id is absent and reports whether
    // it did. A later append of the same id changes nothing.
    append(
        id: string,
        fields: Omit<MessagePairEntity, 'id'>,
    ): Promise<boolean>;
}

// The storage-edge validator. Stores accept one at
// construction and re-verify every `append` body through
// it — the same telling-shape function used by the
// HTTP route validator. Threaded into stores so the
// gate sits at the storage edge, not only at the
// route layer.
export type EntityValidator = (
    body: Record<string, unknown>,
) => Omit<MessagePairEntity, 'id'>;

export type TxMode = 'readonly' | 'readwrite';

// The row-granular handle over one transaction. Postgres
// fulfills it with a native transaction; the memory backend
// simulates it (copy the table, adopt on success, discard
// on throw).
// `getById` returns null for an absent row — absence is
// modeled at the call site, never via a sentinel.
export interface Tx {
    getById(id: string): Promise<VisiblePair | null>;
    getAll(): Promise<VisiblePair[]>;
    getCollectionPairs(path: string): Promise<VisiblePair[]>;
    getDocumentHistory(
        path: string,
        name: string,
    ): Promise<VisiblePair[]>;
    append(row: MessagePairEntity): Promise<boolean>;
    getHead(path: string, name: string): Promise<{
        readonly id: string;
        readonly method: string;
    } | null>;
    getHeadPair(
        path: string,
        name: string,
    ): Promise<VisiblePair | null>;
    getCollectionHeadPairs(path: string): Promise<VisiblePair[]>;
    // Same contract as EntityStore: live PUT heads whose
    // document has a matching version. Any path but
    // BODY_INDEXED_PATH is refused.
    getCollectionHeadPairsContaining(
        path: string,
        contains: Readonly<Record<string, string>>,
    ): Promise<VisiblePair[]>;
    // Same contract as EntityStore: one statement, so one
    // snapshot, however many entries.
    getCollectionHeadPairsBatch(
        reads: readonly CollectionHeadRead[],
    ): Promise<VisiblePair[][]>;
    // Same contract as EntityStore: the head PUT's response
    // secrets under a credentials path, else null.
    getCredentialSecrets(
        path: string,
        name: string,
    ): Promise<Uint8Array | null>;
    // Hold the organization still for this transaction, on
    // its genesis row (organization-hold.ts): a flow write
    // and a member PII write take it first, so a roster write
    // of that organization lands before the hold or after the
    // commit. Throws when the organization has no document;
    // a writer refuses it.
    holdOrganization(organizationId: string): Promise<void>;
    // Hold identity creation still for this transaction, on
    // the ledger root (ledger-root.ts): a write that may mint
    // an identity for an address takes it before it reads
    // PII, so two such writes decide one after the other.
    // Postgres locks the root FOR UPDATE through the owner's
    // function; memory transactions are serial, so its twin
    // only asserts a writable transaction.
    holdIdentityCreation(): Promise<void>;
    // The open memory buffer, when this handle is one.
    ledgerBuffer?(): { id: string }[];
}

// The byte-level seam. Store classes compose a backend
// to obtain rows; backends own persistence + encoding,
// stores own semantics (tombstones, splices, singletons).
// `read` is one statement with no BEGIN; `transaction`
// is BEGIN/COMMIT; `ensureTable` is schema lifecycle,
// never a row op.
export interface StorageBackend {
    read<R>(
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R>;
    transaction<R>(
        mode: TxMode,
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R>;
    // The seed's one transaction: the schema, then `fn`. A
    // throw rolls back both, so a failed seed leaves no
    // table.
    seedTransaction<R>(
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R>;
    ensureTable(): Promise<void>;
    executeLedger(
        attempt: Attempt,
        rows: readonly StatementBind[],
        now: string | undefined,
        tx: Tx | undefined,
    ): Promise<StatementAnswer[]>;
    // Schema lifecycle — both backends signal 'schema
    // exists' by table existence.
    hasSchema(): Promise<boolean>;
    postSchemaCreation(): Promise<void>;
    deleteSchema(): Promise<void>;
    // Reachability, read only. It answers a state and
    // never rejects.
    probe(): Promise<ComponentState>;
}

// What hears the bell: each payload a commit's rows named,
// after that commit and never before it. `ring` and `lost`
// are synchronous and return no promise: the bell awaits
// neither, so a promise's rejection would be handled by
// nobody.
export interface BellHearer {
    ring(payload: string): void;
    // The process stopped hearing.
    lost(): void;
}

// The bell seam. A face of its own, apart from
// StorageBackend: what answers it need not be a backend,
// and a backend need not answer it.
export interface Bell {
    // Resolves once this process hears the bell; the
    // release stops this hearer. Rejects with
    // BellUnavailable when the one attempt fails.
    subscribeBell(hearer: BellHearer): Promise<() => void>;
}

export class BellUnavailable extends Error {
    constructor() {
        super('The bell is unavailable');
        this.name = 'BellUnavailable';
    }
}

// Names a failure by its class, never by its message, which
// may hold a secret: a log carries this, not `error.message`.
export function errorClassOf(error: unknown): string {
    return error instanceof Error ? error.name : typeof error;
}

// Rings every hearer, each in a `try` of its own: the write
// committed before any hearer ran, so a hearer that throws
// fails no write and silences no later hearer. The log
// names the error's class, never its message, which can
// carry the payload.
export function ringEach(
    hearers: Iterable<BellHearer>,
    payload: string,
): void {
    for (const hearer of hearers) {
        try {
            hearer.ring(payload);
        } catch (error) {
            console.error('bell hearer failed', {
                error: errorClassOf(error),
            });
        }
    }
}

// Tells every hearer the bell is lost, each in a `try` of
// its own, as `ringEach` rings: a hearer that throws keeps
// the loss from no later hearer, and is logged the same.
export function lostEach(hearers: Iterable<BellHearer>): void {
    for (const hearer of hearers) {
        try {
            hearer.lost();
        } catch (error) {
            console.error('bell hearer failed', {
                error: errorClassOf(error),
            });
        }
    }
}

// How a store reaches storage. Standalone, a store opens a
// fresh `read` or `transaction` via `backendRunner`; joined
// to an open view, it returns the open `tx` via
// `ambientRunner` — no AsyncLocalStorage, no ambient global,
// just the runner the store was handed at construction.
export type TxRunner = <R>(
    mode: TxMode,
    fn: (tx: Tx) => Promise<R>,
) => Promise<R>;

export const backendRunner = (
    backend: StorageBackend,
): TxRunner =>
    (mode, fn) => mode === 'readonly'
        ? backend.read(fn)
        : backend.transaction(mode, fn);

// Join the open tx: the open transaction's mode is
// already fixed, so this ignores the declared mode and
// runs `fn` against the same handle.
export const ambientRunner = (tx: Tx): TxRunner =>
    (_mode, fn) => fn(tx);

// The store an adapter exposes, factored out of
// DbAdapter so an adapter can build the whole bundle in one
// place (`#buildStores`) and a read can rebuild it bound
// to an open client. The surviving store rides
// HistoryEntityStore (message plane only).
export interface DbStores {
    messagePairs: EntityStore;
}

// Schema lifecycle — the non-row surface every adapter
// face serves identically.
export interface DbLifecycle {
    deleteSchema(): Promise<void>;
    hasSchema(): Promise<boolean>;
    postSchemaCreation(): Promise<void>;
    // Make the table writable without declaring the
    // schema present: the installer primitive for seeds,
    // not snapshot import.
    ensureTable(): Promise<void>;
    executeLedger(
        attempt: Attempt,
        rows: readonly StatementBind[],
        now?: string,
    ): Promise<StatementAnswer[]>;
    probe(): Promise<ComponentState>;
}

export interface DbAdapter extends DbLifecycle, DbStores {
    // A pure read. Both backends reject a write under it.
    // Nested readTransaction joins the open client, so a
    // seed phase still sees its own uncommitted rows.
    readTransaction<R>(
        fn: (view: DbAdapter) => Promise<R>,
    ): Promise<R>;
}

// The tables of the message plane — one,
// `fa_message_pairs`.
export const TABLE_NAMES = [
    'fa_message_pairs',
];

// A secondary index is a plain column name, or the object
// form declaring `unique: true`. No table declares the
// object form today.
export type TableIndexSpec =
    | string
    | { readonly column: string; readonly unique: true };

export function indexColumn(
    spec: TableIndexSpec,
): string {
    return typeof spec === 'string' ? spec : spec.column;
}

// The columns a table declares unique, in TABLE_INDEXES
// order — consumed by the memory backend's pre-buffer
// scan.
export function uniqueColumns(
    table: string,
): readonly string[] {
    return (TABLE_INDEXES[table] ?? [])
        .filter((spec) => typeof spec !== 'string')
        .map((spec) => indexColumn(spec));
}

// Secondary indexes per table. Postgres indexes are
// declared in `schema-postgres.ts`.
// Tables absent here are read in full or by primary key:
// the collection IS its rows.
export const TABLE_INDEXES:
    Record<string, readonly TableIndexSpec[]> = {
    fa_message_pairs: [
        'path',
    ],
};
