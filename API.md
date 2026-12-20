# API

This file is composition and wire law, not a catalog.
Families, verbs, and rooms live in `routes[]`
(`api/routes.ts`); browse them at `/api-documentation/`.
On disagreement, the table wins. Dispatch is `handleRequest`
(`api/api.ts`). Pair formation is `api/message-pair.ts`.
Each write route's conditional is its entry in
`WRITE_RESPONSE_SPECS` (`api/routes.ts`).

## Dispatch order

`handleRequest` (`api/api.ts`) mints request-id on
every request (`incomingContext`), then `dispatched`:

1. **Framing.** `framingRefusal`. Transfer-Encoding
   is 411 `A request body requires Content-Length`,
   even when Request-ID is present. A non-empty body
   with no Content-Length is that same 411. A
   Content-Length that does not match the body is
   400.
2. **Carried Request-ID.** A carried request-id is
   400 `Request-ID is minted by the server`, with no
   bearer check. That includes an unknown path and
   both doors.
3. **Status.** The path `status` is answered here
   (`systemStatusResponse`, `api/system-status.ts`),
   after both refusals above, so a carried Request-ID
   is still 400. The step reads neither `Operation-ID`
   nor a bearer token, and stores no pair. GET runs
   the adapter's probe once and answers
   `{ "git-sha", "git-subject", "git-committed-at",
   "git-age", "up", "components": { "postgres" },
   "git-history" }`, where `postgres` is `up`, `down`, or
   `timeout`: 200 when it is `up`, 503 when it is not.
   `git-subject` is absent when the commit has no
   acceptable subject; `git-committed-at` (RFC 3339,
   zulu) and `git-age` when it has no commit time.
   `git-age` names the largest unit reached, alone and
   rounded (`3 hours`, `2 weeks`), or `now`.
   `git-history` lists up to ten commits before the
   commit on its first-parent line, newest first, each
   with the same four commit keys, and is absent when
   the commit carries none. The commit is
   the one the handler was built with
   (`requestHandlerFor`). `handleRequest` is the
   handler built with none, and its answer is 500
   `git sha unavailable`, with no probe. Any other
   verb is 405 with `Allow: GET`.
4. **Operation-ID.** Missing is 400 `Operation-ID is
   required`. A present value that is not a
   22-character identifier is 400 `Operation-ID must
   be a 22-character identifier`. No bearer check,
   including an unknown path and both doors. The
   client mints operation-id once per operation, on
   every request, and the server never mints one for
   a request. An operation-id groups the pairs of
   one operation (an instance PATCH and its
   revision). It is not a request-hash replay. A
   resent document PUT whose body equals the head
   matches, stores nothing, and answers 200; a
   resent DELETE stores nothing and answers 204. A
   membership PUT whose transition is not in the
   table is 409. No request hash is replayed.
5. **Match, then the gate.** `matchRoute`, then
   `authenticateRequest` unless the matched pattern
   is in `AUTHENTICATION_ROUTES`.
   `authenticateRequest` answers 401
   `{ error: 'invalid_token' }` even on an unknown
   path (never a route-topology oracle), with
   `WWW-Authenticate: Bearer realm="api"` where no
   bearer was sent and `Bearer realm="api",
   error="invalid_token"` where one was refused, and
   no more (RFC 6750 §3, §3.1;
   `unauthorizedBearerResponse`,
   `api/bearer-challenge.ts`). The scheme matches
   `Bearer` by case (TODO.md files the match RFC
   9110 §11.1 asks for). Then
   unmatched 404, identifier params, `fenceRequest`,
   nested org must equal fenced org (mismatch 403,
   fixed body, no auto-exchange), `authorizeRequest`.
6. **Identity fence.** On a route in
   `PATH_IDENTITY_ONLY_ROUTES` (`api/api.ts`), which holds
   `identities/:id/pii` and
   `identities/:id/invitations/:membership-id/pii`,
   every actor who reaches it, past the organization
   fence (`fenceRequest`) and the role policy or by the
   fence's exemption (a GET of `identities/:id/pii`,
   every verb of the member PII door), who is not the
   path's identity is answered 403 `forbidden: <METHOD>
   <path> answers its own identity alone`, before the
   seat read below, the body's parse, the conditional,
   and the DELETE table; nothing else runs. So a GET,
   PUT, or DELETE of another identity there is that 403
   to every seated caller, an organization admin
   included, whatever the identity holds or whether it
   exists. The role policy runs first: on either route a
   seated caller's HEAD or OPTIONS, which no role holds,
   and their POST, PATCH, or QUERY without the `admin`
   role, the person's own included, are its 403
   `forbidden: <METHOD> <path> requires a role this
   principal lacks` (a HEAD's status alone on the wire),
   and an organization admin's POST,
   PATCH, or QUERY is this 403 on another identity and
   405 on their own once step 7's body parse and a
   QUERY's media type and `q` pass, since neither route
   has a POST, PATCH, or QUERY handler. A caller
   `fenceRequest` refuses, an invitee whose one seat is
   pending among them, reaches the member PII door by
   its exemption and meets no role policy: their HEAD,
   OPTIONS, POST, PATCH, or QUERY there is this 403 on
   another identity's door and, once the same parse
   passes, 405 on their own. The self-only
   refusal comes after the membership-name gate
   (`membershipNameGate`, `api/api.ts`), which answers
   a membership id whose identity half is not the
   path's 404 to every caller who reaches it (Member
   PII). When the matched route's first segment is
   `identities` and the second is `:id`, and the path
   identity is not the actor,
   `membershipOf` must find an accepted seat in the
   claim organization. Null answers 403 and nothing
   else runs. The body is `forbidden: <METHOD> <path>
   names an identity outside this organization`.
   Self stays self: the seat check is skipped.
   Absent, orphan, and foreign are that same 403,
   not 404. Then, for a caller holding the `admin`
   role and a write, an identity with an accepted seat
   in another organization is its own: the write is 403
   `forbidden: <METHOD> <path> names an identity
   seated in another organization, which it alone may
   change`, and nothing else runs, on every route that
   reaches it. Pending, declined, revoked,
   and removed seats do not count. A plain member is
   not asked: its write is refused as it always was,
   with no read of other seats (ARCHITECTURE.md
   `## Tenancy`). `POST identities/` is not this fence:
   the route takes no POST, so it is 405 to an
   organization admin and 403 to a plain member, whom
   the role policy refuses first, and stores nothing.
   `PUT identities/:id` never changes a kind: a body
   naming a kind other than the live head's is 409
   `the kind cannot be changed`, after the conditional
   and before anything lands (`putIdentityDocument`).
   `GET identities/` is the accepted-membership
   roster: it lists co-members of the claim
   organization, AI and service members included.
   It and `GET identities/:id` serve each identity
   as stored, `{ id, kind }`, and tell nothing of its
   identity PII.
7. **Body parse** for PUT/POST/PATCH and a QUERY (after
   its media type), then **the
   conditional** (`preconditionRefusal`): its
   presence and form, per route and verb, with no
   head read. See Conditional classes.
8. **Region B.** Self-only token
   routes (`SELF_ONLY_TOKEN_ROUTES`): the
   token-revocations PUT and the jti rotation and
   revocation POSTs. A member acts on its own token
   chain, an organization admin on a co-member's
   seated in their organization alone. The identity
   fence has already refused every other identity.
   A token-revocations stamp's `at` is the writer's
   clock; the gate counts it no later than its pair
   landed plus `SIGN_OUT_CLOCK_ALLOWANCE_SECONDS`, 5
   (`deriveTokenRevocationsFor`), and its GET serves it
   as written.
   Any other caller is 403 by form, before any read.
9. **Pair plane.** Wired writes form the received
   pair before any transaction
   (`formWriteMessagePair`). A DELETE that is not an
   operation meets the DELETE table first:
   never-written 404 (stores nothing), already-gone
   204 (no append). Then one statement judges every
   row the write forms (Conditional classes says
   how). A stale latch answers 412, even for a
   byte-identical resend.
