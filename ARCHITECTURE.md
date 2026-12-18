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
time; the permission covenant (`--allow-net`, a
scoped `--allow-env`, and read and write on
`fa-outbox`) is baked in then too. `fa-outbox`
is the one directory the binary may read or
write, and no other: `--allow-read=fa-outbox
--allow-write=fa-outbox` (`bin/build`), which Deno
resolves against the directory the binary is
launched from. The read is there because boot
`lstat`s the outbox and refuses one that is not
private (`OUTBOX_NOT_PRIVATE`,
`server/mail-env.ts`). The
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
`FA_JWT_HMAC_SIGNING_KEY`, `FA_PORT`, and four
that name how mail leaves (`server/mail-env.ts`):
`FA_MAIL_TRANSPORT`, which is exactly
`provider:postmark`, the one vendor the provider
adapter knows (`MAIL_VENDOR_NAME`,
`server/mail-provider.ts`), or `outbox:` and an
absolute directory, and says where a mailed link goes;
`FA_MAIL_API_KEY`, Postmark's key
and the one secret of the four, required with a
provider and refused at boot, when non-empty, beside an
outbox; `FA_MAIL_FROM`, the sender's address, and so
the sending domain; and `FA_PUBLIC_ORIGIN`, the origin
every mailed link names, never the request's `Host`.
Boot refuses a `provider` that names no vendor
(`MAIL_VENDOR_MISSING`) and a vendor the adapter does
not know (`MAIL_VENDOR_UNKNOWN`), and each transport
refusal names both accepted forms, `provider:postmark`
and `outbox:`. It refuses a key its header cannot
hold whole
(`MAIL_API_KEY_MALFORMED`, naming no part of it): past
the whitespace `Headers` trims from its ends, that
header is printable ASCII, so no send throws on it. The
`listening` line names the transport's kind and no
other mail value.
`serve` also requires the three notification limits,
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
ask again sooner than the server said.
Optional `FA_TRUSTED_PROXY_HOPS`. Body over 1 MiB is 413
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

The provider adapter (`server/mail-provider.ts`)
speaks Postmark's HTTPS send API through platform
`fetch`; no SDK enters `deno.json`, and no word of
Postmark's vocabulary goes past that file. A request
carries `Content-Type` and `Accept` of
`application/json`, the `User-Agent` `fusion-angle`,
the bare `FA_MAIL_FROM` as its sender, and the key in
one header, `X-Postmark-Server-Token`. A message has
three attempts (`MAIL_ATTEMPTS`), each bounded at 10 s
by `AbortSignal.timeout` (`MAIL_ATTEMPT_TIMEOUT_MS`). A
timeout, a network fault, a 429, or a 5xx waits a
full-jitter backoff, from 250 ms doubling and capped at
2 s (`MAIL_BACKOFF_BASE_MS`, `MAIL_BACKOFF_CAP_MS`),
and tries again, so one send takes about 31 s at
worst, longer than the shutdown drain's 4 s by design.
The outcomes:

- `sent`: Postmark's 200 whose `ErrorCode` is 0. It
  means Postmark took the message, not that it
  reached an inbox.
- `refused`: every other answer, a Postmark 200 with
  another `ErrorCode` and a redirect included. A
  redirect is never followed, since the key would
  follow it.
- `unreachable`: the attempts spent.

A reason is ours: the vendor, the status or the
fault's name, and the attempt count; never the
address, the text, the key, or a word of Postmark's
body, which can echo the address. Postmark offers no
idempotency, so a retry can deliver a message twice:
after a timeout, a network fault, or a 5xx, each of
which may come after Postmark took the message, or
after a success whose body read failed.

The operator's steps outside the tree, before a
provider serves:

- Verify the sending domain, `FA_MAIL_FROM`'s, at
  Postmark, and publish the SPF, DKIM, and DMARC
  records it names for that domain.
- Use a key scoped to this product: Postmark has no
  send-only token, so its key is the Server API token
  of a Postmark server of this product's own.
- Take Postmark's data processing agreement: every
  mailed address goes to Postmark.
