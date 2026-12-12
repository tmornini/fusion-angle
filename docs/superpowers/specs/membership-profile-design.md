# A profile for each membership

- Date: 2026-12-03
- Status: approved by the operator on 2026-12-06,
  pre-plan. The operator picked the fields (decision
  2) and the shape (decision 1). Every other decision
  is Claude's call, listed under "Calls the operator
  approved", and approved as written.
- Worktree: `.worktrees/membership-profile`, branch
  `membership-profile`, slug `membership-profile`
- Base: `master` at `3cb7522b4`
- Item: TODO.md `## Critical product path`, "The
  membership profile"
- Ships: a profile document beside each human
  membership; its read, write, and removal; the
  identity document down to `{ kind }`; the roster
  and detail reads serving the profile; the Members
  page's edit writing it; the memberships statement
  creating it; the seed carrying one per human
  membership; removal hidden from `fa_api`
- Defers: the invitee's read of the inviting
  organization's name and the inviter's name
  (`organization_name`, `invited_by_name`), which
  gets a TODO entry of its own; the identity fence,
  which the operator set aside; a profile the person
  writes or reads; versions routes for the profile;
  showing the profile in the designer, "Processes",
  or "Headless AI worker"; moving the membership item
  under `memberships/`; the PII placeholder planted
  beside the profile's (`client/members.ts:128`);
  what a plain member can open on the Members page

## Problem

One profile rides the identity. `title`,
`department`, `strengths`, and `team_dimensions` are
keys of the identity document
(`IdentityProfileFields`, `shared/types.ts:474`;
`validateIdentityEntity`, `api/validators.ts:466`),
and an identity is one document however many
organizations seat it. So a person reads the same in
every organization: the seeded organization admin
holds two memberships (`api/mock-data.ts:604-626`)
and one title (`api/mock-data/members.ts:253-256`).

The same document is written from every side. An
organization admin may PUT `identities/:id` for any
co-member (`ROUTE_POLICY`'s `/` rows,
`api/authorization.ts:183-190`; the identity fence,
`api/api.ts:808-837`), so one organization's edit
changes what another reads.

The roster does not read the profile at all.
`buildHumanMemberMap` and `getHumanMemberMap` build
every member with the literal `{ present: false }`
(`client/members.ts:127`, `:161`), which there means
"never asked", not "has none". The palette filters
its featured six on `department().present`
(`client/members.ts:186-192`,
`web-app/app/command-palette.ts:337-340`), so that
list is empty for everyone. Only the Members page
asks, with one `GET identities/:id` per seat
(`fillHumanMemberProfile`,
`client/members-union.ts:116-146`), and only an
organization admin is answered: that GET refuses
every other caller, the person included
(`api/membership-search.ts:37-39`), and the fill
swallows the refusal.

## Intent

What an organization says about a person in a seat
belongs to that seat. Tony Stark is "Chief Executive
Officer" at one organization and "Contractor" at
another, and neither organization can change the
other's statement. The identity keeps only how it
signs in. A reader is told the truth: a profile, or
no profile, never a placeholder standing in for a
read that was not made.

## Decisions

