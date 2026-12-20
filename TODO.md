# TODO

The single home for later work. An item leaves this
file by shipping; `## Close protocol` is the exit. An
entry's title is its name: a product item's bold lead,
any other entry's first sentence. Cite an entry by its
title, never by a number or a position.

Current, Next, and Eventually are each ordered
by one key. A hard dependency overrides everything:
nothing sits above what it waits on. Then harm, then
Commandment, then cost, then the order the entries
already hold. Efficiency and performance still wait on
a measurement that earns them.

Harm is what lasts while the entry stays open, in
tiers:

- `1`: through the product's pages or a conforming
  client, with no other fault, a user's data is shown
  to someone who must not see it, reads back wrong, or
  is lost. A request the API's own declarations accept
  is conforming, whether or not our pages send it.
- `2`: a user or client meets a wrong answer, status,
  or display, or no answer at all, in shipped
  behavior; no data is harmed.
  Slowness is tier 2 only where a measurement shows a
  person feels it.
- `3`: a capability a tenant lacks.
- `4`: internal: code, tests, docs, tooling; nothing a
  user or client observes.

`L` after a tier (`1L`, `2L`) means the harm comes
only after a second fault (an injection, a leaked
secret, an operator's mistake, a crash at a bad
moment) or only through a request no declaration
accepts. Tiers run 1, 1L, 2, 2L, 3, 4.

The Commandment is the one the work chiefly serves, I
to XII in the Church's order: reliability, security,
uniformity, logic, clarity, immutability,
idempotency, simplicity, generality, atomicity,
efficiency, performance. Cost is the work's size:
`C1` a few commits, `C2` one spec, `C3` several.

Every entry ends with a `Rank:` line at its
continuation indent, harm · Commandment · cost:

```
  Rank: 1L · II · C2
```

To place a new entry, tag it with its `Rank:` line,
then slot it into its section by the key, below
everything it waits on.

The key replaces the order the operator first proposed:
each entry's Article of Faith number minus its
Abomination number, lowest first. Measured on
2026-12-02, of 193 entries 29 carried both numbers and
60 neither; the top twelve of Eventually were all
Obscurity cleanups at −20, and the two security seams
ranked 109 and 110 of 160. The Church ranks its
Commandments and neither of those lists, so the key
puts harm first and the Commandment second. The
operator's score waits on the Church ranking both.

## Current

Spec-sized new capability or operability the product
needs, each its own brainstorm → spec → plan → ship
cycle, implemented one at a time and ordered by the
key, with `## Sequencing` as its dependencies. An
item's title, the bold lead of its bullet, is its
name: specs, plans, and code comments cite it.

The operator overrode the key's order for the last two
entries, "Two processes" then "Operable", and placed them
at the bottom of this section by preference. Their ranks
stand, and `## Sequencing` still names "Operable → Two
processes" as a dependency.

- **Processes** — re-implement flows, work orders, and the
  workbox with a node as a process. Four kinds, each
  defined by what it waits on and what it emits:
  record modification (today's node — a member or
  agent edits the bound instance and transitions);
  external synchronization (new — the node waits on a
  system outside the origin: webhook in, request out,
  or both); sub-flow (the node runs another flow
  document as a child work order and resumes on its
  completion); sub-graph (the node holds an inline
  graph inside the same work order). Both graphs are
  directed and cyclic. Kept: the pair plane, the graph
  frozen into the work order at creation, the claim
  alphabet. Reads stay all-see-all while the workbox
  pool is assigned (`shared/step-claimants.ts`). The
  record panel's chat section, and its client verbs,
  are this item's to add, over the routes "Chats"
  shipped; a work order's already shows in the Workbox.
  The brainstorm's first questions: what the two nested
  kinds share, and how a cycle across a sub-flow
  boundary terminates. Flows keep an event walk
  (`documentLifecycleEvents`,
  `api/derive-documents.ts:184`, called at
  `api/derive-flows.ts:217`, `:250`, `:366`) and three
  body fields, `state`, `state_at`, and
  `state_event_id` (`FLOW_DOCUMENT_BODY_KEYS`,
  `api/validators.ts:1347-1350`), with the create
  body's `initialStateEventId`; the rewrite retires
  them. Includes the canvas debts the rewrite
  retires or keeps by decision: READY gate on dangling
  refs (`tests/adapters-flow-publish.test.ts`);
  the flow-tag designer UI (TEST-PLAN "Flow Designer —
  Flow Tags", API-only today); page
  selection writes behind the FSM at four sites in
  `web-app/flows/detail.ts` (`canvasFocusOf`'s walk
  among them); in-place
  `viewBox` mutation at four method sites
  (`web-app/app/presenters/flow-designer.ts:491-492,
  512-515, 990-993, 1020-1021`); `hasUndoHistory` as
  the designer's own `versions.length > 1`, counting
  parts of `…/flows/:id/versions/`
  (`web-app/app/flow-operations.ts:841`, `:915`,
  `client/flow-queries.ts:234` — more than one part
  is something to undo); the server does not compute
  it. The undo route resolves its target
  itself (`resolveFlowUndoTarget`,
  `api/derive-flows.ts:291`) and at exhaustion
  answers the head and stores nothing
  (`api/routes.ts:1391-1394`), which TEST-PLAN
  F36/F45 call PASS — the brainstorm decides whether
  that stays); the Auto Layout switch committing
  without `commitAndFit` (`web-app/flows/detail.ts:946-956`)
  and the resize path with no gesture guard
  (`web-app/app/adapters/resize-observer.ts`);
  rotation only on the
  toggle path (`web-app/app/flow-layout.ts:1032-1037`);
  the mirror trigger; and the canvas entries of the
  genericity bullet (`#noteMutation`, `handleSpace`,
  Delete's `preventDefault`).
  Rank: 3 · IX · C3
- **Unify the three member kinds**: human, AI agent,
  service.
  They are one thing (an identity with an accepted
  membership) spelled three ways. A human is the
  membership plus its member PII
  (`pii`); an AI is a document
  at `organizations/:id/ai-agents/:id`; a service is one
  at `organizations/:id/services/:id`; and no `humans/`
  collection exists. Every reader and writer branches on
  the kind: `memberNamesOf` (`api/member-names.ts:27`)
  merges four reads, `membershipSearchJoinsOf`
  (`api/membership-search.ts:63`) repeats the AI and
  service reads with their own validators, the AI and
  service creation ops (`memberGeneses`,
  `api/invitations-domain.ts:1805-1863`) differ only
  in the collection and the body, while a person is
  created by an invitation alone
  (`postOrganizationInvitation`), `identity_kind` is
  `person` or `service` while the AI is told apart by
  its document, and the page has three presenters
  (`web-app/app/presenters/human-member-detail.ts`,
  `ai-member-detail.ts`, `service-member-detail.ts`).
  Decide first, by measurement and a spec: one `members/`
  collection keyed by a `kind` of `human`, `ai` or
  `service`, with the kind-specific body as its own
  validated shape (a join to member PII for `human`);
  or the collections stay, one `memberKind` reader serves all
  three, and one creation op serves the AI and the
  service. Either way the
  vocabulary is the three words, `identity_kind` stops
  half-saying it, and a fourth kind is one entry, not a
  new route, validator, search join and presenter.
  Storage already reads on disk, so this is a migration:
  name the old routes' retirement and the seed's
  counts (`EXPECTED_MESSAGE_PAIR_COUNT`). "Table
  migrations" covers table and fence changes only: if
  a tenant's data predates this item, the
  one-collection option is a document migration no
  entry holds, while the collections-stay option moves
  no storage; which comes first is the operator's
  call. Oracle: one
  reader answers a member's name and kind for all
  three; `grep -rn "'/ai-agents/'\|'/services/'" api`
  names one site, not five; the three presenters share
  one chrome; and the members page, search, roster and
  seed pass unchanged at Layer 1 and Layer 2.
  Rank: 4 · III · C3
- **Two processes** — high availability for the app and
  for Postgres on Render. The app's precondition is in
  the tree: a claim decides expiry against its
  request's stamp (`isClaimUnlapsedAt`,
  `api/work-order-version.ts:113-118`, called with
  `received.requestAt` at `api/routes.ts:1935` and
  `:1967`), and that stamp is the receiving process's
  `nowUtc()` (`api/request-context.ts:102`), so each
  replica's clock decides the boundary; record the
  expiry decision as its own event first. Then two
  replicas
  behind Render's balancer, each answering the
  `/status` health probe (`e5a5d501f`); the bell is
  already per process (each replica holds its own
  LISTEN connection and its own hub, and the statement
  rings every replica), but each also holds its own
  `FA_NOTIFICATION_STREAMS_PER_PROCESS` and
  `FA_NOTIFICATION_STREAMS_PER_IDENTITY`, so the caps
  are named per replica or moved to the store; the
  throttle's per-process counters
  named as a known cost or moved to the store; a
  Postgres plan with a standby and a rehearsed
  failover. Closes KNOWN seam
  "Single mint process" and retires ARCHITECTURE.md's
  "do not run two replicas". Consumes the `/status`
  health probe and "Operable".
  Rank: 2L · I · C3
- **Operable** — what a pilot tenant's data needs before it
  exists. A backup the operator has restored once:
  Render's schedule, a written restore drill, its
  measured duration, and the full check passing
  afterward, which this item builds: one owner read, as
  `fa_owner`, that changes nothing and names catalog
  drift against an expected literal beside the DDL,
  every successor whose predecessor is missing or
  stamped no earlier, and every leaf and `pair_hash`
  that no longer recomputes, with a `check` verb that
  exits nonzero on drift; "Table migrations" reuses it.
  The check also covers the rights boot's privilege
  gate (`assertServingPrivileges`) does not measure:
  TRUNCATE, REFERENCES, TRIGGER, and MAINTAIN on
  `fa_message_pairs`; UPDATE and DELETE on
  `fa_erasure_deletes`, a simple view without
  `security_invoker`, so a write through it runs as
  `fa_owner`, past every row policy; BYPASSRLS; CREATE
  on the schema or the database; and a SET-only
  membership in `fa_owner` (INHERIT FALSE), which the
  privilege functions do not count and `SET ROLE`
  still reaches.
  `fa_archiver` adds a backup no host
  owns (the ledger fence's principle,
  `docs/superpowers/specs/ledger-fence-design.md`): it
  holds SELECT on a view
  without the two fenced secrets columns, cannot log in,
  exports through `COPY`, and restores onto any Postgres
  — `pg_dump` cannot serve it, because it locks the table
  and dumps a view as a definition with no rows
  (measured). A restore must fill the secrets columns,
  which are NOT NULL, and zero bytes is the honest fill:
  `pair_hash` still verifies on every pair, the secrets
  leaves no longer do, and the api runs the same, since
  it reads no credential back. A full copy for a host
  move stays the owner's `pg_dump`. The brainstorm
  settles whether the archiver's view also applies the
  ledger fence's hiding rule, so an archive never holds
  removed PII, a removed profile, or a removed member PII.
  Cross-environment blocking, so
  `./bin/deploy --render TOKEN --commit SHA --postgres
  mock-data` can never wipe the tenant database from a
  laptop. No connection reaches the database from
  outside its host's private network: on Render that
  is an empty `ipAllowList`, and the operator has
  emptied it (shipped; external access is closed).
  What remains is the brainstorm's confirmation that
  an empty list refuses every outside address and
  leaves the private network alone. Nothing of ours
  needs the
  outside door: on Render, seed and wipe already run as
  one-off jobs inside it, on the owner service, a cron
  job service that alone holds an `fa_owner` member's
  URL (`run_owner_job`, `bin/postgres-lib`). The
  ledger fence refuses a foreign login — one that
  belongs to none of
  our roles — and this keeps the port out of its
  reach. Error logs as
  one JSON object per line, as the request log already
  is (`server/http-server.ts:664-703`):
  `api/api.ts:318-325` ('fence read failed') and
  `:1546-1553` ('request failed') print a label, an
  object, and an
  error as three values (the Office of Structured
  Observability wants one document with level, message,
  and request identity, and never a credential line:
  the credential hoist is the store's rule, and the log
  is a second writer). One request clock, read once
  at arrival and carried in the context: the edge
  stamps `performance.now()` at accept
  (`server/http-server.ts:873`) while the api reads its
  own after the body and mints `requestAt` there
  (`api/request-context.ts:88-105`); latency must be
  their difference, not a second clock. Every answer names
  its request: the edge's 413 and the throttle's 429
  are bare `jsonResponse`s with no `request-id`
  (`server/http-server.ts:903-907`, `:429-433`), as is
  the 500 for a throw that escapes `handleRequest`,
  whose bare `catch` drops the error itself
  (`server/http-server.ts:1035-1038`). An alert when
  `/status` is not 200 or the error rate rises.
  Rank: 1L · I · C3

## Next

Fixes to shipped behavior at harm 1 or 1L, and the
entries the operator has put ahead of Eventually.
Each entry carries its oracle. The operator placed
"The mock seed lands no chat message." first.

- The mock seed lands no chat message. "Chats"
  shipped with no seed (call m,
  `docs/superpowers/specs/chats-design.md`, Seed),
  so a seeded sign-in opens every chat empty. Land
  a few messages under parents the walk already
  opens, work orders first. Each message is an
  ordinary chat document. Oracle: the mock seed's
  pair count moves with them,
  `EXPECTED_MESSAGE_PAIR_COUNT`
  (`tests/mock-data-pairs.test.ts`) and the count
  API.md names under Seed pair formation, and a
  seeded work order the walk opens carries a
  message.
  Rank: 3 · III · C1
- The Send Back feedback textarea is discarded.
  `web-app/app/presenters/idea.ts:425-440` renders
  `<textarea id="approval-send-back-feedback">` in the
  Send Back dialog — its id split across a
  concatenation (`'approval-send-back' + '-feedback'`),
  so a grep for the whole id finds not even the render,
  and `grep -rn "\-feedback'"` finds no read: the confirm path
  (`web-app/ideas/idea-panel.ts:350-355` →
  `handleSendBackConfirm` → `transitionIdea` →
  `postIdeaStateChange`) has no feedback parameter, so
  whatever a reviewer types is thrown away. No
  TEST-PLAN case claims the feedback survives. Oracle: a
  Layer 1 test asserting the typed feedback reaches the
  transition
  Rank: 1 · I · C1
- Undo restores a graph the flow write law never sees.
  `postFlowUndoOp` (`api/routes.ts:1475-1523`) lands an
  earlier version's graph through `runStateWrite` with
  neither `tx.holdOrganization` nor
  `assertLiveFlowGraphWriteLaw`; only the flow PUT
  (`:1446`) and the flow create (`:4504`) run them. An
  undo to a version that named an AI agent whose seat has
  since been removed, or a program whose document is
  gone, lands that graph on both backends. Read from the
  code, not yet pinned; it predates the service-members
  branch. Fix: the undo holds the organization first and
  runs the law on the restored graph in one transaction,
  as the PUT does; what a refused undo answers is the
  owner's call. Oracle: a memory pin that an undo to a
  graph naming a removed agent is refused, and a race pin
  in `tests/pg-races.test.ts` that a seat removal under a
  paused undo lands after it or refuses it
  Rank: 1 · I · C1
- Eliminate optional request headers, for an
  unconditioned PUT or DELETE overwrites a head its
  caller never read. The `endpoint`
  declarations (`REQUEST_HEADER_DECLARATIONS`,
  `api/request-headers.ts`) answer `optional` for 30
  request kinds, each a precondition: 8 DELETEs, 21 PUTs,
  and `POST organizations/:organization-id/record-types/`
  (`PRECONDITION_STATES.optional`). That POST's If-Match
  turns on its body: a create refuses it (400,
  `api/routes.ts:4889`), and an edit demands it (428,
  `api/routes.ts:1010`). `cf-connecting-ip` stays
  optional by nature: the platform's edge sets it, and
  the listener counts a client by it only where
  `FA_CLIENT_ADDRESS` is `header:cf-connecting-ip`
  (`server/client-address.ts`).
  It and `content-length` are `transport` declarations
  (`api/request-header-names.ts:43`, `:47`), outside the
  oracle. Oracle: no `endpoint` declaration answers
  `optional` for any request kind.
  Rank: 1 · I · C2
- A same-node double-click can move the node by the
  camera's pan. With Auto Fit off and the flow
  unlocked, the second press on the selected node's
  body emits `open-panel: true`, `capture-pointer`, and
  the gesture-start `request-update`, in that order. The
  panel callback (`web-app/flows/detail.ts:1110-1117`)
  runs first: `withPanelOpen(true)` pans the camera to
  center the node — from a closed panel, and from an
  open one when the camera has left the node off center
  (`web-app/app/flow-designer-actions.ts:485-496`,
  `:512-517`) — writing `x` and `y` into the `viewBox`
  object in place
  (`web-app/app/presenters/flow-designer.ts:491-492`),
  an object the gesture's state shares. The drag's
  start point was mapped through the camera before
  that pan; each `pointermove` maps through it after
  (`web-app/app/flow-interactions.ts:668-671`). A move
  before the release therefore carries the pan offset,
  and the release answers `move-nodes` by it, not by
  the pointer's travel. FLOW-CANVAS.md `## Camera
  rules` holds the camera still under an in-flight
  gesture for the `request-update` callback only. Read
  from the code, and reproduced in a scratch
  composition of the presenter and the reducer, not in
  the page. Auto Fit on is not affected:
  `applyPanelTransition` returns null under Auto Fit
  (`web-app/app/flow-designer-actions.ts:484`), so
  `withPanelOpen` writes no `viewBox` field, and the
  fit that follows assigns a fresh `viewBox` object
  (`flow-designer.ts:1020-1021`), which the gesture's
  state does not share. "Processes" lists the in-place
  writes among its debts; this is the one that moves a
  node. Oracle: a Layer 2 test in
  `tests/browser/canvas-gestures.test.ts` with Auto Fit
  off — click a node away from the visible center,
  press it again inside the window, move the pointer
  1 px, and release; then the same with the panel open
  on that node and the camera panned off it — finds the
  node's stored position moved by the pointer's travel
  in canvas units (1 px over the zoom), not by the
  camera's pan
  Rank: 1 · VI · C1
- Gone for every document. A record instance's id is
  retired for good: the never-written latch
  makes tombstone-wins the statement's rule, and a
  retired instance's read, update, and re-create answer
  410 Gone (RFC 9110 §15.5.11;
  `api/message-pair.ts:981-1017`, the latch at
  `api/routes.ts:3898`). Memberships declare it only
  for a `*` over a written head
  (`api/invitations-domain.ts:312`). Every
  family's deleted document — a DELETE head, or a
  state-`deleted` head in a lifecycle family — answers
  410 on GET after the fence and is no part of a
  collection. The write half stays open: every family
  but those two re-creates over its tombstone (the nil latch
  lands over a DELETE head), and a singleton's first
  write sends no declaration: `putClientRegistration`
  and `deleteClientRegistration`
  (`client/identities.ts:257`, `:278`) send no
  conditional when the page read absence, though the
  transport has `'creates'` (`If-None-Match: *`,
  `client/request-context.ts:105`), used by the
  instance create (`client/record-instances.ts:117`), by
  `putMembershipProfile`
  (`client/members.ts:301`), which sends the `'creates'`
  latch `getMembershipProfile` returns where its read
  found none (`client/members.ts:210`), and by
  `putMemberPii` (`client/members.ts:323`), which sends
  the `'creates'` latch `getSeatMemberPii` returns where
  its read found none (`client/members.ts:241`), so
  two tabs registering the same client at once overwrite
  each other silently. An id is
  an identity: reusing one lets a stale reference — a
  binding, an export, an audit line, a client's cache —
  name a different document, as two customers sharing an
  id would. Consider tombstone-wins, and so 410, for
  every document's writes. It costs re-creation by PUT
  for the class A families and `If-None-Match: *` over a
  tombstone for flows and work orders; the POST creates
  already mint fresh ids. Oracle: for each family,
  create, DELETE, then a declared create answers 410, as
  a GET already does; a never-written id answers 404; a
  foreign organization's retired document answers what
  its live one does; history and past versions answer
  410 with the document.
  Rank: 1 · VII · C2
- The four counting checks close before their
  statement: the last accepted organization admin
  (`refuseLastAdmin`, `api/invitations-domain.ts:418-438`),
  the record-type RESTRICT (`api/routes.ts:4954-4965`),
  the attribute RESTRICT (`api/routes.ts:1055-1069`, and
  again in `deleteRecordAttributeSafe`,
  `api/record-attribute-refs.ts:176-192`),
  and the instance placement RESTRICT
  (`api/routes.ts:3496-3522`) each verify in a read
  transaction that closes before the write. The
  default-organization write reads an accepted
  membership (`membershipOf`,
  `api/organization-requests.ts:120-129`) and then
  writes. The invitation is the model they can follow:
  it decides under a lock. It opens a readwrite
  transaction, takes the identity-creation hold, reads
  again on that transaction who holds the address, and
  lands its statement there
  (`landHoldingAddress`, which
  `postOrganizationInvitation` calls,
  `api/invitations-domain.ts`), so two
  invitations of one new address make one identity and
  both answer 201 (`tests/pg-races.test.ts` 'two
  organizations invite one new address at once: both
  201, one identity'). Two invitations of an address a
  person already holds name one document,
  `<organization-id>:<identity-id>`; each latches the
  membership head it read before the hold (`genesis` or
  `in-order`, `invitationParentOf`), and the
  statement refuses a latch the head has moved past
  (`rawOutcome`, `shared/ledger-statement.ts:215-240`);
  no race pins that leg.
  Oracle: two writers race the last accepted
  organization admin, a record-type DELETE against an
  instance create, an attribute DELETE against a flow
  PUT, an instance DELETE against a binding, and a
  default-organization PUT against that membership's
  removal; each race refuses one writer.
  The guard lives in the write's own transaction, under
  a lock it takes before it reads, as the invitation's
  does.
  Rank: 1 · X · C2
- Gate the PII PUT on a live identity document.
  `PUT identities/:id/pii` writes the slot at
  `('/identities/<id>/', 'pii')` with no check that
  `identities/:id` has a live head, and
  `deriveIdentityPii` needs none either — so a future
  write can mint an orphan slot that `GET` answers 200
  for while `deriveIdentityPiiRows` (login by email,
  forgot password, an invitation by email, a sign-up by
  email) cannot see
  it; no roster view reads it. Spec
  2026-09-15 exact-read folds § 3 covers existing data
  by wipe (Decision 8), not future writes. A validator
  at the gate, not a downstream check. Oracle: a PUT
  with no identity document 404s, and
  `tests/drift-identities.test.ts`'s orphan-slot pin
  becomes unreachable by construction, not by fixture
  Rank: 1L · I · C1
- The work-order gates check no node and no edge.
  `assertRequiredAttributesAtExit` (`api/routes.ts`) returns
  when the head's `state` names no node in its frozen
  `flow_graph`, so the required-at-exit check is skipped
  silently for that head. No gate would stop it:
  `validateWorkOrderCreateBody` checks `states` only as
  non-empty strings, never `states[2]` as `'claimed'`
  (`docs/superpowers/specs/`
  `2026-10-04-work-order-events-design.md:199-200`), and
  `validateWorkOrderInstanceTransitionBody`
  and `postWorkOrderTransitionOp` (`api/validators.ts`,
  `api/routes.ts`) check `targetState` only as non-empty, with
  no edge from the head's `state`, and `postWorkOrderDocumentOp`
  (`api/routes.ts`) lays a PUT's `flow_graph` over the head
  without checking that `state` still names a node. Nothing
  compares the browser-minted `transitionAt` with the head's
  `transition.at` either. The inbox's static degraded row for an unplaced head
  contains the gap; it does not close it. Plan gate validation
  (node, edge, and `transitionAt`; real graphs in fixtures) as
  its own spec; it decides whether a skewed `transitionAt` is
  refused or clamped. Oracle: a create or transition naming a
  node absent from the graph, a transition with no edge from
  the head's `state`, or a PUT whose `flow_graph` drops the
  head's `state`, is refused at the gate.
  Rank: 1L · I · C2
- The deploy that ships the seeded addresses wipes and
  reseeds. Stored seeds keep the old addresses, so the
  documented sign-ins would answer 401, and mail to a
  seeded person would go to a domain the product does
  not own. The operator saves a new
  FA_JWT_HMAC_SIGNING_KEY in the web service, then runs
  ./bin/deploy --render TOKEN --commit SHA --postgres
  mock-data|bootstrap.
  Oracle: the operator confirms that the deploy of a
  master SHA at or past this branch's merge ran with
  --postgres; the master session then removes this
  entry.
  Rank: 1L · II · C1
- A revocation's cutoff is the client's clock. The
  token-revocation PUT carries `at` from the browser's
  `nowUtc()` (`client/identity-token-revocations.ts:17`),
  the gate checks it only as a timestamp
  (`validateIdentityTokenRevocationEntity`,
  `api/validators.ts:620-636`), and every access token
  with `iat <= revokedThrough` is refused
  (`tokenRevocationReason`, `api/authentication.ts:862`;
  `revokedThroughSeconds`, `api/access-token.ts:230`).
  A device clock behind the server's leaves alive the
  tokens issued in that gap; the cap in
  `deriveTokenRevocationsFor`
  (`api/derive-identity-spine.ts`) only narrows a stamp,
  so it does not touch that. A stamp from a clock ahead
  refuses new tokens for at most
  `SIGN_OUT_CLOCK_ALLOWANCE_SECONDS` after it lands.
  Primary-organization resolution is the other decision
  a client-minted stamp drives
  (`docs/superpowers/specs/2026-09-25-state-by-put-design.md:361-362`).
  The pair's own `response_at` is the one clock. Oracle: a
  revocation stamped by a skewed client still refuses
  every token issued before the server received it, and
  none issued after.
  Rank: 1L · II · C1
- An idea submission's submitter and time are the
  client's word. The submission PUT carries `member_id`
  and `at` in its body (`putIdeaSubmissionOf`,
  `client/ideas.ts:278`); the gate checks only that each
  is an identifier and a timestamp
  (`validateIdeaSubmissionEntity`,
  `api/validators.ts:2096-2111`), and
  `postIdeaSubmissionOp` (`api/routes.ts:1254`) stores
  them as sent. Any member can attribute an idea to
  another member, at any instant. The create stamps the
  caller and the browser's clock (`putIdeaSubmission`,
  `client/ideas.ts:292`); the save that finishes an idea
  whose submission write was lost reads both from the
  idea's first version (`putIdeaGenesisSubmission`,
  `client/ideas.ts:306`) and sends them back. The
  idea's genesis pair already holds the truth, its
  `requester_identity_id` and `response_at`, so the
  server can record the submission from it and the body
  carries only `idea_id`. Oracle: a submission PUT
  naming another member or another instant records the
  idea's creator and creation instant regardless, and
  `putIdeaGenesisSubmission` sends neither
  Rank: 1L · II · C1
- An invitation's ticket outlives a revoke, a decline,
  or a password set beside it. The ticket an invitation
  or a Resend mints expires at the earlier of the
  invitation's `expires_at` and fourteen days after its
  request (`invitationTicketExpiry`,
  `api/password-tickets.ts`; the operator's decision 9,
  `docs/superpowers/specs/first-sign-in-design.md`), so
  no link sets a password past fourteen days. The
  invitation's own lifetime is still the client's:
  `invitationFields` (`api/invitations-domain.ts`)
  checks only that `expiresAt` is after `at`, which the
  operator keeps, since only the ticket sets a password.
  Within those fourteen days two paths leave a ticket that
  only its expiry ends. Whether a ticket rides is decided
  from credential heads read outside any lock
  (`holdsLivePassword`, in `postOrganizationInvitation`
  and `postInvitationDelivery`,
  `api/invitations-domain.ts`), so a redemption that
  lands between the invitation's, or Resend's, read and
  its statement
  leaves a later, live invitation ticket beside the
  password just set: no credential landed after that
  ticket, so it is not superseded
  (`judgePasswordTicket`, `api/password-tickets.ts`), and
  whoever reads that mailbox, or the mail, before it
  expires takes the account. And revoking or declining an
  invitation voids no ticket, so a mistyped address that
  the organization admin then revokes can still set a
  password on an identity that holds no seat. Oracle: an
  invitation or a Resend that a redemption overtakes
  between its read and its statement lands no ticket, or
  one that does not redeem; and no ticket of a revoked or
  declined invitation redeems.
  Rank: 1L · II · C1
- The wire token PUT re-arms a spent refresh jti.
  `PUT identities/:id/tokens/:jti`
  (`api/routes.ts:4239`, the organization admin's tier,
  fenced to co-members seated in their organization
  alone) takes any token state, so an
  organization admin's session can land
  `{ action: 'issued', chain_id, at }` over a spent or
  revoked jti,
  and the refresh token that names it refreshes again.
  The credential route already takes a revocation alone
  (`validateCredentialRevocationBody`,
  `api/validators.ts:574`), and the server alone forms
  an issued or rotated token. The red test: sign in and
  exchange; refresh once; GET the first jti's document
  for its ETag; PUT `{ action: 'issued', chain_id, at }`
  with `If-Match`; the spent refresh token then answers
  200 where 401 is wanted. Smallest fix: the wire takes
  a revocation alone, as a credential's does. Oracle:
  that test answers 401, and a wire token PUT of any
  action but `revoked` is 400.
  Rank: 1L · II · C1
- A long chain cannot be revoked. `revocationAppends`
  (`shared/identity-tokens.ts:72-84`) forms one
  `revoked` version for every jti a chain has held, and
  the chain's revocation lands them in one statement,
  where Postgres binds at most 65,535 parameters
  (`POSTGRES_BIND_LIMIT`, `api/ledger-seed.ts:29`). A
  chain past about 4,368 jtis therefore cannot be
  revoked: the revocation route
  (`planRevocationAttempt`,
  `api/authentication.ts:1112-1137`) and the reuse
  detection that revokes a chain when a spent refresh
  token comes back (`planRotation`,
  `shared/identity-tokens.ts:125`) each fail on that
  statement. Every refresh adds a jti. A thief who
  rotated a stolen refresh token first keeps the chain
  the reuse detection exists to end. The memory backend
  has no such limit. Oracle: on Postgres, a chain of
  5,000 jtis is revoked by one request, and a spent
  token replayed on it ends the chain.
  Rank: 1L · II · C1
- A refresh token is accepted as a bearer. The bearer
  gate verifies any token the signing key signed
  (`authenticateRequest`, `api/request-auth.ts:71-83`),
  and a refresh token carries no organization, so the
  fence refuses it every organization route with 403 and
  lets it through the fence exemptions
  (`api/api.ts:625-664`): the identity's own
  `default-organization`, `organizations/`, the
  `invitations/…` read, accept, and decline, the
  sign-out PUT, and its own notification stream. A
  refresh token is meant for the token endpoint alone
  (the exchange already refuses one as its subject, R12),
  and it lives 30 days where minted before the 12-hour
  session shipped, 12 hours where minted since, so a
  leaked one reaches those routes until its own `exp`,
  unless the operator rotates `FA_JWT_HMAC_SIGNING_KEY`.
  A deploy with `--postgres mock-data|bootstrap` erases
  every token head and keeps the key, and the seeded
  identity ids are constants (`api/mock-data/members.ts`),
  so it does not end them: rotate the key with any wipe
  (ARCHITECTURE.md). Oracle: a refresh token presented
  as Bearer is 401
  Rank: 1L · II · C1
- The exchange bounds no subject's span. The
  organization exchange refuses a subject by its token
  head, which only a refresh token has
  (`api/authentication.ts:1380-1394`), and a wipe
  erases every head and keeps the key, so a refresh
  token minted before a wipe is headless and exchanges
  until its own `exp`: 30 days for one minted before the
  12-hour session shipped, 12 hours after. Rotating
  `FA_JWT_HMAC_SIGNING_KEY` with the wipe ends it.
  Oracle: an exchange subject whose `exp - iat` exceeds
  the access lifetime is refused, with no ledger read
  Rank: 1L · II · C1
- A spent refresh token an organization admin revived
  earlier still refreshes, if someone kept it. No page
  and no client verb writes a token document, but the
  wire does: an organization admin may write one for a
  member seated in their organization alone ("The wire
  token PUT re-arms a spent refresh jti"). The identity
  fence closes that write once the member holds an
  accepted seat elsewhere too (`api/api.ts`), and closes
  nothing already written: a token revived before the
  member joined elsewhere refreshes, as that member, in
  every organization they belong to. Oracle: a refresh
  token whose jti a caller other than its identity
  marked issued again is refused at its refresh.
  Rank: 1L · II · C1
- A deleted chat message hides from the API login. A
  deleted message's versions answer 410, but its pairs
  stay readable to `fa_api`, which the fence denies
  only for removed PII and profiles
  (SCHEMA.md:293-300). Chat text may hold what a person
  meant to retract. Oracle: after a message's DELETE,
  `fa_api` selects none of its PUT pairs; the tombstone
  stays visible.
  Rank: 1L · II · C1
- XSS can use the refresh cookie from the page. The
  cookie is HttpOnly, SameSite=Strict, Path=
  `/api/authentication`, Secure
  (`api/authentication.ts:237-252`; pin
  `tests/api-authentication-token.test.ts` 'token JSON
  has no refresh_token; Set-Cookie is HttpOnly'), so a
  page script cannot read it — a same-origin `fetch` to
  `/api/authentication/token` still sends it and the
  JSON returns a live access token. CSP `script-src
  'self'` (`server/http-server.ts:74-80`) narrows
  injection; it does not close cookie-use. Closes KNOWN
  seam "XSS can use the refresh cookie from the page".
  Oracle: a Layer 1 case that an unauthenticated page
  script cannot mint a live access token from the
  cookie alone
  Rank: 1L · II · C2
- token-exchange mints a session from an access token,
  so neither a chain's revocation nor its lifetime
  bounds one. `grantTokenExchange`
  (`api/authentication.ts:1346-1437`) takes an access
  token as its bearer, and an access token's jti holds
  no token document, so the revocation of the chain it
  came from and that chain's refresh lifetime do not
  reach it: an access token exchanged before it expires
  renews the session on a new chain, without end, until
  the logout-everywhere stamp, the credential it names
  replaced or revoked, or fifteen minutes with no
  exchange. Each exchange also lands an `issued` chain
  root (`issueTokenPair`, `:629`) whose refresh token
  nobody holds. Closes KNOWN seam "token-exchange renews
  a session with no refresh cookie". Oracle: after a
  chain's revocation, an access token minted on that
  chain is refused at the exchange door, and an
  exchange lands no token document that no one holds.
  Rank: 1L · II · C2
- An idea converts whatever its state. The conversion
  (`api/routes.ts:4385-4494`) latches the idea on the client's
  tag and runs one statement: the idea in order, the
  project and each baseline as declared geneses under the
  ids the client minted. Nothing reads the idea's state.
  An idea already promoted converts again: its row
  matches and is skipped, and a second project and its
  baselines land under their fresh ids; the answer is
  200 with the idea's head. An idea whose state is
  `deleted` converts too. A resent conversion with the
  same ids is refused only because the project's name is
  taken (409), when it latches the promoted head; one
  that carries its first `If-Match` meets the stale idea
  row first and answers 412. No test converts an idea
  that is not `approved`
  (`tests/api-idea-conversion.test.ts:108` seeds
  `approved`). The handler already reads the idea's head
  for its latch, and the latch holds that head through
  the statement, so the refusal can judge the head it
  read. Oracle: converting an idea whose head is not
  `approved` (promoted, deleted, or any other state)
  answers 409 naming the idea and stores nothing; an
  approved idea converts as today.
  Rank: 1L · IV · C1
- Immutable document types. A family declares itself
  immutable where it declares its conditional; every
  write is a genesis under the never-written latch, so a
  second write at a written name stores nothing (412 for
  a client's declaration, 409 for a handler's) and a
  retired name answers 410; DELETE answers 405; only
  erasure removes pairs (the physical-erasure bullet).
  Their consumers are the join documents:
  `postFlowWorkOrderDocumentOp` and
  `postFlowRecordDocumentOp` (`api/routes.ts`) land a PUT
  with no latch, so a second PUT at a join's name replaces
  what it joins. Oracle: a second PUT at a written join
  name stores nothing and answers 409 or 412.
  Rank: 1L · VI · C2
- A failed first load skips the `?instance=` scroll.
  `openRecord` scrolls once, after its `load`
  (`web-app/records/record-panel.ts:169-172`); when that
  load fails, the Try Again render (`retry` at `:303`) draws
  the rows and nothing scrolls to the linked one.
  Oracle: a Layer 2 test fails the first instances read,
  clicks Try Again, and finds the linked row in view
  Rank: 2 · I · C1
- A removed member invited again leaves their chat
  messages unnamed. The member map reads
  `memberships/?state=accepted` and `?state=removed`
  (`client/members-union.ts:83-98`, `:115-128`). An
  organization admin may invite a removed member again
  (`api/memberships.ts:154-155`): the seat's head is
  then `pending`, later perhaps `declined` or
  `revoked`, and neither view serves it
  (`api/membership-gate.ts:53-56`), so `memberName`
  throws `memberName: unknown member <id>`. In a chat
  that holds a message of theirs the read cannot paint
  (`web-app/workbox/work-order-chat.ts:315-320`): the
  list stays as it was and each ring toasts those
  words. Send paints before it PUTs (`:465`), so it
  sends nothing and toasts the same. A work order's
  History has the same hazard
  (`web-app/app/presenters/workbox-detail.ts:798`). No
  transition leads from `declined` or `revoked` back to
  `removed`, so after a decline it lasts until an
  invitation is accepted. Inviting them again replaces
  their seat's kept member PII with the one the
  invitation writes. Oracle: a chat message or a
  transition whose writer was removed and invited again
  reads "Former member", and the chat takes a send
  Rank: 2 · I · C2
- A dragged objective slider's readout speaks a second
  voice: `web-app/projects/project-panel.ts`'s input handler
  writes `sign + String(v)` (ASCII `-100`) where the
  presenter paints `formatSigned`'s U+2212 `−100`, so
  K13's row reads `-100` until the save re-renders it.
  Oracle: a Layer 2 test that drags a `.baseline-slider`
  to its minimum and reads `.slider-value` as
  `formatSigned(-100)`
  Rank: 2 · III · C1
- Header badges and the work order link button clip no
  id. The work order box's `Work order` badge
  (`presenters/workbox-detail.ts:417-424`) and the record
  panel's `.record-wo-link` button
  (`presenters/record-detail.ts:607-617`) hold an id
  much longer than 22 characters at full width; nothing
  bounds them for `.displayed-id`'s `max-width: 100%`.
  Oracle: a 64-character id in either renders within its
  container at 320px, with an ellipsis
  Rank: 2 · III · C1
- R6 and R7 against the constraint editor. R6 holds in
  a stronger form: no picker renders for
  `select`. R7's primary clause is false: `regex` is
  always offered and a second pick adds a second row
  (`web-app/app/presenters/record-detail.ts:825-858,
  888-896`), and the three constraint maps accept
  duplicates (`api/validators.ts:2640-2656`,
  `:2745-2761`, `:2867-2881`). The walk decides whether
  that is a defect; the pins
  (`tests/presenter-record-detail.test.ts:122`, R7;
  `:141`, R6) make any rewrite honest
  Rank: 2 · IV · C1
- Toast doubled live region and tab order.
  `ensureContainer` appends last in tab order and sets
  `aria-live=polite` (`web-app/app/toast.ts:94-104`);
  each toast is also `role=status` (`:117-119`).
  An accessibility precondition (the Office of the
  Interface), unmeasured. Oracle: tab from the last page control
  reaches the live toast's dismiss; one live region,
  not two
  Rank: 2 · V · C1
- The two id links show no affordance and no arrival.
  The Instance badge
  (`web-app/app/presenters/workbox-detail.ts:512`)
  looks like the unlinked Work order badge, and a linked
  `Parent token` (`presenters/identity-tokens.ts:27`)
  like an unlinked one; nothing marks the token row a
  jump lands on or the instance row `?instance=`
  scrolls to. The spec rejected one badge everywhere
  because it "hides which ids are clickable". A
  design-system call; `.token-row:target` on a token
  background is the cheapest step. Oracle: a linked id
  differs in computed style from an unlinked one beside
  it, and the jumped-to row from its siblings
  Rank: 2 · V · C1
- Inbox rows wrap at desktop width. At 1280×800 a
  "Customer Onboarding" card grows from 92px to 116px
  tall because the flow name and the `Work order` label
  both break (`web-app/app/presenters/workbox-inbox.ts:129`,
  `:200`). A nowrap fix overflowed at phone widths, so
  it needs its own small design. Oracle: a Layer 2 test
  reads every inbox card one line tall at 1280×800 and
  `scrollWidth <= innerWidth` at 320px
  Rank: 2 · V · C2
- The dashboard scrolls sideways from 768 to 1148 px.
  Its page is 1149 px wide there, sidebar included, and
  one column is not enough: at 768 that is 805. Three
  rules change together, and the widths are measured
  again: the two-column gate at 768
  (`web-app/app/styles/pages-dashboard.css`); the restack
  of the score row, which stops at 767
  (`.objective-aggregates-card .score-row`,
  `web-app/app/styles/responsive.css`); and the drill
  row's fixed tracks from 768 up, `16.5rem 110px
  minmax(0, 1fr) 9.5rem` (`.objective-drill .score-row`,
  `web-app/app/styles/components-metrics.css`). Oracle:
  `tests/browser/window-width.test.ts` finds the
  dashboard no wider than its window at 768 and 1024
  Rank: 2 · V · C2
- The flow designer's Record select is squeezed at 900 px.
  From 900 px the header row stays on one line
  (`web-app/app/styles/pages-flow-detail.css`), and there
  the Record select shrinks to 128 px and cuts its
  record's name off. Its header test stops at 800.
  Oracle: `tests/browser/flow-canvas-box.test.ts` 'the
  designer header keeps its controls whole in a narrow
  window' at 900 finds the select as wide as its name
  Rank: 2 · V · C1
- A latched write aligned to RFC 9110 §13.1.1. When
  its `If-Match` fails, the RFC lets the origin answer
  2xx if it can verify that the requested state change
  has already succeeded: a lost response, or a
  compatible change by another agent. Otherwise it
  answers 412. The statement decides stale before
  matched, row by row
  (`rawOutcome`, `shared/ledger-statement.ts:198-230`;
  `api/ledger-statement-sql.ts:148-180`), pinned by
  'stale still beats matched and land'
  (`tests/ledger-store.test.ts:1155`,
  `tests/pg-ledger-store.test.ts:1545`). Only a PUT or
  DELETE row can match its head. A stale row refuses
  the statement; otherwise a matched row is skipped and
  the rest land, unless no document row — a row that
  carries a latch — lands, and then the statement
  stores nothing, the received pair included. A
  statement of blind rows has no document row, so it
  stays all-or-nothing
  (`reportedOutcome` and `isDocumentRow`,
  `shared/ledger-statement.ts:235-256`;
  `api/ledger-statement-sql.ts:184-202`). The
  message-plane spec keeps stale before matched
  (Decision 2,
  `docs/superpowers/specs/2026-09-23-message-plane-design.md`),
  so a resent in-order PUT whose latch names the
  head's predecessor answers 412 even when that head
  is its own first attempt and holds its state. No
  client sends one today: the 412 loops read a fresh
  head and latch, and no `fetch` times out. "API
  retries, unified" makes it reachable, because a
  PUT resent after an unknown outcome would answer
  412 to its own success. How far to align is this
  bullet's brainstorm to decide.
  - The narrowest reading answers 200 with the head's
    response when the head supersedes the latch and
    holds the request's state.
  - The widest answers 200 whenever the head holds
    the state. It hides an intervening writer, and it
    answers an invented or foreign latch with 200.
  The alignment is one branch in the classifier, in
  both backends, and nothing else moves;
  a create resent after a lost response is a declared
  genesis the narrowest reading would answer 200
  (`docs/superpowers/specs/2026-09-25-state-by-put-design.md`
  §10). The gate checks only a latch's presence and
  form (`preconditionRefusal`, `api/api.ts:227-301`),
  and the flow PUT does not re-read the head to
  refuse its latch (`postFlowDocumentOp`,
  `api/routes.ts:1362-1388`). Both head reads carry
  the head's response and method, all the widest
  reading compares: `headed`
  (`api/ledger-statement-sql.ts:68-87`) and the memory
  `Head` (`shared/ledger-statement.ts:73-81`, filled by
  `documentRowsOf` and `headsOf`,
  `api/backend-memory.ts:421-480`). The
  narrowest also compares the head's `supersedes`,
  which neither selects today. The statement keeps its
  fifteen parameters. Lands no later than the retries
  bullet.
  Oracle: a Layer 1 test resends a landed in-order
  PUT with its original `If-Match` and gets 200 with
  the landed pair's `etag`, and `./bin/test postgres`
  pins the same on the table
  Rank: 2 · VII · C2
- API retries, unified — the client resends by two
  unrelated mechanisms spread across its files, and leaves
  the commonest failures unhandled. Contention: flow PUT
  (`putFlow`, `client/flow-mutations.ts:526-560`,
  `MAX_PUT_ATTEMPTS = 3` at `:451`) and flow undo
  (`postFlowUndo`, `web-app/app/flow-operations.ts:740-776`,
  `MAX_UNDO_ATTEMPTS = 3` at `:721`) each hand-roll a loop that
  absorbs a 412, rebuilds the body against the fresh head,
  and resends, sharing only `jitteredBackoff`
  (`client/request-context.ts:373`). Auth recovery,
  at two layers: on a 401 the facade refreshes once,
  single-flight, through a raw `fetch` and resends once
  (`exchangeOnce`, `client/http-facade.ts:448-502`),
  while `withAuthRecovery` does the same above it
  through `postSessionRefresh`
  (`client/request-context.ts:391`, called at `:248`;
  `client/session-refresh.ts:15`); boot
  refreshes three times more (`web-app/app/app-boot.ts:291`,
  its 403 fallback at `:304`, and `:423`), and an
  accepted invitation re-mints its claims
  in two attempts, no loop (`remintSessionClaims`,
  `client/invitations.ts:369`). Unhandled: a
  `fetch` that rejects — a dropped connection surfaces as
  a raw `TypeError`; a request that never answers — no
  `fetch` in the client but the notification stream's
  open carries a timeout or an abort signal (the
  keeper's, bounded at `NOTIFICATION_HEAD_TIMEOUT_MS`,
  5 s, passed by `GETStream`,
  `client/http-facade.ts:576-581`, through
  `exchangeOnce` into `exchange`, `:336-359`); a 429 —
  the throttle sends no `Retry-After`
  (`server/http-server.ts:429-433`) and every verb but
  the stream throws it like any failure; a 502, 503, or
  504 to any verb but the stream; and an error
  body that is not JSON — `answered` reads every
  failure as `{ error }`
  (`client/http-facade.ts:208-226`), so a proxy's HTML
  error page finds no `error` and surfaces as an
  `HttpMessageError` ('queried value does not exist',
  `shared/http-message/field-value.ts:88-95`) that
  hides the status. One retry policy, in one place in the
  client: every request under a timeout; backoff with
  jitter, capped, never infinite; more attempts than
  today's three, the spec naming the count and what
  justifies it; and the verb decides what may be resent
  after an unknown outcome (RFC 9110 §9.2.2) — GET, PUT,
  and DELETE may, since a PUT that changes nothing lands
  nothing (the ledger statement), while a POST or PATCH
  may only after an answer that proves nothing landed
  (401, 412, 429). A
  resend is the same operation and keeps its
  `operation-id`; the throttle sends `Retry-After` and the
  client honors it. Oracle: a facade test over a scripted
  transport — a rejection, a stall, a 429 with
  `Retry-After`, a 503, an HTML 502 — asserting the
  attempts, the delays, and that a POST with an unknown
  outcome is never resent. A latched save answers 412,
  and an error carries its response
  (`RequestError.response`, `shared/http-errors.ts`),
  yet an edit form that is refused keeps the stale head
  (`web-app/ideas/idea-panel.ts`,
  `web-app/projects/project-panel.ts`,
  `web-app/records/record-panel.ts`, and
  `web-app/organization/index.ts`), and while the form
  stays open a ring is held too, so every retry in it
  refuses, ring or not; closing it reads again where a
  ring came, else a reload is needed; the members page
  reads the member again when its form closes after a
  failed save (`reportSaveFault`,
  `web-app/members/member-panel.ts`), and a refused
  confirm on a panel reads that panel again at once; a
  read that a ring starts and that fails surfaces through
  the unhandled-rejection floor (`initErrorSurfacing`,
  `web-app/app/error-helpers.ts`), not `reportFault`
  (ideas, projects, members, and identities): the toast
  appears, but without the gesture's name, and the panel
  keeps its last paint until the next ring; the
  drag reorders keep the stale head too, and surface
  nothing on a refusal (ideas,
  projects, records, organization); the
  flow save's per-attempt read and `postFlowUndo`'s
  read-on-412 are the model; and a held-item miss also
  says nothing: a drop's handler returns when the item
  it held is gone (`web-app/ideas/index.ts:344`,
  `web-app/records/index.ts:229`,
  `web-app/projects/index.ts:297`,
  `web-app/organization/index.ts:333`), as do the
  objective
  reactivate and archive clicks
  (`web-app/organization/index.ts:401`, `:575`) — no
  error, since a ring's repaint landing mid-gesture has
  already resolved the list and a drop reverts visually,
  but nothing tells the person the gesture did nothing.
  The writer's own write is one such ring: its tab paints
  it at once by the local send and again when its stream
  rings for it, a moment later (the bell reaches the
  browser spec, Decision 11), so a person's next gesture
  can meet the echo of their last, which is accepted;
  `postInvitationDecline` latches with no 412 recovery
  (`client/invitations.ts:444`), and the workbox's work
  order box sends every 412 into the instance-conflict
  recovery, a stale work-order tag on a pure move
  included, its `conflictNotice` state outliving a
  refresh (`web-app/workbox/work-order-box.ts`,
  `#transition` and `#recoverFrom412`)
  Rank: 2 · I · C3
