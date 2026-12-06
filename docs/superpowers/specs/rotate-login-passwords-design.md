# Rotate the owner and api logins' passwords

- Date: 2026-12-03
- Status: design, awaiting the operator's approval
- Worktree: `.worktrees/rotate-login-passwords`, branch
  `rotate-login-passwords` (AGENTS.md § Worktrees)
- Base: `master` at `3cb7522b4`
- Item: TODO.md **Rotate the owner and api logins'
  passwords** (Rank 1L · II · C2). This spec closes it
- Ships: `./bin/render-rotate-passwords TOKEN --commit
  SHA`; its program, `bin/render-rotate-passwords.ts`,
  run as a one-off job on the owner service; the image
  that carries it; tests in the memory suite and in
  `./bin/test postgres`; the runbook; the doc close-out
- Defers: a rotation when the owner login is out of the
  operator's hands, which stays a KNOWN seam; an api
  rotation with no window, through a second login

## Facts this design rests on

Read in the repository at Base:

- **Who made which role.** The host step runs as
  `fusion_angle` in one transaction. It creates
  `fa_owner` and the owner login, then, under `SET
  LOCAL ROLE fa_owner`, `fa_api` and the api login
  (`bin/render-host-step.ts:227-315`). So
  `fusion_angle` created the owner login and `fa_owner`
  created the api login.
