# Assigned workbox pool

Branch and worktree `assigned-workbox-pool`. TODO.md,
`## Critical product path`, "Assigned workbox pool".

## Intent

A flow's step names the people who do it. Today the
Workbox ignores that: "Work Orders available to me" is
the organization's whole pool, every unclaimed active
work order at any step, and the server lets any member
claim any of it (`postWorkOrderClaimOp`,
`api/routes.ts:1890`, refuses only another member's live
claim). The page already knows the rule and uses it for
one thing only, where the box goes after a transition
(`stepIsMine`, `web-app/app/workbox-next.ts:14`).

This unit makes the step's list route the work: I see,
and may claim, work at a step that lists me. It is the
precondition of "Headless AI worker", whose AI seat's
workbox is the work at steps that list that seat.

## The operator's decisions

Made in the brainstorm, 2026-12-11 and 2026-12-12.

1. **Routing, not a wall.** The rule filters Available
   and refuses the claim. It does not stop an unlisted
   member from moving work through the API, nor from
   editing a flow's lists. "A move needs the mover's live
   claim" becomes the next TODO.md entry (see TODO.md
   below).
2. **Work started by someone the first step does not
   list is born unclaimed.** It goes straight to the
   listed people's Available. Creating keeps its claim
   only for a claimant of the first step.
3. **Organization admins stand in for stranded work.**
   Where no current person is listed at the step, the
   organization's admins see the work in Available and
   may claim it. Where a current person is listed, an
   admin gets nothing extra.
4. **One shared rule, judged on both sides** (Approach
   1 below).

Decision 3 said "no current member"; this document
narrows it to "no current member named in `memberIds`",
the step's people (see The rule), a call made after the
builder check, for the operator to confirm.

## The rule

Who may claim a work order at its current step. Inputs:
the work order's flow graph and current node id, the
organization's current members, the caller's identity
id, and whether the caller holds the `admin` role in
this organization.

- **Current members** are the identity ids of the
  organization's `accepted` memberships, of every kind.
  An AI seat is current while its membership is
  accepted (`ARCHITECTURE.md:891-892`; no route retires
  an `ai-agents` document).
- **Listed** at a step: people in its `memberIds`, AI
  seats in its `agentIds` (`agentIds` is optional on
  `GraphNode`, `shared/types.ts:1039-1041`; absent means
  none). `memberIds` may never name an AI
  (`assertFlowGraphWriteLaw`, `api/validators.ts:201`),
  so a rule on `memberIds` alone would refuse every AI
  seat.

The judgment:

1. At an `isArchive` step no one may claim.
2. Otherwise a current caller named in the step's
   `memberIds` or `agentIds` may claim.
3. An organization admin may also claim where the
   step's `memberIds` name no current member: they name
   nobody, or only people who have left, or the graph no
   longer holds the node (an unplaced head). A current
   AI seat in `agentIds` does not keep admins out.

The rule reads slots, not kinds: the work order's own
graph is checked for shape only
(`api/validators.ts:1447-1466`), so the flow write law
that keeps AIs out of `memberIds` does not run on it.
For every graph a flow write can produce, `memberIds`
are the step's people.

Why rule 3 counts `memberIds` only: until "Headless AI
worker" ships nothing claims as an AI seat, so a step
whose people have all left but which lists an AI seat
would otherwise strand its work. The seed has that
shape: Inbound Triage lists Lisa and the AI seat Claude
(`api/mock-data/lead-to-close-flow.ts:92`). It is also
the rule the page's readiness check already states: a
working step needs a person (`validateFlowForCreation`,
`web-app/app/flow-publish.ts:20`, counts `memberIds`
only).

Every judgment reads the current members; none skips
the read for a listed caller, since a removed member's
access token outlives the removal by up to fifteen
minutes (AGENTS.md, Tenancy).

The graph the rule reads is the work order's own copy,
which the creator wrote and which any member may
replace through the document PUT (`fieldsVersion`,
`api/routes.ts:2431`). So the 403 routes; it does not
wall (Commandment II, and decision 1).

