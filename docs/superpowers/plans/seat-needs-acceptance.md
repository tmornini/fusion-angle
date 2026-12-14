# Seat needs acceptance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** No organization admin seats an identity that has
not accepted. A PUT on a membership never written answers
404 on both nests, and `revoked` → `accepted` answers 409.

**Architecture:** One green commit sets up the tests: it
pins the gate's refusal of a plain member and moves the
tests that only need a seat off the direct seat. Then
come three pairs, each a red pin followed by the change
that turns it green:

1. `putMembership` runs its actor rule before the latch.
2. It answers 404 for a head never written, and the API
   documentation changes in the same commit.
3. The membership table loses its two rows into
   `accepted`.

Each doc edit rides the commit whose behavior it
describes. The branch is squashed to four commits before
Layer 1.

**Tech Stack:** Deno 2.9.8, TypeScript under `deno.json`
(`strict`, `noUnusedLocals`, `noUnusedParameters`,
`noUncheckedIndexedAccess`), `@std/assert`, the in-process
`handleRequest` gate, and the memory adapter.

**Spec:** `docs/superpowers/specs/seat-needs-acceptance-design.md`
(commit `ee36da33f`, operator-approved 2026-12-13).
Executors read the spec and this plan. Do not reopen its
five decisions.

## Global Constraints

This section is the implementer brief. Every task's
implementer gets it verbatim, from the next line to the
end of the section, followed by the task's own text.
Subagents read no AGENTS.md.

Go to Medium Church!

**Where.** Work only in
`/Users/tmornini/code/fusion-angle/.worktrees/seat-needs-acceptance`,
branch `seat-needs-acceptance`. Run every command from
there. Read
`docs/superpowers/specs/seat-needs-acceptance-design.md`
first. Never run `./bin/deploy --render` or `./bin/build`.
Never rebase, merge, push, or create a worktree, and
never pass `isolation` to an Agent dispatch.

**Sandbox.** Before any `deno` or `./bin/test` command,
export these:

```bash
export DENO_DIR="$TMPDIR/deno-dir"
export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"
```

`.git/worktrees` is read-only inside the sandbox, so run
each `git commit` outside it. Run one script at a time: a
here-document's temp file (`sh-thd-…`) lands in the tree,
and a second script then sees a dirty tree.

**Edit loop.** `LOOP tests/NAME.test.ts` in a task means
this command. It runs one file and asks nothing of the
tree. Add `--filter 'test name'` to run a single test.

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
   A red commit passes it too, because its pins are
   type-correct.

The subject is the one the task names: about 50
characters, in the present-tense imperative. Each commit
holds one concern. Never move a file and change it in
the same commit.

**Voice.** 78-column lines in every file
`./bin/test lint` lints (code and scripts, not `.md`).
4-space indent. `grant` is a verb only. A person is an
"organization admin" or the "operator", never a bare
"admin". The role string `admin` and the type `'admin'`
stay.

**Patterns.**
- RequestContext is the first argument to client verbs.
- A client verb returns an `HttpMessage`, an array of
  them, or a value that keeps one.
- A write from a held message takes the message it
  latches.
- Presenters return SafeHtml.
- Storage is snake_case and the domain camelCase.
- Adapters are named for the HTTP verb (`getNoun`,
  `putNoun`, `deleteNoun`, `postNounOperation`).
- Validators sit at the gate, not downstream.
- No untyped `any` comes in from an external boundary.

**Commandments touched.**
- Security: a seat is the key to PII.
- Logic: one rule, with no exception left behind.
- Uniformity: both nests answer alike.
- Follow the RFCs: RFC 9110 §13.2.1. Where no PUT
  creates, an absent target is 404 and its
  preconditions are ignored.

**Abominations risked.**
- Test Weakening: a rewritten pin keeps every assertion
  its covenant still holds, its pair count included.
  Each task names the old truth it replaces.
- Internal Defense: once the head cannot be null,
  delete the code that asks. Do not guard it.
