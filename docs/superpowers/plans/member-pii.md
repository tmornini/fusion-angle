# Member PII Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development, the operator's
> chosen method, to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stage 1 of four, "Add the member PII document". Every human
seat gets a document of its own, `{ name, email, phone, bio }`, beside
its profile. Two doors serve it: the organization's, behind the
organization fence, and the person's, refused to everyone else at the
gate. Each write judges its seat under the organization hold. An
invitation writes the typed address into the seat's document, the
accept writes the member's own details, sign-up writes the founder's,
and the seeds write every seeded seat's. Pages still name people by
identity PII until stage 2.

**Stages 2–4** ("Read a member by their member PII", "Write no identity
PII for an invitee", "Keep identity PII to its person") are planned
later and appended to this file; nothing below plans them.

**Architecture:** One module, `api/member-pii.ts`, beside
`api/membership-profile.ts`, holds both doors' handlers and the one
function every write runs under: a read of the seat before the
transaction, then one read-write transaction that takes
`tx.holdOrganization` first, reads the seat again, judges it, and runs
the gate's pair under the request's own precondition. The gate gains a
self-only refusal for the person's door, the first answer of the
identity fence. `writeEventFor` names the seat for both doors. The
fence gains a third erasable case. The invitation, the accept, and
sign-up each land the document in the statement they already run.

**Tech Stack:**
- Deno 2.9.8, TypeScript under `deno.json` (`noUnusedLocals`,
  `noUnusedParameters`, `noUncheckedIndexedAccess`)
- the message-pair ledger over the memory and Postgres backends
- `@std/assert`; the CDP browser fixtures in `tests/browser/fixtures.ts`
- `./bin/generate-api-documentation` for `web-app/api-documentation/`;
  `./bin/generate-schema-svg` for `SCHEMA.svg`

**Spec:** `docs/superpowers/specs/member-pii-design.md`, approved. It is
the authority. Its lettered answers (A1–L2), its words 1–7, and its own
"Call:" lines are carried here as decided. This plan makes each "Left
to the builder" choice that stage 1 needs once, in the task that owns
it (Decisions, below).

## Global Constraints

- Work only in `.worktrees/member-pii`, branch `member-pii`. Never
  create another worktree. Never touch master. Never merge, never push,
  never run `./bin/deploy --render`. Start every Bash command with
  `cd /Users/tmornini/code/fusion-angle/.worktrees/member-pii`.
- Under the sandbox, before any `deno` or `./bin/test`:

  ```bash
  export DENO_DIR="$TMPDIR/deno-dir"
  export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"
  ```

- `git add` and `git commit` run with the sandbox off. Pass a commit
  message with `-m` flags; use no here-document inside the sandbox: it
  writes `sh-thd-*` into the tree root. Run one script at a time.
- **The edit loop.** Below, "run `NAME`" means AGENTS.md's command for
  one memory test file:

  ```bash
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

  Add `--filter 'TEST NAME'` to run one test.
- **The browser loop.** "Run browser `NAME`" means `bin/test-browser`'s
  suite narrowed to one file:

  ```bash
  export FA_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  SITE="$(mktemp -d "$TMPDIR/member-pii-site.XXXXXX")"
  bash -c 'source bin/build-lib && bundle_client "$1"' _ "$SITE/site" >/dev/null
  FA_STATIC_ROOT="$SITE/site" TZ=UTC deno test --frozen --no-check \
      --sanitize-resources \
      --allow-env --allow-read --allow-write --allow-net --allow-run \
      --preload ./tests/hmac-test-key.ts \
      --preload ./tests/local-storage-stub.ts \
      --preload ./tests/worker-name-prefix.ts \
      tests/browser/NAME.test.ts
  rm -rf "$SITE"
  ```

  A file run alone lands its own seed.
- **The Postgres loop.** A pin in `tests/pg-races.test.ts` or
  `tests/pg-fence.test.ts` runs only under `./bin/test postgres`, which
  refuses a dirty tree and composes its own Docker Postgres (about 22 s;
  127.0.0.1:5432 free). So, as AGENTS.md says ("commit, then run; amend
  the commit to fix what a run finds"): commit the red pin with the
  task's subject, run `./bin/test postgres`, read the named failure,
  write the code, `git commit --amend --no-edit` (sandbox off), and run
  it again until green. If the sandbox refuses Docker, run that one
  command with the sandbox off. A task with a Postgres pin is finished
  only when both the memory pins and `./bin/test postgres` are green.
- **Test first.** Each pin is written, run alone, and seen red for the
  reason its step names before the change, then seen green.
- **Commit before any `./bin/test`.** After each commit, run `./bin/test
  validate --syntax`. Expect `deno check` to pass.
- **Commits.** One concern per commit. The subject is one line of about
  50 characters, imperative, present tense, with no body. The session
  adds its own trailers: its own `Co-Authored-By` line, with its
  `Claude-Session` line. Never move or rename and change content in one
  commit.
- **Line numbers** are this plan's commit's. An earlier task's edit
  moves the lines below it. Find each site by its text.
- **Regeneration.** A task that adds a route, changes a recipe, or
  changes the seed runs `./bin/generate-api-documentation`, then
  `./bin/generate-api-documentation --check`, and expects exit 0. The
  memory suite reads the samples (`tests/api-documentation-samples.test.ts`,
  `tests/api-documentation-determinism.test.ts`), so a stale sample is
  red there.
- **The body** (spec "Storage and body"), stored at
  `('/invitations/<organization>:<identity>/', 'pii')` with exactly
  four keys and no `id`:

  ```
  { name, email, phone, bio }
  ```

  - `name`: trimmed; 1 to 100 characters on one line, with no
    formatting characters (`displayNameOf`, `PERSON_NAME_REFUSED`,
    `shared/text-rules.ts:6-10`, `:48-56`). `''` only in the
    pending-era body, which an invitation's statement alone writes.
  - `email`: normalized (`normalizedEmail`, `shared/mailbox.ts:33`);
    `''` or a mailbox (`assertStorableAddress`,
    `api/validators.ts:504-508`, refusal `ADDRESS_MALFORMED`, `'email
    is not a mailbox address'`).
  - `phone`: trimmed; `''` or at most 40 characters on one line, with
    no formatting characters (`phoneOf`, `PHONE_REFUSED`).
  - `bio`: trimmed; `''` or at most 2,000 characters, with no
    formatting characters but the line feed (`bioOf`, `BIO_REFUSED`).
- **The two route patterns:**
  - the organization's door,
    `organizations/:id/invitations/:membership-id/pii`: GET, PUT,
    DELETE;
  - the person's door, `identities/:id/invitations/:membership-id/pii`:
    GET, PUT, DELETE, self-only.
- **The state tables** (spec "Who does what, by seat state"), for a
  human seat; "Own" is the person on their own door:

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

  The Own GET reads the document and nothing of the seat: 200 live,
  410 removed, 404 never written. A plain member's GET that reads a
  pending-era document (empty name) answers what a pending seat answers
  them, the same 404 (H1). An AI or a service seat takes none: GET 404,
  PUT 409.
- **The order of the gate's refusals** (spec "What each caller is
  answered"). On both doors: no bearer 401; an id that does not parse
  400. Then, on the organization's door: no accepted seat anywhere 403
  (`forbidden: identity has no organization`); the path's organization
  is not the token's 403; a plain member's PUT or DELETE 403 at the role
  policy; an id whose organization half is foreign 403 (name gate).
  Only then the precondition's 428, the DELETE table (404 never
  written, 204 removed), and the handlers. On the person's door: an id
  whose identity half is not the path's 404 (name gate); anyone who is
  not the path's identity 403 (G1), on every verb, one status and one
  body per request whoever sends it; only then the 428, the DELETE
  table, and the handlers. A write's answers, in order: a PUT's 404 (no
  seat), then the seat's 409s under the hold, then the statement's 412;
  a DELETE's table answer, then the 409 under the hold, then the
  statement (204, or 412 with a stale `If-Match`).
- **Served whole or not served.** Every read serves the four keys, or
  answers 404 or 410. No read, join, or search serves some of them.
- **Transaction bodies await only row ops.** A member PII write's
  transaction awaits the hold, its reads, and its statement. The
  validators, the name rules, and pair forming run before it, at the
  gate; so do the accept's and the invitation's.
