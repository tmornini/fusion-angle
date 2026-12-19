# Member profile read

Branch and worktree `member-profile-read`, from master at
`007f95170` (the `chats` merge). Amends
`docs/superpowers/specs/membership-profile-design.md`:
its decisions 2 and 3 (the body loses
`team_dimensions`), 4, 9, and 12 (the read opens), the
reason its decision 7 gives, and its approved call 1.

## Intent

A plain member who opens any person on the Members page
meets an error with a retry, their own row included. The
panel reads the membership profile document, and every
verb on it is the organization admin's
(`membership-profile-design.md`, decision 4); the read's
403 is no absence the client knows
(`getMembershipProfile`, `client/members.ts:217-238`), so
the panel paints the fault. The same rule leaves a plain
member's list with no title and no department on any row
and the palette's featured list empty, because the
roster joins no profile for them
(`profileJoinFor`, `api/invitations-domain.ts:599-605`).

The predecessor kept the read narrow for continuity, not
for privacy, and left the widening to the operator:
"Two widenings are open and each is the operator's to
make: the person reads their own profile; every
co-member reads `title` and `department`" (approved
call 1). Its one privacy argument concerned the scores:
"`team_dimensions` are a person's assessment scores"
(decision 7). The operator takes the scores out of the
product and opens the read.

This unit lands two features on one branch, in order:
Team Dimensions leave the product, then every member of
an organization reads its profiles. The organization
admin alone still writes them.

## The operator's decisions

Binding. Quoted where they were given as words.

1. **The membership profile read opens to plain
   members. Writes stay the organization admin's.**
2. **Team Dimensions leave the product.** "I want them
   out of the API wherever they are." / "I basically
   want them removed from the product entirely." / "Not
   basically, actually." That is the scores
   (`team_dimensions`), the dimensions' names and
   definitions, every chart, presenter, style,
   constant, fixture, seed value, document passage,
   walk case, and test that exists for them.
3. **Stored data is wiped and seeded again.** "I'm fine
   with a re-seed if that's required -- I don't want
   special code to work around some being present and
   others not having them." No strip-on-read, no
   tolerant validator, no migration, and no branch for
   a stored profile that still holds the field. The
   re-seed is required (Feature 1, Stored data).
4. **Every member reads `strengths`**, as with title
   and department. Declined: organization admins only.
5. **A plain member reads a former member's profile**
   as an organization admin does. Declined:
   organization admins only.
6. **A co-member's detail panel shows the roster's
   `invitee_email`**, which any member is already
   served. Declined: keep the absence mark; stop
   serving co-members' addresses to plain members. The
   later unit that owns the person's PII (What this
   unit leaves as it finds it) replaces its source.
7. **A plain member's own contact edit is a TODO.md
   entry, in `## Next`**: "'Self-edit' -- TODO.md in the
   Next section." A plain member has no page on which
   to edit their own contact details, and this unit adds
   none (TODO.md, below).
8. **The Render re-seed is mock data**: "'Re-seed on
   Render' -- mock data." (Feature 1, Stored data).