- Swallowed Failures: a refusal stores nothing, and the
  pin counts the pairs.

**Fixed values.**
- The 404 body is the existing one,
  `{ error: 'Not found: invitations/' + name }`
  (`miss`, `api/invitations-domain.ts:464-466`).
- A refused transition reads
  `'no transition from <from> to <to> for the admin'`.
- The only `web-app/api-documentation/` file that
  regenerates is `rooms.ts`. No story or sample changes.
- `invitee-read-of-inviter` (plan `7f893a075`, no code
  yet) edits the same expiry check, API.md, and
  `rooms.ts`. Whichever lands second regenerates
  `rooms.ts`.

## Decisions this plan fixes

The spec left these open.

- **Commit order.** The actor rule moves first (Tasks 3
  and 4), so the 404 lands already behind it. The spec
  requires that: "behind the actor rule both are 403".
- **The organization nest's plain member.** The gate
  refuses that caller before any handler runs, with
  `forbidden: PUT <path> requires a role this principal
  lacks` (`api/request-auth.ts:155-163`). The route
  policy gives a member only GET and QUERY under
  `/organizations/:id` (`api/authorization.ts`). So the
  reorder changes nothing there. Task 1 pins it green,
  and Task 3's identity-nest pin is the only red one.
- **Where each doc goes.**
  - Task 6, with the 404: the API documentation, API.md's
    404 rung and item-PUT paragraph, AGENTS.md, and
    TODO.md:2618.
  - Task 8, with the row drop, the commit that closes
    the second route: ARCHITECTURE.md's seat rule, the
    TODO close, and the deploy entry.
- **The authz contrast's request.** Both halves revoke a
  pending invitation in their own organization, under the
  same claim token. Org B answers 403 and org A answers
  200.
- **The deploy condition** goes in three places, because
  `./bin/deploy` prints no commit message and the
  operator often deploys a later master commit:
  1. A TODO.md `## Critical functionality path` entry,
     added in Task 8. It stays until a deploy has wiped,
     and then the Close
     protocol removes it.
  2. The merge message.
  3. A spoken line from the master session to the
     operator (Task 9).

## Review Focus

These are the five failure modes the spec implies and its
listed tests miss. Each is pinned in the task named.

1. An organization admin or any co-member, on a
   colleague's identity nest, answers 403 whether an
   invitation stands there or not. A 412 or 404 there
   would tell them which. (Task 3)
2. The invitee's own stale `If-Match` on an invitation
   she holds stays 412, with its body, and never becomes
   404. The 404 is for a head never written, not a head
   that moved on. (Task 6)
3. Every requested state, under either precondition and
   for every kind of identity, gets one identical 404
   body and stores nothing. Neither the state nor the
   identity can probe. (Task 5)
4. An organization admin's `If-None-Match: *` over a
   written membership stays 412 and stores nothing. It is
   never 404, which would say the head is absent.
   (Task 5)
5. Two kinds of seat bypass the table: the mock seed's
   accepted seats and the statement's AI and service
   creates. Both still land once the rows go. (Task 8)

---

### Task 1: Pin the gate and seat test members directly

Green. Four tests use the direct seat only to stand up a
seat, so they take the fixture that writes one below the
table. Two new pins record that the gate refuses a plain
member on the organization nest.

**Files:**
- Modify: `tests/api-memberships.test.ts:1079` (removing
  or demoting the last accepted admin) and `:1389` (a
  member reads accepted and removed)
- Modify: `tests/adapters-members.test.ts:792-808`
  (`seatServiceIdentity`)
- Modify: `tests/api-invitation-document.test.ts:217-231`
  (a grant of an accepted membership is 409)
- Test: `tests/api-organization-memberships.test.ts`

**Interfaces:**
- Consumes: `seedSeat(db, organization, identityId, type,
  at?)` from `tests/root-admin-fixture.ts:122`, and that
  file's `seeded()` world. In it, `member` is Sarah's
  token and Dave holds a pending invitation at Stark.
