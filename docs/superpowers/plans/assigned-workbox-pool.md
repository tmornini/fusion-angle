# Assigned Workbox Pool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development to run this plan
> task by task, in the order of `## The graph`. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** The list on a flow's step routes its work. A
member sees work in Available, and may claim it, only at
a step where the rule admits them. The server answers
every other claim with 403, and every create that claims.

**Architecture:** One pure function in `shared/`,
`mayClaim`, judges a claimant at a step. It reads the
work order's own graph, the organization's current
members, and whether the claimant is an organization
admin. The server reads the accepted memberships and
judges at the claim and at a three-birth create. The
claim judges in a new step of `workOrderOperation`, after
its 428 and before its 412s. The seed, the client's
create, the lists, the box, and next-work ask the same
function to predict.

**Spec (binding):**
`docs/superpowers/specs/assigned-workbox-pool-design.md`.
Its decisions are settled, rule 3's `memberIds`-only
count among them. Where this plan and the spec differ,
the spec wins. Raise any difference with the architect.
The architect's rulings on the plan's first open
questions are recorded under `## Rulings`.

**Re-grounded:** 2026-12-18, at master `d76a590e4`. Every
`file:line` below was read at that commit. Lines drift
as tasks land, so anchor each edit on its quoted text and
treat the line as a hint. This plan replaces the
2026-12-12 linear plan; `## Drift absorbed` says what
changed and why.

---

## Global constraints

- **Worktree.** All paths are relative to
  `/Users/tmornini/code/fusion-angle/.worktrees/assigned-workbox-pool`
  (branch `assigned-workbox-pool`). AGENTS.md there
  binds every agent.
- **Sandbox.** Before any `deno` command or `./bin/*`
  script:

  ```bash
  export DENO_DIR="$TMPDIR/deno-dir"
  export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"
  ```

  Run one script at a time. The sandbox writes
  here-document temp files (`sh-thd-*`) into the tree
  root, and a parallel run sees a dirty tree.
  `git commit` and other writes to this worktree's index
  may be refused inside the sandbox. If so, rerun that
  one command outside it, with the permission prompt.
- **Edit loop.** One file, no clean tree needed.
  "Run `NAME`" below means:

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

  A `tests/browser/` file is not run this way; see
  execution rule 6.
- **Per commit:** `./bin/test validate --syntax` (deno
  check; needs a clean tree). If it is red, fix the code,
  run `git commit --amend --no-edit`, and run it again.
- **Unused names.** `deno.json` sets `noUnusedLocals`
  and `noUnusedParameters`. An edit that leaves an
  import, a local, or a parameter unused fails
  `deno check`. Remove what the edit orphans in the same
  commit. Each task names the removals it can foresee;
  `deno check --frozen api client shared server tests
  web-app` finds the rest.
- **Generated API documentation.** A task that changes
  the seed, the story, or the answers runs
  `./bin/generate-api-documentation` and commits
  `web-app/api-documentation/` with its change. Run
  `./bin/generate-api-documentation --check` afterwards;
  it must be quiet.
- **Commit message.** One present-tense imperative
  subject of about 50 characters, a blank line, then
  exactly the attribution lines that the committing
  agent's own session names. Hard-code none here.
- **Voice.** Code and scripts take 78-character lines
  (`.md` files are not linted), 4-space indents, and no
  inline styles. Pages use CSS classes and custom
  properties (DESIGN-SYSTEM.md). Prose says
  "organization admin" or "operator", never bare
  "admin"; the role string `'admin'` stays. The `org`
  lint catches `org[A-Z]`, `[a-z]Org`, and `_ORG`, so
  write no compound like `orgId`. The bare local `org`
  that `api/routes.ts` already uses is legal.
- **Test Weakening.** A test changes its subject, never
  its assertion. Its subject is who creates or claims,
  which step lists them, or which seeded row it reads.
  A literal in an assertion that only echoes the subject
  follows the subject. Examples are the holder id of a
  claim that lapsed, or a birth state the body itself
  sent. The task says so, and its reviewer checks that
  nothing else moved. The only covenant changes are the
  spec's two: the oracle in T8 and the four browser
  waits in T11.
- **Copy.**
  - The server's 403 body is
    `work order is not assigned to you`.
  - The claim place shows `Not assigned to you`.
  - The toast is `This work order is not assigned to
    you`.
- **Fixture roles.** `fixtureRoles`
  (`tests/token-fixtures.ts`) mints the `admin` role for
  `'XXZruirZyAOoRpNxaDnpSA'` (Tony Stark) alone, and
  every other fixture token as a member. An admin
  *membership* is not an admin *role*: the rule reads
  the token's role, as the fence hands it
  (`projectClaimRolesForOrganization`,
  `api/authorization.ts:22`).

## Seeded facts every brief may cite

Stark is `AjdvjuECVZEgZoFajaIEkg` (`STARK_ORGANIZATION`).

People:

| Person | Identity id | Membership |
|---|---|---|
| Tony Stark | `XXZruirZyAOoRpNxaDnpSA` | the only organization admin |
| Sarah Chen | `MQFcPtrZPIGjMCRAXtZUnA` | member; `SECOND_EMAIL`, story member |
| Lisa Wang | `RPzLGrWcstxLaHoBcViPLQ` | member |
| Marcus Johnson | `SsVAZghfSzMZRZmxNKIizw` | member; email `seedAddress('marcus.johnson')` |
| Emily Rodriguez | `CJrglMsNBxOWWfbihHQSeg` | member |
| Jessica Park | `zyGBRshxOnKHUfcyFRqowg` | member |

The seed has four AI seats, all Stark members. Claude
Sonnet 4.6 is `MNwbRSuoYKwmVvCyxZCdwA`.

Customer Onboarding (`esKujtyQFYUJaVSXWwavzA`,
`api/mock-data/flows.ts`):

| Step | Node id | Lists |
|---|---|---|
| Create | `laXQcGGyWrbEiExtgkyCcw` | nobody |
| Data Capture | `KWpWgeKhKyoyBDEymUgcmg` | Marcus, Tony |
| Review | `xmghdGZDgLKilxByetrBoA` | Sarah, Emily |
| Archive | `DkyhupXfDAcrWBojIzHlRQ` | `isArchive` |

No step of Customer Onboarding has `agentIds`.

Lead to Close (`MGyGuArZJPfgCbqlioUzAg`,
`api/mock-data/lead-to-close-flow.ts:73-156`):

| Step | Lists |
|---|---|
| Inbound Triage | Lisa, plus AI Sonnet in `agentIds` |
| Discovery Call | Sarah, Marcus |
| Qualification | Sarah, Marcus |
| Proposal Drafting | Jessica, Sarah |
| Negotiation (`LyniommwflehGKEnawZDnQ`) | Sarah |

Layout Test: Proposal Review Cycle lists nobody at any
of its 17 steps. Its Decision step is
`rTMOibpdwsbFUfauowfyPg`.

Work orders the plan names:

- `FCEBEWzmelSFTOlqcZsbdQ` (prc06) is at Decision.
- `HxoTWjMKYqZWVZZGzxYjXA` is at Review, under no live
  claim.
- `pJ3ifccWP7aUR3G66Wv8Dg` is at Negotiation, under Lisa
  Wang's lapsed birth claim.
- `xqcXYHXBJJXcLkRYkRngKA` is at Archive. It is Sarah's,
  and it is the seed's first create.
- `nTIlwHvYCLLpcgDPpZfJsw` is at Data Capture. It is the
  story's claim sample today.

The seed's 145 work orders split under the rule at
birth:

- 100 are admitted: all of Lead to Close, created by
  Lisa at Inbound Triage.
- 45 are refused: 39 Customer Onboarding work orders
  created by Sarah or Emily at Data Capture, and 6 Layout
  Test work orders created by Sarah or Emily at Draft,
  which lists nobody.

Fourteen work orders are live, recomputed from
`buildWorkOrderStateEvents()` and
`buildLeadToCloseWorkload().stateEvents`:

| Step | Count | Work orders |
|---|---|---|
| Data Capture | 4 | `gButmqAicxcpsNuiTYQNKA`, `AbRcGuaSMFbUfPAexnegfw`, `nTIlwHvYCLLpcgDPpZfJsw`, `eOlNZpGQfmCdpSFWXGkzFQ` (the gate-violation row) |
| Review | 2 | `HxoTWjMKYqZWVZZGzxYjXA`, `qMXousWjIHczNUwqWDGsXg` |
| Decision | 1 | prc06 |
| Negotiation | 7 | `pJ3ifccWP7aUR3G66Wv8Dg` and six more, `cHhNpUQxX6iZyLZ6N6PLzQ` among them |

Today Tony's Available holds all 14 seeded rows. Under
the rule it holds 5: the four Data Capture rows and
prc06.
`EXPECTED_MESSAGE_PAIR_COUNT` is 2585
(`tests/mock-data-pairs.test.ts:181`). It does not move:
births are events inside one version.

## Execution rules (for the planner who runs this)

1. **Writers are serial.** One worker per worktree. Every
   gate refuses a dirty tree. Never pass the Agent tool
   `isolation`; subagents work in this worktree. Within a
   wave, run the tasks one after another, in the order
   listed.
2. **Parallelism is read-only.** It is for explorers, and
   for reviewing a finished commit by SHA while the next
   task is written. A review of `Tk` may overlap the
   writing of any task that does not need `Tk`. The rows
   marked **gate** in the graph block their dependents
   until their review passes: T1, T7, T9, and T10. Every
   other review may overlap the next task. A finding then
   lands as `git commit --fixup=<sha>`, and
   `git rebase --autosquash master` follows once the
   writer is between tasks. That rebase is not
   interactive; git 2.56 honours `--autosquash` without
   `-i`.
3. **Each brief** begins with the literal phrase
   `Go to Medium Church!`, then carries
   `## Codebase push-down` verbatim. After that come the
   task's section of this plan and `## Seeded facts`. A
   brief says the subagent works in this worktree and
   must not create another. Subagents never run
   `./bin/deploy`.
4. **Red first** where behaviour changes. Run the named
   file and see it fail for the reason given. Then
   change the code, then see it pass. A file found red
   beyond a task's tables, because of that task's
   change, is moved in that task's commit by the subject
   rule (M1–M3, T3). Its path joins the commit, and the
   reviewer checks that each such edit is a subject
   move.
5. **Each commit** runs `./bin/test validate --syntax`.
   Each task's "Prove" files run green before the
   commit.
6. **Two Layer 2 checkpoints.** A `tests/browser/` file
   cannot be proven in the edit loop, so the executing
   planner runs `./bin/test browser` twice:
   - after T6's commit, so the moved subjects are green
     before any gate lands;
   - after T13's commit, the last page task in writing
     order.

   Each run needs a clean tree and Chrome. Chrome is
   expected to fail inside the Seatbelt sandbox, so run
   the step outside it, with the permission prompt, or
   attach to an operator-run Chrome with
   `FA_CHROME_DEBUG_URL`. If neither works, report "not
   run", never green, and continue. A red at the first
   checkpoint is T6's to fix. A red at the second is
   fixed by the task whose change caused it, as a fixup.
7. **The executing planner stops after T18.** Once
   every task's review has passed, it runs the unsquashed
   `./bin/test validate` (Layer 1, about 108 s, inside
   the sandbox with the two exports). It reports that
   result, both checkpoints, and the commit list. It does
   not squash.
8. **The architect finishes (T19).** The whole-branch
   review, any fix round, the squash, and the final
   Layer 1 and Layer 2 are the architect's. The squash
   keeps the plan commit first on the branch, as its own
   commit. Then come three groups, which together keep
   AGENTS.md's rule against moving and changing content
   in one commit:
   - F1 "Move the Review helper beside the browser
     tests" is T5.
   - F2 "Move the claim refusal message to its own
     module" is T14.
   - F3 "Route each claim by its step's list" is every
     other task.

   T5 and T14 are written first in wave 1, in that
   order, so each group is contiguous. The operator
   initiates the merge. No agent pushes or merges.

## Codebase push-down (paste into every brief)

- **Voice.**
  - Code and scripts take 78-character lines and
    4-space indents.
  - No inline styles: use CSS classes and custom
    properties per DESIGN-SYSTEM.md.
  - Commit subjects are one line in the present-tense
    imperative.
  - `grant` is a verb.
  - Prose says "organization admin" or "operator", never
    bare "admin". The role string `'admin'` stays.
  - The `org` identifier is banned under `api/`,
    `client/`, `web-app/`, `tests/`, and `shared/`.
- **Commandments this unit touches.**
  - II Security. The gate judges by the accepted
    memberships read now, never by the token alone. No
    refusal and no row names who a step lists. Foreign
    ids 404; foreign paths 403.
  - III Uniformity. One rule in `shared/`, asked by the
    server, the seed, and the page; never two rules.
  - IV Logic. The rule has three clauses. The answer
    order is 400 → 404 → 428 → 403 → 412 → 409, per RFC
    9110 §13.2.1.
  - VII Idempotency. A refused create sent again is 403
    again, never 409.
  - X Atomicity. The membership read sits outside the
    statement. A transaction body awaits only row ops.
- **Abominations this unit risks.**
  - Test Weakening: a test changes its subject, never
    its assertion. The only covenant changes are the
    spec's two.
  - The Cache: no cached roster.
  - Default Values and Null: `agentIds` absent means
    none, modelled at the call site.
  - Internal Defense.
  - Unbidden Helper Code and Premature Generalization: a
    shared reader only where the code truly shares it.
  - Asking, Not Telling.
  - Foreign Tongues.
