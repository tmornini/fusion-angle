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
  their first password. The freeze holds under concurrent
  writes (B2): each write of the document holds its
  organization's seats still while it judges and lands
  (D1, "The organization hold").
- The first password a person sets lands under the
  identity-creation hold, as an invitation and a sign-up do,
  because it writes the address into identity PII (A1).
- An organization admin removes a seat's member PII on an
  accepted or a removed seat only (B1). No write of theirs
  frees an address, so an address invited again finds the
  person it found before, whoever else holds it. An invitee
  who never set a password keeps the typed address on the
  revoked row until they claim it or the operator removes
  it by SQL, and TODO.md's "No route removes the PII of an
  invitee who never signed in" stays open, corrected. A
  mailed set-password link outlives the revocation of its
  invitation, as it does today: the ticket's verdict reads
  nothing of the membership (`judgePasswordTicket`,
  `api/password-tickets.ts:226-263`), so the link sets a
  first password until its own expiry, and its person then
  holds an account and no seat.

The operator's decisions beyond the picks. Each is quoted
under "The operator's decisions" and carried through every
section it reaches:

- **B1.** The third rule above.
- **W1, narrowed by C1.** W1: "API now, page later
  (Recommended)", the option that read "This unit builds
  the API door complete: the person reads, replaces, and
  removes their own member PII, a former member included."
  C1, on whether a former member replaces: "Read and remove
  only (Recommended)". So the person reads, replaces, and
  removes on an accepted seat, and a former member reads
  and removes. No page offers the door yet; the page rides
  the TODO.md `## Next` entry "A plain member edits their
  own contact details", which this unit corrects to name
  the door and removal.
