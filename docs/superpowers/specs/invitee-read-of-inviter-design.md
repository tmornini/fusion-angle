# The invitee's read of who invites them

- Date: 2026-12-11
- Status: draft, pre-plan. Five decisions are the
  operator's:
  - one resource per name (decision 1);
  - the stored envelope served as every read serves
    it (decision 3);
  - pending and unexpired invitations answer
    (decision 5);
  - the inviter is the original sender, the pending
    head's writer (decision 6);
  - a departed or demoted inviter is still named
    (decision 7).

  The rest are Claude's. One is the master's call
  (the expiry predicate, decision 5). Minor ones are
  marked "planner's call", and the rest name the
  authority that settles them. Nothing is open.
- Worktree: `.worktrees/invitee-read-of-inviter`,
  branch `invitee-read-of-inviter`, slug
  `invitee-read-of-inviter`
- Base: `master` at `9644760db`
- Item: TODO.md `## Critical product path`, "The
  invitee's read of who invites them"
  (`TODO.md:106-126`)
- Ships: one named invitation-expiry predicate,
  first, adopted where the rule is applied today; two
  reads on the invitee's own nest, one per name,
  `…/organization` and `…/inviter`, admitted past a
  failed request fence as the invitation item is; a
  projecting reader that serves a stored head with
  no body key but its `name`, beside the `id` the
  handler resolved; the request's moment
  handed to a select handler; two client verbs; the
  invitations page reading both names for each
  pending row; the invitee card naming the
  organization and its inviter
- Defers: putting either name on the membership wire
  (the operator kept them off it, decision 1); a
  ring that repaints an invitee's open page when the
  organization is renamed or the inviter's name
  changes (decision 12); versions routes for either
  read; naming the inviter in the invitation mail;
  the bell's count, which reads no name

## Problem

A pending invitation shows the absence marker (`—`)
where the inviting organization's name and the
inviter's name belong. `buildInviteeRow` prints
`DISPLAY_ABSENT` as the card's title and no "Invited
by" line
(`web-app/app/presenters/invitation-list.ts:61-81`),
because nothing the invitee reads carries either name.

- The invitee's reads serve the stored membership
  and nothing beside it. `getIdentityInvitations` and
  `getInvitationOnIdentityNest` check `requireSelf`
  and serve the heads whole
  (`api/invitations-domain.ts:484-520`). The body is
  `MembershipFields` with `state`, and `expires_at`
  while pending (`shared/types.ts:1362-1378`).
- The invitee is no member of the organization, so
  the fences refuse both names. A GET of
  `organizations/:id` by a non-member is 403
  (`api/api.ts:708-745`). A GET under another
  identity's path is 403 unless that identity holds a
  seat in the caller's organization, and a
  zero-membership token has no organization
  (`api/api.ts:798-833`). A GET of another identity's
  PII is 403 besides (`authorizeIdentityPii`,
  `api/request-auth.ts:169-185`).
- The invitation mail deliberately names neither the
  organization nor the inviter
  (`api/mail-messages.ts:60-66`). So the page, after
  sign-in, is where the invitee first learns who is
  asking. Today they learn nothing, and must accept or
  decline an organization they cannot name.

Riley Okafor, the seed's zero-membership identity,
holds one pending invitation from Stark Industries,
sent by Tony Stark (`api/mock-data/members.ts:281-282`,
`:319`; `api/mock-data/seed-message-pairs.ts:552`,
`:2267`). The card reads `—`.

The names were once joined onto the identity nest's
membership body, and were dropped until "a read
scoped to the relationship" could carry them
(`docs/superpowers/specs/2026-10-01-membership-and-versions-design.md:123-126`,
`:262-264`). The membership profile deferred them
again (`membership-profile-design.md:21-24`).

## Intent

A person invited to an organization reads, before
answering, which organization asks and who in it
asked. They read those two names for as long as the
offer stands. They read no other field of the
organization's document or of the inviter's PII. Once
the offer ends, the reads end
with it. Neither name is stored a second time: each
is read from the document that owns it, as it stands
now.

## Goals, non-goals, anti-goals

Goals:

- The oracle: Riley's pending Stark invitation reads
  "Stark Industries" and "Tony Stark". An identity
  with no invitation reads neither.
- Each name comes from the ledger: the organization's
  name from its document's head, and the inviter's
  name from the PII head of the identity that wrote
  the pending membership.
- Each read's body holds `id` and `name` and no
  other key. Neither the organization's seats,
  billing, or limits, nor the inviter's address,
  phone, or bio, crosses the fence.
- Beside the body, each answer carries its head's
  stored envelope, as every read does. That
  disclosure is decided and stated in decision 3.

Non-goals:

- The organization nest's reads, the bell, the
  accept and decline doors, and the mail are
  unchanged.
- No write. Neither read takes a PUT, POST, or
  DELETE.
- No versions routes for either read.

Anti-goals:

- No fence exception. Neither `organizations/:id`
  nor `identities/:id/pii` opens to an invitee
  (II Security; AGENTS.md "The fence is the gate").
- No name stored in the membership body, or anywhere
  else (the Cache; "We derive from the ledger").
- No fallback that stands in for a name the read did
  not carry (Null; Default Values).

## Constraints

- The fences stay as they stand: the organization
  path fence, the organization-document read fence,
  the membership-name gate, and the identity fence
  (`api/api.ts:665-745`, `:375-415`, `:798-833`).
  One list grows. A caller whose request fence fails
  (no organization resolves, or the one that
  resolves is missing from the token's
  `organizations` claim,
  `api/request-auth.ts:123-139`; decision 8)
  reaches a handler
  only on the identity-scoped patterns listed at
  `api/api.ts:611-660`. The two new patterns join
  that list (decision 8); no fence is widened.
