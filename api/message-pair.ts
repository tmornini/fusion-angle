import type { DbAdapter, VisiblePair } from './db.ts';
import {
    nowUtc, type Id,
} from '../shared/types.ts';
import {
    NEVER_WRITTEN_IDENTIFIER,
    NIL_IDENTIFIER,
    generateIdentifier,
    isIdentifier,
} from '../shared/identifier.ts';
import { pathAndNameOf } from './path-and-name.ts';
import type { PathAndName } from './path-and-name.ts';
import {
    buildRequestModel,
    buildResponseModel,
    storedWire,
    requestMessageHash,
} from './message-form.ts';
import type { FieldLine } from '../shared/http-message/types.ts';
import { contentLengthOfLatin1 } from
    '../shared/http-message/framing.ts';
import { HttpMessage } from '../shared/http-message/http-message.ts';
import {
    parseWire,
    serializeWire,
} from '../shared/http-message/wire-codec.ts';
import {
    mergeSecret,
    secretBytes,
    splitCredentials,
    withoutVerifier,
} from '../shared/http-message/credentials.ts';
import {
    CHAT_MESSAGE_PATTERNS,
    familyRegistration,
    RECORD_TYPES_COLLECTION_PATTERN,
    RECORD_TYPE_DETAIL_PATTERN,
    ATTRIBUTE_DETAIL_PATTERN,
    INSTANCE_DETAIL_PATTERN,
} from './family-registry.ts';
import {
    HTTP_OK, HTTP_CREATED, HTTP_NO_CONTENT,
    HTTP_CONFLICT, HTTP_GONE, HTTP_PRECONDITION_FAILED,
    errorJson,
} from '../shared/http-errors.ts';
import { OPERATION_ID_HEADER } from
    '../shared/message-id-fields.ts';
import {
    EVENT_FOR_NOBODY,
    type NotificationEvent,
} from '../shared/notifications.ts';
import { Octets } from
    '../shared/http-message/octets.ts';
import {
    type Attempt,
    type Head,
    isStaleLatch,
    type Outcome,
    type StatementAnswer,
    type StatementBind,
} from '../shared/ledger-statement.ts';
import {
    SuccessionConflict,
    runLedgerStatement,
} from './ledger-statement.ts';
import { DATE_PLACEHOLDER } from './ledger-root.ts';
import {
    REQUEST_HEADERS,
    requestFieldOf,
} from './request-header-names.ts';
export {
    IF_MATCH_HEADER,
    IF_NONE_MATCH_HEADER,
} from './request-header-names.ts';
import { RESPONSE_HEADERS } from './response-header-names.ts';
import { notifyPayload } from './advisory-lock.ts';
import { sortJsonKeys } from
    '../shared/http-message/canonical.ts';
import { imfFixdate } from '../shared/pair-root.ts';
import {
    placedLines,
    projectedBody,
    responseOfWire,
    servedResponse,
    type Envelope,
    type Reader,
    type Transmission,
} from './served-response.ts';

// Who declared a genesis: the client, by If-None-Match: *,
// or the handler, for a document it names itself. The
// statement judges both the same way. Over a live head the
// refusal says which (409 for the handler's, 412 for the
// client's); over a spent name it is 409 for either.
export type GenesisDeclarer = 'client' | 'handler';

// The shadow-ledger message pair: one `message_pairs` put. Formed
// pre-tx — crypto, hashing, and timers never run
// inside an open transaction (AGENTS.md § Transaction
// bodies await only row ops). Then appended as the LAST
// act of the domain write's own transaction.
export interface MessagePair {
    readonly id: Id;
    // The ARRIVAL stamp: minted at gate entry (the first act
    // of handleRequest) and stored in the requests row's `at`
    // column — the column name stays `at` on BOTH tables
    // (author: "at" is the perfect name); requestAt is
    // in-memory plumbing only. The response row's `at` is NOT
    // carried here — it is minted inside appendMessagePairOnce, as
    // late as a same-tx write permits. Envelope only (S1): body
    // timestamps belong to the message's creator.
    readonly requestAt: string;
    readonly path: string;
    readonly name: string;
    readonly requesterIdentityId: Id;
    readonly requestMessage: string;   // serializeWire
    readonly requestHash: string;
    readonly requestSecrets: Uint8Array;
    readonly responseStatus: number;
    readonly responseMessage: string;
    readonly responseHash: string;
    readonly responseSecrets: Uint8Array;
    readonly method: string;
    readonly operationId: string;
    readonly requestId: string;
    // A document create: it may not land over a live head,
    // so the row latches nil unless neverWritten is set.
    readonly genesis?: GenesisDeclarer;
    // Only beside genesis: the create may not land over a
    // tombstone either, so the row latches never-written.
    readonly neverWritten?: true;
    // The head pair id a handler read; this row latches it
    // and the statement judges the latch.
    readonly latchedHeadMessagePairId?: string;
    // Who this write rings. Every row of its operation
    // carries the same one, so the operation rings once.
    readonly event: NotificationEvent;
}

// The gate's seed for the two /authentication/* grant routes
// (Task 3, C1 discharge): everything WriteMessagePairInput needs
// EXCEPT the requester identity and the response side. Both
// routes are bearerExempt, so the generic pair block never
// forms a WriteMessagePairInput for them (api.ts) — the gate instead
// assembles this seed once, and the grant itself (the only
// place that can resolve the requester identity — a code's
// issuer, a verified token's subject — and the response body)
// completes it into a MessagePair via formAuthMessagePair, pre-tx.
export interface AuthMessagePairSeed {
    readonly requestAt: string;
    readonly headerFields: readonly FieldLine[];
    readonly bodyBytes: Uint8Array;
    readonly method: string;
    readonly pathname: string;
    readonly routePattern: string;
    readonly routeSegments: readonly string[];
    readonly pathSegments: readonly string[];
    readonly operationId: string;
    readonly requestId: string;
}

// The bytes and headers of the request the api was handed.
// The answering row stores these. A synthesized pair does not.
export interface ReceivedRequest {
    readonly target: string;
    readonly headerFields: readonly FieldLine[];
    readonly bodyBytes: Uint8Array;
    readonly requestId: string;
}

export interface WriteMessagePairInput {
    readonly method: string;
    readonly pathname: string;
    readonly routePattern: string;
    readonly routeSegments: readonly string[];
    readonly pathSegments: readonly string[];
    readonly headerFields: readonly FieldLine[];
    readonly body: Record<string, unknown> | undefined;
    readonly requesterIdentityId: Id;
    // Minted at gate entry, before auth/body-parse — as early
    // as the request is observable.
    readonly requestAt: string;
    // The VERIFIED fence organization for organization-owned
    // families; undefined for the global plane. Decides the
    // canonical organization-nested prefix — see
    // canonicalPath.
    readonly organization: Id | undefined;
    // Who this write rings, named by the operation that
    // forms it. Required: a write that rings nobody says so.
    readonly event: NotificationEvent;
    // Present only for the answering row: the body bytes the
    // gate read. A synthesized pair sets emptyRequest instead;
    // only the seed's formers build a request from `body`,
    // and the seed's landing strips it.
    readonly bodyBytes?: Uint8Array;
    readonly responseBody: unknown | undefined;
    // Lines formed onto the response before the split.
    // Absent: the response carries no extra line.
    readonly responseFields?: readonly FieldLine[];
    // Absent: DELETE stores 204 and every other verb
    // stores 201. Auth doors pass 200.
    readonly responseStatus?: number;
    readonly latchedHeadMessagePairId?: string;
    // Required on every formed pair. Public writes supply
    // the hoisted Operation-ID; seed and inner PUTs pass
    // the envelope id here. Never minted for a public write.
    readonly operationId: string;
    // The id the server minted for this request. Missing throws.
    readonly requestId: string;
    readonly genesis?: GenesisDeclarer;
    // The never-written latch; set by the gate for the routes
    // NEVER_WRITTEN_ROUTE_PATTERNS names.
    readonly neverWritten?: true;
    // The stored request is zero bytes. buildRequestModel
    // is not called. Callers that received a request leave
    // this unset.
    readonly emptyRequest?: true;
}