- The Workbox GETs one history for every work order to
  color its rows. Once the first lists paint,
  `loadStepTimes` (`web-app/workbox/index.ts:380`) asks
  `getStepTimes` (`web-app/app/workbox-step-times.ts:58`)
  for each step's usual time, and that issues one
  `work-orders/:id/versions/` GET for every work order
  of each flow that has an open row (`:69`), archived
  ones included. Measured in Chrome on the mock seed,
  2026-11-30: one load made 182 API requests, 146 of
  them those GETs, so the count grows with every work
  order a flow has ever had. The GETs are asynchronous:
  they start after the paint and run together, and the
  page is ready without them, so a slow answer delays
  only the tint. Flow Statistics GETs the same way
  (`web-app/app/flow-stats.ts:60`), on a page opened
  far less often. The answer is held in a module-level
  `stepTimes` (`web-app/workbox/index.ts:132`) that no
  change notice refreshes, and only the first lists
  paint asks for it (`:372`), so a first lists GET that
  fails or is superseded leaves the rows on the fixed
  days for the life of the page. Bounding it wants its
  own design: GETs bounded to the stats window, or one
  aggregate the server derives from the ledger. Oracle:
  a Layer 2 test counts the requests one Workbox load
  makes on the mock seed and finds a number that does
  not grow with a flow's archived work orders; a second
  fails the first lists GET, answers its retry, and
  finds the rows marked by their steps' usual times
  Rank: 2 · XII · C2
- A plain member edits their own contact details.
  A plain member has no page on which to edit their own
  contact details: the Members panel offers them no
  Edit, and its save writes the profile first, which
  only an organization admin may. The door is built:
  `identities/:id/invitations/:membership-id/pii`; the
  entry is the page. On an accepted seat the page offers
  the member their edit and their removal; a former
  member, and the person a declined or a revoked
  invitation names, reading and removal and no edit; the
  person a pending invitation names reading alone. A
  removal does not bind the organization. Oracle: a red
  browser pin that a plain member edits their own phone
  from the page and the door's GET serves it, that a
  former member reads and removes and is offered no
  edit, and that the Members panel still offers a plain
  member no profile field.
  Rank: 3 · V · C1
- A chat message names a document by a short reference.
  The operator placed this here on 2026-12-18, out of
  the "Chats" brainstorm
  (`docs/superpowers/specs/chats-design.md`, Non-goals).
  As GitHub's `#12` names a pull request, a reference
  typed in a message renders as a link to a work order,
  a record, an idea, a project, a flow, or an
  objective. The Markdown library takes it: a micromark
  syntax extension of some fifty lines, run at
  micromark 4.0.3, turned `#name` into a link and left
  headings, code, links, and `a#b` alone; its token
  names must not be micromark's own, `reference` among
  them. Its brainstorm settles what the library cannot:
  an identifier is sixteen random bytes
  (`generateIdentifier`, `shared/identifier.ts:81`), not
  a short number, so what a person types after the
  mark, how it names its kind, and what a reference
  shows to a reader who may not see its document.
  Oracle: a message holding a reference renders a link
  to that document's page; the same text inside a code
  span, inside a link, and mid-word renders as typed
  Rank: 3 · V · C2
- Instances and bound work orders name the record-type
  version they were written against. An instance's state
  is `{ id, organization_id, record_type_id, values }`
  (`instanceStateOf`, `api/routes.ts:3436-3447`); it gains
  `record_type_etag`, the type's head etag when the
  instance's version landed, beside `record_type_id`,
  which stays, so the body keeps every id in its path. A
  bound work order's version carries `instance_id` and
  `record_type_id` (`api/work-order-version.ts:39`,
  `:70-76`, `boundVersion` at `:289-311`); it gains
  `record_type_etag`
  beside `record_type_id`. Oracle: an instance's GET and a
  bound work order's GET each carry `record_type_etag`
  equal to the record type's ETag at the write that
  produced that version, and a later type write leaves
  the older version's `record_type_etag` unchanged.
  Rank: 3 · VI · C2
- Class the ideas-list drop indicator. The walk of
  the build "Bind a genesis instance before WB11
  submit" (31 Oct) scored D37 BLOCKED: `buildIndicator`
  (`web-app/app/drag-reorder.ts`) returns an unclassed
  inline `div`; compositor 4px `pointermove`s could
  not query a hysteresis flip. Oracle: the
  `drag-reorder` drop indicator has a class the walk
  can query (name `.list-drop-indicator` unless a
  later brainstorm picks another) whose rule in CSS
  carries its height, color, radius, margin, and
  `pointer-events`;
  `buildIndicator` writes no `el.style` (AGENTS.md:
  no inline styles — the CSP does not catch a CSSOM
  write); a Layer 1 pin asserts the class and an
  empty `style` attribute; a later walk can witness
  D37's live flip.
  Rank: 4 · III · C1
- The context is the one source of `operation-id`, by
  the message-plane spec
  (`docs/superpowers/specs/2026-09-23-message-plane-design.md:534-541`),
  yet the server reads and mints it elsewhere. Two
  handler calls read the raw
  header with `?? ''` (`api/api.ts:1187-1189`,
  `:1456-1458`) after the gate has required it
  (`:506-515`), and `headerFieldsWithOperationId`
  (`api/message-pair.ts:235-246`, called at `:361`) adds
  an `operation-id` line to a request the server forms
  itself. On the client, the raw token verbs take
  `operationId: string | undefined`
  (`client/http-facade.ts:322`, `:342`, `:366`, `:389`)
  and send no id when it is undefined, a branch no caller
  reaches. Oracle: no `?? ''` reads `operation-id` under
  `api/`, `headerFieldsWithOperationId` is gone, and the
  raw verbs take a `string`.
  Rank: 4 · III · C1
- A received POST or PATCH names the root, not the head
  it acted on. By design a received POST or PATCH
  names the head its `If-Match` named — the state it
  acted on — and a creating POST the root, so
  `supersedes` means one thing on every pair. The
  statement instead names the head at the
  pair's own `(path, name)`, or the root
  (`COALESCE(s.head_id, …)`,
  `api/ledger-statement-sql.ts:118-119`), and an
  operation stores at its operation path
  (`pathAndNameOf`, `api/path-and-name.ts:14-41`), where
  no PUT or DELETE lands, so every received POST and
  PATCH names the root whatever its `If-Match` said.
  SCHEMA.md calls `supersedes` the lineage and the root
  the predecessor of a genesis (§4) and says nothing of
  a received pair. Owner call: carry the latch into
  `supersedes`, or rule that a received pair names its
  own path's head and say so in SCHEMA.md. Oracle: a
  received in-order POST's `supersedes` equals its
  `If-Match`, or SCHEMA.md states the rule and a test
  pins the root.
  Rank: 4 · III · C1
- The memory backend hashes each row through
  asynchronous digests, and a synchronous SHA-256 would
  cut what a seed costs. Classifying a statement takes
  five SHA-256 digests a row (`shared/pair-root.ts`,
  `shared/digest.ts`), each a hop to the runtime's
  blocking pool and back. Measured 2026-11-24 at
  `04331e858`, under the suite lock on four workers, two
  pairs in both orders, 5,096 tests passing in every
  run: `./bin/test` took 60.9 s and 60.4 s as it stands
  (245 s of CPU) and 52.3 s and 52.0 s (203 s) with the
  memory backend's row hashes taken from `node:crypto`'s
  `createHash` — 0.86 of the time, 8.6 s a run. The
  variant was for measuring and is not kept: a
  server-side module made the digests, and the memory
  backend handed them to `classifyStatement` over the
  same bytes. Its cost is a second product `node:`
  import beside `server/scrypt-hash.ts` (AGENTS.md,
  `### node:crypto scrypt`, whose counts it changes), and
  it must stay out of `shared/digest.ts` and everything
  the client reaches
  (`tests/client-import-graph.test.ts`). A repeat on the
  same SHA replays, so the saving is one real run a
  commit. The operator held it on 2026-11-23 ("hold
  node:crypto") and, shown this measurement, asked for it
  to be listed here. Oracle: the hashes the memory and
  Postgres backends store stay equal, the client's
  import graph stays free of `node:`, and `./bin/test`
  measured the same way takes at most 0.86 of its time
  before
  Rank: 4 · XI · C1

## Eventually

Everything else: fixes at harm 2 and below,
capabilities, work that waits on a trigger or a
measurement, and internal work.

- Tie the sign-in rehash to the head it verified.
  Sign-in's rehash (`authorizePassword`,
  `api/authentication.ts:1937`, its `$pbkdf2-sha256$`
  branch at `:1998-2003`) verifies one password head and
  lands a new `set` under a fresh id, and no row of its
  statement ties the write to the head it verified, so
  a revocation that lands between the verify and the
  statement is outranked by ledger order, and the
  person signs in anyway. Trigger: before any change
  that leaves a live verifier older than the registered
  hasher. Today both product hashers are scrypt
  (`server/boot.ts:204`, `server/postgres-seed.ts:95`),
  so no seeded database holds a head that takes the
  branch. Oracle: a revocation landing between the
  verify and the statement still refuses the next
  sign-in. The rank is the operator's to change.
  Rank: 1L · II · C2
