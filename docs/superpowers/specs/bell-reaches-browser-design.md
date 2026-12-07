# The bell reaches the browser

- Date: 2026-12-02
- Status: approved by the operator on 2026-12-06, and
  amended the same day after the plan's review
  (`## Amended after plan review`). No code is written. The operator ruled on 2026-12-03 and
  2026-12-05 (`## Ruled by the operator`), and no call
  stays open. Brainstormed by the master session with a
  planner subagent over three rounds, at the
  operator's direction; a fresh reader's builder check
  ran once and its findings are folded in. The master
  session read every citation below in the tree except
  those marked (planner), which the planner alone read
- Worktree: `.worktrees/bell-reaches-browser`, branch
  `bell-reaches-browser` (AGENTS.md § Worktrees)
- Base: `master` at `3cb7522b4`
- Item: TODO.md `## Critical product path` **The bell
  reaches the browser**. This spec closes it, and the
  KNOWN seam "Stale-until-navigation (no LISTEN)"
- Ships: one bell per write, named by the api and rung
  by the ledger statement; one LISTEN connection per
  process, made when a stream first asks for it; a
  stream at `GET identities/:id/notifications`, fenced
  by the token's claims; a client that holds that
  stream while its tab is shown and rings the existing
  subscription channels; the retirement of the
  cross-tab BroadcastChannel post
- Defers: the headless worker's own consumer ("Headless
  AI worker"); half-open detection; a refresh ahead of
  `exp`; a more precise bell; each filed in TODO.md by
  this unit (`## Close-out`). Replay of missed events is
  a non-goal, not a deferral: one sentence in "Headless
  AI worker" says so, and nothing is filed

## Facts this design rests on

Read in the tree at `3cb7522b4`:

1. The ledger statement rings `pg_notify('fa_events',
   src.notify)` in the statement that inserts the pair
   (`api/ledger-statement-sql.ts:227-233`). The payload
   is `eventForMessagePair` (`api/message-pair.ts:1730`):
   the organization only when the path begins
   `/organizations/<id>/`, and one identity, the
   requester.
2. Memberships and invitations are stored at the global
   path `/invitations/` under the name
   `<organization>:<identity>`
   (`api/derive-invitations.ts:26`,
   `api/invitations-domain.ts:370`). Their bell
   therefore names the requester alone: not the
   organization, not the invitee. So does a write under
   `/identities/:id/…` by an organization admin.
3. The api computes a richer event and throws it away.
   `postWriteNotification` (`api/api.ts:187-208`) names
   the fenced organization, the actor, and
   `identityTargetsFor` (`shared/notifications.ts:17`);
   two more posts are written by hand
   (`api/api.ts:1430-1449`,
   `api/invitations-domain.ts:308-318`). Every product
   construction of the adapter passes a no-op for it
   (`server/boot.ts:131-135`, `api/db-memory.ts:23-27`,
   `api/ledger-seed.ts:306-310`,
   `server/postgres-seed.ts:111-115`). `PostgresTx.notify`
   (declared `api/backend-postgres.ts:192`, implemented
   `:460-473`) has no caller under `api/` or `server/`.
   Every backend's answer carries the write's `bells`
   (`api/message-pair.ts:723`, `bellsOf` at `:1364`),
   and only tests read them (planner).
4. Where a write's pair is formed, the api holds the
   route pattern, the body, the fenced organization, and
   the actor (`formWriteMessagePair`'s input,
   `api/api.ts:1036-1048`; `organization =
   fenced.organization`, `api/api.ts:777`).
5. Today's browser bell starts in the client. A verb's
   `notify()` sends to its own tab and posts
   `eventForThisTab()` on the `fusion-angle:data`
   BroadcastChannel (`client/channels.ts:140-161`,
   `client/broadcast-channel.ts`). It is coarse: every
   subscription channel fires on any event that matches
   the tab's session (`client/channels.ts:103-138`).
6. No client verb rings on a token mint: there is no
   `notify` in `client/session-refresh.ts`,
   `session-logout.ts`, `authentication.ts`, or
   `organization-session.ts`, and nothing sends on
   `tokenChanges` (`client/identity-tokens.ts:11`)
   (planner). The api's post for a mint
   (`api/api.ts:1430-1449`) is among the dead ones. So a
   mint rings nothing in the shipped product.
7. A request carries `Authorization: Bearer` whenever
   the session holds a token
   (`client/http-facade.ts:204-205`). The access token
   lives 15 minutes (`api/authentication.ts:181`); the
   refresh token lives 30 days and rotates (`:182`).
   Every refresh token is minted with a fresh 30 days
   from now (`:504-519`, the one use of
   `REFRESH_TTL_SECONDS`), so a session has an
   inactivity lifetime and no absolute one. A browser
   `EventSource` and a browser `WebSocket` can set no
   request header.
8. No read is conditional. The client sends
   `If-None-Match: *` only on a create
   (`client/request-context.ts:106`) and the api refuses
   any other value (`api/api.ts:309-313`), so a rung
   page reads its documents in full.
9. Boot settles a token in `bootAuthGate`
   (`web-app/app/app-boot.ts:304`, `:325`), reads the
   organizations and may exchange into one in
   `bootOrganizationGate` (`:342`;
   `scopeBootToActiveOrganization`, `:127-178`), and
   only then starts the sidebar, the palette, and the
   page's init together (`:540-585`). An organization
   switch reloads the page (`:482`). A cookie refresh
   often yields a token already scoped to the persisted
   organization, and then no exchange runs (planner).
10. `npm:postgres@4.1.1`, read in the Deno cache
    (`src/index.js:346-446`): `listen` runs a client of
    its own (`max: 1`, `idle_timeout: null`,
    `max_lifetime: null`); a failed first listen throws
    and is not retried; a lost connection is re-listened
    without end, with no signal that it is down; `end()`
    awaits the listener before the pool.
11. Postgres has no LISTEN privilege, and `fa_api`
    already calls `pg_notify` in the statement. The
    fence (SCHEMA.md) is untouched.

    The request fence resolves one organization for a
    token: its verified `organization` claim, else the
    identity's default, and only while the claims still
    list it; an identity with none is refused
    (`fenceRequest`, `api/request-auth.ts:121-151`).
12. `closeServer` awaits `server.shutdown()`
    (`server/http-server.ts:878-893`), which waits on
    every open response, to `DRAIN_TIMEOUT_MS`, 10 s
    (`:60`). The request log is written when the handler
    returns (`:868-874`), which for a stream is at its
    open.
