# Member PII — design

Unit `member-pii`: worktree `.worktrees/member-pii`, branch
`member-pii`, plan `docs/superpowers/plans/member-pii.md`.
Every `path:line` below is master's at `007f95170` and was
read against the tree. The sibling unit `member-profile-read`
builds first and this unit rebases on its merge; where it
moves a line, the name beside the line finds it.

Sources, in order of authority: the operator's words and
picks (`.superpowers/operator-words.md`), the map
(`.superpowers/recon.md`), the sibling's design
(`docs/superpowers/specs/member-profile-read-design.md` on
its branch), and `docs/superpowers/specs/chats-design.md`
for form.

## For the operator

**Pick 6b holds.** Reading finds no stated invariant it
breaks. It costs three rules, each built here and each
argued under "The invitation life":

- A pending seat's member PII is frozen: nobody replaces or
  removes it while the invitation is pending. It is the only
  place the typed address lives, and the address finds the
  person for every later invitation, for Resend, and for
  their first password.
- The first password a person sets lands under the
  identity-creation hold, as an invitation and a sign-up do,
  because it writes the address into identity PII.
- A set-password link dies when its person's address is
  gone: an organization admin who revokes an invitation and
  removes its details ends the link they mailed.

Two questions change what gets built. The design is written
on the pick.

1. **Where does a person change or remove their own member
   PII after accepting?** The operator's words give the
   person the accept step and their own removal (4a), and
   put self-edit in TODO.md `## Next`.
   - (a) **Pick.** The API door is built here, complete:
     the person reads, replaces, and removes their own
     member PII, a former member included. No page offers
     it yet; the page rides the `## Next` entry "A plain
     member edits their own contact details", which this
     unit corrects to name the door and removal.
   - (b) The invitations page gains "Your organizations":
     each seat the person holds or held, with Edit and
     Remove my details. A second page feature in this unit.
   - (c) Organization admins alone edit after the accept.
     Refused by 4a: "the person can remove their own".
2. **Does inviting a former member again replace the
   details their removed seat kept?**
   - (a) **Pick.** Yes. Every invitation that lands pending
     writes the seat's member PII as
     `{ name: '', email: <typed>, phone: '', bio: '' }`,
     over a kept document too, and the accept replaces it.
     3a reads this way: "A pending invitation's email comes
     from a member PII the invitation writes with the typed
     email". Every pending row then reads alike, and the
     accept form fills from identity PII as word 6 says.
     The kept document's pairs stay in the ledger,
     superseded.
   - (b) An invitation writes the document only where the
     seat holds none. A former member's kept details stand
     while pending, name and all; Resend then needs a
     second source for the address, and a pending row reads
     two ways.

## Intent

A person's name, address, phone, and bio are read today from
one document, their identity PII at `identities/:id/pii`,
by every organization that seats them, and written there by
every organization admin of each. The operator's model is
two documents:

- **Identity PII** is the person's own. Word 4:
  "identities/:id is *always* private to the identity except
  for system operator."
- **Member PII** is one document per seat. Word 5: "That's
  why there's a member PII document as well, so that an
  identity can tailor their PII to the organization they're
  a member of."

This unit builds the member PII document, asks for it when
an invitation is accepted, moves every reader of a
co-member's details onto it, and closes identity PII to
everyone but its person. It ends with one rule a reader can
hold: what an organization shows of a member is what that
seat's member PII says, whole, and nothing an organization
admin does writes or reads a person's identity PII.

## The operator's decisions

Words, verbatim:

1. "There's no reason to block PII from other members, a
   sensitive member can choose to not populate it, or so it
   should be perhaps in that new TODO.md"
2. "Outside of record instances, documents should served
   whole -- or not served."
3. "The PII document is at organizations/:id/members/:id/pii
   right?"
4. "identities/:id is *always* private to the identity
   except for system operator."
5. "That's why there's a member PII document as well, so
   that an identity can tailor their PII to the organization
   they're a member of."
6. "On accepting an invitation, the UI asks for member PII
   and auto-fills it with the identity PII but allows manual
   override before accepting the invitation."
7. "An organization admin shouldn't write a members'
   identity PII, only their member PII."

On the sibling unit: "'Self-edit' -- TODO.md in the Next
section"; "members should be able to see each other's bio
and phone number, the member can remove them if they have
concerns."

Picks, verbatim: "1a, 2a, 3a, 4a / 5 - I don't wish to
remove identity PII, this confuses me / 6b"; then "5b, 6b
yes that's what I meant".

- **1a.** "identities/:id is always private" reaches the PII
  document in this unit; the Identities page and an
  organization admin's revocation of a member's password and
  sessions are a later unit.
- **2a.** The member PII document lives at
  `organizations/:id/invitations/:membership-id/pii`, beside
  the profile.
- **3a.** A pending invitation's email comes from a member
  PII the invitation writes with the typed email, readable
  by organization admins only until accepting replaces it.
- **4a.** A removed seat's member PII stays, as the profile
  does; the person can remove their own.
- **5b.** The existing erase of a person's identity PII
  erases the identity PII only; each organization's member
  PII stays until it is removed on its own.
- **6b.** Inviting a new email creates no identity PII; the
  typed email lives in the pending seat's member PII (3a),
  and the identity PII is created when the person sets
  their password.

The controller's calls, put to the operator and not objected
to. They are the controller's, not the operator's words:

- "System operator" stays as ARCHITECTURE.md defines the
  operator (`:965-1005`): no identity, no token, reads by
  SQL. Over HTTP identity PII is the person's alone.
- Accepting requires a name; email, phone, and bio are
  optional.
- An invitee is shown the inviter's name only.
- `member-profile-read` builds first, and Render is
  re-seeded once, after both units land.

## Where the map and the tree disagree

The tree wins in each.

- Line ranges. `identityKindJoin` is
  `api/invitations-domain.ts:623-672` (map: 623-678);
  `getInvitationInviterOnIdentityNest` `:565-593` (map:
  565-596); `seatedIdentityPiiHistories` `:692-699` (map:
  692-704); `MEMBER_DETAIL_WRITES` `api/api.ts:449-451`
  (map: 443-451); `fenceRequest`
  `api/request-auth.ts:131-168` (map: 127-168);
  `authorizeIdentityPii` is called at `api/api.ts:731-735`.
- The map's section 6 lists Resend, set-password, and the
  holder lookup as unchanged. That rests on its own pick
  8(a). Under the operator's 6b each breaks as written:
  Resend reads the invitee's identity PII
  (`postInvitationDelivery`, `:1584-1589`) and answers 409
  for a first-time invitee; the ticket's verdict refuses an
  identity with no live PII as `no-address`
  (`judgePasswordTicket`, `api/password-tickets.ts:248-255`);
  and the holder lookup reads identity PII alone
  (`holderOf(deriveIdentityPiiRows(…))`, `:1404-1406`,
  `:1258`), so a second invitation to an unredeemed address
  mints a second person.
- The map's 8(b) says 6b "rewrites the ticket, the hold,
  and the no-oracle rule". Reading finds less: the ticket's
  document is unchanged, the hold gains one statement, and
  the no-oracle rule holds by construction. What 6b does
  rewrite is the holder of an address and the first
  password's statement.
- The seed holds a pending invitation (`postSeedInvitation`,
  `api/invitations-domain.ts:1077-1123`, called at
  `api/mock-data.ts:797`). Under 3a it owes a member PII;
  the map's seed section does not name it.
- A generic write on the identity nest rings the caller's
  claim organization (`writeEventFor`,
  `api/write-events.ts:15-34`), not the seat's. The map
  does not say so; the person's door forms its own event.
- The map calls the seatless self-read "a new read". The
  route exists; one exemption opens it, and the identity
  fence (`api/api.ts:832-894`) already refuses a seatless
  caller every identity but their own.
- `POST organizations/:id/memberships/` seats AI and service
  members only (`validateMembershipCreateBody`,
  `api/validators.ts:1849-1855`). A person is seated by an
  invitation, a sign-up, a restore, or a seed, and by
  nothing else: the map's list of doors is complete.

## The model

**Identity PII**, `identities/:id/pii`, one per person.

- Read by the person.
- Written by the person, by their first password, and by
  sign-up.
- Its address signs the person in and is frozen.
- Erasing it ends the person's sign-in everywhere.

**Member PII**,
`organizations/:id/invitations/:membership-id/pii`, one per
human seat.

- Read by every member of the seat's organization, and by
  the person.
- Written by the person, by an organization admin, by the
  invitation, by the accept, and by sign-up.
- Its address is a contact, free once the seat is accepted.
- Removing it touches that seat alone.

The membership id is `<organization-id>:<identity-id>`.
Each document is served whole or not served (word 2). The
one projection this unit keeps is the inviter's name to an
invitee, which is the controller's call.

