# Member Profile Read Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development, the operator's
> chosen method, to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Team Dimensions leave the product. Then every member of an
organization reads its membership profiles, and an organization admin
alone writes them.

**Architecture:** Feature 1 is deletion. The Working Styles card and
everything that exists for it go first. Then one commit takes
`team_dimensions` off the profile body, the seed, the types, and every
fixture, because the type checker and the seed's rehearsal bind them
together. Feature 2 deletes two read rules: the policy carve-out that
hides the profile document from a member, and `profileJoinFor`, which
joins the profile for an organization admin's roster reads alone. The
panel then learns the viewer's role from the token's claim roles, as
`claimantOf` does. It draws Edit, Remove, Phone, and Bio only where the
API admits the viewer. One client function names a person's address
from the PII or the roster.

**Tech Stack:**
- Deno 2.9.8, TypeScript under `deno.json` (`noUnusedLocals`,
  `noUnusedParameters`, `noUncheckedIndexedAccess`)
- the message-pair ledger over the memory and Postgres backends
- `@std/assert`; the CDP browser fixtures in `tests/browser/fixtures.ts`
- `./bin/generate-api-documentation` for `web-app/api-documentation/`

**Spec:** `docs/superpowers/specs/member-profile-read-design.md`,
approved by the operator on 2026-12-19. It is the authority. Its
decisions 1–8, the controller's calls, and its own "Call:" lines are
carried here as decided. This plan makes each "Left to the builder"
choice once, in the task that owns it (Decisions, below).

## Global Constraints

- Work only in `.worktrees/member-profile-read`, branch
  `member-profile-read`. Never create another worktree. Never touch
  master. Never merge, never push, never run `./bin/deploy --render`.
- Under the sandbox, before any `deno` or `./bin/test`:

  ```bash
  export DENO_DIR="$TMPDIR/deno-dir"
  export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"
  ```

- `git add` and `git commit` run with the sandbox off, after `export
  TMPDIR=/tmp/claude-501`. A here-document writes `sh-thd-*` into the
  tree root, so run one script at a time.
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
  SITE="$(mktemp -d "$TMPDIR/profile-site.XXXXXX")"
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
- **Test first.** Each pin is written, run alone, and seen red for the
  reason its step names before the change, then seen green. A pure
  removal's proof is the suite plus a grep that finds nothing; the task
  gives the grep.
- **Commit before any `./bin/test`.** After each commit, run `./bin/test
  validate --syntax`. Expect `deno check` to pass.
- **Commits.** One concern per commit. The subject is one line of about
  50 characters, imperative, present tense, with no body. The session
  adds its own trailers: its own `Co-Authored-By` line, with its
  `Claude-Session` line. Never move or rename and change content in one
  commit.
- **Line numbers** are this plan's commit's. An earlier task's edit
  moves the lines below it (for example, `shared/types.ts:1438` sits
  near 1415 once Tasks 1 and 3 land). Find each site by its text.
- **Regeneration.** After each `./bin/generate-api-documentation`, run
  `./bin/generate-api-documentation --check` and expect exit 0. No
  memory test sees a stale sample.
- **Voice.**
  - 78-character lines in every file `./bin/test lint` lints; 4-space
    indent; single quotes.
  - No inline styles: classes and design tokens only (DESIGN-SYSTEM.md).
  - No untyped `any` from a boundary. No default parameter values.
  - No history words ("no longer", "now", "used to", "previously",
    "removed in") in code, comments, test names, or documents. Say what
    is.
  - Prose names a person "organization admin" or "operator", never bare
    "admin"; the role string `'admin'` stays. `grant` is a verb only.
- **Codebase patterns.** `RequestContext` comes first in a client verb.
  A client verb answers an `HttpMessage`, or an array of them, or a
  value that keeps one. Presenters return `SafeHtml`. Storage is
  snake_case and the domain camelCase. Validators run at the gate. A
  transaction body awaits only row ops; this unit changes no body.
- **The operator's model**, binding as a constraint, in the operator's
  words:
  - "identities/:id is *always* private to the identity except for
    system operator. That's why there's a member PII document as well,
    so that an identity can tailor their PII to the organization
    they're a member of."
  - "Outside of record instances, documents should served whole -- or
    not served."

  This unit widens no read of `identities/:id/pii` and joins no part of
  another document. Where master departs from the model, it leaves it
  as it finds it (spec, What this unit leaves as it finds it).
- **No compatibility code for stored scores** (decision 3). No
  stripping reader, no optional key, no migration, no branch on the
  key's presence. A stored score is cured by the wipe and re-seed
  (Task 14), never by code.
- **Two representations of one profile are forbidden.** One resource,
  one body, and one ETag for every reader (RFC 9110 §8.8.3).
- **The fences stand.** The organization fence (foreign path 403) runs
  before the policy. The membership name gate (foreign half 403) runs
  after the policy and before any read. Neither changes.
- **Commandments in play:**
  - I, II: the read opens and the writes stay closed.
  - III: one rule in one place, read as every member-readable
    organization document reads.
  - VI: the ledger rewrites no row, so the data goes by wipe.
  - VIII: both read rules are deleted, not rewritten.
  - IX: the third browser member page is lifted.
- **Abominations to avoid:** Internal Defense (a tolerant reader for
  stored scores), Default Values (`?? ''` standing in for an address
  the roster did not join), Unbidden Helper Code (a field, a page, or a
  form this unit does not name), and Test Weakening. A flipped test
  states the new truth with the spec's values. It never loosens an
  assertion.

## Review Focus

Most likely to bite first. Each line names the test its task adds.

1. **A database still holding scores.** The first deploy lands on a
   database seeded with `team_dimensions`. A reasonable person expects
   a loud refusal, never a silently partial page, and the plan's last
   step re-seeds before any page is used. Task 3 adds
   `tests/api-membership-profile-roster.test.ts` "a roster read
   refuses a stored profile with a key the body does not name".
2. **A ring repaints a plain member's open panel.** Another person's
   write refreshes the panel through the second of the three
   `seatRemovalOf` calls. A reasonable person expects the panel still
   to offer no Edit and no Remove, and still to draw no Phone and no
   Bio. Task 9 adds that leg to `tests/browser/membership-profile.test.ts`
   "a plain member opens a co-member and themselves".
3. **A member of another organization.** Tony is seated at Stark and at
   Wayne with a profile at each. A plain member at Wayne expects
   Wayne's roster to join Tony's Wayne profile and never his Stark one,
   and expects a Wayne QUERY never to match his Stark title. Task 5
   adds `tests/api-membership-profile-roster.test.ts` "a member at one
   organization joins none of another's profiles".
4. **A seat with no profile, opened by a plain member.** The profile
   GET answers a member 404 or 410. A reasonable person expects the
   panel to paint with absent title and department, not the retry.
   Task 4 adds `tests/adapters-members.test.ts` "getHumanMember reads a
   co-member's profile for a plain member", whose never-written and
   removed legs read `{ present: false }` with the `'creates'` latch.
5. **The generated documentation's profile sample.** Once the GET
   moves tier, the story replays it as its member. A reasonable reader
   expects a 200 on a live profile, not a 403, 404, or 410 sample.
   Task 4 adds `tests/api-documentation-samples.test.ts` "the profile
   GET's sample is the story member reading her own profile".

## Decisions this plan makes

From the spec's "Left to the builder", each made once:

