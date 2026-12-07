# Architecture

This file is the map of the process, the request vessel,
tenancy, derivation, and the conventions that bind them.
Storage shapes and alphabets live in `SCHEMA.md`.
Composition and the wire contract live in `API.md`. The
canvas lives in `FLOW-CANVAS.md`. The URI catalog lives at
`/api-documentation/`. This file does not restate them.

## One origin, one ZIP

Vanilla TypeScript. `./bin/build` emits one
artifact from one source tree (clean tree
required): `fusion-angle-${SHA}.zip`. The
`fusion-angle` executable serves composed
pages and the API on one origin via
`Deno.serve`. Drain is `shutdown()` +
`finished` with the `drainMs` abort. Static
files stream from `Deno.open`, which reads
the compiled file system. The site and
postgres.js 4.1.1 are embedded at compile
time; the permission covenant (`--allow-net`
and a scoped `--allow-env`, no
`--allow-read`) is baked in then too. The
`--allow-env` list in `bin/build` (mirrored in
`bin/develop`) must name every variable the
driver reads: postgres.js reads `PG<OPTION>` for
each option the caller leaves unset, and an
unlisted read throws in the binary only, since
the test runners grant all env. One name stays
unlisted on purpose: the driver looks up
`PGPASSFILE`, libpq's password file, each time
it reads a connection's options, and takes a
refusal as no file. Every connection here
carries its password in its URL, so nothing
needs the file. Deno asks on a terminal before
it refuses an unlisted read, which stalled a
local wipe (2026-12-02), so the binary is
compiled with `--no-prompt`, and `bin/develop`
and `bin/test-postgres` run their Postgres
programs with it: a refusal is the same with a
terminal as without. The
process is `server/boot.ts` behind
`fusion-angle serve`. The client is a fetch
facade (`web-app/app/server-core.ts`).
Postgres is the store. The page talks
`fetch`.

Required env, never logged and never
defaulted: `FA_POSTGRES_API_URL`,
`FA_JWT_HMAC_SIGNING_KEY`, `FA_PORT`. `serve`
also requires the three notification limits,
`FA_NOTIFICATION_STREAMS_PER_IDENTITY`,
`FA_NOTIFICATION_STREAMS_PER_PROCESS`, and
`FA_NOTIFICATION_HEARTBEAT_SECONDS`: each is
never defaulted and is logged on purpose in the
`listening` record, where the operator sees what
an environment supplied; on Render the operator
sets them in the web service, which no script
does, to the ruled 16, 1024, and 20. Boot refuses
an absent one with `missing required env`, and a
value that is not an integer of at least one, a
per-identity cap above the per-process one, or a
heartbeat not below the 15-minute access lifetime
with a message naming the variable. A 429 or 503
from the stream carries the heartbeat's seconds as
`Retry-After`, and the page waits at most 300 s
for one, so a heartbeat above 300 makes the page
ask again sooner than the server said. Optional
`FA_TRUSTED_PROXY_HOPS`. Body over 1 MiB is 413
(`server/http-server.ts`
`REQUEST_BODY_MAX_BYTES`). `serve` neither
seeds nor applies DDL and takes no further
argv; `seed` and `wipe` are the other two
verbs of the same binary (wrappers:
`bin/postgres-seed`, `bin/postgres-wipe`),
and read `FA_POSTGRES_OWNER_URL`.
Wipe is `DROP SCHEMA public CASCADE`,
recreate `public` as `fa_owner`'s. Boot
refuses a legacy table (`pairs`, `requests`,
`responses`, `message_pairs`,
`schema_marker`) with `legacy message tables
present; wipe with ./bin/postgres-wipe`, a
missing ledger root with `ledger root absent;
seed with ./bin/postgres-seed`, and a serving
login that holds a right the ledger fence
(`docs/superpowers/specs/ledger-fence-design.md`)
withholds, with
`serving login holds …`, naming each. One
mint process — do not run two replicas.
`./bin/develop` is the edit session, not a
fourth verb. It `deno run`s the same
`dispatch` against a directory
`bundle_client` writes, and reads that
directory on each request. Return
recomposes it. Exit takes its compose
project down.

`./bin/deploy` is the operator path. Compose
keeps `:?required`; `./bin/deploy` mints before
compose. The Dockerfile `CMD` is
`cd render-out && export FA_GIT_SHA="$RENDER_GIT_COMMIT"
&& exec ./fusion-angle serve`: it maps the host's
commit variable to `FA_GIT_SHA` and copies no other env.

On Render, every path finds its services the same way:
`discover_render_ids` (`bin/postgres-lib`) lists what
TOKEN sees and refuses, listing what it found, unless
there is exactly one Postgres, one Docker web service
(WEB), and one Docker cron job service (OWNER, the
owner service). The repository names none of them.
Each path needs the `render` CLI signed in
(`~/.render/cli.yaml`, unexpired) and `deno`.

OWNER is the only service that holds the owner
login's credential. The operator creates it once in
the dashboard, from WEB's repository and branch, in
the Postgres instance's region, so its jobs reach the
database on the private network: Docker runtime,
Docker Command `true`, schedule `0 0 1 1 *`, the
smallest cron plan, Auto-Deploy Off in the creation
form (the one command turns it on with WEB after the
probes pass, step 10). Its environment
holds one database credential, `FA_POSTGRES_OWNER_URL`,
the internal URL of an `fa_owner` member's login, and
no signing key and no port; for the host step's one job
it also holds, then loses, two more (Ledger roles), and for
each rotation two others, `FA_POSTGRES_PREVIOUS_OWNER_URL`
and `FA_POSTGRES_API_URL`.
WEB's one database credential is an `fa_api` login's
`FA_POSTGRES_API_URL`; the operator deleted the old
`POSTGRES_URL`, which held the host login
`fusion_angle`'s password, once the cutover build was
live. No job ever runs on WEB: the wipe, the seed, and
the host step and the password rotation are each a
one-off job on OWNER (`run_owner_job`, `bin/postgres-lib`,
`bin/render-host-step`, and
`bin/render-rotate-passwords`). The Docker Command is never
empty, since the image's `CMD` serves, and never an
owner verb, since none is safe unwatched — `wipe`
destroys and `seed` refuses a seeded database — so the
yearly run does nothing. A job runs on its base
service's latest successful build, so both of
`./bin/deploy`'s `--commit` paths deploy OWNER at SHA
before WEB, and `./bin/render-host-step` and
`./bin/render-rotate-passwords` each deploy OWNER at SHA
before their job. The standalone guns
(`--postgres render`) run their job on OWNER's latest
build, and the seed gun then restarts WEB. Every
caller that creates an owner job — the `--postgres`
deploy, both guns, `./bin/render-host-step`, and
`./bin/render-rotate-passwords` — first refuses while an
owner job has not ended, through
the one `refuse_unended_owner_job` (step 3 below).

