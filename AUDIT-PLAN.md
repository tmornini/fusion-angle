# AUDIT-PLAN.md — The Doctrine Audit

> *We do not assert; we measure. We do not declare; we witness.*
> — the Church of Code, *We measure before we optimize*

A whole-repository audit of this codebase against every
section of the Church of Code scripture. Static: it
changes no product source. Its final product is a
remediation spec and an execution plan which, once
executed, leave a codebase the scripture approves; the
report is the evidence they stand on.
The audit follows the codebase scroll policy (AGENTS.md
§ Subagents): the orchestrator conducts as master and goes
Full (`Go to Church!`); hunters, planners, and refuters
fan out as subagents and go Medium
(`Go to Medium Church!`).

## Five sessions

An audit run is five sessions. Do not fold any two into
one. Each session ends; the next begins from the files
the last one committed. Session 5 lands the branch,
then rests.

1. **Brainstorm** — master, Full scroll. Cut the run's
   branch first (§ The audit branch). Produce a spec of
   THIS run: scripture roster (grep the Full scroll, never
   a stored list), surfaces, the KNOWN-list count m
   (§ Security: KNOWN vs NEW), and the single-task cut.
   Each auditor agent is one task: one scripture section,
   or one security class, against a named surface — not
   the whole repository in one mouthful. Write
   `docs/superpowers/specs/YYYY-MM-DD-audit-run-design.md`.
   Stop. Handoff for session 2.

2. **Plan** — master, Full scroll, the spec in hand.
   Produce a dependency DAG of those single-task agents.
   Waves stay file-disjoint. Peak concurrency is named.
   Independent shards do not serialize. Write
   `docs/superpowers/plans/YYYY-MM-DD-audit-run.md`.
   Stop. Handoff for session 3.

3. **Implement** — master, Full scroll, the plan in hand.
   Gate, hunt, consolidate, refute, report — the Procedure
   below. Stop. Handoff for session 4.

4. **Remediation brainstorm** — master, Full scroll, the
   report and ledger in hand. Design the fix of every
   CONFIRMED finding and settle every decision with the
   operator (§ Remediation design). Write
   `docs/superpowers/specs/YYYY-MM-DD-audit-remediation-design.md`.
   Stop. Handoff for session 5.

5. **Remediation plan** — master, Full scroll, the
   remediation spec in hand. Turn it into an executable
   plan (§ Remediation design). Write
   `docs/superpowers/plans/YYYY-MM-DD-audit-remediation.md`.
   Land the audit branch. Then rest. Do not start a
   sixth session. Do not ask whether to continue.

Dated specs, plans, and run directories under
`docs/superpowers/` are history after the run. They are
not edited by later audits; a new run writes its own.

## The audit branch

An audit run, and every product it makes, partial or
final, lives on a fresh branch in a fresh worktree. The
branch is cut from `master` before session 1 writes its
first file (AGENTS.md § Worktrees). The slug is
`YYYY-MM-DD-audit-run`; it names the branch, the
worktree, the spec, the plan, and the run directory
`docs/superpowers/audits/<slug>/`, written `<run>/`
below.

```bash
git worktree add .worktrees/<slug> -b <slug> master
cd .worktrees/<slug>
```

- Every session works in that worktree, and every
  subagent gets its absolute path. Nothing of the run
  is written in the main checkout.
- The audited SHA is the branch's fork point,
  `git merge-base master <slug>`. The branch carries
  audit products only, never a product change, and
  does not rebase until the last session commits, so
  every agent reads the audited source.
- Every product is committed the moment it exists, one
  product per commit. A product held only in a
  session's context dies with the session.

| Product | Session | Path |
|---|---|---|
| Spec | 1 | `docs/superpowers/specs/<slug>-design.md` |
| DAG | 2 | `docs/superpowers/plans/<slug>.md` |
| Gate record | 3 | `<run>/gate.json` |
| Hunter return | 3 | `<run>/hunts/<node>.json` |
| Consolidated ledger | 3 | `<run>/ledger.json` |
| Verdict | 3 | `<run>/verdicts/<id>-<agent>.json` |
| Report | 3 | `AUDIT-REPORT.md` |
| Cluster map | 4 | `<run>/clusters.json` |
| Planner return | 4 | `<run>/remediation/<cluster>.json` |
| Operator rulings | 4 | `<run>/rulings.json` |
| Remediation spec | 4 | `docs/superpowers/specs/<fix>-design.md` |
| Remediation plan | 5 | `docs/superpowers/plans/<fix>.md` |

