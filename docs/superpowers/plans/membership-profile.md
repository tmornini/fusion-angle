# The membership profile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development to implement
> this plan task-by-task, run by a managing planner.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each human membership gets its own profile
document, `organizations/:id/invitations/:membership-id/profile`,
which an organization admin reads, writes, and removes; the
identity document shrinks to `{ kind }`; the roster, the
detail read, the Members page, the statement, and the seed
move to the profile; a removed profile's history is hidden
from `fa_api`.

**Architecture:** The profile is a literal-named document
stored at `('/invitations/<organization-id>:<identity-id>/',
'profile')`, as PII is stored at `('/identities/<id>/',
'pii')`. One new route carries GET, a `required` PUT, and
an `optional` DELETE; the gate's existing fences cover it,
and the policy's member carve-out makes it admin-only. The
organization-nest roster reads join the profile head per
seat in the caller's transaction, for an organization admin
only. The fence's deletes view gains the profile case, and
the memory mirror follows it. The client keeps the
profile's read as a `Latch` from load to save.

**Tech Stack:** Deno 2.9.8 under `deno.json` (`strict`,
`noUncheckedIndexedAccess`, `noUnusedLocals`,
`noUnusedParameters`), `@std/assert`, the in-process
`handleRequest` gate, the memory backend, Postgres through
`./bin/test postgres`, Chrome over CDP for `tests/browser/`.

**Spec:** `docs/superpowers/specs/membership-profile-design.md`
(as amended at `8a602c72a`). Executors read the spec and
this plan. Its fourteen decisions and seven approved
calls are settled. Where this plan decides
what the spec left to the builder, the call is in
`## Planner's calls`.

## Execution ground

- Worktree
  `/Users/tmornini/code/fusion-angle/.worktrees/membership-profile`,
  branch `membership-profile`. Commands run from its root.
  AGENTS.md binds every rule not restated here; every
  subagent prompt begins `Go to Medium Church!` and carries
  its codebase rules and the task's Commandments and
  Abominations.
- Sandbox: before any `deno`, `./bin/test`, or generator,
  `export DENO_DIR="$TMPDIR/deno-dir"` and
  `export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"`.
  Run scripts one at a time. Run each `git` command as its
  own plain command (no `&&`, `;`, `cd`, `-i`, or env
  prefix: the harness refuses them).
- `./bin/test postgres` needs Docker and 127.0.0.1:5432
  free; `./bin/test browser` needs Chrome. When one cannot
  run, report that with its output; never fake a pass.
- **The edit loop** is AGENTS.md's single-file `deno test`
  command, `tests/NAME.test.ts` as named in each step.
- After each commit, `./bin/test validate --syntax`. At the
  end of each task, `./bin/test` (memory suite). A task may
  leave red only what it names as expected.
- Commits: one concern, ~50-character imperative subject,
  then a blank line and the Co-Authored-By trailer your own
  session's attribution names; no other body. A red test
  lands before or with each behavior change. A review fix
  commits as `git commit --fixup=<task commit>`.
- A pin that flips is fixed to the new truth, or deleted
  where this plan says its covenant is retired; never
  loosened. An unnamed pin that flips is fixed to the new
  truth and listed in the task's report (file:line, old
  and new assertion); deleting an unnamed test is not the
  executor's call: report it to the manager. Removing an
  import, local, or parameter that a named deletion
  orphans is part of that deletion
  (`noUnusedLocals`, `noUnusedParameters`).

## Global Constraints

- One name per thing: the document is the **profile**;
  types `MembershipProfileEntity` (wire) and
  `MembershipProfile` (client value); stored name
  `'profile'`; the roster's joined key `profile`.
- Profile body: `title` (string), `department` (string),
  `strengths` (string array), `team_dimensions` (string →
  finite number), all four required; a sent `id` is
  dropped; the stored and served `id` is the membership
  name. GET answers `{ id, title, department, strengths,
  team_dimensions }`.
- Statuses are decision 3's, as amended; every verb needs
  `admin` (decision 4).
- No read substitutes anything for an absent profile;
  `{ present: false }` means only "the read carried no
  profile for this seat".
- Test code names the organization `organization`, never
  `org` (the lint misses a bare `org` in a string).

## Review Focus

1. **The profile's path already holds transition pairs.**
   `operationPair` stores each membership transition at
   `/invitations/<organization>:<identity>/`, named for its
   state. A profile read, the roster join, and the fence
   must name `'profile'` exactly: a seat with transitions
   and no profile carries no `profile` key, and a profile
   DELETE hides no transition pair. Pinned in Tasks 5, 6.
2. **A removed then reinstated member** keeps the profile
   (decision 8); an organization admin's `?state=removed`
   view carries it. Pinned in Task 6.
3. **Write, remove, write again.** After a DELETE, PUT
   `If-None-Match: *` is 201 and readable; an `If-Match`
   naming the pre-DELETE head is 412 on both backends; the
   roster carries no key between. Pinned in Tasks 3, 5, 6.
4. **Two saves in a row on the Members page** for a seat
   that had none: the first creates, the page re-reads,
   the second replaces with the new head's `If-Match`,
   never a second create. Pinned in Task 8.
5. **The same identity at two organizations.** A token for
   one organization naming the other's membership is 403.
   Pinned in Task 3.

---

## Dependency graph

Writing tasks run one at a time (one worker per worktree;
`./bin/test` refuses a dirty tree). Tasks in one wave
share no file and no pin, so a blocked one holds none of
the others; a review of a committed range
(`git diff A..B`) runs while the next task is written.

| Task | Implementer | Reviewer | Depends on | Blocks |
|---|---|---|---|---|
| 1 Retire the dead human-member document code | coder | coder | — | 2 |
| 2 Rename to the profile's names | coder | coder | 1 | 3 |
| 3 The profile document | architect | planner | 2 | 4, 5, 6, 7, 9 |
| 4 Seed a profile per human seat | planner | planner | 3 | 6, 7, 9, 10 |
| 5 Hide a removed profile from `fa_api` | planner | planner | 3 | 11 |
| 9 The statement creates the profile | planner | planner | 3, 4 | 6, 8, 10 |
| 6 The roster and search read profiles | planner | planner | 3, 4, 9 | 8, 10 |
| 7 Layer 2: an edit at one organization (red) | planner | planner | 3, 4 | 8 |
| 8 The client and Members page use the profile | planner | planner | 6, 7, 9 | 10 |
| 10 The identity becomes `{ kind }`; TODO close | planner | planner | 4, 6, 8, 9 | 11 |
| 11 The documents | coder | coder | 5, 10 | 12 |
| 12 Whole-branch review | — | architect | 11 | landing |

Write order: 1, 2, 3, 4, 5, 9, 6, 7, 8, 10, 11, 12.

```
A:  1 → 2         serial: same files
B:  3             the shared interface
C:  4             seed, documentation recipes
D:  5   9         fence | statement
E:  6   7         roster and search (needs 9) | browser
F:  8             client and page (needs 6, 7, 9)
G:  10            identity { kind }; TODO
H:  11            documents
I:  12 → squash → gates
```

Task 9 precedes 6 because the query tests seat humans
through the statement, and the search reads only what the
statement makes a profile. Task 9 keeps the identity's four
keys so the client, which reads `identities/:id` until
Task 8, stays green; Task 10 strips them. If Task 5 blocks
(Docker), all but 11 proceed. If Task 7 blocks (Chrome),
8 proceeds on its memory tests and 7 is reported.

