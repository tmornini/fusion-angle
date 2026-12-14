# The invitee's read of who invites them Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An invitee reads, for each pending and unexpired invitation of their own, the inviting organization's name and the inviter's name, and the invitations page shows both.
**Architecture:** Two GET-only routes under the identity nest, `identities/:id/invitations/:membership-id/organization` and `…/inviter`. Each serves one stored head, the organization document or the inviter's PII, through `servedResponse` with a new `keys` reader that keeps `id` and `name` alone. Both answer only while the caller's membership head is pending and unexpired, judged by one `shared/` predicate that resend and accept also adopt. The client gains two verbs. The page reads the list, then fans out to both names for every row, and the presenter restores the card's title and "Invited by" line.
**Tech Stack:** Deno 2.9.8, TypeScript (strict, `noUncheckedIndexedAccess`), `Deno.test` + `@std/assert`, the message-pair ledger (memory and Postgres backends), SafeHtml presenters.
**Spec:** docs/superpowers/specs/invitee-read-of-inviter-design.md

## Global Constraints

- Lines are 78 characters at most in every file `./bin/test lint` lints (code and scripts, not `.md`). Indent with 4 spaces.
- No inline styles. Use the card's existing utility classes (DESIGN-SYSTEM.md).
- Prose says "organization admin" or "operator", never bare "admin". The role string `admin` stays.
- `grant` is a verb only.
- The fences stay as they are: request fence, organization path fence, policy, name gate (`api/api.ts:375-415`), and identity fence (`:798-833`). The only change is two entries in the fence-failure exemption list (`:613-660`).
- `requireSelf` is the gate inside both handlers (403). No policy row is added (`api/authorization.ts` is untouched).
- Nothing is stored. Both routes read heads that already exist. There is no new pair, no new ring, and no new column.
- Transaction bodies await only row ops. The state and expiry compare is sync compute between two reads in one `db.readTransaction`.
- The five operator decisions are fixed:
  - one resource per name (spec decision 1);
  - the usual stored envelope (3);
  - pending and unexpired (5);
  - the original sender is the inviter (6);
  - a departed or demoted inviter is still named (7).
- Master's call: one expiry predicate in `shared/`, adopted in its own commit by resend (`api/invitations-domain.ts:1437`), accept (`:1728`), and the client's `invitationIsExpired` (`client/invitations.ts:52-60`). `:918` and `api/password-tickets.ts:237` stay as they are.
- Codebase patterns:
  - RequestContext is the first argument of a client verb.
  - A client read verb returns `HttpMessage<Row>`.
  - Presenters return `SafeHtml`.
  - Storage is snake_case and the domain is camelCase.
  - Validators sit at the gate.
  - No untyped `any`.
- Commits:
  - Commit before any `./bin/test` form, which refuses a dirty tree. Amend the commit to fix what a run finds.
  - After every commit, run `./bin/test validate --syntax`.
  - One concern per commit.
  - The subject is one line of about 50 characters in the present-tense imperative. The only body is the trailer, `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Never move or rename and change content in one commit.
  - Stage only the task's own paths (`git add <paths>`).

### Execution ground

- Under the Claude Code sandbox, first run `export DENO_DIR="$TMPDIR/deno-dir"` and `export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"`.
- Run one script at a time in this worktree. The sandbox's `sh-thd-*` files make a concurrent script see a dirty tree.
- The edit loop for one memory test file, as every task step gives it:

```bash
TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/NAME.test.ts
```

## Review Focus

1. **An invitee with no seat (Riley) GETs both names.** Expected: 200 for each. A 403 would come from the request fence because the patterns are missing from the exemption list. Pinned in Task 3 ('a seatless invitee reads its organization') and Task 4 ('the seeded invitee reads Stark and Tony Stark').
2. **The inviter removed their PII.** Expected: `…/inviter` answers 410, the row has no `inviterName`, the card shows no "Invited by", and the page still renders. Pinned in Task 4 ('an inviter's removed details answer 410') and Task 8 ('a 404 or 410 leaves that row's name absent').
3. **A settled or expired invitation.** Expected: 404 on both, so a name never outlives the offer. Pinned in Task 3 ('a settled invitation names nothing', 'an expired invitation names nothing, its open twin does'). Task 4 widens both to `…/inviter`.
4. **An accept refused because the row was revoked.** Expected: the repainted row keeps both names, shows the Revoked badge, and has no "expires in". Pinned in Task 7 ('a refused row keeps its names and drops its expiry').
5. **The inviter's private fields.** Expected: the body has only `id` and `name`; a bio edit keeps the body and moves the ETag; a stored body missing `name` is refused, never served whole. Pinned in Task 4 ('the invitee reads who invites them', 'a bio edit keeps the body and moves the tag') and Task 2 ('a keys reader refuses a body missing a key').

## Order and parallelism

| Task | Depends on | Runs beside |
|---|---|---|
| 1 Expiry predicate | — | 2 |
| 2 Keys reader | — | 1 |
| 3 Organization read | 1, 2 | 7 |
| 4 Inviter read | 3 | 7 |
| 5 Postgres pin | 4 | 6, 7, 9 |
| 6 Client verbs | 4 | 5, 7, 9 |
| 7 Presenter card | — | 3, 4, 5, 6 |
| 8 Page fan-out | 6, 7 | 9 |
| 9 API documentation | 4 | 5, 6, 8 |
| 10 Prose docs | 8, 9 | — |