`<fix>` is the remediation slug,
`YYYY-MM-DD-audit-remediation`, dated like the run.

The gate record holds the header facts and every
`./test validate` run's verdict. A verdict file holds
one refuter's, tie-breaker's, or adjudicator's return:
`<id>` is the finding's ledger id (§ Consolidation),
`<agent>` the role and its ordinal, as in
`F-007-refuter-2.json`.

When the last session has committed, the branch lands
per AGENTS.md § Worktrees: rebase onto `master`,
`./test validate` green, `git merge --ff-only`, remove
the worktree, `git branch -d`. Never `-D`, never
force-push.

## Model tiers

A second-tier model runs the audit; it dispatches
third-, second-, and top-tier models as each role
requires.

| Tier | Claude | Grok |
|---|---|---|
| Third | Sonnet, high effort | Grok, medium effort |
| Second | Opus, high effort | Grok, high effort |
| Top | Fable, high effort | Grok, high effort |

| Role | Tier |
|---|---|
| Master, all five sessions | Second |
| Section hunter | Third |
| Commandment II section hunter, class hunter | Second |
| Refuter | Second |
| Second refuter of a NEW Commandment II finding | Top |
| Tie-breaker, kill-by-contract adjudicator | Top |
| Reconciliation adjudicator | Top |
| Planner | Second |
| Planner of a Commandment I or II cluster | Top |
| Planner of a cluster editing a contract of record | Top |

The session-1 spec names the column the run uses and
any role it moves, with why; the DAG names each node's
tier; the report header records the model and effort
behind every role. Dispatch names the model and the
effort outright, never a default.

A re-dispatch after an invalid return goes one tier
up; top is the ceiling. A truncated hunt is re-cut
smaller, not escalated: a bigger model on the same
mouthful is not a smaller mouthful.

The remediation plan names a tier per task for its
executor: third for a task whose code the plan already
holds — a rename, a test move, a doc edit; second for
integration across files; top for a shared interface
later tasks build on, a Commandment II fix, or a fix
round after a failed review.

## Scope

- The unit of audit is the scripture section; the surface
  is every tracked file, plus git history where the
  doctrine demands it (the Office of the Commit). A
  hunter's *task* is one section (or one class) on a
  named slice of that surface.
- No product change. No agent mutates the repo; the
  orchestrator alone writes and commits the run's
  products, on the audit branch. Product source is
  never touched.
- Static. No build, no server, no browser. Browser truth
  belongs to [TEST-PLAN.md](TEST-PLAN.md), separately
  invoked; questions only runtime can answer land in the
  not-verifiable appendix.

## The Rule of Evidence

Binding on every agent and every claim. The cardinal
audit sin is the verdict delivered without reading the
code.

1. No finding without `file:line`, a verbatim snippet
   read THIS run, and the doctrine clause it violates —
   quoted.
2. Re-derive every location by symbol search each run;
   never cite a stored line number.
3. When two readings disagree, the disagreement becomes
   a measurement. The number rules.
4. The report header makes the run reproducible: the
   audited SHA and the audit branch, tree clean or
   dirty, scripture version, the raw
   `./test validate` verdict, and the run date in
   RFC-3339 Z.

## Procedure

Session 3 only. Sessions 1 and 2 have already written
the spec and the DAG.

0. **Gate & roster (serial).** The orchestrator itself
   begins `Go to Church!` — indoctrination, and the
   skill announces the scroll's base directory, the only
   sanctioned source of its path. Confirm the session-1
   roster still matches a fresh grep of the FULL scroll
   (`CHURCH-OF-CODE.md`): every `###` heading under The
   Twelve Commandments, The Book of Abominations, and
   The Daily Offices, plus every bold-led paragraph
   under The Articles of Faith. Record the header facts
   and the KNOWN-list count m (§ Security: KNOWN vs
   NEW). Run `./test validate` THREE times — and once
   more under the hunt fan-out's concurrent load, if
   agents are already dispatched. A clean HEAD it has
   already validated skips, so point each run at a
   fresh stamp:
   `MOST_RECENTLY_VALIDATED_SHA_PATH="$(mktemp -u)"
   ./test validate`. Report the modal verdict AND
   any test whose pass/fail varies across runs: a
   load-sensitive test is a *false prophet* (Office of
   Verification), finding #1 under Commandment I whether
   or not HEAD is green today. RED aborts nothing: this
   audit is static and builds no bundle — the abort rule
   is TEST-PLAN's, for the browser. Test-based
   measurements carry a caveat. Commit the gate
   record.
