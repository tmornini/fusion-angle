# Database Schema

This file is the capability map of the one table. Columns,
keys, indexes, and each role's read and write of every
column live in `SCHEMA.svg` (generated from
`api/db.ts`, `shared/types.ts`, and `api/schema-postgres.ts`;
`./bin/test validate` fails on drift). Families, routes, and
alphabets live in code; this file does not restate them.

## The one table

A pair is the request as received, or nothing, plus the
response wire bytes (`api/schema-postgres.ts`
`POSTGRES_MESSAGE_PAIRS_TABLE`). A pair the server
synthesizes — a sibling, a token event, a seeded row —
was never received, so its request is empty. A
document is `path` plus `name`: `pathname = path +
name`, the URL API's word. `path`
is the collection's path, always slash-bounded; `name` is
the document's name within it — an identifier for most
documents, a word (`pii`, `profile`, `default-organization`,
`binding`) for the singleton sub-documents, and empty for an
operation. A person's PII is stored at
(`/identities/<id>/`, `pii`); a membership's profile, the
organization's own document, at
(`/invitations/<organization-id>:<identity-id>/`, `profile`),
beside the membership at (`/invitations/`,
`<organization-id>:<identity-id>`). The ledger stores
writes only — no GET rows. The
table is named once, here, and anchored to `TABLE_NAMES` in
`api/db.ts` (length 1). The name is `fa_message_pairs`.

The memory backend (`api/backend-memory.ts`) holds the
same rows in an in-process array.

## What the DDL buys you

1. **`fa_message_body_bytes`** — the body octets
   after the header block. The statement's sameness
   test reads it (`api/ledger-statement-sql.ts`).
   The body search is `fa_message_body_json`
   (item 13), not this function.