- **W2, confirmed by A2.** Inviting a former member again
  replaces the details their removed seat kept, and the
  kept document's history is kept the ledger's way ("What
  an invitation writes").
- **B2, its mechanism replaced by D1.** B2: "Confirmed,
  latch the DELETE": the pending freeze holds under
  concurrent writes. D1: "Hold the organization
  (Recommended)": a member PII PUT and a member PII DELETE
  each run in one transaction that first takes the share a
  flow write takes on the organization's row, then reads
  the seat, judges, and writes. No seat moves in between
  ("The organization hold"). The cost, as put: "a member
  PII write and a roster write of the same organization
  briefly wait on each other." The DELETE's conditional
  class stays `optional`.
- **A1.** "Keep the hold (Recommended)": the second rule
  above ("Setting the first password").
- **C2.** "It lands (Recommended)": on an accepted seat an
  organization admin's write lands over a document the
  member removed. A member's removal does not bind the
  organization ("Who does what, by seat state").
- **J1.** "1", the option "Always readable by its person
  (Recommended)": a person reads their own member PII in
  every seat state, pending included. It says how far pick
  3a reaches: "3a then keeps it from the organization's
  plain members, which is what it protects." Pending stays
  frozen: the person's replace and removal there answer
  409 ("Who does what, by seat state").

No question is open for the operator.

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
seat's member PII says, whole, and no organization admin
writes a person's identity PII or is served any of it.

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
  J1, below, says whom that keeps it from: the
  organization's plain members, and not its person.
- **4a.** A removed seat's member PII stays, as the profile
  does; the person can remove their own.
- **5b.** The existing erase of a person's identity PII
  erases the identity PII only; each organization's member
  PII stays until it is removed on its own.
- **6b.** Inviting a new email creates no identity PII; the
  typed email lives in the pending seat's member PII (3a),
  and the identity PII is created when the person sets
  their password.

Answers after the builder check, by dialog, verbatim:
"Admins remove on accepted/removed only (Recommended)";
"API now, page later (Recommended)"; "1. Replace, but must
keep the history in the usual way"; "Explain how you'll
Latch the DELETE in 1", and after the explanation,
"Confirmed, latch the DELETE".

- **B1.** An organization admin's removal of member PII
  lands on accepted and removed seats only. On the
  organization's door a DELETE answers 409 on a declined or
  a revoked seat, as on a pending one; the person's own
  door is unchanged. The option's cost, as put: "an invitee
  who never set a password keeps their typed address on the
  revoked row until they claim it or you remove it by SQL,
  and the TODO this unit meant to close stays open."
- **W1.** The option picked, as put: "This unit builds the
  API door complete: the person reads, replaces, and
  removes their own member PII, a former member included.
  The page rides the TODO.md Next entry 'A plain member
  edits their own contact details'." C1, below, narrows
  it.
- **W2.** Every invitation that lands pending writes the
  seat's member PII over a kept document too, and the
  accept replaces it; the kept document's history is kept
  in the usual way, which A2, below, confirms as the
  ledger's.
- **B2.** The pending freeze holds under concurrent writes.
  The mechanism these words confirmed is a latch: the
  member PII DELETE reads the seat's state and the
  document's head and latches that head. D1, below,
  replaces that mechanism and keeps the rule. The DELETE's
  conditional class stays `optional`.

Answers after the amendment and after the second builder
check, by dialog, verbatim: "Yes, the ledger's way
(Recommended)"; "Keep the hold (Recommended)"; "Read and
remove only (Recommended)"; "It lands (Recommended)".

- **A2.** The meaning of W2's "keep the history in the
  usual way", as asked: "the replaced member PII's pairs
  stay in the ledger, superseded; no route serves them
  (member PII has no versions routes, like the profile and
  identity PII); and if that seat's member PII is later
  removed, the fence hides the earlier pairs from the API
  login while the owner still reads them by SQL." Answer:
  "Yes, the ledger's way (Recommended)".
- **A1.** The first password keeps the identity-creation
  hold. As put: "Every statement that gives a person a
  sign-in address decides under the hold, one rule
  (Uniformity), and one address can never end with two
  people, even against a SQL removal (Reliability)."
- **C1.** Narrows W1. Asked: "Should a former member be
  able to replace the details an organization keeps about
  them?" Answer: "Read and remove only (Recommended)". The
  person reads, replaces, and removes on an accepted seat;
  a former member reads and removes. The reasons, as put:
  "as your earlier pick 4a put it: 'the person can remove
  their own'. A person an organization removed writes
  nothing new into it (Security), and a replace lands on
  an accepted seat alone on both doors, the profile's rule
  (Uniformity)."
- **C2.** Asked whether an organization admin's write
  lands on an accepted seat whose member removed their own
  member PII. Answer: "It lands (Recommended)". As put:
  "one rule for an accepted seat, writable by the member
  and by an organization admin ('only their member PII').
  Without it a member who removes their details leaves a
  seat no organization admin can name again. The member
  can remove again, and the ledger names each writer." A
  member's removal does not bind the organization.

An answer after the third amendment, by dialog, verbatim:
"Hold the organization (Recommended)".

- **D1.** Replaces B2's mechanism, and B2's rule stands.
  Asked: "the handler latch you confirmed ('Confirmed,
  latch the DELETE') does not hold the pending freeze in
  one case. The ledger skips a row whose body equals its
  head's. When a declined or revoked invitee is invited
  again, the invitation's member PII row is byte-equal to
  the one already there, so it is skipped and the document
  head never moves. The person's own removal, racing that
  invitation, then lands on the pending seat and leaves it
  with no address, which is the state the latch was meant
  to prevent. How should the freeze hold?" Answer: "Hold
  the organization (Recommended)". As put: "Member PII's
  replace and removal each run in one transaction that
  first takes the share lock a flow write already takes on
  the organization's row (tx.holdOrganization), then reads
  the seat, judges, and writes. No seat can move in
  between. Exact for both verbs across every modelled
  interleaving. It replaces both handler latches, the
  retry loop, and the new 409, so it builds less. Cost: a
  member PII write and a roster write of the same
  organization briefly wait on each other." The reason a
  latch does not do it: the ledger skips a row that
  repeats its head, so an invitation over a declined or a
  revoked seat's standing document moves no head, and a
  head is then no witness of the seat.

An answer after the fifth builder check, by dialog,
verbatim: "1".

- **J1.** Says how far 3a reaches. Asked: "your pick 3a
  says a pending invitation's member PII is 'readable by
  organization admins only until accepting replaces it'.
  That document holds only the address the organization
  typed, which is the invitee's own. How far does 3a reach
  for the invitee reading it on their own door? As
  designed: while pending, their read answers 404 but
  their replace and removal answer 409 (which tells them
  it exists); after a decline or a revocation they can
  read it and remove it. Which rule do you want?" Answer:
  "1". The option, as put: "Always readable by its person
  (Recommended)", described as: "A person reads their own
  member PII in every seat state, pending included. 3a
  then keeps it from the organization's plain members,
  which is what it protects. It holds only the person's
  own address, and their invitations list already shows
  the invitation. Pending stays frozen: their replace and
  removal still answer 409. One rule, and the
  404-against-409 contradiction goes." So the person's
  GET, PUT, and DELETE on a pending seat answer 200, 409,
  and 409, and 3a's words stand as the operator chose
  them.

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

D1 settles what one more call of the controller's ruled,
how a replace is kept from a seat that does not take it:
the PUT runs under the hold the DELETE runs under, and
neither carries a latch of its handler's.

Eight calls have not been put to the operator and come to
them with this design. K1, E1, F1, G1, G3, and H1 are the
controller's; the other two are this design's, and the
controller keeps them. K1 comes first, since it changes
who is mailed, and is argued under "Sign-in, forgot
password, and mail"; F1 under "Rings", G1 under "The
gate", G3 under "What an invitee reads", H1 under "Who
does what, by seat state", and the rest under "The
organization hold":

- **K1.** Resend answers and rings nothing by the invitee's
  identity PII or credentials. It reads no identity PII and
  mails the address the pending seat's member PII holds, in
  every case, and its 409 for an invitee whose identity PII
  is removed or holds no address goes. It reads the
  invitee's credential heads, as today, and that read
  reaches the mailed text alone; its ticket's statement
  rings nobody (L2). It reads the seat's member PII before
  the invitation's head and judges the seat on that later
  read (L1). The reasons: in the tree that 409 tells an
  organization admin that a person erased their account,
  and the ticket's ring tells them that the invitee holds
  no live password, and word 4 keeps both to the person,
  "identities/:id is *always* private to the identity
  except for system operator." What it changes for a
  person: an erased invitee may be mailed again by Resend,
  at the address the organization typed, as an invitation
  of that address mails it. Nothing they follow there
  restores their sign-in.
- **E1.** A member PII write reads its seat before its
  transaction, with no hold. Where no membership stands a
  PUT answers 404 and no transaction opens. A seat that
  stands says its organization has a document, so the
  hold is asked only where it can be taken. The read
  under the hold is the one judged. One function does it,
  on both doors and for both verbs. The reason: on the
  person's door the id's organization half is the
  client's, and the hold throws for an organization that
  has no document, where the rule's answer is 404.
- A DELETE whose tag another removal overtook answers 412,
  the tree's answer for every `optional` DELETE sent with
  a tag.
- The gate's table answers a document never written and
  one already removed before the transaction, outside the
  hold. Every refusal of a caller runs before it. On the
  organization's door those are the fence, the path's
  organization, the role policy, and the name gate, and
  the table then answers an organization admin of the
  id's own organization and no one else. On the person's
  door it is the self-only refusal (G1), and the table
  then answers the person and no one else.
- **F1.** Every write of the document rings the seat's
  organization, the seat's identity, and the actor, from
  either door, as a membership's own writes ring. The
  reason: a shown tab is rung where a write names its
  identity or its organization (AGENTS.md, A write
  repaints every shown tab), and this write names both;
  and one document rings one way from both its doors.
  `writeEventFor` names that event for the two member PII
  route patterns, where the pair is formed, as the tree
  names every write's event; the handler changes nothing
  of the pair, and no other route's rings move.
- **G1.** The person's door refuses every actor who is not
  the path's identity at the gate: 403 on GET, PUT, and
  DELETE alike, an organization admin included, before
  the DELETE table and before anything of the person is
  read. The reasons: word 4, "identities/:id is *always*
  private to the identity except for system operator.";
  and a refusal left to the handlers lets the gate's
  table answer a co-member by what another organization
  holds of the person, which no answer may tell
  (AGENTS.md, Foreign ids 404; foreign paths 403).
- **G3.** An invitee is served the inviter's name only
  where the inviter's seat is accepted or removed, the
  states whose document is a member's. In every other
  state the read answers 404, and it never serves an
  empty name, an invitation of the inviter that lands
  between its two reads included (H1). The reasons: a
  pending seat's document is read by organization admins
  and by its person, and by no one else (3a, J1), and a
  document is served whole or not served (word 2), the
  inviter's name being the one projection kept.
- **H1.** A read judges the document as well as the seat.
  A pending-era document, known by its empty name, is
  served to an organization admin and to no other reader
  of the organization's door, the roster join, or the
  inviter read, whatever seat was read before it. A plain
  member's GET answers what a pending seat answers them,
  404; the join omits `pii` on that row; and the inviter
  read answers 404. One function judges for all three.
  The reasons: a read's statements are not one snapshot,
  so a removed member can be invited again between the
  read of their seat and the read of its document; 3a
  keeps a pending seat's document from the organization's
  plain members (J1), and the address in it can be one
  the kept document never held; and it is the rule G3
  states. The person's own door asks no such judgment: it
  serves the person their own in every state (J1).

G2 is a correction and no call: in stage 4 the conjunct
that reads `MEMBER_DETAIL_WRITES` goes and the guard it
sits in stays ("Each path that reaches it today", 2).

K2 is a fact kept and no call, and it goes to the operator
beside K1. An organization admin who invites again the
address an invitation of theirs typed is served another
identity id where that invitation's person has erased
their identity PII: the address finds nobody, and the
invitation makes a new person. The sign tells them that
the person erased their account. Nothing in the tree
closes it and keeps "No resurrection" ("What the ticket,
the hold, and the no-oracle rule require").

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
  does not say so; a member PII write on the person's door
  rings the seat's ("Rings").
- The map calls the seatless self-read "a new read". The
  route exists; one exemption opens it, and the identity
  fence (`api/api.ts:832-891`) already refuses a seatless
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

The empty name is the invitation's alone, and a read knows
a pending-era document by it (H1, "Who does what, by seat
state"). So every write of a member's body judges its name
as new text (`assertNewText`, `api/validators.ts:531-539`):
the PUT on each door, the accept, and each seed, which
lands through the PUT's handler. Sign-up judges the typed
name before anything lands
(`api/authentication.ts:2661-2662`). None judges the name
against a held one, as the identity PII PUT does
(`assertStorableText`, `api/routes.ts:2750-2752`). That
judgment passes a name equal to the held one and reads a
slot with no live document as holding `''` (`livePiiOf`,
`:2694-2702`), so it would land an empty name over a
removed document, over one never written, and at the
accept over the pending-era one.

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

| Seat | Plain member GET | Organization admin GET | Own GET |
|---|---|---|---|
| pending | 404 | 200 | 200 |
| accepted | 200 | 200 | 200 |
| declined | 404 | 200 | 200 |
| revoked | 404 | 200 | 200 |
| removed | 200 | 200 | 200 |

| Seat | PUT | Organization admin DELETE | Own DELETE |
|---|---|---|---|
| pending | 409 | 409 | 409 |
| accepted | lands | lands | lands |
| declined | 409 | 409 | lands |
| revoked | 409 | 409 | lands |
| removed | 409 | lands | lands |

PUT is an organization admin's on the organization's door
and the person's on their own, and answers the same on
both. DELETE answers by its door (B1). A plain member's PUT
or DELETE on the organization's door is 403 at the role
policy, their own seat included.

The rules behind the tables:

- **Reads follow the membership's views.** A plain member
  reads the member PII of the seats `memberships/` serves
  them, accepted and removed (`MEMBERSHIP_VIEW_STATES`,
  `api/membership-gate.ts:54-57`; `visibleHead`,
  `api/invitations-domain.ts:451-464`), and is answered 404
  for the rest, as for the membership itself. An
  organization admin reads every state (3a).
- **A GET judges the seat before it reads the document.**
  Where the seat's row answers the caller 404, the
  document is not read. On the organization's door the
  judgment is the membership's own read's (`visibleHead`,
  `api/invitations-domain.ts:451-464`). So the 410 of a
  removed document reaches no caller the seat's row
  refuses: a plain member's GET on a declined or a
  revoked seat answers 404 whether its person removed the
  document or not. The person's own door makes no such
  judgment, since no row refuses them (J1, below).
- Call: **a read judges the document as well as the seat**
  (H1). A read's statements are not one snapshot ("Under
  READ COMMITTED the reads are not one snapshot",
  `api/invitations-domain.ts:674-679`), so a removed
  member can be invited again between a read of their
  seat and the read of its document. The seat then reads
  as removed, which every member reads, and the document
  read is the pending-era one, which 3a keeps from the
  organization's plain members (J1) and whose address the
  kept document may never have held. So a pending-era
  document, known by its empty name ("Storage and
  body"), is served to an organization admin and to no
  other reader of the organization's door, the roster
  join, or the inviter read, whatever seat was read
  before it. The person's own door serves them their own
  in every state (J1). A plain member's GET that reads
  one answers what a pending seat answers them, the same
  404; the join omits `pii` on that row ("The roster
  join"); and the inviter read answers its 404 ("What an
  invitee reads"). One function is the judgment for all
  three: handed the document read and whether its reader
  is an organization admin, it says whether the read
  serves it. On an accepted or a removed seat no other
  document holds an empty name, so the judgment changes
  no cell of the tables above. No order of the two reads
  stands in for it: with the document read first, an
  accept can land before the seat's read, and the seat
  then reads accepted over a pending-era document.
- **The person reads their own in every seat state,
  pending included** (J1: "Always readable by its
  person"). The reasons, as put: "It holds only the
  person's own address, and their invitations list
  already shows the invitation." While pending the
  document is what the invitation wrote, the typed
  address and three empty keys, and the person's GET
  serves it whole. The address is the one the
  organization typed to reach them, and it is their own
  ("Who holds an address"). 3a "keeps it from the
  organization's plain members, which is what it
  protects." So no seat's state changes what the person's
  GET answers, and it reads the document's head and
  nothing of the seat: 200 where the document is live,
  410 where it was removed, and 404 where none was
  written, which is also the answer for an id that names
  no seat of theirs, since a member PII is written only
  for a seat that stands. Their door asks no judgment of
  the document (H1). It is one read, so no invitation
  lands inside it.
- Call: **pending is frozen.** No PUT and no DELETE lands
  while the seat is pending, from either door, by anyone:
  409. The invitation's statement wrote the document and the
  accept's statement replaces it. The reason is under "The
  invitation life": the address in it finds the person.
  The freeze holds under concurrent writes (B2), by "The
  organization hold" below (D1). The person's read and
  their two writes agree there (J1): the GET serves the
  document that the 409 of the PUT and of the DELETE
  says stands.
- Call: **PUT lands on an accepted seat alone**, as the
  profile's does (`putMembershipProfile`,
  `api/membership-profile.ts:79-125`): 404 where no
  membership stands, 409 where it is not accepted, 409 on a
  service or AI seat. A PUT's name must pass the name rule:
  the empty name is the invitation's alone. Under
  concurrent writes too: the seat a PUT is judged on is
  the seat it lands on ("The organization hold").
- **A former member reads and removes their own, and
  replaces nothing** (C1: "Read and remove only"). It
  narrows W1's "reads, replaces, and removes their own
  member PII, a former member included": the person
  replaces on an accepted seat, and on a removed one their
  PUT answers the 409 of the rule above. The two reasons
  the operator accepted: pick 4a's "the person can remove
  their own", and "a replace lands on an accepted seat
  alone on both doors, the profile's rule".
- **On an accepted seat a PUT lands whatever stood before**
  (C2: "It lands"). An organization admin's PUT lands over
  a document the member removed, as over one never written,
  under the create precondition ("Latches and answers").
  The PUT reads the seat's state and nothing of who removed
  the document. A member's removal does not bind the
  organization: "Without it a member who removes their
  details leaves a seat no organization admin can name
  again." The member may remove again, and the ledger names
  each writer: every pair stores its requester
  (`requester_identity_id`, `api/schema-postgres.ts:16`).
- Call: **the person's DELETE lands in every state but
  pending.** 4a: "the person can remove their own".
- **An organization admin's DELETE lands on an accepted or
  a removed seat only** (B1: "Admins remove on
  accepted/removed only"). Those are the seats the
  memberships view serves (`MEMBERSHIP_VIEW_STATES`,
  `api/membership-gate.ts:54-57`): a member's document, or
  a former member's. On a declined or a revoked seat it
  answers 409, as on a pending one. The document there is
  the address an invitation was sent to, and an address an
  organization admin could free would tell them, invited
  again, who else holds it ("The invitation life", No
  oracle). The refusal reads the seat's state alone, which
  the organization admin already reads, so it says nothing
  new. Where a DELETE lands it asks nothing else of the
  seat, as the profile's asks nothing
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
  precondition where none stands; neither answers 428.
  None stands where the document was never written and
  where it was removed, as a removed profile is written
  again (`tests/api-membership-profile.test.ts:612-625`).
  That is how C2's write lands: a declared genesis holds
  over no pair and over a tombstone (`isStaleLatch`,
  `shared/ledger-statement.ts:194-210`). The statement
  runs the request's own precondition and no latch of its
  handler's ("The organization hold"), so its 412 answers
  what the client declared: a tag that does not name the
  head, or the create precondition over a live document.
- DELETE is conditional, class `optional`. A document never
  written answers 404; one already removed answers 204 and
  appends nothing (`api/api.ts:1063-1090`). Both answer
  before the seat's state is asked, so each 409 of the
  tables is a live document's. Sent with no `If-Match`,
  the tombstone lands over whatever document stands. Sent
  with one, it lands in order, and a tag that does not
  name the head answers 412. Call: that 412 is kept where
  the head it meets is a tombstone another removal landed
  after the gate's read, where a request with no tag
  answers 204. It is the tree's answer for every
  `optional` DELETE sent with a tag, and what its client
  declared has failed ("The organization hold").
- GET of a document never written is 404; of a removed one,
  410 (AGENTS.md, Follow the RFCs).
- The client holds the message it read and sends it as the
  latch (`client/members.ts`, as `putMembershipProfile`
  `:288-303` does).

### The organization hold

B2: "Confirmed, latch the DELETE". D1, which replaces that
mechanism: "Hold the organization (Recommended)". A member
PII write judges its seat's state and then writes, and the
judgment has to be true of the seat the write lands on. A
latch on the document's head does not say so. The ledger
skips a row that repeats its head's body, byte for byte
(`rawOutcome`, `shared/ledger-statement.ts:215-240`; API.md
`## Conditional classes`, the statement rule). A declined
or a revoked seat whose document stands holds the
pending-era one, so an invitation of its person lands its
membership row and stores no member PII pair: the seat is
pending and the head has not moved. A head is then no
witness of the seat. So the write holds the seats still,
as a flow write holds the roster its law reads.

- **The transaction.** One function runs the write, for
  both verbs and both doors, as `postFlowDocumentOp` runs a
  flow's (`api/routes.ts:1440-1493`). In this order, it:
  1. reads the seat's membership head, before any
     transaction and with no hold (E1, the Call that ends
     this section). Where no membership stands, a PUT
     answers 404 and no transaction opens;
  2. opens one read-write transaction and calls
     `tx.holdOrganization` with the seat's organization
     (`api/routes.ts:1470`; `api/db.ts:239-244`), the
     first half of the membership id on either door
     (`parsedMembershipName`,
     `shared/membership-name.ts:21-37`);
  3. reads the seat's membership head again, on the
     transaction's view, and for a PUT the kind of its
     identity after it, the order the profile's PUT reads
     them in (`api/membership-profile.ts:91-103`);
  4. judges the seat by the tables above, on the read of
     step 3 and never on the read of step 1, and answers
     a 409 by throwing, which stores nothing;
  5. runs the statement: the pair as the gate formed it,
     under the request's own precondition (`runWrite`, as
     at `api/routes.ts:1486-1490`).

  It is handed what differs by verb and door: the seat
  states that take the write, and the pair. The handler
  declares no latch and forms no pair of its own, and it
  has no loop: what the statement answers is the answer.
- **Row ops alone.** The transaction's body awaits the
  hold, the reads, and the statement, and nothing else
  (AGENTS.md, Transaction bodies await only row ops). The
  validator, the name rules, and pair forming run before
  it, at the gate, as they do for the profile.
- **What the hold is.** On Postgres, the organization's
  genesis row read `FOR SHARE`
  (`api/backend-postgres.ts:475-485`;
  `api/schema-postgres.ts:320-333`), kept until the
  transaction ends. On the memory backend, the check that
  the row exists (`api/backend-buffer-tx.ts:442-452`): its
  transactions run one after another, so nothing lands
  inside one. It is the hold a flow write takes and no
  other. The identity-creation hold of "Setting the first
  password" is the ledger root's, and a member PII write
  does not take it.
- **Why no seat moves under it.** A seat moves by a
  membership row and by nothing else
  (`MEMBERSHIP_TRANSITIONS`, `api/memberships.ts:146-170`):
  an invitation, an accept, a decline, a revocation, a
  removal, a restore, a retype, and a sign-up's founding
  each land one, at `MEMBERSHIPS_PATH` (`:33`). Every
  statement that carries a PUT or a DELETE there takes its
  organization's genesis row `FOR UPDATE` before it runs
  and keeps it to its commit: `executeLedger`
  (`api/backend-postgres.ts:264-302`) asks
  `rosterOrganizationsOf` of its rows
  (`api/organization-hold.ts:47-72`) and calls
  `takeOrganizations` (`api/backend-postgres.ts:504-517`).
  `FOR UPDATE` waits on a share, and a share waits on it.
  So a seat move has committed before the hold is taken,
  and the read under the hold sees it; or it waits for
  this transaction to end. The read sees it because each
  statement of a READ COMMITTED transaction reads what has
  committed when it starts. That is the level the tree's
  transactions run at, pinned for the identity-creation
  hold (`tests/pg-races.test.ts:2491`) and for this one by
  the pin of a DELETE under a paused invitation. No seat
  move lands between the read of the seat under the hold
  and the statement.
- **What that closes.** The freeze, on every leg: no
  invitation lands between a write's judgment and its
  statement, whether the invitation's member PII row lands
  or is skipped. B1 under the race: an organization
  admin's DELETE judged on an accepted or a removed seat
  lands on that seat. And a PUT judged on an accepted seat
  lands on an accepted seat, since the seat's removal
  waits for it: no chain of a removal, an invitation, a
  decline or a revocation, and a removal of the document
  fits inside it. The seat a write is judged on is the
  seat it lands on, with no exception. Another write of
  the document itself is no roster write and does not
  wait: the two meet at the statement, on the request's
  precondition and the succession constraint, as two
  writes of a profile do.
- **Not the profile's way.** The profile's PUT "takes no
  roster lock: a profile that lands as its seat is removed
  is one that outlived its seat, which a profile may"
  (`api/membership-profile.ts:76-78`). A member PII may
  not land on a pending seat, so its write takes the hold.
- **What it costs.** A member PII write and a roster write
  of one organization wait on each other: the write waits
  for a roster statement in flight to commit, and a roster
  write waits for the write's transaction, which is its
  reads and one statement long. Shares do not wait on
  shares: member PII writes of one organization run
  together, and beside its flow writes
  (`tests/pg-races.test.ts:1742`, 'a flow PUT under a
  paused flow PUT of the same organization lands without
  waiting'). No row of the write is a roster row: the
  document is stored at the seat's own path, which is not
  `MEMBERSHIPS_PATH` and is under no program family, the
  two places `rosterOrganizationsOf` reads. So the write
  never asks for the row `FOR UPDATE`, and it takes no
  other lock: no cycle of waits includes it.
- **A DELETE's answers**, in order:
  1. 404 for a document never written, and 204 with
     nothing appended for one already removed: the gate's
     table (`api/api.ts:1063-1090`), on the head it reads
     before the transaction.
  2. Under the hold, 409 where the seat's state refuses:
     pending on either door, and declined or revoked on
     the organization's (B1).
  3. The statement, under the request's own precondition.
     With no `If-Match` it is blind and the tombstone
     lands (`attemptFor`, `api/message-pair.ts:793-806`);
     where another removal landed after the gate's read,
     its row repeats its head, nothing is appended, and
     the answer is 204 (API.md, the statement rule). With
     `If-Match` it is in order: 412 where the tag does
     not name the head (RFC 9110 §13.1.1).

  The 404 and the 409 come before the 412 because a
  precondition is ignored where the request would fail
  without it (§13.2.1), as Resend orders its own
  (`api/invitations-domain.ts:1522-1527`).
- Call: **the table's two answers stay at the gate**,
  before the transaction and outside the hold. The table
  is the tree's for every DELETE that is not in order, and
  it reads the document's head and nothing of the seat.
  Each answer is true at its read whatever lands after: a
  document never written has nothing to remove, and one
  already removed is removed. A head that is live at that
  read and a tombstone at the statement is the statement's
  to answer: 204 with nothing appended, as the table would
  have answered it, or the 412 of a tag that names another
  head. A live head also says the hold finds its
  organization: a member PII is written only for a seat
  that stands, and no membership row lands under an
  organization that has no document (`takeOrganizations`,
  `api/backend-postgres.ts:498-517`;
  `api/backend-memory.ts:223-234`). Moving the judgment
  under the hold would change the gate for one route and
  close no race. The table answers no caller its door
  refuses: every refusal of a caller runs before it, on
  each door ("What each caller is answered").
- **A PUT's answers**, in order:
  1. 404 where no membership stands, by the read before
     the transaction (E1).
  2. Under the hold, the 409s of "PUT lands on an accepted
     seat alone": a seat that is not accepted, and a
     service or an AI seat.
  3. The statement, under the request's own precondition.
     `If-Match` is in order: 412 where the tag does not
     name the head. The create precondition is a declared
     genesis: 412 over a live document, the client's own
     declaration (`refusalOfRow`,
     `api/message-pair.ts:945-973`); over no pair and over
     a tombstone, whoever left it, the PUT lands (C2).

  With neither precondition the gate has answered 428
  before any of these (`preconditionRefusal`,
  `api/api.ts:238-312`).
- Call: **a DELETE whose tag another removal overtook
  answers 412**, where the same request with no tag
  answers 204. The answer is kept. Every `optional` DELETE
  sent with a tag answers so (API.md `## Conditional
  classes`: "A stale in-order latch is 412"), what the
  client declared has failed, and nothing is stored either
  way.
- **No 410 reaches a member PII write.** API.md's "A
  never-written latch over a tombstone is 410 Gone" is the
  answer of a row that carries that latch. The gate sets
  it for the chat routes alone
  (`NEVER_WRITTEN_ROUTE_PATTERNS`,
  `api/message-pair.ts:1952-1957`; `api/api.ts:1108-1123`),
  `ifMatchOf` binds it for a pair that carries it and for
  no other (`api/message-pair.ts:1778-1780`), and the
  handler declares no latch. So a member PII PUT under the
  create precondition carries the nil latch, which lands
  over a tombstone. The two member PII routes stay out of
  that set, and C2's pin, a PUT over a removed document,
  is the pin that they do.
- **The one 409 for a contended write is the tree's.** A
  blind statement that loses three succession races
  answers 409 (`runStatement`,
  `api/message-pair.ts:902-936`; API.md `## Conditional
  classes`), and a DELETE sent with no `If-Match` is
  blind. Under the hold it loses only to other writes of
  the same document. The unit adds no 409 of its own for
  a write that stayed contended, and no words for one.
- **States the store cannot hold stay throws.** A DELETE
  whose document is live and whose seat does not stand, at
  its read before the transaction; a seat that stood at
  that read and does not under the hold, for either verb,
  since the ledger only appends; and a PUT whose seat's
  identity has no document, as the profile's PUT throws
  for it (`api/membership-profile.ts:113-118`): no branch
  answers any of them. The hold itself throws for an
  organization that has no document
  (`noOrganizationDocument`,
  `api/organization-hold.ts:34-41`), and it is asked only
  of a seat that stands, which has one (E1, below).
- Call: **the seat is read before the transaction** (E1),
  with no hold, by the one function, on both doors and for
  both verbs. The hold throws for an organization that has
  no document. On the organization's door the id's
  organization half is the path's, which the fence has
  matched to the token's, and a token names an
  organization that has a document. On the person's door
  it is the client's: the name gate judges the identity
  half alone (`membershipNameGate`, `api/api.ts:388-431`).
  So a PUT there may name an organization that has no
  document, and the rule's answer is 404, as wherever no
  membership stands, whether or not the organization
  exists. The read gives it before anything is held: no
  membership head, so 404, no transaction, and nothing
  stored. A seat that stands says its organization has a
  document, and for good. The store refuses a membership
  row whose organization has no genesis row, unless the
  row's own statement lands that genesis
  (`takeOrganizations`, `api/backend-postgres.ts:498-517`;
  `api/backend-memory.ts:223-234`), and the ledger only
  appends, so the row the hold reads never changes
  (`api/organization-hold.ts:9-16`). So the hold is asked
  only where it can be taken. The read decides nothing
  else: a seat may move before the hold is taken, so its
  state is judged on the read under the hold. A DELETE's
  read finds a seat, since the table has answered a
  document never written and a live document is a seat's.
  It is the order the membership's own PUT keeps, which
  reads its seat, answers 404 where none stands, and takes
  its lock at its statement (`putMembership`,
  `api/invitations-domain.ts:1824-1825`), and it is one
  shape on both doors. It costs one read of a head per
  write. The hold is not made to answer where it throws:
  both flow writes call it, a test pins that it refuses
  (`tests/store-acceptance.ts:1159-1177`), and the tree
  says why: "A hold that found no row would be no hold at
  all" (`api/organization-hold.ts:34`).

### What each caller is answered

Each door refuses a caller before it reads anything of the
seat or of the document, in the gate's order (API.md
`## Dispatch order`). An answer that depends on what is
stored reaches only a caller the door admits: the table's
404 and 204, a 412, a 410, and a seat's 409. On both doors
a request with no bearer is 401 and an id that does not
parse is 400 (`api/api.ts:357-368`) before any of the
lists below.

On the organization's door, in the gate's order:

1. A caller with no accepted seat anywhere: 403 `forbidden:
   identity has no organization` (`fenceRequest`,
   `api/request-auth.ts:138-145`).
2. A member of another organization: 403, the path's
   organization is not the token's (`api/api.ts:708-730`).
3. A plain member's PUT or DELETE: 403 at the role policy
   (`:731-741`), their own seat included.
4. A member, with an id whose organization half is foreign:
   403 (`membershipNameGate`, `:388-431`, called at
   `:827-830`).

The caller left is a member of the id's own organization:
an organization admin, or a plain member sending a GET.
The precondition's 428 (`:958-968`), the DELETE table
(`:1063-1090`), and the handlers answer them and no one
else:

- A member, with an id whose identity half names no seat
  here: 404.
- The seat's row of the tables above, a GET's by the seat
  before the document, and by the document too: a plain
  member whose GET reads a pending-era document is
  answered what a pending seat answers them, 404 (H1).

On the person's door, in the gate's order:

1. Anyone, the person included, with an id whose identity
   half is not the path's: 404 (`membershipNameGate`). It
   reads the path and nothing else.
2. Anyone who is not the path's identity: 403 (G1, "The
   gate"). Nothing of the person is read, and nothing
   after it runs.

| Not the path's identity | GET | PUT | DELETE |
|---|---|---|---|
| Plain member, id at their organization | 403 | 403 | 403 |
| Plain member, id at another | 403 | 403 | 403 |
| Organization admin, id at theirs | 403 | 403 | 403 |
| Organization admin, id at another | 403 | 403 | 403 |
| Member, sharing no organization | 403 | 403 | 403 |
| No seat anywhere | 403 | 403 | 403 |

The first four rows are co-members of the person, and
"their organization" is one the caller and the person are
both seated in. One request is answered the same whoever
of these sends it: one status and one body. The answer is
the same whether the person's member PII under that id is
live, removed, or never written; whatever seats the person
holds, there or elsewhere; with a precondition or with
none; and whatever the body.

The caller left is the person. The precondition's 428, the
DELETE table, and the handlers answer them and no one
else:

- The person, with an id that names no seat of theirs, an
  organization that has no document included: 404 ("The
  organization hold", E1).
- The person, with no seat anywhere: served. The door is
  fence-exempt.
- The person's GET, by the document and by nothing of the
  seat (J1):

  | Seat | Its document | GET |
  |---|---|---|
  | pending | the pending-era one | 200 |
  | declined or revoked | the pending-era one | 200 |
  | declined or revoked | removed | 410 |
  | accepted or removed | a member's | 200 |
  | accepted or removed | removed | 410 |

  Where none was written the GET answers 404, as for an
  id that names no seat of theirs. The GET answers the
  same for a person seated in the id's organization, one
  seated in another, and one with no seat anywhere.
  Nothing in the gate reads the state of the seat the id
  names: the exemption is by route pattern
  (`api/api.ts:650-690`), the role policy by the verb,
  the path, and the caller's own roles (`isPermitted`,
  `api/authorization.ts:209-244`), the name gate by the
  path, and G1's refusal by the actor and the path's
  identity. A person whose identity PII was never written
  holds no token and reaches nothing.
- The person's PUT and DELETE: the seat's row of the
  tables above.

So a foreign id is 404 and a foreign path is 403, as
AGENTS.md states, and no answer tells one organization what
another holds.

On either door, to a caller whose write the seat takes, the
precondition is the request's own, and the statement
answers it ("The organization hold"):

- A PUT with `If-Match` naming a pair that is not the
  head: 412.
- A PUT under the create precondition over a live
  document: 412.
- A PUT under the create precondition where none stands,
  never written or removed, whoever removed it: it lands.
- A DELETE with `If-Match` naming a pair that is not the
  head: 412, a tombstone another removal landed after the
  gate's read included.
- A DELETE with no `If-Match`: it lands, or answers 204
  with nothing appended where another removal landed
  first.

### The gate

- **Fence exemption.** The person's door joins the list at
  `api/api.ts:650-690`, as
  `identities/:id/invitations/:membership-id/pii`. A
  seatless caller then meets the self-only refusal below,
  as every caller does, and it answers them on any
  identity but their own.
- **Role policy** (`api/authorization.ts:104-180`). The
  member row `'/organizations/:id': ['GET','QUERY']`
  (`:159`) already admits a plain member's GET on the
  organization's door; PUT and DELETE there fall to the
  `admin` rows. The person's door needs a member row of its
  own naming GET, PUT, and DELETE, since
  `'/identities/:id/invitations': ['GET','PUT']` (`:170`)
  admits no DELETE and must not gain one for the membership.
- Call: **the person's door is refused at the gate** (G1).
  Every actor who is not the path's identity is answered
  403, on GET, PUT, and DELETE alike, an organization
  admin included, before anything of the person is read.
  Word 4: "identities/:id is *always* private to the
  identity except for system operator." An organization
  admin's door to a member's member PII is the
  organization's. The refusal is the identity fence's
  first answer. A set of route patterns beside
  `SELF_ONLY_TOKEN_ROUTES` (`api/api.ts:437-441`) holds
  this door's pattern, for every verb. Where the path's
  identity is not the actor (`:839-843`) and the route is
  in the set, the fence answers 403 before it reads the
  path identity's seat (`membershipOf`, `:844-848`) and
  before it reads their seats elsewhere (`:871-881`). In
  the gate's order that is after the 401, the 400 of an
  id that does not parse (`:357-368`), the role policy
  (`:731-741`), which reads the caller's own roles, and
  the name gate (`:827-830`), which reads the path; and
  before the body's parse (`:922-942`), the precondition's
  428 (`:958-968`), the DELETE table (`:1063-1090`), pair
  forming, and the handlers. So the handlers are reached
  by the path's identity alone and ask nothing of the
  actor. The refusal is not left to them, as the
  membership's own nest leaves it (`requireSelf`,
  `api/invitations-domain.ts:176-184`), because that nest
  takes no DELETE and this door does. The identity fence
  admits a co-member, since it refuses only an identity
  with no accepted seat in the caller's organization
  (`api/api.ts:844-860`); the role policy admits them on
  the door's member row, and `admin` on every verb
  (`api/authorization.ts:196-204`); and the DELETE table
  runs before any handler. A co-member's DELETE would
  then be answered 404 for a document never written, 204
  for one removed, and the handler's 403 for a live one:
  three answers that tell a member of one organization
  what another holds of the person. Nor is the refusal
  `SELF_ONLY_TOKEN_ROUTES`' own. That set is keyed by
  verb, its guard admits an organization admin on a
  co-member (`:990-994`), and the guard runs after the
  fence's two reads and after the precondition
  (`:984-1004`): an organization admin's write would be
  answered first by whether the person holds an accepted
  seat in another organization (`:871-889`), and a PUT
  with no precondition by its 428.
- **Pair wiring.** Both doors are wired routes with a write
  spec, as the profile is
  (`MESSAGE_PAIR_WIRED_ROUTE_PATTERNS`,
  `api/message-pair.ts:1925-1926`), so the seeds reach the
  organization's. Each names the one document: the
  membership name is the fourth segment of either door's
  path, as it is of the profile's (`storedPathAndNameOf`,
  `:300-329`; `:289-290`). The person's door is wired
  because it takes a DELETE. The gate answers a DELETE on
  a route exempt from wiring 204 by itself and takes no
  answer from its handler (`api/api.ts:1357-1374`;
  `DeleteHandler`, `api/routes.ts:733-741`), so such a
  door could not give the statement's answer, and no
  route exempt from wiring takes a DELETE.

### Rings

Every write of the document rings the seat's organization,
the seat's identity, and the actor:
`membershipEventFor(<organization half>, <identity half>,
actor)` (`api/write-events.ts:38-48`), from either door
(F1), as a membership's own writes ring. Shown pages of
the organization then read their roster again, and so do
the person's own (ARCHITECTURE.md `## How a change reaches
a page`). A write that is refused lands no row and rings
nobody.

The gate's former does not ring so as it stands. A wired
route's pair takes `writeEventFor` (`api/api.ts:1103-1105`;
`api/write-events.ts:15-34`):

- on the organization's door it names the fenced
  organization and the actor, and no seat identity
  (`identityTargetsFor`, `shared/notifications.ts:28-37`);
- on the person's door it names the path's identity and
  the caller's claim organization, or no organization for
  a seatless caller, and never the seat's where that is
  another.

So the seat's event is named there, where the pair is
formed:

- Call: **`writeEventFor` names the seat for the two member
  PII route patterns** (F1). For those two it answers
  `membershipEventFor` of the two halves of the membership
  id in its `params` and of the actor, and it does not
  read the organization it is handed. For every other
  pattern it answers as it stands. The halves are known
  there: the gate has parsed the id and the name gate has
  judged it before the pair forms (`api/api.ts:357-368`,
  `:827-830`, `:1091`), so an id that does not parse there
  is a throw, as in the profile's handler
  (`api/membership-profile.ts:84-89`). On the person's
  door the organization half is the client's (E1), and it
  is rung only with a row, which lands only where that
  seat stands. The reason: the tree names a write's event
  where its pair is formed (`api/write-events.ts:8-9`;
  ARCHITECTURE.md `:1669-1672`, "Every write names one
  `NotificationEvent` where its pair is formed"), and this
  write keeps that rule with no exception. The branch is
  keyed on the two patterns and not on `:membership-id`,
  so it moves no other route's rings, the profile's
  included; `api/api.ts` and `identityTargetsFor` do not
  change. The handler changes nothing of the pair, and a
  seed's pair rings nobody as the seed formed it, with no
  case of its own. The event is not the handler's to name:
  a pair's event is `readonly`
  (`api/message-pair.ts:135-137`), and the gate reads a
  write's answer by the pair it formed, the object itself
  (`writeAnswerOf`, `ownWireOf`, `:778-791`; `requireWrite`,
  `api/api.ts:165-177`), so a copy of that pair under
  another event lands the row and leaves the gate no
  answer, where it throws.

### Removal, survival, and the erase

- **By the person** (4a): DELETE on their own door, in any
  state but pending, seated or not. On an accepted seat
  the removal does not bind the organization (C2): the
  seat reads "Member without PII" until an organization
  admin, or the member, writes its details again, and the
  member may remove them again. A former member's removal
  stands until the seat is restored or invited again: a
  removed seat takes no PUT (C1).
- **By an organization admin** (B1): DELETE on the
  organization's door, on an accepted or a removed seat.
  Call: the Members detail offers it, "Remove details", to
  organization admins on a person whose member PII stands,
  behind a confirmation. It replaces the Identities page's
  Remove PII for another person, which stage 4 takes away.
- **A declined or a revoked seat keeps its member PII**
  until its person removes it (B1). An invitee who never
  set a password has no token for their own door, so the
  typed address stays on the row until they claim it, by
  the mailed link while it lives or by signing up at the
  address, or the operator removes it by SQL. No page
  offers either row a removal: an organization admin's
  would be refused, and the person's page is W1's later
  one.
- **A removed seat keeps its member PII** (4a), as it keeps
  its profile. Every member still reads it through
  `memberships/?state=removed`. Restoring the seat
  (`removed` to `accepted`, an organization admin's move,
  `api/memberships.ts:168-169`) writes nothing: the kept
  document is the member's again. Inviting its person again
  replaces it (W2, under "What an invitation writes").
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
   tombstone included, and skipped where it repeats that
   head (below);
4. for an address no person holds, the identity
   `{ id, kind: 'person' }`, and **no identity PII** (6b);
5. a password ticket where the person holds no live
   password (`holdsLivePassword`, `:1199-1204`).

Row 3 is written over a kept document too (W2: "Replace, but
must keep the history in the usual way"). A former member
invited again, or an invitee invited again after a decline
or a revocation, holds the pending-era document like any
other pending seat, so every pending row reads alike and
the accept form fills from identity PII, as word 6 says.
The usual way is the ledger's, which is the operator's
confirmed meaning of "keep the history in the usual way"
(A2: "Yes, the ledger's way (Recommended)"):

- The invitation's pair lands in order on the kept head and
  supersedes it. No row is rewritten and none is deleted
  (SCHEMA.md `## PII removal is a tombstone`: "No physical
  delete exists"), so the kept document's pairs stay where
  they landed.
- Where the kept document is itself the pending-era one,
  byte for byte, the row repeats its head and no member
  PII pair lands: "A matched row is skipped and rings no
  bell" (API.md `## Conditional classes`, the statement
  rule, `:544-566`). The kept pair stays the head, and the
  seat holds the pending-era document all the same. That
  is an invitee invited again after a decline or a
  revocation whose document stands: the address that
  finds the person is the address the kept document
  holds. A2's answer covers it, since it is the ledger's
  way.
- `fa_api` reads them as it reads any superseded pair, and
  the operator reads them by SQL. No route serves them:
  the document has no `versions/` routes, as the profile
  and identity PII have none.
- The fence treats them as it treats those two documents'
  pairs. A replacement hides nothing. A later removal of
  the seat's member PII hides from `fa_api` every pair
  that precedes it, these among them
  (`api/schema-postgres.ts:432-445`), and from the operator
  none.

An attempt whose statement finds the member PII head moved,
by a removal that landed first, starts again from its
reads, as one that finds the membership head moved does
(`api/invitations-domain.ts:1463-1474`): the next lands in
order on the tombstone.

`newPersonSiblings` (`:1212-1241`) loses its PII sibling,
and with it its `email` and `name` parameters, which that
sibling alone reads (`:1229-1239`): what is left lands the
identity. Sign-up calls it too, for a free address, with
the name its person typed (`api/authentication.ts:2511`),
and still owes that person an identity PII; from stage 3
it forms one itself, under "Sign-up". A pending invitation
sent again still stores nothing (`membershipTransition`,
`api/memberships.ts:236-243`), its member PII included. The
seed's invitation is the same statement
(`api/invitations-domain.ts:1077-1123`) and writes the same
document.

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
- pending is frozen, under concurrent writes too (B2);
- a declined or a revoked seat takes nothing from an
  organization admin (B1), and from its person DELETE
  alone; a removed seat takes DELETE alone.

So no caller can write a chosen address under such an
identity, and the freeze of the identity address
(`putIdentityPii`, `api/routes.ts:2722-2760`) keeps its
reason: an address that finds a person is not editable. The
handler treats two different addresses under one such
identity as the store's fault and throws.

Nor can any caller take the address away. Such a person's
seats are pending or revoked: a decline and an accept are a
signed-in person's, and a seat is removed only from
accepted. On those two states an organization admin's write
is refused, and the person's own door asks for a token
they do not hold until a password is set. So a
never-written person holds their address at every seat
until they set a password, and from then by source 1. "No
oracle", below, rests on that.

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
  held name is empty). Its ticket rides in the
  invitation's own statement (`:1445-1459`), so an
  invitation lands two statements and rings twice, its
  own and its delivery event's, whether a ticket rides or
  not (`tests/api-invitation-address.test.ts:698`,
  `:728-736`, `:869`).
