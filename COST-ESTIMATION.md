# Cost Estimation

Replacement-cost estimate of Fusion Angle at
`origin/master` HEAD
`6e9f475911299840a7ee7623e55a9cca466fe978`
(2026-12-19). Report only. No product change rides
on the number.

This file is the instance report. The previous
contents of `COST-ESTIMATION.md` were the
measurement runbook (COCOMO II, function points,
Putnam SLIM). This run re-measures HEAD. It does
not copy the 2026-08-30 bid of $5M / 209 PM.

A reader with this file and the same HEAD can
re-derive the bid from the commands in
[Appendix A](#appendix-a-measurement-commands).

## Header facts

| Fact | Value | Kind |
|---|---|---|
| Analysis date | 2026-12-19T20:11:00Z | empirical |
| HEAD | `6e9f475911299840a7ee7623e55a9cca466fe978` | empirical |
| HEAD subject | Note a mock chat seed in TODO | empirical |
| Tree at measure | clean, `master` = `origin/master` | empirical |
| Range | `tom-begins..HEAD` | runbook |
| Tag `tom-begins` | `3200a4d76ed8418bc9e1cb75005cf47791b248f6` (2026-02-14) | empirical |
| `cloc` | 1.98 | empirical |
| Labor-rate year | 2026 | assumption |
| Person-month | 152 hours | runbook |
| Calendar month | 30.44 days | runbook |

Empirical means counted from this tree or its git
history. Modeled means a published formula, a
rating, or a 2026 market rate.

## Executive Summary

**Headline traditional build cost: $8.4 million
base**, envelope **$5.2 million to $13.4 million**.

That is the fully loaded US cost for a conventional
team, with conventional tools, to deliver this
product to its current state: one-origin Deno +
Postgres application, 25 registered pages, 121 API
routes, the automated suites, and the operator
path to Render.

| Case | Cost | Effort | Calendar | Peak staff |
|---|---:|---:|---:|---:|
| Low | $5.2M | 290 PM | 21 months | 14 |
| **Base** | **$8.4M** | **420 PM** | **24 months** | **17** |
| High | $13.4M | 620 PM | 30 months | 21 |

420 person-months is 35 person-years, or about
63,800 hours. Base dollars use **$20,000 per
person-month** (2026 US blended loaded team).
Low uses $18,000; high uses $21,600. Rate
sensitivity is in
[Sensitivity](#sensitivity--key-cost-drivers).

**Signed bid: 420 PM, $8.4M, 24 months.** The
base sits on the overlap of COCOMO II
Post-Architecture adjusted (417 PM, 24.5 months)
and Putnam SLIM at 30 months with an excellent
organization (438 PM). The low is a
high-continuity senior team on the same size
(first-run-like COCOMO II, 266 PM, lifted for
program management and design). The high is
COCOMO 81 semi-detached (663 PM) pulled in to
620 PM so the envelope stays a staffed schedule
rather than a crushed one.

Recommended team for the base case:

| Role | Count | Charge |
|---|---:|---|
| Tech lead / architect | 1 | ledger, tenancy, HTTP law |
| Senior backend | 4 | API, auth, derivation, Postgres |
| Senior frontend | 3 | pages, presenters, flow canvas |
| Client / platform | 1 | `client/`, session, bell |
| QA / test automation | 2 | memory, Postgres, browser |
| DevOps | 1 | Docker, Render, seed/wipe |
| Product manager | 1 | scope, walk, acceptance |
| Product designer | 1 | design system, canvas UX |
| **Peak** | **14–17** | COCOMO staff is 17 |

COCOMO development PM already covers
requirements through integration test. The 420
PM bid adds a thin program slice (product and
design already in the team table) so the
headline is a delivery cost, still short of
go-to-market.

What this is: replacement cost of the delivered
tree. What this is not: the cash this git
history spent, a staffing quote, or an
AI-productivity study. The AI comparison is
later and labeled.

## Codebase & Scope Inventory

Fusion Angle is an enterprise innovation
platform: ideas, business cases, projects,
flows, records, and work orders, multi-tenant,
one origin. Production is
https://fusionangle.com. The browser talks
`fetch` to `/api/…` on the same host. The
store is Postgres 18. The process is a
`deno compile` binary.

### Empirical size at HEAD

`cloc --vcs git`, comments and blanks out.
Generated API rooms under
`web-app/api-documentation/` stay out of
production Size.

| Area | Files | Code SLOC | Role |
|---|---:|---:|---|
| `api/` TypeScript | 108 | 37,570 | REST, ledger, auth, seed data |
| of which `api/mock-data/` | 18 | 9,378 | mock seed |
| `web-app/` TS+CSS+HTML, rooms excluded | 264 | 66,474 | pages, presenters, CSS |
| of which `web-app/app/` | 208 | 49,744 | app logic, presenters, CSS |
| of which presenters | 45 | 13,409 | SafeHtml presenters |
| of which CSS | 40 | 5,520 | tokens and page sheets |
| `client/` TypeScript | 51 | 7,550 | API client, session, bell |
| `shared/` TypeScript | 55 | 6,041 | wire schema, HTTP message |
| `server/` TypeScript | 21 | 3,416 | boot, HTTP, seed, wipe, mail |
| `bin/` shell + TypeScript | 18 | 2,797 | operator scripts |
| **Production Size** | | **123,848** | **123.848 KSLOC** |

The runbook's Size list omitted `client/` and
`bin/*.ts`. Both ship in the product, so this
run counts them. Size without them is
115,680 SLOC. KSLOC for every model below is
**123.848**.

Whole tracked tree, including tests, docs, and
generated rooms: 1,871 files, 664,855 code
lines (`cloc --timeout 0`). Three large test
files time out at `cloc`'s default; they are
in the timeout-0 totals.

| Corpus | Code lines | In COCOMO Size? |
|---|---:|---|
| Production (above) | 123,848 | yes |
| `tests/` TypeScript | 235,442 | no (inside PM) |
| `tests/` JSON fixture | 7,428 | no |
| Markdown, whole tree | 252,436 | no (DOCU multiplier) |
| Generated API rooms | 39,275 | no |
| `measurements/` | 6,002 | no |

Tests are 1.90× production SLOC. That ratio is
a cost driver even though COCOMO does not put
tests in KDSI.

### Languages and runtime

- TypeScript, `strict`, `noUncheckedIndexedAccess`,
  Deno 2.9.8. `deno.json` + `deno.lock` are the
  dependency surface. No `package.json`.
- Direct pins: `postgres@4.1.1`, `micromark@4.0.3`
  and three GFM extensions, `@std/assert`,
  `@std/fs`, `@std/path`, `@std/testing`.
- Browser: vanilla TypeScript, HTML, CSS custom
  properties. No React on this HEAD.
- Store: one table, `fa_message_pairs`, plus
  `chat_messages`. DDL lives in
  `api/schema-postgres.ts`. Compose init SQL is
  50 SLOC.
- Image: `Dockerfile` from `denoland/deno:2.9.8`,
  `compose.yaml` for local Postgres 18.7.
- Production host path: Render web service +
  Render Postgres, Cloudflare in front
  (`FA_CLIENT_ADDRESS=header:cf-connecting-ip`),
  Postmark for mail.

### Product surface

Walked this run from `api/routes.ts`,
`api/route-surface.ts`, `api/family-registry.ts`,
and `web-app/app/page-registry.ts`.

| Surface | Count |
|---|---:|
| API route rows | 121 |
| Offered verbs | 176 (GET 103, QUERY 3, PUT 37, POST 16, PATCH 1, DELETE 16) |
| `PAGE_REGISTRY` pages | 25 |
| Family registry rows | 12 |
| Chat parent nests | 6 |
| `Deno.test` calls | 7,041 (558 in `tests/browser/`) |
| Browser test files | 62 |
| Memory `*.test.ts` under `tests/` | 697 |
| Root docs | 11 files, 21,123 Markdown lines |
| `docs/superpowers/specs` | 105 files, 48,593 lines |
| `docs/superpowers/plans` | 107 files, 180,149 lines |
| Walk mitigations | 116 files, 2,326 lines |
| `TEST-PLAN.md` | 9,839 lines |
| `TODO.md` | 5,388 lines, 268 ranked entries |

Largest production files: `api/routes.ts`
(6,014 lines), `api/validators.ts` (4,059),
`api/authentication.ts` (2,774),
`web-app/flows/detail.ts` (2,130),
`api/message-pair.ts` (1,957),
`api/api.ts` (1,688),
`web-app/app/flow-graph.ts` (1,556).

### Complexity drivers

These are why Size alone understates the
work. Each is visible in the tree.

1. **Message-plane ledger.** Writes store the
   request and the response wire bytes. Reads
   derive documents from pairs. History,
   ETags, and 410 Gone fall out of the same
   table. Function-point ILFs cannot see that
   store; SLOC/UFP on this tree is 179.
2. **Tenancy.** The organization rides the
   verified token claim. Foreign ids 404;
   foreign paths 403. Membership, invitation,
   and seat rules are dated and ordered.
3. **HTTP law.** RFC 9110 conditionals, 428,
   412, 410, 501 for a method the listener
   cannot read as sent. One `HttpMessage`
   type from `shared/http-message/`.
4. **Auth.** Password tickets, scrypt with
   PBKDF2 rehash, JWT HS256, refresh
   rotation, 15-minute access, 12-hour
   session, sign-up links, Postmark streams.
5. **Flow canvas.** Graph FSM, undo over
   document history, frozen work-order
   graphs, per-node heat map.
6. **Records.** Types, attributes, ACLs,
   instances, constraints, work-order
   transition gates.
7. **Live updates.** `pg_notify` in the write
   transaction, one LISTEN per process, SSE
   streams with identity and process caps.
8. **Operator path.** Clean-tree gates, SHA
   result cache, three test layers, seed and
   wipe as `fa_owner`, compiled ZIP, Render
   host step and password rotation.
9. **Test density.** 7,041 `Deno.test` calls,
   sanitizers on, two TZ passes, browser
   suite against Chrome, Postgres suite on
   its own compose project.

### Git history (empirical, labor context)

`tom-begins` is an ancestor of HEAD. The
range holds 7,178 commits, 537 of them
merges. Authors on the range: Tom Mornini
6,990, Brittany Rietz 142, Cursor Agent 40,
`x` 5, `gpt-engineer-app[bot]` 1.

On and after 2026-02-14: 209 active days
(any commit that local date), 7,177 commits.
Primary actual labor = 8 × 209 / 152 =
**11.0 person-months**. Elapsed
`tom-begins` to HEAD is 308 days =
**10.12 months**. Weekend commits are 25.8%
of the range. Uncapped span hours sum to
2,583 (17.0 PM); that figure is a ceiling,
not labor.

The tag tree is a discarded Vite / React /
Supabase prototype. This estimate gives it
no reuse credit.

## Estimation Methodology & Assumptions

### What is estimated

Replacement cost of the **delivered product
at HEAD** for a conventional US team with
conventional tools. Development PM is
requirements through integration test.
Program dollars add product management and
design already named in the team table.
Sales, marketing, and ongoing operations
sit outside the build bid.

### Techniques

Three public pre-AI techniques, as the
runbook requires. Proprietary tools
(PRICE-S, SEER-SEM) stay out.

1. **COCOMO 81 Basic** and **COCOMO II.2000
   Post-Architecture** on production KSLOC.
2. **Function Point Analysis** (IFPUG 4.3
   weights, NESMA indicative and estimated
   as cross-checks). This counter is not
   IFPUG-certified.
3. **Putnam SLIM** software equation and
   the special-skills PM formula.

A bottom-up subsystem table then spends
the signed 420 PM across the tree so the
parametric bid has a work breakdown.

### Units that do not move

| Unit | Value |
|---|---|
| Person-month | 152 hours |
| COCOMO II A, B, C, D | 2.94, 0.91, 3.67, 0.28 |
| SLIM B above 70 KSLOC | 0.39 |
| Primary actual labor | 8 h × active days / 152 |

### Rates (modeled, 2026)

Sources checked 2026-12-19: KORE1 / A.Team
2026 hire-cost tables (senior fully loaded
cash $190k–$250k); Stripe Systems 2026
loaded senior $215k–$280k; agency senior
bill rates $150–$200/hour.

| Rate | $/PM | Implied annual | Use |
|---|---:|---:|---|
| Lean mid blended | 16,000 | $192k | sensitivity floor |
| **Base blended team** | **20,000** | **$240k** | **signed bid** |
| Senior loaded (runbook continuity) | 22,000 | $264k | sensitivity |
| Hub senior / staff mix | 26,000 | $312k | sensitivity ceiling |

The blended $20,000 sits between a
senior-heavy cash load and a staff-plus-QA
mix. A person-month is 152 hours, so
$20,000/PM is about $132/hour loaded.

The 2026-08-30 run used $22,000/PM senior.
This run uses a blended team rate because
the replacement crew is a team, and reports
$22,000 as sensitivity. The effort
multiplier does not move with the rate;
the dollar bid does.

### COCOMO II ratings (this run)

Replacement crew: competent senior team,
conventional tools, unconstrained
schedule. Personnel High. TEAM Nominal
(a team, not one mind). PCON Nominal.
SCED Nominal.

Scale factors:

| Driver | Rating | Value | Why this run |
|---|---|---:|---|
| PREC | Low | 4.96 | message-plane, one-table ledger |
| FLEX | Nominal | 3.04 | rebuild to a known product; RFC law still binds |
| RESL | High | 2.83 | architecture is in the delivered tree and docs |
| TEAM | Nominal | 3.29 | conventional multi-role team |
| PMAT | High | 3.12 | three test layers, clean-tree gates |
| **Sum** | | **17.24** | **E = 1.0824** |

Effort multipliers:

| Driver | Rating | Value | Why this run |
|---|---|---:|---|
| RELY | High | 1.10 | tenancy, write authorizer, secrets |
| DATA | Nominal | 1.00 | one ledger table; volume is ordinary |
| CPLX | High | 1.17 | concurrent ledger, graph FSM, JWT, HTTP grammar |
| RUSE | Nominal | 1.00 | no reuse credit for `tom-begins` |
| DOCU | High | 1.11 | root docs, specs, generated rooms |
| TIME | Nominal | 1.00 | no hard execution bound |
| STOR | Nominal | 1.00 | no tight memory bound |
| PVOL | Low | 0.87 | Deno + Postgres, pinned versions |
| ACAP | High | 0.85 | senior replacement analysts |
| PCAP | High | 0.88 | senior replacement programmers |
| PCON | Nominal | 1.00 | typical team continuity |
| APEX | Nominal | 1.00 | domain is learnable; product is specified by HEAD |
| PLEX | High | 0.91 | TypeScript, this stack |
| LTEX | High | 0.91 | TypeScript, this stack |
| TOOL | Nominal | 1.00 | conventional tools |
| SITE | Nominal | 1.00 | one site, possibly remote |
| SCED | Nominal | 1.00 | unconstrained replacement |
| **EAF** | | **0.7698** | product of the seventeen |

First-run ratings (TEAM Very High, PCON
Very High, SITE Very High, FLEX High,
RESL Nominal) described the actual
one-author history. Reusing them on this
Size yields 266 PM. That figure is the
low-case productivity, not the
conventional-team bid. EAF moved from
~0.536 to 0.770 because the crew changed,
and the write-down says so.

### Function-point surface (this run)

Boundary: this product, one origin, API +
web app as one application. ILFs are
user-recognizable groups. The ledger is
not an ILF. Version history is a RET of
the parent. Chat nests on six parents
count as one chat ILF and one set of
chat transactions.

**ILFs (16):** Organization; Identity
(PII, credentials, tokens, providers,
registration as RETs); Membership /
invitation (profile as RET); Idea; Idea
submission; Project; Project scores
(baseline and actual as RETs); Flow
(graph, tags, record bindings as RETs);
Work order; Record type; Record
attribute; Record instance; Objective
(revisions as RET); AI agent; Service
member; Chat message.

**EIF: 0.** `api/provider-models.ts` is a
catalog this repo maintains. Postmark and
Cloudflare are services, not logical
files the application reads as data.

**Transactions (unique elementary
processes):** 60 EI, 16 EO, 42 EQ.
Version routes drop out. Chat collapses
across parents. QUERY search routes and
derived reads (status, notification
stream, seated identity list, flow graph
assembly, work-order projection) count
as EO. Pages do not add transactions
the API already counted.

NESMA indicative = 35 × 16 = **560**.
NESMA estimated = 10×16 + 4×60 + 5×16 +
4×42 = **648**. Gap 15.7%, inside the
runbook's ~25% band.

Detailed UFP (Low/Average/High on ILF,
EI, EO; EQ held at Average): **692**.
VAF: fourteen GSCs sum to 53, VAF =
0.65 + 0.53 = **1.18**. AFP = 692 ×
1.18 = **817**. SLOC/UFP = 123,848 /
692 = **179**. Jones 3GL tables sit
around 50–80; this tree runs high
because FPA cannot see the ledger.

GSC ratings this run: data
communications 5, distributed data 2,
performance 4, heavily used
configuration 3, transaction rate 3,
online data entry 5, end-user
efficiency 4, online update 5, complex
processing 5, reusability 3,
installation ease 4, operational ease
4, multiple sites 2, facilitate change
4.

### Assumptions that bind the bid

1. HEAD production SLOC is Size. Tests,
   Markdown, and generated rooms stay
   out of KSLOC.
2. No reuse credit for `tom-begins`.
3. Personnel High. The bid is a
   replacement team.
4. Function points come from routes
   walked this run. The counter is not
   IFPUG-certified.
5. Actual labor is git author-dates.
   Idle is absence of commits.
6. Dollars are 2026 US loaded rates.
7. Development PM is requirements
   through integration test.
8. Boehm's calibration scatter was
   about ±20–30%. Reverse-estimating
   this architecture sits outside that
   set. The envelope is the
   uncertainty.
9. A conventional team rebuilds the
   product HEAD presents, including
   the suites and the operator
   scripts. It does not replay 7,178
   commits of discovery.

## Model outputs

All Size = 123.848 KSLOC. Dollars at
$20,000/PM unless noted.

### COCOMO 81 Basic

| Mode | PM | Tdev (mo) | Staff | Dollars |
|---|---:|---:|---:|---:|
| Organic | 378 | 23.8 | 15.9 | $7.56M |
| Semi-detached | 663 | 24.3 | 27.3 | $13.25M |
| Embedded | 1,169 | 24.0 | 48.8 | $23.38M |

Semi-detached remains the 1981
write-down mode: custom architecture,
high reliability, neither payroll CRUD
nor flight software.

### COCOMO II.2000

| Form | EAF | PM | Tdev (mo) | Staff | Dollars |
|---|---:|---:|---:|---:|---:|
| Nominal | 1.00 | 542 | 26.6 | 20.4 | $10.83M |
| **Adjusted (this run)** | **0.770** | **417** | **24.5** | **17.0** | **$8.34M** |
| First-run-like ratings | 0.536 | 266 | 20.8 | 12.8 | $5.33M |

### Putnam SLIM

Software equation with S in LOC, td in
years. Development PM = 12 × 0.39 ×
123.848 = **580 PM** (special skills,
above 70 KSLOC).

| Ck | 24 months PM | 30 months PM |
|---|---:|---:|
| 8,000 good | 2,783 | 1,140 |
| 10,040 supported | 1,408 | 577 |
| 11,000 excellent | 1,070 | 438 |

A 24-month SLIM row invents a crowd
for this Size. The 30-month excellent
row (438 PM) tracks COCOMO II
adjusted (417 PM). The 30-month
supported-org row (577 PM) tracks the
special-skills formula (580 PM).

### Function points to effort

| Conversion | PM | Dollars at $20k |
|---|---:|---:|
| Jones 8 FP / staff-month on AFP 817 | 102 | $2.04M |
| 16.5 hours/FP (US average) | 89 | $1.77M |
| 30 hours/FP (complex MIS) | 161 | $3.22M |

FPA is the floor, and a soft one: 179
SLOC/UFP says the ledger, the HTTP
grammar, and the canvas sit outside
the count. The bid does not sign the
FPA floor.

### Write-down

Sign **420 PM, $8.4M, 24 months**.
That is COCOMO II adjusted (417 PM)
rounded to the SLIM 30-month
excellent neighborhood, with a few
PM for program coordination already
inside a staffed team.

Envelope: low 290 PM (first-run-like
266 plus program), high 620 PM
(below COCOMO 81 semi-detached 663,
near SLIM special-skills 580).

## Subsystem-by-Subsystem Breakdown

Bottom-up spend of the signed **420
PM**. Shares follow Size, then move
PM toward the complexity drivers
above. Dollars at $20,000/PM.
QA automation sits with the suites.
Product and design sit in the last
rows so the 420 PM stays a delivery
total.

| Subsystem | What is in it | PM | Share | Cost |
|---|---|---:|---:|---:|
| Architecture, tenancy, HTTP law | request vessel, fence, RFC conditionals, one-origin boot contract | 28 | 6.7% | $560k |
| Ledger and storage | pair table, succession, hash tree, memory + Postgres backends, fence roles | 36 | 8.6% | $720k |
| Auth, session, mail | tokens, scrypt, invitations, sign-up, Postmark streams, throttle | 32 | 7.6% | $640k |
| Domain API | ideas, projects, flows, work orders, records, objectives, members | 48 | 11.4% | $960k |
| Derivation and search | document derive-*, QUERY judges, dashboard aggregates | 16 | 3.8% | $320k |
| Notifications | `pg_notify`, hub, SSE caps, page keeper | 12 | 2.9% | $240k |
| `shared/` | types, HTTP message, hashes, graph bodies | 18 | 4.3% | $360k |
| `client/` | verbs, session refresh, RequestContext, bell | 22 | 5.2% | $440k |
| Web app pages and CSS | 25 pages, presenters, design system, shell | 58 | 13.8% | $1.16M |
| Flow canvas | designer FSM, layout, interactions, stats heat map | 24 | 5.7% | $480k |
| `server/` | listener, seed, wipe, mail adapters, status | 14 | 3.3% | $280k |
| Operator scripts and image | `bin/`, Docker, compose, Render host step | 16 | 3.8% | $320k |
| Mock seed | two-org demo graph | 8 | 1.9% | $160k |
| Automated tests | 7,041 cases; memory, Postgres, browser | 56 | 13.3% | $1.12M |
| Documentation | root docs, specs, plans, generated rooms, TEST-PLAN | 18 | 4.3% | $360k |
| Product management | scope, acceptance, walk coordination | 8 | 1.9% | $160k |
| Product design | design system, canvas UX, page flows | 6 | 1.4% | $120k |
| **Total** | | **420** | **100%** | **$8.40M** |

The test suite is the second-largest
line after the web app. A
conventional team that shipped this
HEAD without those 7,041 cases would
miss the reliability bar the product
actually holds; the bid keeps them.

Documentation at 18 PM prices a
usable architecture, schema, API,
and test plan. It does not price
180k lines of historical plans as
if a replacement team would rewrite
that corpus line for line. DOCU
High on COCOMO already lifts the
parametric PM for the docs that
exist.

Non-coding overhead inside the 420
PM, gathered from the rows above:
architecture 28, tests 56,
operator/DevOps 16, product 8,
design 6, documentation 18. That is
132 PM, 31% of the bid, before
counting design that lives inside
page work.

## Traditional vs. Lean/AI-Assisted Comparison

Empirical labor on this history,
primary rule: **11.0 PM** over
**10.12 months**, one principal
author, AI in the loop, long active
days, 209 commit days.

| Delivery | Effort | Calendar | Cost | Notes |
|---|---:|---:|---:|---|
| Traditional conventional team (this bid) | 420 PM | 24 months | $8.4M | modeled |
| Traditional high-continuity seniors | 290 PM | 21 months | $5.2M | modeled low |
| This git history, primary labor | 11.0 PM | 10.1 months | n/a | empirical hours rule |
| Lean modern / AI-assisted rebuild (modeled) | 45–90 PM | 8–14 months | $0.9–2.2M | 4–7 seniors, AI pair, existing HEAD as spec |

Effort multiplier, base bid over
primary actual: **420 / 11.0 = 38×**.
Against uncapped span labor (17.0
PM): 25×. Schedule multiplier:
24 / 10.12 = **2.4×**. Check:
schedule× times estimated staff
(2.4 × 17 ≈ 41) sits near effort×.

The 38× is productivity of this
history against a conventional
replacement. It folds one author,
AI-in-the-loop, ceremony, idle
calendar, and long active days. It
is not hand-coding speed against
1981.

A lean AI-assisted rebuild that
starts from this HEAD as the spec
is a different job from the
discovery this history did. The
$0.9–2.2M band is modeled: 45–90
PM at $20,000–$24,000, a small
senior crew, generated tests
reviewed by humans, and the same
operator gates. It is context for
the traditional bid.

The 2026-08-30 run signed 29× on a
smaller tree. Size grew, and this
run rates a conventional team
rather than the one-author
history, so the multiplier rose.

## Estimated Ongoing Operating / Infrastructure Costs

Modeled from the runtime the repo
actually uses, at public list
prices checked 2026-12-19. These
are run-rate costs after delivery.
They are outside the $8.4M build
bid.

Production shape: one Render web
service (the architecture keeps a
single mint process), one Render
Postgres, Cloudflare on
`fusionangle.com` and
`fusionangle.ai`, Postmark for
sign-up, invitation, and password
reset. Local compose is Docker
Postgres 18.7 and costs the
operator's machine.

Render list (workspace + compute):
Hobby $0, Pro $25/month. Web
1c-2g $25, 2c-4g $85. Postgres
1c-2g $40, 1c-4g $55, storage
$0.30/GB. Postmark Basic $15 for
10,000 emails. Cloudflare Pro $25
per domain per month billed
monthly, $20 billed annually.
Custom domains on Render Pro: 15
included.

| Line | Small production | Growing production |
|---|---:|---:|
| Render Pro workspace | $25 | $25 |
| Web service | $25 (1c-2g) | $85 (2c-4g) |
| Postgres compute | $40 (1c-2g) | $55 (1c-4g) |
| Postgres storage | $3 (10 GB) | $9 (30 GB) |
| Postmark Basic | $15 | $55 (50k emails) |
| Cloudflare Pro × 2 apex domains | $50 | $50 |
| Domain registration (modeled) | $3 | $3 |
| **Monthly** | **~$161** | **~$282** |
| **Annual** | **~$1,900** | **~$3,400** |

A Hobby workspace with a 0.5c-512mb
web service and Basic Postgres can
run a demo near $40–$70/month and
is the wrong bar for
fusionangle.com. Bandwidth overage
on Pro is $0.15/GB after 25 GB.
PITR is 7 days on Pro.

People to keep the lights on, after
delivery, modeled: 0.3–0.5 FTE of a
senior operator for deploys, seed
hygiene, dependency pins, and the
walk. At the blended rate that is
about $6,000–$10,000 per month,
larger than the cloud bill. Cloud
cost stays small because the
process is one binary and one
database. The mint-process rule
caps horizontal web scale; growth
spend goes to a larger instance
and a larger Postgres, then to
read replicas if the product later
allows them.

Build-time CI (Chrome, Deno,
Docker) on a hosted runner is
modeled at $50–$200/month
depending on how often Layer 2
runs. That line is optional if the
operator runs gates locally.

## Sensitivity & Key Cost Drivers

What moves the bid.

| Driver | Down | Up |
|---|---|---|
| Size | drop mock-data and generated-adjacent app tooling; KSLOC toward 110 | count tests as Size; KSLOC toward 360 and the models break |
| Team ratings | reuse first-run TEAM/PCON Very High: ~266 PM | PMAT Nominal, CPLX Very High: PM well above 500 |
| Rate | $16,000/PM blended mid: 420 PM = $6.7M | $26,000/PM hub mix: 420 PM = $10.9M |
| Calendar | crush to 18 months: staff and defects rise | stretch to 30 months: cost holds, cash flow lengthens |
| Scope of "done" | product code only, thin tests: FPA floor ~160 PM | include rewriting 180k lines of plans: documentation PM doubles |
| Reuse | treat HEAD as a spec and generate from it (AI band) | forbid reading HEAD and rediscover the ledger |
| Reliability bar | demo-grade, memory backend only | multi-region mint, which this architecture currently refuses |
| FPA | certified count could move UFP ±20% | still a floor while SLOC/UFP stays near 180 |

Largest single movers on this
tree:

1. **Whether tests and operator
   gates are in the replacement.**
   They are 235k SLOC and three
   layers. Dropping them cuts the
   bid and ships a different
   product.
2. **Crew continuity.** TEAM and
   PCON from Very High to Nominal
   is most of the gap between 266
   PM and 417 PM.
3. **The ledger architecture.**
   CPLX High and PREC Low stay
   until a replacement stores
   documents some other way.
4. **Loaded rate.** ±30% on
   $/PM moves dollars and leaves
   PM unchanged.
5. **Canvas and records.** Those
   two surfaces concentrate
   frontend and domain PM; a
   thinner product without them
   is a different estimate.

Boehm scatter of ±25% on the 417
PM COCOMO II point is about
313–521 PM, $6.3M–$10.4M at the
base rate. The signed envelope
($5.2M–$13.4M) is wider because
this architecture sits outside
the calibration set.

## Appendix A: measurement commands

```sh
git fetch origin master
git rev-parse HEAD origin/master tom-begins
git log -1 --format='%H %aI %an %s' HEAD
git log tom-begins..HEAD --format='%an' | sort | uniq -c | sort -nr
git rev-list --count tom-begins..HEAD
git merge-base --is-ancestor tom-begins HEAD

cloc --version
cloc --vcs git --exclude-dir=node_modules,.worktrees --timeout 0
cloc --vcs git api
cloc --vcs git client
cloc --vcs git server
cloc --vcs git shared
cloc --vcs git --exclude-dir=api-documentation web-app
cloc --vcs git bin
cloc --vcs git --timeout 0 tests
cloc --vcs git web-app/api-documentation
cloc --vcs git docs

# routes and verbs: import api/routes.ts and
# offeredVerbs from api/route-surface.ts
```

Labor: author-dates on
`tom-begins..HEAD`, bucketed by
local calendar date; primary PM =
8 × active days on/after
2026-02-14 / 152.

COCOMO II:

```
E  = 0.91 + 0.01 × 17.24 = 1.0824
PM = 2.94 × 123.848^1.0824 × 0.7698
T  = 3.67 × PM^(0.28 + 0.2×(1.0824-0.91))
```

## Appendix B: sources

- Boehm, B. W. *Software
  Engineering Economics.*
  Prentice-Hall, 1981.
- Boehm et al. *Software Cost
  Estimation with COCOMO II.*
  Prentice-Hall, 2000.
- Albrecht, A. J. Measuring
  Application Development
  Productivity. IBM, 1979.
- IFPUG Counting Practices
  Manual 4.3.
- Putnam, L. H.; Putnam and
  Myers, *Measures for
  Excellence*, 1992.
- Jones, C. Industry
  productivity (~8 FP /
  staff-month, ~16.5 hours/FP).
- KORE1, Cost to Hire a Software
  Developer (2026).
- A.Team, senior fullstack rates
  and contractor vs FTE TCO
  (2026).
- Stripe Systems, 2026 Global
  Engineering Rate Benchmark.
- Render pricing page, fetched
  2026-12-19.
- Postmark pricing, 2026 list.
- Cloudflare plans, December
  2026.