Decisions 4 to 6 were given on 2026-12-19 as "1a. 2a.
3a.", and 7 and 8 the same day. Two statements of the
operator's model bind this unit as constraints
(Constraints, The operator's model).

### The controller's calls

Made by the session that dispatched this design, each
with its reason.

- **One branch, two features: Team Dimensions' removal,
  then the read.** Both need the same wipe and re-seed,
  and both edit the same presenter
  (`web-app/app/presenters/human-member-detail.ts`) and
  the same profile tests. Removal first means the read
  never opens a field the operator is taking out.
- **A plain member's detail panel offers no Edit and no
  Remove on any row, their own included.** The API
  refuses both: the profile PUT is the organization
  admin's, and a member has no policy row for
  `PUT organizations/:id/invitations/:membership-id`
  nor for the AI and service documents
  (`api/authorization.ts:81-92`). Today Edit opens a
  form whose Save answers 403 at the profile, and the
  contact half the member may write never runs
  (`saveHumanMember`, `web-app/members/member-panel.ts:756-833`).
- **The Invite and Add member buttons a plain member
  sees are a TODO.md entry of this unit's writing**, not
  this unit's work: the same shape as "Offer the
  organization's Edit only to its organization admins"
  (TODO.md:2128-2150), and outside the profile.
- **The `fa_api` fence that hides a removed member's
  profile stays.** The profile still holds what an
  organization says about a person, and it outlives the
  removal of their PII (predecessor decision 8). With
  the scores gone, decision 7's reason is this one.
- **Specifications and plans under `docs/superpowers/`
  keep their mentions of the scores** as the record of
  their units. Rewriting them would rewrite the record
  (Immutability, VI); this design records the removal.
- **The panel draws no row for a field the viewer may
  not read**: a co-member's Phone and Bio, for a plain
  member (Feature 2, Detail panel). The operator is
  asked to confirm it.
- **The list row shows the roster's address as the
  panel does.** Decision 6's reason covers it: the row
  says the same false `—` today.

### Calls this document makes

Each is argued where it stands, marked "Call:".

- `ProfileJoin` stays; `profileJoinFor` goes (Feature 2,
  The rule).
- The panel takes the viewer's organization admin role
  once, at the open, as `claimantOf` does (Feature 2,
  Detail panel).
- The panel still reads the seats of type `admin` for
  a plain member (Feature 2, Detail panel).
- A palette search hit shows the joined title and
  department (Feature 2, Command palette).
- One function names a person's address, beside
  `humanMemberName` (Feature 2, Detail panel).
- The TODO entry on refused PII reads grows to name the
  panel's (TODO.md, below).
- The operator's whole-document rule is written into
  ARCHITECTURE.md (Feature 2, Documents). The operator
  is asked to confirm it.
- No do-not-resurrect line for the scores (Feature 1,
  Documents).

## Goals

- No byte of the product names a team dimension: no
  key on the wire, no type, no constant, no label, no
  card, no style, no seed value, no passage in a living
  document, and no test but Feature 1's pin 1 and the
  roster's refusal of a stored key, which send it as
  refused input.
- A profile body is `{ title, department, strengths }`,
  exactly those keys.
- Every member of an organization reads every profile
  in it, a former member's included, by the document
  GET, by every organization-nest roster read, and by
  both searches.
- A plain member opens any person's panel and it
  paints: name, email, title, department, and
  strengths, with no Edit, no Remove, and no row for a
  field the viewer may not read.
- A plain member's list shows each person's title and
  department, and the palette features up to six
  people.
- Only an organization admin writes or removes a
  profile.

## Non-goals

- A plain member editing their own contact details
  (name, phone, bio) from the Members panel (decision
  7; TODO.md, below).
- Any change to who reads or writes
  `identities/:id/pii`, or to what the roster joins
  from it (What this unit leaves as it finds it).
- Hiding Invite and Add member from a plain member
  (TODO.md, below).
- Versions routes for the profile
  (`membership-profile-design.md`, Defers).
- Any change to the `fa_api` fence or the
  `invitations/` view, which stays the organization
  admin's (`api/authorization.ts:220-227`).
- A sort by title or department.

## Anti-goals

- Code that tolerates a stored `team_dimensions`: a
  stripping reader, an optional key, a migration, or a
  branch on the key's presence (decision 3).
- Two representations of one profile, one per role
  (Approaches, 2).
- An Edit or a Remove drawn for a viewer the API
  refuses.
- A placeholder standing in for a profile the read did
  not carry, or an address the roster did not join.
- A Team Dimensions mark left behind in a comment, a
  fixture, a test name, or a sample.

## Constraints

- **Tenancy.** The organization rides the verified
  token claim. The profile route's two fences do not
  change. A foreign path is 403 at the organization
  fence, which runs before the policy
  (`authorizeRequest`, `api/api.ts:700-735`). A
  membership name whose organization half is not the
  path's is 403 at the name gate, which runs after the
  policy and before any read (`membershipNameGate`,
  `api/api.ts:384-388`, called at `:827`). So a plain
  member's foreign-half GET answers the policy's 403
  today and the name gate's 403 once the read opens;
  Feature 2 pins the second.
- **Foreign ids 404; foreign paths 403.** A profile
  never written is 404, a removed one 410, for every
  reader alike. Nothing here adds an oracle: a member
  already reads every accepted and removed seat on the
  roster (`organizations/:id/memberships`, member GET,
  `api/authorization.ts:179`).
- **Follow the RFCs.** One resource, one
  representation, one ETag for every reader (RFC 9110
  §8.8.3). A QUERY on the profile is 405 for a member
  as for an organization admin: the route has no
  matching select (`api/api.ts:1191-1237`). A PUT that
  names `team_dimensions` is 400 by the validator's
  unknown-key rule (`assertOnlyKeys`,
  `api/validators.ts`), as the identity refuses profile
  keys today.
- **Transaction bodies await only row ops.** The roster
  reads each seat's profile head inside its read
  transaction and validates after it returns
  (`seatedProfileHeads`, `profilesOf`,
  `api/invitations-domain.ts:706-743`). Opening the
  join to members changes no body.
- **Required env is never logged.** This unit adds no
  variable. The wipe asks for a new
  `FA_JWT_HMAC_SIGNING_KEY`; it is saved in Render's
  dashboard or minted by `bin/compose-lib`, never
  printed, never committed.
- **The operator's model.** "identities/:id is
  *always* private to the identity except for system
  operator. That's why there's a member PII document as
  well, so that an identity can tailor their PII to the
  organization they're a member of." And: "Outside of
  record instances, documents should served whole --
  or not served." This unit widens no read of
  `identities/:id/pii` and adds no join of another
  document's fields. The profile the roster joins is
  the profile's whole body; its `id` is the membership
  name the row already carries. Where master departs
  from the model, this unit leaves it as it finds it
  (below).
- **Commit before testing**, and squash to two
  commits, one per feature, before `./bin/test validate`
  (AGENTS.md).

## Approaches

For the read. With the scores gone, three fields remain:
`title`, `department`, `strengths`.

1. **The whole profile for every member, wherever it is
   served (chosen).** Delete the policy carve-out that
   skips the member tier's `'/organizations/:id':
   ['GET', 'QUERY']` row for the profile path
   (`api/authorization.ts:228-238`); delete
   `profileJoinFor` and join for every roster read.
   Writes stay the organization admin's by absence: the
   member row never admitted PUT or DELETE. Both read
   rules are deleted, not rewritten, and the profile
   reads as every organization document a member may
   GET does (Uniformity, III; Simplicity, VIII). Its
   trade: a plain member reads every co-member's
   strengths and every former member's profile, which
   decisions 4 and 5 accept.
2. **Title and department for every member, strengths
   for the organization admin.** The join gains a third
   mode that projects two fields. The document GET then
   either stays the organization admin's, so the panel
   builds a member's view from the roster, a second
   read path, or serves a body by role: two
   representations under one ETag, against RFC 9110's
   validators and the whole-head readers
   (`wholeHeadSelection`, `api/head-reads.ts:107`). The
   client needs a three-state profile that
   `MembershipProfile` (`shared/types.ts:690-700`) does
   not model. Decision 4 declines it.
3. **The API rule kept; the panel shows a plain member
   what is already served.** `getMembershipProfile`
   maps 403 to "not readable", the panel shows the
   joined name and address and no profile, and hides
   its controls. Client-only and cheapest, but it
   contradicts decision 1, and the palette stays empty.
4. **The person reads their own profile only**, the
   predecessor's first widening. The panel still fails
   on every co-member's row. Decision 1 is wider.

Approach 1's control gating is needed under every
approach: the API refuses a plain member's writes
whatever the read rule.

## Feature 1: Team Dimensions leave the product

### What they are

One stored home: the profile document's
`team_dimensions`, a map of string to number. No route,
family, or ledger path holds a person's scores apart
from it. The dimensions themselves are code, not data:
`DimensionKey`, `DIMENSION_KEYS`, and `isDimensionKey`
(`shared/types.ts:80-99`), and their labels (Mover,
Shaker, Prover, Maker), icons, and order in
`web-app/app/presenters/working-styles.ts:16-41`. The
API never checks a key: `pickStringNumberRecord`
(`api/validators.ts:281-292`) takes any string-to-number
map, and only the presenter throws "Unknown dimension
key" (`working-styles.ts:58-62`). So an organization
admin's PUT with a stray key crashes the panel today;
that fault goes with the card.

### The rules that change

API and shared:

- `MEMBERSHIP_PROFILE_KEYS` loses `'team_dimensions'`,
  and `validateMembershipProfileEntity` reads three
  fields (`api/validators.ts:776-808`).
- `pickStringNumberRecord` (`api/validators.ts:281-292`)
  goes: its one caller is the profile validator
  (`:794`).
- `MembershipProfileEntity` loses the field
  (`shared/types.ts:683`), and so does the present arm
  of `MembershipProfile` (`:697-698`).
- `DimensionKey`, `DIMENSION_KEYS`, and `isDimensionKey`
  go (`shared/types.ts:80-99`); only `working-styles.ts`
  uses them.

Seed:

- `SeedHumanMember` drops the key from its `Omit` and
  its own field (`api/mock-data/members.ts:31-49`), and
  every seeded member drops its values (`:65`, `:88`,
  `:111`, `:134`, `:157`, `:180`, `:202`, `:225`,
  `:247`, `:269`, `:292`, `:326`).
- `membershipProfileSeedBody` and its comment ("its
  member's four values") lose the key
  (`api/mock-data/seed-message-pairs.ts:1115-1132`);
  `bootstrapCurrentProfileBody` loses its 80/80/80/80
  (`:1136-1153`).

Client and page:

- `HumanMemberDraft` (`client/members.ts:42-49`) shrinks
  with the entity it extends; its `Omit<…, 'id'>`
  stays.
- `Omit<HumanMemberDraft, 'team_dimensions' | 'email'>`
  becomes `Omit<HumanMemberDraft, 'email'>` at
  `web-app/app/human-save-words.ts:19` and
  `web-app/app/presenters/human-member-detail.ts:107`.
- The save's carry of the held scores goes, with its
  comment "The form edits no dimensions"
  (`web-app/members/member-panel.ts:772-778`): the body
  sent is the form's three profile fields. Its one
  reader gone, `const profile = s.member.profile()`
  (`:765`) is an unused local under `noUnusedLocals`
  (`deno.json:23`), and the builder deletes it.
- `buildTeamDimensionsCard` and its two uses go
  (`human-member-detail.ts:448-455`, `:502-504`,
  `:574-576`), with its import (`:23-25`) and the edit
  comment that names Working Styles (`:556-558`).
- `web-app/app/presenters/working-styles.ts` goes whole,
  with its export (`web-app/app/presenters/index.ts:134-136`).
- `.user-dim-row` and `.user-dim-progress` go
  (`web-app/app/styles/pages-members.css:3-9`).
- `iconHeart` (`web-app/app/icons.ts:341`) and
  `iconMessageSquare` (`:799`) go: `working-styles.ts`
  is their only user. `iconZap` (`presenters/gauge.ts`),
  `iconTarget` (`presenters/idea-conversion.ts`,
  `design-system/index.ts`), `.progress`, and
  `mutedEmptyNote` stay.

### What a page shows

The member panel loses its Working Styles card in read
mode and in edit mode. Nothing else on any page read
the scores.

A tab left open across the deploy runs the old bundle:
its panel builds the card from a profile with no scores
and faults, and its Save sends the key and meets 400. A
reload cures both (HTML is `no-store`, assets are
hashed). No other client reads the wire.

### Tests

Drop, for they exist for the scores:

- the six `WorkingStylesPresenter` tests and their
  import (`tests/presenter-misc.test.ts:20-21`,
  `:375-470`);
- 'validateMembershipProfileEntity rejects non-number
  team dimension values' and 'rejects a JSON-encoded
  team_dimensions string'
  (`tests/validators.test.ts:140-152`, `:191-204`), and
  the dimensions half of 'accepts native strengths and
  team_dimensions' (`:154-173`), which keeps its
  strengths half under a name that says so;
- the dimensions leg of 'an edit at one organization
  leaves the other's profile', its comment and its
  `assertNotEquals` (`tests/browser/membership-profile.test.ts:64-69`);
- the `team_dimensions` step of 'an identity body naming
  a profile key is refused', whose comment then says
  "each of the three keys"
  (`tests/api-identities.test.ts:128-138`);
- `'team_dimensions'` from the identity key list in
  `tests/mock-data-pairs.test.ts:525`.

Edit, removing the key from each fixture or body:
`tests/validators.test.ts:57`, `:184`;
`tests/api-membership-profile.test.ts:40`;
`tests/api-membership-profile-roster.test.ts:42`, `:48`;
`tests/adapters-invitations.test.ts:1693`;
`tests/adapters-members-union.test.ts:442`;
`tests/adapters-members.test.ts:104`, `:128`, `:281`;
`tests/api-identity-document.test.ts:490`;
`tests/api-member-documents.test.ts:86`;
`tests/api-memberships-query.test.ts:121`;
`tests/api-organization-memberships.test.ts:442`;
`tests/api-organization-query.test.ts:142`;
`tests/api-versions-etag.test.ts:654`;
`tests/browser/membership-profile.test.ts:143`;
`tests/command-palette-search.test.ts:148`;
`tests/identity-kind-freeze.test.ts:112`;
`tests/invitation-pii-read-transaction.test.ts:44`;
`tests/ledger-fence-memory.test.ts:505`;
`tests/member-fixtures.ts:61`;
`tests/members-detail-reduce.test.ts:128`, `:158`,
`:527`; `tests/mock-data-pairs.test.ts:472`, `:477`;
`tests/pg-fence.test.ts:2370`;
`tests/presenter-member-detail.test.ts:102`, `:253`,
`:273`, `:289`; `tests/presenter-members.test.ts:160`;
`tests/store-acceptance.ts:839`;
`tests/write-response-spec-shape.test.ts:131`.

'a PUT missing a key is 400'
(`tests/api-membership-profile.test.ts:308-324`) keeps
its meaning with another key missing: `strengths`.

New pins, each red before its change:

1. **A profile PUT naming `team_dimensions` is 400**,
   `unexpected key "team_dimensions" for
   MembershipProfileEntity`, and stores nothing
   (`tests/api-membership-profile.test.ts`). Today it is
   201.
2. **Every seeded profile is exactly `id`, `title`,
   `department`, and `strengths`**, in the mock seed and
   the bootstrap seed (`tests/mock-data-pairs.test.ts`).
3. **The member panel draws no Working Styles card**,
   in read mode and in edit mode
   (`tests/presenter-member-detail.test.ts`).
4. **A save sends the three profile fields alone**: the
   stored profile after 'an edit at one organization
   leaves the other's profile' equals `{ id, title,
   department, strengths }`
   (`tests/browser/membership-profile.test.ts`).

### Documents

- API.md:754-756: the body is `{ title, department,
  strengths }`, "all three required"; :760: "the gate
  refuses the three profile keys on it"; :1046-1048:
  the joined `profile` names three fields.
- TEST-PLAN.md AA8 (:984-991): the read mode lists no
  Working Styles card, and its pin (:997-998) names no
  card in its exploratory line. G19 (:7302-7335): the Working
  Styles passage (:7322-7325) and "and the Working
  Styles card" in its exploratory line (:7335) go. G20
  (:7336-7341): "Working Styles card stays read-only"
  goes.
- SCHEMA.md, ARCHITECTURE.md, README.md, DESIGN-SYSTEM.md,
  and TODO.md name no score.
- The specifications and plans under
  `docs/superpowers/` keep their mentions (the
  controller's call).
- Call: ARCHITECTURE.md gains no do-not-resurrect line
  for the scores. That line would be a passage that
  exists for them, which decision 2 rules out.

### Generated documentation

`./bin/generate-api-documentation` rewrites the profile
GET and PUT samples, `profile.json` under
`web-app/api-documentation/samples/get/` and `put/`, at
`organizations/id/invitations/membership-id/`, whose
bodies hold the seeded scores. Regenerated, never hand-edited, in the
commit that changes the seed:
`generate-api-documentation --check` in
`./bin/test validate` holds the two together.

### Stored data: wipe and re-seed

Required. After the validator change, every profile
stored with scores is refused as it leaves the store:
`profilesOf` validates each joined head
(`api/invitations-domain.ts:728-743`), so every
organization admin's `GET memberships/`, `GET
invitations/:membership-id`, and organization QUERY
answers 400 `unexpected key "team_dimensions"`, and
every organization admin's Members page with them; once
Feature 2 lands and every read joins the profile, every
member's Members page answers 400 the same way. The profile GET serves its
head whole (`wholeHeadSelection`,
`api/head-reads.ts:107-117`), scores included. Superseded
pairs still hold them in `request` and `response`, which
`pair_hash` covers, and the ledger rewrites no row
(SCHEMA.md:287, :337): "a schema change lands only by
wipe … and reseed" (SCHEMA.md:387-388). The precedent is
`2b1f80f5e`, which took the same four keys off the
identity by wipe and reseed (predecessor decision 14).

After a wipe and a seed that carries no score, no row
holds one. Outside the database, Render's own backups,
old build ZIPs, and old request logs beside a
`./bin/develop` site are the operator's to discard.

Local:

- `./bin/deploy --local 8080 --postgres mock-data` (or
  `bootstrap`) builds every profile's image from the
  tree, wipes, and seeds. `bin/compose-lib` mints a new
  signing key for each stack.
- `./bin/develop PORT --postgres mock-data|bootstrap`
  creates a fresh `fa-develop` database at each start.
  A server already running keeps its database across
  Return: SIGTERM it, wait until 8080 and 5432 are
  free, start it again, and sign in with the new
  sign-ins (AGENTS.md).
- A stack held by hand: `./bin/postgres-wipe --postgres
  local`, then `./bin/postgres-seed --postgres local
  --mock-data` (or `--bootstrap`), with the variables
  AGENTS.md `### Operator seed and wipe` lists, and a
  new `FA_JWT_HMAC_SIGNING_KEY` for the serve that
  follows.
- `./bin/test postgres` and `./bin/test browser` compose
  or seed their own.

Render, in this order:

1. Save a new `FA_JWT_HMAC_SIGNING_KEY`, at least 32
   bytes, in WEB's environment in the dashboard. A wipe
   keeps the key, and the seeded identity ids are
   constants, so a refresh token minted before it would
   exchange again (ARCHITECTURE.md:488-506).
2. `./bin/deploy --render TOKEN --commit SHA --postgres
   mock-data`, SHA naming the merge commit (decision 8).
   It prints new sign-ins.

The first deploy of this unit is never the code-only
`./bin/deploy --render TOKEN --commit SHA` onto a
database seeded before it: every member's Members page
would answer 400. Subagents never run
`--render`.

## Feature 2: Every member reads the profile

### The rule

- The carve-out goes: the second `continue` in
  `isPermitted`, with its comment
  (`api/authorization.ts:228-238`). The member tier's
  `'/organizations/:id': ['GET', 'QUERY']` row
  (`:159`) then admits a member's GET of
  `organizations/:id/invitations/:membership-id/profile`.
  PUT and DELETE stay the organization admin's: no
  member row names them. The `invitations/` clause
  above it (`:220-227`) stays.
- `profileJoinFor` goes
  (`api/invitations-domain.ts:599-605`), with its
  comment. Its three callers pass `'joined'`:
  `getOrganizationInvitations` (`:799-810`, which serves
  both `memberships/` and `invitations/`),
  `getInvitationOnOrganizationNest` (`:873`), and the
  organization QUERY's people part
  (`api/organization-search.ts:27`, `:71`).
- `getOrganizationInvitations` then reads no `roles`
  (`:804`), an unused parameter under
  `noUnusedParameters` (`deno.json:24`). It cannot
  leave the signature: the function is a
  `SelectHandler`, whose type fixes the six arguments
  (`api/routes.ts:656-664`), and the route passes it
  as one. The builder underscores it, `_roles`, as the
  same signature already does for `_actor` and
  `_organization` (`:802-803`).
  `getInvitationOnOrganizationNest` still reads its
  `roles` (`visibleHead`, `:861`).
- Call: `ProfileJoin` stays (`:595-597`), with
  `'omitted'`. `memberNamesOf` reads both seat views for
  names alone (`api/member-names.ts:31-40`) and serves
  no profile; joining there would read one profile head
  per seat for nothing. The map proposed deleting the
  type; the tree has this second caller. Its comment
  says what it is for: "a read that serves no profile",
  not a role.
- Search follows with no rule of its own:
  `membershipSearchFields` matches on what the join
  served (`api/membership-search.ts:88-136`).
- Comments that state the old rule:
  `api/membership-profile.ts:1-7`,
  `api/routes.ts:5680-5682`,
  `api/membership-search.ts:88-92`,
  `shared/types.ts:1438-1439`, and
  `tests/api-membership-profile-roster.test.ts:21-25`.

The client changes nothing to read: `getHumanMember`
(`client/members.ts:247-282`) GETs the profile and is
answered; `buildHumanMemberMap` (`:112-133`) takes the
joined `profile` it is served.

### What a plain member's page shows

**Members list** (`HumanMemberRowPresenter`,
`web-app/app/presenters/member.ts:38-104`). Each row's
title badge and "department ·" fill from the join, as
an organization admin's do. The "Former members" view
names a removed person and the removal date alone
(`FormerMemberRowPresenter`, `member.ts:225-246`) and
does not change: decision 5 is the API's, and no page
reads a former member's profile.

The row's address reads the roster's `invitee_email`
where the PII read was refused, through the panel's
function below, in place of `—` (`member.ts:52-54`), by
the controller's call: decision 6 names the panel, and
the list says the same false thing, so one rule serves
one fact (Uniformity, III).

**Detail panel** (`HumanMemberDetailPresenter`,
`web-app/app/presenters/human-member-detail.ts:457-512`).

- It paints. Name (`humanMemberName`, from `chats`),
  title, department, and strengths fill from the
  profile GET; on a plain member's own row, the PII GET
  answers and their email, phone, and bio show.
- On a co-member's row, Email shows the roster's
  `invitee_email` (decision 6).
- Call, for the operator to confirm: the panel draws no
  row for a field the viewer may not read, so it claims
  neither a value nor an absence. A co-member's Phone
  and Bio, which a plain member may not read, are not
  drawn. The PII read is refused and reads as absent
  (`getMemberPii`, `client/identities.ts:141-168`), so
  the panel would claim an absence it does not know. A
  viewer may read a person's phone and bio when the
  viewer is that person or an organization admin, the
  gate's own rule (`authorizeIdentityPii`,
  `api/request-auth.ts:184-200`). The read body
  (`buildReadonlyPersonalInfoBody`,
  `human-member-detail.ts:279-332`) draws the Phone
  field (`:310-314`) and the Bio (`:331`) only for such
  a viewer, from two inputs the panel holds: the
  viewer's role (below) and whether the row is the
  viewer's own (`SeatRemoval.isSelf`). Email keeps its
  place in the grid alone. A removed PII under an
  organization admin's eye still reads `—`: that viewer
  may read it, and it is absent. The edit body is the
  organization admin's alone and does not change.
  Declined, each in one line:
  - a distinct "not shared" mark in the field;
  - the absence mark `—`, as it stands.