| Choice | Made | Task |
|---|---|---|
| Absence of a card, pinned without naming it | the read and edit modes draw exactly the headings Personal Information and Strengths | 1 |
| The removed key in tests | only in the two pins that send or store it as refused input (Task 3's pin 1 and Review Focus 1) | 3 |
| Viewer value | `SeatRemoval` grows `readonly viewerIsOrganizationAdmin: boolean`; `seatRemovalOf` takes it as a fourth argument | 6 |
| Viewer's role | `viewerIsOrganizationAdmin(ctx: RequestContext): boolean`, module-private in `web-app/members/member-panel.ts`, `claimantOf`'s expression; each of the three `seatRemovalOf` calls passes it from the `ctx` its load used | 6 |
| Address function | `humanMemberEmail(member: HumanMember): { present: true; address: string } \| { present: false }` in `client/members-union.ts`, beside `humanMemberName`; the PII's address where the PII read answered, else the roster's `invitee_email`, else absent | 9 |
| Palette meta | `profileMetaOf(profile: MembershipProfile): string`, module-private in `web-app/app/command-palette.ts` | 10 |
| Browser member page | lifted, as its third use (`workbox-box`, `workbox-chat`, this unit): `withMemberPage(browser: Browser, email: string, fn)` in `tests/browser/fixtures.ts` | 8 |
| Profile GET sample's seat | the story member's own, `AjdvjuECVZEgZoFajaIEkg:MQFcPtrZPIGjMCRAXtZUnA`: each plan replays on a copy of its own (`sendPlan`, `stage.copy()`), so the PUT and DELETE plans never touch the GET's | 4 |
| Commit order | Feature 1: card, identity tests, body. Feature 2: read, join, controls, fields, fixture lift, address, palette, walk, rule, TODO | all |
| Squash | two commits, one per feature (spec, Constraints; AGENTS.md) | 14 |
| Walk case numbers | G50 and G51: G49 is taken ("Search identities", TEST-PLAN.md:7898) | 11 |

Plain member in Layer 1 client pins: Sarah Chen,
`MQFcPtrZPIGjMCRAXtZUnA`, at `AjdvjuECVZEgZoFajaIEkg`. Her
`organizationToken(id)` carries `member:` (`tests/token-fixtures.ts:22-28`).

---

## Feature 1: Team Dimensions leave the product

### Task 1: Remove the Working Styles card

**Files:**
- Delete: `web-app/app/presenters/working-styles.ts`
- Modify: `web-app/app/presenters/index.ts:134-136` (its export)
- Modify: `web-app/app/presenters/human-member-detail.ts`:
  - the import (`:23-25`)
  - `buildTeamDimensionsCard` (`:448-455`) and its two uses
    (`:502-504`, `:574-576`)
  - the edit comment that names the card (`:556-558`)
- Modify: `web-app/app/icons.ts`: `iconHeart` (`:341`) and
  `iconMessageSquare` (`:799`), whose one user is the card
- Modify: `web-app/app/styles/pages-members.css:3-9`: `.user-dim-row`,
  `.user-dim-progress`
- Modify: `shared/types.ts:80-99`: `DimensionKey`, `DIMENSION_KEYS`,
  `isDimensionKey`
- Modify: `tests/presenter-misc.test.ts`: the import (`:20-21`), the six
  presenter tests (`:375-470`), and `assertThrows` from the `@std/assert`
  import (`:7`), whose one user is among them
- Modify: `TEST-PLAN.md`: AA8 (`:990`) and its pin (`:997-998`), G19
  (`:7322-7325`, `:7335`), G20 (`:7341-7342`)
- Test: `tests/presenter-member-detail.test.ts`

**Interfaces:**
- Consumes: none.
- Produces: `HumanMemberDetailPresenter` and
  `HumanMemberDetailEditPresenter` read no `team_dimensions`. Task 3
  relies on that.

- [ ] **Step 1: Write the failing test.** Add to
  `tests/presenter-member-detail.test.ts`: "the human member panel draws
  two cards, read and edited".
  - Render `makeHumanMember()` through `HumanMemberDetailPresenter` with
    `{ removable: false, isSelf: false }`. No Remove means no confirm
    dialog, whose `<h3>` would join the list.
  - Render it through `HumanMemberDetailEditPresenter` with
    `humanMemberDraftFromMember(member)`.
  - For each output, collect each `<h3 …>…</h3>`'s text, tags stripped
    and trimmed, in order. Assert it equals
    `['Personal Information', 'Strengths']`.
- [ ] **Step 2: Run `presenter-member-detail`**, filtered to that test.
  Expect red: `['Personal Information', 'Working Styles',
  'Strengths']` in read mode.
- [ ] **Step 3: Remove the card.**
  - Delete the file, its export, and the presenter's import, function,
    and two uses.
  - The edit comment becomes: "Keep the strength chips with the other
    edit fields so they stay in the viewport."
  - Delete the two icons, the two rules, the three shared names, and the
    six tests with their import and `assertThrows`.
- [ ] **Step 4: Edit TEST-PLAN.md.**
  - AA8's list reads "…Department, Bio), and Strengths card." Its pin's
    exploratory line (`:997-998`), which reads "the live avatar and
    Working / Styles card" across a line break, ends "exploratory — the
    live avatar".
  - G19 drops the parenthesis's card passage (`:7322-7325`). It reads
    "…`—` where there is none), and Strengths card." Its exploratory
    line ends "the live avatar and the title field".
  - G20 drops "Working Styles card stays read-only."
- [ ] **Step 5: Run `presenter-member-detail` and `presenter-misc`.**
  Expect green.
- [ ] **Step 6: Grep.**

  ```bash
  git grep -n -i -e 'working.styles' -e WorkingStyles -e DimensionKey \
      -e DIMENSION_KEYS -e user-dim- -e iconHeart \
      -e iconMessageSquare -e Shaker -e Prover \
      -- . ':!docs/superpowers'
  git grep -n -i -E 'working$' -- TEST-PLAN.md
  ```

  Expect no output from either. The second sees a name a line break
  splits.
- [ ] **Step 7: Commit**, subject "Remove the Working Styles card". Then
  `./bin/test validate --syntax`.

---

### Task 2: Name only live profile keys in identity tests

The identity refuses every profile key whatever the profile holds, so
these edits stand alone. `tests/api-identity-document.test.ts:490` and
`tests/identity-kind-freeze.test.ts:112` are profile PUT bodies, which
today's validator refuses without the key; they are Task 3's.

**Files:**
- Modify: `tests/api-identities.test.ts:128-138`: the `team_dimensions`
  entry of 'an identity body naming a profile key is refused', and its
  comment "each of the four keys", which becomes "each of the three
  keys"
- Modify: `tests/mock-data-pairs.test.ts:525`: 'no seeded identity
  carries a profile key' lists `['title', 'department', 'strengths']`

**Interfaces:** none.

- [ ] **Step 1: Make the two edits.**
- [ ] **Step 2: Run `api-identities` and `mock-data-pairs`.** Expect
  green.
- [ ] **Step 3: Commit**, subject "Name only live profile keys in
  identity tests". Then `./bin/test validate --syntax`.

---

### Task 3: Take the scores off the profile body

The validator, the types, the seed's bodies, and every fixture change in
one commit. The seed's rehearsal runs the validator, and `deno check`
reads the types through every typed fixture (spec, Left to the builder).
The generated documentation lands here too, since the seed moves its
samples.

**Files:**
- Modify: `api/validators.ts`:
  - `MEMBERSHIP_PROFILE_KEYS` (`:776-780`) and
    `validateMembershipProfileEntity` (`:782-808`)
  - `pickStringNumberRecord` (`:281-292`), whose one caller goes
- Modify: `shared/types.ts`: `MembershipProfileEntity` (`:683`), the
  present arm of `MembershipProfile` (`:697-698`)
- Modify: `api/mock-data/members.ts`:
  - `SeedHumanMember` (`:31-49`): `'team_dimensions'` leaves the `Omit`,
    and its own field goes
  - the twelve values (`:65` … `:326`)
- Modify: `api/mock-data/seed-message-pairs.ts`:
  - `membershipProfileSeedBody` and its comment (`:1115-1132`): "its
    member's four values" becomes "its member's three values"
  - `bootstrapCurrentProfileBody` (`:1136-1153`)
- Modify: `web-app/app/human-save-words.ts:19` and
  `web-app/app/presenters/human-member-detail.ts:107`:
  `Omit<HumanMemberDraft, 'email'>`
- Modify: `web-app/members/member-panel.ts:765-778`:
  - delete the carry and its comment
  - delete `const profile = s.member.profile()`, its one reader gone
  - send `body: detailPatch`
- Modify, deleting the key from each fixture or body:
  - `tests/validators.test.ts:57`, `:184`
  - `tests/api-membership-profile.test.ts:40`
  - `tests/api-membership-profile-roster.test.ts:42`, `:48`
  - `tests/adapters-invitations.test.ts:1693`
  - `tests/adapters-members-union.test.ts:442`
  - `tests/adapters-members.test.ts:104`, `:128`, `:281`
  - `tests/api-member-documents.test.ts:86`
  - `tests/api-memberships-query.test.ts:121`
  - `tests/api-organization-memberships.test.ts:442`
  - `tests/api-organization-query.test.ts:142`
  - `tests/api-versions-etag.test.ts:654`
  - `tests/api-identity-document.test.ts:490` and
    `tests/identity-kind-freeze.test.ts:112`, both profile PUT bodies
  - `tests/browser/membership-profile.test.ts:143`
  - `tests/command-palette-search.test.ts:148`
  - `tests/invitation-pii-read-transaction.test.ts:44`
  - `tests/ledger-fence-memory.test.ts:505`
  - `tests/member-fixtures.ts:61`
  - `tests/members-detail-reduce.test.ts:128`, `:158`, `:527`
  - `tests/mock-data-pairs.test.ts:472`, `:477`
  - `tests/pg-fence.test.ts:2370`
  - `tests/presenter-member-detail.test.ts:102-105`, `:253`, `:273`,
    `:289`
  - `tests/presenter-members.test.ts:160`
  - `tests/store-acceptance.ts:839`
  - `tests/write-response-spec-shape.test.ts:131`
- Drop from `tests/validators.test.ts`:
  - 'rejects non-number team dimension values' (`:140-152`)
  - 'rejects a JSON-encoded team_dimensions string' (`:191-204`)
  - the second half of 'accepts native strengths and team_dimensions'
    (`:154-173`), which becomes 'validateMembershipProfileEntity accepts
    native strengths'
- Drop from `tests/browser/membership-profile.test.ts:64-69`: the
  dimensions leg, its comment, and its `assertNotEquals`. The import
  stays: 'choosing no department clears the one held' (`:290`) still
  calls it.
- Regenerate: `web-app/api-documentation/samples/get/organizations/id/invitations/membership-id/profile.json`
  and `samples/put/…/profile.json`.
- Modify: `API.md`:
  - `:754-756`: "The body is `{ title, department, strengths }`, all
    three required"
  - `:760`: "the gate refuses the three profile keys on it"
  - `:1046-1048`: the joined `profile: { title, department, strengths
    }`
- Test: `tests/api-membership-profile.test.ts`,
  `tests/mock-data-pairs.test.ts`,
  `tests/api-membership-profile-roster.test.ts`,
  `tests/browser/membership-profile.test.ts`

**Interfaces:**
- Consumes: Task 1's presenters, which read no scores.
- Produces:
  - `MembershipProfileEntity = { id: string; title: string;
    department: string; strengths: string[] }`
  - `MembershipProfile`'s present arm: `{ present: true; title;
    department; strengths }`
  - `HumanMemberDraft` shrinks with the entity; its `Omit<…, 'id'>`
    stays.

- [ ] **Step 1: Write the failing tests.**
  - Pin 1, in `tests/api-membership-profile.test.ts`: "a PUT naming a
    key the profile does not hold is 400 and stores nothing".
    - PUT `profilePath(STARK, TONY)` as `stark`, with `CREATE` and the
      body `{ ...B, team_dimensions: { drive: 80 } }`.
    - `assertError(…, 400, 'unexpected key "team_dimensions" for
      MembershipProfileEntity')`.
    - Then `profilePairCount(db, membershipNameOf(STARK, TONY))` is
      `0`.
  - Pin 2, in `tests/mock-data-pairs.test.ts`: "every seeded profile
    holds its id, title, department, and strengths alone".
    - Take `profilePairsOf(…)` over the mock seed (`sharedMockDb()`) and
      over a bootstrap seed (`postBootstrap`, as 'no seeded identity
      carries a profile key' builds one). Assert that each set is not
      empty.
    - For each row, assert that `Object.keys(body).sort()` equals
      `['department', 'id', 'strengths', 'title']`, with `row.path` as
      the message.
  - Review Focus 1, in `tests/api-membership-profile-roster.test.ts`: "a
    roster read refuses a stored profile with a key the body does not
    name".
    - Land one PUT pair at path `/invitations/<TONY_SEAT>/`, name
      `profile`, by `db.messagePairs.append(id, await
      ledgerFields({…}))` (`tests/ledger-row.ts`). Form it as
      `tests/head-reads-versions.test.ts`'s `pairRow` does, with a JSON
      200 response whose body is `{ id: TONY_SEAT, ...B, team_dimensions:
      { drive: 80 } }`.
    - The organization admin's `GET` of `MEMBERSHIPS` answers 400, `{
      error: 'unexpected key "team_dimensions" for
      MembershipProfileEntity' }`.
    - Its body text does not contain `drive`.
  - Pin 4, in `tests/browser/membership-profile.test.ts`, 'an edit at
    one organization leaves the other's profile'. After the save,
    assert that `Object.keys(await profileAt(origin,
    STARK_ORGANIZATION)).sort()` equals `['department', 'id',
    'strengths', 'title']`. This sits beside the existing `{ ...before,
    title: EDITED_TITLE }` equality.
- [ ] **Step 2: See each red.**
  - Run `api-membership-profile` (filtered): pin 1 is red on status
    `201`.
  - Run `mock-data-pairs` (filtered): pin 2 is red with an extra
    `team_dimensions`.
  - Run `api-membership-profile-roster` (filtered): Review Focus 1 is
    red. Today's validator admits the key, so the GET answers 200.
  - Run browser `membership-profile`: pin 4 is red with an extra
    `team_dimensions`.
- [ ] **Step 3: Make the change**, every file above. In
  `validateMembershipProfileEntity`:
  - the key list is `['title', 'department', 'strengths']`
  - it returns `{ title, department, strengths }`
  - `assertOnlyKeys` stays first, so a stray key is refused before a
    missing one
- [ ] **Step 4: Restate 'a PUT missing a key is 400'**
  (`tests/api-membership-profile.test.ts:308-324`).
  - It sends `{ title: B.title, department: B.department }`.
  - It expects `'missing required key "strengths" for
    MembershipProfileEntity'`.
- [ ] **Step 5: Regenerate the documentation.**

  ```bash
  ./bin/generate-api-documentation
  git status --short web-app/api-documentation/
  ```

  Expect the two `profile.json` samples to change, and nothing else
  under `web-app/api-documentation/`. Their bodies hold `title`,
  `department`, and `strengths`. Then `./bin/generate-api-documentation
  --check` exits 0.
- [ ] **Step 6: Edit API.md** at the three places above.
- [ ] **Step 7: Run each changed test file**, and browser
  `membership-profile`. Expect green. `pg-fence` runs only under
  `./bin/test postgres` (Task 14).
- [ ] **Step 8: Grep.**

  ```bash
  git grep -n -i -e team_dimensions -e teamDimensions \
      -e 'team dimension' -e amiable -e expressive \
      -- . ':!docs/superpowers'
  ```

  Expect exactly the lines of pin 1 and Review Focus 1: each test's
  body and its expected message. The removed key is their input.
- [ ] **Step 9: Commit**, subject "Take the scores off the profile
  body". Then `./bin/test validate --syntax`.

---

## Feature 2: Every member reads the profile

### Task 4: Open the profile read to members

**Files:**
- Modify: `api/authorization.ts:228-238`: the second `continue` in
  `isPermitted`, with its comment. The `invitations/` clause above it
  (`:220-227`) stays.
- Modify, comments that state the old rule:
  - `api/membership-profile.ts:1-7`: "read by every member of its
    organization, and written and removed by an organization admin
    alone"
  - `api/routes.ts:5680-5682`: "Every member reads it; an organization
    admin alone writes and removes it."
  - `tests/api-membership-profile.test.ts:25-28`, in the same words
- Modify: `tests/api-membership-profile.test.ts`:
  - split 'a member is 403 on every verb, on its own seat and on
    another' (`:446-464`)
  - pins 1 and 2
- Modify: `tests/api-documentation-tier.test.ts:37-46`, and pin 3
- Modify: `tests/adapters-members.test.ts:183-203`: 'getHumanMember lets
  a member's 403 through' flips. The spec's list misses it: a member's
  profile GET answers 200 once the read opens. The flip takes
  `HTTP_FORBIDDEN`'s last use, so its import (`:64`) goes.
- Test: `tests/api-documentation-samples.test.ts` (Review Focus 5)
- Regenerate: `web-app/api-documentation/` (`API.svg`, `rooms.ts`,
  `elevation.ts`, and the profile GET's sample)
- Modify: `API.md:770-773`, `:778-780`
- Modify: `ARCHITECTURE.md:1113-1114`
- Modify: `TEST-PLAN.md` G19 (`:7304-7316`)

**Interfaces:**
- Consumes: nothing new.
- Produces: `isPermitted('GET', 'organizations/:id/invitations/:mid/profile',
  ['member'])` is true. PUT and DELETE stay false for `['member']`.

- [ ] **Step 1: Write the failing tests.**
  - The split of `:446-464` into three tests:
    - "a member reads a profile as an organization admin does, on its
      own seat and on another". For each `id` of `[MEMBER, TONY]`,
      write the profile as `stark`. The member's GET answers 200, its
      JSON equals the organization admin's, and its `etag` equals the
      organization admin's.
    - "a member's PUT and DELETE are 403 and store nothing". For each
      `id`, and each verb of `PUT` and `DELETE`, expect
      `assertError(await sendVerb(db, verb, path, member), 403,
      role(verb, path))`. Then the organization admin's read equals
      `profileOf(STARK, id, B)`, and `profilePairCount` is `1`.
    - "a member's QUERY is 405, as an organization admin's is". For
      each token of `member` and `stark`, expect `assertError(await
      send(db, 'QUERY', path, token, { q: 'Chief' }), 405, 'Method
      QUERY not allowed on ' + path)`.
  - Pin 1: "a member's foreign organization half meets the name gate".
    It sits beside the two tests at `:481-519`.
    - `name = membershipNameOf(WAYNE, TONY)`. Write
      `profilePath(WAYNE, TONY)` as `wayne`.
    - `path = '/organizations/' + STARK + '/invitations/' + name +
      '/profile'`.
    - With the member's token, GET and QUERY are `assertError(…, 403,
      half(name))`, and PUT and DELETE are `assertError(…, 403,
      role(verb, path))`.
    - The foreign path leg is a guard, green today. With the member's
      token, each of `VERBS` on `profilePath(WAYNE, TONY)` is
      `assertError(…, 403, PATH)`.
    - Wayne's profile reads `profileOf(WAYNE, TONY, CONTRACTOR)`
      after.
  - Pin 2: "a member reads a former member's profile until it is
    removed".
    - `former = generateIdentifier()`; `seedSeat(db, STARK, former,
      'member')`; write `profilePath(STARK, former)` as `stark`.
    - Remove the seat with `invitationLatched`, PUT `{ state:
      'removed', at: AT }`, as 'the profile outlives the removal of its
      seat' (`:654`) does. Expect 200.
    - The member's GET answers 200, `profileOf(STARK, former, B)`.
    - `stark` DELETEs the profile (204). The member's GET is
      `assertError(…, 410, 'Gone: membership_profile/' +
      membershipNameOf(STARK, former))`.
    - The member's GET of `profilePath(STARK, TONY)`, never written, is
      `assertError(…, 404, 'Not found: membership_profile/' +
      membershipNameOf(STARK, TONY))`.
  - Pin 3, in `tests/api-documentation-tier.test.ts`: "a member reads a
    membership profile; only an organization admin writes it".
    - Find the route whose `routePatternOf` is `PROFILE_ROUTE_PATTERN`
      (`api/message-pair.ts:286`), as 'a member reaches its own PII'
      finds PII's.
    - `['get', 'put', 'delete'].map((verb) => tierOf(row, verb))`
      equals `['member', 'admin', 'admin']`.
  - 'each tier counts its endpoints' expects `{ member: 138, admin: 33,
    none: 5 }`.
  - The adapter flip, "getHumanMember reads a co-member's profile for a
    plain member", replaces `:183-203`.
    - Seed `id` with `seedHumanMember`, and a member seat as today.
      Under the member's `ctx`, `getHumanMember(ctx, id)` answers a
      detail.
    - Its `member.profile()` equals `SEEDED_PROFILE`, its
      `member.pii()` equals `{ deleted: true }`, and its `profileLatch`
      is not `'creates'`.
    - Review Focus 4 legs: build a never-written seat and a removed
      profile as 'getHumanMember reads a seat with no profile as absent'
      (`:160-181`) does. Under the member's `ctx`, each reads
      `[{ present: false }, 'creates']`.
  - Review Focus 5, in `tests/api-documentation-samples.test.ts`: "the
    profile GET's sample is the story member reading her own profile".
    - `readSample` the file for hash
      `get/organizations/id/invitations/membership-id/profile`.
    - Its one exchange has `caller === 'member'` and `response.status
      === 200`.
    - Its `:membership-id` path id's value is
      `'AjdvjuECVZEgZoFajaIEkg:MQFcPtrZPIGjMCRAXtZUnA'`.
- [ ] **Step 2: See each red.**
  - Run `api-membership-profile`. The read and QUERY tests are red on
    `403 … requires a role this principal lacks`. Pin 1 is red on its
    message alone: `role('GET', path)` where `half(name)` is expected.
    Pin 2 is red on 403. The PUT/DELETE test is green.
  - Run `api-documentation-tier`: red on the counts and on pin 3's
    `'admin'`.
  - Run `adapters-members`: red, a `RequestError` 403.
  - Run `api-documentation-samples`: red on `caller` `'admin'`.
- [ ] **Step 3: Delete the carve-out** and its comment. Rewrite the
  three comments.
- [ ] **Step 4: Regenerate the documentation.**

  ```bash
  ./bin/generate-api-documentation
  git status --short web-app/api-documentation/
  ```

  Expect:
  - `API.svg`, `elevation.ts`, and `rooms.ts` to change: the profile GET
    takes `data-tier="member"`, and its title loses "organization admin
    only" (`API.svg:731-733`). PUT and DELETE keep theirs.
  - the profile GET's sample to change: `"caller": "member"`, status
    200, and the target names
    `AjdvjuECVZEgZoFajaIEkg:MQFcPtrZPIGjMCRAXtZUnA`.

  If the target names another seat, the new pin is red. Report the seat
  rather than edit the pin. Then `./bin/generate-api-documentation
  --check` exits 0.
- [ ] **Step 5: Edit the documents.**
  - API.md `:770-773`: "Any member of the organization reads it, a
    former member's included. PUT and DELETE need the `admin` role, and
    a member's is 403."
  - API.md `:778-780`: "so any member reads a former member's, and an
    organization admin removes it".
  - ARCHITECTURE.md `:1113-1114`: "Every member of the organization
    reads it; an organization admin alone writes and removes it, a
    person's own included."
  - TEST-PLAN.md G19: its list of routes a member has no row for drops
    `organizations/:id/invitations/:membership-id/profile` and names
    `PUT organizations/:id/invitations/:membership-id/profile` in its
    place.
- [ ] **Step 6: Run `api-membership-profile`, `api-documentation-tier`,
  `adapters-members`, `api-documentation-samples`, and `authorization`.**
  Expect green. The tier test's 'each tier agrees with who gets past
  authorization' replays the profile GET as the member and finds no
  refusal.
- [ ] **Step 7: Commit**, subject "Open the profile read to members".
  Then `./bin/test validate --syntax`.

---

### Task 5: Join every seat's profile for every reader

**Files:**
- Modify: `api/invitations-domain.ts`:
  - delete `profileJoinFor` and its comment (`:599-605`)
  - `getOrganizationInvitations` (`:799-810`) passes `'joined'`, and its
    `roles` becomes `_roles`, as `_actor` and `_organization` beside it.
    The `SelectHandler` type fixes the six arguments
    (`api/routes.ts:656-664`).
  - `getInvitationOnOrganizationNest` (`:873`) passes `'joined'`. It
    still reads its `roles` (`visibleHead`, `:861`).
  - `ProfileJoin`'s comment (`:595-596`) becomes: "Whether a membership
    read joins each seat's profile: every roster read does; a read that
    serves no profile omits it."
- Modify: `api/organization-search.ts:27`, `:71`: drop the import, and
  pass `'joined'`. `roles` stays: the families read it.
- Modify, comments that state the old rule:
  - `api/membership-search.ts:88-92`: "…and profile when the join served
    them (a deleted PII or profile is not joined)…"
  - `shared/types.ts:1438-1439`: "The seat's profile joins when the seat
    has one."
  - `tests/api-membership-profile-roster.test.ts:21-25`: "The roster
    joins each human seat's profile for every member: the memberships
    and invitations views, the single-seat read, and the organization
    QUERY's people parts. A seat with no profile carries no key."
- Modify: `tests/api-membership-profile-roster.test.ts`: the flip at
  `:174-189`, and Review Focus 3
- Modify: `tests/api-memberships-query.test.ts:308-350`, and 'a part
  is the GET's joined part' (`:429-457`), a flip the spec misses
- Modify: `tests/api-organization-query.test.ts:419-434`
- Modify: `tests/invitation-pii-read-transaction.test.ts:333-376`
- Test: `tests/adapters-members.test.ts` (pin 4)
- Regenerate: the samples the story member replays that serve a human
  seat
- Modify: `API.md:466`, `:1045-1050`
- Modify: `ARCHITECTURE.md:1116-1117`
- Modify: `TEST-PLAN.md:6491-6493`

**Interfaces:**
- Consumes: Task 4's open read.
- Produces: every organization-nest roster read and both searches serve
  `profile: { title, department, strengths }` on a seat that has one,
  for every member. `memberNamesOf` still passes `'omitted'`
  (`api/member-names.ts:31-40`).

- [ ] **Step 1: Write the failing tests.**
  - The roster flip: 'a member reads no profile from any read' becomes
    "a member reads every seat's profile from every read".
    - Write Tony's profile `B` as `stark`.
    - In the member's `rosterOf(db, member)`, `bodyAt(parts,
      TONY_SEAT)['profile']` equals `B`, and the member's own seat has
      none (`assertNoProfile`).
    - The member's GET of `seatUrl(TONY_SEAT)` is 200, with `profile`
      `B`.
    - The member's QUERY of `ROOT`, `{ q: 'Chief' }`, is 200, with a
      part for Tony whose `profile` is `B`. Find it as "an organization
      admin's QUERY joins a person's profile" (`:203-217`) does.
  - Review Focus 3: "a member at one organization joins none of
    another's profiles".
    - Seat a plain member at Wayne: `seedSeat(db, WAYNE, wayneMember,
      'member')`, with `wayneMember = generateIdentifier()`.
    - Write Tony's Stark profile `B` as `stark`, and his Wayne profile
      `ANALYST` as `organizationToken(TONY, WAYNE)`.
    - In the Wayne member's GET of `'/organizations/' + WAYNE +
      '/memberships/'`, Tony's part carries `profile` `ANALYST`.
    - The Wayne member's QUERY of `'/organizations/' + WAYNE`, `{ q:
      'Chief' }`, answers 204.
  - `tests/api-memberships-query.test.ts`:
    - 'a member cannot match a profile title; an admin can' becomes "a
      member and an organization admin match a profile title alike".
      For each token of `w.reader.token` and `w.admin`,
      `matchedIds(…, MEMBERSHIPS, 'lighthouse keeper')` and `…,
      'maritime')` each equal `[w.zebulon.name]`.
    - 'an admin matches a removed member's profile title' and its
      comment (`:329-350`) become "a member and an organization admin
      match a removed member's profile title". For each of the two
      tokens, `matchedIds(…, REMOVED, 'lighthouse keeper')` equals
      `[w.zebulon.name]`. The organization admin's `'zebulon'` leg
      (`:349`) stays. The comment reads: "The profile outlives its
      seat's removal, and the removed view joins it for every member."
    - 'a part is the GET's joined part' (`:429-457`): the member's
      listed part's expected body gains `profile: { title: 'Lighthouse
      Keeper', department: 'Maritime', strengths: [] }`, the profile
      the world writes for Zebulon (`:168`, through `human`, `:104-125`).
  - `tests/api-organization-query.test.ts:419-434` becomes "a member and
    an organization admin match a profile title alike".
    `matched(db, zebulon.token, 'lighthouse keeper')` and `matched(db,
    admin, …)` each equal `[memberAt(zebulon.name)]`. Its comment
    reads: "The roster joins a seat's profile for every member, and the
    search reads what it joins."
  - `tests/invitation-pii-read-transaction.test.ts`: 'organization
    invitation reads validate PII and the profile outside the seat
    transaction' runs its two reads under each of `['admin']` and
    `['member']`, with a fresh `boundary()` and `watchAdapter` per
    roles. It asserts `assertOutside(note, 'decoded')` and
    `assertJoined` for each. 'a member's organization invitation reads
    read no profile' (`:362-376`) goes.
  - Pin 4, in `tests/adapters-members.test.ts`: "a plain member's palette
    features six members". Under `inPageContext(await sharedMockDb(),
    await organizationToken('MQFcPtrZPIGjMCRAXtZUnA'))`,
    `featuredHumanMembers(await getHumanMembers(ctx)).length` is `6`.
- [ ] **Step 2: See each red.**
  - Run `api-membership-profile-roster`: the flip is red on no
    `profile` key. Review Focus 3 is red: no `profile` on Tony's Wayne
    part.
  - Run `api-memberships-query` and `api-organization-query`: red on
    `[]`, and the joined part red on its missing `profile`.
  - Run `invitation-pii-read-transaction`: red, `assertJoined` under
    `['member']`.
  - Run `adapters-members` (filtered): red, `0` for `6`.
- [ ] **Step 3: Make the change** in the two API files, and rewrite the
  comments.
- [ ] **Step 4: Regenerate the documentation.**

  ```bash
  ./bin/generate-api-documentation
  git status --short web-app/api-documentation/
  ```

  Expect these three to change, each holding a human seat's joined
  `profile`, and no other file:
  - `samples/get/organizations/id/memberships.json`
  - `samples/get/organizations/id/invitations/membership-id.json`
  - `samples/query/organizations/id/memberships.json`

  `samples/query/organizations/id.json` does not change: its query,
  `Customer`, matches no person. Each changed sample keeps `"caller":
  "member"`. Check with `grep -c '\\"profile\\"'` on each. Then
  `./bin/generate-api-documentation --check` exits 0.
- [ ] **Step 5: Edit the documents.**
  - API.md `:466`: "…a person's profile title and department, read from
    the profile the join serves".
  - API.md `:1045-1050`: "Every read joins `profile: { title, department,
    strengths }` onto a seat that has one, and only a human seat can, on
    those three reads and in the organization QUERY's people parts. A
    seat with no profile carries none."
  - ARCHITECTURE.md `:1116-1117`: "…and every roster read joins it."
  - TEST-PLAN.md `:6491-6493`: "…from the `profile` the roster joins."
- [ ] **Step 6: Run the five test files above, and `drift-roster`,
  `head-reads-collections`, and `api-memberships`.** Expect green.
- [ ] **Step 7: Grep.** Expect no output from
  `git grep -n profileJoinFor`.
- [ ] **Step 8: Commit**, subject "Join every seat's profile for every
  reader". Then `./bin/test validate --syntax`.

---

### Task 6: Draw Edit and Remove for organization admins only

**Files:**
- Modify: `web-app/app/presenters/member-detail-chrome.ts`:
  - `SeatRemoval` (`:14-17`) and `seatRemovalOf` (`:19-30`)
  - `buildMemberReadonlyActions` (`:108-121`)
- Modify: `web-app/members/member-panel.ts`:
  - a new `viewerIsOrganizationAdmin`
  - the three `seatRemovalOf` calls (`:358`, `:476`, `:520`)
- Modify: `SeatRemoval` literals, which gain `viewerIsOrganizationAdmin:
  true`:
  - `tests/presenter-member-detail.test.ts:177-179`, `:472-475`,
    `:480-483`, and Task 1's `{ removable: false, isSelf: false }`
  - `tests/members-detail-reduce.test.ts:63`
  - `tests/presenter-service-member-detail.test.ts:94-96`
- Modify: 'seatRemovalOf mirrors the last-admin guard'
  (`tests/presenter-member-detail.test.ts:489-505`): each call takes a
  fourth argument, and each expectation names the field.
- Test: `tests/presenter-member-detail.test.ts` (pin 5)

**Interfaces:**
- Consumes: none.
- Produces:
  - `interface SeatRemoval { readonly removable: boolean; readonly
    isSelf: boolean; readonly viewerIsOrganizationAdmin: boolean }`
  - `seatRemovalOf(adminSeatIds: readonly string[], memberId: string,
    viewerId: string, viewerIsOrganizationAdmin: boolean): SeatRemoval`
  - Task 7 reads `isSelf` and `viewerIsOrganizationAdmin`.

- [ ] **Step 1: Write the failing test.** Pin 5: "a plain member's panel
  offers no Edit and no Remove; an organization admin's offers both".
  - Render read mode for each of:
    - `makeHumanMember()` through `HumanMemberDetailPresenter`
    - this file's `makeAIMember()` through `AIMemberDetailPresenter`
    - `makeServiceMember('svc_1', 'CI bot')` from `./member-fixtures.ts`
      (`:154-157`, id and name) through `ServiceMemberDetailPresenter`
  - Render each with each of two plain viewers:
    - `{ removable: true, isSelf: false, viewerIsOrganizationAdmin:
      false }`, a co-member's row
    - `{ removable: true, isSelf: true, viewerIsOrganizationAdmin:
      false }`, their own
  - For each output, each of `member-edit-btn`, `member-remove-btn`,
    and `confirm-remove` is absent (`out.includes(…) === false`).
  - With `{ removable: true, isSelf: false, viewerIsOrganizationAdmin:
    true }`, each output matches `/id="member-edit-btn"/` and
    `/id="member-remove-btn"/`.
- [ ] **Step 2: Run `presenter-member-detail`** (filtered). Expect red:
  `member-edit-btn` present for the plain viewer.
- [ ] **Step 3: Make the change.**
  - `seatRemovalOf` returns the fourth argument as the field.
    `removable` stays the last-admin guard alone.
  - `buildMemberReadonlyActions` answers ``html`` `` when
    `!removal.viewerIsOrganizationAdmin`. Its comment: "The API admits
    an organization admin alone to edit or remove a seat, so the panel
    offers neither to anyone else."
  - In `member-panel.ts`, add `function viewerIsOrganizationAdmin(ctx:
    RequestContext): boolean`. It is
    `projectClaimRolesForOrganization(ctx.identity.roles,
    activeOrganization(ctx)).includes('admin')`, with `claimantOf`'s
    comment: the roles are the token's, projected onto the active
    organization, so the page and the gate judge one viewer.
  - Each of the three calls passes `viewerIsOrganizationAdmin(ctx)`,
    from the `ctx` its load used.
- [ ] **Step 4: Run `presenter-member-detail`,
  `presenter-service-member-detail`, and `members-detail-reduce`.**
  Expect green.
- [ ] **Step 5: Commit**, subject "Draw Edit and Remove for organization
  admins only". Then `./bin/test validate --syntax`.

---

### Task 7: Draw Phone and Bio only for a reader of them

**Files:**
- Modify: `web-app/app/presenters/human-member-detail.ts`:
  - `buildReadonlyPersonalInfoBody` (`:279-332`) takes the removal
  - `renderUpdate` (`:491-512`) passes `this.#removal`
- Test: `tests/presenter-member-detail.test.ts` (pin 8)

**Interfaces:**
- Consumes: Task 6's `SeatRemoval.isSelf` and
  `SeatRemoval.viewerIsOrganizationAdmin`.
- Produces:
  - `buildReadonlyPersonalInfoBody(member: HumanMember, removal:
    SeatRemoval): SafeHtml`
  - Phone (`:310-314`) and Bio (`:331`) are drawn iff
    `removal.viewerIsOrganizationAdmin || removal.isSelf`. That is the
    gate's own rule (`authorizeIdentityPii`,
    `api/request-auth.ts:184-200`). Email keeps its place in the grid
    alone.