- "Runs beside" means the tasks touch disjoint files.
- There is one worktree, so implementers working side by side still commit in turn. Each commits only its own paths.
- Tasks 3 and 4 add routes. From then until Task 9, `tests/api-documentation-catalog.test.ts` and `tests/api-documentation-generator.test.ts` and the api-docs `--check` are red. Red on the branch is fine, and the squash removes it.

---

### Task 1: Name the invitation expiry rule

**Files:**
- Modify: `shared/types.ts:143-152` (add the predicate after `INVITATION_STATES`)
- Modify: `api/invitations-domain.ts:1437` (resend), `:1728` (accept)
- Modify: `client/invitations.ts:52-60` (`invitationIsExpired` delegates; it keeps its type guard and its `undefined` check)
- Test: `tests/api-invitation-expiry.test.ts` (uses its constants `AT`, `EXPIRED`, `OPEN`)

**Interfaces:** Produces `invitationExpiredAt(expiresAt: string, at: string): boolean` from `shared/types.ts`. It is true when `expiresAt <= at`.

- [ ] Write the failing test:

```ts
Deno.test('an invitation has expired at its expires_at, and'
+ ' not a microsecond before', () => {
    assertStrictEquals(invitationExpiredAt(AT, AT), true);
    assertStrictEquals(invitationExpiredAt(
        '2020-01-01T00:00:00.000001Z', AT), false);
    assertStrictEquals(invitationExpiredAt(
        AT, '2020-01-01T00:00:00.000001Z'), true);
});
```

- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-invitation-expiry.test.ts`. Expected red: `The requested module '../shared/types.ts' does not provide an export named 'invitationExpiredAt'`.
- [ ] Implement `invitationExpiredAt` and adopt it at the three sites. No other site changes.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-invitation-expiry.test.ts`, `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-invitation-resend.test.ts`, and `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/adapters-invitations.test.ts`. Expected green, with every existing expiry test unchanged.
- [ ] Commit `Name the rule that an invitation has expired`, then run `./bin/test validate --syntax`.

### Task 2: A reader that serves named keys

**Files:**
- Modify: `api/served-response.ts:57-86` (the `Reader` union) and `:196-225` (`projectedBody`)
- Test: `tests/served-response.test.ts` (fixtures `stored`, `lines`, `bodyOf`, `TRANSMISSION`, `ENVELOPE`)

**Interfaces:** Produces a `Reader` member `{ readonly sees: 'keys', readonly keys: readonly string[] }`.
- It always re-serializes, so `content-length` is recomputed.
- It throws `Error('projected body lacks ' + key)` when a named key is missing.

- [ ] Write the failing tests:

```ts
const NAME_KEYS = { sees: 'keys', keys: ['id', 'name'] } as const;

Deno.test('a keys reader serves the named keys alone', () => {
    const wire = servedResponse(stored({
        id: 'a', name: 'N', email: 'e@x.com', bio: 'b',
    }), TRANSMISSION, ENVELOPE, NAME_KEYS);
    assertEquals(JSON.parse(bodyOf(wire)), { id: 'a', name: 'N' });
    assertStrictEquals(lines(wire).get('content-length'),
        String(new TextEncoder().encode(bodyOf(wire)).length));
});

Deno.test('a keys reader refuses a body missing a key', () => {
    assertThrows(() => servedResponse(stored({ id: 'a' }),
        TRANSMISSION, ENVELOPE, NAME_KEYS), Error, 'lacks name');
});
```

- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/served-response.test.ts`. Expected red: `projectedBody` does not know `keys` and falls through to `joinedKeys`, which reads the absent `joined` map and throws a `TypeError` in both tests (not the `lacks name` refusal).
- [ ] Implement the `keys` branch as a private `keptKeys(record: Record<string, unknown>, keys: readonly string[]): Record<string, unknown>`.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/served-response.test.ts`. Expected green.
- [ ] Commit `Serve only the named keys of a stored body`, then run `./bin/test validate --syntax`.

### Task 3: The invitee reads its inviting organization

**Files:**
- The request's moment reaches every select. This is planner's call. The parameter is required, not optional, since an optional moment would need a default.
  - The types, in `api/routes.ts`:
    - `SelectHandler` (`:627-634`) gains a trailing `requestAt: string`.
    - `MatchingSelectHandler` (`:640-648`) gains a trailing `requestAt: string` after `text`.
  - The nine call sites the compiler names once both types change. The coordinator ran `deno check` with the two types changed: eight errors are `TS2554 Expected 7 arguments, but got 6` and one is `Expected 8 arguments`.
    - Two dispatches supply `ctx.requestAt`:
      - `api/api.ts:1097`, the GET dispatch, after `viewQuery`;
      - `api/api.ts:1144`, the QUERY dispatch, after `text`.
    - Four wrappers, at five sites, take the new trailing parameter and pass it to their inner `select`:
      - `api/organization-search.ts:60` and `:63`: the `selectMatching` closure (`:54-56`) takes `requestAt` after `text` and passes it to `families.ideas` and `families.projects`;
      - `api/membership-search.ts:47`: its `selectMatching` (`:43-45`) takes `requestAt` after `text`;
      - `api/work-order-search.ts:70`: its `selectMatching` (`:62-64`) takes `requestAt` after `text`;
      - `api/routes.ts:3663`: `withWorkOrderValueReader`'s `select` (`:3658-3660`) takes `requestAt` after `query`.
    - Two tests pass that file's fixed `AT` (`tests/document-family.test.ts:82`, `'2026-01-01T00:00:00.000000Z'`), after their `undefined` query:
      - `tests/document-family.test.ts:247`;
      - `tests/document-family.test.ts:963`.
  - Every other `select` and `selectMatching` implementation declares fewer parameters and stays unchanged.