Agent types: `architect` (Fable, extra-high) for Task 3,
the interface every later task builds on, and for the
whole-branch review; `planner` (Opus, high) for integration
across several files and for task reviews; `coder`
(Sonnet, medium) for deletion, renames, and documents whose
content this plan holds, and for re-reviews of small fix
diffs.

## File structure

| File | Responsibility | Task |
|---|---|---|
| `api/validators.ts` | the profile validator; identity `{ kind }`; statement body | 1, 2, 3, 9, 10 |
| `api/routes.ts` | the route; per-verb write spec; `identityDocumentBodyOf` | 1, 3, 10 |
| `api/membership-profile.ts` (new) | select, PUT, DELETE handlers; refusals | 3 |
| `api/message-pair.ts` | `PROFILE_DOCUMENT_NAME`; the stored path | 3 |
| `api/authorization.ts` | the admin-only carve-out | 3 |
| `api/mock-data.ts`, `api/mock-data/*.ts` | seeded profiles; identities `{ kind }` | 3, 4, 10 |
| `web-app/app/api-documentation-*.ts`, `web-app/api-documentation/` | recipes, answers, samples | 4, 6, 9, 10 |
| `api/schema-postgres.ts`, `api/backend-buffer-tx.ts`, `web-app/app/schema-svg.ts`, `SCHEMA.svg` | the fence, its mirror, its caption | 5 |
| `api/invitations-domain.ts` | the roster join; `memberGeneses` | 6, 9, 10 |
| `api/member-names.ts`, `api/organization-search.ts`, `api/membership-search.ts` | the join's callers; search | 6 |
| `shared/types.ts` | profile types; `MembershipReadEntity.profile`; identity type | 2, 3, 6, 10 |
| `client/members.ts`, `client/members-union.ts` | profile read and save; statement body | 8, 9 |
| `web-app/members/index.ts`, `web-app/members/detail.ts` | the Members page | 8 |
| `tests/browser/membership-profile.test.ts` (new) | Layer 2 | 7 |
| `TODO.md` | close; new entry; stale passages | 4, 5, 8, 10 |
| `API.md`, `ARCHITECTURE.md`, `SCHEMA.md`, `TEST-PLAN.md` | documents | 4, 5, 11 |

---

### Task 1: Retire the dead human-member document code