- **Patterns to match.**
  - RequestContext is the first argument to a client
    verb.
  - A client verb returns an `HttpMessage`, an array of
    them, or a value that keeps one.
  - A write from a held message takes the message it
    latches.
  - Presenters return SafeHtml.
  - Storage is snake_case; the domain is camelCase.
  - HTTP-verb adapter naming: `getNoun`, `putNoun`,
    `deleteNoun`, `postNounOperation`.
  - Validators sit at the gate, not downstream.
  - No untyped `any` comes in from an external boundary.
  - `noUncheckedIndexedAccess` is on: an index read
    needs a guard or a `!`.

---

## The graph

An edge `Tk → {…}` means "Tk needs the commit of each".
A **write** edge exists only because two tasks share a
file: they would otherwise be independent, and the shared
file orders them. "No path" pairs have disjoint
write-sets, which the waves below were checked against.

```
T1  → {}                                  gate
T2  → {}
T4  → {}
T5  → {}
T14 → {}
T3  → {T2 (write: drift-states)}
T6  → {T5}
T7  → {T1, T2, T3}                        gate
T8  → {T1, T2, T3, T4 (write: web-app/api-documentation)}
T9  → {T1, T2 (write: api/routes.ts), T3, T4}   gate
T8b → {T4 (write: api-documentation-story.ts), T8}
T10 → {T2, T7, T8, T9}                    gate
T11 → {T1, T3, T6, T7, T10}
T16 → {T8b (write: web-app/api-documentation), T9, T10}
T12 → {T7, T11, T14 (write: work-order-box.ts)}
T15 → {T11 (write: web-app/workbox/index.ts), T14}
T13 → {T12}
T17 → {T6, T12 (write: TEST-PLAN.md), T13}
T18 → {T11 (write: TODO.md), T17}
T19 → {every task}    (the architect's; see execution rule 8)
```

Ready waves. Within a wave the tasks have no path
between them and disjoint write-sets; writers still run
one at a time.

| Wave | Tasks, in writing order | Then |
|---|---|---|
| 1 | T5, T14, T1, T2, T4 | |
| 2 | T3, T6 | Layer 2 checkpoint 1 |
| 3 | T7, T8, T9 | |
| 4 | T8b, T10 | |
| 5 | T11, T16 | |
| 6 | T12, T15 | |
| 7 | T13 | Layer 2 checkpoint 2 |
| 8 | T17 | |
| 9 | T18 | the planner's unsquashed Layer 1, then it stops |
| 10 | T19 | the architect |

Edges that order for a reason other than a shared file:

- T3 and T4 come before T8 and T9 because the gates turn
  today's subjects red.
- T3 comes before T7. On its own, T7 turns
  `workbox-inbox`'s "another member's live claim is
  omitted" red: the other member's work order would be
  born unclaimed in DEMO's Available until T3 lists
  `otherId`.
- T7 and T8 come before T10 because the create gate
  refuses the client's and the seed's three-birth
  creates.
- T8 comes before T8b. Once T8 gives the seed's first
  create two births, the story's create sample needs its
  own three-birth body.
- T7, the client's create prediction, lands before the
  gates T9 and T10, although the spec says "the server
  before the page". Three things make that safe:
  - T2, the server accepting two births, comes before
    T7.
  - Every gate still comes before the page task that
    shows its refusal (T11, T12, T15).
  - No commit goes red.
- T10 comes before T11 because the spec puts the server
  before the page.
- T12 comes before T13 because T13's latched read uses
  the box's current members.
- T13 comes before T17 because T17 re-pins TEST-PLAN to
  test names T13 deletes.

## Task list

| Id | Concern | Tier | Write-set |
|---|---|---|---|
| T1 | The rule | architect | `shared/step-claimants.ts` (new), `tests/step-claimants.test.ts` (new) |
| T2 | A create born with two births | coder | `api/validators.ts`, `api/work-order-version.ts`, `api/routes.ts` (comment only), `tests/api-work-orders-create.test.ts`, `tests/derive-states-union.test.ts`, `tests/drift-states.test.ts` |
| T3 | Layer 1 subjects the rule admits | planner | the 13 files of T3's table |
| T4 | The story's claim sample at Review | coder | `web-app/app/api-documentation-story.ts`, `web-app/api-documentation/` |
| T5 | Move the Review helper (pure move) | coder | `tests/browser/onboarding-review.ts` (new), `tests/browser/workbox-transition.test.ts` |
| T6 | Browser subjects the rule admits | planner | `tests/browser/onboarding-review.ts`, `…/workbox-transition.test.ts`, `…/workbox-box.test.ts`, `…/flow-stats.test.ts`, `…/workbox-search.test.ts` |
| T7 | The client's create asks the rule | planner | `client/admin.ts`, `client/work-orders-mutations.ts`, `web-app/app/workbox-claimant.ts` (new), `web-app/app/work-order-creation.ts`, `tests/adapters-work-orders.test.ts` |
| T8 | The seed's birth choice | planner | `api/mock-data/seed-message-pairs.ts`, `api/mock-data.ts`, `tests/work-order-history-oracle.test.ts`, `web-app/api-documentation/` |
| T8b | The story's create sample stays born claimed | planner | `web-app/app/api-documentation-story.ts`, `tests/api-documentation-story.test.ts`, `web-app/api-documentation/` |
| T9 | The claim gate | planner | `api/memberships.ts`, `api/routes.ts`, `API.md`, `tests/api-work-order-claim-assignment.test.ts` (new) |
| T10 | The create gate | planner | `api/routes.ts`, `api/mock-data.ts`, `API.md`, `ARCHITECTURE.md`, `tests/api-work-orders-create.test.ts` |
| T11 | Available follows the rule | planner | `web-app/app/workbox-inbox-rows.ts`, `web-app/app/presenters/workbox-inbox.ts`, `web-app/workbox/index.ts`, `tests/workbox-inbox.test.ts`, `tests/browser/workbox-transition.test.ts`, `ARCHITECTURE.md`, `TEST-PLAN.md`, `TODO.md` |
| T12 | The box says "Not assigned to you" | planner | `web-app/app/presenters/workbox-detail.ts`, `web-app/workbox/work-order-box.ts`, `tests/presenter-workbox-detail.test.ts`, `TEST-PLAN.md` |
| T13 | Next work asks the rule | coder | `web-app/app/workbox-next.ts`, `web-app/workbox/work-order-box.ts`, `tests/workbox-next.test.ts` |
| T14 | Move the claim refusal message (pure move) | coder | `web-app/workbox/work-order-box.ts`, `web-app/app/workbox-refusal.ts` (new) |
| T15 | Toast a refusal not assigned to you | coder | `web-app/app/workbox-refusal.ts`, `web-app/workbox/index.ts`, `tests/workbox-refusal.test.ts` (new) |
| T16 | The API documentation's 403s | coder | `web-app/app/api-documentation-answers.ts`, `tests/api-documentation-answers.test.ts`, `web-app/api-documentation/` |
| T17 | TEST-PLAN subjects and cross-checks | coder | `TEST-PLAN.md` |
| T18 | Close the entry in TODO.md | coder | `TODO.md` |
| T19 | Whole-branch review, squash, Layer 1 and Layer 2 | architect | fixups only |

## Interfaces (the registry a later brief cites)

| Name | Module | Signature | Made by | Used by |
|---|---|---|---|---|
| `Claimant` | `shared/step-claimants.ts` | `{ readonly identityId: Id; readonly isOrganizationAdmin: boolean }` | T1 | T7–T13 |
| `mayClaim` | `shared/step-claimants.ts` | `(nodes: readonly GraphNode[], nodeId: Id, currentMemberIds: ReadonlySet<Id>, claimant: Claimant) => boolean` | T1 | T7–T13 |
| `currentMemberIdsOf` | `client/admin.ts` | `(seats: readonly HttpMessage<MembershipReadEntity>[]) => ReadonlySet<Id>` | T7 | T11, T12 |
| `claimantOf` | `web-app/app/workbox-claimant.ts` | `(ctx: RequestContext) => Claimant` | T7 | T11–T13 |
| `WorkOrderCreation` gains | `client/work-orders-mutations.ts` | `readonly currentMemberIds: ReadonlySet<Id>; readonly claimant: Claimant` | T7 | T7 |
| `seededMembershipTypeOf` | `api/mock-data/seed-message-pairs.ts` | `(identityId: Id) => MembershipType` | T8 | T8, T10 |
| `seededStarkMemberIds` | `api/mock-data/seed-message-pairs.ts` | `() => ReadonlySet<Id>` | T8 | T8, T8b |
| `currentMemberIdsAt` | `api/memberships.ts` | `(db: DbAdapter, organizationId: Id) => Promise<ReadonlySet<Id>>` | T9 | T9, T10 |
| `WorkOrderAdmission`, `ADMIT_EVERY_MEMBER` | `api/routes.ts` (module-private) | `(head: WorkOrderVersion) => Promise<void>` | T9 | T9 |
| `admitClaimant` | `api/routes.ts` (module-private) | `(db, organization: Id, roles: readonly string[], actor: Id, nodes: readonly GraphNode[], nodeId: Id) => Promise<void>`; throws `ApiError('work order is not assigned to you', HTTP_FORBIDDEN)` | T9 | T9, T10 |
| `postWorkOrderCreationOp` | `api/routes.ts` | gains a last parameter `roles: readonly string[]` | T10 | the dispatch, `api/mock-data.ts` |
| `InboxRows` gains | `web-app/app/workbox-inbox-rows.ts` | `currentMemberIds: ReadonlySet<Id>`; `getInboxRows` reads it, `queryInboxRows(ctx, text, memberMap, currentMemberIds)` carries the last full read's, as it carries `memberMap` | T11 | T11 |
| `partitionInboxItems`, `buildInboxItems` | `web-app/app/presenters/workbox-inbox.ts` | `(workOrders, activeClaimsByWo, currentMemberIds: ReadonlySet<Id>, claimant: Claimant) => InboxLists` | T11 | T11 |
| `WorkOrderRead` gains | `web-app/workbox/work-order-box.ts` | `currentMemberIds: ReadonlySet<Id>` | T12 | T12, T13 |
| `WorkboxDetailPresenter` | `web-app/app/presenters/workbox-detail.ts` | constructor gains `claimable: boolean` right after `currentMemberId` | T12 | T12 |
| `refusalMessage` | `web-app/app/workbox-refusal.ts` | `(err: unknown, releasing: boolean) => string`, moved unchanged | T14 | T14, T15 |
| `NOT_ASSIGNED_TOAST`, `creationRefusalMessage` | `web-app/app/workbox-refusal.ts` | `string`; `(err: unknown) => string` | T15 | T15 |

---

## Tasks

### T1 — The rule

- **Tier:** architect. This is the shared interface
  that every later task builds on.
- **Needs:** nothing. **Gate:** its review passes before
  T7, T8, or T9 starts.
- **Write-set:** `shared/step-claimants.ts` (new) and
  `tests/step-claimants.test.ts` (new).
- **Consumes:** `GraphNode` and `Id` from
  `shared/types.ts`. `GraphNode` is at :1054:
  `isArchive: boolean` (:1060), `memberIds: MemberId[]`
  (:1061), and `agentIds?: AgentId[]` (:1063). `MemberId`
  and `AgentId` are aliases of `Id`.
- **Produces:** `Claimant` and `mayClaim`, as in the
  registry.