- Modify: `api/routes.ts` after `:4018`. Add `route('identities/:id/invitations/:membership-id/organization', { select: getInvitationOrganizationOnIdentityNest })`.
- Modify: `api/api.ts:613-660`. Add the pattern to the exemption list. The comment at `:613-622` gains "and the two names of an invitation".
- Modify: `api/invitations-domain.ts` after `getInvitationOnIdentityNest` (`:503-518`).
- Create the test file: `tests/api-invitation-names.test.ts`.

**Interfaces:**
- Consumes `invitationExpiredAt` (Task 1) and the `keys` reader (Task 2).
- Produces the following in `api/invitations-domain.ts`:

```ts
export async function getInvitationOrganizationOnIdentityNest(
    db: DbAdapter, params: string[], actor: Id,
    _organization: Id | undefined, _roles: readonly string[],
    _query: ViewQuery | undefined, requestAt: string,
): Promise<HeadSelection>
// private, shared with Task 4:
async function standingInvitation(
    view: DbAdapter, name: string, requestAt: string,
): Promise<VisiblePair>   // miss(name) unless pending, unexpired
const NAME_KEYS: Reader = { sees: 'keys', keys: ['id', 'name'] };
```

The handler's algorithm:
1. `requireSelf(actor, param(params, 0), …)`.
2. In one `db.readTransaction`, run `standingInvitation`, then `view.messagePairs.getHeadPair(ORGANIZATIONS_PATH, organization_id)`.
3. If that head is `null`, `throw new Error('no organization head for ' + name)` (500).
4. Return `{ kind: 'document', head, lifecycle: 'stateless', table: 'organization', id: name, reader: NAME_KEYS }`.

The test world, `seedWorld(): Promise<MemoryDbAdapter>`:
- It is built with `memoryDbAdapter()` and `postSchemaCreation()`, plus `seedOrganizationDocument`, `seedSeat` (`tests/root-admin-fixture.ts`), and `seedPersonIdentity` (`tests/identity-fixtures.ts`).
- Organizations: `STARK = 'AjdvjuECVZEgZoFajaIEkg'`, named `'Stark Industries'`, and `WAYNE = 'BBjWJsjYIDkTRKIIPrzWRw'`, named `'Wayne Enterprises'`.
- `TONY` is an admin at both, with PII name `'Tony Stark'`.
- `PEPPER` (`generateIdentifier()` at module scope) is a Stark admin, with PII name `'Pepper Potts'`.
- `DAVE` has PII and no seat; this is the Riley shape. `MARCUS` has PII and is a Wayne member.
- `AT`, `EXPIRED`, and `OPEN` are copied from `tests/api-invitation-expiry.test.ts:27-29`.

Helpers:
- `invite(db, organization, token, email, expiresAt = OPEN): Promise<string>`. It POSTs through `mailHandler(alwaysSent).handle` with body `{ email, at: AT, expiresAt }`, asserts 201, and returns the membership name.
- `nameRead(db, token, identity, name, noun, init?): Promise<Response>`. It sends `apiRequest` to `/identities/${identity}/invitations/${name}/${noun}`.
- `NOUNS = ['organization'] as const`. Task 4 widens it.

Every invitation POST in this file goes through `mailHandler(alwaysSent).handle` (`tests/fixtures/mail-handler.ts`, `api/mail-memory.ts`). `handleRequest` carries no mail, so a POST through it answers 500 (`NO_MAIL`, `api/invitations-domain.ts:1252`). Every transition PUT is latched with `invitationLatched` (`tests/http-fixtures.ts`). The organization nest's conditional is `required` (`api/routes.ts:3411-3413`).

Tokens:
- The seatless caller uses `reachableToken(DAVE, [])`. `tests/token-fixtures.ts:72-76` documents it as the flat pre-exchange token, with `[]` for a zero-membership identity.
- An organization admin uses `claimToken({ sub, organization, organizations: [organization], roles: ['admin:' + organization] })`.
- A seated member uses `organizationToken(MARCUS, WAYNE)`.

