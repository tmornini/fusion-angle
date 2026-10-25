# The in-process SQLite backend

- Date: 2026-10-25
- Status: awaiting review, pre-plan
- Worktree: `.worktrees/sqlite-backend`
- Base: master at `a5b94fec`
- Ships: a SQLite `StorageBackend` in the seat the
  memory backend holds today
- Defers: a production SQLite deployment, `LISTEN`,
  row locks, and any edit to the Postgres statement

## Problem

Layer 1 and the browser suite run on
`MemoryStorageBackend`. Postgres runs the ledger
statement in SQL. Memory runs `classifyStatement` in
TypeScript and keeps rows in an array. The two
enforcers are twins, and a drift between them is
invisible until `./test postgres`.

The memory write also skips the storage-edge checks
the DDL is there to perform. `append` does not see
the succession index. CHECK constraints do not exist.
`getAll` returns insertion order. The clock is
`nowUtc`, which never ties, and an injected `now`
wins. Postgres ignores `now`, stamps with
`clock_timestamp()`, and steps a successor one
microsecond past its head.

## Decision

Replace the memory backend with SQLite that executes
a dialect port of the Postgres schema and the one
ledger statement. Production `serve`, wipe, and the
seed's landing stay on Postgres. The Postgres SQL
text, indexes, lock statements, and pool stay as
they are. `getAll` follows the Postgres order.
The seed does not read that order back. The
comment in `api/mock-data/seed-kit.ts` that
cites insertion order is rewritten.

Two other shapes were set aside. A SQLite file that
only stores rows, with `classifyStatement` still
deciding, would keep today's Layer 1 drift. Moving
classification into TypeScript for both databases
would split Postgres's one-statement write.

The statement texts stay two copies. A shared SQL
generator waits until a third dialect exists.

`classifyStatement` stays in
`shared/ledger-statement.ts` as the pure spec the
digest tests already compare against. It is not on
the write path.

SQLite runs on worker threads. The request
isolate never calls `DatabaseSync`. There is no
JavaScript write mutex. Invitation containment
seeks an entry index filled by a trigger.

## Seat

`SqliteBackend` implements `StorageBackend`.
`sqliteDbAdapter()` replaces `memoryDbAdapter()`.
`api/backend-memory.ts`, `api/db-memory.ts`, and
`api/backend-buffer-tx.ts` leave when the suite
runs on SQLite. One in-process backend remains.

The seed rehearsal scratch becomes this backend, so
rehearsal classifies in SQL. Landing still replays
the binds through Postgres `executeLedger`.

`RehearsalBackend` stops reading `ledgerBuffer`.
During `seedTransaction` the scratch statement and
the scratch reads share the writer connection's
open transaction, so a head written earlier in that
transaction is visible. There is no JS row buffer.

## Driver and file

The driver is Deno's `node:sqlite` `DatabaseSync`.
SQLite 3.54.1 ships in Deno 2.9.8. No JSR package,
no npm package, and no FFI. The import lives in the
SQLite backend. `web-app/` does not import it.
`serve` does not open a SQLite file.

The backend holds the `DatabaseSync` objects for its
whole life. A prepared statement must not be the
only live reference.

Each backend owns one temp file, created with
`Deno.makeTempFile`, in WAL mode with
`synchronous=OFF`. Durability does not matter:
the file is process-local, and a crash may drop
it. A later production file can choose another
synchronous mode without a new locking design.

`node:sqlite`'s `DatabaseSync` runs every call
on the calling thread. The request isolate never
constructs one. Each connection lives on its own
worker, and the isolate awaits that worker's
reply. A statement still runs synchronously on
its worker. HTTP on the isolate proceeds during
that wait. A scratch probe blocked one worker
for 250 ms and the isolate kept running.

The only `node:sqlite` import is the worker
module. `serve` does not import it. The worker
holds the `DatabaseSync` objects and its
prepared statements for their whole life.

Writer workers and reader workers are separate
pools. The in-process seat starts two writer
workers and one reader worker, so a lock holder
and a lock waiter never share a thread. The
widths and the timeouts are constructor
arguments. A later `serve` can pass the Postgres
pool width, 10 writers, without a new locking
design. `close` terminates the workers and then
unlinks the database, the WAL, and the
shared-memory file.

A private `:memory:` database cannot be shared
across workers. Shared-cache memory deadlocks
when two connections read and one then writes.
The temp WAL file does neither. A scratch probe
on this machine opened a write, inserted a row,
and left it uncommitted. A second connection
counted 0 rows of that insert.