Implementer: coder (deletion this plan names). Reviewer:
coder. Commandments: III Uniformity (after Task 2 these
would twin the profile's validator under another name),
VIII Simplicity. Abominations: Unbidden Helper Code,
Test Weakening (the deleted tests pin only the deleted
functions).

`human-members/:id` is retired (404,
`tests/api-human-members.test.ts:90`); nothing routes to
`postHumanMemberDocumentOp` (`api/routes.ts:2643-2668`) or
`validateHumanMemberDocumentBody`,
`HumanMemberDocumentBody`, `HUMAN_MEMBER_DOCUMENT_BODY_KEYS`
(`api/validators.ts:772-~830`).

**Files:**
- `api/routes.ts`: delete the function and its header
  comment, and the `HumanMemberEntity` import (`:26`),
  whose last use is inside it.
- `api/validators.ts`: delete the three names and their
  comment block.
- `tests/api-member-documents.test.ts`: delete the tests at
  `:244-301` and 'postHumanMemberDocumentOp writes exactly
  the pair and…' (`:373+`), the imports they orphan
  (`validateHumanMemberDocumentBody` `:22`,
  `validateHumanMemberEntity` `:23`,
  `postHumanMemberDocumentOp` `:28`), and the stale
  comment at `:51-53`. `humanMemberFields` stays: 'a PUT
  to retired human-members/:id is 404' uses it (`:487`).

- [ ] **Step 1:** Delete. `grep -rn "postHumanMemberDocumentOp\|validateHumanMemberDocumentBody\|HumanMemberDocumentBody\|HUMAN_MEMBER_DOCUMENT_BODY_KEYS" --include=*.ts .`
  — no hit.
- [ ] **Step 2: Run** the edit loop on
  `tests/api-member-documents.test.ts` and
  `deno check --frozen api client shared server tests web-app`
  — PASS.
- [ ] **Step 3: Commit** `Delete the retired human-member
  document code`.

### Task 2: Rename to the profile's names

Implementer: coder. Reviewer: coder. Commandment: III
Uniformity. Abomination: Foreign Tongues. A rename commit
changes no behavior.

| From | To |
|---|---|
| `HumanMemberEntity` | `MembershipProfileEntity` |
| `validateHumanMemberEntity` | `validateMembershipProfileEntity` |
| `HUMAN_MEMBER_BODY_KEYS` | `MEMBERSHIP_PROFILE_KEYS` |
| `HumanProfile` | `MembershipProfile` |

Word-bounded, in code, comments, and test titles under
`api/`, `client/`, `shared/`, `web-app/`, `tests/`. The
only string literals that change are test titles naming a
renamed identifier; the `assertOnlyKeys` label
`'HumanMemberEntity'` and the messages that quote it stay
(Task 3 changes them).

- [ ] **Step 1:** Rename. `grep -rn "\bHumanMemberEntity\b\|\bHumanProfile\b\|HUMAN_MEMBER_BODY_KEYS" api client shared web-app tests`
  — only the label and the messages quoting it.
- [ ] **Step 2: Run** `deno check --frozen api client shared server tests web-app`
  — PASS.
- [ ] **Step 3: Commit** `Name the profile types for the
  membership`.

### Task 3: The profile document

Implementer: architect (route, storage, gate, and handler
shapes every later task consumes). Reviewer: planner.
Commandments: II Security, VII Idempotency, I Reliability,
IV Logic (status order), III Uniformity. Abominations:
Internal Defense (the policy decides the role; the
validator runs once, at the gate), Premature
Generalization (a second literal-named branch beside PII's,
duplicated without shame), Entangled Nouns (no profile key
on the membership body), Default Values.

**Files:**
- Create `api/membership-profile.ts`.
- `api/message-pair.ts:255-297`: constants, path,
  `storedPathAndNameOf` branch, its comment ("the one
  route" becomes two); `MESSAGE_PAIR_WIRED_ROUTE_PATTERNS`
  (`:1824-1876`) gains the pattern beside PII (`:1854`).
- `api/routes.ts`: the route after the membership item
  (`:5354`); the per-verb `WRITE_RESPONSE_SPECS` entry;
  `export type DeleteHandler` (`:673`); correct the comment
  at `:2904-2909` (a pattern may carry a conditional per
  verb).
- `api/authorization.ts:196-220`: the carve-out (decision
  4).
- `api/validators.ts`: label `'MembershipProfileEntity'`.
- `api/api.ts:209-218`: correct the comment (per-verb
  entries are no longer two).
- `shared/types.ts`: `MembershipProfileEntity.id` is
  `string`, the membership name; its comment.
- `api/mock-data/members.ts`: `SeedHumanMember` takes its
  own `id: MemberId` instead of deriving it from
  `MembershipProfileEntity`.
- `tests/write-response-spec-shape.test.ts`: a
  `DUMMY_BODIES` entry (`:42-150`).
- `tests/api-documentation-tier.test.ts:36-45`: the count
  becomes `{ member: 98, admin: 34, none: 3 }` (GET, PUT,
  DELETE at `admin`; confirm by running).
- `tests/validators.test.ts` and any test quoting
  `for HumanMemberEntity`: `for MembershipProfileEntity`.
- Create `tests/api-membership-profile.test.ts`.

**Interfaces:**
- Consumes: Task 2's names; `MEMBERSHIPS_PATH`,
  `membershipOfHead` (`api/memberships.ts:29`, `:97-101`);
  `deriveIdentityKindsOf` (`api/derive-identity-spine.ts:499`,
  which re-enters a caller's transaction, as
  `seatedIdentityKinds` uses it,
  `api/invitations-domain.ts:538-545`); `parsedMembershipName`
  (`shared/membership-name.ts`); `runWrite`, `attemptFor`,
  `wholeHeadSelection`, `EntityNotFoundError`, `ApiError`,
  `HTTP_CONFLICT`.
- Produces:

```ts
// api/message-pair.ts
export const PROFILE_DOCUMENT_NAME = 'profile';
export const PROFILE_ROUTE_PATTERN =
    'organizations/:id/invitations/:membership-id/profile';
export function membershipProfilePathOf(
    membershipName: string,
): string; // canonicalPath(undefined, '/invitations/' + name + '/')

// api/routes.ts
export type DeleteHandler = /* unchanged shape */;

// shared/types.ts
export interface MembershipProfileEntity {
    id: string; // the membership name
    title: string;
    department: string;
    strengths: string[];
    team_dimensions: Record<string, number>;
}

// api/validators.ts
export function validateMembershipProfileEntity(
    body: Record<string, unknown>,
): Omit<MembershipProfileEntity, 'id'>;

// api/membership-profile.ts
export const MEMBERSHIP_PROFILE_TABLE = 'membership_profile';
export const SERVICE_SEAT_PROFILE_REFUSAL =
    'a profile is for a human seat; an AI or a service'
    + ' member has its own document';
export function unacceptedProfileRefusal(
    state: InvitationState,
): string; // 'a profile is written for an accepted'
           // + ' membership; this one is ' + state
export const selectMembershipProfile: SelectHandler;
export const putMembershipProfile: PutHandler;
export const deleteMembershipProfile: DeleteHandler;
```

Design:

- **Storage.** For `PROFILE_ROUTE_PATTERN`,
  `storedPathAndNameOf` answers path
  `membershipProfilePathOf(pathSegments[3])`, name
  `PROFILE_DOCUMENT_NAME`. PII's formula
  (`pathSegments.slice(0, -1)`) would keep
  `organizations/<id>/` and is wrong here.
- **Write spec.** Per-verb, as `RECORD_TYPE_DETAIL_PATTERN`
  (`:3029-3049`): `put: { conditional: 'required',
  successBody: (params, body) => ({ id: param(params, 1),
  ...validateMembershipProfileEntity(withoutId(body ??
  {})) }) }`, `delete: { conditional: 'optional' }`.
- **Gate.** `isPermitted` skips `MEMBER_VERBS`'s
  `/organizations/:id` row for a five-segment path whose
  `[2]` is `invitations` and `[4]` is `profile`, beside
  the three-segment `invitations` skip. Name `profile`
  only: the item's `versions/` stays member-readable.
- **GET.** `getHeadPair(membershipProfilePathOf(name),
  PROFILE_DOCUMENT_NAME)`; `null` →
  `EntityNotFoundError(MEMBERSHIP_PROFILE_TABLE, name)`;
  otherwise `wholeHeadSelection(head, 'stateless',
  MEMBERSHIP_PROFILE_TABLE, name)`.
- **PUT.** In one `readTransaction`: the membership head
  (`view.messagePairs.getHeadPair(MEMBERSHIPS_PATH,
  name)`) and `deriveIdentityKindsOf(view, new
  Set([identityId]))`. After it: no head → 404
  (`EntityNotFoundError('invitations', name)`); state not
  `accepted` → 409 `unacceptedProfileRefusal(state)`; kind
  `service` → 409 `SERVICE_SEAT_PROFILE_REFUSAL`; then
  `runWrite(db, attemptFor([messagePair]),
  [messagePair])`. No roster lock (decision 6).
- **DELETE.** `runWrite` on the formed pair, as PII's
  route does (`api/routes.ts:3881-3909`).

- [ ] **Step 1: Write the failing tests** in
  `tests/api-membership-profile.test.ts`. Each test builds
  its own memory db: Stark `AjdvjuECVZEgZoFajaIEkg` and
  Wayne `BBjWJsjYIDkTRKIIPrzWRw`; Tony
  `XXZruirZyAOoRpNxaDnpSA` seated `admin` at both
  (`seedSeat`, `tests/root-admin-fixture.ts:120-162`); a
  person seated `member` at Stark; an AI seat at Stark
  through `POST organizations/:id/memberships/` with
  `kind: 'ai'` (`tests/api-memberships.test.ts:729`).
  Tokens `organizationToken(TONY, STARK)`,
  `organizationToken(MEMBER, STARK)`; requests through
  `apiRequest`. `profilePath(organization, id)` =
  `/organizations/${organization}/invitations/${organization}:${id}/profile`.
  `B = { title: 'Chief Executive Officer', department:
  'Product', strengths: ['Strategic Planning'],
  team_dimensions: { drive: 80 } }`. 403 bodies:
  `ROLE` = `forbidden: <METHOD> <path> requires a role
  this principal lacks`; `HALF` = `forbidden:
  invitations/<name> belongs to a different organization`;
  `PATH` = `forbidden: path organization does not match
  the token organization`.

| test | request | expect |
|---|---|---|
| creates | PUT `B`, `If-None-Match: *` | 201; GET 200 `{ id: 'AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA', ...B }` |
| replaces | PUT `{...B, title: 'Contractor'}`, `If-Match` of the 201 | 200; GET title `'Contractor'` |
| bare | PUT `B`, no conditional | 428 |
| stale | PUT with the first etag after a replace | 412; GET unchanged |
| never-written If-Match | PUT on a seat with none, `If-Match` naming any pair | 412 |
| create over live | second PUT `If-None-Match: *` | 412 |
| missing key | PUT without `team_dimensions` | 400 `missing required key "team_dimensions" for MembershipProfileEntity` |
| service seat | PUT on the AI seat, `If-None-Match: *` | 409 `SERVICE_SEAT_PROFILE_REFUSAL` |
| not accepted | PUT on a seat landed `pending`, `declined`, `revoked`, `removed` (`landMembership`, `tests/membership-fixtures.ts:32`) | 409 `unacceptedProfileRefusal(state)`, one case each |
| never-written seat | PUT on an unseated id, `If-None-Match: *` | 404 |
| member 403 | the member's GET, PUT, DELETE, QUERY on its own seat's profile and on Tony's | 403 `ROLE`, each |
| versions stay | the member's GET of its own seat's `…/invitations/<name>/versions/` | 200, as before |
| foreign half | Stark admin token, path Stark, name `BBjWJsjYIDkTRKIIPrzWRw:XXZ…` | 403 `HALF`, every verb |
| foreign path | Stark admin token, `profilePath(WAYNE, TONY)` | 403 `PATH`, every verb |
| GET never written | GET the member's profile | 404 |
| DELETE | DELETE, no conditional | 204; GET 410 `Gone: membership_profile/<name>` |
| DELETE stale | after a replace, DELETE `If-Match` of the first etag | 412; GET 200 |
| write again | after DELETE, PUT `If-None-Match: *` | 201; GET the new body |
| oracle | PUT `B` at Stark, `{...B, title: 'Contractor'}` at Wayne, each under its own token; replace Stark's | Wayne's GET `'Contractor'`; Stark's the new title |
| outlives the seat | write; PUT the membership `removed` | GET 200 same body; DELETE 204; GET 410 |
| outlives the PII | write; DELETE `identities/<MEMBER>/pii` | GET 200 same body |
| stored where | write; the owner's pairs (`tests/fixtures/owner-pairs.ts`) | one PUT at `/invitations/AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA/`, name `profile` |

- [ ] **Step 2: Run** the edit loop on the new file — FAIL.
- [ ] **Step 3: Implement** the Interfaces and Design; the
  named pin and label flips.
- [ ] **Step 4: Run** the edit loop on the new file,
  `tests/write-response-spec-shape.test.ts`,
  `tests/pair-write-coverage.test.ts`,
  `tests/validators.test.ts`, `tests/api-memberships.test.ts`
  — PASS.
- [ ] **Step 5: Commit** `Add the membership profile
  document`; then `./bin/test`. Expected red until Task 4:
  the `tests/api-documentation-*.test.ts` files that run
  the story (the profile's endpoints have no sample, a gap
  at `api-documentation-story.ts:605-612`), among them
  'each tier agrees with who gets past authorization'
  (`tests/api-documentation-tier.test.ts:134`). Report
  every red; any other is Task 3's.

### Task 4: Seed a profile per human seat

Implementer: planner (two seed passes, pins, the
documentation). Reviewer: planner. Commandments: I
Reliability, IV Logic. Abominations: Default Values (no
profile the spec gives none), Magical Values (name the two
titles), Test Weakening.

**Files:**
- `api/mock-data/seed-message-pairs.ts`: pass 1 forms a
  profile per organization in the member loop (`:1317`),
  key `seedMessagePairKey(PROFILE_ROUTE_PATTERN, member.id
  + '-' + n)`, body `{ title, department, strengths,
  team_dimensions }`; `formBootstrapMessagePair`
  (`:2474-2590`) forms the bootstrap's.
- `api/mock-data.ts`: pass 2 lands each through
  `putMembershipProfile` in the wave at `:737` (after the
  wave that lands memberships and identities: the handler
  reads both); `postBootstrapIn` (`:1311-1371`) takes the
  pair and lands it after its `Promise.all`.
- `api/mock-data/members.ts`: the organization admin's two
  titles.
- `tests/mock-data-pairs.test.ts`: `:174` count; `:173`
  comment ("Bootstrap absolute is 9"); `:1048-1095`.
- `tests/mock-data-unaffiliated-identity.test.ts`.
- `web-app/app/api-documentation-story.ts` `WRITE_RECIPES`
  (`:2147+`): `PUT` → `seededDocumentPut`, `DELETE` →
  `seededDocumentDelete`, for `PROFILE_ROUTE_PATTERN`.
- `web-app/app/api-documentation-answers.ts`: `conflictOf`
  (`:685-706`) lists 409 for the PUT; `notFoundOf`
  (`:572-622`) lists 404 for the PUT and for the GET,
  which `isIdentityFacetRead` (`:606-612`) does not cover.
- Regenerate `web-app/api-documentation/`
  (`./bin/generate-api-documentation`).
- `API.md:699`, `TODO.md:2803`: the counts.

**Interfaces:** Consumes Task 3's constants and
`putMembershipProfile`. Produces: every accepted human seat
of the mock seed holds a profile (12: ten members, Tony at
two); bootstrap one; `STORY_MEMBERSHIP`
(`api-documentation-story.ts:184`) has one.

Values (decision 13): each profile takes its identity's
four values (`api/mock-data/members.ts:253-310`), except
`XXZruirZyAOoRpNxaDnpSA`'s title: `'Chief Executive
Officer'` at Stark, `'Contractor'` at Wayne. The bootstrap
keeps `'Admin'`. Riley `_CgIO8a_dKa_WNNUSWlA2A` and the AI
seats get none. Identity bodies keep their keys until
Task 10.

- [ ] **Step 1: Write the failing tests** in
  `tests/mock-data-pairs.test.ts`:
  `EXPECTED_MESSAGE_PAIR_COUNT = 2565`; bootstrap
  `requests.length === 9` and one `profile` pair at
  `/invitations/AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA/`
  with title `'Admin'`; 'every accepted human seat has one
  profile' (12, and none at any other seat's path); "the
  organization admin's two profiles differ" (`'Chief
  Executive Officer'`, `'Contractor'`). In
  `tests/mock-data-unaffiliated-identity.test.ts`: no
  `profile` pair names Riley.
- [ ] **Step 2: Run** the edit loop on both — FAIL.
- [ ] **Step 3: Implement**; regenerate the documentation.
- [ ] **Step 4: Run** the edit loop on both,
  `tests/api-documentation-answers.test.ts`, and
  `tests/api-documentation-tier.test.ts` — PASS.
- [ ] **Step 5: Commit** `Seed a profile for each human
  seat`, then `Document the membership profile route`;
  then `./bin/test` and `./bin/test api-docs` — PASS.

### Task 5: Hide a removed profile from `fa_api`

Implementer: planner (DDL, mirror, both backends, caption).
Reviewer: planner. Commandments: II Security (assessment
scores), VI Immutability (the policy hides; nothing
deletes), I Reliability. Abominations: Premature
Generalization (two named cases, no table of hidden
names), Test Weakening.

**Commit A, rename only** (`Name the deletes view for
erasure`): `fa_pii_deletes` → `fa_erasure_deletes`,
`isHiddenPii` → `isErased`, in `api/schema-postgres.ts:361-436`,
`api/backend-buffer-tx.ts:79-103` and callers,
`tests/pg-fence.test.ts` (`:1593`, `:1597-1707`, `:1604`),
`tests/schema-svg-visibility.test.ts:285-286`,
`SCHEMA.md:205`, `:224`, `ARCHITECTURE.md:367`,
`TODO.md:92`. Exempt: `measurements/probes/succession/p5.sql:15-23`,
a frozen probe of its own schema.

**Commit B, red tests** (`Pin a removed profile's
erasure`):
- `tests/ledger-fence-memory.test.ts`, beside the pii
  group (`:212-484`), with `appendPair`: 'a profile history
  shows the latest DELETE and later PUTs' (PUT, PUT,
  DELETE, PUT reads `DELETE, PUT`); 'an If-Match naming a
  removed profile is 412 and lands nothing'; 'a profile
  DELETE hides no transition pair at its path' (`accepted`
  and `removed` PUTs at that path stay); 'a profile pair
  outside /invitations/ outlives its DELETE'; 'another name
  under /invitations/ outlives a profile DELETE'.