- [ ] **Red.** Write `tests/step-claimants.test.ts` with
  one node builder, `step(id, { memberIds, agentIds?,
  isArchive? })`, that fixes every other field. It also
  has `member(id)` and `admin(id)` builders of
  `Claimant`.

  The people are `SARAH`, `LISA`, `TONY`, and `GONE`;
  `AI` is an AI seat. The current members are
  `current = new Set([SARAH, LISA, TONY, AI])`. Tests:

  - "a current member the step names in memberIds may
    claim": Sarah at `[SARAH]` is true.
  - "a person who has left may not claim where they are
    named": `member(GONE)` at `[GONE]` is false.
  - "an AI seat named in agentIds may claim": `memberIds
    [LISA]`, `agentIds [AI]`; `member(AI)` is true.
  - "an id named nowhere may not claim": Lisa at
    `[SARAH]` is false.
  - "an organization admin is refused where a current
    person is listed": `admin(TONY)` at `[SARAH]` is
    false. This is the TODO's oracle.
  - "an organization admin stands in where the step lists
    nobody, only the departed, or the departed and an AI".
    The three steps are: `[]`; `[GONE]`; and `[GONE]`
    with `agentIds [AI]`. At each, `admin(TONY)` is true
    and `member(LISA)` is false.
  - "an organization admin stands in at a node the graph
    no longer holds; a member does not": `mayClaim([],
    'gone', current, …)` is true for `admin(TONY)` and
    false for `member(SARAH)`.
  - "no one may claim at an archive step": `[SARAH]`
    with `isArchive` is false for `member(SARAH)` and for
    `admin(TONY)`.
  - "a listed organization admin claims like any listed
    member": `admin(TONY)` at `[SARAH, TONY]` is true.
  - "an organization admin who has left may not stand
    in": `admin(GONE)` at `[]` is false (ruling 1).
  - "a departed person beside a current one keeps the
    step listed": at `[GONE, SARAH]`, `admin(TONY)` is
    false, `member(GONE)` is false, and `member(SARAH)` is
    true. This case tells `!memberIds.some(current)` from
    the wrong `length === 0 || !every(current)`, which
    agree on `[]`, `[GONE]`, and `[SARAH]`.

  Run `step-claimants`. It FAILS: the module is not
  found.
- [ ] **Implement** `shared/step-claimants.ts`:

  ```ts
  import type { GraphNode, Id } from './types.ts';

  // Who may claim a work order at its current step. A
  // caller is judged only while their membership is
  // accepted, read now: a removed member's token outlives
  // the removal. Then:
  // 1. At an archive step no one may claim.
  // 2. A member the step names in `memberIds` or
  //    `agentIds` may claim.
  // 3. An organization admin may also claim where
  //    `memberIds` names no current member: nobody, only
  //    people who have left, or a node the graph no longer
  //    holds. An AI seat does not keep the admins out:
  //    nothing claims as an AI seat yet, and a working
  //    step needs a person (`validateFlowForCreation`).
  export type Claimant = {
      readonly identityId: Id;
      readonly isOrganizationAdmin: boolean;
  };

  export function mayClaim(
      nodes: readonly GraphNode[],
      nodeId: Id,
      currentMemberIds: ReadonlySet<Id>,
      claimant: Claimant,
  ): boolean {
      if (!currentMemberIds.has(claimant.identityId)) {
          return false;
      }
      const node = nodes.find((n) => n.id === nodeId);
      if (node === undefined) return claimant.isOrganizationAdmin;
      if (node.isArchive) return false;
      if (
          node.memberIds.includes(claimant.identityId)
          || node.agentIds?.includes(claimant.identityId) === true
      ) {
          return true;
      }
      return claimant.isOrganizationAdmin
          && !node.memberIds.some((id) => currentMemberIds.has(id));
  }
  ```

  Wrap any line past 78. Import nothing from `api/`,
  `client/`, or `web-app/`.
- [ ] **Prove:** run `step-claimants`; it PASSES.
- [ ] **Commit:** "Add the rule for who may claim a step".
- **Review checks:**
  - The three clauses and the currentness clause are
    exact, with no `?? []` default.
  - Each spec clause has a case, and every case could
    fail.
  - Nothing else in the tree changed.

### T2 — A create born with two births

- **Tier:** coder. **Needs:** nothing.
- **Write-set:**
  - `api/validators.ts`
  - `api/work-order-version.ts`
  - `api/routes.ts`: the comment at :1734-1743 only
  - `tests/api-work-orders-create.test.ts`
  - `tests/derive-states-union.test.ts`
  - `tests/drift-states.test.ts`
- **Produces:**
  - A create with two births is 201, with no `claim`
    key.
  - A third state other than `'claimed'` is 400.
  - `createdVersion` reads `births[2]` as optional.

- [ ] **Red** in `tests/api-work-orders-create.test.ts`.
  Use its own `createBody()` (:95-117), `DEV_TOKEN`, and
  `freshDb`. The node constants (:28-30) are
  `NODE_START`, `NODE_MIDDLE` (lists XXZ), and
  `NODE_FINISH`. Tests:
  - "a create with two births is born unclaimed". States
    `[NODE_START, NODE_MIDDLE]`, with two ids and two
    ats: 201. The head GET has no `claim` key, and its
    events' states are `[NODE_START, NODE_MIDDLE]`.
  - "a third birth other than claimed is 400 and stores
    nothing". `[NODE_START, NODE_MIDDLE,
    'claim_released']` is 400, and the id's GET is 404.
  - "one birth or four is 400".

  Run `api-work-orders-create`. It FAILS: the two-birth
  create is 400 "expects exactly three".
- [ ] **Implement.**
  - `validateWorkOrderCreateBody`, at
    `api/validators.ts:3376`; its count check is at
    :3440-3453:
    - The three arrays have one length, 2 or 3, else 400
      `'WorkOrderCreateBody expects two or three state
      events'`, followed by today's
      `(stateEventIds + stateEventAts + states), got …`
      suffix.
    - A `states[2]` other than `'claimed'` is 400
      `"WorkOrderCreateBody.states[2] must be 'claimed',
      got "` plus that state.
  - `createdVersion` (`api/work-order-version.ts:120-158`)
    reads `const claimed = input.births[2];` with no `!`,
    and spreads `claim: {…}` only when `claimed !==
    undefined`. `events` already maps every birth.
  - In the comment above `postWorkOrderCreationOp`
    (`api/routes.ts:1734-1743`), "its three births
    (start, post-start, and the creator's claim)" becomes
    "its two births, start and post-start, and the
    creator's claim when the body carries a third".
  - Move the subjects that sent a third state other than
    `'claimed'`:
    - `tests/derive-states-union.test.ts:339`: `'active'`
      becomes `'claimed'`.
    - `tests/drift-states.test.ts:896`: `N_FINISH`
      becomes `'claimed'`. The file keeps three births;
      its reclaim needs the live birth claim. The birth
      states it asserts echo what the body sent, so they
      follow: at :941 and :978, the `N_FINISH` of the
      third birth becomes `'claimed'`. Nothing else in
      those assertions moves.
- [ ] **Prove:**
  - `api-work-orders-create`
  - `work-order-version`
  - `derive-states-union`
  - `drift-states`
  - `api-work-orders-create-instance`
- [ ] **Commit:** "Accept a work-order create with two
  births".
- **Review checks:**
  - The two assertion literals at :941 and :978 are the
    only assertion edits, and each echoes the body.
  - No `!` is left on `births[2]`.
  - The validator still refuses mismatched lengths.

### T3 — Layer 1 subjects the rule admits

Every edit here is green on today's code, and stays green
under T8–T11. Each keeps every assertion except a literal
that echoes the subject, which the row names. The moves:

- **M1, list them.** The node a work order is born at or
  claimed at names, in `memberIds`, the identities the
  file creates or claims as there. An AI goes in
  `agentIds`. Where the graph has `nodes: []`, it gains
  that one node (`isCreate: false`, `isArchive: false`,
  no attributes).
- **M2, a working step.** A node a work order is born at
  or claimed at that has `isArchive: true` gets
  `isArchive: false`.
- **M3, a seeded subject.** A seeded subject whose claim
  the rule refuses becomes a work order the rule admits.

- **Tier:** planner. **Needs:** T2 (both edit
  `tests/drift-states.test.ts`).
- **Write-set:** the files in this table, no others.

| File | Move |
|---|---|
| `tests/api-work-order-claim.test.ts` | M1. `graphJson()` (:97-104, `nodes: []`) gains the node its work orders sit at (`births[1]`). It names `'XXZruirZyAOoRpNxaDnpSA'`, `OTHER`, and `PRIOR_HOLDER` (:31-34). |
| `tests/api-work-order-release.test.ts` | M1. `graphJson()` (:87-94) gains the same node, naming XXZ and `OTHER`. |
| `tests/api-work-orders-create-instance.test.ts` | M1. `nodeJson(id, opts)` (:77-98) takes `memberIds` in `opts`. The step its work orders sit at names `ADMIN` and `MEMBER` (:36-37); the member creates with three births at :545-557. |
| `tests/api-work-orders-query.test.ts` | M1. `seedOrder`'s node (:198-208) names `ADMIN_IDENTITY` and `MEMBER_IDENTITY`. `seedOrderBy(w, token)` (:463-489) becomes `seedOrderBy(w, token, creatorId: Id, slot: 'memberIds' \| 'agentIds')`; it gains a node at its `births[1]` naming the creator in that slot. Its callers are :494 (member, `'memberIds'`) and :504 (`AI_IDENTITY`, `'agentIds'`). |
| `tests/api-organization-isolation.test.ts` | M1. `workOrderBody(organization)` (:365-373, called at :549) becomes `workOrderBody(organization, identity)`. Its graph gains the node it is born at (see `WO_CREATE_NODE`, :346), naming `identity`. The non-admin creator is `pb` (:845). |
| `tests/api-work-order-document.test.ts` | M2. `NODE_FINISH` (`'Done'`, :100-106) gets `isArchive: false`. |
| `tests/derive-states-work-orders.test.ts` | M1. `workOrderFlowGraph` (:136-144) gains the births' nodes, naming `ADMIN_A`. `ADMIN_A` holds an admin *membership*, but its token's role is member (`fixtureRoles`). |
| `tests/drift-phase15-cores-parity.test.ts` | M2. `N_FINISH` (:173-179) gets `isArchive: false`. XXZ creates there at :224 and :1233. |
| `tests/drift-work-orders.test.ts` | M2 and M1. `N_FINISH` (:179-185) gets `isArchive: false`. `N_MIDDLE` and `N_FINISH` name XXZ and `MEMBER_B`, so B still meets 409, not 403, at :673-684. |
| `tests/drift-states.test.ts` | M3. Case 2's entry (:383-388, `buildWorkOrders()[0]!.id`, which is xqcX, Sarah's, at Archive) becomes `buildLeadToCloseWorkload().workOrders[0]!.id` (`api/mock-data/lead-to-close-flow.ts:330`). Its trace (:406-418) reads `buildLeadToCloseWorkload().stateEvents`. |
| `tests/workbox-inbox.test.ts` | M1. `buildLinearGraph()` (:108-129) becomes `buildLinearGraph(middleMemberIds: readonly Id[])`; every caller passes `[DEMO]`. Two tests pass `[DEMO, otherId]`: "another member's live claim is omitted" (:278-311, call at :290) and "another member's archive is omitted" (:351-400). |
| `tests/mock-data-pairs.test.ts` | M3, twice. First, :735: `firstWorkOrder = buildLeadToCloseWorkload().workOrders[0]!`, which keeps its `claim` key once T8 drops xqcX's birth claim. Second, :1246-1286: the claim names `pJ3ifccWP7aUR3G66Wv8Dg` (Negotiation, under Lisa's lapsed birth claim), and the token is Sarah Chen's, whom Negotiation lists. The lapsed holder's literal at :1282-1285 follows the subject, from `'MQFcPtrZPIGjMCRAXtZUnA'` to `'RPzLGrWcstxLaHoBcViPLQ'`. The `['claim_expired', 'claimed']` assertion stands. |
| `tests/mock-data-work-order-bindings.test.ts` | M3. `seededContext()` (:37-41) takes the identity whose token it mints. "a seeded work order at Review is claimed, given its Reviewer Notes, and approved" (:112-135) runs as Sarah Chen, whom Review lists; the other tests keep Tony. |

- [ ] **Edit** the table, then run each file on today's
  code: every one PASSES. Run `deno check --frozen
  tests` too. A move can orphan an import or a constant,
  such as a `buildWorkOrders` import or an unused
  `OTHER`; remove what it orphans.
- [ ] **Commit:** "Move test subjects to claimants the
  rule admits".
- **Review checks:**
  - Each diff only adds a listed id, flips an archive
    flag, or names another seeded subject.
  - The only assertion literal that changed is the one
    the table names (`mock-data-pairs` :1282-1285).
  - Every named identity is one the file already seats.

### T4 — The story's claim sample at Review

- **Tier:** coder. **Needs:** nothing.
- **Write-set:** `web-app/app/api-documentation-story.ts`
  and `web-app/api-documentation/`.

The story member is Sarah Chen (`STORY_MEMBER_ID`,
:184-190). Today she claims `nTIlwHvYCLLpcgDPpZfJsw`, at
Data Capture, which does not list her.

- [ ] **Edit** :1381-1383:
  - `LAPSED_CLAIM_WORK_ORDER_ID` becomes
    `REVIEW_WORK_ORDER_ID =
    seededWorkOrderId('HxoTWjMKYqZWVZZGzxYjXA')`.
  - Its comment becomes "At Review, which lists the
    story member, under no live claim."
  - The claim sample (:2398-2401) and the release sample
    (`claimRelease(…)`, :2402-2403) take it.

  Neither the binding sample (`UNBOUND_WORK_ORDER_ID`)
  nor the transition sample (`DECIDING_WORK_ORDER_ID`)
  claims; leave both alone.
- [ ] **Regenerate:** `./bin/generate-api-documentation`.
- [ ] **Prove:**
  - `api-documentation-story`
  - `api-documentation-answers`
  - `api-documentation-tier`
  - `api-documentation-determinism`
  - `./bin/generate-api-documentation --check`
- [ ] **Commit:** "Claim the story's sample at a step that
  lists her".
- **Review checks:**
  - The only claims in the story are the PUT and the
    release's setup.
  - The regenerated diff touches only the claim and
    release samples.

### T5 — Move the Review helper (pure move)

- **Tier:** coder. **Needs:** nothing.
- **Write-set:** `tests/browser/onboarding-review.ts`
  (new) and `tests/browser/workbox-transition.test.ts`.

- [ ] **Move**, unchanged, from
  `tests/browser/workbox-transition.test.ts` into a new
  `tests/browser/onboarding-review.ts`:
  - `workOrderOf` (:58-67)
  - `submittedToReview` (:73-100)
  - the constants they read, with their comments:
    `ONBOARDING_FLOW_ID` (:30), `SUBMIT_EDGE_ID` (:33),
    `COMPANY_NAME_ID` (:38), and `CONTACT_EMAIL_ID`
    (:40)

  Each moved name is exported, and the test file imports
  each one. Move with them only the imports they need.
  Remove from the test file each import that only the
  moved code used (`noUnusedLocals`). Constants the test
  file still uses on its own stay put
  (`REVISION_EDGE_ID`, `REVIEWER_NOTES_ID`,
  `DATA_CAPTURE`).
