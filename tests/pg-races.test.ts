import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    connectPostgres,
    type SqlClient,
    type UnsafeOptions,
} from '../api/postgres-client.ts';
import {
    IDENTITY_CREATION_HOLD_SQL,
    ORGANIZATION_ROW_FOR_UPDATE_SQL,
    PostgresBackend,
} from '../api/backend-postgres.ts';
import {
    BackedDbAdapter,
    servedDbAdapter,
} from '../api/db-backed.ts';
import {
    type Bell,
    BellUnavailable,
    type CollectionHeadRead,
    type DbAdapter,
    type StorageBackend,
    type Tx,
    type TxMode,
    type VisiblePair,
} from '../api/db.ts';
import { handleRequest } from '../api/api.ts';
import { addressHolderOf } from '../api/address-holder.ts';
import { basicAuthorization } from '../api/authentication.ts';
import { defaultOrganizationPrefix } from
    '../api/derive-default-organization.ts';
import { bodyOf } from '../api/derive-documents.ts';
import {
    credentialsPrefixFor,
    deriveCredentialHeadsFor,
    deriveIdentityPiiRows,
    identityPrefixFor,
} from '../api/derive-identity-spine.ts';
import { tokensPrefixFor } from
    '../api/derive-identity-tokens.ts';
import type { MailMessage } from '../api/mail.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { unremovableMemberPiiRefusal } from '../api/member-pii.ts';
import { MEMBERSHIPS_PATH } from '../api/memberships.ts';
import {
    attemptFor,
    type MessagePair,
    membershipProfilePathOf,
    PII_DOCUMENT_NAME,
    runStateWrite,
    runWrite,
    type SiblingContext,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { WRITE_BUDGET_SPENT } from '../api/write-budget.ts';
import { ORGANIZATIONS_PATH } from '../api/organization-hold.ts';
import {
    mintSignUpToken,
    SIGN_UP_LINKS_PATH,
} from '../api/sign-up-links.ts';
import {
    mintPasswordTicket,
    PASSWORD_TICKETS_PATH,
    passwordTicketNameOf,
    passwordTicketSibling,
} from '../api/password-tickets.ts';
import {
    claimToken,
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';
import {
    seedAdminSchema,
    seedOrganizationDocument,
} from './test-fixtures.ts';
import {
    identityPiiRemovalOf,
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import { ownerPairRowsOf } from './fixtures/owner-pairs.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { firstProviderModel } from './member-fixtures.ts';
import {
    landMemberPii,
    landMemberPiiRemoval,
    landMembership,
    seedUnwrittenInvitee,
} from './membership-fixtures.ts';
import {
    apiRequest,
    partBodiesOf,
    refreshTokenFromSetCookie,
} from './http-fixtures.ts';
import { seedAuthorizationCodeMessagePair } from
    './authorization-code-fixtures.ts';
import {
    decodeIdentifier,
    generateIdentifier,
} from '../shared/identifier.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import { decodeAccessToken } from
    '../shared/access-token-decode.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { sha256Bytes, sha256Hex } from '../shared/digest.ts';
import { decodeSignUpClaims } from
    '../shared/sign-up-token-decode.ts';
import {
    DEFAULT_LOCK_TIMEOUT,
    type Id,
    type InvitationState,
    type MembershipReadEntity,
    nowUtc,
    SYSTEM_MEMBER_ID,
} from '../shared/types.ts';
import {
    createArchiveDelta,
    createArchiveGraph,
} from './fixtures/create-archive-graph.ts';
import { advisoryKey } from '../api/advisory-lock.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    MAIL_TEST_ORIGIN,
    mailHandler,
} from './fixtures/mail-handler.ts';
import { TEST_NOTIFICATION_LIMITS } from
    './fixtures/notification-stream.ts';
import { openPoolToFullWidth } from './fixtures/open-pool.ts';
import {
    API_URL,
    createFencedSchema,
    dropOwnerSchema,
    OWNER_URL,
    ROOT_URL,
} from './fixtures/postgres-logins.ts';

// Live Postgres races: first-writer, If-Match, a second
// genesis, a seat removal under a flow PUT, a flow PUT
// under a seat removal, a program member created under a
// flow write, two flow writes that do not wait on each
// other, two redemptions of one mailed link's token, a
// redemption beside the person's other sessions, two
// invitations of one new address, sign-up redemptions
// against each other, an invitation, and a set-password
// link, and what the write budget reads and gives back.
// The product's clients connect as the api login;
// the owner sets the schema up and holds the If-Match
// race's row, root probes the waits and holds the advisory
// lock. Skip when FA_POSTGRES_OWNER_URL,
// FA_POSTGRES_ROOT_URL, or FA_POSTGRES_API_URL is unset so
// ./validate stays Postgres-free.

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const AT = '2026-01-01T00:00:00.000000Z';
const REMOVED_AT = '2026-01-01T00:00:01.000000Z';
const ORGANIZATION = 'AjdvjuECVZEgZoFajaIEkg';
const IDEA_PREFIX = '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/';
const FLOW_PREFIX = '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/';
const AI_AGENTS_PREFIX =
    '/organizations/' + ORGANIZATION + '/ai-agents/';
const SERVICES_PREFIX =
    '/organizations/' + ORGANIZATION + '/services/';
const MEMBERSHIPS_ROUTE =
    '/organizations/' + ORGANIZATION + '/memberships/';
const INVITATIONS_PREFIX =
    '/organizations/' + ORGANIZATION + '/invitations/';
// The paused flow's own client announces itself, so the
// probe below can tell a waiter the flow blocks from any
// other lock wait in this database.
const PAUSED_FLOW = 'fusion-angle-paused-flow';
// Likewise the paused member PII read's.
const PAUSED_READ = 'fusion-angle-paused-read';
// Likewise the paused member PII write's.
const PAUSED_MEMBER_PII = 'fusion-angle-paused-member-pii';
// Likewise the paused seat removal's.
const PAUSED_ROSTER = 'fusion-angle-paused-roster';
// Likewise a write paused holding the identity-creation hold.
const PAUSED_HOLDER = 'fusion-angle-paused-holder';
// A cap only a hang reaches: each probe is one round trip
// and the code decides the outcome, so the bound is a count
// of probes, never a timer. A racer probes for as long as it
// runs before it waits, a sign-up's hash and reads among
// that; the most seen in a run is near fifty. A green run
// leaves at the first wait it sees, so only a hang pays.
const PROBE_LIMIT = 100_000;

function schemaName(): string {
    const base = Deno.env.get('FA_SCHEMA_NAME')
        ?? (
            'fa_test_'
            + String(Date.now())
            + '_'
            + String(Deno.pid)
        );
    const name = base + '_races';
    if (!IDENT.test(name)) {
        throw new Error('invalid FA_SCHEMA_NAME');
    }
    return name;
}

function urlWithSearchPath(
    url: string,
    schema: string,
): string {
    const parsed = new URL(url);
    parsed.searchParams.set('search_path', schema);
    return parsed.href;
}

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

function uuidTextOfIdentifier(id: string): string {
    const bytes = decodeIdentifier(id);
    let hex = '';
    for (const b of bytes) {
        hex += b.toString(16).padStart(2, '0');
    }
    return (
        hex.slice(0, 8) + '-'
        + hex.slice(8, 12) + '-'
        + hex.slice(12, 16) + '-'
        + hex.slice(16, 20) + '-'
        + hex.slice(20)
    );
}

function flowCreate(id: string): Record<string, unknown> {
    return {
        id,
        flow: flowFields('Race'),
        projectFlowId: generateIdentifier(),
        projectFlow: {
            project_id: 'pnXmXrxOWayANgDLdCjuBw',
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
    return flowDocumentOf(
        name, stateEventId, createArchiveGraph(),
    );
}

function flowDocumentOf(
    name: string,
    stateEventId: string,
    graph: { nodes: unknown[]; edges: unknown[] },
): Record<string, unknown> {
    return {
        ...flowFields(name),
        state: 'updated',
        state_at: AT,
        state_event_id: stateEventId,
        graph,
        graphDelta: emptyDelta(),
        revivals: [],
    };
}

// A create whose one plain node seats `memberId`: the
// graph the law judges is reduced from the delta.
function flowCreateSeating(
    id: string,
    memberId: string,
): Record<string, unknown> {
    const nodeId = generateIdentifier();
    return {
        ...flowCreate(id),
        graphDelta: {
            ...emptyDelta(),
            nodes: [...createArchiveDelta(id, AT).nodes, {
                id: nodeId,
                flow_id: id,
                name: 'Step',
                position_x: 0,
                position_y: 0,
                is_create: false,
                is_archive: false,
                task_instructions: '',
                at: AT,
            }],
            memberEvents: [{
                id: generateIdentifier(),
                flow_node_id: nodeId,
                member_id: memberId,
                action: 'added',
                at: AT,
            }],
        },
    };
}

function graphNode(
    memberIds: readonly string[],
    agentIds: readonly string[],
): Record<string, unknown> {
    return {
        id: generateIdentifier(),
        name: 'Step',
        positionX: 0,
        positionY: 0,
        isCreate: false,
        isArchive: false,
        memberIds,
        agentIds,
        attributes: [],
        taskInstructions: '',
    };
}

function agentFields(name: string): Record<string, unknown> {
    return {
        name,
        description: 'A standing agent',
        skill_focus: 'drafting',
        model: firstProviderModel().id,
    };
}

function aiMember(
    id: string,
    name: string,
): Record<string, unknown> {
    return {
        id,
        kind: 'ai',
        membership: { type: 'member', at: AT },
        ai: agentFields(name),
    };
}

function serviceMember(id: string): Record<string, unknown> {
    return {
        id,
        kind: 'service',
        membership: { type: 'member', at: AT },
        service: {
            name: 'Raced service',
            description: 'A standing service',
        },
    };
}

// A backend that pauses once, its transaction still open
// and holding its connection: `paused` settles as it
// pauses, and it goes on at `release`.
interface PausedBackend {
    readonly backend: StorageBackend;
    readonly paused: Promise<void>;
    readonly release: () => void;
}

// A backend over `inner` whose transactions pause once: the
// first head batch that reads `organization`'s memberships
// answers, then its transaction waits until `release`. The
// statement runs on the inner handle, the one the backend
// knows its client by.
function pausedAfterRosterRead(
    inner: StorageBackend,
    organization: string,
): PausedBackend {
    let readDone!: () => void;
    const read = new Promise<void>((resolve) => {
        readDone = resolve;
    });
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
        release = resolve;
    });
    let armed = true;
    const inners = new WeakMap<Tx, Tx>();
    const rosterRead = (
        reads: readonly CollectionHeadRead[],
    ): boolean => reads.some((read) =>
        'contains' in read
        && read.path === MEMBERSHIPS_PATH
        && read.contains['organization_id'] === organization,
    );
    const paused = (tx: Tx): Tx => {
        const view: Tx = {
            ...tx,
            getCollectionHeadPairsBatch: async (
                reads: readonly CollectionHeadRead[],
            ): Promise<VisiblePair[][]> => {
                const answers = await tx
                    .getCollectionHeadPairsBatch(reads);
                if (armed && rosterRead(reads)) {
                    armed = false;
                    readDone();
                    await released;
                }
                return answers;
            },
        };
        inners.set(view, tx);
        return view;
    };
    const innerOf = (tx: Tx): Tx => {
        const found = inners.get(tx);
        if (found === undefined) {
            throw new Error(
                'a statement on a handle this backend'
                + ' did not open',
            );
        }
        return found;
    };
    const backend: StorageBackend = {
        read: (fn) => inner.read(fn),
        transaction: (mode, fn) => inner.transaction(
            mode, (tx) => fn(paused(tx)),
        ),
        seedTransaction: (fn) => inner.seedTransaction(fn),
        ensureTable: () => inner.ensureTable(),
        executeLedger: (attempt, rows, now, tx) =>
            inner.executeLedger(
                attempt, rows, now,
                tx === undefined ? undefined : innerOf(tx),
            ),
        hasSchema: () => inner.hasSchema(),
        postSchemaCreation: () => inner.postSchemaCreation(),
        deleteSchema: () => inner.deleteSchema(),
        probe: () => inner.probe(),
    };
    return { backend, paused: read, release };
}

// A backend over `inner` whose transactions pause once: the
// first read of the heads that hold `organization`'s
// memberships answers, then its transaction waits until
// `release`. The statement runs on the inner handle, the
// one the backend knows its client by.
function pausedAfterRosterHeadsRead(
    inner: StorageBackend,
    organization: string,
): PausedBackend {
    const paused = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    let armed = true;
    const inners = new WeakMap<Tx, Tx>();
    const viewOf = (tx: Tx): Tx => {
        const view: Tx = {
            ...tx,
            getCollectionHeadPairsContaining: async (
                path: string,
                contains: Readonly<Record<string, string>>,
            ): Promise<VisiblePair[]> => {
                const heads = await tx.getCollectionHeadPairsContaining(
                    path, contains,
                );
                if (
                    armed && path === MEMBERSHIPS_PATH
                    && contains['organization_id'] === organization
                ) {
                    armed = false;
                    paused.resolve();
                    await released.promise;
                }
                return heads;
            },
        };
        inners.set(view, tx);
        return view;
    };
    const innerOf = (tx: Tx): Tx => {
        const found = inners.get(tx);
        if (found === undefined) {
            throw new Error(
                'a statement on a handle this backend'
                + ' did not open',
            );
        }
        return found;
    };
    const backend: StorageBackend = {
        read: (fn) => inner.read(fn),
        transaction: (mode, fn) => inner.transaction(
            mode, (tx) => fn(viewOf(tx)),
        ),
        seedTransaction: (fn) => inner.seedTransaction(fn),
        ensureTable: () => inner.ensureTable(),
        executeLedger: (attempt, rows, now, tx) =>
            inner.executeLedger(
                attempt, rows, now,
                tx === undefined ? undefined : innerOf(tx),
            ),
        hasSchema: () => inner.hasSchema(),
        postSchemaCreation: () => inner.postSchemaCreation(),
        deleteSchema: () => inner.deleteSchema(),
        probe: () => inner.probe(),
    };
    return {
        backend,
        paused: paused.promise,
        release: () => released.resolve(),
    };
}

// A backend over `inner` whose first read of `name`'s
// membership head, on a handle `within` opened, answers and
// then waits until `release`. Every handle it opens is a
// view over the inner one, which a statement runs on.
function pausedAfterSeatRead(
    inner: StorageBackend,
    name: string,
    within: 'read' | 'transaction',
): PausedBackend {
    const paused = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    let armed = true;
    const inners = new WeakMap<Tx, Tx>();
    const viewOf = (tx: Tx, pauses: boolean): Tx => {
        const view: Tx = {
            ...tx,
            getHeadPair: async (
                path: string,
                pairName: string,
            ): Promise<VisiblePair | null> => {
                const head = await tx.getHeadPair(path, pairName);
                if (
                    armed && pauses
                    && path === MEMBERSHIPS_PATH && pairName === name
                ) {
                    armed = false;
                    paused.resolve();
                    await released.promise;
                }
                return head;
            },
        };
        inners.set(view, tx);
        return view;
    };
    const innerOf = (tx: Tx): Tx => {
        const found = inners.get(tx);
        if (found === undefined) {
            throw new Error(
                'a statement on a handle this backend'
                + ' did not open',
            );
        }
        return found;
    };
    const backend: StorageBackend = {
        read: (fn) => inner.read(
            (tx) => fn(viewOf(tx, within === 'read')),
        ),
        transaction: (mode, fn) => inner.transaction(
            mode, (tx) => fn(viewOf(tx, within === 'transaction')),
        ),
        seedTransaction: (fn) => inner.seedTransaction(fn),
        ensureTable: () => inner.ensureTable(),
        executeLedger: (attempt, rows, now, tx) =>
            inner.executeLedger(
                attempt, rows, now,
                tx === undefined ? undefined : innerOf(tx),
            ),
        hasSchema: () => inner.hasSchema(),
        postSchemaCreation: () => inner.postSchemaCreation(),
        deleteSchema: () => inner.deleteSchema(),
        probe: () => inner.probe(),
    };
    return {
        backend,
        paused: paused.promise,
        release: () => released.resolve(),
    };
}

// A backend over `inner` whose first statement inside a
// transaction pauses once it has run: its rows written and
// not yet committed, and every lock its transaction took
// still held, the identity-creation hold among them, until
// `release`. A redemption and an invitation each run one
// such statement an attempt, after the hold and the read
// again under it.
function pausedAfterHeldStatement(
    inner: StorageBackend,
): PausedBackend {
    const paused = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    let armed = true;
    const backend: StorageBackend = {
        read: (fn) => inner.read(fn),
        transaction: (mode, fn) => inner.transaction(mode, fn),
        seedTransaction: (fn) => inner.seedTransaction(fn),
        ensureTable: () => inner.ensureTable(),
        executeLedger: async (attempt, rows, now, tx) => {
            const answers = await inner.executeLedger(
                attempt, rows, now, tx,
            );
            if (armed && tx !== undefined) {
                armed = false;
                paused.resolve();
                await released.promise;
            }
            return answers;
        },
        hasSchema: () => inner.hasSchema(),
        postSchemaCreation: () => inner.postSchemaCreation(),
        deleteSchema: () => inner.deleteSchema(),
        probe: () => inner.probe(),
    };
    return {
        backend,
        paused: paused.promise,
        release: () => released.resolve(),
    };
}

// A client over `inner` that runs `then` once, on the same
// client, right after the query whose text is `text`
// answers, and before that query's caller goes on: inside
// its transaction, when it runs in one. A transaction hands
// out the same face, so a query inside BEGIN is seen there.
function onceAfter(
    inner: SqlClient,
    text: string,
    then: (sql: SqlClient) => Promise<void>,
): SqlClient {
    let armed = true;
    const watching = (client: SqlClient): SqlClient => ({
        query: <T>(
            strings: TemplateStringsArray,
            ...values: readonly unknown[]
        ): Promise<T[]> => client.query<T>(strings, ...values),
        begin: <T>(
            fn: (sql: SqlClient) => Promise<T>,
            options?: string,
        ): Promise<T> => client.begin(
            (sql) => fn(watching(sql)), options,
        ),
        unsafe: async <T>(
            query: string,
            parameters?: readonly unknown[],
            options?: UnsafeOptions,
        ): Promise<T[]> => {
            const rows = await client.unsafe<T>(
                query, parameters, options,
            );
            if (armed && query === text) {
                armed = false;
                await then(client);
            }
            return rows;
        },
        end: () => client.end(),
    });
    return watching(inner);
}

// A client over `inner` that keeps, in `beside`, the text of
// each query it runs outside a transaction while one of its
// transactions is open: a read that belongs to that
// transaction but asks the pool instead.
function besideTransactions(
    inner: SqlClient,
    beside: string[],
): SqlClient {
    let open = 0;
    const noted = (text: string) => {
        if (open > 0) beside.push(text);
    };
    return {
        query: <T>(
            strings: TemplateStringsArray,
            ...values: readonly unknown[]
        ): Promise<T[]> => {
            noted(strings.join('?'));
            return inner.query<T>(strings, ...values);
        },
        begin: async <T>(
            fn: (sql: SqlClient) => Promise<T>,
            options?: string,
        ): Promise<T> => {
            open++;
            try {
                return await inner.begin(fn, options);
            } finally {
                open--;
            }
        },
        unsafe: <T>(
            query: string,
            parameters?: readonly unknown[],
            options?: UnsafeOptions,
        ): Promise<T[]> => {
            noted(query);
            return inner.unsafe<T>(query, parameters, options);
        },
        end: () => inner.end(),
    };
}

// A client over `inner` that keeps, in `failed`, the text of
// each query that rejects, then rejects as it did: a tagged
// query by its strings joined at each value. A transaction
// hands out the same face.
function failuresKept(inner: SqlClient, failed: string[]): SqlClient {
    const kept = async <T>(
        text: string,
        run: () => Promise<T>,
    ): Promise<T> => {
        try {
            return await run();
        } catch (error) {
            failed.push(text);
            throw error;
        }
    };
    const keeping = (client: SqlClient): SqlClient => ({
        query: <T>(
            strings: TemplateStringsArray,
            ...values: readonly unknown[]
        ): Promise<T[]> => kept(
            strings.join('?'),
            () => client.query<T>(strings, ...values),
        ),
        begin: <T>(
            fn: (sql: SqlClient) => Promise<T>,
            options?: string,
        ): Promise<T> => client.begin(
            (sql) => fn(keeping(sql)), options,
        ),
        unsafe: <T>(
            query: string,
            parameters?: readonly unknown[],
            options?: UnsafeOptions,
        ): Promise<T[]> => kept(
            query,
            () => client.unsafe<T>(query, parameters, options),
        ),
        end: () => client.end(),
    });
    return keeping(inner);
}

// A client over `inner` that pauses once: after the query
// whose text is the product's FOR UPDATE on an organization
// row answers, its caller waits — its transaction, if any,
// still open — until `release`.
function pausedAfterTake(inner: SqlClient): {
    readonly client: SqlClient;
    readonly takeDone: Promise<void>;
    readonly release: () => void;
} {
    const taken = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const client = onceAfter(
        inner, ORGANIZATION_ROW_FOR_UPDATE_SQL, () => {
            taken.resolve();
            return released.promise;
        },
    );
    return {
        client,
        takeDone: taken.promise,
        release: () => released.resolve(),
    };
}

// The application names of the backends in this database
// waiting on a lock a backend named `holder` holds.
// pg_stat_activity decides, never elapsed time. The probe
// connects as root, which sees every role's waits.
async function lockWaitersBlockedBy(
    probe: SqlClient,
    holder: string,
): Promise<string[]> {
    const rows = await probe.query<{ application_name: string }>`
        SELECT waiter.application_name
        FROM pg_stat_activity AS waiter
        WHERE waiter.datname = current_database()
          AND waiter.wait_event_type = 'Lock'
          AND EXISTS (
              SELECT 1 FROM pg_stat_activity AS holding
              WHERE holding.pid = ANY (
                  pg_blocking_pids(waiter.pid)
              )
                AND holding.application_name = ${holder}
          )
    `;
    return rows.map((row) => row.application_name);
}

// The two answers of a write raced under a paused one, and
// what ended the pause: the racing write settled, or it
// waited on the paused one.
interface RacedUnderPause {
    readonly pausedResponse: Response;
    readonly racingResponse: Response;
    readonly settledDuringPause: boolean;
    readonly blocked: boolean;
}

// The same, of a roster write raced under a flow write
// paused after its roster read.
interface RacedUnderPausedFlow {
    readonly flowResponse: Response;
    readonly rosterResponse: Response;
    readonly settledDuringPause: boolean;
    readonly blocked: boolean;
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

async function putHeadsAt(
    db: DbAdapter,
    collection: string,
    name: string,
): Promise<number> {
    const rows = await db.messagePairs.getCollectionPairs(collection,
    );
    return rows.filter((row) =>
        row.name === name && row.method === 'PUT',
    ).length;
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

const AUTHORIZE_PREFIX = '/authentication/authorize/';
const CODES_PREFIX = '/authentication/authorization-codes/';
const LINK_START = MAIL_TEST_ORIGIN
    + '/auth/set-password.html#token=';
// A link's token: 32 random bytes in unpadded base64url.
const LINK_TOKEN = /#token=([A-Za-z0-9_-]{43})(&name)?$/;
const PKCE_VERIFIER = 'pkce-verifier-pg-races';

type MailDoor = ReturnType<typeof mailHandler>;

// Runs `body` with the sign-in doors' info and warn lines
// kept off the run's output.
async function quietly<T>(body: () => Promise<T>): Promise<T> {
    const { result } = await captureConsole(
        'warn', () => captureConsole('info', body),
    );
    return result.result;
}

async function pairsUnder(
    db: DbAdapter,
    collection: string,
): Promise<number> {
    return (await db.messagePairs.getCollectionPairs(collection))
        .length;
}

// A person with a name, an address of their own, and an
// account the forgot door mails: a seat in an organization of
// their own, and no password credential yet.
async function racedPerson(
    db: DbAdapter,
): Promise<{ readonly id: string; readonly email: string }> {
    const id = generateIdentifier();
    const email = ('race-' + id + '@example.com').toLowerCase();
    await seedPersonIdentity(db, id, {
        name: 'Raced', email, phone: '', bio: '',
    });
    await seedSeat(db, generateIdentifier(), id, 'member');
    return { id, email };
}

// The token of the link the forgot door mails `email`, the
// first this door sends.
async function linkFor(
    db: DbAdapter,
    door: MailDoor,
    email: string,
): Promise<string> {
    const asked = await quietly(async () => {
        const answer = await door.handle(db, req(
            'POST', PASSWORD_TICKETS_PATH, undefined, { email },
        ));
        await door.mail.supervisor.settled();
        return answer;
    });
    assertStrictEquals(asked.status, 202);
    const [message] = door.sender.messages;
    assert(message !== undefined, 'the door mailed a link');
    return tokenOf(message);
}

// The token of the set-password link `message` holds.
function tokenOf(message: MailMessage): string {
    const start = message.text.indexOf(LINK_START);
    assert(start >= 0, 'the message holds a link');
    const match = LINK_TOKEN.exec(
        message.text.slice(start).split(/\s/)[0]!,
    );
    if (match === null || match[1] === undefined) {
        throw new Error('no token in the link');
    }
    return match[1];
}

// A person the forgot door has mailed a link, and the
// link's token as the mail holds it.
async function personWithLink(
    db: DbAdapter,
    door: MailDoor,
): Promise<{ readonly id: string; readonly token: string }> {
    const { id, email } = await racedPerson(db);
    return { id, token: await linkFor(db, door, email) };
}

function codeGrant(code: string, verifier: string): Request {
    return req(
        'POST', '/authentication/token', undefined,
        { grant_type: 'authorization_code', client_id: 'web-app' },
        { authorization: basicAuthorization(code, verifier) },
    );
}

function refreshWith(refresh: string): Request {
    return req(
        'POST', '/authentication/token', undefined,
        { grant_type: 'refresh' },
        { cookie: 'refresh_token=' + refresh },
    );
}

// A seeded code of `id`'s, which names the credential the
// fixture lands for a person who holds none.
async function heldCode(db: DbAdapter, id: string): Promise<string> {
    const code = generateIdentifier();
    await seedAuthorizationCodeMessagePair(db, code, id, 'web-app');
    return code;
}

// The parameter `name` of an answer's authentication-info.
function authParamOf(answer: Response, name: string): string {
    const match = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(
        answer.headers.get('authentication-info') ?? '',
    );
    if (match === null || match[1] === undefined) {
        throw new Error('the answer carries no ' + name);
    }
    return match[1];
}

// The code a redemption answered.
function answeredCode(answer: Response): string {
    return authParamOf(answer, 'code');
}

// An authorize of `fields`' method, `user` and `password` on
// the Basic line, its code bound to the S256 challenge of
// PKCE_VERIFIER.
async function authorizing(
    fields: Record<string, unknown>,
    user: string,
    password: string,
    operationId: string,
): Promise<Request> {
    return req(
        'POST', '/authentication/authorize', undefined,
        {
            ...fields,
            client_id: 'web-app',
            code_challenge: bytesToBase64Url(
                await sha256Bytes(PKCE_VERIFIER),
            ),
            code_challenge_method: 'S256',
        },
        { authorization: basicAuthorization(user, password) },
        operationId,
    );
}

function redemption(
    token: string,
    password: string,
): Promise<Request> {
    return authorizing(
        { method: 'set-password' }, token, password,
        generateIdentifier(),
    );
}

// What a sign-up names: the person and their organization.
const SIGNER = 'Raced Signer';
const SIGNED_UP_ORGANIZATION = 'Raced Organization';
// The name a nameless invitee gives at set-password.
const TICKET_HOLDER = 'Ticket Holder';
const SIGN_UP_PASSPHRASE = 'a sign-up passphrase';
const TICKET_PASSPHRASE = 'a ticket passphrase';

// An address no one holds, as a sign-up link names one:
// normalized.
function freshAddress(): string {
    return ('sign-up-' + generateIdentifier() + '@example.com')
        .toLowerCase();
}

// A sign-up link for `email`, minted now.
function signUpLinkFor(email: string): Promise<string> {
    return mintSignUpToken(email, nowUtc());
}

function signUpWith(
    token: string,
    password: string,
    operationId: string,
): Promise<Request> {
    return authorizing(
        {
            method: 'sign-up',
            name: SIGNER,
            organization_name: SIGNED_UP_ORGANIZATION,
        },
        token, password, operationId,
    );
}

// A set-password that names the nameless person it sets.
function namingRedemption(
    token: string,
    password: string,
): Promise<Request> {
    return authorizing(
        { method: 'set-password', name: TICKET_HOLDER },
        token, password, generateIdentifier(),
    );
}

function signIn(email: string, password: string): Promise<Request> {
    return authorizing(
        { method: 'password' }, email, password,
        generateIdentifier(),
    );
}

// `inviter`'s invitation of `email` to `organization`, signed
// as an organization admin there.
async function invitationFrom(
    organization: string,
    inviter: Id,
    email: string,
): Promise<Request> {
    return req(
        'POST',
        '/organizations/' + organization + '/invitations/',
        await claimToken({
            sub: inviter,
            organization,
            organizations: [organization],
            roles: ['admin:' + organization],
        }),
        {
            email,
            at: AT,
            expiresAt: '2099-12-31T00:00:00.000000Z',
        },
    );
}

// The fixture organization admin's invitation of `email` to
// `organization`.
function invitationTo(
    organization: string,
    email: string,
): Promise<Request> {
    return invitationFrom(
        organization, 'XXZruirZyAOoRpNxaDnpSA', email,
    );
}

// A person seated in `state` at ORGANIZATION, with an
// address of their own in identity PII, and the seat's
// member PII holding a member's four keys at that address.
async function seatedWithMemberPii(
    db: DbAdapter,
    state: InvitationState,
): Promise<{
    readonly person: Id;
    readonly name: string;
    readonly address: string;
    readonly seat: VisiblePair;
    readonly document: VisiblePair;
}> {
    const person = generateIdentifier();
    const address = ('race-' + person + '@example.com').toLowerCase();
    await seedPersonIdentity(db, person, {
        name: 'Raced', email: address, phone: '', bio: '',
    });
    const seat = await landMembership(
        db, ORGANIZATION, person, state, 'member', AT,
    );
    const document = await landMemberPii(db, ORGANIZATION, person, {
        name: 'Ada Lovelace',
        email: address,
        phone: '+44 20 7946 0000',
        bio: 'Counts.',
    });
    return {
        person,
        name: membershipNameOf(ORGANIZATION, person),
        address,
        seat,
        document,
    };
}

// Runs `body` with its info, warn, and error lines kept off
// the run's output, and answers them beside its result.
async function logged<T>(
    body: () => Promise<T>,
): Promise<{ readonly result: T; readonly lines: unknown[][] }> {
    const { calls: errors, result: inner } = await captureConsole(
        'error', () => captureConsole(
            'warn', () => captureConsole('info', body),
        ),
    );
    return {
        result: inner.result.result,
        lines: [...inner.result.calls, ...inner.calls, ...errors],
    };
}

// The reason of each refusal a sign-in door logged.
function refusalsIn(lines: readonly unknown[][]): unknown[] {
    return lines
        .filter(([message]) => message === 'authentication failed')
        .map(([, fields]) =>
            (fields as Record<string, unknown>)['reason']);
}

// `db`, except that its first statement first runs
// `between`. A redemption runs one statement an attempt,
// after its verdict.
function pausedBeforeStatement(
    db: DbAdapter,
    between: () => Promise<void>,
): DbAdapter {
    let armed = true;
    return new Proxy(db, {
        get(target, key) {
            if (key === 'executeLedger') {
                return async (
                    ...statement: Parameters<DbAdapter['executeLedger']>
                ) => {
                    if (armed) {
                        armed = false;
                        await between();
                    }
                    return target.executeLedger(...statement);
                };
            }
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

// `db`, except that its first transaction first runs
// `before`. An invitation reads who holds its address, then
// opens the one transaction that takes the creation hold.
function pausedBeforeTransaction(
    db: BackedDbAdapter,
    before: () => Promise<void>,
): DbAdapter {
    let armed = true;
    const backend = new Proxy(db.backend, {
        get(target, key) {
            if (key === 'transaction') {
                return async <R>(
                    mode: TxMode,
                    fn: (tx: Tx) => Promise<R>,
                ): Promise<R> => {
                    if (armed) {
                        armed = false;
                        await before();
                    }
                    return target.transaction(mode, fn);
                };
            }
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
    return new Proxy(db, {
        get(target, key) {
            if (key === 'backend') return backend;
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function'
                ? value.bind(target)
                : value;
        },
    });
}

// A backend over `inner` whose first statement inside a
// transaction first runs `inside`, and runs once `inside`
// has settled. A first password runs one such statement an
// attempt, under the hold and after its read again, so
// `inside` commits on a connection of its own between that
// read and that statement.
function pausedBeforeHeldStatement(
    inner: StorageBackend,
    inside: () => Promise<void>,
): StorageBackend {
    let armed = true;
    return {
        read: (fn) => inner.read(fn),
        transaction: (mode, fn) => inner.transaction(mode, fn),
        seedTransaction: (fn) => inner.seedTransaction(fn),
        ensureTable: () => inner.ensureTable(),
        executeLedger: async (attempt, rows, now, tx) => {
            if (armed && tx !== undefined) {
                armed = false;
                await inside();
            }
            return inner.executeLedger(attempt, rows, now, tx);
        },
        hasSchema: () => inner.hasSchema(),
        postSchemaCreation: () => inner.postSchemaCreation(),
        deleteSchema: () => inner.deleteSchema(),
        probe: () => inner.probe(),
    };
}

if (OWNER_URL === undefined || OWNER_URL === ''
    || ROOT_URL === undefined || ROOT_URL === ''
    || API_URL === undefined || API_URL === '') {
    Deno.test(
        'postgres races skipped without the owner, root, and'
            + ' api URLs',
        { ignore: true }, // a login's URL is unset
        () => {},
    );
} else {
    // A local const keeps its narrowing inside closures;
    // an import does not.
    const ownerUrl = OWNER_URL;
    const rootUrl = ROOT_URL;
    const apiUrl = API_URL;
    const schema = schemaName();
    const sql = connectPostgres(
        urlWithSearchPath(apiUrl, schema),
    );
    const backend = new PostgresBackend(sql);
    const db = new BackedDbAdapter(
        backend,
        async () => {},
    );

    // A client of this schema whose backends carry
    // `application`, for the probe to name.
    const clientNamed = (application: string): SqlClient => {
        const url = new URL(urlWithSearchPath(apiUrl, schema));
        url.searchParams.set('application_name', application);
        return connectPostgres(url.href);
    };

    // `paused` runs on a client of its own, over the backend
    // `pause` makes of it, until that backend pauses;
    // `racing` then runs on the shared pool. The pause ends
    // when the racing write settles or waits on the paused
    // one, whichever the code decides; then both answer.
    const racedUnderPause = async (
        application: string,
        pause: (inner: StorageBackend) => PausedBackend,
        paused: (db: DbAdapter) => Promise<Response>,
        racing: () => Promise<Response>,
    ): Promise<RacedUnderPause> => {
        const pausedSql = clientNamed(application);
        const probe = connectPostgres(
            urlWithSearchPath(rootUrl, schema),
        );
        const seam = pause(new PostgresBackend(pausedSql));
        const pausedDb = new BackedDbAdapter(
            seam.backend,
            async () => {},
        );
        try {
            const pausedAnswer = paused(pausedDb);
            const early = await Promise.race([
                seam.paused.then(() => undefined),
                pausedAnswer,
            ]);
            if (early !== undefined) {
                throw new Error(
                    'the paused write answered ' + early.status
                    + ' before its pause',
                );
            }
            const racingAnswer = racing();
            let settled = false;
            racingAnswer.then(
                () => {
                    settled = true;
                },
                () => {
                    settled = true;
                },
            );
            let blocked = false;
            let probes = 0;
            while (!settled && !blocked) {
                if (probes === PROBE_LIMIT) {
                    throw new Error(
                        'the racing write neither settled nor'
                        + ' waited on the paused one within '
                        + String(PROBE_LIMIT) + ' probes',
                    );
                }
                probes += 1;
                blocked = (
                    await lockWaitersBlockedBy(probe, application)
                ).length > 0;
            }
            const settledDuringPause = settled;
            seam.release();
            const [pausedResponse, racingResponse] =
                await Promise.all([pausedAnswer, racingAnswer]);
            return {
                pausedResponse,
                racingResponse,
                settledDuringPause,
                blocked,
            };
        } finally {
            seam.release();
            await pausedSql.end();
            await probe.end();
        }
    };

    // `flow` paused right after its roster read, `roster`
    // raced under it.
    const racedUnderPausedFlow = async (
        flow: (paused: DbAdapter) => Promise<Response>,
        roster: () => Promise<Response>,
    ): Promise<RacedUnderPausedFlow> => {
        const raced = await racedUnderPause(
            PAUSED_FLOW,
            (inner) => pausedAfterRosterRead(inner, ORGANIZATION),
            flow,
            roster,
        );
        return {
            flowResponse: raced.pausedResponse,
            rosterResponse: raced.racingResponse,
            settledDuringPause: raced.settledDuringPause,
            blocked: raced.blocked,
        };
    };

    // `holder` paused after its statement, holding the
    // identity-creation hold, `racing` raced under it.
    const racedUnderHolder = (
        holder: (paused: DbAdapter) => Promise<Response>,
        racing: () => Promise<Response>,
    ): Promise<RacedUnderPause> => racedUnderPause(
        PAUSED_HOLDER, pausedAfterHeldStatement, holder, racing,
    );

    Deno.test.beforeAll(async () => {
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, schema),
        );
        try {
            await createFencedSchema(owner, schema);
            const ownerBackend = new PostgresBackend(owner);
            await ownerBackend.ensureTable();
            await seedAdminSchema(new BackedDbAdapter(
                ownerBackend,
                async () => {},
            ));
        } finally {
            await owner.end();
        }
        await openPoolToFullWidth(sql);
    });

    Deno.test.afterAll(async () => {
        const owner = connectPostgres(ownerUrl);
        try {
            await dropOwnerSchema(owner, schema);
        } finally {
            await owner.end();
            await sql.end();
        }
    });

    Deno.test('two first-writers: one 201, not a double insert',
    async () => {
        const token = await organizationToken();
        const id = generateIdentifier();
        // Root holds the lock: PUBLIC no longer executes
        // the advisory-lock functions.
        const holder = connectPostgres(
            urlWithSearchPath(rootUrl, schema),
        );
        const documentLockKey = Number(await advisoryKey(
            'fusion.document.' + FLOW_PREFIX + id,
        ));
        let raced: Promise<[Response, Response]>
            | undefined;
        try {
            await holder.begin(async (tx) => {
                await tx.query`
                    SELECT pg_advisory_xact_lock(
                        ${documentLockKey}
                    )
                `;
                raced = Promise.all([
                    handleRequest(db, req(
                        'PUT',
                        '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/'
                            + '' + id, token,
                        flowDocument('A', generateIdentifier()),
                        { 'if-none-match': '*' },
                        generateIdentifier(),
                    )),
                    handleRequest(db, req(
                        'PUT',
                        '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/'
                            + '' + id, token,
                        flowDocument('B', generateIdentifier()),
                        { 'if-none-match': '*' },
                        generateIdentifier(),
                    )),
                ]);
                await delay(300);
            });
            assert(raced !== undefined);
            const [left, right] = await raced;
            const statuses = [left.status, right.status];
            assertStrictEquals(
                statuses.filter((s) => s === 201).length,
                1,
            );
            assertStrictEquals(
                statuses.filter((s) => s === 412).length,
                1,
            );
            assertStrictEquals(
                await putHeadsAt(db, FLOW_PREFIX, id),
                1,
            );
        } finally {
            await holder.end();
        }
    });

    Deno.test('If-Match race: one 200, one 412', async () => {
        const token = await organizationToken();
        const id = generateIdentifier();
        const created = await handleRequest(db, req(
            'POST', '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/', token
                , flowCreate(id),
        ));
        assertStrictEquals(created.status, 201);
        const live = await handleRequest(
            db, req('GET', '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/'
                + id, token),
        );
        assertStrictEquals(live.status, 200);
        const etag = live.headers.get('ETag');
        assert(etag !== null && etag !== '');
        const heads = await db.messagePairs.getCollectionPairs(FLOW_PREFIX,
        );
        const liveHead = heads
            .filter((row) => row.name === id)
            .toSorted((a, b) =>
                a.response_at < b.response_at
                    ? 1
                    : a.response_at > b.response_at
                        ? -1
                        : b.id.localeCompare(a.id),
            )[0];
        assert(liveHead !== undefined);
        // The owner holds the row: the api login holds no
        // UPDATE, so it locks no row of the ledger itself.
        const holder = connectPostgres(
            urlWithSearchPath(ownerUrl, schema),
        );
        let raced: Promise<[Response, Response]>
            | undefined;
        try {
            await holder.begin(async (tx) => {
                await tx.query`
                    SELECT id FROM fa_message_pairs
                    WHERE id = ${uuidTextOfIdentifier(
                        liveHead.id,
                    )}
                    FOR UPDATE
                `;
                raced = Promise.all([
                    handleRequest(db, req(
                        'PUT',
                        '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/'
                            + '' + id, token,
                        flowDocument(
                            'Left', generateIdentifier(),
                        ),
                        { 'if-match': etag },
                        generateIdentifier(),
                    )),
                    handleRequest(db, req(
                        'PUT',
                        '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/'
                            + '' + id, token,
                        flowDocument(
                            'Right', generateIdentifier(),
                        ),
                        { 'if-match': etag },
                        generateIdentifier(),
                    )),
                ]);
                await delay(300);
            });
            assert(raced !== undefined);
            const [left, right] = await raced;
            const statuses = [left.status, right.status];
            assertStrictEquals(
                statuses.filter((s) => s === 200).length,
                1,
            );
            assertStrictEquals(
                statuses.filter((s) => s === 412).length,
                1,
            );
        } finally {
            await holder.end();
        }
    });

    Deno.test('a racing blind PUT matches the first and keeps one pair',
    async () => {
        const token = await organizationToken();
        const body = ideaDocument('Dedup');
        const op = generateIdentifier();
        const [left, right] = await Promise.all([
            handleRequest(db, req(
                'PUT', '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                    + 'rZrIDSkakoKzerGHZzJnJw', token,
                body, undefined, op,
            )),
            handleRequest(db, req(
                'PUT', '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/'
                    + 'rZrIDSkakoKzerGHZzJnJw', token,
                body, undefined, op,
            )),
        ]);
        const statuses = [left.status, right.status];
        assertStrictEquals(
            statuses.filter((s) => s === 201).length,
            1,
        );
        assertStrictEquals(
            statuses.filter((s) => s === 200).length,
            1,
        );
        assertStrictEquals(
            await messagePairsAt(
                db, IDEA_PREFIX, 'rZrIDSkakoKzerGHZzJnJw',
            ),
            1,
        );
    });

    // Either history is serializable: the law refused the
    // flow, or the flow's head precedes the removal's.
    Deno.test('a seat removal under a paused flow PUT lands'
    + ' after it or refuses it', async () => {
        const token = await organizationToken();
        const agentId = generateIdentifier();
        const created = await handleRequest(db, req(
            'POST', MEMBERSHIPS_ROUTE, token,
            aiMember(agentId, 'Raced agent'),
        ));
        assertStrictEquals(created.status, 201);
        const etag = created.headers.get('ETag');
        assert(etag !== null);
        const membership = membershipNameOf(
            ORGANIZATION, agentId,
        );
        const flowId = generateIdentifier();
        const raced = await racedUnderPausedFlow(
            (paused) => handleRequest(paused, req(
                'PUT', FLOW_PREFIX + flowId, token,
                flowDocumentOf(
                    'Raced agent',
                    generateIdentifier(),
                    {
                        nodes: [
                            ...createArchiveGraph().nodes,
                            graphNode([], [agentId]),
                        ],
                        edges: [],
                    },
                ),
                { 'if-none-match': '*' },
                generateIdentifier(),
            )),
            () => handleRequest(db, req(
                'PUT', INVITATIONS_PREFIX + membership, token,
                { state: 'removed', at: REMOVED_AT },
                { 'if-match': etag },
                generateIdentifier(),
            )),
        );
        assertStrictEquals(raced.rosterResponse.status, 200);
        const removalHead = await db.messagePairs
            .getHeadPair(MEMBERSHIPS_PATH, membership);
        assert(removalHead !== null);
        const flowHead = await db.messagePairs
            .getHeadPair(FLOW_PREFIX, flowId);
        if (raced.flowResponse.status === 400) {
            assertEquals(await raced.flowResponse.json(), {
                error: 'agentIds must name a live AI agent',
            });
            assertStrictEquals(flowHead, null);
            return;
        }
        assertStrictEquals(raced.flowResponse.status, 201);
        assert(flowHead !== null);
        assert(
            flowHead.response_at < removalHead.response_at,
            'flow PUT landed at ' + flowHead.response_at
                + ', after the seat removal at '
                + removalHead.response_at
                + ': the law judged a roster the removal'
                + ' had already left (the removal settled'
                + ' during the pause: '
                + String(raced.settledDuringPause)
                + '; it waited on the paused flow: '
                + String(raced.blocked) + ')',
        );
    });

    // A GET reads the seat, then its member PII. An
    // invitation of the removed person lands between the two:
    // the document it reads is the invitation's pending-era
    // one, which serves an organization admin alone.
    Deno.test('a plain member\'s GET under an invitation of the'
    + ' removed seat answers 404', async () => {
        const member = generateIdentifier();
        await seedSeat(db, ORGANIZATION, member, 'member');
        const readers: readonly [string, number][] = [
            [await organizationToken(member, ORGANIZATION), 404],
            [await organizationToken(), 200],
        ];
        for (const [token, status] of readers) {
            const person = generateIdentifier();
            const address = ('race-' + person + '@example.com')
                .toLowerCase();
            await seedPersonIdentity(db, person, {
                name: 'Raced', email: address, phone: '', bio: '',
            });
            await landMembership(
                db, ORGANIZATION, person, 'removed', 'member', AT,
            );
            await landMemberPii(db, ORGANIZATION, person, {
                name: 'Ada Lovelace',
                email: address,
                phone: '+44 20 7946 0000',
                bio: 'Counts.',
            });
            const name = membershipNameOf(ORGANIZATION, person);
            const door = mailHandler(alwaysSent);
            const raced = await quietly(() => racedUnderPause(
                PAUSED_READ,
                (inner) => pausedAfterSeatRead(inner, name, 'read'),
                (paused) => handleRequest(paused, req(
                    'GET', INVITATIONS_PREFIX + name + '/pii', token,
                )),
                async () => door.handle(
                    db, await invitationTo(ORGANIZATION, address),
                ),
            ));
            await door.mail.supervisor.settled();
            assertStrictEquals(raced.racingResponse.status, 201);
            await raced.racingResponse.body?.cancel();
            assertStrictEquals(raced.pausedResponse.status, status);
            assertEquals(
                await raced.pausedResponse.json(),
                status === 404
                    ? { error: 'Not found: invitations/' + name }
                    : { name: '', email: address, phone: '', bio: '' },
            );
        }
    });

    // A roster GET reads the seats, then each seat's member
    // PII head. An invitation of a removed person lands
    // between the two: the row, removed as the seats were
    // read, meets the invitation's pending-era document,
    // which joins for an organization admin alone.
    Deno.test('a plain member\'s roster read under an invitation of'
    + ' the removed seat carries no pending-era document', async () => {
        const member = generateIdentifier();
        await seedSeat(db, ORGANIZATION, member, 'member');
        const readers: readonly [string, boolean][] = [
            [await organizationToken(member, ORGANIZATION), false],
            [await organizationToken(), true],
        ];
        for (const [token, readerIsOrganizationAdmin] of readers) {
            const person = generateIdentifier();
            const address = ('race-' + person + '@example.com')
                .toLowerCase();
            await seedPersonIdentity(db, person, {
                name: 'Raced', email: address, phone: '', bio: '',
            });
            await landMembership(
                db, ORGANIZATION, person, 'removed', 'member', AT,
            );
            await landMemberPii(db, ORGANIZATION, person, {
                name: 'Ada Lovelace',
                email: address,
                phone: '+44 20 7946 0000',
                bio: 'Counts.',
            });
            const door = mailHandler(alwaysSent);
            const raced = await quietly(() => racedUnderPause(
                PAUSED_READ,
                (inner) => pausedAfterRosterHeadsRead(
                    inner, ORGANIZATION,
                ),
                (paused) => handleRequest(paused, req(
                    'GET', MEMBERSHIPS_ROUTE + '?state=removed', token,
                )),
                async () => door.handle(
                    db, await invitationTo(ORGANIZATION, address),
                ),
            ));
            await door.mail.supervisor.settled();
            assertStrictEquals(raced.racingResponse.status, 201);
            await raced.racingResponse.body?.cancel();
            assert(
                raced.settledDuringPause,
                'the invitation did not land while the roster read'
                    + ' paused (it waited on the read: '
                    + String(raced.blocked) + ')',
            );
            assertStrictEquals(raced.pausedResponse.status, 200);
            const parts = (await partBodiesOf<MembershipReadEntity>(
                raced.pausedResponse,
            )).filter((part) => part.identity_id === person);
            assertStrictEquals(parts.length, 1);
            const part = parts[0]!;
            assertStrictEquals(part.state, 'removed');
            if (readerIsOrganizationAdmin) {
                assertEquals(part.pii, {
                    name: '', email: address, phone: '', bio: '',
                });
            } else {
                assertStrictEquals('pii' in part, false);
            }
        }
    });

    // The inviter read judges the inviter's seat, then reads
    // its member PII, in one transaction. An invitation of the
    // removed inviter lands between the two: the document it
    // reads is the invitation's pending-era one, which names
    // nobody to an invitee.
    Deno.test('an inviter read under an invitation of the removed'
    + ' inviter answers 404', async () => {
        const inviter = generateIdentifier();
        const inviterAddress = ('race-' + inviter + '@example.com')
            .toLowerCase();
        await seedPersonIdentity(db, inviter, {
            name: 'Raced', email: inviterAddress, phone: '', bio: '',
        });
        await landMembership(
            db, ORGANIZATION, inviter, 'accepted', 'admin', AT,
        );
        await landMemberPii(db, ORGANIZATION, inviter, {
            name: 'Pepper Potts',
            email: inviterAddress,
            phone: '',
            bio: '',
        });
        const invitee = generateIdentifier();
        const inviteeAddress = ('race-' + invitee + '@example.com')
            .toLowerCase();
        await seedPersonIdentity(db, invitee, {
            name: 'Invited', email: inviteeAddress, phone: '', bio: '',
        });
        const door = mailHandler(alwaysSent);
        const invited = await quietly(async () => door.handle(
            db,
            await invitationFrom(ORGANIZATION, inviter, inviteeAddress),
        ));
        assertStrictEquals(invited.status, 201);
        const { id: name } = await invited.json() as { id: string };
        await landMembership(
            db, ORGANIZATION, inviter, 'removed', 'admin', AT,
        );
        const inviterSeat = membershipNameOf(ORGANIZATION, inviter);
        const token = await reachableToken(invitee, []);
        const raced = await quietly(() => racedUnderPause(
            PAUSED_READ,
            (inner) => pausedAfterSeatRead(
                inner, inviterSeat, 'transaction',
            ),
            (paused) => handleRequest(paused, req(
                'GET',
                '/identities/' + invitee + '/invitations/' + name
                    + '/inviter',
                token,
            )),
            async () => door.handle(
                db, await invitationTo(ORGANIZATION, inviterAddress),
            ),
        ));
        await door.mail.supervisor.settled();
        assertStrictEquals(raced.racingResponse.status, 201);
        await raced.racingResponse.body?.cancel();
        assert(
            raced.settledDuringPause,
            'the invitation did not land while the inviter read'
                + ' paused (it waited on the read: '
                + String(raced.blocked) + ')',
        );
        assertStrictEquals(raced.pausedResponse.status, 404);
        assertEquals(
            await raced.pausedResponse.json(),
            { error: 'Not found: inviter/' + name },
        );
    });

    // Every stored member PII pair of a seat, as the owner
    // reads them: the fixture's PUT, the removal's DELETE, and
    // the invitation's PUT, in the order they landed. The
    // DELETE supersedes the fixture's document and the head
    // supersedes the DELETE.
    async function assertRemovedThenReborn(
        name: string,
        address: string,
        document: { id: string },
    ): Promise<void> {
        const owner = connectPostgres(
            urlWithSearchPath(ownerUrl, schema),
        );
        try {
            const history = await ownerPairRowsOf(
                owner, membershipProfilePathOf(name),
                PII_DOCUMENT_NAME,
            );
            assertEquals(
                history.map((pair) => pair.method),
                ['PUT', 'DELETE', 'PUT'],
            );
            assertStrictEquals(history[0]!.id, document.id);
            assertStrictEquals(history[1]!.supersedes, document.id);
            assertStrictEquals(
                history[2]!.supersedes, history[1]!.id,
            );
            assertEquals(
                bodyOf(history[2]!.response),
                { name: '', email: address, phone: '', bio: '' },
            );
        } finally {
            await owner.end();
        }
    }

    // The organization's DELETE of a removed seat's member PII
    // pauses holding its organization, its seat read again
    // under the hold. An invitation of the person waits on it,
    // then lands its pending-era document on the tombstone.
    Deno.test('an invitation under a paused member PII removal'
    + ' lands after it', async () => {
        const token = await organizationToken();
        const { name, address, document } =
            await seatedWithMemberPii(db, 'removed');
        const door = mailHandler(alwaysSent);
        const raced = await quietly(() => racedUnderPause(
            PAUSED_MEMBER_PII,
            (inner) => pausedAfterSeatRead(inner, name, 'transaction'),
            (paused) => handleRequest(paused, req(
                'DELETE', INVITATIONS_PREFIX + name + '/pii', token,
            )),
            async () => door.handle(
                db, await invitationTo(ORGANIZATION, address),
            ),
        ));
        await door.mail.supervisor.settled();
        assert(
            raced.blocked,
            'the invitation did not wait on the paused removal'
                + ' (it settled during the pause: '
                + String(raced.settledDuringPause) + ')',
        );
        assertStrictEquals(raced.pausedResponse.status, 204);
        await raced.pausedResponse.body?.cancel();
        assertStrictEquals(raced.racingResponse.status, 201);
        await raced.racingResponse.body?.cancel();
        await assertRemovedThenReborn(name, address, document);
        const seat = await db.messagePairs.getHeadPair(
            MEMBERSHIPS_PATH, name,
        );
        assert(seat !== null);
        assertStrictEquals(bodyOf(seat.response)['state'], 'pending');
    });

    // The person's DELETE of their own member PII, on their
    // door, pauses holding the seat's organization, its seat
    // read again under the hold. An invitation of the person
    // waits on it, then lands its pending-era document on the
    // tombstone.
    for (const state of ['declined', 'revoked', 'removed'] as const) {
        Deno.test('an invitation under the person\'s paused removal'
        + ' of a ' + state + ' seat\'s member PII lands after it',
        async () => {
            const { person, name, address, document } =
                await seatedWithMemberPii(db, state);
            const token = await reachableToken(person, []);
            const door = mailHandler(alwaysSent);
            const raced = await quietly(() => racedUnderPause(
                PAUSED_MEMBER_PII,
                (inner) => pausedAfterSeatRead(
                    inner, name, 'transaction',
                ),
                (paused) => handleRequest(paused, req(
                    'DELETE',
                    '/identities/' + person + '/invitations/' + name
                        + '/pii',
                    token,
                )),
                async () => door.handle(
                    db, await invitationTo(ORGANIZATION, address),
                ),
            ));
            await door.mail.supervisor.settled();
            assert(
                raced.blocked,
                'the invitation did not wait on the paused removal'
                    + ' (it settled during the pause: '
                    + String(raced.settledDuringPause) + ')',
            );
            assertStrictEquals(raced.pausedResponse.status, 204);
            await raced.pausedResponse.body?.cancel();
            assertStrictEquals(raced.racingResponse.status, 201);
            await raced.racingResponse.body?.cancel();
            await assertRemovedThenReborn(name, address, document);
            const seat = await db.messagePairs.getHeadPair(
                MEMBERSHIPS_PATH, name,
            );
            assert(seat !== null);
            assertStrictEquals(
                bodyOf(seat.response)['state'], 'pending',
            );
        });
    }

    // A member PII PUT pauses holding its organization, its
    // seat read again under the hold: a seat removal waits on
    // it, so the document lands while the seat it judged
    // stands.
    Deno.test('a seat removal under a paused member PII PUT lands'
    + ' after it', async () => {
        const token = await organizationToken();
        const { name, address, seat, document } =
            await seatedWithMemberPii(db, 'accepted');
        const rewritten = {
            name: 'Ada Lovelace',
            email: address,
            phone: '+1 555 0199',
            bio: 'Counts.',
        };
        const raced = await racedUnderPause(
            PAUSED_MEMBER_PII,
            (inner) => pausedAfterSeatRead(inner, name, 'transaction'),
            (paused) => handleRequest(paused, req(
                'PUT', INVITATIONS_PREFIX + name + '/pii', token,
                rewritten,
                { 'if-match': '"' + document.id + '"' },
            )),
            () => handleRequest(db, req(
                'PUT', INVITATIONS_PREFIX + name, token,
                { state: 'removed', at: REMOVED_AT },
                { 'if-match': '"' + seat.id + '"' },
                generateIdentifier(),
            )),
        );
        assert(
            raced.blocked,
            'the seat removal did not wait on the paused PUT'
                + ' (it settled during the pause: '
                + String(raced.settledDuringPause) + ')',
        );
        assertStrictEquals(raced.pausedResponse.status, 200);
        await raced.pausedResponse.body?.cancel();
        assertStrictEquals(raced.racingResponse.status, 200);
        await raced.racingResponse.body?.cancel();
        const put = await db.messagePairs.getHeadPair(
            membershipProfilePathOf(name), PII_DOCUMENT_NAME,
        );
        assert(put !== null);
        const removal = await db.messagePairs.getHeadPair(
            MEMBERSHIPS_PATH, name,
        );
        assert(removal !== null);
        assert(
            put.response_at < removal.response_at,
            'member PII PUT landed at ' + put.response_at
                + ', after the seat removal at '
                + removal.response_at,
        );
        const served = await handleRequest(db, req(
            'GET', INVITATIONS_PREFIX + name + '/pii', token,
        ));
        assertStrictEquals(served.status, 200);
        assertEquals(await served.json(), rewritten);
    });

    // The seat removal pauses right after taking its
    // organization row, on a client of its own; the flow PUT
    // then starts on another. The pause ends when the flow
    // waits on the removal or reads its roster, whichever
    // the code decides. A take whose statement runs outside
    // the take's transaction holds nothing, and the flow
    // reads a roster the removal is about to leave.
    Deno.test('a flow PUT under a paused seat removal is'
    + ' refused or precedes it', async () => {
        const token = await organizationToken();
        const agentId = generateIdentifier();
        const created = await handleRequest(db, req(
            'POST', MEMBERSHIPS_ROUTE, token,
            aiMember(agentId, 'Taken agent'),
        ));
        assertStrictEquals(created.status, 201);
        const etag = created.headers.get('ETag');
        assert(etag !== null);
        const membership = membershipNameOf(
            ORGANIZATION, agentId,
        );
        const rosterSql = clientNamed(PAUSED_ROSTER);
        const rosterSeam = pausedAfterTake(rosterSql);
        const rosterDb = new BackedDbAdapter(
            new PostgresBackend(rosterSeam.client),
            async () => {},
        );
        const flowSql = clientNamed(PAUSED_FLOW);
        const flowSeam = pausedAfterRosterRead(
            new PostgresBackend(flowSql), ORGANIZATION,
        );
        const flowDb = new BackedDbAdapter(
            flowSeam.backend,
            async () => {},
        );
        const probe = connectPostgres(
            urlWithSearchPath(rootUrl, schema),
        );
        const flowId = generateIdentifier();
        try {
            const removal = handleRequest(rosterDb, req(
                'PUT', INVITATIONS_PREFIX + membership, token,
                { state: 'removed', at: REMOVED_AT },
                { 'if-match': etag },
                generateIdentifier(),
            ));
            const earlyRemoval = await Promise.race([
                rosterSeam.takeDone.then(() => undefined),
                removal,
            ]);
            if (earlyRemoval !== undefined) {
                throw new Error(
                    'seat removal answered ' + earlyRemoval.status
                    + ' before taking its organization',
                );
            }
            const flow = handleRequest(flowDb, req(
                'PUT', FLOW_PREFIX + flowId, token,
                flowDocumentOf(
                    'Taken agent',
                    generateIdentifier(),
                    {
                        nodes: [
                            ...createArchiveGraph().nodes,
                            graphNode([], [agentId]),
                        ],
                        edges: [],
                    },
                ),
                { 'if-none-match': '*' },
                generateIdentifier(),
            ));
            let read = false;
            flowSeam.paused.then(() => {
                read = true;
            });
            let answered = false;
            flow.then(
                () => {
                    answered = true;
                },
                () => {
                    answered = true;
                },
            );
            let blocked = false;
            let probes = 0;
            while (!read && !answered && !blocked) {
                if (probes === PROBE_LIMIT) {
                    throw new Error(
                        'the flow neither read its roster nor'
                        + ' waited on the paused removal within '
                        + String(PROBE_LIMIT) + ' probes',
                    );
                }
                probes += 1;
                blocked = (
                    await lockWaitersBlockedBy(probe, PAUSED_ROSTER)
                ).includes(PAUSED_FLOW);
            }
            if (answered) {
                throw new Error(
                    'flow PUT answered ' + (await flow).status
                    + ' before its roster read',
                );
            }
            const readDuringTake = read;
            rosterSeam.release();
            const removalResponse = await removal;
            assertStrictEquals(removalResponse.status, 200);
            await Promise.race([flowSeam.paused, flow]);
            flowSeam.release();
            const flowResponse = await flow;
            const removalHead = await db.messagePairs
                .getHeadPair(MEMBERSHIPS_PATH, membership);
            assert(removalHead !== null);
            const flowHead = await db.messagePairs
                .getHeadPair(FLOW_PREFIX, flowId);
            if (flowResponse.status === 400) {
                assertEquals(await flowResponse.json(), {
                    error: 'agentIds must name a live AI agent',
                });
                assertStrictEquals(flowHead, null);
                return;
            }
            assertStrictEquals(flowResponse.status, 201);
            assert(flowHead !== null);
            assert(
                flowHead.response_at < removalHead.response_at,
                'flow PUT landed at ' + flowHead.response_at
                    + ', after the seat removal at '
                    + removalHead.response_at
                    + ': the removal took its organization row,'
                    + ' but its statement ran outside the take'
                    + ' (the flow read the roster during the'
                    + ' take: ' + String(readDuringTake)
                    + '; it waited on the paused removal: '
                    + String(blocked) + ')',
            );
        } finally {
            rosterSeam.release();
            flowSeam.release();
            await rosterSql.end();
            await flowSql.end();
            await probe.end();
        }
    });

    // An invitation of a removed seat's person pauses right
    // after taking its organization row, on a client of its
    // own; the organization's DELETE of that seat's member PII
    // then starts on the shared pool, reads the seat removed,
    // and waits for the hold. Under it the seat reads pending:
    // the read under the hold is the one judged.
    Deno.test('a member PII removal under a paused invitation is'
    + ' refused', async () => {
        const token = await organizationToken();
        const { name, address } = await seatedWithMemberPii(
            db, 'removed',
        );
        const rosterSql = clientNamed(PAUSED_ROSTER);
        const rosterSeam = pausedAfterTake(rosterSql);
        const rosterDb = new BackedDbAdapter(
            new PostgresBackend(rosterSeam.client),
            async () => {},
        );
        const probe = connectPostgres(
            urlWithSearchPath(rootUrl, schema),
        );
        const door = mailHandler(alwaysSent);
        try {
            const invitation = quietly(async () => door.handle(
                rosterDb, await invitationTo(ORGANIZATION, address),
            ));
            const earlyInvitation = await Promise.race([
                rosterSeam.takeDone.then(() => undefined),
                invitation,
            ]);
            if (earlyInvitation !== undefined) {
                throw new Error(
                    'the invitation answered '
                    + earlyInvitation.status
                    + ' before taking its organization',
                );
            }
            const removal = handleRequest(db, req(
                'DELETE', INVITATIONS_PREFIX + name + '/pii', token,
            ));
            let answered = false;
            removal.then(
                () => {
                    answered = true;
                },
                () => {
                    answered = true;
                },
            );
            let waiters: string[] = [];
            let probes = 0;
            while (!answered && waiters.length === 0) {
                if (probes === PROBE_LIMIT) {
                    throw new Error(
                        'the member PII removal neither answered'
                        + ' nor waited on the paused invitation'
                        + ' within ' + String(PROBE_LIMIT)
                        + ' probes',
                    );
                }
                probes += 1;
                waiters = await lockWaitersBlockedBy(
                    probe, PAUSED_ROSTER,
                );
            }
            if (answered) {
                throw new Error(
                    'the member PII removal answered '
                    + (await removal).status
                    + ' before it waited on the paused invitation',
                );
            }
            rosterSeam.release();
            const invited = await invitation;
            assertStrictEquals(invited.status, 201);
            await invited.body?.cancel();
            const removed = await removal;
            assertStrictEquals(removed.status, 409);
            assertEquals(await removed.json(), {
                error: unremovableMemberPiiRefusal('pending'),
            });
            await door.mail.supervisor.settled();
            const history = await db.messagePairs.getDocumentHistory(
                membershipProfilePathOf(name), PII_DOCUMENT_NAME,
            );
            assertEquals(
                history.map((pair) => pair.method), ['PUT', 'PUT'],
            );
            assertEquals(
                bodyOf(history[1]!.response),
                { name: '', email: address, phone: '', bio: '' },
            );
        } finally {
            rosterSeam.release();
            await rosterSql.end();
            await probe.end();
        }
    });

    // The serializable histories of a program member created
    // under a paused flow write: the law refused the flow, or
    // the flow's head precedes the program's document.
    const assertProgramFollowsFlow = async (
        raced: RacedUnderPausedFlow,
        flowId: string,
        programPath: string,
        programId: string,
    ): Promise<void> => {
        assertStrictEquals(raced.rosterResponse.status, 201);
        const programHead = await db.messagePairs
            .getHeadPair(programPath, programId);
        assert(programHead !== null);
        const flowHead = await db.messagePairs
            .getHeadPair(FLOW_PREFIX, flowId);
        if (raced.flowResponse.status === 400) {
            assertEquals(await raced.flowResponse.json(), {
                error: 'memberIds may name person identities'
                    + ' only, not AI agents or services',
            });
            assertStrictEquals(flowHead, null);
            return;
        }
        assertStrictEquals(raced.flowResponse.status, 201);
        assert(flowHead !== null);
        assert(
            flowHead.response_at < programHead.response_at,
            'flow write landed at ' + flowHead.response_at
                + ', after the program document at '
                + programHead.response_at
                + ': the law judged a roster the program had'
                + ' not yet joined (the creation settled'
                + ' during the pause: '
                + String(raced.settledDuringPause)
                + '; it waited on the paused flow: '
                + String(raced.blocked) + ')',
        );
    };

    // A fresh id in memberIds names no program, so the law
    // admits it; the membership POST then makes it an AI
    // member in one statement with its seat.
    Deno.test('an AI member created under a paused flow PUT'
    + ' follows it or refuses it', async () => {
        const token = await organizationToken();
        const memberId = generateIdentifier();
        const flowId = generateIdentifier();
        const raced = await racedUnderPausedFlow(
            (paused) => handleRequest(paused, req(
                'PUT', FLOW_PREFIX + flowId, token,
                flowDocumentOf(
                    'Raced member',
                    generateIdentifier(),
                    {
                        nodes: [
                            ...createArchiveGraph().nodes,
                            graphNode([memberId], []),
                        ],
                        edges: [],
                    },
                ),
                { 'if-none-match': '*' },
                generateIdentifier(),
            )),
            () => handleRequest(db, req(
                'POST', MEMBERSHIPS_ROUTE, token,
                aiMember(memberId, 'Raced member'),
            )),
        );
        await assertProgramFollowsFlow(
            raced, flowId, AI_AGENTS_PREFIX, memberId,
        );
    });

    // The create reads the same three collections in its
    // own transaction, so the same window would open there.
    Deno.test('an AI member created under a paused flow create'
    + ' follows it or refuses it', async () => {
        const token = await organizationToken();
        const memberId = generateIdentifier();
        const flowId = generateIdentifier();
        const raced = await racedUnderPausedFlow(
            (paused) => handleRequest(paused, req(
                'POST', FLOW_PREFIX, token,
                flowCreateSeating(flowId, memberId),
            )),
            () => handleRequest(db, req(
                'POST', MEMBERSHIPS_ROUTE, token,
                aiMember(memberId, 'Raced member'),
            )),
        );
        await assertProgramFollowsFlow(
            raced, flowId, AI_AGENTS_PREFIX, memberId,
        );
    });

    // A service member is the other program the law bars
    // from memberIds; its document lives under services/.
    Deno.test('a service member created under a paused flow'
    + ' PUT follows it or refuses it', async () => {
        const token = await organizationToken();
        const memberId = generateIdentifier();
        const flowId = generateIdentifier();
        const raced = await racedUnderPausedFlow(
            (paused) => handleRequest(paused, req(
                'PUT', FLOW_PREFIX + flowId, token,
                flowDocumentOf(
                    'Raced service',
                    generateIdentifier(),
                    {
                        nodes: [
                            ...createArchiveGraph().nodes,
                            graphNode([memberId], []),
                        ],
                        edges: [],
                    },
                ),
                { 'if-none-match': '*' },
                generateIdentifier(),
            )),
            () => handleRequest(db, req(
                'POST', MEMBERSHIPS_ROUTE, token,
                serviceMember(memberId),
            )),
        );
        await assertProgramFollowsFlow(
            raced, flowId, SERVICES_PREFIX, memberId,
        );
    });

    // Flow writes share the organization row, so a second
    // flow lands while the first is paused holding it; the
    // runner's raced write is that second flow here. A flow
    // hold that took the row exclusive would queue every flow
    // save in the organization behind the slowest one.
    Deno.test('a flow PUT under a paused flow PUT of the same'
    + ' organization lands without waiting', async () => {
        const token = await organizationToken();
        const pausedId = generateIdentifier();
        const racingId = generateIdentifier();
        const raced = await racedUnderPausedFlow(
            (paused) => handleRequest(paused, req(
                'PUT', FLOW_PREFIX + pausedId, token,
                flowDocument('Paused', generateIdentifier()),
                { 'if-none-match': '*' },
                generateIdentifier(),
            )),
            () => handleRequest(db, req(
                'PUT', FLOW_PREFIX + racingId, token,
                flowDocument('Racing', generateIdentifier()),
                { 'if-none-match': '*' },
                generateIdentifier(),
            )),
        );
        assert(
            raced.settledDuringPause,
            'the racing flow PUT waited on the paused one'
                + ' (it waited on the paused flow: '
                + String(raced.blocked) + ')',
        );
        assertStrictEquals(raced.rosterResponse.status, 201);
        assertStrictEquals(raced.flowResponse.status, 201);
    });

    // What one redemption stores: its received pair, a
    // credential, a code, and the ticket's DELETE.
    const redemptionRows = async (
        identityId: string,
        token: string,
    ): Promise<Record<string, number>> => ({
        authorize: await pairsUnder(db, AUTHORIZE_PREFIX),
        codes: await pairsUnder(db, CODES_PREFIX),
        credentials: (
            await deriveCredentialHeadsFor(db, identityId)
        ).length,
        ticket: await messagePairsAt(
            db, PASSWORD_TICKETS_PATH,
            await passwordTicketNameOf(token),
        ),
    });

    // A mailed link's token redeems once. Each redemption
    // reads the ticket's head on a pooled connection of its
    // own, and each statement latches that head: the ledger
    // admits one DELETE of it, so one answers the code and
    // the other the uniform 401, having stored nothing.
    Deno.test('two set-password redemptions of one token: one'
    + ' 200, one 401, one credential', async () => {
        const door = mailHandler(alwaysSent);
        const { id, token } = await personWithLink(db, door);
        const before = await redemptionRows(id, token);
        const [first, second] = await Promise.all([
            redemption(token, 'a first passphrase'),
            redemption(token, 'a second passphrase'),
        ]);
        const answers = await quietly(() => Promise.all([
            door.handle(db, first),
            door.handle(db, second),
        ]));
        assertEquals(
            answers.map((answer) => answer.status).sort(),
            [200, 401],
        );
        const loser = answers.find(
            (answer) => answer.status === 401,
        );
        assert(loser !== undefined);
        assertEquals(await loser.json(), { error: 'invalid_grant' });
        assertEquals(await redemptionRows(id, token), {
            authorize: before.authorize! + 1,
            codes: before.codes! + 1,
            credentials: before.credentials! + 1,
            ticket: before.ticket! + 1,
        });
    });

    // The same refusal, ordered by the test: the winner's
    // whole redemption lands after the loser's verdict and
    // before its statement. The statement's rows are judged
    // as one, so the stale DELETE refuses the credential and
    // the code beside it, and the retry reads a spent ticket.
    Deno.test('a set-password whose ticket is spent between its'
    + ' verdict and its statement is 401 and stores nothing',
    async () => {
        const door = mailHandler(alwaysSent);
        const { id, token } = await personWithLink(db, door);
        const before = await redemptionRows(id, token);
        const winning = await redemption(
            token, 'a first passphrase',
        );
        let winner: Response | undefined;
        const paused = pausedBeforeStatement(db, async () => {
            winner = await door.handle(db, winning);
        });
        const loser = await quietly(async () => door.handle(
            paused,
            await redemption(token, 'a second passphrase'),
        ));
        assert(winner !== undefined);
        assertStrictEquals(winner.status, 200);
        assertStrictEquals(loser.status, 401);
        assertEquals(await loser.json(), { error: 'invalid_grant' });
        assertEquals(await redemptionRows(id, token), {
            authorize: before.authorize! + 1,
            codes: before.codes! + 1,
            credentials: before.credentials! + 1,
            ticket: before.ticket! + 1,
        });
    });

    // The person's sessions hold no row the redemption
    // latches or writes. One that rotates after the verdict
    // and before the statement leaves the statement its four
    // rows, which land first time; the session then ends by
    // the credential it names.
    Deno.test('a set-password under a session that rotates'
    + ' between its verdict and its statement is 200 and writes'
    + ' no token row', async () => {
        const door = mailHandler(alwaysSent);
        const { id, email } = await racedPerson(db);
        const granted = await quietly(async () => door.handle(
            db, codeGrant(await heldCode(db, id), ''),
        ));
        assertStrictEquals(granted.status, 200);
        let live = refreshTokenFromSetCookie(granted);
        const token = await linkFor(db, door, email);
        const before = await redemptionRows(id, token);
        const tokensBefore = await pairsUnder(
            db, tokensPrefixFor(id),
        );
        const paused = pausedBeforeStatement(db, async () => {
            const rotated = await door.handle(db, refreshWith(live));
            assertStrictEquals(rotated.status, 200);
            live = refreshTokenFromSetCookie(rotated);
        });
        const redeemed = await quietly(async () => door.handle(
            paused, await redemption(token, 'a first passphrase'),
        ));
        assertStrictEquals(redeemed.status, 200);
        assertEquals(await redemptionRows(id, token), {
            authorize: before.authorize! + 1,
            codes: before.codes! + 1,
            credentials: before.credentials! + 1,
            ticket: before.ticket! + 1,
        });
        // The rotation's two rows, and none of the redemption's.
        assertStrictEquals(
            await pairsUnder(db, tokensPrefixFor(id)),
            tokensBefore + 2,
        );
        const ended = await quietly(
            async () => door.handle(db, refreshWith(live)),
        );
        assertStrictEquals(ended.status, 401);
        assertEquals(
            await ended.json(), { error: 'token chain revoked' },
        );
    });

    // Each row of a statement has a stamp of its own here, so
    // no stamp says which of a credential and a code came
    // first: a code is judged by the credential it names. The
    // code a redemption answers names the credential beside
    // it and redeems; a code held from before names the one
    // it replaced and is the uniform 401.
    Deno.test('a code held from before a set-password is 401'
    + ' after it, and the code it answers redeems', async () => {
        const door = mailHandler(alwaysSent);
        const { id, email } = await racedPerson(db);
        const held = await heldCode(db, id);
        const token = await linkFor(db, door, email);
        const redeemed = await quietly(async () => door.handle(
            db, await redemption(token, 'a first passphrase'),
        ));
        assertStrictEquals(redeemed.status, 200);
        const refused = await quietly(
            async () => door.handle(db, codeGrant(held, '')),
        );
        assertStrictEquals(refused.status, 401);
        assertEquals(await refused.json(), { error: 'invalid_grant' });
        const granted = await quietly(async () => door.handle(
            db, codeGrant(answeredCode(redeemed), PKCE_VERIFIER),
        ));
        assertStrictEquals(granted.status, 200);
        const refreshed = await quietly(async () => door.handle(
            db, refreshWith(refreshTokenFromSetCookie(granted)),
        ));
        assertStrictEquals(refreshed.status, 200);
        await refreshed.body?.cancel();
    });

    // The race the creation hold decides. Each invitation
    // reads that no identity holds the address, and neither
    // opens its transaction until both have. One takes the
    // hold and lands the identity and its seat's member PII.
    // The other waits on the hold, reads again under it, finds
    // that identity by that member PII, lands nothing, and
    // starts over: it attaches.
    Deno.test('two organizations invite one new address at once:'
    + ' both 201, one identity', async () => {
        const door = mailHandler(alwaysSent);
        const other = generateIdentifier();
        await seedOrganizationDocument(db, other, 'Raced');
        const email = ('race-' + generateIdentifier()
            + '@example.com').toLowerCase();
        let read = 0;
        let open!: () => void;
        const opened = new Promise<void>((resolve) => {
            open = resolve;
        });
        const bothRead = (): Promise<void> => {
            read += 1;
            if (read === 2) open();
            return opened;
        };
        // An answer opens the gate too, so a request that
        // never reaches a transaction leaves no one waiting.
        const racing = async (
            organization: string,
        ): Promise<Response> => door.handle(
            pausedBeforeTransaction(db, bothRead),
            await invitationTo(organization, email),
        ).finally(open);
        const answers = await Promise.all([
            racing(ORGANIZATION), racing(other),
        ]);
        assertEquals(
            answers.map((answer) => answer.status), [201, 201],
        );
        assertStrictEquals(read, 2);
        const [first, second] = await Promise.all(answers.map(
            (answer) => answer.json() as Promise<{
                identity_id: string;
            }>,
        ));
        assertStrictEquals(first!.identity_id, second!.identity_id);
        assertEquals(
            await addressHolderOf(db, email),
            { id: first!.identity_id, source: 'member-pii' },
        );
        assertEquals(
            (await deriveIdentityPiiRows(db))
                .filter((row) => row.email === email),
            [],
        );
        for (const organization of [ORGANIZATION, other]) {
            assertStrictEquals(
                await putHeadsAt(db, MEMBERSHIPS_PATH, membershipNameOf(
                    organization, first!.identity_id,
                )),
                1,
            );
        }
        await door.mail.supervisor.settled();
        assertEquals(
            door.sender.messages.map((message) => message.to),
            [email, email],
        );
    });

    // ---- sign-up, against Postgres ----

    // The rows one operation stored, as fa_api reads them.
    const rowsOf = async (operationId: string): Promise<{
        readonly method: string;
        readonly path: string;
        readonly name: string;
        readonly requester: string;
    }[]> => {
        const rows = await sql.query<{
            method: string;
            path: string;
            name: string;
            requester_identity_id: string;
        }>`
            SELECT method, path, name, requester_identity_id
            FROM fa_message_pairs
            WHERE operation_id = ${uuidTextOfIdentifier(operationId)}
        `;
        return rows.map((row) => ({
            method: row.method,
            path: row.path,
            name: row.name,
            requester: row.requester_identity_id,
        }));
    };

    // The identities whose live PII holds `email`.
    const holdersOf = async (email: string): Promise<Id[]> =>
        (await deriveIdentityPiiRows(db))
            .filter((pii) => pii.email === email)
            .map((pii) => pii.id);

    // The organizations whose documents `identityId` asked
    // for: those a sign-up of theirs made.
    const organizationsMadeBy = async (
        identityId: Id,
    ): Promise<Id[]> => [...new Set(
        (await db.messagePairs.getCollectionPairs(ORGANIZATIONS_PATH))
            .filter((row) => row.requester_identity_id === identityId)
            .map((row) => row.name),
    )];

    const credentialCount = async (identityId: Id): Promise<number> =>
        (await deriveCredentialHeadsFor(db, identityId)).length;

    // The live body of the document `name` at `path`.
    const headBodyOf = async (
        path: string,
        name: string,
    ): Promise<Record<string, unknown>> => {
        const head = await db.messagePairs.getHeadPair(path, name);
        assert(head !== null, 'a head at ' + path + name);
        return bodyOf(head.response);
    };

    // An invitation of `email` to this file's organization,
    // which makes a person with no identity PII, and the
    // set-password link it mailed them.
    const invited = async (email: string): Promise<{
        readonly identityId: Id;
        readonly ticket: string;
    }> => {
        const door = mailHandler(alwaysSent);
        const answer = await quietly(async () => door.handle(
            db, await invitationTo(ORGANIZATION, email),
        ));
        assertStrictEquals(answer.status, 201);
        const { identity_id: identityId } = await answer.json() as {
            identity_id: Id;
        };
        await door.mail.supervisor.settled();
        const message = door.sender.messages.at(-1);
        assert(message !== undefined, 'the invitation mailed a link');
        return { identityId, ticket: tokenOf(message) };
    };

    // The token of a ticket of `identityId`'s, landed past the
    // doors.
    const ticketLandedFor = async (identityId: Id): Promise<string> => {
        const ticket = await mintPasswordTicket();
        const context: SiblingContext = {
            operationId: generateIdentifier(),
            requestId: generateIdentifier(),
            requesterIdentityId: SYSTEM_MEMBER_ID,
            requestAt: nowUtc(),
            event: EVENT_FOR_NOBODY,
        };
        const landed = await runStateWrite(db, {
            kind: 'events',
            context,
            siblings: [passwordTicketSibling(
                ticket.name, identityId, '2099-12-31T00:00:00.000000Z',
            )],
        });
        assertStrictEquals(landed.outcome, 'land');
        return ticket.token;
    };

    // A person with no identity PII, invited to this file's
    // organization past the doors, and the token of a ticket of
    // theirs landed past the doors too.
    const unwrittenWithLink = async (email: string): Promise<{
        readonly identityId: Id;
        readonly ticket: string;
    }> => {
        const id = await seedUnwrittenInvitee(db, ORGANIZATION, email, AT);
        return { identityId: id, ticket: await ticketLandedFor(id) };
    };

    // The two standings a link redeems at: no one holds the
    // address, or an invitation made a person with no identity
    // PII there.
    const STANDINGS = ['free', 'unclaimed'] as const;
    type Standing = (typeof STANDINGS)[number];

    const standingAt = async (
        standing: Standing,
        email: string,
    ): Promise<Id | undefined> => standing === 'free'
        ? undefined
        : (await invited(email)).identityId;

    // Every row of a sign-up, one statement, as fa_api lands
    // it and reads it back, and the code it answers redeems
    // into the organization it made.
    Deno.test('fa_api lands a sign-up: every row, one organization',
    async () => {
        const door = mailHandler(alwaysSent);
        const email = freshAddress();
        const token = await signUpLinkFor(email);
        const claims = decodeSignUpClaims(token);
        assert(claims !== null);
        const operationId = generateIdentifier();
        const answer = await quietly(async () => door.handle(
            db, await signUpWith(token, SIGN_UP_PASSPHRASE, operationId),
        ));
        assertStrictEquals(answer.status, 200);
        const [identityId, ...others] = await holdersOf(email);
        assert(identityId !== undefined);
        assertEquals(others, []);
        const [organizationId, ...more] =
            await organizationsMadeBy(identityId);
        assert(organizationId !== undefined);
        assertEquals(more, []);
        const code = answeredCode(answer);
        const rows = await rowsOf(operationId);
        const credential = rows.find(
            (row) => row.path === credentialsPrefixFor(identityId),
        );
        assert(credential !== undefined);
        const seat = membershipNameOf(organizationId, identityId);
        assertEquals(
            rows.map((row) => [row.method, row.path, row.name]).sort(),
            [
                ['POST', AUTHORIZE_PREFIX, ''],
                ['PUT', credentialsPrefixFor(identityId), credential.name],
                ['PUT', CODES_PREFIX, await sha256Hex(code)],
                ['PUT', SIGN_UP_LINKS_PATH, claims.jti],
                ['PUT', '/identities/', identityId],
                ['PUT', identityPrefixFor(identityId), PII_DOCUMENT_NAME],
                ['PUT', ORGANIZATIONS_PATH, organizationId],
                ['PUT', MEMBERSHIPS_PATH, seat],
                ['PUT', membershipProfilePathOf(seat), PII_DOCUMENT_NAME],
                ['PUT', defaultOrganizationPrefix(identityId), ''],
            ].sort(),
        );
        assertEquals(
            [...new Set(rows.map((row) => row.requester))],
            [identityId],
        );
        const seated = await headBodyOf(MEMBERSHIPS_PATH, seat);
        assertEquals(
            [seated['type'], seated['state']], ['admin', 'accepted'],
        );
        assertStrictEquals(
            (await headBodyOf(
                identityPrefixFor(identityId), PII_DOCUMENT_NAME,
            ))['name'],
            SIGNER,
        );
        const granted = await quietly(async () => door.handle(
            db, codeGrant(code, PKCE_VERIFIER),
        ));
        assertStrictEquals(granted.status, 200);
        await granted.body?.cancel();
        assertEquals(
            decodeAccessToken(
                authParamOf(granted, 'access_token'),
            ).organizations,
            [organizationId],
        );
    });

    // What two redemptions for one address leave when the
    // paused one holds the hold and the racing one waits on
    // it: the paused one's 200; the racing one's 401, its
    // `reason` logged, nothing stored; and one person holding
    // the address, with one password and one organization.
    const assertOneAccount = async (
        email: string,
        raced: {
            readonly result: RacedUnderPause;
            readonly lines: unknown[][];
        },
        racingOperation: string,
        reason: string,
        invitee: Id | undefined,
    ): Promise<void> => {
        const { pausedResponse, racingResponse } = raced.result;
        assertEquals(
            [pausedResponse.status, racingResponse.status],
            [200, 401],
        );
        await pausedResponse.body?.cancel();
        assertEquals(
            await racingResponse.json(), { error: 'invalid_grant' },
        );
        assertEquals(
            refusalsIn(raced.lines),
            ['invalid sign-up link: ' + reason],
        );
        assertEquals(await rowsOf(racingOperation), []);
        const holders = await holdersOf(email);
        assertStrictEquals(holders.length, 1, 'holders: ' + holders);
        const holder = holders[0]!;
        if (invitee !== undefined) assertStrictEquals(holder, invitee);
        assertStrictEquals(await credentialCount(holder), 1);
        assertStrictEquals(
            (await organizationsMadeBy(holder)).length, 1,
        );
        assert(
            raced.result.blocked,
            'the racing redemption did not wait on the paused one',
        );
    };

    // Two links for one address, each redeemed on a
    // connection of its own: the first pauses after its
    // statement, holding the hold, and the second runs until
    // it waits on it. For a free address only the hold, and
    // the read again under it, keep one account: neither
    // statement names a row the other does. An unclaimed
    // person's identity PII genesis orders them as well.
    for (const standing of STANDINGS) {
        Deno.test('two links for one address redeemed at once: one'
            + ' account' + (standing === 'free' ? '' : ' (unclaimed)'),
        async () => {
            const email = freshAddress();
            const invitee = await standingAt(standing, email);
            const door = mailHandler(alwaysSent);
            const first = await signUpLinkFor(email);
            const second = await signUpLinkFor(email);
            const racingOperation = generateIdentifier();
            const raced = await logged(() => racedUnderHolder(
                async (paused) => door.handle(paused, await signUpWith(
                    first, SIGN_UP_PASSPHRASE, generateIdentifier(),
                )),
                async () => door.handle(db, await signUpWith(
                    second, 'another passphrase', racingOperation,
                )),
            ));
            await assertOneAccount(
                email, raced, racingOperation, 'has-account', invitee,
            );
        });
    }

    // One link, redeemed twice at once. The loser reads its
    // link used: the hold orders them, and the used mark is a
    // genesis both statements name, so where they meet in
    // flight the second settles as stale, never a 500.
    for (const standing of STANDINGS) {
        Deno.test('one link redeemed twice at once: one account'
            + (standing === 'free' ? '' : ' (unclaimed)'),
        async () => {
            const email = freshAddress();
            const invitee = await standingAt(standing, email);
            const door = mailHandler(alwaysSent);
            const token = await signUpLinkFor(email);
            const racingOperation = generateIdentifier();
            const raced = await logged(() => racedUnderHolder(
                async (paused) => door.handle(paused, await signUpWith(
                    token, SIGN_UP_PASSPHRASE, generateIdentifier(),
                )),
                async () => door.handle(db, await signUpWith(
                    token, 'another passphrase', racingOperation,
                )),
            ));
            await assertOneAccount(
                email, raced, racingOperation, 'used', invitee,
            );
        });
    }

    // A sign-up and an invitation of its free address, each on
    // a connection of its own, the first paused after its
    // statement holding the hold. Whichever lands second reads
    // the other's person under the hold: the invitation seats
    // the person the sign-up made; the sign-up completes the
    // person the invitation made. One identity either way.
    Deno.test('a sign-up and an invitation of its address: one'
        + ' identity, both answered, the sign-up first',
    async () => {
        const email = freshAddress();
        const door = mailHandler(alwaysSent);
        const token = await signUpLinkFor(email);
        const { result: raced } = await logged(() => racedUnderHolder(
            async (paused) => door.handle(paused, await signUpWith(
                token, SIGN_UP_PASSPHRASE, generateIdentifier(),
            )),
            async () => door.handle(
                db, await invitationTo(ORGANIZATION, email),
            ),
        ));
        await door.mail.supervisor.settled();
        assertEquals(
            [raced.pausedResponse.status, raced.racingResponse.status],
            [200, 201],
        );
        // The sign-up mails nothing. The invitation finds a
        // person with a password, so it mails them a notice to
        // sign in, never a set-password link.
        const [notice, ...unsent] = door.sender.messages;
        assert(notice !== undefined, 'the invitation mailed nothing');
        assertEquals(unsent, []);
        assertStrictEquals(notice.to, email);
        assert(
            !notice.text.includes(LINK_START),
            'the notice carries a set-password link',
        );
        assert(notice.text.includes(MAIL_TEST_ORIGIN + '/auth/'));
        await raced.pausedResponse.body?.cancel();
        const { identity_id: seated } =
            await raced.racingResponse.json() as { identity_id: Id };
        assertEquals(await holdersOf(email), [seated]);
        assertStrictEquals(
            (await headBodyOf(
                identityPrefixFor(seated), PII_DOCUMENT_NAME,
            ))['name'],
            SIGNER,
        );
        assertStrictEquals(await credentialCount(seated), 1);
        assertStrictEquals(
            (await organizationsMadeBy(seated)).length, 1,
        );
        assertStrictEquals(
            (await headBodyOf(
                MEMBERSHIPS_PATH, membershipNameOf(ORGANIZATION, seated),
            ))['state'],
            'pending',
        );
        assert(raced.blocked, 'the invitation did not wait on the hold');
    });

    Deno.test('a sign-up and an invitation of its address: one'
        + ' identity, both answered, the invitation first',
    async () => {
        const email = freshAddress();
        const door = mailHandler(alwaysSent);
        const token = await signUpLinkFor(email);
        const signUpOperation = generateIdentifier();
        const { result: raced } = await logged(() => racedUnderHolder(
            async (paused) => door.handle(
                paused, await invitationTo(ORGANIZATION, email),
            ),
            async () => door.handle(db, await signUpWith(
                token, SIGN_UP_PASSPHRASE, signUpOperation,
            )),
        ));
        await door.mail.supervisor.settled();
        assertEquals(
            [raced.pausedResponse.status, raced.racingResponse.status],
            [201, 200],
        );
        // The invitation mailed the person it made a
        // set-password link; the sign-up mails nothing.
        const [invitation, ...unsent] = door.sender.messages;
        assert(invitation !== undefined, 'the invitation mailed nothing');
        assertEquals(unsent, []);
        assertStrictEquals(invitation.to, email);
        const ticket = tokenOf(invitation);
        await raced.racingResponse.body?.cancel();
        const { identity_id: invitee } =
            await raced.pausedResponse.json() as { identity_id: Id };
        assertEquals(await holdersOf(email), [invitee]);
        assertStrictEquals(
            (await headBodyOf(
                identityPrefixFor(invitee), PII_DOCUMENT_NAME,
            ))['name'],
            SIGNER,
        );
        assertStrictEquals(await credentialCount(invitee), 1);
        assertStrictEquals(
            (await organizationsMadeBy(invitee)).length, 1,
        );
        const rows = await rowsOf(signUpOperation);
        assertStrictEquals(rows.length, 9);
        assert(!rows.some((row) => row.path === '/identities/'));
        assertStrictEquals(
            (await headBodyOf(
                MEMBERSHIPS_PATH,
                membershipNameOf(ORGANIZATION, invitee),
            ))['state'],
            'pending',
        );
        assert(raced.blocked, 'the sign-up did not wait on the hold');
        // The link the invitation mailed now meets a password
        // that landed after it: refused, and it sets none.
        const { result: redeemed, lines } = await logged(async () =>
            door.handle(
                db, await namingRedemption(ticket, TICKET_PASSPHRASE),
            ));
        assertStrictEquals(redeemed.status, 401);
        assertEquals(await redeemed.json(), { error: 'invalid_grant' });
        assertEquals(
            refusalsIn(lines), ['invalid ticket: superseded'],
        );
        assertStrictEquals(await credentialCount(invitee), 1);
    });

    // What a sign-up and a set-password link of one person
    // with no identity PII leave: one 200, one 401, one
    // password, and an organization only where the sign-up
    // won. The winner's password signs in.
    const assertOnePassword = async (
        email: string,
        identityId: Id,
        signUpAnswer: Response,
        setAnswer: Response,
    ): Promise<void> => {
        assertEquals(
            [signUpAnswer.status, setAnswer.status].sort(), [200, 401],
        );
        await signUpAnswer.body?.cancel();
        await setAnswer.body?.cancel();
        assertEquals(await holdersOf(email), [identityId]);
        assertStrictEquals(await credentialCount(identityId), 1);
        const signedUp = signUpAnswer.status === 200;
        assertStrictEquals(
            (await organizationsMadeBy(identityId)).length,
            signedUp ? 1 : 0,
        );
        const door = mailHandler(alwaysSent);
        const answers = await quietly(async () => [
            await door.handle(db, await signIn(
                email, signedUp ? SIGN_UP_PASSPHRASE : TICKET_PASSPHRASE,
            )),
            await door.handle(db, await signIn(
                email, signedUp ? TICKET_PASSPHRASE : SIGN_UP_PASSPHRASE,
            )),
        ]);
        assertEquals(answers.map((answer) => answer.status), [200, 401]);
        await Promise.all(answers.map((answer) => answer.body?.cancel()));
    };

    // Both write the person's identity PII genesis and take
    // the hold. The sign-up pauses after its statement,
    // holding the hold; the set-password waits on it, then
    // reads again under it, finds the same person, and its
    // genesis goes stale; its next verdict reads the sign-up's
    // password and refuses it.
    Deno.test('a sign-up and a set-password link for one person:'
        + ' one password, the sign-up first', async () => {
        const email = freshAddress();
        const { identityId, ticket } = await invited(email);
        const door = mailHandler(alwaysSent);
        const token = await signUpLinkFor(email);
        const { result: raced } = await logged(() => racedUnderHolder(
            async (paused) => door.handle(paused, await signUpWith(
                token, SIGN_UP_PASSPHRASE, generateIdentifier(),
            )),
            async () => door.handle(
                db, await namingRedemption(ticket, TICKET_PASSPHRASE),
            ),
        ));
        assertStrictEquals(raced.pausedResponse.status, 200);
        await assertOnePassword(
            email, identityId,
            raced.pausedResponse, raced.racingResponse,
        );
        assert(
            raced.blocked,
            'the set-password did not wait on the sign-up',
        );
    });

    // The set-password lands whole between the sign-up's read
    // and its transaction; the sign-up's identity PII genesis
    // then meets the one the set-password landed, and goes
    // stale.
    Deno.test('a sign-up and a set-password link for one person:'
        + ' one password, the set-password first', async () => {
        const email = freshAddress();
        const { identityId, ticket } = await invited(email);
        const door = mailHandler(alwaysSent);
        const token = await signUpLinkFor(email);
        let set: Response | undefined;
        const raced = pausedBeforeTransaction(db, async () => {
            set = await door.handle(
                db, await namingRedemption(ticket, TICKET_PASSPHRASE),
            );
        });
        const { result: up, lines } = await logged(async () =>
            door.handle(raced, await signUpWith(
                token, SIGN_UP_PASSPHRASE, generateIdentifier(),
            )));
        assert(set !== undefined);
        assertStrictEquals(set.status, 200);
        assertEquals(
            refusalsIn(lines), ['invalid sign-up link: has-account'],
        );
        await assertOnePassword(email, identityId, up, set);
    });

    // The read under the hold sees a holder who committed
    // while this redemption waited only if it takes a
    // snapshot of its own after the wait: READ COMMITTED.
    // Under REPEATABLE READ the snapshot is the hold's own
    // statement's, taken before the wait. The same connection,
    // right after the hold, says which level it runs at, and
    // that a transaction is open there: the hold's FOR UPDATE
    // gave it a transaction id, which a statement run on its
    // own would have given back at its end. `send` runs on an
    // adapter over that connection.
    const holdLevelsDuring = async (
        send: (db: DbAdapter) => Promise<Response>,
    ): Promise<{ status: number; levels: string[]; open: boolean[] }> => {
        const levels: string[] = [];
        const open: boolean[] = [];
        const observed = connectPostgres(
            urlWithSearchPath(apiUrl, schema),
        );
        const watched = onceAfter(
            observed, IDENTITY_CREATION_HOLD_SQL, async (tx) => {
                const [level] = await tx.query<{
                    transaction_isolation: string;
                }>`SHOW transaction_isolation`;
                assert(level !== undefined);
                levels.push(level.transaction_isolation);
                const [held] = await tx.query<{ open: boolean }>`
                    SELECT pg_current_xact_id_if_assigned() IS NOT NULL
                        AS open
                `;
                assert(held !== undefined);
                open.push(held.open);
            },
        );
        try {
            const answer = await quietly(() => send(
                new BackedDbAdapter(
                    new PostgresBackend(watched), async () => {},
                ),
            ));
            await answer.body?.cancel();
            return { status: answer.status, levels, open };
        } finally {
            await observed.end();
        }
    };

    Deno.test('a redemption holds the hold in a read committed'
        + ' transaction', async () => {
        const door = mailHandler(alwaysSent);
        const held = await holdLevelsDuring(async (watched) =>
            door.handle(watched, await signUpWith(
                await signUpLinkFor(freshAddress()),
                SIGN_UP_PASSPHRASE, generateIdentifier(),
            )));
        assertEquals(held, {
            status: 200, levels: ['read committed'], open: [true],
        });
    });

    Deno.test('a first password holds the hold in a read committed'
        + ' transaction', async () => {
        const door = mailHandler(alwaysSent);
        const { ticket } = await unwrittenWithLink(freshAddress());
        const held = await holdLevelsDuring(async (watched) =>
            door.handle(
                watched,
                await namingRedemption(ticket, TICKET_PASSPHRASE),
            ));
        assertEquals(held, {
            status: 200, levels: ['read committed'], open: [true],
        });
    });

    // Between a first password's verdict and its hold, the
    // seat's address is removed and a stranger signs up at it,
    // both committed. The redemption then takes the hold and
    // reads the holder again in a statement of its own, after
    // the stranger's commit: it finds the stranger, lands
    // nothing, and its next verdict finds no address.
    Deno.test('a first password whose address is freed and signed up'
        + ' at before its hold is refused, and one identity holds it',
    async () => {
        const email = freshAddress();
        const { identityId: invitee, ticket } =
            await unwrittenWithLink(email);
        await landMembership(
            db, ORGANIZATION, invitee, 'revoked', 'member', AT,
        );
        const door = mailHandler(alwaysSent);
        const signUpOperation = generateIdentifier();
        let signedUp: Response | undefined;
        const raced = pausedBeforeTransaction(db, async () => {
            await landMemberPiiRemoval(db, ORGANIZATION, invitee);
            signedUp = await door.handle(db, await signUpWith(
                await signUpLinkFor(email),
                SIGN_UP_PASSPHRASE, signUpOperation,
            ));
        });
        const { result: redeemed, lines } = await logged(async () =>
            door.handle(
                raced, await namingRedemption(ticket, TICKET_PASSPHRASE),
            ));
        assert(signedUp !== undefined);
        assertStrictEquals(signedUp.status, 200);
        await signedUp.body?.cancel();
        assertStrictEquals(redeemed.status, 401);
        assertEquals(await redeemed.json(), { error: 'invalid_grant' });
        assertEquals(refusalsIn(lines), ['invalid ticket: no-address']);
        const stranger = (await rowsOf(signUpOperation)).find(
            (row) => row.path === '/identities/',
        );
        assert(stranger !== undefined, 'the sign-up made no person');
        assertEquals(await holdersOf(email), [stranger.name]);
        assertStrictEquals(await credentialCount(invitee), 0);
        const signIns = await quietly(async () => door.handle(
            db, await signIn(email, SIGN_UP_PASSPHRASE),
        ));
        assertStrictEquals(signIns.status, 200);
        await signIns.body?.cancel();
    });

    // The person's second link lands whole between the first's
    // verdict and its hold. Under the first's hold, after its
    // read again found the person by the identity PII the
    // second landed and before its statement, the person's
    // removal of that PII commits on another connection: no
    // removal takes the hold. The first's genesis is stale over
    // the tombstone, so it lands nothing, and its next verdict
    // reads the second's password.
    Deno.test('a first password whose identity PII is removed between'
        + ' its hold\'s read and its statement is refused',
    async () => {
        const { identityId, ticket } =
            await unwrittenWithLink(freshAddress());
        const second = await ticketLandedFor(identityId);
        const door = mailHandler(alwaysSent);
        let set: Response | undefined;
        let removal: MessagePair | undefined;
        let removed: string | undefined;
        const raced = pausedBeforeTransaction(
            new BackedDbAdapter(
                pausedBeforeHeldStatement(backend, async () => {
                    assert(removal !== undefined);
                    removed = (await runWrite(
                        db, attemptFor([removal]), [removal],
                    )).outcome;
                }),
                async () => {},
            ),
            async () => {
                set = await door.handle(db, await namingRedemption(
                    second, TICKET_PASSPHRASE,
                ));
                const head = await db.messagePairs.getHeadPair(
                    identityPrefixFor(identityId), PII_DOCUMENT_NAME,
                );
                assert(head !== null);
                removal = await identityPiiRemovalOf(identityId, head.id);
            },
        );
        const operationId = generateIdentifier();
        const { result: redeemed, lines } = await logged(async () =>
            door.handle(raced, await authorizing(
                { method: 'set-password', name: TICKET_HOLDER },
                ticket, 'the first passphrase', operationId,
            )));
        assert(set !== undefined);
        assertStrictEquals(set.status, 200);
        await set.body?.cancel();
        assertStrictEquals(removed, 'land');
        assertStrictEquals(redeemed.status, 401);
        assertEquals(await redeemed.json(), { error: 'invalid_grant' });
        assertEquals(refusalsIn(lines), ['invalid ticket: superseded']);
        assertEquals(await rowsOf(operationId), []);
        assert(removal !== undefined);
        const head = await db.messagePairs.getHeadPair(
            identityPrefixFor(identityId), PII_DOCUMENT_NAME,
        );
        assertEquals([head?.id, head?.method], [removal.id, 'DELETE']);
        assertStrictEquals(await credentialCount(identityId), 1);
    });

    // A redemption's client bounds every statement it runs,
    // the wait on the hold among them. This one's runs a half
    // second at most, the paused holder far longer.
    const WAITER_STATEMENT_TIMEOUT_MS = 500;

    // The hold is one row for the whole ledger, so a
    // redemption for any address waits on it. A wait past
    // the statement timeout ends the waiter's transaction:
    // it answers, stores nothing, and its link redeems later.
    // The one statement of the waiter's that fails is the
    // hold: a slow read before it would end the same way, and
    // say nothing of the hold.
    Deno.test('a redemption that waits on the hold past its'
        + ' statement timeout is 504, stores nothing, and its link'
        + ' still redeems', async () => {
        const door = mailHandler(alwaysSent);
        const holderLink = await signUpLinkFor(freshAddress());
        const waiterEmail = freshAddress();
        const waiterLink = await signUpLinkFor(waiterEmail);
        const waiterOperation = generateIdentifier();
        const holderSql = clientNamed(PAUSED_HOLDER);
        const seam = pausedAfterHeldStatement(
            new PostgresBackend(holderSql),
        );
        const waiterSql = connectPostgres(
            urlWithSearchPath(apiUrl, schema),
            { statementTimeoutMs: WAITER_STATEMENT_TIMEOUT_MS },
        );
        const failed: string[] = [];
        try {
            const { result } = await logged(async () => {
                const holding = door.handle(
                    new BackedDbAdapter(seam.backend, async () => {}),
                    await signUpWith(
                        holderLink, SIGN_UP_PASSPHRASE,
                        generateIdentifier(),
                    ),
                );
                const early = await Promise.race([
                    seam.paused.then(() => undefined), holding,
                ]);
                if (early !== undefined) {
                    throw new Error(
                        'the holder answered ' + early.status
                        + ' before its pause',
                    );
                }
                const waited = await door.handle(
                    new BackedDbAdapter(
                        new PostgresBackend(
                            failuresKept(waiterSql, failed),
                        ),
                        async () => {},
                    ),
                    await signUpWith(
                        waiterLink, SIGN_UP_PASSPHRASE, waiterOperation,
                    ),
                );
                seam.release();
                return { held: await holding, waited };
            });
            assertStrictEquals(result.held.status, 200);
            await result.held.body?.cancel();
            assertStrictEquals(result.waited.status, 504);
            assertEquals(
                await result.waited.json(), { error: 'gateway timeout' },
            );
            assertEquals(failed, [IDENTITY_CREATION_HOLD_SQL]);
            assertEquals(await rowsOf(waiterOperation), []);
            assertEquals(await holdersOf(waiterEmail), []);
            const again = await quietly(async () => door.handle(
                db, await signUpWith(
                    waiterLink, SIGN_UP_PASSPHRASE, generateIdentifier(),
                ),
            ));
            assertStrictEquals(again.status, 200);
            await again.body?.cancel();
            assertStrictEquals((await holdersOf(waiterEmail)).length, 1);
        } finally {
            seam.release();
            await holderSql.end();
            await waiterSql.end();
        }
    });

    // ---- the write budget, against Postgres ----

    // A bell no test here subscribes: the hub asks it only
    // when a stream opens.
    const UNHEARD_BELL: Bell = {
        subscribeBell: () => Promise.reject(new BellUnavailable()),
    };

    // A served adapter over `client`, this file's pool unless
    // named, as boot composes one: each request it serves
    // counts what it writes against budgets of the adapter's
    // own, so its first request is the first write of the day
    // for everyone.
    const servedOverPool = (client: SqlClient = sql) =>
        servedDbAdapter(
            new PostgresBackend(client), async () => {},
            TEST_NOTIFICATION_LIMITS, UNHEARD_BELL,
        );

    // The status of `request`, the first write of the day:
    // the budget reads the requester's kind, a service's
    // seat, and the organization's first row as fa_api, on
    // the pool when the statement runs alone and on the
    // transaction's own connection when it runs in one. A
    // read on the pool while the transaction is open would
    // need a second connection for one request, and a full
    // pool would wait on itself.
    const firstOfTheDay = async (request: Request): Promise<number> => {
        const beside: string[] = [];
        const served = servedOverPool(besideTransactions(sql, beside));
        const door = mailHandler(alwaysSent);
        try {
            const answer = await quietly(
                () => door.handle(served, request),
            );
            await answer.body?.cancel();
            assertEquals(beside, [], 'a read left its transaction');
            return answer.status;
        } finally {
            served.notifications.release();
        }
    };

    // A padded idea's body: a person's day of writes, 32 MiB,
    // is spent by the 18th, each keeping it twice. The most
    // padded ideas a pin sends before it gives up on a
    // refusal is twice that.
    const PADDED = 'x'.repeat(1_000_000);
    const SPENDING_TRIES = 40;

    Deno.test('fa_api reads what a budget needs, in and out of a'
        + ' transaction', async () => {
        const person = generateIdentifier();
        await seedPersonIdentity(db, person, {
            name: 'Budgeted', email: freshAddress(), phone: '', bio: '',
        });
        await seedSeat(db, ORGANIZATION, person, 'member');
        const service = generateIdentifier();
        await seedServiceIdentity(db, service);
        await seedSeat(db, ORGANIZATION, service, 'member');
        for (const identityId of [person, service]) {
            const token = await organizationToken(
                identityId, ORGANIZATION,
            );
            // An idea's statement runs alone; a flow's, in the
            // transaction that holds the organization.
            assertStrictEquals(await firstOfTheDay(req(
                'PUT', IDEA_PREFIX + generateIdentifier(), token,
                ideaDocument('Budgeted'),
            )), 201);
            assertStrictEquals(await firstOfTheDay(req(
                'POST', FLOW_PREFIX, token,
                flowCreate(generateIdentifier()),
            )), 201);
        }
        // A sign-up: a person whose identity is not yet
        // written, in the transaction that holds the hold.
        const email = freshAddress();
        assertStrictEquals(await firstOfTheDay(await signUpWith(
            await signUpLinkFor(email), SIGN_UP_PASSPHRASE,
            generateIdentifier(),
        )), 200);
        // The organization it made, young, at its first
        // write after its birth.
        const [signer] = await holdersOf(email);
        assert(signer !== undefined);
        const [young] = await organizationsMadeBy(signer);
        assert(young !== undefined);
        assertStrictEquals(await firstOfTheDay(req(
            'PUT',
            '/organizations/' + young + '/ideas/' + generateIdentifier(),
            await organizationToken(signer, young),
            ideaDocument('Young'),
        )), 201);
        // And the count is kept: on one adapter the person spends
        // their day with padded ideas, each alone, and their next
        // write, a flow's, in its transaction, is refused.
        const served = servedOverPool();
        try {
            const token = await organizationToken(person, ORGANIZATION);
            const padded = {
                ...ideaDocument('Spent'), problem_statement: PADDED,
            };
            const spent = await quietly(async () => {
                for (let sent = 0; sent < SPENDING_TRIES; sent++) {
                    const answer = await handleRequest(served, req(
                        'PUT', IDEA_PREFIX + generateIdentifier(),
                        token, padded,
                    ));
                    if (answer.status !== 201) return answer;
                    await answer.body?.cancel();
                }
                throw new Error(
                    String(SPENDING_TRIES) + ' padded ideas all landed',
                );
            });
            assertStrictEquals(spent.status, 429);
            await spent.body?.cancel();
            const refused = await quietly(() => handleRequest(
                served, req(
                    'POST', FLOW_PREFIX, token,
                    flowCreate(generateIdentifier()),
                ),
            ));
            assertStrictEquals(refused.status, 429);
            assertEquals(
                await refused.json(), { error: WRITE_BUDGET_SPENT },
            );
        } finally {
            served.notifications.release();
        }
    });

    // More stale attempts of a padded idea than the small
    // budget's bytes take were each kept.
    const STALE_ATTEMPTS = 20;

    // Each stale attempt reserves its whole statement against
    // the person's own count, then lands nothing and gives it
    // back. Were it kept, the count would be spent well
    // before the last attempt, which would answer 429.
    Deno.test('a stale attempt on the served adapter gives back'
        + ' what it reserved', async () => {
        const person = generateIdentifier();
        await seedPersonIdentity(db, person, {
            name: 'Stale', email: freshAddress(), phone: '', bio: '',
        });
        await seedSeat(db, ORGANIZATION, person, 'member');
        const token = await organizationToken(person, ORGANIZATION);
        const served = servedOverPool();
        try {
            const ideaPath = IDEA_PREFIX + generateIdentifier();
            const created = await handleRequest(served, req(
                'PUT', ideaPath, token, ideaDocument('First'),
            ));
            assertStrictEquals(created.status, 201);
            await created.body?.cancel();
            const firstTag = created.headers.get('ETag');
            assert(firstTag !== null);
            const updated = await handleRequest(served, req(
                'PUT', ideaPath, token, ideaDocument('Second'),
                { 'if-match': firstTag },
            ));
            assertStrictEquals(updated.status, 200);
            await updated.body?.cancel();
            const padded = {
                ...ideaDocument('Stale'), problem_statement: PADDED,
            };
            for (let attempt = 0; attempt < STALE_ATTEMPTS; attempt++) {
                const stale = await handleRequest(served, req(
                    'PUT', ideaPath, token, padded,
                    { 'if-match': firstTag }, generateIdentifier(),
                ));
                assertStrictEquals(
                    stale.status, 412, 'attempt ' + String(attempt),
                );
                await stale.body?.cancel();
            }
            const landed = await handleRequest(served, req(
                'PUT', IDEA_PREFIX + generateIdentifier(), token, padded,
            ));
            assertStrictEquals(landed.status, 201);
            await landed.body?.cancel();
        } finally {
            served.notifications.release();
        }
    });
}