- Know Postmark's retention, since its copy of each
  message holds the address and a link that is live
  until it is spent or expires. Postmark keeps message
  content and metadata 45 days by default (7 to 365
  with an add-on).
  TODO.md's "Physical PII erasure — waits on its
  trigger" carries this copy.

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
  `fa_erasure_deletes`, and EXECUTE on nine named
  functions: the DDL's five, the two organization-row
  locks, the identity-creation hold
  (`fa_identity_creation_hold`), and
  `fa_credential_secrets`.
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
de-membership, demotion, logout-everywhere, and a
password credential replaced or revoked bite at the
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

A session names the password credential it was born
from. The access token and the refresh token each carry
the server-signed claim `credential`, that credential's
id (`mintPair`, `api/authentication.ts`). The code
exchange sets it from the code document's
`credential_id`, which authorize wrote (`codeStateOf`):
the credential sign-in verified, the one sign-in landed
where it rehashed an older verifier, or the one a
set-password redemption landed. Refresh and
token-exchange copy it from the verified token they are
presented. No caller can write it, and no token
document holds it. The refresh and exchange doors judge
it where they judge revocation
(`tokenRevocationReason`): a token is honored only
where its claim names the subject's current password
credential, a `set` one (`currentPasswordCredential`,
the latest password head by ledger order, never a
comparison of stamps across documents). The code
exchange judges a code's `credential_id` the same way
(`grantAuthorizationCode`). A token that names no
credential is honored only for a service identity,
which signs in with its key and holds no password; for
a person it is refused, and no person becomes a
service, since a kind does not change. A token refused so is answered
as a revoked chain is, byte for byte (401 `token chain
revoked`), and its reason (`token credential is not
current`, `token names no credential`) is logged and
never answered; a code refused so is the code door's
one 401 (`invalid_grant`). So a set-password
redemption and a sign-in that rehashes an older
verifier each end the person's other sessions, and an
organization admin's revocation of a credential ends
every one, each at its next refresh or exchange; a code
held from before any of them mints nothing. A
redemption writes no token document to do it, and reads
none. A gated page whose boot meets either refusal, at
the refresh or at the exchange after it, lands on
sign-in signed out (`bootAuthGate`,
`bootOrganizationGate`), and a public page renders
signed out, the token its refresh installed dropped
(`scopeBootIfCredentialed`, all three in
`web-app/app/app-boot.ts`). A stored code that names no
credential is the store's fault, a 500
(`storedCodeCredentialOf`). The bearer gate reads
claims alone, and no credential.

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
A person identity comes from the seed or from an
invitation: an organization admin's invitation to an
address that no identity's live PII holds creates that
person, under the global identity-creation hold
(`## Identity and memberships`). An AI or a service
identity comes from the memberships statement.
`POST identities/`
with a person body still mints an identity no view
lists, which TODO.md's "A person identity is created
only by its person, or by an invitation granted to its
address, which its person names at first sign-in"
retires. The identity fence admits an organization admin
to co-members alone, so an invited person who holds no
accepted seat is outside it, and the PII of one who
never signed in is no caller's to remove: TODO.md's "No
route removes the PII of an invitee who never signed
in".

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
`invitee_email` when the slot holds an address, and
`invitee_name`, when not empty, only on an `accepted` or
`removed` row; removed PII omits both. A `pending`,
`declined`, or `revoked` row joins no name, on the
invitations view and the item GET alike, each row judged
by its own state (`identityKindJoin`,
`api/invitations-domain.ts`): a name present for a
person who already held the address and absent for one
the invitation made would tell an organization admin
which it was. A `pending` row also joins
`latest_delivery`, its latest delivery event (below),
when one landed. The identity document is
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
another identity's nest. The invitee is no member of the
organization, so the nest serves it the two names the
card shows, `invitations/:membership-id/organization`
and `/inviter`, each `{ id, name }`, only while the
offer stands: pending and unexpired. No invitation read
joins the organization's or the inviter's name; the list
stays the stored membership.

