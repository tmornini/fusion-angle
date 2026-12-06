# A person's first sign-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** A person an organization admin invites, or a
person who forgot a password, receives a mail whose link
sets a password (and, for an invitee, a name) and signs
them in. One primitive serves both: a single-use, expiring
ticket named by the sha256 of its token, redeemed at
`POST authentication/authorize` by the method
`set-password`.

**Architecture:** Three stages, each squashed to one
feature commit that is Layer-1 green on its own. Stage 0
(unit 1) closes the wire-credential lockout and
normalizes addresses. Stage 1 freezes the address, adds
the mail seam (one value through `requestHandlerFor` and
`HttpListenOptions`), the ticket, forgot password, the
redemption, and the pages; its last commit is the
provider adapter, blocked on the vendor. Stage 2 makes an
invitation to any address land the identity under the
identity-creation hold, retires the members statement's
human kind, and adds delivery events and Resend. Stages 1
and 2 are unit 2.

**Tech Stack:** Deno 2.9.8, TypeScript under `deno.json`
(`strict`, `noUncheckedIndexedAccess`,
`verbatimModuleSyntax`, `erasableSyntaxOnly`),
`@std/assert`, `npm:postgres@4.1.1` behind
`api/postgres-client.ts`, Postgres in compose, Chrome
for `./bin/test browser`. No new dependency: the
provider adapter uses platform `fetch`.

**Spec:** `docs/superpowers/specs/first-sign-in-design.md`
(commits `a8275fa3a`, `4860c5766`; approved 2026-12-05).
The spec decides what is built. This plan decides the
builder's items the spec left open ("Builder's decisions
this plan fixes") and records where the spec disagrees
with the tree ("Where the spec meets the tree"). The
coordinator may overrule either before execution.

## How to read this plan

The graph comes first. A task is **ready** when every id
in its `Depends` column is done (a review task is done
when it approves). The manager reads the graph alone;
an implementer reads one task, its named files, and the
spec sections the task cites.

**One writer at a time.** AGENTS.md allows one worker per
worktree, every `./bin/test` form refuses a dirty tree,
and scripts in one worktree run one at a time (the
sandbox writes `sh-thd-*` into the tree's root). So every
task marked `writes` runs alone, in graph order, even
where the graph shows two ready at once; the graph's
parallelism is for `read-only` tasks (reviews, surveys)
and for telling the manager what may be reordered. A
`read-only` task never edits, commits, or runs a script
that needs a clean tree; it may read files and `git log`
/ `git diff`.

### The graph

Modes: `W` writes (exclusive), `R` read-only. Agents:
`arch` = `architect`, `plan` = `planner`, `code` =
`coder`.

`Depends` names real dependencies, not the serial order.
Where several `W` tasks are ready, take the lowest id.

| Id | Title | Stage | Agent | Mode | Depends |
|---|---|---|---|---|---|
| T0.1 | Rank password credentials by ledger order | 0 | plan | W | — |
| T0.2 | Narrow the wire credential PUT to revocation | 0 | plan | W | — |
| T0.3 | Normalize addresses at every gate | 0 | plan | W | — |
| T0.4 | Stage 0 docs | 0 | code | W | T0.1, T0.2, T0.3 |
| R0 | Segment review, Stage 0 | 0 | arch | R | T0.4 |
| F0 | Fix round, Stage 0 (repeat with R0) | 0 | plan | W | R0 with findings |
| Q0 | Squash Stage 0; Layer 1 | 0 | code | W | R0 approves |
| B1 | Whole-branch review, unit 1 | 0 | arch | R | Q0 |
| FB1 | Fix round, unit 1 (repeat with B1) | 0 | plan | W | B1 with findings |
| G1 | Layer 2 and Postgres, unit 1 | 0 | code | W | B1 approves |
| H1 | Rebase onto master after the operator's merge | — | code | W | G1; **blocked: operator merges unit 1** |
| T1.1 | The mail value and the API's door | 1 | arch | W | G1 |
| T1.2 | The listener's door, boot's env, the outbox | 1 | arch | W | T1.1 |
| T1.3 | Every launcher carries the mail env | 1 | plan | W | T1.2 |
| T1.4 | Freeze the address on the PII PUT | 1 | plan | W | G1 |
| T1.5 | The ticket document and its verdict | 1 | arch | W | G1 |
| T1.6 | Forgot password | 1 | plan | W | T1.1, T1.4, T1.5 |
| T1.7 | The `set-password` redemption | 1 | arch | W | T1.6 |
| T1.8 | The client's `postPasswordSetting` | 1 | plan | W | T1.7 |
| T1.9 | Forgot mode and the set-password page | 1 | plan | W | T1.2, T1.8 |
| T1.10 | The Members detail address is read-only | 1 | plan | W | T1.2, T1.4 |
| T1.11 | Stage 1 docs | 1 | code | W | T1.3, T1.9, T1.10 |
| R1 | Segment review, Stage 1 | 1 | arch | R | T1.11 |
| F1 | Fix round, Stage 1 (repeat with R1) | 1 | plan | W | R1 with findings |
| Q1 | Squash Stage 1 (without the adapter); Layer 1 | 1 | code | W | R1 approves |
| T1.12 | The provider adapter | 1 | plan | W | Q1; **blocked: operator names the vendor**; runs before Stage 2's first task or after G2, never between |
| T2.1 | Invitation tests hold a handler with mail | 2 | code | W | Q1 |
| T2.2 | The identity-creation hold | 2 | arch | W | Q1 |
| T2.3 | Invite any address under the hold | 2 | arch | W | T2.1, T2.2 |
| T2.4 | The invitations view joins no name | 2 | plan | W | T2.3 |
| T2.5 | Resend an invitation | 2 | plan | W | T2.4 |
| T2.6 | Retire the members statement's human kind | 2 | plan | W | T2.3 |
| T2.7 | Invite and Resend on the pages | 2 | plan | W | T2.4, T2.5, T2.6 |
| T2.8 | Stage 2 docs and TODO.md | 2 | code | W | T2.7 |
| R2 | Segment review, Stage 2 | 2 | arch | R | T2.8 |
| F2 | Fix round, Stage 2 (repeat with R2) | 2 | plan | W | R2 with findings |
| Q2 | Squash Stage 2; Layer 1 | 2 | code | W | R2 approves |
| B2 | Whole-branch review, unit 2 | 2 | arch | R | Q2 |
| FB2 | Fix round, unit 2 (repeat with B2) | 2 | plan | W | B2 with findings |
| G2 | Layer 2 and Postgres, unit 2 | 2 | code | W | B2 approves |
| A2 | Fold the adapter into Stage 1; merge-readiness | 2 | code | W | G2, T1.12 (and H1 once the operator merged unit 1) |

Produced and consumed across tasks (each task's
**Interfaces** block holds the signatures):

| Producer | What | Consumers |
|---|---|---|
| T0.1 | `CredentialHead`, `deriveCredentialHeadsFor`, `currentPasswordCredential`, `latestPasswordCredential` | T1.5, T1.7, T2.3, T2.5 |
| T0.2 | `validateCredentialRevocationBody`; the fixture forms server-side sets | T1.7 |
| T0.3 | `normalizedEmail` | T1.4, T1.6, T2.3 |
| T1.1 | `api/mail.ts` (`Mail`, `MailSender`, `MemoryMailSender`, `mailOf`, caps, supervisor); `requestHandlerFor(commit, mail)`; `PostHandler`'s trailing `mail`; `tests/fixtures/mail-handler.ts`; `inPageMailClient` | T1.2, T1.6, T1.7, T1.8, T2.1, T2.3, T2.5 |
| T1.2 | `HttpListenOptions.mail` and the drain; `Origin.sender`; `readMailEnv`, `mailSenderFor`, `outboxMailSender` | T1.3, T1.9, T1.10, T1.12, T2.7 |
| T1.4 | `putIdentityPii`, `ADDRESS_FROZEN` | T1.10 |
| T1.5 | `api/password-tickets.ts` (`mintPasswordTicket`, `passwordTicketSibling`, `judgePasswordTicket`, the two links) | T1.6, T1.7, T2.3, T2.5 |
| T1.6 | the forgot arm; `api/mail-messages.ts` | T2.3, T2.5 |
| T1.7 | `ParentSibling.responseFields`; `authorizeSetPassword`; `NEW_PASSWORD_MIN_LENGTH` | T1.8, T1.9 |
| T1.8 | `postPasswordSetting` | T1.9 |
| T2.2 | `Tx.holdIdentityCreation` | T2.3 |
| T2.3 | the delivery event path and former; the invitation's transaction shape | T2.4, T2.5 |
| T2.4 | the view's `latest_delivery`; `SentInvitation.latestDelivery` | T2.5, T2.7 |
| T2.5 | the Resend route; `postInvitationDelivery` | T2.7 |

Task counts: Stage 0, 10 (four work tasks, R0, F0, Q0,
B1, FB1, G1) plus H1; Stage 1, 15 (eleven work tasks, R1,
F1, Q1, and the blocked T1.12); Stage 2, 15 (eight work
tasks, R2, F2, Q2, B2, FB2, G2, A2).

Blocked: **T1.12** waits on the operator naming a mail
vendor; **A2** waits on T1.12; **H1** waits on the
operator merging unit 1. Nothing else waits on T1.12:
Stage 2 builds on Q1's commit, and every Layer 1 and
Layer 2 run before A2 uses the outbox and the memory
sender.

## Execution ground

- Every dispatch begins with the literal phrase
  `Go to Medium Church!`, then names the Commandments and
  Abominations below, then hands over Global Constraints
  and the task's text (AGENTS.md `## Subagents`).
- Worktree:
  `/Users/tmornini/code/fusion-angle/.worktrees/first-sign-in`,
  branch `first-sign-in`. Every command runs from the
  worktree with absolute paths; cwd resets between Bash
  calls. No task creates a worktree, and no Agent
  dispatch passes `isolation`.
- Before any `deno` command or `./bin/test` form:
  `export DENO_DIR="$TMPDIR/deno-dir"` and
  `export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"`.
  Use `$TMPDIR`, never `/tmp`. A fresh `DENO_DIR`
  downloads from `jsr.io` and npm; declare `jsr.io`,
  `registry.npmjs.org`, and `*.npmjs.org` on the Bash
  call. A refused download is reported, not worked
  around.
- If `git commit` fails with `index.lock: Operation not
  permitted`, retry that one git command with the
  sandbox disabled, and nothing else.
- Never run `./bin/deploy --render`, `./bin/build` (ZIP),
  or `./bin/measure`. Never merge, push, or force-push.
  `./bin/test postgres` and `./bin/test browser` are
  allowed; each needs its port (127.0.0.1:5432, Chrome).
  A held port is BLOCKED, reported, never freed by hand.
- Each stage's base SHA lives in
  `$TMPDIR/first-sign-in/stage<N>-base`
  (`mkdir -p $TMPDIR/first-sign-in` first). Stage 0's is
  this plan's commit, written before T0.1 runs:
  `git log -1 --format=%H -- docs/superpowers/plans/first-sign-in.md`.
  G1 writes Stage 1's (HEAD, Stage 0's final commit); Q1
  writes Stage 2's (HEAD, Stage 1's squashed commit). The
  squash tasks read them.
- Line numbers below were read at `4860c5766`. A task
  re-locates each by its symbol; the symbol is the
  contract.

**The edit loop** (`EDIT_LOOP <file>` in the tasks), one
test file, no clean tree needed:

```bash
TZ=UTC deno test --frozen --no-check \
    --sanitize-ops --sanitize-resources \
    --allow-env --allow-read --allow-write --allow-net \
    --allow-run \
    --preload ./tests/hmac-test-key.ts \
    --preload ./tests/local-storage-stub.ts \
    --preload ./tests/session-storage-stub.ts \
    --preload ./tests/worker-name-prefix.ts \
    <file>
```