- Call: one function names a person's address,
  `humanMemberEmail` or the builder's name, beside
  `humanMemberName` (`client/members-union.ts:144-151`):
  the PII's address where the reader may read it, else
  the roster's joined `invitee_email`, else absent. The
  read body (`human-member-detail.ts:285`), the edit
  body (`:340`), and the list row read it. A removed
  PII joins no address (API.md:1038), so a removed
  person still reads `—`.
- No Edit and no Remove on any row, human, AI, or
  service, the viewer's own included (the controller's
  call). `buildMemberReadonlyActions`
  (`web-app/app/presenters/member-detail-chrome.ts:108-121`)
  is the one place all three presenters draw them
  (`human-member-detail.ts:491`,
  `ai-member-detail.ts:402`,
  `service-member-detail.ts:239`); it draws nothing for
  a viewer who is not an organization admin. The
  handlers need no change: only those buttons send
  `edit` and `confirm-remove`
  (`member-panel.ts:563-579`).
- Call: the panel reads the viewer's role once per
  open, from the session's claim roles projected onto
  the active organization, as `claimantOf` does
  (`web-app/app/workbox-claimant.ts:13-21`), and hands
  it to the presenters beside the seat's removal at the
  three places `seatRemovalOf` is called
  (`member-panel.ts:358`, `:476`, `:520`). The server
  reads the same roles from the same token, so the page
  and the gate judge one viewer. Whether `SeatRemoval`
  grows a field or a new value replaces it is the
  builder's.
