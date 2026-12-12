# The Bell Reaches the Browser Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** One bell per write, named by the api and rung
by the ledger statement, heard over one LISTEN connection
per process and served as a fenced `text/event-stream` at
`GET identities/:id/notifications`; a page that holds that
stream while shown and rings the subscription channels it
already uses; a bearer challenge on every 401 of the
gate; a session that ends 12 hours after sign-in; the
cross-tab BroadcastChannel bus retired.

**Architecture:** Five units, each one commit, green at
Layer 1 before the next starts, with two move commits of
their own (M1, M2) between unit 1 and unit 1a (R18). Unit 1 moves the event
from a dead post into every row's `notify`. Unit 1a
puts a `WWW-Authenticate` Bearer challenge on the
gate's 401.
Unit 2 adds the bell seam (memory emits after commit;
Postgres LISTENs on a client of its own), a hub per
served adapter, the route, the three `FA_NOTIFICATION_*`
variables, and drain. Unit 2a holds every token a
session mints inside sign-in plus 12 hours. Unit 3 adds
the client's streaming GET, a keeper process that rings
the subscription channels, a bell mute for the browser
tests that stale a page on purpose, boot wiring, and
retires the bus.

**Tech Stack:** Deno 2.9.8, TypeScript (`strict`,
`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
`noUnusedLocals`), `npm:postgres@4.1.1`, `@std/assert`,
`@std/testing/time` (`FakeTime`), Chrome over CDP for
Layer 2, Docker Compose for the Postgres suite.

**Spec:** `docs/superpowers/specs/bell-reaches-browser-design.md`,
approved 2026-12-06 and amended the same day after two
review rounds, then again from unit 1's review
(`## Amended after plan review`: R1-R8, R11-R16, R18,
R20-R26). "D*n*" is its Decision *n*; "fact *n*" its
`## Facts` item *n*; "R*n*" a ruling recorded there. R9,
R10, R17, and R19 are the master session's plan rules,
held in this plan, not the spec: R9 and R10 in
`## Global Constraints`, R17 the rule that they live
here, R19 at T2.5's and T2.10's sweeps. Line numbers
were re-read at `1e66d7706`; trust quoted text over a
number.

## Global Constraints

- Work only in
  `/Users/tmornini/code/fusion-angle/.worktrees/bell-reaches-browser`
  (branch `bell-reaches-browser`). Never touch the main
  checkout; never create a worktree; never pass the Agent
  tool `isolation`; never run `./bin/deploy --render`.
- Every agent that runs a command first runs, in the same
  Bash call:

  ```bash
  export DENO_DIR="$TMPDIR/deno-dir"
  export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"
  ```

  `git add` and `git commit` fail in the sandbox with
  `index.lock: Operation not permitted`: re-run them with
  the sandbox disabled.
- The edit loop runs one memory test file, which asks
  nothing of the tree. `ONE` is set in the same Bash call
  that uses it:

  ```bash
  ONE="env TZ=UTC deno test --frozen --no-check
   --sanitize-ops --sanitize-resources --allow-env
   --allow-read --allow-write --allow-net --allow-run
   --preload ./tests/hmac-test-key.ts
   --preload ./tests/local-storage-stub.ts
   --preload ./tests/session-storage-stub.ts
   --preload ./tests/worker-name-prefix.ts"
  $ONE tests/NAME.test.ts --filter 'test name'
  ```

- **Every commit passes `./bin/test validate --syntax`**
  (exit 0). A red test that only a clean-tree suite runs
  (`./bin/test postgres`, `./bin/test browser`,
  `./bin/test api-docs`) is committed red, with the
  minimal typed stub of every new symbol it imports (a
  function that throws `new Error('not implemented')`, or
  a typed value that is wrong), so it type-checks and
  fails by behaviour. Then run the suite; then implement
  in a new commit. (The master session's rule, R9.)
- **A suite run needs a commit.** Every check a clean-tree
  suite makes is: commit, run, and on red land a new fix
  commit. A witness that a pin can fail is one throwaway
  commit that breaks the product, one run, then `git
  revert` of it; the unit's squash erases both.
- Dispatch follows `## Dispatch`; prose-and-close-out
  work goes to a `planner` (the master session's rule,
  R10).
- **One writer at a time.** Every form of `./bin/test`
  refuses a dirty tree and two committers race the index,
  so every task that writes runs alone, in the order of
  `## Execution order`. Only read-only work (tracing,
  reviews) runs beside a writer. Run one script at a time
  (the sandbox's `sh-thd-*` files make a second script
  see a dirty tree).
- Each commit: one concern; subject one line of about 50
  characters, present-tense imperative; no body but the
  attribution trailer the executing session's system
  names (the dispatch brief names
  `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`).
  Never move or rename and change content in one commit.
  Never push, force-push, `git branch -D`, or merge. A
  fix lands as a new commit on top; never amend a commit
  that is not HEAD. A gate or rebase that goes red or
  conflicts mid-way: `git rebase --abort` if one is open,
  then stop and report to the master session; never
  resolve a conflict silently.
- 78-character lines in every file `./bin/test lint`
  lints (code, scripts, `compose.yaml`; not `.md`, but
  wrap `.md` prose as its neighbours are). 4-space
  indent. The identifier `org` is banned under `api/`,
  `client/`, `web-app/`, `tests/`, `shared/`. No inline
  styles.
- Sanitizers are on: every stream, timer, LISTEN
  connection, and subscription a test opens is released
  inside that test. A program a test spawns goes on
  `ALLOW_RUN` in `bin/test`. A new shared seam under
  `tests/fixtures/` joins AGENTS.md's `## Where things
  live` list in the same commit.
- A memory test that opens a stream, through
  `handleRequest` or `inProcessFetch`, builds a served
  adapter (`servedMemoryDbAdapterOver`, T2.4):
  `notificationHubOf` throws on `memoryDbAdapter()`.
- Required environment is never logged, except the
  three `FA_NOTIFICATION_*` values, which the `listening`
  record names on purpose (D7).
- `grant` is a verb (the noun only for RFC 6749/7591
  terms, Postgres `GRANT`, OAuth internals). A person is
  an "organization admin" or "operator", never bare
  "admin".

## Commandments and abominations

Every brief carries these; each task names the ones it
touches.

- Commandments: I Reliability, II Security, III
  Uniformity, V Clarity, VII Idempotency, VIII Simplicity,
  X Atomicity.
- Abominations: Polling (no timer loop, no server retry
  of LISTEN; a heartbeat is a write, not a poll), Cache,
  Shared Mutable State (the hub belongs to an adapter,
  never a module global), Resource Abandonment (streams,
  the LISTEN connection, timers), Swallowed Failures and
  Greedy Catch (a malformed payload is logged at error),
  Default Values (no environment default), Unbidden
  Helper Code.
- Patterns: `RequestContext` first argument to client
  verbs; a client verb returns an `HttpMessage`, an array
  of them, or a value that keeps one; SafeHtml from
  presenters; snake_case storage, camelCase domain;
  HTTP-verb adapter naming; validators at the gate; no
  untyped `any` from an external boundary;
  `noUncheckedIndexedAccess`; a `transaction(…)` body
  awaits only row ops.

## Decisions this plan makes

Within the spec's `## Left to the builder`, its
strictures, and the spec's rulings R1-R8, R11-R16, R18,
and R20-R26. A
reviewer may overturn any one.

1. **The event rides the row as a domain value.**
   `WriteMessagePairInput`, `MessagePair`,
   `SiblingContext`, and `WriteRow` each gain
   `readonly event: NotificationEvent`; `bindOf` mints
   `notify = notifyPayload(row.event)`, outside the
   statement, as today. A sibling inherits its received
   pair's (or context's) event, so every row of an
   operation carries one payload (D1).
2. **"Rings nobody" is an empty scoped event,**
   `EVENT_FOR_NOBODY` in `shared/notifications.ts`:
   `{ kind: 'scoped', organizationIds: [], identityIds: [] }`.
   Every grant former and the seed's formers pass it.
   The ledger root keeps its `fa_owner` literal
   (`api/ledger-root.ts:59-63`), which no stream holds.
3. **Who rings a route write** is today's
   `postWriteNotification` (`api/api.ts:187-208`) made a
   pure function, `writeEventFor`, in a new
   `api/write-events.ts`, beside `membershipEventFor`
   (its organization, its identity, the actor). It calls
   `identityTargetsFor` (`shared/notifications.ts`), the
   one place the rule lives (R15): the route's `:id` on
   the identity plane, and nothing a body names. As
   built, unit 1 took the validated success body's
   `identity_id` too (R3); its review found a
   credential PUT ringing another organization's member
   through it, and R20 removed the body from both
   functions. T1.1's and T1.2's text below is as
   executed, before R20.
4. **The bell seam is its own face** (R7). `api/db.ts`
   gains `Bell` (`subscribeBell(hearer): Promise<() =>
   void>`) and `BellHearer` (`ring(payload)`, `lost()`).
   `MemoryStorageBackend` implements it; Postgres's is
   `PostgresBell` in `api/postgres-client.ts`, apart from
   `PostgresBackend`.
5. **A hub belongs to a served adapter.**
   `servedDbAdapter(backend, latency, limits, bell)`
   returns a `BackedDbAdapter` carrying a `notifications`
   hub; `memoryDbAdapter()` (472 callers) and every seed
   adapter stay unserved. `notificationHubOf(adapter)`
   finds the hub as `backedWrite` finds the backend
   (`api/db-backed.ts:170-187`) and throws on an unserved
   adapter; a transaction view never carries it (D6).
6. **Frames** (D5), UTF-8, in `shared/notification-frames.ts`:
   open `event: open\ndata: open\n\n`; ring
   `event: ring\ndata: ring\n\n`; heartbeat
   `: heartbeat\n\n`. No `id:` and no `retry:` line.
7. **Headers:** `Content-Type: text/event-stream`,
   `Cache-Control: no-store, no-transform`. The
   `no-transform` is for the edge (RFC 9111 §5.2.2.6,
   R6). `Deno.serve` content-codes nothing, so a test
   that no `Content-Encoding` arrives is a guard that
   passes today, not a red test.
8. **`Retry-After`** on the 429 and the 503 is the
   heartbeat's seconds (spec D4 as amended).
9. **The LISTEN attempt's bounds** are the pool's:
   `connect_timeout` of
   `ceil(POOL_ACQUIRE_TIMEOUT_MS / 1000)` (5 s) and a
   `statement_timeout` of `STATEMENT_TIMEOUT_MS`
   (`server/postgres-gate.ts:23-24`).
10. **The stream's end record** is written by
    `server/http-server.ts`, which owns the request log:
    the hub keys each stream's ending to its `Response`
    in a `WeakMap` (the `writeAnswerOf` precedent,
    `api/message-pair.ts:731-743`), read by
    `notificationStreamEndOf(response)`. The record takes
    its `requestId` from the response header, as
    `logRequest` does (`server/http-server.ts:691-698`).
11. **A hearer cannot fail a write.** Each bell rings
    each hearer inside its own `try`; a throw is logged,
    `console.error('bell hearer failed', { error:
    error instanceof Error ? error.name : typeof error })`
    (never the message, which can carry the payload), and
    the next hearer still hears.
    The write committed before any hearer ran.
12. **Two response headers stay out of the registry.**
    `api/response-header-names.ts:1-5` declares the
    headers a reader uses that a replayed sample shows
    (`tests/response-header-names.test.ts:46`, `:53` pin
    six). No `Retry-After` is set today and no sample
    holds a 401, 429, or 503, so `www-authenticate` (in
    `api/bearer-challenge.ts`) and `retry-after` (in
    `api/notification-hub.ts`) are each a named constant
    in the one module that sets it.
13. **Token lifetimes live in a leaf module,**
    `api/token-lifetimes.ts` (`ACCESS_TTL_SECONDS`, and in
    unit 2a `SESSION_TTL_SECONDS`), so the hub can read the
    access lifetime without importing
    `api/authentication.ts`, which imports
    `api/db-backed.ts` (:7), which imports the hub.
14. **One leave, four paths.** The hub cannot cancel a
    body Deno has locked, so the client's `cancel`, the
    end of life, `release()`, and `lost()` all reach one
    `leave(reason)`; the three the server starts close
    the controller first. A second `leave` for one stream
    returns at once.
15. **Unit 2a** (R2, R12): `mintPair` takes the caller's
    verified `now` as `iat`, so no pair is born expired.
    A sign-in mints the refresh token to
    `iat + SESSION_TTL_SECONDS`; a rotation inherits the
    presented token's verified `exp`; an exchange's pair
    takes the presented access token's `exp`; every
    access token's `exp` is the earlier of
    `iat + ACCESS_TTL_SECONDS` and the session's end, and
    `expires_in` is `exp - iat`. The exchange refuses a
    subject whose jti has a token head (only a refresh
    token has one), from the head `tokenRevocationReason`
    already reads (:700), after its revocation answers.
    No new read. The
    refresh cookie carries no `Max-Age` or `Expires`
    (`api/authentication.ts:188-215`).