- A click right after an in-page navigation is lost.
  `@view-transition { navigation: auto }`
  (`web-app/app/styles/base.css:128-130`) opens every
  same-origin navigation the page starts itself (a
  link, the login's `location.assign`) with a
  cross-document view transition, and while it runs
  Chrome hit-tests every pointer event to `<html>`: a
  press on Sign out landed `pointerdown`, `mousedown`,
  `mouseup`, and `click` on `HTML`, no handler ran, and
  no request left. Hover and wheel land there too; keys
  and inserted text reach the focused element. Measured
  on Chrome 157, 16 cores, idle (2026-11-24): the
  transition reveals at about 14 ms after the page's
  time origin and finishes at 261–293 ms, where
  page:ready lands at 110–154 ms, so for 200 to 300 ms
  after the page looks ready a person's click is
  dropped without a sign; under load the transition,
  driven by frames, runs longer. The browser suite's
  pointer input waits it out
  (`tests/browser/fixtures.ts`, `viewTransitionSettled`;
  'sign-out pressed inside a view transition bounces
  both tabs' in `tests/browser/two-jars.test.ts` is red
  without the wait); a person does not. Undecided, for
  the operator: keep the transition, shorten it, or let
  input through it. Reduced motion's `animation: none`
  (`base.css:162-170`) leaves the window unmeasured.
  Oracle: a Layer 2 test that, after a page-initiated
  navigation, sends raw `Input.dispatchMouseEvent`
  presses and releases at a control's center (past the
  fixture's wait) from `pagereveal` on, and reads how
  long after it the first one runs the control's
  handler; it asserts that window is no longer than the
  bound the operator rules, red today at any bound
  under about 250 ms idle.
  Rank: 2 · I · C1
- Objective lifecycle history compares two clocks:
  `revision.at` is client-minted while the lifecycle `at`
  is the server-stamped pair fact. A browser clock ahead of
  the server can invert them and throw, so the History
  modal fails to open with an error toast instead of
  rendering —
  `client/objectives.ts:268`, `:302` (the revision's
  `nowUtc()`), `web-app/projects/project-panel.ts:957-1020`,
  and the throw at
  `web-app/app/presenters/project-score-history.ts:206-211`
  Rank: 2 · I · C1
- `subscribeOnce` guarantees "never two" live subscriptions,
  not "always one": a bell arriving between teardown and
  re-arm is dropped, leaving an empty list page blank.
  Needs two bells inside one
  fetch window; a pending flag would close it but
  reintroduces the shared state the design avoids —
  `client/channels.ts:109-120`
  Rank: 2 · I · C1
- The records list's steady-state subscribe is
  fire-and-forget. `subscribeRecordChanges(async () => {
  … await getRecords … })` (`web-app/records/index.ts:
  118-127`) has no error handler, where
  `subscribeOnce`'s four `onEmpty` inits have one.
  Oracle: a failing re-GET on
  the records list renders Try Again, zero unhandled
  rejection — the same pin shape as
  `tests/ideas-empty-subscribe.test.ts`
  Rank: 2 · I · C1
- Four panel doors are unpinned. A panel closed
  outside `withPanelOpen` must not hand the next
  empty-canvas click or delete the viewBox it saved on
  open, at four doors: `handleAddNodeAtPosition` writing
  `isPanelOpen: false` by hand
  (`web-app/flows/detail.ts:608`),
  `refreshFlowFromServer` dropping the panel when a
  cross-tab edit removes its selection (`:1966-1970`),
  undo and redo committing `applyServerGraph`
  (`web-app/app/flow-operations.ts:707-709`), and a
  close under Auto Fit, where `applyPanelTransition`
  returns null (`web-app/app/flow-designer-actions.ts:484`).
  The transitions key on the snapshot's own previous
  open flag (`wasOpen`,
  `web-app/app/presenters/flow-designer.ts:418`), so a
  close the snapshot already holds restores nothing and
  the next open recaptures the camera — by reading, not
  by test. Two loose ends: `handleUndo` and
  `handleRedo` leave `panelStateRef.open` true
  (`web-app/flows/detail.ts:357`, `:373`), and the
  inline close sites still bypass `closePanel()`
  (`:1414`, `:2157`). Oracle:
  one Layer 2 test per door in
  `tests/browser/canvas-pan.test.ts` — with Auto Fit
  off, open a node's panel; then port-drag a new node,
  apply a cross-tab edit that removes the selection,
  undo the open node's creation, or close the panel
  under Auto Fit and switch it back off; zoom in once
  and click empty canvas — each keeping the zoomed
  camera
  Rank: 2 · I · C1
- The top-bar bell keeps its invitation count after a
  refused accept until the next navigation: notifying
  would re-run the page's pending-only refresh and drop
  the row V10 must show. Oracle: after a
  refused accept the bell's count matches the pending
  list, and V10's row still shows
  Rank: 2 · I · C1
- The Add-Member dialog keeps its AI model across a
  reopen: `clearAddMemberFields` resets every field but
  `#ai-model` (`web-app/members/index.ts:529-535`).
  Oracle: reopening
  the dialog after an AI create shows the Model picker
  at its placeholder
  Rank: 2 · I · C1
- A whitespace-only name passes the members page check
  (`web-app/members/index.ts:750` and `:794` test the
  untrimmed value, then trim), so the page sends it and
  the server refuses it with the name rule's 400
  (`AI_MEMBER_NAME_REFUSED`, `SERVICE_MEMBER_NAME_REFUSED`,
  `shared/text-rules.ts`). Oracle: the page checks the
  trimmed values.
  Rank: 2 · I · C1
- Create a new record instance at its first Save.
  "New instance" on the Records page sends the creating
  PATCH (`putRecordInstance`) on the click
  (`handleNewInstance`,
  `web-app/records/record-panel.ts:675-709`), and Cancel
  only returns to reading (`:586-591`), so a cancelled
  instance stays stored, written without the person
  asking to keep it. Mint the id on the click and send
  the creating PATCH on the first Save; TEST-PLAN R17
  and R18 move the 201 to the Save. Oracle: a Layer 1
  pin, 'a cancelled new instance writes nothing',
  counts no request with
  `tests/fixtures/recording-fetch.ts`.
  Rank: 2 · I · C1
- Other routes into a stuck canvas gesture.
  `bindInteractions`
  (`web-app/app/flow-interactions.ts:418`) listens for
  no `pointercancel` or `lostpointercapture`, and its
  `pointerup` handler returns early when no
  `svg.flow-canvas` is in the wrap (`:711-712`), so a
  gesture that ends with no pointer-up reaching the
  canvas leaves the machine mid-gesture, where it
  ignores Space and every pushed state. Undo and Redo
  by keyboard mid-drag (`web-app/flows/detail.ts:376`,
  `:392`, bound at `:2094`) build from the presenter's
  snapshot, which holds the gesture-start state. Both
  were read, not demonstrated. Oracle: a Layer 2 test
  ends a node drag with no pointer-up reaching the
  canvas, presses Space, and finds pan toggled and no
  move stored that the person did not finish; a
  second presses Undo mid-drag and finds the same.
  Rank: 2 · I · C1
- A ring during a flow-stats drag ends the drag. Every
  repaint of the stats aborts the last render's
  listeners (`web-app/flows/stats.ts:266-267`), the
  window's `pointermove` and `pointerup` among them
  (`web-app/app/flow-stats-pan-zoom.ts:158-217`), so a
  ring that lands while the person pans with Auto Fit
  off stops the pan mid-drag: the rest of the drag moves
  nothing. It predates the bell; the bell makes any
  writer in the organization its trigger. Oracle: with
  Auto Fit off, a ring during a stats-canvas drag leaves
  the canvas panning until the release
  Rank: 2 · I · C1
- The first deploy measures the stream caps' numbers.
  The bell reaches the browser spec's ruling 8 set 16
  streams per identity, 1024 per process, and a 20 s
  heartbeat, provisional until the first deploy measures
  them. Every navigation closes a stream and opens
  another, and a closed tab frees its place only when
  the origin learns of it: at once if Render's edge
  passes the disconnect on, at the next heartbeat's
  failed write if the edge closes the connection, and
  not before `exp` if it does neither, which would
  refuse a person who merely clicks through pages. The
  same deploy measures how long a restart takes against
  the client's reopen patience, three failed opens.
  Oracle: a closed tab frees its place within one
  heartbeat on Render
  Rank: 2 · I · C1
- A workbox opened by its address on a phone loses its
  arrival scroll. `workbox?id=<id>` opens the box at
  once, and `onWorkOrderOpened` scrolls it into view
  (`web-app/workbox/index.ts:706-709`) while the lists
  above it are still empty; the first lists paint then
  pushes the box below the fold. Measured at 375×800:
  the box sat 2331 px down with `scrollY` 0 at ready. It
  predates the bell; no ring is needed. Oracle: at
  375×800, `workbox/index.html?id=<id>` shows the box in
  view after the first lists paint
  Rank: 2 · I · C1
- The invitations page's refresh guards nothing. The
  change subscription calls it as `void refresh()`
  (`web-app/invitations/index.ts:97-99`, `:109-113`), so
  a read that rejects there is an unhandled rejection:
  the surfacing floor toasts it
  (`web-app/app/error-helpers.ts:131-148`) and the last
  paint stands, with nothing to retry. Two refreshes
  that overlap have no order, so the last to answer
  paints last, even where it was read first, and one in
  flight replaces a row `repaintChanged` painted in
  place (`:171-177`). Each is one list read and two name
  reads a row (`readInviteeRows`, `:65-80`), never
  coalesced, and an accept or a decline runs it on the
  verb's own notify and again on the stream's echo of
  that write (`client/channels.ts:59-64`). The order is
  "A subscriber guards no read in flight" on this page.
  Oracle: a ring whose read rejects leaves the page
  saying so, with a way to retry; a ring that arrives
  while a refresh is in flight starts no second read
  beside it, and one read follows the first
  Rank: 2 · I · C1
- A forgotten password's request is charged to no one.
  Its body is bounded (`AUTHENTICATION_BODY_MAX_BYTES`,
  `server/http-server.ts`), and its headers and address
  only by the server's own limit on headers, so an ask
  for an account's address stores what ARCHITECTURE.md
  `## KNOWN seams` says, in the write budget's table,
  three times an hour for each such address; an ask for
  any other address, an invited person's who has set no
  password among them, stores nothing. Refusing long
  headers there (431, RFC
  6585 §5) is the next step if it is ever used. Oracle:
  a forgot-password ask whose headers pass a bound is
  431 and stores nothing.
  Rank: 2 · I · C1
- Forgot password mails an account's address three
  times an hour and has no count by the day
  (`FORGOT_MAIL_LIMIT`, `api/mail.ts`), so anyone who
  knows the address can have it sent 72 reset mails a
  day. A client's own accounts, ten sign-ups a day
  (`SIGN_UP_CLIENT_LIMIT`, `server/throttle.ts`), can
  each be sent 72 and report them as unwanted, on the
  `password-reset` stream every account's reset shares,
  with no stranger mailed. A count by the day for an
  address would cap the volume; it would not stop a
  complaint. Oracle: a forgot ask for an address mailed
  its day's count is refused and mails nothing.
  Rank: 2 · I · C1
- A tab in a bio is refused. `bioOf`
  (`shared/text-rules.ts`) judges each line for
  formatting characters, and a tab is a control
  character, so a bio pasted with one is 400 `a bio is
  at most 2,000 characters, with no formatting
  characters`, which does not say why. Oracle: a PII PUT
  whose bio holds a tab lands it as sent.
  Rank: 2 · I · C1
- An idea converted on a Pacific evening starts
  tomorrow. `isoDateOnly` (`web-app/ideas/convert.ts`)
  stamps the project's `start_date` and
  `target_end_date` with `toISOString().slice(0, 10)`,
  the UTC date. Oracle: a conversion at 18:00 in
  `Pacific/Honolulu` starts on that day's local date, a
  test under `tests/tz/`.
  Rank: 2 · I · C1
- An accept that races a revocation and a removal
  answers 500. The accept reads the membership head,
  then the seat's member PII. A revocation and the
  person's own removal that both land between the two
  reads leave it a removed document on a seat read as
  pending; the handler throws as for the store's fault,
  where the stale `If-Match`'s 412 is the true answer.
  Nothing is stored. Oracle: a memory pin that pauses
  the accept between its two reads, lands the
  revocation and the removal, and is answered 412.
  Rank: 2 · I · C1
- A live update drops the caret in the open accept
  form. A ring repaints the invitations list, and the
  open accept form with it
  (`web-app/invitations/index.ts`, `rerender`). The form
  keeps what was typed and the field that held focus;
  the caret's place, a selection, and an IME
  composition are lost, because the field is drawn
  again. Oracle: a browser pin that types in a field,
  takes a ring, and reads the same `selectionStart`.
  Rank: 2 · I · C1
- A refusal for an accept form no longer open is
  dropped. An accept's PUT is in flight for one card;
  the person opens the form on another card, or
  cancels; the PUT is then answered 400 naming a field.
  `refuseField` finds no form of that id and does
  nothing, and no toast takes its place, so the person
  is told nothing of the refusal
  (`web-app/invitations/index.ts`, `sendAccept`).
  Oracle: a browser pin that replaces the open form
  while its accept is held, answers it 400, and reads
  the refusal's words on the page
  Rank: 2 · I · C1
- A fill that fails for an abandoned Accept still
  toasts. Accept is pressed on one card and then on
  another; the first card's fill read fails, with an
  answer other than 404, 410, or 403 (which fill four
  empty fields) or with none, after the second's form
  has opened. The press's own `catch` toasts "Failed:"
  over a form that read is no part of
  (`web-app/invitations/index.ts`, `onListClick`).
  Oracle: a browser pin that fails the first press's
  fill after the second's form opens and reads no toast
  Rank: 2 · I · C1
- A confirm left open across another person's sign-in
  acts as that person. A tab holds its access token in
  memory, and the refresh token rides the browser's one
  cookie (`web-app/app/server-core.ts`,
  `setCookieSession`). Another person who signs in at
  another tab of the same browser replaces that cookie,
  and the open tab's next 401, at the latest once its
  access token expires (15 minutes or less), refreshes
  into the new person's token: the 401 recovery installs
  what the refresh answers and compares no identity
  (`exchangeOnce`, `client/http-facade.ts`), and no page
  reloads, signs out, or repaints for the new person
  (the one `storage` listener, `web-app/app/state.ts`,
  hears the sidebar alone). The Identities page's Remove
  PII guards on the identity it loaded and deletes the
  one the session names at the click (`performRemove`,
  `web-app/identities/identity-panel.ts`): a 412 under
  the old head where the new person's identity PII
  stands, a 404 where it was never written, the
  already-removed 204 where it was removed (which toasts
  "Personal information removed"), the self-only 403 on
  the old path, the organization fence's 403 where the
  new person has no seat, or, after a read again,
  "Remove PII offered on another identity" as a toast;
  nothing is removed. The Members detail's Remove
  (`performRemove`, `web-app/members/member-panel.ts`)
  sends the seat's removal under the new person's token:
  refused unless they hold the `admin` role in that
  organization, and landed in their name where they do.
  Every write the tab sends after the swap goes as the
  new person; the two confirms are where it was found.
  Read from the code, not yet pinned. Fix: the 401
  recovery treats a refreshed token whose subject is not
  the dead token's as a session ended, and sends the tab
  to sign in.
  Oracle: a pin of the transport whose dead token names
  one identity and whose refresh answers another's: it
  installs no token, sends no second request, and
  navigates to sign in
  Rank: 2 · I · C1
- A subscriber guards no read in flight. A ring starts
  a read of every page's list whatever is already in
  flight (`refresh`, `web-app/ideas/index.ts`; the
  members page's `rereadMembers`), so two rings a fold
  apart can overlap, and the last answer to land paints
  last, even where it was read first. The six panels
  `RingReader` (`web-app/app/ring-reader.ts`) reads for
  are guarded; the lists, and the pages with no panel,
  are not. The subscription API is void callbacks across
  every page, so the guard is one rule for all of them.
  Oracle: a ring that arrives while a
  subscriber's read is in flight starts no second read
  beside it; one read follows the first
  Rank: 2 · I · C2
- A page that subscribes after its first read loses a
  ring that lands in between. The members page
  subscribes inside `loadInto`'s `onData`, after
  `getMembers` and the profile round trip
  (`web-app/members/index.ts:207-211`), the records list
  after its load's `getRecords`
  (`web-app/records/index.ts:167`), and the ideas list in
  `onIdeasLoaded` (`web-app/ideas/index.ts:251`); a
  write that commits after the read was answered and
  rings before the subscription reaches no subscriber,
  and the page stays stale until the next ring. The bus
  had the same gap for another tab of the jar; every
  writer in the organization now opens it. The workbox
  subscribes before its read
  (`web-app/workbox/index.ts:207-214`). Waits on "A
  subscriber guards no read in flight", or the load and
  the ring's read race. Oracle: hold the members roster
  GET at the response stage, make an unmuted write by
  another member that rings, release the response that
  predates it: the newcomer paints within a named time
  Rank: 2 · I · C2
- The write budget is not one for everybody. Each
  person writes up to 96 MiB a day of their own: 32 MiB
  in their writes and 32 MiB in their sign-ins, which a
  reset by mail empties once a day when spent
  (`SMALL_WRITE_BUDGET`, `accountsOf`, `Day.forgive`,
  `api/write-budget.ts`). A young organization's 32 MiB
  refuses its people's other writes but not their rows
  of the roster or under `/identities/`, so it adds only
  what its services write: a service's statement is
  charged to its organization and to its own count, and
  the organization's refuses all its services together.
  Ten sign-ups from one client, and the hundred people
  the young organizations may invite in a day
  (`YOUNG_TOTAL_MAIL_LIMIT`), each setting a password
  from a mailbox that client reads, could write about
  10.6 GiB that day in counted rows: 96 MiB for each of
  110 people and 32 MiB for each of ten organizations.
  That is a floor: the anonymous doors' rows are charged
  to no one, and a restart forgets the day's counts. The
  people's counts empty again each day. The log shows each one that
  meets its budget (`write budget spent`). Oracle: what
  one client can write in a day is bounded, whatever
  organizations it makes and whomever they invite.
  Rank: 2 · I · C2
- A budget can be spent for someone. One member can
  spend a young organization's day. A stolen session can
  spend its owner's, which also refuses their sign-in
  until midnight UTC or a restart (ARCHITECTURE.md's
  write budget seam). Oracle: a member's or a session's
  writes cannot refuse another's for the rest of the
  day.
  Rank: 2 · I · C2
- Sign-up's day total is cheap to spend. `signUpTotal`,
  a hundred asks a day for every address together
  (`SIGN_UP_TOTAL_MAIL_LIMIT`, `api/mail.ts`), costs ten
  IPv4 addresses or four IPv6 /48s about a minute to
  spend (`SIGN_UP_CLIENT_LIMIT`, `SIGN_UP_SITE_LIMIT`,
  `server/throttle.ts`), and the door then answers 503
  to everyone for a day. Raising the total lets one
  mailbox take more mail; the remedy the review named is
  a rate rule at the edge for that one path. Oracle: one
  client network or one site cannot spend more than a
  stated share of the day's total.
  Rank: 2 · I · C2
- The minute throttle has no site key.
  `AUTH_THROTTLE_LIMIT` counts by `network` alone
  (`server/throttle.ts`), so every /64 of one IPv6 /48
  is a client of its own, each with five a minute, where
  sign-up's day counts the /48 as well
  (`SIGN_UP_SITE_LIMIT`). Oracle: the /64s of one /48
  share a bound at the throttled doors.
  Rank: 2 · II · C1
- Format characters pass `isMailbox`. Its shape
  (`shared/mailbox.ts`) refuses whitespace and control
  characters and admits format characters (Unicode
  `Cf`), a zero-width joiner and a bidirectional
  override among them, which the name rule refuses
  (`shared/text-rules.ts`). Oracle: a decision, written
  here, on whether a mailbox admits a format character,
  and a test that pins it either way.
  Rank: 2 · II · C1
- A move needs the mover's live claim. The server moves
  a work order without asking whether the caller holds
  a claim (`postWorkOrderTransitionOp`,
  `api/routes.ts:2273`), and a kept claim survives a
  move onto a step where its holder may not claim
  (`transitionedVersion`,
  `api/work-order-version.ts`). The graph the rule
  reads is the work order's own, which any member may
  replace through the document PUT; the entry decides
  whether that stays. Oracle: a member with no live
  claim is refused a transition; a claim does not
  outlive a move onto a step where its holder may not
  claim.
  Rank: 2 · II · C1
- The per-process stream cap is shared by every tenant.
  `FA_NOTIFICATION_STREAMS_PER_PROCESS` counts every
  organization's streams together
  (`api/notification-hub.ts:350-354`), so one
  organization's identities, each under its own cap of
  `FA_NOTIFICATION_STREAMS_PER_IDENTITY`, can fill the
  process and leave another organization's tabs refused
  with 429 and, after three, the stopped toast. Oracle:
  one organization's streams at the cap leave another
  organization's open answered 200
  Rank: 2 · II · C2
- Delete a pending invitation after `expires_at`. The
  stall is visible: the sent list hides an expired
  pending invitation (`omitExpiredPending`,
  `client/invitations.ts`), so an organization admin
  cannot revoke it there, and inviting the address
  again serves the expired head (a pending one sent
  again is unchanged, `membershipTransition`), so the
  invite dialog says "The invitation is no longer
  pending." and nothing is mailed, for as long as the
  head stands. An expired pending invitation to a new
  address also leaves the identity and the seat's member
  PII its statement landed
  (`postOrganizationInvitation`), with its unspent
  ticket and its delivery events, and no organization
  admin removes those details, before a revocation or
  after it; "No route removes the PII of an invitee who
  never signed in" names that address. Oracle: inviting
  an address whose pending invitation has expired lands
  a pending one that is live, and mails it.
  Rank: 2 · I · C1
- Plus tags and dots. `ada+1@` and `ada+2@`, and Gmail's
  dotted spellings, are separate addresses here and one
  mailbox there. One mailbox can therefore hold many
  accounts, and receive three sign-up mails a day for
  each spelling (`SIGN_UP_MAIL_LIMIT`, `api/mail.ts`):
  up to ten from one client network
  (`SIGN_UP_CLIENT_LIMIT`, `server/throttle.ts`), and
  from many networks up to the day's total of a hundred
  (`SIGN_UP_TOTAL_MAIL_LIMIT`). Folding them is each
  provider's private rule, so guessing it would merge
  people who are not the same. Open: what bounds the
  mail one mailbox receives without folding.
  Rank: 2 · II · C2
- An invitation stores an address nobody has proved.
  Sign-up does not, but an organization admin's
  invitation stores the identity, and the address in the
  seat's member PII, and no identity PII
  (`postOrganizationInvitation`,
  `api/invitations-domain.ts`), and the ledger keeps it,
  past the PII's removal (SCHEMA.md `## PII removal is a
  tombstone`). Oracle: an invitation to an address no
  identity holds stores no person until the address's
  holder proves it.
  Rank: 2 · II · C2
- Invitation timing. An invitation to a new address
  writes the identity, which one to a known person does
  not, and a ticket, which one to a person with a live
  password does not, so a patient organization admin
  could time the difference
  (`docs/superpowers/specs/first-sign-in-design.md`,
  "Two residuals"). A Resend lands one statement more,
  its ticket's, where the invitee holds no live
  password. The holder's second source, the member PII
  of people with no identity PII, runs only where no live
  identity PII holds the address, so such an invitation
  also reads more than one to an account. A new person's
  identity and a ticket are each one row more, charged
  to a count that refuses: the actor's writes for an
  invitation, and the actor's sign-ins for a Resend's
  ticket (`accountsOf`, `api/write-budget.ts`). A count
  refuses a statement only once it is already spent, so
  an organization admin who leaves it, after the
  request's other rows, its delivery event's among them,
  one row below `SMALL_WRITE_BUDGET` reads from a later
  429 whether either rode, and one row lower whether
  both did, as they do only where the address names no
  person. An invitation charges the organization's
  count the same rows, which refuses no statement wholly
  of the roster but refuses the organization's later
  statements that are not. Any stranger can be that
  organization admin, since a sign-up makes one. Oracle:
  an invitation's answer takes the same time whether or
  not its address names a person, and an invitation and
  a Resend charge the same rows whether or not the
  address names a person or a ticket rides.
  Rank: 2 · II · C2
- A page on another origin can spend a visitor's sign-in
  minute. Its form can POST to an authentication door,
  and each such request is refused 400 for want of
  `Operation-ID`, but the listener counts it first
  (`isAuthThrottlePath`, `server/throttle.ts`), so a
  page that sends five locks the visitor's network out
  of sign-in for a minute. Oracle: a request the API
  refuses at its gate spends no place in the minute.
  Rank: 2 · II · C2
- The sign-up door's mail work shares the event loop. It
  runs after the 202 beside other requests, and its
  steps differ by what the address is
  (`signUpMailOutcome`, `api/sign-up-request.ts`): a
  link is minted and signed, a notice is not. On a real
  database the 202 does not separate the cases; a burst
  of three asks beside other requests does, faintly
  (about 34 bursts a case, by one review's probe, pinned
  by no test), and an address allows one
  burst a day (`SIGN_UP_MAIL_LIMIT`). Forgot password's
  door tells more (ARCHITECTURE.md `## KNOWN seams`).
  Oracle: the work's steps are the same whatever the
  address.
  Rank: 2 · II · C2
- `identities/:id` answers its identity alone. The
  member-pii unit closed `identities/:id/pii` to everyone
  but its person, and built their door to member PII
  closed the same way
  (`docs/superpowers/specs/member-pii-design.md`, pick
  1a). The rest of `identities/:id` is still an
  organization admin's for a co-member: the Identities
  page lists them and reads each one's kind, and an
  organization admin revokes a co-member's password,
  which ends their sessions. A person lacks their own: a
  plain member's `GET identities/<self>` is 403 while
  the sidebar chip links there
  (`sidebarMemberNavigation`,
  `web-app/app/sidebar-member.ts`), and a person with no
  seat cannot write or erase their own identity PII.
  Decide first what an organization admin keeps to end a
  member's reach, since removal already ends it at the
  next mint. Oracle: every `identities/:id/…` route
  answers the path's identity, plain or seatless, and no
  one else; the sidebar chip opens a page its person can
  read; and an organization admin ends a member's reach
  through a document of the organization's own.
  Rank: 2 · II · C2
- An invitation's answer names the identity an address
  finds. `postOrganizationInvitation`
  (`api/invitations-domain.ts`) asks `addressHolderOf`
  (`api/address-holder.ts`) who holds the typed address:
  the identity whose live identity PII holds it, or else
  a person whose identity PII was never written, whose
  seats' member PII hold it. The seat the invitation
  lands or serves is that identity's, so an organization
  admin of any organization where that person holds no
  accepted seat is answered a membership id and an
  `identity_id` that name it, and a 201's Location
  ending in it, and an organization admin of an
  organization where that person holds an accepted seat
  is answered 409 `no transition from accepted to
  pending for the admin`, which names no one, sends no
  mail, and counts nothing, and tells that organization
  admin that the address is the sign-in address of a
  person accepted there. An address that only the member
  PII of a person who holds identity PII, or whose
  identity PII is removed, holds finds nobody, and the
  invitation makes a new identity. A roster shows a
  co-member's identity id, and a sign-up makes an
  organization that can invite, so a person who knows
  another's identity id can confirm a guess of that
  person's sign-in address, at the cost of one mail to
  the address and one pending invitation its person
  sees. The member PII unit keeps the lookup on purpose
  (`docs/superpowers/specs/member-pii-design.md`,
  "Identity PII closed": "what that serves an
  organization admin is the identity the address
  finds"), and the lookup is older than that unit. The
  operator ranks it 2. The answer confirms a guess its
  caller supplies and shows nothing else; to a caller
  who holds no identity id to compare, an address no
  member of their organization holds answers alike
  whether or not it finds a person; a guess checked
  against an identity id costs a mail its person sees;
  and the 409 costs nothing, and confirms only that the
  address's person holds an accepted seat in the
  caller's own organization.
  Pinned in `tests/api-invitation-address.test.ts`: 'an
  existing identity with a password gets a notice and no
  ticket', 'an already-accepted identity is 409, as
  today', and 'an invitation finds a person with no
  identity PII by another organization's seat, in any
  case'. Fix: a membership id that does not name its
  identity, and an invitation's answer that carries no
  `identity_id`. Oracle: an organization admin of an
  organization where a person is not seated invites
  that person's sign-in address, and the answer holds
  no identity id of theirs.
  Rank: 2 · II · C2
- Idea-create toasts an incomplete submit; convert
  still sets `btn.disabled` — two forms, one
  directory, opposite validation voices
  (`web-app/ideas/create.ts:124`,
  `web-app/ideas/convert.ts:359`). A design call, not
  a defect: TEST-PLAN D6/D7 pin the toast, and the
  D6 mitigation stub files the voice question as its
  separate finding
  Rank: 2 · III · C1
- Render a sent invitation's invited date in local
  time. `sentInviteeSub`
  (`web-app/app/presenters/invitation-list.ts:209-216`)
  formats `invitedAt`, an instant (the event's `at`,
  `client/invitations.ts:123`), with
  `formatCalendarDate`, which pins UTC for zone-free
  calendar dates (`web-app/app/format.ts:39-51`); the
  invitee's own card uses `formatDate`
  (`web-app/app/presenters/invitation-list.ts:74`). West
  of UTC the two disagree by a day for the same
  invitation (Riley's seeded row: Organization page
  "Invited Jan 1, 2026", Invitations page "Dec 31,
  2025" in Pacific time). b9e3d9440 swapped the
  formatter. Use `formatDate`; TEST-PLAN V8's
  "Invited {calendar date}" becomes "Invited {local
  date}". Oracle: a red `tests/tz/` pin under
  `TZ=Pacific/Honolulu`, 'a sent invitation's invited
  date is local', renders
  `invitedAt: '2026-01-01T00:00:00.000000Z'` and finds
  "Invited Dec 31, 2025".
  Rank: 2 · III · C1
- A mouse-focused `select.input` glows at 0.3, not
  0.2. The dark-only fold moved the dark 0.3 glow
  from `.input:focus-visible` onto `.input:focus`
  (`web-app/app/styles/components-inputs.css:21-25`,
  `8abbfd4b`); a text input matches `:focus-visible`
  on a click, a select does not
  (`web-app/identities/index.html:114`). Oracle: the
  owner keeps 0.3 and deletes this bullet, or a
  `.input:focus-visible` rule carries 0.3 and
  `.input:focus` 0.2.
  Rank: 2 · III · C1
- A person's stored PII holds an `id` from one door and
  none from two. `PUT identities/:id/pii` and the seeds
  store `piiEntityOf`'s body, which carries the path's
  `id` (the `identities/:id/pii` entry of
  `WRITE_RESPONSE_SPECS`, `api/routes.ts`). The first
  password and sign-up, both by
  `identityPiiGenesisSibling` (`api/authentication.ts`),
  store the four fields alone, and a sibling's state is
  stored as given (`formSiblingPair`,
  `api/message-pair.ts`). `GET identities/:id/pii`
  serves the stored body whole (its `select` in
  `routes`, `api/routes.ts`), so it answers an `id` or
  none by the door that wrote the head: for a person a
  first password or a sign-up wrote it answers `bio`,
  `email`, `name`, and `phone` alone until a PII PUT
  lands. Every other reader must tolerate both until the
  writers agree: the derive drops a stored `id` and
  stamps the path's (`piiEntityOf`,
  `api/derive-identity-spine.ts`), and an invitation's
  name reads stamp the id they resolved (`nameReader`,
  `api/invitations-domain.ts`). Oracle: the PII head
  each of the three doors writes holds the same keys,
  and `GET identities/:id/pii` answers an `id` for a
  person a first password wrote
  Rank: 2 · III · C1
- A phone or a bio of invisible characters alone is
  accepted. `phoneOf` and `bioOf`
  (`shared/text-rules.ts`) refuse formatting characters
  but, unlike `displayNameOf`, ask for no visible one,
  so a phone of one braille blank (U+2800) stores and
  shows as empty. Oracle: a phone or a bio that is not
  empty and holds no visible character is 400.
  Rank: 2 · III · C1
- A method no handler serves answers 403 or 405 by the
  caller's role. The role policy (`authorizeRequest`,
  `api/request-auth.ts`; `isPermitted`,
  `api/authorization.ts`) answers every caller the
  organization fence passes before the matched route is
  asked for a handler (`api/api.ts`). So where a route
  has no handler for a method, a caller whose roles do
  not hold that method on that path is answered 403
  `forbidden: <METHOD> <path> requires a role this
  principal lacks`, and a caller whose roles hold it is
  answered 405 once the route's other fences pass. On
  `identities/:id/pii` a plain member's own POST or
  QUERY is that 403 and an organization admin's own is
  405 ('a person's own POST and QUERY are the role
  policy's 403, an organization admin's own the 405',
  `tests/api-identity-pii-gate.test.ts`), and `POST
  identities/` answers the same two (API.md, `##
  Dispatch order`, step 6). The 403's words are untrue
  there: no role makes that request succeed. Nothing is
  disclosed, and no page sends either request. Which
  refusal answers first is a design call. Fix, if 405 is
  to answer every caller: ask the matched route for the
  method before the role policy, and send `Allow` with
  the 405, which carries none ("Cachability"). Oracle:
  in that pin, the plain member's own POST and QUERY
  answer 405 as the organization admin's do, and nothing
  lands.
  Rank: 2 · III · C1
- A double-click's second press under an open panel
  re-fits the camera under Auto Fit. The panel callback
  `(open) => ...` (`web-app/flows/detail.ts:1110-1117`)
  runs `reconcileFitFromDom()`, and so does the
  `request-update` callback (`:1093`) for a press that
  starts no gesture, as a second press matched by its
  point does. With Auto Fit on, such a press re-fits
  between pointer-down and pointer-up. FLOW-CANVAS.md
  `## Camera rules` forbids the `request-update`
  callback's re-fit there in its MUST NOT and prescribes
  it in its "Every other update" sentence, so the
  section disagrees with itself, and any fix amends the
  rule text. The re-fit undoes the first release's
  centering; TEST-PLAN F13 requires Auto Fit off because
  of it. F14's re-fit when a double-click opens a closed
  panel is the `request-update` callback's, which
  overwrites the panel callback's, so F14 does not need
  the panel callback's. F14's re-fit lands at the
  release for a draggable node, and at the press for a
  locked flow or a press matched by its point, whose
  release does nothing; a fix that removes press-time
  re-fits must still re-fit those presses once, or F14
  fails for them. The oracle's second node takes the
  point rule's path; the first node pressed again, when
  its first release left it under the press point,
  takes the id rule's path: its panel callback re-fits
  at the press, but the gesture-start commit installs
  the gesture state's older `viewBox` before paint, so
  the camera re-fits once, at the release, which a fix
  that removes press-time re-fits leaves in place; it
  needs its own case. Oracle: a Layer 2 test in
  `tests/browser/canvas-gestures.test.ts` with Auto Fit
  on (the fixture default) — the `viewBox` after a
  double-click on a second node under an open panel
  equals the one its first release left — and F13 no
  longer requires Auto Fit off
  Rank: 2 · IV · C1
- A flow loaded with Auto Fit off does not fit on
  first paint. `withCanvasSize`
  (`web-app/app/presenters/flow-designer.ts:973-995`)
  fits only under `isAutoFit`, and the load-time block
  (`web-app/flows/detail.ts:1797-1813`) is the only
  load-time fit — its `reconcileFitFromDom()` returns
  early for the same reason, though the run-four plan
  promises "onFlowLoaded keeps its explicit first fit"
  (`docs/superpowers/plans/`
  `2026-08-23-test-plan-run-four-remediation.md`).
  Oracle: a flow loaded with Auto Fit off fits on first
  paint, or the plan says it
  does not
  Rank: 2 · IV · C1
- A press's stamp is the wall clock. `bindInteractions`
  stamps each press with `Date.now()`
  (`web-app/app/flow-interactions.ts:581`, `:622`,
  `:637`, `:651`), and the three double-click checks in
  `web-app/app/flow-fsm-reduce.ts` — a node press, an
  edge press, and `isSecondPressNear` — compare
  `now - time` to `DBLCLICK_MS`. A clock set back
  between two presses makes that difference negative,
  which is less than `DBLCLICK_MS`, so two presses on
  one node seconds apart read as a double-click.
  `performance.now()` is monotonic. Oracle: a Layer 2
  test in `tests/browser/canvas-gestures.test.ts`
  clicks one node twice, a second apart, with
  `Date.now` set back an hour between the clicks, and
  finds the panel closed
  Rank: 2 · IV · C1
- A Meta double-click opens the panel with nothing
  selected. A Meta press toggles its node in the
  selection (`nextSelectionForNodeClick`,
  `web-app/app/flow-fsm-reduce.ts:352-365`), so the
  first press of a pair on an unselected node selects
  it, and the second, inside `DBLCLICK_MS`, takes the
  same-element path (`:186-199`): it removes the node,
  still emits `open-panel: true`, and starts a drag
  over an empty selection (run: selection `none`;
  actions `open-panel`, `capture-pointer`,
  `request-update`). The adapter counts Ctrl as Meta
  (`web-app/app/flow-interactions.ts:613-615`). It
  predates the point rule; the tree before it behaves
  the same (run). Whether the pair should keep the
  node, or a Meta press should never count as a
  double-click, is the brainstorm's. Oracle: a Layer 1
  scenario in `tests/flow-fsm-scenarios.test.ts` — a
  Meta pair on one node never ends with `open-panel:
  true` beside an empty selection
  Rank: 2 · IV · C1
- A 401 omits `WWW-Authenticate`. RFC 9110 §15.5.2
  requires the header (MUST). The bearer gate's 401
  carries the Bearer challenge (RFC 6750 §3,
  `unauthorizedBearerResponse`,
  `api/bearer-challenge.ts`); the token endpoint's
  refusals and `authentication/authorize`'s
  (`api/authentication.ts:1956`) still return JSON and
  a status and no challenge. Two token-endpoint flows
  read `Authorization: Bearer`: token exchange
  (`api/authentication.ts:1352-1369`, `:1387`, `:1392`,
  `:1401`) and client credentials (`:1484`); their
  401s leave through `api/api.ts:1394-1404`. Oracle: every 401 of
  `authentication/token` and `authentication/authorize`
  carries `WWW-Authenticate`, and the token exchange's
  and the client-credentials refusals carry a Bearer
  challenge.
  Rank: 2 · IV · C1
- The not-found page answers 200. A document
  navigation to a path no file serves gets
  `not-found/index.html` through `serveStatic`, whose
  status is 200 (`serveMiss`,
  `server/http-server.ts:603-619`), and the pin 'a
  document navigation to a leftover path serves
  not-found HTML'
  (`tests/http-static-directory-index.test.ts:221-236`)
  asserts the 200. RFC 9110 §15.5.5 says the origin
  found no representation for the target: 404, with
  the page as its body. A crawler or monitor reads the
  200 as a live page. A served status changes in its
  own unit, never inside a deploy. Oracle: a red test
  first asserts the navigation answers 404 with the
  page as its HTML body; the pin above then flips to
  the new truth.
  Rank: 2 · IV · C1
- A write carrying both `If-Match` and
  `If-None-Match` is refused 412
  (`preconditionRefusal`).
  RFC 9110 §13.2.2 evaluates the two in order,
  `If-Match` first on an unsafe method, then
  `If-None-Match`, so the pair is a request the
  server can honor.
  `tests/request-header-states.test.ts` pins the pair
  as 412 /cannot both hold/; that pin flips with the
  fix. Oracle: a request carrying both is evaluated in
  that order, and a test pins the outcome.
  Rank: 2 · IV · C1
- An origin timeout is answered 504. `statusOf`
  (`api/errors-postgres.ts:90-94`) maps every
  code in `TIMEOUT_CODES` (`:15-34`), `57014`
  included, to `HTTP_GATEWAY_TIMEOUT`. RFC 9110
  §15.6.5 defines 504 as a gateway or proxy that
  waited out an upstream; the server's own
  statement timeout fits 503 (§15.6.4). The ledger
  fence (`docs/superpowers/specs/ledger-fence-design.md`)
  already records that lock starvation ends as
  this 504. The pin 'timeout and connection loss
  are 504' (`tests/errors-postgres.test.ts:94`)
  ties connection loss to the same status.
  Oracle: a statement timeout answers 503, and
  the pin says which connection codes stay 504.
  Rank: 2 · IV · C1
- Scope the saved active organization to the identity
  that chose it. `fusion-angle:active-organization-id`
  is one key per browser profile; boot prefers it
  over the signing-in identity's stored default when
  that identity is a member there
  (`postActiveOrganizationExchange`,
  `client/organization-session.ts`;
  `web-app/app/app-boot.ts:163-167`), and sign-out
  leaves it, so after a Wayne member signs out, Tony
  Stark (default Stark) lands in Wayne (walk 2 V6 and
  G48). A key naming an organization the
  identity is not in is already passed over: the
  exchange then names none, and a refresh that names it
  is asked again without it on a 403 (the 403 retry,
  `app-boot.ts:278-290`). Store the identity id
  beside the organization id (or name the key per
  identity) and ignore a choice another identity
  saved. Oracle: a red Layer 1 pin, 'a persisted
  choice another identity saved does not outrank the
  default', resolves the active organization for
  identity B with a key A wrote and lands on B's
  default; A's own key still wins for A.
  Rank: 2 · IV · C1
- A two-way pair's return edge follows array order.
  `findCycleEdgeIds` (`web-app/app/flow-cycle-edges.ts`)
  walks the nodes and edges as given. The server sorts
  both by id, so stats and the designer agree at rest;
  right after a local add, a random id sits last until
  the save echo lands, and a pair's sides (as before
  the lens, its cycle dash) can swap then. Oracle:
  `findCycleEdgeIds` orders its inputs by id itself,
  and one pin shuffles both arrays to the same result.
  Rank: 2 · IV · C1
