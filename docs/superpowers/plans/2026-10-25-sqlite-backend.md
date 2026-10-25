# SQLite Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended)
> or superpowers:executing-plans to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking. Ride this spec's worktree (AGENTS.md
> § Worktrees). The plan is a dependency graph: dispatch
> by the graph, not by the numbering. One committing
> subagent at a time (the skill forbids parallel
> implementers). The topological order below is a valid
> serial schedule.

**Goal:** Replace the in-process memory backend with
SQLite that runs a dialect port of the ledger schema
and the one ledger statement on worker threads.

**Architecture:** The request isolate never constructs
`DatabaseSync` and never waits inside SQLite. Two
writer workers and one reader worker share one temp
WAL file. `BEGIN IMMEDIATE` is the write lock.
`classifyStatement` stays the pure spec and leaves
the write path. Postgres SQL, indexes, and locks stay
as they are. The suite moves onto `SqliteBackend`,
then the memory backend files are deleted.

**Tech Stack:** Deno 2.9.8, `node:sqlite` `DatabaseSync`
(SQLite 3.54.1), Deno workers, Deno.test, `@std/assert`.

**Spec:**
`docs/superpowers/specs/2026-10-25-sqlite-backend-design.md`

## Global Constraints

- **Worktree.** Commits land in
  `.worktrees/sqlite-backend` on branch
  `sqlite-backend`. Enter with `pushd` and leave
  with `popd`. Never commit on `master`. Do not
  create a worktree. Do not rebase, merge, land,
  force-push, or push.
- **Deno.** `export DENO_DIR="$TMPDIR/deno-dir"`
  before any `deno` command. Do not run `./test`
  or `./test validate` from an implementer.
  Scoped `deno test` is the task command. The
  controller owns the suite.
- **Seat.** No JavaScript write mutex. No
  `DatabaseSync` on the request isolate. No
  `busy_timeout` wait on that isolate. No yield
  inside a statement to fake a Postgres race.
  Empty blobs bind as a zero-length `Uint8Array`.
- **One `node:sqlite` import.** Only
  `api/sqlite-worker.ts`. Parents spawn it by
  URL. `api/sqlite-protocol.ts` exists so the
  parent can name the messages without importing
  the worker. `node:crypto` `createHash` lives
  in the worker, beside that import, because
  `DatabaseSync.function` is synchronous and
  `pairRootHex` returns a promise.
- **Untouched.** `api/ledger-statement-sql.ts`,
  `api/schema-postgres.ts`, `api/backend-postgres.ts`,
  `shared/ledger-statement.ts`, `server/boot.ts`,
  `server/postgres-seed.ts`, `server/postgres-wipe.ts`.
  No shared SQL generator. No edit to Postgres
  statements, indexes, or locks.
- **Out of scope.** Durable path, `serve` on
  SQLite, seed and wipe verbs, compiled-binary
  filesystem permission, `LISTEN`, two writers
  at once, row locks, deleting
  `classifyStatement`.
- **Commit.** One concern. Subject a single
  present-tense imperative line of about 50
  characters. Trailer only
  `Co-Authored-By: Grok 4.7 <noreply@x.ai>`.
  Do not change git config. The implementer
  commits. Reviewers do not.
- **Voice.** 78-character lines in code and
  scripts, 4-space indent. Spell organization.
  `RequestContext` stays first on client verbs.
  snake_case storage, camelCase domain.
- **TDD.** Each behavior task writes the failing
  test, watches it fail, then implements. Do not
  drop `--sanitize-ops` or `--sanitize-resources`.
  `close` the backend in a `finally`.

## Dispatch Protocol

`AGENTS.md § Subagents` binds every dispatch.

1. Every subagent prompt MUST begin with
   `Go to Medium Church!`
2. Then push down the voice, the seat rules,
   and the commandments the task names.
3. Subagents work in this worktree. Never pass
   `isolation: "worktree"`. Never create one.
4. **Who commits.** The implementer commits.
   One committing subagent at a time. Do not
   dispatch two implementers.
5. **Models.** Tasks 1, 2, 6, 8, and 9 are
   mechanical. Tasks 3 and 10 are integration.
   Tasks 4, 5, and 7 are the hard ports. Reviews
   use the most capable available model.
6. **Suite owner.** Implementers run the scoped
   command in the task. After Task 6 and before
   Task 7, the controller runs `./test` three
   times and records the medians. After Task 9,
   the controller runs `./test` three times
   again, then `./test validate` once. A median
   several times the baseline stops the port.
   Postgres is not changed to make SQLite faster.
   Implementers do not run those commands.
7. **Parallelism.** Tasks 7 and 8 are
   file-disjoint after Task 6. The graph still
   runs Task 7 before Task 8 so the swap list
   is the remainder. One committer.

## Graph

| Task | Predecessors | Unblocks |
|---|---|---|
| 1 Worker seat | none | 2 |
| 2 Schema DDL | 1 | 3 |
| 3 Registered functions | 2 | 4 |
| 4 Ledger statement | 3 | 5 |
| 5 SqliteBackend | 4 | 6 |
| 6 sqliteDbAdapter | 5 | 7 |
| 7 Retarget memory tests | 6 | 8 |
| 8 Seat the suite | 7 | 9 |
| 9 Remove memory backend | 8 | 10 |
| 10 Living docs | 9 | none |

Topological order: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10.

```dot
digraph sqlite_backend {
    rankdir=LR;
    T1 [label="T1 worker seat"];
    T2 [label="T2 schema DDL"];
    T3 [label="T3 functions"];
    T4 [label="T4 statement"];
    T5 [label="T5 SqliteBackend"];
    T6 [label="T6 adapter"];
    T7 [label="T7 retarget tests"];
    T8 [label="T8 seat the suite"];
    T9 [label="T9 remove memory"];
    T10 [label="T10 living docs"];
    T1 -> T2 -> T3 -> T4 -> T5 -> T6 -> T7;
    T7 -> T8 -> T9 -> T10;
}
```

## File Structure

| File | Responsibility | Task |
|---|---|---|
| `api/sqlite-protocol.ts` | parent messages, no `node:` | 1 |
| `api/sqlite-worker.ts` | only `node:sqlite` import | 1, 3 |
| `api/schema-sqlite.ts` | DDL, drop, trigger | 2 |
| `api/ledger-statement-sqlite.ts` | pure helpers, statement text | 3, 4 |
| `api/backend-sqlite.ts` | `StorageBackend` pool | 5 |
| `api/db-sqlite.ts` | `sqliteDbAdapter` | 6 |
| `tests/sqlite-worker.test.ts` | seat pin | 1 |
| `tests/schema-sqlite.test.ts` | CHECK names, drop | 2 |
| `tests/sqlite-functions.test.ts` | digests, trigger | 3 |
| `tests/ledger-statement-sqlite.test.ts` | statement rules | 4 |
| `tests/backend-sqlite.test.ts` | Layer 1 pins | 5 |
| `tests/db-sqlite.test.ts` | adapter | 6 |
| memory-behavior tests | retarget | 7 |
| remaining call sites | rename | 8 |
| memory backend modules | deleted | 9 |
| living docs and comments | current-state prose | 10 |

## Spec Coverage

| Spec section | Task |
|---|---|
| Decision: port runs; classifier stays off the write path | 4, 5 |
| Seat: `SqliteBackend`, `sqliteDbAdapter`, memory files leave | 5, 6, 8, 9 |
| Rehearsal scratch shares the open writer transaction | 5, 8 |
| Driver and file: workers, WAL, `synchronous=OFF`, widths, `close` | 1, 5 |
| Schema: STRICT, CHECKs, indexes, entry trigger, marker lifecycle | 2, 3, 5 |
| Statement: head, fold, overlay, hashes, stamp | 3, 4, 5 |
| Statement ignores `pg_notify` and the caller clock | 4 |
| Transactions: BEGIN IMMEDIATE, savepoint, no JS mutex | 5 |
| `append` succession is a unique-constraint failure | 5 |
| Errors: 2067 presented as `23505` / `23514` before the mapper | 5 |
| Reads: order, heads, containing, batch, copies, no `notify` | 5 |
| What stays Postgres | no task edits those files |
| New Layer 1 pins | 5, and Task 7 keeps the old outcomes |
| `pg-identifier-order` memory half | 7 |
| Performance oracle | controller, between 6 and 7, and after 9 |
| Files | 1–6 create, 9 deletes |
| Docs | 10 |
| Out of scope | no task |

---

### Task 1: Open the SQLite worker seat

**Depends on:** nothing. **Unblocks:** Task 2.

**Files:**
- Create: `api/sqlite-protocol.ts`
- Create: `api/sqlite-worker.ts`
- Test: `tests/sqlite-worker.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `SQLITE_WRITER_BUSY_TIMEOUT_MS` (30000),
  `SQLITE_READER_BUSY_TIMEOUT_MS` (0),
  `SQLITE_ACQUIRE_TIMEOUT_MS` (5000),
  `SQLITE_WRITER_COUNT` (2), `SQLITE_READER_COUNT` (1),
  `SqliteBind`, `SqliteRow`, `SqliteWorkerRequest`,
  `SqliteWorkerReply`, `SqliteDriverError`, and
  `SqliteConnection`. The parent imports only
  `api/sqlite-protocol.ts`. `open` spawns
  `api/sqlite-worker.ts` by URL.

```ts
static open(
    file: string,
    role: 'writer' | 'reader',
    busyTimeoutMs: number,
): Promise<SqliteConnection>;
query(
    sql: string,
    params?: readonly SqliteBind[],
): Promise<readonly SqliteRow[]>;
exec(
    sql: string,
    params?: readonly SqliteBind[],
): Promise<readonly SqliteRow[]>;
begin(immediate: boolean): Promise<void>;
commit(): Promise<void>;
rollback(): Promise<void>;
savepoint(name: string): Promise<void>;
release(name: string): Promise<void>;
rollbackTo(name: string): Promise<void>;
close(): Promise<void>;
```

`query` and `exec` return rows (`exec` returns
`[]`). Omitted params are `[]`. `exec` with an
empty params array runs `DatabaseSync.exec`, so
a schema script is one call. `exec` with params
prepares one statement. `close` is idempotent.
The last close of a file unlinks that file, its
`-wal`, and its `-shm`. An earlier close leaves
the file for the connections still open on it.

**Constraints:**
- Commandments: I Reliability, X Atomicity,
  VI Immutability. Abominations: Shared Mutable
  State, Global State, Resource Abandonment,
  Swallowed Failures, Magical Values.
- `DatabaseSync` is constructed only in
  `api/sqlite-worker.ts`. The parent never imports
  that module. No JavaScript write mutex. The
  isolate awaits a reply; it does not wait on
  `busy_timeout` and does not yield inside a
  statement.
- `open` on the worker, in order: construct
  `DatabaseSync`, `PRAGMA journal_mode = WAL`,
  `PRAGMA synchronous = OFF`,
  `PRAGMA busy_timeout = <integer>`, and for a
  reader `PRAGMA query_only = ON`. Cache prepared
  statements. Keep the connection in a field on
  the seat so a statement is not the only live
  reference.
- A SQLite throw replies
  `{ ok: false, message, errcode }` and does not
  kill the worker. The parent throws
  `SqliteDriverError`. Empty blobs bind as a
  zero-length `Uint8Array`, never NULL.
- Do not register ledger functions. Do not create
  product tables. The test's `CREATE TABLE probe`
  is the only DDL. Do not edit any other file.

- [ ] **Step 1: Write the failing test**

Create `tests/sqlite-worker.test.ts`:

```ts
import {
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    SQLITE_READER_BUSY_TIMEOUT_MS,
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SqliteConnection,
    type SqliteBind,
    type SqliteRow,
} from '../api/sqlite-protocol.ts';

function cell(
    rows: readonly SqliteRow[],
    column: string,
): SqliteBind {
    const row = rows[0];
    if (row === undefined) {
        throw new Error('expected a sqlite row');
    }
    const value = row[column];
    if (value === undefined) {
        throw new Error(
            'expected sqlite column ' + column,
        );
    }
    return value;
}

async function closeBoth(
    reader: SqliteConnection | undefined,
    writer: SqliteConnection | undefined,
): Promise<void> {
    const errors: unknown[] = [];
    for (const connection of [reader, writer]) {
        if (connection === undefined) continue;
        try {
            await connection.close();
        } catch (caught) {
            errors.push(caught);
        }
    }
    const first = errors[0];
    if (first !== undefined) throw first;
}

async function removeIfPresent(
    path: string,
): Promise<void> {
    try {
        await Deno.remove(path);
    } catch (caught) {
        if (caught instanceof Deno.errors.NotFound) {
            return;
        }
        throw caught;
    }
}

function assertGone(path: string): Promise<void> {
    return assertRejects(
        () => Deno.stat(path),
        Deno.errors.NotFound,
    );
}

Deno.test('sqlite worker seat opens wal and hides'
    + ' an uncommitted insert', async () => {
    const file = await Deno.makeTempFile({
        prefix: 'fa-sqlite-',
    });
    let writer: SqliteConnection | undefined;
    let reader: SqliteConnection | undefined;
    try {
        writer = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        reader = await SqliteConnection.open(
            file,
            'reader',
            SQLITE_READER_BUSY_TIMEOUT_MS,
        );
        assertStrictEquals(
            cell(
                await writer.query(
                    'PRAGMA journal_mode',
                    [],
                ),
                'journal_mode',
            ),
            'wal',
        );
        assertStrictEquals(
            cell(
                await writer.query(
                    'PRAGMA synchronous',
                    [],
                ),
                'synchronous',
            ),
            0,
        );
        // SQLite names this result column timeout,
        // not busy_timeout.
        assertStrictEquals(
            cell(
                await writer.query(
                    'PRAGMA busy_timeout',
                    [],
                ),
                'timeout',
            ),
            30_000,
        );
        assertStrictEquals(
            cell(
                await reader.query(
                    'PRAGMA query_only',
                    [],
                ),
                'query_only',
            ),
            1,
        );
        assertStrictEquals(
            cell(
                await reader.query(
                    'PRAGMA busy_timeout',
                    [],
                ),
                'timeout',
            ),
            0,
        );
        // Create outside the transaction so the
        // reader sees the table and not the row.
        await writer.exec(
            'CREATE TABLE probe (n INTEGER)',
            [],
        );
        await writer.begin(true);
        await writer.exec(
            'INSERT INTO probe (n) VALUES (?)',
            [1],
        );
        assertStrictEquals(
            cell(
                await reader.query(
                    'SELECT count(*) AS n FROM probe',
                    [],
                ),
                'n',
            ),
            0,
        );
        await writer.commit();
        assertStrictEquals(
            cell(
                await reader.query(
                    'SELECT count(*) AS n FROM probe',
                    [],
                ),
                'n',
            ),
            1,
        );
        await Deno.stat(file);
        await Deno.stat(file + '-wal');
        await Deno.stat(file + '-shm');
        // Reader first. The last close unlinks
        // after its database close, so a sidecar
        // that close recreates is removed too.
        await reader.close();
        await writer.close();
        await assertGone(file);
        await assertGone(file + '-wal');
        await assertGone(file + '-shm');
    } finally {
        await closeBoth(reader, writer);
        await removeIfPresent(file);
        await removeIfPresent(file + '-wal');
        await removeIfPresent(file + '-shm');
    }
});

// A shell grep that fails looks like no matches.
// Read the modules and fail in the test instead.
const IMPORT_NODE_SQLITE = new RegExp(
    String.raw`(?:from|import)\s*\(?\s*`
        + String.raw`['"]node:sqlite['"]`,
);
const IMPORT_WORKER = new RegExp(
    String.raw`(?:from|import)\s*\(?\s*['"]`
        + String.raw`[^'"]*sqlite-worker\.ts['"]`,
);

function codeOf(source: string): string {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n')
        .map((line) => line.replace(/\/\/.*$/, ''))
        .join('\n');
}

async function walkTs(root: string): Promise<string[]> {
    const files: string[] = [];
    for await (const entry of Deno.readDir(root)) {
        const path = root + '/' + entry.name;
        if (entry.isDirectory) {
            files.push(...await walkTs(path));
        } else if (
            entry.isFile && entry.name.endsWith('.ts')
        ) {
            files.push(path);
        }
    }
    return files;
}

Deno.test('only the sqlite worker imports'
    + ' node:sqlite', async () => {
    const hits: string[] = [];
    const importers: string[] = [];
    const roots = [
        'api',
        'server',
        'shared',
        'web-app',
    ];
    for (const root of roots) {
        for (const path of await walkTs(root)) {
            const code = codeOf(
                await Deno.readTextFile(path),
            );
            if (IMPORT_NODE_SQLITE.test(code)) {
                hits.push(path);
            }
            if (IMPORT_WORKER.test(code)) {
                importers.push(path);
            }
        }
    }
    hits.sort();
    importers.sort();
    assertEquals(hits, ['api/sqlite-worker.ts']);
    assertEquals(importers, []);
});
```

- [ ] **Step 2: Run the test to verify it fails**

From
`/Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend`:

```bash
export DENO_DIR="$TMPDIR/deno-dir"
export JWT_HMAC_SIGNING_KEY="${JWT_HMAC_SIGNING_KEY:-test-hmac-signing-key}"
TZ=UTC deno test --frozen --no-check \
  --sanitize-ops --sanitize-resources \
  --allow-env --allow-read --allow-write \
  --allow-net \
  --allow-run=deno,./bin/serve,./deploy,sh,\
./test,./bin/postgres-wipe,\
./bin/postgres-seed,./bin/measure \
  --preload ./tests/hmac-test-key.ts \
  --preload ./tests/local-storage-stub.ts \
  --preload ./tests/session-storage-stub.ts \
  --preload ./tests/worker-name-prefix.ts \
  --parallel \
  tests/sqlite-worker.test.ts
```

Expected: FAIL, exit non-zero. The module
`api/sqlite-protocol.ts` or
`api/sqlite-worker.ts` is not found. Do not drop
sanitizer flags.

- [ ] **Step 3: Implement the protocol and the worker**

Create `api/sqlite-protocol.ts`:

```ts
// The request isolate posts here. DatabaseSync runs
// on the calling thread, so it stays in the worker
// module and this file never imports it.

export const SQLITE_WRITER_BUSY_TIMEOUT_MS = 30_000;
export const SQLITE_READER_BUSY_TIMEOUT_MS = 0;
export const SQLITE_ACQUIRE_TIMEOUT_MS = 5_000;
export const SQLITE_WRITER_COUNT = 2;
export const SQLITE_READER_COUNT = 1;

export type SqliteBind =
    | string
    | number
    | bigint
    | Uint8Array
    | null;

export type SqliteRow = Readonly<
    Record<string, SqliteBind>
>;

export type SqliteWorkerRequest =
    | {
        id: number;
        kind: 'open';
        file: string;
        role: 'writer' | 'reader';
        busyTimeoutMs: number;
    }
    | {
        id: number;
        kind: 'exec';
        sql: string;
        params: readonly SqliteBind[];
    }
    | {
        id: number;
        kind: 'query';
        sql: string;
        params: readonly SqliteBind[];
    }
    | {
        id: number;
        kind: 'begin';
        immediate: boolean;
    }
    | { id: number; kind: 'commit' }
    | { id: number; kind: 'rollback' }
    | {
        id: number;
        kind: 'savepoint';
        name: string;
    }
    | {
        id: number;
        kind: 'release';
        name: string;
    }
    | {
        id: number;
        kind: 'rollbackTo';
        name: string;
    }
    | { id: number; kind: 'close' };

export type SqliteWorkerReply =
    | {
        id: number;
        ok: true;
        rows: readonly SqliteRow[];
    }
    | {
        id: number;
        ok: false;
        message: string;
        errcode: number;
    };

export class SqliteDriverError extends Error {
    readonly errcode: number;

    constructor(message: string, errcode: number) {
        super(message);
        this.name = 'SqliteDriverError';
        this.errcode = errcode;
    }
}

type DropId<T> = T extends unknown
    ? Omit<T, 'id'>
    : never;

type SqliteWorkerCall = DropId<SqliteWorkerRequest>;

type Waiter = {
    resolve: (
        rows: readonly SqliteRow[],
    ) => void;
    reject: (caught: unknown) => void;
};

function isRecord(
    value: unknown,
): value is Record<string, unknown> {
    return typeof value === 'object'
        && value !== null;
}

function replyOf(data: unknown): SqliteWorkerReply {
    if (!isRecord(data)) {
        throw new Error('sqlite reply is malformed');
    }
    const id = data['id'];
    const ok = data['ok'];
    if (
        typeof id !== 'number'
        || typeof ok !== 'boolean'
    ) {
        throw new Error('sqlite reply is malformed');
    }
    if (ok) {
        const rows = data['rows'];
        if (!Array.isArray(rows)) {
            throw new Error(
                'sqlite reply is malformed',
            );
        }
        return {
            id,
            ok: true,
            rows: rows as readonly SqliteRow[],
        };
    }
    const message = data['message'];
    const errcode = data['errcode'];
    if (
        typeof message !== 'string'
        || typeof errcode !== 'number'
    ) {
        throw new Error('sqlite reply is malformed');
    }
    return { id, ok: false, message, errcode };
}

async function unlinkIfPresent(
    path: string,
): Promise<void> {
    try {
        await Deno.remove(path);
    } catch (caught) {
        if (caught instanceof Deno.errors.NotFound) {
            return;
        }
        throw caught;
    }
}

// The sibling close, or SQLite's own checkpoint,
// may already have unlinked a sidecar. Any other
// error is a real failure.
async function unlinkTrio(
    file: string,
): Promise<void> {
    await unlinkIfPresent(file);
    await unlinkIfPresent(file + '-wal');
    await unlinkIfPresent(file + '-shm');
}

// One file, several workers. Unlink on the last
// close, after that worker has closed its handle.
const openCounts = new Map<string, number>();

function retainFile(file: string): void {
    const count = openCounts.get(file) ?? 0;
    openCounts.set(file, count + 1);
}

function releaseFile(file: string): boolean {
    const left = (openCounts.get(file) ?? 1) - 1;
    if (left <= 0) {
        openCounts.delete(file);
        return true;
    }
    openCounts.set(file, left);
    return false;
}

export class SqliteConnection {
    readonly file: string;
    readonly #worker: Worker;
    #nextId = 1;
    #closed = false;
    readonly #pending = new Map<number, Waiter>();

    private constructor(
        file: string,
        worker: Worker,
    ) {
        this.file = file;
        this.#worker = worker;
        this.#worker.onmessage = (
            event: MessageEvent,
        ): void => {
            this.#receive(event.data);
        };
        this.#worker.onmessageerror = (): void => {
            this.#fail(new Error(
                'sqlite reply did not clone',
            ));
        };
        this.#worker.onerror = (
            event: ErrorEvent,
        ): void => {
            event.preventDefault();
            this.#fail(new Error(event.message));
        };
    }

    static async open(
        file: string,
        role: 'writer' | 'reader',
        busyTimeoutMs: number,
    ): Promise<SqliteConnection> {
        const worker = new Worker(
            new URL(
                './sqlite-worker.ts',
                import.meta.url,
            ),
            {
                type: 'module',
                name: 'sqlite-' + role,
            },
        );
        const connection = new SqliteConnection(
            file,
            worker,
        );
        try {
            await connection.#post({
                kind: 'open',
                file,
                role,
                busyTimeoutMs,
            });
            retainFile(file);
        } catch (caught) {
            connection.#closed = true;
            worker.terminate();
            connection.#fail(caught);
            throw caught;
        }
        return connection;
    }

    async query(
        sql: string,
        params: readonly SqliteBind[] = [],
    ): Promise<readonly SqliteRow[]> {
        this.#requireOpen();
        return await this.#post({
            kind: 'query',
            sql,
            params,
        });
    }

    async exec(
        sql: string,
        params: readonly SqliteBind[] = [],
    ): Promise<readonly SqliteRow[]> {
        this.#requireOpen();
        return await this.#post({
            kind: 'exec',
            sql,
            params,
        });
    }

    async begin(immediate: boolean): Promise<void> {
        this.#requireOpen();
        await this.#post({
            kind: 'begin',
            immediate,
        });
    }

    async commit(): Promise<void> {
        this.#requireOpen();
        await this.#post({ kind: 'commit' });
    }

    async rollback(): Promise<void> {
        this.#requireOpen();
        await this.#post({ kind: 'rollback' });
    }

    async savepoint(name: string): Promise<void> {
        this.#requireOpen();
        await this.#post({
            kind: 'savepoint',
            name,
        });
    }

    async release(name: string): Promise<void> {
        this.#requireOpen();
        await this.#post({ kind: 'release', name });
    }

    async rollbackTo(name: string): Promise<void> {
        this.#requireOpen();
        await this.#post({
            kind: 'rollbackTo',
            name,
        });
    }

    async close(): Promise<void> {
        if (this.#closed) return;
        this.#closed = true;
        const last = releaseFile(this.file);
        try {
            await this.#post({ kind: 'close' });
        } finally {
            this.#worker.terminate();
            this.#fail(new Error(
                'sqlite connection closed',
            ));
            if (last) await unlinkTrio(this.file);
        }
    }

    #requireOpen(): void {
        if (this.#closed) {
            throw new Error(
                'sqlite connection closed',
            );
        }
    }

    #post(
        call: SqliteWorkerCall,
    ): Promise<readonly SqliteRow[]> {
        const id = this.#nextId;
        this.#nextId += 1;
        const request = { ...call, id };
        return new Promise((resolve, reject) => {
            this.#pending.set(id, {
                resolve,
                reject,
            });
            this.#worker.postMessage(request);
        });
    }

    #receive(data: unknown): void {
        let reply: SqliteWorkerReply;
        try {
            reply = replyOf(data);
        } catch (caught) {
            this.#fail(caught);
            return;
        }
        const waiter = this.#pending.get(reply.id);
        this.#pending.delete(reply.id);
        if (waiter === undefined) {
            this.#fail(reply.ok
                ? new Error(
                    'sqlite reply '
                    + String(reply.id)
                    + ' has no waiter',
                )
                : new SqliteDriverError(
                    reply.message,
                    reply.errcode,
                ));
            return;
        }
        if (reply.ok) {
            waiter.resolve(reply.rows);
            return;
        }
        waiter.reject(new SqliteDriverError(
            reply.message,
            reply.errcode,
        ));
    }

    #fail(caught: unknown): void {
        const error = caught instanceof Error
            ? caught
            : new Error('sqlite worker failed');
        const waiters = [
            ...this.#pending.values(),
        ];
        this.#pending.clear();
        for (const waiter of waiters) {
            waiter.reject(error);
        }
    }
}
```

Create `api/sqlite-worker.ts`:

```ts
// DatabaseSync runs on this thread. The parent
// spawns this module by URL and never imports it.

import { DatabaseSync } from 'node:sqlite';
import type {
    SqliteBind,
    SqliteRow,
    SqliteWorkerReply,
    SqliteWorkerRequest,
} from './sqlite-protocol.ts';

const ERRCODE_UNREPORTED = 0;
const MISSING_REQUEST_ID = 0;

const KINDS = [
    'open',
    'exec',
    'query',
    'begin',
    'commit',
    'rollback',
    'savepoint',
    'release',
    'rollbackTo',
    'close',
] as const;

const SAVEPOINT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The database field keeps the connection alive.
// A statement alone is a weak reference in Deno,
// and collecting the connection throws
// "Database is already in use".
class SqliteWorkerSeat {
    readonly #database: DatabaseSync;
    readonly #statements = new Map<
        string,
        ReturnType<DatabaseSync['prepare']>
    >();

    constructor(database: DatabaseSync) {
        this.#database = database;
    }

    query(
        sql: string,
        params: readonly SqliteBind[],
    ): readonly SqliteRow[] {
        const prepared = this.#statement(sql);
        return prepared.all(
            ...binds(params),
        ) as readonly SqliteRow[];
    }

    exec(
        sql: string,
        params: readonly SqliteBind[],
    ): readonly SqliteRow[] {
        const prepared = this.#statement(sql);
        prepared.run(...binds(params));
        return [];
    }

    execLiteral(sql: string): readonly SqliteRow[] {
        this.#database.exec(sql);
        return [];
    }

    shutdown(): void {
        this.#statements.clear();
        this.#database.close();
    }

    #statement(sql: string) {
        const cached = this.#statements.get(sql);
        if (cached !== undefined) return cached;
        const prepared = this.#database.prepare(sql);
        this.#statements.set(sql, prepared);
        return prepared;
    }
}

let seat: SqliteWorkerSeat | undefined;

function knownKind(
    kind: string,
): kind is SqliteWorkerRequest['kind'] {
    return (
        KINDS as readonly string[]
    ).includes(kind);
}

function messageOf(caught: unknown): string {
    if (caught instanceof Error) {
        return caught.message;
    }
    return 'sqlite failed';
}

function errcodeOf(caught: unknown): number {
    if (
        typeof caught === 'object'
        && caught !== null
        && 'errcode' in caught
        && typeof caught.errcode === 'number'
    ) {
        return caught.errcode;
    }
    return ERRCODE_UNREPORTED;
}

function requestId(data: unknown): number {
    if (
        typeof data === 'object'
        && data !== null
        && 'id' in data
        && typeof data.id === 'number'
    ) {
        return data.id;
    }
    return MISSING_REQUEST_ID;
}

function isRequest(
    data: unknown,
): data is SqliteWorkerRequest {
    if (typeof data !== 'object' || data === null) {
        return false;
    }
    if (!('kind' in data) || !('id' in data)) {
        return false;
    }
    if (
        typeof data.kind !== 'string'
        || typeof data.id !== 'number'
    ) {
        return false;
    }
    return knownKind(data.kind);
}

// A zero-length copy stays a blob. Null is a
// different bind, and an empty blob is not null.
function binds(
    params: readonly SqliteBind[],
): SqliteBind[] {
    if (!Array.isArray(params)) {
        throw new Error(
            'sqlite params are not an array',
        );
    }
    return params.map((value) => {
        if (value === null) return null;
        if (typeof value === 'string') return value;
        if (typeof value === 'number') return value;
        if (typeof value === 'bigint') return value;
        if (value instanceof Uint8Array) {
            return new Uint8Array(value);
        }
        throw new Error(
            'sqlite bind is not a value',
        );
    });
}

function requireTimeout(
    busyTimeoutMs: number,
): void {
    if (
        Number.isInteger(busyTimeoutMs)
        && busyTimeoutMs >= 0
    ) {
        return;
    }
    throw new Error(
        'busy timeout must be a non-negative'
        + ' integer',
    );
}

function savepointSql(
    verb: 'SAVEPOINT' | 'RELEASE' | 'ROLLBACK TO',
    name: string,
): string {
    if (!SAVEPOINT_NAME.test(name)) {
        throw new Error(
            'savepoint name is not an identifier',
        );
    }
    return verb + ' ' + name;
}

function requireSeat(): SqliteWorkerSeat {
    if (seat === undefined) {
        throw new Error(
            'sqlite worker has no connection',
        );
    }
    return seat;
}

function openSeat(
    file: string,
    role: 'writer' | 'reader',
    busyTimeoutMs: number,
): void {
    if (seat !== undefined) {
        throw new Error(
            'sqlite worker is already open',
        );
    }
    if (role !== 'writer' && role !== 'reader') {
        throw new Error('sqlite role is unknown');
    }
    requireTimeout(busyTimeoutMs);
    const database = new DatabaseSync(file);
    try {
        database.exec('PRAGMA journal_mode = WAL');
        database.exec('PRAGMA synchronous = OFF');
        database.exec(
            'PRAGMA busy_timeout = '
            + busyTimeoutMs,
        );
        // query_only last, so the journal and
        // timeout pragmas still run on a reader.
        if (role === 'reader') {
            database.exec(
                'PRAGMA query_only = ON',
            );
        }
    } catch (caught) {
        database.close();
        throw caught;
    }
    seat = new SqliteWorkerSeat(database);
}

function rowsOf(
    request: SqliteWorkerRequest,
): readonly SqliteRow[] {
    if (!knownKind(request.kind)) {
        throw new Error(
            'sqlite request kind is unknown',
        );
    }
    switch (request.kind) {
        case 'open':
            openSeat(
                request.file,
                request.role,
                request.busyTimeoutMs,
            );
            return [];
        case 'exec':
            if (request.params.length === 0) {
                return requireSeat().execLiteral(
                    request.sql,
                );
            }
            return requireSeat().exec(
                request.sql,
                request.params,
            );
        case 'query':
            return requireSeat().query(
                request.sql,
                request.params,
            );
        case 'begin':
            if (
                typeof request.immediate
                    !== 'boolean'
            ) {
                throw new Error(
                    'sqlite begin is not a boolean',
                );
            }
            return requireSeat().execLiteral(
                request.immediate
                    ? 'BEGIN IMMEDIATE'
                    : 'BEGIN',
            );
        case 'commit':
            return requireSeat().execLiteral(
                'COMMIT',
            );
        case 'rollback':
            return requireSeat().execLiteral(
                'ROLLBACK',
            );
        case 'savepoint':
            return requireSeat().execLiteral(
                savepointSql(
                    'SAVEPOINT',
                    request.name,
                ),
            );
        case 'release':
            return requireSeat().execLiteral(
                savepointSql(
                    'RELEASE',
                    request.name,
                ),
            );
        case 'rollbackTo':
            return requireSeat().execLiteral(
                savepointSql(
                    'ROLLBACK TO',
                    request.name,
                ),
            );
        case 'close': {
            const open = seat;
            seat = undefined;
            if (open !== undefined) {
                open.shutdown();
            }
            return [];
        }
    }
}

const scope = self as unknown as Worker;

scope.onmessage = (event: MessageEvent): void => {
    const data: unknown = event.data;
    const id = requestId(data);
    try {
        if (!isRequest(data)) {
            throw new Error(
                'sqlite request is malformed',
            );
        }
        const reply: SqliteWorkerReply = {
            id: data.id,
            ok: true,
            rows: rowsOf(data),
        };
        scope.postMessage(reply);
    } catch (caught) {
        const reply: SqliteWorkerReply = {
            id,
            ok: false,
            message: messageOf(caught),
            errcode: errcodeOf(caught),
        };
        scope.postMessage(reply);
    }
};
```

- [ ] **Step 4: Run the test to verify it passes**

From
`/Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend`,
run the Step 2 command again. `close` runs in a
`finally`, so the sanitizers see each worker end.
Do not drop sanitizer flags.

Expected: PASS, exit 0.

- [ ] **Step 5: Commit**

Do not change git config. Do not push.

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git add \
  api/sqlite-protocol.ts \
  api/sqlite-worker.ts \
  tests/sqlite-worker.test.ts
git commit -m "$(cat <<'EOF'
Open the SQLite worker seat

Co-Authored-By: Grok 4.7 <noreply@x.ai>
EOF
)"
popd
```

---

### Task 2: Add the SQLite ledger schema

**Depends on:** Task 1. **Unblocks:** Task 3.

**Files:**
- Create: `api/schema-sqlite.ts`
- Create: `tests/schema-sqlite.test.ts`
- Do not modify: `api/schema-postgres.ts`
  (import `BODY_INDEXED_PATH` only)
- Do not modify: `api/sqlite-worker.ts`
- Do not modify: `api/sqlite-protocol.ts`
- Do not import `node:sqlite` in either new file

**Interfaces:**
- Consumes: Task 1, `api/sqlite-protocol.ts`.

`SqliteConnection.open(file, role, busyTimeoutMs)`
takes the temp path, `'writer'`, and
`SQLITE_WRITER_BUSY_TIMEOUT_MS`. `exec(sql)`
with no params runs the schema script.
`query(sql, binds)` runs one statement. Both
reject with an `Error` whose `message` is the
SQLite errmsg. A named CHECK errmsg contains
that constraint name, for example
`CHECK constraint failed:
fa_message_pairs_path_chk`. Do not replace it
with a generic failure string. A safe integer
comes back as `number`. A blob comes back as
`Uint8Array`. A zero-length `Uint8Array` binds
as a blob of length 0, not NULL. `SqliteBind`
includes `bigint` and `null`. This task calls
`open` only with `'writer'`.

- Produces: `api/schema-sqlite.ts`.

```typescript
export const SQLITE_SCHEMA: string;
export const SQLITE_DROP_SCHEMA: string;
```

Task 3 registers `fa_message_body_json` and
then inserts `/invitations/`. The trigger this
task creates is `fa_message_pairs_body_entry_insert`.
Its `WHEN` is `NEW.path =` the imported
`BODY_INDEXED_PATH`.

**Constraints:**
- III Uniformity. Column order matches
  `fa_message_pairs` in `api/schema-postgres.ts`.
  CHECK and index names match. Text is `TEXT`
  with no `COLLATE`. UUIDs and bytea are `BLOB`.
  `response_at` is `TEXT`.
- IV Logic. Path: `substr` first character and
  `substr` last character are `/`. Method:
  `length(method) > 0 AND method NOT GLOB
  '*[^A-Z]*'`. Each salt `length` is 16. Each
  hash `length` is 32, including `pair_hash`.
- VII Idempotency. `CREATE TABLE IF NOT EXISTS`,
  `CREATE INDEX IF NOT EXISTS`, and
  `CREATE TRIGGER IF NOT EXISTS`. A second
  `exec` of `SQLITE_SCHEMA` does not throw.
  `SQLITE_DROP_SCHEMA` drops
  `fa_message_pairs_body_entry`, then
  `fa_message_pairs`, then `schema_marker`.
  It does not drop the file. A later
  `SQLITE_SCHEMA` recreates the empty objects.
- No column `DEFAULT`. Every `fa_message_pairs`
  column and every entry column is `NOT NULL`.
  The entry table is not a foreign key.
  `schema_marker` is
  `"only" INTEGER PRIMARY KEY CHECK ("only" = 1)`,
  `STRICT`. No `fa_message_pairs_request_id`.
  No GIN index. No JavaScript write mutex.

- [ ] **Step 1: Write the failing test**

Create `tests/schema-sqlite.test.ts` with this
file. SQLite resolves `fa_message_body_json`
while preparing any `INSERT` on
`fa_message_pairs`, including a row whose path
the `WHEN` clause would skip. The insert tests
`exec` the schema, then drop that trigger, then
insert. They do not register the function and
they do not insert `/invitations/`. The catalog
test leaves the trigger in place and does not
insert.

```typescript
import {
    assert,
    assertEquals,
    assertRejects,
    assertStringIncludes,
} from '@std/assert';
import { BODY_INDEXED_PATH } from
    '../api/schema-postgres.ts';
import {
    SQLITE_DROP_SCHEMA,
    SQLITE_SCHEMA,
} from '../api/schema-sqlite.ts';
import {
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SqliteConnection,
    type SqliteBind,
    type SqliteRow,
} from '../api/sqlite-protocol.ts';
import {
    decodeIdentifier,
    generateIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';

const STAMP = '2026-10-25T00:00:00.000000Z';

const INSERT_PAIR =
    `INSERT INTO fa_message_pairs (
        id, operation_id, path, name, supersedes,
        requester_identity_id, method, response_at,
        request, request_salt, request_hash,
        request_secrets, request_secrets_hash,
        response, response_salt, response_hash,
        response_secrets, response_secrets_hash,
        pair_hash
    ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, ?,
        ?, ?, ?,
        ?, ?,
        ?
    )`;

const CATALOG =
    `SELECT type, name, sql
    FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'`;

const PAIR_COLUMNS = [
    ['id', 'BLOB'],
    ['operation_id', 'BLOB'],
    ['path', 'TEXT'],
    ['name', 'TEXT'],
    ['supersedes', 'BLOB'],
    ['requester_identity_id', 'TEXT'],
    ['method', 'TEXT'],
    ['response_at', 'TEXT'],
    ['request', 'BLOB'],
    ['request_salt', 'BLOB'],
    ['request_hash', 'BLOB'],
    ['request_secrets', 'BLOB'],
    ['request_secrets_hash', 'BLOB'],
    ['response', 'BLOB'],
    ['response_salt', 'BLOB'],
    ['response_hash', 'BLOB'],
    ['response_secrets', 'BLOB'],
    ['response_secrets_hash', 'BLOB'],
    ['pair_hash', 'BLOB'],
] as const;

function pairBinds(
    path: string,
    method: string,
    requestSalt: Uint8Array,
    pairHash: Uint8Array,
): SqliteBind[] {
    return [
        decodeIdentifier(generateIdentifier()),
        decodeIdentifier(generateIdentifier()),
        path,
        'pair',
        decodeIdentifier(NIL_IDENTIFIER),
        generateIdentifier(),
        method,
        STAMP,
        new Uint8Array(0),
        requestSalt,
        new Uint8Array(32),
        new Uint8Array(0),
        new Uint8Array(32),
        new Uint8Array(0),
        new Uint8Array(16),
        new Uint8Array(32),
        new Uint8Array(0),
        new Uint8Array(32),
        pairHash,
    ];
}

async function removeQuiet(
    path: string,
): Promise<void> {
    try {
        await Deno.remove(path);
    } catch (error) {
        if (!(error instanceof Deno.errors.NotFound)) {
            throw error;
        }
    }
}

async function withWriter(
    body: (
        db: SqliteConnection,
        file: string,
    ) => Promise<void>,
): Promise<void> {
    const file = await Deno.makeTempFile({
        prefix: 'fa-schema-',
        suffix: '.sqlite',
    });
    let db: SqliteConnection | undefined;
    try {
        db = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        await body(db, file);
    } finally {
        try {
            await db?.close();
        } finally {
            await removeQuiet(file);
            await removeQuiet(`${file}-wal`);
            await removeQuiet(`${file}-shm`);
        }
    }
}

async function catalog(
    db: SqliteConnection,
): Promise<readonly SqliteRow[]> {
    return await db.query(CATALOG, []);
}

function sqlOf(
    rows: readonly SqliteRow[],
    name: string,
): string {
    const row = rows.find((item) =>
        item['name'] === name
    );
    assert(row !== undefined, name);
    const sql = row['sql'];
    assert(typeof sql === 'string', name);
    return sql;
}

function assertObjects(
    rows: readonly SqliteRow[],
): void {
    assert(rows.some((row) =>
        row['type'] === 'table'
        && row['name'] === 'fa_message_pairs'
    ));
    assert(rows.some((row) =>
        row['type'] === 'table'
        && row['name'] === 'fa_message_pairs_body_entry'
    ));
    assert(rows.some((row) =>
        row['type'] === 'table'
        && row['name'] === 'schema_marker'
    ));
    assert(rows.some((row) =>
        row['type'] === 'index'
        && row['name'] === 'fa_message_pairs_document'
    ));
    assert(rows.some((row) =>
        row['type'] === 'index'
        && row['name'] === 'fa_message_pairs_collection'
    ));
    assert(rows.some((row) =>
        row['type'] === 'index'
        && row['name'] === 'fa_message_pairs_succession'
    ));
    assert(rows.some((row) =>
        row['type'] === 'trigger'
        && row['name']
            === 'fa_message_pairs_body_entry_insert'
    ));
    for (const row of rows) {
        assert(
            row['name'] !== 'fa_message_pairs_request_id',
        );
        assert(row['name'] !== 'fa_message_pairs_body');
    }
    const pairs = sqlOf(rows, 'fa_message_pairs');
    assertStringIncludes(
        pairs,
        'CONSTRAINT fa_message_pairs_pkey'
            + ' PRIMARY KEY (id)',
    );
    assertStringIncludes(pairs, 'STRICT');
    assertStringIncludes(
        sqlOf(rows, 'fa_message_pairs_body_entry'),
        'PRIMARY KEY (key, value, pair_id)',
    );
    assert(
        !sqlOf(rows, 'fa_message_pairs_body_entry')
            .includes('REFERENCES'),
    );
    assertStringIncludes(
        sqlOf(rows, 'schema_marker'),
        'CHECK ("only" = 1)',
    );
    const succession = sqlOf(
        rows,
        'fa_message_pairs_succession',
    );
    assertStringIncludes(
        succession,
        'CREATE UNIQUE INDEX',
    );
    assertStringIncludes(
        succession,
        "WHERE method IN ('PUT', 'DELETE')",
    );
    const trigger = sqlOf(
        rows,
        'fa_message_pairs_body_entry_insert',
    );
    assertStringIncludes(
        trigger,
        `NEW.path = '${BODY_INDEXED_PATH}'`,
    );
    assertStringIncludes(
        trigger,
        'fa_message_body_json(NEW.response)',
    );
    assertStringIncludes(
        trigger,
        "je.type = 'text'",
    );
}

async function insertPair(
    db: SqliteConnection,
    path: string,
    method: string,
    requestSalt: Uint8Array,
    pairHash: Uint8Array,
): Promise<void> {
    await db.query(
        INSERT_PAIR,
        pairBinds(
            path,
            method,
            requestSalt,
            pairHash,
        ),
    );
}

// Preparing an INSERT resolves
// fa_message_body_json even when WHEN is
// false. Drop the trigger until Task 3
// registers that function.
async function withChecks(
    body: (db: SqliteConnection) => Promise<void>,
): Promise<void> {
    await withWriter(async (db) => {
        await db.exec(SQLITE_SCHEMA);
        await db.exec(
            'DROP TRIGGER'
                + ' fa_message_pairs_body_entry_insert',
        );
        await body(db);
    });
}

Deno.test('the schema script cites no default', () => {
    assert(!SQLITE_SCHEMA.includes('DEFAULT'));
    assert(!SQLITE_SCHEMA.includes('COLLATE'));
    assert(!SQLITE_SCHEMA.includes('USING gin'));
    assert(!SQLITE_SCHEMA.includes(
        'fa_message_pairs_request_id',
    ));
    assertStringIncludes(
        SQLITE_SCHEMA,
        `NEW.path = '${BODY_INDEXED_PATH}'`,
    );
    assertStringIncludes(
        SQLITE_DROP_SCHEMA,
        'DROP TABLE IF EXISTS'
            + ' fa_message_pairs_body_entry;',
    );
    assertStringIncludes(
        SQLITE_DROP_SCHEMA,
        'DROP TABLE IF EXISTS fa_message_pairs;',
    );
    assertStringIncludes(
        SQLITE_DROP_SCHEMA,
        'DROP TABLE IF EXISTS schema_marker;',
    );
});

Deno.test(
    'sqlite master lists the ledger objects',
    async () => {
        await withWriter(async (db) => {
            await db.exec(SQLITE_SCHEMA);
            await db.exec(SQLITE_SCHEMA);
            const rows = await catalog(db);
            assertObjects(rows);
            const described = await db.query(
                `SELECT name, type,
                    "notnull" AS not_null
                FROM pragma_table_info(
                    'fa_message_pairs'
                )
                ORDER BY cid`,
                [],
            );
            assertEquals(
                described.length,
                PAIR_COLUMNS.length,
            );
            for (
                let i = 0;
                i < PAIR_COLUMNS.length;
                i++
            ) {
                const expected = PAIR_COLUMNS[i]!;
                const row = described[i]!;
                assertEquals(row['name'], expected[0]);
                assertEquals(row['type'], expected[1]);
                assertEquals(row['not_null'], 1);
            }
            const entry = await db.query(
                `SELECT name, type,
                    "notnull" AS not_null, pk
                FROM pragma_table_info(
                    'fa_message_pairs_body_entry'
                )
                ORDER BY cid`,
                [],
            );
            assertEquals(entry.length, 3);
            assertEquals(entry[0]!['name'], 'pair_id');
            assertEquals(entry[0]!['type'], 'BLOB');
            assertEquals(entry[0]!['not_null'], 1);
            assertEquals(entry[0]!['pk'], 3);
            assertEquals(entry[1]!['name'], 'key');
            assertEquals(entry[1]!['type'], 'TEXT');
            assertEquals(entry[1]!['not_null'], 1);
            assertEquals(entry[1]!['pk'], 1);
            assertEquals(entry[2]!['name'], 'value');
            assertEquals(entry[2]!['type'], 'TEXT');
            assertEquals(entry[2]!['not_null'], 1);
            assertEquals(entry[2]!['pk'], 2);
            const marker = await db.query(
                `SELECT name, type, pk
                FROM pragma_table_info(
                    'schema_marker'
                )`,
                [],
            );
            assertEquals(marker.length, 1);
            assertEquals(marker[0]!['name'], 'only');
            assertEquals(marker[0]!['type'], 'INTEGER');
            assertEquals(marker[0]!['pk'], 1);
            const fks = await db.query(
                `SELECT count(*) AS n
                FROM pragma_foreign_key_list(
                    'fa_message_pairs_body_entry'
                )`,
                [],
            );
            assertEquals(fks[0]!['n'], 0);
        });
    },
);

Deno.test('a valid pair row inserts', async () => {
    await withChecks(async (db) => {
        await insertPair(
            db,
            '/checks/',
            'PUT',
            new Uint8Array(16),
            new Uint8Array(32),
        );
        const rows = await db.query(
            `SELECT path, method,
                length(id) AS id_length,
                length(request) AS request_length,
                length(request_secrets)
                    AS request_secrets_length,
                length(response) AS response_length,
                length(response_secrets)
                    AS response_secrets_length,
                length(request_salt) AS salt_length,
                length(pair_hash) AS hash_length
            FROM fa_message_pairs`,
            [],
        );
        assertEquals(rows.length, 1);
        const row = rows[0]!;
        assertEquals(row['path'], '/checks/');
        assertEquals(row['method'], 'PUT');
        assertEquals(row['id_length'], 16);
        assertEquals(row['request_length'], 0);
        assertEquals(row['request_secrets_length'], 0);
        assertEquals(row['response_length'], 0);
        assertEquals(
            row['response_secrets_length'],
            0,
        );
        assertEquals(row['salt_length'], 16);
        assertEquals(row['hash_length'], 32);
    });
});

Deno.test(
    'fa_message_pairs_path_chk rejects path x',
    async () => {
        await withChecks(async (db) => {
            const error = await assertRejects(() =>
                insertPair(
                    db,
                    'x',
                    'PUT',
                    new Uint8Array(16),
                    new Uint8Array(32),
                )
            );
            assertStringIncludes(
                error.message,
                'fa_message_pairs_path_chk',
            );
        });
    },
);

Deno.test(
    'fa_message_pairs_method_chk rejects put',
    async () => {
        await withChecks(async (db) => {
            const error = await assertRejects(() =>
                insertPair(
                    db,
                    '/checks/',
                    'put',
                    new Uint8Array(16),
                    new Uint8Array(32),
                )
            );
            assertStringIncludes(
                error.message,
                'fa_message_pairs_method_chk',
            );
        });
    },
);

Deno.test(
    'fa_message_pairs_request_salt_chk rejects'
        + ' a 15-byte salt',
    async () => {
        await withChecks(async (db) => {
            const error = await assertRejects(() =>
                insertPair(
                    db,
                    '/checks/',
                    'PUT',
                    new Uint8Array(15),
                    new Uint8Array(32),
                )
            );
            assertStringIncludes(
                error.message,
                'fa_message_pairs_request_salt_chk',
            );
        });
    },
);

Deno.test(
    'fa_message_pairs_pair_hash_chk rejects'
        + ' a 31-byte digest',
    async () => {
        await withChecks(async (db) => {
            const error = await assertRejects(() =>
                insertPair(
                    db,
                    '/checks/',
                    'PUT',
                    new Uint8Array(16),
                    new Uint8Array(31),
                )
            );
            assertStringIncludes(
                error.message,
                'fa_message_pairs_pair_hash_chk',
            );
        });
    },
);

Deno.test(
    'drop removes the tables and keeps the file',
    async () => {
        await withWriter(async (db, file) => {
            await db.exec(SQLITE_SCHEMA);
            await db.exec(SQLITE_DROP_SCHEMA);
            const gone = await catalog(db);
            assertEquals(gone.length, 0);
            const stat = await Deno.stat(file);
            assert(stat.isFile);
            await db.exec(SQLITE_SCHEMA);
            assertObjects(await catalog(db));
        });
    },
);
```

- [ ] **Step 2: Run the test and watch it fail**

From the worktree:

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
export DENO_DIR="$TMPDIR/deno-dir"
export JWT_HMAC_SIGNING_KEY="${JWT_HMAC_SIGNING_KEY:-test-hmac-signing-key}"
ALLOW_RUN=deno,./bin/serve,./deploy,sh,./test
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-wipe"
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-seed,./bin/measure"
TZ=UTC deno test --frozen --no-check \
  --sanitize-ops --sanitize-resources \
  --allow-env --allow-read --allow-write --allow-net \
  --allow-run="$ALLOW_RUN" \
  --preload ./tests/hmac-test-key.ts \
  --preload ./tests/local-storage-stub.ts \
  --preload ./tests/session-storage-stub.ts \
  --preload ./tests/worker-name-prefix.ts \
  --parallel \
  tests/schema-sqlite.test.ts
popd
```

Expected: fail, module not found
`api/schema-sqlite.ts`. Exit non-zero. Do not
run `./test`, `./test validate`, `./deploy`,
`./bin/build`, or `./bin/measure`.

- [ ] **Step 3: Create `api/schema-sqlite.ts`**

`WHEN` uses `NEW.path`. A bare `path` is not a
column reference in a SQLite trigger. Paste
this file. Do not register
`fa_message_body_json`.

```typescript
// SQLite ledger DDL. exec receives this text
// whole. Never concatenate a request value
// into it.
import { BODY_INDEXED_PATH } from
    './schema-postgres.ts';

// fa_message_body_json is registered later.
// The trigger names it and does not call it
// at creation.
export const SQLITE_SCHEMA =
    String.raw`CREATE TABLE IF NOT EXISTS fa_message_pairs (
    id BLOB NOT NULL,
    operation_id BLOB NOT NULL,
    path TEXT NOT NULL
        CONSTRAINT fa_message_pairs_path_chk
        CHECK (substr(path, 1, 1) = '/'
           AND substr(path, -1, 1) = '/'),
    name TEXT NOT NULL,
    supersedes BLOB NOT NULL,
    requester_identity_id TEXT NOT NULL,
    method TEXT NOT NULL
        CONSTRAINT fa_message_pairs_method_chk
        CHECK (length(method) > 0
           AND method NOT GLOB '*[^A-Z]*'),
    response_at TEXT NOT NULL,
    request BLOB NOT NULL,
    request_salt BLOB NOT NULL
        CONSTRAINT fa_message_pairs_request_salt_chk
        CHECK (length(request_salt) = 16),
    request_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_request_hash_chk
        CHECK (length(request_hash) = 32),
    request_secrets BLOB NOT NULL,
    request_secrets_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_request_secrets_hash_chk
        CHECK (length(request_secrets_hash) = 32),
    response BLOB NOT NULL,
    response_salt BLOB NOT NULL
        CONSTRAINT fa_message_pairs_response_salt_chk
        CHECK (length(response_salt) = 16),
    response_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_response_hash_chk
        CHECK (length(response_hash) = 32),
    response_secrets BLOB NOT NULL,
    response_secrets_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_response_secrets_hash_chk
        CHECK (length(response_secrets_hash) = 32),
    pair_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_pair_hash_chk
        CHECK (length(pair_hash) = 32),
    CONSTRAINT fa_message_pairs_pkey PRIMARY KEY (id)
) STRICT;

CREATE TABLE IF NOT EXISTS fa_message_pairs_body_entry (
    pair_id BLOB NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (key, value, pair_id)
) STRICT;

CREATE TABLE IF NOT EXISTS schema_marker (
    "only" INTEGER PRIMARY KEY CHECK ("only" = 1)
) STRICT;

CREATE INDEX IF NOT EXISTS fa_message_pairs_document
    ON fa_message_pairs (path, name, response_at, id);
CREATE INDEX IF NOT EXISTS fa_message_pairs_collection
    ON fa_message_pairs (path, response_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS fa_message_pairs_succession
    ON fa_message_pairs (path, name, supersedes)
    WHERE method IN ('PUT', 'DELETE');

CREATE TRIGGER IF NOT EXISTS fa_message_pairs_body_entry_insert
AFTER INSERT ON fa_message_pairs
WHEN NEW.path = '${BODY_INDEXED_PATH}'
BEGIN
    INSERT INTO fa_message_pairs_body_entry (
        pair_id, key, value
    )
    SELECT NEW.id, je.key, je.value
    FROM json_each(fa_message_body_json(NEW.response)) AS je
    WHERE je.type = 'text';
END;
`;

export const SQLITE_DROP_SCHEMA =
    String.raw`DROP TABLE IF EXISTS fa_message_pairs_body_entry;
DROP TABLE IF EXISTS fa_message_pairs;
DROP TABLE IF EXISTS schema_marker;
`;
```

- [ ] **Step 4: Run the test and watch it pass**

Run the same command as Step 2. Expected:
exit 0. `close` runs in the test's `finally`.

- [ ] **Step 5: Commit**

Do not push. Do not change git config.

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git add api/schema-sqlite.ts tests/schema-sqlite.test.ts
git commit -m "$(cat <<'EOF'
Add the SQLite ledger schema

Co-Authored-By: Grok 4.7 <noreply@x.ai>
EOF
)"
popd
```

---

### Task 3: Register the SQLite ledger functions

**Depends on:** Task 2. **Unblocks:** Task 4.

**Files:**
- Create: `api/ledger-statement-sqlite.ts`
- Modify: `api/sqlite-worker.ts` (`open`, after the
  pragmas)
- Do not modify: `api/schema-sqlite.ts`
- Test: `tests/sqlite-functions.test.ts`

**Interfaces:**
- Consumes:
  - `SqliteConnection` from `api/sqlite-protocol.ts`.
    The caller makes the temp file.
    `open(file, role, busyTimeoutMs)` spawns the
    worker. `exec` with no params runs a whole
    script through `DatabaseSync.exec`
    (`SQLITE_SCHEMA` is more than one
    statement). `exec` with params runs one
    statement. `query` returns the objects from
    `statement.all()`. SQL NULL is `null`.
    `close` returns `Promise<void>`. The last
    close of a file unlinks the db, `-wal`, and
    `-shm`.

  - `SQLITE_WRITER_BUSY_TIMEOUT_MS` (`30000`)
    from `api/sqlite-protocol.ts`.
  - `SQLITE_SCHEMA` from `api/schema-sqlite.ts`,
    including `fa_message_pairs_body_entry` and
    trigger `fa_message_pairs_body_entry_insert`.
  - `imfFixdate`, `laterStamp`, and
    `stampOfMicros` from `shared/pair-root.ts`.
  - `encodeIdentifier` and
    `uuidTextOfIdentifier` from
    `shared/identifier.ts`.
  - `pairRootHex` in the test only. Do not call
    it from a SQLite function. It returns a
    promise, and `DatabaseSync.function` is
    synchronous.
- Produces, for Task 4 to call from SQL:
  - `fa_leaf_hash(salt, bytes)` -> 32-byte blob,
    sha256 of salt concatenated with bytes.
  - `fa_secrets_hash(secrets)` -> 32-byte blob.
  - `fa_pair_root(id, operation_id, path, name,
    supersedes, requester_identity_id, method,
    response_at, request_hash,
    request_secrets_hash, response_hash,
    response_secrets_hash)` -> 32-byte blob.
    Id arguments are 16-byte blobs. `path`,
    `name`, `requester_identity_id`, `method`,
    and `response_at` are text. Hash arguments
    are 32-byte blobs. `response_at` is already
    six-digit zulu text.
  - `fa_imf_fixdate(stamp text)` -> text.
  - `fa_overlay_put_status(prefix blob)` -> blob.
  - `fa_message_body_bytes(message)` -> blob.
    SQL NULL in returns SQL NULL. A present
    message with no CRLF CRLF returns
    `new Uint8Array(0)`, not NULL.
  - `fa_message_body_json(response)` -> text or
    SQL NULL.
  - `fa_request_id_of(response)` -> text or
    SQL NULL.
  - `fa_later_stamp(head)` -> text. SQL NULL
    means no head and returns the wall clock,
    not SQL NULL. A head text returns
    `laterStamp` of that clock and the head.
  - TypeScript exports: `pairRootPlaintext`,
    `PairRootPlaintextFields`, `overlayPutStatus`,
    `messageBodyBytes`, `messageBodyJson`,
    `requestIdOf`, `stampText`. Task 4 appends
    the statement text to this file. Do not add
    it here.

Id blobs are not base64url inside the netstring.
`encodeIdentifier` turns the 16 bytes into the
domain identifier, then `uuidTextOfIdentifier`
turns that into canonical uuid text
(`00000000-0000-0000-0000-000000000001`). That
is the text `pairRootHex` and Postgres `id::text`
hash. The pinned pair digests are those texts.
Base64url (`AAAAAAAAAAAAAAAAAAAAAQ`) does not
match `22e77480…` or `861114d5…`.

Hash blobs become lowercase hex, then the same
netstring `pairRootHex` joins. The worker hashes
that UTF-8 plaintext with `node:crypto`
`createHash('sha256')`. Do not add `node:` to
`shared/digest.ts`. `web-app` imports that file.

A bad invitation body is a non-match, not a
throw. `messageBodyJson` returns `null` for a
missing CRLF CRLF, a header that is not the
CRLF-bounded line `content-type: application/json`,
bad UTF-8, bad JSON, `null`, a non-object, or an
array. A `charset` parameter does not match:
Postgres searches for
`\r\ncontent-type: application/json\r\n`.
`TypeError` from the fatal decoder and
`SyntaxError` from `JSON.parse` return `null`.
Any other error still throws. Do not log the
body. `requestIdOf` follows
`fa_request_id_of`: the header is the bytes
before CRLF CRLF, or the whole value when that
separator is absent; the capture is
`request-id: ` through the next CR; bad UTF-8
returns `null`.

The trigger Task 2 creates must use
`WHEN NEW.path = '/invitations/'` and
`WHERE je.type = 'text'`. A bare `WHEN path`
raises `no such column: path`.
`json_type(je.value)` re-parses the extracted
SQL value, so a text field `ada` raises
`malformed JSON` and the pair insert fails.
`je.type` is the JSON type column. Do not test
an empty `contains`. That read is Task 5.

`fa_later_stamp` is the only function that is
not deterministic. Do not set `directOnly`.
The insert trigger calls `fa_message_body_json`.
Do not return `undefined` for an empty blob.
Undefined becomes SQL NULL.

- [ ] **Step 1: Write the failing test**

Create `tests/sqlite-functions.test.ts` with
this file. It imports `stampText`, so the first
run fails on the missing module.

```ts
import { assertEquals } from '@std/assert';
import { SQLITE_SCHEMA } from '../api/schema-sqlite.ts';
import {
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SqliteConnection,
    type SqliteBind,
} from '../api/sqlite-protocol.ts';
import { stampText } from
    '../api/ledger-statement-sqlite.ts';
import {
    decodeIdentifier,
    identifierOfUuidText,
} from '../shared/identifier.ts';
import { pairRootHex } from '../shared/pair-root.ts';

const REQUEST_HASH =
    'bf60c6295dfe880bfc15db7af6ee2acc'
    + '1991cf793a765123e035e9c54326ab39';
const SECRETS_HASH =
    'e3b0c44298fc1c149afbf4c8996fb924'
    + '27ae41e4649b934ca495991b7852b855';
const RESPONSE_HASH =
    '2f3231e1a728bf8d8997752e308dd9e2'
    + 'adbb14dc83fb76d9ee23d7208d6c5f87';
const PAIR_HASH =
    '22e77480cc694d64d95a938e584337e5'
    + '76af2cb6aec1eec755401b1574ef5b66';
const REQUEST_SECRETS_HASH =
    'd4aadadce5d1b534fbb86391cee4b8e1'
    + '8cb7ea81773b88df88998625274bd654';
const RESPONSE_SECRETS_HASH =
    '5c5e8214d509be5f783d90e4913ce28a'
    + '0e9d97d8bd4465c05bceb62e54eaa67e';
const ORDERED_PAIR_HASH =
    '861114d59c2019cb8435ac96e5540f49'
    + '769563a92da2b53538afaafa49a38a9e';

const ID = '00000000-0000-0000-0000-000000000001';
const OPERATION_ID =
    '00000000-0000-0000-0000-000000000002';
const NIL_UUID =
    '00000000-0000-0000-0000-000000000000';
const PATH = '/migrations/';
const NAME = '0001-example';
const REQUESTER = 'fa_owner';
const METHOD = 'PUT';
const STAMP = '2026-09-23T00:00:00.000000Z';
const FUTURE_HEAD = '2999-01-01T00:00:00.000000Z';
const FUTURE_NEXT = '2999-01-01T00:00:00.000001Z';

const NIL = new Uint8Array(16);
const SALT = new Uint8Array(16);
const HASH = new Uint8Array(32);
const EMPTY = new Uint8Array(0);

const LEAF_SQL =
    'SELECT lower(hex(fa_leaf_hash(?, ?))) AS digest';
const SECRETS_SQL =
    'SELECT lower(hex(fa_secrets_hash(?))) AS digest';
const PAIR_SQL =
    'SELECT lower(hex(fa_pair_root('
    + '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?'
    + '))) AS digest';

const INSERT_SQL =
    'INSERT INTO fa_message_pairs ('
    + 'id, operation_id, path, name, supersedes, '
    + 'requester_identity_id, method, response_at, '
    + 'request, request_salt, request_hash, '
    + 'request_secrets, request_secrets_hash, '
    + 'response, response_salt, response_hash, '
    + 'response_secrets, response_secrets_hash, '
    + 'pair_hash) VALUES ('
    + '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '
    + '?, ?, ?, ?, ?, ?)';

async function withDb(
    body: (db: SqliteConnection) => Promise<void>,
): Promise<void> {
    const file = await Deno.makeTempFile({
        prefix: 'fa-fn-',
    });
    const db = await SqliteConnection.open(
        file,
        'writer',
        SQLITE_WRITER_BUSY_TIMEOUT_MS,
    );
    try {
        await db.exec(SQLITE_SCHEMA);
        await body(db);
    } finally {
        await db.close();
    }
}

async function cell(
    db: SqliteConnection,
    sql: string,
    params: readonly SqliteBind[],
): Promise<unknown> {
    const rows = await db.query(sql, params);
    if (rows.length !== 1) {
        throw new Error('expected one row');
    }
    const row = rows[0];
    if (row === undefined) {
        throw new Error('expected one row');
    }
    const key = Object.keys(row)[0];
    if (key === undefined) {
        throw new Error('expected one column');
    }
    return row[key];
}

function textBytes(text: string): Uint8Array {
    return new TextEncoder().encode(text);
}

function hexOf(bytes: Uint8Array): string {
    let hex = '';
    for (const byte of bytes) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

function uuidBlob(uuid: string): Uint8Array {
    return decodeIdentifier(
        identifierOfUuidText(uuid),
    );
}

function hexBlob(hex: string): Uint8Array {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(
            hex.slice(i * 2, i * 2 + 2),
            16,
        );
    }
    return bytes;
}

async function pairDigest(
    db: SqliteConnection,
    requestSecretsHashHex: string,
    responseSecretsHashHex: string,
): Promise<string> {
    const value = await cell(db, PAIR_SQL, [
        uuidBlob(ID),
        uuidBlob(OPERATION_ID),
        PATH,
        NAME,
        uuidBlob(NIL_UUID),
        REQUESTER,
        METHOD,
        STAMP,
        hexBlob(REQUEST_HASH),
        hexBlob(requestSecretsHashHex),
        hexBlob(RESPONSE_HASH),
        hexBlob(responseSecretsHashHex),
    ]);
    if (typeof value !== 'string') {
        throw new Error('digest is not text');
    }
    return value;
}

async function expectPair(
    db: SqliteConnection,
    requestSecretsHashHex: string,
    responseSecretsHashHex: string,
    pin: string,
): Promise<void> {
    const digest = await pairDigest(
        db,
        requestSecretsHashHex,
        responseSecretsHashHex,
    );
    assertEquals(digest, pin);
    assertEquals(digest, await pairRootHex({
        id: ID,
        operationId: OPERATION_ID,
        path: PATH,
        name: NAME,
        supersedes: NIL_UUID,
        requesterIdentityId: REQUESTER,
        method: METHOD,
        responseAt: STAMP,
        requestHashHex: REQUEST_HASH,
        requestSecretsHashHex,
        responseHashHex: RESPONSE_HASH,
        responseSecretsHashHex,
    }));
}

function idAt(last: number): Uint8Array {
    const bytes = new Uint8Array(16);
    bytes[15] = last;
    return bytes;
}

const JSON_HEAD = textBytes(
    'HTTP/1.1 201 \r\n'
    + 'content-type: application/json\r\n'
    + '\r\n',
);

function jsonResponse(body: Uint8Array): Uint8Array {
    const out = new Uint8Array(
        JSON_HEAD.length + body.length,
    );
    out.set(JSON_HEAD, 0);
    out.set(body, JSON_HEAD.length);
    return out;
}

async function insertPair(
    db: SqliteConnection,
    id: Uint8Array,
    name: string,
    response: Uint8Array,
): Promise<void> {
    await db.exec(INSERT_SQL, [
        id, id, '/invitations/', name, NIL,
        REQUESTER, METHOD, STAMP,
        EMPTY, SALT, HASH,
        EMPTY, HASH,
        response, SALT, HASH,
        EMPTY, HASH,
        HASH,
    ]);
}

Deno.test(
    'registered leaf and pair digests match the pins',
    async () => {
        await withDb(async (db) => {
            const request = textBytes('req');
            const requestSalt = new Uint8Array(16);
            requestSalt.fill(0x11);
            const response = textBytes(
                'HTTP/1.1 201 \r\n'
                + 'content-length: 5\r\n'
                + 'date: Wed, 23 Sep 2026 00:00:00 GMT\r\n'
                + 'etag: "AAAAAAAAAAAAAAAAAAAAAA"\r\n'
                + '\r\n'
                + 'hello',
            );
            const responseSalt = new Uint8Array(16);
            responseSalt.fill(0x22);
            assertEquals(
                await cell(db, LEAF_SQL, [
                    requestSalt, request,
                ]),
                REQUEST_HASH,
            );
            assertEquals(
                await cell(db, SECRETS_SQL, [EMPTY]),
                SECRETS_HASH,
            );
            assertEquals(
                await cell(db, LEAF_SQL, [
                    responseSalt, response,
                ]),
                RESPONSE_HASH,
            );
            await expectPair(
                db,
                SECRETS_HASH,
                SECRETS_HASH,
                PAIR_HASH,
            );
        });
    },
);

Deno.test(
    'registered pair root orders the secret hashes',
    async () => {
        await withDb(async (db) => {
            await expectPair(
                db,
                REQUEST_SECRETS_HASH,
                RESPONSE_SECRETS_HASH,
                ORDERED_PAIR_HASH,
            );
        });
    },
);

Deno.test(
    'fa_imf_fixdate renders the pinned instant',
    async () => {
        await withDb(async (db) => {
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_imf_fixdate(?) AS text',
                    [STAMP],
                ),
                'Wed, 23 Sep 2026 00:00:00 GMT',
            );
        });
    },
);

Deno.test(
    'invitation trigger stores text fields only',
    async () => {
        await withDb(async (db) => {
            const good = idAt(1);
            const bad = idAt(2);
            const array = idAt(3);
            const binary = idAt(4);
            await insertPair(
                db,
                good,
                'text-and-number',
                jsonResponse(textBytes(
                    '{"b":"two","a":"one","n":1}',
                )),
            );
            await insertPair(
                db,
                bad,
                'bad-json',
                jsonResponse(textBytes('not-json')),
            );
            await insertPair(
                db,
                array,
                'json-array',
                jsonResponse(textBytes('["ada"]')),
            );
            await insertPair(
                db,
                binary,
                'bad-utf8',
                jsonResponse(new Uint8Array([0xff])),
            );
            assertEquals(
                await db.query(
                    'SELECT key, value'
                        + ' FROM fa_message_pairs_body_entry'
                        + ' WHERE pair_id = ?'
                        + ' ORDER BY key',
                    [good],
                ),
                [
                    { key: 'a', value: 'one' },
                    { key: 'b', value: 'two' },
                ],
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs_body_entry'
                        + ' WHERE pair_id IN (?, ?, ?)',
                    [bad, array, binary],
                ),
                0,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT count(*) AS n'
                        + ' FROM fa_message_pairs',
                    [],
                ),
                4,
            );
        });
    },
);

Deno.test(
    'fa_later_stamp steps one microsecond past'
        + ' the head',
    async () => {
        await withDb(async (db) => {
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_later_stamp(?) AS stamp',
                    [FUTURE_HEAD],
                ),
                FUTURE_NEXT,
            );
            assertEquals(
                stampText(FUTURE_HEAD),
                FUTURE_NEXT,
            );
        });
    },
);

Deno.test(
    'message readers follow the postgres contracts',
    async () => {
        await withDb(async (db) => {
            const prefix = textBytes('HTTP/1.1 201 X');
            assertEquals(
                await cell(
                    db,
                    'SELECT lower(hex('
                        + 'fa_overlay_put_status(?)'
                        + ')) AS h',
                    [prefix],
                ),
                hexOf(textBytes('HTTP/1.1 200 X')),
            );
            const split = textBytes('AB\r\n\r\nXYZ');
            assertEquals(
                await cell(
                    db,
                    'SELECT lower(hex('
                        + 'fa_message_body_bytes(?)'
                        + ')) AS h',
                    [split],
                ),
                hexOf(textBytes('XYZ')),
            );
            assertEquals(
                await db.query(
                    'SELECT typeof('
                        + 'fa_message_body_bytes(?)) AS t, '
                        + 'length('
                        + 'fa_message_body_bytes(?)) AS n',
                    [textBytes('hello'), textBytes('hello')],
                ),
                [{ t: 'blob', n: 0 }],
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT typeof('
                        + 'fa_message_body_bytes(NULL)'
                        + ') AS t',
                    [],
                ),
                'null',
            );
            const object = jsonResponse(textBytes(
                '{"a":"one"}',
            ));
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_message_body_json(?)'
                        + ' AS body',
                    [object],
                ),
                '{"a":"one"}',
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_message_body_json(?)'
                        + ' AS body',
                    [jsonResponse(textBytes('["ada"]'))],
                ),
                null,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_message_body_json(?)'
                        + ' AS body',
                    [jsonResponse(textBytes('not-json'))],
                ),
                null,
            );
            const charset = textBytes(
                'HTTP/1.1 201 \r\n'
                + 'content-type: application/json;'
                + ' charset=utf-8\r\n'
                + '\r\n'
                + '{"a":"one"}',
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_message_body_json(?)'
                        + ' AS body',
                    [charset],
                ),
                null,
            );
            const tagged = textBytes(
                'HTTP/1.1 200 \r\n'
                + 'request-id: abc-123\r\n'
                + '\r\n'
                + '{}',
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_request_id_of(?) AS id',
                    [tagged],
                ),
                'abc-123',
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_request_id_of(?) AS id',
                    [textBytes(
                        'HTTP/1.1 200 \r\n\r\n{}',
                    )],
                ),
                null,
            );
            assertEquals(
                await cell(
                    db,
                    'SELECT fa_request_id_of(?) AS id',
                    [new Uint8Array([
                        0xff, 13, 10, 13, 10,
                    ])],
                ),
                null,
            );
        });
    },
);
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
export DENO_DIR="$TMPDIR/deno-dir"
export JWT_HMAC_SIGNING_KEY="${JWT_HMAC_SIGNING_KEY:-test-hmac-signing-key}"
ALLOW_RUN=deno,./bin/serve,./deploy,sh,./test
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-wipe"
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-seed"
ALLOW_RUN="$ALLOW_RUN,./bin/measure"
TZ=UTC deno test --frozen --no-check \
  --sanitize-ops --sanitize-resources \
  --allow-env --allow-read --allow-write \
  --allow-net \
  --allow-run="$ALLOW_RUN" \
  --preload ./tests/hmac-test-key.ts \
  --preload ./tests/local-storage-stub.ts \
  --preload ./tests/session-storage-stub.ts \
  --preload ./tests/worker-name-prefix.ts \
  --parallel \
  tests/sqlite-functions.test.ts
```

Expected: exit non-zero, and the message says
`api/ledger-statement-sqlite.ts` cannot be
found. Do not drop a sanitizer flag.

- [ ] **Step 3: Register the functions**

Create `api/ledger-statement-sqlite.ts` with
this file. No `node:` import.

```ts
// Sync twins of the Postgres ledger functions.
// The worker registers them. pairRootHex is
// async, so the worker hashes this plaintext.

import {
    laterStamp,
    stampOfMicros,
} from '../shared/pair-root.ts';

const CR = 13;
const LF = 10;

const JSON_CONTENT_TYPE = new TextEncoder().encode(
    '\r\ncontent-type: application/json\r\n',
);

const REQUEST_ID = new RegExp(
    '\\r\\nrequest-id: ([^\\r]*)',
);

// id, operationId, and supersedes are canonical
// uuid text, the text pairRootHex hashes.
export type PairRootPlaintextFields = {
    id: string,
    operationId: string,
    path: string,
    name: string,
    supersedes: string,
    requesterIdentityId: string,
    method: string,
    responseAt: string,
    requestHashHex: string,
    requestSecretsHashHex: string,
    responseHashHex: string,
    responseSecretsHashHex: string,
};

function netstring(text: string): string {
    const length = new TextEncoder().encode(text).length;
    return String(length) + ':' + text + ',';
}

export function pairRootPlaintext(
    fields: PairRootPlaintextFields,
): string {
    const parts = [
        fields.id,
        fields.operationId,
        fields.path,
        fields.name,
        fields.supersedes,
        fields.requesterIdentityId,
        fields.method,
        fields.responseAt,
        fields.requestHashHex,
        fields.requestSecretsHashHex,
        fields.responseHashHex,
        fields.responseSecretsHashHex,
    ];
    let joined = '';
    for (const text of parts) {
        joined += netstring(text);
    }
    return joined;
}

const STATUS_OK = new TextEncoder().encode('200');

export function overlayPutStatus(
    prefix: Uint8Array,
): Uint8Array {
    const copy = new Uint8Array(prefix);
    copy.set(STATUS_OK, 9);
    return copy;
}

function crlfCrlfAt(message: Uint8Array): number {
    for (let at = 0; at + 3 < message.length; at++) {
        if (
            message[at] === CR
            && message[at + 1] === LF
            && message[at + 2] === CR
            && message[at + 3] === LF
        ) {
            return at;
        }
    }
    return -1;
}

export function messageBodyBytes(
    message: Uint8Array,
): Uint8Array {
    const at = crlfCrlfAt(message);
    if (at < 0) {
        return new Uint8Array(0);
    }
    return new Uint8Array(message.subarray(at + 4));
}

function hasBytes(
    haystack: Uint8Array,
    needle: Uint8Array,
): boolean {
    const last = haystack.length - needle.length;
    for (let at = 0; at <= last; at++) {
        let found = true;
        for (let i = 0; i < needle.length; i++) {
            if (haystack[at + i] !== needle[i]) {
                found = false;
                break;
            }
        }
        if (found) {
            return true;
        }
    }
    return false;
}

function hasJsonContentType(
    header: Uint8Array,
): boolean {
    const wrapped = new Uint8Array(header.length + 4);
    wrapped[0] = CR;
    wrapped[1] = LF;
    wrapped.set(header, 2);
    wrapped[header.length + 2] = CR;
    wrapped[header.length + 3] = LF;
    return hasBytes(wrapped, JSON_CONTENT_TYPE);
}

function utf8(bytes: Uint8Array): string {
    return new TextDecoder('utf-8', { fatal: true })
        .decode(bytes);
}

export function messageBodyJson(
    response: Uint8Array,
): string | null {
    const at = crlfCrlfAt(response);
    if (at < 0) {
        return null;
    }
    if (!hasJsonContentType(
        response.subarray(0, at),
    )) {
        return null;
    }
    let text: string;
    try {
        text = utf8(response.subarray(at + 4));
    } catch (error) {
        if (error instanceof TypeError) {
            return null;
        }
        throw error;
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        if (error instanceof SyntaxError) {
            return null;
        }
        throw error;
    }
    if (
        parsed === null
        || typeof parsed !== 'object'
        || Array.isArray(parsed)
    ) {
        return null;
    }
    return text;
}

export function requestIdOf(
    response: Uint8Array,
): string | null {
    const at = crlfCrlfAt(response);
    const header = at < 0
        ? response
        : response.subarray(0, at);
    let text: string;
    try {
        text = utf8(header);
    } catch (error) {
        if (error instanceof TypeError) {
            return null;
        }
        throw error;
    }
    const match = REQUEST_ID.exec('\r\n' + text);
    if (match === null) {
        return null;
    }
    const value = match[1];
    return value === undefined ? null : value;
}

// Milliseconds padded to six digits. nowUtc's
// process-local counter is not this clock.
export function stampText(
    head: string | null,
): string {
    const now = stampOfMicros(
        BigInt(Date.now()) * 1000n,
    );
    return laterStamp(now, head);
}
```

In `api/sqlite-worker.ts`, add these imports.
Fold the two types into Task 1's existing
`DatabaseSync` import so `node:sqlite` appears
once:

```ts
import { createHash } from 'node:crypto';
import {
    encodeIdentifier,
    uuidTextOfIdentifier,
} from '../shared/identifier.ts';
import { imfFixdate } from '../shared/pair-root.ts';
import {
    messageBodyBytes,
    messageBodyJson,
    overlayPutStatus,
    pairRootPlaintext,
    requestIdOf,
    stampText,
} from './ledger-statement-sqlite.ts';
```

That `node:sqlite` import is:

```ts
import {
    DatabaseSync,
    type SQLInputValue,
    type SQLOutputValue,
} from 'node:sqlite';
```

Add the functions below. `DatabaseSync` is
already in scope from Task 1.

```ts
function concatBytes(
    left: Uint8Array,
    right: Uint8Array,
): Uint8Array {
    const out = new Uint8Array(
        left.length + right.length,
    );
    out.set(left, 0);
    out.set(right, left.length);
    return out;
}

function sha256Bytes(bytes: Uint8Array): Uint8Array {
    const digest = createHash('sha256')
        .update(bytes)
        .digest();
    return new Uint8Array(digest);
}

function hexOf(bytes: Uint8Array): string {
    let hex = '';
    for (const byte of bytes) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

function uuidText(bytes: Uint8Array): string {
    return uuidTextOfIdentifier(
        encodeIdentifier(bytes),
    );
}

function asBlob(value: SQLOutputValue): Uint8Array {
    if (value instanceof Uint8Array) {
        return value;
    }
    throw new Error(
        'ledger function expected a blob',
    );
}

function asText(value: SQLOutputValue): string {
    if (typeof value === 'string') {
        return value;
    }
    throw new Error(
        'ledger function expected text',
    );
}

function leafHash(
    salt: SQLOutputValue,
    bytes: SQLOutputValue,
): SQLInputValue {
    if (salt === null || bytes === null) {
        return null;
    }
    return sha256Bytes(concatBytes(
        asBlob(salt),
        asBlob(bytes),
    ));
}

function secretsHash(
    secrets: SQLOutputValue,
): SQLInputValue {
    if (secrets === null) {
        return null;
    }
    return sha256Bytes(asBlob(secrets));
}

function pairRoot(
    id: SQLOutputValue,
    operationId: SQLOutputValue,
    path: SQLOutputValue,
    name: SQLOutputValue,
    supersedes: SQLOutputValue,
    requesterIdentityId: SQLOutputValue,
    method: SQLOutputValue,
    responseAt: SQLOutputValue,
    requestHash: SQLOutputValue,
    requestSecretsHash: SQLOutputValue,
    responseHash: SQLOutputValue,
    responseSecretsHash: SQLOutputValue,
): SQLInputValue {
    if (
        id === null
        || operationId === null
        || path === null
        || name === null
        || supersedes === null
        || requesterIdentityId === null
        || method === null
        || responseAt === null
        || requestHash === null
        || requestSecretsHash === null
        || responseHash === null
        || responseSecretsHash === null
    ) {
        return null;
    }
    const plaintext = pairRootPlaintext({
        id: uuidText(asBlob(id)),
        operationId: uuidText(asBlob(operationId)),
        path: asText(path),
        name: asText(name),
        supersedes: uuidText(asBlob(supersedes)),
        requesterIdentityId: asText(
            requesterIdentityId,
        ),
        method: asText(method),
        responseAt: asText(responseAt),
        requestHashHex: hexOf(asBlob(requestHash)),
        requestSecretsHashHex: hexOf(
            asBlob(requestSecretsHash),
        ),
        responseHashHex: hexOf(asBlob(responseHash)),
        responseSecretsHashHex: hexOf(
            asBlob(responseSecretsHash),
        ),
    });
    return sha256Bytes(
        new TextEncoder().encode(plaintext),
    );
}

function imfFixdateOf(
    stamp: SQLOutputValue,
): SQLInputValue {
    if (stamp === null) {
        return null;
    }
    return imfFixdate(asText(stamp));
}

function overlayOf(
    prefix: SQLOutputValue,
): SQLInputValue {
    if (prefix === null) {
        return null;
    }
    return overlayPutStatus(asBlob(prefix));
}

function bodyBytesOf(
    message: SQLOutputValue,
): SQLInputValue {
    if (message === null) {
        return null;
    }
    return messageBodyBytes(asBlob(message));
}

function bodyJsonOf(
    response: SQLOutputValue,
): SQLInputValue {
    if (response === null) {
        return null;
    }
    return messageBodyJson(asBlob(response));
}

function requestIdOfRow(
    response: SQLOutputValue,
): SQLInputValue {
    if (response === null) {
        return null;
    }
    return requestIdOf(asBlob(response));
}

function laterStampOf(
    head: SQLOutputValue,
): SQLInputValue {
    if (head === null) {
        return stampText(null);
    }
    return stampText(asText(head));
}

// directOnly stays off: the invitation trigger
// calls fa_message_body_json. fa_later_stamp
// reads the clock, so it is not deterministic.
function registerLedgerFunctions(
    db: DatabaseSync,
): void {
    db.function(
        'fa_leaf_hash',
        { deterministic: true },
        leafHash,
    );
    db.function(
        'fa_secrets_hash',
        { deterministic: true },
        secretsHash,
    );
    db.function(
        'fa_pair_root',
        { deterministic: true },
        pairRoot,
    );
    db.function(
        'fa_imf_fixdate',
        { deterministic: true },
        imfFixdateOf,
    );
    db.function(
        'fa_overlay_put_status',
        { deterministic: true },
        overlayOf,
    );
    db.function(
        'fa_message_body_bytes',
        { deterministic: true },
        bodyBytesOf,
    );
    db.function(
        'fa_message_body_json',
        { deterministic: true },
        bodyJsonOf,
    );
    db.function(
        'fa_request_id_of',
        { deterministic: true },
        requestIdOfRow,
    );
    db.function('fa_later_stamp', laterStampOf);
}
```

`open` already runs, in order, `PRAGMA
journal_mode = WAL`, `PRAGMA synchronous = OFF`,
`PRAGMA busy_timeout`, and for a reader
`PRAGMA query_only = ON`. Insert the
registration immediately after that reader
branch and before the database is stored.
Keep Task 1's local names if they differ. Do
not reorder the pragmas. Do not change a
protocol message. This tail is the anchor:

```ts
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = OFF');
    db.exec(
        'PRAGMA busy_timeout = '
            + String(busyTimeoutMs),
    );
    if (role === 'reader') {
        db.exec('PRAGMA query_only = ON');
    }
    registerLedgerFunctions(db);
```

Task 2 already writes
`WHEN NEW.path = '/invitations/'` and
`WHERE je.type = 'text'`. Do not edit
`api/schema-sqlite.ts`.

- [ ] **Step 4: Run the test to verify it passes**

Run the same command as Step 2.
Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git add api/ledger-statement-sqlite.ts \
    api/sqlite-worker.ts \
    tests/sqlite-functions.test.ts
git commit -m "$(cat <<'EOF'
Register the SQLite ledger functions

Co-Authored-By: Grok 4.7 <noreply@x.ai>
EOF
)"
popd
```

Do not change git config. Do not push.
`close` stays in the
test's `finally`.

---

### Task 4: Port the ledger statement to SQLite

**Depends on:** Task 3. **Unblocks:** Task 5.

**Files:**
- Modify: `api/ledger-statement-sqlite.ts`
  (append the statement text)
- Modify: `api/sqlite-worker.ts`
  (`namedBinds`, `query`, `exec`, and the end of
  `registerLedgerFunctions`)
- Test: `tests/ledger-statement-sqlite.test.ts`

**Interfaces:**
- Consumes `SqliteConnection.open(file, role, busyTimeoutMs)`,
  `exec(sql, params)`, `query(sql, params)`,
  `begin(immediate)`, `commit()`, `rollback()`, and
  `close()` from Task 1. `params` is an array.
  `SqliteDriverError` carries `message` and `errcode`.
  `SQLITE_WRITER_BUSY_TIMEOUT_MS` is `30000`.
- Consumes `SQLITE_SCHEMA` from Task 2.
- Consumes the functions Task 3 registers on `open`:
  `fa_leaf_hash`, `fa_secrets_hash`, `fa_pair_root`,
  `fa_imf_fixdate`, `fa_overlay_put_status`,
  `fa_message_body_bytes`, and `fa_later_stamp`.
- Produces `sqliteStatementText(rowCount)`,
  `SQLITE_LEADING_PARAMETERS = 1`,
  `SQLITE_PARAMETERS_PER_ROW = 15`, and the worker
  function `fa_insert_message_pair`.

`api/ledger-statement-sqlite.ts` keeps a second copy
of the statement. Leave `api/ledger-statement-sql.ts`
and `tests/ledger-store.test.ts` unchanged.

A SQLite `WITH` body is a `SELECT`. The final
statement selects one answer per input, `ORDER BY ord`.
`fa_insert_message_pair` in that `WHERE` returns `0`
for every row, so stale and matched answers stay in
the result. It inserts only when `outcome` and
`raw_outcome` are both `land`.

`headed AS MATERIALIZED` reads every head before any
insert. A row this statement inserts is not a head.
A later statement sees rows the previous statement
committed.

`node:sqlite` binds `$n` by name. An array spread
leaves `$1` unbound. When the SQL text contains `$1`,
bind `{ '$1': params[0], '$2': params[1], ... }`.
`?` statements stay positional. The protocol message
still carries `params` as an array.

`exec` with an empty params array runs
`DatabaseSync.exec`, so `SQLITE_SCHEMA` applies as
one script. `exec` with params prepares one statement.

`DatabaseSync.function` takes its arity from
`function.length`. `fa_insert_message_pair` has 21
formal parameters. Register it with no options
object, the same way `fa_later_stamp` is registered.
Call it only from the `WHERE`.

Prepare the `INSERT` on the first land. The table
is absent at `open`. Prepare it on the connection
`DatabaseSync` that is running the statement, so
the write joins the open transaction. Leave the
SQLite error untouched. Succession reports
`errcode` 2067 and a message that names
`fa_message_pairs.path`, `fa_message_pairs.name`,
and `fa_message_pairs.supersedes`. The primary
key reports `errcode` 1555 and a message that
names `fa_message_pairs.id`.

Run the statement inside `BEGIN IMMEDIATE`. After
a constraint error the new row stays visible until
`ROLLBACK`. The conflict tests read it, then roll
back. After that rollback the table has no row from
the statement. Task 5's savepoint is the same
rollback for a caller that already holds a
transaction.

`$1` is the attempt text: `blind`, `in-order`, or
`composed`. Each row then has 15 binds: `id`,
`operation_id`, `path`, `name`,
`requester_identity_id`, `method`, `request`,
`request_salt`, `request_secrets`,
`response_prefix`, `response_suffix`,
`response_salt`, `response_secrets`, `if_match`,
`notify`. The notify value is stored in the `input`
column list. The later CTEs leave it unread.

`rowCount < 1` throws
`'ledger statement requires a row'`.

Identifiers compare as blobs. Nil supersedes is
sixteen zero bytes,
`decodeIdentifier(NIL_IDENTIFIER)`. The
never-written latch is
`decodeIdentifier(NEVER_WRITTEN_IDENTIFIER)`.
`requester_identity_id` stays text.
`response_at` is six-digit zulu text.
Empty secrets are `new Uint8Array(0)`.
Salts are 16 bytes. The statement computes the
32-byte hashes.

The test path is `/ledgers/`. The body-entry
trigger stays idle on that path.

Two `PUT` rows with one id use different names, so
the succession index stays quiet and the primary
key fires. Two `PUT` rows that share a head both
write that head as `supersedes`. The test reads
the one new row before rollback and requires its
`supersedes` to equal the head. A pair that both
used nil would leave no new row, because the
planted head already holds nil.

`PUT` over a `PUT` head stores a status line
`HTTP/1.1 200 `. A genesis `PUT`, a `PUT` over a
`DELETE`, a `DELETE`, and a `POST` keep
`HTTP/1.1 201 `. `POST` is outside the head
predicate and outside the succession index, so
two `POST`s with the same supersedes both insert,
and a later `PUT` on that name is still a genesis.

The caller clock `1111-01-01T00:00:00.000000Z`
is absent from the SQL text and from the stored
stamp. A head stamped
`2999-01-01T00:00:00.000000Z` makes the next
stamp `2999-01-01T00:00:00.000001Z`.

- [ ] **Step 1: Write the failing test**

Create `tests/ledger-statement-sqlite.test.ts`
with this file:

```ts
import {
    assertEquals,
    assertNotEquals,
    assertStrictEquals,
    assertStringIncludes,
    assertThrows,
} from '@std/assert';
import { SQLITE_SCHEMA } from '../api/schema-sqlite.ts';
import {
    SQLITE_LEADING_PARAMETERS,
    SQLITE_PARAMETERS_PER_ROW,
    sqliteStatementText,
} from '../api/ledger-statement-sqlite.ts';
import {
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SqliteConnection,
    SqliteDriverError,
    type SqliteBind,
    type SqliteRow,
} from '../api/sqlite-protocol.ts';
import {
    decodeIdentifier,
    encodeIdentifier,
    NEVER_WRITTEN_IDENTIFIER,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';

const PATH = '/ledgers/';
const PREFIX = textBytes('HTTP/1.1 201 \r\ndate: ');
const EMPTY = new Uint8Array(0);
const REQUEST_SALT = new Uint8Array(16).fill(0x11);
const RESPONSE_SALT = new Uint8Array(16).fill(0x22);
const CLOCK = '1111-01-01T00:00:00.000000Z';
const FUTURE = '2999-01-01T00:00:00.000000Z';
const FUTURE_NEXT = '2999-01-01T00:00:00.000001Z';
const NIL = decodeIdentifier(NIL_IDENTIFIER);
const NEVER = decodeIdentifier(
    NEVER_WRITTEN_IDENTIFIER,
);
const STAMP = new RegExp(
    '^\\d{4}-\\d{2}-\\d{2}'
    + 'T\\d{2}:\\d{2}:\\d{2}\\.\\d{6}Z$',
);

const PLANT =
    'INSERT INTO fa_message_pairs ('
    + 'id, operation_id, path, name, supersedes, '
    + 'requester_identity_id, method, response_at, '
    + 'request, request_salt, request_hash, '
    + 'request_secrets, request_secrets_hash, '
    + 'response, response_salt, response_hash, '
    + 'response_secrets, response_secrets_hash, '
    + 'pair_hash) VALUES ('
    + '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '
    + '?, ?, ?, ?, ?, ?)';

type LedgerRow = {
    id: Uint8Array,
    operationId: Uint8Array,
    path: string,
    name: string,
    requesterIdentityId: string,
    method: string,
    request: Uint8Array,
    requestSalt: Uint8Array,
    requestSecrets: Uint8Array,
    responsePrefix: Uint8Array,
    responseSuffix: Uint8Array,
    responseSalt: Uint8Array,
    responseSecrets: Uint8Array,
    ifMatch: Uint8Array | null,
    notify: string,
};

function textBytes(text: string): Uint8Array {
    return new TextEncoder().encode(text);
}

function identifierAt(byte: number): Uint8Array {
    const bytes = new Uint8Array(16);
    bytes[15] = byte;
    return decodeIdentifier(encodeIdentifier(bytes));
}

function ledgerRow(fields: {
    id: Uint8Array,
    operationId: Uint8Array,
    name: string,
    method: string,
    body: string,
    ifMatch: Uint8Array | null,
}): LedgerRow {
    return {
        id: fields.id,
        operationId: fields.operationId,
        path: PATH,
        name: fields.name,
        requesterIdentityId: 'fa_owner',
        method: fields.method,
        request: textBytes('req'),
        requestSalt: REQUEST_SALT,
        requestSecrets: EMPTY,
        responsePrefix: PREFIX,
        responseSuffix: textBytes(
            '\r\n\r\n' + fields.body,
        ),
        responseSalt: RESPONSE_SALT,
        responseSecrets: EMPTY,
        ifMatch: fields.ifMatch,
        notify: 'ignored',
    };
}

function binds(
    attempt: string,
    rows: readonly LedgerRow[],
): SqliteBind[] {
    const params: SqliteBind[] = [attempt];
    for (const row of rows) {
        params.push(
            row.id,
            row.operationId,
            row.path,
            row.name,
            row.requesterIdentityId,
            row.method,
            row.request,
            row.requestSalt,
            row.requestSecrets,
            row.responsePrefix,
            row.responseSuffix,
            row.responseSalt,
            row.responseSecrets,
            row.ifMatch,
            row.notify,
        );
    }
    return params;
}

function at(
    rows: readonly SqliteRow[],
    index: number,
): SqliteRow {
    const row = rows[index];
    if (row === undefined) {
        throw new Error('expected a row');
    }
    return row;
}

function one(rows: readonly SqliteRow[]): SqliteRow {
    if (rows.length !== 1) {
        throw new Error('expected one row');
    }
    return at(rows, 0);
}

function asBlob(
    row: SqliteRow,
    column: string,
): Uint8Array {
    const value = row[column];
    if (!(value instanceof Uint8Array)) {
        throw new Error('expected blob ' + column);
    }
    return value;
}

function asText(
    row: SqliteRow,
    column: string,
): string {
    const value = row[column];
    if (typeof value !== 'string') {
        throw new Error('expected text ' + column);
    }
    return value;
}

function asOrd(row: SqliteRow): number {
    const value = row['ord'];
    if (typeof value !== 'number') {
        throw new Error('expected ord');
    }
    return value;
}

function statusLine(response: Uint8Array): string {
    const decoded = new TextDecoder().decode(response);
    const end = decoded.indexOf('\r\n');
    if (end < 0) {
        throw new Error('expected a status line');
    }
    return decoded.slice(0, end);
}

function assertHashes(row: SqliteRow): void {
    for (const column of [
        'request_hash',
        'request_secrets_hash',
        'response_hash',
        'response_secrets_hash',
        'pair_hash',
    ]) {
        assertStrictEquals(
            asBlob(row, column).byteLength,
            32,
        );
    }
}

async function withDb(
    body: (db: SqliteConnection) => Promise<void>,
): Promise<void> {
    const file = await Deno.makeTempFile({
        prefix: 'fa-ledger-',
    });
    let db: SqliteConnection | undefined;
    try {
        db = await SqliteConnection.open(
            file,
            'writer',
            SQLITE_WRITER_BUSY_TIMEOUT_MS,
        );
        await db.exec(SQLITE_SCHEMA, []);
        await body(db);
    } finally {
        if (db === undefined) {
            await Deno.remove(file);
            return;
        }
        await db.close();
    }
}

async function countPairs(
    db: SqliteConnection,
): Promise<number> {
    const row = one(await db.query(
        'SELECT count(*) AS n'
        + ' FROM fa_message_pairs',
        [],
    ));
    const n = row['n'];
    if (typeof n !== 'number') {
        throw new Error('expected a count');
    }
    return n;
}

async function plantHead(
    db: SqliteConnection,
    fields: {
        id: Uint8Array,
        name: string,
        method: string,
        responseAt: string,
        body: string,
    },
): Promise<void> {
    const hash = new Uint8Array(32).fill(0x44);
    await db.exec(PLANT, [
        fields.id,
        identifierAt(250),
        PATH,
        fields.name,
        NIL,
        'fa_owner',
        fields.method,
        fields.responseAt,
        textBytes('head'),
        REQUEST_SALT,
        hash,
        EMPTY,
        hash,
        textBytes(
            'HTTP/1.1 201 \r\ndate: X\r\n\r\n'
            + fields.body,
        ),
        RESPONSE_SALT,
        hash,
        EMPTY,
        hash,
        hash,
    ]);
}

async function ask(
    db: SqliteConnection,
    attempt: string,
    rows: readonly LedgerRow[],
): Promise<readonly SqliteRow[]> {
    await db.begin(true);
    try {
        const answered = await db.query(
            sqliteStatementText(rows.length),
            binds(attempt, rows),
        );
        await db.commit();
        return answered;
    } catch (caught) {
        await db.rollback();
        throw caught;
    }
}

async function constraint(
    db: SqliteConnection,
    attempt: string,
    rows: readonly LedgerRow[],
): Promise<{
    error: SqliteDriverError,
    landed: readonly SqliteRow[],
}> {
    await db.begin(true);
    try {
        await db.query(
            sqliteStatementText(rows.length),
            binds(attempt, rows),
        );
        throw new Error(
            'statement did not reject',
        );
    } catch (caught) {
        if (!(caught instanceof SqliteDriverError)) {
            throw caught;
        }
        const landed = await db.query(
            'SELECT id, supersedes'
            + ' FROM fa_message_pairs'
            + ' WHERE id IN ('
            + rows.map(() => '?').join(', ')
            + ')',
            rows.map((row) => row.id),
        );
        return { error: caught, landed };
    } finally {
        await db.rollback();
    }
}

Deno.test(
    'sqliteStatementText requires a row',
    () => {
        assertThrows(
            () => sqliteStatementText(0),
            Error,
            'ledger statement requires a row',
        );
    },
);

Deno.test(
    'the attempt class is the only leading bind',
    () => {
        assertStrictEquals(
            SQLITE_LEADING_PARAMETERS,
            1,
        );
        assertStrictEquals(
            SQLITE_PARAMETERS_PER_ROW,
            15,
        );
        const oneRow = sqliteStatementText(1);
        const twoRows = sqliteStatementText(2);
        assertStringIncludes(
            oneRow,
            'SELECT $1 AS class',
        );
        assertStringIncludes(oneRow, '$16');
        assertStrictEquals(oneRow.includes('$17'), false);
        assertStringIncludes(twoRows, '$31');
        assertStrictEquals(
            twoRows.includes('$32'),
            false,
        );
        for (const sql of [oneRow, twoRows]) {
            assertStrictEquals(
                sql.includes(CLOCK),
                false,
            );
            assertStrictEquals(
                sql.includes('pg_notify'),
                false,
            );
            assertStrictEquals(
                sql.includes('notified'),
                false,
            );
            assertStrictEquals(
                sql.includes('clock_timestamp'),
                false,
            );
            assertStrictEquals(
                sql.includes('to_char'),
                false,
            );
            assertStrictEquals(
                sql.includes('bool_or'),
                false,
            );
            assertStrictEquals(
                sql.includes('LATERAL'),
                false,
            );
            assertStrictEquals(
                sql.includes('PLACING'),
                false,
            );
            assertStrictEquals(
                sql.includes('greatest'),
                false,
            );
            assertStrictEquals(
                sql.includes('inserted'),
                false,
            );
        }
    },
);

Deno.test(
    'two document rows that share a head'
    + ' insert nothing',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: FUTURE,
                body: 'kept',
            });
            const failed = await constraint(
                db,
                'in-order',
                [
                    ledgerRow({
                        id: identifierAt(1),
                        operationId: identifierAt(2),
                        name: 'note',
                        method: 'PUT',
                        body: 'one',
                        ifMatch: null,
                    }),
                    ledgerRow({
                        id: identifierAt(3),
                        operationId: identifierAt(4),
                        name: 'note',
                        method: 'PUT',
                        body: 'two',
                        ifMatch: null,
                    }),
                ],
            );
            assertStrictEquals(
                failed.error.errcode,
                2067,
            );
            assertStringIncludes(
                failed.error.message,
                'fa_message_pairs.path, '
                + 'fa_message_pairs.name, '
                + 'fa_message_pairs.supersedes',
            );
            assertEquals(
                asBlob(
                    one(failed.landed),
                    'supersedes',
                ),
                head,
            );
            assertStrictEquals(
                await countPairs(db),
                1,
            );
        });
    },
);

Deno.test(
    'two rows with one id insert nothing',
    async () => {
        await withDb(async (db) => {
            const failed = await constraint(
                db,
                'blind',
                [
                    ledgerRow({
                        id: identifierAt(1),
                        operationId: identifierAt(2),
                        name: 'left',
                        method: 'PUT',
                        body: 'one',
                        ifMatch: null,
                    }),
                    ledgerRow({
                        id: identifierAt(1),
                        operationId: identifierAt(4),
                        name: 'right',
                        method: 'PUT',
                        body: 'two',
                        ifMatch: null,
                    }),
                ],
            );
            assertStrictEquals(
                failed.error.errcode,
                1555,
            );
            assertStringIncludes(
                failed.error.message,
                'fa_message_pairs.id',
            );
            assertStrictEquals(
                await countPairs(db),
                0,
            );
        });
    },
);

Deno.test(
    'a future head stamps one microsecond later',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: FUTURE,
                body: 'kept',
            });
            const answered = await ask(db, 'in-order', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'new',
                    ifMatch: null,
                }),
            ]);
            const row = one(answered);
            assertStrictEquals(
                asText(row, 'stamp'),
                FUTURE_NEXT,
            );
            assertStrictEquals(
                asText(row, 'outcome'),
                'land',
            );
            assertStrictEquals(
                asText(row, 'head_response_at'),
                FUTURE,
            );
            assertStrictEquals(
                asText(row, 'head_method'),
                'PUT',
            );
            assertEquals(asBlob(row, 'head_id'), head);
            assertEquals(
                asBlob(row, 'supersedes'),
                head,
            );
            assertStrictEquals(
                await countPairs(db),
                2,
            );
        });
    },
);

Deno.test(
    'a stale latch inserts nothing',
    async () => {
        await withDb(async (db) => {
            await plantHead(db, {
                id: identifierAt(9),
                name: 'note',
                method: 'PUT',
                responseAt: FUTURE,
                body: 'kept',
            });
            const first = identifierAt(1);
            const second = identifierAt(3);
            const answered = await ask(db, 'blind', [
                ledgerRow({
                    id: first,
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'new',
                    ifMatch: NEVER,
                }),
                ledgerRow({
                    id: second,
                    operationId: identifierAt(4),
                    name: 'note',
                    method: 'PUT',
                    body: 'also',
                    ifMatch: null,
                }),
            ]);
            assertStrictEquals(answered.length, 2);
            assertEquals(
                asBlob(at(answered, 0), 'id'),
                first,
            );
            assertEquals(
                asBlob(at(answered, 1), 'id'),
                second,
            );
            assertStrictEquals(
                asOrd(at(answered, 0)),
                1,
            );
            assertStrictEquals(
                asOrd(at(answered, 1)),
                2,
            );
            assertStrictEquals(
                asText(at(answered, 0), 'outcome'),
                'stale',
            );
            assertStrictEquals(
                asText(at(answered, 1), 'outcome'),
                'stale',
            );
            assertStrictEquals(
                asText(at(answered, 0), 'raw_outcome'),
                'stale',
            );
            assertStrictEquals(
                asText(at(answered, 1), 'raw_outcome'),
                'land',
            );
            assertStrictEquals(
                await countPairs(db),
                1,
            );
        });
    },
);

Deno.test(
    'a matched latch with no landing'
    + ' document row inserts nothing',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: '2020-01-01T00:00:00.000000Z',
                body: 'kept',
            });
            const answered = await ask(db, 'in-order', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'kept',
                    ifMatch: head,
                }),
                ledgerRow({
                    id: identifierAt(3),
                    operationId: identifierAt(4),
                    name: 'note',
                    method: 'PUT',
                    body: 'sibling',
                    ifMatch: null,
                }),
            ]);
            assertStrictEquals(answered.length, 2);
            assertStrictEquals(
                asText(at(answered, 0), 'outcome'),
                'matched',
            );
            assertStrictEquals(
                asText(at(answered, 1), 'outcome'),
                'matched',
            );
            assertStrictEquals(
                asText(at(answered, 0), 'raw_outcome'),
                'matched',
            );
            assertStrictEquals(
                asText(at(answered, 1), 'raw_outcome'),
                'land',
            );
            assertStrictEquals(
                await countPairs(db),
                1,
            );
        });
    },
);

Deno.test(
    'a put over a put head stores status 200',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: '2020-01-01T00:00:00.000000Z',
                body: 'kept',
            });
            const row = one(await ask(db, 'in-order', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'new',
                    ifMatch: null,
                }),
            ]));
            assertStrictEquals(
                statusLine(asBlob(row, 'response')),
                'HTTP/1.1 200 ',
            );
            assertStrictEquals(
                asText(row, 'outcome'),
                'land',
            );
            assertEquals(
                asBlob(row, 'supersedes'),
                head,
            );
            assertStrictEquals(
                await countPairs(db),
                2,
            );
        });
    },
);

Deno.test(
    'a genesis put keeps the prefix status',
    async () => {
        await withDb(async (db) => {
            const id = identifierAt(1);
            const row = one(await ask(db, 'blind', [
                ledgerRow({
                    id,
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'born',
                    ifMatch: null,
                }),
            ]));
            assertStrictEquals(
                statusLine(asBlob(row, 'response')),
                'HTTP/1.1 201 ',
            );
            assertEquals(
                asBlob(row, 'supersedes'),
                NIL,
            );
            const stamp = asText(row, 'stamp');
            assertStrictEquals(STAMP.test(stamp), true);
            assertNotEquals(stamp, CLOCK);
            assertHashes(row);
            assertStrictEquals(row['head_id'], null);
            assertStrictEquals(
                row['head_response'],
                null,
            );
            assertStrictEquals(
                row['head_method'],
                null,
            );
            assertStrictEquals(
                row['head_response_at'],
                null,
            );
            assertStrictEquals(
                row['head_requester_identity_id'],
                null,
            );
            assertStrictEquals(
                asText(row, 'requester_identity_id'),
                'fa_owner',
            );
            assertStrictEquals(asText(row, 'path'), PATH);
            assertStrictEquals(
                asText(row, 'name'),
                'note',
            );
            assertStrictEquals(
                asText(row, 'method'),
                'PUT',
            );
            assertStrictEquals(asOrd(row), 1);
            const stored = one(await db.query(
                'SELECT response_at, pair_hash'
                + ' FROM fa_message_pairs'
                + ' WHERE id = ?',
                [id],
            ));
            assertStrictEquals(
                asText(stored, 'response_at'),
                stamp,
            );
            assertEquals(
                asBlob(stored, 'pair_hash'),
                asBlob(row, 'pair_hash'),
            );
            assertStrictEquals(
                asBlob(stored, 'pair_hash').byteLength,
                32,
            );
            assertStrictEquals(await countPairs(db), 1);
        });
    },
);

Deno.test(
    'a put over a delete head keeps the prefix',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'DELETE',
                responseAt: FUTURE,
                body: 'gone',
            });
            const row = one(await ask(db, 'in-order', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'PUT',
                    body: 'back',
                    ifMatch: null,
                }),
            ]));
            assertStrictEquals(
                statusLine(asBlob(row, 'response')),
                'HTTP/1.1 201 ',
            );
            assertEquals(
                asBlob(row, 'supersedes'),
                head,
            );
            assertStrictEquals(
                asText(row, 'stamp'),
                FUTURE_NEXT,
            );
            assertStrictEquals(
                await countPairs(db),
                2,
            );
        });
    },
);

Deno.test(
    'a delete over a put head keeps the prefix',
    async () => {
        await withDb(async (db) => {
            const head = identifierAt(9);
            await plantHead(db, {
                id: head,
                name: 'note',
                method: 'PUT',
                responseAt: '2020-01-01T00:00:00.000000Z',
                body: 'kept',
            });
            const row = one(await ask(db, 'blind', [
                ledgerRow({
                    id: identifierAt(1),
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'DELETE',
                    body: 'gone',
                    ifMatch: null,
                }),
            ]));
            assertStrictEquals(
                statusLine(asBlob(row, 'response')),
                'HTTP/1.1 201 ',
            );
            assertStrictEquals(
                asText(row, 'method'),
                'DELETE',
            );
            assertEquals(
                asBlob(row, 'supersedes'),
                head,
            );
            assertStrictEquals(
                await countPairs(db),
                2,
            );
        });
    },
);

Deno.test(
    'two posts with one supersedes both insert',
    async () => {
        await withDb(async (db) => {
            const first = identifierAt(1);
            const second = identifierAt(3);
            const posted = await ask(db, 'blind', [
                ledgerRow({
                    id: first,
                    operationId: identifierAt(2),
                    name: 'note',
                    method: 'POST',
                    body: 'a',
                    ifMatch: null,
                }),
                ledgerRow({
                    id: second,
                    operationId: identifierAt(4),
                    name: 'note',
                    method: 'POST',
                    body: 'b',
                    ifMatch: null,
                }),
            ]);
            assertStrictEquals(posted.length, 2);
            assertEquals(
                asBlob(at(posted, 0), 'id'),
                first,
            );
            assertEquals(
                asBlob(at(posted, 1), 'id'),
                second,
            );
            assertStrictEquals(asOrd(at(posted, 0)), 1);
            assertStrictEquals(asOrd(at(posted, 1)), 2);
            for (const index of [0, 1]) {
                const row = at(posted, index);
                assertStrictEquals(
                    asText(row, 'outcome'),
                    'land',
                );
                assertStrictEquals(
                    asText(row, 'raw_outcome'),
                    'land',
                );
                assertEquals(
                    asBlob(row, 'supersedes'),
                    NIL,
                );
                assertStrictEquals(
                    statusLine(asBlob(row, 'response')),
                    'HTTP/1.1 201 ',
                );
            }
            assertStrictEquals(await countPairs(db), 2);
            const put = one(await ask(db, 'blind', [
                ledgerRow({
                    id: identifierAt(5),
                    operationId: identifierAt(6),
                    name: 'note',
                    method: 'PUT',
                    body: 'c',
                    ifMatch: null,
                }),
            ]));
            assertEquals(asBlob(put, 'supersedes'), NIL);
            assertStrictEquals(
                statusLine(asBlob(put, 'response')),
                'HTTP/1.1 201 ',
            );
            assertStrictEquals(asOrd(put), 1);
            assertStrictEquals(await countPairs(db), 3);
        });
    },
);
```

- [ ] **Step 2: Run the test to verify it fails**

From the worktree, run:

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
export DENO_DIR="$TMPDIR/deno-dir"
export JWT_HMAC_SIGNING_KEY=\
"${JWT_HMAC_SIGNING_KEY:-test-hmac-signing-key}"
TZ=UTC deno test --frozen --no-check \
    --sanitize-ops --sanitize-resources \
    --allow-env --allow-read \
    --allow-write --allow-net \
    --allow-run=deno,./bin/serve,./deploy,sh,\
./test,./bin/postgres-wipe,\
./bin/postgres-seed,./bin/measure \
    --preload ./tests/hmac-test-key.ts \
    --preload ./tests/local-storage-stub.ts \
    --preload ./tests/session-storage-stub.ts \
    --preload ./tests/worker-name-prefix.ts \
    --parallel \
    tests/ledger-statement-sqlite.test.ts
popd
```

Expected: FAIL, exit non-zero. The failure says
`sqliteStatementText` is not exported. Task 3's
module is already on disk. Leave the sanitizer
flags in place.

- [ ] **Step 3: Write the statement**

In `api/sqlite-worker.ts`, add `namedBinds` beside
`binds`. `SqliteBind` is already imported.

```ts
function namedBinds(
    params: readonly SqliteBind[],
): Record<string, SqliteBind> {
    const named: Record<string, SqliteBind> = {};
    const values = binds(params);
    for (let i = 0; i < values.length; i++) {
        const value = values[i];
        if (value === undefined) {
            throw new Error(
                'sqlite bind is not a value',
            );
        }
        named['$' + String(i + 1)] = value;
    }
    return named;
}
```

Replace `SqliteWorkerSeat.query` and
`SqliteWorkerSeat.exec` with these methods.
`#statement` and `#database` stay as Task 1
wrote them.

```ts
    query(
        sql: string,
        params: readonly SqliteBind[],
    ): readonly SqliteRow[] {
        const prepared = this.#statement(sql);
        if (sql.includes('$1')) {
            return prepared.all(
                namedBinds(params),
            ) as readonly SqliteRow[];
        }
        return prepared.all(
            ...binds(params),
        ) as readonly SqliteRow[];
    }

    exec(
        sql: string,
        params: readonly SqliteBind[],
    ): readonly SqliteRow[] {
        if (params.length === 0) {
            this.#database.exec(sql);
            return [];
        }
        const prepared = this.#statement(sql);
        if (sql.includes('$1')) {
            prepared.run(namedBinds(params));
            return [];
        }
        prepared.run(...binds(params));
        return [];
    }
```

At the end of `registerLedgerFunctions`, after
the `fa_later_stamp` registration and still
inside that function, `db` is the open
`DatabaseSync`. `SQLOutputValue` and
`SQLInputValue` are the imports Task 3 added.
Paste:

```ts
    // One call per answer row. The formal count is
    // the registered arity. The INSERT is prepared
    // on first land, on this connection, so it joins
    // the open transaction. A constraint error keeps
    // the SQLite message and errcode.
    const insertSql =
        'INSERT INTO fa_message_pairs ('
        + 'id, operation_id, path, name, supersedes, '
        + 'requester_identity_id, method, '
        + 'response_at, request, request_salt, '
        + 'request_hash, request_secrets, '
        + 'request_secrets_hash, response, '
        + 'response_salt, response_hash, '
        + 'response_secrets, '
        + 'response_secrets_hash, pair_hash'
        + ') VALUES ('
        + '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '
        + '?, ?, ?, ?, ?, ?, ?, ?, ?)';
    let insertPair:
        | ReturnType<DatabaseSync['prepare']>
        | undefined;
    function insertMessagePair(
        outcome: SQLOutputValue,
        rawOutcome: SQLOutputValue,
        id: SQLOutputValue,
        operationId: SQLOutputValue,
        path: SQLOutputValue,
        name: SQLOutputValue,
        supersedes: SQLOutputValue,
        requesterIdentityId: SQLOutputValue,
        method: SQLOutputValue,
        responseAt: SQLOutputValue,
        request: SQLOutputValue,
        requestSalt: SQLOutputValue,
        requestHash: SQLOutputValue,
        requestSecrets: SQLOutputValue,
        requestSecretsHash: SQLOutputValue,
        response: SQLOutputValue,
        responseSalt: SQLOutputValue,
        responseHash: SQLOutputValue,
        responseSecrets: SQLOutputValue,
        responseSecretsHash: SQLOutputValue,
        pairHash: SQLOutputValue,
    ): SQLInputValue {
        if (
            outcome !== 'land'
            || rawOutcome !== 'land'
        ) {
            return 0;
        }
        if (insertPair === undefined) {
            insertPair = db.prepare(insertSql);
        }
        insertPair.run(
            id,
            operationId,
            path,
            name,
            supersedes,
            requesterIdentityId,
            method,
            responseAt,
            request,
            requestSalt,
            requestHash,
            requestSecrets,
            requestSecretsHash,
            response,
            responseSalt,
            responseHash,
            responseSecrets,
            responseSecretsHash,
            pairHash,
        );
        return 0;
    }
    db.function(
        'fa_insert_message_pair',
        insertMessagePair,
    );
```

Append this source to the end of
`api/ledger-statement-sqlite.ts`. Every CTE is
in this function.

```ts
export const SQLITE_LEADING_PARAMETERS = 1;
export const SQLITE_PARAMETERS_PER_ROW = 15;

const NIL_BLOB =
    "x'00000000000000000000000000000000'";
const NEVER_BLOB =
    "x'ffffffffffffffffffffffffffffffff'";

// SQLite WITH accepts only SELECT, so the land
// write is fa_insert_message_pair in the final
// WHERE. Head reads are materialized first: a
// row this statement inserts is not a head.
// node:sqlite binds $n by name, so $1 is the
// first token. The IMF date is text and ||
// yields text; CAST the response to BLOB for
// the STRICT column.

function sqliteTuples(rowCount: number): string {
    const rows: string[] = [];
    for (let row = 0; row < rowCount; row++) {
        const binds: string[] = [];
        for (
            let field = 0;
            field < SQLITE_PARAMETERS_PER_ROW;
            field++
        ) {
            const n = SQLITE_LEADING_PARAMETERS + 1
                + row * SQLITE_PARAMETERS_PER_ROW
                + field;
            binds.push('$' + String(n));
        }
        rows.push(
            '        (' + String(row + 1) + ',\n'
            + '            '
            + binds.slice(0, 4).join(', ')
            + ',\n'
            + '            '
            + binds.slice(4, 8).join(', ')
            + ',\n'
            + '            '
            + binds.slice(8, 12).join(', ')
            + ',\n'
            + '            '
            + binds.slice(12).join(', ')
            + ')',
        );
    }
    return rows.join(',\n');
}

export function sqliteStatementText(
    rowCount: number,
): string {
    if (rowCount < 1) {
        throw new Error(
            'ledger statement requires a row',
        );
    }
    return [
        'WITH attempt AS (',
        '    SELECT $1 AS class',
        '),',
        'input(',
        '    ord, id, operation_id, path, name,',
        '    requester_identity_id, method,',
        '    request, request_salt, request_secrets,',
        '    response_prefix, response_suffix,',
        '    response_salt, response_secrets,',
        '    if_match, notify',
        ') AS (',
        '    VALUES',
        sqliteTuples(rowCount),
        '),',
        'headed AS MATERIALIZED (',
        '    SELECT i.*,',
        '        h.id AS head_id,',
        '        h.response_at AS head_response_at,',
        '        h.response AS head_response,',
        '        h.method AS head_method,',
        '        h.requester_identity_id',
        '            AS head_requester_identity_id',
        '    FROM input i',
        '    LEFT JOIN fa_message_pairs h',
        '        ON h.id = (',
        '            SELECT p.id',
        '            FROM fa_message_pairs p',
        '            WHERE p.path = i.path',
        '              AND p.name = i.name',
        "              AND p.method IN ('PUT', 'DELETE')",
        '            ORDER BY p.response_at DESC,',
        '                p.id DESC',
        '            LIMIT 1',
        '        )',
        '),',
        'stamped AS (',
        '    SELECT h.*,',
        '        CASE',
        '            WHEN h.head_id IS NULL',
        '                AND (',
        '                    SELECT class FROM attempt',
        "                ) = 'blind'",
        '            THEN fa_later_stamp(NULL)',
        '            ELSE fa_later_stamp(',
        '                h.head_response_at',
        '            )',
        '        END AS stamp',
        '    FROM headed h',
        '),',
        'spliced AS (',
        '    SELECT s.*,',
        '        CAST(',
        '            CASE',
        "                WHEN s.method <> 'PUT'",
        '                    OR s.head_id IS NULL',
        "                    OR s.head_method = 'DELETE'",
        '                THEN s.response_prefix',
        '                ELSE fa_overlay_put_status(',
        '                    s.response_prefix',
        '                )',
        '            END',
        '            || fa_imf_fixdate(s.stamp)',
        '            || s.response_suffix',
        '            AS BLOB',
        '        ) AS response,',
        '        COALESCE(s.head_id, ' + NIL_BLOB + ')',
        '            AS supersedes',
        '    FROM stamped s',
        '),',
        'hashed AS (',
        '    SELECT sp.*,',
        '        fa_leaf_hash(',
        '            sp.request_salt, sp.request',
        '        ) AS request_hash,',
        '        fa_secrets_hash(sp.request_secrets)',
        '            AS request_secrets_hash,',
        '        fa_leaf_hash(',
        '            sp.response_salt, sp.response',
        '        ) AS response_hash,',
        '        fa_secrets_hash(sp.response_secrets)',
        '            AS response_secrets_hash',
        '    FROM spliced sp',
        '),',
        'rooted AS (',
        '    SELECT hs.*,',
        '        fa_pair_root(',
        '            hs.id, hs.operation_id,',
        '            hs.path, hs.name, hs.supersedes,',
        '            hs.requester_identity_id,',
        '            hs.method, hs.stamp,',
        '            hs.request_hash,',
        '            hs.request_secrets_hash,',
        '            hs.response_hash,',
        '            hs.response_secrets_hash',
        '        ) AS pair_hash',
        '    FROM hashed hs',
        '),',
        'classed AS (',
        '    SELECT r.*,',
        '        CASE',
        '            WHEN r.if_match = ' + NEVER_BLOB,
        '                AND r.head_id IS NOT NULL',
        "            THEN 'stale'",
        '            WHEN r.if_match = ' + NEVER_BLOB,
        "            THEN 'land'",
        '            WHEN r.if_match = ' + NIL_BLOB,
        "                AND r.head_method = 'PUT'",
        "            THEN 'stale'",
        '            WHEN r.if_match = ' + NIL_BLOB,
        "            THEN 'land'",
        '            WHEN r.if_match IS NOT NULL',
        '                AND (',
        '                    r.head_id IS NULL',
        '                    OR r.head_id',
        '                        IS NOT r.if_match',
        '                )',
        "            THEN 'stale'",
        '            WHEN r.head_id IS NOT NULL',
        "                AND r.method IN ('PUT', 'DELETE')",
        '                AND fa_message_body_bytes(',
        '                    r.head_response',
        '                ) = fa_message_body_bytes(',
        '                    r.response',
        '                )',
        "            THEN 'matched'",
        "            ELSE 'land'",
        '        END AS raw_outcome,',
        '        r.if_match IS NOT NULL',
        '            AS document_row',
        '    FROM rooted r',
        '),',
        'reported AS (',
        '    SELECT c.*,',
        '        CASE',
        '            WHEN max(CASE',
        "                WHEN c.raw_outcome = 'stale'",
        '                THEN 1 ELSE 0 END) OVER ()',
        "            THEN 'stale'",
        '            WHEN max(CASE',
        "                WHEN c.raw_outcome = 'matched'",
        '                THEN 1 ELSE 0 END) OVER ()',
        '                AND NOT max(CASE',
        "                    WHEN c.raw_outcome = 'land'",
        '                        AND c.document_row',
        '                    THEN 1 ELSE 0 END)',
        '                    OVER ()',
        "            THEN 'matched'",
        "            ELSE 'land'",
        '        END AS outcome',
        '    FROM classed c',
        ')',
        'SELECT',
        '    rep.id,',
        '    rep.path,',
        '    rep.name,',
        '    rep.method,',
        '    rep.outcome,',
        '    rep.raw_outcome,',
        '    rep.stamp,',
        '    rep.response,',
        '    rep.head_id,',
        '    rep.head_response,',
        '    rep.head_method,',
        '    rep.supersedes,',
        '    rep.request_hash,',
        '    rep.request_secrets_hash,',
        '    rep.response_hash,',
        '    rep.response_secrets_hash,',
        '    rep.pair_hash,',
        '    rep.requester_identity_id,',
        '    rep.head_response_at,',
        '    rep.head_requester_identity_id,',
        '    rep.ord',
        'FROM reported rep',
        'WHERE fa_insert_message_pair(',
        '    rep.outcome,',
        '    rep.raw_outcome,',
        '    rep.id,',
        '    rep.operation_id,',
        '    rep.path,',
        '    rep.name,',
        '    rep.supersedes,',
        '    rep.requester_identity_id,',
        '    rep.method,',
        '    rep.stamp,',
        '    rep.request,',
        '    rep.request_salt,',
        '    rep.request_hash,',
        '    rep.request_secrets,',
        '    rep.request_secrets_hash,',
        '    rep.response,',
        '    rep.response_salt,',
        '    rep.response_hash,',
        '    rep.response_secrets,',
        '    rep.response_secrets_hash,',
        '    rep.pair_hash',
        ') >= 0',
        'ORDER BY rep.ord',
    ].join('\n');
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run the Step 2 command again.
Expected: PASS, exit 0. `close` runs in a
`finally`, so each worker ends before the
sanitizers look.

- [ ] **Step 5: Commit**

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git add api/ledger-statement-sqlite.ts \
    api/sqlite-worker.ts \
    tests/ledger-statement-sqlite.test.ts
git commit -m "$(cat <<'EOF'
Port the ledger statement to SQLite

Co-Authored-By: Grok 4.7 <noreply@x.ai>
EOF
)"
popd
```

The subject is `Port the ledger statement to SQLite`.
The trailer is the only body line. Leave git
config alone. Leave the branch unpushed.

---

### Task 5: Seat SqliteBackend on the worker pool

**Depends on:** Task 4. **Unblocks:** Task 6.

**Files:**
- Create: `api/backend-sqlite.ts`
- Test: `tests/backend-sqlite.test.ts`

Do not edit Task 1 through Task 4. Do not copy
row locks, `pg_notify`, or `classifyStatement`
onto this write path. Do not import
`api/sqlite-worker.ts`. Do not construct
`DatabaseSync`. No JavaScript write mutex.
`RequestContext` is not involved. Do not
implement `ledgerBuffer` or
`statementExecutions`. `notify` is absent.

Commandments: I Reliability, VI Immutability,
VII Idempotency, X Atomicity. Abominations:
Shared Mutable State, Global State, Internal
Defense, Swallowed Failures, Default Values,
Polling, Cache.

**Interfaces:**
- Consumes Task 1 `SqliteConnection.open(file,
  role, busyTimeoutMs)`, `query(sql, params)`,
  `exec(sql, params)`, `begin(immediate)`,
  `commit()`, `rollback()`, `savepoint(name)`,
  `release(name)`, `rollbackTo(name)`, and
  `close()`. `params` is an array.
  `SqliteDriverError` has `errcode`. Constants:
  `SQLITE_WRITER_COUNT` 2, `SQLITE_READER_COUNT`
  1, `SQLITE_WRITER_BUSY_TIMEOUT_MS` 30000,
  `SQLITE_READER_BUSY_TIMEOUT_MS` 0,
  `SQLITE_ACQUIRE_TIMEOUT_MS` 5000.
- Consumes Task 2 `SQLITE_SCHEMA` and
  `SQLITE_DROP_SCHEMA`.
- Consumes Task 4 `sqliteStatementText`,
  `SQLITE_LEADING_PARAMETERS` (1),
  `SQLITE_PARAMETERS_PER_ROW` (15). The
  statement text binds `$1` then 15 values per
  row. The worker turns that array into named
  binds. `?` stays positional. `inserted` is not
  a column; `isInserted` derives it.
- `exec(sql, [])` runs the whole script.
  `query` returns rows, so `RETURNING` uses
  `query`. Extended errcodes: CHECK 275, primary
  key 1555, unique 2067. Messages name
  `fa_message_pairs.path`, `.name`, and
  `.supersedes`, or `.id`, or
  `CHECK constraint failed: <name>`.
- `open` sets `journal_mode=WAL`,
  `synchronous=OFF`, `busy_timeout`, and
  `query_only=ON` for a reader. This task does
  not send those pragmas. It opens every writer
  before it constructs a reader.
- `SqliteConnection.close()` replies and
  terminates that worker. The last close of a
  file unlinks it, the `-wal`, and the `-shm`.
  An earlier close leaves the file.

`new SqliteBackend()` uses
`Deno.makeTempFileSync`. `readonly path` is
that file and stays readable after close.
`close(): Promise<void>` awaits each worker
reply. The isolate yields, so the reply
arrives. A second `close` awaits the same
shutdown. `[Symbol.dispose]` starts `close`
and does not await it. Tests
`await backend.close()` in `finally`. After
the last worker closes, the file, `-wal`,
and `-shm` are gone. Shutdown also removes
them and ignores `NotFound` only.

`read` and `transaction` do not call `hasSchema`
before `fn`. A query that names a missing
`fa_message_pairs` becomes `MissingTableError`.
An empty head batch returns `[]` before SQL, so
it needs no schema.

Errcode 1555, or 2067 whose message names `.id`
and not the succession columns, becomes `code`
`'23505'` and constraint
`'fa_message_pairs_pkey'`. Succession columns
become `'fa_message_pairs_succession'` and then
`mapStatementError` (`SuccessionConflict`).
`append` uses `mapPostgresError` only, so that
same succession failure is `ApiError` `'unique
constraint'`. CHECK 275 becomes `'23514'` and
the named `*_chk` constraint, then
`mapPostgresError` (`'check failed'`, status
500). A unique failure that names neither shape
throws `'unique constraint has no name'`.

`explainContaining` runs `EXPLAIN QUERY PLAN` of
the same text as the one-key containing read.
Keep that seek on
`fa_message_pairs_body_entry` `(key, value)`.
Do not rewrite it as `name IN (SELECT ...)` over
`fa_message_pairs`: that plan scans the pairs
table and fails the pin.

When every writer is checked out, the next
checkout waits on a promise up to
`acquireTimeoutMs` and throws `Error` `'sqlite
writer acquire timed out'`. The wait is
`setTimeout`. It is not `busy_timeout`. A short
`writerBusyTimeoutMs` makes the second
`begin(true)` reject with `SqliteDriverError`
while the first transaction is open. `begin`
failure is outside the rollback catch.

`refuseNextSuccessions` stores the count. It
does not add. The next `executeLedger`
decrements and throws `SuccessionConflict`
before SQL.

A nested `executeLedger` uses that `Tx`'s
worker inside `SAVEPOINT fa_sp_N`. On a unique
or primary-key failure it runs `rollbackTo`,
then `release`, maps the error, and leaves the
outer transaction usable. Readonly `append` and
`holdOrganization` throw `'Cannot write in a
readonly transaction.'`. `executeLedger` does
not consult the mode. The `now` argument is
ignored.

`holdOrganization` and the statement gate select
the genesis PUT at supersedes nil. No `FOR
SHARE` and no `FOR UPDATE`. The gate matches
`rosterOrganizationsOf` /
`ownOrganizationDocumentsOf` and runs before the
statement.

Reads return new records. Wire and secrets are
latin-1 strings. Salts and hashes are lowercase
hex. Identifiers are base64url. Order is
`response_at`, then `id`. Heads are descending
with `LIMIT 1`. Collection heads are a window,
not `WITH RECURSIVE`. A DELETE head is absent.
Containing reads accept only `/invitations/`.
An empty `contains` matches JSON objects
(`fa_message_body_json(...) IS NOT NULL`) and
does not query the entry table.

The test's second id is `nextId`. `./test`
rejects the case-insensitive word `IDB`.

- [ ] **Step 1: Write the failing test**

Create `tests/backend-sqlite.test.ts`:

```ts
import {
    assertEquals,
    assertInstanceOf,
    assertNotEquals,
    assertRejects,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import { SqliteBackend }
    from '../api/backend-sqlite.ts';
import type { SqliteBackendOptions }
    from '../api/backend-sqlite.ts';
import { SqliteDriverError }
    from '../api/sqlite-protocol.ts';
import { MissingTableError } from '../api/db.ts';
import { SuccessionConflict }
    from '../api/ledger-statement.ts';
import { ORGANIZATIONS_PATH }
    from '../api/organization-hold.ts';
import { ApiError, HTTP_INTERNAL_ERROR }
    from '../shared/http-errors.ts';
import { Octets } from
    '../shared/http-message/octets.ts';
import {
    compareIdentifiers,
    encodeIdentifier,
    generateIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import type { StatementBind }
    from '../shared/ledger-statement.ts';
import type { MessagePairEntity }
    from '../shared/types.ts';
import { ledgerFields } from './ledger-row.ts';

const PATH = '/widgets/';
const STAMP = '2026-04-01T00:00:00.000000Z';
const OPERATION_ID = '0123456789ABCDEFGHIJKw';
const PAIRS_PKEY = 'fa_message_pairs_pkey';

type Settled =
    | { ok: true }
    | { ok: false; error: unknown };

function settle(work: Promise<unknown>): Promise<Settled> {
    return work.then(
        () => ({ ok: true }),
        (error: unknown) => ({ ok: false, error }),
    );
}

function defer(): {
    readonly promise: Promise<void>;
    readonly resolve: () => void;
} {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

// Two turns: checkout's promise has resumed and
// the writer is held inside its begin.
async function yieldTurns(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
}

function delay(ms: number): {
    readonly promise: Promise<void>;
    readonly cancel: () => void;
} {
    let timer = 0;
    const promise = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
    });
    return {
        promise,
        cancel: () => clearTimeout(timer),
    };
}

async function withBackend(
    fn: (backend: SqliteBackend) => Promise<void>,
    options?: SqliteBackendOptions,
): Promise<void> {
    const backend = new SqliteBackend(options);
    try {
        await fn(backend);
    } finally {
        await backend.close();
    }
}

function textBytes(text: string): Uint8Array {
    const bytes = Octets.fromLatin1(text).asBytes();
    if (bytes.byteLength === 0) return new Uint8Array(0);
    return bytes;
}

async function pair(
    id: string,
    name: string,
    responseAt: string,
    supersedes = NIL_IDENTIFIER,
    path = PATH,
): Promise<MessagePairEntity> {
    const fields = await ledgerFields({
        id,
        path,
        name,
        requester_identity_id: 'fa_owner',
        method: 'PUT',
        response_at: responseAt,
        request: 'PUT ' + path + name + ' HTTP/1.1\r\n\r\n',
        response: 'HTTP/1.1 201 \r\n\r\nok',
        operation_id: OPERATION_ID,
        supersedes,
    });
    return { id, ...fields };
}

function bind(
    id: string,
    name: string,
    path = PATH,
): StatementBind {
    const requestSalt = new Uint8Array(16);
    requestSalt.fill(0x11);
    const responseSalt = new Uint8Array(16);
    responseSalt.fill(0x22);
    return {
        id,
        operationId: OPERATION_ID,
        path,
        name,
        requesterIdentityId: 'fa_owner',
        method: 'PUT',
        request: textBytes('req'),
        requestSalt,
        requestSecrets: new Uint8Array(0),
        responsePrefix: textBytes(
            'HTTP/1.1 201 \r\ndate: ',
        ),
        responseSuffix: textBytes('\r\n\r\nok'),
        responseSalt,
        responseSecrets: new Uint8Array(0),
        ifMatch: null,
        notify: '',
    };
}

function identifierForPrefix(ch: string): string {
    const bytes = new Uint8Array(16);
    const digit: Record<string, number> = {
        A: 0,
        a: 26,
        '0': 52,
        '-': 62,
        _: 63,
    };
    const value = digit[ch];
    if (value === undefined) {
        throw new Error('unknown identifier prefix');
    }
    bytes[0] = value << 2;
    bytes[15] = 1;
    return encodeIdentifier(bytes);
}

function scansPairs(plan: string): boolean {
    for (const line of plan.split('\n')) {
        if (!line.includes('SCAN')) continue;
        if (line.includes('fa_message_pairs_body_entry')) {
            continue;
        }
        if (line.includes('fa_message_pairs')) return true;
    }
    return false;
}

async function rejectCheck(
    mutate: (row: MessagePairEntity) => void,
): Promise<void> {
    await withBackend(async (backend) => {
        await backend.postSchemaCreation();
        const row = await pair(
            generateIdentifier(), 'bad', STAMP,
        );
        mutate(row);
        const error = await assertRejects(() =>
            backend.transaction(
                'readwrite',
                (tx) => tx.append(row),
            ),
        );
        assertInstanceOf(error, ApiError);
        assertStrictEquals(
            error.message, 'check failed',
        );
        assertStrictEquals(
            error.status, HTTP_INTERNAL_ERROR,
        );
        assertEquals(
            await backend.read((tx) => tx.getById(row.id)),
            null,
        );
    });
}

Deno.test(
    'a path CHECK failure maps to check failed',
    async () => {
        await rejectCheck((row) => {
            row.path = 'widgets';
        });
    },
);

Deno.test(
    'a method CHECK failure maps to check failed',
    async () => {
        await rejectCheck((row) => {
            row.method = 'put';
        });
    },
);

Deno.test(
    'a salt CHECK failure maps to check failed',
    async () => {
        await rejectCheck((row) => {
            row.request_salt = 'aa';
        });
    },
);

Deno.test(
    'a hash CHECK failure maps to check failed',
    async () => {
        await rejectCheck((row) => {
            row.request_hash = 'bb';
        });
    },
);

Deno.test(
    'two PUTs in one statement conflict on succession',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const first = bind(
                generateIdentifier(), 'doc',
            );
            const second = bind(
                generateIdentifier(), 'doc',
            );
            await assertRejects(
                () => backend.executeLedger(
                    'blind',
                    [first, second],
                    undefined,
                    undefined,
                ),
                SuccessionConflict,
            );
            assertEquals(
                await backend.read((tx) =>
                    tx.getById(first.id),
                ),
                null,
            );
        });
    },
);

Deno.test(
    'two new rows in one statement conflict'
    + ' on the primary key',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            const error = await assertRejects(() =>
                backend.executeLedger(
                    'blind',
                    [bind(id, 'left'), bind(id, 'right')],
                    undefined,
                    undefined,
                ),
            );
            assertEquals(
                error instanceof SuccessionConflict,
                false,
            );
            const fault = error as {
                code?: string;
                constraint?: string;
            };
            assertEquals(fault.code, '23505');
            assertEquals(fault.constraint, PAIRS_PKEY);
        });
    },
);

Deno.test(
    'a standalone read during an open write sees'
    + ' committed rows, then the write commits',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const idA = generateIdentifier();
            const nextId = generateIdentifier();
            const rowA = await pair(idA, 'seen', STAMP);
            const rowB = await pair(nextId, 'hidden', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(rowA),
            );
            const release = defer();
            const entered = defer();
            let writing = settle(Promise.resolve());
            try {
                writing = settle(backend.transaction(
                    'readwrite',
                    async (tx) => {
                        await tx.append(rowB);
                        entered.resolve();
                        await release.promise;
                    },
                ));
                await entered.promise;
                const during = await backend.read((tx) =>
                    tx.getAll(),
                );
                const duringIds = during.map((row) =>
                    row.id,
                );
                assertEquals(
                    duringIds.includes(idA), true,
                );
                assertEquals(
                    duringIds.includes(nextId), false,
                );
                release.resolve();
                const done = await writing;
                if (!done.ok) throw done.error;
                const after = await backend.read((tx) =>
                    tx.getAll(),
                );
                const afterIds = after.map((row) => row.id);
                assertEquals(afterIds.includes(idA), true);
                assertEquals(afterIds.includes(nextId), true);
            } finally {
                release.resolve();
                await writing;
            }
        });
    },
);

Deno.test(
    'a one-key containing read searches the entry'
    + ' index on key and value',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const plan = await backend.explainContaining(
                '/invitations/',
                { token: 'abc' },
            );
            const entry = plan.split('\n').find((line) =>
                line.includes(
                    'fa_message_pairs_body_entry',
                ),
            );
            assertNotEquals(entry, undefined);
            if (entry === undefined) return;
            assertStringIncludes(entry, 'key');
            assertStringIncludes(entry, 'value');
            assertEquals(scansPairs(plan), false);
        });
    },
);

Deno.test(
    'a second write waits on another worker while'
    + ' a read during that wait returns',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const idA = generateIdentifier();
            const nextId = generateIdentifier();
            const idC = generateIdentifier();
            const rowA = await pair(idA, 'committed', STAMP);
            const rowB = await pair(nextId, 'open', STAMP);
            const rowC = await pair(idC, 'second', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(rowA),
            );
            const entered = defer();
            const allowAppend = defer();
            const appended = defer();
            const release = defer();
            let first = settle(Promise.resolve());
            let second = settle(Promise.resolve());
            let secondDone = false;
            try {
                first = settle(backend.transaction(
                    'readwrite',
                    async (tx) => {
                        entered.resolve();
                        await allowAppend.promise;
                        await tx.append(rowB);
                        appended.resolve();
                        await release.promise;
                    },
                ));
                await entered.promise;
                second = settle(backend.transaction(
                    'readwrite',
                    async (tx) => {
                        secondDone = true;
                        await tx.append(rowC);
                    },
                ));
                await yieldTurns();
                assertEquals(secondDone, false);
                allowAppend.resolve();
                const bound = delay(500);
                const winner = await Promise.race([
                    appended.promise.then(
                        () => 'appended' as const,
                    ),
                    bound.promise.then(
                        () => 'blocked' as const,
                    ),
                ]);
                bound.cancel();
                assertEquals(winner, 'appended');
                assertEquals(secondDone, false);
                const during = await backend.read((tx) =>
                    tx.getAll(),
                );
                const duringIds = during.map((row) =>
                    row.id,
                );
                assertEquals(
                    duringIds.includes(idA), true,
                );
                assertEquals(
                    duringIds.includes(nextId), false,
                );
                release.resolve();
                const firstDone = await first;
                const secondDoneResult = await second;
                if (!firstDone.ok) throw firstDone.error;
                if (!secondDoneResult.ok) {
                    throw secondDoneResult.error;
                }
                const after = await backend.read((tx) =>
                    tx.getAll(),
                );
                const afterIds = after.map((row) => row.id);
                assertEquals(afterIds.includes(nextId), true);
                assertEquals(afterIds.includes(idC), true);
            } finally {
                allowAppend.resolve();
                release.resolve();
                await first;
                await second;
            }
        });
    },
);

Deno.test(
    'a short writer busy timeout rejects the'
    + ' second begin',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const release = defer();
            const entered = defer();
            let appended = false;
            let secondRan = false;
            const id = generateIdentifier();
            const row = await pair(id, 'held', STAMP);
            let holding = settle(Promise.resolve());
            try {
                holding = settle(backend.transaction(
                    'readwrite',
                    async (tx) => {
                        entered.resolve();
                        await release.promise;
                        await tx.append(row);
                        appended = true;
                    },
                ));
                await entered.promise;
                await assertRejects(
                    () => backend.transaction(
                        'readwrite',
                        async () => {
                            secondRan = true;
                        },
                    ),
                    SqliteDriverError,
                );
                assertEquals(secondRan, false);
                release.resolve();
                const done = await holding;
                if (!done.ok) throw done.error;
                assertEquals(appended, true);
                const stored = await backend.read((tx) =>
                    tx.getById(id),
                );
                assertEquals(stored?.id, id);
            } finally {
                release.resolve();
                await holding;
            }
        }, { writerBusyTimeoutMs: 50 });
    },
);

Deno.test(
    'ORDER BY id matches compareIdentifiers',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const chars = ['-', 'A', '_', '0', 'a'];
            const ids = chars.map(identifierForPrefix);
            for (let i = 0; i < ids.length; i++) {
                const id = ids[i];
                if (id === undefined) {
                    throw new Error('missing id');
                }
                const row = await pair(
                    id, 'n' + String(i), STAMP,
                );
                await backend.transaction(
                    'readwrite',
                    (tx) => tx.append(row),
                );
            }
            const read = await backend.read((tx) =>
                tx.getCollectionPairs(PATH),
            );
            const got = read.map((row) => row.id);
            const expected = [...ids].sort(
                compareIdentifiers,
            );
            const ascii = [...ids].sort((left, right) =>
                left < right ? -1 : left > right ? 1 : 0,
            );
            assertNotEquals(expected, ascii);
            assertEquals(got, expected);
        });
    },
);

Deno.test(
    'a head at 2999 stamps one microsecond later',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const clock = '/clock/';
            const headAt = '2999-01-01T00:00:00.000000Z';
            const head = await pair(
                generateIdentifier(),
                'hand',
                headAt,
                NIL_IDENTIFIER,
                clock,
            );
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(head),
            );
            const answer = await backend.executeLedger(
                'blind',
                [bind(
                    generateIdentifier(), 'hand', clock,
                )],
                '1999-01-01T00:00:00.000000Z',
                undefined,
            );
            assertEquals(answer.length, 1);
            assertEquals(
                answer[0]?.stamp,
                '2999-01-01T00:00:00.000001Z',
            );
        });
    },
);

Deno.test(
    'a seed that throws leaves no schema',
    async () => {
        await withBackend(async (backend) => {
            await assertRejects(
                () => backend.seedTransaction(async () => {
                    throw new Error('boom');
                }),
                Error,
                'boom',
            );
            assertEquals(await backend.hasSchema(), false);
            await assertRejects(
                () => backend.read((tx) => tx.getAll()),
                MissingTableError,
                'fa_message_pairs',
            );
        });
    },
);

Deno.test(
    'a seed that commits marks the schema',
    async () => {
        await withBackend(async (backend) => {
            const value = await backend.seedTransaction(
                async () => 'seeded',
            );
            assertEquals(value, 'seeded');
            assertEquals(await backend.hasSchema(), true);
        });
    },
);

Deno.test(
    'a succession failure inside a transaction'
    + ' can still append another id',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const kept = generateIdentifier();
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    await assertRejects(
                        () => backend.executeLedger(
                            'blind',
                            [
                                bind(
                                    generateIdentifier(),
                                    'doc',
                                ),
                                bind(
                                    generateIdentifier(),
                                    'doc',
                                ),
                            ],
                            undefined,
                            tx,
                        ),
                        SuccessionConflict,
                    );
                    const row = await pair(
                        kept, 'other', STAMP,
                    );
                    assertEquals(
                        await tx.append(row), true,
                    );
                },
            );
            const stored = await backend.read((tx) =>
                tx.getById(kept),
            );
            assertEquals(stored?.id, kept);
        });
    },
);

Deno.test(
    'getAll orders by response_at then id,'
    + ' not insertion',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const late = generateIdentifier();
            const early = generateIdentifier();
            const mid = generateIdentifier();
            const rows = [
                await pair(
                    late, 'late',
                    '2024-03-01T00:00:00.000000Z',
                ),
                await pair(
                    early, 'early',
                    '2024-01-01T00:00:00.000000Z',
                ),
                await pair(
                    mid, 'mid',
                    '2024-02-01T00:00:00.000000Z',
                ),
            ];
            for (const row of rows) {
                await backend.transaction(
                    'readwrite',
                    (tx) => tx.append(row),
                );
            }
            const read = await backend.read((tx) =>
                tx.getAll(),
            );
            const ours = read
                .filter((row) => row.path === PATH)
                .map((row) => row.id);
            assertEquals(ours, [early, mid, late]);
            assertNotEquals(ours, [late, early, mid]);
        });
    },
);

Deno.test(
    'an empty head batch is [] with no schema',
    async () => {
        await withBackend(async (backend) => {
            assertEquals(await backend.hasSchema(), false);
            assertEquals(
                await backend.read((tx) =>
                    tx.getCollectionHeadPairsBatch([]),
                ),
                [],
            );
        });
    },
);

Deno.test(
    'mutating a fetched row does not change'
    + ' the next read',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            const row = await pair(id, 'kept', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(row),
            );
            const fetched = await backend.read((tx) =>
                tx.getAll<MessagePairEntity>(),
            );
            const mine = fetched.find((item) =>
                item.id === id,
            );
            if (mine === undefined) {
                throw new Error('missing row');
            }
            mine.path = '/mutated/';
            mine.request_salt = 'ff';
            const again = await backend.read((tx) =>
                tx.getById<MessagePairEntity>(id),
            );
            assertEquals(again?.path, row.path);
            assertEquals(again?.request, row.request);
            assertEquals(
                again?.request_salt, row.request_salt,
            );
            assertEquals(again?.response, row.response);
        });
    },
);

Deno.test(
    'read and write handles omit notify',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            await backend.read((tx) => {
                assertEquals(tx.notify, undefined);
                return Promise.resolve();
            });
            await backend.transaction(
                'readwrite',
                (tx) => {
                    assertEquals(tx.notify, undefined);
                    return Promise.resolve();
                },
            );
            await backend.transaction(
                'readonly',
                (tx) => {
                    assertEquals(tx.notify, undefined);
                    return Promise.resolve();
                },
            );
        });
    },
);

Deno.test(
    'postSchemaCreation twice keeps an appended row',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            const row = await pair(id, 'kept', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(row),
            );
            await backend.postSchemaCreation();
            assertEquals(await backend.hasSchema(), true);
            const stored = await backend.read((tx) =>
                tx.getById<MessagePairEntity>(id),
            );
            assertEquals(stored?.name, 'kept');
            assertEquals(stored?.response_at, STAMP);
        });
    },
);

Deno.test(
    'checkout waits, then times out, when every'
    + ' writer is held',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const entered = defer();
            const release = defer();
            let first = settle(Promise.resolve());
            let second = settle(Promise.resolve());
            try {
                first = settle(backend.transaction(
                    'readwrite',
                    async () => {
                        entered.resolve();
                        await release.promise;
                    },
                ));
                await entered.promise;
                second = settle(backend.transaction(
                    'readwrite',
                    async () => {
                        await release.promise;
                    },
                ));
                await yieldTurns();
                const error = await assertRejects(() =>
                    backend.transaction(
                        'readwrite',
                        async () => undefined,
                    ),
                );
                assertEquals(
                    error instanceof Error
                        ? error.message
                        : '',
                    'sqlite writer acquire timed out',
                );
                release.resolve();
                const firstDone = await first;
                const secondDone = await second;
                if (!firstDone.ok) throw firstDone.error;
                if (!secondDone.ok) throw secondDone.error;
            } finally {
                release.resolve();
                await first;
                await second;
            }
        }, {
            writerCount: 2,
            acquireTimeoutMs: 80,
            writerBusyTimeoutMs: 2000,
        });
    },
);

Deno.test(
    'refuseNextSuccessions throws and does not'
    + ' write',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            backend.refuseNextSuccessions(1);
            await assertRejects(
                () => backend.executeLedger(
                    'blind',
                    [bind(id, 'nope')],
                    undefined,
                    undefined,
                ),
                SuccessionConflict,
            );
            assertEquals(
                await backend.read((tx) => tx.getById(id)),
                null,
            );
            const later = generateIdentifier();
            const answer = await backend.executeLedger(
                'blind',
                [bind(later, 'later')],
                undefined,
                undefined,
            );
            assertEquals(answer.length, 1);
            assertEquals(
                (await backend.read((tx) =>
                    tx.getById(later),
                ))?.id,
                later,
            );
        });
    },
);

Deno.test(
    'a second append of the same id returns false',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const row = await pair(
                generateIdentifier(), 'once', STAMP,
            );
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    assertEquals(
                        await tx.append(row), true,
                    );
                    assertEquals(
                        await tx.append(row), false,
                    );
                },
            );
            const rows = await backend.read((tx) =>
                tx.getDocumentHistory(PATH, 'once'),
            );
            assertEquals(rows.length, 1);
        });
    },
);

Deno.test(
    'append maps a second succession to unique'
    + ' constraint',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const first = await pair(
                generateIdentifier(), 'same', STAMP,
            );
            const second = await pair(
                generateIdentifier(), 'same', STAMP,
            );
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    assertEquals(
                        await tx.append(first), true,
                    );
                    const error = await assertRejects(
                        () => tx.append(second),
                    );
                    assertInstanceOf(error, ApiError);
                    assertStrictEquals(
                        error.message, 'unique constraint',
                    );
                    assertEquals(
                        error instanceof SuccessionConflict,
                        false,
                    );
                },
            );
        });
    },
);

Deno.test(
    'a readonly transaction refuses append and'
    + ' holdOrganization',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const row = await pair(
                generateIdentifier(), 'ro', STAMP,
            );
            await assertRejects(
                () => backend.transaction(
                    'readonly',
                    (tx) => tx.append(row),
                ),
                Error,
                'Cannot write in a readonly'
                + ' transaction.',
            );
            await assertRejects(
                () => backend.transaction(
                    'readonly',
                    (tx) => tx.holdOrganization(
                        generateIdentifier(),
                    ),
                ),
                Error,
                'Cannot write in a readonly'
                + ' transaction.',
            );
        });
    },
);

Deno.test(
    'holdOrganization requires the genesis PUT',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const organizationId = generateIdentifier();
            await assertRejects(
                () => backend.transaction(
                    'readwrite',
                    (tx) => tx.holdOrganization(
                        organizationId,
                    ),
                ),
                Error,
                'no document for organization '
                + organizationId,
            );
            const genesis = await pair(
                generateIdentifier(),
                organizationId,
                STAMP,
                NIL_IDENTIFIER,
                ORGANIZATIONS_PATH,
            );
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    assertEquals(
                        await tx.append(genesis), true,
                    );
                    await tx.holdOrganization(
                        organizationId,
                    );
                },
            );
        });
    },
);

Deno.test(
    'containing reads refuse any other path',
    async () => {
        await withBackend(async (backend) => {
            await assertRejects(
                () => backend.read((tx) =>
                    tx.getCollectionHeadPairsContaining(
                        '/ideas/',
                        { a: 'b' },
                    ),
                ),
                Error,
                'no body index at /ideas/',
            );
        });
    },
);

Deno.test(
    'a DELETE head is absent from the collection',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const put = await pair(
                generateIdentifier(), 'gone',
                '2024-01-01T00:00:00.000000Z',
            );
            const removed = await pair(
                generateIdentifier(), 'gone',
                '2024-02-01T00:00:00.000000Z',
                put.id,
            );
            removed.method = 'DELETE';
            const kept = await pair(
                generateIdentifier(), 'stay',
                '2024-03-01T00:00:00.000000Z',
            );
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    assertEquals(await tx.append(put), true);
                    assertEquals(
                        await tx.append(removed), true,
                    );
                    assertEquals(
                        await tx.append(kept), true,
                    );
                },
            );
            const heads = await backend.read((tx) =>
                tx.getCollectionHeadPairs<
                    MessagePairEntity
                >(PATH),
            );
            const names = heads.map((row) => row.name);
            assertEquals(names.includes('gone'), false);
            assertEquals(names.includes('stay'), true);
        });
    },
);

Deno.test(
    'ensureTable plants the root and not the marker',
    async () => {
        await withBackend(async (backend) => {
            await backend.ensureTable();
            assertEquals(
                await backend.hasSchema(), false,
            );
            const history = await backend.read((tx) =>
                tx.getDocumentHistory(
                    '/migrations/', '0000-root',
                ),
            );
            assertEquals(history.length, 1);
            await backend.postSchemaCreation();
            assertEquals(await backend.hasSchema(), true);
            const again = await backend.read((tx) =>
                tx.getDocumentHistory(
                    '/migrations/', '0000-root',
                ),
            );
            assertEquals(again.length, 1);
        });
    },
);

Deno.test(
    'deleteSchema drops the tables and keeps'
    + ' the file',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const id = generateIdentifier();
            const row = await pair(id, 'temp', STAMP);
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(row),
            );
            await backend.deleteSchema();
            assertEquals(
                await backend.hasSchema(), false,
            );
            await assertRejects(
                () => backend.read((tx) => tx.getAll()),
                MissingTableError,
                'fa_message_pairs',
            );
            await backend.postSchemaCreation();
            assertEquals(await backend.hasSchema(), true);
            assertEquals(
                await backend.read((tx) => tx.getById(id)),
                null,
            );
        });
    },
);

Deno.test(
    'a roster write without genesis writes nothing',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const organizationId = generateIdentifier();
            const identityId = generateIdentifier();
            const id = generateIdentifier();
            const name = organizationId + ':' + identityId;
            await assertRejects(
                () => backend.executeLedger(
                    'blind',
                    [bind(id, name, '/invitations/')],
                    undefined,
                    undefined,
                ),
                Error,
                'no document for organization '
                + organizationId,
            );
            assertEquals(
                await backend.read((tx) => tx.getById(id)),
                null,
            );
        });
    },
);

Deno.test(
    'an organization document is its own genesis',
    async () => {
        await withBackend(async (backend) => {
            await backend.postSchemaCreation();
            const organizationId = generateIdentifier();
            const answer = await backend.executeLedger(
                'blind',
                [bind(
                    generateIdentifier(),
                    organizationId,
                    ORGANIZATIONS_PATH,
                )],
                undefined,
                undefined,
            );
            assertEquals(answer.length, 1);
            assertEquals(answer[0]?.outcome, 'land');
        });
    },
);
```

- [ ] **Step 2: Run the test to verify it fails**

From the worktree:

```bash
cd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
export DENO_DIR="$TMPDIR/deno-dir"
export JWT_HMAC_SIGNING_KEY="${JWT_HMAC_SIGNING_KEY:-test-hmac-signing-key}"
export TZ=UTC
ALLOW_RUN="deno,./bin/serve,./deploy,sh,./test"
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-wipe"
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-seed"
ALLOW_RUN="$ALLOW_RUN,./bin/measure"
deno test --frozen --no-check \
  --sanitize-ops --sanitize-resources \
  --allow-env --allow-read --allow-write \
  --allow-net \
  --allow-run="$ALLOW_RUN" \
  --preload ./tests/hmac-test-key.ts \
  --preload ./tests/local-storage-stub.ts \
  --preload ./tests/session-storage-stub.ts \
  --preload ./tests/worker-name-prefix.ts \
  --parallel \
  tests/backend-sqlite.test.ts
```

Expected: FAIL, exit non-zero. The failure names
`api/backend-sqlite.ts` (module not found).
Task 4's modules are already on disk. Leave the
sanitizer flags in place.

- [ ] **Step 3: Write the implementation**

Create `api/backend-sqlite.ts`:

```ts
// SQLite StorageBackend. Each connection is a worker.
// The pool waits on a timer; busy_timeout stays on the
// worker. A statement does not yield.

import {
    MissingTableError,
    type CollectionHeadRead,
    type StorageBackend,
    type Tx,
    type TxMode,
} from './db.ts';
import {
    SQLITE_READER_BUSY_TIMEOUT_MS,
    SQLITE_READER_COUNT,
    SQLITE_WRITER_BUSY_TIMEOUT_MS,
    SQLITE_WRITER_COUNT,
    SQLITE_ACQUIRE_TIMEOUT_MS,
    SqliteConnection,
    SqliteDriverError,
    type SqliteBind,
    type SqliteRow,
} from './sqlite-protocol.ts';
import {
    SQLITE_DROP_SCHEMA,
    SQLITE_SCHEMA,
} from './schema-sqlite.ts';
import {
    SQLITE_LEADING_PARAMETERS,
    SQLITE_PARAMETERS_PER_ROW,
    sqliteStatementText,
} from './ledger-statement-sqlite.ts';
import { serializeRecord } from './storage-serialize.ts';
import { mapPostgresError } from './errors-postgres.ts';
import { Octets } from '../shared/http-message/octets.ts';
import { ApiError } from '../shared/http-errors.ts';
import {
    decodeIdentifier,
    encodeIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import {
    noOrganizationDocument,
    ORGANIZATIONS_PATH,
    ownOrganizationDocumentsOf,
    rosterOrganizationsOf,
} from './organization-hold.ts';
import {
    isInserted,
    type Attempt,
    type Outcome,
    type StatementAnswer,
    type StatementBind,
} from '../shared/ledger-statement.ts';
import { mintRootBind } from './ledger-root.ts';
import {
    mapStatementError,
    SUCCESSION_CONSTRAINT,
    SuccessionConflict,
} from './ledger-statement.ts';

export type SqliteBackendOptions = {
    writerCount?: number;
    readerCount?: number;
    writerBusyTimeoutMs?: number;
    readerBusyTimeoutMs?: number;
    acquireTimeoutMs?: number;
};

const TABLE = 'fa_message_pairs';
const PAIRS_PKEY = 'fa_message_pairs_pkey';
const INVITATIONS = '/invitations/';
const ROOT_PATH = '/migrations/';
const ROOT_NAME = '0000-root';
const UNIQUE_ERRCODE = 2067;
const PRIMARY_KEY_ERRCODE = 1555;
const CHECK_ERRCODE = 275;

const PAIR_FIELDS = [
    'id',
    'operation_id',
    'path',
    'name',
    'supersedes',
    'requester_identity_id',
    'method',
    'response_at',
    'request',
    'request_salt',
    'request_hash',
    'request_secrets',
    'request_secrets_hash',
    'response',
    'response_salt',
    'response_hash',
    'response_secrets',
    'response_secrets_hash',
    'pair_hash',
] as const;

type BoundQuery = {
    readonly text: string;
    readonly parameters: readonly SqliteBind[];
};

type Waiter = {
    readonly resolve: (connection: SqliteConnection) => void;
    readonly reject: (error: Error) => void;
    readonly timer: number;
};

type OpenTx = {
    readonly connection: SqliteConnection;
    readonly mode: TxMode;
};

const WRITERS = new WeakMap<Tx, OpenTx>();

const ORGANIZATION_ROW_SQL =
    'SELECT id FROM fa_message_pairs\n'
    + 'WHERE path = ?\n'
    + '  AND name = ?\n'
    + '  AND supersedes = ?\n'
    + "  AND method = 'PUT'\n"
    + 'LIMIT 1';

export class SqliteBackend
    implements StorageBackend, Disposable
{
    readonly #file: string;
    readonly #writers: SeatPool;
    readonly #readerCount: number;
    readonly #readerBusyTimeoutMs: number;
    readonly #acquireTimeoutMs: number;
    readonly #ready: Promise<void>;
    // close awaits the worker replies. The
    // isolate yields, so each reply can arrive.
    #finished: Promise<void> | undefined;
    #readers: SeatPool | undefined;
    #refusals = 0;
    #savepoints = 0;
    #closed = false;

    constructor(options?: SqliteBackendOptions) {
        const writerCount = options?.writerCount
            ?? SQLITE_WRITER_COUNT;
        const readerCount = options?.readerCount
            ?? SQLITE_READER_COUNT;
        const writerBusy = options?.writerBusyTimeoutMs
            ?? SQLITE_WRITER_BUSY_TIMEOUT_MS;
        const readerBusy = options?.readerBusyTimeoutMs
            ?? SQLITE_READER_BUSY_TIMEOUT_MS;
        const acquire = options?.acquireTimeoutMs
            ?? SQLITE_ACQUIRE_TIMEOUT_MS;
        this.#file = Deno.makeTempFileSync({
            prefix: 'fa-sqlite-',
            suffix: '.db',
        });
        this.#readerCount = readerCount;
        this.#readerBusyTimeoutMs = readerBusy;
        this.#acquireTimeoutMs = acquire;
        this.#writers = new SeatPool(
            'writer',
            writerCount,
            this.#file,
            writerBusy,
            acquire,
        );
        this.#ready = this.#open();
    }

    // The next `count` statement executions throw
    // before any SQL, and write nothing.
    refuseNextSuccessions(count: number): void {
        this.#refusals = count;
    }

    async read<R>(
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R> {
        await this.#ready;
        const readers = this.#readerPool();
        const reader = await readers.checkout();
        try {
            return await fn(this.#handle(
                reader, 'readonly',
            ));
        } catch (error) {
            throw mapAccess(error);
        } finally {
            readers.release(reader);
        }
    }

    async transaction<R>(
        mode: TxMode,
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R> {
        await this.#ready;
        const writer = await this.#writers.checkout();
        try {
            await writer.begin(mode === 'readwrite');
            try {
                const result = await fn(this.#handle(
                    writer, mode,
                ));
                await writer.commit();
                return result;
            } catch (error) {
                await rollback(writer, error);
                throw mapAccess(error);
            }
        } finally {
            this.#writers.release(writer);
        }
    }

    async seedTransaction<R>(
        fn: (tx: Tx) => Promise<R>,
    ): Promise<R> {
        await this.#ready;
        const writer = await this.#writers.checkout();
        try {
            await writer.begin(true);
            try {
                await writer.exec(SQLITE_SCHEMA, []);
                const result = await fn(this.#handle(
                    writer, 'readwrite',
                ));
                await writer.exec(
                    'INSERT INTO schema_marker ("only")\n'
                    + 'VALUES (1)',
                    [],
                );
                await writer.commit();
                return result;
            } catch (error) {
                await rollback(writer, error);
                throw mapAccess(error);
            }
        } finally {
            this.#writers.release(writer);
        }
    }

    async ensureTable(): Promise<void> {
        await this.#ready;
        const writer = await this.#writers.checkout();
        try {
            await writer.exec(SQLITE_SCHEMA, []);
        } finally {
            this.#writers.release(writer);
        }
        const present = await this.read((tx) =>
            tx.getDocumentHistory(ROOT_PATH, ROOT_NAME),
        );
        if (present.length > 0) return;
        await this.executeLedger(
            'blind',
            [mintRootBind()],
            undefined,
            undefined,
        );
    }

    async executeLedger(
        attempt: Attempt,
        rows: readonly StatementBind[],
        _now: string | undefined,
        tx: Tx | undefined,
    ): Promise<StatementAnswer[]> {
        await this.#ready;
        if (this.#refusals > 0) {
            this.#refusals -= 1;
            throw new SuccessionConflict();
        }
        if (tx === undefined) {
            return this.#ledgerAlone(attempt, rows);
        }
        const writer = writerOf(tx);
        await gate(writer, rows);
        return this.#ledgerNested(writer, attempt, rows);
    }

    async hasSchema(): Promise<boolean> {
        await this.#ready;
        const readers = this.#readerPool();
        const reader = await readers.checkout();
        try {
            const rows = await reader.query(
                'SELECT "only" AS marker\n'
                + 'FROM schema_marker\n'
                + 'WHERE "only" = 1\n'
                + 'LIMIT 1',
                [],
            );
            return rows.length > 0;
        } catch (error) {
            if (isNoSuchTable(error)) return false;
            throw error;
        } finally {
            readers.release(reader);
        }
    }

    async postSchemaCreation(): Promise<void> {
        await this.ensureTable();
        const writer = await this.#writers.checkout();
        try {
            await writer.exec(
                'INSERT INTO schema_marker ("only")\n'
                + 'VALUES (1)\n'
                + 'ON CONFLICT DO NOTHING',
                [],
            );
        } finally {
            this.#writers.release(writer);
        }
    }

    async deleteSchema(): Promise<void> {
        await this.#ready;
        const writer = await this.#writers.checkout();
        try {
            await writer.exec(SQLITE_DROP_SCHEMA, []);
        } finally {
            this.#writers.release(writer);
        }
    }

    // The one-key invitation plan, from the same text
    // the containing read runs.
    async explainContaining(
        path: string,
        contains: Readonly<Record<string, string>>,
    ): Promise<string> {
        await this.#ready;
        const query = containingHeads(path, contains);
        const readers = this.#readerPool();
        const reader = await readers.checkout();
        try {
            const rows = await reader.query(
                'EXPLAIN QUERY PLAN\n' + query.text,
                query.parameters,
            );
            return planText(rows);
        } finally {
            readers.release(reader);
        }
    }

    get path(): string {
        return this.#file;
    }

    async close(): Promise<void> {
        if (this.#finished === undefined) {
            this.#closed = true;
            this.#finished = this.#stop();
        }
        await this.#finished;
    }

    [Symbol.dispose](): void {
        void this.close();
    }

    async #open(): Promise<void> {
        await this.#writers.open();
        if (this.#closed) return;
        const readers = new SeatPool(
            'reader',
            this.#readerCount,
            this.#file,
            this.#readerBusyTimeoutMs,
            this.#acquireTimeoutMs,
        );
        this.#readers = readers;
        await readers.open();
    }

    async #stop(): Promise<void> {
        let openError: unknown;
        try {
            await this.#ready;
        } catch (caught) {
            openError = caught;
        }
        await this.#writers.close();
        await this.#readers?.close();
        await removeFile(this.#file);
        await removeFile(this.#file + '-wal');
        await removeFile(this.#file + '-shm');
        if (openError !== undefined) {
            throw openError;
        }
    }

    #readerPool(): SeatPool {
        const readers = this.#readers;
        if (readers === undefined) {
            throw new Error('sqlite readers are not open');
        }
        return readers;
    }

    #handle(connection: SqliteConnection, mode: TxMode): Tx {
        const tx = handle(connection, mode);
        WRITERS.set(tx, { connection, mode });
        return tx;
    }

    async #ledgerAlone(
        attempt: Attempt,
        rows: readonly StatementBind[],
    ): Promise<StatementAnswer[]> {
        const writer = await this.#writers.checkout();
        try {
            await writer.begin(true);
            try {
                await gate(writer, rows);
                const answers = await statementOn(
                    writer, attempt, rows,
                );
                await writer.commit();
                return answers;
            } catch (error) {
                await rollback(writer, error);
                throw mapLedger(error);
            }
        } finally {
            this.#writers.release(writer);
        }
    }

    // A failed statement must not abort the caller's
    // transaction. SQLite keeps it open; the savepoint
    // drops the statement's rows.
    async #ledgerNested(
        writer: SqliteConnection,
        attempt: Attempt,
        rows: readonly StatementBind[],
    ): Promise<StatementAnswer[]> {
        this.#savepoints += 1;
        const name = 'fa_sp_' + String(this.#savepoints);
        await writer.savepoint(name);
        try {
            const answers = await statementOn(
                writer, attempt, rows,
            );
            await writer.release(name);
            return answers;
        } catch (error) {
            await undoSavepoint(writer, name, error);
            throw mapLedger(error);
        }
    }
}

class SeatPool {
    readonly #role: 'writer' | 'reader';
    readonly #count: number;
    readonly #file: string;
    readonly #busyTimeoutMs: number;
    readonly #free: SqliteConnection[] = [];
    readonly #all: SqliteConnection[] = [];
    readonly #waiters: Waiter[] = [];
    readonly #acquireTimeoutMs: number;
    #closed = false;

    constructor(
        role: 'writer' | 'reader',
        count: number,
        file: string,
        busyTimeoutMs: number,
        acquireTimeoutMs: number,
    ) {
        this.#role = role;
        this.#count = count;
        this.#file = file;
        this.#busyTimeoutMs = busyTimeoutMs;
        this.#acquireTimeoutMs = acquireTimeoutMs;
    }

    // One open at a time. The backend opens every
    // writer before it constructs a reader.
    async open(): Promise<void> {
        for (let i = 0; i < this.#count; i++) {
            if (this.#closed) return;
            const connection = await SqliteConnection.open(
                this.#file,
                this.#role,
                this.#busyTimeoutMs,
            );
            if (this.#closed) {
                await connection.close();
                return;
            }
            this.#all.push(connection);
            this.#free.push(connection);
        }
    }

    checkout(): Promise<SqliteConnection> {
        if (this.#closed) {
            return Promise.reject(closedError());
        }
        const ready = this.#free.pop();
        if (ready !== undefined) {
            return Promise.resolve(ready);
        }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                const index = this.#waiters.findIndex(
                    (waiter) => waiter.timer === timer,
                );
                if (index >= 0) {
                    this.#waiters.splice(index, 1);
                }
                reject(new Error(this.#timeoutMessage()));
            }, this.#acquireTimeoutMs);
            this.#waiters.push({ resolve, reject, timer });
        });
    }

    release(connection: SqliteConnection): void {
        if (this.#closed) return;
        const waiter = this.#waiters.shift();
        if (waiter !== undefined) {
            clearTimeout(waiter.timer);
            waiter.resolve(connection);
            return;
        }
        this.#free.push(connection);
    }

    async close(): Promise<void> {
        if (this.#closed) return;
        this.#closed = true;
        for (const waiter of this.#waiters) {
            clearTimeout(waiter.timer);
            waiter.reject(closedError());
        }
        this.#waiters.length = 0;
        const connections = this.#all.splice(0);
        this.#free.length = 0;
        for (const connection of connections) {
            await connection.close();
        }
    }

    #timeoutMessage(): string {
        return this.#role === 'writer'
            ? 'sqlite writer acquire timed out'
            : 'sqlite reader acquire timed out';
    }
}

function closedError(): Error {
    return new Error('sqlite backend closed');
}

function writerOf(tx: Tx): SqliteConnection {
    const open = WRITERS.get(tx);
    if (open === undefined) {
        throw new Error('ledger client missing');
    }
    return open.connection;
}

function handle(
    connection: SqliteConnection,
    mode: TxMode,
): Tx {
    const assertWritable = (): void => {
        if (mode === 'readonly') {
            throw new Error(
                'Cannot write in a readonly transaction.',
            );
        }
    };
    return {
        async getById<T extends { id: string }>(
            id: string,
        ): Promise<T | null> {
            const rows = await connection.query(
                selectPairs('id = ?', ''),
                [blobOfIdentifier(id)],
            );
            const row = rows[0];
            return row === undefined
                ? null
                : entityOf<T>(row);
        },
        async getAll<T extends { id: string }>(): Promise<T[]> {
            const rows = await connection.query(
                selectPairs('', pairOrder()),
                [],
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getCollectionPairs<T extends { id: string }>(
            path: string,
        ): Promise<T[]> {
            const rows = await connection.query(
                selectPairs('path = ?', pairOrder()),
                [path],
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getDocumentHistory<T extends { id: string }>(
            path: string,
            name: string,
        ): Promise<T[]> {
            const rows = await connection.query(
                selectPairs(
                    'path = ?\n  AND name = ?',
                    pairOrder(),
                ),
                [path, name],
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getHeadPair<T extends { id: string }>(
            path: string,
            name: string,
        ): Promise<T | null> {
            const rows = await connection.query(
                selectPairs(
                    'path = ?\n'
                    + '  AND name = ?\n'
                    + "  AND method IN ('PUT', 'DELETE')",
                    headOrder() + '\nLIMIT 1',
                ),
                [path, name],
            );
            const row = rows[0];
            return row === undefined
                ? null
                : entityOf<T>(row);
        },
        async getCollectionHeadPairs<
            T extends { id: string },
        >(path: string): Promise<T[]> {
            const query = liveHeads(path, '', []);
            const rows = await connection.query(
                query.text, query.parameters,
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getCollectionHeadPairsContaining<
            T extends { id: string },
        >(
            path: string,
            contains: Readonly<Record<string, string>>,
        ): Promise<T[]> {
            const query = containingHeads(path, contains);
            const rows = await connection.query(
                query.text, query.parameters,
            );
            return rows.map((row) => entityOf<T>(row));
        },
        async getCollectionHeadPairsBatch<
            T extends { id: string },
        >(
            reads: readonly CollectionHeadRead[],
        ): Promise<T[][]> {
            if (reads.length === 0) return [];
            const query = batchQuery(reads);
            const rows = await connection.query(
                query.text, query.parameters,
            );
            return batchAnswers<T>(reads.length, rows);
        },
        async append<T extends { id: string }>(
            row: T,
        ): Promise<boolean> {
            assertWritable();
            const written = serializeRecord(
                row as Record<string, unknown>,
                TABLE,
            );
            try {
                return await insertPair(connection, written);
            } catch (error) {
                throw mapPostgresError(presentSqlite(error));
            }
        },
        async getHead(
            path: string,
            name: string,
        ): Promise<{
            readonly id: string;
            readonly method: string;
        } | null> {
            const rows = await connection.query(
                'SELECT id, method\n'
                + 'FROM fa_message_pairs\n'
                + 'WHERE path = ?\n'
                + '  AND name = ?\n'
                + "  AND method IN ('PUT', 'DELETE')\n"
                + 'ORDER BY response_at DESC, id DESC\n'
                + 'LIMIT 1',
                [path, name],
            );
            const row = rows[0];
            if (row === undefined) return null;
            return {
                id: identifierOf(row['id']),
                method: textOf(row['method'], 'method'),
            };
        },
        async holdOrganization(
            organizationId: string,
        ): Promise<void> {
            assertWritable();
            const found = await organizationRow(
                connection, organizationId,
            );
            if (!found) {
                throw noOrganizationDocument(organizationId);
            }
        },
    };
}

function columnList(alias?: string): string {
    return PAIR_FIELDS.map((field) =>
        alias === undefined ? field : alias + '.' + field,
    ).join(', ');
}

function selectPairs(where: string, order: string): string {
    const filter = where === ''
        ? ''
        : 'WHERE ' + where + '\n';
    const tail = order === '' ? '' : order + '\n';
    return 'SELECT ' + columnList() + '\n'
        + 'FROM fa_message_pairs\n'
        + filter
        + tail;
}

function pairOrder(): string {
    return 'ORDER BY fa_message_pairs.response_at,'
        + ' fa_message_pairs.id';
}

function headOrder(): string {
    return 'ORDER BY fa_message_pairs.response_at DESC,'
        + ' fa_message_pairs.id DESC';
}

function liveHeads(
    path: string,
    nameIn: string,
    nameParameters: readonly SqliteBind[],
): BoundQuery {
    const text = 'SELECT ' + columnList('heads') + '\n'
        + 'FROM (\n'
        + '    SELECT ranked.*,\n'
        + '        row_number() OVER (\n'
        + '            PARTITION BY name\n'
        + '            ORDER BY response_at DESC, id DESC\n'
        + '        ) AS rn\n'
        + '    FROM (\n'
        + '        SELECT ' + columnList() + '\n'
        + '        FROM fa_message_pairs\n'
        + '        WHERE path = ?\n'
        + "          AND method IN ('PUT', 'DELETE')\n"
        + nameIn
        + '    ) ranked\n'
        + ') heads\n'
        + 'WHERE heads.rn = 1\n'
        + "  AND heads.method = 'PUT'\n"
        + 'ORDER BY heads.response_at, heads.id';
    return {
        text,
        parameters: [path, ...nameParameters],
    };
}

function containingHeads(
    path: string,
    contains: Readonly<Record<string, string>>,
): BoundQuery {
    if (path !== INVITATIONS) {
        throw new Error('no body index at ' + path);
    }
    const keys = Object.entries(contains);
    if (keys.length === 0) {
        return liveHeads(
            path,
            '          AND name IN (\n'
            + '              SELECT version.name\n'
            + '              FROM fa_message_pairs version\n'
            + '              WHERE version.path = ?\n'
            + '                AND fa_message_body_json(\n'
            + '                    version.response\n'
            + '                ) IS NOT NULL\n'
            + '          )\n',
            [path],
        );
    }
    return entryHeads(path, keys);
}

// Drive from the entry primary key so the filter is a
// seek on (key, value), then the document head by id.
function entryHeads(
    path: string,
    keys: readonly (readonly [string, string])[],
): BoundQuery {
    const first = keys[0];
    if (first === undefined) {
        throw new Error('entry filter needs a key');
    }
    const parameters: SqliteBind[] = [
        first[0], first[1], path,
    ];
    let extra = '';
    for (let i = 1; i < keys.length; i++) {
        const pair = keys[i];
        if (pair === undefined) {
            throw new Error('entry filter needs a key');
        }
        extra += '      AND version.id IN (\n'
            + '          SELECT pair_id\n'
            + '          FROM fa_message_pairs_body_entry\n'
            + '          WHERE key = ? AND value = ?\n'
            + '      )\n';
        parameters.push(pair[0], pair[1]);
    }
    parameters.push(path);
    const text = 'SELECT ' + columnList('head') + '\n'
        + 'FROM (\n'
        + '    SELECT DISTINCT version.name AS name\n'
        + '    FROM fa_message_pairs_body_entry entry\n'
        + '    JOIN fa_message_pairs version\n'
        + '        ON version.id = entry.pair_id\n'
        + '    WHERE entry.key = ?\n'
        + '      AND entry.value = ?\n'
        + '      AND version.path = ?\n'
        + extra
        + ') matched\n'
        + 'JOIN fa_message_pairs head\n'
        + '    ON head.id = (\n'
        + '        SELECT later.id\n'
        + '        FROM fa_message_pairs later\n'
        + '        WHERE later.path = ?\n'
        + '          AND later.name = matched.name\n'
        + "          AND later.method IN ('PUT', 'DELETE')\n"
        + '        ORDER BY later.response_at DESC,\n'
        + '            later.id DESC\n'
        + '        LIMIT 1\n'
        + '    )\n'
        + "WHERE head.method = 'PUT'\n"
        + 'ORDER BY head.response_at, head.id';
    return { text, parameters };
}

function batchQuery(
    reads: readonly CollectionHeadRead[],
): BoundQuery {
    const parts: string[] = [];
    const parameters: SqliteBind[] = [];
    for (let entry = 0; entry < reads.length; entry++) {
        const read = reads[entry];
        if (read === undefined) {
            throw new Error('head batch lost an entry');
        }
        const branch = 'contains' in read
            ? containingHeads(read.path, read.contains)
            : liveHeads(read.path, '', []);
        parameters.push(...branch.parameters);
        parts.push(batchBranch(entry, branch.text));
    }
    return {
        text: parts.join('\nUNION ALL\n')
            + '\nORDER BY batch_entry, batch_at, id',
        parameters,
    };
}

function batchBranch(entry: number, text: string): string {
    return 'SELECT ' + String(entry) + ' AS batch_entry,\n'
        + '    inner_head.response_at AS batch_at,\n'
        + '    ' + columnList('inner_head') + '\n'
        + 'FROM (\n'
        + text
        + '\n) inner_head';
}

function batchAnswers<T extends { id: string }>(
    count: number,
    rows: readonly SqliteRow[],
): T[][] {
    const answers: T[][] = Array.from(
        { length: count }, () => [],
    );
    for (const row of rows) {
        const index = entryIndex(row['batch_entry']);
        const answer = index === undefined
            ? undefined
            : answers[index];
        if (answer === undefined) {
            throw new Error(
                'head batch row outside its entries',
            );
        }
        answer.push(entityOf<T>(row));
    }
    return answers;
}

function entryIndex(value: unknown): number | undefined {
    if (typeof value === 'number' && Number.isInteger(value)) {
        return value;
    }
    if (typeof value === 'bigint') return Number(value);
    return undefined;
}

function planText(
    rows: readonly SqliteRow[],
): string {
    return rows.map((row) => {
        const detail = row['detail'];
        if (typeof detail === 'string') return detail;
        return Object.values(row).map((value) =>
            String(value),
        ).join(' ');
    }).join('\n');
}

async function gate(
    connection: SqliteConnection,
    rows: readonly StatementBind[],
): Promise<void> {
    const own = ownOrganizationDocumentsOf(rows);
    for (const organizationId of rosterOrganizationsOf(rows)) {
        const found = await organizationRow(
            connection, organizationId,
        );
        if (!found && !own.has(organizationId)) {
            throw noOrganizationDocument(organizationId);
        }
    }
}

async function organizationRow(
    connection: SqliteConnection,
    organizationId: string,
): Promise<boolean> {
    const rows = await connection.query(
        ORGANIZATION_ROW_SQL,
        [
            ORGANIZATIONS_PATH,
            organizationId,
            blobOfIdentifier(NIL_IDENTIFIER),
        ],
    );
    return rows.length > 0;
}

async function statementOn(
    connection: SqliteConnection,
    attempt: Attempt,
    rows: readonly StatementBind[],
): Promise<StatementAnswer[]> {
    const text = sqliteStatementText(rows.length);
    const parameters = parametersOf(attempt, rows);
    const result = await connection.query(text, parameters);
    return answersOf(rows, result);
}

function parametersOf(
    attempt: Attempt,
    rows: readonly StatementBind[],
): SqliteBind[] {
    const parameters: SqliteBind[] = [attempt];
    for (const row of rows) {
        parameters.push(
            blobOfIdentifier(row.id),
            blobOfIdentifier(row.operationId),
            row.path,
            row.name,
            row.requesterIdentityId,
            row.method,
            bytesOfBind(row.request),
            bytesOfBind(row.requestSalt),
            bytesOfBind(row.requestSecrets),
            bytesOfBind(row.responsePrefix),
            bytesOfBind(row.responseSuffix),
            bytesOfBind(row.responseSalt),
            bytesOfBind(row.responseSecrets),
            row.ifMatch === null
                ? null
                : blobOfIdentifier(row.ifMatch),
            row.notify,
        );
    }
    const width = SQLITE_LEADING_PARAMETERS
        + rows.length * SQLITE_PARAMETERS_PER_ROW;
    if (parameters.length !== width) {
        throw new Error(
            'ledger row width '
            + String(parameters.length)
            + ' is not ' + String(width),
        );
    }
    return parameters;
}

function answersOf(
    rows: readonly StatementBind[],
    result: readonly SqliteRow[],
): StatementAnswer[] {
    if (result.length !== rows.length) {
        throw new Error(
            'ledger statement returned '
            + String(result.length) + ' rows',
        );
    }
    return result.map((row, index) => {
        const source = rows[index];
        if (source === undefined) {
            throw new Error('ledger statement lost a row');
        }
        const outcome = outcomeOf(row['outcome']);
        const rawOutcome = outcomeOf(row['raw_outcome']);
        const headMethod = headMethodOf(row['head_method']);
        return {
            id: source.id,
            path: textOf(row['path'], 'path'),
            name: textOf(row['name'], 'name'),
            method: textOf(row['method'], 'method'),
            outcome,
            rawOutcome,
            stamp: textOf(row['stamp'], 'stamp'),
            response: bytesOf(row['response']),
            headId: identifierOrNull(row['head_id']),
            headResponse: row['head_response'] === null
                ? null
                : bytesOf(row['head_response']),
            headMethod,
            requesterIdentityId: textOf(
                row['requester_identity_id'],
                'requester',
            ),
            headResponseAt: textOrNull(
                row['head_response_at'],
                'head stamp',
            ),
            headRequesterIdentityId: textOrNull(
                row['head_requester_identity_id'],
                'head requester',
            ),
            inserted: isInserted(outcome, rawOutcome),
            supersedes: identifierOf(row['supersedes']),
            requestHashHex: hashText(
                row['request_hash'], 'request hash',
            ),
            requestSecretsHashHex: hashText(
                row['request_secrets_hash'],
                'request secrets hash',
            ),
            responseHashHex: hashText(
                row['response_hash'], 'response hash',
            ),
            responseSecretsHashHex: hashText(
                row['response_secrets_hash'],
                'response secrets hash',
            ),
            pairHashHex: hashText(
                row['pair_hash'], 'pair hash',
            ),
        };
    });
}

async function insertPair(
    connection: SqliteConnection,
    row: Record<string, unknown>,
): Promise<boolean> {
    const inserted = await connection.query(
        'INSERT INTO fa_message_pairs (\n'
        + '    id, operation_id, path, name, supersedes,\n'
        + '    requester_identity_id, method, response_at,\n'
        + '    request, request_salt, request_hash,\n'
        + '    request_secrets, request_secrets_hash,\n'
        + '    response, response_salt, response_hash,\n'
        + '    response_secrets, response_secrets_hash,\n'
        + '    pair_hash\n'
        + ') VALUES (\n'
        + '    ?, ?, ?, ?, ?,\n'
        + '    ?, ?, ?,\n'
        + '    ?, ?, ?,\n'
        + '    ?, ?,\n'
        + '    ?, ?, ?,\n'
        + '    ?, ?,\n'
        + '    ?\n'
        + ')\n'
        + 'ON CONFLICT (id) DO NOTHING\n'
        + 'RETURNING id',
        [
            blobOfIdentifier(textField(row, 'id')),
            blobOfIdentifier(textField(row, 'operation_id')),
            textField(row, 'path'),
            textField(row, 'name'),
            blobOfIdentifier(textField(row, 'supersedes')),
            textField(row, 'requester_identity_id'),
            textField(row, 'method'),
            textField(row, 'response_at'),
            bytesOfWire(row['request']),
            bytesOfHex(textField(row, 'request_salt')),
            bytesOfHex(textField(row, 'request_hash')),
            bytesOfWire(row['request_secrets']),
            bytesOfHex(textField(
                row, 'request_secrets_hash',
            )),
            bytesOfWire(row['response']),
            bytesOfHex(textField(row, 'response_salt')),
            bytesOfHex(textField(row, 'response_hash')),
            bytesOfWire(row['response_secrets']),
            bytesOfHex(textField(
                row, 'response_secrets_hash',
            )),
            bytesOfHex(textField(row, 'pair_hash')),
        ],
    );
    return inserted.length === 1;
}

function entityOf<T extends { id: string }>(
    row: SqliteRow,
): T {
    const entity: Record<string, string> = {
        id: identifierOf(row['id']),
        operation_id: identifierOf(row['operation_id']),
        path: textOf(row['path'], 'path'),
        name: textOf(row['name'], 'name'),
        supersedes: identifierOf(row['supersedes']),
        requester_identity_id: textOf(
            row['requester_identity_id'],
            'requester',
        ),
        method: textOf(row['method'], 'method'),
        response_at: textOf(row['response_at'], 'stamp'),
        request: latin1Of(row['request']),
        request_salt: hexOf(row['request_salt']),
        request_hash: hexOf(row['request_hash']),
        request_secrets: latin1Of(row['request_secrets']),
        request_secrets_hash: hexOf(
            row['request_secrets_hash'],
        ),
        response: latin1Of(row['response']),
        response_salt: hexOf(row['response_salt']),
        response_hash: hexOf(row['response_hash']),
        response_secrets: latin1Of(row['response_secrets']),
        response_secrets_hash: hexOf(
            row['response_secrets_hash'],
        ),
        pair_hash: hexOf(row['pair_hash']),
    };
    return entity as unknown as T;
}

async function rollback(
    connection: SqliteConnection,
    error: unknown,
): Promise<void> {
    try {
        await connection.rollback();
    } catch (rollbackError) {
        throw new Error(
            'sqlite rollback failed: '
            + errorText(rollbackError),
            { cause: error },
        );
    }
}

async function undoSavepoint(
    connection: SqliteConnection,
    name: string,
    error: unknown,
): Promise<void> {
    try {
        await connection.rollbackTo(name);
        await connection.release(name);
    } catch (rollbackError) {
        throw new Error(
            'sqlite savepoint rollback failed: '
            + errorText(rollbackError),
            { cause: error },
        );
    }
}

function mapAccess(error: unknown): unknown {
    if (error instanceof ApiError) return error;
    if (error instanceof SuccessionConflict) return error;
    if (error instanceof MissingTableError) return error;
    if (isNoSuchTable(error)) {
        return new MissingTableError(TABLE);
    }
    return mapPostgresError(presentSqlite(error));
}

function mapLedger(error: unknown): unknown {
    const presented = presentSqlite(error);
    if (codeOf(presented) === '23514') {
        return mapPostgresError(presented);
    }
    return mapStatementError(presented);
}

function presentSqlite(error: unknown): unknown {
    if (!(error instanceof SqliteDriverError)) return error;
    if (
        error.errcode === UNIQUE_ERRCODE
        || error.errcode === PRIMARY_KEY_ERRCODE
    ) {
        if (isSuccession(error.message)) {
            return constraintError(
                '23505', SUCCESSION_CONSTRAINT,
            );
        }
        if (
            error.errcode === PRIMARY_KEY_ERRCODE
            || namesPrimaryKey(error.message)
        ) {
            return constraintError('23505', PAIRS_PKEY);
        }
        throw new Error(
            'unique constraint has no name',
        );
    }
    if (error.errcode === CHECK_ERRCODE) {
        return constraintError(
            '23514', checkName(error.message),
        );
    }
    return error;
}

// A primary key may arrive as 1555, or as 2067
// whose message names id and not the succession
// columns. Either presents as the pairs key.
function namesPrimaryKey(message: string): boolean {
    return message.includes('.id')
        && !isSuccession(message);
}

function isSuccession(message: string): boolean {
    if (message.includes(SUCCESSION_CONSTRAINT)) {
        return true;
    }
    return message.includes('.path')
        && message.includes('.name')
        && message.includes('.supersedes');
}

function checkName(message: string): string {
    const marked = message.match(
        /CHECK constraint failed: "?([A-Za-z0-9_]+)"?/,
    );
    const name = marked?.[1];
    if (name === undefined) {
        throw new Error('check constraint has no name');
    }
    return name;
}

function constraintError(
    code: string,
    constraint: string,
): Error {
    const error = new Error(constraint);
    return Object.assign(error, { code, constraint });
}

function codeOf(error: unknown): string | undefined {
    if (error === null || typeof error !== 'object') {
        return undefined;
    }
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
}

function isNoSuchTable(error: unknown): boolean {
    return error instanceof SqliteDriverError
        && error.message.includes('no such table');
}

async function removeFile(path: string): Promise<void> {
    try {
        await Deno.remove(path);
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) return;
        throw error;
    }
}

function errorText(error: unknown): string {
    return error instanceof Error
        ? error.message
        : String(error);
}

function blobOfIdentifier(text: string): Uint8Array {
    return new Uint8Array(decodeIdentifier(text));
}

function bytesOfBind(bytes: Uint8Array): Uint8Array {
    if (bytes.byteLength === 0) return new Uint8Array(0);
    return new Uint8Array(bytes);
}

function bytesOfWire(message: unknown): Uint8Array {
    if (typeof message !== 'string') {
        throw new Error(
            'message must be a Latin-1 wire',
        );
    }
    if (message.length === 0) return new Uint8Array(0);
    return Octets.fromLatin1(message).asBytes();
}

function bytesOfHex(hex: string): Uint8Array {
    if (hex.length % 2 !== 0) {
        throw new Error('hex length is odd');
    }
    if (hex.length === 0) return new Uint8Array(0);
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        const pair = hex.slice(i * 2, i * 2 + 2);
        const value = Number.parseInt(pair, 16);
        if (Number.isNaN(value)) {
            throw new Error('hex is not digits');
        }
        bytes[i] = value;
    }
    return bytes;
}

function textField(
    row: { readonly [key: string]: unknown },
    name: string,
): string {
    const value = row[name];
    if (typeof value !== 'string') {
        throw new Error(
            'NOT NULL violation: "' + name + '" is'
            + ' ' + String(value) + '.',
        );
    }
    return value;
}

function textOf(value: unknown, label: string): string {
    if (typeof value !== 'string') {
        throw new Error(label + ' is not text');
    }
    return value;
}

function textOrNull(
    value: unknown,
    label: string,
): string | null {
    if (value === null) return null;
    return textOf(value, label);
}

function identifierOf(value: unknown): string {
    if (!(value instanceof Uint8Array)) {
        throw new Error('identifier is not a blob');
    }
    return encodeIdentifier(value);
}

function identifierOrNull(value: unknown): string | null {
    if (value === null) return null;
    return identifierOf(value);
}

function latin1Of(value: unknown): string {
    if (!(value instanceof Uint8Array)) {
        throw new Error('message is not BYTEA');
    }
    if (value.byteLength === 0) return '';
    return Octets.fromBytes(value).toLatin1();
}

function hexOf(value: unknown): string {
    if (!(value instanceof Uint8Array)) {
        throw new Error('message is not BYTEA');
    }
    let hex = '';
    for (const byte of value) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

function hashText(value: unknown, label: string): string {
    if (typeof value === 'string') return value;
    if (value instanceof Uint8Array) return hexOf(value);
    throw new Error(label + ' is not a hash');
}

function bytesOf(value: unknown): Uint8Array {
    if (!(value instanceof Uint8Array)) {
        throw new Error('message is not BYTEA');
    }
    if (value.byteLength === 0) return new Uint8Array(0);
    return new Uint8Array(value);
}

function outcomeOf(value: unknown): Outcome {
    if (
        value === 'land'
        || value === 'matched'
        || value === 'stale'
    ) {
        return value;
    }
    throw new Error(
        'ledger statement outcome ' + String(value),
    );
}

function headMethodOf(
    value: unknown,
): 'PUT' | 'DELETE' | null {
    if (value === null) return null;
    if (value === 'PUT' || value === 'DELETE') return value;
    throw new Error(
        'ledger statement head method ' + String(value),
    );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run the Step 2 command again.
Expected: PASS, exit 0. `close()` runs in
`finally`, so each worker ends before the
sanitizers look.

- [ ] **Step 5: Commit**

Do not push. Do not change git config.

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git add api/backend-sqlite.ts tests/backend-sqlite.test.ts
git commit -m "$(cat <<'EOF'
Seat SqliteBackend on the worker pool

Co-Authored-By: Grok 4.7 <noreply@x.ai>
EOF
)"
popd
```

---

### Task 6: Add the SQLite database adapter

**Depends on:** Task 5. **Unblocks:** Tasks 7 and 8.

**Files:**
- Create: `api/db-sqlite.ts`
- Create: `tests/db-sqlite.test.ts`
- Test: `tests/db-sqlite.test.ts`

**Consumes:** Task 5's `SqliteBackend` in
`api/backend-sqlite.ts`.

- `new SqliteBackend()` with no arguments is the
  in-process seat. Do not pass options.
- `readonly path: string` is the temp database
  path. The string stays after `close`. The
  file does not.
- `close(): Promise<void>` terminates the
  workers, then the last worker close unlinks
  `path`, `path + '-wal'`, and `path + '-shm'`.
  Await it. A second call is idempotent.

**Doctrine:** III Uniformity — the same factory
shape as `memoryDbAdapter` and
`postgresDbAdapter`. VIII Simplicity — no URL,
no options, no second wrapper.

**Abominations:** Unbidden Helper Code — do not
add a fixture, a path getter, or a row test.
Default Values — `sqliteDbAdapter` takes no
parameters. Foreign Tongues — this file does
not name `DatabaseSync`, `busy_timeout`, or a
driver URL.

Do not open Postgres. Do not import
`api/sqlite-worker.ts` or `node:sqlite`. Do not
construct `DatabaseSync`. Do not set
`busy_timeout`. Do not add a write mutex. Do
not edit `api/db-memory.ts`, `api/db-backed.ts`,
or `api/backend-sqlite.ts`. Do not retarget
other tests. Do not run `./test`,
`./test validate`, `./deploy`, `./bin/build`,
`./bin/measure`, seed, or wipe.

- [ ] **Step 1: Write the failing test**

Create `tests/db-sqlite.test.ts`. The file ends
with a newline. Four-space indent. No line over
78 characters.

```ts
import {
    assert,
    assertStrictEquals,
    assertThrows,
} from '@std/assert';
import { sqliteDbAdapter } from
    '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';

Deno.test(
    'sqliteDbAdapter schema lifecycle',
    async () => {
        const adapter = sqliteDbAdapter();
        const backend =
            adapter.backend as SqliteBackend;
        let closed = false;
        try {
            assert(
                adapter.backend instanceof
                    SqliteBackend,
            );
            assertStrictEquals(
                await adapter.hasSchema(), false,
            );
            await adapter.postSchemaCreation();
            assertStrictEquals(
                await adapter.hasSchema(), true,
            );
            await adapter.deleteSchema();
            assertStrictEquals(
                await adapter.hasSchema(), false,
            );
            const file = backend.path;
            assertStrictEquals(
                Deno.statSync(file).isFile,
                true,
            );
            await backend.close();
            closed = true;
            assertThrows(
                () => Deno.statSync(file),
                Deno.errors.NotFound,
            );
            assertThrows(
                () => Deno.statSync(file + '-wal'),
                Deno.errors.NotFound,
            );
            assertThrows(
                () => Deno.statSync(file + '-shm'),
                Deno.errors.NotFound,
            );
        } finally {
            if (!closed) await backend.close();
        }
    },
);
```

- [ ] **Step 2: Run the test and watch it fail**

`popd` runs even when the test exits non-zero.
Do not push. Do not change git config.

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
export DENO_DIR="$TMPDIR/deno-dir"
export JWT_HMAC_SIGNING_KEY="${JWT_HMAC_SIGNING_KEY:-test-hmac-signing-key}"
ALLOW_RUN=deno,./bin/serve,./deploy,sh,./test
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-wipe"
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-seed"
ALLOW_RUN="$ALLOW_RUN,./bin/measure"
status=0
TZ=UTC deno test --frozen --no-check \
    --sanitize-ops --sanitize-resources \
    --allow-env --allow-read --allow-write \
    --allow-net \
    --allow-run="$ALLOW_RUN" \
    --preload ./tests/hmac-test-key.ts \
    --preload ./tests/local-storage-stub.ts \
    --preload ./tests/session-storage-stub.ts \
    --preload ./tests/worker-name-prefix.ts \
    --parallel \
    tests/db-sqlite.test.ts \
    || status=$?
popd
printf '%s\n' "$status"
```

Expected fail: `status` is not 0. The error
says module `api/db-sqlite.ts` is not found.
Not an assertion failure.

- [ ] **Step 3: Write the adapter**

Create `api/db-sqlite.ts`. Same three no-op
hooks as `memoryDbAdapter`. The file ends with
a newline.

```ts
import { BackedDbAdapter } from './db-backed.ts';
import { SqliteBackend } from './backend-sqlite.ts';

// In-process SQLite adapter for the suite. No URL
// and no options: the backend owns its temp file.
// A construction preset over BackedDbAdapter — a
// factory, not a subclass. Latency, open, and
// notify are no-ops.
//
// The return type is the class, not
// `GuardedDbAdapter & LatencySimulation`: the class
// declares `messagePairs` concrete, so a test holding one
// keeps `getAll()` as its whole-plane oracle. Every face
// the product passes around still hides it.
export function sqliteDbAdapter(): BackedDbAdapter {
    return new BackedDbAdapter(
        new SqliteBackend(),
        async () => {},
        async () => {},
        () => {},
    );
}

export type SqliteDbAdapter =
    ReturnType<typeof sqliteDbAdapter>;
```

- [ ] **Step 4: Run the test and watch it pass**

Same command as Step 2.

Expected pass: exit 0. `printf` prints `0`.
`finally` has closed the backend if the body
did not. The database file, `-wal`, and `-shm`
are gone.

- [ ] **Step 5: Commit**

Subject is exactly `Add the SQLite database adapter`.
Trailer only. Do not push. Do not change git
config. Do not pass `--author`.

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git add api/db-sqlite.ts tests/db-sqlite.test.ts
git commit -F - <<'MSG'
Add the SQLite database adapter

Co-Authored-By: Grok 4.7 <noreply@x.ai>
MSG
git status --short
popd
```

Expected: one commit. `git status --short` does
not list `api/db-sqlite.ts` or
`tests/db-sqlite.test.ts`.

---

### Task 7: Retarget memory-only backend tests

**Depends on:** Task 6. **Unblocks:** Task 8.

**Files:**
- Modify: the test files named in the steps below
- Modify: `tests/store-acceptance.ts` (registrar and
  `ready` only; outcome assertions stay)
- Do not modify: `api/backend-memory.ts`
- Do not modify: `tests/pg-races.test.ts`,
  `tests/pg-explain.test.ts`, `tests/pg-boot.test.ts`,
  `tests/pg-message-plane.test.ts`,
  `tests/pg-ledger-store.test.ts`,
  `tests/pg-ledger-seed.test.ts`,
  `tests/pg-acceptance.test.ts`,
  `tests/pg-standalone-read.test.ts`,
  `tests/backend-postgres.test.ts`,
  `tests/advisory-lock.test.ts`,
  `tests/postgres-gun-cli.test.ts`,
  `tests/errors-postgres.test.ts`
- Do not modify: `tests/mock-seed.ts`.
  `sharedMockDb` stays on the memory adapter.
- Do not rename `tests/backend-tx-memory.test.ts`.
  Nothing imports that path.

**Interfaces:**
- Consumes: `new SqliteBackend(): SqliteBackend` with
  no arguments; `close(): Promise<void>`;
  `refuseNextSuccessions(count: number): void`;
  `sqliteDbAdapter(): BackedDbAdapter` from
  `api/db-sqlite.ts`; `ledgerFields` from
  `tests/ledger-row.ts`; `encodeIdentifier`.
- Produces: no new product export. These files no
  longer import `api/backend-memory.ts` or
  `api/db-memory.ts`.

Every listed file does construct the memory backend.
None is skipped. Keep every product outcome. Do not
add `statementExecutions`. Do not assert that two
writes overlapped. Empty wire bytes stay
`new Uint8Array(0)` at a bind; these tests bind
through `ledgerFields`, which stores `''`.

`./test` passes `--parallel`. A module-level array
of backends is shared mutable state. Do not use one.
Close in the test's own `finally`, or in the
`AsyncLocalStorage` wrapper below, which gives each
test its own list.

```ts
import { AsyncLocalStorage } from 'node:async_hooks';
import { SqliteBackend } from '../api/backend-sqlite.ts';

const opened = new AsyncLocalStorage<SqliteBackend[]>();

function track(backend: SqliteBackend): void {
    const list = opened.getStore();
    if (list === undefined) {
        throw new Error(
            'sqlite backend opened outside its test',
        );
    }
    list.push(backend);
}

function test(
    name: string,
    fn: () => void | Promise<void>,
): void {
    Deno.test(name, async () => {
        const backends: SqliteBackend[] = [];
        try {
            await opened.run(backends, fn);
        } finally {
            for (const backend of backends) {
                await backend.close();
            }
        }
    });
}
```

`Deno.test.beforeAll` and `Deno.test.afterAll` stay
on `Deno.test`. Replace only `Deno.test(` calls.
A file that uses this wrapper changes every
`Deno.test(` in that file to `test(`, including
tests that open nothing.
`adapters-invitations.test.ts` has sync
callbacks, so `fn` returns `void` or a promise.

- [ ] **Step 1: Retarget constructions and the
  assertions named below**

Import blocks are the replacement lines, not a
second copy of imports that do not change.

**`tests/ledger-store.test.ts`**

```ts
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { ledgerFields } from './ledger-row.ts';
```

Delete the `MemoryStorageBackend` import and
`openLedger`. Add:

```ts
const FAR_HEAD = '2999-01-01T00:00:00.000000Z';
const FAR_NEXT = '2999-01-01T00:00:00.000001Z';

async function withLedger(
    fn: (opened: {
        backend: SqliteBackend,
        db: BackedDbAdapter,
    }) => Promise<void>,
): Promise<void> {
    const backend = new SqliteBackend();
    const db = new BackedDbAdapter(
        backend,
        async () => {},
        async () => {},
        () => {},
    );
    try {
        await fn({ backend, db });
    } finally {
        await backend.close();
    }
}
```

Move these bodies into `withLedger` and do not
edit an assertion: `a matched body answers 200
and rings no bell`; `a matched row beside a
landing row is skipped, the rest land`;
`a received pair alone beside matched rows stores
nothing`; `stale still beats matched and land`;
`a declared genesis beside a matched row lands`;
`a skipped row rings no bell`; `a stale latch
answers 412 and drops its sibling`;
`a second declared genesis answers 412 and keeps
the head`; `a primary-key collision still throws`.
`const { db } = openLedger()` becomes the
`withLedger(async ({ db }) => { ... })` argument.
Tests that only called `classifyStatement` stay.

```ts
Deno.test(
    'runWrite stamps a successor one microsecond later',
    async () => {
        await withLedger(async ({ db }) => {
            await db.ensureTable();
            const headId = identifierAt(1);
            await db.messagePairs.append(
                headId,
                await ledgerFields({
                    id: headId,
                    path: PATH,
                    name: NAME,
                    requester_identity_id: 'fa_owner',
                    method: 'PUT',
                    response_at: FAR_HEAD,
                    request: 'req',
                    response: 'HTTP/1.1 201 \r\n\r\nold',
                    operation_id: identifierAt(2),
                }),
            );
            const answer = await runWrite(db, 'blind', [
                writeRow({
                    id: identifierAt(3),
                    operationId: identifierAt(4),
                    body: 'new',
                    ifMatch: null,
                }),
            ]);
            assertEquals(answer.outcome, 'land');
            assertEquals(
                answer.rows[0]!.stamp, FAR_NEXT,
            );
        });
    },
);
```

The head is planted by `append`. `runWrite` is
not passed `EARLY` or `HEAD_STAMP`. The injected
clock is not the mechanism. `EARLY` stays for the
`classifyStatement` tests above `withLedger`.

```ts
Deno.test(
    'a blind conflict then a match answers 200',
    async () => {
        await withLedger(async ({ backend, db }) => {
            await db.ensureTable();
            const headId = identifierAt(1);
            await runWrite(db, 'blind', [
                writeRow({
                    id: headId,
                    operationId: identifierAt(2),
                    body: 'hello',
                    ifMatch: null,
                }),
            ], HEAD_STAMP);
            backend.refuseNextSuccessions(1);
            const answer = await runWrite(db, 'blind', [
                writeRow({
                    id: identifierAt(3),
                    operationId: identifierAt(4),
                    body: 'hello',
                    ifMatch: null,
                }),
            ], LATER);
            assertStrictEquals(
                answer.response.status, 200,
            );
            assertEquals(answer.bells, []);
            assertStrictEquals(
                (await db.messagePairs.getHeadPair(
                    PATH, NAME,
                ))?.id,
                headId,
            );
        });
    },
);

Deno.test(
    'three blind conflicts answer 409 and keep the head',
    async () => {
        await withLedger(async ({ backend, db }) => {
            await db.ensureTable();
            const headId = identifierAt(1);
            await runWrite(db, 'blind', [
                writeRow({
                    id: headId,
                    operationId: identifierAt(2),
                    body: 'hello',
                    ifMatch: null,
                }),
            ], HEAD_STAMP);
            backend.refuseNextSuccessions(3);
            const answer = await runWrite(db, 'blind', [
                writeRow({
                    id: identifierAt(3),
                    operationId: identifierAt(4),
                    body: 'other',
                    ifMatch: null,
                }),
            ], LATER);
            assertStrictEquals(
                answer.response.status, 409,
            );
            assertEquals(
                await errorOf(answer.response),
                'Document remained contended at '
                    + PATH + NAME,
            );
            assertStrictEquals(
                (await db.messagePairs.getHeadPair(
                    PATH, NAME,
                ))?.id,
                headId,
            );
        });
    },
);

Deno.test(
    'an in-order conflict runs once more and lands',
    async () => {
        await withLedger(async ({ backend, db }) => {
            await db.ensureTable();
            const headId = identifierAt(1);
            await runWrite(db, 'blind', [
                writeRow({
                    id: headId,
                    operationId: identifierAt(2),
                    body: 'hello',
                    ifMatch: null,
                }),
            ], HEAD_STAMP);
            backend.refuseNextSuccessions(1);
            const answer = await runWrite(db, 'in-order', [
                writeRow({
                    id: identifierAt(3),
                    operationId: identifierAt(4),
                    body: 'next',
                    ifMatch: headId,
                }),
            ], LATER);
            assertStrictEquals(answer.outcome, 'land');
            assertStrictEquals(
                (await db.messagePairs.getHeadPair(
                    PATH, NAME,
                ))?.id,
                identifierAt(3),
            );
        });
    },
);

Deno.test(
    'two in-order conflicts answer 412 naming the row',
    async () => {
        await withLedger(async ({ backend, db }) => {
            await db.ensureTable();
            const headId = identifierAt(1);
            await runWrite(db, 'blind', [
                writeRow({
                    id: headId,
                    operationId: identifierAt(2),
                    body: 'hello',
                    ifMatch: null,
                }),
            ], HEAD_STAMP);
            backend.refuseNextSuccessions(2);
            const answer = await runWrite(
                db, 'in-order', [
                    writeRow({
                        id: identifierAt(3),
                        operationId: identifierAt(4),
                        body: 'next',
                        ifMatch: headId,
                    }),
                ], LATER,
            );
            assertStrictEquals(
                answer.response.status, 412,
            );
            assertEquals(
                await errorOf(answer.response),
                'If-Match does not match the current'
                    + ' document at ' + PATH + NAME,
            );
            assertStrictEquals(
                (await db.messagePairs.getHeadPair(
                    PATH, NAME,
                ))?.id,
                headId,
            );
        });
    },
);
```

```ts
Deno.test(
    'the root row matches the constant leaves',
    async () => {
        await withLedger(async ({ db }) => {
            await db.ensureTable();
            await db.ensureTable();
            const rows = await db.messagePairs.getAll();
            assertStrictEquals(rows.length, 1);
            const root = rows[0]!;
            assertStrictEquals(root.id, NIL_IDENTIFIER);
            assertStrictEquals(
                root.supersedes, NIL_IDENTIFIER,
            );
            assertStrictEquals(root.path, '/migrations/');
            assertStrictEquals(root.name, '0000-root');
            assertStrictEquals(root.method, 'PUT');
            assertStrictEquals(
                root.requester_identity_id, 'fa_owner',
            );
            assertStrictEquals(root.request, '');
            assertStrictEquals(root.request_secrets, '');
            assertStrictEquals(
                root.response_secrets, '',
            );
            assertStrictEquals(
                root.request_salt, '00'.repeat(16),
            );
            assertStrictEquals(
                root.response_salt, '00'.repeat(16),
            );
            assertStrictEquals(
                root.request_hash,
                REQUEST_HASH_OF_ZERO_SALT,
            );
            assertStrictEquals(
                root.request_secrets_hash,
                SECRETS_HASH_OF_EMPTY,
            );
            assertStrictEquals(
                root.response_secrets_hash,
                SECRETS_HASH_OF_EMPTY,
            );
            assert(root.response.startsWith(
                'HTTP/1.1 201 ',
            ));
            assert(root.response.includes(
                'content-length: 64\r\n',
            ));
            assert(root.response.includes(
                'etag: "' + NIL_IDENTIFIER + '"\r\n',
            ));
            assert(root.response.includes(
                'operation-id: '
                    + root.operation_id + '\r\n',
            ));
            assert(root.response.endsWith(
                '\r\n\r\n' + SECRETS_HASH_OF_EMPTY,
            ));
            assertEquals(
                root.response.includes('request-id'),
                false,
            );
            const responseBytes = Octets.fromLatin1(
                root.response,
            ).asBytes();
            const responseHash = await leafHashHex(
                new Uint8Array(16),
                responseBytes,
            );
            assertStrictEquals(
                root.response_hash, responseHash,
            );
            const pairHash = await pairRootHex({
                id: uuidTextOfIdentifier(root.id),
                operationId: uuidTextOfIdentifier(
                    root.operation_id,
                ),
                path: root.path,
                name: root.name,
                supersedes: uuidTextOfIdentifier(
                    root.supersedes,
                ),
                requesterIdentityId:
                    root.requester_identity_id,
                method: root.method,
                responseAt: root.response_at,
                requestHashHex: root.request_hash,
                requestSecretsHashHex:
                    root.request_secrets_hash,
                responseHashHex: root.response_hash,
                responseSecretsHashHex:
                    root.response_secrets_hash,
            });
            assertStrictEquals(root.pair_hash, pairHash);
            assertEquals(
                imfFixdate(root.response_at),
                root.response.slice(
                    root.response.indexOf('date: ') + 6,
                    root.response.indexOf('date: ') + 35,
                ),
            );
        });
    },
);
```

Both `statementExecutions` asserts are gone.
Two `ensureTable` calls and `rows.length === 1`
are the idempotence proof. The leaf checks are
the same values as the test has now.

**`tests/state-write.test.ts`**

```ts
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
```

Delete the memory import and `openLedger`. Use
the same `withLedger` as ledger-store. Move every
other `openLedger` body into it with assertions
unchanged: `a genesis parent answers 201 with its
whole state`; `a blind parent answers 200 with
its whole state`; `a conversion stores the
parent it read`; `a stale sibling answers 412
and stores nothing`; `a refused sibling answers
409 and stores nothing`; `an unchanged sibling
answers 200 and stores nothing`;
`a matched sibling answers 200 and stores
nothing`; `a handler genesis beside a client
latch stores the handler row`; `a reader that
cannot see a key still stores it`;
`a received answer keeps the pair it was formed
with`; `an own write stores the state it was
given`; `an unchanged parent beside a changed
sibling answers the parent's head`;
`latches pair tags with the heads read`.

```ts
Deno.test(
    'a refused state write is judged by one re-run',
    async () => {
        await withLedger(async ({ backend, db }) => {
            await db.ensureTable();
            backend.refuseNextSuccessions(1);
            const answer = await runStateWrite(db, {
                kind: 'siblings',
                received: await received(undefined),
                siblings: [idea(
                    { id: IDEA, title: 'Born' },
                    HANDLER_GENESIS,
                )],
                reader: { sees: 'whole' },
                answer: { kind: 'parent' },
            });
            assertStrictEquals(answer.outcome, 'land');
            assert(
                await db.messagePairs.getHeadPair(
                    IDEA_PATH, IDEA,
                ) !== null,
            );
            await answer.response.body?.cancel();
        });
    },
);

Deno.test(
    'a genesis refused twice answers by its latch',
    async () => {
        const cases: readonly [
            SiblingCondition, number,
        ][] = [
            [{
                kind: 'never-written',
                declarer: 'client',
            }, 409],
            [{ kind: 'genesis', declarer: 'client' }, 412],
            [HANDLER_GENESIS, 409],
        ];
        for (const [condition, status] of cases) {
            await withLedger(async ({ backend, db }) => {
                await db.ensureTable();
                backend.refuseNextSuccessions(2);
                const answer = await runStateWrite(db, {
                    kind: 'siblings',
                    received: await received(undefined),
                    siblings: [idea(
                        { id: IDEA, title: 'Born' },
                        condition,
                    )],
                    reader: { sees: 'whole' },
                    answer: { kind: 'parent' },
                });
                assertStrictEquals(
                    answer.outcome, 'refused',
                );
                assertStrictEquals(
                    answer.response.status, status,
                    condition.kind,
                );
                assertEquals(
                    await answer.response.json(), {
                        error: 'Document already exists at '
                            + IDEA_PATH + IDEA,
                    },
                );
                assertStrictEquals(
                    await db.messagePairs.getHeadPair(
                        IDEA_PATH, IDEA,
                    ),
                    null,
                );
            });
        }
    },
);
```

**`tests/ledger-seed.test.ts`**

```ts
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
```

Delete the `MemoryStorageBackend` and
`memoryDbAdapter` imports. Add:

```ts
async function withScratch<R>(
    fn: (backend: SqliteBackend) => Promise<R>,
): Promise<R> {
    const backend = new SqliteBackend();
    try {
        return await fn(backend);
    } finally {
        await backend.close();
    }
}

function adapterOver(
    backend: SqliteBackend,
): BackedDbAdapter {
    return new BackedDbAdapter(
        backend,
        async () => {},
        async () => {},
        () => {},
    );
}
```

Delete the existing `adapterOver`. The one above
replaces it. `recreatedChain` rehearses inside
`withScratch` and still returns
`{ pairs, statements }`. `withScratch` closes
the scratch in its `finally`, after the
statements exist and before the caller
continues. Do not pass `new SqliteBackend()`
straight into `rehearse`.

```ts
async function recreatedChain(): Promise<{
    readonly pairs: readonly MessagePair[];
    readonly statements: readonly RehearsedStatement[];
}> {
    const pairs = [
        await ideaPair('PUT', 'Fresh', true),
        await ideaPair('DELETE', '', false),
        await ideaPair('PUT', 'Back', false),
    ];
    return withScratch(async (backend) => {
        const statements = await rehearse(
            backend,
            async (db) => {
                for (const pair of pairs) {
                    await write(db, pair);
                }
            },
        );
        return { pairs, statements };
    });
}
```

`a seed transaction that throws leaves no table`
and `a seed transaction creates the table with
its rows` keep their assertions. The backend is
the `withScratch` argument. `hasSchema` stays.

`the rehearsal records each statement and
predecessor`, `a matched row fails the
rehearsal`, `a write inside an op's own
transaction is recorded`, `a read inside the
rehearsal sees the run's writes`, `two writers
of one document in a wave fail the seed`,
`the scratch's schema calls are refused
mid-rehearsal`, and `a wave's statements are
recorded in call order` keep their assertions.
Each scratch is a `withScratch` argument.

`a refused row fails the rehearsal`:
`withScratch`, then `ensureTable`, then
`refuseNextSuccessions(1)`, then the same
`assertRejects` of `'seed statement returned
refused'`.

`a failed rehearsal adopts nothing on its
scratch` keeps the `getAll` length `1` and the
error `'stop the rehearsal'`.

`a matched rehearsal leaves the target without
a table` uses two scratches. Close both. The
error and `hasSchema() === false` stay.

`a landing onto an existing table changes
nothing` keeps the `getAll` equality and the
error `'seed statement returned matched'`.

```ts
Deno.test(
    'a wave of concurrent writes records each'
        + ' predecessor',
    async () => {
        const ideas = [fresh(), fresh(), fresh()];
        const geneses = await Promise.all(ideas.map(
            (idea) => ideaPairAt(
                idea, 'PUT', 'Fresh', true,
            ),
        ));
        const successors = await Promise.all(
            ideas.map((idea) => ideaPairAt(
                idea, 'PUT', 'Again', false,
            )),
        );
        const statements = await withScratch(
            (backend) => rehearse(backend, async (db) => {
                await Promise.all(
                    geneses.map((pair) => write(db, pair)),
                );
                await Promise.all(successors.map(
                    (pair) => write(db, pair),
                ));
            }),
        );
        const depths = depthsOf(statements);
        const recorded = new Map(statements.map(
            (statement, index) => [
                statement.rows[0]!.id,
                {
                    supersedes: statement.supersedes[0],
                    depth: depths[index],
                },
            ],
        ));
        assertStrictEquals(statements.length, 6);
        assertStrictEquals(recorded.size, 6);
        geneses.forEach((genesis, index) => {
            assertEquals(
                recorded.get(genesis.id),
                { supersedes: NIL, depth: 1 },
            );
            assertEquals(
                recorded.get(successors[index]!.id),
                { supersedes: genesis.id, depth: 2 },
            );
        });
        await withScratch(async (backend) => {
            await postSeedLanding(backend, {
                seedRunId: fresh(),
                statements,
            });
            assertStrictEquals(
                (await adapterOver(backend)
                    .messagePairs.getAll()).length,
                7,
            );
        });
    },
);

Deno.test(
    'a re-created document lands by depth and stores 201',
    async () => {
        const { pairs, statements } =
            await recreatedChain();
        assertEquals(depthsOf(statements), [1, 2, 3]);
        await withScratch(async (backend) => {
            const seedRunId = generateIdentifier();
            await postSeedLanding(backend, {
                seedRunId, statements,
            });
            const rows = new Map(
                (await adapterOver(backend)
                    .messagePairs.getAll())
                    .map((row) => [row.id, row]),
            );
            assertStrictEquals(rows.size, 4);
            const [put, removal, again] = pairs;
            assertStrictEquals(
                rows.get(put!.id)?.supersedes, NIL,
            );
            assertStrictEquals(
                rows.get(removal!.id)?.supersedes,
                put!.id,
            );
            assertStrictEquals(
                rows.get(again!.id)?.supersedes,
                removal!.id,
            );
            assertStrictEquals(
                rows.get(again!.id)?.response
                    .startsWith('HTTP/1.1 201 '),
                true,
            );
        });
    },
);

Deno.test(
    'mock data lands every rehearsed row, one depth'
        + ' each from 1 through 13',
    async () => {
        await withScratch(async (backend) => {
            const seed = await rehearseMockData({
                hashPassword: testHashPassword,
            });
            await postSeedLanding(
                backend, seed.rehearsal,
            );
            // The deepest chain is a work order's:
            // thirteen versions
            // (measurements/probes/seed/shape.ts,
            // maxDepth).
            assertEquals(
                [...new Set(depthsOf(
                    seed.rehearsal.statements,
                ))].sort((a, b) => a - b),
                [
                    1, 2, 3, 4, 5, 6, 7,
                    8, 9, 10, 11, 12, 13,
                ],
            );
            const landed = new Map(
                (await adapterOver(backend)
                    .messagePairs.getAll())
                    .map((row) => [row.id, row]),
            );
            let rehearsed = 0;
            for (
                const statement
                of seed.rehearsal.statements
            ) {
                statement.rows.forEach((row, index) => {
                    rehearsed += 1;
                    assertStrictEquals(
                        landed.get(row.id)?.supersedes,
                        statement.supersedes[index],
                    );
                });
            }
            assertStrictEquals(
                landed.size, rehearsed + 1,
            );
        });
    },
);

Deno.test('bootstrap lands eight rows', async () => {
    await withScratch(async (backend) => {
        const seed = await rehearseBootstrap({
            hashPassword: testHashPassword,
        });
        await postSeedLanding(
            backend, seed.rehearsal,
        );
        assertStrictEquals(
            (await adapterOver(backend)
                .messagePairs.getAll()).length,
            8,
        );
    });
});

Deno.test(
    'every seeded row stores an empty request',
    async () => {
        const db = sqliteDbAdapter();
        try {
            await postMockDataLoad(db, {
                hashPassword: testHashPassword,
            });
            const nonEmpty = (
                await db.messagePairs.getAll()
            ).filter((row) => row.request !== '')
                .map((row) => row.path + row.name);
            assertEquals(nonEmpty, []);
        } finally {
            await (db.backend as SqliteBackend).close();
        }
    },
);
```

`the root carries the run id; no row keeps
request-id` and `a failed landing leaves no
table, then a retry lands` keep `hasSchema`,
the carrier assertions, and the length `4`.
Each landing backend is `withScratch`. The
retry still calls `refuseNextSuccessions(1)`
before the rejecting landing.

Tests that only call `sharedMockDb` or pure
helpers stay, including `a mock-data seed stores
every message in name order`, `a mock-data seed
keeps no request-id and no secret`,
`the seeded invitation is the grant route's
POST`, `the instance create lands as one PATCH
and PUT`, and `each value-bearing transition is
one latched statement`.

**`tests/pg-seed.test.ts`**

```ts
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
```

Delete the memory import. Do not edit from the
`POSTGRES_URL` gate through the end of its
`else`. That live block stays. The tests above
it, and `seedPostgres needs no environment in
either mode` below it, are the memory half.

Each memory test that calls `sqliteDbAdapter()`
or `new SqliteBackend()` closes in `finally`.
`non-empty refuses without seeding or printing`,
`seedPostgres seeds when mode is required`,
`bootstrap seed prints credentials once`, and
`mock-data seed prints every human sign-in`
keep every assertion, including `hasSchema`.

```ts
Deno.test(
    'a failed landing prints no credential',
    async () => {
        const backend = new SqliteBackend();
        const db = new BackedDbAdapter(
            backend,
            async () => {},
            async () => {},
            () => {},
        );
        try {
            const empty = fakeClient([{
                message_pairs: false,
            }]);
            backend.refuseNextSuccessions(1);
            let wrote = false;
            await assertRejects(
                () => seedPostgres(
                    empty.sql, db, 'bootstrap', {
                        hashPassword: testHashPassword,
                        write: () => {
                            wrote = true;
                        },
                    },
                ),
            );
            assertStrictEquals(wrote, false);
            assertStrictEquals(
                await db.hasSchema(), false,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test({
    name: 'seedPostgres needs no environment in'
        + ' either mode',
    permissions: {
        env: false,
        read: true,
        write: true,
    },
    fn: async () => {
        for (const mode of [
            'bootstrap', 'mock-data',
        ] as const) {
            const db = sqliteDbAdapter();
            try {
                const empty = fakeClient([{
                    message_pairs: false,
                }]);
                await seedPostgres(
                    empty.sql, db, mode, {
                        hashPassword: testHashPassword,
                        write: () => {},
                    },
                );
                assertStrictEquals(
                    await db.hasSchema(), true,
                );
            } finally {
                await (db.backend as SqliteBackend)
                    .close();
            }
        }
    },
});
```

`env` stays false. `read` and `write` are only
so the temp file can open. Do not grant `env`.

**`tests/write-conditional.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
```

Delete the memory import and the
`MemoryStorageBackend` type import.
`countHeadReads` takes `BackedDbAdapter`.
`every write route declares its conditional`
does not open a backend. Leave it.

```ts
async function refusedBeforeAnyRead(
    method: string,
    path: string,
    body: unknown,
    headers: Readonly<Record<string, string>>,
): Promise<number> {
    const db = sqliteDbAdapter();
    try {
        await seedAdminSchema(db);
        const token = await organizationToken();
        const family = path.split('/').slice(0, 4)
            .join('/') + '/';
        const reads = countHeadReads(db, family);
        const before = (
            await db.messagePairs.getAll()
        ).length;
        const response = await handleRequest(
            db, apiRequest({
                method, path, token, body, headers,
            }),
        );
        await response.body?.cancel();
        assertStrictEquals(
            (await db.messagePairs.getAll()).length,
            before,
        );
        assertStrictEquals(reads(), 0);
        return response.status;
    } finally {
        await (db.backend as SqliteBackend).close();
    }
}
```

`countHeadReads counts a head read`,
`a PUT with no body is 400`, and
`a declared genesis is 201 fresh, 412 on a live
document` keep their assertions. Each
`sqliteDbAdapter()` closes in `finally`.

**`tests/flow-undo-cursor.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
```

Delete the memory imports. Paste the wrapper
from the top of this task. `freshDb`:

```ts
async function freshDb(): Promise<BackedDbAdapter> {
    const db = sqliteDbAdapter();
    track(db.backend as SqliteBackend);
    await seedAdminSchema(db);
    return db;
}
```

Replace every `Deno.test(` with `test(`.
The direct `memoryDbAdapter()` plus
`seedAdminSchema` in `undo cursor: a 412 on
attempt 1 is absorbed` becomes `freshDb()`.

```ts
test(
    'a stale undo tag is 412 from the statement',
    () => withLocalStorageAsync(
        NULL_STORAGE, async () => {
            const db = await freshDb();
            const token = await organizationToken();
            const flowId = generateIdentifier();
            await createFlow(db, token, flowId);
            await save(
                db, token, flowId, 'A', FLOWID_A,
            );
            const read = await handleRequest(db, req(
                'GET',
                '/organizations/'
                    + 'AjdvjuECVZEgZoFajaIEkg/flows/'
                    + flowId,
                token,
            ));
            const stale = read.headers.get('ETag');
            await read.body?.cancel();
            assert(stale, 'no ETag on the flow GET');
            await save(
                db, token, flowId, 'B', FLOWID_B,
            );
            const before = (
                await db.messagePairs.getAll()
            ).length;
            const res = await handleRequest(db, req(
                'POST',
                '/organizations/'
                    + 'AjdvjuECVZEgZoFajaIEkg/flows/'
                    + flowId + '/undo',
                token,
                { eventId: FLOWID_U1, at: AT },
                { 'if-match': stale },
            ));
            assertStrictEquals(res.status, 412);
            const refusal = await res.json() as {
                error: string,
            };
            assertMatch(
                refusal.error,
                /^If-Match does not match/,
            );
            assertStrictEquals(
                (await db.messagePairs.getAll()).length,
                before,
            );
            assertStrictEquals(
                await currentGraphName(
                    db, token, flowId,
                ),
                'B',
            );
        },
    ),
);
```

**`tests/api-identity-token-rotation.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
```

Delete the memory imports. Paste the wrapper.
`seededDb` uses `sqliteDbAdapter`, `track`, and
returns `BackedDbAdapter`. The token `PUT` stays.
Replace every `Deno.test(` with `test(`.

`a refused rotation is not a rotation` keeps
status `409`, action `'issued'`, and
`rows.length` `1`. The cast is:

```ts
(db.backend as SqliteBackend)
    .refuseNextSuccessions(6);
```

**`tests/api-instances-create.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
```

Delete the memory imports. Paste the wrapper.
`adminDb` uses `sqliteDbAdapter` and `track`,
and its `db` field is `BackedDbAdapter`.
Replace every `Deno.test(` with `test(`.

```ts
test(
    'a declared create over a tombstone is 410',
    async () => {
        const { db, adminToken, memberToken } =
            await adminDb();
        await putLiveType(db, adminToken);
        const instanceId = generateIdentifier();
        const created = await handleRequest(db, req(
            'PATCH', INSTANCES + instanceId,
            memberToken, { set: [] }, DECLARED,
        ));
        assertStrictEquals(created.status, 201);
        const deleted = await handleRequest(db, req(
            'DELETE', INSTANCES + instanceId,
            adminToken,
        ));
        assertStrictEquals(deleted.status, 204);
        const before = (
            await db.messagePairs.getAll()
        ).length;
        const again = await handleRequest(db, req(
            'PATCH', INSTANCES + instanceId,
            memberToken, { set: [] }, DECLARED,
        ));
        assertStrictEquals(again.status, 410);
        assertEquals(await again.json(), {
            error: 'Document is gone at '
                + INSTANCES + instanceId,
        });
        assertStrictEquals(
            (await db.messagePairs.getAll()).length,
            before,
        );
    },
);
```

No other assertion in this file changes.

**`tests/api-work-order-transition-instance.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
```

Delete the memory imports. Paste the wrapper.
`seededBound` uses `sqliteDbAdapter` and
`track`. Its `db` field is `BackedDbAdapter`.
Replace every `Deno.test(` with `test(`.

```ts
test(
    'a value-bearing transition names both heads',
    async () => {
        const { db, adminToken, etag } =
            await seededBound();
        const tags = await latched(
            db, adminToken, etag,
        );
        const beforePairs = await instancePairCount(db);
        const res = await handleRequest(db, req(
            'POST', TRANSITION, adminToken,
            valueBody({ eventId: 'te-both' }),
            tags,
        ));
        assertStrictEquals(res.status, 200);
        const version = await res.json() as {
            state: string,
            events: { id: string }[],
        };
        assertStrictEquals(version.state, NODE_NEXT);
        assertEquals(
            version.events.map((event) => event.id),
            ['te-both'],
        );
        assertStrictEquals(
            await instancePairCount(db),
            beforePairs + 1,
        );
        assertNotStrictEquals(
            await workOrderTag(db, adminToken),
            tags[IF_MATCH_HEADER]!.split(',')[0],
        );
    },
);
```

**`tests/api-ai-agents.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
```

Delete the memory imports. Paste the wrapper.
`freshDb` uses `sqliteDbAdapter` and `track`.
Replace every `Deno.test(` with `test(`.
In the comment above `lawTransactionWatched`,
`memory backend` becomes `sqlite backend`.
Inside `lawTransactionWatched`:

```ts
const inner = new SqliteBackend();
track(inner);
```

The fourth hook of the `BackedDbAdapter` built
on `hooked.backend` stays the no-op. The read
hook and the batch counter stay. No assertion
in this file changes.

**`tests/adapters-invitations.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
```

Delete the memory imports. Paste the wrapper.
Replace every `Deno.test(` with `test(`.

```ts
async function seed(): Promise<{
    db: BackedDbAdapter;
    daveId: string;
}> {
    const db = sqliteDbAdapter();
    track(db.backend as SqliteBackend);
    const { daveId } = await seedRows(db);
    return { db, daveId };
}

async function seedWithNotify(
    notify: (event: NotificationEvent) => void,
): Promise<{ db: BackedDbAdapter; daveId: string }> {
    const backend = new SqliteBackend();
    track(backend);
    const db = new BackedDbAdapter(
        backend,
        async () => {},
        async () => {},
        notify,
    );
    const { daveId } = await seedRows(db);
    return { db, daveId };
}
```

The fourth argument stays `notify`. No
assertion changes.

**`tests/api-shadow-ledger-auth.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
```

Delete the memory imports. Paste the wrapper.
Replace every `Deno.test(` with `test(`.
`dbWithPasswordUser` uses `sqliteDbAdapter`,
`track`, `postSchemaCreation`, and
`seedPasswordUser`. Return `BackedDbAdapter`.

```ts
async function dbWithPasswordUserAndNotify(
    notify: (event: NotificationEvent) => void,
): Promise<BackedDbAdapter> {
    const backend = new SqliteBackend();
    track(backend);
    const db = new BackedDbAdapter(
        backend,
        async () => {},
        async () => {},
        notify,
    );
    await db.postSchemaCreation();
    await seedPasswordUser(db);
    return db;
}
```

The fourth argument stays `notify`. No
assertion changes.

**`tests/members-pending-skeleton.test.ts`**

```ts
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
```

Delete the memory import. The latency hook
stays the second argument. One test:

```ts
Deno.test(
    'members paints the table skeleton while its'
        + ' GETs are held (I21)',
    () => withLocalStorageAsync(makeStorage(), async () => {
        const g = globalThis as Record<string, unknown>;
        const elements = new Map<string, ElementStub>();
        g['window'] = {
            addEventListener: () => {},
        };
        g['MutationObserver'] = class {
            observe(): void {}
        };
        g['document'] = {
            addEventListener: () => {},
            querySelector: (selector: string) => {
                const known = elements.get(selector);
                if (known !== undefined) return known;
                const made = makeElementStub(selector);
                elements.set(selector, made);
                return made;
            },
            querySelectorAll: () => [],
        };
        const gate = { held: Promise.resolve() };
        let release = (): void => {};
        let backend: SqliteBackend | undefined;
        try {
            const { initAdapter } =
                await import('./client-init.ts');
            backend = new SqliteBackend();
            const db = new BackedDbAdapter(
                backend,
                () => gate.held,
                async () => {},
                () => {},
            );
            await seedAdminSchema(db);
            await seedHumanMember(
                db, MEMBER_ID, MEMBER_NAME,
            );
            assertStrictEquals(
                await initAdapter(() => db), true,
            );
            const { getClient } = await import(
                '../web-app/app/client.ts'
            );
            getClient().putSessionToken(
                await organizationToken(),
            );
            const { init } = await import(
                '../web-app/members/index.ts'
            );
            gate.held = new Promise<void>((resolve) => {
                release = resolve;
            });
            const booted = init();
            await drain();
            const list = elements.get('#member-list');
            assert(list, '#member-list was never read');
            assert(
                list.innerHTML.includes(SKELETON_CARD),
                'no skeleton while the GETs are held',
            );
            release();
            await booted;
            assert(
                list.innerHTML.includes(MEMBER_NAME),
                'the settled list names the member',
            );
            assert(
                !list.innerHTML.includes(SKELETON_CARD),
                'the settled list still shows a skeleton',
            );
        } finally {
            release();
            const { deleteNotificationChannel } =
                await import(
                    '../client/broadcast-channel.ts'
                );
            deleteNotificationChannel();
            delete g['window'];
            delete g['MutationObserver'];
            delete g['document'];
            await backend?.close();
        }
    }),
);
```

**`tests/store-acceptance-memory.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { defineStoreAcceptance } from
    './store-acceptance.ts';

defineStoreAcceptance(
    'sqlite',
    async () => sqliteDbAdapter(),
);
```

The `'sqlite'` string is the test prefix. Do
not edit outcome assertions in
`tests/store-acceptance.ts`.

**`tests/store-acceptance.ts`**

```ts
import { AsyncLocalStorage } from 'node:async_hooks';
```

At the start of `defineStoreAcceptance`, add
the local `opened` storage, `test`, and this
`ready`. Then replace every `Deno.test(` in
that function with `test(`. Do not replace
`Deno.test` in any other file from this edit.
Postgres has no `close`, so its list stays
empty.

```ts
const opened = new AsyncLocalStorage<{
    close(): Promise<void>,
}[]>();

function test(
    testName: string,
    fn: () => Promise<void>,
): void {
    Deno.test(testName, async () => {
        const backends: {
            close(): Promise<void>,
        }[] = [];
        try {
            await opened.run(backends, fn);
        } finally {
            for (const backend of backends) {
                await backend.close();
            }
        }
    });
}

async function ready(): Promise<{
    readonly db: DbAdapter;
    readonly token: string;
}> {
    const db = await open();
    const backend = (
        db as {
            backend?: { close?: () => Promise<void> },
        }
    ).backend;
    if (typeof backend?.close === 'function') {
        const list = opened.getStore();
        if (list === undefined) {
            throw new Error(
                'sqlite adapter opened outside its test',
            );
        }
        list.push(backend);
    }
    await seedAdminSchema(db);
    return {
        db,
        token: await organizationToken(),
    };
}
```

`each open is a fresh store` calls `ready`
twice. Both backends land on that test's list
and both close.

**Pair rows for the backend files**

One `STRICT` table. A row is every
`fa_message_pairs` column. Local helper, copied
into each of the five backend files and into
`tests/store-entity-validation.test.ts`. Do not
add a new shared module.

```ts
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { ledgerFields } from './ledger-row.ts';
import {
    encodeIdentifier,
    NIL_IDENTIFIER,
} from '../shared/identifier.ts';
import type { MessagePairEntity } from
    '../shared/types.ts';

function idByte(byte: number): string {
    const bytes = new Uint8Array(16);
    bytes[15] = byte;
    return encodeIdentifier(bytes);
}

async function pair(fields: {
    id: string,
    path?: string,
    name?: string,
    response_at?: string,
    method?: string,
}): Promise<MessagePairEntity> {
    return {
        id: fields.id,
        ...await ledgerFields({
            id: fields.id,
            path: fields.path ?? '/x/',
            name: fields.name ?? 'doc',
            requester_identity_id: 'fa_owner',
            method: fields.method ?? 'PUT',
            response_at: fields.response_at
                ?? '2026-01-01T00:00:00.000000Z',
            request: '',
            response: '',
            operation_id: idByte(9),
        }),
    };
}
```

Build rows before `transaction`. Do not await
`ledgerFields` inside a transaction callback.

**`tests/backend-tx-memory.test.ts`**

```ts
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { MissingTableError } from '../api/db.ts';
import { NIL_IDENTIFIER } from
    '../shared/identifier.ts';
```

Plus `ledgerFields`, `encodeIdentifier`, and
`MessagePairEntity` as in the helper. Delete
`MemoryStorageBackend`. Delete
`interface Row { id: string; n: number }`.

```ts
Deno.test(
    'ensureTable creates the nil root',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const rows = await backend.transaction(
                'readonly',
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertStrictEquals(rows.length, 1);
            assertStrictEquals(
                rows[0]!.id, NIL_IDENTIFIER,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'ensureTable leaves an existing table intact',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const kept = await pair({ id: idByte(1) });
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(kept),
            );
            await backend.ensureTable();
            const rows = await backend.transaction(
                'readonly',
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertStrictEquals(rows.length, 2);
            assertStrictEquals(
                rows.some((row) => row.id === kept.id),
                true,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'transaction before ensureTable throws',
    async () => {
        const backend = new SqliteBackend();
        try {
            await assertRejects(
                () => backend.transaction(
                    'readonly',
                    (tx) => tx.getAll(),
                ),
                MissingTableError,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'a single put in a tx persists and reads back',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const written = await pair({
                id: idByte(1),
                name: 'seven',
            });
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(written),
            );
            const got = await backend.transaction(
                'readonly',
                (tx) => tx.getById<MessagePairEntity>(
                    written.id,
                ),
            );
            assertStrictEquals(got!.name, 'seven');
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'get returns null for an absent row',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const got = await backend.transaction(
                'readonly',
                (tx) => tx.getById<MessagePairEntity>(
                    idByte(4),
                ),
            );
            assertStrictEquals(got, null);
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'a NULL field rejects the put and rolls back',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const written = await pair({
                id: idByte(1),
            });
            await assertRejects(
                () => backend.transaction(
                    'readwrite',
                    (tx) => tx.append({
                        ...written,
                        name: null,
                    } as { id: string }),
                ),
                Error,
                'NOT NULL',
            );
            const rows = await backend.transaction(
                'readonly',
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertStrictEquals(rows.length, 1);
            assertStrictEquals(
                rows[0]!.id, NIL_IDENTIFIER,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'a readonly tx rejects a put',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const written = await pair({
                id: idByte(1),
            });
            await assertRejects(
                () => backend.transaction(
                    'readonly',
                    (tx) => tx.append(written),
                ),
                Error,
                'readonly',
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'concurrent transactions on one table both persist',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const first = await pair({
                id: idByte(1),
                name: 'one',
            });
            const second = await pair({
                id: idByte(2),
                name: 'two',
            });
            const append = () => backend.transaction(
                'readwrite',
                async (tx) => {
                    const rows = await tx.getAll<{
                        id: string,
                    }>();
                    await tx.append(
                        rows.length === 1
                            ? first
                            : second,
                    );
                },
            );
            await Promise.all([append(), append()]);
            const rows = await backend.transaction(
                'readonly',
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertStrictEquals(rows.length, 3);
        } finally {
            await backend.close();
        }
    },
);
```

SQLite runs those two writes one at a time.
Length `3` is both commits. Do not assert
overlap.

**`tests/backend-standalone-read.test.ts`**

Same imports as the tx file, plus
`assertEquals` and `assertRejects`. Delete
`interface Row`.

```ts
Deno.test(
    'read before ensureTable throws',
    async () => {
        const backend = new SqliteBackend();
        try {
            await assertRejects(
                () => backend.read(
                    (tx) => tx.getAll<MessagePairEntity>(),
                ),
                MissingTableError,
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test('read rejects a put', async () => {
    const backend = new SqliteBackend();
    try {
        await backend.ensureTable();
        const written = await pair({ id: idByte(1) });
        await assertRejects(
            () => backend.read(
                (tx) => tx.append(written),
            ),
            Error,
            'readonly',
        );
    } finally {
        await backend.close();
    }
});

Deno.test(
    'standalone read during an open write sees'
        + ' committed rows, not the buffer',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const committed = await pair({
                id: idByte(1),
                name: 'committed',
            });
            const pending = await pair({
                id: idByte(2),
                name: 'pending',
            });
            await backend.transaction(
                'readwrite',
                (tx) => tx.append(committed),
            );
            const started = Promise.withResolvers<void>();
            const hold = Promise.withResolvers<void>();
            const write = backend.transaction(
                'readwrite',
                async (tx) => {
                    await tx.append(pending);
                    started.resolve();
                    await hold.promise;
                },
            );
            await started.promise;
            const seen = await backend.read(
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertEquals(
                seen.map((row) => row.id).sort(),
                [NIL_IDENTIFIER, committed.id].sort(),
            );
            hold.resolve();
            await write;
            const after = await backend.read(
                (tx) => tx.getAll<{ id: string }>(),
            );
            assertEquals(
                after.map((row) => row.id).sort(),
                [
                    NIL_IDENTIFIER,
                    committed.id,
                    pending.id,
                ].sort(),
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'read handle does not notify',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            await backend.read(async (tx) => {
                assertStrictEquals(tx.notify, undefined);
            });
        } finally {
            await backend.close();
        }
    },
);
```

**`tests/backend-document-read.test.ts`**

```ts
import { assertEquals } from '@std/assert';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { HistoryEntityStore } from
    '../api/store-history-entity.ts';
import { backendRunner } from '../api/db.ts';
import type { MessagePairEntity } from
    '../shared/types.ts';
```

Plus the pair helper. Delete `interface Row`
and `ROWS`.

```ts
const IDEA =
    '/organizations/AjdvjuECVZEgZoFajaIEkg/ideas/';
const FLOW =
    '/organizations/AjdvjuECVZEgZoFajaIEkg/flows/';
const DOC = 'AjdvjuECVZEgZoFajaIEkg';
const OTHER = 'BBjWJsjYIDkTRKIIPrzWRw';
const EARLY = '2026-01-01T00:00:00.000001Z';
const LATER = '2026-01-01T00:00:00.000002Z';

Deno.test(
    'getDocumentHistory is path+name, ordered by at,id',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const earlyId = idByte(1);
            const laterId = idByte(2);
            const rows = [
                await pair({
                    id: laterId,
                    path: IDEA,
                    name: DOC,
                    response_at: LATER,
                }),
                await pair({
                    id: earlyId,
                    path: IDEA,
                    name: DOC,
                    response_at: EARLY,
                }),
                await pair({
                    id: idByte(3),
                    path: IDEA,
                    name: OTHER,
                    response_at: EARLY,
                }),
                await pair({
                    id: idByte(4),
                    path: FLOW,
                    name: DOC,
                    response_at: EARLY,
                }),
            ];
            await backend.transaction(
                'readwrite',
                async (tx) => {
                    for (const row of rows) {
                        await tx.append(row);
                    }
                },
            );
            const got = await backend.transaction(
                'readonly',
                (tx) => tx.getDocumentHistory<
                    MessagePairEntity
                >(IDEA, DOC),
            );
            assertEquals(
                got.map((row) => row.id),
                [earlyId, laterId],
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'getDocumentHistory delegates to Tx.getDocumentHistory',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const store = new HistoryEntityStore<
                MessagePairEntity
            >(
                'fa_message_pairs',
                backendRunner(backend),
                (body) => body as Omit<
                    MessagePairEntity, 'id'
                >,
            );
            const kept = idByte(1);
            await store.append(
                kept,
                await ledgerFields({
                    id: kept,
                    path: IDEA,
                    name: DOC,
                    requester_identity_id: 'fa_owner',
                    method: 'PUT',
                    response_at: EARLY,
                    request: '',
                    response: '',
                    operation_id: idByte(9),
                }),
            );
            const other = idByte(3);
            await store.append(
                other,
                await ledgerFields({
                    id: other,
                    path: IDEA,
                    name: OTHER,
                    requester_identity_id: 'fa_owner',
                    method: 'PUT',
                    response_at: EARLY,
                    request: '',
                    response: '',
                    operation_id: idByte(9),
                }),
            );
            const got = await store.getDocumentHistory(
                IDEA, DOC,
            );
            assertEquals(
                got.map((row) => row.id), [kept],
            );
        } finally {
            await backend.close();
        }
    },
);
```

**`tests/backend-read-isolation.test.ts`**

```ts
import { assert, assertStrictEquals } from
    '@std/assert';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
```

Plus the pair helper. The tier prefix is
`sqlite`.

```ts
const SEEDED = idByte(1);

async function seeded(
    backend: SqliteBackend,
): Promise<void> {
    const row = await pair({
        id: SEEDED,
        name: 'kept',
    });
    await backend.ensureTable();
    await backend.transaction(
        'readwrite',
        (tx) => tx.append(row),
    );
}
```

`pair` runs before `transaction`. Each call
builds its own row. Do not share one object
across tests.

```ts
function readBack(
    backend: SqliteBackend,
): Promise<MessagePairEntity | null> {
    return backend.transaction(
        'readonly',
        (tx) => tx.getById<MessagePairEntity>(SEEDED),
    );
}

for (const name of ['sqlite']) {
    Deno.test(
        name + ': mutating a get() row does not'
            + ' reach committed state',
        async () => {
            const backend = new SqliteBackend();
            try {
                await seeded(backend);
                const fetched = await readBack(backend);
                assert(fetched !== null);
                fetched.name = 'mutated';
                const again = await readBack(backend);
                assertStrictEquals(again?.name, 'kept');
            } finally {
                await backend.close();
            }
        },
    );

    Deno.test(
        name + ': mutating a getAll() row does not'
            + ' reach committed state',
        async () => {
            const backend = new SqliteBackend();
            try {
                await seeded(backend);
                const rows = await backend.transaction(
                    'readonly',
                    (tx) => tx.getAll<MessagePairEntity>(),
                );
                const fetched = rows.find(
                    (row) => row.id === SEEDED,
                );
                assert(fetched !== undefined);
                fetched.name = 'mutated';
                const again = await readBack(backend);
                assertStrictEquals(again?.name, 'kept');
            } finally {
                await backend.close();
            }
        },
    );

    Deno.test(
        name + ': mutating a getCollectionPairs()'
            + ' row does not reach committed state',
        async () => {
            const backend = new SqliteBackend();
            try {
                await seeded(backend);
                const rows = await backend.transaction(
                    'readonly',
                    (tx) => tx.getCollectionPairs<
                        MessagePairEntity
                    >('/x/'),
                );
                rows[0]!.name = 'mutated';
                const again = await readBack(backend);
                assertStrictEquals(again?.name, 'kept');
            } finally {
                await backend.close();
            }
        },
    );

    Deno.test(
        name + ': in-tx mutation of a fetched row'
            + ' does not survive the transaction',
        async () => {
            const backend = new SqliteBackend();
            try {
                await seeded(backend);
                await backend.transaction(
                    'readonly',
                    async (tx) => {
                        const row = await tx.getById<
                            MessagePairEntity
                        >(SEEDED);
                        row!.name = 'mutated';
                    },
                );
                const again = await readBack(backend);
                assertStrictEquals(again?.name, 'kept');
            } finally {
                await backend.close();
            }
        },
    );
}
```

Find the `getAll` row by id. The root is also
in that array. `getCollectionPairs('/x/')` is
only the seeded row.

**`tests/backend-getwhere-parity.test.ts`**

```ts
import {
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
```

Plus the pair helper. Delete `interface Row`
and `SAMPLE`.

```ts
const ID_A = idByte(1);
const ID_B = idByte(2);
const ID_C = idByte(3);

const SAMPLE = await Promise.all([
    pair({
        id: ID_A,
        path: '/x/',
        response_at: '2026-01-01T00:00:00.000001Z',
    }),
    pair({
        id: ID_B,
        path: '/y/',
        response_at: '2026-01-01T00:00:00.000002Z',
    }),
    pair({
        id: ID_C,
        path: '/x/',
        response_at: '2026-01-01T00:00:00.000003Z',
    }),
]);

async function seed(
    backend: SqliteBackend,
    rows: MessagePairEntity[],
): Promise<void> {
    await backend.ensureTable();
    await backend.transaction(
        'readwrite',
        async (tx) => {
            for (const row of rows) {
                await tx.append(row);
            }
        },
    );
}

function byIndex(
    backend: SqliteBackend,
    key: string,
): Promise<MessagePairEntity[]> {
    return backend.transaction(
        'readonly',
        (tx) => tx.getCollectionPairs<
            MessagePairEntity
        >(key),
    );
}

function byScan(
    backend: SqliteBackend,
    key: string,
): Promise<MessagePairEntity[]> {
    return backend.transaction(
        'readonly',
        async (tx) => {
            const all = await tx.getAll<
                MessagePairEntity
            >();
            return all.filter(
                (row) => row.path === key,
            );
        },
    );
}

Deno.test(
    'sqlite: getCollectionPairs equals getAll filter'
        + ' for one',
    async () => {
        const backend = new SqliteBackend();
        try {
            await seed(backend, SAMPLE);
            const got = await byIndex(backend, '/y/');
            assertEquals(
                got, await byScan(backend, '/y/'),
            );
            assertStrictEquals(got.length, 1);
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'sqlite: getCollectionPairs keeps order across N'
        + ' matches',
    async () => {
        const backend = new SqliteBackend();
        try {
            await seed(backend, SAMPLE);
            const got = await byIndex(backend, '/x/');
            assertEquals(
                got, await byScan(backend, '/x/'),
            );
            assertEquals(
                got.map((row) => row.id),
                [ID_A, ID_C],
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'sqlite: getCollectionPairs is empty for an'
        + ' absent key',
    async () => {
        const backend = new SqliteBackend();
        try {
            await seed(backend, SAMPLE);
            const got = await byIndex(backend, '/z/');
            assertEquals(
                got, await byScan(backend, '/z/'),
            );
            assertEquals(got, []);
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'sqlite: getCollectionPairs is empty on an empty'
        + ' table',
    async () => {
        const backend = new SqliteBackend();
        try {
            await seed(backend, []);
            assertEquals(
                await byIndex(backend, '/x/'), [],
            );
        } finally {
            await backend.close();
        }
    },
);
```

`sqlite` replaces `memory` because that string
is the test prefix. In the file comment,
`memory tier` becomes `sqlite tier`. Order is
`response_at`, so `/x/` is `ID_A` then `ID_C`.

**`tests/store-entity-validation.test.ts`**

```ts
import {
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { HistoryEntityStore } from
    '../api/store-history-entity.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
import { backendRunner } from '../api/db.ts';
import { ledgerFields } from './ledger-row.ts';
import { encodeIdentifier } from
    '../shared/identifier.ts';
import type { MessagePairEntity } from
    '../shared/types.ts';
```

Plus `idByte`. Delete `interface Thing` and
`primedBackend`.

```ts
async function fields(): Promise<
    Omit<MessagePairEntity, 'id'>
> {
    const id = idByte(1);
    return ledgerFields({
        id,
        path: '/x/',
        name: 'kept',
        requester_identity_id: 'fa_owner',
        method: 'PUT',
        response_at: '2026-01-01T00:00:00.000000Z',
        request: '',
        response: '',
        operation_id: idByte(9),
    });
}

Deno.test(
    'HistoryEntityStore.append invokes the validator',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const body = await fields();
            let seen: Record<string, unknown> | null =
                null;
            const store = new HistoryEntityStore<
                MessagePairEntity
            >(
                'fa_message_pairs',
                backendRunner(backend),
                (received) => {
                    seen = received;
                    return received as Omit<
                        MessagePairEntity, 'id'
                    >;
                },
            );
            await store.append(idByte(1), body);
            assertEquals(seen, body);
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'HistoryEntityStore.append rethrows validator errors',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const store = new HistoryEntityStore<
                MessagePairEntity
            >(
                'fa_message_pairs',
                backendRunner(backend),
                () => {
                    throw new Error('nope');
                },
            );
            await assertRejects(
                () => store.append(
                    idByte(1), await fields(),
                ),
                Error,
                'nope',
            );
        } finally {
            await backend.close();
        }
    },
);

Deno.test(
    'HistoryEntityStore.append writes the validator output',
    async () => {
        const backend = new SqliteBackend();
        try {
            await backend.ensureTable();
            const store = new HistoryEntityStore<
                MessagePairEntity
            >(
                'fa_message_pairs',
                backendRunner(backend),
                (received) => ({
                    ...received,
                    name: 'changed',
                } as Omit<MessagePairEntity, 'id'>),
            );
            assertStrictEquals(
                await store.append(
                    idByte(1), await fields(),
                ),
                true,
            );
            const fetched = await store.getById(
                idByte(1),
            );
            assertStrictEquals(fetched.name, 'changed');
        } finally {
            await backend.close();
        }
    },
);
```

The validator still runs, still rethrows
`'nope'`, and the stored `name` is the
validator's `'changed'`.

**`tests/schema-lifecycle.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
```

Delete the `memoryDbAdapter` import. Do not
edit from `const POSTGRES_URL` through the end
of the file.

```ts
const PAIR_ID = 'syWUUcdBSbBgMwBiCrgbDw';

Deno.test(
    'postSchemaCreation/hasSchema/deleteSchema'
        + ' lifecycle',
    async () => {
        const adapter = sqliteDbAdapter();
        try {
            assertStrictEquals(
                await adapter.hasSchema(), false,
                'fresh storage has no schema',
            );
            await adapter.postSchemaCreation();
            assertStrictEquals(
                await adapter.hasSchema(), true,
                'postSchemaCreation makes hasSchema true',
            );
            await adapter.deleteSchema();
            assertStrictEquals(
                await adapter.hasSchema(), false,
                'deleteSchema returns to empty',
            );
        } finally {
            await (adapter.backend as SqliteBackend)
                .close();
        }
    },
);

Deno.test(
    'postSchemaCreation is idempotent on re-run',
    async () => {
        const adapter = sqliteDbAdapter();
        try {
            await adapter.postSchemaCreation();
            await adapter.messagePairs.append(
                PAIR_ID,
                await ledgerFields({
                    id: PAIR_ID,
                    path: '/organizations/'
                        + 'AjdvjuECVZEgZoFajaIEkg/ideas/',
                    name: '42',
                    requester_identity_id:
                        'XXZruirZyAOoRpNxaDnpSA',
                    method: 'PUT',
                    response_at:
                        '2026-01-01T00:00:00.000001Z',
                    request: 'PUT /organizations/'
                        + 'AjdvjuECVZEgZoFajaIEkg/ideas/42'
                        + ' HTTP/1.1\r\n\r\n',
                    response: 'HTTP/1.1 200 OK\r\n\r\n',
                    operation_id:
                        '0123456789ABCDEFGHIJKw',
                }),
            );
            await adapter.postSchemaCreation();
            const requests =
                await adapter.messagePairs.getAll();
            assertStrictEquals(
                requests.length, 2,
                'second postSchemaCreation preserves'
                    + ' data',
            );
        } finally {
            await (adapter.backend as SqliteBackend)
                .close();
        }
    },
);

Deno.test(
    'DbAdapter has no snapshot dump or restore',
    async () => {
        const adapter = sqliteDbAdapter();
        try {
            assertStrictEquals(
                'getSnapshot' in adapter, false,
            );
            assertStrictEquals(
                'putSnapshot' in adapter, false,
            );
        } finally {
            await (adapter.backend as SqliteBackend)
                .close();
        }
    },
);
```

`PAIR_ID` replaces `'u1'`. Length stays `2`.
`hasSchema` stays.

**`tests/db-transaction-view.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
```

Delete the memory import. The three tests keep
their assertions. Each closes.

```ts
Deno.test(
    'reads work through readTransaction',
    async () => {
        const db = sqliteDbAdapter();
        try {
            await db.postSchemaCreation();
            await db.messagePairs.append(
                'syWUUcdBSbBgMwBiCrgbDw', aMessagePair,
            );
            const seen = await db.readTransaction(
                (view) => view.messagePairs
                    .getCollectionPairs(
                        aMessagePair.path,
                    ),
            );
            assertStrictEquals(seen.length, 1);
            assertStrictEquals(
                seen[0]!.id,
                'syWUUcdBSbBgMwBiCrgbDw',
            );
        } finally {
            await (db.backend as SqliteBackend).close();
        }
    },
);

Deno.test(
    'a put through readTransaction rejects',
    async () => {
        const db = sqliteDbAdapter();
        try {
            await db.postSchemaCreation();
            await assertRejects(
                () => db.readTransaction((view) =>
                    view.messagePairs.append(
                        'syWUUcdBSbBgMwBiCrgbDw',
                        aMessagePair,
                    ),
                ),
                Error,
                'readonly transaction',
            );
            assertOnlyRoot(
                await db.messagePairs.getAll(),
            );
        } finally {
            await (db.backend as SqliteBackend).close();
        }
    },
);

Deno.test(
    'nested readTransaction inside transaction re-enters',
    async () => {
        const db = sqliteDbAdapter();
        try {
            await db.postSchemaCreation();
            const seen = await db.backend.transaction(
                'readwrite',
                async (tx) => {
                    const view = db.clientOn(tx);
                    await view.messagePairs.append(
                        PAIR_ID, aMessagePair,
                    );
                    // The nested read joins the open
                    // client, so the uncommitted
                    // append is visible.
                    return view.readTransaction(
                        (inner) => inner.messagePairs
                            .getCollectionPairs(
                                aMessagePair.path,
                            ),
                    );
                },
            );
            assertStrictEquals(seen.length, 1);
            assertStrictEquals(seen[0]!.id, PAIR_ID);
            assertStrictEquals(
                (await db.messagePairs.getById(PAIR_ID))
                    .id,
                PAIR_ID,
            );
        } finally {
            await (db.backend as SqliteBackend).close();
        }
    },
);
```

The nested read still sees the outer write.

**`tests/pg-identifier-order.test.ts`**

```ts
import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { SqliteBackend } from
    '../api/backend-sqlite.ts';
```

Delete the memory import. Do not drop the
`POSTGRES_URL` guard. Do not edit
`schemaName`, `beforeAll`, or `afterAll`.

Inside `uuid ORDER BY matches compareIdentifiers`,
replace the memory adapter only:

```ts
const sqlite = sqliteDbAdapter();
try {
    await sqlite.postSchemaCreation();
    for (const id of ids) {
        await putPair(postgres, id);
        await putPair(sqlite, id);
    }
    const pgIds = await idsAtDocument(postgres);
    const sqliteIds = await idsAtDocument(sqlite);
    assertEquals(pgIds, identifierOrder);
    assertEquals(sqliteIds, identifierOrder);
} finally {
    await (sqlite.backend as SqliteBackend).close();
}
```

`assertNotEquals(identifierOrder, asciiOrder)`
and the prefix assertion stay above this block.

- [ ] **Step 2: Run the retargeted files**

```bash
export DENO_DIR="$TMPDIR/deno-dir"
export JWT_HMAC_SIGNING_KEY="${JWT_HMAC_SIGNING_KEY:-test-hmac-signing-key}"
TZ=UTC deno test --frozen --no-check \
    --sanitize-ops --sanitize-resources \
    --allow-env --allow-read --allow-write \
    --allow-net \
    --allow-run=deno,./bin/serve,./deploy,sh,./test \
    --allow-run=./bin/postgres-wipe,./bin/postgres-seed,./bin/measure \
    --preload ./tests/hmac-test-key.ts \
    --preload ./tests/local-storage-stub.ts \
    --preload ./tests/session-storage-stub.ts \
    --preload ./tests/worker-name-prefix.ts \
    --parallel \
    tests/ledger-store.test.ts \
    tests/state-write.test.ts \
    tests/ledger-seed.test.ts \
    tests/pg-seed.test.ts \
    tests/write-conditional.test.ts \
    tests/api-identity-token-rotation.test.ts \
    tests/api-instances-create.test.ts \
    tests/flow-undo-cursor.test.ts \
    tests/api-work-order-transition-instance.test.ts \
    tests/backend-tx-memory.test.ts \
    tests/backend-standalone-read.test.ts \
    tests/backend-document-read.test.ts \
    tests/backend-read-isolation.test.ts \
    tests/backend-getwhere-parity.test.ts \
    tests/store-entity-validation.test.ts \
    tests/schema-lifecycle.test.ts \
    tests/store-acceptance-memory.test.ts \
    tests/pg-identifier-order.test.ts \
    tests/db-transaction-view.test.ts \
    tests/adapters-invitations.test.ts \
    tests/api-shadow-ledger-auth.test.ts \
    tests/api-ai-agents.test.ts \
    tests/members-pending-skeleton.test.ts
```

There is no red run before this edit.
`api/db-sqlite.ts` is already present, and
`MemoryStorageBackend` still exists, so these
files are green on memory. Do not expect a
missing export. A partial edit that deletes the
memory import and leaves
`new MemoryStorageBackend()` fails typecheck
with `Cannot find name 'MemoryStorageBackend'`.
A construction swap that forgets `close()`
fails the resource sanitizer on a leaked
worker. The successor expectation
`2999-01-01T00:00:00.000001Z` is not red on
memory once the head is appended at
`2999-01-01T00:00:00.000000Z`: the classifier
already steps one microsecond past that head.
Expected after the whole edit: exit 0.

Do not set `POSTGRES_URL`. The live Postgres
blocks skip. `pg-identifier-order` runs only
its ignore stub in this command.

- [ ] **Step 3: Commit**

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git add \
    tests/ledger-store.test.ts \
    tests/state-write.test.ts \
    tests/ledger-seed.test.ts \
    tests/pg-seed.test.ts \
    tests/write-conditional.test.ts \
    tests/api-identity-token-rotation.test.ts \
    tests/api-instances-create.test.ts \
    tests/flow-undo-cursor.test.ts \
    tests/api-work-order-transition-instance.test.ts \
    tests/backend-tx-memory.test.ts \
    tests/backend-standalone-read.test.ts \
    tests/backend-document-read.test.ts \
    tests/backend-read-isolation.test.ts \
    tests/backend-getwhere-parity.test.ts \
    tests/store-entity-validation.test.ts \
    tests/schema-lifecycle.test.ts \
    tests/store-acceptance-memory.test.ts \
    tests/store-acceptance.ts \
    tests/pg-identifier-order.test.ts \
    tests/db-transaction-view.test.ts \
    tests/adapters-invitations.test.ts \
    tests/api-shadow-ledger-auth.test.ts \
    tests/api-ai-agents.test.ts \
    tests/members-pending-skeleton.test.ts
git commit -m "$(cat <<'EOF'
Retarget memory-only backend tests

Co-Authored-By: Grok 4.7 <noreply@x.ai>
EOF
)"
popd
```

Do not push. Do not change git config. Do not
stage `api/backend-memory.ts`.

---

### Task 8: Seat the suite on SqliteBackend

**Depends on:** Task 7. **Unblocks:** Task 9.

**Interfaces:**
- Consumes: `sqliteDbAdapter()` and `type SqliteDbAdapter` from
  `api/db-sqlite.ts`. `SqliteBackend` from `api/backend-sqlite.ts`. `new
  SqliteBackend()` takes no arguments. `close()` terminates its workers and
  unlinks the temp file. `await` that call.
- Produces: no `memoryDbAdapter`, `MemoryDbAdapter`, `MemoryStorageBackend`,
  or `api/db-memory` outside `api/backend-memory.ts`, `api/db-memory.ts`,
  `api/backend-buffer-tx.ts`, and `docs/`.

The four renames are the same length. Do not reflow a line the rename does not
force. Do not edit the SQLite implementation. Do not add a JavaScript write
mutex. Do not construct `DatabaseSync`. Do not delete the memory files.

**Do not modify:**

- `api/backend-memory.ts`
- `api/db-memory.ts`
- `api/backend-buffer-tx.ts`
- `api/backend-postgres.ts`
- `api/schema-postgres.ts`
- `api/ledger-statement-sql.ts`
- `shared/ledger-statement.ts`
- `server/boot.ts`
- `server/postgres-seed.ts`
- `server/postgres-wipe.ts`
- `tests/ledger-store.test.ts`
- `tests/state-write.test.ts`
- `tests/ledger-seed.test.ts`
- `tests/pg-seed.test.ts`
- `tests/write-conditional.test.ts`
- `tests/api-identity-token-rotation.test.ts`
- `tests/api-instances-create.test.ts`
- `tests/flow-undo-cursor.test.ts`
- `tests/api-work-order-transition-instance.test.ts`
- `tests/backend-tx-memory.test.ts`
- `tests/backend-standalone-read.test.ts`
- `tests/backend-document-read.test.ts`
- `tests/backend-read-isolation.test.ts`
- `tests/backend-getwhere-parity.test.ts`
- `tests/store-entity-validation.test.ts`
- `tests/schema-lifecycle.test.ts`
- `tests/store-acceptance-memory.test.ts`
- `tests/pg-identifier-order.test.ts`
- `tests/db-transaction-view.test.ts`
- `tests/adapters-invitations.test.ts`
- `tests/api-shadow-ledger-auth.test.ts`
- `tests/api-ai-agents.test.ts`
- `tests/members-pending-skeleton.test.ts`
- any other `tests/pg-*.test.ts`
- `tests/db-keyed-read-coverage.test.ts` (its comment says "memory backend";
  it has none of the four tokens, and its assertion stays)
- `docs/`

**Files:**
- Modify: `tests/request-readers.test.ts` (exclusion only; it is not in the rg
  list)
- Modify, and this is the whole rg leftover:

- `api/mock-data.ts`
- `measurements/probes/mock-data/versions.ts`
- `measurements/probes/seed/landing.ts`
- `measurements/probes/seed/rehearsal.ts`
- `measurements/probes/seed/repoint.ts`
- `measurements/probes/seed/shape.ts`
- `tests/adapter-parity.test.ts`
- `tests/adapters-admin.test.ts`
- `tests/adapters-ai-members.test.ts`
- `tests/adapters-authentication.test.ts`
- `tests/adapters-client-registration.test.ts`
- `tests/adapters-dashboard-scoring-dedupe.test.ts`
- `tests/adapters-flow-export.test.ts`
- `tests/adapters-flow-mutations.test.ts`
- `tests/adapters-flow-publish.test.ts`
- `tests/adapters-flow-queries.test.ts`
- `tests/adapters-flow-records.test.ts`
- `tests/adapters-flow-stats.test.ts`
- `tests/adapters-identities.test.ts`
- `tests/adapters-identity-credentials.test.ts`
- `tests/adapters-identity-default-organization.test.ts`
- `tests/adapters-identity-providers.test.ts`
- `tests/adapters-identity-roster.test.ts`
- `tests/adapters-identity-token-revocations.test.ts`
- `tests/adapters-members-union.test.ts`
- `tests/adapters-members.test.ts`
- `tests/adapters-objectives.test.ts`
- `tests/adapters-organization-dedupe.test.ts`
- `tests/adapters-organization-session-exchange.test.ts`
- `tests/adapters-organizations.test.ts`
- `tests/adapters-project-publish.test.ts`
- `tests/adapters-project-scoring-validation.test.ts`
- `tests/adapters-project-scoring.test.ts`
- `tests/adapters-record-attributes.test.ts`
- `tests/adapters-record-instances.test.ts`
- `tests/adapters-record-transitions.test.ts`
- `tests/adapters-records.test.ts`
- `tests/adapters-session-credentials.test.ts`
- `tests/adapters-session-logout.test.ts`
- `tests/adapters-session-refresh.test.ts`
- `tests/adapters-shared-identity.test.ts`
- `tests/adapters-shared-recovery.test.ts`
- `tests/adapters-shared.test.ts`
- `tests/adapters-system-identity.test.ts`
- `tests/adapters-work-orders.test.ts`
- `tests/api-actor-from-token.test.ts`
- `tests/api-ai-members.test.ts`
- `tests/api-authentication-authorize.test.ts`
- `tests/api-authentication-token.test.ts`
- `tests/api-authz-gate.test.ts`
- `tests/api-authz-per-organization.test.ts`
- `tests/api-client-registration.test.ts`
- `tests/api-credential-write-answer.test.ts`
- `tests/api-dispatch-inversion.test.ts`
- `tests/api-entity-history-routes.test.ts`
- `tests/api-facade-records-write.test.ts`
- `tests/api-facade-write-preconditions.test.ts`
- `tests/api-fence-redaction.test.ts`
- `tests/api-flat-token-organization.test.ts`
- `tests/api-flow-document.test.ts`
- `tests/api-flow-record-binding.test.ts`
- `tests/api-flow-tags.test.ts`
- `tests/api-flows-create-relations.test.ts`
- `tests/api-flows-create.test.ts`
- `tests/api-flows-get-reassembly.test.ts`
- `tests/api-flows-save-relations.test.ts`
- `tests/api-flows-undo-redo-relations.test.ts`
- `tests/api-flows-verb-gaps.test.ts`
- `tests/api-flows-versions-retired.test.ts`
- `tests/api-foreign-id-ops.test.ts`
- `tests/api-foreign-id-writes.test.ts`
- `tests/api-history-ownership-fence.test.ts`
- `tests/api-human-members.test.ts`
- `tests/api-idea-conversion.test.ts`
- `tests/api-idea-document.test.ts`
- `tests/api-ideas-create.test.ts`
- `tests/api-identifier-route-gate.test.ts`
- `tests/api-identities-create.test.ts`
- `tests/api-identities.test.ts`
- `tests/api-identity-default-organization.test.ts`
- `tests/api-identity-document.test.ts`
- `tests/api-identity-fence.test.ts`
- `tests/api-identity-organizations.test.ts`
- `tests/api-identity-spine-verb-gaps.test.ts`
- `tests/api-identity-token-revocations-self.test.ts`
- `tests/api-instance-delete-restrict.test.ts`
- `tests/api-instances-delete.test.ts`
- `tests/api-instances-history.test.ts`
- `tests/api-instances-patch.test.ts`
- `tests/api-instances-precedence.test.ts`
- `tests/api-instances-read.test.ts`
- `tests/api-invitation-document.test.ts`
- `tests/api-invitation-expiry.test.ts`
- `tests/api-invitation-nests.test.ts`
- `tests/api-invitations-fence.test.ts`
- `tests/api-member-documents.test.ts`
- `tests/api-member-tier.test.ts`
- `tests/api-members-history.test.ts`
- `tests/api-membership-liveness.test.ts`
- `tests/api-memberships.test.ts`
- `tests/api-nested-attributes.test.ts`
- `tests/api-nested-stream.test.ts`
- `tests/api-objective-document.test.ts`
- `tests/api-objective-history.test.ts`
- `tests/api-objective-versions.test.ts`
- `tests/api-objectives-create.test.ts`
- `tests/api-objectives-verb-gaps.test.ts`
- `tests/api-operation-id.test.ts`
- `tests/api-org-nested-product.test.ts`
- `tests/api-organization-isolation.test.ts`
- `tests/api-organization-member-seat.test.ts`
- `tests/api-organization-memberships.test.ts`
- `tests/api-organization-scoped-dispatch.test.ts`
- `tests/api-patch-verb.test.ts`
- `tests/api-pii-tombstone.test.ts`
- `tests/api-project-document.test.ts`
- `tests/api-record-attribute-document.test.ts`
- `tests/api-record-attribute-restrict.test.ts`
- `tests/api-record-document.test.ts`
- `tests/api-record-types-composed-op.test.ts`
- `tests/api-record-types-read.test.ts`
- `tests/api-record-types-restrict.test.ts`
- `tests/api-record-types-verb-gaps.test.ts`
- `tests/api-record-types-write.test.ts`
- `tests/api-records-flat-retired.test.ts`
- `tests/api-records-verb-gaps.test.ts`
- `tests/api-records-write.test.ts`
- `tests/api-records.test.ts`
- `tests/api-roster-retired.test.ts`
- `tests/api-roster-verb-gaps.test.ts`
- `tests/api-routes.test.ts`
- `tests/api-service-members.test.ts`
- `tests/api-services.test.ts`
- `tests/api-shadow-ledger-tokens.test.ts`
- `tests/api-slash-collections.test.ts`
- `tests/api-token-exchange-revocation.test.ts`
- `tests/api-token-gate.test.ts`
- `tests/api-transition-legacy-cut.test.ts`
- `tests/api-transition-required-exit.test.ts`
- `tests/api-transport-unauthorized.test.ts`
- `tests/api-unauthenticated-route-ordering.test.ts`
- `tests/api-versions-etag.test.ts`
- `tests/api-work-order-binding.test.ts`
- `tests/api-work-order-claim.test.ts`
- `tests/api-work-order-document.test.ts`
- `tests/api-work-order-history-shapes.test.ts`
- `tests/api-work-order-history.test.ts`
- `tests/api-work-order-release.test.ts`
- `tests/api-work-order-transition.test.ts`
- `tests/api-work-order-versions.test.ts`
- `tests/api-work-orders-create.test.ts`
- `tests/api-work-orders-get-class.test.ts`
- `tests/api-work-orders-verb-gaps.test.ts`
- `tests/api-write-status.test.ts`
- `tests/api.test.ts`
- `tests/browser/fixtures.ts`
- `tests/channels.test.ts`
- `tests/client-instance.test.ts`
- `tests/command-palette-init.test.ts`
- `tests/context-fixtures.ts`
- `tests/credential-surfacing.test.ts`
- `tests/db-table-names.test.ts`
- `tests/default-organization-precedence.test.ts`
- `tests/derive-client-registration.test.ts`
- `tests/derive-flows.test.ts`
- `tests/derive-ideas.test.ts`
- `tests/derive-invitation-lifecycle-for.test.ts`
- `tests/derive-invitation-op-state.test.ts`
- `tests/derive-organizations.test.ts`
- `tests/derive-projects.test.ts`
- `tests/derive-record-instances.test.ts`
- `tests/derive-states-union.test.ts`
- `tests/derive-states-work-orders.test.ts`
- `tests/document-family.test.ts`
- `tests/drift-flows.test.ts`
- `tests/drift-ideas.test.ts`
- `tests/drift-identities.test.ts`
- `tests/drift-identity-tokens.test.ts`
- `tests/drift-objectives.test.ts`
- `tests/drift-organizations.test.ts`
- `tests/drift-phase15-cores-parity.test.ts`
- `tests/drift-projects.test.ts`
- `tests/drift-records.test.ts`
- `tests/drift-roster.test.ts`
- `tests/drift-state-field-values.test.ts`
- `tests/drift-states.test.ts`
- `tests/drift-work-orders.test.ts`
- `tests/flow-designer-open.test.ts`
- `tests/flow-operations.test.ts`
- `tests/flow-stats-subscribe.test.ts`
- `tests/head-reads-collections.test.ts`
- `tests/head-reads-versions.test.ts`
- `tests/http-server.test.ts`
- `tests/http-static-directory-index.test.ts`
- `tests/http-throttle.test.ts`
- `tests/ideas-empty-reinit-error.test.ts`
- `tests/ideas-empty-subscribe.test.ts`
- `tests/member-fixtures.ts`
- `tests/member-list-scope.test.ts`
- `tests/memberships.test.ts`
- `tests/message-pair.test.ts`
- `tests/message-plane.test.ts`
- `tests/message-store.test.ts`
- `tests/mock-data-bootstrap.test.ts`
- `tests/mock-data-default-organization.test.ts`
- `tests/mock-data-instance-chain.test.ts`
- `tests/mock-data-objectives.test.ts`
- `tests/mock-data-pairs.test.ts`
- `tests/mock-data-records.test.ts`
- `tests/mock-data-root-admin.test.ts`
- `tests/mock-data-two-organizations.test.ts`
- `tests/mock-data-valid.test.ts`
- `tests/mock-seed.ts`
- `tests/pin-invitation-client-rehome-parity.test.ts`
- `tests/pin-invitation-write-path-parity.test.ts`
- `tests/session-holder.test.ts`
- `tests/shadow-ledger-invariants.test.ts`
- `tests/sp6-organization-switch-e2e.test.ts`
- `tests/tx-runner.test.ts`
- `tests/work-order-history-oracle.test.ts`
- `tests/workbox-inbox.test.ts`

- [ ] **Step 1: Record the leftover**

Run from the worktree:

```bash
rg -l \
  'memoryDbAdapter|MemoryStorageBackend|MemoryDbAdapter|api/db-memory' \
  -g '!docs/**' \
  -g '!api/backend-memory.ts' \
  -g '!api/db-memory.ts' \
  -g '!api/backend-buffer-tx.ts'
```

Expected: the 221 Modify paths above, one per line, and no others.
`tests/request-readers.test.ts` is absent. A path under **Do not modify**
means Task 7 is not done. Stop. Do not edit it.

- [ ] **Step 2: Apply the substitution**

In every rg path, replace the tokens. Keep each relative prefix (`./`, `../`,
`../../`, `../../../`).

Before:

```typescript
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
```

After:

```typescript
import {
    sqliteDbAdapter,
    type SqliteDbAdapter,
} from '../api/db-sqlite.ts';
```

A value-only import drops the type line. A type-only import stays `import
type` and names `SqliteDbAdapter`. `memoryDbAdapter()` becomes
`sqliteDbAdapter()`. A `MemoryDbAdapter` annotation becomes `SqliteDbAdapter`,
including a comment. Do not rewrite prose that lacks the four tokens. Leave
`memorySeedMs`.

`tests/db-table-names.test.ts` title only. Leave the assertions.

Before:

```typescript
Deno.test('MemoryDbAdapter exposes message stores', async () => {
```

After:

```typescript
Deno.test('SqliteDbAdapter exposes message stores', async () => {
```

Direct `new SqliteBackend()` is closed in a `finally`. `sqliteDbAdapter()` is
not a direct construction. Do not add `close()` at those calls.

`api/mock-data.ts`, both `rehearseMockData` and `rehearseBootstrap`. Keep each
callback body and the existing return.

Before:

```typescript
import { MemoryStorageBackend } from
    './backend-memory.ts';
```

```typescript
    const statements = await rehearse(
        new MemoryStorageBackend(),
```

After:

```typescript
import { SqliteBackend } from
    './backend-sqlite.ts';
```

```typescript
    const scratch = new SqliteBackend();
    try {
        const statements = await rehearse(
            scratch,
```

The `finally` is `await scratch.close()` and wraps that `rehearse` and its
return.

`measurements/probes/seed/rehearsal.ts` imports `SqliteBackend` from
`../../../api/backend-sqlite.ts`. `replay` keeps its depth loop:

```typescript
async function replay(): Promise<unknown> {
    const scratch = new SqliteBackend();
    try {
        return await rehearse(scratch, async (db) => {
            // depth loop unchanged
        });
    } finally {
        await scratch.close();
    }
}
```

`measurements/probes/seed/landing.ts` imports the same way. Keep the
`executeLedger` patch. `rehearsalMs` is logged later, so it is a `let` outside
the `try`. Close before the Postgres work:

```typescript
const backend = new SqliteBackend();
let rehearsalMs = 0;
try {
    const execute = backend.executeLedger.bind(backend);
    backend.executeLedger = async (attempt, rows, now, tx) => {
        // patch body unchanged
    };
    const adapter = new BackedDbAdapter(
        backend, async () => {}, async () => {}, () => {},
    );
    const rehearsalStarted = performance.now();
    await postMockDataLoad(
        adapter, { hashPassword: testHashPassword },
    );
    rehearsalMs = performance.now() - rehearsalStarted;
} finally {
    await backend.close();
}
```

`tests/tx-runner.test.ts` imports `SqliteBackend` from
`../api/backend-sqlite.ts`. Both tests construct directly. Wrap each body,
from `new SqliteBackend()` through its last assertion:

```typescript
        const backend = new SqliteBackend();
        try {
            // assertions unchanged
        } finally {
            await backend.close();
        }
```

`tests/request-readers.test.ts`: the walker flags code matching `\.request\b`,
`\.requestMessage\b`, `requestBodyOf`, `decodeRequestOperation`, or a
`['request']` / `["request"]` index, after it strips `//` comments.
`api/backend-sqlite.ts` maps the seam column the way `row.request` does in
`api/backend-postgres.ts`. Add it. Add `api/sqlite-worker.ts` only when its
own code matches. Do not add `api/ledger-statement-sqlite.ts` or
`api/schema-sqlite.ts`. Leave `api/backend-memory.ts`.

```typescript
    'api/backend-memory.ts',
    'api/backend-postgres.ts',
    'api/backend-sqlite.ts',
```

Insert `'api/sqlite-worker.ts',` on the next line only when the worker
matches.

- [ ] **Step 3: Confirm the seat**

Run the Step 1 command again.

Expected: no lines. `rg` exits 1. That is the pass. Do not run `deno`,
`./test`, `./test validate`, `./deploy`, `./bin/build`, or `./bin/measure`.

- [ ] **Step 4: Commit**

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git add -- api/mock-data.ts \
  measurements/probes/mock-data/versions.ts \
  measurements/probes/seed/landing.ts \
  measurements/probes/seed/rehearsal.ts \
  measurements/probes/seed/repoint.ts \
  measurements/probes/seed/shape.ts \
  tests/request-readers.test.ts \
  tests/adapter-parity.test.ts \
  tests/adapters-admin.test.ts \
  tests/adapters-ai-members.test.ts \
  tests/adapters-authentication.test.ts \
  tests/adapters-client-registration.test.ts \
  tests/adapters-dashboard-scoring-dedupe.test.ts \
  tests/adapters-flow-export.test.ts \
  tests/adapters-flow-mutations.test.ts \
  tests/adapters-flow-publish.test.ts \
  tests/adapters-flow-queries.test.ts \
  tests/adapters-flow-records.test.ts \
  tests/adapters-flow-stats.test.ts \
  tests/adapters-identities.test.ts \
  tests/adapters-identity-credentials.test.ts \
  tests/adapters-identity-default-organization.test.ts \
  tests/adapters-identity-providers.test.ts \
  tests/adapters-identity-roster.test.ts \
  tests/adapters-identity-token-revocations.test.ts \
  tests/adapters-members-union.test.ts \
  tests/adapters-members.test.ts \
  tests/adapters-objectives.test.ts \
  tests/adapters-organization-dedupe.test.ts \
  tests/adapters-organization-session-exchange.test.ts \
  tests/adapters-organizations.test.ts \
  tests/adapters-project-publish.test.ts \
  tests/adapters-project-scoring-validation.test.ts \
  tests/adapters-project-scoring.test.ts \
  tests/adapters-record-attributes.test.ts \
  tests/adapters-record-instances.test.ts \
  tests/adapters-record-transitions.test.ts \
  tests/adapters-records.test.ts \
  tests/adapters-session-credentials.test.ts \
  tests/adapters-session-logout.test.ts \
  tests/adapters-session-refresh.test.ts \
  tests/adapters-shared-identity.test.ts \
  tests/adapters-shared-recovery.test.ts \
  tests/adapters-shared.test.ts \
  tests/adapters-system-identity.test.ts \
  tests/adapters-work-orders.test.ts \
  tests/api-actor-from-token.test.ts \
  tests/api-ai-members.test.ts \
  tests/api-authentication-authorize.test.ts \
  tests/api-authentication-token.test.ts \
  tests/api-authz-gate.test.ts \
  tests/api-authz-per-organization.test.ts \
  tests/api-client-registration.test.ts \
  tests/api-credential-write-answer.test.ts \
  tests/api-dispatch-inversion.test.ts \
  tests/api-entity-history-routes.test.ts \
  tests/api-facade-records-write.test.ts \
  tests/api-facade-write-preconditions.test.ts \
  tests/api-fence-redaction.test.ts \
  tests/api-flat-token-organization.test.ts \
  tests/api-flow-document.test.ts \
  tests/api-flow-record-binding.test.ts \
  tests/api-flow-tags.test.ts \
  tests/api-flows-create-relations.test.ts \
  tests/api-flows-create.test.ts \
  tests/api-flows-get-reassembly.test.ts \
  tests/api-flows-save-relations.test.ts \
  tests/api-flows-undo-redo-relations.test.ts \
  tests/api-flows-verb-gaps.test.ts \
  tests/api-flows-versions-retired.test.ts \
  tests/api-foreign-id-ops.test.ts \
  tests/api-foreign-id-writes.test.ts \
  tests/api-history-ownership-fence.test.ts \
  tests/api-human-members.test.ts \
  tests/api-idea-conversion.test.ts \
  tests/api-idea-document.test.ts \
  tests/api-ideas-create.test.ts \
  tests/api-identifier-route-gate.test.ts \
  tests/api-identities-create.test.ts \
  tests/api-identities.test.ts \
  tests/api-identity-default-organization.test.ts \
  tests/api-identity-document.test.ts \
  tests/api-identity-fence.test.ts \
  tests/api-identity-organizations.test.ts \
  tests/api-identity-spine-verb-gaps.test.ts \
  tests/api-identity-token-revocations-self.test.ts \
  tests/api-instance-delete-restrict.test.ts \
  tests/api-instances-delete.test.ts \
  tests/api-instances-history.test.ts \
  tests/api-instances-patch.test.ts \
  tests/api-instances-precedence.test.ts \
  tests/api-instances-read.test.ts \
  tests/api-invitation-document.test.ts \
  tests/api-invitation-expiry.test.ts \
  tests/api-invitation-nests.test.ts \
  tests/api-invitations-fence.test.ts \
  tests/api-member-documents.test.ts \
  tests/api-member-tier.test.ts \
  tests/api-members-history.test.ts \
  tests/api-membership-liveness.test.ts \
  tests/api-memberships.test.ts \
  tests/api-nested-attributes.test.ts \
  tests/api-nested-stream.test.ts \
  tests/api-objective-document.test.ts \
  tests/api-objective-history.test.ts \
  tests/api-objective-versions.test.ts \
  tests/api-objectives-create.test.ts \
  tests/api-objectives-verb-gaps.test.ts \
  tests/api-operation-id.test.ts \
  tests/api-org-nested-product.test.ts \
  tests/api-organization-isolation.test.ts \
  tests/api-organization-member-seat.test.ts \
  tests/api-organization-memberships.test.ts \
  tests/api-organization-scoped-dispatch.test.ts \
  tests/api-patch-verb.test.ts \
  tests/api-pii-tombstone.test.ts \
  tests/api-project-document.test.ts \
  tests/api-record-attribute-document.test.ts \
  tests/api-record-attribute-restrict.test.ts \
  tests/api-record-document.test.ts \
  tests/api-record-types-composed-op.test.ts \
  tests/api-record-types-read.test.ts \
  tests/api-record-types-restrict.test.ts \
  tests/api-record-types-verb-gaps.test.ts \
  tests/api-record-types-write.test.ts \
  tests/api-records-flat-retired.test.ts \
  tests/api-records-verb-gaps.test.ts \
  tests/api-records-write.test.ts \
  tests/api-records.test.ts \
  tests/api-roster-retired.test.ts \
  tests/api-roster-verb-gaps.test.ts \
  tests/api-routes.test.ts \
  tests/api-service-members.test.ts \
  tests/api-services.test.ts \
  tests/api-shadow-ledger-tokens.test.ts \
  tests/api-slash-collections.test.ts \
  tests/api-token-exchange-revocation.test.ts \
  tests/api-token-gate.test.ts \
  tests/api-transition-legacy-cut.test.ts \
  tests/api-transition-required-exit.test.ts \
  tests/api-transport-unauthorized.test.ts \
  tests/api-unauthenticated-route-ordering.test.ts \
  tests/api-versions-etag.test.ts \
  tests/api-work-order-binding.test.ts \
  tests/api-work-order-claim.test.ts \
  tests/api-work-order-document.test.ts \
  tests/api-work-order-history-shapes.test.ts \
  tests/api-work-order-history.test.ts \
  tests/api-work-order-release.test.ts \
  tests/api-work-order-transition.test.ts \
  tests/api-work-order-versions.test.ts \
  tests/api-work-orders-create.test.ts \
  tests/api-work-orders-get-class.test.ts \
  tests/api-work-orders-verb-gaps.test.ts \
  tests/api-write-status.test.ts \
  tests/api.test.ts \
  tests/browser/fixtures.ts \
  tests/channels.test.ts \
  tests/client-instance.test.ts \
  tests/command-palette-init.test.ts \
  tests/context-fixtures.ts \
  tests/credential-surfacing.test.ts \
  tests/db-table-names.test.ts \
  tests/default-organization-precedence.test.ts \
  tests/derive-client-registration.test.ts \
  tests/derive-flows.test.ts \
  tests/derive-ideas.test.ts \
  tests/derive-invitation-lifecycle-for.test.ts \
  tests/derive-invitation-op-state.test.ts \
  tests/derive-organizations.test.ts \
  tests/derive-projects.test.ts \
  tests/derive-record-instances.test.ts \
  tests/derive-states-union.test.ts \
  tests/derive-states-work-orders.test.ts \
  tests/document-family.test.ts \
  tests/drift-flows.test.ts \
  tests/drift-ideas.test.ts \
  tests/drift-identities.test.ts \
  tests/drift-identity-tokens.test.ts \
  tests/drift-objectives.test.ts \
  tests/drift-organizations.test.ts \
  tests/drift-phase15-cores-parity.test.ts \
  tests/drift-projects.test.ts \
  tests/drift-records.test.ts \
  tests/drift-roster.test.ts \
  tests/drift-state-field-values.test.ts \
  tests/drift-states.test.ts \
  tests/drift-work-orders.test.ts \
  tests/flow-designer-open.test.ts \
  tests/flow-operations.test.ts \
  tests/flow-stats-subscribe.test.ts \
  tests/head-reads-collections.test.ts \
  tests/head-reads-versions.test.ts \
  tests/http-server.test.ts \
  tests/http-static-directory-index.test.ts \
  tests/http-throttle.test.ts \
  tests/ideas-empty-reinit-error.test.ts \
  tests/ideas-empty-subscribe.test.ts \
  tests/member-fixtures.ts \
  tests/member-list-scope.test.ts \
  tests/memberships.test.ts \
  tests/message-pair.test.ts \
  tests/message-plane.test.ts \
  tests/message-store.test.ts \
  tests/mock-data-bootstrap.test.ts \
  tests/mock-data-default-organization.test.ts \
  tests/mock-data-instance-chain.test.ts \
  tests/mock-data-objectives.test.ts \
  tests/mock-data-pairs.test.ts \
  tests/mock-data-records.test.ts \
  tests/mock-data-root-admin.test.ts \
  tests/mock-data-two-organizations.test.ts \
  tests/mock-data-valid.test.ts \
  tests/mock-seed.ts \
  tests/pin-invitation-client-rehome-parity.test.ts \
  tests/pin-invitation-write-path-parity.test.ts \
  tests/session-holder.test.ts \
  tests/shadow-ledger-invariants.test.ts \
  tests/sp6-organization-switch-e2e.test.ts \
  tests/tx-runner.test.ts \
  tests/work-order-history-oracle.test.ts \
  tests/workbox-inbox.test.ts
git commit -m "$(cat <<'EOF'
Seat the suite on SqliteBackend

Co-Authored-By: Grok 4.7 <noreply@x.ai>
EOF
)"
popd
```

Do not push. Do not change git config. Do not run deno.

---

### Task 9: Remove the memory storage backend

**Depends on:** Task 8. **Unblocks:** Task 10.

**Files:**
- Create: `tests/no-memory-backend.test.ts`
- Delete: `api/backend-memory.ts`
- Delete: `api/db-memory.ts`
- Delete: `api/backend-buffer-tx.ts`
- Delete: `api/store-serializer.ts` only when Step 3
  says it has no other importer
- Modify: `tests/request-readers.test.ts` (the
  `EXCLUDED` set)
- Modify: `tests/db-keyed-read-coverage.test.ts`
  (the comment above the test, only)
- Modify: `api/db.ts` (delete `uniqueColumns` only
  when Step 3 says so)

**Interfaces:**
- Consumes: Task 8. After it, no file outside the
  three memory modules imports `db-memory` or
  `backend-memory`. `classifyStatement` still lives
  in `shared/ledger-statement.ts`. Task 8 may have
  added `api/backend-sqlite.ts` and
  `api/sqlite-worker.ts` to the request-readers
  exclusion set.
- Produces: those three modules are gone. The new
  source test fails if they exist or if a live tree
  imports either module name. `docs/` stays
  historical. Comment-only mentions are Task 10.

Do not delete `classifyStatement` or
`shared/ledger-statement.ts`. Do not edit
`SCHEMA.md`, `TODO.md`, `AGENTS.md`, `TEST-PLAN.md`,
`API.md`, `ARCHITECTURE.md`,
`measurements/probes/README.md`, or
`api/mock-data/seed-kit.ts`. A comment that only
names a deleted file is Task 10. Do not rewire a
caller. If Step 3 finds one outside the memory
modules, stop. Do not commit.

- [ ] **Step 1: Write the failing test**

Create `tests/no-memory-backend.test.ts` with this
exact text. Existence is asserted before the import
walk, so the red run names the three files and does
not list importers. The walk matches static
`from`, side-effect `import "…"`, and dynamic
`import()`, and it skips a comment line. It does
not treat the exclusion string in
`tests/request-readers.test.ts` as an import.
`docs/` is not a root.

```typescript
import { assertEquals } from '@std/assert';

// The memory seat is gone. These three modules must not
// exist, and nothing under the live trees may import the
// two module names. docs/ is history and is not walked.
// Existence is asserted first so a red run names the files.
const GONE = [
    'api/backend-memory.ts',
    'api/db-memory.ts',
    'api/backend-buffer-tx.ts',
];
const TREES = [
    'api',
    'server',
    'tests',
    'measurements',
    'web-app',
];
const SPECIFIER = new RegExp(
    String.raw`(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)`
        + String.raw`(['"])([^'"\n]+)\1`,
    'g',
);

function exists(path: string): boolean {
    try {
        Deno.statSync(path);
        return true;
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return false;
        }
        throw error;
    }
}

function isComment(source: string, index: number): boolean {
    const lineStart = source.lastIndexOf('\n', index) + 1;
    const lead = source.slice(lineStart, index).trimStart();
    return lead.startsWith('//') || lead.startsWith('*');
}

function walkFiles(root: string): string[] {
    const files: string[] = [];
    for (const entry of Deno.readDirSync(root)) {
        const path = root + '/' + entry.name;
        if (entry.isDirectory) {
            files.push(...walkFiles(path));
        } else if (entry.isFile) {
            files.push(path);
        }
    }
    return files;
}

function memoryImport(specifier: string): boolean {
    return specifier.includes('db-memory')
        || specifier.includes('backend-memory');
}

function importers(): string[] {
    const hits: string[] = [];
    for (const root of TREES) {
        for (const file of walkFiles(root)) {
            const source = Deno.readTextFileSync(file);
            for (const match of source.matchAll(SPECIFIER)) {
                const index = match.index;
                if (index === undefined) continue;
                if (isComment(source, index)) continue;
                const specifier = match[2];
                if (specifier === undefined) continue;
                if (!memoryImport(specifier)) continue;
                const line = source.slice(0, index)
                    .split('\n').length;
                hits.push(file + ':' + String(line));
            }
        }
    }
    return hits.sort();
}

Deno.test('the memory storage backend is gone', () => {
    const present = GONE.filter((path) => exists(path));
    assertEquals(present, []);
    assertEquals(importers(), []);
});
```

- [ ] **Step 2: Run the test to verify it fails**

From the worktree root:

```bash
export DENO_DIR="$TMPDIR/deno-dir"
export JWT_HMAC_SIGNING_KEY="${JWT_HMAC_SIGNING_KEY:-test-hmac-signing-key}"
ALLOW_RUN=deno,./bin/serve,./deploy,sh,./test
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-wipe"
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-seed"
ALLOW_RUN="$ALLOW_RUN,./bin/measure"
TZ=UTC deno test --frozen --no-check \
    --sanitize-ops --sanitize-resources \
    --allow-env --allow-read --allow-write --allow-net \
    --allow-run="$ALLOW_RUN" \
    --preload ./tests/hmac-test-key.ts \
    --preload ./tests/local-storage-stub.ts \
    --preload ./tests/session-storage-stub.ts \
    --preload ./tests/worker-name-prefix.ts \
    --parallel \
    tests/no-memory-backend.test.ts
```

Expected: FAIL, exit non-zero. The `assertEquals`
diff lists `api/backend-memory.ts`,
`api/db-memory.ts`, and `api/backend-buffer-tx.ts`
against `[]`. The import assertion does not run.
If the failure is an import list instead, the three
files are already gone. Stop and do not commit.

- [ ] **Step 3: Confirm importers, then decide the two maybes**

Run these from the worktree root before deleting
anything. An importer is a non-comment `from` or
`import(` whose specifier contains `db-memory` or
`backend-memory`. Ignore hits inside the three
memory modules, inside the new test, and the
exclusion string in `tests/request-readers.test.ts`.
Markdown and `docs/` are not importers.

```bash
rg -n -g '!docs/**' -g '!*.md' \
    -e 'db-memory' -e 'backend-memory' \
    api server tests measurements web-app \
    client shared
rg -n -g '!docs/**' -g '!*.md' store-serializer \
    api server tests measurements web-app \
    client shared
rg -n -g '!docs/**' uniqueColumns \
    api server tests measurements web-app \
    client shared
```

Outside-importer gate. On the tree before Task 8,
`api/mock-data.ts`, most of `tests/`, and
`measurements/probes/**` import the memory modules.
Task 8 removes those. If any importer remains
outside `api/backend-memory.ts`, `api/db-memory.ts`,
and `api/backend-buffer-tx.ts`, stop. Do not delete
the modules. Do not commit. Report the paths.

`store-serializer`. Before this task the only
TypeScript importer is `api/backend-memory.ts`
(`createSerializer` from `./store-serializer.ts`).
`TODO.md` and historical specs name the file. Those
are not importers. If the rg hits are only
`api/store-serializer.ts` and
`api/backend-memory.ts`, delete
`api/store-serializer.ts` in Step 4. If any other
file imports it, do not delete it. Name that
importer and continue with the three modules.

`uniqueColumns`. Before this task the only caller
is `api/backend-buffer-tx.ts`. The definition is
`api/db.ts`. No file under `tests/` contains the
identifier `uniqueColumns`.
`tests/db-keyed-read-coverage.test.ts` says
"unique-column manifest" and does not name the
function. Docs under `docs/` are not tests. If the
only caller is the memory backend and no test
contains `uniqueColumns`, delete the function in
Step 7. If any other `.ts` caller exists, or any
test contains `uniqueColumns`, leave the function.
Do not delete `indexColumn`. Its only call is
inside `uniqueColumns`, and after that function
goes it has no caller. This task leaves it.
Leave `TableIndexSpec` and `TABLE_INDEXES`.

- [ ] **Step 4: Delete the memory modules**

Delete these three files:

- `api/backend-memory.ts`
- `api/db-memory.ts`
- `api/backend-buffer-tx.ts`

Also delete `api/store-serializer.ts` when Step 3
said to. Do not delete anything else in this step.

- [ ] **Step 5: Drop the memory path from request-readers**

In `tests/request-readers.test.ts`, remove the
line `'api/backend-memory.ts',`. Keep
`'api/backend-sqlite.ts'` and
`'api/sqlite-worker.ts'` when Task 8 added them.
If either is missing, add it. Do not drop any other
path Task 8 added. Do not add a path that is not
already in the file, except those two.

When Task 8 added only those two sqlite paths, the
set is this. Re-add any other pre-existing path
after `'api/sqlite-worker.ts'`, one per line.

```typescript
const EXCLUDED: ReadonlySet<string> = new Set([
    'api/message-pair.ts',
    'api/message-form.ts',
    'api/backend-sqlite.ts',
    'api/sqlite-worker.ts',
    'api/backend-postgres.ts',
    'api/ledger-statement-sql.ts',
    'api/schema-postgres.ts',
    'api/validators.ts',
    'shared/ledger-statement.ts',
    'shared/http-message/credentials.ts',
    'shared/types.ts',
]);
```

- [ ] **Step 6: Retire the memory manifest comment**

`tests/db-keyed-read-coverage.test.ts` still
describes the memory unique-column manifest. It
names no file. Replace that comment so it does not
name a deleted module. Leave the import and the
test body. If those four lines are already gone,
skip this step.

Replace:

```typescript
// TABLE_INDEXES is the memory backend's unique-
// column manifest and the SVG's secondary-index list; the
// seam's reads are typed, so no column-literal manifest is
// needed.
```

with:

```typescript
// TABLE_INDEXES is the SVG's secondary-index list; the
// seam's reads are typed, so no column-literal manifest is
// needed.
```

- [ ] **Step 7: Delete `uniqueColumns` when Step 3 said so**

In `api/db.ts`, delete this block and no other
lines. The em dash on the second comment line is
part of the block. Leave one blank line between
`indexColumn` and the `TABLE_INDEXES` comment.

```typescript
// The columns a table declares unique, in TABLE_INDEXES
// order — consumed by the memory backend's pre-buffer
// scan.
export function uniqueColumns(
    table: string,
): readonly string[] {
    return (TABLE_INDEXES[table] ?? [])
        .filter((spec) => typeof spec !== 'string')
        .map((spec) => indexColumn(spec));
}
```

If Step 3 said to keep `uniqueColumns`, skip this
step. Do not rewrite its comment.

- [ ] **Step 8: Run the tests to verify they pass**

Same env, flags, preloads, and `--parallel` as
Step 2. Pass the new file and
`tests/request-readers.test.ts`. Also pass
`tests/db-keyed-read-coverage.test.ts` when
Step 6 edited it.

```bash
export DENO_DIR="$TMPDIR/deno-dir"
export JWT_HMAC_SIGNING_KEY="${JWT_HMAC_SIGNING_KEY:-test-hmac-signing-key}"
ALLOW_RUN=deno,./bin/serve,./deploy,sh,./test
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-wipe"
ALLOW_RUN="$ALLOW_RUN,./bin/postgres-seed"
ALLOW_RUN="$ALLOW_RUN,./bin/measure"
TZ=UTC deno test --frozen --no-check \
    --sanitize-ops --sanitize-resources \
    --allow-env --allow-read --allow-write --allow-net \
    --allow-run="$ALLOW_RUN" \
    --preload ./tests/hmac-test-key.ts \
    --preload ./tests/local-storage-stub.ts \
    --preload ./tests/session-storage-stub.ts \
    --preload ./tests/worker-name-prefix.ts \
    --parallel \
    tests/no-memory-backend.test.ts \
    tests/request-readers.test.ts \
    tests/db-keyed-read-coverage.test.ts
```

Expected: exit 0. If the new test reports an
importer, Task 8 is incomplete. Restore nothing
by hand and do not commit. Report the paths.

- [ ] **Step 9: Commit**

Do not push. Do not change git config. Stage only
these paths. `git add -A` on a deleted path stages
the deletion. Omit `api/store-serializer.ts` when
Step 3 kept it. Omit `api/db.ts` when Step 7 did
not edit it. Omit
`tests/db-keyed-read-coverage.test.ts` when
Step 6 did not edit it.

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git add -A -- \
    tests/no-memory-backend.test.ts \
    tests/request-readers.test.ts \
    tests/db-keyed-read-coverage.test.ts \
    api/backend-memory.ts \
    api/db-memory.ts \
    api/backend-buffer-tx.ts \
    api/store-serializer.ts \
    api/db.ts
git commit -m "$(cat <<'EOF'
Remove the memory storage backend

Co-Authored-By: Grok 4.7 <noreply@x.ai>
EOF
)"
popd
```

---

### Task 10: Name the SQLite seat in living docs

**Depends on:** Task 9. **Unblocks:** nothing.

**Files:**
- Modify: `SCHEMA.md` (the map sentence after `fa_message_pairs`; the
  `./bin/postgres-seed` rehearsal sentence)
- Modify: `AGENTS.md` (suite comments; `tests/` memory; `### node:crypto
  scrypt`; the rehearsal and serializer sentences)
- Modify: `TEST-PLAN.md` (AT5 only)
- Modify: `measurements/probes/README.md` (the memory-backend lines)
- Modify: `TODO.md` (two Later-work bullets deleted; the rehearsal-cache
  bullet reworded)
- Modify: `ARCHITECTURE.md` (`./test` and `getDbAdapter()`)
- Modify: `api/mock-data/seed-kit.ts` (the `humanMemberPoolsByOrganization`
  comment)
- Modify: `api/db.ts` (three comments)
- Modify: `api/storage-serialize.ts` (header)
- Modify: `api/ledger-seed.ts` (header, and the `#refuseWhileOpen` comment)
- Modify: `api/mock-data.ts` (the rehearse comment only)

**Interfaces:**
- Consumes: `SqliteBackend` is the in-process seat. `api/sqlite-worker.ts`
  imports `node:sqlite` and `node:crypto`. `getAll` order is `response_at`,
  then `id`. `api/store-serializer.ts` is gone. Production `serve`, seed
  landing, and wipe stay Postgres. `classifyStatement` stays.
- Produces: nothing.

There is no new test. Do not run `./test`, `./test validate`, `./deploy`,
`./bin/build`, `./bin/measure`, seed, or wipe. Do not edit `README.md`,
`API.md`, `server/boot.ts`, Postgres SQL, `docs/superpowers/specs/`, or the
SQLite spec. Do not recreate `api/store-serializer.ts`. Do not describe a
promise-chain serializer. Match quoted text, not the pre-Task-9 line numbers.
If quoted text is already gone, stop and report it.

- [ ] **Step 1: Record the current hits**

Run this from the worktree. Matches exist. Save the output.

```bash
rg -n -e 'memory backend' -e 'MemoryStorageBackend' -- \
    SCHEMA.md AGENTS.md TEST-PLAN.md \
    measurements/probes/README.md TODO.md \
    ARCHITECTURE.md \
    api/mock-data/seed-kit.ts api/db.ts \
    api/storage-serialize.ts api/ledger-seed.ts \
    api/mock-data.ts
```

If `api/mock-data.ts` still imports `MemoryStorageBackend` or still says `new
MemoryStorageBackend()`, stop. That call site is Task 9. This task changes
only the rehearse comment in that file.

- [ ] **Step 2: Paste the replacements**

`SCHEMA.md`. Replace the two sentences that begin `The memory backend` with:

```
The product table stays Postgres. `SqliteBackend` holds
the same rows in SQLite, not in an in-process map.
`fa_message_pairs_body_entry` is SQLite's stand-in for
the GIN, not a second product table. Postgres keeps
`fa_message_body_json` GIN `jsonb_path_ops`.
```

In the `./bin/postgres-seed` paragraph, replace only:

`rehearses the seed on scratch memory, then lands the DDL,`

with:

`rehearses the seed on a scratch SQLite backend, then lands the DDL,`

Leave the rest of that paragraph. Landing stays Postgres.

`AGENTS.md`. In the command block, replace only these two comments:

```
./test                 # SQLite suite
```

```
./test browser         # AT5; Chrome, in-process SQLite
```

In Where things live, replace the `tests/` bullet's parenthetical so the
bullet reads:

```
- `tests/` — `Deno.test` (SQLite; `tests/tz/` TZ pass);
```

Leave the `localStorage` sentence that says `in-memory fake`. It is the Web
Storage stub, not this seat.

Replace the whole `### node:crypto scrypt` section, from that heading through
`its files still import `node:test`.`, with:

```
### node:crypto scrypt

`api/sqlite-worker.ts` imports `node:sqlite` and
`node:crypto`. `server/scrypt-hash.ts` imports
`node:crypto` for scrypt, and scrypt stays the
credential hash. A Deno or `@std` scrypt landing
retires the scrypt import, not the algorithm:
credentials written since the scrypt cutover read
`$scrypt$ln=17,r=8,p=1$…`, so scrypt verification
must outlive the swap. Older `$pbkdf2-sha256$`
secrets still exist and rehash on login
(`api/authentication.ts:1544`).
`shared/password-hash.ts` dispatches on the PHC
algo-id, so a second algorithm can take new
passwords without touching the old ones.

Anchor the specifier on its quote, and match `process` as a
word — `process\.` cannot see `process?.`:

```bash
grep -rnE "['\"]node:|\bprocess\b" web-app/app/*.ts \
    server/ api/ shared/
```

`api/access-token.ts:31` and `:35` type the Node-compat
`process` global and then read it through optional
chaining (`runtime.process?.env?.[…]`) — a real reader
that the narrower `process\.` pattern silently clears,
leaving a false all-clear. The English word `process`
also matches, including the page keyword string
`'flow, process,'` at `web-app/app/page-registry.ts:177`.

Dropping the quote anchor adds nine more non-specifier hits:
`node: GraphNode`, a domain property name, in `flow-graph.ts`
(×3), `flow-operations.ts` (×3), `mermaid-generate.ts`, and
`api/types.ts`, plus the comment naming `node:crypto` at
`server/scrypt-hash.ts:2`. The identifier is right and the
pattern is wrong. `tests/` is outside the sweep on purpose:
its files still import `node:test`.
```

Read `api/sqlite-worker.ts` before pasting that section. Both imports are
already there. If either import is absent, stop and report the import lines.
Do not write a new grep line count. Do not edit the later "One type universe"
paragraph.

Replace the seed-rehearsal sentence and the serializer sentence so the end of
`### Transaction bodies await only row ops` reads:

```
The seed's rehearsal is the one exception: it holds a
transaction on its scratch SQLite backend for its
whole run, on an instance nothing else uses, so the
ops' validators and hashes run inside it.
A transaction holds its pooled connection and the row
locks it takes — its organization's genesis row, FOR
SHARE in a flow write and FOR UPDATE in a roster write
— for its whole body. On the SQLite seat one writer
holds the file until commit, so a long write body
stalls other writes. There is no JavaScript serializer.
```

`TEST-PLAN.md`. In AT5 only, replace:

```
  on the memory backend, one Chrome browser context per
```

with:

```
  on this SQLite backend, one Chrome browser context per
```

Do not retitle any other `in-memory` line. Those name the access token or the
undo stack.

`measurements/probes/README.md`. Replace `memory backend` with `SQLite
backend` in this file (three hits: the mock-data run line, `shape.ts`, and the
scratch seat in `landing.ts`). In the `rehearsal.ts` bullet, replace `memory
seed` with `SQLite seed`. Leave `repoint.ts` and every Postgres sentence. The
resulting lines are:

```
Run from the repository root under the SQLite backend.
```

```
- `shape.ts` — the seed on the SQLite backend: pairs by
```

```
  mock-data seed on a scratch SQLite backend, record each
```

```
  SQLite seed, medians of seven; with
```

`TODO.md`. Delete the whole Later-work bullet that begins `The memory
backend's sort coerces` and cites `byResponseAtThenId`. Delete the whole
Later-work bullet that begins `The memory backend copies its whole table` and
cites `const copy = [...this.#rows]`. Do not delete the bullets on either side
of those two.

In the rehearsal-cache bullet that begins `One rehearsal per test process`,
replace only `fresh memory` with `fresh SQLite`, so the line reads:

```
  is a pure function of the rehearsal, and fresh SQLite
```

Leave the rest of that bullet, including `a memory landing measured 130 ms`
and `a memory seed 851 ms`. Those are the recorded figure names. Leave every
other TODO citation, including ones that name `backend-memory.ts` or still say
`memory backend`.

`ARCHITECTURE.md`. Two words, same width. The product path stays Postgres.

```
handlers (Deno over Postgres on the product path; SQLite
```

```
`getDbAdapter()` over SQLite, behind
```

`api/mock-data/seed-kit.ts`. Replace the comment above
`humanMemberPoolsByOrganization` with:

```
// The STARK/org-2 human pools an objective revision's author is
// drawn from — a PURE reconstruction of the same pools
// postMockDataLoadIn's in-tx `humansByOrganization` (still used,
// unchanged, for the project_objective_baseline/actual-score
// deferral) derives by reading the memberships it just wrote
// back from the open transaction. Pass 1 forms an objective's
// pair before any transaction opens, so it has nothing to read
// back; this computes the identical pool straight from the
// seed's own membership assignment (member -> assignOrganization
// (index), 'XXZruirZyAOoRpNxaDnpSA' -> both
// organizations — see postMockDataLoadIn's
// membership Promise.all) instead of a DB round trip.
//
// The function does not read `getAll`. `getAll` is
// `response_at` then `id`. The two pools agree because
// both follow the seed's membership assignment.
// tests/mock-data-pairs.test.ts spot-checks a seeded
// objective's pair-embedded member_id against the
// written revision row, so a reordered membership
// Promise.all fails there instead of silently.
```

`api/db.ts`. Replace the three comments with:

```
// A unique-column collision on a declared unique column.
// No table declares one today. handleRequest maps it
// to 412. SQLite's unique indexes are SQL constraints.
```

```
// The row-granular handle over one transaction. Postgres
// fulfills it with a native transaction. SQLite does too
// (`BEGIN` or `BEGIN IMMEDIATE` on its worker).
```

```
// The columns a table declares unique, in TABLE_INDEXES
// order. No table declares one today. The SQLite seat
// does not scan these before a write.
```

Leave the `getById` absence sentence under the `Tx` comment.

`api/storage-serialize.ts`. Replace the header with:

```
// Storage-edge serialization shared by both backends.
// The NOT NULL gate lives here so both Postgres and
// SQLite reject null/undefined fields identically — so
// the in-process backend cannot lie about what the
// production gate enforces.
```

`api/ledger-seed.ts`. Replace the header with:

```
// The seed beneath the adapter: rehearse the live ops on
// a scratch SQLite backend, plan the recorded rows by
// depth, and land them on Postgres in one transaction.
```

Replace the `#refuseWhileOpen` comment (it still names the scratch serializer;
that file is gone) with:

```
    // Each of the three throws while the rehearsal holds
    // the scratch SQLite writer, so a caller crashes
    // instead of waiting out the reserved lock.
```

`api/mock-data.ts`. Replace only the rehearse comment with:

```
// Hash, form, and rehearse (Sequence, steps 1 to 3). The
// live ops run on a scratch SQLite backend; nothing
// touches the target.
```

Leave the `in-memory person list` comment. Do not edit imports or
constructors.

- [ ] **Step 3: Confirm the seat name and the two deletions**

Run the same `rg` as Step 1.

Expected: no matches in `SCHEMA.md`, `AGENTS.md`, `TEST-PLAN.md`,
`measurements/probes/README.md`, `ARCHITECTURE.md`,
`api/mock-data/seed-kit.ts`, `api/db.ts`, `api/storage-serialize.ts`,
`api/ledger-seed.ts`, or `api/mock-data.ts`.

`TODO.md` still matches, and only these three later-work lines. Do not edit
them:

```
The memory backend hides
```

```
on the memory backend's write path alone
```

```
throughput through the memory backend is not a load test
```

Any other match fails the step.

Read `TODO.md` and confirm both retired bullets are gone, and the bullet `One
rehearsal per test process` remains and says `fresh SQLite`.

Also confirm these reads: `AGENTS.md` says `SQLite suite`, `in-process
SQLite`, and `Deno.test` `(SQLite;`, and still says `in-memory fake` in the
`localStorage` sentence. AT5 says `on this SQLite backend`. No new test, and
no `./test`.

- [ ] **Step 4: Commit**

Other dirty paths belong to an earlier task. Stop if any exist. Do not change
git config. Do not push.

```bash
pushd /Users/tmornini/code/fusion-angle/.worktrees/sqlite-backend
git diff --stat
git add -- SCHEMA.md AGENTS.md TEST-PLAN.md \
    measurements/probes/README.md TODO.md \
    ARCHITECTURE.md api/mock-data/seed-kit.ts \
    api/db.ts api/storage-serialize.ts \
    api/ledger-seed.ts api/mock-data.ts
git commit -m "$(cat <<'EOF'
Name the SQLite seat in living docs

Co-Authored-By: Grok 4.7 <noreply@x.ai>
EOF
)"
git status
git log -1 --format='%s%n%n%b'
popd
```

Expected subject: `Name the SQLite seat in living docs`. Expected trailer:
`Co-Authored-By: Grok 4.7 <noreply@x.ai>`. No other body. Working tree clean
aside from files this task does not own.