- **Resend** (`postInvitationDelivery`, `:1547-1641`): the
  address is the pending seat's member PII's, which a
  pending seat always holds: the invitation wrote it and
  the freeze kept it (B2). A pending seat whose member PII
  holds no address is therefore no case of Resend's but
  the store's fault, and the handler throws, as the
  profile's PUT does for a seat with no identity document
  (`api/membership-profile.ts:113-118`).
- Call: **Resend answers and rings nothing by the invitee's
  identity PII or credentials** (K1). It reads no identity
  PII and mails the seat's address in every case. Its
  status, its headers, its body, the delivery event it
  lands, its count against the cap, and its rings are the
  same whether the invitee's identity PII is live, never
  written, or removed. Today it reads that document for
  the address and answers 409
  `the invitee holds no address to send to` where it is
  removed or holds none (`RESEND_NO_ADDRESS`,
  `api/invitations-domain.ts:1494`; `:1584-1589`). The
  read for the address and the 409 go, and the constant
  with them: no case of it is left. That
  409 tells an organization admin that a person erased
  their account, which word 4 keeps to the person. So an
  erased invitee is mailed again, at the address the
  organization typed, as an invitation of that address
  mails it. Nothing they follow there restores their
  sign-in ("No resurrection"). The sign-in link finds no
  person at an erased address (`identityByEmail`,
  `api/authentication.ts:1884-1891`), and a set-password
  link's ticket is refused where its person's identity
  PII is a tombstone (`judgePasswordTicket`,
  `api/password-tickets.ts:251-253`). Each answers
  sign-in's 401, lands no row, and rings nobody, and its
  reason goes to the process's log, which no organization
  admin reads (`api/api.ts:1470-1480`). Two ways were not
  taken: keeping the 409, which is the disclosure, and
  answering 201 with nothing sent, a delivery the ledger
  records and no mail carries.
