# AGENTS.md

This file guides coding agents working in this repository.

```bash
./bin/test                 # memory suite
./bin/test validate        # Layer 1, after the squash
./bin/test validate --syntax # per-commit deno check
./bin/test validate browser  # Layer 2
./bin/test postgres        # AT4; own Docker Postgres
./bin/test browser         # AT5; Chrome, in-process memory
./bin/test check|lint|schema|api-docs
./bin/deploy --local PORT --postgres mock-data|bootstrap
./bin/deploy --render TOKEN --commit SHA
./bin/deploy --render TOKEN --commit SHA --postgres mock-data|bootstrap
./bin/deploy --render TOKEN --auto-deploy off|on
./bin/render-host-step TOKEN --commit SHA  # before the first seed
./bin/render-rotate-passwords TOKEN --commit SHA  # rotate both logins
./bin/build            # executable ZIP to ~/Desktop/
./bin/build --no-zip dir/
./bin/worktree-add SLUG # .worktrees/SLUG, branch SLUG
./bin/serve dir/ port  # ZIP hatch; FA_PORT from argv
./bin/develop PORT --postgres mock-data|bootstrap
./bin/postgres-seed --postgres local --mock-data|--bootstrap
./bin/postgres-wipe --postgres local
./bin/measure
```

Production is always https://fusionangle.com
(`/status` there names the live build).
`fusionangle.ai` serves the same site; the `www.`
hosts 301 to their apex. Render's `onrender.com`
subdomain is blocked and 404s on every path — never
treat it as production.

Deno 2.9.9 runs `./bin/test`, `./bin/test validate`,
`./bin/build`, `./bin/test browser`, `./bin/measure`,
`./bin/develop`, and both generators, each
invoking the `deno` CLI directly.
`postgres-lib`'s eleven inline programs pipe
into `deno run --frozen` on stdin, and every
`./bin/deploy --render` runs some of them through the
lib. `./bin/deploy`'s own one, `status_sha_of`, pipes
the same way when a `--commit` probe reads the build
`/status` names. `./bin/deploy --local` runs
`./bin/test validate`, `./bin/test postgres`, and
`./bin/test browser`, then composes the walk origin.
`./bin/serve` execs the `deno compile` binary,
which embeds the runtime, and never calls `deno`
itself.

Deno is the only server-side runtime this repository uses;
the browser is the other, and runs the pages. No script
invokes `node` or `npm` (pinned by
`tests/operator-scripts-exec-deno.test.ts`); there is no
`package.json` and no
`node_modules`, and `deno.json` sets `nodeModulesDir:
none`. `deno.json` and `deno.lock` are the whole dependency
surface, and Deno resolves the `node:` and `npm:`
specifiers in them itself. A `node:` specifier is
therefore not a `node` process: `npm:postgres@4.1.1`
needs no npm CLI, and a `node:path` import resolves with
no `node` binary on `PATH` at all.
The browser's four `npm:` pins, `micromark@4.0.3` and its
three GFM extensions, are in them too; the adapter,
`web-app/app/markdown.ts`, is the one file that may import
them.

**Commit before building, and before testing.** Every
form of `./bin/test`, `bin/test-postgres`,
`bin/test-browser`, `./bin/build`, `./bin/deploy`,
`./bin/render-host-step`, and `./bin/render-rotate-passwords`
refuse a working directory that
is not clean, before any work, with one message from
`bin/clean-tree-lib`: commit, then run; amend the commit
to fix what a run finds. `./bin/test`, `./bin/build`,
`./bin/deploy`, `./bin/render-host-step`, and
`./bin/render-rotate-passwords` take
arguments, and answer `--help` and a usage error on any
tree; the two door scripts take no arguments and read
none.
One test file run under `deno test` asks nothing of the
tree. That is the edit loop:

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

Those are the flags `run_memory` builds in `bin/test`, as
`DENO_TEST`, with `--allow-run` left open where the
suite names each program in `ALLOW_RUN`: a program a
test spawns goes on that list. A file under `tests/tz/`
takes `TZ=Pacific/Honolulu`.
Each commit on a development branch runs
`./bin/test validate --syntax`. Squash that branch to one
commit per feature and run `./bin/test validate` before the
operator's merge. Run `./bin/test validate browser` before a
build, a deploy, or a walk.

**Run the pinned Deno, and no other.** Every script
under `bin/` that runs `deno`, itself or through a
library it sources, refuses a `deno` that is not the
version the `Dockerfile`'s `FROM denoland/deno:` lines
name, with one message from `bin/deno-version-lib`:
both versions, and the `deno upgrade` that installs the
pinned one. A `Dockerfile` whose lines name no one
version is refused, and so is a `deno` that is missing,
fails, or names no version: none is read as fine. Each
script asks once its arguments are read, directly after
`require_clean_tree` where it calls that, and before its
first `deno`, its first ask of the result cache, and
anything else, so `--help` and a usage error answer with
any `deno`. `./bin/measure` and the two generators hand
their arguments to `deno` itself, so they ask first;
`./bin/postgres-seed` and `./bin/postgres-wipe` ask on
their Render branch, since the local one runs `deno` in
the image alone; `./bin/build` asks in an image build
too, where the `deno` is the image's own. `./bin/serve`
and `./bin/worktree-add` run no `deno` and ask nothing
(`tests/executable-scripts.test.ts`). The door holds
the scripts and nothing else: a `deno` typed by hand,
the edit loop's bare `deno test` among them, runs
whatever is first on `PATH`. The compiled binary carries
the runtime of the `deno` that built it, which the
build's door holds.

