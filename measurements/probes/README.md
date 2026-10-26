# Ledger probes

The scripts behind the figures TODO.md's ledger items call
"measured", recovered from the sessions that ran them:
items 0 and 1, and 0f and 0h, which were items 2 and 3
when these probes ran.
Items 0 and 1 have landed and left TODO.md; their
specs run from
`docs/superpowers/specs/2026-09-23-ledger-store-design.md`
through `2026-10-04-work-order-events-design.md`.
Postgres probes ran on Postgres 18.6 in Docker, except
membership-gin, which follows compose (last run on
18.7); Deno probes on Deno 2.9.6. Each script is as
it ran, except that the Deno probes' imports now
point into this tree instead of a retired worktree,
and the two drivers read their URL from
`FA_PROBE_POSTGRES_URL` instead of a literal.

None of these gates anything. `./bin/test validate` neither
lints nor type-checks this directory. The ledger sweep in
TODO.md's `## Later work` is their successor.

## succession/ (2026-09-21)

`setup.sql` builds the succession index, the root row, the
PII policy, and an api view; the timing scripts pipe into a
container named `fa-rethink-probe` as the `postgres`
superuser.

- `p1.sql` — item 0h: the owner writes `/definition/` (now
  `/migrations/`) through the table while the policy
  refuses it to the api.
- `p3-load.sql`, `p3-time.sh` — item 1: 200 documents at
  10, 250, and 2,500 versions; today's `DISTINCT ON`
  against the skip walk, owner on the bare table and a
  member of `fa_api` through the fence.
- `p4-load.sql`, `p4-time.sh` — item 1: the shapes where
  the walk loses, 10,000 documents of one version among
  them, and the break-even.
- `p5.sql` — item 0f: the whole fence on the table itself
  with two roles and no api view.

## fence/ (2026-09-19 to 2026-09-20)

Roles here are the probe's own (`ledger_owner`,
`ledger_app`, `fa_api_gate`), not the plan's names. The
drivers expect logins `api_login` and `owner_login` on the
probe container, members of the roles the SQL creates.

- `probe.sql`, `probe.out` — item 0f: `RETURNING` needs
  SELECT on the returned columns; a plain view leaks a
  hidden row through a failing cast; column grants against
  a definer function.
- `ab.sql`, `shape.sql` — item 0: the statement shapes: a
  composed write in one INSERT with the bell, a blind PUT
  whose head is a CTE, the same PUT landing nothing, a
  stale latch refused by the index.
- `q2setup.sql`, `q.sql`, `leak2.sql`, `cost.sql`,
  `variants.sql` — item 0f: 262,000 rows; the row policy
  against the barrier view and the plain view on the head
  read; the leak a plain view allows.
- `least.sql`, `asapi.sql`, `defaults.sql` — item 0f: what a
  fresh role can do, and the four revokes only a superuser
  can make.
- `prefix.sql` — item 0f: prefixed roles, a host login joined
  by membership, a role created twice, roles surviving the
  schema drop and seen from another database.
- `roles.sql` — physical erasure: the eraser's delete-only
  view and the archiver's view.
- `runner.sql`, `refence.sql` — item 0h: two runners on one
  migration, and a failed step rolling back the fence and
  the document.
- `seedtx.sql`, `seeddriver.ts` — item 0: the seed as one
  transaction, batched, rolling back its DDL.
- `driver.ts`, `loads.ts` — item 0f: postgres.js with
  `fetch_types: false`.

## mock-data/ (2026-09-19)

Run from the repository root under the SQLite backend.

- `list-size-probe.ts` to `list-size-probe-4.ts` — item 1:
  a part's cost, the list growth, and the gzipped shapes.
- `instance-probe.ts` — item 1: instance revisions storing
  `{}` as their response body.
- `versions.ts` — item 0f: the mock ledger's version depth
  per document.
- `head-etag.ts` (2026-09-30) — item 1: whether every PUT
  head's stored `etag` line names its own pair and carries
  a body and a `content-type`, which a head read serves
  as stored. Done: head reads serve these lines
  (`tests/head-names-itself.test.ts` pins the
  invariant).

