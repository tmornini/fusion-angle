# Assigned Workbox Pool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A step's roster routes its work: a member sees in
Available, and may claim, only work at a step whose rule admits
them, and the server refuses every other claim, and every create
that claims, with 403.

**Architecture:** One pure function in `shared/`, `mayClaim`,
judges a claimant at a step from the work order's own graph, the
organization's current members, and the claimant's admin role.
The server reads the accepted memberships and judges at the claim
(a new step in `workOrderOperation`, after its 428, before its
412s) and at a three-birth create; the seed, the client's create,
the lists, the box, and next-work ask the same function to
predict.

**Tech Stack:** Deno 2.9.8, TypeScript (`deno.json` strict,
`noUncheckedIndexedAccess`), `@std/assert`, the in-memory
backend for Layer 1, Chrome for Layer 2.

**Spec:** `docs/superpowers/specs/assigned-workbox-pool-design.md`

## Global Constraints

- Every path below is relative to the worktree
  `/Users/tmornini/code/fusion-angle/.worktrees/assigned-workbox-pool`.
- Sandbox accommodation, before any `deno` or `./bin/test`:
  `export DENO_DIR="$TMPDIR/deno-dir"` and
  `export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"`.
- The per-test edit loop, `TEST` naming one file
  (`tests/tz/` files take `TZ=Pacific/Honolulu`):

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

  Below, "run `NAME`" means this command on `tests/NAME.test.ts`.