10. **Handler.** Matched verb with `ctx.base`. A GET
    route either selects heads (`select`,
    `api/head-reads.ts`) and the gate serves them
    through `servedResponse`
    (`api/served-response.ts`), or answers 405. A selector
    runs after the fence and throws a document's miss
    (403 for a foreign owner, 404 otherwise); the gate
    then answers a deleted head 410 and serves a live
    one (`servedSelection`). A stream route answers its
    handler's own response instead: see The
    notification stream. Auth grants intercept into
    `postToken` / `postAuthorize`. Missing verb → 405.
    `authentication/password-tickets/` is the POST
    arm that answers forgot password (`api/api.ts`,
    `api/forgot-password.ts`): any other verb is 405
    with `Allow: POST`, judged right after the route
    match. Framing, a carried `Request-ID`, and
    `Operation-ID` (steps 1, 2, and 4) are judged before
    it; the route is bearer-exempt, so nothing else is. A
    well-formed body is answered 202 `{}` before any
    read, and its work runs after the answer: it lands a
    ticket and mails a set-password link only where the
    address is held by live identity PII, whose person
    has an account, a password credential of any status
    or an accepted seat (`personHasAccount`,
    `api/sign-up-links.ts`), and mails nothing to an
    invited person who holds no identity PII, whose
    address is in their seat's member PII alone, whom the
    invitation's Resend (below) or sign-up serves. The
    link asks no name. A body that
    is not exactly `{ "email": <address> }`, the address
    a mailbox (`shared/mailbox.ts`), is 400. An address
    asked for more than three times in the hour is 429
    (the forgot counter, `api/mail.ts`), and so is a
    client address past the edge's five a minute, a limit
    this door shares with authorize and with the token
    door's `authorization_code` and `client_credentials`
    grants (`server/throttle.ts`).
    `authentication/sign-ups/` is sign-up's POST arm
    beside it (`api/sign-up-request.ts`), judged the same
    way to the same 202 and the same 400. Its 429 is the
    address's three asks in 24 hours
    (`SIGN_UP_MAIL_LIMIT`, `too many requests`), or the
    listener's limits on the client's network and site
    (ARCHITECTURE.md `## KNOWN seams`); its 503 `sign-up is unavailable, try
    again later` is the day's hundred asks for every
    address (`SIGN_UP_TOTAL_MAIL_LIMIT`). Neither carries
    `Retry-After`. Neither the door nor its work writes a
    row.
    The `status` row offers GET for the catalog alone:
    Status answered it, and its `select` never runs.

## Bearer-exempt set

Pointer: `AUTHENTICATION_ROUTES` in `api/request-auth.ts`.
The set is `authentication/token`,
`authentication/authorize`,
`authentication/password-tickets/` (forgot password),
and `authentication/sign-ups/` (sign-up). Nothing
else. An unmatched path is never exempt.
The listener refuses a body over 4 KiB on any path
under `authentication/` with 413 `payload too large`
(`AUTHENTICATION_BODY_MAX_BYTES`,
`server/http-server.ts`) before the API sees it; every
other path's cap is 1 MiB.

`STATUS_ROUTE` (`status`, in the same file) is not a
member. The gate answers it at Status, before the bearer
check, so it takes no token. Outside the set, it is not
throttled and reads no proxy line.

## Wire contract

A landed answer restores the hoisted credential lines
onto the stored response (`mergeSecret`, in
`shared/http-message/credentials.ts`, then
`responseFromLatin1`, in `api/message-pair.ts`), except
a verifier line — an `authentication-info` line
carrying `secret` — which no answer carries.
The statement splices the date into a landed row, and
the status line in those bytes is the status on the
wire. A landed PUT stores 201 when no live PUT head
precedes it and 200 when it succeeds one. A PUT after
a DELETE stores 201. A POST or PATCH through the
former stores 201 when its parent document is a
genesis and 200 when the parent lands in order. The
authentication doors keep OAuth's response and store
200. DELETE stores 204, except the claim release,
which stores 200 with the work order's state. A
landed message carries Date,
ETag (quoted message-pair identifier), Operation-ID,
Request-ID, and three lines from the inserted row:
`last-modified` (that row's `response_at` as an
IMF-fixdate), `response-at` (the same column, RFC-3339
zulu, six fraction digits), and
`requester-identity-id`. A document PUT's ETag is its pair id,
the same value a later GET advertises. A write through
the former answers with its received pair's response:
the parent document's state, projected for the
requester, and an ETag naming the parent's new pair. A
no-op stores nothing, not even the received pair. A
no-op DELETE answers 204 with no body, as the DELETE
table does; any other no-op answers 200 through the
served response: this request's date and request-id,
the head's etag and operation-id, the three lines from
the head's envelope, and the head's body projected for
the requester. A pending invitation sent again is `POST
organizations/:id/invitations/`. It answers 200
and stores nothing. A membership item PUT whose
`state` is `pending` is 409. `putMembership`
rejects `pending` before `membershipTransition`. If-Match is one
strong validator (`"<identifier>"`); an `in-order`
route also takes a comma-separated list of them, one
per document. `*`, weak, unquoted, or 64-hex yield
400, as does a list elsewhere. If-None-Match is `*`
alone.

A read serves what was stored. A document GET answers
its head's stored response with three substitutions,
the lines that describe this transmission: the status
line (200), `date`, and `request-id`. It adds three
lines from the pair's envelope, the lines that
describe the write: `last-modified` and `response-at`
from `response_at` (`last-modified` is an IMF-fixdate,
which stops at the second; `response-at` is RFC-3339
zulu with six fraction digits), and
`requester-identity-id` from `requester_identity_id`.
`etag`, `operation-id`, and `content-type` stay as
stored, and `content-length` counts the body served.
A hoisted credential line is never spliced back. The
body is the stored octets but for one projection, the
only body change (`projectedBody`): an instance keeps
the values whose attributes the reader may read. A
credential's body is `{identity_id, kind, status, at}`
and serves whole: the wire PUT refuses a `secret` key
at the gate, and the server mints every verifier into
the pair's response secrets as an
`authentication-info: secret="<PHC>"` line, which only
`fa_credential_secrets` reads, for sign-in. A
collection GET is `multipart/mixed` of
`application/http; msgtype=response` parts, ordered
`response_at, id`, each the response a document GET of
that head serves, three lines included. The envelope
carries `date` and `request-id` and no `etag`, since
it names no one state. A deleted head is no part of
it, and a collection that selects none answers 204.
The three membership views are that collection:
`identities/:id/invitations/` by `identity_id`,
`organizations/:id/invitations/` by
`organization_id`, and
`organizations/:id/memberships/` by
`organization_id`, each with an optional `?state=`.
`versions/:etag` serves the stored PUT the tag names,
through the same function. `versions/` is
`multipart/mixed` of every PUT pair, oldest first.
A DELETE pair is not a version. A written document's
version list is never 204. A work order's history is
its `organizations/:id/work-orders/:id/versions/`: each
version holds the `events` it recorded, so the list is
the history in chain order; `…/history` is a router 404.

Status ladder:

- **200** — a landed PUT over a live head; a write
  whose parent lands in order; a landed
  authentication door; a document GET of a live head;
  a collection GET that selects a head. Also a no-op
  other than a DELETE's, through the served response:
  this request's date and request-id, the head's etag
  and operation-id, the three lines from the head, the
  head's body projected, and nothing stored. Also a
  version of a live document, and a view or version
  list that selects at least one
- **201** — a genesis: a landed PUT with no live
  head, including a PUT after a DELETE (never a work
  order's or an organization's document PUT, which
  supersede only, nor a chat message's, which a
  tombstone refuses 410); a POST
  create, with `Location`; an instance create
- **204** — DELETE success (landed, or already-gone);
  a collection GET that selects none, including a
  membership view. A version list is not this rung
- **400** — bad JSON / Request-ID / Operation-ID /
  validators; a malformed If-Match or If-None-Match;
  If-None-Match on an `in-order` route; any
  conditional on a `none` route; a malformed
  `:membership-id` (not two identifiers joined by one
  colon); a bad `?state=` or any other query
  parameter on a view
- **403** — among the gate's refusals, a foreign path
  at the organization path fence (`forbidden: path
  organization does not match the token
  organization`) and a caller the route policy refuses
  (`ROUTE_POLICY`, `api/authorization.ts`); Dispatch
  order walks the gate in its order. Among a handler's
  own refusals of what is not the caller's, a
  notification stream not its token's identity's
  (`forbidden: a stream is its own identity's`), and a
  chat message's PUT or DELETE by a member who did not
  write its current text and is no organization admin
  (`forbidden: a message is its writer's or an
  organization admin's`), before any latch is judged
- **404** — authenticated unmatched; DELETE
  never-written; genuine absence, as a GET of a name
  never written; a conditional work-order PUT on a work
  order never created; a conditional organization
  document PUT on a claim organization with no
  document; a conditional membership PUT on a
  membership never written; a tag that names no PUT
  pair at the document; a membership name whose
  identity is not the path's
- **405** — no handler, including DELETE on a
  membership; public instance PUT; GET
  `…/work-orders/:id/claim`
- **409** — domain conflict (a rebind, a live claim by
  another member, a membership transition that is not
  in the table, the last accepted admin, a
  RESTRICT); a handler's genesis over a live document
  (`Document already exists at <path><name>`); a
  never-written latch refused twice with no stated
  head, the same body; a blind PUT that loses three
  times (`Document remained contended at <path><name>`)