// Fallback for first path segments that are organization-
// nested but not yet registered in family-registry.ts. A
// registered family answers ONLY from its registration — its
// entry here is deleted, never kept as a parallel truth. The
// states/:id document retirement emptied this set; the
// mechanism stays for any future un-registered nested segment.
const ORGANIZATION_NESTED_FIRST_SEGMENTS: ReadonlySet<string> =
    new Set([
    ]);

// The tier rule, exported so gate, seed, and derivations share
// ONE prefix voice. A registered family's organizationNested
// slot decides first; the literal set above is the fallback
// for every not-yet-registered first segment.
export function canonicalPath(
    organization: Id | undefined,
    flatPrefix: string,
): string {
    const first = flatPrefix.split('/')[1] ?? '';
    const registered = familyRegistration(first);
    const nested = registered !== undefined
        ? registered.organizationNested
        : ORGANIZATION_NESTED_FIRST_SEGMENTS
            .has(first);
    if (organization !== undefined && nested) {
        return '/organizations/' + organization
            + flatPrefix;
    }
    return flatPrefix;
}

function headerFieldsWithOperationId(
    fields: readonly FieldLine[],
    operationId: string,
): FieldLine[] {
    if (
        requestFieldOf(fields, REQUEST_HEADERS.operationId)
            !== undefined
    ) {
        return [...fields];
    }
    return [
        ...fields,
        { name: OPERATION_ID_HEADER, value: operationId },
    ];
}

// The stored (path, name) of a write, in ONE place for the
// gate (api.ts's head read, DELETE table, and locks) and the
// former: the route splitter, then the canonical
// organization prefix, then the named overrides — a
// create-shaped collection POST names its created entity
// (createdEntityName), and PII, the membership profile, and
// the member PII each name their singleton. Theirs are the
// three routes whose literal last segment is a document
// name, not an operation (spec 2026-09-15 exact-read folds
// § 3). PII: `path = /identities/<id>/`, `name = pii`, the
// same pathname as its URL. The profile: `path =
// /invitations/<membership-name>/`, `name = profile`,
// beside its membership and under no organization prefix,
// so its URL's `organizations/<id>/` is no part of it. The
// member PII: `path = /invitations/<membership-name>/`,
// `name = pii`, beside the profile and under no
// organization prefix either.
// pathAndNameOf keeps its literal-tail rule — widening it
// would rename every operation (transition, rotation,
// acceptance).
export const PII_ROUTE_PATTERN = 'identities/:id/pii';
export const PII_DOCUMENT_NAME = 'pii';
export const PROFILE_ROUTE_PATTERN =
    'organizations/:id/invitations/:membership-id/profile';
export const PROFILE_DOCUMENT_NAME = 'profile';
export const ORGANIZATION_MEMBER_PII_ROUTE_PATTERN =
    'organizations/:id/invitations/:membership-id/pii';
export const IDENTITY_MEMBER_PII_ROUTE_PATTERN =
    'identities/:id/invitations/:membership-id/pii';
// Both doors to a seat's member PII, one document.
export const MEMBER_PII_ROUTE_PATTERNS: ReadonlySet<string> =
    new Set([
        ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
        IDENTITY_MEMBER_PII_ROUTE_PATTERN,
    ]);
// Where the membership name sits in the path of a seat's own
// document: the profile's and the member PII's.
const SEAT_DOCUMENT_MEMBERSHIP_SEGMENT = 3;

// The name a seat's own document is stored under, by its
// route, or undefined for every other route.
function seatDocumentNameOf(
    routePattern: string,
): string | undefined {
    if (routePattern === PROFILE_ROUTE_PATTERN) {
        return PROFILE_DOCUMENT_NAME;
    }
    if (MEMBER_PII_ROUTE_PATTERNS.has(routePattern)) {
        return PII_DOCUMENT_NAME;
    }
    return undefined;
}

export function membershipProfilePathOf(
    membershipName: string,
): string {
    return canonicalPath(
        undefined, '/invitations/' + membershipName + '/',
    );
}

export function storedPathAndNameOf(input: {
    readonly routePattern: string;
    readonly routeSegments: readonly string[];
    readonly pathSegments: readonly string[];
    readonly organization: Id | undefined;
    readonly body: Record<string, unknown> | undefined;
}): PathAndName {
    if (input.routePattern === PII_ROUTE_PATTERN) {
        return {
            path: canonicalPath(
                input.organization,
                '/' + input.pathSegments.slice(0, -1).join('/')
                    + '/',
            ),
            name: PII_DOCUMENT_NAME,
        };
    }
    const seatDocumentName = seatDocumentNameOf(
        input.routePattern,
    );
    if (seatDocumentName !== undefined) {
        const membershipName = input.pathSegments[
            SEAT_DOCUMENT_MEMBERSHIP_SEGMENT
        ];
        if (membershipName === undefined) {
            throw new Error(
                'a seat document\'s path names no membership',
            );
        }
        return {
            path: membershipProfilePathOf(membershipName),
            name: seatDocumentName,
        };
    }
    const pathAndName = pathAndNameOf(
        input.routeSegments, input.pathSegments,
    );
    const createdId = createdEntityName(
        input.routePattern, input.body,
    );
    return {
        path: canonicalPath(input.organization, pathAndName.path),
        name: createdId ?? pathAndName.name,
    };
}

function receivedRequestWire(
    method: string,
    target: string,
    fields: readonly FieldLine[],
    bodyBytes: Uint8Array,
): string {
    return storedWire({
        startLine: {
            kind: 'request',
            method,
            target,
            version: 'HTTP/1.1',
        },
        fields,
        body: bodyBytes.byteLength > 0
            ? Octets.fromBytes(bodyBytes)
            : undefined,
        trailer: undefined,
    });
}

// The response half of every formed pair: its status, the
// four lines every pair carries, any extra lines, and the
// body. Credential lines are hoisted for its secrets.
function formedResponse(input: {
    readonly status: number,
    readonly etag: Id,
    readonly operationId: string,
    readonly requestId: string,
    readonly fields: readonly FieldLine[],
    readonly body: unknown,
}): {
    readonly message: string,
    readonly hoisted: readonly FieldLine[],
} {
    const split = splitCredentials([
        { name: 'date', value: DATE_PLACEHOLDER },
        {
            name: RESPONSE_HEADERS.etag,
            value: strongEtagOf(input.etag),
        },
        {
            name: RESPONSE_HEADERS.operationId,
            value: input.operationId,
        },
        { name: RESPONSE_HEADERS.requestId, value: input.requestId },
        ...input.fields,
    ]);
    return {
        message: storedWire(buildResponseModel({
            status: input.status,
            fields: split.kept,
            body: input.body,
        })),
        hoisted: split.hoisted,
    };
}