- Call: a plain member's panel still reads the seats of
  type `admin` (`withSeats`, `member-panel.ts:284-295`).
  Skipping it saves one GET per open, and no
  measurement asks for it (Efficiency, XI).

**Command palette** (`web-app/app/command-palette.ts`).

- `featuredHumanMembers` (`client/members.ts:201-207`)
  keeps people whose department is present; a plain
  member's palette features up to six, as an
  organization admin's does.
- Call: a search hit (`membershipToSearchItem`,
  `:253-268`) shows the joined profile's title and
  department, by the rule the featured item uses
  (`humanMemberToSearchItem`, `:233-251`), lifted to one
  function both call. Its comment, "The membership
  carries no profile", is false for every reader once
  this lands; the organization admin's QUERY already
  carries it.

**Search and sort.** The list's box sends the
memberships QUERY, which matches title and department
for every reader. Sort stays the order seats were
admitted (`at`, then identity): no sort reads the profile.

### Tests that flip

- 'a member is 403 on every verb, on its own seat and on
  another' (`tests/api-membership-profile.test.ts:446-464`)
  splits: a member's GET is 200 and serves what the
  organization admin's serves, with the same ETag, on
  its own seat and on another; a member's PUT and
  DELETE are 403, `requires a role this principal
  lacks`, and store nothing; a member's QUERY is 405 as
  the organization admin's is.