13. `/status` answers 503 when any component is down
    (`server/http-server.ts:421-424`). It asks the api
    over loopback and waits 500 ms
    (`server/api-status.ts:12`); a Postgres connection
    is given 5 s (`server/postgres-gate.ts:24`).
14. `./bin/test browser` hosts each origin in the test
    process on the memory backend (`startOrigin`,
    `tests/browser/fixtures.ts:262`), under
    `--sanitize-resources` (`bin/test-browser:95-107`),
    and its tests also write through
    `handleRequest(origin.db, …)`
    (`tests/browser/two-jars.test.ts:38`). The memory
    suite's client reaches the api through
    `inProcessFetch` (`tests/in-page-facade.ts:33`),
    which returns `handleRequest`'s own `Response`. No
    memory test runs `bootApp` (planner).

Measured on 2026-12-02:

15. Production's edge negotiates HTTP/2 (`curl` against
    `https://fusionangle.com/status`). `localhost` is
    HTTP/1.1, where a browser opens six connections to
    an origin and no more.

Read in Render's documentation, not measured:

16. Render names no idle timeout for a stream; it says
    an idle connection can close and a proxy can buffer.

Read in the tree on 2026-12-05:

17. `serve` reads its environment in `readListenEnv`
    (`server/boot.ts:64-90`): three required names and
    the optional `FA_TRUSTED_PROXY_HOPS`. A name it
    reads is also named wherever an environment allows
    or supplies it: the compiled binary's `--allow-env`
    (`bin/build:165-173`), `bin/develop`'s
    (`bin/develop:71-74`), compose's `server`
    (`compose.yaml:60-64`), the local measure's server
    (`web-app/app/measure.ts:667-673`), and
    `bin/serve`'s usage. `tests/fa-prefix.test.ts` pins
    each of those by name, and `tests/pg-boot.test.ts`
    the refusals. No script sets Render's service
    environment (a grep of `bin/deploy`,
    `bin/render-host-step`, and `bin/postgres-lib`):
    the operator sets it in Render.

Not known to this design, each owed at the first deploy
or before: the idle time after which Render's edge
closes a silent stream; whether that edge buffers or
content-codes `text/event-stream`; whether it passes a
browser's disconnect on to the origin, which is what
frees a stream's place under its cap; the memory one
open stream costs; what one more round trip does to
`readyMs`.

## Problem

A write rings a bell nobody hears. A second browser
shows the old page until its person navigates. And the
bell that is rung is the wrong one: it cannot name an
invitee, a roster, or the organization of a write on
the identity plane, while the event that can is
computed and dropped.

## Intent

A person looking at a page sees another person's write
without navigating. "Chats" needs it (a chat that does
not update is not a chat), "Headless AI worker" needs it
(the worker trusts the bell and never polls), and "Two
processes" needs every replica to hear every write.

## Goals

- One bell per write, named by the api, rung in the
  statement that lands the pair.
- A stream any bearer of an identity's token can hold,
  fenced by that token's verified claims, that says
  only "read again".
- A page that changes nothing: the ring arrives through
  the subscription channels pages already use.
- No stale window: nothing a page keeps on screen is
  read before a stream is open under the token that
  reads it, and every gap is followed by one read.
- Every handle released: the stream, the LISTEN
  connection, each timer, in the product and in all
  three test suites.

## Non-goals

- Replay. A gap is answered by one read, not by a log
  of missed events.
- Naming what changed. The bell stays coarse.
- The worker's consumer. The route serves a service
  token; "Headless AI worker" writes its reader.
- Suppressing the writer's own echo (Decision 11).
- Ending a stream at logout or revocation before `exp`
  on the server. The tenancy covenant already bounds
  that at the access TTL.
- A bell on `/status` (Decision 3).

## Anti-goals

- A second way to authenticate. No cookie-borne stream,
  no token in a URL.
- A foreign organization or identity learning anything,
  an id or a moment, from a ring.
- A retry loop without a bound, in the server or the
  page.
- A ring where nothing a person can see has changed: a
  token mint must not wake a co-member's page.
- Two bells resting side by side.

## Approaches

### Where the event comes from

- **The api names it; the statement rings it** (chosen).
  The api's event rides the row's `notify` column. One
  bell, atomic with the insert, heard by every replica.
- Derive it from the pair alone. Rejected: the fenced
  organization comes from the token and is stored
  nowhere, so a roster would never repaint when an
  organization admin edits a member's identity.
- Wire `postNotification` to an in-process hub.
  Rejected: it never crosses a process, and it leaves
  two bells.

### Transport

- **`fetch` with a streamed `text/event-stream` body and
  the ordinary bearer** (chosen). One way to
  authenticate; the server ends the stream at the
  token's `exp`, so revocation bites on the covenant's
  schedule; a service token can hold it too. It costs
  our own reconnect, which `EventSource` would have
  given.
- `EventSource` on a cookie. Rejected: a second
  authentication path, a wider KNOWN seam "XSS can use
  the refresh cookie from the page", and no use to a
  worker.
- A token in the URL. Rejected: a secret in the request
  log.
- WebSocket. Rejected: no header either, an upgrade path
  through `Deno.serve`, and nothing flows upward.

### Which tabs hold a stream

- **Each tab, while it is shown** (chosen). A hidden tab
  holds none and reads once when shown. It behaves the
  same on HTTP/1.1 and HTTP/2, and it bounds a person's
  streams by the windows they can see.
- Each tab, always. Rejected: six tabs on `localhost`
  would stall every request of the seventh.
- One leader tab relaying on the BroadcastChannel.
  Rejected: tabs hold different organizations' tokens,
  and the relay is a second bus.

### What answers a gap

- **Open, then read** (chosen). A read follows the open
  frame of a stream held under its token: at boot the
  reads wait for it; after any gap the open is followed
  by one ring.
- Ring on every open. Rejected: every page load would
  read everything twice (fact 8), after `readyMs`, where
  `./bin/measure` cannot see it.
- Replay from the ledger. Rejected as a non-goal: the
  bell says "read again", and a read is already whole.

### When LISTEN is lost

- **No loop in the server; a stream's open is the
  attempt** (chosen). A lost connection ends every open
  stream. The next open makes one LISTEN attempt, and
  opens or is refused. The page's bounded reopen is the
  only clock, as a request is for the pool.
- Re-listen a bounded number of times, then drain and
  exit. Rejected: a database outage longer than the
  bound would restart a process that today rides it out
  and reconnects on demand.