`./test` and `./test browser` already pass
`--allow-read` and `--allow-write`. No flag
change. Workers inherit those permissions.

`deleteSchema` drops the tables and keeps the
file, so a later `postSchemaCreation` on the
same backend can recreate them. The backend
implements `Disposable`.

## Schema

One `STRICT` table, `fa_message_pairs`, and
`schema_marker`. Every product column is
`NOT NULL`. No column default.

| Postgres | SQLite |
|---|---|
| `uuid` | 16-byte `BLOB` |
| `text COLLATE "C"` | `TEXT`, default `BINARY` |
| `timestamptz` | `TEXT`, six-digit zulu |
| `bytea` | `BLOB` |
| `boolean` | `INTEGER` `1` |

`BINARY` is bytewise. Paths, names, and methods in
this table are ASCII, which is the `"C"` order.

`response_at` is the text
`YYYY-MM-DDTHH:mm:ss.ssssssZ`. That fixed width
sorts in the same order as the Postgres timestamp.
Reads return the stored text. They do not format it.

Identifiers and `supersedes` are the 16 raw bytes
of the identifier, so `ORDER BY id` matches
`compareIdentifiers` and Postgres `uuid` order.
The base64url text does not. The adapter converts
at the edge, the way Postgres converts uuid text.

Empty wire bytes bind as a zero-length blob. A
missing blob is a bug at the bind, not a SQL
`NULL`.

CHECKs, named `fa_message_pairs_*` as in Postgres:

- Path: the first character and the last character
  are `/`.
- Method: one or more ASCII letters A–Z. The
  SQLite spelling is `length(method) > 0 AND
  method NOT GLOB '*[^A-Z]*'`.
- Each salt's `length()` is 16.
- Each hash's `length()` is 32, including
  `pair_hash`.

`length()` on a blob is its byte length.

Indexes, same names:

- primary key on `id`
- `fa_message_pairs_document` on
  `(path, name, response_at, id)`
- `fa_message_pairs_collection` on
  `(path, response_at, id)`
- `fa_message_pairs_succession`, unique on
  `(path, name, supersedes)` where
  `method IN ('PUT', 'DELETE')`

The request-id expression index is not created.
Nothing in the product reads it. Postgres keeps
that index and the GIN index.

Invitation containment keeps an entry index, the
SQLite stand-in for that GIN. It is a second
`STRICT` table, `fa_message_pairs_body_entry`,
with `pair_id`, `key`, and `value`, primary key
`(key, value, pair_id)`. It is not a product
relation. Postgres does not grow it.

An insert trigger fills it when `path` is
`/invitations/`. A registered function returns
the body text when that body is a JSON object
under `content-type: application/json`, and
NULL otherwise. The trigger inserts `json_each`
of that text and keeps entries whose JSON type
is text. NULL yields no rows, so a bad body, a
non-object, or a missing content type inserts
the pair and no entries. A numeric or nested
value is not a string and is not stored. The
ledger does not update or delete pairs, so the
trigger is insert-only.

A scratch probe on SQLite 3.54.1 sought one
key with `SEARCH` on the entry primary key,
`key=? AND value=?`, covering. A bad body
inserted no entry and did not fail the pair
insert. The text field was stored. The numeric
field was not.

`schema_marker` is one column, `"only" INTEGER
PRIMARY KEY CHECK ("only" = 1)`.

`hasSchema` is that row, the Postgres signal.
`seedTransaction` checks out a writer worker,
uses `BEGIN IMMEDIATE`, runs the DDL, then `fn`,
then the marker insert, then commits. A throw rolls all
of it back, so a failed seed leaves no table and
`hasSchema` is false.

`ensureTable` applies the DDL, including the
entry table and its trigger, and inserts the
nil root when `/migrations/` `0000-root` is
absent. It does not write the marker. `postSchemaCreation`
does what `ensureTable` does and then inserts the
marker if it is absent. A second call preserves
rows. The lifecycle test requires that shape:
`postSchemaCreation` makes `hasSchema` true, and
running it again keeps an appended row. Postgres
`postSchemaCreation` stays a marker insert. The
in-process tests use it as the creator, so the
SQLite method also creates.

`deleteSchema` drops the pairs table, the entry
table, and `schema_marker`.
`read` and `transaction` before the schema exists
throw `MissingTableError`.

## Statement

`executeLedger` runs one SQLite statement, ported
from `statementText`. The port keeps these rules:

- The head is the latest `PUT` or `DELETE` at
  `(path, name)`, ordered by `response_at` desc,
  then `id` desc.
