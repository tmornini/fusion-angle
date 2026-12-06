# Rotate the owner and api logins' passwords Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** `./bin/render-rotate-passwords TOKEN --commit SHA`
runs `bin/render-rotate-passwords.ts` as one Render job on
OWNER, which signs in as the owner login and, in one
transaction, sets new SCRAM verifiers on the owner login
and (as `fa_owner`) the api login, leaving the ledger
untouched. Then TODO.md's item closes.

**Architecture:** The host step's module
(`bin/render-host-step.ts`) opens its SCRAM, login, quoting,
connection, step, and error-line parts as exports, and the
rotation program imports them from its sibling file — in
`bin/` and in the image's `./host/` alike — so there is one
implementation. Each program keeps a closed set of its own
refusal texts. The gun is the host step's gun in shape,
built on `bin/postgres-lib`. Oracles: a Postgres file on a
Render-shaped host, and the memory suite for the pure
parts, the error line, the gun under the fail-closed
tools, and the image.

**Tech Stack:** Deno 2.9.8, bash, postgres.js 4.1.1
(`npm:postgres`), Postgres 18.7 (compose), the Render CLI
(stubbed on `PATH` in tests), `@std/assert`.

**Spec:** `docs/superpowers/specs/rotate-login-passwords-design.md`,
approved by the operator on 2026-12-06. Executors read the
spec and this plan, and do not reopen its Decisions.

## The task graph

```
T1  Open the host step's parts for reuse        (none)
T2  The rotation program's pure parts           T1
T3  The rotation's run and its Postgres oracle   T2
T4  The image carries the rotation program      T3
T5  The rotation gun and its registrations      T3, T4
T6  Document the rotation                       T5
T7  Whole-branch review and its fixes           T6
T8  Close the TODO item and the seam            T7
T9  Squash and gate                             T8
```

Ready at any moment: the lowest-numbered task whose
dependencies are all committed and reviewed.
**One writer at a time.** AGENTS.md allows one worker per
worktree, every `./bin/test` form refuses a dirty tree, and
under the sandbox two scripts in one tree can refuse each
other (`?? sh-thd-…`). So no two tasks that write files run
at once, whatever the graph allows: the graph orders the
work, it does not license parallel writers. Parallelism is
for read-only work only: a task's review may run while
nothing else writes.

| Task | Agent | Review |
|---|---|---|
| T1 | `architect` | `planner`: spec + quality; host step lines byte-identical |
| T2 | `planner` | `planner`: spec + quality; the closed refusal set |
| T3 | `architect` | fresh `architect`: security (II), atomicity (X), the 28P01 catch |
| T4 | `coder` | `coder`: scoped re-read of the Dockerfile diff and its pins |
| T5 | `planner` | `planner`: spec + quality; every registration |
| T6 | `coder` | `planner`: docs against the code as built |
| T7 | `architect` reviews; `planner` fixes | the fixes: `planner` |
| T8 | `coder` | `coder`: TODO.md `## Close protocol` |
| T9 | coordinator | none: the gates are the review |

## Execution ground

- **Every task brief is whole.** The executing planner
  hands each task's agent, verbatim: this Execution
  ground, Global Constraints, and Names this plan fixes;
  the task itself; and each Review Focus line the task
  cites. A task's agent sees nothing else of this plan.
- Worktree:
  `/Users/tmornini/code/fusion-angle/.worktrees/rotate-login-passwords`,
  branch `rotate-login-passwords`. `cd` there in every
  command; never touch the main checkout.
- The spec: `docs/superpowers/specs/rotate-login-passwords-design.md`.
  This plan: `docs/superpowers/plans/rotate-login-passwords.md`.
  Every task and every reviewer reads the spec; T7's
  reviewer reads both.
- No task creates a worktree, rebases (T9 alone, when
  master moved), merges, pushes, or force-pushes. No Agent
  dispatch passes `isolation`.
- Never run `./bin/deploy --render`,
  `./bin/render-host-step`, or `./bin/render-rotate-passwords`
  against Render; never call the real `render` CLI; never
  touch a live database. Docker runs only inside
  `./bin/test postgres` (T1, T3, T7, T9).
- Before any `deno` or `./bin/test` command, in the same
  Bash call:
  `export DENO_DIR="$TMPDIR/deno-dir" FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"`.
- `git add` and `git commit` fail in this worktree under
  the sandbox (`index.lock: Operation not permitted`).
  Rerun that one git command with the sandbox disabled;
  nothing else needs it.
- **The edit loop** (asks nothing of the tree; run it on
  one file, red and green):

  ```bash
  TZ=UTC deno test --frozen --no-check \
      --sanitize-ops --sanitize-resources \
      --allow-env --allow-read --allow-write --allow-net \
      --allow-run \
      --preload ./tests/hmac-test-key.ts \
      --preload ./tests/local-storage-stub.ts \
      --preload ./tests/session-storage-stub.ts \
      --preload ./tests/worker-name-prefix.ts \
      tests/NAME.test.ts
  ```

  `--no-check` hides type errors, so a task also runs
  `deno check --frozen tests/NAME.test.ts` before it
  commits.
- **Red first.** Each task writes its tests, runs them,
  and sees them fail for the reason named, before any
  product code. Capture that run to
  `$TMPDIR/rotate-login-passwords/task<N>-red.log`.
- **Commit, then gate.** Every `./bin/test` form refuses a
  dirty tree. So: commit, then run
  `./bin/test validate --syntax` (exit 0) and, where the
  task names them, `./bin/test lint`, `./bin/test`, and
  `./bin/test postgres`; fix a failure with
  `git commit --amend --no-edit`. `./bin/test validate`
  (Layer 1) runs once, in T9.

## Global Constraints

- 78-character lines in every file `./bin/test lint`
  lints (the `bin/test` list, `tests/`, not `.md`).
  Four-space indent.
- Commit subject: one line, about 50 characters,
  present-tense imperative, no body, then a blank line and
  the `Co-Authored-By:` trailer the committing agent's own
  harness names (never a model name copied from this
  plan or from another agent).
- One concern per commit. Never a move or rename together
  with a content change.
- No password, URL, or verifier in a log line, an argv, an
  error message, an assertion message, or a default. A
  refusal names a variable, never a value, and an error
  line prints a message only when it is one of its
  program's closed set of refusal texts. Tests generate
  every password per run and name only `.invalid` hosts
  or `127.0.0.1:1` in the memory suite. Where a test
  compares verifiers it asserts a boolean, so a failure
  prints none.
- The sign-in fallback handles SQLSTATE `28P01` from the
  first sign-in and nothing else: one `catch`, around one
  call (Greedy Catch, Swallowed Failures).