- Stay up and re-listen without end. Rejected: the
  scripture caps every retry.
- Attempt from `/status` too. Rejected: the attempt may
  take 5 s and the probe waits 500 ms (fact 13), so a
  healthy api would read as timed out.
- postgres.js's own `listen`. Rejected: its loop has no
  bound and no signal, and it never retries a first
  failure (fact 10).

### Who keeps a watched session alive

A stream that refreshes at each `exp` makes the 30-day
inactivity lifetime measure the tab, not the person
(fact 7). The draft called that acceptable; the
operator did not.

- **An absolute lifetime** (chosen, and ruled at 12
  hours). Every rotated token keeps the expiry fixed at
  sign-in, and nothing a session mints outlives it: an
  access token lives to the earlier of 15 minutes and
  the session's end, and an exchange mints nothing past
  its presented token's `exp`. This is the common answer (the IETF's
  browser-based apps draft, Okta, Auth0): use may slide
  an inactivity lifetime, attended or not, and the
  absolute one caps it. Twelve hours is far tighter
  than either vendor's documented default, 30 days for
  Auth0's rotating refresh token and no limit with a
  7-day idle expiry on Okta's default authorization
  server, and sits beside OWASP's 4 to 8 hours for an
  application an office worker uses through a day.
- The stream never refreshes. Rejected: a tab watched
  without a touch goes quiet within 15 minutes.
- An unattended refresh does not slide. Rejected, after
  the master session first called it: the mark is the
  client's own, so nobody enforces it, no vendor does
  it, and it adds a parameter of our own to the refresh
  grant.

## Decisions

1. **One bell, named by the operation.**
   `formWriteMessagePair`'s input gains a required
   event, and every row an operation lands carries it
   in `notify`; Postgres drops identical payloads
   within one transaction, so an operation of several
   rows rings once.

   | Write | Rings |
   |---|---|
   | A route's write, as `postWriteNotification` names it today | the fenced organization, the actor, and the route's `:id` on the identity plane, by `identityTargetsFor`, the one place that rule lives; a body names nobody (R20) |
   | An invitation or a membership | its organization, its identity, the actor |
   | A grant: a token, an authorization code, a refresh rotation, a rehash, and every row each lands | nobody |
   | The ledger root | nobody, as its literal does today (`api/ledger-root.ts:59`) |

   A grant rings nobody because it rings nothing today
   (fact 6), and because every page boot and every
   refresh is one: named by its claims it would wake
   every co-member's shown tab with nothing changed.
   `postNotification`, `NotificationPost`, the adapter's
   third constructor argument, `PostgresTx.notify`, the
   hand-written posts, and `eventForMessagePair` are
   deleted.
2. **The seam.** One verb subscribes a hearer to the
   process's bell and returns its release, in the shape
   of the client's `subscribe(fn): () => void`. The
   memory backend answers it itself. Postgres answers it
   from `PostgresBell`, the LISTEN connection's own face
   (Decision 3), built beside the pool rather than as a
   method of the pool's backend. Memory rings as
   production does: identical payloads of one commit fold
   to one ring, as Postgres folds one transaction's. Memory answers it by
   emitting a write's bells after `executeLedger`
   commits, so the memory suite and the browser suite
   ring as production does.
