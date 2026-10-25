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
`synchronous=OFF` and `busy_timeout=0`. A blocking
wait would freeze the isolate. Durability does not
matter: the file is process-local, and a crash may
drop it.

Two connections:

- The writer holds transactions.
- The reader serves `read()`, with `query_only=ON`.

A private `:memory:` database is one connection, so
a read during an open write cannot see the last
commit. Shared-cache memory deadlocks when both
connections have read and one then writes. WAL does
neither. A scratch probe on this machine opened a
write, inserted a row, and left it uncommitted. The
reader counted 0 rows of that insert.

`./test` and `./test browser` already pass
`--allow-read` and `--allow-write`. No flag change.

The backend implements `Disposable`. `close` closes
both connections and unlinks the database, the WAL,
and the shared-memory file. `deleteSchema` drops
the tables and keeps the file, so a later
`postSchemaCreation` on the same backend can
recreate them.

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

The request-id expression index and the invitation
GIN index are not created. Nothing in the product
reads the request-id index. Invitation containment
is a registered function, scanned. Postgres keeps
both indexes.

`schema_marker` is one column, `"only" INTEGER
PRIMARY KEY CHECK ("only" = 1)`.

`hasSchema` is that row, the Postgres signal.
`seedTransaction` runs the DDL, then `fn`, then
the marker insert, then commits. A throw rolls all
of it back, so a failed seed leaves no table and
`hasSchema` is false.

`ensureTable` applies the DDL and inserts the nil
root when `/migrations/` `0000-root` is absent. It
does not write the marker. `postSchemaCreation`
does what `ensureTable` does and then inserts the
marker if it is absent. A second call preserves
rows. The lifecycle test requires that shape:
`postSchemaCreation` makes `hasSchema` true, and
running it again keeps an appended row. Postgres
`postSchemaCreation` stays a marker insert. The
in-process tests use it as the creator, so the
SQLite method also creates.

`deleteSchema` drops both tables.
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

`read` does not `BEGIN`. It uses the reader
connection. An open write on the writer is
invisible. The standalone-read pin holds: during
an open write the read returns the committed
rows.

`transaction` takes a lock on the writer, runs
`BEGIN`, runs `fn`, and commits or rolls back.
The lock is reentrant for that holder. Nested
work receives the open `Tx` and does not acquire
again. A bare `executeLedger` acquires only when
no transaction is open. This replaces the memory
serializer. That serializer is not reentrant and
deadlocks if a transaction awaits another
transaction on the same backend. Callers already
pass the open `Tx` for nested work.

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

`holdOrganization` requires the genesis row. The
writer lock is held for the whole transaction, so
a second write on this backend waits. That is
stricter than Postgres, where two `FOR SHARE`
holders proceed. Two flow writes that do not wait
on each other stay a `./test postgres` pin.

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
`'no body index at '` error. Containment matches
`jsonb @>`: a JSON object, every entry equal, an
empty filter matching every JSON object. A
non-object, a JSON array, bad UTF-8, and bad
JSON are non-matches.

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
  index
- `::text::timestamptz` on the Postgres `append`
  bind

One isolate runs a synchronous statement to
completion. The next call sees the commit.
Overlapping snapshots that both miss a head are
a Postgres witness. The statement does not yield
in the middle to manufacture that race.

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
  the committed rows.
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
`SCHEMA.md` stops describing an in-process map.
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
database path an operator configures. `LISTEN`.
Emulated row locks. A SQL generator shared with
Postgres. Deleting `classifyStatement`. Editing
the Postgres statement, its indexes, or its
locks. Slowing Postgres down.