- `requireSelf` is the gate, as it is for the
  invitee's list and item
  (`api/invitations-domain.ts:163-171`, `:494`,
  `:513`).
- Derive from the ledger and store nothing. The
  inviter is already in the ledger. The pending
  membership is a sibling of the invitation's
  received pair, and a sibling takes that pair's
  `requesterIdentityId`
  (`api/invitations-domain.ts:348-377`, `:957-967`;
  `api/message-pair.ts:1133-1140`, `:1381`). So the
  pending head's `requester_identity_id` is the
  organization admin who invited, a column `fa_api`
  reads (SCHEMA.md:256-264). A pending invitation
  posted again changes nothing
  (`api/memberships.ts:219-223`), so the first
  inviter stands.
- A transaction body awaits only row reads. Decode
  and projection run after it (AGENTS.md
  "Transaction bodies await only row ops").
- Follow the RFCs, RFC 9110 first (AGENTS.md).
- A read serves what was stored, and transforms the
  body only through its reader
  (`api/served-response.ts:23-29`, `:190-195`).

## Approaches

Four ways to carry the names were weighed. Then,
inside the picked one, two choices: what the answer
carries beside the names, and which admin is "the
inviter".

- **A read per name, on the invitee's own nest**
  (picked by the operator). Two GET routes beneath
  the invitation item. Each serves one stored head,
  the organization's or the inviter's PII, projected
  to `{ id, name }`. The membership wire is
  untouched. Each read has its own validator, so a
  rename changes that read's ETag and nothing else's.
  Its costs:
  - two routes, and their generated documentation;
  - two entries in the request fence's list of
    org-less patterns;
  - a reader kind that projects to named keys;
  - the request's moment handed to a select handler;
  - a page that reads the list, then `2N` names in
    one parallel fan-out: one dependent hop that the
    join below would not take.
- **Join both names onto the invitee's membership
  reads.** Claude recommended this one. The
  invitations list and item would serve
  `organization_name` and `invited_by_name` beside
  each pending body, through the `joined` reader the
  organization nest already uses
  (`api/served-response.ts:57-66`;
  `api/invitations-domain.ts:560-600`). It costs one
  read and no new route. Not picked: it puts the
  names on the membership wire. The served
  membership's validator is its own head's, so a
  rename changes the body without changing its ETag
  (RFC 9110 §8.8.3).
- **Dropped: a fence exception.** It would let a
  pending invitee GET `organizations/:id` and the
  inviter's identity. It would serve the whole
  organization document (seats, billing, limits) and
  the whole PII (the address), and it would put a
  relationship rule inside the global fences
  (II Security, least disclosure).
- **Dropped: store the names in the membership body
  when inviting.** This is the Cache: it goes stale
  on a rename and is kept in sync by nothing. It also
  copies a person's name into a body that the PII
  tombstone cannot hide (SCHEMA.md:321-328).

What each answer carries beside `{ id, name }`:

- **The stored envelope, as every read serves it**
  (picked by the operator; decision 3). It needs no
  new serving path. It discloses the writer's
  identity id, the writing operation's id, and the
  timing of every write to the head, the hidden
  fields' included.
- **Considered and declined: a names-only answer.**
  It would serve only `content-type`,
  `content-length`, `date`, `request-id`, and an
  `etag` computed as a strong SHA-256 of the
  canonical `{ id, name }` bytes. That would need a
  new `HeadSelection` kind, and a second branch in
  `servedSelection` beside `servedResponse`.
  - For: least disclosure (II). Its validator would
    move only when the name or id does (RFC 9110
    §8.8.3).
  - Against: a second serving mode, against the
    covenant that a read serves what was stored
    (`api/served-response.ts:23-29`), with its own
    docs and pins. The disclosure it removes is ids
    that resolve to nothing past the identity fence,
    plus write timing.

Who "the inviter" is after a resend by a different
organization admin:

- **The original sender, the pending head's
  `requester_identity_id`** (picked by the operator;
  decision 6).
  - A resend lands its received pair, a delivery
    event, and perhaps a ticket under
    `deliveriesPathOf(name)`
    (`api/invitations-domain.ts:1460-1495`,
    `:1126-1150`), and never rewrites the head.
  - Posting a pending invitation again changes
    nothing (`api/memberships.ts:219-223`).
  - So the head names the person who made the
    offer.
- **Considered and declined: the latest sender.**
  - It would also read the delivery events, as
    `pendingDeliveryEvents` does
    (`api/invitations-domain.ts:672-690`).
  - It would name the writer of the latest pair
    among the pending head and those events, in
    `(response_at, id)` order (`:709-720`). Each
    event takes its received pair's requester
    (`api/message-pair.ts:1133-1140`).
  - For: it names whoever last asked.
  - Against: a resend is a mail, not a new offer.
    It costs one more read.

## Decisions