- Produces: nothing new.

- [ ] **Step 1: Replace each direct-seat PUT with
  `seedSeat`.** Keep the same organization, identity,
  type, and `at`. Drop the `201` assertion and the
  `body?.cancel()` that served only the PUT. Remove any
  import this leaves unused.
- [ ] **Step 2: Write the gate pins**

  ```ts
  Deno.test("the gate refuses a plain member's PUT on the"
      + ' organization nest', async () => {
      // as `member`, three PUTs:
      //   Dave's name, { state: 'revoked', at: AT },
      //     If-Match: '"' + generateIdentifier() + '"';
      //   membershipNameOf(STARK, generateIdentifier()),
      //     the same body and an If-Match of that form;
      //   that name again, { state: 'accepted', type:
      //     'member', at: AT }, If-None-Match: *
      // each one:
      assertEquals({ status, body }, { status: 403, body: {
          error: 'forbidden: PUT ' + path
              + ' requires a role this principal lacks' } });
      // and the pair count is unchanged
  });
  ```

- [ ] **Step 3: Run** `LOOP tests/api-memberships.test.ts`,
  `LOOP tests/adapters-members.test.ts`,
  `LOOP tests/api-invitation-document.test.ts`, and
  `LOOP tests/api-organization-memberships.test.ts`.
  Expected: PASS. The first three files keep their test
  count.
- [ ] **Step 4: Commit** `Pin the gate and seat test members directly`

### Task 2: Revoke an invitation in the authz pins

Green. The role is the subject of these pins, not the
seat, so each one writes a revoke, which outlives this
unit.

**Files:**
- Modify: `tests/api-authz-gate.test.ts:69-92`
- Modify: `tests/api-authz-per-organization.test.ts:83-136`

**Interfaces:**
- Consumes: `mailHandler(alwaysSent)` from
  `tests/fixtures/mail-handler.ts`;
  `invitationLatched(db, request)` from
  `tests/http-fixtures.ts:233`.
- Produces: `pendingInvitation(db, organization):
  Promise<string>`, local to
  `tests/api-authz-per-organization.test.ts`. It seeds a
  person with a fresh address and an admin seat for a
  fresh identity in `organization`. It POSTs the
  invitation as that admin, asserts 201, and returns the
  membership name.

- [ ] **Step 1: Rewrite `api-authz-gate`'s 'admin may write
  a membership type'** as 'admin may revoke an
  invitation'. It POSTs an invitation with `devToken()`,
  then PUTs `{ state: 'revoked', at }` under
  `invitationLatched`.

  ```ts
  assertStrictEquals(res.status, 200);
  ```

- [ ] **Step 2: Rewrite both halves of the contrast** to
  send the same request: a latched `revoked` PUT on
  `pendingInvitation(db, org)`, under the claim token
  both already use.

  ```ts
  // 'admin type in org A does not authorize admin surfaces in org B'
  assertStrictEquals(res.status, 403);
  // 'the same admin type authorizes within its own org'
  assertStrictEquals(res.status, 200);
  ```

- [ ] **Step 3: Run** `LOOP tests/api-authz-gate.test.ts`
  and `LOOP tests/api-authz-per-organization.test.ts`.
  Expected: PASS.
- [ ] **Step 4: Commit** `Revoke an invitation in the authz pins`

### Task 3: Pin the actor rule before the latch (red)

**Files:**
- Test: `tests/identity-invitation-absent-organization.test.ts`

**Interfaces:**
- Consumes: `seedWorld`. In it, Sarah is a Stark member
  holding a pending invitation from Wayne.
- Produces: nothing new.