## The member PII document

### Storage and body

Stored at `('/invitations/<organization>:<identity>/',
'pii')`: the profile's path (`membershipProfilePathOf`,
`api/message-pair.ts:292-298`), the name `pii`
(`PII_DOCUMENT_NAME`, `:285`). No other document at that
path is named `pii`: the profile is `profile` and a
transition is named by its state.

Body, exactly four keys:

```
{ name, email, phone, bio }
```

Call: the keys and rules are identity PII's, so a person
tailors the same four things and the accept form fills one
from the other. `name`, `phone`, and `bio` are trimmed and
judged by `displayNameOf`, `phoneOf`, and `bioOf`
(`shared/text-rules.ts:48-77`); `email` is normalized
(`normalizedEmail`) and is `''` or a mailbox
(`assertStorableAddress`, `api/validators.ts:518-522`).
One validator, `validateMemberPiiEntity`, beside
`validateIdentityPiiEntity` (`:558-572`).

Call: the stored body holds those four keys at every door
and no `id`; the path names it. One function builds the
stored body for the route, the invitation, the accept, the
sign-up, and the seed, so the document never repeats
TODO.md's "A person's stored PII holds an `id` from one
door and none from two".

Two bodies exist:

- **Pending-era**: `{ name: '', email: <typed>, phone: '',
  bio: '' }`, written by an invitation's statement alone.
  Its address is a mailbox; its name is empty.
- **The member's**: a name the name rule accepts; `email`,
  `phone`, and `bio` each as typed or `''`. Written by the
  accept, by sign-up for its founder, by the document's
  PUT, and by the seeds.

Call: AI and service seats take no member PII. An AI's name
lives in its `ai-agents` document and a service's in its
`services` document.

Call: the document has no `versions/` routes. The profile
and identity PII have none either, and a need not yet met
gets no route.

### The two doors

**The organization's door** (pick 2a):
`organizations/:id/invitations/:membership-id/pii`, GET,
PUT, DELETE. It sits behind the organization fence and the
membership name gate, as the profile does (`api/routes.ts`
registers the profile at `:5686`; its write spec is
`:3366-3377`).

Call: **the person's door** is
`identities/:id/invitations/:membership-id/pii`, GET, PUT,
DELETE, self-only. The membership has this second nest for
the same reason (`api/routes.ts:4142-4176`): the person
reaches their own seat's documents whatever organization
their token names, and with no seat at all. 4a needs it: a
removed member holds no claim on the organization's path,
which answers them 403. The alternative, admitting the
person on the organization's door, needs a carve-out in
`isPermitted` of the kind the sibling unit deletes
(`api/authorization.ts:233-238`) and still cannot serve a
person with no seat.

Both doors read and write the one stored document.

### Who does what, by seat state

For a human seat. The first two readers are a plain member
and an organization admin of the seat's organization, on
the organization's door; "Own" is the person on their own
door.

| Seat | Plain member GET | Organization admin GET | Own GET | PUT | DELETE |
|---|---|---|---|---|---|
| pending | 404 | 200 | 404 | 409 | 409 |
| accepted | 200 | 200 | 200 | lands | lands |
| declined | 404 | 200 | 200 | 409 | lands |
| revoked | 404 | 200 | 200 | 409 | lands |
| removed | 200 | 200 | 200 | 409 | lands |

PUT and DELETE are an organization admin's on the
organization's door and the person's on their own; a plain
member's PUT or DELETE on the organization's door is 403 at
the role policy, their own seat included.

The rules behind the table:

- **Reads follow the membership's views.** A plain member
  reads the member PII of the seats `memberships/` serves
  them, accepted and removed (`MEMBERSHIP_VIEW_STATES`,
  `api/membership-gate.ts:54-57`; `visibleHead`,
  `api/invitations-domain.ts:451-464`), and is answered 404
  for the rest, as for the membership itself. An
  organization admin reads every state (3a).
- Call: **the person reads their own in every state but
  pending.** While pending the document is the
  organization's note of the address it typed, and 3a keeps
  it to organization admins; the person's GET answers 404,
  as for a document that does not exist for them. After a
  decline or a revocation it holds the person's address and
  they may remove it, so they may read it.
- Call: **pending is frozen.** No PUT and no DELETE lands
  while the seat is pending, from either door, by anyone:
  409. The invitation's statement wrote the document and the
  accept's statement replaces it. The reason is under "The
  invitation life": the address in it finds the person. An
  organization admin who wants it gone revokes first.
- Call: **PUT lands on an accepted seat alone**, as the
  profile's does (`putMembershipProfile`,
  `api/membership-profile.ts:79-125`): 404 where no
  membership stands, 409 where it is not accepted, 409 on a
  service or AI seat. A PUT's name must pass the name rule:
  the empty name is the invitation's alone.
- Call: **DELETE lands in every state but pending**, by an
  organization admin or the person. 4a: "the person can
  remove their own". It asks nothing else of the seat, as
  the profile's DELETE asks nothing
  (`deleteMembershipProfile`, `:132-137`).
- Call: **the address is not frozen after the accept.** It
  is a contact for that organization: no sign-in reads it,
  no mail goes to it, and no other document is found by it
  once its person holds identity PII. Word 5's tailoring
  covers it, and word 7 gives an organization admin the
  write.

### Latches and answers

- PUT is conditional, class `required`, as the profile's
  (`api/routes.ts:3366-3377`; API.md `## Conditional
  classes`): `If-Match` the head it replaces, or the create
  precondition where none stands; neither answers 428; a
  stale tag answers 412.
- DELETE is conditional, class `optional`. A document never
  written answers 404; one already removed answers 204 and
  appends nothing (`api/api.ts:1063-1090`).
- GET of a document never written is 404; of a removed one,
  410 (AGENTS.md, Follow the RFCs).
- The client holds the message it read and sends it as the
  latch (`client/members.ts`, as `putMembershipProfile`
  `:288-303` does).

### What each caller is answered

On the organization's door:

- A caller with no accepted seat anywhere: 403 `forbidden:
  identity has no organization` (`fenceRequest`,
  `api/request-auth.ts:138-145`).
- A member of another organization: 403, the path's
  organization is not the token's (`api/api.ts:706-728`).
- A member, with an id whose organization half is foreign:
  403 (`membershipNameGate`, `api/api.ts:388-430`).
- A member, with an id whose identity half names no seat
  here: 404.

On the person's door:

- Anyone on another identity's path: 403 (the identity
  fence, `api/api.ts:832-894`).
- The person, with an id whose identity half is not theirs:
  404 (`membershipNameGate`).
- The person, with no seat anywhere: served. The door is
  fence-exempt.

So a foreign id is 404 and a foreign path is 403, as
AGENTS.md states, and no answer tells one organization what
another holds.

### The gate

- **Fence exemption.** The person's door joins the list at
  `api/api.ts:650-690`, as
  `identities/:id/invitations/:membership-id/pii`. The
  identity fence then refuses a seatless caller any identity
  but their own.
- **Role policy** (`api/authorization.ts:104-180`). The
  member row `'/organizations/:id': ['GET','QUERY']`
  (`:159`) already admits a plain member's GET on the
  organization's door; PUT and DELETE there fall to the
  `admin` rows. The person's door needs a member row of its
  own naming GET, PUT, and DELETE, since
  `'/identities/:id/invitations': ['GET','PUT']` (`:170`)
  admits no DELETE and must not gain one for the membership.
- **Self-only.** The person's handlers refuse an actor who
  is not the path's identity, as `requireInvitee` does for
  the membership.
- **Pair wiring.** The organization's door is a wired route
  with a write spec, as the profile is
  (`MESSAGE_PAIR_WIRED_ROUTE_PATTERNS`,
  `api/message-pair.ts:1925-1926`; `storedPathAndNameOf`,
  `:300-329`), so the seeds reach it.

### Rings

Every write of the document rings the seat's organization,
the seat's identity, and the actor:
`membershipEventFor(<organization half>, <identity half>,
actor)` (`api/write-events.ts:38-48`), from either door. A
write on the person's door must not ring the caller's claim
organization, which `writeEventFor` would. Shown pages of
the organization then read their roster again
(ARCHITECTURE.md `## How a change reaches a page`).

### Removal, survival, and the erase

- **By the person** (4a): DELETE on their own door, in any
  state but pending, seated or not.
- **By an organization admin**: DELETE on the
  organization's door, in any state but pending. Call: the
  Members detail offers it, "Remove details", to
  organization admins on a person whose member PII stands,
  behind a confirmation. It replaces the Identities page's
  Remove PII for another person, which stage 4 takes away.