export async function formWriteMessagePair(
    input: WriteMessagePairInput,
): Promise<MessagePair> {
    if (!isIdentifier(input.operationId)) {
        throw new Error(
            'operationId must be a 22-character'
                + ' identifier',
        );
    }
    if (
        input.requestId === undefined
        || input.requestId === ''
    ) {
        throw new Error('requestId is required');
    }
    const id = generateIdentifier();
    const { path, name } = storedPathAndNameOf(input);
    const headerFields = headerFieldsWithOperationId(
        input.headerFields, input.operationId,
    );
    const requestSplit = splitCredentials(headerFields);
    const requestMessage = input.emptyRequest === true
        ? ''
        : input.bodyBytes !== undefined
            ? receivedRequestWire(
                input.method,
                input.pathname,
                requestSplit.kept,
                input.bodyBytes,
            )
            : storedWire(buildRequestModel({
                method: input.method,
                target: input.pathname,
                fields: requestSplit.kept,
                body: input.body,
            }));
    const storedStatus = input.method === 'DELETE'
        ? HTTP_NO_CONTENT
        : (input.responseStatus ?? HTTP_CREATED);
    const response = formedResponse({
        status: storedStatus,
        etag: id,
        operationId: input.operationId,
        requestId: input.requestId,
        fields: input.responseFields === undefined
            ? []
            : input.responseFields,
        body: input.method === 'DELETE'
            ? undefined
            : input.responseBody,
    });
    const responseMessage = response.message;
    return {
        id,
        requestAt: input.requestAt,
        path,
        name,
        requesterIdentityId: input.requesterIdentityId,
        requestMessage,
        requestHash: await requestMessageHash(requestMessage),
        requestSecrets: secretBytes(requestSplit.hoisted),
        responseStatus: storedStatus,
        responseMessage,
        responseHash: await requestMessageHash(responseMessage),
        responseSecrets: secretBytes(response.hoisted),
        method: input.method,
        operationId: input.operationId,
        requestId: input.requestId,
        event: input.event,
        ...(input.genesis !== undefined
            ? { genesis: input.genesis }
            : {}),
        ...(input.neverWritten !== undefined
            ? { neverWritten: input.neverWritten }
            : {}),
        ...(input.latchedHeadMessagePairId !== undefined
            ? { latchedHeadMessagePairId: input.latchedHeadMessagePairId }
            : {}),
    };
}

// Complete an AuthMessagePairSeed into a MessagePair for a grant's own
// response: an operation document (name '', global plane — see
// canonicalPath with organization undefined), never a
// head-read. The two /authentication/* routes are the only
// callers; each grant calls this pre-tx, once its own domain
// read has resolved the requester identity and its response
// body is fully known. Its pair rings nobody: every page
// boot and every refresh forms one, and none changes what a
// page shows.
export async function formAuthMessagePair(
    seed: AuthMessagePairSeed,
    body: Record<string, unknown>,
    requesterIdentityId: Id,
    responseBody: unknown,
    operationId: string,
    requestId: string,
    responseFields?: readonly FieldLine[],
): Promise<MessagePair> {
    return formWriteMessagePair({
        ...seed,
        body,
        requesterIdentityId,
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody,
        operationId,
        requestId,
        responseStatus: HTTP_OK,
        ...(responseFields !== undefined
            ? { responseFields }
            : {}),
    });
}

// The head of a document: its latest PUT or DELETE, or
// null. A DELETE head is a gone document, not a miss.
export async function documentHeadAt(
    db: DbAdapter,
    path: string,
    name: string,
): Promise<{
    readonly id: string;
    readonly method: string;
} | null> {
    return db.messagePairs.getHead(path, name);
}

// A DELETE of a document already removed: 204, no body,
// nothing appended. The gate's table answers it from a
// tombstone head it reads, and a statement whose answering
// row is a matched DELETE answers it from the head it meets,
// so the two are one answer.
export function alreadyRemovedAnswer(operationId: string): Response {
    return new Response(null, {
        status: HTTP_NO_CONTENT,
        headers: { [RESPONSE_HEADERS.operationId]: operationId },
    });
}

// The wire rendering of a stored envelope stamp: IMF-fixdate
// seconds (new Date(at).toUTCString()) — a presentation
// transform; the column keeps microseconds.
export function httpDateOf(at: string): string {
    return new Date(at).toUTCString();
}

// Parse a wire If-Match into the unquoted validator.
// ETag is the message-pair identifier. Anything else —
// 64-hex, `*`, weak, lists, unquoted — yields undefined;
// the caller answers 400.
export function parseIfMatch(
    header: string,
): string | undefined {
    if (
        header.length < 2
        || header[0] !== '"'
        || header[header.length - 1] !== '"'
    ) {
        return undefined;
    }
    const inner = header.slice(1, -1);
    if (!isIdentifier(inner)) {
        return undefined;
    }
    return inner;
}

// A wire If-Match as its strong validators: one or more
// quoted identifiers, comma-separated (RFC 9110 §13.1.1).
// Anything else yields undefined; the gate answers 400.
export function parseEntityTags(
    header: string,
): readonly string[] | undefined {
    const tags: string[] = [];
    for (const part of header.split(',')) {
        const tag = parseIfMatch(part.trim());
        if (tag === undefined) return undefined;
        tags.push(tag);
    }
    return tags;
}

// The strong validators the client's If-Match named, after
// the gate checked their form; none when absent.
export function entityTagsOf(
    pair: MessagePair,
): readonly string[] {
    const raw = rawIfMatchFromMessagePair(pair);
    if (raw === undefined) {
        return [];
    }
    const tags = parseEntityTags(raw);
    if (tags === undefined) {
        throw new Error(
            'the gate admitted a malformed If-Match',
        );
    }
    return tags;
}

export type Latches =
    | { readonly kind: 'latched', readonly heads: readonly Id[] }
    | {
        readonly kind: 'missing',
        readonly documents: readonly number[],
    }
    | { readonly kind: 'extra' };

// Interpretation J: match a class C operation's tags to
// the documents it derives from, parent first.
export function latchesOf(
    tags: readonly string[],
    heads: readonly (Id | null)[],
): Latches {
    if (tags.length > heads.length) {
        return { kind: 'extra' };
    }
    const assigned: (Id | undefined)[] = heads.map(
        (head) => head !== null && tags.includes(head)
            ? head
            : undefined,
    );
    const spare = tags.filter(
        (tag) => !assigned.includes(tag),
    );
    const missing: number[] = [];
    const latched = assigned.map((head, index) => {
        if (head !== undefined) return head;
        const next = spare.shift();
        if (next === undefined) missing.push(index);
        return next;
    });
    if (missing.length > 0) {
        return { kind: 'missing', documents: missing };
    }
    return {
        kind: 'latched',
        heads: latched.filter(
            (head): head is Id => head !== undefined,
        ),
    };
}

// Recover the client's If-Match target from a formed wire
// pair's request message (hoisted into the hash). This is
// the gate-verified latch for the in-tx head re-read —
// never re-derive a live head and treat it as the echo.
export function ifMatchFromMessage(
    message: string,
): string | undefined {
    const model = parseWire(message);
    const raw = requestFieldOf(
        model.fields,
        REQUEST_HEADERS.ifMatch,
    );
    if (raw === undefined) return undefined;
    return parseIfMatch(raw);
}

export function ifMatchFromMessagePair(
    messagePair: MessagePair,
): string | undefined {
    return ifMatchFromMessage(messagePair.requestMessage);
}

// Raw If-Match header value from a formed pair —
// undefined means ABSENT. Callers that must speak the
// 428-vs-400 ladder themselves (transition op) need
// absent distinguished from malformed;
// ifMatchFromMessagePair conflates them.
export function rawIfMatchFromMessagePair(
    messagePair: MessagePair,
): string | undefined {
    const model = parseWire(messagePair.requestMessage);
    return requestFieldOf(
        model.fields,
        REQUEST_HEADERS.ifMatch,
    );
}