- [ ] Write the failing tests. Each asserts status first, then cancels or reads the body. Loop over `NOUNS` where marked (each).
  - **'a seatless invitee reads its organization'**: PEPPER invites DAVE to Stark.
    - 200, and the body is exactly `{ id: STARK, name: 'Stark Industries' }`.
    - `etag` is `'"' + starkHead.id + '"'`, where `starkHead` is `getHeadPair('/organizations/', STARK)`.
    - `requester-identity-id` is `starkHead.requester_identity_id`.
    - `operation-id`, `response-at`, and `last-modified` are present.
  - **'a settled invitation names nothing'** (each): for each settled state, 404 with a body containing `'Not found: invitations/' + name`.
    - accepted and declined: DAVE PUTs on the identity nest.
    - revoked: PEPPER PUTs on the organization nest.
    - removed: DAVE accepts, then PEPPER PUTs `{ state: 'removed', at }` on the organization nest.
    - Every one of these PUTs is latched.
  - **'an expired invitation names nothing, its open twin does'** (each): Stark invites DAVE with `EXPIRED`, which reads 404. Wayne invites DAVE with `OPEN`, which reads 200.
  - **'another identity's path is 403'** (each):
    - MARCUS reads DAVE's path: 403 at the identity fence.
    - TONY reads MARCUS's path with `organizationToken(TONY, WAYNE)`. TONY is a Wayne organization admin, so he co-members MARCUS there; MARCUS holds a pending Stark invitation. The result is 403 from `requireSelf`. A Stark-scoped token would instead meet the identity fence's 403 and mask it.
  - **'a membership id with a foreign identity half is 404'** (each): DAVE's path with `membershipNameOf(STARK, MARCUS)`.
  - **'an invitation never written names nothing'** (each): DAVE's path with `membershipNameOf(WAYNE, DAVE)`, never invited, reads 404.
  - **'a renamed organization answers its new name and tag'**: TONY GETs `/organizations/${STARK}`, then PUTs the same body with `name: 'Stark Enterprises'` and `If-Match`. The read shows the new name and a different `etag`.
  - **'an organization's hidden edit keeps the body and moves the tag'**: TONY PUTs the Stark body again, changing only `domain` (`organizationRow`, `tests/root-admin-fixture.ts:44-55`). The read's body is equal, and its `etag` and `last-modified` differ. That the PUT takes a changed `domain` is inferred; if it is refused, change `seats` instead.
  - **'an absent organization head is the store's bug'**: 500.
    - Land a pending membership pair at `membershipNameOf(GHOST, DAVE)`, where `GHOST = generateIdentifier()` has no organization document.
    - Use a local `seedPendingWithoutOrganization` that forms the pair as `seedSeat` does (`formSeedMessagePair`, `MEMBERSHIP_ITEM_ROUTE`), with `state: 'pending'` and `expires_at: OPEN`.
  - **'a deleted organization head answers 410'**:
    - Land a DELETE pair at `/organizations/` + STARK with a local helper. It forms it as `seedOrganizationDocument` forms its PUT, with method `DELETE`.
    - The read is 410, with a body containing `'Gone: organization/' + name`.
  - **'the organization read takes no write, per caller'** (each):
    - DAVE (seatless): PUT `{}` 405; PUT with no body 400; DELETE 405; QUERY `{ q: 'x' }` with `content-type: application/json` 405.
    - MARCUS on his own pending Stark invitation: PUT `{}` 405; DELETE 403; QUERY 403.
    - PEPPER, invited to Wayne by TONY with `organizationToken(TONY, WAYNE)`, reads with her Stark admin token: PUT `{}` 405; DELETE 405; QUERY 405.
  - **'a stale flat token reaches the organization read'** (each):
    1. Mint `const stale = await reachableToken(DAVE, [])`. This token has no `organization` claim and an empty `organizations` claim.
    2. Stark invites DAVE.
    3. Wayne invites DAVE, and DAVE accepts Wayne, latched (`api-invitation-nests.test.ts:373-401` shows the shape).
    4. Read the Stark invitation with `stale`: 200. The fence resolves Wayne from the ledger and does not find it in the claims.
  - **'a removed member re-invited reads on the seated path'** (each):
    1. MARCUS is seated at Stark, and `organizationToken(MARCUS, STARK)` is minted.
    2. PEPPER removes him, latched, then re-invites him.
    3. The read with the pre-removal token is 200.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-invitation-names.test.ts`. Expected red: the first test's status assertion fails with `Values are not strictly equal`, actual `404`, expected `200`. With no route, an authenticated request to an unmatched path answers `Not found: <pathname>` before any fence (`api/api.ts:584-592`), for every caller. After the implementation, deleting the new exemption entry turns 'a seatless invitee…' and 'a stale flat token…' red with actual `403`, from the request fence.
- [ ] Change the two types and the nine sites. Then run `deno check --frozen api client shared server tests web-app`. Expected: zero errors. This is the completeness check for the call sites, in place of a grep.
- [ ] Implement the handler, the route, and the exemption entry.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-invitation-names.test.ts`, then `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-invitation-nests.test.ts` and `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-identifier-route-gate.test.ts`. Expected green.
- [ ] Commit `Serve the invitee its inviting organization`, then run `./bin/test validate --syntax`.

### Task 4: The invitee reads who invites them

**Files:**
- Modify: `api/invitations-domain.ts`, next to Task 3's handler.
- Modify: `api/routes.ts`, next to Task 3's route.
- Modify: `api/api.ts:613-660`, the exemption entry for `…/inviter`.
- Test: `tests/api-invitation-names.test.ts`. Set `NOUNS = ['organization', 'inviter']`.
- Test: `tests/mock-data-unaffiliated-identity.test.ts`.

**Interfaces:**
- Consumes `standingInvitation` and `NAME_KEYS` (Task 3).
- Produces `getInvitationInviterOnIdentityNest`, with the same signature as Task 3's handler.
- It reads `view.messagePairs.getHeadPair(identityPrefixFor(head.requester_identity_id), PII_DOCUMENT_NAME)` on the pending head. That head's writer is the original sender (spec decision 6).
- A `null` head throws `new EntityNotFoundError('inviter', name)`.
- It returns a `document` selection with `table: 'inviter'` and `id: name`. A DELETE head reaches `servedSelection`'s 410.
- The stored PII body carries `id` (`piiEntityOf`, `api/derive-identity-spine.ts:86-94`).