- Call: **Resend reads the seat's member PII first and the
  invitation's head after it** (L1), and judges the seat
  on that later read, in the order of today's answers
  (`:1570-1592`). The two reads are not one snapshot, and
  a member PII moves: an accept that lands between them
  replaces it, and a decline and its person's removal
  leave it a tombstone. A head the request's tag still
  names says no seat write landed since the client read
  it, and no document write lands on a pending seat (B2),
  so the document read is the invitation's. Resend mails
  the address the invitation wrote, or answers the seat's
  own 409 or 412, and throws only where the store is at
  fault: a seat pending under the tag the request names
  whose member PII is not the pending-era document. The
  reason: it adds no read and no answer, and keeps the
  head read every membership handler makes. Not taken:
  one statement for both, the collections' batch read
  (`api/db.ts:162-167`), which is one snapshot and reads
  the seat by a filter on its collection, a second shape
  of read for answers the order already fixes; and the
  tree's order, the head first (`:1569`), with the
  document judged as H1 judges it, whose 409 names a
  state the handler has not read.
- Call: **the invitee's credential heads choose Resend's
  mail, and its ticket rings nobody** (L2). Resend reads
  the credential heads, as today (`:1593-1595`): the
  set-password link, with the name hint
  (`setPasswordLinkOf`, `api/mail-messages.ts:23-30`),
  where the invitee holds no password credential of any
  status, else the notice. From stage 3 that is the
  person whose identity PII was never written, since the
  statement that lands a person's first password
  credential lands their identity PII; where it is not,
  the page's own recovery shows or hides the field
  (`web-app/auth/set-password.ts:537-558`). A person who
  ever set a password is mailed the notice, whatever that
  credential's status now, and one whose password is
  revoked recovers by forgot password, which mails their
  identity PII's address. The reason (the controller's
  call, on a security finding against stage 3's first
  commit): the seat's address is the one the organization
  typed, and a person who set a password may since have
  moved their identity PII to another address and revoked
  that password. A ticket mailed to the seat's address
  would then let whoever reads the address they left set
  their password, since the verdict reads a live identity
  PII and a credential older than the ticket as live
  (`judgePasswordTicket`). A person with no password
  credential has never signed in, so has never moved their
  address. Today Resend mints wherever no live password
  stands (`holdsLivePassword`, `:1199-1204`), which is
  safe only while it mails identity PII's own address, the
  read K1 removes. The invitation's own statement keeps
  that rule: it mails the address by which it found its
  holder. Not taken: reading identity PII's head to mint
  only where it holds the seat's address, the read K1
  removes; and a ticket that keeps the address it was
  mailed to, refused where identity PII holds another,
  which "The ticket holds no address" rules out.
  That read reaches the mailed text, which only the
  invitee reads, and nothing an organization admin is
  answered or hears. The ticket lands in a statement of
  its own before the send
  (`api/invitations-domain.ts:1609-1624`), and that
  statement rings nobody (`EVENT_FOR_NOBODY`,
  `shared/notifications.ts:18-22`), as forgot password's
  ticket does (`api/forgot-password.ts:190-191`): its
  context names that event (`SiblingContext`,
  `api/message-pair.ts:1066-1072`). So every Resend rings
  once, with its delivery event. Today the ticket's
  statement rings the organization, the invitee, and the
  actor (`tests/api-invitation-resend.test.ts:732-740`),
  so an organization admin's notification stream hears
  whether the invitee holds a live password, the fact a
  delivery event keeps from them (ARCHITECTURE.md
  `:1218-1220`). A ticket is one statement more, a row
  and its time, so TODO.md's "Invitation timing" names
  Resend too. Not taken: mailing every invitee the
  link, which replaces a live password and lives up to
  fourteen days (`INVITATION_TICKET_LIFETIME_SECONDS`,
  `api/password-tickets.ts:61-62`), worse than the ring
  it closes; and reading identity PII's head for the
  hint, the read K1 removes.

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
  none. No door leaves such a person without one ("Who
  holds an address"); the case is theirs whose revoked
  row's address the operator removed by SQL (B1), so it is
  an answer and not the store's fault.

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

Why the hold (A1: "Keep the hold (Recommended)"). The
redemption reads the address from a member PII and writes
it into identity PII, where sign-in finds it. No door takes
that member PII from a person who has set no password (B1,
B2), so no door frees the address between a redemption's
read and its statement. One writer can: the operator,
removing a revoked row's address by SQL while its link is
redeemed. Without the hold a stranger then signs up at the
freed address and becomes its holder; the link writes a
second identity PII with that address, and sign-in by
address has two answers. Under the hold the redemption and
the sign-up queue, and the second reads the first's result.
The operator's reasons, as put: "Every statement that gives
a person a sign-in address decides under the hold, one rule
(Uniformity), and one address can never end with two
people, even against a SQL removal (Reliability)."
`landHoldingAddress` is the mechanism and "Transaction
bodies await only row ops" holds: the password is hashed
and the pairs are formed before the transaction, as
`authorizeSetPassword` does today.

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

A completion for a free address creates its person, and
that person signs in at once, so they hold identity PII
from that statement. Today `newPersonSiblings` lands both
rows for it, the identity and its PII with the typed name
(`:2511`). From stage 3 that function lands the identity
alone ("What an invitation writes"), and `signUpSiblings`
forms the identity PII genesis itself, beside it. So both
standings write one row, formed in one place: the identity
PII, a handler's genesis, `{ name: <typed>, email: <the
link's address>, phone: '', bio: '' }`. A free address adds
the identity's own row before it, and an unclaimed person's
identity already stands.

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
  person holds no address, the operator having removed it,
  answers that 401 and no other. A revocation ends no link
  (B1): the verdict reads the ticket, the credentials, the
  identity, and its PII, and nothing of the membership
  (`:226-263`), today and after. The link's own expiry ends
  it, the invitation's or fourteen days from the request,
  whichever is earlier (`invitationTicketExpiry`,
  `:70-80`).
- **One person per address.** The hold
  (`fa_identity_creation_hold`,
  `api/schema-postgres.ts:403-407`) serializes every
  statement that creates a person or gives one an address,
  and each reads the holder again inside it
  (`api/invitations-domain.ts:1249-1262`). Kept, and the
  first password joins those statements (A1).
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
- **No oracle in the identity either.** A row names its
  identity, and the same address invited twice names the
  same one only while its holder stands. Under 6b a new
  address's holder stands by source 2, on the seat's
  member PII; an account's stands by source 1. Were an
  organization admin able to remove that member PII, the
  second invitation of a new address would mint a second
  person where another organization's seat did not hold
  the address too, and the changed id would say that
  nobody else held it. B1 closes that: no write of an
  organization admin, in this organization or another,
  changes who holds an address.
  - On a pending seat every write is refused, under
    concurrent writes too (B2).
  - On a declined or a revoked seat an organization
    admin's PUT and DELETE are refused.
  - On an accepted or a removed seat their writes land.
    Its person has signed in, so their identity PII was
    written, and who holds their address is read from it
    alone, whatever the member PII says.
  - The person's own DELETE needs a token, so a password,
    so identity PII: the same.
  - `identities/:id/pii` is behind the identity fence,
    which admits an organization admin for an accepted
    seat only (`membershipOf`,
    `api/memberships.ts:295-309`), and stage 4 closes it
    to them altogether.

  So an address revoked and invited again is served the
  row's own identity, a new address as an account
  (`tests/invitation-surfaces.test.ts:387-402`, which
  holds today because an invitation writes identity PII,
  and after by B1).
- **A fact kept: an erase shows in the identity** (K2).
  One write does move a holder: the erase of identity PII
  (5b), the person's own after stage 4. An address invited
  again after it finds nobody and makes a new person, as
  today (`api/invitations-domain.ts:1404-1411`). So an
  organization admin who typed that address in an
  invitation, and invites it again, is served a new row
  under another identity id. For a person who has not
  erased they are served the row they had: unchanged
  where it is pending (`:1416-1418`), pending again under
  its own id where it is declined, revoked, or removed,
  and a 409 where it is accepted (`:1419-1421`). The row
  they had stands beside the new one. An organization
  that never typed the address is shown nothing: its row
  is new either way.

  The sign tells them that the person erased their
  account. Nothing else a person or an organization admin
  does gives it: no door changes a sign-in address
  (TODO.md, "A verified change of a person's address",
  `:2535`), and a door that did would give the same sign.
  One other writer gives it, the operator, removing by
  SQL the address of a person who has set no password
  (B1).

  The tree offers no close that keeps "No resurrection".
  An erased identity holds no address to be found by. An
  invitation served on its row is one nobody can accept,
  or one whose link restores its sign-in. And a row's id
  names its identity on every route (`membershipNameOf`,
  `shared/membership-name.ts:11-18`). So the fact stands
  as it does today, and it goes to the operator with this
  design ("The operator's decisions").

### What an invitee reads

- **The inviter.** `GET
  identities/:id/invitations/:membership-id/inviter` serves
  `{ id, name }` (`getInvitationInviterOnIdentityNest`,
  `:565-593`; `nameReader`, `:525-527`), while the
  invitation stands, pending and unexpired
  (`standingInvitation`, `:506-519`). The inviter is the
  pending head's requester (`:578`). The name is read from
  the inviter's member PII in the inviting organization,
  where today it is their identity PII's. The controller's
  call keeps it to the name: an invitee is no member and
  reads no member's document.
- Call: **the inviter read judges the inviter's seat**
  (G3). In its one read transaction it reads the
  invitation, then the inviter's membership in the
  inviting organization, and then, only where that seat
  is accepted or removed, the seat's member PII. Those
  are the states whose document is a member's
  (`MEMBERSHIP_VIEW_STATES`, `api/membership-gate.ts:54-57`).
  By the inviter's seat and that document's head:

  | Inviter's seat | Live | Never written | Removed |
  |---|---|---|---|
  | accepted | 200 | 404 | 410 |
  | removed | 200 | 404 | 410 |
  | pending, declined, or revoked | 404 | 404 | 404 |

  The 404 is the one the read gives today where the
  inviter holds no document (`:584`), and the 410 is
  today's for a removed one. **A removed inviter is named
  while their seat is removed**, since their document
  stays (4a). Removed and invited again, their seat is
  pending and its document is the pending-era one (W2),
  whose name is empty and which organization admins and
  its person alone read (3a, J1). The read then answers
  404, as for a document that does not exist for the
  invitee, and it still does after that invitation is
  declined or revoked, whatever the document's head: the
  seat is judged and the document is not read. Once that
  invitation is accepted the inviter is named again, by
  the document their accept wrote. The read never serves
  `name: ''`. Its reads are not one snapshot ("Under READ
  COMMITTED the reads are not one snapshot",
  `api/invitations-domain.ts:674-679`), so an invitation
  of a removed inviter can land between the seat's read
  and the document's, and the document read is then the
  pending-era one under a seat read as removed. The read
  answers the same 404, by the judgment every read
  shares, with the invitee as its reader (H1, "Who does
  what, by seat state"). An inviter with no membership in
  the inviting organization is answered that 404 too; no
  door makes one, since an invitation is an organization
  admin's write. Every inviter is a person: an AI or a
  service member is never an organization admin
  (`SERVICE_ADMIN_REFUSAL`,
  `api/validators.ts:1837-1839`;
  `api/invitations-domain.ts:1880-1888`). So an accepted
  or a removed inviter's seat is a human seat, which
  holds a member's document from its accept, its
  founding, or its seed, until its person or an
  organization admin removes it. The invitee's card draws
  a 404 as it draws a 410, the card without its "Invited
  by" words (`nameOrAbsent`,
  `web-app/invitations/index.ts:41-62`;
  `web-app/app/presenters/invitation-list.ts:93-99`), so
  the page needs no change for it.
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
- **Their own pending seat's member PII**, on their own
  door (J1): 200, the typed address and three empty keys.
  No page reads it: the accept form fills from their
  identity PII, the read above (word 6).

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
   pending-era head.

A pending seat always holds that head, a live PUT: the
invitation wrote it and the freeze kept it (B2). A pending
seat whose slot holds no pair, or a tombstone, is the
store's fault, and the handler throws; it has no genesis
branch.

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
  but allows manual override"), and not the pending
  seat's member PII, though the person may read that too
  (J1). A person with no identity PII, a 404 or a 410, is
  shown empty fields.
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
- H1 holds: to a reader who is not an organization admin
  a row carries no `pii` where the document read is the
  pending-era one, by the judgment every read shares
  ("Who does what, by seat state"). An invitation that
  lands between the seats' read and the documents' is
  the case: its row reads as removed and its document as
  pending-era. The join is handed its reader as it is
  handed the profile's (`profileJoinFor`, `:597-605`),
  and it judges a name by the document and the seat
  today (`:649-656`). An organization admin's row
  carries the pending-era document whole, in either
  view.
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
  else. It reads the join as any member does (`:31-40`),
  so no name it serves is a pending-era document's (H1).
- **Membership search** (`membershipSearchFields`,
  `api/membership-search.ts:93-119`): today `invitee_name`
  and `invitee_email` (`:106-107`); after, `pii.name` and
  `pii.email`. Call: a search matches the name and the
  address, as today; phone and bio are read, not searched.
  The memberships QUERY and the organization QUERY match
  what the join serves their caller (`:43-57`;
  `api/organization-search.ts:68-72`), so a plain
  member's search matches no pending-era address (H1).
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
  `piiLatch` beside `profileLatch`. Where the read finds
  none, never written (404) or removed (410), the latch is
  `'creates'`, as the profile's read makes its own
  (`getMembershipProfile`, `:208-238`).
- **`putMemberPii`** (`:310-328`): today `PUT
  identities/:id/pii`, sending back the address it holds.
  After, PUT on the organization's door with the four
  fields and the latch. The address pinning goes. So does
  the branch that sends no precondition for a member who
  held none (`:324`): the member PII PUT's class is
  `required`, and `'creates'` sends `If-None-Match: *`
  (`latchFields`, `client/request-context.ts:104-105`).
  That is all an organization admin's write over a
  document the member removed needs of the client (C2).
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
  On a member who removed their own details the form opens
  with the four fields empty and its save creates the
  document again (C2), by the `piiLatch` under "Client
  readers"; a save that changes none of the four sends no
  member PII PUT, as today (`:806-807`).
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
the first password, and sign-up. An invitation reads it
too, to find who holds the address typed and whether the
link asks for a name; what that serves an organization
admin is the identity the address finds (K2). Resend reads
none of it (K1). The operator reads every pair by SQL as
`fa_owner`, which is all "except for system operator"
means (the controller's call).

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
   conjunct that reads it (`:874-876`), since an empty set
   is dead code. The guard that conjunct sits in stays
   (`:871-889`): it refuses an organization admin's write
   of an identity that holds an accepted seat in another
   organization (G2). That write is then 403 on every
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
   Replaced whole in stage 3, and nothing of it kept:
   Resend mails the seat's member PII's address and
   answers and rings nothing by the invitee's identity PII
   or credentials (K1).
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
  organization alone. The person's door to their member
  PII is not one of those: it answers its person and no
  one else, an organization admin included, at the gate
  (G1, "The gate"). An organization admin reads and
  writes a member's member PII on the organization's
  door.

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
> closed `identities/:id/pii` to everyone but its person,
> and built their door to member PII closed the same way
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
- **The hold in a seed.** A seeded member PII lands through
  the handler, so inside the rehearsal's one transaction,
  which the handler's read of the seat and its own
  transaction both re-enter (`RehearsalBackend`,
  `api/ledger-seed.ts:190-204`). The hold there is the
  memory backend's, the check that the organization's
  document landed in an earlier wave, as it is for a
  seeded flow (`api/mock-data.ts:1005-1018`). The
  statement runs the pair as the seed formed it, and its
  row lands: the seat's slot holds no pair before it. It
  rings nobody, as the seed's formed pairs do
  (`EVENT_FOR_NOBODY`, `shared/notifications.ts:16-22`).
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
   validator, both doors with the removal's rule by seat
   state (B1), the person's door's refusal at the gate
   (G1) and its read in every seat state (J1), the
   judgment of the document every read shares, asked
   first by the organization's door's GET (H1), each
   write's read of its seat and the organization hold it
   then runs under (B2, D1, E1), the branch of
   `writeEventFor` that names the seat from both doors
   (F1), the fence's third case and its memory twin, the
   invitation's pending-era write, over a kept document
   too (W2), beside the identity PII it still writes, the
   accept's statement and form, the seatless self-read,
   the founder's document at sign-up, and the seeds.
   *At its end:* every pending invitation holds the typed
   address in member PII; every seat accepted, founded, or
   seeded holds a member's document; an invitee is asked
   for their details. Pages still name people by identity
   PII, so a person who overrides their name at the accept
   sees the old one on the roster until stage 2.
2. **Read a member by their member PII.** The join's `pii`
   key, the names, the search, the member map, the Members
   list, detail, and Edit form, the palette, the
   invitations list's address, and the inviter's name, by
   the inviter's seat (G3). The join and the inviter read
   each ask stage 1's judgment of the document (H1).
   *At its end:* every page but the Identities page shows a
   member by that seat's member PII and sends no identity
   PII request for anyone but its reader. The Identities
   page is the one left: it still reads each person's
   identity PII, names and shows them by it, and erases it
   with Remove PII, through the route's `admin` branch,
   until stage 4 ("Identity PII closed", path 9).
3. **Write no identity PII for an invitee** (6b). The
   invitation's statement, the holder of an address, the
   first password under the hold, sign-up's standing and
   its own identity PII genesis, and Resend: the seat's
   address, its two reads in their order (L1), no read of
   identity PII and no 409 by it (K1), and a ticket's
   statement that rings nobody (L2).
   *At its end:* an invited person holds identity PII from
   the moment they set a password and not before; no
   request of an organization admin writes any; and Resend
   answers and rings alike for every invitee.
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
  PII after the accept (W1; TODO.md `## Next`).
- A removal, by an organization admin, of the address a
  declined or a revoked invitation holds (B1).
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
  stale, 428 unconditioned, and 409 for a seat state that
  refuses the write. A 412 answers a precondition the
  client declared and no other: a tag that does not name
  the head, or the create precondition over a live
  document. No handler declares a latch, and the unit adds
  no 409 for a write that stayed contended ("The
  organization hold").
- **Transaction bodies await only row ops.** Validators,
  the name rules, the hash, and pair forming run before
  each statement: the accept's, the invitation's, and the
  first password's under the identity-creation hold. A
  member PII write's transaction awaits the organization
  hold, its reads, and its statement.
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
  It adds reads, one freeze, and one removal rule (B1),
  and no document.
- **An index document, address to identity.** Refused: a
  second place an address lives, with its own removal and
  its own fence case. It would have let an organization
  admin remove a revoked invitation's address and still be
  served the same person; the operator took the removal
  rule instead (B1).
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
  Its leg that revokes both and invites both again
  (`:387-402`) stands as written, through every stage.
  `:450` 'the memberships view still joins the name…': it
  joins the member PII whole. `:642` 'the address joined is
  the live one…': it is the seat's.
- `tests/invitation-pii-read-transaction.test.ts`: the join
  reads member PII heads in the seat's transaction.
- `tests/api-memberships-query.test.ts`,
  `tests/api-organization-query.test.ts`: a match is on the
  member PII's name or address.
- `tests/api-invitation-names.test.ts:572-847`: each
  inviter case reads the inviter's member PII in the
  inviting organization. `:662` 'an inviter with no
  details answers 404' stands, for a seat its fixture
  lands with no member PII. `:695` 'a demoted or removed
  inviter is still named' holds while the seat is removed
  and gains the legs of an inviter invited again (G3,
  under "New pins"). `:714` 'an inviter's empty name is
  served as stored' has no case left: no door writes a
  member's document with an empty name, and the read
  serves none. `:757` 'an inviter minted by an invitation
  is named' names them by the name their accept sent,
  where today it is `''`.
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
  verdict's three cases. No door leaves a person who has
  set no password without an address, so the fixture lands
  that removal past the doors, as the operator's SQL would.
- `tests/api-invitation-resend.test.ts`: the address is the
  seat's. `:1038` 'an invitee with no address is 409': the
  removed and the blanked invitee are each answered 201
  and mailed at the seat's address (K1). `:616` 'Resend to
  a new address mints a ticket…' rings once, the delivery
  event's (`:732-740`); `:1211` 'a sender that throws…'
  rings nobody (`:1257-1262`) (L2).
- `tests/identity-creation-hold.test.ts`,
  `tests/pg-races.test.ts`: two invitations to one new
  address make one person, found through member PII.
- `tests/pg-races.test.ts:2430`, `:2458` 'a sign-up and a
  set-password link for one person: one password, …': both
  write the identity PII genesis and both wait at the hold,
  where today "Set-password takes no hold, so only the PII
  head both latch stands between them" (`:2424-2429`).
- `tests/invitation-surfaces.test.ts:312`: the leg at
  `:387-402` is the pin that an address revoked and invited
  again is served the row's own identity, a new address as
  an account. From this stage it holds by the revoked
  seat's member PII, which B1 keeps from an organization
  admin's removal.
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
- Each state's row of both tables: the three readers, the
  PUT on each door, and the DELETE on each door. Each
  write's row holds under a concurrent move of its seat,
  with no exception: the seat judged is the seat landed on
  ("The organization hold"). The pins of the hold below
  name the races.
- A pending seat's member PII refuses PUT and DELETE from
  both doors, 409.
- A pending seat's person reads its member PII on their
  own door, 200 with the pending-era body: the typed
  address, and an empty name, phone, and bio (J1). For a
  person seated in another organization and for one with
  no seat anywhere, and with the same body after a
  decline and after a revocation. On the organization's
  door a plain member's GET of that pending seat answers
  404 and an organization admin's 200.
- On an accepted seat whose member removed their own
  member PII, an organization admin's PUT under the create
  precondition lands, and the roster names the member by it
  (C2). The member's DELETE then lands again, and each pair
  names its own requester. The same PUT with no
  precondition is 428.
- On such a member the Members page's Edit form opens with
  the four fields empty, and its save lands and names them
  (browser; from stage 2, where the form writes member
  PII).
- An organization admin's DELETE on a declined seat and on
  a revoked seat is 409 and stores nothing (B1). Its whole
  answer is the same for a new address's seat as for an
  account's (`tests/fixtures/whole-answer.ts`). The
  person's own DELETE on each lands.
- An organization admin's DELETE on an accepted seat and on
  a removed seat lands.
- The hold's order, on a backend that records a write's
  reads and what its transaction calls, in the form of
  `recordingBackend`
  (`tests/fixtures/recording-backend.ts:19-50`): a member
  PII PUT and a member PII DELETE each read the seat's
  membership head before their transaction opens, call
  `holdOrganization` with the seat's organization first
  in it, read the seat's membership head again after the
  hold, and run their statement on that transaction, on
  each door. It is the memory suite's pin of the hold. A
  memory transaction admits no other write, and the
  statement runs on the transaction's own view, so no
  memory seam lands a write between a judgment and its
  statement, `interleaved`
  (`tests/api-set-password.test.ts:471-496`) included. The
  races are Postgres's, below.
- A member PII DELETE paused in its transaction after its
  read of the seat, with an invitation of its person
  started under the pause: the invitation waits on the
  paused removal and lands after it, 201, in order on the
  tombstone; the DELETE answers 204; and the seat ends
  pending and holds the typed address. On the person's
  door from a declined and from a revoked seat whose
  document stands, the legs a latch on the head does not
  hold, and from a removed seat on each door (B2, D1).
  On Postgres, in `tests/pg-races.test.ts`, beside `:1391`
  'a seat removal under a paused flow PUT lands after it
  or refuses it'. Its seam pauses after the seat's read,
  as `pausedAfterRosterRead` (`:389-457`) pauses after the
  roster's, and `racedUnderPause` (`:1085`) runs it.
- The other order: that invitation paused once it has
  taken the organization's row (`pausedAfterTake`,
  `tests/pg-races.test.ts:631-649`), with the DELETE
  started under the pause. The DELETE waits on it
  (`lockWaitersBlockedBy`, `:655-673`), answers 409 for
  the pending seat, and stores no tombstone; the seat
  holds the typed address. On Postgres, beside `:1466` 'a
  flow PUT under a paused seat removal is refused or
  precedes it'. It is also the pin that the read under the
  hold is the one judged (E1): the DELETE's read before
  its transaction sees the seat the invitation has not
  yet moved, and the read under the hold sees what
  committed while the hold waited.
- A member PII PUT paused in its transaction after its
  read of an accepted seat, with that seat's removal
  started under the pause: the removal waits and lands
  after the PUT, whose pair precedes the removal's, and
  the removed seat holds the PUT's document. On Postgres,
  beside `tests/pg-races.test.ts:1391`. This is the pin of
  the four-write corner. Its four writes are the seat's
  removal, an invitation of its person, that invitation's
  decline or revocation, and the person's removal of the
  document; the first of them does not land inside the
  PUT's transaction, so none does. With the PUT sent after
  the four, it answers 409 for the declined or the revoked
  seat, which is the tables' row.
- No Postgres pin that shares do not wait on shares is
  owed. The hold is the one function a flow write calls,
  and its share is pinned there
  (`tests/pg-races.test.ts:1742`, 'a flow PUT under a
  paused flow PUT of the same organization lands without
  waiting').
- With another removal landed after the gate's read of the
  document and before the handler's transaction, a DELETE
  sent with no `If-Match` answers 204 and appends nothing,
  and one sent with `If-Match` answers 412. By a seam that
  runs its write before the handler's transaction opens,
  the one gap a memory test reaches.
- In that gap, with a seat move landed after the handler's
  first read of the seat: a DELETE on the person's door
  from a revoked seat whose document stands, its person
  invited in the gap, answers 409 and stores no tombstone;
  a PUT on an accepted seat, the seat removed in the gap,
  answers 409 and stores nothing. The read under the hold
  is the one judged (E1).
- A DELETE whose `If-Match` names a head that is not the
  document's answers 412; on a pending seat it answers the
  409 first (RFC 9110 §13.2.1). So does a PUT on a seat
  that is not accepted, whatever its precondition. A PUT
  under the create precondition over a live document
  answers 412.
- A PUT on the person's door whose id names an
  organization that has no document answers 404, opens no
  transaction, and stores nothing (E1).
- A PUT with an empty name is 400 on each door: over a
  live document, over a removed one, and where none was
  written. An accept with an empty name is 400 and stores
  nothing. Of the seeded documents the seeded
  invitation's alone holds an empty name. So the empty
  name is the invitation's alone (H1).
- Each refused name, phone, and bio is 400; a non-mailbox
  address is 400.
- An AI seat and a service seat take none: GET 404, PUT
  409.
- PUT with no precondition is 428; a stale tag is 412;
  DELETE of one never written is 404 and of one removed is
  204 with nothing appended.
- GET of a removed document is 410, and `fa_api` reads no
  pair that precedes the removal, on Postgres and on the
  memory backend.
- Each line of "What each caller is answered".
- On the person's door every caller who is not the path's
  identity is answered 403 on GET, PUT, and DELETE (G1).
  One request is answered the same whole answer
  (`tests/fixtures/whole-answer.ts`) whichever caller of
  that section's table sends it: a plain member and an
  organization admin of the id's organization, a plain
  member and an organization admin who share another
  organization with the person, a member who shares none,
  and a caller with no seat anywhere. A PUT with no
  precondition, with a tag that does not parse, and with
  a body the validator refuses answers that 403 too, and
  never 428 or 400.
- The oracle's own pin: a co-member's DELETE on the
  person's door, the id at another organization, answers
  that 403 whether the person's member PII there is live,
  removed, or never written, with `If-Match` and without.
  For a plain member and for an organization admin, and
  for an organization admin whether or not the person
  holds an accepted seat in another organization. It
  reads nothing of the person's, no seat and no document,
  on the backend that records a request's reads (the
  hold's pin above), and it stores nothing.
- On the organization's door each refusal of a caller is
  the same whole answer whether the document is live,
  removed, or never written: a caller with no seat, a
  member of another organization, a plain member's PUT
  and DELETE, and an organization admin's request whose
  id names another organization.
- A plain member's GET on the organization's door of a
  declined seat and of a revoked seat answers 404 where
  its person removed the document, as where it stands.
- The judgment of the document (H1), on a removed seat
  whose document is the pending-era one, a state the
  fixture lands past the doors. A plain member's GET on
  the organization's door is answered the same whole
  answer as their GET of a pending seat's
  (`tests/fixtures/whole-answer.ts`). An organization
  admin's GET serves the document whole. It is the memory
  suite's pin of the judgment at the door: a memory
  transaction admits no write between a read's two
  statements, so the races are Postgres's, below.
- A plain member's GET on the organization's door paused
  after its read of a removed seat, with that member
  invited again under the pause: the invitation lands,
  201, and the GET answers the 404 a pending seat answers
  that reader. Under an organization admin's GET the same
  race answers 200 with the pending-era document (H1). On
  Postgres, in `tests/pg-races.test.ts`, run by
  `racedUnderPause` (`:1085`) over a seam that pauses a
  read after its read of one membership's head (`readHead`,
  `api/invitations-domain.ts:438-445`), in the shape of
  `pausedAfterRosterRead` (`tests/pg-races.test.ts:389-457`).
- The join's judgment of the document (H1; from stage 2),
  on that fixture's removed seat. A plain member's
  `memberships/` read and their read of the seat carry no
  `pii` on its row; their memberships QUERY for the typed
  address matches nothing; `memberNamesOf` names nobody
  by it; and an organization admin's rows carry the
  document whole.
- A plain member's `memberships/` read paused after its
  read of the organization's seats, with a removed member
  invited again under the pause: the invitation lands,
  201, and the removed row carries no `pii`. Under an
  organization admin's read the row carries the
  pending-era document (H1; from stage 2). On Postgres,
  in `tests/pg-races.test.ts`, over a seam that pauses a
  read after the roster's (`organizationMembershipHeads`,
  `api/memberships.ts:353-364`).
- A former member with no seat anywhere reads and removes
  their own, and cannot replace it (C1).
- A write on the person's door rings the seat's
  organization and not the caller's claim organization. A
  seatless caller's write rings the seat's organization
  too.
- A write on the organization's door rings the seat's
  identity, beside the organization and the actor (F1).
  Each of these by what the statement's inserted rows
  rang (`rungOf`,
  `tests/fixtures/recording-backend.ts:54-65`), for a PUT
  and for a DELETE.
- `writeEventFor` answers the seat's organization, the
  seat's identity, and the actor for each of the two
  member PII patterns, whatever organization it is handed,
  none included; and for the profile's pattern the
  organization it is handed and the actor, as it stands
  (beside `tests/operation-bell.test.ts:481`
  'writeEventFor names the route identity and the actor').
- A seeded member PII, landed by the document's own write
  with the pair the seed formed, rings nobody. The seeded
  invitation's rows carry the invitation's event, as they
  do today (`postSeedInvitation`,
  `api/invitations-domain.ts:1114-1121`).
- Erasing identity PII leaves every member PII of that
  person as it was (5b).
- Removing a member (`accepted` to `removed`) leaves their
  member PII readable by every member (4a); restoring them
  serves it again and writes nothing.

The invitation and the accept:

- An invitation lands the pending-era member PII in its
  statement, for a new address and for an account alike.
- A removed member invited again holds the pending-era
  document over the kept one (W2), and so does an invitee
  invited again after a decline or a revocation. The kept
  document's pairs are in the ledger as they landed,
  superseded: `fa_api` reads them until that document is
  removed, and the owner reads them after it too. An
  invitation over a kept document that is the pending-era
  one, byte for byte, lands no member PII pair, which is
  the ledger's usual way (API.md `## Conditional classes`:
  "A matched row is skipped"); the kept pair stays the
  head (A2). That is an invitee invited again after a
  decline or a revocation whose document stands: the seat
  reads as any pending seat, and its person's DELETE
  answers 409.