- **Who holds ADMIN.** `fusion_angle` holds ADMIN on
  the owner login, pinned against a Render-shaped local
  host (`tests/pg-render-host-step.test.ts:331-334`).
  That test reads memberships by member and never reads
  `fa_owner` as one, so `fa_owner`'s ADMIN on the api
  login is asserted by the wipe-and-reseed spec ("The
  host step") and pinned by nothing.
- **Who can connect.** The seed revokes CONNECT from
  PUBLIC and grants it to `fa_api`
  (`postDatabaseReduction`, `api/backend-postgres.ts`).
  The owner login connects because `fa_owner` owns the
  database. `fusion_angle` cannot.
- **Where a password lives.** Only inside its URL:
  `FA_POSTGRES_OWNER_URL` on OWNER and
  `FA_POSTGRES_API_URL` on WEB, typed into the dashboard
  by the operator. No script writes a Render variable.
- **How WEB takes a new URL.** Boot reads the URL once
  and proves the database before it listens
  (`server/boot.ts`), so a new instance with a password
  Postgres refuses never goes live and Render keeps the
  old one. The pool holds up to ten connections
  (`POOL_MAX`, `api/advisory-lock.ts:15`) and sets no
  lifetime (`api/postgres-client.ts:105-137`), so
  postgres.js 4.1.1's default applies: each connection
  is replaced after 30 to 60 minutes.
- **A failed step's name.** The host step names its
  transaction `commit` (`bin/render-host-step.ts:433`).
  A statement that fails names its own step, and the
  transaction rolled back. A failure that names
  `commit` or `close` may follow a commit.
- **A failed job's line.** The gun's wait exits when a
  job fails and reads no log (`wait_for_job`,
  `bin/postgres-lib`). The step's error line is in the
  job's log in the dashboard, as the host step's is.
- **Nothing local rotates.** Compose mints fresh
  passwords on every run and takes its stack down.

Read in Render's documentation and CLI, 2026-12-03:

- The dashboard saves a variable three ways. **Save and
  deploy** "deploys your service's existing build with
  the new environment variables". **Save, rebuild, and
  deploy** builds first. **Save only** changes nothing
  until the next deploy
  (render.com/docs/configure-environment-variables).
- A restart "does not incorporate" a variable saved
  since the last deploy (render.com/docs/deploys).
- CLI v2.40.0's `render deploys create` takes
  `--commit`, `--image`, and `--clear-cache`, and no
  flag that deploys without a build. Render's API has
  one (`deployMode: deploy_only`); the scripts speak to
  Render through the CLI alone.
- A one-off job takes "all of the base service's
  configured environment variables" as it is created
  (render.com/docs/one-off-jobs).

Postgres facts this design uses, each pinned by this
unit's Postgres test and by nothing today:

- A role may always change its own password.
- Since Postgres 16, changing another role's password
  takes CREATEROLE and ADMIN on that role, and a
  CREATEROLE creator is given ADMIN on what it creates.
- `ALTER ROLE … PASSWORD` ends no session. It binds the
  next connection.
- A role holds one verifier, so no period exists in
  which two passwords sign one login in.

Not measured, each failing safe:

- **`fa_owner`'s ADMIN on Render's api login.** If it
  is absent, the api statement fails 42501 and the
  whole transaction rolls back: nothing rotated.
- **Whether a one-off job sees a variable saved with
  Save only.** The gun deploys OWNER before its job, as
  the host step's gun does.

The TODO bullet says the wipe-and-reseed rehearsal
measured `fusion_angle` reaching the `postgres`
maintenance database. That spec records no such
measurement. This design does not use that route.

## Problem

After the first seed nothing rotates either login's
password. The host step sets both, but it runs as
`fusion_angle`, which the seed locks out of the
database, so a rerun is refused at connect
(`ARCHITECTURE.md:950`). A leaked password therefore
stays valid for as long as the ledger lives.

## Intent

One command and one dashboard action, run by the
operator, that leave both logins signing in with new
passwords and refused with their old ones, and the
ledger untouched. They serve a leak and a routine
rotation alike.

## Goals

- After a rotation each login signs in with its new
  password and is refused with its old one.
- The ledger is unchanged: every stored pair, every
  role, every membership.
- A rerun after any failure finishes the rotation. No
  half state needs a hand-written statement.
- A rotation changes no build: WEB serves the build it
  served before.
- No password or URL reaches a log, an argv, an error
  message, or the wire. A verifier reaches Postgres
  alone, as the host step's does: its statement, and
  the server's log when that statement fails.

## Non-goals

- Recovering an owner login whose password is lost or
  was changed by someone else. That needs
  `fusion_angle`, and an unmeasured route.
- An api rotation in which no request can fail.
- Rotating `fusion_angle`'s password, which is Render's.
- Rotating one login without the other.
- Anything for compose.

## Anti-goals

- The job creates, drops, or regrants a role.
- The product learns to handle a database password.
- `fusion_angle` gains a standing use.
- A rotation ships code that was not already live.
- A rotation that can leave the two logins disagreeing
  with what their services hold, with no rerun to fix
  it.

## Approaches

### Who rotates

- **The owner login, on the app database** (picked by
  the operator, 2026-12-03). It changes its own
  password, and as `fa_owner` the api login's. It rests
  on roles this repository makes and on nothing
  unmeasured about Render's host. It cannot recover an
  owner login the operator has lost.
- **`fusion_angle`, from the `postgres` maintenance
  database.** It covers a lost owner login. It rests on
  a reach nobody has measured on Render, and it makes
  the login whose password Render's own URLs carry the
  standing rotator. The host step cannot simply be
  pointed there: it would try to hand that database and
  its schema to `fa_owner`.
- **`fa_owner` grants CONNECT back to the host login.**
  Dropped: it widens the reach the seam at
  `ARCHITECTURE.md:937` already records.

### The api login's window

- **In place** (picked by the operator, 2026-12-03).
  One `ALTER ROLE`. From the commit until WEB is live
  on the new URL, the running WEB keeps its open
  connections and is refused any new one, so some
  requests may fail for a few minutes. The old password
  dies at the commit.
- **A second login.** Create another `fa_api` member,
  move WEB to it, drop the old one. No request fails.
  It takes two jobs and a login name that changes with
  every rotation, and the old password lives until the
  second job.

### How WEB takes the new URL

- **The dashboard's Save and deploy** (the master's
  call). One action sets the variable and deploys the
  build WEB already serves, with no build. The window
  is the operator's click and one boot.