- The job creates, drops, and grants no role (Decision 9).
- The gun deploys OWNER alone, creates no deploy of WEB,
  and never restarts anything (Decision 7).
- No product export that only a test calls, beyond the
  host step's precedent (`readHostStepInputs`, `loginOf`,
  `hostStepStatements`, `errorLineOf` each have a twin
  here), and `rotatePasswords`, which the spec requires
  the Postgres test to run.
- No `node`, `npm`, or `npx`; no default parameter values;
  `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, and
  `verbatimModuleSyntax` hold (no enum, no namespace, no
  parameter property).
- Prose says "operator", never bare "admin". `grant` is a
  verb.
- Commandments touched: I Reliability (a half-rotated pair
  is an outage), II Security, VII Idempotency (a rerun
  finishes the rotation), X Atomicity (both logins, one
  transaction), VIII Simplicity. Abominations risked: a
  secret in a log or the process list; Unbidden Helper
  Code and Premature Generalization (no rotation
  framework); Swallowed Failures and the Greedy Catch;
  Default Values; Test Weakening — no existing assertion
  is loosened, moved, or deleted by any task.

## Names this plan fixes

| Thing | Value |
|---|---|
| Program | `bin/render-rotate-passwords.ts`, in the image `./host/render-rotate-passwords.ts` |
| Gun | `bin/render-rotate-passwords` (mode 100755) |
| Inputs | `FA_POSTGRES_OWNER_URL`, `FA_POSTGRES_PREVIOUS_OWNER_URL`, `FA_POSTGRES_API_URL`, read and refused in that order |
| Program name | `rotation`: its fallback text, and every `StepFailure` message under it, is `rotation failed` (the host step's stays `host step failed`) |
| URL-pair refusal | `FA_POSTGRES_PREVIOUS_OWNER_URL differs from FA_POSTGRES_OWNER_URL beyond its password` |
| The rotation's refusal set | the host step's six texts for each of the three inputs, plus the URL-pair refusal; nothing else |
| Api proof's message | `FA_POSTGRES_API_URL login is no fa_api member that can log in` (a Postgres error, `P0001`) |
| Steps, in order | `sign in`, `api proof`, `owner password`, `owner session`, `api password`, `commit`; failures may also name `inputs`, `owner verifier`, `api verifier`, `connect`, `close`, `rotation` |
| `INVALID_PASSWORD` | `'28P01'`, the one SQLSTATE the fallback takes |
| Job label | `rotate-passwords` (so `Error: rotate-passwords job <id> failed`) |
| Gun constants | `ROTATE_PASSWORDS_TIMEOUT_SEC=180`, `ROTATE_PASSWORDS_COMMIT_MARK='"step":"commit"'`, `ROTATE_PASSWORDS_START` |
| Rotated line (stderr) | `Both passwords are rotated: on WEB, Save and deploy the new FA_POSTGRES_API_URL now` |
| Memory test file | `tests/render-rotate-passwords.test.ts` |
| Postgres test file | `tests/pg-render-rotate-passwords.test.ts` |

The start command, single-quoted in the gun, holds no `$`:

```
deno run --frozen --cached-only --config ./host/deno.json
--allow-net --allow-env=FA_POSTGRES_OWNER_URL,
FA_POSTGRES_PREVIOUS_OWNER_URL,FA_POSTGRES_API_URL,<the PG*
names of bin/build's --allow-env list, in its order>
./host/render-rotate-passwords.ts
```

(one line, spaces where the wrap falls between words, no
space after a comma). The `PG*` list is copied as the host
step's gun copies it; the tests derive it from `bin/build`,
so drift is red. Hoisting the list into one place would
edit the host step's gun and `bin/build`, which is outside
this unit: it is a separate, named change to propose to
the operator, not part of this one.

## Review Focus

Inputs the spec implies that no line of its Tests names;
each has its test in the owning task.

1. The operator pastes the owner URL into
   `FA_POSTGRES_API_URL`: the api proof refuses (the owner
   login is no `fa_api` member) and nothing changes — T3,
   the non-member case uses the owner login itself; also
   `fa_owner` as the api login (T3).
2. A password with URL-escaped characters (`%40`, `%2F`):
   the pair check compares the URLs with their passwords
   cleared, so escapes in a password never refuse a pair,
   and escapes elsewhere do — T2.
3. Equal old and new owner passwords: accepted, and the
   api login still rotates — T2 (pure) and T3 (a rerun).
4. A rerun after the operator has already deleted
   `FA_POSTGRES_PREVIOUS_OWNER_URL`: refused by name at
   `inputs`, nothing changed — T2.
5. The gun's job fails or the gun cannot read the log:
   the rotated line appears only after the job's success,
   and before any log read — T5.

---

### Task 1: Open the host step's parts for reuse

**Agent:** `architect`. **Depends on:** none.
**Review:** `planner` — spec compliance and quality; the
host step's lines are byte-identical, its refusal set is
the same closed set, and no existing test changed.

**Files:**
- Modify: `bin/render-host-step.ts`
- Modify: `tests/fixtures/console-capture.ts` — its
  `CapturableConsoleMethod` gains `'log'` (the program
  prints its lines with `console.log`)
- Test: `tests/render-host-step.test.ts` (new tests only)

**Interfaces — Produces** (exports of
`bin/render-host-step.ts`, which T2 and T3 import from
`./render-host-step.ts`):

```ts
export type HostStatement = {      // was module-private
    readonly step: string;
    readonly line: HostStepLine;
    readonly text: string;
};
export function refusalsOf(
    variables: readonly string[],
): ReadonlySet<string>;            // the six fixed texts per
    // variable: missing, notUrl, badLogin, longLogin,
    // badPassword, badVerifier
export function requiredEnv(
    read: (name: string) => string | undefined,
    name: string,
): string;                         // absent or '' throws
    // `missing required env ${name}`
export function parsedUrl(url: string, variable: string): URL;
export function loginOf(url: string, variable: string): Login;
export function quotedLogin(name: string, variable: string): string;
export function checkedVerifier(verifier: string, variable: string): string;
export function freshSalt(): Uint8Array;
export function scramVerifier(...): Promise<string>; // unchanged
export function connect(url: string): postgres.Sql;
export function currentDatabase(sql: postgres.Sql): Promise<string>;
export function disconnect(sql: postgres.Sql): Promise<void>;
    // sql.end({ timeout: CLOSE_TIMEOUT_SEC })