16. **The client's numbers** (R7): `REOPEN_BACKOFF_MS =
    1_000` doubled per consecutive failure, plus
    `random() * REOPEN_JITTER_MS` (`1_000`); with a
    `Retry-After`, its seconds, at most
    `RETRY_AFTER_MAX_MS = 300_000`, plus the same
    jitter; a stream that reached a heartbeat reopens
    after `REOPEN_BACKOFF_MS` plus the same jitter;
    `RING_FOLD_MS = 1_000`;
    `UNENDED_FRAME_MAX_LENGTH = 1_024` (R25);
    `FAILED_OPENS_BEFORE_STOP = 3`;
    `NOTIFICATION_HEAD_TIMEOUT_MS = 5_000`, a bound the
    keeper owns. Toasts, variant `warning`: three
    failures `Live updates have stopped. Reload the page
    to resume them.`; a 403, another 4xx, or a public
    page's refused refresh `Live updates are not
    available to this session.`, with `log.error`.
17. **Unstated keeper cases.** Another 4xx stops at once
    as a 403 does. A hide during a backoff wait abandons
    the wait; nothing reopens while hidden. A hand-over
    whose second open is refused or aborted still closes
    the first stream (its token is gone) and counts one
    failed open, whose reopen rings. A hand-over while
    hidden opens nothing and answers `hidden`; the next
    show opens under the current token and rings. A
    hand-over that finds no stream open at its second
    head rings. A stop that says `refused` or
    `session-ended` is final for the page: T3.5 ends
    the keeper (R25).
18. **Rings reach the channels** through one tab-wide
    `rings` channel in `client/channels.ts`
    (`ringSubscriptionChannels()`), which each
    subscription channel subscribes at creation, as each
    subscribes the bus today
    (`client/channels.ts:140-161`).
19. **Who opens a stream** (R13, narrowing R8): every
    `requiresAuth: true` page, after `bootAuthGate`; and
    `api-documentation` and `design-system` when
    `scopeBootIfCredentialed`
    (`web-app/app/app-boot.ts:200`) installs a signed-in
    token. `auth`, `landing`, and `not-found` open none.
    The rule in code: a signed-in session, and the page's
    `requiresAuth !== false` or its `layout === 'sidebar'`.
    `handOverLiveUpdates()` with no keeper returns at once
    and opens nothing.
20. **A stream's refused refresh is answered, never
    navigated by the transport** (R14, R24). The keeper
    stops and says the session ended. A `requiresAuth:
    true` page then ends the session through
    `redirectToLogin()`
    (`web-app/app/auth-redirect.ts:60`), which carries
    the page as `?return=`; a public page shows the
    refused toast and stays. `GETStream` takes no
    choice.
21. **The API documentation** lists the route with no
    sample: a `NO_SAMPLE` entry
    (`web-app/app/api-documentation-story.ts:133`)
    reading `The stream holds open until its token
    expires, so a replay never ends.`, which `planRead`
    (`web-app/app/api-documentation-story.ts:479`)
    answers through `noSampleOf` (:608) for a route with
    `stream`, before it fills a path.
22. **TODO.md already holds client requests without a
    timeout** in "API retries, unified" (`TODO.md:929`,
    `:953`). Nothing new is filed for it.
23. **A bell mute for the browser suite** (T3.4): a test
    that stales a page on purpose wraps the behind-the-
    page write in `origin.withBellMuted(body)`. The
    survey in T3.4 confirms or replaces this choice on
    the evidence before T3.5's green.

## Review Focus

1. **A ring that crosses a tenant.** A stream hears only
   its identity and the one organization the fence
   resolved at open. T2.5 pins a foreign organization's
   write ringing nothing and a flat token hearing its
   default organization alone.
2. **A stream that outlives its handles.** Each end path
   clears both timers and leaves the hub's record once.
   T2.3 pins each path under both sanitizers; T2.6 pins
   a closed socket freeing its place over real HTTP.
3. **A drain that waits out 10 s.** T2.7's live pin boots,
   holds a stream, and closes well inside
   `DRAIN_TIMEOUT_MS`.
4. **NOTIFY is database-wide.** In the Postgres suite a
   listener hears every schema's writes; assert that a
   ring arrives, never that none does.
5. **A stale page after a gap.** Every reopen after the
   boot open rings once; a shown tab opens then rings.
   T3.2 pins both; T3.3 pins a hidden tab repainting
   when shown.

## File map

- Create: `api/write-events.ts`, `api/notification-hub.ts`,
  `shared/notification-frames.ts`,
  `client/notifications.ts`,
  `client/notification-keeper.ts`,
  `web-app/app/live-updates.ts`,
  `tests/fixtures/recording-backend.ts`,
  `tests/fixtures/notification-stream.ts`,
  `tests/operation-bell.test.ts`,
  `tests/api-bearer-challenge.test.ts`,
  `tests/memory-bell.test.ts`,
  `tests/notification-hub.test.ts`,
  `tests/api-notifications.test.ts`,
  `tests/notifications-http.test.ts`,
  `tests/pg-notifications.test.ts`,
  `tests/client-notifications.test.ts`,
  `tests/notification-keeper.test.ts`,
  `tests/browser/live-updates.test.ts`.
- Delete: `client/broadcast-channel.ts`,
  `tests/broadcast-channel.test.ts`.
- Modify: named per task.

---

## Unit 1 — One bell, named by the operation

Spec: D1 (with R3), facts 1-4. Server only.

### T1.1 — Pin one bell per operation (red)

- **Unit:** 1. **Depends on:** none.
- **Commandments:** I, III. **Risks:** Unbidden Helper
  Code (the fixture records and nothing else).
- **Files:** Create `tests/fixtures/recording-backend.ts`,
  `tests/operation-bell.test.ts`; Modify
  `tests/adapters-invitations.test.ts` (`seedWithNotify`
  :215-225 and the four tests :1095-1188), `AGENTS.md`
  (the fixture list).

**Interfaces — Produces:**

```ts
// tests/fixtures/recording-backend.ts
// Delegates every StorageBackend method to the memory
// backend it wraps; keeps each executeLedger call's binds
// and answers, in call order.
export type RecordedStatement = {
    readonly binds: readonly StatementBind[];
    readonly answers: readonly StatementAnswer[];
};
export function recordingBackend(
    inner: MemoryStorageBackend,
): {
    readonly backend: StorageBackend;
    statements(): readonly RecordedStatement[];
};
// The payloads of the rows that inserted, de-duplicated,
// in order: what a statement rang.
export function rungOf(
    statements: readonly RecordedStatement[],
): readonly string[];
```

- [ ] **Step 1: Write the tests** in
  `tests/operation-bell.test.ts`. Each builds
  `const seeded = await seededMockDb()` (it is already a
  copy, `tests/mock-seed.ts:44-47`), then
  `recordingBackend(seeded.backend as
  MemoryStorageBackend)` and `new
  BackedDbAdapter(recording.backend, async () => {}, ()
  => {})`, and sends requests with `handleRequest` and
  `apiRequest` (`tests/http-fixtures.ts:186`). Each
  asserts `rungOf` over the statements its step ran.
  Literals: `ADMIN = 'XXZruirZyAOoRpNxaDnpSA'`,
  `STARK = STARK_ORGANIZATION`,
  `INVITEE = buildUnaffiliatedIdentity().id`
  (`_CgIO8a_dKa_WNNUSWlA2A`, no seat), `MEMBER` a seeded
  Stark member other than ADMIN (`buildMembers()`),
  `NOBODY = '{"kind":"scoped","organizationIds":[],'
  + '"identityIds":[]}'`, and `scoped(o, i)` =
  `JSON.stringify({ kind: 'scoped', organizationIds: o,
  identityIds: i })`.

  ```ts
  'a route write names its organization and actor'
  // PUT organizations/STARK/ideas/<new id> as ADMIN
  // (organizationToken(ADMIN, STARK)) → 201
  assertEquals(rungOf(step), [scoped([STARK], [ADMIN])]);
  'an organization admin edit rings that organization'
  // PUT identities/<MEMBER>/pii as ADMIN, a body the
  // route accepts (tests/api-identity-document.test.ts)
  assertEquals(rungOf(step), [scoped([STARK], [MEMBER, ADMIN])]);
  'an invitation rings its organization, invitee, and actor'
  // POST organizations/STARK/invitations/ as ADMIN for
  // riley.okafor@example.net (invitationFields' shape)
  assertEquals(rungOf(step), [scoped([STARK], [INVITEE, ADMIN])]);
  'every row of a membership create carries one bell'
  // POST organizations/STARK/memberships/ as ADMIN
  // (validateMembershipCreateBody's shape), id NEW
  assert(step.flatMap((s) => s.binds).length > 1);
  assertEquals(new Set(step.flatMap((s) =>
      s.binds.map((b) => b.notify))).size, 1);
  assertEquals(rungOf(step), [scoped([STARK], [NEW, ADMIN])]);
  'a sign-in, a refresh, and an exchange ring nobody'
  // authorization_code grant (seedAuthorizationCodeMessagePair,
  // tests/authorization-code-fixtures.ts), then the refresh
  // grant with its cookie, then a token-exchange into STARK;
  // for each step's own statements:
  assertEquals(rungOf(step), [NOBODY]);
  'a body identity_id rings only when it is an identifier'
  // the authorization_code sign-in as ADMIN; then POST
  // identities/<ADMIN>/tokens/<refresh jti>/rotation with
  // body { identity_id: 'A'.repeat(9000) }, the jti
  // decoded from the sign-in's refresh cookie → 2xx.
  // The rotation route has no success body
  // (api/routes.ts:3245-3250): this pins that no raw body
  // reaches the event; T1.2 pins the identifier rule.
  assertEquals(rungOf(step).length, 1);
  assertEquals(JSON.parse(rungOf(step)[0]!).kind, 'scoped');
  ```

  In `tests/adapters-invitations.test.ts`, `seedWithNotify`
  becomes `seedRecorded()` over `recordingBackend(new
  MemoryStorageBackend())`, and the four "posts no
  notification" tests become "a repeated grant / accept /
  decline / revoke rings nobody". `seedRows` lands its
  rows through the same recording backend
  (`tests/adapters-invitations.test.ts:223`), so each
  test takes `const mark = recording.statements().length`
  after the seed and counts only statements after it: the
  first operation's statements hold an inserted row, and
  the repeat adds statements with none
  (`rungOf(recording.statements().slice(afterFirst))` is
  `[]`).
- [ ] **Step 2: Run red.**
  `$ONE tests/operation-bell.test.ts` — the second to
  fifth FAIL: today each row names its requester alone,
  and an organization only when its path begins
  `/organizations/<id>/` (`eventForMessagePair`,
  `api/message-pair.ts:1730`). The first passes today and
  stays as the route-write regression pin. The sixth
  passes today, since nothing reads a body for the row;
  it turns red if T1.2 reads the raw body (the 9000-byte
  event passes 8000 bytes and rings `full`).
  `$ONE tests/adapters-invitations.test.ts` — PASS (the
  four are migrated regression pins).
- [ ] **Step 3: Commit** `Pin one bell per operation`.

### T1.2 — Name the bell where the operation is formed

- **Unit:** 1. **Depends on:** T1.1.
- **Commandments:** I, II, III, VIII. **Risks:** Default
  Values (the event is required), a client-sized event
  (R3).
- **Files:** Create `api/write-events.ts`. Modify
  `shared/notifications.ts` (`identityTargetsFor` :17-35
  takes the success body and keeps an `identity_id` only
  when `isIdentifier`; its sole caller today is
  `api/api.ts:196`), `tests/notifications.test.ts`
  (:8-45, its four tests, to the identifier rule),
  `api/message-pair.ts`
  (`MessagePair` :99, `WriteMessagePairInput` :165,
  `WriteRow` :703, `SiblingContext` :972, `bellsOf`
  :1364-1377, `formSiblingPair` :1265, `writeRowOf`
  :1348, `formAuthMessagePair` :441-463, `bindOf`
  :1491-1518; delete `eventForMessagePair` :1730-1747),
  `api/api.ts` (:1036 former: compute the success body
  once, before the call, and pass it to both
  `responseBody` and `writeEventFor`;
  `postWriteNotification` :187-208 and its eight calls
  :1183, :1215, :1262, :1269, :1307, :1314, :1484,
  :1494; the guards :1212, :1491 and
  `invitationWriteOwnsNotification` :141-159; the
  `identityTargetsFor` import :48, which
  `noUnusedLocals` refuses once unused),
  `api/invitations-domain.ts` (`operationPair`
  :323-350, the membership-create former :848),
  `api/authentication.ts` (`tokenContextOf` :648-659,
  `codePair` :1786, `rehashMessagePair` :1818),
  `api/mock-data/seed-message-pairs.ts` (:1996, :2059,
  :2142, :2260, :2312, :2347), `tests/store-acceptance.ts`
  (:29, :304), every test call of `formWriteMessagePair(`
  (87 calls in 45 files: `grep -rn "formWriteMessagePair("
  tests`), and the `SiblingContext` literals in
  `tests/message-plane.test.ts` and
  `tests/drift-identity-tokens.test.ts`.

**Interfaces — Produces:**

```ts
// shared/notifications.ts (NotificationPost stays until T1.3)
export const EVENT_FOR_NOBODY: NotificationEvent;

// api/write-events.ts
export function writeEventFor(
    routePattern: string,
    params: readonly string[],
    successBody: unknown,          // the route's validated
                                   // success body, or none
    organization: Id | undefined,
    actor: Id,
): NotificationEvent;
// identityIds: identityTargetsFor(routePattern, params,
// successBody), then actor unless ANONYMOUS_ID;
// de-duplicated, in that order

// shared/notifications.ts
export function identityTargetsFor(
    routePattern: string,
    params: readonly string[],
    successBody: unknown,
): readonly string[];  // the :id on 'identities/:id…',
                       // then an identifier identity_id

// api/write-events.ts (beside writeEventFor)
export function membershipEventFor(
    organizationId: Id,
    identityId: Id,
    actor: Id,
): NotificationEvent;   // [identityId, actor], de-duplicated

// api/message-pair.ts: each gains
readonly event: NotificationEvent;
// on WriteMessagePairInput, MessagePair, SiblingContext,
// WriteRow
```

- [ ] **Step 1: Red.** In `tests/notifications.test.ts`:
  `'identityTargetsFor keeps only an identifier identity_id'`
  (`identityTargetsFor('identities/:id/pii', [ID], {
  identity_id: 'A'.repeat(9000) })` equals `[ID]`; with
  `identity_id: OTHER`, a 22-character identifier, equals
  `[ID, OTHER]`); in `tests/operation-bell.test.ts`:
  `'writeEventFor names no identity a body cannot'`
  (`writeEventFor('identities/:id/pii', [ID], {
  identity_id: 'not an id' }, STARK, ADMIN)` equals
  `{ kind: 'scoped', organizationIds: [STARK],
  identityIds: [ID, ADMIN] }`). `$ONE` each — FAIL.
- [ ] **Step 2: Implement.** `writeEventFor` replaces
  `postWriteNotification`, whose calls go with the
  `if (written.outcome === 'land')` blocks that held only
  them. `operationPair` and the membership-create former
  pass `membershipEventFor` (from `parsed` in
  `putMembership`; `organizationId`, `match.id` in
  `postOrganizationInvitation`; `organizationId`,
  `created.id` in `postOrganizationMembership`).
  `formAuthMessagePair`, `codePair`, `rehashMessagePair`,
  `tokenContextOf`'s fresh context, and the seed formers
  pass `EVENT_FOR_NOBODY`. `formSiblingPair` copies
  `context.event`; `writeRowOf` copies `pair.event`;
  `completedPair` keeps it by spread. `bindOf` mints
  `notify: notifyPayload(row.event)`; `bellsOf(binds,
  stated)` returns `binds[i]!.notify` for each inserted
  row. Test callers pass `event: EVENT_FOR_NOBODY`
  unless the test is about the bell;
  `tests/store-acceptance.ts` names its literal event.
- [ ] **Step 3: Green.** `$ONE tests/operation-bell.test.ts`,
  `$ONE tests/notifications.test.ts`,
  `$ONE tests/state-write.test.ts`,
  `$ONE tests/ledger-store.test.ts` — PASS.
- [ ] **Step 4: Commit** `Name the bell where a write is
  formed`.

### T1.3 — Delete the dead posts

- **Unit:** 1. **Depends on:** T1.2.
- **Commandments:** III, VIII.
- **Red test:** none: this deletes code no caller
  reaches. The type check refuses any surviving caller;
  the memory suite stays green.
- **Files:** `shared/notifications.ts` (delete
  `NotificationPost` :14-15), `api/db.ts` (delete
  `Tx.notify?` :249-252, `DbLifecycle.postNotification`
  :341-344), `api/db-backed.ts` (third constructor
  argument :42, :54-58; `postNotification` :69-71; the
  view's :140-141), `api/db-memory.ts:23-27`,
  `api/ledger-seed.ts:306-310`, `server/boot.ts:131-135`,
  `server/postgres-seed.ts:111-115`,
  `api/backend-postgres.ts` (`PostgresTx.notify` :192,
  its body :460-473, imports only it used), `api/api.ts`
  (the mint post :1430-1449 and imports only it used),
  `api/invitations-domain.ts` (`notify` :308-318 and its
  calls :810, :899, :1127), every
  `new BackedDbAdapter(…, () => {})` under `tests/` (31
  sites in 18 files) and in the two T1.1 files;
  `tests/backend-standalone-read.test.ts` (delete 'read
  handle does not notify' :93-103, the one test of
  `Tx.notify`); `tests/advisory-lock.test.ts:122-151`
  (repoint its `assertMatch(…, /pg_notify/)` from
  `api/backend-postgres.ts`, which loses its only
  `pg_notify` here, to `api/ledger-statement-sql.ts`; the
  LISTEN half stays until T2.2).
- [ ] **Step 1: Delete;** `deno check --frozen api client
  shared server tests web-app` until clean.
- [ ] **Step 2: Green.** `$ONE tests/operation-bell.test.ts`,
  `$ONE tests/adapters-invitations.test.ts`,
  `$ONE tests/advisory-lock.test.ts` — PASS.
- [ ] **Step 3: Commit** `Delete the bell posts nobody
  hears`.

### S1 — Squash and gate unit 1

- [ ] Squash (`## Squashing`), `BASE` the commit whose
  subject is `Plan the bell reaching the browser`,
  resolved when S1 runs (the master session folds the
  design and plan commits before execution), subject
  `Name one bell per operation`.
- [ ] `./bin/test validate` exit 0.

---

## The two moves (R18)

A move is never folded by a squash. Each lands as a
commit of its own directly after S1, gated by
`./bin/test validate`; the second is S1a's `BASE`. Each
moves code unchanged, but for the `export` and the
imports a new module needs.

### M1 — Move the bearer refusal to a module of its own

- **Depends on:** S1. **Commandments:** III, VIII.
- **Files:** Create `api/bearer-challenge.ts`;
  `api/request-auth.ts` (`unauthorizedBearerResponse`
  :87-95 leaves, and with it the `HTTP_UNAUTHORIZED`
  import :22, used only at :93, which `noUnusedLocals`,
  `deno.json:16`, would refuse); `api/api.ts` (the
  import :78 repoints; the call :616 is unchanged). No
  test imports it; `tests/request-header-states.test.ts:450`
  names it in a comment that stays true.
- **Why:** the hub (T2.3) answers the gate's 401, and
  importing `api/request-auth.ts` would cycle through
  `api/authentication.ts` → `api/db-backed.ts` → hub.
  `api/bearer-challenge.ts` imports no other `api/`
  module.
- [ ] **Step 1:** Move; `deno check --frozen api client
  shared server tests web-app` clean.
- [ ] **Step 2: Commit** `Move the bearer refusal to a
  module of its own`; then `./bin/test validate` exit 0.

### M2 — Move the access lifetime to a module of its own

- **Depends on:** M1. **Commandments:** III, VIII.
- **Files:** Create `api/token-lifetimes.ts`;
  `api/authentication.ts` (`ACCESS_TTL_SECONDS` :181,
  unexported today and used at :509, :525, moves and is
  exported there, then imported back); `ARCHITECTURE.md`
  (:561 "15 min in `api/authentication.ts`" names the
  new module).
- **Why:** Decision 13; the hub reads the access
  lifetime without the cycle, and unit 2a adds
  `SESSION_TTL_SECONDS` beside it.
- [ ] **Step 1:** Move; `deno check` clean.
- [ ] **Step 2: Commit** `Move the access lifetime to a
  module of its own`; then `./bin/test validate` exit 0.

---

## Unit 1a — Challenge every bearer refusal

Spec: `## Units` 1a, D4 (R5), `## Docs` (TODO.md
`:1455`). Its own commit; unit 2's route depends on it.

### T1a.1 — Put the Bearer challenge on the gate's 401

- **Unit:** 1a. **Depends on:** M2.
- **Commandments:** III, II. **Risks:** a challenge that
  names a reason (it never does).
- **Files:** `api/bearer-challenge.ts` (M1's);
  `api/request-auth.ts` (`authenticateRequest` :64
  returns the shared constant); Create
  `tests/api-bearer-challenge.test.ts`; regenerated
  `web-app/api-documentation/*` if the generated answers
  change; `TODO.md` ("A 401 omits `WWW-Authenticate`"
  :1455-1466).

`api/bearer-challenge.ts` (moved there by M1) exports
`MISSING_BEARER_TOKEN = 'missing bearer token'`, which
`authenticateRequest` (:64) returns and
`unauthorizedBearerResponse(reason)` compares: that
reason answers `WWW-Authenticate: Bearer realm="api"`,
every other `WWW-Authenticate: Bearer realm="api",
error="invalid_token"` (RFC 6750 §3, §3.1; R21: a
bare `Bearer`, as first written here, breaks §3's
"MUST be followed by one or more auth-param
values"). The header's name is a constant there,
outside `RESPONSE_HEADERS` (Decision 12). The body is unchanged.
The anonymous principal stays 401 at the gate (R5).

- [ ] **Step 1: Red tests**, each through `handleRequest`
  on `seededMockDb()`. The gate answers before any route
  is matched (`api/api.ts:612-617`), so the stream's
  path, whose route T2.5 adds, already answers this
  401:

  ```ts
  'no bearer is 401 with a Bearer challenge'
  // GET /identities/<ADMIN>/notifications and
  // GET /organizations/STARK/ideas/, no Authorization
  assertEquals(res.status, 401);
  assertEquals(res.headers.get('www-authenticate'),
      'Bearer realm="api"');
  'an expired bearer is 401 with invalid_token'
  // expiredToken() on both paths
  assertEquals(res.headers.get('www-authenticate'),
      'Bearer realm="api", error="invalid_token"');
  'an anonymous bearer is 401 with invalid_token'
  // an access token whose sub is ANONYMOUS_ID
  'a forged bearer is 401 with invalid_token'
  // organizationToken() with its signature's last
  // character changed
  'a non-Bearer scheme is 401 with a Bearer challenge'
  // Authorization: Basic <base64> → exactly
  // 'Bearer realm="api"'
  ```

  `$ONE tests/api-bearer-challenge.test.ts` — FAIL (no
  header).
- [ ] **Step 2: Implement;** `./bin/generate-api-documentation`
  if `--check` reports a change; narrow the TODO entry
  to the 401s this commit does not touch: the token
  endpoint's and `authentication/authorize`'s
  (`api/authentication.ts:1732`), which answer no
  challenge. Green: the file PASS, and `$ONE
  tests/response-header-names.test.ts` PASS (the
  registry is unchanged).
- [ ] **Step 3: Commit** `Challenge every bearer refusal`.

### S1a — Gate unit 1a

- [ ] Squash (`## Squashing`), `BASE` M2's commit,
  subject `Challenge every bearer refusal` (a fix round
  may have added commits).
- [ ] `./bin/test validate` exit 0.

---

## Unit 2 — Serve the stream

Spec: D2-D9 as amended (R1, R4, R6, R7), facts 10-13 and
16-17, `## Tests`, `## Docs` (ARCHITECTURE seam, AGENTS
env, `bin/serve`, SCHEMA, API). Gates: Layer 1,
`./bin/test postgres` (Docker, 127.0.0.1:5432 free), and
`./bin/test browser` (Chrome), since T2.6 edits
`tests/browser/fixtures.ts`.

### T2.1 — The memory bell rings after commit

- **Unit:** 2. **Depends on:** S1a.
- **Commandments:** I, X. **Risks:** Shared Mutable
  State (pending payloads are per transaction, keyed by
  its buffer), Resource Abandonment.
- **Files:** `api/db.ts`, `api/backend-memory.ts`
  (`transaction` :96-108, `seedTransaction` :114-127,
  `executeLedger` :144-165, `#apply` :167-270); Create
  `tests/memory-bell.test.ts`.

**Interfaces — Produces:**

```ts
// api/db.ts
export interface BellHearer {
    ring(payload: string): void;
    lost(): void;      // the process stopped hearing
}
export interface Bell {
    // Resolves once this process hears the bell; the
    // release stops this hearer. Rejects with
    // BellUnavailable when the one attempt fails.
    subscribeBell(hearer: BellHearer): Promise<() => void>;
}
export class BellUnavailable extends Error {}
// api/backend-memory.ts
export class MemoryStorageBackend implements StorageBackend, Bell
```

- [ ] **Step 1: Red tests** over a bare
  `MemoryStorageBackend` after `ensureTable()`, writing
  through `executeLedger` with binds whose `notify` is
  `'{"kind":"full"}'`:

  ```ts
  'a committed statement rings each hearer once'
  // two hearers; one statement of two inserted rows with
  // one payload → each heard ['{"kind":"full"}'] (R16:
  // folded per commit, as Postgres folds)
  'distinct payloads of one commit each ring'
  'a transaction rings only after it adopts its rows'
  // inside transaction(): two executeLedger calls of one
  // payload; the hearer has heard nothing; return →
  // heard once
  'a rolled-back transaction rings nothing'
  'a hearer that throws fails no write'
  // hearers [throws, records]; the statement resolves,
  // its rows are stored, the second heard the payload,
  // console-capture holds exactly
  // [['bell hearer failed', { error: 'Error' }]]
  'a released hearer hears nothing'
  'subscribing starts no timer'   // sanitizers assert
  ```

  `$ONE tests/memory-bell.test.ts` — FAILS
  (`subscribeBell` absent).
- [ ] **Step 2: Implement.** `#hearers: Set<BellHearer>`;
  `#pending: WeakMap<{ id: string }[], Set<string>>`
  keyed by the buffer `#apply` writes into (a `Set`
  folds identical payloads, in first-seen order); `#apply`
  adds each inserted row's `notify`; a ring goes through
  `ringEach(hearers, payload)` in `api/db.ts`, which
  rings each hearer in its own `try` (Decision 11); `transaction`,
  `seedTransaction`, and the standalone `executeLedger`
  ring the buffer's pending payloads after `this.#rows =
  …` adopts it. `subscribeBell` resolves at once. `copy()`
  starts with no hearers. Green — PASS.
- [ ] **Step 3: Commit** `Ring the memory bell after
  commit`.

### T2.2 — One LISTEN connection per process

- **Unit:** 2. **Depends on:** T2.1.
- **Commandments:** I, VIII. **Risks:** Polling (no
  re-listen loop), Swallowed Failures, Resource
  Abandonment.
- **Files:** `api/postgres-client.ts`;
  `tests/advisory-lock.test.ts` (delete 'postgres notify
  is issued; server never LISTENs' :122-151 and imports
  only it used); Create `tests/pg-notifications.test.ts`;
  `bin/test-postgres` (add it to the list :57-71).

**Interfaces — Produces:**

```ts
// api/postgres-client.ts
export interface ListenConnection { end(): Promise<void>; }
export interface ListenEvents {
    notify(payload: string): void;
    close(): void;
}
export type ListenConnector =
    (events: ListenEvents) => Promise<ListenConnection>;
// postgres(url, { max: 1, idle_timeout: null,
// max_lifetime: null, fetch_types: false,
// no_subscribe: true, onnotice: () => {},
// connect_timeout, connection: { statement_timeout },
// onnotify: (channel, payload) =>
//   channel === FA_EVENTS_CHANNEL && events.notify(payload),
// onclose: () => events.close() }), then
// unsafe('LISTEN ' + FA_EVENTS_CHANNEL); a failed LISTEN
// ends the client and rejects.
export function listenConnectorFor(
    url: string,
    bounds: {
        readonly statementTimeoutMs: number;
        readonly acquireTimeoutMs: number;
    },
): ListenConnector;
export class PostgresBell implements Bell {
    constructor(connect: ListenConnector);
    subscribeBell(hearer: BellHearer): Promise<() => void>;
    end(): Promise<void>;
}
```

`PostgresBell` has four states: `idle` (no connection),
`attempting` (one shared attempt; every subscribe waits
on it), `listening`, `ending`. A failed attempt logs
`console.error('notification bell refused', { code })`
(the error's code, never a URL), returns to `idle`, and
rejects every waiter with `BellUnavailable`. postgres.js
4.1.1 calls `onclose` on every close, its own `end()`
included (`src/pool.js:669`; its listener guards with
`if (closing) return`, `src/index.js:384-388`), so only a
close while `listening` is a loss: it logs
`console.error('notification bell closed', {})`, calls
each hearer's `lost()`, clears the hearers, drops the
connection, and returns to `idle`. `end()` enters
`ending`, awaits an in-flight attempt, ends the
connection, and calls no `lost()`. A notification rings
the hearers through `ringEach` (Decision 11). No timer,
no count, no exit (D3).

- [ ] **Step 1: Red tests.** Commit the test file with a
  typed stub of the interface (the R9 stub rule,
  `## Global Constraints`). Memory-runnable,
  with a scripted connector whose `end()` calls
  `events.close()` as postgres.js does:

  ```ts
  'building a bell connects nothing'      // calls 0
  'ten subscribes make one attempt'       // calls 1
  'a refused attempt rejects every waiter and the next retries'
  'a close while listening calls lost and logs it'
  // console-capture: one record
  // ['notification bell closed', {}]
  'ending a listening bell logs nothing and calls no lost'
  'ending awaits an attempt in flight'
  ```

  Live under `./bin/test postgres` only (gated as
  `tests/pg-boot.test.ts:434-458` gates on
  `FA_POSTGRES_API_URL`):

  ```ts
  'a bell hears a write on another pool'
  // listenConnectorFor(apiUrl, …); a second pool runs
  // SELECT pg_notify('fa_events', 'x'); the hearer
  // comes to hold 'x' (a 5 s deadline, cleared)
  ```

  `$ONE tests/pg-notifications.test.ts` — the six FAIL;
  commit; `./bin/test postgres` — the live one FAILS.
- [ ] **Step 2: Implement.** Green: `$ONE` PASS;
  `./bin/test postgres` PASS.
- [ ] **Step 3: Commit** `Listen once per process`.

### T2.3 — The hub

- **Unit:** 2. **Depends on:** T2.1.
- **Commandments:** I, II, VIII. **Risks:** Shared
  Mutable State, Resource Abandonment, Swallowed
  Failures, Polling.
- **Files:** Create `api/notification-hub.ts`,
  `shared/notification-frames.ts`,
  `tests/fixtures/notification-stream.ts`,
  `tests/notification-hub.test.ts`; `AGENTS.md` (the
  fixture list). It imports `ACCESS_TTL_SECONDS` from
  `api/token-lifetimes.ts` (M2) and
  `unauthorizedBearerResponse` from
  `api/bearer-challenge.ts` (M1).

**Interfaces — Produces:**

```ts
// shared/notification-frames.ts
export const EVENT_STREAM_TYPE = 'text/event-stream';
export const OPEN_FRAME = 'event: open\ndata: open\n\n';
export const RING_FRAME = 'event: ring\ndata: ring\n\n';
export const HEARTBEAT_FRAME = ': heartbeat\n\n';

// api/notification-hub.ts
export interface NotificationLimits {
    readonly streamsPerIdentity: number;
    readonly streamsPerProcess: number;
    readonly heartbeatSeconds: number;
}
export interface StreamOpening {
    readonly identityId: Id;
    readonly organizationId: Id | undefined;
    readonly expiresAt: number;   // the token's exp, seconds
}
export type StreamEndReason =
    | 'client' | 'expired' | 'drained' | 'bell-lost';
export interface NotificationStreamEnd {
    readonly reason: StreamEndReason;
    readonly durationMs: number;
}
export class NotificationHub {
    constructor(limits: NotificationLimits, bell: Bell);
    // 200 stream; 429 or 503 JSON with Retry-After
    open(opening: StreamOpening): Promise<Response>;
    // Ends every stream ('drained'), calls the release
    // subscribeBell returned, and refuses later opens 503.
    release(): void;
}
export function notificationStreamEndOf(
    response: Response,
): Promise<NotificationStreamEnd> | undefined;

// tests/fixtures/notification-stream.ts
// imports '../hmac-test-key.ts' itself: bin/test-postgres
// runs no such preload (bin/test-postgres:52-56)
export const TEST_NOTIFICATION_LIMITS: NotificationLimits;
// { streamsPerIdentity: 2, streamsPerProcess: 3,
//   heartbeatSeconds: 20 }
export function streamToken(
    sub: Id, organization?: Id, organizations?: readonly Id[],
): Promise<string>;   // iat now, ttl ACCESS_TTL_SECONDS
export function nextFrame(
    reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<string>;   // one frame through its blank line
```

Behaviour (D4-D7, R1, R4). `open`: after `release()`,
503. Else await the hub's one subscription (made on
first need and shared; a `BellUnavailable` answers 503,
holding no place, and forgets it). After the await,
check again: released → 503; `expiresAt` reached during
the wait → `unauthorizedBearerResponse('expired')`
(`api/bearer-challenge.ts`), arming no timer. Then judge
both caps on the hub's `Map<Id, Set<Stream>>` (no
counter) and enter with no await between; over either,
429. Both refusals carry `Retry-After`, named by a
constant in this module (Decision 12). An entered
stream's first frame is `OPEN_FRAME`; it ends at the
earlier of `expiresAt` and open plus
`ACCESS_TTL_SECONDS` (`api/token-lifetimes.ts`, R1), a
delay that is always positive here. A payload: `JSON.parse`, then
`notificationEventFromWire`; either failing logs exactly
`console.error('notification payload malformed',
{ length: payload.length })` (never the thrown message,
which carries the payload, `shared/notifications.ts:62-65`)
and rings nobody. `full` rings every stream; `scoped`
rings a stream whose identity is in `identityIds` or
whose organization is in `organizationIds`.
Coalescing is hub state, two flags per stream
(`highWaterMark` 1): `owed` (rung, not enqueued) and
`unread` (a ring enqueued, not read). A ring returns if
either is set. Otherwise, when `desiredSize > 0`, it sets
`unread` before `enqueue` (`pull` can run inside it),
then enqueues `RING_FRAME`; else it sets `owed`. `pull`
clears `unread`, then, if `owed`, clears it, sets
`unread`, and enqueues `RING_FRAME`. A heartbeat
enqueues `HEARTBEAT_FRAME` only when `desiredSize > 0`. Every end
reaches one `leave` (Decision 14).

- [ ] **Step 1: Red tests.** Each hub takes a stub `Bell`
  that keeps its hearer, so a test rings by
  `hearer.ring(JSON.stringify(event))`; each cancels
  every reader it opens. A test that ticks installs
  `FakeTime` (`using time = new FakeTime()`, as
  `tests/debouncer.test.ts:20`) before minting and
  opening.

  ```ts
  'an open answers the event stream and its open frame'
  // 200; content-type text/event-stream; cache-control
  // 'no-store, no-transform'; nextFrame === OPEN_FRAME
  'a ring names nothing but itself'       // no 'id:'
  'two rings before a read deliver one'
  // ring, ring; read RING; tick 20 s; read HEARTBEAT
  'a ring after a held heartbeat arrives'
  // ring; tick 20 s (heartbeat finds the queue full);
  // read RING; ring; read RING
  'three rings behind an unread open frame deliver one'
  // open; ring ×3 before any read; read OPEN; read RING;
  // tick 20 s; read HEARTBEAT
  'a ring that meets a pending read arrives'
  // read OPEN; start a read (pending); ring → that read
  // resolves RING
  'an event for another tenant rings nothing'
  'a full event rings every stream'
  'a malformed payload rings nobody and is logged'
  assertEquals(records,
      [['notification payload malformed', { length: 8 }]]);
  // payload 'not json'
  'the identity cap refuses the next open'
  // two opens of one identity 200, third 429,
  // retry-after '20'
  'the process cap refuses the next open'
  'ten concurrent opens of one identity answer two and eight'
  // statuses sorted: [200, 200, 429 × 8]
  'refused opens hold no place'
  // the stub rejects twice: 503, 503 (retry-after '20');
  // then two opens of one identity: 200, 200
  'an over-cap open while the bell is down answers 503'
  'a cancelled stream frees its place'
  'the stream ends at its token expiry'
  // expiresAt now + 60; tick 60 s → done; 'expired'
  'a far-exp bearer's stream ends one access lifetime on'
  // expiresAt now + 10 days; tick 900 s → done; 'expired'
  'releasing the hub ends every stream and refuses opens'
  // reasons 'drained'; the stub's release called once;
  // a later open → 503
  'an open waiting on the bell when the hub is released answers 503'
  // the stub's subscribe is a promise the test holds;
  // open; release(); resolve the subscribe → 503, no
  // stream entered, and the stub's release is called
  // once for that late subscription
  'a token that expires while its open waits is 401 with no timer'
  // FakeTime; expiresAt now + 5; the subscribe held;
  // tick 6 s; resolve → 401, www-authenticate
  // 'Bearer realm="api", error="invalid_token"'; the
  // sanitizers see
  // no timer
  'a lost bell ends every stream and the next open subscribes'
  'building a hub subscribes nothing and starts no timer'
  ```

  `$ONE tests/notification-hub.test.ts` — FAILS.
- [ ] **Step 2: Implement.** Green — PASS.
- [ ] **Step 3: Commit** `Hold the notification streams
  in a hub`.

### T2.4 — The served adapter

- **Unit:** 2. **Depends on:** T2.3.
- **Commandments:** III, VIII. **Risks:** Global State,
  Default Values.
- **Files:** `api/db-backed.ts`, `api/db-memory.ts`;
  tests in `tests/notification-hub.test.ts`.

**Interfaces — Produces:**

```ts
// api/db-backed.ts
export type ServedDbAdapter = BackedDbAdapter & {
    readonly notifications: NotificationHub;
};
export function servedDbAdapter(
    backend: StorageBackend,
    latency: () => Promise<void>,
    limits: NotificationLimits,
    bell: Bell,
): ServedDbAdapter;
export function notificationHubOf(
    adapter: DbAdapter,
): NotificationHub;  // throws 'a notification stream
                     // requires a served adapter'
// api/db-memory.ts
export function servedMemoryDbAdapterOver(
    backend: MemoryStorageBackend,
    limits: NotificationLimits,
): ServedDbAdapter;  // the backend is its own bell
```

- [ ] **Step 1: Red tests:** `'a served adapter carries
  its hub; a view does not'`; `'an unserved adapter has
  no hub'`; `'building a served adapter subscribes
  nothing'` (a counting stub: 0). FAILS.
- [ ] **Step 2: Implement** (`Object.assign` onto the
  built adapter, as it assigns its stores,
  `api/db-backed.ts:61-64`). Green — PASS.
- [ ] **Step 3: Commit** `Give a served adapter its hub`.

### T2.5 — The route

- **Unit:** 2. **Depends on:** T2.4, T1a.1.
- **Commandments:** II, III, I. **Risks:** a tenant
  crossing (Review Focus 1).
- **Files:** `api/routes.ts` (`Route` :705-716; a
  `StreamHandler` beside `SelectHandler` :612; the
  `routes[]` entry beside `identities/:id/invitations/`),
  `api/route-surface.ts` (`offeredVerbs` :11-40: GET is
  offered when `select` or `stream` is), `api/api.ts`
  (fence exemptions :655-682; GET arm :1079-1102),
  `api/request-context.ts` (`AuthenticatedContext`
  :68-70), `api/request-auth.ts` (`authenticateRequest`
  :79-82), `api/authorization.ts` (`MEMBER_VERBS`
  :104-166: `'/identities/:id/notifications': ['GET']`);
  `tests/request-header-states.test.ts` (see below);
  `tests/api-documentation-tier.test.ts` (:44's
  `{ member: 98, admin: 31, none: 3 }` becomes
  `member: 99`: the `MEMBER_VERBS` entry makes the stream
  GET `member`, `web-app/app/api-documentation-tier.ts:52`);
  `tests/api-identifier-route-gate.test.ts` (`verbsOn`
  :32-42 offers GET when `route.select !== undefined ||
  route.stream !== undefined`, so the malformed-`:id` 400
  the gate already answers, `api/api.ts:628-634`, is
  pinned for the stream); Create
  `tests/api-notifications.test.ts`.

The header-state sweep (`tests/request-header-states.test.ts:147`)
sends a request of every kind for every route and
offered verb through the gate on `memoryDbAdapter()`
(:217, :381), as the path's own identity (:188). The
stream GET would reach its handler, `notificationHubOf`
would throw, the gate would answer 500 (`api/api.ts:1586`),
and :759 counts any 5xx as a disagreement. The sweep's
world for a route with `stream` becomes
`servedMemoryDbAdapterOver(…, TEST_NOTIFICATION_LIMITS)`,
and `answerOf` (:708) cancels a 200's body, so no
stream's timers outlive the case.

**Interfaces — Produces:**

```ts
// api/request-context.ts
export interface AuthenticatedContext extends FramedContext {
    readonly principal: Principal;
    readonly tokenExpiresAt: number;  // verified exp
}
// api/routes.ts
export type StreamHandler = (
    adapter: DbAdapter,              // the base, never a view
    params: string[],
    actor: Id,
    organization: Id | undefined,    // the fence's, or none
    tokenExpiresAt: number,
) => Promise<Response>;
// Route gains: stream?: StreamHandler
```

The handler answers 403 `{ error: "forbidden: a stream
is its own identity's" }` when `params[0] !== actor`,
else `notificationHubOf(adapter).open(…)`. The identity
fence (`api/api.ts:811-838`) answers first for an
identity outside the organization; the handler's 403 is
reached by a co-member.

- [ ] **Step 1: Red tests**, each over
  `servedMemoryDbAdapterOver(seeded.backend as
  MemoryStorageBackend, TEST_NOTIFICATION_LIMITS)`,
  opening with `handleRequest(db, apiRequest({ method:
  'GET', path: '/identities/<id>/notifications', token
  }))`, reading `OPEN_FRAME` first, cancelling every
  reader; writes through `handleRequest`:

  ```ts
  'a write rings a co-member's open stream'
  // MEMBER's stream (streamToken(MEMBER, STARK)); ADMIN
  // PUTs a Stark idea → RING_FRAME
  'an invitation rings the invitee, who has no seat'
  // INVITEE's stream (streamToken(INVITEE, undefined,
  // [])) → 200; ADMIN invites riley.okafor@example.net
  'an organization admin edit of a member rings that organization'
  'a sign-in, a refresh, and an exchange ring no stream'
  // FakeTime first; three grants; tick 20 s → HEARTBEAT
  'a foreign organization's write rings nothing'
  'a flat token hears its default organization alone'
  // streamToken(ADMIN, undefined, [STARK,
  // ORGANIZATION_TWO]); DEFAULT =
  // identityDefaultOrganization(db, ADMIN); a write in
  // the other by another identity → HEARTBEAT; one in
  // DEFAULT → RING
  'an identity with no organization hears its identity alone'
  'a co-member's stream is 403 to an organization admin'
  // ADMIN's token, path MEMBER → 403, the handler's body
  'an identity outside the organization is 403 at the fence'
  'the route offers GET alone'   // offeredVerbs → ['get']
  ```

  `$ONE tests/api-notifications.test.ts` — FAILS (404).
  The 401s are T1a.1's.
- [ ] **Step 2: Implement.** Green — PASS; and
  `$ONE tests/request-header-states.test.ts`,
  `$ONE tests/route-surface.test.ts`,
  `$ONE tests/api-member-tier.test.ts`,
  `$ONE tests/api-identity-spine-verb-gaps.test.ts`,
  `$ONE tests/api-identifier-route-gate.test.ts` — PASS;
  `$ONE tests/api-documentation-tier.test.ts` passes its
  count pin, while its :143-146 sweep (which throws for a
  tier-bearing endpoint whose plan is not a replay),
  `tests/api-documentation-answers.test.ts`, and
  `tests/api-documentation-generator.test.ts:120` go red
  here and turn green in T2.10.
- [ ] **Step 3: Commit** `Serve the notification stream`.
- [ ] **Step 4: Sweep (R19).** Run the whole memory suite
  once, `./bin/test`. Every red file this task does not
  name above is this route's doing until shown
  otherwise: fix it here in a new commit, and name it in
  the task's report.

### T2.6 — Log the end; origins close in order

- **Unit:** 2. **Depends on:** T2.5.
- **Commandments:** I, V. **Risks:** Resource
  Abandonment.
- **Files:** `server/http-server.ts` (`dispatch`
  :712-876: once the response is known, read
  `notificationStreamEndOf(response)`; when present, log
  one record when it settles); `tests/browser/fixtures.ts`
  (`startOrigin` :262-287: a served adapter with
  `ORIGIN_NOTIFICATION_LIMITS = { streamsPerIdentity: 16,
  streamsPerProcess: 1024, heartbeatSeconds: 20 }`; close
  is `db.notifications.release()` then
  `listener.close()`); Create
  `tests/notifications-http.test.ts`. (`startOrigin`'s
  `log` waits for its first user, T3.3.)

The end record: `{ at, level: 'info', message:
'notification stream ended', method, path, gitSha,
requestId, durationMs, reason }`, `requestId` from the
response header, through the request record's `log` (D9).

- [ ] **Step 1: Red tests** over `listenHttp` on
  `127.0.0.1:0`, a served memory adapter, a recording
  `log`, real `fetch`:

  ```ts
  'a client that goes away frees its place over HTTP'
  // limits { 1, 3, 20 }; open, read OPEN_FRAME, cancel;
  // await the end record (reason 'client'); a second
  // open → 200
  'a stream logs its open and its end'
  // one request record (status 200) at open; after
  // cancel one 'notification stream ended', reason
  // 'client', numeric durationMs, the response's
  // request-id
  'a stream is never content-coded'
  // a guard (Decision 7): passes today, keeps passing
  ```

  FAILS (no end record).
- [ ] **Step 2: Implement.** Green — PASS.
- [ ] **Step 3: Commit** `Log the end of a notification
  stream`.

### T2.7 — Boot reads the three limits and drains first

- **Unit:** 2. **Depends on:** T2.2, T2.4, T2.6.
- **Commandments:** I, II, III. **Risks:** Default
  Values, a logged secret.
- **Files:** `server/boot.ts` (`ListenEnv` :54-59,
  `readListenEnv` :64-90, `RunningHttp` :92-95, `boot`
  :116-159, `runServe` :188-213),
  `server/postgres-gate.ts` (`SAFE_BOOT_MESSAGES`
  :179-187), `tests/pg-boot.test.ts` (:146-205, every
  env map at :388, :412, :530, :574, :621, :927, and a
  live test beside :524), `tests/server-main.test.ts`
  (:124-129, `LISTEN_ENV` :188-192).

**Interfaces — Produces:**

```ts
export interface ListenEnv {
    // the four fields it has, plus
    readonly notifications: NotificationLimits;
}
export interface RunningHttp {
    readonly port: number;
    readonly notifications: NotificationLimits;
    close(): Promise<void>;
}
```

Refusals, exactly, each an exported constant added to
`SAFE_BOOT_MESSAGES`:
`FA_NOTIFICATION_STREAMS_PER_IDENTITY must be an integer
of at least 1`, the same for `…_STREAMS_PER_PROCESS` and
`…_HEARTBEAT_SECONDS` (matched by `/^[1-9][0-9]*$/` and
`Number.isSafeInteger`),
`FA_NOTIFICATION_STREAMS_PER_IDENTITY must not exceed
FA_NOTIFICATION_STREAMS_PER_PROCESS`,
`FA_NOTIFICATION_HEARTBEAT_SECONDS must be less than the
access token's lifetime`. An absent one is `missing
required env <NAME>` (`requiredEnvBy`, already passed).
`boot` builds `new PostgresBell(listenConnectorFor(url, {
statementTimeoutMs: STATEMENT_TIMEOUT_MS,
acquireTimeoutMs: POOL_ACQUIRE_TIMEOUT_MS }))` and
`servedDbAdapter(new PostgresBackend(sql), async () =>
{}, limits, bell)`; close runs
`adapter.notifications.release()`, `listener.close()`,
`bell.end()`, `sql.end()` in that order (D8); a failed
boot ends the bell before the pool. The `listening`
record adds `streamsPerIdentity`, `streamsPerProcess`,
`heartbeatSeconds`.

- [ ] **Step 1: Red tests** in `tests/pg-boot.test.ts`.
  Pure (the memory suite runs them too):
  `'readListenEnv requires the three notification limits'`;
  `'readListenEnv refuses a limit below one or not an integer'`
  (`'0'`, `'1.5'`, `'x'`, `'-3'`, each name);
  `'readListenEnv refuses an identity cap above the process cap'`;
  `'readListenEnv refuses a heartbeat as long as the access token'`
  (`'900'` refused, `'899'` read);
  `'bootErrorMessage passes each notification refusal through'`;
  `'a notification refusal never echoes its value'`
  (`FA_NOTIFICATION_STREAMS_PER_IDENTITY` =
  `'postgres://u:secret@h/d'`: the boot message lacks
  `secret`). Live (gated): `'the listening line names
  the build'` (:607) gains the three values; `'closing a
  booted server with a stream open drains first'` (boot
  over a seeded schema; open a real stream with
  `streamToken(<any id>)`, read `OPEN_FRAME`; race
  `running.close()` against a 5 s deadline, half of
  `DRAIN_TIMEOUT_MS`: close wins, and the reader's next
  read is `{ done: true }`). Every existing env map
  gains `'16'`, `'1024'`, `'20'`.
  `$ONE tests/pg-boot.test.ts` — the pure ones FAIL.
- [ ] **Step 2: Implement.** Green: `$ONE
  tests/pg-boot.test.ts`, `$ONE
  tests/server-main.test.ts` PASS; commit; then
  `./bin/test postgres` PASS (the live two run here, not
  first in T2.9).
- [ ] **Step 3: Commit** `Read the notification limits at
  boot`.

### T2.8 — Every supplier names the three

- **Unit:** 2. **Depends on:** T2.7.
- **Commandments:** III, I. **Risks:** a grant that
  misses its reader (`NotCapable`).
- **Files:** `tests/fa-prefix.test.ts` (`PINS`
  :648-731), `bin/build` (`--allow-env` :165-173),
  `bin/develop` (`ALLOW_ENV` :71-74; three `export` lines
  beside `export FA_PORT` :274, the ruled values, R7),
  `compose.yaml` (`server.environment` :59-63, quoted
  `'16'`, `'1024'`, `'20'`), `web-app/app/measure.ts`
  (the server's env bag :667-673, one named constant),
  `bin/serve` (usage :4-12 names the three as required).
- [ ] **Step 1: Red.** Add to `PINS`, for each name:
  `requiredEnvBy` in `server/boot.ts`; `grant` in
  `bin/build`; `grantVariable` and `export` in
  `bin/develop`; `composeEnvironment` in `compose.yaml`;
  `envBag` in `web-app/app/measure.ts`.
  `$ONE tests/fa-prefix.test.ts --filter 'every shape
  finds a known name'` — FAILS (`missing` names them).
- [ ] **Step 2: Implement.** Green: `$ONE
  tests/fa-prefix.test.ts`, `$ONE
  tests/develop-cli.test.ts`, `$ONE
  tests/measure-wrapper.test.ts` PASS.
- [ ] **Step 3: Commit** `Supply the notification limits
  everywhere`.

### T2.9 — Postgres pins the bell's outages

- **Unit:** 2. **Depends on:** T2.7.
- **Commandments:** I. **Risks:** cross-schema NOTIFY
  (Review Focus 4).
- **Files:** `tests/pg-notifications.test.ts`.

- [ ] **Step 1: Pins.** The two live ones run over
  `servedDbAdapter(new PostgresBackend(pool), async ()
  => {}, TEST_NOTIFICATION_LIMITS, bell)` and a seeded
  fenced schema (`tests/fixtures/postgres-logins.ts`).
  The third stores in memory and only its bell is
  Postgres's: over a vacant pool the gate's fence read
  answers 500 before the hub is reached.

  ```ts
  'a write on one pool rings a stream served from another'
  // A's stream via handleRequest; a write via
  // handleRequest on B (second pool, own bell) → A
  // reads OPEN then RING            [live]
  'a terminated LISTEN ends every stream and the next open listens'
  // the bell's URL carries ?application_name=<unique>;
  // root: SELECT pg_terminate_backend(pid) FROM
  // pg_stat_activity WHERE application_name = <unique>
  // → done, 'bell-lost'; a new open → 200, OPEN [live]
  'a refused LISTEN answers 503 and ten opens make one attempt'
  // listenConnectorFor('postgres://x@127.0.0.1:<vacant
  // port>/x', …) wrapped to count; ten concurrent opens
  // → all 503, retry-after '20'; count 1 [no database:
  // the memory suite runs it too]
  ```

  They pin T2.2-T2.7 end to end and may pass at once.
  Prove each can fail before committing: with the close
  handler's `lost()` call removed the second FAILS;
  with one attempt per subscribe in the bell and in the
  hub both the third FAILS (10), since either's
  coalescing alone keeps the count at one;
  with the hub's ring dropped the first FAILS. Restore.
- [ ] **Step 2:** Commit; `./bin/test postgres` — PASS
  (a fix is a new commit).

### T2.10 — Document the stream

- **Unit:** 2. **Depends on:** T2.5, T2.8.
- **Commandments:** V, III.
- **Red reason.** `NO_SAMPLE` is empty today (:133) and
  read only when a path cannot be filled (:497, :608).
  `planRead` (:479) fills this route's path and plans a
  replay on the unserved stage
  (`web-app/app/api-documentation-replay.ts:159`), which
  answers 500 and fails the run
  (`web-app/app/generate-api-documentation.ts:965`); and
  were it to pass, :981 refuses a `NO_SAMPLE` entry for an
  endpoint with a sample. The memory suite's
  `tests/api-documentation-answers.test.ts:293-296` sends
  the same plan, so it is the red test.
- **Files:** `web-app/app/api-documentation-story.ts`
  (`planRead` :479 answers `noSampleOf` for a route with
  `stream`, before it fills a path;
  `NO_SAMPLE` :133: the route's GET endpoint `hash`, as
  `endpointsOf` :440 computes it with `roomHashOf`,
  `web-app/app/api-documentation-hash.ts:15` → Decision
  21's sentence); regenerated
  `web-app/api-documentation/*`; `API.md` (the route,
  refusals, frames, end of life); `ARCHITECTURE.md`
  (delete the KNOWN seam "Stale-until-navigation (no
  LISTEN)" :919-920); `SCHEMA.md` (item 10 :92-95);
  `AGENTS.md` ("Required env is never logged" gains the
  three: required, never defaulted, logged on purpose in
  `listening`; the `./bin/serve` paragraph: they must be
  set); `web-app/app/api-documentation-answers.ts` (a
  `streams` fact, `row.stream !== undefined`, in
  `Facts` :210: its 200 line reads `The event stream: an
  open frame, then a ring for each write it hears, with
  a heartbeat between.`; it adds 429 `Over a cap on open
  streams; Retry-After says when to try again.` and 503
  `The process cannot hear the bell now; Retry-After says
  when to try again.`; it lists no 404. An unsampled
  room has no witnessed status,
  `web-app/app/generate-api-documentation.ts:954-962`, so
  without the fact `answersFor` (:298-329) would list a
  document's 200, "The document, under its ETag." (:375),
  and an identity facet's 404 (:612, :624, :637-642), and
  no 429 or 503, with nothing red:
  `tests/api-documentation-answers.test.ts:293` skips a
  plan that is not a replay); `tests/api-documentation-tier.test.ts`
  (the sweep `continue`s on a route with `stream`,
  beside its `continue` for no tier, and still throws
  for any other plan that is not a replay: the stream's
  tier is pinned by T2.5's own stream 200 and co-member
  403).
- [ ] **Step 1: Red:** `$ONE
  tests/api-documentation-answers.test.ts` — FAILS (a 500
  from the replay); add there `'the stream's room lists
  its own answers'`: the codes of `answersFor(<the
  stream's endpoint>, undefined)` include 200, 429, and
  503 and not 404, and the 200 line is the sentence
  above — FAILS.
- [ ] **Step 2:** Answer `noSampleOf` for a `stream`
  route in `planRead`, add the entry and the fact,
  change the tier sweep, regenerate, edit the docs.
  Green: `$ONE` on every `tests/api-documentation-*.test.ts`
  PASS; `./bin/generate-api-documentation --check` exit 0.
- [ ] **Step 3: Commit** `Document the notification
  stream`; then `./bin/test api-docs` PASS.
- [ ] **Step 4: Sweep (R19).** `./bin/test` once; every
  red file this task does not name is the route's doing
  until shown otherwise: fix it here in a new commit and
  name it in the report.

### S2 — Squash and gate unit 2

- [ ] Squash (`## Squashing`), `BASE` S1a's commit,
  subject `Serve the bell as a stream`.
- [ ] `./bin/test validate`, then `./bin/test postgres`
  (Docker, 5432 free), then `./bin/test browser`
  (Chrome): each exit 0.
- [ ] Report to the operator: set the three
  `FA_NOTIFICATION_*` variables in Render (`16`, `1024`,
  `20`) before this build deploys; without them it
  refuses to boot.

---

## Unit 2a — End a session 12 hours after sign-in

Spec: `### Who keeps a watched session alive`, `## Units`
2a (R2), ruling 6.

### T2a.1 — Hold every token inside sign-in plus 12 hours

- **Unit:** 2a. **Depends on:** M2 (it adds
  `SESSION_TTL_SECONDS` to `api/token-lifetimes.ts`); it
  runs after S2 because one writer lands one unit at a
  time.
- **Commandments:** II, I. **Risks:** a path that
  slides the end; a pair born expired; Default Values.
- **Files:** `api/authentication.ts`,
  `api/token-lifetimes.ts`;
  `tests/api-authentication-token.test.ts`,
  `tests/adapters-authentication.test.ts` (:31, :104-113),
  `tests/api-token-exchange-revocation.test.ts`
  (`refreshWith` :193-207), and
  `tests/api-identity-token-revocations-self.test.ts`
  (:276-318), plus every other fixture the sweep in
  Step 1 finds; regenerated `web-app/api-documentation/*`
  (`./bin/generate-api-documentation`: with 2a applied
  the `--check` is stale).

`REFRESH_TTL_SECONDS` (`api/authentication.ts:182`)
retires; `SESSION_TTL_SECONDS = 12 * 60 * 60` joins
`api/token-lifetimes.ts` (Decision 13). `mintPair`
(:490-528) gains two required parameters after
`refreshJti` and before the optional `act?` and
`scope?`: `iat: number`, the caller's verified `now`
(today it reads the clock again at :504, after the
caller's verify and several ledger reads), and

```ts
type SessionEnd =
    | { readonly kind: 'sign-in' }   // iat + SESSION_TTL
    | { readonly kind: 'inherited'; readonly expiresAt: number };
```

It mints the refresh token to the session's end and the
access token to `min(iat + ACCESS_TTL_SECONDS, end)`,
with `expires_in = accessExp - iat`; a caller's `now` is
always before `end`, so `expires_in` is at least 1.
Callers: `grantClientCredentials` :1368 and
`grantAuthorizationCode` :1508 pass `{ kind: 'sign-in' }`
with `nowEpochSeconds()` read once; `grantRefresh` :1137
passes `now` (:1103) and `{ kind: 'inherited',
expiresAt: verified.claims.exp }`, and refuses a
presented token whose `exp - iat` exceeds
`SESSION_TTL_SECONDS` directly after `verifyAccessToken`
(:1104-1109), before `tokenRevocationReason` (:1110):
401, reason `refresh token outlives its session`.
`issueTokenPair` :566 gains the same two parameters and
`grantTokenExchange` :1258 passes its `now` (:1198) and
`{ kind: 'inherited', expiresAt: subjectV.claims.exp }`
(the presented access token, :1195-1212; the throttle
exempts this grant, `server/http-server.ts:787-789`).

R12: the exchange refuses a subject whose jti has a
token head. `tokenRevocationReason`'s two reads (:683-705)
become a private `tokenStanding(adapter, sub, iat, jti):
Promise<{ readonly revoked: string | null; readonly
headed: boolean }>`, which `tokenRevocationReason` and the
exchange's subject check both call, so no read is added.
The exchange answers a revocation first (keeping 'token
chain revoked' for `tests/api-token-exchange-revocation.test.ts`
'token-exchange rejects a revoked actor jti', :252-300,
whose access token is given a revoked head on purpose),
then a head: 401, reason `refresh token is not an
exchange subject`. Checked on the code: an access
token's jti is a fresh `generateIdentifier()` (:510)
written to no token document, so no legitimate subject
has a head.

- [ ] **Step 1: Sweep the fixtures.** Every test that
  presents a token to the refresh grant (a
  `refresh_token=` cookie) or as an exchange subject
  (`grant_type: 'token-exchange'`): `grep -rn
  "refresh_token=\|token-exchange" tests`. Each presented
  refresh token gets `ttlSeconds` of at most
  `SESSION_TTL_SECONDS`, with an `iat` inside the last
  12 hours where it must verify; each exchange subject is
  an access token. Known: `refreshWith`
  (`api-token-exchange-revocation.test.ts:193-207`, iat
  2019-01-01, ttl 10^10) → `iat` now minus 60, ttl
  `SESSION_TTL_SECONDS` (the controls at :330, :343,
  :355 keep their answers: the stamps are `nowUtc()`);
  `api-identity-token-revocations-self.test.ts:276-318`
  (a fixed 2021 `revokeAt`, ttl 10^10) → `revokeAt` now,
  `iat` now minus 60, ttl `SESSION_TTL_SECONDS`.
- [ ] **Step 2: Red tests** in
  `tests/api-authentication-token.test.ts`, beside
  'refresh grant rotates from the Cookie, not the body'
  (:545), with `setClockForTest`/`resetClock`
  (`shared/types.ts:343-355`) in `try`/`finally`,
  `initialPair` (:529), `refreshTokenFromSetCookie`:

  ```ts
  'an authorization-code sign-in ends 12 hours on'
  // refresh exp - iat === 43_200; access exp - iat === 900
  'a client-credentials sign-in ends 12 hours on'
  'a refresh at 11 hours keeps the sign-in's end'
  // new refresh exp === the sign-in's; iat later
  'an access token never outlives its session'
  // refresh at 11 h 55 m: access exp === session end,
  // expires_in === 300
  'the 11-hour successor is refused after 12 hours'
  // one chain: sign in; refresh at 11 h (successor S);
  // present S at 12 h + 1 s → 401; console-capture's
  // 'authentication failed' reason is
  // 'invalid refresh token: expired' (:1107); no head of
  // the chain reads 'revoked' (deriveIdentityTokensFor)
  'a refresh token that outlives its session is refused'
  // mintAccessToken, ttl 30 days, for a seeded live jti
  // → 401, reason 'refresh token outlives its session'
  'an exchange never outlives its presented token'
  // a clock held still; an access token with exp now +
  // 100 → exchanged access exp === that exp,
  // expires_in === 100
  'a 30-day refresh token is refused as an exchange subject'
  // sign in; mint a 30-day token for the sign-in's
  // refresh jti (it has a head) and send it as the
  // exchange's Bearer → 401, reason 'refresh token is
  // not an exchange subject'; send the sign-in's own
  // refresh token the same way → the same 401 and reason
  ```

  `tests/adapters-authentication.test.ts:104` becomes
  'postPasswordLogin issues a 12-hour refresh token'
  (:31's constant → `12 * 60 * 60`). `$ONE` each — the
  new ones FAIL.
- [ ] **Step 3: Implement;** `./bin/generate-api-documentation`.
  Green: every file Step 1 and Step 2 touched PASS;
  `./bin/generate-api-documentation --check` exit 0.
- [ ] **Step 4: Commit** `End a session 12 hours after
  sign-in`.

### S2a — Gate unit 2a

- [ ] Squash (`## Squashing`), `BASE` S2's commit,
  subject `End a session 12 hours after sign-in`.
- [ ] `./bin/test validate` exit 0.

---

## Unit 3 — Ring the page

Spec: D10-D12 as amended (R7, R8, R13, R14), rulings
4-7,
`## Tests` (the client's count; Layer 2), `## Docs`,
`## Close-out` (R11). Gates: Layer 1, `./bin/test
validate browser` (Chrome), `./bin/measure --check`
(Chrome, Docker, 5432 free).

### T3.1 — A streaming GET and its verb

- **Unit:** 3. **Depends on:** S2a.
- **Commandments:** III, I. **Risks:** Resource
  Abandonment (a refused body is read whole; an open
  body is the caller's).
- **Files:** `client/http-facade.ts` (`HttpFacade`
  :32-82; `exchange` :249-270 gains a signal;
  `exchangeOnce` :349-391; the facade object :396-446), `client/request-context.ts`
  (`RequestContext` :141-179 and its makers),
  `client/index.ts`; Create `client/notifications.ts`,
  `tests/client-notifications.test.ts`; Modify
  `tests/client-transport.test.ts`,
  `tests/adapters-shared-recovery.test.ts:609` (a whole
  `HttpFacade` literal, which needs `GETStream`).

**Interfaces — Produces:**

```ts
// client/http-facade.ts
export type HttpStream =
    | {
        readonly kind: 'open';       // 2xx: head only
        readonly message: HttpMessage<void>;
        readonly body: ReadableStream<Uint8Array>;
    }
    | {
        readonly kind: 'refused';    // any other status
        readonly message: HttpMessage<unknown>;
    }
    | {
        // a 401 whose refresh was refused: a stream's
        // is answered, never navigated (Decision 20)
        readonly kind: 'session-ended';
        readonly message: HttpMessage<unknown>;
    };
// HttpFacade gains, through exchangeOnce (one refresh,
// one reopen on 401; a refused refresh answers
// 'session-ended' and navigates nowhere, R24); the
// signal aborts the fetch, and the body after the
// head:
GETStream(
    resource: string, token: string,
    signal: AbortSignal, headerFields?: HeaderFields,
): Promise<HttpStream>;
// RequestContext gains:
GETStream(
    resource: string, signal: AbortSignal,
): Promise<HttpStream>;
// client/notifications.ts
export function getNotifications(
    ctx: RequestContext, signal: AbortSignal,
): Promise<HttpStream>;  // identities/<ctx.identity.id>/notifications
```

- [ ] **Step 1: Red tests.**
  `tests/client-notifications.test.ts` over
  `inPageClient(servedMemoryDbAdapterOver(…,
  TEST_NOTIFICATION_LIMITS))`, session token from
  `streamToken`:
  `'getNotifications resolves at the stream head'` (`open`,
  200, `text/event-stream`, first frame `OPEN_FRAME`,
  then `body.cancel()`);
  `'a refused stream keeps its message'` (limits per
  identity 1, first held: second `refused`, 429,
  `retry-after` `'20'`).
  `tests/client-transport.test.ts`:
  `'a stream refreshes once on 401 and reopens'`
  (scripted: 401, refresh 200 with
  `authentication-info`, 200 → `open`, three calls);
  `'an aborted stream open rejects'` (the scripted fetch
  honours the signal);
  `'a refused refresh answers session-ended and navigates nowhere'`
  (scripted: 401, refresh 401 → `session-ended`,
  `navigateToAuth` never called; an ordinary GET's
  refused refresh still calls it once, as today).
  `$ONE` each — FAILS.
- [ ] **Step 2: Implement.** Green — PASS.
- [ ] **Step 3: Commit** `Open the notification stream
  from the client`.

### T3.2 — The keeper rings the channels

- **Unit:** 3. **Depends on:** T3.1.
- **Commandments:** I, VIII. **Risks:** a loop without a
  bound, Swallowed Failures.
- **Files:** Create `client/notification-keeper.ts`,
  `tests/notification-keeper.test.ts`;
  `client/channels.ts` (a tab-wide `rings` channel,
  `ringSubscriptionChannels()`, which each
  `createSubscriptionChannel` subscribes),
  `client/index.ts`, `tests/channels.test.ts`.

**Interfaces — Produces:**

```ts
// client/notification-keeper.ts
export interface Bound {
    readonly signal: AbortSignal;   // aborts at the bound
    release(): void;                // clears its timer
}
export interface KeeperHands {
    // Rejects only with a failure the hand has already
    // reported: the keeper counts it and keeps no
    // reason (R25).
    open(signal: AbortSignal): Promise<HttpStream>;
    hidden(): boolean;              // document.hidden
    ring(): void;                   // ringSubscriptionChannels
    wait(ms: number, signal: AbortSignal): Promise<void>;
    bound(ms: number): Bound;
    random(): number;               // [0, 1)
    stopped(
        why: 'failed' | 'refused' | 'session-ended',
    ): void;
}
// open: a head arrived; refused: a non-2xx, or a
// session-ended; bounded: the bound fired first; failed:
// the open rejected; hidden: nothing opened (hand-over
// while hidden); stopped: the keeper has stopped or ended
export type HeadOutcome =
    | 'open' | 'refused' | 'bounded' | 'failed'
    | 'hidden' | 'stopped';
export interface NotificationKeeper {
    // Opens; resolves at the head, a refusal, or the
    // bound. 'boot' rings nothing on open; 'shown' and
    // every reopen ring once on open.
    open(cause: 'boot' | 'shown'): Promise<HeadOutcome>;
    // Opens a second stream under the hands' current
    // token, to the same bound, then closes the first;
    // no ring, unless no first stream was open at the
    // second head (R25).
    handOver(): Promise<HeadOutcome>;
    hide(): void;    // closes; abandons a wait; no count
    end(): void;     // closes and stays closed
}
export function createNotificationKeeper(
    hands: KeeperHands, headTimeoutMs: number,
): NotificationKeeper;
export const FAILED_OPENS_BEFORE_STOP = 3;
export const REOPEN_BACKOFF_MS = 1_000;
export const REOPEN_JITTER_MS = 1_000;
export const RETRY_AFTER_MAX_MS = 300_000;
export const RING_FOLD_MS = 1_000;
export const UNENDED_FRAME_MAX_LENGTH = 1_024;
```

The drain reads frames (split on the blank line) and
returns nothing: a chunk that completes one
`RING_FRAME` or more calls `ring` once, however many
(R22: past the transport a reader may find a run of
rings, and reads once for them); a `HEARTBEAT_FRAME`
resets the count. Every ring, a frame's or an open's,
goes through one fold: the first rings at once, and
one inside `RING_FOLD_MS` of it is owed and paid when
that time ends; a hide or an end drops an owed ring
(R25). A frame that passes `UNENDED_FRAME_MAX_LENGTH`
with no blank line is a failed open. A failed open is a
rejected `open()`, an open the bound aborts, a 5xx, a
429, a 401, or a stream that ends before its first
heartbeat: it counts, waits (`Retry-After` × 1000, at
most `RETRY_AFTER_MAX_MS`, +
`random() × REOPEN_JITTER_MS`, else `REOPEN_BACKOFF_MS ×
2^(count-1)` + the same jitter), and reopens; the third
calls `stopped('failed')`. A 403 or other 4xx calls
`stopped('refused')` at once, and a `session-ended`
`stopped('session-ended')` (R24). Any other end waits
`REOPEN_BACKOFF_MS` + the same jitter, in the wait a
hide abandons, and reopens once, ringing on open
(R25). Decision 17 covers a hide during a wait
and a refused hand-over. `open('shown')` after a stop
starts the count afresh.

- [ ] **Step 1: Red tests**, scripted hands (streams from
  `ReadableStream`s the test writes; `wait` resolves at
  once and records its argument; `bound` fires when the
  test says; `random` → `0.5`):

  ```ts
  'three failed opens stop and say so'
  // three 503 → opens 3; stopped ['failed'];
  // waits [1500, 2500]
  'a rejected open and a 401 are failed opens'
  'an open the bound aborts is a failed open whose reopen rings'
  'a stream that ends before a heartbeat counts'
  'a heartbeat resets the count'
  'a Retry-After sets the wait'         // [20500]
  'a 403 stops at once and says it is refused'
  'another 4xx stops at once'
  'a reopen rings once and the boot open does not'
  'a ring frame rings the channels'
  'a run of ring frames in one chunk rings once'
  // one chunk of three RING_FRAMEs → ring ×1; a frame
  // split across two chunks rings when it completes
  'hide closes without counting; shown opens and rings'
  'a hide during a wait reopens nothing'
  'shown again after a stop starts the count afresh'
  'end closes and stays closed'
  'hand-over closes the first stream after the second head'
  'a refused hand-over still closes the first and counts'
  'hand-over resolves at the bound'          // 'bounded'
  'a hand-over while hidden opens nothing'
  // hidden() true → 'hidden', opens 0; the next
  // open('shown') opens once and rings
  'a session-ended open stops at once and says the session ended'
  'a session-ended hand-over stops and says the session ended'
  'a rejected open answers failed'
  // R25, from the task's review:
  'an established stream that ends waits before it reopens'
  'a Retry-After past the cap waits the cap'
  'a burst of rings rings at once and once when the fold ends'
  'a hide drops an owed ring; shown rings once'
  'a hand-over that finds no stream open rings'
  'a stale head after a hide and a new open is dropped'
  'a failed hand-over carries the count'
  'a first stream that breaks during a hand-over counts nothing'
  ```

  In `tests/channels.test.ts`: `'a ring reaches every
  subscription channel'`. `$ONE` each — FAILS.
- [ ] **Step 2: Implement.** Green — PASS.
- [ ] **Step 3: Commit** `Keep the stream and ring the
  channels`.

### T3.3 — Pin the live page (Layer 2, red)

- **Unit:** 3. **Depends on:** T3.2.
- **Commandments:** I, V.
- **Files:** Create `tests/browser/live-updates.test.ts`
  and `web-app/app/live-updates.ts` holding only
  `export const NOTIFICATION_HEAD_TIMEOUT_MS = 5_000`,
  which the test reads for its bound (the R9 stub rule);
  T3.5 fills the file. `tests/browser/fixtures.ts`:
  `startOrigin`'s `listen` widens to
  `Pick<HttpListenOptions, 'commit' | 'apiStatusWaitMs' |
  'log'>` (its first user is this file), and
  `RequestHold` gains `answer(requestId: string, status:
  number): Promise<unknown>` (CDP `Fetch.fulfillRequest`
  with that `responseCode` and an empty body).

Two jars on one origin, as `tests/browser/two-jars.test.ts`;
writes by `handleRequest(origin.db, …)`; the origin's
`log` recorded. Hide is real: a cover page in the same
context with focus emulation off
(`tests/browser/organization-in-page-url.test.ts:272-284`).
A count of reads is per `/api/` path, excluding the
notifications path.

```ts
'a write behind a page repaints it with no navigation'
// a page on ideas/; window.__marker = 1; a write by
// handleRequest creates an idea → the page shows its
// title; window.__marker === 1 (one page: a second
// context that signs in and is never observed proves
// nothing, T3.3's review)
'a hidden tab holds no stream; shown, it repaints'
// cover B → an end record, reason 'client'; a write;
// stays(B, title count, 2_000); uncover → B repaints
'a page load reads nothing before the stream head'
// withHeldRequests (fixtures.ts:933) holds the
// notifications GET; for 2 s (under the 5 s bound) the
// origin log gains no /api/ record after the token POST;
// release; await ready
'a load reads no more with the stream than without'
// load ideas/ with every notifications GET answered 503
// by the hold (no stream), count reads; reload with the
// stream; equal per-path counts. An ideas load reads
// some collections twice today (web-app/ideas/index.ts:226,
// client/ideas.ts:150; web-app/ideas/idea-panel.ts:166,
// client/ideas.ts:169-170): equal, not once
'a held stream head lets boot go on at the bound'
// hold the notifications GET and never release; the
// page reaches ready within 5 s + 3 s
'an exchange hands over before any read under its token'
// sign in on ideas/; remove localStorage
// 'fusion-angle:active-organization-id'
// (organization-in-page-url.test.ts:27-29) and reload, so
// boot walks and exchanges (app-boot.ts:157-180): the
// second stream's request record precedes the first
// stream's end record and every read under the new token;
// per-path counts equal the same walking load with
// every notifications GET answered 503 (the walk reads
// identities/<id>/default-organization, app-boot.ts:162-167,
// which a scoped load never does)
'logout ends the stream before it signs out'
// hold the logout's token-revocations PUT; while it is
// held the origin log gains the stream's end record;
// release
'three failed opens show the toast'
// fail() each held notifications GET three times → the
// toast reads 'Live updates have stopped. Reload the
// page to resume them.'
'a signed-in design-system load opens one stream; an anonymous one opens none'
// count notifications GET records per load: 1, then 0
'a signed-in auth, landing, or not-found load opens no stream'
// signed in, load each: 0 notifications records
'a refused refresh on a public page does not navigate'
// signed in on design-system; reload under one hold
// with urlPattern '*/api/*' whose predicate takes the
// notifications GET, and a token POST only after that
// GET was taken (boot's own refresh POST,
// app-boot.ts:258-267, comes first and passes):
// answer(…, 401) the GET, then answer(…, 401) the
// refresh POST it starts; the URL stays design-system
// and the toast reads 'Live updates are not available
// to this session.'
'a refused refresh on a gated page navigates to auth with its return'
// the same on ideas/ (requiresAuth: true): the page
// navigates to auth carrying ?return= that names
// ideas, as a recovering request's refused refresh
// does (R24; web-app/app/auth-redirect.ts:60)
'a refused stream stays stopped when shown again'
// answer(…, 403) the notifications GET on ideas/:
// the refused toast shows once; cover and uncover:
// no further notifications GET and no second toast
// (R25)
```

- [ ] **Step 1: Commit** `Pin the page that hears the
  bell`; then `./bin/test browser` — the thirteen pins
  FAIL, except those that hold with no stream and so
  may pass at red: 'a load reads no more with the
  stream than without' and 'a signed-in auth, landing,
  or not-found load opens no stream' (T3.5 Step 2
  shows both able to fail; with no stream nothing
  meets the refused refresh, so the gated page's pin
  fails too); every other file PASS. On
  another red, a new fix commit.

### T3.4 — Mute the bell where a test stales a page

- **Unit:** 3. **Depends on:** T3.3.
- **Commandments:** I, VIII. **Risks:** a fixture with
  two ways to mute.
- **Files:** `tests/browser/fixtures.ts` (`Origin`,
  `startOrigin`), and each browser test the survey names;
  `AGENTS.md` if a new fixture file results.

Once pages hear the bell, tests that stale a page on
purpose break: `tests/browser/workbox-box.test.ts:451-470`,
`:636-668`, `staleTheBoxHead` :811-822 (used :844, :870);
the box re-reads on any bell
(`web-app/workbox/index.ts:207-214`). The writer's echo
adds a re-read to tests that hold or count reads
(`holdBoxReads` :824-836; `heldCount() === 0` at
`tests/browser/flow-stats.test.ts:416`,
`tests/browser/command-palette-search.test.ts:220`).

- [ ] **Step 1: Survey** (read-only, an `Explore` may
  help): every behind-the-page write, through
  `origin.db` or through a helper that takes `origin`
  (as `tests/browser/ideas.test.ts:462` does), and every
  `withHeldRequests` hold or read count in
  `tests/browser/*.test.ts`; list the tests whose
  assertion a ring or an echo would change.
- [ ] **Step 2: Choose one fixture on the evidence.** The
  candidate needs no product switch: `startOrigin`
  hands the hub a `Bell` that wraps the backend's, and
  `Origin` gains `withBellMuted<T>(body: () =>
  Promise<T>): Promise<T>`, which drops rings for the
  body. Record the choice and the list in the commit's
  task review notes.
- [ ] **Step 3:** Wrap each listed write or gesture. A
  wrap is inert until T3.5, which witnesses it.
- [ ] **Step 4: Commit** `Mute the bell where a test
  stales a page`; then `./bin/test browser` — T3.3's
  red pins still FAIL, every other file PASS. On
  another red, a new fix commit.

### T3.5 — Boot holds the stream while shown

- **Unit:** 3. **Depends on:** T3.4.
- **Commandments:** I, V. **Risks:** a stale window, a
  head that never comes.
- **Files:** `web-app/app/live-updates.ts`;
  `web-app/app/app-boot.ts` (`bootApp` :488: after
  `bootAuthGate` returns true, `await
  startLiveUpdates()` before `bootOrganizationGate`;
  `scopeBootIfCredentialed` :200: after its token is
  installed, the same; `scopeBootToActiveOrganization`
  :127-178: after each `putSessionToken(await
  postOrganizationSessionExchange(…))`, `await
  handOverLiveUpdates()`); `web-app/app/layout.ts` (:76:
  `endLiveUpdates()` before `postSessionLogout`).

**Interfaces — Produces:**

```ts
// web-app/app/live-updates.ts
export const NOTIFICATION_HEAD_TIMEOUT_MS = 5_000;
export function startLiveUpdates(): Promise<void>;
// the tab's one keeper over getClient(); binds
// document 'visibilitychange' (hidden → hide();
// visible → open('shown')); opens 'boot' when visible;
// resolves at the keeper's head outcome
export function handOverLiveUpdates(): Promise<void>;
// no keeper: returns at once, opens nothing
export function endLiveUpdates(): void;
// stopped('failed') → showToast(three-failure copy,
// 'warning'); stopped('refused') → log.error(...) and
// showToast(refused copy, 'warning');
// stopped('session-ended') → redirectToLogin() on a
// requiresAuth: true page (it carries ?return=), and
// on a public page showToast(refused copy, 'warning')
// with no navigation (Decision 20)
```

`app-boot.ts:196-199`'s comment keeps "Never bounces"
and gains that a stream's refused refresh there stops
live updates instead (R14); `live-updates.ts` ends the
session on a gated page as Decision 20 says (R24), and
opens per Decision 19.

The hands (R25): `open` logs a rejection that is not
its own abort before it rethrows; `wait` clears its
timer when its signal aborts, and a `Bound`'s
`release()` clears its timer; boot opens only when the
document is visible; `pagehide` hides as
`visibilitychange` does; `stopped('refused')` and
`stopped('session-ended')` end the keeper, so being
shown again opens nothing and toasts nothing, and
`stopped('session-ended')` ends it before
`redirectToLogin()`, so no owed ring starts a read
under an ended session. `wait` is called while
another wait is pending (the ring fold beside the
backoff), so each call owns its timer. A ring can
come up to `RING_FOLD_MS` late.

Tests that change once the bell is on (T3.4's review):
`tests/browser/ideas.test.ts`'s count of a save's reads
is re-pinned at 3 (the PUT, the save's own read, and
the echo's, Decision 11) and the test renamed to name
both reads; it is not muted.
`tests/browser/workbox-transition.test.ts:638-676` fails
every held read until Try Again shows, as
`tests/browser/flows.test.ts:330-345` does, and is not
muted: the echo's read supersedes the box's own, which
is the product's latest read winning. In
`tests/client-transport.test.ts`, `'a stream whose
exchange back is refused answers refused'`: a refresh
taken, the exchange back to the token's organization
refused (de-membership) → `refused`, 401, no token put
(T3.1's review).

- [ ] **Step 1: Implement; commit** `Hold the stream
  while the page is shown`; then `./bin/test browser` —
  every T3.3 pin and every other file PASS. A file the
  survey missed that now fails is wrapped only if it
  stales, holds, or counts on purpose; any other failure
  is a product defect, fixed in a new commit.
- [ ] **Step 2: Witness the wraps and the pins that
  passed at red.** One throwaway commit that removes one
  wrap of each kind the survey listed, rings once after
  `initPageModule` resolves where the boot open
  answered `open` (a ring at the head reads nothing: no
  channel has a subscriber yet), and opens a stream on
  every signed-in page;
  `./bin/test browser` — each of those wrapped tests,
  'a load reads no more with the stream than without',
  and 'a signed-in auth, landing, or not-found load
  opens no stream' FAIL; `git revert` the throwaway
  commit.
- [ ] **Step 3: Show the pins steady.** Run
  `tests/browser/live-updates.test.ts` alone twenty
  times; every run PASS, and any `Uncaught error`
  output is kept and reported (T3.3's review).

### T3.6 — Retire the bus

- **Unit:** 3. **Depends on:** T3.5.
- **Commandments:** III, VIII. **Risks:** two bells side
  by side.
- **Red test:** the rewritten tests wake their page by a
  write that exists today. Prove each can fail: one
  throwaway commit removing the writes, one run (`$ONE`
  for memory files, `./bin/test browser` for browser
  files), each FAILS, then `git revert`. The deletion's
  proof is the type check and the `grep` below.
- **Files:** Delete `client/broadcast-channel.ts`,
  `tests/broadcast-channel.test.ts`. Modify
  `client/channels.ts` (delete `bellSession`,
  `putBellSession`, `deleteBellSession`,
  `eventForThisTab`, `notificationMatchesSession`,
  `privateDataChannel`, `crossTabSubscribe`,
  `bindCrossTab`; `notify()` sends locally),
  `web-app/app/client.ts` (:3, :35),
  `web-app/ideas/index.ts` (:13, :71, :107:
  `subscribeOnce(subscribeIdeaChanges, init, …)`; a
  same-tab idea write wakes the empty list, accepted,
  R11), `client/index.ts`, stale comments
  `shared/notifications.ts:1-5` and
  `client/event-listener.ts:3`. Tests that post on the
  bus wake their page by a same-tab client write:
  `tests/channels.test.ts`,
  `tests/flow-stats-subscribe.test.ts`,
  `tests/ideas-empty-reinit-error.test.ts`,
  `tests/ideas-empty-subscribe.test.ts`. The twelve tests
  of deleted code at `tests/channels.test.ts:171-425` are
  deleted: they pin the tab-side session fence the
  server now holds, and their successors are T2.3's and
  T2.5's tenancy pins. Eight files only release the bus in cleanup
  (`adapters-dashboard-scoring-dedupe`,
  `adapters-invitations`, `adapters-organization-dedupe`,
  `adapters-shared-recovery`, `adapters-subscribe-silent`,
  `dashboard-objective-drill`, `members-pending-skeleton`,
  `organization-sent-invitations`): drop the release.
  Browser tests that post on the bus wake their page by
  `handleRequest(origin.db, …)`: `flows.test.ts:763`,
  `ideas.test.ts:465`, `:774`, `members-search.test.ts:178`,
  `projects.test.ts:108`, `records.test.ts:814`,
  `workbox-box.test.ts:626`. Keep
  `client/session-refresh-mutex.ts`'s BroadcastChannel
  and `tests/worker-name-prefix.ts`: the refresh lock's.
- [ ] **Step 1:** Rewrite; `$ONE` each memory file; then
  delete. `grep -rn
  "fusion-angle:data\|fusionAngleDataChannel\|bindCrossTab\|postNotificationEvent"
  client web-app tests` prints nothing.
- [ ] **Step 2: Commit** `Retire the cross-tab bus`;
  then `./bin/test browser` PASS (a red is a new fix
  commit).

### T3.7 — Docs and close-out

- **Unit:** 3. **Depends on:** T3.6.
- **Commandments:** V. **Red test:** none (prose).
- **Files:**
  - `ARCHITECTURE.md`: how change reaches a page (the
    statement rings; one LISTEN per process; the hub;
    the stream while shown; the subscription channels).
  - `AGENTS.md`: rewrite "Same-tab refresh; other
    browsers stale" (a write paints its own tab by the
    local send and every shown tab by the stream; a
    hidden tab reads once when shown).
  - `TEST-PLAN.md`: the residual `:8670-8677`,
    `:8841-8870`, `:503`; the driving notes `:196-210`,
    `:494-505` (the walk's other tab is hidden,
    `:208-210`, `:370-374`, so it repaints when shown);
    K29 `:8064-8067`; SV8b `:8794-8811`; F37a
    `:4108-4121` (its exploratory half retires to its
    Layer 1 pins); every case recording a stale second
    browser becomes a real case.
  - `TODO.md`: remove "The bell reaches the browser"
    `:190-211`; update `## Sequencing` `:4175`,
    `:4183-4186` and the entries "Two processes" `:267`,
    "Chats" `:315`, "Headless AI worker" `:388` (plus
    one sentence: the bell has no replay; the worker
    reads whole after any gap); the echo on "API
    retries, unified" `:1004`; rewrite `:1908-1927` (the
    empty ideas list wakes on a same-tab idea write); and
    file, each with the spec's oracle and ranked by the
    file's key: the half-open LISTEN; the imprecise
    bell; a shown tab reading every 15 minutes at
    `exp`; a refresh token accepted as a bearer, the
    gate's half only, since T2a.1 closes the exchange
    subject ("a refresh token presented as Bearer is
    401"; a token minted before the deploy stays usable
    that way until it expires, unless the operator
    rotates `FA_JWT_HMAC_SIGNING_KEY`, which it does too
    with any wipe: a deploy with `--postgres
    mock-data|bootstrap` erases every token head and
    keeps the key, and seeded identity ids are constants
    (`api/mock-data/members.ts`), so a pre-wipe refresh
    token is headless again and exchanges. The entry
    names what a refresh token as bearer reaches: the
    fence exemptions, `api/api.ts:655-682` (the
    identity's own `default-organization`,
    `organizations/`, `invitations/…` read, accept, and
    decline, the sign-out PUT, and after unit 2 its own
    stream), for 30 days on a pre-deploy token and 12
    hours on a later one; every organization route is
    403); the per-process cap shared by every tenant; the first deploy's measurements of ruling 8
    ("a closed tab frees its place within one
    heartbeat", with restart duration against the
    client's reopen patience).
- [ ] **Commit** `Document how a change reaches a page`.

### T3.8 — Measure the boot's round trip

- **Unit:** 3. **Depends on:** T3.7.
- **Commandments:** XII (ruling 7).
- [ ] With Chrome, Docker, and 5432 free:
  `./bin/measure --check`. Report each page's median
  `readyMs` beside its budget
  (`measurements/budgets.json`) to the operator, pass or
  fail; never rewrite a budget without a ruling.

### S3 — Squash and gate unit 3

- [ ] Squash (`## Squashing`), `BASE` S2a's commit,
  subject `Ring the page from the stream`.
- [ ] `./bin/test validate browser` exit 0.
- [ ] Then the whole-branch review (gate 3); its fixes
  are fixups (`## Squashing`).
- [ ] On the final SHA, after every fixup: `./bin/measure
  --check` again, and report its medians beside T3.8's.
- [ ] Report the branch, `bell-reaches-browser`, one
  commit per unit and green. The operator merges.

---

## Squashing

A unit's `BASE` is HEAD when its first task starts;
record it then (`git rev-parse HEAD`). No commit below
`BASE` is rewritten while the unit is open, so `BASE`
holds. The squash is `git reset --soft "$BASE"`, one
`git commit` with the unit's subject and the trailer,
then `./bin/test validate --syntax`.

Unit 3 is squashed before the whole-branch review, so
every fix that review asks for targets a unit commit:
`git commit --fixup=<that unit's commit>`, then

```bash
GIT_EDITOR=: GIT_SEQUENCE_EDITOR=: git rebase \
    --interactive --autosquash \
    --exec "$TMPDIR/bell-plan/unit-gate" \
    <the commit whose subject is `Plan the bell reaching the browser`>
```

where `unit-gate` (agent scratch, never in the tree) runs
the gate of the commit it stands on, chosen by subject:
`Serve the bell as a stream` → `./bin/test validate &&
./bin/test postgres && ./bin/test browser`; `Ring the
page from the stream` → `./bin/test validate browser`;
any other → `./bin/test validate`. A rebase changes
every later hash: re-resolve any hash by subject
(`git log --format='%h %s' <that plan commit>..HEAD`) after
it. A red `unit-gate` or a conflict stops the rebase:
`git rebase --abort`, then report to the master session
(Global Constraints); the fixup waits for a ruling. This
rewrites local hashes only; the branch is never pushed.

## Dependency graph

| Task | Depends on |
|---|---|
| T1.1 | — |
| T1.2 | T1.1 |
| T1.3 | T1.2 |
| S1 | T1.3 |
| M1 | S1 |
| M2 | M1 |
| T1a.1 | M2 |
| S1a | T1a.1 |
| T2.1 | S1a |
| T2.2 | T2.1 |
| T2.3 | T2.1, M1, M2 |
| T2.4 | T2.3 |
| T2.5 | T2.4, T1a.1 |
| T2.6 | T2.5 |
| T2.7 | T2.2, T2.4, T2.6 |
| T2.8 | T2.7 |
| T2.9 | T2.7 |
| T2.10 | T2.5, T2.8 |
| S2 | T2.9, T2.10 |
| T2a.1 | M2 (runs after S2: one unit at a time) |
| S2a | T2a.1 |
| T3.1 | S2a |
| T3.2 | T3.1 |
| T3.3 | T3.2 |
| T3.4 | T3.3 |
| T3.5 | T3.4 |
| T3.6 | T3.5 |
| T3.7 | T3.6 |
| T3.8 | T3.7 |
| S3 | T3.8 |

## Execution order

T1.1, T1.2, T1.3, S1, M1, M2, T1a.1, S1a, T2.1, T2.2, T2.3,
T2.4, T2.5, T2.6, T2.7, T2.8, T2.9, T2.10, S2, T2a.1,
S2a, T3.1, T3.2, T3.3, T3.4, T3.5, T3.6, T3.7, T3.8, S3.

The graph allows T2.2 beside T2.3 and T2.8 beside T2.9,
and T2a.1's code needs only M2; but each unit lands
whole before the next begins and one writer works at a
time, so they run in the order above. **Concurrency-safe:** a task's review (from
`git show <sha>`) beside the next task's implementation;
T3.4's survey beside T3.3's suite run; `Explore` tracing
anywhere. A fix is a write and queues behind the running
writer; a task whose input the fix changes waits.

Tasks per unit: unit 1, 3; the moves, 2; unit 1a, 1;
unit 2, 10; unit 2a, 1; unit 3, 8 (25 tasks, five
squash gates). The branch lands as unit 1, M1, M2, unit
1a, unit 2, unit 2a, unit 3.

## Dispatch

Every prompt begins `Go to Medium Church!`, names the
task id, the spec sections it lists, this plan's
`## Global Constraints`, `## Commandments and
abominations`, and `## Decisions this plan makes`, and
the files the task names.

| Task | Implements | Reviews |
|---|---|---|
| T1.1 | planner | planner |
| T1.2 | architect | planner |
| T1.3 | coder | coder |
| M1 | coder | coder |
| M2 | coder | coder |
| T1a.1 | planner | planner |
| T2.1 | architect | planner |
| T2.2 | architect | architect |
| T2.3 | architect | architect |
| T2.4 | planner | planner |
| T2.5 | architect | architect |
| T2.6 | planner | planner |
| T2.7 | planner | planner |
| T2.8 | coder | planner |
| T2.9 | planner | planner |
| T2.10 | planner | architect |
| T2a.1 | planner | architect |
| T3.1 | architect | planner |
| T3.2 | architect | architect |
| T3.3 | architect | architect |
| T3.4 | planner | architect |
| T3.5 | architect | architect |
| T3.6 | planner | planner |
| T3.7 | planner | planner |
| T3.8 | planner | — (report) |
| S1, S1a, S2, S2a, S3 | the master session | — |

M1 and M2 are never squashed; their gate is their own
step's `./bin/test validate`.

**Review gates.**

1. **Per task.** The reviewer reads the task, the spec
   sections it names, and the commit(s); checks the red
   test failed for the stated reason and now passes,
   that each test can fail, and the voice rules. Verdict:
   approve, or a numbered list. Each fix round: the
   implementer (or a `coder` for a few lines) lands a
   new commit on top; the reviewer re-reviews that diff;
   repeat until approved. A round that fails twice goes
   to an `architect`.
2. **Per unit, before its squash.** An `architect` reads
   the unit's diff (`git diff "$BASE"..HEAD`) against the
   spec's decisions for that unit and `## Review Focus`.
   Same fix cycle, then the squash and its gate.
3. **Whole branch, after S3's squash.** A fresh
   `architect` reads `git diff master...HEAD` against the
   whole spec. Same fix cycle; each fix is a fixup
   folded by `## Squashing`'s rebase, which re-runs every
   rewritten unit's gate.