`./bin/serve` needs `FA_POSTGRES_API_URL`, naming an
`fa_api` login, and `FA_JWT_HMAC_SIGNING_KEY` already
set; `./bin/serve dir/ port` sets `FA_PORT` from `port`
and exports `FA_GIT_SHA` from the build's `FA_GIT_SHA`
record, which `./bin/build` writes beside the binary.
The operator never types it.
`./bin/deploy --local`,
`./bin/test postgres`, and a local `./bin/measure` sweep
mint those for their children through `bin/compose-lib`
and take their compose stack down on exit. Compose
mints three logins: `fa_root`, the image's superuser,
which runs the host's first-login SQL;
`fa_owner_compose`, an `fa_owner` member, for seed and
wipe; and `fa_api_compose`, an `fa_api` member, which
`compose_api_login` creates after the seed. Each script
runs up → [wipe] → seed → api login → serve. The measure
and `./bin/test postgres` name a compose project of their
own, so neither touches an operator's stack. Each needs
127.0.0.1:5432 free. `./bin/serve` needs the three
notification limits already set as well,
`FA_NOTIFICATION_STREAMS_PER_IDENTITY`,
`FA_NOTIFICATION_STREAMS_PER_PROCESS`, and
`FA_NOTIFICATION_HEARTBEAT_SECONDS`; none has a default,
and `compose.yaml` sets each for its `server`. It needs
`FA_CLIENT_ADDRESS` already set too, where a caller's
address is read: `socket` on a port clients reach
directly, and `header:cf-connecting-ip` only behind
Cloudflare. It has no default; `compose.yaml` sets it to
`socket` for its `server`, and so does `./bin/develop`.

`./bin/develop PORT --postgres mock-data|bootstrap`
is the edit session. It `deno run`s the server
against a `bundle_client` directory. Press
Return to redeploy. Return first regenerates the API
documentation and logs whether files changed; a
failed generation prints its error and does not
block the redeploy. Return then recomposes the site
and restarts the server. The request log is a
file beside the site; its path prints at
startup. So does the outbox's, as `Outbox:`, below
the sign-ins; `./bin/deploy --local` prints it too,
once the server is up. The process creates a fresh
Postgres (`fa-develop`), seeds it, and prints the
seeded sign-ins once the site is up. On exit —
including Ctrl-C and SIGTERM — it runs
`docker compose -p fa-develop down`.
Creating the database needs 127.0.0.1:5432
free. Do not start a second server while that
port and 5432 are held, and do not compose-down
by hand. The agent always reveals those seeded
sign-ins. A development server is unusable
without them. Never write a BEL on redeploy.

Whenever the operator asks an agent to start a
development server, start this one and keep
the rule below for the life of that process.
The agent owns the browser. Keep the server's
stdin open: a newline on it is Return. A fifo
at `/tmp/fa-develop-stdin`, held open by a
long-lived writer, is the usual way; record
that writer in
`/tmp/fa-develop-holder.pid`. After every
commit made while the server is up, send
Return, then reload each changed page in
browser-use (its MCP tools, or the CLI).
Disable the HTTP cache on that navigation.
HTML is `no-store`, and the hashed assets
take a new name, so a cached document keeps
the previous page. The page is
`/<dir>/index.html` when the commit touches
`web-app/<dir>/` or `pages-<dir>.css`. A
presenter or stylesheet with no page name
reloads the page that imports it. Several
pages means several reloads. A commit that
changes seeded rows needs a new process,
because Return keeps the database. SIGTERM
the server so its EXIT trap downs compose,
wait until 8080 and 5432 are free, then start
it again. A restart drops the session cookie.
Reveal the new sign-ins, then sign in again.
A public page's anonymous token
POST 401 is the signed-out session probe.

When running under the Claude Code sandbox:

```bash
./bin/deploy --local 8080 --postgres mock-data
# open http://localhost:8080/landing/index.html
```

There is no temp bundle — compose down is the trap.
`localhost` is reachable from the sandbox, so the
Chrome MCP tools can drive the page normally.

The sandbox cannot write `~/Library/Caches/deno`
either, so `export DENO_DIR="$TMPDIR/deno-dir"` before
any `deno` command and before `./bin/test` or `./bin/deploy`.
It cannot write `/tmp` itself, so `export
FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"`
too: without it every cached step says `cannot use` and
runs for real.
All are agent-environment accommodations, never baked
into a repo script: the operator's machine writes the
defaults.
Inside the sandbox `/bin/bash` also writes each
here-document's temp file, `sh-thd-<number>`, into the
current directory, the root of the tree, and removes it
at once; outside it they go to the system temp
directory. A script run in a worktree while another
runs there, or while a test file that spawns one does,
can therefore be refused, with `?? sh-thd-…` listed.
Run one at a time.

## Gates

`./bin/test validate` composes `deno check --frozen api client shared
server tests web-app`, then `./bin/test` — `Deno.test`
suites written against `@std/assert`, run as `deno
test --frozen --parallel --no-check
--sanitize-ops --sanitize-resources` with four
preloads, on four workers unless `DENO_JOBS` already
names a positive count (any other value is refused, and
the count reaches those two passes alone), in two TZ
passes: `TZ=UTC` on
`tests/*.test.ts`, then `TZ=Pacific/Honolulu` on
`tests/tz/*.test.ts` — then 78-character lint of code
and scripts (not `.md`), the `org` identifier ban
under `api/`, `client/`, `web-app/`, `tests/`, and `shared/`,
then `generate-schema-svg --check` and
`generate-api-documentation --check`, both `deno run`.
Clean tree for every form of `./bin/test`, its two door
scripts, `./bin/build`, `./bin/deploy`,
`./bin/render-host-step`, and `./bin/render-rotate-passwords`:
each calls
`require_clean_tree` once its arguments are read, and
it lists what `git status --porcelain
--untracked-files=normal` listed, so no git setting
hides an untracked file. A git
that cannot answer is refused too. `./bin/build` asks
only where there is a repository, since an image build
may hold none. `./bin/measure` asks in its own program.
Each of them but `./bin/measure` calls
`require_pinned_deno` from `bin/deno-version-lib`
directly after, so a dirty tree is refused before a
`deno` that is not the `Dockerfile`'s version;
`./bin/render-host-step` and
`./bin/render-rotate-passwords` refuse a missing `deno`
before either.