- **A removed seat keeps its member PII** (4a), as it keeps
  its profile. Every member still reads it through
  `memberships/?state=removed`. Restoring the seat
  (`removed` to `accepted`, an organization admin's move,
  `api/memberships.ts:168-169`) writes nothing: the kept
  document is the member's again.
- **The erase of identity PII** (5b): `DELETE
  identities/:id/pii` appends its tombstone and touches no
  member PII. "Each organization's member PII stays until it
  is removed on its own." The person's sign-in ends
  everywhere, as today; each organization still names them
  by what they gave it.

### The fence

`fa_api` reads no superseded pair of a removed member PII.
The fence gains a third erasable case beside its two
(`api/schema-postgres.ts:382-387` the view, `:432-445` the
policy): `name = 'pii' AND left(path, 13) =
'/invitations/'`. The memory twin gains the same case
(`isErased`, `api/backend-buffer-tx.ts:94-114`).

A removal does not reach every copy, and SCHEMA.md says so
today of an invitation's and a sign-up's received pairs.
Two more hold a member PII's text: the accept's received
pair and a member PII PUT's. Both sit in the owner-only
`request` column, which `fa_api` does not read.

The fence is rebuilt only by the seed, so this lands by a
wipe and a re-seed.

## The invitation life

### What an invitation writes

`POST organizations/:id/invitations/`, body `{ email, at,
expiresAt }` (`invitationFields`,
`api/invitations-domain.ts:973-1001`), stays one statement
under the identity-creation hold (`landHoldingAddress`,
`:1249-1262`; `postOrganizationInvitation`, `:1374-1490`).
It lands:

1. the received pair;
2. the pending membership;
3. **the seat's member PII**, pending-era: a genesis where
   the slot holds no pair, else in order on its head, a
   tombstone included;
4. for an address no person holds, the identity
   `{ id, kind: 'person' }`, and **no identity PII** (6b);
5. a password ticket where the person holds no live
   password (`holdsLivePassword`, `:1199-1204`).

`newPersonSiblings` (`:1212-1241`) loses its PII sibling and
its `name` parameter. A pending invitation sent again still
stores nothing (`membershipTransition`,
`api/memberships.ts:236-243`), its member PII included. The
seed's invitation is the same statement (`:1077-1123`) and
writes the same document.

### Who holds an address

Sign-in, the invitation, and sign-up each ask who holds an
address. Today the answer is one read: the identity whose
live identity PII holds it (`holderOf`,
`api/derive-identity-spine.ts:651-656`). Under 6b an invited
person holds no identity PII until they set a password, so
the read has a second source.

Call: **the holder of an address** is

1. the identity whose live identity PII holds it; else
2. the `person` identity whose identity PII was **never
   written** and one of whose seats, in any state, holds a
   member PII with that address.

A tombstone is not "never written": a person who erased
their identity PII is never found again by an address an
organization still holds, so an erased account is never
handed back. Every door that asks uses this one function:
the invitation (`:1404-1406`), the hold's second read
(`landHoldingAddress`), and sign-up (`addressStandingOf`,
`api/sign-up-links.ts:246-267`). Sign-in does not: it
matches live identity PII alone (`identityByEmail`,
`api/authentication.ts:1884-1891`), and a person with none
has no password to check.

Why source 2 is sound. Under an identity whose PII was never
written, every member PII is one an invitation wrote, and
all hold the one address the person was invited by:

- PUT lands only on an accepted seat, and a seat is accepted
  only by a signed-in person, who has set a password, which
  wrote their identity PII;
- pending is frozen;
- a declined, revoked, or removed seat takes DELETE alone.

So no caller can write a chosen address under such an
identity, and the freeze of the identity address
(`putIdentityPii`, `api/routes.ts:2722-2760`) keeps its
reason: an address that finds a person is not editable. The
handler treats two different addresses under one such
identity as the store's fault and throws.

The second source costs reads: for each person with no
identity PII, their seats and each seat's member PII head.
It runs under the hold, where TODO.md's "An invitation's
PII scan grows with every identity" already counts the
first; this unit corrects that entry and does not fix it.

### Sign-in, forgot password, and mail

- **Sign-in** (`authorizePassword`,
  `api/authentication.ts:2022-2047`): unchanged code. An
  invited person who has set no password is not found, and
  takes the unknown-address path: the same 401 after the
  same equalized work (`equalizeFailureTiming`,
  `:1914-1922`). Today they are found and fail the
  credential check with that 401.
- **Forgot password** (`accountHolding`,
  `api/forgot-password.ts:155-169`): unchanged code and
  unchanged answer. It mails only a person with an account
  (`personHasAccount`, `api/sign-up-links.ts:227-236`),
  which an unredeemed invitee is not, under either model.
- **The invitation's mail** (`deliverInvitation`,
  `:1302-1328`): to the address typed, as today. The link
  asks for a name where the person holds no identity PII
  (`lacksName`, `:1127-1131`, which today asks whether the
  held name is empty).
- **Resend** (`postInvitationDelivery`, `:1547-1641`): the
  address is the pending seat's member PII's, which a
  pending seat always holds. Call: where the invitee's
  identity PII is a tombstone, Resend still answers 409
  `the invitee holds no address to send to`
  (`RESEND_NO_ADDRESS`, `:1494`): their sign-in is over and
  a link could not restore it. That 409 tells an
  organization admin the invitee erased their account, as
  it does today.

### Setting the first password

`POST` redemption of a set-password link
(`authorizeSetPassword`, `api/authentication.ts:2366-2442`).
The ticket is `{ identity_id, expires_at }`, named by the
sha256 of its token, and holds no address
(`passwordTicketSibling`, `api/password-tickets.ts:132-154`;
SCHEMA.md `## Secrets`). That stays.

The verdict (`judgePasswordTicket`, `:226-263`) reads the
person's identity PII head and answers one of three:

- **Live, with an address**: live, as today.
- **A tombstone, or live with no address**: `no-address`,
  as today (`:248-255`).
- **Never written**: live, carrying the one address the
  person's member PIIs hold; `no-address` where they hold
  none.

Call: for a person with no identity PII the redemption

- requires a name the name rule accepts (`nameRuling`,
  `:2203-2217`, which then rules by whether identity PII
  exists, not by an empty held name);
- lands one statement of five rows: the received pair, the
  credential, the code, the ticket's DELETE in order on its
  head, and **the identity PII as a genesis**,
  `{ name: <typed>, email: <that address>, phone: '',
  bio: '' }`;
- lands it through the identity-creation hold, reading
  again that the address's holder is this person, and
  answering as a stale attempt where it is not.

A person who holds identity PII gives no name (`the name is
already set`) and lands four rows, as today. The fifth row
of today, "the PII successor where the name was blank"
(`redemptionSiblings`, `:2261-2299`), has no case left: no
door writes an address beside an empty name, and
`putIdentityPii` never empties a name. It goes, with
`piiHeadId` and `pii` on the live verdict where the PII was
never written.

Why the hold. The address was read from a member PII, which
a DELETE can remove once its invitation is revoked. Without
the hold: an organization admin revokes and removes; a
stranger signs up at the freed address and becomes its
holder; the old link then writes a second identity PII with
that address, and sign-in by address has two answers. Under
the hold the redemption and the sign-up queue, and the
second reads the first's result. `landHoldingAddress` is the
mechanism and "Transaction bodies await only row ops" holds:
the password is hashed and the pairs are formed before the
transaction, as `authorizeSetPassword` does today.

Two redemptions for one such person, or a redemption and a
sign-up completion, both write the identity PII genesis at
one slot: one lands, and the other reads again and finds
its ticket superseded or its address held.

### Sign-up

`addressStandingOf` (`api/sign-up-links.ts:246-267`) keeps
its three answers, on the one holder function:

- `free`: no holder;
- `unclaimed { identityId }`: the holder is a person whose
  identity PII was never written. An invitation made them
  and they have proved nothing;
- `account`: any other holder.

`unclaimed` loses `piiHeadId` and `pii`: there is no PII
head to latch. A completion for an unclaimed person
(`signUpSiblings`, `api/authentication.ts:2480-2560`)
writes the identity PII as a genesis where today it writes
a successor in order (`:2496-2510`); the genesis is the
latch. The statement already lands under the hold
(`:2707-2709`).

Sign-up seats its founder, accepted, in that statement
(`:2533-2546`). It also lands the founder's member PII, a
genesis: `{ name: <typed>, email: <the link's address>,
phone: '', bio: '' }`. A founder is a member like any
other, and their organization names them from the first
page.

### What the ticket, the hold, and the no-oracle rule require

- **The ticket holds no address and no name**
  (`api/password-tickets.ts:132-154`). Kept: the address is
  read at redemption from the person's member PIIs.