- **410** — a GET of a deleted document, answered
  after the fence (`Gone: <table>/<id>`), and the
  same answer on both of its version routes: a DELETE
  head, or a state-`deleted` head in a lifecycle
  family (ideas, projects, objectives, flows, record
  types). Record-type version routes pass lifecycle
  `state`, so a state-deleted record type is 410
  there, the same as a DELETE head. Beside it, a
  retired record instance's PATCH and a create over
  its tombstone (the create's body: `Document is gone
  at <path><name>`); a chat message's PUT over its
  tombstone, a send among them, whoever sends it
  (`Gone: chat_messages/<id>`), or the statement's
  `Document is gone at <path><name>` where the
  tombstone landed after the handler read the head;
  and every chat route under a deleted parent, the
  parent's own `Gone`, but a DELETE the gate's table
  answers first
- **411** — A request body requires Content-Length.
  The same sentence answers a Transfer-Encoding
- **412** — a stale If-Match
  (`If-Match does not match the current document at <path><name>`);
  a client's declared genesis over a live document
  (`Document already exists at <path><name>`); both
  headers sent; more tags than documents the
  operation derives from
- **428** — a `required` or `in-order` route with no
  conditional; a tag missing for a document the
  operation derives from
- **429** — a write whose day is spent (`too much was
  written today, try again tomorrow`, `WRITE_BUDGET_SPENT`,
  `api/write-budget.ts`), with `Retry-After`, the seconds
  to midnight UTC: the organization's count, or the
  requester's own for its writes or its sign-ins, which a
  sign-in, a refresh, and an exchange answer too. Only a
  request's first statement is refused, so nothing of it
  lands (ARCHITECTURE.md `## KNOWN seams`)
- **500** — `GET status` on a handler built with no
  commit (`git sha unavailable`), with no probe; a
  server fault, redacted to `internal error`
- **501** — `method not implemented`, from the listener
  before anything else, on every path: a method the API
  could not read as it arrived, DELETE, GET, HEAD,
  OPTIONS, POST, or PUT not in upper case (a method is
  case-sensitive, RFC 9110 §9.1, and a Fetch `Request`
  would upper-case it), and CONNECT, TRACE, or TRACK in
  any case, which a `Request` cannot carry (RFC 9110
  §15.6.2; `readAsSent`, `server/http-server.ts`)
- **503** — `GET status` when Postgres is not `up`:
  the status document, with `up: false` and
  `postgres` as `down` or `timeout`

409 is the home of domain conflict and of what a
handler declared. 412 refuses what the client
declared: a stale If-Match or a declared genesis.

## QUERY

A search is an RFC 10008 QUERY: the request body is a
JSON object `{"q": "<text>"}`, and the answer is the GET's
own. `handleRequest` (`api/api.ts`) judges the body once
and every route trusts it. A QUERY needs the bearer like
any request outside the exempt set. The URL's query
string means what it means on the route's GET.

| Refusal | When |
|---|---|
| 401 | no bearer, or one that does not verify |
| 400 | no Content-Type (RFC 10008 §2); the body is not a JSON object; `q` absent or not a string; `q` longer than `QUERY_TEXT_MAX_LENGTH` (256) characters; a query string the GET refuses |
| 403 | a foreign path, at the organization path fence, as for a GET; a caller the role policy refuses (`ROUTE_POLICY`, `api/authorization.ts`: a member may QUERY under `/organizations/:id`, an organization admin anywhere) |
| 405 | a route with no `selectMatching` |
| 415 | a Content-Type whose media type is not `application/json` (parameters such as `charset` pass; RFC 9110 §15.5.16) |

The Content-Type, the query string, and the body are
judged before the route is asked for a search, so a
bad `q` on a route that has none answers 400, not 405.

The answer is a 200 multipart/mixed with
`Cache-Control: no-store`, as the GET's is (the HTTP
adapter sets it on every API response that lacks one),
built by `servedSelection` through the GET's own reader,
so a part shows exactly what the GET shows this caller.
The parts come in best-match order. Nothing matching, an
empty query's text included, answers 204 with no body.
Documents the GET would answer Gone are dropped before
matching.

Ranking (`shared/search-match.ts`): every query word
must match. A word matches as a substring of a field
with no edits, or else as a field word within its edit
tolerance (1 edit for a query word of 4 characters or
fewer, 2 for a longer one). A whole-query substring hit
also matches with no edits. Matches with no edits (exact
or prefix, both substrings) rank above any that needed
edits, and fewer total edits rank higher. Equal ranks
keep the GET's order.

| Route | Searched fields |
|---|---|
| `organizations/:id/work-orders/` | id; the flow graph's name; the creating flow's id and name; state; the current node's name and task instructions; the transition's member id and name; the live claim holder's id and name; the bound record type id and instance id; the bound instance's values the caller's roles may read; every uncleared event field value. The organization's own id is not a field |
| `organizations/:id/memberships/` | id, identity id, identity kind, state, type; a person's `pii.name` and `pii.email` as the join serves this caller (a seat that joins no `pii` matches neither, and a plain member's join carries no pending-era address); an AI agent's name, description, skill focus, and model; a service's name and description; a person's profile title and department, read from the profile the join serves |
| `organizations/:id` | ideas, projects, and members, below |

The memberships QUERY takes `?state=accepted|removed`,
accepted by default, exactly as the GET does.

The organization root answers three groups in order:
ideas, then projects, then members. Each group is ranked
alone. An idea matches on id, title, state, and its
submissions' member ids and names, which `memberNamesOf`
(`api/member-names.ts`) reads: a person's is their member
PII's `name`, as the join serves a plain member. A
project matches on id, title, state, progress, and its
bound flow ids. A member is a human seat
(`identity_kind` `person`) in state `accepted`, matched
as on the memberships route: by their member PII's name
and address.
Each part carries `content-location`: an idea's or
project's own document path, and for a member
`/organizations/<org>/invitations/<name>`.

## Conditional classes

A *conditional* is the request header that says which
head a write expects. A document's *head* is its latest
PUT or DELETE pair. `If-Match: "<etag>"` names the head
the client read, so the write is *in order*.
`If-None-Match: *` declares that no live document exists
yet, so the write is a *genesis*. A write with neither is
*blind*. Each write route declares the conditional it
takes (`conditionalOf`, `api/routes.ts`). Classes A
through E are the write shapes the spec audits
(`docs/superpowers/specs/2026-09-25-state-by-put-design.md`
§1):

| Conditional | Takes | Routes |
|---|---|---|
| `optional` | If-Match, If-None-Match: *, or neither; a DELETE's useful one is If-Match (If-None-Match: * passes the gate, but a live head refuses it 412) | class A document PUTs; every DELETE but the release, the membership profile's and the member PII's included |
| `required` | If-Match or If-None-Match: * | class B: the flow, work-order, and organization document PUTs; the organization's AI and service member document PUTs; the instance PATCH; the organization-nest membership item `organizations/:id/invitations/:membership-id`; the membership profile PUT `organizations/:id/invitations/:membership-id/profile`; the member PII PUT on either door, `…/invitations/:membership-id/pii`; the chat message PUTs `…/chat/:message-id` |
| `in-order` | If-Match, one tag per document the operation derives from | class C operations: conversion, undo, claim and release, transition, binding, the identity-nest membership PUTs (accept and decline), and Resend, `organizations/:id/invitations/:membership-id/deliveries/`, whose If-Match names the invitation's head and holds when any tag of its list names it (RFC 9110 §13.1.1) |
| `none` | no conditional | class D POST creates; class E operations: the invitation POST, token rotation and revocation |

The instance PATCH does two writes: If-None-Match: *
declares a create of the id the client minted, and
If-Match an update. Public instance PUT is 405. The
record-type POST is `optional` at the gate because it
also serves two writes: a create takes no If-Match
(400), and an edit, a class C operation on the type,
needs one (428 without it).

**The gate checks presence and form, never value.**
`preconditionRefusal` (`api/api.ts`) runs before any pair
forms and stores nothing. A `required` or `in-order`
route with no conditional is 428 (RFC 6585 §3). A
malformed tag, If-None-Match other than `*`,
If-None-Match on an `in-order` route, and any
conditional on a `none` route are 400. Both headers at
once are 412: with `*` beside a named tag one of them
fails (RFC 9110 §13.2.2).

**The statement judges the value.** A row may carry a
*latch*: the head it must follow. An
If-Match tag is an in-order latch, stale unless it names
the current head. A declared genesis is the *nil latch*:
stale over a live PUT head, and it lands over no head or
a tombstone. The *never-written latch* is stale over
any head, live or tombstone, so a retired name never
comes back. A client's If-None-Match: * carries it on
the instance create and a chat message's send, and on
the organization-nest membership item, whose written
head it is refused over; a handler declares it for the
instance a work-order create lands and for each
password ticket it mints, and for the identity PII a
first password or a sign-up lands for a person who held
none, so a removed identity PII is never written over.
A blind row has no latch; a blind write that loses three
succession races answers 409.

**Refusals say who declared.** A stale in-order latch is
412. A refused genesis is 412 when the client declared
it with If-None-Match: *, and 409 when a handler did,
for a document a POST create names. A never-written
latch over a tombstone is 410 Gone (RFC 9110 §15.5.11).