- [ ] **Step 1: Write the failing test.** Pin 8: "a plain member's panel
  draws no Phone and no Bio for a co-member".
  - Render `makeHumanMember()` read mode as a plain co-member, `{
    removable: true, isSelf: false, viewerIsOrganizationAdmin: false
    }`. The output does not match `/Phone<\/p>/`, `/>Bio<\/p>/`, or
    `/555-0100/`. It matches `/sarah@example\.com/`.
  - Render it as the plain member's own row (`isSelf: true`) and as an
    organization admin's (`isSelf: false`, `viewerIsOrganizationAdmin:
    true`). Each output matches `/Phone<\/p>/`, `/555-0100/`, and
    `/>Bio<\/p>/`.
  - Name a constant `PLAIN_CO_MEMBER: SeatRemoval` for the first
    removal. Task 9 reuses it.
- [ ] **Step 2: Run `presenter-member-detail`** (filtered). Expect red:
  `Phone</p>` present.
- [ ] **Step 3: Make the change.** It reads only the two fields. A
  removed PII under an organization admin's eye still reads `—`. The
  edit body does not change.
- [ ] **Step 4: Run `presenter-member-detail` and
  `members-detail-reduce`.** Expect green.
- [ ] **Step 5: Commit**, subject "Draw Phone and Bio only for a reader
  of them". Then `./bin/test validate --syntax`.

---

### Task 8: Lift a plain member's browser page into the fixtures

Its third use (Generality, IX): `tests/browser/workbox-box.test.ts:79-97`
and `tests/browser/workbox-chat.test.ts:206-213` each hold one, and Task
9 needs it.

**Files:**
- Modify: `tests/browser/fixtures.ts`: `withMemberPage` beside
  `withAdminPage` (`:1113-1140`)
- Modify: `tests/browser/workbox-box.test.ts`: delete its local
  function (`:79-97`), and call the fixture with
  `DATA_CAPTURE_MEMBER_EMAIL`. The local was the last user of
  `TEST_COMMIT` (`:30`), `signIn` (`:35`), `startOrigin` (`:36`), and
  `withTimeout` (`:41`), so those imports go.
- Modify: `tests/browser/workbox-chat.test.ts`: delete its local
  function (`:206-213`), and call the fixture with `SECOND_EMAIL` at its
  four calls (`:1884`, `:1988`, `:2134`, `:2409`). `withPages` stays,
  since `:1634` signs in two, and with it the imports it uses.

**Interfaces:**
- Produces: `export async function withMemberPage(browser: Browser,
  email: string, fn: (page: Page, origin: Origin) => Promise<void>):
  Promise<void>`. It is `withAdminPage`'s shape: one origin, one page
  signed in as `email`, the context disposed and the origin closed in
  `finally`, under `withTimeout(…, 'withMemberPage')`. It has no mail
  answer parameter: no caller needs one.

- [ ] **Step 1: Add the fixture and replace both locals.** No test
  changes its assertions.
- [ ] **Step 2: Run browser `workbox-box`, then browser
  `workbox-chat`.** Expect green.
- [ ] **Step 3: Commit**, subject "Lift a plain member's browser page".
  Then `./bin/test validate --syntax`.

---

### Task 9: Show the roster's address for a co-member

**Files:**
- Modify: `client/members-union.ts`: `humanMemberEmail` after
  `humanMemberName` (`:144-151`)
- Modify: `web-app/app/presenters/human-member-detail.ts`: the read body
  (`:285`) and the edit body (`:340`)
- Modify: `web-app/app/presenters/member.ts:52-54`: the list row
- Modify: `tests/member-fixtures.ts:125-141`: `makeRefusedHumanMember`,
  and a new `makeUnaddressedHumanMember` after it
- Modify: `tests/presenter-members.test.ts:134-150`
- Test: `tests/adapters-members-union.test.ts`,
  `tests/presenter-member-detail.test.ts`,
  `tests/presenter-members.test.ts`, and
  `tests/browser/membership-profile.test.ts` (pin 9, Review Focus 2)

No document cites a test this unit renames (checked against TEST-PLAN.md,
API.md, ARCHITECTURE.md, and TODO.md).

**Interfaces:**
- Consumes: Task 7's removal, the `PLAIN_CO_MEMBER` constant, and Task
  8's `withMemberPage`.
- Produces: `export function humanMemberEmail(member: HumanMember): {
  present: true; address: string } | { present: false }`, re-exported
  by `client/index.ts` through `members-union.ts`.
  - It answers the PII's `email` where `member.pii()` is not deleted.
  - Else it answers the membership's `invitee_email` where the roster
    joined one.
  - Else `{ present: false }`.
  - Callers render the absent arm as `DISPLAY_ABSENT` (the row) or `''`
    through `displayText` (the panel's fields).

- [ ] **Step 1: Restate the fixture.** `makeRefusedHumanMember` reads as
  a plain member's roster serves a co-member: the PII refused, the
  profile joined, and the name and the address joined.
  - Its profile is `{ present: true, ...humanDetail() }`.
  - Its membership adds `invitee_email: \`${id}@example.com\``.
  - Its comment reads: "A co-member as a plain member's roster serves
    them: the PII read refused, the profile joined, and the name and
    the address the roster joins to the seat."
  - Add `export function makeUnaddressedHumanMember(id: string, name:
    string): HumanMember`. It is `makeRefusedHumanMember` with no
    `invitee_email` on its membership: the roster joined a name and no
    address. Its comment: "A co-member whose seat the roster joins a
    name to and no address." Three test files use it (Step 2).