- `git commit` in this worktree runs outside the Claude Code
  sandbox (the sandbox refuses the worktree's index lock).
- Every commit message is one present-tense imperative subject
  of about 50 characters, a blank line, then exactly:

  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_011JnmyCmKhE48jw6Qv4NkFb
  ```

- After each commit run `./bin/test validate --syntax`; red →
  fix, `git commit --amend --no-edit`, run it again.
- A task that changes the seed, the API documentation story,
  or its answers runs `./bin/generate-api-documentation` and
  commits `web-app/api-documentation/` with it.
- 78-character lines in code and scripts, 4-space indent, no
  inline styles. Prose says "organization admin", never bare
  "admin"; the role string `'admin'` stays.
- A test changes its subject, never its assertion. Where a
  literal in an assertion names the subject (an id, a holder),
  it follows the subject, and the task says so. The one
  exception is the design's: Task 8's four browser waits,
  whose covenant the new truth replaces.
- The 403 body text: `work order is not assigned to you`
  (server). The page's copy: `Not assigned to you` (claim
  place) and `This work order is not assigned to you` (toast).
- Token fixtures mint the `admin` role for
  `'XXZruirZyAOoRpNxaDnpSA'` alone (`fixtureRoles`,
  `tests/token-fixtures.ts:22-28`); every other fixture token is
  a member, whatever its seat's type.

## Review Focus

1. A member removed from the organization, whose access token
   is still valid, claims at a step that lists them: 403, the
   rule reads memberships, not the token. Test: Task 6.
2. A holder whose claim survived a move onto a step that does
   not list them resends that claim: 403, nothing lands. Test:
   Task 6.
3. An AI seat named only in `agentIds` claims with its own
   token: 200. Test: Task 6.
4. A refused creator resends the identical three-birth create:
   403 again, never 409, nothing stored. Test: Task 7.
5. A search answer's rows split by the rule, with the current
   members of the last full read: a matched row at a step that
   does not admit me is in no list. Test: Task 8.

---

## File Structure

| File | Responsibility | Task |
|---|---|---|
| `shared/step-claimants.ts` (new) | `Claimant`, `mayClaim`: the rule | 1 |
| `api/validators.ts` | create body: two births or three, third `'claimed'` | 2 |
| `api/work-order-version.ts` | `createdVersion`: claim only from a third birth | 2 |
| `client/admin.ts` | `currentMemberIdsOf(seats)` | 4 |
| `client/work-orders-mutations.ts` | create sends the claim birth where the rule admits | 4 |
| `web-app/app/workbox-claimant.ts` (new) | `claimantOf(ctx)`, the toast copy | 4, 9 |
| `web-app/app/work-order-creation.ts` | reads seats, passes the claimant | 4 |
| `api/mock-data/seed-message-pairs.ts` | seeded type, members, claimant; birth choice | 5 |
| `api/mock-data.ts` | membership type from the seed; create roles | 5, 7 |
| `api/memberships.ts` | `currentMemberIdsAt(db, organization)` | 6 |
| `api/routes.ts` | `admitClaimant`, the `admit` step, create gate | 2, 6, 7 |
| `web-app/app/workbox-inbox-rows.ts` | rows carry `currentMemberIds` | 8 |
| `web-app/app/presenters/workbox-inbox.ts` | partition by the rule | 8 |
| `web-app/workbox/index.ts` | lists from the rule; create's 403 toast | 8, 9 |
| `web-app/app/presenters/workbox-detail.ts` | "Not assigned to you" | 9 |
| `web-app/workbox/work-order-box.ts` | box reads seats, asks the rule, 403 toast | 9 |
| `web-app/app/workbox-next.ts` | `stepIsMine` and its comment go | 9 |
| `web-app/app/api-documentation-story.ts` | claim sample's subject | 3 |
| `tests/browser/onboarding-review.ts` (new) | `submittedToReview`, moved; `listTheCallerAtReview` | 3 |
| `web-app/app/api-documentation-answers.ts` | the claim's and create's 403 | 10 |
| ARCHITECTURE.md, API.md, TEST-PLAN.md, TODO.md | as each task says | 6–10 |

---

### Task 1: The rule

**Files:**
- Create: `shared/step-claimants.ts`
- Test: `tests/step-claimants.test.ts`

**Interfaces:**
- Consumes: `GraphNode`, `Id` from `shared/types.ts`.
- Produces:

  ```ts
  export type Claimant = {
      readonly identityId: Id;
      readonly isOrganizationAdmin: boolean;
  };
  export function mayClaim(
      nodes: readonly GraphNode[],
      nodeId: Id,
      currentMemberIds: ReadonlySet<Id>,
      claimant: Claimant,
  ): boolean;
  ```

- [ ] **Step 1: Write the failing tests.** One `GraphNode` builder
  in the file (`step(id, { memberIds, agentIds, isArchive })`,
  every other field fixed). `SARAH`, `LISA`, `GONE` people,
  `AI` an AI seat, `TONY` the caller who is an organization
  admin; `current = new Set([SARAH, LISA, AI, TONY])`.

  ```ts
  'a current member the step names in memberIds may claim'
      mayClaim([step('s', { memberIds: [SARAH] })], 's',
          current, member(SARAH)) === true
  'a person who has left may not claim where they are named'
      mayClaim([step('s', { memberIds: [GONE] })], 's',
          current, member(GONE)) === false
  'an AI seat named in agentIds may claim'
      mayClaim([step('s', { memberIds: [LISA], agentIds: [AI] })],
          's', current, member(AI)) === true
  'an id named nowhere may not claim'
      mayClaim([step('s', { memberIds: [SARAH] })], 's',
          current, member(LISA)) === false
  'an organization admin is refused where a current person'
      + ' is listed'
      mayClaim([step('s', { memberIds: [SARAH] })], 's',
          current, admin(TONY)) === false
  'an organization admin stands in where the step lists'
      + ' nobody, only the departed, or the departed and an AI'
      for memberIds/agentIds of [], [GONE], [GONE]+agentIds [AI]:
          mayClaim(..., admin(TONY)) === true
          mayClaim(..., member(LISA)) === false
  'an organization admin stands in at a node the graph no'
      + ' longer holds; a member does not'
      mayClaim([], 'gone', current, admin(TONY)) === true
      mayClaim([], 'gone', current, member(SARAH)) === false
  'no one may claim at an archive step'
      mayClaim([step('a', { memberIds: [SARAH],
          isArchive: true })], 'a', current, member(SARAH)) === false
      same graph, admin(TONY) === false
  'a listed organization admin claims like any listed member'
      mayClaim([step('s', { memberIds: [SARAH, TONY] })], 's',
          current, admin(TONY)) === true
  ```

  `member(id)` and `admin(id)` build `Claimant`s with
  `isOrganizationAdmin` false and true.

- [ ] **Step 2: Run `step-claimants`.** Expected: FAIL, module
  `shared/step-claimants.ts` not found.

- [ ] **Step 3: Implement `mayClaim` in `shared/step-claimants.ts`.**
  `agentIds` absent means none. Order: an archive node refuses
  everyone; a claimant named in `memberIds` or `agentIds` and in
  `currentMemberIds` is admitted; otherwise an organization
  admin is admitted where no id in the node's `memberIds` (none,
  for an absent node) is in `currentMemberIds`. A module comment
  states the rule's three lines and why rule 3 counts
  `memberIds` only (design, "Why rule 3 counts"). No import from
  `api/`.

- [ ] **Step 4: Run `step-claimants`.** Expected: PASS.

- [ ] **Step 5: Commit.**

  ```bash
  git add shared/step-claimants.ts tests/step-claimants.test.ts
  git commit  # Add the rule for who may claim a step
  ```

---

### Task 2: A create born with two births

**Files:**
- Modify: `api/validators.ts:3530-3542`
  (`validateWorkOrderCreateBody`)
- Modify: `api/work-order-version.ts:118-153` (`createdVersion`)
- Modify: `api/routes.ts:1711-1720` (the comment above
  `postWorkOrderCreationOp`: "its three births (start,
  post-start, and the creator's claim)" becomes "its two births,
  start and post-start, and the creator's claim when the body
  carries a third")
- Test: `tests/api-work-orders-create.test.ts`
- Subjects: `tests/derive-states-union.test.ts:378`,
  `tests/drift-states.test.ts:896, 941, 978`

**Interfaces:**
- Produces: a create body with two births creates the work
  order with no `claim`; `createdVersion`'s `births` reads
  `births[2]` as optional.

- [ ] **Step 1: Write the failing tests** in
  `tests/api-work-orders-create.test.ts`, with that file's own
  body builder and `DEV_TOKEN`:

  ```ts
  'a create with two births is born unclaimed'
      POST states [NODE_START, NODE_MIDDLE], two ids, two ats
      status === 201
      head GET: body has no 'claim' key;
          events.map(e => e.state) equals [NODE_START, NODE_MIDDLE]
  'a third birth other than claimed is 400 and stores nothing'
      states [NODE_START, NODE_MIDDLE, 'claim_released'] → 400;
      GET of the id → 404
  'one birth or four is 400'
      states [NODE_START] → 400;
      states [NODE_START, NODE_MIDDLE, 'claimed', 'claimed'] → 400
  ```

- [ ] **Step 2: Run `api-work-orders-create`.** Expected: FAIL,
  the two-birth create answers 400 ("expects exactly three").

- [ ] **Step 3: Implement.** `validateWorkOrderCreateBody`: the
  three arrays have one length, 2 or 3, else 400
  `'WorkOrderCreateBody expects two or three state events'` +
  the existing counts suffix; a third state other than
  `'claimed'` is 400
  `"WorkOrderCreateBody.states[2] must be 'claimed', got "` +
  the state. `createdVersion` writes `claim` only when
  `births[2]` exists (the key is absent otherwise, as
  `ordered` already treats it). Move the subjects that
  sent a third state other than `'claimed'`:
  `derive-states-union.test.ts:378` `'active'` → `'claimed'`,
  and `drift-states.test.ts:896` `N_FINISH` → `'claimed'`.
  That test keeps three births: its reclaim needs the live
  birth claim its comment at `:875-882` describes. The birth
  states it asserts follow the subject, since the third event
  now records `'claimed'` where it recorded `N_FINISH`:
  `:941` becomes `[N_START, N_MIDDLE, 'claimed', 'claimed',
  'claim_released']` and `:978` becomes `[N_START, N_MIDDLE,
  'claimed', 'claimed', 'claim_released', 'claimed']`.

- [ ] **Step 4: Run** `api-work-orders-create`,
  `work-order-version`, `derive-states-union`, `drift-states`,
  `api-work-orders-create-instance`. Expected: PASS.

- [ ] **Step 5: Commit.**

  ```bash
  git add api/validators.ts api/work-order-version.ts \
      api/routes.ts tests/api-work-orders-create.test.ts \
      tests/derive-states-union.test.ts tests/drift-states.test.ts
  git commit  # Accept a work-order create with two births
  ```

---

### Task 3: Move test subjects to claimants the rule admits

Every edit here is green on today's code and keeps every
assertion. The list is complete for what a prototype of the
gates turned red on 2026-12-12: the memory suite, less the CLI
files that need a git checkout, which this unit does not touch,
and the whole browser suite. Task 2, Task 4, and Task 8 own the
other reds they name.

The moves:

- **M1, list them:** the node a work order is born at, and any
  node a test claims at, names in `memberIds` every identity the
  file creates or claims as there; a graph with `nodes: []` gains
  that one node (`isCreate: false`, `isArchive: false`, no
  attributes). An AI identity goes in `agentIds`. Each named
  identity is one the file already seats.
- **M2, a working step:** a node a work order is born at or
  claimed at that is `isArchive: true` becomes
  `isArchive: false`.
- **M3, a claimed seed:** a seeded subject whose birth claim the
  rule drops becomes a Lead-to-Close work order, whose creator
  Lisa Wang is listed at Inbound Triage.

**Files (Layer 1, first commit):**

| File | Move |
|---|---|
| `tests/api-work-order-claim.test.ts:96-103` | M1: `graphJson()` gains node `N_CREATE` naming `'XXZruirZyAOoRpNxaDnpSA'`, `OTHER`, `PRIOR_HOLDER` |
| `tests/api-work-order-release.test.ts:87-94` | M1: same node, naming `'XXZruirZyAOoRpNxaDnpSA'` and `OTHER` |
| `tests/api-work-orders-create-instance.test.ts:102-121` | M1: `nodeJson` takes `memberIds`; `NODE_STEP` names `ADMIN` and `MEMBER` |
| `tests/api-work-orders-query.test.ts:198-208, 457-485` | M1: `seedOrder`'s node names `ADMIN_IDENTITY` and `MEMBER_IDENTITY`; `seedOrderBy(w, token, creatorId: Id, slot: 'memberIds' \| 'agentIds')` gains a node at its `births[1]` naming the creator in that slot; the AI test passes `AI_IDENTITY, 'agentIds'` |
| `tests/api-organization-isolation.test.ts:365-373, 551` | M1: `workOrderBody(organization, identity)`; its graph gains node `WO_CREATE_NODE` naming `identity` |
| `tests/api-work-order-document.test.ts:100-106` | M2: `NODE_FINISH` (`'Done'`) `isArchive: false` |
| `tests/derive-states-union.test.ts:354-379` | M1: `workOrderBody` takes the creator; its graph gains node `'n-middle'` naming `fx.adminA` |
| `tests/derive-states-work-orders.test.ts:137-145` | M1: `workOrderFlowGraph` gains `N_START` and `N_MIDDLE`, each naming `ADMIN_A` |
| `tests/drift-phase15-cores-parity.test.ts:172-178` | M2: `N_FINISH` `isArchive: false` |
| `tests/drift-work-orders.test.ts:164-185` | M2 and M1: `N_FINISH` `isArchive: false`; `N_MIDDLE` and `N_FINISH` name `'XXZruirZyAOoRpNxaDnpSA'` and `MEMBER_B` |
| `tests/drift-states.test.ts:382-388, 404-420` | M3: case 2's work-order entry is `buildLeadToCloseWorkload().workOrders[0]!.id`; its trace reads `buildLeadToCloseWorkload().stateEvents` |
| `tests/workbox-inbox.test.ts:108-128, 288` | M1: `buildLinearGraph(middleMemberIds: readonly Id[])`; every caller passes `[DEMO]`, 'another member's live claim is omitted' passes `[DEMO, otherId]` |
| `tests/mock-data-pairs.test.ts:728` | M3: `firstWorkOrder = buildLeadToCloseWorkload().workOrders[0]!` |
| `tests/mock-data-pairs.test.ts:1240-1275` | M3: the path names `pJ3ifccWP7aUR3G66Wv8Dg` (Negotiation, under Lisa Wang's lapsed birth claim); the token is Sarah Chen's, `'MQFcPtrZPIGjMCRAXtZUnA'`, whom Negotiation lists; the expired claim's member literal follows the subject to `'RPzLGrWcstxLaHoBcViPLQ'`; the `['claim_expired', 'claimed']` assertion stands |
| `web-app/app/api-documentation-story.ts:1359-1361, 2350-2355` | `LAPSED_CLAIM_WORK_ORDER_ID` becomes `REVIEW_WORK_ORDER_ID = seededWorkOrderId('HxoTWjMKYqZWVZZGzxYjXA')`, comment "At Review, which lists the story member, with no live claim."; the claim and release samples use it |

**Files (Layer 2):** planned here, run in Task 11. A second
commit moves, unchanged, `submittedToReview` and `workOrderOf`
from `tests/browser/workbox-transition.test.ts:58-100` into a
new `tests/browser/onboarding-review.ts`, with the four
constants at `:30-41` they read (`ONBOARDING_FLOW_ID`,
`SUBMIT_EDGE_ID`, `COMPANY_NAME_ID`, `CONTACT_EMAIL_ID`) and
their comments, exported; the test file imports all six. The
`export` keywords and the imports are the least a move needs,
so this commit changes no body and keeps AGENTS.md's rule
against moving and changing content in one commit. A third
commit makes these moves:

| File | Move |
|---|---|
| `tests/browser/onboarding-review.ts` | gains `listTheCallerAtReview(ctx)`: reads `getFlowGraph(ctx, ONBOARDING_FLOW_ID)` and `putFlow`s it back, as `removeState` in `flow-stats.test.ts:985-1000` does, with `ctx.identity.id` appended to Review's (`'xmghdGZDgLKilxByetrBoA'`) `memberIds`. A work order keeps the graph it was born with, so it lists the caller only on work orders created after it. `submittedToReview`'s comment loses "where the admin is not on the roster" |
| `tests/browser/workbox-transition.test.ts:327-330, 539-544` | 'a transition to a step that lists me keeps the box' and `openClaimedReview` call `listTheCallerAtReview(ctx)` before `submittedToReview(ctx)`: the admin's claim at Review is then one the rule admits |
| `tests/browser/workbox-box.test.ts:455-483, 633-652, 807-821` | Sarah Chen claims at Data Capture, which does not list her: the other member becomes Marcus Johnson (`'marcus@acmecorp.com'`, a file constant `DATA_CAPTURE_MEMBER_EMAIL`), whom Data Capture lists; rename `sarah`/`sarahCtx` and the comments |
| `tests/browser/workbox-box.test.ts:776-778` | 'a pills repaint keeps the page where it is': `await page.setViewport(VIEWPORT.width, 400, false)` before `openWorkbox`, so the admin's shorter Available still scrolls the pills above the window |
| `tests/browser/flow-stats.test.ts:792-815` | `claimBehindThePage` claims as Marcus Johnson, not Sarah Chen; the comment on `DATA_CAPTURE` reads "available to the members Data Capture lists" |
| `tests/browser/flow-stats.test.ts:879-919, 940-966` | `completeAlong(admin, reviewer, flowId, edges)`: at Review (`workOrder.nodeId === 'xmghdGZDgLKilxByetrBoA'`) the claim, the instance read, and the transition go as `reviewer`, Sarah Chen's context; every other step as `admin`; the caller mints `reviewer` with `organizationToken(sarah.id, STARK_ORGANIZATION)` |
| `tests/browser/workbox-search.test.ts:40, 191-195` | `NOT_CAPTURED = 'FCEBEWzmelSFTOlqcZsbdQ'` (Decision, which lists nobody, so the organization admin may claim it). 'the search narrows both lists' first calls `listTheCallerAtReview(ctx)` and `submittedToReview(ctx)`: a row at Review that "capture" does not match stays in the admin's Available once `NOT_CAPTURED` is claimed |
| `tests/browser/workbox-pills.test.ts` | none: the admin's Available keeps Decision's work order, a second flow |

The prototype ran these moves against the gates and the new
Available: the four files above passed, 69 tests. Four waits
in `workbox-transition.test.ts` change with Task 8, not here
(see there).

- [ ] **Step 1: Make the Layer 1 moves** in the table.
- [ ] **Step 2: Run every Layer 1 file in the table**, then
  `api-documentation-story`, `api-documentation-answers`,
  `api-documentation-tier`, `api-documentation-determinism`.
  Expected: PASS on today's code.
- [ ] **Step 3: Regenerate** with
  `./bin/generate-api-documentation`.
- [ ] **Step 4: Commit.**

  ```bash
  git add tests/api-work-order-claim.test.ts \
      tests/api-work-order-release.test.ts \
      tests/api-work-orders-create-instance.test.ts \
      tests/api-work-orders-query.test.ts \
      tests/api-organization-isolation.test.ts \
      tests/api-work-order-document.test.ts \
      tests/derive-states-union.test.ts \
      tests/derive-states-work-orders.test.ts \
      tests/drift-phase15-cores-parity.test.ts \
      tests/drift-work-orders.test.ts tests/drift-states.test.ts \
      tests/workbox-inbox.test.ts tests/mock-data-pairs.test.ts \
      web-app/app/api-documentation-story.ts \
      web-app/api-documentation
  git commit  # Move test subjects to claimants the rule admits
  ```

- [ ] **Step 5: Move the Review helper**, unchanged;
  `deno check --frozen tests` passes.
- [ ] **Step 6: Commit.**

  ```bash
  git add tests/browser/onboarding-review.ts \
      tests/browser/workbox-transition.test.ts
  git commit  # Move the Review helper beside the browser tests
  ```

- [ ] **Step 7: Make the Layer 2 moves**; `deno check --frozen
  tests` passes.
- [ ] **Step 8: Commit.**

  ```bash
  git add tests/browser/onboarding-review.ts \
      tests/browser/workbox-box.test.ts \
      tests/browser/flow-stats.test.ts \
      tests/browser/workbox-transition.test.ts \
      tests/browser/workbox-search.test.ts
  git commit  # Move browser subjects to claimants the rule admits
  ```

---

### Task 4: The client's create asks the rule

The design puts the create's birth choice with the page; it
lands before the create gate because `createWorkOrderFromFlow`
sends three births today, and every test that creates through
it as an unlisted member would turn red at Task 7.

**Files:**
- Modify: `client/admin.ts` (beside `getOrganizationSeats`)
- Modify: `client/work-orders-mutations.ts:84-90, 127-185`
- Create: `web-app/app/workbox-claimant.ts`
- Modify: `web-app/app/work-order-creation.ts:24-58`
- Test: `tests/adapters-work-orders.test.ts` (and its direct
  `postWorkOrderCreation` call at `:595-620`, which passes the
  two new fields)

**Interfaces:**
- Consumes: `mayClaim`, `Claimant` (Task 1).
- Produces:

  ```ts
  // client/admin.ts
  export function currentMemberIdsOf(
      seats: readonly HttpMessage<MembershipReadEntity>[],
  ): ReadonlySet<Id>;   // each seat's identity_id
  // client/work-orders-mutations.ts, on WorkOrderCreation
  readonly currentMemberIds: ReadonlySet<Id>;
  readonly claimant: Claimant;
  // web-app/app/workbox-claimant.ts
  export function claimantOf(ctx: RequestContext): Claimant;
  ```

  `claimantOf`: `identityId` is `ctx.identity.id`;
  `isOrganizationAdmin` is
  `projectClaimRolesForOrganization(ctx.identity.roles,
  activeOrganization(ctx)).includes('admin')`, as
  `web-app/records/record-panel.ts:173-179` reads roles.

- [ ] **Step 1: Write the failing tests** in
  `tests/adapters-work-orders.test.ts`, on a flow whose
  post-start step lists one seated member `LISTED`, with a
  second seated member `UNLISTED`:

  ```ts
  'a create claims for a creator the post-start step lists'
      createWorkOrderFromFlow as LISTED; read it back:
      isClaimedAndUnlapsed(wo.claim) === true
      wo.claim.memberId === LISTED
  'a create by a creator the rule refuses is born unclaimed'
      createWorkOrderFromFlow as UNLISTED; read it back:
      isClaimedAndUnlapsed(wo.claim) === false
      its versions' events: two, [start, post-start]
  ```

- [ ] **Step 2: Run `adapters-work-orders`.** Expected: FAIL,
  the unlisted creator's work order is claimed.

- [ ] **Step 3: Implement.** `postWorkOrderCreation` sends
  `stateEventIds`, `stateEventAts`, and `states` of three
  births when `mayClaim(graph.nodes, postStartNodeId,
  creation.currentMemberIds, creation.claimant)`, else the first
  two; its comment says so. `createWorkOrderFromFlow` reads
  `getOrganizationSeats(ctx)` in its `Promise.all` and passes
  `currentMemberIdsOf(seats)` and `claimantOf(ctx)`.

- [ ] **Step 4: Run** `adapters-work-orders`, `workbox-inbox`,
  `api-flows-get-reassembly`. Expected: PASS.

- [ ] **Step 5: Commit.**

  ```bash
  git add client/admin.ts client/work-orders-mutations.ts \
      web-app/app/workbox-claimant.ts \
      web-app/app/work-order-creation.ts \
      tests/adapters-work-orders.test.ts
  git commit  # Send the claim birth only where the rule admits
  ```

---

### Task 5: The seed's birth choice

**Files:**
- Modify: `api/mock-data/seed-message-pairs.ts:887-911`
  (`workOrderCreateSeedBody`), `:1348-1352` (the membership
  type ternary)
- Modify: `api/mock-data.ts:613-616` (the same ternary)
- Test: `tests/work-order-history-oracle.test.ts`

**Interfaces:**
- Consumes: `mayClaim`, `Claimant` (Task 1).
- Produces, in `api/mock-data/seed-message-pairs.ts`:

  ```ts
  export function seededMembershipTypeOf(
      identityId: Id,
  ): 'admin' | 'member';    // 'admin' for XXZruirZyAOoRpNxaDnpSA
  export function seededStarkMemberIds(): ReadonlySet<Id>;
  export function seededClaimantOf(identityId: Id): Claimant;
  ```

  `seededStarkMemberIds` is the people `seatOrganizationsOf`
  seats at `STARK_ORGANIZATION`. The rehearsal lands those
  memberships before its creates (`api/mock-data.ts:607-690`
  before `:1102`); the AI seats land after them, and cannot
  change a person's judgment (rule 2 asks for the creator,
  rule 3 counts `memberIds`). Both membership loops take their
  type from `seededMembershipTypeOf`.

- [ ] **Step 1: Rewrite the covenant** in
  `tests/work-order-history-oracle.test.ts`. For each fixture
  key, `admitted` is `mayClaim(graph.nodes, rows.at(-2)!.state,
  seededStarkMemberIds(), seededClaimantOf(rows.at(-1)!.member_id))`,
  the graph read with `asWorkOrderFlowGraph` from the work
  order's row in `buildWorkOrders()` or
  `buildLeadToCloseWorkload().workOrders`.

  ```ts
  'every seeded work order keeps its history, born with its'
      + ' claim where the rule admits its creator'
      actual equals expectedEvents(rows, admitted)
      // the claim birth inserted only when admitted
  'every seeded history holds one claimed birth, at its second'
      + ' event, exactly where the rule admits its creator'
      births.length === (admitted ? 1 : 0)
      admitted → births[0]!.at === rows.at(-2)!.at
      across the fixture, some keys admitted and some not
  ```

  `tests/fixtures/work-order-histories.json` holds no claim
  rows (the claim birth is synthesized in `expectedEvents`), so
  it is not re-pinned.

- [ ] **Step 2: Run `work-order-history-oracle`.** Expected:
  FAIL, 45 Customer Onboarding and layout histories carry a
  claimed birth.

- [ ] **Step 3: Implement.** `workOrderCreateSeedBody` asks
  `mayClaim` with the row's `flow_graph` nodes, `trace[1]`'s
  state, `seededStarkMemberIds()`, and
  `seededClaimantOf(trace[0]!.member_id)`; admitted, it sends
  today's three births, else the first two. Its comment names
  the rule.

- [ ] **Step 4: Run** `work-order-history-oracle`,
  `mock-data-pairs`, `drift-states`, `api-documentation-story`,
  `api-documentation-answers`, `api-documentation-tier`,
  `api-documentation-determinism`. Expected: PASS;
  `EXPECTED_MESSAGE_PAIR_COUNT` stays 2565.

- [ ] **Step 5: Regenerate** with
  `./bin/generate-api-documentation` (the create sample now
  carries two births).

- [ ] **Step 6: Commit.**

  ```bash
  git add api/mock-data/seed-message-pairs.ts api/mock-data.ts \
      tests/work-order-history-oracle.test.ts \
      web-app/api-documentation
  git commit  # Seed each birth claim the rule admits
  ```

---

### Task 6: The claim gate

**Files:**
- Modify: `api/memberships.ts` (beside
  `organizationMembershipHeads`)
- Modify: `api/routes.ts:1821-1880` (`workOrderOperation` and
  its comment), `:1890-1930` (claim), `:1938-1955` (release),
  `:2354-2370` (binding)
- Modify: `API.md:724-736`
- Test: `tests/api-work-order-claim-assignment.test.ts` (new)

**Interfaces:**
- Consumes: `mayClaim` (Task 1).
- Produces:

  ```ts
  // api/memberships.ts: the accepted memberships' identities
  export async function currentMemberIdsAt(
      db: DbAdapter, organizationId: Id,
  ): Promise<ReadonlySet<Id>>;
  // api/routes.ts
  type WorkOrderAdmission =
      (head: WorkOrderVersion) => Promise<void>;
  const ADMIT_EVERY_MEMBER: WorkOrderAdmission;
  async function admitClaimant(
      db: DbAdapter, organization: Id,
      roles: readonly string[], actor: Id,
      nodes: readonly GraphNode[], nodeId: Id,
  ): Promise<void>;  // 403 'work order is not assigned to you'
  ```

  `currentMemberIdsAt` is `organizationMembershipHeads(db,
  organizationId, { kind: 'state', state: 'accepted' })` mapped
  through `membershipOfHead(head).identity_id`. The flow write
  law keeps its own read: it reads inside its transaction,
  batched with the program families, under the organization
  row's hold; the rule reads outside the statement.

  `workOrderOperation` gains `admit: WorkOrderAdmission` after
  `messagePair`, awaited with `head.version` after the 428 and
  before the `'extra'` 412. The claim passes a step that calls
  `admitClaimant(db, organization, roles, actor, nodes,
  head.state)`, with `nodes` the head's graph
  (`asWorkOrderFlowGraph(head.flow_graph,
  'work_orders.flow_graph').nodes`); `admitClaimant` reads
  `roles.includes('admin')` itself. Release and binding pass
  `ADMIT_EVERY_MEMBER`. The comment above `workOrderOperation`
  gains two lines: `admit` judges the caller on the head read,
  after the 428 and before either 412, so a refused caller is
  403 whatever its tag (RFC 9110 §13.2.1).

- [ ] **Step 1: Write the failing tests** in
  `tests/api-work-order-claim-assignment.test.ts`. Seats:
  `'XXZruirZyAOoRpNxaDnpSA'` (Tony, organization admin, by
  `seedCurrentMember`), `SARAH` and `MEMBER` by
  `seedOrganizationMember`, `AI` by `seedAIMember`. Each work
  order is born through `seedCreatedWorkOrder` by a creator its
  step admits, `claim: 'released'`. `removeMember(db, id)` PUTs
  `{ state: 'removed', at: nowUtc() }` to the membership item
  under its ETag, as Tony.

  ```ts
  'an organization admin is refused at a step listing only'
      + ' Sarah, and nothing lands'
      Tony's claim → 403, body error 'work order is not
      assigned to you'; head ETag and versions count unchanged
  'a listed member claims'                       SARAH → 200
  'an AI seat named in agentIds claims with its own token'
      graph memberIds [SARAH], agentIds [AI]; AI's claim → 200
  'where the step lists only a removed person, nobody, or a'
      + ' removed person and a current AI seat, an'
      + ' organization admin claims and a member is refused'
      for each graph: Tony → 200 (fresh work order each);
      MEMBER → 403; third graph: AI → 200
  'at an archive step every claim is refused'
      head moved to an isArchive node by a transition:
      Tony → 403, a listed member → 403
  'an organization admin claims an unplaced head'
      births name a node the graph lacks: Tony → 200,
      MEMBER → 403
  'a refused claim with a stale tag is 403; with no If-Match'
      + ' it is 428'
  'a removed member whose token is still valid is refused'
      SARAH listed, removed after minting her token → 403
  'a holder moved onto a step that does not list them is'
      + ' refused when they resend their claim'
      SARAH claims at a step listing her; she transitions,
      keeping the claim, to a step listing only MEMBER;
      her resent claim → 403, versions count unchanged
  'work under a lapsed claim at a step that lists me is'
      + ' mine to claim'
      at a step naming MEMBER and SARAH, MEMBER claims with an
      expires_at already past (as api-work-orders-query's
      claimBy sets one); SARAH's claim → 200, its version's
      events ['claim_expired', 'claimed']
  ```

- [ ] **Step 2: Run `api-work-order-claim-assignment`.**
  Expected: FAIL, Tony's claim at Sarah's step answers 200.

- [ ] **Step 3: Implement** the Interfaces above. In API.md's
  **Work-order operations**, after "…are 409 from the head.":
  "A claim is refused 403 unless the rule admits the caller at
  the work order's step: a current member the step names in
  `memberIds` or `agentIds`, or an organization admin where
  `memberIds` names no current member; no one at an archive
  step. A claim answers 400, 404, 428, 403, 412, then 409."

- [ ] **Step 4: Run** `api-work-order-claim-assignment` and the
  Layer 1 files of Task 3's table. Expected: PASS. A file found
  red beyond Task 3's list is moved in this commit by the same
  subject rule (M1–M3), and its path joins this commit's
  `git add`.

- [ ] **Step 5: Commit.**

  ```bash
  git add api/memberships.ts api/routes.ts API.md \
      tests/api-work-order-claim-assignment.test.ts
  git commit  # Refuse a claim the step does not assign
  ```

---

### Task 7: The create gate

**Files:**
- Modify: `api/routes.ts:1722-1748` (`postWorkOrderCreationOp`),
  `:4717-4720` (its dispatch)
- Modify: `api/mock-data.ts:1106-1117` (the rehearsal)
- Modify: `API.md:735-736`, `ARCHITECTURE.md:1257-1258`
- Test: `tests/api-work-orders-create.test.ts`

**Interfaces:**
- Consumes: `admitClaimant` (Task 6),
  `seededMembershipTypeOf` (Task 5).
- Produces: `postWorkOrderCreationOp(db, body, actor,
  messagePair, organization, roles: readonly string[])`. With
  three births it calls `admitClaimant(db, org, roles, actor,
  graph.nodes, b.states[1]!)` after the record type's 404 and
  before `runStateWrite`. The dispatch passes `roles`; the
  rehearsal passes `[seededMembershipTypeOf(trace[0]!.member_id)]`.

- [ ] **Step 1: Write the failing tests** in
  `tests/api-work-orders-create.test.ts`, on a graph whose
  post-start node lists one seated member `LISTED`, the
  creator `UNLISTED` seated too:

  ```ts
  'an unlisted creator sending three births is 403 and stores'
      + ' nothing'               403; GET of the id → 404
  'an unlisted creator sending two births creates unclaimed'
      201; the head has no claim; the creator's next claim
      → 403
  'a listed creator sending three births is born claimed'
      201; claim.member_id === LISTED
  'a refused creator resending the same create is 403 again'
      the identical body twice: 403, 403; GET → 404
  ```

- [ ] **Step 2: Run `api-work-orders-create`.** Expected: FAIL,
  the unlisted three-birth create answers 201.

- [ ] **Step 3: Implement** the Interfaces. API.md, after "a
  work order is born by `POST …/work-orders/`": "with two
  births, start and post-start, unclaimed, or a third, the
  creator's claim, state `'claimed'`, which the rule judges at
  the post-start step: refused, 403, and nothing is stored,
  before the statement's 409 and 410." ARCHITECTURE.md:1257:
  "whose `events` are two births — the start node and the
  post-start node — and the creator's claim where the rule
  admits the creator".

- [ ] **Step 4: Run** `api-work-orders-create`,
  `work-order-history-oracle`, `mock-data-pairs`, and the Layer
  1 files of Task 3's table and Task 4's. Expected: PASS. A file
  found red beyond Task 3's list is moved here as in Task 6,
  Step 4, and its path joins this commit's `git add`.

- [ ] **Step 5: Commit.**

  ```bash
  git add api/routes.ts api/mock-data.ts API.md ARCHITECTURE.md \
      tests/api-work-orders-create.test.ts
  git commit  # Refuse a create claiming an unassigned step
  ```

---

### Task 8: Available follows the rule

**Files:**
- Modify: `web-app/app/workbox-inbox-rows.ts`
- Modify: `web-app/app/presenters/workbox-inbox.ts:518-567`
- Modify: `web-app/workbox/index.ts:120, 157-160, 304-344,
  465-472`
- Modify: `ARCHITECTURE.md:1303-1310`, `TEST-PLAN.md:5733-5770`
  (WB20, WB22), `TODO.md:3854-3858` (the coverage bullet)
- Test: `tests/workbox-inbox.test.ts`
- Layer 2: `tests/browser/workbox-transition.test.ts:115,
  284-292, 391-393, 435-451, 590-593` (run in Task 11; lines as
  of `4f4519b1c`, before Task 3's helper move shortens the
  file)

**Interfaces:**
- Consumes: `mayClaim`, `Claimant` (Task 1); `claimantOf`,
  `currentMemberIdsOf` (Task 4).
- Produces:

  ```ts
  export interface InboxRows {   // gains
      currentMemberIds: ReadonlySet<Id>;
  }
  export async function queryInboxRows(
      ctx: RequestContext, text: string,
      memberMap: InboxRows['memberMap'],
      currentMemberIds: ReadonlySet<Id>,
  ): Promise<InboxRows>;
  export function partitionInboxItems(
      workOrders: readonly WorkOrder[],
      activeClaimsByWo: ReadonlyMap<Id, ActiveClaim>,
      currentMemberIds: ReadonlySet<Id>,
      claimant: Claimant,
  ): InboxLists;            // buildInboxItems takes the same
  ```

  `getInboxRows` reads `getOrganizationSeats(ctx)` beside its
  two reads. The partition compares claims and archives with
  `claimant.identityId`, and puts an unclaimed, non-archive
  work order in Available only when `mayClaim(wo.flowGraph.nodes,
  wo.nodeId, currentMemberIds, claimant)`. The page drops
  `currentMemberId` and `requireCurrentMemberId`; `listsFrom`
  and `matchedListsOf` pass `rows.currentMemberIds` and
  `claimantOf(sessionContext())`, so each paint reads the
  token's roles as they now stand; `showMatchedLists` passes
  `all.currentMemberIds`.

- [ ] **Step 1: Write the failing tests** in
  `tests/workbox-inbox.test.ts`. `listsOf` takes the current
  members and the claimant; existing callers pass
  `new Set([DEMO])` and `admin(DEMO)`, true to `fixtureRoles`,
  which mints `DEMO`'s `organizationToken()` as an organization
  admin; 'another member's live claim is omitted' passes
  `new Set([DEMO, otherId])`. The direct call at `:225` becomes
  `buildInboxItems([], new Map(), new Set([DEMO]), admin(DEMO))`.
  `admin(DEMO)` is what keeps 'an unplaced unclaimed head is
  available' (`:403`) and 'an unplaced head renders as a
  degraded row' (`:797`) green: only an organization admin
  may claim an unplaced head. Every other test in the file
  reads the same under it: its available rows sit at
  `N_MIDDLE`, which names `DEMO` (Task 3's M1), and its other
  rows are archived or under a live claim, which no claimant
  changes.

  ```ts
  'a step listing only Sarah is in her Available, not in an'
      + ' organization admin's'
      Sarah's lists: available ids [wo]; Tony as admin: []
  'a step that lists nobody is in an organization admin's'
      + ' Available, not in a member's'
  'where a step lists only a person who has left, an'
      + ' organization admin sees the row and a member does not'
  'a departed person and a current AI seat: an organization'
      + ' admin sees the row, the AI seat sees it, a member'
      + ' does not'
  'work under a lapsed claim at a step that lists me is'
      + ' available to me'
  'a work order born with two births at a step that lists'
      + ' LISTED is in their Available'
      created through POST with two births by an unlisted
      creator, as Task 7's case; partitionInboxItems with
      claimant member(LISTED): available ids [wo]; with the
      creator, member(UNLISTED): []
  'a search answer splits by the rule with the last full'
      + ' read's current members'
      queryInboxRows(ctx, text, memberMap, current):
          rows.currentMemberIds === current (same set);
      a matched row at a step not admitting me: no list holds it
  ```

- [ ] **Step 2: Run `workbox-inbox`.** Expected: FAIL, Tony's
  Available holds Sarah's row.

- [ ] **Step 3: Implement** the Interfaces. ARCHITECTURE.md's
  paragraph becomes: "The workbox inbox is personal and
  assigned. `buildInboxItems` takes the current members and the
  claimant and splits heads into available-to-me, claimed-by-me,
  and archived-by-me. Available holds an unclaimed work order
  only where `mayClaim` (`shared/step-claimants.ts`) admits me:
  its step names me, or, for an organization admin, names no
  current person. Another member's live claim is omitted.
  Another member's archive is omitted. Reads stay all-see-all:
  every member reads every work order." WB20: "any node" →
  "at a step where I may claim", pins the new test names. WB22:
  four parameters, `(workOrders, activeClaimsByWo,
  currentMemberIds, claimant)`. TODO.md: remove the bullet
  "Available listing a work order whatever its node's members".

- [ ] **Step 4: Run** `workbox-inbox`, `presenter-workbox-inbox`,
  `presenter-workbox-pills`, `workbox-next`. Expected: PASS.

- [ ] **Step 5: Change the four browser waits** the design
  names (Verification): each sends a row on to Review, which
  does not list the admin, and waited for it in my Available.
  They wait instead for the row leaving my lists. Above
  `BOX_EMPTY` (`:115`):

  ```ts
  // A row sent on to a step that is not mine leaves my
  // lists once they have read again.
  function leftMyLists(id: string): string {
      return `document.querySelector('#work-order-lists `
          + `[data-work-order-card="${id}"]') === null`;
  }
  ```

  The row sat in my Claimed list before the move, so its
  absence is the lists' re-read.
  - WB11 (`:284-292`): the comment becomes "Review does not
    list me: once the lists have read again the row has left
    them, and other work of mine is available." The wait is
    `await page.until(leftMyLists(id) + ` && document
    .querySelector('#available-list [data-work-order-card]')
    !== null`, 'the row gone from my lists')`, as the next
    row is read from Available just below.
  - 'a transition to a step that is not mine opens my topmost
    claimed work order' (`:391-393`), 'a row opened while a
    transition is in flight keeps the box' (`:590-593`), and
    'the box never reopens the work order it sent on'
    (`:449-451`): `await page.until(leftMyLists(id), 'the row
    gone from my lists')`. In the second, the comment above
    becomes "The bell's refresh has painted once the sent-on
    work order has left my lists."; in the third, the comment
    at `:435-436` becomes "Searching for its id draws this
    work order alone, so after the move no row is drawn."

  The prototype ran these four against the new Available:
  green.

- [ ] **Step 6: Commit.**

  ```bash
  git add web-app/app/workbox-inbox-rows.ts \
      web-app/app/presenters/workbox-inbox.ts \
      web-app/workbox/index.ts ARCHITECTURE.md TEST-PLAN.md \
      TODO.md tests/workbox-inbox.test.ts \
      tests/browser/workbox-transition.test.ts
  git commit  # List only claimable work under Available
  ```

---

### Task 9: The box says "Not assigned to you"

**Files:**
- Modify: `web-app/app/presenters/workbox-detail.ts:236-300,
  467-490`
- Modify: `web-app/workbox/work-order-box.ts:66-84, 370-385,
  560-582, 640-675, 706-716`
- Modify: `web-app/workbox/index.ts:785-806`
- Modify: `web-app/app/workbox-next.ts:1-25`,
  `web-app/app/workbox-claimant.ts`
- Modify: `TEST-PLAN.md:5371-5385` (WB28)
- Test: `tests/presenter-workbox-detail.test.ts`,
  `tests/workbox-next.test.ts:105-120`

**Interfaces:**
- Consumes: `mayClaim` (Task 1), `claimantOf`,
  `currentMemberIdsOf` (Task 4).
- Produces: `WorkboxDetailPresenter`'s constructor takes
  `mayClaim: boolean` after `currentMemberId`;
  `WorkOrderRead` gains `currentMemberIds: ReadonlySet<Id>`,
  `readWorkOrder` reading `getOrganizationSeats(ctx)` in wave 1;
  `export const NOT_ASSIGNED_TOAST =
  'This work order is not assigned to you'` in
  `web-app/app/workbox-claimant.ts`.

  The box asks `mayClaim(workOrder.flowGraph.nodes,
  workOrder.nodeId, read.currentMemberIds,
  claimantOf(sessionContext()))` for the presenter, and, after a
  transition, for the moved head against the read it latched,
  in place of `stepIsMine`. `stepIsMine` and the comment at
  `workbox-next.ts:6-9` go; `nextWorkOrder`'s exclusion of the
  sent-on row stays. `refusalMessage` answers
  `NOT_ASSIGNED_TOAST` for a `RequestError` of status
  `HTTP_FORBIDDEN`, before the 409 case; the 403 keeps the
  existing `claimRefused` re-read. The create's catch toasts
  `NOT_ASSIGNED_TOAST` for a 403, else today's message.

- [ ] **Step 1: Write the failing tests** in
  `tests/presenter-workbox-detail.test.ts`. Its builder,
  `makePresenter` (`:230-290`), takes a required
  `mayClaim: boolean` in `args`, which loses its `= {}`
  default, and passes it to the constructor; each of the 27
  existing calls passes `mayClaim: true`, the claim place it
  pins today.

  ```ts
  'an unclaimed work order I may not claim shows Not assigned'
      + ' to you and no Claim'
      mayClaim false, activeClaim null:
      page includes 'Not assigned to you';
      no '#work-order-claim-btn'; transitions disabled
  'an unclaimed work order I may claim offers Claim'
      mayClaim true: data-claim="claim" present
  ```

  Delete the four `stepIsMine` tests in
  `tests/workbox-next.test.ts:105-120`; their four facts are
  Task 1's tests ('a current member the step names…', 'an id
  named nowhere…', 'no one may claim at an archive step', 'an
  organization admin stands in at a node the graph no longer
  holds; a member does not').

- [ ] **Step 2: Run `presenter-workbox-detail`.** Expected:
  FAIL, the page offers Claim.

- [ ] **Step 3: Implement** the Interfaces. The claim place,
  for no claim and `mayClaim` false:
  `<span id="work-order-claim" class="text-sm text-muted">Not
  assigned to you</span>`. Its comment adds the case. WB28 adds
  "an unclaimed one not assigned to me: the words 'Not assigned
  to you' and no button" and pins the new test.

- [ ] **Step 4: Run** `presenter-workbox-detail`,
  `workbox-next`, `workbox-inbox`, `adapters-work-orders`.
  Expected: PASS.

- [ ] **Step 5: Commit.**

  ```bash
  git add web-app/app/presenters/workbox-detail.ts \
      web-app/workbox/work-order-box.ts web-app/workbox/index.ts \
      web-app/app/workbox-next.ts web-app/app/workbox-claimant.ts \
      TEST-PLAN.md tests/presenter-workbox-detail.test.ts \
      tests/workbox-next.test.ts
  git commit  # Show Not assigned to you in the work-order box
  ```

---

### Task 10: The API documentation and the docs

**Files:**
- Modify: `web-app/app/api-documentation-answers.ts:567-583`
  (`forbiddenOf`)
- Test: `tests/api-documentation-answers.test.ts`
- Modify (second commit): `TEST-PLAN.md` (WB11, WB18, WB24,
  WB30, FS9), `TODO.md`

**Interfaces:**
- Produces: for `PUT organizations/:id/work-orders/:id/claim`
  the organization-path 403 reads its sentence plus
  `' Or the work order is not assigned to you.'`; for
  `POST organizations/:id/work-orders/` plus
  `' Or the create claims a step not assigned to you.'`.

- [ ] **Step 1: Write the failing test** in
  `tests/api-documentation-answers.test.ts`, reading answers as
  that file reads them:

  ```ts
  'the claim's and the create's 403 name the assignment'
      claim 403 text includes
          'Or the work order is not assigned to you.'
      create 403 text includes
          'Or the create claims a step not assigned to you.'
  ```

- [ ] **Step 2: Run `api-documentation-answers`.** Expected:
  FAIL, neither sentence.
- [ ] **Step 3: Implement** in `forbiddenOf`'s organization
  branch, keyed on `facts.verb` and `facts.pattern`; regenerate
  with `./bin/generate-api-documentation`.
- [ ] **Step 4: Run** `api-documentation-answers`,
  `api-documentation-story`, `api-documentation-determinism`,
  then `./bin/generate-api-documentation --check`. Expected:
  PASS.
- [ ] **Step 5: Commit.**

  ```bash
  git add web-app/app/api-documentation-answers.ts \
      web-app/api-documentation \
      tests/api-documentation-answers.test.ts
  git commit  # Name the unassigned claim in the API documentation
  ```

- [ ] **Step 6: Edit the docs.**
  TEST-PLAN.md: WB18's second member is Marcus Johnson, whom
  Data Capture lists (Sarah Chen would now meet 403 before
  412); in WB11, WB24, WB30, a member who claims is one the
  step lists (Customer Onboarding's Data Capture lists Marcus
  Johnson and Tony Stark, Review lists Sarah Chen and Emily
  Rodriguez), the PASS unchanged; FS9's cross-check of the WIP
  count reads the work-orders collection, since the Workbox no
  longer shows every work order.
  TODO.md, by the close protocol: remove the "Assigned workbox
  pool" bullet (`:83-…`); `## Sequencing` drops "Assigned
  workbox pool → Headless AI worker" and "Assigned workbox pool
  may land before Processes"; "Headless AI worker" keeps
  "Consumes "Chats" and "Processes"." and gains "Revisit rule
  3's `memberIds`-only count together with readiness's
  (`validateFlowForCreation`): a step whose only claimant is an
  AI seat is otherwise shared with every organization admin.";
  "Processes" says reads stay all-see-all while the pool is
  assigned. Two new Later work entries, the design's text
  (`## TODO.md`): "A move needs the mover's live claim"
  (`Rank: 2 · II · C1`) just above the entry ending
  `Rank: 2 · II · C2` (`:1531`); "A work-order operation's
  refusals precede its 412" (`Rank: 2 · IV · C1`) just below
  the last `Rank: 2 · IV · C1` (`:1789`).
- [ ] **Step 7: Commit.**

  ```bash
  git add TEST-PLAN.md TODO.md
  git commit  # Close the assigned workbox pool in the docs
  ```

---

### Task 11: Layer 1 and Layer 2

- [ ] **Step 1:** `./bin/test validate`. Expected: green. A red
  file: fix it in the commit that owns it (`git commit
  --fixup`, then `git rebase --autosquash master`), a subject
  move by M1–M3 or the product line at fault.
- [ ] **Step 2:** `./bin/test browser` (`FA_CHROME` set).
  Expected: green, with Task 3's browser moves and Task 8's
  four waits. A prototype of the claim gate, the two-birth
  create, the client's birth choice, and the new Available ran
  the whole browser suite on 2026-12-12: unmoved, 16 tests in
  four files went red, each one Task 3 or Task 8 names; moved,
  those four files passed. The prototype held no seed change
  (Task 5), create gate (Task 7), or box change (Task 9). A red
  file beyond those is moved by the same subject rule in the
  commit whose gate turned it red (`git commit --fixup`, then
  `git rebase --autosquash master`).
- [ ] **Step 3:** report the branch name, `assigned-workbox-pool`,
  and its commits; the squash to one commit per feature waits
  for the operator.
