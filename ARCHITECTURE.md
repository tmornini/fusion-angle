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
Boot refuses an `FA_JWT_HMAC_SIGNING_KEY` under 32
bytes of UTF-8 (`SIGNING_KEY_MIN_BYTES`,
`server/postgres-gate.ts`) with `FA_JWT_HMAC_SIGNING_KEY
must be at least 32 bytes`: RFC 7518 §3.2 asks an HS256
key to be as long as its hash, and every sign-up link
hands a stranger a token signed under a key derived from
it (HKDF, `api/sign-up-links.ts`) to guess against.
Boot refuses a `provider` that names no vendor
(`MAIL_VENDOR_MISSING`) and a vendor the adapter does
not know (`MAIL_VENDOR_UNKNOWN`), and each transport
refusal names both accepted forms, `provider:postmark`
and `outbox:`. It refuses a key its header cannot
hold whole
(`MAIL_API_KEY_MALFORMED`, naming no part of it): past
the whitespace `Headers` trims from its ends, that
header is printable ASCII, so no send throws on it.
Three more name the Postmark stream each purpose of a
mail (`MailPurpose`, `api/mail.ts`) leaves on:
`FA_MAIL_STREAM_SIGN_UP`, the sign-up link and the
notice that an address already has an account;
`FA_MAIL_STREAM_INVITATION`, an invitation and its
Resends; and `FA_MAIL_STREAM_PASSWORD_RESET`, forgot
password's link. They follow the key's rules: required
with a provider, so an absent or empty one is `missing
required env` naming it, and refused, when non-empty,
beside an outbox (`MAIL_STREAM_SIGN_UP_REFUSED` and its
two siblings, `server/mail-refusals.ts`). Only the
provider adapter turns a purpose into Postmark's
`MessageStream`, and every request names one, so
Postmark's default stream, which cannot be deleted, is
sent nothing, and one paused stream stops one purpose
alone. A stream Postmark does not have refuses each mail
sent on it, which boot cannot see, so all three exist at
Postmark before a deploy names them. The `listening`
line names the transport's kind and, under a provider,
the three streams as `mailStreams`, which are no secret
and which two swapped would misroute where only the
operator sees; it names no other mail value.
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
`serve` requires `FA_CLIENT_ADDRESS`, where a caller's
address is read (`clientAddressSourceOf`,
`server/client-address.ts`): `socket`, the connection's
peer, on a port clients reach directly (a local stack,
`./bin/develop`, a test), or `header:cf-connecting-ip`,
the header Cloudflare writes over whatever a client sent,
in production, and only while every route to the service
passes through Cloudflare: on any other route the client
writes it. It has no default, since either would be
wrong somewhere and silent: `socket` behind the edge
makes every visitor one client, and the header on an
open port lets anyone choose their own count. Boot
refuses an absent one with `missing required env`, and
any other value with `FA_CLIENT_ADDRESS must be socket
or header:cf-connecting-ip`, so no one can name a header
a client controls. It is no secret, and the `listening`
record logs it as `clientAddress`. `Forwarded` and
`X-Forwarded-For` are never read. `clientNetworkOf`
turns the address into the two names a client is
counted under: an IPv4 address, or one written in IPv6
(`::ffff:203.0.113.7`), is its own `network` and `site`;
an IPv6 address's `network` is its /64 and its `site`
its /48; and an address that is absent, malformed, sent
twice, or carries a port, a zone, or brackets is
`unnamed` for both, one name for every such caller, so
hiding an address gains nothing. The sign-in throttle
counts by `network` alone, sign-up's day by both
(`## KNOWN seams`). The site's `/status`, asked for JSON,
adds `counted-as`, the `network` this caller is counted
under, from the reading the throttle takes; it is
answered before any count, so asking locks nobody out.
`/api/status` names no caller.
Body over 1 MiB is 413
(`server/http-server.ts`
`REQUEST_BODY_MAX_BYTES`), and a body under
`/api/authentication/` over 4 KiB is 413 too
(`AUTHENTICATION_BODY_MAX_BYTES`, 4096 bytes), refused
by the listener before the API sees it: a token or a
password rides a header line and never the body, so a
real body is far smaller, and what those doors store
may be charged to no one's write budget. Ahead of every
other refusal, the listener answers 501 `method not
implemented` to a method the API could not read as it
arrived (`readAsSent`): DELETE, GET, HEAD, OPTIONS,
POST, or PUT not in upper case, which the Fetch
`Request` it hands the API would upper-case, though a
method is case-sensitive (RFC 9110 §9.1), and CONNECT,
TRACE, or TRACK in any case, which a `Request` cannot
carry. `serve` neither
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
- Create the three transactional streams the stream
  variables name, `sign-up`, `invitation`, and
  `password-reset` in production, on the one Postmark
  server, and save the three variables in the web
  service.
- Take Postmark's data processing agreement: every
  mailed address goes to Postmark.
- Know Postmark's retention, since its copy of each
  message holds the address and a link that is live
  until it is spent or expires. Postmark keeps message
  content and metadata 45 days by default (7 to 365
  with an add-on).
  TODO.md's "Physical PII erasure — waits on its
  trigger" carries this copy.

The release check. Before the deploy, the operator saves
`FA_CLIENT_ADDRESS=header:cf-connecting-ip` and the three
stream variables in the web service, and the three
streams they name exist at Postmark. A missing variable
stops the new build at boot, by name, before it serves
anyone. After the deploy:

1. Ask `/status` on the public host three ways:

   ```bash
   ask() { curl -s -H 'Accept: application/json' "$@" \
       https://fusionangle.com/status; echo; }
   ask                                        # here
   ask -H 'X-Forwarded-For: 203.0.113.9' \
       -H 'Forwarded: for=203.0.113.9' \
       -H 'True-Client-IP: 203.0.113.9'       # forged
   ask -H 'CF-Connecting-IP: 203.0.113.9'     # refused
   ```

   It passes when the first answer's `counted-as` names
   the caller's own address (an IPv6 one as its /64) and
   not `unnamed`; the second names the same; the third is
   the edge's `error code: 1000`, its refusal of a request
   that carries that header; and the first, run from
   another network such as a phone's, names a different
   one.
2. Ask Render's own address for the site directly, past
   Cloudflare (`curl --resolve`), and confirm it does not
   serve it: where it does, a client that reaches it
   writes its own `CF-Connecting-IP`, and
   `header:cf-connecting-ip` is safe only while every
   route to the service passes through Cloudflare.
3. Within minutes of the deploy, send one mail of each
   purpose to an address of the operator's own. A stream
   Postmark lacks refuses each mail as it is sent, which boot
   cannot see, and no answer changes: sign-up and forgot
   password answer 202 either way, and an invitation still
   lands. The log shows each as
   `sent`, and Postmark shows each in its stream.
4. Remove `FA_TRUSTED_PROXY_HOPS` from the web service,
   if it is set: nothing reads it. Leave it until no
   return to an earlier build is planned.

Until the check passes, every visitor may be one client:
were the header absent, each caller would be `unnamed`,
so the whole site would share five sign-ins a minute and
ten sign-ups a day, and only `/status` and the 429
records' `counted-as` would say so. When they say so, no
setting repairs it: `FA_CLIENT_ADDRESS` names no header
but `cf-connecting-ip`, and `socket` behind the edge makes
every visitor one client too. The operator deploys the
previous build, which reads `FA_TRUSTED_PROXY_HOPS` (step
4), while the route through the edge is fixed.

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
micromark 4.0.3 and three of its GFM extensions,
tables, strikethrough, and literal autolinks, reach the
browser behind `web-app/app/markdown.ts` only (named
exception): `markdownHtmlOf` answers a chat message's
text as `SafeHtml`, with raw HTML escaped, a link's
unsafe protocol dropped, and images and character
references turned off. `tests/markdown-import-graph.test.ts`
fails any other product file that imports micromark.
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
else 403 — there is no global default. A token exchange
that names no organization is scoped there too, and one
for a subject with no seat is 403 `subject is a member of
no organization`, minting nothing (`grantTokenExchange`,
`api/authentication.ts`). So the server alone says where
a person lands: the browser names an organization only
when its saved choice, or in recovery the request's own,
is still a seat, and otherwise names none and reads its
organization from the token
(`postActiveOrganizationExchange`,
`client/organization-session.ts`). A seat's `at` is
its writer's, and never moves back: in
`membershipTransition` (`api/memberships.ts`), which
every move passes, a move dated before the head it
follows lands with the head's date, and a retype keeps
the date its seat began with, so no organization admin
can make their seat a person's earliest. An earlier date
is carried forward, not refused: two honest clocks
differ, and a seat accepted with a date far ahead must
still be removable.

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
each at its own next refresh. The stamp's `at` is its
writer's clock, and every token minted up to it is
refused. It counts no later than its pair landed, by
the ledger's clock, plus
`SIGN_OUT_CLOCK_ALLOWANCE_SECONDS`, 5
(`deriveTokenRevocationsFor`,
`api/derive-identity-spine.ts`), so a stamp dated ahead
refuses the identity's new tokens for at most five
seconds after it lands. The gate does not refuse a
stamp dated ahead, since the page's own Sign out sends
the browser's clock, and a browser a few minutes fast
would lose it. The GET serves the stamp as written;
only the gate reads the bound.

