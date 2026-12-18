# Stranger sign-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development to implement
> this plan task by task. Steps use checkbox (`- [ ]`)
> syntax for tracking.

**Goal:** A stranger asks for a link with an email
address, follows it, and lands signed in as the organization admin of a
new, empty organization, and no stranger who does so can
take or end anyone else's account.

**Spec:** `docs/superpowers/specs/stranger-sign-up-design.md`.
Executors read it and this plan. Do not reopen its
decisions.

**Tech stack:** Deno 2.9.8, TypeScript under `deno.json`,
`@std/assert`, WebCrypto, the memory and Postgres
backends, Chrome over CDP.

**Baseline:** branch `stranger-sign-up`. Line numbers were
read at master `573bd1363`, before
[the rebase](#the-rebase). Find a moved line by
the name beside it.

## Roles

This plan is written for a **conductor** who dispatches
every other agent and writes no product code.

- **Conductor.** Dispatches the tasks and the reviews.
  Alone commits, rebases, runs a `./bin/` script, or runs
  the API documentation generator.
- **`coder`.** Mechanical tasks, whose code this plan
  mostly holds.
- **`planner`.** Integration tasks, and every review.

A file that two tasks edit is edited by each of them, in
the wave of its own task. No two tasks of one wave name
the same file.

A reviewer never reviews what it wrote. Every task gets a
review, then fixes by the implementer, then the same
review again, until the reviewer approves. Ten tasks
also get a security review by a second `planner`: J1, J2,
I1, and I2 together, N3 and N2 together, W1, C3 and C4
together, and C5, whose review covers the link in C1.

## Global constraints

This section is the implementer's brief. Every dispatch
carries it verbatim, from the next line to the end of the
section, followed by the task's own text. Subagents read no
AGENTS.md.

Go to Medium Church!

**Where.** Work only in
`/Users/tmornini/code/fusion-angle/.worktrees/stranger-sign-up`.
Read `docs/superpowers/specs/stranger-sign-up-design.md`
first. Edit only the files your task names. Others edit
other files in this same worktree at the same time. If you
find that your task needs a file it does not name, stop
and say so.

**Never.** Commit, stage, stash, rebase, merge, push, or
create a worktree. Run any `./bin/` script. Dispatch an
agent. Send real mail. Read or print a secret.

**Run tests** one file at a time. This asks nothing of the
tree:

```bash
export DENO_DIR="$TMPDIR/deno-dir"
TZ=UTC deno test --frozen --no-check \
    --sanitize-ops --sanitize-resources \
    --allow-env --allow-read --allow-write --allow-net \
    --allow-run \
    --preload ./tests/hmac-test-key.ts \
    --preload ./tests/local-storage-stub.ts \
    --preload ./tests/session-storage-stub.ts \
    --preload ./tests/worker-name-prefix.ts \
    tests/NAME.test.ts
```

Then check types: `deno check --frozen api client shared
server tests web-app`. If either fails in a file you do
not own, another task is in the middle of an edit. Wait a
minute and run it again.

**Red first.** Write the named test, run it, and see it
fail for the reason the task gives. Then write the code.
Your report quotes the red line and the green one.

**Voice.** 78-column lines in code and scripts, 4-space
indent. No inline styles. `grant` is a verb only. Write
"organization admin" or "operator", never a bare "admin";
the role string and the type `'admin'` stay. The
identifier `org` is banned; write `organization`. In
`api/`, `server/`, `shared/`, and `web-app/app/` do not
use the English word "process" in a comment: AGENTS.md
counts them.

**Patterns.**
- RequestContext is the first argument to a client verb,
  and a verb returns an `HttpMessage`, an array of them,
  or a value that keeps one. `postPasswordLogin` and its
  kin return the session, and the new one does too.
- Presenters return SafeHtml.
- Storage is snake_case, the domain camelCase.
- Validators sit at the gate.
- No untyped `any`.
- A transaction body awaits only row operations. Hash,
  sign, validate, and form pairs before it.
- Times are RFC 3339 zulu strings, and the request's own
  stamp (`seed.requestAt`) is the only clock a request
  reads.
- A day is `MS_PER_DAY` (`shared/types.ts:318`) or
  `SECONDS_PER_DAY`. Write no other.

**Commandments touched.** Security: the answer tells
nothing, the link creates nothing until its signature
holds, and no organization admin reaches into another's
organization: of a member seated elsewhere too, an
organization admin writes the name, phone, and bio alone.
Atomicity: one statement or none. Uniformity: the new door
and the new method match forgot password and set-password.
Simplicity: no option nobody asked for.

**Abominations risked.**
- Swallowed failures. A `catch` names the error it
  expects and rethrows the rest.
- Defaults. A required variable has none, and an absent
  one stops the boot.
- Magical values. Every limit, lifetime, and path is a
  named constant.
- Test weakening. A rewritten test keeps every assertion
  whose covenant still holds, and your report lists each
  assertion that goes, with the reason.
- Internal defense. Do not guard what the gate has
  proved.

**Secrets.** A mailed token and an address are never
logged, put in an error's message, or written to the page,
a title, or storage. The one exception is the address
field Task C8 describes.

## Fixed names and words

Every task uses these exactly.

| Name | Value | Home |
|---|---|---|
| `MailPurpose` | `'sign-up' \| 'invitation' \| 'password-reset'` | `api/mail.ts` |
| `FA_MAIL_STREAM_SIGN_UP`, `FA_MAIL_STREAM_INVITATION`, `FA_MAIL_STREAM_PASSWORD_RESET` | one stream id each | `server/mail-env.ts` |
| `FA_CLIENT_ADDRESS` | `socket` or `header:cf-connecting-ip` | `server/boot.ts` |
| `CLIENT_ADDRESS_MALFORMED` | `'FA_CLIENT_ADDRESS must be socket or header:cf-connecting-ip'` | `server/client-address.ts` |
| the `/status` member | `'counted-as'` | `server/http-server.ts` |
| `SIGNING_KEY_MIN_BYTES` | 32 | `server/postgres-gate.ts` |
| `SIGNING_KEY_TOO_SHORT` | `'FA_JWT_HMAC_SIGNING_KEY must be at least 32 bytes'` | `server/postgres-gate.ts` |
| the fence's new 403 | `'forbidden: <METHOD> <path> names an identity seated in another organization, which it alone may change'` | `api/api.ts` |
| `MEMBER_DETAIL_WRITES` | the writes an organization admin makes for a member seated elsewhere too: `'PUT identities/:id/pii'` alone | `api/api.ts` |
| the refused removal's words | `"You cannot remove this person's personal information; they can."`, for any 403 (`removeFailedWords`) | `web-app/identities/identity-panel.ts` |
| `SIGN_OUT_CLOCK_ALLOWANCE_SECONDS` | 5 | `api/derive-identity-spine.ts` |
| `SIGN_UPS_ROUTE` | `'authentication/sign-ups/'` | `api/request-auth.ts` |
| `SIGN_UP_LINKS_PATH` | `'/authentication/sign-up-links/'` | `api/sign-up-links.ts` |
| `SIGN_UP_LINK_LIFETIME_SECONDS` | `SECONDS_PER_DAY` | `api/sign-up-links.ts` |
| `SIGN_UP_AUDIENCE` | `'fusion-angle-sign-up'` | `shared/sign-up-token-decode.ts` |
| `SIGN_UP_MAIL_LIMIT` | 3 | `api/mail.ts` |
| `SIGN_UP_TOTAL_MAIL_LIMIT` | 100 | `api/mail.ts` |
| `ORGANIZATION_MAIL_LIMIT` | 50 | `api/mail.ts` |
| `YOUNG_ORGANIZATION_MAIL_LIMIT` | 20 | `api/mail.ts` |
| `YOUNG_TOTAL_MAIL_LIMIT` | 100 | `api/mail.ts` |
| `YOUNG_ORGANIZATION_DAYS` | 30 | `api/derive-organizations.ts` |
| `SIGN_UP_CLIENT_LIMIT` | 10 | `server/throttle.ts` |
| `SIGN_UP_SITE_LIMIT` | 30 | `server/throttle.ts` |
| every daily window | `MS_PER_DAY` | `shared/types.ts`, today |
| `ORGANIZATION_WRITE_BUDGET` | 100,000 rows, 256 MiB | `api/write-budget.ts` |
| `SMALL_WRITE_BUDGET` | 10,000 rows, 32 MiB | `api/write-budget.ts` |
| `WRITE_BUDGET_SPENT` | `'too much was written today, try again tomorrow'` | `api/write-budget.ts` |
| `AUTHENTICATION_BODY_MAX_BYTES` | 4096 | `server/http-server.ts` |
| `DISPLAY_NAME_MAX_LENGTH` | 100 | `shared/text-rules.ts` |
| `PERSON_NAME_REFUSED` | `'a name is 1 to 100 characters on one line, with no formatting characters'` | `shared/text-rules.ts` |
| `ORGANIZATION_NAME_REFUSED` | the same, for `'an organization name'` | `shared/text-rules.ts` |
| `AI_MEMBER_NAME_REFUSED`, `SERVICE_MEMBER_NAME_REFUSED` | the same, for `'an AI member name'` and `'a service member name'` | `shared/text-rules.ts` |
| `PHONE_MAX_LENGTH` | 40 | `shared/text-rules.ts` |
| `BIO_MAX_LENGTH` | 2000 | `shared/text-rules.ts` |
| `PHONE_REFUSED` | `'a phone number is at most 40 characters on one line, with no formatting characters'` | `shared/text-rules.ts` |
| `BIO_REFUSED` | `'a bio is at most 2,000 characters, with no formatting characters'` | `shared/text-rules.ts` |
| `ORGANIZATION_CAP_REFUSAL` | 429 `'too many invitation mails from this organization today'` | `api/invitations-domain.ts` |
| `YOUNG_CAP_REFUSAL` | 503 `'new organizations cannot send invitations right now, try again later'` | `api/invitations-domain.ts` |
| its log line | `'young organizations mail cap reached'` | `api/invitations-domain.ts` |
| the method | `'sign-up'` | |
| its body keys | `name`, `organization_name` | |
| its contended answer | `'sign-up contended'` | `api/authentication.ts` |
| sign-up's total, spent | 503 `'sign-up is unavailable, try again later'` | `api/sign-up-request.ts` |
| its log line | `'sign-up mail cap reached'` | `api/sign-up-request.ts` |
| the work's label and log line | `'sign-up request'` | `api/sign-up-request.ts` |
| its logged refusal | `'invalid sign-up link: <reason>'` | `api/authentication.ts` |
| the link | `/auth/set-password.html#sign-up=<token>` | |
| the page's mode | `?mode=sign-up` | |

Mail, plain text. The lifetime is written from the
constant.

```
Subject: Finish signing up for Fusion Angle

Someone asked to sign up for Fusion Angle with this
address.

To choose a password and name your organization, open this
link within 24 hours:

<link>

If you did not ask, ignore this mail. Nothing is created
unless the link is followed.
```

```
Subject: You already have a Fusion Angle account

Someone asked to sign up for Fusion Angle with this
address, which already has an account.

To sign in:

<origin>/auth/

To set a new password:

<origin>/auth/?mode=forgot

If you did not ask, ignore this mail. Nothing has changed.
```

## The rebase

`rough-edges` is the sibling unit and lands on master
first. Waves 1 and 2 wait for nothing: they share no
hand-written file with it. Five tasks edit a file it
edits, so they wait for it: **I1, D3, N2, C10, and C11**.
Everything from wave 4 on waits behind them.

Between wave 2 and wave 3, when it has landed and no agent
is editing, the conductor alone:

- [ ] `git rebase master`. The one overlap is the generated
  files under `web-app/api-documentation/`, which B1
  regenerated: take master's, then run the generator and
  amend.
- [ ] Read the sibling's diff over the shared files below,
  and correct any task text it made wrong. Commit that as
  `Fit the sign-up plan to rough-edges`.
- [ ] `./bin/test validate`, so a later red is ours.

If it is late, A2, C2, and C7 may run before it, and
nothing after them. If it has landed by the end of wave 1,
rebase then, and run I1 and D3 with wave 2 and E1 with
wave 3. They share no file with those waves.

Its plan was being revised when this was written. Before
wave 1, check its file list against waves 1 and 2 once
more, by file name without the folder too: it names some
tests that way.

**Files both units touch.** From the two plans' file
lists:

| File | Ours | Theirs |
|---|---|---|
| `web-app/identities/identity-panel.ts` | I1: the refused removal's words | live repaints |
| `web-app/app/presenters/organization.ts` | D3: no domain, no billing date | a container's id, and repaints |
| `api/mock-data/seed-message-pairs.ts` | D3: one import | seeded addresses |
| `tests/browser/fixtures.ts` | N2: one argument; C10, perhaps | seeded addresses |
| `tests/develop-cli.test.ts` | N2: the variables `./bin/develop` grants, M1's among them | seeded addresses |
| `web-app/api-documentation/` | regenerated | regenerated |
| `ARCHITECTURE.md`, `TEST-PLAN.md`, `TODO.md` | C11: our own entries | its own |

In each, ours is the small change its task names. The
sibling's lines stay as they landed.

## Dependency graph

| Wave | Task | Agent | Depends on |
|---|---|---|---|
| 1 | M1 a stream for each purpose | planner | |
| 1 | P1 shared formers | coder | |
| 1 | B1 retire `POST identities/` | planner | |
| 1 | D1 dashboard note | coder | |
| 1 | D2 member marks | coder | |
| 1 | S1 name rule, token claims | coder | |
| 2 | A1 daily counters | coder | M1 |
| 2 | N1 the signing key's length | coder | M1 |
| 2 | C1 the link | planner | P1, S1 |
| 2 | C6 client verbs | coder | |
| 2 | J1 a seat's date | coder | P1 |
| 2 | J2 where a person lands | planner | J1 |
| 2 | N3 a small authentication body | coder | B1 |
| 3 | I1 a shared member's account is their own | planner | B1, and the rebase |
| 3 | I2 a sign-out stamp's bound | coder | |
| 3 | D3 empty domain and billing | planner | B1, and the rebase |
| 3 | N2 the client's address | planner | N1, N3, and the rebase |
| 3 | A2 invitations' daily limits | planner | A1, N3, P1 |
| 3 | C2 sign-up's counters and mails | coder | A1, C1 |
| 3 | C7 sign-in page, landing button | planner | C6 |
| 4 | W1 the write budget | planner | A2, I1 |
| 4 | E1 names at every door | planner | S1, B1, D3 |
| 5 | E2 a person's phone and bio | planner | E1 |
| 5 | C5 the redemption | planner | C1, D3, E1, P1 |
| 5 | C8 the page the link opens | planner | C6, C7, E1 |
| 6 | C9 Postgres | planner | C5, W1 |
| 7 | C3 the door | planner | A2, C2, C9, E1, W1 |
| 8 | C4 the client's limits | planner | C3, N2 |
| 9 | C10 the browser | planner | every task above |
| 10 | C11 documents | coder | all above |
| 11 | R whole-branch and security review | planner, twice | C11 |
| 12 | L land on the branch | conductor | R |

Tasks in one wave name no common file and run in
parallel. A wave starts when every task in the one before
it is committed. C9 has a wave to itself: nothing may
build on the redemption's statement before Postgres agrees
with it, and its proof needs a tree nobody else is
editing. The longest chain is the rebase, D3, E1, C5, C9,
C3, C4, C10, C11.

The waves order the work. The commits land in the order
`### Features and their commits` gives, which differs:
J1, of wave 2, lands ahead of B1, of wave 1.

| Files that several tasks edit | Tasks, in order |
|---|---|
| `api/mail.ts`, `tests/mail.test.ts` | M1, A1, C2 |
| `api/mail-messages.ts`, `tests/password-tickets.test.ts` | M1, C2 |
| `server/boot.ts`, `server/postgres-gate.ts`, `tests/server-main.test.ts` | M1, N1, N2 |
| `tests/pg-boot.test.ts` | N1, N2 |
| `tests/browser/fixtures.ts` | N2, C10 |
| `tests/client-password-setting.test.ts` | P1, E1 |
| `bin/build`, `bin/develop`, `bin/serve`, `tests/fa-prefix.test.ts`, `tests/serve-cli.test.ts` | M1, N2 |
| `api/invitations-domain.ts` | P1, A2 |
| `api/forgot-password.ts` | P1, C3 |
| `api/routes.ts` | B1, E1, E2, C3 |
| `api/validators.ts` | B1, D3, E1, E2 |
| `shared/text-rules.ts`, `tests/text-rules.test.ts` | S1, E1, E2 |
| `tests/human-save-words.test.ts`, `tests/mock-data-valid.test.ts` | E1, E2 |
| `api/memberships.ts` | P1, J1 |
| `api/api.ts` | I1, W1, C3 |
| `api/request-headers.ts`, `tests/request-header-states.test.ts` | N2, C3 |
| `api/authentication.ts` | J2, I2, E1, C5 |
| `tests/api-set-password.test.ts` | J2, E1 |
| `server/throttle.ts` | N3, N2, C3, C4 |
| `server/http-server.ts` | N3, N2, C4 |
| `tests/http-server.test.ts` | N3, N2, C3 |
| `tests/http-throttle.test.ts` | N2, C4 |
| `web-app/app/api-documentation-answers.ts` | N3, A2, I1, W1, C3 |
| `tests/api-documentation-catalog.test.ts` | B1, N3 |
| `web-app/app/api-documentation-story.ts` | B1, C3 |
| `web-app/app/auth-redirect.ts` | C7, C8 |
| `web-app/auth/set-password.ts` | E1, C8 |
| `tests/api-identity-fence.test.ts` | B1, I1 |
| `web-app/api-documentation/` | the generator, run by the conductor |
| `API.md`, `ARCHITECTURE.md`, `SCHEMA.md`, `AGENTS.md`, `README.md`, `TEST-PLAN.md`, `TODO.md` | C11 alone |

### Features and their commits

Each feature lands as a commit under its subject, in this
order, green at Layer 1 by itself, its API documentation
regenerated. P1 lands as two: the pure move `Move two
formers to their documents`, then `Name the address
refusal for any door`.

1. `Name the stream each mail leaves on` (M1)
2. P1's two, above
3. `Keep a seat's date from moving back` (J1), ahead of
   B1: B1's two generated invitation samples hold the
   date only J1's rule writes, so the generator's check
   passes at every commit only in this order
4. `Retire the person identity POST` (B1)
5. `Say what an empty organization lacks` (D1, D2, D3)
6. `Refuse a short signing key` (N1)
7. `Cap an authentication body at 4 KiB` (N3)
8. `Let the server say where a person lands` (J2)
9. `Keep a shared member's account their own` (I1)
10. `Count a sign-out stamp no later than it landed` (I2)
11. `Cap an organization's mail by the day` (A1, A2)
12. `Count a client by the edge's address` (N2)
13. `Hold every name to one rule` (S1's name half, E1)
14. `Bound a person's phone and bio` (E2)
15. `Rename display-name to text-rules`, alone: a rename
    never shares a commit with a content change
16. `Budget what is written in a day` (W1)
17. `Let a stranger sign up by a mailed link` (S1's token
    half, C1 to C10)

Beside them land these, each a commit of its own:

- the design and the plan, first;
- each pure move a content commit may not hold, ahead of
  the change that needs it, as the raw request's move to
  the fixtures is ahead of `Refuse a method the API
  cannot read as sent`;
- the commits ruled to stand alone, each a change no
  feature names, such as `Revoke a replayed chain once`
  and `Handle SIGTERM before saying listening`;
- after `Open a link pasted into the set-password page`,
  the browser walk's own commits, under `tests/browser/`
  alone, then `Mail a reset link only to a person with
  an account`;
- one documents commit, `Bring the documents up to the
  build`, last. Its hunks sit inside each other's text,
  and AGENTS.md and TODO.md cite line numbers and counts
  true only at the tip, so none squashes into its
  feature.

## Review focus

The failure modes a listed test could miss:

1. **A difference between address kinds that no status
   shows.** Compare whole answers, and prove the answer is
   formed before any read.
2. **A refusal that tells the kind.** All six refusals of a
   link answer the same bytes.
3. **An account half made.** Any refused or stale row
   refuses them all. Count rows before and after.
4. **The unclaimed path.** It is easy to test only the
   free one. Every redemption pin runs for both.
5. **A shared limit.** Spending one counter must not
   refuse another door, and a refusal must spend nothing.
6. **An address or token in a log, an error, or a visible
   column.** Search for both.
7. **A write route the fence forgets, or lets through.**
   Read the routes under `identities/:id` from the route
   table, never from a list typed into the test.
   `MEMBER_DETAIL_WRITES` holds one route, and each one
   added needs the operator's word.
8. **Two readings of one client.** The throttle, sign-up's
   limits, and `/status` take one value, computed once.
9. **A count that freezes the innocent.** For each budget
   and each mail limit, ask who else it stops, and who can
   put it right.

---

## Wave 1

### Task M1: A stream for each purpose

**Agent:** `planner`. **Depends on:** nothing. It is a
feature and a commit of its own.

**Files:** `api/mail.ts`, `api/mail-messages.ts`,
`server/mail-env.ts`, `server/mail-refusals.ts`,
`server/mail-provider.ts`, `server/mail-outbox.ts`,
`server/postgres-gate.ts`, `server/boot.ts`, `bin/build`,
`bin/develop`, `bin/serve`, `tests/mail.test.ts`,
`tests/mail-env.test.ts`, `tests/mail-provider.test.ts`,
`tests/mail-outbox.test.ts`, `tests/password-tickets.test.ts`,
`tests/server-main.test.ts`, `tests/fa-prefix.test.ts`,
`tests/serve-cli.test.ts`, `tests/compose-lib.test.ts`,
`tests/browser-origin.test.ts`.

- [ ] **Red.**
  - `mail-provider`: `'each purpose leaves on its
    configured stream'`: three streams named `a`, `b`, and
    `c`; one message of each purpose; the stub's bodies
    hold `MessageStream` `a`, `b`, and `c` in turn. Add
    the field to the whole-body pin at `:267`. `'no
    request leaves without a stream'`: send what each
    former in `api/mail-messages.ts` makes, and find a
    configured stream in every body.
  - `mail-env`, for each of the three: absent and empty
    with a provider are each `missing required env
    <name>`; set beside an outbox is refused by a message
    naming it; empty beside an outbox is accepted, as the
    key's is. `'readMailEnv reads its four names'` becomes
    its seven. Add the refusals to `'boot names each mail
    refusal'`.
  - `mail-outbox`: the file holds its five parts, with a
    `Purpose: <purpose>` line after the subject.
  - `server-main`: one refusal of each kind reaches stderr
    by name.
  - A pin, in whichever file drives a provider boot
    (`tests/server-main.test.ts:597-624`), that the
    `listening` line holds `mailStreams` with the three
    ids. Under an outbox the key is absent, so the
    `Object.keys` pin in `tests/pg-boot.test.ts` does not
    change.
- [ ] `api/mail.ts`:

```ts
// What a mail is for, in our words. The adapter alone
// knows what its vendor makes of one.
export type MailPurpose =
    'sign-up' | 'invitation' | 'password-reset';
```

  `MailMessage` gains `readonly purpose: MailPurpose`,
  required. The three formers state theirs.
- [ ] `server/mail-env.ts`: the provider transport becomes
  `{ kind: 'provider', apiKey, streams:
  Readonly<Record<MailPurpose, string>> }`. One constant
  maps each purpose to its variable, and each variable is
  read once. Boot reads the names under every transport,
  as it reads the key.
- [ ] `server/mail-provider.ts`: `providerMailSender` takes
  `streams`, and `bodyOf` writes `MessageStream:
  streams[message.purpose]`. Replace the comment at `:45`.
- [ ] Grants: the three join the mail names in `bin/build`
  (`:183`) and `bin/develop` (`:85-88`, whose comment says
  four). An ungranted read is `NotCapable`.
  `tests/fa-prefix.test.ts:751` lists them. `bin/serve
  --help` describes them, and `tests/serve-cli.test.ts`
  pins that. Leave `tests/develop-cli.test.ts` alone: the
  sibling unit edits it, and N2 adds the three to its list
  of grants.
- [ ] `compose.yaml` and `bin/compose-lib` set none, since
  both run an outbox. Say so where
  `tests/compose-lib.test.ts:243` and `:322` pin the same
  of the key.

**Green:** every file above, and the type check.

### Task P1: Share the address and membership formers

**Agent:** `coder`. **Depends on:** nothing.

**Files:** `api/invitations-domain.ts`,
`api/derive-identity-spine.ts`, `api/memberships.ts`,
`api/forgot-password.ts`,
`tests/client-password-setting.test.ts`,
`tests/address-shape.test.ts`.

No behavior changes, so there is no red test. The existing
tests are the proof.

- [ ] Move `holderOf` (`api/invitations-domain.ts:1051`),
  comment and all, to `api/derive-identity-spine.ts`,
  exported. Import it back.
- [ ] Move `storedMembership`
  (`api/invitations-domain.ts:257`) to
  `api/memberships.ts`, exported. Import it back.
- [ ] Stop and report. The conductor commits `Move two
  formers to their documents`.
- [ ] Rename `PASSWORD_TICKET_REQUEST_REFUSED` to
  `ADDRESS_REQUEST_REFUSED` in `api/forgot-password.ts`
  and the two tests. Its words do not change. The
  conductor commits `Name the address refusal for any
  door`.

**Green:** `tests/api-invitation-address.test.ts`,
`tests/api-invitation-resend.test.ts`,
`tests/api-forgot-password.test.ts`,
`tests/client-password-setting.test.ts`,
`tests/address-shape.test.ts`, and the type check.

### Task B1: Retire `POST identities/`

**Agent:** `planner`. **Depends on:** nothing.

**Files:** `api/routes.ts`, `api/validators.ts`,
`api/message-pair.ts`, `api/family-registry.ts`,
`web-app/app/api-documentation-story.ts`,
`tests/api-identities-create.test.ts`,
`tests/adapters-identity-roster.test.ts`,
`tests/api-identity-fence.test.ts`,
`tests/api-organization-memberships.test.ts`,
`tests/drift-identities.test.ts`,
`tests/drift-phase15-cores-parity.test.ts`,
`tests/message-plane.test.ts`,
`tests/route-surface.test.ts`,
`tests/api-documentation-catalog.test.ts`,
`tests/identity-fixtures.ts`.

- [ ] **Red.** In `tests/api-identities-create.test.ts`
  write `'POST identities/ is 405 and stores nothing'`: an
  organization admin posts `{ id, kind: 'person' }`; the
  status is 405, no identity document exists at `id`, and
  the pair count is unchanged. Today it is 201.
- [ ] Remove the route's `post` (`api/routes.ts:3894`),
  the `'identities/'` row of the write specs (`:3202`),
  `'identities/'` from the list at
  `api/message-pair.ts:1918`, and
  `validateIdentityCreateBody` with its type and keys
  (`api/validators.ts:3291-3330`). Remove every import
  that leaves unused: `ParentSibling` in `api/routes.ts`
  and `identityPersonSeedBody` in the story are two. `GET
  identities/` stays.
- [ ] Remove the story's `'POST identities/'` recipe
  (`:2262`). `IDENTITIES_COLLECTION` stays: line 681
  uses it for a service's facets.
- [ ] `api/family-registry.ts:68`: the `identities` row's
  comment calls its `createBodyIdField` LIVE. It is INERT
  now, in the words the `organizations` row uses.
- [ ] Add `seedBarePerson(db, id)` to
  `tests/identity-fixtures.ts`, formed as
  `seedServiceIdentity` is, with kind `'person'`. Every
  test below that posted only to get an orphan takes it
  from there.
- [ ] Rewrite the tests that posted:

| Test | Becomes |
|---|---|
| create `:84` and `:141` (an organization admin cannot read, write, or give PII to a membership-less person) | the same assertions over `seedBarePerson` |
| create `:111` (PII in the body), `:201` (service) | gone: 405 covers every body |
| create `:170` (a member is denied) | `'a plain member\'s POST identities/ is 403'`, the role policy's refusal, which is asked before the verb; nothing stored |
| create `:222`, `:249`, `:270` (stored shape, 201, resend 409) | gone with the create. C5 pins the stored identity a person gets |
| fence `:684` | `'POST identities/ is 405'` |
| memberships `:477` | the POST step asserts 405; the PII PUT onto a seeded orphan is still 403 |
| roster `:45`, `:111` | `seedBarePerson` |
| drift-identities `:330`, `:352`, `:382`, `:452`, `:606` | `seedBarePerson`; every assertion after the create stays |
| parity `:396`, `:412` | `seedBarePerson`; the same |
| message-plane, `'one request\'s received row keeps the received body and both ids'` | posts to another collection that creates. Its subject is the received row, so every assertion stays |
| route-surface `:12` | offers GET and not POST |
| documentation-catalog `:328` | `/identities/` leaves the list of creating collections |

  I ran the suite with the route gone, in a copy outside
  the tree. These files failed and no other did, beside
  the documentation tests that regenerating fixes. The
  review missed `tests/message-plane.test.ts`.

**Green:** every test file above,
`tests/pair-write-coverage.test.ts`, every
`tests/api-documentation-*.test.ts` after the conductor
regenerates, and the type check.

### Task D1: The dashboard says it has no objectives

**Agent:** `coder`. **Depends on:** nothing.

**Files:**
`web-app/app/presenters/dashboard-objective-aggregates.ts`,
`tests/presenter-dashboard-objective-aggregates.test.ts`.

- [ ] **Red.** `'no objectives says so and links to the
  organization'`: with no active objectives the card
  contains "No objectives yet.", a link whose `href` is
  `buildPageUrl('organization')` and whose text is "Add
  one on the Organization page.", and no `<ul>`. With one
  objective it contains the list and neither sentence.
- [ ] Render the note in place of the list.
  `mutedEmptyNote`
  (`web-app/app/presenters/empty-note.ts`) takes a string
  and this note holds a link, so use its classes here and
  do not change it.

**Green:** that test file and
`tests/presenter-barrel.test.ts`.

### Task D2: A member without a profile shows no empty marks

**Agent:** `coder`. **Depends on:** nothing.

**Files:**
`web-app/app/presenters/human-member-detail.ts`,
`web-app/app/presenters/member.ts`,
`tests/presenter-member-detail.test.ts`,
`tests/presenter-members.test.ts`.

- [ ] **Red.** Detail: `'a member with no title and no
  department shows no line for them'` (the rendered title
  section has no "•" and no empty `<p>`), and `'one of the
  two shows alone'` (a title with no department shows no
  "•"). List: `'a member with no title shows no badge'`
  (no `badge` element).
- [ ] In `buildReadonlyTitleSection` join the non-empty
  parts with " • ", and omit the paragraph when there are
  none. In the human row, omit the badge when the title is
  `''`. An AI's and a service's rows do not change.

**Green:** both test files and
`tests/members-detail-reduce.test.ts`.

### Task S1: Two shared rules

**Agent:** `coder`. **Depends on:** nothing.

**Files, all new:** `shared/text-rules.ts`,
`shared/sign-up-token-decode.ts`,
`tests/fixtures/display-names.ts`,
`tests/text-rules.test.ts`,
`tests/sign-up-token-decode.test.ts`.

- [ ] **Red.** `tests/fixtures/display-names.ts` exports
  `NAMES_ACCEPTED` and `NAMES_REFUSED`, which every door's
  test reads, written with escapes so a reader can see
  them. Accepted: `Acme`, `O'Brien`, `3M`, 100 letters, 100
  emoji, `\u0639\u0644\u06cc\u200c\u0631\u0636\u0627` (a
  Persian given name), and
  `\u{1F469}\u200d\u{1F4BB} Studio`. Refused: `''`, two
  spaces, 101 letters, and a letter each side of a line
  feed, a NUL, U+2028, U+202E, U+200F, U+2066, U+200B,
  U+00AD, U+FEFF, U+061C, and U+E0041; then, each alone,
  U+200C, U+115F, U+3164, U+FFA0, and U+2800.
  `tests/text-rules.test.ts`: each accepted one, with a
  space each side, comes back trimmed; each refused one is
  `undefined`; and `'Acme\n'` is `'Acme'`, since the
  trimmed text is what is judged.
- [ ] Write `shared/text-rules.ts`. This text was run
  against that list:

```ts
// What a person or an organization may be called, judged on
// the trimmed text, which is what every door stores. Two may
// share a name: the id is the identity.
export const DISPLAY_NAME_MAX_LENGTH = 100;

const RULE = 'is 1 to ' + DISPLAY_NAME_MAX_LENGTH
    + ' characters on one line, with no formatting characters';
export const PERSON_NAME_REFUSED = 'a name ' + RULE;
export const ORGANIZATION_NAME_REFUSED =
    'an organization name ' + RULE;

// Controls, line and paragraph separators, and format
// characters: the bidirectional overrides among them, which
// reorder the text around a name. Two format characters are
// spelling and stay: U+200C, which Persian writes inside
// words, and U+200D, which joins Indic letters and emoji.
const REFUSED =
    /[\p{Cc}\p{Zl}\p{Zp}]|(?![\u200c\u200d])\p{Cf}/u;
// A letter, a digit, a mark of punctuation, or a symbol that
// shows. Unicode counts four blanks among those, the Hangul
// fillers U+115F, U+3164, and U+FFA0, which are ignorable,
// and the braille blank, U+2800. A name of blanks and
// joiners alone is refused.
const VISIBLE =
    /(?![\p{DI}\u2800])[\p{L}\p{N}\p{P}\p{S}]/u;

// The name a door stores, or undefined when the rule
// refuses it.
export function displayNameOf(text: string): string | undefined {
    const name = text.trim();
    return [...name].length <= DISPLAY_NAME_MAX_LENGTH
            && VISIBLE.test(name)
            && !REFUSED.test(name)
        ? name
        : undefined;
}
```

- [ ] Stop for the conductor's commit, then **red** again:
  `tests/sign-up-token-decode.test.ts` pins that
  `decodeSignUpClaims` returns the claims of a well-formed
  three-part token without judging its signature, and
  `null` for: two parts, a middle that is not base64url,
  one that is not JSON, a JSON array, a missing claim, an
  extra claim, a wrong `aud`, an `email` that is no
  mailbox, an `exp` that is no integer, and a `jti` that
  is no identifier.
- [ ] Write `shared/sign-up-token-decode.ts`:

```ts
export const SIGN_UP_AUDIENCE = 'fusion-angle-sign-up';

export type SignUpClaims = {
    readonly aud: typeof SIGN_UP_AUDIENCE;
    readonly email: string;
    readonly exp: number;
    readonly jti: Id;
};

// The claims a sign-up token states, or null when it
// states none. The signature is not judged here: the page
// reads the address to show it, and the server trusts
// nothing until api/sign-up-links.ts has verified it.
export function decodeSignUpClaims(
    token: string,
): SignUpClaims | null;
```

  `atob` throws a `DOMException` and `JSON.parse` a
  `SyntaxError`. Catch those two and rethrow anything
  else.

**Green:** both new test files and the type check.

---

## Wave 2

### Task A1: A day's window, and one ask of several counters

**Agent:** `coder`. **Depends on:** M1.

**Files:** `api/mail.ts`, `tests/mail.test.ts`.

- [ ] **Red.** In `tests/mail.test.ts`:
  - `'the daily limits'`: `[ORGANIZATION_MAIL_LIMIT,
    YOUNG_ORGANIZATION_MAIL_LIMIT, YOUNG_TOTAL_MAIL_LIMIT]`
    is `[50, 20, 100]`.
  - `'a daily counter outlasts the hour'`: spend
    `caps.organization` for one key. One millisecond past
    the hour it still refuses; one past the day it admits
    the full limit again.
  - `'hasRoom counts nothing'`: asked a thousand times, it
    leaves the full limit, and it is false exactly when
    `admits` would be.
  - `'a refused ask spends no counter'`: two asks, the
    second counter full. `fullAsk` answers the second ask,
    and the first counter still has all its room. With
    both free it answers `undefined` and each is down one.
  - Rename `'the three counters are independent'` to
    `'the counters are independent'` and add
    `organization`, `youngOrganization`, and `youngTotal`
    to it.
- [ ] Give `liveStamps` and `mailCounterOf` a `windowMs`
  parameter, passed by every caller. The signature is
  `mailCounterOf(limit: number, windowMs: number, now: () =>
  number): MailCounter`. Export it: C4 builds the client's
  sign-up limits from it.
- [ ] Add `hasRoom` beside `admits`, and:

```ts
export type MailAsk = {
    readonly counter: MailCounter;
    readonly key: string;
};

// One mail asked of several counters: the first with no
// room, and nothing counted; or undefined, and every one
// counted. It awaits nothing, so no other request's ask
// comes between the look and the count.
export function fullAsk(
    asks: readonly MailAsk[],
): MailAsk | undefined {
    const full = asks.find(
        ({ counter, key }) => !counter.hasRoom(key),
    );
    if (full === undefined) {
        for (const { counter, key } of asks) counter.admits(key);
    }
    return full;
}
```

- [ ] Add `organization`, `youngOrganization`, and
  `youngTotal` to `MailCaps` and `mailOf`, each over
  `MS_PER_DAY`. Say in the type's comment what each is
  keyed by: the first two by the path organization,
  counting invitations and Resends together; the third by
  one key for all young organizations.

**Green:** `tests/mail.test.ts`, and the type check. No
existing assertion changes.

### Task N1: The signing key's length

**Agent:** `coder`. **Depends on:** M1.

**Files:** `server/boot.ts`, `server/postgres-gate.ts`,
`tests/pg-boot.test.ts`, `tests/server-main.test.ts`.

- [ ] **Red.** In `tests/pg-boot.test.ts`, `'readListenEnv
  refuses a signing key under 32 bytes'`: 31 ASCII letters
  are refused as `SIGNING_KEY_TOO_SHORT`; 32 are taken;
  eleven three-byte characters, 33 bytes, are taken; and
  `bootErrorMessage` passes the refusal whole.
- [ ] Judge it in `readListenEnv`, right after the key is
  read, by the length of its UTF-8 bytes. Say RFC 7518
  §3.2 in the comment. Add the message to
  `SAFE_BOOT_MESSAGES`.
- [ ] Twenty tests boot with the key `'k'` or pass it to
  `readListenEnv`: seven in `tests/pg-boot.test.ts` and
  thirteen in `tests/server-main.test.ts`, with more in
  `pg-boot` that only Postgres runs (`:610`, `:635`).
  Replace each with `'k'.repeat(64)`, which the file's
  other boots use. `tests/hmac-test-key.ts`, `bin/test`,
  and `bin/test-browser` keep their short key: none of
  them boots a server from the environment.

**Green:** both test files, and the type check.

### Task C1: The link

**Agent:** `planner`. **Depends on:** P1, S1.

**Files:** `api/sign-up-links.ts` (new),
`api/access-token.ts`, `tests/sign-up-links.test.ts` (new).

- [ ] **Red.** `tests/sign-up-links.test.ts`:
  - `'a minted token verifies and carries its address'`.
  - `'a token lives a day'`: live at one second under,
    `expired` at the day.
  - `'a changed byte is refused'`: change one character in
    each of the three parts in turn. Never `live`.
  - `'an access token is no sign-up link, and the
    reverse'`: `verifySignUpToken` of a real access token
    is refused, and `verifyAccessToken` of a real sign-up
    token is not valid.
  - `'a sign-up token signed with the access key is
    refused'`: form the same header and claims, sign them
    with `FA_JWT_HMAC_SIGNING_KEY` itself.
  - `'another header is refused before its signature'`:
    `alg: 'none'`, and `alg: 'HS512'`.
  - `'two tokens for one address differ'`.
  - `'an address stands free, unclaimed, or with an
    account'`: free for an unknown address and for one
    whose PII was removed; unclaimed for an invited
    person; an account for a person with a password, one
    whose only password was revoked, one with an accepted
    seat and no password, and a service.
- [ ] Export `hmacSigningKeyMaterial` from
  `api/access-token.ts`. Change nothing else there.
- [ ] Write `api/sign-up-links.ts` with this surface:

```ts
export const SIGN_UP_LINKS_PATH =
    '/authentication/sign-up-links/';
export const SIGN_UP_LINK_LIFETIME_SECONDS = SECONDS_PER_DAY;

// `email` is already normalized and a mailbox.
export function mintSignUpToken(
    email: string, requestAt: string,
): Promise<string>;

export type SignUpRefusal =
    | 'malformed' | 'bad-signature' | 'expired'
    | 'used' | 'has-account';

export type SignUpToken =
    | { readonly kind: 'refused';
        readonly reason: SignUpRefusal }
    | { readonly kind: 'live'; readonly email: string;
        readonly jti: Id; readonly exp: number };

// Reads no database. `expired` is judged against the
// request's own stamp.
export function verifySignUpToken(
    token: string, requestAt: string,
): Promise<SignUpToken>;

export type AddressStanding =
    | { readonly kind: 'free' }
    | { readonly kind: 'unclaimed'; readonly identityId: Id;
        readonly piiHeadId: Id;
        readonly pii: IdentityPiiEntity }
    | { readonly kind: 'account' };

export function addressStandingOf(
    db: DbAdapter, email: string,
): Promise<AddressStanding>;

export function signUpLinkIsUsed(
    db: DbAdapter, jti: Id,
): Promise<boolean>;

// { exp } under a handler genesis, as a spent assertion's
// document is (ASSERTION_JTIS_PATH).
export function usedSignUpLinkSibling(
    jti: Id, exp: number,
): StateSibling;
```

- [ ] Derive the key once per server, memoized as
  `signingKey()` is:

```ts
// HKDF (RFC 5869) over the server's one secret, so this
// key signs sign-up links and nothing else. `salt` is
// empty: the input is already a uniform secret (§3.1).
const base = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(hmacSigningKeyMaterial()),
    'HKDF', false, ['deriveKey'],
);
return crypto.subtle.deriveKey(
    {
        name: 'HKDF', hash: 'SHA-256',
        salt: new Uint8Array(),
        info: new TextEncoder().encode(SIGN_UP_KEY_INFO),
    },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false, ['sign', 'verify'],
);
```

- [ ] In `verifySignUpToken` compare the first segment
  with the one header this file mints, then the signature
  with `subtle.verify`, then `decodeSignUpClaims`, then
  `exp`. A header or a shape that differs is `malformed`.
- [ ] `addressStandingOf` reads `deriveIdentityPiiRows` and
  `holderOf`, then the holder's kind, then
  `latestPasswordCredential`, then
  `membershipsOfIdentity`, then the PII head. If that head
  is no longer a PUT the address is free.

**Green:** the new file, `tests/access-token*.test.ts`, and
the type check.

### Task C6: The client's two verbs

**Agent:** `coder`. **Depends on:** the fixed names only.

**Files:** `client/authentication.ts`,
`tests/client-sign-up.test.ts` (new).

The doors do not exist yet, so the tests stand a recorder
in for them: `tests/fixtures/recording-fetch.ts`.

- [ ] **Red.**
  - `'asking for a link posts the address alone'`: method,
    path `authentication/sign-ups/`, body `{ email }`. A
    429 and a 503 throw `RequestError`.
  - `'finishing sends the token and password on the
    credential line'`: one POST to authorize with `method:
    'sign-up'`, `name`, `organization_name`, and the
    challenge; the Basic line decodes to
    `<token>:<password>`; neither appears in the body.
  - `'a refused link answers null'` on 401, and `'a
    sign-in that stops after it is said so'`:
    `SignInUnfinishedError` when the token door refuses.
- [ ] Extract what `postPasswordSetting` does after it has
  built its fields into a private `postRedemption(ctx,
  methodFields, token, password)`. Both verbs call it.
- [ ] Add:

```ts
export async function postSignUpRequest(
    ctx: RequestContext, email: string,
): Promise<HttpMessage>;

export async function postSignUp(
    ctx: RequestContext, token: string, password: string,
    name: string, organizationName: string,
): Promise<SessionCredentials | null>;
```

**Green:** the new file,
`tests/client-password-setting.test.ts`, and the type
check.

### Task J1: A seat's date never moves back

**Agent:** `coder`. **Depends on:** P1 (the same
`api/memberships.ts`). **Security review:** yes, with I1
and I2.

**Files:** `api/memberships.ts`,
`tests/memberships.test.ts`, `tests/api-memberships.test.ts`,
`tests/api-identity-default-organization.test.ts`.

- [ ] **Red.**
  - `tests/memberships.test.ts`: `'a move dated before its
    head lands with the head\'s date'`, over every row of
    the table that has a head; `'a later move keeps its own
    date'`; and `'a retype keeps the date its seat began
    with'`, in place of the date the retype pin expects
    today.
  - `tests/api-memberships.test.ts`: `'an organization
    admin cannot backdate a seat'`: remove a member and
    seat them again, both dated 2001; each is 200, and the
    stored date is the one they accepted with. `'a seat
    dated far ahead can be removed'`: accept dated 2099,
    then remove dated now; 200. The retype pin there
    changes as above.
  - The default's file: `'accepting a stranger\'s
    invitation does not move where a person lands'`. A
    person with one seat and no default document accepts a
    second organization's invitation. That organization
    then retypes them, removes them, and seats them again,
    each dated 2001, and the first organization promotes
    them. After each step a fresh sign-in's token names
    the first organization.
- [ ] In `membershipTransition`:

```ts
// The date a move lands with. A retype keeps the one its
// seat began with, and no move is dated before the head it
// follows. A person with no default organization lands in
// their earliest seat (primaryMembershipOrganization), so an
// organization admin must not be able to make theirs the
// earliest. A date behind the head's is carried forward, not
// refused: two honest clocks differ, and a seat accepted
// with a date far ahead must still be removable.
function movedAt(
    typed: Typed,
    from: MembershipEntity | null,
    request: MembershipRequest,
): string {
    if (from === null) return request.at;
    return typed === 'retypes' || request.at < from.at
        ? from.at
        : request.at;
}
```

  Both dates are RFC 3339 zulu with six digits, which the
  gate proved, so text order is time order. Then `at:
  movedAt(row.typed, from, request)`.

In a copy outside the tree this broke two tests, the two
retype pins named above.

**Green:** the three test files,
`tests/api-organization-memberships.test.ts`,
`tests/api-invitation-*.test.ts`, and the type check.

### Task J2: Where a person lands is the server's to say

**Agent:** `planner`. **Depends on:** J1. **Security
review:** yes, with J1.

J1 keeps `identityDefaultOrganization`
(`api/authentication.ts:492`) answering an employee's real
employer, but the web app never asked it. With no saved
choice, boot and recovery read the default document and
fell to `reachable[0]` (`resolveActiveOrganization`,
`client/organization-session.ts:65`), and
`getOrganizations` sorts by id. So an employee who accepted
a stranger's invitation, signing in on a new browser,
landed in whichever organization had the lower id, and a
stranger can sign up until theirs does.

**Files:** `api/authentication.ts` (`grantTokenExchange`
alone), `client/organization-session.ts`,
`client/request-context.ts`, `client/organizations.ts` (a
comment), `web-app/app/app-boot.ts`,
`tests/api-authentication-token.test.ts`,
`tests/api-set-password.test.ts`,
`tests/adapters-organization-session-exchange.test.ts`,
`tests/adapters-shared-recovery.test.ts`. Hand the
conductor the sentence for
`web-app/app/api-documentation-answers.ts`, which N3
holds.

- [ ] **Red.** A person seated first at
  `0AAAAAAAAAAAAAAAAAAAAA` and later at
  `BAAAAAAAAAAAAAAAAAAAAA`, which comes first by id.
  - `tests/api-authentication-token.test.ts`, in place of
    `'a flat exchange carries orgs but no active org'`: an
    exchange that names no organization is scoped to the
    earliest seat; to the chosen default; past a chosen
    default that is no longer a seat, to the earliest; and
    for a person with no seat is 403 `'subject is a member
    of no organization'`, minting nothing.
  - `tests/adapters-organization-session-exchange.test.ts`,
    in place of the four `resolveActiveOrganization` pins:
    with no saved choice a session lands in the earliest
    seat; with a saved choice that is a seat, there; with
    one that is no seat, where the server says; with a
    chosen default, there; and with no seat, nothing is
    exchanged.
  - `tests/adapters-shared-recovery.test.ts`: recovery
    with no organization of its own, and from one that is
    no seat, lands in the earliest seat; from a seat, it
    stays.
- [ ] In `grantTokenExchange`, an exchange that names no
  organization takes `identityDefaultOrganization`, and a
  null is 403 `SUBJECT_HAS_NO_SEAT`. One that names one is
  unchanged.
- [ ] `postOrganizationSessionExchange` takes
  `organization: Id | null`, and null sends no
  `organization`. `resolveActiveOrganization` goes, and
  `postActiveOrganizationExchange(ctx, flatToken, chosen)`
  takes its place for boot and recovery: read
  `getOrganizations`; with none, exchange nothing and
  answer null; else exchange naming `chosen` while it is
  one of them, and none otherwise, and read the
  organization from the token. Neither path reads the
  default document any more.

In a copy outside the tree the door's rule broke six tests
in `tests/api-set-password.test.ts`, each an exchange by a
person or a service with no seat, about the credential a
token names. Each now seats its subject first. The
recovery pin on the failing operation id counts one
re-scope read, not two.

**Green:** the five test files, every test file that
names the exchange, the default organization, or
`getOrganizations`, and the type check.

### Task N3: A small body at the authentication doors

**Agent:** `coder`. **Depends on:** B1 (the same catalog
test). **Security review:** yes, with N2.

**Files:** `server/http-server.ts`, `server/throttle.ts`,
`web-app/app/api-documentation-answers.ts`,
`tests/http-server.test.ts`,
`tests/api-documentation-catalog.test.ts`.

- [ ] **Red.** In `tests/http-server.test.ts`, after
  `'body over 1 MiB is 413 and is not parsed'`:
  - `'an authentication body over 4 KiB is 413 and is not
    parsed'`: for `token`, `authorize`, and
    `password-tickets/`, 4,096 bytes reach the handler and
    4,097 do not, with a `Content-Length` and streamed
    without one. The same 4,097 bytes to `/api/ideas`
    reach it.
  - `'a padded forgotten password stores nothing'`: the
    real handler over a memory adapter, a person's real
    address, and a megabyte of spaces in the body: 413,
    and the pair count does not move.
- [ ] `server/throttle.ts`, beside its two kin:

```ts
// Any route under authentication/, throttled or not.
export function isAuthenticationPath(pathname: string): boolean {
    return pathname.split('/').filter(Boolean)[0]
        === 'authentication';
}
```

- [ ] `server/http-server.ts`: `readCappedBody` takes
  `maxBytes`, and `dispatch` passes `bodyMaxBytesOf` the
  parsed pathname:

```ts
// Every authentication route's. A token or a password rides
// a header line, never the body, so a real one is far
// smaller; and what these routes store may be charged to no
// one's write budget.
export const AUTHENTICATION_BODY_MAX_BYTES = 4096;

function bodyMaxBytesOf(pathname: string): number {
    const resource = stripApiMount(pathname);
    return resource !== undefined && isAuthenticationPath(resource)
        ? AUTHENTICATION_BODY_MAX_BYTES
        : REQUEST_BODY_MAX_BYTES;
}
```

- [ ] The documentation's 413 names both sizes
  (`api-documentation-answers.ts:206`), and the catalog
  test pins its sentence.

**Green:** both test files, `tests/http-throttle.test.ts`,
every `tests/api-documentation-*.test.ts` after the
conductor regenerates, and the type check.

---

## Wave 3

The [rebase](#the-rebase) comes first.

### Task I1: A shared member's account is their own

**Agent:** `planner`. **Depends on:** B1, and
`rough-edges` on master. **Security review:** yes, with
J1 and I2.

**Files:** `api/api.ts`,
`tests/api-identity-fence.test.ts`,
`tests/api-token-exchange-revocation.test.ts`,
`web-app/identities/identity-panel.ts`,
`tests/identity-panel-words.test.ts` (new),
`tests/identity-detail-remove-wording.test.ts`,
`web-app/app/api-documentation-answers.ts`, and the
generated `web-app/api-documentation/rooms.ts`.

**The ruling.** The operator: an organization admin must
be able to edit every member's details. So an organization
admin goes on editing the name, phone, and bio of every
member, through `PUT identities/:id/pii`, a member of two
organizations included; the address in that body is frozen
for every caller (`ADDRESS_FROZEN`). This task keeps that
write open and closes the others. It does not touch the
member form.

**Three choices are the operator's, and open.** Each is
built as "nobody but the member". A yes is one line in
`MEMBER_DETAIL_WRITES`, and moves its routes from the
first red test below to the second:

| Tag | The question | A yes adds to `MEMBER_DETAIL_WRITES` |
|---|---|---|
| (a) | May the organization admin of one organization sign a member out everywhere, when that member also belongs to another? | `'PUT identities/:id/token-revocations/:rid'` and `'POST identities/:id/tokens/:jti/revocation'` |
| (b) | May they revoke that member's password? | `'PUT identities/:id/credentials/:cid'` |
| (c) | May they erase that member's personal information, for good? | `'DELETE identities/:id/pii'` |

No answer opens `PUT identities/:id/tokens/:jti`,
`POST identities/:id/tokens/:jti/rotation`, or
`PUT identities/:id/providers/:eid`. The first makes a
refresh token that was spent or revoked work again, and
whoever kept it is then that person in their other
organization. The second spends their refresh token for
them. The third stores a way of signing in as them.

- [x] **Red.** In `tests/api-identity-fence.test.ts`, with
  `memberA` seated in B as well:
  - `'an organization admin writes no other document of a
    shared member'`: for every write route under
    `identities/:id`, read from `routes`, but those in
    `MEMBER_DETAIL_WRITES`, the organization admins of A
    and of B each
    get the fixed 403, whole, and nothing is stored. The
    file's own table of hops (`'an admin names only
    co-members on identity'`) holds the bodies, and fails
    by name on a route it lacks.
  - `'an organization admin makes each member detail write
    of a shared member'`: each organization admin's write
    of each route in the set lands and changes the ledger.
- [x] **Pins**, written and run before the fence changed:
  - `'an organization admin edits a shared member\'s
    details'`: each organization admin's
    `PUT identities/:id/pii` with a new name, phone, and
    bio is 200, the other organization admin's GET
    reads it, and the same PUT with another address is 409
    `the address cannot be changed here` and stores
    nothing.
  - `'she still writes them herself'`: her PII PUT and her
    own sign-out succeed.
  - `'reads do not change'`: both organization admins
    still GET her PII and her `tokens/`.
  - `'a shared member\'s tokens and providers stay
    closed'`: the three routes above are routes, and none
    is in the set.
  - `'a member learns nothing of where else a co-member is
    seated'`: a plain member of B gets the same whole
    answer, ids aside, for every refused write of a shared
    person as of a person seated in B alone, and stores
    nothing.
  - `'a pending invitation is no seat'`: with B's seat
    pending, declined, revoked, or removed, A's
    organization admin gets the same answers as where B
    never invited her, and never the fixed 403.
  - `'a service seated once is still its organization
    admin\'s'`.
- [x] In `api/api.ts`, beside `SELF_ONLY_TOKEN_ROUTES`,
  the exported set `MEMBER_DETAIL_WRITES`, holding
  `'PUT identities/:id/pii'`. In `dispatched`, after the
  co-membership check and inside the same block: when
  `callerIsAdmin`, the method writes, the route is not in
  the set, and `membershipsOfIdentity` answers an accepted
  seat in another organization, answer the fixed 403. The
  role is asked first, so a plain member's write is
  refused as before, with no read of other seats. The
  comment says what the check does not close: a seat
  accepted between its read and the write, and what an
  organization admin wrote while the identity was seated
  with them alone.
- [x] `tests/api-token-exchange-revocation.test.ts`. Its
  setup seated `USER_1` in `ORGANIZATION_A` and in the
  fixtures' own organization, whose organization admin
  then wrote her documents, so all six tests met the rule.
  A member's own token cannot write a token document, so
  she is seated once, in `ORGANIZATION_A`, and
  `adminOfA()` writes in place of `devToken()`. Every
  assertion stays.
- [x] The identities page. `removeFailedWords`, exported
  from `web-app/identities/identity-panel.ts`, answers
  "You cannot remove this person's personal information;
  they can." for a `RequestError` of status 403, and
  "Failed to remove PII" for anything else;
  `performRemove` toasts it. `tests/identity-panel-words.test.ts`
  pins both answers, and
  `tests/identity-detail-remove-wording.test.ts` the call.
- [x] The API documentation. `seatedElsewhereOf` in
  `web-app/app/api-documentation-answers.ts` adds to a
  room's 403, for a write `MEMBER_DETAIL_WRITES` does not
  hold, that an organization admin is refused too when the
  identity is seated in another organization as well. The
  conductor regenerated the twelve rooms it changes.

**Not this task's.** `web-app/members/member-panel.ts`,
`tests/member-save-words.test.ts`, and
`tests/browser/member-save-conflict.test.ts`: the member
form's contact half is the one write that stays open, so
it gains no answer and no case.

**Green:** the two API files, the two word files,
`tests/api-identities.test.ts`,
`tests/pii-address-freeze.test.ts`,
`tests/api-identity-token-revocations-self.test.ts`, every
`tests/api-documentation-*.test.ts`, and the type check.

### Task I2: A sign-out stamp counts no later than it landed

**Agent:** `coder`. **Depends on:** nothing. **Security
review:** yes, with I1 and J1.

**Files:** `api/derive-identity-spine.ts`,
`api/authentication.ts` (the comment in `tokenStanding`
alone), `tests/api-sign-out-stamp.test.ts` (new),
`tests/pg-acceptance.test.ts`.

A sign-out everywhere is a stamp at
`identities/:id/token-revocations/:rid`, and every token
minted up to its `at` is refused. The writer supplies that
`at`, the latest one wins, and no route removes one.
Unbounded, a stamp dated 2099 refuses every exchange and
refresh its person makes from then on, after a fresh
sign-in too. An organization admin can write one for a
member seated with them alone, and it follows that member
into any organization they join later. I1 does not close
that.

- [x] **Red.** `tests/api-sign-out-stamp.test.ts`, through
  `handleRequest`, for a person with a password who signs
  in for real:
  - `'a stamp dated ahead ends what it found and nothing
    after'`: a stamp dated 2099 lands (201); the refresh
    token from before is 401 `token revoked`; a session
    minted inside the allowance is refused too, the
    bound's cost, pinned; a sign-in a second past it
    exchanges and refreshes, 200 each.
  - `'an honest stamp still ends a token minted in its
    last second'`.
  - `'the document reads as it was written'`: a GET of the
    stamp answers the `at` its writer sent.
  - `'a stamp dated behind is unchanged'`.
  - `'a capped time keeps the one fixed width zulu form'`.
  - In `tests/pg-acceptance.test.ts`, `'postgres: a stamp
    dated ahead counts as of its landing'`, where the
    landing is the database's clock.
- [x] `deriveTokenRevocationsFor` reads each head with the
  time its pair landed and answers, as the row's `at`, the
  earlier of the body's `at` and that landing plus
  `SIGN_OUT_CLOCK_ALLOWANCE_SECONDS`, comparing instants
  and rendering a capped one with `addUtcSeconds`. Its one
  product caller is `tokenStanding`, whose comment says
  so. `deriveTokenRevocation`, which the GET serves, is
  not touched. The gate does not refuse a stamp dated
  ahead: the page's own Sign out sends the browser's
  clock, and a browser a few minutes fast would lose it.

A stamp already stored reads by the same rule, so this
needs no wipe.

**Green:** the new file,
`tests/adapters-identity-token-revocations.test.ts`,
`tests/adapters-session-logout.test.ts`,
`tests/api-token-exchange-revocation.test.ts`,
`tests/api-identity-token-revocations-self.test.ts`,
`tests/api-token-gate.test.ts`, the type check, and
`./bin/test postgres` for the Postgres pin.

### Task D3: An organization with no domain and no billing date

**Agent:** `planner`. **Depends on:** B1, and
`rough-edges` on master.

**Files:** `shared/organization-limits.ts` (new),
`api/mock-data/seed-constants.ts`,
`api/mock-data/seed-message-pairs.ts`, `api/validators.ts`,
`shared/types.ts`, `web-app/app/organization-view.ts`,
`web-app/app/presenters/organization.ts`,
`tests/validators.test.ts`,
`tests/presenter-projects-organization.test.ts`.

- [ ] Move the three `TIER_*` constants to
  `shared/organization-limits.ts` and import them where
  they are used. The conductor commits this move alone.
- [ ] **Red.**
  - Validators: `'next_billing may be empty'` (`''` is
    kept), beside the existing refusal of `'2025-01-01'`,
    which stays.
  - Presenter: `'no domain shows the name alone'` (no "·"
    in the read identity), and `'no billing date shows the
    dash'` (the Next Billing cell reads `—`, never
    "Invalid Date").
- [ ] Accept `''` or a timestamp in
  `validateOrganizationEntity`. Say in
  `OrganizationEntity`'s comment that `''` means nothing
  is scheduled, that it follows the house's `''` for
  absent text as a named compromise, and that the work
  that adds billing should model it as an absent field.
  Return `DISPLAY_ABSENT` from `nextBillingDate()` for
  `''`. Render the separator and the domain only when
  there is a domain.

**Green:** both test files, `tests/mock-data-valid.test.ts`,
`tests/mock-data-pairs.test.ts`, and the type check.

### Task N2: The client's address

**Agent:** `planner`. **Depends on:** N1, N3 (the same
`server/http-server.ts`), and `rough-edges` on master.
**Security review:** yes, with N3.

**Files:** `server/client-address.ts` (new),
`server/throttle.ts`, `server/http-server.ts`,
`server/boot.ts`, `server/postgres-gate.ts`,
`api/request-header-names.ts`, `api/request-headers.ts`,
`web-app/app/measure.ts`, `compose.yaml`, `bin/build`,
`bin/develop`, `bin/serve`,
`tests/client-address.test.ts` (new),
`tests/http-throttle.test.ts`, `tests/http-server.test.ts`,
`tests/pg-boot.test.ts`, `tests/server-main.test.ts`,
`tests/fa-prefix.test.ts`, `tests/develop-cli.test.ts`,
`tests/serve-cli.test.ts`,
`tests/compose-healthcheck.test.ts`,
`tests/request-header-states.test.ts`,
`tests/notifications-http.test.ts`,
`tests/api-work-orders-query.test.ts`,
`tests/http-static-json.test.ts`,
`tests/http-static-directory-index.test.ts`,
`tests/browser/fixtures.ts`.

- [ ] **Red.** `tests/client-address.test.ts`:
  - `'an address counts by its network and its site'`,
    each `[network, site]`:

    | Header | Counts as |
    |---|---|
    | `203.0.113.7`, with a space each side | itself, twice |
    | `::ffff:203.0.113.7`, `::FFFF:cb00:7107` | `203.0.113.7`, twice |
    | `2001:db8:1:2::9` | `2001:db8:1:2::/64`, `2001:db8:1::/48` |
    | `2001:0DB8:0001:0002:3:4:5:6` | the same two |
    | `2001:db8:1:3::9` | `2001:db8:1:3::/64`, `2001:db8:1::/48` |
    | `2001:db8::` | `2001:db8:0:0::/64`, `2001:db8:0::/48` |
    | `64:ff9b::192.0.2.33` | `64:ff9b:0:0::/64`, `64:ff9b:0::/48` |

  - `'an address that cannot be read is unnamed'`: absent,
    empty, `nonsense`, `203.0.113`, `203.0.113.256`,
    `203.0.113.07`, `203.0.113.7:80`, two addresses with a
    comma, `[2001:db8::1]`, `2001:db8::1%en0`, `1::2::3`,
    seven groups, nine groups, eight groups and a `::`,
    `12345::`, `g::`, `:::`, `1.2.3.4::`.
  - `'a socket reads no header'`.
  - `'only socket or the one header is a source'`: refuse
    `''`, `Socket`, `header`, `header:x-forwarded-for`,
    and `header:CF-Connecting-IP`.
- [ ] Write `server/client-address.ts`. This text was
  compiled and run against that list:

```ts
// Who a client is to every count kept by network: the
// sign-in throttle, sign-up's limits, and the /status member
// that shows a caller its own. One reading serves all three,
// so what /status shows is what is counted.
//
// Forwarded and X-Forwarded-For are never read: anyone may
// send either, and Render appends to the second.

import { REQUEST_HEADERS } from '../api/request-header-names.ts';

// Where the address is read: the socket, or the one header
// the platform's edge writes over whatever a client sent.
export type ClientAddressSource = 'socket' | 'header';

const HEADER_SOURCE = 'header:'
    + REQUEST_HEADERS.cfConnectingIp.name;
export const CLIENT_ADDRESS_MALFORMED =
    'FA_CLIENT_ADDRESS must be socket or ' + HEADER_SOURCE;

export function clientAddressSourceOf(
    raw: string,
): ClientAddressSource {
    if (raw === 'socket') return 'socket';
    if (raw === HEADER_SOURCE) return 'header';
    throw new Error(CLIENT_ADDRESS_MALFORMED);
}

// What a client whose address cannot be read counts as: one
// name for all of them, so no one gains a fresh count by
// hiding.
export const UNNAMED_CLIENT = 'unnamed';

export type ClientNetwork = {
    // An IPv4 address whole, or an IPv6 address's /64: the
    // least one customer holds.
    readonly network: string;
    // An IPv4 address whole, or an IPv6 address's /48: the
    // most one customer is commonly given.
    readonly site: string;
};

const UNNAMED: ClientNetwork = {
    network: UNNAMED_CLIENT, site: UNNAMED_CLIENT,
};

// Four decimal numbers to 255, none with a leading zero.
const IPV4 =
    /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?!$)|$)){4}$/;
const GROUP = /^[0-9a-f]{1,4}$/;
const IPV6_GROUPS = 8;

function ipv4Of(text: string): string | undefined {
    return IPV4.test(text) ? text : undefined;
}

// The eight groups of an IPv6 address (RFC 4291 §2.2), each
// with no leading zero, or undefined when the text is none.
// `::` stands for one or more zero groups and may appear
// once; a dotted quad may stand for the last two. A zone, a
// port, and brackets are no part of an address.
function ipv6GroupsOf(text: string): readonly string[] | undefined {
    let spelled = text.toLowerCase();
    const tail = spelled.slice(spelled.lastIndexOf(':') + 1);
    if (tail.includes('.')) {
        if (ipv4Of(tail) === undefined) return undefined;
        const [a, b, c, d] = tail.split('.').map(Number);
        spelled = spelled.slice(0, -tail.length)
            + (a! * 256 + b!).toString(16) + ':'
            + (c! * 256 + d!).toString(16);
    }
    const halves = spelled.split('::');
    if (halves.length > 2) return undefined;
    const sides = halves.map(
        (half) => half === '' ? [] : half.split(':'),
    );
    const head = sides[0]!;
    const rest = sides[1];
    const missing = IPV6_GROUPS
        - head.length - (rest?.length ?? 0);
    if (rest === undefined ? missing !== 0 : missing < 1) {
        return undefined;
    }
    const groups = [
        ...head,
        ...Array.from({ length: missing }, () => '0'),
        ...(rest ?? []),
    ];
    return groups.every((group) => GROUP.test(group))
        ? groups.map((group) => parseInt(group, 16).toString(16))
        : undefined;
}

// ::ffff:a.b.c.d (RFC 4291 §2.5.5.2) names an IPv4 host.
function mappedIpv4Of(
    groups: readonly string[],
): string | undefined {
    const mapped = groups.slice(0, 5).every((g) => g === '0')
        && groups[5] === 'ffff';
    if (!mapped) return undefined;
    return groups.slice(6).flatMap((group) => {
        const pair = parseInt(group, 16);
        return [pair >> 8, pair & 255];
    }).join('.');
}

// `remoteAddress` is the socket's peer, and `header` is the
// declared header's value, or undefined when it is absent.
// Only the one `source` names is read. A header sent twice
// arrives joined by a comma, which no address holds.
export function clientNetworkOf(
    source: ClientAddressSource,
    remoteAddress: string | undefined,
    header: string | undefined,
): ClientNetwork {
    const raw = source === 'socket' ? remoteAddress : header;
    if (raw === undefined) return UNNAMED;
    const text = raw.trim();
    const groups = ipv6GroupsOf(text);
    const ipv4 = ipv4Of(text)
        ?? (groups === undefined ? undefined : mappedIpv4Of(groups));
    if (ipv4 !== undefined) return { network: ipv4, site: ipv4 };
    if (groups === undefined) return UNNAMED;
    return {
        network: groups.slice(0, 4).join(':') + '::/64',
        site: groups.slice(0, 3).join(':') + '::/48',
    };
}
```

- [ ] **Red**, in the others:
  - Throttle: `'two header addresses count apart, and one
    /64 together'`; `'forged forwarding headers change no
    count'` with the source `header`, then with `socket`;
    `'a request with no header shares one count'`. The
    tests of trusted hops, `Forwarded`, and
    `X-Forwarded-For` go, and the report lists each: what
    they pin is what this task retires.
  - Server: `'/status names the caller\'s own network'`:
    `counted-as` is the header's network, and `unnamed`
    without one; asking it fifty times leaves the five
    sign-ins. Every whole-document pin of the site's
    `/status` gains the member. `/api/status` does not
    change.
  - Boot: absent is `missing required env
    FA_CLIENT_ADDRESS`; any other value is
    `CLIENT_ADDRESS_MALFORMED`; both reach stderr; and
    `listening` logs `clientAddress`, the value as given.
- [ ] `server/throttle.ts` loses the address code.
  `AuthThrottle.limited(client: string)`, and
  `createAuthThrottle(now)`.
- [ ] The throttle forgets a client past its window: the
  first request a window after the last sweep drops every
  client with no hit that still counts, so the table is
  walked at most once a window. Pinned in
  `tests/http-throttle.test.ts`, `'the table forgets a
  client once its window has passed'` and its two kin.
- [ ] `dispatch` computes the `ClientNetwork` once for a
  request and hands it to the throttle and to
  `statusDocument`. `listenHttp` takes `clientAddress:
  ClientAddressSource`, required, in place of
  `trustedProxyHops?`; every caller in the file list
  passes `'socket'`.
- [ ] `REQUEST_HEADERS` loses `forwarded` and
  `xForwardedFor`, with their comment and states, and
  gains `cfConnectingIp` (`cf-connecting-ip`, surface
  `transport`).
- [ ] `compose.yaml`, `bin/develop`, and
  `web-app/app/measure.ts` set `FA_CLIENT_ADDRESS` to
  `socket` beside the notification limits. `bin/build` and
  `bin/develop` grant it in place of
  `FA_TRUSTED_PROXY_HOPS`. `bin/serve --help` describes
  it.
- [ ] `tests/develop-cli.test.ts:607` lists the mail names
  that `./bin/develop` grants its server. Add M1's three.
  Task L moves that line into M1's commit.

**Green:** every test file above, `tests/measure-cli.test.ts`,
`tests/request-headers.test.ts`, and the type check.

### Task A2: A day's limits on invitation mail

**Agent:** `planner`. **Depends on:** A1, N3 (the same
documentation file), P1.

**Files:** `api/invitations-domain.ts`,
`api/derive-organizations.ts`,
`tests/api-invitation-address.test.ts`,
`tests/api-invitation-resend.test.ts`,
`tests/organization-age.test.ts` (new),
`web-app/app/api-documentation-answers.ts`.

- [ ] **Red.**
  - Age file, over a hand-placed first row:
    `'an organization a sign-up made is young for thirty
    days'` (29 days, 23 hours: yes; 30 days: no), `'one
    the seed made is never young'` (requester
    `SYSTEM_MEMBER_ID`), `'a rename does not change an
    organization\'s age or maker'`, and `'one with no
    document yet is young'`.
  - Address file: `'an organization past its daily mail is
    429 for a new address'`: spend
    `mail.caps.organization` for the organization, then
    invite. 429, no row, no mail. Another organization
    still gets 201, and forgot password still mails.
  - Address file: `'a pending invitation served again is
    not counted'`. With one mail left, the same POST twice
    leaves the second served and the counter spent once.
  - Address file: `'a young organization stops at
    twenty'`, with the same 429, where an established one
    sends its twenty-first.
  - Address file: `'young organizations share one
    total'`: spend it; a second young organization is 503
    with one warning that holds the request id and no
    address; an established one still gets 201; and the
    refusal left the address's and the organization's own
    counters as they were.
  - Resend file: `'a Resend counts against the same
    limits'`. Past any it is refused with no event and no
    mail.
- [ ] `api/derive-organizations.ts`:

```ts
export const YOUNG_ORGANIZATION_DAYS = 30;

// Whether a sign-up made this organization within its first
// YOUNG_ORGANIZATION_DAYS. Its document's first row says
// both: who asked for it, which is the system identity for
// each one the seed made, and when the server stamped it.
// One with no document yet is being signed up now.
export async function isYoungOrganization(
    pairs: Pick<Tx, 'getDocumentHistory'>,
    organizationId: Id,
    at: number,
): Promise<boolean> {
    const [genesis] = await pairs.getDocumentHistory(
        '/organizations/', organizationId,
    );
    return genesis === undefined
        || (genesis.requester_identity_id !== SYSTEM_MEMBER_ID
            && at - Date.parse(genesis.response_at)
                < YOUNG_ORGANIZATION_DAYS * MS_PER_DAY);
}
```

- [ ] In `postOrganizationInvitation` and in the Resend,
  replace the one `admits` with one `fullAsk` over the
  counter asked there today, and then, for an established
  organization, `caps.organization`; for a young one,
  `caps.youngOrganization` and `caps.youngTotal`. Read the
  age before the ask, once for a request
  (`db.messagePairs`, and the request's own stamp). In the
  invitation it stays inside the `counted` block, so a
  retry does not count twice.
  Each ask's refusal is the one the fixed names give it,
  and the total's also logs.
- [ ] Add the refusals to `tooManyRequestsOf` for both
  routes, and a 503 answer beside it, as the notification
  stream's route has one.

**Green:** the three test files,
`tests/api-documentation-*.test.ts` after the conductor
regenerates, and the type check.

### Task C2: Sign-up's counters and its two mails

**Agent:** `coder`. **Depends on:** A1, C1.

**Files:** `api/mail.ts`, `api/mail-messages.ts`,
`tests/mail.test.ts`, `tests/password-tickets.test.ts`
(which pins the mails' words today).

- [ ] **Red.** The constants are `[3, 100]`. `signUp` and
  `signUpTotal` are daily and join `'the counters are
  independent'`. Each message equals the text under
  "Fixed names and words", whole, with the purpose
  `'sign-up'`, and `signUpLinkOf(origin, token)` equals
  the fixed link.
- [ ] Add `signUp` (keyed by the address) and
  `signUpTotal` (one key for all) to `MailCaps` and
  `mailOf`, and `signUpLinkOf`, `forgotLinkOf`,
  `signUpMessage(to, link)`, and
  `accountExistsMessage(to, signInLink, forgotLink)` to
  `api/mail-messages.ts`.

**Green:** both files and the type check.

### Task C7: The sign-in page's sign-up mode, and the landing button

**Agent:** `planner`. **Depends on:** C6.

**Files:** `web-app/auth/index.ts`,
`web-app/app/auth-redirect.ts`, `web-app/landing/index.ts`,
`web-app/app/styles/pages-auth.css`,
`tests/landing-hero.test.ts`, `tests/auth-panel.test.ts`.

- [ ] **Red.** `tests/landing-hero.test.ts:237` expects
  `href="../auth/index.html?mode=sign-up"`. In
  `tests/auth-panel.test.ts`: the page source holds
  neither `signup-notice` nor `companyName`, and it says
  no "coming soon".
- [ ] Add `SIGN_UP_MODE = 'sign-up'` beside `FORGOT_MODE`,
  and the address C8's refusal links to. Read the mode
  from the address for both, and for nothing else.
- [ ] In sign-up mode show the email field alone. Title
  "Get started", subtitle "Enter your email to get a link
  that creates your account.", submit "Send link". The
  forgot-password flow already does the rest, so make
  `askForLink` take the verb and the notice of the current
  mode. The sign-up notice is the spec's two sentences. A
  503 reads as a 429 does.
- [ ] Delete the company field, the demo notice, the stub
  at the end of the submit handler, and every branch
  sign-up mode no longer reaches. In the stylesheet,
  `.auth-signup-notice` leaves its selector list
  (`pages-auth.css:129`) and nothing else changes: C8
  needs no new class. Rename `forgot-notice` and
  `forgot-alert` to `link-notice` and `link-alert`, since
  both modes use them, and tell the conductor:
  `tests/browser/set-password.test.ts` reads the old ids,
  and C10 updates it.

**Green:** both test files, `tests/page-registry.test.ts`,
and the type check.

---

## Wave 4

### Task W1: The write budget

**Agent:** `planner`. **Depends on:** A2 (the same
documentation file, and `isYoungOrganization`), I1 (the
same `api/api.ts`). **Security review:** yes.

**Files:** `api/write-budget.ts` (new), `api/db-backed.ts`,
`api/api.ts`, `web-app/app/api-documentation-answers.ts`,
`tests/write-budget.test.ts` (new),
`tests/request-readers.test.ts`.

- [ ] **Red.** `tests/write-budget.test.ts`. First over a
  stand-in backend that inserts what it is given, answers
  the three reads, and takes a clock the test moves:
  - `'the two budgets'`: 100,000 rows and 256 MiB; 10,000
    rows and 32 MiB.
  - `'a spent budget refuses the next statement before it
    runs'`, once by rows and once by bytes, with one
    warning that names the count and its totals.
  - `'Retry-After is the seconds to midnight UTC'`, and
    the next day admits.
  - `'an established organization has the large budget and
    a young one the small'`.
  - `'a write is charged to whoever asked, too'`: one
    person spends their own budget in an established
    organization; they are refused there and in their
    other organization, and a second person is not.
  - `'sign-ins have a count of their own'`: with one
    spent, the other still admits, each way.
  - `'a service\'s token is charged to its organization'`,
    and not to the service; one whose seat has ended is
    charged itself.
  - `'the system identity is charged nothing'`.
  - `'a row that did not insert costs nothing'`.
  - `'an age and a kind are read once a day'`: count the
    stand-in's reads.
- [ ] **Red**, through `handleRequest` over a budgeted
  memory backend:
  - `'a member who spends a young organization\'s day can
    still be removed'`: they PUT ideas padded to a
    megabyte until one is refused. Then another member's
    PUT is 429 with `Retry-After` and `WRITE_BUDGET_SPENT`
    and stores nothing; a GET is 200; the organization
    admin's own idea is 429; and their removal of the
    member, a revocation of a pending invitation, and a
    revocation of another member's sessions all land.
    That other member is seated in this organization alone:
    I1 refuses it for one seated elsewhere too.
  - `'an organization admin past their own budget is
    refused a removal too'`.
- [ ] Write `api/write-budget.ts`. This text was compiled
  and run:

```ts
// What may be added to the ledger in a UTC day, counted where
// every write passes. The ledger only appends, so what a
// stranger stores is kept for good. Held in memory, as the
// mail counters are: a restart forgets the day.

import {
    notificationEventFromWire,
} from '../shared/notifications.ts';
import type {
    StatementAnswer,
    StatementBind,
} from '../shared/ledger-statement.ts';
import {
    type Id,
    MS_PER_DAY,
    MS_PER_SECOND,
    SYSTEM_MEMBER_ID,
} from '../shared/types.ts';
import type { StorageBackend, Tx } from './db.ts';
import { bodyOf } from './derive-documents.ts';
import { isYoungOrganization } from './derive-organizations.ts';
import { membershipOfHead, MEMBERSHIPS_PATH } from './memberships.ts';

export type WriteBudget = {
    readonly rows: number;
    readonly bytes: number;
};

const MEBIBYTE = 1024 * 1024;

// An organization past its first days.
export const ORGANIZATION_WRITE_BUDGET: WriteBudget = {
    rows: 100_000, bytes: 256 * MEBIBYTE,
};
// A young organization, what one identity writes in all its
// organizations, and what one identity's sign-ins write.
export const SMALL_WRITE_BUDGET: WriteBudget = {
    rows: 10_000, bytes: 32 * MEBIBYTE,
};
export const WRITE_BUDGET_SPENT =
    'too much was written today, try again tomorrow';
export const WRITE_BUDGET_LOGGED = 'write budget spent';

// The API answers it 429, with Retry-After.
export class WriteBudgetSpentError extends Error {
    readonly retryAfterSeconds: number;

    constructor(retryAfterSeconds: number) {
        super(WRITE_BUDGET_SPENT);
        this.name = 'WriteBudgetSpentError';
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

// One count a statement adds to. A spent one refuses the
// statement, unless it only charges it.
type Account = {
    readonly key: string;
    readonly budget: WriteBudget;
    readonly refuses: boolean;
};

const IDENTITIES_PATH = '/identities/';

// A row that decides who belongs, or that a person's own
// account holds: a membership, a credential, a revocation,
// PII. An organization's spent budget does not refuse one,
// so whoever spent it can still be removed. The requester's
// own budget still does.
function keepsTheRoster(row: StatementBind): boolean {
    return row.path.startsWith(MEMBERSHIPS_PATH)
        || row.path.startsWith(IDENTITIES_PATH);
}

// The first organization the statement rings. Every row of
// a statement carries one event.
function organizationRungBy(row: StatementBind): Id | undefined {
    const event = notificationEventFromWire(JSON.parse(row.notify));
    return event.kind === 'scoped'
        ? event.organizationIds[0]
        : undefined;
}

// The organization a service works for, or undefined for a
// person, and for a service whose seat has ended.
async function serviceOrganizationOf(
    tx: Tx,
    identityId: Id,
): Promise<Id | undefined> {
    const identity = await tx.getHeadPair(
        IDENTITIES_PATH, identityId,
    );
    if (identity === null || identity.method !== 'PUT'
        || bodyOf(identity.response)['kind'] !== 'service') {
        return undefined;
    }
    const seats = await tx.getCollectionHeadPairsContaining(
        MEMBERSHIPS_PATH, { identity_id: identityId },
    );
    return seats.map(membershipOfHead)
        .find((seat) => seat.state === 'accepted')
        ?.organization_id;
}

// The bytes a row keeps: both messages, secrets included.
function keptBytesOf(row: StatementBind): number {
    return row.request.length
        + row.requestSecrets.length
        + row.responsePrefix.length
        + row.responseSuffix.length
        + row.responseSecrets.length;
}

function insertedBy(
    rows: readonly StatementBind[],
    answers: readonly StatementAnswer[],
): WriteBudget {
    const inserted = rows.filter((_, i) => answers[i]!.inserted);
    return {
        rows: inserted.length,
        bytes: inserted.reduce(
            (sum, row) => sum + keptBytesOf(row), 0,
        ),
    };
}

const NOTHING_SPENT: WriteBudget = { rows: 0, bytes: 0 };

// What is counted and looked up for one UTC day, and
// forgotten at its end. An organization's budget is fixed by
// its age at its first write of the day.
class Day {
    readonly spentBy = new Map<string, WriteBudget>();
    readonly budgets = new Map<Id, WriteBudget>();
    readonly employers = new Map<Id, Id | undefined>();

    spent(account: Account): boolean {
        const { rows, bytes } = this.spentIn(account);
        return rows >= account.budget.rows
            || bytes >= account.budget.bytes;
    }

    spentIn(account: Account): WriteBudget {
        return this.spentBy.get(account.key) ?? NOTHING_SPENT;
    }

    charge(account: Account, cost: WriteBudget): void {
        const { rows, bytes } = this.spentIn(account);
        this.spentBy.set(account.key, {
            rows: rows + cost.rows, bytes: bytes + cost.bytes,
        });
    }
}

async function organizationAccount(
    tx: Tx, day: Day, organizationId: Id, refuses: boolean, at: number,
): Promise<Account> {
    const known = day.budgets.get(organizationId);
    const budget = known
        ?? (await isYoungOrganization(tx, organizationId, at)
            ? SMALL_WRITE_BUDGET
            : ORGANIZATION_WRITE_BUDGET);
    day.budgets.set(organizationId, budget);
    return { key: 'organization ' + organizationId, budget, refuses };
}

// Whom a statement is charged to. One that rings an
// organization: that organization, and whoever asked. One
// that rings none, as a sign-in or a refresh does: whoever
// asked, in a count of its own, or a service's organization.
// The system identity authors what an anonymous door writes,
// so it is charged to no one: a budget there would turn that
// door off for everybody.
async function accountsOf(
    tx: Tx, day: Day, rows: readonly StatementBind[], at: number,
): Promise<readonly Account[]> {
    const first = rows[0];
    if (first === undefined
        || first.requesterIdentityId === SYSTEM_MEMBER_ID) {
        return [];
    }
    const requester = first.requesterIdentityId;
    const organization = organizationRungBy(first);
    if (organization !== undefined) {
        return [
            await organizationAccount(
                tx, day, organization, !rows.every(keepsTheRoster), at,
            ),
            {
                key: 'writes of ' + requester,
                budget: SMALL_WRITE_BUDGET, refuses: true,
            },
        ];
    }
    if (!day.employers.has(requester)) {
        day.employers.set(
            requester, await serviceOrganizationOf(tx, requester),
        );
    }
    const employer = day.employers.get(requester);
    return [employer === undefined
        ? {
            key: 'sign-ins of ' + requester,
            budget: SMALL_WRITE_BUDGET, refuses: true,
        }
        : await organizationAccount(tx, day, employer, true, at)];
}

// `inner`, counting what each statement inserts. A budget
// already spent refuses the next statement before it runs,
// so the last one admitted may pass the mark by itself.
export function budgetedBackend(
    inner: StorageBackend,
    now: () => number,
): StorageBackend {
    let dayNumber = -1;
    let day = new Day();

    function today(at: number): Day {
        const current = Math.floor(at / MS_PER_DAY);
        if (current !== dayNumber) {
            dayNumber = current;
            day = new Day();
        }
        return day;
    }

    return {
        read: (fn) => inner.read(fn),
        transaction: (mode, fn) => inner.transaction(mode, fn),
        seedTransaction: (fn) => inner.seedTransaction(fn),
        ensureTable: () => inner.ensureTable(),
        executeLedger: async (attempt, rows, stamp, tx) => {
            const at = now();
            const counted = today(at);
            const read = (view: Tx) =>
                accountsOf(view, counted, rows, at);
            const accounts = await (tx === undefined
                ? inner.read(read)
                : read(tx));
            const full = accounts.find(
                (account) => account.refuses && counted.spent(account),
            );
            if (full !== undefined) {
                console.warn(WRITE_BUDGET_LOGGED, {
                    key: full.key, ...counted.spentIn(full),
                });
                throw new WriteBudgetSpentError(Math.ceil(
                    (MS_PER_DAY - at % MS_PER_DAY) / MS_PER_SECOND,
                ));
            }
            const answers = await inner.executeLedger(
                attempt, rows, stamp, tx,
            );
            const cost = insertedBy(rows, answers);
            for (const account of accounts) {
                counted.charge(account, cost);
            }
            return answers;
        },
        hasSchema: () => inner.hasSchema(),
        postSchemaCreation: () => inner.postSchemaCreation(),
        deleteSchema: () => inner.deleteSchema(),
        probe: () => inner.probe(),
    };
}
```

  The organization's count goes first in the list, so when
  both are spent the log names the organization. A
  statement whose transaction rolls back after it is still
  counted: it cost the same work. Do not read outside `tx`
  when there is one: under Postgres that would take a
  second connection while holding the first.
- [ ] Compose it in `servedDbAdapter`
  (`api/db-backed.ts:189`): `new BackedDbAdapter(
  budgetedBackend(backend, Date.now), latency)`. The memory
  adapter is served too, so the whole suite then runs
  through it. I did exactly that in a copy outside the
  tree, and no product test failed. `server/seed.ts` and
  `server/wipe.ts` take a plain adapter and stay out.
- [ ] In the catch at `api/api.ts:1501`, answer
  `WriteBudgetSpentError` with 429 and `Retry-After` (RFC
  6585 §4), before the `ApiError` arm. Until you do it is
  a 500.
- [ ] Add `'api/write-budget.ts'` to `EXCLUDED` in
  `tests/request-readers.test.ts`: it measures stored
  bytes as the storage edge does and reads no request.
- [ ] Documentation: every route that writes answers 429
  for a spent budget. `tooManyRequestsOf`
  (`api-documentation-answers.ts:949`) gives one rule for
  each code of an endpoint, so where a route already has
  a 429 the sentence joins that rule.

**Green:** both test files,
`tests/api-documentation-*.test.ts` after the conductor
regenerates, `tests/notification-hub.test.ts`, and the
type check.

**After it, not in it.** The member form and the
Organization page say a 400's reason (E1); a 429 there
shows no reason of its own. Showing the write budget's 429
reason on the forms is a follow-up after W1.

### Task E1: One rule for a name at every door

**Agent:** `planner`. **Depends on:** S1, B1, D3.

**Files:** `api/validators.ts`, `api/routes.ts`,
`api/authentication.ts` (`nameRuling` alone),
`shared/text-rules.ts`, `shared/password-hash.ts`,
`web-app/auth/set-password.ts` (its name check alone),
`web-app/app/error-helpers.ts`,
`web-app/app/human-save-words.ts`,
`web-app/app/organization-view.ts`,
`web-app/organization/index.ts`,
`tests/api-names.test.ts` (new),
`tests/api-set-password.test.ts`,
`tests/client-password-setting.test.ts`,
`tests/human-save-words.test.ts`,
`tests/organization-save-words.test.ts` (new),
`tests/mock-data-valid.test.ts`.

- [ ] **Red.** `tests/api-names.test.ts`, over the shared
  lists:
  - `'a rename is held to the name rule'`: each refused
    name is 400 `ORGANIZATION_NAME_REFUSED` and stores
    nothing; each accepted one is 200, and one with
    spaces around it is stored, answered, and read back
    trimmed. An absent organization is still 404 and a
    foreign one 403, with a bad name.
  - `'a person\'s name is held to the same rule'`: the
    same over the PII PUT with `PERSON_NAME_REFUSED`.
  - `'an empty name stays empty, and a set one is never
    emptied'`: a person not yet named keeps `''`, and
    spaces alone store it; once named, `''` and spaces are
    400, for the PII and for an organization's rename.
  - `'a held name the rule refuses still reads and is kept
    by a write that does not change it'`.
  - For an AI member and a service member: the name is
    held to the rule where the member is made, with
    `AI_MEMBER_NAME_REFUSED` and
    `SERVICE_MEMBER_NAME_REFUSED`, and on a rename; a held
    name the rule refuses is kept.
  - In `tests/api-set-password.test.ts`: the link refuses
    each refused name with `PERSON_NAME_REFUSED`.
  - In `tests/mock-data-valid.test.ts`: `'every seeded name
    is one the name rule accepts'`.
- [ ] Trim where the validators read a name
  (`validateIdentityPiiEntity`,
  `validateOrganizationEntity`, and the AI and service
  member bodies), beside `normalizedEmail`, which does the
  same for the address. Judge at the write gates only, a
  changed name alone (`assertStorableName`, against what
  the document holds): `putIdentityPii`, after its address
  check; `putLiveOrganizationDocumentOp`, after the 404;
  the AI and service member PUTs, after the family's miss;
  and the door that adds an AI or service member. So
  nothing already stored can fail a read or block an edit
  of the rest of its document.
- [ ] `nameRuling` and the page judge with `displayNameOf`.
  `NAME_REQUIRED` (`shared/password-hash.ts:36`) goes:
  `PERSON_NAME_REFUSED` says it, and covers a blank one.
- [ ] The pages say the server's reason. `refusalWordOf`
  and `sentenceOf` in `web-app/app/error-helpers.ts` read
  a refusal's `error` and say it as a sentence. The member
  form (`humanSaveWords`) and the Organization page
  (`organizationSaveFailedWords`) show it for a 400.
  Pinned in `tests/human-save-words.test.ts` and
  `tests/organization-save-words.test.ts`.

**Green:** the test files above, the organization and PII
tests (`grep -ln "organizations/:id\|/pii" tests/*.test.ts`),
and the type check.

---

## Wave 5

### Task E2: A person's phone and bio are bounded

**Agent:** `planner`. **Depends on:** E1 (the same
`api/routes.ts`, `api/validators.ts`, and
`shared/text-rules.ts`).

**Files:** `shared/text-rules.ts`, `api/validators.ts`,
`api/routes.ts`, `tests/api-personal-details.test.ts`
(new), `tests/text-rules.test.ts`,
`tests/human-save-words.test.ts`,
`tests/mock-data-valid.test.ts`.

The name, phone, and bio are the one write an
organization admin of another organization keeps over a
shared member (I1). E1 bounds the name; this bounds the
other two.

- [x] **Red.** `tests/api-personal-details.test.ts`, over
  the PII PUT:
  - `'a phone the rule refuses is 400 and stores
    nothing'` and the same for a bio, each with
    `PHONE_REFUSED` or `BIO_REFUSED`: a phone over 40
    characters, on two lines, or holding a formatting
    character; a bio over 2,000 characters, or holding a
    formatting character but a line feed.
  - `'a phone the rule accepts is stored trimmed'` and the
    same for a bio: empty, the longest, and a bio of
    several lines.
  - `'a held phone and bio the rule refuses do not block
    an edit of the name'`.
  - `'PII written where none is held judges every
    field'`.
  - In `tests/text-rules.test.ts`, `'a phone and a bio come
    back trimmed'`; in `tests/human-save-words.test.ts`,
    `'a refused phone and a refused bio each say why'`; in
    `tests/mock-data-valid.test.ts`, `'every seeded phone
    and bio is one its rule accepts'`.
- [x] In `shared/text-rules.ts`: `PHONE_MAX_LENGTH`,
  `BIO_MAX_LENGTH`, `PHONE_REFUSED`, `BIO_REFUSED`, and
  `phoneOf` and `bioOf`, which answer the trimmed text or
  nothing, by the names' formatting rule; a bio's line
  feed is the one formatting character it holds, each line
  judged alone.
- [x] `validateIdentityPiiEntity` stores the phone and bio
  trimmed. `assertStorableName` and `assertNewName` become
  `assertStorableText` and `assertNewText`, each taking its
  rule, and `putIdentityPii` judges the name, the phone,
  and the bio each against what the slot holds.

**Green:** the test files above, the PII tests (`grep -ln
"/pii" tests/*.test.ts`), and the type check.

### Task C5: The redemption

**Agent:** `planner`. **Depends on:** C1, D3, E1, P1.
**Security review:** yes.

**Files:** `api/authentication.ts`,
`tests/api-sign-up.test.ts` (new). Hand the conductor the
authorize room's new sentences for
`web-app/app/api-documentation-answers.ts`; C3 owns that
file next and lands them.

Tokens come from `mintSignUpToken`, since the door does not
exist yet. Copy the helpers
`tests/api-set-password.test.ts` uses for a whole answer,
an interleaved adapter, and the pair count.

- [ ] **Red**, each for a free and an unclaimed address
  unless it says otherwise:
  - `'the link makes the account and signs it in'`: 200
    with a code; the code exchanges; the access token's
    organization is the new one and its role `admin`; the
    password then signs in.
  - `'one statement lands exactly these rows'`: the
    spec's table, as `[method, path, name]` and the state
    of each. Nine rows when free, eight when unclaimed.
    The organization's state is whole: domain and
    next_billing `''`, limits 200, 50, 1000. Both names
    are stored trimmed.
  - `'an earlier seat does not move where they land'`:
    after signing up they accept an invitation whose `at`
    is a year older. The next sign-in's token still names
    their own organization.
  - `'an invited person keeps their invitation'`
    (unclaimed): it is still pending, they can accept it,
    and their default organization is still their own.
  - `'every refused link answers sign-in\'s 401, whole,
    and stores nothing'`: malformed, bad signature, an
    access token, expired, used, has an account. Compare
    the whole answer with sign-in's own refusal, and the
    logged reason with its kind.
  - `'a used link stays used after the person removes
    their PII'`.
  - `'two redemptions of one link make one account'` and
    `'two links for one address make one account'`:
    `Promise.all`. One 200, one 401, one identity, one
    organization.
  - `'a sign-up and a set-password link for one person
    leave one password'` (unclaimed): redeem both at once,
    then again in each order with the other landed between
    the read and the statement. One 200 and one 401; one
    credential. When the sign-up loses, no organization.
  - `'an invitation that lands first is completed, not
    duplicated'` (free): interleave the invitation before
    the transaction.
  - `'three attempts each raced are 409 and store
    nothing'`, with the password hashed once.
  - `'the request is judged before the link'`: with a
    dead token, a missing challenge, a missing
    `client_id`, a 14-character password, each refused
    person's name, and each refused organization's name
    are 400 and store nothing. A missing `client_id` is
    refused in the words set-password uses,
    `'expected string for client_id, got undefined'`.
  - `'no visible column and no log line holds the token
    or the password'`.
- [ ] Add `case 'sign-up'` to `postAuthorize`, the prefix
  `INVALID_SIGN_UP_LINK` to `wireGrantError`'s
  `invalid_grant` set, and `authorizeSignUp` beside
  `authorizeSetPassword`:

```ts
async function authorizeSignUp(
    adapter: DbAdapter,
    body: Record<string, unknown>,
    seed: AuthMessagePairSeed,
    request: Request,
): Promise<AuthorizeResult> {
    const unchallenged = challengeRefusal(body);
    if (unchallenged !== null) return unchallenged;
    const cid = generateIdentifier();
    const codeState = codeStateOf(body, cid);
    const basic = parseBasic(requestHeaderOf(
        request.headers, REQUEST_HEADERS.authorization,
    ));
    const token = basic === null ? '' : basic.userId;
    const password = basic === null ? '' : basic.password;
    if ([...password].length < NEW_PASSWORD_MIN_LENGTH) {
        return badRequest(NEW_PASSWORD_TOO_SHORT);
    }
    const name = displayNameOf(textField(body, 'name'));
    if (name === undefined) return badRequest(PERSON_NAME_REFUSED);
    const organizationName = displayNameOf(
        textField(body, 'organization_name'),
    );
    if (organizationName === undefined) {
        return badRequest(ORGANIZATION_NAME_REFUSED);
    }
    const link = await verifySignUpToken(token, seed.requestAt);
    if (link.kind === 'refused') return signUpRefused(link.reason);
    const first = await judgeSignUp(adapter, link);
    if (first.kind === 'refused') return signUpRefused(first.reason);
    const hashed = await hashPassword(password);
    const code = generateSecret();
    const codeName = await deriveAuthorizationCodeId(code);
    const organizationId = generateIdentifier();
    const newIdentityId = generateIdentifier();
    const backed = backedWrite(adapter);
    for (
        let attempt = 0;
        attempt < MAX_TOKEN_WRITE_ATTEMPTS;
        attempt++
    ) {
        const standing = await judgeSignUp(adapter, link);
        if (standing.kind === 'refused') {
            return signUpRefused(standing.reason);
        }
        const heldBy = standing.kind === 'unclaimed'
            ? standing.identityId
            : undefined;
        const identityId = heldBy ?? newIdentityId;
        const messagePair = await formAuthMessagePair(
            seed, body, identityId, undefined,
            seed.operationId, seed.requestId,
            codeAnswerFields(code),
        );
        const formed = await formStateWrite(grantWrite(
            messagePair,
            signUpSiblings({
                standing, identityId, organizationId, link,
                name, organizationName, cid, hashed,
                codeName, codeState,
                requestAt: seed.requestAt,
            }),
        ));
        const answer = await backed.backend.transaction(
            'readwrite',
            async (tx) => {
                await tx.holdIdentityCreation();
                const view = backed.clientOn(tx);
                const held = holderOf(
                    await deriveIdentityPiiRows(view),
                    link.email,
                );
                if (held?.id !== heldBy) return 'diverged';
                return landStateWrite(view, formed);
            },
        );
        if (answer !== 'diverged' && answer.outcome === 'land') {
            return {
                ok: true,
                response: { code },
                messagePairId: messagePair.id,
                wire: ownWireOf(messagePair),
            };
        }
    }
    return {
        ok: false, status: HTTP_CONFLICT,
        error: SIGN_UP_CONTENDED,
    };
}
```

  `judgeSignUp` answers `used`, then `has-account`, then
  the standing. `textField` is the string or `''`;
  `nameRuling` takes it too, so the reading has one home.
- [ ] `signUpSiblings` puts the credential first, as
  `redemptionSiblings` does, and builds the identity only
  for a free address. The unclaimed PII keeps the phone
  and bio it holds and is in order on `piiHeadId`. The
  default organization is the document its route writes:
  path `/identities/<id>/default-organization/`, name
  `''`, state `{ organization_id }`, a genesis. Use
  `validateIdentityPiiEntity`,
  `validateIdentityCredentialEntity`,
  `validateOrganizationEntity`, and `storedMembership`.
  The membership's `at` is the request's stamp.
- [ ] Write the comment over `authorizeSignUp` in the form
  of `authorizeSetPassword`'s: the order of judgment, the
  rows, the races, and what it does not close.

**Green:** the new file, `tests/api-set-password.test.ts`,
`tests/api-authentication-authorize.test.ts`,
`tests/api-authentication-token.test.ts`, and the type
check.

### Task C8: The page the link opens

**Agent:** `planner`. **Depends on:** C6, C7, E1.

**Files:** `web-app/auth/set-password.ts`,
`web-app/app/auth-redirect.ts` if C7 left it short,
`tests/set-password-link.test.ts` (new).

It adds no CSS. Its notice, its refusal, and its
read-only input use `auth-notice`, `auth-refusal`, and
`input`, which the page already wears. C7's stylesheet
edit only takes a selector away.

- [ ] **Red.** Export `linkOf`.
  `tests/set-password-link.test.ts`: `#token=<43>` and
  `#token=<43>&name` read as they do today; `#sign-up=` a
  well-formed token reads `{ kind: 'sign-up', token,
  address }`; a damaged token, an empty one, both keys at
  once, and an empty fragment read `null`.
- [ ] Make the link a union of two kinds, and give each
  its words in one `Record`, as `MODE_WORDS` does: the
  heading, the submit label, the 409 line, the unfinished
  line, the refusal.
- [ ] For sign-up show, in order: the address in a
  read-only email input with `autocomplete="username"`,
  Your name, Organization name
  (`autocomplete="organization"`), and the two password
  fields. Judge both names with `displayNameOf` before
  sending. A 400 with `PERSON_NAME_REFUSED` or
  `ORGANIZATION_NAME_REFUSED` marks its field.
- [ ] The sign-up refusal offers two links: Sign in
  (`#sign-in`) and Ask for a new one (`#ask-again`, to
  `?mode=sign-up`). Focus goes to the first.
- [ ] The token stays in module memory and leaves the
  address bar first, as today. After the session is
  installed the page goes to the dashboard.

**Green:** the new file, `tests/page-registry.test.ts`, and
the type check. C10 drives the page.

---

## Wave 6

### Task C9: Postgres agrees

**Agent:** `planner`. **Depends on:** C5, and W1, whose
budget reads inside the transactions this suite runs.
Nobody else edits while it runs. The conductor runs the suite.

**File:** `tests/pg-races.test.ts`.

- [ ] Add, with the file's own pausing seams:
  - `'fa_api lands a sign-up: every row, one
    organization'`.
  - `'two links for one address redeemed at once: one
    account'`.
  - `'one link redeemed twice at once: one account'`.
  - `'a sign-up and an invitation of its address: one
    identity, both answered'`, in each order.
  - `'a sign-up and a set-password link for one person:
    one password'`.
  - `'fa_api reads what a budget needs, in and out of a
    transaction'`: through a budgeted `PostgresBackend`, a
    person's, a service's, and an organization's first
    write of the day.
- [ ] The conductor commits it, and runs `./bin/test
  postgres` green.
- [ ] **Prove the pins can fail.** They run against code
  already written, so the conductor takes it away for one
  run, as a commit, since the suite refuses a dirty tree:
  1. In `authorizeSignUp`, remove the hold and the re-read
     under it. Commit as `Probe the sign-up hold`.
  2. Run `./bin/test postgres`. For a free address the
     two-link and the invitation pins must be red. The
     unclaimed ones stay green, because the PII head they
     latch already orders them.
  3. `git revert --no-edit HEAD`, and `git diff
     --exit-code HEAD~2` prints nothing. Task L's squash
     drops both commits.
  4. If a pin that should be red was green, it goes back
     to the implementer.

**Green:** `./bin/test postgres`, on a tree equal to the
one before the probe.

---

## Wave 7

### Task C3: The door

**Agent:** `planner`. **Depends on:** A2, C2, C9, E1, W1,
and C5's documentation sentences. **Security review:** with
C4.

**Files:** `api/sign-up-request.ts` (new),
`api/forgot-password.ts`, `api/request-auth.ts`,
`api/request-headers.ts`, `api/api.ts`, `api/routes.ts`,
`server/throttle.ts` (one path),
`tests/http-server.test.ts` (one row),
`web-app/app/api-documentation-answers.ts`,
`web-app/app/api-documentation-story.ts`,
`tests/api-sign-up-request.test.ts` (new),
`tests/request-header-states.test.ts` and the
`tests/api-documentation-*.test.ts` that list the routes.

- [ ] **Red.** `tests/api-sign-up-request.test.ts`, after
  `tests/api-forgot-password.test.ts`:
  - `'the answer is the same whatever the address'`: free,
    unclaimed, and with an account. Whole answers equal,
    202 `{}`. After `settled()`, not one row was added for
    any of them.
  - `'the answer is formed before any read'`: an adapter
    whose every read throws still gets 202.
  - `'each address gets exactly one mail of its kind'`:
    the free and unclaimed addresses get `signUpMessage`,
    whose link verifies to that address; the account gets
    `accountExistsMessage` and no token.
  - `'the fourth ask in a day is refused, account or
    not'`.
  - `'past the total every address is 503, and nothing
    else is'`: spend `signUpTotal`; 503 for a new address;
    an invitation and a forgotten password still mail; one
    warning line, with no address.
  - `'a 503 spends none of an address\'s three'`: refuse
    an address for the total, let a day pass for the total
    alone, and it still has all three.
  - `'asking again for one address does not spend the
    total'`: ask ten times; the total is down by three.
  - `'a malformed body is 400 in forgot password\'s
    words'`, and nothing is counted.
  - `'no log line holds the address or the link'`, for
    each sender outcome and for one that throws.
  - `'any other verb is 405 with Allow: POST'`.
  - Through the listener, in N3's table of routes:
    `sign-ups` refuses 4,097 bytes. N3 made this true, so
    it starts green.
- [ ] Export `requestedAddressOf` and `TOO_MANY_REQUESTS`
  from `api/forgot-password.ts`, and write:

```ts
// One counter for every sign-up mail: one key.
const EVERY_ADDRESS = 'every address';

export function receiveSignUpRequest(
    adapter: DbAdapter,
    mail: Mail,
    body: Record<string, unknown>,
    request: {
        readonly requestAt: string;
        readonly requestId: string;
    },
): Response {
    const address = requestedAddressOf(body);
    if (address === undefined) {
        return errorJson(
            ADDRESS_REQUEST_REFUSED, HTTP_BAD_REQUEST,
        );
    }
    const { signUp, signUpTotal } = mail.caps;
    const full = fullAsk([
        { counter: signUp, key: address },
        { counter: signUpTotal, key: EVERY_ADDRESS },
    ]);
    if (full?.counter === signUp) {
        return errorJson(
            TOO_MANY_REQUESTS, HTTP_TOO_MANY_REQUESTS,
        );
    }
    if (full !== undefined) {
        console.warn(SIGN_UP_CAP_LOGGED, {
            requestId: request.requestId,
        });
        return errorJson(
            SIGN_UP_UNAVAILABLE, HTTP_SERVICE_UNAVAILABLE,
        );
    }
    mail.supervisor.run(
        SIGN_UP_WORK, request.requestId,
        async () => {
            console.info(SIGN_UP_REQUEST_LOGGED, {
                requestId: request.requestId,
                ...await signUpMailOutcome(
                    adapter, mail, address, request.requestAt,
                ),
            });
        },
    );
    return Response.json({}, { status: HTTP_ACCEPTED });
}
```

  `signUpMailOutcome` answers `{ mailed: 'link' |
  'notice', outcome }`.
- [ ] Add `SIGN_UPS_ROUTE` to `AUTHENTICATION_ROUTES`, and
  a set `MAILED_LINK_ROUTES` of it and
  `PASSWORD_TICKETS_ROUTE` in `api/request-auth.ts`. The
  405 in `api/api.ts:789`, the header states, and the
  documentation's answers ask the set where they asked for
  the one route and both answer alike.
- [ ] Add the dispatch arm beside forgot password's, and
  an offer-only route row, as
  `passwordTicketRequestOffered` is.
- [ ] Add `sign-ups` to `isAuthThrottlePath`
  (`server/throttle.ts`). `tests/request-headers.test.ts`
  pins that the throttle's paths are the exempt routes, so
  it is red until you do.
- [ ] Write the documentation's answers for the route (202,
  400, 405, 429, 503) and its recipe, after
  `forgotRecipe`. Land C5's sentences for authorize.

C4 runs next, and the two share one security review.

**Green:** the new file, the touched tests,
`tests/request-headers.test.ts`,
`tests/route-surface.test.ts`,
`tests/pair-write-coverage.test.ts`, and the type check.

---

## Wave 8

### Task C4: The client's limits

**Agent:** `planner`. **Depends on:** C3, N2.
**Security review:** yes, with C3.

**Files:** `server/throttle.ts`, `server/http-server.ts`,
`tests/http-throttle.test.ts`.

- [ ] **Red.**
  - `'sign-up shares the authorize limit'`: five sign-ups
    in a minute, then a sixth authorize is 429. C3 made
    this true, so it is a pin and starts green.
  - `'the eleventh sign-up in a day is 429'`: over
    `signUpLimitsOf` with a clock, then through the
    listener with `Date.now` stubbed before it starts and
    moved a minute between batches of five. Sign-in still
    works afterwards.
  - `'a /48 has thirty'`: three /64s of one /48 spend ten
    each, a fourth is refused, and another /48 is not.
  - `'only an ask that was answered 202 is counted'`: a
    400 and a 503 leave the client's ten.
  - `'a GET does not count as a sign-up'`.
- [ ] Add `isSignUpPath`, `SIGN_UP_CLIENT_LIMIT`,
  `SIGN_UP_SITE_LIMIT`, and:

```ts
// What one client may ask of sign-up in a day, by its
// network and by its site. Looked at before the request and
// counted after a 202, so a refusal spends nothing.
export type SignUpLimits = {
    hasRoom(client: ClientNetwork): boolean;
    count(client: ClientNetwork): void;
};

export function signUpLimitsOf(
    now: () => number,
): SignUpLimits;
```

  It holds two `mailCounterOf(limit, MS_PER_DAY, now)`, so
  its memory is bounded as theirs is. The sign-in throttle
  does not change.
- [ ] In `dispatch`, after the throttle admits: a sign-up
  POST with no room gets the throttle's own 429 body, and
  one answered 202 is counted.

**Green:** that file, `tests/request-headers.test.ts`, and
the type check.

---

## Wave 9

### Task C10: The browser walks it

**Agent:** `planner`. **Depends on:** every task above.
The conductor runs it.

**Files:** `tests/browser/sign-up.test.ts` (new),
`tests/browser/empty-organization.test.ts` (new),
`tests/browser/set-password.test.ts` (the two renamed ids
only), `tests/browser/fixtures.ts` only if both new files
need one helper.

- [ ] `sign-up.test.ts`:
  - `'a stranger signs up from the landing page'`: click
    Sign Up, ask, see the notice, open the mailed link by
    its path and fragment, check the address shown, fill
    the form, land on the dashboard as the named
    organization. The sender holds one message, whose
    purpose is `'sign-up'`.
  - `'a registered address sees the same page and gets the
    other mail'`: the notice's text equals the first
    test's, and the mail's two links open sign-in and
    forgot mode.
  - `'a used, a damaged, and a bare link each refuse and
    offer both ways on'`.
  - `'the back button after signing up shows no form'`.
  - `'the form refuses a blank name, a blank organization,
    and mismatched passwords'`, and sends nothing.
  - `'a signed-in visitor can sign up as someone else'`:
    the session becomes the new person's.
  - `'the token is nowhere the page can be read'`, after
    the same test in `set-password.test.ts`.
- [ ] `empty-organization.test.ts`: sign up once over the
  API, then visit every `PAGE_REGISTRY` key that needs a
  session, plus `api-documentation` and `design-system`.
  Each is ready, with no exception, no console error, no
  error state on the page, and no response of 500 or more.
  Then one assertion for each of the four fixes, and
  Create work order says "No flows available".

**Green:** `./bin/test browser`.

---

## Wave 10

### Task C11: The documents

**Agent:** `coder`. **Depends on:** everything above.

**Files:** `ARCHITECTURE.md`, `API.md`, `SCHEMA.md`,
`AGENTS.md`, `README.md`, `TEST-PLAN.md`, `TODO.md`.

`rough-edges` has edited `ARCHITECTURE.md`, `TEST-PLAN.md`,
and `TODO.md`. Touch only the entries named here. The
documents land as one commit, last, `Bring the documents
up to the build`: their hunks sit inside each other's
text, and AGENTS.md and TODO.md cite line numbers and
counts true only at the tip.

- [ ] **The mail streams.** ARCHITECTURE.md's environment
  section (`:56-82`) and its mail and operator's steps
  (`:130-182`): the three variables, their rules, what the
  `listening` line logs, and that an unknown stream makes
  Postmark refuse the mail, so all three exist before the
  deploy. README.md `:43` and AGENTS.md "Required env is
  never logged" list them. The outbox's file format gains
  its line.
- [ ] **The signing key.** ARCHITECTURE.md's environment
  section: at least 32 bytes.
- [ ] **The client's address.** ARCHITECTURE.md `:101` and
  the throttle seam at `:1492`, and TODO.md `:367`:
  `FA_CLIENT_ADDRESS` in place of the hops. AGENTS.md:
  required, logged, and one of the names `./bin/serve`
  needs already set. ARCHITECTURE.md's operator's steps:
  the spec's release check, whole.
- [ ] **A shared member's account.** ARCHITECTURE.md's
  identity fence (`:801-847`) and API.md's step 6: the
  rule, the one write it lets through and why, its body,
  and that it binds an organization admin alone.
  ARCHITECTURE.md `:778`, where an organization admin's
  revocation of a credential ends every session: of a
  member seated with them alone. SCHEMA.md's "PII removal
  is a tombstone": who may remove, and that no caller can
  write the address back. TODO.md gains one entry for
  each of these, known and left:
  - once one organization removes a shared person, the
    other's organization admin alone holds them, and may
    erase their account;
  - a member cannot leave an organization (409), and an
    organization admin seats a once-removed member again
    without asking;
  - a provider link written while a person was one
    organization's alone can afterwards be unlinked by
    nobody; nothing reads one today;
  - a spent refresh token an organization admin revived
    earlier still refreshes, if someone kept it;
  - a read of a shared person's PII names, in
    `requester-identity-id`, the organization admin who
    wrote it last;
  - who may sign a shared member out everywhere, revoke
    their password, or erase their personal information
    is the operator's to open, each one line in
    `MEMBER_DETAIL_WRITES`.
  The first five are the spec's residuals 3 and 11 to 14:
  write each once, here, and not again under Sign-up.
- [ ] **A sign-out stamp.** ARCHITECTURE.md's account of
  sign-out everywhere, and API.md's token-revocation
  route: a stamp counts no later than it landed, plus
  `SIGN_OUT_CLOCK_ALLOWANCE_SECONDS`, and the GET serves
  it as written.
- [ ] **Retire the POST.** API.md's step 6 again, and
  ARCHITECTURE.md's two sentences on `POST identities/`.
  TODO.md `:2281` goes.
- [ ] **The organizations' mail.** ARCHITECTURE.md's
  throttle seam and API.md's invitation 429 and 503.
  TODO.md `:2084` keeps bounce handling and loses the cap.
  TODO.md gains one entry for the two ways the spec
  weighed to lower the price of the young organizations'
  total, each with its reason: a total for each day's new
  organizations is **declined**, since thirty days of
  sign-ups would allow about 3,000 mails a day, the growth
  the total exists to stop; their invitations on the
  `sign-up` stream is **declined for now**, since the
  operator named the streams by purpose.
- [ ] **The write budget.** ARCHITECTURE.md's seams: each
  count, whom it charges, what an organization past its
  own may still do, what a restart does, and the refresh
  seam it narrows. API.md: the 429.
- [ ] **The small authentication body.** ARCHITECTURE.md
  `:101`, beside the 1 MiB cap, and API.md's three doors.
- [ ] **A seat's date.** ARCHITECTURE.md `## Tenancy`,
  where the default organization is chosen, and API.md's
  membership PUT: a move never dates a seat before its
  head, and a retype keeps its date.
- [ ] **Where a person lands.** ARCHITECTURE.md `## Tenancy`
  (`:714`): an exchange that names no organization lands
  there too, and one for a subject with no seat is 403.
  API.md's token door (`:895`): that 403. TEST-PLAN.md
  `:7628`, `:7666`, and `:7669` name pins J2 replaced, and
  TODO.md `:1759` a function it removed; the bug that
  entry tells of still stands.
- [ ] **The empty organization.** TEST-PLAN.md G9's Next
  Billing words, and TODO.md `:3944`'s matching note.
- [ ] **The name rule.** API.md's organization, PII, AI
  member, and service member PUTs, and the door that adds
  an AI or service member: a changed name is judged, and a
  set one is never emptied.
- [ ] **A phone and a bio.** API.md's PII PUT: their
  bounds, and that each is stored trimmed.
- [ ] **Sign-up.**
  - ARCHITECTURE.md `## Tenancy`: where organizations and
    persons come from, and the default for someone who
    signs up. `## Identity and memberships`: the door
    beside forgot password. `## KNOWN seams`: the counters
    and what a restart does, and the spent token in the
    fenced column.
  - API.md: four exempt doors, the `sign-up` method beside
    `set-password`, and the door's arm.
  - SCHEMA.md: the used-link document, and where a proved
    address rests outside PII removal's reach.
  - TEST-PLAN.md: B4, B10, B11, and B13 say what the page
    does now. New cases after the last B number: ask,
    follow the link from the outbox, land; the registered
    address's mail; a used link. Each names its pin.
  - TODO.md: `:2272` goes; `:2361` keeps the invitation's
    half and its open question; `:3649` and `:3659` match
    the new page. One entry arrives for each of the spec's
    fourteen residuals that has none today, in the spec's
    words, and no other.
  - AGENTS.md: only a sentence the change makes false.
    Rerun its `process` count and fix the number if it
    moved.
- [ ] Check every `path:line` you write.

**Green:** `deno test` on any file that pins a document
(`grep -ln "ARCHITECTURE.md\|TODO.md\|API.md" tests/*.ts`).

---

## Wave 11

### Task R: Review the whole branch

Two `planner` agents who wrote none of it, in parallel.
Each gets the diff and the spec, and not the other's
findings or the conductor's opinion.

1. **Whole branch.** Does it do what the spec says, no
   less and no more? Is anything left dead, unused, or
   said twice?
2. **Security.** Try to break each row of the threat
   model, and each item under Review focus, with a test.

Fix what they find, and send it back to the same reviewer.

---

## Wave 12

### Task L: Land it on the branch

The conductor alone, and no agent editing.

- [ ] Note the tip's SHA. From the plan's commit, on a
  detached HEAD, `git cherry-pick --no-commit` each
  feature's commits in the order above and commit each
  once, under its subject and the trailer. Leave out C9's
  probe and its revert.
- [ ] This order is not the order they were written in
  (J1 lands ahead of B1), so a pick can conflict in a file
  two features share. Take
  that feature's lines alone. Where a feature's test needs
  a later one's code, move the test to the later feature.
- [ ] Run `./bin/generate-api-documentation` at each
  commit, and amend it with what changed.
- [ ] `git diff --exit-code <noted SHA>` prints nothing.
  Then `git switch -C stranger-sign-up`.
- [ ] At each commit: `./bin/test validate`.
- [ ] At the tip, outside the sandbox, when 5432 is free
  and no other suite is running: `./bin/test postgres`,
  then `./bin/test validate browser`.
- [ ] Report the branch. Do not merge, push, or deploy.

## The conductor's commit

For each task, after its review is approved:

```bash
export DENO_DIR="$TMPDIR/deno-dir"
export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"
./bin/generate-api-documentation   # A2, B1, N3, W1, C3
git add <the task's paths>
git commit -m "<subject>" \
    -m "Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
./bin/test validate --syntax
```

Every form of `./bin/test` refuses a dirty tree, so commit
and check types when a wave's agents have all stopped. In
this worktree `git commit` cannot write its lock inside
the sandbox, so it runs with the sandbox off.

**At the end of every wave:** `./bin/test api-docs`, then
the whole memory suite, `./bin/test`.

Run one suite at a time: the sibling unit shares this
machine, and the Postgres suite needs 127.0.0.1:5432. The
Postgres and browser suites need the sandbox off.

## What was checked

On 2026-12-17, in copies and scratch tests outside the
tree, over the memory backend:

| What | Result |
|---|---|
| the memory suite at the plan's commit | 6,132 passed |
| with I1's fence rule, one file at a time | 613 files pass; one fails, in all six of its tests, listed in I1 |
| with that file's person seated once, and I2's bound | all 614 files pass, and the type check |
| each write under `identities/:id`, as the organization admin of one of a person's two organizations | before the rule, eleven of thirteen land or meet their handler's own answer, and two are refused in other words; with it, all but the PII's PUT answer the fixed 403 |
| a refresh token spent by rotation, or revoked, then marked issued by an organization admin | it minted again, into the other organization; with the rule, 403. A Sign out, which is a stamp, was not undone |
| a sign-out stamp dated 2099 | accepted; every later exchange and refresh refused, with no way back; with I2's bound, a later sign-in works |
| with N1's key rule | twenty failures, two files, listed in N1 |
| with E1's trim and both gates | no product test failed |
| with `POST identities/` gone | 28 failures, the files in B1 and the generated documentation |
| with every served adapter budgeted, as W1 prints it | no product test failed |
| a member who spends a young organization's day | everyone's writes refused; their removal and a revocation of sessions land |
| with J1's rule and N3's cap | three failures, the pins J1 and N3 name |
| with J2's exchange rule | six failures, in `tests/api-set-password.test.ts`, listed in J2 |
| N3's cap through the listener, over six spellings of the path | none passes it and reaches a door |
| a forgot-password ask padded by its body, a header, its query | each stored whole; the server itself refuses a request line and headers over 64 KiB |
| `text-rules.ts`, `client-address.ts`, `write-budget.ts` as printed here | compile under `deno.json`, and pass their lists |
| `fullAsk`, `hasRoom`, and the young-organization read | compile, and pass |
| the nine-row and eight-row statements | land; a replay finds the used mark |
| one link twice at once, two links for one address | one account each, free and unclaimed; two for a free address without the hold |
| C1's HKDF snippet | signs, and the access key does not verify it |
| all twenty pages in Chrome, for the organization admin of an empty organization | opened |

Not run: Postgres. `fa_api`'s rights and the fence were
read in the DDL, and C9 is where they are proved. The
other code in this plan was not compiled. Where a
signature here disagrees with the code, the code wins and
the implementer reports it.