- The bearer gate matches the scheme `Bearer` by case.
  `authenticateRequest` takes only `Bearer ` as written
  (`api/request-auth.ts:71-75`), where RFC 9110 §11.1
  makes an auth-scheme case-insensitive, so a conforming
  client's `bearer` meets 401. Oracle: `Authorization:
  bearer <a good token>` is answered as `Bearer` is
  Rank: 2 · IV · C1
- The token endpoint's older refusals pass their reason
  through as `error`. `wireGrantError`
  (`api/authentication.ts:207-233`) maps some reasons to
  a registered code and returns the rest as they are, so
  `invalid refresh token: expired` and `token chain
  revoked` reach the wire, where RFC 6749 §5.2 and RFC
  8693 §2.2.2 name registered codes; the two refusals
  the 12-hour session added answer `invalid_grant` and
  `invalid_request` (API.md, Token grant dispatch).
  Oracle: every refusal of `POST authentication/token`
  carries a registered `error` code and its reason in
  the log alone
  Rank: 2 · IV · C1
- A work-order operation's refusals precede its 412.
  Under RFC 9110 §13.2.1 a refusal the request would
  meet without its preconditions answers whatever its
  tag: the claim's 409 for another member's live hold,
  and the binding's rebind 409 and instance 404
  (`api/routes.ts:2453-2479`). Today a stale tag
  answers 412 first.
  Rank: 2 · IV · C1
- A person's own identity PII write rings their
  organization. For a route's write, `writeEventFor`
  (`api/write-events.ts`) rings the organization the
  writer's token names, the identity the route names,
  and the actor, so a PUT or DELETE of
  `identities/:id/pii` rings every shown tab of the
  token's organization; 'a person's own identity PII
  write rings the organization their token names and
  them, and no other organization'
  (`tests/api-notifications.test.ts`) pins it. The frame
  is a constant and names no one. No organization page
  shows anything of another person's identity PII: the
  client reads the session's own alone
  (`getIdentityPii`, `client/identities.ts`), and every
  name a page shows of a person, a chat's author's among
  them, comes from their seat's member PII, or is a
  constant where it holds none (`memberPiiName`,
  `client/members-union.ts`). The name in a person's
  token, which their sidebar draws, is their own tab's,
  and the identity half of the ring reaches it. So the
  organization's ring repaints nothing: each shown tab
  of that organization reads again, is answered what it
  shows, and learns only that something was written at
  that moment. Fix: name no organization for
  `identities/:id/pii`, and flip the pin; the person's
  own tabs keep their ring through the route's identity
  and the actor. "The bell is imprecise" asks the other
  way, that an identity's edit of its own identity
  repaint a page of each organization it sits in; for
  identity PII no such page holds anything but the
  person's own, which the identity half of the ring
  reaches. Oracle: in that pin, the Stark bystander's
  stream hears a heartbeat, and the writer's own stream
  still hears the ring.
  Rank: 2 · IV · C1
- The bell is imprecise. A write on the identity plane
  rings the actor's fenced organization, the identity
  its route names, and the actor (`writeEventFor`,
  `api/write-events.ts`; the person's member PII door
  rings its seat's organization instead), not every
  organization the identity sits in, so a co-member's
  shown page of the identity's other organization stays
  stale until it reads again; a logout rings the
  organization although no organization page shows it;
  and the identity-tokens page does not hear a mint,
  since what the authentication doors land rings nobody.
  Identity PII is apart: no organization page holds
  anything of it but the person's own, and the identity
  half of its ring reaches their tabs ("A person's own
  identity PII write rings their organization").
  Oracle: an identity seated in two organizations edits
  its own identity, and a shown page of each
  organization repaints; a logout repaints no
  organization page
  Rank: 2 · IV · C2
- A rename does not reach an invitee's open card. An
  organization's rename rings that organization's
  streams, and the inviter's name is their seat's member
  PII's, whose write rings that organization and the
  seat's identity (`writeEventFor`,
  `api/write-events.ts:21-53`; ARCHITECTURE.md, How a
  change reaches a page). Neither names a pending
  invitee, who is no member, so an open invitations page
  keeps the name it last read at `…/organization` or
  `…/inviter` until it reads the list again: on a ring
  for its own identity, when the tab is shown again, or
  on a reload
  (`docs/superpowers/specs/invitee-read-of-inviter-design.md`,
  decision 12). Oracle: an organization admin renames
  the organization while an invitee's page shows its
  pending card, and the card shows the new name within a
  named time
  Rank: 2 · IV · C2
- The small bipolar gauge's `display` text has no
  legend or caption. Oracle: the gauge names what its number is, for the
  eye and for a screen reader
  Rank: 2 · V · C1
- Offer Remove PII only while the PII exists. Identity
  detail offers the button on the caller's own person
  identity (`own.mine`, `IdentityDetailPresenter`'s
  `renderUpdate`, `web-app/app/presenters/identity-detail.ts`),
  ignoring `own.pii.deleted`, so a person who removed
  their own still sees it; a second click answers 204,
  appends nothing, and toasts "Personal information
  removed" again. Oracle: a red presenter test, 'a
  person whose PII is deleted is offered no Remove PII',
  in `tests/presenter-identity-detail.test.ts`, renders
  `own: { mine: true, pii: { deleted: true } }` and finds
  no `data-identity-action="remove"`.
  Rank: 2 · V · C1
- Word a page's load failure for a person, not the
  wire. `loadInto` (`web-app/app/loading-states.ts:
  250-283`) paints the rejected fetch's
  `err.message`, which the facade composes as the
  API's `error` text plus the request URL
  (`client/http-facade.ts:221-225`), so
  `flows/detail.html?flowId=nonexistent` reads "id
  must be a 22-character identifier
  (http://…/flows/nonexistent)" (walk F31; ideas,
  members, identities, records, workbox detail, and
  the open project alike), while ideas/convert
  says "Failed to load … may not exist". Give
  `LoadIntoConfig` a required failure message (a
  404 or 400 "This flow could not be found", else
  "Failed to load …") and keep `err` for the log.
  Oracle: a red Layer 1 pin in
  `tests/loading-states.test.ts`, 'a rejected fetch
  paints the page's failure copy, never the error
  text', rejects with a `RequestError` whose message
  holds a URL and finds neither the message nor the
  URL in the container.
  Rank: 2 · V · C1
- Offer the organization's Edit only to its
  organization admins.
  `OrganizationPresenter.buildPage`
  (`web-app/app/presenters/organization.ts:294-306`)
  always draws `#org-edit-btn`, and since c07f9a962
  put `GET /organizations/:id` on the member tier a
  plain member reaches the page, opens Edit, and
  Save answers 403 (`'/organizations/:id'` is
  `['GET', 'QUERY']` for members,
  `api/authorization.ts:153`) behind a generic
  "Failed to save organization". The 403 branch's
  "admin-only" comment (`web-app/organization/
  index.ts:446`) is stale. Read the role from the
  session's claim roles and draw Edit only for an
  organization admin; Add objective stays, since
  members write objectives. TEST-PLAN V9 gains "no
  Edit button". Oracle: a red presenter pin, 'a
  member sees no organization Edit', in
  `tests/presenter-projects-organization.test.ts`,
  renders the page for a member and finds no
  `data-org-action="edit"`; the organization admin's
  render keeps
  it.
  Rank: 2 · V · C1
- Offer Invite and Add member only to organization
  admins. The Members page draws `#invite-member-btn`
  and `#add-member-btn` for every member
  (`web-app/members/index.html:11-28`); a plain
  member's invitation POST and members statement POST
  are each 403 behind a generic failure. Read the role
  from the session's claim roles, as the member panel
  does, and draw both only for an organization admin.
  Oracle: a red pin that a plain member's Members page
  holds neither button and an organization admin's
  holds both; TEST-PLAN V7 says the Invite dialog is
  not offered.
  Rank: 2 · V · C1
- A flow-stats stepper click drops focus to the body.
  Stepping the path re-renders the stats bar
  (`web-app/flows/stats.ts:504`), and `renderUpdate`
  replaces the whole bar
  (`web-app/app/presenters/flow-stats.ts:307`), so Enter
  or a click on Next leaves the keyboard user on the
  body. A ring keeps focus on the stepper
  (`repaintInPlace`, `web-app/app/card-picker.ts`); the
  person's own step does not. It predates the bell.
  Oracle: Enter on Next, and a click on it, leave focus
  on Next while it is enabled
  Rank: 2 · V · C1
- A ring's in-place repaint drops what the person
  selected inside a panel. A painted panel reads again
  and paints over itself on every ring
  (`repaintInPlace`, `web-app/app/card-picker.ts`), which
  keeps its scroll and its focused control, but a text
  selection in it is lost, even when the read changed
  nothing the panel shows; any writer in the organization
  rings it.
  Oracle: a ring whose read changes nothing in the open
  panel leaves its nodes and the selection as they were
  Rank: 2 · V · C1
- The stopped toast at the identity's stream cap says to
  reload, and a reload meets the same cap. An identity
  holding `FA_NOTIFICATION_STREAMS_PER_IDENTITY` streams
  has its next open answered 429
  (`api/notification-hub.ts:343-348`), and after three
  the tab toasts "Live updates have stopped. Reload the
  page to resume them." (`STOPPED_COPY`,
  `web-app/app/live-updates.ts:28-29`); the reloaded tab
  opens into the same full cap, while closing another of
  the identity's tabs is what frees a place. Oracle: a
  tab stopped by 429s at the identity's cap names what
  frees one, and a tab stopped by any other failure
  still names reload
  Rank: 2 · V · C1
- Pages whose fixed words mis-word a write-budget 429.
  `web-app/members/index.ts`,
  `web-app/organization/index.ts`,
  `web-app/ideas/convert.ts`, `web-app/auth/index.ts`,
  and `web-app/auth/set-password.ts` answer a 429 in
  words of their own, and the "Failed to …" toasts
  (`reportFault`, `web-app/app/error-helpers.ts`) set
  the refusal after the gesture's name, where the member
  form and the organization save say its reason
  (`refusalSentenceOf`). Oracle: each of those pages,
  given 429 `too much was written today, try again
  tomorrow`, says that the day's writes are spent.
  Rank: 2 · V · C1
- `reportFault` toasts show the API URL. A
  `RequestError`'s message is the answer's `error` and
  then the request's URL in parentheses (`answered`,
  `client/http-facade.ts`), and the toast `reportFault`
  shows (`web-app/app/error-helpers.ts`) holds that
  message whole. Oracle: a toast for a refused request
  names no URL.
  Rank: 2 · V · C1
- The documentation's 403 names two of the gate's four
  refusals. The generated 403 line of a route under an
  organization's path names a path of another
  organization and a role below the route's. The gate
  also answers 403 to a caller seated nowhere, and to a
  membership id whose organization half is not the
  path's (`api/api.ts`, the fence and
  `membershipNameGate`). Every such route's entry reads
  so, the profile's and the member PII's among them.
  Oracle: a pin that every 403 the gate gives a route
  is named in that route's entry.
  Rank: 2 · V · C1
- The documentation's 410 on a member PII says a PUT
  writes it again. The generated 410 line of a document
  a PUT may write again reads "A PUT with If-None-Match:
  * writes it again."
  (`web-app/app/api-documentation-answers.ts`,
  `writtenAgain`). On a member PII that is true of an
  accepted human seat alone: on every other seat a PUT
  is 409, at the person's door and at the
  organization's. Oracle: the member PII's 410 line
  names the seat state its PUT needs, pinned by the
  documentation's own test.
  Rank: 2 · V · C1
- A member without member PII draws the initials "MwP".
  A seat whose member PII is absent, or holds an empty
  name, reads by `MEMBER_WITHOUT_PII_NAME`, "Member
  without PII" (`memberPiiName`,
  `client/members-union.ts`), and each avatar that
  draws such a member, the members list's, the member
  detail's, and the identities list's
  (`web-app/app/presenters/member.ts`,
  `human-member-detail.ts`, and `identity-list.ts`),
  draws `initials` (`web-app/app/format.ts`) of that
  text. Remove details makes such a member ordinary. A
  person's own identity detail draws "IwP" the same way
  once they remove their identity PII
  (`IDENTITY_WITHOUT_PII_NAME`, `client/identities.ts`).
  What an avatar shows for a member with no name is a
  design call. Fix, once it is made: those avatars draw
  that display where the member PII holds no name, in
  place of the placeholder's initials. Oracle: the two
  pins that find `MwP`, 'a member with no member PII
  reads Member without PII'
  (`tests/presenter-members.test.ts`) and 'a member with
  no member PII reads Member without PII, read and
  edited' (`tests/presenter-member-detail.test.ts`),
  find the chosen display, and a pin of the identities
  list's avatar, which none reads, finds it too.
  Rank: 2 · V · C1
- The inviter read can answer 410 for a declined seat.
  `getInvitationInviterOnIdentityNest`
  (`api/invitations-domain.ts:577`) reads the inviter's
  seat, then the seat's member PII, as two statements of
  one READ COMMITTED transaction (`readTransaction`,
  `api/db-backed.ts:109`, a plain `sql.begin` at
  `api/backend-postgres.ts:218`), each seeing what is
  committed when it runs. Read from the code, not run:
  an inviter whose seat was removed is invited again,
  declines, and deletes her own member PII, all between
  the two statements; the read has judged the seat
  removed, reads the DELETE head, and answers 410
  `Gone: inviter/<name>` for a seat that is by then
  declined, where G3 answers 404. It takes three writes
  inside one statement gap, and what the invitee learns
  is that a former member's details there were removed;
  no name, address, phone, or bio is served. The race
  'an inviter read under an invitation of the removed
  inviter answers 404' (`tests/pg-races.test.ts:1798`)
  lands one write in that gap, the invitation, whose
  pending-era document the judgment refuses. Oracle:
  the seat and the document read as of one snapshot; a
  race that lands the three writes between the read's
  two statements answers 404 `Not found:
  inviter/<name>`.
  Rank: 2 · X · C1
- DELETE cascade. No one policy says what a delete does
  to the documents that name the deleted one. Four
  references refuse the delete today (the last
  accepted `admin` membership, the record-type and
  attribute RESTRICTs, and the
  instance placement RESTRICT under a work-order
  binding), each checked in a read that closes before
  the write; no audit lists the rest. Consider one
  policy per reference, named in one place: RESTRICT
  (refuse while referenced), CASCADE (tombstone the
  dependents in the same statement as the parent), or
  ORPHAN (leave the reference, which then reads 410 or
  404). Oracle: a table of every cross-document
  reference with its policy; each CASCADE lands parent
  and dependents in one statement and a GET of each
  dependent reads it gone; each RESTRICT refuses a
  racing delete under one statement; no reference is
  unlisted.
  Rank: 2 · X · C3
- An invitation's PII scan grows with every identity.
  `postOrganizationInvitation`
  (`api/invitations-domain.ts`) finds who holds the
  address (`addressHolderOf`, `api/address-holder.ts`)
  first with `deriveIdentityPiiRows`
  (`api/derive-identity-spine.ts`), which lists the
  identities and then reads each one's PII history in
  turn: 1 + N sequential reads for every lookup. For a
  lookup no live identity PII answers, the holder's
  second source then lists the people with no identity
  PII (`deriveUnwrittenPersonIds`,
  `api/derive-identity-spine.ts`): 1 + P reads, the
  identities collection again and the PII head of each
  of the P `person` identities, which the first pass has
  just read. Then, for each person with no identity PII
  it scans, one read of their seats and one member PII
  head per seat. An invitation runs the lookup twice per
  attempt, and a sign-up redemption twice per attempt
  and once more before its first, the second time each
  attempt inside the transaction under the global
  identity-creation hold (`landHoldingAddress`), which
  every invitation and sign-up redemption that forms a
  statement, and the first password of every person with
  no identity PII, wait on; such a first password runs
  it once an attempt, under the hold, and so joins the
  hold's queue. On the memory backend that transaction
  also stalls every other operation. The people with no
  identity PII are every person an invitation made who
  has set no password and completed no sign-up, and no
  door removes one, so the seat reads grow with every
  unclaimed invitee and their seats. Measured on the
  memory backend, one scan: 100 identities 1.3 ms,
  1,000 identities 43.5 ms, 5,000 identities 593.5 ms.
  On a local Postgres, timed
  once by hand and pinned by no test, the hold is held
  about 0.31 ms an identity: 14 ms at 27 identities, 300
  ms at 1,000, 775 ms at 2,500, so about 100,000
  identities would reach the 30 s statement
  timeout (`STATEMENT_TIMEOUT_MS`,
  `server/postgres-gate.ts`). Sign-up adds a public
  door into that queue. Trigger: a ledger of 1,000
  identities, or an invitation's p95 over one second,
  whichever comes first. Smallest fix: find who holds
  an address, by either source, in one statement.
  Oracle: the hold's time grows neither with the number
  of identities nor with the number of unclaimed
  invitations.
  Rank: 2 · XII · C1
- Cachability — the static server serves hashed names
  under `HASHED_CACHE_CONTROL` and gzip sidecars, and
  its `HEAD` reports GET's
  `Content-Length`. The API serves no `HEAD`: its
  method switch has no case for it
  (`api/api.ts:1072-1490`), so it answers 405, and that
  405 carries no `Allow` (`api/api.ts:1480-1489`;
  `/api/status` alone sends `Allow: GET`,
  `api/system-status.ts:42`) —
  RFC 9110 §9.1 requires GET and HEAD of a
  general-purpose server and §15.5.6 requires `Allow` on
  a 405 — while the gate requires `operation-id` on
  every request but `/api/status`, a method never
  served included (`api/api.ts:506-515`). Add
  `HEAD` to the API: a document GET serves the
  stored response with three substitutions and three
  additions (`servedResponse`,
  `api/served-response.ts:74`; no route is parted), so
  `HEAD` is that function without the body.
  `/api/status` answers through its own path,
  `systemStatusResponse` (`api/system-status.ts:33`),
  which refuses every method but `GET`; some uptime
  monitors probe with `HEAD` and read its 405 as an
  outage.
  `last-modified` makes `If-Modified-Since` possible.
  No handler reads it. A read never honors
  `If-None-Match` or `If-Modified-Since` and never
  answers 304, so a cache cannot revalidate
  (RFC 9110 §13.1.2, §13.1.3, §15.4.5). The GET
  arm serves the selection and does not read
  either header; precondition checks run only for
  a write that has a handler. The stored response
  already carries a strong `etag`
  (`strongEtagOf`, `api/message-pair.ts:620-621`,
  written at `:330-331`) and `servedResponse`
  already sends `last-modified`
  (`api/served-response.ts:111-113`). No 304
  constant exists (`shared/http-errors.ts:54-73`).
  Compression at the origin stays open
  (`docs/superpowers/specs/`
  `2026-09-30-head-reads-design.md:346-347`). Start:
  `server/http-server.ts` `NO_STORE` and
  `CONTENT_SECURITY_POLICY`. Oracle: a measured
  `./bin/measure` repeat-load delta naming the header
  that earned it; an API `HEAD`, on `/api/status` and
  every other GET-only route included, answers its
  GET's status and headers with no body, and a 405
  carries
  `Allow`; a GET whose `If-None-Match` names the
  current strong etag answers 304 with no body, and
  `If-Modified-Since` at or after `last-modified`
  does the same; a miss answers 200.
  Rank: 2 · XII · C2
- Serve's build proof swallows git's failures and
  waits on git forever. `readWorktreeCommit`
  (`server/git-sha.ts:162-178`) catches every error
  and answers `undefined`, and `gitLog` (`:148-158`)
  runs `git` with no timeout. `undefined` is "no log",
  so `resolveRunningCommit` (`:68-75`) runs serve on
  `FA_GIT_SHA` alone, unproven: a `git` that cannot
  run, or a permission refused, passes as a build
  with no worktree, and a `git` that hangs stalls boot
  before its first line. Catch only what means no
  worktree log; bound each `git` call. Oracle: a
  `git` that never exits fails boot within its bound,
  naming the timeout; a `git` that fails otherwise
  reaches boot's error line; a checkout with no `git`
  still serves on `FA_GIT_SHA` alone.
  Rank: 2L · I · C1
- A LISTEN connection that is half open is not seen
  until TCP keepalive. A serving process holds one
  LISTEN connection (`PostgresBell`,
  `api/postgres-client.ts:235`), which learns of a lost
  database only when the socket closes; a network that
  drops packets without a reset leaves every stream open
  and silent, so every shown tab is stale with no toast.
  Oracle: disconnecting the Postgres container's network
  ends every stream within a named time
  Rank: 2L · I · C1
- The drain timer does not bound a slow close.
  `closeServer` (`server/http-server.ts:924-938`) aborts
  the listener at `DRAIN_TIMEOUT_MS` once `shutdown()`
  has begun, and that abort throws an uncaught
  `BadResource` from Deno's listener, so a drain longer
  than 10 s ends the process with exit 1 and the pool is
  never ended. A stream still waiting on a LISTEN
  attempt at SIGTERM is one more way to hold a drain. It
  predates the bell. Oracle: with a handler that never
  returns and a small `drainMs`, `close()` resolves, the
  process lives, and the pool is ended
  Rank: 2L · I · C1
- Set a maximum length for a new password. Set-password
  and sign-up refuse a password under 15 characters
  (`NEW_PASSWORD_MIN_LENGTH`, `shared/password-hash.ts`)
  and bound none above, and sign-in bounds none, so a
  password as long as the server's 64 KiB of headers is
  hashed with scrypt at each attempt. Oracle: a password
  over a stated bound is 400 before any hash, at
  set-password, sign-up, and sign-in.
  Rank: 2L · I · C1
- The page never notices a stream that goes silent
  without ending. The heartbeat tells the keeper only
  that its stream is established, and the keeper does
  not know the heartbeat's interval
  (`client/notification-keeper.ts`), so a half-open
  connection, or an edge that buffers the body, leaves a
  shown tab stale with no toast until it is hidden and
  shown or navigated. A bound needs the server's head to
  carry the interval. Oracle: a stream whose head
  arrived and that then delivers no frame for a named
  multiple of the interval is ended by the keeper and
  reopened
  Rank: 2L · I · C2
- Handle bounces. No bounce is heard: an address the
  provider later reports undeliverable stays invitable,
  and the sending domain's reputation, which every
  tenant's mail shares, carries what one tenant sends.
  The mail's counts (`api/mail.ts`) bound the volume and
  do not rule out a pause: Postmark requires a bounce
  rate under 10% and a spam complaint rate under 0.1%,
  and a hundred bounces in a day stay under 10% only if
  more than 900 other mails leave. Bounce handling, by
  Postmark's webhook or by polling, is unbuilt; its
  vendor, the operator's open decision in the first
  sign-in design
  (`docs/superpowers/specs/first-sign-in-design.md`,
  "The operator's decisions", item 1), is Postmark, the
  one the provider adapter speaks. Oracle: a bounce the
  provider reports lands a delivery event the sent list
  shows.
  Rank: 2L · I · C2
- A stored PII body that fails its validator answers 400
  to every lookup that decodes it. A stored identity PII
  or member PII pair is decoded by the write gate's
  validator (`piiEntityOf` for `deriveIdentityPiiRows`;
  `validateMemberPiiEntity` in `memberPiiAddressesOf`,
  `api/address-holder.ts`, and in `memberPiisOf`,
  `api/invitations-domain.ts`), so a stored body it
  refuses throws a `ValidationError`, which the API
  answers 400 with the validator's words and does not
  log. Every holder lookup and every password sign-in
  decodes every identity PII row, so one such row
  answers 400 to every invitation, sign-up redemption,
  first password of a person with no identity PII, and
  password sign-in, whatever the address, and the work
  behind every forgot password and sign-up ask throws.
  The holder's second source decodes each seat of each
  person with no identity PII that it scans, up to and
  including its match, so one such member PII row
  answers 400 to each invitation, sign-up redemption,
  and first password whose lookup scans it, as every one
  of an address no one holds does, and to its own
  person's first password; the work behind a sign-up ask
  that scans it throws; and the roster read 400s for its
  organization. No door stores one: it needs an
  operator's SQL or a validator tightened under stored
  rows. `storedTicketOf` (`api/password-tickets.ts`) and
  Resend's `pendingEraAddressOf` wrap theirs as the
  store's fault. Smallest fix: one decode for stored
  bodies that throws an `Error` naming the pair's id,
  and a scan that passes over a row whose address it
  cannot read for a request that does not name its
  person. Oracle: a stored body the gate refuses is a
  logged 500 for the request that names its person or
  its seat, and no other request's answer changes.
  Rank: 2L · I · C2
- A used sign-up link can live again after a wipe. The
  wipe erases the used mark
  (`/authentication/sign-up-links/<jti>`, SCHEMA.md `##
  Secrets`), and the link's signature still holds if
  `FA_JWT_HMAC_SIGNING_KEY` was not changed with it, as
  AGENTS.md's "Operator seed and wipe" already requires.
  Oracle: a sign-up link minted before a wipe does not
  redeem after it, under the same key.
  Rank: 2L · II · C1
- Refuse `client_credentials` and refresh for a client
  with no seat. `grantClientCredentials`
  (`api/authentication.ts`) mints for a service whatever
  seats it holds (`subjectClaims`), so a service every
  organization removed still signs in, holding no
  organization. Oracle: `client_credentials` and a
  refresh for a client with no accepted seat are 400
  `client holds no seat` and mint nothing.
  Rank: 2L · II · C1
- Billing (`web-app/billing/`)
  Rank: 3 · I · C3
- No route removes the PII of an invitee who never
  signed in. An invitation to a new address lands that
  address in the seat's member PII, and the invitee
  holds no identity PII until they set a password or
  complete a sign-up (`postOrganizationInvitation`). An
  organization admin's removal of the seat's member PII
  is refused while the seat is pending, declined, or
  revoked, and an invitee with no password holds no
  token for their own door. So the address stays
  readable to `fa_api` until its person claims it and
  removes it, or the operator removes it by SQL, whether
  the invitation is pending, declined, revoked, or
  expired. Oracle: the PII of an invitee who never
  signed in and holds no accepted seat can be removed,
  by the organization admin who invited them or by the
  operator, and after its removal no `fa_api` read
  holds the address; and the removal, whoever makes it,
  tells an organization admin nothing of who else holds
  the address.
  Rank: 3 · II · C1
- A provider link written while its person was one
  organization's alone stays. Only a caller holding
  `admin` may PUT `identities/:id/providers/:eid`
  (`ROUTE_POLICY`, `api/authorization.ts`; the member
  tier has no row for it), and the route has no DELETE.
  An organization admin may write one for a member
  seated in their organization alone, and the identity
  fence closes that write once the member holds an
  accepted seat elsewhere too (`api/api.ts`). So, while
  the person is seated elsewhere too, a link written
  before can be rewritten only by its person, and only
  while their token names an organization they
  administer; a person who is a plain member everywhere
  cannot touch it, and no one can delete it. Nothing
  reads one today. Oracle: the provider sign-in that
  first reads a link honors only one its own identity
  wrote.
  Rank: 3 · II · C1
- Who may act for a shared member is the operator's to
  open. An organization admin of either of a person's
  two organizations makes no write under their
  `identities/:id`: the identity fence refuses each with
  403 (`api/api.ts`). Two questions stay the operator's,
  (a) and (b), each answered no today, a yes to either
  would be an exception in the identity fence's
  shared-member guard (`api/api.ts`): (a) may an
  organization admin sign a shared member out everywhere
  (`'PUT identities/:id/token-revocations/:rid'` and
  `'POST identities/:id/tokens/:jti/revocation'`); (b)
  revoke their password (`'PUT
  identities/:id/credentials/:cid'`).
  A yes lets any stranger whose invitation a person once
  accepted do it at their employer's too; a no leaves an
  organization admin who fears a shared member's account
  is stolen only the member's removal, which ends its
  reach into their organization at the next mint,
  refresh, or exchange, or within fifteen minutes.
  Oracle: the operator's answer to each question stands
  in `tests/api-identity-fence.test.ts`.
  Rank: 3 · II · C1
- Let an organization admin delete the registration of a
  service they removed. A removed service holds no
  accepted seat in their organization, so the identity
  fence refuses their `DELETE
  identities/:id/registration` 403 (`api/api.ts`), and
  its key stays registered. Oracle: an organization
  admin who removed a service deletes its registration,
  and its next `client_credentials` sign-in is refused.
  Rank: 3 · II · C1
- An RFC 7009 revocation endpoint for OAuth clients.
  Revocation today is
  `identities/:id/tokens/:jti/revocation`: the identity
  names its own token by `jti`, revokes the whole chain,
  and an unknown jti answers 404, which reveals nothing
  the identity cannot already list. A third-party client
  holding only a token string has no standard way to
  revoke it. Add `POST authentication/revocation`
  (`application/x-www-form-urlencoded`: `token`, and the
  optional `token_type_hint`), which authenticates the
  client as `authentication/token` does, checks the token
  was issued to that client, and revokes through the same
  chain revocation. It answers 200 for a revoked or an
  unknown token (RFC 7009 §2.2), so a guessed string
  learns nothing; `unsupported_token_type` for a kind it
  does not revoke; and 503 with `Retry-After` while
  revocation is unavailable. Oracle: a client revokes its
  refresh token and every jti in that chain then reads
  revoked; an unknown or already-revoked token answers
  200 and stores nothing; a token issued to another
  client is refused; a real and a guessed token of the
  same length answer byte-identical responses.
  Rank: 3 · II · C2
- The reporter — `fa_reporter`, named in the ledger
  fence (`docs/superpowers/specs/ledger-fence-design.md`)
  only as an example of its principle: a role
  created with its first worker, never before. Nothing
  about it is defined yet — its view, what it is
  granted, and
  whether it sees hidden pairs are its own brainstorm's.
  Activates with the first worker that needs reports.
  Rank: 3 · II · C2
- The cross-party delegation ledger
  (`api/authentication.ts:1352-1356`;
  `tests/api-authentication-token.test.ts:1316`): how
  a second party's token travels when one
  `Authorization` line carries one credential (the
  message-plane spec's Decision 4,
  `docs/superpowers/specs/`
  `2026-09-23-message-plane-design.md:165-177`)
  Rank: 3 · II · C2
- Per-client multi-audience and DPoP `cnf`
  enforcement (`shared/types.ts:527-529`;
  `shared/access-token-decode.ts:30-31`). Refresh-chain
  jti reuse detection has shipped:
  `api/authentication.ts` revokes the whole chain on a
  rotated-away or unknown jti.
  Rank: 3 · II · C2
- ACL-editing UI for record attributes (`read_roles` /
  `write_roles`) — R21's restricted branches are
  seed-produced today; setting an ACL is
  `PUT …/attributes/:id` only, and no page reaches it.
  Oracle: an organization admin edits an ACL through
  the UI and a member-perspective New-instance form
  flips live; TEST-PLAN R21 gains the write path as a
  user gesture
  Rank: 3 · II · C2
- A verified change of a person's address. The PII PUT
  freezes the address (`putIdentityPii`,
  `api/routes.ts`), since a changed address plus forgot
  password is a takeover, so no one can change an
  identity's address. The Members detail edits the
  seat's member PII address, which signs nobody in, and
  the identity's stays frozen. A PII DELETE ends that
  person's sign-in, which finds a person by a live
  address, with no way back. A change
  the new mailbox verifies closes both: the password
  ticket (`api/password-tickets.ts`) and the mail seam
  (`api/mail.ts`) carry it, a link mailed to the new
  address that writes it when redeemed, and the same
  link restores sign-in after a PII DELETE. Such a
  change supersedes that person's live tickets, so a
  link mailed to the old address dies with it; the
  ticket's verdict (`judgePasswordTicket`) judges
  supersession by password heads alone today.
  ARCHITECTURE.md's sentence on the freeze cites this
  entry. Oracle: a new address is written only by
  redeeming a link mailed to it; a ticket minted before
  the change is refused after it; and a person whose
  PII was DELETEd signs in again after redeeming one.
  Rank: 3 · II · C2
- A member cannot leave an organization. A member's own
  move of their seat to `removed` is 409: that move is
  the organization admin's alone
  (`MEMBERSHIP_TRANSITIONS`, `api/memberships.ts`). Its
  organization admin reads and writes the member PII
  their seat holds, their address, name, phone, and bio,
  for as long as it keeps them, and seats a removed
  member again
  (`removed` → `accepted`) without asking, which bars
  the organization admin of their other organization
  from the writes the identity fence keeps for the
  member alone. Oracle: a member's own PUT of their
  accepted seat to `removed` lands, and a removed member
  is seated again only by an invitation they accept.
  Rank: 3 · II · C2
- Lower the price of the young organizations' shared
  mail count. Five sign-ups can spend the hundred
  invitation mails all young organizations share in 24
  hours (`YOUNG_TOTAL_MAIL_LIMIT`, `api/mail.ts`) and
  stop every young organization's invitations for a
  day; established organizations, sign-up, and resets go
  on, and the operator sees `young organizations mail
  cap reached` in the log. Two remedies were weighed and
  left. A count for each day's new organizations is
  declined: a flood would stop only its own day's, but
  thirty days of sign-ups would hold thirty counts,
  about 3,000 mails a day, the growth the shared count
  exists to stop. Young organizations' invitations on
  the `sign-up` stream are declined for now: a pause
  would then spare established ones, but the operator
  named the streams by purpose, and one purpose would
  leave on two. Oracle: one sign-up's organizations
  spending their invitations leave another young
  organization able to invite, and invitation mail
  stays at most a hundred a day for all young
  organizations together.
  Rank: 3 · II · C2
- The operator cannot suspend an organization. The
  budgets slow an abuser and the log names them. Nothing
  stops them, and an organization older than 30 days
  (`YOUNG_ORGANIZATION_DAYS`,
  `api/derive-organizations.ts`) leaves the young ones'
  shared total. Oracle: an organization the operator
  suspends answers no write and sends no mail.
  Rank: 3 · II · C2
