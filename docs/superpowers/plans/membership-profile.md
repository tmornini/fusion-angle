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
'profile')`, the way PII is stored at
`('/identities/<id>/', 'pii')`. One new route carries GET,
a `required` PUT, and an `optional` DELETE; the gate's
existing fences cover it, and the policy's member carve-out
makes it admin-only. The organization-nest roster reads join
the profile head per seat in the caller's transaction, for
an organization admin only. The fence's deletes view gains
the profile case, and the memory mirror follows it. The
client keeps the profile's read as a `Latch` from load to
save.

**Tech Stack:** Deno 2.9.8, TypeScript under `deno.json`
(`strict`, `noUncheckedIndexedAccess`,
`verbatimModuleSyntax`, `erasableSyntaxOnly`),
`@std/assert`, the in-process `handleRequest` gate, the
memory backend, Postgres through `./bin/test postgres`, and
Chrome over CDP for `tests/browser/`.

**Spec:** `docs/superpowers/specs/membership-profile-design.md`
(commits `260f330c5`, `17a4cd6b9`). Executors read the spec
and this plan. Its fourteen decisions and seven approved
calls are settled; do not reopen them. Where this plan
decides what the spec left to the builder, the call is in
`## Planner's calls`.

## Execution ground

- Worktree:
  `/Users/tmornini/code/fusion-angle/.worktrees/membership-profile`,
  branch `membership-profile`, on master `3cb7522b4`. Every
  command runs there, from the worktree root. Nobody passes
  the Agent tool `isolation`, creates a worktree, runs
  `./bin/deploy --render`, pushes, force-pushes, or merges.
- Every subagent prompt begins with the literal phrase
  `Go to Medium Church!`, then carries the codebase rules
  of `## Global Constraints` and the task's Commandments
  and Abominations (AGENTS.md `## Subagents`).
- Sandbox: before any `deno`, `./bin/test`, or generator
  command, `export DENO_DIR="$TMPDIR/deno-dir"` and
  `export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"`.
- Run scripts one at a time: inside the sandbox each
  here-document writes a temp file into the tree root, and
  a script running beside another sees it as dirt.
- The harness refuses compound git commands in this
  session. Run each `git` command as its own plain command
  from the worktree root (no `&&`, no `;`, no `cd`).
- `./bin/test postgres` needs Docker and 127.0.0.1:5432
  free; `./bin/test browser` needs Chrome. When one cannot
  run, the executor reports that with its output and never
  fakes a pass.
- **The edit loop** (one test file, any tree), from
  AGENTS.md:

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

- After each commit: `./bin/test validate --syntax`
  (`deno check --frozen`). At the end of each task, on the
  clean tree: `./bin/test` (memory suite, about 60 s). A
  task whose expected reds this plan names may leave
  exactly those red; any other red is the task's to fix.
- Commits: one concern each, a subject of about 50
  characters in the present-tense imperative, then a blank
  line and `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`,
  no other body. Never move or rename and change content
  in one commit. A red test lands before each behavior
  change (in the same commit as the change, or the commit
  before it). A review fix commits as
  `git commit --fixup=<task commit>`.
- A failing pin is fixed in code. A test is rewritten or
  deleted only where this plan names it, because the spec
  retired the covenant it pins (TODO.md `## Close
  protocol`: fix the test to the new truth, or delete it if
  the old behavior is gone). Never loosen an assertion.

## Global Constraints

- 78-character lines in every file `./bin/test lint` lints
  (code and scripts, not `.md`); 4-space indent; no inline
  styles (classes and custom properties, DESIGN-SYSTEM.md).