// Strong wire ETag: quotes the validator token.
export function strongEtagOf(tag: string): string {
    return '"' + tag + '"';
}

// Attach the strong ETag header; returns the same Response.
export function attachEtag(
    response: Response, tag: string,
): Response {
    response.headers.set(RESPONSE_HEADERS.etag, strongEtagOf(tag));
    return response;
}

export function requestTarget(request: Request): string {
    const url = new URL(request.url);
    return url.pathname + url.search;
}

// Every header the request carries. Names are already
// lower-case, one line per name. set-cookie stays its
// own lines: the Headers iterator would join them.
export function requestHeaderFields(
    request: Request,
): FieldLine[] {
    const fields: FieldLine[] = [];
    request.headers.forEach((value, name) => {
        if (name === 'set-cookie') return;
        fields.push({ name, value });
    });
    const cookies = typeof request.headers.getSetCookie
        === 'function'
        ? request.headers.getSetCookie()
        : [];
    for (const value of cookies) {
        fields.push({ name: 'set-cookie', value });
    }
    return fields;
}

export function responseFromLatin1(
    wire: string,
): Response {
    const model = parseWire(wire);
    if (model.startLine.kind !== 'response') {
        throw new Error(
            'stored response message has no status line',
        );
    }
    const headers = new Headers();
    for (const field of model.fields) {
        headers.append(field.name, field.value);
    }
    const status = model.startLine.status;
    const body = HttpMessage.fromModel(model).body();
    if (!body.exists()) {
        return new Response(null, { status, headers });
    }
    return new Response(body.toText(), {
        status,
        headers,
    });
}

export function responseBodyText(
    message: string,
): string {
    const model = parseWire(message);
    const body = HttpMessage.fromModel(model).body();
    return body.exists() ? body.toText() : '';
}

export function responseRecordOf(
    message: string,
): Record<string, unknown> | undefined {
    const text = responseBodyText(message);
    return text === ''
        ? undefined
        : JSON.parse(text) as Record<string, unknown>;
}

// One statement for the rows of one write. Salts and
// the notify payload are minted here, outside the
// statement. A blind statement runs at most three times
// in all. Postgres ignores `now`.
export type WriteRow = {
    readonly id: string,
    readonly operationId: string,
    readonly path: string,
    readonly name: string,
    readonly requesterIdentityId: string,
    readonly method: string,
    readonly request: Uint8Array,
    readonly requestSalt?: Uint8Array,
    readonly requestSecrets: Uint8Array,
    readonly response: Uint8Array,
    readonly responseSalt?: Uint8Array,
    readonly responseSecrets: Uint8Array,
    readonly ifMatch: string | null,
    readonly event: NotificationEvent,
};

export type WriteAnswer = {
    readonly response: Response,
    readonly outcome: Outcome | 'refused',
    readonly answeredId: string | null,
    readonly bells: readonly string[],
    readonly rows: readonly StatementAnswer[],
};

const answers = new WeakMap<MessagePair, WriteAnswer>();
const ownWires = new WeakMap<MessagePair, Response>();

export function writeAnswerOf(
    pair: MessagePair,
): WriteAnswer | undefined {
    return answers.get(pair);
}

export function ownWireOf(
    pair: MessagePair,
): Response | undefined {
    return ownWires.get(pair);
}

export function attemptFor(
    pairs: readonly MessagePair[],
): Attempt {
    if (pairs.length !== 1) return 'composed';
    const pair = pairs[0]!;
    if (pair.genesis !== undefined) return 'in-order';
    if (pair.latchedHeadMessagePairId !== undefined) {
        return 'in-order';
    }
    if (ifMatchFromMessagePair(pair) !== undefined) {
        return 'in-order';
    }
    return 'blind';
}

// A wired route forms its pair before dispatch; only a
// below-facade caller could arrive without one.
export function requirePair(
    messagePair: MessagePair | undefined,
): MessagePair {
    if (messagePair === undefined) {
        throw new Error('a wired route formed no pair');
    }
    return messagePair;
}

// The statement's own latch judgment, run ahead against a
// head the write's transaction read: true when its lone
// row would answer stale.
export function isStalePairLatch(
    pair: MessagePair,
    head: Pick<Head, 'id' | 'method'> | null,
): boolean {
    return isStaleLatch(ifMatchOf(attemptFor([pair]), pair), head);
}

// The statement's stale answer, given ahead of it: for a
// pair isStalePairLatch judged stale against the head its
// handler read, the response the statement would give, kept
// as the statement keeps it, and nothing runs. A
// never-written latch's answer turns on the head the
// statement states, so only the statement gives it.
export function staleAnswerAhead(pair: MessagePair): WriteAnswer {
    if (pair.neverWritten !== undefined) {
        throw new Error(
            'a never-written latch is the statement\'s to answer',
        );
    }
    const answer: WriteAnswer = {
        response: refusalOfRow(
            pair, bindOf(attemptFor([pair]), pair), null,
        ),
        outcome: 'stale',
        answeredId: null,
        bells: [],
        rows: [],
    };
    answers.set(pair, answer);
    ownWires.set(pair, answer.response);
    return answer;
}

export async function runWrite(
    adapter: DbAdapter,
    attempt: Attempt,
    rows: readonly (WriteRow | MessagePair)[],
    now?: string,
): Promise<WriteAnswer> {
    if (rows.length === 0) {
        throw new Error(
            'ledger statement requires a row',
        );
    }
    // A plain write's family declares no reader.
    const answering: Reader = { sees: 'whole' };
    const binds = rows.map((row) => bindOf(attempt, row));
    const pairs = rows.filter(
        (row): row is MessagePair =>
            'requestMessage' in row,
    );
    const ran = await runStatement(
        adapter, attempt, binds, now,
    );
    if (ran.kind === 'refused') {
        const answer = refusedAnswer(rows, binds, attempt);
        for (const pair of pairs) {
            answers.set(pair, answer);
            ownWires.set(pair, answer.response);
        }
        return answer;
    }
    const answer = answerOf(rows, binds, ran.stated, answering);
    for (const pair of pairs) {
        answers.set(pair, answer);
        ownWires.set(
            pair,
            wireForPair(pair, ran.stated, answer, answering),
        );
    }
    return answer;
}

export type StatementRun =
    | {
        readonly kind: 'stated',
        readonly stated: readonly StatementAnswer[],
    }
    | { readonly kind: 'refused' };

// Runs past a refusal only to learn which row lost.
const NON_BLIND_RUNS = 2;
const BLIND_RUNS = 3;

// A blind statement runs at most three times in all. Any
// other refusal runs it once more with the same
// binds: the re-run classifies against the row that won, so
// the answer can name the row it refused.
export async function runStatement(
    adapter: DbAdapter,
    attempt: Attempt,
    binds: readonly StatementBind[],
    now: string | undefined,
): Promise<StatementRun> {
    let conflicts = 0;
    for (;;) {
        try {
            const stated = await runLedgerStatement(
                adapter, attempt, binds, now,
            );
            return { kind: 'stated', stated };
        } catch (error) {
            if (!(error instanceof SuccessionConflict)) {
                throw error;
            }
            conflicts += 1;
            const again = conflicts < (attempt === 'blind'
                ? BLIND_RUNS
                : NON_BLIND_RUNS);
            if (!again) {
                return { kind: 'refused' };
            }
        }
    }
}