- [ ] **Step 2: Write the failing tests.**
  - `tests/adapters-members-union.test.ts`: "humanMemberEmail reads the
    PII, else the roster, else nothing".
    - `makeHumanMember('u1', 'A')` gives `{ present: true, address:
      'u1@example.com' }`.
    - `makeRefusedHumanMember('hw_9', 'Lisa Wang')` gives `{ present:
      true, address: 'hw_9@example.com' }`.
    - `makeUnaddressedHumanMember('hw_8', 'Ann Lee')` gives `{ present:
      false }`.
  - Pin 6, `tests/presenter-member-detail.test.ts`: "a co-member's
    panel shows the roster's address where the PII read was refused".
    - `makeRefusedHumanMember('hw_9', 'Lisa Wang')` under
      `PLAIN_CO_MEMBER` matches `/hw_9@example\.com/`.
    - `makeUnaddressedHumanMember('hw_8', 'Ann Lee')` under
      `PLAIN_CO_MEMBER` shows `DISPLAY_ABSENT` in the Email field and no
      `@example.com`.
  - Pin 6, `tests/presenter-members.test.ts`: the test at `:134` becomes
    "a co-member whose PII read was refused reads by the roster's name
    and address". It asserts `/hw_9@example\.com/` where it asserted
    `DISPLAY_ABSENT`. A new test, "a co-member the roster joined no
    address to reads the absence mark", asserts
    `html.includes(DISPLAY_ABSENT)` for `makeUnaddressedHumanMember(
    'hw_8', 'Ann Lee')`.
  - Pin 9, `tests/browser/membership-profile.test.ts`: "a plain member
    opens a co-member and themselves". Use `withMemberPage(browser.get(),
    SECOND_EMAIL, …)`.
    - Navigate to `registryUrl(origin.baseUrl, 'members',
      'id=VvzFEpfYONDAsCCwNlIFCQ')` (Mike Thompson), then `page.ready
      ('members')`. Wait until `.member-cards-slot` holds "Mike
      Thompson".
    - The panel holds no `[data-retry-btn]`.
    - It shows `seedAddress('mike.thompson')`, "ML Engineer",
      "Engineering", and "Machine Learning".
    - It holds no label "Phone" and no label "Bio", and no
      `#member-edit-btn` and no `#member-remove-btn`.
    - At least one `#member-list` row has a `.list-detail-row-badges`
      badge with text.
    - Review Focus 2: `rewriteBehind(origin,
      'organizations/AjdvjuECVZEgZoFajaIEkg/invitations/AjdvjuECVZEgZoFajaIEkg:VvzFEpfYONDAsCCwNlIFCQ/profile',
      { title: 'Staff ML Engineer' })`. Wait until the panel shows
      "Staff ML Engineer". Then assert again: no Edit, no Remove, no
      Phone, no Bio.
    - Navigate to her own row, `id=MQFcPtrZPIGjMCRAXtZUnA`. Wait for
      "Sarah Chen" in the panel. It shows "+1 (555) 201-3847", and no
      `#member-edit-btn` or `#member-remove-btn`.