- [ ] **Step 1: Write the failing test.** `seedWorld` also
  seats two people at Stark: `COLLEAGUE` as a member and
  `STARK_ADMIN` as an admin.

  ```ts
  Deno.test("a co-member's PUT on a colleague's nest is 403,"
      + ' with an invitation there or without', async () => {
      // as COLLEAGUE and as STARK_ADMIN, each with a Stark
      // token: PUT { state: 'accepted', at } to
      // /identities/SARAH/invitations/<name>, under
      // If-Match: '"' + generateIdentifier() + '"', for
      // name = WAYNE:SARAH (held) and ACME:SARAH (never)
      assertEquals(results, Array(4).fill({ status: 403,
          error: 'forbidden: only the invitee may accept' }));
      // and the pair count is unchanged
  });
  ```

- [ ] **Step 2: Run it to see it fail.** Run
  `LOOP tests/identity-invitation-absent-organization.test.ts`.
  Expected: FAIL in this test alone, with four 412s.
- [ ] **Step 3: Commit** `Pin the actor rule before the latch`

### Task 4: Run the actor rule before the latch

**Files:**
- Modify: `api/invitations-domain.ts:1676-1708`

**Interfaces:**
- Consumes: `requireInvitee(actor, identityId, state)`
  (`:185`) and `requireAdmin(roles, message)` (`:154`),
  both unchanged.
- Produces: `putMembership` in this order: the actor rule,
  `readHead`, the latch, then the rest.

- [ ] **Step 1: Move the actor-rule block (`:1702-1708`)
  above `readHead` (`:1676`).** Rewrite the comment at
  `:1677-1678` to read: "A tag that names another head
  stores nothing, once the actor rule has passed."
- [ ] **Step 2: Run** `LOOP` on
  `tests/identity-invitation-absent-organization.test.ts`,
  `tests/api-memberships.test.ts`,
  `tests/api-invitation-document.test.ts`, and
  `tests/api-documentation-answers.test.ts`. Expected:
  PASS, with no documented answer changed.
- [ ] **Step 3: Commit** `Run the actor rule before the latch`

### Task 5: Pin 404 for a membership never written (red)

**Files:**
- Test: `tests/api-memberships.test.ts`. Rewrite `:303`
  (an admin pending PUT from none is 409), `:624` (a
  direct seat is 201), and the tail of `:742` (where
  `seatless` is seated as admin), and add one new test.
- Test: `tests/api-organization-memberships.test.ts:591`
  (identity with no document) and `:639` (system
  identity)
- Test: `tests/identity-invitation-absent-organization.test.ts:85`
  and `:95`, with the file's head comment
- Test: `tests/api-identity-fence.test.ts`, two new tests

**Interfaces:**
- Consumes: `seedServiceIdentity`, `seedSeat`,
  `SYSTEM_MEMBER_ID`, and `INVITATION_STATES`
  (`shared/types.ts`).
- Produces: nothing new.