**The statement rule.** A *statement* is the rows of one
write, judged and stored together: one SQL statement on
Postgres (`api/ledger-statement-sql.ts`), the same
classifier in memory (`shared/ledger-statement.ts`). A
*document
row* is a row that carries a latch. In a write through
the former the received pair never does; its siblings
do. Each row is stale, matched, or land. Only a PUT or
DELETE row can match: its body equals its head's body,
byte for byte. A POST or PATCH row never matches. Then:

1. Any stale row refuses the statement. Nothing is
   stored.
2. Otherwise, if a row matched and no document row
   lands, the write is a no-op: nothing is stored, the
   received pair included. Where the row that answers
   is a DELETE, its document is already gone, and the
   answer is the DELETE table's: 204 with no body.
   Otherwise the answer is 200 with the head.
3. Otherwise the statement lands. Each row whose
   outcome is land is inserted. A matched row is
   skipped and rings no bell.

A statement of blind rows only has no document row, so
it stays all-or-nothing: one matched row stores nothing.

## Compositions worth knowing

Every class C, D, and E write lands through one former,
`runStateWrite` (`api/message-pair.ts`), in one
statement. The *received pair* is the request as it
arrived. The handler reads what it merges onto and
forms each *sibling*: a document the write changes,
with its whole state and its latch. The first sibling
is the *parent*, the document the route hangs off. The
former forms each sibling pair with an empty request
and the state as its response body. It then completes
the received pair's response once: 201 for a genesis
parent and 200 for an in-order one, an ETag naming the
parent's new pair, the parent's state projected for the
requester, and `Location` naming the created id on a
POST create. Every row shares the received pair's
operation-id. A handler that forms several siblings
leaves out any later sibling whose state equals its
head; the parent is never left out, and the statement
skips it when it matches.

An in-order parent followed by later siblings carries
the head its handler read; a POST create's genesis
parent carries none. When the parent equals that head
while a later sibling lands, the parent is skipped:
the answer is 200 with the parent's head, and the
received pair's ETag names that head. The work-order transition, the
record-type edit, and conversion read so.

**POST creates** (class D). Flows, work orders,
objectives, record types, and the memberships
statement.
The handler declares each created document's genesis,
so a resent create answers 409 and stores nothing. The
201 answers the created document's state. A work-order
create carries two births, start and post-start, and
is born unclaimed, or a third, the creator's claim with
state `'claimed'`, which the claim's rule judges at the
post-start step: refused, the create is 403 and stores
nothing, after the body's 400s and the record type's 404
and before the statement's 409 and 410. A work-order
create on a flow that names a record type carries
`instance` (`instance_id`, `record_type_id`) and lands
that empty instance as a third genesis, never-written:
an instance id already written is 409, a deleted one
410, and neither lands the work order. Without
`instance` on such a flow, or with one whose type the
flow does not join, the create is 400. The
memberships statement is three handler-declared
geneses, answers 201 the membership, and Location
the invitation item
`/organizations/<organization-id>/invitations/<organization-id>:<identity-id>`.

**Invitation POST.**
`POST organizations/:id/invitations/` →
`postOrganizationInvitation`
(`api/invitations-domain.ts`). Conditional `none`.
The body is `{ email, at, expiresAt }`, the address
trimmed, lowercased, and judged a mailbox; `expiresAt`
is required and strictly after `at`. Any address may be
invited. The handler reads who holds the address
(`addressHolderOf`, `api/address-holder.ts`): the
identity whose live identity PII holds it, else a person
whose identity PII was never written, whose seats'
member PII hold it. Where none does it mints a new
identity id; it reads the membership head and the
person's credential heads either way. A name never
written, or a declined, revoked, or removed head, lands
`pending` as the handler's genesis or in order on the
head. One statement, in a transaction that first takes
the identity-creation hold (`holdIdentityCreation`;
SCHEMA.md `## The fence`) and reads the address's
holder again: the received POST, at
`/invitations/<name>/` named `pending`; the pending
membership, the parent; the seat's member PII,
pending-era: the typed address and three empty keys, a
genesis where the slot holds no pair, else in order on
its head, a tombstone included, and skipped where it
repeats that head (Member PII, below); for a new
address, `PUT /identities/<id>`
`{ id, kind: 'person' }`, a handler genesis, and no
identity PII: the person's identity PII is their first
password's or their sign-up's; and, where the person
holds no live password, a password ticket that expires
with the invitation or fourteen days after the request,
whichever is earlier (`invitationTicketExpiry`,
`api/password-tickets.ts`); the invitation keeps the
lifetime its client chose. A holder that changed
between the two reads, or a statement that finds the
membership head or the member PII head moved since its
read (stale or refused), lands nothing and the attempt
starts again, so a double submit is served the first
one's invitation, never a 409 or a 412. After the
commit the mail goes: a set-password link where a
ticket rode, which asks a name where the person holds
no identity PII, else a notice with the sign-in link.
Then the delivery event lands, in a second statement
under the POST's operation id (Resend, below, says
where). One email under one organization names one
document, `<organization-id>:<identity-id>`.

| Answer | When |
|---|---|
| 201 | landed: the pending membership, `Location` the invitation item |
| 200 | a pending invitation sent again, a double submit's second among them: its head, served; nothing stored, sent, or counted |
| 400 | a body fault, as above; any conditional |
| 403 | a member token, or a foreign organization path, before any read |
| 409 | an accepted membership here (`no transition from accepted to pending for the admin`, `ALREADY_MEMBER_REFUSAL`, `shared/membership-refusal.ts`, which the client tells apart); three attempts whose holder, membership head, or member PII head moved under them (`the invitation contended; retry`) |
| 429 | the invitation counter, five an hour per organization and address (`INVITATION_MAIL_LIMIT`, `api/mail.ts`), `too many invitations to that address`; or the organization's count, `too many invitation mails from this organization today`: fifty in 24 hours (`ORGANIZATION_MAIL_LIMIT`), or twenty for a young organization, one a sign-up made less than 30 days ago (`YOUNG_ORGANIZATION_MAIL_LIMIT`, `YOUNG_ORGANIZATION_DAYS`), invitations and Resends together. Each is asked once the membership is judged and before any statement: nothing lands, nothing is sent, and no counter counts |
| 503 | the count all young organizations share, a hundred invitation mails in 24 hours (`YOUNG_TOTAL_MAIL_LIMIT`), is spent: `new organizations cannot send invitations right now, try again later`, logged as `young organizations mail cap reached` with the request id and no address |
| 500 | a handler built with no mail; a sender that throws, after the statement landed, with no delivery event |

An address that names no identity is not an error: the
404 it once answered is gone. The 201, the 429, the
invitations views, the delivery event, and Resend's 201
say the same of a new address as of a person with a
password, but for ids and stamps
(`tests/invitation-surfaces.test.ts`). Only a person
already accepted here meets the 409 a new address never
does, which tells only this organization's own roster.
The mock seed lands its one pending invitation through
`postSeedInvitation` (`api/invitations-domain.ts`,
called from `api/mock-data.ts`), the same membership
former without the hold, a ticket, a send, or a
delivery event: the seed has no sender, and an event
for a mail never sent would be false, so that
invitation reads as not delivered.

**Resend.**
`POST organizations/:id/invitations/:membership-id/deliveries/`
→ `postInvitationDelivery` (`api/invitations-domain.ts`),
an organization admin's. Conditional `in-order`. The
body is `{ at }`. It reads the seat's member PII, then
the invitation's head, and judges the seat on the head.
The address it mails is the seat's member PII's, a
pending-era document; it reads no identity PII, so
nothing it answers tells whether the invitee erased
their details. It mints a ticket that expires with
the invitation or fourteen days after the Resend,
whichever is earlier, where the invitee holds no live
password, landed alone before the send so the mailed
link is live, else it sends the notice; the link asks a
name where the invitee holds no password credential of
any status. Earlier tickets
stay valid to their own expiry, and the invitation's
head does not move. The ticket's statement rings nobody.
Then one statement: the received POST, at
`/invitations/<name>/` named `deliveries`, and its
delivery event, the parent the 201 answers, which rings
once.

| Answer | When |
|---|---|
| 201 | sent or not, the event landed: the event's state, `{ at, outcome }`, `Location` the event's id, a relative reference that resolves under the Resend's own target, `/api/organizations/<organization-id>/invitations/<membership-id>/deliveries/<id>`, which no GET serves yet |
| 400 | a body other than `{ at }`; a malformed If-Match; an If-None-Match without one (`requires If-Match`) |
| 403 | a member token; a foreign organization path; a membership name whose organization half is not the path's |
| 404 | no invitation of that name here |
| 409 | the invitation is not pending, or has expired by the request's moment |
| 412 | an If-Match none of whose tags names the invitation's head; If-Match and If-None-Match together, at the gate (`cannot both hold`) |
| 428 | no If-Match |
| 429 | the Resend counter, three an hour per invitation (`RESEND_MAIL_LIMIT`, `api/mail.ts`), `too many resends of that invitation`; or the organization's count, as the invitation POST's. Each is asked after every judgment above: nothing is minted, sent, or landed |
| 503 | the young organizations' shared count, as the invitation POST's |
| 500 | a handler built with no mail; a pending invitation whose member PII is not the pending-era document, the store's fault, before any count; a sender that throws, with any ticket it minted landed and no event |