- 'a member reads no profile from any read'
  (`tests/api-membership-profile-roster.test.ts:174-189`)
  becomes 'a member reads every seat's profile from
  every read': the memberships view, the single-seat
  read, and the organization QUERY, where `q: 'Chief'`
  matches Tony's seat, 200.
- 'a member cannot match a profile title; an admin can'
  (`tests/api-memberships-query.test.ts:308-327`,
  `tests/api-organization-query.test.ts:421`) become
  'a member and an organization admin match a profile
  title alike'.
- 'an admin matches a removed member's profile title'
  (`tests/api-memberships-query.test.ts:333-350`) and
  its comment (`:329-332`): a member matches it too
  (decision 5).
- 'getHumanMember lets a member's 403 through'
  (`tests/adapters-members.test.ts:183-203`): a member's
  profile GET answers 200 once the read opens, so it
  becomes 'getHumanMember reads a co-member's profile
  for a plain member'.
- 'a part is the GET's joined part'
  (`tests/api-memberships-query.test.ts:429-457`): the
  member's listed part now carries the joined
  `profile: { title: 'Lighthouse Keeper', department:
  'Maritime', strengths: [] }`.
- 'each tier counts its endpoints'
  (`tests/api-documentation-tier.test.ts:37-46`):
  `{ member: 138, admin: 33, none: 5 }`; the profile GET
  moves tier.