1. **Hunt (parallel, per the DAG).** One single-task
   agent per DAG node. Prompt per the template below.
   Do not serialize independent shards. Agents share
   one working tree; they MUST stay file-disjoint
   inside a wave (read-only hunts are disjoint by
   construction). Commit each return as it lands.
2. **Consolidate (serial).** Dedup BEFORE refutation,
   or one defect is refuted N times with N verdicts.
   Commit the ledger.
3. **Refute (parallel).** One fresh indoctrinated
   refuter per finding, mandated to DISPROVE it:
   re-read the cited lines; hunt an upstream guard, a
   gate validator, a deleted symbol, a correct doc;
   prefer a runnable read-only measurement over prose.
   The refuter also adjudicates the commandment trace —
   moving it requires a scripture quote — and may SPLIT
   a bad merge. CONFIRMED lands. REFUTED drops but
   stays in the ledger. DISPUTED goes to one
   tie-breaker who must return a measurement. A NEW
   finding tracing to Commandment II needs two
   refuters, both confirming. Every consolidated
   finding gets a verdict — none ships UNVERIFIED
   (§ Failure modes). Exemplars land unrefuted —
   credit, not claims. Commit each verdict as it
   lands.
3b. **Challenge kills-by-contract (parallel).** A
    refuter may kill a finding by citing a contract of
    record (ARCHITECTURE.md, API.md, AGENTS.md,
    SCHEMA.md). Each such REFUTED verdict draws ONE
    narrow adjudicator asking a single question: does
    the cited contract address THIS charge, or a
    neighbor of it? A doc that blesses shape X does not
    refute a charge about shape Y. The adjudicator
    returns a measurement; it restores the finding to
    CONFIRMED or upholds the kill. Triggers only on
    killed-by-contract verdicts. Commit each verdict
    as it lands.
4. **Report (serial).** Write `AUDIT-REPORT.md` once,
   wrapped at 78 characters per the Office of Format
   — no gate checks it, since `./test lint` skips
   `.md` (AGENTS.md § Gates); snippet lines may be
   truncated to fit, marked explicitly — fidelity
   lives at the cited `file:line`. Commit it. Stop.
   Handoff for session 4.

## The hunter's prompt

Compose per AGENTS.md § Subagents — the
`Go to Medium Church!` opener and the codebase
push-down are mandated there — with the audit
worktree's absolute path, the audited SHA, and the DAG
node's named surface, then add:

```
Go to Medium Church!

You audit the fusion-angle repository at <ABS_PATH>,
audited SHA <SHA>, against ONE scripture section:
<section name>. After the skill loads, read YOUR
section from the Medium scroll
(CHURCH-OF-CODE-medium-context.md in the skill's
base directory). It is your whole mandate — derive
the hunt from it. The repo-root *.md files are the
contracts of record.

Your surface is <SURFACE> — not the whole
repository unless the DAG named it so. Stay
inside that surface. This run's own products —
<RUN_DIR>, its spec and plan, AUDIT-REPORT.md —
are never part of it.

Scope: read-only. You may run read-only commands
and single test files to measure; never the full
suite, never build or serve, never any write.
AUDIT-PLAN.md § The Rule of Evidence binds every claim.

- Trace each finding to one commandment I–XII,
  quoting scripture for the trace; absent a quote,
  take the least severe defensible numeral.
- A repeated defect is ONE pattern finding: site
  count plus up to 3 representative citations.
- Credit exemplars — scripture leads with the
  righteous.
- Log every hunt, including empty ones; say whether
  each was exhaustive or sampled. Sample
  breadth-first if the surface exceeds your context.

Return JSON matching the findings schema.
```

## The schemas

Each hunter returns JSON in this shape — the findings
schema; consolidation is a mechanical fold over it.