2. **One stamp, `response_at`** — `timestamptz NOT
   NULL`. `request_at` is gone. The type is the
   storage-edge validator (a month-13 stamp is rejected
   where the old regex accepted it), and every read
   formats the stamp back to six-digit zulu with
   `to_char(… AT TIME ZONE 'UTC',
   'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
   (`api/backend-postgres.ts`), so the native
   `(response_at, id)` order and the seam's lexical
   order agree. `response-at` is that formatted
   column. `last-modified` is the same column as an
   IMF-fixdate, which stops at the second
   (`imfFixdate`, `shared/pair-root.ts`).
3. **`fa_message_pairs_document`** — head and history
   for free (`path`, `name`, `response_at`, `id`). The
   seam promises `(response_at, id)` order on every
   read, on both backends; nothing above it re-sorts
   rows.
4. **The pair `id` is the ETag** — If-Match names that
   identifier. Integrity is the hash tree
   (`fa_pair_root` in `api/schema-postgres.ts`;
   `pairRootHex` in `shared/pair-root.ts`). Lineage is
   `supersedes`. The nil root is the predecessor of a
   genesis. No chain.
5. **`fa_message_pairs_succession` is the only write
   enforcement** — unique on `(path, name,
   supersedes)` where the method is `PUT` or `DELETE`.
   The replay index is gone.
6. **The CHECK constraints** — Postgres as the
   storage-edge validator, named `fa_message_pairs_*`
   in `api/schema-postgres.ts`.
7. **The root row is the seed's proof** —
   `/migrations/0000-root`. The seed's one transaction
   lands the DDL, the root, and every pair, so a failed
   seed leaves no table, and the root exists when a seed
   committed, or in a test database whose lifecycle
   (`ensureTable`) landed one. Boot reads it as the
   serving login (`assertLedgerRoot`); `schema_marker` is
   gone, and boot and the seed refuse it as a legacy
   table.
8. **Tenancy rides `path`, and a membership's name.**
   The store is global. The fence enforces
   organization. A membership's name is
   `<organization-id>:<identity-id>`. On the organization nest,
   `membershipNameRefusal` compares only the organization half
   to the path id, and a mismatch is 403. On the identity nest
   it compares only the identity half to the path id, and a
   mismatch is 404. The other half is not checked there.
9. **`operation_id` groups one client operation** —
   the client mints operation-id once per operation,
   on every request, and the server never mints one
   for a request. The root carries the seed run's id.
   Every row a seeded operation writes carries that
   operation's one id. A seedless exchange mints an id,
   because that write is not a client request.
10. **The bell is `pg_notify('fa_events', …)`**
    from the statement (`api/ledger-statement-sql.ts`),
    and only for a row that inserted. Each serving
    process holds one `LISTEN fa_events` connection
    (`PostgresBell`, `api/postgres-client.ts`), made
    when a notification stream opens and finds none,
    and rings the streams of
    `GET identities/:id/notifications` from it. Every
    shown, signed-in tab holds one stream and reads
    again when it rings (ARCHITECTURE.md, How a change
    reaches a page).
11. **`fa_message_pairs_collection`** — `(path,
    response_at, id)` serves the collection read
    (`selectCollectionPairs`,
    `api/backend-postgres.ts`). The head reads walk
    `fa_message_pairs_document`.
12. **`fa_request_id_of` and
    `fa_message_pairs_request_id`** — stored
    responses carry request-id, so `fa_request_id_of`
    finds the pairs one request wrote. No seed pair
    stores one, and neither does the root. The index is on
    `fa_request_id_of(response)`. Nothing in the
    product reads the index yet.
13. **`fa_message_body_json` and
    `fa_message_pairs_body`** — the function returns
    the body as `jsonb` when the stored header block
    says `content-type: application/json`, and NULL
    without raising otherwise
    (`api/schema-postgres.ts`). The partial GIN index
    is on that expression with `jsonb_path_ops`,
    `WHERE path = '/invitations/'`. It reaches
    membership bodies only. A database built before
    the function and the index gains them only by
    wipe and reseed: the seed refuses a database
    whose `fa_message_pairs` exists, and nothing
    alters one in place.

## Document bodies

Native nested JSON on the wire and in the pair body, never
JSON-encoded strings. Domain booleans are typed `boolean`
in `shared/types.ts` and persist natively. `serializeValue`
(`api/storage-serialize.ts`) is the NOT-NULL gate on
present keys. The stored graph shape (`positionX`,
`fromNodeId`, `attribute_id`, `isRequired`) is a pinned
contract — `tests/flow-graph-roundtrip.test.ts`.

## Timestamps

Every timestamp crosses the seam as RFC-3339 zulu at exactly
six fraction digits; the validation gate rejects any other
width. Postgres holds `response_at`, the one envelope
stamp, as `timestamptz` and formats it back on every
read (`tests/timestamps.test.ts` pins the mint; the
Postgres acceptance suite pins the round trip).
`response-at` is that six-digit form.
`last-modified` reads the same column as an
IMF-fixdate, seconds only. Render
to local time for display only.

## Secrets

`request_secrets` and `response_secrets` are the
plaintext credential lines, not digests, each beside
its own message. Six names are credential lines
(`shared/http-message/credentials.ts`):
`authorization`, `proxy-authorization`, `cookie`,
`set-cookie`, `authentication-info`, and
`proxy-authentication-info`. The canonical message
(`serializeWire`) orders every other field by name,
then these, by name among themselves, so a message's
credential lines are the tail of its header block.
Each column holds whatever credential lines its own
message carried, exactly as that tail serializes:
every line CRLF-terminated, including the last, zero
bytes when there are none; `request` and `response`
hold the message without them. Putting a message back
together (`mergeSecret`) is a splice with no parse:
the stored header block, then its own column, then the
blank line and the body. `request_secrets_hash` and
`response_secrets_hash` are sha256 of their column's
bytes, no salt; `pair_hash` covers both, request
first. The storage edge (`validateMessagePairEntity`)
rejects a column that is not credential lines.
Credential bodies do not carry the eight
fields `username`, `password`, `code`,
`code_verifier`, `subject_token`, `actor_token`,
`client_assertion`, and `refresh_token`.

Reads of an identity credential expose existence and
lifecycle, never the hash. The credential's state holds
no secret: the server mints every verifier and stores it
as an `authentication-info: secret="<PHC>"` line in the
pair's response secrets, and the wire PUT refuses a
`secret` key at the gate.

The wire PUT of a credential is revocation only: its body
must read `status` `revoked` and name the path's identity
in `identity_id`. A `set` or `rotated` body, or one naming
another identity, is 400 and stores nothing
(`validateCredentialRevocationBody`,
`pathCredentialRevocationOf`).
A set credential is formed by the server alone, at the
seed and at the sign-in rehash of an older verifier,
each with the verifier it mints. The path decides whose
a credential is: the current password credential is the
latest password head under the identity's prefix by the
ledger's own order, the head pair's `response_at`, ties
by pair id, and no reader filters by the body's
`identity_id`. The body's `at` is the writer's word and
ranks nothing. An identity whose latest password head is
revoked has no current credential
(`currentPasswordCredential`,
`api/derive-identity-spine.ts`).

A session and an authorization code each name a
credential by its id: a person's access and refresh
tokens in the signed claim `credential`, the code
document in its body's `credential_id`, beside
`client_id` and `code_challenge`. Each is honored only
while that id is the identity's current password
credential, so a later `set` head or a `revoked` one
ends them (ARCHITECTURE.md `## Tenancy`). A token
document holds no credential.