- **The gun deploys WEB by commit.** The CLI's only
  deploy builds the image, so the window is a whole
  build. At `origin/master` it could also ship code
  that is not live, without Layer 2 or the host probes;
  if that build could not boot, WEB would lose its
  connections within the hour and no rerun would help.
- **The gun restarts WEB.** A restart does not take a
  saved variable.

## Decisions

Each names who decided. "Shown" means the operator saw
it on 2026-12-03 and did not object. "Not shown" means
it was settled while writing this document.

1. **The owner login rotates both.** Operator.
2. **The api login rotates in place, window accepted.**
   Operator.
3. **The owner URL is the desired state.** Master's
   call, shown. The operator saves the new owner URL
   first, and the job makes Postgres match it. The job
   signs in with the new owner URL, and with the
   previous one only when Postgres answers 28P01. So a
   rerun after a commit signs in with the new URL and
   sets both verifiers again, which changes nothing a
   sign-in can see.
4. **Its own gun and program, not a mode of the host
   step.** Master's call, shown. The host step is what
   the host's first login does once. This is what the
   owner login does whenever asked. It stays outside
   the binary, which never handles a database password.
5. **Both logins, every run, one transaction.** Master's
   call, shown. One path to test and one runbook.
6. **Variables are typed by hand.** Master's call,
   shown. No script writes one today, and none starts
   here.
7. **The operator deploys WEB, with Save and deploy.**
   Master's call. Shown as "set the new URL on WEB and
   redeploy WEB"; the button is new. The gun creates no
   deploy of WEB and never restarts it (How WEB takes
   the new URL). It tells the operator to act as soon
   as the job has succeeded, before it reads the job's
   log: a job that succeeds has committed, and a log
   that cannot be read must not hold the window open.
   WEB's deploy going live is the api login signing in
   with its new password, since boot proves the
   database.
8. **The previous owner URL is the owner URL but for
   its password.** Master's call, not shown. The job
   refuses any other difference before it connects. A
   first run never signs in with the new URL, so a
   mistyped host or database in it would otherwise
   surface at the next wipe. Equal passwords are
   allowed and rotate the api login alone in effect.
9. **The job never creates a role.** Master's call, not
   shown.
10. **The job proves its api login before it changes a
    role.** Master's call, not shown. The login pattern
    also admits `fa_api` and `fa_owner`, and `fa_owner`
    could set a password on either. One catalog read,
    inside the transaction and before the first `ALTER
    ROLE`, refuses an api login that is absent, cannot
    log in, or is no member of `fa_api`. The refusal
    names the variable and never a value.

## The program

`bin/render-rotate-passwords.ts`, operator tooling. The
image carries it to `./host/` beside the host step's.

**Inputs, by environment only.** Three variables of the
owner service:

- `FA_POSTGRES_OWNER_URL`: the owner login's new URL,
  which the owner service keeps.
- `FA_POSTGRES_PREVIOUS_OWNER_URL`: the URL the owner
  login signs in with today, present for this job only.
- `FA_POSTGRES_API_URL`: the api login's new URL, the
  same name and value WEB will hold, present for this
  job only. Only its login name and password are read.

Each is refused by name when absent. Login names and
passwords meet the host step's rules. Every refusal
names a variable and never a value.

**One SCRAM implementation.** The verifier, the login
and password checks, the identifier quoting, the
timeouts, and the error line are the host step's own,
used and not copied.

**The run.**

1. Read and check the inputs (Decision 8). Compute both
   verifiers.
2. Sign in with `FA_POSTGRES_OWNER_URL`. On 28P01, and
   on nothing else, sign in with
   `FA_POSTGRES_PREVIOUS_OWNER_URL`.
3. In one transaction:
   - prove the api login (Decision 10);
   - `ALTER ROLE <owner login> PASSWORD '<verifier>'`,
     as the login itself;
   - `SET LOCAL ROLE fa_owner`;
   - `ALTER ROLE <api login> PASSWORD '<verifier>'`.
4. Print one JSON line per step, then the commit line.

The owner statement comes before `SET LOCAL ROLE`:
`fa_owner` holds no ADMIN on the owner login.