- [ ] **Step 3: See each red.**
  - Run `adapters-members-union`: red on the missing export.
  - Run `presenter-member-detail` and `presenter-members`: red on the
    absent address.
  - Run browser `membership-profile`: red on the address. The panel
    shows `—` where `seedAddress('mike.thompson')` is expected.
- [ ] **Step 4: Write `humanMemberEmail`**, and call it at the three
  sites.
- [ ] **Step 5: Run the four files, `command-palette-search`, and
  `presenter-misc`.** Expect green. The last two use the fixture.
- [ ] **Step 6: Commit**, subject "Show the roster's address for a
  co-member". Then `./bin/test validate --syntax`.

---

### Task 10: Show a palette hit's title and department

**Files:**
- Modify: `web-app/app/command-palette.ts`:
  - `humanMemberToSearchItem` (`:233-251`)
  - `membershipToSearchItem` and its comment (`:253-268`)
- Test: `tests/command-palette-search.test.ts`

**Interfaces:**
- Produces: `function profileMetaOf(profile: MembershipProfile):
  string`. It is today's `humanMemberToSearchItem` rule lifted: `title
  + ' · ' + department` where present, else `''`. Both item builders
  call it. `membershipToSearchItem` forms the `MembershipProfile` from
  the joined `profile` as `buildHumanMemberMap` does
  (`client/members.ts:126-128`).

- [ ] **Step 1: Write the failing test.** Pin 7: "membershipToSearchItem
  shows a matched member's title and department".
  - `buildMembershipMessage('u1', { name: 'Carol Smith', email:
    'carol@example.com' })` with `profile: { title: 'pm', department:
    'Product', strengths: [] }` spread into its body. Its `meta` is `'pm
    · Product'`.
  - Without a profile, `meta` is `''`.