A password ticket authorizes one server-formed credential. It
is a document at
`/authentication/password-tickets/<sha256 of the token,
hex>`, whose body is `{ identity_id, expires_at }` and holds
no address. The token is 256 random bits, mailed, and while
the ticket is live it rests in no column, secrets line, or
log, so its digest is all the ledger keeps. A live link
exists only in its mail, as the outbox's file
(`server/mail-outbox.ts`) or the provider's copy, and in
the browser of the person who opens it.
`fa_api` reads the whole ticket. Single use is the
statement's: the name lands once, even over a tombstone, and
the redemption DELETEs it in order on the head it read.
Spent, expired, and superseded are derived from the ledger,
never stored (`api/password-tickets.ts`). Its redemption
reads the person's identity PII; where that was never
written, it reads the address their seats' member PII
hold instead and lands their identity PII as a genesis,
latched never-written, under the identity-creation hold.
A redemption for a person who holds identity PII lands
none and takes no hold. Once
redeemed, the redemption's own request secrets hold the
spent token (ARCHITECTURE.md, KNOWN seams).

A sign-up link is signed, not stored: its token names the
address, an expiry 24 hours after the ask, and a jti
(`api/sign-up-links.ts`), and no row holds it while it is
live. A redeemed link is marked by a document at
`/authentication/sign-up-links/<jti>`, whose body is
`{ exp }` and holds no address, a handler genesis in the
redemption's own statement, so a second redemption of
the link finds the name taken and lands nothing. The
mark outlives the account: a link stays used after its
person's PII is removed. Against two redemptions at
once it is a second line: the identity-creation hold,
the read of the address's holder under it, the identity
PII genesis, and its never-written latch already keep
them to one account.

`password` is the only credential kind. A service holds
no stored secret: it signs in by `client_credentials`
with `private_key_jwt`, verified against the `jwks` of
its registration. A `client_secret` credential body is
refused at the gate.

## The fence

Two roles read and write the table; ARCHITECTURE.md
`## Ledger roles` says who holds them and lists each
login. `SCHEMA.svg` draws the fence column by column: a
dot where a role holds the right, a bar where `fa_api`
cannot read, and a keyhole where a definer function
reads for it. `fa_owner` owns everything below, and row
security is enabled, not forced, so no policy binds the
owner.
Beside CONNECT on the database and USAGE on schema
`public`, which seed grants it, and what PUBLIC keeps,
`fa_api` holds on the ledger's objects only INSERT on
`fa_message_pairs`; SELECT on its twelve readable
columns, `id`, `operation_id`, `path`, `name`,
`supersedes`, `requester_identity_id`, `method`,
`response_at`, `request_hash`, `response`,
`response_salt`, and `response_hash`; SELECT on the
view `fa_erasure_deletes`; and EXECUTE on nine functions,
the DDL's five and the fence's four below
(`FA_FUNCTIONS`, `api/schema-postgres.ts`). The seven fenced
columns — `request`, `request_salt`, `request_secrets`,
`request_secrets_hash`, `response_secrets`,
`response_secrets_hash`, and `pair_hash` — it never
reads, so every read names its columns
(`VISIBLE_PAIR_COLUMNS`, `api/db.ts`) and none uses
`*`. The fence never alters a column or a row.

The fence is fixed SQL beside the DDL
(`POSTGRES_FENCE`, `api/schema-postgres.ts`), rebuilt
whole by every seed:

- Two policies on `fa_message_pairs`, both bound to
  `fa_api`. `fa_api_select` hides, in three named cases,
  every pair that precedes a DELETE at its document: a
  `pii` pair under `/identities/`, a `profile` pair
  under `/invitations/`, and a `pii` pair under
  `/invitations/`, a seat's member PII. The DELETE head
  and every PUT after it stay visible, and so does every
  other name at those paths: a membership's transitions,
  stored at its profile's path, are never hidden.
  `fa_api_insert` admits every insert.
- The view `fa_erasure_deletes` (`path`, `name`,
  `response_at` of each DELETE of those three cases). The
  select policy reads it, not its own table, which
  Postgres refuses as recursion; the view runs with its
  owner's rights.
- Four `SECURITY DEFINER` functions the owner runs for
  `fa_api`: `fa_organization_row_for_share` and
  `fa_organization_row_for_update` take the
  organization's genesis row lock, which needs UPDATE
  `fa_api` does not hold; `fa_identity_creation_hold`
  takes the ledger root's row lock (`/migrations/`,
  `0000-root`) FOR UPDATE, the global hold under which
  an invitation, a sign-up redemption, or the first
  password of a person with no identity PII decides who
  holds its address; `fa_credential_secrets`
  answers a live credential's response secrets, its
  verifier line, for sign-in. The hold stores nothing:
  it writes no row, needs no key, and leaves no
  tombstone, and the lock ends with its transaction.
  It contends only with itself, since no statement
  locks, updates, or deletes the root row, and it is
  taken before the organization row, so the two never
  wait on each other in a cycle.