**Output.** Lines as the host step prints them, naming
roles and the database. One line names the variable the
job signed in with, so the operator can tell a rotation
from a rerun that found it done. The last line is
`"step":"commit"`. An error prints one line by the host
step's three kinds. A sign-in refused under both URLs
prints the server's 28P01 line, which names the login
and no secret.

## The gun

`./bin/render-rotate-passwords TOKEN --commit SHA`, the
host step's gun in shape: `--help` and a usage error on
any tree, then the clean-tree door, the Render CLI
check, and SHA proved to be `origin/master`. Then:

1. Discover the three services. Refuse while an owner
   job has not ended.
2. Deploy OWNER, which must name SHA.
3. Create the job with a start command that holds no
   `$` and no secret, and wait for it.
4. Once the job has succeeded, print that both
   passwords are rotated and that WEB needs its Save
   and deploy now.
5. Read the job's log to the commit line and print it.
6. Tell the operator to revoke the API key.

A step that fails exits 1 naming the job or deploy, and
no later step runs. The gun deploys OWNER alone.

## Runbook

In the main checkout, on `master`, clean. Push nothing
to `master` until step 6 is done: an auto-deploy inside
the window would boot WEB on its old URL and fail.

1. Dashboard, WEB → Events: the newest deploy reads
   live. If it does not, settle that first.
2. On the laptop, in no checkout: `openssl rand -hex
   32` twice. Write the owner login's and the api
   login's new URLs, each its current URL with the new
   password. Keep both until step 6 is done.
3. Dashboard, OWNER → Environment, **Save only**: copy
   `FA_POSTGRES_OWNER_URL`'s value to
   `FA_POSTGRES_PREVIOUS_OWNER_URL`, set
   `FA_POSTGRES_OWNER_URL` to the new owner URL, and
   add `FA_POSTGRES_API_URL` with the new api URL.
4. Dashboard, WEB → Environment: type the new api URL
   into `FA_POSTGRES_API_URL` and save nothing yet.
   Then, in the terminal:

   ```bash
   git fetch origin
   SHA="$(git rev-parse origin/master)"
   ./bin/render-rotate-passwords TOKEN --commit "$SHA"
   ```

5. When the command prints that both passwords are
   rotated: WEB → **Save and deploy**. The window
   closes when that deploy reads live in Events.
6. On a live WEB, once the command exits 0, or exits
   1 after the rotated line and the job's lines in the
   dashboard show `commit`: OWNER → Environment,
   **Save only**: delete
   `FA_POSTGRES_PREVIOUS_OWNER_URL` and
   `FA_POSTGRES_API_URL`. Revoke the API key.

### If the command exits 1

A failed job's own line, naming its step, is in that
job's log in the dashboard. Nothing is ever typed into
Postgres.

| It stopped at | What is true | Then |
|---|---|---|
| The door, discovery, or the OWNER deploy | Nothing changed | Fix the cause, rerun step 4's command |
| The job failed, and its own line names any step but `commit` or `close` | This run changed nothing: its transaction rolled back, or never began | Fix the cause, rerun |
| The job's line names `commit` or `close`; or the command stopped any other way after the OWNER deploy went live and before the rotated line: the job's create failed or named no id, the wait timed out, a job list failed or is not readable, the job was canceled, or it failed and its log holds no line of its own | It may have committed | Wait for the job to end, rerun; then step 5 |
| The log read, after the rotated line | Both passwords rotated | Do step 5 at once; read the job's lines in the dashboard, and once they show `commit` and WEB is live, do step 6 |

If WEB's deploy fails in step 5, Render keeps the old
instance serving on its open connections. Correct
`FA_POSTGRES_API_URL` on WEB and **Save and deploy**
again. If the value OWNER holds is the wrong one,
correct it there and rerun step 4's command first.

A rerun costs one OWNER deploy, which builds the image.
Where a job may have committed, the window stays open
for that long.

### Abandoning a rotation