## store/ (2026-09-23)

Item 0's write-enforcement figure. Postgres 18.6 in a
container named `fa-store-probe`, database `probe`, tmpfs
on `/var/lib/postgresql`, the compose shape. `setup.sql`
loads the 262,000-row table three times. `time.sh` reports
the median of seven `EXPLAIN ANALYZE` execution times
after one warmup. `checks.sql` is the refusal each shape
makes.

- `setup.sql`, `none.sql`, `omit.sql`, `time.sh` — the
  bare INSERT that mints in the statement, the same write
  with a `BEFORE INSERT` trigger owned by `fa_owner`, and
  column grants that omit the minted columns. The figure
  the store spec cites.
- `checks.sql` — naming `response_at` under the grant is
  refused, and an invented `supersedes` raises in the
  trigger.

## seed/ (2026-09-23, 2026-09-24)

Item 0's seed figures, and the rehearsal transaction's.
Run from the repository root. `landing.ts`, and
`rehearsal.ts` for its Postgres figure, also need
Postgres 18.6 in a container named `fa-seed-probe`,
database `probe`, tmpfs on `/var/lib/postgresql`, the
compose shape, on host port 55433, named by
`FA_PROBE_POSTGRES_URL`.

- `shape.ts` — the seed on the SQLite backend: pairs by
  method, chain depth, re-creations after a DELETE,
  operation ids, bytes, and the POST whose body equals the
  document it shares a name with.
- `landing.ts` — the seed spec's sequence: rehearse the
  mock-data seed on a scratch SQLite backend, record each
  statement, and land the recordings by depth in one
  Postgres transaction with the DDL and the root. `fail`
  breaks the last batch; `full` pads the first batch to
  2,340 rows.
- `repoint.ts` — a default-organization PUT to a second
  organization answers 200, and the default stays.
- `rehearsal.ts` — the rehearsal transaction spec's
  figures, as they ran at its base and its head: the
  rehearsal's recorded statements replayed through a
  fresh rehearsal by depth, the rehearsal alone, and a
  SQLite seed, medians of seven; with
  `FA_PROBE_POSTGRES_URL`, a Postgres seed on a fresh
  public schema, medians of three. It no longer runs:
  at `c36020172` its replay throws "no document for
  organization" before it prints, because it predates
  the organization hold.

## serve/ (2026-09-18, 2026-09-22)

- `serve-probe.ts` — item 0: `Deno.serve` keeps a `date` it
  is given, and how it orders and cases header lines.
- `serve-probe-2.ts` — cachability: whether `Deno.serve`
  compresses and what that does to a strong ETag.
- `chunked-framing.ts` — the store spec: a chunked request
  reaches the handler de-chunked with its
  `transfer-encoding` line and no `content-length`.

## membership-gin/ (2026-10-01, 2026-11-21)

The image compose.yaml runs: `setup.sh` reads it, so
the probe follows the product. Last run on
`postgres:18.7`; the server reports
`PostgreSQL 18.7 (Debian 18.7-1.pgdg13+5)`.
Container `fa-gin-probe`, database `probe`, tmpfs on
`/var/lib/postgresql`, not compose. From the worktree:

    sh measurements/probes/membership-gin/setup.sh
    sh measurements/probes/membership-gin/time.sh

`time.sh` starts the container when it is not already
running, and removes `fa-gin-probe` when it finishes.

- `setup.sh` — starts `fa-gin-probe` and waits until
  `pg_isready`. A running container of that name is
  refused. A stopped leftover of that name is removed.
- `seed.sql` — printed `POSTGRES_SCHEMA`, then 10,000
  membership PUT pairs at `/invitations/` across 100
  organizations, 100 identities each. Names are
  `organizationId:identityId`. Each response is an
  HTTP message: a status line, content-type
  application/json, and a JSON object with
  `organization_id`, `identity_id`, and state
  `accepted`.
- `time.sh` — median of seven warm `EXPLAIN ANALYZE`
  runs (eight executions, drop the first), with
  `fa_message_pairs_body` and without it. The index
  is dropped between the legs and recreated after.