- [ ] **Prove:** `deno check --frozen tests` passes.
  `git diff -M --stat` shows the lines moved, with no
  body changed.
- [ ] **Commit:** "Move the Review helper beside the
  browser tests".
- **Review checks:** no body, comment text, or behaviour
  changed. Only `export` keywords and imports were
  added.

### T6 — Browser subjects the rule admits

- **Tier:** planner. **Needs:** T5.
- **Write-set:**
  - `tests/browser/onboarding-review.ts`
  - `tests/browser/workbox-transition.test.ts`
  - `tests/browser/workbox-box.test.ts`
  - `tests/browser/flow-stats.test.ts`
  - `tests/browser/workbox-search.test.ts`

Each move is green on today's code. The spec's Layer 2
list was incomplete. Three places it missed are here:
`completeAlong` in flow-stats, all of workbox-search,
and the subjects of workbox-box beyond :504.
`workbox-pills` needs no move: its one claim is Tony's,
at Data Capture.

| File | Move |
|---|---|
| `onboarding-review.ts` | It gains `listTheCallerAtReview(ctx)`. The function reads `getFlowGraph(ctx, ONBOARDING_FLOW_ID)` and `putFlow`s it back, with `ctx.identity.id` appended to Review's (`'xmghdGZDgLKilxByetrBoA'`) `memberIds`. Copy the read-and-put shape of `removeState` (`flow-stats.test.ts:1028-1043`). A work order keeps the graph it was born with, so the change reaches only work orders created after it. `submittedToReview`'s comment loses "where the admin is not on the roster". |
| `workbox-transition.test.ts` | Two places call `listTheCallerAtReview(ctx)` before `submittedToReview(ctx)`: "a transition to a step that lists me keeps the box on the work order" (:323-371, claim at :330), and `openClaimedReview` (:539-558, claim at :544; used at :601, :641, :744). |
| `workbox-box.test.ts` | The other member becomes Marcus Johnson, whom Data Capture lists, in place of Sarah Chen (`memberOf(SECOND_EMAIL)`, :59). Add a file constant `DATA_CAPTURE_MEMBER_EMAIL = seedAddress('marcus.johnson')` (`api/mock-data/seed-address.ts`). The move covers four places: "a bulk claim skips a row another member took first" (:455, claim at :488); "a claim another member took leaves no button" (:504, claim at :521); "a refused claim hands focus back to the button" (:684, :703, :707); and `staleTheBoxHead` (:868-880, used at :903 and :929). In the bulk test, `taken` is the second Data Capture card of Tony's Available (`[data-work-order-card]` whose row is at Data Capture), not `cards[1]`, which could be prc06. Rename `sarah` and `sarahCtx`, and fix the comments. The four uses of `SECOND_EMAIL` (:459, :508, :688, :869) are its only ones, so remove its import (:30) and import `seedAddress`. |
| `flow-stats.test.ts` | `claimBehindThePage` (:851-865) claims as Marcus Johnson. The `DATA_CAPTURE` comment (:843) reads "available to the members Data Capture lists". `completeAlong` (:932-976) becomes `completeAlong(admin, reviewer, flowId, edges)`: at Review (`workOrder.nodeId === 'xmghdGZDgLKilxByetrBoA'`), the claim, the instance read, and the transition go as `reviewer`, which is Sarah Chen's context; every other step goes as `admin`. Its caller (:1009) mints `reviewer` with `organizationToken(sarah.id, STARK_ORGANIZATION)`. |
| `workbox-search.test.ts` | `NOT_CAPTURED` (:42, `'cHhNpUQxX6iZyLZ6N6PLzQ'`, a Lead-to-Close row Tony may not claim) becomes `'FCEBEWzmelSFTOlqcZsbdQ'`, prc06 at Decision, which an organization admin may claim. Its comment says so. "the search narrows both lists" (:192-227) first calls `listTheCallerAtReview(ctx)` and `submittedToReview(ctx)`. That keeps a row "capture" does not match in the admin's Available. |

- [ ] **Edit**, then run `deno check --frozen tests`.
- [ ] **Commit:** "Move browser subjects to claimants the
  rule admits".
- [ ] **Layer 2 checkpoint 1** (execution rule 6):
  `./bin/test browser` on this commit. The moved subjects
  must be green on today's code before any gate lands. A
  red is fixed here, by an amend. If Chrome cannot run,
  report "not run" and continue.
- **Review checks:**
  - No `assert*` or `page.until` expression changed.
  - Each new subject is listed at the step it claims
    at, by the seeded table.

### T7 — The client's create asks the rule