**The commit gate** (`GATE` in the tasks), after every
commit: `./bin/test validate --syntax`, exit 0. A task
that changes a route or a body also runs
`./bin/generate-api-documentation` before its commit and
commits what it wrote (`web-app/api-documentation/`);
a new endpoint needs a sample or a `NO_SAMPLE` reason in
`web-app/app/api-documentation-story.ts`
(`tests/api-documentation-catalog.test.ts`, 'every
endpoint has a sample or a reason').

**The commit:** stage by path (never `git add -A` or
`-a`), subject exactly as the task names it, and the
`Co-Authored-By` trailer your harness names as the only
body:
`git commit -m "<subject>" -m "Co-Authored-By: <trailer>"`.

## Global Constraints

- Every working commit passes `GATE`. Each stage's
  squashed commit passes `./bin/test validate`; each
  unit's tip passes `./bin/test validate browser`.
- One concern per commit. Never move or rename and change
  content in one commit; this plan renames nothing.
- 78-character lines and 4-space indent in every file
  `./bin/test lint` lints (code and scripts, not `.md`).
  No inline styles: classes and custom properties per
  DESIGN-SYSTEM.md. The identifier `org` is banned under
  `api/`, `client/`, `web-app/`, `tests/`, `shared/`.
- `grant` is a verb: an invitation "is granted". The noun
  stays only in `grant_type` / `invalid_grant`,
  `grant_types`, Postgres `GRANT`, and the OAuth
  adapter's internals. Prose says "organization admin" or
  "operator", never bare "admin".
- Patterns: `RequestContext` first in client verbs; a
  client verb returns an `HttpMessage`, an array of them,
  or a value that keeps one (`postPasswordLogin`'s
  `SessionCredentials | null` is the sign-in precedent
  `postPasswordSetting` mirrors); a write from a held
  message takes the message it latches; presenters return
  `SafeHtml`; storage snake_case, domain camelCase;
  adapters `getNoun`/`putNoun`/`deleteNoun`/
  `postNounOperation`; validators at the gate; no untyped
  `any` from an external boundary.
- Transaction bodies await only row ops. Validation,
  sha256, scrypt, `formStateWrite`, and every mail send
  run outside. The send never runs before its commit.
- Required env is never logged. `FA_MAIL_API_KEY` is a
  secret; `FA_MAIL_TRANSPORT`'s kind may be logged at
  boot. No log line holds an address, a token, a link, or
  mail text.
- Every mail name is required and never defaulted; boot
  refuses a missing or malformed one before it listens.
- "Used", "expired", "superseded", "not delivered" are
  derived from ledger documents. No flag is stored.
- Vendor vocabulary stays in `server/mail-provider.ts`.
- A rewritten test keeps every assertion it had, unless
  the spec retires its covenant; the task names the spec
  section that does.
- Commandments served: **II Security** chiefly, **I
  Reliability**, **VII Idempotency**, **X Atomicity**,
  **III Uniformity**. Abominations at risk: **Null and
  Default Values** (an optional mail key that silently
  no-ops), **Coupling and Foreign Tongues** (vendor names
  past the adapter), **Swallowed Failures** (a send that
  fails quietly), **the Cache** (a stored flag beside the
  ledger), **Internal Defense**, **Unbidden Helper Code**,
  **Test Weakening**. A step that would need one of these
  is wrong: stop and report it.

## Review Focus

1. **A double-clicked set-password.** Two redemptions of
   one token race. Expected: exactly one 200 and one
   credential; the other 401 `invalid_grant`, nothing
   stored. T1.7 pins it: two concurrent POSTs on one
   memory adapter.
2. **An invitation to a case or space variant of a known
   address** (`  Ann@Example.com`). Expected: it attaches
   to the existing identity; no second identity. T2.3
   pins it.
3. **A password with a colon or non-ASCII characters**
   (`correct:horse battery staple é`). Expected: it sets,
   and signs in with the same string. T1.7 pins it.
4. **The set-password page opened with no fragment, or a
   fragment with no `token`.** Expected: the refusal and
   the link to ask again; no request sent. T1.9 pins it.
5. **A server stopped while forgot-password work is
   mid-send.** Expected: `close()` resolves only after
   the supervised work settles; the op sanitizer sees no
   dangling promise. T1.2 pins it.

## Builder's decisions this plan fixes

The spec's "Left to the builder", decided:

- **Files.** The interface, the memory sender, the caps,
  and the supervisor: `api/mail.ts`. Mail text and links:
  `api/mail-messages.ts`. The ticket:
  `api/password-tickets.ts`. Env and boot wiring:
  `server/mail-env.ts`. The outbox sender:
  `server/mail-outbox.ts`. The provider adapter:
  `server/mail-provider.ts`.
- **The memory sender lives in `api/`**, as
  `MemoryStorageBackend` does: the API documentation's
  replay (`web-app/app/api-documentation-replay.ts:168`)
  builds a handler and cannot import `tests/`.
- **The handler without mail.** `handleRequest` (182 test
  files) holds no commit and, now, no mail. A mail door
  reached through it throws `NO_MAIL` (500), as the
  status route answers 500 with no commit
  (`api/api.ts:506-512`). Tests that reach a mail door
  use `tests/fixtures/mail-handler.ts`.
- **How handlers get the mail.** `PostHandler`
  (`api/routes.ts:692-703`) gains a trailing
  `mail: Mail | undefined`, the "fewer-parameter
  closure" precedent its comment names. The forgot door
  is its own arm in `api/api.ts`.
- **The drain.** `listenHttp`'s `close()` awaits the
  server's shutdown, then `mail.supervisor.settled()`.
  Tests await `settled()` before asserting.
- **Constants** (`api/mail.ts`): `FORGOT_MAIL_LIMIT = 3`,
  `INVITATION_MAIL_LIMIT = 5`, `RESEND_MAIL_LIMIT = 3`,
  each per `MAIL_CAP_WINDOW_MS = 60 * 60 * 1000`.
  Provider (`server/mail-provider.ts`):
  `MAIL_ATTEMPTS = 3`, `MAIL_ATTEMPT_TIMEOUT_MS = 10_000`,
  `MAIL_BACKOFF_BASE_MS = 250`, `MAIL_BACKOFF_CAP_MS =
  2_000`, full jitter.
- **The current credential's stamp.** A credential-only
  derive, `deriveCredentialHeadsFor`, carries each head's
  pair id and `response_at`; `DerivedDocument` is
  untouched.
- **The redemption statement** lands through
  `runStateWrite` as the code grant does
  (`grantWrite`), with `ParentSibling` gaining
  `responseFields` so the credential sibling carries its
  verifier line. Every other sibling it needs (code,
  ticket DELETE, PII successor, token revocations) is
  already a `StateSibling`.
- **The invite dialog learns the outcome** by reading the
  sent list after the POST: the invitations view joins
  `latest_delivery` (`{ at, outcome }`) on `pending`
  rows, the same bytes on both paths. One mechanism
  serves the dialog and the Organization page.
- **`--local` and `./bin/develop` outboxes.**
  `./bin/develop` writes to `<site dir>/../outbox`,
  beside the request log. Compose's server mounts a host
  directory `bin/compose-lib` mints as
  `FA_MAIL_OUTBOX_DIRECTORY` at `/fa-outbox`; its
  `FA_MAIL_TRANSPORT` is `outbox:/fa-outbox`.
- **The page** `auth/set-password.html` registers as
  `'set-password'`, `sourceDir: 'auth'`,
  `sourceFile: 'set-password'`, public, standalone,
  `cssBundles: ['pages-auth']`.
- **The seed prints no link.** The walk asks forgot
  password for a seeded address and reads the outbox.
- **The forgot answer:** 202, `Content-Type:
  application/json`, body `{}`.

## Where the spec meets the tree

Read at `4860c5766`. Each is planned as written here.

1. **`validateIdentityCredentialEntity` is the state
   former, not only the wire gate.** The rehash calls it
   (`api/authentication.ts:1838`); the route's
   `successBody` calls it (`api/routes.ts:3181-3189`),
   and the seed (`documentSeedResponse`,
   `api/mock-data/seed-message-pairs.ts:2102-2127`, via
   `formSeedCredentialMessagePairs`, `:2421-2449`) and
   the test fixture (`identityCredentialDocumentMessagePair`,
   `tests/identity-fixtures.ts:102-137`) form every
   server-side `set` through that `successBody`.
   Narrowing it, as the spec says, breaks every
   server-formed set. Planned (T0.2): a wire validator,
   `validateCredentialRevocationBody`, in the route's
   `successBody`; the seed and the fixture form their
   state with `validateIdentityCredentialEntity`, as the
   rehash does.
2. **The freeze cannot sit in
   `postIdentityPiiDocumentOp`** (`api/routes.ts:2674-2695`):
   the seed (`api/mock-data.ts:651-662`, `:722-733`) and
   `seedIdentityPii` call it to write a first address on
   an empty slot. Planned (T1.4): the route's `put` arm.
3. **The listener builds the commit's handler only for
   `/status`** (`server/http-server.ts:815-820`); every
   other API request takes `options.handle ??
   handleRequest` (`:898`), which holds no commit. The
   spec's "whose listener builds that handler itself"
   needs the default to become
   `requestHandlerFor(options.commit, options.mail)`.
   Planned (T1.2).
4. **No route handler receives anything like the mail.**
   Planned: `PostHandler`'s trailing parameter (above).
5. **The invitation's statement must be formed outside
   its transaction** (`formStateWrite` hashes,
   `api/message-pair.ts:1036-1076`), but the attach or
   mint decision is made inside. Planned (T2.3): predict
   outside, confirm under the hold, retry on divergence,
   three attempts, the token writes' budget.
6. **Resend's `If-Match` cannot be latched by the
   statement that lands the event.** A latch on a
   document the write does not change must be the
   parent, and the parent's state becomes the answer
   (`completedPair`, `api/message-pair.ts:1053-1068`),
   while the spec answers the event. Planned (T2.5): the
   handler judges `If-Match` against the head it read
   (`isStalePairLatch`, the flow writes' precedent) and
   refuses 412 before minting or sending. Residual: a
   revoke landing between that read and the event leaves
   one event on a revoked invitation, and possibly one
   ticket that sets the invitee's own password from their
   own mailbox. No takeover; named in T2.8's docs.
7. **TEST-PLAN.md counts 25 HTML pages twice**, at `:784`
   and `:791`; the spec names `:784`. Both change.

---

## Stage 0: preconditions (unit 1)

### T0.1: Rank password credentials by ledger order

Agent `planner`, `writes`. Depends: —.

**Files:**
- Modify: `api/derive-identity-spine.ts` (beside
  `fetchCredentialDocuments`, `:240-260`),
  `api/authentication.ts` (`currentPasswordCredential`
  `:1645-1659` moves to the derive; `authorizePassword`
  `:1752-1754` calls it)
- Test: `tests/credential-ledger-order.test.ts` (new)

**Interfaces:**
- Produces, in `api/derive-identity-spine.ts`:

```ts
// One credential document's head: its state, its pair id,
// and the stamp the server gave it (response_at).
export interface CredentialHead {
    readonly entity: IdentityCredentialEntity;
    readonly pairId: Id;
    readonly landedAt: string;
}
export async function deriveCredentialHeadsFor(
    db: DbAdapter,
    identityId: Id,
): Promise<readonly CredentialHead[]>;
// The latest password head whose stored identity_id is
// `identityId`, by (landedAt, pairId); null when none,
// or when that head is revoked.
export function currentPasswordCredential(
    heads: readonly CredentialHead[],
    identityId: Id,
): CredentialHead | null;
// The latest password head of any status, by the same
// order; null when none. T1.5 judges supersession by it.
export function latestPasswordCredential(
    heads: readonly CredentialHead[],
    identityId: Id,
): CredentialHead | null;
```

Build the heads from `documentMessagePairsAt` and
`latestByKey` (`shared/ledger-reduction.ts:16-38`) over
`{ at: landedAt, id: pairId }`; never read the body's
`at` for order. `deriveCredentialsFor` stays as it is.

- [ ] **Step 1: Red test** `tests/credential-ledger-order.test.ts`,
  over `memoryDbAdapter()` with `seedRootAdmin` and
  `DEV_TOKEN`, password hasher `testHashPassword`:
  - 'a server-formed set after a wire revocation dated
    2999 signs in': `seedPersonIdentity(db, ID, {…,
    email: 'ann@example.com'})`; `seedIdentityCredential`
    (cid A, `status: 'set'`, verifier of `'first pass'`);
    wire `PUT /identities/ID/credentials/B` as `DEV_TOKEN`
    with `{ identity_id: ID, kind: 'password', status:
    'revoked', at: '2999-01-01T00:00:00.000000Z' }`
    answers 201; sign-in with `'first pass'` answers 401;
    `seedIdentityCredential` (cid C, `status: 'set'`,
    verifier of `'second pass'`, body `at` now) lands;
    sign-in with `'second pass'` answers 200 and an
    `authentication-info` line naming `code=`.
  - 'a re-PUT stamped earlier in its body still wins by
    landing': cid A set (`at` 2026), then
    `seedIdentityCredential` cid D set with body `at`
    `'2000-01-01T00:00:00.000000Z'` and verifier of
    `'later pass'`: sign-in with `'later pass'` is 200,
    with the first is 401.
  Sign in as `tests/api-authentication-authorize.test.ts`
  does (`authorize({ method: 'password', username,
  password, client_id: 'web-app', ...s256 })` through
  `withoutCredentialFields`).
- [ ] **Step 2:** `EDIT_LOOP tests/credential-ledger-order.test.ts`.
  Expected: both FAIL (401 where 200 is wanted).
- [ ] **Step 3: Implement** the three functions above;
  `authorizePassword` reads `deriveCredentialHeadsFor`
  and `currentPasswordCredential(heads, identityId)` and
  passes the head's `entity` on to `passwordVerifierOf`.
  Delete the old reducer from `api/authentication.ts`.
- [ ] **Step 4:** `EDIT_LOOP` on the new file and on
  `tests/api-authentication-authorize.test.ts`. Expected:
  PASS.
- [ ] **Step 5: Commit** `Rank password credentials by ledger order`;
  `GATE`.

### T0.2: Narrow the wire credential PUT to revocation

Agent `planner`, `writes`. Depends: —.

**Files:**
- Modify: `api/validators.ts` (after
  `validateIdentityCredentialEntity`, `:558-582`),
  `api/routes.ts` (`[CREDENTIAL_DETAIL_PATTERN]`
  `successBody`, `:3181-3189`),
  `api/mock-data/seed-message-pairs.ts`
  (`formSeedCredentialMessagePairs`, `:2421-2449`),
  `tests/identity-fixtures.ts`
  (`identityCredentialDocumentMessagePair`, `:102-137`),
  `web-app/app/api-documentation-story.ts` (its
  credential sample, if it PUTs `set`), and each test the
  census below names
- Test: `tests/api-credential-write-answer.test.ts`

**Interfaces:**
- Produces, in `api/validators.ts`:

```ts
// The wire gate for PUT identities/:id/credentials/:cid:
// the state validator, then status 'revoked' alone. A set
// or rotated credential is server-formed only.
export function validateCredentialRevocationBody(
    body: Record<string, unknown>,
): Omit<IdentityCredentialEntity, 'id'>;
```

Its refusal is a `ValidationError` (400) with the text
`'a credential written over the wire is revoked; a set'
+ ' or rotated credential is server-formed'`.

- [ ] **Step 1: Red tests** in
  `tests/api-credential-write-answer.test.ts`:
  'a wire set is refused and stores nothing' and 'a wire
  rotated is refused and stores nothing': status 400, the
  body `{ error: <the text above> }`, and
  `messageStore(db).getDocumentHead(...)` is `null`.
  'a wire revocation lands': `status: 'revoked'` answers
  201 with the five state keys. Change the file's
  existing `BODY` to `status: 'revoked'`; its other
  assertions stay.
- [ ] **Step 2:** `EDIT_LOOP tests/api-credential-write-answer.test.ts`.
  Expected: the two refusal tests FAIL (201).
- [ ] **Step 3: Implement.** The route's `successBody`
  calls `validateCredentialRevocationBody`. The seed's
  credential former stops calling `formSeedMessagePair`
  and calls `formWriteMessagePair` with exactly the
  inputs `formSeedMessagePair` passes today (method
  `PUT`, the path, the route segments, the Operation-ID
  header, `body`, `SYSTEM_MEMBER_ID`, `requestAt`,
  `organization: undefined`, `responseFields`,
  `operationId`, `requestId: operationId`), with
  `responseBody: { id: cred.id,
  ...validateIdentityCredentialEntity(body) }`, the bytes
  the route formed before. The fixture forms its
  `responseBody` the same way instead of reading the
  route's spec.
- [ ] **Step 4: Census and sweep** the wire PUTs that
  send `set` or `rotated`:

```bash
grep -rlnE "status: '(set|rotated)'" tests --include=*.ts \
    | xargs grep -ln "credentials/"