- **A ticket is refused uniformly**: `unknown`, `spent`,
  `expired`, `superseded`, and `no-address` all answer
  sign-in's 401 (`TicketRefusal`, `:167-169`;
  `tests/api-set-password.test.ts:757`). Kept: a link whose
  address was removed answers that 401 and no other.
- **One person per address.** The hold
  (`fa_identity_creation_hold`,
  `api/schema-postgres.ts:403-407`) serializes every
  statement that creates a person or gives one an address,
  and each reads the holder again inside it
  (`api/invitations-domain.ts:1249-1262`). Kept, and the
  first password joins those statements.
- **No oracle.** An organization admin's surfaces say the
  same of a new address and of an existing account
  (`tests/invitation-surfaces.test.ts:312`). Today the
  invitations view joins the address from identity PII and
  no name on a pending, declined, or revoked row
  (`identityKindJoin`, `:646-659`). After, it joins the
  seat's member PII and reads no identity PII at all, so
  the two cases cannot differ: each pending row holds
  `{ name: '', email, phone: '', bio: '' }`. The row count
  an invitation writes still differs by the identity and
  the ticket; TODO.md's "Invitation timing" stands,
  corrected from three rows to two.

### What an invitee reads

- **The inviter.** `GET
  identities/:id/invitations/:membership-id/inviter` serves
  `{ id, name }` (`getInvitationInviterOnIdentityNest`,
  `:565-593`; `nameReader`, `:525-527`). The name is read
  from the inviter's member PII in the inviting
  organization, where today it is their identity PII's. The
  controller's call keeps it to the name: an invitee is no
  member and reads no member's document. It answers 404
  where the inviter holds no member PII and 410 where it
  was removed, as today for identity PII. A removed inviter
  is still named, since their document stays (4a).
- **Their own identity PII**, for the accept form's fill.
  Today a first-time invitee's `GET identities/<self>/pii`
  is 403 `forbidden: identity has no organization`: the
  route is not in the exemption list
  (`api/api.ts:650-690`). Call: GET on `identities/:id/pii`
  joins that list, and GET alone. With no seat the identity
  fence admits the caller's own identity only, so the read
  stays self-only. PUT and DELETE by a seatless person stay
  403 (`tests/api-pii-tombstone.test.ts:395`); they belong
  to the account page of 1a's later unit.

## The accept step

### The request

Call: the accept stays the one PUT it is,
`PUT identities/:id/invitations/:membership-id`, and its
body gains a key:

```
{ state: 'accepted', at, pii: { name, email, phone, bio } }
```

`pii` is required exactly when the invitee's request names
`accepted`, and refused, 400, on every other membership
request: a decline, and every organization admin's move. A
second request after the accept would leave a seat with no
details between the two; a POST operation would add a
second way to accept. The stored membership is unchanged:
`pii` is no key of it.

`pii.name` must pass the name rule; `email` is a mailbox or
`''`; `phone` and `bio` pass their rules or are `''`
(controller's call: the name is required, the rest
optional).

### The statement

One statement (`landMembership`,
`api/invitations-domain.ts:371-404`; `putMembership`,
`:1796-1901`):

1. the received pair;
2. the membership, `pending` to `accepted`, in order on the
   head the `If-Match` names, as today;
3. the member PII, the member's body, in order on the
   pending-era head; a genesis where the slot holds no
   pair.

Both land or neither does. The validators run before the
transaction. A stale `If-Match` answers as today and stores
nothing, the member PII included.

### The page

`web-app/invitations/index.ts`. Today Accept sends the PUT
at once (`:130-145`). After:

- Accept opens a form in the invitation's card. Call: in
  the card, not a dialog: the page is one column of cards
  and the form belongs to one of them.
- Fields: **Name** (required), **Email**, **Phone**,
  **Bio**. A line says who reads them: the members of that
  organization.
- The fill is the person's own identity PII, read when the
  form opens (word 6: "auto-fills it with the identity PII
  but allows manual override"). A person with none, a 404
  or a 410, is shown empty fields.
- "Accept invitation" sends the PUT with what the form
  holds (`postInvitationAcceptance`,
  `client/invitations.ts:328-359`, which takes the `pii`).
  Cancel closes the form and sends nothing.
- An empty name is refused in the page, and a refused name,
  address, phone, or bio shows the server's words under its
  field.
- The expiry check runs when the form opens and when it is
  sent. A 412 repaints the row as it stands and closes the
  form (`repaintChanged`, `:171-177`).
- A ring repaints the list (`subscribeInvitationChanges`,
  `:97-99`); a repaint keeps an open form and what is typed
  in it.

Decline is unchanged and asks nothing.

## Every reader moved

One join carries the document; every reader takes it from
there. For each: what it reads today, what after, and what
is left with no caller.

### The roster join

`identityKindJoin` (`api/invitations-domain.ts:623-672`)
joins onto each membership of the organization nest:
`identity_kind`; `identity_pii`, `'held'` or `'absent'`
(`:646`); `invitee_name` on accepted and removed rows
(`:649-656`); `invitee_email` (`:657-659`); and the
profile. The name and address are identity PII's, read in
the seat's transaction (`seatedIdentityPiiHistories`,
`:692-699`).

Call: after, the join carries one key in their place:
**`pii`, the seat's member PII, whole**, on every row whose
member PII head is a live PUT, and absent otherwise. It
rides all three reads: `getOrganizationInvitations`
(`:799-811`), `selectOrganizationMemberships` (`:815-848`),
and `getInvitationOnOrganizationNest` (`:851-892`). The
heads are read in the seat's transaction, as the profiles'
are (`seatedProfileHeads`, `:706-723`).

- Word 2 holds: the join serves the document whole or not
  at all, to the callers its own GET admits. `memberships/`
  rows are accepted or removed, which every member reads;
  `invitations/` rows are pending, declined, or revoked,
  which an organization admin alone reads.
- Word 1 holds: every member reads a co-member's name,
  address, phone, and bio.
- `identity_pii`, `invitee_name`, and `invitee_email` leave
  `MembershipReadEntity` (`shared/types.ts:1440-1447`).
  `seatedIdentityPiiHistories` has no caller and goes.

### Server readers

- **Member names** (`memberNamesOf`,
  `api/member-names.ts:25-57`; `personNamesOf`, `:77-87`):
  today `invitee_name` (`:81`); after, `pii.name`. A seat
  with no member PII has no name, as a seat with no
  `invitee_name` has none today. The organization QUERY and
  the work-order QUERY read through it and change nothing
  else.
- **Membership search** (`membershipSearchFields`,
  `api/membership-search.ts:93-119`): today `invitee_name`
  and `invitee_email` (`:106-107`); after, `pii.name` and
  `pii.email`. Call: a search matches the name and the
  address, as today; phone and bio are read, not searched.
- **The inviter's name** to an invitee: under "What an
  invitee reads".

### Client readers

- **The member map** (`getSeatedHumanMembers`,
  `client/members.ts:149-173`): today one `GET
  identities/:id/pii` for each seat the join says holds
  PII, whoever reads, five of six refused for a plain
  member (TODO.md `:1274-1293`). After, no request: each
  `HumanMember` takes its PII from the join in
  `buildHumanMemberMap` (`:112-133`), in one pass, with no
  `{ deleted: true }` placeholder (`:127`).
  `getSeatedHumanMembers` has no reason left and goes; its
  callers (`getMembers`, `client/members-union.ts:66-68`;
  `getHumanMemberMap`, `client/members.ts:175-184`) call
  `buildHumanMemberMap`.
- **`membershipReadName`** (`client/members-union.ts:
  136-142`): today `invitee_name`; after, `pii.name`, and
  `MEMBER_WITHOUT_PII_NAME` where the row carries no `pii`
  or an empty name.
- **`humanMemberName`** (`:146-151`): today identity PII's
  name where the PII GET answered, else the roster's. After,
  the member's `pii()` alone, which is the roster's. Its
  second branch goes. The sibling's address reader, which
  falls back from identity PII to `invitee_email`, reads
  `pii()` alone the same way.
- **`memberName`** (`:153-166`) and **`getMemberMap`**
  (`:115-128`): unchanged.
- **The detail read** (`getHumanMember`,
  `client/members.ts:247-282`): today the membership, the
  profile, and `GET identities/:id/pii`. After, the
  membership, the profile, and the member PII on the
  organization's door, kept for its latch as the profile's
  is; `HumanMemberDetail` (`:240-245`) carries a
  `piiLatch` beside `profileLatch`.
- **`putMemberPii`** (`:310-328`): today `PUT
  identities/:id/pii`, sending back the address it holds.
  After, PUT on the organization's door with the four
  fields and the latch. The address pinning goes.
- **`sentViewOf`** (`client/invitations.ts:115-135`):
  today `invitee_email`; after, `pii.email`.

### Pages