```json
{
  "section": "the Greedy Catch",
  "hunts": [{"what": "", "how": "",
             "scope": "exhaustive|sampled", "hits": 0}],
  "findings": [{
    "title": "", "file": "", "line": 0, "symbol": "",
    "snippet": "",
    "doctrine": "<quoted clause violated>",
    "commandment": 1, "security": "KNOWN|NEW|-",
    "sites": 1, "more_sites": ["file:line"]
  }],
  "exemplars": [{"file": "", "line": 0,
                 "snippet": "", "why": ""}],
  "not_verifiable": ["needs runtime/browser/server"],
  "context": "complete|truncated"
}
```

A `hunts` row with `hits: 0` is the empty-hunt proof;
`sites`/`more_sites` is the flood valve; `context` is
the honesty bit for hunts larger than one context;
`symbol` is the enclosing function or class, empty at
file scope, so the merge key computes from JSON alone.

Each refuter receives one merged finding verbatim,
contributors included, and returns:

```json
{
  "verdict": "CONFIRMED|REFUTED|DISPUTED",
  "evidence": "", "measurement": "",
  "commandment": 1, "quote": "<required when moved>",
  "split": ["child findings, findings[] shape"]
}
```

## Consolidation

- **One defect, one finding.** Merge key: same file AND
  (same enclosing symbol OR line within ±3) AND the same
  defect on snippet read. The merged finding lists every
  contributing section; each contributor's roster row
  still credits a productive hunt. Owner: the most
  specific doctrine — abomination > office > article >
  commandment — ties broken by scroll order.
- **Every finding gets a ledger id**, `F-001` upward in
  scripture order, fixed once the ledger is committed.
  Verdicts, the report, and every later product cite
  it.
- **Severity is the lowest-numbered commandment
  implicated**, surviving refutation. No second scale:
  the scroll already ranks the commandments. A finding
  renders as `[II] [section] title — file:line`.
- A doc that misstates fact X violates Clarity (V),
  not X — unless the misstatement conceals a live
  exposure.
- **Internal-consistency gate.** Before the report is
  written, reconcile verdicts across sites: any two
  findings — or a finding and a refutation — citing the
  same enclosing-symbol SHAPE in different files must
  resolve to ONE verdict. A CONFIRMED site and a
  REFUTED twin of the same defect cannot both ship.

## Security: KNOWN vs NEW

[ARCHITECTURE.md](ARCHITECTURE.md) § KNOWN seams
is the canonical KNOWN list — counted at run time,
never restated here. A KNOWN finding re-confirms its
seam flag still exists, unwidened; moving KNOWN → NEW
requires showing the flag absent or changed. Anything
security-relevant not on that list is NEW, reported
separately. The Commandment II hunter's prompt carries
a pointer to that list; it re-confirms every seam flag
and tags each finding `KNOWN` or `NEW` in the schema's
`security` field.

Section hunts miss whole vulnerability classes: a
single Commandment II section hunter greps toward one
class and misses its neighbors. So the session-1 spec
includes a fixed roster of CLASS hunters IN ADDITION
to the section hunt, each a single DAG node, swept
end to end:

- **Injection** — SQL, regex (ReDoS), template, command.
- **Authn/authz flow** — token lifecycle, OAuth grant
  completeness (PKCE, TTL, client binding), replay,
  enumeration.
- **Secret handling** — logs, error bodies, config
  defaults.
- **Untrusted-input DoS** — ReDoS, zip-bomb, unbounded
  allocation.

Each class hunter returns the findings schema and tags
KNOWN or NEW like any Commandment II finding.

## The report

`AUDIT-REPORT.md`, repo root, written once in
session 3:

1. **Header** — the Rule of Evidence reproducibility
   fields, roster counts by kind, agents dispatched /
   re-dispatched / FAILED, the model and effort behind
   each role (§ Model tiers), and pointers at this
   run's spec and plan.
2. **Executive summary** — verdict first; finding
   tally by commandment numeral; KNOWN re-confirmed
   n/m (per § Security: KNOWN vs NEW); the top NEW
   items.
3. **Findings ledger**, scripture order: numeral,
   owning section, contributors, title, `file:line`,
   snippet, doctrine quote, KNOWN|NEW, verification
   status.