The 403s come at the gate, before any read of an
identity, and so do the 400s and 428 of the headers and
the 412 of both headers together. The 404 and the 409s
answer before the 412 of a stale If-Match, as RFC 9110
§13.2.1 has a server ignore a precondition then.
A delivery event, the invitation POST's or Resend's,
rests at `/invitations/<membership-name>/deliveries/`
under a name the handler mints, a handler genesis whose
state is `{ at, outcome }`, `at` the request's moment
and `outcome` `sent`, `refused`, or `unreachable`; it
holds no address and no token. A pending row of the
invitations views, and the item GET of a pending
invitation, join the latest as `latest_delivery`.

**Membership statement.**
`POST organizations/:id/memberships/` →
`postOrganizationMembership`. The body carries a
required `kind`: `ai` or `service`. A missing or unknown
kind is 400, `human` among them (`invalid member kind
"human" on MembershipCreate`): a person joins by
invitation alone, and the profile PUT below writes a
profile once the seat is accepted. One statement, three
handler-declared geneses, and the kind picks the last
two:
- ai: the accepted membership, a `service` identity, and
  the `organizations/<organization-id>/ai-agents/<id>`
  document
- service: the accepted membership, a `service`
  identity, and the
  `organizations/<organization-id>/services/<id>`
  document

201 the membership. Location the invitation item. An
accepted invitation lands no profile: that seat has none
until an organization admin writes one. A resend is 409.
A member token is 403. An `ai` or `service` body with
`type: 'admin'` is 400.

**Membership profile.**
`organizations/:id/invitations/:membership-id/profile`:
what one organization says about the person in one seat,
the organization's own document beside the membership.
The body is `{ title, department, strengths }`, all
three required, and a GET serves
it with `id`, the membership name. It is stored at
`('/invitations/<organization-id>:<identity-id>/',
'profile')`, as PII is stored at
`('/identities/<id>/', 'pii')`. The identity document is
`{ kind }` alone, and the gate refuses the three profile
keys on it. GET is 200, 404 for a profile never written,
and 410 after a removal. PUT is `required`:
If-None-Match: * creates and answers 201, If-Match
replaces and answers 200, neither is 428, and a stale or
never-written If-Match is 412. DELETE lands a tombstone
and answers 204; its conditional is `optional`, so a
stale If-Match on a live profile is 412, a profile
already removed is 204 and stores nothing, and a profile
never written is 404. A removed profile is written again
with If-None-Match: *. Any member of the organization
reads it, a former member's included. PUT and DELETE
need the `admin` role, and a member's is 403. A
membership name whose organization half is not the
path's is 403, and so is a foreign path. A PUT needs an
accepted membership on a human seat: a name
never written is 404, a pending, declined, revoked, or
removed membership is 409, and a `service` identity's
seat is 409. A GET and a DELETE need only the profile,
so any member reads a former member's, and an
organization admin removes it. The profile outlives the
membership's removal and the removal of the identity's
PII. Removing it hides its earlier pairs from the
`fa_api` login (SCHEMA.md `## The fence`); `fa_owner`
reads them all.

**Member PII.**
`organizations/:id/invitations/:membership-id/pii`, the
organization's door, and
`identities/:id/invitations/:membership-id/pii`, the
person's: one document, what one organization's members
read of the person in one human seat. It is stored at
`('/invitations/<organization-id>:<identity-id>/',
'pii')`, beside the profile. The body is exactly
`{ name, email, phone, bio }`, with no `id`, and a GET
serves those four keys whole or answers 404 or 410. One
builder forms it at every door (`validateMemberPiiEntity`,
`api/validators.ts`): any other key is 400 `unexpected
key "<key>" for MemberPii`, `email` is normalized and is
`''` or a mailbox (400 `email is not a mailbox
address`), and the other three are trimmed. A write then
judges the name, the phone, and the bio as new text by
their rules (Names, below; `validateMemberPiiWrite`). An
AI or a service seat takes none: its GET is 404, and its
PUT is 409 `member PII is for a human seat; an AI or a
service member has its own document`.

Each door refuses a caller before it reads anything of
the seat or the document, but for the caller's own seats,
which `fenceRequest` reads to resolve a token that names
no organization (step 5). On both, no bearer is 401 and
an id that does not parse is 400 `membership-id must be
two identifiers joined by one colon`. On the
organization's door, in order: a caller with no accepted
seat anywhere is 403 `forbidden: identity has no
organization`; another organization's path is 403, the
fixed body of step 5; a plain member's PUT or DELETE is
403 at the role policy, their own seat's included; and an
id whose organization half is not the path's is 403
`forbidden: invitations/<membership-id> belongs to a
different organization`. On the person's door, in order:
a request the role policy refuses is its 403 (step 6);
an id whose identity half is not the path's is 404
`Not found: <path>`, the person's own request included;
then every caller but the path's identity is step 6's
403, one status and one body for a request whoever sends
it, whatever the document holds, and whatever its
precondition or body. Only then come the body's parse,
the precondition (Conditional classes), a PUT body's
400, the DELETE table, and the handlers. By seat state,
for a human seat, where Own is the person on their own
door:

| Seat | Plain member GET | Organization admin GET | Own GET |
|---|---|---|---|
| pending | 404 | 200 | 200 |
| accepted | 200 | 200 | 200 |
| declined | 404 | 200 | 200 |
| revoked | 404 | 200 | 200 |
| removed | 200 | 200 | 200 |

| Seat | PUT | Organization admin DELETE | Own DELETE |
|---|---|---|---|
| pending | 409 | 409 | 409 |
| accepted | lands | lands | lands |
| declined | 409 | 409 | lands |
| revoked | 409 | 409 | lands |
| removed | 409 | lands | lands |

A PUT is an organization admin's on the organization's
door and the person's on their own, and answers the same
on both; a DELETE answers by its door. A plain member's
GET reads the seat first (`visibleHead`): a seat
`memberships/` does not serve them, pending, declined, or
revoked, is 404 `Not found: invitations/<membership-id>`,
and its document is not read. A document never written
is 404 `Not found: member_pii/<membership-id>`, and a
removed one 410 `Gone: member_pii/<membership-id>`. A
pending-era document, known by its empty name, serves an
organization admin and no other reader of the
organization's door: a plain member's GET that reads one
is answered a pending seat's 404, whatever seat was read
before it. That one judgment, `memberPiiServes`
(`api/membership-gate.ts`), serves the organization's
door, the organization nest's joins (below), and the
inviter read (below).
The person's GET reads the document and nothing of the
seat, in every seat state, pending included, seated
anywhere or nowhere: 200 where it is live, 410 where it
was removed, and 404 where none was written, which is the
answer too for an id that names no seat of theirs. A
former member reads and removes their own and replaces
nothing: on a removed seat their PUT is 409, and their
GET and DELETE are served with no seat anywhere, since
the person's door is fence-exempt. On an accepted seat a
PUT lands in order over a live document, and under
If-None-Match: * over a removal, a member's own included,
so a member's removal does not bind the organization, and
the member may remove again.

