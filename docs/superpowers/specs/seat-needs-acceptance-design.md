# A seat needs its identity's acceptance

- Date: 2026-12-12
- Status: approved by the operator, 2026-12-13, with its condition: **the
  deploy that ships it wipes and reseeds** ("Seats already stored").
- Worktree: `.worktrees/seat-needs-acceptance`, branch
  `seat-needs-acceptance`, base `master` at `9644760db`
- Item: TODO.md, "An organization admin seats an identity without its consent"
- Ships: two rows out of the membership table; 404 for a PUT on a membership
  never written. The member-kind work follows this unit.

## Problem

An organization admin can seat a person who never agreed. The seat makes the
person a co-member, so the identity fence (`api/api.ts:798-826`) admits that
organization admin to the person's PII and credentials. PII is global, so
erasing it reaches every organization.

Both routes were run on the mock seed, memory adapter. Wayne's organization
admin acts on Sarah Chen, a person of Stark only.

| Direct seat: needs her identity id | Answer |
|---|---|
| GET her PII | 403 |
| PUT `accepted`, `If-None-Match: *` | 201 |
| GET her PII, phone included; DELETE it | 200; 204 |

| Invite, then revoke: needs only her email address | Answer |
|---|---|
| POST an invitation to her address | 201, with her identity id |
| PUT `revoked`; PUT `accepted` | 200; 200 |
| GET her PII; GET her credentials; DELETE her PII | 200; 200; 204 |

An invitation hands the organization admin the identity id of anyone whose
address they know, an account at another organization included: the id is half
of the membership's name. That stays true, but the id then opens nothing.

The first route also seats organization A's service in B, whose organization
admin may then write its registration: the TODO's takeover.

## Decisions

1. No organization admin seats an identity that has not accepted. **The
   operator's.**
2. Organization admins still create AI and service members through
   `POST organizations/:id/memberships/`, and still reinstate a member they
   removed. **The operator's.**
3. The rows `none` → `accepted` and `revoked` → `accepted` go
   (`api/memberships.ts:166-169`). *Our call.* No product client sends either.
4. A PUT on a membership never written is 404 on both nests, whatever state
   it asks for. *Our call.*
5. The actor rule runs before the latch and that 404, so a co-member's stale
   PUT on a colleague's existing invitation also goes from 412 to 403. *Our
   call.*

## The rule

The organization nest's item PUT, sent by an organization admin. Each answer
was run: before on the branch, after on a scratch copy.

| From | Requested | Before | After |
|---|---|---|---|
| never written, neither precondition | any | 428 | 428 |
| never written, `If-Match` | any | 412 | 404 |
| never written, `If-None-Match: *` | `accepted` | 201 | 404 |
| never written, `If-None-Match: *` | any other | 409 | 404 |
| `revoked` | `accepted` | 200 | 409 |
| `removed` | `accepted`, with a type | 200 | 200 |
| `pending` to `revoked`; `accepted` to `removed` or retyped | | 200 | 200 |
| any other pair | | 409 | 409 |

Over a written membership a stale `If-Match`, or `If-None-Match: *`, stays
412. Removing the last organization admin, and a service as organization
admin, stay 409. By identity, for `accepted` under `If-None-Match: *`:

| Never written, naming | Before | After |
|---|---|---|
| a person, or a service as `member` | 201 | 404 |
| a service as `admin`, or the system identity | 409 | 404 |
| an unknown identity | 404 | 404 |

**404, not 409.** With the rows gone, no PUT creates a membership. AGENTS.md
"Follow the RFCs": "where no PUT creates … a conditional PUT on an absent one
answers 404, its preconditions ignored". Work orders and the organization
document answer so today (API.md:282-284), as do the AI and service documents
(API.md:685-689), and the route stays `required`, as theirs are.

**All alike.** The other four states get the same 404. So does the invitee's
nest, where `If-Match` on a name never written is 412 today, already against
the rule: no PUT ever created there.

**Order.** The gate's 428 and its name checks (403, 404) stay first. Then the
actor rule, the head, the 404, the latch, the table. Today the latch precedes
the actor rule (`api/invitations-domain.ts:1679`, `:1702`). A 404 placed
there would tell a co-member, by 404 against 412, whether a colleague holds
an invitation elsewhere; behind the actor rule both are 403.

**Identity oracle.** The 404 names the membership and reads no identity, so
201, 409, and 404 no longer tell identities apart. Two 409s still say an id
exists, from `POST organizations/:id/memberships/` and `POST identities/`.
Each needs the id first, and ids are not guessable.

## Code that goes, and code that stays

In `api/invitations-domain.ts`. These go:
- the unknown-identity 404 (`:1772-1776`);
- the genesis condition, kind `never-written` (`:1783-1785`);
- the absent-organization branch (`:1684-1689`), `organizationExists`
  (`:446-453`), its `ORGANIZATIONS_PATH` import (`:68`), and the null-head
  arms of the latch helpers (`:300-327`);
- what asks whether the head is null once it cannot be: `{ id: name }`
  (`:1693-1695`), the `from === null` ternary and its `'none'` (`:1709-1717`),
  `from !== null` in the expiry check (`:1725`), the throw under `unchanged`,
  and the `if` around `refuseLastAdmin`.

