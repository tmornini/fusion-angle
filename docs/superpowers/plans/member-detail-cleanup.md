# The member detail page holds what it edits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** An AI or service save latches the read the page
was formed from, Cancel recovers a superseded member for all
three kinds, the three member presenters share one chrome,
and the dead AI and roster code is gone.

**Architecture:** `getAIMember` and `getServiceMember` answer
a detail value, `{ kind, member, document }`, whose
`document` the page state holds and the save latches. The
save follows the human save: the PUT's answer becomes the
held document, then a ticketed reload. A `stale` flag, the
project panel's, makes Cancel and Escape read again after an
ignored refresh or a failed save. One exported loader reads
the admin seats for a human alone. The member shell, the
action buttons and the seat removal affordance move to
`web-app/app/presenters/member-detail-chrome.ts`.

**Tech Stack:** Deno 2.9.8, `Deno.test` with `@std/assert`,
the in-process facade (`tests/in-page-facade.ts`), the
memory backend, and the Layer 2 CDP fixtures
(`tests/browser/fixtures.ts`).

**Spec:** `docs/superpowers/specs/member-detail-cleanup-design.md`
(commit `f06f6c7dc`). The plan argues from it. Read both.

## Global Constraints

This section is the implementer brief. Every task's
implementer gets it verbatim, from the next line to the
end of the section, followed by the task's own text.
Subagents read no AGENTS.md.

Go to Medium Church!

**Where.** Work only in
`/Users/tmornini/code/fusion-angle/.worktrees/member-detail-cleanup`,
branch `member-detail-cleanup`. Run every command from
there. Never run `./bin/deploy --render`, `./bin/build`,
the seed or the wipe. Never rebase, merge, push, or create
a worktree, and never pass `isolation` to an Agent
dispatch.

**Sandbox.** Before any `deno` or `./bin/test` command,
export these:

```bash
export DENO_DIR="$TMPDIR/deno-dir"
export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"
```

`.git/worktrees` is read-only inside the sandbox, so run
each `git commit` outside it. So does any command that
launches Chrome: a sandboxed launch fails with "Chrome
DevToolsActivePort timed out". Run one script at a time:
a here-document's temp file (`sh-thd-…`) lands in the
tree, and a second script then sees a dirty tree.

**Edit loop.** `LOOP tests/NAME.test.ts` in a task means
this command, the flags `run_memory` builds in `bin/test`.
It runs one file and asks nothing of the tree. Add
`--filter 'test name'` to run a single test.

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

**Browser file.** `BROWSER` in a task means this command,
outside the sandbox. It runs
`tests/browser/member-save-conflict.test.ts` as
`bin/test-browser` runs each file: on a fresh bundle, with
three preloads and `--sanitize-resources` alone. A file
run with no `FA_BROWSER_SEED` seeds its own
(`tests/browser/fixtures.ts:122-125`). The page runs the
bundle, not the tree, so each run bundles again.

```bash
export DENO_DIR="$TMPDIR/deno-dir"
SITE="$(mktemp -d "$TMPDIR/fusion-site.XXXXXX")"
bash -c 'source bin/build-lib && bundle_client "$1"' \
    _ "$SITE" > /dev/null
FA_STATIC_ROOT="$SITE" \
FA_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
TZ=UTC deno test --frozen --no-check --sanitize-resources \
    --allow-env --allow-read --allow-write \
    --allow-net --allow-run \
    --preload ./tests/hmac-test-key.ts \
    --preload ./tests/local-storage-stub.ts \
    --preload ./tests/worker-name-prefix.ts \
    tests/browser/member-save-conflict.test.ts
rm -rf "$SITE"
```

**Commit.** "Commit `<subject>`" in a task means all of
the following:
1. Stage by path only (`git add <path>…`), never
   `git add -A` and never `git commit -a`.
2. Run this, outside the sandbox. The body is these two
   trailer lines, verbatim, and nothing else:

   ```bash
   git commit -m "<subject>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
   Claude-Session: https://claude.ai/code/session_011JnmyCCHqg99NLuFvyeSuJ"
   ```

3. Run `./bin/test validate --syntax` on the clean tree.
4. Keep the subject exact: the squash finds each task's
   tip by it. A fix round amends the task's commit.

The subject is the one the task names: about 50
characters, in the present-tense imperative. Each commit
holds one concern, red before green. Never move or rename
and change content in the same commit. Every form of
`./bin/test` refuses a dirty tree: commit, then run.

**Voice.** 78-column lines in every file
`./bin/test lint` lints (code and scripts, not `.md`).
4-space indent. No inline styles: CSS custom properties
and classes, per DESIGN-SYSTEM.md. `grant` is a verb only.
A person is an "organization admin" or the "operator",
never a bare "admin". The role string `admin` and the
type `'admin'` stay.

**Compiler.** `noUnusedLocals` and `noUnusedParameters`
are on: an import, helper or constant a task stops using
goes in that task, and `deno check` names each.
`noUncheckedIndexedAccess` is on: an index read is
`T | undefined`.

**Patterns.**
- RequestContext is the first argument to client verbs.
- A client verb returns an `HttpMessage`, an array of
  them, or a value that keeps one.
- A write from a held message takes the message it
  latches.
- Presenters return SafeHtml.
- Storage is snake_case and the domain camelCase.
- Validators sit at the gate, not downstream.
- No untyped `any` comes in from an external boundary.

**Commandments touched.**
- Reliability: the save latches its read, and a
  superseded page reads again.