- [ ] **Step 1: Write the failing tests**

  New in `api-memberships.test.ts`:

  ```ts
  Deno.test('a PUT on a membership never written is 404'
      + ' and stores nothing', async () => {
      // identities: a person; a service, as 'member' and as
      // 'admin'; SYSTEM_MEMBER_ID (seedServiceIdentity); an
      // id with no document
      // for each identity, each state in INVITATION_STATES,
      // and each of { 'If-None-Match': '*' } and
      // { 'If-Match': '"' + generateIdentifier() + '"' }:
      //   body { state, at }, plus `type` when accepted
      await assertError(res, 404,
          'Not found: invitations/' + name);
      // and one PUT with neither precondition:
      assertStrictEquals(bare.status, 428);
      assertStrictEquals(pairsAfter, pairsBefore);
  });
  ```

  Rewritten to the new truth:
  - `:303` becomes 'an admin pending PUT on a membership
    never written is 404 and stores nothing'. It answers
    404 with the body above, and the pair count is
    unchanged.
  - `:624` becomes 'a direct seat is 404 and stores
    nothing'. The direct seat answers 404, and
    `putCount(db, name)` is 0. Then `seedSeat` the same
    identity; the starred PUT is still
    `412 'Document already exists at /invitations/' + name`,
    and `putCount` is 1.
  - The `:742` tail: the `seatless` service seated as
    admin answers `404 'Not found: invitations/' + name`.
  - `api-organization-memberships` `:591` and `:639`:
    each answers 404
    `{ error: 'Not found: invitations/' + name }`, with
    the pair count and the item's 404 kept. Rename them
    'a seat for an identity with no document is 404' and
    'a seat for the system identity is 404'. Leave `:669`
    (`SYSTEM_SEAT` on reinstatement) as it is.
  - Absent-organization `:85` and `:95` become 'an
    invitation at a real organization that never invited
    answers 404' and '… at an absent organization answers
    as an absent invitation does'. Each wants
    `{ status: 404, error: 'Not found: invitations/' + name }`.
    Rewrite the head comment to say 404, and drop
    `HTTP_PRECONDITION_FAILED` if it is left unused.

  New in `api-identity-fence.test.ts`:

  ```ts
  Deno.test('an organization admin cannot seat a person to'
      + ' reach her PII', async () => {
      // as adminB: PUT organizations/B/invitations/<B:memberA>
      // { state: 'accepted', type: 'member', at: AT },
      // If-None-Match: *
      assertStrictEquals(seat.status, 404);
      // GET and DELETE /identities/memberA/pii as adminB:
      assertEquals(read, { status: 403,
          error: outside('GET', piiPath) });
      assertEquals(erase, { status: 403,
          error: outside('DELETE', piiPath) });
      // and the pair count is unchanged
  });
  Deno.test("B's organization admin cannot write A's service"
      + ' registration', async () => {
      // service S: seedServiceIdentity, then seedSeat(A, S,
      // 'member'); adminB seats S in B as above → 404; then
      // PUT /identities/S/registration with the body that
      // 'an admin names only co-members on identity routes'
      // uses
      assertEquals(write, { status: 403,
          error: outside('PUT', registrationPath) });
  });
  ```

- [ ] **Step 2: Run them to see them fail.** Run the four
  files with `LOOP`. Expected: FAIL in exactly the
  rewritten and new tests above:
  - the direct seats answer 201, 409, or 404
    `identities/`;
  - the absent-organization pins answer 412;
  - the person fence pin answers 201, then 200;
  - the service fence pin answers 201, then 201, since
    the registration PUT creates.

  Every other test passes.
- [ ] **Step 3: Commit** `Pin 404 for a membership never written`

### Task 6: Answer 404 for a membership never written

**Files:**
- Modify: `api/invitations-domain.ts`, `putMembership`
  (`:1655-1795`) and what it alone calls
- Modify: `web-app/app/api-documentation-answers.ts`:
  `:266-276`, `:384-388`, `:418-424`, `:622-663`, and
  `:729-738`
- Modify: `tests/api-documentation-answers.test.ts:80-100`
  and `:177-289`
- Test: `tests/api-invitation-document.test.ts:669` (a
  stale invitation tag is 412)
- Regenerate: `web-app/api-documentation/rooms.ts`
- Modify: `API.md:280-287`, `:769-773`, `:789-797`;
  `AGENTS.md:722-723`; `TODO.md:2618-2624`

**Interfaces:**
- Consumes: `miss(name): never` (`:464`).
- Produces: `latchAgrees(received, head: VisiblePair)`
  and `staleCondition(received, head: VisiblePair)`.
  Right after the actor rule, `putMembership` reads the
  head and runs `if (head === null) miss(name);`.

- [ ] **Step 1: Pin the invitee's stale latch (Review
  Focus 2).** 'a stale invitation tag is 412' gains its
  body:

  ```ts
  assertEquals(await res.json(), {
      error: 'If-Match does not match the current'
          + ' document at /invitations/' + id,
  });
  ```

  Run `LOOP tests/api-invitation-document.test.ts`.
  Expected: PASS now. It must still pass after Step 2.