- An invitation whose seat's member PII is a tombstone
  lands in order on the tombstone.
- A pending invitation sent again writes no member PII.
- An accept with no `pii` is 400 and stores nothing; a
  decline, a revocation, and a removal that send `pii` are
  400.
- An accept lands the seat and the member PII in one
  statement; a stale `If-Match` lands neither.
- An accept on a pending seat whose member PII is absent or
  a tombstone, a state the fixture lands past the doors,
  throws and stores nothing: no genesis branch answers it.
- A seatless invitee reads their own identity PII, 200; is
  refused another's, 403; and is refused a PUT of their
  own, 403.
- The inviter read by the inviter's seat (G3; from stage
  2). An accepted inviter and a removed one are named by
  their member PII in the inviting organization, and
  each answers 410 once that document is removed. A
  removed inviter invited again answers 404 while that
  seat is pending, and after its decline or its
  revocation whether its document stands or its person
  removed it, and no answer holds `name: ''`. Once they
  accept, the read names them by the document the accept
  wrote. For an inviter whose seat is removed and whose
  document is the pending-era one, the state the fixture
  lands past the doors, the read answers 404 (H1).
- That read paused after its read of a removed inviter's
  seat, with the inviter invited again under the pause,
  answers 404 (G3, H1). On Postgres, in
  `tests/pg-races.test.ts`, over the seam of the door's
  GET, which pauses after one membership's head is read.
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
- After its invitation is revoked the link still sets the
  first password, as today (B1). Its person then holds an
  account and no seat, reads the revoked seat's member PII
  on their own door, and removes it there.
