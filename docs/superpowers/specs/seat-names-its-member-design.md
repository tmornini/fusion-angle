# The seat read names its member

- Date: 2026-12-12
- Status: approved by the operator, 2026-12-13, with P1 and P2
- Worktree: `.worktrees/seat-names-its-member`, branch
  `seat-names-its-member`, base `master` at `9644760db`
- Lands: third, after `seat-needs-acceptance` and `member-detail-cleanup`,
  both assumed landed; lines cite the base. **It deploys only after the wipe
  and reseed that the first one requires.**
- Item: TODO.md "Unify the three member kinds" and "Roster map mints
  `{ deleted: true }` before the PII fill"
- Ships: one membership read that says who sits in a seat; addresses for
  organization admins alone; real names on every page; named programs on the
  identities pages. No storage moves and no route changes.

## Problem

All but the fifth were run on the mock seed, memory adapter. Sarah Chen is a
plain member of Stark; Tony Stark is its organization admin.

1. **Real names are served and not shown.** Sarah's memberships GET answers
   all six names. The client drops them, reads each person's `/pii`, gets 403,
   and shows five "Member without PII" (`client/members-union.ts:84`).
2. **Addresses are served too widely.** The same GET answers Sarah every
   `invitee_email`, a removed person's included, and her search for
   `lisa@acmecorp.com` finds Lisa Wang.
3. **Many reads for one answer.** A seat says only `person` or `service`, so a
   page also reads `ai-agents/`, `services/` and one `/pii` per person. The
   API repeats the join (`api/member-names.ts:25`,
   `api/membership-search.ts:60`), and the detail page tries three kinds in
   turn by 404 (`web-app/members/detail.ts:208-241`).
4. **A person's detail page fails for a plain member**, their own included:
   the profile's 403 goes through (`client/members.ts:201-222`).
5. **Programs have no name** on the identities pages: `getServiceFacet` is a
   stub (`client/identities.ts:155`).

## Decisions

The operator's:
1. The seat read says who sits in it. No `programs/` or `members/` collection
   and no table of kinds. The goal is now "one read names a member's kind and
   name"; a fourth kind still touches about 17 files.
2. A plain member sees colleagues' names only. `invitee_email` goes to an
   organization admin alone, so a plain member cannot find someone by email.

Ours:
3. `kind` is `human`, `ai` or `service`, derived and never stored. It replaces
   `identity_kind` on the organization nest. The identity document keeps
   `person` or `service`: how it signs in, which security checks read.
4. One judgement of the caller, not two. `profileJoinFor(roles)`
   (`api/invitations-domain.ts:527`) becomes `seatJoinFor(roles)`: `'whole'`
   for the `admin` role, else `'names'`. It decides profile and address.
5. **The caller's own seat follows the same rule**, as their own profile does
   today. They read their own address at `/pii`.
6. **`FormerMember` stays, out of scope.** Nothing forces it: the read now
   gives a removed seat's kind and name, and the page ignores both, as it
   ignores the name today.
7. The identities pages' facet is **in**: this read answers it.

The operator's, on our recommendation. Each has commits of its own, so
either can be dropped whole:
- **P1. A removed person's address is withheld from everyone.** *The
  operator's.* Their `/pii` already answers that organization admin 403, so
  the seat must not be a second door (Security, Uniformity). An invitation
  keeps its address: the organization admin typed it. The name stays on a
  removed seat, where search finds former members by it. An organization
  admin's search by address over the removed view ends. No page loses
  anything: the former row shows no address. *To flip:* drop commit 4, and the
  removed row below reads as the accepted one.
- **P2. A person's detail page opens for a plain member.** *The operator's.*
  This goes beyond the ruling, which was about names in pages that already
  open, and it repairs an older fault (Problem 4). A real
  name should not link to a failure. *To flip:* drop commits 6, 9 and 10; the
  page fails for them as it does today. `MemberPii` then keeps two branches, 7
  removes the planted tombstone, and `getMemberPii` lets a 403 through: the 'a
  403 on PII is not erasure' pin becomes 'a 403 on PII is thrown', and G46's
  note says so.

## The body

Each read keeps the stored body and joins these keys. One join serves the
memberships GET and QUERY, the organization QUERY's people, the invitations
GET, and the organization nest's item GET.

| Seat | Every reader | Organization admin also |
|---|---|---|
| human; accepted | `kind`, `invitee_name` | `invitee_email`, `profile` |
| human; removed (P1) | `kind`, `invitee_name` | `profile` |
| human; pending | no read | `kind`, `invitee_email`, `latest_delivery` |
| human; declined or revoked | no read | `kind`, `invitee_email` |
| AI; accepted or removed | `kind`, `ai` | nothing more |
| service; accepted or removed | `kind`, `service` | nothing more |