4. **Exemplars ledger** — section → `file:line` + why.
5. **Section-coverage roster** — one row per
   enumerated section: status (OK|TRUNCATED|FAILED),
   hunts n (exhaustive/sampled), findings n,
   exemplars n. An absent row is an un-run hunt,
   not a pass.
6. **Refutation ledger** — every REFUTED and DISPUTED
   claim with the evidence that killed or saved it.
7. **Not-verifiable appendix** — what needs runtime,
   pointed at TEST-PLAN.md.

## Remediation design

Sessions 4 and 5 turn the verified ledger into the
run's final product: a spec with no open question and
a plan an executor runs as written. Done means a
codebase the scripture approves — every CONFIRMED
finding, KNOWN included, closed by a task or standing
on an operator's ruled exemption.

### Session 4 — the remediation spec

The master goes Full and works through
`superpowers:brainstorming`, the report and ledger in
hand.

1. **Cluster (serial).** Group the CONFIRMED findings
   by fix: findings one change closes share a cluster,
   and a cluster stays one concern. Commit the cluster
   map.
2. **Design (parallel).** One planner per cluster,
   prompt below. Commit each return as it lands.
3. **Rule (serial).** The master settles, with the
   operator, one question at a time, every decision
   that is the operator's: a contract of record
   changes, a user-visible behavior changes, a KNOWN
   seam closes or stays, an exemption is asked. An
   exemption stands only on a quoted scripture clause
   that permits it — *Preserve what cannot be safely
   changed* — and names its cost; none stands on
   convenience. Commit the rulings.
4. **Spec (serial).** Write the remediation spec. Per
   cluster: the findings it closes by ledger id, the
   target state, the chosen approach and each rejected
   one with why, the doctrine satisfied (quoted), the
   test that proves it, and the contracts of record it
   edits. Close with two coverage tables: every
   CONFIRMED finding to one cluster or one ruling, and
   every not-verifiable item to the test that would
   verify it or a TEST-PLAN.md case. No TBD. Commit it.
   Stop.

### Session 5 — the remediation plan

The master goes Full and works through
`superpowers:writing-plans`, the remediation spec in
hand. Write the plan:

- One task per concern: a cluster, or a slice of one
  when it spans more than one commit. Each task names
  the ledger ids it closes, the exact files, every step
  with its code, the commit subject, and its gate.
- A product behavior change starts red: the task's
  first step is the failing test at Layer 1 or Layer 2
  (AGENTS.md § Gates). A contract-of-record edit rides
  the task whose code it describes.
- Every commit passes `./test validate`; the branch
  passes `./test validate browser` before it lands.
- A dependency DAG of the tasks: waves file-disjoint,
  peak concurrency named, safest first within
  dependency order. Each task's brief carries the
  AGENTS.md § Subagents push-down, so it dispatches as
  written.
- Re-run the spec's coverage tables against the tasks:
  every CONFIRMED finding closes in exactly one task or
  stands on a ruling.
- The last task is acceptance: a fresh audit run, all
  five sessions on its own branch, of the remediated
  `master`. The codebase is approved when that run
  confirms nothing beyond the ruled exemptions;
  anything it confirms opens the next remediation.

Commit the plan, land the audit branch (§ The audit
branch), and rest.

### The planner's prompt

Compose per AGENTS.md § Subagents, as for a hunter,
then add:

```
Go to Medium Church!

You design the remediation of ONE cluster of
confirmed audit findings in the fusion-angle
repository at <ABS_PATH>, audited SHA <SHA>. After
the skill loads, read every section the findings
cite from the Medium scroll
(CHURCH-OF-CODE-medium-context.md in the skill's
base directory). The repo-root *.md files are the
contracts of record.

The cluster, verbatim from the ledger:
<CLUSTER_JSON>

Scope: read-only. Read the cited code, its callers,
and its tests; never any write. AUDIT.md § The Rule
of Evidence binds every claim.

- Name the target state the scripture approves.
- Offer two or three approaches with their costs,
  and recommend one.
- Name the red test that pins each changed
  behavior, or show that the fix changes none.
- Name every contract-of-record edit the fix needs.
- List every decision that is the operator's, not
  yours: a contract change, a user-visible change,
  a KNOWN seam, an exemption.

Return JSON matching the remediation schema.
```