The two passes share a temp directory of the run's own:
`run_memory` makes `fusion-memory.XXXXXX` in the
`TMPDIR` it was given, hands it to both as `TMPDIR`, and
removes it as the step ends, green or red, so nothing a
test, or a script a test spawns, leaves in its temp
directory outlives the run (`tests/test-cli.test.ts`).
One file run alone under `deno test` has no such
directory, so a test file removes what it makes itself:
`tests/fixtures/scratch-directory.ts` is the way.

The image build context drops no tracked file. A build
from the main checkout carries `.git` into the image,
where a tracked file `.dockerignore` had dropped reads as
deleted and `./bin/build` refuses the image as dirty. So
`.dockerignore` drops `.claude/*` and keeps the tracked
`.claude/settings.json`, and `tests/clean-tree-cli.test.ts`
fails when it drops any path git tracks.

A step that passed on a clean tree does not run
again for that SHA. The memory suite, lint, the API
documentation check, the Postgres suite, and the browser
suite each keep
their stdout and stderr in the SHA result cache, under
`/tmp/fusion-angle-sha-result-cache`
(`FA_SHA_RESULT_CACHE_ROOT` moves it), named by HEAD's SHA,
the step, `deno --version`, and `NO_COLOR`; the browser
suite's name also carries what `Chrome --version` says,
or `FA_CHROME_DEBUG_URL`. No name carries a worker count,
which sets how many files run at once and never the
result. A repeat
replays both streams between two lines on stderr,
`sha-result-cache: replaying <step>, which passed at
<time> on <sha>` and `sha-result-cache: replayed <step>;
nothing ran`. Red never replays. A tree that turns dirty
under a run neither reads nor writes the cache, and
neither does `./bin/test` with `FA_POSTGRES_ROOT_URL`,
`FA_POSTGRES_OWNER_URL`, or `FA_POSTGRES_API_URL` set. A replay
runs nothing, so it
reads no `DENO_JOBS` and refuses none. `check` and
`schema` repeat in
under a second and always run, so `./bin/test validate` on a
validated SHA runs only those two. `./bin/build`'s ZIP
form takes part too, and its replay first proves that
the ZIP at its path still holds the bytes that build
left; `--no-zip` builds every time. To run for real,
`rm -rf` the root or one `<sha>` directory in it.
`bin/sha-result-cache-lib` is the whole of it. Each
script that does a step's work asks at its own door:
`bin/test` for the three steps it runs itself, and
`bin/test-postgres`, `bin/test-browser`, and `bin/build`
for theirs.

Every step is timed where it really runs, by `timed
LABEL COMMAND` from `bin/duration-lib`: `check`,
`memory`, `lint`, `schema`, and `api-docs` in `bin/test`;
the Postgres and browser suites in `bin/test-postgres`
and `bin/test-browser`, as `./bin/test postgres` and
`./bin/test browser`; and the build in `bin/build`. Where a
step is asked of the SHA result cache the timer is
inside the ask, `replay_or_run WAY -- timed LABEL
COMMAND`, so a replay is not a run: it appends no sample
and prints no line. `check`, `schema`, and the `--no-zip`
build are never asked, and are timed as they stand.
Each run appends one sample to `tool-durations.jsonl`
under the git common dir (`FA_TOOL_DURATIONS_PATH` moves
it; `/dev/null` there means no ledger: the step runs
untimed and nothing is said), and a green run prints one
`duration:` line on the script's own stderr, which is no
part of what the cache keeps. A run is slow at three
times the median of its recent runs and thirty seconds
more. The median is of that step's green runs in this
worktree over the last fourteen days, three at least,
each taken with the one-minute load under one per core
as it began and one and a half as it ended. A second
slow run in a row prints `DURATION REGRESSION:`. It
gates nothing: no exit status changes, and a run on a
loaded machine is recorded but never compared.
`tests/executable-scripts.test.ts` fails when a tracked
executable or symbolic link sits anywhere but directly
under `bin/`, and when one there neither calls `timed`
nor is named in the test with its reason.
`tests/tool-duration-cli.test.ts` fails when
`./bin/test` runs a step outside a timed call, and when it
`exec`s a script that does not time its own work.

A test that spawns `./bin/test`, `bin/test-postgres`,
`bin/test-browser`, `bin/build`, `./bin/deploy`,
`./bin/measure`, or `./bin/develop` hands it a cache
root and a ledger of its own, `FA_SHA_RESULT_CACHE_ROOT`
and `FA_TOOL_DURATIONS_PATH` both, in the env of each
spawn. Each is a path the test made, or `/dev/null`,
which means none. In this checkout the root is
`/dev/null`, where a usable root would record a
stand-in's pass under a real SHA and replay it to the
next test. A ledger is a
file of the test's own where the test is about the timer
and `/dev/null` where it is not: the timer then runs the
step, runs no program of its own, and says nothing,
where a real ledger would take a stand-in's instant
pass for the step's recent duration.
`tests/sha-result-cache-isolation.test.ts` pins both.

No test asks whether this checkout is clean. The first
five of those scripts refuse a dirty tree, so a test
runs one past its arguments only in a repository of its
own: `tests/fixtures/script-replica.ts` copies the files
the test names from the working tree, so an edit is
tested before it is committed, and commits them there.
In this checkout a test reaches `--help` and a usage
error and nothing else, and hands the script
`GIT_DIR=/dev/null`, which is no repository: a case that
got past the arguments would be refused on any tree.
`./bin/deploy`, `./bin/render-host-step`, and
`./bin/render-rotate-passwords` alone run
here past their arguments, and only under
`tests/fixtures/fail-closed-tools.ts`, whose
`git` is a stub: the clean-tree door is answered by the
test's own table, never by this checkout's tree.
`tests/sha-result-cache-isolation.test.ts` pins that as
well.