- `tests/pg-fence.test.ts`, a `profile:` group twin of
  `pii:` (`:1783-2090`, fixture `withPiiFence`, which seats
  Tony at Stark), through `handleRequest` as `fa_api`:
  'profile: api sees the DELETE and the PUT after it'
  (owner `PUT,PUT,DELETE,PUT`); 'profile: an If-Match
  naming a hidden profile answers 412'; 'profile: a
  transition pair at its path stays'; 'profile: the head
  read walks the document index' (twin of `:1965-2018`,
  `/Index Scan Backward using fa_message_pairs_document/`);
  flip 'oracle: the policy reads its view' to keys
  `[['path', 'name', 'response_at']]`.
- Run the memory file: the first two new cases FAIL; the
  three guard cases pass before and after Commit C.
  Commit, then `./bin/test postgres` — report the reds.
  Expected red until Commit C: the `profile:` cases that
  assert hiding (the guards pass), and the flipped
  'oracle: the policy reads its view', which sits outside
  the group. Report each red by name.

**Commit C, the case** (`Hide a removed profile from the
api login`):

```sql
CREATE OR REPLACE VIEW fa_erasure_deletes AS
SELECT path, name, response_at
FROM fa_message_pairs
WHERE method = 'DELETE'
  AND ((name = 'pii' AND left(path, 12) = '/identities/')
    OR (name = 'profile' AND left(path, 13) = '/invitations/'));

CREATE POLICY fa_api_select ON fa_message_pairs
    FOR SELECT TO fa_api
    USING (NOT (
        ((name = 'pii' AND left(path, 12) = '/identities/')
          OR (name = 'profile'
              AND left(path, 13) = '/invitations/'))
        AND EXISTS (
            SELECT 1 FROM fa_erasure_deletes d
            WHERE d.path = fa_message_pairs.path
              AND d.name = fa_message_pairs.name
              AND d.response_at > fa_message_pairs.response_at
        )
    ));
```