- `grant` is a verb only (the noun stays for RFC 6749
  `grant_type`/`invalid_grant`, RFC 7591 `grant_types`,
  Postgres `GRANT`, the OAuth adapter's internals). Prose
  says "organization admin" or "operator", never bare
  "admin"; the role string `admin` and the membership type
  `'admin'` stay. The identifier `org` is banned under
  `api/`, `client/`, `web-app/`, `tests/`, `shared/`.
- One name per thing: the document is the **profile**;
  its types are `MembershipProfileEntity` (wire) and
  `MembershipProfile` (the client's value); its stored name
  is `'profile'`; the roster's joined key is `profile`.
- Profile body: exactly `title` (string), `department`
  (string), `strengths` (string array), `team_dimensions`
  (string → finite number record), all four required; an
  `id` the client sends is dropped, and the stored body's
  `id` is the membership name. GET answers
  `{ id, title, department, strengths, team_dimensions }`.
- Statuses (spec decision 3, and AGENTS.md "Follow the
  RFCs"): PUT `If-None-Match: *` creates (201), `If-Match`
  replaces (200), neither is 428, a stale or never-written
  `If-Match` is 412, `If-None-Match: *` over a live profile
  is 412; GET 200, 404 never written, 410 after a DELETE;
  DELETE 204, stale `If-Match` on a live head 412.
- Every verb needs the `admin` role; a member, the person
  included, is 403. A foreign organization half of the
  membership name is 403; a foreign path organization is
  403.
- No read substitutes anything for an absent profile. No
  `{ present: false }` is planted; it means only "the read
  carried no profile for this seat".
- Client verbs take `RequestContext` first and return an
  `HttpMessage`, an array of them, or a value that keeps
  one; a write from a held read takes the `Latch` it read.
  Presenters return `SafeHtml`. snake_case storage,
  camelCase domain. HTTP-verb adapter names.
- Every `transaction(…)`/`readTransaction(…)` body awaits
  only row ops; decode and validate after it returns.

## Review Focus

1. **The profile's path already holds transition pairs.**
   `operationPair` stores each membership transition at
   `/invitations/<organization>:<identity>/`, named for its
   state (`accepted`, `removed`, …). A profile read, the
   roster join, and the fence must name `'profile'`
   exactly: a seat with transitions and no profile carries
   no `profile` key, and a profile DELETE hides none of the
   transition pairs. Pinned in Tasks 5 and 6.
2. **A removed then reinstated member** keeps the profile
   (decision 8), and an organization admin's
   `?state=removed` view carries it while the seat is
   removed. Pinned in Task 6.
3. **Write, remove, write again.** After a DELETE, a PUT
   with `If-None-Match: *` is 201 and readable; an
   `If-Match` naming the pre-DELETE head is 412 on both
   backends; the roster carries no key between the DELETE
   and the new PUT. Pinned in Tasks 3, 5, and 6.
4. **Two saves in a row on the Members page** for a seat
   that had no profile: the first creates with
   `If-None-Match: *`, the page re-reads, and the second
   replaces with the new head's `If-Match`, never a second
   create (412). Pinned in Task 8.
5. **The same identity at two organizations.** An
   organization admin of both reads each organization's
   profile only under that organization's token; a token
   for one organization naming the other's membership is
   403, never a read. Pinned in Task 3.

---

## Dependency graph

Writing tasks run one at a time (one worker per worktree;
every `./bin/test` form refuses a dirty tree). "Parallel"
below means: independent, so a blocked task does not hold
the others, and a reviewer of a committed range
(`git diff A..B`) runs while the next task is written.
Read-only recon may always run beside a writer.

| Task | Implementer | Reviewer | Depends on | Blocks |
|---|---|---|---|---|
| 1 Retire the dead human-member document code | coder | coder | — | 2 |
| 2 Rename to the profile's names | coder | coder | 1 | 3 |
| 3 The profile document | architect | planner | 2 | 4, 5, 6, 7, 9 |
| 4 Seed a profile per human seat | planner | planner | 3 | 6, 7, 9, 10 |
| 5 Hide a removed profile from `fa_api` | planner | planner | 3 | 11 |
| 6 The roster and search read profiles | planner | planner | 3, 4 | 8, 10 |
| 7 Layer 2: an edit at one organization (red) | planner | planner | 3, 4 | 8 |
| 8 The client and Members page use the profile | planner | planner | 6, 7 | 10 |
| 9 The statement creates the profile | planner | planner | 3, 4 | 10 |
| 10 The identity becomes `{ kind }`; TODO close | planner | planner | 4, 6, 8, 9 | 11 |
| 11 The documents | coder | coder | 5, 10 | 12 |
| 12 Whole-branch review | — | architect | 11 | landing |

Waves (write in this order; a wave's tasks are mutually
independent):

```
A:  1 → 2                      (serial: same files)
B:  3                          (the shared interface)
C:  4   5                      (independent; write 4, then 5)
D:  6   7   9                  (each needs 3 and 4; 9 only
                                for the docs recipes)
E:  8                          (needs 6 and 7)
F:  10                         (needs 4, 6, 8, 9)
G:  11                         (needs 5, 10)
H:  12 → squash → gates
```

If Task 5 blocks (Docker), Tasks 4, 6, 7, 8, 9, 10 proceed;
only 11 waits. If Task 7 blocks (Chrome), 8 proceeds on its
memory tests and 7 is reported. Task N's review runs while
Task N+1 is written; a review's fix lands before the task
that depends on it starts.

Agent types: `architect` (Fable, extra-high effort) for
Task 3, the interface every later task builds on, and the
whole-branch review; `planner` (Opus, high) for integration
across several files and for task reviews; `coder` (Sonnet,
medium) for mechanical work whose content this plan holds
(deletion, renames, documents) and for scoped re-reviews of
small fix diffs.

## File structure

| File | Responsibility | Task |
|---|---|---|
| `api/validators.ts` | the profile validator; the identity's `{ kind }`; the statement body | 1, 2, 3, 9, 10 |
| `api/routes.ts` | the route; its per-verb write spec | 1, 3 |
| `api/membership-profile.ts` (new) | select, PUT, DELETE handlers; refusals | 3 |
| `api/message-pair.ts` | `PROFILE_DOCUMENT_NAME`, the stored path | 3 |
| `api/authorization.ts` | the admin-only carve-out | 3 |
| `api/api.ts` | stale comments only | 3 |
| `api/mock-data.ts`, `api/mock-data/*.ts` | seeded profiles; identities `{ kind }` | 4, 10 |
| `web-app/app/api-documentation-*.ts`, `web-app/api-documentation/` | recipes, answers, samples | 4, 9, 10 |
| `api/schema-postgres.ts`, `api/backend-buffer-tx.ts` | the fence and its mirror | 5 |
| `web-app/app/schema-svg.ts`, `SCHEMA.svg` | the policy's caption | 5 |
| `api/invitations-domain.ts`, `api/member-names.ts`, `api/organization-search.ts`, `api/membership-search.ts` | the roster join; search | 6, 9 |
| `shared/types.ts` | profile types; `MembershipReadEntity.profile`; identity type | 2, 3, 6, 8, 10 |
| `client/members.ts`, `client/members-union.ts` | profile read and save | 8, 9 |
| `web-app/members/index.ts`, `web-app/members/detail.ts` | the Members page | 8 |
| `tests/browser/membership-profile.test.ts` (new) | Layer 2 | 7 |
| `TODO.md` | close; the new entry | 10 |
| `API.md`, `ARCHITECTURE.md`, `SCHEMA.md`, `TEST-PLAN.md` | documents | 5, 11 |

---

### Task 1: Retire the dead human-member document code

Implementer: coder (pure deletion; the plan names every
line). Reviewer: coder. Commandments: III Uniformity (after
Task 2 these would be a second name for the profile's
validator), VIII Simplicity. Abominations: Unbidden Helper
Code (delete only what is named), Test Weakening (the
deleted tests pin only the deleted functions).

`postHumanMemberDocumentOp` (`api/routes.ts:2643-2668`),
`validateHumanMemberDocumentBody`,
`HumanMemberDocumentBody`, and
`HUMAN_MEMBER_DOCUMENT_BODY_KEYS` (`api/validators.ts:772-~830`)
serve no route: `human-members/:id` is retired (404, pinned
by `tests/api-human-members.test.ts:90`). Their only users
are tests that pin them and their byte-identity with
`validateHumanMemberEntity`.

**Files:**
- Modify: `api/routes.ts` (delete the function and its
  header comment), `api/validators.ts` (delete the three
  names and their comment block, `:772-~830`)
- Modify: `tests/api-member-documents.test.ts` (delete the
  tests at `:244-301` naming
  `validateHumanMemberDocumentBody`, and
  'postHumanMemberDocumentOp writes exactly the pair and…'
  at `:373+`, and their now-unused imports and helpers)

- [ ] **Step 1:** `grep -rn "postHumanMemberDocumentOp\|validateHumanMemberDocumentBody\|HumanMemberDocumentBody\|HUMAN_MEMBER_DOCUMENT_BODY_KEYS" --include=*.ts .`
  — only the definitions and the named tests.
- [ ] **Step 2:** Delete them. Leave
  `validateHumanMemberEntity` and its tests.
- [ ] **Step 3: Run** the edit loop on
  `tests/api-member-documents.test.ts` — PASS; the grep of
  Step 1 — no hit.
- [ ] **Step 4: Commit**
  `Delete the retired human-member document code`.
  Run `./bin/test validate --syntax`.

### Task 2: Rename to the profile's names

Implementer: coder (identifier renames, no content).
Reviewer: coder. Commandment: III Uniformity. Abomination:
Foreign Tongues. Rule: never rename and change content in
one commit, so this commit changes no string literal, no
type, no behavior.

**Renames** (every occurrence, code, tests, and comments
under `api/`, `client/`, `shared/`, `web-app/`, `tests/`,
test titles included; not `.md` files):

| From | To |
|---|---|
| `HumanMemberEntity` | `MembershipProfileEntity` |
| `validateHumanMemberEntity` | `validateMembershipProfileEntity` |
| `HUMAN_MEMBER_BODY_KEYS` | `MEMBERSHIP_PROFILE_KEYS` |
| `HumanProfile` | `MembershipProfile` |

The `assertOnlyKeys` label string `'HumanMemberEntity'`
stays in this commit (Task 3 changes it, a content change).

- [ ] **Step 1:** Rename with a word-bounded replace
  (`\bHumanMemberEntity\b` etc.) across the five
  directories. `grep -rn "HumanMemberEntity\b\|HumanProfile\b\|HUMAN_MEMBER_BODY_KEYS" api client shared web-app tests`
  — only the label string `'HumanMemberEntity'` in
  `api/validators.ts` and the test messages that quote it.
- [ ] **Step 2: Run**
  `deno check --frozen api client shared server tests web-app`
  (the tree is dirty, so not `./bin/test`) — PASS.
- [ ] **Step 3: Commit** `Name the profile types for the
  membership`. Run `./bin/test validate --syntax`, then
  `./bin/test` — PASS.

### Task 3: The profile document

Implementer: architect (the route, storage, gate, and
handler shapes every later task consumes). Reviewer:
planner. Commandments: II Security (admin-only at the gate;
foreign half and path 403; no cross-tenant oracle), VII
Idempotency (RFC 9110 conditionals), I Reliability, IV
Logic (status order), III Uniformity. Abominations:
Internal Defense (the policy decides the role, not the
handler; the validator runs once at the gate), Default
Values, Premature Generalization (a second literal-named
branch beside PII's, duplicated without shame, never a
generic "facet" table), Entangled Nouns (no profile key on
the membership body).

**Files:**
- Create: `api/membership-profile.ts`
- Modify: `api/message-pair.ts:255-297` (constants, path,
  `storedPathAndNameOf` branch, its comment),
  `MESSAGE_PAIR_WIRED_ROUTE_PATTERNS` (`:1824-1876`, beside
  PII at `:1854`)
- Modify: `api/routes.ts` (the route after the membership
  item, `:5354`; a per-verb `WRITE_RESPONSE_SPECS` entry;
  the stale comment at `:2904-2909`)
- Modify: `api/authorization.ts:196-220` (`isPermitted`
  carve-out)
- Modify: `api/validators.ts` (`validateMembershipProfileEntity`
  label `'MembershipProfileEntity'`)
- Modify: `shared/types.ts` (`MembershipProfileEntity.id`
  becomes `string`, the membership name; its comment)
- Modify: `api/api.ts:209-218` (stale comment: per-verb
  entries are no longer "two")
- Modify: `tests/write-response-spec-shape.test.ts`
  (`DUMMY_BODIES` entry for the pattern, `:42-150`)
- Modify: `tests/validators.test.ts`,
  any test asserting `for HumanMemberEntity` (to
  `for MembershipProfileEntity`)
- Create: `tests/api-membership-profile.test.ts`

**Interfaces:**
- Consumes: `MembershipProfileEntity`,
  `validateMembershipProfileEntity`, `MEMBERSHIP_PROFILE_KEYS`
  (Task 2); `MEMBERSHIPS_PATH`, `membershipOfHead`
  (`api/memberships.ts:29`, `:97-101`); `deriveIdentityKind`
  (`api/derive-identity-spine.ts:481-488`); `runWrite`,
  `attemptFor`, `wholeHeadSelection`, `EntityNotFoundError`,
  `ApiError`, `HTTP_CONFLICT`; the handler types
  `SelectHandler`, `PutHandler`, `DeleteHandler`
  (`api/routes.ts:612-681`).
- Produces (later tasks rely on these exact names):

```ts
// api/message-pair.ts
export const PROFILE_DOCUMENT_NAME = 'profile';
export const PROFILE_ROUTE_PATTERN =
    'organizations/:id/invitations/:membership-id/profile';
export function membershipProfilePathOf(
    membershipName: string,
): string; // canonicalPath(undefined, '/invitations/' + name + '/')

// shared/types.ts
export interface MembershipProfileEntity {
    id: string; // the membership name <organization>:<identity>
    title: string;
    department: string;
    strengths: string[];
    team_dimensions: Record<string, number>;
}

// api/validators.ts (label 'MembershipProfileEntity')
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

Design (decided here):

- **Storage.** `storedPathAndNameOf` gains a second
  literal branch: for `PROFILE_ROUTE_PATTERN`, path
  `membershipProfilePathOf(pathSegments[3])` and name
  `PROFILE_DOCUMENT_NAME`. PII's formula
  (`pathSegments.slice(0, -1)`) would keep
  `organizations/<id>/` and is wrong here. Reword the
  comment at `:255-266`: two routes end in a document name.
- **Write spec.** A per-verb entry
  (`PerVerbWriteResponseSpec`, as
  `RECORD_TYPE_DETAIL_PATTERN` and `INSTANCE_DETAIL_PATTERN`
  already are, `:3029-3075`): `put: { conditional:
  'required', successBody: (params, body) => ({ id:
  param(params, 1), ...validateMembershipProfileEntity(
  withoutId(body ?? {})) }) }`, `delete: { conditional:
  'optional' }`. Correct the stale comment at
  `:2904-2909`.
- **Gate.** `isPermitted` skips `MEMBER_VERBS`'s
  `/organizations/:id` row (which prefix-matches GET and
  QUERY) for a 5-segment path
  `organizations/<id>/invitations/<name>/profile`, as it
  already skips the 3-segment `invitations` collection;
  the root `/` rows still admit `admin`. The route takes no
  `MEMBER_VERBS` row. The membership-name gate
  (`api/api.ts:421-464`) and the path fence (`:697-724`)
  already run for the new path; do not touch them.
- **GET.** `getHeadPair(membershipProfilePathOf(name),
  PROFILE_DOCUMENT_NAME)`; `null` throws
  `EntityNotFoundError(MEMBERSHIP_PROFILE_TABLE, name)`
  (404); otherwise `wholeHeadSelection(head, 'stateless',
  MEMBERSHIP_PROFILE_TABLE, name)`, whose DELETE head is
  410 `Gone: membership_profile/<name>`.
- **PUT.** In one `readTransaction` read the membership
  head (`getHeadPair(MEMBERSHIPS_PATH, name)`) and the
  identity kind; after it: no head → 404
  (`EntityNotFoundError('invitations', name)`); state not
  `accepted` → 409 `unacceptedProfileRefusal(state)`; kind
  `service` → 409 `SERVICE_SEAT_PROFILE_REFUSAL`; then
  `runWrite(db, attemptFor([messagePair]), [messagePair])`,
  which judges the latch (412/201/200). No roster lock
  (decision 6; `rosterOrganizationsOf` does not match this
  path, and must not be taught to).
- **DELETE.** `runWrite` on the formed pair, as PII's
  delete does (`api/routes.ts:3881-3909`). The gate's
  DELETE table answers a never-written profile 404 and a
  tombstone 204 storing nothing; keep that.

- [ ] **Step 1: Write the failing tests** in
  `tests/api-membership-profile.test.ts`. World: a memory
  db with Stark `AjdvjuECVZEgZoFajaIEkg` and Wayne
  `BBjWJsjYIDkTRKIIPrzWRw`, Tony `XXZruirZyAOoRpNxaDnpSA`
  seated `admin` at both (`seedSeat`,
  `tests/root-admin-fixture.ts:120-162`), a person member
  seated `member` at Stark, and a service seat at Stark
  (`POST organizations/:id/memberships/` with
  `kind: 'ai'`, as `tests/api-memberships.test.ts:729`
  does). Tokens: `organizationToken(TONY, STARK)` (admin),
  `organizationToken(MEMBER, STARK)` (member). Requests
  through `apiRequest` (`tests/http-fixtures.ts:186-221`).
  `P(org, id)` = `/organizations/${org}/invitations/${org}:${id}/profile`.
  Body `B = { title: 'Chief Executive Officer',
  department: 'Product', strengths: ['Strategic Planning'],
  team_dimensions: { drive: 80 } }`.

| test | request | expect |
|---|---|---|
| creates with If-None-Match | PUT `P(STARK,TONY)` `B`, `If-None-Match: *` | 201; GET 200 body `{ id: 'AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA', ...B }` |
| replaces with If-Match | PUT `{...B, title: 'Contractor'}` `If-Match: <201's etag>` | 200; GET title `'Contractor'` |
| bare PUT | PUT `B`, no conditional | 428 |
| stale If-Match | PUT with the first etag after a replace | 412; GET unchanged |
| never-written If-Match | PUT on a seat with no profile, `If-Match: "<any pair id>"` | 412 |
| create over live | second PUT `If-None-Match: *` | 412 |
| missing key | PUT `{ title, department, strengths }` | 400, error `missing required key "team_dimensions" for MembershipProfileEntity` |
| service seat | PUT on the AI seat, `If-None-Match: *` | 409, error `SERVICE_SEAT_PROFILE_REFUSAL` |
| not accepted | PUT on a seat landed `pending`, `declined`, `revoked`, `removed` (`landMembership`, `tests/membership-fixtures.ts:32`) | 409, error `unacceptedProfileRefusal(state)`, one case each |
| never-written seat | PUT on `P(STARK, <unseated id>)`, `If-None-Match: *` | 404 |
| member 403 | GET, PUT, DELETE by the member token, on its own seat's profile and on Tony's | 403 each |
| foreign half | admin STARK token, path org STARK, name `BBjWJsjYIDkTRKIIPrzWRw:XXZ…` | 403, every verb |
| foreign path | admin STARK token, `P(WAYNE, TONY)` | 403, every verb |
| GET never written | GET `P(STARK, MEMBER)` | 404 |
| DELETE | DELETE, no conditional | 204; GET 410, error `Gone: membership_profile/<name>` |
| DELETE stale | after a replace, DELETE `If-Match: <first etag>` | 412; GET 200 |
| write again | after DELETE, PUT `If-None-Match: *` | 201; GET 200 with the new body |
| the oracle | PUT `B` at Stark and `{...B, title: 'Contractor'}` at Wayne (each under its own token); then replace Stark's title | Wayne's GET still `'Contractor'`; Stark's the new title |
| outlives the seat | write; PUT the membership `removed` | GET 200, same body |
| outlives the PII | write; DELETE `identities/<MEMBER>/pii` by the admin | GET 200, same body |
| stored where | write; read the owner's pairs (`tests/fixtures/owner-pairs.ts`) | one PUT pair at path `/invitations/AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA/`, name `profile` |

- [ ] **Step 2: Run** the edit loop on
  `tests/api-membership-profile.test.ts` — FAIL (405/404
  on the unknown route).
- [ ] **Step 3: Implement** the Interfaces and Design
  above. Add the `DUMMY_BODIES` entry. Flip each test that
  quotes `for HumanMemberEntity` to
  `for MembershipProfileEntity`.
- [ ] **Step 4: Run** the edit loop on the new file,
  `tests/write-response-spec-shape.test.ts`,
  `tests/pair-write-coverage.test.ts`,
  `tests/validators.test.ts`, and
  `tests/api-memberships.test.ts` — PASS.
- [ ] **Step 5: Commit** `Add the membership profile
  document`. Run `./bin/test validate --syntax`, then
  `./bin/test`. Expected red: only a test of the API
  documentation that fails for the new route's missing
  sample (`api-documentation-story.ts:605-612`); Task 4
  lands it.

### Task 4: Seed a profile per human seat

Implementer: planner (seed former, two seed passes, the
pins, and the API documentation). Reviewer: planner.
Commandments: I Reliability, IV Logic, III Uniformity.
Abominations: Default Values (no profile for a seat the
spec gives none), Test Weakening (the count moves to the
measured truth), Magical Values (name the two titles).

**Files:**
- Modify: `api/mock-data/seed-message-pairs.ts` (pass 1:
  a profile invocation per organization in the member loop
  at `:1317`, key `seedMessagePairKey(PROFILE_ROUTE_PATTERN,
  member.id + '-' + n)`, body
  `{ title, department, strengths, team_dimensions }`;
  `formBootstrapMessagePair` `:2474-2590` gains the
  profile)
- Modify: `api/mock-data.ts` (pass 2: land each profile
  through `putMembershipProfile` in the wave at `:737`,
  after the wave that lands memberships and identities,
  since the handler reads both; `postBootstrapIn`
  `:1311-1371` gains the profile pair and lands it after
  its `Promise.all`, beside the default organization)
- Modify: `api/mock-data/members.ts` (the per-organization
  titles of the organization admin)
- Modify: `tests/mock-data-pairs.test.ts` (`:174` count;
  `:1048-1095` bootstrap count and a profile filter);
  `tests/mock-data-unaffiliated-identity.test.ts` (Riley
  has no profile)
- Modify: `web-app/app/api-documentation-story.ts`
  (`WRITE_RECIPES` `:2147+`: `['PUT ' + PROFILE_ROUTE_PATTERN,
  seededDocumentPut]`, `['DELETE ' + PROFILE_ROUTE_PATTERN,
  seededDocumentDelete]`), `api-documentation-answers.ts`
  (`conflictOf` `:685-706` lists 409 for the profile PUT;
  `notFoundOf` `:572-622` lists 404 for it)
- Regenerate: `web-app/api-documentation/` with
  `./bin/generate-api-documentation`
- Modify: `API.md:699` (the counts), `TODO.md:2803` (the
  count the addend entry names)

**Interfaces:**
- Consumes: `PROFILE_ROUTE_PATTERN`,
  `putMembershipProfile`, `membershipProfilePathOf`,
  `PROFILE_DOCUMENT_NAME` (Task 3).
- Produces: every accepted human membership of the mock
  seed holds a profile (12: ten members at one
  organization each, Tony at two); the bootstrap seed holds
  one; `STORY_MEMBERSHIP` (`api-documentation-story.ts:184`)
  has one for the samples.

Seeded values (decision 13): each profile takes its
identity's four values (`api/mock-data/members.ts`
`:253-310`), except the organization admin
`XXZruirZyAOoRpNxaDnpSA`, whose title is
`'Chief Executive Officer'` at Stark
`AjdvjuECVZEgZoFajaIEkg` and `'Contractor'` at Wayne
`BBjWJsjYIDkTRKIIPrzWRw` (department, strengths, and
team_dimensions as its identity's). The bootstrap profile
keeps its identity's values (`'Admin'`). Riley Okafor
`_CgIO8a_dKa_WNNUSWlA2A` (pending only) and the four AI
seats get none. The identity bodies keep their keys until
Task 10.

- [ ] **Step 1: Write the failing tests** in
  `tests/mock-data-pairs.test.ts`:
  - `EXPECTED_MESSAGE_PAIR_COUNT = 2565` (2553 + 12).
  - bootstrap: `assertStrictEquals(requests.length, 9)`,
    and exactly one pair at
    `/invitations/AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA/`
    named `profile`, body title `'Admin'`.
  - 'every accepted human seat has one profile': for each
    accepted `/invitations/` head whose identity is a
    person, exactly one `profile` pair at
    `/invitations/<name>/`; no `profile` pair at any other
    seat's path; 12 in all.
  - "the organization admin's two profiles differ": titles
    `'Chief Executive Officer'` (Stark) and `'Contractor'`
    (Wayne).
  - In `tests/mock-data-unaffiliated-identity.test.ts`:
    no `profile` pair names Riley's id.
- [ ] **Step 2: Run** the edit loop on both files — FAIL.
- [ ] **Step 3: Implement** the seed and the documentation
  recipes and answers; run
  `./bin/generate-api-documentation`.
- [ ] **Step 4: Run** the edit loop on both files and on
  `tests/api-documentation-answers.test.ts` — PASS.
- [ ] **Step 5: Commit** `Seed a profile for each human
  seat` (seed, pins, `API.md`, `TODO.md` count), then
  `Document the membership profile route` (recipes,
  answers, regenerated `web-app/api-documentation/`). Run
  `./bin/test validate --syntax` after each, then
  `./bin/test` and `./bin/test api-docs` — PASS.

### Task 5: Hide a removed profile from `fa_api`

Implementer: planner (DDL, its memory mirror, both
backends' tests, the SVG caption). Reviewer: planner.
Commandments: II Security (assessment scores), VI
Immutability (the ledger stays append-only; the policy
hides, nothing deletes), I Reliability. Abominations:
Premature Generalization (two named cases in one predicate,
no table of hidden names), Internal Defense, Test
Weakening (the view's column pin moves to the new truth).

Two commits, rename first.

**Commit A (rename only).** `fa_pii_deletes` →
`fa_erasure_deletes`; `isHiddenPii` → `isErased`. Every
occurrence: `api/schema-postgres.ts:361-436`,
`api/backend-buffer-tx.ts:79-103` and its callers,
`tests/pg-fence.test.ts` (`:1597-1707`),
`tests/schema-svg-visibility.test.ts:285`, `SCHEMA.md:205`,
`:224`, `ARCHITECTURE.md:367`, `TODO.md:92`. No SQL text but
the name changes. Subject: `Name the deletes view for
erasure`.

**Commit B (the profile case).**

**Files:**
- Modify: `api/schema-postgres.ts` (the view and the
  policy), `api/backend-buffer-tx.ts` (`isErased`)
- Modify: `web-app/app/schema-svg.ts:541-545` (caption
  `fa_api_select: 'hides a pii or profile pair older than
  its DELETE'`), regenerate `SCHEMA.svg` with
  `./bin/generate-schema-svg`
- Modify: `SCHEMA.md:219-252` (what the fence hides)
- Test: `tests/ledger-fence-memory.test.ts`,
  `tests/pg-fence.test.ts`

The SQL (both name literals, and the name matched on both
sides, because transition pairs share the profile's path):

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

`isErased(row, rows)`: true when the row is (`pii` under
`/identities/`) or (`profile` under `/invitations/`) and a
DELETE with the same path and the same name has a later
`response_at`. Import `PROFILE_DOCUMENT_NAME`.

- [ ] **Step 1: Write the failing tests.** Memory, in
  `tests/ledger-fence-memory.test.ts` beside the pii group
  (`:212-484`), with its `appendPair` helper:
  - 'a profile history shows the latest DELETE and later
    PUTs' — PUT, PUT, DELETE, PUT at
    `/invitations/<org>:<id>/` `profile`: history reads
    `DELETE, PUT`.
  - 'an If-Match naming a removed profile is 412 and lands
    nothing'.
  - 'a profile DELETE hides no transition pair at its
    path' — PUT pairs named `accepted` and `removed` at the
    same path before the DELETE both stay readable.
  - 'a profile pair outside /invitations/ outlives its
    DELETE'; 'another name under /invitations/ outlives a
    profile DELETE'.
  Postgres, in `tests/pg-fence.test.ts`, a `profile:` group
  twin of the `pii:` group (`:1783-2090`, fixture
  `withPiiFence`, which already seats Tony as an accepted
  admin of Stark), through `handleRequest` as `fa_api`:
  - 'profile: api sees the DELETE and the PUT after it'
    (owner sees `PUT,PUT,DELETE,PUT`).
  - 'profile: an If-Match naming a hidden profile answers
    412'.
  - 'profile: a transition pair at its path stays'.
  - 'profile: the head read walks the document index' —
    the EXPLAIN pin twin of `:1965-2018`, asserting
    `/Index Scan Backward using fa_message_pairs_document/`.
  - Flip `:1597` 'oracle: the policy reads its view' to
    the keys `[['path', 'name', 'response_at']]`.
- [ ] **Step 2: Run** the edit loop on
  `tests/ledger-fence-memory.test.ts` — FAIL on the new
  cases. (`tests/pg-fence.test.ts` runs only in Step 5.)
- [ ] **Step 3: Implement** the SQL, `isErased`, the
  caption; regenerate `SCHEMA.svg`; update `SCHEMA.md`
  (the view's columns and both cases; the mirror).
- [ ] **Step 4: Run** the edit loop on the memory file and
  `tests/schema-svg-visibility.test.ts`,
  `tests/schema-postgres.test.ts` — PASS.
- [ ] **Step 5: Commit** `Hide a removed profile from the
  api login`. Run `./bin/test validate --syntax`, then
  `./bin/test`, `./bin/test schema`, and
  `./bin/test postgres` — PASS (or report that Docker or
  5432 is unavailable).

### Task 6: The roster and search read profiles

Implementer: planner (four readers, one transaction, the
search). Reviewer: planner. Commandments: II Security (the
join is the organization admin's only), I Reliability (one
transaction), III Uniformity. Abominations: the Cache (join
per read; never store the profile on the seat), Internal
Defense (no `identity_kind` check on the join: no service
seat can hold a profile), Default Values (a seat with none
carries no key), Test Weakening.

**Files:**
- Modify: `api/invitations-domain.ts` (`identityKindJoin`
  `:499-530`, `selectOrganizationMemberships` `:575-601`,
  `getOrganizationInvitations` `:560-571`,
  `getInvitationOnOrganizationNest` `:604-637`)
- Modify: `api/member-names.ts:31-38`,
  `api/organization-search.ts:64-69`,
  `api/membership-search.ts` (read `body.profile`; delete
  `seatedProfilesOf` `:164-203` and
  `MembershipSearchJoins.profiles`)
- Modify: `shared/types.ts` (`MembershipReadEntity` gains
  `profile?`)
- Modify: `tests/http-fixtures.ts:392-430`
  (`membershipJoinReader` joins the profile for an admin
  read), `tests/member-fixtures.ts` (`seedHumanMember`
  `:197-224` also lands the seat's profile, so client tests
  of Task 8 have one)
- Test: create `tests/api-membership-profile-roster.test.ts`;
  extend `tests/invitation-pii-read-transaction.test.ts`;
  flip `tests/api-memberships-query.test.ts:319-332`

**Interfaces:**
- Consumes: `PROFILE_DOCUMENT_NAME`,
  `membershipProfilePathOf`, `validateMembershipProfileEntity`,
  `MembershipProfileEntity` (Task 3).
- Produces:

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

  `identityKindJoin` takes a fourth argument,
  `profiles: ReadonlyMap<string, Omit<MembershipProfileEntity, 'id'>>`,
  keyed by membership name, and sets `extra.profile` when
  the seat's name has one. With `'joined'`, the readers
  read `getHeadPair(membershipProfilePathOf(name),
  PROFILE_DOCUMENT_NAME)` per seat inside the same
  `readTransaction` as the seats, kinds, and PII; a `null`
  or DELETE head is no profile; decode and
  `validateMembershipProfileEntity(withoutId(body))` after
  the transaction. With `'omitted'` no profile read runs.
  Callers pass `profileJoinFor(roles)`
  (`getOrganizationInvitations`, the single-seat read,
  `organizationSearch`'s people part) or `'omitted'`
  (`memberNamesOf`, which serves names only). Never read
  the profile's path with a collection head read: its
  transition pairs would read as heads.
- Search: `membershipSearchFields` takes `title` and
  `department` from the served `body.profile`, so the
  match is the organization admin's by construction.

- [ ] **Step 1: Write the failing tests** in
  `tests/api-membership-profile-roster.test.ts` (world as
  Task 3's; write profiles through the route):

| test | read | expect |
|---|---|---|
| admin roster carries it | admin GET `memberships/` | Tony's part `profile` deep-equals `{ title, department, strengths, team_dimensions }` of the PUT (no `id`); the member's seat (no profile) has no `profile` key |
| member reads carry none | member GET `memberships/`, GET `invitations/<Tony's name>`, `QUERY organizations/<id>` with `{ q: 'Chief' }` | no part has a `profile` key |
| admin single seat | admin GET `invitations/<Tony's name>` | carries `profile` |
| admin QUERY | admin `QUERY organizations/<id>` `{ q: <Tony's name> }` | Tony's people part carries `profile` |
| removed seat | write; PUT the member's seat `removed`; admin GET `memberships/?state=removed` | that part carries the profile |
| reinstated | then return the seat to `accepted` by the transitions `api/memberships.ts:133-248` allows; admin GET `memberships/` | carries the same profile |
| deleted profile | DELETE the profile; admin GET `memberships/` | no `profile` key on that seat |
| transitions only | a seat with `accepted`/`removed` transition pairs and no profile | no `profile` key |
| count unchanged | admin GET `memberships/` before and after writing three profiles | the same number of parts |
| search reads the profile | identity body title `'Old Title'` (still allowed until Task 10), profile title `'New Title'`; admin `QUERY memberships/` `{ q: 'New Title' }` and `{ q: 'Old Title' }` | the first matches the seat, the second matches nothing |

  In `tests/invitation-pii-read-transaction.test.ts`, also
  proxy `getHeadPair` for `PROFILE_DOCUMENT_NAME` and
  assert those reads happen inside the seat transaction
  (`assertOutside` `:150-168` pattern). Flip
  `tests/api-memberships-query.test.ts:319-332` to 'an
  admin matches a removed member's profile title' (see
  Planner's call 8). `tests/drift-roster.test.ts` and
  `tests/head-reads-collections.test.ts:832-893` pass once
  `membershipJoinReader` joins the seeded profiles of
  Task 4.
- [ ] **Step 2: Run** the edit loop on the new file and the
  two extended ones — FAIL.
- [ ] **Step 3: Implement** the Interfaces; update the
  oracle and the fixture; regenerate
  `web-app/api-documentation/` (an organization admin's
  membership samples now carry `profile`).
- [ ] **Step 4: Run** the edit loop on those files,
  `tests/drift-roster.test.ts`,
  `tests/head-reads-collections.test.ts`,
  `tests/api-memberships-query.test.ts`,
  `tests/api-organization-query.test.ts`,
  `tests/api-organization-memberships.test.ts` — PASS.
- [ ] **Step 5: Commit** `Join each seat's profile for an
  organization admin`, then `Search the profile, not the
  identity` (search and its pins). Run
  `./bin/test validate --syntax` after each, then
  `./bin/test` — PASS.

### Task 7: Layer 2: an edit at one organization (red)

Implementer: planner (a browser test over the seeded
origin and the API). Reviewer: planner. Commandments: I
Reliability, II Security (one organization's edit never
reaches another). Abomination: Test Weakening (the test is
written to fail today and is never bent to pass).

**Files:**
- Create: `tests/browser/membership-profile.test.ts`
  (model: `tests/browser/member-strengths.test.ts`,
  `withAdminPage`, `registryUrl`, `organizationToken`)

- [ ] **Step 1: Write the test** 'an edit at one
  organization leaves the other's profile':
  as the seeded organization admin at Stark, open
  `member-detail` for `XXZruirZyAOoRpNxaDnpSA`, edit, set
  the title to `'Chief Operating Officer'`, save, wait for
  the `Member saved` toast; assert the page's title reads
  `'Chief Operating Officer'`; then, from the test process,
  GET the origin's
  `/api/organizations/AjdvjuECVZEgZoFajaIEkg/invitations/AjdvjuECVZEgZoFajaIEkg:XXZruirZyAOoRpNxaDnpSA/profile`
  with `organizationToken(TONY, STARK)` — title
  `'Chief Operating Officer'`; and
  `/api/organizations/BBjWJsjYIDkTRKIIPrzWRw/invitations/BBjWJsjYIDkTRKIIPrzWRw:XXZruirZyAOoRpNxaDnpSA/profile`
  with `organizationToken(TONY, WAYNE)` — title
  `'Contractor'`.
- [ ] **Step 2: Commit** `Pin an edit to one organization's
  profile`. Run `./bin/test validate --syntax`, then
  `./bin/test browser` — expected: this test alone FAILS
  (today the page saves `identities/:id`, so Stark's
  profile still reads `'Chief Executive Officer'`). Report
  the failure line. If Chrome is unavailable, report that.

### Task 8: The client and Members page use the profile

Implementer: planner (client verbs, the detail page state,
the list page, their tests). Reviewer: planner.
Commandments: IV Logic (the save carries the read it was
formed from), VII Idempotency (`'creates'` or `If-Match`),
III Uniformity, V Clarity. Abominations: Null and Default
Values (no planted `{ present: false }`; no fallback to the
identity; `{}` team_dimensions only as Planner's call 10
says), the Cache, Internal Defense, Unbidden Helper Code
(the palette's QUERY item gains no title).

**Files:**
- Modify: `client/members.ts` (`buildHumanMemberMap`
  `:115-134`, `getHumanMemberMap` `:145-169`,
  `getHumanMember` `:194-228`, `putHumanMember`
  `:249-276`; delete `profileOf` `:91-104` and
  `getHumanMemberProfile` `:232-243`)
- Modify: `client/members-union.ts` (delete
  `fillHumanMemberProfile` `:116-146` and its import)
- Modify: `shared/types.ts` (`HumanMember.membership` and
  its constructor take `HttpMessage<MembershipReadEntity>`;
  `MembershipProfile`'s comment: "as the read carried it")
- Modify: `web-app/members/index.ts:146-148`, `:185-187`
  (`getMembers(ctx)` alone), `web-app/members/detail.ts`
  (`HumanState` `:74-86` keeps `profileLatch`;
  `loadMemberByEitherKind` `:186-219`; `saveHumanMember`
  `:564-632` uses the held latch, no re-read)
- Test: `tests/adapters-members.test.ts`,
  `tests/adapters-members-union.test.ts`,
  `tests/adapters-invitations.test.ts:1520-1565`,
  `tests/members-detail-reduce.test.ts`

**Interfaces:**
- Consumes: `MembershipReadEntity.profile` (Task 6); the
  profile route (Task 3); `Latch`, `latchFields`
  (`client/request-context.ts:97-106`).
- Produces:

```ts
// client/members.ts
export type HeldMembershipProfile = {
    readonly profile: MembershipProfile;
    readonly latch: Latch; // [message] when read, 'creates'
};                         // when 404 or 410
export async function getMembershipProfile(
    ctx: RequestContext, identityId: Id,
): Promise<HeldMembershipProfile>; // 403 and others throw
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

  `buildHumanMemberMap` sets each member's profile from
  `membership.body.profile`: present when the read carried
  the key, `{ present: false }` when it did not.
  `getHumanMemberMap` keeps `member.profile()` when it
  rebuilds with PII (`:161`). `getHumanMember` reads the
  seat (unchanged) and, for an accepted human seat,
  `getMembershipProfile` in place of `GET identities/:id`;
  its 403 propagates (a plain member's detail stays
  refused, decision 12), its 404/410 is `{ present: false }`
  with `'creates'`. `putHumanMember` PUTs
  `organizations/<org>/invitations/<name>/profile` with
  `profile.latch`, then the PII as today.

- [ ] **Step 1: Write the failing tests:**
  - `tests/adapters-members-union.test.ts`: replace the two
    `fillHumanMemberProfile` tests (`:371-410`; the
    function is gone) with 'getMembers carries each human
    seat's profile as the roster read it' — a seat seeded
    with `{ title: 'product_manager', department:
    'Product', … }` reads `profile().present === true` and
    that title; a seat with none reads `present: false`.
  - `tests/adapters-members.test.ts`:
    'getHumanMembers returns each seat's profile as read';
    "an organization admin's palette features six members"
    — on the mock seed as Tony at Stark,
    `featuredHumanMembers(await getHumanMembers(ctx)).length === 6`;
    'a member save latches the profile read it was formed
    from' (flip `:380-403`: the first recorded write is
    `PUT …/profile` with `If-Match` of the read's etag);
    'a save where the seat had none creates with
    If-None-Match: *'; 'two saves in a row replace the
    created profile' (Review Focus 4: second write
    `If-Match`, 200); 'getHumanMember reads a seat with no
    profile as absent'; 'getHumanMember lets a member's
    403 through'. Flip `:88-151`'s `identities/ALICE` title
    read and `:223-248` to read the profile document;
    delete `:278-321`'s `getHumanMemberProfile` cases (the
    verb is gone; the 403 covenant moves to the new 403
    test). `:439-458` builds `MembershipReadEntity` with
    `identity_kind: 'person'`.
  - `tests/members-detail-reduce.test.ts`: the human state
    keeps `profileLatch` through refresh and save.
- [ ] **Step 2: Run** the edit loop on those files — FAIL.
- [ ] **Step 3: Implement.** On a create where the seat
  had no profile, the save's `team_dimensions` is `{}`
  (Planner's call 10).
- [ ] **Step 4: Run** the edit loop on those files and
  `tests/command-palette-search.test.ts`,
  `tests/presenter-member-detail.test.ts`,
  `tests/presenter-members.test.ts`,
  `tests/adapters-shared.test.ts` — PASS.
- [ ] **Step 5: Commit** `Read each member's profile from
  the roster`, then `Save the Members page edit to the
  profile`. Run `./bin/test validate --syntax` after each,
  then `./bin/test` and `./bin/test browser` — PASS, Task
  7's test included.

### Task 9: The statement creates the profile

Implementer: planner (validator, statement, client body,
fixtures, docs story). Reviewer: planner. Commandments: X
Atomicity (one statement, four geneses), I Reliability,
III Uniformity. Abominations: Entangled Nouns, Default
Values (the statement takes the profile whole; no empty
fill).

**Files:**
- Modify: `api/validators.ts` (`MEMBERSHIP_CREATE_HUMAN_KEYS`
  `:1874-1876` → `['id', 'kind', 'membership', 'profile',
  'pii']`; the `MembershipCreate` human variant
  `:1891-1903` `profile: Omit<MembershipProfileEntity,
  'id'>`; `validateMembershipCreateBody`'s human tail
  `:2024-2081` validates `profile` with
  `validateMembershipProfileEntity`)
- Modify: `api/invitations-domain.ts` (`memberGeneses`
  `:908-945` takes the membership name; the human branch
  lands the identity `{ id, kind: 'person' }`, the PII, and
  `{ method: 'PUT', path: membershipProfilePathOf(name),
  name: PROFILE_DOCUMENT_NAME, state: { id: name,
  ...profile }, condition: genesis }`)
- Modify: `client/members.ts:278-305`
  (`postHumanMemberCreation` sends `profile:`)
- Modify: `web-app/app/api-documentation-story.ts:1730-1745`
  (`humanMembershipBody`), regenerate the documentation
- Modify: `tests/store-acceptance.ts:813`, `:854`,
  `tests/api-memberships-query.test.ts:109`,
  `tests/api-organization-query.test.ts:132`,
  `tests/api-human-members.test.ts:35-88`,
  `tests/adapters-members.test.ts:137`
- Test: `tests/api-organization-memberships.test.ts`

- [ ] **Step 1: Write the failing tests** in
  `tests/api-organization-memberships.test.ts`:
  - 'a human statement lands the membership, the
    identity, the PII, and the profile': POST `{ id, kind:
    'human', membership: { type: 'member', at }, profile:
    { title: 'QA Lead', department: 'Operations',
    strengths: [], team_dimensions: {} }, pii: { … } }` →
    201; `GET identities/<id>` body `{ id, kind: 'person' }`;
    `GET …/invitations/<org>:<id>/profile` body
    `{ id: '<org>:<id>', title: 'QA Lead', department:
    'Operations', strengths: [], team_dimensions: {} }`;
    the owner's pairs hold the four in one statement (one
    `response_at`).
  - 'the statement refuses an identity body' — the same
    POST with `identity:` for `profile:` → 400.
  - 'a resend is 409' stays (`:339-352`).
- [ ] **Step 2: Run** the edit loop — FAIL.
- [ ] **Step 3: Implement;** flip the named callers'
  bodies to `profile:`; regenerate the documentation.
- [ ] **Step 4: Run** the edit loop on the named test
  files — PASS.
- [ ] **Step 5: Commit** `Create the profile in the
  memberships statement`. Run `./bin/test validate
  --syntax`, then `./bin/test` and `./bin/test api-docs` —
  PASS.

### Task 10: The identity becomes `{ kind }`; TODO close

Implementer: planner (validator, types, seed bodies,
fixtures, many test bodies, TODO). Reviewer: planner.
Commandments: III Uniformity, II Security (one
organization's statement no longer changes another's
read), IV Logic. Abominations: Test Weakening (each test
that PUT a profile on an identity is fixed to write the
profile document, or deleted where it pinned only that),
Null and Default Values.

**Files:**
- Modify: `api/validators.ts:454-506`
  (`validateIdentityEntity`: `assertOnlyKeys(body,
  IDENTITY_BODY_KEYS, 'IdentityEntity')` then the kind
  enum; delete `IDENTITY_PROFILE_KEYS` and the person
  branch; correct the comment at `:524-527`)
- Modify: `shared/types.ts` (delete
  `IdentityProfileFields` `:471-479`;
  `IdentityEntityFields = { kind: 'service' } | { kind:
  'person' }`)
- Modify: `api/mock-data/seed-message-pairs.ts`
  (`identityPersonSeedBody` `:1041-1050` and
  `bootstrapCurrentIdentityBody` `:1052-1070` drop the
  four keys)
- Modify: `tests/member-fixtures.ts` (`seedHumanMember`
  writes no identity profile key), and every test that
  PUTs an identity body with the four keys
  (`grep -rln "team_dimensions" tests/`):
  `tests/api-actor-from-token.test.ts:28`,
  `tests/api-human-members.test.ts:55`, `:119`,
  `tests/api-identities.test.ts`,
  `tests/api-identity-document.test.ts`, and the others the
  grep finds
- Modify: `TODO.md` (close and add, below)
- Regenerate: `web-app/api-documentation/` (the identity
  samples lose `"title":"Admin"`)

- [ ] **Step 1: Write the failing tests:**
  - In `tests/api-identities.test.ts`: 'an identity body
    naming a profile key is refused', one case per key:
    PUT `identities/<self>` `{ kind: 'person', title: 'x' }`
    → 400, error `unexpected key "title" for
    IdentityEntity`; likewise `department`, `strengths`,
    `team_dimensions`.
  - In `tests/mock-data-pairs.test.ts`: 'no seeded
    identity carries a profile key' (no `/identities/` PUT
    body holds any of the four).
- [ ] **Step 2: Run** the edit loop on both — FAIL.
- [ ] **Step 3: Implement;** fix each test the grep names
  to the new truth; regenerate the documentation.
- [ ] **Step 4: TODO.md.** Remove the bullet "The
  membership profile" (`:235-266`). In its place (the
  same slot: after the `2 · II · C1` entry, before
  "Two processes", by the key), add:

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

  Re-check each citation against the tree before writing
  it.
- [ ] **Step 5: Run** the edit loop on the changed test
  files — PASS.
- [ ] **Step 6: Commit** `Reduce the identity to its
  kind` (validator, types, seed, fixtures, tests, docs
  samples, and the TODO.md close and entry, one commit:
  the item closes in the commit that lands its last
  behavior). Run `./bin/test validate --syntax`, then
  `./bin/test validate` — PASS.

### Task 11: The documents

Implementer: coder (prose this plan names). Reviewer:
coder. Commandments: V Clarity, III Uniformity.
Abominations: Obscurity, Foreign Tongues.

**Files and content:**
- `API.md`: `## Conditional classes` (`:361-441`) — the
  profile PUT under `required`, its DELETE under
  `optional`; `**Membership statement.**` (`:501-520`) —
  human lands four documents, body `profile:`; the
  organization-nest read paragraph (`:598-616`) — `profile`
  joined for an organization admin; `## QUERY`'s
  memberships row (`:344`) — "a person's profile title and
  department, only for an organization admin" (drop "only
  on accepted seats"); a `**Membership profile.**`
  paragraph: the route, the three verbs, statuses, admin
  only, decisions 5, 6, 8.
- `ARCHITECTURE.md` `## Identity and memberships`
  (`:610-666`): the identity document is `{ kind }`; the
  profile is the organization's, beside the membership;
  it outlives the seat and the PII; admin-only.
- `SCHEMA.md`: confirm Task 5's fence prose; the profile's
  stored path and name beside PII's.
- `TEST-PLAN.md`: G11's pin (`:6094`, the
  `fillHumanMemberProfile` test is gone; the title badge
  comes from the roster's join), G19's 403 rows (`:6630`,
  add the profile route), G21's pin (`:6677`, the profile
  PUT), the session-role note (`:6048-6053`), AA5's pin
  (`:871`, the statement lands four), AA9 (`:968`), and a
  new case beside G21: the edit at Stark leaves Wayne's
  profile, Pin `tests/browser/membership-profile.test.ts`.
- Stale comments: `api/routes.ts:500-503` and `:2593-2595`
  and `api/validators.ts:513-516` (they name
  `organizations/:id/members/:id` and
  `postMembershipDocumentOp`, neither of which exists);
  `shared/types.ts:466-479`'s neighbours (the profile no
  longer rides the identity);
  `client/members.ts:112-114` and `client/admin.ts:43-46`
  ("grant order" uses the noun: "seating order").

- [ ] **Step 1:** Edit each; re-check every `file:line`
  cited against the tree.
- [ ] **Step 2: Commit** `Document the membership profile`
  (`.md` files), then `Correct comments the profile made
  stale` (code comments). Run `./bin/test validate
  --syntax` after each, then `./bin/test lint` — PASS.

### Task 12: Whole-branch review

Reviewer: architect, given the spec, this plan, and
`git diff master...membership-profile`. It checks every
decision and approved call against the code, the Review
Focus, and the Global Constraints. Each fix is a
`fixup!` commit of the task commit it corrects, written by
the type that wrote that task, then re-reviewed by a
coder on the fix diff alone.

---

## Gates and landing

1. **Squash.** `GIT_SEQUENCE_EDITOR=: git rebase -i
   --autosquash master` folds every `fixup!` into its task
   commit. The squashed branch holds, on top of master
   `3cb7522b4` (rebase again first if master moved):
   the two spec commits (`Design a profile for each
   membership`, `Record the operator's approval of the
   design`), `Plan the membership profile`, then one
   commit per concern listed in Tasks 1-11, in task order
   (about seventeen). A rename stays its own commit. This
   is the shape recent merges keep: the spec, plan, and
   feature commits of `2b31729b2` and `13baae05b` stay
   linear under the merge.
2. **Layer 1:** `./bin/test validate` — PASS.
3. **Postgres:** `./bin/test postgres` — PASS (the fence
   on Postgres; not part of validate). Report if Docker or
   127.0.0.1:5432 is unavailable.
4. **Layer 2:** `./bin/test validate browser` — PASS,
   `tests/browser/membership-profile.test.ts` included.
   Report if Chrome is unavailable.
5. Stop at a squashed, Layer-1-green branch and report its
   name. Merging is the operator's: when asked, the master
   session runs `git merge --no-ff membership-profile`
   with subject `Give each membership its own profile`
   and a body that says why and what changed. Landing
   needs a wipe and reseed (decision 14).

## Planner's calls

1. **Admin-only at the gate.** `MEMBER_VERBS`'s
   `/organizations/:id` row prefix-matches GET and QUERY,
   so "no `MEMBER_VERBS` row" (decision 4) alone admits a
   member's GET. `isPermitted` skips that row for the
   profile path, as it already does for the `invitations`
   collection. The handler checks no role (validators at
   the gate). The generated documentation's tier follows.
2. **Status order.** 428 at the gate (presence), then
   the handler's 404 and 409, then the statement's 412.
   RFC 9110 §13.2.1: a precondition is ignored when the
   answer without it would be neither 2xx nor 412, as
   AGENTS.md states for an absent work order.
3. **DELETE edges** are the gate's DELETE table, as for
   every DELETE: never written 404, a tombstone 204
   storing nothing. Decision 3's 412 on a stale `If-Match`
   holds on a live head, and Task 3 pins it there.
4. **Names.** Table `membership_profile` (GET 410
   `Gone: membership_profile/<name>`); stored name
   `'profile'`; `HumanMemberEntity` becomes
   `MembershipProfileEntity` (its id the membership name),
   `validateHumanMemberEntity` becomes
   `validateMembershipProfileEntity`, `HumanProfile`
   becomes `MembershipProfile` (decision 11);
   `IdentityProfileFields` and `IDENTITY_PROFILE_KEYS` go
   with the identity's profile. No `MembershipProfileFields`
   alias: `Omit<MembershipProfileEntity, 'id'>`, the form
   the code already writes.
5. **Task 1's deletion.** The retired family's dead
   validator and op twin the renamed validator
   byte-for-byte and would keep a second name for one
   thing; their tests pin only that twinning.
6. **The fence.** The view is renamed
   `fa_erasure_deletes` (it holds two kinds of erasure)
   and gains a `name` column; the policy matches the name
   on both sides because transition pairs share the
   profile's path. The mirror is `isErased`. Spec pointer
   corrected: SCHEMA.md holds no EXPLAIN pins; the one
   plan pinned under the policy is
   `tests/pg-fence.test.ts:1965`, and Task 5 adds its twin.
   `tests/store-acceptance.ts` runs as the owner and
   cannot prove hiding, so the Postgres proof is in
   `pg-fence`.
7. **The roster's join switch** is
   `ProfileJoin = 'joined' | 'omitted'`, chosen from the
   caller's roles by `profileJoinFor`; `memberNamesOf`
   serves names only and passes `'omitted'`. No empty-roles
   sentinel. The join reads by `(path, 'profile')` and
   checks no identity kind.
8. **A removed seat's profile is searchable** by an
   organization admin. Decisions 8 and 9 serve it on the
   `?state=removed` view, and a QUERY matches what its GET
   serves; the old pin 'an admin cannot match a removed
   member's profile title' pinned the retired
   accepted-only read and flips to the new truth.
9. **The detail page holds its read.** `getHumanMember`
   returns the member with the profile's `Latch` from the
   same read; the save uses it, never a re-read (decision
   12), so an edit formed from a stale read is 412, not a
   silent overwrite.
10. **`team_dimensions: {}`** when the Members page creates
    a profile for a seat that had none: the page has no
    scores to send, and `{}` is "no scores", the same
    value the Create dialog writes
    (`humanMemberCreationFromDraft`), never a fabricated
    score.
11. **The statement's profile stores `id`** (the
    membership name), as the route's PUT stores it, so a
    GET of either serves the same shape.
12. **The seed** lands profiles in the wave after the
    memberships and identities, because the handler reads
    both. Mock count 2553 → 2565; bootstrap 8 → 9.
13. **Order.** The route lands before the seed, so the API
    documentation check is red for exactly one task (Task
    3 to Task 4). The client moves (Task 8) before the
    identity refuses its keys (Task 10), so the Members
    page never reads an empty profile on the branch.
14. **TODO.** "The membership profile" closes in Task 10's
    commit, its last behavior; the invitee's read enters
    there at `2 · V · C2`: shipped display a user meets
    wrong (tier 2), clarity, one spec. It takes its
    parent's slot in `## Critical product path`.
15. **The trailer** is the one this plan's brief fixes,
    `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