A session names the password credential it was born
from. The access token and the refresh token each carry
the server-signed claim `credential`, that credential's
id (`mintPair`, `api/authentication.ts`). The code
exchange sets it from the code document's
`credential_id`, which authorize wrote (`codeStateOf`):
the credential sign-in verified, the one sign-in landed
where it rehashed an older verifier, or the one a
set-password or sign-up redemption landed. Refresh and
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
organization admin's revocation of the credential of a
member seated with them alone ends every one, each at
its next refresh or exchange; a code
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
no token, and never acts over HTTP. An organization
comes from the operator's seed or from a sign-up: the
redemption of a mailed sign-up link creates one
organization, with no domain and no billing date, and
seats its person there as its organization admin
(`authorizeSignUp`, `api/authentication.ts`). No other
request creates one. A person identity comes from the
seed, from an invitation, or from a sign-up: an
organization admin's invitation, or a sign-up
redemption, for an address no one holds
(`addressHolderOf`, `api/address-holder.ts`: no live
identity PII holds it, and no seat's member PII of a
person whose identity PII was never written) creates
that person. An invitation of an address someone holds
attaches to its holder, and a sign-up redemption of an
address a person whose identity PII was never written
holds completes them, keeping their pending
invitations. Each takes the global identity-creation
hold and reads the address's holder again under it
(`landHoldingAddress`, `api/invitations-domain.ts`;
`## Identity and memberships`). A sign-up redemption
also writes its person's default organization, naming
the new one, so they land there even where an older
seat is earlier. An AI or a service identity comes from
the memberships statement. No request creates an
identity alone: `identities/` takes no POST (API.md,
step 6). The identity fence admits an organization admin
to co-members alone, so an invited person who holds no
accepted seat is outside it, and the address of one who
never signed in, in their seat's member PII, is no
caller's to remove: TODO.md's "No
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
Two routes answer their own identity alone, before any
seat of the path's identity is read: identity PII,
`identities/:id/pii`, and the person's door to their
member PII,
`identities/:id/invitations/:membership-id/pii`
(`PATH_IDENTITY_ONLY_ROUTES`, `api/api.ts`). The
organization fence (`fenceRequest`) runs first, then the
role policy, then this check (API.md, Dispatch order). A
caller the fence refuses, one with no accepted seat among
them, meets no role policy: they reach this check on a
GET of identity PII and on every verb of the member PII
door, and any other verb of identity PII is the fence's
403 (API.md, Member PII). A seated caller's GET, PUT, or
DELETE of another identity there, a co-member's and an
organization admin's alike, is 403 `forbidden: <METHOD>
<path> answers its own identity alone`, whatever the
identity holds or whether it exists, once a membership
id's identity half names the path's (else 404, below); a
seated caller's HEAD or OPTIONS, and their POST, PATCH,
or QUERY without the `admin` role, is the role policy's
403 first, the person's own included. A caller the fence
refuses is answered that self-only 403 on every verb of
another identity's member PII door, and 405 on their own
door for a verb it does not serve.
The organization admin's `/` rows stay and reach only
co-members and the claim organization.

A shared member's account is their own. Once the path
identity holds an accepted seat in an organization other
than the claim organization, an organization admin makes
no write under its `identities/:id`. Every write there is
the identity's own, and the organization admin's is 403
`forbidden: <METHOD> <path> names an identity seated in
another organization, which it alone may change`, in the
fence, before the body is read: a token document, a
provider link, a session's rotation or revocation, a
sign-out stamp, a credential, the identity, its
registration, its default organization, and an
invitation's answer. The two self-only routes above are
refused before this check, on every seat. An organization
admin edits a member's details in the seat's member PII
(the Members Edit form) and removes them there (Remove
details). Without the rule the organization admin of one
of a person's two organizations could mark as issued
again a refresh token that rotation spent or a revocation
killed, and mint as the person in the other organization;
store a way of signing in as them; spend their refresh
token; end their sessions everywhere; or leave them no
password. Pending, declined, revoked, and removed seats
do not count, and reads do not change. While the
identity is seated in the claim organization alone, this
check does not bind an organization admin there: the
role policy and each route's handler decide, and the two
self-only routes above, the default organization's PUT
(`putIdentityDefaultOrganization`,
`api/organization-requests.ts`), and an invitation's
answer (`requireInvitee`, `api/invitations-domain.ts`)
stay the identity's own. The check binds an
organization admin alone and asks that first: a plain
member's write is refused as it always was, without a
read of other seats, so its answer is the same for a
shared identity and an unshared one and tells nothing of
seats elsewhere. A write route added later under
`identities/:id` is closed to the organization admin of
a shared identity, with no exception to join.
The check reads and the write follows, so a seat
accepted between them is not seen, and it does not undo
what an organization admin wrote while the identity was
seated with them alone (TODO.md). Who may sign a shared
member out everywhere or revoke their password is the
operator's to open (TODO.md). Path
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
human if and only if it is `person`. It also joins
`pii`, the seat's member PII whole, where that document
is a live PUT the reader is served (`memberPiiServes`),
so a page names and addresses a member from the join or
from the seat's own member PII, and asks
`identities/:id/pii` for no seat. The join
withholds a pending-era document, known by its empty
name, from every reader but an organization admin
(`memberPiisOf`, `api/invitations-domain.ts`); a
`pending` row, which an organization admin alone reads,
carries it whole, and so does a `declined` or `revoked`
row until its person removes the document on their own
door, after which it carries no `pii`. That
document's name is empty for every invitee, a new
address and an account alike, so it tells an
organization admin nothing of whether the invitation
made the person: an identity's name would. A `pending` row also joins
`latest_delivery`, its latest delivery event (below),
when one landed. The identity document is
`{ kind }` and no more: how it signs in, never what an
organization says about it. That is the membership's
profile, the organization's own document stored beside
the membership at
`/invitations/<organization-id>:<identity-id>/`, named
`profile`, so one identity seated at two organizations
reads two profiles. Every member of the organization
reads it; an organization admin alone writes and removes
it, a person's own included. It
outlives the membership's removal and the removal of the
identity's PII, and every roster read joins it, as it
joins the seat's member PII as `pii`. Beside
it, at the same path and named `pii`, is the seat's
member PII, `{ name, email, phone, bio }`: the person's
details as that organization's members read them. So a
human seat can hold two documents of its own beside the
membership: the profile, the organization's words, which
a seat may lack, and the member PII, the person's, which
its invitation, its accept, or its sign-up lands; API.md (Member PII) says
who reads, writes, and removes it in each seat state. It
too outlives the membership's removal, and the removal
of the identity's PII touches it not at all. A
service identity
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
stays the stored membership. The inviter is named by
their member PII in the inviting organization, and only
where that seat is accepted or removed: a pending,
declined, or revoked seat, or none, is 404.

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
that same document. It does not write a seat. In the
same statement it lands the member PII the invitee typed,
in order on the pending-era one the invitation wrote, so
the seat and its details land together or not at all.
Decline and revoke land their states on it. The invitee
reads their own pending invitation on the identity nest.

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
transactions are already serial), reads who holds the
address (`addressHolderOf`, `api/address-holder.ts`): the
identity whose live identity PII holds it, else a person
whose identity PII was never written, by their seats'
member PII. It lands one statement: the
received pair, the pending membership, the seat's member
PII, pending-era, the typed address and three empty
keys, and, where no one holds the address, a new
`person` identity, a handler genesis under an id the
server mints, and no identity PII. Where
the person holds no live password, as a new one never
does, a password ticket rides too, expiring with the
invitation or fourteen days after the request, whichever
is earlier (`INVITATION_TICKET_LIFETIME_SECONDS`,
`api/password-tickets.ts`): the client chooses the
invitation's lifetime, and only the ticket sets a
password. Every invitation that forms a statement takes
the hold, whatever its address, and reads who holds it
again under the hold, so two invitations of one new
address make one identity and the second attaches to
it. An address no live identity PII holds costs more
reads as well: the PII head of every person, to find
those whose identity PII was never written, and the
seats and member PII of each such person until one
holds it (TODO.md's "An invitation's PII scan grows
with every identity"). An attempt whose read
under the hold differs from its read before lands
nothing and starts again, and so does one whose
statement finds the membership head or the member PII
head moved since its read (stale or refused), so a
double submit is served the first one's invitation on
every path; three such attempts answer 409
`the invitation contended; retry`. The invitation counter,
five an hour per organization and address
(`INVITATION_MAIL_LIMIT`, `api/mail.ts`), and the
organization's count of 24 hours (`## KNOWN seams`)
answer 429 before the statement, or 503 where the count
all young organizations share is spent. A pending
invitation sent again stores nothing, mails nothing, and
answers its head.
After the commit the invitee is mailed: a set-password
link where a ticket rode, which asks for a name where
the person holds no identity PII, else a notice with the
sign-in link. Neither mail names the organization or the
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
which its 201 answers. The address is the pending seat's
member PII's, read before the invitation's head, and
Resend reads no identity PII; the ticket's statement
rings nobody, so a Resend that lands its delivery event
rings once, with that event, whether or not a ticket
rode. Its link asks for a name where the invitee holds
no password credential of any status. Earlier tickets
stay valid to their own expiry, and the invitation's
head does not move. Resend judges its If-Match against
the head it read, before it mints or sends, and no row
it lands latches the invitation, so a revoke that lands
between that read and the event leaves one event on a
revoked invitation and, where a ticket rode, one live
ticket, which sets the invitee's own password from
their own mailbox: no takeover. An invited person whose
identity PII was never written recovers a lost
invitation by the organization admin's Resend, or by
signing up with the address, which completes them;
forgot password mails them nothing.