- An address invited, revoked, and invited again is served
  its first row's identity, in each of three cases: a new
  address, one another organization's pending seat holds,
  and an account's. No request of an organization admin
  between the two invitations changes that: each write of
  theirs on the revoked seat's member PII is refused.
- A link whose person's address was removed past the doors
  answers sign-in's 401 and stores nothing.
- With that removal and a stranger's sign-up at the same
  address raced against the redemption, one identity holds
  the address (Postgres; A1).
- A sign-up to a free address lands the identity and its
  identity PII, the typed name and the link's address, in
  the one statement; a sign-up by an unclaimed person lands
  the identity PII as a genesis.
- An erased person invited again at their old address is a
  new person; the erased identity's sign-in stays over.
- An invited person who has set no password is answered
  sign-in's 401 and forgot password's 202 with no mail.
- Resend mails the pending seat's address. On a pending
  seat with no live member PII, a state the fixture lands
  past the doors, it throws and sends no mail.
- Resend answers an invitee whose identity PII is live, one
  whose identity PII was never written, and one whose
  identity PII is removed alike, none of the three holding
  a password credential: the status, the headers, and the
  body, the delivery event it lands, the mail's kind,
  hint, and address, and the rings (K1).
- A Resend's ticket statement rings nobody: a Resend rings
  once, its delivery event's, whether a ticket rides or
  not (L2).
