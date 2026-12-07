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
redemption, and the pages. Stage 2 makes an invitation to
any address land the identity under the
identity-creation hold, retires the members statement's
human kind, and adds delivery events and Resend. Unit 2
is three commits: Stage 1, Stage 2, and the provider
adapter, which waits on the vendor and is never folded
into Stage 1.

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
| B1 | Whole-branch review, unit 1 | 0 | arch | R | Q0 green |
| FB1 | Fix round, unit 1 (repeat with B1) | 0 | plan | W | B1 with findings |
| G1 | Layer 2 and Postgres, unit 1 | 0 | code | W | B1 approves |
| H1 | Rebase onto master after the operator's merge | — | code | W | G1; **blocked: operator merges unit 1**; only at a stage boundary |
| T1.1 | The mail value and the API's door | 1 | arch | W | G1 |
| T1.2 | The listener's door, boot's env, the outbox | 1 | arch | W | T1.1 |
| T1.3 | Every launcher carries the mail env and the grant | 1 | plan | W | T1.2 |
| T1.4 | Freeze the address on the PII PUT | 1 | plan | W | G1 |
| T1.5 | The ticket document and its verdict | 1 | arch | W | G1 |
| T1.6 | Forgot password | 1 | plan | W | T1.1, T1.4, T1.5 |
| T1.7 | The `set-password` redemption | 1 | arch | W | T1.6 |
| T1.8 | The client's two verbs | 1 | plan | W | T1.7 |
| T1.9 | Forgot mode and the set-password page | 1 | plan | W | T1.2, T1.8 |
| T1.10 | The Members detail address is read-only | 1 | plan | W | T1.2, T1.4 |
| T1.11 | Stage 1 docs | 1 | code | W | T1.3, T1.9, T1.10 |
| R1 | Segment review, Stage 1 | 1 | arch | R | T1.11 |
| F1 | Fix round, Stage 1 (repeat with R1) | 1 | plan | W | R1 with findings |
| Q1 | Squash Stage 1; Layer 1 and the browser suite | 1 | code | W | R1 approves |
| T2.1 | Invitation tests hold a handler with mail | 2 | code | W | Q1 green |
| T2.2 | The identity-creation hold | 2 | arch | W | Q1 green |
| T2.3 | Invite any address under the hold | 2 | arch | W | T2.1, T2.2 |
| T2.4 | The invitations views join no name | 2 | plan | W | T2.3 |
| T2.5 | Resend an invitation | 2 | plan | W | T2.4 |
| T2.6 | Retire the members statement's human kind | 2 | plan | W | T2.3 |
| T2.7 | Invite and Resend on the pages | 2 | plan | W | T2.4, T2.5, T2.6 |
| T2.8 | Stage 2 docs and TODO.md | 2 | code | W | T2.7 |
| R2 | Segment review, Stage 2 | 2 | arch | R | T2.8 |
| F2 | Fix round, Stage 2 (repeat with R2) | 2 | plan | W | R2 with findings |
| Q2 | Squash Stage 2; Layer 1 | 2 | code | W | R2 approves |
| B2 | Whole-branch review, unit 2 (Stages 1 and 2) | 2 | arch | R | Q2 green |
| FB2 | Fix round, unit 2 (repeat with B2) | 2 | plan | W | B2 with findings |
| G2 | Layer 2 and Postgres, unit 2 | 2 | code | W | B2 approves |
| T1.12 | The provider adapter, unit 2's third commit | A | plan | W | G2; **blocked: operator names the vendor** |
| RA | Review the adapter | A | arch | R | T1.12 |
| FA | Fix round, adapter (repeat with RA) | A | plan | W | RA with findings |
| A2 | Unit 2 merge-readiness | A | code | W | RA approves (and H1 once the operator merged unit 1) |
| XG | Fix a red gate (Q0, Q1, Q2, G1, G2, A2) | any | plan | W | the gate that went red |

Stage `A` is the adapter's tail of unit 2 (spec decision
D4 below): Stage 1's commit, Stage 2's commit, then the
adapter, never folded into Stage 1.

A gate task that goes red hands its log to **XG**, which
fixes the cause, amends the commit the gate ran on (for
a squashed stage, that stage's commit, through
`git commit --fixup` and `git rebase --autosquash`), and
reruns that gate. XG repeats until the gate is green; the
gate task then finishes. A review that follows a gate
(B1, B2, RA) reads only a green commit.

Produced and consumed across tasks (each task's
**Interfaces** block holds the signatures):

| Producer | What | Consumers |
|---|---|---|
| T0.1 | `CredentialHead`, `deriveCredentialHeadsFor`, `currentPasswordCredential`, `latestPasswordCredential` | T1.5, T1.7, T2.3, T2.5 |
| T0.2 | `validateCredentialRevocationBody`; the fixture forms server-side sets | T1.7 |
| T0.3 | `normalizedEmail` | T1.4, T1.6, T2.3 |
| T1.1 | `api/mail.ts` (`Mail`, `MailSender`, `mailOf`, caps, supervisor); `api/mail-memory.ts` (`MemoryMailSender`, `alwaysSent`); `requestHandlerFor(commit, mail)`; `PostHandler`'s `mail`; `tests/fixtures/mail-handler.ts`; `inPageMailClient` | T1.2, T1.6, T1.7, T1.8, T2.1, T2.3, T2.5 |
| T1.2 | `HttpListenOptions.mail` and the bounded drain; `Origin.sender`, `Origin.mail`; `readMailEnv`, `prepareOutbox`, `mailSenderFor`, `outboxMailSender` | T1.3, T1.9, T1.10, T1.12, T2.7 |
| T1.4 | `putIdentityPii`, `ADDRESS_FROZEN` | T1.10 |
| T1.5 | `api/password-tickets.ts`; `setPasswordLinkOf`, `signInLinkOf` | T1.6, T1.7, T2.3, T2.5 |
| T1.6 | the forgot arm; `forgotPasswordMessage` | T1.8, T2.3, T2.5 |
| T1.7 | `ParentSibling.responseFields`; `authorizeSetPassword`; `NEW_PASSWORD_MIN_LENGTH` | T1.8, T1.9 |
| T1.8 | `postPasswordTicketRequest`, `postPasswordSetting` (client) | T1.9 |
| T2.2 | `Tx.holdIdentityCreation`; `IDENTITY_CREATION_HOLD_BODY` | T2.3 |
| T2.3 | `postSeedInvitation`; the delivery event path and former; the invitation's transaction shape | T2.4, T2.5 |
| T2.4 | the views' `latest_delivery`; `SentInvitation.latestDelivery` | T2.5, T2.7 |
| T2.5 | the Resend route; `postInvitationDelivery` | T2.7 |

Task counts: Stage 0, 10 (T0.1-T0.4, R0, F0, Q0, B1,
FB1, G1) plus H1; Stage 1, 14 (T1.1-T1.11, R1, F1, Q1);
Stage 2, 14 (T2.1-T2.8, R2, F2, Q2, B2, FB2, G2); the
adapter's tail, 4 (T1.12, RA, FA, A2); and XG. 44 in
all.

Blocked: **T1.12** waits on the operator naming a mail
vendor, and RA, FA, and A2 wait on it; **H1** waits on
the operator merging unit 1. Nothing in Stages 1 and 2
waits on T1.12: every Layer 1 and Layer 2 run before it
uses the outbox and the memory sender.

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
- **Stage bases are local tags**, so they outlive the
  wait on the vendor and a reboot: `first-sign-in-stage0`
  (set at HEAD before T0.1 runs), `first-sign-in-stage1`
  (set by G1 at Stage 0's final commit), and
  `first-sign-in-stage2` (set by Q1 at Stage 1's squashed
  commit), each with `git tag -f <name> HEAD`. A squash
  resets to its stage's tag; H1 moves the tag of the
  stage about to start. They are local refs, never
  pushed; delete them (`git tag -d`) once the operator
  has merged unit 2. A tag write refused by the sandbox
  follows the `index.lock` rule below.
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

**The suite** (`SUITE` in the tasks): `./bin/test
validate` after the task's commit (Layer 1: check, the
memory suite, lint, schema, API docs). Red: fix, amend
the task's commit, rerun; the task is not done until it
is green. A red that two amends cannot clear goes to XG.
A working commit's own `GATE` only type-checks, so
without `SUITE` the memory suite would first run at the
squash.

**The commit:** stage by path (never `git add -A` or
`-a`), subject exactly as the task names it, and the
`Co-Authored-By` trailer your harness names as the only
body:
`git commit -m "<subject>" -m "Co-Authored-By: <trailer>"`.

## Global Constraints