Every gate that takes an address trims and lowercases it
with `normalizedEmail` (`shared/mailbox.ts`, beside
`isMailbox`): the identity PII entity, which the PII PUT,
the first password, and sign-up form; the member PII
entity (`validateMemberPiiEntity`, `api/validators.ts`),
which the member PII PUT, an accept's `pii`, the seat an
invitation lands, and a sign-up's founder's seat all form;
the invitation POST (`invitationFields`); and the sign-in
username (`authorizePassword`). The reason is account
matching, not transport: two spellings of one address must
find one identity. Forgot password trims and lowercases
its `email` the same way (`requestedAddressOf`,
`api/forgot-password.ts`), so it counts and looks up the
address sign-in matches. An invitation POST whose `email`
is only whitespace is 400.

Every gate that writes or accepts an address then judges
its shape with `isMailbox` (`shared/mailbox.ts`), the one
shape: exactly one `@` with text on each side, at most 254
characters, and no whitespace, no control character, and
none of `, ; : < > " ( ) [ ] \`. The reason is transport:
an address written as one line is one line, and a `To`
line that holds it holds one address. The gates are the
PII PUT (`putIdentityPii`), 400 before any read;
`postIdentityPiiDocumentOp`, which the seed lands each
address through, so the seed is no way around it; the
member PII PUT and an accept's `pii`
(`validateMemberPiiWrite`), and every other form of the
member PII entity, the seat an invitation lands and a
sign-up's founder's seat among them; the invitation POST
(`invitationFields`), whose seat's member PII carries the
address it judged; forgot password,
with its one 400; and `FA_MAIL_FROM` at boot
(`server/mail-env.ts`). The two PII gates and the member
PII's still admit the empty address, the no-address value,
and the others refuse it. Every other refusal is 400
`email is not a mailbox address`, which repeats nothing of
the address. A quoted local part (`"ann lee"@example.com`)
and a domain literal (`ann@[127.0.0.1]`) are refused on
purpose: each needs a mark the shape forbids. No dot is
required in the domain, so `walk@localhost` is a mailbox.
The read of a stored row is never judged: an address
stored before the shape still reads and still signs in,
and a PII PUT that sends it is 400. The sign-in page sends
it too: at sign-in the page refuses only what it refused
before the shape, less the dot it asked of a domain, and
its other modes judge the shape (`web-app/auth/index.ts`).
The mail seam judges nothing where a message is formed:
forgot password mails a stored address only where it
equals the one its door judged.

An address is frozen on `PUT identities/:id/pii`
(`putIdentityPii`, `api/routes.ts`), since a changed
address plus forgot password is a takeover. A slot
holding an address admits that address alone, compared
after `normalizedEmail`; an empty slot, never written,
DELETEd, or written empty, admits the empty address
alone. Every refusal is one 409, `the address cannot be
changed here`, for every caller. The name, phone, and
bio stay editable. A person's identity PII can still be
DELETEd, by the person alone (`PATH_IDENTITY_ONLY_ROUTES`,
`api/api.ts`), and a DELETE ends that person's
sign-in, which finds a person by the address a live PII
slot holds, until TODO.md's "A verified change of a
person's address" ships. The Members detail page edits
the seat's member PII, not the identity's: its Email is
an input that writes the seat's address, and the
identity's stays frozen. The invitations view joins
`pii.email`, the address the organization admin typed,
for a pending row, since a pending seat's member PII
takes no write, and for a declined or revoked one until
its person removes the document; a row with no joined
document shows the absence mark, `—`.

A member PII's address is not frozen after the accept:
an organization admin and the person each replace it on
an accepted seat (`validateMemberPiiWrite` judges its
shape alone); an organization admin replaces a
co-member's in the Members Edit form. It is a contact
for one organization: no
sign-in reads it, no mail goes to it, and no document is
found by it, so a changed one takes nothing over. Before
the accept it is the address the invitation was sent
to, and a pending seat's member PII takes no write on either
door.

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
invitation's new person, and the sign-up redemption's.

Forgot password is `POST authentication/password-tickets/`
(`api/forgot-password.ts`), bearer-exempt and throttled
as the other three doors are. A well-formed request is
answered 202 `{}` before anything is read; its work runs
after, supervised, and lands a ticket and mails its link
only where the address names a person with an account at
a live address: a person whose live identity PII holds it,
with a password credential of any status or an accepted
seat (`personHasAccount`, `api/sign-up-links.ts`). An
address no one holds, a service's, and an invited
person's who holds no identity PII each land nothing and
are mailed nothing. The link it mails asks no name
(`ticketRequestOutcome`). The
work's one log line is `password ticket request`, holding
the request id and an outcome (`no-match`, `not-landed`,
`sent`, `refused`, or `unreachable`). No log line holds an address, a token,
or a link: the link exists in one place, the message
handed to the sender.

Sign-up is `POST authentication/sign-ups/`
(`api/sign-up-request.ts`), beside forgot password:
bearer-exempt, throttled, POST alone, and the same body,
`{ email }`, refused in the same words. A well-formed
ask is answered 202 `{}` before anything is read, the
same for every address, and its work runs after,
supervised: it reads what the address is to sign-up
(`addressStandingOf`, `api/sign-up-links.ts`) and sends
one mail on the `sign-up` stream. An address that has
an account gets a notice with the sign-in and
forgot-password links and no token; any other gets a
sign-up link, `/auth/set-password.html#sign-up=<token>`,
good for 24 hours. Neither writes a row. The work's one
log line is `sign-up request`, holding the request id,
which mail went (`link` or `notice`), and the sender's
outcome. No log line holds the address, the token, or
the link. The link's token is signed with a key derived
from `FA_JWT_HMAC_SIGNING_KEY` that signs nothing else,
names a normalized mailbox, and is minted only for one
(`isSignUpAddress`, `shared/sign-up-token-decode.ts`).
Its redemption is the authorize method `sign-up`
(API.md), whose one statement lands the founder's seat
and its member PII, the typed name and the link's
address, and the founder's identity PII, a genesis
latched never-written (`signUpSiblings`,
`api/authentication.ts`).

