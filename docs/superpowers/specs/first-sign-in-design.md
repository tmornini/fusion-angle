# A person's first sign-in

- Date: 2026-12-05
- Status: approved by the operator on 2026-12-05. The
  operator decided the first question: granting an
  invitation creates the identity for an address that
  names none (approach A). On approval the operator
  took the agent's pick on every item under "The
  operator's decisions" but the first, the mail
  vendor, which stays open. Every other decision is
  the agent's call, marked as such, and approved with
  the design. Revised before approval, after a
  builder's check.
- Worktree: `.worktrees/first-sign-in`, branch and
  slug `first-sign-in`
- Base: `master` at `3cb7522b4`
- Item: TODO.md `## Critical product path`, "A
  person's first sign-in"
- Cost: C3, not the entry's C2 (agent's call, shown
  to the operator and not contested). One design,
  because its decisions interlock: the ticket names an
  identity only because A creates one. It is built in
  three stages, each one squashed feature commit that
  is Layer-1 green on its own.
- Lands as two units (see "How it lands"):
  - Stage 0 alone. It may merge and deploy first.
  - Stages 1 and 2 together. Their merge waits on the
    provider adapter, which waits on the operator
    naming a mail vendor.
- Ships:
  - Stage 0: the current password credential decided
    by ledger order; the wire credential PUT narrowed
    to revocation; addresses normalized at every gate
    and at sign-in.
  - Stage 1: the address frozen through the PII PUT;
    the mail seam with its outbox and its caps; the
    set-password ticket; the `set-password` authorize
    method, which also lets an unnamed person name
    themself; forgot password; the set-password page.
  - Stage 2: an invitation to an address that names no
    identity, under the identity-creation hold; the
    members statement's human genesis retired into
    Invite; no invitee name joined on the invitations
    view; delivery events and Resend.
  - Then the provider adapter, unit 2's last commit,
    after Stage 2.
- Defers:
  - Sign-up by a stranger (SP-6).
  - A verified change of address (a new TODO entry).
  - Removing the PII of an invitee who never signed in
    (a new TODO entry).
  - The expiry sweep ("Delete a pending invitation
    after `expires_at`").
  - Bounce and complaint handling from the provider,
    and a per-organization mail volume cap.

## Problem

No page mints a credential. A person who is not in
the seed cannot sign in.

**The entry's premise is false.** The entry says
`identities/:id/credentials/:cid` "already accepts
`kind: 'password'`; the link is the missing
authorization to reach it." The wire PUT can carry no
password:

- The body is `identity_id`, `kind`, `status`, `at`
  and nothing else (`validateIdentityCredentialEntity`,
  `api/validators.ts:562-589`). A `secret` is refused
  at the gate (`tests/api-credential-write-answer.test.ts:101`).
- `password` may not ride an auth body; it rides the
  `Authorization` line (`credentialRides`,
  `api/authentication.ts:295-317`).
- The server mints every verifier and stores it as
  `authentication-info: secret="<PHC>"` in the pair's
  response secrets (ledger fence decision 6,
  `docs/superpowers/specs/ledger-fence-design.md:473-540`;
  `SCHEMA.md:170-176`). Only the seed
  (`api/mock-data/seed-message-pairs.ts:2423-2469`) and
  the sign-in rehash (`api/authentication.ts:1797-1838`)
  form one.

So a link cannot "reach" the wire PUT. It must reach a
server-formed credential pair, as the rehash does.

**The wire PUT can lock a person out.** Read, not run:

- Caller: an identity holding the role `admin` in its
  claim organization. `ROUTE_POLICY`'s `/` PUT row
  admits it (`api/authorization.ts:183-191`); no member
  row names credentials (`MEMBER_VERBS`,
  `api/authorization.ts:104-167`).
- Target: itself, or any identity with an accepted
  membership in that organization. The identity fence
  admits a path identity other than the actor only
  when `membershipOf` finds an accepted seat
  (`api/api.ts:808-837`; `api/memberships.ts:275-289`).
- Reach: the whole identity. Sign-in reads no
  organization (`authorizePassword`,
  `api/authentication.ts:1726-1754`), so the effect
  holds in every organization the target belongs to.
- How:
  - The current credential is the latest by the
    client-supplied `at`, ties by id
    (`currentPasswordCredential`,
    `api/authentication.ts:1645-1659` at master;
    `latestByKey`, `shared/ledger-reduction.ts:16-38`).
  - A wire PUT of a fresh cid with `status: 'set'` and
    an `at` at or after the current one becomes
    current. Its head's response secrets hold no
    verifier, so `passwordVerifierOf` answers null
    (`api/authentication.ts:1643-1652`) and sign-in is
    the uniform 401 (`:1748-1751`).
  - A blind re-PUT of the current cid does the same,
    since the route's conditional is `optional`
    (`api/routes.ts:3187-3195`) and the secrets read
    is the head PUT's (`api/db.ts:173-180`).
  - A future-dated `at` beats every later set, the
    rehash's included, because a server-formed
    credential takes `at = nowUtc()` (`:1799`).

**Who can put an address on an identity.** Every
writer of `/identities/<id>/pii`, the one document
that holds an address:

- `PUT identities/:id/pii` (`api/routes.ts:3884-3912`;
  `postIdentityPiiDocumentOp`, `:2674-2695`).
  - Its authorization is `authorizeIdentityPii`, not
    the route policy (`api/api.ts:725-728`). It admits
    the identity itself, any member included, and any
    caller holding the role `admin`
    (`api/request-auth.ts:171-187`).
  - The identity fence confines that organization
    admin to co-members (`api/api.ts:808-837`).
  - The body takes any address, including one another
    identity holds (`validateIdentityPiiEntity`,
    `api/validators.ts:548-559`). A PUT over a DELETE
    head is live again
    (`tests/api-pii-tombstone.test.ts:209`).
  - The Members page's edit sends it
    (`putHumanMember`'s PII hop,
    `client/members.ts:268-273`).
- The members statement, `POST
  organizations/:id/memberships/` with `kind:
  'human'` (`postHumanMemberCreation`,
  `client/members.ts:278-305`;
  `postOrganizationMembership`,
  `api/invitations-domain.ts:822-906`).
  - It lands identity and PII geneses (`memberGeneses`,
    `:924-949`) and an **accepted** membership, but no
    credential. The member it adds can never sign in.
  - Its identity id is the caller's choice
    (`pickIdentifier`, `api/validators.ts:2053`).
  - Naming an existing identity cannot reach that
    identity's PII. The identity genesis is a nil latch,
    refused over a live PUT head
    (`shared/ledger-statement.ts:194-208`), and an
    identity document has no DELETE (its route offers
    select and put only, `api/routes.ts:3828-3831`), so
    the whole statement is refused.
- The seed and the bootstrap (`api/mock-data.ts:659`,
  `:730`), which only the operator runs.

`PUT identities/:id` carries no address: its keys are
`kind` and the four profile keys
(`api/validators.ts:454-463`). `POST identities/`
lands an identity with no PII and no seat
(`api/routes.ts:3792-3821`).

**Duplicate addresses shadow, today.** Sign-in, and
the invitation's lookup, take the first identity whose
address matches (`identityByEmail`,
`api/authentication.ts:1631-1638`, through
`findFirstByKey`, `shared/ledger-reduction.ts:45-52`)
over rows sorted by ascending identity id
(`deriveIdentityPiiRows`,
`api/derive-identity-spine.ts:104-128`). Read, not
run:

1. An organization admin adds a human through the
   members statement, with a co-member's address and
   an id chosen to sort first.
2. Sign-in for that address now checks the new
   identity's credential, which does not exist.
3. The co-member is locked out in every organization
   they belong to.

**Forgot password, added naively, turns two of these
writers into a takeover.**

- **Changing the address.** An organization admin PUTs
  a co-member's PII with an address the admin
  controls, then asks for a link to that address. The
  ticket names the co-member, the mail reaches the
  admin, and the admin sets the co-member's password.
  Sign-in reads no organization, so this is the
  co-member's account in every organization. A PII
  DELETE followed by a PUT does the same.
- **A shadowing duplicate.** The ticket names the
  shadowing identity, and the mail goes to the real
  owner of the address. The owner sets a password and
  signs in as an identity the organization admin
  created, inside the admin's organization, not as
  their own. The lockout becomes a substitution.

Stage 1 closes the first. The second waits for Stage
2, and that is why Stage 1 never deploys without Stage
2 (see "How it lands").

**An invitation reaches only an existing identity.**
`postOrganizationInvitation`
(`api/invitations-domain.ts:749-817`) scans every live
PII slot for an exact `===` match on the address
(`:770-771`) and answers 404 `no identity with that
email` otherwise (`:772-776`).

- The pending membership it lands (`:798-812`) can be
  accepted only by a person who can already sign in.
  Accept is the invitee's PUT (`requireInvitee`,
  `:149-164`), and a signed-in identity with no
  reachable organization lands on its invitations
  (`web-app/auth/index.ts:584-588`).
- The Members page toasts "Invitation sent", but
  nothing is sent (`web-app/members/index.ts:543-583`).
- No mail seam and no outbound HTTP adapter exist. The
  one outbound `fetch` is the loopback status probe
  (`server/api-status.ts:40`).

**Two oracles stand.**

- The 404 tells any organization admin whether an
  address has an identity anywhere, in any
  organization (`:772-776`).