export class StepFailure extends Error {
    constructor(program: string, step: string, failure: unknown);
    // message `${program} failed`
    readonly step: string;
    readonly failure: unknown;
}
export function stepperOf(program: string):
    <T>(step: string, run: () => Promise<T> | T) => Promise<T>;
    // today's `stepped`, its StepFailure under `program`
export function stepErrorLineOf(
    refusals: ReadonlySet<string>,
    program: string,
    step: string,
    error: unknown,
): HostStepLine;   // an Error whose message is in `refusals`
    // → that message; PostgresError → code + message;
    // anything else → `${program} failed`
export function runProgram(
    program: string,
    refusals: ReadonlySet<string>,
    run: () => Promise<readonly HostStepLine[]>,
): Promise<void>;  // prints each line on stdout; or one
    // error line on stderr and Deno.exit(1); a throw that is
    // no StepFailure is stepped as `program`
```

Refusals stay plain `Error`s with fixed texts, and the gate
stays the closed set: the host step's `REFUSALS` becomes
`refusalsOf(VARIABLES)`, and its `errorLineOf(step,
error)` keeps its signature and behavior as
`stepErrorLineOf(REFUSALS, 'host step', step, error)`.
`HostStepLine`, `Login`, `HostStepArgs`,
`readHostStepInputs`, and `hostStepStatements` keep their
names and behavior. The host step's `stepped` becomes
`const stepped = stepperOf('host step')`, and its main
block `if (import.meta.main) await runProgram('host
step', REFUSALS, hostStep)`.

- [ ] **Step 1: Write the failing tests** in
  `tests/render-host-step.test.ts`, after
  'the program\'s own refusal prints its fixed message':
  - `'a program names its own fallback line'`:
    `stepErrorLineOf(new Set(), 'rotation', 'connect', new
    Error('x'))` equals `{ level: 'error', step: 'connect',
    message: 'rotation failed' }`.
  - `'a step failure carries its program\'s fallback
    text'`: `stepperOf('rotation')('connect', () => {
    throw new Error(decoy.url) })` rejects with a
    `StepFailure` whose `message` is `'rotation failed'`
    and `step` is `'connect'`.
  - `'the program prints each line once its run
    succeeds'`: through `captureConsole('log', …)`,
    `runProgram('host step', new Set(), () =>
    Promise.resolve([{ level: 'info', step: 'owner role',
    role: 'fa_owner' }, { level: 'info', step: 'commit',
    database: 'fusion_angle' }]))` logs two calls, each one
    string; each parses to `{ at, ...line }` with the line
    as given, in order, and `at` an RFC 3339 instant.
  - `'a login read with swapped arguments prints only the
    step'` (a guard on the gate this commit touches): the
    error of `loginOf('FA_POSTGRES_OWNER_URL', decoy.url)`,
    whose message is the decoy URL's `is not a URL`,
    through the host step's own `errorLineOf('inputs', …)`
    prints `{ level: 'error', step: 'inputs', message:
    'host step failed' }` and no part of the decoy. It
    passes before this task and must still pass after it.
- [ ] **Step 2: Run the edit loop on
  `tests/render-host-step.test.ts`.** Expected: FAIL — the
  module provides no export `stepErrorLineOf` (and
  `stepperOf`, `runProgram`). Capture. (Run the guard
  alone first, with the three new imports absent: it
  passes.)
- [ ] **Step 3: Implement the exports above** in
  `bin/render-host-step.ts`, and add `'log'` to the
  fixture's method type. The file's header comment says
  the module also serves the rotation program, which the
  image carries beside it.
- [ ] **Step 4: Run the edit loop on
  `tests/render-host-step.test.ts`, then on
  `tests/pg-render-host-step.test.ts`** (it skips without
  the root URL; it must still load). Expected: all pass,
  and `deno check --frozen tests/render-host-step.test.ts
  tests/pg-render-host-step.test.ts` exits 0.
- [ ] **Step 5: Commit** the three files:
  `Open the host step's parts for reuse`. Then
  `./bin/test validate --syntax`, `./bin/test lint`, and
  `./bin/test postgres` (this module has run against
  production): all exit 0.

### Task 2: The rotation program's pure parts

**Agent:** `planner`. **Depends on:** T1.
**Review:** `planner` — spec compliance and quality; the
refusal set is closed and holds only the Names table's
texts.

**Files:**
- Create: `bin/render-rotate-passwords.ts`
- Create: `tests/render-rotate-passwords.test.ts`
- Modify: `bin/test` — the lint list (`bin/render-host-step
  bin/render-host-step.ts \`) gains
  `bin/render-rotate-passwords.ts`

**Interfaces — Consumes:** T1's exports, imported from
`./render-host-step.ts`. **Produces:**

```ts
export type RotationInputs = {
    readonly ownerUrl: string;
    readonly previousOwnerUrl: string;
    readonly apiUrl: string;
};
export type RotationArgs = {
    readonly ownerLogin: string;
    readonly apiLogin: string;
    readonly ownerVerifier: string;
    readonly apiVerifier: string;
};
export function readRotationInputs(
    read: (name: string) => string | undefined,
): RotationInputs;
export function ownerLoginOf(
    ownerUrl: string, previousOwnerUrl: string,
): Login;              // the new owner login; refuses a pair
                       // that differs beyond the password
export function rotationStatements(
    args: RotationArgs,
): readonly string[];  // rotationSteps(args) → texts
export function rotationErrorLineOf(
    step: string, error: unknown,
): HostStepLine;       // stepErrorLineOf(ROTATION_REFUSALS,
                       // 'rotation', step, error)
```

Module-private, used by T3: `ROTATION_REFUSALS`
(`refusalsOf` of the three inputs, plus the URL-pair
refusal) and `rotationSteps(args): readonly
HostStatement[]`, a step and a line per statement as
`hostSteps` builds them. `deno.json` sets
`noUnusedLocals` and `noUnusedParameters`, so nothing
arrives here before its reader: `const stepped =
stepperOf('rotation')` and `INVALID_PASSWORD` arrive with
the real run, in T3 Step 5.

| step | line | text |
|---|---|---|
| `api proof` | `{ role: <api login> }` | the proof below |
| `owner password` | `{ role: <owner login> }` | `ALTER ROLE <owner> PASSWORD '<owner verifier>'` |
| `owner session` | `{ role: 'fa_owner' }` | `SET LOCAL ROLE fa_owner` |
| `api password` | `{ role: <api login> }` | `ALTER ROLE <api> PASSWORD '<api verifier>'` |

`<owner>` and `<api>` are `quotedLogin` of each name,
checked against the variable it came from; each verifier
passes `checkedVerifier`. The proof, one line with single
spaces where this wraps:

```sql
DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles r
    JOIN pg_auth_members m ON m.member = r.oid
    WHERE r.oid = to_regrole('<api>') AND r.rolcanlogin
    AND m.roleid = to_regrole('fa_api'))
    THEN RAISE EXCEPTION 'FA_POSTGRES_API_URL login is no
    fa_api member that can log in'; END IF; END $$
```

(`to_regrole` of the quoted name is the host step's own
idiom, so no login reaches the text unchecked). It refuses
an absent api login, `fa_api` and `fa_owner` (both
`NOLOGIN`), and any login that is not a direct `fa_api`
member. The owner statement precedes `SET LOCAL ROLE`,
since `fa_owner` holds no ADMIN on the owner login.

- [ ] **Step 1: Write the failing tests** in
  `tests/render-rotate-passwords.test.ts` (header comment:
  the rotation's oracle; every password generated per
  run, every URL `.invalid`). Helpers `randomHex`,
  `shapedVerifier`, `urlOf`, `reader`, `assertRefusal`,
  and `decoyUrl` are copied from
  `tests/render-host-step.test.ts`: two instances,
  duplicated without shame.
  - `'rotation statements prove the api login, then set
    both verifiers'` — the four texts above, exactly, for
    `fa_owner_render`/`fa_api_render` and two shaped
    verifiers, in that order.
  - `'rotation statements carry verifiers, never
    passwords'` — verifiers from `scramVerifier` of random
    passwords: each verifier appears, no password does.
  - `'rotation statements refuse a login or verifier off
    the pattern'` — `fa_owner_render"; DROP` and an
    unshaped verifier refused by the variable's name.
  - `'the three rotation inputs come from the
    environment'`.
  - `'each absent rotation input is refused by name'` —
    each variable absent, then `''`, refused
    `missing required env <name>`, in the Names table's
    order; no value in any message (Review Focus 4).
  - `'an owner URL pair that differs beyond the password
    is refused'` — previous URL differing in username,
    host, port, database, and a query parameter: each
    refused with the URL-pair refusal, naming no value.
  - `'an owner URL pair that differs only in its password
    is accepted'` — returns the new login's name and
    password; equal passwords accepted too (Review Focus
    3); a password holding `%40` and `%2F` accepted
    (Review Focus 2).
  - `'a previous owner URL that is not a URL is refused by
    name'`.
  - `'a refusal naming any rotation variable prints its
    fixed message'` — the error of `loginOf('not a url',
    'FA_POSTGRES_PREVIOUS_OWNER_URL')` through
    `rotationErrorLineOf('inputs', …)` prints
    `FA_POSTGRES_PREVIOUS_OWNER_URL is not a URL`; the
    URL-pair refusal prints its text.
  - `'a login read with swapped arguments prints only the
    fallback'` — the error of `loginOf(
    'FA_POSTGRES_OWNER_URL', decoy.url)`, whose message is
    the decoy URL's `is not a URL`, prints
    `{ level: 'error', step: 'inputs', message: 'rotation
    failed' }` and no part of the decoy: the set is
    closed, so an open constructor cannot leak a value.
  - `'a rotation error prints its kind'` — a
    `PostgresError` (`28P01`, its message) prints step,
    code, message; a thrown error whose text carries a
    decoy URL prints only `rotation failed`.
- [ ] **Step 2: Run the edit loop on the file.** Expected:
  FAIL — module `../bin/render-rotate-passwords.ts` not
  found. Capture.
- [ ] **Step 3: Implement** the four exports and the
  module-private parts. Header comment in the host step's
  voice: what the job does, that it imports only its
  sibling, that no password leaves it. `ownerLoginOf`
  runs `loginOf` on the owner URL and `parsedUrl` on the
  previous one, clears both passwords, and compares the
  two `href`s. No `main` block yet. Add the program to
  `bin/test`'s lint list.
- [ ] **Step 4: Run the edit loop on the file, and
  `deno check --frozen tests/render-rotate-passwords.test.ts`.**
  Expected: all pass; exit 0. (`bin/` is no `deno check`
  root; the program is checked through this import.)
- [ ] **Step 5: Commit** the three files:
  `Add the rotation program's statements and inputs`.
  Then `./bin/test validate --syntax` and
  `./bin/test lint`: exit 0.

### Task 3: The rotation's run and its Postgres oracle

**Agent:** `architect`. **Depends on:** T2.
**Review:** a fresh `architect` — security (no secret in
any line, argv, or message), atomicity (one transaction,
the proof before both `ALTER`s), and the width of the
`28P01` catch.

**Files:**
- Modify: `bin/render-rotate-passwords.ts`
- Create: `tests/pg-render-rotate-passwords.test.ts`
- Modify: `tests/render-rotate-passwords.test.ts`
- Modify: `bin/test-postgres` — the suite list gains
  `tests/pg-render-rotate-passwords.test.ts` after
  `tests/pg-render-host-step.test.ts`

**Interfaces — Produces:**

```ts
export function rotatePasswords(
    read: (name: string) => string | undefined,
): Promise<readonly HostStepLine[]>;
    // resolves to the lines printed after the commit;
    // rejects with a StepFailure under 'rotation'
```

and the main block `if (import.meta.main) await
runProgram('rotation', ROTATION_REFUSALS, () =>
rotatePasswords((name) => Deno.env.get(name)))`.

The run, each part under the module's `stepped` with the
step named: read the inputs and both logins (`inputs`);
compute both verifiers with fresh salts (`owner verifier`,
`api verifier`); build `rotationSteps` (`inputs`); connect
with `FA_POSTGRES_OWNER_URL` and read `currentDatabase`
(`connect`). The fallback: only a `PostgresError` whose
`code` is `INVALID_PASSWORD`, thrown by that first
`currentDatabase` read, ends that session (`close`) and
signs in with `FA_POSTGRES_PREVIOUS_OWNER_URL` (`connect`).
`stepped` wraps whatever its body throws in a
`StepFailure` (`bin/render-host-step.ts:358-370` before
T1), so the test of the code sits on the read's own error:
either a `try` inside the `stepped('connect', …)` body,
around the one `currentDatabase` call, or a test of the
caught `StepFailure`'s `.failure` — never of its message
or step. Anything else rethrows unchanged. Then
`sql.begin` (`commit`) runs each statement under its
step; whichever session is open ends in a `finally`
(`close`). Lines, after the commit: `{ level: 'info',
step: 'sign in', variable: <the one that signed in>,
role: <owner login>, database }`, then each
`rotationSteps` line as `{ level: 'info', step, ...line
}`, then `{ level: 'info', step: 'commit', database }`.

- [ ] **Step 1: Write the Postgres tests** in
  `tests/pg-render-rotate-passwords.test.ts`, skipped when
  `ROOT_URL` is unset as `tests/pg-render-host-step.test.ts`
  is. Each test builds its own Render-shaped host and
  database exactly as that file's
  `'the host step lands whole as a non-superuser host'`
  does (copy its helpers — `urlAs`, `signsIn`,
  `membershipsOf` and kin; two instances, duplicated),
  lands `hostStepStatements` as the host login, then seeds
  the database as the new owner login through the
  product's own seed, as `tests/pg-fence.test.ts`'s
  `seedBootstrap` does, then calls `rotatePasswords` with
  a reader over its own URLs. Names carry `Deno.pid` and a
  per-test suffix; `finally` drops the database
  `WITH (FORCE)` and every role it made. Verifiers, where
  read, come from `pg_authid.rolpassword` as the root
  login and are compared as `assert(before === after,
  'a verifier changed')`, never printed.
  - `'each login signs in with its new password and is
    refused with its old one'` — the lines' steps are
    `sign in`, `api proof`, `owner password`,
    `owner session`, `api password`, `commit`; `sign in`
    names `FA_POSTGRES_PREVIOUS_OWNER_URL`; both new URLs
    sign in; both old ones are refused `28P01`.
  - `'a rotation leaves every pair, role, and membership
    as it was'` — every stored pair, every column, by the
    test's own unfiltered read as the owner login: the
    column list of `ownerPairRowsOf`
    (`tests/fixtures/owner-pairs.ts`) from
    `fa_message_pairs` with no `WHERE`, `ORDER BY id`;
    `pg_roles` for the host, both logins, `fa_owner`, and
    `fa_api` (every column but `rolpassword`); and
    `membershipsOf` for the host and both logins — each
    equal before and after.
  - `'a rerun signs in with the new URL and changes
    nothing a sign-in can see'` — a second run with the
    same reader succeeds, its `sign in` names
    `FA_POSTGRES_OWNER_URL`; new URLs sign in, old refused.
  - `'an api login that is no fa_api login is refused
    before any role changes'` — for each api login: an
    absent `fa_…` name, `fa_api`, `fa_owner`, and the
    owner login itself (Review Focus 1): rejects with step
    `api proof`; `rotationErrorLineOf` gives code `P0001`
    and the proof's message; both logins' verifiers are
    unchanged; the old owner URL still signs in.
  - `'a run whose owner URLs are both refused prints the
    28P01 line and changes nothing'` — both owner URLs
    carry wrong passwords: rejects with step `connect`,
    the line has code `28P01` and names no password; both
    verifiers unchanged.
  - `'a sign-in refused for a reason not its password
    never falls back'` — after a rotation, with the new
    owner password live, the root login runs `ALTER ROLE
    <owner login> NOLOGIN`; a rerun rejects with step
    `connect` and code `28000`, never `28P01` (a wider
    catch would fall back to the old password and report
    `28P01`). That Postgres checks the password before
    `rolcanlogin` comes from its source, not a run: if
    the cluster answers otherwise, stop and report. Do not
    use a connection limit here: postgres.js 4.1.1
    retries `53300` until `connect_timeout`.
  - `'an open api connection survives a rotation and a
    new one is refused'` — one api connection (`max: 1`)
    reads `pg_backend_pid()` before the rotation and the
    same pid after it; a new connection with the old api
    password is refused `28P01`.
- [ ] **Step 2: Write the memory test** in
  `tests/render-rotate-passwords.test.ts`:
  `'the rotation program prints one error line and no URL
  when it cannot connect'`, as the host step's twin: the
  start command's words (Names table, `PG*` from
  `bin/build`, `./host/` mapped to the checkout) run under
  `withFailClosedTools` with `Deno.execPath()`; the three
  URLs at `127.0.0.1:1`, the two owner URLs equal but for
  the password. Status 1, stdout empty, one stderr line
  `{ level: 'error', step: 'connect', message: 'rotation
  failed' }` plus a valid `at`, and no password, login,
  or address printed. Define the start command here as
  `ROTATE_PASSWORDS_START`; T4 and T5 reuse it.
