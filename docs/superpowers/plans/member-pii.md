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

**Stage 2**, "Read a member by their member PII", follows stage 1's
self-review below, under its own heading, as Tasks 24–36. **Stage 3**,
"Write no identity PII for an invitee", follows stage 2's self-review,
under its own heading, as Tasks 37–50. **Stage 4**, "Keep identity PII
to its person", follows stage 3's self-review, under its own heading,
as Tasks 51–62.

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

---

# Stage 2: Read a member by their member PII

**Goal:** Stage 2 of four, "Read a member by their member PII". The
roster join carries each seat's member PII whole as `pii`, judged for
its reader (H1). Member names, the searches, the member map, the
Members list, detail, and Edit form, the palette, and the invitations
list read it there. The inviter is named by their seat in the inviting
organization (G3). At its end every page but the Identities page shows
a member by that seat's member PII and sends no identity PII request
for anyone but its reader. The Identities page still reads, names, and
erases by identity PII until stage 4.

**Architecture:** Expand, move, contract. Task 25 joins `pii` beside
the three identity PII keys the join serves, and moves the two server
readers. Tasks 26 and 27 move the client: first the Members detail and
its Edit form, which read and write the seat's document on the
organization's door, then the member map, which takes the document
from the join and sends no PII request. Task 28 drops the three keys.
Task 29 moves the inviter read, Task 30 draws Phone and Bio for every
reader, and Tasks 31–34 make the documents true.