- [ ] Write the failing tests. The widened `NOUNS` turns every "each" test from Task 3 red for `inviter`. Add:
  - **'the invitee reads who invites them'**: PEPPER invites DAVE.
    - 200, and the body is exactly `{ id: PEPPER, name: 'Pepper Potts' }`. There is no `email`, `phone`, or `bio` key.
    - The `etag` is the PII head's.
    - The four envelope lines are present, as in Task 3.
  - **'a bio edit keeps the body and moves the tag'**: PEPPER PUTs her own `/identities/${PEPPER}/pii` with only `bio` changed. The body is equal, and `etag` and `last-modified` differ.
    - It is the bio and not the address because the PII PUT freezes the address and answers a changed one with 409 (`api/routes.ts:2670-2682`).
  - **'an inviter's removed details answer 410'**: PEPPER DELETEs her own PII (204).
    - `…/inviter` is 410 with a body containing `'Gone: inviter/' + name`.
    - `…/organization` is still 200.
  - **'an inviter with no details answers 404'**: the inviter is seeded by `seedSeat` alone, with no PII. The read is 404 with `'Not found: inviter/' + name`.
  - **'a demoted or removed inviter is still named'**:
    - TONY demotes PEPPER with `{ state: 'accepted', type: 'member', at }`, latched as in `tests/api-memberships.test.ts:194-207`. The read is 200 `'Pepper Potts'`.
    - TONY then removes her, latched, and the read is 200 again.
  - **'an inviter's empty name is served as stored'**: the inviter's PII name is `''`. The read is 200 with `{ id, name: '' }`.
  - **'a resend by a second organization admin names the first'**:
    - PEPPER invites. TONY resends through `mailHandler(alwaysSent).handle`, with the request shape at `tests/api-invitation-resend.test.ts:311-335`: a POST to `…/deliveries/` whose `If-Match` names the invitation head. Await `mail.supervisor.settled()`.
    - The read names `'Pepper Potts'`.
    - This runs in this file's world, as the spec says, because it already seats a second Stark organization admin. No promotion write is needed, and the shared seed stays untouched.
  - In `tests/mock-data-unaffiliated-identity.test.ts`:
    - Retitle 'the invitee view omits the org name and the inviting admin' to 'the membership wire carries neither name'. Its assertions stay unchanged.
    - Add **'the seeded invitee reads Stark and Tony Stark'**. Use `sharedMockDb()`, `RILEY = buildUnaffiliatedIdentity().id`, and `reachableToken(RILEY, [])`.
      - `…/organization` is 200 with exactly `{ id: STARK_ORGANIZATION, name: 'Stark Industries' }` and the Stark head's `etag`.
      - `…/inviter` is 200 with exactly `{ id: 'XXZruirZyAOoRpNxaDnpSA', name: 'Tony Stark' }`.
    - Add **'an identity with no invitation from an organization reads neither name'**: Riley reads `membershipNameOf(ORGANIZATION_TWO, RILEY)`, and both reads are 404.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-invitation-names.test.ts` and `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/mock-data-unaffiliated-identity.test.ts`. Expected red: every `inviter` request answers `404 Not found: <pathname>`, whatever the caller (`api/api.ts:584-592`). So:
  - a case expecting 200, 403, 405, 400, or 410 fails on its status;
  - a 404 case fails on its body, which lacks `Not found: invitations/` or `Not found: inviter/`.

  The seed oracle fails on `…/inviter`'s 200.
- [ ] Implement the handler, route, and exemption entry.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-invitation-names.test.ts` and `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/mock-data-unaffiliated-identity.test.ts`. Expected green.
- [ ] Commit `Serve the invitee the name of who invites them`, then run `./bin/test validate --syntax`.

### Task 5: The names under the `fa_api` login

**Files:**
- Test: `tests/pg-fence.test.ts`, inside the `pii:` block. Use `withPiiFence` (`:1990-2025`), `putPii`, `deletePii`, `DEV_TOKEN`, and `seedPersonIdentity`.

**Interfaces:** Consumes the Task 3 and Task 4 routes. Produces no product code.

- [ ] Write the test **'pii: the invitee reads its inviter as api, and 410 once removed'**:
  - In `withPiiFence('invitee', …)`, the `DEV_TOKEN` subject (the seeded admin) PUTs its PII with the name `'One'`.
  - It then invites a seatless person with PII (`seedPersonIdentity`) through `mailHandler(alwaysSent).handle(db, apiRequest({ method: 'POST', … }))`. `handleRequest` would answer 500, since it carries no mail (`api/invitations-domain.ts:1252`).
  - That person reads with `reachableToken(person, [])`.
  - As that person, `…/organization` is 200 and `…/inviter` is 200 with `name: 'One'`.
  - Then call `deletePii(db)`. `…/inviter` is 410 and `…/organization` is 200.
- [ ] Commit `Pin the invitee's names under the api login`.
- [ ] Run `./bin/test postgres`. Expected green at first run, because this pins Tasks 3 and 4 on the second backend. A red here is a backend difference in those tasks: fix there and amend.
- [ ] Run `./bin/test validate --syntax`.

### Task 6: The client reads an invitation's two names

**Files:**
- Modify: `shared/types.ts` beside `MembershipReadEntity` (`:1398`).
- Modify: `client/invitations.ts` after `invitationPath` (`:151-153`). `client/index.ts:22` already re-exports the module.
- Test: `tests/adapters-invitations.test.ts`. Helpers: `ctxFor`, `ctxOn`, `postInvitation`, `eraseIdentityPii`, `withLocalStorageAsync(freshStorage(), …)`.

**Interfaces:** Produces the following.

```ts
// shared/types.ts
export type InvitationOrganizationEntity = {
    readonly id: Id; readonly name: string;
};
export type InvitationInviterEntity = {
    readonly id: Id; readonly name: string;
};
// client/invitations.ts
export async function getInvitationOrganization(
    ctx: RequestContext, id: Id,
): Promise<HttpMessage<InvitationOrganizationEntity>>
export async function getInvitationInviter(
    ctx: RequestContext, id: Id,
): Promise<HttpMessage<InvitationInviterEntity>>
```

Each calls `ctx.GET<…>(invitationPath(ctx, id) + '/organization')`, or `'/inviter'` for the second.