1. **One read per name** (operator's pick). Two
   routes on the identity nest, beneath the
   invitation item:
   - `identities/:id/invitations/:membership-id/organization`
   - `identities/:id/invitations/:membership-id/inviter`

   Each route's last segment is a literal, as
   `…/profile` and `identities/:id/pii` are
   (planner's call on the two nouns). Each offers GET
   alone. Every other method answers what the gate's
   order gives it. Traced through `api/api.ts`, the
   order is: the request fence and policy
   (`:611-706`), the name gate (`:375-415`), the
   identity fence (`:798-833`), QUERY's media type
   (`:847-852`, `:198-221`), the body parse for PUT,
   POST, PATCH, and QUERY (`:860-878`, 400 on a body
   that is not a JSON object), then the verb's
   handler or 405 (`:1165-1175` PUT, `:1271-1282`
   DELETE, QUERY's `selectMatching` absent). For one's
   own invitation:
   - **The zero-membership or removed invitee.** No
     policy runs (decision 8). PUT with `{}` is 405,
     and PUT with no object body is 400. DELETE is
     405. A QUERY with `Content-Type:
     application/json` and `{ "q": "…" }` is 405.
     Without a content type it is 400, with another
     media type 415, and with no string `q` 400.
   - **A seated member** (for example V4's David
     Martinez, a Wayne member invited by Stark).
     `isPermitted` runs. The member tier's
     `/identities/:id/invitations` row admits GET and
     PUT (`api/authorization.ts:164`), so PUT with
     `{}` is 405. DELETE and QUERY match no member row
     and are 403
     (`api/request-auth.ts:155-163`; the only member
     QUERY row is `/organizations/:id`,
     `api/authorization.ts:153`).
   - **A seated organization admin.** The `/` rows
     admit every verb (`api/authorization.ts:190-198`).
     PUT with `{}` is 405, DELETE is 405, and QUERY
     answers as the invitee's does.
   - Another identity's path never reaches
     `requireSelf` on these verbs. A non-co-member is
     403 at the identity fence. A co-member
     organization admin passes it, and their PUT `{}`,
     DELETE, or well-formed QUERY is 405, the route's
     shape and nothing about the invitation (the
     `select` handler alone runs `requireSelf`).
2. **The representations.**
   - `…/organization` answers 200 with the
     organization document's head, its body projected
     to `{ "id": <organization id>, "name": <name> }`.
   - `…/inviter` answers 200 with the inviter's PII
     head, its body projected to
     `{ "id": <inviter's identity id>, "name": <name> }`.
     The address, phone, and bio are not served.
   - `name` is the stored body's. `id` is not: it is
     stamped from the name the handler resolved, the
     membership name's organization half for
     `…/organization` and the pending head's
     `requester_identity_id` for `…/inviter`
     (decision 6).
     - Two doors store a person's PII with no `id`:
       the invitation that mints a person
       (`newPersonSiblings`,
       `api/invitations-domain.ts:1108-1118`), and the
       name set with a first password
       (`redemptionSiblings`,
       `api/authentication.ts:2173-2185`). A sibling's
       state is stored as given
       (`api/message-pair.ts:1358-1360`). Only the PII
       PUT and the seeds store an `id`. So the PII head
       of a person an invitation minted holds none
       until a PII PUT lands.
     - Where an `id` is stored it is no authority. The
       derive drops it and stamps the path's
       (`piiEntityOf`,
       `api/derive-identity-spine.ts:86-94`), and these
       reads do as it does (III Uniformity).
     - A stored body with no `name` is the store's bug
       and is refused (decision 4). An empty `name` is
       served as stored.
   - Media type `application/json`, the stored line,
     with `content-length` recomputed by the
     projection (`api/served-response.ts:105-109`).
   - Neither `id` is new to the invitee. The
     organization id is the membership name's first
     half. The inviter's id is already the
     `requester-identity-id` line of the pending
     membership the invitee reads. That list is
     served part by part through `servedResponse`
     with the head's own envelope
     (`api/head-reads.ts:346-350`), which places
     `requester-identity-id`
     (`api/served-response.ts:121-124`).
3. **The usual envelope** (operator's pick). Each
   answer is the projected head served as every read
   serves one (`servedResponse`,
   `api/served-response.ts:88-141`). Beside the
   `{ id, name }` body, the invitee receives:
   - `requester-identity-id`: the identity that last
     wrote the head.
     - For `…/organization` that is an organization
       admin, or the seed's writer.
     - For `…/inviter` it is the person, or an
       organization admin of any organization seating
       them.
   - `operation-id`: the writing operation's id,
     stored with the response
     (`api/message-pair.ts:373-381`) and passed
     through by `placedLines`.
   - `last-modified` and `response-at`: when the head
     was written.
   - `etag`: the head's pair id.
   - Any other stored line, such as `content-type`,
     and a `location` if one was stored.

   Every write to the head moves the ETag,
   `last-modified`, and `response-at`, including a
   write that changes only a field the projection
   hides. That covers the inviter's phone or bio,
   and the organization's domain, seats, billing, or
   limits. So a polling invitee learns when such a
   field was edited, though never its value. The
   inviter's address is not among them. The PII PUT
   freezes it and answers a changed address 409
   (`api/routes.ts:2670-2682`). A PUT that keeps the
   address still moves the validators.

   Why this was accepted:
   - It is the existing projected-read pattern: a
     read serves what was stored, transformed only by
     its reader (`api/served-response.ts:23-29`).
   - It needs no second serving mode.
   - The ids resolve to nothing past the identity
     fence.

   The names-only answer was declined (Approaches).

   Validators: a rename, or the inviter's PII
   changing, changes that read's ETag and no other
   (RFC 9110 §8.8.3). No read in the repository
   answers 304, and these do not start: a request's
   `If-None-Match` is ignored, as everywhere today.
4. **A projecting reader.** A new `Reader` kind serves
   the named keys of a stored body and drops the rest,
   beside keys its selector stamped, say
   `{ sees: 'keys', keys: ['name'], stamped: { id } }`
   (planner's call on its names). A stamped key is
   the selector's own, resolved when served as the
   `joined` reader's keys are
   (`api/served-response.ts:57-66`), so no stored key
   stands in for it: `id` is never among the named
   keys (decision 2). It refuses a body
   that lacks a named key, never serving it whole: "a
   guard on hidden values must not fail open"
   (`api/served-response.ts:190-195`). It joins
   `projectedBody`'s three existing branches
   (`:216-220`).
5. **Which invitations answer: pending and unexpired**
   (operator's pick). Both reads answer only while
   the caller's membership head is `pending` and its
   `expires_at` is after the request's moment. This is
   the rule the resend and accept doors apply,
   `expires_at <= requestAt` is expired
   (`api/invitations-domain.ts:1437`, `:1728`), with
   the same moment, `ctx.requestAt`
   (`api/request-context.ts:102`). It adds no second
   clock. Every other head answers 404 (decision 9).
   - **One named predicate** (master's call, under IX:
     at three sites the abstraction speaks, and it
     rises to replace every similar site).
     - In one commit of its own, before the routes,
       extract one predicate and adopt it at every
       site of the rule.
     - It is a pure function of two timestamps, say
       `invitationExpiredAt(expiresAt: string, at:
       string): boolean`, true when
       `expiresAt <= at`.
     - It lives in `shared/`, say beside
       `INVITATION_STATES`
       (`shared/types.ts:143-152`). Both callers can
       reach it there: `client/` imports only itself
       and `shared/`, and `shared/` never imports
       `api/` (AGENTS.md "Where things live"). The
       exact name and file are the planner's call.
     - The two server sites adopt it: resend
       (`api/invitations-domain.ts:1437`) and accept
       (`:1728`). These reads are its third site.
     - The client's `invitationIsExpired`
       (`client/invitations.ts:52-60`) also adopts it
       (master's call). It is the same comparison,
       `view.expiresAt !== undefined &&
       view.expiresAt <= now`. It delegates the
       compare and keeps its type-guard signature and
       its `undefined` check.
     - Two look-alikes stay as they are, because each
       is a different rule:
       - `:918` refuses an invitation body whose
         `expiresAt` is not after its `at`. It
         validates an offer being made, not whether an
         offer has lapsed.
       - `api/password-tickets.ts:237` judges a
         password ticket's own expiry, a different
         noun with its own lifetime. Sharing a
         predicate would entangle the two nouns
         (Entangled Nouns).
   - A select handler is not handed that moment
     today (`SelectHandler`, `api/routes.ts:627-634`).
     It gains a required trailing `requestAt:
     string` (planner's call). Required, not
     optional: an optional moment would need a
     default (Default Values).
     - "Fewer parameters still type-check"
       (`api/routes.ts:623-624`), so no handler that
       declares fewer changes.
     - `MatchingSelectHandler` (`:640-648`) gains
       the same trailing `requestAt` after `text`.
     - With both types changed, `deno check` names
       nine call sites, and every one changes:
       - Two dispatches supply `ctx.requestAt`: GET
         (`api/api.ts:1097`) and QUERY (`:1144`).
       - Four wrappers, at five sites, take the new
         trailing parameter and pass it to their
         inner `select`:
         - `api/organization-search.ts:60` and
           `:63`;
         - `api/membership-search.ts:47`;
         - `api/work-order-search.ts:70`;
         - `api/routes.ts:3663`
           (`withWorkOrderValueReader`).
       - Two tests pass that file's fixed `AT`:
         `tests/document-family.test.ts:247` and
         `:963`.
     - The compiler, not a grep, is the
       completeness check.
6. **The derive behind each.**
   1. `requireSelf(actor, path identity, …)`: 403,
      as the item's read does
      (`api/invitations-domain.ts:513`).
   2. In one `db.readTransaction`, read the
      membership head (`readHead`, `:455-462`) and,
      once it is pending and unexpired, the head
      that read projects:
      - for `…/organization`, `getHeadPair(
        ORGANIZATIONS_PATH, organization_id)`
        (`api/organization-hold.ts:19`);
      - for `…/inviter`, `getHeadPair(
        identityPrefixFor(head.requester_identity_id),
        PII_DOCUMENT_NAME)`
        (`api/derive-identity-spine.ts:77`;
        `api/message-pair.ts:281`). The inviter is the
        pending head's writer, the original sender. A
        resend by another organization admin does not
        change who is named (operator's pick; see
        Approaches).

      `membershipOfHead` and the expiry compare are
      sync compute between two row reads, which is
      allowed (AGENTS.md). One transaction, so the
      gate and the name read one ledger (planner's
      call; precedent
      `getInvitationOnOrganizationNest`,
      `api/invitations-domain.ts:774-816`).
   3. Return a `document` selection of that head with
      the decision 4 reader. `servedSelection` then
      answers 410 for a DELETE head
      (`api/head-reads.ts:298-311`, `:241-247`).
      - The selection's `table` and `id` are
        `'organization'` or `'inviter'`, and the
        membership name, from the path (planner's
        call).
      - What each refusal body prints:
        - A 410 prints `Gone: inviter/<membership
          name>` (`RetiredEntityError`,
          `api/db.ts:29-36`).
        - The handler's own 404s print `Not found:
          <table>/<id>` (`EntityNotFoundError`,
          `api/db.ts:12-19`). A head not pending,
          expired, or never written prints `Not
          found: invitations/<membership name>`
          (`miss`, `api/invitations-domain.ts:464-466`).
          An absent PII head prints `Not found:
          inviter/<membership name>`.
        - The name gate's 404 prints the request path
          (`api/api.ts:411-415`).

        Each echoes a membership name or path the
        caller sent, so none discloses anything
        new.
      - The inviter's identity id would be no new
        disclosure either: the invitee's list already
        carries it as the pending head's
        `requester-identity-id`
        (`api/head-reads.ts:346-350`;
        `api/served-response.ts:121-124`). But the
        path's name says no more than the caller sent.
      - An absent organization head is the store's
        bug: throw, never answer an absence. An
        invitation is posted only under an
        organization path the fence admitted, as a
        seat without an identity document throws in
        `identityKindJoin`
        (`api/invitations-domain.ts:563-569`).
      - An absent PII head answers 404, as
        `identities/:id/pii` answers it
        (`api/routes.ts:4043-4058`).
7. **A departed or demoted inviter is still named**
   (operator's pick), from their current PII. The
   ledger records who acted, and the inviter's PII
   is global, not the organization's. Leaving or
   demotion changes no head these reads take.
8. **Who reaches the handler.** Two paths, traced.
   - **A caller whose request fence fails.**
     `fenceRequest` resolves an organization: the
     token's `organization` claim, else the ledger's
     default for the identity
     (`identityDefaultOrganization`,
     `api/authentication.ts:492-513`, which reads
     current seats). It refuses with 403 in two
     cases (`api/request-auth.ts:123-139`):
     - **Nothing resolves.** The identity holds no
       accepted seat. This is Riley.
     - **What resolves is missing from the token's
       `organizations` claim.** Every mint takes both
       claims from one `subjectClaims` read, and a
       refresh refuses an `organization` outside it
       (`api/authentication.ts:446-471`, `:596-599`,
       `:651-661`, `:1272-1290`). So a token's
       `organization` claim is always in its
       `organizations`. This case is therefore
       reached only by a token with no `organization`
       claim, minted before the seat that the ledger
       now resolves. Example: a token minted while
       its holder had no seat, used after the holder
       accepted one and before any remint (the
       accept's remint can fail,
       `SessionRemintFailedError`,
       `client/invitations.ts:269-278`).
     - A removed member is not this case. Their
       pre-removal token still lists the organization
       in both claims, so it passes the fence and
       takes the seated path below. Once reminted,
       their token has no seat, which is the first
       case.

     On a failed fence, only the
     identity-scoped patterns listed at
     `api/api.ts:611-660` go on to the handler. For
     such a caller `authorizeRequest` and
     `isPermitted` never run, and `roles` stay empty.
     Every other pattern answers the fence's 403.
     - Both new patterns join that list, under every
       method, as the invitation item's and versions'
       entries do (`:635-647`). So a PUT still reaches
       its 405 and a QUERY its ladder (decision 1).
     - The comment above the list (`:613-622`) gains
       "and the two names of an invitation".
     - Without this, Riley's GETs answer 403 and the
       oracle fails.
   - **A seated caller.** The fence passes and
     `authorizeRequest` runs `isPermitted`
     (`api/api.ts:697-706`). The member tier's
     `/identities/:id/invitations` row admits GET and
     PUT on every path beneath it, since it matches as
     a prefix (`api/authorization.ts:164`, `:166-170`).
     The organization admin's `/` rows admit every
     verb. So no policy row is added.
   - **Either way.** The membership-name gate runs on
     the new routes unchanged, because they capture
     `:membership-id` (`api/api.ts:375-415`). The
     identity fence admits the caller's own path
     (`:798-833`).
9. **Not pending, or expired, is 404.** The resource
   has no current representation (RFC 9110
   §15.5.5). It is not 410, which RFC 9110 §15.5.11
   keeps for a condition likely to be permanent. An
   organization admin may invite again from
   declined, revoked, or removed
   (`api/memberships.ts:146-152`), and the same
   membership name then answers once more. The
   refusal is `miss(name)`'s
   (`api/invitations-domain.ts:464-466`), so a
   settled, an expired, and a never-written
   invitation read alike (planner's call).
10. **The client verbs.** In `client/invitations.ts`,
    beside `getInvitation`:

    ```ts
    export async function getInvitationOrganization(
        ctx: RequestContext,
        id: Id,
    ): Promise<HttpMessage<InvitationOrganizationEntity>>
    export async function getInvitationInviter(
        ctx: RequestContext,
        id: Id,
    ): Promise<HttpMessage<InvitationInviterEntity>>
    ```

    - Each GETs `invitationPath(ctx, id) +
      '/organization'` or `'/inviter'`
      (`client/invitations.ts:151-153`).
    - RequestContext comes first (codebase pattern).
    - Each verb reads a wire row, so it answers
      `HttpMessage<Row>` (TODO.md's three-shapes
      bullet, `:3114-3116`).
    - A 404 or 410 throws `RequestError`, as every
      verb's refusal does.
    - The two row types live in `shared/types.ts`
      beside `MembershipReadEntity`, each
      `{ id: Id; name: string }`. Two names for two
      roles, not one shared type: two instances are
      coincidence (IX Generality; planner's call).
    - Both are exported from `client/index.ts`.
11. **The page reads every name in one fan-out.**
    - `web-app/invitations/index.ts` reads
      `getInvitations(ctx, 'pending')`, then, for
      every row at once, both verbs under one
      `Promise.all`. That is `2N` concurrent GETs
      after one list read: no waterfall beyond the one
      hop the list's ids impose.
    - That composition is one function the page
      exports, `readInviteeRows(ctx: RequestContext):
      Promise<InviteeRow[]>`, so a test reaches it
      (planner's call). It stays in the page module
      and needs no new one: the module loads without
      a DOM (`createPageAbort`,
      `web-app/app/page-lifecycle.ts:5-11`, only
      builds a controller).
    - The page paints once, when both have settled,
      in `loadInto`'s `fetch` and in `refresh`
      (`web-app/invitations/index.ts:32-67`), so the
      card never jumps (planner's call).
    - Each name read has its own `try` around its one
      call. It catches a `RequestError` whose status
      is 404 or 410 and reads it as "no name for this
      row". Anything else surfaces (the Greedy Catch;
      Swallowed Failures).
    - A 404 here means the offer ended or expired
      between the list and this read. A 410 means the
      inviter's PII was removed.
    - A row is the view widened, not wrapped:

      ```ts
      export type InviteeRow = InvitationView & {
          readonly organizationName?: string;
          readonly inviterName?: string;
      };
      ```

      It is exported from the presenter module, which
      already imports `InvitationView`
      (`web-app/app/presenters/invitation-list.ts:13-17`).
      The name and the home are the planner's call.
      Widening keeps every existing consumer working
      unchanged:
      - `omitExpiredPending` is generic over any
        `T extends { state; expiresAt? }` and returns
        `T[]` (`client/invitations.ts:62-75`). So the
        presenter's call
        (`invitation-list.ts:293`) keeps its rows'
        names once the field becomes
        `readonly InviteeRow[]`.
      - The page's `invitations` becomes
        `InviteeRow[]`. `onListClick` finds by `inv.id`
        and hands the row to `postInvitationAcceptance`
        and `postInvitationDecline`, which take an
        `InvitationView`. An `InviteeRow` is one
        (`web-app/invitations/index.ts:72-80`).
      - `repaintChanged` (`:125-131`) builds the row
        from the refusal's `current`, and copies from
        the old row only `organizationName` and
        `inviterName`, each only when present.
        - It must not spread the old row. A settled
          view has no `expiresAt` key
          (`inviteeViewOf`,
          `client/invitations.ts:95-108`), so spreading
          would carry the old pending `expiresAt` onto
          a revoked or declined row. `inviteeDateLine`
          would then print "expires in N days" under
          its badge (`invitation-list.ts:54-59`).
        - The merge is a pure function beside
          `InviteeRow`, say `refusedRow(row,
          current)`, so a test can reach it
          (planner's call).
        - The names are then the ones last read. A
          non-pending row leaves on the next list
          read, which also reads the names again for a
          pending one.
    - A key is set only
      when its read answered a name that is not empty.
      This is the organization nest's rule, "an empty
      field joins nothing"
      (`api/invitations-domain.ts:571-582`), applied
      where the value is modelled, at the call site
      ("When a value is truly absent, model that
      absence at the call site").
    - The bell (`web-app/app/invitations-indicator.ts`)
      reads no name and does not change.
12. **No new ring.** A rename rings the organization's
    streams, and an inviter's PII write rings the
    inviter's (ARCHITECTURE.md:1364-1370;
    `membershipEventFor`,
    `api/write-events.ts:38-48`). Neither names the
    invitee, so an open invitee page keeps the old
    name until it next reads the list: a ring on its
    own identity, the tab shown again, or a reload
    (AGENTS.md "A write repaints every shown tab").
    Ringing every pending invitee of an organization
    on a rename is not asked for ("We execute the
    request"). It is deferred.
13. **The presenter.** `InvitationListPresenter` takes
    the page's rows, and `buildInviteeRow` returns
    `SafeHtml` as it does. The card restores the shape
    the presenter had before the names were dropped
    (`git show 79262f2bc^:web-app/app/presenters/invitation-list.ts`,
    lines 34-58):
    - The title is the organization's name, or
      `DISPLAY_ABSENT` chosen right there when the row
      has none. Choose it with a conditional, not `??`
      (Default Values).
    - The sub-line reads "Invited by <name> · " before
      the date line when the row has an inviter's
      name, and omits those words when it has none.
    - The date line, badge, and actions are unchanged.
    - The classes are the card's existing utilities,
      with no inline style (DESIGN-SYSTEM.md).
14. **Docs say what changed** (decision table under
    `## Docs`).

## Calls

The operator's: one resource per name (decision 1);
the usual envelope (3); pending and unexpired (5);
the original sender (6); a departed or demoted
inviter still named (7).

Master's calls: one named expiry predicate in
`shared/`, extracted first and adopted by both
server sites and by the client's
`invitationIsExpired` in the same commit
(decision 5).

Planner's calls:
- the two nouns `organization` and `inviter`
  (decision 1);
- the reader's name (4);
- the predicate's exact name and file (5);
- `requestAt` as a trailing select parameter (5);
- one read transaction for both reads (6);
- the selection's table and id (6);
- one 404 refusal for settled, expired, and
  never-written (9);
- taking the id, not the view, and two row types
  (10);
- one paint after the fan-out (11);
- `InviteeRow`, its home, and `refusedRow` keeping
  only the names (11).

## Edges

Each answer is after the fences, which answer first
as the invitation item does today.

Each line gives the case, then `…/organization` /
`…/inviter`, then the authority.

- Pending, unexpired: 200 with the name / 200 with
  the name. Decision 5.
- Accepted, declined, revoked, removed: 404 / 404.
  RFC 9110 §15.5.5; decision 9.
- Pending with `expires_at <= requestAt`: 404 / 404.
  Decision 5; `api/invitations-domain.ts:1437`,
  `:1728`.
- Inviter's PII removed: 200 / 410. AGENTS.md
  "Follow the RFCs": a DELETE head answers 410 on a
  read; RFC 9110 §15.5.11.
- Inviter left the organization or was demoted:
  200 / 200 with their current name. Decision 7, the
  operator's.
- Inviter's PII name is `""`: 200 / 200 with
  `"name": ""`, the stored name. The page sets no
  name (decision 11).
- Inviter's PII head stores no `id`, as an
  invitation or a first password writes it: 200 /
  200 with the id the handler resolved. Decision 2.
- Organization renamed: 200 with the new name and a
  new ETag / 200. RFC 9110 §8.8.3; decision 3.
- A hidden field edited (the inviter's bio, or the
  organization's seats): 200 with the same body and
  a new ETag and `last-modified`. Decision 3, the
  operator's.
- Resent by a second organization admin: 200 /
  200, naming the first. Decision 6, the
  operator's.
- Organization head absent: 500, a throw / 200.
  Decision 6: the store's bug.
- Organization head a DELETE: 410 / 200, through
  `servedSelection`. No door lands one today:
  `organizations/:id` offers no DELETE
  (`api/routes.ts:5448-5457`).
- Another identity in the path, not a co-member:
  403 / 403. The identity fence,
  `api/api.ts:798-833`.
- Another identity in the path, a co-member:
  403 / 403. `requireSelf`.
- A membership id whose identity half is not the
  path's: 404 / 404. The name gate,
  `api/api.ts:411-415`; SCHEMA.md:86-90.
- A membership id never written, so no invitation:
  404 / 404. `miss`; AGENTS.md "Foreign ids 404"
  (RFC 9110 §15.5.4 lets a server hide existence).
- Inviter has no PII document: 200 / 404, as
  `identities/:id/pii` answers.
- PUT, DELETE, QUERY: as decision 1 traces, per
  caller.
  - PUT with `{}`: 405 for every caller admitted to
    the route. PUT with no object body: 400.
  - DELETE: 405 for the invitee whose fence failed,
    and for an organization admin. 403 for a seated
    member.
  - A well-formed QUERY: 405, but 403 for a seated
    member.

**A service-member inviter cannot occur.** Inviting
needs the `admin` role (`requireAdmin`,
`api/invitations-domain.ts:1244`), and an AI or
service member can never be `admin`: a body that
seats one so is 400, and promoting one is 409
(API.md:644-645, :795-797). The case that remains is
a person whose PII name is empty (`lacksName`,
`api/invitations-domain.ts:1057-1063`), which the
table answers.

**No oracle for a non-invitee.** Every answer past
the fences reads one head, at a name whose identity
half is the caller's own. So a caller with no
invitation from an organization reads 404, the same
as a membership that was never written. Whether the
organization exists is not disclosed.
The only names disclosed are the two an organization
admin chose to disclose by inviting that address.

## Verification

Red first, then green, each at the lowest layer that
can see it, over HTTP through `handleRequest`
(AGENTS.md "Testing is HTTP-only").

- The oracle, on the mock seed, as Riley:
  `…/organization` is 200 with exactly
  `{ id: <Stark>, name: "Stark Industries" }` and the
  Stark head's ETag. `…/inviter` is 200 with exactly
  `{ id: <Tony>, name: "Tony Stark" }`, with no
  `email`, `phone`, or `bio` key.
- An identity with no invitation from an
  organization reads 404 on both.
- One test per edge row above, each on both reads
  where the row names both:
  - accepted, declined, revoked, removed: 404.
  - Expired: 404 for an invitation whose
    `expires_at` is the past stamp the repo's expiry
    tests use. Beside it, 200 for its far-future
    twin (`EXPIRED` and `OPEN`,
    `tests/api-invitation-expiry.test.ts:28-29`).
  - The boundary `<=` is pinned on the extracted
    predicate (decision 5), not over HTTP: equal
    stamps are expired, one microsecond earlier is
    not.
    - Over HTTP, `requestAt` is `nowUtc()`
      (`api/request-context.ts:102`). Its last three
      digits count mints within one millisecond
      (`shared/types.ts:356-380`), and the clock seam
      sets milliseconds only (`:341-350`). So a
      request cannot be made to land on a chosen
      microsecond without depending on how many mints
      precede it.
    - No existing expiry test lands on the boundary
      either.
    - The resend and accept expiry tests stay green
      and unchanged once they adopt the predicate.
  - Inviter's PII removed: `…/inviter` 410,
    `…/organization` still 200.
  - Inviter removed from the organization, and
    inviter demoted: `…/inviter` 200 with the name.
  - Organization renamed by its organization admin:
    the new name and a changed ETag.
  - The organization's hidden field edited (its
    `domain`) by its organization admin: the same
    body, and a changed ETag and `last-modified`.
  - Resend: in a fresh world that seats two Stark
    organization admins, one invites and the other
    resends, and `…/inviter` still names the first.
    The seed has one `admin`, Tony
    (`api/mock-data/seed-message-pairs.ts:1353-1355`;
    `api/mock-data.ts:614-617`). A second admin is
    already seated in the fresh world, so no
    promotion write is needed and the shared seed
    stays untouched.
  - The envelope (decision 3):
    - each answer carries the projected head's
      `etag`, `operation-id`,
      `requester-identity-id`, `response-at`, and
      `last-modified`;
    - its body has no key but `id` and `name`;
    - an edit of the inviter's bio alone keeps the
      body and moves the ETag and `last-modified`.
      The address cannot be the edited field: the
      PII PUT refuses a changed one with 409
      (`api/routes.ts:2670-2682`).
  - Another identity's path: 403, for a non-co-member
    and for a co-member organization admin.
  - A membership id with a foreign identity half:
    404.
  - Empty inviter name: 200, `"name": ""`.
  - An inviter minted by an invitation: `…/inviter`
    200 with `{ id, name: "" }` and no other key,
    and `…/organization` 200. One named with a first
    password, through the set-password door: 200
    with that name.
  - Methods (decision 1), for three callers:
    - Riley: PUT `{}` 405, PUT with no body 400,
      DELETE 405, QUERY `{ "q": "x" }` 405.
    - A seated member reading their own invitation:
      PUT `{}` 405, DELETE 403, QUERY 403.
    - An organization admin reading their own
      invitation: PUT `{}` 405, DELETE 405, QUERY
      405.
  - Both kinds of failed request fence reach the
    handler on both routes, each 200 on a pending
    invitation (decision 8):
    - Riley, with no seat;
    - a stale flat token. Mint a seatless invitee a
      token with no `organization` claim and an empty
      `organizations` claim (`reachableToken(id, [])`).
      `tests/token-fixtures.ts:72-76` names it the
      flat pre-exchange token, `[]` for the
      zero-membership identity.
      Seat the invitee in Wayne through the ledger,
      by a second invitation accepted. Then read the
      still-pending Stark invitation with the stale
      token: the fence
      resolves Wayne from the ledger, finds it
      missing from the claim, and refuses, and the
      exemption list carries the read to its 200.
  - A pattern dropped from the fence's list turns
    both cases red.
  - A removed member, re-invited, whose pre-removal
    token still lists the organization, takes the
    seated path: 200.
- The reader serves the stamped `id` whether the
  stored body holds another or none, serves no
  stored key but `name`, and refuses a stored body
  missing `name`.
- Postgres, `./bin/test postgres`: as `fa_api`, both
  reads answer 200 for a seatless invitee, and a
  removed inviter's PII answers 410.
- Client, `tests/adapters-invitations.test.ts`: each
  verb GETs its path and answers the message. A 410
  throws `RequestError`.
- Page: the list is read once with
  `?state=pending`, then both names for every row
  under one fan-out. The test's own fetch records
  each request's path and query; `recordingFetch`
  keeps the path alone
  (`tests/fixtures/recording-fetch.ts:25`). It holds
  the name reads until all are in flight, so a
  waterfall fails by deadline. A 404 or 410 leaves
  that row's name absent. A 500 surfaces.
- Presenter, `tests/presenter-invitation-list.test.ts`:
  - `refusedRow`: a pending row with both names
    refused by a revoked `current` keeps both names
    and has no `expiresAt`. Rendered, it shows the
    Revoked badge and no "expires in".
  - A row with both names shows "Stark Industries"
    and "Invited by Tony Stark". A row with neither
    shows `—` and no "Invited by".
  - 'a pending invitation shows the absence marker
    and Accept / Decline' (`:71-84`) stays, as the row
    whose reads carried no name.
- `tests/mock-data-unaffiliated-identity.test.ts:103-117`
  stays as written: the membership wire still carries
  neither key, which is now the operator's decision
  1. It is not weakened. Retitle it, for example
  'the membership wire carries neither name', and
  add the oracle beside it.
- Layer 2: as Riley, the invitations page shows
  "Stark Industries" and "Invited by Tony Stark".

## Docs

- TODO.md: retire the item (`:106-126`) in the
  prose-docs commit, the plan's last task. The
  squash folds it into the commit that lands the
  card.
- TEST-PLAN.md:
  - B27 (`:1965-1988`): the card shows "Stark
    Industries" and "Invited by Tony Stark", and the
    "No 'Invited by' line" clause goes.
    Its Pin block renames the retitled
    membership-wire test. It adds the seed oracle,
    the two presenter tests, and the browser test.
  - V4 (`:6556-6584`): the card names Stark and the
    V1 inviter. Its pins are renamed with the tests.
- API.md: the two routes, their bodies, the edge
  statuses above, and that they are self-only
  (beside `:751-753`).
- ARCHITECTURE.md (`:904-907`): the identity nest
  serves the invitee the two names, and only while
  the offer stands.
- The generated API documentation.
  - Answer rules in
    `web-app/app/api-documentation-answers.ts`, each
    first in its function:
    - a 404 line for both reads that names their
      causes and keeps the name gate's;
    - a 410 line for `…/inviter`.

    The 404 status is listed already, by the
    unknown-id rule (`:638-641`), so the test pins
    the line text.
  - A story setup in
    `web-app/app/api-documentation-story.ts`. The
    generator fails the run on any replay that
    answers other than 2xx
    (`web-app/app/generate-api-documentation.ts:944`).
    The story member's own membership is accepted
    (`STORY_MEMBERSHIP`,
    `web-app/app/api-documentation-story.ts:192`), so
    both new GETs would answer 404 in the story. The
    two patterns therefore take a fill keyed by the
    route's pattern, as `SERVICE_FACETS` is
    (`:666-678`). Its setup, on the endpoint's own
    copy, leaves that membership pending. It reuses
    the setup `invitationAcceptance` already sends
    (`:1615-1660`), lifted into one function both
    call:
    1. The organization admin ends the seat with
       `membershipStateBody('removed')`, latched on a
       `successfulRead` of it.
    2. The organization admin invites the member
       again with `invitationBodyFor`, which expires
       a lifetime after the seed's day.
    3. The member's bearer still lists the
       organization, so the read takes the seated
       path and answers 200 (decision 8).
  - Then `generate-api-documentation`, and its
    `--check`.
  - A `NO_SAMPLE` entry for either route is not
    taken without the operator's say.

## Left to the builder

- The refusal wording for 404 and 405, within
  decisions 1 and 9.
- The stale test comments that still describe a join
  (`tests/api-invitations-fence.test.ts:187`;
  `tests/adapters-invitations.test.ts:176-182`,
  `:234-238`).
- The invitations page's budget
  (`measurements/budgets.json:47`) after the extra
  hop: `./bin/measure --check`, and a re-record only
  if the operator asks for it.
- The commit order: one concern per commit, with a
  red test before each behavior change.