Indexed insert 119.320 ms; unindexed insert 95.415 ms.
After `ANALYZE` on the indexed load, the table is
6832128 bytes and the index is 622592 bytes. The
organization view is 1.513 ms with the index (a bitmap
index scan of `fa_message_pairs_body`) and 15.284 ms
as a sequential scan (`enable_bitmapscan` off and
`enable_indexscan` off).

## layer-one/ (2026-11-23)

The figures in
`docs/superpowers/specs/faster-layer-one-design.md`: where
`./bin/test`'s seconds go, and what one mock seed costs. Deno
2.9.8, one 16-core machine shared with three other
suites, so every figure carries its load. Run from the
repository root.

- `seed-time.ts` — `seededMockDb()` alone, one unmeasured
  seed and then seven timed. It takes the tree's root as
  a `file:` URL, so it times the seed at any commit from
  a `git archive` snapshot before a test file seeds once;
  from that change on, `seededMockDb()` copies the file's
  seed after its first call, and the probe times copies.
- `seed-pair.ts` — two trees in one process, a seed from
  each in turn, the order alternating: the median of the
  per-round ratios, wall and CPU. A pair shares its load,
  so the ratio holds when the machine is busy. It times
  seeds only in trees before a test file seeds once.
- `worker-spans.ts` — a fifth `--preload` for one run of
  the memory suite: each worker's load span and test
  span, one JSON line each, to `FA_PROBE_SPANS`.
- `seed-spans.patch` — the temporary source patch beside
  it: each `seededMockDb()`, rehearsal, and landing writes
  its span to the same file. Apply it with `patch -p1`,
  run, and reverse it with `patch -R -p1`; it is as it
  applied at `c36020172`. Three tests fail under it, the
  ones that fence permissions around a seed. Its
  `tests/mock-seed.ts` hunk no longer applies once a test
  file seeds once (the commit after `6981d40aa`); its
  `api/ledger-seed.ts` hunks still do.
- `spans.ts` — sums that file: loading against testing,
  the seed's share, the longest workers, and the run
  replayed on the slot count it is given, with the
  longest worker whole and split.
- `profile-self.ts` — self time by function and by file
  in a `deno run --cpu-prof` profile.

## Figures whose script did not survive

Stated in TODO.md as measured, or here for an item that
has landed; re-measure when the statement exists.

- layer-one, 2026-11-23, figures in
  `docs/superpowers/specs/faster-layer-one-design.md`
  taken by throwaway scripts outside the tree: the
  `crypto.subtle.digest` calls counted through one seed
  at each commit of the regression table (31,379 at
  `c36020172`; 22.7 MB, 725 bytes a call) and the ten
  million a run makes; the synchronous digest, a
  snapshot whose `shared/digest.ts` hashes through
  `node:crypto` paired against the tree by
  `seed-pair.ts`; the slim preload, two hundred
  one-line test files under each preload; row hashes
  under `Promise.all`; and the table copy per bare
  statement, 0.8 to 1.9 µs for 2,300 rows
- item 0, landed, on 18.6: inside one statement
  `clock_timestamp()` never steps back but ties — 149,680
  of 200,000 minimal rows, 0 of 200,000 rows carrying 300
  bytes and two uuids — and a predecessor landing in the
  same statement is not visible to it. With the bare
  clock, a step back stamps a successor before its
  predecessor: reads serve the predecessor and every blind
  PUT names it and is refused, for good. With the rule (the
  later of the clock and the predecessor's stamp plus one
  microsecond) the successor lands one microsecond after
  its predecessor, and after a step back of N that
  document's stamps and its `date` run up to N ahead of the
  clock until it catches up. The seed's multi-row helper
  landed 5,000 pairs in ten statements under
  `fetch_types: false`, and a failed batch left no table.
- item 0f: a grant only the creator or a superuser may make;
  `fa_owner` owning what a session creates after `SET
  ROLE`; the image's `POSTGRES_USER` as a superuser
- item 0h: the privilege functions under revoked catalog
  reads; a head read after a column added by hand; `CREATE
  INDEX CONCURRENTLY` inside a transaction
- item 6: `pg_dump` against the archiver's view
- physical erasure: a check-option view refusing another
  path