One pure function in `shared/` states this. The server
enforces it; the page uses it to predict.

A lapsed claim is no claim, as today: work under a
lapsed claim at a step where I may claim is available
to me.

## Server

**Claim** (`PUT …/work-orders/:id/claim`,
`postWorkOrderClaimOp`). A caller the rule refuses
answers **403** `work order is not assigned to you`,
and nothing lands. The answers, in order:

| Order | Answer | When |
|---|---|---|
| 1 | 400 | a malformed body (`validateWorkOrderClaimBody`, before any read, as today) |
| 2 | 404 | no work order of that id here |
| 3 | 428 | no If-Match |
| 4 | **403** | the rule refuses the caller (new) |
| 5 | 412 | a tag naming no document the claim derives from, or a stale tag |
| 6 | 409 | another member's live claim |

The 403 comes before both 412s because RFC 9110 §13.2.1
has a server ignore preconditions when the request
without them would not succeed (AGENTS.md, "Follow the
RFCs"). The Resend is the precedent, its 428 before its
refusals and its refusals before its stale-tag 412
(`API.md:609-613`).

Where it lives: `workOrderOperation`
(`api/routes.ts:1830`) gains one step, judged on the
head it read (`:1843`), after its 428 (`:1849-1855`) and
before its 412 for a tag naming no document
(`:1856-1862`). It cannot live in `next`, which runs
only when the latch names the head (`:1871-1872`). The
claim passes the rule; release (`:1946`) and binding
(`:2363`) pass a step that refuses no one, so they are
unchanged. The comment above `workOrderOperation`
(about lines 1821-1829), which says a stale tag asks "no
rule of this head", is rewritten to name the one rule
that now is asked. The 409 keeps its place after 412;
that it, and the binding's rebind 409 and instance 404,
should precede 412 under §13.2.1 is a TODO.md entry,
not this unit's change.

A holder whose claim survived a move onto a step where
they may not claim, resending that claim, is refused
403 like anyone else the rule refuses.

**Create** (`POST …/work-orders/`,
`postWorkOrderCreationOp`, `api/routes.ts:1722`). The
body carries two births or three. Two, start and
post-start, create the work order unclaimed. A third is
the creator's claim; its state must be `'claimed'`
(400 otherwise: today only the count is checked,
`api/validators.ts:3524-3538`). The rule judges the
creator at the node the second birth names (`states[1]`)
in the body's `flow_graph`; refused, the create answers
**403** and stores nothing. The 403 comes after the
body's 400s and the record type's 404, and before what
the statement answers (409 for a resent create, 410 for
a retired instance name). `createdVersion`
(`api/work-order-version.ts:120`) takes the claim as
optional.

The create op takes the caller's roles, as the claim op
does; its dispatch (`api/routes.ts:4717-4720`) passes
them. Neither the births nor the body's graph is checked
against the flow, as today.

**Current members** come from one read of the
organization's accepted memberships, outside the
statement. `assertLiveFlowGraphWriteLaw`
(`api/routes.ts:1354-1389`) already reads them; the
builder decides whether the two share a reader. A
membership changing between that read and the statement
needs no lock: de-membership already bites only at the
next mint, refresh, or access-token lapse (AGENTS.md,
Tenancy).

**Unchanged:** release (any member may release any
live claim, pinned as "today's open-release posture",
`tests/api-work-order-release.test.ts:235`; it is the
rescue for a departed holder's claim), transition,
binding, the document PUT, the instance PATCH, and every
read. GETs and the work-orders QUERY still serve every
work order to every member; the Records page and the
step-time reads need them. A service membership cannot
hold `admin` (`api/invitations-domain.ts:1777`), so no
service stands in.

## Page

**Lists.** `partitionInboxItems`
(`web-app/app/presenters/workbox-inbox.ts:521`) puts an
unclaimed, non-archive work order in Available only
when the rule says I may claim it. "Claimed by me" and
"Archived by me" do not change: work I hold stays in my
claimed list until I move it, release it, or the claim
lapses, whatever its step lists. Pills, search answers,
the next-work choice, and the row opened after a
transition all derive from the partition and follow it.

An unplaced head in an organization admin's Available
stays the static row it is today: the page cannot open
it (`web-app/app/workbox-next.ts:39-41`, `:51`), so an
admin claims it through the API alone.

**Reads.** The lists read the accepted memberships
beside the work orders. The box's `getMemberMap`
(`client/members-union.ts:142`) already reads them,
with PII fills the lists do not need; the builder
decides whether the two share a read. The page's roles
are `projectClaimRolesForOrganization(ctx.identity.roles,
activeOrganization(ctx))`, as
`web-app/records/record-panel.ts:173-179` reads them.

**Freshness.** A membership write rings its
organization (`ARCHITECTURE.md:1365-1367`), and a ring
sends on every subscription channel
(`client/channels.ts:46-64`), so the page's
`subscribeWorkOrderChanges` (`web-app/workbox/index.ts:211`)
already hears a member leaving, in any tab. What
changes is that `refreshInboxLists` re-reads the
memberships with the work orders. A token refresh rings
nothing, so after a demotion the page keeps the old
roles until the next ring; the server judges by the
same token, so the two agree.

**Next work.** `stepIsMine` becomes the shared rule.
The comment at `web-app/app/workbox-next.ts:6-9`, which
says the lists show the whole pool, goes.
`nextWorkOrder`'s exclusion of the work order just sent
on stays: a lists read already in flight can paint the
sent-on row (`web-app/workbox/index.ts:171-176`,
`:603-614`).

**The box.** The claim place
(`#buildClaimPlace`, `web-app/app/presenters/workbox-detail.ts`)
gains one case. An unclaimed work order I may not claim
shows a muted "Not assigned to you" where Claim would
be. It names no one: a member may read a colleague only
as "Member without PII". The work order stays readable,
and its transition buttons stay disabled, as for any
work order I do not hold.

```
Lead to Close                        Data Capture
Not assigned to you          (in place of "Claim")
Amount   12,000              (read-only, as today)
[Send to Review]             (disabled, as today)
```

**A refused claim.** A 403 toasts "This work order is
not assigned to you" and re-reads the lists, through
the box's existing `claimRefused` path
(`web-app/workbox/index.ts`). The 409 toast is
unchanged.

**Create.** The page sends the claim birth only when
the rule says I may claim the post-start step
(`client/work-orders-mutations.ts:165-178` sends three
today). Either way the box opens the new work order, as
today; unclaimed, it shows "Not assigned to you". A 403
from a page whose memberships went stale toasts the
same reason.

Nothing marks a work order as stranded: an admin simply
sees it in Available.

## Seed

The seed creates through the live POST. The rehearsal
calls the op (`api/mock-data.ts:1107-1117`) with the
creator (`trace[0].member_id`) and, now, the creator's
seeded roles. The stored request
(`api/mock-data/seed-message-pairs.ts:1663-1672`) names
the requester and carries the body; its roles come from
the seeded memberships at mint (`:1490`). Both take the
birth choice from `workOrderCreateSeedBody`
(`seed-message-pairs.ts:892-911`), which sends the claim
birth only when the shared rule, asked with the seeded
memberships and roles, admits the creator at the
post-start step; so the seed body and the op it lands
through judge alike. The builder confirms the rehearsal
lands memberships before the creates (the ordering
comment at `seed-message-pairs.ts:1285-1290` says so).
Any seeded claim through the claim op satisfies the
rule.

Births are events inside one version, so
`EXPECTED_MESSAGE_PAIR_COUNT` (2565,
`tests/mock-data-pairs.test.ts:176`) does not move.

In the seed as measured during the brainstorm (145 work
orders, 14 not archived, every live one under a lapsed
birth claim), Tony's Available falls from 14 to 4, and
one work order (at Decision, which lists nobody) moves
to the organization admins alone. These counts come
from the planner's in-memory seed run and are for
orientation, not pins.

## Goals

- The shared rule, and the server enforcing it at claim
  and at create.
- Available follows the rule; the box shows "Not
  assigned to you".
- An AI seat named in `agentIds` is a claimant like a
  person named in `memberIds`.
- Stranded work reaches the organization admins.

## Non-goals

- Gating transition, release, binding, the document
  PUT, or flow-list edits (decision 1).
- Reassigning live work, or editing a live work
  order's step lists from a page.
- A server-side readiness check for a flow whose step
  lists nobody.
- A filtered "work I may claim" read (Approach 2); the
  AI worker may add it on top of this.
- A label marking work as stranded.
- Opening an unplaced head in the box.

## Anti-goals

- A refusal or a row that names who a step lists.
- Hiding any work order from a read: this is routing.
- An admin override where a current person is listed:
  the TODO's oracle has Tony, an organization admin,
  refused at a step that lists only Sarah.
- The page and the server judging by two rules.

## Approaches

1. **One shared rule, judged on both sides (chosen).**
   A pure function in `shared/` that the claim op, the
   create op, the seed, the partition, the box, the
   create's birth choice, and next-work all ask. The
   server judges; the page predicts, and when the two
   briefly disagree (a membership changed under an open
   page) the server refuses and the page says why.
   Costs the page one more read.
2. **A filtered "work I may claim" read on the
   collection.** Least data for the AI worker, but the
   server needs the same rule anyway, and the page
   still needs its whole read for claimed and archived
   work, step times, and search. Can be added on top of
   1 when the AI worker needs it.
3. **The server marks each work order "you may claim
   this".** The page holds no rule. But the mark varies
   by caller and by the roster, not by the work order's
   version: a member leaving would change it with no
   new head, so the work order's ETag would name a
   representation that had changed.

## Verification

Layer 1. The new behaviour's pins (1, 3, 4, 5, the 403
half of 6, 7's refusals, 8) are red before their
change; 2, 9, and the 428 half of 6 guard what already
holds.

1. Tony, an organization admin, is refused 403 claiming
   work at a step that lists only Sarah; nothing lands;
   the row is in Sarah's Available and not in Tony's.
   (The TODO's oracle.)
2. A listed member claims, 200.
3. The rule admits an AI seat named in `agentIds`, and
   refuses an id named nowhere.
4. At a step that lists only a removed person, at one
   that lists nobody, and at one that lists a removed
   person and a current AI seat: an organization admin
   claims, 200, and sees the row; a member who is not
   an admin is refused 403 and does not see it; in the
   third, the AI seat may claim too.
5. At an `isArchive` step every claim is 403, an
   admin's included.
6. Order: a refused claim with a stale tag answers 403;
   with no If-Match, 428.
7. Create: an unlisted creator sending three births is
   403 and stores nothing; sending two, 201, unclaimed,
   in a listed member's Available; a listed creator
   sending three is claimed, as today; a third state
   other than `'claimed'` is 400.
8. The box: an unclaimed work order I may not claim
   shows "Not assigned to you" and no Claim button.
9. Work under a lapsed claim at a step where I may
   claim is in my Available.

Layer 1 tests that pin today's create or pool change
their subject to a creator or claimant the rule admits,
not their assertion:

- `tests/work-order-fixtures.ts:35-63`
  (`seedCreatedWorkOrder`, three births, 201, used by
  28 files), and the graphs with `nodes: []`
  (`tests/api-work-order-claim.test.ts:96-103` among
  them) or built on `tests/fixtures/create-archive-graph.ts`,
  where every head is unplaced and only an organization
  admin may claim.
- `tests/mock-data-pairs.test.ts:1239-1275`, which
  expects `['claim_expired', 'claimed']` claiming a
  seeded work order, if that work order's birth claim
  drops.

One covenant changes on purpose, not by weakening:
`tests/work-order-history-oracle.test.ts:99-116` pins
that every seeded history holds exactly one claimed
birth. It becomes: one claimed birth, at the second
event, exactly where the rule admits the creator at the
post-start step, and none elsewhere.
`tests/fixtures/work-order-histories.json` is re-pinned
where a birth claim drops.

Layer 2: the browser files that claim at a step their
member may not claim change their subject, not their
assertion: `workbox-transition` (Tony claims at
Review), `workbox-pills`, `workbox-search`,
`workbox-box`, and `flow-stats` (Sarah claims at Data
Capture).

One more covenant changes on purpose: four waits in
`tests/browser/workbox-transition.test.ts` (`:290`,
`:394`, `:454`, `:593`) send a row on to a step that is
not mine, so the box moves on, and then wait for that
row in my Available. Under this design such a row is
never in my Available, whoever the subject is, so no
subject move can keep them; they wait instead for what
the new truth says, the row leaving my lists.

## Documents this unit changes

- ARCHITECTURE.md, the workbox visibility paragraph
  (about lines 1303-1310): the pool is assigned.
- API.md, "Work-order operations" (about line 724) and
  the create: the 403, its place in each order, and two
  or three births.
- The API documentation: the claim's and the create's
  403 (`web-app/app/api-documentation-answers.ts`); the
  story's claim sample, where Sarah claims at Data
  Capture (`web-app/app/api-documentation-story.ts`,
  about line 1360), and its create sample, a seeded
  three-birth body posted as Sarah (`:2332-2341`), each
  take a subject the rule admits.
- TEST-PLAN.md: WB20 ("any node" becomes "where I may
  claim"), WB22 (the partition's new inputs), WB11,
  WB18, WB24, WB28, WB30 where their subjects claim
  where they may not, and FS9's cross-check of the
  stats card's count against the Workbox, which no
  longer shows every work order.
- TODO.md: see below.

## TODO.md

By the close protocol: the "Assigned workbox pool"
bullet goes; the coverage bullet "Available listing a
work order whatever its node's members" (about line
3854) goes with WB20's change; `## Sequencing` drops
"Assigned workbox pool → Headless AI worker"; "Headless
AI worker" drops it from what it consumes, and gains a
line: revisit rule 3's `memberIds`-only count together
with readiness's `memberIds`-only count, since a step
whose only claimant is an AI seat would otherwise be
shared with every organization admin; "Processes"
says that reads stay all-see-all while the pool is
assigned. New entries:

- **A move needs the mover's live claim.** The server
  moves a work order without asking whether the caller
  holds a claim (`postWorkOrderTransitionOp`,
  `api/routes.ts:2194`), and a kept claim survives a
  move onto a step where its holder may not claim
  (`transitionedVersion`, `api/work-order-version.ts`).
  The graph the rule reads is the work order's own,
  which any member may replace through the document
  PUT; the entry decides whether that stays. Oracle: a
  member with no live claim is refused a transition; a
  claim does not outlive a move onto a step where its
  holder may not claim. Rank proposed `2 · II · C1`.
- **A work-order operation's refusals precede its
  412.** Under RFC 9110 §13.2.1 a refusal the request
  would meet without its preconditions answers whatever
  its tag: the claim's 409 for another member's live
  hold, and the binding's rebind 409 and instance 404
  (`api/routes.ts:2347-2375`). Today a stale tag
  answers 412 first. Rank proposed `2 · IV · C1`.

## Left to the builder

- Names: the rule's function and module, and the
  reader of current members.
- The 403 message's exact words, and the toast's.
- Whether the flow write law and the rule share one
  reader of accepted memberships, and whether the lists
  and the box share one read of them.
- How `workOrderOperation` takes its new step.
- Commit order, within: a red Layer 1 pin before each
  change of behaviour; the shared rule first; the
  server before the page.

## Size

A spec-sized unit: about ten commits. The TODO entry's
`C1` becomes `C2`.