A write through a view lands at `/invitations/`. The
identity nest is self-only access to that same
document, including the invitee's accept and decline
PUTs, and it is not a second organization view. Its
`invitations/:membership-id/pii` is the person's door to
the seat's member PII, beside the organization's: on a
membership id whose identity half is the path's, every
caller but the path's identity is 403 there, an
organization admin included, by the role policy or the
identity fence (`## Tenancy`), and the organization
fence exempts the door, so a person with no seat reads
and removes their own.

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
place a body is ever transformed. The operator's rule: "Outside of record
instances, documents should served whole -- or not served." A record
instance's values, projected by their read roles (`projectedBody`,
`api/served-response.ts:204-235`), are the exception it names. A work order's
event values are projected by the same roles (`keptEventValues`), an existing
projection the operator has not ruled on. The rule covers a seat's member PII:
every read serves its four keys whole, or answers 404 or 410, and none serves
some of them but the inviter read, which projects the document to its `name`
beside the inviter's id (`nameReader`, `api/invitations-domain.ts`); that is
member PII's one named exception. The roster join's `pii` is whole or absent.
A list is whole responses:
`multipart/mixed` of `application/http; msgtype=response` parts, each the unit
a document GET serves. Nothing parts a response into a body plus picked
headers. The client keeps each response whole, and pages and presenters read
from the unit they were given. The application derives from `response` only,
never from `request`.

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
  whose `events` are two births — the start node and
  the post-start node — or those and a third, the
  creator's claim, which the rule
  (`shared/step-claimants.ts`) must admit — beside the
  flow's join document. A flow that names a record type
  requires the body's `instance`
  (`instance_id`, `record_type_id`): the same
  statement lands that fresh, empty instance, and
  the version is born bound to it. A flow that names
  none takes none; either mismatch is 400.
- **Claim** (`PUT …/claim`): `claim` becomes the
  requester. A lapsed prior claim is recorded first as
  `claim_expired`, authored by its holder. A live claim
  by another member is 409. A caller the rule
  (`shared/step-claimants.ts`) does not admit is 403.