- Physical PII erasure — waits on its trigger:
  the ledger fence
  (`docs/superpowers/specs/ledger-fence-design.md`)
  hides removed PII, it does not delete it. Closes
  KNOWN seam "Removed PII persists as superseded pairs
  in the owner-only ledger". Activates on a tenant
  contract or a
  jurisdiction that requires physical deletion. The pairs
  the ledger fence's policy hides are the pairs to
  delete, and
  `fa_eraser` deletes them through a view of exactly those
  pairs: it holds DELETE on that view and SELECT on the id
  and the hash alone, sees no bytes, and cannot log in
  (the ledger fence's principle). Measured on Postgres
  18.6: through
  such a view a live pair and a DELETE head each delete
  zero rows, the hidden pairs delete and come back named,
  and the table itself is refused; `fa_owner` owns the
  view, so the ledger fence's policy hides nothing from
  it. An
  erasure pair names the removed ids and hashes so every
  absence is accounted for — `supersedes` is
  unenforced so an erasure pair can name absent ids —
  and writing it is an INSERT, which
  a delete-only view cannot make: the brainstorm settles
  whether the eraser also inserts through a view of its
  own, held to erasure pairs by a check option (measured:
  such a view refuses a row at another path), or another
  role writes the record. Until it ships the page says
  "removed", never "erased" (the ledger fence). `DELETE`
  is logical
  until `VACUUM`, and WAL and point-in-time backups hold
  the bytes until the host's retention expires — state the
  window. The brainstorm also settles two questions this
  bullet inherits. Cascade: erasing a document's pairs
  follows the policy "DELETE cascade" sets,
  because a dependent that copied the erased values into
  its own state — a revision, an operation's response —
  still holds them, so erasure walks the same reference
  table the cascade does. Tombstones: the suspicion is that an erased
  document keeps exactly one version, its tombstone — the
  DELETE head the view already refuses to delete — so its
  id still reads retired (the Gone bullet), its
  succession still has a head, and the erasure pair names
  every predecessor the tombstone's `supersedes` chain
  lost. A received request's body can hold PII the
  hiding rule never reaches — the invitation's email
  (`docs/superpowers/specs/`
  `2026-09-23-message-plane-design.md:871-875`), and
  forgot password's, whose received pair, landed where
  the address names a person, rests at
  `/authentication/password-tickets/` with the address
  in its fenced request body — so the brainstorm
  settles whether erasure reaches them. One more copy
  is outside the ledger and outside our reach: the mail
  provider's record of each message it sent: Postmark
  keeps message content and metadata 45 days by
  default (7 to 365 with an add-on) (ARCHITECTURE.md,
  the provider adapter).
  Oracle: `tests/api-pii-tombstone.test.ts`
  'deleted PII remains in superseded pairs; login is 401'
  inverted for the erased pairs, and each erased
  document's one remaining pair is its tombstone.
  Rank: 3 · II · C3
- Passkey, provider-IdP, and corporate-OIDC ceremonies
  (`api/authentication.ts:2365-2408`;
  `tests/api-authentication-authorize.test.ts:262`)
  Rank: 3 · II · C3
- Restore an archived idea. Archive in the Ideas
  page's panel is one-way: `ideaIsVisible`
  (`shared/types.ts:1759`) drops `archived` from the
  list, and no page lists or reactivates an archived
  idea, where objectives have Reactivate. The PUT
  already takes any state. Oracle: an archived idea
  is reachable from the ideas page and returns to
  `active` from it.
  Rank: 3 · III · C1
- A members-page control to reinstate a removed member.
  The API already reinstates one through the item PUT
  (`removed` → `accepted`); the page offers Remove only.
  Oracle: a removed AI, service, or human member
  restores from the Former members view, as `type:
  'member'`.
  Rank: 3 · III · C1
- JEV joins the list of available AI agents, and that
  list becomes one. `api/provider-models.ts` calls
  `PROVIDER_MODELS` the single source of truth, and the
  AI-member gate checks `model` against it, but it is not
  yet the only list: the seeded roster
  (`api/mock-data/ai-members.ts`) spells four of its names
  again as agent names, and TEST-PLAN.md spells catalog
  names in prose: AA7a lists the four and picks "Claude
  Haiku 4.5" (`:684-693`), AA8a's example names "Claude
  Sonnet 4.6" (`:720`), two pin notes quote a
  fixture's 'Claude Opus 4.8' (`:731`, `:5767`), and the
  native-select driving note and G24b spell GPT-5.5 and
  "Claude Sonnet 4.6" (`:369-370`, `:5797`). Make the
  catalog the one list first: the roster takes each
  agent's name from its `model` id, and TEST-PLAN.md
  names models by their place in the catalog (the
  seeded AIs, an Anthropic model not seeded), never by
  spelling. Then JEV
  lands as one entry there: `provider` `TypeSafe AI`,
  `name` `JEV` (no catalog name carries its provider;
  "Claude", "GPT", and "Grok" are families, and the
  provider rides its own field), and `api_name`
  supplied, never invented. Wherever an AI model's
  provider name is stored, JEV's is `TypeSafe AI`.
  Oracle: JEV appears in `PROVIDER_MODELS` under
  `TypeSafe AI` and in the AI form's Model picker, and
  no model name is spelled outside
  `api/provider-models.ts` but in test fixtures;
  TEST-PLAN.md prose counts as a spelling
  Rank: 3 · III · C2
- A machine-readable OpenAPI file, once body shapes
  exist as schemas. The documentation's catalog names
  routes, statuses and headers but not body shapes.
  Oracle: a generated OpenAPI file validates against
  the OpenAPI schema and names every catalog route.
  Rank: 3 · III · C3
- A character counter for phone and bio. The member
  panel bounds neither field as it is typed
  (`web-app/members/member-panel.ts`), so a person
  learns the 40 and the 2,000 (`PHONE_MAX_LENGTH`,
  `BIO_MAX_LENGTH`) from a refused save, and a
  `maxlength` would not do: it counts UTF-16 code units,
  where the rule counts code points. Oracle: the panel
  shows each field's count against its bound, in code
  points, as it is typed.
  Rank: 3 · V · C1
- A former member reads by the name their seat keeps.
  A removed seat's member PII stays, and every member
  reads it, yet chat and History paint "Former member"
  (`FormerMember.name`, `shared/types.ts:903-905`).
  Oracle: the operator rules whether a former member is
  named; if so, a message of theirs reads by their kept
  name, and "Former member" where they removed it.
  Rank: 3 · V · C1
- Attribute drag-reorder (TEST-PLAN R8)
  Rank: 3 · V · C2
- Versions routes for the identity's singleton documents —
  `identities/:id/pii`, `identities/:id/registration`, and
  `identities/:id/default-organization` each append a pair
  per PUT, and none serves `versions/` or
  `versions/:etag`; only the identity itself and an
  invitation (`identities/:id/invitations/:membership-id`)
  do. Since an identity's body is its kind alone and a
  kind is frozen (first-sign-in), the identity holds one
  version, and `tests/api-versions-etag.test.ts` 'two
  identity PUTs list oldest first, each part the item its
  tag serves' writes its second version below the gate,
  a history the product can no longer write. The ordering
  test belongs on `pii`, whose name, phone, and bio still
  change. Oracle: on each of the three, two PUTs then a
  GET of `versions/` lists oldest first, each part the
  item its tag serves, and a deleted head is 410; the
  identity test drops its below-gate write.
  Rank: 3 · VI · C2
- An invitation that creates a person for a new
  address (`postOrganizationInvitation`) also creates
  that person's personal organization, an organization
  like any other, with an accepted `admin` membership,
  in the same statement, as a sign-up's redemption
  does (`authorizeSignUp`). Open: the default
  organization, since PRIMARY takes the earliest join
  and the personal organization would be every invited
  person's earliest.
  Rank: 3 · VIII · C2
- Top-bar search over every entity the caller is
  authorized for. It searches ideas, projects, members,
  and pages today. Extend it to flows, work orders,
  record types, records, and whatever else the API
  serves, through the organization-root QUERY, every
  field and id. Each new family joins
  `organizationSearch` (`api/organization-search.ts`)
  and matches only on what its own GET serves the
  caller.
  Rank: 3 · IX · C2
- An account with no organization. A person who set a
  password from an invitation and then declined it has
  an account (`addressStandingOf`,
  `api/sign-up-links.ts`), so sign-up tells them they
  have one. A second organization for an existing person
  is a non-goal of sign-up, and so is this first one.
  Oracle: such a person can make an organization.
  Rank: 3 · IX · C2
- A chat message takes as much of Unicode as is safe.
  The operator's aim, stated 2026-12-18 when the
  "Chats" design was approved. "Chats" ships tight in
  two places (`docs/superpowers/specs/chats-design.md`,
  The text rule; Markdown, rendered). Its text rule
  refuses what the name and Bio rules refuse, a tab
  excepted (`REFUSED`, `shared/text-rules.ts:35-36`):
  every format character but ZWNJ and ZWJ, so the marks
  right-to-left text is written with, LRM, RLM, and
  ALM, a soft hyphen, and the tag characters of a
  subdivision flag. And its Markdown adapter shows
  every character reference as typed, `&copy;` and
  `&amp;` among them, since `&#x202E;`, `&rlm;`, and
  `&#8203;` would otherwise render what the rule
  refuses. Its brainstorm names, for each refused
  character, the harm that keeps it refused, and admits
  the rest; a character reference then renders when the
  character it names is one the rule admits. Loosening
  strands no stored message. Oracle: `&copy;` and
  `&amp;` render their characters in a message while
  `&#x202E;` shows as typed; a text holding a newly
  admitted mark is 201 and reads back as sent; and each
  character still refused is pinned with its reason
  Rank: 3 · IX · C2
- A DOM-free server universe — `deno.json` is the only
  project and its `lib` includes `dom`, so a `document`
  in `api/` or `server/` type-checks: a `document`
  reference under `api/` passes `deno check --frozen
  api` (measured). WebCrypto/Fetch names the server needs
  (`crypto.subtle` in `api/client-assertion.ts:174`,
  `:184`) live on `lib.webworker` without `document`.
  Oracle: a
  `document` reference in `api/` fails `./bin/test validate`
  Rank: 4 · I · C1
- An idea write after the ideas document is gone logs
  `page failed to init`. The empty ideas list arms
  `subscribeOnce` (`client/channels.ts:114-118`), whose
  next wake, a ring or a same-tab idea write, re-runs
  `load` (`web-app/ideas/index.ts`). A same-tab idea
  write waking the empty list is accepted: the bell
  reaches the browser spec, R11. Where no
  `#ideas-list` remains, `$required` throws and
  `handlePageLoadError` logs `page failed to init` with
  `Required element not found: #ideas-list`
  (`web-app/app/page-loader.ts:50`). With the bus gone
  no peer file's bell reaches the page, so the line
  `./bin/test` still prints is
  `tests/ideas-empty-reinit-error.test.ts`'s own: it
  makes that write on purpose and asserts the error
  state, not the log. Oracle: that test captures the
  log through `tests/fixtures/console-capture.ts` and
  asserts it, so `./bin/test` prints neither `page
  failed to init` nor `Required element not found:
  #ideas-list`; `tests/ideas-empty-subscribe.test.ts`
  stays green
  Rank: 4 · I · C1
- The refresh lock `fusion-refresh`, the peer channel
  `fusion-angle:refresh`
  (`client/session-refresh-mutex.ts:8-9`), and the
  credential key `STORAGE_KEY_AUTHORIZATION`
  (`client/session-storage-keys.ts`) are per page
  origin, not per client. Two clients in one realm
  refreshing at once wait on one lock and adopt each
  other's broadcast token, across API origins too — the
  spec's "two origins or two sessions cannot coexist" is
  met for the token, flight, cookie flag, and recovery,
  but not for cross-tab coordination; no product path
  builds two clients in one document today. Fix: scope
  the lock name, channel name, and credential key by a
  key the client is built with (the transport origin).
  Oracle: two clients over different origins refresh
  concurrently in one realm and each keeps its own
  token.
  Rank: 4 · I · C1
- Stamp parameters stay text until Postgres parses
  them. A stamp bound as `timestamptz` (bare
  placeholder or `::timestamptz`) truncates to
  milliseconds on the second execution of a prepared
  statement. The ledger statement mints its stamp in
  SQL (`api/ledger-statement-sql.ts:88-99`), so one
  stamp parameter remains, `insertPair`'s
  `${responseAt}::text::timestamptz`
  (`api/backend-postgres.ts:727`), guarded by 'append
  casts the response stamp to timestamptz'
  (`tests/backend-postgres.test.ts:424`); nothing pins
  the round trip itself. Oracle: a Postgres test
  executes a stamp write twice and reads six digits
  back both times
  Rank: 4 · I · C1
- The first click after a page reload only focuses the window
  — the focusing click is the viewport center, never the
  top-left brand (that is the Apple menu when Chrome is
  fullscreen or flush with the menu bar; the next click
  opens About This Mac). TEST-PLAN.md already drives
  the cases that touch that corner by selector, pinned
  by `tests/test-plan-apple-menu.test.ts`; what remains
  is the click after a reload. Oracle: a Layer 2 test
  under `tests/browser/` asserts that one click after
  a reload reaches its element.
  Rank: 4 · I · C1
- The measure visualizer's client mirrors have no test
  binding them to the core. `vizClientScript()`
  (`web-app/app/measure-viz.ts`) hand-transcribes
  seventeen `measure-viz-core.ts` exports —
  `rollupPhases`, `meanReadyMs`, `systemDeltaMs`,
  `pageCandle`, `systemCandle`, `trendAxisMax`, and
  their siblings — because the page is one file that
  opens from disk and imports nothing (measure-candles
  design § Pure core). Each pair matches by reading
  alone; nothing turns red when a core body changes
  and its mirror does not. One `Deno.test` that
  evaluates the template string in a `Function` scope
  and runs every mirrored function against the core on
  shared fixtures closes it, codebase-wide. Oracle: a
  one-character change to any mirrored body in
  `vizClientScript()` turns that test red.
  Rank: 4 · I · C1
- Untested by design: the records/projects/
  flows `onEmpty` arms (only ideas is pinned), `loadInto`'s
  retry branch, a work order both claimed and completed,
  and the archived-genesis walk
  (`client/objectives.ts:102-142`)
  Rank: 4 · I · C1
- GPU flag in the Layer 2 launcher — `launchChrome`
  passes no `--disable-gpu`, which `--headless=new`
  does not need; its one effect would be software
  compositing, which makes runs more alike across
  machines, and `./bin/test browser` has been green on one
  machine only. Add it if two machines disagree.
  Oracle: `./bin/test browser` green on two machines
  Rank: 4 · I · C1
- The memory backend's sort coerces `response_at`
  with `?? ''` on a NOT NULL column
  (`byResponseAtThenId`, `api/backend-buffer-tx.ts:
  35-36`; examination report). Oracle: the sort
  helper takes the same string the keyed path does;
  a missing stamp throws
  Rank: 4 · I · C1
- The no-bypass guard names sites, not calls. 'every
  product append is a named site'
  (`tests/ledger-writers.test.ts:105-134`) keys each
  sanctioned `.append` by file and receiver name, so a
  second `tx.append` in `api/store-history-entity.ts`
  (sanctioned once, `:134`), or a `Tx` named `headers` or
  `params` in a file whose `Headers` or `URLSearchParams`
  append is sanctioned (`:36-60`), passes, and
  `const { append } = tx` is never matched. A roster row
  landed that way takes no `FOR UPDATE` and reopens the
  flow write law's race. Two looser edges: the INSERT
  check sanctions all of `api/ledger-statement-sql.ts`,
  and a comment that spells an append fails the guard
  (loud, never silent). Oracle: each site carries its
  occurrence count, a destructured or aliased `append` is
  an offender, and a scratch second `tx.append` in
  `store-history-entity.ts` turns the pin red
  Rank: 4 · I · C1
- The genesis tolerance trusts any organization PUT.
  `ownOrganizationDocumentsOf`
  (`api/organization-hold.ts:93-112`) names every
  organization a statement PUTs, and both twins excuse a
  roster row whose organization has no genesis row when
  it is named there (`takeOrganizations`,
  `api/backend-postgres.ts:403-417`; memory `#apply`,
  `api/backend-memory.ts:217-228`); the seed's blind
  organization PUTs leave the latch unable to say which
  PUT creates. A genesis row that exists is still locked,
  so the excuse reaches only an organization no committed
  row shows yet, and no flow can name it. Only the seed's
  first batch composes an organization PUT with roster
  rows today; `putLiveOrganizationDocumentOp` PUTs alone.
  Oracle: the excuse admits only a PUT that creates the
  genesis (supersedes the nil uuid), pinned on both twins
  when a live writer first composes the two
  Rank: 4 · I · C1
- The hold's program path parse takes any organization.
  `programOrganizationOf` (`api/organization-hold.ts:76-91`)
  returns the path's organization segment unchecked,
  where the membership branch checks its half with
  `isIdentifier`. A malformed segment fails loud at the
  lock, as `noOrganizationDocument`, never silently.
  Oracle: the parse returns only an identifier, pinned
  in `tests/organization-hold.test.ts`, with a case for a
  path of the wrong segment count
  Rank: 4 · I · C1
- A race pin's probe cap leaves its requests in flight.
  When `racedUnderPausedFlow`
  (`tests/pg-races.test.ts:1293-1365`) or the paused-take
  runner (`:2057-2196`) throws at `PROBE_LIMIT`, the flow
  and roster requests are still pending as `finally`
  ends their clients, so a red pin can report their late
  failure or a sanitizer leak beside its own message.
  Red-only noise. Oracle: on the cap, each runner
  releases its seams and settles both requests before it
  ends a client, and a capped run reports the probe
  message alone
  Rank: 4 · I · C1
- The paused-flow seam pauses one read.
  `pausedAfterRosterRead` (`tests/pg-races.test.ts:404-477`)
  intercepts only `getCollectionHeadPairsBatch`, the
  law's one roster read today, and its `read:` handle is
  not paused. A law that reads the roster another way
  never pauses, and every paused-flow pin fails loud
  ('the paused write answered … before its pause',
  `:1320-1323`) though the product is right. Oracle: the
  seam pauses after whichever roster read the law makes
  Rank: 4 · I · C1
- The organization fixture would PUT over a deleted one.
  `seedOrganizationDocument`
  (`tests/root-admin-fixture.ts:73-114`) skips an
  organization only when `deriveOrganizations` lists it
  live, so for a deleted one it forms a blind PUT on a
  chain that already has a head. No test does that
  today. Oracle: the fixture skips any organization with
  a head, live or deleted, or refuses a deleted one
  loudly
  Rank: 4 · I · C1
- The app reads the server. The contract lives in
  `shared/`, yet four modules outside the client import
  `api/`: the documentation
  generator (`web-app/app/generate-api-documentation.ts`)
  reads the route table and its surface
  (`api/routes.ts`, `api/route-surface.ts`,
  `api/http-status-documents.ts`, `api/request-auth.ts`,
  `api/document-family.ts`, `api/path-segments.ts`) under
  `deno run`, never in a page; two presenters
  (`web-app/app/presenters/ai-member-detail.ts:22`,
  `presenters/member.ts:25`) read the provider-model
  catalog (`api/provider-models.ts`); and the record
  panel (`web-app/records/record-panel.ts:70-72`) derives
  claim roles (`api/authorization.ts`) — the two `api/`
  modules the page graph reaches today. The catalog and
  the claim-role derivation are both sides' and belong
  in `shared/`; the generator is a tool and may read
  the server. Oracle: an import-graph walk from every
  `PAGE_REGISTRY` entry finds no module under `api/`
  Rank: 4 · I · C1
- The flow gate's create-and-archive refusal rests
  on two orderings no test pins. The refusal is
  pinned for the creating POST and the genesis PUT
  only (`tests/api-flow-create-archive.test.ts`,
  eight tests). The gate is a validator
  (`api/validators.ts:1373`) that the flow PUT
  runs while forming its message pair, through
  `successBody` (`api/document-family.ts:577`,
  `api/api.ts:1011`), so a PUT whose graph breaks
  the rule, sent with a stale `If-Match`, should
  answer 400 and not 412; no test sends that
  request. `POST …/flows/:id/undo` rebuilds a body
  from its undo target and passes it to
  `validateFlowDocumentBody`
  (`api/routes.ts:1560`, just before
  `return documentBody;`), so a target whose graph
  breaks the rule should answer 400 and store
  nothing; no test undoes onto such a target, and
  only a flow stored before the gate can hold one,
  so the test places that stored flow below the
  HTTP gate. Oracle: one test PUTs a rule-breaking
  graph under a stale `If-Match` and asserts 400;
  another undoes onto a stored target whose graph
  breaks the rule and asserts 400 and an unchanged
  head.
  Rank: 4 · I · C1
- The seed landing probe has drifted from the ledger,
  and no gate sees it. `measurements/probes/seed/landing.ts:112`
  binds `row.secret`, a field `StatementBind` no longer
  has (`deno check` TS2339): the secrets work split it
  into `requestSecrets` and `responseSecrets`
  (`shared/ledger-statement.ts:24-37`), so the probe's
  live run binds a field that is no longer there.
  `measurements/`
  is outside `deno check`'s roots (`run_check`,
  `test`), so no gate sees probe drift. Oracle: the
  probe binds the statement's current parameters and
  its live run lands its rows; `measurements/probes`
  joins a check root, and `./bin/test check` is red on a
  probe that reads a field the ledger no longer has.
  Rank: 4 · I · C1
- `selectAll`, behind `getAll()`, is a test oracle
  the product backend still carries. The postgres
  read selects every column of every row
  (`selectAll`, `api/backend-postgres.ts:533-550`,
  called at `:270-272`); the buffer copies its
  whole table (`api/backend-buffer-tx.ts:243-246`);
  the store exposes it
  (`api/store-history-entity.ts:32-36`). The
  adapter keeps the method for a test that holds
  the concrete store and keeps it off every view
  (`api/db-backed.ts:46-50`, `:146-148`). No
  product caller under `api/` uses it. Oracle:
  `getAll` and `selectAll` are gone from the
  product backend, and a test that needs the whole
  plane reads through a test seam.
  Rank: 4 · I · C1
- Tests: no client-verb pin that a second
  `postAIMemberCreation` of one id is 409;
  `tests/api-memberships.test.ts:826-913` never
  asserts the pair count is unchanged after its
  refused retype and reinstatement. Oracle: both pins
  exist and are red when the refusal writes a pair.
  Rank: 4 · I · C1
- Three dark-only changes no screenshot compared: the
  skeleton shimmer, now animating
  (`web-app/app/styles/components-feedback.css:36-52`);
  the select glow ("A mouse-focused `select.input`
  glows at 0.3, not 0.2"); and the design-system do/don't
  card borders at 390px, below the 8000px capture cap.
  Oracle: the walk scores each by eye.
  Rank: 4 · I · C1
- `./bin/worktree-add` cuts every branch from the main
  checkout's HEAD. It takes a slug alone, so a spec
  that names a feature branch or its worktree as its
  base still starts on `master`: `walk-remediation`,
  planned against `combined-89-96` (`2b31729b2`), was
  cut 189 commits behind it and had to be rebased
  before its first task. Take the base where one is
  named, a branch or the worktree that holds it, as a
  second slug under the first's rule, so it carries no
  path and no option; keep the main checkout's HEAD
  where none is. Oracle: a test in a repository of its
  own adds a worktree naming a feature branch and
  finds the new branch cut at that branch's tip; with
  no base named it is cut at the main checkout's HEAD;
  a base that names no branch is refused before
  anything is created.
  Rank: 4 · I · C1
- Back into `/` after a header switch has no Layer 2
  pin. The `pageswap` skip
  (`web-app/app/adapters/location.ts:33-45`) reads only
  the destination, so it also covers Back from the
  Dashboard into `/`, which raised the same uncaught
  `InvalidStateError` in the review's probe. Only the
  unit tests in `tests/adapters-location.test.ts` hold
  it, and the evidence is Chrome 158 alone. Oracle: a
  Layer 2 test switches organization from the header,
  presses Back on the Dashboard, and collects no
  `Runtime.exceptionThrown` from any document on the
  way.
  Rank: 4 · I · C1
- A workbox pin does not cover an echo after Try Again
  paints. 'a failed re-read after a transition to my
  step offers Try Again'
  (`tests/browser/workbox-transition.test.ts:641-643`)
  fails every held read until Try Again shows, in either
  order of the person's read and the stream's echo; an
  echo that lands after Try Again has painted would read
  again and could replace it before the pin clicks it.
  Its frame is enqueued at commit, before the POST's
  answer, so it would have to trail that answer, a whole
  read, and its failure. Oracle: a forced echo after Try
  Again paints leaves the pin green
  Rank: 4 · I · C1
- `Retry-After` has a cap and no floor. The keeper waits
  what a refusal's `Retry-After` names, at most
  `RETRY_AFTER_MAX_MS`
  (`client/notification-keeper.ts:118`, `:202-211`),
  plus the jitter `reopenAfter` adds to every wait, up
  to `REOPEN_JITTER_MS` (`:511-512`), so `Retry-After:
  0` waits under a second, and as little as nothing. In
  T3.2's review a peer answering it between established
  streams drew 61 opens in 20 laps: its refusals were
  spaced by that jitter alone, and each lap by the wait
  after an established stream ends, one backoff of 1 s
  plus up to 1 s. The product's own is the heartbeat's
  seconds, at least one. Oracle: a refusal with
  `Retry-After: 0` waits at least the keeper's backoff
  before it reopens
  Rank: 4 · I · C1
- A DELETE row matches a live head with no response
  body. The statement's classifier, in memory
  (`shared/ledger-statement.ts`, `rawOutcome`) and in
  SQL (`api/ledger-statement-sql.ts`), matches a DELETE
  row to any head whose response body equals its own,
  which is empty. Every such head is a tombstone today.
  A route that stored a live document with no response
  body would have its blind DELETE store nothing and
  answer 204 while the document stood. Oracle: a pin on
  each backend that a blind DELETE over a live head
  with no response body lands its tombstone.
  Rank: 4 · I · C1
- A lock-wait probe accepts any waiter.
  `tests/pg-races.test.ts`, `lockWaitersBlockedBy`,
  returns every session in the database waiting on a
  lock the paused transaction's backend holds.
  `racedUnderPause` and the member PII removal's pin
  read any waiter as the write under test
  (`.length > 0`); only the flow's pin names its waiter
  (`.includes(PAUSED_FLOW)`). `tests/pg-fence.test.ts`
  holds a copy of the probe that its CREATE ROLE pin
  reads the same way. A session of another test waiting
  on the same lock would satisfy them. Oracle: the
  probe names the waiting statement, and a pin fails
  when another session is the only waiter.
  Rank: 4 · I · C1
- A develop test fails once in a loaded run.
  `tests/develop-cli.test.ts`, 'a down database is
  created, seeded, and served', failed once in a whole
  memory run, its `./bin/develop` exiting 1 where the
  pin expects 0, and passed three runs of three alone
  and the next whole run. The assertion prints none of
  the script's stderr, so the red run names no cause.
  Oracle: the cause named, and a pin that fails on it
  in every run.
  Rank: 4 · I · C1
- The gates run a Deno the image does not. `Dockerfile`
  builds and runs on `denoland/deno:2.9.8`
  (`tests/server-zip-metafile.test.ts` pins the runtime
  line), and README.md and AGENTS.md name 2.9.8, but no
  script holds a checkout to it: `./bin/test` prints
  `deno --version` (`run_check`) and the SHA result
  cache names its entries by it
  (`bin/sha-result-cache-lib`), and neither refuses
  another. On the machine that gated the member PII unit
  `deno --version` says 2.9.9, so Layer 1, Layer 2, and
  the Postgres suite passed on a runtime the image does
  not carry, and `tests/fixtures/rejection-report.ts`
  rests on an event-loop ordering measured on 2.9.9.
  Fix: the version stated once, read by the Dockerfile,
  the documents, and the gates, and a gate that refuses
  a `deno` of another version; or the pins moved to the
  version the gates run. Oracle: a test fails when the
  version `deno --version` reports is not the
  Dockerfile's tag.
  Rank: 4 · I · C1
- `./bin/measure` neither finishes nor passes on the
  machine that runs the gates. On 2026-12-20 five full
  `--check` sweeps there, two of master `5030fbdf1` and
  three of the member PII unit's tip, all stopped short:
  four with `measure failed: CDP socket closed`, the
  7th, 14th, 14th, and 17th of 24 pages the last named,
  and one with `page:ready on auth (run 23/25) timed out
  after 120000ms`. Chrome 159.0.8154.112, Deno 2.9.9, a
  one-minute load of 1 to 6 on 16 cores. The browser
  suite, one Chrome a file, passes there. On 2026-12-19
  a sweep of the "Chats" tip finished there and failed
  its budgets on pages no change had touched: `landing`
  32.7 against 25, `not-found` 32.6 against 25,
  `workbox` 71.6 against 58. No cause is established for
  either. Find what closes the socket, why one page
  never became ready, and whether the budgets hold for
  one machine and load alone. Oracle: three full sweeps
  in a row finish on that machine with the cause named,
  and `--check` passes on a commit that changes no page,
  or `measurements/budgets.json` says which machine and
  load it holds for.
  Rank: 4 · I · C1
- No browser type fence exists. Ambient
  Node globals unlock per `deno check` invocation: one
  `node:` specifier anywhere in the checked graph gives
  `process` to every file in it. `web-app` carries none
  of its own, but the gate checks it
  in one invocation with `client`, `server`, and `tests`
  (`bin/test:95`), and
  either alone suffices — `server/scrypt-hash.ts`'s
  `node:crypto` means retiring `node:test` will not
  restore it. `npm:` does not unlock; `Deno.*` never
  fenced at all, via `deno.ns`.
  `tests/browser-fence.test.ts` checks an isolated file,
  so it passes while the property is false. Restoring
  the `process` half costs one line:
  `deno check --frozen web-app` alone is green on the
  tree today and rejects a `process` reference under
  `web-app/` with TS2591. The `Deno.*` half is a much
  bigger job and must not inherit that estimate: a lib
  array without `deno.ns` is necessary but far from
  sufficient — measured over `api shared web-app` it
  yields 104 TS2304 errors, every one of them in a
  `web-app/app/` tooling module (`measure.ts` 49,
  `generate-api-documentation.ts` 14, `compose.ts` 14,
  `generate-schema-svg.ts` 11, `cdp-client.ts` 10,
  `measure-viz.ts` 6, with `hash-static.ts`
  unmeasured) and none in browser page code. So
  that half needs the lib change PLUS an exclusion
  registry the `process` half does not need. Oracle for the
  `process` half: that invocation in `./bin/test validate`, red
  on a `process` reference under `web-app/`.
  Rank: 4 · I · C2
- No error-message allowlist. `safeErrorMessage`
  (`server/postgres-gate.ts:129-149`) prints a message
  only if a set names it, else `seed failed` (seed,
  `server/seed.ts:41`), or boot's and wipe's fallback
  (`postgres-gate.ts:126`, `server/postgres-wipe.ts:38`),
  so a fault the seed's own code raises — a rehearsed row
  that does not land, a row on another predecessor —
  reaches the operator as `seed failed` and a code, the
  evidence destroyed. Two classes replace it. A
  precondition refusal names itself: the database is
  not empty, a required env is missing, Postgres is
  unreachable, a concurrent seed won, the flags are
  wrong. Everything else is a bug and crashes with its
  message and stack. The allowlist keeps secrets off
  stderr; that duty moves to the gate: no secret enters
  an error message, and the Postgres adapter enriches a
  driver fault without the URL or password. First check
  what the driver's own messages carry (connection,
  authentication, and constraint errors); a secret found
  there is fixed at the adapter, not filtered at print.
  Oracle: the allowlist and its fallback are gone; each
  named refusal prints its own message; a forced
  rehearsal fault prints its message; and a pin feeds
  the adapter each driver fault class with a known
  password in the URL and finds the password in no
  message
  Rank: 4 · I · C2
- Collection reads call
  `db.messagePairs.getCollectionHeadPairs` directly —
  `api/derive-identity-tokens.ts:121`,
  `api/head-reads.ts:123`,
  `api/organization-requests.ts:56`,
  `api/routes.ts:954`, `:3875`, its `…Containing`
  sibling at `api/memberships.ts:266`, `:300`, and
  `:313`, and the test-only
  `documentCollectionGetHandler`
  (`api/document-family.ts:434`) — while per-id reads go
  through `messageStore(db).getDocumentHead`.
  `MessageStore` (`api/message-store.ts:15-25`) offers
  `getCollection`, which decides no tombstone, and no
  `getCollectionHeads`; that seam would put the
  tombstone decision in one layer. Oracle: every
  collection read goes through the store seam,
  `./bin/test validate` and `./bin/test postgres` green.
  Rank: 4 · I · C2
- Replace `npm:postgres@4.1.1` with `jsr:@db/postgres`
  behind `api/postgres-client.ts` (spec:
  `docs/superpowers/specs/2026-08-21-deno-postgres-driver-design.md`),
  at `@db/postgres` 1.0 or on measured `./bin/measure`
  headroom: at 0.19.5 it is a bet on someone else's
  trajectory under the product's only datastore, while
  keeping `postgres.js` costs one specifier and one
  adapter file above `SqlClient`. Oracle: `grep -rn
  'npm:' deno.json deno.lock` prints nothing;
  `./bin/test postgres` green; `./bin/measure --check` green
  against the committed budgets.
  Rank: 4 · I · C2
- The Workbox flow-pill test fails now and then.
  "pressing a flow pill narrows both lists and
  pressing it again restores them"
  (`tests/browser/workbox-pills.test.ts:56`) failed
  twice in 58 runs of `./bin/test browser` across
  `walk-remediation`'s commits on 2026-12-01, both at
  its last wait (`:119-122`): after the second press
  the rows never read as they did before the first,
  and the wait ended `today's lists timed out after
  10000ms`. One failure, at `bc5310d46`, came with
  three suites running at once. The other, at
  `2b8c6a875`, came from a run alone, the one-minute
  load at 2.8 on 16 cores as it began. The file is
  `master`'s, and no commit on the branch changes it.
  The cause was not looked for, and the rate was not
  measured beyond those runs. Oracle: the cause is
  named, and a test that holds it in place is red on
  every run before the change and green after.
  Rank: 4 · I · C2