- **Tier:** planner. **Needs:** T1, T2, and T3 (see the
  graph's reasons). **Gate:** its review passes before
  T10, T11, or T12 starts.
- **Write-set:**
  - `client/admin.ts`
  - `client/work-orders-mutations.ts`
  - `web-app/app/workbox-claimant.ts` (new)
  - `web-app/app/work-order-creation.ts`
  - `tests/adapters-work-orders.test.ts`
- **Consumes:**
  - `mayClaim` and `Claimant` (T1).
  - `getOrganizationSeats(ctx)` (`client/admin.ts:35-57`).
    It reads `?state=accepted`, so it returns every kind
    of accepted seat.
  - `projectClaimRolesForOrganization`
    (`api/authorization.ts:22`).
  - `activeOrganization` (`client/request-context.ts:585`).
  - `web-app/records/record-panel.ts:188-194`, which is
    how a page reads roles today, importing from
    `../../api/authorization.ts`.
- **Produces:** `currentMemberIdsOf`, `claimantOf`, and
  `WorkOrderCreation`'s two new fields (registry).
  `client/` imports only itself and `shared/`. That is
  why the caller hands `postWorkOrderCreation` its
  claimant and current members.

- [ ] **Red** in `tests/adapters-work-orders.test.ts`.
  Use a flow whose post-start step lists one seated
  member, `LISTED`, and seat a second member,
  `UNLISTED`, as well:
  - "a create claims for a creator the post-start step
    lists": `createWorkOrderFromFlow` as `LISTED`. The
    read-back has `isClaimedAndUnlapsed(wo.claim)` true,
    held by `LISTED`.
  - "a create by a creator the rule refuses is born
    unclaimed": as `UNLISTED`. The claim is not live,
    and the version's events are two births.

  Run `adapters-work-orders`. It FAILS: the unlisted
  creator's work order is claimed.
- [ ] **Implement:**
  - `client/admin.ts`, beside `getOrganizationSeats`:

    ```ts
    // The identities of the seats read now: every kind,
    // accepted only, as getOrganizationSeats reads them.
    export function currentMemberIdsOf(
        seats: readonly HttpMessage<MembershipReadEntity>[],
    ): ReadonlySet<Id> {
        return new Set(
            seats.map((seat) => seat.body().toValue().identity_id),
        );
    }
    ```

    `.body().toValue()` is the module's own accessor
    (`client/admin.ts:48-49`).
  - `web-app/app/workbox-claimant.ts`:
    `claimantOf(ctx)` returns `{ identityId:
    ctx.identity.id, isOrganizationAdmin:
    projectClaimRolesForOrganization(ctx.identity.roles,
    activeOrganization(ctx)).includes('admin') }`. The
    comment says why: the server reads the same roles
    from the same token.
  - `client/work-orders-mutations.ts`:
    - `WorkOrderCreation` (:86-91) gains
      `currentMemberIds` and `claimant`.
    - `postWorkOrderCreation` (:93-185) sends the three
      arrays at :165-178 with the third birth only when
      `mayClaim(graph.nodes, postStartNodeId,
      creation.currentMemberIds, creation.claimant)`. Its
      comment at :140-149 says so.
  - `web-app/app/work-order-creation.ts:28-32`: the
    `Promise.all` also reads `getOrganizationSeats(ctx)`,
    and the post (:42) passes
    `currentMemberIdsOf(seats)` and `claimantOf(ctx)`.
  - The direct call at
    `tests/adapters-work-orders.test.ts:604` passes both
    fields, true to its creator.
- [ ] **Prove:**
  - `adapters-work-orders`
  - `workbox-inbox`
  - `api-flows-get-reassembly`. Admin XXZ creates there
    at a step listing another current member. It now
    sends two births, which T10 needs.
- [ ] **Commit:** "Send the claim birth only where the
  rule admits".
- **Review checks:**
  - `postWorkOrderCreation` and
    `createWorkOrderFromFlow` are its only callers
    (grep).
  - No `api/` import was added under `client/`.
  - The seats read rides the existing `Promise.all`;
    it is not a sequential await.

### T8 — The seed's birth choice

- **Tier:** planner. **Needs:** T1, T2, T3, and T4.
  T4 is a write edge: both regenerate
  `web-app/api-documentation/`.
- **Write-set:**
  - `api/mock-data/seed-message-pairs.ts`
  - `api/mock-data.ts`
  - `tests/work-order-history-oracle.test.ts`
  - `web-app/api-documentation/`
- **Consumes:** `mayClaim` and `Claimant` (T1), and
  `asWorkOrderFlowGraph` (`shared/flow-graph-body.ts:183`).
- **Produces:** `seededMembershipTypeOf` and
  `seededStarkMemberIds` (registry).

The ternary "Tony is `'admin'`, everyone else
`'member'`" has three copies today:
- `api/mock-data/seed-message-pairs.ts:1388-1390`
- `api/mock-data.ts:624-627`
- `starkRolesOf` (`api/mock-data.ts:437-441`)

This task adds a fourth reader, so the copies become
one (Commandment IX).

- [ ] **Red.** Rewrite the covenant in
  `tests/work-order-history-oracle.test.ts`. This is the
  spec's first purposeful covenant change. For each
  fixture key, compute `admitted = mayClaim(graph.nodes,
  rows.at(-2)!.state, seededStarkMemberIds(), claimant)`.
  The graph is the work order's row from `buildWorkOrders()`
  or `buildLeadToCloseWorkload().workOrders`, read with
  `asWorkOrderFlowGraph`. The claimant is the creator,
  `rows.at(-1)!.member_id`, with its seeded type.
  - Test 1 (:83-97), "every seeded work order keeps its
    history, born with its claim where the rule admits its
    creator": `expectedEvents(rows, admitted)` inserts the
    claim birth only when `admitted`.
  - Test 2 (:99-116), "every seeded history holds one
    claimed birth, at its second event, exactly where the
    rule admits its creator": `births.length ===
    (admitted ? 1 : 0)`, and when admitted, `births[0]!.at
    === rows.at(-2)!.at`. Add one assertion that the
    fixture holds both admitted and refused keys, so the
    test cannot pass vacuously.
  - `tests/fixtures/work-order-histories.json` holds node
    states only, with no claim rows, so it is not
    re-pinned. Confirm that and say so in the commit's
    review.

  Run `work-order-history-oracle`. It FAILS on the 45
  refused histories (39 Customer Onboarding, 6 Layout
  Test).
- [ ] **Implement.**
  - In `seed-message-pairs.ts`, export
    `seededMembershipTypeOf(identityId): MembershipType`.
    It returns `'admin'` for `'XXZruirZyAOoRpNxaDnpSA'`
    and `'member'` otherwise. Use it at :1388-1390, at
    `api/mock-data.ts:624-627`, and inside
    `starkRolesOf`, which becomes
    `[seededMembershipTypeOf(identityId)]`.
  - Export `seededStarkMemberIds()`. It holds the
    identities the seed seats at Stark: the people
    `seatOrganizationsOf` (:1245-1251) seats there, plus
    the AI seats. Build it from the same sources the
    membership loops use; never a literal list.
  - `workOrderCreateSeedBody` (:927-946) asks `mayClaim`
    with the row's graph nodes, `trace[1]!.state`,
    `seededStarkMemberIds()`, and the creator's
    `Claimant`. Admitted, it sends today's three births;
    otherwise only the first two. Its comment (:922-926)
    names the rule.
  - The rehearsal lands every membership before any
    create (`api/mock-data.ts:617-747` before :1112). The
    stored request (:1686-1705) carries the same body, so
    the seed body and the op it lands through judge
    alike.
- [ ] **Regenerate:** `./bin/generate-api-documentation`.
  The create sample is the seed's first create, Sarah's
  at Data Capture. Here it carries two births and is
  born unclaimed. That is a true sample, but not the
  spec's: T8b restores a three-birth, born-claimed
  create.
- [ ] **Prove:**
  - `work-order-history-oracle`
  - `mock-data-pairs`, with the count still 2585
  - `mock-data-work-order-bindings`
  - `mock-data-valid`
  - `drift-states`
  - `api-documentation-story`, `api-documentation-answers`,
    `api-documentation-tier`,
    `api-documentation-determinism`
  - `--check`

  A red elsewhere follows execution rule 4.
- [ ] **Commit:** "Seed each birth claim the rule
  admits".
- **Review checks:**
  - All three ternaries are now the one function.
  - `seededStarkMemberIds` is derived, not listed.
  - The oracle's covenant is exactly the spec's
    sentence and can fail both ways.
  - No assertion elsewhere moved.

### T8b — The story's create sample stays born claimed

- **Tier:** planner. **Needs:** T4 (write: the story
  file) and T8 (write: the generated docs; and T8 gives
  the seed's first create two births).
- **Write-set:**
  - `web-app/app/api-documentation-story.ts`
  - `tests/api-documentation-story.test.ts`
  - `web-app/api-documentation/`
- **Consumes:** `mayClaim` (T1) and
  `seededStarkMemberIds` (T8).

The spec asks for the create sample to stay "a seeded
three-birth body posted as Sarah", with a subject the
rule admits. The story's machinery fixes who posts:
`callerOf` (:650-665) sends a member-tier write as
`cast.member`, the story member, Sarah Chen
(`STORY_MEMBER_ID`, :184-190). Work-order writes are
member-tier (`api/authorization.ts:144`).

No seeded flow lists Sarah at its post-start step:
- Customer Onboarding's Data Capture lists Marcus and
  Tony.
- Lead to Close's Inbound Triage lists Lisa.
- Layout Test's Draft lists nobody.

So no seeded body can be posted by Sarah as a
three-birth create the rule admits. The honest subject
is Sarah after the flow lists her: what the page sends
once someone has put her on Data Capture's list. Any
member may do that through the flow PUT, and the spec's
decision 1 keeps flow-list edits open.

Changing the story member to someone a post-start step
lists was rejected. Lisa is listed only at Triage, where
no work is live, so the claim sample would have no
subject. Marcus is admitted at Data Capture, but every
member sample would regenerate, and he still needs a
three-birth body, which after T8 only Lead to Close
supplies.

- [ ] **Red** in `tests/api-documentation-story.test.ts`,
  reading the sample the way that file reads samples.
  "the work-order create sample is born claimed by a
  creator its post-start step lists": the sample's
  request body has three births, the third `'claimed'`.
  The graph it carries lists the story member at the
  node `states[1]` names, and the response's head
  carries a claim held by the story member. Run
  `api-documentation-story`. It FAILS after T8: two
  births.
- [ ] **Implement** the recipe at
  `'POST organizations/:id/work-orders/'` (:2377-2389):
  - **Setup.** A flow PUT, sent by `scene.admin` (an
    organization admin assigns the work), on the flow
    the seeded body joins. Check that this is
    `STORY_FLOW_ID`, :199. The PUT appends
    `STORY_MEMBER_ID` to the `memberIds` of the node the
    body's `states[1]` names, latched as the story's own
    `'PUT organizations/:id/flows/:id'` recipe
    (`seededDocumentPut`) latches a flow.
  - **Body.** `seededCreateBodyOf(…)`:
    - its `flow_graph` is replaced by the graph that PUT
      wrote;
    - its three arrays gain a third birth: a fresh id,
      `states[1]`'s at, and `'claimed'`, the form
      `workOrderCreateSeedBody` sends;
    - `instance` stays as today.
  - **The third birth is the rule's choice.** It is sent
    only when `mayClaim(graph.nodes, states[1],
    seededStarkMemberIds(), { identityId:
    STORY_MEMBER_ID, isOrganizationAdmin: false })`. If
    the rule refuses, throw, as `found` does for a
    missing seed fact: the story's premise has broken.
  - **Comment.** A comment above the recipe says why the
    flow first lists the story member.
- [ ] **Stop and report, do not guess,** if a setup
  cannot carry a latched flow PUT, or if a replay's
  setup leaks into another sample. Each replay should
  start from `stage.base`. Confirm that, then regenerate
  and check that no other sample changed.
- [ ] **Regenerate:** `./bin/generate-api-documentation`.
- [ ] **Prove:**
  - `api-documentation-story`
  - `api-documentation-replay`
  - `api-documentation-samples`
  - `api-documentation-determinism`
  - `--check`
- [ ] **Commit:** "Post the create sample as a listed
  claimant".
- **Review checks:**
  - The regenerated diff touches only the work-order
    create sample.
  - The body's graph equals the flow graph the setup
    wrote.
  - The birth choice asks `mayClaim` and nothing else.

### T9 — The claim gate

- **Tier:** planner. **Needs:** T1, T2 (write: both
  edit `api/routes.ts`), T3, and T4 (the gate refuses
  their old subjects). **Gate:** its review passes
  before T10 starts.
- **Write-set:**
  - `api/memberships.ts`
  - `api/routes.ts`
  - `API.md`
  - `tests/api-work-order-claim-assignment.test.ts`
    (new)
- **Consumes:**
  - `mayClaim` (T1).
  - `organizationMembershipHeads(db, organizationId,
    query)` (`api/memberships.ts:353`) and
    `membershipOfHead(head)` (:103). The accepted filter
    is `{ kind: 'state', state: 'accepted' }`.
  - `ApiError` and `HTTP_FORBIDDEN`
    (`shared/http-errors.ts:3`, :60; already imported in
    `api/routes.ts` at :171).
  - `asWorkOrderFlowGraph`.
- **Produces:** `currentMemberIdsAt`,
  `WorkOrderAdmission`, `ADMIT_EVERY_MEMBER`, and
  `admitClaimant` (registry).

Today's shape, at `api/routes.ts`:

- `workOrderOperation<Input>(db, organization, roles,
  workOrderId, messagePair, validate, next)` is at :1852.
- It reads the head at :1864 (404 at :1867-1871) and runs
  `validate()` at :1872.
- The 428 (`latches.kind === 'missing'`) is at
  :1876-1882.
- The 412 for a tag naming no document (`'extra'`) is at
  :1883-1889.
- It takes the latch at :1890 and calls `next` only when
  the latch names the head (:1898-1900). The statement
  judges a stale tag (`'in-order'`, :1901).
- Callers: the claim `postWorkOrderClaimOp` (:1912; its
  route passes `roles`, :4797-4803), the release
  `deleteWorkOrderClaimOp` (:1959, call at :1968), and
  the binding `postWorkOrderBindingOp` (:2376, call at
  :2385).

- [ ] **Red.** Write
  `tests/api-work-order-claim-assignment.test.ts`.
  - **Seats.**
    - `seedAdminSchema` (`tests/test-fixtures.ts:19`)
      seats Tony (XXZ) as admin.
    - `seedOrganizationMember(db, id)`
      (`tests/root-admin-fixture.ts:208`) seats `SARAH`
      and `MEMBER`.
    - `seedAIMember(db, id, name)`
      (`tests/member-fixtures.ts:279`) seats `AI`.
    - Tokens come from `organizationToken(id)`.
  - **Work orders.** Each is born through
    `seedCreatedWorkOrder` (`tests/work-order-fixtures.ts:35`)
    with `claim: 'released'`, by a creator the rule
    admits at `births[1]`. The admitted creator is Sarah
    at Sarah's step, and Tony where no current person is
    listed. T10 will gate the create, so each creator is
    one the rule admits.
  - **Removal.** Remove a member with a PUT of `{ state:
    'removed', at }` to the membership item under its
    ETag, as Tony. Copy the shape at
    `tests/adapters-ai-members.test.ts:191-196`.
  - **Tests:**
    - "an organization admin is refused at a step listing
      only Sarah, and nothing lands" (pin 1, server).
      Tony's claim answers 403, with body
      `work order is not assigned to you`. The head
      ETag and the versions count are unchanged.
    - "a listed member claims" (pin 2): Sarah's claim
      answers 200.
    - "an AI seat named in agentIds claims with its own
      token" (pin 3). The graph has `memberIds [SARAH]`
      and `agentIds [AI]`; AI's claim answers 200.
    - "where the step lists only a removed person,
      nobody, or a removed person and a current AI seat,
      an organization admin claims and a member is
      refused" (pin 4). Each graph gets a fresh work
      order. Tony answers 200 and `MEMBER` answers 403.
      In the third graph, AI answers 200.
    - "a removed person beside a current one keeps the
      admins out". At a step listing a removed person and
      `SARAH`, Tony answers 403 and Sarah answers 200.
      This mirrors T1's `[GONE, SARAH]` case at the
      server.
    - "at an archive step every claim is refused" (pin
      5). Move the head to an `isArchive` node by a
      transition. Tony answers 403, and so does a
      listed member.
    - "an organization admin claims an unplaced head".
      The births name a node the graph lacks. Tony
      answers 200; `MEMBER` answers 403.
    - "a refused claim with a stale tag is 403; with no
      If-Match it is 428" (pin 6).
    - "a removed member whose token is still valid is
      refused". Sarah is listed and removed after her
      token is minted; her claim answers 403.
    - "a holder moved onto a step that does not list
      them is refused when they resend their claim".
      Sarah claims at a step that lists her, then
      transitions to a step that lists only `MEMBER`,
      keeping her claim. Her resent claim answers 403,
      and the versions count is unchanged.
    - "work under a lapsed claim at a step that lists me
      is mine to claim" (pin 9, server). At a step naming
      `MEMBER` and `SARAH`, `MEMBER` claims with an
      `expires_at` already past, as `claimBy` does
      (`tests/api-work-orders-query.test.ts:267`).
      Sarah's claim answers 200, and its version's
      events are `['claim_expired', 'claimed']`.

  Run `api-work-order-claim-assignment`. It FAILS:
  Tony's claim at Sarah's step answers 200.
- [ ] **Implement.**
  - `api/memberships.ts`:

    ```ts
    // The identities of the organization's accepted
    // memberships, of every kind, read now.
    export async function currentMemberIdsAt(
        db: DbAdapter, organizationId: Id,
    ): Promise<ReadonlySet<Id>> {
        const heads = await organizationMembershipHeads(
            db, organizationId, { kind: 'state', state: 'accepted' },
        );
        return new Set(
            heads.map((head) => membershipOfHead(head).identity_id),
        );
    }
    ```

    The flow write law keeps its own read
    (`assertLiveFlowGraphWriteLaw`, :1378-1412). It
    reads inside its transaction, under the
    organization's hold, batched with the program
    families. The rule reads outside the statement.
    The members select at :3970-3995 repeats this read.
    Leave it (ruling 5).
  - `api/routes.ts`:
    - `type WorkOrderAdmission = (head:
      WorkOrderVersion) => Promise<void>;` with
      `const ADMIT_EVERY_MEMBER: WorkOrderAdmission =
      async () => {};`.
    - `admitClaimant(db, organization, roles, actor,
      nodes, nodeId)` asks `mayClaim(nodes, nodeId,
      await currentMemberIdsAt(db, organization), {
      identityId: actor, isOrganizationAdmin:
      roles.includes('admin') })`. When refused, it
      throws `new ApiError('work order is not assigned
      to you', HTTP_FORBIDDEN)`.
    - `workOrderOperation` gains `admit:
      WorkOrderAdmission` right after `messagePair`. It
      awaits `admit(head.version)` after the 428 and
      before the `'extra'` 412. That is `head.version`,
      not `head`, which is `{version, pair}`.
    - The claim passes `(version) => admitClaimant(db,
      organization, roles, actor,
      asWorkOrderFlowGraph(version.flow_graph,
      'work_orders.flow_graph').nodes, version.state)`.
      The release and the binding pass
      `ADMIT_EVERY_MEMBER`.
    - Rewrite the comment above `workOrderOperation`
      (:1843-1851). Its last sentence, "the statement
      refuses it, so no rule of this head is asked",
      becomes: `admit` judges the caller on the head it
      read, after the 428 and before either 412, so a
      refused caller is 403 whatever its tag (RFC 9110
      §13.2.1). A tag naming another head is then
      refused by the statement.
  - `API.md`, "Work-order operations" (:830-842). After
    "…are 409 from the head." (:837-839) add:

    > A claim is refused 403 unless the rule admits the
    > caller at the work order's step, judged on the
    > organization's accepted memberships as read for that
    > claim. The rule admits a current member the step
    > names in `memberIds` or `agentIds`, or an
    > organization admin who is a current member, where
    > `memberIds` names no current member. At an archive
    > step it admits no one. A claim answers 400, 404,
    > 428, 403, 412, then 409.
- [ ] **Prove:**
  - `api-work-order-claim-assignment`
  - every file in T3's table
  - `api-work-order-binding`
  - `api-work-order-transition`
  - `api-work-orders-get-class`
  - `api-foreign-id-ops`
  - `api-documentation-story`
  - `--check`

  A red elsewhere follows execution rule 4.
- [ ] **Commit:** "Refuse a claim the step does not
  assign".
- **Review checks:**
  - The answer order is 400 → 404 → 428 → 403 → 412 →
    409.
  - The roster is read once per claim, outside
    `runStateWrite`; no cache.
  - Release and binding are unchanged in behaviour.
  - The 403 text names no one.
  - The comment states the rule's place.

### T10 — The create gate

- **Tier:** planner. **Needs:** T2, T7, T8, and T9.
  **Gate:** its review passes before T11 and T16.
- **Write-set:**
  - `api/routes.ts`
  - `api/mock-data.ts`
  - `API.md`
  - `ARCHITECTURE.md`
  - `tests/api-work-orders-create.test.ts`
- **Consumes:** `admitClaimant` (T9) and `starkRolesOf`
  (`api/mock-data.ts:437`, made uniform in T8).
- **Produces:** `postWorkOrderCreationOp(db, body, actor,
  messagePair, organization, roles: readonly
  string[])`.

Today, `postWorkOrderCreationOp` (`api/routes.ts:1744`):
- `requireOrganization` :1751
- the validator :1752
- the graph :1756
- the binding 400 :1761
- the record type's 404 :1767-1771
- `runStateWrite` :1772

Its dispatch is at :4770-4774. `PostHandler`'s 7th
argument is `roles` (:747-759). The rehearsal calls it at
`api/mock-data.ts:1117-1128`.

- [ ] **Red** in `tests/api-work-orders-create.test.ts`.
  The graph's post-start node lists one seated member,
  `LISTED`; the creator `UNLISTED` is seated too. Seat
  both through `seedOrganizationMember`. Tests:
  - "an unlisted creator sending three births is 403 and
    stores nothing": 403, and the id's GET is 404.
  - "an unlisted creator sending two births creates
    unclaimed": 201, with no claim on the head. The
    creator's next claim answers 403.
  - "a listed creator sending three births is born
    claimed": 201, with `claim.member_id === LISTED`.
  - "a refused creator resending the same create is 403
    again": the identical body twice answers 403 then
    403, and the GET is 404.

  Run `api-work-orders-create`. It FAILS: the unlisted
  three-birth create answers 201.
- [ ] **Implement.**
  - `postWorkOrderCreationOp` gains `roles`. When the
    validated body carries a third birth, it calls
    `admitClaimant(db, org, roles, actor, graph.nodes,
    <states[1]>)` between the record type's 404 and
    `runStateWrite`.
  - The dispatch passes `roles`.
  - The rehearsal passes `starkRolesOf(trace[0]!.member_id)`.
  - `API.md`, "POST creates (class D)" (:571-587):
    before the `instance` sentence (:576), add

    > A work-order create carries two births, start and
    > post-start, and is born unclaimed, or a third, the
    > creator's claim with state `'claimed'`, which the
    > claim's rule judges at the post-start step: refused,
    > the create is 403 and stores nothing, before the
    > statement's 409 and 410.

    In "Work-order operations", "a work order is born by
    `POST …/work-orders/`" (:841-842) gains "(two
    births, or three with the creator's claim)".
  - `ARCHITECTURE.md:1528-1531`: "whose `events` are
    three births — the start node, the post-start node,
    and the creator's claim —" becomes "whose `events`
    are two births — the start node and the post-start
    node — and the creator's claim where the rule admits
    the creator (`shared/step-claimants.ts`) —".
- [ ] **Prove:**
  - `api-work-orders-create`
  - `api-work-orders-create-instance`
  - `adapters-work-orders`
  - `api-flows-get-reassembly`
  - `workbox-inbox`
  - `work-order-history-oracle`
  - `mock-data-pairs`
  - `mock-data-valid`
  - every file in T3's table
  - the four `api-documentation-*` files above
  - `--check`

  A red elsewhere follows execution rule 4.
- [ ] **Commit:** "Refuse a create claiming an unassigned
  step".
- **Review checks:**
  - The 403 sits after every 400 and the 404, and before
    the statement.
  - A refused resend stores nothing, so it cannot 409.
  - Neither the births nor the body's graph is checked
    against the flow, as today.

### T11 — Available follows the rule

- **Tier:** planner. **Needs:** T1, T3, T6, T7, and T10.
- **Write-set:**
  - `web-app/app/workbox-inbox-rows.ts`
  - `web-app/app/presenters/workbox-inbox.ts`
  - `web-app/workbox/index.ts`
  - `tests/workbox-inbox.test.ts`
  - `tests/browser/workbox-transition.test.ts`
  - `ARCHITECTURE.md`, `TEST-PLAN.md`, `TODO.md`
- **Consumes:** `mayClaim` and `Claimant` (T1), and
  `claimantOf`, `currentMemberIdsOf`, and
  `getOrganizationSeats` (T7).
- **Produces:** `InboxRows.currentMemberIds`, and the
  four-parameter `partitionInboxItems` and
  `buildInboxItems` (registry).

Today:

- `partitionInboxItems(workOrders, activeClaimsByWo,
  currentMemberId)` is at `presenters/workbox-inbox.ts:505`.
  It sorts each work order in turn:
  - An archive goes to archivedByMe when its transition
    is mine; otherwise it is dropped.
  - A live claim goes to claimed when it is mine;
    otherwise it is dropped.
  - Anything else goes to available.
- `buildInboxItems` (:536-551) takes the same arguments.
- `InboxRows` (`workbox-inbox-rows.ts:14-18`).
- `getInboxRows` (:39).
- `queryInboxRows(ctx, text, memberMap)` (:53).
- `web-app/workbox/index.ts`:
  - `listsFrom` :408
  - `matchedListsOf` :418
  - `showMatchedLists` :539, which takes `all.memberMap`
    from the last full read
  - `refreshInboxLists` :495

- [ ] **Red** in `tests/workbox-inbox.test.ts`.
  - `listsOf` (:194-202, 15 calls) takes the current
    members and the claimant. Existing callers pass
    `new Set([DEMO])` and `admin(DEMO)`, which is true
    to `fixtureRoles`. "another member's live claim" and
    "another member's archive" pass `new Set([DEMO,
    otherId])`.
  - The direct calls at :216, :931, and :954 pass the
    same.
  - `admin(DEMO)` keeps two tests green, "an unplaced
    unclaimed head is available" (:402-433) and "an
    unplaced head renders as a degraded row" (:796-),
    because only an organization admin claims an unplaced
    head.
  - "a former member's live claim" (:653-711) stays out
    of Available, because the partition asks about the
    live claim before the rule.
  - New tests:
    - "a step listing only Sarah is in her Available, not
      in an organization admin's" (pin 1, page).
    - "a step that lists nobody is in an organization
      admin's Available, not in a member's" (pin 4).
    - "where a step lists only a person who has left, an
      organization admin sees the row and a member does
      not" (pin 4).
    - "a departed person and a current AI seat: an
      organization admin sees the row, the AI seat sees
      it, a member does not" (pin 4).
    - "work under a lapsed claim at a step that lists me
      is available to me" (pin 9).
    - "a work order born with two births at a step that
      lists LISTED is in their Available" (pin 7, page).
      An unlisted creator creates it through the POST
      with two births. `member(LISTED)` sees it in
      Available; the creator does not.
    - "a search answer's rows split by the rule, with the
      current members of the last full read: a matched
      row at a step that does not admit me is in no
      list". `queryInboxRows(ctx, text, memberMap,
      current)` returns `rows.currentMemberIds ===
      current` (the same set it was handed).

  Run `workbox-inbox`. It FAILS: Tony's Available holds
  Sarah's row.
- [ ] **Implement.**
  - `getInboxRows` reads `getOrganizationSeats(ctx)` in
    its `Promise.all`, beside `getWorkOrders` and
    `getMemberMap`, and returns `currentMemberIds:
    currentMemberIdsOf(seats)`.
    `refreshInboxLists`, the full read, is the one place
    the memberships are read again (the spec's
    Freshness).
  - `queryInboxRows(ctx, text, memberMap,
    currentMemberIds)` carries the last full read's
    roster, exactly as it already carries that read's
    `memberMap` (ruling 4). Its comment, "The members are
    the last full read's", covers both.
  - `showMatchedLists` (:539) passes
    `all.currentMemberIds` beside `all.memberMap`.
  - The partition compares claims and archives with
    `claimant.identityId`. It puts an unclaimed,
    non-archive work order in Available only when
    `mayClaim(wo.flowGraph.nodes, wo.nodeId,
    currentMemberIds, claimant)`.
  - In `index.ts`, `listsFrom` and `matchedListsOf` pass
    `rows.currentMemberIds` and
    `claimantOf(sessionContext())`, so each paint reads
    the token's roles as they now stand. `currentMemberId`
    and `requireCurrentMemberId` stay, because the bulk
    bar's Release (:275-276) and `heldByAnother`
    (:292-304) still use them.
  - The bulk bar's Claim `can` (:260-261) acts only on
    drawn rows, which the partition has already judged.
    Leave it (ruling 2).
  - The four waits are the spec's second purposeful
    covenant change, in `workbox-transition.test.ts`.
    Each sends a row on to Review, which does not list
    the admin, and waited for it in Available. Each now
    waits for the row to leave my lists. Add, above
    `BOX_EMPTY`:

    ```ts
    // A row sent on to a step that is not mine leaves my
    // lists once they have read again. A list is still
    // drawn: a failed read paints an error state, which
    // draws none.
    function leftMyLists(id: string): string {
        return `document.querySelector(`
            + `'#work-order-lists [data-inbox-list]') !== null`
            + ` && document.querySelector(`
            + `'#work-order-lists [data-work-order-card="${id}"]'`
            + `) === null`;
    }
    ```

    `#work-order-lists` is fixed markup, so it proves
    nothing. Every successful paint draws a
    `[data-inbox-list]`, rows or not; a failed read paints
    an error state, which draws none. The first clause
    keeps the wait from passing on one.

    The four waits, by test name:
    - "fill and submit moves the box to my next work
      (WB11)" (≈:289-291). Its comment becomes "Review
      does not list me: once the lists have read again,
      the row has left them, and other work of mine is
      available." It waits on `leftMyLists(id)` and on
      `#available-list [data-work-order-card]` being
      present, because the next row is read from
      Available just below.
    - "a transition to a step that is not mine opens my
      topmost claimed work order" (≈:393-395).
    - "the box never reopens the work order it sent on"
      (≈:453-455). Its comment above becomes "Searching
      for its id draws this work order alone, so after
      the move no row is drawn."
    - "a row opened while a transition is in flight
      keeps the box" (≈:592-594). Its comment becomes
      "The bell's refresh has painted once the sent-on
      work order has left my lists."

    Each of the last three becomes `await
    page.until(leftMyLists(id), 'the row gone from my
    lists')`.
  - `ARCHITECTURE.md:1575-1582` becomes:

    > The workbox inbox is personal and assigned.
    > `buildInboxItems` takes the current members and the
    > claimant and splits heads into available-to-me,
    > claimed-by-me, and archived-by-me. Available holds
    > an unclaimed work order only where `mayClaim`
    > (`shared/step-claimants.ts`) admits me: its step
    > names me, or, for an organization admin, names no
    > current person. Another member's live claim is
    > omitted. Another member's archive is omitted.
    > Reads stay all-see-all: every member reads every
    > work order.
  - `TEST-PLAN.md`:
    - The intro (:5925-5931) says Available-to-me is the
      work at a step where I may claim, and drops the
      TODO pointers.
    - WB20 (:5933-5947): "any node" becomes "at a step
      where I may claim"; pin the new test names.
    - WB22 (:5955-5968) has four parameters,
      `(workOrders, activeClaimsByWo, currentMemberIds,
      claimant)`, and "exactly these four arguments".
  - `TODO.md:4300-4305`: remove the coverage bullet
    "Available listing a work order whatever its node's
    members…", whose WB20 claim has changed.
- [ ] **Prove:**
  - `workbox-inbox`
  - `presenter-workbox-inbox`
  - `presenter-workbox-pills`
  - `workbox-next`
  - `adapters-work-orders`
  - `deno check --frozen tests web-app`
- [ ] **Commit:** "List only claimable work under
  Available".
- **Review checks:**
  - The partition asks the archive question, then the
    live claim, then the rule, in that order.
  - The roster is read only with the full read, and a
    search carries it the way it carries `memberMap`.
    No other copy is kept.
  - The only changed `page.until` expressions are the
    four waits.
  - TEST-PLAN and ARCHITECTURE agree with the code.

### T12 — The box says "Not assigned to you"

- **Tier:** planner. **Needs:** T7, T11, and T14 (write:
  `work-order-box.ts`).
- **Write-set:**
  - `web-app/app/presenters/workbox-detail.ts`
  - `web-app/workbox/work-order-box.ts`
  - `tests/presenter-workbox-detail.test.ts`
  - `TEST-PLAN.md`
- **Consumes:** `mayClaim`, `claimantOf`,
  `currentMemberIdsOf`, and `getOrganizationSeats`.
- **Produces:** `WorkOrderRead.currentMemberIds` and the
  presenter's `claimable` (registry).

Today:

- `WorkboxDetailPresenter`'s constructor is at
  :236-257. Its arguments are `(workOrder, transitions,
  fieldValuesByEvent, activeClaim, memberMap,
  currentMemberId, attributeMap, instanceValues, binding,
  _pickerItems = [], conflictNotice = null)`.
- `#buildClaimPlace` is at :473-489, with its comment at
  :467-472. Another member's claim renders
  ``html`<span id="work-order-claim" class="text-sm
  text-muted">${label}</span>` ``.
- The box builds the presenter at
  `work-order-box.ts:369-383`. `WorkOrderRead` is at
  :71-84. `readWorkOrder` is at :639; its wave 1 reads
  `getWorkOrder`, `getWorkOrderVersions`,
  `getMemberMap`, and `getRecordForWorkOrder`.

- [ ] **Red** in `tests/presenter-workbox-detail.test.ts`.
  `makePresenter` (:231-289) takes a required
  `claimable: boolean` and loses its `= {}` default.
  Each of its 27 calls passes `claimable: true`, the
  claim place each pins today. New tests:
  - "an unclaimed work order I may not claim shows Not
    assigned to you and no Claim" (pin 8). With
    `claimable: false` and no claim, the page includes
    `Not assigned to you`, has no `#work-order-claim-btn`,
    and its transitions are disabled.
  - "an unclaimed work order I may claim offers Claim".
    With `claimable: true`, `data-claim="claim"` is
    present.

  Run `presenter-workbox-detail`. It FAILS: the page
  offers Claim.
- [ ] **Implement.**
  - The constructor gains `claimable: boolean` after
    `currentMemberId`.
  - `#buildClaimPlace`: with no claim and
    `!claimable`, it returns ``html`<span
    id="work-order-claim" class="text-sm text-muted">Not
    assigned to you</span>` ``. The archive case still
    comes first. Its comment adds the case.
  - `WorkOrderRead` gains `currentMemberIds`.
    `readWorkOrder` reads `getOrganizationSeats(ctx)` in
    wave 1.
  - The box passes `mayClaim(read.workOrder.flowGraph.nodes,
    read.workOrder.nodeId, read.currentMemberIds,
    claimantOf(sessionContext()))`.
  - `TEST-PLAN.md`, WB28 (:5564-5577), adds: "an
    unclaimed one not assigned to me: the words 'Not
    assigned to you' and no button". Pin the new test.
- [ ] **Prove:**
  - `presenter-workbox-detail`
  - `workbox-inbox`
  - `deno check --frozen web-app tests`
- [ ] **Commit:** "Show Not assigned to you in the
  work-order box".
- **Review checks:**
  - The words name no one.
  - Transitions stay disabled as for any work order I
    do not hold.
  - The seats read rides wave 1.
  - The other 27 cases changed only by `claimable:
    true`.

### T13 — Next work asks the rule

- **Tier:** coder. **Needs:** T12.
- **Write-set:**
  - `web-app/app/workbox-next.ts`
  - `web-app/workbox/work-order-box.ts`
  - `tests/workbox-next.test.ts`

- [ ] **Change.**
  - At `work-order-box.ts:573`, `stepIsMine(moved,
    this.#memberId)` becomes `mayClaim(moved.flowGraph.nodes,
    moved.nodeId, read.currentMemberIds,
    claimantOf(sessionContext()))`, where `read` is the
    read the transition latched. Drop the
    `stepIsMine` import (:49).
  - Delete `stepIsMine` (`workbox-next.ts:14-24`) and
    the comment at :6-9, which says the lists show the
    whole pool. That comment names the TODO entry, so
    deleting it is a step of the close protocol.
  - `nextWorkOrder`'s exclusion of the work order just
    sent on stays.
  - Delete the four `stepIsMine` tests
    (`tests/workbox-next.test.ts:105-119`). Their facts
    are T1's cases: "a current member the step names…",
    "an id named nowhere…", "no one may claim at an
    archive step", and "an organization admin stands in
    at a node the graph no longer holds; a member does
    not". No new red is needed: the rule is pinned at
    T1, and this commit wires it.
  - **Orphans to remove** (`noUnusedLocals`):
    - In `web-app/app/workbox-next.ts`, the imports
      `WorkOrder` (:1) and `Id` (:2), which only
      `stepIsMine` used.
    - In `tests/workbox-next.test.ts`:
      - the `stepIsMine` import
      - `ME` and `OTHER` (:22-23)
      - `node()`
      - `GRAPH` (:42-)
      - `at()` (:53-55)
      - the `DEFAULT_LOCK_TIMEOUT`, `GraphNode`, and
        `WorkOrderFlowGraph` imports

      Each goes only if nothing else in the file still
      uses it; `deno check` decides.
- [ ] **Prove:**
  - `workbox-next`
  - `presenter-workbox-detail`
  - `deno check --frozen web-app tests`
- [ ] **Commit:** "Send the box on by the claim rule".
- [ ] **Layer 2 checkpoint 2** (execution rule 6):
  `./bin/test browser` on this commit, the last page
  task. If Chrome cannot run, report "not run".
- **Review checks:**
  - No other caller of `stepIsMine` exists (grep).
  - The judgment uses the latched read's members.
  - `nextWorkOrder` is unchanged.

### T14 — Move the claim refusal message (pure move)

- **Tier:** coder. **Needs:** nothing.
- **Write-set:** `web-app/workbox/work-order-box.ts` and
  `web-app/app/workbox-refusal.ts` (new).

- [ ] **Move** `refusalMessage(err, releasing)`
  (`work-order-box.ts:703-712`) unchanged into a new
  `web-app/app/workbox-refusal.ts`, exported, with the
  imports it needs (`RequestError`, `HTTP_CONFLICT`). The
  box imports it. In `work-order-box.ts`, remove the
  `HTTP_CONFLICT` import (:57), whose only use (:707)
  moves away. `RequestError` and
  `HTTP_PRECONDITION_FAILED` stay, because :547-548
  still uses them.
- [ ] **Prove:** `deno check --frozen web-app tests`, and
  `git diff -M` shows a pure move.
- [ ] **Commit:** "Move the claim refusal message to its
  own module".
- **Review checks:** the body and the comment are
  byte-identical.

### T15 — Toast a refusal not assigned to you

- **Tier:** coder. **Needs:** T11 (write:
  `web-app/workbox/index.ts`) and T14.
- **Write-set:**
  - `web-app/app/workbox-refusal.ts`
  - `web-app/workbox/index.ts`
  - `tests/workbox-refusal.test.ts` (new)
- **Produces:** `NOT_ASSIGNED_TOAST` and
  `creationRefusalMessage` (registry).

- [ ] **Red.** Write `tests/workbox-refusal.test.ts`:
  - "a claim refused 403 toasts that it is not assigned
    to you": `refusalMessage(new RequestError(…403…),
    false)` returns `'This work order is not assigned to
    you'`.
  - "a release refused 403 keeps its own words".
  - "a 409 still toasts that someone else holds it".
  - "a create refused 403 toasts that it is not assigned
    to you; any other failure toasts the old words".

  Build each error as `new RequestError(message, status,
  responseMessage({ error: message }, {}, status))`.
  `RequestError(message, status, response: HttpMessage)`
  is at `shared/http-errors.ts:38`, and
  `responseMessage(body, lines, status)` is at
  `tests/fixtures/response-message.ts:7`.

  Run `workbox-refusal`. It FAILS.
- [ ] **Implement.**
  - `export const NOT_ASSIGNED_TOAST = 'This work order
    is not assigned to you';`
  - `refusalMessage` answers it for a claim's
    `HTTP_FORBIDDEN`, before the 409 case. A release's
    403 keeps its own words: no release is refused for
    assignment.
  - `creationRefusalMessage(err)` answers it for 403,
    else `'Failed to create work order'`.
  - The create's catch (`index.ts:872-881`) toasts
    `creationRefusalMessage(err)`.
  - A refused claim already re-reads the lists through
    the box's `claimRefused` path (`index.ts:178-180`,
    fired at `work-order-box.ts:431`), so the 403 takes
    it unchanged.