- [ ] **Step 2: Run `command-palette-search`** (filtered). Expect red:
  `''` for `'pm · Product'`.
- [ ] **Step 3: Lift the rule.** The comment above
  `membershipToSearchItem` reads: "A matched member shows the title and
  department its joined profile holds, as a featured one does."
- [ ] **Step 4: Run `command-palette-search`.** Expect green.
- [ ] **Step 5: Commit**, subject "Show a palette hit's title and
  department". Then `./bin/test validate --syntax`.

---

### Task 11: Add the plain member walk cases

**Files:**
- Modify: `TEST-PLAN.md`:
  - after G23a (`:7430-7440`), before `### Member panel — AI`
    (`:7442`), add G50 and G51
  - `## Summary`: G from 46 to 48 (`:619`), and Total from 452 to 454
    (`:626`)
  - the "452 distinct" sentence (`:634`), to 454

- [ ] **Step 1: Write G50 and G51** in the file's form, as G23a above
  them is written. This is their text, wrapped to the file's width:

  ```markdown
  - [ ] **G50** A plain member reads a co-member. Sign in
    as Sarah Chen and open Members. PASS: rows show title
    badges and departments. Open Mike Thompson's row.
    PASS: the panel shows his name, email, title,
    department, and strengths; no Phone and no Bio
    field; no Edit, no Remove.
    Pin: `tests/browser/membership-profile.test.ts` 'a
         plain member opens a co-member and themselves';
         `tests/presenter-member-detail.test.ts` 'a plain
         member's panel offers no Edit and no Remove; an
         organization admin's offers both' and 'a plain
         member's panel draws no Phone and no Bio for a
         co-member'
  - [ ] **G51** A plain member reads themselves. Still as
    Sarah Chen, open her own row. PASS: her email, phone,
    and bio show; no Edit, no Remove. Open the palette
    with an empty query. PASS: it features people with
    their title and department.
    Pin: `tests/browser/membership-profile.test.ts` 'a
         plain member opens a co-member and themselves';
         `tests/adapters-members.test.ts` 'a plain
         member's palette features six members';
         `tests/command-palette-search.test.ts`
         'membershipToSearchItem shows a matched member's
         title and department'
  ```