1. **The profile is its own document beside the
   membership** (operator's pick). Its URL is
   `organizations/:id/invitations/:membership-id/profile`.
   It is stored at
   `('/invitations/<organization-id>:<identity-id>/',
   'profile')`, as PII is stored at
   `('/identities/<id>/', 'pii')`
   (`storedPathAndNameOf`,
   `api/message-pair.ts:268-286`). The membership
   document keeps its six or seven keys
   (`api/memberships.ts:31-95`) and gains none.
2. **All four fields move; nothing falls back**
   (operator's pick). The profile body is
   `{ title, department, strengths, team_dimensions }`,
   all four required, validated as the identity's
   profile is today. The identity document becomes
   `{ kind }`: `validateIdentityEntity` refuses the
   four keys, and `IdentityProfileFields` leaves the
   identity's type. No read substitutes anything for
   a profile that is absent.
3. **The messages.**
   - `GET …/profile` answers 200 with
     `{ id, title, department, strengths,
     team_dimensions }`, 404 when none was ever
     written, and 410 after a removal. `id` is the
     membership name, as PII's is its identity's id.
   - `PUT …/profile` is conditional, `required`:
     `If-None-Match: *` creates and answers 201,
     `If-Match` replaces and answers 200, neither
     answers 428, a stale or never-written `If-Match`
     answers 412 (AGENTS.md § Follow the RFCs).
   - `DELETE …/profile` lands a tombstone, as PII's
     does, and answers 204. Its precondition is
     optional, as every DELETE's is (`Conditional`,
     `api/routes.ts:2888-2891`): a stale `If-Match`
     on a live profile answers 412. On a profile
     already removed it answers 204 and stores
     nothing; on one never written, 404, as the
     gate's DELETE table has it. The pattern
     therefore takes a conditional for each verb.
   - A removed profile may be written again with
     `If-None-Match: *`.
   The membership-name gate and the organization path
   fence apply as they stand: a foreign organization
   half is 403, a foreign path organization is 403
   (`api/api.ts:421-464`, `:697-724`).
4. **An organization admin writes it and reads it.**
   Every verb needs the `admin` role; a member, the
   person included, is 403. This is today's audience
   for these four fields: `GET identities/:id`
   answers an organization admin and no one else, so
   nothing new is disclosed for an accepted seat.
   Decision 6 carries the organization admin's read
   past the seat's removal, where the identity fence
   ends it today. `isPermitted` skips the member
   tier's `/organizations/:id` row for this path, as
   it does for `invitations/`
   (`api/authorization.ts:207-214`); that row would
   otherwise admit a member's GET.
5. **Human seats only.** A PUT on a membership whose
   identity is `kind: 'service'` answers 409 with a
   named refusal. An AI's or a service's
   organization-side document already exists at
   `organizations/:id/ai-agents/:id` and
   `organizations/:id/services/:id`.
6. **A profile is written for an accepted
   membership.** A PUT on a membership name never
   written answers 404; on one that is pending,
   declined, revoked, or removed, 409. A GET and a
   DELETE need only the profile, so an organization
   can read and remove a former member's. The write
   takes no roster lock: a profile that lands as its
   seat is removed is the state decision 8 already
   allows.
7. **Removal hides the history from `fa_api`.**
   `team_dimensions` are a person's assessment
   scores. The select policy that hides removed PII
   (`fa_api_select`, `api/schema-postgres.ts:411-422`)
   hides a profile pair the same way: every pair
   named `profile` under `/invitations/` that a later
   DELETE at its path follows. The memory backend's
   mirror (`isHiddenPii`,
   `api/backend-buffer-tx.ts:87-103`) follows it.
   `fa_owner` still reads every pair.
8. **The profile outlives the seat's changes.**
   Removing the membership leaves the profile; a
   reinstated member has it again. Removing the
   identity's PII leaves it too: it is the
   organization's document.
9. **The roster serves it, to an organization
   admin.** Every organization-nest read that serves
   a membership joins `profile: { title, department,
   strengths, team_dimensions }` onto a human seat
   that has one, when the caller holds the `admin`
   role: the `memberships/` and `invitations/` views,
   the single-seat read, and the organization QUERY's
   people parts
   (`selectOrganizationMemberships` and
   `getInvitationOnOrganizationNest`,
   `api/invitations-domain.ts:575-631`;
   `api/organization-search.ts:64`). No other
   caller's read carries the key, and a seat with no
   profile carries none. The search's title and
   department match (`membershipSearchJoinsOf`,
   `api/membership-search.ts:72-96`) reads the
   profiles in place of the identity documents and
   stays the organization admin's.
10. **The statement creates it.**
    `POST organizations/:id/memberships/` for a human
    takes `profile: { … }` in place of
    `identity: { … }`
    (`MEMBERSHIP_CREATE_HUMAN_KEYS`,
    `api/validators.ts:1874-1876`;
    `validateMembershipCreateBody`, `:2024-2081`),
    whose identity now needs no body, and lands four
    documents in its one statement: the accepted
    membership, the identity `{ kind: 'person' }`,
    the PII, and the profile (`memberGeneses`,
    `api/invitations-domain.ts:908-945`). An accepted
    invitation lands no profile; the seat has none
    until an organization admin writes one.
11. **The client reports what was read.** The planted
    `{ present: false }` goes from
    `buildHumanMemberMap` and `getHumanMemberMap`;
    a member's profile comes from the roster's join.
    `{ present: false }` then means one thing: the
    read carried no profile for this seat.
    `HumanProfile` is renamed `MembershipProfile`.
    The detail read and the save use the profile
    document, not `identities/:id`
    (`getHumanMember`, `getHumanMemberProfile`,
    `putHumanMember`, `client/members.ts:194-276`).
12. **The Members page.** Its edit saves the profile
    with the read it was formed from, and creates one
    with `If-None-Match: *` where the seat had none.
    What a plain member can open does not change: a
    person's detail is refused to them today by the
    identity's 403 (`getHumanMember`,
    `client/members.ts:194-229`;
    `web-app/members/detail.ts:180-198`), and the
    profile's 403 takes its place.
13. **The seed.** No identity body carries a profile
    key. Every seeded accepted human membership has a
    profile with the values its identity carried,
    but for the mock seed's organization admin, whose
    title `'Admin'` becomes two: "Chief Executive
    Officer" at the first organization, "Contractor"
    at the second. The bootstrap seed's one profile
    keeps its identity's values. The unaffiliated
    identity holds a pending membership and no
    accepted one, so it has no profile, and its
    identity's values go.
14. **No data migration.** The policy and the seed's
    shape land by wipe and reseed, as every fence
    change does (SCHEMA.md:118, :274). No tenant's
    data exists yet (TODO.md "Operable"). If one does
    by the time this ships, this waits on "Table
    migrations".