- After a 201, the organization's invitations view
  joins the invitee's live name (`identityKindJoin`,
  `api/invitations-domain.ts:500-531`, name at
  `:519-527`). The client carries it to the sent list
  (`client/invitations.ts:104-125`;
  `web-app/app/presenters/invitation-list.ts:90`,
  `:103`). An organization admin who guesses an
  address learns the name of a person who is no
  member.

## Intent

A person an organization admin invites receives a
mail. A link in it lets that person name themself, set
a password, and sign in. Accept is the next click. A
person who forgot a password asks for the same link.
Both flows use one primitive: a single-use, expiring
ticket that authorizes one server-formed credential.

### Goals

- An invitation to any address reaches a person who
  can sign in.
- Forgot password works for every person identity
  that has a live address.
- The token is never at rest while it is live, and
  never in a log.
- Every copy of an address is accounted for, and the
  PII removal rule reaches each one the product keeps.

### Non-goals

- Sign-up by a stranger (SP-6).
- Passkey, provider, and OIDC ceremonies.
- Changing an address. Stage 1 freezes it, and a
  verified change is later work.
- Bounce handling and provider webhooks.

### Anti-goals

The work fails, even if every flow works, if it ships
any of these:

- **A takeover.** No caller but the holder of an
  address's mailbox may obtain a ticket for the
  identity that address names.
- **An enumeration oracle.** No answer, status,
  header, body, or timing that an unauthenticated
  caller or an organization admin can observe may
  depend on whether an address names an identity, or
  on whether that identity has a password.
- **A live token at rest or in a log.** The token
  exists only in the mail and in the browser of the
  person holding it.
- **An optional mail key that silently does nothing.**
  Every mail setting is required, and boot refuses a
  missing one.
- **A stored flag beside the ledger.** "Used",
  "expired", "superseded", and "not delivered" are
  each derived from documents the ledger holds.
- **Vendor vocabulary past the adapter.** The
  provider's names stay in one file under `server/`.

## Constraints

Each invariant from AGENTS.md `## Invariants that bite`
that binds this work, and what it forces:

- **Tenancy.**
  - The organization rides the verified claim. A
    person whose first session holds no accepted seat
    mints a token with no organization and lands on
    invitations through the existing gate. The
    set-password flow invents no claim.
  - Sign-in reads no organization. So whoever controls
    an identity's address controls that identity in
    every organization. The address must therefore be
    out of reach of any organization admin by the
    commit that introduces the link.
- **Foreign ids 404; foreign paths 403.** Resend names
  a membership under the claim organization's path. A
  foreign organization path is 403 at the fence, and a
  membership name whose organization half is not the
  path's is 403 (`membershipNameGate`, `api/api.ts:803`).
  An invitation attaches to an identity of another
  organization without disclosing it.
- **HTTP only.** In-app navigation stays relative. A
  mail cannot hold a relative URL, so the link is
  absolute, formed from `FA_PUBLIC_ORIGIN`, never from
  the request's `Host`.
- **Follow the RFCs.**
  - 202 for forgot password (RFC 9110 §15.3.3).
  - 201 for a created delivery (§15.3.2).
  - 409 for a refused change (§15.5.10).
  - 412 for a stale latch (§13.1.1).
  - 429 for a throttle or a cap (RFC 6585 §4).

  The authorize door's 401 keeps the house's
  `invalid_grant` body. It also keeps the house's
  missing `WWW-Authenticate`, which the TODO entry "A
  401 omits `WWW-Authenticate`" owns.
- **node:crypto scrypt.** The new password is hashed
  by `hashPassword` (`shared/password-hash.ts:218-227`),
  scrypt in production, outside the transaction.
