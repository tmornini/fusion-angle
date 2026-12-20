import { assertEquals } from '@std/assert';
import { routes } from '../api/routes.ts';
import {
    IDENTITY_MEMBER_PII_ROUTE_PATTERN,
    ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
    PROFILE_ROUTE_PATTERN,
} from '../api/message-pair.ts';
import { CHAT_MESSAGE_PATTERNS } from '../api/family-registry.ts';
import { routePatternOf } from '../api/route-surface.ts';
import { membershipNameOf, parsedMembershipName } from
    '../shared/membership-name.ts';
import {
    HTTP_CREATED,
    HTTP_FORBIDDEN,
    HTTP_GONE,
    HTTP_NOT_FOUND,
    HTTP_OK,
    HTTP_SERVICE_UNAVAILABLE,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';
import {
    openReplayStage,
    type RecordedResponse,
    type ReplayRequest,
    type ReplayStage,
} from '../web-app/app/api-documentation-replay.ts';
import {
    castOf,
    type Endpoint,
    endpointsOf,
    planOf,
    type PlannedReplay,
    sendPlan,
} from '../web-app/app/api-documentation-story.ts';
import {
    answersFor,
    GENERIC_ANSWERS,
    type Provocation,
    PROVOCATION_CODES,
    provoke,
} from '../web-app/app/api-documentation-answers.ts';

// A failure names a status and an error document's `error`,
// never a header or a successful body, so never a bearer,
// a code, or a token.

const PROVOCATIONS: readonly Provocation[] = [
    'no-bearer',
    'foreign-path',
    'unknown-id',
    'stale-if-match',
    'no-precondition',
    'malformed',
    'wrong-media-type',
];
// RFC 9110 §15.5: the client error class is 4xx and up.
const ERROR_FROM = 400;
// RFC 9110 §15.6: the server error class is 5xx. A
// provocation or a variant is a client's request, so a fault
// it causes is the server's, never an answer a list may
// hold.
const SERVER_ERROR_FROM = 500;
// RFC 9110 §15.3: the successful class is 2xx.
const SUCCESSFUL_FROM = 200;
const SUCCESSFUL_BELOW = 300;
// A well-formed id nothing writes, where a PUT creates.
const FRESH_ID = 'FreshDocument00000000A';
// '/api/<segments>': a route segment's index in the target
// split on '/'.
const TARGET_OFFSET = 2;
// A route's path owner is its second segment.
const OWNER_INDEX = 1;
const IF_MATCH = 'if-match';
const IF_NONE_MATCH = 'if-none-match';
const ANY_REPRESENTATION = '*';
const ETAG = 'etag';
const MEMBERSHIP_ID = ':membership-id';
// The PUTs that may create whose only parameter is their
// owner: no fresh id stands beside the story's identities,
// whose own PII and default organization the seed wrote.
const UNVARIED_CREATES: readonly string[] = [
    'put/identities/id/default-organization',
    'put/identities/id/pii',
];

function asSent(request: ReplayRequest): ReplayRequest {
    return request;
}

// The error a refusal names, as the gate words it.
function errorOf(response: RecordedResponse): string {
    if (response.status < ERROR_FROM) return '';
    let document: unknown;
    try {
        document = JSON.parse(response.body);
    } catch {
        return '(not JSON)';
    }
    if (
        typeof document !== 'object' || document === null
        || !('error' in document)
        || typeof document.error !== 'string'
    ) {
        return '(names no error)';
    }
    return document.error;
}

// The status, and a refusal's error.
function answerOf(response: RecordedResponse): string {
    const error = errorOf(response);
    return error === ''
        ? String(response.status)
        : response.status + ' ' + error;
}

// Each code a provocation stands for, and the one provocation
// that stands for it.
function provocationOf(code: number): Provocation | undefined {
    return PROVOCATIONS.find(
        (provocation) => PROVOCATION_CODES[provocation] === code,
    );
}

function withoutPreconditions(request: ReplayRequest): ReplayRequest {
    return {
        ...request,
        headers: request.headers.filter(
            ([name]) => name !== IF_MATCH && name !== IF_NONE_MATCH,
        ),
    };
}

function withHeader(
    request: ReplayRequest,
    name: string,
    value: string,
): ReplayRequest {
    return { ...request, headers: [...request.headers, [name, value]] };
}

function successful(
    response: RecordedResponse,
    what: string,
): RecordedResponse {
    if (
        response.status < SUCCESSFUL_FROM
        || response.status >= SUCCESSFUL_BELOW
    ) {
        throw new Error(what + ' answered ' + answerOf(response));
    }
    return response;
}

// A seat's own documents: a fresh membership id names no
// seat, so a PUT there answers 404.
const SEAT_DOCUMENT_PATTERNS: ReadonlySet<string> = new Set([
    PROFILE_ROUTE_PATTERN,
    ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
    IDENTITY_MEMBER_PII_ROUTE_PATTERN,
]);

// The sample at a fresh id under If-None-Match: *, which a
// write that may create answers 201; undefined where the
// only parameter is the owner. A seat's document keeps the
// story's own membership: its setup deletes the story's
// document first, on the same copy, so the PUT creates it
// again.
async function createdAtFreshId(
    stage: ReplayStage,
    endpoint: Endpoint,
    plan: PlannedReplay,
): Promise<RecordedResponse | undefined> {
    const at = endpoint.row.segments.findLastIndex(
        (segment) => segment.startsWith(':'),
    );
    if (at <= OWNER_INDEX) return undefined;
    const membership = endpoint.row.segments[at] === MEMBERSHIP_ID;
    const seatDocument = SEAT_DOCUMENT_PATTERNS.has(
        routePatternOf(endpoint.row),
    );
    const exchange = await sendPlan(
        stage,
        {
            ...plan,
            setup: seatDocument
                ? [...plan.setup, {
                    ...withoutPreconditions(plan.request),
                    method: 'DELETE',
                    body: '',
                }]
                : plan.setup,
            latch: { kind: 'unlatched' },
        },
        (request) => {
            const segments = request.target.split('/');
            const held = segments[at + TARGET_OFFSET];
            if (held === undefined) {
                throw new Error(endpoint.hash + ' has no id to'
                    + ' freshen');
            }
            if (!seatDocument) {
                segments[at + TARGET_OFFSET] = membership
                    ? membershipOf(held, FRESH_ID)
                    : FRESH_ID;
            }
            return withHeader(
                withoutPreconditions({
                    ...request,
                    target: segments.join('/'),
                }),
                IF_NONE_MATCH, ANY_REPRESENTATION,
            );
        },
    );
    return exchange.response;
}

// The organization's half kept, the identity's given.
function membershipOf(held: string, identityId: string): string {
    const name = parsedMembershipName(held);
    if (name === undefined) {
        throw new Error('not a membership name: ' + held);
    }
    return membershipNameOf(name.organizationId, identityId);
}

// The sample sent twice on one copy: its create, then the
// same body under the If-Match the create answered, which a
// PUT that may create answers 200.
async function replacedAfterCreate(
    stage: ReplayStage,
    endpoint: Endpoint,
    plan: PlannedReplay,
): Promise<RecordedResponse> {
    if (plan.latch.kind !== 'unlatched') {
        throw new Error(endpoint.hash + ': a creating sample is'
            + ' unlatched');
    }
    const on = stage.copy();
    for (const request of plan.setup) {
        successful(
            (await stage.send(on, request)).response,
            endpoint.hash + ' setup',
        );
    }
    const created = successful(
        (await stage.send(on, plan.request)).response,
        endpoint.hash + ' create',
    );
    const etag = created.headers.find(([name]) => name === ETAG);
    if (etag === undefined) {
        throw new Error(endpoint.hash + ': a create names no etag');
    }
    return (await stage.send(on, withHeader(
        withoutPreconditions(plan.request), IF_MATCH, etag[1],
    ))).response;
}

// The 410 line a GET of `pattern` states.
function goneLineOf(pattern: string): string | undefined {
    const endpoint = endpointsOf(routes).find((candidate) =>
        candidate.verb === 'get'
        && routePatternOf(candidate.row) === pattern
    );
    if (endpoint === undefined) {
        throw new Error('no GET at ' + pattern);
    }
    return answersFor(endpoint, HTTP_OK)
        .find((rule) => rule.code === HTTP_GONE)?.line;
}

// The line the `verb` endpoint at `pattern` gives `code`.
function answerLineOf(
    pattern: string,
    verb: 'put' | 'delete',
    code: number,
): string | undefined {
    const endpoint = endpointsOf(routes).find((candidate) =>
        candidate.verb === verb
        && routePatternOf(candidate.row) === pattern
    );
    if (endpoint === undefined) {
        throw new Error('no ' + verb + ' at ' + pattern);
    }
    return answersFor(endpoint, undefined)
        .find((rule) => rule.code === code)?.line;
}

// The 404 line a GET of `pattern` states.
function notFoundLineOf(pattern: string): string | undefined {
    const endpoint = endpointsOf(routes).find((candidate) =>
        candidate.verb === 'get'
        && routePatternOf(candidate.row) === pattern
    );
    if (endpoint === undefined) {
        throw new Error('no GET at ' + pattern);
    }
    return answersFor(endpoint, HTTP_OK)
        .find((rule) => rule.code === HTTP_NOT_FOUND)?.line;
}

const INVITATION_ORGANIZATION_PATTERN =
    'identities/:id/invitations/:membership-id/organization';
const INVITATION_INVITER_PATTERN =
    'identities/:id/invitations/:membership-id/inviter';
const ORGANIZATION_NOT_FOUND_LINE = 'No pending, unexpired invitation'
    + ' has this id, or the membership names another identity than'
    + " the path's. Use the id of a pending, unexpired invitation"
    + ' the listing returns.';
const INVITER_NOT_FOUND_LINE = 'No pending, unexpired invitation has'
    + ' this id, the membership names another identity than the'
    + " path's, or the inviter holds no member's details in the"
    + ' inviting organization. Use the id of a pending, unexpired'
    + ' invitation the listing returns.';

Deno.test("an invitation's name reads say why they are 404, and the"
+ " inviter's 410", () => {
    assertEquals(
        notFoundLineOf(INVITATION_ORGANIZATION_PATTERN),
        ORGANIZATION_NOT_FOUND_LINE,
    );
    assertEquals(
        notFoundLineOf(INVITATION_INVITER_PATTERN),
        INVITER_NOT_FOUND_LINE,
    );
    assertEquals(
        goneLineOf(INVITATION_INVITER_PATTERN),
        "The inviter's details in the inviting organization were"
            + ' removed.',
    );
});

Deno.test('a 410 names the history only where versions/ serve'
+ ' it', () => {
    assertEquals(
        goneLineOf(PROFILE_ROUTE_PATTERN),
        'The document was deleted. A PUT with If-None-Match: *'
            + ' writes it again.',
    );
    assertEquals(
        goneLineOf('organizations/:id/ideas/:id'),
        'The document was deleted. Its versions/ still list its'
            + ' history.',
    );
});

// What a chat message's 410 line says of a deleted message.
function goneSaysOf(line: string | undefined): {
    readonly neverAgain: boolean;
    readonly writtenAgain: boolean;
} {
    return {
        neverAgain: line?.includes(
            'a deleted message is never written again',
        ) === true,
        writtenAgain: line?.includes('writes it again') === true,
    };
}

Deno.test('a chat 410 never says it is written again', () => {
    for (const pattern of CHAT_MESSAGE_PATTERNS) {
        const told = { neverAgain: true, writtenAgain: false };
        assertEquals(goneSaysOf(goneLineOf(pattern)), told, pattern);
        assertEquals(
            goneSaysOf(answerLineOf(pattern, 'put', HTTP_GONE)),
            told,
            pattern,
        );
    }
});

Deno.test('a chat message lists 403 for another member', () => {
    for (const pattern of CHAT_MESSAGE_PATTERNS) {
        for (const verb of ['put', 'delete'] as const) {
            assertEquals(
                answerLineOf(pattern, verb, HTTP_FORBIDDEN)
                    ?.includes('did not write the message'),
                true,
                verb + ' ' + pattern,
            );
        }
    }
});

Deno.test('every provocation stands for its own code', () => {
    assertEquals(
        Object.keys(PROVOCATION_CODES).sort(),
        [...PROVOCATIONS].sort(),
    );
    assertEquals(
        new Set(Object.values(PROVOCATION_CODES)).size,
        PROVOCATIONS.length,
    );
});

Deno.test("each listed status is the gate's, in both directions",
    async () => {
        const stage = await openReplayStage();
        const cast = await castOf(stage);
        const generic = new Set(
            GENERIC_ANSWERS.map((rule) => rule.code),
        );
        const mismatches: string[] = [];
        const unvaried: string[] = [];
        for (const endpoint of endpointsOf(routes)) {
            const plan = await planOf(endpoint, cast, stage);
            if (plan.kind !== 'replay') continue;
            const { hash } = endpoint;
            const witnessed = (
                await sendPlan(stage, plan, asSent)
            ).response.status;
            const rules = answersFor(endpoint, witnessed);
            const listed = new Set(rules.map((rule) => rule.code));
            if (!listed.has(witnessed)) {
                mismatches.push(
                    hash + ': the sample answers ' + witnessed
                        + ', which is not listed',
                );
            }
            const answered = new Map<Provocation, RecordedResponse>();
            for (const provocation of PROVOCATIONS) {
                const provoked = provoke(plan, provocation, cast);
                if (provoked === undefined) continue;
                if (provoked.kind !== 'replay') {
                    throw new Error(
                        hash + ' ' + provocation + ' plans no replay',
                    );
                }
                const response = (
                    await sendPlan(stage, provoked, asSent)
                ).response;
                answered.set(provocation, response);
                if (response.status >= SERVER_ERROR_FROM) {
                    mismatches.push(
                        hash + ' ' + provocation + ': answered a'
                            + ' server error, '
                            + answerOf(response),
                    );
                } else if (
                    !listed.has(response.status)
                    && !generic.has(response.status)
                ) {
                    mismatches.push(
                        hash + ' ' + provocation + ': expected one of '
                            + [...listed].join(' ') + ', answered '
                            + answerOf(response),
                    );
                }
            }
            for (const rule of rules) {
                if (!rule.provoked) continue;
                const provocation = provocationOf(rule.code);
                if (provocation === undefined) {
                    mismatches.push(
                        hash + ': ' + rule.code
                            + ' is provoked, by no provocation',
                    );
                    continue;
                }
                const response = answered.get(provocation);
                if (response === undefined) {
                    mismatches.push(
                        hash + ' ' + provocation + ': expected '
                            + rule.code + ', which it does not apply'
                            + ' to provoke',
                    );
                    continue;
                }
                if (response.status !== rule.code) {
                    mismatches.push(
                        hash + ' ' + provocation + ': expected '
                            + rule.code + ', answered '
                            + answerOf(response),
                    );
                }
            }
            // A PUT's or a PATCH's other success, by one
            // variant send: a create replaced, or the sample at
            // a fresh id. The answer is listed, and a listed
            // other success is the answer.
            if (endpoint.verb !== 'put' && endpoint.verb !== 'patch') {
                continue;
            }
            const other = witnessed === HTTP_CREATED
                ? HTTP_OK
                : HTTP_CREATED;
            const variant = other === HTTP_OK
                ? 'replaced'
                : 'created at a fresh id';
            const varied = other === HTTP_OK
                ? await replacedAfterCreate(stage, endpoint, plan)
                : await createdAtFreshId(stage, endpoint, plan);
            if (varied === undefined) {
                if (listed.has(other)) unvaried.push(hash);
                continue;
            }
            if (varied.status >= SERVER_ERROR_FROM) {
                mismatches.push(
                    hash + ' ' + variant + ': answered a server'
                        + ' error, ' + answerOf(varied),
                );
            } else if (
                !listed.has(varied.status)
                && !generic.has(varied.status)
            ) {
                mismatches.push(
                    hash + ' ' + variant + ': expected one of '
                        + [...listed].join(' ') + ', answered '
                        + answerOf(varied),
                );
            } else if (
                listed.has(other) && varied.status !== other
            ) {
                mismatches.push(
                    hash + ' ' + variant + ': expected ' + other
                        + ', answered ' + answerOf(varied),
                );
            }
        }
        assertEquals(
            { mismatches, unvaried },
            { mismatches: [], unvaried: [...UNVARIED_CREATES] },
        );
    });

// The stream's room has no sample, so no witnessed status:
// its answers are the stream's own, never a document's.
const STREAM_HASH = 'get/identities/id/notifications';
const STREAM_LINE = 'The event stream: an open frame, then a ring for'
    + ' each write it hears, with a heartbeat between.';
const STREAM_FORBIDDEN_LINE = 'The path names an identity other than'
    + " yours: a stream is its own identity's.";

Deno.test("the stream's room lists its own answers", () => {
    const stream = endpointsOf(routes).find(
        (endpoint) => endpoint.hash === STREAM_HASH,
    );
    if (stream === undefined) throw new Error('no ' + STREAM_HASH);
    const rules = answersFor(stream, undefined);
    const codes = new Set(rules.map((rule) => rule.code));
    assertEquals(
        {
            ok: codes.has(HTTP_OK),
            tooMany: codes.has(HTTP_TOO_MANY_REQUESTS),
            unavailable: codes.has(HTTP_SERVICE_UNAVAILABLE),
            notFound: codes.has(HTTP_NOT_FOUND),
        },
        { ok: true, tooMany: true, unavailable: true, notFound: false },
    );
    assertEquals(
        rules.find((rule) => rule.code === HTTP_OK)?.line,
        STREAM_LINE,
    );
    assertEquals(
        rules.find((rule) => rule.code === HTTP_FORBIDDEN)?.line,
        STREAM_FORBIDDEN_LINE,
    );
});

// The 403 line a request of `verb` at `pattern` states.
function forbiddenLineOf(
    verb: string,
    pattern: string,
): string | undefined {
    const endpoint = endpointsOf(routes).find((candidate) =>
        candidate.verb === verb
        && routePatternOf(candidate.row) === pattern
    );
    if (endpoint === undefined) {
        throw new Error('no ' + verb + ' at ' + pattern);
    }
    return answersFor(endpoint, undefined)
        .find((rule) => rule.code === HTTP_FORBIDDEN)?.line;
}

const CLAIM_PATTERN = 'organizations/:id/work-orders/:id/claim';
const WORK_ORDERS_PATTERN = 'organizations/:id/work-orders/';
const CLAIM_SENTENCE = 'Or the work order is not assigned to you.';
const CREATE_SENTENCE = 'Or the create claims a step not assigned'
    + ' to you.';

Deno.test("the claim's and the create's 403 name the assignment", () => {
    assertEquals(
        forbiddenLineOf('put', CLAIM_PATTERN)?.includes(CLAIM_SENTENCE),
        true,
    );
    assertEquals(
        forbiddenLineOf('post', WORK_ORDERS_PATTERN)
            ?.includes(CREATE_SENTENCE),
        true,
    );
    assertEquals(
        forbiddenLineOf('delete', CLAIM_PATTERN)
            ?.includes(CLAIM_SENTENCE),
        false,
    );
});

// Each of a person's two doors: their member PII and their
// identity PII.
const PERSON_DOORS = [
    IDENTITY_MEMBER_PII_ROUTE_PATTERN, 'identities/:id/pii',
];

Deno.test("the person's door's 403 names the person alone", () => {
    for (const pattern of PERSON_DOORS) {
        for (const verb of ['get', 'put', 'delete']) {
            assertEquals(
                forbiddenLineOf(verb, pattern),
                'The path names an identity other than yours: this'
                    + ' door answers its own person alone. An'
                    + ' organization admin reads and writes a'
                    + ' member\'s member PII on the organization\'s'
                    + ' door.',
                pattern + ' ' + verb,
            );
        }
    }
});