## Approaches

Three places the four fields could live.

- **Keys on the membership body.** The fewest
  documents, and the most literal reading of the
  item. Dropped: the seat and the profile would share
  one history. Hiding a removed profile would hide
  when the person joined and left, which is the
  TODO entry's own warning. Every seat change
  rebuilds the body from six keys
  (`membershipTransition`,
  `api/memberships.ts:235-247`), so each would have
  to carry the profile forward. A title edit and a
  removal would contend for one `If-Match`.
- **A document beside the membership** (picked).
  Keyed by the membership it describes; the name gate
  and the path fence already cover it; removable on
  its own; a fixed name, so the hiding rule gains one
  case with PII's exact meaning. Its cost is the
  path, which says `invitations/` until the
  membership item moves under `memberships/`.
- **A new family, `organizations/:id/humans/:id`.**
  A sibling of `ai-agents/:id` and `services/:id`,
  which would pre-shape "Unify the three member
  kinds" and need no join on the roster. Not picked:
  the URI does not exist, it is keyed by identity and
  not by the membership, and its life differs from
  its siblings', which only the statement creates and
  nothing deletes.

Also dropped: a default on the identity that a
membership overrides. It is a fallback, and it keeps
the fault.

## Calls the operator approved

Claude's calls, most consequential first.

1. Reads are the organization admin's alone, as they
   are today (decision 4). A plain member sees no
   title, their own included, and their palette's
   featured list stays empty. Two widenings are open
   and each is the operator's to make: the person
   reads their own profile; every co-member reads
   `title` and `department`.
2. Removal is hidden from `fa_api`, which costs a
   policy change and a wipe and reseed (decisions 7
   and 14). A plain tombstone would cost neither.
3. The profile survives the membership's removal and
   the identity's PII removal (decision 8).
4. A profile is written only for an accepted
   membership, so an invitation cannot carry one
   (decisions 6 and 10).
5. The invitee's read of who invites them leaves
   this item for an entry of its own (Defers).
6. The mock seed's organization admin changes title;
   the bootstrap seed's keeps `'Admin'` (decision
   13).
7. A profile write takes no lock against a seat
   change (decision 6).

## Verification

Red first, then green, each at the lowest layer that
can see it.

- The item's oracle: one identity with two accepted
  memberships reads two different profiles, one at
  each organization; a PUT at one changes nothing at
  the other.
- An identity body naming any of the four keys is
  refused at the gate.
- PUT: 201 on `If-None-Match: *`, 200 on `If-Match`,
  428 bare, 412 stale; 409 on a service seat and on
  a membership that is not accepted; 404 on a name
  never written; 403 for a member.
- GET: the organization admin is answered; a member,
  the person included, is 403; a foreign
  organization half and a foreign path are 403.
- DELETE: 204 with no precondition, 412 on a stale
  `If-Match`, then GET 410. `fa_api` reads none of
  the removed profile's earlier pairs, on Postgres
  and on the memory backend; `fa_owner` reads them
  all. A later PUT is readable.
- The statement lands the membership, the identity,
  the PII, and the profile in one statement; a resend
  is 409.
- The roster: an organization admin's read carries
  every human seat's profile, and a seat with none
  carries no key. A member's roster, single-seat
  read, and organization QUERY carry no `profile`
  key on any seat. The collection's membership count
  is unchanged by the profile pairs.
- The seed: no identity carries a profile key; every
  human membership has a profile; the organization
  admin's two differ. The pair-count pin
  (`tests/mock-data-pairs.test.ts:174`) moves to the
  new count.
- The client: `getHumanMembers` returns each seat's
  profile as read, and an organization admin's
  palette features six members.
- Layer 2: the Members page's edit changes the title
  at one organization and not the other.

## Docs

API.md (the profile's three verbs, the statement's
body, the roster's join, the seed count),
ARCHITECTURE.md (the identity document; whose the
profile is), SCHEMA.md (what the fence hides),
TEST-PLAN.md (the Members page
cases), the generated API documentation, and
TODO.md: the entry closes in the commit that lands
its behavior, and the invitee's read enters as its
own entry in that commit.

## Left to the builder

- The policy's SQL and the deletes view's shape and
  name, within decision 7, with the query plan
  pinned in `tests/pg-fence.test.ts` given its twin.
- How the route, its write spec, and
  `storedPathAndNameOf` take a second literal-named
  document beside PII's.
- How the roster's join reads the profiles in the
  caller's transaction, how the shared select takes
  the caller's roles, and what its callers that
  serve no caller pass (`api/member-names.ts:31-38`).
- The named refusals' wording, and the status of each
  refusal not fixed above, under AGENTS.md § Follow
  the RFCs.
- What becomes of `HumanMemberEntity` and the stale
  comments that name `organizations/:id/members/:id`.
- The seeded profiles' values beyond the two titles
  decision 13 names.
- The commit order, within one-concern commits and a
  red test before each behavior change.