- A Resend mints no ticket for an invitee who ever set a
  password: one whose password is revoked, and one who
  also moved their identity PII to another address, are
  each mailed the notice at the seat's address, and
  answered as an invitee with no password credential is
  (L2).
- An accept that lands between Resend's two reads, after
  the member PII's and before the head's, answers the 409
  of a seat that is not pending and sends no mail (L1).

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
member's details; a member removes their own details and
an organization admin writes the seat's details again (C2);
a person erases their identity PII and each organization
still names them. In the C2 case the member's removal is a
request on their own door, which no page offers yet (W1);
the roster then reads "Member without PII", and the
organization admin's write is the Members page's Edit
form.

## Documents this unit changes

- **API.md.** `## Dispatch order` item 6 (`:81-120`): the
  identity fence's first answer, the self-only refusal of
  the person's door to member PII (G1); the fence without
  `MEMBER_DETAIL_WRITES`, its guard kept (G2); and
  identity reads without `pii`. `## QUERY` (`:466`): what
  the memberships QUERY matches. `## Compositions worth
  knowing`: the invitation (`:628-705`), its statement and
  its 409 row; where PII is stored (`:758-781`); the text
  rules' doors (`:907-918`); the invitee's two name reads
  (`:1000-1025`), where the inviter is named by their
  seat (G3); Resend (`:685-716`), whose address is the
  seat's, whose 409 row loses "the invitee's live PII
  holds no address" (K1), and whose ticket's statement
  rings nobody (L2); the organization nest's joins
  (`:1026-1042`); the first password (`:1232-1248`); sign-up
  (`:1276`); and a new composition, Member PII, with the
  two state tables, both doors and whom each refuses
  before it reads (G1), a read's judgment of the document
  beside the seat (H1), the person's read of their own in
  every seat state, pending included (J1), a former
  member's read and removal (C1), what a PUT lands over
  (C2), the read of the seat and the organization hold
  both writes run under, with their answers in order,
  and whom a write rings (F1). `## Conditional classes`
  (`:483-542`): the member PII PUT joins the `required`
  row and its DELETE is one of the `optional` row's
  (`:499-500`). The unit adds no latch a handler declares
  and no refusal to that section.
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
  member PII; the inviter's name is its exception. `## How
  a change reaches a page` (`:1667-1685`): a member PII
  write names its seat's organization, its seat's
  identity, and its actor, as a membership does (F1).
- **SCHEMA.md.** `## Secrets` (`:223-253`): what a ticket's
  redemption reads. `## The fence` (`:293-300`): three
  cases. `## PII removal is a tombstone` (`:335-366`): who
  removes which document, an organization admin by seat
  state (B1); that a member's own removal does not bind
  the organization (C2); what the erase leaves; what an
  invitation written over a kept document keeps (W2); and
  the two received pairs a removal does not reach.
  `SCHEMA.svg` is regenerated (`./bin/test schema`).