Run for real, `./bin/test` takes about 102 s on its four
workers with the sanitizers on, `./bin/test validate` about
108 s, `./bin/test browser` about 133 s, and `./bin/test postgres`
about 22 s: one run each on a quiet 16-core machine,
measured 2026-12-06 and 2026-12-07 (the timer's ledger,
`tool-durations.jsonl`). A repeat on the same clean SHA
replays in under half a second. `--no-check`
costs nothing: `deno check` has already covered
`tests/`. `./bin/test postgres` carries the same two
sanitizer flags; `./bin/test browser` carries
`--sanitize-resources` only, because `useBrowser()`
opens one CDP WebSocket per file in
`Deno.test.beforeAll`, whose pending receive always
crosses a test boundary — the reason lives in that
script's own comment block.

`./bin/test browser` needs Chrome (`FA_CHROME` or
`FA_CHROME_DEBUG_URL`); it bundles with `deno bundle`
into `$TMPDIR` and runs
`tests/browser/*.test.ts` under `deno test --parallel`,
four files at a time (an exported `DENO_JOBS` wins) and
one Chrome per file. Under `FA_CHROME_DEBUG_URL` every file
attaches to the one Chrome, so the files run one at a
time. Either way it lands the mock seed once, before any
file starts, into a read-only file in the run's
directory; each file rebuilds its backend from those
rows, and each origin takes a copy. A file run alone under
`deno test` seeds its own. All of that is the step's own
work, so a replay bundles nothing, lands no seed, and
launches no browser; it still asks `Chrome --version`
at the door, for the entry's name. It is not part of
`./bin/test validate`; `./bin/deploy --local` runs it after
`./bin/test postgres`.

Three layers verify this product. Layer 1 is
`./bin/test validate`, run after the branch is squashed to
one commit per feature and before the operator's merge.
Each commit before that squash runs
`./bin/test validate --syntax`, which is `deno check
--frozen` and records nothing in the SHA result cache.
Layer 2 is
`./bin/test validate browser` — Layer 1 then `./bin/test browser`
— the operator's gate before `./bin/build`, a deploy, or
a walk. Layer 3 is the serial walk
(`./bin/deploy --local 8080 --postgres mock-data`, then
explorers through TEST-PLAN.md until every case has
a scored line); it is exploration and
gates nothing. The master relays a successor
explorer from the checkpoint when one returns
incomplete. Skip is not BLOCKED. Named driver
limits get one attempt, not an overnight grind.
A browser observation changes product
only through a red test at Layer 1 or Layer 2: a
product commit may cite a TEST-PLAN mitigation stub
only when its `Reproduced by` names a red test.

`./bin/measure` is not part of `./bin/test validate`; it
needs Chrome. Full ceremony: `--record` + `--write-budgets`
+ `--runs 25` + `--visualize`. `--check` gates
median readyMs against `measurements/budgets.json`.
`--base-url` hits a running origin (needs `--password`).
See `./bin/measure --help` for flags.

## Asking

Ask the operator every question through the question
dialog (`AskUserQuestion` in Claude Code), background
sessions included: design choices, approvals, and
go-aheads alike. Never leave a question only in message
text or in a `needs input:` line.

## Commit

Commit completed, tested work. Do not ask.

Going-forward discipline (the Office of the Commit is the full
doctrine):

- One concern per commit — tiny, semantically contiguous.
- Subject: a single line ≈50 chars, present-tense imperative,
  no prose body beyond the mandated `Co-Authored-By` trailer.
- Never move/rename and change content in the same commit.
- The operator initiates every merge to master. When
  asked, land the unit as one merge commit (`--no-ff`)
  whose message describes the whole unit; the branch's
  own commits stay linear on top of master. Absent that
  ask, a finished unit rests as a squashed, Layer-1-green
  branch, and the agent reports its name.

## Worktrees

Every spec rides its own worktree — spec, plan, and each
execution commit — created once the slug is known and
before the first file. The slug names branch, directory,
plan (`<slug>.md`), and spec (`<slug>-design.md`).

```bash
./bin/worktree-add <slug>  # .worktrees/<slug>, branch <slug>
cd .worktrees/<slug>
git rebase master          # onto current master
./bin/test validate --syntax # gate for each commit
# squash to one commit per feature, local only, then:
./bin/test validate        # Layer 1
```

When the operator asks to merge:

```bash
cd -                       # the main checkout
git merge --no-ff <slug>   # write the merge message
git worktree remove .worktrees/<slug> && git branch -d <slug>
```

`.worktrees/` is gitignored. Red on the branch is fine;
red on landing is not. If master moved, rebase again so
the merge is conflict-free. The merge message's subject
names the unit in the imperative; its body says why and
what changed. `-d` refuses stranded work. Never `-D`,
never force-push: rebase rewrites hashes, so branches
stay local. One worker per worktree; master owns 8080.

## Subagents

Subagents inherit no scripture and read no AGENTS.md by
default. Every subagent prompt MUST begin with the literal
phrase `Go to Medium Church!` — this invokes the
`church-of-code` skill in the subagent's session and directs
it to read the Medium scroll
(`CHURCH-OF-CODE-medium-context.md`), not the Full one. The
Medium scroll keeps every doctrine and trims only
elaboration; at fan-out the token economy compounds. A
subagent unproselytized is a heathen given a hammer.

**The scroll policy is codebase-wide.** The master session
reads the Full scroll (`Go to Church!`); every dispatched
subagent reads the Medium scroll (`Go to Medium Church!`).
This governs all work in this repo — the master conducts and
keeps the complete voice, the subagents fan out and pay the
Medium price. Even the doctrine audit ([AUDIT-PLAN.md](AUDIT-PLAN.md))
follows this: its orchestrator conducts as master and goes
Full, while its explorer, auditors, and refuters fan out as
subagents and go Medium.

The scripture is universal; the codebase is local. After
the proselytization, the dispatching agent MUST also push
down the codebase-specific patterns the scripture itself
cannot know:

- **Voice rules.** 78-char max line in files
  `./bin/test lint` still lints, 4-space indent, no
  inline styles (use CSS custom properties + classes per
  DESIGN-SYSTEM.md), present-tense imperative
  commit messages, Co-Authored-By trailer.
  `grant` is a verb; the noun stays only for RFC 6749
  `grant_type` / `invalid_grant`, RFC 7591 `grant_types`,
  Postgres `GRANT`, and the OAuth adapter's internals.
  Prose names a person "organization admin" or
  "operator" (ARCHITECTURE.md `## Tenancy`), never bare
  "admin"; the role string `admin` and the membership
  type `'admin'` stay.
- **Commandments touched by the task.** Name them.
- **Abominations the task specifically risks.** Name them.
- **Existing codebase patterns to match.** RequestContext
  as the first argument to client verbs, a client verb
  returns an `HttpMessage`, an array of them, or a value
  that keeps one (the aggregates TODO.md's three-shapes
  bullet names excepted), a write from a held message
  takes the message it latches, SafeHtml from
  presenters, snake_case storage / camelCase domain,
  HTTP-verb adapter naming (`getNoun`/`putNoun`/`deleteNoun`/
  `postNounOperation`), validators at the gate not
  downstream, no untyped `any` from external boundaries.

Proselytize first, then brief — the scripture loads via the
skill, the patterns load via the prompt.

Subagents work in the dispatching agent's worktree and never
create their own — never pass the Agent tool `isolation`.
Subagents never run `./bin/deploy --render`. Merging is the
operator's to initiate, and the master session's to run
when asked.

## Where things live

- `api/` — REST, derives, validators, auth/tenancy
- `client/` — the API client: transport, request
  context, session, bell, verbs; imports only itself and
  `shared/`; entry `client/index.ts`