`./bin/deploy --render TOKEN --commit SHA --postgres
mock-data|bootstrap` is the ledger's one deploy;
`--postgres` on `--render` requires `--commit`. Each
step waits, and nothing runs after a failure:

1. SHA must equal `origin/master`.
2. Discovery.
3. OWNER's jobs are listed; while one has not ended
   (`succeeded`, `failed`, and `canceled` have; any
   other status, or none, has not), the command
   refuses, naming it. A seed left running by an
   earlier run's timed-out wait could otherwise commit
   after this run's wipe.
4. Auto-deploy off, on WEB then OWNER.
5. OWNER deployed at its latest commit (`render deploys
   create` with no `--commit`, since Render refuses a
   cron job a deploy by commit), which the guard proved
   is SHA and whose live deploy must name SHA as its
   commit, or the command exits 1 naming both;
   then the deploy wait (`wait_for_deploy`,
   `bin/postgres-lib`): `render deploys list` every
   5 s until that deploy ends, under
   `DEPLOY_TIMEOUT_SEC` (1800 s), since the CLI's own
   `--wait` has no bound. It must end `live`; a
   `*_failed`, `canceled`, or `deactivated` deploy exits
   1 naming it, and the bound exits 1 naming it as maybe
   still running. A cron service's deploy ends `live`,
   and the list is an array of bare rows, each with its
   `id`, `status`, and `commit.id`: measured at the
   cutover
   (`docs/superpowers/specs/ledger-wipe-reseed-design.md`,
   `## The cutover`).
6. The wipe job on OWNER.
7. The seed job on OWNER. Its log must carry a line
   holding `"root":"/migrations/0000-root"` (the
   seed's `seeded` line, which also carries the root's
   `pairHash`) that names SHA as its `gitSha` and the
   run's mode as its `mode`, and the sign-ins; the
   command prints that line, then the sign-ins. The
   log window opens at the job's `createdAt` in its
   `jobs create` answer, to the second, so Render's
   clock sets it. Render may serve a finished job's
   last lines late, so the log is read up to 12 times,
   5 s apart (`JOB_LOG_READS`, `JOB_LOG_POLL_SEC` in
   `bin/postgres-lib`), until the mark arrives.
8. WEB deployed at SHA, through the same deploy wait.
9. The probes: `/status` 200 on both apexes naming SHA
   as its `git-sha`, then the pages 200 and
   `/api/organizations` 401 on both, then both `www.`
   hosts 301 to their apex. Render stops a web
   service's old instance some 60 s after its deploy
   goes live, and a host may answer from it until then,
   so each `/status` is read up to 24 times, 5 s apart
   (`STATUS_READS`, `STATUS_POLL_SEC` in `bin/deploy`),
   until it names SHA; the probes after it are then of
   this build.
10. Auto-deploy on, on WEB then OWNER.
11. The line naming where to revoke the API key.

There is no `render restart`. Each failure exits 1
naming what failed and, where there is one, the job,
deploy, service, or host it acted on. An answer from
Render in a shape the command cannot read names less:
a `jobs create` answer that is not JSON stops at
deno's own parse error, which names no step or job,
and the exit trap then prints its rerun and
auto-deploy lines, since the command creates both
its jobs after the wipe is issued;
one with no id says `<label> job id missing`; a
`deploys create` answer with no id says `<label> deploy
create on <service id> answered no id`, the label
`owner` or `web`; a deploys list that is not a JSON
array, has a row with no id, or gives the deploy no
status says so, naming the deploy and the service; and
an owner jobs list read before
the wipe that is not readable says `owner jobs list is
not readable`, naming no service id. A job or deploy
wait that reaches its bound says the job or deploy may
still be running and names it. A seed job that
succeeded but whose log cannot be read, or lacks the root line after the last
read, exits 1 naming the job and saying the seed may
have committed and that its lines, sign-ins included,
are in that job's log in the dashboard. A failure
before the wipe leaves
production's data and service untouched, the old build
serving the old database: fix the cause and rerun. A
failure at step 4 or 5 also leaves auto-deploy off (at
step 4, either service may be off), and the last line
names `./bin/deploy --render TOKEN --auto-deploy on`, the
way to restore it instead of rerunning.

From just before the wipe job is created until the
probes pass, a failure also prints `Error: the
database may be wiped; rerun ./bin/deploy --render TOKEN
--commit <SHA> --postgres <MODE>`, with the run's own
SHA and mode, and the site may error. The fix is to rerun
that same command: it wipes and seeds again and prints
new sign-ins, and those printed before are void. The
rerun refuses while an earlier job still runs, so wait
for a named job to end first. Turning auto-deploy on
does not restore the database. When the line before
says the seed may have committed, open that job's log
in the dashboard first: if it holds the `seeded` line
and the sign-ins, the seed committed, and the
code-only deploy below finishes the cutover; otherwise
rerun. If a line before that says the seed's root line
does not name this run's `gitSha` and mode, a seed
committed but not this run's: do not run the code-only
deploy, which would serve a database another build or
mode seeded, behind sign-ins this run never printed;
rerun the `--postgres` command. If the rerun prints
the same line, leave auto-deploy off and raise it: the
owner service's jobs do not run the build its deploy
names, and a rerun cannot fix that.