A write runs under the organization hold
(`writeMemberPiiUnderHold`, `api/member-pii.ts`). It
reads the seat before any transaction; then, in one
transaction, it takes the seat's organization's hold
(`holdOrganization`, the share a flow write takes), reads
the seat again and, for a PUT, its identity's kind,
judges the seat on that second read, and runs the pair
the gate formed under the request's own precondition. A
seat move lands before the hold or after the commit, so
the seat a write is judged on is the seat it lands on.
A PUT is answered in this order: 404 `Not found:
invitations/<membership-id>` where no seat stands, with
no transaction opened; under the hold, 409 `member PII is
written for an accepted membership; this one is <state>`,
or the AI and service seat's 409; then the statement's
412, for an If-Match that does not name the head or
If-None-Match: * over a live document. It lands as 201
for a create and 200 for a replace, each answering the
four keys stored. A DELETE is answered in this order: the
DELETE table's 404 for a document never written, and 204,
appending nothing, for one already removed; under the
hold, 409 `an organization admin removes the member PII
of an accepted or a removed membership; this one is
<state>` on the organization's door, or `member PII stays
as its invitation wrote it while the membership is
pending` on the person's; then the statement, 204, or 412
for an If-Match that does not name the head, a tombstone
another removal landed after the table's read included,
where the same DELETE with no If-Match answers 204 and
appends nothing. No 410 and no 409 of its own reach a
write: If-None-Match: * carries the nil latch, which lands
over a tombstone, and a blind DELETE that loses three
succession races answers the tree's 409 (Conditional
classes). A write rings the seat's organization, the
seat's identity, and its actor, from either door
(`writeEventFor`, `api/write-events.ts`), as a
membership's writes do; one that stores nothing rings
nobody.

The invitation POST writes the pending-era document,
`{ name: '', email: <typed>, phone: '', bio: '' }`, the
accept replaces it with the member's, and sign-up lands
its founder's (each in its own composition). The accept's
form on the invitations page fills from the person's own
identity PII (`acceptFillOf`, `web-app/invitations/index.ts`);
an accept writes no identity PII, and a PUT or DELETE of
`identities/:id/pii` writes no member PII, so neither
document changes when the other does. The accepted text
is stored in the member PII's own slot and in no other
pair's response
(`tests/api-invitation-accept-pii.test.ts`).

`GET identities/:id/pii` is fence-exempt for its own
identity: a person with no seat reads their own identity
PII, the accept form's fill; another identity's is the
identity fence's self-only 403 of step 6, and their PUT,
DELETE, POST, PATCH, QUERY, HEAD, and OPTIONS there, of
their own identity or another's, are 403 `forbidden:
identity has no organization` (`forbidden: no longer a
member of this organization` where the token's
`organizations` claim does not hold the organization the
fence resolves; a HEAD's answer carries the status alone).
No caller but the person reads, writes,
or removes identity PII; an organization admin removes a
seat's member PII on the organization's door.

**Chats.**
`…/:id/chat/`, `…/:id/chat/:message-id`, and the
message's `versions/` and `versions/:etag`, under each
of six parents: an idea, a project, a flow, an
objective, and a work order
(`organizations/:id/<family>/:id`), and a record
instance (`organizations/:id/record-types/:id/instances/:id`).
One builder makes the four at each (`chatRoutes`,
`api/document-family.ts`; `CHAT_PARENT_PATTERNS`,
`api/family-registry.ts`). A message is a stateless
document at its parent's own path,
`…/<parent-id>/chat/`, named its message id; a
collection read is of one exact path, so the parent's
family never lists it. The body is `{ text, sent_at,
at }`, all three required, and a read serves it with
`id`, the message id. `text` is Markdown source, never
judged as Markdown, and stored as sent, untrimmed. It
holds at most 3,000 code points
(`CHAT_TEXT_MAX_LENGTH`), with at least one visible
character, and no control or format character, line or
paragraph separator, or lone surrogate but a tab, a
line feed, U+200C, and U+200D (`chatTextOf`,
`shared/text-rules.ts`). A refusal is 400 `a chat
message is 1 to 3,000 characters that show something,
with no formatting characters but a tab and a line
feed` (`CHAT_TEXT_REFUSED`). `sent_at` is when the
message was first sent and `at` when this version was
written, each RFC-3339 zulu with six fraction digits,
and the server compares them to nothing. A message is
its current text's writer's: the head's
`requester-identity-id`, which every read serves.
Every route reads its parent before anything of the
chat's, reads and writes alike, but for a DELETE of a
message never written or already deleted, which the
gate's DELETE table meets first and answers (below): a
parent never written, and another organization's id
under the caller's own path, are 404 with the parent's
miss (`Not found: <table>/<id>` for one never written),
and so is an instance whose record type is absent or
deleted; a deleted idea, project, flow, objective, or
instance is 410 with its own `Gone: <table>/<id>`. A
work order has no DELETE, so its chat takes a send at
every node, its Archive node included.
The chat's GET is 200, `multipart/mixed` of the live
messages, or 204 when none is live. A message's GET and
its two version routes are 404 for a message never
written and 410 once it is deleted; a tag that names no
PUT of a live message is 404. Every verb is a member's.
The route policy admits a member's DELETE in the chat
under an idea, a project, a flow, or an objective
(`MEMBER_VERBS`, `api/authorization.ts`), and a
member's DELETE of the document itself stays 403. PUT
is `required`: a send is If-None-Match: * on an id the
client minted and answers 201, an edit is If-Match on
the head and answers 200, a body equal to the head's
stores nothing and answers 200, and neither is 428. A
PUT is answered in this order:

| Order | Answer | When |
|---|---|---|
| 1 | 400 | a malformed `:message-id` |
| 2 | 403 | a foreign path; the route policy |
| 3 | 400 | bad JSON |
| 4 | 412, 400, 428 | the precondition's form: both headers; a malformed one; neither |
| 5 | 400 | the body |
| 6 | 404, 410 | the parent |
| 7 | 410 | a tombstone, whoever sends it and whatever its precondition: `Gone: chat_messages/<id>` |
| 8 | 403 | a live head another wrote, to a caller without the `admin` role: `forbidden: a message is its writer's or an organization admin's` |
| 9 | 429 | the day's writes spent |
| 10 | 412, 409, 410 | the statement: a stale If-Match; a send over a live message, `Document already exists at <path><name>`, storing nothing; a send refused twice with no head stated, the same words; a send over a tombstone landed after step 7, `Document is gone at <path><name>` |
| 11 | 201, 200 | landed: a send; an edit |

Steps 7 and 8 come before every latch, as RFC 9110
§13.2.1 has a server ignore preconditions where the
request without them would fail. DELETE lands a
tombstone and answers 204; its conditional is
`optional`. It meets steps 1, 2, and 4 (none is not
refused), then the gate's DELETE table, which reads the
message's head and not the parent, before any handler:
a message never written is 404 with its own miss,
`Not found: <path><name>`, whatever the parent, absent,
foreign, or deleted, and one already deleted is 204 and
stores nothing, its parent deleted or not. Only a live
message's DELETE reaches the handler, which reads the
parent, 404 or 410; then the 403 of step 8; 429; and
the statement, 412 for a stale If-Match. An
organization admin who edits a member's message writes
its text, and the message reads as theirs from then
on: its first writer is refused like any other member,
and each version keeps its own writer. A send carries
the never-written latch, not a document PUT's nil
latch, which lands over a tombstone, so a late resend
of a deleted message is refused; and step 7 refuses an
If-Match that names the tombstone itself, which no
latch calls stale. A deleted message never comes back,
whoever asks, an organization admin included.

**Organization member documents.**
`organizations/:id/ai-agents/` and
`organizations/:id/services/` hold an AI member's and a
service member's descriptive document, one per
organization: the same id at two organizations is two
documents. GET is a member's; PUT is class B
(`required`) and edits only. An absent id is 404 whatever
conditional the PUT carries, and a PUT with neither
precondition is 428. A foreign AI or service member id
under the caller's own path is 404, never 403. The
global `ai-agents/` routes are gone. The statement
creates the document; the item PUT does not.

**Names.** One rule judges every name a door takes
(`displayNameOf`, `shared/text-rules.ts`): the trimmed
text is 1 to 100 characters (`DISPLAY_NAME_MAX_LENGTH`)
on one line, with at least one visible character and no
control or format character but U+200C and U+200D, and
is stored trimmed. A refusal is 400 with the rule's
words, `a name is 1 to 100 characters on one line, with
no formatting characters` for a person
(`PERSON_NAME_REFUSED`), and the same rule after `an
organization name`, `an AI member name`, or `a service
member name` for the others. The memberships statement
judges the new AI's or service's name. `PUT
organizations/:id`, `PUT identities/:id/pii`, and the AI
and service member PUTs judge a name only where it
differs from the one the document holds
(`assertStorableText`, `api/validators.ts`), so a held
name the rule refuses is kept by a write that does not
change it, and blocks no other field. Since `''` is no
name, a name once set is edited and never emptied:
`PUT identities/:id/pii` stores `''`, or spaces alone,
which trim to it, only where the slot holds `''` or no
live identity PII. No
invitation, first password, or sign-up writes identity
PII whose name is `''`. The set-password link and
sign-up take a person's first name by the same rule.
The member PII's `name`, on both doors and at the
accept, is judged as new text (`assertNewText`, in
`validateMemberPiiWrite`), so `''` is refused there and
the empty name is the invitation's alone.

`PUT identities/:id/pii` bounds a phone and a bio as
well, each stored trimmed and, as a name is, judged only
where it changes. A phone is empty, or at most 40
characters (`PHONE_MAX_LENGTH`) on one line with no
formatting character (`phoneOf`); a refusal is 400 `a
phone number is at most 40 characters on one line, with
no formatting characters`. A bio is empty, or at most
2,000 characters (`BIO_MAX_LENGTH`) with no formatting
character but the line feed (`bioOf`); a refusal is 400
`a bio is at most 2,000 characters, with no formatting
characters`.

**Flow write law.** A node's `memberIds` refuses any of
the organization's AI or service member ids, accepted or
removed, with 400: a program stays a program after its
membership ends. A node's `agentIds` must name AI members
whose membership is accepted, or it is 400. A graph holds
exactly one Create node and exactly one Archive node, as
two different nodes, or the write is 400: the creating
POST, the document PUT, and an undo whose target graph
breaks the rule alike. The designer adds a node only by
dragging from an existing one and never deletes those
two, so a flow stored without them could not be repaired
there.

**Idea conversion.**
`POST organizations/:id/ideas/:id/conversion` in
`api/routes.ts`. 3+N pairs, one statement: the received
POST, the promoted idea in order on the client's tag,
and the project and N baselines as the handler's
geneses. It answers the idea's state.

**Flow undo.**
`postFlowUndoOp` (`api/routes.ts`); target
`resolveFlowUndoTarget` (`api/derive-flows.ts`). One
sibling, the flow's restored state, in order on the
client's tag, so a save that raced the undo makes it
412. At exhaustion the sibling is the flow's current
state: the statement matches, stores nothing, and
answers 200 with the head.

**Work-order operations.** Claim (`PUT …/claim`),
release (`DELETE …/claim`), transition
(`postWorkOrderTransitionOp`), and binding
(`postWorkOrderBindingOp`) each land one work-order
version in order on the work order's head and answer
its state. A value-bearing transition also lands the
bound instance's revision, and its If-Match names both
heads, the work order's first. A live claim by another
member and a rebind to another instance are 409 from
the head. A claim is refused 403 unless the rule admits
the caller at the work order's step, judged on the
organization's accepted memberships as read for that
claim. The rule admits a current member the step names
in `memberIds` or `agentIds`, or an organization admin
who is a current member, where `memberIds` names no
current member. At an archive step it admits no one. A
claim answers 400, 404, 428, 403, 412, then 409. A
live claim is released by its holder or an
organization admin; any other member gets 403. A
missing If-Match is 428, a member who may not
release a live claim is 403, a stale tag is 412,
and that 403 is judged before the tag. A resent
claim, a release with no live claim, and the same
binding again are no-ops. The document PUT
supersedes only; a work order is born by `POST
…/work-orders/` (two births, or three with the
creator's claim). History is `…/work-orders/:id/versions/`.

**Memberships.** `/invitations/` is backing storage.
The document still lives there, named
`<organization-id>:<identity-id>`. Five states remain
`pending`, `accepted`, `declined`, `revoked`,
`removed`. There is no seat document.
`organizations/:id/invitations/` is the offer: states
`pending`, `declined`, `revoked`; default `pending`;
admin. A member GET of that collection is 403.
`organizations/:id/memberships/` is the seat: states
`accepted`, `removed`; default `accepted`; member and
admin. Items stay at
`organizations/:id/invitations/:membership-id`.
Nothing moved under `memberships/`. The identity nest
`identities/:id/invitations/` is self-only. An admin
GET of a co-member's identity nest is 403. Self is
200. A bad query is 400. A view that selects none is
204.

Two reads beneath an invitation on the identity nest
name its two parties for the invitee, who is no member
of the organization:
`identities/:id/invitations/:membership-id/organization`
and `…/inviter`. Each answers `{ id, name }` alone, the
organization's id or the inviter's identity id, and the
name, and only while the invitation is pending and
unexpired. The inviter is named by their member PII, the
`name` of their seat's document in the inviting
organization. Beside that body each answer carries the
lines any document GET of that head carries:
`requester-identity-id` names the head's last writer,
who need not be the inviter, and `etag` and
`last-modified` move on any write to the head, whatever
field it changes. They are self-only: another
identity's path is 403. A settled, expired, or
never-written invitation, or a membership id whose
identity half is not the path's, is 404, and so is an
inviter whose seat in the inviting organization is
pending, declined, or revoked, or is none, and one whose
seat holds no member PII or a pending-era one. The seat
is judged before its document is read, so the invitee
learns nothing of a person who is not seated there. An
inviter whose seat is accepted or removed and whose
member PII is a DELETE head is 410, and so is an
organization whose document is deleted. The inviter is
the original sender, even after another organization
admin resends, and a departed or demoted inviter is
still named; a removed inviter is named while their seat
is removed and, invited again, once they accept. The
read never serves `name: ''`.
Neither takes a write. To the invitee a PUT with a body
is 405 and a PUT with no body is 400. A DELETE or a
QUERY is 405, but 403 under a token that holds only the
member role, which the role policy refuses first. The
membership body on the list and the item names neither.

A read of the organization nest (`memberships/`,
`invitations/`, and `invitations/:membership-id`)
serves the stored body plus `identity_kind`, `'person'`
or `'service'`, derived from the seat's identity
document in the transaction that read the seat and
never stored, plus `pii`, the seat's member PII whole,
`{ name, email, phone, bio }`, where its head is a live
PUT that `memberPiiServes` admits for the reader (Member
PII, above), and no `pii` where the seat's document was
never written, was removed, or is a pending-era one and
the reader is not an organization admin. A `pending`
row, which an organization admin alone reads, carries
the pending-era document whole: an empty `name` and the
typed address. So does a `declined` or `revoked` row
until its person removes the document on their own door;
it then carries no `pii`. A `pending`
row carries `latest_delivery` when an event landed
(Resend, above). A member is human if and
only if its `identity_kind` is `'person'`. A read of a
seat with no identity document answers 500, which
signals a store bug. Every read joins `profile: {
title, department, strengths }` onto a seat that has
one, and only a human seat can, on those three reads and
in the organization QUERY's people parts; `pii` rides
the same three reads and the same people parts, beside
`profile`. A seat with no
profile carries none. Every member kind, human, AI,
and service, uses a seat on the organization's Seats
bar. The organization page's Active People stat counts
person seats only.

The identity-nest item is `in-order`. Accept
(`pending` → `accepted`) and decline
(`pending` → `declined`) are the invitee's PUTs.
Accept writes that membership `accepted`. It does not
write a seat. An invitee's accept carries `pii`, the
member PII's four keys, required exactly then, and
400 on every other membership request
(`validateMembershipRequest`, `api/validators.ts`); the
accept's one statement lands the received pair, the
membership, and the member's document in order on the
pending-era head (Member PII, above), and a stale
If-Match lands neither. The body is judged before the
invitee rule, and neither reads the invitation: a member
of an organization where the invitee holds an accepted
seat passes the identity fence, and is answered the
body's 400 before 403 `forbidden: only the invitee may
accept`; nothing lands for them
(`tests/api-invitation-accept-pii.test.ts`). The
organization-nest item is
`required` and takes If-Match, or `If-None-Match: *`,
which can only answer 404 (a name never written) or
412 (over a written one). A name never written is
404, whatever its conditional. Revoke, removal
(`accepted` → `removed`), and a type change are the
organization admin's PUTs there. A transition that
is not in the table is 409, and so is removing or
demoting the last accepted admin. Promoting an AI or
service member to `admin`, by retype or
reinstatement, is 409. The item PUT reinstates a
removed member (`removed` → `accepted`) of any kind,
and makes no other seat. A move's `at` never moves a
seat back: one dated before the head it follows lands
with the head's date, and a retype keeps the date its
seat began with (`membershipTransition`). A stale latch is
412. DELETE on a membership is 405. A membership is
never `deleted`, so its GET is never 410.

`…/versions/:etag` serves the PUT pair that tag
names. `…/versions/` serves every PUT pair,
`multipart/mixed`, oldest first. A tag that names no
PUT pair is 404.

**The notification stream.**
`GET identities/:id/notifications` answers
`text/event-stream` with `Cache-Control: no-store,
no-transform`, and holds the response open
(`api/notification-hub.ts`). A stream is its token's
own identity's: another identity's `:id` is 403, at the
identity fence for one outside the organization and at
the route for a co-member, an organization admin's
included. An identity with no organization reaches it,
as it reaches its invitations. A stream hears its
identity and the one organization the request fence
resolved for its token, so a flat login token hears its
default organization and an identity with no
organization hears its identity alone. An event too
large for one NOTIFY names everybody and rings every
stream: past 8000 bytes, `notifyPayload`
(`api/advisory-lock.ts`) mints `{"kind":"full"}` in its
place. No product event reaches that bound: an event
names one organization and a few identities, and a
body's `identity_id` names none of them, which `a
9000-byte body identity_id names no bell`
(`tests/operation-bell.test.ts`) pins. No bearer, or
one refused, is the bearer gate's 401 with its
challenge (step 5), and so is an open whose token
expired while it waited.

The hub, one per served adapter, subscribes to the bell
on the first open that needs it; over Postgres that is
the process's one LISTEN connection. An open awaits the
bell, then judges two caps,
`FA_NOTIFICATION_STREAMS_PER_IDENTITY` and
`FA_NOTIFICATION_STREAMS_PER_PROCESS`: over either is
429. A bell that cannot be heard, or a hub released at
shutdown, is 503. Each 429 and 503 carries `Retry-After`,
the heartbeat's seconds. It never answers 404.

The frames are `shared/notification-frames.ts`'s: open
(`event: open\ndata: open\n\n`) first, then a ring
(`event: ring\ndata: ring\n\n`) for each write whose
event the stream hears, and a heartbeat
(`: heartbeat\n\n`) every
`FA_NOTIFICATION_HEARTBEAT_SECONDS` between them, unless
a frame waits untaken. No frame carries `id:` or
`retry:`. A ring names nothing: the reader reads again.
The hub holds one ring, and no queue, for a stream whose
writer has not taken the last; the server's writer takes
each frame as it is enqueued, so a reader may find
several rings waiting, and reads once for them. A stream
ends at the earlier of its token's `exp` and one access
lifetime (15 minutes) after it opened, when the bell is
lost, when the hub is released at shutdown, or when the
client goes away. Its request is logged as it opens,
and `notification stream ended` names its `durationMs`
and `reason` (`expired`, `bell-lost`, `drained`, or
`client`). The API documentation lists the route with
no sample, since a replay would never end.

**Token grant dispatch.**
`POST authentication/token` → `postToken`
(`api/authentication.ts`). `POST
authentication/authorize` → `postAuthorize`.
grant_type: authorization_code, refresh,
token-exchange, client_credentials. Authorize
methods: password, set-password, and sign-up. passkey,
provider, and oidc answer 501. A grant keeps OAuth's response on its
received pair; its token events land beside it as
siblings (class E, no client latch). An issued jti is
the handler's genesis; a later event of a jti lands in
order on the head the handler read.

The examples move to the lines. Authorize and the
code grant use Basic. Refresh uses the cookie.
token-exchange sends one Bearer, and that token is
both subject and actor. Its body may name an
`organization`: one the subject holds no seat in is 403
`subject is not a member of the organization`, and an
exchange that names none is scoped to where the subject
lands (`identityDefaultOrganization`, ARCHITECTURE.md
`## Tenancy`), or is 403 `subject is a member of no
organization` for a subject with no seat, minting
nothing. client_credentials sends
the assertion as Bearer. `access_token` and the
code are `authentication-info`. The refresh cookie
is a `set-cookie` line. A token success body is
`{ token_type, expires_in }`. Authorize stores no
body. The code grant's 401 wire body is
`{"error":"invalid_grant"}`. `wireGrantError` maps
that from `invalid or used authorization code`, maps
a client_credentials replay of `invalid_grant` to
the same body, maps `missing refresh token` to the
same body, maps `refresh token outlives its session`
(a refresh token signed for longer than its 12-hour
session) to the same body, maps `refresh token is not
an exchange subject` (a refresh token presented as the
exchange's Bearer) to `invalid_request` (RFC 8693
§2.2.2), and maps a failure that starts with
`invalid client_assertion` to `invalid_client`. A
code whose `credential_id` no longer names the
identity's current password credential is that same
`invalid or used authorization code`. A person's
tokens carry the claim `credential` (ARCHITECTURE.md
`## Tenancy`), and `wireGrantError` maps a refresh or
exchange refused by it, `token credential is not
current` or `token names no credential`, to
`token chain revoked`: the answer is a revoked
chain's, whole, and the reason is the log's. An
absent refresh cookie is that missing-token grant,
and the token door does not log it. The token
door's other 401 strings pass through:
`unknown client`, `client is disabled`,
`refresh token reuse or unknown`, `token revoked`,
`token chain revoked`,
`token-exchange needs valid subject/actor tokens`,
and `invalid refresh token: ` plus one of
`malformed token`, `bad signature`,
`bad claim shape`, `unparseable claims`,
`wrong audience`, `not yet valid`, or `expired`.
A spent refresh token presented again is reuse: its
chain is revoked, one `revoked` event for each of its
jtis not yet revoked (`planRotation`,
`shared/identity-tokens.ts`), so a replay of a chain
already revoked stores nothing, and the answer is
`refresh token reuse or unknown`.
`invalid_token` is the protected-route bearer
failure (`unauthorizedBearerResponse`).
The four bearer-exempt doors (`AUTHENTICATION_ROUTES`)
never emit it. `authentication/token` answers 401 with
the bodies above. Authorize's 401 is `invalid_grant`,
for `invalid credentials`, for every refusal of a
set-password ticket, and for every refusal of a sign-up
link. `authentication/password-tickets/` and
`authentication/sign-ups/` answer no 401: a well-formed
ask is 202 whoever the address names. PKCE: authorize without
S256 is 400; redeem verifies S256.