// The refused row names its document and the fact. A
// statement refused twice states no row, so its head is
// unknown (null), and a never-written name refused there is
// a conflict: it cannot know the name is retired. Over a
// stated tombstone the name is retired for good, so a
// create there is Gone (RFC 9110 §15.5.11), whoever
// declared it, not a failed precondition.
export function refusalOfRow(
    row: WriteRow | MessagePair,
    bind: StatementBind,
    stated: StatementAnswer | null,
): Response {
    const document = bind.path + bind.name;
    const neverWritten = bind.ifMatch === NEVER_WRITTEN_IDENTIFIER;
    if (
        neverWritten
        && stated !== null
        && stated.headMethod === 'DELETE'
    ) {
        return errorJson(
            'Document is gone at ' + document, HTTP_GONE,
        );
    }
    if (neverWritten || bind.ifMatch === NIL_IDENTIFIER) {
        const spent = neverWritten && stated === null;
        const handler = 'requestMessage' in row
            && row.genesis === 'handler';
        return errorJson(
            'Document already exists at ' + document,
            spent || handler
                ? HTTP_CONFLICT
                : HTTP_PRECONDITION_FAILED,
        );
    }
    return staleIfMatchRefusal(document);
}

// An If-Match that names no current head of `document`.
export function staleIfMatchRefusal(document: string): Response {
    return errorJson(
        'If-Match does not match the current document at '
            + document,
        HTTP_PRECONDITION_FAILED,
    );
}

function refusedAnswer(
    rows: readonly (WriteRow | MessagePair)[],
    binds: readonly StatementBind[],
    attempt: Attempt,
): WriteAnswer {
    const latched = binds.findIndex(
        (bind) => bind.ifMatch !== null,
    );
    const document = refusalDocument(rows);
    // A statement no row latched names no header: it was
    // contended, as a blind one is after three attempts.
    const response = attempt !== 'blind' && latched >= 0
        ? refusalOfRow(rows[latched]!, binds[latched]!, null)
        : errorJson(
            'Document remained contended at '
                + document.path + document.name,
            HTTP_CONFLICT,
        );
    return {
        response,
        outcome: 'refused',
        answeredId: null,
        bells: [],
        rows: [],
    };
}

export type SiblingCondition =
    | { readonly kind: 'in-order', readonly head: Id }
    | {
        readonly kind: 'genesis',
        readonly declarer: GenesisDeclarer,
    }
    | {
        readonly kind: 'never-written',
        readonly declarer: GenesisDeclarer,
    };

export type ParentSibling = {
    readonly method: 'PUT',
    readonly path: string,
    readonly name: string,
    readonly state: Record<string, unknown>,
    // Lines formed onto the sibling's response before the
    // split, as WriteMessagePairInput.responseFields reads:
    // a credential's verifier rides here, into the
    // sibling's own response secrets. Absent: the response
    // carries no extra line.
    readonly responseFields?: readonly FieldLine[],
    readonly condition: SiblingCondition,
};

// A parent followed by later siblings is skipped when it
// equals its head while they land, so it carries the head
// its handler read: the received pair's etag names that
// head then, since the parent's new pair never lands.
export type ReadCondition = {
    readonly kind: 'in-order',
    readonly head: Id,
    readonly read: VisiblePair,
};

export type ReadParent = Omit<ParentSibling, 'condition'> & {
    readonly condition: ReadCondition,
};

export type StateSibling =
    | ParentSibling
    | {
        readonly method: 'DELETE',
        readonly path: string,
        readonly name: string,
        readonly condition: SiblingCondition,
    };

export type StateAnswerKind =
    | { readonly kind: 'parent' }
    | { readonly kind: 'created', readonly location: string }
    | { readonly kind: 'received' };

// The request, author, stamp, and bell every sibling of one
// write shares.
export type SiblingContext = {
    readonly operationId: string,
    readonly requestId: string,
    readonly requesterIdentityId: Id,
    readonly requestAt: string,
    readonly event: NotificationEvent,
};

export type StateWrite =
    | {
        readonly kind: 'siblings',
        readonly received: MessagePair,
        readonly siblings:
            | readonly [ParentSibling, ...StateSibling[]]
            | readonly [
                ReadParent, StateSibling, ...StateSibling[],
            ],
        readonly reader: Reader,
        readonly answer: StateAnswerKind,
    }
    | {
        readonly kind: 'own',
        readonly received: MessagePair,
        readonly state: Record<string, unknown>,
        readonly reader: Reader,
    }
    | {
        readonly kind: 'events',
        readonly context: SiblingContext,
        readonly siblings: readonly [
            StateSibling, ...StateSibling[],
        ],
    };

// A write formed outside a transaction, so its body awaits
// only the statement (AGENTS.md).
export type FormedStateWrite = {
    readonly write: StateWrite,
    readonly attempt: Attempt,
    readonly rows: readonly (WriteRow | MessagePair)[],
    readonly binds: readonly StatementBind[],
    readonly parentId: Id,
};

// The store sorts JSON keys on write, so state is compared
// in that same canonical form.
export function sameAsHead(
    head: VisiblePair,
    state: Record<string, unknown>,
): boolean {
    return responseBodyText(head.response)
        === JSON.stringify(sortJsonKeys(state));
}

// The one former for class C, D, and E writes (§3). Every
// answer is registered under the received object the gate
// formed, which is the one it reads the answer by.
export async function runStateWrite(
    adapter: DbAdapter,
    write: StateWrite,
): Promise<WriteAnswer> {
    return landStateWrite(adapter, await formStateWrite(write));
}

// Hashes and salts: everything before the statement.
export async function formStateWrite(
    write: StateWrite,
): Promise<FormedStateWrite> {
    if (write.kind === 'own') {
        const pair = await ownPair(write);
        return formedOf(
            write, attemptFor([pair]), [pair], pair.id,
        );
    }
    const siblings: readonly StateSibling[] = write.siblings;
    const pairs = await Promise.all(siblings.map(
        (sibling) => formSiblingPair(
            write.kind === 'events'
                ? write.context
                : write.received,
            sibling,
        ),
    ));
    if (write.kind === 'events') {
        return formedOf(write, 'composed', pairs, pairs[0]!.id);
    }
    const received = write.answer.kind === 'received'
        ? write.received
        : await completedPair(write.received, {
            status: write.answer.kind === 'created'
                || write.siblings[0].condition.kind
                    !== 'in-order'
                ? HTTP_CREATED
                : HTTP_OK,
            etag: receivedEtag(write.siblings[0], pairs[0]!.id),
            fields: write.answer.kind === 'created'
                ? [{
                    name: RESPONSE_HEADERS.location,
                    value: write.answer.location,
                }]
                : [],
            state: write.siblings[0].state,
        });
    return formedOf(
        write,
        'composed',
        [writeRowOf(received), ...pairs],
        pairs[0]!.id,
    );
}

// A parent equal to the head it latches is skipped, so the
// received pair names that head; otherwise the parent's new
// pair. A latch other than the head read is stale.
function receivedEtag(
    parent: ParentSibling | ReadParent,
    formed: Id,
): Id {
    const condition = parent.condition;
    if (
        'read' in condition
        && condition.head === condition.read.id
        && sameAsHead(condition.read, parent.state)
    ) {
        return condition.read.id;
    }
    return formed;
}

// Row ops only: safe inside a transaction's body.
export async function landStateWrite(
    adapter: DbAdapter,
    formed: FormedStateWrite,
): Promise<WriteAnswer> {
    const write = formed.write;
    if (write.kind === 'events') {
        return statedAnswer(adapter, formed, { sees: 'whole' });
    }
    const answer = write.kind === 'own'
        ? await statedAnswer(adapter, formed, write.reader)
        : await siblingsAnswer(adapter, write, formed);
    answers.set(write.received, answer);
    ownWires.set(write.received, answer.response);
    return answer;
}