- Every working commit passes `GATE`; every work task
  ends green at `SUITE` (a deliberately red test commit,
  named as such in its task, is the one exception, and
  its task's next commit turns it green). Each stage's
  squashed commit passes `./bin/test validate` when it is
  made, and again, checked out detached, whenever a later
  fix (XG, FB2) rewrites it; each unit's tip passes
  `./bin/test validate browser`.
- `deno.json` sets `exactOptionalPropertyTypes`: an
  optional key is absent or its type, never `undefined`.
  Build a value with an optional key by conditional
  spread (`...(x === undefined ? {} : { key: x })`), as
  `api/api.ts:1059-1069` does for `responseFields`.
- No default parameter values in product code: a clock,
  an answer, or a sender is passed by every caller.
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
   mid-send.** Expected: `close()` resolves when the
   supervised work settles, or after `MAIL_DRAIN_MS`
   (logged), never before; the op sanitizer sees no
   dangling promise. T1.2 pins both.

## Builder's decisions this plan fixes

The spec's "Left to the builder", decided:

- **Files.** The interface, the caps, and the
  supervisor: `api/mail.ts`. The memory sender:
  `api/mail-memory.ts`, a module no boot path imports, as
  `api/backend-memory.ts` stands to `api/db.ts`. Mail text and links:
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
  closure" precedent its comment names; its `received?`
  becomes `received: ReceivedRequest | undefined`, since
  a required parameter cannot follow an optional one. The
  forgot door is its own arm in `api/api.ts`.
- **The drain, bounded.** `listenHttp`'s `close()`
  awaits the server's shutdown, then
  `mail.supervisor.settled()` for at most
  `MAIL_DRAIN_MS = 4_000`, inside compose's 15 s grace.
  Work cut short leaves only what a crash would: a
  landed ticket whose mail was not sent, or an invitation
  with no delivery event (read as not delivered; Resend
  recovers it). Tests await `settled()` before
  asserting.
- **The counters are bounded, and a full one evicts.**
  Each prunes its key's expired stamps on use and holds
  at most `MAIL_COUNTER_MAX_KEYS = 10_000` keys; full, it
  sweeps expired stamps, and if still full deletes its
  least recently admitted key and admits the new one.
  Refusing new keys instead would let an anonymous flood
  (34 client addresses at the throttle's five a minute,
  or one IPv6 /64 in minutes) turn account recovery off
  for everyone, and one tenant turn invitations off for
  every other. Eviction costs at most three more mails to
  one victim per 10,000 requests: no takeover, no
  enumeration. Reliability and Security both favor it
  (manager's call, on the architect's review).
- **Where the invitation and Resend caps count.** Before
  the send, ticket or notice alike, after the 409 and 412
  judgments, so a replayed POST, a 409, or a 412 spends
  nothing (the spec, amended in `e516f6937`). The count
  sits on the one path every send takes, before any
  ticket is minted and never inside the ticket branch: a
  count that only a ticket spent would answer 429 for a
  new address where an existing account gets 201, an
  enumeration oracle. The forgot counter still counts
  before any read.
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
  `./bin/develop` writes to `$SESSION_ROOT/outbox`,
  beside its request log. Compose's server mounts a host
  directory `bin/compose-lib` mints as
  `FA_MAIL_OUTBOX_DIRECTORY` (mode 0733, for the image's
  `deno` user) at `/srv/fa-outbox`, the compiled binary's
  `<launch dir>/fa-outbox` there (D1); its
  `FA_MAIL_TRANSPORT` is `outbox:/srv/fa-outbox`. Boot
  creates the directory and probe-writes it, refusing by
  name (`OUTBOX_NOT_WRITABLE`) when it cannot.
- **The page** `auth/set-password.html` registers as
  `'set-password'`, `sourceDir: 'auth'`,
  `sourceFile: 'set-password'`, public, standalone,
  `cssBundles: ['pages-auth']`.
- **The seed prints no link.** The walk asks forgot
  password for a seeded address and reads the outbox.
- **The forgot answer:** 202, `Content-Type:
  application/json`, body `{}`.
- **Its 405.** The dispatcher's 405s carry no `Allow`
  (`api/api.ts:1093-1101`). The forgot arm answers every
  other verb itself, before the method arms, with
  `Allow: POST`; the two older doors are unchanged.

**The manager's calls** (made by the coordinator on the
architect's review; each with its reason):

- **D1 (revised). The compiled binary's write grant is
  relative: `--allow-write=fa-outbox`.** Measured by the
  coordinator on Deno 2.9.8 with a compiled probe: a
  binary compiled with that flag and launched from
  directory A wrote `A/fa-outbox`, and launched from B
  wrote `B/fa-outbox` (the grant resolves against the
  launch directory, not the compile directory); the
  canonical absolute path of `<launch dir>/fa-outbox` was
  writable; a sibling directory, the compile directory's
  `fa-outbox`, any other name, and a symlinked spelling
  of the same directory (`/tmp/…` for `/private/tmp/…`)
  were `NotCapable`. So the grant is still one directory,
  and the ZIP hatch keeps an outbox, which the design's
  sender table requires of `./bin/serve`. Every launcher
  that sets `FA_MAIL_TRANSPORT=outbox:` passes the
  canonical absolute path (symlinks resolved, `pwd -P`)
  of its outbox; `./bin/develop`, a `deno run`, keeps its
  own scoped grant on `$SESSION_ROOT/outbox`. Minimum
  privilege (Security): an unscoped write grant is
  refused, and a second local transport is machinery
  nobody asked for. `prepareOutbox` stays the judge: any
  directory the process cannot write is refused at boot,
  by name. (T1.2, T1.3.)
- **D2. The seeded pending invitation has no delivery
  event.** The Organization page shows it as not
  delivered, with Resend. A seeded `sent` event for mail
  never sent would be a lie in the ledger. (T2.3.)
- **D3. The caps stand** at 3 forgot, 5 invitation, 3
  resend, each per hour. The spec leaves the numbers to
  the builder and already names the residual: anyone can
  spend an address's forgot mails for the window.
- **D4. The provider adapter lands after Stage 2, as
  unit 2's last commit, and is never folded into Stage
  1.** The spec's own safety property: a build that
  accepts `FA_MAIL_TRANSPORT=provider` must already hold
  Stage 2's protections, and an adapter folded into
  Stage 1 would make that commit deployable without
  them. Unit 2 is three commits. The spec is amended to
  match (commit `2abcf4e81`).
- **D5. `FA_MAIL_OUTBOX_DIRECTORY` is accepted, with its
  cost:** compose interpolates every service, so a
  standalone `bin/postgres-seed` or `bin/postgres-wipe`
  needs the compose mail names set to any value, as it
  already needs `FA_PORT` and `FA_JWT_HMAC_SIGNING_KEY`.
  No default in `compose.yaml`. (T1.3, T1.11.)
- **D6. The four new TODO ranks stand** as T2.8 names
  them.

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
7. **TEST-PLAN.md says 25 in six places**: `:784`
   (twice), `:785`, `:786`, `:790-791` (the quoted test
   title), and `:793`; the spec names `:784`. All change
   to 26, with `tests/page-registry.test.ts:65-79`.
8. **The name rides two more invitation surfaces than
   the spec's byte table lists.** The item GET joins it
   (`api/invitations-domain.ts:625-635`) and membership
   search reads the join (`api/membership-search.ts:118`).
   Planned (T2.4): both drop the name on `pending`,
   `declined`, and `revoked`, and the byte-equality test
   covers both.
9. **The mock seed grants its invitation through the
   live handler** (`api/mock-data.ts:757-768`, inside the
   rehearsal, before credentials land, `:393-401`). Under
   Stage 2 that handler needs mail, takes the hold, mints
   a ticket, sends, and lands an event. Planned (T2.3): a
   mail-free `postSeedInvitation`, attach only, with no
   ticket, send, or event (D2), sharing the membership
   former with the live door.
10. **The client still ranks credentials by body `at`**
    (`getIdentityCredentialState`,
    `client/identity-credentials.ts:52-73`). Planned
    (T0.1): it ranks each served part by its
    `response-at` line (the head's `response_at` at full
    precision, `api/served-response.ts:126-129`), ties by
    ETag (the pair id): the order the server ranks by.
    `Last-Modified` carries the same stamp to the second
    only, so it is not the key (the manager's call, on
    T0.1's finding). The state is display only (no page
    reads it; sign-in decides on the server).
11. **The spec's env plumbing omits the permissions.**
    The compiled binary is granted no write
    (`bin/build:161-173`), `./bin/develop`'s server none
    (`:148-151`), and the runtime image runs as
    `USER deno` (`Dockerfile:17`), which cannot write a
    host `mktemp -d` bind mount on Linux. Planned (T1.2,
    T1.3): D1's scoped grants, a boot probe that refuses
    by name, and a 0733 mount directory.

---

## Stage 0: preconditions (unit 1)

### T0.1: Rank password credentials by ledger order

Agent `planner`, `writes`. Depends: —.

**Files:**
- Modify: `api/derive-identity-spine.ts` (beside
  `fetchCredentialDocuments`, `:240-260`),
  `api/authentication.ts` (`currentPasswordCredential`
  `:1645-1659` moves to the derive; `authorizePassword`
  `:1752-1754` calls it), `client/identity-credentials.ts`
  (`getIdentityCredentialState`, `:52-73`, ranks by body
  `at`), `tests/adapters-identity-credentials.test.ts`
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
// The latest password head by (landedAt, pairId); null
// when none, or when that head is revoked. The path
// decides whose a head is: the wire gate refuses a body
// naming another identity, and no reader filters by the
// stored identity_id (R0's finding; a filter there reads
// a mismatched revocation as absent, which fails open).
export function currentPasswordCredential(
    heads: readonly CredentialHead[],
): CredentialHead | null;
// The latest password head of any status, by the same
// order; null when none. T1.5 judges supersession by it.
export function latestPasswordCredential(
    heads: readonly CredentialHead[],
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
  and `currentPasswordCredential(heads)` and
  passes the head's `entity` on to `passwordVerifierOf`.
  Delete the old reducer from `api/authentication.ts`.
  The client's `getIdentityCredentialState` ranks each
  served part by its `response-at` line, then its ETag
  (where the spec meets the tree, item 10); its red
  test, in `tests/adapters-identity-credentials.test.ts`:
  a `set` landed after a revocation dated 2999 reads
  `active: ['password']`.
- [ ] **Step 4:** `EDIT_LOOP` on the new file,
  `tests/adapters-identity-credentials.test.ts`, and
  `tests/api-authentication-authorize.test.ts`. Expected:
  PASS.
- [ ] **Step 5: Commit** `Rank password credentials by ledger order`;
  `GATE`; `SUITE`.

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
  `GATE`; `SUITE` (the census is a grep; the suite is the
  proof every wire `set` was found).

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
  `Normalize addresses at every gate`; `GATE`; `SUITE`.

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
  `GATE`; `SUITE`.

### R0: Segment review, Stage 0

Agent `architect`, `read-only`. Depends: T0.4.

Review `git diff first-sign-in-stage0..HEAD`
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

- [ ] `git reset --soft first-sign-in-stage0`, then
  commit with subject
  `Close the credential lockout; normalize addresses`;
  `git tag -d first-sign-in-stage0`.
- [ ] `./bin/test validate`. Expected exit 0. Red: XG
  (it amends this commit), then rerun.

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

**Done** (run by the coordinator on `e2ac9203a`):
`./bin/test validate browser` exit 0 (5,493 passed;
browser 329 passed, 0 failed) and `./bin/test postgres`
exit 0 (209 passed, 0 failed).

- [x] `./bin/test validate browser`. Expected exit 0.
- [x] `./bin/test postgres`. Expected exit 0. Red on
  either: XG, then rerun.
- [ ] `first-sign-in-stage1`: the coordinator sets it at
  the tip after the two "as built" docs commits that sit
  on Stage 0 (the design's, then this plan's), not at
  Stage 0's commit, so Stage 1's squash never folds them.
- [x] Report the branch name, Stage 0's SHA, and both
  results: unit 1 rests here for the operator's merge,
  and **its deploy needs a wipe and reseed** (spec "The
  operator's decisions" item 3). Deployed without one,
  nothing refuses and the deploy looks healthy, but
  anyone whose stored address holds a capital or a stray
  space gets the uniform 401 at sign-in and cannot be
  invited until their PII is PUT again, and an identity
  can lose sign-in to a hand-made wire head that landed
  after its real password.

### H1: Rebase onto master after the operator's merge

Agent `coder`, `writes`. Depends: G1; **blocked: the
operator merges unit 1.** Nothing but A2 waits on it.
It runs only at a stage boundary, when no working commit
waits for a squash: right after G1, Q1, G2, or RA's
approval.

- [ ] Before the rebase, record each tag's subject:
  `git log -1 --format=%s first-sign-in-stage1` (and
  `-stage2` when it exists).
- [ ] `git rebase master` (the merge holds Stage 0, so
  the rebase replays only what follows it). A conflict is
  BLOCKED, reported with the paths.
- [ ] Re-point each tag, whatever the boundary: when the
  commit it named is now in master (`git merge-base
  --is-ancestor <old sha> master`), to `master`;
  otherwise to the replayed commit with the recorded
  subject (`git log -1 --format=%H -F --grep=<subject>`,
  checked to be the one replayed above master). So
  `first-sign-in-stage1`, which names the plan's "as
  built" commit above Stage 0, follows that commit, and
  `first-sign-in-stage2` follows Stage 1's. A tag left at
  a pre-rebase SHA would make B2's diff, FB2's and XG's
  `rebase --autosquash`, or the next squash start below
  the merge and re-commit master's other work onto the
  branch.
- [ ] `./bin/test validate`. Expected exit 0. Red: XG.

### Stage 0 as built

Stage 0 is commit `e2ac9203a` "Close the credential
lockout; normalize addresses". Its tasks above describe
the work as planned; this note is what was built, and
Stage 1's and Stage 2's tasks are written against it.

1. The wire credential PUT refuses a body whose
   `identity_id` is not the path's identity: 400
   `identity_id does not match path identity`, nothing
   stored. The route's `successBody` calls
   `pathCredentialRevocationOf` (`api/routes.ts:3558-3567`),
   which runs `validateCredentialRevocationBody`
   (`api/validators.ts:595`) and then the path check; it
   does not call the validator directly, as T0.2 said.
2. The path decides whose a credential is. No reader
   filters by the stored `identity_id`:
   `currentPasswordCredential(heads)` and
   `latestPasswordCredential(heads)` take no identity
   (T0.1's signatures with `identityId` are superseded),
   and the credentials collection serves every head under
   the prefix.
3. A credential head that is not a PUT is the store's
   fault: `deriveCredentialHeadsFor` throws an `Error`
   (`api/derive-identity-spine.ts:296-302`), so the
   request is a 500, never a refusal.
4. An empty username names no one: sign-in with `''` or
   whitespace matches no identity and answers the uniform
   401 (`api/authentication.ts:1727-1729`).
5. An invitation POST whose `email` is only whitespace
   answers 400 `an "email" is required`.
6. The client ranks served credentials by `response-at`,
   ties by the pair id in the ETag
   (`client/identity-credentials.ts`).
7. `normalizedEmail` (`api/validators.ts:540`) has three
   callers: `validateIdentityPiiEntity`,
   `invitationFields`, `authorizePassword`.

---

## Stage 1: the freeze, the mail, the ticket, the links

### Stage 1 as it is built

The manager keeps this note as tasks finish. Where it and
a later task's text differ, this note is the tree.

- **T1.1 is built** (`Carry mail through the API's
  handler`), every signature as its Interfaces block has
  it. Beyond the block, `api/mail.ts` exports
  `MAIL_COUNTER_MAX_KEYS`, `NO_MAIL`, and
  `MAIL_SENDER_THREW`.
- **A sender that throws is never an outcome, and its
  words never leave the seam** (the manager's call, on
  T1.1's finding). `mailOf` wraps the sender it is given:
  a throw or a rejection leaves `mail.sender` as
  `new Error(MAIL_SENDER_THREW)` carrying the thrown
  error's name and no `cause`, so the `request failed`
  catch and the supervisor can log it whole. The
  supervisor still logs a failure's name only, since
  other supervised work can throw with a secret in its
  message (`new URL` quotes its input). No door has yet
  logged this error through `request failed`: the first
  task whose door sends in-request (T2.3) pins it end to
  end, with a sender whose error names a token and an
  address, neither of which may reach a log.
- **A counter's edges:** a stamp exactly
  `MAIL_CAP_WINDOW_MS` old still counts; a refusal counts
  nothing and does not refresh the key's place.
  `settled()` is a snapshot of the work run so far.
- **T1.2 is built** (`Boot the listener with mail from
  the env`). Where it differs from its Interfaces block:
  - `server/mail-refusals.ts` is a leaf holding the
    refusal constants, which `server/mail-env.ts`
    re-exports (the allowlist in `postgres-gate.ts` and
    `mail-env.ts` would otherwise import each other's
    values). Two constants are new:
    `MAIL_API_KEY_MISSING` and `OUTBOX_NOT_PRIVATE`.
  - `boot(listenEnv, staticRoot, build, mail)`: `main`
    reads the listen env, then the mail env, then
    `mailSenderFor`, `prepareOutbox` (outbox only),
    `mailOf(sender, env.publicOrigin, Date.now)`.
  - The `listening` line gains `mailTransport`, and
    nothing else of the mail env is logged.
  - `FA_MAIL_TRANSPORT` is exactly `provider`, or
    `outbox:` and an absolute path, untrimmed and never
    canonicalized; an empty `FA_MAIL_API_KEY` counts as
    absent; `FA_MAIL_FROM` admits no whitespace or
    control character.
  - `prepareOutbox` makes a missing directory 0700, then
    `lstat`s it, then probe-writes. It refuses with
    `OUTBOX_NOT_PRIVATE` a leaf that is a symbolic link
    or no directory, a mode group or others can read
    (`mode & 0o044`), a mode the platform does not
    report, and a directory it cannot examine (the
    manager's call, on an automated security finding:
    a message file is 0644 by necessity and holds a live
    link, so the directory is what protects it). 0700,
    0733, and 0711 pass. The owner is not checked.
  - An outbox file is
    `<directory>/<generateIdentifier()>.txt`, mode 0644,
    holding `From`, `To`, `Subject`, a blank line, and
    the text. The sender logs nothing; a failed write is
    `unreachable` with the error's name.
  - `MAIL_DRAIN_MS = 4_000`; `Origin` (browser fixtures)
    gains `sender` and `mail`.
- **`deno eval` binds no permission.** On Deno 2.9.8 it
  holds every permission whatever flags it is given, so
  it proves no grant. A test of a grant runs
  `deno run --no-prompt … -` with the program on stdin,
  as `tests/server-main.test.ts` now does. T1.2's and
  T1.3's text saying `deno eval` parses a grant as
  `deno compile` does is false.
- **T1.3: the outbox grant is read and write on the one
  directory** (the manager's call: the `lstat` needs
  read, and a relative read grant resolves against the
  launch directory as the write grant does, measured).
  `bin/build` compiles with `--allow-read=fa-outbox
  --allow-write=fa-outbox`; `bin/develop` and compose
  grant read on their outbox too. T1.3's pin is "the
  binary may read and write only `fa-outbox`", and its
  text saying the binary holds no `--allow-read` is
  superseded. Also: the compose mount must exist before
  boot with mode 0733 (a boot-made directory is 0700);
  every launcher names the outbox by its canonical
  path; `FA_MAIL_API_KEY` may be interpolated empty
  beside an outbox; `mailTransport` is on the
  `listening` line. If the mount's mode as the
  container sees it is refused as `OUTBOX_NOT_PRIVATE`,
  that is BLOCKED and reported, never a weaker check.
  Until T1.3 lands every launcher's serve refuses with
  `missing required env FA_MAIL_TRANSPORT`.
- **T1.3 is built** (`Pass the mail env through every
  launcher`), proven on the composed server and on the
  compiled binary.
  - `bin/build` compiles with `--allow-read=fa-outbox
    --allow-write=fa-outbox` and the four mail names in
    `--allow-env`. `bin/develop` grants its server read
    and write on a canonical `$SESSION_ROOT/outbox`
    (0700; `SESSION_ROOT` itself is not canonical on
    macOS) and prints `Outbox:`.
  - `mint_compose_env` mints `FA_MAIL_FROM`
    (`walk@localhost`), `FA_PUBLIC_ORIGIN`
    (`http://localhost:<port>`), and
    `FA_MAIL_OUTBOX_DIRECTORY` (a `mktemp -d`, 0733,
    canonical); `compose.yaml` binds it at
    `/srv/fa-outbox` in long form, with no default and
    no key; `compose_down_once` removes only the
    directory its shell minted. `./bin/deploy --local`
    prints `Outbox:` once the server is up.
  - `./bin/serve` sets no mail name; its `--help` names
    them. `./bin/measure`'s local sweep requires
    `FA_MAIL_FROM` and hands its server
    `measureServerEnv(...)` (`web-app/app/measure-cli.ts`).
  - No launcher sets `FA_MAIL_API_KEY`; an ambient one
    beside an outbox is refused at boot.
  - A2's report must say that production needs
    `FA_MAIL_TRANSPORT`, `FA_MAIL_FROM`, and
    `FA_PUBLIC_ORIGIN` in the host's service env before
    unit 2 deploys.
  - In a test, a comment inside a `Deno.Command(` call
    holds no apostrophe: `tests/fail-closed-spawn.test.ts`
    reads one as an open quote.
- **T1.4 is built** (`Freeze the address on the PII
  PUT`). `api/routes.ts` exports `ADDRESS_FROZEN` and
  `putIdentityPii(db, id, body, actor, messagePair)`;
  `postIdentityPiiDocumentOp` is unchanged, so the seed
  and `seedIdentityPii` still land first addresses.
  - Live is `''` when the head is absent or a DELETE,
    else the head's address; both sides are compared
    after `normalizedEmail`. A slot holding A admits A
    (200) and refuses all else; an empty slot (never
    written, DELETEd, or written `''`) admits `''`
    alone. Every refusal is 409 with the one body.
  - **A PUT whose latch is stale at the pre-read is
    answered the statement's own 412 there, and the
    write is never called** (`staleAnswerAhead`,
    `api/message-pair.ts`; the manager's call, on an
    automated security finding). Before it, a create
    latch (`If-None-Match: *`) skipped the freeze as
    stale, and a DELETE raced between the read and the
    statement landed a new address: the takeover the
    freeze exists to stop. Now a race can land only the
    address the pre-read saw, or `''` where it saw none.
    T1.11 files that residual.
  - The 409 is a stated rule in
    `web-app/app/api-documentation-answers.ts`.
  - **T1.6** owns the design's takeover case's second
    half: after a refused address PUT, forgot password
    for the offered address mails nothing and mints no
    ticket for that person.
  - **T1.10:** until it lands, a Members detail save
    that changes the address shows "Failed to save
    member". A member whose PII was DELETEd can be saved
    only with `email: ''`; the page must send that.
  - **T2.6** deletes the members-statement case in
    `tests/pii-address-freeze.test.ts`, which passes for
    another reason once `kind: 'human'` answers 400.
  - **R1 judges:** the members statement's refusal
    `Document already exists at /identities/<id>` says
    whether an identity id exists; `staleAnswerAhead` is
    a second producer of the stale answer, pinned
    byte-equal to the statement's.
- **T1.5 is built** (`Add the password ticket and its
  verdict`), every signature as its Interfaces block has
  it; no DDL, and `fa_api` reads the whole ticket.
  - The token is 256 bits, 43 characters of base64url;
    the name is its sha256 in hex. It rests in no
    column.
  - `passwordTicketSibling`'s latch is `never-written`,
    not the code document's plain `genesis` (accepted by
    the manager): a name lands once even over a
    tombstone, so single use holds by the statement.
    It throws on a name that is not 64 hex, a
    non-identifier identity, or an `expiresAt` that is
    not six-digit zulu.
  - A malformed stored ticket throws a plain `Error`
    (a 500), with no `cause` and no stored value in it.
  - The verdict judges in order and stops at the first
    refusal: `unknown`, `spent`, `expired`,
    `superseded` (the latest password head of any
    status, a revocation too, landed after the ticket),
    `no-address`. A refusal is exactly
    `{ kind: 'refused', reason }`.
  - The live verdict carries `ticketHeadId` and
    `piiHeadId`, the heads T1.7 latches (the verdict's
    reads are not one snapshot), and `pii` with its
    `id`: the PII successor's state is
    `{ name, email, phone, bio }` only.
  - An in-order DELETE of the ticket as a later sibling
    lands, and the verdict then reads `spent` (probed).
  - `api/mail-messages.ts` holds `setPasswordLinkOf`,
    `signInLinkOf` (`origin + '/auth/'`), and, from
    T1.6, `forgotPasswordMessage(to, link)`.
- **T1.6 is built** (`Answer forgot password with a
  mailed link`).
  - `receivePasswordTicketRequest(adapter, mail, body,
    seed): Response` is synchronous, so it reads nothing
    before it answers. `api/forgot-password.ts` also
    exports `MAX_EMAIL_LENGTH` and
    `PASSWORD_TICKET_REQUEST_REFUSED` (the one 400 body).
    `PASSWORD_TICKETS_ROUTE` is the third member of
    `AUTHENTICATION_ROUTES`; the throttle admits it;
    `shared/http-errors.ts` gains `HTTP_ACCEPTED`.
  - Answers: 202 `{}`; 400 with the one body for any
    fault of the body; 429 `{"error":"too many
    requests"}` past the cap; 405 with `Allow: POST`,
    judged right after the route match; 500 from a
    handler built without mail.
  - The work logs one line,
    `password ticket request { requestId, outcome }`,
    outcome `no-match`, `not-landed`, `sent`, `refused`,
    or `unreachable`. It reads no credentials: a person
    with a password and one without get the same link.
    The received POST pair rests at the tickets path
    with name `''`, which no ticket read sees. A sender
    failure leaves the ticket landed.
  - `tests/request-header-ban.test.ts` flags any
    `.name ===`; destructure a PII row instead.
  - **T1.8:** the client meets 202 `{}`, 400
    `{ error: PASSWORD_TICKET_REQUEST_REFUSED }`, and
    429 `{ error: 'too many requests' }`.
  - **Q1:** the API documentation's pane height moved
    from 834px to 830px, pinned only at Layer 2.
  - **R1 judges:** `not-landed` has no test; the
    throttle's 429 and the cap's differ in their
    `content-type` (`; charset=utf-8`); matched work
    finishes later than unmatched work on the one event
    loop, which T1.11 files as a residual.
- **T1.7 is built** in four commits, which Q1 folds:
  `Let a state sibling carry response lines`, `Share the
  code's forming across authorize methods`, `Redeem a
  ticket at authorize: set-password`, and `Point the
  rehash cite at its new line`.
  - `ParentSibling` gains `responseFields?: readonly
    FieldLine[]`; `shared/password-hash.ts` exports
    `NEW_PASSWORD_MIN_LENGTH` (15, counted in code
    points); `wireGrantError` maps `invalid ticket:
    <kind>` to `invalid_grant`, so the existing arm logs
    the kind and no door answers it.
  - The statement's rows, in order: the received POST,
    its requester the ticket's identity; the credential
    PUT (`set`, a fresh cid, the verifier in
    `responseFields`); the code PUT; the ticket's DELETE,
    in order on `ticketHeadId`; the PII successor, in
    order on `piiHeadId`, only where the stored name was
    blank; one `revoked` version per jti of every chain
    holding an `issued` head, each in order on that head.
  - A stale statement restarts from the verdict. Three
    stale attempts answer 409 `set-password contended`,
    and the link survives. The password is hashed once.
  - Judged before any read, each a 400: no S256
    challenge; no `client_id`; a credential key in the
    body; and a header that is absent, not Basic,
    without a colon, or under the minimum (`a new
    password is at least 15 characters`).
  - Every dead ticket and a raced loser answer sign-in's
    401 `{"error":"invalid_grant"}`, byte for byte.
  - On a live ticket: 400 `a name is required` where the
    stored name is blank and no usable `name` came; 400
    `the name is already set` where the person is named
    and the body holds a `name` key at all. Each leaves
    the ticket live.
  - The redemption pair's fenced request secrets hold
    the Basic line, as the design's "What a link leaves
    behind" says; the literal token and password rest in
    no other column. Its fenced request body holds the
    person's name.
  - **T1.8:** the verb sends `name` only as a non-empty
    string, and no `name` key otherwise. The length 400
    comes before the ticket's 401. The 409 is retryable.
  - **T1.9:** count `[...password].length`.
  - **T1.11:** the API documentation tells set-password
    in the authorize door's 400, 401, 501, and a stated
    409; TODO.md's cites into `api/authentication.ts`
    moved again.
  - **T2.3:** a person with no password and no chains
    redeems. The redemption's `set` supersedes every
    other live ticket of that identity.
  - **R1 judges:** a named person's PII DELETE between
    the verdict and the statement does not refuse the
    redemption (the design latches the PII only where
    the name was blank), and the code's exchange after
    that interleave has no test; a refusal at the first
    verdict pays no hash where sign-in's 401 always pays
    one, and the verdict's reads differ by kind (a
    guessed token is always `unknown`); the statement
    carries one row per jti of each live chain.
- **T1.8 is built** in two commits (`Lift sign-in's
  code grant into a shared helper`, `Add the client's
  password verbs`), both signatures as its Interfaces
  block has them.
  - `postPasswordSetting` answers `null` on a 401 from
    either door, and throws `RequestError` on a 400 (its
    message the server's words plus ` ()`), a 409, and a
    429. It sends `name` only as a non-empty string and
    trims nothing.
  - `postPasswordTicketRequest` answers the 202's
    message and throws `RequestError` on a 400 or a 429.
  - Neither verb persists or logs anything.
- **T1.9 is built** in its two commits.
  - The page is `auth/set-password.html`; a mailed link
    is `<origin>/auth/set-password.html#token=<43
    characters>`, with `&name` where the person has no
    name. Forgot mode is `auth/index.html?mode=forgot`
    (`AUTH_MODE_PARAM`, `FORGOT_MODE`,
    `web-app/app/auth-redirect.ts`).
  - The page reads the fragment and replaces the history
    entry in its first statement, holds the token in a
    closure alone, and refuses at once a token that is
    not 43 characters of base64url, sending nothing.
  - A name blank after trimming is sent as no `name`
    key. The name field shows on the link's hint, or
    after the server's 400.
  - The design gives only the notice and the refusal;
    every other line of copy is the builder's, shaped
    after the sign-in page's.
  - The design does not decide a link opened by a person
    signed in as another: the redemption's session
    replaces the stored one, as a second sign-in does.
  - **R1 judges:** the two name-rule sentences are
    page-local constants citing `api/authentication.ts`,
    pinned only end to end; after a fault at the token
    door the password is set, so "Please try again"
    leads to the refusal; the signed-out request context
    is formed in three places.
- **T1.10 is built** in its two commits.
  - The address renders through `buildReadonlyField` in
    view and edit mode, `—` where there is none. The
    page's draft holds no address.
  - `putHumanMember`'s PII body is
    `Omit<IdentityPiiEntity, 'id' | 'email'>`; the verb
    adds the address it read, or `''` over removed PII,
    so no caller can name one.
  - **T2.6:** the Add Member dialog
    (`web-app/members/index.ts` to
    `postHumanMemberCreation`) is the one place a person
    still types an address.
  - **R1 judges:** a save over removed PII carries no
    precondition, as before, so the freeze alone judges
    it.
- **T1.11 is built** (`Document the mail seam and the
  ticket`).
- **R1 answered REVISE on both sides**, run as two
  read-only reviewers: two blocking findings on the
  server side, both against decision 10, and seven
  should-fix on the client and the documents.
- **F1 is built** in 24 commits, which Q1 folds. The
  design is amended to it ("How the other sessions
  end", and "As built (Stage 1's review)").
  - **It supersedes T1.7's statement.** The redemption
    writes and reads no token document: four rows, or
    five with the name. Only a nameless person's PII
    head moving under three attempts answers 409.
  - A session names its credential. The code document
    carries `credential_id`; the access and refresh
    tokens carry the signed claim `credential`, set at
    the code exchange and copied at refresh and
    token-exchange; `tokenRevocationReason` judges it
    against `currentPasswordCredential` and answers the
    revoked chain's 401. A token naming no credential is
    honored for a service identity alone. A stored code
    with no `credential_id` is a 500.
  - `isMailbox` (`shared/mailbox.ts`) judges an address
    at every write gate, the invitation POST and the
    seed's write among them, and never on a read.
  - The suite's preload registers `testScryptHash`
    (`tests/scrypt-test-hash.ts`): under the pbkdf2
    test hasher every test sign-in rehashed, which now
    ends that person's other sessions.
  - `postPasswordSetting` throws `SignInUnfinishedError`
    where authorize answered 200 and the token door then
    refused or faulted. The door's three refusal
    sentences live in `shared/password-hash.ts`.
    `signedOutContext()` (`web-app/app/client.ts`) forms
    the signed-out context. Boot's exchange 401 clears
    the session and goes to sign-in.
  - **Stage 2 binds:** a new path that signs a person in
    mints through a code whose `credential_id` names a
    current `set` credential; a test that takes a
    fixture token to the refresh or exchange door first
    calls `seedFixtureCredential(db, sub)`
    (`tests/identity-fixtures.ts`); a test that swaps
    the hasher restores `testScryptHash`.
  - **T2.8 also files, as TODO entries:**
    - the wire `PUT identities/:id/tokens/:jti`
      (`api/routes.ts`, the organization admin's tier)
      takes any token state, so an organization admin's
      session re-arms a spent or revoked refresh jti.
      The red test: sign in and exchange; refresh once;
      GET the first jti's document for its ETag; PUT
      `{ action: 'issued', chain_id, at }` with
      `If-Match`; the spent refresh token then answers
      200 where 401 is wanted. Smallest fix: the wire
      takes a revocation alone, as a credential's does;
    - token-exchange mints from an access token, which
      holds no token document, so one chain's
      revocation and a chain's lifetime do not bound a
      session; and each exchange lands an `issued`
      chain root nobody holds;
    - `revocationAppends` writes one row per jti of a
      chain, so a chain past about 4,368 jtis cannot be
      revoked in one statement;
    - "A verified change of a person's address" says
      that such a change supersedes that person's live
      tickets, and ARCHITECTURE.md's sentence on the
      freeze then cites the entry by its title.
  - **T2.8 also corrects** TODO.md's cites that Stage 1
    moved: the sentence that the tests' in-process
    transport goes through `handleRequest` (it goes
    through `requestHandlerFor` with a mail), every cite
    into `api/authentication.ts`, and the SP-6 cite into
    `web-app/auth/index.ts`.
  - **A2's report says:** a deploy over a live database
    signs every person out once, and a code written in
    the ten minutes before it answers 500 until it
    expires; and that the API documentation's forgot
    sample names a seeded address on a real-world
    domain, the operator's call before the adapter.
- **F1 was reviewed again by two reviewers who wrote
  none of it.** The server side was approved against 18
  rules drawn from the amended design; the client side
  asked for five small fixes. A second round of 16
  commits closed both, and Q1 folds it.
  - Sign-in mode's address check is the page's old
    pattern less its dot; forgot mode's is `isMailbox`.
    A public page whose exchange is refused renders
    signed out (`scopeBootIfCredentialed`). The
    unfinished answer reads "Your password was set, but
    sign-in did not finish. Sign in to continue."
  - New pins: two live links redeemed at once; a stored
    address is never judged on a read (the sign-in
    assertion is the pin, not the GET); only a 401 at
    boot's exchange signs out.
  - No browser test counts toasts on the design-system
    page, which shows samples of its own.
  - **Stage 2 binds:** the code fixture
    (`tests/authorization-code-fixtures.ts`) lands a
    credential for an identity that has none, so a test
    of "no credential yet" mints no code through it; a
    new person's PII write passes the address gate
    (`postIdentityPiiDocumentOp`, or
    `assertStorableAddress`); `postOrganizationInvitation`
    still answers 404 `no identity with that email`.
  - **T2.8 also files, as a TODO entry:** an identity's
    kind can be changed. `PUT identities/:id` takes
    either kind and `postIdentityDocumentOp` writes it
    without comparing the stored one
    (`tests/api-versions-etag.test.ts` pins that), for
    an organization admin on a co-member. By reading,
    not run: that organization admin can then PUT the
    co-member's registration with their own keys and
    take a `client_credentials` token whose subject is
    that person, with that person's roles in every
    organization. Smallest fix: refuse a change of
    kind, which reverses the pin; the operator's
    decision.
  - Left as found: the stale header comment on
    `scopeBootIfCredentialed`, and "root admin's" at
    `tests/api-shadow-ledger-tokens.test.ts:315`.
- **T1.9:** await `origin.mail.supervisor.settled()`
  before reading `origin.sender.messages`. Links name
  `MAIL_TEST_ORIGIN`; follow one as
  `baseUrl + url.pathname + url.hash`. Under compose the
  outbox on the host is
  `/private/tmp/…/fusion-outbox.XXXXXX`, its files 0644
  and readable by the host's user.
- **T1.6:** `tests/request-header-states.test.ts` builds
  one module-level handler with no mail, so the forgot
  door answers 500 there once it joins that file's pins.
  Give those pins a mail per test; a module-level mail
  would share caps across the file.
- **T1.8 and every test that reaches a mail door:** use
  `inPageMailClient` or `mailHandler`, and await
  `mail.supervisor.settled()`. `inPageClient` and the
  `GET`/`POST` helpers hold a mail no test can reach, so
  supervised work started through them outlives the test
  and the op sanitizer sees it.
- **T1.11 also corrects:** `TODO.md:3937-3942` (the
  in-process transport no longer routes through
  `handleRequest`); AGENTS.md's `tests/fixtures/` list,
  which must name `mail-handler.ts`; AGENTS.md's
  required-env section, which must name the four mail
  variables and that `FA_MAIL_API_KEY` is never logged;
  and the covenant sentence in ARCHITECTURE.md, which
  gains the read and write grant on `fa-outbox`. It
  also documents the printed `Outbox:` lines, and D5's
  cost as built: a standalone local `./bin/postgres-seed`
  or `./bin/postgres-wipe` needs `FA_MAIL_FROM`,
  `FA_PUBLIC_ORIGIN`, and `FA_MAIL_OUTBOX_DIRECTORY`
  naming an existing directory. From T1.6: API.md's
  bearer-exempt set and dispatch; the work's one log
  line; and that `tests/fixtures/console-capture.ts`
  now captures `info`. From T1.7: the redemption pair's
  fenced request body holds the person's name. From
  T1.9 and T1.10: TEST-PLAN.md's Members detail case
  says the address is read-only and shows `—` where
  there is none; `measurements/budgets.json` holds no
  `set-password` entry, which is left as it is.

### T1.1: The mail value and the API's door

Agent `architect`, `writes`. Depends: G1.

**Files:**
- Create: `api/mail.ts`, `api/mail-memory.ts`,
  `tests/fixtures/mail-handler.ts`, `tests/mail.test.ts`
- Modify: `api/api.ts` (`requestHandlerFor` `:494-504`,
  `handleRequest` `:507-512`, `dispatched`, the
  `matched.post(…)` call `:1464-1476`), `api/routes.ts`
  (`PostHandler`, `:692-703`), `tests/in-page-facade.ts`
  (`inProcessFetch`, `:33-62`),
  `web-app/app/api-documentation-replay.ts` (`:150-168`:
  `openReplayStage`, the module-level `apiHandler`),
  `tests/api-status.test.ts` and
  `tests/request-header-states.test.ts` (their
  `requestHandlerFor` calls gain a second argument)

**Interfaces:**
- Produces, in `api/mail.ts` (no sender of any kind
  lives here, so no boot path imports a memory one):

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
// nothing counted, once `limit` were admitted within the
// window. Bounded: see MAIL_COUNTER_MAX_KEYS.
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
    // Resolves when every work run so far has settled.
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
export const MAIL_COUNTER_MAX_KEYS = 10_000;
export const NO_MAIL = 'this handler holds no mail';
// Fresh caps and a fresh supervisor around one sender;
// `now` is the caps' clock, passed by every caller.
export function mailOf(
    sender: MailSender,
    publicOrigin: string,
    now: () => number,
): Mail;
```

  **The counter's bound.** Each `admits` first drops the
  key's stamps older than the window and deletes a key
  left with none. When the map holds
  `MAIL_COUNTER_MAX_KEYS` keys and `key` is new, it
  sweeps every key's expired stamps; if the map is still
  full, it deletes its least recently admitted key and
  admits the new one. The map is a `Map` whose admitted
  key is deleted and re-inserted on each admit, so its
  first key is the least recently admitted, found in
  O(1). Eviction, not refusal (builder's decisions, "The
  counters are bounded"); T1.11 names the residual.
- Produces, in `api/mail-memory.ts`:

```ts
export const alwaysSent: (message: MailMessage) => MailOutcome;
// Keeps every message in memory, in order; `answer`
// decides each outcome. The API documentation's replay
// and the tests use it; no boot path imports this module.
export class MemoryMailSender implements MailSender {
    constructor(answer: (message: MailMessage) => MailOutcome);
    get messages(): readonly MailMessage[];
    postMailMessage(message: MailMessage): Promise<MailOutcome>;
}
```

- Changes: `requestHandlerFor(commit: RunningCommit |
  undefined, mail: Mail | undefined)`; `handleRequest`
  passes `undefined` for both. `dispatched` threads `mail`
  to the `matched.post(…)` call. `PostHandler`'s
  `received?: ReceivedRequest` becomes
  `received: ReceivedRequest | undefined` (a required
  parameter cannot follow an optional one, TS1016), and
  `mail: Mail | undefined` follows it. Handlers that
  declare fewer parameters, or `received?`, still assign.
  A door that needs mail and finds `undefined` throws
  `new Error(NO_MAIL)` (500, logged).
- Produces, in `tests/fixtures/mail-handler.ts`:

```ts
export const MAIL_TEST_ORIGIN = 'https://fusionangle.test';
// The API over a memory sender, for a test that reaches a
// mail door. Await mail.supervisor.settled() before
// reading the sender or the ledger.
export function mailHandler(
    answer: (message: MailMessage) => MailOutcome,
): {
    readonly handle: ApiRequestHandler;
    readonly mail: Mail;
    readonly sender: MemoryMailSender;
};
```

  `handle` is `requestHandlerFor(TEST_COMMIT, mail)`
  (`tests/fixtures/running-commit.ts`); `mail` is
  `mailOf(sender, MAIL_TEST_ORIGIN, Date.now)`.
- `tests/in-page-facade.ts`: `inProcessFetch` reaches a
  `mailHandler(alwaysSent)` of its own (one per call)
  instead of `handleRequest`; no other route's behavior
  changes. It also exports
  `inPageMailClient(adapter): { readonly client: Client;
  readonly sender: MemoryMailSender; readonly mail: Mail }`.
- The replay holds no module-level handler: each
  `ReplayState` (the stage's `base` and every `copy()`)
  carries its own `requestHandlerFor(EXAMPLE_COMMIT,
  mailOf(new MemoryMailSender(alwaysSent), REPLAY_ORIGIN,
  Date.now))`, so no sample spends another's caps, and
  `send` awaits that state's `supervisor.settled()` after
  each exchange, so supervised work never crosses into
  the next one.

- [ ] **Step 1: Red tests** `tests/mail.test.ts`:
  - 'a counter admits its limit, then refuses':
    `caps.forgot` admits `'a'` `FORGOT_MAIL_LIMIT` times,
    then refuses `'a'` and still admits `'b'`; with the
    `now` stub advanced past `MAIL_CAP_WINDOW_MS` it
    admits `'a'` again.
  - 'the three counters are independent'.
  - 'a full counter evicts its stalest key': fill
    `MAIL_COUNTER_MAX_KEYS` keys, `'k0'` first, then admit
    `'k0'` again (it is now the freshest); a new key is
    admitted, and the key evicted is `'k1'`, the least
    recently admitted: `'k1'` then admits a full
    `FORGOT_MAIL_LIMIT` again, while `'k0'` keeps its
    count. A full map whose stamps have all expired admits
    a new key without evicting a live one.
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
  `GATE`; `SUITE`.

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
  `server/postgres-gate.ts` (`SAFE_BOOT_MESSAGES` and
  `safeErrorMessage`, `:179-209`),
  `tests/browser/fixtures.ts` (`startOrigin` `:262-288`
  and its `Origin`), every other `listenHttp` caller
  (`tests/api-work-orders-query.test.ts`,
  `tests/http-server.test.ts`, `tests/pg-boot.test.ts`,
  `tests/http-throttle.test.ts`,
  `tests/http-static-directory-index.test.ts`,
  `tests/http-static-json.test.ts`),
  `tests/fa-prefix.test.ts` (`PINS`, `:640-680`), and
  `tests/server-main.test.ts` (`:124-127`, `:189-192`)

**Interfaces:**
- `HttpListenOptions` gains `readonly mail: Mail`
  (required). `listenHttp`'s default handler becomes
  `requestHandlerFor(options.commit, options.mail)`; the
  status special case goes, since that handler holds the
  commit.
- **The drain, bounded.** `close()` awaits the server's
  shutdown (`DRAIN_TIMEOUT_MS`, 10 s, as today), then
  `options.mail.supervisor.settled()` for at most
  `MAIL_DRAIN_MS = 4_000` (`server/http-server.ts`; its
  timer cleared in a `finally`), so the two stay inside
  compose's 15 s `stop_grace_period` (`compose.yaml:70`).
  Past it, `close()` logs `{ message: 'supervised work
  cut short' }` and resolves. What that leaves: a forgot
  ticket landed with its mail unsent (the person asks
  again; nothing is half-written, since the statement
  commits whole); an invitation's in-request send cut by
  the shutdown leaves the invitation with no delivery
  event, which reads as not delivered, and Resend
  recovers it. The provider's worst case (about 34 s,
  T1.12) is longer than the bound, by design.
- `startOrigin` builds
  `mailOf(new MemoryMailSender(alwaysSent),
  MAIL_TEST_ORIGIN, Date.now)` per origin, and `Origin`
  gains `readonly sender: MemoryMailSender` and
  `readonly mail: Mail`. A browser test awaits
  `origin.mail.supervisor.settled()` before it reads
  `origin.sender.messages`, and follows a recorded link
  by its path and fragment on the origin's own
  `baseUrl`: `baseUrl + url.pathname + url.hash`.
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
// Each refusal is a constant naming the variable and its
// rule, never its value.
export const MAIL_TRANSPORT_MALFORMED =
    'FA_MAIL_TRANSPORT must be provider or'
    + ' outbox:<absolute directory>';
export const MAIL_API_KEY_REFUSED =
    'FA_MAIL_API_KEY is refused with an outbox transport';
export const MAIL_FROM_MALFORMED =
    'FA_MAIL_FROM must be an address';
export const PUBLIC_ORIGIN_MALFORMED =
    'FA_PUBLIC_ORIGIN must be https://<host>, or http:// on'
    + ' a loopback host, with no path, query, or fragment';
export const OUTBOX_NOT_WRITABLE =
    'the FA_MAIL_TRANSPORT outbox directory is not writable';
export const NO_PROVIDER_ADAPTER =
    'this build has no mail provider adapter';
// Every name read, none defaulted. FA_MAIL_API_KEY is
// read under every transport: absent is required with
// provider; present is refused with outbox:.
export function readMailEnv(read: EnvReader): MailEnv;
// Creates the directory (recursive), writes and removes
// a probe file; any failure, a missing write grant
// (NotCapable) included, throws OUTBOX_NOT_WRITABLE. Boot
// calls it before it listens, so an outbox that cannot be
// written never reads as 'unreachable' at send time.
export async function prepareOutbox(
    directory: string,
): Promise<void>;
// The sender for a transport. Until T1.12, 'provider'
// throws NO_PROVIDER_ADAPTER.
export function mailSenderFor(env: MailEnv): MailSender;
```

  Rules: `FA_MAIL_TRANSPORT` is `provider` or
  `outbox:<absolute directory>`; `FA_MAIL_FROM` holds one
  `@` with text on each side; `FA_PUBLIC_ORIGIN` equals
  `new URL(value).origin` (no path, query, fragment, or
  trailing slash), its scheme `https:`, or `http:` only
  for `localhost`, `127.0.0.1`, or `[::1]`.
  `SAFE_BOOT_MESSAGES` gains the six constants, so
  `bootErrorMessage` prints them instead of `boot failed`
  (`server/boot.ts:181`, `:208`).
- Produces, in `server/mail-outbox.ts`:

```ts
// One file per message, <identifier>.txt, mode 0o644:
// From, To, and Subject lines, a blank line, the text.
// A write failing after boot's probe (a full disk) is
// 'unreachable', its reason the error's name, never its
// message, which may hold the path.
export function outboxMailSender(
    directory: string,
    from: string,
): MailSender;
```

- `main` reads the mail env, calls `prepareOutbox` for an
  outbox, and hands `mailOf(mailSenderFor(env),
  env.publicOrigin, Date.now)` to `boot`, which passes it
  to `listenHttp`. Boot logs `{ mailTransport:
  env.transport.kind }` once, and nothing else of the
  mail env.

- [ ] **Step 1: Red tests.**
  - `tests/http-server.test.ts`: 'close awaits
    supervised work' (Review Focus 5): a `Mail` whose
    supervisor runs one work pending on a deferred;
    `close()` stays pending until the deferred resolves.
    'close gives up after MAIL_DRAIN_MS': a work that
    never resolves; `close()` resolves, the log line is
    written, and the test then resolves the work itself
    so the op sanitizer sees nothing dangling.
  - `tests/mail-env.test.ts`, one `Deno.test` per
    refusal, each asserting the thrown message is the
    named constant and holds no part of the offending
    value: each of `FA_MAIL_TRANSPORT`, `FA_MAIL_FROM`,
    and `FA_PUBLIC_ORIGIN` missing (the `missing required
    env …` message); `FA_MAIL_TRANSPORT`
    of `smtp`; `outbox:relative/dir`; `outbox:` with
    `FA_MAIL_API_KEY` set; `provider` without a key;
    `provider` with a key throws `NO_PROVIDER_ADAPTER`
    from `mailSenderFor`; `FA_PUBLIC_ORIGIN` of
    `http://fusionangle.com`, `https://fusionangle.com/`,
    `https://x.test/path`, `https://x.test?q`,
    `https://x.test#f`. Accepted: `http://localhost:8080`
    and `https://fusionangle.com`. `prepareOutbox` on a
    path under a read-only scratch directory throws
    `OUTBOX_NOT_WRITABLE`.
  - `tests/mail-outbox.test.ts`, under
    `tests/fixtures/scratch-directory.ts`: one message
    writes one file holding the four parts; two write
    two.
  - **The spawned boots' write grant (the narrower
    choice).** Each spawned child gets its own
    `--allow-write=<dir>`, where `<dir>` is a scratch
    directory the test made (`tests/fixtures/scratch-directory.ts`),
    and its `FA_MAIL_TRANSPORT` is `outbox:` the canonical
    path (`Deno.realPathSync`) of `<dir>/fa-outbox`, which
    `prepareOutbox` creates. The Postgres suite gains no
    grant of its own (`bin/test-postgres:52-56` stays as
    it is); only the children write, and only there.
  - `tests/server-main.test.ts`: the env of both spawned
    cases (`:116-127`, `:155-160`, `:189-192`) gains
    `FA_MAIL_TRANSPORT`, `FA_MAIL_FROM`,
    `FA_PUBLIC_ORIGIN`, and each child the grant above, so
    the redaction case still reaches the connect; a new
    case spawns serve with `FA_MAIL_TRANSPORT=smtp` and
    pins that stderr carries `MAIL_TRANSPORT_MALFORMED`,
    not `boot failed`.
  - `tests/server-main.test.ts`, the relative grant (D1):
    two children spawned with `--allow-write=fa-outbox`
    and `cwd` set to a scratch directory `L`. One names
    `outbox:<realpath of L>/fa-outbox` and passes the
    outbox (its stderr names the connect failure, not
    `OUTBOX_NOT_WRITABLE`); the other names a sibling
    directory of `L` and refuses at boot with
    `OUTBOX_NOT_WRITABLE`. (`deno eval` parses the grant
    as `deno compile` does; T1.3 Step 7 repeats both
    launches on the compiled binary.)
  - `tests/fa-prefix.test.ts`: a `requiredEnvBy` pin for
    `FA_MAIL_TRANSPORT`, `FA_MAIL_FROM`, and
    `FA_PUBLIC_ORIGIN`. `FA_MAIL_API_KEY` is read
    conditionally, never through `requiredEnvBy`; its
    pins are T1.3's `grant` (`bin/build`) and
    `grantVariable` (`bin/develop`), as
    `FA_TRUSTED_PROXY_HOPS` is pinned (`:717-724`).
  - `tests/pg-boot.test.ts`: the spawned children
    (`:612`, `:918`) get the grant and env above; boot
    with a mail name unset refuses before it connects;
    with the names set, it listens.
- [ ] **Step 2:** `EDIT_LOOP` each memory file.
  Expected: FAIL.
- [ ] **Step 3: Implement**; give every `listenHttp`
  caller a `mail`.
- [ ] **Step 4:** `EDIT_LOOP` the files above and
  `tests/http-throttle.test.ts`,
  `tests/http-static-json.test.ts`,
  `tests/http-static-directory-index.test.ts`,
  `tests/api-work-orders-query.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `Boot the listener with mail from the env`;
  `GATE`; `SUITE`; `./bin/test postgres` (for `pg-boot`).
  Expected: exit 0 each; on red, amend this commit and
  rerun.

### T1.3: Every launcher carries the mail env and the grant

Agent `planner`, `writes`. Depends: T1.2.

**The write grant (manager's call D1, revised).** The
compiled binary is granted `--allow-write=fa-outbox`, a
relative grant that Deno resolves against the launch
directory, and nothing wider. Its three launch
directories, so its three possible outboxes:
- the ZIP hatch: `./bin/serve` runs
  `cd "$DIR" && exec ./fusion-angle serve` (`bin/serve:66`),
  so `<dir>/fa-outbox`;
- compose: the `server` service's entrypoint
  `./render-out/fusion-angle serve` (`compose.yaml:65-67`)
  runs from the image's `WORKDIR /srv` (`Dockerfile:13`),
  so `/srv/fa-outbox`;
- Render: `CMD … cd render-out && exec ./fusion-angle
  serve` (`Dockerfile:20-23`), so `/srv/render-out/fa-outbox`,
  never written, since production runs `provider`.

Every launcher that sets `FA_MAIL_TRANSPORT=outbox:`
passes the canonical absolute path (symlinks resolved,
`pwd -P`) of that directory; a symlinked spelling is
`NotCapable` and `prepareOutbox` refuses it at boot.
`./bin/develop`, a `deno run`, keeps its own scoped grant
on `$SESSION_ROOT/outbox`. No other launcher grants
write.

**Files:**
- `bin/build` (`:161-173`): add `--allow-write=fa-outbox`
  beside `--allow-net`, and `FA_MAIL_TRANSPORT`,
  `FA_MAIL_API_KEY`, `FA_MAIL_FROM`, `FA_PUBLIC_ORIGIN` to
  `--allow-env`.
- `bin/develop` (`ALLOW_ENV`, `:65-80`; the server's
  `deno run`, `:148-152`; the session's paths, `:85-91`,
  `:298-307`): `OUTBOX="$SESSION_ROOT/outbox"`, made with
  `mkdir -p` and then canonicalized
  (`OUTBOX="$(cd "$OUTBOX" && pwd -P)"`; `SESSION_ROOT` is
  already canonical, `:90`); the server runs with
  `--allow-write="$OUTBOX"`; its env grant names all four
  mail names (`FA_MAIL_API_KEY` included: `readMailEnv`
  reads it under every transport, and under `--no-prompt`
  an ungranted read is `NotCapable`,
  `tests/fa-prefix.test.ts:668-671`); it exports
  `FA_MAIL_TRANSPORT="outbox:$OUTBOX"`,
  `FA_MAIL_FROM=develop@localhost`,
  `FA_PUBLIC_ORIGIN="http://localhost:$PORT"`, and prints
  `Outbox: $OUTBOX` with the seeded sign-ins.
- `compose.yaml` (the `server` service, `:50-70`):
  `FA_MAIL_TRANSPORT: outbox:/srv/fa-outbox`,
  `FA_MAIL_FROM: ${FA_MAIL_FROM:?required}`,
  `FA_PUBLIC_ORIGIN: ${FA_PUBLIC_ORIGIN:?required}`, and a
  volume `${FA_MAIL_OUTBOX_DIRECTORY:?required}:/srv/fa-outbox`.
  No default (manager's call D5).
- `bin/compose-lib`: `mint_compose_env` (`:30-46`) mints
  `FA_MAIL_OUTBOX_DIRECTORY="$(cd "$(mktemp -d)" && pwd -P)"`
  and runs `chmod 0733` on it, then exports it with
  `FA_MAIL_FROM=walk@localhost` and
  `FA_PUBLIC_ORIGIN="http://localhost:$1"`.
  `compose_down_once` (`:50-58`), the exit trap every
  compose script already runs, then removes it
  (`rm -rf "$FA_MAIL_OUTBOX_DIRECTORY"`, guarded on the
  variable being set), so no run leaves a directory, and
  no live token outlives the stack. Why 0733: the runtime
  image runs as `USER deno` (`Dockerfile:17`), whose uid
  is not the host user's, so on a Linux host a `mktemp -d`
  directory (0700) refuses its writes. 0733 lets the
  container create and remove files there while only the
  owner can list it; each message file is 0644, so the
  host user reads it.
- `bin/deploy` (the `--local` branch, `:204-230`):
  prints `Outbox: $FA_MAIL_OUTBOX_DIRECTORY` right after
  `docker compose up -d --wait server`, below the
  sign-ins the seed printed.
- `bin/measure` (its local sweep's env list, `:75`).
- `bin/serve`'s `--help`: names the four, and says an
  outbox for the hatch is exactly
  `outbox:$(cd <dir> && pwd -P)/fa-outbox`, the one
  directory the binary may write; `bin/serve` sets no
  transport itself (the design's sender table: "whatever
  the operator exports").
- Tests: `tests/permission-prompt.test.ts` (reads the
  scripts' text, `:12-24`), `tests/fa-prefix.test.ts`
  (`PINS`: a `grant` pin of `FA_MAIL_API_KEY` in
  `bin/build` and a `grantVariable` pin in `bin/develop`,
  beside `FA_TRUSTED_PROXY_HOPS`'s, `:717-724`),
  `tests/develop-cli.test.ts` (`:700`),
  `tests/deploy-cli.test.ts`, `tests/measure-cli.test.ts`,
  `tests/serve-cli.test.ts`.

Census of every place the serving env is named:

```bash
grep -rn "FA_JWT_HMAC_SIGNING_KEY" bin compose.yaml \
    Dockerfile tests | grep -v "^tests/hmac"
```

Each hit that hands the serving process its env gains
the mail names; a hit for seed or wipe alone does not.
**The cost, accepted (D5):** compose interpolates every
service, so a standalone `bin/postgres-seed` or
`bin/postgres-wipe` local run needs the three compose
mail names set to any value, as it already needs
`FA_PORT` and `FA_JWT_HMAC_SIGNING_KEY`; T1.11 writes it
into AGENTS.md. `FA_MAIL_API_KEY` appears in no compose
file and no script: Render's service env is set outside
the tree.

- [ ] **Step 1: Red tests.**
  `tests/permission-prompt.test.ts`: 'bin/build grants
  write only on fa-outbox' (its one `--allow-write` is
  exactly `--allow-write=fa-outbox`) and 'bin/develop
  grants write only to its outbox'. Each script test
  above asserts its child's env or allow-list names the
  mail names (`bin/build` and `bin/develop` all four);
  `tests/develop-cli.test.ts` pins the printed `Outbox:`
  line; `tests/fa-prefix.test.ts` the two pins above.
- [ ] **Step 2:** `EDIT_LOOP` each. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `EDIT_LOOP` each. Expected: PASS.
- [ ] **Step 5: Commit** `Pass the mail env through every launcher`;
  `GATE`; `SUITE`; `./bin/test postgres` (compose
  interpolates every service with the new names).
  Expected: exit 0 each, and no `tmp.*` directory left
  behind by the run.
- [ ] **Step 6: The composed server boots.** In ONE Bash
  command (the sandbox cannot signal a process an earlier
  command started), start, check, and stop it:

```bash
./bin/deploy --local 8091 --postgres mock-data \
    > "$TMPDIR/fsi-local.log" 2>&1 &
pid=$!
until grep -q '^Outbox:' "$TMPDIR/fsi-local.log" \
    || ! kill -0 "$pid" 2>/dev/null; do sleep 5; done
grep '^Outbox:' "$TMPDIR/fsi-local.log"
docker compose logs server | grep -E 'listening|mailTransport'
kill -TERM "$pid"; pkill -TERM -P "$pid" sleep
wait "$pid"
```

  (`--local` parks in `sleep 3600` (`bin/deploy:224-227`),
  and bash defers its TERM trap until that child exits, so
  the step signals the child too. It runs its own
  validate, postgres, and browser suites first; give the
  call a 600 s timeout. 127.0.0.1:5432 and 8091 must be
  free, else BLOCKED.) Expected: the `Outbox:` path, the
  server's `listening` line with `mailTransport: outbox`;
  after the wait, compose is down and the outbox
  directory is gone. A refusal naming
  `OUTBOX_NOT_WRITABLE` is the mount's path or
  permission: fix and amend.
- [ ] **Step 7: The compiled binary's grant, as the
  hatch runs it.** In one command:
  `./bin/build --no-zip "$TMPDIR/fsi-hatch/"`, then run
  `./bin/serve "$TMPDIR/fsi-hatch/" 8092` twice, each with
  `FA_POSTGRES_API_URL=postgres://x:x@127.0.0.1:1/x`,
  `FA_JWT_HMAC_SIGNING_KEY=k`, `FA_MAIL_FROM=a@b`,
  `FA_PUBLIC_ORIGIN=http://localhost:8092`: once with
  `FA_MAIL_TRANSPORT="outbox:$(cd "$TMPDIR/fsi-hatch" && pwd -P)/fa-outbox"`
  (expected: it passes the outbox, `fa-outbox` exists,
  and it exits on the refused connect, not on
  `OUTBOX_NOT_WRITABLE`), once with
  `outbox:$TMPDIR/fsi-elsewhere` (expected: exit 1,
  stderr `OUTBOX_NOT_WRITABLE`). Then
  `rm -rf "$TMPDIR/fsi-hatch" "$TMPDIR/fsi-elsewhere"`.
  T1.2's `deno eval` test pins the same two outcomes in
  the suite; this step proves the compiled binary agrees.

### T1.4: Freeze the address on the PII PUT

Agent `planner`, `writes`. Depends: G1.

**Files:**
- Modify: `api/routes.ts` (`route('identities/:id/pii')`'s
  `put`, `:3899-3902`; add `putIdentityPii` beside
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

  **A residual, named.** The route's conditional is
  `optional` (`api/routes.ts:3173-3184`), so a blind PUT
  carrying the slot's old address can race a PII DELETE:
  read the live address, the DELETE lands, the PUT lands
  over it. It restores only the address the slot held a
  moment before (the freeze compares with the head read),
  never a new one, so it is no takeover; it undoes one
  removal, as any PUT after a DELETE does today, in a
  narrower window. Latching it would mean re-forming the
  gate's pair inside the handler, which no route does.
  T1.11 files it under the PII removal seam.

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
    refused and `ownerPairsOf(db)` gains no row. (T2.6
    retires this case: once `kind: 'human'` is 400, it
    would pass for another reason.)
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
grep -rlnE "/pii['\`]|pii\`|putHumanMember|postHumanMemberCreation" \
    tests --include=*.ts
```

  The grep finds string and template-literal paths and
  the client verbs that send a PII PUT. Beyond its hits,
  read these, which reach the PUT through fixtures or
  client verbs (the architect's survey):
  `tests/adapters-invitations.test.ts:412`, `:1548`;
  `tests/api-organization-memberships.test.ts`;
  `tests/ledger-fence-memory.test.ts`;
  `tests/mock-data-pairs.test.ts`;
  `tests/pg-fence.test.ts`;
  `tests/adapters-members.test.ts`. Per hit: an edit whose test is about the address's
  change is retired by spec §"The address freeze" (the
  DELETE-PUT case at `tests/api-pii-tombstone.test.ts:209`
  keeps its three-pair count and lands `email: ''`);
  every other edit keeps the address it read. Keep every
  other assertion.
- [ ] **Step 5:** `./bin/generate-api-documentation`
  (the PII PUT's answers gain 409); `EDIT_LOOP` each
  swept file. Expected: PASS.
- [ ] **Step 6: Commit** `Freeze the address on the PII PUT`;
  `GATE`; `SUITE`; `./bin/test postgres` (for
  `tests/pg-fence.test.ts`). On red, amend and rerun.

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

  It reads the heads through `deriveCredentialHeadsFor`
  and ranks them with `latestPasswordCredential(heads)`
  (no identity argument; the path decides, Stage 0 as
  built, rule 2). The derive's `Error` on a non-PUT head
  (rule 3) propagates: it is a 500, never caught into a
  `TicketRefusal`.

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
  - 'a non-PUT credential head throws': a DELETE pair
    landed under the identity's credentials prefix (by
    `runWrite`, below the gate) makes `judgePasswordTicket`
    reject with the derive's `Error`, not a verdict;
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
  `GATE`; `SUITE`.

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
  beside `:3286-3287`), `server/throttle.ts`
  (`isAuthThrottlePath`, `:12-18`),
  `tests/http-throttle.test.ts`,
  `web-app/app/api-documentation-story.ts` (a sample),
  and the pins on the exempt set, each widened to the
  third member: `tests/request-headers.test.ts:30-40`
  (the throttle's paths are the bearer-exempt routes),
  `tests/request-header-states.test.ts:378`, `:819`,
  `tests/pair-write-coverage.test.ts:45-51`,
  `tests/api-documentation-headers.test.ts:185`, `:203`,
  `tests/api-documentation-catalog.test.ts:67`
  (`SIGN_IN_TARGETS`)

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
// The longest address a mail path carries (RFC 5321
// §4.5.3.1.3, a 256-octet path less its brackets).
export const MAX_EMAIL_LENGTH = 254;
// The door. Validates ({ email: string } of at most
// MAX_EMAIL_LENGTH characters, and no other key, else
// 400), counts the normalized address in
// mail.caps.forgot (429 past it), schedules the work,
// and answers 202 {} before any read.
export function receivePasswordTicketRequest(
    adapter: DbAdapter,
    mail: Mail,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
): Response;
```

  The door also refuses, with its 400, an `email` that is
  empty after normalization (`normalizedEmail`), beside the
  254-character refusal (manager's call): the answer
  depends only on the caller's input, so it is no oracle,
  and the work never looks up `''`, which names no one,
  as sign-in has it since Stage 0 (as built, rule 4).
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
- The arm answers any verb but POST on this route itself,
  before the method arms, with 405 and `Allow: POST`
  (builder's decisions, "Its 405").
- The forgot counter counts before any read, as the spec
  says: its key is the address, and the door reads
  nothing before it answers.

- [ ] **Step 1: Red tests** `tests/api-forgot-password.test.ts`
  (through `mailHandler(alwaysSent)`; each awaits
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
    extra key, and an `email` of 255 characters (254 is
    admitted). The bound keeps the forgot counter's keys
    small (10,000 keys of up to 1 MiB each,
    `server/http-server.ts:59`, would be about 10 GiB),
    and the answer depends only on the caller's input.
  - 'an address empty after normalization is 400 and
    starts no work': `email: ''` and `email: '   '` each
    answer 400 with the door's body; after
    `settled()`, the sender holds nothing and
    `ownerPairsOf(db)` gained no row; a seeded identity
    whose PII `email` is `''` gets no ticket.
  - 'any other verb is 405 with Allow: POST': GET, PUT,
    and DELETE each answer 405 and carry `Allow: POST`.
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
- [ ] **Step 4:** `EDIT_LOOP` both files and each pin
  named under Files. Expected: PASS. Each pin is
  rewritten to name the third exempt route, never
  loosened (a set compared by size alone stays compared
  by its members).
- [ ] **Step 5: Commit** `Answer forgot password with a mailed link`;
  `GATE`; `SUITE`.

### T1.7: The `set-password` redemption

Agent `architect`, `writes`. Depends: T1.6.

**Files:**
- Modify: `api/message-pair.ts` (`ParentSibling`,
  `:934-940`; `formSiblingPair`, `:1265-1313`),
  `api/authentication.ts` (`postAuthorize`'s switch,
  `:1871-1905`; `wireGrantError`, `:165-178`; export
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
  `judgePasswordTicket` propagates the credential derive's
  `Error` on a non-PUT head (Stage 0 as built, rule 3):
  the redemption answers 500 and never turns it into the
  401. Then, per attempt (at most `MAX_TOKEN_WRITE_ATTEMPTS`):
  re-judge (a refusal now is the 401) and re-apply the
  name rule to the re-judged verdict (a name set or
  cleared since the first read is the 400, nothing
  stored, and the PII successor latches the head this
  attempt read), read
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
- **A residual, named (the design's, at the redemption
  statement).** The third liveness condition, no password
  credential landed after the ticket, has no latch: a
  `set` the redemption forms can land after a revocation
  it did not see. It is harmless, since the mailbox's
  holder could ask for a link after the revocation and
  set a password anyway; T1.11 files it as a KNOWN seam,
  since it ships reachable. Nothing in this task tries
  to close it.

- [ ] **Step 1: Red tests** `tests/api-set-password.test.ts`
  (a ticket minted through the forgot door of T1.6 under
  `mailHandler(alwaysSent)`, the token read from the sender's link;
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
  `GATE`; `SUITE`.

### T1.8: The client's two verbs

Agent `planner`, `writes`. Depends: T1.7.

**Files:** `client/authentication.ts` (beside
`postPasswordLogin`, `:111-169`),
`tests/client-password-setting.test.ts` (new).

**Interfaces:**

```ts
// Forgot password: POST authentication/password-tickets/
// unauthenticated, { email }. Answers the door's message
// (202 whatever the address); a 400 or 429 throws
// RequestError through refusedDoor.
export async function postPasswordTicketRequest(
    ctx: RequestContext,
    email: string,
): Promise<HttpMessage>;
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

`name` is sent as the body key only when it is a string
(a conditional spread, under `exactOptionalPropertyTypes`).

- [ ] **Step 1: Red tests** over `inPageMailClient(db)`
  (T1.1), each awaiting `mail.supervisor.settled()`
  before reading its sender: `postPasswordTicketRequest`
  answers a 202 message for a seeded address and for an
  unknown one, and the sender holds one link; that link
  through `postPasswordSetting` sets the password and
  answers credentials whose access token verifies; a
  spent token answers `null`; a missing name for a blank
  identity throws `RequestError` with status 400.
- [ ] **Step 2:** `EDIT_LOOP`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `EDIT_LOOP`. Expected: PASS.
- [ ] **Step 5: Commit** `Add the client's password verbs`;
  `GATE`; `SUITE`.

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
  sign-in and sign-up, calling
  `postPasswordTicketRequest` from
  `client/authentication.ts`; the SP-6 notice stays),
  `web-app/app/page-registry.ts` (the `'set-password'`
  entry, beside `auth`, `:350-360`), the stylesheet that
  holds `pages-auth` (classes only), and
  `tests/page-registry.test.ts`: the public-page list
  (`:23-36`) gains `'set-password'`, and the count and
  title (`:65-79`) go from 25 to 26, the title's text
  with it

**The page, per spec §Pages:** boot's session probe runs
on every public page before the page module's `init`
(`web-app/app/app-boot.ts:214-216`, `:252-267`,
`:521-525`; its anonymous token POST answers 401), so the
page cannot precede every request. It reads `token` and
the `name` hint from `location.hash` and calls
`history.replaceState` without the fragment before its
own first request; a fragment is never sent with any
request (RFC 3986 §3.5), the probe's included. With no
token, it shows the refusal at once (Review Focus 4). It
asks for a name when hinted, and the password twice;
checks `NEW_PASSWORD_MIN_LENGTH` and the match before
sending. It calls `postPasswordSetting`; persists as
sign-in does (`putSessionCredentials`,
`putSessionToken`); navigates to `invitations` when the
session reaches no organization, else to the dashboard.
On `null`: "This link is no longer valid. Ask for a new
one." with a link to `auth/index.html` in forgot mode.
On a 400 naming the name rule, it shows or hides the
name field and asks again. The forgot mode's one field is
the address; on 202 it says, whatever the address, "If
an account uses that address, a link to set a password
is on its way." Presenters return `SafeHtml`; no inline
style.

- [ ] **Step 1: Red test** `tests/browser/set-password.test.ts`
  over `startOrigin` (its `sender` and `mail`, T1.2):
  - 'forgot, the link, a new password, the dashboard':
    sign-in page → forgot mode → a seeded address →
    the notice; the test awaits
    `origin.mail.supervisor.settled()`, reads the link
    from `origin.sender.messages`, opens `baseUrl +
    pathname + hash`, types a 15-character password
    twice, lands on the dashboard, and `location.hash`
    is `''`; then signs out and signs in with the new
    password.
  - 'a spent link shows the refusal and the way to ask
    again'.
  - 'a page with no token sends no ticket request': the
    page's network log (CDP `Network`) holds no request
    to `/api/authentication/authorize` or
    `/api/authentication/password-tickets/` (boot's
    session probe to `/api/authentication/token` is
    expected and ignored).
  - 'a short or mismatched password is refused before
    sending': no request to `/api/authentication/authorize`.
- [ ] **Step 2: Commit** `Pin forgot password and the set-password page`;
  `GATE`; `./bin/test browser`. Expected: the new file
  FAILS (no forgot mode, no page); no other file fails.
- [ ] **Step 3: Implement** the page, the mode, the
  registry entry, and the registry pins.
- [ ] **Step 4: Commit** `Add forgot password and the set-password page`;
  `GATE`; `SUITE`; `./bin/test browser`. Expected: exit
  0 each. A red run: amend this commit with the fix, then
  rerun.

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
  `GATE`; `SUITE`; `./bin/test browser`. Expected: exit 0
  each.

### T1.11: Stage 1 docs

Agent `coder`, `writes`. Depends: T1.3, T1.9, T1.10.

- [ ] `ARCHITECTURE.md`: required env (`:49-52`) gains
  `FA_MAIL_TRANSPORT`, `FA_MAIL_API_KEY` (provider only),
  `FA_MAIL_FROM`, `FA_PUBLIC_ORIGIN`; the address is
  frozen on the PII PUT (who can still DELETE it, and
  that a DELETE ends sign-in until "A verified change of
  a person's address" ships); a new KNOWN seam: a
  set-password redemption can land its `set` after a
  revocation it did not see (no latch covers the ticket's
  third liveness condition; harmless, as the mailbox's
  holder could ask again after the revocation; T1.7's
  residual); the KNOWN seams "A raw dump
  still has verbatim auth messages" (the set-password
  request's secrets hold the spent token and the new
  password) and the throttle seam (the new path; the mail
  caps, all per process, each bounded at
  `MAIL_COUNTER_MAX_KEYS`; full, a counter evicts its
  least recently admitted key, so a flood of fresh keys
  can give one victim's address up to three more mails
  per 10,000 requests: no takeover, no enumeration, and
  recovery stays on for everyone else); the PII removal
  seam gains the PUT that races a DELETE (T1.4's
  residual); the drain's bound and what a send cut short
  by shutdown leaves (T1.2). The permission covenant
  (`ARCHITECTURE.md:20-24`: `--allow-net` and a scoped
  `--allow-env`, no `--allow-read`) gains the write
  grant: `--allow-write=fa-outbox`, relative to the
  launch directory, one directory and no other (D1, with
  the three launch directories T1.3 names).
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
  (twice), `:785`, `:786`, `:790-791` (the quoted test
  title, now 'PAGE_REGISTRY is 26 HTML page files …'),
  and `:793`, `auth/set-password.html` named; new B cases
  for forgot password and set-password; the Members
  detail case shows the address read-only.
- [ ] **Commit** `Document the mail seam and the ticket`;
  `GATE`; `SUITE`.

### R1: Segment review, Stage 1

Agent `architect`, `read-only`. Depends: T1.11.

Review `git diff first-sign-in-stage1..HEAD`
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

### Q1: Squash Stage 1; Layer 1 and the browser suite

Agent `coder`, `writes`. Depends: R1 approves.

- [ ] `git reset --soft first-sign-in-stage1`; commit
  `Let a person set a password from a mailed link`.
- [ ] `./bin/test validate`. Expected exit 0.
- [ ] `./bin/test browser`. Expected exit 0 (Stage 1's
  Layer 2 oracle; G2's unit gate repeats it). Red on
  either: XG, then rerun.
- [ ] `git tag -f first-sign-in-stage2 HEAD`.

---

## Stage 2: an invitation to an address

### Stage 2 as it is built

The manager keeps this note as tasks finish. Where it and
a later task's text differ, this note is the tree.

- **Q1 is done.** Stage 1 is one commit, `Let a person
  set a password from a mailed link`; Layer 1, the
  Postgres suite, and the browser suite are green on it.
  Its 58 commits rest under the local tag
  `first-sign-in-stage1-presquash`.
- **T2.1 is built** (`Give invitation tests a handler
  with mail`). The task's search was stale and too
  narrow: 22 files POST an invitation through a handler,
  21 in memory and `tests/browser/invitations.test.ts`.
  Each such POST goes through
  `mailHandler(alwaysSent).handle(db, request)` on the
  test's own `db`; a helper builds a fresh mail on each
  call, and no file shares one at module level. Any new
  test that POSTs an invitation does the same.
  `tests/api-roster-verb-gaps.test.ts` POSTs
  `/invitations/sent` and a bogus name, which answer 404
  and are not the mail door.
- **T2.2 is built** (`Pin the identity-creation hold`,
  `Add the identity-creation hold`), its constant, its
  declaration, and its `Tx` method as the Interfaces
  block has them.
  - `api/backend-postgres.ts` also exports
    `IDENTITY_CREATION_HOLD_SQL`, shaped like
    `ORGANIZATION_ROW_FOR_UPDATE_SQL`;
    `tests/pg-races.test.ts` arms on it the same way.
  - Call the hold only inside
    `backend.transaction('readwrite', …)`: on a read it
    throws `Cannot write in a readonly transaction.`
  - It contends only with itself. No statement locks,
    updates, or deletes the root row; a read of the root
    and a pair's INSERT pass it (pinned). Hold, then the
    organization row: no cycle.
  - **For R2:** the Postgres hold does not judge its
    answer, where `holdOrganization` throws on an empty
    one. An organization's id comes from a request; the
    root's presence is boot's gate (`assertLedgerRoot`),
    so a check here is Internal Defense. The reviewer
    weighs it.
  - Not pinned: `tests/pg-explain.test.ts` has no case
    for the hold's body.
  - **T2.8:** the counts are stale as well as the list.
    `SCHEMA.md` ("EXECUTE on eight functions, the DDL's
    five and the fence's three"; "Three `SECURITY
    DEFINER` functions") and `ARCHITECTURE.md` ("eight
    named functions") are now nine and four.
  - **A2's report says:** a database seeded before this
    unit lacks the function. It boots and serves, and
    once T2.3 lands every invitation POST answers 500
    (SQLSTATE 42883) until a wipe and reseed.
- **A mutant never wears a real subject.** A builder who
  proves a pin on a commit (the scripts refuse a dirty
  tree) commits the mutant on top under a subject that
  says so, and drops it with `git reset --hard HEAD~1`.
- **T2.3 is built** (`Pin invitations to an unknown
  address`, `Extract the invitation's membership
  parent`, `Invite any address under the creation
  hold`). The design's "As built" under the invitation
  POST holds the manager's calls: the password rule,
  the mail that names no organization, the same reads
  on every path.
  - `postOrganizationInvitation` takes `mail` as its
    eleventh parameter; `postSeedInvitation` keeps the
    ten. `deliveryEventSibling(name, at, outcome)`
    mints its own document id.
  - Private in `api/invitations-domain.ts`, and shaped
    for T2.5 to reuse: `deliverInvitation` (send, then
    land the event, `notify` in a `finally`),
    `holdsLivePassword`, `lacksName`,
    `invitationParentOf`, `invitationWriteOf`,
    `newPersonSiblings`, `holderOf`.
  - Events rest at `deliveriesPathOf(name)`, body
    `{ at, outcome }`, `at` the request's `requestAt`,
    in a second statement under the POST's
    `operation_id`.
  - `tests/api-invitation-address.test.ts` compares
    whole answers through a local `wholeAnswerOf`;
    T2.4's normalizer may replace it.
  - The seed's count stays 2553.
    `tests/api-invitation-document.test.ts` counts 11
    and 27 pairs where it counted 9 and 21.
  - **T2.6:** `client/invitations.ts` still maps a 404
    to `'no-identity'`, now unreachable.
    **T2.7:** `web-app/members/index.ts` still holds
    that answer's copy. **T2.8:** `TEST-PLAN.md` case V2
    still describes the 404 and cites the old test
    title; `API.md` and `TODO.md` name the handler by
    old lines, and the seed's door is
    `postSeedInvitation`.
  - **For R2:**
    - an address held by an identity that is not a
      person attaches and gets a ticket that
      `judgePasswordTicket` refuses (`no-address`);
      untested, and the design is silent;
    - each invitation scans every identity's PII twice,
      the second time under the global hold;
    - a membership head that moves between the read and
      the statement answers the latch's 409 or 412 and
      is not retried; a credential or a name that
      changes there is not judged again under the hold;
    - a ticket's lifetime is the invitation's, which
      the request chooses (decision 9, and a TODO entry
      T2.8 files). The smallest cap is a server-side
      bound on the ticket alone; the operator's call.
- **No agent of type `architect` runs from here on**
  (the operator, after T2.6: the Fable budget is
  spent). R2, B2, and RA go to `planner`; R2 and B2
  each to two independent reviewers splitting the
  work, and the manager checks each finding against
  the code before a fix round. Commits from T2.4 on
  carry `Co-Authored-By: Claude Opus 5.5
  <noreply@anthropic.com>`.
- **T2.4 is built** (`Pin the invitations views to one
  answer per path`, `Join no invitee name on the
  invitations views`).
  - `identityKindJoin` decides by each row's own state,
    not the view's: `invitee_name` only for `accepted`
    and `removed` (`MEMBERSHIP_VIEW_STATES`, now
    exported from `api/membership-gate.ts`),
    `latest_delivery` only for `pending`. The item GET
    has no view, and an unfiltered read mixes states.
  - `latest_delivery` is the last event in the store's
    (response_at, id) order, read once per view in one
    batched read; a malformed event is a 500.
    `shared/types.ts` holds `InvitationDelivery`.
  - An invitee with no live address carries
    `identity_kind`, and `latest_delivery` when
    pending, with no `invitee_email`.
  - `api/membership-search.ts` is unchanged: no search
    reaches a pending, declined, or revoked row.
  - **The whole-answer normalizer** is
    `tests/fixtures/whole-answer.ts` (`wholeAnswerOf`,
    `WholeAnswer`, `VARYING_HEADERS`, `substituted`);
    `tests/http-fixtures.ts` exports
    `deliveryEventsOf(db, name)`. Memory stamps are
    milliseconds: two events in one millisecond order
    by random id.
  - The presenter's title is the address and its
    subtitle the dates; `latestDelivery` is on
    `SentInvitation` and rendered by no page yet.
- **T2.5 is built** (`Pin Resend of a pending
  invitation`, `Resend an invitation and record its
  delivery`).
  - `deliverInvitation(db, mail, name, email, ticket,
    nameBlank, recorded)` is the one send-and-record
    path: the invitation POST records an `events`
    statement, Resend a `siblings` statement whose
    parent is the event, answered `created`.
  - The 412 is a local `latchHolds` over the whole
    If-Match list (RFC 9110 §13.1.1), because
    `isStalePairLatch` reads one tag and would pass a
    list of stale ones.
  - Credential heads are read before the counter, as
    the POST does, so a 500 spends nothing.
  - The received pair is a POST at `/invitations/<name>/`
    named `deliveries`, off the events collection.
  - The client verb is
    `postInvitationDelivery(ctx, sent.message)`; the
    answer is the event's message, a 409 or 412 a
    `RequestError`. Resend leaves the invitation's head
    where it was, so the held message latches again.
  - `api/api.ts` names the route in
    `invitationWriteOwnsNotification`; the API
    documentation lists Resend's 201, 409, and 429.
  - **For R2:** Resend's `Location` names a storage
    path no GET serves, where the invitation POST's
    names the API nest; a replayed Resend sends again
    (its counter, three an hour, bounds it); the
    invitation POST's 429 is missing from the API
    documentation's answers.
- **T2.6 is built** (`Pin a human member statement to
  400`, `Retire the members statement's human kind`).
  - `kind: 'human'` is refused as any unknown kind:
    400 `{"error":"invalid member kind \"human\" on
    MembershipCreate"}`.
  - `postHumanMemberCreation`,
    `humanMemberCreationFromDraft`, and the dialog's
    human form are gone; `InvitationOutcome` is
    `'sent' | 'already-member'`, and a 404 from the
    invitation POST throws.
  - The Add Member dialog now opens on AI, its first
    remaining radio.
  - `POST identities/` with `kind: 'person'` still
    lands an identity with no address (SP-6's to
    retire); what is pinned is that only an invitation
    lands an address on a new identity.
  - `tests/identity-fixtures.ts` exports
    `seedProfiledPerson`; tests that stood a member up
    through the human kind now seed one.
  - **T2.8:** `API.md` still lists the human kind;
    `TEST-PLAN.md` cites the retired tests and relies
    on the human add in AA5 and the later Jordan Rivera
    steps, and describes `no-identity`; `TODO.md` names
    `postHumanMemberCreation`.
- **T2.7 is built** (`Pin inviting an address from the
  pages`, `Answer an invitation with the invitation it
  granted`, `Invite and resend from the members
  pages`).
  - `postInvitation` answers `{ kind: 'granted',
    invitation }` or `{ kind: 'already-member' }`. The
    dialog reads `getSentInvitations(ctx, 'pending')`
    and reports the row whose `id` is the answer's
    `body.id`; nothing in the report comes from the
    POST, and its markup is the same on both paths.
  - The dialog stays open and reports in
    `#invite-member-report` (`role="status"`); its
    footer reads "Close". The sent list shows, on a
    pending row, the address, its dates, its delivery
    line, Resend, and Revoke; declined and revoked rows
    show no delivery and no Resend.
  - `tests/browser/invite-address.test.ts` walks the
    invitee in a fresh browser context, because the
    auth throttle allows five counted requests a minute
    per origin. Its Resend 429 is answered by hand.
  - **For R2:** `postInvitation` maps every 409 to
    `'already-member'`, `the invitation contended;
    retry` too, so a contended invite reads as "Already
    a member"; the invitation POST's 429 shows the
    generic failure toast; every browser origin's
    sender is `alwaysSent`, so no browser test tells a
    report read from the list from one composed as
    sent; `tests/browser/former-member.test.ts` 'workbox
    Archived by Me still loads after B28 (WB3)' timed
    out once and passed on rerun.
- **T2.8 is built** (`List the invitation's 429 in the
  API documentation`, `Document invitations to an
  address`).
  - New TODO entries are slotted by TODO.md's key, not
    by the task's "in `## Later work`": the key puts a
    harm-1 or 1L fix with no trigger in the Critical
    functionality path, so "An identity's kind can be
    changed" (`1 · II · C1`), "A client chooses an
    invitation's lifetime, and so its ticket's", "The
    wire token PUT re-arms a spent refresh jti", "A
    long chain cannot be revoked", and "token-exchange
    mints a session from an access token, so neither a
    chain's revocation nor its lifetime bounds one" sit
    there; "Tie the sign-in rehash to the head it
    verified" waits on a trigger and stays in Later
    work.
  - TEST-PLAN.md: AA5 invites Jordan Rivera, who joins
    through the outbox's `&name` link; V2 retires the
    404; V11 to V13 are new (the dialog's report, the
    delivery line, Resend).
  - Left as found, older than this unit:
    `tests/fixtures/replay-pins-key-probe.ts` is
    missing from AGENTS.md's list; G21's pin names a
    test that is not on master; older TEST-PLAN and
    TODO cites drift.
- **R2 ran as two `planner` reviewers** (server; client,
  pages, and documents). Both said REVISE; one finding
  blocked: a double-submitted invitation answered 200
  for a new address and 409 for a person with an
  account (and 412 to a POST with no precondition on a
  revoked re-invite), an oracle the byte table claims
  to close. The manager checked every finding against
  the code before F2.
- **F2 is built** (19 commits, from `Pin a
  double-submitted invitation to its first` to `File
  the invitation's scan, kind, and expiry stall`).
  - An attempt whose statement answers `stale` or
    `refused` starts again as a diverged one does (the
    membership parent is the only row that can), so a
    double submit is served the first one's
    invitation on both paths.
  - Resend's `Location` is the event's bare id,
    resolving under the API nest. The invitation POST's
    own `Location` still names `/organizations/…`
    without `/api`: older than this unit, left.
  - `shared/membership-refusal.ts` holds
    `MembershipActor`, `membershipTransitionRefusal`,
    and `ALREADY_MEMBER_REFUSAL`; `postInvitation`
    answers `granted`, `already-member` (that refusal
    alone), `contended` (any other 409), or `limited`
    (429). `postInvitationDelivery` answers
    `HttpMessage<InvitationDelivery>`.
  - `startOrigin` and `withAdminPage`
    (`tests/browser/fixtures.ts`) take a `MailAnswer`; a
    refusing sender pins that the dialog and Resend
    report from the list.
  - Resend re-enables its button in a `finally`, gives
    it focus after a 429 or a fault, and says the
    outcome from the answer when the list cannot.
  - TODO.md: "An invitation's PII scan grows with every
    identity" (`2 · XII · C1`, the reviewer's
    measurements); "An identity's kind can be changed"
    gains the invitations case; "Delete a pending
    invitation after `expires_at`" names the visible
    stall and is re-ranked `2 · I · C1`.
  - **Accepted, not changed:** a replayed Resend sends
    again (three an hour bound it); Resend racing a
    revoke can leave one extra mail and a ticket
    bounded by the invitation's expiry; the Postgres
    hold does not check the root row (boot does); the
    cap spent before the statement has no refund; a
    pending invitation sent again reports its earlier
    delivery.
  - **For Q2:** the S2 commit alone fails the
    pane-height test, which the next commit sets; the
    squash is green. The bell's
    `void renderSentInvitations()` leaves a failed read
    unhandled: older code, left.

### T2.1: Invitation tests hold a handler with mail

Agent `coder`, `writes`. Depends: Q1 green. Green to green:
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
handler for `mailHandler(alwaysSent).handle`. No assertion changes.

- [ ] Run `EDIT_LOOP` on each changed file. Expected:
  PASS before and after.
- [ ] **Commit** `Give invitation tests a handler with mail`;
  `GATE`; `SUITE`.

### T2.2: The identity-creation hold

Agent `architect`, `writes`. Depends: Q1 green.

**Files:** `api/schema-postgres.ts` (beside
`ORGANIZATION_ROW_BODY`, `:318-333`; `FA_FUNCTIONS`,
`:337-346`; `POSTGRES_FENCE`, `:363-…`), `api/db.ts`
(`Tx`, beside `holdOrganization`, `:248`),
`api/backend-postgres.ts` (beside
`ORGANIZATION_ROW_FOR_SHARE_SQL`, `:170-177`, and
`holdOrganization`, `:492-501`),
`api/backend-buffer-tx.ts` (beside `holdOrganization`,
`:431-441`), `tests/schema-postgres.test.ts` (beside
'the organization row functions read
ORGANIZATIONS_PATH', `:90`), `tests/pg-fence.test.ts`
(the function list `:1630-1650`, and the new hold cases,
in this file because `bin/test-postgres:57-71` runs its
files by name and this one is on the list),
`tests/identity-creation-hold.test.ts` (new, memory).
`SCHEMA.md` is T2.8's.

**Interfaces:**

```ts
// api/schema-postgres.ts. The root's address is written
// in the statement, as ORGANIZATION_ROW_BODY writes its
// path; tests/schema-postgres.test.ts pins it to
// ROOT_PATH and ROOT_NAME (api/ledger-root.ts:19-20).
// Never interpolate an imported constant here: the
// schema SVG resolves ${…} only from this file
// (web-app/app/schema-svg.ts:579-611, :636-665).
export const IDENTITY_CREATION_HOLD_BODY =
    "SELECT id FROM fa_message_pairs"
    + " WHERE path = '/migrations/' AND name = '0000-root'"
    + ' FOR UPDATE';
```

```sql
CREATE OR REPLACE FUNCTION fa_identity_creation_hold()
RETURNS SETOF uuid
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path FROM CURRENT
AS $$ ${IDENTITY_CREATION_HOLD_BODY} $$;
```

`FA_FUNCTIONS` gains `'fa_identity_creation_hold()'`, so
PUBLIC is revoked and `fa_api` granted EXECUTE by the
existing lines.

```ts
// api/db.ts, on Tx: the global hold every invitation
// POST takes before it reads PII. Postgres locks the
// ledger root FOR UPDATE through the owner's function;
// memory transactions are serial, so its twin only
// asserts a writable transaction.
holdIdentityCreation(): Promise<void>;
```

- [ ] **Step 1: Red tests.**
  `tests/schema-postgres.test.ts`: 'the creation hold
  reads the ledger root': the body holds
  `"path = '" + ROOT_PATH + "'"` and
  `"name = '" + ROOT_NAME + "'"` and ends `FOR UPDATE`.
  `tests/pg-fence.test.ts`: the function list gains
  `['fa_identity_creation_hold', false, true]`; 'the
  creation hold blocks a second holder until commit', as
  `fa_api_compose`: the second transaction's hold under
  `SET LOCAL lock_timeout = '200ms'` fails with `55P03`
  while the first is open, and succeeds after it commits;
  'fa_api gains no relation right': the relation-rights
  pin (`relationRights`, near `:1655`) is unchanged.
  `tests/identity-creation-hold.test.ts` (memory):
  `holdIdentityCreation` in a readonly transaction throws
  as `holdOrganization` does; in a readwrite one it
  resolves.
- [ ] **Step 2:** `EDIT_LOOP tests/identity-creation-hold.test.ts`
  and `tests/schema-postgres.test.ts`. Expected: FAIL.
  Those two name symbols that do not exist yet
  (`holdIdentityCreation`, `IDENTITY_CREATION_HOLD_BODY`),
  so `deno check` refuses them and they cannot ride a red
  commit; they ride Step 4's. Commit only the
  `tests/pg-fence.test.ts` pins (SQL strings, no new
  symbol), `Pin the identity-creation hold`; `GATE`;
  `./bin/test postgres`. Expected: the new `pg-fence`
  pins FAIL, nothing else.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Commit** `Add the identity-creation hold`;
  `GATE`; `./bin/test schema` (the SVG resolves the new
  function); `SUITE`; `./bin/test postgres`. Expected:
  exit 0 each; on red, amend and rerun.

### T2.3: Invite any address under the hold

Agent `architect`, `writes`. Depends: T2.1, T2.2.

**The seed calls this handler today.** The mock seed
grants its one pending invitation (Stark, to the
unaffiliated identity) through the live
`postOrganizationInvitation`, with ten arguments, inside
the rehearsal's own transaction and before credentials
land (`api/mock-data.ts:393-401`, `:757-768`; comment at
`api/mock-data/seed-message-pairs.ts:1386-1390`; counted
in `EXPECTED_MESSAGE_PAIR_COUNT`,
`tests/mock-data-pairs.test.ts:165-175`). Under this task
the live handler needs mail, opens a transaction under
the hold, would find no password, mint a random ticket,
send, and land a delivery event: every seed would fail
or change its count and bytes. `seed` is a verb of the
binary, and no boot path builds a memory sender. So the
statement's core splits out, and the seed calls the core.

**Files:** `api/invitations-domain.ts`
(`postOrganizationInvitation`, `:749-817`;
`invitationFields`, `:719-746`), `api/mail-messages.ts`
(two messages), `api/mock-data.ts` (`:39` import,
`:757-768` call), `api/mock-data/seed-message-pairs.ts`
(the comment at `:1386-1390`), `api/routes.ts` (nothing
but the handler's new parameter, already threaded by
T1.1), `tests/api-invitation-address.test.ts` (new),
`tests/pg-races.test.ts`, and the tests that pin the
retired 404 (`grep -rn "no identity with that email"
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
// The seed's door: today's statement exactly, attach
// only. No hold (the rehearsal's memory transaction is
// already serial and is the only writer), no ticket, no
// send, no delivery event (manager's call D2), the same
// ten parameters. An address naming no identity throws
// Error('a seeded invitation names a seeded identity').
export async function postSeedInvitation(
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
): Promise<unknown>;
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

  Both doors share one private former of the membership
  parent (the transition judgment, `pendingMembership`,
  the genesis or in-order condition), so the seed's
  statement and the live attach statement cannot drift.

**The live handler, per spec §`POST organizations/:id/invitations/`:**

1. Outside: `requireWriteStamp`, `requireAdmin`;
   `invitationFields` (normalized); a missing `mail`
   throws `NO_MAIL`.
2. Per attempt (at most three, as
   `MAX_TOKEN_WRITE_ATTEMPTS`), outside: read
   `deriveIdentityPiiRows` and predict `attach(id)` or
   `mint`. For `attach`: read the membership head and
   judge as today (`unchanged` → `servedHead`, no ticket,
   no mail, no count, return; `refused` → 409, no count);
   read `deriveCredentialHeadsFor`; a ticket rides only
   when `currentPasswordCredential(heads)` is null (no
   identity argument; Stage 0 as built, rule 2). The
   derive's `Error` on a non-PUT head propagates as a 500
   (rule 3); it is never read as "no password". The
   address lookup never sees `''`: `invitationFields`
   refuses an empty or whitespace `email` with 400 before
   any read (rule 5), so `''` names no identity here, as
   at sign-in.
3. **The cap, once, before the send, ticket or notice
   alike:** on the first attempt that reaches here, on
   every path (`attach` with or without a ticket, and
   `mint`), before any ticket is minted and outside the
   ticket branch: `mail.caps.invitation
   .admits(organizationId + ' ' + email)` else 429
   `'too many invitations to that address'`, nothing
   landed. A replay or a 409 returned above, so spent
   nothing. The key holds no fact about other
   organizations.
4. Mint `generateIdentifier()` for a `mint` identity and
   the ticket. Form the received pair (`operationPair`)
   and the siblings: the pending membership first (the
   parent the 201 answers), and for `mint` the identity
   genesis `{ id, kind: 'person' }` at `/identities/` and
   the PII genesis `{ name: '', email, phone: '', bio:
   '' }` at `identityPrefixFor(id)`/`pii`, and the ticket
   (`expires_at` = the invitation's `expiresAt`).
   `formStateWrite` it.
5. In one `backed.backend.transaction('readwrite', …)`:
   `await tx.holdIdentityCreation()`; on the view, re-read
   `deriveIdentityPiiRows` (a nested read re-enters) and
   decide; when the decision differs from the
   prediction, return `'diverged'` and land nothing;
   else `return landStateWrite(view, formed)`.
   `executeLedger` takes the organization update lock
   inside it, after the hold.
6. `'diverged'` retries from 2; three diverged attempts
   answer 409 `'the invitation contended; retry'`.
7. After the commit, when the answer landed: send
   `invitationMessage(email, setPasswordLinkOf(origin,
   token, nameBlank))` when a ticket rode (`nameBlank` is
   true on `mint`, and on `attach` when the PII read has
   `name: ''`), else `invitationNoticeMessage(email,
   signInLinkOf(origin))`; land `{ kind: 'events',
   context: receivedPair, siblings:
   [deliveryEventSibling(name, requestAt, outcome.kind)] }`
   with `runStateWrite`, throwing if it does not land;
   `notify` as today; return the POST's answer.

- [ ] **Step 1: Red tests** `tests/api-invitation-address.test.ts`
  (through `mailHandler(alwaysSent)` unless named):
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
  - 'an empty or whitespace email is 400 and lands
    nothing, sends nothing, and spends no cap' (`''` and
    `'   '`), with a seeded identity whose PII `email` is
    `''` present: it is never attached.
  - 'a resent POST lands nothing, sends nothing, and
    spends no cap'.
  - 'a refused send lands a refused event':
    `mailHandler(() => ({ kind: 'refused', reason:
    'test' }))`.
  - 'the invitation counter answers 429 per organization
    and address, on both paths alike, and a forgot flood
    does not move it': for a new address and for an
    existing identity with a password, each in its own
    organization, `INVITATION_MAIL_LIMIT` POSTs (each a
    fresh invitation: decline or revoke between them)
    answer 201, and the next answers 429; the two 429s
    are byte-equal (the T2.4 normalizer).
  - 'an already-accepted identity is 409, as today'.
  - 'the seed's invitation is unchanged':
    `EXPECTED_MESSAGE_PAIR_COUNT` holds (2553), and the
    seeded Stark invitation has no ticket and no delivery
    event (`ownerPairsOf` over the seeded memory db).
  - `tests/pg-races.test.ts`: 'two organizations invite
    one new address at once': two `Promise.all` POSTs on
    the Postgres adapter; both 201; one identity whose PII
    holds the address.
- [ ] **Step 2:** `EDIT_LOOP tests/api-invitation-address.test.ts`.
  Expected: FAIL (404 for the new address; the seed case
  passes already, a guard for Step 3). The red commit must
  pass `GATE`, so these tests name no export this task
  adds: they write the deliveries path as a literal
  (`'/invitations/' + name + '/deliveries/'`) and reach
  the seed only through `sharedMockDb`. Commit both test
  files `Pin invitations to an unknown address`; `GATE`;
  `./bin/test postgres`. Expected: the race pin FAILS
  (two 404s), nothing else.
- [ ] **Step 3: Implement**; the seed calls
  `postSeedInvitation` (same arguments) and the comment
  at `seed-message-pairs.ts:1386-1390` names it; retire
  the 404 and the tests that pin it (rewritten to the new
  covenant: an unknown address answers 201; spec "The 404
  for an unknown address is gone");
  `./bin/generate-api-documentation`.
- [ ] **Step 4:** `EDIT_LOOP` the new file,
  `tests/mock-data-pairs.test.ts`,
  `tests/ledger-seed.test.ts`, and every
  `tests/api-invitation*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `Invite any address under the creation hold`;
  `GATE`; `SUITE`; `./bin/test postgres`. Expected: exit
  0 each; on red, amend and rerun.

### T2.4: The invitations views join no name

Agent `planner`, `writes`. Depends: T2.3.

**Files:** `api/invitations-domain.ts`
(`identityKindJoin`, `:500-531`, its collection callers,
and the item GET's join at `:625-635`),
`api/membership-search.ts` (`:112-122`, which searches
`invitee_name`), `client/invitations.ts`
(`SentInvitation`, `:84`, `sentViewOf`, `:104-125`),
`web-app/app/presenters/invitation-list.ts` (`:90`,
`:103`), `tests/invitation-surfaces.test.ts` (new), and
the tests that pin a name on a `pending`, `declined`, or
`revoked` row: `tests/api-memberships.test.ts:393`,
`:1475`, `:1520`;
`tests/invitation-pii-read-transaction.test.ts:175`;
`tests/http-fixtures.ts:395-430`
(`membershipJoinReader`);
`tests/presenter-invitation-list.test.ts:163`, `:187`;
`tests/adapters-invitations.test.ts:914`;
`tests/api-memberships-query.test.ts:434`;
`tests/drift-roster.test.ts:135`;
`tests/command-palette-search.test.ts:91`. Each is
rewritten to the new covenant (the row carries
`invitee_email` and no `invitee_name`; a search by name
finds no invitation row) or, where its covenant was the
name on an invitation, deleted with a one-line note
naming spec decision 7. None is loosened to pass.

**Interfaces:**
- `identityKindJoin` takes the view's states and joins
  `invitee_name` only for the memberships view
  (`accepted`, `removed`). For `pending`, `declined`, and
  `revoked`, in the collection, the item GET, and search,
  it joins `identity_kind` and `invitee_email`, and for
  `pending` also `latest_delivery: { at, outcome }`, the
  latest event by (response_at, id) at
  `deliveriesPathOf(name)`, absent when none (read as not
  delivered). Search on those states matches the address,
  never a name.
- `SentInvitation` loses `inviteeName` and gains
  `readonly latestDelivery?: { readonly at: string;
  readonly outcome: 'sent' | 'refused' | 'unreachable' }`.
  Under `exactOptionalPropertyTypes` the view sets the
  key only when the row has it (a conditional spread),
  never `latestDelivery: undefined`.

- [ ] **Step 1: Red test** `tests/invitation-surfaces.test.ts`:
  invite a new address and an existing identity with a
  password from one organization; compare, after
  replacing ids, `Date`, `request-id`, etag, `Location`'s
  id, and stamps with fixed tokens:
  - the two POST answers (status, header names, body
    keys and values);
  - the invitations collection in `pending`, then (after
    a revoke of each) `revoked`, and (after each invitee
    declines a fresh invitation) `declined`;
  - the item GET of each invitation in each state;
  - a search of the invitations view by the existing
    identity's name: no row on either path;
  - each row's `latest_delivery`;
  - the client view the invite dialog reports from:
    `getSentInvitations(ctx, 'pending')` over
    `inPageMailClient` (T1.1), each row's fields;
  - the invitation counter's 429: from a fresh
    organization each, `INVITATION_MAIL_LIMIT` POSTs to
    the new address and to the existing one (a decline or
    revoke between them), then one more each; the two
    429s (status, header names, body).
  Each pair is byte-equal. Red today: the existing
  identity's rows carry `invitee_name`.
- [ ] **Step 2:** `EDIT_LOOP`. Expected: FAIL.
- [ ] **Step 3: Implement**; rewrite or delete the pins
  named above, each as stated; the sent list shows the
  address without a name.
- [ ] **Step 4:** `EDIT_LOOP` the new file and each file
  named above. Expected: PASS.
- [ ] **Step 5: Commit** `Join no invitee name on the invitations views`;
  `GATE`; `SUITE`; on red, amend and rerun.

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
otherwise); read the invitation head under the path
organization (absent or foreign name 404; a foreign path
is the fence's 403); not pending, or `expires_at` at or
before `requestAt` → 409; the invitee holds no live
address (its PII removed, or its address `''`) → 409 (the
manager's call: there is nowhere to send, a `refused`
event would say a provider refused mail it never saw,
and the invitations view already omits that row's
address, so the 409 tells the organization admin nothing
new); `If-Match` naming another head
→ 412 (`isStalePairLatch` on the head read; the gate
answers 428 for none); then, before the send, ticket or
notice alike (outside the ticket branch),
`mail.caps.resend.admits(name)` else 429, so a 409 or a
412 spends nothing; then, outside: mint a ticket when the
identity holds no live password (`deriveCredentialHeadsFor`
and `currentPasswordCredential(heads)`; the derive's
`Error` on a non-PUT head propagates as a 500, never
"no password"), and land it alone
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
  - 'an invitee with no address is 409': once with the
    invitee's PII removed, once with its address `''`;
    nothing is sent, no ticket and no event land, and the
    counter is not spent.
  - 'a foreign membership name is 404'.
  - 'a non-PUT credential head is a 500, and nothing is
    sent': a DELETE pair landed under the invitee's
    credentials prefix below the gate; Resend answers 500,
    the sender holds no new message, and no event lands.
  - 'the Resend counter answers 429 per invitation, on
    both paths alike, and a 412 spends none of it': for a
    new address and for an existing identity with a
    password, `RESEND_MAIL_LIMIT` Resends answer 201 and
    the next 429, the two 429s byte-equal.
- [ ] **Step 2:** `EDIT_LOOP`. Expected: FAIL (404 no
  route).
- [ ] **Step 3: Implement**; a story sample;
  `./bin/generate-api-documentation`.
- [ ] **Step 4:** `EDIT_LOOP` and
  `tests/api-documentation-catalog.test.ts`. Expected:
  PASS.
- [ ] **Step 5: Commit** `Resend an invitation and record its delivery`;
  `GATE`; `SUITE`.

### T2.6: Retire the members statement's human kind

Agent `planner`, `writes`. Depends: T2.3.

**Files:** `api/validators.ts`
(`validateMembershipCreateBody`, `:1984-2104`: `kind:
'human'` is a 400), `api/invitations-domain.ts`
(`memberGeneses`'s `human` arm, `:934-964`), the
`MembershipCreate` type, `client/members.ts`
(`postHumanMemberCreation`, `:278-305`, goes),
`client/invitations.ts` (`InvitationOutcome` loses
`'no-identity'`, `:180-183`), `web-app/app/api-documentation-story.ts`
(`:1740`, the human sample becomes a service or AI
sample), `tests/address-normalization.test.ts` (its
members-statement case goes), and the tests sending
`kind: 'human'` or calling `postHumanMemberCreation`:
`tests/api-human-members.test.ts`,
`tests/adapters-members.test.ts`, `tests/store-acceptance.ts`,
`tests/api-organization-memberships.test.ts`,
`tests/api-organization-query.test.ts`,
`tests/api-memberships-query.test.ts`,
`tests/adapters-invitations.test.ts:509-515`, `:1531`;
and `tests/pii-address-freeze.test.ts` ('the members
statement cannot reach an existing identity's PII',
from T1.4), retired: with `kind: 'human'` a 400 it would
pass for a reason that is not its own. Census:
`grep -rlnE "kind: 'human'|postHumanMemberCreation" tests`.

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
  `GATE`; `SUITE`.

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
  `GATE`; `SUITE`; `./bin/test browser`. Expected: exit 0
  each.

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
    protocol`. Stage 0 already changed that entry: one
    sentence now says the wire route takes a revocation
    only and the server alone forms a set credential, and
    its seed cite reads `seed-message-pairs.ts:2423`; the
    entry T2.8 finds is that one, so its removal, not a
    cite fix, is all that is left of it;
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
    handle bounces" `Rank: 2L · I · C2`; and a fifth,
    "Tie the sign-in rehash to the head it verified": the
    rehash (`authorizePassword`, `api/authentication.ts`,
    its `$pbkdf2-sha256$` branch) verifies a head and
    lands a new `set` with nothing tying the write to the
    head it verified, so a revocation landing between is
    outranked. Trigger: before any change that leaves a
    live verifier older than the registered hasher (today
    both product hashers are scrypt, `server/boot.ts:120`,
    `server/postgres-seed.ts:95`, so no seeded database
    holds a head that takes the branch). Oracle: a
    revocation landing between the verify and the
    statement still refuses the next sign-in.
    `Rank: 1L · II · C2`, the operator's to re-rank.
- [ ] **Commit** `Document invitations to an address`;
  `GATE`; `SUITE`.

### R2: Segment review, Stage 2

Agent `architect`, `read-only`. Depends: T2.8.

Review the Stage 2 diff against "Stage 2's oracle" and
the anti-goals, with the byte table first: every surface
an organization admin is served, the invitation and
Resend 429s included, is equal between a new address
and an existing identity with a password, and each cap
counts before the send on both paths, never inside the
ticket branch; the
hold is taken by every invitation POST before its PII
read; the transaction body awaits only the hold, the PII
reads, and the statement; no send precedes its commit;
the lock order is hold, then organization. APPROVE or
numbered findings.

### F2: Fix round, Stage 2

As F0, against R2.

### Q2: Squash Stage 2; Layer 1

Agent `coder`, `writes`. Depends: R2 approves.

- [ ] `git reset --soft first-sign-in-stage2`; commit
  `Invite a person by address and mail the link`.
- [ ] `./bin/test validate`. Expected exit 0. Red: XG,
  then rerun.

### B2: Whole-branch review, unit 2

Agent `architect`, `read-only`. Depends: Q2 green.

Review `git diff first-sign-in-stage1..HEAD` (Stage 1's
and Stage 2's commits) as one unit: Stage 1 never stands
without Stage 2 (forgot password ships only beside the
retired human statement); both commits refuse
`provider`, and nothing in them would accept it; every
spec "What changes on shipping" line is done; the
TODO.md edits cite titles and carry `Rank:` lines.
APPROVE or numbered findings.

### FB2: Fix round, unit 2

Agent `planner`, `writes`. Depends: B2 with findings.
Each fix lands in the stage commit it belongs to:
`git commit --fixup=<that stage's sha>`, then
`git rebase --autosquash first-sign-in-stage1` (git 2.56
autosquashes without `-i`), then `git tag -f
first-sign-in-stage2 <Stage 1's new sha>`. A conflict is
BLOCKED, reported with its paths. When the rebase
rewrote Stage 1's commit, validate it alone:
`git checkout --detach <Stage 1's new sha>`,
`./bin/test validate`, `git checkout first-sign-in`.
Then `./bin/test validate` on the tip, and B2 again
until it approves.

### G2: Layer 2 and Postgres, unit 2

Agent `coder`, `writes` (exclusive). Depends: B2
approves.

- [ ] `./bin/test validate browser`; `./bin/test postgres`.
  Expected: exit 0 each. Red: XG.
- [ ] The composed server sends to its outbox. In ONE
  Bash command, as T1.3 Step 6 does (start in the
  background, wait for `^Outbox:`, act, then
  `kill -TERM "$pid"; pkill -TERM -P "$pid" sleep;
  wait "$pid"`), with a 600 s timeout and 5432 and 8091
  free (else BLOCKED): POST
  `http://localhost:8091/api/authentication/password-tickets/`
  with a seeded address (curl, `Content-Type:
  application/json`, an `Operation-ID`); expect 202; poll
  the printed `Outbox:` directory for up to 10 s for one
  file whose link starts
  `http://localhost:8091/auth/set-password.html#token=`;
  print only the file count and that prefix (never the
  token); then stop. After the wait, compose is down and
  the outbox is gone.
- [ ] Report the branch and both stage SHAs: Stages 1 and
  2 are built and rest on the adapter.

---

## The adapter's tail of unit 2

### The tail as built

The manager keeps this note. Where it and a task's text
differ, this note is the tree.

- **Q2, B2, FB2.** Stage 2 is one commit, `Invite a
  person by address and mail the link`. B2 ran as two
  `planner` reviewers (the server across both stages;
  the shipping list, the documents, and the pages):
  one approved, one asked for a test that exchanges a
  first credential's code. FB2 folded nine fixes into
  the two stage commits by `--fixup` and autosquash.
- **G2's composed-outbox step** waited: the harness's
  permission check gave no verdict on that command five
  times. Layer 2 and Postgres were green at its tip.
- **The operator's answers (2026-12-06)**, recorded in
  the design's decisions 1, 9, and 13:
  - the vendor and the sending domain are
    configuration: `FA_MAIL_TRANSPORT=provider:<vendor>`
    (`postmark`, `resend`, `sendgrid`, `sendgrid-eu`),
    `FA_MAIL_FROM`, `FA_MAIL_API_KEY`;
  - an invitation's ticket lives at most 14 days
    (`invitationTicketExpiry`, folded into Stage 2);
  - an identity's kind does not change: a commit of its
    own, `Refuse a change of an identity's kind`, 409
    `the kind cannot be changed`, closing TODO's "An
    identity's kind can be changed".
- **T1.12 is built** (`Send mail through the provider
  adapter`): `server/mail-provider.ts` holds the vendor
  table, each vendor's request and answer rules, and
  the retry loop; vendor names stay in that file. The
  vendors' facts were read from their own
  documentation on 2026-12-06. Boot refuses `provider`
  without a vendor (`MAIL_VENDOR_MISSING`), an unknown
  vendor (`MAIL_VENDOR_UNKNOWN`), and a key no header
  can hold (`MAIL_API_KEY_MALFORMED`).
- **RA ran as two `planner` reviewers** (the adapter;
  the cap and the kind). The adapter's three should-fix
  items (a malformed key, a timeout test that could
  hang, a console capture that missed `log` and
  `debug`) and the kind's missing test were folded in
  by FA.
- **Unit 2 is four commits and plan notes:** Stage 1,
  Stage 2, the kind refusal, the adapter. A2's "three
  commits" is four.
- **For the merge report:**
  - a deploy needs a wipe and reseed; every person is
    signed out once at their next refresh; a code from
    the ten minutes before answers 500 until it
    expires; on a database seeded before this unit an
    invitation POST answers 500 (and 429 after five per
    address), while sign-in, forgot, set-password, and
    Resend work;
  - production needs `FA_MAIL_TRANSPORT=provider:<vendor>`,
    `FA_MAIL_API_KEY`, `FA_MAIL_FROM`, and
    `FA_PUBLIC_ORIGIN` in Render's env, and the
    sending domain verified at the vendor with its SPF,
    DKIM, and DMARC;
  - a revoked or declined invitation voids no ticket,
    which lives at most 14 days;
  - at Postmark and SendGrid a retry can deliver a mail
    twice;
  - the API documentation's forgot sample names a
    seeded address on a real-world domain.
- **Open, the operator's:** a service identity's
  registration can be written by an organization admin
  of any organization where that service is seated, so
  that organization admin can take a token with the
  service's roles in every organization (TODO's "An
  organization admin seats an identity without its
  consent"). FA ranked the direct-seat leg `1L`; a
  service seated in two organizations, or re-seated
  after its removal, needs no second fault.

### T1.12: The provider adapter, unit 2's third commit

Agent `planner`, `writes`. Depends: G2. **Blocked:
operator names the vendor.** It lands on top of Stage 2
and is never folded into Stage 1 (manager's call D4): a
build that accepts `FA_MAIL_TRANSPORT=provider` must
already hold Stage 2's protections.

**Files:**
- Create: `server/mail-provider.ts`,
  `tests/mail-provider.test.ts`
- Modify: `server/mail-env.ts` (`mailSenderFor`'s
  `provider` arm; `NO_PROVIDER_ADAPTER` and its entry in
  `SAFE_BOOT_MESSAGES` go), `tests/mail-env.test.ts`,
  `ARCHITECTURE.md` (the vendor, its retention window,
  the sending domain's SPF/DKIM/DMARC as operator steps
  outside the tree), `TODO.md` ("Physical PII erasure —
  waits on its trigger": the vendor's retention window)

**Interfaces:**

```ts
export const MAIL_ATTEMPTS = 3;
export const MAIL_ATTEMPT_TIMEOUT_MS = 10_000;
export const MAIL_BACKOFF_BASE_MS = 250;
export const MAIL_BACKOFF_CAP_MS = 2_000;
// The vendor's HTTP API through platform fetch. Every
// attempt carries AbortSignal.timeout(attemptTimeoutMs);
// a retryable answer (timeout, network error, 429, 5xx)
// waits a full-jitter backoff capped at backoffCapMs. A
// 4xx other than 429 is 'refused'; attempts spent are
// 'unreachable'. Each reason is ours and names the
// attempt count; none holds the address, the text, or
// the key. The vendor's names stay in this file.
export function providerMailSender(input: {
    readonly apiKey: string;
    readonly from: string;
    readonly endpoint: string;
    readonly attempts: number;
    readonly attemptTimeoutMs: number;
    readonly backoffCapMs: number;
    readonly fetch: typeof fetch;
    readonly sleep: (ms: number) => Promise<void>;
}): MailSender;
```

Every key is required. `mailSenderFor` passes the
vendor's endpoint (a constant in this file), the four
constants, `globalThis.fetch`, and a `setTimeout` sleep;
the test passes the stub server's URL, an
`attemptTimeoutMs` of 50, and a recording sleep, so no
case waits on real time.

- [ ] **Step 1: Red tests** against a stub `Deno.serve`
  on port 0 (closed in a `finally`): one message
  accepted → `sent`, one attempt; one refused (the
  vendor's 4xx) → `refused`, one attempt; one that never
  answers → `unreachable` after `attempts`, each attempt
  aborted at 50 ms (the stub's pending responses are
  released in the `finally`); a 503 then 200 → `sent` in
  two attempts, the recorded backoff ≤ the cap; the key
  appears in the request's authorization header and in
  no `console` line (`tests/fixtures/console-capture.ts`).
  `tests/mail-env.test.ts`: `provider` with a key now
  builds a sender; the `NO_PROVIDER_ADAPTER` case goes
  (its covenant, "this build has no adapter", ends here).
- [ ] **Step 2:** `EDIT_LOOP` both. Expected: FAIL.
- [ ] **Step 3: Implement** to the vendor's documented
  send endpoint and success shape.
- [ ] **Step 4:** `EDIT_LOOP` both. Expected: PASS.
- [ ] **Step 5: Commit** `Send mail through the provider adapter`;
  `GATE`; `SUITE`. This is unit 2's third commit; it
  stays one commit, amended by FA's fixes.

### RA: Review the adapter

Agent `architect`, `read-only`. Depends: T1.12.

Review `git show HEAD` against the spec's "The provider
adapter" and the anti-goals "An optional mail key that
silently does nothing" and "Vendor vocabulary past the
adapter": every attempt bounded, retries capped, no
reason or log line holds the key, an address, or text;
no vendor name outside `server/mail-provider.ts`; boot
now accepts `provider` only with a key. APPROVE or
numbered findings.

### FA: Fix round, adapter

Agent `planner`, `writes`. Depends: RA with findings.
Fix, `git commit --amend` into the adapter's commit,
`SUITE`, and RA again until it approves.

### A2: Unit 2 merge-readiness

Agent `coder`, `writes`. Depends: RA approves (and H1
once the operator merged unit 1).

- [ ] `git log --oneline` above Stage 0 (or above master,
  after H1) shows exactly three commits: Stage 1's,
  Stage 2's, the adapter's.
- [ ] `./bin/test validate browser`; `./bin/test postgres`.
  Expected: exit 0 each. Red: XG.
- [ ] Report: unit 2 is ready for the operator's
  `--no-ff` merge; its deploy needs a wipe and reseed and
  the four mail names in Render's service env, with
  `FA_MAIL_TRANSPORT=provider`.

### XG: Fix a red gate

Agent `planner`, `writes`. Depends: a red Q0, Q1, Q2, G1,
G2, or A2 (or a red `SUITE` a task could not fix in two
amends).

- [ ] Read the gate's log; find the cause with a red test
  where it is behavior (a gate failure is not fixed by
  loosening the test it tripped).
- [ ] Fix it in the commit the failure belongs to: on a
  squashed stage, `git commit --fixup=<that stage's
  commit>` then `git rebase --autosquash <that stage's
  commit>^` (git 2.56.1 folds a fixup without `-i`); a
  conflict is BLOCKED, reported with its paths. On a
  working commit, `git commit --amend`.
- [ ] Tags never follow a rewritten commit. Record each
  tag's subject before the rebase and re-point each tag
  after it as H1 does: to `master` when the commit it
  named is in master, else to the rewritten commit with
  that subject. (`first-sign-in-stage1` names the plan's
  "as built" docs commit above Stage 0, never Stage 0's
  commit itself.)
- [ ] Every stage commit the rebase rewrote, other than
  the tip, is validated alone again: `git checkout
  --detach <its new sha>`, `./bin/test validate`, then
  `git checkout first-sign-in` (Global Constraints).
- [ ] Rerun the gate that went red. Repeat until green,
  then hand back to the gate task.

---

## Self-review

- **Spec coverage.** Stage 0: ledger order (T0.1),
  revocation-only wire PUT (T0.2), normalization (T0.3).
  Stage 1: freeze (T1.4), mail seam and env (T1.1-T1.3),
  caps (T1.1, used in T1.6, T2.3, T2.5), ticket (T1.5),
  forgot (T1.6), redemption with the name, the minimum,
  the chains, and the retries (T1.7), client (T1.8),
  pages (T1.9, T1.10). Stage 2: hold (T2.2), invitation
  and the seed's mail-free door (T2.3), views without a
  name (T2.4),
  deliveries and Resend (T2.5), human kind retired
  (T2.6), pages (T2.7). The adapter, unit 2's third
  commit (T1.12, D4). "What changes on shipping": T0.4,
  T1.11, T2.8. Every oracle line maps to a named test.
- **Types.** `CredentialHead`, `Mail`, `MailOutcome`,
  `TicketVerdict`, `deliveryEventSibling` are named once
  and consumed by the same names.
- **Proportion.** Code blocks are signatures, the SQL the
  spec fixes, and census commands; bodies are left to the
  implementer where a signature and a test decide them.