- [ ] **Step 3: Add the stub run and register the file.**
  `rotatePasswords` is exported as `rotatePasswords(_read:
  (name: string) => string | undefined)` with a body that
  rejects (`Promise.reject(new Error('the rotation is not
  built'))`) — the `_` keeps `noUnusedParameters` quiet
  until Step 5 names it `read` — and the main block is in
  place; the
  Postgres file joins `bin/test-postgres`. `deno check
  --frozen` on both test files exits 0.
- [ ] **Step 4: See red at the assertions.** Commit the
  four files: `Pin the rotation's run against Postgres`.
  Then `./bin/test validate --syntax` (exit 0) and one
  `./bin/test postgres`: the seven new tests FAIL on the
  stub's rejection, every other test passes. The edit
  loop on the memory file: the spawn test FAILS (its line
  names step `rotation`, not `connect`). Capture both.
- [ ] **Step 5: Implement `rotatePasswords`** as above,
  its parameter now `read`, adding the module's `const
  stepped = stepperOf('rotation')` and `INVALID_PASSWORD`,
  which have their readers only now.
- [ ] **Step 6: Edit loop on
  `tests/render-rotate-passwords.test.ts`**: all pass.
- [ ] **Step 7: Commit** the program:
  `Rotate both logins' passwords in one transaction`.
  Then `./bin/test validate --syntax`, `./bin/test lint`,
  and `./bin/test postgres` — all exit 0, the summary
  `ok | N passed | 0 failed` with the seven new tests
  among N. If seeding the Render-shaped database as the
  owner login fails for a reason that is not the
  rotation's, stop and report it; do not weaken a check
  to pass.