- The fail-closed oracle reads a file's literals, not
  what its spawns are handed. 'scripts that reach Render
  spawn only through the fail-closed tools'
  (`tests/fail-closed-spawn.test.ts:229-238`) holds a file
  that spawns, itself or through an imported fixture, to
  no literal that begins with a guarded script
  (`REACHES_RENDER_LITERAL`, `:39-47`; the rule,
  `:206-217`), and holds a command to a literal only
  where the file calls the program itself (`:198-201`).
  Three shapes pass it, each reproduced in a scratch
  copy: the script's name kept as a constant in a module
  that spawns nothing and handed by name to a spawning
  fixture's runner (`runInReplica(repository, DEPLOY,
  …)`); a name built from a listing of `bin/` (`'bin/' +
  entry.name`); and a guarded name inside a shell snippet
  the runner is handed (`['-c', 'cd x && ./bin/deploy
  …']`), since a literal is read from its opening quote
  only. A test of any of the three runs a script that can
  reach Render with whatever env and `PATH` the test
  hands it, outside the fail-closed tools and outside the
  one pinned scene. Oracle: a spawning fixture's runner
  is held to a script the walk can read, as a spawn is to
  its command; a guarded script named anywhere in a
  string of a file that spawns is an offender; and a
  sentinel source of each of the three shapes turns the
  pin red
  Rank: 4 · II · C1
- Inline the API elevation without its style block.
  The page inlines the generated elevation SVG
  (`setHtml`, `web-app/api-documentation/index.ts:133`),
  whose `<defs><style>` block the CSP's `style-src
  'self'` refuses (`server/http-server.ts:79`), so
  every load logs a violation; nothing renders
  unstyled, since each paint and font is also a
  presentation attribute. `elevationTsOf`
  (`web-app/app/generate-api-documentation.ts:792`)
  strips the block from the inlined copy only; API.svg
  keeps it. Oracle: 'the inlined elevation carries no
  style element' asserts `API_ELEVATION_SVG` holds no
  `<style`.
  Rank: 4 · II · C1
- Mark uncacheable what carries a reader's credential.
  When the documentation page fills a signed-in
  reader's real credentials into a sample (the live
  layer), every response and every page rendering that
  can carry that credential is marked uncacheable with
  standard caching headers (`Cache-Control: no-store`).
  Every `/api` answer and every HTML page already
  default to `no-store` (`withApiResponseDefaults`,
  `staticCacheControl`, `server/http-server.ts`); the
  dedicated test waits on the live layer.
  Oracle: a test fetches each such response and page
  and asserts the header, red when one lacks it.
  Rank: 4 · II · C1
- The notification stream's fence exemption admits every
  method. A token the organization fence refuses still
  reaches the handler on `identities/:id/notifications`
  whatever its method (`dispatched`, `api/api.ts`), as it
  does on the other identity reads exempted there; only
  the sign-out exemption and identity PII's name their
  method, PUT and GET. The route answers GET alone
  (`api/routes.ts`) and the
  member tier admits GET alone, so nothing past the
  fence answers another method today. Oracle: the
  exemption names GET, and a PUT on the stream from an
  identity with no seat answers the fence's 403
  Rank: 4 · II · C1
- A sign-up for an unclaimed person who holds a
  default-organization document answers 409 for ever.
  The redemption writes that document as a genesis
  (`signUpSiblings`, `api/authentication.ts`), so every
  attempt goes stale and the answer is `sign-up
  contended`, the link still live. No door makes such a
  person. Trigger: a door that seats a person with no
  password. Oracle: that redemption lands, its document
  in order on the head it read.
  Rank: 4 · II · C1
- An error's `name` is logged as given. `errorClassOf`
  (`api/db.ts`) logs a thrown error's `name`, which
  whatever threw it, a library included, may set to any
  text, so a log line can carry text a caller chose.
  Oracle: a logged error class is one of a known set, or
  one fixed word for any other.
  Rank: 4 · II · C1
- Declare and prove handler role narrowing. Each rule
  that narrows a tier (self only; invitee or
  organization admin) is declared beside its route, a
  test proves it by calling as the wrong person, and
  the API documentation page shows it. The header unit
  (`declared-request-headers`) is the pattern. Oracle:
  every narrowing rule has a declaration beside its
  route, a test that is red when the wrong person is
  admitted, and a line on the page.
  Rank: 4 · II · C2
- Cryptographically signed ledger — brainstorm signing
  of stored pairs. The ledger store hashes both
  messages where they are stored
  (`api/ledger-statement-sql.ts:122-146`), and no
  product reader recomputes a hash: `pairRootHex` runs
  on the memory backend's write path alone
  (`shared/ledger-statement.ts:337`), and only tests
  verify ('stored messages verify against their
  hashes'), and a hash nothing recomputes proves
  nothing
  (`docs/superpowers/specs/2026-08-24-etag-is-the-pair-id-design.md`).
  The full check "Operable" builds will be the first
  reader; signing
  is what remains after it.
  Rank: 4 · II · C3
- Three names spell the organizations path.
  `ORGANIZATIONS_PATH` (`api/organization-hold.ts:19`),
  `ORGANIZATIONS_PREFIX` (`api/derive-organizations.ts:66`)
  and `ORGANIZATIONS_PATH_PREFIX`
  (`api/derive-states.ts:88`) each hold
  `/organizations/`, and `api/routes.ts` forms it again
  with `canonicalPath(undefined, '/organizations/')`. The
  hold's own constant stayed because importing either
  derive module into the hold inverts the dependency
  direction. Oracle: one exported constant in a module
  all four import, and no other literal of the path
  Rank: 4 · III · C1
- The ledger root's body is JSON. `/migrations/0000-root`
  (`api/ledger-root.ts:16-17`) is the one head whose
  response body is not a JSON object: 64 hex characters of
  the empty string's sha256, with no `content-type`, so it
  carries none of its path's ids. Every other document
  body carries its id. Form it as a JSON object with `id`
  `0000-root` and the digest under a named key, with
  `content-type: application/json` and the
  `content-length` that follows. Both backends read the
  root (`hasRoot`, `api/backend-memory.ts:300-304`,
  `api/backend-postgres.ts:111`); every deployment seeds
  fresh, so nothing stored migrates. Oracle: the root
  head's response parses as a JSON object whose `id` is
  `0000-root`, in both backends.
  Rank: 4 · III · C1
- The code's word `erased` became `deleted` with the
  ledger fence (the PII union's discriminant, and each
  identifier, comment, and test name but those below), and
  the page says "removed"; this is an HTTP application,
  and the state is a DELETE head at `identities/:id/pii`.
  The stem's other words remain: `erasure` in comments
  (`api/derive-identity-spine.ts:99`, `:164`, `:526`;
  `api/backend-buffer-tx.ts:82`), the identifier
  `isErased` (`api/backend-buffer-tx.ts:95` and its eight
  calls), the view `fa_erasure_deletes`
  (`api/schema-postgres.ts:377`, `:382`, `:443`, `:454`,
  `:463`), `erased` in two
  (`api/derive-identity-spine.ts:135`;
  `api/invitations-domain.ts:1615`), `erasable` and
  `erasing` (`shared/types.ts:466`; the `erasable` local
  in `api/backend-buffer-tx.ts`), and test names and
  locals under `tests/`. Type-erasure words (`erases`,
  `erased`, `api/document-family.ts:48`, `:170`,
  `api/routes.ts:405`) stay, so the sweep works from a
  word list, never the bare stem. It touches no stored
  byte, so it has no deadline. Oracle: the word list's
  terms appear in `api/`, `client/`, `server/`,
  `shared/`, and `web-app/` only where the eraser
  bullet's own words do.
  Rank: 4 · III · C1
- `render.yaml` Blueprint as a second source of
  truth for the dashboard service. Oracle: a
  committed `render.yaml` that matches the live
  service without a dashboard PATCH.
  Rank: 4 · III · C1
- Store the `default-organization` singleton as PII is
  stored. The SET document is a collection-shaped
  path with empty name (`path
  = /identities/<id>/default-organization/`, `name =
  ''` — `api/derive-default-organization.ts:11-18`),
  while PII is `path = /identities/<id>/`, `name = pii`.
  HTTP can stay `identities/:id/default-organization`;
  only the stored split changes. Oracle:
  `getDocumentHistory('/identities/<id>/',
  'default-organization')` is the SET document, and the
  empty-name prefix is gone after wipe
  Rank: 4 · III · C1
- Store `client_registration` as PII is stored.
  Registration is a collection-shaped path with empty
  name: `path =
  /identities/<id>/registration/`, `name = ''`
  (`api/derive-identity-spine.ts:440-493`;
  WRITE_RESPONSE_SPECS `name: ''` at
  `api/routes.ts:3166`). HTTP can stay
  `identities/:id/registration`; only the stored
  split changes. Oracle:
  `getDocumentHistory('/identities/<id>/',
  'registration')` is the SET document, and the
  empty-name prefix is gone after wipe
  Rank: 4 · III · C1
- TODO.md and TEST-PLAN.md still spell British.
  TODO.md's "Unpinned but pinnable" bullet says
  "colour" in three of its sub-bullets (F8/F40/AA26,
  FS3, K28) and "centred" in one ("the centred
  special label"); TEST-PLAN.md spells centre, colour,
  labelled, neighbouring, honoured, and recognises in
  22 lines. Say "color", "center" (and its forms),
  "labeled", "neighboring", "honored", and
  "recognizes", leaving `grey` alone (the CSS spells
  both). Oracle: `grep -n -i -e centre -e colour -e
  labelled -e neighbour -e honour -e recognis TODO.md
  TEST-PLAN.md` prints nothing once this entry is gone
  Rank: 4 · III · C1
- Rewrite bare prose "admin" in the living docs as
  "organization admin" or "operator"; TODO.md holds
  none.
  Rank: 4 · III · C1
- Give the root redirect page an icon. `web-app/
  index.html` (the `/` document that runs
  `root-redirect.js`) links no `rel="icon"`, so
  Chrome requests `/favicon.ico` on every cold load
  of `/`, the server answers a JSON 404 (`serveMiss`,
  `server/http-server.ts:603-619`), and the console
  logs it (walk A5). Every composed page, landing,
  auth, and not-found already link `assets/
  favicon.svg` and `assets/favicon.ico`. Add the same
  two links (root-relative `assets/`). Oracle: a
  Layer 1 pin, 'every page document links the
  favicon', reads each `web-app/**/*.html` that
  opens `<html>` and finds `rel="icon"`; it is red on
  `web-app/index.html` today.
  Rank: 4 · III · C1
- DESIGN-SYSTEM.md:398 names the cascade's builder
  `./build`; the script is `./bin/build`. Oracle:
  `grep -n '\./build' DESIGN-SYSTEM.md` is empty.
  Rank: 4 · III · C1
- The gate consumes the declared header states. The
  declarations for the nine headers `handleRequest`
  reads are held to the gate by
  `tests/request-header-states.test.ts`, on every route
  and verb the route table offers and the token route
  once per `grant_type`: each `required`, `forbidden`,
  and `alternative` state matches the presence refusal
  a matched route answers, and each `alternative` set
  names the members the gate admits. The gate could ask
  the declarations instead, through one judge at its
  front, and derivation would have nothing left to
  prove. It changes behaviour: the sign-in routes have
  no presence rule today, so a missing credential
  parses as empty and fails verification; the early
  refusals (`transfer-encoding` and `content-length` in
  `framingRefusal`, `api/request-context.ts`;
  `request-id` and `operation-id` in `dispatched`,
  `api/api.ts`) fire before the route is matched and
  would follow the match; and tests pin the order of
  refusals. The hazard is route existence: the gate
  authenticates before the 404 so an unauthenticated
  caller cannot map routes, and a reorder must not open
  that oracle. The proving test is the prerequisite: it
  shows a presence refusal that moved on a matched
  route. It is blind where that hazard lies. It drives
  no unmatched path, where today a missing Operation-ID
  answers 400 before authentication, and a present one
  with no bearer answers 401, before the 404
  (`api/api.ts:510-515`, `:578-595`). It sends one
  caller and varies one header at a time, so it cannot
  see the order between two refusals. It drives neither
  the edge row (`cf-connecting-ip`) nor the `site` rows,
  and it cannot tell `optional` from `unused`. The
  route-existence hazard and the order of refusals need
  pins of their own before this unit moves anything.
  Oracle: no refusal over a header's presence decides
  from anything but the declaration.
  Rank: 4 · III · C2
- Seed through the API. The seed writes beneath the
  gate: it forms each pair itself and runs its ops on
  a scratch memory backend (`rehearse`,
  `api/ledger-seed.ts:295`; `rehearseMockData`,
  `api/mock-data.ts:362`), never through
  `handleRequest`. So a seeded row is not an exchange,
  in three ways. It stores zero bytes where a live
  write stores its request (`withoutRequest`,
  `api/ledger-seed.ts:143`, applied to every row at
  `:334`). Its secrets columns hold zero bytes where a
  live write stores its `authorization` line. And it
  carries no `request-id` line. The last two are the
  ledger-seed spec's Decision 3, a named departure
  from the axiom that a pair stores what was received
  (`docs/superpowers/specs/2026-09-23-ledger-seed-design.md:135-143`,
  `:627-629`). Sent through `handleRequest` on the
  rehearsal's scratch backend, each seeded write would
  be the pair its own request produced, and the axiom
  would hold with no exception. Landing stays the
  owner's, beneath the adapter: only the rehearsal
  changes. It needs a bearer per requester, minted by
  a simulated login whose own pairs land too, and the
  seed runs without the signing key
  (`tests/pg-seed.test.ts:443`). It is within reach:
  in the API documentation overhaul's review, a
  sign-in answered through `handleRequest` on memory,
  and the seed's own write bodies
  (`buildMockDataInvocations`,
  `api/mock-data/seed-message-pairs.ts:1299`), re-sent
  there with `If-Match`, answered 200 on 11 of 12 PUT
  routes; the invitation item answered 400, so that
  body is one the gate refuses today. Its cost is not
  measured: the memory seed loads in 1.7 s with a
  cheap hasher, and the gate adds validation and
  authorization to each of 2,585 rows. Beyond the
  axiom it buys two things. The seed could no longer
  write a body the gate would refuse. And the API
  documentation generator could take a write sample's
  request from the ledger, where today it must go
  back to the seed's builders.
  SCHEMA.md says the reverse of what the seed does:
  its `fa_request_id_of` index entry reads "A seed
  pair stores one" (`SCHEMA.md:96`), while
  `withoutRequestIdLine` strips the line from every
  seed row and throws on a row without one
  (`api/ledger-seed.ts:113-126`).
  Oracle: every seeded write row stores the request
  `handleRequest` received for it — its body, its
  `authorization` line in the secrets, its
  `request-id` line — and no seed code forms a pair;
  or SCHEMA.md names the seed as the axiom's one
  exception; either way SCHEMA.md's index entry
  matches what a seed pair stores
  Rank: 4 · III · C2
- Test ids are identifiers. Every id a
  test stores or sends — an identity, an
  organization, a document, an etag — is a canonical
  identifier, the 22-character encoding of a UUID
  (`isIdentifier` and `identifierOfUuidText` in
  `shared/identifier.ts`). A short label is not one:
  `membershipsOfIdentity` refuses a membership whose
  identity is a label ("identity_id must be a
  22-character identifier"). The suite mints tokens
  for `anonymous`
  (`tests/adapters-authentication.test.ts`,
  `tests/adapters-identity-providers.test.ts`) and
  `agent-7`
  (`tests/api-authentication-token.test.ts`).
  Display names and search text stay words. Oracle:
  one test
  walks the ids the suite stores and fails when
  `isIdentifier` rejects one, with named exceptions
  for display names and search text.
  Rank: 4 · III · C2
- The client hands the app three shapes. A verb that
  reads a wire row answers `HttpMessage<Row>`, or an array of them
  for a collection's parts. The five named values
  (`Idea`, `Project`, `RecordModel`, `WorkOrder`,
  `RecordInstance`) and the values a write latches
  through (`HumanMember` by its membership, `IdentityPii`
  present, `ClientRegistration` registered, the app's
  `Organization`, and `FlowGraph`) keep the message
  they were built from. The aggregates and the
  camelCase values nothing writes through — `AIMember`,
  `Identity`, the roster, `RecordAttribute`,
  `ObjectiveScore`, `ObjectiveRevision`,
  `ProviderEvent`, `TokenChain`, the credential state,
  `FlowSummary`, `FlowListItem`, `BoundFlowSummary`,
  and the transition and claim projections — keep
  their shapes and drop the responses they were built
  from. `postObjectiveCreation` and
  `postObjectiveRevision` (`client/objectives.ts:261`,
  `:296`) answer void. Oracle: every client read verb returns a
  message, an array of messages, or a value whose
  `message` members name every response it was built
  from
  Rank: 4 · III · C2
- Move items and versions under `memberships/`, with
  `identities/:id/memberships/` subsuming
  `identities/:id/organizations/`.
  Rank: 4 · III · C2
- CRUD verbs out of names, comments, and test titles. This
  is an HTTP application on a SQL database: a state change
  is PUT, POST, PATCH, or DELETE at the HTTP layer and
  INSERT at the store, never "create", "update", "upsert",
  or "write" standing in for one of them. The case at
  hand is `postRecordWriteOp` (`api/routes.ts:900`,
  the seed's record-type POST bundle) and its family:
  `RecordWriteBody`, `RecordWriteCreateBody`,
  `RecordWriteEditBody`, `RecordWriteMessagePairs`,
  `validateRecordWriteBody`,
  `validateRecordWriteAttribute`, and
  `tests/api-records-write.test.ts`. The store's
  statement names are ruled, for one rename-only commit
  that keeps the store's `'land'` outcome:
  `StateWrite` → `NextStates`,
  `FormedStateWrite` → `FormedStatement`,
  `WriteAnswer` → a name still to rule, since
  `StatementAnswer` already names the per-row answer it
  holds (`shared/ledger-statement.ts:45`;
  `api/message-pair.ts:717`),
  `formStateWrite` → `formedStatement`,
  `landStateWrite` → `landedStatement`,
  `runStateWrite` → `landedStates`,
  `runWrite` → `landedRows`,
  `runStatement` → `executeStatement`,
  `StatementRun` → `StatementExecution`,
  `runLedgerStatement` → `executeLedgerStatement`.
  Across `api/`, `client/`, `shared/`, `web-app/`, and
  `server/`, 52 distinct
  identifiers contain a capitalized Create, Update, or
  Upsert and 35 contain Write, comments and strings
  aside. Some stay: the DOM's `createElement` and
  constructors such as `createHttpFacade`. An audit rules
  on each of the rest, naming by the HTTP-verb convention
  (`getNoun`, `putNoun`, `deleteNoun`,
  `postNounOperation`) at the HTTP layer and INSERT at the
  store. Each rename is its own commit. Oracle: a test
  sweeps identifiers for the four verbs and fails on any
  that is not in its named-exception list.
  Rank: 4 · III · C3
- `./bin/measure` harvests error-page timings;
  `page:ready` carries no status —
  `web-app/app/page-performance.ts:27`, harvested by
  `harvestReady` (`web-app/app/browser-drive.ts:45-60`)
  Rank: 4 · IV · C1
- A trend candle's box can overtop its whisker.
  `trendAxisMax` (`web-app/app/measure-viz-core.ts`)
  takes each point's median, its candle's max, and the
  budget, never mean + σ (measure-candles plan,
  Interpretation E), so a left-skewed trimmed set —
  `[1, 10, 10, 10, 10]`: mean 8.2, sample σ ≈ 4.0,
  mean + σ ≈ 12.2 > max 10 — puts the box top above the
  plot's top pad, where the SVG clips it. The plan's
  reasoning that nineteen trimmed samples keep the box
  inside the whiskers is not true in general; page
  loads are right-skewed, so it is rare, and it is
  cosmetic. The fix is a spec amendment, not a client
  patch: `trendAxisMax` also takes mean + σ and the
  axis grows, or the box clamps to the whisker and the
  mark says less. Oracle: a `Deno.test` on the box
  geometry under that fixture, asserting the box top
  never rises above the whisker top, red today.
  Rank: 4 · IV · C1
- I21's walk probe reads the page at the first paused
  `/api/organizations/*` request, and that request need
  not be the page's. The first GETs a walk holds are
  the top-bar strip's — organization, its
  seat read on `organizations/{id}/members/`, ideas,
  projects, flows (`web-app/app/header-info.ts:11-26`, sent
  from `bootApp`'s sidebar branch). The members page's
  own roster read, which `loadInto` sends only after it
  has painted the skeleton, is not among them. At the
  strip's organization GET the page branch may still be
  importing its code-split chunk, so no page code has
  run. `tests/members-pending-skeleton.test.ts` shows
  the skeleton painted once `init` runs. I21 scores
  PASS — the first paused GET already shows the
  skeleton — so the race is latent. Owner call: have I21
  poll for the skeleton while the pause holds, rule the
  pre-import blank container a product gap, or retire
  this bullet.
  Oracle: TEST-PLAN I21's probe step and its
  `### Driving notes` twin
  Rank: 4 · IV · C1
- The advisory-lock module holds no lock the product
  takes.
  `api/advisory-lock.ts` holds the notify channel, its
  payload, and `POOL_MAX`; its `advisoryKey` and
  `ADVISORY_KEY_HEX_DIGITS` (`:9`, `:28-35`) have no
  product caller, and 'two first-writers: one 201, not
  a double insert' (`tests/pg-races.test.ts:847-904`)
  holds a lock the product never takes, so its hold
  bites nothing. Oracle: the module's name says what it holds,
  `advisoryKey` leaves with its tests, and the race test
  holds only what the product holds
  Rank: 4 · IV · C1
- The If-Match race holds a row the product never locks.
  'If-Match race: one 200, one 412'
  (`tests/pg-races.test.ts:906-985`) takes `SELECT … FOR
  UPDATE` on the flow's live head (`:940-946`), a row no
  product statement locks — a flow write locks only its
  organization's genesis row, and two writers on one head
  part at the ledger statement — so its hold bites
  nothing, and `delay(300)` (`:969`) is a timer that only
  hopes both PUTs reach their head read while it holds.
  The one 200 and one 412 come from the ledger statement
  whatever the hold does. Oracle: the pin forces both PUTs
  to read the head before either statement lands, through
  a seam and a count-bound probe as the paused-flow pins
  do, with no timer and no lock the product does not take
  Rank: 4 · IV · C1
- One strong `etag` serves projections that
  differ by reader. The stored line quotes the
  pair id (`api/message-pair.ts:412-413`) and
  `servedResponse` keeps it while
  `projectedBody` drops keys or values, or joins
  keys (`api/served-response.ts:204-235`;
  readers at `api/routes.ts:3770-3816` and
  `:4104-4118`, and `identityKindJoin`,
  `api/invitations-domain.ts:633-671`, whose `pii`
  differs by reader: an organization admin's join
  carries a pending-era document and a plain member's
  none). An API
  response sends no `Vary` for that selection.
  The server writes `Vary` elsewhere:
  `Accept-Encoding` when a static file has a
  gzip sidecar
  (`server/http-server.ts:610-612`), and
  `Accept, Content-Type` on `/status`
  (`STATUS_VARY`, `server/http-server.ts:153`,
  `:496`, `:513`). The edge sets
  `Cache-Control: no-store` when the handler
  set none (`server/http-server.ts:417-424`),
  so a shared cache does not store the API
  response today. A conditional GET, in
  "Cachability", would 304 one reader's
  bytes for another. Oracle: a projected
  representation's strong etag changes with
  the bytes, or the response sends `Vary`
  naming what selected them.
  Rank: 4 · IV · C1
- `postServiceDocumentOp` (`api/routes.ts:2955-2972`)
  and the AI op answer an entity and write nothing when
  given no pair; `tests/mock-data-pairs.test.ts:88-193`'s
  count addends do not sum to 2598. Oracle: the ops
  refuse a missing pair, and the addends sum to
  `EXPECTED_MESSAGE_PAIR_COUNT`.
  Rank: 4 · IV · C1
- `MailCounter.giveBack` removes the newest stamp its
  key holds (`api/mail.ts`). Where another, later ask of
  the key was the one counted, a place frees early, by
  at most one handler's time. Oracle: a reservation
  given back removes the stamp it took.
  Rank: 4 · IV · C1
- Test-only list oracles. `documentCollectionGetHandler` and
  `documentGetHandler` (`api/document-family.ts`) and the
  `GetHandler` type (`api/routes.ts`) serve no route; sixteen
  test files read families through them below the gate. Move
  those reads onto the live read path, each moved assertion
  at least as strong, then delete all three. Oracle: `git
  grep -nw` finds none of the three names under `api/` or
  `tests/`.
  Rank: 4 · IV · C2
- The walk's stop path still has gaps a FAIL can
  slip through. J2's DEFERRED branch says the master
  tears the stack down "out of band"
  (`TEST-PLAN.md:9226`) and names no method, so the
  master may reach for the `kill` the walk bans; name
  `docker compose down` for the walk's project. K8's
  already-exited branch scores J1 FAIL (`:8274`) and
  leaves K8's own score unstated; mark it DEFERRED.
  J1 blames "a detached launch (A3)" (`:9216`), but a
  detached K8 restore fails the same way; name both.
  J1's EPERM sentence is circular (`:9217`, "FAIL if
  the harness stop itself fails"); say a sandbox
  EPERM that fails the harness stop is FAIL. J1's
  output "ends with `Terminated: 15`, then" the
  `Removed` lines (`:9213`); say it shows the one and
  ends with the other. Oracle: a walk scores J1 and
  J2 from the text alone, with no `kill` in the
  master's transcript.
  Rank: 4 · V · C1
- Walk wording left over from `walk-b2-j1`. Step 2
  names the A3 launch
  after "Red anywhere aborts the walk" (`:51`), not
  first, and quotes the deploy command twice (`:49`,
  `:55`; the second makes "and nothing else"
  checkable). Step 5 adds "Wait for `Removed` before
  any relaunch." (`:84`), which K8 already says and
  J1 never needs. K8 drops the hand restarts with no
  why (the ZIP's binary is a Linux ELF; they need
  secrets the master never holds), and its Pin still
  says "wipe/bootstrap/restore ceremony" (`:6746`).
  Oracle: no cite above still reads as described.
  Rank: 4 · V · C1
- The default-organization client still says the PUT
  must name a live seat
  (`client/identity-default-organization.ts:9`), and a
  test comment says the seat remains
  (`tests/api-identity-default-organization.test.ts:162-164`,
  beside the `seedSeat` fixture,
  `tests/root-admin-fixture.ts:112`), though no seat
  document exists. Say an accepted
  membership: a removed membership head is 400, and an
  accepted membership is 201
  (`api/organization-requests.ts:120-129`). Oracle:
  neither comment names a seat document.
  Rank: 4 · V · C1
- Comments name absent code. Comments cite
  `appendMessagePairOnce` and `appendMessagePairAlways`,
  which do not exist:
  five in `api/` (`api/api.ts:1418`,
  `api/derive-documents.ts:33`,
  `api/message-pair.ts:96`, `api/routes.ts:732`,
  `:2723`), two explaining stamp order by
  "appendMessagePairOnce's nowUtc()"; three in `tests/`
  (`tests/api-shadow-ledger-auth.test.ts:280`,
  `tests/derive-documents.test.ts:20`,
  `tests/document-family.test.ts:285`). More:
  `sendWriteResponse`
  (`tests/pair-write-coverage.test.ts:55`);
  `MEMBERS_WIRING` (`api/routes.ts:510`,
  `api/validators.ts:473-474`); and the replay fast
  path, which the code lacks — nothing at the gate reads
  a request to serve a stored response — yet is described at
  `client/flow-mutations.ts:559-560`, its "fast" and
  "path" a line apart, and in `tests/`
  at `tests/api-identity-document.test.ts:178`,
  `tests/api-member-documents.test.ts:407`,
  `tests/api-shadow-ledger-tokens.test.ts:288-290`, and
  `tests/drift-roster.test.ts:640`. Two C4 tombstone
  comments narrate a `/members/` document-trio history
  the code does not have — the parent resolves from
  heads (`resolveViaMembershipPairPlane`,
  `api/derive-states.ts:211-234`) — at
  `api/derive-states.ts:38-41` and `:504-505`. Seven
  comments name moved paths (`api/flow-graph-diff.ts:15`,
  `tests/presenter-project-detail-impact.test.ts:16`,
  `tests/presenter-identity-detail.test.ts:16`,
  `tests/presenter-project-patch.test.ts:10`,
  `tests/api-facade-write-preconditions.test.ts:26`,
  `web-app/app/flow-operations.ts:720`, `:875`);
  `api/request-context.ts:42-45` keeps `requestAt` in
  a requests row,
  `api/postgres-client.ts:2-3` taking advisory locks
  inside `begin`, `api/backend-memory.ts:50` and
  `api/store-serializer.ts:7` ordering cross-process by
  advisory locks, and ARCHITECTURE.md:230-235 calling
  reads an open write-gate transaction's; and one
  comment appears twice (`api/mock-data.ts:179-183`,
  `:190-194`). Reword each to the
  code that runs today, or delete it where the code now
  says it. Oracle:
  `git grep -nE 'appendMessagePair|sendWriteResponse'`
  and `git grep -nE 'MEMBERS_WIRING'` find nothing
  under `api/`, `client/`, `tests/`, or TEST-PLAN.md,
  and every fast-path hit there, read across line
  breaks, names code that runs, as
  `tests/backend-postgres.test.ts:12-13`'s driver
  Buffer path does
  Rank: 4 · V · C1
- The message-plane spec cites a TODO.md line. It
  cites five, in
  `docs/superpowers/specs/2026-09-23-message-plane-design.md`:
  `:135` (`TODO.md:1313-1324`, the retries), `:136`
  and `:885` (`TODO.md:1340`, the latched write),
  `:177` (`TODO.md:1580`, the cross-party delegation),
  and `:274` (`TODO.md:2726`, the `FA_GIT_SHA`
  bullet). Each has moved, and every edit to TODO.md
  moves it again. Oracle: the spec names each by title
  and no line number: "API retries, unified"; "A
  latched write aligned to RFC 9110 §13.1.1"; "The
  cross-party delegation ledger"; and, for the
  `FA_GIT_SHA` bullet, which has shipped,
  `docs/superpowers/specs/fa-git-sha-design.md`
  Rank: 4 · V · C1
- `./bin/measure --record` writes the literal `'unknown'` as
  `cpuModel` (`web-app/app/measure.ts:971`). Deno exposes
  no CPU-model API — `navigator.hardwareConcurrency` is a
  count — and a `sysctl` read is unverifiable and
  macOS-only. The twelve newest of the sixteen rows in
  `measurements/history.jsonl` store `"unknown"`. The truthful
  shape omits the field rather than storing a sentinel,
  which needs `measure-core.ts`'s field type and
  `shapeHistoryLine` (:49, :284) together with
  `measure-viz.ts:1052`, whose `|| ''` is itself the
  default-value sin. Oracle: a row with no `cpuModel`
  key renders without the separator.
  Rank: 4 · V · C1
- TEST-PLAN.md's Pin lines lag their pins. R4's says
  `RecordDetailEditPresenter` carries no CLI test
  (`:7185`), R6's omits 'a select attribute renders
  no constraint picker', and B3's names no test, where
  `tests/browser/landing.test.ts` 'unsigned landing stays
  and signs in' presses that button and lands on
  `/auth/`; all three are stale. Oracle: each named
  Pin line names its test, and each named claim matches
  the code
  Rank: 4 · V · C1
- Four phrases of the double-click text leave a reader
  to guess. FLOW-CANVAS.md `## Camera rules` says a
  press on the same element "keeps its own path"
  without saying what the path does (a press on a
  node's body applies the click's selection rule,
  `nextSelectionForNodeClick` — Shift adds the node,
  Meta or Ctrl toggles it — and, unless the flow is
  locked, starts its drag and captures the pointer; a
  press on its port selects that node alone, whatever
  the modifiers, and starts a connect and captures the
  pointer; an edge press selects the edge and starts
  nothing; each emits `open-panel: true` inside the
  window); its third-press sentence's "on the same
  element" reads as where the third press lands, where
  it means the double-click stays on the first press's
  element, and "chains from the second" does not say
  the window and the slop restart at the second press.
  TEST-PLAN F13 and Scoring score a panel that "names
  another node", where the Layer 2 pin decides a panel
  that does not name that node, so a panel left open on
  an edge falls between PASS and BLOCKED. Oracle: the
  paragraph says what the same-element path does and
  what restarts at the second press, and F13 and
  Scoring say "closed or does not name that node"
  Rank: 4 · V · C1
- A derived map of every storage prefix, gated by
  `--check`.
  Rank: 4 · V · C1
- The keeper's header says only a hide or an end drops
  the fold. `client/notification-keeper.ts:54-57` says
  nothing else touches it, where `fault()` (`:260`)
  lets go of the fold and the ring it owes, as the
  hands' comment (`:69-73`) says. Oracle: the header
  names the fault beside a hide and an end
  Rank: 4 · V · C1
- `landMembership` takes thirteen positional arguments
  (`api/invitations-domain.ts:374-388`), four of them
  strings beside each other (`requestAt`,
  `operationId`, `name`, `stateName`), so a call that
  swaps two type-checks. Oracle: it takes one options
  object, and its two callers (`:896`, `:1606`) name
  every field
  Rank: 4 · V · C1
- Move `addUtcSeconds` beside `nowUtc`. It sits in
  `shared/work-order-claims.ts`, and most of its callers
  are no work order's (`api/password-tickets.ts`,
  `api/forgot-password.ts`,
  `api/derive-identity-spine.ts`,
  `client/invitations.ts`), where `nowUtc` lives in
  `shared/types.ts`. Oracle: the module that exports
  `nowUtc` exports `addUtcSeconds`, and no import of it
  names `work-order-claims.ts`.
  Rank: 4 · V · C1
- A statement timeout answers 504 and logs no cause.
  Postgres's 57014 is one of `TIMEOUT_CODES`
  (`api/errors-postgres.ts`), mapped to 504 with the
  driver's timeouts and lost connections
  (`mapPostgresError`), and what is logged of the answer
  is its status and latency, so the operator cannot tell
  a statement cancelled at 30 s (`STATEMENT_TIMEOUT_MS`,
  `server/postgres-gate.ts`) from a dropped connection.
  Oracle: a 504's log line names the code that caused
  it.
  Rank: 4 · V · C1
- The set-password page can say an account has a name
  it does not. Where a link asks for a name (`&name`,
  `setPasswordLinkOf`, `api/mail-messages.ts`) and its
  person holds identity PII when it is redeemed,
  `nameRuling` (`api/authentication.ts`) refuses the
  name 400 `the name is already set`, and the page
  (`web-app/auth/set-password.ts`) says "This account
  already has a name.", whatever that identity PII
  holds, an empty name among them. Two doors mail such a
  link, each to a person with no identity PII: an
  invitation, to a new address or to a person who holds
  it by member PII alone (`lacksName`,
  `api/invitations-domain.ts`), and a Resend, to a
  person with no password credential
  (`postInvitationDelivery`). Forgot password never
  asks. Such a person gains identity PII only by their
  first password or by sign-up, each of which requires
  a name and lands a password credential, and that
  credential supersedes every ticket that landed before
  it (`judgePasswordTicket`, `api/password-tickets.ts`).
  So the page says it only of a ticket that landed
  after: an invitation or a Resend that read the person
  before their first password or sign-up, and landed
  its ticket after it (`landHoldingAddress` compares the
  holder's id, not its source, and a Resend's ticket
  statement reads nothing again; read from the code, not
  run). That person holds the name they gave, and
  the words are true. Identity PII that holds an
  address and an empty name is on rows older than the
  member PII unit alone, where an invitation wrote an
  address and no name: no door or seed writes one
  (`putIdentityPii` empties no name; 'every seeded
  name is one the name rule accepts',
  `tests/mock-data-valid.test.ts`), and the re-seed
  that unit's deploy requires removes them. So no user
  meets the false words, and the branch stands for the
  race it answers. Fix: words true of any slot, "This
  link sets no name. Set your password to continue."
  Oracle: a page pin that the 400 `the name is already
  set` shows words that claim no name.
  Rank: 4 · V · C1
- Eight calls made during the "Chats" build await the
  operator's word.
  `docs/superpowers/specs/chats-design.md`, "Calls made
  during the build", lists b1 to b8, each made by the
  master session where the page passage was silent, and
  says "The operator has not yet confirmed these." The
  product ships all eight: a write's answer is what the
  page holds (b1); one edit at a time (b2); a save keeps
  what was typed while it was out (b3); the chat's own
  gestures never leave focus on the page (b4); a failed
  first read is one row of the message list (b5); a
  save's 412 owes a read (b6); a send-on's reopen on a
  held draft is the person's open (b7); an unchanged
  Save writes nothing (b8). Oracle: the design says of
  each call that the operator confirmed it, or what
  replaced it, and a call replaced has its red test
  first.
  Rank: 4 · V · C1
- Two cites in TODO.md name a line past their file's
  end. `tests/api-member-documents.test.ts:407`
  ("Comments name absent code.") is in a file of 222
  lines, and
  `web-app/app/presenters/flow-designer-view.ts:457`
  ("Fewer body decodes.") in one of 439. Nothing checks
  a cite, so one whose line still exists can name other
  code than its entry means, and none of the about 460
  `path:line` cites here is known to be right. Fix:
  correct the two, and a check that fails on a cite
  naming a missing file or a line past its file's end.
  Oracle: that check, green over TODO.md.
  Rank: 4 · V · C1
- Stale-history comment cleanup as one pass — comments
  still describe a past state as present. Sampled:
  `web-app/app/measure-cli.ts` names a Node harness;
  `web-app/app/page-request-profile.ts` says "No-op in
  Node"; `tests/drift-states.test.ts` says derive-states
  is unread in production while `api/routes.ts` imports
  it; `api/routes.ts` claims a revival dual-write, though
  no states row half exists; `states.postEvent`,
  defined nowhere, is named at `api/routes.ts:362`,
  `:1094`, `:1130`, `:1171` and `api/mock-data.ts:872`;
  and `web-app/app/root-redirect.ts:6-7` says esbuild and
  `./build` where `deno bundle` and `./bin/build` run.
  The pass derives its list by reading. The
  "remove the comment … when done" and "revise both
  comments when done" pointers other entries carry are
  those entries' property, not this pass's
  Rank: 4 · V · C2
- Cited line numbers drift. TODO.md cites code as
  `file:line`, and most of those lines have moved
  since they were written, so a cited line is a place
  to start looking, not an address. The bell reaches
  the browser's close-out (`38e7f1ddc`) moved every
  citation into a file that branch changed by the lines
  the branch moved, and verified only those in its own
  entries, so a citation already drifted on master now
  names the same wrong line at its new number; the
  review sampled `api/api.ts:1011`,
  `api/backend-postgres.ts:111`,
  `api/backend-memory.ts:50`, and `api/mock-data.ts:872`.
  Oracle: every `file:line` in TODO.md names a line that
  holds the symbol cited beside it, or the citation
  names the file and symbol without a line.
  Rank: 4 · V · C2
- Unpinned but pinnable — TEST-PLAN covenants with no
  test, or no test for the part a sub-bullet names, in
  TEST-PLAN order. Each names the lowest layer that
  could express it. The walk observes these; nothing
  else proves them. TEST-PLAN.md's "see
  Unpinned but pinnable" references land here.
  - A real `./bin/build` run — its exit code, the ZIP it
    writes, and that ZIP surviving the walk, plus the
    artifact's contents: the 29 `PAGE_REGISTRY` files
    (the eight A2 names, `api-documentation/index.html`
    among them), the `fusion-angle` executable, the
    content-hashed `assets/app.<hash>.js`,
    `styles.<hash>.css`, and `pages-*.<hash>.css`,
    `site/asset-manifest.json`, the woff2 fonts, the 18
    page directories, and the API documentation's catalog and
    samples generated separately from `PAGE_REGISTRY` (A1, A2, J3) — Layer
    1, an integration test in the shape of
    `tests/deploy-cli.test.ts` that spawns `./bin/build
    --no-zip` into a temp dir; today the 29 is pinned in
    the registry alone (`tests/page-registry.test.ts`), and
    `tests/server-zip-metafile.test.ts` regex-checks the
    build scripts and walks one `deno info` graph
  - The mock-data reveal's 12 printed lines carry the
    addresses of Tony Stark and Sarah Chen
    (`seedAddress`, `api/mock-data/seed-address.ts`) by
    name, not merely a count of 12 (A3) — Layer 1,
    `tests/pg-seed.test.ts` `'mock-data seed prints every
    human sign-in'`; the one `demo@example.com` left
    there is the synthetic formatter test's
  - The live root redirect — exactly one transition, and
    a navigated URL that is never `auth/` or `snapshots/`
    (A4) — Layer 2, a CDP test under `tests/browser/`;
    the computed destination is pinned
    (`tests/apex-destination.test.ts:53`, `:64`), the
    live transition is not: `tests/browser/landing.test.ts`
    opens `/landing/index.html`, never `/`
  - No console error and no 501 during a real
    unauthenticated page load (A5) — Layer 2, a CDP test
    capturing console messages and the network log
  - The seeded Stark Industries domain, `acmecorp.com`
    (AA3) — Layer 1, a `sharedMockDb()`-backed test; the
    signed-in name and the organization's name are pinned
    (`tests/browser/sign-in.test.ts`,
    `tests/browser/organization-in-page-url.test.ts`)
  - Create Project stays disabled while only SOME active
    objectives are scored (AA22, AA22a) — Layer 1, a
    `conversionIsReady` fixture in
    `tests/presenter-idea.test.ts` with two or more
    objectives partly baselined; today's fixtures are
    N=1, which cannot tell `.every()` from `.some()`, or
    N=2 all scored
  - The Add-Member dialog's switch to AI showing the AI
    form, and that form's disabled-until-Model Create
    gate (AA4, AA7a) — Layer 2;
    `tests/browser/member-create.test.ts` drives the
    Human default and the switch to Service, and no
    test drives the AI form
  - The live membership-derived roster and the Ideas list's
    membership and counts against the real mock seed —
    which humans and which idea titles render on Stark
    (AA6, AA7, AA12, AA14) — Layer 1, a boot-level test
    in the spirit of `tests/mock-flow-readiness.test.ts`
  - The Projects list count after a live idea-to-project
    conversion, seeded 16 plus 1 (AA24) — Layer 1,
    chaining `postIdeaConversion` into
    `getProjects().length` in
    `tests/adapters-projects.test.ts`
  - The flow designer's toolbar and header chrome as
    specified — the visible labels, Zoom −, the trash
    icon, and the Locked / Auto Layout / Auto Fit
    switches sitting in the header (AA26) — Layer 2;
    browser tests click Undo, Zoom +, and the three
    switches, which proves each present, and
    `tests/presenter-misc.test.ts` pins the Undo, Redo,
    and Delete buttons
  - Every member unassigned on a brand-new node, the
    `memberIds: []` shape (AA28) — Layer 1, one more
    assertion in `tests/presenter-misc.test.ts`'s
    `'buildNodePanel marks currently assigned member
    checkboxes as checked'`
  - The 800 ms auto-save debounce timing itself (AA29,
    AA40) — Layer 2, measuring the delay between a
    properties-panel edit and the resulting PUT
  - Two presses on the canvas inside the double-click
    window opening no panel, which is what a double-click
    on Create's outgoing edge comes to (AA30) — Layer 1, a
    scenario in `tests/flow-fsm-scenarios.test.ts`; the
    golden SVG pins that edge with no `data-edge-id` and
    no label, so a press there is a canvas press
  - Sign In as the mode the auth page opens in — "Welcome
    back", and a "Sign in" button with its arrow icon (B4)
    — Layer 2, extending
    `tests/browser/sign-in.test.ts`
  - The auth form's client-side validation messages —
    "Email is required", "Please enter a valid email
    address", "Password must be at least 6 characters"
    (B6, B7, B8) — Layer 1, by exporting `validateEmail`
    and `validatePassword` from `web-app/auth/index.ts`
  - The exact rejection string "Invalid email or
    password." (B9) — Layer 2;
    `tests/browser/sign-in.test.ts` checks only
    `error.length > 0`
  - The Sign Up mode's title, subtitle, hidden Password
    field, prompt, and "Send link" button, and its
    refusal of an address that is not a mailbox (B10,
    B11) — Layer 1, by exporting `MODE_WORDS` and
    `validateMailbox` from `web-app/auth/index.ts`
  - The email refusal coming back when a filled Sign In
    form has its email cleared and is submitted (B12) —
    Layer 2; the submit handler is inline in
    `web-app/auth/index.ts`, and
    `tests/browser/set-password.test.ts` submits a blank
    address in forgot mode alone
  - The auth form resetting on each switch between Sign In
    and Sign Up, its values, both refusals, the notice,
    and the alert gone (B13) —
    Layer 2; `enterMode` is inline in
    `web-app/auth/index.ts`
  - The footer's "Privacy Policy." (B14) — Layer 1, one
    more assertion in `tests/auth-panel.test.ts`'s 'auth
    subhead and legal line are honest', which pins the
    words before it
  - `resolveOrganizationGate(nonEmpty, <a gated page
    other than invitations>)` returning the list (B28) —
    Layer 1, one more assertion in
    `tests/boot-organization-gate.test.ts`, whose
    present pin lets a mutation survive
  - A header landmark and a main-content region rendering
    on `dashboard/` (C1) — Layer 2, extending
    `tests/browser/sidebar.test.ts` or
    `tests/browser/sign-in.test.ts`; the sidebar and the
    dashboard load are pinned, these two are not
  - The sidebar's 12 links' visible labels (C2) — Layer
    1; `tests/nav-items.test.ts` pins the five headings
    and the twelve `data-page-link` keys in order, never
    the link text
  - The header's search bar, and the retired greeting
    being truly absent from the live DOM (C3) — Layer
    2; `tests/header-organization.test.ts` pins the
    stat tiles and the organization control, which
    renders a `<select>` for two or more organizations
    by design
  - The visual order of the four dashboard surfaces and
    the painted dual-concentric and bipolar arcs (C4) —
    Layer 2, reading the rendered SVG arc paths
  - Each sidebar link's click actually navigating to its
    target page (C5) — Layer 2, clicking each
    `PAGE_REGISTRY` sidebar link and reading
    `location.pathname`
  - The sidebar staying fixed while the main content
    scrolls (C6) — Layer 2, reading the sidebar's
    bounding rect before and after a scroll
  - The mock seed's per-org and global entity and roster
    counts landing in their stated bounds — ~6 ideas, ~16
    projects, ~4 flows, 6 humans, 4 AIs, ~11/~17/~5
    globally (C7) — Layer 1, a `sharedMockDb()`-backed
    test beside
    `tests/adapters-dashboard-mock-seed.test.ts`, which
    covers only the Impact and objective baselines
  - The six conversational prompt labels on the create
    form — "Give your idea a clear title" and its five
    siblings (D5) — Layer 1, an assertion on
    `IdeaCreatePresenter`'s rendered label text; the
    cited test reads field values, never the fixed
    strings around them
  - The read-mode Problem & Solution card's exact field
    set and its em-dash-for-empty-optional rendering
    (D11) — Layer 1; `presenter-idea.test.ts` excludes
    `renderShell`/`renderUpdate` by choice, and
    `makeRecordingContainer`
    (`tests/presenter-project-detail-impact.test.ts:28`)
    already renders a DOM-slot shell under `deno test`
  - Cancel restoring the original after an edit (D12,
    D14) — Layer 2; `tests/browser/ideas.test.ts`
    drives Edit into editable inputs, and its one
    Cancel press follows no typing, so a Cancel that
    kept an edit passes
  - The composed header action-button SET per idea state
    — Send Back / Approve / Edit together for
    `in_review`, only Edit otherwise, and only Cancel /
    Save in edit mode (AA18, D15, D29, D32, D32a) — Layer
    1, a presenter test rendering
    `IdeaPresenter`/`IdeaEditPresenter`'s action slot end
    to end; today only the state predicates
    (`isReviewable`, `canSubmit`, `isConvertible`) are
    unit-tested in isolation
  - A `promoted` idea's badge label reading exactly
    "Promoted", not "Approved" (D24) — Layer 1, an
    assertion on the label; `promoted` fixtures exist
    (`tests/presenter-idea.test.ts:463`, `:750`) and none
    reads it from `IDEA_STATE_CONFIG`
    (`web-app/app/presenters/state-display.ts:34-37`)
  - The convert page's error states (D35) — Layer 1;
    `web-app/ideas/convert.ts` hand-rolls two
    `buildErrorState` calls, the idea's and the
    objectives' (`:99-120`, `:121-142`), outside the
    shared `loadInto` helper, whose own error state is
    pinned (`tests/loading-states.test.ts:79`)
  - The "New Idea" button and the create-form Cancel —
    each a click then `navigateTo` (D4, D9) — Layer 2; no
    test clicks either
  - A live drag on any list but projects — the ideas list
    (D36, D37) and an objective row (K6) — Layer 2;
    `tests/browser/list-reorder.test.ts` drags
    `[data-project-card]` and nothing else
  - The org-scoped projects list count landing at its
    stated lower bound with the paint-timing wait honored
    (E1) — Layer 2, waiting on the card count before
    asserting
  - The per-metric absent-placeholder rule — which of
    Time, Cost, and Impact produced the em-dash — on the
    list card's `project-metric-grid`
    (`ProjectPresenter`'s `#buildMetrics`, which no test
    reads) and on the detail page (E1, E4) — Layer 1,
    three fixtures in
    `tests/presenter-projects-organization.test.ts` each
    zeroing one baseline; the only candidate today
    searches the whole rendered shell and finds Impact's
    em-dash whatever Cost holds
  - The status badge's active or pressed styling (E2) —
    Layer 2; the live badge click is pinned
    (`tests/browser/projects.test.ts`)
  - A live modified click on a project card's title
    opening a new tab on `projects/?id=<id>` (E3) —
    Layer 2; the title's `href` is pinned
  - The open project's dates and progress bar
    rendering with data (E4) — Layer 1, extending
    `ProjectDetailPresenter`'s coverage in
    `tests/presenter-projects-organization.test.ts`
  - The absence of a Team card in the project panel
    (E5) — Layer 1, an exclusion assertion on
    `ProjectDetailPresenter.renderShell`
  - The "Flow creation limited to approved projects only"
    and "No flows yet" empty-state copy painting for a
    zero-flow project (E6) — Layer 1, asserting that
    paragraph directly; the New-Flow-button test passes
    `flows: []` for both branches and never reads it
  - The New Flow dialog's fields — Flow Name input,
    Create / Cancel — and the live navigation into the
    designer after Create (E7, AA26) — Layer 2, driving
    the dialog on an approved open project
  - Cancel restoring a project after an edit (E10) —
    Layer 2; the one Cancel in
    `tests/browser/projects.test.ts` that reads the name
    back, 'Cancel shows what another tab saved meanwhile',
    reads the project again on the way out, so a Cancel
    that kept the edit passes
  - `#project-review-actions` and
    `#project-lifecycle-actions` carrying `hidden` while
    editing and reappearing on Cancel (E10a) — Layer 1;
    no test names either id
  - The drop indicator's appearance and the card
    following the pointer mid-drag (E11) — Layer 2,
    extending `tests/browser/list-reorder.test.ts` past
    the before/after order
  - `canShowPort`'s third branch, an unwired Create
    node showing its port (F10) — Layer 1,
    `buildGraphSvg` with a Create node that has no
    outgoing edge; the golden SVG pins the other two
  - A second press that lands on a node centering slid
    under the first press's point (F13) — Layer 2,
    `tests/browser/canvas-gestures.test.ts`, beside 'a
    double-click on a second node under an open panel
    keeps the panel on it (F13)', which does not aim its
    second press at a node: the pair keeps the panel on
    the node the first press hit. A `mousedown` focuses
    the pressed node, and its `focusin` dispatches
    `canvas-focus`
    (`web-app/app/flow-interactions.ts:788-801`), which
    selects it and re-centers; the page replaces the
    pressed node inside the `pointerdown` listener, so
    Chrome's focus default should find it gone — by
    reading, not by test. The Layer 1 scenario 'a press
    on a node slid under the first press point neither
    selects nor drags it (F13)' pins the pointer path
    alone
  - The connect preview's markup — the "New State" ghost
    card, the grey straight line, and the bezier with its
    arrowhead (F15, F19, F23) — Layer 1,
    `buildConnectPreview` via `buildGraphSvg`
  - Auto Fit's refusal on the zoom BUTTONS (`withZoomedIn`
    / `withZoomedOut` through `#guardAutoFit`,
    `web-app/app/presenters/flow-designer.ts:876-902`)
    (F29) — Layer 1, `tests/flow-designer-presenter.test.ts`
    for the buttons (only the wheel path is covered); the
    step path's 0.25 floor
    (`web-app/app/flow-camera.ts:42-45`) is pinned
    (`tests/flow-camera.test.ts` 'zoom stays within
    0.25..2 after 30 steps either way'), and so is the
    fit path's `MIN_ZOOM` clamp
    (`tests/flow-zoom-to-fit.test.ts:166`, `:206`, `:251`)
  - The pixel-identical position restore across an undo
    (F34) — Layer 1, asserting `positionX`/`positionY`
    after the undo in `tests/flow-undo-cursor.test.ts`
  - Backspace as a delete chord —
    `reduceDesignerShortcut` handles `Delete ||
    Backspace` in one branch and only `Delete` is
    asserted (F38) — Layer 1, one more `chord({ key:
    'Backspace' })` case in
    `tests/flows-detail-shortcuts.test.ts`
  - The Delete toolbar button's `disabled` attribute
    under lock (`FlowDesignerPresenter#canDelete`) and
    the attribute picker's own `disabled` attribute when
    locked or when nothing is free (F40, F71) — Layer 1,
    `tests/flow-designer-presenter.test.ts` and
    `tests/presenter-misc.test.ts`
  - The canvas reverting after each of several Undos
    (F45) and after leaving and reopening the designer
    (F46), as distinct from the server state — Layer 2,
    `tests/browser/canvas-*.test.ts`; one Undo is pinned
  - Pan mode surviving a second drag in one session (F49)
    — Layer 2, `tests/browser/canvas-pan.test.ts`
  - The `if (ke.repeat) return` auto-repeat guard (F50) —
    Layer 1 if it is extracted as a pure predicate beside
    `nextCanvasTabIndex`, Layer 2 otherwise
  - The node panel's members fieldset — the alphabetical
    ordering of the HUMANS and AIs groups and the
    `<legend>Members</legend>` text (F58) — Layer 1,
    `tests/presenter-misc.test.ts`
  - The Create and Archive panels' shape — no
    `#prop-node-members`, no
    `#prop-node-attribute-picker` (F63, F64) — Layer 1,
    `assert.doesNotMatch` in
    `tests/presenter-misc.test.ts`
  - The NOT READY row — its subtitle copy and
    `aria-disabled` (Layer 1; the adapter test pins
    `problemCount` and nothing connects that to the page
    glue's rendered string), and the click handler's
    `data-flow-id`-absence guard (Layer 2) (WB4, WB4a)
  - The relative-timestamp formatting, a newly created
    work order's tab, and the Left and Right keys between
    the tabs (WB10) — Layer 2
  - Workbox data surviving a page navigation (WB17) —
    Layer 2
  - The client-side 412 recovery in the workbox's work
    order box — re-GET, conflict notice, warning toast, no
    auto-retry (WB19a) — Layer 1 first:
    `WorkboxDetailPresenter`'s own `conflictNotice`
    parameter carries no rendering test, unlike
    `RecordInstancesPresenter`'s; then Layer 2 for the
    live sequence
  - "Archived by Me" listing work by the member who made
    the archive transition alone, whatever the node's
    members (WB21) — Layer 1; `partitionInboxItems`
    reads only `transition.memberId`, and no fixture
    varies the node's members
  - The stats page shell's absences — no left toolbar, no
    slide-in props panel, no marquee — and the pointer
    cursor over a node (FS1) — Layer 2, reading computed
    cursor style and confirming those elements are absent
    from the DOM; the `buildShell` test asserts what is
    present, never what is not
  - The live Stats-button and back-button navigation and
    the preserved `projectId` (FS2) — Layer 2; the back
    handler is inline in `web-app/flows/stats.ts`
  - The painted border and tint ramp — yellow/red hot,
    cool teal — and the plain Create and Archive borders
    (FS3) — Layer 2, reading the colour `--heat-t`
    resolves to
  - The mouse-out wiring that hides the stat card
    (Layer 2, inline in `flows/stats.ts`), and that card
    carrying no inputs and no Save button (Layer 1, over
    `FlowStatsPresenter.buildCard`'s output) (FS4)
  - Review's card subtitle naming its two seeded
    reviewers (FS4) — Layer 1, extending
    `tests/mock-data-stats-window.test.ts:20`, a
    `getFlowStats` test on the real Customer Onboarding
    flow that asserts only its visit heat
  - The live click-to-unpin on empty canvas and the
    re-pin to another node (FS5) — Layer 2;
    click-to-pin is pinned
    (`tests/browser/flow-stats-pan-zoom.test.ts`)
  - Data Capture's two seeded members with an outgoing
    edge — the premise beneath FS6's "no triangle on any
    of the four nodes" (FS6) — Layer 1, the same
    `sharedMockDb()`-backed `getFlowStats` assertion FS4
    wants, extended to Data Capture. The composed hazard
    rules are pinned, but the seed shape they rest on is
    read, not asserted, and
    `tests/mock-flow-readiness.test.ts` pins Customer
    Onboarding READY, which excludes zero-member and
    dead-end nodes but not the one-member `warning` case
  - The lit path's normal paint and the dimmed
    opacity's painted ~30% (FS7) — Layer 2; the live
    stepper click is pinned, and the presenter test
    pins only `data-dim` and `data-on-path`
  - The painted contrast of the hover card's text
    (FS8) — Layer 2, reading computed contrast; the node
    text on the tints is pinned
  - The redirect to `flows/index.html` when `flowId` is
    absent (Layer 2; `init()` in `web-app/flows/stats.ts`
    is exported but untested) and the "Here now" WIP
    count agreeing with the Workbox's count for the same
    node (Layer 1 or 2, over one fixture) (FS9)
  - The Organization stat grid's Projects and Ideas stat
    CELLS specifically (G9) — Layer 1,
    `tests/presenter-projects-organization.test.ts`; the
    cited test decides Active People and a usage bar, and
    Projects and Ideas each render twice
  - The Organization edit form's prefill — the two inputs
    carrying the current Name and Domain as `value`
    attributes (G10) — Layer 1,
    `tests/presenter-projects-organization.test.ts`,
    whose edit-form test already calls
    `toGeneralInfoDraft` (`web-app/app/organization-view.ts:44`)
    and makes no `value=` assertion
  - The sidebar member chip's live click to the profile
    (G12) — Layer 2; `tests/sidebar-member.test.ts`
    pins the destination, and no browser test clicks
    `.sidebar-member`
  - The search match-fields for AI members on name,
    skill focus, and model id (G13) — Layer 1, the
    members QUERY in `tests/api-memberships-query.test.ts`,
    which pins the human fields and an AI's description
  - The AI dialog's "Model is required" toast-then-no-POST
    gate (G14, G14a) — Layer 1 or 2; `submitAIForm`
    (`web-app/members/index.ts`) carries no test
  - Member detail's keys — Enter in a text field saving
    it (G23), and Escape discarding an edit on a human
    page with no failed save (G22) — Layer 2; both
    handlers are inline in `web-app/members/member-panel.ts`.
    The Save button's own toast and return to read mode
    are pinned (`tests/browser/member-strengths.test.ts`),
    and so is Escape after a refused AI save, which reads
    what is stored
    (`tests/browser/member-save-conflict.test.ts`)
  - Member detail's back button returning to the members
    list (G23a) — Layer 2; no test presses
    `#member-back-btn`
  - An event's `jti`, `parentJti`, `action`, and `at`
    reaching the presenter through one real adapter call
    (G25) — Layer 1; the two adapter tests that call
    `getTokenChainsFor` each assert a refusal, the test
    G25 cites ('getTokenChainsFor groups one identity's
    tokens') is gone, and the presenter test that
    renders `parentJti` hand-builds its fixture
  - A pending sent row's own state badge (V8) — Layer 1,
    `presenter-invitation-list.test.ts`, scoped to the
    row, since the sent filter chips also render
    Pending; the "Invited {date}" sub-line and the
    declined and revoked badges are pinned
  - The sidebar marking the open page's link with
    `aria-current="page"` (G42) — Layer 2, beside C5's
    clicks; `initActiveNavItem`
    (`web-app/app/nav-highlight.ts`) carries no test
  - The Organization edit discarded by Cancel and by
    Escape, the Domain back to its stored value and no
    toast (G38, G39) — Layer 2; both handlers are inline
    in `web-app/organization/index.ts`, and the presenter
    test pins only that Cancel renders
  - The not-found page's rendered message and link (H2) —
    Layer 2, a CDP test navigating to an unknown route
  - `initState`'s own hydration of a VALID stored
    `fusion-angle:sidebar-collapsed` value, and the
    sidebar storage-event listener (I8, I28) — Layer 1,
    `tests/state-init.test.ts` (only the corrupt-value
    rejection is tested) and a synthetic `storage`
    event for `STORAGE_KEY_SIDEBAR` after
    `initListeners`; a page load keeping a valid value
    is pinned
  - `.mobile-header` going hidden again after the
    viewport is restored to ≥768px (I10) — Layer 2, one
    more assertion beside the `#desktop-sidebar` restore
    check in `tests/browser/viewport.test.ts`
  - The whole mobile drawer — hamburger open, backdrop
    and nav-link close, Escape close, and the Tab focus
    trap (I11–I15) — Layer 2; `initMobileDrawer`
    (`web-app/app/mobile-drawer.ts`) carries no test but
    `tests/browser/viewport.test.ts`'s breakpoint check,
    a different concern
  - The command palette's Cmd+K binding, Escape close,
    and arrow-key and Enter navigation (I16, I18, I19)
    — Layer 2; Ctrl+K open and close are pinned
    (`tests/browser/command-palette-search.test.ts`),
    and the key-index logic is unexported inside the
    DOM listeners
  - The toast's top-center position (I23) — Layer 2,
    reading its computed position; the ~6-second
    auto-dismiss is pinned (`tests/toast-pause.test.ts`)
  - The newest-on-top `prepend` order and the
    specifically OLDEST toast being the one evicted at
    the cap (I25) — Layer 2; today's browser test raises
    toasts with identical text, so it cannot tell which
    one was removed
  - No uncaught exception across five or more signed-in
    pages, Billing among them (G42, I27) — Layer 2,
    collecting `Runtime.exceptionThrown` as
    `tests/browser/organization-in-page-url.test.ts` does
    for one switch
  - The skip link's tab order and its focus destination
    on Enter (Layer 2), and the single `<main
    id="main-content">` landmark (Layer 1, a static scan
    of `web-app/app/components-layout.html`) (I29)
  - The wildcard `::view-transition-group(*)` and
    `::view-transition-old/new(*)` selectors carrying
    `animation: none` inside the reduced-motion block
    (I30) — Layer 1, one more `block.includes(...)`
    assertion in `tests/base-css-motion.test.ts`
  - The objectives presenter's render ORDER — the active
    list in position order (K1) and the Archived
    sub-section sitting under Active (K4) — Layer 1,
    `tests/presenter-organization-objectives.test.ts`;
    its assertions are unscoped `.includes()` calls that
    prove presence, not order
  - `postObjectiveRevision`, the rename write (K3) —
    Layer 1; no test anywhere calls it
  - Reactivation returning an objective to the active
    list as a live transition (K5) — Layer 1; the
    presenter fixture feeds static active and archived
    arrays
  - The `sent_back` branch of baseline-slider editability
    (K9) — Layer 1; only `under_review` is exercised,
    though the code path is shared
  - The project action bar's per-state button set —
    Decline and Send back present on `sent_back`, the
    View history button (`data-action="view-history"`)
    present on approved or archived (K16, K30) and
    absent on `sent_back` (K9), and no Score button or
    modal at `under_review` (K10) — Layer 1,
    `tests/presenter-project-action-bar.test.ts`
    fixtures for the states nothing feeds;
    `buildReviewActions` and `buildLifecycleActions` are
    different methods and only some states are covered
  - Dirty-tracking staying reset across a re-render
    after Save (K14) — Layer 1; a browser test pins
    Save disabling again, but cannot tell a repaint
    from the typed value staying in the input
  - The no-payload-save guard — an unmoved slider never
    calls `postProjectBaselineScoring` (K18) — Layer 1;
    only the disabled Save on actual sliders is pinned
  - The actual slider's own `value` attribute pre-filling
    with the latest actual (K21) — Layer 1, extracting
    that attribute and asserting on it; `'shows latest
    actual with sign'` searches the whole rendered blob,
    where the ASCII form is a tautology against every
    slider's `min="-100"`
  - The absent visible text label on the column header
    (K24) — Layer 1
  - Green-for-positive and red-for-negative on the gauge
    (K28) — Layer 1, asserting the colour inside each
    side's OWN `<linearGradient>`; the tri-gradient test
    confirms all three stops appear somewhere across four
    gradients, and swapping `gauge.ts:108-110`'s
    assignment keeps the suite green
  - The always-present muted `gauge-arc-track` at every
    value, including zero and undefined, and the
    Baseline and Actual arcs told apart by radius and
    by the legend's dots (K28) — Layer 1 in `gauge.ts`,
    or a DESIGN-SYSTEM CSS check
  - The production temporal-name resolver (K7, K30) — an
    inline, unexported closure in
    `web-app/projects/project-panel.ts` that the presenter's
    fixture hand-duplicates rather than imports; Layer 1
    once it is extracted as a named pure function
  - `RecordListPresenter` and `RecordPresenter`
    (`web-app/app/presenters/record-list.ts`) carry ZERO
    tests — the sidebar Records entry and its live
    navigation, Project Brief hidden (R1), and the list
    card reading Archived, the Archived chip beside
    Active, numeric-count-free chips, and the toggle
    hiding the card (R15) — Layer 1, a new
    `tests/presenter-records-list.test.ts`; Customer
    Profile listed first and the "Record archived"
    toast are pinned (`tests/browser/records.test.ts`)
  - The record edit-mode form's description input, type
    picker, options textarea, constraint editor, remove
    attribute, and absent drag handle (R4–R9) — Layer
    1; `recordDraftFromView` and `formatConstraint`
    (`web-app/app/presenters/record-detail.ts`) are
    exported and untested; the name input, add
    attribute, and the constraint picker's kinds are
    pinned
  - Returning to read mode after Save, and the rendered
    constraint summaries (R10) — Layer 1, extending
    `tests/records-detail-reduce.test.ts`, which pins
    only `instanceToDelete`, as
    `tests/projects-detail-reduce.test.ts` covers its page
  - The toast-stack cap and the re-entrant-save guard for
    Record edits specifically (R10a) — Layer 2, a new
    `tests/browser/records.test.ts` in the spirit of
    `tests/browser/toasts.test.ts`
  - The flow header's painted "Record: Customer Profile"
    dropdown and its selected state (R11) — Layer 2
  - The work order box's empty-required pre-check
    and its toast text (R13) — Layer 1;
    `hasEmptyRequiredAttribute`
    (`web-app/workbox/work-order-box.ts`) is a pure
    function one `export` away from a direct test
  - A radio-option submit recording the chosen value
    through a transition (R14a) — Layer 1, a `radio`-typed
    case in `tests/adapters-record-transitions.test.ts`;
    the option-membership check
    (`shared/record-constraints.ts:217`) is pinned alone
    (`tests/instance-value-validation.test.ts:224`), not
    through a transition
  - `instanceListItems`
    (`web-app/app/presenters/record-detail.ts:120`) —
    Layer 1, zero tests; it builds the
    id-plus-readable-values projection
    `records/record-panel.ts:222` reads for R16's Instances
    list
  - The exact conflict-notice text (R17, R19) — Layer 1,
    importing `INSTANCE_CONFLICT_NOTICE` in
    `tests/presenter-record-instances.test.ts` instead of
    asserting a hand-typed literal
  - `./bin/deploy`'s termination trap — a signal stopping the
    live `./bin/deploy` and its trap running `compose down
    --remove-orphans`, leaving no compose project and no
    `.env` (J1, J2) — Layer 1, a test that sends the
    signal; 'deploy INT TERM traps exit the park'
    (`tests/deploy-cli.test.ts:257`) reads the traps as
    source text
  - The `Secure` cookie attribute (SV3) — Layer 1, one
    `assert.match(cookie, /Secure/i)` in
    `tests/api-authentication-token.test.ts`;
    `api/authentication.ts` sets it and nothing checks it
  - `localStorage` holding neither
    `fusion-angle:authorization` nor `refresh_token`
    during a real cookie session (SV3) — Layer 2, reading
    `localStorage` after sign-in; the client adapter's
    cookie mode is pinned at Layer 1
    (`tests/adapters-session-credentials.test.ts`)
  Rank: 4 · V · C3
- Replace TEST-PLAN.md with Layer 2 browser tests. The
  operator's idea: extend `tests/browser/` until the
  document has nothing left to say. It waits on
  "Unpinned but pinnable", whose covenants land first.
  Estimated on 2026-12-11 at `8dc955c87`:
  - The gap. TEST-PLAN.md holds 437 checkboxes. Pins
    alone decide 47. The other 390 keep an
    `exploratory` half: 100 beside a browser test, 218
    beside a Layer 1 test, 72 with no test named.
  - The least work is "Unpinned but pinnable": 121
    covenants, 65 of them Layer 1, 47 Layer 2, and 9
    either, so at most 56 browser tests. Just over half
    of the gap is Layer 1's.
  - The most is a browser test for each `exploratory`
    half outside A, AT, J, K8, and SV: 366.
  - The price. `./bin/test browser` took a median 72 s
    at 190 tests (2026-11-24) and 142 s at 380
    (2026-12-08), about 0.4 s a test on four workers,
    and the suite runs to about 55 lines a test. The
    least adds about 20 s and 3,000 lines; the most,
    about 145 s and 20,000 lines, each assuming one
    test a covenant. More workers were not measured.
  - Flakes become gate failures. Of the 107 SHAs in
    the timer's ledger, 6 both failed and passed on one
    clean tree; see "The Workbox flow-pill test fails
    now and then".
  - What Layer 2 cannot hold. Its origin is in-process
    on the memory backend. A, J, K8, and SV prove the
    built artifact, the compose stack, and Postgres.
  - What no script finds. The walk of `2b31729b2`
    scored 0 FAIL in 424 cases and still found two
    product faults, each off its case's script: Space
    dead after a node drag (F55, whose Layer 2 pin was
    green) and an uncaught `InvalidStateError` on an
    organization switch (D16). Tests written from the
    cases would have passed over both.
  - What it buys. Each covenant is checked before every
    build and deploy, not once a walk, and the driver's
    limits stop scoring: of the ten FAILs in the walk of
    2026-09-02, one was a product defect
    (`docs/superpowers/plans/2026-09-02-test-plan-walk-analysis.md`).

  The estimate argues for shrinking the document, not
  replacing it. First, `tests/browser/fixtures.ts` fails
  any test whose page raises an uncaught exception or a
  console error the test does not name; today three
  files listen, each for itself. Then, section by
  section, pin each `exploratory` half at the lowest
  layer that can express it, or rule that it needs no
  pin, and delete the case. The 47 that pins already
  decide can go at once. What stays is a short walk of
  A, J, K8, and SV, and a time-boxed pass with no
  script. `bin/test`'s cited-path check,
  `tests/test-plan-apple-menu.test.ts`,
  `tests/fusion-angle-live-name.test.ts`, AGENTS.md,
  README.md, and AUDIT-PLAN.md read or cite the document
  and change with it. Owner call: shrink it, replace it
  outright, or keep it. Oracle: each deleted case's
  commit names the green test that decides it or the
  ruling that none is needed; a page that throws turns
  its browser test red; and no tracked file outside
  `docs/` cites a deleted case.
  Rank: 4 · V · C3
- `revokeTokenChain` (`api/authentication.ts`) appends
  the whole chain again on every call. Its plan
  (`planRevocationAttempt`; `revocationAppends`,
  `shared/identity-tokens.ts`) forms a `revoked` event
  for every jti in the chain, revoked or not, so a
  second revocation of one chain lands every row again,
  each charged to the write budget. Oracle: revoking a
  chain already revoked stores nothing, as a replayed
  refresh stores nothing (`planRotation`).
  Rank: 4 · VII · C1
- A pure-TypeScript scrypt would retire the last
  product-process `node:` import
  (`server/scrypt-hash.ts`). Measured at
  this repo's `ln=17,r=8,p=1,dkLen=32`,
  `jsr:@noble/hashes@2.4.0/scrypt.js` medians 224 ms
  against `node:crypto` scryptSync's 192 ms (the product
  calls the async `scrypt`, `server/scrypt-hash.ts:5`) —
  17% slower,
  digests byte-identical, so stored `$scrypt$` credentials
  verify unchanged, and `deno compile` embeds it with no
  native dependency. Its audit status, maintenance
  cadence, and supply-chain posture are UNVERIFIED; for a
  credential path that is the decisive question, and it
  settles before the benchmark means anything. The cost is
  a third-party package where the Article prefers a
  platform primitive. `@denorg/scrypt` and
  `@wildboar/scrypt-0` also exist on JSR, unexamined.
  Oracle: byte-identical digests for the stored parameters.
  Rank: 4 · VIII · C1
- A unique violation other than succession is a
  500, and the buffer's 412 for one never fires.
  `mapStatementError`
  (`api/ledger-statement.ts:38-45`) returns
  `SuccessionConflict` only for
  `fa_message_pairs_succession`; any other
  `23505` is the error unchanged.
  `mapPostgresError` then answers it 500
  (`statusOf`, `api/errors-postgres.ts:90-94`),
  which `transaction` applies
  (`api/backend-postgres.ts:107-108`). A bare
  `executeLedger` throws that raw error
  (`:195-196`) and `handleRequest`'s last catch
  answers 500 `internal error`. The pins call the
  mapping loud ('duplicate PK is loud 500',
  'other unique is loud 500',
  `tests/errors-postgres.test.ts:27`, `:57`).
  The table's unique constraints are the primary
  key (`api/schema-postgres.ts:6`) and the
  succession index (`:266-268`), so the leftover
  case is a duplicate id, a fault 500 already
  names. The buffer's other answer cannot fire:
  `handleRequest` answers
  `UniqueConstraintError` 412, the throw is only
  the buffer scan
  (`api/backend-buffer-tx.ts:347`), and no table
  declares a unique column (`api/db.ts:78-81`,
  `:402-403`, `:425-430`). Oracle: the dead 412
  catch and its throw are gone, or a declared
  unique column reaches one status on both
  backends and a test pins it.
  Rank: 4 · VIII · C1
- 422 is declared and never sent.
  `HTTP_UNPROCESSABLE_ENTITY`
  (`shared/http-errors.ts:70`) is re-exported from
  `api/api.ts`; its status document is already gone
  from `api/http-status-documents.ts`. Nothing builds
  a response at that status, and no test asserts it.
  Oracle: the constant and its re-export are gone, or
  a refusal that means 422 emits it and a test asserts
  the status.
  Rank: 4 · VIII · C1
- `schema-svg.ts`'s `parseStores` still carries a dead
  `StateStore`-matching branch
  (`web-app/app/schema-svg.ts:163-169`): it cannot
  match, since `DbStores` holds only `messagePairs`.
  Oracle: `./bin/test schema` green with the dead branch
  gone, and `SCHEMA.svg` byte-identical.
  Rank: 4 · VIII · C1
- `documentLifecycleEvents`
  (`api/derive-documents.ts:190`) keeps an
  `if (messagePair.method === DELETE_METHOD) continue`
  guard that no live test pins and no flow route can
  reach — flows' `:id` route has get and put only.
  Oracle: delete the guard, or pin it with a
  flow-shaped fixture.
  Rank: 4 · VIII · C1
- `claimedByName` is a dead field. Both inbox item
  types declare it
  (`web-app/app/presenters/workbox-inbox.ts:98`,
  `:200`), `toItem` always sets it null (`:487`), and
  no presenter renders it; three test files still
  build it. Oracle: `grep -rn claimedByName web-app/`
  finds nothing and Layer 1 is green.
  Rank: 4 · VIII · C1
- Deno-only tooling modules still live under
  `web-app/app/` — `measure.ts`,
  `generate-api-documentation.ts`, `compose.ts`,
  `generate-schema-svg.ts`, `cdp-client.ts`,
  `measure-viz.ts`, `tool-duration.ts`, and
  `hash-static.ts`
  (`Deno.readDir`). Moving them to a top-level tools directory
  would make browser membership by rule and is the
  exclusion the `Deno.*` fence still needs. Oracle:
  those eight files are not under `web-app/app/`
  Rank: 4 · VIII · C2
- One gate for the write. Every write is one ledger
  statement (`runLedgerStatement`,
  `api/ledger-statement.ts:48`), but each handler still
  lands its own: `runWrite` at 40 sites, 37 of them in
  `api/routes.ts`, `runStateWrite` at 17, 13 there, and
  `landStateWrite` twice in `api/authentication.ts`,
  because each handler owns its own storage instead of
  returning its pairs for one place to store. A handler
  returns `MessagePair[]`; the gate lands them once, with
  one notification. Lands beside "Processes", which
  rewrites the largest handlers. Oracle: one `runWrite`
  site in `api/api.ts`, and no `runWrite` or
  `runStateWrite` in `api/routes.ts`.
  Rank: 4 · VIII · C3
- The `exists()` helper is duplicated five times, byte
  for byte, all under `web-app/app/` — `compose.ts`,
  `generate-api-documentation.ts`, `measure-viz.ts`,
  `cdp-client.ts`, `measure.ts`. Commandment IX's
  threshold is three. Oracle: one definition, five importers,
  `./bin/test validate` green.
  Rank: 4 · IX · C1
- Read a viewer's roles at the active organization
  through one function. Four modules under `web-app/`
  each project the session's claim roles themselves, with
  `projectClaimRolesForOrganization(ctx.identity.roles,
  activeOrganization(ctx))`: `claimantOf`
  (`web-app/app/workbox-claimant.ts:13-21`), `heldRoles`
  (`web-app/records/record-panel.ts:188-194`), the chat
  panel's `isAdmin`
  (`web-app/workbox/work-order-chat.ts:348-350`), and
  `viewerIsOrganizationAdmin`
  (`web-app/members/member-panel.ts:304-309`). Lift one
  function under `web-app/app/` and call it from each.
  Oracle: a red pin that
  `projectClaimRolesForOrganization` is called from one
  module under `web-app/`.
  Rank: 4 · IX · C1
- The race seams repeat one block. Four seams in
  `tests/pg-races.test.ts`, `pausedAfterRosterRead`
  (`:409`), `pausedAfterRosterHeadsRead` (`:484`),
  `pausedAfterSeatRead` (`:554`), and
  `pausedAfterHeldStatement` (`:628`), each write out the
  same `StorageBackend` over `inner`: an `armed` flag, a
  pause and its release, and `seedTransaction`,
  `ensureTable`, `hasSchema`, `postSchemaCreation`,
  `deleteSchema`, and `probe` passed through as they
  stand. The first three also repeat the `inners` map and
  `innerOf`, which runs a statement on the inner handle a
  view was made over, its refusal word for word. What
  differs is the statement each pauses after, and, for
  the seat seam, on which handle. Oracle: one helper that
  wraps a backend and pauses after one named statement,
  used by all four, with every race still red where it
  was red.
  Rank: 4 · IX · C1
- Genericity — DRY, even once (the indulgence); spec
  away every nit. Includes: `putRecordInstance` PATCHes
  (name lie —
  `tests/adapters-record-instances.test.ts`,
  `tests/api-instances-create.test.ts`); member
  detail's redundant reads (`reloadMember` on every
  member bell, `web-app/members/member-panel.ts`, beside
  the save's own re-read in `showSaved`);
  `#noteMutation` / `history()` beside
  `advanceHistory`
  (`web-app/app/presenters/flow-designer.ts:200-206`);
  the shell's hand-kept copy of the reveal header
  (`bin/postgres-lib:7` against `server/seed.ts:28-29`,
  guarded by no test); the second ancestor walk,
  `canvasFocusOf` (`web-app/flows/detail.ts:635`); the undo
  path's duplicated pure helpers
  (`api/flow-graph-diff.ts:13-25`); `toRecordAttribute`'s
  `??` ACL default
  (`client/record-attributes.ts:72-75`); the nested
  key-set follow-on (`api/validators.ts:413-421` —
  remove the comment at `validators.ts:412-420` when
  done); `handleSpace` dispatching
  `isFormFocused: false` unconditionally; Delete's
  `preventDefault` with nothing selected. Oracle: each
  named site collapsed to one definition, `./bin/test
  validate` green; the canvas entries retire with
  "Processes".
  Rank: 4 · IX · C2
- Table migrations — wait on their trigger: the ledger
  store holds the table's DDL final, and wipe and reseed
  stays the only upgrade until this lands (the
  operator's ruling, 2026-11-21). Activates on the first
  change to the table or the fence once a tenant's data
  exists and a wipe is no longer possible. Each migration
  is a document in `/migrations/` like any other —
  canonical form, hash tree, succession index, head
  read — named for what it does behind a four-digit
  order after `0000-root` (`api/ledger-root.ts`),
  starting with `0001-bootstrap`, the whole definition.
  A migration is a name and an ordered list of steps,
  and one runner both executes the steps and forms the
  receipt (the steps' texts joined as `POSTGRES_SCHEMA`
  joins), so the receipt cannot drift from what ran;
  seed and `ensureTable` run every step through it. The
  request is a genesis PUT `fa_owner` writes — the nil
  latch, `if-none-match: *`, `content-type:
  application/sql` (RFC 6922), `user-agent:
  fusion-angle/<sha>` (`userAgentOf`,
  `docs/superpowers/specs/fa-git-sha-design.md`) — with
  the receipt as body; the response is the root's 201
  shape with `sha256` hex of the receipt (the root's is
  the digest of zero bytes). Nothing executes SQL read
  from the ledger. The seed runs every migration's
  steps, its data, the full check, then each genesis, in
  one transaction; `migrate` applies the missing suffix
  of the binary's list in one owner transaction checked
  against the binary's final definition (identical to
  per-migration transactions when one behind;
  per-migration expected definitions are the later
  option), refuses a gap, an unknown head, a changed
  digest, or a missing bootstrap, and treats any outcome
  but `land` — 23505 or `stale` — as a refusal: the
  loser exits 1, a rerun exits 0. The ledger fence's
  insert policy
  (`docs/superpowers/specs/ledger-fence-design.md`)
  narrows so `fa_api` cannot insert at
  `/migrations/`. Boot compares the `/migrations/`
  heads' names and digests with the binary's, refusing
  on any difference. The full check "Operable" builds,
  with
  its `check` verb, gains `seed` and `migrate` as
  callers; it compares the live catalog (columns,
  constraint, index, function, and view definitions, row
  policies, `fa_` product roles that cannot log in, ACLs
  entry by entry through `aclexplode` minus owner
  entries and grantors, with the schema name normalized
  and `search_path` pinned per owner transaction) with
  an expected literal beside the DDL; walks every
  successor for a missing predecessor or a stamp not
  later than it; and recomputes every leaf and
  `pair_hash`. Drift rides one error, `ledger drift: …`.
  A memory test pins each landed migration's digest as a
  literal. The expected text is Postgres's normalized
  output, version sensitive: compose runs 18.7, Render
  18.4. The long-form design is in the history of
  `docs/superpowers/specs/ledger-migrations-design.md`,
  at the commit "Settle migrate's one transaction and
  owner jobs".
  Still open: whether a rollback lands as the
  migration's DELETE head or as a migration of its own —
  never a rewind. Named limits: a large index cannot
  ride the one-transaction step and needs two, build
  then record; boot's strict equality needs a declared
  set of digests once "Two processes" ships; and
  pairs are hashed and never rewritten, so a new
  envelope column sits outside every old `pair_hash`.
  The scripture names this gap among its unwritten
  scrolls.
  Oracle: a Postgres test starts two runners on one
  migration and finds one document, one set of changes,
  and the loser's DDL gone; a second applies a table step
  to a database seeded from an older binary, and the new
  binary boots.
  Rank: 4 · X · C3
- Dependency-warm Docker layer. `COPY . .` busts
  later layers; `deno compile` fetches `denort`.
  Cold-build reliability is not the problem.
  Oracle: a measured cold Render Docker build,
  then a layer that caches `deno.json` /
  `deno.lock` / `denort` only if that number is
  the bottleneck.
  Rank: 4 · XI · C1
- A shown tab reads once every 15 minutes, at `exp`.
  A stream ends at its token's `exp`, and the reopen
  that follows rings, so every subscriber reads again
  with nothing changed (ARCHITECTURE.md, How a change
  reaches a page). Oracle: an idle shown tab issues no
  read across an `exp`
  Rank: 4 · XI · C1
- A write re-reads every shown tab of its organization.
  The statement rings the organization, so every shown
  tab of every member reads its page again through
  every subscription it holds, at most once per
  `RING_FOLD_MS` (1 s, `client/notification-keeper.ts:124`)
  a tab: one write costs the API every member's page
  reads, and the cost is unmeasured. Oracle: a
  measurement of the reads one write makes for an
  organization of a named size, its tabs shown, against
  a budget the measurement earns
  Rank: 4 · XI · C1
- Simulated latency by environment — when
  `FA_ENVIRONMENT` is exactly `local` and
  `FA_LATENCY` is a millisecond count,
  both present and non-empty, every API request
  takes the existing log-normal sampler
  (`api/latency.ts:17-54`) with
  `mu = ln(FA_LATENCY)`; otherwise the
  no-op. Includes: the shim's "both presets pass a
  no-op today" (`api/latency.ts:1-5`,
  `api/db-backed.ts:30-33` — revise both comments when
  done). Oracle:
  `FA_LATENCY=200` under `local` lifts every
  `./bin/measure` median by about 200 ms; unset leaves
  the no-op.
  Rank: 4 · XII · C1
- One rehearsal per test process: decided for the memory
  suite, and built per test file. The operator's ruling,
  2026-11-23: "I'll take your recommendations on per-file
  seeding and hold node:crypto." `seededMockDb()`
  (`tests/mock-seed.ts`) seeds once per test file, in
  module state, and hands each call a copy of that seed,
  so a run seeds 48 times through it where it seeded 278
  times in 48 files, about 1.2 s a seed
  (`docs/superpowers/specs/faster-layer-one-design.md`,
  change 5). `sharedMockDb()` is one copy per file.
  `tests/mock-seed.test.ts` pins each copy a world of its
  own and the seed's rows. Under the suite lock on four
  workers, `./bin/test` took 188.85 s at `c36020172`, about
  127.7 s at `6981d40aa`, and about 53.4 s with per-file
  seeding. Left alone: the routes outside
  `seededMockDb()`, which rehearse the mock seed 41 times
  a run in process, 26 of them the API documentation's
  replay stages and 15 direct `postMockDataLoad` or
  `rehearseMockData` calls. The seed's own cost is the
  synchronous digest's entry under
  `## Next`, measured again with
  per-file seeding in place.
  The earlier medians came from
  `measurements/probes/seed/rehearsal.ts`, which no
  longer runs.
  Oracle: `./bin/test` measured under the suite lock
  before and after those 41 rehearsals share a seed, by
  a probe that seeds directly (`seed-time.ts` and
  `seed-pair.ts` time copies from the per-file change
  on)
  Rank: 4 · XII · C1
- The memory backend copies its whole table for every
  bare statement (`const copy = [...this.#rows]`,
  `api/backend-memory.ts:198`), a cost every test write
  outside a transaction pays: 0.8 to 1.9 µs to copy
  2,300 rows, about a seeded table, so tens of
  milliseconds over a run's 7,318 requests
  (`faster-layer-one-design.md`, by a script not kept)
  (`docs/superpowers/specs/`
  `2026-09-24-rehearsal-transaction-design.md:189-191`).
  Oracle: `./bin/test` measured before and after a copy
  only a failing statement pays, and the change lands
  only if that number earns it
  Rank: 4 · XII · C1
- Membership reads make 1+N sequential identity head
  reads (`api/derive-identity-spine.ts:522-529`); the
  memory median went 0.432 to 0.563 ms, and Postgres is
  unmeasured. Oracle: measure on Postgres before
  batching.
  Rank: 4 · XII · C1
- `./bin/measure api` — the API's speed, in one run,
  on the chart. Nothing records how fast the API
  answers: `--profile` counts each page's API requests
  and times none
  (`web-app/app/measure-profile-core.ts:122-162`). The
  spawned server already times every request — one
  JSON line each with `method`, `path`, `status`, and
  `latencyMs`, dispatch to response construction
  (`server/http-server.ts:610-617`; µs kept,
  `tests/http-server.test.ts:246`, run) — and
  `web-app/app/measure.ts:641` spawns it with
  `stdout: 'null'`, so every sweep discards them. Pipe
  stdout and drain it as stderr is drained
  (`measure.ts:639-656`), keep the `/api/` lines, and
  give each local `--record` row an `api` block shaped
  like a page's: `latencyMs` (trimmed median),
  `spread`, `requests`, and per route a `count` and
  median `latencyMs`, ids folded by
  `canonicalizeResource`, extended to fold an
  `<id>:<id>` segment, which it leaves whole today
  (run). `parseHistoryJsonl` validates the block when
  present, as it does `spread`. A 5xx line fails the
  run before `--record` writes; whether a sweep logs
  one today is unmeasured. `api` is a mode word, as
  `./bin/test postgres` is:
  `--runs 1 --record --visualize` over the full
  registry (that preset parses today, run), taking
  `--runs N` and refusing every other flag
  (`--base-url` has no log to read). The report prints
  the per-route table. The system trend, the mean of
  page medians (`#sys-trend`), gains the API line on a
  right axis: both axes from zero, each titled and
  ticked in its line's color, API points square, the
  tooltip naming the three slowest routes; rows before
  the block draw no API point. Both lines take classes
  colored from DESIGN-SYSTEM.md, readyMs `--primary`
  and API `--accent`, retiring the hex at
  `measure-viz.ts:1299` and `:1314`; the viz's own
  `--accent` is blue (`:141`), and `padR = 16`, the
  right margin a right axis must outgrow, is written
  thrice (`:1205`, `:1398`, `:1423`). Oracle:
  `./bin/measure api` on a clean tree appends one
  `runs: 1` row carrying an `api` block whose
  `requests` is above zero, the visualizer draws both
  lines on two zero-based axes, and a `Deno.test`
  feeding the harvester a log with one 5xx line
  asserts the refusal
  Rank: 4 · XII · C2
- Request statistics in `./bin/measure`, with
  visualizations. The handler `requestHandlerFor`
  (`api/api.ts:449`) builds is the one seam:
  `listenHttp` (`server/http-server.ts:983-984`) routes
  the product through one built with the running commit
  and the listener's mail, `handleRequest` is one built
  with neither, and the tests' in-process transport
  (`inProcessFetchOver`, `tests/in-page-facade.ts:39-69`)
  goes through one built with a mail of its own
  (`mailHandler`, `tests/fixtures/mail-handler.ts`),
  after `simulateLatency()`, its only caller, so a timer
  there measures the handler alone. The `./bin/measure api`
  entry harvests the server's own `latencyMs` log line
  and records a median per route; this entry adds what
  its charts need beyond that. A throwaway probe on
  the memory suite (`--parallel`) saw 7,318 requests
  over a 36 s span (~200/s, peak 1,845 in one second);
  handler ms p50 0.57, p90 4.5, p99 100, max 244;
  6,255 2xx, 1,057 4xx, 6 5xx. The probe's synchronous
  per-request append cost ~1.3 s on a suite that then
  took 45 s. Suite
  throughput through the memory backend is not a load test;
  the Postgres origin (`--base-url`) is where a rate means
  something. Visualize beside readyMs in `measure-viz`: a
  log-bucket latency histogram, per-route p50/p90/p99, and a
  requests-per-second timeline. `budgets.json` is keyed by
  page, so per-route budgets need a key space it lacks.
  Oracle: `--visualize` draws the three charts; `--check`
  gates per-route p90 against `measurements/budgets.json`.
  Rank: 4 · XII · C2
- The slowest pages' content fetches. In the recorded full
  run at `3869450` (25 runs, median ms, 28 pages,
  `measurements/history.jsonl`'s last line) the three
  slowest pages are `flow-stats` (readyMs 69.3),
  `workbox` (56.6), and `record-detail` (55.2). Their
  content fetches: `flow-stats` `fetch:flow-stats` 43.3;
  `workbox` `fetch:work-order-lists` 30.3, beside
  `boot:sidebar-chrome` 25.6 where every other page reads
  6.5 to 11.8; `record-detail` `fetch:page-root` 29.3.
  For comparison: `projects` `fetch:projects-list` 25.6,
  `dashboard` `fetch:gauge-container` 25.6, `members`
  `fetch:member-list` 16.3, `organization`
  `fetch:organization-content` 13.6, `records`
  `fetch:records-list` 9.1. The run before it, at
  `9b059fd`, read `record-detail` `fetch:page-root` 58.9,
  `flow-stats` `fetch:flow-stats` 60.2, and `workbox`
  `fetch:available-list` 56.0 and `fetch:claimed-list`
  56.2 with `boot:sidebar-chrome` 51.5: all three fell,
  by 29.6, 16.9, and about 26 ms. Not recorded in
  history: a `--check` repeat of the full run on the same
  commit passed its budgets and read `flow-stats` 69.6,
  `workbox` 55.3, and `record-detail` 55.0. One earlier
  full run of the same product code read `record-detail`
  79.7, `workbox` 64.3, `records` 42.4, `member-detail`
  47.2, and `project-detail` 42.2, where the recorded run
  reads 55.2, 56.6, 34.7, 40.1, and 35.2: up to 24 ms
  apart on five pages, with `dashboard` and `flow-stats`
  unmoved. Budgets are the mean plus 1.5 σ of one run, so
  a run like that one fails `--check`. `./bin/measure
  --profile --pages record-detail,records,member-detail`
  counted 19 API requests for `record-detail` (four each
  of `organizations/:id/flows/:id/records/` and
  `organizations/:id/flows/:id/work-orders/`), 13 for
  `records`, and 10 for `member-detail`. No cause is
  established for any of it. Find which requests
  `flow-stats`'s fetch makes and where its time goes (the
  server's derive, the query, or the round trips); why
  `workbox`'s `boot:sidebar-chrome` reads two to four
  times any other page's; whether the record read's
  per-flow requests run in series (the Records page makes
  them now, for the record its panel opens:
  `record-detail` is no longer a page); and what made one
  full run read five pages so much higher than the next,
  so that `--check` can be trusted, with `./bin/measure
  --profile --pages flow-stats,workbox,records`.
  Oracle: a recorded finding per question, and then
  either a fix with its red test and a tighter budget in
  `measurements/budgets.json`, or a stated reason the
  figure cannot be lower.
  Rank: 4 · XII · C2
- Fewer body decodes. Three list pages read slower
  than their baseline (readyMs medians of 25,
  `measurements/history.jsonl` rows `4a540f3` →
  `851adad`):
  flows 46.0 → 55.8, projects 57.5 → 62.5, records
  50.6 → 54.3. Three suspects, none measured: larger
  multipart list payloads, each part a whole stored
  response (about 300 header octets plus the full
  document); each part's split and framing; and
  repeated body decodes. `Body.toValue()` decodes
  afresh on every call (`shared/http-message/body.ts:96`),
  and `HttpMessage.body()` builds a new `Body` on every
  call (`shared/http-message/http-message.ts:105-109`),
  so a memo belongs on `HttpMessage` beside `#wire` and
  `#json` (`:85-99`), not on `Body`. A message is
  shared across holders — `flowSaves` sends one head to
  every subscriber (`client/flow-mutations.ts:545`,
  `:73`), a page holds messages in its state
  (`web-app/organization/index.ts:207`), and values keep
  theirs in `message` fields
  (`client/flow-queries.ts:26`,
  `client/work-orders-queries.ts:121`) — and no caller
  mutates a decoded value today, so a memo hands every
  holder one shared object: freeze it, or rule the memo
  out. The quick reductions come first, before any
  memo: decode once before sorting rather than inside
  the comparator (`client/admin.ts:46`,
  `client/members.ts:94-95`,
  `client/organizations.ts:22`, and
  `client/objectives.ts:52-55`, whose four callers are
  `client/objectives.ts:244`,
  `client/project-scoring.ts:206`,
  `web-app/dashboard/index.ts:50`, and
  `web-app/organization/index.ts:186`); `flowSaves`
  subscribers each decode a whole flow to read its `id`
  (`client/flow-mutations.ts:74`); the flows binding
  render decodes each record twice
  (`web-app/flows/detail.ts:1528-1530`, after
  `bindableRecords` at
  `web-app/app/presenters/flow-designer-view.ts:457`);
  presenters decode per render
  (`web-app/app/presenters/organization-objectives.ts:110`,
  `project-objectives.ts:102`,
  `dashboard-objective-aggregates.ts:86`,
  `idea-conversion.ts:105` and `:640`, and
  `web-app/ideas/convert.ts:244`); and the organization
  page decodes each objective again per pass
  (`web-app/organization/index.ts:186`, `:188`, `:194`,
  `:214`, `:221-223`). Oracle: a profile of flows,
  projects, and records names
  the cost before any change, and each reduction lands
  with its readyMs before and after
  Rank: 4 · XII · C2
- Fewer JSON parse/stringify — byte-stream header
  setting, mechanical sympathy and simplicity for
  the processor; measured first
  (`./bin/measure --profile`). Includes: the
  content-coding seams
  (`shared/http-message/body.ts:77-80` and
  `shared/http-message/content-coding.ts:3-8` —
  revise both comments when done). Oracle: a
  `./bin/measure --profile` run placing parse/stringify
  above the budgets' noise — the item activates on that
  number, not before.
  Rank: 4 · XII · C2
- The ledger sweep, a mode of `./bin/measure` as
  `./bin/deploy` has modes. A ledger mode that subsumes a
  generator and a loader: the mock seed as the base, a modeled
  year of growth on top, every model constant a CLI argument
  (seats, working days, logins and refreshes and document
  writes per seat-day, revision share, neighbor size); base
  through `postMockDataLoad`, growth in batches of 1000 through
  the seam's `append` with modeled stamps, formed by the real
  pair formers. A decade sweep at 10k, 100k, and 1M pairs.
  `EXPLAIN (ANALYZE, BUFFERS)` per statement with parameters
  chosen by query, and the size at which any statement crosses
  30 ms. Two hundred real writes through the gate per size;
  per-index bytes, rebuild time, and the write sample with each
  index dropped. A neighbor run at 100k this tenant and 900k
  neighbor. Statistics discipline: snapshot
  `pg_stat_user_tables`, then `VACUUM (ANALYZE)`, re-ANALYZE
  after every rebuild, stats recorded per measurement. Local
  compose Postgres 18 on tmpfs, Render v18; timings are lower
  bounds. Loopback-only URL guard; a private schema per size;
  JSON under `measurements/ledger/`. Oracle: committed JSON per
  size and a report section per statement naming its 30 ms
  crossing or "beyond 1M".
  Rank: 4 · XII · C3
- Collections page, and their order is the caller's to
  ask. A collection read answers all its parts in one
  response, in the order the server keeps; whether a
  collection's order should be the client's to ask for
  is this bullet's to settle (`docs/superpowers/specs/`
  `2026-09-30-head-reads-design.md:1086-1089`).
  Measured first: the ledger sweep says where a list
  outgrows one response. Oracle: a collection read
  returns a bounded page and a way to the next, in a
  client-chosen order where the brainstorm allows one
  Rank: 3 · XI · C2
- `selectHead` filters on method after the index.
  The document index is `(path, name, response_at,
  id)` (`api/schema-postgres.ts:262-263`) and the
  head read adds `method IN ('PUT', 'DELETE')`
  (`api/backend-postgres.ts:596-609`). The
  succession index (`:265-267`) carries method and
  does not order by `response_at`, so a document
  whose newest rows are POSTs is walked until a
  head. `selectHeadPair` (`:613-636`) has the same
  predicate. The examination report's plan still
  shows that filter
  (`docs/superpowers/specs/`
  `2026-09-15-one-table-examined-report.md:195-198`)
  and the SQL still matches it. Oracle: the method
  predicate is an index condition, or a measurement
  says a long POST tail costs nothing a person sees.
  Rank: 4 · XII · C1
- Contention and a table-per-entity baseline are
  unmeasured. The probes that exist are
  single-writer `EXPLAIN ANALYZE` medians on local
  tmpfs (`measurements/probes/README.md:95-99`,
  the store probe; `:156-179`, the invitations
  GIN). Nothing times overlapping writers, and
  nothing builds the same workload as one table
  per entity on that machine. "The ledger sweep"
  plans tmpfs timings and two hundred
  writes and does not name that baseline. Oracle:
  one machine reports this table and a
  table-per-entity schema under the same writers,
  and the sweep's JSON keeps the comparison.
  Rank: 4 · XII · C2
- Growth: bytes per pair with two wire messages stored, heap
  against index bytes, `pg_dump` size at 1M, and autovacuum's
  insert-threshold behavior on the insert-only table. Oracle:
  numbers in the sweep's JSON and a backup-size line
  "Operable"
  can plan against.
  Rank: 4 · XII · C2
- Filtering other collections by a body field. The
  partial index `fa_message_pairs_body` reaches
  `path = '/invitations/'` only
  (`BODY_INDEXED_PATH`, `api/schema-postgres.ts:194`).
  Objectives record a transition in the body
  (`lifecycle: 'state'`, `OBJECTIVES_WIRING`,
  `api/routes.ts:462-470`) and serve versions per
  objective (`documentVersionsSelectRoute`,
  `api/routes.ts:5445`). They have no collection-wide
  versions view. Oracle: a body field on another
  collection selects through an index the statement
  names, or the read says it scans
  Rank: 4 · XII · C2
- Flow stats read every work order's `versions/`, one
  collection read per work order
  (`web-app/app/flow-stats.ts:59`), to chart whole
  timelines; a collection-wide read is the question.
  Measured first: a flow with many work orders under
  `./bin/measure`. Oracle: the stats page's reads grow
  with the flow, not with its work orders, or the
  measurement says the fan-out costs nothing a person
  sees
  Rank: 4 · XII · C2

## Sequencing

- Operable → Two processes (a backup, its restore
  drill, and alerting come before a second replica)
- Unify the three member kinds: "Table migrations"
  starts only on a change to the table or the fence;
  the item carries the operator's call on a tenant's
  data that predates it
- Operable → Table migrations (Operable builds the
  full check that "Table migrations" reuses)
- The claim-expiry event, succeeding
  `isClaimUnlapsedAt`'s request-stamp judgment, lands
  before any multi-process deployment
  — the first commit of "Two processes"

## Close protocol

The pin flips red → fix the test to the new truth (or
delete it if the old incomplete behavior is gone) →
remove the bullet here → remove the named comment at
its `file:line` → for a KNOWN seam, remove the
ARCHITECTURE.md bullet in the same commit.