3. **The LISTEN connection.** A client of its own in
   `api/postgres-client.ts`, on a face apart from
   `SqlClient` (which is also a transaction's type):
   `max: 1`, no idle timeout, no maximum lifetime, no
   type fetch. It issues `LISTEN fa_events` itself.
   Nothing makes it until a stream asks: boot, the
   seed, and every adapter a test builds open none. A
   stream's open awaits one attempt, shared by every
   open that arrives meanwhile and bounded by the
   connection timeout, and sends its open frame only
   once the process is listening. When the connection
   closes, every open stream is ended and the next open
   attempts again. There is no timer, no count, and no
   exit. `/status` is unchanged: a bell that is down
   because nobody has asked is no fault, and a
   component that is down answers 503 (fact 13), which
   would have a health probe restart a healthy api.
   Each close and each failed attempt is logged at
   error.
4. **The route.** `GET identities/:id/notifications`
   answers `text/event-stream` with `Cache-Control:
   no-store, no-transform`: `no-transform` asks the edge
   not to transform it (RFC 9111 §5.2.2.6). `Deno.serve`
   content-codes nothing, so "never content-coded" is a
   guard the header keeps, not a change. It joins the routes
   an identity with no organization may reach
   (`api/api.ts:655-682`), so an invitee with no seat
   hears their invitation. A stream hears two things and
   no more (the operator's rule): its token's identity,
   and the one organization the request fence resolves
   for that token, which is the organization the token
   may GET (fact 11). A flat login token therefore
   hears its default organization, not every
   organization in its claims; a token the fence
   resolves no organization for hears its identity
   alone; a service token is fenced as any other. No
   bearer, or a bad, expired, or anonymous one, is the
   bearer gate's 401, which carries a `WWW-Authenticate`
   Bearer challenge on every route (RFC 9110 §15.5.2,
   RFC 6750 §3; R21 gives its values). Another
   identity's `:id` is 403. An open first
   awaits the process's bell, then judges both caps and
   enters with no wait between. A LISTEN that cannot be
   made is 503 with `Retry-After`, and holds no place, so
   an over-cap open while LISTEN is down answers 503.
   Over a cap is 429 with `Retry-After` (RFC 6585 §4).
   Each `Retry-After` is the heartbeat's seconds. An open
   after the hub is released answers 503.
5. **The frames.** An open frame first, then rings, with
   a heartbeat comment between. A ring carries no
   identifier. The stream ends at the earlier of the
   token's `exp` and its open plus the access token's
   lifetime, 15 minutes, so no bearer holds a stream
   longer than an access token lives. An open at or
   after `exp` is the gate's 401.
   Each frame is valid `text/event-stream` that a
   conforming parser dispatches, so a ring's data line
   is not empty.
6. **The hub.** One per adapter, so one per process and
   one per test origin; `handleRequest(adapter,
   request)` keeps its signature, and a transaction's
   view does not carry it. It holds the open streams,
   each with the identity and the organization the
   request fence resolved at its open, rings a stream
   when an event names either, and coalesces: a stream
   with a ring waiting takes no second, so the hub
   holds one ring for it and no queue. The transport
   takes each frame as it is enqueued, so a reader
   that reads nothing may still find a run of rings
   and reads once for them (R22). A payload that
   does not parse is our own producer's bug: it is
   dropped and logged at error with its length, and
   rings nobody. A `full` event rings every stream; a
   test pins that no product event reaches the
   8000-byte bound that produces one, which Decision 1
   makes true: an event names one organization and a
   few identities.
7. **Limits.** A cap on open streams per identity and
   one per process, and the heartbeat's interval, are
   three required environment variables of the `serve`
   verb (Ruled by the operator, 8 and 9):

   | Variable | Sets | Ruled value |
   |---|---|---|
   | `FA_NOTIFICATION_STREAMS_PER_IDENTITY` | open streams one identity may hold in the process | 16 |
   | `FA_NOTIFICATION_STREAMS_PER_PROCESS` | open streams the process holds in all | 1024 |
   | `FA_NOTIFICATION_HEARTBEAT_SECONDS` | seconds between writes to a silent stream | 20 |

   `readListenEnv` reads them beside `FA_PORT` (fact
   17). None has a default: an absent one refuses boot
   with `missing required env`, as `FA_PORT` does. Each
   is an integer of at least one; the per-identity cap
   may not exceed the per-process one, and the
   heartbeat is shorter than the access TTL, since a
   stream that never reaches a heartbeat counts as a
   failed open (Decision 10). A value outside that
   refuses boot with a message naming the variable.
   None is a secret: the `listening` record names all
   three beside `gitSha`, which is how the operator
   sees what an environment supplied. The source holds
   no number, and none varies by organization or
   identity. The values reach the hub as arguments when
   its adapter is built, so a test names its own and
   pins a cap of two with three streams. A new number
   is an environment change and a restart, with no
   commit. Nothing
   counts them: the hub's own collection of open
   streams, keyed by identity, is the record, and a cap
   reads its size. A stream enters when its open is
   accepted and leaves in one place, the response
   body's cancel, which runs when the client goes away
   and which the server calls at `exp`, at drain, and
   when LISTEN closes. A peer that vanished without a
   word is found by the next heartbeat's write. The
   record is the process's own: two replicas each hold
   a cap, and a restart holds nothing, as its streams
   died with it.
8. **Drain.** Streams end, then HTTP closes, then the
   LISTEN connection, then the pool: in `boot`'s close
   and in `startOrigin`'s, so no close waits out
   `DRAIN_TIMEOUT_MS`.
9. **The log.** A stream writes the request record every
   request writes, at its open, and a second record at
   its end with its duration and why it ended.
10. **The client.** `HttpFacade` gains a streaming GET
    that resolves at the response head; a verb,
    `getNotifications(ctx)`, returns a value that keeps
    that message; a process in `client/` drains the
    rings into the subscription channels and never
    returns to its caller. The local `send()` on a
    tab's own write stays: a tab paints its own write
    whether or not a stream is up. A page with no
    signed-in session opens no stream.

    | Event | The stream |
    |---|---|
    | Boot, once a signed-in session's token is settled, on every `requiresAuth: true` page and on `api-documentation` and `design-system`; `auth`, `landing`, and `not-found` open none | opens; nothing is read before its response head, open or refused, to the keeper's bound of 5 s (Ruled by the operator, 7) |
    | Boot exchanges into an organization | a second stream opens under the new token; the first read under that token waits for its head, to the same bound; then the first stream closes; no ring |
    | Hidden | closes |
    | Shown | opens, then rings |
    | The stream ends, for any reason | one reopen; an open rings |
    | 401 | one refresh through the existing mutex, then one reopen; a refused refresh ends the session as it does for any request (Ruled by the operator, 6): the transport answers it to the keeper and navigates nowhere, and the page navigates to sign-in carrying its return target, as a recovering request does (R24); except on a `requiresAuth: false` page, which never navigates: there the keeper stops and shows the toast, as for a 403 |
    | Logout | closes and stays closed |

    The client counts consecutive failed opens: a
    network error, a 5xx, a 429, a 401 straight after a
    refresh, and a stream that ends before its first
    heartbeat. A stream that reaches a heartbeat resets
    the count. A 403, or any other 4xx, stops at once,
    logs an error, and says in its toast that live
    updates are not available to this session; a reload
    does not resume them. The wait is the server's
    `Retry-After` plus jitter where there is one, else
    backoff with jitter: 1 s doubled per consecutive
    failure, plus up to 1 s. An open the keeper's 5 s
    bound aborts is a failed open. After three it stops
    and says so, in one toast that says live updates
    have stopped and names reload; being shown again
    starts afresh.

    A stream that reached a heartbeat and then ends
    reopens after one backoff with jitter (1 s, plus
    up to 1 s), not at once. A `Retry-After` longer
    than 5 minutes waits 5 minutes. The keeper rings
    at once, then at most once a second while rings
    keep arriving: a ring inside that second is owed,
    and paid when it ends. A hand-over that finds no
    stream open at its second head rings, as the
    reopen it replaces would have. A stop for a 403,
    another 4xx, or a session's end is final for the
    page (R25).
11. **The echo.** The writer's tab hears its own write
    twice, once locally and once from the stream. It is
    accepted, and added to TODO.md's mid-gesture entry.
12. **The bus retires.** The cross-tab BroadcastChannel
    post, `client/broadcast-channel.ts`, and
    `eventForThisTab`, `bindCrossTab`, and
    `privateDataChannel` in `client/channels.ts` are
    deleted as the last unit, and the tests that woke a
    page by posting on the bus wake it by a write.

## Tests

Layer 1, memory, through `handleRequest` and
`inProcessFetch`:

- Each row of Decision 1's table, by literal targets: a
  write rings a co-member's open stream; an invitation
  rings the invitee, who has no seat; an organization
  admin's edit of a member's identity rings that
  organization; a sign-in, a refresh, and an exchange
  ring no stream.
- A foreign organization's write rings nothing. A flat
  token hears its default organization and no other of
  its claims; an identity with no organization hears
  its identity alone.
- Each refusal of Decision 4 answers its status. A
  client that goes away frees its place under the cap,
  over real HTTP as well as in process. Each cap is
  pinned at a number the test hands the hub.
- Boot refuses each of Decision 7's three variables
  when absent, when no integer of at least one, when
  the per-identity cap exceeds the per-process one, and
  when the heartbeat is not shorter than the access
  TTL; the `listening` record names all three; and
  `tests/fa-prefix.test.ts` names each wherever fact 17
  says an environment allows or supplies it.
- A ring carries no identifier. Two writes before a
  read deliver one ring, and a ring after the first is
  read arrives.
- The stream ends at `exp`, and a far-`exp` bearer's
  stream ends one access lifetime after it opens.
  Releasing the hub ends every stream, and an open after
  it answers 503.
- An open awaits the bell before the caps: two refused
  opens hold no place, and ten concurrent opens of one
  identity under a cap of two answer two 200 and eight
  429.
- A body's `identity_id` names no bell (R20): a
  credential PUT whose body names a member of another
  organization, and a 9000-byte one on
  `identities/:id/tokens/:jti/rotation`, each ring the
  fenced organization, the route's identity, and the
  actor, never the identity the body names and never
  `full`.
- Every 401 of the bearer gate carries a Bearer
  challenge: `Bearer realm="api"` where the request
  held no bearer, and `Bearer realm="api",
  error="invalid_token"` where it held one (R21).
- A session ends at sign-in plus 12 hours: a rotation
  keeps the expiry; a presented refresh token that
  outlives its session is refused; an access token and
  an exchange never outlive it; a refresh token, live or
  spent, is refused as an exchange subject (R12, R23).
- Building an adapter opens no LISTEN and starts no
  timer.
- The client's count: three failed opens stop it; a
  stream that ends before a heartbeat counts; one that
  reaches a heartbeat resets it.

`./bin/test postgres`:

- A write on one pool rings a stream served from
  another, which stands for a second process.
- With the LISTEN backend terminated, every open stream
  ends, and the next open listens again and opens.
- With LISTEN refused, an open answers 503 with
  `Retry-After`, and ten opens at once make one
  attempt.
- `boot`'s close, with a stream open, resolves well
  inside `DRAIN_TIMEOUT_MS`, and the reader sees the
  stream end cleanly.

Layer 2, `./bin/test browser`, two contexts on one
origin:

- A write in one repaints the other with no
  navigation.
- A hidden tab holds no stream; shown, it repaints.
- A page load reads nothing before the stream's
  response head, and reads no more with the stream than
  without it.
- A held stream head lets boot go on at the keeper's
  bound; an exchange hands over to a second stream
  before any read under its token; logout ends the
  stream; three failed opens show the toast.
- A signed-in `design-system` load opens one stream and
  an anonymous one opens none; `auth`, `landing`, and
  `not-found` signed in open none; a refused refresh on
  a public page does not navigate, and on a gated page
  lands on sign-in carrying the page as its return
  target (R24).
- A multi-row write rings a memory stream once.
- A test that stales a page on purpose mutes the bell
  for that body.

`tests/advisory-lock.test.ts:122` ('postgres notify is
issued; server never LISTENs') is a source grep for the
seam this closes. It is deleted for the pins above.
Every suite releases its streams before its origin
closes, so neither sanitizer sees one.

## Units

Five, each one commit, green at Layer 1 before the next
begins, with two move commits of their own between unit
1 and unit 1a: `unauthorizedBearerResponse` moves
unchanged to `api/bearer-challenge.ts`, and
`ACCESS_TTL_SECONDS` to `api/token-lifetimes.ts`, so the
hub can use both without an import cycle. A move is
never folded into a unit's squash. The branch lands as
unit 1, the two moves, unit 1a, unit 2, unit 2a, unit 3.
The session's lifetime is numbered 2a and the bearer
challenge 1a, so that every "unit 3" in this document
stands:

1. **One bell, named by the operation.** Server only.
   Decision 1.
1a. **Challenge every bearer refusal.** The bearer
   gate's 401 carries a `WWW-Authenticate` Bearer
   challenge (R21) on every route. Its own commit,
   before unit 2, which depends on
   it; it closes the resource-server half of TODO.md's
   "A 401 omits `WWW-Authenticate`".
2. **Serve the stream.** Decisions 2 to 9, the route in
   `routes[]` with a sample that ends or none, and the
   seam's removal from ARCHITECTURE.md. It is the first
   build that reads Decision 7's three variables, so
   every supplier of fact 17 names them in this unit,
   and the operator sets them in Render before this
   unit's build is deployed: one deployed without them
   refuses to boot.
3. **Ring the page.** Decisions 10 to 12, the Layer 2
   pins, a `./bin/measure` run against the budgets, and
   the close-out. It waits on unit 2a.

**2a. End a session 12 hours after sign-in.** Every
refresh token of a chain expires 12 hours after the
chain's sign-in, and a rotation never moves it: a
rotation inherits the presented token's verified `exp`.
A presented refresh token whose `exp - iat` exceeds 12
hours is refused, so a session open at deploy signs in
once. An access token lives to the earlier of 15
minutes and the session's end, `expires_in` to match,
and an exchange mints its access token with the
presented token's `exp`, never later. The exchange
refuses a subject whose jti has a token head, which only
a refresh token has: without that, a refresh token
minted before the deploy, sent as the exchange's bearer,
would yield organization-scoped access until its 30
days ran out. Nothing outlives sign-in plus 12 hours. Oracle: a refresh at 11 hours
answers a refresh token that expires at 12; the 11-hour
successor presented after 12 is refused as expired,
with no revocation landed, and the person signs in
again. The 30-day inactivity lifetime retires, since it
can no longer bite first. The number is a named
constant, as the access TTL is: the operator asked for
environment variables for Decision 7's three alone. It rides this branch as
its own commit, having no spec of its own, and depends
on neither unit 1 nor unit 2. Those three calls are the
master session's.

## Docs

- ARCHITECTURE.md: remove KNOWN seam
  "Stale-until-navigation (no LISTEN)"; say how change
  reaches a page.
- TODO.md: narrow "A 401 omits `WWW-Authenticate`"
  (`:1455`) to the token endpoint's refusals, which unit
  1a does not change.
- AGENTS.md: rewrite "Same-tab refresh; other browsers
  stale"; add Decision 7's three variables to "Required
  env is never logged", as required, never defaulted,
  and logged on purpose; and to the paragraph on what
  `./bin/serve` needs already set.
- `bin/serve`'s usage: the three variables.
- SCHEMA.md: `:95` and wherever it describes the bell.
- API.md and the generated API documentation: the
  route.
- TEST-PLAN.md: `:8670-8677`, `:8841-8870`, the
  driving notes `:196-210` and `:494-505` (the walk's
  other tab is hidden, `:208-210`, `:370-374`, so it
  repaints when shown), K29 `:8064-8067`, SV8b
  `:8794-8811`, F37a `:4108-4121` (its exploratory half
  retires to its Layer 1 pins), and every case that
  records a stale second browser, which become real
  cases.

## Close-out

Remove the TODO.md entry; update `## Sequencing` and the
entries that cite it ("Two processes", "Chats",
"Headless AI worker"). File, each with its oracle:

- A LISTEN connection that is half open is not seen
  until TCP keepalive. Oracle: disconnecting the
  Postgres container's network ends every stream within
  a named time.
- The bell is imprecise. A write on the identity plane
  rings the actor's organization, not every
  organization the identity sits in, and rings it even
  where no organization's page shows the change (a
  logout); the identity-tokens page does not hear a
  mint. Oracle: an identity seated in two organizations
  edits its own identity, and a shown page of each
  organization repaints; a logout repaints no
  organization page.
- A refresh token is accepted as a bearer (it predates
  this unit; unit 2a closes the exchange-subject half).
  Oracle: a refresh token presented as Bearer is 401. A
  refresh token minted before the deploy stays usable
  that way until it expires, unless the operator rotates
  `FA_JWT_HMAC_SIGNING_KEY`.
- The exchange bounds no subject's span. R12 refuses a
  subject by its token head, and a wipe erases every
  head and keeps the key, so a refresh token minted
  before a wipe is headless and exchanges until its own
  `exp`: 30 days for one minted before unit 2a deploys,
  12 hours after. Rotating `FA_JWT_HMAC_SIGNING_KEY` with
  the wipe ends it. Oracle: an exchange subject whose
  `exp - iat` exceeds the access lifetime is refused,
  with no ledger read.
- The token endpoint's older refusals pass their reason
  through as `error` (`wireGrantError`,
  `api/authentication.ts`: `invalid refresh token:
  expired`, `token chain revoked`), where RFC 6749 §5.2
  and RFC 8693 §2.2.2 name registered codes. Oracle:
  every refusal of `POST authentication/token` carries a
  registered `error` code and its reason in the log
  alone.
- A credential's stored `identity_id` is tied to no
  path (`api/routes.ts:3909-3916`; R20 keeps it from
  the bell). Oracle: a credential PUT whose body's
  `identity_id` is not its path's answers 400, as a
  token's and a provider's do.
- The bearer gate matches the scheme `Bearer` by case
  (`api/request-auth.ts:63`), where RFC 9110 §11.1
  makes it case-insensitive. Oracle: `Authorization:
  bearer <a good token>` is answered as `Bearer` is.
- The per-process cap is shared by every tenant. Oracle:
  one organization's streams at the cap leave another
  organization's open answered 200.
- The first deploy measures ruling 8's numbers: that a
  closed tab frees its place within one heartbeat, and
  how long a restart takes against the client's reopen
  patience (three failed opens). Oracle: a closed tab
  frees its place within one heartbeat on Render.
- The drain timer does not bound a slow close
  (`closeServer`, `server/http-server.ts:927-937`; on
  master before this work). Its `abort()` after
  `shutdown()` has begun throws an uncaught
  `BadResource` from Deno's listener, so a drain longer
  than `DRAIN_TIMEOUT_MS` ends the process with exit 1
  and the pool is never ended. A stream still waiting on
  a LISTEN attempt at SIGTERM is one more way to hold a
  drain. Oracle: with a handler that never returns and a
  small `drainMs`, `close()` resolves, the process
  lives, and the pool is ended.
- The page never notices a stream that goes silent
  without ending. The heartbeat tells the client only
  that its stream is established (ruling 8), so a
  half-open connection, or an edge that buffers the
  body, leaves a shown tab stale with no toast until
  it is hidden and shown or navigated. The client does
  not know the heartbeat's interval. Oracle: a stream
  whose head arrived and that then delivers no frame
  for a named multiple of the interval is ended by the
  keeper and reopened.
- A subscriber guards no read in flight. A ring starts
  a read in every subscriber whatever is already in
  flight, so two rings a fold apart can overlap and
  the last answer to land paints last. Oracle: a ring
  that arrives while a subscriber's read is in flight
  starts no second read beside it; one read follows
  the first.
- A page that subscribes after its first read loses a
  ring that lands in between. `web-app/members/index.ts`
  (after `getMembers` and the profile round trip),
  `web-app/records/index.ts` (after `getRecords`), and
  `web-app/ideas/index.ts` (in `onIdeasLoaded`) subscribe
  inside `loadInto`'s `onData`; a write that commits
  after the read was answered and rings before the
  subscription reaches no subscriber, and the page stays
  stale until the next ring. The bus had the same gap
  for another same-origin tab; every writer in the
  organization now opens it. The workbox subscribes
  before its read (`web-app/workbox/index.ts:207-214`).
  The fix wants the in-flight guard above with it, or
  the load and the ring's read race. Oracle: hold the
  members roster GET at the response stage, make an
  unmuted write by another member that rings, release
  the response that predates it: the newcomer paints
  within a named time (R26).
- A shown tab reads once every 15 minutes, at `exp`.
  Oracle: an idle shown tab issues no read across an
  `exp`.
- The writer's echo, on "API retries, unified"
  (`TODO.md:1004`).
- Rewrite `TODO.md:1908-1927`: the empty ideas list now
  wakes on a same-tab idea write, which is accepted; the
  entry's trigger is that write after the ideas
  document is gone.
- "Headless AI worker" gains one sentence: the bell
  says "read again" and has no replay; the worker reads
  whole after any gap.

## Left to the builder

- Every name not fixed above, in this codebase's idiom.
- Each place a row's `notify` is computed, and how the
  operation's one event reaches it: the planner traced
  five callers of `formWriteMessagePair`, the sibling
  rows, and the grant formers at
  `api/authentication.ts:592`, `:915`, `:1025`,
  `:1786`, and `:1818` (re-read by the plan).
- The memory backend's emit point, and the release that
  keeps `--sanitize-ops` and `--sanitize-resources`
  quiet.
- The frames' exact bytes, within Decision 5.
- The API documentation generator's handling of a
  response that does not end.
- Whether TODO.md already holds an entry for client
  requests without a timeout, before filing one. (It
  does: "API retries, unified", `TODO.md:929`.)

## Ruled by the operator

On 2026-12-03:

1. The bus retires in this spec (Decision 12). The
   TODO's own sentence delivers into "the existing
   `fusion-angle:data` refresh"; the operator took the
   retirement over that reading.
2. The server never retries LISTEN on its own, and the
   bell is not on `/status` (Decision 3).
3. A stream rings only for its token's identity and its
   token's organization, and for the organization only
   where the token may GET it (Decision 4). The draft
   had a flat token hear every organization in its
   claims; it now hears the one the fence resolves.
4. A hidden tab holds no stream and reads when shown
   (Decision 10).
5. A stream gone for good is told in one toast
   (Decision 10).

On 2026-12-05:

6. A session ends 12 hours after sign-in, whatever its
   use: the absolute lifetime of `### Who keeps a
   watched session alive`. It lands as unit 2a, before
   unit 3, where the stream begins to refresh
   (`## Units`).
7. The stream's round trip at boot is serial: the
   organization gate's reads wait for the stream's
   response head, and nothing else does. Leaving with
   the gate's reads instead would cost no wait and one
   more read per load, the sidebar reading the
   organizations again; the operator took the master
   session's call for serial, and unit 3's
   `./bin/measure` shows whether it is felt.

8. **The caps' numbers.** How they are kept is Decision
   7. Each number is provisional until the first deploy
   measures it.
   - Per identity: how many streams one identity may
     hold in one process, so that one account, a stolen
     token, or a client stuck reopening cannot take the
     process's whole share. It counts that identity's
     shown tabs across every browser. At the cap the
     next open is refused with 429; no stream is
     evicted, so two tabs cannot evict each other in
     turn.
   - Per process: how many streams a process holds in
     all, so that streams cannot starve ordinary
     requests of sockets and memory.
   - The heartbeat is no cap: it is how often a silent
     stream is written to, which keeps the edge from
     closing it, finds a peer that has gone, and tells
     the client its stream is established.

   One hazard decides the first number. Every
   navigation closes a stream and opens another, and a
   closed tab's place is freed only when the origin
   learns of it: at once if Render's edge passes the
   disconnect on, at the next heartbeat's failed write
   if the edge closes the connection, and not before
   `exp` if the edge does neither. A cap near the
   number of windows a person shows would then refuse
   a person who merely clicks through pages. Ruled:
   sixteen per identity, not the draft's eight; 1024
   per process, the operator's number, ruled at 256 and
   raised the same day; a 20 s heartbeat; and the first
   deploy measures that a closed tab frees its place
   within one heartbeat, before the numbers are called
   settled.

   "Per process" is per hub, and a hub belongs to an
   adapter (Decision 6). In production that is the one
   process that runs the `serve` verb and answers HTTP;
   under "Two processes" each replica holds its own
   1024. The `seed` and `wipe` verbs answer no HTTP,
   hold no stream, never LISTEN, and read none of the
   three variables. Postgres is not bound by it: a
   serving process holds one LISTEN connection however
   many streams it serves. A test process that hosts
   several origins holds a hub, and a cap, for each.
9. The three numbers are set by environment variables,
   not in the source (Decision 7). The operator ruled
   the mechanism; the names, that each is required with
   no default, the bounds boot enforces, and that the
   `listening` record names them are the master
   session's calls. Compose names them as literals in
   its `server` service alone, so a seed or a wipe run
   on its own needs none of them.

## Amended after plan review

On 2026-12-06, after three rounds of reviews of the
plan, the master session ruled and this spec moved:

- R1 (Decision 5, `## Tests`): a stream ends at the
  earlier of its token's `exp` and open plus the access
  lifetime, so a far-`exp` bearer cannot hold one past
  15 minutes; an open at or after `exp` is the gate's
  401.
- R2 (`### Who keeps a watched session alive`, unit
  2a): strict. A rotation inherits the presented
  refresh token's `exp`; a presented token whose
  `exp - iat` exceeds 12 hours is refused; an access
  token lives to the earlier of 15 minutes and the
  session's end; an exchange mints nothing past its
  presented token's `exp`. The draft left the chain
  root's time to be traced; the inherited `exp` needs
  no ledger read.
- R3 (Decision 1): a body's `identity_id` reaches the
  event only from the route's validated success body,
  and only as an identifier, so no client can push a
  payload past the 8000-byte bound to ring `full`.
- R4 (Decision 4, `## Tests`): an open awaits the bell,
  then judges both caps and enters with no wait
  between; a 503 holds no place; an open after release
  answers 503.
- R5 (Decision 4, `## Units` 1a, `## Docs`): the bearer
  gate's 401 carries `WWW-Authenticate: Bearer` on every
  route, as a commit of its own. The draft's "anonymous
  … is 403" is withdrawn: the gate answers 401 to an
  anonymous bearer before any route runs
  (`api/request-auth.ts:72-74`).
- R6 (Decision 4): `Cache-Control: no-store,
  no-transform`, justified by the edge (RFC 9111
  §5.2.2.6); `Deno.serve` content-codes nothing
  (measured by a reviewer).
- R7 (Decisions 2, 3, 10; fact 17): Postgres's bell is
  `PostgresBell`, apart from `PostgresBackend`, whose 47
  constructions include 16 fakes with no URL;
  `bin/develop` exports the three values beside
  `FA_PORT`, since granting them alone would leave its
  server unable to boot; the head bound is 5 s; backoff
  is 1 s doubled plus up to 1 s; the echo goes to "API
  retries, unified"; a 403 says live updates are not
  available to this session and logs an error.
- R8 (Decision 10): a signed-in session opens a stream
  on every page, the two public sidebar pages
  (`api-documentation`, `design-system`) included.
- R11 (`## Close-out`, the `Defers` line): three more
  TODO entries; replay is a non-goal named in "Headless
  AI worker", not a deferral; F37a's exploratory half
  retires; `TODO.md:1908-1927` is rewritten.
- R12 (unit 2a, `## Close-out`): the organization
  exchange refuses a subject whose jti has a token head,
  read where `tokenRevocationReason` already reads it
  (`api/authentication.ts:700`); no legitimate subject
  has one. The bearer half of the refresh-token entry
  stays filed.
- R13 (Decision 10, narrowing R8): a stream opens on
  every `requiresAuth: true` page and on
  `api-documentation` and `design-system` when signed
  in; `auth`, `landing`, and `not-found` open none.
- R14 (Decision 10): on a `requiresAuth: false` page a
  stream's refused refresh never navigates, keeping
  `web-app/app/app-boot.ts:196-199`'s "never bounces";
  the keeper stops and shows the toast.
- R15 (Decision 1): `identityTargetsFor` is the one
  place the identifier rule lives; the route's event
  takes it from there.
- R16 (Decision 2): memory folds identical payloads per
  commit, as Postgres does per transaction.
- `## Tests` Layer 2: "reads each document once" was
  false before any stream (an ideas load reads some
  collections twice); the bullet now says a load reads
  no more with the stream than without.
- R18 (`## Units`): a move is never folded by a
  squash, so the two moves the hub needs land as commits
  of their own between unit 1 and unit 1a.
- R20 (Decision 1, `## Tests`, `## Close-out`; from unit
  1's review, superseding R3 and narrowing R15): a
  body's `identity_id` reaches no event. A credential
  PUT keeps its body's own `identity_id`, tied to no
  path (`api/routes.ts:3909-3916`), so an organization
  admin could ring a member of another organization at
  will. Every other route that keeps one is on the
  identity plane, where the path names that identity,
  or is a membership or an invitation, which names its
  own event. `identityTargetsFor` reads the route's
  `:id` alone.
- R21 (Decision 4, `## Tests`, `## Units` 1a; from unit
  1a's review, giving R5 its values): a Bearer
  challenge always carries an auth-param, since RFC
  6750 §3 says the scheme "MUST be followed by one or
  more auth-param values" and the draft's bare
  `Bearer` broke it. A request that held no bearer is
  answered `Bearer realm="api"`, with no error (RFC
  6750 §3.1); a bearer refused is answered
  `Bearer realm="api", error="invalid_token"`, and
  nothing more. One protection space, one realm.
- R22 (Decision 6; from unit 2's review): "a slow
  reader holds one ring and no queue" was true of the
  hub and false of a client. The hub keeps two flags a
  stream and no queue, but the server's body writer
  takes each frame as it is enqueued: a client that
  read nothing while 2000 rings arrived a turn apart
  then received 2000, and 2000 in one turn arrived as
  2. Memory is bounded a stream by the transport's
  buffer. The page's reader reads once for a run of
  rings: once a chunk, and at most once a second
  across chunks (R25).
- R23 (`## Tests`, `## Close-out`; from unit 2a's
  review): the two refusals unit 2a adds answer a
  registered code and keep their reason in the log. A
  refresh token that outlives its session answers
  `invalid_grant` (RFC 6749 §5.2); a refresh token as
  an exchange subject answers `invalid_request`, since
  RFC 8693 §2.2.2 says a subject token unacceptable for
  any reason "MUST" answer that code. Neither body is
  an oracle: each tells a holder what the token's own
  claims already say. The pin on the exchange subject
  is Layer 1, where `## Tests` listed it under Layer 2
  by a slip: the refusal is the token endpoint's and
  paints nothing.
- R24 (Decision 10, `## Tests`; from T3.1's review): the
  transport never navigates for a stream. A refused
  refresh is answered to the keeper as `session-ended`,
  the keeper stops and says so, and the page ends the
  session through `redirectToLogin()`
  (`web-app/app/auth-redirect.ts:60`), which carries
  the page as `?return=` and does nothing on a public
  page, so R14 holds by that guard. The facade's own
  `navigateToAuth()` carries no return target, and an
  ordinary request keeps one only because
  `withAuthRecovery` runs after it; a stream's 401
  never throws, so it passes that recovery by. A
  session ends 12 hours after sign-in (R2), and an
  idle tab's reopen is usually the first request to
  meet that end: without this the person loses the
  page they were on. `GETStream` takes no choice.
- R25 (Decision 10; from T3.2's review): six rules the
  keeper needed before every tab runs it.
  - A stream that reached a heartbeat and ends reopens
    after `REOPEN_BACKOFF_MS` plus jitter, not at
    once. The count does not bound that cycle, since a
    heartbeat resets it, so the wait does: without it
    a peer that beats and ends drew 201 opens in 200
    turns, and a lost bell reopens every shown tab in
    one instant.
  - `Retry-After` is capped at `RETRY_AFTER_MAX_MS`, 5
    minutes. The number comes from outside: 86 400
    held a shown tab a day with no stream and no
    toast. The product's own is the heartbeat's
    seconds, which boot keeps under the access
    lifetime.
  - The keeper rings at once, then at most once per
    `RING_FOLD_MS`, 1 s, while rings keep arriving; a
    ring inside the fold is owed and paid as it ends.
    A chunk's fold (R22) holds only what the transport
    joined: ten chunks in one turn rang ten times, and
    each ring starts a read in every subscriber, at
    the organization's write rate.
  - A hand-over whose first stream is not open at the
    second head rings: it is the reopen that gap was
    owed. "No ring" in Decision 10's table is the
    hand-over that finds its first stream open.
  - `open` rejects only with a failure its hand has
    reported; the keeper counts it and keeps no
    reason. Without that a defect in the transport
    reads as an outage: three quiet tries and a toast.
  - A stop for a 403, another 4xx, or a session's end
    is final for the page: the page ends its keeper,
    where being shown again would open and toast
    again.

  The keeper also bounds a frame that never ends at
  `UNENDED_FRAME_MAX_LENGTH`, 1 024 characters, past
  which the stream is a failed open. A `Retry-After`
  that is an HTTP date backs off as if there were
  none: the keeper has no clock to read it by. A
  silent stream and an unguarded read are filed under
  `## Close-out`.
- R26 (Decision 10, `## Close-out`; from T3.5's
  review): a ring repaints in place. A subscriber that
  answers a ring by painting its loading state first
  undoes what the page set on arrival from its URL: the
  records panel scrolls a deep-linked row into view
  once (`web-app/records/record-panel.ts:141-158`), and
  every ring re-ran `load`, whose skeleton collapsed
  the panel. The bus did the same for the person's own
  tabs; any writer in the organization now does it
  within seconds. The records panel, the open flow's
  panel (`web-app/flows/index.ts:147`), and the flow
  stats panel (`web-app/flows/stats.ts:134`) re-read in
  place on a ring, as `reloadIdea` and the workbox's
  `#refresh` do, and the stats panel keeps its selected
  path and pinned node while they still name something,
  and its camera when Auto Fit is off.
  A first load, and a page whose empty state re-inits,
  keep their loading state. A page that subscribes after its first
  read is filed under `## Close-out`, with the
  in-flight guard it needs.
- Citations corrected: fact 3 (`api/api.ts:1430-1449`,
  `api/db-memory.ts:23-27`, `api/ledger-seed.ts:306-310`,
  `server/postgres-seed.ts:111-115`,
  `api/backend-postgres.ts:460-473`), fact 4
  (`api/api.ts:777`), fact 6 (`api/api.ts:1430-1449`),
  and the grant formers under `## Left to the builder`
  (`api/authentication.ts:592`, `:915`, `:1025`).

## Open for the operator

Nothing. Every call above is ruled.