- [ ] **Step 2: Update the three counts.**
- [ ] **Step 3: Commit**, subject "Add the plain member walk cases".

---

### Task 12: State the whole-document rule

The operator's rule, in the operator's words, with record instances as
the exception the operator named. The controller ruled on the wording,
and the operator was told and did not object. The operator's
confirmation that the rule belongs in `## A response is one unit` comes
before Task 14's squash; until then the commit stands alone, so it can
be dropped alone.

**Files:**
- Modify: `ARCHITECTURE.md` `## A response is one unit` (`:1418-1443`)

- [ ] **Step 1: Insert, after "the only place a body is ever
  transformed." and before "A list is whole responses":**

  > The operator's rule: "Outside of record instances, documents should
  > served whole -- or not served." A record instance's values,
  > projected by their read roles (`projectedBody`,
  > `api/served-response.ts:204-235`), are the exception it names. A
  > work order's event values are projected by the same roles
  > (`keptEventValues`), an existing projection the operator has not
  > ruled on.

  Quote the operator's sentence exactly as written. Wrap the paragraph
  to its neighbors' width.
- [ ] **Step 2: Commit**, subject "State the whole-document rule".

---

### Task 13: Add the unit's TODO entries

**Files:**
- Modify: `TODO.md`

- [ ] **Step 1: Add to `## Eventually`**, after "Offer the
  organization's Edit only to its organization admins" (`:2128-2150`),
  whose rank it shares. This is the spec's text (TODO.md, its first
  entry):

  ```markdown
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
  ```