`set-password` redeems a mailed ticket: the credential is
`Authorization: Basic <token>:<new password>`, the first
colon ending the token, and the answer is a code as the
password method's is. It is judged in this order. A
credential key in the body is 400, and so is no S256
challenge, and then a `client_id` that is absent or not a
string. A header that is absent, not Basic, or holds no
colon or a password under 15 characters is 400 `a new
password is at least 15 characters`. Then the ticket:
every refusal of it (unknown, spent, expired, superseded,
or no address) is sign-in's 401
`{"error":"invalid_grant"}`, byte for byte, with its kind in
the log alone. A live ticket whose person holds no
identity PII needs a name by the name rule (Names,
above): 400 `a name is 1 to 100 characters on one line,
with no formatting characters`; and a person who holds
identity PII who sends a `name` key, whatever name they
hold, is 400 `the name is already set`; each leaves the
ticket live. A statement that goes stale, or that finds
another holder of the address, starts again from the
verdict, and a third attempt that lands nothing is 409
`set-password contended`, with the link alive: no
attempt landed, and through the doors a stale attempt's
next verdict refuses the ticket, so the first two found
another holder when they read again under the
identity-creation hold. A ticket spent
meanwhile is the 401 at the next verdict. On success one
statement lands four rows, or five for a person with no
identity PII: the received pair, the credential, the
code, which names that credential, the ticket's DELETE,
and, for that person, their identity PII, `{ name,
email, phone: '', bio: '' }`, the address the one their
seats' member PII hold. The identity PII is a handler's
genesis latched never-written, stale over any head, a
tombstone too, and lands in a transaction that first
takes the identity-creation hold and reads the address's
holder again; a holder that is not this person lands
nothing and starts the next attempt. A genesis that
meets a written slot lands nothing and starts the next
attempt, whose verdict refuses the ticket: sign-in's
401. It writes
no token document and reads none, so no session of the
person can refuse it or grow it. The person's other
sessions end by the credential they name (ARCHITECTURE.md
`## Tenancy`), each at its next refresh or exchange; the
session this code mints names the new one.