- **Members list** (`HumanMemberRowPresenter.buildRow`,
  `web-app/app/presenters/member.ts:49-102`): name and
  address, from member PII through `humanMemberName` and
  `pii()`.
- **Member detail** (`web-app/app/presenters/
  human-member-detail.ts:89-98`, `:134`, `:163`,
  `:282-287`, `:338-340`): name, address, phone, and bio
  from member PII, drawn for every reader. The sibling
  hides the Phone and Bio rows from a plain member reading
  a co-member, because identity PII refuses them; member
  PII does not, and the operator's words are "members
  should be able to see each other's bio and phone number".
- **Edit form** (`saveHumanMember`,
  `web-app/members/member-panel.ts:756-834`): today the
  profile PUT, then `putMemberPii` to identity PII with
  `{ name, phone, bio }` (`:807-812`). After, the profile
  PUT, then the member PII PUT with all four. The Email
  field is an input. `changedFields`
  (`web-app/app/human-save-words.ts:19-54`) counts `email`
  among the contact fields. The sibling offers Edit to
  organization admins alone, and word 7 makes it theirs.
- **Command palette** (`humanMemberToSearchItem`,
  `web-app/app/command-palette.ts:233-251`;
  `membershipToSearchItem`, `:255-269`; the index,
  `:330-345`): names through the two readers above; the
  index sends no PII request.
- **Workbox** claims and History
  (`web-app/app/presenters/workbox-detail.ts:491`, `:798`;
  `web-app/workbox/work-order-box.ts:679`), **chat**
  (`web-app/app/presenters/workbox-chat.ts:76`;
  `web-app/workbox/work-order-chat.ts:85`), the **inbox**
  (`web-app/app/workbox-inbox-rows.ts:52`), **project score
  history** (`web-app/app/presenters/
  project-score-history.ts:136`;
  `web-app/projects/project-panel.ts:966`, `:1010`), **flow
  statistics** (`web-app/app/flow-stats.ts:40`, `:75`), and
  **ideas** (`client/ideas.ts:119`, `:150`, `:170`): each
  reads `getMemberMap` and names through `memberName`. No
  line of theirs changes; the name they paint is member
  PII's.
- **Flow designer** (`web-app/flows/detail.ts:1656`;
  `web-app/app/presenters/flow-designer-view.ts:202-215`)
  and the **dashboard** (`client/admin.ts:99`): each reads
  `getHumanMembers` and `humanMemberName`. No line changes.
- **An organization admin's invitations list**
  (`web-app/app/presenters/invitation-list.ts:206`): the
  address, from `pii.email` through `sentViewOf`.
- **An invitee's card** (`web-app/invitations/index.ts:
  65-80`): the inviter's name, as served.

A former member still reads "Former member"
(`FormerMember.name`, `shared/types.ts:917-919`). 4a keeps
the document that could name them; whether a page does is
a TODO.md entry, not this unit.

### Mail, and the token's name

- **Mail.** No mail names a person, the inviter, or the
  organization (ARCHITECTURE.md `:1206-1212`), today or
  after. Addresses: the invitation, the address typed;
  Resend, the pending seat's member PII (stage 3); forgot
  password, identity PII; sign-up, the address typed.
- **The token's `name` claim** (`nameFor`,
  `api/authentication.ts:466-485`) is identity PII's name,
  and the sidebar chip paints it
  (`web-app/app/sidebar-member.ts:18-27`). Call: unchanged.
  The claim names the person to themself, on a token that
  can name any of their organizations; a second source or a
  fallback would be the thing this unit removes.

## Identity PII closed

### The rule after

`GET`, `PUT`, and `DELETE identities/:id/pii` answer the
path's identity and no one else. Every other caller is 403,
an organization admin of the person's only organization
included. The product itself still reads and writes it for
the person: sign-in, the token's name, forgot password,
the first password, and sign-up. The operator reads every
pair by SQL as `fa_owner`, which is all "except for system
operator" means (the controller's call).

### Each path that reaches it today

1. **An organization admin's GET, PUT, and DELETE.**
   `authorizeIdentityPii` admits `self`, then any caller
   holding `admin` (`api/request-auth.ts:191-193`). The
   `admin` branch goes. Nothing replaces the read; the
   write is replaced by the member PII's PUT and DELETE.
2. **The shared-member write.** `MEMBER_DETAIL_WRITES`
   (`api/api.ts:449-451`) holds `PUT identities/:id/pii`
   alone, so that an organization admin edits a person
   seated elsewhere too. Call: the set goes, with the
   clause that reads it (`:871-893`), since an empty set is
   dead code. An organization admin's write of an identity
   seated in another organization is then 403 on every
   route, as it is today on every route but this one.
3. **The presence join.** `identityPiiJoin`
   (`api/routes.ts:4064-4075`) serves `pii: 'held'` or
   `'absent'` on `GET identities/` (`:4078-4108`) and `GET
   identities/:id` (`:4114-4127`), both an organization
   admin's. It goes: whether a person holds identity PII is
   theirs to know. Both routes then serve the stored
   identity alone. `IdentityReadEntity.pii` and
   `PiiPresence` (`shared/types.ts:495-497`) go.
4. **The roster join, the names, and the search** (stage
   2, above).
5. **The inviter's name to an invitee** (stage 2).
6. **An invitation's own write**: the address-only
   identity PII an organization admin's request creates
   (`newPersonSiblings`, `:1212-1241`). Removed by 6b
   (stage 3). Word 7 covers it: an organization admin
   writes member PII only.
7. **Resend's read of the address** (`:1584-1589`).
   Replaced by the seat's member PII (stage 3). Resend
   still learns whether the invitee's identity PII is a
   tombstone, and says so by its 409, as today.
8. **The Members page**: the member map's and the detail's
   PII GETs, and the Edit form's PUT (stage 2).
9. **The Identities page**, an organization admin's:
   `getIdentityRoster` (`client/identities.ts:114-134`)
   and `getIdentity` (`:46-57`) read each person's identity
   PII; the detail shows it
   (`web-app/app/presenters/identity-detail.ts:79-118`);
   the list names by it (`identity-list.ts:40-52`); and
   Remove PII erases it (`deleteIdentityPii`,
   `client/identities.ts:184-194`;
   `web-app/identities/identity-panel.ts:337-354`). Call:
   after, the page names each person by their member PII,
   from the roster; it draws the personal-information card
   and Remove PII on the caller's own identity alone, from
   their own identity PII. `removeFailedWords`' 403 branch
   (`identity-panel.ts:329-335`) has no case and goes. The
   page itself stays an organization admin's (1a).

### What stays outside, by 1a

1a: "'identities/:id is always private' reaches the PII
document in this unit; the Identities page and an
organization admin's revocation of a member's password and
sessions are a later unit." So after this unit an
organization admin still:

- lists co-members' identities and reads each one's kind
  (`GET identities/`, `GET identities/:id`);
- revokes a co-member's password credential, which ends
  their sessions (`PUT identities/:id/credentials/:cid`;
  `tests/api-set-password.test.ts:1499`);
- reads and writes the other `identities/:id/…` documents
  the `admin` rows admit, for a person seated in their
  organization alone.

And a person still lacks two things of their own:

- A plain member's `GET identities/<self>` is 403, since
  `/identities/:id` has no member row
  (`api/authorization.ts:159-179`), yet the sidebar chip
  sends every person there (`sidebarMemberNavigation`,
  `web-app/app/sidebar-member.ts:9-16`). Call: not opened
  here. It is the account page's read, and the account page
  is the later unit.
- A person with no seat cannot PUT or DELETE their own
  identity PII: the organization fence refuses them.

TODO.md records all of it in one entry, in `## Eventually`:

> `identities/:id` answers its identity alone. Member PII
> closed `identities/:id/pii` to everyone but its person
> (`docs/superpowers/specs/member-pii-design.md`, pick 1a).
> The rest of `identities/:id` is still an organization
> admin's for a co-member: the Identities page lists them
> and reads each one's kind, and an organization admin
> revokes a co-member's password, which ends their
> sessions. A person lacks their own: a plain member's
> `GET identities/<self>` is 403 while the sidebar chip
> links there, and a person with no seat cannot write or
> erase their own identity PII. Decide first what an
> organization admin keeps to end a member's reach, since
> removal already ends it at the next mint. Oracle: every
> `identities/:id/…` route answers the path's identity,
> plain or seatless, and no one else; the sidebar chip
> opens a page its person can read; and an organization
> admin ends a member's reach through a document of the
> organization's own.

## Seed, wipe, and re-seed