- `ai`: `{ name, description, skill_focus, model }`. `service`: the first two.
- A key with nothing on record is left out, as now. An invitation still has no
  name: it would say the address already had an account.
- A program is never invited, so it has no other state. Its PII is never read.
- "No read": a plain member's invitations GET is 403, and that item is 404.

**Unchanged.** The identity nest, the invitee's own, serves the stored body
with no `kind`. So do `versions/` on both nests and every PUT and POST answer.

Search matches the served body, so a plain member's loses the address with no
second rule. `kind` is **not** a searched field, where `identity_kind` was.
With typo tolerance "human" sits within two edits of "Suman", "Truman" and
"Herman" (run), so each would find every person. Nobody can then search
"person" or "human"; the Members page has a chip for each kind.

`MembershipReadEntity` becomes the stored body and a union on `kind`.

## The read

One `readTransaction`, in this order. N is the seats, H the human ones.

| # | Read | Statements |
|---|---|---|
| 1 | the seats, `ai-agents/` and `services/`, as one batch | 1 |
| 2 | each seat's identity document | N |
| 3 | each human's PII history | H |
| 4 | each human's profile, for `'whole'` alone | H |
| 5 | delivery events, when a row is pending | 1 |

Read 1 is `getCollectionHeadPairsBatch` over `organizationMembershipsRead` and
`PROGRAM_FAMILIES`, as the flow write law does (`api/routes.ts:1360-1366`).
Seats and documents are one snapshot, so READ COMMITTED cannot split them. The
rest follow the seats, because a seat and its identity land in one commit.

Reads 3 and 4 go to people alone, so each identity's kind is decoded inside
the transaction. It is today, and it is sync compute between row ops. PII,
profiles, deliveries and program documents decode after, as now.

The item GET reads its seat, then the identity. A person then takes reads 3 to
5; a service identity takes two head reads, its id in each family. A document
lands with its seat and no route deletes one, so the later read finds it.

By count from the code, Stark's memberships GET (N 10, H 6) goes from 31
statements to 23 for an organization admin, and from 21 to 17 for a member.
`membershipSearchJoinsOf` goes; `memberNamesOf` reads the two seat views.

**What throws**, answering 500 with the identity in the log, as a seat with no
identity does today (`api/invitations-domain.ts:559-566`):
- a service identity with no document in either family. Only a direct seat
  made one, and `seat-needs-acceptance` ends those;
- the system identity's seat, were one stored: it is a service with no
  document. No route seats it, and its reinstatement stays 409;
- a service identity with a document in both. The statement never made one.

**This deploys only after `seat-needs-acceptance` and its wipe and reseed**
("Seats already stored" there). After that no product path makes such a seat.
Without it, one old seat would answer 500 for its organization's whole roster,
or for its removed view and every search by name.

## The client

`HumanMember` is built from its seat alone. It answers a name and an address,
each `{ present: true, … }` or `{ present: false }`, as a profile is.

```ts
type MemberPii =
    | { reads: 'open'; name; email; phone; bio; message }
    | { reads: 'absent' }     // 404 never written, 410 erased
    | { reads: 'withheld' };  // 403, not this caller's (P2)
```

- **On a roster** the name tells the two apart. No name means nothing is on
  record; a name alone means no address was served, and the row prints none.
- **"Member without PII"** now means only that no name is on record: erased,
  never written, or saved blank, which paints an empty row today. On a detail
  page the other erased facts read "—", as now.
- `HumanMemberDetail` carries `pii` beside the member, as `AIMemberDetail`
  carries `document`. Where it is `open`, the name and address come from it,
  so the page, the draft and the latch are one read. A blank name there
  becomes `{ present: false }` as the member is built. Else the seat names.
- The detail page reads the seat, switches on `kind`, and reads that kind's
  document, from which edits still come. The 404 ladder goes.
- **One verb answers every kind.** The flow designer calls `getHumanMembers`
  and `getAIMembers`, each of which would read the seats. It calls
  `getMembers` and splits the answer. `getAIMembers` and `getAIMemberMap` lose
  their last product caller, and go. `getHumanMembers` stays for the palette
  and the counts.
- **Rosters keep one order**, grant order: `at`, then identity. People have it
  today. AIs, services and the identity list move to it from the write order
  of their own documents; the designer sorts by name.
- `fillHumanMemberPii`, `buildAIAgentMap`, `buildServiceMembers` and the
  planted `{ deleted: true }` go.

**The withheld page (P2).** A 403 on the profile becomes a branch of its own,
`{ reads: 'withheld' }`, which carries no latch: `'creates'` would be false.
The page leaves out every field it may not read, and never prints "—" for one,
which would say "not on record".
- No profile: no title and department line under the name (the `<p>` in
  `human-member-detail.ts:189-212`; the `<h1>` stays), no Title or Department
  in the Personal Information card (`:335-385`), no Working Styles, no
  Strengths, no Edit, no Remove. Both actions are the organization admin's.