Three comments there become false: "answers 412 before any actor rule"
(`:1677-1678`), and the genesis wording above `SYSTEM_SEAT_REFUSAL` and above
the identity read.

These stay, because something still reaches them:
- `SYSTEM_SEAT_REFUSAL` (`:1756-1761`): a stored `removed` system seat, pinned
  at `tests/api-organization-memberships.test.ts:669`;
- `SERVICE_ADMIN_REFUSAL` (`:1777-1779`): retype and reinstatement;
- `never-written` in `staleCondition` (`:317`): a `*` create over a head;
- the `none` → `pending` row: the address invitation;
- `writeSuppliedMembership` (`:1819`): the seed and the tests' `seedSeat`
  supply their own pair, below the table.

## Every other route

- **Address invitation, Resend.** Only the invitee moves `pending` on to
  `accepted`.
- **Memberships statement with an existing identity id.** 409, nothing stored.
- **Reinstatement.** Needs `removed`; a new invitation ends that power.
- **`POST identities/`.** Makes a person with no seat, whose PII is 403. TODO
  "A person identity is created only by its person" owns the orphan, and "No
  route removes the PII of an invitee who never signed in" the invitee's PII.

## Seats already stored

A seat stored under the old rule keeps its head, `accepted` or `removed`. A
`removed` one stays reinstatable, for good where it is a service, which has no
address to invite. Its body does not tell it apart. Its history does: a
person's `accepted` version follows no `pending`, and a service's seat has no
`ai-agents/` or `services/` document there. Nothing in the product reads that.
Any remedy would fall to the organization admin who made the seat.

So the deploy that ships this wipes and reseeds, with a new signing key
(AGENTS.md "Operator seed and wipe"). **This is a condition on the operator's
approval.** The mock seed holds no such seat; we did not read the live
database.

## Approaches

- **No one: the operator's pick.** One rule; no page loses anything.
- **People only.** Closes the service takeover; both routes above stay open.
- **As today.** Any organization admin can erase anyone whose address they
  know, and TEST-PLAN.md would say so.

## Verification

Red first, in the memory suite:
- `tests/memberships.test.ts`: a seat is restored only from `removed`.
- `tests/api-memberships.test.ts`: the never-written rows and the identity
  table above; `revoked` → `accepted` is 409. None stores a pair.
- `tests/api-identity-fence.test.ts`: both routes end to end, the second from
  an address held at another organization. PII GET and DELETE stay 403. B's
  organization admin cannot write the registration of A's service.
- `tests/identity-invitation-absent-organization.test.ts`: a co-member's PUT
  on a colleague's nest is 403, with an invitation there or without.

Sixteen tests in the memory suite broke on the scratch copy. The Postgres and
browser suites were read, not run, and hold no direct seat over the wire.
- New truth: `tests/memberships.test.ts:329` (and `ALLOWED`, `:371-372`);
  `tests/api-memberships.test.ts:303`, `:624`, `:664`, `:742`;
  `tests/api-organization-memberships.test.ts:591`, `:639`;
  `tests/identity-invitation-absent-organization.test.ts:85`, `:95`.
- Setup only, so `seedSeat`: `tests/api-memberships.test.ts:1079`, `:1389`;
  `tests/adapters-members.test.ts:816`; `api-invitation-document.test.ts:218`.
- The role is the subject, so the PUT revokes a pending invitation, 200:
  `tests/api-authz-gate.test.ts:69`, and both halves of the contrast in
  `tests/api-authz-per-organization.test.ts`, the 403 above `:110` and the one
  at `:110`, which must send the same request.
- Replay: `tests/api-documentation-answers.test.ts:361`. The profile's create
  stays proven: its setup DELETEs the story's own profile, then PUTs it with
  `If-None-Match: *`, 201 (run: the file passes). `UNVARIED_CREATES` must not
  grow. `DIRECT_SEAT_*`, `directSeatOf` and `directSeatBody*` go.

Documents:
- `web-app/app/api-documentation-answers.ts`: add the route to
  `PUT_NEVER_CREATES` (`:270`); drop its 201 (`:384`), 404 (`:656-663`), and
  exception (`:737`). The comments above `mayCreate` (`:420-425`) and
  `notFoundOf` (`:626`), and inside `unknownIdIsNotFound`, become false. The
  identity nest's stated 404, "The membership names another identity than the
  path's", goes: no route reaches it once the exception does. Only
  `rooms.ts` regenerates; no story or sample changes.
- API.md `:769-773`, `:790-797`, and the 404 rung. ARCHITECTURE.md
  `## Identity and memberships`: what seats an identity. AGENTS.md "Follow
  the RFCs": name the membership. TEST-PLAN.md: no case states a direct seat;
  V10's 412 is over a written head and stands.
- TODO.md: the entry closes whole. "Tests: no client-verb pin that a second
  `postAIMemberCreation`…" drops its direct seat.

## Non-goals

Colleagues' names to a plain member; the member-kind read; the unseated
program PUT; PII on a service identity, a rule of kind and not of consent.

## Collision

`invitee-read-of-inviter` has a design and a plan (`7f893a075`), and no code.
It will edit `putMembership`'s expiry check (`:1728`), API.md `:751-753`,
ARCHITECTURE.md `:904-907`, and `rooms.ts`. The second to land regenerates.