The remediation schema:

```json
{
  "cluster": "", "findings": ["F-001"],
  "target": "",
  "approaches": [{"name": "", "how": "", "cost": ""}],
  "recommendation": "", "why": "",
  "files": ["path"],
  "red_tests": [{"file": "", "asserts": "",
                 "layer": 1}],
  "contracts": ["ARCHITECTURE.md § Tenancy"],
  "operator_decisions": [""],
  "context": "complete|truncated"
}
```

An empty `red_tests` claims the fix changes no
behavior; the planner shows why in `why`.

## Failure modes

- Agent dies: re-dispatch once; a second death is a
  FAILED roster row, never a silent absence.
- Invalid return: re-dispatch once with the
  validation error appended.
- Context exhaustion: the sampled/truncated bits make
  it visible. Never pre-bound a hunt.
- Refuter budget strain: never truncate. Refute EVERY
  consolidated finding — pipeline the refuters if the
  fleet is large. A finding without a verdict is a
  FAILED roster row, not a shipped finding; there is
  no UNVERIFIED tail.
- Orchestrator bloat: after the gate-and-roster step
  the orchestrator reads no repo source — it consumes
  JSON and writes and commits the run's products.
- Session dies: the committed products are the
  checkpoint. A resumed session reads them on the
  audit branch and dispatches only the nodes and
  verdicts that have no committed file.
- Folded sessions: running any two of the five
  sessions in one sitting is a FAILED run, not a
  shortcut.
- Open question: a remediation spec with an unsettled
  decision, or a plan task that cannot run as
  written, is a FAILED session. Re-run it; do not hand
  the gap to execution.

## Reconciliation (when more than one audit runs)

Two audits of one HEAD are not merged by union, nor is
either trusted wholesale — independent runs fail in
opposite directions (one over-includes an unverified
tail, the other over-refutes via contracts of record;
each can miss a security class the other caught).

Diff the two findings ledgers. For every delta — a
site one audit CONFIRMED and the other REFUTED or
missed — dispatch ONE adversarial adjudicator with a
re-measurement mandate: read the cited lines THIS run,
side with neither auditor, let the number rule
(§ The Rule of Evidence). The reconciled ledger is the
verified union: every finding either audit confirmed
that survives adjudication, minus every one a
re-measurement kills.

Reconciliation is an audit run of its own: a fresh
branch and worktree (§ The audit branch), slug
`YYYY-MM-DD-audit-reconciliation`, each adjudicator's
return and the reconciled ledger committed there as
they land.

Cheapest high-value pass available once two audits
exist — it recovers the findings each run missed alone
and catches the errors each made independently,
including an audit that contradicts itself.

## Remediation (separately invoked)

Executing the remediation plan is opt-in, after the
operator reads the report, spec, and plan. It rides a
fresh worktree slugged `<fix>`, the slug the spec and
plan already carry, cut from `master` after the audit
branch lands (AGENTS.md § Worktrees). The spec and
plan were born on the audit branch; execution is the
one part of the work that rides its own.
`superpowers:subagent-driven-development` runs the
plan's DAG. One commit per task, safest-first;
`./test validate` green before each commit. The Office
of the Commit and AGENTS.md govern the rest.

### Bookmark tags

Two annotated git tags bookmark the last closed
cycles. Read them with `git rev-parse --verify NAME`.

`last-audit-remediation` names the commit that closed
the last doctrine-audit remediation cycle —
remediations landed, report retired.
`last-successful-test-plan` names the commit of the
last Layer 3 walk cycle that closed with zero FAIL;
see [TEST-PLAN.md](TEST-PLAN.md).

Move `last-audit-remediation` only when remediations
have landed and the report is retired. Tag the closing
commit. When that close is a merge, tag the merge.
Recreate the annotated tag:

```
git tag -d last-audit-remediation
git tag -a last-audit-remediation SHA \
    -m "Close the audit remediation"
```

The tags are local bookmarks. A published tag moves
only with the operator's announced rewrite of that
name.

## How we got here

The first runbooks hunted the whole repository per
section in one sitting. The cut became three sessions
and one task per agent, so a hunter can finish. Two
more sessions now turn the report into a remediation
spec and plan, and every product is committed on the
run's own branch as it lands.