- **Release** (`DELETE …/claim`): `claim` goes and
  `claim_released` is recorded. With no live claim
  nothing lands. A missing If-Match is 428, a
  member who may not release a live claim is 403,
  a stale tag is 412, and that 403 is judged
  before the tag. The member who may release is
  the holder or an organization admin.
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

The workbox inbox is personal and assigned.
`buildInboxItems` takes the current members and the
claimant and splits heads into available-to-me,
claimed-by-me, and archived-by-me. Available holds
an unclaimed work order only where `mayClaim`
(`shared/step-claimants.ts`) admits me: its step
names me, or, for an organization admin, names no
current person. Another member's live claim is
omitted. Another member's archive is omitted.
Reads stay all-see-all: every member reads every
work order.

A work order holds a chat, and so do an idea, a
project, a flow, an objective, and a record instance
(API.md, Chats). A message is its parent's child
document, stateless, stored at the parent's own path
under `chat/` (`chatRoutes`, `api/document-family.ts`).
Every chat route reads the parent first, so a parent
absent here is 404 and a deleted one 410, and neither
takes a message; only a DELETE the gate's DELETE table
answers before any handler skips it, a message never
written (404) or already deleted (204), since that
table reads the message's head alone. A live message's
DELETE reads the parent in the handler. A message
names whoever wrote its current text, the head's
`requester_identity_id`: that one writes over it, and
so does an organization admin, whose edit makes it
theirs. Any other member is 403, ahead of every latch.
A deleted message, a tombstone like any other
document's, never comes back: a send is never-written,
so its latch refuses the tombstone, and the handler,
once the parent is read, refuses a PUT over a
tombstone 410 before the writer and the latch are
judged, an edit whose If-Match names the tombstone
itself included, which no latch would refuse; a DELETE
over a tombstone is the gate's 204. The Workbox is the
one page that shows a chat: the open work order's, in
a section of its own
(`web-app/workbox/work-order-chat.ts`), its text
rendered as Markdown. The other five are served at the
API alone.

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
and its actor; a member PII write names its seat's
organization, its seat's identity, and its actor, as a
membership does; what the two authentication doors land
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
newest head. The Workbox's chat reads on a channel of
its own (`subscribeWorkOrderChatChanges`,
`client/work-orders-chat.ts`), so a message arrives
whatever the work order's form holds: an edit open in
place holds its read, and the delete dialog its paint.
A chat write's answer enters the held read before the
chat is read again, a 201's or a 200's message taken
in and a 204's deleted message taken out, so the paint
at once shows what the server stored and the next
write latches it; a read that answer overtook is
dropped, and the ring that brought the answer reads
again. A write refused with 412, where `reportFault`
tells it, says "this changed since you opened it"; the
ideas save toasts only its own failure, and the member
form's save says in words of its own which half landed
(`web-app/app/human-save-words.ts`). The member form and
the organization save say a 400's or a 429's reason as
the server words it (`refusalSentenceOf`,
`web-app/app/error-helpers.ts`), so a name the rule
refuses and a day's writes spent each read as their own
sentence, the second "Too much was written today, try
again tomorrow."; any other answer reads as before. A
channel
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
  holds the person's name. A sign-up redemption adds
  its pair the same way: its request secrets hold the
  spent sign-up token, which names the address, beside
  the new password, and its request body the person's and
  the organization's names. The token and the password
  rest in no other column —
  `tests/api-shadow-ledger-auth.test.ts`,
  `tests/pg-fence.test.ts`,
  `tests/api-set-password.test.ts` ('no column fa_api
  reads holds the token, and no served answer carries a
  verifier'), `tests/api-sign-up.test.ts` ('no visible
  column and no log line holds the token or the
  password')
- Single mint process — `server/boot.ts`
  (one process, not enforced)
- What is written in a UTC day is budgeted, in memory
  (`api/write-budget.ts`). `servedDbAdapter`
  (`api/db-backed.ts`) wraps the storage backend at
  `executeLedger`, which every write passes, so everything
  a server serves is counted, and the seed and the wipe,
  which take a plain adapter, never are. A statement is
  charged the rows it inserts and the bytes they keep,
  both messages and their secrets, to each of its counts:
  an organization's, `ORGANIZATION_WRITE_BUDGET`, 100,000
  rows or 256 MiB, or `SMALL_WRITE_BUDGET`, 10,000 rows
  or 32 MiB, while it is young, a sign-up having made it
  less than `YOUNG_ORGANIZATION_DAYS`, 30, ago
  (`isYoungOrganization`; the seed's never are), which
  `organizationAccount` reads at its first charge of the
  day and keeps for that day; and the requester's own,
  `SMALL_WRITE_BUDGET`, one for its writes in every
  organization and one for its sign-ins. A person's
  statement that rings an organization is charged to that
  organization and to the person's writes; one that rings
  none, as a sign-in, a refresh, or an exchange does, to
  the person's sign-ins, so spending one does not refuse
  the other. A service is charged to the organization it
  was made in, a removed service too, and to its own
  writes or sign-ins, with no exemption for the roster.
  The system identity, which authors what an anonymous
  door writes, is charged nothing, since a budget there
  would turn that door off for everybody. Every row is
  charged before its insert, and what did not insert is
  given back. A request's first statement alone can be
  refused, and only by a count already spent; a later one
  is charged and lands, so a request never stops halfway.
  The refusal is 429 `too much was written today, try
  again tomorrow` with `Retry-After`, the seconds to
  midnight UTC, logged as `write budget spent` with the
  count's key and what it spent. An organization past its
  own budget still acts on its people: a statement whose
  every row is a membership, a document under
  `/identities/`, or a password ticket is charged and not
  refused by the organization's count, so its
  organization admin can remove the member who spent it,
  and the requester's own count still binds them. What
  happens once is charged and never refused: a ticket
  spent, a formed revocation of the requester's own
  tokens, a delivery record, and a ticket minted alone.
  A reset by mail empties a spent sign-in count, once a
  UTC day for each identity. The counts are two numbers
  each, emptied at midnight UTC, and an organization's
  age and whether an identity is a service are read once
  a day. What the budget leaves open:

  | Residual | What it costs |
  |---|---|
  | a restart | forgets the day's counts, so the bound in a day is each budget times one more than the restarts |
  | a deploy | the old and new instances overlap while Render deploys, each with counts of its own; about 60 s, a figure nothing in this repository measures |
  | forgot password | charged to no one: three asks an hour for an account's address (`FORGOT_MAIL_LIMIT`), each storing up to about 68 KiB of headers and address by the design's measure (`docs/superpowers/specs/stranger-sign-up-design.md`, Residuals), which no test pins |
  | a person's own account | rows under `/identities/` and the roster are bounded by the person's count, not the organization's |
  | the reset by mail | empties a spent sign-in count once a day, so a sign-in count can be spent twice |
  | a session's holder | spends its owner's counts, their writes and their sign-ins, which refuses the owner's writes, or their sign-in, until midnight UTC or a restart |
  | a repeat of a landed write | is 429 once its count is spent, where it would have answered 200 and stored nothing |
  | Resends | pass an organization admin's spent count, up to the mail caps, since the delivery record and the ticket are never refused |

  — `tests/write-budget.test.ts` ('a spent budget
  refuses the next statement before it runs, by rows',
  'Retry-After is the seconds to midnight UTC, and the
  next day admits', 'sign-ins have a count of their
  own', 'a member who spends a young organization\'s
  day can still be removed', 'a thief cannot stop the
  reset by mail')
- Every caller whose address cannot be read is one
  client, `unnamed` (`clientNetworkOf`,
  `server/client-address.ts`): were the edge to stop
  writing `CF-Connecting-IP`, the whole site would share
  one sign-in throttle and one sign-up day, which only
  `/status` and a listener 429's record (`counted-as`)
  show. Refresh and exchange are not throttled; what
  they store is bounded by the write budget's sign-in
  count (above). Forgot
  password (`authentication/password-tickets/`) shares
  the authorize limit per client network, and the mail adds
  three caps an hour, which are forgot password's, the
  invitation's, and the resend's (`FORGOT_MAIL_LIMIT`,
  `INVITATION_MAIL_LIMIT`, `RESEND_MAIL_LIMIT`,
  `api/mail.ts`). An organization's invitation mail,
  Resends included, has a count of 24 hours besides:
  fifty (`ORGANIZATION_MAIL_LIMIT`), or twenty for a
  young organization (`YOUNG_ORGANIZATION_MAIL_LIMIT`),
  one a sign-up made less than `YOUNG_ORGANIZATION_DAYS`,
  30, ago, which its document's first row says, by its
  requester and the server's stamp
  (`isYoungOrganization`,
  `api/derive-organizations.ts`); and all young
  organizations share a hundred
  (`YOUNG_TOTAL_MAIL_LIMIT`), whose spending answers 503
  and logs `young organizations mail cap reached` with no
  address. Plus tags make separate accounts, so without
  the shared count the day's hundred sign-ups
  (`SIGN_UP_TOTAL_MAIL_LIMIT`) could mail twenty strangers
  each, 2,000 in all. Five sign-ups can spend the hundred and
  stop every young organization's invitations for a day;
  established organizations, sign-up, and resets go on
  (TODO.md, "Lower the price of the young organizations'
  shared mail count"). An invitation's counts for one
  address are by the hour: five from one organization and
  three Resends of one invitation, so an organization may
  aim its whole day at one address: eight mails an hour,
  and a young organization's twenty inside three hours.
  Sign-up
  (`authentication/sign-ups/`) shares the authorize
  limit as well, and has two counts of 24 hours: three
  asks for an address (`SIGN_UP_MAIL_LIMIT`), past which
  it is 429, and a hundred for every address together
  (`SIGN_UP_TOTAL_MAIL_LIMIT`), whose spending answers
  503 `sign-up is unavailable, try again later` and logs
  `sign-up mail cap reached` with the request id alone.
  The door asks both at once, so a refusal spends
  neither. Before the API sees an ask, the listener
  reserves it in two counts of 24 hours of its own
  (`signUpLimitsOf`, `server/throttle.ts`): ten for a
  client's `network` (`SIGN_UP_CLIENT_LIMIT`) and thirty
  for its `site` (`SIGN_UP_SITE_LIMIT`), so an IPv6 /48
  spread over its /64s asks thirty at most. Both are
  reserved in one step, so asks in flight together never
  pass a limit, and both are given back unless the
  answer is 202, so a refused ask spends nothing. The
  listener answers the day's refusal as it answers the
  minute's, 429 `too many requests`, so a caller cannot
  tell which limit it met; the request's record names it,
  `limit` `minute` or `day`, and adds `counted-as`
  `unnamed` where the caller's address could not be
  read. Each cap is per process, and a restart
  empties every count. Each counter holds at most `MAIL_COUNTER_MAX_KEYS` keys. A full counter
  asked for a new key drops every expired stamp and, if
  no key emptied, the key admitted least recently, so an
  evicted key counts from none again: a flood of
  about that many fresh keys within the hour can give
  one address its cap in further mails. The counter
  never refuses a new key for being full, so no flood
  turns a door off for other keys; the mail goes to the
  address's holder alone —
  `tests/http-throttle.test.ts` ('forgot password shares
  the authorize limit', 'a request with no header shares
  one count'), `tests/mail.test.ts` ('a full counter
  evicts its stalest key')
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
  exchanged. An organization admin's revocation of the
  password credential of a person seated with them alone
  ends that person's sessions so, in every cookie jar, and a sign-in that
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
  exchange. What the renewals store is bounded: each is
  charged to the person's sign-in count of the write
  budget (above), so storage stops at 10,000 rows or 32
  MiB a UTC day, and the renewal after that is 429 —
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
- A set-password redemption for a person who holds
  identity PII can land its `set` after a revocation it
  did not see. No row latches the ticket's third
  liveness condition, that no password credential of the
  person landed after the ticket: a credential is a
  genesis under a fresh id, and no head stands for the
  person's latest one. A revocation an organization admin
  lands between the redemption's verdict and its
  statement, or a `set` from a second live ticket of the
  same person redeemed at once, is not seen, so the
  redemption's `set` lands after it and by ledger order
  outranks it. The mailbox's holder could ask for a link
  after either and set a password anyway —
  `tests/api-set-password.test.ts` ('a revocation between
  the verdict and the statement does not refuse the
  redemption'). For a person who holds none, a second
  ticket's `set` lands their identity PII too, so the
  first redemption's genesis goes stale and its next
  verdict refuses it as superseded —
  `tests/api-set-password.test.ts` ('an identity PII
  landed between a first password\'s verdict and its
  hold refuses the retry')
- A redemption does not refuse where the identity PII of a
  person who holds one is DELETEd between its verdict and
  its statement: the statement writes identity PII only
  for a person who holds none, as a genesis, and writes
  none for a person who holds one, so it lands and does
  not restore the PII —
  `tests/api-set-password.test.ts` ('a named person\'s
  PII removed between the verdict and the statement is
  not restored')
- The shutdown drain waits for the mail's supervised work
  `MAIL_DRAIN_MS` (4 s, `server/http-server.ts`) at most,
  then logs `supervised work cut short` and goes on. A
  forgot-password send cut short leaves the ticket
  landed and no mail sent, so the person asks again; an
  invitation's leaves no delivery event, which reads as
  not delivered; a sign-up's leaves nothing, and the ask
  stays counted —
  `tests/http-server.test.ts` ('close gives up after
  MAIL_DRAIN_MS')
- Forgot password answers before any read, and its work
  runs after the answer on the one event loop, so work
  that matched an account (a mint, a write, a send)
  finishes later than work that matched none. The answer itself,
  bytes and timing, does not depend on the address.
  Sign-up's door is the same, and its work's steps differ
  by what the address is (TODO.md, "The sign-up door's
  mail work shares the event loop") —
  `tests/api-forgot-password.test.ts` ('the answer is
  formed before any read'),
  `tests/api-sign-up-request.test.ts` ('the answer is
  formed before any read')
- A set-password redemption refused at its first verdict
  pays no password hash, where a failed sign-in pays one
  (`equalizeFailureTiming`). A guessed token is always
  `unknown`, so it always takes that path, and the
  verdict's reads differ by kind. Every refusal is the
  same 401, whole —
  `tests/api-set-password.test.ts` ('every refused ticket
  answers sign-in\'s 401, whole, stores nothing, and
  logs its kind'). A refused sign-up link pays no hash
  either, and takes one of three paths: a token refused
  with no read, a used link after one, or an address with
  an account after the reads of its standing —
  `tests/api-sign-up.test.ts` ('every refused link
  answers sign-in\'s 401, whole, and stores nothing
  (free)', and the same '(unclaimed)')
- Two addresses that look alike, or that differ only in
  how Unicode composes them (NFC and NFD), are two
  addresses, and so two accounts, at sign-up as at
  sign-in: `normalizedEmail` (`shared/mailbox.ts`) trims
  and lowercases and does nothing else. The operator
  ruled that this stays. The trim and the lowercase are
  pinned — `tests/api-sign-up-request.test.ts` ('a case
  and space variant is mailed at the normalized
  address')
- A set-password link's fragment stays in the address bar
  and its history entry until the page's module strips it,
  and boot's session probe, the anonymous refresh at the
  token door, runs first. A fault at that probe, a 5xx or
  no network, stops boot before the module runs, so the
  fragment stays until the page is left. It is never
  sent, since no request carries a fragment (RFC 3986
  §3.5), and never logged. A sign-up link's token
  (`#sign-up=<token>`) waits the same way; the module
  then leaves `#sign-up` alone in its place, so a reload
  or Back reads as a spent sign-up link and shows its
  refusal. A mailed link pasted into a tab that already
  shows this page changes the fragment alone; the page
  then opens that link as if it had loaded with it, the
  token leaving the address bar first, and a fragment
  change that carries no token changes nothing —
  `scopeBootIfCredentialed`,
  `web-app/app/app-boot.ts`; `init` and `withoutToken`,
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