- [ ] **Prove:**
  - `workbox-refusal`
  - `deno check --frozen web-app tests`
- [ ] **Commit:** "Toast a claim not assigned to you".
- **Review checks:**
  - The 409 toast is unchanged.
  - No copy names who a step lists.

### T16 — The API documentation's 403s

- **Tier:** coder. **Needs:** T8b (write:
  `web-app/api-documentation/`), T9, and T10.
- **Write-set:**
  - `web-app/app/api-documentation-answers.ts`
  - `tests/api-documentation-answers.test.ts`
  - `web-app/api-documentation/`

`forbiddenOf` is at :629-687, called at :348. Its
organization branch (:635-646) keys on `facts.nest ===
ORGANIZATIONS && facts.owned`. `facts.verb` is lower
case, and `facts.pattern` looks like
`'organizations/:id/work-orders/'`.

- [ ] **Red** in `tests/api-documentation-answers.test.ts`,
  reading answers as that file does. Test "the claim's
  and the create's 403 name the assignment":
  - the PUT `organizations/:id/work-orders/:id/claim`
    403 includes `'Or the work order is not assigned to
    you.'`
  - the POST `organizations/:id/work-orders/` 403
    includes `'Or the create claims a step not assigned
    to you.'`

  Run `api-documentation-answers`. It FAILS.