### Task 4: The image carries the rotation program

**Agent:** `coder`. **Depends on:** T3.
**Review:** `coder` — scoped re-read of the Dockerfile
diff, and that the three host-step image pins are
untouched and green.

**Files:**
- Modify: `Dockerfile`
- Modify: `tests/render-rotate-passwords.test.ts`

The host step's image pins match whole lines
(`tests/render-host-step.test.ts`: 'the image carries the
host program…', '…caches…as its runtime user', 'the start
command runs from the image\'s cache alone', whose regex
takes the first `RUN deno cache` line). So the rotation
gets lines of its own and theirs stay as they are. The
runtime stage becomes:

```dockerfile
COPY --from=builder /srv/render-out ./render-out
COPY --from=builder /srv/bin/render-host-step.ts /srv/deno.json \
    /srv/deno.lock ./host/
COPY --from=builder /srv/bin/render-rotate-passwords.ts ./host/
USER deno
RUN deno cache --frozen --config ./host/deno.json \
    ./host/render-host-step.ts
RUN deno cache --frozen --config ./host/deno.json \
    ./host/render-rotate-passwords.ts
CMD …unchanged…
```

- [ ] **Step 1: Write the failing tests**, reading the
  Dockerfile as the host step's pins do (backslash-joined,
  sliced from ` AS runtime`):
  - `'the image carries the rotation program and still
    serves'` — the rotation `COPY` line and
    `exec ./fusion-angle serve`.
  - `'the image caches the rotation program\'s
    dependencies as its runtime user'` — the rotation
    `COPY` before `\nUSER deno\n`, its `RUN deno cache …
    ./host/render-rotate-passwords.ts\n` after it, `CMD`
    after that.
  - `'the rotation start command runs from the image\'s
    cache alone'` — `ROTATE_PASSWORDS_START` begins `deno
    run --frozen --cached-only`, holds the rotation cache
    line's `--config` word, and ends with its program.