- [ ] **Step 2: Answer 404 in `putMembership`.** Right
  after `readHead`, add `if (head === null) miss(name);`.
  Then delete what the spec's "Code that goes, and code
  that stays" lists under "These go". Fix the comments
  that section names, and keep what it lists under
  "These stay". `SYSTEM_SEAT_REFUSAL`'s and
  `SERVICE_ADMIN_REFUSAL`'s comments (`:1750-1755`,
  `:1762-1768`) drop "genesis". Each refusal now speaks
  only to a reinstatement or a retype.
- [ ] **Step 3: Run** `LOOP` on the Task 3 and Task 5
  files and on `tests/api-invitation-document.test.ts`.
  Expected: PASS.
- [ ] **Step 4: State the documented answers**

  In `api-documentation-answers.ts`:
  - Add `'organizations/:id/invitations/:membership-id'`
    to `PUT_NEVER_CREATES`. Its comment says the
    invitation and the statement create a membership.
  - Delete three answers: the 201 "Seated: …" branch;
    the organization nest's 404 "No identity has this
    id: a direct seat…"; and the identity nest's 404
    "The membership names another identity than the
    path's".
  - Drop `&& !isMembershipItem(facts.uri)` from
    `unknownIdIsNotFound`.
  - Rewrite three comments:
    - above `mayCreate`: drop the membership sentence;
    - above `notFoundOf`: drop "a direct seat of an
      identity that does not exist";
    - inside `unknownIdIsNotFound`: "or the membership,
      which is 404 when never written".
  - Remove any constant this leaves unused.

  In `tests/api-documentation-answers.test.ts`:
  - Delete `DIRECT_SEAT_IDENTITY`, `DIRECT_SEAT_TYPE`,
    `DIRECT_SEAT_STATE`, `directSeatIdentity`,
    `directSeatOf`, `directSeatBody`, `directSeatBodyAt`,
    and the `seat` flag. Delete the `buildMembers` and
    `assignOrganization` imports if they are left unused.
  - In `createdAtFreshId`, a profile's setup becomes
    `[...plan.setup, { ...withoutPreconditions(plan.request), method: 'DELETE', body: '' }]`.
  - Rewrite a membership segment to `FRESH_ID` only
    `if (!profile)`. A profile keeps the story's own
    membership, and its PUT under `If-None-Match: *`
    answers 201.
  - Rewrite the comment above `createdAtFreshId` to
    match. `UNVARIED_CREATES` does not grow.
- [ ] **Step 5: Regenerate.** Run
  `./bin/generate-api-documentation`. Expected: a
  `wrote …` line, and
  `git status --short web-app/api-documentation/` lists
  `rooms.ts` alone.
- [ ] **Step 6: Run**
  `LOOP tests/api-documentation-answers.test.ts`.
  Expected: PASS. The membership PUT's 201 and its stated
  404s are gone, and both nests provoke the generic 404.
- [ ] **Step 7: Update the docs**
  - API.md's 404 rung (`:280-287`): add "a conditional
    membership PUT on a membership never written".
  - API.md `:769-773`: delete the genesis sentence.
  - API.md `:789-797`:
    - The organization nest is `required` and takes
      If-Match. A name never written is 404, whatever
      its conditional.
    - Delete "and a direct `accepted` write".
    - Change "by retype, direct seat, or reinstatement"
      to "by retype or reinstatement".
  - AGENTS.md "Follow the RFCs" (`:722-723`): "a work
    order, an organization's document, or a membership".
  - TODO.md `:2618-2624`: the entry's list ends "retype
    and reinstatement", because the direct seat is no
    longer a refusal. Re-verify its `:739-822` range
    against the edited test file.
- [ ] **Step 8: Commit** `Answer 404 for a membership never written`

### Task 7: Pin a seat restored only from removed (red)

**Files:**
- Test: `tests/memberships.test.ts:329-358` and `:359-374`
- Test: `tests/api-memberships.test.ts:664` (revoked to
  accepted lands a seat)
- Test: `tests/api-identity-fence.test.ts`, one new test