`sign-up` redeems a mailed sign-up link
(`authorizeSignUp`): the credential is `Authorization:
Basic <token>:<new password>`, the token a JWT, whose
segments hold no colon, and the body names the person and
the organization, `name` and `organization_name`. The
request is judged before the link, so no 400 says
anything of one: a credential key in the body, no S256
challenge, a `client_id` that is absent or not a string,
a header that is absent, not Basic, or holds a password
under 15 characters (`a new password is at least 15
characters`), then each name by the name rule
(Names, above), the person's first. Then the token, with
no read until its signature holds, then the ledger: a
link malformed, badly signed, expired, used, or for an
address that has an account (one held by live identity
PII, whatever its holder's kind, name, password, or seats)
is sign-in's 401
`{"error":"invalid_grant"}`, byte for byte, its reason
logged as `invalid sign-up link: <reason>`. The address
is the link's alone; the request never names one. On
success one statement, in a transaction that first
takes the identity-creation hold and reads the address's
holder again, lands ten rows for an address no one
holds, or nine for a person whose identity PII was
never written, an invitation's, completed: the received
pair, the credential, the code, the used mark
(`/authentication/sign-up-links/<jti>`, SCHEMA.md
`## Secrets`), the identity, a genesis, and its PII, or
for a person with no identity PII the PII alone (either
way a genesis latched never-written of the typed name,
the link's address, and an empty phone and bio), the
organization, with no domain and no billing date, its
accepted `admin` membership dated the request, the
founder's member PII, the typed name and the link's
address with an empty phone and bio, a handler genesis,
and the default organization naming it. A holder that
changed under the hold, or a stale statement, lands
nothing and starts again from the link, and the third
attempt is 409 `sign-up contended`, with the link alive.
An erased person's address is free: a sign-up there makes
a new person, and nothing of the erased account is
handed over. The answer is a code, as the password
method's is.

## Why composition is store-level

POSTs do not re-enter `handleRequest`. One client call
is one ledger statement: the former runs every row of
a write together. Token rotation and revocation also
re-read their heads, so they wrap that re-read and the
statement in one `backend.transaction('readwrite', …)`,
reading through `clientOn(tx)` (`api/db-backed.ts`).
Atomicity is the platform primitive, not a simulated
HTTP nest. Validators, crypto, hash, and
`serializeWire` run outside the tx. See `AGENTS.md
§ Transaction bodies await only row ops`.

## Seed pair formation

Mock seed `EXPECTED_MESSAGE_PAIR_COUNT = 2598`, root
included; bootstrap ten, root included. Pinned by
`tests/mock-data-pairs.test.ts`. A pair's request holds
what was received, or nothing. A seeded row was never
received, so every seeded row stores an empty request,
as the root does. A seed row stores no `request-id`
line, and neither does the root.

## How we got here

This file was a catalog and a migration instrument. The
actual-versus-doctrinal decomposition proved each POST
composable before the tables went; now every write is a
pair append and the instrument left with its subject.