- A row this statement inserts is not a head of
  this statement. Two document rows in one
  statement that share a head both name that head
  as `supersedes`, and the unique index rejects
  the statement.
- A later statement in the same transaction does
  see earlier inserts.
- `if_match`, sameness, and the all-or-nothing
  fold match the Postgres CTE. Any stale row makes
  the statement stale and inserts nothing. A
  matched row with no landing document row makes
  the statement matched and inserts nothing.
  Otherwise the statement lands, and only a
  raw-land row is inserted.
- A `PUT` whose head exists and whose head method
  is `PUT` overlays `200` onto the status line.
  A genesis `PUT`, and a `PUT` over a `DELETE`,
  keep the prefix. `DELETE` and `POST` do not
  overlay.
- The stored response is that prefix, the IMF
  date of the stamp, and the suffix.
- Hashes are `sha256(salt ‖ message)` and
  `sha256(secrets)`, then the pair root.
- `POST` is not a head and is not in the
  succession index.
- The answer has one row per input, in input
  order, with the same fields
  `StatementAnswer` carries. `inserted` stays a
  JS derivation: both the statement outcome and
  the raw outcome are `land`.

`pg_notify` is not in the SQLite statement. The
notify bind is accepted and ignored. Nothing in
the server listens. The browser bell stays the
client's `fusion-angle:data` channel.

The injected `now` argument is ignored, as
Postgres ignores it.

The stamp is minted in the statement. No head: the
wall clock, formatted to six digits. A head, for
every attempt class: the later of that clock and
one microsecond past the head. A coarser wall
clock pads the unused fractional digits with zero.
The step-forward rule still moves a successor past
its head. Ties are allowed. `id` breaks them.
`nowUtc`'s process-local counter is not this clock.

Hash, pair root, IMF date, body bytes, body JSON,
request-id, and the clock are registered
functions. Where a TypeScript twin already exists
(`pairRootHex`, `imfFixdate`, the body split the
classifier uses), the function calls that twin.
Where the twin is the Postgres function
(`fa_message_body_json`, `fa_request_id_of`), the
registered function follows that function's
contract. A bad invitation body is a non-match.
It does not throw. The same vectors the Postgres
suite already runs are the pin, executed here
through the registered functions. The live
Postgres functions stay the other witness.

`GREATEST` is `max`. `bool_or() OVER ()` is `max`
of a 0/1 flag over the same window. `LEFT JOIN
LATERAL` is a correlated subquery with
`ORDER BY … LIMIT 1`. `SELECT DISTINCT ON` in the
invitation read is a window or a grouped max.
The SQLite collection-head read returns the same
rows as the Postgres skip scan. It is a grouped
query or a window. It is not a recursive walk.
Postgres keeps its recursive scan.

The organization gate runs before the statement,
in the same cases as Postgres. A roster row's
organization must already have its genesis `PUT`
at supersedes nil, unless this statement itself
PUTs that organization. The excuse is the one
both backends have today. There is no
`FOR SHARE` and no `FOR UPDATE`.

## Transactions

`read` does not `BEGIN`. It uses a reader
worker, with `query_only=ON`. An open write on
a writer worker is invisible. The
standalone-read pin holds: during an open
write the read returns the committed rows.

`transaction` checks out a writer worker, runs
`fn`, and commits or rolls back. `readwrite` is
`BEGIN IMMEDIATE`. `readonly` is `BEGIN` and
does not take the reserved lock. The `Tx` keeps
that worker. Nested
work on that `Tx` does not check out another.
A bare `executeLedger` checks out a writer only
when no transaction is open, and returns it
when the statement finishes. This replaces the
memory serializer. Callers already pass the
open `Tx` for nested work. A nested
`transaction` that ignores the open `Tx`
checks out a second worker and waits on the
reserved lock the outer transaction holds.

`TxMode` `'readonly'` makes `append` and
`holdOrganization` throw. `executeLedger` does
not consult the mode. Postgres has the same
split.

SQLite leaves the transaction open when a
statement fails a constraint. Postgres aborts it,
which is why the Postgres path uses a savepoint.
The SQLite statement inside an open transaction
also runs in a savepoint. On a succession or
primary-key failure the backend rolls back to
that savepoint, maps the error, and leaves the
outer transaction usable.

There is no JavaScript mutex. A second write
transaction checks out another writer worker
and waits inside SQLite, up to `busy_timeout`.
Writer connections use 30000 ms, the server's
statement timeout. Reader connections use 0.
The wait runs on the waiter's worker, so the
holder's next statement still runs, and the
request isolate stays free. A scratch probe
held `BEGIN IMMEDIATE` on one worker. The
second worker was still waiting after 200 ms.
A read on the reader worker answered during
that wait. The second begin finished after
the first commit.