**Interfaces:**
- Consumes: `mailHandler(alwaysSent)`,
  `invitationLatched`, and `seatHead` (it reads `null`
  for any head that is neither `accepted` nor `removed`,
  `tests/api-memberships.test.ts:236-256`).
- Produces: nothing new.

- [ ] **Step 1: Write the failing tests**
  - `:329` becomes 'an admin accepts only from removed
    when the request names a type'.
    - From `held('removed')`, keep both `expectLands` and
      the untyped `expectRefused`.
    - From `null` and from `held('revoked')`, each typed
      request becomes
      `expectRefused(fromState, 'accepted', 'admin')`.
  - `ALLOWED` drops `'admin|none|accepted'` and
    `'admin|revoked|accepted'`, so 'every transition the
    table does not name is refused' covers both.
  - `:664` becomes 'revoked to accepted is 409 and stores
    nothing':

    ```ts
    await assertError(accepted, 409,
        'no transition from revoked to accepted'
            + ' for the admin');
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before);
    assertEquals(await seatHead(db, invitee.id), null);
    ```

  - New in `api-identity-fence.test.ts`:

    ```ts
    Deno.test('an invitation revoked cannot be seated to'
        + ' reach PII', async () => {
        // adminB POSTs organizations/B/invitations/
        // { email: memberAEmail, at, expiresAt } → 201,
        // with identity_id memberA in its body; a latched
        // PUT revoked → 200; a latched PUT { state:
        // 'accepted', type: 'member' } →
        assertEquals(seat, { status: 409, error:
            'no transition from revoked to accepted'
            + ' for the admin' });
        // GET /pii, GET /credentials/, and DELETE /pii as
        // adminB: each { status: 403, error: outside(…) }
    });
    ```

- [ ] **Step 2: Run them to see them fail.** Run the three
  files with `LOOP`. Expected: FAIL in exactly these four
  tests, because each one lands a seat (200 or `lands`).
  Everything else passes.
- [ ] **Step 3: Commit** `Pin a seat restored only from removed`

### Task 8: Restore a seat only from removed

**Files:**
- Modify: `api/memberships.ts:166-169`
- Modify: `ARCHITECTURE.md:920-924`; `API.md:797-798`
- Modify: `TODO.md`. Close `:664-697`, and add one
  `## Critical functionality path` entry.

**Interfaces:**
- Consumes: nothing new.
- Produces: `MEMBERSHIP_TRANSITIONS` without the `none` or
  `revoked` → `accepted` rows.

- [ ] **Step 1: Delete the two rows.** No doc or comment
  outside the tests states either row. The TODO entry
  this task closes is the one exception. The historical
  specs under `docs/superpowers/` stay as written.
- [ ] **Step 2: Run** `LOOP` on the three Task 7 files,
  then on `tests/mock-seed.test.ts`,
  `tests/ledger-seed.test.ts`,
  `tests/api-ai-members.test.ts`, and
  `tests/adapters-service-members.test.ts` (Review
  Focus 5). Expected: PASS.
- [ ] **Step 3: Update the docs**
  - ARCHITECTURE.md, after the paragraph at `:920-924`:
    an identity holds a seat only once it accepts. It
    accepts its own invitation, or the statement creates
    it as an AI or service member. An organization admin
    restores only a seat it removed, and invites a
    revoked one again.
  - API.md `:797-798`: the item PUT reinstates a removed
    member and makes no other seat.
  - TODO.md: remove the entry "An organization admin
    seats an identity without its consent" whole, under
    the Close protocol.
  - TODO.md, under `## Critical functionality path`,
    ranked after the tier-1 entries. It goes after the
    last `1L · I` entry (its `Rank:` line is
    `TODO.md:619` today) and before the first
    `1L · II · C1` entry, as plain text with no bold
    lead:

    ```text
    - The next deploy wipes and reseeds. A seat stored
      before this branch, by an organization admin's
      direct seat or revoked → accepted, keeps its head.
      Its body does not tell it apart, and nothing in the
      product reads its history. The deploy that ships
      this branch saves a new FA_JWT_HMAC_SIGNING_KEY in
      the web service, then runs ./bin/deploy --render
      TOKEN --commit SHA --postgres mock-data|bootstrap
      (operator's approval, 2026-12-13).
      Oracle: the operator confirms that the deploy of a
      master SHA at or past this branch's merge ran with
      --postgres; the master session then removes this
      entry.
      Rank: 1L · II · C1
    ```

  - TEST-PLAN.md: run
    `grep -n -i "direct seat" TEST-PLAN.md`. Expected: no
    case. V10's 412 is over a written head and stands.