Removal of a member of any kind is a membership write,
a PUT to `removed`. The last accepted admin refuses
(409), and a removed member's access ends at the next mint,
refresh, or expiry per the named covenant. The system
member is the constant `SYSTEM_MEMBER_ID`
(`shared/types.ts`), not a membership. A removed
membership stays a PUT head in state `removed`, and
the name resolver paints it "Former member" — an
author who left is not an unknown id.

An organization admin's invitation POST lands `pending`,
to any address. Accept (invitee) lands `accepted` on
that same document. It does not write a seat. Decline
and revoke land their states on it. The invitee reads
their own pending invitation on the identity nest.

A seat is an accepted membership. No organization admin
seats an identity that has not accepted: a person's seat
is its own accept of an invitation, and the members
statement creates an AI or a service member, identity
and seat in one statement. An organization admin
restores a removed seat (`removed` → `accepted`),
whoever removed it, and makes no other. A declined,
revoked, or removed membership is invited again.

A person joins only by invitation: the members statement
creates an AI or a service, never a person. The
invitation (`postOrganizationInvitation`,
`api/invitations-domain.ts`) decides under a lock. In
one readwrite transaction it takes the identity-creation
hold (`fa_identity_creation_hold`, SCHEMA.md
`## The fence`; a no-op on the memory backend, whose
transactions are already serial), reads which identity's
live PII holds the address, and lands one statement: the
received pair, the pending membership, and, where no
identity holds the address, a new `person` identity and
its PII `{ name: '', email, phone: '', bio: '' }`, each
a handler genesis under an id the server mints. Where
the person holds no live password, as a new one never
does, a password ticket rides too, expiring with the
invitation or fourteen days after the request, whichever
is earlier (`INVITATION_TICKET_LIFETIME_SECONDS`,
`api/password-tickets.ts`): the client chooses the
invitation's lifetime, and only the ticket sets a
password. Every invitation takes the hold, whatever
its address, and reads the same documents either way, so
two invitations of one new address make one identity and
the second attaches to it. An attempt whose read under
the hold differs from its read before lands nothing and
starts again, and so does one whose statement finds the
membership head moved since its read (stale or refused),
so a double submit is served the first one's invitation
on every path; three such attempts answer 409
`the invitation contended; retry`. The invitation counter,
five an hour per organization and address
(`INVITATION_MAIL_LIMIT`, `api/mail.ts`), answers 429
before the statement. A pending invitation sent again
stores nothing, mails nothing, and answers its head.
After the commit the invitee is mailed: a set-password
link where a ticket rode, which asks for a name where
the stored one is blank, else a notice with the sign-in
link. Neither mail names the organization or the
inviter, since an organization's name is an organization
admin's text. The person names themself when the link
sets their password (API.md, `set-password`).

Each send's outcome is a delivery event,
`{ at, outcome }` with `outcome` `sent`, `refused`, or `unreachable`, a
document at `/invitations/<membership-name>/deliveries/`
landed after the send, in a statement apart from the
invitation's. It holds no address, no token, and nothing
that says whether a ticket rode, which would tell an
organization admin that an account exists. "Not
delivered" is derived, never stored: a pending
invitation with no event reads so, as after a stop
between the commit and the send, or a sender that throws
(a 500; the invitation and its ticket stand). A pending
row's `latest_delivery` is its last event in the store's
(`response_at`, `id`) order. Resend,
`POST organizations/:id/invitations/:membership-id/deliveries/`
(`postInvitationDelivery`), mails a pending, unexpired
invitation again, latched by If-Match on the
invitation's head: a new ticket where the person still
holds no live password, else the notice, three an hour
per invitation (`RESEND_MAIL_LIMIT`), and one event,
which its 201 answers. Earlier tickets stay valid to
their own expiry, and the invitation's head does not
move. Resend judges its If-Match against the head it
read, before it mints or sends, and no row it lands
latches the invitation, so a revoke that lands between
that read and the event leaves one event on a revoked
invitation and, where a ticket rode, one live ticket,
which sets the invitee's own password from their own
mailbox: no takeover.