- Uniformity: the three kinds save, cancel and look
  alike.
- Generality: one chrome, one loader.

**Abominations risked.**
- Test Weakening: a moved pin keeps every assertion it
  had and asserts whole messages.
- Premature Generalization: no generic save body, and no
  shared detail type beyond what two callers need.
- Default Values: no fallback document, and no
  empty-string stand-in for a missing read.
- Swallowed Failures: every failed request toasts through
  `reportFault`, then sets `stale` or reads again.

**Lines and scope.** Every `file:line` cite is at
`f06f6c7dc`. An earlier task's edit shifts later lines in
the same file; find each by its name. Out of scope, never
edited: the service facet (`getServiceFacet`,
`client/identities.ts:155`, and its comment at
`:150-153`), any wire or storage shape, a 412 merge,
notice or retry, `buildIdentityLink`,
`buildReadonlyDescription`, and the two names
`AIMemberEntity` and `AIAgentEntity`.

## Review Focus

Failure modes the spec implies that its named tests do not
pin, most likely first. Each has its test in the owning
task.

1. **Two Saves pressed before the first answers.** One lands
   and the other is refused with the 412 toast; the page
   ends in read mode showing what is stored. Task 8:
   'a second AI save sent before the first answers is
   refused'. PASS today: a guard. Each click pre-reads
   (`detail.ts:712`) before its PUT, so with the first PUT
   held both latch the original.
2. **A retry after the AI reload failed.** The held
   document is the PUT's answer, so the retry lands and
   does not refuse. Task 8: 'a retry after a lost AI reload
   saves again'. PASS today: a guard.
3. **Escape after a refused save.** Escape is Cancel's
   other door and reads again too. Task 9: 'Escape after a
   refused save shows what is stored'.
4. **A refused contact hop, then Cancel.** The profile
   lands, the PII PUT meets a newer PII head; Cancel brings
   back both heads and the next save lands. Task 9:
   'Cancel after a refused contact hop shows the stored
   phone, and the next save lands'.
5. **A model-only AI edit.** The save now sends the whole
   draft from the held read; a changed model must persist.
   Task 8: 'an AI save that changes only the model stores
   it'. PASS today: a guard.

## Task map

The spec's commit order. Its sixth commit, the red Layer 2
pins, is not a commit here: each case lands with the code
that turns it green, seen red first. Its eleventh, the test
plan's pins and the TODO entries, is folded into the tasks
whose change makes each edit true. Task 3, the rename, is
new. Task 11 squashes per feature, so no red commit reaches
master.