**Spec:** `docs/superpowers/specs/member-pii-design.md`, sections
"Every reader moved", "What an invitee reads", "Verification" (stage
2's flips and the pins marked "from stage 2"), "The walk", "Documents
this unit changes", and "TODO.md".

## Global Constraints stage 2 adds

Stage 1's Global Constraints bind every task here, unchanged.

- **The join's one key.** A roster row carries `pii`, the seat's member
  PII `{ name, email, phone, bio }`, whole, where the seat's member PII
  head is a live PUT that `memberPiiServes(head,
  readerIsOrganizationAdmin)` admits, and no `pii` otherwise. No row
  carries part of it (word 2). The join, the inviter read, and the
  organization's door judge a document by that one function and by no
  second rule.
- **Expand, then contract.** From Task 25 to Task 28 the join serves
  `identity_pii`, `invitee_name`, and `invitee_email` beside `pii`, and
  no code that a task writes reads them. Task 28 removes them.
- **No identity PII request but the reader's own.** From Task 27, no
  page but Identities sends `GET`, `PUT`, or `DELETE
  /api/identities/:id/pii` for an `:id` that is not its reader's. The
  accept form's fill reads its reader's own and stays.
- **The inviter read never serves `name: ''`.**
- **Left as they stand:** the identity PII routes and
  `authorizeIdentityPii`; the Identities page (stage 4); the token's
  `name` claim and the sidebar chip (`nameFor`,
  `api/authentication.ts:466-485`); "Former member"
  (`FormerMember.name`, `shared/types.ts:903-905`); every mail.
- **No stored pair changes.** Stage 2 writes no seed, no fence, and no
  statement. Stage 1's wipe and re-seed is the operator's one step.
- **Commandments in play:** II (a plain member reads no pending-era
  document, H1); III (one join, one judgment, one name reader); V (one
  key for one document; a name reader with one source). **Abominations
  to avoid:** Default Values (no `?? ''` over an absent `pii`), Internal
  Defense (no fallback from member PII to identity PII or to the roster
  in a reader), Test Weakening (each flipped test asserts the new truth
  with the seed's or the fixture's values; a test whose case is gone is
  deleted with its reason in the commit, never loosened).

## Review Focus, stage 2

Most likely to bite first. Each line names the test its task adds.

1. A plain member's roster read while an organization admin invites a
   removed member again: the row carries no `pii`, never the
   pending-era document. Task 25, `tests/pg-races.test.ts` 'a plain
   member's roster read under an invitation of the removed seat
   carries no pending-era document'.
2. An organization admin saves the Edit form of a member who removed
   their own details: the save creates the document, and a second save
   formed from the same read is refused, not silently replayed. Task
   26, `tests/adapters-members.test.ts` 'a member save over a removed
   member PII creates it, and a second from the same read is 412'.
3. A save that changes the address alone sends the member PII PUT.
   Task 26, `tests/human-save-words.test.ts` 'an address change alone
   is a contact change'.
4. A member whose details hold no address: the row shows the absence
   mark, the Edit form an empty Email input, and a save with an address
   lands. Task 26, `tests/browser/member-address.test.ts` 'a member
   whose member PII holds no address saves one'.
5. One person in two organizations: each Members detail shows that
   organization's seat's details. Task 26,
   `tests/adapters-members.test.ts` 'getHumanMember reads the session
   organization's member PII'.

## Decisions, stage 2

Each choice "Left to the builder" that stage 2 needs, made once.

| Choice | Decision | Task |
|---|---|---|
| The identity PII read's type and verb | `MemberPii` becomes `IdentityPii` and `getMemberPii` becomes `getIdentityPii`, in a commit of their own; both keep their shape until stage 4 | 24 |
| A member's PII type | a new `MemberPii = ({ readonly present: true } & MemberPiiBody) \| { readonly present: false }` in `shared/types.ts`, the shape of `MembershipProfile`: the join carries the document or nothing, and "deleted" would misname a document never written or withheld by H1 | 26 |
| How the join is handed its reader | a second parameter, `readerIsOrganizationAdmin: boolean`, beside `profileJoin`, computed once at the handler by `roles.includes('admin')`, as `selectMemberPiiOnOrganizationNest` computes it. The design cites `profileJoinFor` (`:597-605`) as the profile's precedent; the tree has no such function, and `ProfileJoin` names whether a profile is joined, not who reads | 25 |
| Who `memberNamesOf` reads as | a reader who is not an organization admin (`false`), so it names nobody by a pending-era document (design, "Server readers") | 25 |
| Where H1 runs in the join | in `memberPiisOf`, after the transaction, beside `profilesOf`; the heads are read in the seat's transaction by `seatedMemberPiiHeads`, beside `seatedProfileHeads`; every roster read reads them, `'omitted'` included | 25 |
| What the search reads | `pii.name` and `pii.email` alone, from Task 25; phone and bio are read, not searched (design) | 25 |
| The join's Postgres seam | a new seam, `pausedAfterRosterHeadsRead(inner, organization)`, in `tests/pg-races.test.ts` beside `pausedAfterRosterRead`, with the client name `PAUSED_READ`. It pauses after the first `getCollectionHeadPairsContaining(MEMBERSHIPS_PATH, contains)` in a transaction whose `contains['organization_id']` is `organization`: the roster GET's `organizationMembershipHeads` read (`api/memberships.ts:353-364`). `pausedAfterRosterRead` stays exactly as it is: it wraps only `getCollectionHeadPairsBatch`, the flow write law's roster read (`api/routes.ts:1403-1409`), which the roster GET never sends, and flow writes also read seats by `getCollectionHeadPairsContaining` (`api/write-budget.ts:172`), so widening it would move the flow races' pause | 25 |
| The inviter read's Postgres seam | `pausedAfterSeatRead(inner, inviterSeat, 'transaction')` as it stands: the inviter read runs in a `readTransaction`, which is the backend's `transaction('readonly')` (`api/db-backed.ts:109-116`) | 29 |
| An inviter other than the fixture's organization admin in `tests/pg-races.test.ts` | `invitationFrom(organization, inviter, email)`, which `invitationTo` calls with Tony's id; no default parameter. It signs the POST with `claimToken({ sub: inviter, organization, organizations: [organization], roles: ['admin:' + organization] })`, since `organizationToken` mints `admin:` for Tony alone | 29 |
| The accept's details in a test | `acceptBodyWith(at, pii)` in `tests/membership-fixtures.ts`; `acceptBodyOf(at)` calls it with `ACCEPT_PII` | 25 |
| A seeded human in the memory fixtures | `seedHumanMember` (`tests/member-fixtures.ts:274-315`) lands the seat's member PII with the four keys it lands in identity PII, as the mock seed lands one for every seated person; `seedSeat` stays as it is, and so do the tests that rely on a seat with no document | 25 |
| The detail's latch | `HumanMemberDetail` gains `piiLatch: Latch`, read by a private `getSeatMemberPii`, the twin of `getMembershipProfile`: 404 or 410 is `{ pii: { present: false }, latch: 'creates' }` | 26 |
| A landed member PII save on the page | `reduceMemberPiiSave(current, saved)`, the twin of `reduceProfileSave`, holds the landed head as the next save's latch | 26 |
| The Edit form's Email | `buildEditableField('member-email', 'email', 'Email', draft.email, 'email', iconMail(ICON_SIZE.base, ''))`; `email` joins the draft, `FIELD_KEYS`, and `CONTACT_FIELDS` | 26 |
| `contactFailedWords` | unchanged: a 409 falls to "Try again." as the profile's does (`whyRefused`) | 26 |
| The interim map | from Task 26 to Task 27, `getSeatedHumanMembers` maps each `IdentityPii` it reads to a `MemberPii`; Task 27 deletes it | 26 |
| One name reader | `memberPiiName(pii: MemberPii): string` in `client/members-union.ts`: the name, or `MEMBER_WITHOUT_PII_NAME` where the document is absent or its name empty; `membershipReadName` and `humanMemberName` both call it | 27 |
| A member with no member PII in the presenter fixtures | `makeHumanMemberWithoutPii(id: string): HumanMember` in `tests/member-fixtures.ts`, replacing `makeRefusedHumanMember`: `{ present: true, ...humanDetail() }` for its profile, `{ present: false }` for its member PII, and `seatedMembership(id, 'person')` for its membership, which joins no `pii` and no `invitee_*` key | 27 |
| The invitations list's address | `sentViewOf` sets `inviteeEmail` where the row carries `pii` and its `email` is not `''`, as the join's absence is the address's | 27 |
| The G46 page wait | each load waits on the read that names its people: `/api/identities/<Tony>/pii` on the Identities loads, the roster's `/api/organizations/<Stark>/memberships/` on the rest | 27 |
| Helpers with no caller after Task 28 | `seatedIdentityPiiHistories` is deleted; `identityPiiHistories` and `identityPiiFromHistories` lose `export` (`deriveIdentityPiiOf` still calls both); `joinedOf` in `api/membership-search.ts` goes in Task 25, since only the two lines Step 5 replaces read it | 25, 28 |
| The inviter read's 404 and 410 words | below, Task 29, Step 4: the 410 too, since an organization admin's DELETE on the organization's door also removes an inviter's details (B1) | 29 |
| The walk's case numbers | G52 to G55, after G51 (`TEST-PLAN.md:7490`): the design numbers them "after the sibling's G50", and G51 exists. "A plain member reads a co-member's phone and bio" amends G50, whose PASS line it reverses, rather than repeating its steps. 5b rides G46, which already erases Jessica Park's identity PII and reads Members after it: a case of its own before G46 would leave G46 nothing to erase | 33 |

---

### Task 24: Rename the identity PII read to IdentityPii

Weight: mechanical. A rename only; no line changes meaning.

**Files:**
- Modify: `shared/types.ts:606-623` (the type and its comment), `:696`,
  `:702`, `:715`
- Modify: `client/identities.ts:9`, `:41`, `:55`, `:89`, `:130`,
  `:141-169`, `:173`, `:187`
- Modify: `client/members.ts:8`, `:26`, `:158`, `:271`, `:314`
- Modify: `web-app/app/presenters/identity-detail.ts:21`, `:36`;
  `web-app/identities/identity-panel.ts:36`, `:63`;
  `web-app/invitations/index.ts:15`, `:187`

**Interfaces:**
- Produces: `type IdentityPii` (the shape `MemberPii` has today) and
  `getIdentityPii(ctx: RequestContext, id: Id, presence: PiiPresence):
  Promise<IdentityPii>`. The name `MemberPii` is free for Task 26.

- [ ] **Step 1: Count the sites.** `git grep -nwE
  'MemberPii|getMemberPii' -- client shared web-app | wc -l` answers 24
  at this plan's commit. The five `'MemberPii'` strings in
  `api/validators.ts:575`, `tests/api-member-pii.test.ts:488`, and
  `tests/member-pii-body.test.ts:102-110` are the member PII
  validator's label and stay.
- [ ] **Step 2: Rename** each of the 24 with no other change. `git grep
  -nwE 'IdentityPii|getIdentityPii' -- client shared web-app` answers 0
  before it.
- [ ] **Step 3: Verify.** The same Step 1 command answers 0; `git grep
  -nwE 'IdentityPii|getIdentityPii' -- client shared web-app | wc -l`
  answers 24. Run `adapters-identities`, `presenter-identity-detail`,
  and `adapters-members`: green as before.
- [ ] **Step 4: Commit**, subject "Rename the identity PII read to
  IdentityPii". Then `./bin/test validate --syntax`.

---

### Task 25: Join each seat's member PII to the roster

Weight: judgment. The judgment of the document (H1) reaches the join,
and two server readers move to it.

**Files:**
- Modify: `api/invitations-domain.ts` — `identityKindJoin` `:619-668`,
  beside `seatedProfileHeads` `:702-719` and `profilesOf` `:724-739`,
  `getOrganizationInvitations` `:795-806`,
  `selectOrganizationMemberships` `:810-843`,
  `getInvitationOnOrganizationNest` `:846-887`
- Modify: `api/member-names.ts:20-45`, `:73-87`
- Modify: `api/membership-search.ts:93-125`
- Modify: `api/organization-search.ts:65-69`
- Modify: `shared/types.ts:1418-1432` (`MembershipReadEntity`)
- Create: `tests/api-member-pii-join.test.ts`
- Modify: `tests/pg-races.test.ts` (a seam beside `pausedAfterRosterRead`
  `:406-475`, a race beside `:1587-1636`)
- Modify: `tests/api-member-pii-own.test.ts:291-316`
- Modify fixtures: `tests/member-fixtures.ts:274-315`,
  `tests/membership-fixtures.ts:35-45`, `tests/http-fixtures.ts:445-497`,
  `tests/drift-roster.test.ts:127-159`
- Modify tests that flip (Step 6), `tests/store-acceptance.ts:798-870`
  among them
- Regenerate: `web-app/api-documentation/`

**Interfaces:**
- Consumes: `memberPiiServes(document: VisiblePair,
  readerIsOrganizationAdmin: boolean): boolean`
  (`api/membership-gate.ts:115-122`); `validateMemberPiiEntity`
  (`api/validators.ts:571-585`); `landMemberPii`,
  `landMemberPiiRemoval`, `landMembership`
  (`tests/membership-fixtures.ts`).
- Produces:
  - `selectOrganizationMemberships(db: DbAdapter, organization: Id,
    query: ViewQuery, profileJoin: ProfileJoin,
    readerIsOrganizationAdmin: boolean): Promise<HeadSelection>`
  - `MembershipReadEntity` gains `pii?: MemberPiiBody`; until Task 28
    it keeps `identity_pii`, `invitee_name?`, `invitee_email?`
  - private: `seatedMemberPiiHeads(view: DbAdapter, heads: readonly
    VisiblePair[]): Promise<[string, VisiblePair | null][]>`;
    `memberPiisOf(read: readonly (readonly [string, VisiblePair |
    null])[], readerIsOrganizationAdmin: boolean): ReadonlyMap<string,
    MemberPiiBody>`; `identityKindJoin` gains `memberPiis:
    ReadonlyMap<string, MemberPiiBody>` after `pii`
  - tests: `acceptBodyWith(at: string, pii: MemberPiiBody):
    Record<string, unknown>`; `membershipJoinReader(db, parts,
    profileJoin, readerIsOrganizationAdmin: boolean)`;
    `pausedAfterRosterHeadsRead(inner: StorageBackend, organization:
    string): PausedBackend`, private to `tests/pg-races.test.ts`

- [ ] **Step 1: Write the join's pins** in
  `tests/api-member-pii-join.test.ts`. The world is
  `tests/api-member-pii.test.ts`'s (`:132-165`): Stark and Wayne, Tony
  an organization admin at both, Sarah a plain member at Stark, and
  `seated(db, organization, id, state)`. That file exports neither, so
  copy `World`, `world()`, and `seated()` into the new file, as the
  test files each keep their own. `PERSON` is a new identity;
  `TYPED = 'typed@example.com'`; `PENDING_ERA = { name: '', email:
  TYPED, phone: '', bio: '' }`; `MEMBER_BODY = { name: 'Ada Lovelace',
  email: 'ada@example.com', phone: '+44 20 7946 0000', bio: 'Counts.'
  }`. Read parts with `partBodiesOf<MembershipReadEntity>`
  (`tests/http-fixtures.ts:323-328`). A removed seat is served only by
  the removed view: with no `?state=`, `membershipsViewQueryOf` serves
  `accepted` (`api/membership-gate.ts:88-94`), and PERSON has no part.
  So every read of a removed seat's row below asks `?state=removed`.
  - 'a plain member reads no pending-era document on the roster':
    `seated(db, STARK, PERSON, 'removed')`, then `landMemberPii(db,
    STARK, PERSON, PENDING_ERA)`. Sarah's `GET
    /organizations/STARK/memberships/?state=removed` answers 200,
    PERSON's part is there, and it has no `pii` key
    (`assertStrictEquals('pii' in part, false)`); her `GET
    /organizations/STARK/invitations/<name>` answers 200 with no `pii`;
    `(await memberNamesOf(db, STARK)).has(PERSON)` is `false`. The
    first assertion fails if the join serves every live PUT without
    H1: Sarah's part would carry `PENDING_ERA`.
  - 'an organization admin reads the pending-era document whole on the
    roster': the same fixture; Tony's two reads (the same
    `memberships/?state=removed` and the item) each carry `pii` equal
    to `PENDING_ERA`. This one fails while the join serves no `pii`.
  - 'a seat's member PII joins whole where its head is a live PUT':
    three accepted seats, one with `landMemberPii(..., MEMBER_BODY)`,
    one with `landMemberPii` then `landMemberPiiRemoval`, one with
    neither. For Sarah and for Tony the first part's `pii` equals
    `MEMBER_BODY`, and the other two carry no `pii`; `memberNamesOf`
    names the first `'Ada Lovelace'` and neither other.
  - 'the invitations view joins a pending seat's document for an
    organization admin': Tony's `POST /organizations/STARK/invitations/`
    for `TYPED` (through `mailHandler(alwaysSent)`), then his `GET
    /organizations/STARK/invitations/` row for it carries `pii` equal
    to `PENDING_ERA` with that seat's address.
- [ ] **Step 2: Write the search pin** in
  `tests/api-memberships-query.test.ts`, with its `world()` and
  `matchedIds`: 'a plain member's search matches no pending-era
  address; an organization admin's does' — a removed seat with
  `PENDING_ERA` landed as in Step 1 (`seedIdentityDocument`,
  `landMembership(…, 'removed', 'member', AT)`, `landMemberPii`); the
  search asks the removed view, the file's `REMOVED` (`:39`,
  `MEMBERSHIPS + '?state=removed'`), for both tokens:
  `matchedIds(w.db, w.reader.token, REMOVED, TYPED)` is `[]`, and
  `matchedIds(w.db, w.admin, REMOVED, TYPED)` is `[<that seat's
  name>]`. Without H1 the plain member's answer is that name too.
- [ ] **Step 3: Extend C2** in `tests/api-member-pii-own.test.ts:291`
  'an organization admin's PUT over a member's own removal lands, and
  the member may remove again': after the 201 and before the member's
  second DELETE, Tony's `GET /organizations/STARK/memberships/` part
  for PERSON has `pii` equal to `REWRITTEN`, and `(await
  memberNamesOf(fx.db, STARK)).get(PERSON)` is `REWRITTEN.name`.
- [ ] **Step 4: Run** `api-member-pii-join`, `api-memberships-query`,
  and `api-member-pii-own`. Expect red: no part carries `pii`.
- [ ] **Step 5: Join the document.**
  - `seatedMemberPiiHeads` reads `getHeadPair(membershipProfilePathOf(
    head.name), PII_DOCUMENT_NAME)` for each seat, in the seat's
    transaction, after `seatedProfileHeads`.
  - `memberPiisOf` drops a `null` head, a deleted one
    (`isDeletedHead(head, 'stateless')`), and one `memberPiiServes`
    refuses, and validates the rest with `validateMemberPiiEntity(
    bodyOf(head.response))`, after the transaction.
  - `identityKindJoin` sets `extra.pii` from `memberPiis`, keyed by
    the membership name, and leaves the three identity PII keys as
    they are. Its comment says what `pii` is and whom H1 withholds it
    from.
  - `getOrganizationInvitations` names `roles` (no underscore) and
    passes `roles.includes('admin')`; so does
    `getInvitationOnOrganizationNest`; `api/organization-search.ts`
    passes its caller's `roles.includes('admin')`; `memberNamesOf`
    passes `false` to both calls. `git grep -n
    selectOrganizationMemberships` lists every caller.
  - `personNamesOf` reads `asObject(body['pii'], 'pii')` and its
    `name` where `'pii' in body`; its comment says so.
  - `membershipSearchFields` replaces its two `joinedOf(body,
    'invitee_…')` lines with the joined `pii`'s `name` and `email`
    where `'pii' in body`, in a `memberPiiFieldsOf(body)` beside
    `profileFieldsOf`. Delete `joinedOf` (`:120-125`): only those two
    lines read it, and `noUnusedLocals` refuses it left behind.
- [ ] **Step 6: Flip what reads the join.** Each test below states
  after what the join serves; the three identity PII keys stay in each
  expectation until Task 28.
  - Fixtures: `seedHumanMember` lands `landMemberPii(db,
    MEMBER_ORGANIZATION, id, pii)` with the four keys it gives identity
    PII; `acceptBodyWith` as above; `membershipJoinReader` gains the
    reader and joins `pii` from each seat's member PII head by the
    same rules (its callers pass `true` for an organization admin's
    token: `tests/api-memberships.test.ts:1394`, `:1411`;
    `tests/head-reads-collections.test.ts:871`, `:899`;
    `tests/drift-roster.test.ts:224`, `:258`); `withIdentityKind`
    (`tests/drift-roster.test.ts:127-159`) joins the seeded member PII
    the same way.
  - `tests/invitation-surfaces.test.ts`: `invitationRow` (`:231-255`)
    gains `pii` with the typed address, which `:313` 'every surface an
    organization admin reads says the same of a new address as of a
    person with a password' asserts of the pending, revoked, and
    declined rows; its QUERY legs (`:369-387`) answer as before. `:451`
    'the memberships view still joins the name, and a search there
    still finds the member by it' accepts with `acceptBodyWith(AT,
    { name: ANN_NAME, email: ANN, phone: '', bio: '' })`, its row
    carries that `pii`, and `q=ANN_NAME` finds Ann. `:643` 'the address
    joined is the live one…' gains `pii` on each row it asserts.
  - `tests/invitation-pii-read-transaction.test.ts`: the watcher
    (`:100-200`) counts a `getHeadPair` at `PII_DOCUMENT_NAME` in
    `piiReads` and its `response` in `bodyReads`, beside the
    profile's, and the seat (`:309-331`) lands its member PII;
    `assertJoined` (`:295-305`) and `assertDelivered` (`:427-437`)
    expect `pii`; `:333` 'organization invitation reads validate PII
    and the profile outside the seat transaction' holds for the member
    PII heads: read inside, decoded after.
  - `tests/api-memberships.test.ts` `:452`, `:1548`, `:1651`: each item
    or row gains `pii`, the pending-era document the invitation wrote.
  - `tests/api-memberships-query.test.ts`: `human()` (`:104-131`)
    lands the seat's member PII with its name and address. `:293` 'a
    deleted member's email does not match' becomes 'a removed member
    PII's address does not match, and an erased identity PII's still
    does': `landMemberPiiRemoval` answers `[]` for the address; on a
    second member, `DELETE /identities/:id/pii` leaves the match (5b).
    `:420` 'a part is the GET's joined part' gains `pii`.
  - `tests/api-organization-query.test.ts`: `humanAtId()`
    (`:121-150`, which `human()` calls) lands member PII with its name
    and address after `seedSeat`; `:406` 'a deleted member's email does
    not match' flips as `:293` does.
  - `tests/api-invitation-address.test.ts:718` 'that link with a name,
    then sign-in, then Accept, makes a member the roster names':
    accepts with `acceptBodyWith(…, { name: 'Ann Lee', email: NEW,
    phone: '', bio: '' })`; the row gains that `pii`.
  - `tests/store-acceptance.ts`, which runs on memory
    (`tests/store-acceptance-memory.test.ts`) and on Postgres
    (`tests/pg-acceptance.test.ts`): `:800` ': memberships QUERY
    matches by name' and `:828` ': organization QUERY groups by
    family' seat people by `seedPersonIdentity` and `seedSeat` and
    match `kestrel` by name alone. After each `seedSeat`, call
    `landMemberPii(db, ORGANIZATION, id, { name: personName, email:
    <the same address>, phone: '', bio: '' })` (`:808-814` and
    `:842-847` give the name and address; the second test's id is
    `member`). The expectations stay as they are. The comment above
    `:800` (`:798-799`), "The join's names ride the body-indexed seat
    read and the PII histories on each store.", is false once the join
    names by member PII: reword it to "The join's names ride the
    body-indexed seat read and each seat's member PII head on each
    store."
  - The completeness check. Every other test that reads the join's
    names or searches it seats its people by `seedHumanMember`, whose
    document the first bullet lands, or by the mock seed, which lands
    one for every seat. Two greps, over `tests`, list the files the
    join's shape or its names reach:

    ```bash
    git grep -lE "identity_kind|membershipJoinReader|withIdentityKind" \
        -- tests
    git grep -lE "seedSeat\(|landMembership\(" -- tests \
        | xargs grep -lE "'QUERY'"
    ```

    At this plan's commit the first lists 14 files: eight this step
    names (`api-invitation-address`, `api-memberships`,
    `api-memberships-query`, `drift-roster`, `head-reads-collections`,
    `http-fixtures`, `invitation-pii-read-transaction`,
    `invitation-surfaces`), and six that build rows by hand or read
    only `identity_kind` (`adapters-members`,
    `api-organization-memberships`, `command-palette-search`,
    `member-fixtures`, `members-detail-reduce`,
    `presenter-member-detail`), which no server change reaches; Tasks
    27 and 28 change those rows. The second lists 8:
    `api-memberships-query`, `api-organization-query`,
    `invitation-surfaces`, and
    `store-acceptance`, above; `adapters-members-union`, whose searches
    run over `seedHumanMember` seats; `api-invitation-names`, whose
    QUERY is a method's refusal; and `api-membership-profile` and
    `api-membership-profile-roster`, which search by a profile's title
    or a membership's id. Then run `deno check --frozen api client
    shared server tests web-app` and fix what it lists: the
    `identityKindJoin` and `selectOrganizationMemberships` callers
    Step 5 names and the six `membershipJoinReader` callers above,
    and, if it lists a site in a file no step names, that site too.
- [ ] **Step 7: Run** every file Steps 1–6 name. Expect green.
- [ ] **Step 8: Regenerate** the documentation and check it:
  `./bin/generate-api-documentation`, then `./bin/generate-api-
  documentation --check`, exit 0. The four samples that carry the join
  (`web-app/api-documentation/samples/get/organizations/id/
  invitations.json`, `…/invitations/membership-id.json`,
  `…/memberships.json`, and `samples/query/organizations/id/
  memberships.json`) gain `pii`.
- [ ] **Step 9: Write the seam and the race,** red, in
  `tests/pg-races.test.ts`. No existing seam pauses the roster GET:
  `pausedAfterRosterRead` (`:406-475`) wraps only
  `getCollectionHeadPairsBatch` (`:432-446`), and the GET reads its
  seats through `organizationMembershipHeads`, which calls
  `getCollectionHeadPairsContaining` (`api/memberships.ts:353-364`),
  which `HistoryEntityStore` sends to the handle
  (`api/store-history-entity.ts:87-95`). Under that seam the GET
  answers before any pause and `racedUnderPause` throws "the paused
  write answered 200 before its pause" (`:1225-1235`). Leave
  `pausedAfterRosterRead` exactly as it is (Decisions), and add,
  beside it:

  ```ts
  // A backend over `inner` whose transactions pause once: the
  // first read of the heads that hold `organization`'s
  // memberships answers, then its transaction waits until
  // `release`. The statement runs on the inner handle, the
  // one the backend knows its client by.
  function pausedAfterRosterHeadsRead(
      inner: StorageBackend,
      organization: string,
  ): PausedBackend;
  ```

  It has `pausedAfterRosterRead`'s shape: `transaction` hands `fn` a
  view of each handle, `executeLedger` maps a view back to its inner
  handle by the same `innerOf`, and `read`, `seedTransaction`,
  `ensureTable`, `hasSchema`, `postSchemaCreation`, `deleteSchema`,
  and `probe` pass through. The view's
  `getCollectionHeadPairsContaining(path, contains)` awaits the inner
  one; then, while armed, where `path === MEMBERSHIPS_PATH` and
  `contains['organization_id'] === organization`, it disarms,
  resolves `paused`, and awaits `release` before it answers. Wrapping
  `transaction` is enough: `readTransaction` is
  `transaction('readonly')` (`api/db-backed.ts:109-116`), and the
  first statement of `selectOrganizationMemberships`' read
  transaction is that read. The pause holds the transaction open
  after the seats are read and before the reads that follow in the
  same body: kinds, identity PII histories, profiles, the member PII
  heads, and deliveries. `tests/fixtures/` holds no pause seam to
  build on: `pausedBeforeTransactions`
  (`tests/fixtures/paused-before-transactions.ts`) runs a write
  before a transaction opens, never between two of its statements.

  The race, beside `:1587`: 'a plain member's roster read under an
  invitation of the removed seat carries no pending-era document'.
  Its form is that test's: a plain member seated by `seedSeat`;
  readers `[await organizationToken(member, ORGANIZATION), false]`
  and `[await organizationToken(), true]`; per reader a fresh removed
  person with a member's document (`seedPersonIdentity`,
  `landMembership(db, ORGANIZATION, person, 'removed', 'member',
  AT)`, `landMemberPii` with `seatedWithMemberPii`'s four keys);
  `racedUnderPause(PAUSED_READ, (inner) =>
  pausedAfterRosterHeadsRead(inner, ORGANIZATION), (paused) =>
  handleRequest(paused, req('GET', MEMBERSHIPS_ROUTE +
  '?state=removed', token)), async () => door.handle(db, await
  invitationTo(ORGANIZATION, address)))`. The removed view serves the
  person's row (Step 1). Assert: the racing answer is 201, and
  `raced.settledDuringPause` is `true`, so the invitation landed
  between the read's seats and its member PII heads (the read holds
  no lock the invitation waits on); the paused answer is 200; the
  person's part, `removed` as the seats were read, carries no `pii`
  for the member, and carries `{ name: '', email: address, phone:
  '', bio: '' }`, the invitation's pending-era document, for the
  organization admin. Without H1 in `memberPiisOf` the member's part
  carries that document.
- [ ] **Step 10: Commit** (red at Postgres, green in memory) with the
  subject "Join each seat's member PII to the roster", run `./bin/test
  validate --syntax`, then `./bin/test postgres`, and amend until the
  race and `tests/pg-acceptance.test.ts` are green (stage 1's Postgres
  loop). Then run `./bin/test`, the memory suite, and amend until
  green: Step 6's completeness check is the plan, and the suite is
  the proof.

---

### Task 26: Edit a member's details on their seat

Weight: integration. The Members detail and its Edit form read and
write the seat's member PII on the organization's door; the map keeps
its identity PII reads until Task 27.

**Files:**
- Modify: `shared/types.ts:606-623` (a new `MemberPii` below
  `IdentityPii`), `:690-735` (`HumanMember`)
- Modify: `client/members.ts` — `:83` (beside
  `membershipProfileItem`), `buildHumanMemberMap` `:112-133`,
  `getSeatedHumanMembers` `:149-173`, `HumanMemberDetail` `:242-245`,
  `getHumanMember` `:247-282`, `putMemberPii` `:305-328`
- Modify: `client/members-union.ts:146-170`
- Modify: `web-app/app/presenters/human-member-detail.ts:54-101`,
  `:281-399`
- Modify: `web-app/app/human-save-words.ts:15-54`
- Modify: `web-app/members/member-panel.ts:93-109`, `reduceSave`
  `:392`, beside `reduceProfileSave` `:431-448`, `saveHumanMember`
  `:756-842`
- Modify: `tests/member-fixtures.ts:100-158` and every test that builds
  a `HumanMember` (Step 6)
- Test: `tests/adapters-members.test.ts`,
  `tests/members-detail-reduce.test.ts`,
  `tests/human-save-words.test.ts`,
  `tests/presenter-member-detail.test.ts`,
  `tests/adapters-members-union.test.ts`,
  `tests/adapters-shared.test.ts`,
  `tests/adapters-invitations.test.ts`,
  `tests/browser/member-address.test.ts`,
  `tests/browser/member-save-conflict.test.ts`,
  `tests/browser/membership-profile.test.ts`,
  `tests/browser/removed-pii.test.ts`

**Interfaces:**
- Consumes: Task 24's `IdentityPii`, `getIdentityPii`; Task 25's
  joined `pii`.
- Produces:
  - `type MemberPii = ({ readonly present: true } & MemberPiiBody) |
    { readonly present: false }`; `HumanMember`'s constructor takes it
    in place of today's type, and `pii(): MemberPii`
  - `type HumanMemberDetail = { readonly member: HumanMember; readonly
    profileLatch: Latch; readonly piiLatch: Latch }`
  - `putMemberPii(ctx: RequestContext, id: string, pii: { readonly
    latch: Latch; readonly body: MemberPiiBody }):
    Promise<HttpMessage<MemberPiiBody>>`, a PUT on
    `organizations/:id/invitations/:membership-id/pii`
  - `reduceMemberPiiSave(current: PageState, saved:
    HttpMessage<MemberPiiBody>): PageState`, exported from
    `web-app/members/member-panel.ts`
  - `HumanMemberDraftFields` gains `email: string`;
    `HumanMemberFieldKey` gains `'email'`; `humanMemberPatchFromDraft`
    answers `HumanMemberDraft`

- [ ] **Step 1: Write the client pins** in
  `tests/adapters-members.test.ts`:
  - `:194` 'getHumanMember reads a co-member's profile for a plain
    member': `detail.member.pii()` equals `{ present: true, ...<the
    co-member's four keys> }`, and `detail.piiLatch` is the member PII
    read's message (its etag is that head's).
  - `:314` 'a member save latches the profile read it was formed
    from': the sent list is `[['PUT', <profile path>, If-Match
    <profile etag>], ['PUT', '/api/organizations/<org>/invitations/
    <name>/pii', If-Match <member PII etag>]]` (`recording-fetch.ts`).
  - `:541` 'a member save sends back the address it read' becomes 'a
    member save sends the four fields the form holds': the PUT's body
    is the draft's name, email, phone, and bio; the stored member PII
    equals it; the stored identity PII is the one seeded.
  - `:565` 'a member save over removed PII sends no address' becomes
    'a member save over a removed member PII creates it, and a second
    from the same read is 412': after `landMemberPiiRemoval`,
    `piiLatch` is `'creates'`; the save sends `If-None-Match: *` and
    lands 201; a second `putMemberPii` with the same `'creates'` latch
    rejects with a `RequestError` of status 412.
  - New, 'getHumanMember reads the session organization's member PII':
    one person seated at Stark and Wayne with a member PII each whose
    phones differ; each organization's context reads its own phone.
- [ ] **Step 2: Write the page pins.**
  - `tests/members-detail-reduce.test.ts`: 'reduceSave lands in read
    mode painting the fresh member' (`:515`) carries `piiLatch`; new,
    'a member PII save holds the head it landed': `reduceMemberPiiSave`
    in read and in edit mode sets `piiLatch` to `[saved]`, sets
    `member.pii()` to `{ present: true, ...saved body }`, and keeps the
    draft and `profileLatch`.
  - `tests/human-save-words.test.ts`: new, 'an address change alone is
    a contact change': `changedFields` of a patch that changes `email`
    alone answers `{ profile: [], contact: ['email'] }`.
  - `tests/presenter-member-detail.test.ts`: 'the edit form's Email is
    an input holding the member's address' takes the place of the
    `'editing'` leg of the loop at `:436-463`, 'the member address
    renders as escaped text when editing', whose case ends: it asserts
    no `data-member-field="email"` and no `type="email"`. The new test
    renders `HumanMemberDetailEditPresenter` over
    `makeHumanMemberAt(MARKUP_ADDRESS, ENGINEER)` and asserts an input
    `id="member-email"` with `data-member-field="email"`,
    `type="email"`, and `value="` + `ESCAPED_ADDRESS` + `"`;
    `MARKUP_ADDRESS` nowhere in the output; and no read-only Email
    text. The `'reading'` leg stands as it is.
- [ ] **Step 3: Run** the four files. Expect red: no `piiLatch` and
  no Email input, in the files that load.
  `tests/members-detail-reduce.test.ts` imports `reduceMemberPiiSave`
  before `member-panel.ts` exports it, and the edit loop runs
  `--no-check`, so that file's first red is the load failure, "The
  requested module '…/member-panel.ts' does not provide an export
  named 'reduceMemberPiiSave'", and none of its tests reports a name.
  That failure is the expected red for the file; its named reds
  (`piiLatch`, `reduceMemberPiiSave`) come after Step 4.
- [ ] **Step 4: Implement.**
  - `shared/types.ts`: `MemberPii` with a comment in the voice of
    `MembershipProfile`'s; `HumanMember` holds it; its comment on
    `membership` says the roster joins the seat's member PII.
  - `client/members.ts`: `memberPiiItem(ctx, identityId)` beside
    `membershipProfileItem`; `getSeatMemberPii`; `getHumanMember`
    reads it beside the profile, in place of its identity PII read
    (`getIdentityPii(ctx, id, body.identity_pii)`, `:271`), and
    answers `piiLatch`;
    `buildHumanMemberMap` plants `{ present: false }`;
    `getSeatedHumanMembers` maps each `IdentityPii` to `{ present:
    false }` where `deleted`, else `{ present: true, name, email,
    phone, bio }`; `putMemberPii` sends `{ ...pii.body }` under
    `pii.latch` and calls `notifyHumanMemberChanges()`. Its comment
    says what it latches; the address pinning and the unlatched branch
    go.
  - `client/members-union.ts`: `humanMemberName` and
    `humanMemberEmail` read `pii().present` where they read `deleted`;
    their roster fallbacks stay until Task 27.
  - `human-member-detail.ts`: the draft comment says the Email is an
    input whose address the save sends; `humanMemberDraftFromMember`
    reads `present`; the Edit form's Email per Decisions; the read
    mode reads `present`.
  - `human-save-words.ts`: the file's comment names the seat's member
    PII, which this organization's members read; `Patch =
    HumanMemberDraft`; `CONTACT_FIELDS` is `['name', 'email', 'phone',
    'bio']`; `changedFields` reads `present`.
  - `member-panel.ts`: `HumanState`'s two arms carry `piiLatch`;
    `beginEdit` (`:630`), which builds the editing arm from
    `profileLatch` (`:639`), carries `piiLatch` too; `reduceSave`
    copies it; `reduceMemberPiiSave` beside `reduceProfileSave`;
    `saveHumanMember` takes `name, email, phone, bio` from the patch,
    and where `changed.contact` is not empty sends
    `putMemberPii(ctx, memberId, { latch: s.piiLatch, body: { name,
    email, phone, bio } })` and holds its answer by
    `reduceMemberPiiSave` while `pageContainer === container`, as the
    profile's is held.
- [ ] **Step 5: Run** Step 3's files. Expect green.
- [ ] **Step 6: Flip every site the type change reaches.** Four kinds
  of literal change type here: a `HumanMember`'s member PII, a
  `HumanMemberDetail`, a human `PageState`, and a save's patch. Find
  the test sites by

  ```bash
  git grep -nE -e 'new HumanMember\(|\.pii\(\)|putMemberPii\(' \
      -e 'profileLatch: |changedFields\(' \
      -- tests ':!tests/ledger-fence-memory.test.ts' \
      ':!tests/pg-fence.test.ts'
  ```

  (those two files hold a `putMemberPii` of their own, over the
  door). At this plan's commit it lists 44 lines in 10 files, each
  below; flip each:
  - The fixtures that build a `HumanMember`: `makeHumanMember`
    (`tests/member-fixtures.ts:100-122`) holds `{ present: true, name,
    email, phone, bio }`; `makeRefusedHumanMember` and
    `makeUnaddressedHumanMember` hold `{ present: false }`; the inline
    ones at `tests/adapters-members-union.test.ts:761`,
    `tests/command-palette-search.test.ts:138`,
    `tests/human-save-words.test.ts:58`,
    `tests/members-detail-reduce.test.ts:518`, and
    `tests/presenter-member-detail.test.ts:121` likewise;
    `tests/presenter-members.test.ts:179` passes `member.pii()` on and
    stands.
  - The readers of `.pii()`: `tests/adapters-members-union.test.ts`
    `:338` reads `pii.present` where it reads `pii.deleted`
    (`:356-360`); `:373` asserts `bob.pii()` is `{ present: false }`
    (`:388`): the interim map reads a refused identity PII as absent,
    and `memberName` still names Bob by the roster. `:400` 'a plain
    member's map reads a co-member whose PII was removed as Member
    without PII' erases Bob's identity PII from a read of its own,
    since a member's `pii()` keeps no message: `const held = await
    getIdentityPii(adminCtx, bobId, 'held')`, then
    `deleteIdentityPii(adminCtx, bobId, held)`; it asserts `bob.pii()`
    is `{ present: false }` (`:418`), and the rest stands until Task
    27. `tests/adapters-shared.test.ts:70-73` reads `pii.present`
    where it reads `!pii.deleted`.
  - `putMemberPii`'s callers: `tests/adapters-invitations.test.ts:1666`
    'a membership write notifies both channels' sends
    `putMemberPii(ctx, id, { latch: detail.piiLatch, body: { name:
    'Renamed Member', email: '', phone: '', bio: '' } })` (`:1706-1713`);
    `detail.piiLatch` is `'creates'`, since `seedSeat` lands no member
    PII. It still counts two humans. `tests/adapters-members.test.ts`'s
    three are Step 1's.
  - The patch: `tests/human-save-words.test.ts`'s `UNTOUCHED`
    (`:26-33`) gains `email: 'hw_1@example.com'`, `makeHumanMember`'s
    address for `hw_1`; `blank` (`:62-65`) gains `email: ''`.
  - The detail and the page state: in
    `tests/members-detail-reduce.test.ts`, every human state literal
    (`kind` and `variant: 'human'`) and every `{ member, profileLatch
    }` read gains `piiLatch: 'creates'`, in the tests at `:77`, `:98`,
    `:118`, `:165`, `:195`, `:261`, `:422`, `:437`, `:452`, and `:515`.
  - `tests/adapters-members.test.ts`'s `sentPiiOf` (`:530-539`) matches
    `/identities/<id>/pii`, a path no save sends after Step 4, so its
    two callers (`:558`, in the `:541` test, and `:585`, in the `:565`
    test) would find no PUT and fail their `assert`. It matches the
    seat's door instead:
    `r.path.endsWith('/' + membershipResource(id) + '/pii')`
    (`membershipResource`, `:80`).
  - The imports that lose their last reader (`noUnusedLocals` is on):
    `IdentityPiiEntity` in `tests/member-fixtures.ts:11`,
    `tests/members-detail-reduce.test.ts:29`,
    `tests/command-palette-search.test.ts:18`,
    `tests/adapters-members-union.test.ts:46`, and
    `tests/presenter-member-detail.test.ts:10`; and `responseMessage`
    in `tests/adapters-members-union.test.ts:88`; and
    `deleteIdentityPii` in `tests/adapters-members.test.ts:46`: its
    one reader there is `:575`, in the `:565` test Step 1 rewrites to
    `landMemberPiiRemoval`. The `:400` test that Step 6 names above
    is in `tests/adapters-members-union.test.ts`, whose own
    `deleteIdentityPii` import (`:85`) keeps that reader.
  - The comment at `tests/presenter-member-detail.test.ts:430-431`,
    "The address is frozen at the PII PUT: both modes show it as
    escaped text, and no control carries it.", is false once the
    editing leg is gone from the loop: reword it to say that the
    reading mode shows the address as escaped text, and the Edit
    form's Email input holds it escaped in `value`.

  Then run `deno check --frozen api client shared server tests
  web-app` and fix what it lists; a site in a file this task does not
  name is a site this list missed.
- [ ] **Step 7: Flip the browser files** (stage 1's browser loop):
  - `tests/browser/member-address.test.ts`: `piiPath` (`:30-32`) names
    the organization's door, and its helpers read and write member PII
    there. `:164` becomes 'an organization admin edits a co-member's
    address, and the save lands in member PII': Lisa Wang's Email input
    holds her member PII's address; a new address typed and saved is
    the stored member PII's, and her identity PII is as seeded. `:194`
    becomes 'a member whose member PII holds no address saves one'
    (Review Focus 4): with her member PII's `email` set to `''`, the
    input is empty, and a save with an address lands it. `:221`
    becomes C2's pin, 'a member who removed their details opens empty,
    and a save lands and names them': her own `DELETE
    /identities/<Lisa>/invitations/<seat>/pii` (204), then the Edit
    form's four fields are empty, a name and an address typed and saved
    answer 201, and the panel's `h2` reads that name. `:248` 'a person
    on their own detail page sees their address as text' flips its
    editing leg, since the Edit form's Email is an input (Decisions)
    and Tony Stark, an organization admin, edits himself: after
    `beginEdit(page)`, in place of `assertReadOnlyAddress`, it asserts
    `document.querySelector('#member-email').value` is `ADMIN_EMAIL`
    (`page.evaluate<string>`, `assertStrictEquals`). Its reading leg,
    before `beginEdit`, stands. The test becomes 'a person on their own
    detail page sees their address as text, and an input holding it
    when editing', and the file's header comment (`:8-10`) is reworded
    to say what is true: the detail page shows the address as text
    while reading, and the Edit form's Email is an input holding it,
    which a save sends with the other three fields to the seat's
    member PII.
  - `tests/browser/member-save-conflict.test.ts:604` 'Cancel after a
    refused contact hop shows the stored phone, and the next save
    lands': `piiPath` (`:613`) is the seat's member PII on the
    organization's door, and `rewriteBehind` writes there.
  - `tests/browser/membership-profile.test.ts`: `:63` 'an edit at one
    organization leaves the other's profile' counts no PUT to the other
    organization's `…/invitations/*/pii` and none to `/identities/*`;
    `:374` 'a retry after a lost contact hop saves the member' holds and
    fails the member PII PUT (`isPiiPut`, `:334-337`, matches
    `/invitations/` and `/pii`) and reads the stored phone from the
    seat's member PII. Both tests hold by URL pattern
    (`withHeldRequests(page, urlPattern, holds, fn)`,
    `tests/browser/fixtures.ts:1465`), which pauses only the requests
    its pattern matches, and both patterns are `'*/identities/*'`, a
    path the member PII PUT no longer takes. So the `:385-386` hold
    becomes `'*/invitations/*'`: with the old pattern `hold.next()`
    waits on a request that is never paused and times out. The
    `:91-92` hold becomes `'*/api/*'`, with `isPiiPut` as it stands:
    it sees both doors, the seat's and the identity's, so its count of
    0 can fail; with the old pattern the count is 0 whatever the page
    sends, and the test passes vacuously.
  - `tests/browser/removed-pii.test.ts:90` 'no page load asks for PII
    that was removed (G46)': Step 4 makes `getHumanMember` read the
    seat's member PII, which the erase of Jessica Park's identity PII
    leaves (5b), so the `members?id=<Jessica Park>` load's panel
    probably no longer reads 'Member without PII' at this commit, and
    Step 8's run of this file would show it. The implementer first runs
    the file, by the browser loop, once Step 4 is in, reports what the
    `#member-panel h2` leg shows, and then flips that leg's `says` to
    what the page now reads. The expected reading is 'Jessica Park'.
    The Identities panel's leg ('Identity without PII'), each `Load`'s
    wait, and `:131`'s `HELD` count stay for Task 27.
- [ ] **Step 8: Run** every file Steps 1–7 name, the browser files by
  the browser loop (`member-address`, `member-save-conflict`,
  `membership-profile`, and `removed-pii`). Expect green.
- [ ] **Step 9: Commit**, subject "Edit a member's details on their
  seat". Then `./bin/test validate --syntax` and `./bin/test`; amend
  until green.

---

### Task 27: Name each member by the roster's member PII

Weight: integration. The member map takes each seat's document from
the join; no page but Identities sends another person's identity PII
request. Closes two TODO.md entries.

**Files:**
- Modify: `client/members.ts:112-184` (`buildHumanMemberMap`,
  `getSeatedHumanMembers`, `getHumanMemberMap`)
- Modify: `client/members-union.ts:20`, `:40-78`, `:130-185`
- Modify: `client/invitations.ts:83-88`, `:96`, `:115-135`
- Modify: `TODO.md:1270-1291`, `:3825-3832`
- Create: `tests/browser/member-pii-readers.test.ts`
- Modify: `tests/browser/removed-pii.test.ts`
- Modify: the tests Step 5 names

**Interfaces:**
- Consumes: Task 25's `pii`; Task 26's `MemberPii`.
- Produces: `memberPiiName(pii: MemberPii): string`, exported from
  `client/members-union.ts`. `getSeatedHumanMembers` is gone;
  `getMembers` and `getHumanMemberMap` call `buildHumanMemberMap`.
  `makeHumanMemberWithoutPii(id: string): HumanMember`, exported from
  `tests/member-fixtures.ts` in place of `makeRefusedHumanMember`.

- [ ] **Step 1: Write the page pin**
  `tests/browser/member-pii-readers.test.ts`: 'no page but Identities
  asks for another person's identity PII'. For Tony Stark
  (`withAdminPage`) and for Sarah Chen (`withMemberPage(browser,
  SECOND_EMAIL, …)`), record requests (`recordRequests`) over each load
  of `dashboard`, `members`, `members?id=<Jessica Park>`,
  `invitations`, `ideas`, `projects`, `workbox`, `flow-detail` and
  `flow-stats` on the Onboarding flow (`flowIdNamed(origin,
  ONBOARDING)`), and the palette opened on the dashboard as
  `removed-pii.test.ts:131` opens it; each load waits for
  `page.ready(key)` and then `QUIET_MS`, 500. Assert that every sent
  path matching `^/api/identities/([^/]+)/pii$` names the reader's own
  identity: the list of others' is `[]`.
- [ ] **Step 2: Flip the G46 pins** in
  `tests/browser/removed-pii.test.ts`. `:90` 'no page load asks for
  PII that was removed (G46)': each `Load` names the read it waits on
  (Decisions); the Members panel on Jessica Park reads 'Jessica Park',
  her member PII's name, which the erase leaves (5b), as Task 26's
  Step 7 already flipped it; the Identities panel still reads
  'Identity without PII'. `:131` 'the palette asks
  for no PII that was removed (G46)': `sentTo(requests.sent,
  HELD).length` is 0, beside `REMOVED`'s 0.
- [ ] **Step 3: Run** both by the browser loop. Expect red: `:131`'s
  `HELD` count, since the map reads each seat's identity PII, and
  each `Load`'s new wait. `:90`'s Members panel leg is already green
  from Task 26, so it is no part of this red.
- [ ] **Step 4: Implement.**
  - `buildHumanMemberMap` builds each member's `MemberPii` from the
    row's `pii` (`{ present: true, ...pii }`, or `{ present: false }`
    where the row carries none) in its one pass, and its comment says
    so. Delete `getSeatedHumanMembers`; `getHumanMemberMap` and
    `getMembers` call `buildHumanMemberMap(<human seats>)`. Drop
    imports that lose their reader (`getIdentityPii` from
    `client/members.ts`).
  - `memberPiiName` per Decisions. `membershipReadName` answers
    `memberPiiName` of the row's `pii`; `humanMemberName` answers
    `memberPiiName(member.pii())`, its roster branch gone;
    `humanMemberEmail` reads `member.pii()` alone: present where
    `present` and the address is not `''`.
  - `sentViewOf` reads `row.pii` per Decisions. The comment above
    `SentInvitation` (`client/invitations.ts:83-88`), "The invitee's
    address is joined from live PII when the slot holds one; erasure
    omits it.", is false once the row's `pii` carries it: reword it to
    "The invitee's address is joined from the seat's member PII when
    the seat holds one; a removed member PII omits it."
- [ ] **Step 5: Flip the memory tests.**
  - `tests/adapters-members-union.test.ts`: `:210` and `:228` name
    'Sarah Test' through the join (her seat's member PII by
    `seedHumanMember`); `:259` 'getMembers on a schema-only db is the
    seated root admin' stands (`seedSeat` lands no member PII); `:282`
    becomes 'memberName degrades visibly when a seat holds no member
    PII'; `:338` becomes 'getMembers names each member by the roster's
    member PII; a removed one reads Member without PII'
    (`landMemberPiiRemoval`); `:373` becomes 'a plain member's map
    names a co-member by the roster's member PII and sends no PII
    request': `bob.pii()` is `{ present: true, ...<his four keys> }`,
    and no sent path ends `/pii`; `:400` becomes 'a plain member's map
    reads a co-member whose member PII was removed as Member without
    PII': `landMemberPiiRemoval(db, <the seat's organization>, bobId)`
    in place of Task 26's identity PII erase; `bob.pii()` is `{
    present: false }`; `'pii' in bob.membership.body().toValue()` is
    `false`, in place of the `invitee_name` assertion (`:419-422`),
    a key Task 28 takes off the type; `memberName` reads
    `MEMBER_WITHOUT_PII_NAME`. `:488` re-seats Lisa with her member
    PII and names her 'Lisa Leaver' again; `:734` becomes
    'humanMemberEmail reads the member PII, else nothing':
    `makeHumanMember('u1', 'A')` reads `{ present: true, address:
    'u1@example.com' }`, and `makeHumanMemberWithoutPii('hw_9')` and
    `makeUnaddressedHumanMember('hw_8', 'Ann Lee')` read `{ present:
    false }`.
  - The comment at `tests/member-fixtures.ts:50-54`, "The display name
    lives with the kind — ai_members.name, identity_pii.name.", is
    false once a human is named by the roster's member PII: reword it
    to "The display name lives with the kind — ai_members.name, or the
    seat's member PII name."
  - The fixtures (`tests/member-fixtures.ts:124-158`):
    `makeRefusedHumanMember` becomes `makeHumanMemberWithoutPii(id:
    string): HumanMember` (Decisions), a member with no member PII:
    `new HumanMember(memberParentEntity(id, 'human'), { present: true,
    ...humanDetail() }, { present: false }, seatedMembership(id,
    'person'))`, its membership joining no `pii` and no `invitee_*`
    key. `makeUnaddressedHumanMember(id, name)` holds `{ present: true,
    name, email: '', phone: '', bio: '' }`, and its membership is
    `seatedMembership(id, 'person')` too, its `invitee_name` gone. Each
    caller of `makeRefusedHumanMember` below moves to it.
  - `tests/command-palette-search.test.ts`: `buildMembershipMessage`
    (`:84-103`) joins `pii` in place of its `invitee_*` spread
    (`:91`); `:438` and `:504` read 'Carol Smith' and her address from
    it; `:452` 'membershipToSearchItem names a deleted member' is a row
    with no `pii`. `:427` 'humanMemberToSearchItem names a co-member
    whose PII read was refused by the roster's name' becomes
    'humanMemberToSearchItem names a member with no member PII Member
    without PII': `humanMemberToSearchItem(makeHumanMemberWithoutPii(
    'u1')).title` is `MEMBER_WITHOUT_PII_NAME`. It pins
    `humanMemberToSearchItem`'s absent branch; `:452` pins
    `membershipToSearchItem`'s, another function.
  - `tests/presenter-member-detail.test.ts`: `:217` 'a co-member whose
    PII read was refused reads by the roster's name, read and edited'
    becomes 'a member with no member PII reads Member without PII, read
    and edited': over `makeHumanMemberWithoutPii('hw_9')`, both modes
    hold `MEMBER_WITHOUT_PII_NAME`. `:241` becomes 'a co-member's panel
    shows the absence mark where the seat holds no address' with its
    unaddressed leg alone. `tests/presenter-members.test.ts:135`
    becomes 'a member with no member PII reads Member without PII':
    over `makeHumanMemberWithoutPii('hw_9')` the list holds
    `MEMBER_WITHOUT_PII_NAME` and no `hw_9@example.com`; `:153` 'a
    co-member the roster joined no address to reads the absence mark'
    becomes 'a member whose member PII holds no address reads the
    absence mark', over `makeUnaddressedHumanMember` as it stands.
    `tests/presenter-misc.test.ts:505` 'buildNodePanel names a
    co-member whose PII read was refused by the roster's name, in name
    order' becomes 'buildNodePanel names a member with no member PII
    Member without PII, in name order': humans
    `[makeHumanMemberWithoutPii('hw_2'), makeHumanMember('hw_1', 'Ada',
    'L')]` (the file's own `makeHumanMember`, `:160`); both are drawn,
    and 'Ada L' comes before `MEMBER_WITHOUT_PII_NAME`.
  - `tests/adapters-members.test.ts:626` 'buildHumanMemberMap takes
    the seats in grant order': its rows carry `pii`.
  - `tests/adapters-invitations.test.ts`: `:1002` 'sent invitations
    list the active org pending only' reads `inviteeEmail
    'sarah@x.com'` from the seat's `pii`; `:1085` 'the sent view omits
    the email when PII is deleted' becomes 'the sent view keeps the
    typed address when identity PII is erased' (5b): a pending seat's
    document takes no removal. Its omission branch keeps a pin, since
    a revoked seat whose person removed their member PII (B1) carries
    no `pii`: new, after it, 'the sent view omits the address of a
    revoked seat whose member PII was removed': Tony's
    `postInvitation(tony, 'sarah@x.com')`, his pending row from
    `getSentInvitations(tony, 'pending')` revoked by
    `postInvitationRevocation(tony, row)`; `getSentInvitations(tony,
    'revoked')` holds one row whose `inviteeEmail` is `'sarah@x.com'`
    (a revoked row carries the pending-era document whole); then
    `landMemberPiiRemoval(db, WAYNE, SARAH)`, and
    `getSentInvitations(tony, 'revoked')` holds one row, with
    `'inviteeEmail' in` it `false`.
  - The completeness check. Two greps:

    ```bash
    git grep -nE -e 'getSeatedHumanMembers|invitee_name|invitee_email' \
        -e 'makeRefusedHumanMember|makeUnaddressedHumanMember' \
        -- client web-app/app web-app/members tests
    git grep -lE -e 'getMembers\(|getMemberMap\(|getHumanMemberMap\(' \
        -e 'getHumanMembers\(|memberName\(|humanMemberName\(' \
        -e 'humanMemberEmail\(' -- tests ':!tests/browser'
    ```

    The first lists, beside the sites above and the source lines Step
    4 changes, only the server expectations (`api-*`, `drift-roster`,
    `http-fixtures`, `invitation-*`), whose keys Task 28 drops. The
    second lists six files: `adapters-members-union`, above;
    `adapters-members`, whose named members are `seedHumanMember`'s;
    and `adapters-service-members`, `adapters-shared`,
    `adapters-system-identity`, and `member-list-scope`, which read ids
    or a `seedHumanMember` name. Then run `deno check --frozen api
    client shared server tests web-app` and fix what it lists
    (`noUnusedLocals` names each import that loses its reader).
- [ ] **Step 6: Close the two TODO.md entries** this task finishes,
  deleting each whole: "A plain member's page asks for PII it is
  refused." (`TODO.md:1270-1291`) and "Roster map mints `{ deleted:
  true }` before the PII fill" (`:3825-3832`).
- [ ] **Step 7: Run** every file Steps 1–5 name. Expect green.
- [ ] **Step 8: Commit**, subject "Name each member by the roster's
  member PII". Then `./bin/test validate --syntax` and `./bin/test`;
  amend until green.

---

### Task 28: Drop identity PII from the roster join

Weight: mechanical. The contract: nothing reads the three keys.

**Files:**
- Modify: `api/invitations-domain.ts:96-106` (imports), `identityKindJoin`
  `:604-668`, delete `seatedIdentityPiiHistories` `:685-695`,
  `selectOrganizationMemberships`, `getInvitationOnOrganizationNest`
- Modify: `api/derive-identity-spine.ts:161`, `:180` (no `export`)
- Modify: `shared/types.ts:1418-1432`
- Modify: `tests/http-fixtures.ts:445-497`,
  `tests/drift-roster.test.ts:26`, `:127-159`, and each expectation
  Task 25 left with the three keys
- Modify the rows typed `MembershipReadEntity` (Step 4):
  `tests/member-fixtures.ts:82-98`, `tests/adapters-members.test.ts:
  631-641`, `tests/command-palette-search.test.ts:84-103`, `:155-165`,
  `tests/members-detail-reduce.test.ts:540-549`,
  `tests/presenter-member-detail.test.ts:141-150`
- Modify: `tests/api-pii-tombstone.test.ts:610-652`
- Regenerate: `web-app/api-documentation/`

**Interfaces:**
- Produces: `MembershipReadEntity = MembershipEntity & {
  identity_kind: IdentityKind; pii?: MemberPiiBody; profile?: …;
  latest_delivery?: … }`; `identityKindJoin(heads, kinds, memberPiis,
  profiles, deliveries)`.

- [ ] **Step 1: Confirm no reader, and list the sites.** In the
  sources:

  ```bash
  git grep -nE 'identity_pii|invitee_name|invitee_email' -- client \
      web-app shared api/member-names.ts api/membership-search.ts \
      ':!web-app/api-documentation/samples'
  ```

  lists only `shared/types.ts`: the three fields (`:1427-1429`) and
  four comments that name the `identity_pii` store (`:453`, `:513`,
  `:652`, `:666`). `:453` and `:513` are true as they stand and are
  left; Step 4 rewords `:652` and `:666`. A line in `client/` or `api/` is a
  reader Tasks 25–27 left; stop and report it. In the tests:

  ```bash
  git grep -nE 'identity_pii|invitee_name|invitee_email' -- tests \
      ':!tests/db-table-names.test.ts' \
      ':!tests/drift-identities.test.ts' \
      ':!tests/errors-postgres.test.ts'
  ```

  (those three name the `identity_pii` table) lists each site Steps 2
  and 4 change, and six that name the identity PII store or route
  and stay: `api-identities-create:40`, `api-invitations-fence:188`,
  `head-reads-identity:66`, `mock-data-pairs:142`,
  `pin-invitation-client-rehome-parity:27`, and `validators:85`.
  `tests/member-fixtures.ts:53` names `identity_pii.name` until Task
  27 rewords it, so it is no seventh line.
- [ ] **Step 2: Flip the expectations first**, so the run is red: drop
  `identity_pii`, `invitee_name`, and `invitee_email` from
  `membershipJoinReader`, `withIdentityKind`, `invitationRow`
  (`tests/invitation-surfaces.test.ts:231-255`), `seat()` (`:468-479`),
  `assertJoined` and `assertDelivered`
  (`tests/invitation-pii-read-transaction.test.ts:295-305`,
  `:427-437`; its key list is `['identity_kind', 'latest_delivery',
  'pii']`), `tests/api-memberships.test.ts` `:489-497`, `:1636-1648`,
  `:1692-1700`, `tests/api-memberships-query.test.ts:437-453`, and
  `tests/api-invitation-address.test.ts:792-806`. `:643` 'the address
  joined is the live one, and an invitee with none carries no address'
  becomes 'the address joined is the seat's member PII, and an
  identity PII rewrite moves none': its `piiReplaced` rewrites
  identity PII and each row's `pii.email` is the typed address.
  `assertDelivered`'s `!('invitee_name' in joined)`
  (`tests/invitation-pii-read-transaction.test.ts:432`) goes: the key
  list says it. `assertOutside` holds by the member PII heads alone,
  which Task 25 counts in `piiReads` and `bodyReads`, once the join
  reads no identity PII history. `withIdentityKind` drops
  `deriveIdentityPiiOf`, and `tests/drift-roster.test.ts:26` its
  import, which loses its last reader (`noUnusedLocals`);
  `tests/http-fixtures.ts` keeps its import, which `:425` reads.
  `tests/api-pii-tombstone.test.ts:610` 'a removed PII reads absent on
  its identity and its seat, and held PII reads held' keeps its
  identity half (`:623-639`) and flips its seat half (`:640-652`),
  since no seat joins presence: it becomes 'a removed identity PII
  reads absent on its identity, held PII reads held, and the roster
  still names its person', and the seat half reads the same
  `memberships/?state=accepted` parts as `partBodiesOf<{ identity_id:
  string; pii?: MemberPiiBody }>` and asserts Jessica Park's part
  carries `pii` whose `name` is `'Jessica Park'`, her seeded member
  PII's, which the erase leaves (5b). The removed seat comment at
  `tests/adapters-invitations.test.ts:234-242` names `pii`.
- [ ] **Step 3: Run** the files Step 2 names. Expect red: each row
  still carries the three keys.
- [ ] **Step 4: Remove them.** `identityKindJoin` loses its `pii`
  parameter and the three keys, and its comment says what it joins;
  both callers stop reading identity PII histories;
  `seatedIdentityPiiHistories` goes; `identityPiiHistories` and
  `identityPiiFromHistories` lose `export`; drop each import that
  loses its reader (`deno check` names them). `MembershipReadEntity`
  and its comment say a row carries its kind, its seat's member PII,
  its profile, and a pending row its latest delivery. Two comments in
  `shared/types.ts` name a store that no longer names a member:
  `:652`, "the display name lives with the kind (ai_members.name,
  identity_pii.name)", says "(ai_members.name, or the seat's member PII
  name)", and `:666`, "Contact PII (name/email/phone/bio) lives in
  identity_pii.", says "Contact PII (name/email/phone/bio) lives in the
  seat's member PII." With the type,
  each object literal passed to `responseMessage<MembershipReadEntity>`
  that names one of the three keys is an excess-property error
  (`responseMessage<T>(body: T)`,
  `tests/fixtures/response-message.ts:7-11`); each drops them:
  `seatedMembership` (`tests/member-fixtures.ts:96`, its
  `identity_pii`; Task 27 left `makeHumanMemberWithoutPii` and
  `makeUnaddressedHumanMember` joining nothing more),
  `tests/adapters-members.test.ts:640`,
  `tests/command-palette-search.test.ts:100` and `:164`,
  `tests/members-detail-reduce.test.ts:548`, and
  `tests/presenter-member-detail.test.ts:149`. Then run `deno check
  --frozen api client shared server tests web-app` and fix what it
  lists; a site Step 1's greps did not list is one this task missed.
- [ ] **Step 5: Run** Step 3's files. Expect green. Regenerate and
  check the documentation (Task 25, Step 8): the four samples lose the
  three keys.
- [ ] **Step 6: Commit**, subject "Drop identity PII from the roster
  join". Then `./bin/test validate --syntax` and `./bin/test`; amend
  until green.

---

### Task 29: Name an inviter by their seat's member PII

Weight: judgment. The inviter read judges the inviter's seat (G3) and
the document by H1, with the invitee as its reader.

**Files:**
- Modify: `api/invitations-domain.ts:564-596`
  (`getInvitationInviterOnIdentityNest`)
- Modify: `web-app/app/api-documentation-answers.ts:738-748`,
  `:1012-1020`
- Modify: `AGENTS.md:803` if its line moves (Step 8)
- Modify: `tests/api-invitation-names.test.ts:75-109`, `:199-208`,
  `:562-860`
- Modify: `tests/adapters-invitations.test.ts:175-207`, `:654-680`
- Modify: `tests/invitations-page.test.ts:67-90`, `:102-127`, `:193-230`
- Modify: `tests/api-documentation-answers.test.ts:311-328`
- Modify: `tests/pg-races.test.ts:1025-1041`, and a race
- Regenerate: `web-app/api-documentation/`

**Interfaces:**
- Consumes: `memberPiiServes`; `MEMBERSHIP_VIEW_STATES`
  (`api/membership-gate.ts:56-59`); `membershipNameOf`,
  `membershipProfilePathOf`, `PII_DOCUMENT_NAME`;
  `pausedAfterSeatRead(inner, name, 'transaction')`.
- Produces: the read's answers, by the inviter's seat in the inviting
  organization and its member PII head (spec table):

  | Inviter's seat | Live | Never written | Removed |
  |---|---|---|---|
  | accepted | 200 | 404 | 410 |
  | removed | 200 | 404 | 410 |
  | pending, declined, revoked, none | 404 | 404 | 404 |

  A live document `memberPiiServes(head, false)` refuses is 404. The
  404 is `Not found: inviter/<name>`; the 410 `Gone: inviter/<name>`.
  In tests: `invitationFrom(organization: string, inviter: Id, email:
  string): Promise<Request>`, which signs its POST with the
  inviter's own token, `claimToken({ sub: inviter, organization,
  organizations: [organization], roles: ['admin:' + organization] })`
  (`tests/token-fixtures.ts:100`), since `organizationToken` mints
  `admin:` for Tony alone and any other inviter's POST would be 403;
  `tests/pg-races.test.ts` imports `claimToken` beside
  `organizationToken` from `./token-fixtures.ts`. `invitationTo`
  passes Tony's id (`XXZruirZyAOoRpNxaDnpSA`).

- [ ] **Step 1: Flip the inviter's memory pins** in
  `tests/api-invitation-names.test.ts`. `seedWorld` lands
  `landMemberPii(db, STARK, PEPPER, { name: 'Pepper Potts', email:
  PEPPER_EMAIL, phone: '', bio: '' })`; `piiHead` reads the seat's
  member PII head (`membershipProfilePathOf(membershipNameOf(STARK,
  identity))`, `PII_DOCUMENT_NAME`).
  - `:575` 'the invitee reads who invites them': its etag and
    `requester-identity-id` are that head's; the body is `{ id:
    PEPPER, name: 'Pepper Potts' }`.
  - `:598` 'a bio edit keeps the body and moves the tag': the edit is
    Pepper's `PUT /organizations/STARK/invitations/<her seat>/pii`
    with the four keys and `If-Match` of the head.
  - `:643` 'an inviter's removed details answer 410': the removal is
    Pepper's `DELETE` on that door; the read is 410 `Gone:
    inviter/<name>`, the organization read 200.
  - `:665` 'an inviter with no details answers 404' stands: `seedSeat`
    lands no member PII.
  - `:698` 'a demoted or removed inviter is still named' stands, and a
    new test follows it, 'a removed inviter invited again is named
    once they accept': after Pepper's removal, Tony invites
    `PEPPER_EMAIL` (201) and the read is 404; Pepper declines on her
    door and it is 404; Tony invites her again and revokes, and it is
    404, and after her own `DELETE /identities/PEPPER/invitations/
    <seat>/pii` (204) still 404; Tony invites her again, she accepts
    with `acceptBodyWith(ANSWERED_AT, { name: 'Virginia Potts', email:
    PEPPER_EMAIL, phone: '', bio: '' })`, and the read names her
    'Virginia Potts'. No answer's body holds `name: ''`.
  - New, 'an inviter whose removed seat holds the pending-era
    document answers 404' (H1): `landMembership(db, STARK, PEPPER,
    'removed', 'admin', AT)` and `landMemberPii(db, STARK, PEPPER, {
    name: '', email: PEPPER_EMAIL, phone: '', bio: '' })` past the
    doors; the read is 404 `Not found: inviter/<name>`.
  - `:717` 'an inviter's empty name is served as stored' is deleted:
    no door writes a member's document with an empty name, and the
    read serves none (design, stage 2 flips).
  - `:760` 'an inviter minted by an invitation is named' names Rhodey
    `ACCEPT_PII.name`, the name his accept sent.
  - `:780` 'an inviter's name set with a first password is served'
    becomes 'an inviter's first password leaves the name their accept
    sent': 'James Rhodes' is his identity PII's, and the read names him
    `ACCEPT_PII.name` (5b).
  - `:826` 'a resend by a second organization admin names the first'
    stands; `:914` and `:935` read 200 with the fixture's document.
- [ ] **Step 2: Flip the client's.** `tests/adapters-invitations.test.ts`
  `seedRows` (`:175-207`) lands Tony's member PII at both
  organizations, `{ name: 'Tony', email: 'demo@example.com', phone:
  '', bio: '' }`; `:654` reads `{ id: TONY, name: 'Tony' }`; `:667` 'an
  inviter's removed details throw 410' removes Tony's Wayne member PII
  on the organization's door in place of `eraseIdentityPii`.
  `tests/invitations-page.test.ts`: `seedWorld(tonyName)` lands Tony's
  member PII at Stark and Wayne with that name; `:193` 'a 404 or 410
  leaves that row's name absent' removes those two documents in place
  of the identity PII `DELETE`; `:220` 'an empty name sets no key'
  takes its empty name from a stand-in `/inviter` answer, 200 `{ id:
  TONY, name: '' }`, since no stored state makes the read serve one:
  `answering(db, suffix, status, body: unknown)` takes the body its
  callers pass, `{ error: 'stand-in ' + String(status) }` at `:209`
  and `:197`.
- [ ] **Step 3: Run** both files and `api-invitation-names`. Expect red
  where the read names by identity PII.
- [ ] **Step 4: Implement.** In the one `readTransaction`: the
  standing invitation, then `readHead(view, membershipNameOf(
  organizationId, inviterId))`, then, only where that seat's state is
  in `MEMBERSHIP_VIEW_STATES`, the seat's member PII head. After it, a
  null seat, a seat in another state, a null document, or a document
  `memberPiiServes(document, false)` refuses throws
  `EntityNotFoundError('inviter', name)`; otherwise the selection
  stands as today's, with the member PII head. Its comment names G3
  and why the seat is judged before the document is read. The
  documentation's 404 comment and words become:

  ```
  // An invitation's names are served only while it is pending and
  // unexpired, so any other invitation is 404 as an unknown id is;
  // so is an inviter whose seat in the inviting organization is not
  // accepted or removed, or holds no member's details.
  'No pending, unexpired invitation has this id, the membership'
      + ' names another identity than the path\'s, or the inviter'
      + ' holds no member\'s details in the inviting organization.'
      + ' Use the id of a pending, unexpired invitation the listing'
      + ' returns.'
  ```

  The 410's comment (`:1012`) reads "An invitation's inviter whose
  member PII in the inviting organization is a DELETE head is 410.",
  and its words (`:1019`) change too. 'The inviter removed their
  details.' is no longer true of every 410: an organization admin's
  DELETE on the organization's door removes the details of an
  accepted or a removed seat (B1), the inviter's among them. The
  words become:

  ```
  return stated(HTTP_GONE, 'The inviter\'s details in the'
      + ' inviting organization were removed.');
  ```

  `tests/api-documentation-answers.test.ts` pins both:
  `INVITER_NOT_FOUND_LINE` (`:311-314`) is the new 404 sentence, and
  the `goneLineOf(INVITATION_INVITER_PATTERN)` assertion (`:325-328`)
  expects the new 410 sentence, "The inviter's details in the
  inviting organization were removed."
- [ ] **Step 5: Run** Step 3's files and `api-documentation-answers`.
  Expect green. Regenerate and check the documentation.
- [ ] **Step 6: Write the race,** red, in `tests/pg-races.test.ts`:
  `invitationFrom` per Interfaces, built as `invitationTo` is built
  today (`:1025-1041`) but signed by the inviter's `claimToken`, with
  `invitationTo` now calling it with Tony's id, and the file's
  `claimToken` import added; 'an inviter read under an
  invitation of the removed inviter answers 404'. A person (Pepper's
  part) seated admin with a member's document invites an invitee with
  an identity of their own (`seedPersonIdentity`); the inviter's seat
  is landed removed; `racedUnderPause(PAUSED_READ, (inner) =>
  pausedAfterSeatRead(inner, inviterSeat, 'transaction'), (paused) =>
  handleRequest(paused, req('GET', '/identities/<invitee>/invitations/
  <name>/inviter', await reachableToken(invitee, []))), async () =>
  door.handle(db, await invitationTo(ORGANIZATION, inviterAddress)))`;
  the racing answer is 201 and the paused one 404 `{ error: 'Not
  found: inviter/<name>' }`.
- [ ] **Step 7: Commit** (red at Postgres) with the subject "Name an
  inviter by their seat's member PII", run `./bin/test validate
  --syntax`, then `./bin/test postgres`, and amend until green.
- [ ] **Step 8: Keep AGENTS.md's cite true.** Run `grep -rnE
  "['\"]node:|\bprocess\b" web-app/app/*.ts server/ api/ shared/ | wc
  -l`: 22 at this plan's commit, and it stays 22. Where `grep -n
  'The process cannot' web-app/app/api-documentation-answers.ts` names
  a line other than 1268, `AGENTS.md:803` names that line, amended into
  this commit. Then `./bin/test`; amend until green.

---

### Task 30: Show a co-member's phone and bio to every member

Weight: mechanical. Word 1: every member reads a co-member's phone and
bio, which member PII serves them.

**Files:**
- Modify: `web-app/app/presenters/human-member-detail.ts:281-340`
- Test: `tests/presenter-member-detail.test.ts:581-613`,
  `tests/browser/membership-profile.test.ts:530`

- [ ] **Step 1: Flip the pins.** `:581` 'a plain member's panel draws
  no Phone and no Bio for a co-member' becomes 'every reader's panel
  draws a member's Phone and Bio': for `PLAIN_CO_MEMBER` and the two
  other readers, the read mode matches `/Phone<\/p>/`, `/555-0100/`,
  and `/>Bio<\/p>/`. `tests/browser/membership-profile.test.ts:530` 'a
  plain member opens a co-member and themselves' finds Jessica Park's
  Phone and Bio labels and her seeded member PII's phone
  (`api/mock-data*.ts`).
- [ ] **Step 2: Run** both. Expect red.
- [ ] **Step 3: Implement.** `buildReadonlyPersonalInfoBody` draws
  Phone and Bio for every reader; `readsPii` goes, and so does the
  `removal` parameter, which only `readsPii` reads
  (`human-member-detail.ts:281-340`), with its argument at the caller
  (`:497-500`); `noUnusedParameters` refuses it left behind. Its
  comment (`:276-279`) says every reader reads a member's phone and
  bio, which the seat's member PII serves them, in place of the
  `authorizeIdentityPii` rule.
- [ ] **Step 4: Run** both. Expect green.
- [ ] **Step 5: Commit**, subject "Show a co-member's phone and bio to
  every member". Then `./bin/test validate --syntax`.

---

### Task 31: Document the member PII readers in API.md

Weight: mechanical. Each passage says what Tasks 25–29 make true. Line
numbers are this plan's commit's.

- [ ] **Step 1:** `## QUERY`, `:480`: the memberships search matches a
  member's `pii.name` and `pii.email` as the join serves the caller,
  so a plain member's matches no pending-era address. `:486-492`: a
  member matches by their member PII's name and address, and the idea
  and submission match (`:488-489`) names members by `memberNamesOf`,
  whose names are member PII's.
- [ ] **Step 2:** Member PII composition, `:877-881`: the judgment
  serves the organization's door, the organization nest's joins, and
  the inviter read.
- [ ] **Step 3:** The invitee's two name reads, `:1191-1198`: the
  inviter is named by their member PII in the inviting organization;
  404 where that seat is pending, declined, or revoked, where there is
  none, or where it holds no document or a pending-era one; 410 where
  the seat is accepted or removed and the document is a DELETE head; a
  removed inviter is named while their seat is removed and, invited
  again, once they accept; the read never serves `name: ''`.
- [ ] **Step 4:** The organization-nest joins, `:1205-1226`: one key,
  `pii`, the seat's member PII whole where its head is a live PUT,
  absent otherwise, and absent for a reader who is not an organization
  admin where it is the pending-era document; a pending, declined, or
  revoked row, which an organization admin alone reads, carries the
  pending-era document whole; `pii` rides the three reads and the
  organization QUERY's people parts, beside `profile`.
- [ ] **Step 5: Commit**, subject "Document the member PII readers in
  API.md". Then `./bin/test validate --syntax`.

---

### Task 32: Correct ARCHITECTURE.md for the member PII readers

Weight: mechanical.

- [ ] **Step 1:** `## Identity and memberships`, the joins,
  `:1088-1105`: the join carries `pii`, by H1, and no page asks
  `identities/:id/pii` for a seat. The no-oracle reason moves to the
  pending-era document, whose name is empty for every invitee, a new
  address and an account alike.
- [ ] **Step 2:** `:1117-1127`: every roster read joins the seat's
  member PII as `pii`, beside its profile.
- [ ] **Step 3:** `:1148-1154`: the inviter is named by their member
  PII in the inviting organization, only where that seat is accepted
  or removed (G3).
- [ ] **Step 4:** The address freeze, `:1331-1334`: the Members Edit
  form's Email is an input that writes the seat's member PII, and the
  invitations view joins `pii.email`, the typed address, since a
  pending seat's member PII takes no write. `:1336-1344` names the
  Members Edit form as where an organization admin replaces it.
- [ ] **Step 5:** `## A response is one unit`, `:1478-1480`: the join
  serves the member PII whole too; the inviter read's `{ id, name }`
  is the rule's one named exception.
- [ ] **Step 6: Commit**, subject "Correct ARCHITECTURE.md for the
  member PII readers". Then `./bin/test validate --syntax`.

---

### Task 33: Walk the member PII readers in TEST-PLAN.md

Weight: mechanical. Cases take the file's form: `- [ ] **G52**
<steps>. PASS: <outcome>.`, then `Pin:` lines at a seven-space
continuation (G50, `:7477-7489`).

- [ ] **Step 1: Correct the passages.**
  - Members list, `:6500-6518`: names and addresses come from the
    `pii` the roster joins, with no PII request; `:6511-6516` stands.
    G13, `:6583-6618`: humans match on their member PII's name and
    address, and a plain member matches no pending-era address.
  - V8, `:7021-7027`: the address is `pii.email`; the view's `pii`
    holds an empty name; the absence marker clause goes, since a
    pending seat's document takes no removal. Its pin, `:7074-7077`,
    decides the views join the pending-era document.
  - G19, `:7344-7354`: the panel reads and writes the seat's member PII
    on `…/invitations/:membership-id/pii`. G20, `:7375-7377`: Email is
    an input; its pin, `:7394-7400`, cites Task 26's new names for the
    two tests it cites now: 'an organization admin edits a co-member's
    address, and the save lands in member PII' and 'a member whose
    member PII holds no address saves one'; and its parenthesis says
    they decide that Email is an input holding the seat's address, empty
    where there is none, and that a save sends it. G21, `:7427-7430`,
    AA9, `:1041-1042`, AA41, `:1718-1731`, and G41, `:7971-8004`: the
    contact hop is the member PII PUT. AA41's pin (`:1727-1730`) cites
    'an organization admin edits a co-member's address, and the save
    lands in member PII' in place of 'an organization admin sees a
    co-member address as text and a name save keeps it', and says it
    decides that a save lands the address in the seat's member PII.
  - G46, `:7648-7654`: no seat joins presence; Members names Jessica
    Park by her member PII; its pin, `:7663-7666`, cites Task 28's new
    name for the test it cites now, 'a removed identity PII reads
    absent on its identity, held PII reads held, and the roster still
    names its person', and says it decides the identity half and that
    the roster names the person; its other two pins stand;
    `:7696-7698` names `getIdentityPii`, which only the
    Identities page and the accept form call.
  - G50, `:7480-7482`: PASS: the panel shows the person's name, email,
    phone, title, department, bio, and strengths; no Edit, no Remove.
    Its pin names Task 30's 'every reader's panel draws a member's
    Phone and Bio'.
- [ ] **Step 2: Add the cases** after G51 (`:7501`):
  - G52: Riley accepts an invitation with a name of their own; Members
    lists Riley by it. Pin: `tests/api-invitation-accept-pii.test.ts`
    'the accepted details are stored in the seat's member PII and in
    no other response'.
  - G53: As Tony Stark, open Members at Stark Industries, then at Wayne
    Enterprises, and open Tony at each: the phones differ. Pin:
    `tests/adapters-members.test.ts` 'getHumanMember reads the session
    organization's member PII'.
  - G54: As Tony, edit Lisa Wang's Email on Members and save: the row
    and the panel show the new address; Identities shows the old one.
    Pin: `tests/browser/member-address.test.ts` 'an organization admin
    edits a co-member's address, and the save lands in member PII'.
  - G55 (C2): Lisa removes her own details on her door (a request; no
    page offers it, W1); Members reads "Member without PII"; Tony opens
    her Edit form, finds four empty fields, types a name, and saves:
    Members names her by it. Pin: `tests/browser/member-address.test.ts`
    'a member who removed their details opens empty, and a save lands
    and names them'; `tests/api-member-pii-own.test.ts` 'an
    organization admin's PUT over a member's own removal lands, and the
    member may remove again'.
  - 5b rides G46, with no case of its own: G46 erases Jessica Park's
    identity PII, and its PASS says Members at Stark Industries, her
    one organization, still names her by her seat's member PII. G46
    takes the pins `tests/browser/removed-pii.test.ts` 'no page load
    asks for PII that was removed (G46)' and
    `tests/api-member-pii.test.ts` 'erasing identity PII leaves every
    member PII as it was'.
- [ ] **Step 3: Commit**, subject "Walk the member PII readers in
  TEST-PLAN.md". Then `./bin/test validate --syntax`.

---

### Task 34: Correct TODO.md for the member PII readers

Weight: mechanical. Corrections only; Task 27 closed this stage's two
entries, and the stage adds none.

- [ ] **Step 1:** "Unify the three member kinds" (`:143-189`): a human
  is the membership plus its member PII (`pii`) (`:146-148`), and the
  join for `human` (`:168`) is to member PII. Its rank, 4 · III · C3,
  stands.
- [ ] **Step 2:** "Gate the PII PUT on a live identity document"
  (`:500-515`): the roster views leave the readers that cannot see it
  (`:506-508`). Rank 1L · I · C1 stands.
- [ ] **Step 3:** "A rename does not reach an invitee's open card"
  (`:2117-2133`): the inviter's name is their member PII's, and its
  write rings the organization and the seat's identity
  (`:2118-2120`). Rank 2 · IV · C2 stands.
- [ ] **Step 4:** "A verified change of a person's address"
  (`:2622-2643`): the Members detail edits the seat's member PII
  address, which signs nobody in, and the identity's stays frozen
  (`:2625-2626`; `:2638-2639` follows ARCHITECTURE.md). Rank 3 · II ·
  C2 stands.
- [ ] **Step 5:** "Gone for every document" (`:416-458`): `putMemberPii`
  sends `'creates'` where the page read none, so it leaves the list
  of singleton writes that send no conditional (`:433-435`). Rank 1 ·
  VII · C2 stands.
- [ ] **Step 6:** "One strong `etag` serves projections that differ by
  reader" (`:3904-3930`): the join's `pii`, which differs by reader
  (H1), is one more such projection, and the cite of
  `identityKindJoin` names its line after Task 28. Rank 4 · IV · C1
  stands.
- [ ] **Step 7:** "The client hands the app three shapes"
  (`:3758-3780`): among the values a write latches through,
  "`MemberPii` present" (`:3764`) becomes "`IdentityPii` present".
  Task 24 renamed that type, and Task 26's `MemberPii` keeps no
  message. Rank 4 · III · C2 stands.
- [ ] **Step 8: Commit**, subject "Correct TODO.md for the member PII
  readers". Then `./bin/test validate --syntax`.

---

### Task 35: Run the whole browser suite and fix what it finds

Weight: integration. Stage 1's whole browser run first came at its
squash and found a red no file run had; this stage runs it before the
cleanup.

- [ ] **Step 1:** On a clean tree, run `./bin/test browser` (Chrome by
  `FA_CHROME`; with the sandbox off if it refuses Chrome). Record its
  last line.
- [ ] **Step 2:** For each red, find the cause, write the fix as its
  own commit with its own subject (test first where it is the
  product's), run `./bin/test validate --syntax`, and run the suite
  again. Done when the suite is green.
- [ ] **Step 3:** Report each red found, its cause, and its commit.

---

### Task 36: Squash and run the gates

- [ ] **Step 1: Rebase** onto master if it moved: `git rebase master`.
- [ ] **Step 2: Squash stage 2 to its commits.** Every commit before
  Task 24's, stage 1's and this plan's, stays as it is. The anchor is
  Task 24's subject, which no other commit carries. A correction of
  this plan or of the design made during the build changes only files
  under `docs/superpowers/` and stays apart, ahead of the feature.
  `T1` and `T2` are the squashing session's own trailers.

  ```bash
  TIP=$(git rev-parse HEAD)
  FIRST=$(git log --format=%H -1 master..HEAD \
      --grep='^Rename the identity PII read to IdentityPii$')
  test -n "$FIRST" || { echo 'anchor missing'; exit 1; }
  git reset --hard "$FIRST^"
  for C in $(git rev-list --reverse "$FIRST^..$TIP"); do
      git diff-tree --no-commit-id --name-only -r "$C" \
          | grep -qv '^docs/superpowers/' || git cherry-pick "$C"
  done
  ONE=$(git commit-tree "$TIP^{tree}" -p HEAD \
      -m 'Read a member by their member PII' -m "$T1
  $T2")
  git reset --hard "$ONE"
  git diff --stat "$TIP" HEAD
  git log --oneline master..HEAD
  ```

  Expect no "anchor missing" and an empty diff. The log shows stage
  1's commits as they stand ("Add the member PII document" and the
  commits around it), then "Plan the member PII readers", then each
  correction of the plan or the design made during this build, and
  "Read a member by their member PII" last. `$TIP` stays in the
  reflog.
- [ ] **Step 3: Layer 1.** Run `./bin/test validate`. Fix each red with
  `git commit --fixup HEAD`, then `git rebase --autosquash master`. Run
  again until green.
- [ ] **Step 4: Layer 2.** Run `./bin/test validate browser`. Fix the
  same way.
- [ ] **Step 5: The Postgres suite.** Run `./bin/test postgres`. It
  holds Tasks 25 and 29's races. It needs 127.0.0.1:5432 free.
- [ ] **Step 6: Report** the branch name and its commits, and each
  gate's last line. Stage 2 adds no operator step: it stores nothing
  new, and stage 1's wipe and re-seed stands.

---

## Self-review, stage 2

- **Spec coverage** (spec "Stages", 2):
  - the join's `pii` key and its H1: Task 25 (memory pins in
    `tests/api-member-pii-join.test.ts`, the Postgres race); the names
    (`memberNamesOf`) and the search: Task 25; the member map, the
    Members list, the palette, and the invitations list's address:
    Task 27; the Members detail and Edit form: Task 26, Phone and Bio
    for every reader: Task 30; the inviter by their seat (G3) with H1:
    Task 29; the three keys out of `MembershipReadEntity` and
    `seatedIdentityPiiHistories` gone: Task 28.
  - End state: every page but Identities shows a member by member PII
    (Tasks 26, 27) and sends no identity PII request for anyone but its
    reader (Task 27's `tests/browser/member-pii-readers.test.ts`).
  - New pins marked "from stage 2": C2's roster naming (Task 25, Step
    3), the Members Edit form on a member who removed their details
    (Task 26, Step 7), the join's H1 and its race (Task 25), the
    inviter's G3 legs and race (Task 29).
  - Flips the spec lists, each in its task: `invitation-surfaces`,
    `invitation-pii-read-transaction`, `api-memberships-query`,
    `api-organization-query` (Task 25); `api-invitation-names` (Task
    29); `adapters-members-union`, `command-palette-search`,
    `presenter-member-detail`, `members-detail-reduce`,
    `adapters-members` (Tasks 26, 27); `drift-roster` (Tasks 25, 28);
    the four browser files (Tasks 26, 27, 30). Found by grep and not in
    the spec's list: `api-memberships`, `api-invitation-address`,
    `head-reads-collections`, `api-pii-tombstone`,
    `adapters-invitations`, `invitations-page`, `human-save-words`,
    `presenter-members`, `presenter-misc`, `api-documentation-answers`,
    `store-acceptance` (Task 25), and, by `seedHumanMember`,
    `api-work-orders-query`, `adapters-ideas`, `adapters-organizations`,
    `adapters-shared`. Each of Tasks 25–28 gives its own greps, which
    run over `tests` as well as the sources, and ends its sites with
    `deno check --frozen api client shared server tests web-app`, the
    completeness check: a site it lists that the task does not name is
    one the task missed.
    `git grep -lE "invitee_name|invitee_email|identity_pii[:'?,]|identity_pii ===|\.identity_pii" -- tests`
    lists 18 files at this plan's commit, of which
    `db-table-names`, `drift-identities`, and `errors-postgres` name
    the `identity_pii` table and no join key.
  - The spec's fixture list names seven files that reach no join key,
    name, or PII read (`adapters-work-orders`,
    `api-work-order-claim-assignment`, `api-work-orders-create`,
    `work-order-twin`, `workbox-inbox`, `presenter-record-detail`,
    `request-header-states`); they pass through `seedHumanMember`'s
    document and change nothing.
  - Documents: API.md (Task 31), ARCHITECTURE.md (Task 32), TEST-PLAN.md
    (Task 33), TODO.md (Tasks 27, 34), AGENTS.md's one cite (Task 29,
    Step 8), the generated documentation (Tasks 25, 28, 29). SCHEMA.md
    holds no stage 2 passage, and `SCHEMA.svg` is not regenerated:
    `grep -cE 'invitee_name|invitee_email|identity_pii|PiiPresence|getSeatedHumanMembers|Member without PII' SCHEMA.md AGENTS.md`
    answers 0 for each, and stage 2 changes no table, fence, or seed.
- **Interfaces.** The same in every task: `IdentityPii`,
  `getIdentityPii` (24); `selectOrganizationMemberships(…,
  readerIsOrganizationAdmin)`, `seatedMemberPiiHeads`, `memberPiisOf`,
  `MembershipReadEntity.pii`, `acceptBodyWith`,
  `pausedAfterRosterHeadsRead` (25); `MemberPii`,
  `HumanMemberDetail.piiLatch`, `putMemberPii`, `reduceMemberPiiSave`
  (26); `memberPiiName`, `makeHumanMemberWithoutPii` (27);
  `invitationFrom` (29).
- **Where the spec and the tree differ.** The spec's `profileJoinFor`
  (`:597-605`) does not exist; the join takes its reader as a second
  parameter. The spec leaves the join's race seam to the builder; no
  standing seam pauses the roster GET, whose seats are read by
  `getCollectionHeadPairsContaining`, so Task 25 adds
  `pausedAfterRosterHeadsRead`. `tests/api-pii-tombstone.test.ts:610`,
  which the spec places in stage 4, flips its seat half in Task 28,
  when no seat joins presence: the erased person's row still carries
  her member PII (5b). G51 exists, so the walk's cases start at G52.
  TODO.md's "Gone for every document" names `putMemberPii` among the
  unlatched writes, which Task 26 makes false, and its three-shapes
  bullet names "`MemberPii` present", which Task 34 corrects.
- **Proportion.** Eleven task commits and the browser run's fixes
  before the squash, one feature commit after it. The spec's estimate
  for stage 2 is about thirty call sites, as many fixtures, and about
  260 lines of tests; Tasks 25–27 hold most of both.

---

# Stage 3: Write no identity PII for an invitee

**Goal:** Stage 3 of four, "Write no identity PII for an invitee"
(6b). An invitation to a new address lands the identity and the seat's
member PII, and no identity PII. The holder of an address is found by
identity PII, else by the member PII of a person whose identity PII
was never written. A person's first password lands their identity PII
as a genesis, of the typed name and that address, through the
identity-creation hold. Sign-up completes a person with no identity PII
by a genesis too. Resend mails the seat's address, reads the seat
before the invitation's head, reads no identity PII, answers no 409 by
it, and its ticket's statement rings nobody. At its end an invited
person holds identity PII from the moment they set a password and not
before; no request of an organization admin writes any; and Resend
answers and rings alike for every invitee.

**Architecture:** Resend first, then expand, move, contract. Tasks 37
and 38 move Resend off identity PII and quiet its ticket. Task 39 adds
the holder of an address, with both sources, and moves every door that
asks to it. Tasks 40 and 41 teach the first password and sign-up the
person with no identity PII, beside the nameless person with
`name: ''` whom invitations still make. Task 42 stops the invitation
writing identity PII, so the new person is the only nameless one.
Tasks 43 and 44 remove the old person's branches: an identity PII
holder is an account, and a person who holds identity PII gives no
name. Tasks 45–48 make the documents true.

**Spec:** `docs/superpowers/specs/member-pii-design.md`, sections "The
invitation life" (what an invitation writes; who holds an address;
sign-in, forgot password, and mail; setting the first password;
sign-up; what the ticket, the hold, and the no-oracle rule require),
"Identity PII closed" (paths 6 and 7), "Seed, wipe, and re-seed",
"Stages" (3), "Verification" (stage 3's flips and the 6b pins),
"Documents this unit changes", and "TODO.md".

## Global Constraints stage 3 adds

Stage 1's Global Constraints bind every task here, unchanged: the
sandbox exports, git with the sandbox off and `-m` flags, the edit,
browser, and Postgres loops, test first, commit before any
`./bin/test`, one concern per commit, line numbers, and regeneration.

- **The holder of an address** is `addressHolderOf(db, email)` (Task
  39) and nothing else, wherever a door asks who holds an address it
  may give a person: the invitation's read, the hold's read again
  (`landHoldingAddress`), the seed's invitation, and sign-up's
  standing (`addressStandingOf`). Sign-in (`identityByEmail`) and
  forgot password (`accountHolding`) keep reading live identity PII
  alone, and change no line.
- **Never written** means the identity's PII slot holds no pair:
  `getHeadPair(identityPrefixFor(id), PII_DOCUMENT_NAME)` is `null`. A
  tombstone is written. No task reads a DELETE head as never written.
- **Every statement that gives a person a sign-in address lands
  through `landHoldingAddress`**: the invitation and sign-up as today,
  and from Task 40 the first password of a person with no identity
  PII. The pairs are formed and the password hashed before its
  transaction ("Transaction bodies await only row ops").
- **The window.** From Task 39 to Task 44 three types carry what only
  the nameless person with `name: ''` needs, and no code a task writes
  reads it outside the branches named: `AddressHolder`'s identity PII
  variant carries `pii` (for `lacksName`), `TicketAddress`'s carries
  `piiHeadId` and `pii` (for the name's successor), and
  `AddressStanding`'s `unclaimed` carries `latch` (for the sign-up's
  successor). Task 43 removes `latch`; Task 44 removes the other two.
- **Store faults throw.** Two different addresses in the member PIIs
  of one person whose identity PII was never written, which throws
  for a request that names that person or either address, and for no
  other (Decisions); and a pending seat, under the tag a Resend names,
  whose member PII is not the pending-era document. Each throws an
  `Error` whose message names ids and never an address; the request
  answers 500 `{"error":"internal error"}` and its log line is
  `request failed`. The sign-up ask alone answers before it reads:
  its 202 stands, and its supervised mail work throws.
- **Rings.** From Task 38 a Resend's ticket statement rings nobody
  (`EVENT_FOR_NOBODY`). No other statement's rings change. The memory
  backend records that statement's payload among a test's bells, so a
  ticket path's bells are that payload and then the delivery event's
  ring (Decisions).
- **A ticket's address.** No door moves an identity PII address
  (`ADDRESS_FROZEN`, `api/routes.ts`), so a live identity PII holds
  the address its holder was found by, which is the seat's. No task
  mints a ticket for a person and mails it to an address that
  person's sign-in does not hold or its redemption will not give them.
- **The past-door invitee.** Until Task 42 the door makes no person
  without identity PII, so Tasks 37–41 make one with
  `seedUnwrittenInvitee` (Task 37, `tests/membership-fixtures.ts`): the
  identity, the pending seat, and its pending-era member PII, exactly
  what Task 42's invitation lands. Tests keep it after Task 42.
- **What a database stores, and the seed.** From Task 42 an invitation
  to a new address stores no identity PII pair, and from Task 40 a
  first password stores the person's identity PII genesis. The seed
  lands what it lands today: its one invitation names Riley Okafor,
  who keeps his identity PII, so `EXPECTED_MESSAGE_PAIR_COUNT`
  (`tests/mock-data-pairs.test.ts`) stays 2598. Stored invitees hold
  an address-only identity PII that no door makes after this stage,
  so the wipe and re-seed the design requires covers it: the
  operator's, once, after both units land (spec "Seed, wipe, and
  re-seed"). No task runs it.
- **Commandments in play:** II (no answer, ring, or row an
  organization admin reads tells whether a person erased, holds a
  password, or exists elsewhere; one person per address); III (one
  holder function; one identity PII genesis former); X (the first
  password's five rows in one statement under the hold).
  **Abominations to avoid:** Internal Defense (no fallback from member
  PII to identity PII in Resend; no `name ?? ''`), Swallowed Failures
  (a store fault throws, never a 409 or a 401), Test Weakening (each
  flip asserts the new truth with exact values; a test whose case is
  gone is deleted with the test that now pins its point named in the
  commit's task).

## Review Focus, stage 3

Most likely to bite first. Each line names the test its task adds.

1. An organization admin writes an invitee's identity PII before the
   invitee sets a password, writing the slot: `PUT
   identities/<invitee>/pii` with `If-None-Match: *` is the fence's
   403 for the planted address and for `email: ''` alike, lands
   nothing, and the address's holder stays the invitee by member PII.
   Task 42, `tests/api-invitation-address.test.ts` 'an organization
   admin writes no identity PII for an invitee'.
2. A second organization invites a person with no identity PII, typed
   in another case: it attaches to the same identity, mints none, and
   the link asks for a name; revoked and invited again, it is the same
   identity. Task 39,
   `tests/api-invitation-address.test.ts` 'an invitation finds a
   person with no identity PII by another organization's seat, in any
   case'.
3. One person with no identity PII whose two seats hold two addresses:
   the holder throws for either address, naming neither, and the
   invitation of either is a 500 that lands and mails nothing; the
   ticket's verdict throws the same; a free address, or one another
   such person holds, is answered beside them as if no fault stood.
   Task 39, `tests/address-holder.test.ts` 'two addresses under
   a person with no identity PII are the store's fault'; Task 40,
   `tests/password-tickets.test.ts` 'two addresses under a person with
   no identity PII throw at the verdict'.
4. The person's identity PII lands between a first password's verdict
   and its hold, by their second link: the genesis goes stale, and the
   retry is the superseded 401 with nothing landed. Task 40,
   `tests/api-set-password.test.ts` 'an identity PII landed between a
   first password's verdict and its hold refuses the retry'.
5. A Resend whose pending seat's member PII is a tombstone, or a
   member's document, past the doors: a 500 before any cap, ticket, or
   mail. Task 37, `tests/api-invitation-resend.test.ts` 'a pending
   seat whose member PII is not the pending-era document is a 500
   that sends nothing'.

## Decisions, stage 3

Each choice "Left to the builder" that stage 3 needs, made once.

| Choice | Decision | Task |
|---|---|---|
| The task order | Forced edges: 37 before 39, since Task 39 changes `lacksName`'s parameter, which Resend calls today; 37 before 38, since both edit Resend's ticket statement; 39 before 40 and 41, whose landings read the holder again under the hold; 40 before 41, whose race pins redeem a first password; 37, 39, 40, and 41 before 42, without which a new invitee is refused by Resend (409), by the second invitation (a second person), by the link (no address), or by sign-up (a 409 for ever); 42 before 43 and 44, whose removed branches serve the person Task 42 stops making. Two choices are free: 38 sits beside 37 so Resend's two changes read together, and 43 and 44 commute; 43 goes first so the last product commit removes the window's types, after which `deno check` proves no window reader is left. This is stage 2's expand, move, contract, with Resend moved off identity PII before the expansion | all |
| Where the holder lives | a new module, `api/address-holder.ts`: `AddressHolder`, `addressHolderOf`, `memberPiiAddressesOf`, `memberPiiAddressOf`. It imports `api/derive-identity-spine.ts` and `api/memberships.ts`, which import neither it nor `api/invitations-domain.ts` | 39 |
| The list of people with no identity PII | `deriveUnwrittenPersonIds(db): Promise<Id[]>` in `api/derive-identity-spine.ts`, beside `deriveIdentityPiiRows`, of its shape: one `readTransaction`, the identities collection once, one PII head read per `person` identity, ids ascending. The design counts its cost against TODO.md's "An invitation's PII scan grows with every identity", which this stage corrects and does not fix: Task 48 writes what a lookup with no account costs, and the scan is not folded into `deriveIdentityPiiRows`' pass, since nothing measured asks for it | 39, 48 |
| Which of two people with no identity PII holds one address | the first in id order whose addresses hold it, as `holderOf` picks among identity PII rows; no door makes two, since every invitation reads the holder again under the hold | 39 |
| A seat's address for source 2 | each of the identity's seats in any state (`identityMembershipHeads(db, id, { kind: 'every' })`), its member PII head where it is a PUT whose `email` is not `''`; a tombstone or an empty address holds none. `memberPiiAddressesOf(db, id)` answers the distinct addresses, ascending; `memberPiiAddressOf(db, id)` answers none `undefined`, one that address, and more the fault's throw | 39 |
| Where the two-address fault throws | only in a request that names that person or either address: the holder scan passes over a never-written person whose addresses do not hold the asked one, and throws on the first that holds it where it holds more than one; the ticket's verdict, which names the person, throws by `memberPiiAddressOf`. The design asks only that two addresses under one such identity throw, and leaves the holder read's shape to the builder ("Left to the builder"); Reliability decides it: a scan that threw on every faulted person it met would make one bad row, which the operator's SQL on these rows can write, a 500 for every invitation and sign-up of an address without an account, and found or thrown by id order. No fault is swallowed: every request that names the person or either address still throws | 39, 40 |
| The two-address fault's words | `'identity ' + identityId + ' holds member PII of two addresses'` | 39 |
| The seed's invitation | `postSeedInvitation` asks `addressHolderOf` too; Riley is found by identity PII, so the seed lands what it lands today | 39 |
| `lacksName` in the window | `holder === undefined`, or source `member-pii`, or an identity PII holder whose `pii.name` is `''`; from Task 44 the first two alone. The held name is destructured (`tests/request-header-ban.test.ts` reads `.name ===` as a header compared by name) | 39, 44 |
| The verdict's shape | live carries `address: TicketAddress`, `{ source: 'identity-pii' }` or `{ source: 'member-pii', email }`; in the window the first also carries `piiHeadId` and `pii` | 40, 44 |
| The name rule's answer | `nameRuling(body, address)` answers `{ ok: true, identityPii: Omit<IdentityPiiEntity, 'id'> \| undefined }`: the identity PII the statement writes, formed by `validateIdentityPiiEntity` before the transaction, or none | 40 |
| One former of an identity PII genesis | `identityPiiGenesisSibling(identityId, pii): StateSibling` in `api/authentication.ts`, a handler's genesis latched never-written (`{ kind: 'never-written', declarer: 'handler' }`: stale over any head, a tombstone included, because the slot is a person's and not a fresh name; Task 40 built it with the nil latch `HANDLER_GENESIS`, which lands over a tombstone, and its fix round corrected it) at `(identityPrefixFor(identityId), PII_DOCUMENT_NAME)` storing the four keys without `id`, as sign-up stores today; the first password and both sign-up standings call it | 40, 41, 42 |
| How a first password lands | `formStateWrite` of the same `grantWrite`, then `landHoldingAddress(backed, address.email, identityId, formed)`; `'diverged'`, `stale`, and `refused` start the next attempt; three attempts, then 409 `set-password contended`, as today. A person who holds identity PII lands by `runStateWrite` as today, outside the hold | 40 |
| Resend's store-fault check | after the 412, before the credential read and the cap, so a fault spends nothing; words `'a pending invitation holds no pending-era member PII: ' + name`; the pending-era document is a PUT whose `name`, `phone`, and `bio` are `''` and whose `email` is not | 37 |
| Resend's name hint | `latestPasswordCredential(heads) === null` on the one credential read that also decides the ticket (design L2) | 37 |
| Resend's ticket | rides where the invitee holds no live password (`holdsLivePassword`), as the invitation's does and as the design's L2 says. A stricter rule, a ticket only where no password credential of any status stands, was built on a finding that a ticket could reach an address its person had left, and withdrawn: no door moves an identity PII address (`ADDRESS_FROZEN`), so the seat's address is the live identity PII's; a tombstone's ticket is refused at the verdict; and a guard against a state no door makes would have split one question into two rules | 37 |
| The bells a Resend test reads | raw: the memory backend records a statement of `EVENT_FOR_NOBODY` as that event's payload, so a ticket path's bells are `[nobody, ring]`, the notice path's `[ring]`, and a throwing sender's `[nobody]`, as `tests/operation-bell.test.ts` asserts `[NOBODY]`; the hub delivers that event to no stream. Amended after Task 38's brief, which said `[ring]` and `[]`; no filter and no stream pin | 38 |
| Resend's ticket context | a `SiblingContext` of the received pair's `operationId`, `requestId`, `requesterIdentityId`, and `requestAt`, with `event: EVENT_FOR_NOBODY` | 38 |
| A Resend ticket's charge | ringing nobody, the ticket's statement is charged to its actor's sign-ins (`accountsOf`: a person's statement that rings no organization), no longer to the organization and the actor's writes; `happensOnce` never refuses it, so no Resend's answer changes; the row is still charged, so the count it reaches can refuse the actor's later statement, as it could refuse their later write before, and TODO.md's "Invitation timing" names that (Task 48). The move is bounded by the invitation mail caps (`ORGANIZATION_MAIL_LIMIT` 50 a day, 20 for a young organization; `RESEND_MAIL_LIMIT` 3 an hour for one invitation) against `SMALL_WRITE_BUDGET`'s 10,000 rows, and `accountsOf` keeps its one rule | 38 |
| A person with no identity PII in a test | `seedUnwrittenInvitee(db, organizationId, email, at): Promise<Id>` in `tests/membership-fixtures.ts` | 37 |
| The link of such a person in a memory test | the link a Resend mails them through the door (`tests/api-set-password.test.ts`'s `unwrittenWorld`); in `tests/pg-races.test.ts` a ticket landed past the doors (`unwrittenWithLink`), since a Resend there needs a second token shape for nothing the pin decides | 40 |
| The first password's Postgres pins | no fifth copy of `racedUnderPause`'s probe loop: the hold's wait against a holder is already pinned by 'a sign-up and a set-password link for one person' (`racedUnderHolder`, `raced.blocked`), which Task 42 turns onto the first password; Task 40 adds the read-again pin by `pausedBeforeTransaction` and the read committed pin by `onceAfter`, both standing seams | 40, 42 |
| The window's sign-up latch | `unclaimed` carries `latch: { kind: 'genesis' } \| { kind: 'successor', piiHeadId, pii }`; Task 43 removes it | 41, 43 |
| The walk | no new case: stage 3's change is on the wire and in the ledger, pinned at Layer 1; AA5, B35, and V13 are amended (Task 47) | 47 |
| TODO.md's "A person with only a provider link reads to sign-up as unclaimed" | closed (Task 48), beyond the design's list: from Task 43 sign-up completes only a person with no identity PII, and a provider link is written only for an accepted co-member (`ROUTE_POLICY`, the identity fence), who holds identity PII. The entry's own oracle, "a person holding a provider link reads as an account", is pinned before the close: Task 43's `held@example.com` person also holds a provider link (`seedIdentityProvider`) | 43, 48 |

---

### Task 37: Mail a Resend at the seat's member PII address

Weight: integration. Security-bearing: the 409 it removes tells an
organization admin that a person erased their account (K1).

**Files:**
- Modify: `api/invitations-domain.ts`: `RESEND_NO_ADDRESS` (`:1566`,
  delete), `postInvitationDelivery` and its comment (`:1589-1713`),
  imports (`:101`'s `deriveIdentityPiiOf` goes;
  `latestPasswordCredential` joins; `:19`'s `IdentityPiiEntity`
  stays, read by `lacksName` until Task 39)
- Modify: `web-app/app/api-documentation-answers.ts`: `conflictOf`'s
  comment (`:897-910`) and its Resend words (`:928-932`)
- Regenerate: `web-app/api-documentation/`
- Modify: `tests/membership-fixtures.ts` (add `seedUnwrittenInvitee`)
- Test: `tests/api-invitation-resend.test.ts`

**Interfaces:**
- Consumes: `membershipProfilePathOf`, `PII_DOCUMENT_NAME`
  (`api/message-pair.ts`); `latestPasswordCredential`,
  `deriveCredentialHeadsFor` (`api/derive-identity-spine.ts`);
  `landMembership`, `landMemberPii`, `landMemberPiiRemoval`
  (`tests/membership-fixtures.ts`); `seedIdentityDocument`
  (`tests/identity-fixtures.ts`).
- Produces: `seedUnwrittenInvitee(db: DbAdapter, organizationId: Id,
  email: string, at: string): Promise<Id>`, which lands
  `seedIdentityDocument(db, id, 'person')`, `landMembership(db,
  organizationId, id, 'pending', 'member', at)`, and `landMemberPii(db,
  organizationId, id, { name: '', email, phone: '', bio: '' })`, and
  answers the new id. `postInvitationDelivery` reads no identity PII
  and no longer calls `lacksName`.

- [ ] **Step 1: The fixture.** Add `seedUnwrittenInvitee` with its
  comment: what an invitation lands for a new address from Task 42,
  past the doors: the person, the pending seat, and its pending-era
  member PII, and no identity PII.
- [ ] **Step 2: Flip 'an invitee with no address is 409'** (`:1038`).
  Before: a removed and a blanked invitee each 409 `NO_ADDRESS`,
  nothing sent. After, renamed 'Resend answers and rings alike
  whatever the invitee's identity PII holds': four invitees, none
  with a password credential, each invited into `fx`:
  `personHolding(fx.db, 'Ann', ANN)` (live); `seedUnwrittenInvitee(
  fx.db, fx.organization, NEW, AT)` (never written, no invitation
  POST); `personHolding(fx.db, 'Bea', BEA)` then `removedPii` after
  its invitation (removed); `personHolding(fx.db, 'Cy',
  'cy@example.com')` then `blankedPii` after its invitation (live with
  no address). For each, with `paths` from `notingReads`, `rung =
  fx.bells.length`, and `statements =
  fx.backend.statementExecutions()` taken just before, one Resend
  through `notingReads(fx.db, paths)`:
  - status 201; the whole answer, `wholeAnswerOf(answer, new
    Map([[eventNameOf(answer), '<event-name-000000000>'], [name,
    '<invitation>'], [at, '<at>']]))`, equal for all four;
  - after `door.mail.supervisor.settled()`, the last message's `to`
    is that invitee's typed address, `linkOf(message)` starts with
    `SET_PASSWORD_LINK` and ends with `&name`;
  - the newest delivery event's keys are `['at', 'outcome']`,
    `outcome` `sent`;
  - `fx.backend.statementExecutions() - statements` is 2;
  - `fx.bells.slice(rung)` is `[ring, ring]`, `ring` the scoped event
    of `[fx.organization]` and `[invitee, ADMIN]` (Task 38 makes it
    `[ring]`);
  - `resendsLeft(door.mail, name)` is `RESEND_MAIL_LIMIT - 1`;
  - no path in `paths` equals `identityPrefixFor(invitee)`, and one
    equals `credentialsPrefixFor(invitee)`: the reads ran, and none
    was the invitee's identity PII.

  Delete the `NO_ADDRESS` constant. What survives: the removed and the
  blanked invitee, now answered as the others.
- [ ] **Step 3: The L1 pin.** Add 'an accept between Resend's two
  reads is the seat's 409 and sends nothing'. Invite `NEW` through the
  door; take the request with `resendOf`. Wrap `fx.db` in a proxy
  whose `messagePairs.getHeadPair`, on its first call with
  `(membershipProfilePathOf(name), PII_DOCUMENT_NAME)`, reads through,
  then lands the accept's two rows past the doors, `landMembership(
  fx.db, fx.organization, invitee, 'accepted', 'member', AT)` and
  `landMemberPii(fx.db, fx.organization, invitee, ACCEPT_PII)`, sets
  `accepted = true`, and answers what it read. Assert: `accepted`;
  409 `{ error: 'the invitation is accepted, not pending' }`; after
  `settled()` no message beyond the invitation's; `landedBy(fx.db,
  answer)` is `[]`; `ticketsOf` unchanged; `resendsLeft` is
  `RESEND_MAIL_LIMIT`. Seen red on the tree: Resend reads no member
  PII, so `accepted` stays false and it answers 201.
- [ ] **Step 4: The store fault** (Review Focus 5). Add 'a pending seat
  whose member PII is not the pending-era document is a 500 that
  sends nothing': two invitations of new addresses, then past the
  doors `landMemberPiiRemoval(fx.db, fx.organization, first)` and
  `landMemberPii(fx.db, fx.organization, second, { name: 'Ann', email:
  'second@example.com', phone: '', bio: '' })`. For each, under
  `logged`: 500 `{ error: 'internal error' }`; one line, `request
  failed`, whose Error's message is `'a pending invitation holds no
  pending-era member PII: ' + name`; no new message after `settled()`;
  `landedBy` `[]`; `ticketsOf` unchanged; `resendsLeft` is
  `RESEND_MAIL_LIMIT`. Seen red on the tree: 201 and a mail.
- [ ] **Step 5: Run** `api-invitation-resend`. Expect the three pins
  red for the reasons named, and the rest green.
- [ ] **Step 6: Resend's reads, in their order.** In
  `postInvitationDelivery`, after the gate's checks and
  `parsedName`: read the seat's member PII head
  (`db.messagePairs.getHeadPair(membershipProfilePathOf(name),
  PII_DOCUMENT_NAME)`), then the invitation's head (`readHead`), and
  answer 404, the state's 409, the expiry's 409, and the 412 on the
  head, in that order, as today. Then take the address from the member
  PII by `pendingEraAddressOf(head: VisiblePair | null): string |
  undefined`, a function beside it, the `email` of a PUT whose `name`,
  `phone`, and `bio` are `''` and whose `email` is not; `undefined`
  throws the fault's Error. Then one `deriveCredentialHeadsFor`:
  `ticketRides = !holdsLivePassword(heads)`, `nameBlank =
  latestPasswordCredential(heads) === null`. The cap, the ticket, and
  the send follow as today, `deliverInvitation(db, mail, email,
  ticket, nameBlank, …)`. Delete the identity PII read and
  `RESEND_NO_ADDRESS`; drop the imports `deno check` names unused.
  Rewrite the function's comment: the seat's member PII is read first
  and the head after it, and the seat is judged on the later read
  (L1); the address is the pending seat's member PII's, which a
  pending seat always holds, so a seat whose document is not
  pending-era under the tag named is the store's fault; the credential
  heads choose the mail and the hint; no identity PII is read (K1).
- [ ] **Step 7: The documentation's words.** In `conflictOf`, Resend's
  words become `'The invitation is not pending, or it has expired.
  Nothing was sent.'`, and its comment drops "or whose invitee has no
  address". Run `./bin/generate-api-documentation`, then `--check`
  (exit 0). If `tests/api-documentation-pane-height.test.ts` reads a
  new `--api-doc-pane-height`, set the value it names and follow it.
- [ ] **Step 8: Run** `api-invitation-resend`, `api-invitation-names`,
  `write-budget`, `api-documentation-samples`, and
  `api-documentation-determinism`. Expect green. The `:1087` test's
  last assertion, that an admitted Resend reads an `/identities/`
  path, stands: the credentials prefix is one.
- [ ] **Step 9: Commit**, subject "Mail a Resend at the seat's member
  PII address". Then `./bin/test validate --syntax`, and `./bin/test
  api-docs` on the commit, amending until green.

---

### Task 38: Ring nobody with a Resend's ticket

Weight: mechanical. Security-bearing: the ring tells an organization
admin's stream whether the invitee holds a live password (L2).

**Files:**
- Modify: `api/invitations-domain.ts`, `postInvitationDelivery`'s
  ticket statement
- Modify: `api/write-budget.ts` (comment only)
- Test: `tests/api-invitation-resend.test.ts`

**Interfaces:**
- Consumes: `EVENT_FOR_NOBODY` (`shared/notifications.ts`);
  `SiblingContext` (`api/message-pair.ts`).

- [ ] **Step 1: Flip the rings.** The bells are asserted raw
  (Decisions, "The bells a Resend test reads"): `nobody` is
  `EVENT_FOR_NOBODY`'s payload, which the memory backend records for
  the ticket's statement. 'Resend to a new address mints a ticket and
  lands an event' (`:616`): `fx.bells.slice(rung)` from `[ring, ring]`
  to `[nobody, ring]`, its comment "The ticket's statement names
  nobody; the delivery event's rings the membership's organization,
  its invitee, and the actor." Its two statements, the ticket's row,
  and the first link's redemption survive. 'a sender that throws is a
  500 …' (`:1211`): from the one ticket ring to `[nobody]`, with the
  ticket landed (`ticketsOf` length 2, as it asserts) and no event;
  comment "The ticket's statement names nobody, and no event landed."
  Task 37's alike test: `[ring, ring]` to `[nobody, ring]` for all
  four. 'Resend's answer is byte-equal for the two paths' (`:854`)
  becomes 'Resend's answer is equal for the two paths, and only its
  delivery event rings anybody'. Before: the two whole answers, the
  ticket path's (`NEW`, no password) and the notice path's (`ANN`, a
  `set` password), are equal. After: that equality survives, and each
  leg also takes its invitee, `const { id: name, identity_id: invitee
  } = await invited(…)`, and `rung = fx.bells.length` just before
  `resent(…)`, and asserts `fx.bells.slice(rung)`: `[nobody, ring]`
  for `NEW` and `[ring]` for `ANN`, `ring` `{ kind: 'scoped',
  organizationIds: [fx.organization], identityIds: [invitee, ADMIN]
  }`, the message `email`. Its comment: "The ticket path's first bell
  names nobody, and the hub delivers that event to no stream; each
  path's one ring that reaches anybody is its delivery event's, so a
  stream hears nothing of whether the invitee holds a live password."
- [ ] **Step 2: Run** `api-invitation-resend`. Expect the four red: a
  ring where `nobody` belongs (the `:854` flip's `NEW` leg rings twice
  before Step 3; its `ANN` leg is green).
- [ ] **Step 3:** The ticket statement's `context` becomes `{
  operationId: receivedPair.operationId, requestId:
  receivedPair.requestId, requesterIdentityId:
  receivedPair.requesterIdentityId, requestAt: receivedPair.requestAt,
  event: EVENT_FOR_NOBODY }`, with the comment "A ticket's mint rings
  nobody, as forgot password's does: the delivery event is the
  Resend's one ring." The function's comment says the same.
- [ ] **Step 4: The budget's comment.** In `api/write-budget.ts`, the
  comment above `accountsOf` lists a person's statement that rings
  none "as a sign-in, a refresh, or an account write with no
  organization in the token"; add a Resend's ticket to that list, so
  the comment stays true. Change no code there.
- [ ] **Step 5: Run** `api-invitation-resend`, `api-notifications`,
  `operation-bell`, `write-budget`. Expect green. `write-budget` is
  expected green unchanged; a test there that fails is reported with
  its name and what it asserted, never loosened.
- [ ] **Step 6: Commit**, subject "Ring nobody with a Resend's
  ticket". Then `./bin/test validate --syntax`.

---

### Task 39: Find an address's holder by member PII too

Weight: judgment. Security-bearing: one person per address, and no
door hands an erased account back.

**Files:**
- Create: `api/address-holder.ts`
- Modify: `api/derive-identity-spine.ts` (add
  `deriveUnwrittenPersonIds` beside `deriveIdentityPiiRows`,
  `:100-130`)
- Modify: `api/invitations-domain.ts`: `postSeedInvitation`
  (`:1111-1163`), `lacksName` (`:1165-1171`), `landHoldingAddress`
  (`:1306-1325`), `postOrganizationInvitation`'s read (`:1470-1472`)
- Test: `tests/address-holder.test.ts` (create),
  `tests/api-invitation-address.test.ts`

**Interfaces:**
- Consumes: `seedUnwrittenInvitee` (Task 37); `holderOf`,
  `deriveIdentityPiiRows`, `identityPrefixFor`
  (`api/derive-identity-spine.ts`); `identityMembershipHeads(db:
  DbAdapter, identityId: Id, query: ViewQuery): Promise<VisiblePair[]>`
  (`api/memberships.ts:379`); `landMembership(db, organizationId,
  identityId, state, type, at): Promise<VisiblePair>`,
  `landMemberPii(db, organizationId, identityId, body:
  MemberPiiBody): Promise<VisiblePair>`, `landMemberPiiRemoval(db,
  organizationId, identityId): Promise<VisiblePair>`
  (`tests/membership-fixtures.ts`); in
  `tests/api-invitation-address.test.ts`, its own `placeIn(db:
  DbAdapter): Promise<Place>`, `personHolding(db, name, email):
  Promise<Id>`, `withCredential(db, identityId, 'set' | 'rotated' |
  'revoked'): Promise<void>` (a password `'an old password'`),
  `removedPii(db, identityId): Promise<void>`, `revoked(fx: World,
  place: Place, name: string, at: string): Promise<void>` (200
  through the door), `stampOf(second: number): string`, `logged`,
  `landedBy`, and `pausedBeforeTransactions`
  (`tests/fixtures/paused-before-transactions.ts`).
- Produces, in `api/address-holder.ts`:
  - `export type AddressHolder = { readonly id: Id; readonly source:
    'member-pii' } | { readonly id: Id; readonly source:
    'identity-pii'; readonly pii: IdentityPiiEntity }` (Task 44 drops
    `pii`);
  - `export async function addressHolderOf(db: DbAdapter, email:
    string): Promise<AddressHolder | undefined>`;
  - `export async function memberPiiAddressesOf(db: DbAdapter,
    identityId: Id): Promise<string[]>`: the distinct non-empty
    `email`s of the PUT member PII heads of the identity's seats in
    any state, ascending;
  - `export async function memberPiiAddressOf(db: DbAdapter,
    identityId: Id): Promise<string | undefined>`: of
    `memberPiiAddressesOf`, none `undefined`, one that address, more
    the fault's throw.
  - In `api/derive-identity-spine.ts`: `export async function
    deriveUnwrittenPersonIds(db: DbAdapter): Promise<Id[]>`.
  - `lacksName(holder: AddressHolder | undefined): boolean`.

- [ ] **Step 1: The holder's pins.** Create
  `tests/address-holder.test.ts` on a fresh memory adapter, each
  assertion on `id` and `source` alone (Task 44 drops `pii`):
  - 'an address is held first by the live identity PII that holds it':
    `seedPersonIdentity` at `ann@example.com`, and a
    `seedUnwrittenInvitee` at the same address; the holder is the
    first, `identity-pii`.
  - 'a person with no identity PII holds their seat's address in every
    seat state': for each of `pending`, `declined`, `revoked`,
    `accepted`, and `removed`, a `seedUnwrittenInvitee` moved there
    by `landMembership`; the holder is that id, `member-pii`.
  - 'a tombstone is not never written': a person with identity PII at
    the address and a seat whose member PII holds it, then the
    identity PII's DELETE past the doors; `addressHolderOf` is
    `undefined`.
  - 'a free address, a removed seat document, and a service hold
    nothing': an address nobody holds; a `seedUnwrittenInvitee` whose
    member PII is then `landMemberPiiRemoval`ed; a service identity
    (`seedIdentityDocument(db, id, 'service')`) with a seat whose
    member PII holds the address. Each `undefined`.
  - 'one address across two seats is that address':
    `seedUnwrittenInvitee` at one organization, then a second
    organization's `landMembership` pending and `landMemberPii`
    pending-era at the same address; `memberPiiAddressesOf` is `[it]`
    and `memberPiiAddressOf` is it.
  - 'two addresses under a person with no identity PII are the
    store's fault' (Review Focus 3): the same with a second address,
    `first@example.com` and `second@example.com`;
    `memberPiiAddressesOf(db, id)` is `['first@example.com',
    'second@example.com']`; `addressHolderOf` of either, and
    `memberPiiAddressOf(db, id)`, each reject with `'identity ' + id +
    ' holds member PII of two addresses'`, and the message holds
    neither address. With the faulted person in the store,
    `addressHolderOf(db, 'free@example.com')` is `undefined`, and a
    second `seedUnwrittenInvitee`, at `third@example.com`, is found by
    it: `id` the second person's, `source` `member-pii`; neither
    rejects, whichever id sorts first. Seen red against a scratch
    `addressHolderOf` that reads `memberPiiAddressOf` of every
    never-written person it meets: the free address rejects with the
    fault's words.
- [ ] **Step 2: The door's pins**, in
  `tests/api-invitation-address.test.ts`. Each runs on `fx =
  await world()` and `door = mailHandler(alwaysSent)`, inviting by
  `door.handle(fx.db, invitationRequest(fx, email, at))`; `other` is
  a second organization's id, `(await placeIn(fx.db)).organization`:
  - 'an invitation of an address two seats of one person disagree on
    is a 500 that lands and sends nothing' (Review Focus 3): Step 1's
    two seats, `first@example.com` and `second@example.com`, at two
    other organizations, past the doors; under `logged`, the world's
    invitation of either address is 500 `{ error: 'internal error' }`,
    one `request failed` line, `ownerPairsOf` unchanged, and no
    message after `settled()`. Then, the faulted person standing, the
    world's invitation of a third, free address, `third@example.com`,
    is 201, as it is with no fault: its `identity_id` is not the
    faulted person's, `landedBy` holds a row at `IDENTITIES`, `logged`
    holds no line, and after `settled()` one new message, to
    `third@example.com`. Seen red against Step 1's scratch: that
    invitation is 500.
  - 'an invitation finds a person with no identity PII by another
    organization's seat, in any case' (Review Focus 2):
    `seedUnwrittenInvitee(fx.db, other, NEW, AT)` at a second
    organization, then the world's invitation with `email:
    NEW.toUpperCase()`, at `stampOf(1)`. 201; `identity_id` is
    the seeded id; `landedBy` holds no row at `IDENTITIES` and none at
    `identityPrefixFor(id)`; the mail's link ends with `&name`. Then
    `revoked(fx, fx, <that invitation's id>, stampOf(2))` revokes the
    world's seat through the door, and the world's invitation of `NEW`
    again, at `stampOf(3)`, is 201 with the same `identity_id`: an
    address invited, revoked, and invited again is served its first
    row's identity where another organization's pending seat holds it.
    Seen red against a scratch `addressHolderOf` without source 2: a
    new identity.
  - 'an invitation whose address gains a holder with no identity PII
    between its read and its hold attaches to them': `NEW` free; the
    invitation through `pausedBeforeTransactions(fx.db, [() =>
    seedUnwrittenInvitee(fx.db, other, NEW, AT)])`. 201; `identity_id`
    is the seeded id; one membership at the world's organization for
    it. Seen red against a scratch `landHoldingAddress` that reads
    again by `holderOf(deriveIdentityPiiRows(view))`: a second person
    holds `NEW`.
  - 'an erased person invited again at their old address is a new
    person' (K2): `ann = personHolding(fx.db, 'Ann', ANN)` with a
    password (`withCredential(fx.db, ann, 'set')`), seated at the
    second organization with a member's document at the address,
    `landMembership(fx.db, other, ann, 'accepted', 'member', AT)` and
    `landMemberPii(fx.db, other, ann, { name: 'Ann', email: ANN,
    phone: '', bio: '' })`; then `removedPii(fx.db, ann)`, its identity
    PII DELETEd past the doors. The invitation of `ANN` is 201 under an
    `identity_id` other than `ann`, and sign-in as `ANN` with their
    password, `'an old password'`, is still sign-in's 401. Seen red
    against a scratch
    `deriveUnwrittenPersonIds` that admits a DELETE head: 201 under
    `ann`'s id.
- [ ] **Step 3: Run** `address-holder` (red: the module is absent) and
  `api-invitation-address --filter` each new test: the two-address,
  other-organization, and gained-holder pins red as named; the
  erased-person pin is green on the tree, and is seen red after Step 4
  against its scratch.
- [ ] **Step 4: Write `deriveUnwrittenPersonIds`.** One
  `readTransaction`: the identities collection's documents
  (`deriveDocumentsAt(getCollectionPairs(IDENTITIES_PREFIX),
  IDENTITIES_PREFIX)`), and for each whose `body.kind` is `person`,
  its PII head by `getHeadPair(identityPrefixFor(id),
  PII_DOCUMENT_NAME)`; an id whose head is `null` joins; ids ascending.
  Its comment: the people whose identity PII was never written, which
  an invitation made and nobody has claimed; a tombstone is written.
- [ ] **Step 5: Write `api/address-holder.ts`.** `addressHolderOf` runs
  in one `db.readTransaction`: `holderOf(await
  deriveIdentityPiiRows(view), email)` answers `{ id, source:
  'identity-pii', pii }` when it finds one; else, for each id of
  `deriveUnwrittenPersonIds(view)`, ascending, it reads
  `memberPiiAddressesOf(view, id)`: an id whose list does not hold
  `email` is passed over; the first whose list holds it throws the
  fault where the list holds more than one address, else answers `{
  id, source: 'member-pii' }`; none answers `undefined`. Under the
  hold the view's `readTransaction` re-enters the open one. Its
  comment says why the throw is narrowed: a request that names
  neither the faulted person nor either of their addresses does not
  depend on that row, so it is answered as if the row were not there.
  `memberPiiAddressesOf` reads `identityMembershipHeads(db,
  identityId, { kind: 'every' })`, each seat's member PII head, and
  collects the `email` of each PUT whose `email` is not `''`,
  distinct, ascending. `memberPiiAddressOf` reads it: none answers
  `undefined`, one answers it, more throw the fault. The comment of
  `memberPiiAddressesOf` carries the design's "Why source 2 is sound"
  in two
  sentences: under such a person every member PII is one an
  invitation wrote, since no write lands on a pending seat and no
  organization admin's on a declined or revoked one, and their own
  door needs a password, so all hold the one address.
- [ ] **Step 6: Move the doors.** `postOrganizationInvitation` reads
  `await addressHolderOf(db, email)`; `landHoldingAddress` reads
  `await addressHolderOf(view, email)` and compares `held?.id`;
  `postSeedInvitation` reads `addressHolderOf(db, email)` and still
  throws `a seeded invitation names a seeded identity` where there is
  none. `lacksName(holder: AddressHolder | undefined)`: `true` for
  `undefined` or `member-pii`; else `const { name } = holder.pii;
  return name === '';`. Drop the imports `deno check` names unused.
- [ ] **Step 7: Run** `address-holder`, `api-invitation-address`,
  `invitation-surfaces`, `mock-data-valid`, `mock-data-pairs`,
  `api-sign-up`, `sign-up-links`. Expect green.
- [ ] **Step 8: Commit**, subject "Find an address's holder by member
  PII too". Then `./bin/test validate --syntax`.

---

### Task 40: Land a first password's identity PII under the hold

Weight: judgment. Security-bearing: the statement that gives a person
a sign-in address (A1).

**Files:**
- Modify: `api/password-tickets.ts`: `TicketVerdict` (`:171-179`),
  `judgePasswordTicket` (`:226-263`)
- Modify: `api/authentication.ts`: `nameRuling` and `NameRuling`
  (`:2194-2219`), `redemptionSiblings` (`:2263-2301`),
  `authorizeSetPassword` and its comment (`:2303-2444`)
- Test: `tests/password-tickets.test.ts`,
  `tests/api-set-password.test.ts`, `tests/pg-races.test.ts`

**Interfaces:**
- Consumes: `memberPiiAddressOf(db: DbAdapter, identityId: Id):
  Promise<string | undefined>`, which throws the two-address fault,
  and `addressHolderOf` (Task 39); `landHoldingAddress`
  (`api/invitations-domain.ts`); `formStateWrite`, `runStateWrite`,
  `SiblingContext` (`api/message-pair.ts`); `HANDLER_GENESIS`
  (`api/authentication.ts:280`, a file-local constant of the file
  `identityPiiGenesisSibling` joins); `backedWrite`
  (`api/db-backed.ts`); `seedUnwrittenInvitee` (Task 37);
  `mintPasswordTicket(): Promise<PasswordTicket>` and
  `passwordTicketSibling(name, identityId, expiresAt)`
  (`api/password-tickets.ts`); `EVENT_FOR_NOBODY`
  (`shared/notifications.ts`); `SYSTEM_MEMBER_ID`
  (`shared/types.ts`); `generateIdentifier`, `nowUtc`.
- Produces:
  - `export type TicketAddress = { readonly source: 'member-pii';
    readonly email: string } | { readonly source: 'identity-pii';
    readonly piiHeadId: Id; readonly pii: IdentityPiiEntity }` (Task
    44 keeps `{ readonly source: 'identity-pii' }` alone);
  - `TicketVerdict`'s live member: `{ readonly kind: 'live';
    readonly identityId: Id; readonly ticketHeadId: Id; readonly
    address: TicketAddress }`;
  - `NameRuling = { readonly ok: true; readonly identityPii:
    Omit<IdentityPiiEntity, 'id'> | undefined } | { readonly ok:
    false; readonly error: string }`; `nameRuling(body, address:
    TicketAddress): NameRuling`;
  - `identityPiiGenesisSibling(identityId: Id, pii:
    Omit<IdentityPiiEntity, 'id'>): StateSibling`.
  - In `tests/api-set-password.test.ts`: `unwrittenWorld():
    Promise<World & { organization: Id; adminToken: string; token:
    string; resend(): Promise<string> }>`, `resend` the same Resend
    again and the token of the link it mails. In
    `tests/pg-races.test.ts`: `unwrittenWithLink(email:
    string): Promise<{ identityId: Id; ticket: string }>`.

- [ ] **Step 1: The verdict's pins**, `tests/password-tickets.test.ts`:
  - New 'a ticket for a person with no identity PII is live with their
    seat's address': `seedUnwrittenInvitee(db,
    generateIdentifier(), 'ann@example.com', EXPIRES_AT)` and
    `landedTicket`; `judged` is `{ kind: 'live', identityId,
    ticketHeadId: <the ticket's head id>, address: { source:
    'member-pii', email: 'ann@example.com' } }`. Then
    `landMembership(…, 'revoked', …)`: the same (B1: the verdict reads
    no seat state).
  - New 'two addresses under a person with no identity PII throw at the
    verdict' (Review Focus 3): rejects with Task 39's words.
  - Flip 'a ticket for an identity with no live address is no-address'
    (`:312`). Before: service, undocumented, unaddressed, removed, and
    blank. After: the same five, and a sixth, a
    `seedUnwrittenInvitee` whose member PII is `landMemberPiiRemoval`ed
    (the operator's removal of a revoked row's address); `unaddressed`
    now reads as a person with no identity PII whose seats hold no
    address. All `no-address`.
  - Flip 'a fresh ticket is live' (`:197`): its `piiHeadId` and `pii`
    move under `address: { source: 'identity-pii', piiHeadId, pii }`,
    the same values (Task 44 keeps `{ source: 'identity-pii' }`); what
    survives is that the verdict reads the PII's head, a later version.
    Any other read of a live verdict's `piiHeadId` or `pii` (`git grep
    -n "piiHeadId" tests`) reads `address` the same way.
- [ ] **Step 2: The first password's pins**,
  `tests/api-set-password.test.ts`. Add `unwrittenWorld()`: a fresh
  adapter, an organization `Alpha`, `ADMIN` seated `admin` with its
  token, `ann = seedUnwrittenInvitee(db, organization, ANN,
  SEATED_AT)`, and `token`, the link a Resend mails: `POST
  /organizations/<organization>/invitations/<name>/deliveries/` with
  the admin's token, `If-Match` the seat's head, `{ at: nowUtc() }`,
  201, then `settled()` and the last message's token by `LINK_TOKEN`;
  and `resend()`, the same Resend again, `If-Match` the seat's head
  read again and a new `nowUtc()`, 201, answering the token of the
  link it mails, read the same way. Then:
  - 'a first password lands the identity PII genesis of the typed name
    and the invited address in its statement': `redemption(token,
    NEW, { name: ' Ann Lee ' })` is 200. `landedBy` is five rows:
    `['DELETE', PASSWORD_TICKETS_PATH, <ticket name>, <ticket head
    id>, ann]`, `['POST', AUTHORIZE_PATH, '', NIL_IDENTIFIER, ann]`,
    `['PUT', CODES_PATH, <code digest>, NIL_IDENTIFIER, ann]`, `['PUT',
    credentialsPrefixFor(ann), <cid>, NIL_IDENTIFIER, ann]`, `['PUT',
    identityPrefixFor(ann), PII_DOCUMENT_NAME, NIL_IDENTIFIER, ann]`,
    one operation id; the PII row's body is `{ name: 'Ann Lee', email:
    ANN, phone: '', bio: '' }`; the first token's `name` is `Ann Lee`;
    sign-in as `ANN` with `NEW` is 200.
  - 'a first password with no name is 400 and its link stays live':
    `{}`, `{ name: '' }`, `{ name: '  ' }`, `{ name: 7 }` each 400 `{
    error: PERSON_NAME_REFUSED }`, no lines; `pairCount` unchanged;
    `ticketMethod` `PUT`; `await
    fx.db.messagePairs.getHeadPair(identityPrefixFor(fx.ann),
    PII_DOCUMENT_NAME)` is `null` (`piiHead` throws on a null head).
  - 'a revoked invitation's link still sets a first password, and its
    person removes the revoked seat's details': revoke through the
    door (`invitationLatched`, `{ state: 'revoked', at }`, 200); the
    redemption with a name is 200; with its session, `GET
    /identities/<ann>/invitations/<name>/pii` is 200 `{ name: '',
    email: ANN, phone: '', bio: '' }` and `DELETE` there is 204;
    `addressHolderOf(db, ANN)` is `ann`, `identity-pii`; sign-in is
    200. The person holds an account and no seat.
  - 'an identity PII landed between a first password's verdict and its
    hold refuses the retry' (Review Focus 4): two Resends' links,
    `fx.token` and `second = await fx.resend()`, the pin's one call
    of `resend`; the second redeemed whole, with a name, inside
    `pausedBeforeTransactions(fx.db, [between])` around the first's
    redemption. The first redemption's first transaction on the
    adapter's backend is its hold's (its reads run through the
    adapter's own `readTransaction`). Assert: the between's 200; the
    first's whole answer is `signInRefusal(fx)`'s, its reason
    `invalid ticket: superseded`, `landedBy` `[]`; one credential; the
    PII head's name is the between's. Seen red against a scratch
    `redemptionSiblings` that drops the identity PII row: the first
    lands.
  - 'a first password whose address is freed and signed up at before
    its hold is refused, and one identity holds the address' (A1):
    revoke through the door; between the verdict and the hold, inside
    `pausedBeforeTransactions(fx.db, [between])`, the seam of Review
    Focus 4's pin, `landMemberPiiRemoval(db, organization, ann)` and a
    stranger's sign-up of `ANN` (a link by `mintSignUpToken(ANN,
    nowUtc())`, redeemed with a name and an organization name, 200).
    Assert the
    redemption's whole answer is sign-in's 401, reason `invalid
    ticket: no-address`, `landedBy` `[]`; `(await
    deriveIdentityPiiRows(db)).filter(email === ANN)` is the
    stranger alone; `await
    fx.db.messagePairs.getHeadPair(identityPrefixFor(fx.ann),
    PII_DOCUMENT_NAME)` is `null` (`piiHead` throws on a null head) and
    no credential. Seen
    red against a scratch `landHoldingAddress` that lands without
    reading again: two identity PIIs hold `ANN`.
  - Flip 'the redemption lands the same four rows whatever sessions
    stand' (`:1423`) to '… four rows whatever sessions stand, and five
    for a first password': the named leg stands; a second leg, on
    `unwrittenWorld`, lands the four plus `['PUT',
    identityPrefixFor(ann)]`, with `tokenHeadsFor(db, ann)` `[]` before
    and after.
- [ ] **Step 3: The Postgres pins**, `tests/pg-races.test.ts`. Add
  `unwrittenWithLink(email)`: `seedUnwrittenInvitee(db, ORGANIZATION,
  email, AT)`, a `mintPasswordTicket()`, and its
  `passwordTicketSibling(ticket.name, id, '2099-12-31T00:00:00.000000Z')`
  landed by `runStateWrite(db, { kind: 'events', context, siblings:
  [that sibling] })`, `context` the whole `SiblingContext` `{
  operationId: generateIdentifier(), requestId: generateIdentifier(),
  requesterIdentityId: SYSTEM_MEMBER_ID, requestAt: nowUtc(), event:
  EVENT_FOR_NOBODY }`, as `removedPii` forms it
  (`tests/api-invitation-address.test.ts:237-252`); its outcome is
  `land`, and it answers `{ identityId: id, ticket: ticket.token }`.
  Then:
  - 'a first password holds the hold in a read committed transaction':
    extract the body of 'a redemption holds the hold …'
    (`:3182-3222`) into `holdLevelsDuring(send: (db: DbAdapter) =>
    Promise<Response>): Promise<{ status: number; levels: string[];
    open: boolean[] }>`; both tests call it, the sign-up's and
    `namingRedemption(ticket, TICKET_PASSPHRASE)`'s; 200, `levels`
    `['read committed']`, `open` `[true]`.
  - 'a first password whose address is freed and signed up at before
    its hold is refused, and one identity holds it': `landMembership`
    revoked; the redemption on `pausedBeforeTransaction(db, before)`,
    where `before` lands `landMemberPiiRemoval(db, ORGANIZATION,
    invitee)` and the stranger's `signUpWith(await
    signUpLinkFor(email), SIGN_UP_PASSPHRASE, …)` (200), both
    committed. The redemption then takes the hold and reads the holder
    again in a statement of its own, after the stranger's commit:
    401 `{ error: 'invalid_grant' }`, `refusalsIn` `['invalid ticket:
    no-address']`; `holdersOf(email)` is the stranger alone;
    `credentialCount(invitee)` 0; sign-in with `SIGN_UP_PASSPHRASE`
    200.
- [ ] **Step 4: Run** `password-tickets`, `api-set-password`. Expect the
  new pins red: the verdict answers `no-address` for a person with no
  identity PII.
- [ ] **Step 5: The verdict.** In `judgePasswordTicket`, after the kind:
  a `null` PII head answers `memberPiiAddressOf(db, identityId)`'s
  address as `{ source: 'member-pii', email }`, or `no-address` where
  it is `undefined`; a DELETE head and an empty address stay
  `no-address`; a live head answers `{ source: 'identity-pii',
  piiHeadId, pii }`. Its comment says the three cases.
- [ ] **Step 6: The name rule and the rows.** `nameRuling(body,
  address)`: `member-pii` requires `displayNameOf(textField(body,
  'name'))` (else `PERSON_NAME_REFUSED`) and answers `identityPii:
  validateIdentityPiiEntity({ name, email: address.email, phone: '',
  bio: '' })`; `identity-pii` keeps today's rule on `address.pii`, a
  blank held name answering the successor's four keys and a named one
  `undefined` (or `NAME_ALREADY_SET` where `'name' in body`).
  `identityPiiGenesisSibling` forms `{ method: 'PUT', path:
  identityPrefixFor(identityId), name: PII_DOCUMENT_NAME, state: {
  ...pii }, condition: { kind: 'never-written', declarer: 'handler' }
  }` (first built with `HANDLER_GENESIS`; corrected in the task's fix
  round, see Decisions). `redemptionSiblings` takes
  `identityPii` in place of `name`: for `member-pii` its fifth row is
  `identityPiiGenesisSibling`; for `identity-pii` with `identityPii`
  set, the successor in order on `piiHeadId`, as today.
- [ ] **Step 7: The landing.** In `authorizeSetPassword`, `backed =
  backedWrite(adapter)` once before the loop, as `authorizeSignUp`
  does; each attempt forms `grantWrite(…)` and lands it by
  `landHoldingAddress(backed, verdict.address.email,
  verdict.identityId, await formStateWrite(write))` where the source is
  `member-pii`, else by `runStateWrite(adapter, write)`; it answers
  where the result is not `'diverged'` and its outcome is `land`. The
  function's comment: one statement of four rows for a person who
  holds identity PII, or five for one who holds none, the fifth their
  identity PII as a handler's never-written genesis, landed under the
  identity-creation hold, whose read again finds them the address's
  holder or starts the next attempt; the blank name's successor is
  the window's and goes in Task 44.
- [ ] **Step 8: Run** `password-tickets`, `api-set-password`,
  `api-sign-up`, `api-invitation-address`, `api-invitation-resend`,
  `api-forgot-password`, `api-invitation-names`. Expect green.
- [ ] **Step 9: Commit**, subject "Land a first password's identity PII
  under the hold". Then `./bin/test validate --syntax`; then the
  Postgres loop until `./bin/test postgres` is green.

---

### Task 41: Complete a person with no identity PII at sign-up

Weight: integration. Security-bearing: sign-up's standing decides whose
account a link completes.

**Files:**
- Modify: `api/sign-up-links.ts`: `AddressStanding` (`:205-216`),
  `addressStandingOf` (`:238-267`)
- Modify: `api/authentication.ts`: `signUpSiblings` (`:2482-2573`),
  `authorizeSignUp`'s comment (`:2575-2655`)
- Test: `tests/sign-up-links.test.ts`, `tests/api-sign-up.test.ts`,
  `tests/api-sign-up-request.test.ts`

**Interfaces:**
- Consumes: `addressHolderOf` (Task 39); `identityPiiGenesisSibling`
  (Task 40); `seedUnwrittenInvitee` (Task 37).
- Produces: `AddressStanding = { readonly kind: 'free' } | { readonly
  kind: 'unclaimed'; readonly identityId: Id; readonly latch:
  UnclaimedLatch } | { readonly kind: 'account' }`, `UnclaimedLatch =
  { readonly kind: 'genesis' } | { readonly kind: 'successor';
  readonly piiHeadId: Id; readonly pii: IdentityPiiEntity }` (Task 43
  drops `latch`).

- [ ] **Step 1: Flip 'an address stands free, unclaimed, or with an
  account'** (`sign-up-links:427`). The door-invited case's `piiHeadId`
  and `pii` move under `latch: { kind: 'successor', … }` with the same
  values; add `seedUnwrittenInvitee(db, generateIdentifier(),
  'unwritten@example.com', AT)`: `{ kind: 'unclaimed', identityId,
  latch: { kind: 'genesis' } }`. The free, removed, and four account
  cases survive.
- [ ] **Step 2: The sign-up's pin**, `tests/api-sign-up.test.ts`: 'a
  sign-up completes a person with no identity PII by its genesis':
  `seedUnwrittenInvitee(fx.db, fx.alpha, ADA, NOW)`; `signUp(await
  linkFor())` is 200; `landedBy` is nine rows (no `IDENTITIES_PATH`),
  the identity PII row at `identityPrefixFor(id)` with `supersedes`
  `NIL_IDENTIFIER` and body `{ name: NAME, email: ADA, phone: '', bio:
  '' }`; `addressHolderOf(fx.db, ADA)` is `id`, `identity-pii`; the
  alpha seat is still `pending`. Seen red on the tree: 409 `sign-up
  contended`, nothing landed (the standing reads `free`, and each
  attempt's read again under the hold finds the person by member PII
  since Task 39).
- [ ] **Step 3: The ask's pin**, `tests/api-sign-up-request.test.ts`:
  in 'each address gets exactly one mail of its kind', `const EVE =
  'eve@example.com'` joins `UNCLAIMED`, and so `EVERY_KIND`; `people`
  seeds it by `seedUnwrittenInvitee(db, organization, EVE,
  SEATED_AT)`; it gets the sign-up link, not the notice. The comment
  above `ANN` names Eve, an invitee whose identity PII was never
  written.
- [ ] **Step 4: Run** the three files. Expect Steps 1 and 2 red; Step
  3's pin is green before and after, and goes red only if the person
  is read as an account.
- [ ] **Step 5:** `addressStandingOf`: `addressHolderOf(db, email)`;
  `undefined` answers `FREE`; `member-pii` answers `{ kind:
  'unclaimed', identityId, latch: { kind: 'genesis' } }`;
  `identity-pii` keeps today's body (account by `personHasAccount` or
  kind, else the successor latch on its head). `signUpSiblings`'s
  unclaimed rows: `genesis` is `identityPiiGenesisSibling(identityId,
  validateIdentityPiiEntity({ name: input.name, email, phone: '', bio:
  '' }))`; `successor` is today's row. The free standing is unchanged
  until Task 42. The comment of `authorizeSignUp`: nine rows for an
  invitation's person, their identity PII a genesis where it was
  never written.
- [ ] **Step 6: Run** `sign-up-links`, `api-sign-up`,
  `api-sign-up-request`, `mock-data-valid`, `api-set-password`.
  Expect green.
- [ ] **Step 7: Commit**, subject "Complete a person with no identity
  PII at sign-up". Then `./bin/test validate --syntax`.

---

### Task 42: Land no identity PII in an invitation

Weight: integration. Security-bearing: from here no request of an
organization admin writes identity PII for an invitee (word 7, path 6).

**Files:**
- Modify: `api/invitations-domain.ts`: `newPersonSiblings`
  (`:1246-1281`), its call in `postOrganizationInvitation`
  (`:1519`) and the function's comment (`:1393-1439`)
- Modify: `api/authentication.ts`: `signUpSiblings`'s free rows
- Test: `tests/api-invitation-address.test.ts`, `tests/api-sign-up.test.ts`,
  `tests/sign-up-links.test.ts`, `tests/pg-races.test.ts`, and the
  flips of Step 1

**Interfaces:**
- Consumes: `identityPiiGenesisSibling` (Task 40); `addressHolderOf`
  (Task 39).
- Produces: `newPersonSiblings(identityId: Id): StateSibling[]`, the
  identity `{ id, kind: 'person' }` alone, a handler genesis.

- [ ] **Step 1: The flips.** Each asserts an invited new person's
  identity PII today; after, the address on the seat's member PII and
  the holder by it. `holdersOf` helpers stay for identity PII holders;
  a new address's holder reads `addressHolderOf(db, email)`, `id` and
  `source: 'member-pii'`.
  - `api-invitation-address` 'an invitation to a new address lands one
    statement' (`:577`): the shapes lose the identity PII row and its
    body assertion; the PII head at `identityPrefixFor(identityId)` is
    `null`. The five other rows, two statements, the `&name` link, and
    `[ring, ring]` survive. Its comment: "the received request and
    four documents".
  - `api-invitation-address` 'an invitation whose address gains an
    identity …' (`:1612`) and 'a statement the ledger refuses …'
    (`:1781`): `holdersOf(NEW)` reads `addressHolderOf`.
  - `api-organization-memberships` 'an organization admin lands an
    address on a new identity only by invitation' (`:482`): after the
    invitation, `deriveIdentityPiiRows` holds no row of `email`, and
    `addressHolderOf(db, email)` is `invitee`, `member-pii`. The 400,
    405, and 403 legs survive.
  - `adapters-invitations` 'grant by an address no identity holds …'
    (`:534`), `api-member-pii` 'an organization admin's DELETE on a
    declined or a revoked seat …' (`:714`), `api-member-pii-join`
    'the invitations view joins a pending seat's document …'
    (`:188`): the invitee's id from `addressHolderOf`.
  - `pg-races` 'two organizations invite one new address at once'
    (`:2634`): `addressHolderOf(db, email)` is `first.identity_id`,
    `member-pii`, and no identity PII row holds `email`: the second
    found the first through member PII. Comments of 'a sign-up and a
    set-password link for one person' (`:3115-3120`, `:3146-3148`):
    both write the person's identity PII genesis and take the hold; the
    racing one waits on the hold, then reads again (assertions
    survive). 'two links for one address …' (`:2890-2902`): an
    unclaimed person's identity PII genesis orders them as well.
  - `api-sign-up` 'a sign-up and a set-password link … the set landing
    first' (`:1017`): its comment says both write the genesis; 'the
    sign-up landing first' (`:1038`): its seam is
    `pausedBeforeTransactions(fx.db, [up])`, since the first password's
    statement runs in the hold's transaction, which
    `pausedBeforeStatement` does not see. Assertions survive. Delete
    `pausedBeforeStatement` and its comment (`:477-504`), which
    nothing else in the file calls: `deno.json:23` sets
    `noUnusedLocals`, so the commit's `--syntax` gate is red while it
    stays. `pg-races`' own `pausedBeforeStatement` (`:1195`) is
    another function and stays.
  - `sign-up-links` (`:427`): the door-invited case is `latch: { kind:
    'genesis' }`.
  - Run the whole memory suite once by the edit loop over
    `tests/*.test.ts` with `--parallel`; any other red that asserts an
    invited new person's identity PII flips by the same rule and is
    named in the commit's task report.
- [ ] **Step 2: The new pins**, `tests/api-invitation-address.test.ts`:
  - 'an organization admin writes no identity PII for an invitee'
    (Review Focus 1): invite `NEW`; `PUT /identities/<invitee>/pii`
    with the admin's token and `If-None-Match: *`, sent with each of
    two bodies, the planted address `{ name: 'Planted', email:
    'planted@example.com', phone: '', bio: '' }` and the empty one `{
    name: 'Planted', email: '', phone: '', bio: '' }`, is 403 `{
    error: 'forbidden: PUT /identities/' + invitee + '/pii names an
    identity outside this organization' }` for both (the pathname as
    the fence prints it; `tests/api-invitation-accept-pii.test.ts`'s
    `outside` is the form); `DELETE` there is the same 403 with
    `DELETE`; `ownerPairsOf` unchanged; the PII head at
    `identityPrefixFor(invitee)` is `null`; `addressHolderOf(db, NEW)`
    is `invitee`, `member-pii`; `addressHolderOf(db,
    'planted@example.com')` `undefined`. Seen red against a scratch
    identity fence that admits a pending seat (`membershipOf` replaced
    by any seat in `identityMembershipHeads`): the planted address is
    the freeze's 409 `{ error: 'the address cannot be changed here' }`
    (`ADDRESS_FROZEN`, `api/routes.ts:2719`: an empty slot admits only
    `''`); the `email: ''` body is 201, the slot is written, and
    `addressHolderOf(db, NEW)` is `undefined`, so the invitee's link
    dies `no-address`.
  - 'an invited person with no password is answered sign-in's 401 and
    forgot password's 202 with no mail': sign-in as `NEW` with any
    password is `signInRefusal`'s whole answer; forgot for `NEW` is
    202 and after `settled()` no message; forgot for a seeded account's
    address in the same handler mails one (the door is live).
- [ ] **Step 3: Run** `api-invitation-address`. Expect the shapes flip
  red and the new pins green except as their scratch names.
- [ ] **Step 4:** `newPersonSiblings(identityId)` lands the identity
  alone; its comment: a person born at an address no identity holds,
  whose identity PII is their own first statement's, the first
  password's or sign-up's. `postOrganizationInvitation` calls it with
  the id; its comment lists "for a new address, the identity, a
  handler genesis, and no identity PII". `signUpSiblings`'s free rows
  are `[...newPersonSiblings(identityId),
  identityPiiGenesisSibling(identityId, validateIdentityPiiEntity({
  name: input.name, email, phone: '', bio: '' }))]`.
- [ ] **Step 5: Run** the memory suite as in Step 1, and the browser
  loop on `invite-address` and `set-password`. Expect green.
- [ ] **Step 6: Commit**, subject "Land no identity PII in an
  invitation". Then `./bin/test validate --syntax`; then the Postgres
  loop until `./bin/test postgres` is green.

---

### Task 43: Stand an address with identity PII as an account

Weight: integration. Security-bearing: only a person nobody has
proved is completed by a sign-up.

**Files:**
- Modify: `api/sign-up-links.ts`: `AddressStanding`,
  `addressStandingOf`, `personHasAccount`'s comment (`:221-226`)
- Modify: `api/authentication.ts`: `signUpSiblings`
- Test: `tests/sign-up-links.test.ts`, `tests/api-sign-up.test.ts`,
  `tests/api-sign-up-request.test.ts`, `tests/mock-data-valid.test.ts`

**Interfaces:**
- Consumes: `seedUnwrittenInvitee(db, organizationId, email, at):
  Promise<Id>` (Task 37); `landMemberPiiRemoval(db, organizationId,
  identityId): Promise<VisiblePair>` (`tests/membership-fixtures.ts`);
  `seedIdentityProvider(db, identityId, id, body): Promise<void>`
  (`tests/identity-fixtures.ts:190`); `deriveUnwrittenPersonIds(db:
  DbAdapter): Promise<Id[]>` (Task 39, `api/derive-identity-spine.ts`);
  `invited(fx, email, at): Promise<{ readonly identityId: Id; readonly
  name: string }>` (`tests/api-sign-up.test.ts:221`).
- Produces: `AddressStanding = { readonly kind: 'free' } | { readonly
  kind: 'unclaimed'; readonly identityId: Id } | { readonly kind:
  'account' }`; `personHasAccount` stays, forgot password's alone.

- [ ] **Step 1: Flip** `sign-up-links` (`:427`): both unclaimed cases
  are `{ kind: 'unclaimed', identityId }`; add `held =
  personHolding(db, 'held@example.com')`, identity PII and no
  password, seat, or service, which also holds a provider link,
  `seedIdentityProvider(db, held, generateIdentifier(), {
  identity_id: held, provider: 'google', provider_subject:
  'sub-held', action: 'linked', at: '2026-01-01T00:00:00.000000Z' })`:
  `{ kind: 'account' }` (closes TODO.md's "A sign-up for a named
  person with no password and no seat latches nothing", and pins the
  oracle of "A person with only a provider link reads to sign-up as
  unclaimed", which Task 48 closes).
- [ ] **Step 2: Flip** `api-sign-up`: `standingAt` drops its
  `seedIdentityPii` (comment: "an invitation made a person with no
  identity PII"); 'one statement lands exactly these rows
  (unclaimed)': phone and bio `''` in both standings, and every row's
  `supersedes` `NIL_IDENTIFIER` (the `followed` latch goes); 'three
  attempts each raced are 409 …': before, the person's PII phone moved
  before each attempt; after, each move frees the address and invites
  it again, so each attempt's read again finds a new holder: `moved`
  is `if (person !== undefined) await landMemberPiiRemoval(fx.db,
  fx.alpha, person); person = (await invited(fx, ADA, NOW))
  .identityId;`, the current holder's document removed before the
  new invitee is taken as `person` (with the first person kept, the
  second `invited(…)` would be served their pending seat, 200, and
  its own 201 assertion fails); `phone` and the `seedIdentityPii`
  move go. 409 `sign-up contended`, `hashed` `[NEW]`, nothing landed,
  no organization, and `credentialCount(fx.db, person)` 0 survive.
  - `api-sign-up-request`'s `people`: Bea, the one `UNCLAIMED` address,
    was `seedPersonIdentity(db, bea, piiOf('', BEA))`, a person with
    `name: ''` identity PII, which now stands as an account; it becomes
    `seedUnwrittenInvitee(db, organization, BEA, SEATED_AT)`, and the
    `bea` id goes (`noUnusedLocals`), since the fixture mints its own.
    Task 41's added address goes: `EVE` leaves `UNCLAIMED` and
    `people`, since Bea is now that person; the comment names Bea as
    that invitee and drops Eve. The tests that ask for `BEA` (`:355`,
    `:560`, `:611`, `:801`, `:873`) keep their assertions.
  - `mock-data-valid` 'no seeded address stands unclaimed'
    (`:559-578`). Before: no identity PII address of either seed
    stands `unclaimed`, which from Step 4 holds of any seed, since an
    address a live identity PII holds is then `account` by rule. After:
    for both seeds (`seededDb()` and the bootstrapped adapter) `await
    deriveUnwrittenPersonIds(db)` is `[]`, and the loop stays. Its
    comment becomes: "A sign-up completes a person with no identity
    PII, found by a seat's member PII. The seeds write below the
    doors, so neither may leave such a person." It imports
    `deriveUnwrittenPersonIds` beside `deriveIdentityPiiRows`. It is
    green before Step 4 and after (neither seed holds such a person);
    seen red against a scratch `seedUnwrittenInvitee(db,
    generateIdentifier(), 'scratch@example.com', AT)` on the mock
    seed's adapter before the check: `[<that id>]`.
- [ ] **Step 3: Run** `sign-up-links` and `api-sign-up`. Expect
  `sign-up-links` red (the `latch` key, and `held@example.com`
  standing `unclaimed`) and the api-sign-up flips green: from Task 42
  their invitee holds no identity PII. Add to `api-sign-up` 'a link
  for a person who holds identity PII and no account is refused as an
  account': `seedPersonIdentity(fx.db, id, { name: '', email: ADA,
  phone: '', bio: '' })`, no password and no seat; `signUp(await
  linkFor())` is sign-in's 401 with `refusalLogged(lines,
  'has-account')`, `landedBy` `[]`, and `holdersOf(fx.db)` `[id]`. It
  is red before Step 4 (200, the window's successor).
  `api-sign-up-request` and `mock-data-valid` are green.
- [ ] **Step 4:** `addressStandingOf`: `undefined` is `FREE`,
  `member-pii` `{ kind: 'unclaimed', identityId }`, `identity-pii`
  `ACCOUNT`. `signUpSiblings`'s unclaimed rows are the genesis alone.
  `personHasAccount`'s comment names forgot password as its reader.
- [ ] **Step 5: Run** `sign-up-links`, `api-sign-up`,
  `api-sign-up-request`, `api-forgot-password`, `mock-data-valid`.
  Expect green. A fixture person with identity PII and no account
  reads as an account now; Bea (Step 2) is the one the plan's scratch
  run knows. Any other red where such a person meant an invited one
  becomes `seedUnwrittenInvitee` by the same rule and is named in the
  task report.
- [ ] **Step 6: Commit**, subject "Stand an address with identity PII
  as an account". Then `./bin/test validate --syntax`.

---

### Task 44: Ask a name only of a person with no identity PII

Weight: integration. The window closes.

**Files:**
- Modify: `api/authentication.ts`: `nameRuling`, `redemptionSiblings`,
  `authorizeSetPassword`'s comment
- Modify: `api/password-tickets.ts`: `TicketAddress`,
  `judgePasswordTicket`
- Modify: `api/address-holder.ts`: `AddressHolder`, `addressHolderOf`
- Modify: `api/invitations-domain.ts`: `lacksName`
- Test: `tests/api-set-password.test.ts`,
  `tests/password-tickets.test.ts`,
  `tests/api-invitation-address.test.ts`,
  `tests/browser/set-password.test.ts`

**Interfaces:**
- Consumes: `unwrittenWorld(): Promise<World & { organization: Id;
  adminToken: string; token: string; resend(): Promise<string> }>`
  (Task 40, `tests/api-set-password.test.ts`);
  `pausedBeforeTransactions(db: BackedDbAdapter, betweens: readonly
  (() => Promise<void>)[]): DbAdapter`
  (`tests/fixtures/paused-before-transactions.ts`);
  `seedIdentityPii(db, id, pii: { name; email; phone; bio }):
  Promise<void>` (`tests/identity-fixtures.ts:211`);
  `landMemberPiiRemoval` (`tests/membership-fixtures.ts`).
- Produces: `TicketAddress = { readonly source: 'identity-pii' } | {
  readonly source: 'member-pii'; readonly email: string }`;
  `AddressHolder = { readonly id: Id; readonly source: 'identity-pii' |
  'member-pii' }`; `lacksName(holder)` is `holder === undefined ||
  holder.source === 'member-pii'`.

- [ ] **Step 1: Flip** `api-set-password`, each to `unwrittenWorld`
  where its person is to give a name:
  - 'a named identity refuses name' (`:931`) becomes 'a person who
    holds identity PII refuses name, whatever it holds': `world('Ann')`
    and `world('')` each; `'Mallory'`, `''`, `null` each 400 `the name
    is already set`, nothing stored; without a name 200 and the PII
    head unchanged.
  - 'a blank name is required and lands' (`:855`): deleted; its point,
    that a person with no name gives one and it lands, is Task 40's 'a
    first password lands the identity PII genesis …' and 'a first
    password with no name is 400 …'; its `name: ''` person is
    `:931`'s second case.
  - 'the link refuses each refused name' (`:897`), 'the link lands
    each accepted name trimmed' (`:915`), 'a refused ticket is 401
    whatever the name rule would say' (`:960`), 'no column fa_api reads
    holds the token …' (`:1835`): `unwrittenWorld`; assertions
    survive, each taking its link as `fx.token` in place of
    `linkToken(fx)`, which forgot password cannot mail to an invitee
    (`:915` makes one `unwrittenWorld` per name), the trimmed name read
    from the identity PII genesis.
  - 'a PII removed between the verdict and the statement refuses the
    redemption' (`:981`): its race is the operator's removal of the
    revoked seat's member PII between the verdict and the hold:
    revoke, the link `fx.token`, `pausedBeforeTransactions(fx.db, [() =>
    landMemberPiiRemoval(fx.db, fx.organization, fx.ann)])`, whole
    401, reason `invalid ticket: no-address`, `landedBy` `[]`, `await
    fx.db.messagePairs.getHeadPair(identityPrefixFor(fx.ann),
    PII_DOCUMENT_NAME)` is `null` (`piiHead` throws on a null head),
    `ticketMethod` `PUT`.
  - 'a PII changed between the verdict and the statement is read
    again, never overwritten' (`:1030`): deleted. Its point, that a
    statement lands on the head it read again and overwrites nothing,
    is `:1007`'s, which stands (its person holds identity PII and lands
    four rows, the head unchanged), and `:931`'s second case; and for
    a person with no identity PII, Task 40's 'an identity PII landed
    between a first password's verdict and its hold refuses the
    retry'. No write of anyone but the person reaches a person with no
    identity PII (Task 42's 'an organization admin writes no identity
    PII for an invitee').
  - 'a name set between the verdict and the statement is the name
    rule's 400 on the retry' (`:1047`) becomes 'an identity PII written
    between a first password's verdict and its hold is the name rule's
    400 on the retry'. Before: `seatedWorld('')`, an organization
    admin's PUT of `piiOf('Ann')` raced by `interleaved` into the
    blank-name successor; 400, the PUT standing. After: no door writes
    such a slot, but each attempt rules the name again
    (`api/authentication.ts:2404-2411`), so a slot written with no
    newer credential, which only a planted identity PII makes, makes
    the retry the name rule's 400. `unwrittenWorld`; the redemption
    `redemption(fx.token, NEW, { name: 'Mallory' })` sent through
    `pausedBeforeTransactions(fx.db, [() => seedIdentityPii(fx.db,
    fx.ann, { name: 'Planted', email: ANN, phone: '', bio: '' })])`:
    the plant lands before the first attempt's hold, whose genesis
    meets a written slot and goes stale; the retry's verdict reads the
    planted head. Assert: 400 `{ error: 'the name is already set' }`;
    `landedBy` `[]`; `ticketMethod(fx.db, fx.token)` `PUT`; the PII
    head's name is `Planted`, as planted. What survives: a name the
    store already holds is never overwritten by a link, and the link
    stays live. It is green before Step 3 and after (the window's
    branch refuses a sent name beside a held one too); seen red
    against a scratch `nameRuling` whose `identity-pii` branch ignores
    `name`: 200.
  - 'three attempts each raced answer 409 …' (`:1071`) becomes 'a first
    password whose address another identity holds answers 409 after
    three attempts, stores nothing, and hashes once': `unwrittenWorld`
    and its link `fx.token`, then `seedPersonIdentity` of a stranger at
    `ANN` past the doors; 409 `set-password contended`, no lines,
    `hashed` `[NEW]`, `landedBy` `[]`, `ticketMethod` `PUT`; after the
    stranger's PII is DELETEd past the doors, the link redeems with a
    name, 200.
  - 'a named person's PII removed between the verdict and the
    statement is not restored' (`:1007`) stands as it is: its person
    holds identity PII and lands four rows.
  - Delete `piiWritten` and its comment (`:514-527`): the `:1030`
    deletion and the `:1047` and `:1071` flips drop its three calls,
    and `deno.json:23` sets `noUnusedLocals`.
  - `password-tickets` 'a fresh ticket is live': `address` is `{
    source: 'identity-pii' }`; the head read survives in Task 40's
    `:312` flip, whose removed and blank cases read the head.
  - `api-invitation-address` 'without a password it gets a ticket'
    (`:858`): the link asks for no name in all four cases, `cid`'s
    `name: ''` among them: each holds identity PII. The ticket, its
    expiry, and the holder survive.
  - `tests/browser/set-password.test.ts` 'the server asks for a name; a
    blank one is no name' (`:521`): its newcomer is an invitee, made
    by `POST /api/organizations/AjdvjuECVZEgZoFajaIEkg/invitations/`
    with `await organizationToken()` and `operation-id`, `{ email:
    NEWCOMER_EMAIL, at: nowUtc(), expiresAt:
    '2099-12-31T00:00:00.000000Z' }`, 201, and its link is
    `linkMailedTo(origin, NEWCOMER_EMAIL, before)` after `settled()`.
    The page's steps and assertions survive.
- [ ] **Step 2: Run** `api-set-password`, `password-tickets`,
  `api-invitation-address`, and browser `set-password`. Expect three
  red: `:931`'s `world('')` case (200, the window's successor),
  `password-tickets` 'a fresh ticket is live' (the verdict still
  carries `piiHeadId` and `pii`), and `api-invitation-address:858`'s
  `cid` case (its link ends `&name`). Every other flip is green
  before Step 3, because a person with no identity PII is ruled by
  Task 40's branch: `:897`, `:915`, `:960`, `:1835`, `:981` (the
  removal frees the address, so the hold diverges and the retry is
  `no-address`), `:1071` (the stranger holds `ANN`, so each attempt
  diverges), `:1047` (the window's branch refuses a sent name beside
  a held one), and browser `:521`.
- [ ] **Step 3:** `nameRuling`'s `identity-pii` branch is `'name' in
  body ? NAME_ALREADY_SET : { ok: true, identityPii: undefined }`;
  `redemptionSiblings`'s fifth row is the genesis alone;
  `TicketAddress`, `AddressHolder`, and `lacksName` take their final
  forms; `judgePasswordTicket` and `addressHolderOf` stop forming
  `piiHeadId` and `pii`. `authorizeSetPassword`'s comment loses the
  successor, and so does the RESIDUAL paragraph's first sentence where
  it names one.
- [ ] **Step 4: Confirm the window is shut.**
  `git grep -nE 'piiHeadId|latch|successor' -- api/authentication.ts api/password-tickets.ts api/sign-up-links.ts api/address-holder.ts`
  answers no line that names identity PII; `deno check --frozen api
  client shared server tests web-app` passes.
- [ ] **Step 5: Run** the memory suite as in Task 42's Step 1, and
  browser `set-password` and `invite-address`. Expect green.
- [ ] **Step 6: Commit**, subject "Ask a name only of a person with no
  identity PII". Then `./bin/test validate --syntax`.

---

### Task 45: Document the invitee's identity PII in API.md

Weight: mechanical. Each passage says what Tasks 37–44 make true. Line
numbers are this plan's commit's; find each by its words.

- [ ] **Step 1:** Forgot password (`:175-190`): "a password credential
  of any status or an accepted seat (`personHasAccount`)" stands; it
  now reads live identity PII alone.
- [ ] **Step 2:** The invitation (`:648-705`): the handler reads the
  address's holder, the identity whose live identity PII holds it, or
  else a person whose identity PII was never written whose seat's
  member PII holds it (`addressHolderOf`, `api/address-holder.ts`);
  for a new address the statement lands `PUT /identities/<id>` `{ id,
  kind: 'person' }`, a handler genesis, and no identity PII; the link
  asks for a name where the person holds no identity PII. The 409 row
  stands.
- [ ] **Step 3:** Resend (`:722-748`): it reads the seat's member PII,
  then the invitation's head, and judges the seat on the head; it
  mails the seat's member PII address, reads no identity PII, and
  rings once, with its delivery event: the ticket's statement rings
  nobody. "a new ticket where the person still holds no live password,
  else the notice" stands. The 409 row:
  "the invitation is not pending, or has expired by the request's
  moment". The 500 row adds "a pending invitation
  whose member PII is not the pending-era document, the store's
  fault, before any count".
- [ ] **Step 4:** `set-password` (`:1432-1462`): a live ticket whose
  person holds no identity PII needs a name by the name rule, and a
  person who holds identity PII who sends `name` is 400 `the name is
  already set`; on success one statement lands four rows, or five for
  a person with no identity PII, the fifth their identity PII, `{
  name, email, phone: '', bio: '' }`, a handler's genesis latched
  never-written (stale over any head, a tombstone too), the address
  the one their seats' member PII hold, under the identity-creation
  hold, whose holder read again starts the next attempt where it is
  not this person. "Only the PII of a person with no name …" becomes:
  the 409 is three attempts whose read again finds another holder. A
  genesis that meets a written slot, a tombstone included, lands
  nothing and starts the next attempt, whose verdict refuses the
  ticket: sign-in's 401.
- [ ] **Step 5:** `sign-up` (`:1464-1500`): an address with an account
  is one whose holder holds live identity PII, or is no person; nine
  rows complete a person with no identity PII, their identity PII a
  genesis latched never-written; the identity and its PII, or the PII
  genesis, in place of
  "the PII successor that keeps its phone and bio".
- [ ] **Step 6:** "The statement judges the value" (`:543-556`): the
  handler's never-written latches gain a third, "and for the identity
  PII a first password or a sign-up lands for a person who held none,
  so a removed identity PII is never written over".
- [ ] **Step 7: The grep.**

  ```bash
  grep -nE "its PII .\{ name: '', email|PII successor|holds no address to send|live PII holds no address" API.md
  ```

  answers 0. List any line that stays and why.
- [ ] **Step 8: Commit**, subject "Document the invitee's identity PII
  in API.md". Then `./bin/test validate --syntax`.

---

### Task 46: Correct ARCHITECTURE.md and SCHEMA.md for invitees

Weight: mechanical.

- [ ] **Step 1:** ARCHITECTURE.md, the invitation (`:1190-1237`):
  "reads which identity's live PII holds the address" becomes "reads
  who holds the address (`addressHolderOf`): the identity whose live
  identity PII holds it, else a person whose identity PII was never
  written, by their seats' member PII"; "a new `person` identity and
  its PII `{ name: '', … }`" becomes "a new `person` identity, and no
  identity PII"; the link asks for a name where the person holds no
  identity PII.
- [ ] **Step 2:** Resend (`:1250-1268`): the address is the pending
  seat's member PII's; the seat's document is read before the head;
  no identity PII is read; the ticket's statement rings nobody, so
  every Resend rings once. "holds no live password, else the notice"
  (`:1253-1256`) stands.
- [ ] **Step 3:** The address gates (`:1270-1302`): "the identity PII
  entity, which the PII PUT and the invitation's new person both form"
  becomes "which the PII PUT, the first password, and sign-up form";
  "whose new person's PII and seat's member PII carry the address"
  becomes "whose seat's member PII carries the address". The kind
  paragraph (`:1360-1372`) stands.
- [ ] **Step 4:** Forgot password (`:1374-1384`): "the account of
  `addressStandingOf`" goes; `personHasAccount` is forgot password's
  own. Sign-up (`:1386-1416`): the founder's statement lands their
  identity PII as a genesis too.
- [ ] **Step 5:** `## KNOWN seams` (`:2156-2163`): the named person's
  removal: "the statement latches the PII head only where the stored
  name was blank" becomes "the statement writes identity PII only for
  a person who holds none, as a genesis".
- [ ] **Step 6:** SCHEMA.md `## Secrets` (`:223-252`): a ticket holds
  no address; its redemption reads the person's identity PII, or,
  where that was never written, the address their seats' member PII
  hold, and lands their identity PII as a genesis under the
  identity-creation hold; the sign-up link's last sentence names the
  genesis beside the PII latch. `## The fence` (`:310-318`): the hold
  is the one under which an invitation, a sign-up redemption, or a
  first password decides who holds its address.
- [ ] **Step 7: The grep.**

  ```bash
  grep -nE "and its PII \`\{ name: ''|the account of \`addressStandingOf\`|invitation's new person both form|only where the stored|new person's PII" ARCHITECTURE.md SCHEMA.md
  ```

  (5 hits today) answers 0. AGENTS.md holds no stage 3 sentence: `grep -nE
  'newPersonSiblings|nameless|address-only' AGENTS.md` answers 0.
- [ ] **Step 8: Commit**, subject "Correct ARCHITECTURE.md and
  SCHEMA.md for invitees". Then `./bin/test validate --syntax`.

---

### Task 47: Walk the invitee's first password in TEST-PLAN.md

Weight: mechanical. No case is added (Decisions). The serial walk
reaches these three in order: AA5 invites `jordan.rivera@example.com`,
a new address, and sets its first password, which lands Jordan's
identity PII; B35 scores from AA5; V13 invites
`resend.walk@example.com` and Resends to Riley, who has a password,
and to D.

- [ ] **Step 1:** AA5's pin (`:931-942`): 'an invitation to a new
  address lands one statement' decides "the identity, no identity PII,
  the seat's member PII, the pending membership, and the ticket"; add
  `tests/api-set-password.test.ts` 'a first password lands the
  identity PII genesis of the typed name and the invited address in
  its statement' (decides the name the sidebar shows).
- [ ] **Step 2:** B35 (`:2089`): "The seed holds no person without
  identity PII, who is the person mailed a link whose fragment ends
  `&name`"; the rest stands.
- [ ] **Step 3:** V13's pins (`:7299-7325`) add
  `tests/api-invitation-resend.test.ts` 'Resend answers and rings
  alike whatever the invitee's identity PII holds' and 'an accept
  between Resend's two reads is the seat's 409 and sends nothing'.
- [ ] **Step 4: The grep.**

  ```bash
  grep -nE "address-only PII|without a stored name" TEST-PLAN.md
  ```

  answers 0; every test name the steps cite
  is one Tasks 37–44 committed (`git grep -n "<name>" tests` finds
  each).
- [ ] **Step 5: Commit**, subject "Walk the invitee's first password in
  TEST-PLAN.md". Then `./bin/test validate --syntax`.

---

### Task 48: Correct TODO.md for the invitee's identity PII

Weight: mechanical. Ranks stand unless a step says otherwise.

- [ ] **Step 1: Close** "A sign-up for a named person with no password
  and no seat latches nothing of their credentials" (`:3483-3494`): no
  person holds identity PII before a password, and the genesis is the
  latch (Task 43's account case).
- [ ] **Step 2: Close** "A person with only a provider link reads to
  sign-up as unclaimed" (`:3506-3514`), beyond the design's list (see
  Decisions). Its oracle, "a person holding a provider link reads as
  an account", is pinned by `tests/sign-up-links.test.ts` 'an address
  stands free, unclaimed, or with an account', whose
  `held@example.com` person holds a provider link and stands
  `account` (Task 43, Step 1); the close names that test.
- [ ] **Step 3: Correct** "Delete a pending invitation after
  `expires_at`" (`:1726-1745`): an expired invitation to a new address
  leaves the identity and the seat's member PII, with its unspent
  ticket and its delivery events, and no organization admin removes
  those details, before a revocation or after it (B1).
- [ ] **Step 4: Correct** "An invitation stores an address nobody has
  proved" (`:1759-1768`): it stores the identity, and the address in
  the seat's member PII, and no identity PII.
- [ ] **Step 5: Correct** "Invitation timing" (`:1769-1777`): two more
  rows than one to a known person, the identity and the ticket; and
  Resend lands one statement more, its ticket's, where the invitee
  holds no live password (L2); and the holder's second source runs
  only where no live identity PII holds the address, so such an
  invitation also reads more than one to an account. And it names
  the write budget: a ticket is one row more against a count that
  refuses, the actor's writes for an invitation and the actor's
  sign-ins for a Resend (`accountsOf`, `api/write-budget.ts`), so an
  organization admin who brings that count to one row below
  `SMALL_WRITE_BUDGET` reads, from a later 429, whether a ticket
  rode. The oracle gains: an invitation and a Resend charge the same
  rows whether or not a ticket rides. Its `Rank:` stands.
- [ ] **Step 6: Correct** "A person's stored PII holds an `id` from one
  door and none from two" (`:1842-1862`): the two doors that store the
  four keys are the first password and sign-up, both by
  `identityPiiGenesisSibling` (`api/authentication.ts`).
- [ ] **Step 7: Correct** "An invitation's PII scan grows with every
  identity" (`:2319-2345`); this unit corrects it and does not fix it.
  The entry says what a lookup no live identity PII answers costs, in
  reads: 1 + N, the identities collection and each identity's PII
  history, as today; then 1 + P, the collection again and each of the
  P `person` identities' PII head, which the first pass has just read
  (`deriveUnwrittenPersonIds`, `api/derive-identity-spine.ts`); then,
  for each never-written person scanned, one seats read and one member
  PII head per seat (`addressHolderOf`, `api/address-holder.ts`). An
  invitation or a sign-up redemption of such an address runs it twice,
  the second time under the hold; a first password runs it once,
  under the hold, and so joins the hold's queue. The never-written
  people are every invitation nobody claimed, and no door removes
  one, so the last part grows with every unclaimed invitation and its
  seats. The smallest fix
  becomes: find who holds an address, by either source, in one
  statement. The oracle becomes: the hold's time grows neither with
  the number of identities nor with the number of unclaimed
  invitations. Its `Rank:` stays `2 · XII · C1`: harm 2, as the
  entry's measured hold already ranks it (300 ms at 1,000 identities
  on a local Postgres), the second source adding reads to the same
  wait; XII, performance; C1, the one-statement read is still a few
  commits.
- [ ] **Step 8: Correct** "No route removes the PII of an invitee who
  never signed in" (`:2499-2519`): stays open (B1). From stage 3 the
  address is in the seat's member PII and the invitee holds no
  identity PII; an organization admin's removal is refused while the
  seat is pending, declined, or revoked, and an invitee with no
  password holds no token for their own door, so the address stays
  readable to `fa_api` until its person claims and removes it, or the
  operator removes it by SQL. Its oracle gains: the removal, whoever
  makes it, tells an organization admin nothing of who else holds the
  address.
- [ ] **Step 9: Add** an entry, in TODO.md's form and at the place its
  `Rank:` gives it: "A stored PII body that fails its validator
  answers 400 to every lookup that decodes it." The body: a stored
  identity PII or member PII pair is decoded by the write gate's
  validator (`piiEntityOf` for `deriveIdentityPiiRows`;
  `validateMemberPiiEntity` in `memberPiiAddressesOf`,
  `api/address-holder.ts`, and in `memberPiisOf`,
  `api/invitations-domain.ts`), so a stored body it refuses throws a
  `ValidationError`, which the API answers 400 with the validator's
  words and does not log. The holder scan decodes every identity PII
  row, and every seat of every person with no identity PII, so one
  such row answers 400 to every invitation and sign-up of an address
  without an account, and the roster read 400s for its organization.
  No door stores one: it needs an operator's SQL or a validator
  tightened under stored rows. `storedTicketOf`
  (`api/password-tickets.ts`) and Resend's `pendingEraAddressOf` wrap
  theirs as the store's fault. Smallest fix: one decode for stored
  bodies that throws an `Error` naming the pair's id, and a scan that
  passes over a row whose address it cannot read for a request that
  does not name its person. Oracle: a stored body the gate refuses is
  a logged 500 for the request that names its person or its seat, and
  no other request's answer changes. `Rank: 2L · I · C2`: harm 2L,
  a wrong status a client meets only after a second fault; I,
  reliability; C2, every stored-body decode moves.
- [ ] **Step 10: The grep.**

  ```bash
  grep -nE 'newPersonSiblings|address-only PII|redemptionSiblings|RESEND_NO_ADDRESS' TODO.md
  ```

  lists only lines Step 6 and Step 9 wrote; name each that stays and
  why.
- [ ] **Step 11: Commit**, subject "Correct TODO.md for the invitee's
  identity PII". Then `./bin/test validate --syntax`.

---

### Task 49: Run the whole browser suite and fix what it finds

Weight: integration.

- [ ] **Step 1:** On a clean tree, run `./bin/test browser` (Chrome by
  `FA_CHROME`; with the sandbox off if it refuses Chrome). Record its
  last line.
- [ ] **Step 2:** For each red, find the cause, write the fix as its
  own commit with its own subject (test first where it is the
  product's), run `./bin/test validate --syntax`, and run the suite
  again. Done when the suite is green.
- [ ] **Step 3:** Report each red found, its cause, and its commit.

---

### Task 50: Squash and run the gates

Weight: integration.

- [ ] **Step 1: Rebase** onto master if it moved: `git rebase master`.
- [ ] **Step 2: Squash stage 3 to its commits.** Every commit before
  Task 37's, stages 1 and 2 and this plan's, stays as it is. The
  anchor is Task 37's subject, which no other commit carries. A
  correction of this plan or of the design made during the build
  changes only files under `docs/superpowers/` and stays apart, ahead
  of the feature. `T1` and `T2` are the squashing session's own
  trailers.

  ```bash
  TIP=$(git rev-parse HEAD)
  FIRST=$(git log --format=%H -1 master..HEAD \
      --grep="^Mail a Resend at the seat's member PII address$")
  test -n "$FIRST" || { echo 'anchor missing'; exit 1; }
  git reset --hard "$FIRST^"
  for C in $(git rev-list --reverse "$FIRST^..$TIP"); do
      git diff-tree --no-commit-id --name-only -r "$C" \
          | grep -qv '^docs/superpowers/' || git cherry-pick "$C"
  done
  ONE=$(git commit-tree "$TIP^{tree}" -p HEAD \
      -m 'Write no identity PII for an invitee' -m "$T1
  $T2")
  git reset --hard "$ONE"
  git diff --stat "$TIP" HEAD
  git log --oneline master..HEAD
  ```

  Expect no "anchor missing" and an empty diff. The log shows stages
  1 and 2 as they stand, then "Plan the invitee's identity PII
  writes", then each correction of the plan or the design made during
  this build, and "Write no identity PII for an invitee" last. `$TIP`
  stays in the reflog.
- [ ] **Step 3: Layer 1.** Run `./bin/test validate`. Fix each red with
  `git commit --fixup HEAD`, then `git rebase --autosquash master`. Run
  again until green.
- [ ] **Step 4: Layer 2.** Run `./bin/test validate browser`. Fix the
  same way.
- [ ] **Step 5: The Postgres suite.** Run `./bin/test postgres`. It
  holds Tasks 40 and 42's races. It needs 127.0.0.1:5432 free.
- [ ] **Step 6: Report** the branch name and its commits, and each
  gate's last line. Stage 3 changes what a database stores, an
  invitation's rows and a first password's, and not what the seed
  lands; the wipe and re-seed is the operator's, once, after both
  units land.

---

## Self-review, stage 3

- **Spec coverage** (spec "Stages", 3, clause by clause):
  - the invitation's statement: Task 42 (no identity PII row, the
    identity alone), with the seat's pending-era member PII stage 1
    already lands;
  - the holder of an address: Task 39 (both sources, the tombstone
    rule, the two-address fault, thrown only for a request that names
    that person or either address, the invitation, the hold's read
    again, the seed), and sign-up's standing on it: Tasks 41 and 43;
  - the first password under the hold: Task 40 (the verdict's three
    cases, the name rule by source, five rows in one statement,
    `landHoldingAddress`), its window closed in Task 44;
  - sign-up's standing and its own identity PII genesis: Task 41
    (unclaimed by genesis), Task 42 (free forms its own genesis), Task
    43 (an identity PII holder is an account);
  - Resend: the seat's address, no identity PII read and no 409 by it
    (K1), its two reads in their order (L1): Task 37; its ticket's
    statement rings nobody (L2), and its charge moves from the
    organization and the actor's writes to the actor's sign-ins
    (Decisions): Task 38.
  - End state: "holds identity PII from the moment they set a password
    and not before" (Tasks 40, 42; pins: Task 42's lands-one-statement
    flip and Task 40's five-row pin); "no request of an organization
    admin writes any" (Task 42's Review Focus 1 pin); "Resend answers
    and rings alike for every invitee" (Task 37's alike pin, Task 38's
    ring, and Task 38's `:854` flip, which asks the notice path's
    rings too).
  - The 6b pins the spec lists, each in its task: no identity PII pair
    (42); a second invitation seats the same person (39); the genesis
    in the redemption's statement (40); no name 400, link live (40);
    after revocation the link sets a password, the person holds an
    account and no seat, reads and removes the revoked seat's member
    PII (40); an address invited, revoked, invited again served the
    row's identity in the three cases (`invitation-surfaces:312`,
    stands by B1, run in 39 and 42; the account case is its
    password-holder, and the other organization's pending seat is Task
    39's 'an invitation finds a person with no identity PII by another
    organization's seat', which revokes the world's seat and invites
    again, the same identity); a link whose person's address is removed
    past the doors is 401 and stores nothing (40, 44's `:981` flip);
    that removal and a stranger's sign-up against the redemption, one
    holder (40, memory and Postgres); sign-up to a free address lands
    identity and identity PII in one statement (42, by 'one statement
    lands exactly these rows (free)', which keeps its ten rows); the
    unclaimed genesis (41); an erased person invited again is a new
    person, the erased sign-in stays over (39); an invited person
    with no password, sign-in's 401 and forgot's 202 with no mail
    (42); Resend mails the pending seat's address, a pending seat with
    no live member PII throws and sends nothing (37); Resend alike for
    live, never-written, and removed identity PII (37); the ticket
    statement rings nobody and Resend rings once (38); an accept
    between Resend's reads is 409 and sends no mail (37).
  - The flips the spec lists: `api-invitation-address:610` (the
    statement's shapes, 42), `:831` and `:877` (the notice stands; the
    ticket's hint, 44); `api-set-password:855`, `:931`, `:981`,
    `:1030`, `:1047`, `:1071`, `:1423` (40, 44), with `:1007`
    standing; `password-tickets:312` (40);
    `api-invitation-resend:1038`, `:616`, `:1211` (37, 38);
    `identity-creation-hold` (its two pins are the memory twin's and
    stand; "two invitations to one new address make one person, found
    through member PII" is `pg-races:2634` and Task 39's door pins);
    `pg-races` sign-up and set-password (42); `invitation-surfaces:312`
    (stands, by B1); `api-sign-up:1001-1057`, `sign-up-links`,
    `api-sign-up-request` (41, 42, 43). The spec's
    `api-identities-create`, `drift-identities`,
    `head-reads-identity`, `address-normalization`, and
    `address-shape` assert no invited new person's identity PII at
    this plan's commit (each file's invitation tests read the holder
    by an account or answer 400); they run in Task 42's whole-suite
    step.
  - Found beyond the spec's list, by a scratch run of the memory suite
    with the invitation's identity PII row removed (35 reds, each
    owned): `api-set-password:897`, `:915`, `:960`, `:1835` (44);
    `api-organization-memberships:482`, `adapters-invitations:534`,
    `api-member-pii:714`, `api-member-pii-join:188` (42); the
    browser `set-password:521` (44); the Resend tests that met the
    409 (`:821`, `:854`, `:879`, `:904`, `:1087`, `:1178`, `:1265`,
    `:1308`, `:1409`, `write-budget:1675`, `api-invitation-names`'
    Resend): no flip, green from Task 37; and the second-invitation
    and redemption reds (`api-invitation-address:718`, `:1073`,
    `:1132`, `:1170`, `:1360`, `:1722`, `api-forgot-password:1044`,
    `api-invitation-names:975`): no flip, green from Tasks 39–40.
  - Found by the plan's review, each owned: `api-invitation-resend:854`
    (38, its rings on both paths); `mock-data-valid` 'no seeded
    address stands unclaimed' and `api-sign-up-request`'s `people`
    (43, a `name: ''` identity PII stands as an account from there);
    `api-set-password:1047`, flipped rather than deleted (44, the name
    rule's 400 on a planted slot); `api-sign-up`'s
    `pausedBeforeStatement`, deleted with its one call (42).
  - Documents: API.md (45), ARCHITECTURE.md and SCHEMA.md (46),
    TEST-PLAN.md (47), TODO.md (48), the generated documentation's
    Resend 409 (37). AGENTS.md holds no stage 3 sentence (46, Step 7).
    `SCHEMA.svg` is not regenerated: no table, column, or fence
    changes.
- **Interfaces.** The same in every task: `seedUnwrittenInvitee` (37);
  `pendingEraAddressOf` (37); `AddressHolder`, `addressHolderOf`,
  `memberPiiAddressesOf`, `memberPiiAddressOf`,
  `deriveUnwrittenPersonIds`, `lacksName(holder:
  AddressHolder | undefined)` (39, final in 44); `TicketAddress`,
  `TicketVerdict.address`, `NameRuling.identityPii`,
  `identityPiiGenesisSibling`, `unwrittenWorld`, `unwrittenWithLink`
  (40, final in 44); `AddressStanding.latch`, `UnclaimedLatch` (41,
  gone in 43); `newPersonSiblings(identityId)` (42).
- **Where the spec and the tree differ.** The spec cites
  `api-set-password:1007` among the races on member PII and genesis;
  its person holds identity PII, writes none, and stands. The spec's
  `identity-creation-hold.test.ts` holds only the memory twin's two
  pins; the "two invitations, one person" race is `pg-races`'. Its
  `:2430` and `:2458` are `:3121` and `:3149` here. The spec's
  `RESEND_NO_ADDRESS` is at `:1566`, and the Resend's 409 words at
  `web-app/app/api-documentation-answers.ts:928-932`. The tree's
  invitation still writes `name: ''` PII until Task 42, so Tasks
  39–41 keep that person working beside the new one (the window); the
  spec plans the end state only.
- **Proportion.** Twelve task commits and the browser run's fixes
  before the squash, one feature commit after it. The spec's estimate
  is about 300 lines of product and 700 of tests over four doors;
  Tasks 37, 39, and 40 hold most of both, and the window adds about
  40 lines that Tasks 43 and 44 remove.

---

# Stage 4: Keep identity PII to its person

**Goal:** Stage 4 of four, "Keep identity PII to its person" (1a).
`GET`, `PUT`, and `DELETE identities/:id/pii` answer the path's own
identity and no one else, on every route and page. Every other caller
is answered one 403 before anything of the person is read, the
organization admin of the person's only organization included. The
product keeps reading identity PII for the person: sign-in, the token's
name, forgot password, the first password, sign-up, and an
invitation's holder lookup. An organization admin removes a member's
details on the Members detail, from the seat's member PII.

**Architecture:** Replace, move, then close. Task 51 adds the
organization admin's removal of a member's details, which replaces the
Identities page's Remove PII for another person. Task 52 moves the
Identities page off other people's identity PII: rows and titles name
people by the roster's member PII, and the personal-information card
and Remove PII are the caller's own. Task 53 removes the presence join
from the two identity reads. Task 54 closes the door: the `admin`
branch and `authorizeIdentityPii` go, the identity PII route joins the
identity fence's self-only routes, and `MEMBER_DETAIL_WRITES`, whose
one write that closing makes unreachable, goes with it; a plain
member's own POST and QUERY there, 405 today, become the role
policy's 403. Tasks 55–60
make the documents true.

**Spec:** `docs/superpowers/specs/member-pii-design.md`, sections
"Identity PII closed" (the rule after; paths 1, 2, 3, and 9; what stays
outside, by 1a, and its TODO entry), "Removal, survival, and the erase"
(an organization admin's removal), "Stages" (4), "Verification" (stage
4's flips, "The closing", and the walk), "Documents this unit changes",
and "TODO.md".

## Global Constraints stage 4 adds

Stage 1's Global Constraints bind every task here, unchanged.

- **Cites** are this plan's commit's, `35047b20e`, read there once. A
  site is named by its words; a line number only helps find it.
- **The one refusal.** From Task 54, on `identities/:id/pii`, a seated
  caller who is not the path's identity is answered on GET, PUT, and
  DELETE 403 `{ "error": "forbidden: <METHOD> <path> answers its own
  identity alone" }`, the person's door's body, before the seat read,
  the body's parse, the conditional, the head, and the DELETE table.
  The gate's order gives POST and QUERY other answers: the role
  policy (`authorizeRequest`, `api/request-auth.ts`) runs before the
  identity fence (`api/api.ts`), and the new `MEMBER_VERBS` row names
  GET, PUT, and DELETE alone. So a POST or QUERY on the route by a
  seated caller without the `admin` role, the person included, is 403
  `forbidden: <METHOD> <path> requires a role this principal lacks`;
  an organization admin's of another identity is the one refusal, and
  of their own the 405 `Method <METHOD> not allowed on <path>` it is
  today. A seatless caller's GET of another identity is the one
  refusal; its PUT, DELETE, POST, and QUERY stay the organization
  fence's `forbidden: identity has no organization`, for its own id
  and another's alike (Decisions). Every one of these answers depends
  on the caller and the verb alone: none differs by whether the
  target exists, holds live identity PII, or holds a tombstone.
- **Nothing lands or rings on a refusal.** A pin of a refusal asserts
  `ownerPairsOf` unchanged and no bell, and, in the same world, that
  the person's own request lands and rings (implementer rule: a test
  of "nothing written" also asserts that the thing ran).
- **The product's own readers change no line**: `nameFor`,
  `identityByEmail`, `accountHolding`, `addressHolderOf`,
  `judgePasswordTicket`, `identityPiiGenesisSibling`, and sign-up's
  standing read and write past the doors, as the server, and Task 54
  runs their tests unchanged.
- **Words on a page** follow DESIGN-SYSTEM.md: classes and custom
  properties, no inline style; a presenter returns `SafeHtml`.
- **What a database stores, and the seed.** No task changes a row any
  door lands or the seed lands: a removal of a member's details is the
  member PII DELETE stage 1 built. `EXPECTED_MESSAGE_PAIR_COUNT`
  (`tests/mock-data-pairs.test.ts`) stays 2598. No Postgres pin: no
  task adds a race, a hold, or a fence case, and every refusal here
  reads nothing. The wipe and re-seed is the operator's, once, after
  the unit lands; no task runs it.
- **Commandments in play:** II (no caller but the person reads,
  writes, or learns the presence of their identity PII); III (one
  self-only rule for both of a person's doors); IV (one name per
  member on every page, the seat's). **Abominations to avoid:**
  Internal Defense (no fallback from member PII to identity PII on
  Identities; no 403 caught as "deleted"), Dead Code (no empty set,
  no join with no reader, no presence parameter), Test Weakening
  (each flip asserts the new answer whole; a deleted test names the
  test that now pins its point).

## Review Focus, stage 4

Most likely to bite first. Each line names the test its task adds.

1. An organization admin reads, rewrites, or erases the identity PII
   of a member seated in their organization alone: each of GET, PUT,
   and DELETE is the one 403, `ownerPairsOf` is unchanged, and no bell
   rings; their POST and QUERY are the one 403 too, every other
   stranger's the role policy's. Task 54,
   `tests/api-identity-pii-gate.test.ts` 'every caller but the person
   is answered one 403, and nothing lands or rings'.
2. The answer is an oracle: a live, a removed, and a never-written
   identity PII, and an id that names no identity, answer an
   organization admin, a plain member, and a seatless caller
   differently. Task 54,
   `tests/api-identity-pii-gate.test.ts` 'a live, a removed, and a
   never-written identity PII are answered the same 403, and nothing
   of them is read'.
3. The person loses their own door: a plain member's own GET, PUT, or
   DELETE is refused once `authorizeIdentityPii` is gone, since the
   role policy then judges the route; or their own POST and QUERY,
   which no handler serves, change unnamed. Task 54,
   `tests/api-identity-pii-gate.test.ts` 'the person is served in
   every state' and 'a person's own POST and QUERY are the role
   policy's 403, an organization admin's own the 405'.
4. The Identities page still asks for another person's identity PII,
   or names them by it. Task 52,
   `tests/browser/member-pii-readers.test.ts` 'no page asks for
   another person's identity PII', which adds the Identities loads,
   and `tests/adapters-identity-roster.test.ts` 'the roster names each
   person by their seat's member PII and sends no identity PII
   request'.
5. Remove details is offered to a plain member, or removes something
   other than the seat's member PII. Task 51,
   `tests/presenter-member-detail.test.ts` 'an organization admin is
   offered Remove details on a member whose member PII stands, and no
   one else is', and `tests/browser/member-panel.test.ts` 'an
   organization admin removes a member's details, and the member reads
   Member without PII'.

## Decisions, stage 4

Each choice "Left to the builder" that stage 4 needs, made once.

| Choice | Decision | Task |
|---|---|---|
| The task order | Forced edges: 51 before 52, since the Members detail's Remove details replaces the Identities page's Remove PII for another person, which 52 takes away (spec "Removal, survival, and the erase"); 52 before 53, whose join's one reader is `getIdentity` and `getIdentityRoster`, which 52 moves off `pii`; 52 before 54, since until 52 the page reads every person's identity PII through the `admin` branch, and after 54 the client would show each of them as "Identity without PII" (its 403 is caught as deleted). Chosen: 53 before 54, so that `tests/api-pii-tombstone.test.ts` 'a removed identity PII reads absent on its identity …' has one owner (53 rewrites it whole, its removal by the person's own token, which works before 54 and after); and `MEMBER_DETAIL_WRITES` inside 54, not after it, since 54 makes its one write unreachable (the self-only refusal answers before the guard) and the fence test file's users of the set would otherwise flip in two tasks | all |
| The gate's form | `authorizeIdentityPii` (`api/request-auth.ts`) and the ternary that calls it (`api/api.ts`, `const authzFailure`) go: `authorizeRequest(fenced)` judges every route. `MEMBER_VERBS` (`api/authorization.ts`) gains `'/identities/:id/pii': ['GET', 'PUT', 'DELETE']`, commented as the person's door's row is ("Self-only is the identity fence's (api/api.ts)"), so a member's own GET, PUT, and DELETE pass the role policy as `authorizeIdentityPii`'s self branch let them. That branch passed every verb, so a member's own POST and QUERY, 405 today, become the role policy's 403 `forbidden: <METHOD> <path> requires a role this principal lacks`, as on the person's door; an organization admin's own stay 405, and of another identity the self-only 403 (Global Constraints, "The one refusal"). `PATH_IDENTITY_ONLY_ROUTES` (`api/api.ts`) gains `PII_ROUTE_PATTERN`, exported from `api/message-pair.ts` (a visibility change; its value stands). The reason: one self-only rule for a person's two doors (III), answered before any read (II); a role row and a handler-free fence are how the member PII door already does it | 54 |
| A seatless caller's PUT and DELETE (open: see report) | stay the organization fence's `forbidden: identity has no organization`, for the caller's own id and another's alike, so the answer depends on the caller alone and tells nothing of the target. Design 1a keeps a seatless person's own writes closed ("What stays outside, by 1a"), and TODO.md's new entry records it | 54 |
| `MEMBER_DETAIL_WRITES` | the set, its comment, its import in `web-app/app/api-documentation-answers.ts`, and its conjunct in the fence's shared-member guard go; the guard stays (spec path 2, G2) and its comment loses "but for MEMBER_DETAIL_WRITES" | 54 |
| The tier table | `TIER_EXCEPTIONS` (`web-app/app/api-documentation-tier.ts`) goes: its one entry named `authorizeIdentityPii`, and the policy row now gives the route its tier, `member` on each verb, so the counts `{ member: 142, admin: 35, none: 5 }` stand | 54 |
| The documentation's 403 words | `forbiddenOf` answers the person's-door words for every route in `PATH_IDENTITY_ONLY_ROUTES`, exported from `api/api.ts`: "The path names an identity other than yours: this door answers its own person alone. An organization admin reads and writes a member's member PII on the organization's door." `seatedElsewhereOf` keeps its sentence for every write and no exception | 54 |
| The presence join | `identityPiiJoin` (`api/routes.ts`) goes, and `deriveIdentityPiiOf`, `identityPiiHistories`, and `identityPiiFromHistories` (`api/derive-identity-spine.ts`), which lose their only caller; `GET identities/` serves `wholeCollectionSelection(listed, 'stateless')` and `GET identities/:id` `documentSelect(IDENTITIES_WIRING)`, each the stored `{ id, kind }`. `PiiPresence` and `IdentityReadEntity` (`shared/types.ts`) go; the client reads `IdentityEntity`. `identityJoinReader` (`tests/http-fixtures.ts`) goes; its two callers pass `{ sees: 'whole' }` | 53 |
| The client's identity PII verbs | `getIdentityPii(ctx: RequestContext): Promise<IdentityPii>` reads `identities/${ctx.identity.id}/pii` and maps 404 and 410 to `{ deleted: true }`; a 403 throws. `deleteIdentityPii(ctx: RequestContext, current: IdentityPii): Promise<void>` deletes the caller's own. Neither takes an id: no page asks for another's. Their callers are the accept form's fill (`web-app/invitations/index.ts`) and the Identities page's own card. The design's "Left to the builder" names the rename's own commit; no rename is made | 52 |
| The Identities list | one read, `getOrganizationSeats(ctx)` (`client/admin.ts`), the accepted roster with `identity_kind` and `pii` joined: a person row is `{ kind: 'person', id, pii: MemberPii }`, its `pii` the seat's through `memberPiiOf(pii: MemberPiiBody \| undefined): MemberPii`, exported from `client/members.ts`, which that file's seat read and `membershipReadName` (`client/members-union.ts`) call in place of their two copies of the conversion (one rule, no third copy); a service row as today. The list keeps the seats' grant order, which is not the Members list's: that list groups you, humans, and AIs | 52 |
| The Identities detail | `IdentityDetail` is `{ identity: Identity; memberPii: MemberPii; own: OwnIdentityPii }`, `OwnIdentityPii = { mine: true; pii: IdentityPii } \| { mine: false }`; `getIdentity(ctx, id)` reads `identities/:id`, then for a person the seat's member PII (`getSeatMemberPii`, exported from `client/members.ts`, its `pii`), and for the caller's own id alone `getIdentityPii(ctx)`. A service reads no member PII and holds `{ present: false }` | 52 |
| What the page draws | a person's list name and panel title are `memberPiiName(pii)` ("Member without PII" where none stands); the list's sub line is the seat's member PII `email` where it is present and not `''`, else `DISPLAY_ABSENT`, as `memberPiiName` reads an empty name. The "Personal Information" card and the "Remove PII" button render only where `own.mine`; the card's fields stay as they are, "Identity without PII" naming an erased own card. `removeFailedWords` goes; a failed removal toasts "Failed to remove PII", a success "Personal information removed", as today | 52 |
| Remove details | `deleteMemberPii(ctx: RequestContext, id: Id, latch: Exclude<Latch, 'creates'>): Promise<void>` in `client/members.ts`, a DELETE of `memberPiiItem(ctx, id)` under that latch, then `notifyHumanMemberChanges()`. `buildRemoveDetailsAffordance(offered: boolean, isSelf: boolean): SafeHtml` in `web-app/app/presenters/member-detail-chrome.ts`, which the human presenter alone calls with `removal.viewerIsOrganizationAdmin && member.pii().present` and `removal.isSelf`. Words: button "Remove details" (`#member-remove-details-btn`, `data-dialog-open="confirm-remove-details"`); dialog `#confirm-remove-details-dialog`, title "Remove this member's details?", message "Their name, email, phone, and bio are removed from this organization. Their membership and their own account stay.", and on the viewer's own seat (`isSelf`, as the seat's Remove words its consequence) title "Remove your details?", message "Your name, email, phone, and bio are removed from this organization. Your membership and your own account stay." (the operator's ask, 2026-12-20); Cancel; confirm "Remove details" (`data-member-action="confirm-remove-details"`); toasts "Details removed" and, by `reportFault`, "Failed to remove details". The design adds it where the dispatch called it a removal (open: see report) | 51 |
| Tests whose setup is an organization admin's identity PII write | act as the person with their own token, or land past the doors (`seedIdentityPii`, `landMemberPiiRemoval`); never as another caller | 54 |
| The fence test's hops | the three `pii` hops (`tests/api-identity-fence.test.ts`, `identityHops`) are `coMember: 403`, `selfOnly: true`, as the member PII hops are, with no `coMemberError`: 'an admin names only co-members on identity routes' already asserts the `selfOnly` body for `fx.memberB` wherever `selfOnly` is true. The `identityHops` comment's "The erasure is last, since it ends the PII the hops before it read" goes, its reason gone | 54 |
| The walk's erase (open: see report) | G46 becomes Jessica Park's request on her own door, since Tony Stark is the seed's one organization admin and the one reader of Identities who holds a Remove PII, and his erase would end the walk's later sign-ins | 59 |
| The generated documentation | regenerated in Tasks 53 and 54, whose answers it samples, and not in a task of its own: `tests/api-documentation-catalog.test.ts` and `./bin/test api-docs` are red on any commit whose samples are stale | 53, 54 |

---

### Task 51: Offer Remove details on the Members detail

Weight: integration. Security-bearing: no; the route and its gate are
stage 1's (`deleteMemberPiiOnOrganizationNest`, the organization's
door), and an organization admin's DELETE there is already allowed.

**Files:**
- Modify: `client/members.ts` (`deleteMemberPii`)
- Modify: `web-app/app/presenters/member-detail-chrome.ts`,
  `web-app/app/presenters/human-member-detail.ts`
  (`HumanMemberDetailPresenter.renderUpdate`'s actions slot)
- Modify: `web-app/members/member-panel.ts` (`onClick`, a
  `performRemoveDetails` beside `performRemove`)
- Test: `tests/adapters-members.test.ts`,
  `tests/presenter-member-detail.test.ts`,
  `tests/browser/member-panel.test.ts`

**Interfaces:**
- Consumes: `memberPiiItem`, `HumanMemberDetail.piiLatch`,
  `SeatRemoval.viewerIsOrganizationAdmin` (stage 1–2).
- Produces: `deleteMemberPii`, `buildRemoveDetailsAffordance`
  (Decisions).

- [ ] **Step 1: The pins.**
  - `tests/adapters-members.test.ts` 'deleteMemberPii removes the
    seat's member PII on the organization's door, latched on its
    read': an organization admin's `getHumanMember`, then
    `deleteMemberPii(ctx, id, piiLatch)`; one DELETE at
    `organizations/<org>/invitations/<org>:<id>/pii` with the read's
    `If-Match`; the next `getHumanMember` reads `{ present: false }`.
    Red: no such verb.
  - `tests/presenter-member-detail.test.ts` 'an organization admin is
    offered Remove details on a member whose member PII stands, and no
    one else is': an organization admin on a member with member PII
    finds `#member-remove-details-btn` and the dialog's title,
    message, and confirm as Decisions words them; a plain member's
    panel, and an organization admin's on a member with `{ present:
    false }`, find no `confirm-remove-details`. The AI and service
    presenters draw none. Red: no affordance.
  - `tests/browser/member-panel.test.ts` 'an organization admin
    removes a member's details, and the member reads Member without
    PII': as Tony, open Lisa Wang, click Remove details, confirm; the
    toast reads "Details removed"; the panel's h2 and her row read
    "Member without PII"; her member PII GET on Stark's door is 410;
    her identity PII, read with her own token, is unchanged. Red: no
    button.
  - The flip, `tests/presenter-member-detail.test.ts` 'the last admin
    seat offers no Remove': its member holds member PII and its viewer
    is an organization admin, so the new affordance is drawn, and its
    `out.includes('confirm-remove') === false` would match
    `confirm-remove-details`. It asserts instead, each by its exact
    attribute, that the output holds no `id="member-remove-btn"`, no
    `data-dialog-open="confirm-remove"`, no
    `id="confirm-remove-dialog"`, and no
    `data-member-action="confirm-remove"`, and that it holds
    `id="member-remove-details-btn"`: the last organization admin may
    remove their seat's details, not the seat. `data-member-action="edit"` stands,
    and so does the name. No other test matches the new control's
    words by substring: `git grep` of `tests/` for `confirm-remove`,
    `member-remove`, `remove-btn`, and `remove-details` finds, besides
    this one, exact ids and attributes of the seat's Remove
    (`presenter-member-detail` 'a removable seat renders Remove and
    its confirm dialog' and 'AI member detail links its identity and
    offers Remove', browser `member-create`, `member-panel`, and
    `membership-profile`), plain-member and service panels the
    affordance is not drawn on
    (`presenter-member-detail` 'a plain member's panel offers no Edit
    and no Remove; …', `presenter-service-member-detail`), and the
    Identities page's own dialog (`identity-detail-remove-wording`),
    none of which the affordance changes.
- [ ] **Step 2: Run** `adapters-members`, `presenter-member-detail`,
  and browser `member-panel`. Expect red, and only so:
  `adapters-members` fails to load, since `client/members.ts` exports
  no `deleteMemberPii` (an import of a missing export fails the whole
  module, so every test in the file is red until Step 3);
  `presenter-member-detail`'s new pin finds no
  `#member-remove-details-btn`, and the flipped test is red at that
  one assertion, every other test green; browser `member-panel`'s new
  test finds no Remove details to click.
- [ ] **Step 3:** Write `deleteMemberPii`, the affordance, and
  `performRemoveDetails`. `performRemoveDetails` returns unless
  `state` is a human read state (`state.kind === 'reading' &&
  state.variant === 'human'`); there its `state.piiLatch` is a `Latch`,
  and `deleteMemberPii` takes `Exclude<Latch, 'creates'>`. The
  affordance is drawn only where member PII stands, but a dialog open
  in the panel holds the paint and not the read (`RingReader`), so a
  `'creates'` latch at the confirm is a removal that landed under it:
  no request is sent, the toast is "Details removed", and the panel
  paints its newest read, as the server's own table answers a
  repeated removal 204 (the review's I1; browser `member-panel` 'a
  removal under the open confirm reads as removed, and sends no
  second DELETE'). Otherwise it sends
  `deleteMemberPii(ctx, id, state.piiLatch)` and toasts "Details
  removed"; on a failure, `reportFault(ctx, 'Failed to remove
  details', err)`, then `rings?.ring()`, as `performRemove` does.
- [ ] **Step 4: Run** the three files of Step 2. Expect green.
- [ ] **Step 5: Commit**, subject "Offer Remove details on the Members
  detail". Then `./bin/test validate --syntax`.

---

### Task 52: Name people on Identities by their member PII

Weight: integration. Security-bearing: no; the page sends fewer reads,
and the server's gate is Task 54's.

**Files:**
- Modify: `client/identities.ts` (`getIdentity`, `IdentityDetail`,
  `IdentityRosterRow`, `getIdentityRoster`, `getIdentityPii`,
  `deleteIdentityPii`, and their comments), `client/members.ts`
  (export `getSeatMemberPii`; add `memberPiiOf`, which its seat read
  calls), `client/members-union.ts` (`membershipReadName` calls
  `memberPiiOf`)
- Modify: `web-app/identities/identity-panel.ts` (`loadIdentity`,
  `LoadedIdentity`, `presenterOf`, `performRemove`;
  `removeFailedWords` goes),
  `web-app/invitations/index.ts` (`getIdentityPii(ctx)`)
- Modify: `web-app/app/presenters/identity-detail.ts`
  (`IdentityDetailView`, `buildTitleSection`, `buildPersonalInfoCard`,
  `identityCardsHtml`, `renderUpdate`),
  `web-app/app/presenters/identity-list.ts` (`nameOf`, `subOf`)
- Test: the flips and pins below

**Interfaces:**
- Consumes: `getOrganizationSeats` (`client/admin.ts`),
  `memberPiiName`, `MEMBER_WITHOUT_PII_NAME`.
- Produces: `getIdentityPii(ctx)`, `deleteIdentityPii(ctx, current)`,
  `IdentityDetail`, `OwnIdentityPii`, the person row's `pii: MemberPii`
  (Decisions), `memberPiiOf(pii: MemberPiiBody | undefined):
  MemberPii`. `IdentityReadEntity` is still served, and unread.

- [ ] **Step 1: The pins.**
  - `tests/adapters-identity-roster.test.ts` 'the roster names each
    person by their seat's member PII and sends no identity PII
    request': on the mock seed through the in-page transport, as
    Tony, every person row's `pii` equals the accepted roster's `pii`
    for that seat, and the recorded requests hold no
    `identities/…/pii`. Red: the roster reads each person's identity
    PII.
  - `tests/adapters-identities.test.ts` 'getIdentity reads the
    caller's own identity PII alone': for Jessica Park, `own` is `{
    mine: false }`, `memberPii` her seat's, and no `identities/…/pii`
    request is sent; for Tony, `own.pii` is his identity PII. Red:
    the shape.
  - `tests/presenter-identity-detail.test.ts` 'another person's detail
    draws no Personal Information card and no Remove PII': a person
    view with `own: { mine: false }` renders the title by member PII
    and the Connections card, and no "Personal Information" and no
    `data-identity-action="remove"`; a service view renders no
    `#identity-remove-btn` either (TODO.md's G45 sub-entry). Red: the
    shape.
  - `tests/browser/member-pii-readers.test.ts` 'no page but Identities
    asks …' becomes 'no page asks for another person's identity PII':
    its loads gain, for the organization admin alone, `{ key:
    'identities', waitsOn: ROSTER, answers: 1 }` and `{ key:
    'identities', query: 'id=' + JESSICA_PARK, waitsOn: ROSTER,
    answers: 1, panel: { name: '#identity-panel h2', says: 'Jessica
    Park' } }`; its comment says every page. Red on the tree: the
    Identities loads ask for every person.
- [ ] **Step 2: The flips.** Each says what survives.
  - `tests/presenter-identity-detail.test.ts`: the views take
    `memberPii` and `own` (`personPresenter` is Ada's own, `mine:
    true`); 'person detail renders the Person badge and personal-info
    fields' and 'a person with PII offers Remove PII, never erase'
    stand on her own view, the second renamed 'the caller's own person
    offers Remove PII, never erase'; 'deleted person shows
    IDENTITY_WITHOUT_PII_NAME …' is her own erased card (the title
    reads her member PII).
  - `tests/presenter-identity-list.test.ts` 'person row shows name,
    email, and Person badge': a row of member PII; 'deleted person
    falls back to the named constant' becomes 'a person with no member
    PII reads Member without PII', `{ present: false }`.
  - `tests/identity-panel-words.test.ts`: deleted with
    `removeFailedWords`; no page offers a removal that is not the
    caller's, so no 403 has a case (spec path 9).
  - `tests/identity-detail-remove-wording.test.ts` 'removing PII
    toasts in the remove wording': `showToast('Failed to remove PII',
    'error')` in place of `removeFailedWords(err)`; the rest stands.
  - `tests/adapters-identities.test.ts` 'an admin cannot erase a
    membership-less PII': deleted, with its `deleteIdentityPii`
    import; the client names no other identity,
    and the refusal is pinned by `tests/adapters-identity-roster
    .test.ts` 'an admin cannot erase a membership-less person' and
    Task 54's gate pins. 'getIdentity refuses a membership-less person'
    stands.
  - `tests/browser/identities.test.ts`: `PII_PATH` becomes Marcus
    Johnson's member PII on Stark's door,
    `organizations/<STARK>/invitations/<STARK>:<PERSON_ID>/pii`, which
    names the panel; 'a write during the first read is read after it'
    rewrites Tony's seat's member PII and waits on its read in place
    of `SELF_PII_PATH`. Every assertion stands.
  - `tests/browser/removed-pii.test.ts`: `removeJessicaParkPii` sends
    her own token (`organizationToken(JESSICA_PARK,
    STARK_ORGANIZATION)`); the two Identities loads wait on `ROSTER`,
    and her panel says "Jessica Park"; the comments name every page.
    Both tests stand.
- [ ] **Step 3: Run** each file above, and browser `identities`,
  `removed-pii`, `member-pii-readers`, and `invitation-accept-form`.
  Expect the pins and flips red as named.
- [ ] **Step 4:** Write the verbs, the panel, and the presenters as
  Decisions gives them. `memberPiiOf` is `{ present: false }` for
  `undefined` and `{ present: true, ...pii }` otherwise, the
  conversion `client/members.ts`'s seat read and `membershipReadName`
  each hold today; both call it, and their tests stand unchanged.
  `performRemove` throws `new
  Error('Remove PII offered on another identity')` unless
  `lastLoaded.own.mine`, which no read under an open dialog changes;
  there it sends `deleteIdentityPii(sessionContext(),
  lastLoaded.own.pii)`.
- [ ] **Step 5: Run** the files of Step 3 and the memory suite by the
  edit loop over `tests/*.test.ts` with `--parallel`. Expect green.
- [ ] **Step 6: Commit**, subject "Name people on Identities by their
  member PII". Then `./bin/test validate --syntax`.

---

### Task 53: Serve an identity without its PII presence

Weight: integration. Security-bearing: yes; an organization admin no
longer learns from `GET identities/` or `GET identities/:id` whether a
person holds identity PII (spec path 3).

**Files:**
- Modify: `api/routes.ts` (`identityPiiJoin` goes; the two identity
  routes and their comments), `api/derive-identity-spine.ts`
  (`deriveIdentityPiiOf`, `identityPiiHistories`,
  `identityPiiFromHistories`, and the module comment's
  `deriveIdentityPiiOf` sentence go), `shared/types.ts` (`PiiPresence`,
  `IdentityReadEntity`), `client/identities.ts` (`IdentityEntity`)
- Modify: `tests/http-fixtures.ts` (`identityJoinReader` goes),
  `tests/head-reads-collections.test.ts`
- Regenerate: `web-app/api-documentation/`
- Test: the flips and pin below

**Interfaces:**
- Consumes: Task 52's client, which reads no `pii` of an identity.
- Produces: both reads serve `IdentityEntity`.

- [ ] **Step 1: The pin.** `tests/api-identities.test.ts` 'an identity
  is served as stored, with no pii key': as Tony, `GET identities/`'s
  every part and `GET identities/<co-member>` equal the stored head's
  body, `{ id, kind }`, for a person who holds live identity PII and
  one whose PII is removed by her own DELETE (her
  `organizationToken(<id>, STARK_ORGANIZATION)`, 204), never Tony's,
  which Task 54 refuses. Red: each carries `pii`.
- [ ] **Step 2: The flips.**
  - `tests/drift-identities.test.ts` 'identities wire is the accepted
    roster; derive stays global; an absent id is forbidden': `served`
    and its `deriveIdentityPiiOf` read go; parts and leaves equal the
    derived rows; `assertPartsAreHeads` takes `{ sees: 'whole' }`.
    Seat, 403, and absent legs stand.
  - `tests/api-organization-memberships.test.ts` 'admin POST
    memberships creates one accepted AI' and '… service': the
    identity read is `{ id, kind: 'service' }`.
  - `tests/api-pii-tombstone.test.ts` 'a removed identity PII reads
    absent on its identity, held PII reads held, and the roster still
    names its person' becomes 'a removed identity PII leaves its
    identity, and the roster still names its person': the DELETE of
    her identity PII (204) and the GET of it that follows (410) are
    Jessica Park's own (`organizationToken(JESSICA_PARK,
    STARK_ORGANIZATION)`); `GET identities/<her>`, `{ id, kind:
    'person' }`, and the roster read stay Tony's, the organization
    admin's, since a plain member has no row for `/identities/:id`
    (1a); the presence legs go; the roster's member PII legs stand.
  - `tests/head-reads-collections.test.ts` '/identities/ serves its
    heads as parts, each joined with its PII presence': its
    `identityJoinReader` call is `{ sees: 'whole' }`, and the test is
    renamed '/identities/ serves its heads as parts'.
- [ ] **Step 3: Run** `api-identities`, `drift-identities`,
  `api-organization-memberships`, `api-pii-tombstone`, and
  `head-reads-collections`. Expect red as named.
- [ ] **Step 4:** Remove the join, the three derives, the two types,
  and the fixture; run `./bin/generate-api-documentation`, then
  `--check`.
- [ ] **Step 5: Run** the memory suite as in Task 52. Expect green.
- [ ] **Step 6: Commit**, subject "Serve an identity without its PII
  presence". Then `./bin/test validate --syntax`.

---

### Task 54: Answer identity PII to its own person alone

Weight: judgment. Security-bearing: yes; this is the closing (spec
paths 1 and 2, the rule after).

**Files:**
- Modify: `api/request-auth.ts` (`authorizeIdentityPii` goes),
  `api/authorization.ts` (`MEMBER_VERBS`), `api/message-pair.ts`
  (export `PII_ROUTE_PATTERN`), `api/api.ts` (the import, the
  `authzFailure` ternary, `PATH_IDENTITY_ONLY_ROUTES`, its export, and
  its comment, whose last sentence becomes "An organization admin's
  door to a member's member PII is the organization's; no one but its
  person reads or writes identity PII.", `MEMBER_DETAIL_WRITES`, the
  guard's conjunct and comment),
  `api/routes.ts` (the PII route's comments; `putIdentityPii`'s "the
  gate admits only the slot's self or an organization admin, who may
  read it" becomes "the gate admits only the slot's self")
- Modify: `web-app/app/api-documentation-answers.ts`,
  `web-app/app/api-documentation-tier.ts`
- Regenerate: `web-app/api-documentation/`
- Create: `tests/api-identity-pii-gate.test.ts`
- Test: the flips below

**Interfaces:**
- Consumes: Tasks 51–53.
- Produces: `PATH_IDENTITY_ONLY_ROUTES` (exported) holding both of a
  person's doors.

- [ ] **Step 1: The pins**, `tests/api-identity-pii-gate.test.ts`. No
  test file imports another, so it copies, as they stand in
  `tests/api-member-pii-gate.test.ts`, the ids `STARK`, `WAYNE`,
  `THIRD`, `TONY`, `SARAH`, `PERSON`, `WAYNE_MEMBER`, `THIRD_MEMBER`,
  `OUTSIDER`, and `SERVICE`, `AT`, `MEMBER_BODY`, `send`,
  `refusal(method, path)` (the one body, `forbidden: <METHOD> <path>
  answers its own identity alone`), `world()`, and `strangers()`.
  `strangers()` stands: Sarah, the plain member of Stark alone; the
  plain member of Wayne; Tony at Stark and Tony at Wayne, the
  organization admin of both; the member of a third organization; the
  seatless caller (`reachableToken(OUTSIDER, [])`); and the service at
  Stark. Its
  `world()` gains, after `seedPersonIdentity(db, PERSON, …)`, which
  lands `PERSON`'s live identity PII (`name: 'Ada King'`, `email:
  MEMBER_BODY.email`), `landMembership(db, STARK, PERSON, 'accepted',
  'member', AT)`; and `SHARED`, a new `generateIdentifier()`, seated
  at Stark and at Wayne by two such `landMembership`s, its live
  identity PII landed by `seedPersonIdentity(db, SHARED, { name:
  'Grace Hopper', email: 'grace@example.com', phone: '', bio: '' })`.
  `seedSeat` lands no identity PII, so Sarah's slot is never written.
  `IDENTITY_BODY(email)` is `{ name: 'Ada Byron', email, phone: '',
  bio: '' }`: a PUT may keep only the slot's address (`putIdentityPii`,
  `ADDRESS_FROZEN`), and an empty slot admits only `''`. The targets
  are `PERSON`, seated at Stark alone, and `SHARED`, seated at both;
  `piiPathOf(id)` is `'/identities/' + id + '/pii'`. A POST carries
  the JSON body `{}` and a QUERY `{ q: 'x' }`, so that the 405 below
  is the handler table's and not the QUERY's 400. Bells are the
  `executeLedger` calls `world()`'s `calls()` logs after a mark.
  - 'every caller but the person is answered one 403, and nothing
    lands or rings' (Review Focus 1): for each target, every
    stranger's GET, PUT (body `IDENTITY_BODY` of the target's address,
    once with `If-None-Match: *` and once with `If-Match` of the
    target's head), and DELETE is 403 `refusal(...)`, the seatless
    caller's PUT and DELETE excepted (pinned below); Tony's POST
    and QUERY, at Stark and at Wayne, are `refusal(...)` too. Every
    other stranger's POST and QUERY, Sarah's, the two plain members',
    and the service's, is 403 `forbidden: <METHOD> <path> requires a
    role this principal lacks`; the seatless caller's are pinned
    below. Each is whole by `wholeAnswerOf`: for each target and
    request, the strangers answered the one refusal give one whole
    answer, and those answered the role policy's give another; each
    is equal for `PERSON` and for `SHARED` with the id replaced by a
    stand-in. After all of them `ownerPairsOf` is unchanged and no
    `executeLedger` call is logged; then `PERSON`'s own PUT
    (`organizationToken(PERSON, STARK)`,
    `IDENTITY_BODY(MEMBER_BODY.email)`, `If-Match` of her head) is
    200, `ownerPairsOf` holds one pair more, and one `executeLedger`
    call is logged. Red on the tree: Tony at Stark's GET is 200, his
    PUT 412 under `If-None-Match: *` and 200 under `If-Match`, his
    DELETE 204 of `PERSON` and the seated-elsewhere 403 of `SHARED`,
    and his POST and QUERY 405 (the `admin` branch);
    Tony at Wayne's of `PERSON` are the identity fence's `outside`;
    Sarah's and the service's POST and QUERY are
    `authorizeIdentityPii`'s "writing another identity's pii requires
    an admin role".
  - 'a live, a removed, and a never-written identity PII are answered
    the same 403, and nothing of them is read' (Review Focus 2): in
    one `world()`, four targets: `PERSON`, live; `SHARED`, removed
    by its own DELETE (`organizationToken(SHARED, STARK)`, 204);
    `NEVER`, a new `generateIdentifier()` seated at Stark by
    `seedSeat(db, STARK, NEVER, 'member')` with no identity PII; and
    `ABSENT`, a new `generateIdentifier()` for which nothing is
    landed, so that it names no identity at all. For
    Tony at Stark, the plain member of Wayne, and the seatless caller,
    the GET of each target gives one whole answer per caller with the
    id named by a stand-in, and no call logged after the request's
    mark names the target's id (as `tests/api-member-pii-gate.test.ts`
    checks). Red: Tony's four are 200, 410, 404, and, for `ABSENT`,
    the identity fence's `forbidden: GET <path> names an identity
    outside this organization`.
  - 'the refusal comes before the body and the precondition': Tony's
    PUT of `PERSON` with a malformed body (`{ name: 5 }`), and with
    `IDENTITY_BODY(MEMBER_BODY.email)` under a stale `If-Match` and
    under no precondition, and his DELETE with a stale `If-Match`, are
    each the one 403. Red: 400, 412, 200 (the route's precondition is
    optional, so a PUT with none replaces the live head), and 412.
  - 'the person is served in every state' (Review Focus 3): Sarah's
    own GET is 404, never written; PUT `If-None-Match: *` with
    `IDENTITY_BODY('')` 201; GET 200; PUT `If-Match` of that head 200;
    DELETE 204; GET 410; DELETE 204 (`alreadyRemovedAnswer`). The
    seatless caller's own GET is 200 once `seedPersonIdentity(db,
    OUTSIDER, IDENTITY_BODY('outsider@example.com'))` lands it, and
    410 after its own DELETE under `organizationToken(OUTSIDER,
    STARK)`, whose claims the organization fence reads, as
    `tests/api-pii-tombstone.test.ts` removes a seatless person's.
    Green on the tree; seen red under a scratch edit that drops the
    new `MEMBER_VERBS` row after Step 4 (Sarah's own GET is the role
    policy's 403).
  - 'a person's own POST and QUERY are the role policy's 403, an
    organization admin's own the 405': Sarah's own POST and QUERY are
    403 `forbidden: <METHOD> /identities/<SARAH>/pii requires a role
    this principal lacks`; Tony's own (`organizationToken(TONY,
    STARK)`) are 405 `Method <METHOD> not allowed on
    /identities/<TONY>/pii`; the seatless caller's own are `forbidden:
    identity has no organization`; each whole, nothing landed. Red on
    the tree: Sarah's own POST and QUERY are 405, which
    `authorizeIdentityPii`'s self branch let through to the handler
    table.
  - 'a seatless caller's writes are the organization fence's, for its
    own id and another's alike': its PUT and DELETE of its own and of
    `PERSON`'s, and its POST and QUERY of `PERSON`'s, are each
    `forbidden: identity has no organization`, whole, nothing landed.
    Green on the tree; seen red under a scratch edit that exempts PUT
    of `identities/:id/pii` from the organization fence (the own PUT
    is no longer `forbidden: identity has no organization`).
  - `tests/api-documentation-answers.test.ts` "the person's door's 403
    names the person alone": its loop covers `identities/:id/pii` too.
    Red: the member-tier words.
  - No other door serves identity PII: no batch route exists; QUERY on
    the door is the first pin's; after Task 53 no list or composition
    carries it, and the memberships and organization QUERYs match
    member PII (stage 2's pins, and this task's flips of 'a removed
    member PII's address does not match …').
- [ ] **Step 2: The flips.** Each refusal flip asserts `refusal(...)`
  whole where it asserted the identity fence's "names an identity
  outside this organization" or `authorizeIdentityPii`'s words; the
  rest of each test stands.
  - Refusal words: `adapters-identity-roster` 'getIdentityRoster omits
    a membership-less person', 'an admin cannot erase a
    membership-less person'; `api-identities-create` 'an organization
    admin cannot read, write, or give PII to a membership-less
    person', 'an organization admin PUT identities/:id/pii on a
    membership-less person is forbidden and leaves it PII-less';
    `api-identity-fence` 'an organization admin cannot seat a person
    to reach her PII', 'an invitation revoked cannot be seated to reach
    PII', 'an admin names only co-members on identity routes' (the
    hops, Decisions); `api-identity-spine-verb-gaps` 'POST
    identities/:id/pii on an outsider is forbidden';
    `api-invitation-address` 'an organization admin writes no identity
    PII for an invitee'; `api-organization-isolation` 'flat
    identity-pii is 404; nested foreign GET 403s', 'identity-pii
    refuses an orphan with no membership'; `api-pii-tombstone` 'a
    membership-less identity PII put is forbidden', "a seatless person
    reads their own PII and no one else's", 'a seatless caller is
    refused another identity's GET by one body …' (its `outside` is
    `refusal`); `drift-identities` 'identity-pii derive lists every
    slot; the route serves a co-member and refuses an outsider'
    (becomes '… the route serves its person and refuses everyone
    else': the co-member read is the person's own token).
  - Moved to `GET identities/<id>`, not flipped: `drift-identities`'s
    four 'a <state> membership in the caller organization is not a
    co-member' and 'a membership with no seat counts as foreign'. The
    self-only refusal answers before `membershipOf`, so on the
    identity PII route each would pass whatever the seat says; on `GET
    identities/<id>` the identity fence decides by co-membership for
    their caller, Tony (`FENCE_SUBJECT`), an organization admin whom
    the role policy passes there. Each of the four: Tony at Stark
    (`organizationToken(FENCE_SUBJECT, STARK_ORGANIZATION)`) GETs
    `/identities/<identityId>`, the person whose Stark seat is
    `<state>` and whose seat at `ORGANIZATION_TWO` is accepted: 403 `{
    error: outside('GET', '/identities/' + identityId) }`, whole. The
    helper's `membershipOf` asserts stand; it is renamed
    `callerAfterNonAccepted`. 'a membership with no seat counts as
    foreign': Tony at Stark's GET of that path is the same 403, and
    Tony at `ORGANIZATION_TWO`'s (`home`) is 200 `{ id: identityId,
    kind: 'person' }`, Task 53's body. In both, the `seedIdentityPii`
    setup goes, since no read names it, and `seedBarePerson` stays.
    Their names stand. They are green on the tree and after Step 4,
    since the move keeps what decides them; each is red if the fence
    counts a non-accepted seat, or a membership with no seat, as a
    co-member (seen so in a scratch run whose fence skipped `seated
    === null`).
  - Where a flipped test's point was the seat or the tenancy, it
    stands where the fence still reads the seat:
    `api-identity-fence` 'an organization admin cannot seat a person
    to reach her PII' keeps its seat leg (404, nothing written), and
    'an invitation revoked cannot be seated to reach PII' its `GET
    …/credentials/` leg, `outside`; `api-organization-isolation`
    'flat identity-pii is 404; nested foreign GET 403s' and
    'identity-pii refuses an orphan with no membership', and
    `api-pii-tombstone` 'a membership-less identity PII put is
    forbidden', in that file's 'nested identities/:id/credentials hide
    secret, members' and 'nested credentials refuse an orphan with no
    membership'; `adapters-identity-roster`'s two in that file's 'an
    admin cannot read a membership-less provider log';
    `api-identities-create`'s two in their own `GET identities/<id>`
    legs, which stay `outside`; `api-identity-spine-verb-gaps` 'POST
    identities/:id/pii on an outsider is forbidden', an organization
    admin's POST, which the role policy passes, in 'POST
    identities/:id on an outsider is forbidden' beside it;
    `drift-identities`'s co-member read in `api-identity-fence` 'an
    admin names only co-members on identity routes', whose `GET
    identity` hop is 200 for a co-member and `outside` for a
    foreigner; and `api-invitation-address` 'an organization admin
    writes no identity PII for an invitee', whose comment's "A pending
    seat is no seat at the identity fence, so the organization admin
    who invited them names an identity outside the organization"
    becomes "The route answers its own identity alone, so the
    organization admin who invited them is refused", in the moved 'a
    pending membership in the caller organization is not a co-member'
    and `api-identity-fence` 'a pending invitation is no seat'.
  - An organization admin's read or write, now 403:
    `api-identities` 'admin GET reads another identity nested pii' and
    'an admin writes another identity pii' (each renamed 'an
    organization admin …' and asserting `refusal` with nothing
    landed), 'deleting pii on the subtree leaves the identity' (the
    DELETE is the member's own); `api-identity-fence` 'reads do not
    change' (renamed 'reads other than identity PII do not change':
    the PII GET is `selfOnly`; the tokens read stands);
    `pii-address-freeze` 'an organization admin cannot change a
    co-member address …' and 'a co-member organization admin is
    answered the same bytes …': 403 `refusal`, byte-equal for the
    address in use or not, before the freeze.
  - Deleted, the write gone: `api-identity-fence` 'an organization
    admin makes each member detail write of a shared member' (no such
    write; 'an organization admin writes no document of a shared
    member' pins the point), and 'a shared member's tokens and
    providers stay closed' (its one assertion was the set's; the same
    test pins those writes refused). 'an organization admin writes no
    other document of a shared member' becomes 'an organization admin
    writes no document of a shared member': no set precheck and no
    filter, every write, the `pii` hops `selfOnly`. 'a member learns
    nothing of where else a co-member is seated' loses the filter.
    `identityWrites`' comment ends at "as `<METHOD> <pattern>`".
  - Moved to member PII: `api-identity-fence` "an organization admin
    edits a shared member's details": each of A's and B's organization
    admin PUTs her member PII on their own organization's door, latched
    on its read (`If-None-Match: *` where the world seats her with
    none), and reads it back; the other organization's member PII
    and her identity PII are unchanged (spec flip `:994`). 'she still
    writes them herself' stands.
  - Setup by an organization admin, now the person's or past the
    doors: `pii-address-freeze` (`liveEmail` reads with the person's
    own token; every write in 'the identity cannot change its own
    address', 'a case variant …', 'after a DELETE …', 'a slot written
    empty …', 'a service co-member takes no address', both 'a stale
    If-Match …', and 'a create latch raced by a DELETE …' is the
    slot's own identity's, the service's by its own token);
    `api-membership-profile` 'the profile outlives the removal of the
    PII' (the DELETE is the member's); `api-memberships-query` and
    `api-organization-query` 'a removed member PII's address does not
    match, and an erased identity PII's still does' (the erase is
    Oriana's own); `api-set-password` `piiRemoved` (the person's own
    token: 'every refused ticket answers sign-in's 401 …' and 'a named
    person's PII removed between the verdict and the statement is not
    restored'); `api-forgot-password` 'the takeover: an offered
    address mails no one, the held one mails its holder' (the offered
    PUT is Ann's own: 409 `ADDRESS_FROZEN` stands); `head-reads-identity`
    "a foreign identity's deleted PII answers 403, never Gone" (the
    DELETE and the 410 read are the person's own);
    `api-notifications` 'an organization admin edit of a member rings
    that organization' and `operation-bell` 'an organization admin
    edit rings that organization': the organization admin's PUT is of
    the member's member PII on Stark's door, latched on its read, whose
    ring, `membershipEventFor(STARK, MEMBER, ADMIN)`, is the one each
    asserts today (read `writeEventFor` first); names and assertions
    stand.
  - Compile: `api-documentation-tier` 'the PII facet is the one tier
    exception' goes, with `TIER_EXCEPTIONS`; `PII_REFUSALS` goes and
    `isRefused` reads the role suffix alone, and the comment above
    `PII_REFUSALS` goes with it; 'a member reaches its own
    PII' and 'each tier agrees with who gets past authorization'
    stand. `tests/adapters-invitations.test.ts` `eraseIdentityPii`'s
    comment: the actor is the person.
  - Browser: `tests/browser/member-address.test.ts` `identityPiiOf`
    reads with Lisa's own token.
  - `api-documentation-catalog` 'each room's answers are answersFor's
    …': regeneration (Step 4).
- [ ] **Step 3: Run** the new file and every file of Step 2. Expect the
  pins and flips red as named, and the moved `drift-identities` tests
  green.
- [ ] **Step 4:** Make the gate's change (Decisions), delete the set,
  correct the comments, and change the two documentation modules. Run
  `./bin/generate-api-documentation`, then `--check`.
- [ ] **Step 5: Run** the memory suite as in Task 52, and browser
  `member-address`, `member-panel`, `identities`, and
  `invitation-accept-form`. These product readers must pass unchanged:
  `api-authentication-authorize` 'password login issues a code
  exchangeable for a token' and 'an unknown username is the same 401
  (no enumeration)' (sign-in); `client-password-setting` 'a mailed
  link sets the password and answers a …' (the token's name);
  `api-forgot-password` 'the answer is the same whether or not the
  address …'; `api-set-password` 'the link sets the password: the new
  one signs in, …' (the first password); `api-sign-up` 'the link
  makes the account and signs it in (…'; `address-holder` 'an address
  is held first by the live identity PII that …' and
  `api-invitation-address` 'an invitation finds a person with no
  identity PII by …' (the holder). Expect green.
- [ ] **Step 6: Commit**, subject "Answer identity PII to its own
  person alone". Then `./bin/test validate --syntax`.

---

### Task 55: Document identity PII's own door in API.md

Weight: mechanical. Read `PATH_IDENTITY_ONLY_ROUTES` and the identity
fence in `api/api.ts` first; each step states what they do.

- [ ] **Step 1:** `## Dispatch order` item 6 (`:82-136`): the set
  holds `identities/:id/pii` and
  `identities/:id/invitations/:membership-id/pii`; the sentence "unless
  the route is in `MEMBER_DETAIL_WRITES` … frozen for every caller"
  goes, so a write of an identity seated elsewhere is 403 on every
  route; the identity reads serve each identity as stored, `{ id, kind
  }`, the `'held'`/`'absent'` sentence gone. The self-only 403 answers
  GET, PUT, and DELETE of another identity; "every actor who is not
  the path's identity … on every verb" becomes "every actor the role
  policy passes who is not the path's identity"; the role policy runs
  first, so a POST or QUERY on `identities/:id/pii` by a caller
  without the `admin` role, the person included, is its 403
  `forbidden: <METHOD> <path> requires a role this principal lacks`,
  an organization admin's of another identity the self-only 403, and
  of their own the 405, as on the person's door to their member PII.
- [ ] **Step 2:** The Member PII composition's fence-exempt paragraph
  (`GET identities/:id/pii` is fence-exempt): another identity's is
  the identity fence's self-only 403. Any line that says an
  organization admin reads, writes, or removes identity PII says the
  person alone.
- [ ] **Step 3: The grep.**

  ```bash
  grep -nE "MEMBER_DETAIL_WRITES|'held'|'absent'|authorizeIdentityPii|self-or-admin|organization admin may write|on every verb" API.md
  ```

  answers 0.
- [ ] **Step 4: Commit**, subject "Document identity PII's own door in
  API.md". Then `./bin/test validate --syntax`.

---

### Task 56: Correct ARCHITECTURE.md for identity PII's door

Weight: mechanical. Read the identity fence in `api/api.ts` first.

- [ ] **Step 1:** `## Tenancy`, the identity fence (`:1023-1033`):
  after "Self stays self.", two routes answer their own identity alone
  before any seat is read, identity PII and the person's door to their
  member PII (`PATH_IDENTITY_ONLY_ROUTES`); every other caller, a
  co-member and an organization admin alike, is 403 `forbidden:
  <METHOD> <path> answers its own identity alone`.
- [ ] **Step 2:** The shared-member paragraph (`:1035-1082`): an
  organization admin makes no write under a shared identity's
  `identities/:id`; the `PUT identities/:id/pii` exception, "the PII's
  DELETE" among the refused, and "end their account … by removing
  their PII" go; a later write route is closed to them, with no set to
  join; who may sign a shared member out everywhere or revoke their
  password stays the operator's to open (TODO.md).
- [ ] **Step 3:** The address freeze (`:1350-1355`): a person's identity
  PII is DELETEd by the person alone (`PATH_IDENTITY_ONLY_ROUTES`,
  `api/api.ts`), the `authorizeIdentityPii` parenthesis gone.
- [ ] **Step 4: The grep.**

  ```bash
  grep -nE "MEMBER_DETAIL_WRITES|authorizeIdentityPii|by an organization admin for a|co-member seated in their organization alone" ARCHITECTURE.md
  ```

  answers 0.
- [ ] **Step 5: Commit**, subject "Correct ARCHITECTURE.md for identity
  PII's door". Then `./bin/test validate --syntax`.

---

### Task 57: Correct SCHEMA.md for who removes identity PII

Weight: mechanical.

- [ ] **Step 1:** `## PII removal is a tombstone` (`:359-366`): the
  person removes their own identity PII, and no one else does: the
  route answers its own identity alone (API.md, Dispatch order item
  6). "A removal ends the person's sign-in …" stands. An organization
  admin removes a seat's member PII on the organization's door, as the
  next paragraph says.
- [ ] **Step 2: The grep.**

  ```bash
  grep -nE "removes a co-member's only|the removal is theirs" SCHEMA.md
  ```

  answers 0.
- [ ] **Step 3: Commit**, subject "Correct SCHEMA.md for who removes
  identity PII". Then `./bin/test validate --syntax`.

---

### Task 58: Name a co-member's identity PII in AGENTS.md

Weight: mechanical. The sentence goes incomplete, not false: it names
a foreign identity's PII and not a co-member's.

- [ ] **Step 1:** `### Foreign ids 404; foreign paths 403`: "Another
  person's door to their member PII …" becomes "Another person's
  identity PII, `identities/:id/pii`, and their door to their member
  PII, `identities/:id/invitations/:membership-id/pii`, are 403 to
  every caller but their person, a co-member and an organization admin
  alike, before anything of the person is read; …", the rest standing.
- [ ] **Step 2: The grep.**

  ```bash
  tr '\n' ' ' < AGENTS.md \
      | grep -nE "Another person's +door to their member PII"
  ```

  answers nothing: the whole document, its line breaks read as
  spaces.
- [ ] **Step 3: Commit**, subject "Name a co-member's identity PII in
  AGENTS.md". Then `./bin/test validate --syntax`.

---

### Task 59: Walk identity PII's own door in TEST-PLAN.md

Weight: mechanical. Read `web-app/identities/identity-panel.ts` and
`web-app/app/presenters/identity-detail.ts` first.

- [ ] **Step 1:** G45 (`:7633-7663`): open your own row (Tony): the
  "Personal Information" card and "Remove PII" show; open a person row
  other than your own: the name by their member PII, the kind badge,
  and Connections, and no card and no Remove PII; a service shows
  neither. Open the dialog on your own and Cancel
  (`data-dialog-cancel="confirm-remove"`): the PII is unchanged. Do
  not confirm: it ends Tony's sign-in for the rest of the walk. Its
  Pins: Task 52's presenter pin, the renamed 'the caller's own person
  offers Remove PII, never erase'.
- [ ] **Step 2:** G46 (`:7664-7700` and its pins): Jessica Park erases
  her own identity PII by a request on her own door; no page offers
  it to a plain member, since Identities is an organization admin's.
  In C2b's shell, sign in as Jessica Park by C2b's lines, `USERNAME`
  and `PASSWORD` her line among the seeded sign-ins the deploy
  printed (`seed-data+jessica.park@fusionangle.com`), which set
  `$TOKEN`; then send `DELETE
  /api/identities/zyGBRshxOnKHUfcyFRqowg/pii` with `Authorization:
  Bearer $TOKEN` and a fresh `Operation-ID` from C2b's
  `OPERATION_ID` line (the route's precondition is optional). Then
  sign in as Tony Stark in the browser for the reads. PASS: the
  DELETE is 204; a second sign-in as Jessica, by the same lines, is
  sign-in's 401; Members and Identities at Stark name her "Jessica
  Park", by her seat's member PII; no page's request answers 410.
  Pins: `api-pii-tombstone` 'a removed identity PII leaves its
  identity, and the roster still names its person'; `removed-pii`'s
  two browser tests; the stage's other pins as they stand. The
  `getIdentityPii` mapping names 404 and 410, and the caller's own.
- [ ] **Step 3:** G19 (`:7355-7362`): `/identities/:id/pii` leaves
  the list of routes `MEMBER_VERBS` gives a member no row for, since
  Task 54's member row reaches the member's own alone; the rest of
  the list stands.
- [ ] **Step 4:** G54 (`:7527-7532`): "Identities shows the old one"
  becomes: Identities shows the new one too, from the same member PII;
  her identity PII keeps the old one, which she alone reads.
- [ ] **Step 5:** A new case after G55, G56: as Tony, open Lisa Wang on
  Members and click "Remove details"; confirm. PASS: "Details
  removed"; her row and panel read "Member without PII"; a plain
  member's panel offers no Remove details. Pins: Task 51's presenter
  and browser pins.
- [ ] **Step 6:** The roster case (`:6642`): "Identity without PII" is
  "Member without PII".
- [ ] **Step 7: The grep.**

  ```bash
  grep -nE "Identities alone asks|Identities shows the old|404, 410, and 403|no \"Identity without PII\" row" TEST-PLAN.md
  ```

  answers 0.
- [ ] **Step 8: Commit**, subject "Walk identity PII's own door in
  TEST-PLAN.md". Then `./bin/test validate --syntax`.

---

### Task 60: Correct TODO.md for identity PII's own door

Weight: mechanical. Ranks stand unless a step says otherwise.

- [ ] **Step 1: Close** "A shared person's PII names its last writer"
  (`:1717-1728`): no caller but the person reads or writes it (Task
  54).
- [ ] **Step 2: Close** "The last organization holds a shared person
  alone" (`:2733-2745`): no organization admin erases identity PII
  (Task 54).
- [ ] **Step 3: Close** the sub-entry "The Remove PII button absent for
  a service (G45)" (`:4687-4691`): Task 52's presenter pin asserts it.
- [ ] **Step 4: Correct** "Offer Remove PII only while the PII exists"
  (`:2147-2159`): the button is on the caller's own person identity
  (`own.mine`), ignoring `own.pii.deleted`; its oracle renders `own: {
  mine: true, pii: { deleted: true } }`.
- [ ] **Step 5: Correct** "Who may act for a shared member is the
  operator's to open" (`:2618-2642`): an organization admin of either
  organization makes no write under their `identities/:id`; the PII
  sentence and (c) go; "Three questions stay the operator's, each
  answered no today and each a yes in one line of that set" becomes
  "Two questions stay the operator's, (a) and (b), each answered no
  today, a yes to either an exception in the identity fence's
  shared-member guard (`api/api.ts`)"; the oracle names
  `tests/api-identity-fence.test.ts` alone.
- [ ] **Step 6: Correct** "A spent refresh token an organization admin
  revived earlier still refreshes, if someone kept it" (`:714-726`) and
  "A provider link written while its person was one organization's
  alone stays" (`:2600-2616`): `(MEMBER_DETAIL_WRITES, api/api.ts)` is
  `(api/api.ts)`.
- [ ] **Step 7: Add** to `## Eventually`, after "The sign-up door's
  mail work shares the event loop" (its `Rank:` at `:1827`), the last
  `2 · II · C2`, and before the first `2 · III · C1`, the design's
  entry "`identities/:id` answers its identity alone" as the spec words
  it ("Identity PII closed", "What stays outside, by 1a"), with
  `Rank: 2 · II · C2`: a plain member's `GET identities/<self>` is
  403 while the sidebar chip links there, a wrong answer in shipped
  behavior (2); it chiefly serves security, who reads and ends a
  person's account (II); it needs a spec, first deciding what an
  organization admin keeps (C2).
- [ ] **Step 8:** "Gate the PII PUT on a live identity document"
  (`:503-518`) stands: a person's own PUT still writes with no check
  of the identity's head. "The code's word `erased` …" (`:3630-3640`):
  its `client/identities.ts` cite follows Task 52's comment, read
  there.
- [ ] **Step 9: The grep.**

  ```bash
  grep -nE "MEMBER_DETAIL_WRITES|names its last writer|holds a shared person alone|absent for a service \(G45\)" TODO.md
  ```

  answers 0.
- [ ] **Step 10: Commit**, subject "Correct TODO.md for identity PII's
  own door". Then `./bin/test validate --syntax`.

---

### Task 61: Run the whole browser suite and fix what it finds

Weight: integration.

- [ ] **Step 1:** On a clean tree, run `./bin/test browser` (Chrome by
  `FA_CHROME`; with the sandbox off if it refuses Chrome). Record its
  last line.
- [ ] **Step 2:** For each red, find the cause, write the fix as its
  own commit with its own subject (test first where it is the
  product's), run `./bin/test validate --syntax`, and run the suite
  again. Done when the suite is green.
- [ ] **Step 3:** Report each red found, its cause, and its commit.

---

### Task 62: Squash and run the gates

Weight: integration.

- [ ] **Step 1: Rebase** onto master if it moved: `git rebase master`.
- [ ] **Step 2: Squash stage 4 to its commits.** Every commit before
  Task 51's, stages 1 to 3 and this plan's, stays as it is. The anchor
  is Task 51's subject, which no other commit carries. A correction of
  this plan or of the design made during the build changes only files
  under `docs/superpowers/` and stays apart, ahead of the feature. The
  script sets its two trailers itself, and passes over a commit that
  changes no path, which a cherry-pick would stop on as empty. `T1`
  names Fable 5.2, as the branch's earlier commits do: confirm the
  session running this task is that model before the run.

  ```bash
  T1='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>'
  T2='Claude-Session: https://claude.ai/code/session_018VpGTMiS9Kp5qAs12syQrQ'
  TIP=$(git rev-parse HEAD)
  FIRST=$(git log --format=%H -1 master..HEAD \
      --grep="^Offer Remove details on the Members detail$")
  test -n "$FIRST" || { echo 'anchor missing'; exit 1; }
  git reset --hard "$FIRST^"
  for C in $(git rev-list --reverse "$FIRST^..$TIP"); do
      PATHS=$(git diff-tree --no-commit-id --name-only -r "$C")
      test -n "$PATHS" || continue
      printf '%s\n' "$PATHS" \
          | grep -qv '^docs/superpowers/' || git cherry-pick "$C"
  done
  ONE=$(git commit-tree "$TIP^{tree}" -p HEAD \
      -m 'Keep identity PII to its person' \
      -m "$(printf '%s\n%s' "$T1" "$T2")")
  git reset --hard "$ONE"
  git diff --stat "$TIP" HEAD
  git log --oneline master..HEAD
  ```

  Expect no "anchor missing" and an empty diff. The log shows stages 1
  to 3 as they stand, then "Plan identity PII's closing to its
  person" and "Correct the plan for identity PII's closing", then each
  correction of the plan or the design made during this build, and
  "Keep identity PII to its person" last. `$TIP` stays
  in the reflog.
- [ ] **Step 3: Layer 1.** Run `./bin/test validate`. Fix each red with
  `git commit --fixup HEAD`, then `git rebase --autosquash master`. Run
  again until green.
- [ ] **Step 4: Layer 2.** Run `./bin/test validate browser`. Fix the
  same way.
- [ ] **Step 5: The Postgres suite.** Run `./bin/test postgres`. Stage 4
  adds no pin there; it runs the identity fence and the seed against
  Postgres. It needs 127.0.0.1:5432 free.
- [ ] **Step 6: Report** the branch name and its commits, and each
  gate's last line. Stage 4 changes no row a door or the seed lands;
  the wipe and re-seed the unit needs is the operator's, once, after it
  lands.

---

## Self-review, stage 4

- **Spec coverage** (spec "Stages", 4, and "Identity PII closed",
  clause by clause):
  - `authorizeIdentityPii`'s `admin` branch (path 1): Task 54 removes
    the function whole, with the policy row and the self-only set in
    its place; "nothing replaces the read; the write is replaced by the
    member PII's PUT and DELETE": the member PII PUT is stage 2's Edit
    form, its DELETE Task 51's Remove details.
  - `MEMBER_DETAIL_WRITES` (path 2): Task 54, the guard kept (G2), its
    shared-member write moved to member PII in the flip of "an
    organization admin edits a shared member's details" (spec `:994`).
  - The presence join (path 3): Task 53; `IdentityReadEntity.pii` and
    `PiiPresence` go; both routes serve the stored identity.
  - The Identities page (path 9): Task 52; names by member PII from the
    roster; the card and Remove PII on the caller's own; the 403 branch
    of `removeFailedWords` goes; the page stays an organization
    admin's.
  - The Members detail's Remove details: Task 51.
  - The rule after: Task 54's six gate pins (every caller, the oracle,
    the order, the person's own in every state, the person's own POST
    and QUERY, the seatless writes);
    the product's readers' tests named in Task 54, Step 5; "Resend
    reads none" is stage 3's; the operator's SQL changes nothing.
  - What stays outside, by 1a: the organization admin's list, kind
    reads, and credential revocation are untouched (no task edits those
    routes); the plain member's `GET identities/<self>` and the
    seatless person's own writes stay closed (Decisions), recorded by
    Task 60's new entry.
  - Verification's stage 4 flips: `api-identities` `:269`, `:300`,
    `:321` (54); `api-identity-fence` `:1026` deleted, `:1051` moved to
    member PII, `:986` rewritten, `:1095` standing, `:1115` (54);
    `pii-address-freeze` `:138`, `:152` (54); `api-pii-tombstone`
    `:612` (53); the browser `identities` and
    `presenter-identity-detail` (52).
  - New pins, "The closing": an organization admin's GET, PUT, and
    DELETE, a person seated with them alone too (54, Review Focus 1);
    no `pii` key (53); a member map's read sends no identity PII
    request, as stage 2's browser pin, which Task 52 extends to
    Identities; Remove details offered to an organization admin alone,
    and "Member without PII" after (51); the card on the caller's own
    alone (52).
  - The walk: Task 59 (G45, G46, G54, G56).
  - Documents: API.md (55), ARCHITECTURE.md (56), SCHEMA.md (57),
    AGENTS.md (58), TEST-PLAN.md (59), TODO.md (60), the generated
    documentation (53, 54). `SCHEMA.svg` is not regenerated: no table,
    column, or fence changes. README.md says nothing false.
  - Found beyond the spec's list, by a scratch run of the memory suite
    with the gate closed and the join removed (52 reds, each owned):
    the refusal-word and setup flips of Task 54, Step 2, and the
    presence flips of Task 53, Step 2; the `TIER_EXCEPTIONS` and
    `identityJoinReader` compile flips; `removed-pii` and
    `member-address` in the browser, by reading.
  - Found by the plan's review, and settled by a scratch run of Task
    54's gate: the role policy answers before the identity fence, so
    the one refusal is GET, PUT, and DELETE's, and an organization
    admin's POST and QUERY of another identity's; every other seated
    caller's POST and QUERY is the role policy's 403, and a plain
    member's own POST and QUERY change from 405 to that 403 (Global
    Constraints, Task 54's sixth pin, Task 55). The earlier text said
    "on every verb". The review also found Task 51's presenter flip
    ('the last admin seat offers no Remove', whose substring check the
    new dialog matches), the five `drift-identities` seat tests, which
    move to `GET identities/<id>` where the seat still decides, and
    TEST-PLAN.md's G19 list (Task 59, Step 3).
- **Interfaces.** The same in every task: `deleteMemberPii`,
  `buildRemoveDetailsAffordance` (51); `getIdentityPii(ctx)`,
  `deleteIdentityPii(ctx, current)`, `IdentityDetail`,
  `OwnIdentityPii`, `IdentityRosterRow`'s person `pii: MemberPii`, the
  exported `getSeatMemberPii` (52); both identity reads typed
  `IdentityEntity` (53); the exported `PII_ROUTE_PATTERN` and
  `PATH_IDENTITY_ONLY_ROUTES` (54).
- **Where the spec and the tree differ.** The dispatch names "the
  Members detail's Remove details" among stage 4's removals; the spec
  adds it (spec "Removal, survival, and the erase"; "The closing"),
  and this plan adds it (Task 51; see report). The spec's line numbers
  stand at other lines here: `api-identities` `:270`, `:301`, `:322`
  are `:269`, `:300`, `:321`; `api-identity-fence` `:969`, `:994`,
  `:930`, `:1038`, `:1058` are `:1026`, `:1051`, `:986`, `:1095`,
  `:1115`; `api-pii-tombstone` `:440` is `:612`; `MEMBER_DETAIL_WRITES`
  is at `api/api.ts:460`, `identityPiiJoin` at `api/routes.ts:4107`,
  and `PiiPresence` at `shared/types.ts:469`. The spec's
  `getIdentityPii` loses its presence parameter; here it loses its id
  too. The spec does not name `TIER_EXCEPTIONS`, whose one entry cites
  `authorizeIdentityPii`, nor the seatless caller's writes, which the
  organization fence answers before the identity fence. AGENTS.md
  already names a foreign identity's PII. The seed holds one
  organization admin, so G46's erase is a person's own request.
- **Proportion.** Four product commits, six document commits, and the
  browser run's fixes before the squash, one feature commit after it.
  Stage 4 deletes more product than it adds (spec "Size"): a function,
  a set, a join, three derives, two types, a fixture, a map, and a
  page's reads of other people, against one client verb, one
  affordance, and one policy row; its tests flip about fifty and add
  about ten.