- [ ] Write the failing tests (TONY invites `sarah@x.com` to Wayne, as at `:591-614`):
  - **'the invitee reads its invitation's organization'**: `getInvitationOrganization(sarahCtx, membershipNameOf(WAYNE, SARAH))`. `.body().toValue()` equals `{ id: WAYNE, name: 'Wayne' }`, the name `seed()` gives Wayne.
  - **'the invitee reads who invites them'**: `getInvitationInviter` equals `{ id: TONY, name: <Tony's PII name in seedRows> }`.
  - **'an inviter's removed details throw 410'**: after `eraseIdentityPii(db, TONY, WAYNE, TONY)`, `assertRejects` returns a `RequestError` whose `status` is 410.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/adapters-invitations.test.ts`. Expected red: `does not provide an export named 'getInvitationOrganization'`.
- [ ] Implement both verbs and both types.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/adapters-invitations.test.ts`. Expected green.
- [ ] Commit `Read an invitation's two names from the client`, then run `./bin/test validate --syntax`.

### Task 7: The card names the organization and inviter

**Files:**
- Modify: `web-app/app/presenters/invitation-list.ts`:
  - `:61-81` (`buildInviteeRow`);
  - `:284-301` (`InvitationListPresenter` takes `readonly InviteeRow[]`);
  - `InviteeRow` and `refusedRow` go after the imports.
- Modify: `web-app/app/presenters/index.ts:63-68`. Re-export `InviteeRow` and `refusedRow`.
- Test: `tests/presenter-invitation-list.test.ts`. Fixtures: `record()`, `PENDING`, `heldMessage`.

**Interfaces:** Produces the following.

```ts
export type InviteeRow = InvitationView & {
    readonly organizationName?: string;
    readonly inviterName?: string;
};
export function refusedRow(
    row: InviteeRow, current: InvitationView,
): InviteeRow
```

- `refusedRow` builds from `current`. It copies `organizationName` and `inviterName` from `row`, each only when present, and never spreads `row`, which would carry a stale `expiresAt`.
- Card title: `inv.organizationName !== undefined ? inv.organizationName : DISPLAY_ABSENT`, a conditional and not `??`.
- Sub-line: `Invited by ${inv.inviterName} · ` before `inviteeDateLine(inv)` when `inviterName` is present, and nothing otherwise. This is the shape at `git show 79262f2bc^:web-app/app/presenters/invitation-list.ts` lines 34-58.

- [ ] Write the failing tests:
  - **'a pending invitation names its organization and inviter'**: render `{ ...PENDING, organizationName: 'Stark Industries', inviterName: 'Tony Stark' }`.
    - `assertMatch(out, /Stark Industries/)`
    - `assertMatch(out, /Invited by Tony Stark · /)`
    - `assertNotMatch(out, /—/)`
    - `assertMatch(out, /expires in \d+ days/)`
  - **'a refused row keeps its names and drops its expiry'**:
    - Set `revoked = { id: PENDING.id, organizationId: PENDING.organizationId, invitedAt: PENDING.invitedAt, state: 'revoked', message: heldMessage(PENDING.id) }`.
    - `assertEquals(refusedRow({ ...PENDING, organizationName: 'Stark Industries', inviterName: 'Tony Stark' }, revoked), { ...revoked, organizationName: 'Stark Industries', inviterName: 'Tony Stark' })`.
    - `assert(!('expiresAt' in row))`.
    - Rendered, the row matches `/Revoked/` and `/Invited by Tony Stark/`, and does not match `/expires in/`.
    - `refusedRow(PENDING, revoked)` has neither name key.
  - 'a pending invitation shows the absence marker and Accept / Decline' (`:71-84`) stays unchanged as the row with no names.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/presenter-invitation-list.test.ts`. Expected red: `does not provide an export named 'refusedRow'`.
- [ ] Implement.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/presenter-invitation-list.test.ts`. Expected green.
- [ ] Commit `Show the organization and inviter on the card`, then run `./bin/test validate --syntax`.

### Task 8: The page reads every name in one fan-out

**Files:**
- Modify: `web-app/invitations/index.ts`:
  - add the exported `readInviteeRows`;
  - `:30`: `invitations: InviteeRow[]`;
  - `:40-42` and `:63-65`: `readInviteeRows(sessionContext())`;
  - `:125-131`: `refusedRow(inv, current)`.

  The read stays in the page, as spec decision 11 has it. The page module loads without a DOM: importing it under `deno eval` lists `init` and touches no `window` or `document`. `createPageAbort` (`web-app/app/page-lifecycle.ts:5-11`) only builds a controller. So a test reaches the export directly, and a new module would be Unbidden Helper Code.
- Create the test file: `tests/invitations-page.test.ts`.
- Test: `tests/browser/invitations.test.ts` (fixtures `startOrigin`, `signIn`, `useBrowser`, `withTimeout`, `registryUrl`).

**Interfaces:**
- Consumes the Task 6 verbs, plus `InviteeRow` and `refusedRow` (Task 7).
- Produces the following.

```ts
// web-app/invitations/index.ts
export async function readInviteeRows(
    ctx: RequestContext,
): Promise<InviteeRow[]>
```

1. Run `getInvitations(ctx, 'pending')`.
2. Then run one `Promise.all` over the rows, each a `Promise.all` of both verbs.
3. Each verb's call sits in its own `try`, in a private `nameOrAbsent(read: Promise<HttpMessage<{ readonly name: string }>>): Promise<string | undefined>`:
   - A `RequestError` with status 404 or 410 gives `undefined`.
   - Anything else is rethrown.
   - A name of `''` gives `undefined`.