- No PII: no Email, Phone or Bio either, so a colleague's page is the name.
- Their own page has the name, email, phone and bio.
- An erased colleague's page is "Member without PII" and nothing else. An
  erased person's own page reads "—" for Email, Phone and Bio: that PII is
  absent, not withheld.

| Page | What a plain member sees now |
|---|---|
| Members | names; no address, on their own row either |
| A person's detail (P2) | the name; on their own, their contact facts |
| Workbox, ideas, projects, flow statistics, flow designer | names |
| Palette | no change, but an address finds no one |
| Dashboard, organization | no change: they only count people |

An organization admin sees what they see today, and programs named on the
identities pages. They still need `/pii` in two places, member detail and
identity detail: phone, bio, and the latch.

**Identities.** `getIdentityRoster` becomes the accepted memberships GET, the
very seats `identities/` answers (`api/routes.ts:3917-3943`). Badges stay
"Person" and "Service". `getServiceFacet` reads the seat's item, which the
fence guarantees (`api/api.ts:798-826`). `UNNAMED_SERVICE_NAME` goes.

## Requests, before and after

Before was run, and is the same for both callers; after is counted. The detail
row is after `member-detail-cleanup`, also counted: it runs as 4, 4, 6 today.

| Read | Before | After |
|---|---|---|
| Members page roster | 9 | 1 |
| Member map: workbox, ideas, projects, statistics | 10 | 2 |
| Flow designer's people and AIs | 9 | 1 |
| Palette's people | 7 | 1 |
| Dashboard counts | 9 | 3 |
| Identity roster (organization admin) | 7 | 1 |
| Detail: human, AI, service | 4, 3, 5 | 4, 2, 2 |

## Does every page still repaint?

Yes, by reading the code:
- **The ring names no kind.** The stream's ring sends on every client channel
  (`client/channels.ts:59-64`): an echo in this tab, and each other shown tab.
- **What rings.** A program's save rings its organization. A PII write rings
  the writer's organization, the person and the writer
  (`api/write-events.ts:15-34`). Neither depends on what a page reads.
- **This tab, at once.** Local sends keep their channels. The members page
  hears all three kinds; the palette hears humans and lists only them. One
  send is missing today: `deleteIdentityPii` notifies `identityChanges` alone
  (`client/identities.ts:165-174`), so the palette on that page keeps an
  erased name until the echo (`command-palette.ts:987-991`). It also calls
  `notifyHumanMemberChanges()`.
- **The tag.** A seat's `ETag` does not move when its person or program is
  renamed. No read relies on it: answers are `no-store`, and no client read
  sends `If-None-Match`. The profile join works this way today.
- **One gap stays.** Someone in two organizations who renames themself rings
  only the one they write from. TODO "The bell is imprecise" owns it.

## A tab open across the deploy

API and pages ship in one binary. An open tab's old script finds no
`identity_kind`, reads no seat as human, and loses its people, so a page that
names an author fails until a reload or the next page. No stored data is
harmed. A form open on a person may save, report a failed reload, and then
refuse a retry. *Our call:* do not serve both keys for a release. An outside
client that reads `identity_kind` breaks; we know of none.

## Approaches

- **The seat read names its member: the operator's pick.** One join serves the
  API's searches and every page. Cost: counting seats also reads the programs.
- **That, and one `programs/` collection.** Folds two routes for a kind nobody
  plans (Premature Generalization), and moves stored documents.
- **One `members/` collection.** A human's document would be empty, or copy
  the name out of PII, where erasure cannot reach it (Security).

## Non-goals

`FormerMember`; a reinstate control; a page where a person edits their own
contact facts; any change to storage, routes or write rules.

## Verification

A reviewer built the API half in scratch and ran most of the memory suite; the
client half has not been built. Red first, in the memory suite:
- `api-organization-memberships`: 'a seat read names its member, for each
  kind, caller and state' on every read; 'a removed program keeps its
  document'; 'a program seat with no document fails loudly', and with two.
- `api-memberships-query`, `api-organization-query`: 'a member cannot match an
  address; an organization admin can'; 'a name near a kind matches no one'.
- `api-memberships-query` (P1): 'no one matches a removed person's address'.
- `invitation-pii-read-transaction`: seats and programs are one batch, and no
  program's PII is read.
- `adapters-members-union`: 'getMembers is one request'; 'a member reads a
  colleague by name'.
- `adapters-members`: 'a 403 on PII is not erasure'.
- `adapters-identities`: 'erasing PII tells the human channel'.
- `adapters-identity-roster`: 'the roster names a program'.
- Presenters: a row with a name and no address. P2: a withheld page has no
  "—", and the caller's own has their email.

Layer 2: `workbox-box`, a refused claim names the holder to a plain member;
`two-jars`, Sarah's members page shows names.