`isErased(row, rows)`: the row is `pii` under
`/identities/` or `profile` under `/invitations/`, and a
DELETE with its path and name has a later `response_at`.
Caption (`web-app/app/schema-svg.ts:541-545`):
`'hides a pii or profile pair older than its DELETE'`;
regenerate `SCHEMA.svg` (`./bin/generate-schema-svg`).
`SCHEMA.md:219-252`: the view's columns, both cases, the
mirror. `TODO.md:113-115`: "never holds removed PII or a
removed profile".

- [ ] **Step 1:** Commit A; the edit loop on
  `tests/ledger-fence-memory.test.ts`,
  `tests/schema-svg-visibility.test.ts` — PASS.
- [ ] **Step 2:** Commit B as above.
- [ ] **Step 3:** Commit C; the edit loop on the memory
  file, `tests/schema-svg-visibility.test.ts`,
  `tests/schema-postgres.test.ts` — PASS; then
  `./bin/test`, `./bin/test schema`, `./bin/test postgres`
  — PASS.

### Task 9: The statement creates the profile

Implementer: planner. Reviewer: planner. Commandments: X
Atomicity (one statement), I Reliability, III Uniformity.
Abominations: Entangled Nouns, Default Values.

**Files:**
- `api/validators.ts`: `MEMBERSHIP_CREATE_HUMAN_KEYS`
  (`:1874-1876`) → `['id', 'kind', 'membership',
  'profile', 'pii']`; the human `MembershipCreate` variant
  (`:1891-1903`) `profile: Omit<MembershipProfileEntity,
  'id'>`; the human tail of `validateMembershipCreateBody`
  (`:2024-2081`) validates `profile` with
  `validateMembershipProfileEntity`.
- `api/invitations-domain.ts`: `memberGeneses`
  (`:908-945`) takes the membership name; the human branch
  lands the identity `{ id, kind: 'person', ...profile }`
  (the four keys stay until Task 10, as Task 4's seed
  keeps them), the PII, and `{ method: 'PUT', path:
  membershipProfilePathOf(name), name:
  PROFILE_DOCUMENT_NAME, state: { id: name, ...profile },
  condition: genesis }`.
- `client/members.ts:278-305`: `postHumanMemberCreation`
  sends `profile:`.
- `web-app/app/api-documentation-story.ts:1730-1745`
  (`humanMembershipBody`); regenerate the documentation.
- Bodies `identity:` → `profile:`:
  `tests/api-memberships-query.test.ts:98-118` (`human()`),
  `tests/api-organization-query.test.ts:122-140`
  (`humanAtId()`), `tests/api-organization-memberships.test.ts:286`,
  `:374`, `tests/store-acceptance.ts:813`, `:854`,
  `tests/api-human-members.test.ts:53-58`,
  `tests/adapters-members.test.ts:137-142`.

- [ ] **Step 1: Write the failing tests** in
  `tests/api-organization-memberships.test.ts`: 'a human
  statement lands the membership, the identity, the PII,
  and the profile' — POST `{ id, kind: 'human',
  membership: { type: 'member', at }, profile: { title:
  'QA Lead', department: 'Operations', strengths: [],
  team_dimensions: {} }, pii: { … } }` → 201;
  `GET …/invitations/<organization>:<id>/profile` →
  `{ id: '<organization>:<id>', title: 'QA Lead',
  department: 'Operations', strengths: [],
  team_dimensions: {} }`; the owner's pairs hold the four
  documents at one `response_at`. 'the statement refuses an
  identity body' — `identity:` for `profile:` → 400. 'a
  resend is 409' (`:339-352`) stays.
- [ ] **Step 2: Run** the edit loop — FAIL.
- [ ] **Step 3: Implement**; flip the named bodies;
  regenerate the documentation.
- [ ] **Step 4: Run** the edit loop on every named test
  file — PASS.
- [ ] **Step 5: Commit** `Create the profile in the
  memberships statement`; then `./bin/test`,
  `./bin/test api-docs`, and `./bin/test postgres`
  (`tests/store-acceptance.ts` runs there through
  `tests/pg-acceptance.test.ts`) — PASS, or report Docker
  or 5432 unavailable.

### Task 6: The roster and search read profiles

Implementer: planner (four readers, one transaction, the
search, two oracles). Reviewer: planner. Commandments: II
Security (the join is the organization admin's), I
Reliability (one transaction), III Uniformity.
Abominations: the Cache (join per read), Internal Defense
(no `identity_kind` check on the join), Default Values
(no key for a seat with none), Test Weakening.

**Files:**
- `api/invitations-domain.ts`: `identityKindJoin`
  (`:499-530`), `selectOrganizationMemberships`
  (`:575-601`), `getOrganizationInvitations` (`:560-571`),
  `getInvitationOnOrganizationNest` (`:604-637`).
- `api/member-names.ts:31-38`, `api/organization-search.ts:64-69`.
- `api/membership-search.ts`: `membershipSearchFields`
  reads `body.profile`; delete `seatedProfilesOf`
  (`:164-203`), `MembershipSearchJoins.profiles`, and the
  imports they orphan (`IdentityProfileFields` `:5`,
  `validateIdentityEntity` `:17`);
  `membershipSearchJoinsOf(db, organization)` drops
  `roles`, and its callers (`:59-61`,
  `api/organization-search.ts:69`) pass two arguments.
- `shared/types.ts`: `MembershipReadEntity.profile?`.
- `tests/http-fixtures.ts:392-430`: `membershipJoinReader`
  takes a `ProfileJoin`; its six callers pass `'joined'`
  (`tests/head-reads-collections.test.ts:850`, `:877`;
  `tests/api-memberships.test.ts:1222`, `:1239`;
  `tests/drift-roster.test.ts:208`, `:242`).
- `tests/drift-roster.test.ts:122-142`: `withIdentityKind`
  joins each seat's profile head (the admin reads at
  `:210-213`, `:244-247` now carry it).
- Regenerate `web-app/api-documentation/` (admin samples
  carry `profile`).

**Interfaces:** Consumes Task 3's constants and validator.
Produces:

```ts
// shared/types.ts
export type MembershipReadEntity = MembershipEntity & {
    identity_kind: IdentityKind;
    invitee_name?: string;
    invitee_email?: string;
    profile?: Omit<MembershipProfileEntity, 'id'>;
};