4. A key is set only for a name that is present.

- [ ] Write the failing tests in `tests/invitations-page.test.ts`:
  - The world: memory db, Stark and Wayne, TONY an admin at both with PII `'Tony Stark'`, and seatless DAVE invited by both. Each invitation is POSTed through `mailHandler(alwaysSent).handle`.
  - The context is `createAppClient(createHttpFacade(IN_PROCESS_ORIGIN, fetch, TEST_GIT_SHA)).requestContext(await reachableToken(DAVE, []))`, as at `tests/adapters-members.test.ts:366-388`.
  - **'every row's names are read at once after one list read'**:
    - The test's own fetch wraps `inProcessFetch(db)`. It records each request's pathname and `search`, from `new URL(request.url)`. `recordingFetch` keeps the pathname alone (`tests/fixtures/recording-fetch.ts:25`).
    - It holds each name GET until four are in flight.
    - Check `await withinDeadline(readInviteeRows(ctx), 'four name reads in flight together', 2000)`. A waterfall never reaches four and fails by that name.
    - The first request is the list: its pathname ends with `/invitations/` and its `search` is `?state=pending`.
    - The other four pathnames, as a set, are both names for both rows.
    - The rows carry `organizationName` (`'Stark Industries'`, `'Wayne Enterprises'`) and `inviterName: 'Tony Stark'`.
  - **'a 404 or 410 leaves that row's name absent'**:
    - TONY erases his own PII. Every row lacks the `inviterName` key (410).
    - A stand-in fetch answers 404 to each path ending `/organization`. Every row lacks `organizationName`.
  - **'a 500 from a name read surfaces'**: a stand-in answers 500 to `/inviter`. `assertRejects(() => readInviteeRows(ctx), RequestError)`, with status 500.
  - **'an empty name sets no key'**: TONY's PII name is `''`, and no row has `inviterName`.
- [ ] Add to `tests/browser/invitations.test.ts`: **'the seeded invitee sees who invites them (B27)'**.
  - Sign in as `'riley.okafor@example.net'`, navigate to `registryUrl(origin.baseUrl, 'invitations')`, and wait for `page.ready('invitations')`.
  - Wait for `#invitations-list` text to include `'Stark Industries'` and `'Invited by Tony Stark'`.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/invitations-page.test.ts`. Expected red: `The requested module '../web-app/invitations/index.ts' does not provide an export named 'readInviteeRows'`.
- [ ] Implement the export and wire the page.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/invitations-page.test.ts`. Expected green.
- [ ] Commit `Read every invitation's names in one fan-out`, then run `./bin/test validate --syntax`.
- [ ] Run `./bin/test browser`. Expected green, including the new B27 test. Amend to fix anything it finds.

### Task 9: The API documentation lists the two reads

**Files:**
- Modify: `web-app/app/api-documentation-story.ts`.
  - Why: the replay fails the run on any non-2xx (`web-app/app/generate-api-documentation.ts:944`). The story member's own membership (`STORY_MEMBERSHIP`, `:192`) is accepted, so both new GETs would answer 404.
  - Reuse the setup that already exists. `invitationAcceptance` (`:1615-1660`) sends three requests as `scene.cast.admin`:
    1. It ends the story seat with a PUT of `membershipStateBody('removed')()`. That PUT is latched with `[[IF_MATCH, headerOf(seat.headers, ETAG)]]`, where `seat` is a `successfulRead` of `organizations/<Stark>/invitations/<name>`.
    2. It re-invites the member with a POST of `invitationBodyFor(<the caller's SeedHumanMember>)`.
    3. Then the member's accept is its request.

    Lift setup steps 1 and 2 into one function. `invitationAcceptance` keeps its own accept request and calls it in its `setup`.

```ts
async function seatPendingAgainOf(
    stage: ReplayStage, admin: SignedIn, caller: SignedIn,
    name: string,
): Promise<readonly ReplayRequest[]>
```
  - Add a fill keyed by `scene.pattern`, as `SERVICE_FACETS` is (`:666-678`), using a set `INVITATION_NAME_READS` that holds the two patterns. In `fillOf`, before the `STORY_DOCUMENTS` lookup (`:688`), the `identities/:id/invitations/` segment of those two patterns does three things:
    - it fills with `STORY_MEMBERSHIP`;
    - its source is the story document's listing room, as the story branch gives it;
    - its `setup` is `await seatPendingAgainOf(scene.stage, scene.admin, scene.caller, STORY_MEMBERSHIP)`.
  - The setup leaves the head pending when the GET replays:
    - the setup's last write is the POST;
    - the read's plan carries no further write;
    - `invitationBodyFor` takes its `expiresAt` from `formInvitationSeedInput`. That is `daysFromNow(MOCK_SEED_INVITATION_LIFETIME_DAYS)` (`api/mock-data/seed-message-pairs.ts:2249-2250`), a lifetime after the seed's day, so the invitation is unexpired.
  - The member's bearer still lists Stark, so the read takes the seated path (spec decision 8) and answers 200.
- Modify: `web-app/app/api-documentation-answers.ts`. Two new rules, each placed first in its function:
  - In `notFoundOf` (`:634`), before the unknown-id rule at `:638-641`, a provoked 404 for both patterns. It is provoked, as the rule it pre-empts is. For these GETs that rule fires first: `unknownIdIsNotFound` is true for a GET that is not a collection (`:719-723`). The new 404 also comes ahead of the name-gate rule at `:642-648`. Its line keeps the name-gate cause: "No pending, unexpired invitation has this id, or the membership names another identity than the path's. Use an id the listing returns."
  - In `goneOf` (`:842`), a stated 410 for `…/inviter`: "The inviter removed their details."