- **TEST-PLAN.md.** AA2 and AA3; Zero-membership landing;
  Forgot password and set-password; Sign-up; Members list;
  Membership invitations; Member panel — Human; and the
  Identities cases G45 and G46, whose Remove PII is the
  caller's own. The new walk cases above.
- **AGENTS.md**, `## Invariants that bite`, Foreign ids
  404; foreign paths 403: a co-member's identity PII is
  403, as a foreign identity's is, and so is another
  person's door to their member PII, to a co-member and
  an organization admin alike (G1). Transaction bodies
  await only row ops (`:967-982`), which names the share
  on the organization's genesis row as a flow write's: it
  is a flow write's and a member PII write's.
- **Generated API documentation**: regenerated; `./bin/test
  api-docs` checks it. The inviter read's 404 words
  (`web-app/app/api-documentation-answers.ts:727-737`)
  gain the inviter's seat (G3), and Resend's 409 words
  (`:908-912`) lose "the invitee holds no address to send
  to" (K1).
- **`docs/superpowers/plans/member-pii.md`**: the plan.

## TODO.md

Closed:

- "A plain member's page asks for PII it is refused"
  (`:1274`), by stage 2: a member map sends no PII request.
- "Roster map mints `{ deleted: true }` before the PII
  fill" (`:3687`), by stage 2.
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
  identity and the seat's member PII, and no organization
  admin removes those details, before a revocation or
  after it (B1); "No route removes the PII of an invitee
  who never signed in" still names them.
- "No route removes the PII of an invitee who never signed
  in" (`:2409`): stays open (B1). From stage 3 the address
  is in the seat's member PII and the invitee holds no
  identity PII. An organization admin's removal is refused
  while the seat is pending, declined, or revoked, and an
  invitee with no password holds no token for their own
  door. So the address stays readable to `fa_api` until
  its person claims it and removes it, or the operator
  removes it by SQL. Its oracle gains a condition: the
  removal, whoever makes it, tells an organization admin
  nothing of who else holds the address.
- "An invitation stores an address nobody has proved"
  (`:1733`): it stores the identity and the address in the
  seat's member PII, and no identity PII.
- "Invitation timing" (`:1743`): two more rows, not three;
  and it names Resend, which lands one statement more,
  its ticket's, where the invitee holds no password
  credential (L2).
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
  details" (W1, C1, C2): the door is
  `identities/:id/invitations/:membership-id/pii`, built
  here, and the entry is the page. On an accepted seat the
  page offers the member their edit and their removal. A
  former member is offered reading and removal and no
  edit (C1), and so is the person a declined or a revoked
  invitation names, whose address only they remove (B1).
  The person a pending invitation names is offered
  reading alone (J1): pending is frozen, and their edit
  and their removal would answer 409. The entry says a
  removal does not bind the organization (C2): on an
  accepted seat an organization admin may write the
  seat's details again, and the member may remove them
  again.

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
  organization's door on a declined or a revoked seat, the
  accept with no `pii`, and `pii` on another request. The
  two refusals by seat state read the state and nothing
  else.
- The name of the set of route patterns the identity fence
  refuses to everyone but the path's identity, beside
  `SELF_ONLY_TOKEN_ROUTES` (`api/api.ts:437-441`), and the
  words of its refusal. What is fixed above: it is the
  fence's first answer, on every verb, and one body for
  every caller it refuses ("The gate").
- The name of the function that judges a document read
  for its reader (H1), and what it is handed. What is
  fixed above: one function, asked by the organization's
  door's GET, the join, and the inviter read; a
  pending-era document is known by its empty name; and
  the join is handed its reader as it is handed the
  profile's. Whether that is one parameter with the
  profile's or a second is the builder's.
- The two Postgres seams that pause a read: one after its
  read of one membership's head, for the door's GET and
  the inviter read, and one after the roster's read, for
  the join. Whether they are one seam told which read to
  pause after is the builder's. Also the memory backend
  that records a request's reads, which may be the one
  the hold's pin uses, and the fixture that lands a
  removed seat with a pending-era document.
- The name of the function that runs a write under the
  hold, and what it is handed. What is fixed above: the
  seat's read before the transaction, one read-write
  transaction, the hold first in it, the seat's read on
  that transaction's view, the judgment on that read, the
  statement under the request's own precondition, and the
  answers in their order. The gate forms the pair and
  reads the write's answer by it (`api/api.ts:1091-1138`;
  `api/message-pair.ts:1120-1122`), and the handler changes
  nothing of it: the pair's `latchedHeadMessagePairId`
  (`:132-134`) stays unset, as on every route.
- The Postgres seam that pauses a member PII write after
  its read of the seat under the hold, in the shape of
  `pausedAfterRosterRead`
  (`tests/pg-races.test.ts:389-457`), its client's name
  beside `PAUSED_FLOW` (`:145`), the memory backend that
  records a write's reads and its transaction's calls, and
  the memory seam that runs a write between the two reads
  of the seat.
- The comments that name who takes the hold
  (`api/db.ts:239-244`; `api/organization-hold.ts:9-16`),
  which gain the member PII write.
- The message of each throw for a state the store cannot
  hold: the accept's, Resend's, a DELETE's whose seat does
  not stand, and a write's whose seat stood before its
  transaction and does not under the hold.
- How `storedPathAndNameOf` names the one document from
  each door's path, each door's write spec, and where the
  two patterns' names live, which the wiring set,
  `storedPathAndNameOf`, and `writeEventFor` each read.
  That both doors are wired is fixed above ("The gate"),
  and so is whom a write rings and where that is named
  ("Rings").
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
module of about 280 lines with the read of the seat and
the hold both writes run under, the two doors, a branch
of about ten lines in `writeEventFor` for their ring, the
person's door's refusal in the identity fence, about
fifteen lines, the judgment of a document read, about
ten, the fence, the accept's statement and form, the
seeds, and about 1,440 lines of tests, the hold pinned on
Postgres against a roster write in each order and the
judgment against an invitation that lands between a GET's
two reads. Stage 2 moves about thirty call sites and as
many fixtures, and adds little beyond the inviter read's
judgment of the inviter's seat, the join's of the
document, and their pins, two of them on Postgres, about
260 lines of tests.
Stage 3 changes four doors in `api/authentication.ts`,
`api/password-tickets.ts`, `api/sign-up-links.ts`, and
`api/invitations-domain.ts`, with its races pinned on
Postgres: about 300 lines of product and 700 of tests.
Stage 4 deletes more than it adds. In all about 1,400
lines of product and 3,300 of tests, over four squashed
commits.