- [ ] **Step 2: Add to `## Next`**, slotted by rank: after the entry
  ending "Rank: 2 · XII · C2" (`:1147`), before "A chat message names a
  document by a short reference" (`3 · V · C2`). This is the spec's text
  (decision 7):

  ```markdown
  - A plain member edits their own contact details.
    A plain member has no page on which to edit their own
    contact details: the Members panel offers them no
    Edit, and its save writes the profile first, which
    only an organization admin may. The API admits a
    person's PUT of their own PII (`authorizeIdentityPii`,
    `api/request-auth.ts:184-200`). Offer a plain member,
    on their own row, a form of name, phone, and bio that
    saves the PII alone. Oracle: a red browser pin that a
    plain member edits their own phone from the Members
    panel and the PII GET serves it, and the panel still
    offers them no profile field.
    Rank: 3 · V · C1
  ```

  The spec's "(this unit)" becomes nothing: an entry names no unit.
- [ ] **Step 3: Amend "A plain member's page asks for PII it is
  refused"** (`:1274-1292`).
  - After "…from the roster's joined name instead
    (`client/members-union.ts:144-151`).", add: "Opening a co-member's
    panel sends one more refused PII GET (`getHumanMember`,
    `client/members.ts:270-273`)."
  - The oracle gains, before its rank: "; opening a co-member's panel
    sends no PII GET".
  - Its rank stands.
- [ ] **Step 4: Check that none closes.** `grep -n -i "profile"
  TODO.md` names no entry this unit ships.
- [ ] **Step 5: Commit**, subject "Add the member profile read's TODO
  entries".

---

### Task 14: Squash and run the gates

- [ ] **Step 1: Confirm Task 12.** The operator's confirmation of the
  rule's placement in ARCHITECTURE.md is in hand. Without it, drop Task
  12's commit before squashing, and report that.
- [ ] **Step 2: Rebase** onto master if it moved: `git rebase master`.
- [ ] **Step 3: Squash to two commits, one per feature.** Every commit
  before Task 1's (the design, the plan, and its corrections) stays as
  it is. The anchors are task subjects, which no other commit on the
  branch carries. `T1` and `T2` are the squashing session's own
  trailers.

  ```bash
  TIP=$(git rev-parse HEAD)
  FIRST=$(git log --format=%H -1 master..HEAD \
      --grep='^Remove the Working Styles card$')
  OPEN=$(git log --format=%H -1 master..HEAD \
      --grep='^Open the profile read to members$')
  test -n "$FIRST" && test -n "$OPEN" || echo 'anchor missing'
  ONE=$(git commit-tree "$OPEN~1^{tree}" -p "$FIRST^" \
      -m 'Remove Team Dimensions from the product' -m "$T1
  $T2")
  TWO=$(git commit-tree "$TIP^{tree}" -p "$ONE" \
      -m 'Open the membership profile read to members' -m "$T1
  $T2")
  git reset --hard "$TWO"
  git diff --stat "$TIP" HEAD
  git log --oneline master..HEAD
  ```

  `$OPEN~1` is Task 3's commit, Feature 1's last. Expect no anchor
  missing, an empty diff, and the commits before Task 1's followed by
  the two features. `$TIP` stays in the reflog.
- [ ] **Step 4: Layer 1.** Run `./bin/test validate`. Fix each red with
  `git commit --fixup <feature sha>`, then `git rebase --autosquash
  master`. Run again until green.
- [ ] **Step 5: Layer 2.** Run `./bin/test validate browser`. Fix the
  same way.
- [ ] **Step 6: The Postgres suite.** Run `./bin/test postgres`. It
  holds `pg-fence`'s profile fixture. It needs 127.0.0.1:5432 free.
- [ ] **Step 7: Report** the branch name and its commits, and each
  gate's last line. Then state the operator's step below. Do not run
  it.

### The operator's step: wipe and re-seed

Required, and the operator's alone (spec, Feature 1, Stored data). Every
stored profile holds scores. With this unit, every Members page that
reads the roster answers 400, and the profile GET serves its stored head
whole, scores included.

**Local:**
- `./bin/deploy --local 8080 --postgres mock-data` (or `bootstrap`)
  builds every profile's image, wipes, and seeds. `bin/compose-lib`
  mints a new signing key.
- `./bin/develop PORT --postgres mock-data|bootstrap` seeds a fresh
  `fa-develop` at each start. A server already running keeps its
  database across Return. SIGTERM it, wait until 8080 and 5432 are
  free, start it again, and sign in with the new sign-ins.
- A stack held by hand: `./bin/postgres-wipe --postgres local`, then
  `./bin/postgres-seed --postgres local --mock-data` (or
  `--bootstrap`). Supply the variables AGENTS.md `### Operator seed and
  wipe` lists, and a new `FA_JWT_HMAC_SIGNING_KEY` for the serve that
  follows.

**Render, in this order:**
1. Save a new `FA_JWT_HMAC_SIGNING_KEY`, at least 32 bytes, in WEB's
   environment in the dashboard. A wipe keeps the key, and the seeded
   identity ids are constants, so a refresh token minted before it would
   exchange again.
2. `./bin/deploy --render TOKEN --commit SHA --postgres mock-data`, with
   SHA naming the merge commit (decision 8). It prints new sign-ins.

The first deploy of this unit is never the code-only `./bin/deploy
--render TOKEN --commit SHA` onto a database seeded before it. Render's
backups, old build ZIPs, and old request logs beside a `./bin/develop`
site are the operator's to discard.

---

## Self-review

- **Spec coverage.**
  - Decision 1 is Tasks 4 and 5; decision 2 is Tasks 1–3; decision 3 is
    the Global Constraints and Task 14's operator step. Decisions 4 and
    5 fall out of Tasks 4 and 5 with no rule. Decision 6 is Task 9,
    decision 7 Task 13, and decision 8 the operator step.
  - The controller's calls: no Edit or Remove is Task 6; the Invite
    entry and the self-edit entry are Task 13; the fence stays (no task
    touches it); specs keep their mentions (each grep excludes
    `docs/superpowers`); no Phone or Bio row is Task 7; the list row's
    address is Task 9.
  - The spec's own calls: `ProfileJoin` stays (Task 5), the role once
    per load (Task 6), the seats still read (Task 6 leaves `withSeats`),
    the palette hit (Task 10), one address function (Task 9), the TODO
    amendment (Task 13), the whole-document rule (Task 12), and no
    do-not-resurrect line (no task adds one).
  - Pins: Feature 1's 1, 2, and 4 are Task 3, and its 3 is Task 1.
    Feature 2's 1–3 are Task 4, 4 is Task 5, 5 is Task 6, 8 is Task 7,
    6 and 9 are Task 9, and 7 is Task 10. The walk is Task 11.
  - Tests that flip: Tasks 4 and 5, Task 9's fixture, and two the spec
    did not list ('getHumanMember lets a member's 403 through', Task 4;
    'a part is the GET's joined part', Task 5).
  - Documents: API.md (Tasks 3, 4, 5), ARCHITECTURE.md (Tasks 4, 5,
    12), TEST-PLAN.md (Tasks 1, 4, 5, 11), the generated documentation
    (Tasks 3, 4, 5), and TODO.md (Task 13). SCHEMA.md, README.md, and
    DESIGN-SYSTEM.md name no score and need no edit. AGENTS.md states
    no rule this unit changes: its fixture list covers
    `tests/fixtures/`, not `tests/browser/fixtures.ts`.
- **Interfaces.** These names are the same in every task that uses
  them: `SeatRemoval.viewerIsOrganizationAdmin`, `seatRemovalOf`'s four
  arguments, `viewerIsOrganizationAdmin(ctx)`, `PLAIN_CO_MEMBER`,
  `humanMemberEmail`, `profileMetaOf`, `withMemberPage(browser, email,
  fn)`, and `PROFILE_ROUTE_PATTERN`.
- **Where the spec and the tree differ.**
  - G49 is taken, so the walk cases are G50 and G51.
  - 'getHumanMember lets a member's 403 through' flips in Task 4, and
    'a part is the GET's joined part' in Task 5.
  - The browser member page has its third use, not its second.
  - The spec's Goals ask that no test name a team dimension. Pin 1
    sends the key as refused input, so that pin and Review Focus 1 hold
    it in their bodies and expected messages, and nowhere else.
  - AA8's pin (`TEST-PLAN.md:997-998`) names the card too; Task 1 edits
    it.
  - A work order's event values are projected as a record instance's
    are (`keptEventValues`). Task 12 states the operator's rule in the
    operator's words and names that projection as one the operator has
    not ruled on.
- **Proportion.** 13 commits before the squash, two after, against the
  spec's "about eight … two after it". The extra commits are each a
  concern a reviewer could reject alone: the identity tests, the fixture
  lift, the walk, the rule, and the TODO.