Every gate that takes an address trims and lowercases it
with `normalizedEmail` (`api/validators.ts`): the identity
PII entity, which the PII PUT and the invitation's new
person both form; the invitation POST
(`invitationFields`); and the sign-in username
(`authorizePassword`). The reason is
account matching, not transport: two spellings of one
address must find one identity. Forgot password trims and
lowercases its `email` the same way (`requestedAddressOf`,
`api/forgot-password.ts`), so it counts and looks up the
address sign-in matches. An invitation POST whose `email`
is only whitespace is 400.

Every gate that writes or accepts an address then judges
its shape with `isMailbox` (`shared/mailbox.ts`), the one
shape: exactly one `@` with text on each side, at most
254 characters, and no whitespace, no control character,
and none of `, ; : < > " ( ) [ ] \`. The reason is
transport: an address written as one line is one line,
and a `To` line that holds it holds one address. The
gates are the PII PUT (`putIdentityPii`), 400 before any
read; `postIdentityPiiDocumentOp`, which the seed lands
each address through, so the seed is no way around it;
the invitation POST (`invitationFields`), whose new
person's PII carries the address it judged; forgot
password, with its one 400; and `FA_MAIL_FROM` at boot
(`server/mail-env.ts`). The two PII gates still admit
the empty address, the no-address value, and the others
refuse it. Every other refusal is 400 `email is not a
mailbox address`, which repeats nothing of the address.
A quoted local part (`"ann lee"@example.com`) and a
domain literal (`ann@[127.0.0.1]`) are refused on
purpose: each needs a mark the shape forbids. No dot is
required in the domain, so `walk@localhost` is a
mailbox. The read of a stored row is never judged: an
address stored before the shape still reads and still
signs in, and a PII PUT that sends it is 400. The sign-in
page sends it too: at sign-in the page refuses only what
it refused before the shape, less the dot it asked of a
domain, and its other modes judge the shape
(`web-app/auth/index.ts`). The mail
seam judges nothing where a message is formed: forgot
password mails a stored address only where it equals
the one its door judged.

An address is frozen on `PUT identities/:id/pii`
(`putIdentityPii`, `api/routes.ts`), since a changed
address plus forgot password is a takeover. A slot
holding an address admits that address alone, compared
after `normalizedEmail`; an empty slot, never written,
DELETEd, or written empty, admits the empty address
alone. Every refusal is one 409, `the address cannot be
changed here`, for every caller. The name, phone, and
bio stay editable. A person's PII can still be DELETEd,
by an organization admin for any co-member (the route
sits under the `/` rows of `ROUTE_POLICY`, and
`authorizeIdentityPii` admits an organization admin
for another identity), and a DELETE ends that person's
sign-in, which finds a person by the address a live PII
slot holds, until TODO.md's "A verified change of a
person's address" ships. The Members detail page shows
the address as read-only text and sends the one it
read. The freeze also keeps the address an invitations
view joins the one the organization admin typed.

An identity's kind is frozen on `PUT identities/:id`
(`putIdentityDocument`, `api/routes.ts`): a body naming
a kind other than the live head's is one 409, `the kind
cannot be changed`, for every caller, after the
conditional and before anything lands. A person made a
service could have keys registered in their name
(`requireServiceIdentity`) and take a
`client_credentials` token as them, with their roles in
every organization. A PUT that restates the kind
answers as before, and a person's profile stays
editable. Every other write of an identity document is
a genesis: the seed, the members statement, the
invitation's new person, and `POST identities/`.

Forgot password is `POST authentication/password-tickets/`
(`api/forgot-password.ts`), bearer-exempt and throttled
as the other two doors are. A well-formed request is
answered 202 `{}` before anything is read; its work runs
after, supervised, and lands a ticket and mails its link
only where the address names a person with a live
address. The work's one log line is `password ticket
request`, holding the request id and an outcome
(`no-match`, `not-landed`, `sent`, `refused`, or
`unreachable`). No log line holds an address, a token,
or a link: the link exists in one place, the message
handed to the sender.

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
return `Promise<void>` by default, or the `HttpMessage`
the server answered (`postPasswordTicketRequest`, the
forgot door's 202); change-awareness flows through
notification channels. Named exceptions, which return
a value that is no message:
`putRecordInstance` / `patchRecordInstance` → `{ etag }`;
`postInvitation` → `InvitationOutcome`;
`postMockDataLoad` / `postBootstrap` →
`SeededCredentials`; `postSessionRefresh` →
`SessionCredentials`; `postPasswordLogin` /
`postPasswordSetting` → `SessionCredentials | null`;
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
the subscriptions it already holds. A handler that hears
several channels holds them through one `subscribeToAny`
(`client/channels.ts`), which runs it a microtask after
a burst, once however many of its channels the burst
reached: a ring, which sends on every channel in one
loop, reads once per handler and not once per channel,
and so does a write that notifies two kinds. A
subscriber that throws is reported (`reportError`), and
every other still hears the ring. A painted panel
reads again in place and keeps what the person chose
while the new read still has it; a first load keeps its
loading state. What the person has open can hold a ring
(`RingReader`, `web-app/app/ring-reader.ts`). A form
filled from the held read holds the next read until it
closes, so its save names the head it was filled from. A
dialog drawn in the panel, or a control moved and not
saved, holds the paint alone, so a confirm names the
newest head. A write refused with 412, where `reportFault`
tells it, says "this changed since you opened it"; the
ideas and organization saves toast only their own failure,
and the member form's save says in words of its own which
half landed (`web-app/app/human-save-words.ts`). A channel
has two inputs: this tab's own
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
  reads none of them. A set-password redemption adds
  its pair to them: its fenced request secrets hold the
  `Authorization: Basic` line, which is the spent token
  and the new password, and its fenced request body
  holds the person's name. The token and the password
  rest in no other column —
  `tests/api-shadow-ledger-auth.test.ts`,
  `tests/pg-fence.test.ts`,
  `tests/api-set-password.test.ts` ('no column fa_api
  reads holds the token, and no served answer carries a
  verifier')
- Single mint process — `server/boot.ts`
  (one process, not enforced)
- Throttle is a global cap if `FA_TRUSTED_PROXY_HOPS`
  is wrong; refresh/exchange unlimited. Forgot password
  (`authentication/password-tickets/`) shares the
  authorize limit per client address, and the mail adds
  three caps an hour, which are forgot password's, the
  invitation's, and the resend's (`FORGOT_MAIL_LIMIT`,
  `INVITATION_MAIL_LIMIT`, `RESEND_MAIL_LIMIT`,
  `api/mail.ts`). Each cap is per process, and each
  counter holds at most `MAIL_COUNTER_MAX_KEYS` keys. A full counter
  asked for a new key drops every expired stamp and, if
  no key emptied, the key admitted least recently, so an
  evicted key counts from none again: a flood of
  about that many fresh keys within the hour can give
  one address its cap in further mails. The counter
  never refuses a new key for being full, so no flood
  turns a door off for other keys; the mail goes to the
  address's holder alone —
  `tests/http-throttle.test.ts` ('forgot password shares
  the authorize limit'), `tests/mail.test.ts` ('a full
  counter evicts its stalest key')
- Removed PII persists as superseded pairs in the
  owner-only ledger; `fa_api` reads none of them. A PUT
  that races a DELETE of the same PII can land only the
  address the PUT's pre-read saw, or the empty address
  where that read saw none; it never lands a new one —
  `tests/pg-fence.test.ts`,
  `tests/api-pii-tombstone.test.ts`,
  `tests/pii-address-freeze.test.ts` ('a create latch
  raced by a DELETE lands no new address')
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

- A credential replaced or revoked ends a session only
  at its next refresh or exchange. An access token
  minted before still passes the bearer gate until it
  expires (15 min), though it can no longer be
  exchanged. An organization admin's revocation of a
  person's password credential ends that person's
  sessions so, in every cookie jar, and a sign-in that
  rehashes a `$pbkdf2-sha256$` verifier ends that
  identity's other sessions, once —
  `tests/api-set-password.test.ts` ('an organization
  admin\'s revocation of a credential ends the person\'s
  sessions', 'a rehash ends a session born from the
  credential it replaces', 'an access token from before
  a redemption cannot be exchanged after it')
- Two sign-ins of one person that both read a
  `$pbkdf2-sha256$` verifier both rehash it. By ledger
  order the later credential stands, so the other
  sign-in's code is 401 at its exchange, or its session
  ends at its next refresh, and that sign-in is done
  again. It can happen once for a verifier —
  `tests/api-set-password.test.ts` ('a rehash ends a
  session born from the credential it replaces')
- token-exchange renews a session with no refresh
  cookie. It takes an access token as its bearer and
  mints a pair on a new chain, whose access token can be
  exchanged in turn before it expires, without end. An
  access token's jti holds no token document, so the
  revocation of its session's chain, and that chain's
  refresh lifetime, do not reach it. What ends it is
  the logout-everywhere stamp, the credential it names
  replaced or revoked, or fifteen minutes with no
  exchange —
  `tests/api-set-password.test.ts` ('an access token
  still renews by exchange after its chain is revoked'),
  `tests/api-token-exchange-revocation.test.ts`
  ('token-exchange rejects a logged-out subject token')
- A token minted by a build before the `credential`
  claim names none, and a code such a build wrote names
  none. There is no `migrate`: the first boot of this
  build over a live database refuses every person's
  refresh and exchange, so each person signs in again
  within the access TTL, and a code not yet exchanged is
  a 500 until it expires (10 min). A service's tokens
  are honored as before —
  `tests/api-set-password.test.ts` ('a token that names
  no credential is honored for a service alone', 'a
  stored code that names no credential is a 500, never a
  session')
- A set-password redemption can land its `set` after a
  revocation it did not see. No row latches the ticket's
  third liveness condition, that no password credential
  of the person landed after the ticket: a credential is
  a genesis under a fresh id, and no head stands for the
  person's latest one. A revocation an organization admin
  lands between the redemption's verdict and its
  statement, or a `set` from a second live ticket of the
  same person redeemed at once, is not seen, so the
  redemption's `set` lands after it and by ledger order
  outranks it. The mailbox's holder could ask for a link
  after either and set a password anyway —
  `tests/api-set-password.test.ts` ('a revocation between
  the verdict and the statement does not refuse the
  redemption')
- A redemption does not refuse where a named person's PII
  is DELETEd between its verdict and its statement: the
  statement latches the PII head only where the stored
  name was blank, and writes no PII for a named person,
  so it lands and does not restore the PII —
  `tests/api-set-password.test.ts` ('a named person\'s
  PII removed between the verdict and the statement is
  not restored')
- The shutdown drain waits for the mail's supervised work
  `MAIL_DRAIN_MS` (4 s, `server/http-server.ts`) at most,
  then logs `supervised work cut short` and goes on. A
  forgot-password send cut short leaves the ticket
  landed and no mail sent, so the person asks again; an
  invitation's leaves no delivery event, which reads as
  not delivered —
  `tests/http-server.test.ts` ('close gives up after
  MAIL_DRAIN_MS')
- Forgot password answers before any read, and its work
  runs after the answer on the one event loop, so work
  that matched a person (a mint, a write, a send) finishes
  later than work that matched none. The answer itself,
  bytes and timing, does not depend on the address —
  `tests/api-forgot-password.test.ts` ('the answer is
  formed before any read')
- A set-password redemption refused at its first verdict
  pays no password hash, where a failed sign-in pays one
  (`equalizeFailureTiming`). A guessed token is always
  `unknown`, so it always takes that path, and the
  verdict's reads differ by kind. Every refusal is the
  same 401, whole —
  `tests/api-set-password.test.ts` ('every refused ticket
  answers sign-in\'s 401, whole, stores nothing, and
  logs its kind')
- A set-password link's fragment stays in the address bar
  and its history entry until the page's module strips it,
  and boot's session probe, the anonymous refresh at the
  token door, runs first. A fault at that probe, a 5xx or
  no network, stops boot before the module runs, so the
  fragment stays until the page is left. It is never
  sent, since no request carries a fragment (RFC 3986
  §3.5), and never logged — `scopeBootIfCredentialed`,
  `web-app/app/app-boot.ts`; `init`,
  `web-app/auth/set-password.ts`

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