- 'a member's organization invitation reads read no
  profile' (`tests/invitation-pii-read-transaction.test.ts:362-376`)
  asserts a member's reads read no profile head. Folded
  into the test above it, 'organization invitation
  reads validate PII and the profile outside the seat
  transaction' (`:333-360`), which runs its two reads
  under `['admin']` and under `['member']` and asserts
  for each that the profile is joined and decoded
  outside the transaction; the member-only test goes.
- `makeRefusedHumanMember` (`tests/member-fixtures.ts:125-141`)
  reads as a plain member's roster serves a co-member:
  the PII refused, the profile joined, the name and the
  address joined. Its users
  (`tests/presenter-member-detail.test.ts`,
  `tests/presenter-members.test.ts`,
  `tests/presenter-misc.test.ts`,
  `tests/command-palette-search.test.ts`) follow.

### New pins

Layer 1, each red before its change:

1. **A member's foreign-half GET meets the name gate**:
   with the member's token, a membership name whose
   organization half is not the path's answers 403
   with the half refusal, `forbidden: invitations/<name>
   belongs to a different organization`. Red on its
   message: today the policy answers first, `requires a
   role this principal lacks`
   (`tests/api-membership-profile.test.ts`, beside the
   two tests at `:481-519`). Its foreign-path leg, 403
   at the organization fence, is green today and stays
   in the same test as a guard: that fence runs before
   the policy.
2. **A member reads a former member's profile**: after
   the seat's removal, the member's GET is 200; after
   the profile's removal, 410; a profile never written,
   404 (`tests/api-membership-profile.test.ts`).