- Generated: `web-app/api-documentation/**`.
- Test: `tests/api-documentation-answers.test.ts`, beside `goneLineOf` (`:323-333`).

- [ ] Extract `seatPendingAgainOf` from `invitationAcceptance`, with no change in behaviour: `invitationAcceptance` calls it in its `setup` and keeps its own accept request. Add no fill yet. Run `deno check --frozen api client shared server tests web-app`. Expected: zero errors. Commit `Name the story step that seats a member pending`, then run `./bin/test validate --syntax`. The extraction is its own commit because it is a refactor and the fill is a feature (one concern per commit).
- [ ] Write the failing test **'an invitation's name reads say why they are 404, and the inviter's 410'**:
  - Add `notFoundLineOf(pattern)`, mirroring `goneLineOf` with `HTTP_NOT_FOUND`.
  - `assertEquals(notFoundLineOf(p), NOT_FOUND_LINE)` for both patterns, where `NOT_FOUND_LINE` is the 404 line above, verbatim.
  - `assertEquals(goneLineOf('identities/:id/invitations/:membership-id/inviter'), 'The inviter removed their details.')`.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-documentation-answers.test.ts`. Expected red:
  - the 404 line is today's `'Nothing has this id here. Use an id the listing returns.'` (`assertEquals` diff);
  - the 410 line is `undefined`.

  The 404 status itself is already listed.
- [ ] Implement the rules and the story fill. Then run `./bin/generate-api-documentation` to write the tree, and then `./bin/generate-api-documentation --check`.
- [ ] Run `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-documentation-answers.test.ts`, `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-documentation-catalog.test.ts`, and `TZ=UTC deno test --frozen --no-check --sanitize-ops --sanitize-resources --allow-env --allow-read --allow-write --allow-net --allow-run --preload ./tests/hmac-test-key.ts --preload ./tests/local-storage-stub.ts --preload ./tests/session-storage-stub.ts --preload ./tests/worker-name-prefix.ts tests/api-documentation-generator.test.ts`. Expected green; the last two were red since Task 3.
- [ ] Commit `Document the invitation's two names in the API`, then run `./bin/test validate --syntax`.

### Task 10: The prose says what changed

**Files:**
- Modify: `TODO.md:106-126`. Retire the item.
- Modify: `TEST-PLAN.md`:
  - B27 (`:1965-1988`): the card shows "Stark Industries" and "Invited by Tony Stark". The "No 'Invited by' line" clause goes. Its Pin block changes:
    - rename the pin 'the invitee view omits the org name and the inviting admin' to 'the membership wire carries neither name', saying that it decides the list carries no name and the two reads do;
    - the pin 'a pending invitation shows the absence marker and Accept / Decline' now decides the card with no names;
    - add `tests/mock-data-unaffiliated-identity.test.ts` 'the seeded invitee reads Stark and Tony Stark' (decides the seeded card's two names);
    - add `tests/presenter-invitation-list.test.ts` 'a pending invitation names its organization and inviter' and 'a refused row keeps its names and drops its expiry';
    - add `tests/browser/invitations.test.ts` 'the seeded invitee sees who invites them (B27)', which replaces part of the exploratory clause.
  - V4 (`:6556-6584`): the card names Stark and the V1 inviter, and the "No 'Invited by' line" clause goes. Its Pin block changes the same way:
    - rename the unaffiliated pin;
    - the absence-marker pin decides the card with no names;
    - add 'a pending invitation names its organization and inviter'.
- Modify: `API.md`, beside `:751-753`. Describe:
  - the two routes;
  - the `{ id, name }` bodies;
  - that they are self-only;
  - that they answer only while pending and unexpired;
  - the edge statuses: 404 settled, expired, or unknown; 410 when the inviter's PII was removed; 403 for another identity; 405 for writes.
- Modify: `ARCHITECTURE.md:904-907`. The identity nest serves the invitee the two names, only while the offer stands.
- Modify the stale join comments:
  - `tests/api-invitations-fence.test.ts:186-187`;
  - `tests/adapters-invitations.test.ts:176-182` and `:234-238`.

  Each now says that no invitation read joins a name.

- [ ] Check: `grep -n "The invitee's read of who invites them" TODO.md` prints nothing, and `grep -n "invited_by_name\|organization_name join" tests/*.test.ts` prints only assertions, no comment.
- [ ] Commit `Describe the invitee's read of its inviter`, then run `./bin/test validate --syntax`.

---

## End state

The branch squashes, locally, to four commits on master:

1. `Design the invitee's read of who invites them`: the spec.
2. `Plan the invitee's read of who invites them`: this file, committed by the coordinator before Task 1.
3. `Name the rule that an invitation has expired`: Task 1, kept on its own (master's call).
4. `Serve the invitee the names of who invites them`: Tasks 2-10, squashed with `git reset --soft` onto the commit whose subject is `Name the rule that an invitation has expired` (find it with `git log --format=%H -1 --grep='^Name the rule that an invitation has expired$'`), then one `git commit`.

Then:
- [ ] Run `./bin/test validate` (Layer 1). Expected green. Amend commit 4 to fix anything it finds.
- [ ] Run `./bin/test validate browser` (Layer 2). Expected green.
- [ ] Optional: `./bin/measure --check` for the invitations page budget (`measurements/budgets.json:47`) after the extra hop. Re-record only if the operator asks.

Stop there. The branch `invitee-read-of-inviter` rests squashed and Layer-1-green. The operator initiates the merge.