When every writer worker is checked out, the
next checkout waits asynchronously up to
5000 ms, the server's pool acquire timeout,
and then throws.

SQLite allows one writer. `BEGIN IMMEDIATE`
holds the reserved lock until commit, so two
write transactions do not run their writes
together. Two flow writes wait. Postgres lets
two `FOR SHARE` holders proceed, and that
observation stays a `./test postgres` pin.
This backend grows no row locks.

`holdOrganization` requires the genesis row.
It takes no lock of its own.

`append` is `INSERT … ON CONFLICT (id) DO
NOTHING`. A second id returns false. A second
`(path, name, supersedes)` for `PUT` or `DELETE`
raises the succession unique index. That raise
maps like the Postgres `append`: a unique-constraint
failure, not `SuccessionConflict`. Memory's
`append` allowed the second succession. The pin
moves to the Postgres outcome.

A primary key collision inside `executeLedger`,
including two new rows in one statement with the
same id, raises. Memory's ledger path let the
intra-statement pair through. The pin moves to
the primary key.

## Errors

The SQLite driver reports a unique failure as
`errcode` 2067. Before `mapStatementError`, the
backend presents the shape that mapper already
understands:

- Succession index: `code` `'23505'` and
  `constraint` `'fa_message_pairs_succession'`,
  which becomes `SuccessionConflict`.
- Primary key: `code` `'23505'` and `constraint`
  `'fa_message_pairs_pkey'`.
- A CHECK failure: `code` `'23514'` and the
  constraint name ending in `_chk`.

`refuseNextSuccessions` stays on this backend. It
throws `SuccessionConflict` before the statement,
and it does not mutate. Tests that cast
`db.backend as MemoryStorageBackend` cast
`SqliteBackend` instead.

`read` and `transaction` map a missing schema to
`MissingTableError`. Other mapped failures use
the messages `mapPostgresError` already produces
when the same constraint fires, so a caller sees
one vocabulary.

## Reads

Every full-pair read returns the seam's columns.
Wire and secret blobs become the latin-1 strings
the Postgres `entityOf` produces. Salts and
hashes become lowercase hex. Identifiers become
the base64url text.

Order, on every read the seam promises it, is
`response_at` ascending, then `id` ascending.
Heads use descending order and `LIMIT 1`.
`getAll` uses that order. Memory returned
insertion order. The live seed draws its member
pools from `humanMemberPoolsByOrganization` and
does not read `getAll`. The comment above that
function cites the memory insertion order and is
rewritten so it no longer does. A caller that
still treats `getAll` as write order names the
order it needs.

`getCollectionHeadPairs` returns live `PUT`
heads. A name whose latest document row is
`DELETE` is absent.

`getCollectionHeadPairsContaining` refuses any
path but `/invitations/` with the existing
`'no body index at '` error. One or more keys
seek `fa_message_pairs_body_entry` on
`(key, value)` and intersect `pair_id` when
the filter has several keys. The match is one
version, then that document's head, the same
rows the Postgres `@>` read returns. An empty
filter matches every JSON object at that path
and does not seek the entry index, because an
empty key set has nothing to look up. A
non-object, a JSON array, bad UTF-8, and bad
JSON are non-matches. A string filter does not
match a non-string JSON value.

`getCollectionHeadPairsBatch` is one statement,
so one snapshot. An empty list returns `[]` and
runs no SQL.

`getById` returns null when the id is absent.
The store above it still throws
`EntityNotFoundError`.

`tx.notify` is absent on read and write handles.

A fetched row is a copy. Mutating it does not
change the stored row.

## What stays Postgres

These behaviors need a second process or a
Postgres feature this backend does not grow:

- `pg_notify` and the test that `LISTEN`s
- `tests/pg-races.test.ts`, including two
  first-writers and two flow writes that do not
  wait
- `EXPLAIN`, `GRANT`, `DROP SCHEMA`, and
  `SHOW server_encoding`
- The GIN plan and the request-id expression
  index. SQLite pins a search of its entry
  index instead of the GIN plan
- `::text::timestamptz` on the Postgres `append`
  bind

A worker runs one statement to completion. The
next write sees the commit. A read can run
during an open write and sees the committed
rows. Overlapping snapshots that both miss a
head are a Postgres witness. The statement
does not yield in the middle to manufacture
that race.

## Tests