```

  At `4860c5766` it names
  `tests/api-organization-isolation.test.ts`,
  `tests/head-reads-identity.test.ts`,
  `tests/write-response-spec-shape.test.ts`,
  `tests/api-authentication-authorize.test.ts`,
  `tests/adapters-identity-credentials.test.ts`,
  `tests/head-reads-collections.test.ts`,
  `tests/api-identity-fence.test.ts`,
  `tests/drift-identities.test.ts`,
  `tests/ledger-fence-memory.test.ts`. Per line: a wire
  PUT whose test is about the route (fence, isolation,
  shape, head reads) sends `revoked`; a wire PUT that
  only sets up a credential to sign in with moves to
  `seedIdentityCredential`. A `seedIdentityCredential`
  call stays. Keep every assertion. A test whose
  covenant was "a wire set lands" is retired by spec
  §Stage 0 "The wire credential PUT is revocation only";
  name that in the test's place as a one-line comment
  only where the test is deleted.
- [ ] **Step 5:** `./bin/generate-api-documentation`;
  `EDIT_LOOP` each swept file and
  `tests/ledger-seed.test.ts`,
  `tests/mock-data-pairs.test.ts`,
  `tests/api-documentation-catalog.test.ts`. Expected:
  PASS; the seed's pair count and bytes unchanged.
- [ ] **Step 6: Commit** `Narrow the wire credential PUT to revocation`;
  `GATE`.

### T0.3: Normalize addresses at every gate

Agent `planner`, `writes`. Depends: —.

**Files:**
- Modify: `api/validators.ts`
  (`validateIdentityPiiEntity`, `:541-552`; it also
  serves the members statement at `:2076` and the PII
  derive at `api/derive-identity-spine.ts:90`),
  `api/invitations-domain.ts` (`invitationFields`,
  `:718-742`), `api/authentication.ts`
  (`authorizePassword`'s `username`)
- Test: `tests/address-normalization.test.ts` (new)

**Interfaces:**
- Produces, in `api/validators.ts`:

```ts
// An address as the product stores and compares it:
// trimmed and lowercased (account matching, not RFC 5321
// transport; mail goes to this stored form).
export function normalizedEmail(raw: string): string;
```

- [ ] **Step 1: Red tests** in
  `tests/address-normalization.test.ts`
  (`SELF`/`DEV_TOKEN` as `tests/api-pii-tombstone.test.ts`
  uses them):
  - 'a PII PUT stores the normalized address': PUT
    `/identities/SELF/pii` with `email:
    'Ann@Example.COM '` answers 200 or 201 whose body's
    `email` is `'ann@example.com'`, and a GET answers the
    same.
  - 'sign-in matches in any case': with a credential for
    SELF (`seedIdentityCredential`, known password),
    sign-in as `'ANN@example.com'` and as
    `' ann@EXAMPLE.com'` each answer 200.
  - 'an invitation finds the identity in any case': an
    organization admin POSTs an invitation to
    `'ANN@EXAMPLE.COM'` for a seeded person whose address
    is `'ann@example.com'` and is answered 201, its
    `identity_id` that person's (today: 404).
  - 'the members statement stores the normalized
    address': POST `organizations/:id/memberships/` with
    `kind: 'human'` and `pii.email: ' Bo@Example.com'`;
    the identity's PII reads `'bo@example.com'`. (Stage 2
    retires this door; T2.6 deletes this case with it.)
- [ ] **Step 2:** `EDIT_LOOP tests/address-normalization.test.ts`.
  Expected: all FAIL.
- [ ] **Step 3: Implement** `normalizedEmail` and call it
  in the three gates. `identityByEmail` stays
  byte-unchanged: its callers pass the normalized form.
- [ ] **Step 4:** `EDIT_LOOP` the new file,
  `tests/api-pii-tombstone.test.ts`,
  `tests/api-identities.test.ts`,
  `tests/ledger-seed.test.ts`. Expected: PASS (every
  seeded address is already lowercase).
- [ ] **Step 5:** `./bin/generate-api-documentation` (no
  change expected; commit any). **Commit**
  `Normalize addresses at every gate`; `GATE`.

### T0.4: Stage 0 docs

Agent `coder`, `writes`. Depends: T0.1, T0.2, T0.3.

**Files:** `SCHEMA.md` (`## Secrets`), `ARCHITECTURE.md`
(`## Identity and memberships`), `API.md` (the
credential route's row, if it lists statuses).

- [ ] **Step 1:** `SCHEMA.md` `## Secrets`: the wire
  credential PUT is revocation only; a set or rotated
  credential is server-formed (the seed, the sign-in
  rehash), and the current credential is the latest by
  the head pair's `response_at`, ties by pair id.
- [ ] **Step 2:** `ARCHITECTURE.md`: every gate that
  takes an address trims and lowercases it (PII, the
  members statement, the invitation POST, the sign-in
  username); the reason (account matching, not
  transport) in one sentence.
- [ ] **Step 3: Commit** `Document the credential and address rules`;
  `GATE`.

### R0: Segment review, Stage 0

Agent `architect`, `read-only`. Depends: T0.4.

Review `git diff $(cat $TMPDIR/first-sign-in/stage0-base)..HEAD`
against the spec's "Stage 0's oracle" and its
anti-goals. Check: every oracle line has a red-first
test; no caller of the wire PUT can make a credential
without a verifier current; no body `at` ranks anything;
the seed's pair bytes are unchanged; no swept test lost an
assertion its covenant still needs; `deno check` types
hold under `noUncheckedIndexedAccess`. Answer APPROVE, or
a numbered list of findings, each with file, line, and
the oracle line or rule it breaks.

### F0: Fix round, Stage 0

Agent `planner` (`architect` from the second round on),
`writes`. Depends: R0 with findings.

One commit per finding (subject names the fix), each
with a red test where the finding is behavior; `GATE`
after each. Then R0 runs again on the whole stage diff.
Repeat until R0 approves.

### Q0: Squash Stage 0; Layer 1

Agent `coder`, `writes`. Depends: R0 approves.

- [ ] `git reset --soft "$(cat $TMPDIR/first-sign-in/stage0-base)"`,
  then commit with subject
  `Close the credential lockout; normalize addresses`.
- [ ] `./bin/test validate`. Expected exit 0. Red: report
  BLOCKED with the failing step; do not fix here.

### B1: Whole-branch review, unit 1

Agent `architect`, `read-only`. Depends: Q0.

Review `git diff master..HEAD` (spec, plan, Stage 0's
commit) as the operator's merge would land it: the
commit is Layer-1 green alone; it adds no env and mails
nothing; its deploy needs a wipe and reseed (spec "The
operator's decisions" item 3), and nothing in it
tolerates an older ledger. APPROVE or numbered findings.

### FB1: Fix round, unit 1

Agent `planner`, `writes`. Depends: B1 with findings.
Fix, then `git commit --amend` into Stage 0's commit
(the stage stays one commit), `./bin/test validate`, and
B1 again until it approves.

### G1: Layer 2 and Postgres, unit 1

Agent `coder`, `writes` (exclusive; changes no file).
Depends: B1 approves.

- [ ] `./bin/test validate browser`. Expected exit 0.
- [ ] `./bin/test postgres`. Expected exit 0.
- [ ] `git rev-parse HEAD > $TMPDIR/first-sign-in/stage1-base`.
- [ ] Report the branch name, Stage 0's SHA, and both
  results: unit 1 rests here for the operator's merge.

### H1: Rebase onto master after the operator's merge

Agent `coder`, `writes`. Depends: G1; **blocked: the
operator merges unit 1.** Nothing but A2 waits on it.
It runs only at a stage boundary, when no working commit
waits for a squash: right after G1, Q1, or G2.

- [ ] `git rebase master` (the merge holds Stage 0, so
  the rebase replays only what follows it). A conflict is
  BLOCKED, reported with the paths.
- [ ] Rewrite the base of the stage about to start to the
  new HEAD: `stage1-base` after G1, `stage2-base` after
  Q1. (A base left at a pre-rebase SHA would fold
  master's other work into the next squash.)
- [ ] `./bin/test validate`. Expected exit 0.

---

## Stage 1: the freeze, the mail, the ticket, the links

### T1.1: The mail value and the API's door

Agent `architect`, `writes`. Depends: G1.

**Files:**
- Create: `api/mail.ts`, `tests/fixtures/mail-handler.ts`,
  `tests/mail.test.ts`
- Modify: `api/api.ts` (`requestHandlerFor` `:494-504`,
  `handleRequest` `:507-512`, `dispatched`, the
  `matched.post(…)` call `:1464-1476`), `api/routes.ts`
  (`PostHandler`, `:692-703`), `tests/in-page-facade.ts`
  (`inProcessFetch`, `:33-62`),
  `web-app/app/api-documentation-replay.ts` (`:168`),
  `tests/api-status.test.ts` and
  `tests/request-header-states.test.ts` (their
  `requestHandlerFor` calls gain `undefined` or a mail)

**Interfaces:**
- Produces, in `api/mail.ts`:

```ts
export type MailMessage = {
    readonly to: string;
    readonly subject: string;
    readonly text: string;
};
export type MailOutcome =
    | { readonly kind: 'sent' }
    | { readonly kind: 'refused'; readonly reason: string }
    | { readonly kind: 'unreachable'; readonly reason: string };
export interface MailSender {
    postMailMessage(message: MailMessage): Promise<MailOutcome>;
}
// Counts each request it admits under `key`; false, and
// nothing counted, once `limit` were admitted in the
// window.
export interface MailCounter {
    admits(key: string): boolean;
}
export interface MailCaps {
    readonly forgot: MailCounter;
    readonly invitation: MailCounter;
    readonly resend: MailCounter;
}
// Work that outlives its response. A failure is logged
// with the label and the request id, never with an
// address, and never swallowed silent.
export interface Supervisor {
    run(
        label: string,
        requestId: string,
        work: () => Promise<void>,
    ): void;
    settled(): Promise<void>;
}
export interface Mail {
    readonly sender: MailSender;
    readonly publicOrigin: string;
    readonly caps: MailCaps;
    readonly supervisor: Supervisor;
}
export const FORGOT_MAIL_LIMIT = 3;
export const INVITATION_MAIL_LIMIT = 5;
export const RESEND_MAIL_LIMIT = 3;
export const MAIL_CAP_WINDOW_MS = 60 * 60 * 1000;
export const NO_MAIL = 'this handler holds no mail';
// Fresh caps and a fresh supervisor around one sender.
export function mailOf(
    sender: MailSender,
    publicOrigin: string,
    now: () => number = Date.now,
): Mail;
// Keeps every message in memory, in order; `answer`
// decides each outcome (default: sent). The API
// documentation's replay and the tests use it; no boot
// path builds one.
export class MemoryMailSender implements MailSender {
    constructor(
        answer?: (message: MailMessage) => MailOutcome,
    );
    get messages(): readonly MailMessage[];
    postMailMessage(message: MailMessage): Promise<MailOutcome>;
}
```

  `now` follows `createAuthThrottle`'s injected clock
  (`server/throttle.ts`).
- Changes: `requestHandlerFor(commit: RunningCommit |
  undefined, mail: Mail | undefined)`; `handleRequest`
  passes `undefined` for both. `dispatched` threads `mail`
  to the `matched.post(…)` call as an eleventh argument,
  and `PostHandler` gains `mail: Mail | undefined` after
  `received?`. A door that needs mail and finds
  `undefined` throws `new Error(NO_MAIL)` (500, logged).
- Produces, in `tests/fixtures/mail-handler.ts`:

```ts
export const MAIL_TEST_ORIGIN = 'https://fusionangle.test';
// The API over a memory sender, for a test that reaches a
// mail door. Await mail.supervisor.settled() before
// reading the sender or the ledger.
export function mailHandler(
    answer?: (message: MailMessage) => MailOutcome,
): {
    readonly handle: ApiRequestHandler;
    readonly mail: Mail;
    readonly sender: MemoryMailSender;
};
```

  `handle` is `requestHandlerFor(TEST_COMMIT, mail)`
  (`tests/fixtures/running-commit.ts`).
- `tests/in-page-facade.ts`: `inProcessFetch` reaches a
  `mailHandler()` of its own (one per call) instead of
  `handleRequest`; no other route's behavior changes. It
  also exports
  `inPageMailClient(adapter): { readonly client: Client;
  readonly sender: MemoryMailSender; readonly mail: Mail }`
  for T1.8.
- The replay builds its handler with
  `mailOf(new MemoryMailSender(), REPLAY_ORIGIN)` and
  awaits `supervisor.settled()` after each exchange, so
  supervised work never crosses into the next one.

- [ ] **Step 1: Red tests** `tests/mail.test.ts`:
  - 'a counter admits its limit, then refuses':
    `caps.forgot` admits `'a'` `FORGOT_MAIL_LIMIT` times,
    then refuses `'a'` and still admits `'b'`; with the
    `now` stub advanced past `MAIL_CAP_WINDOW_MS` it
    admits `'a'` again.
  - 'the three counters are independent': exhausting
    `forgot` for `'a'` leaves `invitation` and `resend`
    admitting `'a'`.
  - 'settled waits for supervised work, and a failure is
    logged by label and request id': one work resolves on
    a deferred, one rejects; `settled()` resolves only
    after the deferred; `tests/fixtures/console-capture.ts`
    records one `console.error` naming the label and the
    request id.
  - 'a memory sender records in order and answers as
    told'.
  (A mail door through `handleRequest` answering 500 is
  pinned in T1.6, at the first door.)
- [ ] **Step 2:** `EDIT_LOOP tests/mail.test.ts`.
  Expected: FAIL (no module).
- [ ] **Step 3: Implement** as above.
- [ ] **Step 4:** `EDIT_LOOP` on `tests/mail.test.ts`,
  `tests/api-status.test.ts`,
  `tests/request-header-states.test.ts`,
  `tests/api-documentation-replay.test.ts`,
  `tests/api-documentation-determinism.test.ts`, and one
  in-page client file (`tests/adapters-members.test.ts`).
  Expected: PASS.
- [ ] **Step 5: Commit** `Carry mail through the API's handler`;
  `GATE`.

### T1.2: The listener's door, boot's env, the outbox

Agent `architect`, `writes`. Depends: T1.1.

**Files:**
- Create: `server/mail-env.ts`, `server/mail-outbox.ts`,
  `tests/mail-env.test.ts`, `tests/mail-outbox.test.ts`
- Modify: `server/http-server.ts` (`HttpListenOptions`
  `:109-120`; the status special case `:815-820`;
  `listenHttp` `:895-938`), `server/boot.ts` (`boot` and
  `main`; read the mail env right after `readListenEnv`,
  `:64-90`, before `connectPostgres`),
  `tests/browser/fixtures.ts` (`startOrigin` `:262-288`
  and its `Origin`), every other `listenHttp` caller:
  `tests/api-work-orders-query.test.ts`,
  `tests/http-server.test.ts`, `tests/pg-boot.test.ts`,
  `tests/http-throttle.test.ts`,
  `tests/http-static-directory-index.test.ts`,
  `tests/http-static-json.test.ts`; and
  `tests/fa-prefix.test.ts` (`PINS`), and
  `tests/server-main.test.ts`

**Interfaces:**
- `HttpListenOptions` gains `readonly mail: Mail`
  (required). `listenHttp`'s default handler becomes
  `requestHandlerFor(options.commit, options.mail)`; the
  status special case goes, since that handler holds the
  commit. `close()` awaits the shutdown, then
  `options.mail.supervisor.settled()`.
- `startOrigin` builds
  `mailOf(new MemoryMailSender(), MAIL_TEST_ORIGIN)` per
  origin, and `Origin` gains
  `readonly sender: MemoryMailSender`. A browser test
  follows a recorded link by its path and fragment on the
  origin's own `baseUrl`: `baseUrl + url.pathname +
  url.hash`.
- Produces, in `server/mail-env.ts`:

```ts
export type MailTransport =
    | { readonly kind: 'outbox'; readonly directory: string }
    | { readonly kind: 'provider'; readonly apiKey: string };
export interface MailEnv {
    readonly transport: MailTransport;
    readonly from: string;
    readonly publicOrigin: string;
}
export const NO_PROVIDER_ADAPTER =
    'this build has no mail provider adapter';
// Every name required, none defaulted. A refusal names
// the variable and its rule, never its value.
export function readMailEnv(read: EnvReader): MailEnv;
// The sender for a transport. Until T1.12, 'provider'
// throws NO_PROVIDER_ADAPTER.
export function mailSenderFor(env: MailEnv): MailSender;
```

  Rules: `FA_MAIL_TRANSPORT` is `provider` or
  `outbox:<absolute directory>`; `FA_MAIL_API_KEY` is
  required with `provider` and refused with `outbox:`
  (`'FA_MAIL_API_KEY is refused with an outbox
  transport'`); `FA_MAIL_FROM` holds one `@` with text on
  each side; `FA_PUBLIC_ORIGIN` equals
  `new URL(value).origin` (no path, query, fragment, or
  trailing slash), its scheme `https:`, or `http:` only
  for `localhost`, `127.0.0.1`, or `[::1]`.
- Produces, in `server/mail-outbox.ts`:

```ts
// One file per message, <identifier>.txt: From, To, and
// Subject lines, a blank line, the text. Creates the
// directory on first write. A failed write is
// 'unreachable', its reason the error's name, never its
// message (which may hold the path).
export function outboxMailSender(
    directory: string,
    from: string,
): MailSender;
```

- `main` builds `mailOf(mailSenderFor(env),
  env.publicOrigin)` and hands it to `boot`, which passes
  it to `listenHttp`. Boot logs `{ mailTransport:
  env.transport.kind }` once, and nothing else of the
  mail env.

- [ ] **Step 1: Red tests.**
  - `tests/http-server.test.ts`: 'close awaits
    supervised work' (Review Focus 5): a `Mail` whose
    supervisor runs one work pending on a deferred;
    `close()` stays pending until the deferred resolves.
    (That the listener's handler reaches the mail is
    pinned at its first door, T1.9's browser test.)
  - `tests/mail-env.test.ts`, one `Deno.test` per
    refusal, each asserting the thrown message names the
    variable and holds no part of the offending value:
    each of the four names missing; `FA_MAIL_TRANSPORT`
    of `smtp`; `outbox:relative/dir`; `outbox:` with
    `FA_MAIL_API_KEY` set; `provider` without a key;
    `provider` with a key throws `NO_PROVIDER_ADAPTER`
    from `mailSenderFor`; `FA_PUBLIC_ORIGIN` of
    `http://fusionangle.com`, `https://fusionangle.com/`,
    `https://x.test/path`, `https://x.test?q`,
    `https://x.test#f`. Accepted: `http://localhost:8080`
    and `https://fusionangle.com`.
  - `tests/mail-outbox.test.ts`, under
    `tests/fixtures/scratch-directory.ts`: one message
    writes one file holding the four parts; two write
    two; an unwritable path answers `unreachable`.
  - `tests/fa-prefix.test.ts`: a pin for each of the
    four names.
  - `tests/pg-boot.test.ts`: boot with a mail name unset
    refuses before it connects; with all four, it
    listens.
- [ ] **Step 2:** `EDIT_LOOP` each memory file.
  Expected: FAIL.
- [ ] **Step 3: Implement**; give every `listenHttp`
  caller a `mail`.
- [ ] **Step 4:** `EDIT_LOOP` the files above and
  `tests/server-main.test.ts`,
  `tests/http-throttle.test.ts`,
  `tests/http-static-json.test.ts`,
  `tests/http-static-directory-index.test.ts`,
  `tests/api-work-orders-query.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `Boot the listener with mail from the env`;
  `GATE`; `./bin/test postgres` (for `pg-boot`).
  Expected: exit 0.

### T1.3: Every launcher carries the mail env

Agent `planner`, `writes`. Depends: T1.2.

**Files:** `bin/build` (`--allow-env`, `:164-173`),
`bin/develop` (`ALLOW_ENV`, `:65-80`; its env for the
server; prints the outbox path with the seeded sign-ins),
`compose.yaml` (the `server` service, `:50-70`: three
mail names and the outbox mount), `bin/compose-lib`
(`mint_compose_env`: mints `FA_MAIL_OUTBOX_DIRECTORY`
with `mktemp -d` under `$TMPDIR` and exports it with
`FA_MAIL_FROM` and `FA_PUBLIC_ORIGIN=http://localhost:$1`),
`bin/deploy` (`--local` prints the outbox path with the
sign-ins), `bin/measure` (its local sweep's env list,
`:75`), `bin/serve` (`--help` names the four), and the
script tests that pin those lists:
`tests/develop-cli.test.ts`, `tests/deploy-cli.test.ts`,
`tests/measure-cli.test.ts`, `tests/serve-cli.test.ts`,
`tests/clean-tree-cli.test.ts` if its stand-ins read the
env.

Census of every place the boot env is named:

```bash
grep -rn "FA_JWT_HMAC_SIGNING_KEY" bin compose.yaml \
    Dockerfile tests --include=* | grep -v "^tests/hmac"
```

Each hit that hands the serving process its env gains
the mail names; a hit for seed or wipe alone does not
(they read no mail). Compose's `server` service takes
`FA_MAIL_TRANSPORT: outbox:/fa-outbox`,
`FA_MAIL_FROM: ${FA_MAIL_FROM:?required}`,
`FA_PUBLIC_ORIGIN: ${FA_PUBLIC_ORIGIN:?required}`, and a
volume `${FA_MAIL_OUTBOX_DIRECTORY:?required}:/fa-outbox`.
No compose value is defaulted. Compose interpolates
every service, so the local seed and wipe runs
(`bin/postgres-seed`, `bin/postgres-wipe`) need the three
in their environment too, as they already need `FA_PORT`
(T1.11 says so in AGENTS.md). `FA_MAIL_API_KEY` appears
in no compose file and no script: Render's service env
is set outside the tree.

- [ ] **Step 1: Red tests**: each script test above gains
  the assertion that its child's env or allow-list names
  `FA_MAIL_TRANSPORT`, `FA_MAIL_FROM`, `FA_PUBLIC_ORIGIN`
  (and `bin/build`'s allow-list names `FA_MAIL_API_KEY`
  too); `tests/develop-cli.test.ts` pins that the printed
  sign-in block names the outbox directory.
- [ ] **Step 2:** `EDIT_LOOP` each. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `EDIT_LOOP` each. Expected: PASS.
- [ ] **Step 5: Commit** `Pass the mail env through every launcher`;
  `GATE`.

### T1.4: Freeze the address on the PII PUT

Agent `planner`, `writes`. Depends: G1.

**Files:**
- Modify: `api/routes.ts` (`route('identities/:id/pii')`'s
  `put`, `:3906-3909`; add `putIdentityPii` beside
  `postIdentityPiiDocumentOp`, `:2674-2695`),
  `tests/api-pii-tombstone.test.ts` (`:209` 'DELETE-PUT
  is live again at three pairs'; the edit at `:305-311`
  sends `EDITED_EMAIL`), and each test the census names
- Test: `tests/pii-address-freeze.test.ts` (new)

**Interfaces:**
- Produces, in `api/routes.ts`:

```ts
export const ADDRESS_FROZEN =
    'the address cannot be changed here';
// The route's PUT: refuses 409 ADDRESS_FROZEN when the
// body's normalized email differs from the slot's live
// address ('' when the head is absent, a DELETE, or a
// PUT of ''), then writes as postIdentityPiiDocumentOp.
// It reads no other identity, so the answer never
// depends on whether the address is in use.
export async function putIdentityPii(
    db: DbAdapter,
    id: Id,
    body: Record<string, unknown>,
    actor: Id,
    messagePair: MessagePair | undefined,
): Promise<IdentityPiiEntity>;
```

  `postIdentityPiiDocumentOp` is unchanged: the seed and
  `seedIdentityPii` keep writing first addresses through
  it.

- [ ] **Step 1: Red tests**, `tests/pii-address-freeze.test.ts`
  (an organization admin token and a co-member, as
  `tests/api-identity-fence.test.ts` sets them up):
  - 'the identity cannot change its own address': self
    PUT with a new address answers 409 `{ error:
    ADDRESS_FROZEN }`; the head is unchanged.
  - 'a co-member organization admin is answered the same
    bytes whether or not the address is in use': two PUTs
    on one co-member, one to an address another identity
    holds and one to a fresh address; equal status and
    equal body.
  - 'name, phone, and bio stay editable': same address,
    new name, answers 200 and the GET reads the name.
  - 'after a DELETE, only an empty address lands': PUT
    with `'x@example.com'` answers 409; PUT with `''`
    lands.
  - 'a service co-member takes no address': PUT with an
    address answers 409; with `''` lands.
  - 'the members statement cannot reach an existing
    identity's PII': POST `organizations/:id/memberships/`
    `kind: 'human'` with an existing identity's id is
    refused and `ownerPairsOf(db)` gains no row.
  - 'a case variant of the live address is the same
    address': `'ANN@example.com'` over
    `'ann@example.com'` answers 200.
- [ ] **Step 2:** `EDIT_LOOP tests/pii-address-freeze.test.ts`.
  Expected: FAIL (200/201 where 409 is wanted).
- [ ] **Step 3: Implement**; the route's `put` calls
  `putIdentityPii`.
- [ ] **Step 4: Census and sweep** the tests that change
  an address through the wire PUT:

```bash
grep -rln "/pii'" tests --include=*.ts \
    | xargs grep -ln "method: 'PUT'\|'PUT'"
```

  Per hit: an edit whose test is about the address's
  change is retired by spec §"The address freeze" (the
  DELETE-PUT case at `tests/api-pii-tombstone.test.ts:209`
  keeps its three-pair count and lands `email: ''`);
  every other edit keeps the address it read. Keep every
  other assertion.
- [ ] **Step 5:** `./bin/generate-api-documentation`
  (the PII PUT's answers gain 409); `EDIT_LOOP` each
  swept file. Expected: PASS.
- [ ] **Step 6: Commit** `Freeze the address on the PII PUT`;
  `GATE`.

### T1.5: The ticket document and its verdict

Agent `architect`, `writes`. Depends: G1.

**Files:**
- Create: `api/password-tickets.ts`,
  `tests/password-tickets.test.ts`

**Interfaces:**
- Consumes: `deriveCredentialHeadsFor`,
  `latestPasswordCredential` (T0.1); `deriveIdentityPii`,
  `identityPrefixFor` (`api/derive-identity-spine.ts`);
  `generateSecret` (`shared/secret.ts:14-16`); the sha256
  hex `deriveAuthorizationCodeId` uses.
- Produces, in `api/password-tickets.ts`:

```ts
export const PASSWORD_TICKETS_PATH =
    '/authentication/password-tickets/';
export const FORGOT_TICKET_LIFETIME_SECONDS = 60 * 60;
export interface PasswordTicket {
    readonly token: string;   // never stored
    readonly name: string;    // sha256(token), hex
}
export async function mintPasswordTicket(): Promise<PasswordTicket>;
export async function passwordTicketNameOf(
    token: string,
): Promise<string>;
// The ticket PUT, a handler genesis:
// { identity_id, expires_at }.
export function passwordTicketSibling(
    name: string,
    identityId: Id,
    expiresAt: string,
): ParentSibling;
export type TicketRefusal =
    | 'unknown' | 'spent' | 'expired' | 'superseded'
    | 'no-address';
export type TicketVerdict =
    | { readonly kind: 'refused'; readonly reason: TicketRefusal }
    | {
        readonly kind: 'live';
        readonly identityId: Id;
        readonly ticketHeadId: Id;
        readonly piiHeadId: Id;
        readonly pii: IdentityPiiEntity;
    };
// Reads the ticket head, the identity's credential heads,
// its identity document, and its PII head. Live only when
// the head is a PUT; its expires_at is after requestAt
// (the redeeming request's stamp, never a second clock
// read); no password credential of its identity landed
// after it by (response_at, pair id); and the identity is
// a person whose PII head is a PUT with a non-empty email.
export async function judgePasswordTicket(
    db: DbAdapter,
    name: string,
    requestAt: string,
): Promise<TicketVerdict>;
```

  And in `api/mail-messages.ts` (new here; T1.6 adds the
  messages):

```ts
// <origin>/auth/set-password.html#token=<token>[&name]
export function setPasswordLinkOf(
    publicOrigin: string,
    token: string,
    nameBlank: boolean,
): string;
// <origin>/auth/
export function signInLinkOf(publicOrigin: string): string;
```

- [ ] **Step 1: Red tests** `tests/password-tickets.test.ts`,
  each landing tickets with
  `runStateWrite(db, { kind: 'events', context, siblings:
  [passwordTicketSibling(…)] })` over a seeded person:
  - 'a fresh ticket is live' (and its `pii` is the head's);
  - 'unknown' for a name never written;
  - 'spent' after a latched DELETE of the head;
  - 'expired' at `requestAt` equal to `expires_at` and
    after it, live one microsecond before;
  - 'superseded' once `seedIdentityCredential` lands a
    password credential after the ticket; still live when
    the credential landed before it;
  - 'no-address' for a service identity, a person with no
    PII, a PII DELETE head, and a PII of `email: ''`;
  - 'the ticket's stored pair holds no token': the token
    string appears in no column of `ownerPairsOf(db)`;
  - 'the link carries the token in the fragment':
    `setPasswordLinkOf('https://fusionangle.com', 't',
    true)` is
    `'https://fusionangle.com/auth/set-password.html#token=t&name'`,
    and without the hint ends `#token=t`.
- [ ] **Step 2:** `EDIT_LOOP tests/password-tickets.test.ts`.
  Expected: FAIL (no module).
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `EDIT_LOOP`. Expected: PASS.
- [ ] **Step 5: Commit** `Add the password ticket and its verdict`;
  `GATE`.

### T1.6: Forgot password

Agent `planner`, `writes`. Depends: T1.1, T1.4, T1.5.

**Files:**
- Create: `api/forgot-password.ts`,
  `tests/api-forgot-password.test.ts`
- Modify: `api/mail-messages.ts`, `api/request-auth.ts`
  (`AUTHENTICATION_ROUTES`, `:43-47`, and its comment),
  `api/api.ts` (a third arm beside the two doors,
  `:1343-1372`), `api/routes.ts` (the route
  `authentication/password-tickets/` offering `post`;
  its `WRITE_RESPONSE_SPECS` row `conditional: 'none'`
  beside `:3280-3281`), `server/throttle.ts`
  (`isAuthThrottlePath`, `:12-18`),
  `tests/http-throttle.test.ts`,
  `web-app/app/api-documentation-story.ts` (a sample)

**Interfaces:**
- Produces, in `api/mail-messages.ts`:

```ts
export function forgotPasswordMessage(
    to: string,
    link: string,
): MailMessage;
```

- Produces, in `api/forgot-password.ts`:

```ts
// The door. Validates ({ email: string } and no other
// key, else 400), counts the normalized address in
// mail.caps.forgot (429 past it), schedules the work,
// and answers 202 {} before any read.
export function postPasswordTicketRequest(
    adapter: DbAdapter,
    mail: Mail,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
): Response;
```

  The supervised work, labelled `'password ticket'`,
  with `seed.requestId`: find the identity by
  `identityByEmail(await deriveIdentityPiiRows(adapter),
  normalized)`; when it names a person with a live
  address, mint a ticket expiring at
  `seed.requestAt + FORGOT_TICKET_LIFETIME_SECONDS`,
  form the received POST pair (`formWriteMessagePair`,
  requester `SYSTEM_MEMBER_ID`, `responseStatus: 202`,
  `responseBody: {}`, the seed's header fields and body
  bytes) and land it with the ticket in one
  `runStateWrite({ kind: 'siblings', received,
  siblings: [ticket], reader: { sees: 'whole' }, answer:
  { kind: 'received' } })`; then send
  `forgotPasswordMessage(pii.email,
  setPasswordLinkOf(mail.publicOrigin, token,
  pii.name === ''))`; then log
  `console.info('password ticket request', { requestId,
  outcome })`, where `outcome` is `'no-match'`,
  `'sent'`, `'refused'`, or `'unreachable'`. A statement
  that does not land is logged as `'not-landed'` and
  sends nothing. Never log the address or the link.
- `isAuthThrottlePath` admits
  `authentication/password-tickets`.

- [ ] **Step 1: Red tests** `tests/api-forgot-password.test.ts`
  (through `mailHandler()`; each awaits
  `mail.supervisor.settled()` before reading the sender
  or the ledger):
  - 'the answer is the same whether or not the address
    names anyone': two POSTs, a seeded address and an
    unknown one; equal status (202), equal body bytes
    (`{}`), equal sorted header names; the sender holds
    one message, to the seeded address, whose text holds
    a link starting
    `https://fusionangle.test/auth/set-password.html#token=`;
    `ownerPairsOf(db)` gains rows for the first request
    only (no pair names the second's request id).
  - 'a removed address, a service identity, and no match
    land nothing and send nothing' (Review Focus,
    removed address).
  - 'the link's origin is the configured one whatever
    Host the request carried': the request carries
    `Host: evil.example`; the link starts with the
    `mailHandler` origin.
  - 'the forgot counter refuses past its limit, for an
    address that names no one as for one that does':
    `FORGOT_MAIL_LIMIT + 1` POSTs each; the last 429.
  - 'a malformed body is 400': no `email`, a number, an
    extra key.
  - 'any other verb is 405 with Allow: POST'.
  - 'through handleRequest the door answers 500':
    `handleRequest` (no mail) answers 500 and logs
    `NO_MAIL`.
  - 'the takeover': as an organization admin, PUT a
    co-member's PII with a new address (409, from T1.4),
    then POST forgot for that address: 202; the sender
    holds no message; `ownerPairsOf(db)` holds no ticket
    whose body names the co-member.
  - `tests/http-throttle.test.ts`: the new path shares
    the five-per-minute per-client-address limit.
- [ ] **Step 2:** `EDIT_LOOP` both files. Expected: FAIL.
- [ ] **Step 3: Implement**; add a sample for
  `POST authentication/password-tickets/` to the story;
  `./bin/generate-api-documentation`.
- [ ] **Step 4:** `EDIT_LOOP` both files and
  `tests/api-documentation-catalog.test.ts`,
  `tests/request-auth*.test.ts` (whichever pins the
  exempt set). Expected: PASS.
- [ ] **Step 5: Commit** `Answer forgot password with a mailed link`;
  `GATE`.

### T1.7: The `set-password` redemption

Agent `architect`, `writes`. Depends: T1.6.

**Files:**
- Modify: `api/message-pair.ts` (`ParentSibling`,
  `:934-940`; `formSiblingPair`, `:1265-1313`),
  `api/authentication.ts` (`postAuthorize`'s switch,
  `:1881-1915`; `wireGrantError`, `:166-179`; export
  `AUTHORIZATION_CODES_PATH`'s value for siblings),
  `shared/password-hash.ts`
- Test: `tests/api-set-password.test.ts` (new)

**Interfaces:**
- `ParentSibling` gains
  `readonly responseFields?: readonly FieldLine[]`,
  absent meaning no extra line, as
  `WriteMessagePairInput.responseFields` reads;
  `formSiblingPair` forms a PUT's response with them.
- Produces, in `shared/password-hash.ts`:
  `export const NEW_PASSWORD_MIN_LENGTH = 15;`
  (code points, `[...password].length`).
- Produces, in `api/authentication.ts`, beside
  `authorizePassword`:

```ts
// method 'set-password': Basic <token>:<new password>.
async function authorizeSetPassword(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<AuthorizeResult>;
```

  Order, all outside any transaction: S256 challenge
  (400); Basic parse and the password's length against
  `NEW_PASSWORD_MIN_LENGTH` (400 `'a new password is at
  least 15 characters'`); `judgePasswordTicket(adapter,
  await passwordTicketNameOf(basic.userId),
  seed.requestAt)`, every refusal the one 401
  with internal error `'invalid ticket'` (added to
  `wireGrantError`'s `invalid_grant` set; the arm logs
  the reason by kind); the name rule on the live
  verdict (`body.name` a non-empty trimmed string exactly
  when `pii.name === ''`, else 400 `'a name is required'`
  or `'the name is already set'`); `hashPassword` once.
  Then, per attempt (at most `MAX_TOKEN_WRITE_ATTEMPTS`):
  re-judge (a refusal now is the 401), read
  `tokenHeadsFor(adapter, identityId)`, and land one
  `runStateWrite(adapter, grantWrite(authPair, [
  credential, code, ticketDelete, ...pii?,
  ...revocations]))` where:
  - `authPair` = `formAuthMessagePair(seed, body,
    identityId, undefined, …, [authentication-info
    code="…"])`, as `authorizePassword` forms it;
  - `credential` = PUT
    `/identities/<id>/credentials/<generateIdentifier()>`,
    state `{ id: cid, ...validateIdentityCredentialEntity({
    identity_id, kind: 'password', status: 'set', at:
    seed.requestAt }) }`, `responseFields:
    [verifierLine(hashed)]`, handler genesis;
  - `code` = PUT at the authorization-codes path, name
    `deriveAuthorizationCodeId(code)`, state as
    `authorizePassword`'s `codeBody`, handler genesis;
  - `ticketDelete` = DELETE at `PASSWORD_TICKETS_PATH`,
    in-order on `ticketHeadId`;
  - `pii`, only when the name was blank = PUT
    `identityPrefixFor(id)`/`pii`, state `{ name, email,
    phone, bio }` with every key but `name` from the
    verdict's `pii`, in-order on `piiHeadId`;
  - `revocations` = for each chain holding a jti whose
    head action is `'issued'`, `revocationAppends(…,
    chainId, identityId, seed.requestAt)` mapped through
    `tokenSiblingOf`.
  A `stale` or `refused` answer retries; three spent
  attempts answer 409 `'set-password contended'`. On
  `land`, answer as `authorizePassword` does (200,
  `authentication-info: code=`).

- [ ] **Step 1: Red tests** `tests/api-set-password.test.ts`
  (a ticket minted through the forgot door of T1.6 under
  `mailHandler()`, the token read from the sender's link;
  then authorize, then the `authorization_code` grant):
  - 'the link sets the password': the new password signs
    in (200), the old one is 401.
  - 'a second redemption is 401 and stores nothing'.
  - 'two concurrent redemptions land one credential'
    (Review Focus 1): `Promise.all` of two; statuses are
    `[200, 401]` in some order; one new credential head.
  - 'an expired ticket is 401': `setClockForTest` past
    `expires_at` for the redeeming request.
  - 'an earlier ticket after a later one was redeemed is
    401'.
  - 'a blank name is required and lands': an identity
    whose PII name is `''` (`seedPersonIdentity` with
    `name: ''`): without `name` 400, nothing stored; with
    `name: 'Ann Lee'` 200, the PII head's name is
    `'Ann Lee'`, its email unchanged, its requester the
    identity; the access token's `name` claim is
    `'Ann Lee'`.
  - 'a named identity refuses name': 400.
  - 'the redemption ends the other sessions': sign in
    first (session A); redeem; A's refresh answers 401;
    the new session's refresh answers 200.
  - 'a short password is 400 and stores nothing':
    14 characters.
  - 'a colon and non-ASCII password sets' (Review
    Focus 3).
  - 'no column fa_api reads holds the token, and no
    served answer carries a verifier': the token appears
    in none of the twelve `VISIBLE_PAIR_COLUMNS` of any
    `ownerPairsOf(db)` row; no response of the flow has
    `authentication-info: secret=`.
  - 'a refused ticket is the uniform 401': unknown,
    spent, expired, superseded, and no-address tickets
    answer the same status and body
    `{ "error": "invalid_grant" }`.
- [ ] **Step 2:** `EDIT_LOOP tests/api-set-password.test.ts`.
  Expected: FAIL (`unsupported method: set-password`).
- [ ] **Step 3: Implement**;
  `./bin/generate-api-documentation` (the authorize
  door's method list).
- [ ] **Step 4:** `EDIT_LOOP` the new file,
  `tests/api-authentication-authorize.test.ts`,
  `tests/state-write.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `Redeem a ticket at authorize: set-password`;
  `GATE`.

### T1.8: The client's `postPasswordSetting`

Agent `planner`, `writes`. Depends: T1.7.

**Files:** `client/authentication.ts` (beside
`postPasswordLogin`, `:111-169`),
`tests/client-password-setting.test.ts` (new).

**Interfaces:**

```ts
// The holder of a set-password link: authorize with
// method 'set-password', then the code grant. Null on a
// 401 from either door (the link is no longer valid); a
// 400 throws RequestError, whose status and error the
// page reads (the name rule, the minimum).
export async function postPasswordSetting(
    ctx: RequestContext,
    token: string,
    password: string,
    name: string | undefined,
): Promise<SessionCredentials | null>;
```

`name` is sent as the body key only when it is a string.

- [ ] **Step 1: Red tests** over `inPageMailClient(db)`
  (T1.1), the token taken from its sender's link after
  `mail.supervisor.settled()`: a link from forgot sets the
  password and answers credentials whose access token
  verifies; a spent token answers `null`; a missing name
  for a blank identity throws `RequestError` with status
  400.
- [ ] **Step 2:** `EDIT_LOOP`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `EDIT_LOOP`. Expected: PASS.
- [ ] **Step 5: Commit** `Add the client's password-setting verb`;
  `GATE`.

### T1.9: Forgot mode and the set-password page

Agent `planner`, `writes`. Depends: T1.2, T1.8.

**Browser tasks are red-first by commit.** A browser
test runs only on a clean tree, so the red test is its
own commit: write it, commit it (`GATE` passes; it only
types), run `./bin/test browser` and see the new file
fail for the reason it names, then implement and commit.
"Red on the branch is fine"; the stage squash folds both.

**Files:**
- Create: `web-app/auth/set-password.html`,
  `web-app/auth/set-password.ts`,
  `tests/browser/set-password.test.ts`
- Modify: `web-app/auth/index.ts` (a third mode beside
  sign-in and sign-up; the SP-6 notice stays),
  `web-app/app/page-registry.ts` (the `'set-password'`
  entry, beside `auth`, `:350-360`),
  `web-app/pages-auth.css` (or wherever
  `pages-auth` lives; classes only), and any test that
  counts registry pages or HTML files

**The page, per spec §Pages:** read `token` and the
`name` hint from `location.hash`, then
`history.replaceState` without the fragment before any
request; with no token, show the refusal at once (Review
Focus 4). Ask for a name when hinted, and the password
twice; check `NEW_PASSWORD_MIN_LENGTH` and the match
before sending. Call `postPasswordSetting`; persist as
sign-in does (`putSessionCredentials`,
`putSessionToken`); navigate to `invitations` when the
session reaches no organization, else to the dashboard.
On `null`: "This link is no longer valid. Ask for a new
one." with a link to `auth/index.html` in forgot mode. On
a 400 naming the name rule, show or hide the name field
and ask again. The forgot mode's one field is the
address; on 202 it says, whatever the address, "If an
account uses that address, a link to set a password is
on its way." Presenters return `SafeHtml`; no inline
style.

- [ ] **Step 1: Red test** `tests/browser/set-password.test.ts`
  over `startOrigin` (its `sender` from T1.2):
  - 'forgot, the link, a new password, the dashboard':
    sign-in page → forgot mode → a seeded address →
    the notice; the test reads the link from
    `origin.sender.messages`, opens `baseUrl +
    pathname + hash`, types a 15-character password
    twice, lands on the dashboard, and `location.hash`
    is `''`; then signs out and signs in with the new
    password.
  - 'a spent link shows the refusal and the way to ask
    again'.
  - 'a page with no token sends nothing': the page's
    network log (CDP `Network`) holds no `/api/`
    request after load.
  - 'a short or mismatched password is refused before
    sending'.
- [ ] **Step 2: Commit** `Pin forgot password and the set-password page`;
  `GATE`; `./bin/test browser`. Expected: the new file
  FAILS (no forgot mode, no page); no other file fails.
- [ ] **Step 3: Implement** the page, the mode, and the
  registry entry.
- [ ] **Step 4: Commit** `Add forgot password and the set-password page`;
  `GATE`; `./bin/test browser`. Expected: exit 0. A red
  run: amend this commit with the fix, then rerun.

### T1.10: The Members detail address is read-only

Agent `planner`, `writes`. Depends: T1.2, T1.4.
Red-first by commit, as T1.9.

**Files:** `web-app/members/detail.ts` (the PII draft,
`:540-600`), `web-app/app/presenters/human-member-detail.ts`
(the email field), `client/members.ts`
(`putHumanMember`'s PII hop, `:268-273`: sends the held
address), `tests/browser/member-address.test.ts` (new).

- [ ] **Step 1: Red test** `tests/browser/member-address.test.ts`:
  an organization admin opens a co-member's detail page;
  the address is shown and no `input` or `textarea`
  carries it; changing the name and saving succeeds, and
  a GET of the co-member's PII reads the old address and
  the new name.
- [ ] **Step 2: Commit** `Pin the read-only member address`;
  `GATE`; `./bin/test browser`. Expected: the new file
  FAILS (an editable address input).
- [ ] **Step 3: Implement**: the address renders as text;
  the draft carries the held address unchanged.
- [ ] **Step 4: Commit** `Show the member's address read-only`;
  `GATE`; `./bin/test browser`. Expected: exit 0.

### T1.11: Stage 1 docs

Agent `coder`, `writes`. Depends: T1.3, T1.9, T1.10.

- [ ] `ARCHITECTURE.md`: required env (`:49-52`) gains
  `FA_MAIL_TRANSPORT`, `FA_MAIL_API_KEY` (provider only),
  `FA_MAIL_FROM`, `FA_PUBLIC_ORIGIN`; the address is
  frozen on the PII PUT (who can still DELETE it, and
  that a DELETE ends sign-in until "A verified change of
  a person's address" ships); the KNOWN seams "A raw dump
  still has verbatim auth messages" (the set-password
  request's secrets hold the spent token and the new
  password) and the throttle seam (the new path and the
  mail caps, all per process).
- [ ] `SCHEMA.md` `## Secrets`: a ticket is named by the
  sha256 of its token and holds `{ identity_id,
  expires_at }`; no token at rest while live.
- [ ] `API.md`: the bearer-exempt set (`:120-131`) gains
  `authentication/password-tickets/`; dispatch gains its
  arm; the authorize door's methods gain `set-password`.
- [ ] `AGENTS.md` `### Required env is never logged`
  (`:838`): the four names, `FA_MAIL_API_KEY` secret;
  `### Operator seed and wipe`: a compose run on its own
  also needs `FA_MAIL_FROM`, `FA_PUBLIC_ORIGIN`, and
  `FA_MAIL_OUTBOX_DIRECTORY`; the `./bin/develop`
  paragraph: the outbox path prints with the sign-ins.
- [ ] `README.md`'s env line.
- [ ] `TEST-PLAN.md`: A2's page count 25 → 26 at `:784`
  and `:791`, `auth/set-password.html` named; new B cases
  for forgot password and set-password; the Members
  detail case shows the address read-only.
- [ ] **Commit** `Document the mail seam and the ticket`;
  `GATE`.

### R1: Segment review, Stage 1

Agent `architect`, `read-only`. Depends: T1.11.

Review `git diff $(cat $TMPDIR/first-sign-in/stage1-base)..HEAD`
against spec "Stage 1's oracle" line by line and every
anti-goal. Check in particular: nothing is read before
the forgot answer; every refusal of a ticket is one 401
judged before the name rule; no log line holds an
address, token, or link; the token is in no
`fa_api`-visible column; every mail name is required;
boot refuses `provider`; the redemption is one statement
with every latch; no transaction body awaits anything but
row ops; `MemoryMailSender` is reachable from no boot
path. APPROVE or numbered findings.

### F1: Fix round, Stage 1

As F0, against R1.

### Q1: Squash Stage 1 (without the adapter); Layer 1

Agent `coder`, `writes`. Depends: R1 approves.

- [ ] `git reset --soft "$(cat $TMPDIR/first-sign-in/stage1-base)"`;
  commit `Let a person set a password from a mailed link`.
- [ ] `./bin/test validate`. Expected exit 0.
- [ ] `./bin/test browser`. Expected exit 0 (Stage 1's
  Layer 2 oracle; G2's unit gate repeats it).
- [ ] `git rev-parse HEAD > $TMPDIR/first-sign-in/stage2-base`.

### T1.12: The provider adapter

Agent `planner`, `writes`. Depends: Q1. **Blocked:
operator names the vendor.** Nothing depends on it but A2.

**Files:**
- Create: `server/mail-provider.ts`,
  `tests/mail-provider.test.ts`
- Modify: `server/mail-env.ts` (`mailSenderFor`'s
  `provider` arm; `NO_PROVIDER_ADAPTER` goes),
  `tests/mail-env.test.ts`, `ARCHITECTURE.md` (the
  vendor, its retention window, the sending domain's
  SPF/DKIM/DMARC as operator steps outside the tree)

**Interfaces:**

```ts
export const MAIL_ATTEMPTS = 3;
export const MAIL_ATTEMPT_TIMEOUT_MS = 10_000;
export const MAIL_BACKOFF_BASE_MS = 250;
export const MAIL_BACKOFF_CAP_MS = 2_000;
// The vendor's HTTP API through platform fetch. Every
// attempt carries AbortSignal.timeout; a retryable
// answer (timeout, network error, 429, 5xx) waits a
// full-jitter backoff capped at MAIL_BACKOFF_CAP_MS. A
// 4xx other than 429 is 'refused'; attempts spent are
// 'unreachable'. Each reason is ours and names the
// attempt count; none holds the address, the text, or
// the key. The vendor's names stay in this file.
export function providerMailSender(input: {
    readonly apiKey: string;
    readonly from: string;
    readonly endpoint: string;
    readonly fetch: typeof fetch;
    readonly sleep: (ms: number) => Promise<void>;
}): MailSender;
```

Every key is required: `mailSenderFor` passes the
vendor's endpoint (a constant in this file),
`globalThis.fetch`, and a `setTimeout` sleep; the test
passes the stub server's URL and a recording sleep.

- [ ] **Step 1: Red tests** against a stub `Deno.serve`
  on port 0 (closed in a `finally`): one message
  accepted → `sent`, one attempt; one refused (the
  vendor's 4xx) → `refused`, one attempt; one that never
  answers → `unreachable` after `MAIL_ATTEMPTS`, each
  attempt aborted by its timeout (a `sleep` stub records
  the backoffs, each ≤ the cap); a 503 then 200 → `sent`
  in two attempts; the key appears in the request's
  authorization header and in no `console` line
  (`tests/fixtures/console-capture.ts`).
  `tests/mail-env.test.ts`: `provider` with a key now
  builds a sender; the `NO_PROVIDER_ADAPTER` case goes.
- [ ] **Step 2:** `EDIT_LOOP` both. Expected: FAIL.
- [ ] **Step 3: Implement** to the vendor's documented
  send endpoint and success shape.
- [ ] **Step 4:** `EDIT_LOOP` both. Expected: PASS.
- [ ] **Step 5: Commit** `Send mail through the provider adapter`;
  `GATE`.
- [ ] **Step 6: Where it sits.** If no Stage 2 task has
  run (the tip is Q1's commit plus this one), fold it now:
  `git reset --soft "$(cat $TMPDIR/first-sign-in/stage1-base)"`,
  commit `Let a person set a password from a mailed link`,
  `./bin/test validate`, and rewrite `stage2-base` to the
  new HEAD; A2 then only verifies. Otherwise (after G2)
  it stays on the tip for A2.

---

## Stage 2: an invitation to an address

### T2.1: Invitation tests hold a handler with mail

Agent `coder`, `writes`. Depends: Q1. Green to green:
the invitation POST is not yet a mail door.

**Files:** each test that POSTs an invitation through
`handleRequest` directly (the in-page client already
holds a mail since T1.1):

```bash
grep -rlnE "method: 'POST'" tests --include=*.ts \
    | xargs grep -lE "/invitations/['\`]" \
    | xargs grep -l "handleRequest"
```

At `4860c5766`: `tests/adapters-ai-members.test.ts`,
`tests/adapters-members-union.test.ts`,
`tests/head-reads-documents.test.ts`,
`tests/adapters-members.test.ts`,
`tests/identity-invitation-absent-organization.test.ts`,
`tests/member-list-scope.test.ts`,
`tests/adapters-shared-recovery.test.ts`,
`tests/api-organization-memberships.test.ts`,
`tests/api-authentication-token.test.ts`,
`tests/api-identity-fence.test.ts`,
`tests/api-ai-agents.test.ts`,
`tests/api-organization-member-seat.test.ts`
(`tests/pg-message-plane.test.ts` and
`tests/browser/invitations.test.ts` reach their own
handlers; check each). Each swaps the invitation POST's
handler for `mailHandler().handle`. No assertion changes.

- [ ] Run `EDIT_LOOP` on each changed file. Expected:
  PASS before and after.
- [ ] **Commit** `Give invitation tests a handler with mail`;
  `GATE`.

### T2.2: The identity-creation hold

Agent `architect`, `writes`. Depends: Q1.

**Files:** `api/schema-postgres.ts` (`FA_FUNCTIONS`,
`:337-346`; `POSTGRES_FENCE`, `:363-…`), `api/db.ts`
(`Tx`, beside `holdOrganization`, `:248`),
`api/backend-postgres.ts` (beside
`ORGANIZATION_ROW_FOR_SHARE_SQL`, `:170-177`, and
`holdOrganization`, `:492-501`),
`api/backend-buffer-tx.ts` (beside `holdOrganization`,
`:431-441`), `tests/pg-fence.test.ts` (the function
list, `:1630-1650`), `tests/pg-identity-creation-hold.test.ts`
(new), `SCHEMA.md` is T2.8's.

**Interfaces:**

```sql
CREATE OR REPLACE FUNCTION fa_identity_creation_hold()
RETURNS SETOF uuid
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path FROM CURRENT
AS $$ SELECT id FROM fa_message_pairs
      WHERE path = '/migrations/' AND name = '0000-root'
      FOR UPDATE $$;
```

(`ROOT_PATH` and `ROOT_NAME`, `api/ledger-root.ts:19-20`,
interpolated as the organization bodies interpolate
theirs.) `FA_FUNCTIONS` gains
`'fa_identity_creation_hold()'`, so PUBLIC is revoked and
`fa_api` granted EXECUTE by the existing lines.

```ts
// api/db.ts, on Tx: the global hold every invitation
// POST takes before it reads PII. Postgres locks the
// ledger root FOR UPDATE through the owner's function;
// memory transactions are serial, so its twin only
// asserts a writable transaction.
holdIdentityCreation(): Promise<void>;
```

- [ ] **Step 1: Red tests.** `tests/pg-fence.test.ts`:
  the function list gains
  `['fa_identity_creation_hold', false, true]`.
  `tests/pg-identity-creation-hold.test.ts`, as
  `fa_api_compose`: a transaction that called the hold
  blocks a second caller's hold until it commits (the
  second's `pg_locks` wait, or a `lock_timeout` of 200
  ms answering `55P03`); `fa_api` holds EXECUTE on the
  function and no new right on any relation.
  `tests/identity-creation-hold.test.ts` (memory):
  `holdIdentityCreation` in a readonly transaction throws
  as `holdOrganization` does; in a readwrite one it
  resolves.
- [ ] **Step 2:** `EDIT_LOOP tests/identity-creation-hold.test.ts`.
  Expected: FAIL (no method). Postgres tests are
  red-first by commit, as T1.9's browser tests: commit
  the three files `Pin the identity-creation hold`;
  `GATE`; `./bin/test postgres`. Expected: the two pins
  FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Commit** `Add the identity-creation hold`;
  `GATE`; `./bin/test postgres`. Expected: exit 0. Red:
  amend with the fix and rerun.

### T2.3: Invite any address under the hold

Agent `architect`, `writes`. Depends: T2.1, T2.2.

**Files:** `api/invitations-domain.ts`
(`postOrganizationInvitation`, `:745-813`;
`invitationFields`, `:718-742`), `api/mail-messages.ts`
(two messages), `api/routes.ts` (the route row passes
`mail`; nothing else), `tests/api-invitation-address.test.ts`
(new), `tests/pg-races.test.ts`, and the tests that pin
the retired 404 (`grep -rn "no identity with that email"
tests`).

**Interfaces:**
- Consumes: `Mail` (T1.1), `normalizedEmail` (T0.3),
  `mintPasswordTicket`, `passwordTicketSibling`,
  `setPasswordLinkOf`, `signInLinkOf` (T1.5),
  `currentPasswordCredential`,
  `deriveCredentialHeadsFor` (T0.1),
  `Tx.holdIdentityCreation` (T2.2).
- Produces:

```ts
// api/mail-messages.ts
export function invitationMessage(
    to: string,
    link: string,
): MailMessage;           // a set-password link
export function invitationNoticeMessage(
    to: string,
    link: string,
): MailMessage;           // a sign-in link
// api/invitations-domain.ts
export const DELIVERIES_SEGMENT = 'deliveries';
// '/invitations/<membership-name>/deliveries/'
export function deliveriesPathOf(name: string): string;
// PUT <deliveriesPathOf(name)><id>, a handler genesis:
// { at, outcome }. No address, no token, and nothing
// that says whether a ticket rode the mail.
export function deliveryEventSibling(
    name: string,
    at: string,
    outcome: MailOutcome['kind'],
): ParentSibling;
```

**The handler, per spec §`POST organizations/:id/invitations/`:**

1. Outside: `requireWriteStamp`, `requireAdmin`;
   `invitationFields` (normalized); `mail.caps.invitation
   .admits(organizationId + ' ' + email)` else 429
   `'too many invitations to that address'`; a missing
   `mail` throws `NO_MAIL`.
2. Per attempt (at most three, as
   `MAX_TOKEN_WRITE_ATTEMPTS`), outside: read
   `deriveIdentityPiiRows` and predict `attach(id)` or
   `mint`. For `attach`: read the membership head and
   judge `membershipTransition` as today (`unchanged` →
   `servedHead`, no ticket, no mail, return; `refused` →
   409); read `deriveCredentialHeadsFor` and mint a ticket
   only when `currentPasswordCredential` is null. For
   `mint`: `generateIdentifier()` for the identity, and a
   ticket. Form the received pair (`operationPair`) and
   the siblings, the pending membership first (it is the
   parent the 201 answers; genesis, or in-order on the
   head read), and for `mint` the
   identity genesis `{ id, kind: 'person' }` at
   `/identities/` and the PII genesis `{ name: '', email,
   phone: '', bio: '' }` at `identityPrefixFor(id)`/`pii`,
   and the ticket (`expires_at` = the invitation's
   `expiresAt`). `formStateWrite` it.
3. In one `backed.backend.transaction('readwrite', …)`:
   `await tx.holdIdentityCreation()`; on the view, re-read
   `deriveIdentityPiiRows` (a nested read re-enters) and
   decide; when the decision differs from the
   prediction, return `'diverged'` and land nothing;
   else `return landStateWrite(view, formed)`.
   `executeLedger` takes the organization update lock
   inside it, after the hold.
4. `'diverged'` retries from 2; three diverged attempts
   answer 409 `'the invitation contended; retry'`.
5. After the commit, when the answer landed: send
   `invitationMessage(email, setPasswordLinkOf(origin,
   token, nameBlank))` when a ticket rode (`nameBlank` is
   true on `mint`, and on `attach` when the PII read has
   `name: ''`), else
   `invitationNoticeMessage(email,
   signInLinkOf(origin))`; land
   `{ kind: 'events', context: receivedPair, siblings:
   [deliveryEventSibling(name, requestAt, outcome.kind)] }`
   with `runStateWrite`, throwing if it does not land;
   `notify` as today; return the POST's answer.

- [ ] **Step 1: Red tests** `tests/api-invitation-address.test.ts`
  (through `mailHandler()`):
  - 'an invitation to a new address lands one statement':
    201; the answer's `identity_id` is fresh; the
    identity document is `{ kind: 'person' }`, the PII
    `{ name: '', email, phone: '', bio: '' }`, the
    membership pending, and a ticket names the identity,
    all with one `operation_id`; the sender holds one
    message whose link ends `&name`.
  - 'that link with a name, then sign-in, then Accept,
    makes a member the roster names': redeem with
    `name: 'Ann Lee'` (T1.7), accept through the
    identity's invitations nest, and the memberships view
    joins `invitee_name: 'Ann Lee'`.
  - 'an existing identity with a password gets a notice
    and no ticket'; 'without a password it gets a ticket'.
  - 'a case variant attaches' (Review Focus 2).
  - 'a resent POST lands nothing and sends nothing'.
  - 'a refused send lands a refused event':
    `mailHandler(() => ({ kind: 'refused', reason:
    'test' }))`.
  - 'the invitation counter answers 429 per organization
    and address, and a forgot flood does not move it'.
  - 'an already-accepted identity is 409, as today'.
  - `tests/pg-races.test.ts`: 'two organizations invite
    one new address at once': two `Promise.all` POSTs on
    the Postgres adapter; both 201; one identity whose PII
    holds the address.
- [ ] **Step 2:** `EDIT_LOOP tests/api-invitation-address.test.ts`.
  Expected: FAIL (404 for the new address). Commit both
  test files `Pin invitations to an unknown address`;
  `GATE`; `./bin/test postgres`. Expected: the race pin
  FAILS (two 404s).
- [ ] **Step 3: Implement**; retire the 404 and the tests
  that pin it (spec: "The 404 for an unknown address is
  gone"); `./bin/generate-api-documentation`.
- [ ] **Step 4:** `EDIT_LOOP` the new file and every
  `tests/api-invitation*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `Invite any address under the creation hold`;
  `GATE`; `./bin/test postgres`. Expected: exit 0.

### T2.4: The invitations view joins no name

Agent `planner`, `writes`. Depends: T2.3.

**Files:** `api/invitations-domain.ts`
(`identityKindJoin`, `:499-530`, and its callers),
`client/invitations.ts` (`SentInvitation`, `:84`,
`sentViewOf`, `:104-125`),
`web-app/app/presenters/invitation-list.ts` (`:90`,
`:103`), `tests/invitation-surfaces.test.ts` (new).

**Interfaces:**
- `identityKindJoin` joins `invitee_name` only for the
  memberships view (`accepted`, `removed`). For `pending`,
  `declined`, and `revoked` it joins `identity_kind` and
  `invitee_email`, and for `pending` also
  `latest_delivery: { at, outcome }`, the latest event by
  (response_at, id) at `deliveriesPathOf(name)`, absent
  when none (read as not delivered).
- `SentInvitation` loses `inviteeName` and gains
  `readonly latestDelivery?: { readonly at: string;
  readonly outcome: 'sent' | 'refused' | 'unreachable' }`.

- [ ] **Step 1: Red test** `tests/invitation-surfaces.test.ts`:
  invite a new address and an existing identity with a
  password from one organization; compare, after
  replacing ids, `Date`, `request-id`, etag, `Location`'s
  id, and stamps with fixed tokens:
  - the two POST answers (status, header names, body
    keys and values);
  - the invitations view in `pending`, then (after a
    revoke of each) `revoked`, and (after each invitee
    declines, with a fresh invitation) `declined`;
  - each row's `latest_delivery`;
  - the client view the invite dialog reports from:
    `getSentInvitations(ctx, 'pending')` over
    `inPageMailClient` (T1.1), each row's fields.
  Each pair is byte-equal. Red today: the existing
  identity's row carries `invitee_name`.
- [ ] **Step 2:** `EDIT_LOOP`. Expected: FAIL.
- [ ] **Step 3: Implement**; the sent list shows the
  address without a name.
- [ ] **Step 4:** `EDIT_LOOP` the new file,
  `tests/adapters-invitations.test.ts`,
  `tests/api-invitation-nests.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `Join no invitee name on the invitations view`;
  `GATE`.

### T2.5: Resend an invitation

Agent `planner`, `writes`. Depends: T2.4.

**Files:** `api/invitations-domain.ts` (a new handler),
`api/routes.ts` (the route
`organizations/:id/invitations/:membership-id/deliveries/`
offering `post`; its `WRITE_RESPONSE_SPECS` row
`conditional: 'in-order'`), `client/invitations.ts`,
`tests/api-invitation-resend.test.ts` (new),
`web-app/app/api-documentation-story.ts`.

**Interfaces:**

```ts
// api/invitations-domain.ts
export async function postInvitationDelivery(
    db: DbAdapter,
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
): Promise<unknown>;
// client/invitations.ts — the held invitation's message
// is the latch.
export async function postInvitationDelivery(
    ctx: RequestContext,
    invitation: HttpMessage,
): Promise<HttpMessage>;
```

Order: `requireAdmin`; body `{ at }` only (400
otherwise); `mail.caps.resend.admits(name)` else 429;
read the invitation head under the path organization
(absent or foreign name 404; a foreign path is the
fence's 403); not pending, or `expires_at` at or before
`requestAt` → 409; `If-Match` naming another head → 412
(`isStalePairLatch` on the head read; the gate answers
428 for none); then, outside: mint a ticket when the
identity holds no live password, and land it alone
(`kind: 'events'`, context the received pair); send
`invitationMessage` or `invitationNoticeMessage` to the
invitation's live address; land the received pair with
`deliveryEventSibling(...)` as its parent,
`answer: { kind: 'created', location:
deliveriesPathOf(name) + eventId }` → 201 with the
event. Earlier tickets stay valid to their own expiry.

- [ ] **Step 1: Red tests** `tests/api-invitation-resend.test.ts`:
  - 'Resend to a new address mints a ticket and lands an
    event': 201, `Location`, the event `{ at, outcome:
    'sent' }`; a second ticket names the identity; the
    sender holds a second link; the first link still
    redeems.
  - 'Resend to an identity with a password sends a
    notice and mints none'.
  - 'Resend's answer is byte-equal for the two paths'
    (the T2.4 normalizer).
  - 'a stale If-Match is 412 and sends nothing'; 'none
    is 428'.
  - 'an accepted invitation is 409'; 'an expired one is
    409'.
  - 'a foreign membership name is 404'.
  - 'the Resend counter answers 429 per invitation'.
- [ ] **Step 2:** `EDIT_LOOP`. Expected: FAIL (404 no
  route).
- [ ] **Step 3: Implement**; a story sample;
  `./bin/generate-api-documentation`.
- [ ] **Step 4:** `EDIT_LOOP` and
  `tests/api-documentation-catalog.test.ts`. Expected:
  PASS.
- [ ] **Step 5: Commit** `Resend an invitation and record its delivery`;
  `GATE`.

### T2.6: Retire the members statement's human kind

Agent `planner`, `writes`. Depends: T2.3.

**Files:** `api/validators.ts`
(`validateMembershipCreateBody`, `:1959-2079`: `kind:
'human'` is a 400), `api/invitations-domain.ts`
(`memberGeneses`'s `human` arm, `:930-960`), the
`MembershipCreate` type, `client/members.ts`
(`postHumanMemberCreation`, `:278-305`, goes),
`client/invitations.ts` (`InvitationOutcome` loses
`'no-identity'`, `:180-183`), `web-app/app/api-documentation-story.ts`
(`:1740`, the human sample becomes a service or AI
sample), `tests/address-normalization.test.ts` (its
members-statement case goes), and the tests sending
`kind: 'human'`: `tests/api-human-members.test.ts`,
`tests/adapters-members.test.ts`, `tests/store-acceptance.ts`,
`tests/api-organization-memberships.test.ts`,
`tests/api-organization-query.test.ts`,
`tests/api-memberships-query.test.ts`.

- [ ] **Step 1: Red test** in
  `tests/api-organization-memberships.test.ts`: 'a human
  member statement is 400 and stores nothing'.
- [ ] **Step 2:** `EDIT_LOOP`. Expected: FAIL (201).
- [ ] **Step 3: Implement.** A test that used the human
  kind to stand up a member now seeds one
  (`seedPersonIdentity` plus a seat fixture) or invites
  and accepts; a test whose covenant was the human
  statement itself is retired by spec §"The members
  statement". `./bin/generate-api-documentation`.
- [ ] **Step 4:** `EDIT_LOOP` each changed file.
  Expected: PASS.
- [ ] **Step 5: Commit** `Retire the members statement's human kind`;
  `GATE`.

### T2.7: Invite and Resend on the pages

Agent `planner`, `writes`. Depends: T2.4, T2.5, T2.6.
Red-first by commit, as T1.9.

**Files:** `web-app/members/index.ts` (the human form
`:596-690` goes; the invite dialog `:543-583` reports the
delivery outcome read from `getSentInvitations` by the
POST's `Location`; `'no-identity'` goes),
`web-app/organization/index.ts` (the sent list, `:342`,
`:492-575`: the address, no name, the latest delivery,
and a Resend button calling `postInvitationDelivery`
with the row's held message),
`web-app/app/presenters/invitation-list.ts`,
`tests/browser/member-create.test.ts` (its human case
goes), `tests/browser/invite-address.test.ts` (new).

- [ ] **Step 1: Browser test** `tests/browser/invite-address.test.ts`:
  an organization admin invites a new address on the
  Members page; the dialog reports "sent"; the test
  reads the link from `origin.sender.messages`, signs out,
  opens it, gives a name and a password, lands on
  invitations, accepts, lands on the dashboard with the
  name in the sidebar. As the organization admin again,
  the Organization page's sent list shows the address,
  no name, the latest delivery, and a Resend that adds a
  second message.
- [ ] **Step 2: Commit** `Pin inviting an address from the pages`;
  `GATE`; `./bin/test browser`. Expected: the new file
  FAILS (the dialog reports no delivery; no Resend).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Commit** `Invite and resend from the members pages`;
  `GATE`; `./bin/test browser`. Expected: exit 0.

### T2.8: Stage 2 docs and TODO.md

Agent `coder`, `writes`. Depends: T2.7.

- [ ] `ARCHITECTURE.md` `## Tenancy` and `## Identity and
  memberships`: an invitation creates the identity for an
  address that names none, under the creation hold; the
  invitations view joins no name; deliveries are events
  under the invitation, "not delivered" derived; Resend's
  residual race (Where the spec meets the tree, item 6).
- [ ] `SCHEMA.md` `## The fence`: `fa_identity_creation_hold`,
  the fourth definer function; it stores nothing.
- [ ] `API.md`: the conditional classes gain the
  deliveries POST (`in-order`); the invitation POST's
  answers lose 404.
- [ ] `TEST-PLAN.md`: the members, Members detail, and
  Organization invitation cases.
- [ ] `TODO.md`, each entry cited by title:
  - remove "A person's first sign-in" by `## Close
    protocol`;
  - "A person identity is created only by its person"
    becomes the spec's text (§"What changes on
    shipping"), ending `Rank: 2 · II · C1`;
  - "SP-6 sign-up" drops `web-app/auth/index.ts:642-655`,
    cites the sign-up branch by its comment ("Real
    sign-up (identity + credential creation) is SP-6"),
    and says SP-6 reuses the ticket and the mail seam;
  - "Physical PII erasure — waits on its trigger" gains
    the forgot request's body and the provider's copy;
  - "Delete a pending invitation after `expires_at`"
    gains the identity and PII an expired invitation to a
    new address leaves;
  - "The four counting checks close before their
    statement" drops "two invitations of one email" for a
    new address and names the invitation's hold as the
    model;
  - "Unify the three member kinds" loses the human
    creation op; "The membership profile" notes a person
    gets no profile at creation;
  - new entries in `## Later work`, slotted by the key:
    "A verified change of a person's address" (the ticket
    and the mail seam carry it; it restores sign-in after
    a PII DELETE) `Rank: 3 · II · C2`; "No route removes
    the PII of an invitee who never signed in"
    `Rank: 3 · II · C1`; "A client chooses an invitation's
    lifetime, and so its ticket's" (`invitationFields`
    checks only that `expiresAt` is after `at`)
    `Rank: 1L · II · C1`; "Cap mail per organization, and
    handle bounces" `Rank: 2L · I · C2`.
- [ ] **Commit** `Document invitations to an address`;
  `GATE`.

### R2: Segment review, Stage 2

Agent `architect`, `read-only`. Depends: T2.8.

Review the Stage 2 diff against "Stage 2's oracle" and
the anti-goals, with the byte table first: every surface
an organization admin is served is equal between a new
address and an existing identity with a password; the
hold is taken by every invitation POST before its PII
read; the transaction body awaits only the hold, the PII
reads, and the statement; no send precedes its commit;
the lock order is hold, then organization. APPROVE or
numbered findings.

### F2: Fix round, Stage 2

As F0, against R2.

### Q2: Squash Stage 2; Layer 1

Agent `coder`, `writes`. Depends: R2 approves.

- [ ] `git reset --soft "$(cat $TMPDIR/first-sign-in/stage2-base)"`;
  commit `Invite a person by address and mail the link`.
- [ ] `./bin/test validate`. Expected exit 0.

### B2: Whole-branch review, unit 2

Agent `architect`, `read-only`. Depends: Q2.

Review `git diff <Stage 0's commit>..HEAD` as one unit:
Stage 1 never stands without Stage 2 (forgot password
ships only beside the retired human statement); the
branch before the adapter refuses `provider`; every
spec "What changes on shipping" line is done; the
TODO.md edits cite titles and carry `Rank:` lines.
APPROVE or numbered findings.

### FB2: Fix round, unit 2

Agent `planner`, `writes`. Depends: B2 with findings.
Each fix lands in the stage commit it belongs to:
`git commit --fixup=<that stage's sha>`, then
`git rebase --autosquash <Stage 0's commit>` (git 2.56
autosquashes without `-i`). A conflict is BLOCKED,
reported with its paths. Then `./bin/test validate`, and
B2 again until it approves.

### G2: Layer 2 and Postgres, unit 2

Agent `coder`, `writes` (exclusive). Depends: B2
approves.

- [ ] `./bin/test validate browser`; `./bin/test postgres`.
  Expected: exit 0 each. Report the branch and both SHAs:
  unit 2 is built and rests on the adapter.

### A2: Fold the adapter into Stage 1; merge-readiness

Agent `coder`, `writes`. Depends: G2, T1.12 (and H1
once the operator merged unit 1).

- [ ] If T1.12 already folded itself (its Step 6), skip
  to the last step.
- [ ] Otherwise the adapter commit is the tip. Turn it
  into a fixup of Stage 1's commit:
  `git commit --amend -m "fixup! Let a person set a password from a mailed link" -m "Co-Authored-By: <trailer>"`,
  then `git rebase --autosquash <Stage 0's commit>`. The
  rebase moves it under Stage 2 and folds it. A conflict
  is BLOCKED: `git rebase --abort`, restore the subject
  `Send mail through the provider adapter`, and report;
  the coordinator decides whether it stays unit 2's third
  commit.
- [ ] Stage 1's commit alone: `git checkout --detach
  <Stage 1's new sha>`, `./bin/test validate`, then
  `git checkout first-sign-in`. Expected exit 0.
- [ ] On the tip: `./bin/test validate browser`;
  `./bin/test postgres`. Expected exit 0 each. Report:
  unit 2 is ready for the operator's `--no-ff` merge,
  and its deploy needs a wipe and reseed and the four
  mail names in Render's service env.

---

## Self-review

- **Spec coverage.** Stage 0: ledger order (T0.1),
  revocation-only wire PUT (T0.2), normalization (T0.3).
  Stage 1: freeze (T1.4), mail seam and env (T1.1-T1.3),
  caps (T1.1, used in T1.6, T2.3, T2.5), ticket (T1.5),
  forgot (T1.6), redemption with the name, the minimum,
  the chains, and the retries (T1.7), client (T1.8),
  pages (T1.9, T1.10), adapter (T1.12). Stage 2: hold
  (T2.2), invitation (T2.3), view without name (T2.4),
  deliveries and Resend (T2.5), human kind retired
  (T2.6), pages (T2.7). "What changes on shipping": T0.4,
  T1.11, T2.8. Every oracle line maps to a named test.
- **Types.** `CredentialHead`, `Mail`, `MailOutcome`,
  `TicketVerdict`, `deliveryEventSibling` are named once
  and consumed by the same names.
- **Proportion.** Code blocks are signatures, the SQL the
  spec fixes, and census commands; bodies are left to the
  implementer where a signature and a test decide them.