Only when every run since step 3 stopped in the
table's first or second row: set
`FA_POSTGRES_OWNER_URL` back to the previous value and
delete the two temporaries. A run whose wait timed out
or whose job list failed counts in the second row once
the job the command named has ended `failed` and its
own line names a step other than `commit` or `close`.
If any other run since step 3 stopped in the third or
fourth row, never set it back: the new password may be
the only one Postgres accepts. Rerun instead.

## Tests

Each is red before the code it pins.

**`./bin/test postgres`**, in a file of its own, on a
host and database shaped like Render's as
`tests/pg-render-host-step.test.ts` makes them: the
host step lands, then the seed, then the rotation runs
as the owner login, through the program's own run and
not a copy of its statements.

- Each login signs in with its new password and is
  refused 28P01 with its old one.
- Every stored pair, role, and membership reads the
  same before and after.
- A rerun with the same inputs signs in with the new
  URL, succeeds, and changes nothing a sign-in can see.
- An api login that is absent, that is `fa_api`
  itself, or that is no member of `fa_api` is refused
  before any role changes: the owner's old password
  still signs in.
- A run whose two owner URLs are both refused prints
  the 28P01 line and changes nothing.
- An open api connection survives the rotation, and a
  new one with the old password is refused.

**The memory suite**, as `tests/render-host-step.test.ts`
pins the host step:

- The statements, in order, carrying verifiers and
  never passwords; the owner statement before the role
  change; the api proof before both.
- Each absent input refused by name; an owner URL pair
  that differs beyond the password refused; the
  refusals name no value.
- The error line's three kinds.
- The gun, under `tests/fixtures/fail-closed-tools.ts`:
  it deploys OWNER before its job; it creates no deploy
  of WEB and never restarts it; it prints the rotated
  line only after the job succeeds, and before the log
  read; it refuses a dirty tree, a SHA that is not
  `origin/master`, and an owner job that has not ended;
  its start command holds no `$`; it hands the key to
  `render` alone.
- The image carries the program, caches its
  dependencies as its runtime user, and still serves.

**By hand, once.** The first live rotation is the only
measurement of `fa_owner`'s ADMIN on Render's api
login.

## Docs

- AGENTS.md: the command joins the list, and every
  sentence that names `./bin/render-host-step` among
  the scripts that refuse a dirty tree or that a test
  may spawn only under the fail-closed fixture names
  this one too.
- ARCHITECTURE.md: the operator section gains the
  rotation beside the host step. The KNOWN seam "No
  route rotates a Render login's password after the
  first seed" goes. Two narrower ones arrive, each with
  its pin: no route rotates the owner login once its
  password is lost or changed by another holder; and
  from an api rotation's commit until WEB's deploy is
  live, the running WEB is refused new connections and
  an instance that restarts cannot boot.
- The wipe-and-reseed spec's Status line: item 3 under
  Open for the operator is closed by this spec.
- TEST-PLAN.md: the new Postgres test file joins the
  list that names the host step's.

## Close-out

The unit's last commit removes the TODO.md bullet and
the ARCHITECTURE.md seam together (Close protocol). The
first live rotation is the operator's, whenever they
choose; this spec's Status records it.

## Left to the builder

- How the two programs share the host step's code,
  within "One SCRAM implementation": no second copy.
- The step names and line fields, within Output, and
  the catalog read's text, within Decision 10.
- Every place that registers the host step's two files
  (`bin/test`, `bin/test-postgres`, `Dockerfile`,
  `tests/executable-scripts.test.ts`,
  `tests/fail-closed-spawn.test.ts`,
  `tests/clean-tree-cli.test.ts`) registers this
  unit's, or the plan says why not.
- How the Postgres test seeds its own database, as
  `tests/pg-fence.test.ts` does.
- The job's timeout and the commit mark, as the host
  step's gun names them.

## Open for the operator

1. **When to run the first live rotation.** It is the
   only measurement of the one unmeasured fact the job
   depends on, and it costs the accepted window.
2. **Whether the lockout seam earns a TODO entry.** It
   would need a measuring job on Render before any
   design.