- **Operator seed and wipe.** Stage 2 adds one owner
  function to the fence. That is a DDL change, and
  with no `migrate` verb it lands only by wipe and
  reseed (`ARCHITECTURE.md:488-490`;
  `SCHEMA.md:289-295`). Stage 0 changes what a stored
  address and a stored credential mean. Both ship
  with a wipe and reseed (see "The operator's
  decisions").
- **Same-tab refresh; other browsers stale.** The
  invitation's existing bell stays. A delivery event
  lands before the invitation POST answers, so the
  same tab sees it.
- **Transaction bodies await only row ops.**
  Validation, sha256, scrypt, and the mail send all
  run outside every transaction. The identity-creation
  hold's transaction awaits only the hold, the PII
  reads, and the statement; the derive between them is
  synchronous. The send never runs before its commit.
- **Required env is never logged.** Four names are
  added. `FA_MAIL_API_KEY` is a secret.
  `FA_MAIL_TRANSPORT`'s kind may be logged at boot.
- **`noUncheckedIndexedAccess`.** No design effect.
- **`localStorage` is real under Deno.** The
  set-password page persists its session as sign-in
  does. Tests use the preloaded stub.
- **"Two processes".** Expiry, ledger order, and every
  cap are one process's. That entry already owns the
  move to more than one.

## Approaches

### Who creates the identity

**A, granting creates it. The operator's decision.**
The invitation statement lands the received POST
pair, the identity genesis, an address-only PII
genesis, the pending membership, and the ticket, all
at once. The mail follows the commit.

- Every invariant stands as it is:
  - A seat always names an identity with a document
    (`identityKindJoin` throws otherwise,
    `api/invitations-domain.ts:510-515`).
  - PII lives only in the PII document, which the
    fence's row policy hides after a DELETE
    (`SCHEMA.md:264-271`).
  - The membership stays the invitation.
  - The pending view still shows the address.
- The 404 oracle goes, because every invitation
  answers 201.
- It costs the identity genesis's attribution: its
  requester is the organization admin.
  - This collides with decision 1 of
    `docs/superpowers/specs/identities-person-retire-design.md`
    (`:53-57`), "an organization admin never creates a
    person identity. Only the person does, at
    sign-up", and with the TODO entry that decision
    filed.
  - That spec shipped its client half. The identities
    dialog's person form went in `de4b36fb2`, and the
    page's create in `9b2cc392c`. Its decision 3
    (`:61-66`) left the server unchanged, so `POST
    identities/` still takes `kind: 'person'`.
  - A amends the principle (proposed text under "What
    changes on shipping"). An invitation to an address
    is the organization admin speaking for a person who
    has not acted yet. The person's first act names
    them (Stage 1). An invitation abandoned leaves an
    identity its person never used.

**B, the link's holder creates it.** Granting the
invitation lands only a ticket. Redemption lands
identity, PII, credential, and membership, with the
new identity as requester.

- It is the cleanest ledger, and it honors decision 1.
- The address has nowhere honest to wait:
  - In the ticket body it is PII that `fa_api` reads
    and no DELETE hides.
  - In a PII slot with no identity document it breaks
    the seat invariant and makes the orphan that "Gate
    the PII PUT on a live identity document" forbids.
  - Otherwise the organization admin's pending list
    cannot show whom they invited.
- A pending invitation to a stranger would stop being
  a membership, a second representation of one thing.

**C, invite only existing identities and leave
strangers to SP-6.** This makes the item wait on SP-6
and keeps the members statement's human genesis.

The operator picked A.

### The primitive (the agent's call, not contested)

**P1, chosen.** A ticket document named
`sha256(token)` beside the authorization codes is
redeemed at `POST authentication/authorize` by a new
method, `set-password`. One statement lands the
server-formed credential, the authorization code, and
the latched DELETE of the ticket. The client then
runs the existing `authorization_code` grant.

- It follows two precedents:
  - the code document
    (`api/authentication.ts:1421-1429`), spent by a
    latched DELETE in the issuing statement
    (`:1533-1540`);
  - the assertion-jti ticket (`:1391-1399`).
- Authorize already authenticates a person and already
  writes a credential as a side effect (the rehash).
  It is already bearer-exempt
  (`api/request-auth.ts:43-47`) and already throttled
  (`server/throttle.ts:12-18`).
- It changes no `GRANT_TYPES`, and it keeps PKCE.

**P2.** An extension `grant_type` at the token door
that answers tokens in one request.

- RFC 6749 §4.5 wants an absolute URI for an
  extension; the house's `refresh` and
  `token-exchange` already are not.
- It would skip PKCE, and it puts credential setting
  into token issuance.

**P3.** Exchange the link for a narrowly scoped access
token, then PUT the credential. This is unworkable:

- the bearer and the password would both need the one
  `Authorization` line;
- `password` may not ride a body;
- claims are roles, with no scope;
- the credential PUT is admin-only.

## Design

### Stage 0: preconditions

**The current password credential is decided by
ledger order.** `currentPasswordCredential` takes the
latest credential document by its head pair's
`response_at`, ties by pair id. That is the server's
stamp, never the client's `at`.

- The derive that feeds it (`fetchCredentialDocuments`,
  `api/derive-identity-spine.ts:242-250`) already reads
  the pairs.
- Within one succession stamps strictly increase.
  Across documents, the order is the one process's
  clock ("Two processes").

**The wire credential PUT is revocation only.**
`validateIdentityCredentialEntity` admits
`status: 'revoked'` alone; `set` and `rotated` become
server-formed only.

- A revocation over any cid, the current one included,
  is a revoke. That is the route's purpose
  (`client/identity-credentials.ts:19-47`), and Stage
  1 lets the person recover from it.
- With both changes, no caller of the wire PUT can
  make a credential without a verifier current, and no
  `at` outranks a later server-formed set.
- An organization admin can still revoke a co-member's
  password, and the revocation still reaches every
  organization the co-member belongs to, as it does
  today.

**Addresses are normalized.** At every gate that takes
an address, the address is trimmed and lowercased
before it is stored or compared. The gates are: PII,
the members statement, the invitation POST, and the
sign-in username.

- This is the agent's call. RFC 5321 §2.4 keeps a
  local-part case-sensitive in transport. This is
  account matching, not transport, and mail is sent to
  the stored form.
- Every seeded address is already lowercase.

**Stage 0's oracle:**

- Layer 1, red first:
  - A wire credential PUT with `status: 'set'` or
    `'rotated'` answers 400 and stores nothing.
  - A server-formed set that lands after a wire
    revocation dated 2999 signs in with its password.
  - A PII PUT of `Ann@Example.COM ` stores
    `ann@example.com`, and sign-in typed in any case
    succeeds.
- Layer 2: none. No page changes.

**Uniqueness is not a Stage 0 change.** A uniqueness
refusal on the PII PUT, or on the members statement,
answers "address in use". That is a global
enumeration oracle to every member, for their own
address, and to every organization admin. Stage 1
removes the PII PUT door (the freeze), and Stage 2
removes the members statement's door and adds the
guard.

Stage 0 mails nothing and adds no env. It fixes a
standing lockout, so it may merge and deploy alone.

#### As built (Stage 0, commit `e2ac9203a`)

Stage 0 built seven rules this section's text does not
name:

1. The wire credential PUT refuses a body whose
   `identity_id` is not the path's identity: 400
   `identity_id does not match path identity`, nothing
   stored (`pathCredentialRevocationOf`,
   `api/routes.ts:3558-3567`, which runs
   `validateCredentialRevocationBody`,
   `api/validators.ts:595`). Without it a revocation
   naming another identity hid a head from the ranking
   and could un-revoke or un-rotate a password.
2. The path decides whose a credential is. No reader
   filters by the stored `identity_id`:
   `currentPasswordCredential(heads)` and
   `latestPasswordCredential(heads)` take no identity,
   and the credentials collection serves every head under
   the prefix.
3. A credential head that is not a PUT is the store's
   fault: `deriveCredentialHeadsFor` throws an `Error`
   (`api/derive-identity-spine.ts:296-302`), so the
   request is a 500, never a refusal.
4. An empty username names no one: sign-in with `''` or
   whitespace matches no identity and answers the
   uniform 401 (`api/authentication.ts:1727-1729`).
5. An invitation POST whose `email` is only whitespace
   answers 400 `an "email" is required`
   (`api/invitations-domain.ts:719-746`).
6. The client ranks served credentials by `response-at`,
   ties by the pair id in the ETag
   (`client/identity-credentials.ts`).
7. `normalizedEmail` (`api/validators.ts:540`) has three
   callers: `validateIdentityPiiEntity`,
   `invitationFields`, and `authorizePassword`.

Corrections of fact:

- "The wire credential PUT is revocation only" above says
  `validateIdentityCredentialEntity` admits `revoked`
  alone. It still admits all three statuses, as the state
  validator the rehash and the seed form `set` with; the
  wire gate is `validateCredentialRevocationBody`.
- The derive that feeds the ranking is
  `deriveCredentialHeadsFor`
  (`api/derive-identity-spine.ts:284-309`), not
  `fetchCredentialDocuments`.
- "The wire PUT can lock a person out" (Problem) is true
  of master and closed at Stage 0's commit; its cites
  that name moved code point where that code lives now,
  and the ranking it describes is marked "at master".

### Stage 1: the freeze, the mail, the ticket, the links

#### The address freeze

**`PUT identities/:id/pii` cannot change an address.**
A body whose normalized address differs from the
slot's live address answers 409, "the address cannot
be changed here". The answer is the same whether or
not the new address is in use.

- A slot with no live address — never written,
  DELETEd, or written empty — admits only `email: ''`.
- The name, phone, and bio stay editable as today.
- This applies to every caller: the identity itself,
  and a co-member organization admin.

What each address writer can do by the end of Stage 1:

| Writer | By the end of Stage 1 |
|---|---|
| PII PUT by the identity itself | cannot change its address (the freeze) |
| PII PUT by a co-member organization admin | cannot change it (the freeze) |
| PII PUT after a PII DELETE | can write only `''`, and such an identity cannot sign in or receive a ticket |
| PII PUT onto an identity with no PII slot (a service co-member, an orphan person) | can write only `''` |
| Members statement naming an existing identity id | refused whole: the identity genesis is stale over a live head (`shared/ledger-statement.ts:194-208`) |
| Members statement with a fresh id | still lands an address on a **new** identity. It can duplicate an existing address, which is the shadowing above. Stage 2 retires it, and Stage 1 never deploys without Stage 2. |
| `PUT identities/:id`, `POST identities/` | carry no address (`api/validators.ts:454-463`; `api/routes.ts:3792-3821`) |
| Redemption's PII successor (below) | copies the address from the head it latches, so it never changes it |
| Seed, bootstrap | the operator's |

No other code writes the `pii` name
(`PII_DOCUMENT_NAME` writers: `api/routes.ts:2682`,
`api/invitations-domain.ts:940`, the seed).

**Residual.** An organization admin can still DELETE a
co-member's PII (`authorizeIdentityPii` admits it).
Under the freeze, that ends the co-member's sign-in in
every organization, and nothing in the product
restores it until "A verified change of a person's
address" ships. Today the same DELETE already ends
sign-in (`tests/api-pii-tombstone.test.ts:311`), and
only a later PUT, now frozen, could restore it. That
is a lockout, not a takeover, of the same kind as a
revocation. It is named here and filed with the
verified-change entry.

The Members detail page shows the address read-only.

#### The mail seam

The interface lives in `api/` (agent's call on its
shape; the builder names the file):

```ts
export type MailMessage = {
    readonly to: string;
    readonly subject: string;
    readonly text: string;
};
export type MailOutcome =
    | { readonly kind: 'sent' }
    | { readonly kind: 'refused'; readonly reason: string }
    | { readonly kind: 'unreachable'; readonly reason: string };
export interface MailSender {
    postMailMessage(message: MailMessage): Promise<MailOutcome>;
}
```

- `sent` means the provider took the message, not that
  it reached an inbox. `reason` is ours, formed in the
  adapter. It never holds the address or the text.
- Mail is plain text. The builder writes the subject
  and text in our code; no provider template is used.
- **What travels with the sender (agent's call).** One
  value carries the sender, the mail caps (below), and
  a supervisor for work that outlives a response. It
  rides two doors:
  - `requestHandlerFor` (`api/api.ts:494-504`), beside
    the commit;
  - `HttpListenOptions` (`server/http-server.ts:109-120`),
    whose listener builds that handler itself
    (`:817-819`).

  Boot passes the value it built from the env. The
  browser suite's origin passes a recording one
  (`startOrigin`, `tests/browser/fixtures.ts:262-288`,
  which reaches `listenHttp` over a memory adapter, not
  the in-page facade). The listener's drain awaits the
  supervisor, and tests await it, so the op sanitizer
  sees no dangling promise. Nothing is set on a module.
- The provider adapter lives in `server/`. It uses
  platform `fetch` and `AbortSignal.timeout` on every
  attempt, three attempts with jittered, capped backoff
  (named constants), and errors enriched with the
  attempt count. No SDK enters `deno.json` or
  `deno.lock`.

**Env.** Every name is required, none is defaulted,
and boot refuses a missing or malformed value before
it listens (`readListenEnv`, `server/boot.ts:64-90`).

| Name | Value | Secret |
|---|---|---|
| `FA_MAIL_TRANSPORT` | `provider:<vendor>` (decision 1), or `outbox:<absolute directory>`; for the compiled binary that directory is `<launch dir>/fa-outbox`, the one directory it may write | no |
| `FA_MAIL_API_KEY` | the provider key; required with `provider`, refused with `outbox:` | yes |
| `FA_MAIL_FROM` | the sending address | no |
| `FA_PUBLIC_ORIGIN` | `https://<host>`, no path, query, or fragment; `http:` only for a loopback host | no |

Boot's refusals:

- A key given with `outbox:` is refused, so a
  misconfigured production fails loudly rather than
  writing mail to a disk.
- Until the provider adapter commit exists, boot
  refuses `FA_MAIL_TRANSPORT=provider` by name: "this
  build has no mail provider adapter". The branch can
  then never yield a build that accepts the production
  transport and does nothing with it.

Boot logs the transport kind and never the key.

Where the names go:

- the allow-env lists (`bin/build:164-173`,
  `bin/develop:71-75`);
- the server's env in `compose.yaml` (`:61-64`);
- the table "every environment name is FA_ or an edge"
  (`tests/fa-prefix.test.ts:637`).

`--allow-net` is already open in both, so the
provider's host needs no permission.
`tests/fixtures/fail-closed-tools.ts` is untouched: it
stubs the scripts' tools, and no script reaches the
provider. How Render's service env is set is outside
the tree. Nothing in `bin/deploy` or
`bin/render-host-step.ts` writes it (unverified beyond
that grep).

**A sender for each place that serves:**

| Where | Sender |
|---|---|
| Memory suite | a recording sender passed to `requestHandlerFor`; tests read each message and take the token from its link |
| `./bin/test browser` | a recording sender passed through `startOrigin` to `listenHttp`; the test reads the link in Deno and drives Chrome to it |
| `./bin/test postgres` | a recording sender; the suite pins statements and the hold, not delivery |
| `./bin/develop` | `outbox:`, a directory beside the request log, one file per message, its path printed with the seeded sign-ins |
| `./bin/deploy --local` | `outbox:`, a directory bind-mounted from the host, its path printed with the sign-ins |
| `./bin/serve` | whatever the operator exports; an outbox is `<dir>/fa-outbox`, the one directory the compiled binary is granted write on |
| Production | `provider`, once the adapter exists |

An outbox holds live tokens on the operator's machine.
It is a sink by design and never a log.

**Mail caps (agent's call).** These are three counters
in the mail value, each with its own keys and limits
(named constants), so no door can exhaust another's:

| Door | Counted by |
|---|---|
| forgot password | the normalized address |
| invitation POST | the path organization and the normalized address |
| Resend | the invitation (its membership name) |

- Each counts every request it admits, whether or not
  the address names anyone. The forgot counter answers
  429 past its limit before any read or write. The
  invitation POST and Resend count just before the send,
  ticket or notice alike, after their 409 and 412
  judgments, so a refused request spends nothing.
- The forgot counter therefore reveals only how often
  that address was asked for.
- The invitation counter is keyed by organization
  because a counter keyed by address alone would tell
  one organization's admin that another organization
  had just invited that address.
- An anonymous caller exhausting the forgot counter
  for an address blocks that address's resets for the
  window, not its invitations. That is a named
  residual.
- There is no per-organization volume cap. Together
  with bounce handling, that is deferred. Organizations
  come only from the operator's seed, so their number
  is the operator's.

#### The ticket

```
PUT /authentication/password-tickets/<sha256(token) hex>
{ "identity_id": "<id>", "expires_at": "<RFC 3339 zulu>" }
```

- The token is `generateSecret()`, 32 random bytes in
  base64url (`shared/secret.ts:3`, `:14-16`), so an
  unsalted sha256 hides it. While the token is live it
  is in no body, no secrets line, and no log.
- `fa_api` reads the name, the path, the body, the
  requester, and the stamp. None of these is the token
  or an address.
- `expires_at` is the issuing request's `requestAt`
  plus the lifetime (see "The operator's decisions").
- The requester is the organization admin when an
  invitation issues the ticket. When forgot password
  issues it, the requester is `SYSTEM_MEMBER_ID`
  (`shared/types.ts:458`; agent's call). An anonymous
  caller has proved no identity, and naming the
  identity the address resolves to would attribute the
  request to someone who did not make it.
- A ticket redeems only when all four hold:
  - its head is a PUT, not a DELETE;
  - its `expires_at` is after the redeeming request's
    `requestAt`, as invitation accept judges
    (`api/invitations-domain.ts:1063-1073`), never a
    second clock read such as the code grant's
    `msSinceUtc` (`api/authentication.ts:1464-1469`);
  - no password credential of its identity landed
    after it, in ledger order;
  - its identity is a person whose PII has a live
    address.

  Spent, expired, and superseded are derived. Nothing
  stores them (agent's calls).

#### `POST authentication/authorize`, method `set-password`

Who may call: anyone. It is the existing bearer-exempt
door, throttled per client address as today.

```
POST /api/authentication/authorize
Authorization: Basic base64(<token>:<new password>)
Operation-ID: <id>
{ "method": "set-password", "client_id": "<web client>",
  "code_challenge": "<S256>", "code_challenge_method": "S256",
  "name": "<display name>" }
```

The `Authorization` line:

- The token rides the user-id slot. base64url has no
  colon (RFC 7617 §2).
- The password may hold colons, because `parseBasic`
  splits at the first one
  (`api/authentication.ts:250-283`).
- The code grant already puts its code in that slot
  (`:1441-1450`).

**`name`** is present exactly when the ticket's
identity has a blank PII name. The server decides from
the PII head it reads, so the page's choice is only a
guess the server checks. See "The person names
themself".

| Outcome | Status | Body or line |
|---|---|---|
| set | 200 | `authentication-info: code="…"`, as the password method answers |
| no S256 challenge, or a password shorter than the minimum | 400 | `{ error }`; nothing stored |
| unknown, spent, expired, or superseded ticket, or no live address | 401 | `{ "error": "invalid_grant" }`; nothing stored |
| a live ticket, and `name` absent where the name is blank or present where it is not | 400 | `{ error }`; nothing stored |
| throttled | 429 | the edge's answer |

- Every refusal of the ticket is the same 401, judged
  before the name rule, so only a holder of a live
  ticket learns anything about the identity's name.
- The reason is logged by kind, never with the token.
  A new internal reason joins `wireGrantError`'s
  `invalid_grant` set (`api/authentication.ts:165-178`).
- **Outside the transaction:**
  - the gate checks;
  - the token's sha256 and the password's scrypt hash;
  - reading the ticket head, the identity's credential
    documents, and its PII head;
  - forming every pair.
- **One statement** lands:
  - the received authorize pair, whose requester is
    the ticket's identity;
  - the credential: `PUT
    /identities/<id>/credentials/<new cid>`, body
    `{ identity_id, kind: 'password', status: 'set',
    at: requestAt }`, the verifier line in its response
    secrets, an empty request, and a handler-declared
    genesis. This is the rehash's shape;
  - the code document, as `authorizePassword` forms it
    (`:1765-1796`);
  - `DELETE /authentication/password-tickets/<hash>`,
    latched in order on the head it read;
  - when the name was blank, the PII successor
    `{ name, email, phone, bio }`, with every key but
    `name` copied from that head, latched in order on
    it, requester the identity;
  - no token document. The code document names the
    credential above in `credential_id`, and that is
    what ends the other sessions (amended on Stage 1's
    review; see "How the other sessions end" below).
- **How it lands, and the constraint the builder
  keeps.** `runStateWrite`'s siblings carry no
  response lines: a `StateSibling` is a state or a
  DELETE (`api/message-pair.ts:956-963`), and
  `formSiblingPair` forms every sibling with no fields
  (`:1265-1313`). So the credential cannot ride as a
  sibling. The rehash it copies hand-forms its pairs
  and lands them with `runWrite`
  (`api/authentication.ts:1839-1844`), and the former
  takes both a latch and a genesis
  (`latchedHeadMessagePairId`, `genesis`,
  `api/message-pair.ts:165-206`). Two ways fit:
  - hand-form every pair above through
    `formAuthMessagePair` and `formWriteMessagePair`,
    each latch set on its pair, and land them in one
    `runWrite`; or
  - let `StateSibling` carry response lines.

  The builder chooses. Either way it is one statement,
  with every latch above, and any stale row refuses
  the whole. One liveness condition has no latch: the
  third, no password credential landed after the
  ticket, so a `set` the redemption forms can land after
  a revocation it did not see; that is harmless, because
  the mailbox's holder could ask for a link after the
  revocation and set a password anyway. The sign-in
  rehash has the same shape and predates this work; no
  seeded database holds a head that takes it, since both
  product hashers are scrypt (`server/boot.ts:120`,
  `server/postgres-seed.ts:95`).
- **Retries.** A stale or refused statement re-reads
  and re-forms, up to three attempts, the token writes'
  budget (`MAX_TOKEN_WRITE_ATTEMPTS`,
  `api/authentication.ts:739`). The password is hashed
  once. A second redemption finds a DELETE head and
  answers 401.
- **How the other sessions end: the credential, not the
  chains and not the stamp (agent's call, amended on
  Stage 1's review).**
  - As first approved, the statement landed a `revoked`
    version of every jti in each live refresh chain.
    The review proved four ways that fails decision 10:
    - a code issued under the old password and held
      through the redemption still minted a session
      after it, for the code's ten minutes;
    - a refresh that landed between an attempt's read
      and its statement made the attempt stale, and
      refresh is not throttled, so a session the
      redemption should end could hold it at 409;
    - the rows grew by one per refresh ever made, and
      past about 4,365 the driver refuses the
      statement, a 500 on every redemption;
    - token-exchange mints from any access token, which
      holds no token document, so the old session
      renewed itself with no chain at all.
  - As built, a session names the password credential
    it was born from, and ends by derivation when that
    credential is no longer the one sign-in would
    verify (`isCurrentCredential`: the head
    `currentPasswordCredential` names, which is the
    latest password head unless that head is revoked,
    and only while its status is `set`).
    - The code document carries `credential_id`:
      sign-in writes the credential it verified, or the
      one its rehash lands; the redemption writes the
      one its statement lands. The code exchange
      answers its uniform 401 for a code whose
      credential is not current.
    - The access token and the refresh token carry the
      signed claim `credential`, set at the code
      exchange and copied from the presented token at
      refresh and at token-exchange. Both doors judge
      it in `tokenRevocationReason` and answer the
      revoked chain's 401, byte for byte.
    - Token documents carry nothing new. An
      organization admin's session can write them over
      the wire, so nothing the doors trust rests there.
    - A token that names no credential is honored only
      for a service identity; for a person it is
      refused.
  - The redemption reads and writes no token document.
    Its statement is four rows, or five with the name,
    whatever sessions stand, and no session can race or
    grow it. Only the PII head of a person with no name
    moving under three attempts in a row answers 409.
  - The coarse logout-everywhere stamp still cannot be
    used. It fails closed for its whole second, and the
    code exchange the client runs next usually lands in
    that same second, so the stamp would end the new
    session at its first refresh.
  - What follows, each pinned by a test:
    - an organization admin's revocation of a
      credential ends that person's sessions at their
      next refresh or exchange;
    - a sign-in that rehashes a `$pbkdf2-sha256$`
      verifier ends that identity's other sessions,
      once;
    - an access token already minted passes the bearer
      gate until its TTL (≤ 15 min), and can no longer
      be exchanged;
    - of two live tickets redeemed at once, the later
      `set` stands and the earlier redemption's code or
      session is refused.
  - A deploy over a live database signs every person
    out once: a token minted before it names no
    credential. Services keep working. A code written
    in the ten minutes before it answers 500 until it
    expires.
  - Not closed here, because each predates this work
    and no longer bears on decision 10; each becomes a
    TODO entry: token-exchange still renews a session
    whose chain alone was revoked; the wire PUT on
    token documents lets an organization admin's
    session re-arm a spent jti; and an organization
    admin's PUT could change an identity's kind, which
    the rule for a token that names no credential reads
    at each request, and which let that organization
    admin register keys on a co-member and take a
    service token in that person's name. That last one
    is closed in this unit by decision 13.
- **What lands at rest.** The redemption pair's
  request secrets hold `Basic <token>:<password>`.
  They are fenced from `fa_api` and readable by the
  owner, as every sign-in's are (KNOWN seam "A raw dump
  still has verbatim auth messages",
  `ARCHITECTURE.md:932-936`). The token there is
  spent. "Stored nowhere" holds for a live token, not
  for a spent one.
- **The client** gains `postPasswordSetting(ctx, token,
  password, name)`, which mirrors `postPasswordLogin`
  (`client/authentication.ts:111`): authorize, then the
  code grant, then the session credentials or null on a
  401. The builder decides how `name`'s absence is
  modelled at the call site.

#### The person names themself

An invited identity's PII name is `''`. The token's
`name` claim reads it at mint (`nameFor`,
`api/authentication.ts:368-386`), and the invitations
view omits a blank name (`api/invitations-domain.ts:521-523`).

So the set-password page asks for a name when the
identity has none, and the redemption statement lands
it (above). The person is the requester, and the first
token's claim carries the name, since the code grant
mints after the statement commits.

**How the page knows to ask, with no unauthenticated
read (agent's call).**

- When the server forms a mail, it reads the identity's
  PII. If the name is blank, the link carries a second
  fragment key, `#token=<token>&name`.
- The hint is advisory. The server re-reads the PII
  head and applies the name rule above.
- If the name changed between mail and redemption, the
  400 tells the page, which shows or hides the field
  and asks again.
- Only the mailbox's holder sees the hint, and only a
  holder of a live ticket ever sees the 400. That is
  the person, about their own identity, so neither is
  an oracle.

A person could instead PUT their own PII once signed
in: `authorizeIdentityPii` admits self
(`api/request-auth.ts:175-177`). But that leaves the
first token's claim blank, and no page offers it.

#### `POST authentication/password-tickets/` (forgot password)

Who may call: anyone.

- It becomes the third member of
  `AUTHENTICATION_ROUTES` (`api/request-auth.ts:43-47`),
  a change that list's comment calls
  security-sensitive.
- It gets its own arm in the dispatcher, beside the
  two doors (`api/api.ts:1343-1372`).

```
POST /api/authentication/password-tickets/
Operation-ID: <id>
{ "email": "<address>" }
```

| Outcome | Status | Body |
|---|---|---|
| any well-formed request | 202 (RFC 9110 §15.3.3) | fixed bytes, the same every time |
| no `email` string, or another key | 400 | `{ error }` |
| the per-client-address throttle or the forgot counter | 429 (RFC 6585 §4) | fixed |
| any verb but POST | 405 with `Allow: POST` (§15.5.6) | — |

- **The answer goes out before any read** (agent's
  call). The work then runs as a supervised task,
  logged with the request id and never the address:
  - normalize the address;
  - find its identity;
  - when it names a person identity with a live
    address, form and land, in one statement, the
    received pair (requester `SYSTEM_MEMBER_ID`) and
    the ticket;
  - send the mail;
  - log the outcome.
- Every path is logged, and none changes the answer. A
  removed address, a service identity, or no match
  lands nothing and sends nothing. The answer's timing
  cannot depend on the match, because nothing is read
  before it.
- An identity with no password (an invitee) gets the
  same link. That is how a lost invitation mail is
  recovered.
- **Throttle.** `isAuthThrottlePath`
  (`server/throttle.ts:12-18`) admits the new path, so
  it shares the five-per-minute limit per client
  address. Both that limit and the forgot counter are
  per process, under the existing KNOWN seam "Throttle
  is a global cap if `FA_TRUSTED_PROXY_HOPS` is wrong"
  (`ARCHITECTURE.md:939-941`).

#### Pages

- **`auth/index.html` gains a forgot-password mode**
  beside sign-in and sign-up. Its one field is the
  address. On the 202 it says, whatever the address:
  "If an account uses that address, a link to set a
  password is on its way." The SP-6 notice stays.
- **A new page, `auth/set-password.html`**, public
  like the sign-in page:
  - It reads the token, and the `name` hint, from the
    URL fragment, and replaces the history entry
    without them. A fragment is never sent with a
    request (RFC 3986 §3.5), so the token reaches no
    request log and no `Referer`.
  - It asks for a name when hinted, and for the
    password twice. It checks the minimum and the match
    before sending.
  - It calls `postPasswordSetting` and persists the
    session as sign-in does.
  - It navigates by the existing rule: an identity with
    no reachable organization goes to `invitations`,
    any other to the dashboard. Accept stays an
    explicit click on the invitations page (agent's
    call).
  - On a 401 it says: "This link is no longer valid.
    Ask for a new one." It links to the forgot-password
    mode.
- **The Members detail page** shows the address
  read-only.
- **The link** (agent's call): token in the fragment,
  origin from `FA_PUBLIC_ORIGIN`, never the request's
  `Host`.

  ```
  <FA_PUBLIC_ORIGIN>/auth/set-password.html#token=<token>[&name]
  ```

#### The provider adapter

The adapter is unit 2's last commit, after Stage 2,
and is never folded into Stage 1: a build that accepts
`FA_MAIL_TRANSPORT=provider` must already hold Stage
2's protections. It is one concern, the
file under `server/` and boot's acceptance of
`FA_MAIL_TRANSPORT=provider`. It is blocked on the
operator naming a vendor, not deferred. Its own Layer
1 test drives it against a stub HTTP server: one
message accepted, one refused, one timed out, each
mapped to `MailOutcome`, with attempts counted and the
key in no log line. Stages 1 and 2 are built while
the adapter waits.

**Stage 1's oracle:**

- Layer 1, red first:
  - **The takeover.** An organization admin PUTs a
    co-member's PII with a new address, then asks for
    a link to it. The PUT answers 409. The recording
    sender holds no message. The owner's view
    (`tests/fixtures/owner-pairs.ts`) holds no ticket
    naming the co-member.
  - The freeze, for each writer in the table:
    - the identity's own PII PUT that changes its
      address answers 409;
    - a co-member organization admin's PUT answers the
      same 409 body whether or not the new address is
      in use;
    - a PUT after a DELETE with a non-empty address
      answers 409, and with `''` it lands;
    - a PUT onto a service co-member with an address
      answers 409;
    - a members statement naming an existing identity
      id is refused and stores nothing.
  - Forgot password answers 202 with identical status,
    body, and header names for an address that names an
    identity and one that does not. The recording
    sender holds one message, for the first only, and
    the owner's view holds no pair for the second.
  - The link from the message sets the password: the
    new password signs in and the old one is refused.
  - A second redemption answers 401 and stores
    nothing. So does one at a `requestAt` past
    `expires_at`, and one of an earlier ticket after a
    later one was redeemed.
  - For an identity whose name is blank, the
    redemption without `name` answers 400; with it, the
    PII head carries the name and the new token's
    `name` claim equals it. For a named identity,
    `name` answers 400.
  - A redemption ends the identity's other session:
    its refresh and its token-exchange answer 401, and
    a code held from before the redemption mints
    nothing, while the new session refreshes and
    exchanges. The redemption's rows do not vary with
    the sessions that stand, and a session that rotates
    under it cannot refuse it (amended on Stage 1's
    review).
  - No column `fa_api` reads holds the token, and no
    served answer carries `authentication-info:
    secret=`.
  - A password shorter than the minimum answers 400
    and stores nothing.
  - The link's origin is `FA_PUBLIC_ORIGIN` whatever
    `Host` the request carried.
  - Boot refuses each missing or malformed mail name, a
    key given with `outbox:`, and, before the adapter
    commit, `provider`.
  - The forgot counter answers 429 past its limit for
    an address that names no one, as for one that does.
    `tests/http-throttle.test.ts` covers the new path's
    per-client-address limit.
  - `tests/fa-prefix.test.ts` lists the new names.
- Layer 2:
  - The sign-in page's forgot-password mode with a
    seeded address, the recorded link, the set-password
    page, and the landing page, with the fragment gone
    from `location`. A spent link shows the refusal and
    the way to ask again.
  - The Members detail page, opened by an organization
    admin for a co-member, offers no editable address;
    a save keeps the address unchanged.

#### As built (Stage 1's review)

Three things the review added, beyond the session
mechanism amended above.

- **An address has a mailbox's shape.** One shape,
  `isMailbox` (`shared/mailbox.ts`): exactly one `@`,
  a non-empty local part and domain, at most 254
  characters, and no whitespace, control character, or
  `, ; : < > " ( ) [ ] \`. Quoted local parts and
  domain literals are refused on purpose. It is judged
  at every gate that writes or accepts an address (the
  PII PUT, the members statement, the invitation POST,
  the forgot door, and `FA_MAIL_FROM`), never on the
  read of a stored row, and the seed's write passes the
  same gate. Before it, a stored address holding a
  newline reached a mail's `To` line. Stage 2's
  invitation judges it too.
- **A sign-in that does not finish after the password
  is set says so.** Where authorize answers 200 and the
  token door then refuses or faults, the page says
  "Your password was set, but sign-in did not finish.
  Sign in to continue." and links to sign-in. The
  password is set and the link is spent, so "try
  again" was false; and the words name no password,
  because of two live links redeemed at once the
  earlier password no longer stands.
- **A session ended elsewhere lands on sign-in.** A
  gated page whose boot meets the 401 at the refresh or
  at the exchange after it clears its session and goes
  to sign-in, with no fault shown; any other failure
  there is still shown as a fault. A public page whose
  exchange is refused renders signed out.
- **The sign-in page refuses only what it refused
  before, less the dot.** At sign-in the door judges no
  shape, so the page keeps its old pattern without the
  dot it asked of a domain: a person whose address was
  stored before the shape, or sits on a domain with no
  dot, still signs in. Forgot mode judges `isMailbox`,
  as its door does, and its 400 says so.

### Stage 2: an invitation to an address

#### The uniqueness guard

**The identity-creation hold.** The operator took this
pick; see "The operator's decisions" for the
claim-document alternatives. A new owner function in
the fence:

```sql
CREATE OR REPLACE FUNCTION fa_identity_creation_hold()
RETURNS SETOF uuid
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path FROM CURRENT
AS $$ SELECT id FROM fa_message_pairs
      WHERE path = '/migrations/' AND name = '0000-root'
      FOR UPDATE $$;
```

- **The model.** It is the organization locks'
  (`api/schema-postgres.ts:373-386`): `LANGUAGE sql`,
  owner-run, EXECUTE granted to `fa_api` and revoked
  from PUBLIC. The root row is the one row every
  ledger holds (`api/ledger-root.ts:19-20`).
- **What it costs.** It is a DDL change, so it rides
  the wipe and reseed.
- **What it stores.** Nothing. It needs no key, leaves
  no tombstone, is not coupled to the PII DELETE, and
  derives from the PII the ledger already holds.

**The store supports deciding under a lock.**

- **Flow writes do it today.** They open a readwrite
  transaction, take the organization share, read, judge
  the law, and land on that transaction
  (`api/routes.ts:1401-1426`, `:4428-4440`).
- **Roster writes do not decide under theirs.**
  `executeLedger` takes `fa_organization_row_for_update`
  and runs the statement with no read between
  (`api/backend-postgres.ts:264-301`, `:514-528`).
  Their counting checks read earlier, in a transaction
  of their own (`refuseLastAdmin`,
  `api/invitations-domain.ts:397-417`). That is the
  gap "The four counting checks close before their
  statement" names.

**So the invitation POST follows the flow shape:**

1. Open a readwrite transaction.
2. Take the creation hold.
3. Read the PII rows on the transaction's view (a
   nested read re-enters it) and decide: attach, or
   mint a new identity.
4. Land the statement on the same transaction
   (`landStateWrite`, the precedent at
   `api/routes.ts:4437`). `executeLedger` then takes the
   organization's update lock inside it (`:293-300`)
   before the statement.

**Lock order and contention.**

- The order is creation hold, then the organization
  row. No other writer takes the creation hold, so
  there is no cycle: flow writes take only the
  organization share, and roster writes only the
  organization update.
- Every invitation POST takes the hold, whether its
  address is new or not, and reads under it.
  - This serializes all invitations globally, which is
    acceptable at their volume.
  - It makes the read work equal on both paths, so the
    hold's wait is no timing oracle.
- A second invitation of one new address waits, re-reads,
  finds the first one's identity, and attaches.
  `statement_timeout` (30 s) bounds the wait.

**Backends.**

- The memory backend's transactions are already
  serial (`api/backend-memory.ts:53-61`), so its twin
  of the hold is a no-op (the twin of
  `holdOrganization`, `api/backend-buffer-tx.ts:431-441`).
- The SQLite backend on the `sqlite-backend` branch is
  unverified here.

**Cost.** One row lock, plus a full PII scan inside
the transaction. On the memory backend that scan
stalls every other operation for its length.
Measure it.

**Every address writer by the end of Stage 2:**

- the invitation, under the hold;
- the seed, the operator's, in one transaction.

The PII PUT is frozen (Stage 1). The members
statement's human kind is retired (below). So no two
live identities can hold one address on a ledger
seeded after the wipe.

#### `POST organizations/:id/invitations/`

Who may call: an organization admin of the path
organization, as today (`api/invitations-domain.ts:761-762`).
The body is unchanged: `{ email, at, expiresAt }`
(`:719-746`).

- **Before the transaction:**
  - validate and normalize the body;
  - check the invitation counter (429 past it, nothing
    landed).
- **In the transaction, under the hold:** find the
  identity whose live PII holds the address.
- **An address that names no identity.** The server
  mints the identity id, and one statement lands:
  - the received pair, whose requester is the
    organization admin;
  - `PUT /identities/<id>`, `{ id, kind: 'person' }`,
    a genesis;
  - `PUT /identities/<id>/pii`, `{ name: '', email,
    phone: '', bio: '' }`, a genesis. These are the
    house's existing absence markers, which the join
    already reads (`:521-526`). The person replaces the
    name at redemption;
  - the pending membership, as today (`:798-812`);
  - the ticket, its `expires_at` equal to the
    invitation's.
- **An address that names an identity.** Today's
  statement lands, plus a ticket only when that
  identity holds no live password. The mail is then a
  plain notice with a sign-in link
  (`<FA_PUBLIC_ORIGIN>/auth/`) instead of a
  set-password link.
- **After the commit:** send the mail, then land a
  delivery event in its own statement, then answer.

| Outcome | Status |
|---|---|
| landed | 201, the membership, `Location` the invitation, as today (`:807-811`) |
| a resend of a pending invitation's POST | the served head, as today (`:789-794`); no ticket and no mail |
| already accepted here, or another refused transition | 409, as today (`:795-797`) |
| the invitation counter | 429 |
| a malformed body | 400 |

The 404 for an unknown address is gone.

**As built** (the agent's calls where the text above is
silent; the operator may overrule each):

- **"Holds no live password" is the session's own
  rule.** A ticket rides unless the latest password
  head is unrevoked and its status is `set`
  (`holdsLivePassword`, the predicate of
  `isCurrentCredential` without the id). A head left
  `rotated` passes sign-in's password check and then
  fails the code exchange, so a notice would send that
  person to a sign-in that cannot finish. No product
  door writes `rotated` on a credential; an
  organization admin's PUT can.
- **Neither mail names the organization or the
  inviter.** An organization's name is an organization
  admin's text, and a mail that carried it to any
  address typed would make the product a relay for
  that text. The mail says an organization has invited
  the address; the person reads which one on the
  invitations page once signed in.
- **Every path reads the same.** For a new address the
  handler still reads the membership head and the
  credential heads, which find nothing, so the count of
  reads tells an organization admin nothing. What still
  differs is what the design accepts: the statement
  writes three more rows for a new address.
- **The loser of a race attaches.** Under the hold it
  reads again, finds the winner's identity, lands
  nothing, and starts over: its own pending membership,
  its own ticket, its own mail, 201 with the winner's
  `identity_id`. Three such turns answer 409 `the
  invitation contended; retry`.
- **The cap is spent before the statement.** A
  statement the ledger then refuses, or a second
  submit that finds the first one's pending
  invitation after a diverged turn, has spent one
  unit; the counter has no refund.
- **A sender that throws** answers 500 as Stage 1's
  seam has it. The invitation and its ticket stand, no
  event lands, and the bell still rings; Resend sends
  again.

**The invitations view joins no `invitee_name`**
(the agent's pick, which the operator took).
`identityKindJoin` joins the name only for the
memberships view (`accepted`, `removed`). For
`pending`, `declined`, and `revoked` it joins
`identity_kind` and `invitee_email`. Without this, a
name present for an existing identity and absent for a
new one is the 404's oracle by another door. The
address it joins is the live one, which the freeze
keeps equal to the one typed.

#### Delivery events and Resend

```
PUT /invitations/<membership-name>/deliveries/<id>
{ "at": "<requestAt>", "outcome": "sent" | "refused" | "unreachable" }
```

- The requester is the organization admin.
- The event holds no address, no token, and nothing
  that says whether the mail carried a ticket. A
  notice goes only to an identity with a live
  password, so recording which kind was sent would
  tell the organization admin that an account exists.
- "Not delivered" is derived from the latest event,
  never stored as a flag (agent's call). An invitation
  with no event reads as not delivered: the process
  stopped between the commit and the send.
- Forgot-password sends record no event, because no
  one could read it. Their outcome is logged.

```
POST /api/organizations/:id/invitations/:membership-id/deliveries/
If-Match: "<invitation head etag>"
Operation-ID: <id>
{ "at": "<RFC 3339>" }
```

Who may call: an organization admin of the path
organization. It mints a new ticket when the identity
holds no live password, sends a notice otherwise, and
lands the event. Earlier tickets stay valid to their
own expiry.

| Outcome | Status |
|---|---|
| sent or not, event landed | 201 (§15.3.2), the event, `Location` |
| the Resend counter | 429 |
| latch names an older head | 412 (§13.1.1) |
| no If-Match | 428 (RFC 6585 §3) |
| invitation not pending, or expired | 409 (§15.5.10) |
| foreign or absent membership name | 404; a foreign organization path, 403 |

**Every byte the organization admin is served, new
address against an existing identity with a
password:**

| Surface | Bytes | Equal? |
|---|---|---|
| Invitation POST answer | status 201, the membership keys, `Location` | yes; the identity id is fresh or long-lived, and its form does not differ |
| Invitations view (`pending`, `declined`, `revoked`) | the membership, `identity_kind` (`person`), `invitee_email` (the typed address, normalized) | yes |
| Delivery event | `at`, `outcome` | yes; the outcome is the provider's for that address |
| Resend answer | status 201, the event | yes |
| Invite dialog's report | the delivery outcome | yes |
| Bell | the membership's scoped notification, as today | yes |

Two residuals stay, named and not closed:

- **Timing.** On a new address the statement writes
  three more rows (identity, PII, ticket). Resend
  mints a ticket only when no password is live.
  Each costs a few row inserts and one sha256.
- **The pending invitation's own state.** An existing
  identity whose membership here was `declined`,
  `revoked`, or `removed` can answer 409 where a new
  address answers 201. That discloses only this
  organization's own history.

#### The members statement

- `validateMembershipCreateBody` refuses `kind:
  'human'` with 400 (`api/validators.ts:1984-2104`).
- `memberGeneses` keeps the AI and service kinds
  (`api/invitations-domain.ts:950-990`).
- `postHumanMemberCreation` and the Members page's
  human form go. Invite is how a person joins: an
  address only, with no profile, which "The membership
  profile" moves to the membership anyway.
- `InvitationOutcome` loses `no-identity`
  (`client/invitations.ts:180-183`;
  `web-app/members/index.ts:569-574`).
- The invite dialog reports the delivery outcome.
- The Organization page's sent list
  (`web-app/organization/index.ts:342`, `:503`) shows
  the address without a name, the latest delivery, and
  Resend.

**Stage 2's oracle:**

- Layer 1, red first:
  - An invitation to a new address lands, in one
    statement, an identity, an address-only PII, a
    pending membership, and a ticket. The recording
    sender holds a set-password link with the `name`
    hint. That link with a name, then sign-in, then
    Accept makes a member whose name the roster shows.
  - An invitation to an existing identity with a
    password lands no ticket and sends a notice.
    Without a password, it lands a ticket.
  - **Every surface in the table above** is
    byte-equal, apart from ids, `Date`, `request-id`,
    etag, and stamps, between an invitation to a new
    address and one to an existing identity with a
    password. That covers the POST answer, the
    invitations view in each of its states, the
    delivery event, Resend's answer, and the client
    view the invite dialog reports from.
  - A resent POST lands nothing and sends nothing.
  - A members statement with `kind: 'human'` answers
    400.
  - A refused send lands a `refused` event. Resend
    mints a ticket and lands an event. On an accepted
    invitation it answers 409.
  - The invitation counter answers 429 per
    organization and address, and a forgot-password
    flood for that address does not move it. The Resend
    counter answers 429 per invitation.
- `./bin/test postgres`, red first:
  - Two invitations of one new address, from two
    organizations, race. One identity lands, and both
    answer 201.
  - `fa_identity_creation_hold` holds the root row
    until its transaction ends, and `fa_api` can call
    it and nothing else new.
- Layer 2: on the Members page, Invite a new address,
  then follow the recorded link: a name and a password
  on the set-password page, then invitations, then
  Accept, then the dashboard, with the name in the
  sidebar. The Organization page's sent list shows the
  address, no name, and Resend.

## How it lands

AGENTS.md `## Commit` and `## Worktrees` govern. The
branch is squashed to one feature commit per stage,
and the operator merges a finished unit with
`git merge --no-ff` when they ask.

**Unit 1: Stage 0.**

- It may merge first, by a `--no-ff` merge of the
  branch at Stage 0's commit.
- It deploys safely alone: it mails nothing, adds no
  env, and fixes a standing lockout. Its deploy
  carries a wipe and reseed (see "The operator's
  decisions").
- The branch then rebases onto master.

**Unit 2: Stages 1 and 2.**

- Each is built and green at Layers 1 and 2 against
  the outbox and the recording sender. They rest on
  the branch until the provider adapter, the unit's
  third and last commit, lands on top of Stage 2. The
  vendor gates the merge, not the build.
- Stage 1 never merges or deploys without Stage 2. A
  shadowing duplicate from the members statement
  becomes a substitution once forgot password exists,
  and Stage 2 removes that statement's human kind.
- The unit's deploy carries a wipe and reseed: Stage
  2's fence function is DDL.
- A build of the branch before the adapter commit
  refuses `FA_MAIL_TRANSPORT=provider`, so it cannot
  run in production by accident.

## What a link leaves behind

| Link | What stays in the ledger |
|---|---|
| Abandoned or expired (invitation) | the identity, the address-only PII, the expired pending membership, the unspent ticket head, the delivery events, and the POST pair whose fenced request body holds the address |
| Abandoned or expired (forgot) | the ticket head, and the received pair whose fenced request body holds the address |
| Spent | the ticket's DELETE head; the credential pair with its verifier line; the PII successor, when the person named themself; the code document, spent later by the grant; the redemption pair, whose fenced request secrets hold the spent token and the password. No token document is written |
| Superseded | the ticket's PUT head, invalid by derivation |

**Each copy of an address, and what removal reaches:**

| Copy | What removal reaches |
|---|---|
| The PII document | A DELETE hides every earlier version from `fa_api` (`SCHEMA.md:264-271`). |
| The invitation POST's request body, and the forgot request's body | Owner-only, never removed, under "Physical PII erasure — waits on its trigger". The message-plane spec already lists the invitation's address there (`docs/superpowers/specs/2026-09-23-message-plane-design.md:870-876`). |
| The provider's records | Outside our reach. Their retention is stated once the vendor is named. |
| An outbox | On the operator's machine, in development and `--local` only. |
| Logs, delivery events, tickets, and the creation hold | Hold none. |

**One gap is new under A.** An invitee who never
signed in has an address-only PII that no product
route can remove.

- The person never signed in.
- The identity fence refuses an organization admin,
  because the identity holds no accepted seat in that
  organization (`api/api.ts:808-837`;
  `api/memberships.ts:275-289`).

It is filed as a new TODO entry, not closed here.

## What changes on shipping

**TODO.md**, each entry cited by its title:

- "A person's first sign-in" leaves when unit 2
  ships, by the close protocol.
- "A person identity is created only by its person"
  becomes:

  > A person identity is created only by its person,
  > or by an invitation granted to its address, which
  > its person names at first sign-in. Retire
  > `POST identities/`'s `kind: 'person'` with SP-6;
  > SP-6 decides the route and the status. Until then
  > an organization admin's `POST identities/` with a
  > person body mints an orphan no view lists.
  > Rank: 2 · II · C1

- "SP-6 sign-up" loses its stale cite
  (`web-app/auth/index.ts:642-655`; the stub is at
  `:595-606` today), and cites the sign-up branch by
  its comment instead. SP-6 reuses the ticket and the
  mail seam to verify a stranger's address.
- "Physical PII erasure — waits on its trigger" gains
  the forgot request's body and the provider's copy.
- "Delete a pending invitation after `expires_at`"
  gains the identity and PII that an expired
  invitation to a new address leaves.
- "The four counting checks close before their
  statement" no longer counts "two invitations of one
  email" for a new address, since the creation hold
  pins that race. The invitation now decides under a
  lock, which is the model that entry's other checks
  can follow.
- "Unify the three member kinds" loses the human
  creation op.
- "The membership profile" notes that a person no
  longer gets a profile at creation.
- This entry's own stale cites go with it: `:500-531`,
  now `api/invitations-domain.ts:500-531`; and
  `:2458`, now `api/mock-data/seed-message-pairs.ts:2423`.
- New entries:
  - "A verified change of a person's address". The
    ticket and the mail seam carry it, and it restores
    sign-in after a PII DELETE.
  - "No route removes the PII of an invitee who never
    signed in."
  - "A client chooses an invitation's lifetime, and so
    its ticket's": `invitationFields` checks only that
    `expiresAt` is after `at` (`:737-744`). After
    decision 9's cap it is "An invitation's ticket
    outlives a revoke, a decline, or a password set
    beside it".
  - "Cap mail per organization, and handle bounces."

**Docs:**

- `ARCHITECTURE.md`:
  - required env (`:49-52`) gains the mail names;
  - `## Tenancy` and `## Identity and memberships` say
    that an invitation creates an identity, that the
    address is frozen, that the invitations view joins
    no name, and how deliveries work;
  - the KNOWN seams "A raw dump still has verbatim auth
    messages" and the throttle seam name set-password
    and the mail caps.
- `SCHEMA.md`:
  - `## Secrets`: tickets are named by hash and hold no
    token, and the wire credential PUT is revocation
    only;
  - `## The fence`: the creation hold, the fourth
    definer function.
- `API.md`:
  - the bearer-exempt set (`:120-131`) gains
    `authentication/password-tickets/`;
  - dispatch gains its arm;
  - conditional classes gain the deliveries POST
    (`in-order`).
- `AGENTS.md` `### Required env is never logged`
  (`:838-848`): the new names.
- `TEST-PLAN.md`:
  - A2's page count goes from 25 HTML page files
    (`:784`) to 26;
  - new B cases for forgot password and set-password;
  - the members, Members detail, and organization
    invitation cases.
- `README.md`'s env line.

## Left to the builder

- File names for the mail interface, the provider
  adapter, and the outbox sender; the mail value's
  shape; and how the drain and tests await the
  supervisor.
- The constants: attempt timeout and backoff, and each
  counter's limit and window.
- The text of each mail and page string beyond the
  ones fixed above.
- How the invite dialog learns the delivery outcome: a
  read of the latest event, or a composed answer.
- How the derive carries a head's `response_at` to
  `currentPasswordCredential`. Settled at Stage 0:
  `CredentialHead.landedAt`.
- How the redemption statement lands: hand-formed
  pairs through `runWrite`, or `StateSibling` with
  response lines.
- How `--local` mounts its outbox, and where
  `./bin/develop` puts its outbox.
- The page registry entry for `auth/set-password.html`
  and its stylesheet bundle.
- Whether the seed prints a set-password link for a
  seeded identity without a password, for the walk.

## The operator's decisions

The operator approved this design on 2026-12-05 and
took the pick on items 2 to 12, so each "Pick" below
is a decision. Item 1 was settled on 2026-12-06, with
item 13 and item 9's cap.
Most build-changing first. Items marked *new* or
*reworked* changed between the first draft and the
one approved.

1. **The mail vendor and sending domain** (*reworked*).
   No pick. **It gates the merge of Stages 1 and 2**,
   not their build: the provider adapter is unit 2's
   last commit, after Stage 2, and nothing else waits on
   it. It turns
   on:
   - an HTTP API, through platform `fetch`, against
     SMTP, which needs a TCP client and so a
     dependency;
   - deliverability, and the SPF, DKIM, and DMARC
     records on the sending domain, which are DNS
     outside the tree;
   - where addresses are processed, and a data
     processing agreement, since every address goes to
     the processor;
   - a key that can be scoped to sending;
   - the provider's retention window;
   - bounce handling, by webhook or polling;
   - cost.

   Pick (the operator, 2026-12-06): **configurable,
   through `FA_` variables.** No vendor is named in
   the tree's configuration; the operator picks one at
   deploy. `FA_MAIL_TRANSPORT=provider:<vendor>` names
   one of the vendors the adapter knows, `FA_MAIL_FROM`
   the sending address and so the sending domain, and
   `FA_MAIL_API_KEY` that vendor's key. The adapter
   speaks each vendor's HTTPS API through platform
   `fetch`, so no dependency; which vendors it knows is
   the agent's call, each one an entry of its own. The
   domain's SPF, DKIM, and DMARC, the data processing
   agreement, and the vendor's retention window are the
   operator's, outside the tree.
2. **The uniqueness guard** (*reworked*). Options:
   - **(a) the identity-creation hold.** A new owner
     function, a DDL change that rides the wipe. It
     stores nothing, needs no key, leaves no
     tombstone, and is not coupled to the PII DELETE.
     It serializes every invitation globally and scans
     the PII under the lock.
   - **(b) a keyed claim document,** an HMAC of the
     address under a new required secret,
     `FA_EMAIL_CLAIM_KEY`.
     - `serve` and the `seed` verb both need the key,
       which means compose's seed service and the
       Render owner job too.
     - A key mismatch between the serving process and
       the owner's seed silently turns uniqueness off.
       So it also needs a proof: a seeded document
       holding an HMAC of a fixed string, read at boot,
       with boot refusing a mismatch.
     - The claim's DELETE must ride every PII DELETE.
     - A removed address stays a keyed tombstone name.
       That defeats a dump or an injected query, not
       the serving process.
   - **(c) a plain sha256 claim.** No key, but every
     removed address stays testable by a dictionary
     against its visible tombstone, forever. That is
     against the fence's rule that `fa_api` reads no
     removed PII.

   Pick: (a). The store already decides under a lock
   for flows, the wipe ships anyway, and (a) is the
   only option that keeps no second copy of an
   address's identity.
3. **Wipe and reseed on ship** (*new*). The house's
   only upgrade path is a wipe and reseed
   (`ARCHITECTURE.md:488-490`), and every live database
   was wiped and reseeded on 2026-12-02
   (`SCHEMA.md:293-295`). Options:
   - **(a)** the units that change what stored data
     means ship with a wipe and reseed, and the design
     carries no tolerance for an older ledger.
     - Stage 0 needs it: a stored mixed-case address
       would stop matching, and a stored future-dated
       wire credential would change rank.
     - Unit 2 needs it: the creation hold is DDL, and a
       duplicate address left in a live ledger would
       become a substitution once forgot password
       exists.
   - **(b)** a live ledger survives. That adds
     normalization on both sides of every compare, a
     search for duplicates before deploy, and a test
     for each.

   Pick: (a). "Operable" still describes a pilot
   tenant's data as not yet existing, so a wipe loses
   no tenant's data (unverified against the live
   databases).
4. **Who names an invited person** (*new*). Options:
   - (a) the person, on the set-password page, landed
     by the redemption statement;
   - (b) blank until an organization admin edits the
     Members detail page. The token's `name` claim is
     then `''` (`nameFor`,
     `api/authentication.ts:368-386`), and the
     invitations and memberships joins omit the name
     (`api/invitations-domain.ts:521-523`). How the
     roster, the sidebar chip, and the name resolver
     render a missing name is unverified;
   - (c) the organization admin types it in the Invite
     dialog. The organization admin then speaks for the
     person again, and a name shown or not before
     acceptance reopens the name oracle's question.

   Pick: (a), as designed in "The person names
   themself".
5. **No address editing until a verified change
   ships** (*reworked*). Leaving the address editable
   with a uniqueness refusal, or editable without one,
   reopens the takeover once a link exists, so neither
   is an option. What stays open is whether the
   operator accepts that the Members detail page, and
   a person for themself, cannot change an address
   until "A verified change of a person's address"
   ships, and that a PII DELETE ends sign-in until
   then. Pick: accept.
6. **The current password credential by ledger order,
   in Stage 0.** Pick: yes, with the wire PUT narrowed
   to revocation.
   - Ledger order alone does not end the lockout: a
     later wire `set` still lands with no verifier.
   - Revocation alone leaves a future-dated revocation
     outranking every later set, so Stage 1's own
     oracle, "the new password signs in", fails against
     it.
7. **The invitations view drops `invitee_name`.** Pick:
   drop it in `pending`, `declined`, and `revoked`,
   inside Stage 2. Stage 2 otherwise cannot claim to
   close the oracle, and its byte table shows nothing
   else differs.
8. **The new password in plaintext in the set-password
   request's secrets.** Options:
   - accept it under the KNOWN seam "A raw dump still
     has verbatim auth messages";
   - store this route's request without its secrets.

   Pick: accept, as sign-in already does.
9. **Ticket lifetimes.** Pick:
   - an invitation's ticket expires with its
     invitation, and lives at most 14 days, a named
     constant (the operator, 2026-12-06: its
     `expires_at` is the earlier of the invitation's
     and the request's moment plus 14 days, at the
     invitation POST and at Resend; the invitation's
     own expiry is unchanged, because a client chooses
     it and only the ticket sets a password);
   - a forgot-password ticket lives 60 minutes, a named
     constant.
10. **Forgot password ends the identity's other
    sessions.** Pick: yes. A session names the password
    credential it was born from, and the redemption's
    new credential ends every session that names
    another (the mechanism amended on Stage 1's review;
    as approved, the redemption revoked the identity's
    live refresh chains in its own statement, which the
    review proved does not hold). The logout-everywhere
    stamp cannot be used: it fails closed for its whole
    second and would end the session the redemption
    itself mints.
11. **The canonical link origin.** Pick:
    `https://fusionangle.com` through
    `FA_PUBLIC_ORIGIN`, never the request's `Host`.
12. **The server's minimum for a new password.** Pick:
    15 characters (NIST SP 800-63B-4, single factor),
    at the gate, for passwords set from here on.
    Existing verifiers are untouched. The sign-in
    page's 6-character check (B8) stays for sign-in.
13. **An identity's kind does not change** (*new*, the
    operator, 2026-12-06). A PUT on an identity that
    names a kind other than the stored one is refused,
    and lands nothing. The weakness predates this
    design (TODO.md "An identity's kind can be
    changed"): an organization admin who made a
    co-member a service could register keys on that
    identity and take a `client_credentials` token in
    the person's name, with their roles in every
    organization; and a session that names no
    credential is honored only for a service. The fix
    rides unit 2 as its own commit, after Stage 2 and
    before the adapter, and closes that entry.