- **Mock data.** Each human seat lands a member PII through
  the organization's door's own handler, as each profile
  does (`api/mock-data.ts:751-778`): twelve seats, eleven
  people with Tony Stark at two organizations
  (`seatOrganizationsOf`,
  `api/mock-data/seed-message-pairs.ts:1274-1280`). The body
  is the person's seeded PII (`humanMemberPiiSeedBody`,
  `:611`). Call: Tony Stark's seat at the second
  organization differs in `phone` and `bio`, as his title
  differs there (`organizationAdminTitleAt`,
  `api/mock-data/members.ts:19-29`), so the walk sees two
  documents for one person; his name is the same at both.
- **The seeded invitation** (Stark invites Riley Okafor,
  `api/mock-data.ts:797`) writes the pending-era member PII
  in its own statement. Riley keeps his identity PII: he is
  a seeded account, and his accept form fills from it.
- **Bootstrap.** The one seat lands its member PII
  (`api/mock-data.ts:1405-1431`), from
  `bootstrapCurrentMemberPiiBody`.
- **The count.** `EXPECTED_MESSAGE_PAIR_COUNT`
  (`tests/mock-data-pairs.test.ts:181`) is 2585 today and
  gains thirteen: twelve seats and the invitation's
  sibling. The red test names the number.
- **A wipe and a re-seed are required.** The fence gains a
  case and only the seed rebuilds it; every seat owes a
  document no stored seat holds; and stored invitees hold
  an address-only identity PII no door makes after stage 3.
  There is no migration and none is wanted: no tenant's
  data exists.
- **Locally** every `./bin/deploy --local` and
  `./bin/develop` seeds a fresh database.
- **On Render**, once, after both units land, by the
  operator: save a new `FA_JWT_HMAC_SIGNING_KEY` in the web
  service, then `./bin/deploy --render TOKEN --commit SHA
  --postgres mock-data` (AGENTS.md, Operator seed and
  wipe). No subagent runs it.

## Stages

Call: four features on the one branch, each squashed to one
commit and each leaving the product whole and Layer 1
green. The map proposes three; 6b is a fourth. It reworks
the first password, sign-up, the holder of an address, and
Resend, a different risk from deleting an authorization
branch, and it cannot land before the readers move, since
the invitations list reads the address it stops writing.

1. **Add the member PII document.** The document, its
   validator, both doors, the fence's third case and its
   memory twin, the invitation's pending-era write beside
   the identity PII it still writes, the accept's statement
   and form, the seatless self-read, the founder's document
   at sign-up, and the seeds.
   *At its end:* every pending invitation holds the typed
   address in member PII; every seat accepted, founded, or
   seeded holds a member's document; an invitee is asked
   for their details. Pages still name people by identity
   PII, so a person who overrides their name at the accept
   sees the old one on the roster until stage 2.
2. **Read a member by their member PII.** The join's `pii`
   key, the names, the search, the member map, the Members
   list, detail, and Edit form, the palette, the
   invitations list's address, and the inviter's name.
   *At its end:* everything an organization shows of a
   member is that seat's member PII, and a page sends no
   identity PII request for anyone but its reader. The
   route still admits an organization admin, and the
   Identities page still uses it.
3. **Write no identity PII for an invitee** (6b). The
   invitation's statement, the holder of an address, the
   first password under the hold, sign-up's standing, and
   Resend's address.
   *At its end:* an invited person holds identity PII from
   the moment they set a password and not before; no
   request of an organization admin writes any.
4. **Keep identity PII to its person** (1a).
   `authorizeIdentityPii`'s `admin` branch,
   `MEMBER_DETAIL_WRITES`, the presence join, the Identities
   page, and the Members detail's Remove details.
   *At its end:* the rule of "Identity PII closed" holds on
   every route and page.

## Goals

- One member PII document per human seat, written at the
  accept and tailored by the person or an organization
  admin (words 5, 6, 7).
- Every member reads a co-member's member PII, whole
  (words 1, 2).
- Identity PII answers its person alone over HTTP (word 4,
  1a), and no organization admin's request writes it
  (word 7, 6b).
- A removed seat keeps its document and the person can
  remove it (4a); erasing identity PII touches no member
  PII (5b).
- A plain member's page sends no request it is refused.

## Non-goals

- A page where a person edits or removes their own member
  PII after the accept (question 1; TODO.md `## Next`).
- The Identities page as an account page, a plain member's
  read of their own identity, and an organization admin's
  revocation of a member's password and sessions (1a's
  later unit).
- Naming a former member by the document their seat keeps.
- A verified change of a person's sign-in address (TODO.md
  `:2535`).
- Member PII for AI and service seats.
- The organization's name served to an invitee
  (`getInvitationOrganizationOnIdentityNest`, `:530-559`):
  a projection of a document that is not PII, left as it
  stands.
- A migration of stored data.

## Anti-goals

- No fallback from member PII to identity PII, anywhere. A
  seat with no member PII reads "Member without PII".
- No partial member PII: no join, read, or search serves
  some of its keys (word 2). The inviter's name is the one
  named exception, and it is the controller's.
- No address in a ticket, a link, or a log.
- No route by which an organization admin learns whether a
  typed address already has an account.
- No second accept door and no accept that lands without
  its details.
- No resurrection: an address an organization holds never
  restores an erased identity's sign-in.

## Constraints

- **Tenancy.** The organization rides the verified claim.
  The organization's door is behind the organization fence;
  the person's door is self-only and reaches one seat by
  its full name.
- **Foreign ids 404; foreign paths 403.** The list under
  "What each caller is answered" is the whole of it.
- **Follow the RFCs.** 404 never written, 410 removed, 412
  stale, 428 unconditioned, 409 for a seat state that
  refuses the write.
- **Transaction bodies await only row ops.** Validators,
  the name rules, the hash, and pair forming run before
  each statement: the accept's, the invitation's, and the
  first password's under the hold.
- **Required env is never logged.** This unit reads no
  environment and logs no address, name, or token.
- **The `fa_api` fence.** One added case, in the view, the
  policy, and the memory twin; landed by the seed alone.
- **PII removal is a tombstone.** A member PII's DELETE is
  a bodyless head; the fence hides what precedes it.
- **A document is served whole or not served.**
- **One write, one statement.** A seat's state and its
  member PII land together at the accept and at sign-up; an
  invitation and its address land together.

## Approaches considered

### The document

- **A member PII document per seat, beside the profile.**
  Chosen: pick 2a, and word 5 is its reason.
- **One PII document with per-organization overrides
  inside it.** Refused: an organization would be served
  part of a document (word 2), and an organization admin
  would write a person's own (word 7).
- **Member PII where written, identity PII where not.**
  Refused: two sources for one name, and a private document
  read by other people (word 4). It is what the tree does
  today with `invitee_name`.