- [ ] **Step 2: Edit loop on the file.** Expected: the
  three FAIL on their missing lines. Capture.
- [ ] **Step 3: Edit the Dockerfile** as above.
- [ ] **Step 4: Edit loop on
  `tests/render-rotate-passwords.test.ts` and
  `tests/render-host-step.test.ts`.** Expected: all pass.
- [ ] **Step 5: Commit** both files:
  `Carry the rotation program in the image`. Then
  `./bin/test validate --syntax` and `./bin/test lint`:
  exit 0.

### Task 5: The rotation gun and its registrations

**Agent:** `planner`. **Depends on:** T3, T4.
**Review:** `planner` — spec compliance and quality, and
each registration below present.

**Files:**
- Create: `bin/render-rotate-passwords` (mode 100755)
- Modify: `tests/render-rotate-passwords.test.ts`
- Modify: `bin/test` — `ALLOW_RUN` gains
  `./bin/render-rotate-passwords` after the host step's
  line; the run-permission comment's "and the host-step
  gun CLI pins spawn" names the rotation gun's too; the
  lint list gains `bin/render-rotate-passwords`
- Modify: `tests/executable-scripts.test.ts` — `UNTIMED`
  gains `'bin/render-rotate-passwords': 'an operator verb
  on a host, run by hand, not a gate'`, and the header
  comment's "the four such scripts" reads five
- Modify: `tests/fail-closed-spawn.test.ts` —
  `REACHES_RENDER_WORD` gains `bin/render-rotate-passwords`
  (the bare `render` word stops at the `-`, so without it
  the gun is unguarded); `TEXT_ONLY`'s list gains
  `'bin/render-rotate-passwords'`; `GUARDED` gains
  `'./bin/render-rotate-passwords'`; the oracle's cases
  gain the host step's named-spawn case for the new gun
- Modify: `tests/clean-tree-cli.test.ts` — the
  `require_clean_tree` list gains
  `'bin/render-rotate-passwords'`
- Modify: `tests/deploy-render-cli.test.ts` — the no-`--wait`
  list gains `'bin/render-rotate-passwords'`
- Modify: `tests/sha-result-cache-isolation.test.ts` — the
  comment naming `bin/render-host-step` names the
  rotation gun too (comment only; its lists name no gun)
- Modify: `bin/postgres-lib` — the header comment's list
  of callers and `refuse_unended_owner_job`'s comment
  name `./bin/render-rotate-passwords`

The gun is `bin/render-host-step` in shape, with the Names
table's constants: usage (`Usage: ./bin/render-rotate-passwords
TOKEN --commit SHA`, what it does, the three variables it
reads from OWNER, that it sends verifiers and its start
command holds no secret, that WEB's Save and deploy is the
operator's); the argument loop; `deno` required;
`require_clean_tree`; `assert_render_cli`; a temp
directory `fusion-rotate-passwords.XXXXXX` removed on
exit; SHA proved `origin/master`; `discover_render_ids`;
`refuse_unended_owner_job`; `deploy_latest_at
"$OWNER_SERVICE_ID" "$COMMIT_SHA" owner`; `render jobs
create "$OWNER_SERVICE_ID" --start-command
"$ROTATE_PASSWORDS_START" --confirm -o json`; `job_id_from`;
`wait_for_job … "$ROTATE_PASSWORDS_TIMEOUT_SEC"
rotate-passwords`; then the rotated line on stderr; then
`read_job_log rotate-passwords … "$ROTATE_PASSWORDS_COMMIT_MARK"`
and its lines on stdout; then `Revoke the API key at
${DASHBOARD_KEYS}` on stderr; exit 0.

- [ ] **Step 1: Write the failing gun tests** in
  `tests/render-rotate-passwords.test.ts`, through
  `tests/render-stub.ts` as the host step's are (its
  table, door, and log helpers copied; label
  `rotate-passwords`):
  - `'the rotation gun deploys the owner and runs its one
    job at SHA'` — the door first; render calls in the
    host step's order; the two creates exactly (the job's
    with `ROTATE_PASSWORDS_START`); no call names WEB's
    id; `ROTATE_PASSWORDS_START` has no `$`; stdout holds
    the commit line; stderr holds the rotated line, then
    `Revoke the API key`.
  - `'the rotation gun never deploys or restarts WEB'` —
    no render argv holds WEB's id or `restart`; the source
    matches no `render restart` and no `|| true`, and
    `deploy_latest_at "$OWNER_SERVICE_ID"` precedes
    `render jobs create "$OWNER_SERVICE_ID"`.
  - `'the rotation gun prints the rotated line only after
    its job succeeds'` — the job lists `failed`: exit 1,
    stderr ends `Error: rotate-passwords job job-1
    failed`, holds no rotated line; no `logs` call.
  - `'the rotation gun prints the rotated line before it
    reads the log'` — the log is not JSON: exit 1; the
    rotated line precedes `Error: rotate-passwords job
    job-1 log unreadable` and the may-have-committed line.
  - `'the rotation gun refuses a SHA that is not
    origin/master'`, `'…runs no job when the owner deploy
    fails'`, `'…waits out a running owner job'`,
    `'…refuses a dirty tree before any outside call'`
    (with `--help` answering on any tree),
    `'…requires TOKEN and --commit'`, `'…hands the key to
    render alone'` — the host step's six, aimed at this
    gun.
- [ ] **Step 2: Write the registration edits listed
  above** in the five test files, leaving the
  `REACHES_RENDER_WORD` edit for Step 4.