Layer 1 store acceptance runs on `SqliteBackend`.
So does every test that constructs
`memoryDbAdapter` or `MemoryStorageBackend`. The
Postgres files stay on Postgres.

New pins, at Layer 1:

- A CHECK failure for path, method, salt length,
  and hash length.
- The succession index rejects a second `PUT`
  with the same `(path, name, supersedes)`,
  including two rows of one statement.
- The primary key rejects a duplicate id.
- A standalone read during an open write sees
  the committed rows, and the write then
  commits.
- `EXPLAIN QUERY PLAN` for a one-key
  containing read searches
  `fa_message_pairs_body_entry` on `key` and
  `value`. It does not scan
  `fa_message_pairs` for the filter.
- A second write waits on another worker while
  a read issued during that wait returns. A
  short `busyTimeoutMs` pins the timeout.
- `ORDER BY id` matches `compareIdentifiers`
  on values whose ASCII order differs.
- A successor stamp is one microsecond past its
  head when the clock does not move.
- A seed that throws leaves no table and
  `hasSchema` false. A seed that commits writes
  the marker.
- A succession failure inside an open
  transaction leaves that transaction usable.
- Digests from the registered functions equal
  `pairRootHex` on the shared vectors.

A test that asserts an injected `now` was stored
changes to the clock rule, or leaves if it was
only pinning the memory clock. An outcome
assertion stays.

`tests/pg-identifier-order.test.ts` compares this
backend with Postgres where it now compares
memory with Postgres.

`refuseNextSuccessions` remains the way a test
forces a succession refusal without a second
writer.

## Performance

Scratch measurements on this machine, Deno 2.9.8,
SQLite 3.54.1. Each figure is the median. They
are a floor for the port, not a suite result.
They ran on the calling thread, with no worker
hop and no entry-table trigger. The suite
oracle below is the number that includes both.

WAL file, `synchronous=OFF`. One statement does
the head read, a blob compare, one SHA-256, and
the insert. 1,800 ops in one transaction:
32 ms, 0.018 ms each.

A heavier `:memory:` statement with five SHA-256
calls, 1,800 ops, one transaction: 68 ms,
0.038 ms each.

The memory backend's shallow copy and scan, one
write, no classification. An 1,800-row table:
0.012 ms. A 200-row table: 0.0014 ms.

Numbers already in the repo, not re-measured
here: memory seed 851 ms, Postgres seed 866 ms,
one memory landing about 130 ms, rehearsal
707 ms (`TODO.md`, the seed probe). The
rehearsal is the large part of the seed.

The oracle is three `./test` runs before the
backend swap and three after, on this class of
machine. The sketch puts the per-statement cost
in the same band as today's landing. A result
several times the current suite is a stop, and
the port is what gets looked at. Postgres is not
changed to make the SQLite path faster.

## Files

New:

- `api/backend-sqlite.ts`
- `api/sqlite-worker.ts`
- `api/db-sqlite.ts`
- `api/schema-sqlite.ts`
- `api/ledger-statement-sqlite.ts`

Removed when the suite is on SQLite:

- `api/backend-memory.ts`
- `api/db-memory.ts`
- `api/backend-buffer-tx.ts`

Untouched on purpose:

- `api/ledger-statement-sql.ts`
- `api/schema-postgres.ts`
- `api/backend-postgres.ts`
- `shared/ledger-statement.ts`

`classifyStatement` stays the pin oracle. A call
site that existed only for the memory write
moves off it.

Call sites of `memoryDbAdapter` and
`MemoryStorageBackend` move to the SQLite names.
`server/boot.ts`, `server/postgres-seed.ts`, and
`server/postgres-wipe.ts` stay on Postgres.

## Docs

Current-state prose moves with the seat.
`SCHEMA.md` stops describing an in-process map
and names the entry index as SQLite's stand-in
for the GIN, not as a second product table.
`AGENTS.md` stops calling the suite and the seed
scratch a memory backend, and stops describing
the memory serializer. `TEST-PLAN.md` and
`measurements/probes/README.md` name this
backend where they name that seat. Historical
specs stay as written.

`TODO.md` retires the bullets whose cited code
is the memory sort helper and the whole-table
copy. The rehearsal-cache bullet stays. Its
"memory backend" wording points at this
backend.

## Out of scope

A SQLite mode of `fusion-angle serve`. A durable
database path an operator configures. Filesystem
permission for the compiled binary. `LISTEN`.
Two writers at once, and emulated row locks.
A SQL generator shared with Postgres. Deleting
`classifyStatement`. Editing the Postgres
statement, its indexes, or its locks. Slowing
Postgres down.