- **`organizations/:id/members/:id/pii`** (word 3's path).
  The operator picked 2a over it: the seat's documents sit
  under its membership id, and no `members/` collection
  exists.

### Finding an invited person without identity PII

- **Two sources for the holder of an address.** Chosen.
  It adds reads and one freeze, and no document.
- **An index document, address to identity.** Refused: a
  second place an address lives, with its own removal and
  its own fence case.
- **No identity until the first password.** Refused: the
  membership is named by the identity, and so is the
  ticket; both would need a second key.
- **Keep the address-only identity PII** (6a). The operator
  picked 6b.

### The accept

- **A `pii` key on the membership PUT.** Chosen: one
  request, one statement, one door.
- **The PUT, then a member PII PUT.** Refused: a seat with
  no details between the two, and a failure after the
  first leaves it so.
- **A `POST …/acceptance` operation.** Refused: a second
  way to accept beside the PUT every other transition uses.

### Staging

- **Four features, one branch.** Chosen, above.
- **The map's three**, 6b folded into the closing. Refused:
  one commit would both rework the first password and
  delete the organization admin's access, and a red test
  would not say which.
- **One feature.** Refused: no point between first commit
  and last at which the product is whole.

## Collisions with member-profile-read

That unit builds first. Each line is what it leaves and
what this unit does to it.

1. **The roster join.** It joins the profile on every
   roster read and keeps `ProfileJoin`'s `'omitted'` for
   `memberNamesOf`. This unit replaces the three identity
   PII keys in the same function and leaves the profile's
   join alone.
2. **The address reader** it adds beside `humanMemberName`
   reads identity PII's address, else the roster's
   `invitee_email`. This unit gives it one source, `pii()`.
3. **Phone and Bio rows.** It draws none for a plain member
   reading a co-member. This unit draws them for every
   reader; its presenter condition, its tests of the hidden
   rows, and its walk cases G49 and G50 flip.
4. **The viewer's role in the panel**, which it passes in
   to gate Edit and Remove
   (`buildMemberReadonlyActions`,
   `web-app/app/presenters/member-detail-chrome.ts:108-121`),
   stays; this unit adds Remove details behind the same
   gate.
5. **`saveHumanMember`.** It drops `team_dimensions` from
   the profile the save sends. This unit changes the save's
   second write in the same function.
6. **The `profile` carve-out** in `isPermitted`, which it
   deletes. This unit adds none.
7. **Its TODO entries.** It amends "A plain member's page
   asks for PII it is refused"; this unit closes it. It
   adds "A plain member edits their own contact details" to
   `## Next`; this unit corrects it. It adds "Offer Invite
   and Add member only to organization admins"; untouched.
8. **The whole-document rule** it writes into
   ARCHITECTURE.md `## A response is one unit`. This unit
   adds the member PII to what the rule covers and names
   the inviter's name as its exception.
9. **The tier counts.** It leaves `{ member: 138, admin: 33,
   none: 5 }` (`tests/api-documentation-tier.test.ts:44`,
   which reads `{ member: 137, admin: 34, none: 5 }` on
   master). This unit adds six operations: GET on the
   organization's door and three on the person's are
   `member`; PUT and DELETE on the organization's door are
   `admin`.
10. **The wipe.** Its re-seed and this unit's are one, on
    Render, after both.

## Verification

Layer 1 for each stage; Layer 2 before the walk. Names are
today's; a behaviour is what each pins after.

### Tests that flip

Stage 1:

- `tests/api-invitation-address.test.ts:610` 'an invitation
  to a new address lands one statement': the statement
  holds the seat's member PII too. `:740` 'that link with a
  name, then sign-in, then Accept, makes a member the
  roster names': the accept sends `pii`.
- Every test that accepts with `{ state: 'accepted', at }`
  on the identity nest sends `pii`
  (`tests/api-memberships.test.ts`,
  `tests/api-invitations-fence.test.ts`,
  `tests/adapters-invitations.test.ts`,
  `tests/pin-invitation-client-rehome-parity.test.ts`, and
  the browser files that accept).
- `tests/api-sign-up.test.ts`: a redemption lands one more
  row, the founder's member PII.
- `tests/pg-fence.test.ts`,
  `tests/ledger-fence-memory.test.ts`: three cases.
- `tests/mock-data-pairs.test.ts:181`: the count.
  `tests/mock-data-valid.test.ts`: every seeded human seat
  holds a valid member PII.
- `tests/api-documentation-tier.test.ts:44`: the counts.

Stage 2:

- `tests/invitation-surfaces.test.ts:312` 'every surface an
  organization admin reads says the same…': pinned on `pii`.
  `:450` 'the memberships view still joins the name…': it
  joins the member PII whole. `:642` 'the address joined is
  the live one…': it is the seat's.
- `tests/invitation-pii-read-transaction.test.ts`: the join
  reads member PII heads in the seat's transaction.
- `tests/api-memberships-query.test.ts`,
  `tests/api-organization-query.test.ts`: a match is on the
  member PII's name or address.
- `tests/api-invitation-names.test.ts:572-823`: each
  inviter case reads the inviter's member PII.
- `tests/adapters-members-union.test.ts` `:275`, `:331`,
  `:366` 'a plain member's map names a co-member from the
  roster', `:393`; `tests/adapters-members.test.ts`;
  `tests/command-palette-search.test.ts`;
  `tests/presenter-member-detail.test.ts`;
  `tests/members-detail-reduce.test.ts`: PII comes from the
  join; no PII request is sent.
- Fixtures that hand a roster row `invitee_name` or
  `identity_pii` hand it `pii`: `tests/adapters-work-orders`,
  `tests/api-work-order-claim-assignment`,
  `tests/api-work-orders-create`, `tests/work-order-twin`,
  `tests/workbox-inbox`, `tests/presenter-workbox-detail`,
  `tests/presenter-record-detail`,
  `tests/request-header-states`, `tests/drift-roster`.
- `tests/browser/member-address.test.ts:164-248`: the Edit
  form's address is an input and saves to member PII.
  `tests/browser/member-save-conflict.test.ts:604`,
  `tests/browser/membership-profile.test.ts`,
  `tests/browser/removed-pii.test.ts`: the second write and
  the removed case are member PII's.

Stage 3:

- `tests/api-invitation-address.test.ts:610`: no identity
  PII row. `:831`, `:877`: the notice and the ticket are
  chosen as today.
- `tests/api-set-password.test.ts`: `:855` 'a blank name is
  required and lands' lands the identity PII genesis;
  `:931` 'a named identity refuses name' is a person with
  identity PII; `:981`, `:1007`, `:1030`, `:1047`, the
  races between the verdict and the statement, are races on
  the member PII and the genesis; `:1071` 'three attempts
  each raced answer 409…'; `:1423` 'the redemption lands
  the same four rows…' is five for a first password.
- `tests/password-tickets.test.ts:312` 'a ticket for an
  identity with no live address is no-address': the
  verdict's three cases.
- `tests/api-invitation-resend.test.ts`: the address is the
  seat's; the 409 is a tombstoned invitee's.
- `tests/identity-creation-hold.test.ts`,
  `tests/pg-races.test.ts`: two invitations to one new
  address make one person, found through member PII.
- `tests/api-sign-up.test.ts:1001-1057`,
  `tests/sign-up-links.test.ts`,
  `tests/api-sign-up-request.test.ts`: `unclaimed` is a
  person with no identity PII.
- `tests/api-identities-create.test.ts`,
  `tests/drift-identities.test.ts`,
  `tests/head-reads-identity.test.ts`,
  `tests/address-normalization.test.ts`,
  `tests/address-shape.test.ts`: an invited person's
  address is asserted on their member PII.

Stage 4:

- `tests/api-identities.test.ts`: `:270` 'admin GET reads
  another identity nested pii' is 403; `:301` 'an admin
  writes another identity pii' is 403; `:322`.
- `tests/api-identity-fence.test.ts`: `:969` 'an
  organization admin makes each member detail write' has no
  such write; `:994` "an organization admin edits a shared
  member's details" edits her member PII in their own
  organization and nothing of hers elsewhere; `:930`,
  `:1038`, `:1058`.
- `tests/pii-address-freeze.test.ts:138`, `:152`: an
  organization admin is refused before the freeze.
- `tests/api-pii-tombstone.test.ts:440` 'a removed PII
  reads absent on its identity…': no read serves presence.
- `tests/browser/identities.test.ts`,
  `tests/presenter-identity-detail.test.ts`: the card and
  Remove PII are the caller's own.

### New pins

The document:

- A PUT lands on an accepted seat and answers the stored
  four keys; a stored body holds no `id`.
- Each state's row of the table, for each of the three
  readers and both writers.
- A pending seat's member PII refuses PUT and DELETE from
  both doors, 409.
- A PUT with an empty name is 400; each refused name,
  phone, and bio is 400; a non-mailbox address is 400.
- An AI seat and a service seat take none: GET 404, PUT
  409.
- PUT with no precondition is 428; a stale tag is 412;
  DELETE of one never written is 404 and of one removed is
  204 with nothing appended.
- GET of a removed document is 410, and `fa_api` reads no
  pair that precedes the removal, on Postgres and on the
  memory backend.
- Each line of "What each caller is answered".
- A former member with no seat anywhere reads and removes
  their own, and cannot replace it.
- A write on the person's door rings the seat's
  organization and not the caller's claim organization.
- Erasing identity PII leaves every member PII of that
  person as it was (5b).
- Removing a member (`accepted` to `removed`) leaves their
  member PII readable by every member (4a); restoring them
  serves it again and writes nothing.

The invitation and the accept:

- An invitation lands the pending-era member PII in its
  statement, for a new address and for an account alike.
- A removed member invited again holds the pending-era
  document over the kept one.
- A pending invitation sent again writes no member PII.
- An accept with no `pii` is 400 and stores nothing; a
  decline, a revocation, and a removal that send `pii` are
  400.
- An accept lands the seat and the member PII in one
  statement; a stale `If-Match` lands neither.
- A seatless invitee reads their own identity PII, 200; is
  refused another's, 403; and is refused a PUT of their
  own, 403.
- The accept form fills from identity PII, sends what is
  typed, refuses an empty name in the page, and keeps what
  is typed across a repaint (browser).
- A sign-up's founder holds a member PII of the typed name
  and the link's address.

6b:

- An invitation to a new address writes no pair at the
  person's identity PII.
- A second invitation to that address, from the same or
  another organization, seats the same person.
- A first password writes the identity PII with the typed
  name and the invited address, in the redemption's
  statement.
- A first password with no name is 400 and leaves the link
  live.
- After the invitation is revoked and its details removed,
  the link answers sign-in's 401 and stores nothing.
- With that removal and a sign-up at the same address
  raced against the redemption, one identity holds the
  address (Postgres).
- An erased person invited again at their old address is a
  new person; the erased identity's sign-in stays over.
- An invited person who has set no password is answered
  sign-in's 401 and forgot password's 202 with no mail.
- Resend mails the pending seat's address.

The closing:

- An organization admin's GET, PUT, and DELETE of a
  co-member's identity PII are each 403, for a person
  seated in their organization alone too.
- `GET identities/` and `GET identities/:id` serve no `pii`
  key.
- A member map's read sends no `identities/…/pii` request,
  for a plain member and for an organization admin.
- The Members detail offers Remove details to an
  organization admin and not to a plain member; it removes
  the member PII and the member reads "Member without PII"
  (browser).
- The Identities page draws the personal-information card
  on the caller's own identity alone (browser).

### The walk

TEST-PLAN.md gains cases, numbered after the sibling's G50:
an invitee overrides their name at the accept and the
roster shows it; Tony Stark's phone differs between his two
organizations; an organization admin edits a member's
address on the Members page; a plain member reads a
co-member's phone and bio; an organization admin removes a
member's details; a person erases their identity PII and
each organization still names them.

## Documents this unit changes

- **API.md.** `## Dispatch order` item 6 (`:88-120`): the
  identity fence without `MEMBER_DETAIL_WRITES`, and
  identity reads without `pii`. `## QUERY` (`:466`): what
  the memberships QUERY matches. `## Compositions worth
  knowing`: the invitation (`:628-705`), its statement and
  its 409 row; where PII is stored (`:758-781`); the text
  rules' doors (`:907-918`); the organization nest's joins
  (`:1026-1042`); the first password (`:1232-1248`); sign-up
  (`:1276`); and a new composition, Member PII, with the
  state table and both doors.
- **ARCHITECTURE.md.** `## Tenancy` (`:965-1076`): what an
  organization admin edits of a member, and the
  shared-member paragraph. `## Identity and memberships`
  (`:1078-1371`): the two documents; the joins
  (`:1078-1121`); the views (`:1123-1143`); the invitation's
  statement, hold, ticket, and mail (`:1170-1212`); Resend
  (`:1214-1244`); the address freeze and why the member
  PII's address is free (`:1292-1312`); sign-up
  (`:1345-1366`); the identity nest (`:1368-1371`).
  `## A response is one unit` (`:1418`): the rule covers
  member PII; the inviter's name is its exception.
- **SCHEMA.md.** `## Secrets` (`:223-253`): what a ticket's
  redemption reads. `## The fence` (`:293-300`): three
  cases. `## PII removal is a tombstone` (`:335-366`): who
  removes which document, what the erase leaves, and the
  two received pairs a removal does not reach. `SCHEMA.svg`
  is regenerated (`./bin/test schema`).
- **TEST-PLAN.md.** AA2 and AA3; Zero-membership landing;
  Forgot password and set-password; Sign-up; Members list;
  Membership invitations; Member panel — Human; and the
  Identities cases G45 and G46, whose Remove PII is the
  caller's own. The new walk cases above.
- **AGENTS.md**, `## Invariants that bite`, Foreign ids
  404; foreign paths 403: a co-member's identity PII is
  403, as a foreign identity's is.
- **Generated API documentation**: regenerated; `./bin/test
  api-docs` checks it.
- **`docs/superpowers/plans/member-pii.md`**: the plan.

## TODO.md

Closed:

- "A plain member's page asks for PII it is refused"
  (`:1274`), by stage 2: a member map sends no PII request.
- "Roster map mints `{ deleted: true }` before the PII
  fill" (`:3687`), by stage 2.
- "No route removes the PII of an invitee who never signed
  in" (`:2409`), by stage 3: such an invitee holds no
  identity PII, and an organization admin removes the
  seat's member PII once the invitation is revoked.
- "A sign-up for a named person with no password and no
  seat latches nothing of their credentials" (`:3332`), by
  stage 3: no person holds identity PII before a password,
  and the genesis is the latch.
- "A shared person's PII names its last writer" (`:1690`),
  by stage 4: a person's identity PII is written by them
  alone, and a member PII by its organization's own.
- "The last organization holds a shared person alone"
  (`:2557`), by stage 4: no organization admin erases
  identity PII.

Corrected:

- "Unify the three member kinds" (`:182`): a human is the
  membership plus its member PII (`pii`), not `invitee_name`
  and `invitee_email`.
- "Gate the PII PUT on a live identity document" (`:524`):
  the roster views leave its list of readers.
- "A removed member invited again leaves their chat
  messages unnamed" (`:838`): stands; its seat's kept
  document is replaced by the pending-era one.
- "Delete a pending invitation after `expires_at`"
  (`:1702`): what an expired invitation leaves is the
  identity and the seat's member PII; and such an
  invitation must be revoked before its details can be
  removed.
- "An invitation stores an address nobody has proved"
  (`:1733`): it stores the identity and the address in the
  seat's member PII, and no identity PII.
- "Invitation timing" (`:1743`): two more rows, not three.
- "A person's stored PII holds an `id` from one door and
  none from two" (`:1816`): the doors that store four keys
  are the first password and sign-up.
- "A rename does not reach an invitee's open card"
  (`:2072`): the inviter's name is their member PII's, and
  its write rings the organization.
- "Offer Remove PII only while the PII exists" (`:2093`):
  the button is the caller's own.
- "An invitation's PII scan grows with every identity"
  (`:2229`): the scan also reads each never-written
  person's seats and member PII heads, and a first password
  joins the hold's queue.
- "Who may act for a shared member is the operator's to
  open" (`:2444`): the PII sentence and question (c) go,
  answered no by words 4 and 7; (a) and (b) stand, and the
  oracle names the test alone, since the set is gone.
- "A verified change of a person's address" (`:2535`): the
  Members detail edits the member PII's address, which
  signs nobody in; the identity's stays frozen.
- "Operable" (`:294`): an archive never holds a removed
  member PII either.
- The sibling's "A plain member edits their own contact
  details": the door is
  `identities/:id/invitations/:membership-id/pii`; the
  entry is the page, and it covers removal and a former
  member's seat.

Added, in `## Eventually`:

- "`identities/:id` answers its identity alone", as written
  under "What stays outside, by 1a".
- "A former member reads by the name their seat keeps."
  4a keeps a removed seat's member PII, and every member
  reads it, yet chat and History paint "Former member"
  (`FormerMember.name`, `shared/types.ts:917-919`). Oracle:
  the operator rules whether a former member is named; if
  so, a message of theirs reads by their kept name, and
  "Former member" where they removed it.

## Left to the builder

- Names: the module (beside `api/membership-profile.ts`),
  the route pattern constant, the handlers, and the client
  verbs. `MemberPii` (`shared/types.ts:624-633`) names the
  identity PII read today; after stage 2 a `HumanMember`'s
  `pii()` is member PII from the join and holds no message,
  and the caller's own identity PII read needs its own
  type. `getMemberPii` (`client/identities.ts:141-168`)
  reads identity PII and loses its presence parameter in
  stage 4. A rename is its own commit before the squash.
- The words of each new refusal, in the voice of the
  profile's (`unacceptedProfileRefusal`,
  `SERVICE_SEAT_PROFILE_REFUSAL`,
  `api/membership-profile.ts`): the pending freeze, the
  accept with no `pii`, and `pii` on another request.