3. **A member reads a membership profile; only an
   organization admin writes it**: tiers `member`,
   `admin`, `admin` for GET, PUT, DELETE
   (`tests/api-documentation-tier.test.ts`, as 'a member
   reaches its own PII').
4. **A plain member's palette features six members**
   (`tests/adapters-members.test.ts`, as 'an
   organization admin's palette features six members',
   `:149`).
5. **A plain member's panel offers no Edit and no
   Remove**, on a co-member's row and their own, for a
   human, an AI, and a service; an organization admin's
   offers both (`tests/presenter-member-detail.test.ts`).
6. **A co-member's panel shows the roster's address**
   where the PII read was refused, and `—` where the
   roster joined none; so does the list row
   (`tests/presenter-member-detail.test.ts`,
   `tests/presenter-members.test.ts`).
7. **A matched member in the palette shows its title and
   department** (`tests/command-palette-search.test.ts`).
8. **A plain member's panel draws no Phone and no Bio
   for a co-member**; on their own row, and on an
   organization admin's panel for anyone, both are drawn
   (`tests/presenter-member-detail.test.ts`).

Layer 2, `./bin/test browser`:

9. **A plain member opens a co-member and themselves.**
   Signed in as Sarah Chen (`SECOND_EMAIL`), open
   another person's row: the panel paints with no
   retry, shows the person's name, the roster's email,
   their title, department, and strengths, draws no
   Phone and no Bio, and holds no `#member-edit-btn`
   and no `#member-remove-btn`. Open
   her own row: her own phone shows, and neither button
   does. The list's rows show titles
   (`tests/browser/membership-profile.test.ts`; the
   second identity's page as
   `tests/browser/workbox-chat.test.ts:205-213` opens
   it).

The walk, TEST-PLAN.md `### Member panel — Human`, two
cases in that file's form, at the next free numbers
(G50 and G51 in this tree; G49 is "Search
identities", TEST-PLAN.md:7898):

- **G50 — A plain member reads a co-member.** Sign in as
  Sarah Chen. Open Members. PASS: rows show title
  badges and departments. Open Mike Thompson's row.
  PASS: the panel shows his name, email, title,
  department, and strengths; no Phone and no Bio
  field; no Edit, no Remove.
- **G51 — A plain member reads themselves.** Still as
  Sarah Chen, open her own row. PASS: her email, phone,
  and bio show; no Edit, no Remove. Open the palette
  with an empty query. PASS: it features people with
  their title and department.

`## Summary`: G grows by two, and the total with it.

### Documents

- API.md:466: the memberships search row's "read from
  the profile document the organization admin's read
  joins, so only for an organization admin" becomes
  "read from the profile the join serves".
- API.md:778-780: "so an organization admin reads and
  removes a former member's" becomes "so any member
  reads a former member's, and an organization admin
  removes it".
- API.md:770-773: "Every verb needs the `admin` role …
  is 403" becomes: any member of the organization reads
  it, a former member's included; PUT and DELETE need
  the `admin` role, and a member's is 403.
- API.md:1045-1050: "A caller holding the `admin` role
  also reads `profile` …; no other caller's read carries
  the key" becomes: every read joins `profile: { title,
  department, strengths }` onto a seat that has one.
- ARCHITECTURE.md:1113-1117: "An organization admin
  alone reads, writes, and removes it" becomes: every
  member of the organization reads it; an organization
  admin alone writes and removes it; and every roster
  read joins it.
- TEST-PLAN.md:6491-6493, the Members note: "the
  `profile` the roster joins for an organization admin
  alone; a member's roster carries none" becomes "the
  `profile` the roster joins". G19 (:7304-7316): the
  list of routes a member has no row for drops
  `organizations/:id/invitations/:membership-id/profile`
  and names the profile's PUT instead. G50 and G51
  above.
- SCHEMA.md: nothing. The fence is unchanged.
- Call, for the operator to confirm: ARCHITECTURE.md
  `## A response is one unit` (:1418-1443) gains the
  operator's rule, in the operator's words, after its
  sentence on projection: "Outside of record
  instances, documents should served whole -- or not
  served." A record instance's values, projected by
  their read roles (`projectedBody`,
  `api/served-response.ts:204-235`), are the exception
  it names. A work order's event values are projected
  by the same roles (`keptEventValues`), an existing
  projection the operator has not ruled on. That
  section already names the one place a body is
  transformed, so the rule sits beside the
  projections it meets. The departures this unit leaves
  are listed below (What this unit leaves as it finds
  it).

### Generated documentation

`./bin/generate-api-documentation` regenerates, in the
commit that opens the read:

- `web-app/api-documentation/API.svg`: the profile GET
  takes `data-tier="member"` and loses "organization
  admin only" (`API.svg:731-733`); PUT and DELETE keep
  theirs.
- The profile GET's sample is replayed by the story
  member in place of the organization admin, since the
  story picks the least tier's caller
  (`callerOf`, `web-app/app/api-documentation-story.ts:709-721`):
  its `caller` becomes `member`.
- Every sample the story member replays that serves a
  human seat gains the joined `profile`:
  `samples/get/organizations/id/memberships.json`,
  `samples/get/organizations/id/invitations/membership-id.json`,
  `samples/query/organizations/id/memberships.json`, and
  `samples/query/organizations/id.json` where its
  answer holds a person. The map's "no sample changes
  for the read" is wrong against the tree.
- The story fills the profile GET's `:membership-id`
  from the memberships GET its caller reads, and its
  plan also removes the story member's seat and
  DELETEs the story member's profile
  (`web-app/app/api-documentation-story.ts:2518-2524`).
  The builder confirms that the regenerated profile GET
  sample, replayed by the member, answers 200 on a live
  profile, and says in the commit's plan whose profile
  it reads; today's sample reads the story member's own,
  `AjdvjuECVZEgZoFajaIEkg:MQFcPtrZPIGjMCRAXtZUnA`.

## What this unit leaves as it finds it

Where master departs from the operator's model
(Constraints, The operator's model):

- **An organization admin reads and writes a member's
  identity PII.** The PII route takes
  `authorizeIdentityPii` (`api/api.ts:731-734`), which
  admits the identity or any caller holding `admin`,
  for GET, PUT, and DELETE (`api/request-auth.ts:184-200`);
  an organization admin's PUT reaches a member seated
  elsewhere too (`MEMBER_DETAIL_WRITES`,
  `api/api.ts:440-451`).
- **Any member is served `invitee_name` and
  `invitee_email` from it**, two of its four fields, on
  every organization-nest membership read
  (`identityKindJoin`, `api/invitations-domain.ts:623-671`;
  the name at `:655`, the address at `:658`).
- **There is no member PII document.** The only PII
  route is `identities/:id/pii` (`api/routes.ts:4200`),
  one document per identity, stored at
  (`/identities/<id>/`, `pii`).
- **An invitee is served the inviter's PII name
  alone**, part of the document, by a reader that keeps
  one key (`nameReader`, `api/invitations-domain.ts:524-526`;
  `getInvitationInviterOnIdentityNest`, `:560-593`).

A later unit, which the operator directs, owns all
four.

## TODO.md

No entry names this unit, so none closes.

Add, in `## Eventually`, after "Offer the organization's
Edit only to its organization admins" (TODO.md:2128),
whose rank it shares:

- **Offer Invite and Add member only to organization
  admins.** The Members page draws `#invite-member-btn`
  and `#add-member-btn` for every member
  (`web-app/members/index.html:11-28`); a plain
  member's invitation POST and members statement POST
  are each 403 behind a generic failure. Read the role
  from the session's claim roles, as the member panel
  does, and draw both only for an organization admin.
  Oracle: a red pin that a plain member's Members page
  holds neither button and an organization admin's
  holds both; TEST-PLAN V7 says the Invite dialog is
  not offered.
  Rank: 2 · V · C1

Add, in `## Next`, slotted by its rank (decision 7):

- **A plain member edits their own contact details.**
  A plain member has no page on which to edit their own
  contact details: the Members panel offers them no
  Edit (this unit), and its save writes the profile
  first, which only an organization admin may. The API
  admits a person's PUT of their own PII
  (`authorizeIdentityPii`, `api/request-auth.ts:184-200`).
  Offer a plain member, on their own row, a form of
  name, phone, and bio that saves the PII alone.
  Oracle: a red browser pin that a plain member edits
  their own phone from the Members panel and the PII
  GET serves it, and the panel still offers them no
  profile field.
  Rank: 3 · V · C1

Call: amend "A plain member's page asks for PII it is
refused" (TODO.md:1274-1293). Opening a co-member's
panel sends one more refused PII GET
(`getHumanMember`, `client/members.ts:270-273`), which
the entry's oracle does not name. Its text gains that
read, and its oracle gains "opening a co-member's panel
sends no PII GET". Its rank stands.

## Where the map and the tree disagree

The map (`.superpowers/recon.md`) was made at
`647017677`, before the `chats` merge. The tree wins:

- `ProfileJoin` cannot go: `memberNamesOf` passes
  `'omitted'` (`api/member-names.ts:31-40`). Only
  `profileJoinFor` goes.
- The tier counts are `{ member: 137, admin: 34, none: 5 }`
  before this unit, not 101; after it, 138 and 33.
- Regenerating the documentation changes samples for
  the read, not only `API.svg`.
- `HumanMemberDraft`'s `Omit<…, 'id'>` stays; the
  `Omit`s that drop `'team_dimensions'` are in
  `human-save-words.ts:19` and
  `human-member-detail.ts:107`.
- The panel's name for a co-member is merged
  (`humanMemberName`), so section 10's collision is
  gone. Every other line number in the map has moved;
  this document cites the tree.

## Where the spec and the tree differ

The architect's review of the plan, at `604339fca`,
found these; each place above now states the tree.

- The walk cases are G50 and G51. G49 is taken
  ("Search identities", TEST-PLAN.md:7898).
- Two tests flip that this document had missed:
  `tests/adapters-members.test.ts` 'getHumanMember lets
  a member's 403 through', and
  `tests/api-memberships-query.test.ts` 'a part is the
  GET's joined part'.
- The browser member page has three uses, not two:
  `workbox-box`, `workbox-chat`, and this unit.
- The Goals' "no test" holds except where a pin sends
  the key as refused input: Feature 1's pin 1 and the
  roster's refusal of a stored key.
- AA8's pin (TEST-PLAN.md:997-998) names the card too,
  in its exploratory line.
- Record instance values are not the only projected
  body: a work order's event values are projected too
  (`keptEventValues`, inside `projectedBody`). The
  rule goes in as the operator worded it, record
  instances its named exception, and the event values
  are named as a projection the operator has not ruled
  on. The controller so ruled; the operator was told
  and did not object. The operator confirms the
  placement in ARCHITECTURE.md before the squash.

## Left to the builder

- Names: the address function, the panel's viewer
  value, the lifted palette role function, and the new
  tests.
- Whether the viewer's role rides in `SeatRemoval` or a
  value that replaces it.
- The regenerated profile GET sample's seat, confirmed
  as Feature 2, Generated documentation, says.
- Whether the second identity's browser page is lifted
  from `tests/browser/workbox-chat.test.ts` into
  `tests/browser/fixtures.ts`: this unit's is its
  third use, after `workbox-box` and `workbox-chat`
  (Generality, IX).
- Commit order within each feature, with a red pin
  before each change of behaviour. One constraint: the
  seed's bodies, the validator, and the types change in
  one commit, for the seed's rehearsal runs the
  validator and `deno check` reads the types; the card,
  its presenter, its icons, and its styles may go
  first. The generated documentation lands with the
  change that moves it. Each feature squashes to one
  commit before `./bin/test validate`.

## Size

One spec, one plan: about eight commits before the
squash, two after it. Feature 1 is mostly deletion;
Feature 2 is two policy deletions, one presenter input,
one client function, and the pins.