- **No compatibility code for stored data.** No migration, no tolerant
  reader, no branch on a stored seat lacking its document. The stored
  database is cured by the wipe and re-seed (Task 23's operator step).
- **Required env is never logged.** This unit reads no environment and
  logs no address, name, or token.
- **Voice.**
  - 78-character lines in every file `./bin/test lint` lints; 4-space
    indent; single quotes.
  - No inline styles: classes and design tokens only (DESIGN-SYSTEM.md).
  - The `org` identifier ban under `api/`, `client/`, `web-app/`,
    `tests/`, and `shared/`: write `organization`.
  - No untyped `any` from a boundary. No default parameter values.
  - No history words ("no longer", "now", "used to", "previously") in
    code, comments, test names, or documents. Say what is.
  - Prose names a person "organization admin" or "operator", never bare
    "admin"; the role string `'admin'` and the type `'admin'` stay.
    `grant` is a verb only.
- **Codebase patterns.** `RequestContext` is the first argument of a
  client verb. A client verb answers an `HttpMessage`, an array of
  them, or a value that keeps one. Presenters return `SafeHtml`.
  Storage is snake_case and the domain camelCase. Adapter names follow
  the HTTP verb (`getNoun`, `putNoun`, `deleteNoun`,
  `postNounOperation`). Validators run at the gate, not downstream.
- **Commandments in play:** I and II (a write lands only on the seat it
  judged); III (one validator, one judgment, one hold function); VI
  (the ledger rewrites nothing: an invitation supersedes, a removal
  appends); VIII (no fallback, no second accept door).
- **Abominations to avoid:** Internal Defense (a reader tolerant of a
  seat with no document), Default Values (`?? ''` for an absent
  document), Unbidden Helper Code (no page, route, or `versions/` this
  stage does not name), Test Weakening (a flipped test states the new
  truth with the spec's values).

## Review Focus

Most likely to bite first. Each line names the test its task adds.

1. **A refusal that tells what is stored.** A co-member's DELETE on the
   person's door reaches the DELETE table, which answers 404 or 204 by
   the person's document, before any handler could refuse it. A
   reasonable person expects one 403 whatever is stored. Task 10 adds
   `tests/api-member-pii-gate.test.ts` "a co-member's DELETE on the
   person's door reads nothing of the person's".
2. **The organization's door told by its refusals.** Each refusal of a
   caller on the organization's door must be the same whole answer
   whether the document is live, removed, or never written. Task 8 adds
   `tests/api-member-pii.test.ts` "each refusal of a caller is the same
   whole answer whatever the document holds".
3. **A write landing on a seat that does not take it.** A DELETE judged
   on a removed seat while its person is invited again, or a PUT judged
   on an accepted seat while it is removed. A reasonable person expects
   the seat judged to be the seat landed on. Task 9 adds
   `tests/pg-races.test.ts` "an invitation under a paused member PII
   removal lands after it", "a member PII removal under a paused
   invitation is refused", and "a seat removal under a paused member PII
   PUT lands after it", and the memory pin "a PUT whose seat is removed
   after its first read answers 409".
4. **The hold taken out of order, or not at all.** Task 9 adds
   `tests/api-member-pii-hold.test.ts` "each member PII write holds the
   organization before it reads the seat again".
5. **A pending-era document served to a plain member.** A removed
   member invited again between a GET's two reads. Task 8 adds "a plain
   member is answered a pending seat's 404 for a pending-era document"
   (memory) and `tests/pg-races.test.ts` "a plain member's GET under an
   invitation of the removed seat answers 404" (Postgres).
6. **A document served in part, or with an `id`.** Task 8 adds "a PUT
   lands on an accepted seat and answers the stored four keys".
7. **An accept that lands half.** Task 14 adds
   `tests/api-invitation-accept-pii.test.ts` "an accept lands the seat
   and the member PII in one statement" and "a stale accept lands
   neither".
8. **The person's GET judged by the seat.** Task 10 adds
   `tests/api-member-pii-own.test.ts` "the person reads their own in
   every seat state, seated anywhere or nowhere".
9. **A ring that names the caller's organization.** Task 11 adds
   `tests/operation-bell.test.ts` "a member PII write on the person's
   door rings the seat's organization".

## Decisions this plan makes

From the spec's "Left to the builder", each made once:

| Choice | Made | Task |
|---|---|---|
| Module | `api/member-pii.ts`, beside `api/membership-profile.ts` | 5 |
| Table a 404 and 410 name | `MEMBER_PII_TABLE = 'member_pii'` | 5 |
| Route pattern names | `ORGANIZATION_MEMBER_PII_ROUTE_PATTERN`, `IDENTITY_MEMBER_PII_ROUTE_PATTERN`, `MEMBER_PII_ROUTE_PATTERNS: ReadonlySet<string>`, in `api/message-pair.ts` beside `PROFILE_ROUTE_PATTERN`; the wiring set, `storedPathAndNameOf`, and `writeEventFor` read them there | 5, 10, 11 |
| Stored body type | `MemberPiiBody` in `shared/types.ts`, beside `IdentityPiiEntity`. `MemberPii` keeps its meaning until stage 2 renames it | 3 |
| The one body builder | `validateMemberPiiEntity(body): MemberPiiBody` (four keys, the address judged, an empty name admitted); `validateMemberPiiWrite(body): MemberPiiBody` (that, then the name, phone, and bio judged as new text). The invitation calls the first; both doors' `successBody`, the accept, and the seeds call the second; sign-up calls the first on a name it judged | 3 |
| No `withoutId` on the doors' `successBody` | the body is exactly four keys; an `id` key is 400 | 5 |
| Handler names | `selectMemberPiiOnOrganizationNest`, `selectMemberPiiOnIdentityNest`, `putMemberPii` (both doors), `deleteMemberPiiOnOrganizationNest`, `deleteMemberPiiOnIdentityNest` | 5, 8, 10 |
| The write under the hold | `writeMemberPiiUnderHold(db: DbAdapter, write: MemberPiiWrite): Promise<void>`, module-private, `MemberPiiWrite = { name, takes, refusalOf, judgesKind, pair }` | 9 |
| Refusal words | `unacceptedMemberPiiRefusal(state)` 'member PII is written for an accepted membership; this one is ' + state; `SERVICE_SEAT_MEMBER_PII_REFUSAL` 'member PII is for a human seat; an AI or a service member has its own document'; `unremovableMemberPiiRefusal(state)` 'an organization admin removes the member PII of an accepted or a removed membership; this one is ' + state; `PENDING_MEMBER_PII_REFUSAL` 'member PII stays as its invitation wrote it while the membership is pending' | 5, 8, 10 |
| Accept refusals | `ACCEPT_WITHOUT_PII` 'an accept carries "pii", the details its organization shows its members'; `PII_BESIDE_ANOTHER_REQUEST` '"pii" rides an invitee\'s accept alone'; `PII_NOT_AN_OBJECT` '"pii" is an object of name, email, phone, and bio' | 14 |
| Throw words | 'membership-id reached a handler unparsed'; 'a live member PII names no seat: ' + name; 'a seat stood before its member PII write and not under the hold: ' + name; 'no identity document for ' + id; 'a pending seat holds no live member PII: ' + name; 'membership-id reached writeEventFor unparsed' | 5, 8, 9, 11, 14 |
| The H1 judgment | `memberPiiServes(document: VisiblePair, readerIsOrganizationAdmin: boolean): boolean` in `api/membership-gate.ts`, beside `memberSeesState`, where stage 2's join and inviter read reach it with no import cycle | 7 |
| `visibleHead` | exported from `api/invitations-domain.ts`, unchanged | 8 |
| The G1 set | `PATH_IDENTITY_ONLY_ROUTES: ReadonlySet<string>` in `api/api.ts`, beside `SELF_ONLY_TOKEN_ROUTES`; body `'forbidden: ' + method + ' ' + pathname + ' answers its own identity alone'` | 10 |
| Role policy row | `'/identities/:id/invitations/:membership-id/pii': ['GET', 'PUT', 'DELETE']` in `MEMBER_VERBS` | 10 |
| The memory backend that logs reads and calls | `callLogBackend(inner)` in `tests/fixtures/call-log-backend.ts`; the hold's pin and G1's oracle pin both use it | 4 |
| The memory seam between a write's reads and its transaction | `pausedBeforeTransactions`, lifted to `tests/fixtures/paused-before-transactions.ts` from its two copies, as its third use | 2 |
| The fixture that lands a document past the doors | `landMemberPii` and `landMemberPiiRemoval` in `tests/membership-fixtures.ts`, beside `landMembership` | 6 |
| Postgres seams | one seam, `pausedAfterSeatRead(inner, name, within: 'read' \| 'transaction')`, for the GET (`'read'`) and both writes (`'transaction'`); client names `PAUSED_READ` (8) and `PAUSED_MEMBER_PII` (9) beside `PAUSED_FLOW` | 8, 9 |
| The hold's comments | `api/db.ts:239-244` and `api/organization-hold.ts:9-16` name the member PII write beside the flow write | 9 |
| Tony Stark's second seat | `ORGANIZATION_ADMIN_CONTACT_AT_ORGANIZATION_TWO = { phone: '+1 (555) 010-2400', bio: 'Advises on product strategy under contract.' }` in `api/mock-data/members.ts`, beside his titles | 5 |
| Accept form | in the card; presenter types `AcceptField`, `AcceptForm`; `acceptFieldOf(error)`; markup below | 15 |
| Accept fill | `acceptFillOf(ctx: RequestContext): Promise<MemberPiiBody>`, module-private in `web-app/invitations/index.ts`, from `getMemberPii(ctx, ctx.identity.id, 'held')` | 14 |
| Tier counts and the seed count | from their red tests: tier `{ member: 142, admin: 35, none: 5 }`; seed 2585 + 12 + 1 = 2598; bootstrap 10 | 5, 6, 8, 10 |
| Walk case | V14 after V13 (`TEST-PLAN.md:7240`) | 21 |
| Commit order | lifts and the body; the seed; the invitation; the judgment; the organization's door; the hold; the person's door with G1; rings; fence; the seatless read; the accept; its form; sign-up; documents | all |
| Squash | one commit, "Add the member PII document" (spec "Stages": one squashed commit per stage) | 23 |

Seeded people in Layer 1 pins: Tony Stark, `XXZruirZyAOoRpNxaDnpSA`, an
organization admin at Stark (`AjdvjuECVZEgZoFajaIEkg`) and at
`BBjWJsjYIDkTRKIIPrzWRw`; Sarah Chen, `MQFcPtrZPIGjMCRAXtZUnA`, a plain
member at Stark. `organizationToken(sub, organization)` and
`reachableToken(sub, organizations)` (`tests/token-fixtures.ts:56`,
`:77`) carry `admin:` for Tony and `member:` for every other subject;
`reachableToken(sub, [])` is a caller with no seat anywhere.

---

### Task 1: Move the address refusal to the mailbox module

The accept form (Task 15) shows each refusal under its field, so the
browser needs the address refusal's words. It lives in `api/`, which
the browser does not import.

**Files:**
- Modify: `api/validators.ts:497-499` (the comment and
  `ADDRESS_MALFORMED`): moved, verbatim, to `shared/mailbox.ts` after
  `normalizedEmail`; `api/validators.ts` imports it from there for
  `assertStorableAddress` and re-exports nothing
- Modify: `tests/address-shape.test.ts:23`: imports it from
  `../shared/mailbox.ts`

**Interfaces:**
- Produces: `ADDRESS_MALFORMED: string` exported from
  `shared/mailbox.ts`. Tasks 3 and 15 import it there.

- [ ] **Step 1: Move the constant and its comment.** Nothing else
  changes.
- [ ] **Step 2: Grep.** `git grep -nw ADDRESS_MALFORMED -- api shared
  tests web-app client` lists `shared/mailbox.ts` (the definition),
  `api/validators.ts` (import and use), and `tests/address-shape.test.ts`
  (import and two uses).
- [ ] **Step 3: Run `address-shape`.** Expect green.
- [ ] **Step 4: Commit**, subject "Move the address refusal to the
  mailbox module". Then `./bin/test validate --syntax`.

---

### Task 2: Share the seam that pauses before a transaction

`pausedBeforeTransactions` is written twice, byte for byte
(`tests/api-invitation-address.test.ts:576-608`,
`tests/api-sign-up.test.ts:476-508`). Tasks 6, 9, and 10 use it a
third time.

**Files:**
- Create: `tests/fixtures/paused-before-transactions.ts`, exporting the
  function as it stands, with the comment "`db`, except that each
  transaction it opens first runs the next of `betweens`, while one is
  left: each runs between a write's reads and its transaction."
- Modify: both test files: delete the copy and its comment
  (`tests/api-invitation-address.test.ts:570-608`,
  `tests/api-sign-up.test.ts:470-508`), import the fixture, and drop
  imports only the copy used (`TxMode`, `Tx`, if no other line uses
  them)

**Interfaces:**
- Produces: `pausedBeforeTransactions(db: BackedDbAdapter, betweens:
  readonly (() => Promise<void>)[]): DbAdapter`.

- [ ] **Step 1: Lift it.** A move: no line of the body changes.
- [ ] **Step 2: Run `api-invitation-address` and `api-sign-up`.**
  Expect green.
- [ ] **Step 3: Commit**, subject "Share the seam that pauses before a
  transaction". Then `./bin/test validate --syntax`.

---

### Task 3: Add the member PII body and its validators

**Files:**
- Modify: `shared/types.ts`, after `IdentityPiiEntity` (`:484-490`)
- Modify: `api/validators.ts`, after `validateIdentityPiiEntity`
  (`:544-559`)
- Test: `tests/member-pii-body.test.ts` (new)

**Interfaces:**
- Produces:

  ```ts
  // shared/types.ts
  // A seat's member PII as stored: what one organization's
  // members read of the person in that seat. The path names
  // it, so it holds no id.
  export interface MemberPiiBody {
      readonly name: string;
      readonly email: string;
      readonly phone: string;
      readonly bio: string;
  }

  // api/validators.ts
  export function validateMemberPiiEntity(
      body: Record<string, unknown>,
  ): MemberPiiBody;
  export function validateMemberPiiWrite(
      body: Record<string, unknown>,
  ): MemberPiiBody;
  ```

  `validateMemberPiiEntity`: `assertOnlyKeys(body, ['name', 'email',
  'phone', 'bio'], 'MemberPii')`; `name`, `phone`, `bio` by
  `pickString(...).trim()`; `email` by `normalizedEmail(pickString(body,
  'email'))`, then `assertStorableAddress(email)`. It admits
  `name: ''`: it is the one builder the invitation's pending-era body
  uses too. `validateMemberPiiWrite` calls it, then
  `assertNewText(name, displayNameOf, PERSON_NAME_REFUSED)`,
  `assertNewText(phone, phoneOf, PHONE_REFUSED)`, `assertNewText(bio,
  bioOf, BIO_REFUSED)`, in that order, and answers the stored body. Both
  run before any transaction; neither reads a store.

- [ ] **Step 1: Write the failing tests.** In
  `tests/member-pii-body.test.ts`:
  - "a member's body is trimmed and its address normalized":

    ```ts
    assertEquals(
        validateMemberPiiWrite({
            name: '  Ada Lovelace ', email: ' Ada@Example.COM ',
            phone: ' +44 20 7946 0000 ', bio: ' Counts. ',
        }),
        {
            name: 'Ada Lovelace', email: 'ada@example.com',
            phone: '+44 20 7946 0000', bio: 'Counts.',
        },
    );
    ```

  - "a member's body takes empty phone, bio, and email":
    `validateMemberPiiWrite({ name: 'Ada', email: '', phone: '', bio:
    '' })` equals the same four.
  - "the pending-era body admits an empty name and no other write
    does": `validateMemberPiiEntity({ name: '', email:
    'ada@example.com', phone: '', bio: '' })` answers it;
    `validateMemberPiiWrite` of the same throws `ValidationError` with
    message `PERSON_NAME_REFUSED`; so does `name: '   '`.
  - "each field the rule refuses names its rule": for each of
    `NAMES_REFUSED` (`tests/fixtures/display-names.ts:22`) the name
    throws `PERSON_NAME_REFUSED`; `phone: '+1 555\n0100'` throws
    `PHONE_REFUSED`; `bio: 'Leads\u202ethe team'` throws `BIO_REFUSED`;
    `email: 'not a mailbox'` throws `ADDRESS_MALFORMED`, from both
    validators.
  - "a body of other keys is refused": a fifth key `title`, a missing
    `bio`, and an `id` key each throw `ValidationError` (the
    `assertOnlyKeys` words: 'unexpected key "title" for MemberPii',
    'missing required key "bio" for MemberPii', 'unexpected key "id"
    for MemberPii'); `name: 7` throws (`pickString`).
- [ ] **Step 2: Run `member-pii-body`.** Expect red: the module exports
  neither validator.
- [ ] **Step 3: Add the type and the two validators.**
- [ ] **Step 4: Run `member-pii-body`.** Expect green.
- [ ] **Step 5: Commit**, subject "Add the member PII body and its
  validators". Then `./bin/test validate --syntax`.

---

### Task 4: Add a backend that logs each read and call

The hold's order (Task 9) and G1's oracle (Task 10) are pinned on the
reads a write makes and what its transaction calls, on the memory
backend, in the form of `recordingBackend`
(`tests/fixtures/recording-backend.ts:19-50`), which keeps only
statements.

**Files:**
- Create: `tests/fixtures/call-log-backend.ts`
- Test: `tests/call-log-backend.test.ts` (new)

**Interfaces:**
- Produces:

  ```ts
  // One call a backend's handle received, in call order: a
  // scope's opening ('begin'), a Tx method, or a statement.
  export type LoggedCall = {
      readonly scope: 'read' | 'transaction' | 'none';
      // The scope's opening order from 0; -1 for 'none'.
      readonly ordinal: number;
      readonly method: string;
      readonly args: readonly unknown[];
  };

  export function callLogBackend(inner: MemoryStorageBackend): {
      readonly backend: StorageBackend;
      calls(): readonly LoggedCall[];
  };
  ```

  `read(fn)` and `transaction(mode, fn)` each push `{ scope, ordinal,
  method: 'begin', args: [] | [mode] }`, then hand `fn` a `Proxy` over
  the inner `Tx` whose every function property pushes `{ scope,
  ordinal, method: key, args }` before it delegates. A `WeakMap` from
  each proxy to its inner `Tx` and its scope lets `executeLedger` push
  `{ scope, ordinal, method: 'executeLedger', args: [rows.map(({ method,
  path, name }) => [method, path, name])] }` and pass the inner `Tx` on,
  as `pausedAfterRosterRead`'s `innerOf` does
  (`tests/pg-races.test.ts:429-438`); a statement with no `Tx` logs
  scope `'none'`. `seedTransaction`, `ensureTable`, `hasSchema`,
  `postSchemaCreation`, `deleteSchema`, and `probe` delegate unlogged.

- [ ] **Step 1: Write the failing test.** "a call log names each
  scope's calls in the order they ran":

  ```ts
  const log = callLogBackend(new MemoryStorageBackend());
  const db = new BackedDbAdapter(log.backend, async () => {});
  await db.postSchemaCreation();
  const mark = log.calls().length;
  await db.messagePairs.getHeadPair('/invitations/', 'a:b');
  await log.backend.transaction('readwrite', async (tx) => {
      // The memory hold refuses an organization with no
      // document; the log keeps the call either way.
      await assertRejects(() => tx.holdOrganization('nowhere'));
      await tx.getHead('/invitations/', 'a:b');
  });
  assertEquals(
      log.calls().slice(mark).map(
          ({ scope, method, args }) => [scope, method, args],
      ),
      [
          ['read', 'begin', []],
          ['read', 'getHeadPair', ['/invitations/', 'a:b']],
          ['transaction', 'begin', ['readwrite']],
          ['transaction', 'holdOrganization', ['nowhere']],
          ['transaction', 'getHead', ['/invitations/', 'a:b']],
      ],
  );
  ```

  If `BackedDbAdapter`'s head read opens no `read` scope on this
  backend, the first two rows are what it does open: write what it
  calls, and keep the order.
- [ ] **Step 2: Run `call-log-backend`.** Expect red: no such module.
- [ ] **Step 3: Write the fixture.**
- [ ] **Step 4: Run `call-log-backend`.** Expect green.
- [ ] **Step 5: Commit**, subject "Add a backend that logs each read
  and call". Then `./bin/test validate --syntax`.

---

### Task 5: Seed a member PII for every human seat

The seed lands each seat's document through the organization's door's
own PUT handler, as each profile lands (`api/mock-data.ts:750-778`). The
handler is written here in the profile's shape, judged on one read
transaction; Task 9 moves it under the hold, red first. No route is
registered yet: the seed calls the handler.

**Files:**
- Modify: `api/message-pair.ts`:
  - after `PROFILE_DOCUMENT_NAME` (`:288`):
    `ORGANIZATION_MEMBER_PII_ROUTE_PATTERN`
  - the comment on `PROFILE_MEMBERSHIP_SEGMENT` (`:289`): "Where the
    membership name sits in the path of a seat's own document: the
    profile's and the member PII's."
  - `storedPathAndNameOf` (`:300-338`): a branch after the profile's
    (`:317-329`) for the member PII pattern, naming
    `membershipProfilePathOf(pathSegments[PROFILE_MEMBERSHIP_SEGMENT])`
    and `PII_DOCUMENT_NAME`, throwing 'a member PII path names no
    membership' where the segment is absent
  - `MESSAGE_PAIR_WIRED_ROUTE_PATTERNS` (`:1896-1949`): the pattern,
    after `PROFILE_ROUTE_PATTERN` (`:1926`)
- Modify: `api/routes.ts` `WRITE_RESPONSE_SPECS`, after the profile's
  entry (`:3385-3396`)
- Create: `api/member-pii.ts`
- Modify: `api/mock-data/members.ts`, after `organizationAdminTitleAt`
  (`:19-29`)
- Modify: `api/mock-data/seed-message-pairs.ts`: `memberPiiSeedBody`
  after `membershipProfileSeedBody` (`:1120-1131`); one invocation per
  human seat after the profile's (`:1457-1476`); the bootstrap seat's
  pair after its profile's (`:2745-2765`)
- Modify: `api/mock-data.ts`: the wave at `:750-778` gains the member
  PII write per seat; the bootstrap (`:1421-1435`) lands its one after
  the profile
- Test: `tests/mock-data-pairs.test.ts`, `tests/mock-data-valid.test.ts`,
  `tests/write-response-spec-shape.test.ts`

**Interfaces:**
- Consumes: `validateMemberPiiWrite`, `MemberPiiBody` (Task 3).
- Produces:

  ```ts
  // api/message-pair.ts
  export const ORGANIZATION_MEMBER_PII_ROUTE_PATTERN =
      'organizations/:id/invitations/:membership-id/pii';

  // api/routes.ts WRITE_RESPONSE_SPECS
  [ORGANIZATION_MEMBER_PII_ROUTE_PATTERN]: {
      put: {
          conditional: 'required',
          successBody: (_params, body) =>
              validateMemberPiiWrite(body ?? {}),
      },
      delete: { conditional: 'optional' },
  },

  // api/member-pii.ts
  export const MEMBER_PII_TABLE = 'member_pii';
  export const SERVICE_SEAT_MEMBER_PII_REFUSAL: string;
  export function unacceptedMemberPiiRefusal(
      state: InvitationState,
  ): string;
  export const putMemberPii: PutHandler;

  // api/mock-data/members.ts
  export const ORGANIZATION_ADMIN_CONTACT_AT_ORGANIZATION_TWO: {
      readonly phone: string;
      readonly bio: string;
  };

  // api/mock-data/seed-message-pairs.ts
  export function memberPiiSeedBody(
      member: SeedHumanMember,
      organization: Id,
  ): Record<string, unknown>;
  ```

  The write spec's `body ?? {}` is the profile's own spec's
  (`api/routes.ts:3391`), and stays: the validator refuses an absent
  body by its missing keys, so the `{}` supplies no value.

  `putMemberPii`, for this task: `param(params, 1)` is the membership
  name; `parsedMembershipName` of it, or throw 'membership-id reached a
  handler unparsed'; one `db.readTransaction` reads the seat's head at
  `MEMBERSHIPS_PATH` and then `deriveIdentityKindsOf(view, new
  Set([identityId]))`; no seat is `EntityNotFoundError('invitations',
  name)`; a seat not `accepted` is `ApiError(unacceptedMemberPiiRefusal(state),
  HTTP_CONFLICT)`; a kind that is undefined throws 'no identity document
  for ' + id; `'service'` is `ApiError(SERVICE_SEAT_MEMBER_PII_REFUSAL,
  HTTP_CONFLICT)`; then `runWrite(db, attemptFor([pair]), [pair])` with
  `requirePair(messagePair)`. The shape of `putMembershipProfile`
  (`api/membership-profile.ts:79-125`).

  `memberPiiSeedBody`: `humanMemberPiiSeedBody(member)` (`:611-616`),
  except Tony Stark's seat at `ORGANIZATION_TWO`, whose `phone` and `bio`
  are `ORGANIZATION_ADMIN_CONTACT_AT_ORGANIZATION_TWO`'s; his name is
  the same at both. The invocation: key
  `seedMessagePairKey(ORGANIZATION_MEMBER_PII_ROUTE_PATTERN, member.id
  + '-' + n)`, `idParams: [organization, membershipNameOf(organization,
  member.id)]`, `requesterIdentityId: SYSTEM_MEMBER_ID`, `operation` its
  key. The bootstrap pair: key `seedMessagePairKey(...,
  'current-0')`, body `bootstrapCurrentMemberPiiBody()` (`:1320-1330`).
  The mock-data write: `putMemberPii(adapter, [organization,
  membershipNameOf(organization, member.id)], body, SYSTEM_MEMBER_ID,
  messagePair, organization, ['admin'], messagePair.requestAt,
  messagePair.operationId)`, in the same `Promise.all` as the profile's.

- [ ] **Step 1: Write the failing tests.**
  - `tests/mock-data-pairs.test.ts:181`: `EXPECTED_MESSAGE_PAIR_COUNT`
    is 2597, and its comment gains "+ 12 member PII (one per accepted
    human seat, beside its profile)".
  - `tests/mock-data-pairs.test.ts:1190`: 'a bootstrap seed populates
    exactly ten balanced, hash-verified pairs for the current identity
    and the system identity'; the comment at `:180` reads "Bootstrap
    absolute is 10."; `requests.length` is 10; one pair at
    `/invitations/AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA/` named
    `pii` whose body equals `bootstrapCurrentMemberPiiBody()`.
  - `tests/mock-data-pairs.test.ts`, new: "every seeded human seat holds
    one member PII, its person's": for each accepted human seat of the
    mock seed, exactly one pair at `(membershipProfilePathOf(seat),
    'pii')`; its body's keys sorted are `['bio', 'email', 'name',
    'phone']`; Tony's two documents share `name` and differ in `phone`
    and in `bio`; every other seat's body equals
    `humanMemberPiiSeedBody(member)`.
  - `tests/mock-data-pairs.test.ts`, new: "each seeded member PII
    pair's event names nobody": the 12 pairs at `(membershipProfilePathOf(
    seat), 'pii')` each carry `event` equal to `EVENT_FOR_NOBODY`
    (`shared/notifications.ts`; the seed forms its pairs with it,
    `api/message-pair.ts:504`), so a seeded document rings nobody; red
    here, where no seeded member PII exists yet.
  - `tests/mock-data-valid.test.ts`, new: "every seeded human seat holds
    a valid member PII": each such body deep-equals
    `validateMemberPiiWrite(body)`.
  - `tests/write-response-spec-shape.test.ts` `DUMMY_BODIES` (`:44`)
    gains `[ORGANIZATION_MEMBER_PII_ROUTE_PATTERN]: { name: 'Ada', email:
    '', phone: '', bio: '' }`, beside the profile's (`:129`). Without it
    'every write successBody returns an object or is omitted' throws.
- [ ] **Step 2: Run `mock-data-pairs` and `mock-data-valid`.** Expect
  red: 2585 is not 2597, and no seat holds a member PII.
- [ ] **Step 3: Add the pattern, the storage branch, the wiring, the
  write spec, the module, and the seeds.**
- [ ] **Step 4: Run `mock-data-pairs`, `mock-data-valid`,
  `write-response-spec-shape`, and `ledger-seed`.** Expect green. If
  the count differs, it is the red test's number that is written:
  report the difference.
- [ ] **Step 5: Regenerate** the API documentation and check it.
- [ ] **Step 6: Commit**, subject "Seed a member PII for every human
  seat". Then `./bin/test validate --syntax`.
- [ ] **Step 7: Run `./bin/test postgres` on this commit.** Expect
  green; a red is a test that counts the seed's rows: state the new
  count, amend.

---

### Task 6: Write the invitee's address in member PII

The invitation's statement lands the seat's pending-era document beside
what it lands today, identity PII included (stage 3 drops that). A
genesis where the slot holds no pair; else in order on its head, a
tombstone included; skipped by the ledger where it repeats that head
(W2, A2).

**Files:**
- Modify: `api/invitations-domain.ts`:
  - a function after `newPersonSiblings` (`:1204-1233`)
  - `postOrganizationInvitation` (`:1366-1482`): each attempt reads the
    seat's member PII head beside the membership head (`:1405-1407`)
    and lands the sibling after `judged.parent` (`:1439`); the comment
    at `:1345-1354` gains "the seat's member PII, pending-era: the
    typed address and three empty keys, in order on whatever its slot
    holds"
  - `postSeedInvitation` (`:1069-1115`): the same sibling after
    `judged.parent` (`:1112`), its `head` read by `getHeadPair` the
    same way before the statement (the seed's slot holds none, so a
    genesis)
- Modify: `tests/membership-fixtures.ts`, after `landMembership`
  (`:33-110`)
- Test: `tests/api-invitation-address.test.ts:610`;
  `tests/api-invitation-member-pii.test.ts` (new);
  `tests/mock-data-pairs.test.ts`

**Interfaces:**
- Consumes: `validateMemberPiiEntity` (Task 3); `membershipProfilePathOf`,
  `PII_DOCUMENT_NAME`, `ORGANIZATION_MEMBER_PII_ROUTE_PATTERN` (Task 5);
  `pausedBeforeTransactions` (Task 2).
- Produces:

  ```ts
  // api/invitations-domain.ts, module-private
  // The seat's member PII as an invitation writes it: the typed
  // address and three empty keys, in order on whatever the
  // slot holds, a genesis where it holds no pair.
  function pendingEraMemberPiiSibling(
      name: string,
      email: string,
      head: VisiblePair | null,
  ): StateSibling;

  // tests/membership-fixtures.ts
  // A seat's member PII landed past the doors: blind, over
  // whatever its slot holds, ringing nobody.
  export async function landMemberPii(
      db: DbAdapter,
      organizationId: Id,
      identityId: Id,
      body: MemberPiiBody,
  ): Promise<VisiblePair>;
  export async function landMemberPiiRemoval(
      db: DbAdapter,
      organizationId: Id,
      identityId: Id,
  ): Promise<VisiblePair>;
  ```

  The sibling: `{ method: 'PUT', path: membershipProfilePathOf(name),
  name: PII_DOCUMENT_NAME, state: { ...validateMemberPiiEntity({ name:
  '', email, phone: '', bio: '' }) }, condition: head === null ? {
  kind: 'genesis', declarer: 'handler' } : { kind: 'in-order', head:
  head.id } }`. `head` is `db.messagePairs.getHeadPair(...)` read in the
  attempt, before `formStateWrite`, outside the hold. A stale answer
  already starts the attempt again (`:1460-1466`); a member PII head
  that moved is one more cause, and the comment there names it. The
  fixtures form the pair as `landMembership` forms its received pair
  (`formWriteMessagePair`, route `ORGANIZATION_MEMBER_PII_ROUTE_PATTERN`,
  `EVENT_FOR_NOBODY`, requester `SYSTEM_MEMBER_ID`), PUT with the body
  as `responseBody` or DELETE with none, and land it with
  `runWrite(db, attemptFor([pair]), [pair])`; each answers the slot's
  new head.

- [ ] **Step 1: Flip 'an invitation to a new address lands one
  statement'** (`tests/api-invitation-address.test.ts:610`). Its
  expected shapes (`:659-668`) gain `{ method: 'PUT', path:
  membershipProfilePathOf(name), name: PII_DOCUMENT_NAME }`, and
  `bodyOf(rowAt(stated, membershipProfilePathOf(name)).response)` equals
  `{ name: '', email: NEW, phone: '', bio: '' }`. Its comment "the
  received request and four documents" reads five.
- [ ] **Step 2: Write the new tests** in
  `tests/api-invitation-member-pii.test.ts`, over a memory world with
  Stark, Tony seated `admin` there, a mail door
  (`mailHandler(alwaysSent)`), and a person `PERSON` with identity PII
  at `PERSON_EMAIL` (`seedPersonIdentity`):
  - "an invitation of an account lands the pending-era member PII":
    invite `PERSON_EMAIL`; 201; the slot's head is a PUT whose body is
    `{ name: '', email: PERSON_EMAIL, phone: '', bio: '' }` and whose
    `operation_id` is the membership head's.
  - "a removed member invited again holds the pending-era document
    over the kept one": `landMembership(..., 'removed', ...)`,
    `landMemberPii(db, STARK, PERSON, KEPT)` with `KEPT = { name: 'Kept
    Name', email: 'kept@example.com', phone: '+1 555 0100', bio: 'Kept.'
    }`; invite; the head is the pending-era PUT whose `supersedes` is
    the kept pair's id; `ownerPairsOf(db)` holds the kept pair
    unchanged; `db.messagePairs.getDocumentHistory(path, 'pii')` lists
    both.
  - "an invitee invited again after a revocation keeps the pending-era
    head": a revoked seat whose slot holds the pending-era body for
    `PERSON_EMAIL` (`landMemberPii`); invite; 201; the slot's head id is
    unchanged and the slot holds one pair; the seat's head is pending.
    The same for a declined seat.
  - "an invitation over a removed member PII lands in order on the
    tombstone": removed seat, `landMemberPii` then
    `landMemberPiiRemoval`; invite; the head is the pending-era PUT
    whose `supersedes` is the tombstone's id.
  - "a pending invitation sent again writes no member PII": invite
    twice; the slot holds one pair.
  - "an invitation whose member PII head moved starts again": a removed
    seat with `KEPT`; the invitation runs through
    `pausedBeforeTransactions(db, [() => landMemberPiiRemoval(db, STARK,
    PERSON).then(() => {})])`; 201; the head is the pending-era PUT
    whose `supersedes` is the tombstone's id; the between ran.
- [ ] **Step 3: Write the seed's pins** in
  `tests/mock-data-pairs.test.ts`: `EXPECTED_MESSAGE_PAIR_COUNT` is 2598
  (its comment gains "+ 1 member PII, the seeded invitation's
  sibling"); new: "the seeded invitation holds the pending-era member
  PII": the slot of
  `membershipNameOf(STARK_ORGANIZATION, buildUnaffiliatedIdentity().id)`
  holds one PUT, `{ name: '', email: <that identity's seeded address>,
  phone: '', bio: '' }`; new: "of the seeded member PII only the seeded
  invitation's holds an empty name".
- [ ] **Step 4: Run `api-invitation-address`,
  `api-invitation-member-pii`, `mock-data-pairs`.** Expect red:
  `api-invitation-member-pii` does not load:
  `tests/membership-fixtures.ts` provides no export `landMemberPii` or
  `landMemberPiiRemoval`; `mock-data-pairs` finds no row at the seat's
  member PII path, and 2597 is not 2598.
- [ ] **Step 5: Add the sibling to both doors and the two fixtures.**
- [ ] **Step 6: Run the three files, then `identity-creation-hold`,
  `invitation-surfaces`, `api-invitation-resend`, and
  `api-set-password`.** Expect green: each statement holds one more
  row and nothing they pin moves. A test that counts a statement's rows
  and goes red states the new count; report it.
- [ ] **Step 7: Regenerate** the API documentation and check it.
- [ ] **Step 8: Commit**, subject "Write the invitee's address in
  member PII". Then `./bin/test validate --syntax`.
- [ ] **Step 9: Run `./bin/test postgres` on this commit.** Expect
  green; a red is a test that counts this statement's rows: state the
  new count, amend.

---

### Task 7: Judge a member PII read for its reader

H1: a pending-era document, known by its empty name, is served to an
organization admin and to no other reader of the organization's door,
the roster join, or the inviter read. Stage 1 asks it from the
organization's door (Task 8); stage 2's join and inviter read ask the
same function.

**Files:**
- Modify: `api/membership-gate.ts`, after `memberSeesState`
  (`:101-107`)
- Test: `tests/membership-gate.test.ts`

**Interfaces:**
- Produces:

  ```ts
  // H1: a pending-era member PII, known by its empty name,
  // serves an organization admin and no other reader,
  // whatever seat was read before it. A member's document and
  // a removal serve every reader the seat admits.
  export function memberPiiServes(
      document: VisiblePair,
      readerIsOrganizationAdmin: boolean,
  ): boolean;
  ```

  True for an organization admin; true for a head whose method is not
  `PUT`; else `bodyOf(document.response)['name'] !== ''` (`bodyOf`,
  `api/derive-documents.ts:39`).

- [ ] **Step 1: Write the failing tests**, each landing a document with
  `landMemberPii` / `landMemberPiiRemoval` on a memory adapter and
  reading the slot's head:
  - "a pending-era member PII serves an organization admin alone": the
    pending-era body; `memberPiiServes(head, true)` is `true`,
    `memberPiiServes(head, false)` is `false`.
  - "a member's member PII serves every reader": `{ name: 'Ada', email:
    '', phone: '', bio: '' }`; both `true`.
  - "a removed member PII serves every reader": the tombstone head;
    both `true`, so the door answers its 410.
- [ ] **Step 2: Run `membership-gate`.** Expect red: no such export.
- [ ] **Step 3: Write the function.**
- [ ] **Step 4: Run `membership-gate`.** Expect green.
- [ ] **Step 5: Commit**, subject "Judge a member PII read for its
  reader". Then `./bin/test validate --syntax`.

---

### Task 8: Serve member PII on the organization's door

GET, PUT, and DELETE on `organizations/:id/invitations/:membership-id/pii`.
The DELETE here is judged on a read of its seat outside any
transaction, as the PUT is; Task 9 moves both under the hold, red first.

**Files:**
- Modify: `api/invitations-domain.ts:451`: `export` on `visibleHead`
- Modify: `api/member-pii.ts`: the GET and the organization's DELETE
- Modify: `api/routes.ts`: imports beside the profile's (`:355-358`);
  the route after the profile's (`:5699-5709`), with the comment "The
  seat's member PII: what this organization's members read of the
  person in the seat. Every member reads a member's; an organization
  admin reads every seat's, and alone writes and removes it on this
  door. The pattern's last segment is the document's name, as the
  profile's is."
- Modify: `web-app/app/api-documentation-story.ts` `WRITE_RECIPES`,
  after the profile's (`:2521-2524`): `['PUT ' +
  ORGANIZATION_MEMBER_PII_ROUTE_PATTERN, seededDocumentPut]`, `['DELETE
  ' + ORGANIZATION_MEMBER_PII_ROUTE_PATTERN, seededDocumentDelete]`,
  under the comment "The story member's member PII, replaced and
  removed by the organization admin."
- Modify: `web-app/app/api-documentation-answers.ts`: `notFoundOf`
  beside the profile's PUT (`:762-768`), and `conflictOf` beside the
  profile's (`:924-930`), with the lines below
- Modify: `tests/api-documentation-answers.test.ts:153-200`
  (`createdAtFreshId`): the profile's case covers a seat's own
  documents, `SEAT_DOCUMENT_PATTERNS = new Set([PROFILE_ROUTE_PATTERN,
  ORGANIZATION_MEMBER_PII_ROUTE_PATTERN])`: a fresh membership id names
  no seat, so the PUT would answer 404, as the profile's would
- Modify: `tests/api-documentation-tier.test.ts:44`: `{ member: 139,
  admin: 35, none: 5 }`
- Test: `tests/api-member-pii.test.ts` (new); `tests/pg-races.test.ts`

**Interfaces:**
- Consumes: `memberPiiServes` (Task 7); `visibleHead`; `putMemberPii`,
  `MEMBER_PII_TABLE` (Task 5); `landMemberPii`, `landMemberPiiRemoval`
  (Task 6).
- Produces:

  ```ts
  export const selectMemberPiiOnOrganizationNest: SelectHandler;
  export const deleteMemberPiiOnOrganizationNest: DeleteHandler;
  export function unremovableMemberPiiRefusal(
      state: InvitationState,
  ): string;
  ```

  The GET: `visibleHead(db, name, roles, 'organization')` first (its
  404 for a seat the reader may not see, and the document unread); then
  the document's head; null is `EntityNotFoundError(MEMBER_PII_TABLE,
  name)`; `!memberPiiServes(head, roles.includes('admin'))` is
  `EntityNotFoundError('invitations', name)`, the 404 a pending seat
  answers; else `wholeHeadSelection(head, 'stateless',
  MEMBER_PII_TABLE, name)`, whose DELETE head answers 410.
  The organization's DELETE, for this task: the seat's head read; null
  throws 'a live member PII names no seat: ' + name; a state outside
  `accepted`, `removed` is `ApiError(unremovableMemberPiiRefusal(state),
  HTTP_CONFLICT)`; then `runWrite(db, attemptFor([pair]), [pair])`.
  The documentation's lines:
  - 404, PUT: 'No membership has this name: member PII is written
    beside a seat.'
  - 409, PUT: 'The seat is not accepted, or it is an AI\'s or a
    service\'s: member PII is written for an accepted human seat.'
  - 409, DELETE: 'The seat is pending, declined, or revoked: an
    organization admin removes the member PII of an accepted or a
    removed seat.'

- [ ] **Step 1: Write the failing tests** in `tests/api-member-pii.test.ts`.
  The world: `tests/api-membership-profile.test.ts:73-95`'s (Stark and
  Wayne, Tony `admin` at both, Sarah `member` at Stark), and `PERSON`, a
  person seated by `landMembership(db, STARK, PERSON, state, 'member',
  AT)` after `seedIdentityDocument(db, PERSON, 'person')`. `MEMBER_BODY
  = { name: 'Ada Lovelace', email: 'ada@example.com', phone: '+44 20
  7946 0000', bio: 'Counts.' }`; `PENDING_ERA = { name: '', email:
  'ada@example.com', phone: '', bio: '' }`. A seat's document is landed
  with `landMemberPii`: `PENDING_ERA` on a pending, declined, or revoked
  seat, `MEMBER_BODY` on an accepted or removed one.
  - "each seat state answers each reader by the tables": for each
    state, Sarah's GET is `{ pending: 404, accepted: 200, declined:
    404, revoked: 404, removed: 200 }[state]` and Tony's 200; each 200
    body equals the stored four keys exactly (`assertEquals(await
    response.json(), body)`); each 404 body is `{ error: 'Not found:
    invitations/' + name }`.
  - "each seat state answers the PUT and the DELETE by the tables":
    Tony's PUT of `MEMBER_BODY` under `If-Match` of the head: 200 on
    accepted, else 409 `unacceptedMemberPiiRefusal(state)`. Tony's
    DELETE: 204 on accepted and removed, else 409
    `unremovableMemberPiiRefusal(state)`. Each 409 leaves
    `ownerPairsOf(db)` as it was.
  - "a PUT lands on an accepted seat and answers the stored four keys":
    under `If-None-Match: *` on a slot never written, 201, body
    `MEMBER_BODY` trimmed, no `id`; the stored response body equals it;
    a GET serves it.
  - "a PUT over a removed member PII lands under the create
    precondition": accepted seat with `MEMBER_BODY`, Tony's DELETE 204;
    Tony's PUT under `If-None-Match: *` is 201 and a GET serves it; the
    same PUT with no precondition is 428 and stores nothing. The
    member's own removal before it, C2's whole pin, is Task 10's: their
    door opens there.
  - "a GET of a removed member PII is 410, and of one never written 404":
    410 after a removal; 404 `{ error: 'Not found: member_pii/' + name
    }` on an accepted seat with an empty slot.
  - "the preconditions answer what the client declared": a PUT with a
    stale `If-Match` 412; under `If-None-Match: *` over a live document
    412; a DELETE with a stale `If-Match` 412; a DELETE of one never
    written 404 and of one removed 204, appending nothing; on a pending
    seat a DELETE with a stale `If-Match` is the 409 (RFC 9110
    §13.2.1), and so is a PUT on a seat not accepted, whatever its
    precondition.
  - "a PUT whose seat stands nowhere is 404": `membershipNameOf(STARK,
    generateIdentifier())`, `If-None-Match: *`: 404 `{ error: 'Not
    found: invitations/' + name }`, nothing stored.
  - "each field the rule refuses is 400 on the door": a PUT with an
    empty name over a live document, over a removed one, and on an empty
    slot, each 400 `PERSON_NAME_REFUSED`; `phone: '+1 555\n0100'` 400
    `PHONE_REFUSED`; `bio: 'Leads\u202ethe team'` 400 `BIO_REFUSED`;
    `email: 'not a mailbox'` 400 `ADDRESS_MALFORMED`; a fifth key 400;
    each stores nothing.
  - "an AI seat and a service seat take no member PII": a `service`
    identity seated accepted (as `tests/api-membership-profile.test.ts:
    355-381` seats one): GET 404, PUT 409
    `SERVICE_SEAT_MEMBER_PII_REFUSAL`, nothing stored.
  - "a plain member is answered a pending seat's 404 for a pending-era
    document" (H1): a removed seat whose slot holds `PENDING_ERA`, a
    state the fixture lands past the doors. Sarah's GET answers 404 `{
    error: 'Not found: invitations/' + name }`, asserted as a literal,
    and its `wholeAnswerOf` equals her GET of a pending seat's (the
    names mapped by `named`); Tony's GET serves `PENDING_ERA` whole.
  - "a plain member's GET of a declined or a revoked seat is 404 whether
    its document stands or not": the same 404 with `PENDING_ERA` live
    and after a removal.
  - "each refusal of a caller is the same whole answer whatever the
    document holds": for each document state (live, removed, never
    written) and each of GET, PUT, DELETE: a caller with no seat
    anywhere (`reachableToken(OUTSIDER, [])`) 403 `forbidden: identity
    has no organization`; a member of Wayne alone, on Stark's path, 403
    (`forbidden: path organization does not match the token
    organization`); Sarah's PUT and DELETE 403 (`role(method, path)`, as
    the profile's file words it); Tony's request on Stark's path with a
    Wayne id 403 (`half(name)`). Each answer's status and body are
    asserted as literals, and each `wholeAnswerOf` is equal across the
    three document states: with the route unmatched every answer is one
    router 404, so the literals are what make this red before the door.
  - "an organization admin's DELETE on a declined or a revoked seat
    tells nothing of its person" (B1): for `declined` and for
    `revoked`, two seats at Stark, each holding its `PENDING_ERA`: one
    whose person an invitation to a new address made (the mail door,
    `mailHandler(alwaysSent)`, no credential), one whose person is an
    account (`seedPersonIdentity`, with a password credential). Tony's
    DELETE on each, with `If-Match` and without: 409
    `unremovableMemberPiiRefusal(state)`; `wholeAnswerOf` of the two is
    equal, each seat's name and address mapped by `named`;
    `ownerPairsOf(db)` is as it was.
  - "the organization's door answers 401 with no bearer and 400 for an
    id that does not parse": a GET with no `Authorization`, 401; a GET
    on `.../invitations/not-a-membership-id/pii` as Tony, 400; each
    body the gate's literal as `tests/api-membership-profile.test.ts`
    pins it for the profile.
  - "a removed member's member PII stays readable, and a restore writes
    nothing": accepted seat with `MEMBER_BODY`; Tony removes the seat
    (`PUT .../invitations/<name>` `{ state: 'removed', at }` under its
    `If-Match`); Sarah's GET 200; Tony restores it (`{ state: 'accepted',
    at }`); Sarah's GET 200; the slot holds one pair throughout.
  - "erasing identity PII leaves every member PII as it was" (5b):
    `PERSON` holds identity PII and an accepted seat with `MEMBER_BODY`;
    `PERSON` sends `DELETE identities/<PERSON>/pii` with their own
    token; Tony's GET serves `MEMBER_BODY`; the slot holds one pair.
- [ ] **Step 2: Write the Postgres pin** in `tests/pg-races.test.ts`,
  beside 'a seat removal under a paused flow PUT lands after it or
  refuses it' (`:1391`), and the seam beside `pausedAfterRosterRead`
  (`:389-457`):

  ```ts
  // A backend over `inner` whose first read of `name`'s
  // membership head, on a handle `within` opened, answers and
  // then waits until `release`.
  function pausedAfterSeatRead(
      inner: StorageBackend,
      name: string,
      within: 'read' | 'transaction',
  ): PausedBackend;
  // beside PAUSED_FLOW (:145)
  const PAUSED_READ = 'fusion-angle-paused-read';
  ```

  It wraps `read` or `transaction` as `pausedAfterRosterRead` wraps
  `transaction`, and pauses inside `getHeadPair(MEMBERSHIPS_PATH,
  name)`. "a plain member's GET under an invitation of the removed seat
  answers 404": a person seated `removed` at `ORGANIZATION` with
  `MEMBER_BODY` and identity PII at their address; a plain member
  seated by `seedSeat`, token `organizationToken(member, ORGANIZATION)`;
  `racedUnderPause(PAUSED_READ, (inner) => pausedAfterSeatRead(inner,
  name, 'read'), (db) => handleRequest(db, req('GET', ...member PII path,
  memberToken)), () => door.handle(db, await invitationTo(ORGANIZATION,
  address)))`; the invitation answers 201; the GET answers 404 `{ error:
  'Not found: invitations/' + name }`. The same race under Tony's token
  answers 200 with the pending-era body.
- [ ] **Step 3: Run `api-member-pii`.** Expect red: the file does not
  load: `api/member-pii.ts` provides no export
  `unremovableMemberPiiRefusal`.
- [ ] **Step 4: Commit the tests alone** under this task's subject
  (sandbox off). Run `./bin/test postgres`. Expect red: "the paused
  write answered 404 before its pause" (`racedUnderPause`,
  `tests/pg-races.test.ts:1106-1111`), and no other red.
- [ ] **Step 5: Export `visibleHead`, write the two handlers, register
  the route, and add the recipes, the lines, the fresh-id case, and the
  tier counts.**
- [ ] **Step 6: Run `api-member-pii`, `api-membership-profile`,
  `api-documentation-tier`, `api-documentation-answers`,
  `api-documentation-story`.** Expect green.
- [ ] **Step 7: Regenerate** the API documentation and check it.
- [ ] **Step 8: Amend the commit** (`git commit --amend --no-edit`,
  sandbox off), subject "Serve member PII on the organization's door".
  Then `./bin/test validate --syntax`.
- [ ] **Step 9: Run `./bin/test postgres`.** Expect green.

---

### Task 9: Hold the organization under a member PII write

Every member PII write runs one function: the seat's read before any
transaction (E1); one read-write transaction; `tx.holdOrganization`
with the membership id's organization half first in it; the seat's head
read again on the transaction's view, and for a PUT its identity's
kind after it; the judgment on that read; and the gate's pair under the
request's own precondition. The handler declares no latch, forms no
pair, and has no loop (spec "The organization hold").

**Files:**
- Modify: `api/member-pii.ts`: `writeMemberPiiUnderHold`;
  `putMemberPii` and `deleteMemberPiiOnOrganizationNest` call it
- Modify: `api/db.ts:239-244` and `api/organization-hold.ts:9-16`: each
  comment names "a flow write and a member PII write" where it names a
  flow write
- Test: `tests/api-member-pii-hold.test.ts` (new); `tests/pg-races.test.ts`

**Interfaces:**
- Consumes: `callLogBackend` (Task 4); `pausedBeforeTransactions` (Task
  2); `pausedAfterSeatRead` (Task 8), `PAUSED_MEMBER_PII` (Task 9).
- Produces:

  ```ts
  // api/member-pii.ts, module-private
  type MemberPiiWrite = {
      // The membership id, both halves.
      readonly name: string;
      // The seat states that take the write.
      readonly takes: ReadonlySet<InvitationState>;
      // The 409 for a state that does not.
      readonly refusalOf: (state: InvitationState) => string;
      // A PUT reads its identity's kind under the hold.
      readonly judgesKind: boolean;
      // The pair the gate formed, run as it stands.
      readonly pair: MessagePair;
  };
  async function writeMemberPiiUnderHold(
      db: DbAdapter,
      write: MemberPiiWrite,
  ): Promise<void>;
  ```

  In order: `parsedMembershipName(write.name)` or throw 'membership-id
  reached a handler unparsed'; `db.messagePairs.getHeadPair(MEMBERSHIPS_PATH,
  name)`; null is `EntityNotFoundError('invitations', name)` where
  `write.pair.method` is `'PUT'` and a throw 'a live member PII names
  no seat: ' + name where it is `'DELETE'` (the pair's method is the one
  field that tells them), and no transaction opens; `backedWrite(db).backend.transaction('readwrite',
  async (tx) => { … })`, whose body awaits `tx.holdOrganization(organizationId)`,
  then on `backed.clientOn(tx)` the seat's head (null throws 'a seat
  stood before its member PII write and not under the hold: ' + name)
  and, where `judgesKind`, `deriveIdentityKindsOf(view, new
  Set([identityId]))`; then judges `membershipOfHead(head).state`
  against `takes` (an `ApiError(refusalOf(state), HTTP_CONFLICT)`
  throw), then the kind (undefined throws 'no identity document for ' +
  id; `'service'` is `ApiError(SERVICE_SEAT_MEMBER_PII_REFUSAL,
  HTTP_CONFLICT)`); then `runWrite(view, attemptFor([write.pair]),
  [write.pair])`. Nothing else is awaited inside. `putMemberPii` hands
  it `takes: new Set(['accepted'])`, `refusalOf:
  unacceptedMemberPiiRefusal`, `judgesKind: true`; the organization's
  DELETE `new Set(['accepted', 'removed'])`,
  `unremovableMemberPiiRefusal`, `false`. The comment above the
  function says why the profile's PUT takes no hold and this one does:
  a member PII may not land on a pending seat.

- [ ] **Step 1: Write the failing memory tests** in
  `tests/api-member-pii-hold.test.ts`, over `new
  BackedDbAdapter(callLogBackend(new MemoryStorageBackend()).backend,
  async () => {})` seeded as Task 8's world:
  - "each member PII write holds the organization before it reads the
    seat again": for a PUT under `If-Match` and a DELETE on an accepted
    seat: in `calls().slice(mark)`, a `getHeadPair` with args
    `[MEMBERSHIPS_PATH, name]` in a `'read'` scope comes before the
    first `'transaction'` `'begin'`; that transaction's first call after
    `'begin'` is `holdOrganization` with args `[STARK]`; its next is
    `getHeadPair` with `[MEMBERSHIPS_PATH, name]`; its `executeLedger`
    names `['PUT' | 'DELETE', membershipProfilePathOf(name), 'pii']`; no
    other transaction opens.
  - "a PUT whose seat is removed after its first read answers 409": an
    accepted seat with `MEMBER_BODY`; the PUT runs over
    `pausedBeforeTransactions(db, [removeTheSeat])`, where
    `removeTheSeat` lands `removed` with `landMembership`; 409
    `unacceptedMemberPiiRefusal('removed')`; the slot holds one pair;
    the between ran.
  - "a DELETE whose document another removal took in the gap answers by
    its precondition": accepted seat, live document; the between lands
    `landMemberPiiRemoval`; with no `If-Match` the DELETE answers 204
    and the slot holds two pairs; with an `If-Match` naming the gate's
    read it answers 412, and the slot holds two.
  - "a removed seat invited again in the gap refuses the organization's
    DELETE": a removed seat with `MEMBER_BODY`; the between invites its
    person through the mail door; Tony's DELETE answers 409
    `unremovableMemberPiiRefusal('pending')`; the slot's head is the
    pending-era PUT.
- [ ] **Step 2: Write the Postgres pins** in `tests/pg-races.test.ts`,
  beside `:1391` and `:1466`, and `PAUSED_MEMBER_PII` beside
  `PAUSED_READ`:
  - "an invitation under a paused member PII removal lands after it": a
    removed seat with `MEMBER_BODY` and its person's identity PII;
    `racedUnderPause(PAUSED_MEMBER_PII, (inner) =>
    pausedAfterSeatRead(inner, name, 'transaction'), (db) => Tony's
    DELETE on the organization's door, () => the invitation)`;
    `blocked` is true; the DELETE answers 204; the invitation 201; the
    slot's head is the pending-era PUT whose `supersedes` is the
    tombstone; the seat's head is pending.
  - "a member PII removal under a paused invitation is refused": the
    same seat; the invitation runs on `clientNamed(PAUSED_ROSTER)` under
    `pausedAfterTake` (`:631-649`), shaped as 'a flow PUT under a paused
    seat removal is refused or precedes it' (`:1466-1560`); once
    `takeDone`, Tony's DELETE starts on the shared pool;
    `lockWaitersBlockedBy(probe, PAUSED_ROSTER)` is non-empty; release;
    the invitation 201; the DELETE 409
    `unremovableMemberPiiRefusal('pending')`; the slot holds no
    tombstone and its head is the pending-era PUT. This is also the pin
    that the read under the hold is the one judged (E1).
  - "a seat removal under a paused member PII PUT lands after it": an
    accepted seat with `MEMBER_BODY`; the paused write is Tony's PUT of
    `{ ...MEMBER_BODY, phone: '+1 555 0199' }` under `If-Match`; the
    racing write removes the seat; `blocked` is true; the PUT 200; the
    removal 200; the PUT's pair's `response_at` precedes the removal's;
    Tony's GET afterwards serves the PUT's body.
- [ ] **Step 3: Run `api-member-pii-hold`.** Expect red: the
  hold-order pin finds no `holdOrganization` call and no read-write
  transaction. That pin is the one whose red is named; a gap pin whose
  between already lands before the read transaction Task 5's PUT opens
  may be green here, a guard of the judgment under the hold.
- [ ] **Step 4: Commit the tests alone** under this task's subject
  (sandbox off). Run `./bin/test postgres`. Expect red: each paused
  write answers before its pause, since it opens no read-write
  transaction; and the refused removal lands its tombstone.
- [ ] **Step 5: Write `writeMemberPiiUnderHold`** and the comments.
- [ ] **Step 6: Run `api-member-pii-hold`, `api-member-pii`,
  `mock-data-pairs`, `ledger-seed`.** Expect green: the seeds land
  through the hold, inside the rehearsal's one transaction
  (`api/ledger-seed.ts:190-204`), as a seeded flow's write does.
- [ ] **Step 7: Amend the commit** (`git commit --amend --no-edit`,
  sandbox off), subject "Hold the organization under a member PII
  write". Then `./bin/test validate --syntax`.
- [ ] **Step 8: Run `./bin/test postgres`.** Expect green.

---

### Task 10: Open the person's door to their member PII

`identities/:id/invitations/:membership-id/pii`: the person reads their
own in every seat state (J1), replaces it on an accepted seat, and
removes it in every state but pending (4a, C1). The door is
fence-exempt, so a person with no seat anywhere is served. This task
lands the refusal of every other caller with the door (G1): no commit
serves the door without it. Every actor who is not the path's identity
is answered 403 on GET, PUT, and DELETE, before anything of the person
is read: after the 401, the 400 of an id that does not parse, the role
policy, and the name gate; before `membershipOf`, the body's parse,
the 428, the DELETE table, pair forming, and the handlers. The
handlers hold no `requireSelf` (`api/invitations-domain.ts:176-184`):
the refusal is the gate's alone.

**Files:**
- Modify: `api/message-pair.ts`: `IDENTITY_MEMBER_PII_ROUTE_PATTERN`
  and `MEMBER_PII_ROUTE_PATTERNS`, after Task 5's constant;
  `storedPathAndNameOf`'s member PII branch tests the set; the wiring
  set gains the pattern
- Modify: `api/routes.ts`: the write spec, the same as the
  organization's door's; the route after `identities/:id/invitations/:membership-id/inviter`
  (`:4188-4194`), with the comment "The person's own door to a seat's
  member PII, whatever organization their token names, and with no seat
  at all."
- Modify: `api/member-pii.ts`: the GET and the person's DELETE
- Modify: `api/api.ts:650-688`: the fence's exempt list gains
  `IDENTITY_MEMBER_PII_ROUTE_PATTERN`, every verb
- Modify: `api/api.ts`: `PATH_IDENTITY_ONLY_ROUTES` after
  `SELF_ONLY_TOKEN_ROUTES` (`:437-441`); the refusal first inside the
  identity fence's `pathIdentity !== actor` branch (`:840-843`), before
  `membershipOf` (`:844-848`)
- Modify: `api/authorization.ts` `MEMBER_VERBS`, after
  `'/identities/:id/invitations'` (`:170`):
  `'/identities/:id/invitations/:membership-id/pii': ['GET', 'PUT',
  'DELETE']`, under "The person's door to their member PII. Self-only
  is the identity fence's (api/api.ts); this row admits the verbs, which
  the invitations row above does not, a DELETE among them."
- Modify: `web-app/app/api-documentation-story.ts` `WRITE_RECIPES`:
  `['PUT ' + IDENTITY_MEMBER_PII_ROUTE_PATTERN, ownMemberPiiPut]`,
  `['DELETE ' + IDENTITY_MEMBER_PII_ROUTE_PATTERN,
  seededDocumentDelete]`
- Modify: `web-app/app/api-documentation-answers.ts`: the person's door
  joins Task 8's 404 and PUT 409 lines; its DELETE 409: 'The seat is
  pending: its member PII stays as the invitation wrote it until the
  invitation is answered.' And `forbiddenOf` (`:650`), inside the
  `IDENTITIES` branch before the `:membership-id` branch (`:676`), with
  no `seatedElsewhereOf` suffix:

  ```ts
  if (facts.pattern === IDENTITY_MEMBER_PII_ROUTE_PATTERN) {
      return provokedBy(HTTP_FORBIDDEN, 'The path names an'
          + ' identity other than yours: this door answers its'
          + ' own person alone. An organization admin reads and'
          + ' writes a member\'s member PII on the organization\'s'
          + ' door.');
  }
  ```

  Without it the door falls into the invitation's sentence ("only the
  invitee reads or answers an invitation"), and its PUT and DELETE gain
  `seatedElsewhereOf`'s "An organization admin is refused too when…",
  which G1 makes false.
- Modify: `tests/api-documentation-answers.test.ts`:
  `SEAT_DOCUMENT_PATTERNS` gains the pattern
- Modify: `tests/write-response-spec-shape.test.ts` `DUMMY_BODIES`: the
  pattern, as Task 5's
- Modify: `tests/api-documentation-tier.test.ts:44`: `{ member: 142,
  admin: 35, none: 5 }`
- Test: `tests/api-member-pii-own.test.ts` (new);
  `tests/api-member-pii-gate.test.ts` (new);
  `tests/api-member-pii-hold.test.ts`; `tests/pg-races.test.ts`

**Interfaces:**
- Consumes: `writeMemberPiiUnderHold`, `MemberPiiWrite` (Task 9);
  `putMemberPii`, `MEMBER_PII_TABLE`, `unacceptedMemberPiiRefusal`
  (Task 5); `callLogBackend` (Task 4); `pausedBeforeTransactions`
  (Task 2); `pausedAfterSeatRead` (Task 8), `PAUSED_MEMBER_PII` (Task 9).
- Produces:

  ```ts
  // api/api.ts, module-private
  // Routes the identity fence refuses to every caller but the
  // path's identity, on every verb, before it reads anything of
  // that identity: one status and one body for every caller it
  // refuses. An organization admin's door to a member's member
  // PII is the organization's.
  const PATH_IDENTITY_ONLY_ROUTES: ReadonlySet<string> = new Set([
      IDENTITY_MEMBER_PII_ROUTE_PATTERN,
  ]);
  ```

  Inside the branch, first, in the shape of the refusal beside it
  (`api/api.ts:850-859`):

  ```ts
  if (PATH_IDENTITY_ONLY_ROUTES.has(routePattern)) {
      return Response.json(
          {
              error: 'forbidden: ' + method + ' ' + pathname
                  + ' answers its own identity alone',
          },
          { status: HTTP_FORBIDDEN },
      );
  }
  ```

  (`routePattern`, `api/api.ts:807`.)

  ```ts
  // api/message-pair.ts
  export const IDENTITY_MEMBER_PII_ROUTE_PATTERN =
      'identities/:id/invitations/:membership-id/pii';
  export const MEMBER_PII_ROUTE_PATTERNS: ReadonlySet<string> =
      new Set([
          ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
          IDENTITY_MEMBER_PII_ROUTE_PATTERN,
      ]);

  // api/member-pii.ts
  export const selectMemberPiiOnIdentityNest: SelectHandler;
  export const deleteMemberPiiOnIdentityNest: DeleteHandler;
  export const PENDING_MEMBER_PII_REFUSAL: string;

  // web-app/app/api-documentation-story.ts, module-private
  // The story member's own member PII, replaced on their door.
  async function ownMemberPiiPut(
      scene: WriteScene,
  ): Promise<PlannedWrite | Unfilled>;
  ```

  The GET reads the document's head and nothing of the seat: null is
  `EntityNotFoundError(MEMBER_PII_TABLE, name)`; else
  `wholeHeadSelection(head, 'stateless', MEMBER_PII_TABLE, name)`; no
  judgment (J1). The DELETE: `writeMemberPiiUnderHold` with `takes: new
  Set(['accepted', 'declined', 'revoked', 'removed'])`, `refusalOf: ()
  => PENDING_MEMBER_PII_REFUSAL`, `judgesKind: false`. The PUT route
  uses `putMemberPii`. `ownMemberPiiPut` is `seededDocumentPut` with
  the body `seededBodyAt(ORGANIZATION_MEMBER_PII_ROUTE_PATTERN,
  [organization half, membership id])` and the latch read at the
  door's own path.

- [ ] **Step 1: Write the failing tests** in
  `tests/api-member-pii-own.test.ts`. The world: Stark, Wayne, and a
  third organization `ELSEWHERE`; `PERSON`, seated at Stark in the
  state under test and, for the "seated elsewhere" case, accepted at
  `ELSEWHERE`. Three tokens for the person: `organizationToken(PERSON,
  STARK)` where the Stark seat is accepted, `organizationToken(PERSON,
  ELSEWHERE)`, and `reachableToken(PERSON, [])`. `own(name) =
  '/identities/' + PERSON + '/invitations/' + name + '/pii'`.
  - "the person reads their own in every seat state, seated anywhere or
    nowhere" (J1): for each row of the Own GET table (pending,
    pending-era: 200; declined and revoked, pending-era: 200; declined
    and revoked, removed: 410; accepted and removed, a member's: 200;
    accepted and removed, removed: 410; never written: 404), the
    answer is the same status and body under each of the person's
    tokens that the seat state leaves them; each 200 serves the four
    keys exactly.
  - "the person's PUT lands on an accepted seat alone": 200 under
    `If-Match`; 409 `unacceptedMemberPiiRefusal(state)` on each other
    state, nothing stored.
  - "an organization admin's PUT over a member's own removal lands, and
    the member may remove again" (C2): accepted seat with
    `MEMBER_BODY`; the person's DELETE 204; Tony's PUT on the
    organization's door under `If-None-Match: *` 201; the person's
    DELETE 204 again; the slot's four pairs' `requester_identity_id`
    read `SYSTEM_MEMBER_ID` (the fixture), `PERSON`, `TONY`, `PERSON`.
  - "the person's DELETE lands in every state but pending": 204 on
    accepted, declined, revoked, and removed; 409
    `PENDING_MEMBER_PII_REFUSAL` on pending, nothing stored.
  - "a former member with no seat anywhere reads and removes their own,
    and replaces nothing" (C1): the only seat removed, token
    `reachableToken(PERSON, [])`: GET 200, PUT 409
    `unacceptedMemberPiiRefusal('removed')`, DELETE 204.
  - "a PUT naming an organization with no document is 404 and opens no
    transaction" (E1): on `callLogBackend`, `membershipNameOf(
    generateIdentifier(), PERSON)` under `If-None-Match: *`: 404 `{
    error: 'Not found: invitations/' + name }`; no `'transaction'`
    `'begin'` after the mark; nothing stored.
  - "an id whose identity half is not the path's is 404 for anyone":
    `own(membershipNameOf(STARK, SARAH))` as `PERSON`: 404, the name
    gate's body.
  - "a revoked seat whose person is invited in the gap refuses their
    DELETE": revoked seat holding `PENDING_ERA`; the DELETE runs over
    `pausedBeforeTransactions(db, [invite])`; 409
    `PENDING_MEMBER_PII_REFUSAL`; no tombstone.
  - "the person's PUT with an empty name is 400 on their door": over a
    live document, over a removed one, and on an empty slot, each 400
    `PERSON_NAME_REFUSED`; each stores nothing.
  - "the person's door answers 401 with no bearer and 400 for an id
    that does not parse": a GET with no `Authorization`, 401; a GET of
    `own('not-a-membership-id')`, 400; each body the gate's literal as
    `tests/api-membership-profile.test.ts` pins it for the profile.
- [ ] **Step 2: Write the hold's pin for this door** in
  `tests/api-member-pii-hold.test.ts`: "each member PII write on the
  person's door holds the organization before it reads the seat again":
  Task 9's five assertions, for the person's PUT under `If-Match` and
  their DELETE on their accepted Stark seat, with a token naming
  `WAYNE`, where the hold file seats `PERSON` accepted too: the hold's
  argument is `[STARK]`, the seat's organization, never the token's.
- [ ] **Step 3: Write the gate's tests** in
  `tests/api-member-pii-gate.test.ts`. `PERSON` accepted at Stark and
  at Wayne, a live member PII at Stark; callers: Sarah (plain member,
  Stark), a plain member of Wayne, Tony at Stark, Tony at Wayne, a
  member of a third organization, and `reachableToken(OUTSIDER, [])`.
  - "every caller but the person is answered one 403 on the person's
    door": for each verb, `wholeAnswerOf` of each caller's request is
    equal, status 403, body `{ error: 'forbidden: ' + method + ' ' +
    path + ' answers its own identity alone' }`.
  - "the person's door answers that 403 before the precondition and
    the body": as Tony and as Sarah, a PUT with no precondition, a PUT
    with `If-Match: nonsense`, and a PUT whose body is `{ name: '' }`
    each answer that 403, never 428 or 400.
  - "a co-member's DELETE on the person's door reads nothing of the
    person's": the id at Wayne; for the document live, removed, and
    never written, with `If-Match` and without, as Sarah, a Wayne plain
    member, and Tony (whether or not `PERSON` holds an accepted seat
    elsewhere): each answer is that 403; on `callLogBackend`, no call
    after the mark holds `PERSON` in its args
    (`!JSON.stringify(calls().slice(mark)).includes(PERSON)`); the
    owner's pairs are unchanged.
- [ ] **Step 4: Write the documentation's pin** in
  `tests/api-documentation-answers.test.ts`: "the person's door's 403
  names the person alone": for GET, PUT, and DELETE on
  `IDENTITY_MEMBER_PII_ROUTE_PATTERN`, the 403 line equals `'The path
  names an identity other than yours: this door answers its own person
  alone. An organization admin reads and writes a member\'s member PII
  on the organization\'s door.'`
- [ ] **Step 5: Write the Postgres pins** in `tests/pg-races.test.ts`,
  in the shape of Task 9's first: "an invitation under the person's
  paused removal of a declined seat's member PII lands after it", the
  same from a revoked seat, and from a removed seat on the person's
  door; each: the DELETE 204, the invitation 201, the slot's head the
  pending-era PUT in order on the tombstone, the seat pending.
- [ ] **Step 6: Run `api-member-pii-own`, `api-member-pii-gate`,
  `api-member-pii-hold`, and `api-documentation-answers`.** Expect red:
  each file that imports one of the new names does not load:
  `api/member-pii.ts` provides no export `PENDING_MEMBER_PII_REFUSAL`,
  and `api/message-pair.ts` provides no export
  `IDENTITY_MEMBER_PII_ROUTE_PATTERN` (which takes down all of
  `api-documentation-answers`).
- [ ] **Step 7: Commit the tests alone** under this task's subject
  (sandbox off). Run `./bin/test postgres`. Expect red: each paused
  write answered 404 before its pause (`racedUnderPause`,
  `tests/pg-races.test.ts:1106-1111`).
- [ ] **Step 8: Add the pattern, the set, the route, the handlers, the
  exemption, the policy row, the recipe, the lines, and the counts.**
  Not `PATH_IDENTITY_ONLY_ROUTES` yet.
- [ ] **Step 9: Run `api-member-pii-gate`.** Expect red: Tony's GET is
  200, a co-member's DELETE of a document never written is 404 and of
  a removed one 204, and the seatless caller's body names "an identity
  outside this organization". This red is the refusal's own; nothing
  is committed in this state.
- [ ] **Step 10: Add `PATH_IDENTITY_ONLY_ROUTES`, the refusal, and the
  `forbiddenOf` branch.**
- [ ] **Step 11: Run `api-member-pii-own`, `api-member-pii-gate`,
  `api-member-pii`, `api-member-pii-hold`, `api-identity-fence`,
  `api-pii-tombstone`, `api-invitation-nests`,
  `api-documentation-tier`, `api-documentation-answers`,
  `api-documentation-story`, `write-response-spec-shape`.** Expect
  green.
- [ ] **Step 12: Regenerate** the API documentation and check it.
- [ ] **Step 13: Amend the commit** (`git commit --amend --no-edit`,
  sandbox off), subject "Open the person's door to their member PII".
  Then `./bin/test validate --syntax`.
- [ ] **Step 14: Run `./bin/test postgres`.** Expect green.

---

### Task 11: Ring the seat on each member PII write

F1. For the two member PII patterns `writeEventFor` answers
`membershipEventFor` of the membership id's two halves and the actor,
and does not read the organization it is handed. Every other pattern
answers as it stands, the profile's included.

**Files:**
- Modify: `api/write-events.ts:15-34`
- Test: `tests/operation-bell.test.ts`

**Interfaces:**
- Consumes: `MEMBER_PII_ROUTE_PATTERNS` (Task 10);
  `parsedMembershipName`.
- Produces: `writeEventFor`'s first lines:

  ```ts
  if (MEMBER_PII_ROUTE_PATTERNS.has(routePattern)) {
      const name = params[1];
      const seat = name === undefined
          ? undefined : parsedMembershipName(name);
      if (seat === undefined) {
          throw new Error(
              'membership-id reached writeEventFor unparsed',
          );
      }
      return membershipEventFor(
          seat.organizationId, seat.identityId, actor,
      );
  }
  ```

  Its comment gains: "A member PII write rings its seat, as its
  membership's writes do: the seat's organization, the seat's identity,
  and the actor, from either door." `params` is read by index, not
  through `param` (`api/document-family.ts:61`), which takes a mutable
  `string[]` where `writeEventFor` holds a `readonly` one; no `?? ''`
  stands in for an absent id.

- [ ] **Step 1: Write the failing tests** in `tests/operation-bell.test.ts`:
  - beside 'writeEventFor names the route identity and the actor'
    (`:481`): "writeEventFor names the seat for each member PII
    pattern": for each pattern and each handed organization (`STARK`,
    `WAYNE`, `undefined`), `writeEventFor(pattern, [X,
    membershipNameOf(STARK, MEMBER)], organization, ADMIN)` equals `{
    kind: 'scoped', organizationIds: [STARK], identityIds: [MEMBER,
    ADMIN] }`; and `writeEventFor(PROFILE_ROUTE_PATTERN, [STARK,
    membershipNameOf(STARK, MEMBER)], STARK, ADMIN)` equals `{ kind:
    'scoped', organizationIds: [STARK], identityIds: [ADMIN] }`.
  - over `recordedWorld()` (`:85-97`): "a member PII write on the
    organization's door rings the seat's identity": Tony's PUT under
    `If-Match`, then his DELETE, on Sarah's Stark seat; each step's
    `rungOf` is `[scoped([STARK], [MEMBER, ADMIN])]`.
  - "a member PII write on the person's door rings the seat's
    organization": Tony's own PUT and DELETE on his Stark seat with a
    token naming `ORGANIZATION_TWO`: `[scoped([STARK], [ADMIN])]`; and
    Sarah's with `reachableToken(MEMBER, [])`: `[scoped([STARK],
    [MEMBER])]`.
- [ ] **Step 2: Run `operation-bell`.** Expect red: the organization's
  door rings `[STARK], [ADMIN]`; the person's door rings the token's
  organization.
- [ ] **Step 3: Add the branch.**
- [ ] **Step 4: Run `operation-bell`, `api-member-pii`,
  `api-member-pii-own`.** Expect green.
- [ ] **Step 5: Commit**, subject "Ring the seat on each member PII
  write". Then `./bin/test validate --syntax`.
- [ ] **Step 6: Run `./bin/test postgres` on this commit.** Expect
  green; a red is a test that pins what a statement rings: state the
  new ring, amend.

---

### Task 12: Hide a removed member PII from fa_api

The fence gains a third erasable case, `name = 'pii' AND left(path, 13)
= '/invitations/'`, in the view and the policy, and the memory twin
gains it.

**Files:**
- Modify: `api/schema-postgres.ts:382-387` (the view) and `:432-445`
  (the policy)
- Modify: `api/backend-buffer-tx.ts:82-114`: the comment names three
  cases; `isErased` gains `|| (name === PII_DOCUMENT_NAME &&
  path.startsWith(INVITATIONS_PREFIX))`
- Check: `SCHEMA.svg` (`./bin/generate-schema-svg --check`). Expect
  no diff: the drawing's fence words come from `POLICY_CAPTION` by
  policy name (`web-app/app/schema-svg.ts:541-545`), "hides a pii or
  profile pair older than its DELETE", already true of a member PII
- Test: `tests/ledger-fence-memory.test.ts`, after the profile's cases
  (`:487-673`); `tests/pg-fence.test.ts`, after the profile's
  (`:2344-2510`)

**Interfaces:** none new.

- [ ] **Step 1: Write the failing tests**, the same three in each file,
  over an accepted seat whose member PII is written by the organization's
  door:
  - "member PII: api sees the DELETE and the PUT after it": PUT, DELETE,
    PUT under `If-None-Match: *`; `fa_api` (the memory adapter's reads;
    on Postgres the api login) reads the DELETE and the last PUT and not
    the first; the owner reads all three.
  - "member PII: an If-Match naming a hidden member PII answers 412":
    after the removal and the second PUT, a PUT naming the first PUT's
    tag is 412 and stores nothing.
  - "member PII: the profile and the transitions at its path stay": a
    profile and the seat's transitions at the same path stay visible
    after the member PII's removal.
- [ ] **Step 2: Run `ledger-fence-memory`.** Expect red: the first PUT
  is visible.
- [ ] **Step 3: Commit the tests alone** under this task's subject
  (sandbox off). Run `./bin/test postgres`. Expect red: `pg-fence`'s
  three find the api login reads the first PUT.
- [ ] **Step 4: Add the case to the view, the policy, and the twin.**
  Run `./bin/generate-schema-svg --check`; expect exit 0.
- [ ] **Step 5: Run `ledger-fence-memory` and `schema-svg-visibility`.**
  Expect green.
- [ ] **Step 6: Amend the commit** (`git commit --amend --no-edit`,
  sandbox off), subject "Hide a removed member PII from fa_api". Then
  `./bin/test validate --syntax`.
- [ ] **Step 7: Run `./bin/test postgres`.** Expect green.

---

### Task 13: Let a seatless person read their own PII

A first-time invitee's `GET identities/<self>/pii` is 403 `forbidden:
identity has no organization`: the route is not fence-exempt. GET on
`identities/:id/pii` joins the exempt list, and GET alone. With no seat
the identity fence admits the caller's own identity only. PUT and DELETE
by a seatless person stay 403 (`tests/api-pii-tombstone.test.ts:395`).

**Files:**
- Modify: `api/api.ts:682-688`: the exempt list gains `!(method ===
  'GET' && fencePattern === 'identities/:id/pii')`, and its comment
  (`:640-649`) gains "A seatless person reads their own PII, for the
  accept form's fill; its writes stay fenced."
- Test: `tests/api-pii-tombstone.test.ts`, beside `:395`

**Interfaces:** none new.

- [ ] **Step 1: Write the failing test.** "a seatless person reads
  their own PII and no one else's": with `reachableToken(PERSON, [])`
  and identity PII landed for `PERSON`: their GET is 200 with the four
  keys; their GET of Sarah's is 403 `forbidden: GET
  /identities/<SARAH>/pii names an identity outside this organization`;
  their PUT of their own is 403 `forbidden: identity has no
  organization`.
- [ ] **Step 2: Run `api-pii-tombstone`.** Expect red: the GET is 403.
- [ ] **Step 3: Add the exemption.**
- [ ] **Step 4: Run `api-pii-tombstone`, `api-identities`,
  `api-identity-fence`.** Expect green.
- [ ] **Step 5: Commit**, subject "Let a seatless person read their own
  PII". Then `./bin/test validate --syntax`.

---

### Task 14: Accept an invitation with its member PII

The accept stays `PUT identities/:id/invitations/:membership-id`; its
body gains `pii`, required exactly when the invitee's request names
`accepted`, refused on every other membership request. One statement
lands the received pair, the membership in order on the head the
`If-Match` names, and the member's document in order on the pending-era
head.

**Files:**
- Modify: `api/validators.ts`: `MembershipRequestBody` (`:1892-1896`)
  and `validateMembershipRequest` (`:1902-1927`)
- Modify: `api/invitations-domain.ts`: `landMembership` (`:371-404`)
  takes the later siblings; `putMembership` (`:1788-1893`) passes its
  actor kind to the validator and lands the member PII sibling on an
  accept
- Modify: `client/invitations.ts:328-359`
- Modify: `web-app/invitations/index.ts:130-144`
- Modify: `web-app/app/api-documentation-story.ts`
  `invitationAcceptance` (`:1730-1757`): its body carries `pii:
  seededBodyAt(ORGANIZATION_MEMBER_PII_ROUTE_PATTERN, [STARK_ORGANIZATION,
  name])`
- Modify: `tests/membership-fixtures.ts`: `ACCEPT_PII` and
  `acceptBodyOf`
- Modify, the flips: every invitee accept on the identity nest sends
  `pii` (spec "Tests that flip"). A path is often composed (`nest +
  '/invitations/' + name`, `tests/api-identity-default-organization.test.ts:438`),
  so the search is on the body, not the path:

  ```bash
  grep -lE "state: *'accepted'|membershipStateBody\('accepted'\)|postInvitationAcceptance" \
      tests/*.test.ts tests/tz/*.test.ts tests/browser/*.test.ts tests/*.ts \
      | xargs grep -lE "invitations/|postInvitationAcceptance|/identities/"
  ```

  At this plan's commit it lists: `tests/adapters-invitations.test.ts`,
  `tests/adapters-members-union.test.ts`, `tests/adapters-members.test.ts`,
  `tests/adapters-shared-recovery.test.ts` (`:627`),
  `tests/api-identity-default-organization.test.ts` (`:490-500`),
  `tests/api-identity-fence.test.ts`,
  `tests/api-invitation-address.test.ts` (`:801`),
  `tests/api-invitation-document.test.ts`,
  `tests/api-invitation-expiry.test.ts`,
  `tests/api-invitation-names.test.ts`,
  `tests/api-invitation-nests.test.ts`,
  `tests/api-invitations-fence.test.ts`,
  `tests/api-membership-profile-roster.test.ts`,
  `tests/api-memberships-query.test.ts`, `tests/api-memberships.test.ts`,
  `tests/api-organization-member-seat.test.ts`,
  `tests/api-organization-memberships.test.ts`,
  `tests/api-sign-up.test.ts`,
  `tests/derive-invitation-lifecycle-for.test.ts`,
  `tests/derive-invitation-op-state.test.ts`,
  `tests/derive-states-union.test.ts`, `tests/drift-identities.test.ts`,
  `tests/drift-roster.test.ts` (`acceptAs`, `:495-506`),
  `tests/drift-states.test.ts` (`:1149-1156`),
  `tests/identity-invitation-absent-organization.test.ts`,
  `tests/invitation-surfaces.test.ts`, `tests/member-fixtures.ts`,
  `tests/memberships.test.ts`,
  `tests/mock-data-unaffiliated-identity.test.ts`,
  `tests/pin-invitation-write-path-parity.test.ts` (`:107-117`),
  `tests/presenter-invitation-list.test.ts`, and
  `tests/write-budget.test.ts`. It is a superset: a hit may be an
  organization admin's restore (`{ state: 'accepted' }` on the
  organization nest), which sends no `pii`, or a stored row's body. No
  `tests/pg-*.test.ts` file sends an accept (the one hit,
  `tests/pg-explain.test.ts:222`, is a stored row). The whole memory
  suite (Step 5) is the net under the list.
- Test: `tests/api-invitation-accept-pii.test.ts` (new)

**Interfaces:**
- Consumes: `validateMemberPiiWrite`, `MemberPiiBody` (Task 3);
  `MembershipActor` (`shared/membership-refusal.ts:5`).
- Produces:

  ```ts
  // api/validators.ts
  export interface MembershipRequestBody {
      readonly state: InvitationState;
      readonly type?: MembershipType;
      readonly at: string;
      readonly pii?: MemberPiiBody;
  }
  export const ACCEPT_WITHOUT_PII: string;
  export const PII_BESIDE_ANOTHER_REQUEST: string;
  export const PII_NOT_AN_OBJECT: string;
  export function validateMembershipRequest(
      body: Record<string, unknown>,
      actor: MembershipActor,
  ): MembershipRequestBody;

  // api/invitations-domain.ts: landMembership gains, after
  // `condition`, `later: readonly StateSibling[]`; its
  // siblings are [parent, ...later]. The stale path passes [].

  // client/invitations.ts
  export async function postInvitationAcceptance(
      ctx: RequestContext,
      invitation: InvitationView,
      pii: MemberPiiBody,
  ): Promise<void>;

  // tests/membership-fixtures.ts
  export const ACCEPT_PII: MemberPiiBody;
  // { name: 'Accepted Member', email: '', phone: '', bio: '' }
  export function acceptBodyOf(
      at: string,
  ): Record<string, unknown>;
  // { state: 'accepted', at, pii: ACCEPT_PII }

  // web-app/invitations/index.ts, module-private
  // The accept's fill: the person's own identity PII, or four
  // empty keys where they hold none.
  async function acceptFillOf(
      ctx: RequestContext,
  ): Promise<MemberPiiBody>;
  ```

  `acceptFillOf` reads `getMemberPii(ctx, ctx.identity.id, 'held')`
  (`client/identities.ts:141-168`; `ctx.identity.id`,
  `client/request-context.ts:142`): `deleted` answers `{ name: '',
  email: '', phone: '', bio: '' }`; else its four keys and nothing else
  of it (not `message`). Task 14 sends its answer at once; Task 15
  fills the form with it.

  The validator: `assertOnlyKeys(body, MEMBERSHIP_REQUEST_KEYS,
  'MembershipRequest', ['type', 'pii'])`, then `state`, `type`, `at` as
  today; then, with `accepts = actor === 'invitee' && state ===
  'accepted'`: `accepts && !('pii' in body)` throws
  `ACCEPT_WITHOUT_PII`; `!accepts && 'pii' in body` throws
  `PII_BESIDE_ANOTHER_REQUEST`; a `pii` that is not a plain object throws
  `PII_NOT_AN_OBJECT`; else `pii: validateMemberPiiWrite(pii)`. All run
  before any read. In `putMembership`, after `refuseLastAdmin` and
  before `landMembership` (`:1881-1891`), where `request.pii` is
  defined: read `getHeadPair(membershipProfilePathOf(name),
  PII_DOCUMENT_NAME)`; null or a `DELETE` head throws 'a pending seat
  holds no live member PII: ' + name (no genesis branch); the sibling
  is `{ method: 'PUT', path, name: PII_DOCUMENT_NAME, state: {
  ...request.pii }, condition: { kind: 'in-order', head: head.id } }`.
  The client sends `{ state: 'accepted', at: nowUtc(), pii }`. The page,
  for this task, sends at once what `acceptFillOf` answers (Task 15 puts
  the form in between). The new test file copies `landedBy` and
  `requestIdOf` from `tests/api-invitation-address.test.ts:305-321`.

- [ ] **Step 1: Write the failing tests** in
  `tests/api-invitation-accept-pii.test.ts`, over a pending seat an
  invitation landed (so its slot holds the pending-era document):
  - "an accept lands the seat and the member PII in one statement": the
    invitee's PUT of `acceptBodyOf(at)` under the head's `If-Match`:
    200; `landedBy(db, response)` holds the received pair, the
    membership `accepted`, and the member PII whose body equals
    `ACCEPT_PII` and whose `supersedes` is the pending-era pair; all
    share one `operation_id`.
  - "a stale accept lands neither": a stale `If-Match`: 412; the seat
    pending and the slot's head the pending-era PUT.
  - "an accept with no pii is 400 and stores nothing": `{ state:
    'accepted', at }`: 400 `ACCEPT_WITHOUT_PII`.
  - "pii rides an invitee's accept alone": a decline with `pii`, and an
    organization admin's revocation and removal each with `pii`: 400
    `PII_BESIDE_ANOTHER_REQUEST`; `pii: 'Ada'` 400 `PII_NOT_AN_OBJECT`.
  - "an accept with an empty name is 400 and stores nothing": `pii: {
    ...ACCEPT_PII, name: '' }`: 400 `PERSON_NAME_REFUSED`; refused
    phone, bio, and address the same, with their words.
  - "an accept on a pending seat with no live member PII throws": a
    pending seat landed by `landMembership` with an empty slot, and one
    whose slot `landMemberPiiRemoval` ended: the PUT rejects with 'a
    pending seat holds no live member PII: ' + name (through
    `handleRequest`, a 500), and stores nothing.
  - "accepting overrides the identity PII's name in the seat's
    document": an invitee with identity PII 'Riley Okafor' accepts with
    `{ ...ACCEPT_PII, name: 'Riley O.' }`; Tony's GET on the
    organization's door serves `name: 'Riley O.'`; the identity PII
    still reads 'Riley Okafor'.
- [ ] **Step 2: Flip** `tests/api-invitation-address.test.ts:740` 'that
  link with a name, then sign-in, then Accept, makes a member the roster
  names': its accept (`:801`) sends `acceptBodyOf(acceptedAt)`. Then
  each candidate file: every PUT on the identity nest whose body names
  `accepted`, whoever sends it, sends `pii` (`acceptBodyOf` or
  `ACCEPT_PII`); the validator runs before `requireInvitee`
  (`api/invitations-domain.ts:1800`, then `:1810`), so a test that pins
  another caller's accept as 403 sends `pii` too, or it answers 400.
  Each call of `postInvitationAcceptance` passes `ACCEPT_PII`. Where the
  pending seat was landed by a fixture (`landMembership`,
  `tests/membership-fixtures.ts:33-110`) and not by an invitation, land
  its pending-era document first (`landMemberPii(db, organization,
  identity, { name: '', email, phone: '', bio: '' })`). The accept's
  throw on an empty slot is right: add no genesis branch.
- [ ] **Step 3: Run `api-invitation-accept-pii`.** Expect red: the
  file does not load: `tests/membership-fixtures.ts` provides no export
  `ACCEPT_PII` or `acceptBodyOf`, and `api/validators.ts` provides no
  export `ACCEPT_WITHOUT_PII`, `PII_BESIDE_ANOTHER_REQUEST`, or
  `PII_NOT_AN_OBJECT`.
- [ ] **Step 4: Write the validator, the statement, the client verb,
  the page's interim send, the recipe, and the fixtures.**
- [ ] **Step 5: Run `api-invitation-accept-pii`. Then run the edit
  loop's command over `tests/*.test.ts` in place of one file** (and
  over `tests/tz/*.test.ts` with `TZ=Pacific/Honolulu`). Expect green.
  A red that is an accept on the identity nest is this task's: fix it
  by the rule in Step 2. Any other red is reported, not fixed here.
- [ ] **Step 6: Regenerate** the API documentation and check it.
- [ ] **Step 7: Commit**, subject "Accept an invitation with its member
  PII". Then `./bin/test validate --syntax`.
- [ ] **Step 8: Run `./bin/test postgres` on this commit.** Expect
  green; a red is a test that counts this statement's rows: state the
  new count, amend.

---

### Task 15: Ask the invitee for their details at accept

Accept opens a form in the invitation's card (spec "The page"). Fields
Name (required), Email, Phone, Bio; a line says who reads them. The
fill is the person's own identity PII, read when the form opens.
"Accept invitation" sends the PUT with what the form holds; Cancel
sends nothing.

**Files:**
- Modify: `web-app/app/presenters/invitation-list.ts`: the types and
  `acceptFieldOf`; `buildAcceptForm`; `buildInviteeRow` (`:82-111`)
  draws the form in place of Accept and Decline for the open row;
  `InvitationListPresenter` (`:312-329`) takes the open form
- Modify: `web-app/app/presenters/index.ts:65-72`: the new exports
- Modify: `web-app/invitations/index.ts`: the open form's state, its
  input, submit, and cancel handling, and the expiry check at open and
  at send
- Modify: `tests/browser/invitations.test.ts:87`,
  `tests/browser/invite-address.test.ts:321`: after `ACCEPT`, click
  `[data-invitation-action="send-accept"]`
- Test: `tests/presenter-invitation-list.test.ts`;
  `tests/browser/invitation-accept-form.test.ts` (new)

**Interfaces:**
- Consumes: `ADDRESS_MALFORMED` (Task 1); `PERSON_NAME_REFUSED`,
  `PHONE_REFUSED`, `BIO_REFUSED`; `postInvitationAcceptance(ctx,
  invitation, pii)` and `acceptFillOf` (Task 14).
- Produces:

  ```ts
  export type AcceptField = 'name' | 'email' | 'phone' | 'bio';
  // The accept form open on one invitation's card: what it
  // holds, and the server's or the page's words under a field.
  export type AcceptForm = {
      readonly id: Id;
      readonly fields: MemberPiiBody;
      readonly refusals: Readonly<Partial<Record<AcceptField, string>>>;
  };
  // The field a refusal's words name, or undefined.
  export function acceptFieldOf(error: string): AcceptField | undefined;
  export class InvitationListPresenter {
      constructor(
          rows: readonly InviteeRow[],
          form: AcceptForm | undefined,
      );
  }
  ```

  The markup, inside the row's `data-invitation-id` element, whose
  class is `list-detail-row flex flex-col gap-3` while open, below its
  header line (`flex items-center gap-4 w-full`):
  `<form data-accept-form novalidate class="flex flex-col gap-3">`; a
  `<p class="text-sm text-muted">` reading "The members of
  <organization name> read these details." ("this organization" where
  the name is absent); per field a `<label class="label mb-2 block"
  for="accept-<field>">`, an `<input class="input">` (`type="text"`,
  `"email"`, `"tel"`; Bio a `<textarea class="textarea">`) with
  `id="accept-<field>"`, `data-accept-field="<field>"`, the held value,
  `aria-describedby="accept-<field>-error"`, and, where refused,
  `input-error` and `aria-invalid="true"`; a `<p class="text-sm
  text-error mt-1" id="accept-<field>-error" role="alert">` holding the
  words, with `hidden` where none; then a `btn btn-primary btn-sm`
  submit with `data-invitation-action="send-accept"`, "Accept
  invitation", and a `btn btn-secondary btn-sm` button with
  `data-invitation-action="cancel-accept"`, "Cancel". The pattern of
  `web-app/auth/set-password.ts:304-401`; no inline style.

  The page holds `form: AcceptForm | undefined`. Accept: the expiry
  check (`:132-140`), then `acceptFillOf`, then open and rerender. An
  `input` event on `[data-accept-field]` writes `form.fields` and does
  not rerender. Submit: `preventDefault`; a name that trims to `''` sets
  `refusals.name = PERSON_NAME_REFUSED` and rerenders, sending nothing;
  the expiry check again; the PUT; a `RequestError` 400 whose error
  `acceptFieldOf` names sets that refusal and rerenders; an
  `InvitationChangedError` closes the form and `repaintChanged`. Cancel
  closes the form and rerenders. `rerender` passes `form`, so a ring's
  repaint keeps the form and what it holds. A repaint whose rows hold
  no row of `form.id` (a revocation, an expiry) sets `form` to
  `undefined`: the form closes with its row.

- [ ] **Step 1: Write the failing tests.**
  - `tests/presenter-invitation-list.test.ts`: "an open accept form
    holds its fill and replaces Accept and Decline": the open row draws
    the four fields with the fill's values, the line naming the
    organization, `send-accept` and `cancel-accept`, and no `accept` or
    `decline` action; another row keeps its two buttons. "a refused
    field shows its words under it": `refusals: { phone: PHONE_REFUSED
    }` draws `PHONE_REFUSED` in `#accept-phone-error` without `hidden`,
    and `input-error` on `#accept-phone` alone. "acceptFieldOf names
    each field's refusal": the four words map to their fields; 'other'
    to `undefined`. Existing tests pass `undefined` as the form.
  - `tests/browser/invitation-accept-form.test.ts`: "the accept form
    fills from identity PII, sends what is typed, refuses an empty name
    in the page, and keeps what is typed across a repaint", as the seeded
    invitee Riley (`tests/browser/invitations.test.ts:121-150`'s
    sign-in): Accept opens the form with Name 'Riley Okafor' and
    Riley's address; clearing Name and sending shows
    `PERSON_NAME_REFUSED` under it and sends no PUT; typing Phone, then
    a ring, leaves the form open with that phone. The ring is Tony's
    Resend of Riley's invitation (`postInvitationDelivery`,
    `api/invitations-domain.ts:1539-1631`), which rings
    `membershipEventFor(organization, Riley, Tony)` (`:1596`) and lands
    only a delivery event (`:1617-1629`), so the membership head the
    accept latches does not move; typing Name 'Riley O.' and
    sending toasts "Invitation accepted"; the organization's door's GET
    as Tony serves `name: 'Riley O.'` and the phone typed.
- [ ] **Step 2: Run `presenter-invitation-list`.** Expect red: the
  file does not load: `web-app/app/presenters/invitation-list.ts`
  provides no export `acceptFieldOf`.
- [ ] **Step 3: Write the presenter and the page.**
- [ ] **Step 4: Run `presenter-invitation-list`; run browser
  `invitation-accept-form`, `invitations`, `invite-address`.** Expect
  green.
- [ ] **Step 5: Commit**, subject "Ask the invitee for their details at
  accept". Then `./bin/test validate --syntax`.

---

### Task 16: Give a sign-up's founder their member PII

Sign-up seats its founder, accepted, in its statement
(`api/authentication.ts:2533-2546`). It also lands the founder's member
PII, a handler's genesis: `{ name: <typed>, email: <the link's address>,
phone: '', bio: '' }`. The typed name is judged before anything lands
(`api/authentication.ts:2661-2662`).

**Files:**
- Modify: `api/authentication.ts` `signUpSiblings` (`:2480-2560`): a
  sibling after the seat's
- Test: `tests/api-sign-up.test.ts`

**Interfaces:**
- Consumes: `validateMemberPiiEntity`, `membershipProfilePathOf`,
  `PII_DOCUMENT_NAME`.
- Produces: the sibling `{ method: 'PUT', path:
  membershipProfilePathOf(seat), name: PII_DOCUMENT_NAME, state: {
  ...validateMemberPiiEntity({ name: input.name, email, phone: '', bio:
  '' }) }, condition: HANDLER_GENESIS }`.

- [ ] **Step 1: Flip the tests.** 'one statement lands exactly these
  rows' (`:585-630`): `expected` gains `['PUT',
  membershipProfilePathOf(seat), PII_DOCUMENT_NAME]`; `rows.length` is
  `standing === 'free' ? 10 : 9`. 'an invitation that lands first is
  completed, not duplicated (free)' (`:1069`): 9. 'a served adapter
  lands the redemption' (`:1190`): 10. New: "a sign-up's founder holds a
  member PII of the typed name and the link's address": the founder
  seat's slot holds one PUT, `{ name: <typed>, email: <link address>,
  phone: '', bio: '' }`.
- [ ] **Step 2: Run `api-sign-up`.** Expect red: 9 is not 10.
- [ ] **Step 3: Add the sibling.**
- [ ] **Step 4: Run `api-sign-up` and `sign-up-links`.** Expect green.
- [ ] **Step 5: Commit**, subject "Give a sign-up's founder their member
  PII". Then `./bin/test validate --syntax`.
- [ ] **Step 6: Run `./bin/test postgres` on this commit.** Expect
  green; a red is a test that counts this statement's rows: state the
  new count, amend.

---

### Task 17: Document member PII in API.md

**Files:**
- Modify: `API.md`

- [ ] **Step 1: `## Dispatch order` item 6** (`:81-120`): it opens with
  the self-only refusal: "On a route in `PATH_IDENTITY_ONLY_ROUTES`
  (`api/api.ts`), today `identities/:id/invitations/:membership-id/pii`
  alone, every actor who is not the path's identity is answered 403
  `forbidden: <METHOD> <path> answers its own identity alone`, on every
  verb, before the seat read below, the body's parse, the conditional,
  and the DELETE table; nothing else runs." The rest of the item stays
  (`MEMBER_DETAIL_WRITES` and the `pii` presence are stage 4's).
- [ ] **Step 2: `## Conditional classes`** (`:497-500`): the `required`
  row names "the member PII PUT on either door"; the `optional` row's
  "every DELETE but the release, the membership profile's included"
  reads "…the membership profile's and the member PII's included".
- [ ] **Step 3: `## Compositions worth knowing`:**
  - **Invitation POST** (`:621`): its statement lands "the seat's member
    PII, pending-era: the typed address and three empty keys, a genesis
    where the slot holds no pair, else in order on its head, a tombstone
    included, and skipped where it repeats that head"; an attempt whose
    member PII head moved starts again.
  - **Membership statement** (`:726`): an invitee's accept carries
    `pii`, required exactly then, 400 on every other request, and lands
    the member's document in order on the pending-era head, in the
    accept's one statement.
  - **Names** (`:896`): the member PII's `name` on both doors and at
    the accept is judged as new text; an empty name is the invitation's
    alone.
  - After **Membership profile** (`:750-784`), a new **Member PII.**
    composition: where it is stored; the four keys and their rules;
    both doors and what each refuses before it reads, in the gate's
    order (Global Constraints, above); the two state tables; H1, J1,
    C1, and C2 each in one sentence; the write under the hold, its
    answers in order, and that no 410 and no 409 of its own reach a
    write; and that a write rings the seat's organization, the seat's
    identity, and the actor from either door. The seatless read of
    `identities/:id/pii` (GET only) goes beside it.
  - Sign-up's paragraph: the founder's member PII lands in the
    statement.
- [ ] **Step 4: Commit**, subject "Document member PII in API.md". Then
  `./bin/test validate --syntax`.

---

### Task 18: Document member PII in ARCHITECTURE.md

**Files:**
- Modify: `ARCHITECTURE.md`

- [ ] **Step 1: `## Identity and memberships`** (`:1078-1418`): the
  seat's two documents, the profile and the member PII, beside the
  membership; why the member PII's address is free after the accept
  while the identity's is frozen (spec "Who does what", the address
  call); the invitation's statement and the accept's each land it;
  sign-up lands the founder's; the identity nest gains the person's
  door. The joins, the views, and Resend are stage 2's and 3's.
- [ ] **Step 2: `## A response is one unit`** (`:1419`): the rule
  covers the member PII: served whole or not served.
- [ ] **Step 3: `## How a change reaches a page`** (`:1677-1697`): "a
  member PII write names its seat's organization, its seat's identity,
  and its actor, as a membership does".
- [ ] **Step 4: Commit**, subject "Document member PII in
  ARCHITECTURE.md". Then `./bin/test validate --syntax`.

---

### Task 19: Document member PII in SCHEMA.md

**Files:**
- Modify: `SCHEMA.md`

- [ ] **Step 1: `## The fence`** (`:261-334`, the cases at `:293-300`):
  three named cases, the third "a `pii` pair under `/invitations/`".
- [ ] **Step 2: `## PII removal is a tombstone`** (`:335-366`): who
  removes a member PII (its person on their door in every state but
  pending; an organization admin on an accepted or a removed seat, B1);
  a member's own removal does not bind the organization (C2); erasing
  identity PII touches no member PII (5b); an invitation over a kept
  document supersedes it and keeps its pairs (W2); and two more received
  pairs a removal does not reach: the accept's and a member PII PUT's,
  in the owner-only `request` column. The chat paragraph's "The fence
  hides only `pii` and `profile` pairs" stays true.
- [ ] **Step 3: Commit**, subject "Document member PII in SCHEMA.md".
  Then `./bin/test validate --syntax`.

---

### Task 20: Name member PII's rules in AGENTS.md

**Files:**
- Modify: `AGENTS.md`

- [ ] **Step 1: `### Foreign ids 404; foreign paths 403`:** before "The
  fence is the gate.", add "Another person's door to their member PII,
  `identities/:id/invitations/:membership-id/pii`, is 403 to every
  caller but its person, a co-member and an organization admin alike,
  before anything of the person is read."
- [ ] **Step 2: `### Transaction bodies await only row ops`:** "FOR
  SHARE in a flow write and FOR UPDATE in a roster write" reads "FOR
  SHARE in a flow write and a member PII write, and FOR UPDATE in a
  roster write".
- [ ] **Step 3: `## Where things live`**, the fixture list: after
  `recording-backend.ts`'s entry, "`call-log-backend.ts` (a memory
  backend that logs each read scope and transaction it opens, every
  call on each, and each statement, in call order, for pins on the
  order a write reads and holds, and on what a refused request reads)";
  after `scratch-directory.ts`'s, "`paused-before-transactions.ts` (an
  adapter whose each transaction first runs the next of a test's
  writes, for pins on what lands between a write's reads and its
  transaction)".
- [ ] **Step 4: Commit**, subject "Name member PII's rules in
  AGENTS.md". Then `./bin/test validate --syntax`.

---

### Task 21: Walk the accept's member PII

**Files:**
- Modify: `TEST-PLAN.md`

- [ ] **Step 1: V4** (`:6926-6970`): "Click Accept on the V1
  invitation." becomes "Click Accept on the V1 invitation. PASS: a form
  opens in the card with Name, Email, Phone, and Bio filled from David
  Martinez's details, and a line naming who reads them. Click Accept
  invitation." Its pins gain `tests/browser/invitation-accept-form.test.ts`
  and `tests/api-invitation-accept-pii.test.ts` 'an accept lands the
  seat and the member PII in one statement'.
- [ ] **Step 2: V14**, after V13 (`:7240`): "The accept form asks for
  details. As the seeded invitee Riley Okafor, open Invitations and
  click Accept. PASS: the form holds Riley's name and address. Clear
  Name and click Accept invitation. PASS: the name's refusal shows
  under it and nothing is sent. Type a name and a phone, click Cancel.
  PASS: the card shows Accept and Decline again." Pins: the browser
  test's name; exploratory — the live form's focus and the line's
  words. The spec's other walk cases read pages stage 2 and stage 4
  change; they wait for them.
- [ ] **Step 3: Commit**, subject "Walk the accept's member PII". Then
  `./bin/test validate --syntax`.

---

### Task 22: Correct TODO.md for member PII

**Files:**
- Modify: `TODO.md`

- [ ] **Step 1: Correct, each where its words stand today:**
  - "Operable" (`:253-255`): "removed PII or a removed profile" reads
    "removed PII, a removed profile, or a removed member PII".
  - "A removed member invited again leaves their chat messages
    unnamed" (`:814-836`): it stands; add, before its oracle,
    "Inviting them again replaces their seat's kept member PII with
    the one the invitation writes."
  - "Delete a pending invitation after `expires_at`" (`:1694-1711`):
    "the identity and the address-only PII its statement landed" reads
    "the identity, the address-only PII, and the seat's member PII its
    statement landed", and add "and no organization admin removes the
    seat's details, before a revocation or after it".
  - "No route removes the PII of an invitee who never signed in"
    (`:2414-2429`): add "The seat's member PII holds the typed address
    too, and an organization admin's removal of it is refused while the
    seat is pending, declined, or revoked." The oracle gains "; and the
    removal, whoever makes it, tells an organization admin nothing of
    who else holds the address". Its rank stands.
  - "A plain member edits their own contact details" (`:1124-1135`):
    the door is `identities/:id/invitations/:membership-id/pii`, built;
    the entry is the page. On an accepted seat the page offers the
    member their edit and their removal; a former member, and the
    person a declined or a revoked invitation names, reading and
    removal and no edit; the person a pending invitation names reading
    alone. A removal does not bind the organization. The oracle names
    the page's browser pin. Its rank stands.
- [ ] **Step 2: Add to `## Eventually`**, slotted by rank: "A former
  member reads by the name their seat keeps." in the spec's words (spec
  "TODO.md", Added). And one more, in the file's entry form, ranked
  under Reliability (I) at the least consequence class the file uses:
  "An accept that races a revocation and a removal answers 500." Its
  body: "The accept reads the membership head, then the seat's member
  PII. A revocation and the person's own removal that both land
  between the two reads leave it a removed document on a seat read as
  pending; the handler throws as for the store's fault, where the
  stale `If-Match`'s 412 is the true answer. Nothing is stored." Its
  oracle: "a memory pin that pauses the accept between its two reads,
  lands the revocation and the removal, and is answered 412".
  And three the build uncovered and did not cause, each in the file's
  entry form at the least consequence class the file uses:
  - Under Reliability (I): "A DELETE row matches a live head with no
    response body." Its body: "The statement's classifier, in memory
    (`shared/ledger-statement.ts`, `rawOutcome`) and in SQL
    (`api/ledger-statement-sql.ts`), matches a DELETE row to any head
    whose response body equals its own, which is empty. Every such
    head is a tombstone today. A route that stored a live document
    with no response body would have its blind DELETE store nothing
    and answer 204 while the document stood." Its oracle: "a pin on
    each backend that a blind DELETE over a live head with no response
    body lands its tombstone".
  - Under Reliability (I): "A channels test fails once in a loaded
    run." Its body: "`tests/channels.test.ts`, 'a handler of many
    channels reports its own failure', failed once in a whole memory
    run with an uncaught `a page read failed`, and passed five runs of
    five alone." Its oracle: "the cause named, and a pin that fails on
    it in every run".
  - Under Clarity (V): "The documentation's 403 names two of the
    gate's four refusals." Its body: "The generated 403 line of a route
    under an organization's path names a path of another organization
    and a role below the route's. The gate also answers 403 to a caller
    seated nowhere, and to a membership id whose organization half is
    not the path's (`api/api.ts`, the fence and `membershipNameGate`).
    Every such route's entry reads so, the profile's and the member
    PII's among them." Its oracle: "a pin that every 403 the gate gives
    a route is named in that route's entry".
- [ ] **Step 3: Leave the rest to their stages.** The entries the spec
  closes and the other corrections are stage 2's, 3's, and 4's; this
  stage closes none.
- [ ] **Step 4: Commit**, subject "Correct TODO.md for member PII".
  Then `./bin/test validate --syntax`.

---

### Task 23: Squash and run the gates

- [ ] **Step 1: Rebase** onto master if it moved: `git rebase master`.
- [ ] **Step 2: Squash stage 1 to its commits.** Every commit before
  Task 1's (the design, this plan, and their corrections) stays as it
  is. The anchor is Task 1's subject, which no other commit on the
  branch carries. Two kinds of commit made during the build are not
  the stage's feature, and each stays apart, ahead of it:
  - a correction of this plan or of the design, which changes only
    files under `docs/superpowers/`;
  - the statement fix the build found, "Answer a repeated removal as
    the gate's table does", with any `fixup!` of it. A DELETE whose
    document another removal took after the gate's read was answered
    200 by the statement and 204 by the gate's table, on every route;
    the spec's "The organization hold" asks 204, and API.md's status
    list says it. The fix also adds to
    `tests/api-member-pii-hold.test.ts`, a file Task 9 creates; that
    part is the stage's.

  `T1` and `T2` are the squashing session's own trailers.

  ```bash
  TIP=$(git rev-parse HEAD)
  FIRST=$(git log --format=%H -1 master..HEAD \
      --grep='^Move the address refusal to the mailbox module$')
  test -n "$FIRST" || { echo 'anchor missing'; exit 1; }
  FIX='Answer a repeated removal as the gate.s table does$'
  FIXES=$(git rev-list --reverse "$FIRST^..$TIP" \
      --grep="^$FIX" --grep="^fixup! $FIX")
  test -n "$FIXES" || { echo 'statement fix missing'; exit 1; }
  git reset --hard "$FIRST^"
  for C in $(git rev-list --reverse "$FIRST^..$TIP"); do
      git diff-tree --no-commit-id --name-only -r "$C" \
          | grep -qv '^docs/superpowers/' || git cherry-pick "$C"
  done
  for C in $FIXES; do
      git diff "$C^" "$C" -- . \
          ':(exclude)tests/api-member-pii-hold.test.ts' \
          | git apply --3way --index
  done
  git commit -C "$(echo "$FIXES" | head -1)"
  ./bin/test validate --syntax
  ONE=$(git commit-tree "$TIP^{tree}" -p HEAD \
      -m 'Add the member PII document' -m "$T1
  $T2")
  git reset --hard "$ONE"
  git diff --stat "$TIP" HEAD
  git log --oneline master..HEAD
  ```

  Expect no anchor missing, no statement fix missing, a green syntax
  gate at the statement fix, an empty diff, and, after the commits
  before Task 1's: each correction of the plan, the statement fix, and
  "Add the member PII document" last. `$TIP` stays in the reflog.
- [ ] **Step 3: Layer 1.** Run `./bin/test validate`. Fix each red with
  `git commit --fixup HEAD`, then `git rebase --autosquash master`. Run
  again until green.
- [ ] **Step 4: Layer 2.** Run `./bin/test validate browser`. Fix the
  same way.
- [ ] **Step 5: The Postgres suite.** Run `./bin/test postgres`. It
  holds Tasks 8, 9, 10, and 12's pins. It needs 127.0.0.1:5432 free.
- [ ] **Step 6: Report** the branch name and its commits, and each
  gate's last line. Then state the operator's step below. Do not run
  it.

### The operator's step: wipe and re-seed

Required, and the operator's alone (spec "Seed, wipe, and re-seed").
The fence gains a case that only the seed rebuilds, and every stored
seat owes a document no stored seat holds.

**Local:** every `./bin/deploy --local` and `./bin/develop` seeds a
fresh database. A `./bin/develop` already running keeps its database
across Return: SIGTERM it, wait until 8080 and 5432 are free, start it
again, and sign in with the new sign-ins.

**Render,** once, after both this unit and its later stages land, in
this order: save a new `FA_JWT_HMAC_SIGNING_KEY` in the web service,
then `./bin/deploy --render TOKEN --commit SHA --postgres mock-data`
(AGENTS.md, Operator seed and wipe). No subagent runs it.

---

## Self-review

- **Spec coverage, stage 1** (spec "Stages", 1):
  - the document and its validator: Tasks 3, 5; both doors with B1:
    Tasks 8, 10; G1: Task 10; J1: Task 10; H1: Tasks 7, 8; each
    write's read of its seat and the hold (B2, D1, E1): Task 9, with
    the person's legs in Task 10; F1: Task 11; the fence and its twin:
    Task 12; the invitation's pending-era write over a kept document
    (W2) beside the identity PII it still writes: Task 6; the accept's
    statement and form: Tasks 14, 15; the seatless self-read: Task 13;
    the founder's document: Task 16; the seeds: Tasks 5, 6.
  - End state: every pending invitation holds the typed address in
    member PII (Task 6); every seat accepted (Task 14), founded (Task
    16), or seeded (Task 5) holds a member's document; an invitee is
    asked for their details (Task 15). No page reads member PII.
  - New pins, stage 1's: the document's (Tasks 8–11), the fence's (Task
    12), the seatless read (Task 13), the invitation and the accept's
    (Tasks 6, 14, 15), sign-up's (Task 16). Left for stage 2: the
    roster's naming by member PII in C2's pin, the Members Edit form's
    pin, the join's H1 pins and its Postgres race, the inviter read's
    G3 pins and race. Left for stage 3 and 4: the "6b" and "closing"
    pins.
  - Tests that flip, stage 1's: Tasks 5, 6, 8, 10, 14, 16; the
    browser files that accept, Task 15.
  - Documents, stage 1's share: API.md (Task 17), ARCHITECTURE.md (Task
    18), SCHEMA.md and `SCHEMA.svg` (Tasks 12, 19), AGENTS.md (Task
    20), TEST-PLAN.md (Task 21), the generated documentation (Tasks 5,
    6, 8, 10, 14), TODO.md (Task 22).
- **Interfaces.** These names are the same in every task that uses
  them: `MemberPiiBody`, `validateMemberPiiEntity`,
  `validateMemberPiiWrite`, `ORGANIZATION_MEMBER_PII_ROUTE_PATTERN`,
  `IDENTITY_MEMBER_PII_ROUTE_PATTERN`, `MEMBER_PII_ROUTE_PATTERNS`,
  `MEMBER_PII_TABLE`, `putMemberPii`,
  `selectMemberPiiOnOrganizationNest`, `selectMemberPiiOnIdentityNest`,
  `deleteMemberPiiOnOrganizationNest`, `deleteMemberPiiOnIdentityNest`,
  `writeMemberPiiUnderHold`, `memberPiiServes`,
  `PATH_IDENTITY_ONLY_ROUTES`, `callLogBackend`,
  `pausedBeforeTransactions`, `pausedAfterSeatRead`, `landMemberPii`,
  `landMemberPiiRemoval`, `ACCEPT_PII`, `acceptBodyOf`, `AcceptForm`,
  `acceptFieldOf`, `acceptFillOf`.
- **Where the spec and the tree differ.** Every cite above is today's
  line. The spec cites master `007f95170`; the tree has moved under it,
  by line only, in `api/validators.ts`, `api/routes.ts`,
  `api/invitations-domain.ts`, `api/mock-data*.ts`, `shared/types.ts`,
  and TODO.md. Three things the tree asks that the spec does not name:
  `tests/write-response-spec-shape.test.ts`'s `DUMMY_BODIES` and
  `tests/api-documentation-answers.test.ts`'s fresh-id case each need
  the member PII patterns (Tasks 5, 8, 10), and `pausedBeforeTransactions`
  exists twice, lifted in Task 2. The documentation's `forbiddenOf`
  would give the person's door the invitation's 403 sentence; Task 10
  gives it G1's.
- **Proportion.** 22 task commits before the squash, one after it,
  behind the statement fix the build found (Task 23, Step 2). The
  person's door and its refusal (G1) land in one commit, so no commit
  serves the door to another caller. The spec's size estimate puts
  stage 1 at about 280 lines of module and 1,440 lines of tests; Tasks
  8–10 hold most of both.