- Whether the person's door is wired or forms its own
  pairs, as the membership's PUT does; the event is fixed
  above either way.
- The shape of the holder read: one function, two sources,
  called by the invitation, the hold, and sign-up.
- What `deno check` and a grep find with no caller after
  each stage, beyond those named: candidates are
  `deriveIdentityPiiOf`, `identityPiiHistories`, and
  `identityPiiFromHistories`
  (`api/derive-identity-spine.ts:161-213`), and
  `contactFailedWords`' cases.
- The accept form's markup and classes, from
  DESIGN-SYSTEM.md, with no inline style; the line that
  says who reads the details.
- The exact tier counts and the seed's pair count, from
  their red tests.
- TEST-PLAN.md's case numbers and each case's pins.
- The order of commits inside each stage. Each runs
  `./bin/test validate --syntax`; each stage is squashed and
  runs `./bin/test validate`.

## Size

An estimate, not a measurement. Stage 1 is the largest: a
module of about 250 lines, the two doors, the fence, the
accept's statement and form, the seeds, and about 900 lines
of tests. Stage 2 moves about thirty call sites and as many
fixtures, and adds little. Stage 3 changes four doors in
`api/authentication.ts`, `api/password-tickets.ts`,
`api/sign-up-links.ts`, and `api/invitations-domain.ts`,
with its races pinned on Postgres: about 300 lines of
product and 700 of tests. Stage 4 deletes more than it
adds. In all about 1,300 lines of product and 2,500 of
tests, over four squashed commits.