Existing tests whose truth changes:
- `api-organization-memberships.test.ts:669` reads a removed system seat and
  expects 200, now 500: take its `ETag` below the gate.
- `adapters-members.test.ts:816`, a documentless service, goes; `:188`, the
  profile's 403, flips (P2).
- `invitation-surfaces.test.ts:449`, the removed seat's address (P1).
- `api-memberships-query.test.ts:239`, a member finds an email.
- The unnamed service in both identity presenter tests.

Key, type or constructor only:
- `api-organization-memberships.test.ts:551`, `:591`;
  `invitation-pii-read-transaction.test.ts:300`, `:449`;
  `adapters-members.test.ts:620`, `:755`, `:775`;
  `adapters-members-union.test.ts:332`; `adapters-identities.test.ts:68`;
  `api-memberships-query.test.ts:453`; `api-memberships.test.ts:406`, `:1487`,
  `:1538`; `invitation-surfaces.test.ts:656`.
- Every `{ deleted: true }` in `presenter-identity-list`,
  `presenter-identity-detail` and `members-detail-reduce`.
- `http-fixtures.ts:425`, through which `head-reads-collections`,
  `api-memberships` and `drift-roster` read; `member-fixtures.ts`.
- `adapters-shared`, `api-invitation-address`, `command-palette-search`,
  `invitation-surfaces`, `presenter-member-detail`; the `getAIMembers` cases
  in `adapters-ai-members`, `adapters-system-identity` and
  `member-list-scope`.

TEST-PLAN.md: WB18, "Claimed by Tony Stark" for Sarah (`:5692`); the Members
role note (`:6145-6160`); G13, email (`:6226`); G43, named programs (`:6265`,
`:6291`); G46's note on how 403 maps (`:7229`). P2 adds a case beside V9: a
plain member opens a colleague. The gate is `./bin/test validate browser`.

## Docs and TODO

- API.md `:376`, `:387`, `:757-785`; ARCHITECTURE.md `:863-870`; the comments
  over `MembershipReadEntity` and `MemberPii`. Four samples regenerate.
- API.md says that `kind` on a seat (`human`, `ai`, `service`) and `kind` on
  an identity (`person`, `service`) are two vocabularies: who sits there, and
  how it signs in. An AI's seat is `ai` and its identity is `service`.
- API.md and ARCHITECTURE.md say that a removed seat gives no address (P1).
- Delete "Unify the three member kinds", its `## Sequencing` line, and "Roster
  map mints…". The first's fourth-kind and migration clauses are dropped.
- "Gate the PII PUT on a live identity document": also refuse a service
  identity, 201 today. This unit stops showing such PII.
- "Offer the organization's Edit only…": add Edit and Remove on a program's
  page, which a plain member sees and the API refuses.

New entries, each fault proven in scratch:
- A removed AI's or service's document is still editable, 200; a removed
  person's profile answers 409. `Rank: 2 · III · C1`
- A flow node's `memberIds` accepts an id nobody has, 201. `Rank: 2 · IV · C1`
- A member's name may be saved empty. `Rank: 2 · IV · C1`
- The sidebar chip opens a plain member's own identity page, whose GET answers
  them 403. `Rank: 2 · I · C1`

## Commit order

1. Pin the seat read's body by kind and caller (red)
2. Answer the member's kind and document on a seat, its readers with it
3. Keep addresses, and search by them, for organization admins
4. Withhold a removed person's address (P1, with its tests and docs)
5. Search and name members from the seat alone
6. Split withheld PII from absent PII
7. Build every roster from the seats
8. Load a member's detail by its kind
9. Pin a person's page for a plain member (P2, red)
10. Open a person's page for a plain member (P2, with its test-plan case)
11. Tell the human channel of an erasure
12. Name programs on the identities pages
13. Update the samples, API.md, ARCHITECTURE.md, test plan and TODO

1 pins the removed row as the accepted one; 4 changes that pin, and brings
P1's API.md and ARCHITECTURE.md lines.

6 rewrites the planted `{ deleted: true }` as `absent`, and 7 removes it. 7
also moves `pii` onto `HumanMemberDetail`, because
`web-app/members/detail.ts:339`, `:641`, `:667` and the presenter read it off
the member and would not type-check. 8 is the switch on `kind` alone.

## Left to the builder

Names of types and helpers; whether the organization QUERY hands
`memberNamesOf` the view it already read; the identity detail view's shape.

## Collisions

- `member-detail-cleanup` rewrites `web-app/members/detail.ts`, the presenters
  and both program clients. It lands first.
- `invitee-read-of-inviter` (a design and a plan, no code) changes the
  identity nest alone. It edits API.md `:751-753` and ARCHITECTURE.md
  `:904-907`, near ours.
- `sqlite-backend` moves member test files and no code this touches.