- `docs/` — superpowers specs and plans
- `measurements/` — budgets, history, measure-viz
- `server/` — boot, HTTP adapter, seed/wipe, throttle
- `shared/` — wire schema + utilities; never imports `api/`
- `tests/` — `Deno.test` (memory; `tests/tz/` TZ pass);
  `tests/fixtures/` holds the shared per-test seams:
  `console-capture.ts` (swap a `console` method for a
  recording stub for one body), `local-storage.ts`
  (swap `globalThis.localStorage` for one body via
  `defineProperty`, sync or async, restoring the
  previous value in a `finally`),
  `performance-now.ts` (swap `performance.now` for a
  stub the test advances, for one body, deleting the
  own property in a `finally`), and
  `fetch-discarding-body.ts` (a `fetch` that cancels
  the response body so the resource sanitizer does not
  see it as a leak, for tests that assert only status
  and headers), `open-pool.ts` (open a postgres
  pool to `POOL_MAX` connections in `beforeAll`, so
  no connection timer starts inside a test),
  `recording-fetch.ts` (a `fetch` that
  records each request's method, path, preconditions,
  and body, for pins that count requests),
  `recording-backend.ts` (a storage backend over a
  memory backend that keeps each ledger statement's
  binds and answers in call order, and `rungOf`, the
  payloads its inserted rows rang, for pins on what an
  operation rings),
  `call-log-backend.ts` (a memory backend that logs each
  read scope and transaction it opens, every call on
  each, and each statement, in call order, for pins on
  the order a write reads and holds, and on what a
  refused request reads),
  `notification-stream.ts` (what a test of the
  notification stream shares: `TEST_NOTIFICATION_LIMITS`,
  caps small enough to reach; `streamToken`, a bearer
  minted now for one access lifetime, so its `exp` is
  the bound a stream ends at; `nextFrame`, one frame of a
  stream through its blank line; `readerPastOpen`, a
  stream's reader with its open frame read inside a
  deadline; and `withinDeadline`, what a wait settles
  to, or a failure naming it once its deadline passes,
  its timer cleared either way; it imports the test
  signing key itself, since `./bin/test postgres`
  preloads none),
  `response-message.ts` (a JSON `HttpMessage` for a
  test standing in for a transport or a verb),
  `cross-tab-refresh.ts` (run one body with the refresh
  lock and peer channel detached, so it never waits on
  another file's refresh), `refresh-peer-worker.ts`
  (the worker that plays a peer test file holding the
  refresh lock), `record-attributes.ts` (seed a
  member-readable record type per attribute id, so
  recorded event values name real attributes),
  `work-order-events.ts` (a work order's history as the
  product reads it), `work-order-histories.json` (a
  captured snapshot of the seeded histories, which the
  oracle test compares the seed against),
  `flow-graph-golden-locked.svg` and
  `flow-graph-golden-unlocked.svg` (the designer's SVG
  for one flow, locked and unlocked, re-pinned only
  where a design changes the drawing, which the golden
  test compares the renderer against byte for byte),
  `css-declaration.ts` (read one declaration from a
  stylesheet, for tests that pin a CSS rule),
  `create-archive-graph.ts` (the least graph the flow
  gate accepts, one Create node and one Archive node,
  and the delta a flow is born with),
  `api-documentation-pane.ts` (the API documentation's
  message pane at the side-by-side width, which the
  pane-height test derives from and the browser
  checks), `script-replica.ts` (a repository of a
  test's own that holds the scripts as the working tree
  has them, committed, for the scripts that refuse a
  dirty tree, and `PINNED_DENO_ANSWER`, the lines that
  let a stand-in `deno` past the version door),
  `pinned-deno.ts` (what a test of the version door
  shares, in a module that runs no program, so a file
  that names a script reaching Render may import it:
  `PINNED_DENO`, the version the `Dockerfile` pins,
  `OTHER_DENO`, one that is not, `denoVersionLines`,
  what `deno --version` prints for a version, and
  `anotherDenoRefusal`, the door's words for a `deno` of
  another version),
  `scratch-directory.ts` (directories
  of a test file's own, under one made before its first
  test and removed after its last),
  `paused-before-transactions.ts` (an adapter whose each
  transaction first runs the next of a test's writes, for
  pins on what lands between a write's reads and its
  transaction), `inside-hold.ts` (an adapter whose first
  statement on a transaction's view first runs a test's
  write on that view, for pins on what lands between a
  hold's read again and its statement), `owner-pairs.ts`
  (the owner's view of the ledger, every column of
  every stored pair, for a test that pins a field
  `fa_api` cannot read), `postgres-logins.ts` (the
  three compose logins' URLs as `./bin/test postgres`
  mints them, and a test file's own fenced schema, made
  by `fa_owner`), `running-commit.ts` (the build a test
  names, `TEST_GIT_SHA` and `TEST_COMMIT`, passed
  explicitly wherever a process needs `FA_GIT_SHA` or a
  listener a running commit), `toolchain-env.ts`
  (`PATH`, `HOME`, and `DENO_DIR`, the whole env a
  `clearEnv` child inherits, so an absence it meets is
  the test's), `fail-closed-tools.ts` (run a script that
  can reach Render for one body, with no ambient
  variable but `PATH` and `DENO_DIR`, a temp `HOME`
  and `TMPDIR`, `/dev/null` for the result cache's
  root, the timer's ledger, and `GIT_DIR`, and
  recording `render`, `git`,
  `curl`, `docker`, and `sleep` stubs first on `PATH`
  that answer only the longest argv prefix a test's
  table names, an answer's `then` replies going to its
  later calls in order, and otherwise exit 97;
  `withFailClosedTools`
  hands a body `answer` for that table, `run` for
  the script and its argv, `runWith` for the same
  with named `FA_` variables, `calls()` and `argvs()`
  for each recorded call, and `keyHolders()` for the
  tools, a `deno` that records and then runs the real
  one among them, that saw `RENDER_API_KEY` or
  `RENDER_TOKEN` set, never its value; the only way
  a test may spawn `./bin/deploy`, a gun,
  `./bin/render-host-step`, `./bin/render-rotate-passwords`,
  or `render`, itself or
  through a fixture that spawns, but one:
  `tests/clean-tree-cli.test.ts` runs a replica's copy
  of `./bin/deploy` through `script-replica.ts`, beside
  stand-ins for `render`, `curl`, `docker`, `deno`, and
  `chrome` that answer non-zero, in an env with no
  `HOME` and no Render token, which its own test pins
  and `tests/fail-closed-spawn.test.ts` names),
  `head-sha.ts` (the sha this checkout's
  HEAD names, for a pin on what a launcher reads from
  git), `mail-handler.ts` (the API over a memory
  sender and the `Mail` built on it, with its test
  origin, for a test that reaches a mail door; await
  `mail.supervisor.settled()` before reading the sender
  or the ledger), `display-names.ts` (the names every
  name door's test reads, written with escapes so a
  reader sees what each holds: `NAMES_ACCEPTED`, which
  the one rule keeps, and `NAMES_REFUSED`, which it
  refuses), `replay-pins-key-probe.ts` (a program that
  installs the API documentation's replay pins under an
  operator's signing key and prints `replaced` when they
  set a throwaway key of 64 hex characters in its place,
  `kept` otherwise, and never a key, for the pin that the
  generator sets its own), `raw-request.ts` (one HTTP/1.1
  request written by hand on a socket, for a pin of what
  `fetch` will not send as given: a method in any case or
  form, a request target in authority form, or bytes
  without `fetch`'s own Accept-Encoding and
  decompression; its read bounded by a deadline),
  `rejection-report.ts` (what a test that listens for
  `unhandledrejection` shares: `timerDueAtFirstPoll`, a
  timer of 0 ms outwaited before the event loop first
  polls, so that poll runs it ahead of the report of a
  rejection none handled, the order a loaded worker
  gives at random; and `REJECTION_REPORT_WAIT_MS`, the
  bound such a test waits for that report, since a wait
  that ends with a timer can miss it), and
  `whole-answer.ts` (an answer as a
  caller receives it, its status, every header in order,
  and its body, a collection's parts each such an answer,
  with the values that name one transmission or one pair,
  a collection's boundary, and each value a test names
  replaced, for a pin that two answers say the same);
  `client-init.ts` (the test composition
  root) and `in-page-facade.ts` (the in-process
  transport)
- `web-app/` — pages, presenters, browser adapters, app
  logic, CSS

Run `ls`.

## Invariants that bite

### Tenancy and the named covenant

Org rides the VERIFIED token claim, never the path.
De-membership, demotion, and revocation bite at next
mint, refresh, or exchange, or access TTL (≤ 15 min).
So does a password credential replaced or revoked: a
session names the one it was born from.
A session ends 12 hours after sign-in, however it is
used, and a refresh token signed for longer is refused
at its next refresh, so a 30-day one minted before that
rule shipped asks its holder to sign in again.
See [ARCHITECTURE.md](ARCHITECTURE.md) `## Tenancy`.

### Foreign ids 404; foreign paths 403

The same id at two organizations is two documents.
Under the caller's own path another organization's
document does not exist. Where a PUT may create, a
foreign-id PUT is the caller's own genesis (201, under
the route's create precondition); where only a POST
creates (a work order), a conditional PUT on a foreign
id is 404. A foreign-id DELETE, claim, release, bind,
or transition is 404 (RFC 9110 §15.5.4 lets a server
hide existence, so no cross-tenant oracle). A foreign
PATH is 403 at the organization path fence in
`api/api.ts`, and so is a membership name whose
organization half is not the path's. Global-plane
reads disclose an owner: a
GET on a real organization the caller is no member of
is 403 (an absent one 404), and so is a GET of a
foreign identity's PII or credentials. Another person's
identity PII, `identities/:id/pii`, and their door to
their member PII,
`identities/:id/invitations/:membership-id/pii`, are 403
to every caller but their person, a co-member and an
organization admin alike, before anything of the person
is read; a membership id whose identity half is not the
path's is 404 at the second to every caller, the person
included, unless the role policy refuses the verb first.
The fence is the gate.

### HTTP only

Page URLs use relative paths (`/ideas/` or
`/ideas/index.html`). The API is `/api/…`. One origin
(`Deno.serve` inside the compiled binary). Testing is HTTP-only.

### Follow the RFCs

Where an RFC speaks, the product follows it, RFC 9110
first. A conditional that fails answers what the RFC says
even when another status reads friendlier: an `If-Match`
that names no current representation answers 412, even
for an id never written (RFC 9110 §13.1.1) where a PUT can
create it; where no PUT creates — a work order, an
organization's document, or a membership — a
conditional PUT on an absent one answers 404, its
preconditions ignored (§13.2.1), and a PUT with neither
precondition answers 428 (RFC 6585 §3); and a deleted
document — a DELETE head, or a state-`deleted` head in a
lifecycle family — answers 410 Gone (RFC 9110 §15.5.11) on a read,
after the fence; a retired instance also refuses its
writes with 410; and a method the API cannot read as
sent, DELETE, GET, HEAD, OPTIONS, POST, or PUT not in
upper case, or CONNECT, TRACE, or TRACK in any case,
answers 501 from the listener before anything else
(RFC 9110 §9.1, §15.6.2).

### node:crypto scrypt

`server/scrypt-hash.ts` is the one product-process `node:` import
(`node:crypto` scrypt). A Deno or `@std` scrypt landing retires
the import, not the algorithm: credentials written since the
scrypt cutover read `$scrypt$ln=17,r=8,p=1$…`, so scrypt
verification must outlive the swap. Older `$pbkdf2-sha256$`
secrets still exist and rehash on login
(`api/authentication.ts:2056`). `shared/password-hash.ts`
dispatches on the PHC algo-id, so a second algorithm can take
new passwords without touching the old ones.

Anchor the specifier on its quote, and match `process` as a
word — `process\.` cannot see `process?.`:

```bash
grep -rnE "['\"]node:|\bprocess\b" web-app/app/*.ts \
    server/ api/ shared/
```

Twenty-two lines. One is the `node:crypto` import above. Two
are `api/access-token.ts:31` and `:35`, where the Node-compat
`process` global is typed and then read through optional
chaining (`runtime.process?.env?.[…]`) — a real reader that
the narrower `process\.` pattern silently clears, leaving a
one-line false all-clear. The remaining nineteen are the
English word: sixteen in comments and three in strings, the
page keyword string `'flow, process,'` at
`web-app/app/page-registry.ts:148` and two refusals that name
the process, at `api/notification-hub.ts:73` and
`web-app/app/api-documentation-answers.ts:1271`.

Dropping the quote anchor adds nine more non-specifier hits:
`node:`, a domain property name, in `flow-graph.ts`
(×4), `flow-operations.ts` (×3), and `shared/types.ts`, plus
the comment naming `node:crypto` at
`server/scrypt-hash.ts:2`. The identifier is right and the
pattern is wrong. `tests/` is outside the sweep on purpose:
its files still import `node:test`.

### Operator seed and wipe

The `fusion-angle` executable has three verbs: `serve`,
`seed`, and `wipe`; there is no `migrate`. `seed` and
`wipe` read `FA_POSTGRES_OWNER_URL` naming an `fa_owner`
member, and each runs as `fa_owner` (`SET LOCAL ROLE
fa_owner`) in one transaction. Seed runs in-process on
an empty database and refuses a non-empty one. It
creates `fa_api` when absent, takes the database and
the schema from PUBLIC — refusing and rolling back if
PUBLIC still holds one of those rights — applies the
DDL and the fence, and lands the root and the pairs.
After it commits, it reports what PUBLIC still holds of
the four superuser revokes, as information.
`./bin/postgres-wipe` is the public-schema reset; it
does not seed, and the roles survive it. The local
branch of either is `docker compose run --build`: it
builds its image from the current tree, then runs it,
so a run on its own needs, in its environment, the
three compose passwords — `FA_POSTGRES_ROOT_PASSWORD`,
`FA_POSTGRES_OWNER_PASSWORD`, and
`FA_POSTGRES_API_PASSWORD` — `FA_GIT_SHA` naming HEAD,
and `FA_PORT` and `FA_JWT_HMAC_SIGNING_KEY`, and
`FA_MAIL_FROM`, `FA_PUBLIC_ORIGIN`, and
`FA_MAIL_OUTBOX_DIRECTORY`. Seed and
wipe read none of those five, but compose
interpolates every service, `server` too, so any value
satisfies them and their absence fails the run before
anything builds. That holds for
`FA_MAIL_OUTBOX_DIRECTORY` too: only `server` binds it,
and a seed or wipe run never creates `server`, so the
directory need not exist. From a worktree it
needs `FA_COMMIT_LOG_BASE64` too, the host's commit log as
`bin/compose-lib` mints it: the image copies the
worktree's `.git`, a pointer to a directory the image
lacks, so without it `./bin/build` refuses with `no
commit SHA to embed`. Every verb proves `FA_GIT_SHA`
against the build it runs and refuses one that is not with
`FA_GIT_SHA is not the build`; an image older than that
proof carries none, so a gun never runs a prebuilt one.
`seed` and `wipe` sit behind compose profiles, which a
bare `docker compose build` skips: it builds `server`
alone. `./bin/deploy --local` runs `docker compose
--profile '*' build` before its wipe, so every image it
runs, a later profiled service's too, is this tree's.

A wipe erases every token head and keeps
`FA_JWT_HMAC_SIGNING_KEY`, and the seeded identity ids
are constants, so a refresh token minted before a wipe
exchanges again until its own `exp`. Rotate the key with
every wipe: `bin/compose-lib` mints a new one for each
local stack, and on Render the operator saves a new one
in the web service before every `./bin/deploy --render
… --postgres`, which sets no environment variable itself
(ARCHITECTURE.md).

### A write repaints every shown tab

A successful write paints this tab at once by the local
send (`notify()` on its subscription channel), and the
statement that lands it rings the bell. Each serving
process holds one LISTEN connection, and its hub rings
the notification stream of every shown, signed-in tab
whose identity or organization the write names, in any
browser, the writer's own included; each page then reads
again through the subscriptions it already holds. A
hidden tab holds no stream and reads once when it is
shown. No `BroadcastChannel` carries a write between
tabs. See ARCHITECTURE.md `## How a change reaches a
page`.

### Field values reference attributes by id

The message-plane body stores `attribute_id` as a
record-attribute document id, never a table named
`attributes`. See `api/derive-record-instances.ts`.

### `noUncheckedIndexedAccess`

deno.json enables this — array / object index access
returns `T | undefined`, requiring a `!` or a guard.

### One type universe, no browser fence

`deno.json` is the only project: `strict`, DOM plus
`deno.ns`, `verbatimModuleSyntax`, `erasableSyntaxOnly`.
The `deno check --frozen api client shared server tests
web-app` roots succeed the root project's `include`. The
browser project's `exclude` registry has no successor,
and neither does the fence it served.

Ambient Node globals unlock per INVOCATION, not per
file: one `node:` specifier anywhere in the checked
graph gives `process` to every file in that check, and a
type-only `import type … from 'node:fs'` is enough.
`npm:` does not unlock — `npm:postgres` and the bare
`postgres` mapping both still reject `process`.
`web-app` no longer carries a `node:` importer of its
own — the Deno port took the last one — but the gate
checks it in one invocation with `server` and `tests`,
and either alone suffices: `server/scrypt-hash.ts`'s
`node:crypto` unlocks it even with `tests` excluded. So
`deno check --frozen api client shared server tests web-app`
passes a file under `web-app/app/` whose only line is
`process.env.HOME`. Nothing under `web-app/` is
type-fenced against `process` today, and `Deno.*` never
was: `deno.ns` sits in the lib array.
`tests/browser-fence.test.ts` checks a hermetically
isolated file, so it passes whatever the real property
is — a green run is not evidence of a fence.

The browser is what catches a stray `process` or `Deno.*`
in client code now — a runtime `ReferenceError` that
`./bin/test browser` (Layer 2) and the walk (Layer 3) see
only on a path they exercise. TODO.md carries the oracle
for a gate that would restore the fence.

`erasableSyntaxOnly` and `verbatimModuleSyntax` were
adopted because `node --strip-types` required them at
runtime. Deno requires neither: with no config at all it
both runs and checks an enum and a namespace. They stay a
deliberate repo choice, and `deno check` and `./bin/build`'s
`deno compile` bind them now — `deno compile` type-checks
unless told not to, and `build` passes no `--no-check`, so
an enum or namespace is TS1294 at either gate under this
`deno.json`. What the choice buys is that every `.ts`
file here stays strippable rather than compiled, so type
erasure alone is enough to run this source.

### `localStorage` is real under Deno

Deno ships a live Web Storage global whose store
persists across processes, so assigning
`globalThis.localStorage` is ignored.
`tests/local-storage-stub.ts` installs the writable
in-memory fake the tests then stub. `./bin/test` loads it
as a `--preload`, not an import.

### Required env is never logged

`FA_POSTGRES_API_URL` (serve), `FA_POSTGRES_OWNER_URL`
(seed and wipe), `FA_JWT_HMAC_SIGNING_KEY`, `FA_PORT`,
and the mail names `FA_MAIL_TRANSPORT`, `FA_MAIL_FROM`, and
`FA_PUBLIC_ORIGIN` are required; `FA_MAIL_API_KEY` is
required with a `provider:postmark` transport and is the
one secret among them. Never log them, nor the
compose passwords and URLs `bin/compose-lib` mints. The
`listening` line names the transport's kind, and under a
provider the three streams as `mailStreams`:
`FA_MAIL_STREAM_SIGN_UP`, `FA_MAIL_STREAM_INVITATION`,
and `FA_MAIL_STREAM_PASSWORD_RESET` are each required
with `provider:postmark`, refused beside an outbox, and
no secret. `compose.yaml` and `bin/compose-lib` set none
of the three, since both run an outbox.
`FA_GIT_SHA` is required too — 40 lowercase hex, never
defaulted — and logged on purpose as `gitSha`: it names
a commit and is no secret. Neither is any of the three
notification limits `serve` reads,
`FA_NOTIFICATION_STREAMS_PER_IDENTITY`,
`FA_NOTIFICATION_STREAMS_PER_PROCESS`, and
`FA_NOTIFICATION_HEARTBEAT_SECONDS`: each is required,
never defaulted, and logged on purpose in the
`listening` record, where the operator sees what an
environment supplied. Nor is `FA_CLIENT_ADDRESS`: it is
required, never defaulted, and logged on purpose as
`clientAddress`.
The product never creates a login and never handles a
database password.

### Transaction bodies await only row ops

Every `transaction(…)` body awaits ONLY row ops —
validators, crypto, hash, `serializeWire`, and scrypt
run OUTSIDE the tx. Sync compute between row ops is
fine. Nested `view.transaction` re-enters the same tx.
The seed's rehearsal is the one exception: it holds a
transaction on its scratch memory backend for its
whole run, on an instance nothing else uses, so the
ops' validators and hashes run inside it.
A transaction holds its pooled connection and the row
locks it takes — its organization's genesis row, FOR
SHARE in a flow write and a member PII write, and FOR
UPDATE in a roster write
— for its whole body; the memory backend serializes
whole transactions, so a long body stalls every other
op.

## Read next

| Doc | Go there for |
|---|---|
| README.md | product sentence, modules |
| ARCHITECTURE.md | tenancy, KNOWN seams, do-not-resurrect |
| SCHEMA.md | the one table, secrets, the fence, PII removal |
| API.md | dispatch, compositions, seed count |
| DESIGN-SYSTEM.md | tokens, heat ramp, breakpoints, CSS |
| FLOW-CANVAS.md | canvas FSM, camera MUST NOTs, hazards |
| AUDIT-PLAN.md | doctrine audit runbook |
| COST-ESTIMATION.md | pre-AI replacement-cost runbook |
| TEST-PLAN.md | three layers; the serial walk |
| TODO.md | current, next, eventually, sequencing |

## How we got here

A Claude-only file that every migration appended
pins to; now a cross-tool router. Maps live in the docs
above.