- [ ] **Step 3: See red.** Edit loop on
  `tests/render-rotate-passwords.test.ts`,
  `tests/fail-closed-spawn.test.ts`,
  `tests/clean-tree-cli.test.ts`, and
  `tests/deploy-render-cli.test.ts`. Expected: the gun's
  tests fail (no such script); the new oracle case fails
  (the word is not yet guarded); the clean-tree and
  no-`--wait` pins fail reading a missing file. Capture.
- [ ] **Step 4: Write the gun**, `chmod 755` it, add the
  word to `REACHES_RENDER_WORD`, and make the `bin/test`
  and `bin/postgres-lib` edits.
- [ ] **Step 5: `git add` everything, then the edit loop
  on the four files above and on
  `tests/executable-scripts.test.ts`,
  `tests/operator-scripts-exec-deno.test.ts`,
  `tests/shell-status.test.ts`, `tests/fa-prefix.test.ts`,
  and `tests/render-host-step.test.ts`.** Expected: all
  pass (`executable-scripts` reads the index, so it needs
  the `git add`).
- [ ] **Step 6: Commit:** `Add the rotation gun`. Then
  `./bin/test validate --syntax`, `./bin/test lint`, and
  `./bin/test` (the memory suite, which spawns the gun
  under `ALLOW_RUN`): all exit 0.

### Task 6: Document the rotation

**Agent:** `coder`. **Depends on:** T5.
**Review:** `planner` — every sentence against the code as
built; no sentence the spec does not ask for.

**Files:**
- Modify: `AGENTS.md`, `ARCHITECTURE.md`, `TEST-PLAN.md`,
  `docs/superpowers/specs/ledger-wipe-reseed-design.md`,
  `docs/superpowers/specs/rotate-login-passwords-design.md`

