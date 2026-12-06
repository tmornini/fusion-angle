# Wipe and reseed every live database onto the ledger

- Date: 2026-11-21
- Status: run on 2026-12-02 at `763236b35` (The
  cutover). Design settled by the 0i coordinator and the
  master session, with the operator's answers relayed;
  item 3 under Open for the operator is closed by
  `docs/superpowers/specs/rotate-login-passwords-design.md`
- Worktree: `.worktrees/ledger-wipe-reseed`, branch
  `ledger-wipe-reseed` (AGENTS.md § Worktrees)
- Base: `master` at `7257da0eb`; executes rebased onto
  the finished 0h branch (`ledger-migrations`), which
  carries 0e, 0f, and 0g beneath it. Depends on records
  what each landed
- Item: TODO.md `## Critical product path` **0i**. This
  spec closes it, after the operator's deploy
- Ships: a Render owner service, created once by the
  operator, on which every owner verb runs as a one-off
  job; `./bin/deploy --render TOKEN --commit SHA --postgres
  mock-data` as one ordered act that ends with the oracle
  verified; the Render branches of `deploy`,
  `bin/postgres-wipe`, and `bin/postgres-seed`; the
  runbook; the TODO.md close-out
- Defers: in-place migration and a `check` verb (TODO
  later work, by the operator's ruling); alerting
  (item 6)

## Facts this design rests on

Measured by the master session on Render, 2026-11-21,
with a read-only one-off job on the web service:

- PostgreSQL 18.4.
- The provisioned login `fusion_angle` is not a
  superuser, holds CREATEROLE and CREATEDB, and owns the
  database `fusion_angle` and its schema `public`.
- `RENDER_GIT_COMMIT` is set in a one-off job.
- Render expands `$` in a job's start command.
- The runtime image (`denoland/deno:2.9.8`) runs a Deno
  program importing `npm:postgres@4.1.1` in a one-off
  job against the internal URL (the probe itself).
- The cluster also holds Render's `postgres`
  (superuser), `datadog`, `primaryuser`, `render_conn`
  (login), and `render_mgmt` (no login).

Measured by the master session on the local Render CLI
v2.38.0 (`render services update --help`, read-only):
`--auto-deploy` is a boolean flag, "Enable auto-deploy";
the help names no trigger mode (Decision 15).

Measured by the master session on the Render CLI
v2.40.0 against the live services, 2026-12-02: `render
deploys create OWNER --commit SHA` is refused, `cannot
deploy cron job service … by commit reference ID`
(Render's API reference says of `commitId`, "Not
supported for cron jobs", and "Defaults to the latest
commit on the service's connected branch"). Without
`--commit` it is accepted, and both its answer and the
deploy's `deploys list` row name the commit as
`commit.id`. `render services update -o json` answers
the service under `data` (Decision 15). A WEB deploy
that reads `live` does not yet own the route:
`/status` on the apex named the build before just
after the deploy read `live`, and SHA when read again
four minutes later. Render's deploy documentation
(render.com/docs/deploys) has the route move as the
deploy goes live and the old instance stopped 60
seconds later, with 30 more to exit (Decision 6, the
host probes).

Not measured when the design settled, each failing safe
before any data changes; The cutover records what each
read:

- What `--auto-deploy=true` sets, On Commit or After CI
  Checks Pass. Runbook step 3 runs `./bin/deploy --render
  TOKEN --auto-deploy on` before `off`, so the read-back
  of `on` proves the mapping before the wipe. A mismatch
  exits 1 naming the service, with nothing changed but
  that service's auto-deploy setting, which the operator
  resets in the dashboard.
- The final status a cron service's successful deploy
  reports in `deploys list -o json`, assumed `live`, and
  that list's shape: an array whose rows are a deploy
  or wrap one under `deploy`, each with a string `id`
  and `status` (Decision 6, the deploy wait). The host
  step's own OWNER deploy (Runbook, step 5) meets both
  first, before any data changes; a list it cannot read
  exits 1 naming what it lacks.
- `RENDER_GIT_COMMIT` in a cron service's one-off job;
  it was measured in a web service's. Without it the
  start command hands the verb an empty or unexpanded
  `FA_GIT_SHA`, which it refuses (`FA_GIT_SHA must be 40
  lowercase hex`) before it connects.
- The full host step against Render's own login.
  Layer 1 pins its statements; `./bin/test postgres` pins
  its verifiers and runs the whole statement list as a
  non-superuser CREATEROLE and CREATEDB login that owns
  its database and that database's schema `public`;
  before the operator's live run, the master rehearses
  the program against a
  throwaway local Postgres 18 container shaped like the
  facts above (a non-superuser CREATEROLE and CREATEDB
  login owning the database and schema `public`;
  `datadog`, `primaryuser`, and `render_conn` present).
  Its setup makes schema `public` owned by the login
  itself (`ALTER SCHEMA public OWNER TO <login>`), not by
  `pg_database_owner`, the default since Postgres 15, as
  measured on Render; otherwise step 3's `ALTER SCHEMA`
  fails for a reason production does not have. After
  the step, it reads `pg_auth_members` for the login's
  memberships in `fa_owner` and confirms ADMIN only: the
  self-grant's SET cleared, the creator's grant
  untouched. That rehearsal is a pre-deployment step,
  not a suite test. The live run is one transaction: it
  lands whole or not at all.

Told by the operator: external access to the database
is closed (the IP allow list is empty) and stays closed,
so the first login also runs as a one-off job; auto-deploy is
on for the web service and may go off for the cutover;
the seed mode is `mock-data`; there is no other live
database; downtime is to be as little as required; the
hosted names stay.

From Render's documentation:

- A one-off job runs on "the base service's most recent
  successful build artifact" with "all of the base
  service's configured environment variables"; a cron
  job may be the base service (`crn-` ids); a job is
  billed per second at its plan's rate; a job's logs
  reach the workspace's log stream
  (render.com/docs/jobs).
- A cron job service needs a schedule; it is billed per
  second of run time with "a minimum monthly charge of
  $1 per cron job service"; on Docker it runs the
  image's CMD unless a Docker Command is set
  (render.com/docs/cronjobs).
- Cron jobs can send requests on the private network,
  which spans services "deployed in the same region and
  … the same workspace" (render.com/docs/private-network);
  allow-list rules "apply only to connections that use
  your database's external URL"
  (render.com/docs/postgresql-creating-connecting).
- A web deploy whose new instances are not all healthy
  within 15 minutes is cancelled and Render "continues
  routing traffic to your service's existing instances"
  (render.com/docs/health-checks); with Auto-Deploy
  **Off** a service deploys only manually; overlapping
  deploys follow the workspace's Wait or Override policy
  (render.com/docs/deploys).

## Problem

Items 0e through 0h change what a live database must
hold and who may touch it, and none alters a database in
place: the seed refuses one whose `fa_message_pairs`
exists (`assertEmptyDatabase`, `server/seed.ts`), and
boot and seed refuse a master-era database (0h Goal 1,
`assertNoLegacyMessageTables`,
`server/postgres-gate.ts`). So the live ledger is wiped
and reseeded at the ledger's deploy. Today that is
`./bin/deploy --render TOKEN --postgres MODE`: a wipe job and
a seed job on the web service, then `render restart`.
Three facts break it.

1. **The new binary cannot serve the old database.**
   0h's legacy gate refuses a master-era database at boot
   and at seed, and without it every read would fail. The
   database and the serving binary must change in one
   ordered act: wipe, seed, then serve the commit.
   Wipe and reseed is the only upgrade path (operator
   ruling): there is no `migrate` verb.
2. **A job has its base service's environment and
   build.** Under 0f, `serve` connects as an `fa_api`
   member through `FA_POSTGRES_API_URL`, and every owner
   verb as an `fa_owner` member through
   `FA_POSTGRES_OWNER_URL`. A job on the web service
   holds the api login, and runs whatever build the web
   service last made.
3. **The outside door is closed.** Owner verbs cannot
   run from the operator's machine (0f's recommendation)
   against the external URL.

## Intent

The operator's one deploy of the ledger lands it on the
live database, as the owner, with the build that will
serve, and proves the result — or stops before the wipe
when it cannot. No owner credential ever sits on the web
service.

## Goals

- A Render **owner service** whose only database
  credential is an `fa_owner` member's internal URL, and
  whose build is the commit the web service serves.
- One command, rerunnable from the top: guards →
  discovery → auto-deploy off → owner service deployed at
  SHA → wipe job → seed job → web service deployed at SHA
  → probes → auto-deploy on. Each step waits and names
  its failure; nothing runs after a failure.
- Downtime no longer than wipe, seed, and the web
  deploy.
- The command's exit 0 is the oracle: the live database
  holds `/migrations/0000-root`, as the seed reports it.

## Non-goals

- Migrating in place, and a `check` verb (TODO later
  work).
- Alerting (item 6).
- Renaming hosted services or the database.

## Anti-goals

- An owner credential on the web service, or in a job's
  stored start command.
- A step expected to fail. An expected red trains the
  operator to read past a red: the Sin of Swallowed
  Failures with a person in the loop.
- A wipe before every guard and the owner build pass.
- A cron service left on the image's `CMD`, which is
  `serve`: it would start a server holding the owner
  credential on schedule.

## Depends on

Sibling specs: `fa-prefix-design.md` (0e),
`ledger-fence-design.md` (0f), `fa-git-sha-design.md`
(0g), `ledger-migrations-design.md` (0h). All four have
landed beneath this branch; each item below is marked
met, changed, or void against the code that proves it.

1. **0e — met; one sentence changed.**
   `FA_POSTGRES_API_URL`, `FA_POSTGRES_OWNER_URL` (one
   name per login, operator ruling, 2026-11-25),
   `FA_JWT_HMAC_SIGNING_KEY`,
   `FA_PORT`, `FA_TRUSTED_PROXY_HOPS`; edges
   `RENDER_API_KEY`, `RENDER_GIT_COMMIT`, and
   `RENDER_GIT_REPO_SLUG` (`tests/fa-prefix.test.ts`).
   Changed: Render sets `PORT`, not `FA_PORT`; boot
   requires `FA_PORT` (`readListenEnv`, `server/boot.ts`),
   so the operator sets it on WEB (Runbook, Render before
   the cutover, step 2).
2. **0f — met, with consequences** (decision 14 "Render
   as a host"). 0f keeps the fence SQL and the verbs,
   and gives this item every Render path: `deploy`'s
   Render branch, the Render branches of
   `bin/postgres-wipe` and `bin/postgres-seed`, the owner
   service, Render's host step (the self-grant), the api
   login, the host-login CONNECT grant, and the first
   live run. 0f has no `migrate` verb. The seed, as
   `fa_owner` (`POSTGRES_OWNER_ROLE`,
   `api/schema-postgres.ts`) in its one transaction
   (`seedTransaction`, `api/backend-postgres.ts`), creates
   each absent role of `FA_ROLES` — `fa_api` alone —
   takes the database-level rights back from PUBLIC
   (`REVOKE CONNECT, TEMPORARY … FROM PUBLIC`, `GRANT
   CONNECT … TO fa_api`), and builds the schema and the
   fence (`postDatabaseReduction`). It refuses and rolls
   back when PUBLIC still holds one of those rights
   (`PublicStillHoldsError`), which it does unless
   `fa_owner` owns the database and schema `public`: so
   the host step's two ALTERs precede the first seed.
   `fa_owner` (NOLOGIN, CREATEROLE) and the owner login
   are the host step's (`compose-host-init.sql`);
   compose's api login is made after the seed, as
   `fa_owner`, by `compose_api_login`
   (`bin/compose-lib`). Logins join one role each and
   carry the deployment's suffix (compose's `_compose`,
   so Render's `_render`). Void: "the first-login SQL
   copies 0f's role statements verbatim". 0f's host step
   is psql (`\getenv`, `\gset`, `\if`, and the password
   inside `CREATE ROLE`), so The host step records the
   role statement texts and a Layer-1 test ties them to
   `compose-host-init.sql` and `FA_ROLES` (Tests).
3. **0g — met; text changed.** Each verb reads
   `FA_GIT_SHA` once (`readGitSha`, `server/git-sha.ts`)
   after its arguments parse, so `--help` and `wipe
   --print-start-command` answer without it. It refuses
   an absent value (`missing required env FA_GIT_SHA`),
   an empty or malformed one (`FA_GIT_SHA must be 40
   lowercase hex`), and one the embedded build does not
   name (`FA_GIT_SHA is not the build`). A job's start
   command replaces the image's `CMD`, so the start
   command sets it: `env FA_GIT_SHA=$RENDER_GIT_COMMIT
   …`, which Render expands in the job (measured). `env`
   makes the assignment work whether or not Render runs
   the command through a shell. The web `CMD` already
   maps it (`Dockerfile`). 0g left
   `renderWipeStartCommand()` (`server/postgres-wipe.ts`,
   still `./render-out/fusion-angle wipe`) and the guns'
   Render branches to this item.
4. **0h — met; changed.** The binary's verbs are
   `serve`, `seed`, and `wipe` (`dispatch`,
   `server/main.ts`): no `check`, no `migrate`, no
   migration documents beyond the root. The seed lands
   `/migrations/0000-root` in its one transaction, the
   landing's first statement (`postSeedLanding`,
   `api/ledger-seed.ts`). `schema_marker` is retired,
   and the legacy gate (`assertNoLegacyMessageTables`)
   refuses a database holding it or a master-era table,
   at boot and at seed, so a database a pre-0h ledger
   binary seeded takes the wipe like a master-era one. Changed: boot reads the
   root (`assertLedgerRoot`, called by `assertBootable`,
   `server/postgres-gate.ts`), so the oracle gains it as
   a second witness (Oracle verification). Changed: the
   seed already prints a `seeded` line
   (`server/postgres-seed.ts`), with `gitSha` and `mode`
   but no root, so Decision 16 extends that one line.
   Boot's other refusals bind the order: WEB at SHA on a
   legacy or unseeded database fails its health check,
   and WEB pointed at an owner login refuses (`serving
   login holds …`).

## Approaches

### Where owner verbs run

1. **One-off jobs on a dedicated owner service
   (chosen, the master's decision).** The owner
   credential lives only in that service's environment;
   the web service never holds it. A job on it runs the
   owner service's latest successful build, so the
   command deploys the owner service at SHA first.
2. **Jobs on the web service, with
   `FA_POSTGRES_OWNER_URL` beside its
   `FA_POSTGRES_API_URL`.** Rejected: the owner
   credential would sit in the web service's
   environment.
3. **The operator's machine over the external URL
   (0f's recommendation).** Rejected: the operator
   closed the outside door.

### The owner service's type

1. **Cron job (chosen).** Idle between runs; per-second
   billing with a $1 monthly minimum; a valid base for
   one-off jobs (`crn-`); on the private network as a
   sender, which is all a Postgres client needs. Its
   required schedule runs `true` once a year
   (`0 0 1 1 *`): no owner verb is safe to run unwatched
   — `wipe` destroys, `seed` refuses a seeded database,
   and the image's `CMD` serves — so the schedule runs
   nothing.
2. **Background worker or private service.** Rejected:
   billed while running, and it must run something
   forever.

### How the deploy orders database and binary

1. **One command (chosen).** As in Goals. The owner
   build precedes the wipe, so the outage is wipe, seed,
   and the web deploy only.
2. **Two commands, `--postgres` then `--commit`.**
   Rejected: the first ends by restarting the old binary
   onto a database it refuses.
3. **A pre-deploy command.** Rejected: one forgotten
   unset wipes every later deploy.

### Which database `fa_owner` owns

**Transfer `fusion_angle` in place (chosen; the operator
keeps hosted names).** As 0f does on compose. One
database; Render's backups and connection strings keep
naming it; the owner's wipe drops the master-era
contents, which `fusion_angle` owns, because a schema's
owner drops every object in it.

## Decisions

1. **Live databases.** The one Render Postgres (the
   operator confirms no other). Compose, develop, and
   test clusters are tmpfs, seeded fresh on each start.
2. **Discovery.** `discover_render_ids` takes exactly
   one Postgres, one Docker web service, and one Docker
   cron job service — the owner — and refuses otherwise,
   listing what it found. The repository names no hosted
   service.
3. **Owner start commands.** Exactly
   `env FA_GIT_SHA=$RENDER_GIT_COMMIT
   ./render-out/fusion-angle <verb> [MODE]`, single-quoted
   in bash so the local shell never expands it. The only
   `$` in any start command is that one.
   `renderWipeStartCommand()` (`server/postgres-wipe.ts`)
   returns the wipe's, and a test pins it equal to
   `bin/postgres-lib`'s, so the printed and the run
   command agree.
4. **Every Render job runs on the owner service.** No
   job is ever created on the web service.
5. **Arguments.** On `--render`, `--postgres` requires
   `--commit` (today they are exclusive); `--commit`
   alone stays the code-only deploy; `--local` is
   unchanged.
6. **`--render TOKEN --commit SHA --postgres MODE`:**
   1. SHA equals `origin/master` (today's guard).
   2. Discovery (Decision 2). Then OWNER's jobs are
      listed, and the command refuses, naming the job,
      while one has not ended (`succeeded`, `failed`, and
      `canceled` have; any other status, or none, has
      not): a seed left running by an earlier run's
      timed-out wait could commit after this run's wipe.
   3. Auto-deploy **off** on WEB and OWNER (Decision 15);
      idempotent when already off.
   4. `render deploys create OWNER`, with no `--commit`:
      Render refuses a cron job a deploy by commit
      (Facts), so OWNER deploys the latest commit of its
      branch, which the SHA guard has just proved is SHA.
      Then the deploy wait: `render deploys list OWNER`
      every 5 s (`POLL_SEC`) under `DEPLOY_TIMEOUT_SEC`
      (1800 s) until that deploy ends. Exactly `live`
      succeeds, and OWNER's live deploy must name SHA as
      its commit: one that names another, or none, exits
      1 naming both, before the wipe;
      `*_failed`, `canceled`, or `deactivated` exits 1
      naming the deploy and its status; the bound exits 1
      naming the deploy and saying it may still be
      running. The CLI's own `--wait` has no bound.
   5. Wipe job on OWNER; wait.
   6. Seed job on OWNER with MODE; wait; require the
      seed's root line (Decision 16) in its log, naming
      SHA as its `gitSha` and MODE as its `mode`, then
      print the root line and the sign-ins. The log
      window opens at the job's `createdAt` in its
      `jobs create` answer, to the second, so Render's
      clock sets it, not the laptop's. Render may serve
      a finished job's last lines late, so the log is
      read up to 12 times (`JOB_LOG_READS`), 5 s apart
      (`JOB_LOG_POLL_SEC`), until the root line arrives;
      after the last read the command exits 1 naming the
      job and saying the seed may have committed and
      that its sign-ins are in that job's log in the
      dashboard. `./bin/postgres-seed` and
      `./bin/render-host-step` read their job's log
      through the same function.
   7. `render deploys create WEB --commit SHA`, then the
      deploy wait.
   8. The host probes, one function both paths call:
      `/status` on both apexes first, which must answer
      200 and name SHA as its `git-sha`, read up to 24
      times, 5 s apart, since a host may answer from the
      old instance for a while after the deploy goes
      live (Facts); then the pages and the 401 `--commit`
      probed before, and the `www.` redirects.
   9. Auto-deploy **on** on WEB and OWNER, only after
      the probes pass.
   10. The API-key revocation line.
   No `render restart`. Each wait has a named timeout;
   each failure exits 1 naming the step and the job or
   deploy id, and a wait that reaches its bound says the
   job or deploy may still be running. A failure after step 3
   leaves auto-deploy off on both — deploys stay manual,
   the safe side — and its last line says so and names
   `./bin/deploy --render TOKEN --auto-deploy on`. From the
   wipe job's creation until the probes pass, the line
   before it says the database may be wiped and names
   the rerun, `./bin/deploy --render TOKEN --commit SHA
   --postgres MODE`, with the real SHA and MODE (If the
   command exits 1).
7. **`--render TOKEN --commit SHA`** (code-only) also
   deploys OWNER at SHA before WEB, so the guns' jobs
   always run the serving build.
8. **Standalone guns.** `./bin/postgres-wipe` and
   `./bin/postgres-seed` with `--postgres render` run
   their job on OWNER, on its latest build; the seed
   keeps its `render restart` of WEB, right when both
   services run one build. Each refuses while an owner
   job has not ended, through the one refusal step 2
   of Decision 6 uses (`refuse_unended_owner_job`),
   before it creates its job; so does
   `./bin/render-host-step`, before it deploys.
9. **Rerun is the recovery.** A wipe is one implicit
   transaction; a seed is one transaction; `--postgres`
   always wipes.
10. **The JWT key rotates at the cutover.** A fresh
    `FA_JWT_HMAC_SIGNING_KEY`, so no token minted before
    the wipe verifies after it.
11. **Old variables leave after the deploy.**
    `POSTGRES_URL` holds `fusion_angle`'s password; once
    SHA is live the operator deletes it and the other
    pre-0e names from WEB.
12. **`fusion_angle`'s end state.** It is the host's
    first login, as `fa_root` is on compose. It keeps
    ADMIN on `fa_owner` (it created it), and the runbook
    leaves it no SET and no INHERIT, so it holds none of
    the owner's rights until it grants them back: a
    recorded Render seam beside the four superuser
    revokes, which `fusion_angle` cannot make. After the
    first seed it cannot connect to its database at all:
    it no longer owns it, its `fa_owner` membership
    inherits nothing, and the seed revokes CONNECT from
    PUBLIC (`postDatabaseReduction`,
    `api/backend-postgres.ts`), granting it to `fa_api`
    alone. Render's own URLs for the database connect as
    `fusion_angle`, so they are refused too; the host
    logins keep the CONNECT the host step grants them.
13. **Auto-deploy pauses for the cutover.** With it on,
    the push that lands the chain deploys SHA to WEB
    before the seed; boot refuses, Render keeps the old
    instance (health-checks doc), but the operator gets a
    failure to read past and the command's own deploy
    races it under the workspace's overlap policy. With
    both services off, the only deploy of SHA is the
    command's. `[skip render]` would cover only one push.

14. **The host step is a job on the owner service**,
    run by operator tooling that sends SCRAM verifiers,
    never by the product binary and never over the
    external URL (The host step). Approaches rejected:
    psql over a temporary `/32` (the operator keeps the
    door shut); a job on WEB (the host credential would
    sit beside the serving process); verifiers computed
    on the operator's machine and pasted as extra
    variables (two values per password that can
    disagree, found only when a login fails); the
    program inline in a `deno eval` start command
    (unlocked dependency, untested text, and quoting
    Render does not document).

15. **Auto-deploy is the command's to set.**
    - **The field.** Render's `PATCH /services/{id}`
      takes `autoDeployTrigger` — `commit` ("Deploy each
      time a commit is pushed to the service's linked
      branch"), `checksPass`, or `off` — and the
      deprecated `autoDeploy`, `yes` or `no`, where `yes`
      is `commit` and `no` is `off`; a request may not
      set both (api-docs.render.com, update-service).
      The operator's setting today is On Commit, which
      is `commit`, so **on restores `commit`**, never
      `checksPass`.
    - **The tool.** The Render CLI's `render services
      update <service> --auto-deploy=true|false -o json`
      (v2.38.0 `--help`), not a raw API call, as every
      Render path here uses the CLI. The function reads
      the returned service's `autoDeployTrigger` (or
      `autoDeploy` where only it is returned), requires
      `commit`/`yes` after on and `off`/`no` after off,
      prints `<service id> auto-deploy <value>` for each,
      and exits 1 naming the service otherwise. On
      v2.38.0 `--auto-deploy` is a boolean flag, "Enable
      auto-deploy", and the help names no trigger mode
      (measured by the master; Facts). What `true` maps
      to is confirmed by the operator's first live
      `--auto-deploy on`, Runbook step 3, before the
      wipe: its read-back exits 1 on a mismatch, with
      nothing changed but that service's setting, which
      the operator resets in the dashboard. A mismatch
      stops the runbook there, since Decision 6's step 9
      would meet it too. Tests stub the CLI; no
      agent runs it.
    - **Standalone.** `./bin/deploy --render TOKEN
      --auto-deploy off|on` runs discovery, sets both
      WEB and OWNER, prints each result, and exits. It is
      exclusive with `--commit`, `--postgres`, and
      `--local`.
    - **In `--commit … --postgres`.** Off after the
      guard and discovery; on only after the probes pass;
      left off on any failure (Decision 6).
    - **Not in code-only `--commit`.** It changes no
      database, so a push-triggered deploy racing it
      meets a database its boot accepts; pausing buys
      nothing there. And turning auto-deploy on at the
      end of an ordinary deploy would override an
      operator who left it off on purpose — a side effect
      a code deploy was never asked for.

16. **The seed reports the root it landed.** With no
    `check` verb, the oracle is read from the one writer
    of the root, after its commit. The seed already
    prints one `seeded` JSON line on stderr after its
    transaction commits (`server/postgres-seed.ts`):
    `{"at", "level": "info", "message": "seeded",
    "gitSha", "mode"}`. This item extends that one line,
    adding no second: `{"at", "level": "info", "message":
    "seeded", "gitSha", "mode", "root":
    "/migrations/0000-root", "pairHash": "<hex>"}`.
    `gitSha` and `mode` stay, since every line names the
    build (0g). `root` is the root pair's path and name;
    `pairHash` is its stored `pair_hash` in lowercase
    hex, as the landing's root statement answers it
    inside the transaction (`StatementAnswer.pairHashHex`,
    `shared/ledger-statement.ts`); the key is camelCase
    beside `gitSha`. No secret. The line carries no order
    against the sign-ins, which go to stdout. The deploy
    requires that line, with that root path and naming
    the run's `gitSha` and `mode`, in the seed job's log,
    and prints it. Why this and not a read
    afterwards: a later read needs the owner credential
    and a verb this release no longer ships, and the api
    cannot read `/migrations/` (no route serves it); the
    seed's commit is the only event that lands the root,
    and the seed is one transaction, so its line after
    commit is the event itself, not an inference. The
    line belongs to `server/postgres-seed.ts`, which
    compose's seed runs as well, so `./bin/deploy --local`
    shows it too.

## The owner service

Created once by the operator in the dashboard: **New →
Cron Job**, from the web service's repository and
branch, in the Postgres instance's region:

- Runtime **Docker**, the repository's `Dockerfile`.
- **Docker Command**: `true`. Never empty: the image's
  `CMD` is `serve`. Never an owner verb: none is safe
  unwatched.
- **Schedule** `0 0 1 1 *`.
- The smallest cron plan.
- **Auto-Deploy** Off in the creation form; the one
  command turns it on with WEB after the probes pass.
- Environment: `FA_POSTGRES_OWNER_URL`, the internal URL
  with `fa_owner_render` and its password. No signing
  key, no port. For the host step's one job it also
  holds, then loses, `FA_POSTGRES_HOST_URL` and
  `FA_POSTGRES_API_URL` (The host step).
- Name: the operator's (the repository names none).

## Runbook

Every `./bin/deploy` form and `./bin/render-host-step`
refuse a checkout that is not clean — an uncommitted
change or an untracked file — before any Render call,
reruns after a wipe included, so the operator keeps the
checkout a step names clean for the whole cutover. Two
are named: the `ledger-cutover` worktree, for step 3
alone, before the merge; and the main checkout, on
`master`, from step 4's merge to the end.

### Compose (every local run)

Nothing by hand. 0f's first-login SQL runs as `fa_root`
on each fresh cluster, and `./bin/deploy --local 8080
--postgres mock-data` runs the same verbs as the owner.
It is the rehearsal.

### The host step (Render, once)

0f's host step — what the host's first login does
once — runs on Render as `fusion_angle`, through a
one-off job on the owner service: the owner service is
privileged and never serves, and the outside door stays
shut. It is operator tooling, not product: the binary
never creates a login or handles a database password
(0f), so the step is its own program,
`bin/render-host-step.ts`, which the image carries for
this job alone (`Dockerfile` copies it, `deno.json`, and
`deno.lock` to `/srv/host/`), and `./bin/render-host-step
TOKEN --commit SHA` refuses while an owner job has not
ended (Decision 8), deploys the owner service at SHA,
then starts and watches the job from the operator's
machine. `serve` never runs it.

**Inputs, by environment only.** The job reads three
variables of the owner service:

- `FA_POSTGRES_HOST_URL` — Render's internal database
  URL for `fusion_angle`, present only for this job;
- `FA_POSTGRES_OWNER_URL` — the owner login's URL,
  which the owner service keeps;
- `FA_POSTGRES_API_URL` — the same name and value as
  WEB's, present only for this job.

Each login's name and password come from its URL, so
each password is typed once per service and the job can
never set a password its URL does not carry. Login names
must match `^fa_[a-z0-9_]+$` (0e), and passwords must be
printable ASCII, so no SASLprep difference arises; a
fresh `openssl rand -hex 32` is both.

**No cleartext leaves the job.** The program computes a
SCRAM-SHA-256 verifier for each password in the job
(PBKDF2-HMAC-SHA-256, 4096 iterations, a fresh 16-byte
salt; `SCRAM-SHA-256$4096:<salt>$<StoredKey>:<ServerKey>`,
base64, as Postgres stores it) and sends only the
verifier in `PASSWORD '…'`, so neither the wire, the
statement log, nor `pg_authid` ever sees a password. A
verifier is checked against that exact pattern before it
is interpolated, since a utility statement takes no bind
parameters. The start command holds no `$` and no
secret:

```text
deno run --frozen --cached-only --config ./host/deno.json
    --allow-net
    --allow-env=<the three names and bin/build's PG* list>
    ./host/render-host-step.ts
```

`--cached-only` holds the job to the image's cache: the
local rehearsal saw it ask `registry.npmjs.org` for the
`postgres` packument at its first connect, though the
cache sufficed.

The program prints one JSON line per step, naming roles
and the database, never a URL, password, or verifier.
An error prints one line, chosen by its kind:

- A Postgres server error prints `{"level": "error",
  "step", "code", "message"}`: the step, the SQLSTATE,
  and the server's message. A server message can quote
  statement text (`syntax error at or near …`); the
  verifier's pattern check before interpolation is what
  keeps a verifier out of it.
- The program's own refusal of an input prints its
  fixed message, which names the variable and never its
  value. Only messages on the program's own allowlist
  print, as `safeErrorMessage`
  (`server/postgres-gate.ts`) passes the verbs'.
- Any other error — connection, DNS, TLS, timeout, or
  driver — prints the fixed line `{"level": "error",
  "step", "message": "host step failed"}`, naming the
  step. Never `String(error)` nor the error's message:
  that text can carry the host URL with `fusion_angle`'s
  password.

**One transaction**, as `fusion_angle`. Each role is
created only when absent, and each login's password is
set on every run, so a rerun before the first seed
rotates passwords and changes nothing else. After the
first seed `fusion_angle` cannot connect to the database
(Decision 12), so a rerun is refused at connect and
changes nothing. The role statements are these
texts, `<owner login>` and `<api login>` read from the
two URLs:

- `CREATE ROLE fa_owner NOLOGIN CREATEROLE`, as
  `compose-host-init.sql` creates it;
- `CREATE ROLE <owner login> LOGIN IN ROLE fa_owner`;
- `CREATE ROLE fa_api NOLOGIN`, as `FA_ROLES`
  (`api/schema-postgres.ts`) creates it;
- `CREATE ROLE <api login> LOGIN IN ROLE fa_api`, as
  `compose_api_login` creates compose's;

each inside `DO $$ BEGIN IF to_regrole('<name>') IS NULL
THEN … END IF; END $$`, and each login's password set by
a separate `ALTER ROLE <login> PASSWORD '<verifier>'`.
0f's host step is psql (`\getenv`, `\gset`, `\if`, and
the password inside `CREATE ROLE`), so its text cannot
run here verbatim; the guard moves into `DO`, and the
password into the `ALTER ROLE` every run makes. A `DO`
block needs plpgsql USAGE, which PUBLIC keeps on Render
(0f decision 14's superuser seam). The program cannot
import `api/` (only it, `deno.json`, and `deno.lock`
reach `./host/`), so a Layer-1 test ties its `fa_owner`
and `fa_api` texts to `compose-host-init.sql` and
`FA_ROLES` (Tests).

The steps, in this order:

1. Create `fa_owner` and the owner login; `ALTER ROLE`
   the owner login's verifier.
2. `GRANT fa_owner TO CURRENT_USER WITH SET TRUE,
   INHERIT FALSE` (0f decision 14's self-grant).
3. `ALTER SCHEMA public OWNER TO fa_owner`; then
   `ALTER DATABASE <current_database()> OWNER TO
   fa_owner` (the name read from the database and
   quoted as an identifier). Schema first: `ALTER
   SCHEMA … OWNER` needs CREATE on the database, and
   once `fa_owner` owns the database `fusion_angle`
   holds CREATE there only through a membership that
   inherits nothing, so the other order fails 42501
   (measured on Postgres 18.4 by the local rehearsal
   and pinned by `./bin/test postgres`).
4. `SET LOCAL ROLE fa_owner`; create `fa_api` and the
   api login; `ALTER ROLE` the api login's verifier.
5. Still as `fa_owner`, `GRANT CONNECT ON DATABASE <db>
   TO datadog, primaryuser, render_conn` (0f decision
   14's host seam).
6. `RESET ROLE`; `REVOKE SET OPTION FOR fa_owner FROM
   CURRENT_USER`.

Any failure rolls the whole step back.

Steps 1 and 3 are compose's host step, in its order,
with the self-grant between them, as 0f decision 14 and
`compose-host-init.sql`'s header require of a
non-superuser host. `fa_api` is made in step 4, as
`fa_owner`, so its login exists before the one command;
`seed` finds it present and creates no role. Its text is
`FA_ROLES`'s and its creator the seed's, so the host
step and the seed would make the same role, and
`fa_owner` holds ADMIN on it as on compose.

The CONNECT grant to Render's three host logins is 0f's
recorded host seam (decision 14): Render operates the
cluster with them, and CONNECT alone reaches nothing of
ours. It runs here, before the first seed, because the
seed revokes CONNECT from PUBLIC only, so a named grant
survives it and every reseed and wipe, and granting first leaves no
window in which Render's logins are refused (accepted by
the master session). `render_mgmt` cannot log in and
`postgres` is a superuser, so neither is named; another
refused host login is added here.

The old binary keeps serving through the step: it
connects as `fusion_angle`, whose tables are untouched
until the wipe. The four superuser revokes stay Render's
recorded seam (0f decision 14).

### Render, before the cutover

1. In the Render dashboard, and a terminal on the laptop
   in no checkout: create the owner service and measure
   it; nothing else changes.
   - On the laptop, mint a fresh password for
     `fa_owner_render` and one for `fa_api_render`
     (`openssl rand -hex 32` each), and write each
     login's internal URL from Render's internal
     database URL.
   - Create the owner service (The owner service),
     Auto-Deploy Off. Its first build is the current
     `master`; nothing runs it. Its environment:
     `FA_POSTGRES_OWNER_URL` (the `fa_owner_render`
     URL), and for the host step `FA_POSTGRES_HOST_URL`
     (Render's internal database URL) and
     `FA_POSTGRES_API_URL` (the `fa_api_render` URL,
     which step 2 saves on WEB under the same name).
   - Read its creation deploy's final status in its
     dashboard Events (or `render deploys list <OWNER
     id> -o json`). It must read `live`: every OWNER
     deploy the commands make must end exactly that.
   - Run one one-off job on it, `render jobs create
     <OWNER id> --start-command 'printenv
     RENDER_GIT_COMMIT' --confirm -o json`: the
     dashboard lists a service's one-off jobs and
     creates none (render.com/docs/one-off-jobs). The
     command is exactly that:
     a bare `printenv` writes every secret on the
     service to the job's log. Its log must show 40
     lowercase hex, the commit it built: every owner
     verb's start command passes that variable as
     `FA_GIT_SHA`, and a verb without it refuses.
   - If either check fails, stop: production is
     untouched. Delete the owner service and raise it;
     the design needs a change before step 2.
2. In the dashboard, WEB → Environment, **Save only**:
   `FA_POSTGRES_API_URL` (the `fa_api_render` URL from
   step 1: the same name and value the owner service
   holds for the host step's one job), a fresh
   `FA_JWT_HMAC_SIGNING_KEY`, `FA_PORT` (`PORT`'s
   value, 10000 by default), `FA_TRUSTED_PROXY_HOPS` if
   `TRUSTED_PROXY_HOPS` is set. Keep the old names: the
   old binary reads them until SHA is live.
3. `./bin/deploy --render TOKEN --auto-deploy on`, then
   `./bin/deploy --render TOKEN --auto-deploy off`, both run
   in the clean `ledger-cutover` worktree, before the
   merge: master's `./bin/deploy` has no `--auto-deploy`
   until step 4's merge. The
   read-back of `on` proves what `--auto-deploy=true`
   sets before any data changes (Decision 15); a
   mismatch exits 1 naming the service, and the operator
   resets that setting in the dashboard and stops. Where
   Render returns only the deprecated `autoDeploy`, `on`
   prints `Warning: <service id> auto-deploy trigger
   unverified`: the operator opens each named service's
   settings in the dashboard and confirms Auto-Deploy
   reads On Commit before going on. Then `off` prints
   both services' setting as `off`.
4. In the main checkout, on `master`: merge the chain
   and push `master`. Nothing deploys. Then `git fetch
   origin` and `SHA="$(git rev-parse origin/master)"`.
   Every later command runs in this checkout.
5. `./bin/render-host-step TOKEN --commit "$SHA"`, run
   in the main checkout, on the merged `master` and
   clean: it deploys OWNER at SHA (which carries the
   host step),
   then runs the step's job and reads its log the way
   The deploy reads the seed's (Decision 6, step 6).
   Exit 0 prints each step's line; go on to step 6.
   Before the first seed a rerun of this step is safe:
   it sets the same roles and new verifiers. It exits 1
   in three ways:
   - The job failed or was canceled: `Error: host-step
     job <id> failed` (or `canceled`). The step's own
     error line, naming its step, is in that job's log in
     the dashboard. Its statements run in one
     transaction: a line naming any step but `close`
     means none landed. Fix the cause and rerun this
     step; stopping instead leaves production as after
     step 4. A line naming `close` may follow a commit,
     which a rerun settles.
   - The wait reached its 180 s bound: `Error:
     host-step job <id> timed out (<status>); it may
     still be running`. Wait in the dashboard for the
     job to end, then read its log there: a `"step":
     "commit"` line means the step committed; go on to
     step 6. Without it, treat the job as failed.
   - The job succeeded, but its log could not be read
     (the `render logs` call failed, its answer was not
     JSON, it lacked the `"step":"commit"` line after
     12 reads, or the `jobs create` answer carried no
     `createdAt`): `Error: host-step job <id> succeeded
     and may have committed`. The step committed; its
     lines are in that job's log in the dashboard.
     This is not a failed step. Rerun this step once: a
     single failed `render logs` call does not recur.
     If the rerun exits 0, go on to step 6. If it exits
     1 the same way, the cause recurs, and The deploy's
     seed log read will meet it after the wipe: stop
     here, in the after-step-5 window, and raise it.
     Should the site go down while stopped, go on with
     step 6 and The deploy anyway: it ends at `Error:
     seed job <id> succeeded and may have committed`,
     and that entry of "If the command exits 1"
     finishes the cutover from the dashboard's job log.
6. In the dashboard, owner service → Environment,
   **Save only**: delete
   `FA_POSTGRES_HOST_URL` and `FA_POSTGRES_API_URL`.
   Then read both services' variables by name: the owner
   service keeps `FA_POSTGRES_OWNER_URL`, and WEB holds
   `FA_POSTGRES_API_URL` (step 2). After this step, no
   command reads either service's variables before the
   wipe job.

Where production stands if the operator stops early:

- **After step 3:** auto-deploy is off on both
  services and nothing else changed. To abandon the
  cutover, `./bin/deploy --render TOKEN --auto-deploy on`
  from the `ledger-cutover` worktree restores On Commit.
- **After step 4:** `master` holds the ledger build and
  auto-deploy stays off. The old build keeps serving.
  No one may deploy WEB from `master` ("Deploy latest
  commit") or turn auto-deploy on before The deploy:
  the ledger build's boot refuses the legacy database,
  Render keeps the old instance serving, and a failed
  deploy is left to read past.
- **After step 5:** once the host step has committed,
  schema `public` belongs to `fa_owner`. An old WEB
  instance that restarts in this window may be refused
  its boot DDL, and the site is down until The deploy.
  Keep the window short. The operator stops in it only
  where step 5 says to, when its log read fails twice;
  the remedy for an outage in it, stopped or not, is to
  go on with step 6 and The deploy.

### The deploy

Run in the main checkout, on `master` as step 4's merge
left it, and clean. The block detaches HEAD at SHA and
ends by checking `master` out again, which works there
and not in the `ledger-cutover` worktree: a worktree
cannot check out `master` while the main checkout holds
it. Every rerun, and every other command "If the command
exits 1" names, runs in this checkout too.

```bash
git fetch origin
SHA="$(git rev-parse origin/master)"
git checkout --detach "$SHA"
./bin/test validate browser
./bin/deploy --local 8080 --postgres mock-data   # rehearse; Ctrl-C
./bin/deploy --render TOKEN --commit "$SHA" --postgres mock-data
git checkout master
```

The site errors from the wipe until SHA is live on WEB.

### If the command exits 1

A refusal at the door names no step and no id (the first
entry). Past the door, the error lines name the step and
its job or deploy id; once auto-deploy has been turned
off, the last line names `./bin/deploy --render TOKEN
--auto-deploy on`. What holds depends on the step:

- **Refused at the door** (the checkout is not clean):
  the first line reads `Error: working directory is not
  clean.`, the next lines list each changed or untracked
  file as `git status --porcelain` does, and the last
  reads `Commit, then run this again; amend the commit to
  fix what a run finds.` Nothing else prints, and no
  line names auto-deploy: this run turned nothing off.
  It made no Render call and changed nothing, so
  production is untouched by it, standing where it stood
  before the command: on a first run, the old build
  serving the old database; on a rerun, where the earlier
  run's entry below left it. Commit what the lines list,
  or remove it, then rerun the same command.
  `./bin/test validate browser`, `./bin/deploy --local`,
  and `./bin/render-host-step` refuse the same way, with
  the same remedy.
- **Before the wipe** (the SHA guard, discovery, an
  unended owner job, auto-deploy off, the OWNER deploy):
  production is untouched, the old build serving the
  old database. An unended job is named: wait in the
  dashboard until it ends. An OWNER deploy that names
  another commit means `origin/master` moved after the
  guard read it: run the block again from `git fetch
  origin`. Fix the cause and rerun the
  same command; to stop instead, and if the last line
  names it, run `./bin/deploy --render TOKEN --auto-deploy
  on`.
- **From the wipe through the probes** (the wipe, the
  seed, its log and root line, the WEB deploy, a
  probe): the database may be wiped and the site errors.
  The line before the last reads `Error: the database
  may be wiped; rerun ./bin/deploy --render TOKEN --commit
  SHA --postgres MODE`. Rerun exactly that: it wipes and
  seeds again and prints new sign-ins (any printed
  before are void). Turning auto-deploy on does not
  restore the database. A job wait that timed out names
  the job as maybe still running; wait for it to end in
  the dashboard, since the rerun refuses while it runs.
- **A wipe job that refused before connecting.** When
  the wipe job's log in the dashboard reads `missing
  required env FA_GIT_SHA` or `FA_GIT_SHA must be 40
  lowercase hex`, the job never reached the database:
  it is untouched, though the command's lines say it
  may be wiped, and the old build serves it. A rerun
  meets the same refusal every time, so do not rerun.
  Leave auto-deploy off (master holds the ledger build)
  and raise it: Render does not set
  `RENDER_GIT_COMMIT` in the owner service's jobs, which
  step 1's `printenv` check is there to catch. When the
  log reads `missing required env FA_POSTGRES_OWNER_URL`
  instead, the database is untouched in the same way,
  and the cause is the owner service's environment: it
  has lost that variable, which step 6 keeps. Put it
  there again, with step 1's `fa_owner_render` URL and
  **Save only**, then rerun the same command.
- **The seed job succeeded but its log lacks the root
  line or could not be read** (`Error: seed job <id>
  succeeded and may have committed`, with no root-line
  line before it; that case is the next entry): the
  seed has most likely committed. Open that job's log
  in the dashboard; a committed seed's `seeded` line
  and sign-ins sit there. If it holds them, run the
  code-only `./bin/deploy --render TOKEN --commit SHA`,
  then `./bin/deploy --render TOKEN --auto-deploy on`.
  Otherwise, rerun.
- **The seed's root line names another build or
  mode** (`Error: seed job <id> root line does not
  name gitSha SHA and mode MODE`, then the `succeeded
  and may have committed` line): a seed committed, but
  not this run's. Its root line, in that job's log in
  the dashboard, names the `FA_GIT_SHA` the job ran
  with and the mode it was given. Do not run the
  code-only deploy: it would put WEB at SHA on a
  database another build or mode seeded, behind
  sign-ins this run never printed. Rerun the line
  before the last, which deploys OWNER at SHA again,
  then wipes and seeds again. If the rerun prints the
  same line, the owner service's jobs do not run the
  build its deploy names (or the command and the seed
  disagree on the mode): a rerun cannot fix that, so
  leave auto-deploy off and raise it; the site errors
  until it is fixed.
- **After the root line and sign-ins printed**, the seed
  has committed: when the WEB deploy or a probe fails
  again on rerun, the code-only `./bin/deploy --render TOKEN
  --commit SHA` brings WEB to SHA against the reseeded
  database without another wipe; then `./bin/deploy --render
  TOKEN --auto-deploy on`.
- **After the probes pass** (turning auto-deploy on):
  production serves SHA. Run `./bin/deploy --render TOKEN
  --auto-deploy on`; on a read-back mismatch, set On
  Commit in the dashboard.

### After the deploy

- WEB → Environment, **Save only**: delete
  `POSTGRES_URL`, `JWT_HMAC_SIGNING_KEY`, and
  `TRUSTED_PROXY_HOPS`. WEB holds no `PORT` to delete:
  Render supplies that one to a web service itself.
- Revoke `TOKEN` at the printed link.

## Oracle verification

The command exits 0 only when all hold:

- The seed job succeeded and its log carries the root
  line (Decision 16): `/migrations/0000-root` landed in
  the seed's committed transaction. The command prints
  it.
- SHA is live on WEB: boot accepted the reseeded
  database. Its gates (`assertBootable`,
  `server/postgres-gate.ts`) read the root
  (`assertLedgerRoot`) before it listens, so a live SHA
  is the root's second witness, read by the serving
  login.
- Every host probe answers: the pages 200 and
  `/api/organizations` 401 on both apexes, both `www.`
  hosts 301 to their apex, and `/status` on both apexes
  200 with SHA as its `git-sha` (0g) — the build the
  public route serves, read by the command itself.

## Tests

Layer 1, `render`, `git`, and `curl` stubbed on `PATH`,
a stub `~/.render/cli.yaml`, the `render` stub recording
argv and answering from a table:

- `tests/deploy-cli.test.ts`: "deploy --commit plus
  --postgres exits 1" becomes `--render` with
  `--postgres` and no `--commit` exits 1; `--local` with
  `--commit` still exits 1.
- `tests/deploy-render-cli.test.ts` (new): the happy
  path records, in order, owner deploy and its deploy
  wait, wipe job on OWNER, seed job on OWNER, web deploy
  and its wait, probes, and exits 0 printing the root line
  and the sign-ins. Failures of the owner deploy, the
  wipe, the seed, the web deploy, and a probe each exit
  1 and record no later step. A seed job that succeeds
  but whose log lacks the root line exits 1 naming it,
  before the web deploy, after 12 reads 5 s apart; a
  root line naming another `gitSha` or `mode` exits 1;
  a root line that arrives on a later read is found;
  the log window opens at the seed job's `createdAt`.
  No `jobs create` names WEB. No `render restart`. Every
  start command is Decision 3's, with
  `$RENDER_GIT_COMMIT` unexpanded. Discovery with zero
  or two cron services refuses before any deploy. The
  code-only `--commit` path deploys OWNER before WEB.
- The seed's root line, under `./bin/test postgres`: a seed
  of an empty schema prints exactly one `seeded` line
  after its transaction commits, keeping `gitSha` and
  `mode`, whose `root` is `/migrations/0000-root` and
  whose `pairHash` equals that row's stored `pair_hash`;
  a refused seed (non-empty database) prints none. The
  raw line holds `bin/postgres-lib`'s `ROOT_LINE_MARK`
  and `"gitSha":"<sha>"` and `"mode":"<mode>"` as the
  deploy greps them.
- `tests/postgres-gun-cli.test.ts` and
  `tests/postgres-wipe.test.ts`: the guns' jobs target
  OWNER; `renderWipeStartCommand()` equals the lib's
  wipe start command.

- In `tests/deploy-render-cli.test.ts`, auto-deploy:
  the `--postgres` path records `services update` with
  `--auto-deploy=false` for WEB and OWNER after
  discovery and before the OWNER deploy, and with
  `--auto-deploy=true` for both only after the probes; each failure case records no
  `--auto-deploy=true` and its stderr's last line names
  `./bin/deploy --render TOKEN --auto-deploy on`. The
  standalone `--auto-deploy off|on` records one update
  per service and prints each returned value; a
  returned value that does not match exits 1 naming the
  service; `--auto-deploy` with `--commit`,
  `--postgres`, or `--local`, or a value other than
  `off`/`on`, exits 1 with the usage. The code-only
  `--commit` path records no `services update`.
- `tests/render-host-step.test.ts` (new), Layer 1: the
  program's pure parts — the statement list for given
  login names, database name, and verifiers, in the
  order The host step gives; refusal of a login name
  outside `^fa_[a-z0-9_]+$`, of a non-ASCII password, of
  a verifier off the pattern, and of a missing variable,
  each naming the variable and printing no value; and
  the verifier's shape (iterations 4096, 16-byte salt,
  32-byte keys). The role texts: the program's
  `fa_owner` creation equals `compose-host-init.sql`'s
  `CREATE ROLE fa_owner NOLOGIN CREATEROLE`, and its
  `fa_api` creation equals `FA_ROLES`'s, so the host
  step and 0f cannot drift. The error lines: a thrown
  error that is not a server error, whose message
  carries a decoy URL, prints the fixed `host step
  failed` line naming the step and no part of the URL.
  The gun's source:
  discovery, a job on OWNER only, the fixed start
  command with no `$`.
- `tests/pg-render-host-step.test.ts` (new, `./bin/test
  postgres`): a login whose verifier the program
  computed connects with its password and is refused
  with another, so Postgres accepts the verifiers; and
  the whole statement list, run in one transaction as
  a non-superuser CREATEROLE and CREATEDB login that
  owns its database and schema `public` and holds the
  creator's ADMIN on `fa_owner`, lands and leaves
  Decision 12's end state: `fa_owner` owns both, the
  host login keeps ADMIN only (its self-grant stays,
  every option false), and both logins sign in with
  their passwords.
- A `Dockerfile` source pin: the runtime stage copies the
  program, `deno.json`, and `deno.lock` to `/srv/host/`,
  and its `CMD` still serves.

The verbs themselves are 0f's and 0h's, pinned there.
The full host step's first live run is the operator's,
after the master's local rehearsal (Facts, Not
measured): it is one transaction, so it lands whole or
not at all, and rerunning it before the first seed is
safe; after it, a rerun is refused at connect
(Decision 12).

## Docs

- AGENTS.md: the Render `--postgres` line gains
  `--commit SHA`; `./bin/deploy --render TOKEN --auto-deploy
  off|on` and `./bin/render-host-step TOKEN --commit SHA`
  joins the command list; `postgres-lib`'s inline-program count
  matches the file (six on master).
- ARCHITECTURE.md's operator section: the owner service,
  the one command, and the Render host step beside 0f's
  compose account.
- TODO.md item 6: its `./bin/deploy --render TOKEN
  --postgres mock-data` gains `--commit SHA`, and its
  sentence that seed and wipe run as jobs "inside it"
  now names the owner service.

## Close-out

After the operator reports exit 0: one commit, rebased on
master, removes the 0i bullet, the critical path's count
and 0i sentence, and every `## Sequencing` mention of 0i
as pending (Close protocol). No pin flips; the deploy's
output is the record.

## Left to the builder

- Function names in `postgres-lib`; how a deploy's status
  is read from `deploys list -o json`.
- The host step program's structure, within The host
  step's inputs, statements, and output.
- The stub table's format; the named timeouts' values.

## Open for the operator

1. **Create the owner service** in the dashboard (The
   owner service), at the cron plan's $1 monthly
   minimum, and paste the three variables the host step
   needs, two of them for one job only.
2. **Read the unmeasured facts as they meet you** (Facts,
   Not measured): the `--auto-deploy on` of Runbook
   step 3 confirms what `true` sets; the host step's OWNER
   deploy meets the cron service's deploy status; and
   the first wipe job meets `RENDER_GIT_COMMIT`, refusing
   before it connects if it is absent.
3. **Password rotation after the cutover.** The host
   step cannot rotate a login's password once the first
   seed has run: `fusion_angle` can no longer connect to
   the database (Decision 12). A later rotation needs
   another route — the host step run from the
   maintenance database, or an `fa_owner` grant of
   CONNECT to the host login — a design decision outside
   this item. Raise it before the live host step.

## Integration onto master

The chain, items 0e to 0i and the fixes its review,
rehearsal, and walks found, was built on `c36020172`.
Master then gained the faster suites, the SHA result
cache, the duration alarm, the clean tree at every door
with every script under `bin/`, and the workbox on one
page: sixty-one commits, ending at `0d011eb6a`. The chain
was rebased onto that, the review of the rebase was
answered, and the history was then folded so that no
commit that lands fails a test: a design commit and a
feature commit for each item, each pure rename or move
alone, the change that follows two of the renames in a
commit of its own, and the document commits after them.
Every fix lands in the feature or document commit it
belongs to; the two walk fixes to master's own harness
and presenter test ride in 0i, whose walks found them.
The chain's measurement run is not carried,
nor the TODO bullet that cited its figures: they
measured a tree that no longer exists, so `measurements/`
is master's.

What the integration decided and changed, and why:

- **The scripts' paths.** Every script, test, living
  document, and spec of the chain names `./bin/deploy`
  and `./bin/test`. The plans keep their text.
- **Master's own names take the prefix.** Item 0e's rule
  reaches what master added: `FA_SHA_RESULT_CACHE_ROOT`,
  `FA_TOOL_DURATIONS_PATH`, `FA_BROWSER_SEED`, and the
  seven stand-in variables of
  `tests/sha-result-cache.test.ts`. A shell that still
  exports an old name is ignored; an agent's sandbox
  exports the cache root under its new name. Four
  dictated names join the platform edge of
  `tests/fa-prefix.test.ts`: `DENO_JOBS` and `NO_COLOR`,
  deno's, and `GIT_DIR` and `GIT_CEILING_DIRECTORIES`,
  git's. Master's pins that the retired validate stamp's
  names are gone stand as master wrote them.
- **A door at the deploy and at the host step.** Every
  form of `./bin/deploy`, `--render` and `--auto-deploy`
  included, asks `bin/clean-tree-lib` once its arguments
  are read, before `compose-lib` and before any Render
  call. `./bin/render-host-step` asks the same after its
  argument checks, before `assert_render_cli`, `git
  ls-remote`, and any Render call. Master's rule is that
  a script that reaches production refuses a dirty tree,
  and the host step drives production once and cannot be
  undone after the first seed; the rehearsed flow had
  neither door. The guns, `bin/postgres-seed` and
  `bin/postgres-wipe`, keep master's ruling and run on
  any tree: they are operator verbs on a database
  (`clean-tree-bin-scripts-design.md`), and
  `./bin/deploy --local`, which runs them, has asked
  before it does.
- **Past the doors, the Render path is the rehearsed
  text but for one name.** Against the rehearsed chain,
  `bin/deploy` differs in its move, the path in its
  usage and in the three lines its exit trap prints, and
  the door; `bin/postgres-lib` in two comment lines. The
  guns and the `Dockerfile` are byte for byte the
  rehearsed ones. `bin/build` is master's, with
  `FA_GIT_SHA` in the compile grant and the build record
  written inside its build function, before the ZIP.
  The operator's ruling of 2026-11-25, one name for each
  login's URL (`ledger-fence-design.md`, decision 12),
  landed after the rehearsal and reaches five of these
  files. `bin/render-host-step` differs in the door and
  in the owner URL's name, in its usage and in the start
  command's `--allow-env` list; the host step's program
  in that name alone; `bin/serve` in the name it
  requires; `bin/compose-lib` in a comment; and
  `bin/build`'s compile `--allow-env` list names the two
  login URLs.
  No Render rehearsal ran under the new names.
  `tests/render-host-step.test.ts` runs the program
  under the start command's own list as far as its
  connect, so each of its three reads is allowed, and
  pins the job's start command to that text;
  `./bin/deploy --local` ran the compiled binary's
  `wipe`, `seed`, and `serve` under them.
- **Under the fail-closed tools the door is a table
  entry.** Their `git` is a stub, so a test that runs
  `./bin/deploy` or `./bin/render-host-step` past its
  arguments answers `git status --porcelain
  --untracked-files=normal` from its own table, and its
  call log begins with that call: the door is each
  script's first call, recorded.
- **Isolation follows the deploy's one spawner.**
  Master's isolation pin held the spawn
  `tests/deploy-cli.test.ts` made by the script's own
  path. The chain forbids that spawn, so the pin follows
  it to `tests/fixtures/fail-closed-tools.ts`, which
  hands every child `/dev/null` for the cache's root, the
  timer's ledger, and `GIT_DIR`. The shells master's
  tests spawn are spelled as literals where they stand,
  as the fail-closed oracle wants, and the isolation pin
  holds any shell spawned from `tests/fixtures/`.
- **The fail-closed oracle sees through a fixture.**
  `tests/fail-closed-spawn.test.ts` counts a file a
  spawner when it calls a program or imports, at any
  depth, a module under `tests/` that does; importing the
  fail-closed tools is the sanctioned route and is left
  out. A spawner may hold no literal that names a script
  that reaches Render. Master's
  `tests/clean-tree-cli.test.ts` runs a copy of
  `bin/deploy` in a repository of its own through
  `tests/fixtures/script-replica.ts`, with real git, as
  master's spec wants the refusal proven. It is the one
  named exception, and it holds only while the file
  spawns nothing of its own, calls `runInReplica` once,
  and declares `the deploy scene reaches no real tool`.
  That pin probes the scene: `render`, `curl`, `docker`,
  `deno`, and `chrome` resolve to stand-ins that exit 97,
  a status it holds non-zero; `FA_CHROME` is the
  stand-in; and the env is exactly the names the scene
  hands over, with no `HOME` and no Render token.
  AGENTS.md's fixtures entry names the exception. What
  the oracle still cannot read is later work in TODO.md.
- **The executable pins have a file of their own.**
  Master's `every executable script is timed or says why
  not` and `every executable script lives under bin/`
  moved, as a pure move, from
  `tests/tool-duration-cli.test.ts` to
  `tests/executable-scripts.test.ts`, and 0i has them ask
  git through the replica fixture's `git`. That import
  makes the file a spawner, so the four scripts it names
  as text, `bin/deploy`, `bin/postgres-seed`,
  `bin/postgres-wipe`, and `bin/render-host-step`, are
  text-only entries in the oracle, each with its reason,
  and `the script pins take only git from a module that
  spawns` holds the file to that one import and no spawn
  of its own, so the entries cannot hide one.
  `bin/render-host-step` joins the untimed list with its
  reason. One text-only entry went: the migrate ban in
  `tests/server-main.test.ts` reads `bin/` whole and
  names no `deploy`.
- **The run seed is whole rows.** Master's browser run
  lands one seed and each file rebuilds its backend from
  the rows. A read through the fence answers the visible
  columns of the visible rows, so the seed file holds the
  owner's view, `storedRowsOf` in
  `tests/browser/fixtures.ts`: every column of every
  stored row in the order it landed, gated as whole rows
  on the way back in.
- **The Postgres suite is a function.** The root URL,
  the owner's seed, `compose_api_login`, and the two new
  files stand inside master's `postgres_suite`, so a
  replay runs none of them. The pins that anchored on a
  line's start follow its indentation.
- **The memory run reaches no database.** It unsets the
  three login URLs. Master's rule that a database URL
  set leaves the memory step unasked of the cache
  stands, with a comment that says why now; since the
  operator's ruling of 2026-11-25 it reads those three
  login URLs.
  The test of the unset runs the script in a repository
  of its own, as master's rule for a refusing script
  requires.
- **TEST-PLAN.md.** Where master changed the product,
  the workbox on one page and WB18, master's case text
  stands: the walks' edits to WB11, WB12, WB13, WB13a,
  and WB18 are dropped, and WB14's added step turns the
  claim switch on where it dragged a row. AT2 and AT4
  keep master's wording, with the fourteen files and the
  three login URLs. Both count tables say 402.
- **TODO.md.** The walk finding about a stale claim
  drop is retired: master removed list dragging, and the
  box's switch re-reads to the holder's name. One bullet
  joins later work: the fail-closed oracle reads a
  file's literals, not what its spawns are handed.

How it was verified, as this was written: every commit
of the chain passes `./bin/test validate`, run for real
on each, and `./bin/test postgres` and `./bin/test
browser` pass on each commit that changes code. The
browser suite failed once, on `Rename the erase action
to remove`, in `tests/browser/two-jars.test.ts`'s `two
tabs share the cookie; sign-out in one bounces the
other`, and passed on three reruns there; that commit
touches nothing the test reads. `./bin/deploy --local
8080 --postgres mock-data` stood the stack up on the
rebased chain, its `/status` naming its commit, and took
it down on the interrupt. After that only tests,
documents, and `bin/render-host-step`, which it never
runs, changed, until the operator's ruling of
2026-11-25 gave each login's URL one name. That change
reaches `server/boot.ts`, `server/postgres-seed.ts`,
`server/postgres-wipe.ts`, `web-app/app/measure.ts`,
`compose.yaml`, and the scripts that hand a child its
URL. With it in place, `./bin/deploy --local 8080
--postgres mock-data` ran the three suites green and
stood the stack up again, the seed's line and `/status`
naming its commit, and took it down when stopped. The
product is the walked one plus master's product changes
and that rename. The Render rehearsal and the walks ran
on the chain before the rebase, under the old name.

## The cutover

The operator ran the Runbook on 2026-12-02, with the
master session reading Render through the CLI
(v2.40.0) and holding no token. SHA was
`763236b35f716b87e8cdade20d08a4ad9989f4b0`, `master`
after step 4's merges. Where the Runbook names the
`ledger-cutover` worktree, the run used
`walk-remediation`, the unit that carried the chain and
the fixes below; both are merged, and their worktrees
are gone.

What each unmeasured fact read:

- `--auto-deploy=true` sets On Commit: both services
  read back `commit` after `on`, and `off` after `off`.
- A cron service's deploy ends `live`. `deploys list -o
  json` is an array of bare rows, each with `id`,
  `status`, `trigger`, `commit.id`, `createdAt`, and
  `finishedAt`.
- `RENDER_GIT_COMMIT` is set in a cron service's one-off
  job: step 1's `printenv` job printed the commit OWNER
  was built from.
- The host step against Render's own login committed in
  one job, printing its fourteen lines. The master
  rehearsed it first at SHA under the `FA_POSTGRES_*_URL`
  names, in a local Postgres 18.7 container shaped as
  Facts describes, and it passed.

What the run changed in the commands:

- Step 3's `on` first exited 1, `auto-deploy missing
  from the read-back`: `render services update -o json`
  answers the service under `data`. The reader takes the
  envelope now.
- Render refuses a cron job a deploy by commit, so OWNER
  deploys its latest commit and its live deploy must
  name SHA (Decision 6).
- The deploy wiped, seeded, and brought WEB live at
  SHA, then exited 1 at its `/status` probe: the host
  still answered from the build before. Production
  served SHA when read again, so the operator ran the
  code-only `./bin/deploy --render TOKEN --commit SHA`
  and `--auto-deploy on`, both exit 0, in place of the
  rerun that entry names. The probe waits for `/status`
  to name SHA now (Decision 6, the host probes).
- `./bin/deploy --local` stalled on a terminal, where
  Deno asked whether the wipe might read `PGPASSFILE`.
  The binary and the scripts' Postgres programs refuse
  an unlisted read without asking now.

After the deploy the operator deleted WEB's three old
variables with "Save, rebuild, and deploy", and the new
instance went live without them; a sign-in from the
seed worked; and the API key was revoked. The passwords
minted at step 1 stand: rotating one after the first
seed is still the open item 3.