function formedOf(
    write: StateWrite,
    attempt: Attempt,
    rows: readonly (WriteRow | MessagePair)[],
    parentId: Id,
): FormedStateWrite {
    return {
        write,
        attempt,
        rows,
        binds: rows.map((row) => bindOf(attempt, row)),
        parentId,
    };
}

// A PUT naming the head it replaces is its successor, 200,
// as an in-order parent is below; any other lands a new
// document, 201.
function ownPair(
    write: Extract<StateWrite, { kind: 'own' }>,
): Promise<MessagePair> {
    return completedPair(write.received, {
        status: ifMatchFromMessagePair(write.received)
                === undefined
            ? HTTP_CREATED
            : HTTP_OK,
        etag: write.received.id,
        fields: [],
        state: write.state,
    });
}

async function statedAnswer(
    adapter: DbAdapter,
    formed: FormedStateWrite,
    reader: Reader,
): Promise<WriteAnswer> {
    const ran = await runStatement(
        adapter, formed.attempt, formed.binds, undefined,
    );
    return ran.kind === 'refused'
        ? refusedAnswer(formed.rows, formed.binds, formed.attempt)
        : answerOf(formed.rows, formed.binds, ran.stated, reader);
}

async function siblingsAnswer(
    adapter: DbAdapter,
    write: Extract<StateWrite, { kind: 'siblings' }>,
    formed: FormedStateWrite,
): Promise<WriteAnswer> {
    const { rows, binds } = formed;
    const ran = await runStatement(
        adapter, 'composed', binds, undefined,
    );
    if (ran.kind === 'refused') {
        return refusedAnswer(rows, binds, 'composed');
    }
    const stated = ran.stated;
    const outcome = stated[0]!.outcome;
    if (outcome === 'stale') {
        const at = stated.findIndex(
            (row) => row.rawOutcome === 'stale',
        );
        return {
            response: refusalOfRow(
                rows[at]!, binds[at]!, stated[at]!,
            ),
            outcome,
            answeredId: null,
            bells: [],
            rows: stated,
        };
    }
    const parent = stated[1]!;
    if (outcome === 'matched') {
        // The parent always latches, so it is a document row,
        // and a matched statement matched it too.
        if (parent.rawOutcome !== 'matched') {
            throw new Error(
                'a matched statement did not match its parent',
            );
        }
        return {
            ...parentHeadAnswer(write, parent),
            outcome,
            bells: [],
            rows: stated,
        };
    }
    if (parent.rawOutcome === 'matched') {
        // A received answer's parent is a token genesis, and a
        // declared genesis never matches.
        if (write.answer.kind === 'received') {
            throw new Error(
                'a received answer skipped its parent',
            );
        }
        return {
            ...parentHeadAnswer(write, parent),
            outcome,
            bells: bellsOf(binds, stated),
            rows: stated,
        };
    }
    // A received answer is the received pair's own body, not
    // the parent's state, so no reader projects it.
    const received = stated[0]!;
    const stored = latin1(received.response);
    return {
        response: responseFromLatin1(answerWithSecrets(
            landedWire(
                stored,
                landedEnvelope(received),
                write.answer.kind === 'received'
                    ? { sees: 'whole' }
                    : write.reader,
            ),
            rows[0]!.responseSecrets,
        )),
        outcome,
        answeredId: formed.parentId,
        bells: bellsOf(binds, stated),
        rows: stated,
    };
}

// A skipped parent answers its head, as a no-op does.
function parentHeadAnswer(
    write: Extract<StateWrite, { kind: 'siblings' }>,
    parent: StatementAnswer,
): { response: Response, answeredId: Id } {
    if (parent.headResponse === null || parent.headId === null) {
        throw new Error('a matched parent has no head');
    }
    return {
        response: responseOfWire(servedResponse(
            latin1(parent.headResponse),
            transmissionOf(write.received.requestId),
            headEnvelope(parent),
            write.reader,
        )),
        answeredId: parent.headId,
    };
}

// A sibling is synthesized: nothing was received for it,
// so it stores an empty request (§8). Its state rides the
// response, beside any lines a PUT names.
async function formSiblingPair(
    context: SiblingContext,
    sibling: StateSibling,
): Promise<MessagePair> {
    const id = generateIdentifier();
    const body = sibling.method === 'PUT'
        ? sibling.state
        : undefined;
    const status = sibling.method === 'PUT'
        ? HTTP_CREATED
        : HTTP_NO_CONTENT;
    const requestMessage = '';
    const response = formedResponse({
        status,
        etag: id,
        operationId: context.operationId,
        requestId: context.requestId,
        fields: sibling.method === 'PUT'
            && sibling.responseFields !== undefined
            ? sibling.responseFields
            : [],
        body,
    });
    return {
        id,
        requestAt: context.requestAt,
        path: sibling.path,
        name: sibling.name,
        requesterIdentityId: context.requesterIdentityId,
        requestMessage,
        requestHash: await requestMessageHash(requestMessage),
        requestSecrets: secretBytes([]),
        responseStatus: status,
        responseMessage: response.message,
        responseHash: await requestMessageHash(
            response.message,
        ),
        responseSecrets: secretBytes(response.hoisted),
        method: sibling.method,
        operationId: context.operationId,
        requestId: context.requestId,
        event: context.event,
        ...(sibling.condition.kind === 'in-order'
            ? {
                latchedHeadMessagePairId:
                    sibling.condition.head,
            }
            : { genesis: sibling.condition.declarer }),
        ...(sibling.condition.kind === 'never-written'
            ? { neverWritten: true as const }
            : {}),
    };
}

// The received pair's response, written once after
// formation (Interpretation G): the parent's whole state,
// its etag, and a created document's location.
async function completedPair(
    received: MessagePair,
    input: {
        readonly status: number,
        readonly etag: Id,
        readonly fields: readonly FieldLine[],
        readonly state: Record<string, unknown>,
    },
): Promise<MessagePair> {
    const response = formedResponse({
        status: input.status,
        etag: input.etag,
        operationId: received.operationId,
        requestId: received.requestId,
        fields: input.fields,
        body: input.state,
    });
    return {
        ...received,
        responseStatus: input.status,
        responseMessage: response.message,
        responseHash: await requestMessageHash(
            response.message,
        ),
        responseSecrets: secretBytes(response.hoisted),
    };
}

// The received row judges nothing in a sibling write; its
// siblings do (Interpretation U).
function writeRowOf(pair: MessagePair): WriteRow {
    return {
        id: pair.id,
        operationId: pair.operationId,
        path: pair.path,
        name: pair.name,
        requesterIdentityId: pair.requesterIdentityId,
        method: pair.method,
        request: requestBytes(pair),
        requestSecrets: pair.requestSecrets,
        response: responseBytes(pair),
        responseSecrets: pair.responseSecrets,
        ifMatch: null,
        event: pair.event,
    };
}

// The payload of each row the statement inserted.
function bellsOf(
    binds: readonly StatementBind[],
    stated: readonly StatementAnswer[],
): string[] {
    const bells: string[] = [];
    for (let i = 0; i < stated.length; i++) {
        if (!stated[i]!.inserted) continue;
        bells.push(binds[i]!.notify);
    }
    return bells;
}

// This transmission, for an answer served from a head.
function transmissionOf(requestId: string): Transmission {
    return { date: httpDateOf(nowUtc()), requestId };
}