- [ ] **Step 1: AGENTS.md.** The command list gains
  `./bin/render-rotate-passwords TOKEN --commit SHA  #
  rotate both logins` after the host step's line. Each
  sentence naming `./bin/render-host-step` among scripts
  that refuse a dirty tree, take arguments and answer
  `--help`, sit in the Gates clean-tree list, run here past
  their arguments only under the fail-closed tools, or
  that a test may spawn only through
  `tests/fixtures/fail-closed-tools.ts` (the six sites:
  the command list, the clean-tree paragraph twice, the
  Gates list, "alone run here past their arguments", and
  `fail-closed-tools.ts`'s entry) names this gun too.
- [ ] **Step 2: ARCHITECTURE.md.** The jobs-on-OWNER
  paragraph (every caller that creates an owner job, the
  jobs that run on OWNER) and the TOKEN-in-`ps` sentence
  name the rotation gun. The sentence on what the image
  copies to `./host/` (near line 431) names the rotation
  program and its own cache line. After the host step's
  paragraph, one paragraph for the rotation: what the job
  reads, who signs in (the owner login, the previous URL
  only on `28P01`), the four statements in one
  transaction, its lines, that WEB takes the new URL by
  the operator's Save and deploy and the gun never deploys
  WEB, and that the runbook is the spec's `## Runbook`.
  Under KNOWN seams add two, each with its pin:
  - no route rotates the owner login once its password is
    lost or changed by another holder —
    `tests/pg-render-rotate-passwords.test.ts` ('a run
    whose owner URLs are both refused prints the 28P01
    line and changes nothing');
  - from an api rotation's commit until WEB's deploy is
    live, the running WEB is refused new connections and
    an instance that restarts cannot boot —
    `tests/pg-render-rotate-passwords.test.ts` ('an open
    api connection survives a rotation and a new one is
    refused').
  The seam on a failed `ALTER ROLE … PASSWORD
  '<verifier>'` reaching Render's server log names the
  rotation too, adding the pin
  `tests/render-rotate-passwords.test.ts` ('rotation
  statements carry verifiers, never passwords'). The seam
  "No route rotates a Render login's password after the
  first seed" stays until T8.
- [ ] **Step 3: TEST-PLAN.md.** Each "fourteen files"
  (lines 631, 698, and 740) reads fifteen, and the
  `./bin/test postgres` case names
  `tests/pg-render-rotate-passwords.test.ts` beside the
  host-step pin.
- [ ] **Step 4: The wipe-and-reseed spec's Status line**:
  item 3 under Open for the operator is closed by
  `docs/superpowers/specs/rotate-login-passwords-design.md`.
- [ ] **Step 5: This unit's spec's Status line**: approved
  by the operator on 2026-12-06 and built on branch
  `rotate-login-passwords`; the first live rotation is the
  operator's, and is the only measurement of `fa_owner`'s
  ADMIN on Render's api login.
- [ ] **Step 6: Commit:** `Document the password rotation`.
  Then `./bin/test validate --syntax`: exit 0.

### Task 7: Whole-branch review and its fixes

**Agent:** one `architect` reviews; one `planner` fixes.
**Depends on:** T6.

- [ ] **Step 1: Review.** The `architect` reads
  `git diff master...HEAD` against the spec and this plan:
  security (II), the catch, atomicity, the closed refusal
  sets, registrations, docs. Read-only.
- [ ] **Step 2: Fix.** The `planner` lands each finding as
  its own commit, red test first where it is behavior,
  each followed by `./bin/test validate --syntax`, and
  `./bin/test postgres` where a fix touches either
  program. A finding the planner judges wrong goes back
  to the coordinator, not into the tree.
- [ ] **Step 3:** `./bin/test validate` (Layer 1) and
  `./bin/test postgres`: both exit 0. This head's tree
  becomes the feature commit's, so it passes both gates
  itself.

### Task 8: Close the TODO item and the seam

**Agent:** `coder`. **Depends on:** T7.
**Review:** `coder` — TODO.md `## Close protocol`.

**Files:** `TODO.md`, `ARCHITECTURE.md`

- [ ] **Step 1:** Delete TODO.md's bullet **Rotate the
  owner and api logins' passwords** whole (its Rank line
  included) and ARCHITECTURE.md's KNOWN seam "No route
  rotates a Render login's password after the first
  seed" whole. Its pin, `tests/pg-fence.test.ts` ('seed:
  a foreign login cannot connect'), stays: it pins a
  truth that outlives the seam. No code comment names
  the item (`grep -rn "Rotate the owner\|rotates a Render
  login" --exclude-dir=.git --exclude-dir=.worktrees
  --exclude-dir=docs .` prints nothing after the edit).
- [ ] **Step 2: Commit:** `Close the password rotation
  item`. Then `./bin/test validate --syntax`: exit 0.

### Task 9: Squash and gate

**Agent:** the coordinator. **Depends on:** T8.

- [ ] **Step 1: Rebase** with `git rebase master` only if
  master moved. If it did, the feature tree is new: run
  `git checkout --detach HEAD^` (T7's last commit), then
  `./bin/test validate` and `./bin/test postgres` (both
  exit 0), then `git checkout rotate-login-passwords`.
- [ ] **Step 2: Record the four SHAs**, after any rebase,
  as shell assignments in
  `$TMPDIR/rotate-login-passwords/squash.txt`:
  `DESIGN` the branch's first commit (the spec); `PREWORK`
  the last commit before T1's first (the plan, its fixes,
  and the spec's rewording all sit at or below it, and
  touch only the spec and the plan); `REVIEWED` T7's last
  commit; `CLOSE` the head, T8's commit.
- [ ] **Step 3: Write the four message files** in
  `$TMPDIR/rotate-login-passwords/`: `spec-msg.txt` and
  `plan-msg.txt` carry the spec's and the plan's first
  subjects as they stand; `feature-msg.txt` carries
  `Rotate the owner and api logins' passwords`;
  `close-msg.txt` carries `Close the password rotation
  item`. Each is its subject, a blank line, and each
  distinct `Co-Authored-By:` trailer of the commits it
  folds, once each
  (`git log --format='%(trailers:key=Co-Authored-By)'
  A..B | sort -u` lists them).
- [ ] **Step 4: Squash**, local only, to four commits: the
  spec (its rewording folded in), the plan (its fixes
  folded in), one feature commit holding T1–T7, and T8's
  close-out last, as the Close protocol asks. One Bash
  call, sandbox disabled (it writes the git directory),
  that loads the SHAs itself and stops at the first
  failure — a failed `update-index` would otherwise drop
  the rewording from the spec commit without a word:

  ```bash
  set -euo pipefail
  cd /Users/tmornini/code/fusion-angle/.worktrees/rotate-login-passwords
  M="$TMPDIR/rotate-login-passwords"
  . "$M/squash.txt"
  SPEC_PATH=docs/superpowers/specs/rotate-login-passwords-design.md
  PLAN_PATH=docs/superpowers/plans/rotate-login-passwords.md
  # The ground the split assumes.
  test -z "$(git status --porcelain)"
  test "$(git rev-parse HEAD)" = "$CLOSE"
  test "$(git rev-parse "$DESIGN^")" = "$(git rev-parse master)"
  test "$(git rev-parse "$REVIEWED")" = "$(git rev-parse "$CLOSE^")"
  # The spec commit: DESIGN's tree with PREWORK's spec.
  rm -f "$M/index"
  GIT_INDEX_FILE="$M/index" git read-tree "$DESIGN"
  BLOB=$(git rev-parse "$PREWORK:$SPEC_PATH")
  GIT_INDEX_FILE="$M/index" git update-index --cacheinfo \
      "100644,$BLOB,$SPEC_PATH"
  TREE=$(GIT_INDEX_FILE="$M/index" git write-tree)
  SPEC=$(git commit-tree "$TREE" -p "$DESIGN^" \
      -F "$M/spec-msg.txt")
  # The plan commit: PREWORK's whole tree.
  PLANNED=$(git commit-tree "$PREWORK^{tree}" -p "$SPEC" \
      -F "$M/plan-msg.txt")
  FEATURE=$(git commit-tree "$REVIEWED^{tree}" \
      -p "$PLANNED" -F "$M/feature-msg.txt")
  CLOSED=$(git commit-tree "$CLOSE^{tree}" -p "$FEATURE" \
      -F "$M/close-msg.txt")
  # The split, proved before anything moves.
  test "$(git diff --name-only "$DESIGN^" "$SPEC")" = "$SPEC_PATH"
  test "$(git diff --name-only "$SPEC" "$PLANNED")" = "$PLAN_PATH"
  test "$(git diff --name-only "$FEATURE" "$CLOSED")" \
      = "$(printf 'ARCHITECTURE.md\nTODO.md')"
  git diff --quiet "$CLOSE" "$CLOSED"
  git reset --soft "$CLOSED"
  ```

  Recovery: before the `reset` nothing has moved — the
  new commits are unreferenced objects — so fix the cause
  and rerun the call. After it, `git reset --soft
  "$CLOSE"` restores the branch exactly. Then `git status`
  is clean, `git diff "$CLOSE" HEAD` is empty, and
  `git log --oneline master..` shows four commits.
- [ ] **Step 5: Gate.** `./bin/test validate` (Layer 1)
  and `./bin/test postgres`: both exit 0.
- [ ] **Step 6: Report** the branch name and head. No
  merge: the operator initiates it, and runs Layer 2
  before any build or deploy. The first live rotation is
  the operator's, by the spec's Runbook.

## Registrations

Every place that names the host step's files, read, and
what this unit does there:

| Place | What it holds | Here |
|---|---|---|
| `bin/test` `ALLOW_RUN`, its comment, lint list | spawn permission; 78-col lint | T5 (gun), T2 (program) |
| `bin/test-postgres` suite list | the Postgres files | T3 |
| `bin/postgres-lib` header, `refuse_unended_owner_job` comment | callers | T5 |
| `Dockerfile` | COPY, cache | T4, separate lines |
| `tests/executable-scripts.test.ts` `UNTIMED`, header count | untimed executables | T5 (the `.ts` is not executable: none) |
| `tests/fail-closed-spawn.test.ts` word, `TEXT_ONLY`, `GUARDED`, oracle case | Render-reaching spawns | T5 |
| `tests/clean-tree-cli.test.ts` `require_clean_tree` list | the door | T5 |
| `tests/deploy-render-cli.test.ts` no-`--wait` list | deploy waits | T5 (spec missed it) |
| `tests/sha-result-cache-isolation.test.ts` | a comment only | T5 (spec missed it) |
| `tests/render-host-step.test.ts` image pins | exact lines | none: kept green by separate lines |
| `tests/pg-render-host-step.test.ts` | its own oracle | none |
| `deno.json`, `.dockerignore` | no entry names a `bin/` file | none |
| AGENTS.md, ARCHITECTURE.md, TEST-PLAN.md, TODO.md, the wipe-and-reseed spec | prose | T6, T8 |
| `docs/superpowers/plans/ledger-wipe-reseed.md`, older specs | history | none: history is not rewritten |
| Generic `bin/` readers: `operator-scripts-exec-deno`, `shell-status`, `fa-prefix`, `server-main`, `clean-tree-cli`'s refusal-text pin | rules every `bin/` file meets | T5 runs them; no entry |
