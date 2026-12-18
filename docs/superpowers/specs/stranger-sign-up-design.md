# Stranger sign-up

**Status:** approved, on conditions that this revision
meets.

| Part | Approved by |
|---|---|
| the five steps in [Intent](#intent), and that sign-up mail is limited | the operator |
| three mail streams, `sign-up`, `invitation`, and `password-reset`, named by three environment variables | the operator |
| the architecture in outline: the link that stores nothing, completing an invited person, the redemption on `authorize` | the coordinator |
| that an organization admin edits every member's name, phone, and bio, a member of another organization included | the operator |
| what else an organization admin may write of such a member: the three questions under [who may change a person's documents](#who-may-change-a-persons-documents) | open with the operator; built with each answered no |
| the signing key's length, [who a client is](#who-a-client-is), the write budget, the young organizations' total, and the name rule widened to people's names | the master session, under the operator's delegation |
| that a sign-out stamp counts no later than it landed, plus the allowance | the master session, under the operator's delegation |
| that a person's phone and bio are bounded | the master session, under the operator's delegation |
| that a shared member's token documents and provider links stay the identity's own, whatever the operator answers | the master session, under the operator's delegation |

Every choice not in the table is the agent's, with its
reason beside it.

**Slug:** `stranger-sign-up`. It names the branch, the
worktree, this spec, and the plan
(`docs/superpowers/plans/stranger-sign-up.md`).

**Base:** master `573bd1363`. Every `path:line` below was
read there. The sibling unit `rough-edges` lands first and
this branch rebases onto it, so find a moved line by the
name beside it.

## Intent

A stranger gets an account and an organization without
the operator's help. The operator's words:

1. A stranger clicks Sign Up and enters their email
   address.
2. The page gives the same reply whether or not that
   address has an account, so nobody can use it to find
   out who is registered.
3. They get an email with a link. An address that already
   has an account gets a "you already have one" email
   instead.
4. The link lets them set a password and give their name
   and their organization's name.
5. They land in their new, empty organization as its
   admin. Nothing is created before step 4.

It needs limits on how many sign-up emails can be sent,
since anyone could use the form to email other people.

### Non-goals

- An existing person creating a second organization.
- Billing, and enforcing the seat, project, and idea
  limits an organization shows.
- Deleting or suspending an organization.
- Passkey, provider, and OIDC ceremonies.
- Bounce handling.
- A CAPTCHA, or any new dependency.

### Anti-goals

The work fails, whatever else works, if it ships any of
these:

- **An enumeration oracle.** Any status, header, body, or
  time an asker can observe that depends on whether an
  address has an account.
- **A stranger's address at rest.** Any row, log line, or
  error holding an address nobody has proved they own.
- **Half an account.** An identity with no organization,
  or an organization with no organization admin.
- **Two accounts for one address.**
- **A way to turn off other mail.** Sign-up's limits must
  never refuse an invitation, a Resend, or a forgotten
  password, and abuse of invitations must never stop a
  password reset.
- **A way to take or end someone else's account.** Being an
  organization admin, which any stranger now can be, gives
  the power to edit a member's name, phone, and bio. The
  operator ruled so. Over a member who also belongs
  elsewhere it must give no other power.

## What exists

- The landing button links to its own page
  (`web-app/landing/index.ts:46-49`), pinned by
  `tests/landing-hero.test.ts:237`.
- The sign-in page has a stub sign-up mode: a notice, a
  password field, and an optional company field. Its
  submit sends nothing (`web-app/auth/index.ts`). Only
  `?mode=forgot` opens a mode by link.
- Forgot password is the pattern to copy. It answers 202
  `{}` before it reads anything, and the work that may
  mail runs after the answer, supervised
  (`api/forgot-password.ts:100-135`).
- The set-password redemption is the other pattern:
  `POST authentication/authorize` with `method:
  'set-password'`, the mailed token as the Basic user-id,
  one statement, then the code grant
  (`authorizeSetPassword`, `api/authentication.ts`).
- The identity-creation hold serializes every request that
  creates an identity for an address
  (`postOrganizationInvitation`,
  `api/invitations-domain.ts:1296`).
- No request creates an organization. The fence already
  allows it: a statement that PUTs an organization's
  document may seat members in it
  (`ownOrganizationDocumentsOf`,
  `api/organization-hold.ts`; `executeLedger`,
  `api/backend-postgres.ts:264-310`).
- Every mail leaves on Postmark's default stream
  (`server/mail-provider.ts:45`), so one pause stops all.
- An organization admin may change or delete a co-member's
  documents under `identities/:id`
  (`api/request-auth.ts:169`, `api/api.ts:808`). Today
  every organization admin was made by the operator. After
  this unit any stranger is one.

## Approaches

### The link

**A. A signed, expiring link that stores nothing (the
pick).** The link carries the address, an expiry, and a
random id, signed by a key only the server holds. Nothing
is written when a stranger asks. The redemption writes one
"used" document named by the random id, in the same
statement as the account, so the ledger's own latch makes
the link single-use. A replay finds the document and is
refused.

- For: the ledger only appends, so an address written
  there is there for good. Here an unproved address is
  never written.
- Against: no one can revoke a link before it expires,
  short of rotating the signing key, which ends every
  session too. The link lives a day and creates only an
  account at an address whose mailbox it was sent to, so
  that is accepted.

**B. A stored ticket holding the address.** It is made
single-use as a password ticket is: the redemption DELETEs
it in order on the head it read. Refused: every address
anyone types into a public form would rest in the ledger
for good, readable by the owner, and no person exists who
could ask for its removal.

**C. A stored ticket holding a digest of the address.**
Refused: the address space is small enough to guess, so a
digest of one is the address to anyone patient. The link
would still have to carry the address, so the row would
add only a revocation nobody asked for.

### An address with an identity but no account

An invitation to a new address creates a person with no
name, no password, and no accepted seat. What should
sign-up do for that address?

**A. Mail the sign-up link, and complete that person (the
pick).** The redemption names the person, sets the
password, and gives them an organization. No second
identity is made. Their pending invitation stays, and
they can answer it.

**B. Mail "you already have an account".** Refused. They
do not have one, so the mail would be false. It would also
let any organization admin keep an address from signing up
by inviting it first.

**C. Create a second person at the address.** Refused:
sign-in finds a person by address, so one address must
name one person.

### The redemption's route

**A. `POST authentication/authorize` with `method:
'sign-up'` (the pick).** It answers a code as the other
methods do, and the page then signs in with the code it
already knows how to spend. The address, password, and
token stay on the credential line, which the store fences.

**B. `POST organizations/`.** Refused. The caller has no
bearer token, so a second door would need its own
exemption, its own throttle entry, and its own way to
start a session.

### The client's address

Every per-client limit needs to know who is asking. Today
`clientAddress` (`server/throttle.ts`) believes a proxy
only when the socket's peer is on an exact list,
`FA_TRUSTED_PROXY_HOPS`.

**A. One header the platform's edge always writes (the
pick).** Render serves through Cloudflare, which sets
`CF-Connecting-IP` to the address that connected to it. I
asked production's `/status` twice on 2026-12-17. A plain
request answered 200, with `server: cloudflare` and
`x-render-origin-server: Render`. The same request with a
forged `CF-Connecting-IP` was refused by the edge: 403,
`error code: 1000`, which Cloudflare's documentation lists
for a request that carries that header. So a client cannot
choose its own.

**B. Keep the list and read the last `X-Forwarded-For`
entry.** Refused. The proxies' addresses are not
published and change, so the list cannot be kept right.
Wrong, it fails silently: every visitor becomes one
client.

**C. Count entries of `X-Forwarded-For` from the right.**
Refused. It needs the number of proxies in front, which is
also unpublished, and Render appends to whatever the
client sent.

**D. `True-Client-IP`.** Refused. Cloudflare says a
client can set it.

## Design

### Words

- **Account.** An address has an account when a person
  holds it who has ever had a password credential, revoked
  or not, or who holds an accepted seat. An address held
  by a service has one too, so sign-up never touches it.
- **Unclaimed.** An address held by a person who has
  neither. An invitation made that person, and nobody has
  ever signed in as them.
- **Free.** An address no live PII holds. A person who
  removed their PII freed theirs.

### The door

```
POST /api/authentication/sign-ups/
Operation-ID: <id>
{ "email": "<address>" }
```

| Request | Answer |
|---|---|
| well formed | 202 `{}` |
| body is not one mailbox address | 400, fixed words |
| body is over 4 KiB | 413 |
| past the limit for the address, or for the client | 429 |
| past the limit for all sign-up mail | 503 |
| any verb but POST | 405, `Allow: POST` |

The door is `receiveSignUpRequest` in a new file,
`api/sign-up-request.ts`. It validates the body, asks the
two counters together, hands the work to the supervisor,
and answers. It awaits nothing, so it reads nothing before
it answers. It takes forgot password's body check
(`requestedAddressOf`) and its fixed words, so the two
doors refuse the same bodies in the same bytes.

The work, after the answer, reads which kind of address
it was given and sends exactly one mail:

| Address | Mail |
|---|---|
| free or unclaimed | the sign-up link |
| has an account | the notice, with the sign-in and forgot-password links |

Neither path writes a row. The log line is `sign-up
request`, with the request id, which mail was sent, and
the sender's outcome. It never holds the address, the
token, or the link.

**Why the answer gives nothing away.** Status and body are
fixed before any read. The 429 counts asks for an address
whether or not it has an account, and the 503 does not
look at the address. Both address kinds cost one mail, so
the work after the answer is closer to even than forgot
password's, which sends nothing to an unknown address.

The route joins `AUTHENTICATION_ROUTES`
(`api/request-auth.ts`), so it needs no bearer and takes
the existing five-a-minute throttle. A browser on another
site cannot post to it: the required `Operation-ID` header
forces a preflight, and the API answers none.

### The link

```
<origin>/auth/set-password.html#sign-up=<token>
```

The token is a JWT (RFC 7519), HS256:

```
header  { "alg": "HS256", "typ": "sign-up+jwt" }
claims  { "aud": "fusion-angle-sign-up",
          "email": "<normalized address>",
          "exp": <NumericDate>, "jti": "<identifier>" }
```

- **Its own key.** The signing key is derived from
  `FA_JWT_HMAC_SIGNING_KEY` with HKDF-SHA-256 (RFC 5869),
  through WebCrypto, under the info string `fusion-angle
  sign-up link`. A sign-up token therefore never verifies
  as an access token, nor an access token as a sign-up
  token. The `typ` and `aud` say the same again (RFC 8725
  §3.11, §3.12). The link needs no environment variable of
  its own.
- **A key worth deriving from.** Boot refuses an
  `FA_JWT_HMAC_SIGNING_KEY` under 32 bytes of UTF-8 (RFC
  7518 §3.2 asks HS256 for a key as long as its hash). A
  stranger now holds signed tokens to guess against.
  Production's has 64 characters.
- **No algorithm choice.** The verifier compares the header
  segment with the one constant it mints. It never reads
  `alg` from a token (RFC 8725 §3.1).
- **The order.** Shape, then signature (`subtle.verify`,
  constant time), then claims, then expiry. No database
  read happens before the signature holds.
- **Twenty-four hours** (`SIGN_UP_LINK_LIFETIME_SECONDS`).
  A person may ask on a phone and finish at a desk. It
  equals the address limit's window, so someone who has
  used all their asks still holds a live link.
- The token travels in the fragment, which browsers send
  to no server, and holds no colon, so it fits the Basic
  user-id (RFC 7617 §2).

Minting, verifying, and the "used" document live in a new
file, `api/sign-up-links.ts`, beside
`api/password-tickets.ts` in kind.

### The redemption

```
POST /api/authentication/authorize
Authorization: Basic <token>:<new password>
Operation-ID: <id>
{ "method": "sign-up",
  "client_id": "web-app",
  "code_challenge": "…", "code_challenge_method": "S256",
  "name": "Ada Lovelace",
  "organization_name": "Analytical Engines" }
```

It is judged in this order:

1. The request alone, 400: the challenge, the client, the
   password's length, the person's name, and the
   organization's name ([Names](#names)). None of these
   says anything about a link, because none has been read.
2. The token, 401: malformed, bad signature, or expired.
3. The ledger, 401: the link is used, or the address has
   an account.

Every 401 is sign-in's own, `{"error":"invalid_grant"}`,
byte for byte. The reason is logged and never answered.
The page offers both ways on from there: sign in, or ask
again.

The password is hashed once, outside any transaction. Each
attempt then reads the address again, forms its rows, and
lands them in one transaction that first takes the
identity-creation hold and reads again who holds the
address. An attempt that finds a different holder, or
whose statement goes stale, lands nothing and starts
again. After three, the answer is 409 `sign-up contended`,
and the link still works.

One statement, all or nothing:

| Row | Free | Unclaimed |
|---|---|---|
| the received request, asked by the new person | yes | yes |
| the password credential, its verifier in the fenced column | genesis | genesis |
| the authorization code, naming that credential | genesis | genesis |
| `/authentication/sign-up-links/<jti>` `{ exp }`, the used mark | genesis | genesis |
| the identity, `{ kind: 'person' }` | genesis | none, it exists |
| the PII: the name, and the link's address | genesis | in order on the head read |
| the organization | genesis | genesis |
| the membership, `accepted`, `admin` | genesis | genesis |
| the default-organization document, naming the new organization | genesis | genesis |

Nine rows for a free address, eight for an unclaimed one.
An unclaimed person has no default-organization document:
only they may write it, and they have never signed in.

**Races.**

- *Two redemptions of one link.* The used mark lands once.
  The loser's next attempt reads it and answers 401.
- *Two links for one address.* The hold puts them in
  order. The loser re-reads, finds an account, and answers
  401. One account exists.
- *A redemption and an invitation to the same address.* The
  hold orders them. If the invitation is first, the
  redemption completes the person it made. If the
  redemption is first, the invitation attaches to that
  person, as it does to any other.
- *A redemption and the same person's invitation link.*
  Both write the nameless person's PII in order on one
  head, so one goes stale and re-reads. Each then finds
  the other's credential and answers 401. The person has
  one password, and an organization only if the sign-up
  won.

**Single use, and why the mark exists.** The account
itself would stop most replays. It would not stop one
after the person removed their PII within the link's day,
which would quietly create a second account. The mark
does, and it is the ledger's latch, not a read. It
follows the spent-assertion document
(`ASSERTION_JTIS_PATH`, `api/authentication.ts:1463`). It
holds no address and no identity.

**Rights.** `fa_api` already has what it needs: INSERT on
the table, SELECT on the visible columns, and EXECUTE on
the hold functions. The DDL and the fence do not change,
so the deploy needs no wipe.

### Which organization is the default

The one they just named. The redemption writes the
document that says so, the one the person's own default
choice writes (`/identities/<id>/default-organization/`).

A person without that document gets their earliest accepted
seat (`primaryMembershipOrganization`,
`api/authentication.ts:518`), and "earliest" reads the
membership's `at`, which the caller supplies. I had an
organization admin remove a seeded member and seat them
again dated 2001: it answered 200 and stored that date. So
a stranger could become where an existing company's
employee lands.

**A seat's date never moves back.** In
`membershipTransition` (`api/memberships.ts:208`), which
every move passes:

- a move dated before the head it follows lands with the
  head's date;
- a retype keeps the date its seat began with.

So no seat is dated before its person accepted it, and no
organization admin can put theirs before another's.

The review asked that an earlier date be refused. I carry
it forward, for two reasons. A member chooses the date of
their own acceptance, and nothing bounds it, so one who
accepted with a date in 2099 could never be removed. And a
browser sends its own clock, so a person whose clock is
behind the inviter's could not accept. The retype's half is
not in the request either: without it, an employer who
promoted someone would date their seat after a stranger's
that they had accepted meanwhile, and move them there.

**The server says where a person lands.** The web app kept
its own copy of that rule, and a worse one: with no saved
choice and no default document, it took the organization
with the lowest id, which a stranger can arrange by signing
up. Now a token exchange that names no organization is
scoped to `identityDefaultOrganization`, and refused,
minting nothing, to a person with no seat. The browser
names an organization only when its saved choice, or in
recovery the request's own, is still a seat; otherwise it
names none and reads its organization from the token.

TODO.md:2361 asks that every person's genesis create a
personal organization, an invited person's included, and
leaves the default open. This unit ships the sign-up half
and answers its default as above. The invitation's half
stays in TODO.md: an invited person did not ask for an
organization, and for them it would be the wrong default.

### The organization's document

| Field | Value at sign-up | Why |
|---|---|---|
| `name` | what they typed, trimmed | |
| `domain` | `''` | Guessing it from the address would call `gmail.com` someone's domain. They can edit it. |
| `next_billing` | `''` | Nothing is billed. A made-up date would tell a customer they are about to be charged. |
| `seats`, `projects_limit`, `ideas_limit` | 200, 50, 1000 | The seed's numbers. They are only displayed. |

`next_billing` must accept `''`, which a timestamp field
does not today. **This is a named compromise.** An absent
date is better modelled as an absent field than as an
empty one. The house writes `''` for absent text (`phone`,
`bio`), every reader of this document expects every key,
and billing is a non-goal, so this unit follows the
precedent. The work that adds billing should model it
properly. The page shows the dash it shows for every
absent value.

The three limits move from the mock seed's constants to
`shared/organization-limits.ts`, so the seed and sign-up
read one source.

### Names

`shared/text-rules.ts` holds one rule for every name, a
person's, an organization's, an AI member's, and a service
member's, and `displayNameOf` applies it to the trimmed
text and answers the trimmed name or nothing. A name is 1
to 100 characters, on one line, with at least one visible
character, and with no control or format character.

| Door | What changes |
|---|---|
| sign-up | both names, judged before the link |
| `PUT organizations/:id` | a changed name is judged, and stored trimmed |
| `PUT identities/:id/pii` | a changed name is judged, and stored trimmed. A person not yet named keeps `''`, and spaces alone store it; a name once set is edited, never emptied |
| the set-password link | the first name a person gives |
| the door that adds an AI or a service member | its name |
| `PUT organizations/:id/ai-agents/:id`, `PUT organizations/:id/services/:id` | a changed name is judged, and stored trimmed |

Every name is shown to people who did not write it: the
roster, a claim, an event. Format characters include the
bidirectional overrides, which can reverse the text around
a name, and the invisible ones. A stored name is never
re-judged on a read, and a write that keeps the name its
document holds lands, so nothing already stored can fail
or block an edit of the rest. Storing the trimmed text
follows the address, which the same PUT stores lowercased.

A refusal is 400 with the rule's words, and the pages say
them: the member form and the Organization page read the
server's reason through `refusalWordOf` and `sentenceOf`
(`web-app/app/error-helpers.ts`).

**A phone and a bio.** They enter beside the name, in the
same PUT, and are bounded too, since they are the one write
an organization admin of another organization keeps over a
shared member
([who may change a person's documents](#who-may-change-a-persons-documents)).
A phone is empty, or at most 40 characters
(`PHONE_MAX_LENGTH`) on one line with no formatting
character. A bio is empty, or at most 2,000 characters
(`BIO_MAX_LENGTH`) with no formatting character, line feeds
allowed. Both are stored trimmed, and, as for a name, only
a changed value is judged. The refusals are
`PHONE_REFUSED` and `BIO_REFUSED`, and `phoneOf` and
`bioOf` apply them.

**Two format characters stay: U+200C and U+200D.** The
first is ordinary Persian spelling: علی‌رضا, a common given
name, holds one. The second joins letters in Indic
scripts, and emoji. Refusing them would turn away real
names, and they add no power to deceive, since two
organizations may already share a name.

A name with nothing to see is refused. Unicode calls four
blanks letters or symbols, U+115F, U+3164, U+FFA0, and
U+2800, and they do not count as seen.

Two organizations may have the same name. The id is the
identity, and refusing a taken name would tell a stranger
which organizations exist.

### The pages

**Landing.** Sign Up opens
`../auth/index.html?mode=sign-up`.

**Sign-in page, sign-up mode.** It asks only for an email
address. The password field, the company field, and the
"not available" notice go. After a 202 it says, whatever
the address:

> Check your email. We have sent a message to that
> address with what to do next.

A 429 and a 503 both read as forgot password's refusal
does. `?mode=sign-up` opens this mode by link.

**The page the link opens** is the existing set-password
page. A `#sign-up=` fragment makes it title itself "Finish
signing up", show the address read-only, and ask for a
name, an organization's name, and a password twice. The
address is decoded from the token for display and for
password managers. The server never trusts it from the
page. Showing it also tells a person whose account they
are about to create.

| Case | What the person sees |
|---|---|
| the link is used, expired, damaged, or cut short | "This link is no longer valid." with Sign in and Ask for a new one |
| they ask again but do have an account | the "you already have one" mail |
| the back button after finishing | the same refusal: the token left the address bar when the page opened |
| reload before finishing | the same refusal, and the mailed link still works |
| the account was made but the sign-in after it failed | "Your account was created, but sign-in did not finish." with Sign in |
| a signed-in visitor opens sign-up | the form, as sign-in shows its own. Asking changes nothing. Finishing replaces the browser's session, as signing in does. |

### Who may change a person's documents

A person, a service, and an AI each have documents that
belong to no organization: the identity, its PII, its
credentials and sessions, its provider links, its
registration. All sit under `identities/:id`. An
organization admin may write a co-member's, every one,
while that co-member is seated in their organization
alone.

**The operator's ruling.** An organization admin must be
able to edit every member's details: the name, phone, and
bio that `PUT identities/:id/pii` carries. That holds for a
member who also belongs to another organization. The
address is not among them. `ADDRESS_FROZEN` refuses a
change to it by any caller, the person included, so no edit
moves where a person's mail goes.

**The rule.** Once an identity holds an accepted seat in an
organization other than the caller's, a caller who is an
organization admin may make one write under its
`identities/:id`: that PUT. Every other write there is the
identity's own. Pending, declined, revoked, and removed
seats do not count. While the identity is seated in the
caller's organization alone, an organization admin there
may still make them all. Reads do not change.

It is one check in `dispatched` (`api/api.ts`), after the
co-membership fence, and one set of the writes it lets
through, `MEMBER_DETAIL_WRITES`, which holds that one
route. A write route added later is closed until someone
adds it there. The check answers 403: `forbidden: <method>
<path> names an identity seated in another organization,
which it alone may change`. It binds an organization admin
alone, and asks that first: a plain member's write is
refused as it always was, without a read of other seats,
so a member's answer is the same for a shared person and an
unshared one and tells nothing of seats elsewhere. The API
documentation names the 403 in each of the twelve rooms it
closes.

**What it closes.** Each write, made without the rule by
the organization admin of one of a person's two
organizations:

| Write | What it does without the rule |
|---|---|
| a token document | Marks as issued again a refresh token that rotation spent, or that a revocation killed. That token then mints as the person, in their other organization too, while their own session goes on unharmed. An organization admin reads no token, so this needs one that somebody kept; with one, it crosses a tenant, and it undoes the two answers to a stolen token. It does not undo the page's Sign out. |
| a provider link | Stores a way of signing in as the person. Nothing reads one yet, so it does nothing. It would cross a tenant the day a provider sign-in reads it. |
| a session's rotation | Spends the person's refresh token for them, and their own next refresh is then reuse. |
| a sign-out everywhere, a session's revocation | Ends the person's sessions in every organization. They sign in again. |
| a revoked credential | Leaves the person no password and ends their sessions everywhere, until they reset it by mail. |
| the PII's DELETE | Ends the account in every organization. No caller can write an address back, so no one can undo it. |
| the identity, the registration, the default organization, an invitation's answer | Nothing. Each already refuses, or changes nothing. |

The first three rows hand one organization a way to sign
in as a person, or to end their session, in another; no
answer below opens them. The next three harm the person and
reach no other organization's data.

**Three questions are the operator's.** Who may sign a
shared member out everywhere, revoke their password, or
erase their personal information? Each is built as "nobody
but the member", and each stays the operator's to open. A
yes is one line in `MEMBER_DETAIL_WRITES` and changes
nothing else:

| The question | A yes adds | What a yes costs | What a no costs |
|---|---|---|---|
| (a) May the organization admin of one organization sign a member out everywhere, when that member also belongs to another organization? | `'PUT identities/:id/token-revocations/:rid'` and `'POST identities/:id/tokens/:jti/revocation'` | Any stranger whose invitation a person once accepted can end that person's sessions at their employer's, as often as they like. | An organization admin who fears a shared member's account is stolen cannot end its sessions. They remove the member, which ends its reach into their organization at its next mint, refresh, or exchange, or within fifteen minutes. |
| (b) May they revoke that member's password? | `'PUT identities/:id/credentials/:cid'` | The same stranger can keep the person locked out. A reset is by mail, three an hour. | They cannot force a shared member to choose a new password. |
| (c) May they erase that member's personal information, for good? | `'DELETE identities/:id/pii'` | One request ends the person's account in every organization, and no one can bring it back. | A shared member who wants to be erased does it themself. |

A stranger who signs up has a seat in their own
organization, which no one can end but them and an
organization admin they appoint. So any organization they
later join is their second, and its organization admin
edits their name, phone, and bio and writes nothing else
of theirs.

**What the ruling costs.**

- A person has one name, one phone, and one bio. What an
  organization admin of one organization writes, every
  organization the person belongs to shows: their employer's roster, and
  the name in their own token. A name can be changed and
  never emptied; a phone and a bio can be emptied, and are
  bounded ([Names](#names)). Nobody is told, and the
  person can only write them back.
- A read of a shared person's PII names, in
  `requester-identity-id`, the organization admin who wrote
  it last, who may belong to the other organization.

**What the rule costs.**

- The 403 tells an organization admin that this person
  belongs somewhere else. Any rule of this shape says so.
- The check reads, and the write follows. A seat accepted
  in the milliseconds between is not seen.
- It does not undo what an organization admin wrote while
  the identity was seated with them alone.
- A person belonging only to a stranger's organization is
  still in that organization admin's hands, as a company's
  staff are in the company's. An invitation cannot say
  whose organization it is, so accepting one while having
  no other is the risk that remains.
- A removed member can be seated again without being asked,
  since `removed → accepted` is the organization admin's
  to make. That stops the organization admin of their
  other organization from signing them out, revoking their
  password, or erasing their personal information.
  Removing them from that organization still works.

**A sign-out stamp counts no later than it landed.** A
sign-out everywhere is a stamp at
`identities/:id/token-revocations/:rid`, and every token
minted up to its `at` is refused. The writer supplies that
`at` and the latest one wins. Unbounded, a stamp dated 2099
is accepted, and from then on the person's password signs
in and every exchange and refresh is refused, with no way
back; an organization admin can write one for a member
seated with them alone, and it follows that member into
every organization they later join. So
`deriveTokenRevocationsFor` (`api/derive-identity-spine.ts`)
answers, for each stamp, the earlier of its body's `at` and
the time its pair landed plus
`SIGN_OUT_CLOCK_ALLOWANCE_SECONDS`, 5, by the ledger's
clock. The gate does not refuse a stamp dated ahead,
because the page's own Sign out sends the browser's clock,
and a browser a few minutes fast would lose it. The GET
still serves the document as written. A stamp already
stored reads by the same rule, so this needs no wipe.

**The seed.** One person is seated twice, the demo
sign-in, an organization admin of both. They write their
own documents as before. The organization admin of each
organization may edit their name, phone, and bio, and
nothing else of theirs.

**The pages.** One page makes a write the rule refuses:

| Page | On a 403 it says |
|---|---|
| Identities, removing personal information | "You cannot remove this person's personal information; they can." |

It does not warn before the attempt. That would need a
read that tells an organization admin where else each
member belongs. The member form does not change: its
second write is the one the ruling keeps open.

**The tests.** `tests/api-identity-fence.test.ts` reads
the write routes under `identities/:id` from the route
table: for every one but those in `MEMBER_DETAIL_WRITES`,
the organization admins of both organizations get the
fixed 403 and store nothing; each makes every write in the
set; a plain member's answers are the same for a shared and an unshared
person; and pending, declined, revoked, and removed seats
change nothing. `tests/api-token-exchange-revocation.test.ts`
seats its person once, and its organization admin signs
them out and writes their token documents, since a
member's own token cannot write a token document. Every
assertion stays. The stamp's bound is pinned in
`tests/api-sign-out-stamp.test.ts` and, on Postgres, in
`tests/pg-acceptance.test.ts`.

### Which stream a mail leaves on

A mail says what it is for, in our words:
`MailMessage.purpose` is `'sign-up'`, `'invitation'`, or
`'password-reset'`, required and never defaulted.

| Purpose | Mails | Variable | Production's value |
|---|---|---|---|
| `sign-up` | the sign-up link, and "you already have an account" | `FA_MAIL_STREAM_SIGN_UP` | `sign-up` |
| `invitation` | invitations and Resends | `FA_MAIL_STREAM_INVITATION` | `invitation` |
| `password-reset` | forgot password's link | `FA_MAIL_STREAM_PASSWORD_RESET` | `password-reset` |

Postmark pauses one stream at a time
(postmarkapp.com/blog/postmark-office-hours), so strangers'
mail can cost sign-up or invitations their delivery and
never a password reset.

- Only `server/mail-provider.ts` turns a purpose into
  `MessageStream`. No word of Postmark's passes that file.
  Every request names a stream, so Postmark's default one,
  which cannot be deleted, receives nothing.
- The variables follow `FA_MAIL_API_KEY`'s rules in
  `server/mail-env.ts`: required with `provider:postmark`,
  refused at boot when absent or empty by a message that
  names the variable, and refused when set beside an
  `outbox:`. They are judged there and nowhere else.
- The `listening` line logs the three under a provider, as
  it logs the notification limits. They are not secrets,
  and two values swapped is a mistake boot cannot see and
  the operator can.
- The outbox writes the purpose as a line of each file, so
  a test at any layer can read it.

`compose.yaml` and `bin/compose-lib` set none of the
three: both run an outbox, which refuses them. A purpose
Postmark has no stream for is refused mail by mail, so all
three streams must exist before the deploy.

### Who a client is

`FA_CLIENT_ADDRESS` replaces `FA_TRUSTED_PROXY_HOPS`.
Having both would give one question two answers.

| Value | Where it is right | What is read |
|---|---|---|
| `header:cf-connecting-ip` | production | that header |
| `socket` | a local stack, `./bin/develop`, a test | the socket's peer |

It is required, and boot refuses an absent one. Either
default would be wrong somewhere and silent: `socket` in
production makes every visitor one client, and the header
on an open port lets anyone choose their count. Boot also
refuses any other value, so no one can name a header a
client controls. The `listening` line logs it.

`Forwarded` and `X-Forwarded-For` are no longer read at
all.

`clientNetworkOf` (`server/client-address.ts`, new) turns
the address into what is counted:

| Address | `network` | `site` |
|---|---|---|
| IPv4 | the address | the address |
| IPv4 written in IPv6 (`::ffff:203.0.113.7`) | the IPv4 address | the same |
| IPv6 | its /64 | its /48 |
| absent, malformed, sent twice, or with a port, a zone, or brackets | `unnamed` | `unnamed` |

Every unreadable client shares the one name, so hiding an
address gains nothing. If the header ever stopped
arriving, all visitors would share one sign-in throttle of
five a minute. That is what an unset
`FA_TRUSTED_PROXY_HOPS` does today.

**The release check.** The site's `/status` document gains
`"counted-as"`: the network this caller is counted under,
from the same call the throttle makes. It is never
counted, so the check locks nobody out.

```bash
ask() { curl -s -H 'Accept: application/json' "$@" \
    https://fusionangle.com/status; echo; }
ask                                        # here
ask -H 'X-Forwarded-For: 203.0.113.9' \
    -H 'Forwarded: for=203.0.113.9' \
    -H 'True-Client-IP: 203.0.113.9'       # forged
ask -H 'CF-Connecting-IP: 203.0.113.9'     # refused
```

It passes when: the first answer names your own address
(an IPv6 one as its /64) and not `unnamed`; the second
names the same; the third is the edge's `error code:
1000`; and the first, run from another network such as a
phone's, names a different one. Until it passes, a
deployed sign-up stops after ten asks a day for everyone.

### Limits

All are named constants, held in memory.

| Limit | Constant | Value | Past it |
|---|---|---|---|
| sign-up mail to one address | `SIGN_UP_MAIL_LIMIT` | 3 in 24 h | 429 |
| sign-ups asked from one client network | `SIGN_UP_CLIENT_LIMIT` | 10 in 24 h | 429 |
| sign-ups asked from one client site | `SIGN_UP_SITE_LIMIT` | 30 in 24 h | 429 |
| all sign-up mail | `SIGN_UP_TOTAL_MAIL_LIMIT` | 100 in 24 h | 503 |
| one organization's invitation mail, Resends included | `ORGANIZATION_MAIL_LIMIT` | 50 in 24 h | 429 |
| the same, for a young organization | `YOUNG_ORGANIZATION_MAIL_LIMIT` | 20 in 24 h | 429 |
| all young organizations' invitation mail | `YOUNG_TOTAL_MAIL_LIMIT` | 100 in 24 h | 503 |
| what one organization writes | `ORGANIZATION_WRITE_BUDGET` | 100,000 rows or 256 MiB in a UTC day | 429, `Retry-After` |
| the same, for a young organization | `SMALL_WRITE_BUDGET` | 10,000 rows or 32 MiB | the same |
| what one identity writes, in all its organizations | `SMALL_WRITE_BUDGET` | 10,000 rows or 32 MiB | the same |
| what one identity's sign-ins and refreshes write | `SMALL_WRITE_BUDGET` | 10,000 rows or 32 MiB | the same |
| the body of any request under `authentication/` | `AUTHENTICATION_BODY_MAX_BYTES` | 4 KiB | 413 |

The existing hourly caps on an invitation, a Resend, and
forgot password stay.

**Why these numbers for sign-up.** Three covers a lost
mail and a spam folder, and bounds what reaches someone
who never asked. Ten lets an office sign up a team. A /48
holds 65,536 /64s and costs nothing to get, so counting
only the /64 would let one person ask 655,360 times a day.
Thirty a site is looser than ten because a carrier may put
many customers in one /48. A hundred is far above expected
sign-ups. The five-a-minute sign-in throttle counts by
`network` alone: a /48 there would let one customer of a
carrier slow every other's sign-in.

**A refusal spends nothing.** The door asks every counter
whether it has room before it counts in any. So a 503
never costs an address one of its three, and asking again
for one address never costs the total. One function,
`fullAsk` in `api/mail.ts`, looks and counts with no wait
between, so no other request can come between them. The
listener reserves a place in both client counters before
the API sees an ask, and gives it back unless the answer
is 202, so asks in flight together never pass a limit.

**503 for a shared total, 429 for the rest.** RFC 6585 §4
gives 429 to a client that sent too much. When a shared
total is spent this client did nothing wrong, so the
service is unavailable (RFC 9110 §15.6.4). The
notification stream draws the same line. Each refusal of a
shared total logs a warning with no address in it.

**Young organizations share one total.** Plus tags make
separate accounts, so one client could open ten
organizations a day and mail fifty strangers from each. An
organization is young when a sign-up made it less than 30
days ago (`YOUNG_ORGANIZATION_DAYS`). The ledger already
answers both halves in one read of the document's first
row: who asked for it, which is the system identity for
every organization the seed made and a person for every
other, and the server's own stamp.

A young organization sends twenty a day, and all of them
together a hundred. Twenty invites a team. An established
organization has only its own fifty. Without the total, the
hundred sign-ups a day could mail 2,000 strangers. With it,
a hundred, however many have signed up. Thirty days is long
enough for a bounce rate to show and short enough that a
real customer outgrows it.

The price: five sign-ups can spend the hundred and stop
other young organizations' invitations for a day.
Established ones, sign-up, and resets go on, and the
operator sees a warning in the log, as for sign-up's total.

Two ways to lower that price were weighed and left for
later:

- **A total for each day's new organizations.** A flood
  would then stop only its own day's. But thirty days of
  sign-ups would hold thirty totals, about 3,000 mails a
  day, which is the growth the total exists to stop.
- **Young organizations' invitations on the `sign-up`
  stream.** A pause would then spare established ones. But
  the operator named the streams by purpose, and one
  purpose would leave on two.

**What may be written in a day.** The ledger only appends,
so what a stranger stores stays. The budget is counted in
`api/write-budget.ts`, a storage backend around the real
one, at `executeLedger`, which every write passes.
`servedDbAdapter` composes it, so everything a server
serves has one, and the seed and the wipe, which take a
plain adapter, never do.

It counts the rows a statement inserted and the bytes they
keep, messages and secrets both. Counting requests alone
would miss that a small change rewrites a whole document.
Each statement is charged by what its bell event names:

| A statement that | Is charged to |
|---|---|
| names an organization | that organization, and whoever asked |
| names none, as a sign-in or a refresh does, from a person | that person, in a count of its own |
| names none, from a service | the service's organization |
| the system identity authors | no one |

- **Whoever asked, too.** Otherwise one member could spend
  everyone's day: 256 writes padded to 1 MiB. Now it takes
  eight members of an established organization to spend its
  bytes, and ten to spend its rows. One member can still
  spend a young one's.
- **A spent organization can still act on its people.** A
  statement whose every row is a membership or a document
  under `identities/` is charged but not refused by the
  organization's budget. So its organization admin can remove the member
  who spent it, revoke an invitation, and revoke what they
  may revoke of someone seated nowhere else. Their own
  budget still holds them. Everything else waits for
  midnight. I ran this: after a member spent a young
  organization's day, everyone's writes were refused, and
  the removal and a revocation of sessions landed.
- **A count for sign-ins, apart from the writes.** Spending
  one does not refuse the other. It closes the
  unlimited-refresh seam in ARCHITECTURE.md as far as
  storage goes.
- **The system identity is charged nothing.** It authors
  what forgot password writes for someone not signed in,
  and a shared budget there would be a switch to turn that
  door off. What bounds it is the size of each ask, below,
  the three an hour for each address, and the throttle.
- Two numbers for each count, emptied at midnight UTC, so
  memory stays small where a sliding window would hold a
  stamp per row. An organization's age, and whether an
  identity is a service, are read once a day for each.

The arithmetic. Each row was measured over the memory
backend, through the real routes; the transition comes
from the seed's own rows.

| | Rows | Bytes | Of its budget |
|---|---|---|---|
| the whole mock organization, as seeded | 2,470 | 5.6 MB | 2.5 %, 2 % |
| finishing one step: a claim and a transition | 4 | 14 KB | |
| saving an idea | 1 | 2.2 KB | |
| opening a page: a refresh and an exchange | 5 | 5.3 KB | |
| one person's heavy day: 60 steps and 20 documents | 260 | 0.9 MB | 2.6 % of their own |
| the same for 200 people, the seats an organization shows | 52,000 | 174 MB | 52 %, 65 % |

The heavy day is a step every eight minutes for eight
hours, by everyone. A young organization holds 38 such
people. A person would open 2,000 pages to meet the count
for sign-ins. A service that finished 2,500 steps in a day
would meet its own.

**A small body at the authentication doors.** The reviewer
padded a forgot-password body with a megabyte of spaces:
202, and 1,000,165 bytes stored, charged to nobody. Every
request under `authentication/` is now refused with 413
when its body is over 4 KiB, at the edge, before the API
sees it. No real one comes near: a token or a password
rides a header line and never the body, so the largest is
sign-up's, with two names. With both of 100 emoji that is
980 bytes, or 2,580 if every one is written as an escape.

**What a restart does.** It forgets every count, so the
true bound in a day is the limit times one more than the
number of restarts. Keeping the counts would mean writing
strangers' addresses down, or letting anonymous requests
grow the ledger. Both are worse.

**What a count cannot do.** Postmark requires a bounce
rate under 10% and a spam complaint rate under 0.1%
(postmarkapp.com/terms-of-service, read 2026-12-17). A
hundred bounces a day stay under 10% only if at least 900
other mails leave. The caps limit the damage and do not
rule out a pause, which is why each kind of mail has its
own stream.

### `POST identities/` retires

Its only remaining body creates a person with no address,
whom no page lists and nobody can sign in as. No page
calls it. It answers an organization admin 405, as every
collection without a POST does, and a plain member 403 as
today, since the role policy is asked first.
`validateIdentityCreateBody` goes. `GET identities/` is
unchanged. After this unit a person comes from the seed,
an invitation, or their own sign-up, and from nowhere
else.

### Pages in an empty organization

I measured this on 2026-12-17. A scratch test, kept out
of the tree, landed an account's documents in memory and
opened all twenty pages a signed-in person can reach, in
Chrome, as the new organization admin. Every one loaded
with no script error. The three that show one idea or one
flow went to their list, since no such document exists.
Create work order said "No flows available", and Add
objective, Add member, and Create idea opened their forms.
The two 404s seen are ordinary reads of a profile and a
default organization never written.

Four things read badly and are fixed here:

| Page | Today | After |
|---|---|---|
| Dashboard | the Objectives card is blank | "No objectives yet." and a link to the Organization page |
| Members, list | an empty pill where a title would be | no pill |
| Members, detail | a lone "•" under the name | no line; one part alone shows without the dot |
| Organization | "Acme ·", and a billing date | "Acme", and a dash |

The second and third already affect every invited member
without a profile.

## Threat model

| Threat | Answer |
|---|---|
| Learn who is registered from the form | One answer before any read. The limits never look at accounts. |
| Learn it from the redemption | Only the holder of a live link gets past the signature, and they own the mailbox. |
| Take over an account | The link goes only to the mailbox, and an address with an account is never changed. |
| Keep an address from signing up by inviting it | Unclaimed addresses get the link and are completed. |
| Plant an account on a victim's address | The victim gets the mail. If they finish it, the password is theirs. |
| Trick a victim into finishing an attacker's link | The page shows the address. What remains is the risk any sign-in page has. |
| Invite a victim, then delete their PII, revoke their password, or sign them out | Only the person may, once they are seated anywhere else. Each of the three is the operator's to open to an organization admin. |
| Invite a victim, then make a spent or revoked refresh token of theirs work again | Only the person writes a token document of theirs, once they are seated anywhere else. |
| Invite a victim, then attach a way of signing in as them | Only the person writes a provider link of theirs, once they are seated anywhere else. Nothing reads one yet. |
| Lock a person out with a sign-out dated years ahead | A stamp counts no later than it landed, plus five seconds. |
| Invite a victim, then change their name, phone, or bio | Allowed: the operator ruled that an organization admin edits every member's. The address cannot be changed, so no mail moves. A name cannot be emptied, and a phone and a bio are bounded. |
| Learn where else a co-member belongs | An organization admin's 403 says so. A plain member's answer is the same for a shared person and an unshared one. |
| Capture where a person lands at sign-in with a backdated seat | Their default is written at birth, by the redemption. For everyone else, a seat's date never moves back. |
| Use an access token as a link, or the reverse | Different keys, `typ`, and `aud`. |
| Choose a weak algorithm | The header is compared, never read. |
| Guess the signing key from a link | At least 32 bytes, and production's is 64 random characters. |
| Use a link twice | The used mark, landed with the account. |
| Look like many clients with a forged header | The edge refuses the one header that is read. The others are ignored. |
| Look like many clients with one IPv6 block | A /64 is one client and a /48 has its own limit. |
| Use the form to mail other people | Three a day per address, ten per client, a hundred in all, and fixed text. |
| Do the same through invitations | Twenty a day per young organization, and a hundred for all of them together. |
| Use forgot password to mail people an organization invited | Forgot password mails an account alone. An invited person who has not set a password is mailed nothing and lands no row; the invitation's Resend or sign-up serves them. |
| Cost the product its password resets by earning a pause | Three streams. A pause stops one, and only an account's reset goes on `password-reset`. |
| Fill the ledger from one organization | A day's budget of rows and bytes, far smaller while the organization is young. |
| Freeze an organization by spending its day | Each member has a smaller budget of their own, and an organization admin can still remove them. |
| Fill the ledger through a door that needs no sign-in | 4 KiB a body, and the limits on each address and client. |
| Deceive with a name | No control or bidirectional character, something to see, one line, 100 characters. |
| Deceive with a phone or a bio | No formatting character; a phone is one line of 40 characters, a bio 2,000 characters. |
| Turn off sign-up by spending the total | Possible with four or more sites. Sign-up pauses; sign-in, invitations, and resets do not. Accepted. |
| Stop young organizations' invitations by spending theirs | Possible with five sign-ups. Accepted, and logged. |
| Lock one address out of sign-up for a day | Possible with three asks. Its owner still receives those three links, each good for a day. Accepted. |
| Read links from logs | No log line, error, or page address holds one after the page opens. |

**Where a proved address rests.** After the redemption it
is in the person's PII, which they can remove, and inside
the token on the received request's credential line. That
column is fenced to the owner, and every sign-in's
credential line already holds the same address there. PII
removal does not reach either. SCHEMA.md will say so.

## Residuals

What this unit leaves open, each for TODO.md.

1. **Plus tags and dots.** `ada+1@` and `ada+2@`, and
   Gmail's dotted spellings, are separate addresses here
   and one mailbox there. One mailbox can therefore hold
   many accounts, and receive three mails a day for each
   spelling: up to ten from one client network, and from
   many networks up to the day's total of a hundred.
   Folding them is each provider's private rule, so
   guessing it would merge people who are not the same.
2. **An invitation stores an address nobody has proved.**
   Sign-up does not, but an organization admin's
   invitation writes a person with that address, and the
   ledger keeps it.
3. **A member cannot leave an organization.** Leaving is
   409 for the member. Its organization admin reads their
   address, name, phone, and bio, and writes the last
   three, for as long as it keeps them, and can seat a
   removed member again
   without asking.
4. **A used link can live again after a wipe.** The wipe
   erases the used mark, and the signature still holds if
   the signing key was not changed with it, as AGENTS.md
   already requires.
5. **Invitation timing.** An invitation to a new address
   writes three more rows than one to a known person, so a
   patient organization admin could time the difference
   (`docs/superpowers/specs/first-sign-in-design.md`, "Two
   residuals"). Any stranger can now be that person.
6. **The operator cannot suspend an organization.** The
   budgets slow an abuser and the log names them. Nothing
   stops them, and an organization older than 30 days
   leaves the young ones' shared total.
7. **The write budget is not one for everybody.** Each
   person writes up to 64 MiB a day of their own, 32 MiB in
   their writes and 32 MiB in their sign-ins, and a young
   organization's 32 MiB adds only what its services write,
   since it does not refuse its people's rows of the roster
   or under `identities/`. Ten sign-ups from one client,
   and the hundred people the young organizations may
   invite in a day, each setting a password from a mailbox
   that client reads, could write about 7.2 GiB that day:
   64 MiB for each of 110 people and 32 MiB for each of ten
   organizations. The log shows each one that meets its
   budget.
8. **A budget can be spent for someone.** One member can
   spend a young organization's day. A stolen session can
   spend its owner's, which also refuses their sign-in
   until midnight UTC or a restart.
9. **A forgotten password's request is charged to no one.**
   Its body is bounded, and its headers and address only by
   the server's own 64 KiB, which I measured. So an ask for
   an account that exists can store 68 KiB, three times an
   hour for each address. Refusing long headers there (431,
   RFC 6585 §5) is the next step if it is ever used.
10. **An account with no organization.** A person who set
    a password from an invitation and then declined it has
    an account, so sign-up tells them they have one. A
    second organization for an existing person is a
    non-goal, and so is this first one.
11. **The last organization holds a shared person alone.**
    Once one of a person's two organizations removes them,
    the other's organization admin alone holds them, and
    may erase their personal information, which ends their
    account.
12. **A provider link written before its person joined
    elsewhere stays.** A link an organization admin wrote
    while the person was seated with them alone can
    afterwards be unlinked by nobody. Nothing reads one
    today; the sign-in that first does must honor only a
    link its own identity wrote.
13. **A token document is still written over the wire.**
    No page and no client verb writes one. An organization
    admin can still write one for a member seated with them
    alone, and make a spent or revoked refresh token of
    theirs work again; a token revived so before the member
    joined elsewhere still refreshes if someone kept it.
14. **A shared person's PII names its last writer.** A read
    of it gives, in `requester-identity-id`, the
    organization admin who wrote it last, who may belong to
    the reader's other organization.

## Oracles

**Layer 1.**

- A new, an invited, and a registered address get the same
  202, compared whole, and none of them adds a ledger row.
- Each address kind gets exactly one mail of its kind.
- Each limit admits its number and refuses the next, and a
  refusal by any counter leaves every other as it was.
  Spending sign-up's total leaves invitations and forgot
  password working.
- A young organization has twenty a day, and all of them
  share one total. One that a sign-up made 30 days ago, and
  one the seed made today, do not.
- A backdated move lands with its head's date, a retype
  keeps its seat's, and a seat dated 2099 can be removed.
  An employee who accepts a stranger's invitation still
  lands at their employer, after a promotion too.
- A body of 4,096 bytes passes each authentication route,
  one of 4,097 is 413, and the padded ask stores nothing.
- The redemption lands the rows in the table and no
  others. The new person's token names the new
  organization with `admin`, and still does after they
  accept a seat with an earlier `at`.
- Every refused link answers sign-in's 401, compared
  whole, and stores nothing. Each kind is covered:
  damaged, wrong key, an access token, expired, used, and
  has an account.
- No visible column and no log line holds the token or an
  unproved address.
- For each write route under `identities/:id` but those in
  `MEMBER_DETAIL_WRITES`, an organization admin of one of
  a person's two organizations gets 403 and stores
  nothing, the person succeeds, and the organization admin
  of a person seated once succeeds. The PII's PUT succeeds for all three and
  changes no address. A plain member's answers are the same
  for a shared person and an unshared one, and a seat
  pending, declined, revoked, or removed changes nothing.
- A sign-out stamp dated ahead refuses every token minted
  before it landed and none minted more than
  `SIGN_OUT_CLOCK_ALLOWANCE_SECONDS` after; the GET serves
  it as written.
- Each purpose reaches its configured stream on the
  adapter's wire, no request lacks one, and boot refuses
  each of the three when absent, empty, or beside an
  outbox.
- `clientNetworkOf` over every form in its table, and the
  same value on `/status` as in the throttle.
- A budget refuses the write after it is spent, with the
  seconds to midnight UTC, and the next day admits it. One
  pin for each count in its table, and one for the removal
  of the member who spent it.
- Every name door, the redemption, and the set-password
  link accept and refuse one shared list of names. A name
  once set is never emptied, and a held name the rule
  refuses is kept by a write that does not change it.
- The PII's PUT refuses a phone and a bio past their
  rules, stores both trimmed, and judges only a changed
  value.
- `POST identities/` is 405 and stores nothing.

**Postgres.**

- `fa_api` lands the redemption.
- Two links for one address redeemed at once make one
  account.
- One link redeemed twice at once makes one account.
- A redemption racing an invitation to its address leaves
  one identity.
- A redemption racing the same person's set-password link
  leaves one password.

**Layer 2.**

- Landing, the form, the mailed link, the dashboard: one
  test, in Chrome.
- The registered address's mail, and its links.
- A used link, a damaged link, and the back button.
- Every page a signed-in person can reach, read from
  `PAGE_REGISTRY`, as the new organization admin: no
  script error, no failed load, and the four fixes.

## Landing it

**Order.** `rough-edges` lands first. The build may start
before it does: this branch rebases onto it before the
first task that edits a file both touch, and the plan lists
those files.

**A wipe.** This unit needs none: the DDL and the fence do
not change, and nothing stored changes shape.
`rough-edges` does wipe, with a new signing key, for its
seeded addresses. If both ship in one deploy, that one
wipe serves.

**Before the deploy, the operator:**

1. Creates the Postmark streams `invitation` and
   `password-reset`, transactional, on the same server as
   `sign-up`, which exists.
2. Saves four variables in the Render web service. The
   running build reads none of them, so they can be set
   early:

   | Variable | Value |
   |---|---|
   | `FA_MAIL_STREAM_SIGN_UP` | `sign-up` |
   | `FA_MAIL_STREAM_INVITATION` | `invitation` |
   | `FA_MAIL_STREAM_PASSWORD_RESET` | `password-reset` |
   | `FA_CLIENT_ADDRESS` | `header:cf-connecting-ip` |

**After it:**

1. The [release check](#who-a-client-is).
2. One mail of each purpose to an address of your own. The
   log shows each as `sent`, and Postmark shows each in
   its stream.
3. Remove `FA_TRUSTED_PROXY_HOPS`, if it was set. Nothing
   reads it any more. Leave it until you are sure you will
   not go back a build.

A missing variable stops the new build at boot, by name,
before it serves anyone.

**Not proved from here.** That the edge passes
`CF-Connecting-IP` on to the service. Cloudflare documents
that it does, and the release check is what proves it.