- [ ] **Step 4: Commit** `Restore a seat only from removed`

### Task 9: Squash, gate, and hand off

This task is the controller's, not an implementer's.

**Files:** none in the tree.

- [ ] **Step 1: Squash to four commits, local only.**
  AGENTS.md requires this, and it keeps every red commit
  off master. Run it outside the sandbox. Each task's
  commit is found by its exact subject, so a fix round
  that amends a task commit still resolves. A fix round
  that adds a commit instead must amend it into its
  task's commit first. `BASE` is the commit that last
  touched this plan, so the spec and the plan stay
  beneath. Check that `git log -1 --format=%s "$BASE"`
  names the plan commit before going on.

  ```bash
  sha() { git log -1 --format=%H --grep="^$1\$"; }
  BASE=$(git log -1 --format=%H -- docs/superpowers/plans/seat-needs-acceptance.md)
  T2=$(sha 'Revoke an invitation in the authz pins')
  T4=$(sha 'Run the actor rule before the latch')
  T6=$(sha 'Answer 404 for a membership never written')
  T8=$(sha 'Restore a seat only from removed')
  TRAILERS="Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_011JnmyCCHqg99NLuFvyeSuJ"
  : "${BASE:?}" "${T2:?}" "${T4:?}" "${T6:?}" "${T8:?}"
  one=$(git commit-tree "$T2^{tree}" -p "$BASE" -m "Pin the gate and move tests off the direct seat" -m "$TRAILERS")
  two=$(git commit-tree "$T4^{tree}" -p "$one" -m "Run the actor rule before the latch" -m "$TRAILERS")
  three=$(git commit-tree "$T6^{tree}" -p "$two" -m "Answer 404 for a membership never written" -m "$TRAILERS")
  four=$(git commit-tree "$T8^{tree}" -p "$three" -m "Restore a seat only from removed" -m "$TRAILERS")
  git reset --soft "$four"
  git diff ORIG_HEAD HEAD --stat   # expected: empty
  ```

- [ ] **Step 2: Layer 1.** Run `./bin/test validate`.
  Expected: green.
- [ ] **Step 3: Layer 2.** Run
  `./bin/test validate browser`. Expected: green.
- [ ] **Step 4: Hand off.** Report the branch name and
  this merge-message body to the master session. Tell
  the master session to state the deploy condition to
  the operator in so many words, now and again when the
  operator asks to deploy. Neither the merge message nor
  `./bin/deploy` will show it at deploy time.

  ```text
  Seat an identity only by its acceptance

  An organization admin could seat a person or a service
  that never accepted, and so reach its PII and
  registration. A PUT on a membership never written now
  answers 404, behind the actor rule, and revoked →
  accepted answers 409.

  DEPLOY CONDITION (operator's approval, 2026-12-13): the
  deploy that ships this wipes and reseeds. Save a new
  FA_JWT_HMAC_SIGNING_KEY in the web service, then
  ./bin/deploy --render TOKEN --commit SHA --postgres
  mock-data|bootstrap. A seat stored under the old rule
  keeps its head; its body does not tell it apart, and
  nothing in the product reads its history. TODO.md's
  "The next deploy wipes and reseeds" entry stays until
  that deploy.
  ```

  Nobody in this plan runs `./bin/deploy --render`.