- [ ] **Implement** in the organization branch, keyed on
  `facts.verb` and `facts.pattern`. Then run
  `./bin/generate-api-documentation`.
- [ ] **Prove:**
  - `api-documentation-answers`
  - `api-documentation-story`
  - `api-documentation-determinism`
  - `--check`
- [ ] **Commit:** "Name the unassigned claim in the API
  documentation".
- **Review checks:** only those two answers' text
  changed in the regenerated tree.

### T17 — TEST-PLAN subjects and cross-checks

- **Tier:** coder. Every choice below is decided.
- **Needs:** T6, T12 (write: `TEST-PLAN.md`), and T13.
  T13 deletes two test names this task re-pins.
- **Write-set:** `TEST-PLAN.md`. Anchor each edit on its
  quoted text; T11 and T12 shifted the lines.

The second member, wherever a case needs one Review
lists, is **Sarah Chen in a second cookie jar**, minted
as WB18 and SV6 mint one. Review lists her. Where a case
needs a second member at Data Capture, it is **Marcus
Johnson** in a second jar; Data Capture lists him.

- [ ] **WB11** (≈:5603-5618). "once the lists refresh —
  the row now in available-to-me, its claim released by
  the move —" becomes "once the lists refresh — the row
  gone from my lists, since Review is not my step —",
  matching T11's wait.
- [ ] **WB13** (≈:5709-5716): no change. Tony could
  claim the row only where the rule admits him, so after
  the release it is in his Available again.
- [ ] **WB13a** (≈:5720-5732). Its seeded sentence
  becomes: "On a seeded work order born claimed —
  `pJ3ifccWP7aUR3G66Wv8Dg`, at Negotiation, claimed as
  Sarah Chen in a second jar, since Negotiation lists
  her — its first claim records `claim_expired` for Lisa
  Wang's lapsed birth claim, then `claimed`. The seeded
  rows in Tony's lists are born unclaimed." The pin name
  stays; T3 moved its subject to the same work order.
- [ ] **WB14** (≈:5836-5853), **WB19a** (≈:5755-5791),
  and **WB19b** (≈:5792-5835). Their subject is WB11's
  work order, now at Review. Each is driven as Sarah
  Chen in her second jar:
  - WB19a opens two tabs in her jar.
  - WB19b's Records page Save is hers.
  - WB14's "If the work order is not claimed-by-me,
    first press Claim" and its "Archived by Me lists it"
    are hers.

  Each case's Subject line says so.
- [ ] **WB18** (≈:5881-5923). Sarah Chen becomes Marcus
  Johnson, whom Data Capture lists. Sarah would now see
  "Not assigned to you", not "Claim", and her claim would
  meet 403 before 412. Marcus is no organization admin,
  so "Claimed by Member without PII" holds for him.
- [ ] **WB24** (≈:5266-5289). The example name
  "Customer Onboarding: 2 claimed by me of 7" becomes
  "Customer Onboarding: 2 claimed by me of 4". Of the
  seeded Customer Onboarding rows, Tony's lists now hold
  only the four at Data Capture; the two at Review are
  not his step. The example shows the name's form; the
  walker's counts follow the walk.
- [ ] **WB30** (≈:5619-5650).
  - (a) becomes: "In the flow designer, add Tony Stark
    to Customer Onboarding's Review members and save. A
    work order keeps the graph it was born with, so
    create a Customer Onboarding work order, submit it
    to Review, and claim it there. Fill Reviewer Notes,
    scroll to "needs revision", and click it." Its PASS
    is unchanged. Then: "Remove Tony from Review's
    members again, so the seeded roster stands for the
    cases after." This mirrors `listTheCallerAtReview`
    (T6).
  - In (d), "PASS: it shows in available-to-me, and the
    box empties" becomes "PASS: it leaves my lists, and
    the box empties".
  - "The roster decides only where the box goes: the
    lists still show every unclaimed work order (TODO.md,
    "Assigned workbox pool")." becomes "The step's list
    decides both the lists and where the box goes."
  - Two pins are re-pinned. `tests/workbox-next.test.ts
    'a step whose roster lists me is mine'` becomes
    `tests/step-claimants.test.ts 'a current member the
    step names in memberIds may claim'`.
    `tests/workbox-next.test.ts 'an archive node is never
    mine'` becomes `tests/step-claimants.test.ts 'no one
    may claim at an archive step'`.
- [ ] **WB14's pin** (≈:5852-5853, split across two
  lines): `tests/workbox-next.test.ts 'an archive node is
  never mine'` becomes `tests/step-claimants.test.ts 'no
  one may claim at an archive step'`.
- [ ] **FS9** (≈:6264-6274). "(cross-check against the
  Workbox)" becomes "(cross-check against `GET
  organizations/:id/work-orders/`, which serves every
  work order to every member; the Workbox lists only the
  work each member may claim)". The pin's "exploratory —
  the cross-check of the card's WIP count against the
  Workbox" follows.
- [ ] **Sweep.** `grep -n "workbox-next.test.ts 'a step
  whose roster\|never mine'" TEST-PLAN.md` returns
  nothing.
- [ ] **Commit:** "Name claimants the rule admits in the
  test plan".
- **Review checks:**
  - Every PASS line proves what it proved.
  - Every subject is listed at the step it acts on.
  - Every re-pinned name exists in
    `tests/step-claimants.test.ts`.

### T18 — Close the entry in TODO.md

- **Tier:** coder. **Needs:** T11 (write: `TODO.md`) and
  T17. It runs last, by the close protocol.
- **Write-set:** `TODO.md`.

`## Close protocol` (`TODO.md:5286-5292`): the pin flips
red, the test moves to the new truth, then the bullet and
its named comment go. T13 took the comment. Anchor on
text; this task's own removal shifts every line below
:83.

- [ ] Remove the "Assigned workbox pool" bullet
  (:83-105, `Rank: 2 · II · C1`). The spec's "C1 becomes
  C2" is moot once the bullet goes.