| Task | Subject | Feature |
|---|---|---|
| 1 | Move the seat removal affordance to a chrome module | chrome |
| 2 | Share the member shell and action buttons there | chrome |
| 3 | Name the shared member chrome builders | chrome |
| 4 | Point the AI document pins at the live gate | dead code |
| 5 | Remove the dead AI document validators and op | dead code |
| 6 | Remove the dead roster derive and member op | dead code |
| 7 | Latch the AI and service saves to the page's read | save |
| 8 | Read a superseded member again on Cancel | save |
| 9 | Read the admin seats for a human alone | seats |
| 10 | Say what an AI agent is | comment |
| 11 | (squash, gate, hand off: the controller's) | |

Task 7 creates the Layer 2 file; Task 8 adds to it.

---

### Task 1: Move the seat removal affordance to a chrome module

A pure move. No content changes; existing tests are the
gate.

**Files:**
- Create: `web-app/app/presenters/member-detail-chrome.ts`
- Modify: `web-app/app/presenters/human-member-detail.ts:116-137`
  (the `SeatRemoval` comment, interface and
  `seatRemovalOf`) and `:523-573` (`buildRemoveAffordance`
  with its comment) leave
- Modify: `web-app/app/presenters/ai-member-detail.ts:26-29`,
  `web-app/app/presenters/service-member-detail.ts:24-27`
  (import from the chrome module)
- Modify: `web-app/app/presenters/index.ts:88-100`
  (`seatRemovalOf` and `SeatRemoval` re-exported from the
  chrome module)
- Modify: `tests/members-detail-reduce.test.ts:29-32`,
  `tests/presenter-member-detail.test.ts:19`,
  `tests/presenter-service-member-detail.test.ts:8`
  (import path only)

**Interfaces:**
- Produces, from `member-detail-chrome.ts`, verbatim:
  `interface SeatRemoval { readonly removable: boolean;
  readonly isSelf: boolean }`,
  `seatRemovalOf(adminSeatIds: readonly string[],
  memberId: string, viewerId: string): SeatRemoval`,
  `buildRemoveAffordance(removal: SeatRemoval): SafeHtml`.

- [ ] **Step 1: Move the three declarations with their
  comments, byte for byte, and re-point every importer.**
  The new module imports `html` and `SafeHtml` from
  `../safe-html.ts` and `ICON_SIZE` and `iconTrash` from
  `../icons.ts`; drop what the human module no longer uses.
  The human module's `buildReadonlyActionButtons` now
  imports `buildRemoveAffordance`.
- [ ] **Step 2: Verify the move.** `git diff -M --stat`
  shows the lines leaving and arriving in equal measure,
  and this finds one definition each, in the chrome module:

  ```bash
  git grep -n "SeatRemoval\|seatRemovalOf\|buildRemoveAffordance"
  ```

- [ ] **Step 3: Run the importers' tests.**
  `LOOP tests/presenter-member-detail.test.ts`,
  `LOOP tests/presenter-service-member-detail.test.ts` and
  `LOOP tests/members-detail-reduce.test.ts`. Expected:
  PASS, test counts unchanged.
- [ ] **Step 4: Commit** `web-app/app/presenters/` and the
  three test files: "Move the seat removal affordance to a
  chrome module".

### Task 2: Share the member shell and action buttons there

The human's three builders move to the chrome module under
their own names; the AI's and the service's copies, byte for
byte the same, go. Task 3 renames them.

**Files:**
- Modify: `web-app/app/presenters/member-detail-chrome.ts`
  (gains the three, exported)
- Modify: `web-app/app/presenters/human-member-detail.ts:139-174`,
  `:508-521`, `:575-594` leave
- Modify: `web-app/app/presenters/ai-member-detail.ts:75-110`,
  `:408-421`, `:423-442` go
- Modify: `web-app/app/presenters/service-member-detail.ts:62-97`,
  `:244-257`, `:259-278` go
- Modify: `TODO.md:4324-4331` (the "`buildShell` and the
  action-button builders are byte-identical" entry goes)
  and `TODO.md:253-257` ("Unify the three member kinds":
  the clause "the last two sharing `buildShell` byte for
  byte (the entry …)" goes; the sentence ends at the three
  presenters)

**Interfaces:**
- Consumes: Task 1's chrome module.
- Produces, exported from `member-detail-chrome.ts`:
  `buildShell(container: HTMLElement): void`,
  `buildReadonlyActionButtons(removal: SeatRemoval):
  SafeHtml`, `buildEditableActionButtons(): SafeHtml`.

- [ ] **Step 1: Prove the copies identical before deleting
  them.** For each builder, extract its lines from the
  three files and `diff` them pairwise. Expected: no
  output. A difference stops the task: report it.
- [ ] **Step 2: Move the human's three, export them, and
  delete the other two copies.** Each presenter imports
  the three from the chrome module. Drop the icon imports
  each module no longer uses (`iconArrowLeft`, `iconEdit`,
  `iconSave`, `iconX`) and the AI and service imports of
  `buildRemoveAffordance`.
- [ ] **Step 3: Edit the two TODO entries** as listed
  above. "Genericity — DRY, even once" stays.
- [ ] **Step 4: Run the presenter tests**, the three LOOPs
  of Task 1. Expected: PASS, counts unchanged.
- [ ] **Step 5: Commit** the four presenters and `TODO.md`:
  "Share the member shell and action buttons there".

### Task 3: Name the shared member chrome builders

A rename only. Exported, `buildShell`,
`buildReadonlyActionButtons` and
`buildEditableActionButtons` share their names with the
private shells of `idea.ts:155`, `project-detail.ts:108`,
`:219`, `:232` and `identity-detail.ts:43`.

**Files:**
- Modify: `web-app/app/presenters/member-detail-chrome.ts`
  and its three importers (`human-`, `ai-`,
  `service-member-detail.ts`)

**Interfaces:**
- Produces: `buildMemberShell(container: HTMLElement):
  void`, `buildMemberReadonlyActions(removal:
  SeatRemoval): SafeHtml`, `buildMemberEditActions():
  SafeHtml`. Signatures and bodies unchanged.

- [ ] **Step 1: Rename the three** and every call.
- [ ] **Step 2: Verify.** `git diff --word-diff` shows only
  the three names changing. Run the three LOOPs of Task 1.
  Expected: PASS.
- [ ] **Step 3: Commit** the four presenters: "Name the
  shared member chrome builders".

### Task 4: Point the AI document pins at the live gate

`validateAiAgentDocumentBody` (`api/validators.ts:879`) is
the live gate, and no test calls it. The six
`validateAIMemberEntity` cases move onto it, asserting whole
messages, and take over what the four twin cases in
`tests/api-member-documents.test.ts:149-237` asserted. The
two missing-key cases become one that walks all four keys,
so six cases become five and cover more.

**Files:**
- Modify: `tests/validators.test.ts:4` (import),
  `:205-298` (the cases)
- Modify: `tests/api-member-documents.test.ts:19-22`
  (import), `:149-237` (four cases go)

**Interfaces:**
- Consumes: `validateAiAgentDocumentBody(body:
  Record<string, unknown>): AiAgentDocumentBody`, whose
  `entity` is `Omit<AIAgentEntity, 'id'>`.

- [ ] **Step 1: Rewrite the cases.** Keep `validAIMember`
  (`:207-212`) and `UNKNOWN_MODEL`. Each refusal reads the
  whole message:
  `const err = assertThrows(() => …, ValidationError);`
  then `assertStrictEquals(err.message, '<whole>')`.

  ```ts
  // 'validateAiAgentDocumentBody answers the four-key body whole'
  assertEquals(
      validateAiAgentDocumentBody(validAIMember).entity,
      validAIMember,
  );
  // 'validateAiAgentDocumentBody accepts an empty skill_focus'
  //   entity.skill_focus === ''
  // 'validateAiAgentDocumentBody refuses an unknown model id'
  //   'model must be a known provider model id on AIAgentEntity'
  // 'validateAiAgentDocumentBody refuses an unexpected key'
  //   body { ...validAIMember, surprise: 'oops' }
  //   'unexpected key "surprise" for AIAgentEntity'
  // 'validateAiAgentDocumentBody refuses each missing key'
  //   for name, description, model, skill_focus in turn:
  //   'missing required key "<key>" for AIAgentEntity'
  ```

  Delete the four `validateAiMemberDocumentBody` cases from
  `tests/api-member-documents.test.ts` and the imports and
  helpers only they used (`validateAiMemberDocumentBody`,
  `validateAIMemberEntity`, `ValidationError`, `assert`, as
  `deno check` reports).
- [ ] **Step 2: Run them.** `LOOP tests/validators.test.ts`
  and `LOOP tests/api-member-documents.test.ts`. Expected:
  PASS.
- [ ] **Step 3: See each bite.** In the working tree only,
  change `AIAgentEntity` to `AIAgent` in the label at
  `api/validators.ts:885` and in the model message at
  `:891`; run `LOOP tests/validators.test.ts` with
  `--filter validateAiAgentDocumentBody`. Expected: the
  three refusal cases FAIL. Then
  `git checkout api/validators.ts`.
- [ ] **Step 4: Commit** the two test files: "Point the AI
  document pins at the live gate".

### Task 5: Remove the dead AI document validators and op

**Files:**
- Modify: `api/validators.ts:776-863`
  (`AI_MEMBER_BODY_KEYS`, `validateAIMemberEntity`,
  `AI_MEMBER_DOCUMENT_BODY_KEYS`, `AiMemberDocumentBody`,
  `validateAiMemberDocumentBody` and their comments go,
  `MEMBERS_WIRING` at `:822-823` with them)
- Modify: `api/routes.ts:2632-2655` (`postAiMemberDocumentOp`
  and its comment go)
- Modify: `tests/api-member-documents.test.ts:276-305`
  (its op case goes) and `:25` (import)
- Modify: `TODO.md:3361-3363` ("Comments name absent code":
  the `MEMBERS_WIRING` cites become what
  `git grep -n MEMBERS_WIRING -- api` reports after the
  deletion, today `api/routes.ts:512` and
  `api/validators.ts:474-475`)

**Interfaces:** none produced. `postAiAgentDocumentOp` and
`validateAiAgentDocumentBody` stay; they are live.

- [ ] **Step 1: Confirm dead.** This finds only the
  definitions; any other hit stops the task:

  ```bash
  git grep -n "validateAIMemberEntity\|validateAiMemberDocumentBody\|AiMemberDocumentBody\|postAiMemberDocumentOp" -- api client server shared web-app
  ```

- [ ] **Step 2: Delete them**, the test case, and what
  `deno check` then names unused (`AIMemberEntity` in
  either module if nothing else there uses it).
  `aiMemberFields` stays: the retired-route cases at
  `:326` and `:368` use it.
- [ ] **Step 3: Edit the TODO cite** as listed.
- [ ] **Step 4: Run.** `LOOP tests/api-member-documents.test.ts`
  and `LOOP tests/validators.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `api/validators.ts`, `api/routes.ts`,
  the test file and `TODO.md`: "Remove the dead AI document
  validators and op".

### Task 6: Remove the dead roster derive and member op

**Files:**
- Delete: `api/derive-members.ts`
- Modify: `api/routes.ts:2603-2630` (`postMemberDocumentOp`
  and its comment go)
- Modify: `api/derive-identity-spine.ts:60-61` (the comment
  names `api/derive-invitations.ts` alone)
- Modify: `tests/api-member-documents.test.ts:241-275`
  (its op case goes) and `:24` (import)
- Modify: `tests/derive-states-union.test.ts`:
  `leftoverMemberParent` (`:135-165`), the five
  `deriveMembers` cases with `PERSON` (`:592-740`), and the
  imports and constants only they used (`postMemberDocumentOp`
  `:35`, `deriveMembers` `:37`, `membershipOf` `:48`,
  `LATER` `:68`, and whatever else `deno check` names)

Their coverage stays where the spec says: the accepted view
over every state and a removed head
(`tests/memberships.test.ts:643`, `:787`), people only
(`tests/adapters-members.test.ts:658`), and a seat with no
identity failing loudly
(`tests/api-organization-memberships.test.ts:749`).

- [ ] **Step 1: Confirm dead.** This finds only the
  definitions and the spine comment:

  ```bash
  git grep -n "deriveMembers\b\|derive-members\|postMemberDocumentOp" -- api client server shared web-app
  ```

- [ ] **Step 2: Delete them** and the test code listed.
  `formWriteMessagePair`, `EVENT_FOR_NOBODY` and
  `memberFields` stay where a remaining case uses them.
- [ ] **Step 3: Run** the LOOP on
  `tests/api-member-documents.test.ts`,
  `tests/derive-states-union.test.ts`,
  `tests/memberships.test.ts`,
  `tests/adapters-members.test.ts` and
  `tests/api-organization-memberships.test.ts`. Expected:
  PASS.
- [ ] **Step 4: Commit** the deletion, `api/routes.ts`,
  `api/derive-identity-spine.ts` and the two test files:
  "Remove the dead roster derive and member op".

### Task 7: Latch the AI and service saves to the page's read

**Files:**
- Create: `tests/browser/member-save-conflict.test.ts`
- Modify: `client/ai-members.ts:51` (`aiMemberOf` exported),
  `:113-131` (`getAIMember` answers `AIMemberDetail`),
  `:133-138` (`getAIMemberEntity` goes)
- Modify: `client/service-members.ts:67-87`
  (`getServiceMember` answers `ServiceMemberDetail`),
  `:114-119` (`getServiceMemberEntity` goes)
- Modify: `web-app/app/presenters/ai-member-detail.ts:64-73`
  (`aiMemberPatchFromDraft` answers `AIMemberDraft`)
- Modify: `web-app/members/detail.ts`: imports `:46-64`;
  `AIState` `:98-110` and `ServiceState` `:112-124` gain
  `document`; `MemberRead` `:130`; `reduceSave` `:289-311`;
  `beginEdit` `:451-485` and `cancelEdit` `:487-500` carry
  `document`; `saveAIMember` `:702-757` and
  `saveServiceMember` `:759-820`
- Modify: `tests/member-fixtures.ts:114-133` (detail
  builders beside `makeAIMember` and `makeServiceMember`)
- Test: `tests/adapters-ai-members.test.ts`,
  `tests/adapters-service-members.test.ts`,
  `tests/adapters-members.test.ts`,
  `tests/members-detail-reduce.test.ts`
- Modify: `TEST-PLAN.md:7496-7534` (G41) and
  `:6347-6369` (G14b)

**Interfaces:**
- Produces, `client/ai-members.ts`:
  `type AIMemberDetail = { readonly kind: 'ai'; readonly
  member: AIMember; readonly document:
  HttpMessage<AIAgentEntity> }`;
  `getAIMember(ctx: RequestContext, id: MemberId):
  Promise<AIMemberDetail>`, `document` the agent read the
  member was built from; `aiMemberOf(agent: AIAgentEntity,
  membership: HttpMessage<MembershipEntity>): AIMember`
  exported.
- Produces, `client/service-members.ts`:
  `type ServiceMemberDetail = { readonly kind: 'service';
  readonly member: ServiceMember; readonly document:
  HttpMessage<ServiceEntity> }`;
  `getServiceMember(ctx, id): Promise<ServiceMemberDetail>`.
- Produces, `web-app/members/detail.ts`:
  `MemberRead = HumanMemberDetail | AIMemberDetail |
  ServiceMemberDetail`; `AIState` and `ServiceState` each
  carry `document` in both modes;
  `reduceAIMemberSave(current: PageState, saved:
  HttpMessage<AIAgentEntity>): PageState` and
  `reduceServiceMemberSave(current: PageState, saved:
  HttpMessage<ServiceEntity>): PageState`, each the twin
  of `reduceProfileSave` (`:327-345`): for its own variant
  it rebuilds the member from `saved` with the
  `membership` already held, sets `document: saved`, and
  keeps the mode and the draft; any other variant answers
  `current` itself.
- Produces, `tests/member-fixtures.ts`:
  `makeAIMemberDetail(id: string, name: string):
  AIMemberDetail` and `makeServiceMemberDetail(id, name):
  ServiceMemberDetail`, each with a `responseMessage`
  document whose body is the member's own fields.
- Produces, `tests/browser/member-save-conflict.test.ts`
  (file-local, Task 8 adds to it): `AI_ID =
  'wUkEhqRIJPaecPaeCOKZUg'` (Claude Opus 4.8, seeded at
  Stark); `PERSON_ID = 'XXZruirZyAOoRpNxaDnpSA'`, the
  signed-in organization admin; `createService(origin)`,
  which POSTs `organizations/<Stark>/memberships/` with
  `{ id, kind: 'service', membership: { type: 'member',
  at: nowUtc() }, service: { name: 'CI bot', description:
  'Builds' } }` before the page opens and answers the id;
  `rewriteBehind(origin, path, change)`, which GETs the
  document with `adminToken()` and PUTs its body without
  `id`, spread with `change`, under `If-Match` of the
  read's etag: another organization admin's save; and
  `KINDS`, per kind how to open its page, the document
  path, the edited field (`description` for the AI and
  service, `title` for the person), its read-mode
  selector, and the save and failure toasts ("AI member
  saved" / "Failed to save AI member", "Service member
  saved" / "Failed to save service member", "Member saved"
  / "Failed to save member"). It uses `useBrowser`,
  `withAdminPage`, `withHeldRequests`, `adminToken` and
  `origin.withBellMuted` (`tests/browser/fixtures.ts:107`),
  `registryUrl` (`web-app/app/browser-drive.ts`), and
  `GET`, `PUT`, `POST` (`tests/in-page-facade.ts`) with
  `operationIdHeader`. Field edits set `.value` and
  dispatch a bubbling `input` in one `page.evaluate`, and
  clicks go through `page.evaluate`, as
  `tests/browser/membership-profile.test.ts:139-153` does,
  so a bell's repaint drops neither.

- [ ] **Step 1: Write the Layer 2 cases.**
  - 'an AI save from a superseded read is refused and
    stores nothing', and 'a service save from a superseded
    read is refused and stores nothing'. Open, Edit; inside
    `origin.withBellMuted`, `rewriteBehind` sets the field
    to `'Theirs'`; type `'Mine'`; Save. Assert: an error
    toast containing `'<failure toast>: If-Match does not
    match'`; the form is still open and its field still
    reads `'Mine'`; the stored field is `'Theirs'`.
  - 'saving an AI removed during the edit says the reload
    failed'. Open, Edit; inside `origin.withBellMuted`, PUT
    the AI's membership
    (`organizations/<Stark>/invitations/<Stark>:<AI_ID>`)
    to `{ state: 'removed', at: nowUtc() }` latched on its
    read; type a description; Save. Assert: an error toast
    containing `'Failed to reload AI member'`, and the
    stored description is the typed one. It keeps the
    spec's approach B out.
  - Review Focus 1: 'a second AI save sent before the first
    answers is refused'. Open the AI, Edit, type a
    description. Under `withHeldRequests` holding the
    agent's `PUT`: click Save twice; `heldAtLeast(2)`;
    release the first; wait for "AI member saved"; release
    the second. Assert the `'Failed to save AI member:
    If-Match does not match'` toast, then read mode shows
    the typed description, and it is stored.
  - Review Focus 2: 'a retry after a lost AI reload saves
    again'. Open the AI, Edit, type. Under
    `withHeldRequests(page, '*/api/*', …)`, the predicate
    holds the first `GET` of `/ai-agents/<AI_ID>` after the
    agent's `PUT`; later ones pass. Save; `hold.fail` that
    read. Assert the `'Failed to reload AI member'` toast
    and the form still open. Save again. Assert "AI member
    saved" and read mode, never a 412 toast.
  - Review Focus 5: 'an AI save that changes only the model
    stores it'. Open the AI, Edit, set
    `[data-member-field="model"]` to a different catalog
    model, Save. Assert the stored `model` is it.
- [ ] **Step 2: Run them red.** `BROWSER`. Expected: the two
  superseded-read cases FAIL at the missing refusal toast
  (the pre-read latches the newest head, so the save
  lands); the other three PASS, guards.
- [ ] **Step 3: Write the Layer 1 tests.**
  - `tests/adapters-ai-members.test.ts`: 'getAIMember
    answers the document it read'. Seed an AI; `detail =
    await getAIMember(ctx, id)`; `stored = await
    ctx.GET<AIAgentEntity>('organizations/' + STARK +
    '/ai-agents/' + id)`. Assert `detail.kind === 'ai'`,
    `detail.member.nameText() === 'Claude'`, equal
    `body().toValue()`, and equal
    `query('header.etag').toText()`.
  - `tests/adapters-service-members.test.ts`:
    'getServiceMember answers the document it read', the
    twin over `services/`.
  - `tests/members-detail-reduce.test.ts`: 'a landed
    document save advances the held document and keeps the
    draft and the membership'. For the AI in reading and in
    editing mode, and the service likewise:
    `next = reduceAIMemberSave(current, saved)`; assert
    `next.document === saved`, `next.member.nameText()` is
    the saved name, `next.member.membership ===
    current.member.membership`, `next.kind ===
    current.kind`, and in editing `next.draft ===
    current.draft`. A human state answers itself
    (`assertStrictEquals(reduceAIMemberSave(human, saved),
    human)`).
  - Same file: 'the AI and service states keep their
    document through refresh and reload'. `reduceSave(fresh)`
    carries `fresh.document`; `reduceRefresh` of a reading
    state carries the fresh document; of an editing state
    answers the state itself, document unchanged.
- [ ] **Step 4: Run them red.** The LOOP on the three
  adapter files and `tests/members-detail-reduce.test.ts`.
  Expected: FAIL, the new exports and fields absent.
- [ ] **Step 5: Implement.** `getAIMember` and
  `getServiceMember` answer the detail; the two `*Entity`
  getters go. The save sends the trimmed draft and
  `s.document` through `putAIMember` or `putServiceMember`,
  with no pre-read and no merge. On success:
  `state = reduceAIMemberSave(state, saved)` (or the
  service twin), `rerender()`, the save toast, then the
  reload, ticketed after the PUT answers, under the human
  reload's guard (`:677-697`): `ticket < readLanded`
  returns, otherwise `readLanded = ticket`. The failure
  toasts and the service's required-field check stay. The
  two saves keep two bodies.
- [ ] **Step 6: Update the getters' callers.**
  `tests/adapters-ai-members.test.ts:84` reads `.member`;
  `:100` and `:121` take `(await getAIMember(ctx,
  agentId)).document`; `:104` reads the fresh detail's
  `document.body().toValue()`. Keep every test name:
  TEST-PLAN pins 'putAIMember updates the agent document'.
  `tests/adapters-service-members.test.ts:103` reads
  `.member`, `:144` `.document`.
  `tests/adapters-members.test.ts:749` and `:767` read
  `.member`; `:757` and `:777` read a removed member's
  document, which the getter refuses: each becomes a plain
  `ctx.GET` of the document path. In
  `tests/members-detail-reduce.test.ts`, the AI states at
  `:205` and `:220` gain a `document`, and the fresh AI
  reads at `:222` and `:269` become
  `makeAIMemberDetail(…)`; the assertions compare
  `next.member` with `fresh.member`.
- [ ] **Step 7: Run them green.** The LOOP on the four
  files, then `BROWSER`. Expected: every case PASS.
- [ ] **Step 8: Record the pins.** G41: 'an AI save from a
  superseded read is refused and stores nothing' (decides
  the AI `If-Match` latch on the read the page came from,
  which the adapter pin decides only for `putAIMember`).
  G14b: 'a service save from a superseded read is refused
  and stores nothing' (decides the Edit save latches its
  read).
- [ ] **Step 9: Commit** the client, presenter, page,
  fixture, the five test files and `TEST-PLAN.md`: "Latch
  the AI and service saves to the page's read".

### Task 8: Read a superseded member again on Cancel

**Files:**
- Modify: `web-app/members/detail.ts`: a `stale` flag
  beside `readsSent` (`:138-141`); `refresh` (`:346-364`);
  `cancelEdit` (`:487-500`, which Escape also calls at
  `:562`); the three saves' failure paths and reloads
- Test: `tests/browser/member-save-conflict.test.ts`
- Modify: `TEST-PLAN.md` G24a (`:7088-7106`), G14b, G41;
  `TODO.md` "API retries, unified" (`:1015`; the member
  clause at `:1081-1089`)

**Interfaces:**
- Consumes: Task 7's states, reducers and test helpers.
- Produces (module-local): `let stale = false`, commented as
  `web-app/projects/project-panel.ts:99-101` is.

The rules, from the spec's Decision 6:
- `refresh` sets `stale` when it lands nothing because the
  form is open, and its ticket is above `readLanded`.
- A save sets `stale` when any of its requests fails while
  the form is open. When it fails after Cancel, the page is
  in read mode: it calls `refresh(memberId)` at once and
  sets nothing.
- `cancelEdit` restores the read as today, then, when
  `stale`, clears it and calls `refresh(memberId)`, as
  `project-panel.ts:369-372` does.
- A read that lands, the save's reload or a refresh in read
  mode, clears `stale`, as `project-panel.ts:661` does.

- [ ] **Step 1: Write the cases.**
  1. 'Cancel after a refused save shows what is stored, and
     the next save lands', once per `KINDS` row, the kind
     in the name (', for an AI', ', for a service', ', for
     a person'). As Task 7's superseded-read case up to the
     refusal; then Cancel. Assert: read mode shows
     `'Theirs'`. Edit, type `'Mine again'`, Save. Assert:
     the save toast, read mode shows `'Mine again'`, and it
     is stored.
  2. 'Cancel shows what another person saved meanwhile',
     for the person, the bell live and no Save. Open; in
     the evaluate that clicks Edit, call
     `performance.clearResourceTimings()`, as
     `tests/browser/ideas.test.ts:348` does. Take
     `mark = performance.now()` in the page, then
     `rewriteBehind` sets the title, unmuted. `page.until`
     the resource timings hold an entry whose decoded
     pathname ends `/invitations/<Stark>:<PERSON_ID>` with
     `startTime > mark`, the ignored refresh's member read;
     then one whose pathname ends `/memberships/` with
     `startTime` above that entry's `responseEnd`, its
     seats read, and `responseEnd > 0`: its last request
     has answered. Assert that exactly one member-read
     entry has `startTime > mark`: a second would be a
     refresh no write of this case began, and could read
     the old title. Only then click Cancel. Assert: read
     mode shows the other title.
  3. 'a refusal after Cancel reads the member again', for
     the person. Open, Edit, type a title; inside
     `origin.withBellMuted`, `rewriteBehind` sets another
     title. Under `withHeldRequests(page, '*/api/*',
     isProfilePut, …)` (`PUT`, URL ending `/profile`):
     click Save, `hold.next()`, click Cancel, then
     `hold.release` it. Assert: the `'Failed to save
     member: If-Match does not match'` toast, then read
     mode shows the other title.
  4. Review Focus 3: 'Escape after a refused save shows
     what is stored', for the AI: case 1's steps with
     Escape (`page.key('Escape')`) for Cancel, through the
     read after it.
  5. Review Focus 4: 'Cancel after a refused contact hop
     shows the stored phone, and the next save lands'. Open
     the person, Edit, set title and phone in one task
     (`editTitleAndPhone`'s shape,
     `membership-profile.test.ts:212-235`); inside
     `origin.withBellMuted`, `rewriteBehind` sets
     `identities/<PERSON_ID>/pii` phone to `'+1 (555)
     000-1111'`. Save. Assert `'Failed to save member'`.
     Cancel. Assert read mode shows the title just saved
     and phone `'+1 (555) 000-1111'`. Edit, set the phone
     again, Save. Assert "Member saved" and it is stored.
- [ ] **Step 2: Run them red.** `BROWSER`. Expected: every
  new case FAIL. Case 1 for the person, and cases 2 to 5,
  fail at the read after Cancel. (After Task 7, case 1
  for the AI and the service fails there too; before it,
  it failed at the missing refusal toast.)
- [ ] **Step 3: Implement the rules.** Escape needs no code
  of its own.
- [ ] **Step 4: Run them green.** `BROWSER`. Expected: every
  case in the file PASS.
  `LOOP tests/members-detail-reduce.test.ts`. Expected:
  PASS.
- [ ] **Step 5: Record.** G24a: 'Cancel after a refused save
  shows what is stored, and the next save lands, for an AI'
  (decides the toast "AI member saved" and the read-mode
  return showing the edits); drop those two from its
  exploratory clause. G14b: the service row of the same
  case. G41: the person row, 'Cancel shows what another
  person saved meanwhile', 'a refusal after Cancel reads
  the member again', and 'Cancel after a refused contact
  hop shows the stored phone, and the next save lands'.
  TODO "API retries, unified": drop
  `web-app/members/detail.ts` and its two verbs from the
  list of pages that keep a stale head, and replace "the
  members page holds the profile head its own save lands
  (`reduceProfileSave`) and not the PII head, which a save
  whose reload fails leaves stale by its own write" with
  one sentence: the members page reads the member again on
  Cancel after an ignored refresh or a failed save, which
  brings back the profile head and the PII head together.
- [ ] **Step 6: Commit** `web-app/members/detail.ts`, the
  test file, `TEST-PLAN.md` and `TODO.md`: "Read a
  superseded member again on Cancel".

### Task 9: Read the admin seats for a human alone

**Files:**
- Modify: `web-app/members/detail.ts`:
  `loadMemberByEitherKind` (`:208-241`) takes the context;
  `init` (`:243-287`) and `refresh` call the new loader
- Test: `tests/members-detail-reduce.test.ts`
- Modify: `TODO.md:4332-4339` ("Genericity — DRY, even
  once"): its `web-app/members/detail.ts` line cites move
  to where the code now is, and nothing else in the entry
  changes, since the spec says it stands

**Interfaces:**
- Produces: `type MemberDetailLoad = { readonly read:
  MemberRead; readonly adminSeatIds: readonly MemberId[] }`
  and `loadMemberDetail(ctx: RequestContext, memberId:
  string): Promise<MemberDetailLoad | null>`, exported. It
  reads the member; for a human it then reads
  `getAdminSeatIds(ctx)`; for an AI or a service it answers
  `[]` and reads nothing more; for an absent member it
  answers `null` and reads no seats.

- [ ] **Step 1: Write the failing test.**
  'only a human reads the admin seats'. A memory db with
  `seedAdminSchema`, a human, an AI (`seedAIMember`) and a
  service (`postServiceMemberCreation`); `{ ctx, sent } =
  recordedContext(db, await organizationToken())`. For
  each id, `sent.length = 0`, then `loadMemberDetail`.
  Assert, with `seatsRead = sent.some((r) => r.method ===
  'GET' && r.path.endsWith('/memberships/'))`: the human
  reads seats and its `adminSeatIds` holds the signed-in
  organization admin; the AI and the service read none and
  answer `[]`; a fresh `generateIdentifier()` answers
  `null` with no seats read.
- [ ] **Step 2: Run it red.**
  `LOOP tests/members-detail-reduce.test.ts`. Expected:
  FAIL, `loadMemberDetail` is not exported.
- [ ] **Step 3: Implement.** `init` redirects on `null` as
  today. `refresh` on `null` keeps the state and the
  `removal` it holds; otherwise it sets
  `removal = seatRemovalOf(load.adminSeatIds, …)` and goes
  on as today, the `stale` rule included. `seatRemovalOf`
  over `[]` answers `removable: true`, right for an AI and
  a service: neither can be an organization admin
  (`api/validators.ts:1915`, `:1943`;
  `api/invitations-domain.ts:1777`).
- [ ] **Step 4: Run it green.** The same LOOP. Expected:
  PASS. Then `BROWSER`. Expected: PASS; Task 8's case 2
  still waits on the person's seats read, which a human
  still sends last.
- [ ] **Step 5: Move the TODO cites** as listed.
- [ ] **Step 6: Commit** `web-app/members/detail.ts`, the
  test file and `TODO.md`: "Read the admin seats for a
  human alone".

### Task 10: Say what an AI agent is

**Files:**
- Modify: `shared/types.ts:737-738`

- [ ] **Step 1: Rewrite the comment** above `AIAgentEntity`
  to what the code does: the organization's AI document at
  `organizations/:id/ai-agents/:id`; its id is a `service`
  identity's; an accepted membership makes it a member; it
  may sign in by client credentials. No code changes.
- [ ] **Step 2: Commit** `shared/types.ts`: "Say what an AI
  agent is".

### Task 11: Squash, gate, and hand off

This task is the controller's, not an implementer's.

**Files:** none in the tree.

- [ ] **Step 1: Squash to five commits, one per feature,
  local only.** AGENTS.md requires it, and it keeps every
  red commit off master. Run it outside the sandbox, from
  the worktree. `BASE` is the plan's commit, so the spec
  and the plan stay beneath. Each tip is found by its
  task's exact subject, so a fix round amends its task's
  commit and keeps the subject. After the reset the old tip
  is `ORIG_HEAD`.

  ```bash
  sha() { git log -1 --format=%H --grep="^$1\$"; }
  BASE=$(git log -1 --format=%H -- docs/superpowers/plans/member-detail-cleanup.md)
  CHROME=$(sha 'Name the shared member chrome builders')
  DEAD=$(sha 'Remove the dead roster derive and member op')
  SAVE=$(sha 'Read a superseded member again on Cancel')
  SEATS=$(sha 'Read the admin seats for a human alone')
  COMMENT=$(sha 'Say what an AI agent is')
  TRAILERS="Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_011JnmyCCHqg99NLuFvyeSuJ"
  : "${BASE:?}" "${CHROME:?}" "${DEAD:?}" "${SAVE:?}" "${SEATS:?}" "${COMMENT:?}"
  one=$(git commit-tree "$CHROME^{tree}" -p "$BASE" -m "Share one member detail chrome" -m "$TRAILERS")
  two=$(git commit-tree "$DEAD^{tree}" -p "$one" -m "Remove the dead AI and roster member code" -m "$TRAILERS")
  three=$(git commit-tree "$SAVE^{tree}" -p "$two" -m "Latch member saves and read again on Cancel" -m "$TRAILERS")
  four=$(git commit-tree "$SEATS^{tree}" -p "$three" -m "Read the admin seats for a human alone" -m "$TRAILERS")
  five=$(git commit-tree "$COMMENT^{tree}" -p "$four" -m "Say what an AI agent is" -m "$TRAILERS")
  git reset --soft "$five"
  git diff ORIG_HEAD HEAD --stat   # expected: empty
  ```

  Each variable must name one SHA before the
  `commit-tree` lines run: an empty one stops the step.

- [ ] **Step 2: Layer 1.** Run `./bin/test validate`.
  Expected: green.
- [ ] **Step 3: Layer 2.** Run
  `./bin/test validate browser`, the whole Bash command
  exactly that, outside the sandbox. Expected: green.
- [ ] **Step 4: Hand off.** Report the branch name. The
  operator initiates the merge.