- Every right on the table, the view, and each `fa_`
  function revoked from PUBLIC and `fa_api`, then
  granted to `fa_api`: exactly the rights the first
  paragraph names.

A database seeded before the third case keeps the
two-case fence until it is wiped and reseeded: the fence
is rebuilt only by the seed (`postFence`,
`api/backend-postgres.ts`), and the seed refuses a
database whose `fa_message_pairs` exists.

The memory backend projects every read to the same
twelve fields and hides the same PII and profile pairs
in TypeScript (`isErased`, `api/backend-buffer-tx.ts`),
so a fenced read fails in the memory suite before it
reaches Postgres. `fa_owner` still reads every pair.

## PII removal is a tombstone

Document DELETE is a marked tombstone pair. No physical
delete exists. Removing `identities/:id/pii` appends a
bodyless DELETE head; superseded PUT pairs remain in the
owner-only ledger, and the fence hides them from
`fa_api`. Credentials and registration stay append-only /
tombstone.

The person removes their own identity PII, and no one
else does: the route answers its own identity alone
(API.md, Dispatch order, step 6). That removal ends the
person's sign-in in every organization, and no caller can
write the address back: after a DELETE the slot admits
the empty address alone (`putIdentityPii`). An
organization admin removes a seat's member PII on the
organization's door, as the next paragraph says.

A seat's member PII is removed on its own doors (API.md,
Member PII). Its person removes it on their door in
every seat state but pending; an organization admin
removes it on an accepted or a removed seat, and is
answered 409 on a pending, a declined, or a revoked one.
A member's own removal does not bind the organization:
an organization admin's PUT on an accepted seat lands
over it, and the member may remove again. Removing
identity PII touches no member PII, which stays until it
is removed on its own. An invitation of a person whose
seat keeps a member PII lands the pending-era document
in order on the kept head and supersedes it, and the
kept pairs stay where they landed; where the kept head
is the pending-era document, byte for byte, the
invitation lands no member PII pair and the kept one
stays the head.

A removal does not reach every copy of an address. The
superseded PII pairs stay in the owner-only ledger, as
above, and so does each received pair that carried one:
an invitation POST's body, and a sign-up redemption's
request secrets, whose spent token names the address the
link proved. `fa_api` reads neither column. A member
PII's removal does not reach two more received pairs
that hold its text, the accept's and a member PII PUT's,
each in its `request` column, which `fa_api` does not
read (`VISIBLE_PAIR_COLUMNS`, `api/db.ts`). The sign-up
redemption's `request` holds its founder's typed name
too.

A chat message's DELETE is a tombstone too (API.md,
Chats): a bodyless DELETE head, and every version before
it kept, bytes and all. The fence hides only `pii` and
`profile` pairs (`## The fence`), so `fa_api` still
reads a deleted message's superseded pairs; the API
answers each of its reads 410, its versions included,
and the chat omits it.

## State alphabets

`grep -n '_STATES = ' shared/types.ts`

## Operator tools

`./bin/postgres-seed` (`--bootstrap`, `--mock-data`) runs
in-process on a database with no `fa_message_pairs`, as a
member of `fa_owner`. It rehearses the seed on scratch
memory, then, in one owner transaction, creates `fa_api`
when absent, takes CONNECT, TEMPORARY, and the schema from
PUBLIC (refusing if PUBLIC still holds one), and lands the
DDL, the fence, the root, and every pair;
a failed seed leaves no role, no revoke, and no table. Seed
refuses a database whose `fa_message_pairs` exists.
`./bin/postgres-wipe` is the public-schema reset
(`POSTGRES_DROP_SCHEMA`), as `fa_owner`; the roles and the
database revokes survive it, and it does not seed. The
schema is `CREATE TABLE IF NOT EXISTS` and never
alters a column, so a schema change lands only by wipe
(`./bin/postgres-wipe`) and reseed. Every live database
was wiped and reseeded onto `fa_message_pairs` on
2026-12-02. Boot and the seed refuse a database that
holds a legacy table — `pairs`, `requests`,
`responses`, `message_pairs`, or `schema_marker` —
saying to wipe (`assertNoLegacyMessageTables`,
`server/postgres-gate.ts`).

## How we got here

Tables came and went; the ledger was always there; now it
is the schema.