// A landed write answers the response it formed: its
// status, date, and request-id stay, and the three
// lines from the row are placed before any return.
// Only its body passes through the reader's projection.
function landedWire(
    stored: string,
    envelope: Envelope,
    reader: Reader,
): string {
    const model = parseWire(stored);
    const fields = placedLines(model.fields, [
        {
            name: RESPONSE_HEADERS.lastModified,
            value: imfFixdate(envelope.responseAt),
        },
        {
            name: 'requester-identity-id',
            value: envelope.requesterIdentityId,
        },
        {
            name: 'response-at',
            value: envelope.responseAt,
        },
    ]);
    if (reader.sees === 'whole' || model.body === undefined) {
        return serializeWire({ ...model, fields });
    }
    const text = model.body.toLatin1();
    const body = projectedBody(text, reader);
    if (body === text) {
        return serializeWire({ ...model, fields });
    }
    return serializeWire({
        ...model,
        fields: placedLines(fields, [
            contentLengthOfLatin1(body),
        ]),
        body: Octets.fromLatin1(body),
    });
}

function landedEnvelope(row: StatementAnswer): Envelope {
    return {
        responseAt: row.stamp,
        requesterIdentityId: row.requesterIdentityId,
    };
}

// A matched answer's envelope is its head's. Null here
// means the statement named a head and omitted it.
function headEnvelope(row: StatementAnswer): Envelope {
    if (
        row.headResponseAt === null
        || row.headRequesterIdentityId === null
    ) {
        throw new Error(
            'a matched answer has no head envelope',
        );
    }
    return {
        responseAt: row.headResponseAt,
        requesterIdentityId: row.headRequesterIdentityId,
    };
}

// A formed answer carries its pair's secrets back to the
// wire, except a verifier, which no answer carries (spec
// decision 6), served or not.
function answerWithSecrets(
    message: string,
    secrets: Uint8Array,
): string {
    return mergeSecret(message, withoutVerifier(secrets));
}

function wireForPair(
    pair: MessagePair,
    stated: readonly StatementAnswer[],
    answer: WriteAnswer,
    reader: Reader,
): Response {
    if (answer.outcome !== 'land') return answer.response;
    const row = stated.find((item) => item.id === pair.id);
    if (row === undefined) return answer.response;
    return responseFromLatin1(answerWithSecrets(
        landedWire(
            latin1(row.response),
            landedEnvelope(row),
            reader,
        ),
        pair.responseSecrets,
    ));
}

function refusalDocument(
    rows: readonly (WriteRow | MessagePair)[],
): { path: string, name: string } {
    for (const row of rows) {
        if (row.method === 'PUT' || row.method === 'DELETE') {
            return { path: row.path, name: row.name };
        }
    }
    const first = rows[0]!;
    return { path: first.path, name: first.name };
}

function bindOf(
    attempt: Attempt,
    row: WriteRow | MessagePair,
): StatementBind {
    const request = requestBytes(row);
    const response = responseBytes(row);
    const split = splitDate(response);
    return {
        id: row.id,
        operationId: row.operationId,
        path: row.path,
        name: row.name,
        requesterIdentityId: row.requesterIdentityId,
        method: row.method,
        request,
        requestSalt: saltOf(requestSaltOf(row)),
        requestSecrets: row.requestSecrets,
        responsePrefix: split.prefix,
        responseSuffix: split.suffix,
        responseSalt: saltOf(responseSaltOf(row)),
        responseSecrets: row.responseSecrets,
        ifMatch: ifMatchOf(attempt, row),
        notify: notifyPayload(row.event),
    };
}

function currentRequestId(
    source: WriteRow | MessagePair,
    ownResponse: Uint8Array,
): string {
    if ('requestMessage' in source) {
        return source.requestId;
    }
    const model = parseWire(latin1(ownResponse));
    for (const field of model.fields) {
        if (field.name === RESPONSE_HEADERS.requestId) {
            return field.value;
        }
    }
    return '';
}

function answerOf(
    rows: readonly (WriteRow | MessagePair)[],
    binds: readonly StatementBind[],
    stated: readonly StatementAnswer[],
    reader: Reader,
): WriteAnswer {
    const outcome = stated[0]!.outcome;
    if (outcome === 'stale') {
        const at = stated.findIndex(
            (row) => row.rawOutcome === 'stale',
        );
        return {
            response: refusalOfRow(
                rows[at]!, binds[at]!, stated[at]!,
            ),
            outcome,
            answeredId: null,
            bells: [],
            rows: stated,
        };
    }
    const index = answerIndex(rows, stated, outcome);
    const row = stated[index]!;
    if (outcome === 'matched') {
        if (row.headResponse === null) {
            throw new Error('matched row has no head');
        }
        // A matched DELETE met a document already removed.
        // The row matches a head whose response body is
        // empty, as its own is. Every such head is a
        // tombstone: no route stores a live document
        // with no response body, and one that did would
        // be answered here while its document stood.
        if (row.method === 'DELETE') {
            return {
                response: alreadyRemovedAnswer(
                    rows[index]!.operationId,
                ),
                outcome,
                answeredId: row.headId,
                bells: [],
                rows: stated,
            };
        }
        return {
            response: responseOfWire(servedResponse(
                latin1(row.headResponse),
                transmissionOf(
                    currentRequestId(rows[index]!, row.response),
                ),
                headEnvelope(row),
                reader,
            )),
            outcome,
            answeredId: row.headId,
            bells: [],
            rows: stated,
        };
    }
    return {
        response: responseFromLatin1(answerWithSecrets(
            landedWire(
                latin1(row.response),
                landedEnvelope(row),
                reader,
            ),
            rows[index]!.responseSecrets,
        )),
        outcome,
        answeredId: row.id,
        bells: bellsOf(binds, stated),
        rows: stated,
    };
}

function answerIndex(
    rows: readonly { method: string }[],
    stated: readonly StatementAnswer[],
    outcome: Outcome,
): number {
    if (rows.length === 1) return 0;
    if (outcome === 'matched') {
        for (let i = 0; i < rows.length; i++) {
            const method = rows[i]!.method;
            if (
                (method === 'PUT' || method === 'DELETE')
                && stated[i]!.headResponse !== null
            ) {
                return i;
            }
        }
    }
    for (let i = 0; i < rows.length; i++) {
        const method = rows[i]!.method;
        if (method === 'PUT' || method === 'DELETE') {
            return i;
        }
    }
    return 0;
}

function requestBytes(
    row: WriteRow | MessagePair,
): Uint8Array {
    if ('requestMessage' in row) {
        return Octets.fromLatin1(
            row.requestMessage,
        ).asBytes();
    }
    return row.request;
}

function responseBytes(
    row: WriteRow | MessagePair,
): Uint8Array {
    if (
        'response' in row
        && row.response instanceof Uint8Array
    ) {
        return row.response;
    }
    return Octets.fromLatin1(
        (row as MessagePair).responseMessage,
    ).asBytes();
}

function requestSaltOf(
    row: WriteRow | MessagePair,
): Uint8Array | undefined {
    if ('requestSalt' in row) return row.requestSalt;
    return undefined;
}

function responseSaltOf(
    row: WriteRow | MessagePair,
): Uint8Array | undefined {
    if ('responseSalt' in row) return row.responseSalt;
    return undefined;
}

function saltOf(supplied: Uint8Array | undefined): Uint8Array {
    if (supplied !== undefined) return supplied;
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    return salt;
}