- [ ] `## Sequencing` (:5276-5278) becomes "- Chats →
  Processes; Chats and Processes → Headless AI worker".
  Both of the pool's clauses go.
- [ ] "Headless AI worker" (:180-211). Its text never
  named the pool, so there is nothing to drop from what
  it consumes. Add: "Revisit rule 3's `memberIds`-only
  count (`shared/step-claimants.ts`) together with
  readiness's (`validateFlowForCreation`): a step whose
  only claimant is an AI seat is otherwise shared with
  every organization admin."
- [ ] "Processes" (:123-179). Its "Kept: … all-see-all."
  says that reads stay all-see-all while the workbox pool
  is assigned (`shared/step-claimants.ts`).
- [ ] Add two `## Later work` entries, each placed by the
  key (`TODO.md:9-14`, :53-55), with the spec's text from
  its `## TODO.md`:
  - "**A move needs the mover's live claim.**" … `Rank:
    2 · II · C1`. Place it after the last `2 · II · C1`
    entry, the one ending "Format characters pass
    `isMailbox`.", and before "The per-process stream cap
    is shared by every tenant."
  - "**A work-order operation's refusals precede its
    412.**" … `Rank: 2 · IV · C1`. Place it after "The
    token endpoint's older refusals pass their reason
    through as `error`." and before "The bell is
    imprecise."

  Refresh the spec's line citations in both entries to
  today's: `postWorkOrderTransitionOp` is at
  `api/routes.ts:2216`, and the binding refusals are at
  ≈:2376-2400 after T9.
- [ ] **Commit:** "Close the assigned workbox pool in the
  docs".
- **Review checks:**
  - Each new entry sits where the key puts it.
  - No other entry changed.
  - Nothing in the tree still names "Assigned workbox
    pool" except `docs/superpowers/`. Check with
    `grep -rn`.

### T19 — Whole-branch review, squash, Layer 1 and Layer 2

**The architect's.** The executing planner stops after
T18 and its reviews, runs the unsquashed
`./bin/test validate`, and reports (execution rule 7).

- [ ] **Whole-branch review** of the unsquashed commits,
  with any fix round as fixups.
- [ ] **Squash**, locally: the plan commit stays first,
  then F1, F2, and F3 (execution rule 8).
- [ ] **Layer 1:** `./bin/test validate`. It needs no
  Chrome and no Docker, and runs in the sandbox with the
  two exports.
- [ ] **Layer 2:** `./bin/test validate browser`.
  - It needs Chrome. Use `FA_CHROME`, which defaults to
    `/Applications/Google Chrome.app` (present on this
    machine), or attach with `FA_CHROME_DEBUG_URL`,
    which runs the files one at a time.
  - It needs no Docker. Each file listens on
    127.0.0.1:0.
  - Chrome is expected to fail inside the Seatbelt
    sandbox, so run this outside it, or against an
    operator-run Chrome. A layer that cannot run is
    reported as not run, never green.
  - Watch two tests in `workbox-box.test.ts`: "a lists
    repaint keeps the page where it is" (:792, 1280×800)
    and "a pills repaint keeps the page where it is"
    (:831, 1280×500). Both need the page to scroll, and
    Tony's Available falls from 14 seeded rows to 5.
    Checkpoint 2 will have shown whether either is red.
    - If it is red because the page no longer scrolls,
      its subject moves: a shorter viewport, set before
      `openWorkbox`.
    - If it is red for any other reason, it is a defect.
- [ ] **Not required:** `./bin/test postgres` (Docker,
  127.0.0.1:5432 free). It would prove the new
  membership read on the Postgres backend; run it if the
  operator asks.
- [ ] **Report** the branch name and its commits. The
  operator merges.

## Drift absorbed (2026-12-12 plan → today)

- **Line numbers.** Nearly every citation moved:
  - `api/routes.ts`: the claim op went from :1890 to
    :1912, `workOrderOperation` from :1830 to :1852,
    and the create from :1722 to :1744.
  - `api/validators.ts`: the create validator went from
    :3524 to :3376.
  - The ARCHITECTURE.md paragraphs moved by about 270
    lines, and TEST-PLAN.md and TODO.md by a lot.

  Every task cites today's lines.
- **Pair count.** It is 2585, not 2565.
- **Seed roles.** `starkRolesOf` already exists
  (`api/mock-data.ts:437`), and the role ternary has
  three copies. T8 makes them one. The rehearsal passes
  `starkRolesOf`, so no new roles helper is written.
- **AI memberships.** The AI seats land in the same
  wave as the people, before every create, not after
  them as the old plan said.
- **The story's claim sample.** It moved to
  `nTIlwHvYCLLpcgDPpZfJsw` (Data Capture), so Sarah is
  refused there. T4 moves it to Review.
- **New Layer 1 subjects.** Two tests the old plan
  missed are now in T3:
  - `mock-data-work-order-bindings` (:112-135: Tony
    claims at Review).
  - `workbox-inbox`'s "another member's archive is
    omitted".

  Two of the old plan's moves were wrong:
  - `derive-states-union` needs no M1: its creator's
    token is an admin's.
  - `mock-data-pairs` :1246 claims at Archive, so its
    move is required whatever the seed does.
- **Layer 2.** The spec's list missed three places, all
  now in T6:
  - `flow-stats`'s `completeAlong`
  - all of `workbox-search`
  - the `workbox-box` subjects at :455, :684, and
    :868-880

  `workbox-pills` needs nothing. Marcus Johnson's email
  is `seedAddress('marcus.johnson')`, not the old plan's
  literal. `NOT_CAPTURED` changed id.
- **Bulk bar.** The `ListSelection` bar
  (`web-app/workbox/index.ts:206-304`), with bulk Claim
  and Release, landed after the spec. Its Claim acts on
  drawn rows only, so it follows the partition. A
  stale-roster 403 there is reported by
  `ListSelection`'s own fault path (ruling 2).
- **Toasts.** The claim toast comes from
  `refusalMessage` (`work-order-box.ts:703`). The
  create's catch toasts one fixed message. T14 and T15
  make both testable at Layer 1.
- **Documents.** TEST-PLAN.md has passages the spec and
  plan missed, now in T11 and T17:
  - the section intro (:5925-5931)
  - WB13a's seeded claim
  - WB14, WB19a, and WB19b's subject
  - WB24's count
  - the pins of WB14 and WB30 to tests T13 deletes

  The "Headless AI worker" entry never named the pool.
- **Search roster.** A search carries the last full
  read's roster as it carries that read's `memberMap`
  (ruling 4). `refreshInboxLists` is the one re-read.
- **Seeded counts.** Data Capture holds 4 live work
  orders, not 5, and Tony's Available falls from 14 rows
  to 5.
- **The story's create sample.** It is posted by the
  story member, and no seeded post-start step lists her.
  T8b lists her through the flow first.
- **Spec errata, for the record (the spec is not
  edited):**
  - `seedCreatedWorkOrder` has 27 users, not 28.
  - No work order is born on `createArchiveGraph`.
  - The service-admin refusal is
    `invitations-domain.ts:1886`, and it answers 409.
  - The stored seed pairs carry no roles: "roles at
    mint" is a comment.

## Rulings

The architect's rulings on the first plan's open
questions, 2026-12-18:

1. **An organization admin stands in only while a
   current member.** This follows Commandment II and the
   spec's "every judgment reads the current members".
   T1's case stands, and T9's API.md sentence says it.
2. **Bulk Claim's 403: no change.** `ListSelection`'s
   run already stops, reports the fault, and reads
   again, so the refusal is visible. The bar is outside
   the spec.
3. **Squash shape: the plan commit, then F1, F2, and
   F3** (execution rule 8).
4. **Search roster: the last full read's.** It travels
   with `memberMap`. The spec's Freshness makes
   `refreshInboxLists` the one re-read (T11).
5. **The members select's twin read stays.** There are
   only two instances, and it is out of scope.
6. **No spec errata commit.** `## Drift absorbed`'s list
   is the record.
7. **Land order against neighbouring branches is the
   operator's, at merge.** The survey below stands.

## Neighbouring branches (write-set overlap, at 2026-12-18)

- **`chats`** (21 ahead, contains master) overlaps in
  five files: `api/routes.ts`, `api/validators.ts`,
  `TODO.md`, `TEST-PLAN.md`, and
  `tests/api-organization-isolation.test.ts`.
  - Its hunks are new imports, a chat route block, and
    `postInstanceDeleteOp` additions. None is in the
    work-order ops or the create validator.
  - In TODO.md it touches the header, :1146, :2749, and
    :5325. TEST-PLAN.md is one line, :739.
  - In the isolation test it adds lines at :137.

  A textual rebase is likely clean.
- **`processes`** (2 ahead) overlaps only in TODO.md,
  where it rewrites three things T18 edits:
  - the "Processes" entry (:123-)
  - the "Headless AI worker" Consumes sentence (:204-)
  - `## Sequencing` (:5276)

  Whichever lands second re-applies its TODO edits by
  hand.
- **`workflows-rename`** (2 ahead, docs only today)
  overlaps in no file yet. Its program renames
  everything, `isArchive` and `flowGraph` included.
- **`sqlite-backend`** (40 ahead, 310 behind, stale)
  overlaps in 23 files:
  - `api/mock-data.ts`
  - `api-documentation-story.ts`
  - ARCHITECTURE.md, TEST-PLAN.md, and TODO.md
  - `tests/browser/fixtures.ts`
  - most of T3's test files, plus `adapters-work-orders`,
    `api-documentation-answers`, `api-work-orders-create`,
    and `work-order-history-oracle`

  It is the heaviest overlap.

## Coverage (spec item → task)

| Spec item | Task |
|---|---|
| The rule: three clauses, `agentIds` absent means none, reads the current members | T1 |
| Server, claim: 403 in its place, release and binding unchanged, the comment rewritten | T9 |
| Server, create: two births or three, a third must be `'claimed'` (400) | T2 |
| Server, create: 403 for an unadmitted three-birth create; the dispatch passes roles | T10 |
| `createdVersion` takes the claim as optional | T2 |
| Current members read once, outside the statement | T9 (and T10 uses it) |
| Page: Lists | T11 |
| Page: Reads (memberships beside the work orders; roles as record-panel reads them) | T7 (`claimantOf`), T11 |
| Page: Freshness (`refreshInboxLists` re-reads the memberships) | T11 |
| Page: Next work (`stepIsMine` becomes the rule; its comment goes) | T13 |
| Page: The box, "Not assigned to you" | T12 |
| Page: A refused claim's toast and re-read | T14, T15 |
| Page: Create sends the claim birth only where admitted | T7 |
| Page: Create's 403 toast | T15 |
| Seed: birth choice by the rule | T8 |
| Seed: rehearsal passes the creator's roles | T10 |
| Seed: pair count does not move | T8 (proved) |
| Pin 1 (Tony refused at Sarah's step; row in her Available, not his) | T9, T11 |
| Pin 2 (a listed member claims) | T9 |
| Pin 3 (an AI seat in `agentIds` is admitted; an unnamed id is refused) | T1, T9 |
| Rule 3 counts current `memberIds` only (`[GONE, SARAH]` keeps admins out) | T1, T9 |
| Pin 4 (removed, nobody, removed and AI: admin yes, member no, AI yes) | T1, T9, T11 |
| Pin 5 (archive: every claim 403) | T1, T9 |
| Pin 6 (refused with a stale tag is 403; with no If-Match, 428) | T9 |
| Pin 7 (create: 403 and nothing stored, 201 unclaimed, claimed, 400) | T2, T10, T11 |
| Pin 8 (the box) | T12 |
| Pin 9 (lapsed claim at my step) | T9, T11 |
| Covenant 1: the oracle's one claimed birth | T8 |
| Covenant 2: the four browser waits | T11 |
| Layer 1 subject moves (`seedCreatedWorkOrder` users, `nodes: []` graphs, `mock-data-pairs`) | T2, T3 (and execution rule 4 in T8–T11) |
| Layer 2 subject moves (transition, box, flow-stats, search; pills checked) | T5, T6 (checkpoint 1), T19 |
| ARCHITECTURE.md workbox visibility | T11 |
| ARCHITECTURE.md create births | T10 |
| API.md work-order operations (claim 403, order) | T9 |
| API.md create (two or three births, 403) | T10 |
| API documentation: claim and create 403 | T16 |
| API documentation: story claim sample's subject | T4 |
| API documentation: create sample, a three-birth create by a subject the rule admits | T8b |
| TEST-PLAN.md WB20, WB22, section intro | T11 |
| TEST-PLAN.md WB28 | T12 |
| TEST-PLAN.md WB11, WB13, WB13a, WB14, WB18, WB19a, WB19b, WB24, WB30, FS9; re-pins of WB14 and WB30 | T17 |
| TODO.md coverage bullet (WB20 "any node") | T11 |
| TODO.md close: bullet, Sequencing, Headless line, Processes line | T18 |
| TODO.md new: "A move needs the mover's live claim" | T18 |
| TODO.md new: "A work-order operation's refusals precede its 412" | T18 |
| Close protocol: the named comment (`workbox-next.ts:6-9`) | T13 |
| Fixture `work-order-histories.json` re-pin (none needed; confirmed) | T8 |
| Layer 1 and Layer 2 runs | checkpoints after T6 and T13; the planner's unsquashed Layer 1 after T18; T19 (the architect) |