// api/invitations-domain.ts
export type ProfileJoin = 'joined' | 'omitted';
export function profileJoinFor(
    roles: readonly string[],
): ProfileJoin; // 'joined' iff roles includes 'admin'
export async function selectOrganizationMemberships(
    db: DbAdapter,
    organization: Id,
    query: ViewQuery,
    profileJoin: ProfileJoin,
): Promise<HeadSelection>;
```

`identityKindJoin` takes `profiles: ReadonlyMap<string,
Omit<MembershipProfileEntity, 'id'>>` keyed by membership
name and sets `extra.profile` when the seat has one. With
`'joined'`, each reader reads
`getHeadPair(membershipProfilePathOf(name),
PROFILE_DOCUMENT_NAME)` per seat in the same
`readTransaction` as seats, kinds, and PII; a `null` or
DELETE head is none; decode and validate after the
transaction. With `'omitted'` no profile read runs.
`getOrganizationInvitations`, the single-seat read, and
the organization QUERY's people part pass
`profileJoinFor(roles)`; `memberNamesOf` passes
`'omitted'`. Never read the profile's path with a
collection head read (its transition pairs would read as
heads).

- [ ] **Step 1: Write the failing tests** in a new
  `tests/api-membership-profile-roster.test.ts` (world as
  Task 3's, profiles written through the route):

| test | read | expect |
|---|---|---|
| admin roster | admin GET `memberships/` | Tony's part `profile` deep-equals the PUT's four keys (no `id`); the member's seat (none) has no `profile` key |
| member reads | member GET `memberships/`, GET `invitations/<Tony's name>`, `QUERY organizations/<id>` `{ q: 'Chief' }` | no part has `profile` |
| admin single seat | admin GET `invitations/<Tony's name>` | carries `profile` |
| admin QUERY | admin `QUERY organizations/<id>` `{ q: <Tony's name> }` | Tony's people part carries `profile` |
| removed seat | write the member's; PUT its seat `removed`; admin GET `memberships/?state=removed` | carries the profile |
| reinstated | return the seat to `accepted` by the transitions `api/memberships.ts:133-248` allow; admin GET `memberships/` | the same profile |
| deleted profile | DELETE it; admin GET `memberships/` | no `profile` on that seat |
| transitions only | a seat with `accepted`/`removed` transition pairs, no profile | no `profile` |
| count | admin GET `memberships/` before and after three profiles | the same number of parts |
| search reads the profile | seat through the statement with title `'Old Title'`; PUT the profile `If-Match` with `'New Title'` (the identity keeps `'Old Title'` until Task 10); admin `QUERY memberships/` | `'New Title'` matches the seat; `'Old Title'` matches nothing |

  `tests/invitation-pii-read-transaction.test.ts`: proxy
  `getHeadPair` for `PROFILE_DOCUMENT_NAME`; its reads
  happen inside the seat transaction (`assertOutside`
  pattern, `:150-168`). Flip
  `tests/api-memberships-query.test.ts:319-332` to 'an
  admin matches a removed member's profile title'
  (Planner's call 5): the title assertion (`:323-327`)
  becomes `[w.zebulon.name]`; the `'zebulon'` name
  assertion (`:328-331`) stays; add that `w.reader.token`'s
  QUERY of `REMOVED` for `'lighthouse keeper'` answers 204;
  rewrite the comment at `:316-318`.
- [ ] **Step 2: Run** the edit loop on the new and the two
  changed files — FAIL.
- [ ] **Step 3: Implement**; the two oracles; regenerate
  the documentation.
- [ ] **Step 4: Run** the edit loop on those files,
  `tests/drift-roster.test.ts`,
  `tests/head-reads-collections.test.ts`,
  `tests/api-memberships.test.ts`,
  `tests/api-memberships-query.test.ts`,
  `tests/api-organization-query.test.ts`,
  `tests/api-organization-memberships.test.ts` — PASS.
- [ ] **Step 5: Commit** `Join each seat's profile for an
  organization admin`, then `Search the profile, not the
  identity`; then `./bin/test`, `./bin/test api-docs`, and
  `./bin/test postgres` (the join's reads on Postgres) —
  PASS, or report Docker or 5432 unavailable.

### Task 7: Layer 2: an edit at one organization (red)

Implementer: planner. Reviewer: planner. Commandments: I
Reliability, II Security. Abomination: Test Weakening.

**Files:** create `tests/browser/membership-profile.test.ts`
(model `tests/browser/member-strengths.test.ts`:
`withAdminPage`, `registryUrl`, `organizationToken`).

- [ ] **Step 1: Write** 'an edit at one organization
  leaves the other's profile': as the seeded organization
  admin at Stark, open `member-detail` for
  `XXZruirZyAOoRpNxaDnpSA`, edit, set the title to
  `'Chief Operating Officer'`, save, wait for `Member
  saved`; the page's title reads `'Chief Operating
  Officer'`; from the test process GET the origin's
  `/api/organizations/AjdvjuECVZEgZoFajaIEkg/invitations/AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA/profile`
  with `organizationToken(TONY, STARK)` → title `'Chief
  Operating Officer'`, and
  `/api/organizations/BBjWJsjYIDkTRKIIPrzWRw/invitations/BBjWJsjYIDkTRKIIPrzWRw:XXZruirZyAOoRpNxaDnpSA/profile`
  with `organizationToken(TONY, WAYNE)` → `'Contractor'`.
- [ ] **Step 2: Commit** `Pin an edit to one
  organization's profile`; then `./bin/test browser` —
  this test alone FAILS (the page saves `identities/:id`
  today). Report the failure line, or that Chrome is
  unavailable.

### Task 8: The client and Members page use the profile

Implementer: planner. Reviewer: planner. Commandments: IV
Logic (the save carries the read it was formed from), VII
Idempotency, III Uniformity. Abominations: Null and
Default Values (no planted `{ present: false }`, no
identity fallback), the Cache, Unbidden Helper Code (the
palette's QUERY item gains no title).

**Files:**
- `client/members.ts`: `buildHumanMemberMap` (`:115-134`),
  `getHumanMemberMap` (`:145-169`, keep `member.profile()`
  at `:161`), `getHumanMember` (`:194-228`),
  `putHumanMember` (`:249-276`); delete `profileOf`
  (`:91-104`), `getHumanMemberProfile` (`:232-243`), and
  the `IdentityEntity` import (`:5`) they orphan.
- `client/members-union.ts`: delete
  `fillHumanMemberProfile` (`:116-146`) and its import.
- `web-app/members/index.ts:146-148`, `:185-187`:
  `getMembers(ctx)` alone. `web-app/members/detail.ts`:
  `HumanState` (`:74-86`) keeps `profileLatch`;
  `loadMemberByEitherKind` (`:186-219`); `saveHumanMember`
  (`:564-632`) uses the held latch, no re-read.
- `tests/member-fixtures.ts`: `seedHumanMember`
  (`:197-224`) also lands the seat's profile document.
- `TODO.md:581-584` (the cited `client/members.ts` lines),
  `:990`, `:2636-2640` ("its two heads, the profile's and
  the PII's"): corrected in the save commit.
- `HumanMember.membership` stays
  `HttpMessage<MembershipEntity>`.

**Interfaces:** Consumes `MembershipReadEntity.profile`
(Task 6), the route (Task 3), `Latch`
(`client/request-context.ts:97-106`). Produces:

```ts
// client/members.ts
export type HeldMembershipProfile = {
    readonly profile: MembershipProfile;
    readonly latch: Latch; // [message] when read; 'creates'
};                         // on 404 or 410
export async function getMembershipProfile(
    ctx: RequestContext, identityId: Id,
): Promise<HeldMembershipProfile>; // other statuses throw
export type HumanMemberDetail = {
    readonly member: HumanMember;
    readonly profileLatch: Latch;
};
export async function getHumanMember(
    ctx: RequestContext, id: string,
): Promise<HumanMemberDetail | null>;
export async function putHumanMember(
    ctx: RequestContext,
    id: string,
    profile: {
        readonly latch: Latch;
        readonly body: Omit<MembershipProfileEntity, 'id'>;
    },
    pii?: { current: MemberPii;
        body: Omit<IdentityPiiEntity, 'id'> },
): Promise<void>;
export function buildHumanMemberMap(
    memberships: readonly HttpMessage<MembershipReadEntity>[],
): Map<MemberId, HumanMember>;
```

`buildHumanMemberMap` sets each profile from
`membership.body.profile`, `{ present: false }` when the
read carried no key. `getHumanMember` reads the seat as
today, then `getMembershipProfile` for an accepted human
seat; a 403 propagates (a plain member's detail stays
refused, decision 12). `putHumanMember` PUTs
`organizations/<organization>/invitations/<name>/profile`
with `profile.latch`, then the PII as today.

**Callers of `getHumanMember`** (each takes `.member`
where it used the member):
`tests/workbox-inbox.test.ts:696`,
`tests/adapters-admin.test.ts:310`,
`tests/adapters-ideas.test.ts:634`, `:661`,
`tests/adapters-members-union.test.ts:461`,
`tests/adapters-members.test.ts:195`, `:329`, `:350`
(`member.member.membership`), `:388`, `:466`;
`:470`, `:544-546`, `:657` compare with `null` and stay.

- [ ] **Step 1: Write the failing tests:**
  - `tests/adapters-members-union.test.ts`: replace the two
    `fillHumanMemberProfile` tests (`:371-410`; the
    function is gone) with 'getMembers carries each human
    seat's profile as the roster read it' (a seat seeded
    with `{ title: 'product_manager', department:
    'Product', … }` reads present with that title; a seat
    with none reads `present: false`).
  - `tests/adapters-members.test.ts`: 'getHumanMembers
    returns each seat's profile as read'; "an organization
    admin's palette features six members" (mock seed, Tony
    at Stark: `featuredHumanMembers(await
    getHumanMembers(ctx)).length === 6`); 'a member save
    latches the profile read it was formed from' (flip
    `:380-403`: the first write is `PUT …/profile` with the
    read's `If-Match`); 'a save where the seat had none
    creates with If-None-Match: *'; 'two saves in a row
    replace the created profile' (re-read between, second
    write `If-Match`, 200); 'getHumanMember reads a seat
    with no profile as absent'; "getHumanMember lets a
    member's 403 through". Flip `:223-248` to read the
    profile document. Delete `:278-321` (the
    `getHumanMemberProfile` verb is gone; the identity
    fence stays pinned at `tests/api-identity-fence.test.ts:514`
    and `tests/api-identities.test.ts:142`).
    `:439-458` builds `MembershipReadEntity` with
    `identity_kind: 'person'`.
  - `tests/adapters-invitations.test.ts:1520-1565`: save
    through `getHumanMember`'s latch.
  - `tests/members-detail-reduce.test.ts`: the human state
    keeps `profileLatch` through refresh and save.
- [ ] **Step 2: Run** the edit loop on those files — FAIL.
- [ ] **Step 3: Implement.** A create where the seat had
  none sends `team_dimensions: {}` (Planner's call 7).
- [ ] **Step 4: Run** the edit loop on those files, every
  caller file above, `tests/command-palette-search.test.ts`,
  `tests/presenter-member-detail.test.ts`,
  `tests/presenter-members.test.ts`,
  `tests/adapters-shared.test.ts` — PASS.
- [ ] **Step 5: Commit** `Read each member's profile from
  the roster`, then `Save the Members page edit to the
  profile` (with the TODO.md passages); then `./bin/test`
  and `./bin/test browser` — PASS, Task 7's test included.

### Task 10: The identity becomes `{ kind }`; TODO close

Implementer: planner. Reviewer: planner. Commandments: III
Uniformity, II Security, IV Logic. Abominations: Test
Weakening, Null and Default Values.

**Files:**
- `api/validators.ts:454-506`: `validateIdentityEntity` is
  `assertOnlyKeys(body, IDENTITY_BODY_KEYS,
  'IdentityEntity')` then the kind enum; delete
  `IDENTITY_PROFILE_KEYS` and the person branch; correct
  `:524-527`.
- `shared/types.ts`: delete `IdentityProfileFields`
  (`:471-479`); `IdentityEntityFields = { kind: 'service' }
  | { kind: 'person' }`.
- `api/routes.ts:1640-1660`: `identityDocumentBodyOf(kind)`
  loses `profile`; its comment says the body is `kind`
  alone.
- `api/invitations-domain.ts`: `memberGeneses`' identity is
  `{ id, kind: 'person' }`.
- `api/mock-data/seed-message-pairs.ts:1041-1070`:
  `identityDocumentBodyOf('person')` at `:1044`, `:1054`.
- Regenerate `web-app/api-documentation/`.
- `TODO.md` (Step 4).

Test dispositions (`grep -rln team_dimensions tests/`):

| File | Disposition |
|---|---|
| `tests/api-identities.test.ts` | delete `:49-66` (whole-or-none, retired); add the refusal test |
| `tests/api-identity-document.test.ts` | rewrite `:398-402`'s comment; delete `:431-447` (a partial profile, the retired covenant; the next test pins the 403); `:410-429` (`{ kind: 'service', title: 'Bot' }`, 403) untouched: it becomes the last pin that the fence answers before the validator on an invalid body; `:451-480` body `{ kind: 'person' }`, retitled 'an admin cannot write or read a membership-less identity'; rewrite `:493-537` to put `title: 'CEO'` on the profile document and assert the PII and the identity carry no `title` |
| `tests/api-actor-from-token.test.ts` | `:26-32` body `{ kind: 'person' }` |
| `tests/api-human-members.test.ts` | `:69-75` reads the title from the profile document; delete `:106-135` ('an admin cannot replace strengths on a membership-less identity'): with its body reduced it is the PUT half of `tests/api-identity-document.test.ts:451-480`, and its nothing-stored count is pinned by `tests/drift-roster.test.ts:795-820` |
| `tests/drift-roster.test.ts` | `:426-440`, `:685-698`, `:800-814` bodies `{ kind: 'person' }` |
| `tests/member-fixtures.ts` | `:204` `identityDocumentBodyOf('person')`; `humanDetail()` feeds only the profile document |
| `tests/adapters-members-union.test.ts` | `:285-294` `identityDocumentBodyOf('person')` |
| `tests/api-organization-memberships.test.ts` | Task 9's statement test also asserts `GET identities/<id>` → `{ id, kind: 'person' }` |
| `tests/api-membership-profile-roster.test.ts` | untouched: 'search reads the profile' still holds, its `'Old Title'` half included |
| `tests/mock-data-pairs.test.ts` | `:302` becomes `assertStrictEquals('title' in embedded.body, false)` |
| `tests/adapters-members.test.ts` | `:104-108` reads the title from the profile document, not `identities/ALICE` |
| `tests/adapters-invitations.test.ts`, `tests/api-member-documents.test.ts`, `tests/api-memberships-query.test.ts`, `tests/api-organization-query.test.ts`, `tests/store-acceptance.ts` | changed by Tasks 1, 8, 9; untouched here |
| `tests/command-palette-search.test.ts`, `tests/members-detail-reduce.test.ts`, `tests/presenter-member-detail.test.ts`, `tests/validators.test.ts` | client values and the profile validator; untouched |

- [ ] **Step 1: Write the failing tests:**
  `tests/api-identities.test.ts` 'an identity body naming
  a profile key is refused', one case per key: PUT
  `identities/<self>` `{ kind: 'person', title: 'x' }` →
  400 `unexpected key "title" for IdentityEntity`; likewise
  `department`, `strengths`, `team_dimensions`.
  `tests/mock-data-pairs.test.ts` 'no seeded identity
  carries a profile key'. The identity assertion in
  `tests/api-organization-memberships.test.ts`.
- [ ] **Step 2: Run** the edit loop on the three — FAIL.
- [ ] **Step 3: Implement**; apply the dispositions;
  regenerate the documentation.
- [ ] **Step 4: TODO.md.** Remove "The membership profile"
  (`:235-266`) and "Profile as its own document,
  `identities/:id/profile`, 404 = no profile — closes
  whole-or-none" (`:1875-1878`; its covenant is gone). In
  the first one's slot (after the `2 · II · C1` entry,
  before "Two processes"), add, each citation re-checked:

```
- **The invitee's read of who invites them** — a pending
  invitation shows the absence marker (`—`) where the
  inviting organization's name and the inviter's name
  belong (`buildInviteeRow`,
  `web-app/app/presenters/invitation-list.ts:59-79`;
  TEST-PLAN B27), because the identity-nest read
  `identities/:id/invitations/` serves the stored
  membership alone (`client/invitations.ts:36-47`), and
  the membership body names no inviter
  (`MembershipFields`, `shared/types.ts`). The invitee is
  no member of the organization, so neither its roster
  nor its documents answer them. Restoring
  `organization_name` and `invited_by_name` is a read
  scoped to the relationship: the invitee reads those two
  names for an organization whose pending invitation names
  them, and nothing more. Split from the membership
  profile (`docs/superpowers/specs/membership-profile-design.md`,
  Defers). Oracle: Riley Okafor's pending Stark invitation
  reads "Stark Industries" and its inviter's name; an
  identity with no invitation reads neither.
  Rank: 2 · V · C2
```

- [ ] **Step 5: Run** the edit loop on every file in the
  table — PASS.
- [ ] **Step 6: Commit** `Reduce the identity to its kind`
  (one commit: the item closes in the commit that lands
  its last behavior); then `./bin/test validate` — PASS.

### Task 11: The documents

Implementer: coder. Reviewer: coder. Commandments: V
Clarity, III Uniformity. Abomination: Obscurity.

- `API.md`: `## Conditional classes` (`:361-441`), the
  profile PUT under `required`, its DELETE under
  `optional`; `**Membership statement.**` (`:501-520`),
  four documents, body `profile:`; the organization-nest
  read (`:598-616`), `profile` joined for an organization
  admin; `## QUERY`'s memberships row (`:344`), drop "only
  on accepted seats"; a `**Membership profile.**`
  paragraph: route, verbs, statuses, admin only, decisions
  5, 6, 8.
- `ARCHITECTURE.md` `## Identity and memberships`
  (`:610-666`): the identity is `{ kind }`; the profile is
  the organization's, beside the membership, outliving the
  seat and the PII; admin only.
- `SCHEMA.md`: the profile's stored path and name beside
  PII's.
- `TEST-PLAN.md`: G11's pin (`:6094`), G19's 403 rows
  (`:6630`), G21's pin (`:6677`), G41 (`:7144-7148`, the
  save is `PUT …/invitations/:membership-id/profile`), the
  session-role note (`:6048-6053`), AA5's pin (`:871`),
  AA9 (`:968`), and a case beside G21: the edit at Stark
  leaves Wayne's profile, Pin
  `tests/browser/membership-profile.test.ts`.
- Stale comments: `api/routes.ts:500-503`, `:2593-2595`,
  `api/validators.ts:513-516` (they name
  `organizations/:id/members/:id` and
  `postMembershipDocumentOp`, which do not exist);
  `shared/types.ts:466-468`.

- [ ] **Step 1:** Edit each; re-check every cited line.
- [ ] **Step 2: Commit** `Document the membership
  profile`, then `Correct comments the profile made
  stale`; then `./bin/test lint` — PASS.

### Task 12: Whole-branch review

Reviewer: architect, given the spec, this plan, and
`git diff master...membership-profile`: every decision and
approved call against the code, the Review Focus, the
Global Constraints. Each fix is a `fixup!` of the task
commit it corrects, written by that task's implementer
type and re-reviewed by a coder on the fix diff.

---

## Gates and landing

1. **Squash.** `git rebase --autosquash master` folds each
   `fixup!` into its commit (rebase onto a moved master
   first). The branch then holds, above master: the three
   spec commits, `Plan the membership profile`, `Revise
   the plan to its review`, then the seventeen task
   commits in write order, each rename its own commit. Recent
   merges keep this shape: `2b31729b2` and `13baae05b`
   carry their spec, plan, and feature commits linear
   under the merge.
2. `./bin/test validate` (Layer 1) — PASS.
3. `./bin/test postgres` (the fence on Postgres; not in
   validate) — PASS, or report Docker or 5432 unavailable.
4. `./bin/test validate browser` (Layer 2) — PASS, or
   report Chrome unavailable.
5. Stop at the squashed, Layer-1-green branch and report
   its name. Merging is the operator's; the suggested
   merge subject is `Give each membership its own
   profile`. Landing needs a wipe and reseed (decision 14).

## Planner's calls

1. **Status order.** 428 at the gate (presence), then the
   handler's 404 and 409, then the statement's 412: RFC
   9110 §13.2.1 ignores a precondition when the answer
   without it is neither 2xx nor 412.
2. **Names.** Table `membership_profile`;
   `MembershipProfileEntity.id` is the membership name;
   `IdentityProfileFields` and `IDENTITY_PROFILE_KEYS` go
   with the identity's profile; no alias for
   `Omit<MembershipProfileEntity, 'id'>`.
3. **Task 1's deletion.** The retired family's dead
   validator and op twin the renamed validator byte for
   byte; their tests pin only the twinning.
4. **The view's name.** `fa_erasure_deletes`, since it now
   holds two kinds of erasure, with a `name` column: the
   policy matches the name on both sides, because
   transition pairs share the profile's path.
5. **A removed seat's profile is searchable** by an
   organization admin: decisions 8 and 9 serve it on
   `?state=removed`, and a QUERY matches what its GET
   serves. The pin that said otherwise pinned the retired
   accepted-only read.
6. **The detail page holds its read.** `getHumanMember`
   returns the profile's `Latch` with the member; the save
   uses it, never a re-read (decision 12).
7. **`team_dimensions: {}`** on a create from the edit,
   for a seat that had none: no scores, the value the
   Create dialog writes, never a fabricated score.
8. **The statement's profile stores `id`**, as the route's
   PUT does, so both serve one shape.
9. **TODO.** The invitee's read is `2 · V · C2`: a shipped
   display a user meets wrong, clarity, one spec; it takes
   its parent's slot in `## Critical product path`.