function ifMatchOf(
    attempt: Attempt,
    row: WriteRow | MessagePair,
): string | null {
    if (attempt === 'blind') {
        return null;
    }
    if ('requestMessage' in row) {
        const pair = row;
        // A composed POST carries the client's If-Match
        // for the document the handler latches. That
        // header is not a latch against this row's head.
        if (
            attempt === 'composed'
            && pair.method === 'POST'
        ) {
            return null;
        }
        if (pair.neverWritten !== undefined) {
            return NEVER_WRITTEN_IDENTIFIER;
        }
        if (pair.genesis !== undefined) {
            return NIL_IDENTIFIER;
        }
        if (pair.latchedHeadMessagePairId !== undefined) {
            return pair.latchedHeadMessagePairId;
        }
        // A zero-byte request has no If-Match line.
        if (pair.requestMessage === '') return null;
        return ifMatchFromMessagePair(pair) ?? null;
    }
    if (
        attempt === 'composed'
        && row.method === 'POST'
    ) {
        return null;
    }
    return row.ifMatch;
}

function splitDate(
    message: Uint8Array,
): { prefix: Uint8Array, suffix: Uint8Array } {
    const text = latin1(message);
    const headerEnd = text.indexOf('\r\n\r\n');
    const header = headerEnd < 0
        ? text
        : text.slice(0, headerEnd);
    const mark = '\r\ndate: ';
    const at = header.indexOf(mark);
    if (at < 0 || header.length < at + mark.length + 29) {
        throw new Error('response has no date value');
    }
    const valueAt = at + mark.length;
    return {
        prefix: message.slice(0, valueAt),
        suffix: message.slice(valueAt + 29),
    };
}

function latin1(bytes: Uint8Array): string {
    return Octets.fromBytes(bytes).toLatin1();
}

// The create-document override table: which body field names
// the created entity for create-shaped collection POSTs. A
// registered family answers ONLY from its own
// createBodyIdField — its entry here is deleted. The
// invitations side channel retired its invitationId entry
// when the membership name replaced a client-minted id.
const CREATE_BODY_ID_FIELDS: Record<string, string> = {
    // Nested composed POST: pattern is not a bare family
    // name, so the registry consult never fires — body
    // `id` collapses the operation message pair onto the
    // type's name (same supersession collapse the retired
    // flat POST /records used).
    [RECORD_TYPES_COLLECTION_PATTERN]: 'id',
};

export function createdEntityName(
    routePattern: string,
    body: Record<string, unknown> | undefined,
): string | undefined {
    // A registered family's createBodyIdField serves a bare
    // collection-POST create route whose pattern IS the family
    // name. Ideas registered this slot in Task 1 for its own
    // POST /ideas, which Phase 2 Task 3 (R1) retired — genesis
    // folded into the document-class PUT ideas/:id, whose name
    // pathAndNameOf already derives from the path segment, so
    // this lookup never fires for ideas today. Projects (second
    // family) registers the same inert slot: it has NO bare
    // collection POST at all, so the registry consult here never
    // fires for it either — the route-pattern==family-name
    // coincidence remains unexercised by both registered
    // families. Flows (third family, Phase 4 Task 1) is the
    // first to exercise it: POST flows is a live bare
    // collection-POST create route whose pattern is literally
    // 'flows', so the registry consult now FIRES for real — the
    // coincidence is no longer theoretical. Work-orders (fourth
    // family, Phase 5 Task 1) is the second: POST work-orders is
    // also a live bare collection-POST create route whose
    // pattern is literally 'work-orders', so the coincidence now
    // fires for TWO live routes. Flat POST records retired
    // (Task 23); nested collection POST rides
    // CREATE_BODY_ID_FIELDS above. Identities (twelfth
    // family, Phase 10 Task 4) registers the same inert
    // slot: `identities/` takes no POST, so this lookup never
    // fires for identities.
    // Falls back to the literal table for every not-yet-
    // registered pattern.
    const stripped = routePattern.endsWith('/')
        ? routePattern.slice(0, -1)
        : routePattern;
    const family = stripped.startsWith('organizations/:id/')
        && !stripped.slice('organizations/:id/'.length)
            .includes('/')
        ? stripped.slice('organizations/:id/'.length)
        : stripped;
    const registered = familyRegistration(family);
    const field = registered !== undefined
        ? registered.createBodyIdField
        : CREATE_BODY_ID_FIELDS[routePattern];
    if (field === undefined || body === undefined) {
        return undefined;
    }
    const value = body[field];
    return typeof value === 'string' && value !== ''
        ? value : undefined;
}

// The coverage gate: pairs and wire headers form ONLY for
// wired route patterns. Seeded with the ideas patterns in
// Task 1; every Task 2/3 family commit extends it; the Task 6
// exit test asserts it covers every write route — so no
// intermediate commit ever advertises an ETag it did not
// store.
export const MESSAGE_PAIR_WIRED_ROUTE_PATTERNS: Set<string> = new Set([
    'organizations/:id/ideas/:id',
    'organizations/:id/ideas/:id/conversion',
    'organizations/:id/ideas/:id/submissions/:sid',
    'organizations/:id/projects/:id',
    'organizations/:id/projects/:id/flows/:pfid',
    'organizations/:id/flows/',
    'organizations/:id/flows/:id',
    'organizations/:id/flows/:id/undo',
    // flows/:id/versions[+/:vid] RETIRED (Phase 15 Task 7).
    'organizations/:id/flows/:id/tags/:name',
    'organizations/:id/work-orders/',
    'organizations/:id/work-orders/:id',
    'organizations/:id/work-orders/:id/claim',
    'organizations/:id/work-orders/:id/transition',
    'organizations/:id/work-orders/:id/binding',
    'organizations/:id/flows/:id/work-orders/:woid',
    // Flat records + record-attributes retired (Task 23).
    'organizations/:id/flows/:id/records/:frid',
    'organizations/:id/objectives/',
    'organizations/:id/objectives/:id',
    'organizations/:id/objectives/:id/revisions/:rid',
    'organizations/:id/projects/:id'
        + '/objective-baseline-scores/:sid',
    'organizations/:id/projects/:id'
        + '/objective-actual-scores/:sid',
    'organizations/:id/ai-agents/:id',
    'organizations/:id/services/:id',
    'identities/:id',
    'identities/:id/pii',
    PROFILE_ROUTE_PATTERN,
    ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
    IDENTITY_MEMBER_PII_ROUTE_PATTERN,
    'identities/:id/credentials/:cid',
    'identities/:id/registration',
    'identities/:id/default-organization',
    'identities/:id/tokens/:jti',
    'identities/:id/token-revocations/:rid',
    'identities/:id/tokens/:jti/rotation',
    'identities/:id/tokens/:jti/revocation',
    'organizations/:id',
    'identities/:id/providers/:eid',
    // Nested record-types collection POST (Task 9) + detail
    // PUT/DELETE (Task 3).
    RECORD_TYPES_COLLECTION_PATTERN,
    RECORD_TYPE_DETAIL_PATTERN,
    // Nested attributes detail (Task 7): admin PUT/DELETE.
    ATTRIBUTE_DETAIL_PATTERN,
    // Nested instances detail: PATCH create/update +
    // DELETE. Public PUT is 405 (Task 20).
    INSTANCE_DETAIL_PATTERN,
    // A chat message under each of its six parents.
    ...CHAT_MESSAGE_PATTERNS,
    // states/:id/field-values/:fvid RETIRED from live wire
    // (Phase 15 Task 7); seed still forms pairs at that
    // document via formSeedMessagePair + WRITE_RESPONSE_SPECS.
]);

// The routes whose create is latched never-written: a send
// lands only where nothing was ever written, and a
// tombstone refuses it, so a deleted message never comes
// back.
export const NEVER_WRITTEN_ROUTE_PATTERNS: ReadonlySet<string> =
    new Set(CHAT_MESSAGE_PATTERNS);