Rotate `FA_JWT_HMAC_SIGNING_KEY` in WEB's environment
before every `--postgres` deploy. `./bin/deploy` sets no
environment variable, so the operator saves the new key
in the dashboard before running it; a process reads its
environment as it starts, so WEB's deploy at step 8
starts under the new key. A save that redeploys WEB at
once only signs everyone out of the old build early, and
one saved after the run takes effect only at WEB's next
deploy, leaving the old key live until then. The wipe
erases every
token head and keeps the key, and the seeded identity
ids are constants (`api/mock-data/members.ts`), so a
refresh token minted before the wipe is headless again:
it exchanges into an organization until its own `exp`,
and as a plain Bearer it reaches the fence-exempt
identity routes (TODO.md, "The exchange bounds no
subject's span" and "A refresh token is accepted as a
bearer"). A new key refuses every token signed under the
old one, so everyone signs in again.

`--commit SHA` without `--postgres` is the code-only
deploy: the SHA guard, discovery, OWNER then WEB at
SHA, and the probes. It changes no database and never
touches auto-deploy. Once the root line and the
sign-ins have printed, the seed has committed: when the
WEB deploy or a probe then fails, and fails again on
the rerun, the code-only deploy brings WEB to SHA
against the reseeded database without another wipe;
then `./bin/deploy --render TOKEN --auto-deploy on`.

Auto-deploy is the command's to set, so that the push
landing a ledger commit cannot deploy WEB onto the old
database. `./bin/deploy --render TOKEN --auto-deploy
off|on`, which takes no other option, runs discovery
and sets WEB, then OWNER, through `render services
update --auto-deploy=false|true -o json`, reading the
setting from that update's own response, not from a
second read: `autoDeployTrigger` must read `off` after
off and `commit` (On Commit) after on. Where Render returns
only the deprecated `autoDeploy`, it must read `no` or
`yes`, and on prints `Warning: <service id> auto-deploy
trigger unverified; confirm On Commit in the
dashboard`: the operator opens that service's settings
and confirms Auto-Deploy reads On Commit. The first
refusal or mismatch exits 1 naming the service, before
the next update. The `--postgres` path turns both off
at step 4 and on only after the probes pass; a failure
from step 4 on leaves them off (or, mid-update, either
may be off), and the last line names `./bin/deploy
--render TOKEN --auto-deploy on`.

TOKEN is an argument of `./bin/deploy`, the guns,
`./bin/render-host-step`, and
`./bin/render-rotate-passwords`, so it is visible in `ps` for
the whole run and saved in shell history. Inside each
script it reaches only the `render` CLI, as
`RENDER_API_KEY` on each `render` call, through the one
`render()` in `bin/postgres-lib`; no other child —
`git`, `curl`, `deno` — inherits it, nor a
`RENDER_API_KEY` or `RENDER_TOKEN` the operator's shell
already exports, and no command line the script builds
carries it. Each Render path that exits 0 prints the
dashboard link to revoke the key.

postgres.js 4.1.1 is embedded behind
`api/postgres-client.ts` only (named exception).
localStorage holds UI preferences only — sidebar, log
level, active organization id — never data.

Measured (do not round away): retired Node start-up
0.065s, 674741 bytes; host `fusion-angle` median
0.186s, 73441154 bytes. The Linux binary is 110767200
bytes; the image is 419MB virtual; a cold
`docker compose build` is ~13s. One ZIP `./bin/build`
wrote to the Desktop, `fusion-angle-<short sha>.zip`,
measured 36722188 bytes. A static
asset's logged `latencyMs` also narrowed: the body is a
stream now, so it measures to response construction and
excludes the transfer the awaited Node pipeline included.

Render builds from the Dockerfile. The compose-stack
spec's "no Render config change" is retired. The one
web service switched runtime in place — Render's
runtime is editable after creation, by
`PATCH /v1/services/{id}` with `serviceDetails.runtime`
— so no service was created and no domain moved. The
first Docker deploy measured 24.717982 s from the
deploy's `createdAt` to its `finishedAt`, the
build-artifact spec's "measured at the first deploy"
risk, closed. The Docker build runs no tests. The
builder stage declares `ARG RENDER_GIT_COMMIT` and
`ARG RENDER_GIT_REPO_SLUG`, fetches that one commit
from the public GitHub repository with no credential,
reads its sha and subject from it, and sees no
secrets. A local compose build declares a third,
`ARG FA_COMMIT_LOG_BASE64`: `mint_compose_env`
encodes the host's commit log into it, because a
worktree's `.git` is a pointer the image cannot follow,
so `./bin/measure` and `./bin/deploy --local` build from a
worktree with no Render argument. The runtime stage
declares no `ARG`, unlike the retired native build,
whose `./validate` step saw the build-time
database URL.
The runtime `CMD` maps `RENDER_GIT_COMMIT` to
`FA_GIT_SHA`, and each verb proves it against the
commit log the binary embeds: a value that is not the
build refuses with `FA_GIT_SHA is not the build`, naming
both shas. The owner verbs, `seed` and `wipe`, run on
Render as one-off jobs on the owner service, and each
job's start command maps `RENDER_GIT_COMMIT` as the
`CMD` does: `env FA_GIT_SHA=$RENDER_GIT_COMMIT
./render-out/fusion-angle <verb>` (`OWNER_START`,
`bin/postgres-lib`), single-quoted so the operator's
shell never expands it, and Render expands it inside
the job. Render sets `RENDER_GIT_COMMIT` in a web
service's one-off job and in a cron service's: both
measured, the second by a `printenv RENDER_GIT_COMMIT`
job at the cutover
(`docs/superpowers/specs/ledger-wipe-reseed-design.md`,
`## The cutover`). Without it the verb refuses
the empty or unexpanded `FA_GIT_SHA` before it
connects.

## Ledger roles

Two cluster roles hold the ledger, and neither logs in.
A deployment joins its logins to them; the product never
creates a login or handles a database password.

- `fa_owner` owns the database, schema `public`, the
  table, its indexes and functions, the view, the
  policies, and the root row. It holds CREATEROLE. A
  member does not inherit CREATEROLE, so every owner
  transaction begins `SET LOCAL ROLE fa_owner`, which
  also makes `fa_owner` the owner of what the
  transaction creates (`ownerTransaction`,
  `api/backend-postgres.ts`).
- `fa_api` holds CONNECT on the database and USAGE on
  schema `public`, INSERT on `fa_message_pairs` and
  SELECT on its twelve readable columns, SELECT on
  `fa_erasure_deletes`, and EXECUTE on eight named
  functions: the DDL's five, the two organization-row
  locks, and `fa_credential_secrets`.
  On the ledger's objects, nothing else: no UPDATE,
  DELETE, or TRUNCATE, and none of the seven fenced
  columns. Beyond these rights it holds only what PUBLIC
  keeps. `serve` connects as a member of `fa_api`.

`fa_api` reads rows through one policy, `fa_api_select`,
which hides the removed PII and removed profile pairs
that precede a DELETE at their document. SCHEMA.md
`## The fence` states the policies, and SCHEMA.svg draws
each role's read and write of every column.

A login belongs to the deployment, and the role it is a
member of decides what it sees of `fa_message_pairs`:

| Deployment | Login | URL in | Member of | Connects for | Sees |
|---|---|---|---|---|---|
| compose | `fa_root` | `FA_POSTGRES_ROOT_URL` | none: the image's superuser | the first-login SQL and the Postgres suite | everything: a superuser bypasses the fence |
| compose | `fa_owner_compose` | `FA_POSTGRES_OWNER_URL` | `fa_owner` | `seed`, `wipe`, and creating the api login | every column of every row |
| compose | `fa_api_compose` | `FA_POSTGRES_API_URL` | `fa_api` | `serve` | twelve columns, and every row but the hidden PII and profile pairs |
| Render | `fusion_angle` | `FA_POSTGRES_HOST_URL` | `fa_owner`, keeping ADMIN alone | the host step's one job | nothing: it cannot connect after the first seed |
| Render | the owner login | `FA_POSTGRES_OWNER_URL` | `fa_owner` | the `seed`, `wipe`, and rotation jobs on OWNER | every column of every row |
| Render | the api login | `FA_POSTGRES_API_URL` | `fa_api` | `serve` on WEB | twelve columns, and every row but the hidden PII and profile pairs |

The operator names Render's owner and api logins in
their URLs. The fence gives no other role a right on the
table, and boot refuses a serving login that reads a
fenced column, so neither a superuser nor an owner login
can serve (`server/postgres-gate.ts`).

The host's first login runs two fixed steps once
(`compose-host-init.sql`, then
`compose-superuser-init.sql`): it creates `fa_owner` and
the owner login, and makes `fa_owner` the owner of
schema `public`, then of the database; then, where it is a
superuser, it revokes four rights from PUBLIC —
`plpgsql`, large-object creation, the advisory-lock
functions, and catalog reads — and grants `plpgsql` and
the catalog back to `fa_owner`. A host without a
superuser keeps those four as its recorded seam.

On Render the host's first login, `fusion_angle`, is no
superuser, and the outside door is shut, so its step is
a one-off job on the owner service: operator tooling,
not product. `./bin/render-host-step TOKEN --commit SHA`
checks that SHA is `origin/master`, runs discovery,
refuses while an owner job has not ended, deploys
OWNER at SHA, runs `bin/render-host-step.ts`
as one job on OWNER, and waits for it. On success it
reads the job's log as the deploy reads the seed's,
until the `"step":"commit"` line, and prints its
lines; a failed or canceled job exits 1 naming the job
and its status (`Error: host-step job <id> failed`),
and the step's own error line is only in that job's
log in the dashboard. Two more exits are not a failed
step. A wait that reaches its 180 s bound names the
job as maybe still running: it may yet commit, so wait
for it to end in the dashboard and read its log there.
A job that succeeded but whose log cannot be read
exits 1 saying it may have committed: it did, and its
lines are in that job's log in the dashboard. Before
the first seed a rerun of either is safe. The
image copies that program, `deno.json`, and
`deno.lock` to `./host/` and caches its dependencies
at build, and copies the rotation's program there too,
its dependencies cached on a line of their own; each
start command runs with `--cached-only`,
so the job never asks a registry, and holds no `$` and
no secret.
The job reads three variables of OWNER:
`FA_POSTGRES_HOST_URL`, Render's internal URL for
`fusion_angle`; `FA_POSTGRES_OWNER_URL`, the owner
login's; and `FA_POSTGRES_API_URL`, the same name and
value as WEB's. The first and last are on OWNER for this job
alone, and the operator deletes them after it. The
owner and api logins' names and passwords come from
their URLs; a name must match `^fa_[a-z0-9_]+$` in at
most 63 bytes and a password must be printable ASCII.
The job computes a SCRAM-SHA-256 verifier for each
password and sends only the verifier, so no password
reaches the wire, the statement log, or `pg_authid`.
After the commit it prints one JSON line per step,
naming roles and the database, never a URL, password,
or verifier; a failure prints one error line naming
its step, and any error that is not Postgres's own
nor the program's refusal prints only `host step
failed`, since its text can carry the host URL with
`fusion_angle`'s password. In one transaction, as
`fusion_angle`, it creates `fa_owner` and the owner
login; grants `fa_owner` to itself WITH SET TRUE,
INHERIT FALSE; makes `fa_owner` the owner of schema
`public`, then of the database — in that order, since
once `fa_owner` owns the database `fusion_angle` no
longer holds the CREATE on it that the schema's change
of owner needs; as `fa_owner`, creates
`fa_api` and the api login; grants CONNECT on the
database to Render's `datadog`, `primaryuser`, and
`render_conn`; and gives up its SET, keeping ADMIN.
Each role is created only when absent and each login's
password is set on every run, so a rerun before the
first seed rotates the two passwords and changes
nothing else. After the first seed `fusion_angle`
cannot connect to the database — it owns it no longer,
its `fa_owner` membership inherits nothing, and the
seed revokes CONNECT from PUBLIC — so a rerun is
refused at connect and changes nothing, and the step
cannot rotate a password again.

After the first seed the owner login rotates both
passwords: `./bin/render-rotate-passwords TOKEN --commit
SHA` checks, discovers, refuses, and deploys OWNER as
`./bin/render-host-step` does, runs `bin/render-rotate-passwords.ts`
as one job on OWNER, and waits for it. The job reads
`FA_POSTGRES_OWNER_URL`, the owner login's new URL;
`FA_POSTGRES_PREVIOUS_OWNER_URL`, the URL it signs in
with today; and `FA_POSTGRES_API_URL`, the api login's
new URL, the same name and value WEB will hold. The
last two are on OWNER for this job alone. It refuses a
previous URL that differs from the owner URL beyond its
password, then signs in as the owner login with the new
URL, and with the previous one only when Postgres
answers `28P01`. In one transaction it proves the api
login (present, able to log in, a member of `fa_api`),
sets the owner login's verifier as the login itself,
runs `SET LOCAL ROLE fa_owner`, and sets the api login's
verifier. It creates, drops, and grants no role, and a
rerun sets both verifiers again. After the commit it prints one line per
step — `sign in` (naming the variable it signed in with),
`api proof`, `owner password`, `owner session`, `api
password`, and `commit` — and a failure prints one error
line naming its step, any error not Postgres's own nor
the program's refusal printing only `rotation failed`.
Once the job succeeds the script prints `Both passwords are
rotated: on WEB, Save and deploy the new
FA_POSTGRES_API_URL now` before it reads the log. It
never deploys or restarts WEB: the operator's Save and
deploy takes the new URL, and until that deploy is live
the running WEB keeps its open connections and is
refused new ones. The runbook and its failure table are
the spec's `## Runbook`
(`docs/superpowers/specs/rotate-login-passwords-design.md`).

`seed` runs as a member of `fa_owner`, in one owner
transaction: it creates `fa_api` when absent, revokes
CONNECT and TEMPORARY on the database and every right on
schema `public` from PUBLIC, grants CONNECT and USAGE to
`fa_api`, and then asks what PUBLIC still holds of those
four; if the reduction did not take — a REVOKE by a
non-owner only warns — it refuses and rolls back. Then
it lands the DDL, the fence (`POSTGRES_FENCE`, its one
caller), the root, and the pairs. After it commits it
reports `publicHoldings`, which of the four superuser
revokes PUBLIC still holds, as information; a failed
report is a `warn` line and the seed still succeeds.
Roles belong to the cluster and survive a wipe, so a
seed after a wipe creates no role. There is no
`migrate` verb: wipe and reseed is the only upgrade
path.

## Layers

Five directories. `api/` is the server REST and schema
handlers (Deno over Postgres on the product path; memory
in `./bin/test`). `shared/` is the one-way chasm: the wire
contract — domain types, status codes and error classes,
the bell's wire, claim and token-chain derivation,
record constraints, JSON assertions, graph bodies, and
the two id header names — plus the HTTP message schema
(`http-message/`, with its own `types.ts`) and pure
utilities. `client/` is the API client: the transport,
the request context, the session, the bell, and the
per-noun verbs; it imports only itself and `shared/`,
and `tests/client-import-graph.test.ts` walks
`client/index.ts` to prove it. `api/`, `client/`, and
`web-app/` import `shared/`; `shared/` never imports
`api/`. `web-app/` is the pages, presenters, browser
adapters, app logic, and CSS. `server/` is boot, HTTP,
seed, wipe, and throttle.

`web-app/app/server-core.ts` is the product composition
root: it builds the app's one client over the fetch
transport (`createAppClient`, `web-app/app/client.ts`),
puts it, and calls `bootApp()`. `web-app/app/root-redirect.ts`
builds one for the apex probe. `tests/client-init.ts` is
the test composition root (`initAdapter()` /
`getDbAdapter()` over memory, behind
`tests/in-page-facade.ts`). `routes[]` (`api/routes.ts`)
is the HTTP surface; if a URI is not on the table, it
does not exist. Browse it at `/api-documentation/`.

## The request vessel

One context enters at the gate and rides the pipeline
(`api/request-context.ts`). `handleRequest` mints
`IncomingContext`; authentication enriches it to
`AuthenticatedContext`; `fenceRequest`
(`api/request-auth.ts`) completes `RequestContext`. Each
field is set exactly once, at the step that resolves it.

Incoming: `requestId`, `method`, `pathname`, `base`,
`requestAt`. Authenticated adds `principal`. Request adds
`organization`, `memberOrganizations`, `roles`. Handlers
receive `ctx.base` — there is no org-scoped adapter.

The vessel never carries the bearer token:
authentication reads the header from the raw Request, so
the vessel stays loggable. Route handlers stay
transport-free: the route table is the boundary where the
vessel hands `ctx.base` plus fenced claim projection into
handler arities.

## Tenancy

The org rides the VERIFIED token claim, never the path.
A flat (un-exchanged) token has none and resolves via
`identityDefaultOrganization`: the identity's SET default
organization (message-plane
`/identities/:id/default-organization` document) if that
organization is an accepted membership, else PRIMARY
(earliest remaining join `at`, organization id on tie),
else 403 — there is no global default.

Roles are claims (`admin:O` / `member:O` baked from the
accepted membership's `type` at mint). The gate projects
them for the fenced org
via `projectClaimRolesForOrganization`. NAMED COVENANT:
de-membership, demotion, and logout-everywhere bite at the
next mint/refresh/exchange or access-token expiry
(`ACCESS_TTL_SECONDS`, 15 min in `api/token-lifetimes.ts`),
not on the very next request.
A session ends 12 hours after sign-in
(`SESSION_TTL_SECONDS`): a rotation inherits that end
and an exchange its presented token's `exp`, so neither
slides it; an access token lives to the earlier of 15
minutes and the end it inherits; and a refresh token
that outlives its session is refused. A 30-day refresh
token minted before the 12-hour session shipped is
therefore refused at its next refresh, and its holder
signs in again; presented as a plain Bearer it still
reaches the fence-exempt identity routes until its own
`exp` (TODO.md, "A refresh token is accepted as a
bearer").
Sign out sends logout-everywhere: one stamp for the
identity, which ends its sessions in every cookie jar,
each at its own next refresh.

Two names for people. An **organization admin** is an
identity holding an accepted membership of
`type: 'admin'` in one organization. At mint that
membership is the claim `admin:<organization-id>`; at
the gate, `projectClaimRolesForOrganization`
(`api/authorization.ts:22`) projects it to the role
`admin` for the claim organization only.
`ROUTE_POLICY`'s `/` rows grant that role every verb,
and the identity fence confines it to co-members. It
reaches no other organization's documents. The
**operator** is whoever holds `FA_POSTGRES_OWNER_URL` and
`FA_JWT_HMAC_SIGNING_KEY` and runs `./bin/deploy`, the seed,
and the wipe. The operator is not an identity, holds
no token, and never acts over HTTP. Organizations come
only from the operator's seed; no request creates one.

Every actor is an identity with an accepted membership,
so a service is a co-member like a person or an AI. The
identity fence, the roster, and the token claims need no
rule of their own for it. A service or an AI is never an
organization admin.

A foreign id under the caller's own organization path
is absent there: a write geneses or 404s, a read 404s.
Global-plane reads of an organization document answer
a foreign owner 403, an absent one 404. Its PUT takes
the path fence: a foreign or absent id is 403, and the
claim organization's own PUT requires If-Match. A
claim organization with no document answers that PUT
404, whatever its conditional.
Global-plane identity reads and writes are the identity
fence: co-membership. When the path identity is not the
actor, an accepted membership in the claim organization
admits the request. Absent, orphan, and foreign answer
the same 403, body `forbidden: <METHOD> <path> names an
identity outside this organization`. Self stays self.
The organization admin's `/` rows stay and reach only
co-members and the claim organization. Path
`:organization-id` on an org-nested route must equal the
claim org else 403. A membership name's organization
half must equal the path's (403). Its identity half
must equal the path's (404).

## Identity and memberships

`organizations` is the tenant root. A membership is
the document: one row at `/invitations/`, named
`<organization-id>:<identity-id>`, `type` `admin` or
`member`. Five states: `pending`, `accepted`,
`declined`, `revoked`, `removed`. There is no seat
document and no `former-members/` route. `accepted`
grants the role. The members roster is accepted
memberships (not a members collection, not identities).
A membership read serves the stored body plus a derived
`identity_kind`, `person` or `service`, and a member is
human if and only if it is `person`. Live PII joins
`invitee_name` and `invitee_email` when the slot exists;
removed PII omits them. The identity document is
`{ kind }` and no more: how it signs in, never what an
organization says about it. That is the membership's
profile, the organization's own document stored beside
the membership at
`/invitations/<organization-id>:<identity-id>/`, named
`profile`, so one identity seated at two organizations
reads two profiles. An organization admin alone reads,
writes, and removes it, a person's own included. It
outlives the membership's removal and the removal of the
identity's PII, and an organization admin's roster reads
join it. A service identity
is an AI member when it names a document in the
organization's `ai-agents/`, and a service member when it
names one in `services/`. An AI or a service is live
while its membership is accepted.

| View | States | Default | Who reads |
| --- | --- | --- | --- |
| `organizations/:id/invitations/` | `pending`, `declined`, `revoked` | `pending` | admin |
| `organizations/:id/memberships/` | `accepted`, `removed` | `accepted` | member, admin |

No query selects the default. `?state=` names one
state of the view. A state outside the view is 400.
A member GET of `invitations/` is 403. Items and
versions stay at
`organizations/:id/invitations/:membership-id` for
every state. The identity nest
`identities/:id/invitations/` (and its item,
versions, and `identities/:id/organizations/`) is
self-only. An admin reads the organization nest, not
another identity's nest.

Removal of a member of any kind is a membership write,
a PUT to `removed`. The last accepted admin refuses
(409), and a removed member's access ends at the next mint,
refresh, or expiry per the named covenant. The system
member is the constant `SYSTEM_MEMBER_ID`
(`shared/types.ts`), not a membership. A removed
membership stays a PUT head in state `removed`, and
the name resolver paints it "Former member" — an
author who left is not an unknown id.

An admin's invitation POST lands `pending`. Accept
(invitee) lands `accepted` on that same document. It
does not write a seat. Decline and revoke land their
states on it. The invitee reads their own pending
invitation on the identity nest.

A write through a view lands at `/invitations/`. The
identity nest is self-only access to that same
document, including the invitee's accept and decline
PUTs, and it is not a second organization view.

## Derivation

A document's head is its latest PUT or DELETE pair, and
a head is its document's whole state. After any write
but a DELETE, the head of each document the write
changed is a PUT whose response body is that document's
whole state. The store sorts JSON keys on write
(`sortJsonKeys`, `shared/http-message/canonical.ts`), so
a stored body's keys are in sorted order. Every family
derives from those stored responses — `api/derive-*.ts`
— through one parser, `bodyOf`
(`api/derive-documents.ts`). A read serves them: a GET
selects heads (`api/head-reads.ts`), and the gate serves
each head's stored response through `servedResponse`
(`api/served-response.ts`), whose `projectedBody` is the
only body transform. A collection joins those responses
as `multipart/mixed`, and on Postgres its heads come from
a skip walk of the document index
(`selectCollectionHeadPairs`,
`api/backend-postgres.ts`). A version is a stored PUT
pair. `versions/:etag` serves that pair through
`servedResponse`. `versions/` joins every PUT as
`multipart/mixed`, oldest first
(`selectVersionAt`, `selectVersionsAt`,
`api/head-reads.ts`). A DELETE pair is not a version.
A deleted document — a DELETE head, or a body state
`deleted` in a lifecycle family — is 410 on its GET
and on both version routes. Nothing
derives from the `request` column;
`tests/request-readers.test.ts` pins that. The
view-accepting convention is five rules, not a
framework:

(a) every core takes `dbOrView: DbAdapter`, so it is
callable both pre-tx (passed `db`) and from within an
already-open write-gate transaction (passed `view`);
(b) a core never opens its own nested transaction;
(c) a core reads the one table through the view its
caller handed in `transaction(fn)`;
(d) write-gate reads are entity-scoped (`getDocumentHistory`,
`getCollectionPairs`), never a whole-plane `getAll()` of
`message_pairs` on a hot path;
(e) a pre-tx call and an in-tx call of the same core
return byte-identical results.

## A response is one unit

The API, the client, and the application treat a response — status line,
headers, and body — as one unit. A stored response is a response message: for
a received request, the message handed to the wire; for a sibling PUT, which
received nothing and sent nothing, the message a read of it serves before the
substitutions below. A read serves those stored bytes with exactly three
substitutions — the status line, `date`, and `request-id`, the lines that
describe this transmission — and three additions from the pair's envelope —
`last-modified` and `response-at` from `response_at`, and
`requester-identity-id` from `requester_identity_id`, the lines that describe
the write — made by ONE function on the pair it serves; `etag` and
`operation-id` stay, naming the state and the write that made it; the body
bytes are never touched, except that a document whose fields carry read roles
is projected to the fields the reader may see, by that same function, the only
place a body is ever transformed. A list is whole responses: `multipart/mixed`
of `application/http; msgtype=response` parts, each the unit a document GET
serves. Nothing parts a response into a body plus picked headers. The client
keeps each response whole, and pages and presenters read from the unit they
were given. The application derives from `response` only, never from
`request`.

The one read function is `servedResponse`
(`api/served-response.ts:74`); the client's splitter is
`splitParts` (`shared/http-message/multipart.ts:90`),
which the collection GET calls (`client/http-facade.ts:390`).

## Flow graph

Graph truth rides the flow document pair body as native
nested JSON: the head `graph` object plus write-side
sidecars `graphDelta` and `revivals`. Live GET serves
`FlowWithGraph` from the body's `graph` field. A work
order freezes its own `flow_graph` inside the work-order
document at creation — a frozen value, not a live
relationship.

The route is the single divorce point.
`GET organizations/:id/flows/:id` (and the list)
reassembles `FlowWithGraph` from the message plane.
Freeze and stats read through `ctx.GET`. Undo
resolves its restore target server-side (stack+pointer
over this flow's document-pair history vs its undo
operation-pair history) and lands a restore pair with
server-computed `graphDelta` / `revivals`.

## Records

Three nouns: record type (schema: name, description,
ordered attributes, constraints), attribute (field plus
ACL), instance (data row). A flow binds to one record
type via `flows/:id/records`.

Six attribute types: `text`, `number`, `select`, `radio`,
`date`, `checkbox`. Three constraint kinds: `regex`,
`range_min`, `range_max`. Applicability has two
enforcement sites: `assertConstraintAppliesTo`
(`shared/types.ts`) at the writer, and the editor
filtering the kind picker.

The work-order transition gate is
`validateRecordTransition`
(`client/record-transitions.ts`): current-node fields
only; aggregated `ConstraintViolation[]`. Attribute DELETE
RESTRICT blocks on live instance heads carrying a value
for that attribute, and on in-flight graph refs.

An instance revision is a PUT whose body is the
instance's whole state: `{ id, organization_id,
record_type_id, values }`, every value included. Public
instance PUT is 405; PATCH does both writes. A create
is a PATCH of an id the client minted, sent with
`If-None-Match: *`: the client declares the instance
new. Its row carries the never-written latch, which is
stale over any head, so a create answers 412 over a
live instance and 410 over a retired one. An update is
a PATCH with `If-Match` naming the head the client
read; the handler merges `set` and `clear` onto that
head, and the statement judges the tag (412 when
stale). A PATCH with neither header is 428. Either
answer is the merged state, projected to the values
the requester may read.

DELETE is a tombstone, and a tombstone is final. A
retired instance answers 410 Gone on its GET, its
PATCH, and a create; its id is never reused (RFC 9110
§15.5.11). An id never written answers 404.

## Work orders

A work order is one document with one head. Its
version carries, in the order `ordered` forms it
(`api/work-order-version.ts`; the store then sorts
keys on write): `id`,
`organization_id`, `flow_graph`,
`position`, then `state` (the current node) and
`transition` as `{ member_id, at }`, the binding as
`instance_id` and `record_type_id`, `claim` as
`{ member_id, at, expires_at }`, and `events`. `state`
and `transition` are required; the binding and `claim`
are absent keys when unset, never null. `events`
holds only the lifecycle events that led from the
previous version to this one, each
`{ id, state, member_id, at, field_values }`. Every
read of a work order — the document, the collection,
its versions — and every answer to a write on one
serves each event's `field_values` under the read rule
of the attribute each names, as the instance GETs serve
values: a value the reader's roles may not read, or
whose attribute no longer exists, is absent. The
attribute is the bound record type's; a legacy value on
an unbound work order is judged by the one attribute of
that id in the organization, and an id two record types
share leaves it unreadable.

Five operations each land one version through the
former, answering the work order's state:

- **Create** (`POST work-orders/`): a genesis version
  whose `events` are three births — the start node,
  the post-start node, and the creator's claim —
  beside the flow's join document. A flow that names
  a record type requires the body's `instance`
  (`instance_id`, `record_type_id`): the same
  statement lands that fresh, empty instance, and
  the version is born bound to it. A flow that names
  none takes none; either mismatch is 400.
- **Claim** (`PUT …/claim`): `claim` becomes the
  requester. A lapsed prior claim is recorded first as
  `claim_expired`, authored by its holder. A live claim
  by another member is 409.
- **Release** (`DELETE …/claim`): `claim` goes and
  `claim_released` is recorded. With no live claim
  nothing lands.
- **Transition** (`POST …/transition`): `state` moves
  to the target node; the event carries its
  `field_values`, and `claim_released` rides it when
  the body releases. A value-bearing transition also
  lands the bound instance's revision.
- **Binding** (`PUT …/binding`): sets the two binding
  keys, with no event. A rebind to another instance is
  409.

The four after the create are in order: `If-Match`
names the work order's head, and a value-bearing
transition names the instance's head too, one
entity-tag each. The document PUT (If-Match) sets
`flow_graph` and `position` over the
head's other keys and records no event; a reorder
(`putWorkOrderPosition`) reads the head and latches it.

History is the version chain: every version's `events`,
read through `versions/` in chain order.

Claim alphabet (`shared/work-order-claims.ts`):
`claimed` / `claim_released` / `claim_expired`.

The server judges a claim by one clock: a claim is live
until its `expires_at`, against the request's stamp
(`isClaimUnlapsedAt`). The client mints the claim's event ids
and stamps (`putWorkOrderClaim`); the server decides
whether a prior claim lapsed. The workbox page reads a
claim's liveness from the head's `claim.expires_at`,
judging the stored claim against the clock.

The workbox inbox is personal. `buildInboxItems` in
`presenters/workbox-inbox.ts` takes the current
member id and splits heads into available-to-me,
claimed-by-me, and archived-by-me. Another member's
live claim is omitted. Another member's archive is
omitted. TODO.md's "Processes" rewrite keeps
all-see-all as the default; its "Assigned
workbox pool" is the assigned pool (current
node `memberIds`).

## Conventions

Every `PAGE_REGISTRY` page module exports `init()`.
Presenters take data and return `SafeHtml`; they never
touch the DOM, never fetch, never mutate. Editable views
split a read presenter from an `*Edit` presenter; the
page owns a `PageState` discriminated union
(`{kind: 'reading'} | {kind: 'editing', draft}`) and
constructs the appropriate one per render.

Page modules never call transport verbs from `api/api.ts`
— data access goes through `client/`. Pages may import
error and status symbols.

Naming: `mutate*` updates existing DOM; `toneFor*` /
`levelFor*` return `data-tone` / `data-level` values;
`assert*` validators at the gate return a typed value or
throw; raw stored-shape reads carry the Entity suffix
(`getProjectEntity`).

Client verbs take `ctx: RequestContext` first. Mutations
return `Promise<void>` by default; change-awareness flows
through notification channels. Named non-void exceptions:
`putRecordInstance` / `patchRecordInstance` → `{ etag }`;
`postInvitation` → `InvitationOutcome`;
`postMockDataLoad` / `postBootstrap` →
`SeededCredentials`; `postSessionRefresh` /
`postPasswordLogin` → `SessionCredentials`;
`postOrganizationSessionExchange` → `string`.

A write repaints its own tab through those channels at
once, and every shown tab its write names, in any
browser, through that tab's notification stream (`## How
a change reaches a page`).

## How a change reaches a page

The statement rings. Every write names one
`NotificationEvent` where its pair is formed
(`writeEventFor`, `api/write-events.ts`), and every row
the operation lands carries it in `notify`. The ledger
statement calls `pg_notify('fa_events', …)` for each row
that inserted (SCHEMA.md, 10), in the transaction that
lands it, so a write and its bell commit together or not
at all. Postgres folds identical payloads within one
transaction, and the memory backend folds them within
one commit and rings after it, so an operation rings
once. A route's write names its fenced organization, the
identity its route names, and its actor; an invitation
or a membership names its organization, its identity,
and its actor; what the two authentication doors land
(a minted token, an authorization code, a refresh
rotation, a rehash) and the ledger root name nobody, so
a sign-in wakes no co-member's page.

One LISTEN per process. A serving process holds one
`LISTEN fa_events` connection beside its pool
(`PostgresBell`, `api/postgres-client.ts`), made by the
first stream that opens and finds none; boot, the seed,
and the wipe make none. There is no retry loop: a lost
connection ends every open stream, and the next open
makes one attempt, bounded by the connection timeout,
which opens or is refused with 503. `/status` does not
report the bell, since a bell nobody has asked for is no
fault. Each close and each failed attempt is logged at
error.

The hub. One `NotificationHub` per served adapter
(`api/notification-hub.ts`), so one per process, holds
the open streams, each with the identity and the
organization the request fence resolved at its open. It
rings each stream whose identity or organization an
event names, and every stream for a `full` event. A
stream whose last ring the server's writer has not taken
takes no second. `FA_NOTIFICATION_STREAMS_PER_IDENTITY`
and `FA_NOTIFICATION_STREAMS_PER_PROCESS` cap the open
streams and `FA_NOTIFICATION_HEARTBEAT_SECONDS` paces the
heartbeat, each for one process: two replicas would each
hold their own caps.

The stream while shown. `GET
identities/:id/notifications` (API.md, The notification
stream) says only "read again". Every shown, signed-in
tab holds one, through one keeper
(`client/notification-keeper.ts`, driven by
`web-app/app/live-updates.ts`), on every page that
requires a sign-in (its registry entry does not set
`requiresAuth: false`) and on the two public pages that
draw the sidebar, `api-documentation` and
`design-system` (`pageOpensStream`); `auth`, `landing`,
and `not-found` open none. Boot opens it once the session's token is settled,
and the page's first reads wait for its head, to the
bound `NOTIFICATION_HEAD_TIMEOUT_MS` (5 s). An
organization exchange opens a second stream under the
new token before any read under it, then closes the
first. Logout ends it. A hidden tab holds none: hiding
closes the stream, and showing opens one and rings once
for whatever the gap missed; a page the back-forward
cache restores is shown, by its `pageshow`. A stream
ends at its token's `exp`, at most 15 minutes after it
opened; the reopen's 401 refreshes through the session's
mutex, so a watched tab keeps its session to the 12-hour
end (`## Tenancy`). Any other end reopens after a backoff
with jitter; a failed open waits the server's
`Retry-After`, capped at 5 minutes, or a backoff that
doubles. Three failed opens in a row stop the keeper
with a toast that names reload, and showing the tab
again starts afresh. A 403 or another 4xx stops it for
the page, with a toast that live updates are not
available to this session. A refused refresh ends the
session through sign-in on a gated page, and stops the
keeper with that toast on a public one. A refresh that
fails without a refusal, a 5xx or a timeout, ends no
session: the stream's open is a failed open, and an
ordinary request throws it.

The subscription channels. A ring reaches every
subscription channel at once (`ringSubscriptionChannels`,
`client/channels.ts`), then at most once a second while
rings keep arriving, and each page reads again through
the subscriptions it already holds. A subscriber that
throws is reported (`reportError`), and every other
still hears the ring. A painted panel
reads again in place and keeps what the person chose
while the new read still has it; a first load keeps its
loading state. A channel has two inputs: this tab's own
write, through `notify()`, which paints whether or not a
stream is up, and the ring, which carries every write the
server rings, this tab's own too, so the writer's tab
paints its own write twice. Nothing else carries a
write between tabs: the `BroadcastChannel` bus that once
did is gone, the refresh lock's peer channel carries
tokens alone, and another tab of the same cookie jar
hears a write only through its own stream.

## KNOWN seams

- XSS can use the refresh cookie from the page —
  `tests/api-authentication-token.test.ts`
- A raw dump still has verbatim auth messages; their
  bytes persist in the owner-only ledger, and `fa_api`
  reads none of them —
  `tests/api-shadow-ledger-auth.test.ts`,
  `tests/pg-fence.test.ts`
- Single mint process — `server/boot.ts`
  (one process, not enforced)
- Throttle is a global cap if `FA_TRUSTED_PROXY_HOPS`
  is wrong; refresh/exchange unlimited —
  `tests/http-throttle.test.ts`
- Removed PII persists as superseded pairs in the
  owner-only ledger; `fa_api` reads none of them —
  `tests/pg-fence.test.ts`,
  `tests/api-pii-tombstone.test.ts`
- On Render the host login, `fusion_angle`, keeps
  ADMIN on `fa_owner` (it created it), with no SET and
  no INHERIT: it holds none of the owner's rights, but
  can grant them back to itself from any database it
  can reach, and Render's own URLs carry its password —
  `tests/pg-render-host-step.test.ts` ('the host step
  lands whole as a non-superuser host')
- On Render PUBLIC keeps the four superuser rights —
  `plpgsql`, large-object creation, the advisory-lock
  functions, and catalog reads — since no superuser is
  offered; the seed reports them as `publicHoldings` —
  `tests/pg-fence.test.ts` ('seed: seed reports what
  PUBLIC still holds')
- No route rotates the owner login once its password
  is lost or changed by another holder: the rotation
  signs in with the new URL or the previous one, and
  `fusion_angle` cannot connect —
  `tests/pg-render-rotate-passwords.test.ts` ('a run
  whose owner URLs are both refused prints the 28P01
  line and changes nothing')
- From an api rotation's commit until WEB's deploy is
  live, the running WEB is refused new connections and
  an instance that restarts cannot boot —
  `tests/pg-render-rotate-passwords.test.ts` ('an open
  api connection survives a rotation and a new one is
  refused')
- A failed `ALTER ROLE … PASSWORD '<verifier>'` in the
  host step or the rotation can be written whole to
  Render's server log: `log_min_error_statement` is a
  superuser's to lower. It is a salted SCRAM verifier,
  never a password — `tests/render-host-step.test.ts`
  ('host statements carry verifiers, never passwords'),
  `tests/render-rotate-passwords.test.ts` ('rotation
  statements carry verifiers, never passwords')
- Chrome replaces the client's user-agent: the client
  sends `user-agent: fusion-angle/<sha>`, and Chrome's
  `fetch` silently sends its own `User-Agent` instead
  (crbug.com/571722), so a write from Chrome stores
  Chrome's line, not the build. It closes when its pin
  flips red — `tests/browser/fa-git-sha.test.ts`
  ('Chrome replaces the client user-agent')

[AUDIT-PLAN.md](AUDIT-PLAN.md) re-confirms each seam is still
KNOWN.

## Do not resurrect

- `states` table and the event-append path —
  pinned by comments in
  `tests/api-entity-history-routes.test.ts`
- flat `/records` and `/record-attributes` —
  `tests/api-records-verb-gaps.test.ts`
- `flows/:id/versions` writes —
  `tests/api-flows-versions-retired.test.ts`
- flat member POSTs —
  `tests/api-human-members.test.ts`
- org-scoped decorator stores —
  `tests/api-foreign-id-writes.test.ts`
- token / identity_providers HTTP —
  `tests/api-identity-spine-verb-gaps.test.ts`
- role grants —
  `tests/api-identity-spine-verb-gaps.test.ts`
- bulk history routes —
  `tests/api-objective-history.test.ts`,
  `tests/api-entity-history-routes.test.ts`,
  `tests/api-work-order-history.test.ts`
- flat `GET /members/:id/versions` —
  `tests/api-members-history.test.ts` (404; membership
  versions are the invitation document's PUT pairs)
- redo — `tests/api-flows-verb-gaps.test.ts`
- a work order's `/history` —
  `tests/api-work-order-history.test.ts` ('a work order's
  /history is a router 404'; history is `versions/`)
- a work order's `display_id` —
  `tests/api-work-orders-create.test.ts`,
  `tests/api-work-order-document.test.ts` (a create or
  document PUT carrying it answers 400; a GET serves
  none)

## How we got here

The store was a row plane, then dual-write, then the pair
plane. Org-scoped decorator stores gave way to claim
projection plus the write authorizer. Six deploy blockers
were disposed.
