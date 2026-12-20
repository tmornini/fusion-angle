# Fusion Angle — Test Plan

> **Encoding:** `- [ ]` = pending (not yet executed). Run outcomes are recorded as words in the Summary (PASS / FAIL / BLOCKED / DEFERRED / DRIFT), not by flipping the checkbox. Optional inline annotation: `- [FAIL]` with a note for a failed case.

## The walk

Three layers verify this product. Two are gates. The third
is exploration, and nothing rides on its result.

| Layer | Command | Standing |
|---|---|---|
| 1 | `./bin/test validate` | Gate: before `--no-ff`, after one commit per feature. Per commit: `./bin/test validate --syntax` |
| 2 | `./bin/test validate browser` | Gate: before a build, a deploy, or a walk; `./bin/deploy --local` enforces it |
| 3 | `./bin/deploy --local 8080 --postgres mock-data` then the walk | Exploration |

**A browser observation changes product only through a red
test at Layer 1 or Layer 2.** The walk finds; the test
proves. A product commit may cite a mitigation stub only
when that stub's `Reproduced by` names a red test. The
ruling is not evidence; the red test is.

### Invocation

Use a fresh local Postgres via Docker. Do not set
`FA_POSTGRES_OWNER_URL`, `FA_POSTGRES_API_URL`,
`FA_JWT_HMAC_SIGNING_KEY`, or `FA_PORT` by hand —
`./bin/deploy --local` mints them.

The walk runs in the checkout under test. If another
checkout holds 8080, deploy on a free port; every
`localhost:8080` below reads as that port.

The browser layer is the **browser-use** plugin (MCP
`browser-use`, or CLI `browser-use`). If that plugin is not
connected and the CLI is not on PATH, **refuse the run.** Do
not fall back to Claude-in-Chrome, chrome-devtools MCP, or
source-only workarounds. Canvas gestures, the CSS viewport,
skeletons, reduced-motion, and the two-jar SV cases need a
compositor mouse and a real CSS viewport.

One macOS approval sheet appears per browser-use daemon
connection. Answer it, or run `browser-use mac-approve`
first. A 45-second silence fails the walk before it starts,
not mid-walk.

### The master's steps

1. **A1** `./bin/build` from a clean tree, then **A2**
   inventory the artifact.
2. **A3** `./bin/deploy --local 8080 --postgres mock-data`.
   Deploy runs Layer 1, `./bin/test postgres` (AT4), and
   `./bin/test browser` (AT5) before it serves. Red
   anywhere aborts the walk — no explorer is
   dispatched. Launch A3 as the harness's own
   background task. The task's command is
   `./bin/deploy --local 8080 --postgres mock-data`
   and nothing else: no `&`, `nohup`, `setsid`,
   `disown`, pid file, or wrapper that returns
   before deploy does. Read the seed reveal from
   the task's output; it is shown once. Record
   the task id in the master's notes. A launch
   that backgrounds deploy ends the harness task
   at once, leaves deploy reparented and parked,
   and leaves J1 nothing to stop. A3 **is** SV1.
3. Dispatch explorers until every case from **A4**
   through the end of `## SV` except **K8** has a
   scored line in the checkpoint
   `/tmp/fusion-angle-walk-${SHA}.txt` (create it
   empty before the first explorer). A1–A3 are the
   master's — they run before the origin exists.
   Do not wait for the operator between explorers.
   A return with missing IDs is not the end of the
   walk: dispatch the next explorer immediately
   with the remaining IDs, same origin, same garden
   (do not re-seed; do not repeat Setup unless the
   checkpoint has no lines yet). One explorer's
   context limit is not a BLOCKED mass. A
   `STOPPED-AT SETUP` line ends the walk: the display
   cannot hold 1280×800. Tell the operator and dispatch
   no successor; a new walk starts from an empty
   checkpoint.
4. When the checkpoint is complete, write the
   summary (`## Summary Format`) and one stub per
   FAIL cluster. A `RIG override left` or
   `RIG window left` line is a rig defect; name it
   in the summary. Do not summarize an incomplete
   checkpoint.
5. Run **K8** (restart through owned deploy tasks —
   explorers have returned), then **J1–J3**. J1
   stops the `./bin/deploy` task K8's restore launched.
   Wait for `Removed` before any relaunch.

The master does not drive the product and does not
patch. The master does not invent deploy scripts;
`./bin/deploy --local` is the origin.

### Bookmark tags

Two annotated git tags bookmark the last closed
cycles. Read them with `git rev-parse --verify NAME`.

`last-successful-test-plan` names the commit of the
last Layer 3 walk cycle that closed with zero FAIL.
`last-audit-remediation` names the commit that closed
the last doctrine-audit remediation; see
[AUDIT-PLAN.md](AUDIT-PLAN.md).

Move `last-successful-test-plan` only after a complete
checkpoint whose summary records zero FAIL. Tag the
walked SHA. When that close lands as a merge, tag the
merge. Recreate the annotated tag:

```
git tag -d last-successful-test-plan
git tag -a last-successful-test-plan SHA \
    -m "Walk of SHA: zero FAIL"
```

The tags are local bookmarks. A published tag moves
only with the operator's announced rewrite of that
name.

### The explorer prompt

Copy this verbatim, substituting the seed reveal's sign-ins.

```
Go to Medium Church!

Then read AGENTS.md at
/Users/tmornini/code/fusion-angle/AGENTS.md in full.

You are the explorer for the Fusion Angle TEST-PLAN walk.

Origin: http://localhost:8080
Admin: {admin_username} / {admin_password}
{the seed reveal's other sign-ins}

Read TEST-PLAN.md from `## The walk` to the end.

Checkpoint: /tmp/fusion-angle-walk-{SHA}.txt
Append each scored line immediately. If the file
already has lines, you are a successor: do not
repeat Setup; do not clear cookies; start at the
first ID after the last scored line that the
master listed as remaining. The garden is live.

Your IDs: every case from **A4** through the end
of `## SV` that is not yet in the checkpoint, in
document order — unless the master listed a
remaining subset; then that subset is the whole
job. A1–A3 are the master's. Skip K8 (the master
runs it after explorers return) and J (teardown).

Refuse if browser-use is not available. Do not fall back
to Claude-in-Chrome or chrome-devtools MCP.

Setup, once: clear this origin's cookies with
`Storage.clearDataForOrigin` (`storageTypes: 'cookies'`);
open one tab and `activate_tab` it. That tab stays
visible for the whole walk.
Send it `Emulation.clearDeviceMetricsOverride`:
the walk sets no default override, and an earlier
rig may have left one. Leave Chrome out of
fullscreen: `Browser.getWindowForTarget` then
`Browser.setWindowBounds` with `windowState`
"normal" and `top` at least 80 so the page sits
below the macOS menu bar. Then size the window,
not the page. Read `window.innerWidth` and
`window.innerHeight`, read
`Browser.getWindowBounds` for the window
`Browser.getWindowForTarget` named, and take
bounds minus inner, width and height, as the
chrome delta. Append `RIG delta WxH` to the
checkpoint, W and H being the delta: teardown,
yours or a successor's, reads it there.
`Browser.setWindowBounds` to 1280 plus the delta
wide and 800 plus the delta high, then read the
inner size again. It must be exactly 1280×800. If
it is not, the display cannot hold the walk:
append `STOPPED-AT SETUP: viewport WxH` to the
checkpoint and return. Never fall back to an
override or a smaller size. A case that names
another size a window can reach sets the window to
it with the same arithmetic and puts 1280×800
back before the next case. Only the cases
`### Mobile Responsive` names set an override, and
each ends with `Emulation.clearDeviceMetricsOverride`
(I11 through I15 once, after I15). A second cookie
jar opens its own window: give it the same
normal-state and sizing steps before its first
gesture. If that window's delta differs from the
checkpoint's, append it as `RIG delta WxH {case}`
and use it for that window. Confirm those bounds
before the first gesture. A click at the top-left
of a fullscreen or flush window is the Apple
menu; the next click opens About This Mac.
Open a second tab of the same context only where a
same-jar case needs one (SV8, SV8b, SV9). For a
second identity (SV6, SV7, SV10) mint a second cookie
jar with
`Target.createBrowserContext` then
`Target.createTarget` (`browserContextId` set,
`url` `about:blank`) and `Target.attachToTarget`
(`flatten: true`) — the same sequence
`tests/browser/fixtures.ts` `newPage()` uses. `new_tab()` is the same jar.
One Chrome is required, not a BLOCKED reason.
BLOCKED only if `createBrowserContext` itself
fails. Activate whichever tab you are driving;
confirm `document.visibilityState === 'visible'`
before every gesture and every timing assertion.
Another tab of the same window is hidden while you
drive this one; a second jar's own window may still
report `visible`. Either way the page catches up with
no reload: a shown tab holds a notification stream
and repaints within about a second of a write in any
tab or jar, and a hidden tab holds none and reads once
when it is shown again.

Drive with compositor mouse and CDP key events. Never
`js()` fetch the API — the bearer is memory-only; read
the network log. Sign-ins are throttled to 5 per 60 s
per client: pace them, and a 429 inside that window is
the product working, not a FAIL.

Do not patch. Do not re-seed. Do not retry the plan.

Drive every remaining case whose PASS line is a
click, type, navigation, dialog, list, hash, or
network-log read. Those can pass. Do not score
them BLOCKED for "not driven", "not executed",
"session capacity", "this pass", or "skipped".

Named driver-limit cases (### Driving notes:
Shift-drag, F17 off-canvas, F37b hidden tab,
list-drag hysteresis, slider-drag, I21 without
the Fetch pause): one attempt. If the compositor
does not deliver, BLOCKED naming the attempt,
then move on. Do not grind or retry overnight.
Later cases that share that exact limit score
BLOCKED or DEFERRED from that attempt — do not
re-drive the undeliverable gesture.

If context is tight: stop after the last fully
driven case. Write STOPPED-AT {ID} to the
checkpoint. Leave later IDs unlisted. The master
will dispatch a successor. Never invent BLOCKED
rows to look finished.

Before you return, finished or stopped, check every
target you drove and every other page target on this
origin (`Target.getTargets`), whoever opened it. For
each, read `window.innerWidth`, `window.innerHeight`,
and that target's window bounds. Inner plus the
checkpoint's `RIG delta` (that window's own, where the
checkpoint holds one for it) must equal the bounds.
Where it does not, an override is still live: send
`Emulation.clearDeviceMetricsOverride`, read again,
and append `RIG override left on {case}`, naming the
last case that set an override. Then, for each target
you drove, inner must read 1280×800. Where it does
not, a case left the window at another size: set it
back with Setup's arithmetic and append
`RIG window left at WxH`, W and H being what it read.
Append `RIG viewport clean` only when every target
passed each check at its first read.

Score from ### Scoring. FAIL only when you drove
the step and the product disagreed, and the
disagree is not already decided by a green Pin.
A missed compositor gesture you attempted, a
hidden tab, a missing prerequisite, or a green
pin for the unobserved half is BLOCKED or
DEFERRED — never FAIL. DRIFT when the product
matches a pin and the document is wrong.

Return one line per driven case:
ID PASS|FAIL|BLOCKED|DEFERRED|DRIFT — one-line note.
```

### Driving notes

These are product-true. A case that needs one names it; do
not repeat the note in every case.

- The canvas `<svg>` is replaced on every commit — query it
  fresh before each gesture.
- There is no `dblclick` listener: send two pointerdowns on
  one element id inside `DBLCLICK_MS` (400).
  F13 alone sends both presses to one point read
  before the first, as a person does: under an open
  panel the first release centres the node, so a
  re-read would chase it.
- Chords carry the browser's `key`; Shift uppercases it.
- `.focus()` selects the way Tab does; `.click()` selects
  nothing.
- F56: no canvas click before Space.
- List-row drags are pointer capture on `.drag-handle`.
- Probe for the skeleton before fetches settle.
  I21: `Fetch.enable` pause on
  `*://localhost:*/api/organizations/*` (never
  `/api/authentication/*`) before the navigation;
  do not `wait_for_load`. On the first
  `Fetch.requestPaused`, query `.skeleton-card`
  or `.skeleton-grid`, then continue every paused
  request and `Fetch.disable`. A miss without the
  pause is BLOCKED. A miss with the pause in
  place is FAIL of the exploratory half.
  I22 also enables `Fetch` before its navigation, on
  its own narrower pattern, and answers the first of
  its two paused GETs, `loadInto`'s, with a 500,
  continuing the header stats GET.
- Reduced motion is `Emulation.setEmulatedMedia`.
- List pages wait on the card count — never screenshot
  early.
- Authentication is throttled to five hits per 60 seconds
  per client, counting `authorize` and `token` together.
- Never click the macOS Apple menu (screen top-left).
  `#sidebar-toggle` (the brand is collapse/expand, not
  home), `#mobile-sidebar-open`, landing `.navbar-logo`,
  and `#mobile-menu-toggle` sit in that corner. A
  screenshot-xy click there, when Chrome is fullscreen
  or flush with the menu bar, opens the Apple menu;
  the next click opens About This Mac. Confirm
  `windowState` is `normal` and `top` ≥ 80, then drive
  those controls by selector (CDP box-model at the
  element's center). The first click after a reload
  only focuses the window (TODO.md); that focusing
  click is the viewport center, then the intended
  control once.
- Shift-drag (AA32/F19/F23): press at the center of
  the port circle's bounding box (`[data-connect-port]`),
  never an eyeballed node edge; verify with
  `elementFromPoint` first. A miss is a body-drag or
  marquee, not Shift. The camera holds from press to
  release, so a drop point read before the press stays
  true. If Shift is not delivered, the preview layer's
  text reads "New State" (a ghost card), not the edge
  bezier; a release off a node, more than 20 canvas
  units (`MIN_DRAG_DISTANCE`) from the source node's
  right-edge midpoint, then emits add-node, one over a
  node adds nothing. Record BLOCKED naming that.
  Every Shift key event, down and up, carries `key`
  `Shift`, code `ShiftLeft`, vk 16, modifiers 0, as
  the Layer 2 pins send it (a keydown's modifiers do
  not matter to the page; a keyUp must carry 0,
  because the page reads that event's `shiftKey`):
  the page ignores a key event whose `key` is not
  `Shift`, so a dropped keyUp leaves Shift held until
  a later Shift keyUp or a reload.
  Layer 1 and Layer 2 pins decide add-edge. One
  sequence that delivers under the CDP driver is the
  one 'Shift held mid port-drag commits an edge and
  adds no node (F23)' sends: `mousePressed` on the
  port, one or more `mouseMoved` with `buttons: 1`,
  Shift `rawKeyDown`, then `mouseMoved` and
  `mouseReleased` over the target node, each with
  modifiers 8. A real user who holds Shift from the
  press gets the edge too: the Layer 2 pin 'a shift
  drag from a port onto a node commits an edge'
  (`tests/browser/canvas-gestures.test.ts`) holds
  Shift from the press — `rawKeyDown` Shift,
  `mousePressed` with modifiers 8, eight `mouseMoved`
  with `buttons: 1` and modifiers 8, `mouseReleased`
  with modifiers 8 — and is green. A Shift-first
  drive that leaves a degenerate preview and no edge
  is the driver's: record BLOCKED with its event
  list, and drive the press-first sequence as the
  second attempt. F23 starts
  from a reload, and a preview read of it that is not
  what its case says is FAIL if its listener's record
  up to it is exactly the inputs sent, in order, and
  BLOCKED, naming the driver and the first difference,
  if not (F23 names the reads and the record).
- AA33/AA34: DEFERRED on AA32 when AA32's stray
  "New State" nodes re-flow the graph and a
  double-click misses Data Capture.
- F37b: confirm tab A is the active tab and
  `document.visibilityState === 'visible'` before
  the port-drag. Driving a hidden tab is BLOCKED,
  not FAIL.
- WB11/WB16: one explorer's turn. The transition no
  longer navigates: the page stays on the workbox
  document, so arm the network read on it by either
  (a) CDP `Network` enabled on that target before
  `submit`, or (b)
  `performance.getEntriesByType('resource')` read on
  the same document after the "Transition complete"
  toast. Arming (a) records only requests issued
  after it is enabled. Reading (b) sees the whole
  document buffer; it witnesses URL and status only,
  and the Layer 1 pins decide the body and
  `If-Match`. `js()` fetch of the API is not a read:
  the bearer is memory-only. Witness the pair once,
  in this order: a claimed-by-me work order open in
  the box (a live create birth-claims, binds, and
  opens it there; or press Claim first),
  fill, arm the read, click `submit`. One attempt.
  Append WB16's line after WB15's, out of document
  order, holding the witnessed read until then; a
  resume at the first ID after the last scored line
  must not skip WB12 through WB15. The Layer 1 pins
  decide the instance-shape body and If-Match. The
  live network-log read is the exploratory half.
- Canvas `viewBox`: read `svg.getAttribute('viewBox')`,
  never `clientWidth` / `clientHeight`. 1102×549 is the
  wrap's pixel size, not a camera value.
- F29 empty-canvas click: close the properties panel
  first. An open panel's close restores the F14 saved
  viewBox — that is not this case.
- Compositor gestures (double-click as two
  pointerdowns on one element id inside
  `DBLCLICK_MS`, body-drag, port-drag, `.drag-handle`
  pointer capture, `input[type=range]` drag): if the
  driver does not deliver the gesture, record BLOCKED
  naming that. Do not FAIL. Layer 1 and Layer 2 pins
  decide the covenant. E11 (projects list-drag)
  PASSed on the second 09-02 walk — the driver *can*
  drag lists; a miss on D36 or K6 is still BLOCKED
  this walk, not a missing product.
- C2b: the shell half reads a seeded password and runs
  curls; an agent's permission classifier may refuse it.
  One attempt; on refusal score BLOCKED naming the
  classifier — the guided-start pins decide the lines.
- D37: drive with two or more compositor
  `pointermove`s across a neighbour midpoint during a
  D36-style ideas-list drag. The drop indicator is an
  unclassed inline `div`; do not grind a class or a
  tighter step. If the live flip is not witnessed,
  BLOCKED naming the unclassed indicator. The two
  `dropIndex` pins decide the 8px band.
- F12: after the pan-mode node drag, Space toggles
  pan off (Layer 2 pin). The double-click half
  retargets the same node id; landing on Archive or
  missing `#prop-node-name` is BLOCKED targeting, not
  FAIL. Create/Archive panels have no
  `#prop-node-name`.
- F17: F12/F14 leave Auto Fit off and the camera
  elsewhere. Create is min-x. If Create's
  `transform` is outside the viewBox, Auto Fit on or
  pan until it is inside, then drag. Dragging an
  off-canvas node is BLOCKED, not FAIL.
- F57a: Enter opens the focused node's panel; Space
  toggles pan. Do not score F57a FAIL for Space
  toggling pan — that is F12's covenant.
- D32a: assert `.idea-actions-slot` only. Buttons
  inside a closed `dialog` (including
  `data-idea-action="send-back-confirm"`) are not the
  header.
- K13: drag `.baseline-slider` *inside* the
  `.project-objective-row` whose name cell is the
  objective. Do not query a bare
  `input[type=range]` — at 1280×800 the rows are a
  140/110/1fr grid; identical y means the same
  element was hit twice.
- F70: if the Industry row is not in the open
  panel, DEFERRED on F69.
- R14: create a work order on Customer Onboarding
  from the Workbox. The create binds a fresh, empty
  Customer Profile instance and birth-claims, so the
  work order box opens it bound and claimed by me at
  Data Capture. The box has no instance picker; do
  not invent one. `eOlNZpGQfmCdpSFWXGkzFQ` stays
  unbound. Seeded bound WO01 is already Archive; the
  five seeded work orders waiting at Data Capture or
  Review are bound, each to an empty instance.
  A value-bearing transition while unbound is 400,
  not 409; 409 is rebind. Opening does not claim.
- R16: PASS if the Instances section lists at least
  one instance with id + readable values. `Acme Corp`
  and `Walk Co B` are both this walk's instance.
- R21: four identity/org halves. Auth is 5 per 60 s.
  If Wayne halves are not driven, BLOCKED, not FAIL.
- AA9: click `.strength-chip` buttons with
  `data-strength`. Layer 2 pin
  tests/browser/member-strengths.test.ts
  'chip toggles persist on save and reload (AA9)'
  decides the save. If the chips do not toggle,
  record BLOCKED naming that. Do not FAIL.
- WB11: from a claimed-by-me work order open in the
  box (a live create on Customer Onboarding
  birth-claims, binds a fresh instance, and opens it
  there; or press Claim first), fill,
  submit. Opening inspects; bind is gone. Layer 2 pin
  tests/browser/workbox-transition.test.ts
  'fill and submit moves the box to my next work
  (WB11)' creates through the page, fills, and
  submits; it decides the box opens the next work
  order, never this one. One attempt. WB16's read is
  armed before this `submit`, in the same turn
  (Driving notes, WB11/WB16).
- WB19a/WB19b: drive while the bound WO is still
  Active, before WB14. If WB14 already archived it,
  DEFERRED on WB14, not FAIL. Layer 1 pins decide
  the 412. The live re-GET, conflict notice, and
  no-auto-retry half is exploratory. WB19 history
  remains readable after archive. The instance
  `Edit` (`[data-action="edit-instance"]`) sits
  below the fold at 1280×800. `scrollIntoView` it
  (`block: "center"`), then click that button —
  never the record-type header Edit, which opens
  the type form. A targeting miss is BLOCKED, not FAIL.
- SV6/SV7/SV10: a second cookie jar is
  `Target.createBrowserContext` then
  `Target.createTarget` with that
  `browserContextId` (Layer 2
  `tests/browser/fixtures.ts` `newPage()`).
  `new_tab()` is the same jar (SV8). One Chrome
  is required, not a BLOCKED reason. BLOCKED only
  if `createBrowserContext` itself fails. SV7
  DEFERRED on SV6; two tabs of one jar is SV8b,
  not SV7. SV10 is a real case: context B repaints
  with context A's write once B is shown, with no
  navigation.
- Native `<select>` (AA7a, G14a, G24b — the AI Model
  pulldown, `#ai-model`): on macOS its open menu is
  an OS menu the compositor neither paints nor
  drives, so arrow keys sent to it move nothing.
  Never click the select and never send ArrowUp or
  ArrowDown to it. Focus it by selector
  (`.focus()`), then send one printable key as CDP
  `Input.dispatchKeyEvent` `keyDown` with `key` and
  `text` set, then `keyUp`: typeahead on a closed
  select commits the first option whose label starts
  with that letter and fires `input` and `change`.
  `g` selects GPT-5.5 (`EurcZoFcUOmQiKURwJQvJQ`) from
  the placeholder and from Claude Sonnet 4.6. Read
  `#ai-model`'s `value` to confirm. If it did not
  change, set it with `js()` — `value` to the id,
  then dispatch a bubbling `change` — which is not
  an API fetch. If a menu is already open, click
  outside it; never send Escape, which cancels the
  edit in the member panel once no dialog takes it
  first.

### Scoring

| Outcome | Meaning |
|---|---|
| PASS | the PASS line was observed |
| FAIL | the step was driven and the product disagreed with the PASS line, and no green Layer 1/2 pin already decides that observation — a finding, not a verdict |
| BLOCKED | a step was attempted and could not be performed (driver or environment), or the compositor did not deliver the gesture a green pin already decides; the reason names the attempt |
| DEFERRED | a prerequisite case did not produce what this case needs |
| DRIFT | passes in substance; the document or the UI text disagrees — the document changes |

A case whose `Pin:` names a Layer 1 or Layer 2 test
for the unobserved half scores BLOCKED or DEFERRED,
never FAIL. FAIL is only for an *exploratory* half
the explorer actually drove, or for a pin that is
itself red. The walk still gates nothing; this rule
exists so FAIL can reach zero without lying.

Walk-specific: an F23 preview read that is not what
its case says scores FAIL if its listener's record
up to it is exactly the inputs sent, in order, and
BLOCKED, naming the driver and the first difference,
if not. AA33/AA34 score DEFERRED on AA32 when stray
nodes block targeting.
F12's double-click miss after a pan-drag, F17
off-canvas body-drag, F37b port-drag (hidden tab
or otherwise), D36/D37/K6 list-drag, K13–K15
slider-drag: BLOCKED when the gesture was not
delivered. Layer 1/2 pins decide the math.
F70 without an Industry row: DEFERRED on F69.
K14/K15 when K13 did not dirty a slider: DEFERRED
on K13.
R21 Wayne halves not driven: BLOCKED naming
throttle or time, not FAIL. The Stark default-ACL
half may still PASS.
R16 leftover `Walk Co B`: PASS (the instance is
present). Missing Instances section: FAIL of the
exploratory half (no Layer 1 pin renders the live
Customer Profile list).
WB19a/WB19b when the bound WO is already archived:
DEFERRED on WB14. Layer 1 pins decide the 412.
I21 skeleton miss without the Fetch pause:
BLOCKED naming that. A miss with the pause in
place is FAIL of the exploratory half.
I22 with the 500 fulfilled: a missing error state,
message, focus, or card replacement, or a retry whose
GET does not answer 200 (read once the cards replace
the error state), is FAIL of the exploratory half.
BLOCKED only if `Fetch` itself refuses.
F13's one-point double-click, both presses less than
`DBLCLICK_MS` apart: its Layer 2 pin decides it, so a
pair after which the panel is closed or names another
node is BLOCKED, naming the driver, unless that pin is
red. Anything but exactly two presses that close is
BLOCKED, naming the driver, whatever the second press
hit.
SV7 when SV6 did not produce a second jar:
DEFERRED on SV6, not FAIL. Two tabs of one jar
is SV8b.

Skip, session capacity, and "not driven" are not
BLOCKED. They are an incomplete walk. The master
dispatches the next explorer. BLOCKED is allowed
for a driver limit that was attempted: with no gate
riding on the walk, an honest BLOCKED costs nothing
and a dishonest FAIL costs a day. A durable limit
earns the case a one-line driving note, added by
the master. Do not spend the night re-attempting a
limit that note already names.

## Summary

| Section | Tests |
|---|--:|
| AT. Automated Test Suite | 5 |
| A. Build & Setup | 5 |
| AA. Data Entry Workflow | 46 |
| B. Entry Pages | 38 |
| C. Core: Dashboard | 9 |
| D. Core: Ideas Workflow | 45 |
| E. Core: Projects | 18 |
| F. Tools | 76 |
| F2. Workbox | 52 |
| FS. Flow Statistics | 9 |
| G. Admin Pages | 48 |
| H. Reference & System | 2 |
| I. Cross-Cutting Concerns | 27 |
| K. Objectives & Scoring | 31 |
| R. Records | 32 |
| J. Teardown | 3 |
| SV. Server (Deno + Postgres) | 9 |
| **Total** | **455** |

A3 **is** SV1 — counted once, in A. The explorer
skips SV1. F is 76 (F1–F78 less F4–F6 and F41–F44,
plus F37a, F37b, F38a, F38b, F57a).

### Combined Totals (CLI + Browser)

The per-section table above counts 455 distinct
TEST-PLAN cases (A3 is SV1; not counted twice). The
CLI count is what the most recent `./bin/test` (AT2)
printed: the summary line of each of its two passes,
the main `tests/*.test.ts` suite and the
`tests/tz/*.test.ts` timezone suite. The main suite
ignores one live-Postgres placeholder in each of the
sixteen files `bin/test-postgres` names: each pg file
skips while its login URL is unset,
`FA_POSTGRES_OWNER_URL`, `FA_POSTGRES_API_URL`, or
`FA_POSTGRES_ROOT_URL`, and the memory run unsets all
three. AT4 runs those files against its own Postgres;
read their list there. The browser count is the summary line
`./bin/test browser` (AT5) printed. No count is pinned
here: each grows as tests land, so read it from the
run. Update the case count when a case is added or
removed.

The five outcomes are defined once, in `## The walk`'s
`### Scoring`. `pending` is the sixth and is not an
outcome: it is the default `- [ ]`, not yet executed.

---

## AT. Automated Test Suite

AT1–AT3 are Layer 1, the one `./bin/test validate`
deploy runs first. AT5 is Layer 2's browser
suite. AT4 is `./bin/test postgres`, which owns
its own Docker Postgres, not the walk DB.
Layer 3 runs all five through `./bin/deploy --local`;
the walk never invokes them separately. Abort on
any AT red.

Every form of `./bin/test` and `./bin/deploy` refuses a
working tree that is not clean before it runs anything
(only `--help` and a usage error answer on any tree), so
AT2 to AT5 run on a committed SHA. AT1 as written is a
bare `deno check`, which asks nothing of the tree;
`./bin/test check` is its form that refuses one. A step
that passed on a clean SHA does not run again for that
SHA: AT2, AT3's lint and API documentation check, AT4,
and AT5 replay what they printed, between
`sha-result-cache: replaying <step>, which passed at
<time> on <sha>` and `sha-result-cache: replayed <step>;
nothing ran` on stderr. AT1 and AT3's schema check
always run. The master session's ruling, on the
operator's behalf: a replay of a pass recorded on the
same clean SHA is that SHA's result, and the entry
passes. To run an entry for real, remove that SHA's
directory under the cache root,
`/tmp/fusion-angle-sha-result-cache/<sha>` or the same
under `FA_SHA_RESULT_CACHE_ROOT`.

- [ ] **AT1** Run `deno check --frozen api client shared
  server tests web-app`. PASS: exits 0; no diagnostics emitted.
  Pin: exploratory — the command is its own witness
- [ ] **AT2** Run `./bin/test`. It runs the main
  `Deno.test` suite, written against `@std/assert`, as
  `TZ=UTC deno test --frozen --no-check --sanitize-ops
  --sanitize-resources` with the named permissions
  (`--allow-run` names each program a test spawns) and
  four preloads — the HMAC key, the `localStorage` stub,
  the `sessionStorage` stub, the per-worker prefix on
  `BroadcastChannel` and `navigator.locks` names — then
  `--parallel tests/*.test.ts`; then the timezone suite,
  the same command under `TZ=Pacific/Honolulu` on
  `tests/tz/*.test.ts`. Each pass runs four files at a
  time unless `DENO_JOBS` names another positive count,
  and both run under a `TMPDIR` of the run's own,
  `fusion-memory.XXXXXX`, which the run removes as it
  ends. PASS: exits 0, and each pass's summary line
  reads `ok | N passed | 0 failed`, the main suite's
  with `| M ignored`: the live-Postgres placeholders,
  one in each of the sixteen files `bin/test-postgres`
  names. Each pg file skips while its login URL is unset,
  `FA_POSTGRES_OWNER_URL`, `FA_POSTGRES_API_URL`, or
  `FA_POSTGRES_ROOT_URL`, and the memory run unsets all
  three. Read N and M from that line.
  Pin: exploratory — the command is its own witness
- [ ] **AT3** Run `./bin/test validate`. PASS: exits 0.
  It composes five steps, each also a form of its own:
  `./bin/test check` (AT1's `deno check --frozen api
  client shared server tests web-app`), `./bin/test
  memory` (AT2), `./bin/test lint`, `./bin/test schema`
  (`./bin/generate-schema-svg --check`, the SCHEMA.svg
  drift gate), and `./bin/test api-docs`
  (`./bin/generate-api-documentation --check`, the API
  documentation drift gate: catalog, samples, grid). The
  lint fails on a line over 78 characters in `api/`,
  `client/`, `web-app/`, `tests/`, `shared/`, and
  `server/` `*.ts|html|css` (`web-app/app/compose.ts`
  exempt) and in each script and config file `run_lint`
  in `bin/test` names, printing `FILE:LINE: N chars`;
  on the `org` abbreviation in an identifier under those
  six directories, printing `FILE:LINE:` (use
  `organization`); on the retired storage-tier
  vocabulary; on a whole-plane `messagePairs.getAll(`
  under `api/`; on a deferral phrase, in any letter
  case (`later work`,
  `(later)`, `not built`, `coming soon`, `later
  session`, `will be added when`) on a line of a root
  `*.md` other than TODO.md and this file, unless the
  line names TODO.md; on a `## Later work` heading in
  ARCHITECTURE.md, or other than one `## KNOWN seams`
  there or one `## Current` in TODO.md;
  and on a `tests/…` path this file cites that does not
  exist.
  Pin: exploratory — the command is its own witness
- [ ] **AT4** Run `./bin/test postgres`. It
  owns its own Docker Postgres, not the
  walk DB, under a compose project of its
  own. The suite creates and drops
  its own `fa_test_*` schema. It runs
  `TZ=UTC deno test --frozen --no-check
  --sanitize-ops --sanitize-resources`, one file at a
  time, over the sixteen files `bin/test-postgres`
  names, every `tests/pg-*.test.ts` and
  `tests/schema-lifecycle.test.ts`, the fence oracle
  `tests/pg-fence.test.ts`, the host-step pin
  `tests/pg-render-host-step.test.ts`, and the rotation's
  `tests/pg-render-rotate-passwords.test.ts`, and the
  bell's `tests/pg-notifications.test.ts` among them. PASS:
  exits 0, and its summary line reads `ok | N passed |
  0 failed`; read N there. `./bin/test validate` stays
  Postgres-free.
  Pin: exploratory — the command is its own witness
- [ ] **AT5** Run `./bin/test browser`. It makes one
  directory for the run, `fusion-browser.XXXXXX` in
  `$TMPDIR`, which its trap removes; bundles the client
  into it with `deno bundle`; lands the mock seed once,
  before any file starts, into a read-only file each
  file rebuilds its backend from; and runs `TZ=UTC deno
  test --frozen --no-check --parallel
  --sanitize-resources --allow-env --allow-read
  --allow-write --allow-net --allow-run --preload
  ./tests/hmac-test-key.ts --preload
  ./tests/local-storage-stub.ts --preload
  ./tests/worker-name-prefix.ts tests/browser/*.test.ts`
  with its `TMPDIR` inside the run's: `Deno.test` suites
  against `@std/assert`, each test against an in-process
  origin on the memory backend, one Chrome per file,
  four files at a time unless `DENO_JOBS` names another
  count, one Chrome browser context per test. Under
  `FA_CHROME_DEBUG_URL` every file attaches to that one
  Chrome, so the files run one at a time, without
  `--parallel`. The ops sanitizer stays off:
  `useBrowser()` opens one CDP WebSocket per file in
  `Deno.test.beforeAll`, so its pending receive always
  crosses a test boundary. Needs Chrome (`FA_CHROME` or
  `FA_CHROME_DEBUG_URL`). PASS: exits 0, and its summary
  line reads `ok | N passed | 0 failed`. `./bin/test
  validate browser` runs AT1–AT3 then AT5.
  Pin: exploratory — the command is its own witness

---

## A. Build & Setup

- [ ] **A1** Run `./bin/build` from a clean working directory. PASS: exits 0, prints no errors, creates `~/Desktop/fusion-angle-<short SHA>.zip` (`git rev-parse --short HEAD`).
  Pin: exploratory — the exit code and the ZIP
       file appearing on disk
- [ ] **A2** Unzip the A1 ZIP (or run `./bin/build --no-zip /tmp/fusion-test/`). PASS: the temp dir contains the `fusion-angle` executable and `site/` with content-hashed assets — `assets/app.<hash>.js` (plus its code-split chunks), `assets/styles.<hash>.css`, the `pages-*.<hash>.css` bundles, and the `*.<hash>.woff2` fonts, where each `<hash>` is sixteen lowercase hex digits that change with the file's content, so read a build's names from its `site/asset-manifest.json` rather than expecting fixed ones — 18 page directories (`api-documentation`, `auth`, `billing`, `dashboard`, `design-system`, `flows`, `ideas`, `identities`, `identity-providers`, `identity-tokens`, `invitations`, `landing`, `members`, `not-found`, `organization`, `projects`, `records`, `workbox`) with 24 HTML page files (including `api-documentation/index.html`, `auth/set-password.html`, `flows/stats.html`, `identities/index.html`, `identity-providers/index.html`, `identity-tokens/index.html`, and `invitations/index.html`), plus root `index.html`. The samples under `api-documentation/samples/` are generated JSON, not PAGE_REGISTRY pages — do not count them as the 24.
  The 24 are the `PAGE_REGISTRY` HTML files; do
  **not** count root `index.html` inside the 24
  (it stays the separate "plus root `index.html`");
  do **not** count the samples under
  `api-documentation/samples/`.
  Pin: tests/page-registry.test.ts 'PAGE_REGISTRY is 24
       HTML page files including the api-documentation
       index'; exploratory — that a real `./bin/build` run
       actually emits those 24 files (the seven named
       above included) into `site/`, the 18
       directories, the `fusion-angle` executable,
       the hashed `site/assets/app.<hash>.js` and
       `site/assets/styles.<hash>.css`, the fonts, and
       the generated samples under
       `site/api-documentation/samples/`
- [ ] **A3** `./bin/deploy --local 8080 --postgres
  mock-data`. Deploy validates, mints secrets,
  starts compose postgres, builds every compose
  image from this tree (`--profile '*'`), wipes,
  seeds, starts the server, and listens. Empty is the wipe step,
  not a human prerequisite. There is no host
  `--no-zip` dir. Secrets never print (seed's
  one-shot stdout is the only reveal). PASS:
  process listens; seed stdout prints `Save
  your demo sign-ins — shown once; copy them
  now.` plus one `username<TAB>password` line
  per seeded human (including
  `seed-data+tony.stark@fusionangle.com` and
  `seed-data+sarah.chen@fusionangle.com`); listen stdout has
  no passwords; seed does not travel over
  HTTP; the harness lists the A3 task as
  running after the listen. A3 is SV1.
  Pin: tests/pg-seed.test.ts 'mock-data seed
       prints every human sign-in'; exploratory
       — the live process listening, the A3
       task running under the harness, the
       stdout/HTTP boundary, and that
       `seed-data+tony.stark@fusionangle.com` and
       `seed-data+sarah.chen@fusionangle.com` are specifically
       among the 12 printed lines, including
       Riley Okafor (the test counts lines, not
       names)
- [ ] **A4** Open `http://localhost:8080/` in the test browser with site data deleted and no `refresh_token` cookie. PASS: unsigned root hops to `landing/index.html` (one hop from the blank root document). Does not open `auth/` and does not open `snapshots/`. Landing remains the public marketing page; it is now also the unsigned root target.
  Pin: tests/apex-destination.test.ts 'a dead session
       hops to landing'; tests/root-redirect.test.ts
       'apex hops via the destination helper';
       exploratory — the live single-hop navigation
- [ ] **A5** Open DevTools Console on that load. PASS: no 501; no JSON parse crash. An anonymous `POST /api/authentication/token` refresh 401 is acceptable. A `GET /favicon.ico` 404 from the root redirect document is acceptable (TODO.md, "Give the root redirect page an icon").
  Pin: tests/apex-destination.test.ts
       'probeRefreshSession treats 401 as unsigned';
       exploratory — the DevTools console shows no
       501 or uncaught error

---

## AA. Data Entry Workflow

Sign in as `seed-data+tony.stark@fusionangle.com` (Tony Stark), the seed
reveal's admin credential. Stark Industries is the
active organization throughout — AA never switches to
the second organization.

- [ ] **AA3** Verify bootstrap data exists: user "Tony
  Stark", organization "Stark Industries" (domain
  `acmecorp.com`). `OrganizationEntity` has no plan
  field — its quota fields are `seats`,
  `projects_limit`, `ideas_limit`.
  Pin: exploratory — the live sign-in and the rendered
       organization name/domain

### AA2. Create Members

- [ ] **AA4** Navigate to Members (sidebar). PASS: the
  header holds "Invite member" (`#invite-member-btn`, a
  secondary button with a mail icon) beside "+ Add
  member". Click "+ Add member". PASS: dialog opens with
  a Kind toggle (AI / Service, AI selected by default)
  and no Human choice — a person joins only by
  invitation (AA5); the AI form shows Name, a Model
  pulldown (grouped by provider, no default selection),
  Description, and a Skill Focus textarea, and the
  Service form (hidden by default) holds Name and
  Description — no Auth Token field or security warning.
  Close the dialog.
  Pin: tests/browser/invite-address.test.ts 'an address
       invited on the Members page sets a password, is
       resent, accepts, and is a member' (decides Invite
       member is visible on the page);
       tests/api-organization-memberships.test.ts 'a human
       member statement is 400 and stores nothing'
       (decides the API refuses the retired Human kind);
       tests/browser/dialogs.test.ts 'the add-member
       dialog reopens with every field empty' (decides
       the AI and Service fields are the dialog's
       fields); exploratory — the live dialog affordance
       and its AI default
- [ ] **AA5** Sarah Chen (`seed-data+sarah.chen@fusionangle.com`,
  Title: Project Lead, Department: Operations) is
  already seated on Stark — do not invite her; she is a
  member, and the dialog says so (V2). Instead invite a
  new person by address, and that person joins through
  the mailed link, read from the outbox directory the
  origin prints as `Outbox:` (one `<id>.txt` file per
  message, as B30 reads it). This case sends two
  requests the edge counts, authorize and the code
  exchange; if AA3's sign-in was less than a minute
  ago, wait a minute first (the B30 note says why).
  Click "Invite member", type
  `jordan.rivera@example.com`, and click "Send
  invitation". PASS: the dialog stays open, the Email
  field is cleared and holds the focus, no toast fires,
  and the report under it (`#invite-member-report`,
  `role="status"`) reads "The invitation is sent." One
  new outbox file's `To` is that address, and its text
  holds a link of the form
  `<origin>/auth/set-password.html#token=<43
  characters>&name` — the `&name` asks the newcomer to
  name themself. Close the dialog. In a second browser,
  or a private window, never signed in, open that link.
  PASS: `auth/set-password.html` shows "Set your
  password" with a "Your name" field above New password
  and Confirm password. Enter "Jordan Rivera" and a
  matching password of 15 or more characters, and
  submit.
  PASS: the page signs in and lands on
  `invitations/index.html` — Jordan holds no seat yet —
  with one pending invitation; click Accept. PASS: an
  "Invitation accepted" toast; open
  `dashboard/index.html` and the sidebar names "Jordan
  Rivera". Back in the first browser, as Tony Stark,
  reload Members. PASS: Jordan Rivera appears in the
  accepted-membership roster alongside Sarah Chen, with
  no title and no department — an invitation carries an
  address alone. Accept does not write a seat.
  Pin: tests/browser/invite-address.test.ts 'an address
       invited on the Members page sets a password, is
       resent, accepts, and is a member' (decides the
       report, the `&name` link, the name and password
       set from it, Accept, and the sidebar's name);
       tests/api-invitation-address.test.ts 'an invitation
       to a new address lands one statement' (decides the
       identity, no identity PII, the seat's member PII,
       the pending membership, and the ticket);
       tests/api-set-password.test.ts 'a first password
       lands the identity PII genesis of the typed name and
       the invited address in its statement' (decides the
       identity PII name the code exchange mints into the
       token's `name` claim, `nameFor`, which the sidebar
       shows);
       tests/api-invitation-address.test.ts 'that link
       with a name, then sign-in, then Accept, makes a
       member the roster names'; exploratory
       — the live outbox file and the second browser
- [ ] **AA6** The mock seed already holds all 10
  humans — Sarah Chen, Mike Thompson, Jessica Park,
  David Martinez, Emily Rodriguez, Alex Kim, Marcus
  Johnson, David Kim, Lisa Wang, James Miller. Do not
  Create any of them. PASS: Stark Members shows the six
  with an accepted membership there (Sarah Chen,
  Jessica Park, Emily Rodriguez, Marcus Johnson, Lisa
  Wang, plus Tony Stark
  from AA3) alongside Jordan Rivera from AA5; the other
  five sit on the second organization, out of view — do
  not switch there to check them.
  Pin: exploratory — the live accepted-membership
       roster (no test pins the 10-human /
       6-on-Stark split as a single assertion)
- [ ] **AA7** Reload the Members page. PASS: the roster
  is the accepted view — the seeded humans and Jordan
  Rivera (AA5) all re-render.
  Pin: exploratory — the live post-reload re-render
- [ ] **AA7a** Click "+ Add member"; the Kind toggle
  opens on AI. PASS: the AI form shows; the AIs group
  already holds Claude Opus
  4.8, Claude Sonnet 4.6, GPT-5.5, and Grok 4.3 (seated
  members of Stark, not global) — do not Create any of
  them.
  Fill Name "Ops Assistant", pick Model "Claude Haiku
  4.5", fill Description and Skill Focus. PASS: Create
  is blocked until a Model is chosen; once chosen, click
  Create → toast confirms and the AI is created by one
  POST `organizations/:id/memberships/` with
  `kind: 'ai'`; it appears in the AIs group beside the
  four seeded agents.
  Pin: tests/adapters-ai-members.test.ts
       'postAIMemberCreation posts the memberships
       statement' (decides the one POST this Create
       triggers); exploratory — the live AI default,
       the disabled-until-Model-chosen gate, and the
       AIs-group append

### AA3. Member Detail & Organization

- [ ] **AA8** On Members, click another row, then the
  current user's (Tony Stark's) row. PASS: the panel
  beside the list holds that human and the address
  names them (`?id=`). Read mode shows
  avatar, name, title • department subtitle, Personal
  Information card (Name, Email, Phone, Title,
  Department, Bio), and Strengths card.
  Pin: tests/presenter-member-detail.test.ts
       'HumanMemberDetailPresenter renders the name,
       title, department, and personal-info card'
       (decides the read-mode card renders name, title,
       department, email, and a strength);
       exploratory — the live avatar
- [ ] **AA8a** From the Members list, click a seeded AI
  member's row (e.g. Claude Sonnet 4.6). PASS:
  the panel holds that AI. Read mode
  shows the AI identity card (Name, Model as "{name} —
  {provider}", Description) and a Skill Focus row;
  there is no Auth Token row.
  Pin: tests/presenter-member-detail.test.ts
       'AIMemberDetailPresenter renders the model name,
       provider, and skill focus' (decides the Skill
       Focus text and the Model row's provider half
       render, and confirms no "Auth Token" text
       appears; the fixture's AI member name is
       'Claude Opus 4.8', identical to
       `firstProviderModel().name`, so this same
       assertion's model-NAME half passes from the
       identity's own Name heading alone and decides
       nothing about the Model row's name);
       exploratory — the live Name heading and
       Description text
- [ ] **AA9** Open the current user's own detail — the
  seeded admin, who carries three strengths (Strategic
  Planning, Data Analysis, Stakeholder Management);
  never an AA5/AA7a-added member, which starts with
  none. Click Edit, change Phone and Bio, toggle Data
  Analysis off and Agile Methods on (`.strength-chip`
  buttons with `data-strength`, toggled by click — not
  checkboxes), click Save. PASS: toast "Member saved"
  appears and the page returns to read mode showing the
  edits — no navigation. Read mode renders
  `#member-strengths .pill-tag-strength` spans (three,
  with no `data-strength`); `.strength-chip` is
  edit-only. Reload the page. PASS: edited Phone, Bio,
  and the three strengths persist.
  Pin: tests/api-membership-profile.test.ts 'a PUT with
       If-Match replaces the profile' (decides a save
       latched on the held head replaces the profile's
       whole body, so the toggled strengths are the
       list the next GET reads);
       tests/browser/member-strengths.test.ts
       'chip toggles persist on save and reload (AA9)'
       (decides Edit → toggle Data Analysis off and
       Agile Methods on → Save → reload leaves
       Strategic Planning, Stakeholder Management,
       Agile Methods);
       exploratory — the Phone/Bio edit (a separate
       member PII PUT this test never calls)
- [ ] **AA9a** From "Ops Assistant" (AA7a)'s member
  detail, click Edit, change Description and Skill
  Focus, and pick a different Model from the pulldown
  (grouped by provider, current model pre-selected),
  click Save. PASS: toast "AI member saved" fires and
  the page returns to read mode showing the edits — no
  navigation. Reload; the edited Description, Skill
  Focus, and Model persist. There is no Auth Token
  field.
  Pin: tests/adapters-ai-members.test.ts 'putAIMember
       updates the agent document' (decides a Skill
       Focus edit persists via a fresh read; the
       fixture's description is `''` before and after,
       so this same call decides nothing about
       Description, and Model is not asserted here
       either); exploratory — the live toast, read-mode
       return, the Description and Model edits, and
       reload persistence
- [ ] **AA10** Navigate to Organization. Click the
  page-level Edit button (a single button at the page
  header, not per-card), change Domain (e.g.
  `acmecorp.io`), click Save. PASS: success toast
  "Organization saved" appears.
  Pin: tests/presenter-projects-organization.test.ts
       'OrganizationPresenter.buildPage renders the org
       name, domain, and an Edit action' (decides the
       read view's Edit affordance,
       `data-org-action="edit"`);
       tests/presenter-projects-organization.test.ts
       'OrganizationEditPresenter.buildPage renders
       editable name/domain inputs and Save/Cancel
       actions' (decides the edit form's domain input,
       `data-org-field="domain"`, and Save action);
       tests/adapters-organizations.test.ts
       'putOrganization then getOrganization
       round-trips' (decides the write persists via a
       fresh read); exploratory — the live toast
- [ ] **AA11** Navigate away, return to Organization.
  PASS: edited Domain persists with saved value, card
  is back in read mode.
  Pin: tests/adapters-organizations.test.ts
       'putOrganization then getOrganization
       round-trips'; exploratory — the live
       navigate-away/return read-mode render
- [ ] **AA-Obj** On the Organization page, locate the
  Objectives box. Four active objectives already sit in
  position order — "Lower expenses", "Increase
  incomes", "Raise customer NPS", "Improve employee
  morale". Do not Add — a fifth would put K1's "4
  seeded active objectives" premise (K runs later in
  this same walk) out of true. PASS: all four appear in
  the active list in that order.
  Pin: tests/mock-data-objectives.test.ts 'seeds every
       objective seed plus the org-2 objective' (pins
       the seeded count at exactly
       `OBJECTIVE_SEEDS.length`, 4);
       tests/presenter-organization-objectives.test.ts
       'renders active section with each active
       objective' (renders each objective's name and
       id); exploratory — the live position-ordered
       placement

### AA4. Create Ideas

- [ ] **AA12** Navigate to Ideas. Open the seeded
  "AI-Powered Customer Segmentation" — do not Create a
  duplicate; all 11 mock idea titles already exist (6
  on Stark, 5 on the second organization). PASS: the
  idea is on the list.
  Pin: exploratory — the live list render (no test
       pins a single named idea's presence on the
       rendered list)
- [ ] **AA13** With that idea open on the Ideas page, click
  "Edit". Verify title and text fields (problem,
  solution, outcome) are editable. Change the Proposed
  Solution text, click "Save". PASS: toast confirms
  save, all fields persist. Reload; PASS: the edit
  survives.
  Pin: tests/adapters-ideas.test.ts 'putIdea persists
       changes' (decides a field edit persists via a
       fresh read); exploratory — the live toast, edit
       form, and reload persistence
- [ ] **AA14** Stark's Ideas list already shows its 6
  mock titles — AI-Powered Customer Segmentation,
  Predictive Maintenance System, Smart Inventory
  Optimization, AI-Powered Customer Support Chatbot,
  Sustainability Dashboard for Operations, Real-time
  Inventory Tracking System. Do not Create duplicates.
  Do not claim 11 titles on one page — the other 5 sit
  on the second organization; do not switch here to
  check them. PASS: those six titles are present.
  Pin: exploratory — the live list render (no test
       pins this exact six-title set as a single
       assertion)

### AA5. Submit Ideas for Review

- [ ] **AA15** Of Stark's six ideas, four are already
  `in_review` (AI-Powered Customer Segmentation,
  AI-Powered Customer Support Chatbot, Sustainability
  Dashboard for Operations, Real-time Inventory
  Tracking System) and two are still `active`
  (Predictive Maintenance System, Smart Inventory
  Optimization) — do not submit the four already in
  review. Open Predictive Maintenance System
  (status: active). Click "Submit for
  Review". PASS: status changes to "In Review", button
  disappears.
  Pin: tests/presenter-idea.test.ts
       'Idea.canBeSubmittedForReview gates on both
       lifecycle and readiness' (decides an `active`,
       ready idea may submit); tests/adapters-ideas.test.ts
       'postIdeaStateChange records a state event
       without changing non-lifecycle entity fields on
       GET' (decides the transition lands and other
       fields survive it); exploratory — the live
       button click and disappearance
- [ ] **AA16** Smart Inventory Optimization, Stark's
  other `active` idea, is seeded with an empty Expected
  Outcome, so it is `incomplete`: its panel shows
  an "Incomplete" pill next to the Active badge and
  renders no Submit for review button yet (Edit is
  still present). Click "Edit", fill in Expected
  Outcome (any non-empty text), click "Save". PASS: the
  Incomplete pill is gone and a Submit for review
  button now appears. Click it. PASS: it transitions
  from active to in_review, button disappears.
  Pin: tests/presenter-idea.test.ts
       'IdeaPresenter.buildCard renders the Incomplete
       pill only for active ideas missing a required
       field' (decides the Incomplete pill renders for
       an `active` idea with `expected_outcome: ''` —
       Smart Inventory Optimization's exact seeded
       shape); tests/presenter-idea.test.ts
       'Idea.canBeSubmittedForReview gates on both
       lifecycle and readiness' (decides no Submit
       button renders while incomplete, and one does
       once every field, including Expected Outcome,
       is filled); tests/adapters-ideas.test.ts 'putIdea
       persists changes' (decides the Expected Outcome
       edit itself persists via a fresh read — the same
       merge-patch mechanism AA13/AA38 use on other
       fields); tests/adapters-ideas.test.ts
       'postIdeaStateChange records a state event
       without changing non-lifecycle entity fields on
       GET' (decides the transition lands and other
       fields survive it); exploratory — the live
       Incomplete pill's disappearance, the Edit form,
       and the button's appearance/disappearance
- [ ] **AA17** Navigate to Ideas list and filter by
  "In Review" status badge. PASS: the six Stark titles
  now in_review — the four originally seeded plus
  Predictive Maintenance System and Smart Inventory
  Optimization if AA15/AA16 held.
  Pin: tests/presenter-idea.test.ts
       'IdeaListPresenter.renderList in a filtered
       view keeps only matching ideas and omits the
       grip' (decides a status filter keeps only
       matching-state ideas); exploratory — the live
       badge click and the exact six-title membership

### AA7. Approve Ideas & Convert to Projects

- [ ] **AA18** On Ideas list, filter by "In Review".
  Click AI-Powered Customer Support Chatbot (already
  `in_review`, and its title never collides with an
  existing project name — unlike AI-Powered Customer
  Segmentation, Predictive Maintenance System, or Smart
  Inventory Optimization, which are already seeded
  project titles too). PASS: it opens in the panel
  with Send back / Approve buttons in its header next
  to Edit.
  Pin: exploratory — the live header action buttons on
       an in_review idea
- [ ] **AA19** Click "Approve". PASS: idea status
  changes to approved, confirmation shown.
  Pin: tests/adapters-ideas.test.ts
       'postIdeaStateChange records a state event
       without changing non-lifecycle entity fields on
       GET' (decides an in_review→approved transition
       lands and other fields survive it); exploratory
       — the live confirmation
- [ ] **AA20** Approve a second idea, Sustainability
  Dashboard for Operations (also already `in_review`,
  also collision-free with any project name), the same
  way. PASS: idea status changes to approved,
  confirmation shown; Stark now has two approved ideas
  if AA19 held.
  Pin: tests/adapters-ideas.test.ts
       'postIdeaStateChange records a state event
       without changing non-lifecycle entity fields on
       GET'; exploratory — the live confirmation
- [ ] **AA21** Navigate to the approved AI-Powered
  Customer Support Chatbot idea. Click "Convert". PASS:
  Convert is visible because the idea is approved;
  conversion form loads with 4 required fields (Project
  Name, Time with a "days" input suffix, Cost, Success
  Criteria) — there is no Impact field — plus a Scores
  box holding one required baseline slider per active
  objective (4, matching AA-Obj).
  Pin: tests/presenter-idea.test.ts
       'IdeaPresenter.buildCard exposes a Convert
       affordance only for approved ideas' (decides
       Convert renders for `approved` and not for other
       states); tests/presenter-idea.test.ts
       'conversionRequiredCount adds active objectives
       to the static field count' (decides the static
       4-field count off `REQUIRED_FIELDS.length`,
       independent of objectives);
       tests/presenter-idea.test.ts
       'IdeaConversionPresenter renders one baseline
       row per active objective' (decides one slider
       row per active objective); exploratory — the
       live field layout and the absence of an Impact
       field
- [ ] **AA22** Fill the 4 required fields, then drag
  only the "Lower expenses" and "Increase incomes"
  baseline sliders off their pending position — leave
  "Raise customer NPS" and "Improve employee morale"
  untouched. PASS: Create Project stays disabled (two
  objectives remain unscored).
  Pin: exploratory — the live partial drag and the
       disabled button (no test exercises 2+ active
       objectives with only some baselined; see
       Unpinned but pinnable)
- [ ] **AA22a** Inspect the Scores box: every baseline
  slider reads as pending, not zero, until dragged — a
  pending slider is dimmed (~50% opacity) with an
  em-dash "—" in muted text (unscored is genuine
  absence — no score row is written — not a measured
  0); a dragged slider shows full opacity, a signed
  value, and a green check by the label. PASS: "Raise
  customer NPS" and "Improve employee morale" (AA22's
  untouched pair) still read pending while "Lower
  expenses" and "Increase incomes" read scored. Drag
  the remaining two sliders. PASS: Create Project
  enables now that every objective is scored; click it
  — PASS: the Projects page opens with the new
  project in its panel (the baselines commit atomically with project
  creation).
  Pin: tests/presenter-idea.test.ts
       'IdeaConversionPresenter enables Create once
       every field and baseline is set' (decides
       `data-ready="true"` and "Ready to Create
       Project" render once every field and every
       objective's baseline in a multi-objective draft
       is set); tests/adapters-ideas.test.ts
       'postIdeaConversion commits project, idea, two
       state events, and N baseline rows in one atomic
       batch' (decides the project, the idea's
       `promoted` state, and both baseline scores land
       together — this case's "baselines commit
       atomically with project creation" clause);
       exploratory — the live pending/scored styling
       contrast, the drag, and the navigation to
       the new project
- [ ] **AA23** On the newly converted project (state
  `submitted`), click "Edit". Change Status to
  `under_review` and change the description, click
  "Save". PASS: both edits persist. (Impact is no
  longer a directly-editable field — it is derived
  read-only from the objective baseline scores.)
  Pin: tests/adapters-ideas.test.ts 'postIdeaConversion
       commits project, idea, two state events, and N
       baseline rows in one atomic batch' (decides a
       converted project's first state event is
       `submitted` — this case's opening premise);
       tests/adapters-projects.test.ts
       'putProjectFields merges the camel patch onto
       the stored row, keeping untouched columns'
       (decides a description edit persists via a
       fresh read); exploratory — the live
       status-select edit and Save
- [ ] **AA24** Navigate to Projects list. PASS: the
  seeded 16 projects are present, plus the project
  converted in AA22a (17 total) if that Create held.
  Pin: tests/adapters-ideas.test.ts 'postIdeaConversion
       commits project, idea, two state events, and N
       baseline rows in one atomic batch' (decides
       AA22a's conversion writes a real project row —
       not the list's exact 17-total count);
       exploratory — the live list count

### AA8. Score and Approve Projects

The open project's panel has three tabs: Overview,
Objectives, and Flows. AA8, AA9, E, and K read the
objectives on the Objectives tab and the flows on the
Flows tab; open the tab a case reads.

- [ ] **AA24a** From the Projects list, click into
  Market Sentiment Analyzer (`PIfhHMLQQxTxKFDdabXbOw`),
  the only Stark `submitted` project — not a K26
  `under_review` title (Workforce Capacity Forecasting,
  Predictive Maintenance System, Employee Training
  Assistant), and not AA22a's freshly converted
  project. Click Edit, change Status to `under_review`,
  Save. PASS: toast confirms. The objectives section's
  baseline sliders are now editable INLINE (no Score
  button, no modal) — this project was seeded
  `submitted` with no baselines. Move each baseline
  slider off its initial value and click Save; Approve
  enables only once every objective is scored. Click
  Approve; confirm. PASS: status flips to `approved`;
  the action bar re-renders with `Archive` / `View
  history`, and the per-objective actual sliders become
  editable. The project is now eligible for the
  Create flow gate in AA25. (Without approving, a project
  stays hidden behind the `Approve to add flows` info
  badge.)
  Pin: tests/adapters-project-publish.test.ts
       'postProjectApproval moves state to approved'
       (decides the write itself lands `approved`);
       tests/presenter-project-action-bar.test.ts
       'under_review with no scores: Approve disabled'
       and 'under_review with full scoring: Approve
       enabled' (decide the Approve gate: disabled
       while any objective is unscored, enabled once
       every objective is scored);
       tests/presenter-project-action-bar.test.ts
       'approved project: Archive shown' (decides the
       re-rendered bar shows Archive once approved);
       tests/presenter-project-objectives.test.ts
       'baseline sliders enabled while under_review'
       (decides the objectives section's baseline
       sliders are not disabled while under_review);
       exploratory — the live Edit-to-under_review
       step, the no-Score-button/no-modal rendering,
       View history, and the confirm dialogs

### AA9. Create Flows

- [ ] **AA25** Navigate to Projects. Click into Sales
  Pipeline Modernization (approved, seeded with the
  Lead-to-Close flow). PASS: the Flows tab lists
  Lead-to-Close (not "No flows yet") and a "Create
  flow" button. Click into Market Sentiment Analyzer
  (approved by AA24a, no flows yet). PASS: the Flows
  section shows a "No flows yet" empty state and a
  "Create flow" button. Click into Smart Inventory Optimization
  (`sent_back`, not approved — view only, do not
  Approve or Archive it: K's audit reserves it). PASS:
  an info badge reads "Approve to add flows" in place
  of the button, and empty state reads "Flow creation
  limited to approved projects only".
  Pin: tests/presenter-projects-organization.test.ts
       'ProjectDetailPresenter renders a flow card with
       the flow name and node/edge counts' (decides the
       populated Flows section renders a flow's name
       and counts); tests/presenter-projects-organization.test.ts
       'ProjectDetailPresenter offers a Create flow button
       for approved projects and a gating message
       otherwise' (decides "Create flow" renders and
       "Approve to add flows" does not for `approved`,
       and "Approve to add flows" renders for a
       non-approved state); exploratory — the live "No
       flows yet" copy and the exact "Flow creation
       limited to..." string
- [ ] **AA26** On Market Sentiment Analyzer's detail
  page (from AA25), click "Create flow". PASS: a "New
  Flow" dialog opens with a Flow Name input and
  Create/Cancel buttons. Enter a name (e.g. "Sentiment
  Review") and click Create — AA27–AA35 need this
  flow's Create+Archive graph to drive, and minting it
  here is free (the walk's database is discarded at J).
  PASS: navigates to the flow designer page. The SVG
  canvas shows two nodes, each whole inside it, ports
  included: "Create" (start, top-left
  with green border) and "Archive" (end, bottom-right
  with red 3-px border) connected by no edges. Toolbar
  shows Undo, Redo, Zoom −/+, and Delete (trash
  icon); the header above the canvas
  hosts the Locked, Auto Layout, and Auto Fit switches.
  Changes auto-save (no explicit Save button).
  Pin: tests/api-flows-create-relations.test.ts
       'postFlowCreation: message-plane graph equals
       the default graph' (decides the freshly created
       flow's graph has exactly 2 nodes and 0 edges,
       with one `isCreate` node named "Create" and one
       `isArchive` node named "Archive");
       tests/flow-designer-open.test.ts 'a born flow
       opens on the center of its two states' (decides
       the first view centers the pair at any canvas
       size); tests/browser/flow-canvas-box.test.ts 'a
       new flow shows both its states whole at
       1280x800' (decides neither state nor its port is
       clipped there); exploratory — the border colors
       and the toolbar/header chrome
- [ ] **AA27** Drag the port circle on the start node
  into empty canvas past 20 pixels. PASS: during the
  drag a ghost "New State" card follows the cursor
  along with a faint bezier preview. On release, a new
  node appears at the drop position with a blue border,
  auto-connected from the start by an edge with a
  default name. The start node is also draggable by its
  body. Drive the port-drag with compositor mouse.
  Pin: tests/flow-operations.test.ts
       'performAddNodeAtPosition: returns node, edge,
       selectId and centers on the point' (decides the
       new node is centered on the drop point and
       auto-connected from the dragged node);
       tests/flow-fsm-scenarios.test.ts 'port drag
       far-drop emits add-node (AA27/AA31/F15)' (decides
       a far port-drag emits exactly one add-node,
       auto-connected from the dragged node, and zero
       add-edge actions); tests/flow-fsm-scenarios.test.ts
       'port drag close-drop (under 20px) emits no
       add-node (AA27 negative)' (decides the "past 20
       pixels" threshold — a close drop emits neither
       add-node nor add-edge); exploratory — the live
       ghost card, bezier preview, and blue border
- [ ] **AA28** Double-click the new blue-bordered node.
  PASS: properties panel appears with a "State
  Properties" title and close button on the right, then
  a `<fieldset>` labeled "Members" containing two
  groups — HUMANS and AIs — each with a labeled
  checkbox per member (no checkbox ticked yet), then a
  Name input, a Task Instructions textarea, an empty
  Attributes list, and an outgoing-transitions list
  (reads "None" until an edge exists). The node gets a
  gold glow selection effect on the canvas. Drive the
  double-click with compositor mouse.
  Pin: tests/flow-fsm-scenarios.test.ts 'double-click
       node opens panel; second tap within window flips
       open=true (AA28/F13)' (decides two pointerdowns
       within the dblclick window on one node emit
       exactly one open-panel action with open=true —
       that the double-click itself opens the panel);
       tests/presenter-misc.test.ts 'buildNodePanel for
       a regular node lists the member checkboxes
       grouped Humans / AIs' (decides the State
       Properties title, the Members fieldset, and the
       HUMANS/AIs group labels); tests/presenter-misc.test.ts
       'buildNodePanel renders outgoing transitions by
       name and falls back to None when empty' (decides
       the None fallback for a node with no outgoing
       edge yet); exploratory — the gold glow selection
       effect and that no checkbox is pre-ticked on a
       brand-new node
- [ ] **AA29** Edit the state name in the properties
  panel to "Data Capture". PASS: the node label updates
  on the canvas when the 800 ms debounced save commits,
  about 0.8 s after the last keystroke — not per
  keystroke.
  Pin: tests/flow-designer-actions.test.ts
       'applyUpdateNode patches matching id' (decides a
       name patch lands on the matching node);
       tests/adapters-flow-mutations.test.ts 'putFlow
       persists every FlowSaveShape field' (decides a
       flow save survives a fresh read, checked here by
       the flow's own name and node/edge counts);
       tests/flow-designer-open.test.ts 'with Auto
       Layout off, boot paints the positions the
       designer left (F30)' (decides a node's own name
       survives a save and reread);
       exploratory — the live debounced canvas-label
       update and the 800ms debounce timing
- [ ] **AA30** Double-click the edge between start and
  "Data Capture". PASS: no properties panel opens — the
  outgoing edge from Create is intentionally not
  interactive. The edge has no name label visible on
  the canvas, just a plain blue arrow.
  Pin: exploratory — no CLI or browser test exercises
       this double-click specifically
- [ ] **AA31** Drag from "Data Capture"'s port into
  empty canvas past 20 pixels to create a new middle
  node; rename it "Review" via its properties panel.
  Rename the new edge "submit". Drive the port-drag
  with compositor mouse.
  Pin: tests/flow-operations.test.ts
       'performAddNodeAtPosition: returns node, edge,
       selectId and centers on the point';
       tests/flow-fsm-scenarios.test.ts 'port drag
       far-drop emits add-node (AA27/AA31/F15)' (decides
       the same far-drop add-node/auto-connect
       mechanism for this second port-drag);
       tests/flow-designer-actions.test.ts
       'applyUpdateNode patches matching id' (decides
       the "Review" node-rename mechanics);
       tests/flow-designer-actions.test.ts
       'applyUpdateEdge patches matching id' (decides
       the "submit" edge-rename mechanics — a name
       patch lands on the matching edge only);
       exploratory — the live port-drag
- [ ] **AA32** Hold Shift and drag from "Review"'s port
  onto "Data Capture". Aim by selector, before the
  press: the press point is the center of
  `.flow-node[aria-label="Review"] [data-connect-port]`'s
  `getBoundingClientRect()`, and
  `document.elementFromPoint` there must resolve
  `.closest('[data-connect-port]')`; the drop point is
  the center of
  `.flow-node[aria-label="Data Capture"] > rect`, and
  `document.elementFromPoint` there must resolve
  `.closest('.flow-node')` to that node.
  Confirm `document.visibilityState === 'visible'`
  (the preview paints under `requestAnimationFrame`,
  so after the last move read the preview in a
  `Runtime.evaluate` that awaits one
  `requestAnimationFrame` before the query).
  Drive: `Input.dispatchKeyEvent` `rawKeyDown` Shift
  (`key` `Shift`, code `ShiftLeft`, vk 16, modifiers 8);
  `mousePressed` at the press point (`button` `left`,
  `clickCount` 1, modifiers 8); eight `mouseMoved`
  steps to the drop point (`buttons` 1, modifiers 8).
  PASS: before release,
  `.flow-connect-preview path` carries
  `stroke-dasharray` — the dashed-orange curved bezier
  — because a forward path "Data Capture" → "Review"
  already exists and the release would close a loop.
  `mouseReleased` at the drop point (`button` `left`,
  modifiers 8), then `keyUp` Shift (`key` `Shift`,
  code `ShiftLeft`, vk 16, modifiers 0).
  PASS: `.flow-edge` count +1, `.flow-node` count
  unchanged. Rename the edge "needs revision". Repeat
  onto `.flow-node[aria-label="Archive"] > rect`,
  re-aiming both points. PASS: the preview path has
  no `stroke-dasharray` (solid blue, no return path)
  and no ghost card; release adds one edge and no
  node. Rename it
  "approve". A pre-press `elementFromPoint` miss is
  re-aimed, not scored: aim at another point inside
  the same box (the port circle's box for the press,
  the node's `rect` for the drop), and if none
  resolves, record BLOCKED before that press, naming
  what covers it; a FAIL already scored stands.
  BLOCKED, not FAIL, only if
  Shift is not observed: before release the preview
  layer's text reads "New State" (a ghost card), not
  the bezier, naming that.
  Pin: tests/flow-cycle-edges.test.ts 'a back-edge to
       an ancestor is a cycle edge' (decides
       "Review"→"Data Capture" classifies as a cycle
       edge given the existing forward path);
       tests/flow-fsm-scenarios.test.ts 'shift-drag
       from port onto different node emits add-edge
       (AA32/F19)' (decides a shift-drag onto another
       node emits exactly one add-edge and zero
       add-node actions); tests/flow-operations.test.ts
       'performAddEdge: success returns the new edge
       and persists it' (decides a forward edge, e.g.
       "Review"→"Archive", is added and persisted);
       tests/flow-designer-actions.test.ts
       'applyUpdateEdge patches matching id' (decides
       the "needs revision" and "approve" edge-rename
       mechanics); tests/browser/canvas-gestures.test.ts
       'Shift-drag adds an edge and Review accepts
       two attribute refs (AA32/AA33/AA34)';
       tests/browser/canvas-gestures.test.ts 'a port
       press under an open panel holds the camera
       (AA32)' (decides the camera holds from
       pointer-down to pointer-up with the panel open
       on another selection, so the release lands on
       the node aimed at); exploratory — the live
       dashed-orange vs. solid-blue preview rendering
- [ ] **AA33** In the flow header, set the "Record:"
  dropdown to "Customer Profile" (Stark's seeded record
  type, already bound to Customer Onboarding and
  Lead-to-Close). Then in the "Data Capture" properties
  panel, open the "Attributes" fieldset. Click the
  "+ Add Attribute…" dropdown. PASS: the picker lists
  available record attributes pre-defined in the bound
  Record. Select an attribute (e.g. "Company Name").
  PASS: the attribute appears in the attributes list
  with mode (Editable / Read-only) and required toggles
  plus a remove control.
  Pin: tests/adapters-flow-records.test.ts
       'putFlowRecord then getRecordForFlow round-trips
       the binding' (decides the Record: dropdown's
       binding persists); tests/flow-operations.test.ts
       'performAddAttributeRef: appends a ref to the
       single selected node' (decides the
       attribute-ref write);
       tests/browser/canvas-gestures.test.ts
       'Shift-drag adds an edge and Review accepts
       two attribute refs (AA32/AA33/AA34)';
       exploratory — the picker
       rendering and the mode/required-toggle UI only
- [ ] **AA34** Add more attributes to "Data Capture":
  select 2–3 attributes from the picker, each with a
  distinct mode (Editable / Read-only) and required
  toggle. PASS: all attributes appear in the list with
  correct mode (Editable / Read-only) and toggle state.
  Pin: tests/flow-operations.test.ts
       'performAddAttributeRef: appends a ref to the
       single selected node';
       tests/flow-designer-actions.test.ts
       'applyUpdateAttributeMode updates the one ref'
       (decides a mode toggle lands on the matching
       attribute ref); tests/flow-designer-actions.test.ts
       'applyUpdateAttributeRequired flips the flag'
       (decides a required toggle lands on the matching
       attribute ref); exploratory — the live rendering
       of distinct mode/toggle state across multiple
       attributes
- [ ] **AA35** Wait for auto-save (800ms debounce).
  Navigate away and back. PASS: all nodes, edges, and
  attributes persist.
  Pin: tests/adapters-flow-mutations.test.ts 'putFlow
       persists every FlowSaveShape field' (decides the
       node/edge counts and the edge id survive a
       save+reread — this fixture's nodes carry
       `attributes: []`, so it decides nothing about
       attribute refs); tests/flow-graph-relations.test.ts
       'an added attribute is current with its payload'
       (decides an added attribute ref's full payload —
       attributeId, mode, isRequired — is current);
       exploratory — the live 800ms debounce and the
       navigate-away/back cycle

### AA10. Verify Dashboard

- [ ] **AA36** Navigate to Dashboard. PASS: gauge cards
  (Time, Cost, Impact) render aggregated values
  computed from Stark's `approved` projects only.
  AA22a's converted project does NOT appear — AA23
  left it `under_review` and nothing later re-approves
  it; AA24a's newly approved Market Sentiment Analyzer
  does, if that held.
  Pin: tests/adapters-dashboard.test.ts
       'getDashboardGauges returns the three sibling
       gauges'; tests/adapters-dashboard.test.ts
       'getDashboardGauges sums approved projects only'
       (decides which projects feed Time/Cost —
       `approved` only, exactly why AA22a's project is
       excluded); exploratory — the live rendered
       values
- [ ] **AA37** Header stats reflect data counts (ideas,
  projects, flows). PASS: counts are ≥ Stark's seeded
  totals plus this walk's mutations — Ideas ≥ 6,
  Projects ≥ 17, Flows ≥ 5.
  Pin: tests/adapters-dashboard.test.ts
       'getDashboardStats labels Ideas, Projects,
       Flows'; tests/adapters-dashboard.test.ts
       'getDashboardStats counts seeded entities'
       (decides the three counts reflect live
       idea/project/flow rows); exploratory — the live
       floor comparison

### AA11. Edit & Verify Cycle

- [ ] **AA38** Edit the seeded "AI-Powered Customer
  Segmentation" idea (AA12/AA13's subject): change
  title. Save, navigate to ideas list, return to
  detail. PASS: changed title persists.
  Pin: tests/adapters-ideas.test.ts 'putIdea persists
       changes'; exploratory — the live
       navigate-away/return cycle
- [ ] **AA39** Edit the project converted in AA22a:
  change description. Save, navigate away, return.
  PASS: changed description persists.
  Pin: tests/adapters-projects.test.ts
       'putProjectFields merges the camel patch onto
       the stored row, keeping untouched columns';
       exploratory — the live navigate-away/return
       cycle
- [ ] **AA40** Edit flow: navigate to the "Sentiment
  Review" flow designer (AA26), rename the "Review"
  state (auto-saves). Navigate away, return. PASS:
  changed state name persists.
  Pin: tests/flow-designer-actions.test.ts
       'applyUpdateNode patches matching id' (decides a
       name patch lands on the matching node — the
       reducer mechanics behind this rename, not the
       flow's OWN name editor, which
       `applyUpdateFlowName` covers and this case never
       touches); tests/adapters-flow-mutations.test.ts
       'putFlow persists every FlowSaveShape field'
       (decides a flow save survives a fresh read,
       checked here by node/edge counts);
       tests/flow-designer-open.test.ts 'with Auto
       Layout off, boot paints the positions the
       designer left (F30)' (decides a node's own name
       survives a save and reread); exploratory — the
       live navigate-away/return cycle
- [ ] **AA41** Edit human member: open Jordan
  Rivera (AA5) in the member panel, click Edit, change phone
  number, Save. Navigate away, return. PASS: changed
  phone persists, and the address the invitation landed
  is unchanged.
  Pin: tests/human-save-words.test.ts 'each changed field
       is named in its own document' (decides an edited
       phone is a contact change, which alone sends the
       member PII PUT);
       tests/browser/member-address.test.ts 'an
       organization admin edits a co-member's address, and
       the save lands in member PII' (decides that a save
       lands the address in the seat's member PII);
       exploratory — the live
       navigate-away/return cycle
- [ ] **AA42** Edit organization: click the page-level
  Edit button, change Domain in the overview card.
  Save, navigate away, return. PASS: changed Domain
  persists.
  Pin: tests/adapters-organizations.test.ts
       'putOrganization then getOrganization
       round-trips'; exploratory — the live
       navigate-away/return cycle

---

## B. Entry Pages

### Apex (`/`)

- [ ] **B0** With site data deleted and no
  `refresh_token` cookie, open `/`. PASS: lands on
  `landing/index.html` (one hop from the blank root
  document). Does not open `auth/` and does not open
  `snapshots/`.
  Pin: tests/apex-destination.test.ts 'a dead session
       hops to landing'; tests/root-redirect.test.ts
       'apex hops via the destination helper';
       exploratory — the live single-hop navigation
- [ ] **B0b** After signing in, open `/` in the same
  cookie jar. PASS: lands on `dashboard/index.html`.
  Landing (`/landing/index.html`) still stays until
  a click (B1).
  Pin: tests/apex-destination.test.ts 'a live session
       hops to dashboard'; exploratory — the live
       single-hop navigation in the same cookie jar

### Landing Page (`landing/`)

- [ ] **B1** Unsigned `landing/index.html` stays. Hero
  is two lines, "Fusion Angle" then
  "Strategy-to-Change Engine", no "is your". No stalls
  paragraph, no three safety cards, no `#ai`, no
  `#pilot`. Wait ~3 seconds. PASS: still on
  `landing/index.html`.
  Pin: tests/landing-stay.test.ts 'landing does not
       shove to dashboard'; tests/browser/landing.test.ts
       'unsigned landing stays and signs in';
       tests/landing-stay.test.ts 'landing has no ai
       or pilot section';
       tests/landing-hero.test.ts 'landing hero states
       the engine'
- [ ] **B2** "Book a pilot call" does not appear, and
  the page has no `[data-book-pilot]` anchor. PASS:
  zero matches. Drive by selector, never
  `.navbar-logo` (Apple menu).
  Pin: tests/landing-stay.test.ts 'landing has no
       book-pilot control'
- [ ] **B3** "Sign In" button is present and navigates to `auth/index.html`. PASS: button exists with correct target.
  Drive `[data-goto-auth]`, never `.navbar-logo`
  (Apple menu; same as B2).
  Pin: exploratory — the live button and its
       navigation target

### Auth Page (`auth/`)

> Note: the demo auto-login is RETIRED. Gated pages require the sign-in the origin's reveal provides. Cases below that "navigate to `dashboard`" assume a valid sign-in.

- [ ] **B4** Page loads in **Sign In** mode by default. PASS: title is "Welcome back", submit button reads "Sign in" with an SVG arrow icon (as Sign Up mode's "Send link" does, B10).
  Pin: exploratory — the default rendered title,
       button text, and icon
- [ ] **B5** On desktop (≥1024px), two-column branding
  + form. Left panel stats are `0k+` Active Users,
  `0%` Dissatisfaction, `0+` Integrations. PASS:
  two-column layout visible.
  Pin: tests/auth-panel.test.ts 'auth panel speaks in
       the landing voice' (the `0k+` / `0%` / `0+` /
       `>Dissatisfaction<` assertions and the absence
       of `10K+` / `98%` / `50+` / `>Satisfaction<`);
       exploratory — the live two-column layout
- [ ] **B6** Submit with empty fields. PASS: "Email is required" error appears below email input; input gets error styling.
  Pin: exploratory — the live validation;
       `validateEmail` in `web-app/auth/index.ts` is
       unexported and carries no CLI test today
- [ ] **B7** Enter `notanemail` in email, leave password empty. PASS: "Please enter a valid email address" error on email.
  Pin: exploratory — the live validation
- [ ] **B8** Enter `test@example.com`, password `123`. PASS: "Password must be at least 6 characters" error on password.
  Pin: exploratory — the live validation
- [ ] **B9** Enter the seeded admin credentials (`seed-data+tony.stark@fusionangle.com` + the password revealed at seed time), click "Sign in". PASS: button shows spinner briefly, then navigates to `dashboard/index.html`. Auto-login is retired, so an unseeded credential is rejected with "Invalid email or password.".
  Pin: tests/browser/sign-in.test.ts 'sign-in lands on
       the dashboard as the seeded admin';
       tests/browser/sign-in.test.ts 'a wrong password
       stays on auth with the inline error' (asserts a
       non-empty inline error and no navigation, not
       the literal "Invalid email or password." text);
       exploratory — the spinner and the exact
       rejection text
- [ ] **B10** Click the "Sign up" button (positioned next to the static "Don't have an account?" label — the label is not itself the toggle; the adjacent button is). PASS: switches to Sign Up mode — title changes to "Get started", the subtitle reads "Enter your email to get a link that creates your account.", the Password field is hidden, no other field appears, the prompt reads "Already have an account?" beside a "Sign in" toggle, and submit reads "Send link" with an SVG arrow icon (not a literal "→" character). `auth/index.html?mode=sign-up`, where the landing page's "Sign Up" goes, opens in this mode.
  Pin: tests/auth-panel.test.ts 'sign-up mode holds no
       stub' (decides no company field and no "coming
       soon" words); exploratory — the live mode toggle
       and its words
- [ ] **B11** In Sign Up mode, submit an address that is not a mailbox (`notanemail`). PASS: "Please enter a valid email address" on Email, and no request is sent. B38 submits a real one.
  Pin: exploratory — the live refusal;
       `validateMailbox` in `web-app/auth/index.ts` is
       unexported and carries no CLI test

### Auth Validation Edge Cases

- [ ] **B12** In Sign In mode, enter valid email, valid password, then clear email and submit. PASS: email error reappears.
  Pin: exploratory — the live re-validation
- [ ] **B13** Toggle between Sign In and Sign Up modes multiple times. PASS: form resets cleanly each time — the typed values, both refusals, the notice, and the alert are gone — the Password field shows in Sign In mode alone, and no layout glitches.
  Pin: exploratory — the live form reset and layout
- [ ] **B14** Footer shows "By continuing, you agree to our Terms of Service and Privacy Policy." PASS: text is visible.
  Pin: exploratory — the rendered footer text

### Auth Session & Redirect

- [ ] **B15** With no session (Sign out, or a profile with no `refresh_token` cookie), open `dashboard/index.html` directly. PASS: bounced to `auth/index.html?return=dashboard` (the Sign In page), not the dashboard.
  Pin: tests/auth-redirect-login.test.ts 'a gated
       page still carries return' (decides the
       `auth?return=dashboard` shape produced by
       `redirectToLogin()`, the function both
       `bootAuthGate` branches call when they
       bounce); tests/browser/two-jars.test.ts 'two
       contexts hold two identities on one origin'
       (a fresh context with no cookie navigates
       straight to `dashboard` and lands on
       `/auth/`); exploratory — that an explicit
       sign-out, not only a never-signed-in context,
       reaches the identical bounce
- [ ] **B16** From the B15 bounce, sign in with the seeded admin credentials. PASS: lands on `dashboard/index.html` — the `?return=` target, not a generic default.
  Pin: tests/page-registry.test.ts 'dashboard is gated
       and landing is public'; tests/auth-redirect-url.test.ts
       'a known gated page with no params decodes
       plainly' (proven on `members`, the same code
       path `dashboard` takes); exploratory — the live
       sign-in landing on the decoded target
- [ ] **B17** With no session, open `flows/detail.html?flowId=<id>` directly. PASS: bounced to `auth` with the flow preserved in `?return=`; after signing in, lands back on that exact flow with `flowId` intact.
  Pin: tests/auth-redirect-login.test.ts 'a gated page
       still carries return'; tests/auth-redirect-url.test.ts
       'a page with nested params round-trips the wire'
       (round-trips `flow-detail` with a `flowId`
       param intact); exploratory — the live bounce and
       the post-sign-in landing on the exact flow
- [ ] **B18** After signing in on the dashboard, reload (Cmd-R). PASS: stays authenticated on the dashboard — no bounce to `auth` (boot cookie-refreshes via `POST /api/authentication/token` with `grant_type=refresh` and `credentials: 'same-origin'`).
  Pin: tests/browser/two-jars.test.ts 'two tabs share
       the cookie; sign-out in one bounces the other'
       (a brand-new tab of the same context — no
       in-memory state, only the shared cookie —
       loads `dashboard` directly and lands
       authenticated with the painted chip:
       `bootAuthGate`'s cookie-session branch,
       live); tests/api-authentication-token.test.ts
       'refresh grant rotates from the Cookie, not
       the body' (the server side of the same grant);
       exploratory — a literal reload specifically,
       as opposed to a brand-new tab
- [ ] **B19** With no session, open each public page in turn — `landing/`, `auth/`, `not-found/`, `design-system/`, `api-documentation/`. PASS: each renders normally with NO redirect to `auth`.
  Pin: tests/page-registry.test.ts 'public pages are
       auth-exempt only' (decides `landing`, `auth`,
       `not-found`, `design-system`, and
       `api-documentation` all carry
       `requiresAuth: false`);
       tests/browser/api-documentation.test.ts
       'api-documentation boots the elevation';
       exploratory — the live render of each with no
       redirect
- [ ] **B20** After signing in, close the tab, then reopen `dashboard/index.html` in a new tab in the **same** cookie jar. PASS: still authenticated — no bounce (the HttpOnly `refresh_token` cookie is shared by the jar; boot cookie-refreshes).
  Pin: tests/browser/two-jars.test.ts 'two tabs share
       the cookie; sign-out in one bounces the other'
       — the same pin as SV8, which this case
       duplicates almost exactly; exploratory — the
       live open and the painted chip in tab B (same
       as SV8)
- [ ] **B22** Dead refresh: clear the `refresh_token` cookie and drop the in-memory access token, then open `dashboard/`. PASS: bounced once to `auth?return=dashboard` — no retry loop, no console error storm.
  Pin: tests/adapters-refresh-mutex.test.ts
       'cookie-session recover after a failed facade
       refresh does not POST again' (exactly one
       refresh POST, then a terminal
       `UnauthorizedError` — no retry loop);
       tests/auth-redirect-login.test.ts 'a gated
       page still carries return' (decides the
       `auth?return=dashboard` bounce shape
       `redirectToLogin()` produces, the function
       `bootAuthGate` calls on a dead refresh);
       exploratory — the live single bounce and the
       absence of a console error storm

### Header Sign-out

- [ ] **B23** On any gated page (e.g. dashboard), click "Sign out", the last control in the header at top right (the mobile header's, below the mobile breakpoint); the sidebar, whose member chip names the person, carries none. PASS: the `refresh_token` cookie is cleared (`Set-Cookie` `Max-Age=0`), a revocation row is recorded, and the page navigates to `auth`; pressing Back to the protected page bounces again to `auth?return=`. The revocation is one stamp for the identity, so every other cookie jar signed in as it is refused at its next refresh: a pin below proves that, and this case does not drive it.
  Pin: tests/api-identity-token-revocations-self.test.ts
       'logout-everywhere success clears the refresh
       cookie' (the self-revoke PUT sign-out triggers
       201s and clears `refresh_token` with
       `Max-Age=0`, `HttpOnly`, `Path`, `SameSite`);
       tests/adapters-session-logout.test.ts 'logout
       revokes this identity and clears credentials'
       (decides a revocation row lands for the
       signed-out identity);
       tests/account-chrome-placement.test.ts 'Sign out
       is the last control in both headers' and 'Sign
       out leaves both sidebars' (decide where the
       control sits);
       tests/api-token-exchange-revocation.test.ts 'a
       sign-out in one jar refuses the same
       identity's refresh in another' (decides the
       identity's one stamp refuses another jar's
       live jti, in a refresh chain of its own, at
       its next refresh); exploratory — the live
       navigation to `auth` and the Back-bounce
- [ ] **B24** Open the app in two tabs (both signed in). Click "Sign out" in tab A, then trigger a fetch in tab B (navigate within it). PASS: tab B's next request 401s against the shared revocation ledger and bounces to `auth` — eventual cross-tab convergence, no corruption.
  Pin: tests/browser/two-jars.test.ts 'two tabs share
       the cookie; sign-out in one bounces the other'
       — the same pin as SV9, which this case
       duplicates almost exactly;
       tests/api-token-exchange-revocation.test.ts
       'refresh on a logged-out but live jti is the
       revocation, not reuse' (decides the shared
       ledger itself rejects a presented credential
       nowhere near expiry — a live jti under a logout
       stamp, no cookie in play; the ledger bites at
       refresh, and tests/api-token-gate.test.ts 'a
       logout-everywhere does not kill a live access
       token' pins that a live ACCESS token is not the
       ledger's to refuse before exp); exploratory —
       the live in-memory-access-token nuance before
       navigation (same as SV9)

### Zero-membership landing (org gate)

> Setup for B25–B29: these exercise the boot/login org gate that lands a ZERO-membership identity on its pending invitations (accepting one grants the first membership and unblocks every org-scoped route). The mock seed provides that identity: Riley Okafor, `seed-data+riley.okafor@fusionangle.com` — login-capable (its `username<TAB>password` line prints on crank stdout with the other demo sign-ins), holder of ZERO membership rows, with one seeded PENDING invitation from Stark Industries. Sign in as Riley with the stdout credentials to enter the zero-membership state. The member panel's Remove, `postMembershipRemoval`, puts an accepted membership to `removed` but not the last accepted admin, so a zero-membership identity can also be MADE: remove a seeded member's accepted membership, then sign in as them. Do NOT accept (or decline) the pending invitation while B25–B29 are in flight — accepting grants the first membership and breaks B26/B29 on the same pass — and leave it pending until G52 (V8, V13, and V14 need it pending). `getOrganizations` is fenced to the derived membership ledger, so an identity that truly reaches no org lands here regardless of how it got there.

- [ ] **B25** From the zero-membership state (Riley Okafor before B28; Marcus Johnson after it — either drives the same gate), click "Sign out", then sign in again with that member's credentials. PASS: the `refresh_token` cookie is cleared (`Set-Cookie` `Max-Age=0`) — sign-out is not org-fenced; a zero-membership identity must still revoke. Lands directly on `invitations/index.html` — NOT the `?return=` target and NOT the dashboard "Something went wrong" card; no flash of the dashboard shell (the auth-page short-circuit decides before the first navigation). Sidebar renders the member chip from token claims with NO org switcher. Navigating Back after sign-out does not boot into the account.
  Pin: tests/api-identity-token-revocations-self.test.ts
       'org-less self-revoke PUT 201s and clears the
       refresh cookie' (a zero-reachable-org identity's
       self-revoke 201s, clears `refresh_token` with
       `Max-Age=0`, and records a revocation row —
       sign-out is not org-fenced); tests/session-holder.test.ts
       'an empty reachable set has none' (decides
       `sessionHasReachableOrganization()` is false for
       that identity — the auth-page predicate that
       short-circuits a fresh sign-in straight to
       `invitations` before the return target ever
       loads); exploratory — the live landing, the chip
       with no switcher, and the Back-navigation guard
- [ ] **B26** From the zero-membership state (Riley Okafor before B28; Marcus Johnson after it — either drives the same gate) while signed in, open `dashboard/index.html` (or any org-gated page) directly and reload (Cmd-R). PASS: redirected to `invitations/index.html` by the boot org gate — no dashboard error card, no retry loop (the returning-user path, not just fresh login).
  Pin: tests/boot-organization-gate.test.ts
       'invitations page keeps an empty organization
       list' (its `resolveOrganizationGate([],
       'dashboard')` assertion — the boot gate's
       bounce-to-invitations branch); exploratory —
       the live reload and the absence of an error
       card or retry loop
- [ ] **B27** As the zero-membership identity, land on `invitations/index.html`. PASS: the page renders and STAYS — no redirect loop (the gate's self-guard exempts the invitations page); it shows the seeded pending invitation card — the organization's name, "Stark Industries", as the title, one sub-line "Invited by Tony Stark · " followed by the invited date and expires in N days, a Pending state badge, and Accept / Decline buttons. Click neither — B29 still needs the zero-membership state. The seeded pending invitation is sent on the seed's day and expires a year after it (`MOCK_SEED_INVITATION_LIFETIME_DAYS`), so Accept and Decline are on the card whatever day the walk is seeded. An expired pending invitation does not show and cannot be accepted (409).
  Pin: tests/boot-organization-gate.test.ts
       'invitations page keeps an empty organization
       list' (its `resolveOrganizationGate([],
       'invitations')` assertion returns the empty
       list itself, not `null` — the self-guard);
       tests/mock-data-unaffiliated-identity.test.ts
       'the membership wire carries neither name'
       (decides the list read carries no name);
       tests/mock-data-unaffiliated-identity.test.ts
       'the seeded invitee reads Stark and Tony Stark'
       (decides the seeded invitation's two name
       reads);
       tests/presenter-invitation-list.test.ts 'a
       pending invitation shows the absence marker
       and Accept / Decline' (decides the card with no
       names, including expires in N days);
       tests/presenter-invitation-list.test.ts 'a
       pending invitation names its organization and
       inviter' (decides the organization's name as the
       title and the "Invited by" prefix on the date
       line) and 'a refused row keeps its names and
       drops its expiry' (decides a refused, revoked
       row keeps its names and drops its expiry);
       tests/browser/invitations.test.ts 'the seeded
       invitee sees who invites them (B27)' (decides
       the rendered seeded card names Stark and Tony
       Stark);
       tests/presenter-invitation-list.test.ts 'an
       expired pending invitation does not show';
       tests/adapters-invitations.test.ts
       'getInvitations omits an expired pending
       invitation';
       tests/api-invitation-expiry.test.ts 'accept
       after expires_at is 409 and the head stays
       pending';
       exploratory — the live stay (no redirect loop
       after the card renders) and the rest of the
       rendered seeded card: its date line, Pending
       badge, and Accept / Decline buttons
- [ ] **B28** As the demo admin, open Marcus Johnson in the member panel (`seed-data+marcus.johnson@fusionangle.com` — a seeded single-seat Stark member no later case needs; remove no one else), click Remove, confirm in the alertdialog (its copy says access ends at the next token refresh). PASS: a "Member removed" toast, the roster no longer lists them. The write is `postMembershipRemoval`: the held membership, `accepted` → `removed`. Sign in as that member. PASS: lands on `invitations/index.html` — the gate fires for a made orphan exactly as for the seeded one. Then sign in as an untouched seeded member (e.g. the demo admin) and load a gated page. PASS: lands on the `?return=` target / dashboard as before — the org gate does not fire for an identity that reaches an org (B16/B18 unaffected). Also confirm the demo admin's own panel shows no Remove — it is Stark's only accepted admin. After PASS, sign back in as Riley for B29.
  Pin: tests/api-organization-member-seat.test.ts
       'the last admin seat refuses removal' (decides
       the guard) and 'an admin seat beside another
       admin is removable, the actor's own included'
       (decides self-removal); tests/presenter-member-detail.test.ts
       'a removable seat renders Remove and its
       confirm dialog' and 'the last admin seat offers
       no Remove' (decide the affordance);
       tests/adapters-members.test.ts
       'postMembershipRemoval removes the membership'
       (decides the latched PUT to `removed`);
       exploratory — the live removal, the made
       orphan's landing, and the untouched member's
       landing on the target; no test exercises
       `resolveOrganizationGate` with a non-empty
       organization list against a page other than
       `invitations`
- [ ] **B29** As the zero-membership identity, open `design-system/`. PASS: renders normally with NO redirect to invitations — the org gate guards auth-gated pages; public pages degrade to the unscoped sidebar (B19).
  Pin: tests/page-registry.test.ts 'public pages are
       auth-exempt only' (`design-system` carries
       `requiresAuth: false`, so `bootApp` never runs
       the org gate on it); exploratory — the live
       render with no redirect

### Forgot password and set-password (`auth/index.html?mode=forgot`, `auth/set-password.html`)

> Note: the origin's mail lands in the outbox directory the origin prints as `Outbox:` — one `<id>.txt` file per message, holding `From`, `To`, `Subject`, and `Purpose` lines, a blank line, and the text, whose link names `FA_PUBLIC_ORIGIN`. `Purpose` is `sign-up`, `invitation`, or `password-reset`, the stream a provider would send it on. Start B30 signed out, in one browser; B33 ends signed in as `seed-data+tony.stark@fusionangle.com`, B34 runs on in that browser, and B36 and B37 sign in and out as they say. The edge refuses a client address's sixth request within a minute to `authentication/authorize`, `authentication/password-tickets/`, `authentication/sign-ups/`, and the token door's code exchange (a refresh and an exchange are not counted), and every browser on one machine is one client address: a case that says to wait a minute waits for that.

- [ ] **B30** Open `auth/index.html`, type `seed-data+tony.stark@fusionangle.com` in Email, and click "Forgot password?". PASS: the page switches to forgot mode with the address still typed — title "Forgot your password?", the subtitle "Enter your email to get a link that sets a new one.", and a submit button reading "Send link". Submit. PASS: the one notice "If an account uses that address, a link to set a password is on its way. If you were invited and have not yet set a password, ask your organization admin to send the invitation again." appears, and one new file lands in the outbox whose `To` is that address and whose text holds a link of the form `<origin>/auth/set-password.html#token=<43 characters>`.
  Pin: tests/browser/set-password.test.ts 'forgot,
       the link, a new password, the dashboard';
       tests/browser/set-password.test.ts 'an address typed
       before forgot password is kept'; exploratory — the
       live mode title, subtitle, and button text
- [ ] **B31** In forgot mode, submit an address no account uses (`nobody@example.com`). PASS: the same notice as B30, word for word, and no new file in the outbox. The page cannot tell the two apart.
  Pin: tests/browser/set-password.test.ts 'forgot shows
       the same page for a known address and an unknown
       one'; tests/api-forgot-password.test.ts 'the answer
       is the same whether or not the address names
       anyone'
- [ ] **B32** Wait a minute after B31 (this case sends four counted requests, B30 and B31 one each). Then, in forgot mode, submit an address not yet asked for this hour (`nobody.else@example.com`) four times. PASS: the first three answers are the B30 notice; the fourth is "Too many requests. Wait a while, then try again." as the form's alert above Email, the notice is gone, and Email is not marked invalid. An address an account uses is counted the same way, three to the hour, and its fourth ask mails nothing.
  Pin: tests/browser/set-password.test.ts 'forgot says so
       when an address is asked for too often';
       tests/api-forgot-password.test.ts 'the forgot counter
       refuses past its limit, for an address that names no
       one as for one that does'
- [ ] **B33** Wait a minute after B32 (this case sends two counted requests, authorize and the code exchange). Open the link from a B30 outbox file. PASS: `auth/set-password.html` shows "Set your password", the hint "Choose a password of at least 15 characters.", and New password and Confirm password fields; the address bar shows no `#token=` fragment once the page has loaded. A password under 15 characters, or two that differ, is refused on the page with no request sent. Submit a matching password of 15 or more characters. PASS: the page signs in and lands on `dashboard/index.html`.
  Pin: tests/browser/set-password.test.ts 'forgot, the link,
       a new password, the dashboard'; tests/browser/set-password.test.ts
       'a short or mismatched password is refused before
       sending'; exploratory — the live
       fragment removal from the address bar. Layer 2
       alone pins the answer where the password is set and
       the sign-in after it fails, "Your password was set,
       but sign-in did not finish. Sign in to continue.":
       tests/browser/set-password.test.ts 'a
       refusal at the token door after the set sends the
       person to sign in' and 'a fault at the token door
       after the set sends the person to sign in'
- [ ] **B34** Open the B33 link again after it set the password, and submit a matching password of 15 or more characters. PASS: the form gives way to "This link is no longer valid." with an "Ask for a new one." link to `auth/index.html?mode=forgot`, and that link holds the focus. Then open `auth/set-password.html#token=abc`, and `auth/set-password.html` with no fragment. PASS: each shows the same refusal at once, with no form, and sends no request to `authentication/authorize` or `authentication/password-tickets/`. Boot's session probe, a POST to `authentication/token`, is expected: here a refresh of the session B33 left.
  Pin: tests/browser/set-password.test.ts 'a spent link
       shows the refusal and the way to ask again';
       tests/browser/set-password.test.ts 'a page with no
       token sends no ticket request'
- [ ] **B35** The seed holds no person without identity PII, who is the person mailed a link whose fragment ends `&name`; an invitation to a new address makes one, and AA5 walked that link live, so the walk scores this case from AA5 and its pin. Where an origin holds such a person, open that link. PASS: the page also shows a "Your name" field; submitting it blank is refused with "Name is required"; a name and a matching password of 15 or more characters set the password and land on `invitations/index.html` where the person holds no seat, else on `dashboard/index.html`.
  Pin: tests/browser/set-password.test.ts 'the server asks
       for a name; a blank one is no name' (a person with
       no seat, landing on `invitations/index.html`)
- [ ] **B36** Wait a minute after B34. This case sends at most five counted requests, the most a minute allows: a sign-in and its code exchange where one is needed, then the ask, the set, and its code exchange. In the first browser, where B33 left `seed-data+tony.stark@fusionangle.com` signed in (sign in with the password B33 set if it is not), stay signed in. In a second browser, or a private window, ask for a link for that address, open it, and set another password; from here on that password stands. Back in the first browser, load `dashboard/index.html`. PASS: it lands on `auth/index.html`, signed out, with no error toast, and stays there; `ideas/index.html` lands there too.
  Pin: tests/browser/set-password.test.ts 'a reset in one
       browser signs the other out at its next page'; 'an
       exchange refused at boot lands signed out on sign-in'
       (Layer 2 alone: the session ends between boot's
       refresh and its exchange)
- [ ] **B37** Wait a minute after B36. This case also sends five counted requests before its PASS, and two more after a wait. In the first browser, signed out by B36, sign in as `seed-data+tony.stark@fusionangle.com` with the password B36 set. Still signed in, ask for a link for David Kim's address, `seed-data+david.kim@fusionangle.com` (a seeded Wayne-only member no later case signs in as, so his seeded password may stop working), open it in that same browser, and set a password. PASS: it lands on `dashboard/index.html` signed in as David Kim, whom the sidebar names, not as demo. Then wait a minute and sign in as the demo admin, `seed-data+tony.stark@fusionangle.com`, with the password B36 set, before section C.
  Pin: tests/browser/set-password.test.ts 'a link opened
       while signed in as another replaces that session'

### Sign-up (`auth/index.html?mode=sign-up`, `auth/set-password.html#sign-up=`)

> Note: the B30 note holds here; an address may ask three times in 24 hours, and a client address ten. Run B38 to B40 on a fresh seed, in a private window, so the first browser stays signed in as `seed-data+tony.stark@fusionangle.com` for section C.

- [ ] **B38** Wait a minute after B37 (this case sends three counted requests: the ask, the redemption, and its code exchange). In a private window, open `landing/index.html` and click "Sign Up". PASS: `auth/index.html?mode=sign-up` opens in Sign Up mode (B10). Submit `sign-up.walk@example.com`. PASS: the one notice "Check your email. We have sent a message to that address with what to do next." appears with no navigation, and one new outbox file lands whose `To` is that address, `Purpose` `sign-up`, `Subject` "Finish signing up for Fusion Angle", and whose text holds a link of the form `<origin>/auth/set-password.html#sign-up=<token>`, to be opened within 24 hours. Open it. PASS: the page reads "Finish signing up", shows the address read-only, and asks for "Your name", "Organization name", and a new password twice; the address bar keeps `#sign-up` and no token. Submit a name, an organization name, and a matching password of 15 or more characters, under "Create account". PASS: it lands on `dashboard/index.html`, signed in as that name, in an organization of that name, whose Organization page shows the name alone and "—" for Next Billing (G9).
  Pin: tests/browser/sign-up.test.ts 'a stranger signs
       up from the landing page';
       tests/browser/sign-up.test.ts 'the token is nowhere
       the page can be read';
       tests/browser/empty-organization.test.ts 'a new
       organization shows its four empty fixes';
       tests/landing-hero.test.ts 'landing hero signs up
       then signs in'; tests/client-sign-up.test.ts
       'asking for a link posts the address alone';
       tests/api-sign-up-request.test.ts 'each address
       gets exactly one mail of its kind';
       tests/set-password-link.test.ts 'a sign-up link
       reads its token and address';
       tests/set-password-link.test.ts 'a sign-up link
       leaves only its key in the address';
       tests/set-password-link.test.ts 'each link kind
       titles its own form';
       tests/client-sign-up.test.ts 'finishing sends the
       token and password on the credential line';
       tests/api-sign-up.test.ts 'the link makes the
       account and signs it in (free)'; exploratory — the
       outbox file
- [ ] **B39** In the private window, sign out, open `auth/index.html?mode=sign-up`, and submit `seed-data+tony.stark@fusionangle.com`. PASS: the same notice as B38, word for word. One new outbox file lands whose `To` is that address, `Purpose` `sign-up`, and `Subject` "You already have a Fusion Angle account", whose text holds `<origin>/auth/` and `<origin>/auth/?mode=forgot` and no token. The page cannot tell the two apart.
  Pin: tests/browser/sign-up.test.ts 'a registered
       address sees the same page and gets the other
       mail'; tests/api-sign-up-request.test.ts 'the
       answer is the same whatever the address';
       tests/api-sign-up-request.test.ts 'each address
       gets exactly one mail of its kind'; exploratory —
       the outbox file
- [ ] **B40** In the private window, open the B38 link again and submit a name, an organization name, and a matching password of 15 or more characters. PASS: the form gives way to "This link is no longer valid." with a "Sign in." link to `auth/index.html`, which holds the focus, then "Ask for a new one." to `auth/index.html?mode=sign-up`; no account or organization is made. Then open `auth/set-password.html#sign-up`. PASS: the same refusal at once, with no form.
  Pin: tests/browser/sign-up.test.ts 'a used, a
       damaged, and a bare link each refuse and offer both
       ways on'; tests/api-sign-up.test.ts 'every refused
       link answers sign-in's 401, whole, and stores
       nothing (free)'; tests/set-password-link.test.ts 'a spent
       sign-up link offers sign in, then ask again';
       tests/set-password-link.test.ts 'a sign-up key
       without its token is a spent sign-up'

---

## C. Core: Dashboard

- [ ] **C1** Navigate to `dashboard/`. PASS: page loads with sidebar, header, and main content area.
  Pin: tests/browser/sidebar.test.ts 'collapse and
       expand transition the sidebar width';
       tests/browser/sign-in.test.ts 'sign-in lands
       on the dashboard as the seeded admin';
       exploratory — the header and main content
       area rendering
- [ ] **C2** Sidebar shows navigation links
  under five headings, in this order: Strategy
  (Dashboard, Organization), Pipeline (Ideas,
  Projects), Operations (Flows, Records,
  Workbox), Account (Members, Identities,
  Billing), Developer (API, Design System).
  PASS: all 5 headings and 12 links present, in
  order, and styled; collapsed, the headings
  hide and a rule separates the groups. Source of
  truth: `PAGE_REGISTRY` (entries with
  `inSidebarNav: true`, and their `navGroup`) and
  `NAV_GROUPS` in
  `web-app/app/page-registry.ts`.
  (Teams, People, Roles, Crews, Company,
  Activity Feed, and Profile sidebar entries
  have been retired — the current user's
  detail is reachable via the sidebar account/
  member chip (the old header greeting that also
  linked to it has been removed); humans and AIs
  both live on the Members page.)
  Pin: tests/nav-items.test.ts 'sidebar links sit
       under their headings in order';
       tests/browser/sidebar.test.ts 'collapsed, the
       headings hide and a rule parts the groups';
       exploratory — the rendered styling
- [ ] **C2a** Open API from the sidebar. PASS: the
  view-as switch (Everyone chosen), the search box, the
  Start here card, and the elevation SVG in
  `#api-elevation` are all visible. Click the grid's
  first endpoint (an open circle: no token). PASS:
  `#api-room h1` is visible and non-empty; the pane is
  not blank. Click Back, then type `/`. PASS: focus is
  in the search box. Type `flows`. PASS: the Start here
  card and the grid hide, a count reads `N matches`,
  and every hit names a flow URI. Press Enter. PASS:
  the first hit opens. Click Back, empty the box. PASS:
  the hits and the count are gone and the grid
  returns. Choose Member. PASS: every diamond
  (organization admin only) on the grid dims while the
  circles, filled and open, stay lit, each keeping its
  shape; type `identities` and the diamond hits dim
  too, each still reading "organization admin only".
  Choose Organization admin. PASS: nothing is dimmed.
  Pin: tests/browser/api-documentation.test.ts
       'circle click paints a room'; same file, 'typing
       in search narrows to a known endpoint; Enter
       opens it; / focuses the box', 'Enter typed
       straight after a narrowing query opens the first
       hit', 'emptying the search clears its hits and
       leaves ArrowDown to the box', and 'choosing
       Member dims an organization-admin-only endpoint
       and leaves a member one lit';
       tests/api-documentation-search.test.ts "'flows'
       finds the flow URIs"; exploratory — the live
       look of the dimmed grid in both themes
- [ ] **C2b** Walk the guided start against the walk
  origin, in a POSIX shell with `openssl`. In API, click
  Start here's **Sign in**. PASS: `#api-room h1` reads
  `Sign in`; five shell lines and two exchanges show,
  each with a Copy button, and each curl names this
  origin, never `$ORIGIN`. In the shell, set `USERNAME`
  and `PASSWORD` to one of the seeded sign-ins the
  deploy printed whose password no case has changed
  (not demo's or David Kim's, which B36 and B37 set);
  never paste either, or any code, token, or cookie,
  into the scorecard. Copy step 1's
  `OPERATION_ID` line and run it before each call.
  Copy and run its `VERIFIER` and `CHALLENGE` lines.
  Copy the first curl, run it with
  `> answer.txt` appended, then run the `CODE` line as
  `{ LINE; } < answer.txt`. PASS: the answer's status
  is 200, it carries `authentication-info: code=…`,
  and `$CODE` is set. Copy the second curl and run it
  the same way, then the `TOKEN` line. PASS: the
  answer's status is 200, it carries
  `authentication-info: access_token=…` and a
  `set-cookie: refresh_token=…`, and `$TOKEN` is set.
  Score by status and presence alone.
  Pin: tests/api-documentation-guided-start.test.ts
       'the sign-in lines sign the member in' and 'the
       OPERATION_ID line mints an identifier', and
       "step 1's lines set every variable its curls
       send"; tests/browser/api-documentation.test.ts 'every
       step hash paints its title' and 'opening an
       endpoint shows its sample with $ORIGIN replaced';
       exploratory — the copied lines and calls,
       pasted, sign in against a real origin
- [ ] **C3** Header shows search bar and company
  stats as structured tiles (the organization control,
  then per-stat value +
  Ideas / Projects / Flows labels separated by
  `header-stat-divider` dividers — the counts track
  the current working data and change as you create
  or convert, so don't assert exact numbers).
  PASS: elements visible and styled. The old "Good
  {morning/afternoon/evening}, {name}" greeting is gone.
  The stat strip (`#header-stats`) leads with the
  organization control: for a member of two or more
  organizations the `<select class="org-switcher">`
  (G36), otherwise the one organization's name as a
  `header-stat-label`. The pending-invitations bell may
  appear at the top bar — see V3.
  Pin: tests/header-organization.test.ts 'two
       organizations render the switcher';
       tests/header-organization.test.ts 'one
       organization renders the name as text';
       exploratory — the rendered header and the
       absence of the retired greeting
- [ ] **C4** Dashboard renders 4 surfaces in order: three
  goal-gauge cards (Time, Cost, Impact; each one half
  circle filled to the current value, with a tick at the
  baseline, the track tinted good, on track, and bad, and
  a line of words under it such as "Baseline 658d · 27%
  under baseline · lower is better"), stacked in a narrow
  left column, and beside them an Objectives box filling
  the remaining width at matching height
  (`.dashboard-overview-objectives
  .objective-aggregates-card`, `width: 100%`,
  `height: 100%`); the two stack full width only under
  768px; card title "Objectives". Sign in as
  the demo admin (`seed-data+tony.stark@fusionangle.com`, Tony Stark) with
  Stark Industries active — surfaces carry seeded scores,
  not zeros. PASS: all 4 render with baseline and current
  values; each card shows its arc,
  baseline tick, and words; the Objectives box shows one
  row per objective, each with a small goal gauge, its
  words, and a sparkline trendline. A `—` Impact or a `data-empty` row
  is a FAIL.
  Pin: tests/adapters-dashboard.test.ts
       'getDashboardGauges returns the three sibling
       gauges'; tests/adapters-dashboard.test.ts
       'getDashboardGauges marks Time and Cost as
       ratio'; tests/adapters-dashboard.test.ts
       'getDashboardGauges marks Impact as bipolar';
       tests/presenter-dashboard-objective-aggregates.test.ts
       'renders one row per active objective';
       tests/presenter-dashboard-objective-aggregates.test.ts
       'row renders the goal gauge SVG';
       tests/presenter-dashboard-objective-aggregates.test.ts
       'row renders colored segments and dots';
       tests/presenter-dashboard-objective-aggregates.test.ts
       'heading reads "Objectives"';
       tests/objectives-card-width.test.ts 'the
       Objectives card fills its grid column';
       tests/objectives-card-width.test.ts 'from 768px the
       card stands beside the gauges';
       tests/objectives-card-width.test.ts 'the overview
       stands in one column on a phone';
       exploratory — the visual order/layout of the 4
       surfaces and the painted arcs and zones
- [ ] **C5** Sidebar navigation links all function correctly. PASS: clicking a sidebar link navigates to the expected page.
  Click `.sidebar-nav-item`, never `#sidebar-toggle`
  (the brand is collapse, and a screenshot-xy click
  there is the Apple menu).
  Pin: exploratory — each link's live navigation
- [ ] **C6** Scroll the dashboard at 1280×800. PASS:
  the sidebar stays fixed while the main content
  scrolls beside it. The window is the scroller — the
  `.main-content` wrapper sets no overflow and
  `.sidebar` is `position: fixed` — and CDP wheel and
  key scrolls stall on a tab that is not composited,
  so drive with `Runtime.evaluate`: from `scrollY` 0
  (`window.scrollTo({top: 0, behavior: 'instant'})`
  first; `behavior: 'instant'` keeps a page
  `scroll-behavior` from animating any of these
  calls), read
  `#main-content`'s `getBoundingClientRect().top`
  as t, then
  `window.scrollTo({top: document.documentElement.scrollHeight, behavior: 'instant'})`
  and read `window.scrollY` as d. PASS: d > 0;
  neither `html` nor `body` computes `overflow-y:
  hidden` or `overflow-y: clip`; `#desktop-sidebar`'s
  rect `top` is still 0; `#main-content`'s rect `top`
  is t − d. A computed `overflow-y: hidden` or `clip`
  on `html` or `body` is FAIL whether or not the page
  fits. Otherwise, if d = 0, `#main-content`'s rect
  `bottom` is at most `window.innerHeight`, and its
  `scrollHeight` is at most its `clientHeight`, the
  page fits the window: set
  `Emulation.setDeviceMetricsOverride` to 1280×400
  with `deviceScaleFactor: 1` and `mobile: false`, and, once
  `window.innerHeight` reads 400 (BLOCKED, naming the
  override, if it has not within a few seconds), drive
  again; BLOCKED, not FAIL, naming that, only if it
  still fits. End with
  `Emulation.clearDeviceMetricsOverride` if you set it,
  confirm `window.innerHeight` reads 800, and
  `window.scrollTo({top: 0, behavior: 'instant'})`.
  Pin: exploratory — the sidebar's fixed position
       while the main content scrolls
- [ ] **C7** Check that seed data populates all 4 dashboard
  surfaces (three goal-gauge cards + Objectives box). PASS:
  no "No data" empty states on a fresh mock-data load.
  NOTE: the mock seed now spans TWO orgs (Stark Industries + Wayne
  Enterprises; the demo admin belongs to both) and the
  dashboard is scoped to the ACTIVE org, so its header and
  gauges show that org's portion — not global totals. Counts
  are tolerant lower bounds, not equalities (the seed
  grows): for active-org Stark expect ~6 ideas, ~16
  projects, ~4 flows, 4 objectives, plus the roster (~6
  humans — 5 single-org seeded members + Tony Stark, the
  both-org admin; the System member authors seed events but
  is excluded from the roster — and ~4 AIs; AA5 and AA7a
  each add one before C runs).
  Global raw mock totals are larger (~11 ideas, ~17
  projects, ~5 flows across both orgs). A `—` Impact or a
  `data-empty` row is a FAIL.
  Pin: tests/adapters-dashboard-mock-seed.test.ts 'mock
       seed produces portfolio Impact baseline +50';
       tests/adapters-dashboard-mock-seed.test.ts 'mock
       seed produces per-objective baseline means';
       exploratory — the tile counts against the stated
       bounds and the absence of any "No data" empty
       state on the other surfaces

---

## D. Core: Ideas Workflow

Every case below assumes the active organization is
Stark Industries, except where a case names a switch
to Wayne Enterprises: D16 switches out and back on
its own; D20 switches out and D24 switches back,
covering the D20–D24 run between them.

### Ideas List (`ideas/`)

- [ ] **D1** Navigate to `ideas/`. PASS: list shows
  the active org's ideas as cards (≥ 6 for Stark on
  the mock seed — the list is org-scoped, so this is
  a tolerant lower bound, not the global 11; note the
  org-scoped reads can take 5–8s to paint, so wait
  for the cards before asserting empty), each with a
  drag-handle grip, title, status badge, and (for
  approved ideas) a Convert button. Ideas represent
  the problem-and-proposed-solution shape and do not
  carry time/cost/impact estimates; those fields live
  on projects created by conversion.
  Pin: tests/presenter-idea.test.ts
       'IdeaListPresenter.renderList renders one card
       per idea in position order with a grip in the
       all view' (decides one card per idea, position
       order, and the grip in the unfiltered view);
       tests/presenter-idea.test.ts
       'IdeaPresenter.buildCard renders the title,
       state badge, and card data attributes' (decides
       each card's title and status badge render);
       tests/presenter-idea.test.ts
       'IdeaPresenter.buildCard exposes a Convert
       affordance only for approved ideas' (decides
       the Convert button on approved cards);
       exploratory — the live ≥ 6 count and the
       5–8s paint timing
- [ ] **D2** Each idea row shows a lifecycle status
  badge (Active, In Review, Approved, Promoted, Sent
  Back, or Archived); an active idea missing a
  required field, or an idea in any state with no
  submission recorded, also shows a single
  "Incomplete" readiness pill (warning tone) — ready
  ideas show no pill. The seed records a submission
  for every idea, so on the walk the pill appears
  only on active, not-ready ideas. PASS: the status
  badge always renders, and the Incomplete pill
  appears only on active, not-ready ideas — an
  invariant true of every row regardless of which
  ideas happen to be `active` at this point in the
  walk.
  Pin: tests/presenter-idea.test.ts
       'IdeaPresenter.buildCard renders the Incomplete
       pill only for active ideas missing a required
       field' (decides the pill's exact condition: it
       renders for an active+incomplete idea and not
       for a ready or non-active one);
       tests/presenter-idea.test.ts
       'IdeaPresenter.buildCard marks an idea with no
       submission Incomplete in any state' (decides a
       missing submission alone shows the pill);
       tests/presenter-idea.test.ts
       'IdeaPresenter.buildCard renders the title,
       state badge, and card data attributes' (decides
       the badge always renders); exploratory — the
       live rendering across whichever ideas are
       `active` when the explorer reaches this case
- [ ] **D3** On arrival the first card's idea is open
  in the panel beside the list. Click another idea's
  card. PASS: its idea opens in the panel, the page
  stays on `ideas/index.html`, the address gains
  `?id=<id>`, and only that card carries
  `aria-current="true"`. A click on the title, or
  Enter with the title focused, opens it the same
  way. A Cmd/Ctrl-click on the title opens it in a
  new tab instead.
  Pin: tests/browser/ideas.test.ts 'the ideas page
       opens the first idea beside the list'; 'a
       card click opens its idea in the panel and
       names it in the address'; 'a card's title
       opens its idea in place, by click and by
       Enter' (decides neither follows the link, and
       focus stays on the title); 'a modified click
       on a card's title is left to the link'
       (decides the page leaves that click to the
       browser); exploratory — the new tab
- [ ] **D4** "Create idea" button ("Create" on
  mobile) is visible. PASS: clicking it navigates to
  `ideas/create.html`.
  Pin: exploratory — the live button and navigation
       (no CLI or browser test clicks the button)

### Idea Create Form (`ideas/create.html`)

- [ ] **D5** Page loads showing a single-page form
  with six conversationally-labeled fields: "Give
  your idea a clear title" (Title), "What problem
  does this solve?" (Problem Statement), "Who will
  benefit from this?" (Target Users), "How would you
  solve this?" (Proposed Solution), "What outcome do
  you expect?" (Expected Outcome), "How would you
  measure success?" (Success Metrics). Parentheticals
  are conceptual field names (draft keys: title,
  problemStatement, targetUsers, proposedSolution,
  expectedOutcome, successMetrics), not DOM field
  ids; the prompt is the visible label. DOM ids for
  selectors:
  `idea-create-field-title|problem|target|solution
  |outcome|metrics`. PASS: all six fields visible.
  Pin: tests/presenter-idea.test.ts
       'IdeaCreatePresenter.render enables submit and
       echoes draft values into the form fields'
       (decides all six fields exist and render — a
       filled draft's title, problem, target users,
       solution, outcome, and metrics values all
       appear in the output); exploratory — the six
       specific conversational prompt strings and
       their DOM ids (no test asserts the individual
       labels)
- [ ] **D6** With any required field empty, click
  "Submit Idea". PASS: an error toast reads
  "Title, problem, solution, and outcome are
  required"; the page does not navigate. The
  button stays clickable (no `disabled`
  attribute — validation is post-click).
  Pin: tests/presenter-idea.test.ts
       'ideaCreateDraftIsComplete requires title,
       problem, solution, and outcome' (decides
       exactly which four fields gate the click
       handler's toast); tests/presenter-idea.test.ts
       'IdeaCreatePresenter.render keeps submit
       clickable while the draft is empty' (decides
       the button carries no `disabled` attribute);
       exploratory — the live toast text and the
       no-navigation outcome
- [ ] **D7** Fill in all required fields (Title,
  Problem Statement, Proposed Solution,
  Expected Outcome). PASS: the button stays
  clickable (there is no disabled→enabled
  transition). Submit itself is D8.
  Pin: tests/presenter-idea.test.ts
       'IdeaCreatePresenter.render enables submit and
       echoes draft values into the form fields'
       (decides the button still carries no
       `disabled` attribute once every field is
       filled — the other half of the no-transition
       claim); exploratory — the live typing and
       field echo
- [ ] **D8** Click "Submit Idea". This creates a new,
  `active` Stark idea — D18 submits it for review.
  PASS: navigates to `ideas/index.html`, where the
  new idea now appears on the list, open in the
  panel.
  Pin: tests/adapters-ideas.test.ts
       'postIdeaCreation persists via GET and records
       the initial state event' (decides the create
       call the click handler makes persists the idea
       and its opening state event — the data-layer
       reason it can appear on the list);
       tests/browser/idea-create.test.ts 'a created
       idea opens beside the ideas list' (decides the
       click, the navigation, and the new idea open in
       the panel, named in the address, its card
       current); exploratory — the created idea's
       `active` state (a production-source fact,
       `web-app/ideas/create.ts:54`, not something the
       adapter test's own 'active' literal can decide)
(No manual browser case for a create whose write
fails — the walk cannot fail a request on demand.
tests/browser/idea-create.test.ts is the coverage: a
lost idea write toasts "Failed to create idea"; a lost
submission write toasts that the idea was created but
its submission was not recorded.)

- [ ] **D9** Navigate to `ideas/create.html` again —
  D8 left you on the list, not the create form. Click
  "Cancel". PASS: navigates to `ideas/` list.
  Pin: exploratory — the live click and navigation
       (no CLI or browser test exercises this page's
       click handler)

### Idea Panel (`ideas/index.html?id=<id>`)

The open idea sits beside the list on `ideas/`; below
1024px it stacks under the list. Beside it in a window at
least 600px tall, the list and the panel each scroll on
their own and the page does not; in a shorter window the
page scrolls (tests/browser/list-fit.test.ts). `ideas/detail.html` is
gone.

- [ ] **D10** Navigate to
  `ideas/index.html?id=<id>` (a real identifier
  from the Ideas list). PASS: the panel opens that
  idea, with its title, status badge, and
  "Submitted by [name] @ [date/time]" in its
  header.
  Pin: tests/adapters-ideas.test.ts 'getIdea finds
       submission for one idea' (decides the
       submitter name and timestamp the header line
       reads from); tests/browser/idea-incomplete.test.ts
       'saving an incomplete idea records its creator'
       (decides the live "Submitted by … @ …" header
       renders in the panel); exploratory — the
       header's layout beside the title and status
       badge
- [ ] **D11** Page displays one card: Problem & Solution (Problem Statement,
  Target Users, Proposed Solution, Expected Outcome, Success Metrics).
  PASS: every field the idea carries is rendered;
  an empty optional field (Target Users or Success
  Metrics, on some seeded ideas) shows an em dash
  rather than blank space. No Details or Estimates
  cards.
  Pin: exploratory — the live card layout
       (`buildProblemSolutionReadonlyCard` in
       web-app/app/presenters/idea.ts renders through
       renderUpdate's DOM slots; this section's own
       test file excludes those methods from its
       coverage by choice, not because Layer 1 cannot
       reach them — `makeRecordingContainer` in
       tests/presenter-project-detail-impact.test.ts
       renders an equivalent DOM-slot shell under
       `deno test`, so this is a Layer 1 gap, not a
       Layer 2 one)
- [ ] **D12** Click "Edit" button. PASS: text fields become editable inputs/textareas, Save and Cancel buttons appear, Edit button hides.
  Pin: exploratory — the live edit-mode toggle (the
       page's `handleIdeaActions` click switch has no
       CLI or browser test)
- [ ] **D13** Modify a field (e.g. Problem Statement or Expected Outcome), click "Save". PASS: toast "Idea saved" appears, page returns to view mode with updated data.
  Pin: tests/presenter-idea.test.ts
       'ideaPatchFromDraft maps camelCase draft to
       snake_case entity columns' (decides the edited
       field lands in the write payload the Save
       button builds); tests/adapters-ideas.test.ts
       'putIdea persists changes' (decides the write
       persists via a fresh read);
       tests/browser/ideas.test.ts 'a save returns the
       panel to reading and reads its idea once'
       (decides the return to view mode with the saved
       title, and that the save's change notice starts
       the one read of the saved idea); exploratory —
       the live toast

(No manual browser case for an idea whose submission
was never recorded — a create that lost its second
write. The seed holds none and the walk cannot lose a
write on demand. tests/browser/idea-incomplete.test.ts
is the coverage: such an idea lists with the
Incomplete pill, its panel opens with "No
submission recorded" and no Submit for review button,
and Edit → Save records the submission naming the
idea's creator and creation time, read from its first
version, whoever saves it — tests/adapters-ideas.test.ts
'putIdeaGenesisSubmission records the creator'.)

### Idea Panel — Edit & Actions

- [ ] **D14** Click "Edit", then "Cancel". PASS: returns to view mode with original data unchanged.
  Pin: exploratory — the live edit/cancel toggle
       (`cancel` resets to the read view without
       calling any write adapter; no CLI or browser
       test exercises the page's click handler)
- [ ] **D15** For an idea in "in_review"
  status: clicking the card opens it in the
  panel with Send back / Approve buttons in its
  header next to Edit.
  Pin: tests/presenter-idea.test.ts
       'IdeaPresenter state predicates reflect the
       wrapped idea state' (decides `isReviewable()`
       is true for `in_review`, the gate the header
       actions slot renders Send back / Approve
       from); exploratory — the live click and
       the rendered button pair itself
- [ ] **D16** Convert is on the list card
  (`data-idea-convert`) and in the panel
  (`#idea-convert-btn`). Select Wayne
  Enterprises in the header's stat strip
  `.org-switcher` (G36) and open Automated
  Report Generation (`WurwPqXxGtLhRAoCEcPzfQ`),
  Wayne's `approved` idea — Wayne is untouched
  by AA, so this is still its only convertible
  idea. PASS: both Convert controls are
  visible; one click (card or panel) navigates
  to `ideas/convert.html`. That click does
  **not** promote (D24 does). Then select Stark
  Industries in `.org-switcher` before D17–D19 —
  the switch lands on the Dashboard.
  Pin: tests/presenter-idea.test.ts
       'IdeaPresenter.buildCard exposes a Convert
       affordance only for approved ideas' (decides
       Convert renders for an `approved` idea and
       not for others — `isConvertible()` is a plain
       equality against `approved`, so this
       generalizes); tests/organization-switcher.test.ts
       'a confirmed switch persists, then enters from
       the root' (decides a switch persists the chosen
       organization, then lands on `/`); exploratory — the live
       org-switcher navigation and the panel's
       Convert button
- [ ] **D17** Navigate to
  `ideas/index.html?id=999` (not on the list).
  PASS: the page loads with the first card's idea
  open; no error state, no unhandled JS exception.
  A listed idea whose read fails shows the panel's
  error state with a "Try Again" button.
  Pin: tests/loading-states.test.ts 'a rejecting
       fetch renders the error state and calls
       neither hook' (decides the shared `loadInto`
       helper the panel's `openIdea` calls — see
       `web-app/ideas/idea-panel.ts`'s `fetch: () =>
       getIdea(...)` — shows an error state with a
       "Try Again" retry control when its fetch
       rejects); tests/browser/ideas.test.ts 'an
       address naming no listed idea opens the first
       card' (decides the unlisted id) and 'an idea
       whose read fails offers Try Again in the panel'
       (decides the panel's error state beside a
       whole list, and that Try Again opens the idea)
- [ ] **D38** Create an idea titled "Archive me"
  from `ideas/create.html` and open it, so the
  visible list ends where it began. Click
  "Archive", then "Cancel"; click "Archive" again
  and confirm. PASS: Cancel leaves the idea
  untouched; the confirm toasts "Idea archived",
  "Archive me" leaves the list, and the panel opens
  the first card's idea. Archive shows only for an
  `active`,
  `sent_back`, or `approved` idea.
  Pin: tests/browser/idea-archive.test.ts
       'archiving an idea takes it off the ideas
       list' (decides the button, the dialog, the
       confirm, the list without the idea, the first
       idea opening, and the stored `archived`
       state);
       tests/presenter-idea.test.ts
       'IdeaPresenter.canArchive offers archive to
       active, sent-back, and approved ideas only';
       exploratory — Cancel and the toast

### Idea Panel — Submit for Review

- [ ] **D18** Navigate to the idea created in D8 —
  still `active` (nothing between D8 and here
  changes its lifecycle state). PASS: "Submit for
  Review" button is visible in the panel's header.
  Pin: tests/presenter-idea.test.ts
       'Idea.canBeSubmittedForReview gates on both
       lifecycle and readiness' (decides an
       `active`, ready idea shows the button, and
       every other state/readiness combination does
       not); exploratory — the live button placement
- [ ] **D19** Click "Submit for review". PASS:
  toast "Submitted for review"; the idea stays
  open, and its status badge in the panel and on
  its card now reads "In Review".
  Pin: tests/adapters-ideas.test.ts
       'postIdeaStateChange records a state event
       without changing non-lifecycle entity fields
       on GET' (decides the transition lands and
       every other field survives it);
       tests/toast-pending.test.ts 'showToast writes
       a pending session payload' and
       'replayPendingToast restores the toast once'
       (together decide the write-then-replay-once
       mechanism `navigateTo` relies on for a toast
       to survive it — the mechanism only, since
       these tests supply their own message string,
       not evidence that production still shows
       exactly "Submitted for review"); exploratory —
       the live toast text and the badge update on
       the list

### Idea Panel — Sent Back Re-Submit

- [ ] **D20** Navigate to an idea with status
  "sent_back" (after a reviewer sends it
  back). Switch to Wayne Enterprises in
  `.org-switcher` (G36) — Stark carries no
  `sent_back` idea; Wayne's leftover is
  Employee Training Assistant
  (`IjrYiSuRyjkQaqiRLhadAg`). PASS: "Submit
  for Review" button is visible, allowing
  re-submission.
  Pin: tests/presenter-idea.test.ts
       'Idea.canBeSubmittedForReview gates on both
       lifecycle and readiness' (decides a
       `sent_back`, ready idea shows the button);
       exploratory — the live org-switch and button
       placement
- [ ] **D21** Click "Edit", modify a field,
  click "Save". PASS: idea updates. Click
  "Submit for review". PASS: the idea stays
  open, now "In Review". Stay on Wayne for
  D22.
  Pin: tests/presenter-idea.test.ts
       'ideaPatchFromDraft maps camelCase draft to
       snake_case entity columns';
       tests/adapters-ideas.test.ts 'putIdea
       persists changes' (together decide the Edit +
       Save write); tests/adapters-ideas.test.ts
       'postIdeaStateChange records a state event
       without changing non-lifecycle entity fields
       on GET' (decides the Submit for review
       transition); exploratory — the live toasts
       and repaint

### Idea Convert (`ideas/convert.html`)

- [ ] **D22** Stay on Wayne Enterprises after
  D21. Navigate to
  `ideas/convert.html?ideaId=<id>` for
  Automated Report Generation
  (`WurwPqXxGtLhRAoCEcPzfQ`) — D16 verified
  this leftover. PASS: page loads with
  conversion form showing 4 required fields:
  Project Name, Time (label "Time", unit
  "days" as the input suffix; field key
  `time-days`), Cost, Success Criteria (it
  maps to the project description). There is
  no Impact field. A Scores box renders one
  required baseline slider per active
  objective — 1 on Wayne (its one demo
  objective). Sticky sidebar shows the idea
  summary (Title, Problem Statement, Target
  Users, Proposed Solution, Expected Outcome,
  Success Metrics). Source of truth:
  `REQUIRED_FIELDS` in
  `web-app/app/presenters/idea-conversion.ts`.
  Pin: tests/presenter-idea.test.ts
       'buildInitialConversionDraft seeds the
       project name from the idea title and leaves
       the rest blank' (decides the draft's base
       fields are project-name/time-days/cost/
       success-criteria); tests/presenter-idea.test.ts
       'conversionRequiredCount adds active
       objectives to the static field count' (decides
       the static count is exactly 4, off
       `REQUIRED_FIELDS.length` — the reason no
       fifth, Impact, field exists);
       tests/presenter-idea.test.ts
       'IdeaConversionPresenter renders one baseline
       row per active objective' (decides one
       slider per active objective, generalizing to
       Wayne's one); exploratory — the live sticky
       sidebar summary and the field labels/layout
- [ ] **D23** Project Name auto-prefills from the
  idea title, so the bar starts 1/N — not 0/N
  — with the other required fields empty.
  N = 4 + one per active objective: 1/5 on
  Wayne (4 fields + its 1 objective).
  "Create Project" stays disabled until every
  remaining required field and every baseline
  is set. Fill fields and drag baseline
  sliders one at a time. PASS: the bar
  increments with each required field AND
  each baseline, checkmarks appear next to
  completed items, and the button enables
  only when all required fields AND all
  baselines are set. Success Criteria is
  required — filling it advances the bar.
  Pin: tests/presenter-idea.test.ts
       'buildInitialConversionDraft seeds the
       project name from the idea title and leaves
       the rest blank' (decides the 1/N starting
       point); tests/presenter-idea.test.ts
       'conversionRequiredCount adds active
       objectives to the static field count' (decides
       N = 4 + one per active objective, tested at
       0/2/5 objectives); tests/presenter-idea.test.ts
       'conversion progress counts every required
       field including success-criteria' (decides
       Success Criteria advances the completed
       count); tests/presenter-idea.test.ts
       'IdeaConversionPresenter.render shows the
       idea summary and a disabled Create button
       until required fields are complete' (decides
       the button stays disabled short of every
       field); exploratory — the live checkmarks and
       the baseline-slider half of the gate on
       Wayne's single objective
- [ ] **D24** Fill every required field and
  baseline (the progress bar reaches its max,
  5/5 on Wayne), click "Create Project" —
  this is the Automated Report Generation
  conversion D16 opened and D22–D23 filled
  out. PASS: the Projects page opens with the
  newly created project in its panel. The source
  idea's lifecycle state becomes `promoted`
  (list badge label **Promoted**, not
  "Approved") — convert is a promotion, not a
  re-approve. Then select Stark Industries in
  `.org-switcher` before D25 onward.
  Pin: tests/adapters-ideas.test.ts
       'postIdeaConversion commits project, idea,
       two state events, and N baseline rows in one
       atomic batch' (decides the project is
       written, the idea's last state event is
       `promoted`, and every baseline lands
       together); tests/presenter-idea.test.ts
       'IdeaConversionPresenter enables Create once
       every field and baseline is set' (decides the
       button enables only once every field and
       baseline is set); exploratory — the live
       navigation to the new project and the
       Promoted-not-Approved badge label

### Idea Status Filtering (`ideas/index.html`)

- [ ] **D25** Navigate to `ideas/index.html`. PASS:
  a badge renders for each of
  active/in_review/sent_back/approved that is
  present among Stark's ideas — promoted and
  archived ideas never get a filter badge, no
  matter how many exist.
  Pin: tests/presenter-idea.test.ts
       'IdeaListPresenter.renderBadges renders one
       badge per present state' (decides exactly one
       badge renders per present status from the
       four candidates — active/in_review/sent_back/
       approved — proven here with two present, two
       absent); tests/presenter-idea.test.ts
       'IdeaListPresenter.renderBadges omits promoted
       and archived even when those ideas exist'
       (decides promoted and archived never become
       filter badges); tests/list-choreography.test.ts
       'buildStateFilterBadges omits groups outside
       order' (decides the shared helper honors
       `order` as the candidate list, not as a
       prefix); exploratory — the live current status
       mix
- [ ] **D26** Click a status badge. PASS: list filters to show only ideas with that status, badge is highlighted (`aria-pressed="true"`), others are dimmed (`data-dimmed="true"`); badges carry label + icon only (no per-badge count).
  Pin: tests/presenter-idea.test.ts
       'applyIdeaFilterToggle presses, adds, and
       releases each status on its own' (decides the
       filter state a badge click sets);
       tests/presenter-idea.test.ts
       'IdeaListPresenter.renderList in a filtered
       view keeps only matching ideas and omits the
       grip' (decides the list narrows to the
       matching status); tests/presenter-idea.test.ts
       'IdeaPresenter.buildStateBadge marks the badge
       dimmed when isActive is false' (decides
       `data-dimmed="true"` on the non-selected
       badge — half of D26's dimming clause);
       tests/state-badge.test.ts 'stateBadge presses
       only the active filter chip' (decides
       `aria-pressed="true"` on the selected badge and
       `"false"` on every other — the highlight half);
       exploratory — the live click and repaint
- [ ] **D27** Click the same badge again. PASS: filter clears, all ideas shown, all badges at full opacity.
  Pin: tests/presenter-idea.test.ts
       'applyIdeaFilterToggle presses, adds, and
       releases each status on its own' (decides a
       second click on the only pressed status clears
       back to the all filter); tests/presenter-idea.test.ts
       'IdeaListPresenter.renderList renders one card
       per idea in position order with a grip in the
       all view' (decides every idea shows once
       unfiltered); tests/presenter-idea.test.ts
       'IdeaPresenter.buildStateBadge marks the badge
       dimmed when isActive is false' (decides the
       neutral, no-filter case renders
       `data-dimmed="false"` — D27's full-opacity
       clause); exploratory — the live full-opacity
       styling
- [ ] **D28** With one badge pressed, click a different badge. PASS: both badges are pressed (`aria-pressed="true"`) and the list shows the ideas of either status. Click the first badge again. PASS: only the second stays pressed, and only its ideas show. Each badge is a switch of its own.
  Pin: tests/presenter-idea.test.ts
       'applyIdeaFilterToggle presses, adds, and
       releases each status on its own' (decides a
       click on a different status presses it beside
       the first, and a click on a pressed one
       releases it alone); tests/list-choreography.test.ts
       'filteredSortedList keeps every pressed status'
       (decides the list shows either status);
       exploratory — the live badge-highlight switch

### Idea Panel — Approval Actions

- [ ] **D29** Navigate to
  `ideas/index.html?id=<id>` for an in_review
  idea (entity ids are identifiers, not sequential
  integers — copy a real id from the Ideas list).
  PASS: the panel opens the idea with Send back /
  Approve buttons in its header next to Edit.
  Pin: tests/presenter-idea.test.ts
       'IdeaPresenter state predicates reflect the
       wrapped idea state' (decides `isReviewable()`
       is true for `in_review`); exploratory — the
       live page load and the rendered button pair
- [ ] **D30** Click "Approve". PASS: success toast
  (`Idea approved successfully`); the idea stays
  open, its status is now "approved", and Convert
  shows in the panel and on its card. This is a
  Stark `approved` idea distinct
  from Wayne's D16/D24 Convert subject and from
  Sustainability Dashboard for Operations
  (AA20's leftover).
  Pin: tests/adapters-ideas.test.ts
       'postIdeaStateChange records a state event
       without changing non-lifecycle entity fields
       on GET' (decides the in_review→approved
       transition lands and every other field
       survives it); tests/browser/ideas.test.ts
       'approving keeps the idea open in its new
       state' (decides the idea stays open, with
       Convert in the panel and on its card);
       exploratory — the live toast text
- [ ] **D31** Click "Send back" on a DIFFERENT
  in_review idea than D30's — D30 already moved its
  idea to `approved`, and Send Back needs
  `in_review`. PASS: confirm dialog opens. Confirm.
  PASS: idea status changes to "sent_back"; the idea
  stays open.
  Pin: tests/adapters-ideas.test.ts
       'postIdeaStateChange records a state event
       without changing non-lifecycle entity fields
       on GET' (decides the transition lands);
       exploratory — the live confirm dialog
- [ ] **D32** Open a non-in_review idea. PASS: no Send back / Approve buttons are shown.
  Pin: tests/presenter-idea.test.ts
       'IdeaPresenter state predicates reflect the
       wrapped idea state' (decides `isReviewable()`
       is false for `active`; a plain equality
       against `in_review`, so every other state is
       false by construction); exploratory — the
       live absence of the buttons for a state other
       than the one tested
- [ ] **D32a** On an in_review idea, click "Edit".
  PASS: `.idea-actions-slot` contains only Cancel /
  Save — no Send back, Approve, Submit, or Convert
  *in that slot*. Buttons inside a closed
  `<dialog>` in `.idea-dialogs-slot` (including
  `data-idea-action="send-back-confirm"`) are the
  confirm dialog, not the header. Click Cancel: the
  read header (Send back / Approve / Edit in
  `.idea-actions-slot`) returns.
  Pin: exploratory — no CLI test renders
       `.idea-actions-slot`; `IdeaEditPresenter`'s
       action buttons are unconditionally Cancel/Save,
       and no test composes the read-header's button
       set for `in_review` specifically

### Ideas Workflow Integration

- [ ] **D33** After creating an idea and converting it to a project, navigate back to `ideas/`. PASS: the ideas list still loads correctly with seed data.
  Pin: tests/presenter-idea.test.ts
       'IdeaListPresenter.renderList renders one card
       per idea in position order with a grip in the
       all view' (decides the list still renders one
       card per remaining idea); exploratory — the
       live round trip through create and convert
- [ ] **D34** Navigate from ideas list → idea convert → back button. PASS: navigates to ideas list, with that idea open.
  Pin: tests/browser/ideas.test.ts 'the convert
       page's back button reopens the list on its
       idea'
- [ ] **D35** Navigate to
  `ideas/convert.html?ideaId=999` (non-existent).
  PASS: page handles gracefully — shows empty/error
  state, no unhandled JS exception.
  Pin: tests/api.test.ts 'GET
       organizations/:id/ideas/:id throws on
       missing' (decides the underlying fetch this
       page makes rejects for a nonexistent id);
       exploratory — the live "Failed to load idea
       for conversion." error-state rendering and
       its Try Again button

### Ideas List — Drag-reorder

- [ ] **D36** On `ideas/index.html`, press and hold
  the `.drag-handle` on an idea row then drag it
  upward past another row's midpoint. Drive with
  compositor mouse: `pointerdown` on `.drag-handle`
  (pointer capture), `pointermove`, `pointerup` —
  not HTML5 `drop`. PASS: during the drag a
  hysteresis indicator appears at the target drop
  position, the dragged row follows the pointer,
  and on release the ideas list reorders in place.
  Reload the page — new order persists.
  Pin: tests/drag-reorder.test.ts 'dropIndex returns
       slot when cursor below midpoint without
       hysteresis' (decides the drop-slot
       resolution); tests/drag-reorder.test.ts
       'computeNewPosition inserts midway between
       neighbors' (decides the persisted position
       lands between its new neighbors);
       tests/drag-reorder.test.ts 'followTranslateY
       writes translateY of the pointer delta'
       (decides the dragged row follows the pointer
       by the transform math); exploratory — the
       live hysteresis-indicator rendering and the
       reload-persistence observation (no browser
       test drags an idea row —
       tests/browser/list-reorder.test.ts drags
       `[data-project-card]`, the projects list, a
       different page)
- [ ] **D37** During a drag, hover slowly across the
  midpoint of a neighbouring row. Drive with two
  or more `pointermove` samples across the
  midpoint. PASS: the drop indicator line only
  flips to the new target once the pointer crosses
  the hysteresis threshold, not on the first pixel
  over the midpoint.
  Pin: tests/drag-reorder.test.ts 'dropIndex
       respects hysteresis when lastIdx === current
       slot'; tests/drag-reorder.test.ts 'dropIndex
       respects hysteresis when lastIdx === next
       slot' (together decide the 8px hysteresis
       band on both sides of the midpoint);
       exploratory — the live drop-indicator line's
       visual flip

### Ideas List — Beside the Open Idea

- [ ] **D39** At 1024px or wider, open an idea with
  long fields and scroll the panel. PASS: the idea's
  title, status, and buttons stay at the top of the
  panel while the fields scroll under them; the list
  scrolls on its own. Below 1024px the panel sits
  under the list and its header sticks under the top
  bar; there a card click scrolls to the panel, clear
  of the page's header, at 900px as on a phone. With
  no idea, "No Ideas Yet" has the row's width and
  there is no panel; Stark is never empty on this
  seed, so the pin alone decides that.
  Pin: tests/browser/ideas.test.ts 'the open idea
       sits beside the list from 1024px and under it
       below'; 'the open idea's heading stays in view
       while its fields scroll' (decides the panel
       scrolls on its own under a heading that stays);
       'under the list the open idea's heading sticks
       below the page's header' (at 1023px and on a
       phone); 'on a phone a card click scrolls to the
       panel'; 'under the list a card click scrolls to
       the panel' (at 900px); 'with no ideas the empty
       state takes the row and no panel shows';
       exploratory — the list scrolling on its own
- [ ] **D40** Click "Edit" on the open idea, then
  click another card. PASS: an info toast reads "Save
  or cancel your changes first"; the form, its typed
  values, the address, and the highlighted card stay
  as they were. A write from another tab while the
  form is open repaints the list and leaves the form
  as typed.
  Pin: tests/browser/ideas.test.ts 'an open edit
       form keeps its idea when another card is
       clicked' and 'another tab's write leaves an
       open edit form as typed'
- [ ] **D41** With an idea open, click a status
  filter badge that hides its card. PASS: the list
  narrows; the open idea stays open in the panel.
  Pin: tests/browser/ideas.test.ts 'a filter that
       hides the open card keeps its idea open'
- [ ] **D42 — Arrow keys.** Click a card, then press
  Down and Up. PASS: focus and the open idea move one
  card at a time and stop at either end, and the
  address names the open idea. Click "Edit", focus a
  card, and press Down. PASS: focus moves, the form
  stays as typed, and no toast asks to save first.
  Below 1024px, where the panel sits under the list,
  the arrows move focus only, and Enter opens the
  focused card. Focus a card's reorder handle and
  press Down. PASS: the card moves one slot and the
  open idea stays. With focus on a card, change an
  idea in another tab. PASS: the list repaints and
  focus stays on that card.
  Pin: tests/browser/ideas.test.ts 'the arrow keys walk
       the cards and open them';
       tests/browser/ideas.test.ts 'the arrow keys leave
       an open edit form alone';
       tests/browser/ideas.test.ts 'under the list the
       arrow keys move focus only';
       tests/browser/ideas.test.ts 'the reorder handle
       keeps its arrow keys'; tests/browser/ideas.test.ts
       'a list repaint keeps focus on its card'
- [ ] **D43 — Search.** Type part of an idea's title in
  "Search ideas…". PASS: the list narrows to the matches,
  in the list's order, with a one-letter typo forgiven; the open
  idea stays open; the reorder handles hide while text is
  in the box and return when it is cleared.
  Pin: tests/search-match.test.ts 'rankedBySearch keeps
       hits, fewest edits first' (the ranking);
       exploratory — the live box and the handles
- [ ] **D44 — Select several.** Click a card, then
  Shift-click the third. PASS: the three are outlined, a
  bar reads "3 ideas selected", and the panel keeps the
  first. Cmd/Ctrl-click the second. PASS: it leaves the
  group. Press Shift+Down. PASS: the group extends. Press
  Esc, or click off the list. PASS: the group and the bar
  go. Cmd/Ctrl-click a card's title. PASS: it still opens
  in a new tab. Select two ideas in review and one active
  idea. PASS: the button reads "Approve 2 of 3"; pressing
  it approves the two and leaves the third. Select two
  active ideas and press Archive. PASS: a dialog says
  archived ideas can't be restored and names them;
  Cancel and Escape run nothing; Archive, pressed again,
  archives both. Select two cards and press "Move to
  bottom", or drag one by its handle. PASS: both move and
  the order survives a reload. Press a state pill, or
  search, and select two. PASS: the bar offers no moves.
  Pin: tests/browser/list-selection.test.ts 'a searched
       list offers a group no moves'; 'Shift-click
       selects a range, Cmd-click toggles, Esc clears';
       'Shift with an arrow key extends the selection';
       'Shift with an arrow key extends after a Cmd-click';
       'a click off the list clears the group'; 'an action
       runs on those it allows and names the rest';
       'Archive asks first, and Cancel runs nothing';
       'Move to bottom moves the group and persists';
       'dragging a selected card moves the whole group';
       exploratory — the new tab


---

## E. Core: Projects

### Projects List (`projects/`)

- [ ] **E1** Navigate to `projects/`. PASS: list shows the
  active org's projects (≈16 for Stark on the mock seed —
  the list is org-scoped, so this is a tolerant lower
  bound), each a row with its title, status badge,
  projected impact ("—" with none), a line "N/M
  objectives scored · P% of timeline" (the scored half
  only for a project with scores), and a line of figures,
  actual over baseline: "Time 60d/90d Cost $51k/$88k
  Impact 70/49" ("—" where a figure is missing), the
  actual green when it beats its baseline and red when it
  misses it.
  Pin: tests/presenter-projects-organization.test.ts
       'ProjectPresenter.buildCard renders title,
       status label and timeline progress';
       tests/presenter-projects-organization.test.ts
       'ProjectPresenter.buildCard sets each figure over
       its baseline';
       tests/presenter-projects-organization.test.ts
       'ProjectPresenter.buildCard shows a zero figure as
       zero';
       exploratory — the org-scoped card count, the
       paint-timing wait, and the live row
- [ ] **E2** Click a status filter badge (e.g. "Approved"). PASS: project list filters to show only projects with that status. Click the same badge again. PASS: full list returns.
  Pin: tests/presenter-misc.test.ts 'toggleStatusFilter
       from all moves to filtered on the clicked
       status'; tests/presenter-misc.test.ts
       'toggleStatusFilter clears back to all when
       the active status is clicked again';
       tests/list-choreography.test.ts
       'filteredSortedList filters, sorts, then
       renders'; tests/list-choreography.test.ts
       'filteredSortedList renders all when the
       filter is all'; exploratory — the live badge
       click and its visual active state
- [ ] **E3** Click a project card. PASS: the panel
  beside the list holds that project, its card is the one
  outlined (`aria-current="true"`), the address gains
  `?id=<id>` beside `organization=`, and the page does not
  navigate. Reload. PASS: the same project opens.
  Cmd/Ctrl-click a card's title. PASS: a new tab opens the
  Projects page on it.
  Pin: tests/browser/projects.test.ts 'picking a project
       fills the panel and names it in the address';
       tests/item-address.test.ts 'opening names the item
       beside the organization';
       tests/presenter-projects-organization.test.ts
       'ProjectPresenter.buildCard links its title to the
       Projects page naming the project' (decides the link
       a modified click follows); exploratory — the
       modified click's new tab

### The open project (`projects/?id=<id>`)

- [ ] **E4** The panel's Overview tab, shown first,
  holds Time, Cost, and Impact (the actual figure large,
  "of" its baseline and the variance under it), then the
  dates, the schedule bar with its percent, and the
  description, with no card around any of them. PASS: all
  render with data, and at 1512×801 they show without
  scrolling. A missing figure shows an em dash; zero reads
  as zero.
  Pin: tests/presenter-projects-organization.test.ts
       'ProjectDetailPresenter renders a read view
       with title, description and summary/metrics
       sections'; tests/browser/list-fit.test.ts 'a
       project\'s overview shows whole beside the list';
       exploratory — the dates and
       progress bar rendering, and the em-dash rule
       for the Time, Cost, and Impact metrics
- [ ] **E5** The panel's Flows tab shows the flows
  (Team card has been retired with the team
  data model). PASS: no Team card in
  the panel.
  Pin: exploratory — the absence of a Team card
- [ ] **E6** The Flows tab shows linked flows with
  node/edge counts. For approved projects, a "Create
  flow" button is visible. For non-approved
  projects, an info badge "Approve to add flows"
  appears instead and empty state reads "Flow
  creation limited to approved projects only".
  PASS: correct UI for project status. Click a
  linked flow, then the designer's Back. PASS: the
  Projects page opens with that project in its
  panel.
  Pin: tests/presenter-projects-organization.test.ts
       'ProjectDetailPresenter offers a Create flow
       button for approved projects and a gating
       message otherwise';
       tests/presenter-projects-organization.test.ts
       'ProjectDetailPresenter renders a flow card
       with the flow name and node/edge counts';
       tests/browser/projects.test.ts 'the flow
       designer goes back to the project it left';
       exploratory — the zero-flows empty-state
       copy actually painting
- [ ] **E7** On an approved project, click the
  "Create flow" button. PASS: a "New Flow" dialog opens
  with a Flow Name input and Create/Cancel
  buttons. Enter a name and click Create. PASS: a
  new flow is created and the browser navigates to
  the flow designer page. The new flow is
  associated with the current project.
  Pin: tests/adapters-flow-mutations.test.ts
       'postFlowCreation creates flow plus link';
       exploratory — the dialog's fields and the
       live navigation to the flow designer

### The open project — Edit Mode

- [ ] **E8** Click the open project's "Edit" button. PASS: fields become editable inputs/textareas, Save and Cancel buttons appear. Cancel, open the Objectives tab, and click Edit. PASS: the panel turns to Overview, where the form is.
  Pin: tests/presenter-projects-organization.test.ts
       'ProjectDetailEditPresenter renders an
       editable title input, state select and
       Save/Cancel actions';
       tests/browser/projects.test.ts 'an open edit form
       keeps its project' (decides the live click swaps
       read mode for the form)
- [ ] **E9** Modify a field, click "Save". PASS: project saves successfully, returns to view mode with updated data.
  Pin: tests/adapters-projects.test.ts 'putProject
       updates an existing project';
       tests/projects-detail-reduce.test.ts
       'reduceProjectSave lands in read mode with
       the fresh description and Edit, not Save';
       tests/browser/projects.test.ts 'saving in the panel
       renames the card' (decides the live click-Save
       round trip)
- [ ] **E10** Click "Edit", then "Cancel". PASS: returns to view mode with original data unchanged.
  Pin: exploratory — the live click-Cancel
       interaction restoring the original data
- [ ] **E10a** On a project whose state shows action-bar buttons (`submitted` → Approve / Decline / Send back, or `approved` → Archive / View history), click "Edit". PASS: those action-bar buttons are hidden; only the State select, editable fields, and Cancel / Save remain. Click Cancel: the action-bar buttons reappear.
  Observable: `#project-review-actions` /
  `#project-lifecycle-actions` gain the
  `.hidden` class (`display: none` from
  utilities.css), not the HTML `hidden`
  attribute. The inner `.action-bar` keeps
  `display:flex`. The Objectives and Flows
  tabs stay available in edit mode.
  Pin: exploratory — the action-bar buttons hiding
       on Edit and reappearing on Cancel

### Projects List — Drag-reorder

- [ ] **E11** On `projects/index.html`, press and hold
  the `.drag-handle` on a project card then drag it
  to a new position. Drive with compositor mouse:
  `pointerdown` on `.drag-handle` (pointer capture),
  `pointermove`, `pointerup` — not HTML5 `drop`.
  PASS: drop indicator appears, card follows the
  pointer, and on release the projects list
  reorders. Reload the page — new order persists.
  Pin: tests/browser/list-reorder.test.ts 'a
       captured drag reorders, persists, and stays
       put'; exploratory — the drop indicator's
       appearance and the card visually following
       the pointer mid-drag

### Projects — One page

- [ ] **E12** Navigate to `projects/`. PASS: the first
  listed card's project is open beside the list, its card
  outlined, and the address names none. Navigate to
  `projects/?id=nothing`. PASS: the first card opens.
  Press a status filter that hides the open project.
  PASS: the list narrows and the panel keeps its project.
  Read the cards at 1024 wide. PASS: each title shows
  whole, wrapping rather than ending in an ellipsis.
  With no project, "No Projects Yet" has the row's width
  and there is no panel; Stark is never empty on this
  seed, so the pin alone decides that.
  Pin: tests/browser/projects.test.ts 'the projects page
       opens the first card beside the list';
       tests/browser/projects.test.ts 'with no projects
       the empty state takes the row and no panel shows';
       tests/browser/projects.test.ts 'an id that is not
       listed opens the first card';
       tests/browser/projects.test.ts 'the list shows each
       project title whole'; tests/browser/projects.test.ts
       'a filter that hides the open project leaves it
       open'
- [ ] **E13 — An open form keeps its project.** Press
  Edit, type in the title, then click another card. PASS:
  a toast reads "Save or cancel your changes first" and
  the form keeps the typed value. Change a project in
  another tab. PASS: the list repaints and the form
  stays. Press Cancel. PASS: the panel shows the project
  as it now reads. Save an edited title. PASS: the panel
  and its card take it.
  Pin: tests/browser/projects.test.ts 'an open edit form
       keeps its project'; tests/browser/projects.test.ts
       'a change elsewhere leaves the edit form open';
       tests/browser/projects.test.ts 'saving in the panel
       renames the card'; tests/browser/projects.test.ts
       'scores saved in the panel repaint it in place';
       tests/browser/projects.test.ts 'Cancel shows what
       another tab saved meanwhile'
- [ ] **E14 — Heading and widths.** At 1280×600 scroll
  the panel. PASS: the project's title, state, and buttons
  stay put. At 1280, 1024, 900, and 320 pixels wide,
  reading and editing, nothing scrolls sideways; below
  1024 the list sits above the project, and there
  picking a card scrolls to the project, clear of the
  page's header, at 900 wide as on a phone. Below 640 wide,
  and from 768 to 1279 wide with the sidebar expanded or
  collapsed, the open project stacks its metrics, its
  dates, and each objective row's name, gauge, and slider;
  at 1280 wide they sit side by side.
  No window reaches 320 wide: for that width alone set
  `Emulation.setDeviceMetricsOverride` to 320×800 with
  `deviceScaleFactor: 1` and `mobile: false`, and send
  `Emulation.clearDeviceMetricsOverride` before you size
  the window for any other width. End the case with no
  override.
  Pin: tests/browser/projects.test.ts 'the project
       heading stays while its body scrolls';
       tests/browser/projects.test.ts 'the projects page
       fits a 900px viewport'; tests/browser/projects.test.ts
       'the list sits beside the project from 1024 wide,
       above it below'; tests/browser/projects.test.ts 'on
       a phone, picking a card scrolls to its project';
       tests/browser/projects.test.ts 'under the list,
       picking a card scrolls to its project';
       tests/browser/projects.test.ts 'a narrow panel
       stacks each objective row';
       tests/browser/projects.test.ts 'beside the list and
       the expanded sidebar at 1264 wide, a narrow panel
       stacks its parts'; tests/browser/projects.test.ts
       'beside the list and the collapsed sidebar at 1072
       wide, a narrow panel stacks its parts';
       tests/browser/projects.test.ts 'on a 560px phone the
       panel stacks its parts'; tests/browser/projects.test.ts
       'at 1280 wide the panel sets its parts side by side'
- [ ] **E15 — Arrow keys.** Click a card, then press
  Down and Up. PASS: focus and the open project move one
  card at a time and stop at either end. On the Objectives
  tab move a slider without saving, focus a card, and press an arrow.
  PASS: focus moves, and the panel and the slider stay.
  The same holds while the edit form is open; below 1024
  wide, where the list sits above the project, the arrows
  move focus only, and Enter opens the focused card.
  Focus a card's reorder handle and press Down.
  PASS: the card moves one slot and the open project
  stays. With focus on a card, change a project in another
  tab. PASS: the list repaints and focus stays on that
  card.
  Pin: tests/browser/projects.test.ts 'the arrow keys
       walk the cards and open them';
       tests/browser/projects.test.ts 'the arrow keys keep
       an unsaved slider'; tests/browser/projects.test.ts
       'the arrow keys keep an open form';
       tests/browser/projects.test.ts 'on a phone the arrow
       keys move focus and Enter opens';
       tests/browser/projects.test.ts 'under the list the
       arrow keys move focus and Enter opens';
       tests/browser/projects.test.ts 'the reorder handle
       keeps its arrow keys'; tests/browser/projects.test.ts
       'a repaint keeps focus on its card'
- [ ] **E16 — Search.** Type part of a project's title in
  "Search projects…". PASS: the list narrows to the
  matches, in the list's order; the open project stays
  open; the
  reorder handles hide until the box is cleared.
  Pin: tests/search-match.test.ts 'rankedBySearch keeps
       hits, fewest edits first' (the ranking);
       exploratory — the live box and the handles
- [ ] **E17 — Select several.** Shift-click a range of
  cards. PASS: a bar offers Approve, Move to top, Move to
  bottom, Archive, and Clear, each action counting the
  cards it allows. Approve and Archive each ask first,
  saying what they do. Approve a group holding a project
  with an unscored objective. PASS: the others are
  approved, and the toast names the one skipped and why.
  Move two to the bottom, then drag one of a selected pair.
  PASS: both move and the order survives a reload. Under
  a sort other than position, a state pill, or a search:
  no move buttons.
  Pin: tests/browser/list-selection.test.ts 'a project not
       ready is passed over, and the toast says why';
       'Move to bottom moves the group and persists'; 'dragging a
       selected card moves the whole group'; exploratory —
       the project actions and their confirm dialogs


---

## F. Tools

Sign in as `seed-data+tony.stark@fusionangle.com` (Tony Stark); Stark
Industries is the active organization throughout. F's
working flow is the seeded "Layout Test: Proposal Review
Cycle" — a long branching graph with back-edges, no
members on any node, and no Record bound. Every
structural edit below (add, delete, move, rename, lock,
undo) happens there unless a case names another flow.
Customer Onboarding is read-only to F except where a case
names it, and those cases restore what they touch: FS and
F2 read its four seeded nodes and its two two-member
nodes later in the walk.

The canvas cases lean on `## The walk`'s
`### Driving notes` — read that list once before F1
rather than looking for the reminders here.

### Flow List (`flows/`)

- [ ] **F1** Navigate to `flows/`. PASS: the page lists
  flow cards beside the open flow (above it below
  1024px), each with the flow name and a line
  "Project · N states · N transitions" (the project only
  when its name resolves). At least the four
  seeded Stark flows appear — Customer Onboarding, Fusion
  Angle Flow, Lead-to-Close, and Layout Test: Proposal
  Review Cycle — plus whatever AA26 and E7 minted earlier
  in the walk. An organization with no flows reads "No
  Flows Yet" across the row, with no panel beside it.
  Pin: tests/presenter-misc.test.ts 'FlowPresenter
       renders the flow name and a data-flow-card hook';
       tests/presenter-misc.test.ts 'FlowPresenter leads
       the row's line with the project only when a project
       name is supplied';
       tests/presenter-misc.test.ts 'FlowPresenter
       pluralizes states and transitions for counts other
       than one' (decides the "N states / N transitions"
       line); tests/adapters-flow-queries.test.ts
       'getFlowsWithProjectNames includes node and edge
       counts in the summary' (decides the counts the
       card renders are the flow's own node and edge
       counts); tests/browser/flows.test.ts 'the list
       stands beside the open flow from 1024px and above
       it below that'; tests/browser/flows.test.ts 'with
       no flows the empty state takes the row and no
       panel shows'; exploratory — the live card list
- [ ] **F2 — Search.** Type part of a flow's name in
  "Search flows…". PASS: the list narrows to the matches,
  in the list's order, and the open flow stays open. Clear the
  box. PASS: every flow returns.
  Pin: tests/search-match.test.ts 'rankedBySearch keeps
       hits, fewest edits first' (the ranking);
       exploratory — the live box
- [ ] **F3** Click a flow card. PASS: the flow opens in
  the panel beside the list, the card is outlined, and the
  address reads `flows/index.html?id=<id>`; the page does
  not change. Cmd-click the card's title. PASS: it opens in
  a new tab on the same address. Click "Open in designer".
  PASS: navigates to `flows/detail.html?flowId=<id>`. Back
  on the list, click the panel's "Statistics". PASS:
  navigates to `flows/stats.html?flowId=<id>`. Below
  1024px, where the list sits above the open flow, click a
  card. PASS: the page scrolls to the open flow, clear of
  the page's header, at 900px as on a phone.
  Pin: tests/browser/flows.test.ts 'a card click opens its
       flow in the panel and names it in the address';
       tests/presenter-flow-panel.test.ts 'a flow card's
       title links to the Flows page naming the flow';
       tests/browser/flows.test.ts 'the address names the
       flow the panel opens, drawn read-only with its
       readiness' (decides the designer link);
       tests/browser/flows.test.ts 'the panel's Statistics
       button opens the flow's statistics';
       tests/browser/flows.test.ts 'on a phone a card
       click scrolls to the open flow';
       tests/browser/flows.test.ts 'under the list a card
       click scrolls to the open flow'; exploratory — the
       modified click
- [ ] **F76 — The open flow.** Navigate to `flows/`. PASS:
  the first card's flow opens beside the list. Its name,
  a readiness badge, the project, the counts, the bound
  record (or "No record bound"), Statistics and Open in
  designer stay in view. Under them the problems
  line and the zoom bar share one strip, and the drawing
  opens showing the whole flow. On Layout
  Test the badge reads "15 states need attention" and the
  strip names them after "No members:" on one line that
  scrolls sideways to the last; Lead-to-Close reads
  "Record: Customer Profile". Below, the flow is drawn
  read-only in the designer's colours, its hazard glyphs
  in the designer's red and yellow, without ports, and
  nothing in it takes Tab focus. Navigate to
  `flows/index.html?id=<id>` with another flow's id.
  PASS: that flow opens; an id that names no listed flow
  opens the first. Open a designer and press its
  back arrow (from the Flows page, not a project). PASS:
  the list reopens on that flow. Rename the open flow in
  a designer in another tab. PASS: the list and the panel
  take the new name without a reload. A read of the open
  flow that fails shows "Something went wrong" in the
  panel, and Try Again reads it again.
  Pin: tests/browser/flows.test.ts 'the flows page opens
       the first flow beside the list';
       tests/browser/flows.test.ts 'the address names the
       flow the panel opens, drawn read-only with its
       readiness'; tests/browser/flows.test.ts 'the
       designer's back button reopens the list on its
       flow'; tests/presenter-flow-panel.test.ts 'a flow
       that is not ready counts its states and names them
       by problem, in the flow's order';
       tests/item-address.test.ts 'opening names the item
       beside the organization';
       tests/browser/flows.test.ts 'beside the list
       the drawing runs to the panel's bottom, one size for
       every flow; stacked, the heading stays in view';
       tests/browser/flows.test.ts 'the drawing opens
       showing the whole flow, and the zoom bar steps it and
       fits it again';
       tests/browser/flows.test.ts 'the panel names the
       record its flow is bound to';
       tests/browser/flows.test.ts 'the drawing wears the
       designer's hazard tones';
       tests/browser/flows.test.ts 'an address naming no
       listed flow opens the first one';
       tests/browser/flows.test.ts 'a flow whose record
       names cannot be read says so, and Try Again reads
       them'; tests/flow-problems-strip.test.ts 'the
       problems strip scrolls with no ellipsis'; exploratory
       — the other tab's rename, and the painted look at
       each width
- [ ] **F78 — Arrow keys.** On `flows/`, click a card, then
  press Down and Up. PASS: focus and the open flow move
  one card at a time and stop at either end, and the
  address names the open flow. Below 1024px, where the
  list sits above the open flow, the arrows move focus
  only, and Enter opens the focused card. Click the
  bar-chart icon button on a card (title "Stats",
  accessible name "Flow statistics",
  `.flow-card-stats-btn`). PASS: the flow's statistics
  open, and the card is not picked. With focus on a card,
  change a flow in another tab. PASS: the list repaints and
  focus stays on that card.
  Pin: tests/browser/flows.test.ts 'the arrow keys walk
       the cards and open them';
       tests/browser/flows.test.ts 'under the list the
       arrow keys move focus only';
       tests/browser/flows.test.ts 'a card's Statistics
       button opens statistics, not the card';
       tests/browser/flows.test.ts 'a list repaint keeps
       focus on its card'

### Flow Designer (`flows/detail.html?flowId=...`)

- [ ] **F7** Open the Layout Test: Proposal Review Cycle
  designer. PASS: the page wears the standard sidebar +
  top-bar layout — left sidebar with the global nav, top
  bar with search / organization stats and no greeting —
  with the designer occupying the remaining content
  area. The toolbar runs vertically along the left
  edge of the canvas (inside the content area, not the
  global sidebar): Undo/Redo, Zoom −/+, and Delete (trash), top to
  bottom. The header above the canvas hosts the Back button, a Stats button,
  and three switches (Locked, Auto Layout, Auto Fit). The
  SVG canvas sits to the right of the toolbar with a
  dot-grid background. With Auto Fit on, the view-changing
  controls — Zoom −/+, wheel zoom, and Space (pan mode) —
  refuse with an error toast "Disable Auto-Fit to change
  the view" rather than silently absorbing; a node drag is
  not refused, the camera simply re-fits at gesture end.
  Changes auto-save (no Save button).
  Pin: tests/presenter-misc.test.ts 'buildToolbar leaves
       undo, redo, and delete enabled when their actions
       are available' (decides nothing on the toolbar is disabled
       when every action is available);
       tests/flow-fsm-reduce.test.ts 'wheel with autofit
       shows toast and does not zoom' (decides wheel zoom
       under Auto Fit leaves the zoom at 1.0);
       tests/flow-fsm-reduce.test.ts 'space-toggle from
       off with autofit shows toast and stays off';
       exploratory — the page chrome, the toolbar's
       vertical order, the header switches, and the dot
       grid
- [ ] **F8** Nodes render by kind: the start node has a
  green border with its name centred in the card and no
  subtitle; standard nodes have a blue border and an
  attribute-count subtitle; the complete node has a red
  3-px border with its name centred and no subtitle.
  Pin: tests/flow-graph-locked.test.ts 'an unlocked canvas
       keeps per-type strokes' (decides that the success,
       primary, and error strokes each appear on an
       unlocked canvas and that no accent-text stroke
       does); exploratory — which kind wears which colour.
       That test renders all three kinds into one blob and
       asks only that each colour appear *somewhere*, so a
       regression swapping green and red survives it. Also
       exploratory: the 3-px width, the centred label, and
       the attribute-count subtitle
- [ ] **F9** On Layout Test, edges render by class.
  Forward edges are solid primary (blue) lines with arrow
  markers and named labels. A cycle edge is a back-edge of
  the depth-first walk from Create — an edge into a node
  still on the walk's current path — and renders dashed
  warning (orange) with a warning arrow. Layout Test has
  exactly one: "back to draft" (Revise → Draft).
  "revise" (Decision → Revise) is a solid primary forward
  edge into that loop, not a cycle edge. Sibling
  transitions between nodes that have no return path
  render solid primary even when they share a level.
  Pin: tests/flow-cycle-edges.test.ts 'a back-edge to an
       ancestor is a cycle edge' (decides the back-edge
       classification the dashed-orange paint follows);
       tests/flow-cycle-edges.test.ts 'a diamond with no
       back-edge has no cycle edges' (decides that
       same-level siblings are NOT cycle edges);
       tests/flow-cycle-edges.test.ts 'a linear flow has no
       cycle edges'; exploratory — the painted dashed
       orange, the warning arrowhead, and the edge labels
- [ ] **F10** Connection ports (small circles) are visible
  on every middle node while the flow is unlocked. Create
  and Archive show a port only when they have no connected
  edges yet — per `canShowPort` in
  `web-app/app/flow-graph.ts`, a port renders when not
  locked AND (not a start/complete node OR that special
  node has no connections); on Layout Test both are already
  wired, so neither shows one. When the flow is locked, no
  node shows a port. Each port sits on the longest open
  perimeter gap of its node, not always the right side.
  Hover a port. PASS: the cursor becomes a crosshair and
  the browser tooltip reads "Click and drag to create a new
  node attached here. Hold Shift to connect to an existing
  node instead."
  Pin: exploratory — `canShowPort` and the port's `<title>`
       carry no CLI or browser test; the browser suite only
       drags a port that is already rendered
- [ ] **F11** Click a node. PASS: the node gets the gold
  glow selection effect. Double-click it — the mechanics
  are in `### Driving notes`, and every later double-click
  in F uses the same drive; F13 names its own. PASS: the
  properties panel appears with the "State Properties"
  title and a close button on the right (regular nodes only
  — Create/Archive show their own kind title), then a
  Members fieldset (HUMANS / AIs checkbox groups), the
  state name, a Task Instructions textarea, the attributes
  list, and the outgoing transitions.
  Pin: tests/flow-fsm-scenarios.test.ts 'double-click node
       opens panel; second tap within window flips
       open=true (AA28/F13)' (decides two pointerdowns on
       one node inside the window emit exactly one
       open-panel action with open=true);
       tests/presenter-misc.test.ts 'buildNodePanel for a
       regular node lists the member checkboxes grouped
       Humans / AIs' (decides the "State Properties" title,
       the `#prop-node-members` fieldset, and the HUMANS /
       AIs group labels); tests/presenter-misc.test.ts
       'buildNodePanel renders outgoing transitions by name
       and falls back to None when empty'; exploratory —
       the gold glow and the Task Instructions textarea
- [ ] **F12** Panning needs pan mode: turn Auto Fit off,
  focus `svg.flow-canvas`, tap Space (F47's drive), drag a
  node near the right edge of the canvas, then tap Space
  again — in pan mode a pointerdown on a node pans instead
  of selecting. Now double-click that node. PASS: the
  properties panel
  slides out from the toolbar edge over ~200 ms and the
  canvas re-centres so the node sits at the visual centre
  of the canvas region the panel does not cover.
  Pin: tests/flow-designer-actions.test.ts
       'applyPanToRevealSelected centers a node, else null'
       (decides that the pan tracks the selected node —
       moving the node 100 to the right moves the viewBox
       origin by 100 — and that no selection means no pan);
       tests/browser/canvas-pan.test.ts
       'Space on a focused node toggles pan off
       and does not open the panel (F12)';
       exploratory — the ~200 ms slide and the
       panel-aware half of the re-centre. This case turns
       Auto Fit OFF, and `reconcileFitFromDom` — the only
       caller of `withFitToBox` on the panel-open path —
       returns at once when Auto Fit is off, so the
       `fitBoxToCanvas` panel-offset tests describe a
       camera path this case disables; the path it does
       take, `#panToRevealSelected`, passes the real
       `PANEL_WIDTH_PX` while the test above passes 0
- [ ] **F13** While the panel is open, double-click a
  *different* node the way a person does: one point,
  two presses. Auto Fit must be off, as F12 left it
  (turn it off first if it is on): a re-fit at the
  second press can fail the re-centred clause. Confirm
  `document.visibilityState === 'visible'` (a hidden
  tab may never replay the panel's slide); else record
  BLOCKED, naming the driver. Pick a regular node:
  Create and Archive panels have no
  `#prop-node-name`. Aim before the
  first press: read the center of
  `.flow-node[aria-label="<name>"] > rect` once —
  the `NODE_WIDTH`×`NODE_HEIGHT` body, not the label
  `text` or the `g`, whose box includes the port —
  and `document.elementFromPoint` there must resolve
  `.closest('.flow-node')` to that node. That `rect`
  must also not contain the center of the part of
  `svg.flow-canvas`'s client box right of
  `.flow-props-panel`: a node holding that point moves
  less than half its size at the first release, so the
  second press would still land on it and the case
  could not fail. A point under `.flow-props-panel`
  lands on the panel, so a pre-press miss is re-aimed
  at another regular node whose `rect` also misses
  that center, not scored. If none does, record
  BLOCKED, naming that. Install a
  capture-phase `window` `pointerdown` listener that
  pushes `Date.now()` onto a new, empty array, then
  send both press/release pairs to that point inside
  `DBLCLICK_MS`, never re-reading it between them.
  After the second release read the array: anything
  but exactly two pushed times, less than
  `DBLCLICK_MS` apart, is no double-click, whatever
  the second press hit: record BLOCKED, naming the
  driver.
  PASS: after the second press the panel is
  still open, `#prop-node-name`'s `value` is the
  double-clicked node's name, and the canvas has
  re-centred on it. Every commit but a panel field's
  own edit replaces the panel, `#prop-node-name`, the
  node, and `svg.flow-canvas`, and the new panel
  replays its ~200 ms slide: wait
  250 ms after the second release, then query them
  afresh and read all three clauses. The
  straight-line distance from the node `rect`'s
  client-box center to the center of the part of
  `svg.flow-canvas`'s client box right of
  `.flow-props-panel` is at most 4 px.
  A second press inside `DBLCLICK_MS` and within
  `DBLCLICK_SLOP_PX` (4 px) of the first is the
  double-click even when the first release slid the node
  from under it; with its Layer 2 pin green, a delivered
  pair after which the panel is closed or names another
  node is BLOCKED, naming the driver, not FAIL.
  Pin: tests/flow-fsm-scenarios.test.ts 'double-click n1
       then double-click n2 retargets panel and selection
       to n2 (F13 retarget)' (decides the selection
       collapses to the second node and the last open-panel
       action is open=true);
       tests/flow-fsm-scenarios.test.ts 'second click
       beyond DBLCLICK window does not open panel (F13
       negative)' (decides that a real double-click window
       exists — a second press far enough out opens no
       panel; the test brackets the window with its own
       literals rather than reading `DBLCLICK_MS`);
       tests/flow-designer-actions.test.ts
       'applyPanToRevealSelected centers a node, else
       null'; tests/browser/canvas-gestures.test.ts 'a
       node click under an open panel centers it on
       release (F13)' (decides the camera moves when a
       single click under an open panel releases — the
       move a one-point double-click's second press
       meets); tests/browser/canvas-gestures.test.ts 'a
       double-click on a second node under an open panel
       keeps the panel on it (F13)' (decides two presses
       at one point on a second node under an open panel
       leave the panel open on it); exploratory — the
       panel-aware re-center after the pair and the live
       retarget paint
- [ ] **F14** Turn Auto Fit on, then double-click a node.
  PASS: the panel opens and the canvas re-fits to the
  panel-aware visible region — no toast, no blocking.
  Close the panel. Turn Auto Fit off. Click Zoom in
  once, then read `svg.getAttribute('viewBox')` — that
  is the distinctive pre-open camera. Double-click the
  node. PASS: the panel opens and the canvas pans to
  keep the node visible. Close the panel. PASS: the
  viewBox attribute equals the post-zoom pre-open
  value. Turning Auto Fit off does not un-fit: without
  the zoom step there is no distinctive camera to
  restore.
  Pin: tests/flow-designer-actions.test.ts
       'applyPanelTransition saves the viewBox on open'
       (decides both halves: under Auto Fit the panel
       transition returns null — no pan, no save — and with
       Auto Fit off a just-opened panel returns
       `shouldPanToReveal: true` with
       `savedViewBox.kind === 'saved'`);
       tests/flow-designer-actions.test.ts
       'applyPanelTransition restores the viewBox on
       close' (decides close writes the saved x/y/w/h
       back and clears the save);
       tests/browser/canvas-pan.test.ts
       'Zoom-in viewBox survives panel open and close
       with Auto Fit off (F14)';
       tests/flow-zoom-to-fit.test.ts
       'fitBoxToCanvas with
       panel offset centers content in the right visible
       region (panel is on the left)' (decides the Auto Fit
       re-fit is panel-aware);
       tests/flow-designer-presenter.test.ts
       'opening the panel replaces a stale saved viewBox
       (F14)' (decides opening the panel overwrites a stale
       saved viewBox with the live one, and closing writes
       that live viewBox back and clears the save);
       exploratory — the live
       zoom-then-open-then-close restore
- [ ] **F15** Drag from a middle node's port into empty
  canvas past 20 pixels, without holding Shift. PASS:
  during the drag a faint bezier preview plus a "New State"
  ghost card track the cursor. On release a new middle node
  is created at the drop position and auto-connected from
  the source node with a default edge name.
  Pin: tests/flow-fsm-scenarios.test.ts 'port drag far-drop
       emits add-node (AA27/AA31/F15)' (decides a far
       port-drag emits exactly one add-node, from the
       dragged node at the drop point, and zero add-edge
       actions); tests/flow-fsm-scenarios.test.ts 'port
       drag close-drop (under 20px) emits no add-node (AA27
       negative)' (decides the 20-pixel threshold);
       tests/flow-operations.test.ts
       'performAddNodeAtPosition: returns node, edge,
       selectId and centers on the point' (decides the new
       node lands centred on the drop point with an edge
       from the source); tests/browser/canvas-gestures.test.ts
       'a port drag onto empty canvas adds a node and its
       edge' (decides the same through a real compositor
       drag: one more node and one more edge); exploratory
       — the ghost card and the bezier preview
- [ ] **F16** Drag a standard node to a new
  position. PASS: the node's `transform`
  follows the pointer **during** the drag
  (rAF). Layout Test's Auto Layout starts ON —
  the drop may snap (F17). For a resting free
  placement see F34 (toggle Auto Layout off
  first; F18's first toggle is that off).
  Pin: tests/flow-fsm-scenarios.test.ts 'drag node emits
       move-nodes with delta matching cumulative pointer
       travel (F16/F17)' (decides the committed position is
       the start position plus the whole pointer travel);
       tests/flow-designer-actions.test.ts 'applyDragPreview
       applies offset to dragging nodes' (decides the
       in-flight preview offsets the dragged node by the
       pointer delta); tests/browser/canvas-gestures.test.ts
       'a body drag moves the node and persists its
       position' (decides a real compositor body drag
       changes the node's stored positionX/positionY);
       exploratory — the per-frame rAF paint
- [ ] **F17** Drag the start node by its body. If
  Create is off-canvas, Auto Fit on or pan until its
  `transform` is inside the viewBox, then drag.
  Off-canvas drag is BLOCKED. PASS: it
  moves freely like any standard node — start and complete
  nodes are both draggable. With Auto Layout on the drop
  re-lays out: Create returns to the head of the first
  column and Archive to the foot of the last. Layout Test's
  Create is already wired, so it shows no port (F10); the
  start-port drag is AA27's case, not this one.
  Pin: tests/flow-fsm-scenarios.test.ts 'drag start node
       also emits move-nodes (F17)' (decides a body drag on
       the start node commits a move like any other node);
       tests/adapters-flow-queries.test.ts 'the Layout Test
       flow keeps the ruled covenant: Create min x, Archive
       max x, inside the y range' (decides where the
       re-layout puts Create and Archive on this very
       flow); exploratory — the live drop and its snap
- [ ] **F18** Toggle the Auto Layout header
  switch twice (the seed starts ON — the first
  toggle turns it off and moves nothing). PASS:
  all nodes reposition by rank from start — one
  column per rank (one row per rank when the
  graph is taller than wide), others by graph
  depth. Create heads the first column and
  Archive ends the last — never above or below
  a column-mate; the covenant is the columns,
  not the corners. Create min x, Archive max x.
  The explorer measures laid-out node positions on
  `svg.flow-canvas` (`data-node-id` plus the
  node's x/y or transform) after the second
  Auto Layout toggle, not screenshot y. Layout Test is a
  wide fan, not a serpentine: to see the wrap, open
  Customer Onboarding or Lead-to-Close, whose long chains
  do wrap — Create leads the top row and Archive ends the
  last, bottom-left on an even row count. Return to Layout
  Test afterwards, and change nothing on either.
  Pin: tests/adapters-flow-queries.test.ts 'the Layout Test
       flow keeps the ruled covenant: Create min x, Archive
       max x, inside the y range' (decides exactly this
       flow's laid-out Create/Archive extremes and that
       neither is pinned to a corner);
       tests/flow-layout.test.ts 'computeLayout: a long
       chain wraps to more rows rather than overflowing the
       canvas width' (decides the serpentine wrap);
       tests/flow-layout.test.ts 'computeLayout: a wrapped
       chain keeps Create leftmost past an orphan';
       tests/flow-designer-actions.test.ts 'applyAutoLayout
       positions every node'; exploratory — the live toggle
       and the first toggle moving nothing
- [ ] **F19** Hold Shift and drag from a middle node's
  port over another middle node it has no edge to yet,
  then release. (F19–F23 each need a free pair: a
  duplicate edge, an edge into Create, and an edge out of
  Archive are all refused.) PASS: during the drag the
  preview re-draws from a ghosted grey straight line
  (when the cursor is over empty canvas) into a
  curved bezier with an arrowhead the moment the
  cursor enters a valid target node. On release
  over the target, a new edge is created with a
  default name. No "New State" ghost card is
  shown while Shift is held.
  Pin: tests/flow-fsm-scenarios.test.ts 'shift-drag from
       port onto different node emits add-edge (AA32/F19)'
       (decides a shift-drag onto another node emits
       exactly one add-edge from source to target and zero
       add-node actions); tests/flow-fsm-scenarios.test.ts
       'shift-drag onto same source node emits nothing (no
       self-loop) (F19 self)'; tests/flow-operations.test.ts
       'performAddEdge: success returns the new edge and
       persists it'; tests/browser/canvas-gestures.test.ts
       'a shift drag from a port onto a node commits an
       edge' (decides the same through a real compositor
       drag: one more edge, no new node);
       tests/browser/canvas-gestures.test.ts 'a port
       press after Auto Layout toggles holds the camera
       (F19)' (decides the press after F18's toggles
       moves no camera and the release lands on
       Triage); exploratory — the
       grey-line-to-bezier preview transition
- [ ] **F20** Shift-drag forward (earlier node →
  later node). PASS: the curved preview is solid
  blue while over the target. The committed edge
  matches the preview exactly.
  Pin: tests/flow-layout.test.ts 'wouldBeCycle: forward
       edge in DAG is fine' (decides a forward edge is not
       flagged as a loop, which is what keeps the preview
       and the committed edge blue);
       tests/flow-operations.test.ts 'performAddEdge:
       success returns the new edge and persists it';
       exploratory — the preview's painted colour and its
       match to the committed edge
- [ ] **F21** Shift-drag backward (later node →
  earlier node). PASS: while over the target the
  curved preview is dashed warning (orange) with a
  warning arrow — the preview follows the
  reachability check, which recognises that target →
  … → source already exists. The committed
  Transition follows F9's depth-first back-edge rule
  instead, so it may render solid primary (blue): on
  29 Sep it did, and "back to draft" (Revise → Draft)
  stayed the only dashed cycle edge. The preview and
  the committed edge follow different rules and need
  not match.
  Pin: tests/flow-layout.test.ts 'wouldBeCycle: backward
       edge creates cycle' (decides the reachability check
       that dashes the preview before the edge is
       committed); tests/flow-cycle-edges.test.ts 'a
       back-edge to an ancestor is a cycle edge' (decides
       the committed edge's class by the depth-first
       back-edge rule, which the reachability check does
       not share); exploratory — the painted dashed-orange
       preview and the committed edge's solid paint
- [ ] **F22** Shift-drag and release in empty
  canvas (no node under cursor). PASS: the grey
  straight-line preview disappears and nothing
  happens — no edge, no new node.
  Pin: tests/flow-fsm-scenarios.test.ts 'shift-drag
       released over empty canvas emits nothing (F22)'
       (decides the release emits zero add-edge and zero
       add-node actions and returns connect to idle);
       exploratory — the preview vanishing
- [ ] **F23** Begin a plain drag from a port (no
  Shift). Start clean: reload the flow page, make the
  focusing click (Driving notes), and confirm
  `document.visibilityState === 'visible'` (the preview
  paints under `requestAnimationFrame`). Then install a
  capture-phase `window` listener on `pointerdown`,
  `pointerup`, `keydown`, and `keyup` that records each
  event's `type`, `key`, and `shiftKey`, and whether a
  `pointerdown`'s target is inside `[data-connect-port]`.
  Press at the port (modifiers 0) and read
  `.flow-connect-preview` in a `Runtime.evaluate` that
  awaits one `requestAnimationFrame` before the query:
  it must show the ghost "New State" card. While the
  mouse remains stationary, press and hold Shift
  (`rawKeyDown`: `key` `Shift`, code `ShiftLeft`, vk 16,
  modifiers 8) and read again. PASS: without any mouse
  movement the ghost "New State" card disappears
  and the preview collapses to the grey line (or
  curved bezier if the cursor is already over a
  target). Release Shift (`keyUp`, the same fields,
  modifiers 0) and read again — the ghost card
  returns. Release the mouse with Shift held to
  create an edge, or without Shift to create a
  node. A read that is not what the case says is FAIL
  if the listener's record up to it is exactly the
  inputs sent, in order — a `pointerdown` inside
  `[data-connect-port]` with `shiftKey` false, then a
  `keydown` with `key` `Shift`, then a `keyup` with
  `key` `Shift` and `shiftKey` false, and no
  `pointerup` — and BLOCKED, naming the driver and the
  first difference, if not.
  Pin: tests/flow-fsm-scenarios.test.ts 'plain port-drag
       then shift-key toggles connect.isShift (F23)'
       (decides a bare shift-key input flips the in-flight
       connect gesture's `isShift` with no pointer move);
       tests/browser/canvas-gestures.test.ts
       'Shift held mid port-drag commits an edge
       and adds no node (F23)';
       tests/flow-interactions-shift.test.ts 'pointerIsShift
       is true when the window tracks Shift even if the
       pointer event reports false' (decides the held key
       is honoured when the pointer event does not carry
       it); exploratory — the ghost card appearing and
       disappearing
- [ ] **F24** Double-click a node, edit its name in
  the properties panel. PASS: the node label
  updates on the SVG canvas when the 800 ms debounced
  save commits — not per keystroke — and
  `#prop-node-name` still holds focus a second
  after the last keystroke.
  Pin: tests/flow-designer-actions.test.ts
       'applyUpdateNode patches matching id' (decides a
       name patch lands on that node and no other);
       tests/flow-designer-presenter.test.ts
       'withNodeNamed(id, name) renames that node even when
       the selection has moved to another' (decides the
       debounced flush is bound to its target rather than
       to whatever is selected when it fires);
       tests/browser/canvas-keyboard.test.ts 'typing in a
       panel field goes on after its save' (decides a
       second burst of typing reaches the field, at its
       caret, once the first has saved); exploratory
       — the debounced canvas repaint and the 800 ms
       debounce
- [ ] **F25** On Customer Onboarding, double-click the
  **Review** node — the seed binds Review to Company Name,
  Contact Email, and Reviewer Notes, so seven of Customer
  Profile's ten attributes are still free. (Data Capture
  has only one free, and Layout Test binds no Record at
  all, which disables the picker outright.) In the
  "Attributes" fieldset, click the "+ Add Attribute…"
  dropdown. PASS: the picker lists the record attributes
  this node does not already reference. Select one, e.g.
  Industry. PASS: the attribute appears in the attributes
  list with mode (Editable / Read-only) and required
  toggles plus a remove control. Remove it again before
  moving on — FS and F2 read this flow later.
  Pin: tests/flow-operations.test.ts
       'performAddAttributeRef: appends a ref to the single
       selected node' (decides the picked attribute is
       appended to the selected node and persisted);
       tests/flow-operations.test.ts
       'performRemoveAttributeRef: removes the ref from the
       single selected node' (decides the tidy-up removes
       it again); exploratory — the picker listing only
       unreferenced attributes and the mode / Required
       toggle rendering
- [ ] **F26** Back on Layout Test — do not rename
  Customer Onboarding's seeded transitions, which F2 and
  FS read by name — click an edge to select it (gold
  glow). Double-click the edge (F11's drive). PASS: panel
  shows
  transition name, from/to state names. Edit the name.
  PASS: label updates on the canvas.
  Pin: tests/flow-fsm-scenarios.test.ts 'edge double-click
       selects edge and opens panel (F26)' (decides two
       edge pointerdowns inside the window select that edge
       and emit exactly one open-panel with open=true);
       tests/browser/canvas-gestures.test.ts
       'an edge-label click selects and a double-click
       opens Transition Properties (F26)';
       tests/flow-fsm-scenarios.test.ts 'single edge click
       selects but does not open panel (F26 single)';
       tests/presenter-misc.test.ts 'buildEdgePanel shows
       the transition name plus resolved From and To node
       names' (decides the panel's title and its from/to
       rows); tests/flow-designer-actions.test.ts
       'applyUpdateEdge patches matching id' (decides the
       rename lands on that edge only); exploratory — the
       gold glow and the live label repaint
- [ ] **F27** Select a non-Create / non-Archive node on
  Layout Test — a Panel node is a safe pick — and click the
  Delete (trash) button in the toolbar. PASS: the node and
  all connected edges are removed.
  Pin: tests/flow-operations.test.ts
       'performDeleteSelectedNodes: removes the selected
       intermediate node' (decides the node leaves the
       persisted graph); tests/flow-designer-actions.test.ts
       'applyDeleteNodes removes nodes and orphan edges'
       (decides the connected edges go with it);
       tests/flow-operations.test.ts
       'performDeleteSelectedNodes: keeps start/end when
       the selection mixes them with an intermediate';
       exploratory — the toolbar click and the canvas
       repaint
- [ ] **F28** Select an edge, click the Delete
  (trash) button in toolbar. PASS: edge is
  removed from the canvas.
  Pin: tests/flow-operations.test.ts
       'performDeleteSelectedEdge: removes the selected
       edge' (decides the selected edge leaves the
       persisted graph); tests/flow-operations.test.ts
       'performDeleteSelectedEdge: a node selection is a
       no-op'; tests/browser/canvas-gestures.test.ts
       'an edge selection enables Delete and
       removes the edge (F28)'; exploratory — the
       toolbar click and the canvas repaint
- [ ] **F29** Close the properties panel if it is
  open (empty-canvas click with a panel open
  restores the F14 saved viewBox — that is not
  this case). Turn Auto Fit ON first — the seed
  loads with it on but F14 left it off. Click Zoom
  in (icon-only buttons; `title` /
  `aria-label` "Zoom in" / "Zoom out") — an
  error toast "Disable Auto-Fit to change the
  view" appears and `viewBox` stands. Toggle
  Auto Fit OFF. Click Zoom in,
  then Zoom out, querying the canvas fresh after
  each click per `### Driving notes`. PASS:
  `viewBox` width and height
  shrink then restore (zoom steps ±0.1,
  clamped 0.25–2.0). Click the empty canvas
  once — `svg.getAttribute('viewBox')` keeps the
  zoomed value (never the wrap's client size).
  Toggle Auto Fit ON — the canvas re-fits to
  all nodes.
  Pin: tests/flow-designer-presenter.test.ts 'withZoomedIn
       steps +0.1 scaling the viewBox about its center;
       withZoomedOut reverses it' (decides one step of each
       button: zoom 1.0 → 1.1 with the viewBox scaled about
       its own centre, then back to 1.0 at the original
       width); tests/flow-zoom-to-fit.test.ts
       'fitBoxToCanvas clamps zoom to MAX_ZOOM for tiny
       content with panel offset' (decides the upper clamp
       through the shared `MAX_ZOOM`);
       tests/flow-zoom-to-fit.test.ts
       'fitBoxToCanvas clamps zoom to MIN_ZOOM for a huge
       box' (decides the lower clamp: a 20000-square box
       fits at zoom 0.25 with the viewBox centred on the
       box); tests/flow-zoom-to-fit.test.ts
       'a fit just under MIN_ZOOM restores after zoom in and
       out' (decides this case's PASS: from a fit near 0.25
       that covers the box, Zoom in shrinks the viewBox
       width and height and Zoom out restores them, zoom
       staying within 0.25–2.0);
       tests/flow-designer-presenter.test.ts
       'a close while the panel is already shut keeps the
       live viewBox (F29)' (decides closing an already-shut
       panel leaves the live viewBox alone and keeps the
       earlier save); exploratory — the Auto-Fit refusal
       toast on the zoom BUTTONS (only the wheel path
       carries a test); tests/flow-fsm-reduce.test.ts
       'empty canvas click keeps a zoomed viewBox'
       (decides pointer-down + pointer-up on empty
       canvas leaves viewBox and zoom untouched);
       tests/browser/canvas-pan.test.ts 'An empty-canvas
       click after deleting the open edge keeps the
       zoomed viewBox (F29)' and its node twin (decide
       that deleting the open panel's selection closes
       the panel, so the click restores no viewBox the
       panel saved on open)
- [ ] **F30** Edit a node name via the properties
  panel, wait 1 second for auto-save. Navigate
  away and return to the designer. PASS: all
  nodes, edges, and attributes persist.
  Positions persist only when Auto Layout is
  off — F18's second toggle left it on, so turn
  it off first to check that, and wait for the
  flow PUT before leaving. With Auto Layout on,
  boot re-lays-out to the current canvas, so a
  1-row snake may wrap to 2×2 on return —
  that is not a fail.
  Pin: tests/adapters-flow-mutations.test.ts 'putFlow
       persists every FlowSaveShape field' (decides a save
       survives a fresh read — the flow's own name and its
       node and edge counts);
       tests/flow-graph-relations.test.ts 'an added
       attribute is current with its payload' (decides an
       attribute ref's attributeId, mode, and isRequired
       are current on reassembly);
       tests/adapters-flow-queries.test.ts 'getFlowGraph
       lays out an auto-layout flow whose stored positions
       are placeholders' (decides the re-layout-on-load
       this case must not read as a fail);
       tests/flow-designer-open.test.ts 'with Auto
       Layout off, boot paints the positions the
       designer left (F30)' (decides a boot with Auto
       Layout off paints exactly the positions the
       toggle and rename PUTs stored — no recentre);
       exploratory —
       the 800 ms debounce and the navigate-away/back cycle
- [ ] **F31** Navigate to
  `flows/detail.html?flowId=nonexistent`. PASS:
  page handles gracefully — shows error state,
  no unhandled JS exception.
  Pin: tests/loading-states.test.ts 'a rejecting fetch
       renders the error state and calls neither hook'
       (decides the designer's own `loadInto` renders the
       error state — with its Try Again affordance — and
       calls no data hook when the bundle fetch rejects,
       which a missing flow id makes it do); exploratory —
       the live console staying clean

### Flow Designer — Undo/Redo

(Undo is undo-as-replay: the server resolves the restore target
by replaying the flow's own document-message-pair history against
its own undo operation-message-pair history — a stack+pointer, so
a second consecutive undo goes FURTHER back rather than
oscillating, and a save after an undo-undo truncates the abandoned
branch. Redo is client-only, an in-memory stack
(`web-app/app/flow-history.ts`) cleared by `recordFlowMutation()`
on every committed content edit. `flow_versions` routes were
RETIRED and the table is DELETED; undo walks the flow's own
document-message-pair history only. The cases below verify the
toolbar buttons, the keyboard shortcuts, the disabled states, and
that the canvas re-renders after each step.)

- [ ] **F32** Return to Layout Test — F31 left the browser
  on an error page. Add a state with F15's port-drag and
  wait for the node count to rise — F19–F31 have saved since
  F15, and undo steps back exactly one save. Then click
  the Undo toolbar button. PASS: that state and its
  connecting edge are removed. Redo button
  becomes enabled.
  Pin: tests/api-flows-undo-redo-relations.test.ts
       'ADD-THEN-UNDO deletes the added node: pair graph
       omits it (working-not-target is a deletion)'
       (decides the added node leaves the message-plane
       graph on undo); tests/flow-operations.test.ts
       'performUndo: restores the previous save (one step
       back), and stages a redo entry' (decides the redo
       stack gains exactly one entry — what enables the
       button); tests/flow-history.test.ts 'canRedoFlowEdits
       is true iff redo stack is non-empty'; exploratory —
       the toolbar click and the button's live enabled
       state
- [ ] **F33** Click the Redo toolbar button. PASS:
  the state and edge reappear.
  Pin: tests/flow-operations.test.ts 'performRedo:
       re-applies the popped version, snapshots the current
       state, and marks undo available' (decides the popped
       version's graph is written back and read back from
       the message plane);
       tests/api-flows-undo-redo-relations.test.ts 'REDO
       round-trip: redo re-applies the delete after an undo
       revived it (X tombstoned again)'; exploratory — the
       toolbar click and the canvas repaint
- [ ] **F34** Ensure Auto Layout is **off** — F18's second
  toggle left it on, but F30 already turned it off, so
  check the switch rather than toggling blind; a blind
  toggle turns it back on and the restore below then
  re-flows instead (F37b). Then move a node and press Cmd+Z
  (Mac) or Ctrl+Z. PASS: node returns
  to its previous position, pixel-identical (see F37b for
  the auto-layout exception to this promise).
  Pin: tests/flows-detail-shortcuts.test.ts 'Cmd+z is undo'
       (decides the chord resolves to the undo action);
       tests/flow-undo-cursor.test.ts 'undo cursor: a
       single undo restores the previous save (one step
       back)' (decides the restore target is the save
       immediately before the head, not the head itself);
       exploratory — that the restored coordinates are
       pixel-identical; no test asserts node positions
       across an undo
- [ ] **F35** Toolbar Delete (`data-action="delete-selected"`)
  on a non-Create / non-Archive node, same as F27.
  Wait until that node is gone, then Undo. Do
  not use Backspace unless F38's `aria-current`
  is already true. PASS: the state and all
  its connected edges are restored.
  Pin: tests/api-flows-undo-redo-relations.test.ts
       'DELETE-THEN-UNDO revives the deleted node and its
       edge: pair graph includes them, latest state is
       'restored'' (decides that after the undo BOTH the
       node and the edge deleted alongside it are back in
       the message-plane graph, their tombstones
       superseded); tests/flow-operations.test.ts
       'performUndo: restores the previous save (one step
       back), and stages a redo entry'; exploratory — the
       toolbar drive and the canvas repaint
- [ ] **F36** Undo and Redo buttons are disabled
  when their respective stacks are empty.
  Re-open the flow — a fresh load stages no redo,
  and F32–F35 have filled the stack otherwise.
  PASS: the Redo button renders disabled. (Undo
  may stay enabled at exhaustion — the designer
  marks undo history when `…/flows/:id/versions/`
  answers more than one part
  (`client/flow-queries.ts`) — and the click answers
  200 with the head and stores nothing.)
  Pin: tests/presenter-misc.test.ts 'buildToolbar disables
       undo, redo, and delete buttons when their actions
       are unavailable' (decides the `disabled` attribute
       renders on `data-action="undo"` and
       `data-action="redo"`); tests/flow-history.test.ts
       'canRedoFlowEdits is true iff redo stack is
       non-empty' (decides redo's enablement rule);
       tests/flow-undo-cursor.test.ts 'an undo at
       exhaustion stores nothing and answers the head'
       (decides the exhausted click answers 200 with
       the head and stores nothing); exploratory — the
       live button states
- [ ] **F37** Perform an action, undo, then perform
  a new action; let the new action's
  `PUT /api/organizations/:id/flows/:id` land —
  a panel rename saves `SAVE_DELAY_MS` = 800 ms
  after the last keystroke; do not click the
  canvas or another node before the PUT. PASS:
  the redo stack is cleared (redo button
  disabled).
  Pin: tests/flow-history.test.ts 'recordFlowMutation sets
       hasUndoHistory and leaves redo stack empty (F37)'
       (decides a committed content edit leaves the redo
       stack empty); tests/flow-history.test.ts
       'canRedoFlowEdits is true iff redo stack is
       non-empty' (decides the empty stack is what disables
       the button); exploratory — the 800 ms save and the
       live button state
- [ ] **F37a** An Undo sent from a stale head. RETIRED /
  N/A for the walk: no tab holds a stale head long
  enough to send one. A tab B in any jar is hidden while
  tab A saves, and reads once as it is shown; a shown
  tab B hears tab A's save on its notification stream
  and reads the new head within about a second. Its pins
  decide the 412 that a stale Undo meets and the second
  attempt that absorbs it. PASS vacuously.
  Pin: tests/flow-undo-cursor.test.ts 'undo cursor: a
       412 on attempt 1 is absorbed — attempt 2
       succeeds with no client-side baseline refetch'
       (decides the client absorbs the 412 and the
       second attempt lands);
       tests/flow-undo-cursor.test.ts 'a stale undo
       tag is 412 from the statement' (decides the
       stale latch refuses and stores nothing)
- [ ] **F37b** Toggle Auto Layout back on if F34 turned it
  off, then add a node via F15's plain port-drag (no
  Shift). Wait until the node count rises by one, then
  Undo. PASS: the canvas restores to the pre-edit graph.
  Now make ANY new edit (e.g. rename a node). PASS: node
  positions may re-flow to the auto-layout orientation on
  this next edit — expected, not a regression: the
  server-resolved restore is canvas-less, and auto-layout
  re-computes positions on its own next content change.
  Pixel-identical restores are promised only for
  non-auto-layout (manually-positioned) flows, per F34.
  Pin: tests/api-flows-undo-redo-relations.test.ts
       'ADD-THEN-UNDO deletes the added node: pair graph
       omits it (working-not-target is a deletion)' (decides
       the added node is gone after the undo);
       tests/adapters-flow-queries.test.ts 'getFlowGraph
       lays out an auto-layout flow whose stored positions
       are placeholders' (decides an auto-layout flow's
       positions are recomputed rather than read back
       verbatim); tests/browser/canvas-gestures.test.ts
       'plain port-drag on an auto-layout flow adds a
       node and Undo restores (F37b)'; exploratory —
       the re-flow landing on the next edit rather
       than on the undo

### Flow Designer — Keyboard Shortcuts

- [ ] **F38** Focus a `.flow-node` (Tab through
  chrome, or `js()` `.focus()` on the node) —
  do not Tab from document start expecting the
  first node. Tab through chrome lands on
  `svg.flow-canvas`, then the first `.flow-edge`
  or `.flow-node` in DOM order (the renderer emits
  every edge before every node) — that is PASS, not
  a skip. Wait for `aria-current="true"` before
  Delete / Backspace (F38) or Enter (F38b) / Space
  (F57a). Assert `aria-current="true"`; it
  also takes the selection (glow), panel closed.
  Press Delete or Backspace. PASS: the focused
  node is deleted; focus lands on `<body>`.
  Pin: tests/flow-canvas-tab.test.ts 'Tab from the canvas
       SVG enters the first item' (decides the very step
       this case's drive note describes:
       `nextCanvasTabIndex(4, -1, false) === 0`, and index
       -1 is exactly "focus is on the SVG, not an item");
       tests/flow-fsm-reduce.test.ts 'canvas-focus on an
       unselected node single-selects it with
       request-update and no open-panel' (decides the focus
       takes the selection without opening the panel);
       tests/flows-detail-shortcuts.test.ts 'Delete with
       canvas focus deletes' (decides the Delete chord
       resolves to the delete action when no editable
       target holds focus); tests/flow-operations.test.ts
       'performDeleteSelectedNodes: removes the selected
       intermediate node' (decides the delete lands);
       tests/browser/canvas-keyboard.test.ts 'Tab from the
       canvas enters the ring and marks the node' (decides
       Tab from the canvas reaches a node and marks exactly
       one `aria-current="true"`); exploratory — focus
       landing on `<body>` after the delete, and
       **Backspace**: `reduceDesignerShortcut` handles
       Delete and Backspace in one branch but only Delete
       is asserted
- [ ] **F38a** Focus a remaining `.flow-node`
  first (same chrome-first drive as F38).
  Next Tab moves to the next node or
  edge; from the last item it wraps to the first
  (DOM order) and never leaves the canvas.
  Selection follows the focus. With the panel
  open the camera pans to reveal the selection,
  zoom unchanged. Tab across a marquee-selected
  group keeps the group selected only while
  focus lands on one of its members — Tab
  order is DOM order (render order, not
  selection order), so the first tab onto a
  non-member collapses the selection to that
  node. PASS: focus and selection stay paired
  through every re-render.
  Pin: tests/flow-canvas-tab.test.ts 'Tab from the last
       canvas item wraps to the first';
       tests/flow-canvas-tab.test.ts 'Tab walks forward
       inside the ring'; tests/flow-canvas-tab.test.ts 'Tab
       outside the canvas ring is a no-op' (together decide
       the ring walks forward, wraps, and never leaves the
       canvas); tests/flow-fsm-reduce.test.ts 'canvas-focus
       collapses a foreign multi-selection to the focused
       node' (decides the marquee group collapses on the
       first non-member focus);
       tests/flows-detail-canvas-focus.test.ts 'a focusin
       outside a restore still promotes the focused node to
       the selection' (decides selection follows focus);
       tests/flow-designer-actions.test.ts
       'applyPanToRevealSelected centers a node, else null'
       (decides the pan-to-reveal, viewBox width and so
       zoom untouched); exploratory — the pairing surviving
       every live re-render
- [ ] **F38b** Tab to a node, press Enter — its
  panel opens and the node keeps focus through
  the re-render; Escape closes the panel and
  focus stays on the node. A mouse click
  selects without keeping focus. PASS:
  keyboard focus survives open and close.
  Pin: tests/flow-fsm-reduce.test.ts 'canvas-key-activate
       on a node single-selects it, opens the panel, and
       requests an update' (decides Enter on the focused
       node opens its panel);
       tests/flows-detail-shortcuts.test.ts 'Escape closes
       only an open panel' (decides Escape resolves to the
       close action only while a panel is open);
       tests/flows-detail-canvas-focus.test.ts
       'restoreCanvasFocus focuses the matching id once
       with preventScroll' (decides the rebuilt canvas
       re-focuses that same id, once);
       tests/browser/canvas-keyboard.test.ts 'Tab from the
       canvas enters the ring and marks the node' (decides
       Enter on a Tab-focused node renders
       `#prop-node-name` with exactly one node
       `aria-current="true"`); exploratory — focus staying
       on the node after Escape
- [ ] **F39** With Undo enabled, press Cmd+Z /
  Ctrl+Z — it matches the Undo toolbar button.
  Without a node click in between, press
  Cmd+Shift+Z / Ctrl+Shift+Z (the Shift-uppercased key is
  in `### Driving notes`) — it matches Redo. PASS:
  keyboard shortcuts match toolbar button
  behavior.
  Pin: tests/flows-detail-shortcuts.test.ts 'Cmd+z is
       undo'; tests/flows-detail-shortcuts.test.ts
       'Cmd+Shift+Z arrives as key Z and is redo';
       tests/flows-detail-shortcuts.test.ts 'Ctrl+Shift+z
       is redo' (the three decide that both chords resolve
       to the same 'undo' and 'redo' actions the toolbar
       buttons dispatch, including the Shift-uppercased
       key); exploratory — the live canvas result matching
       the buttons'

### Flow Designer — Additional Coverage

- [ ] **F40** Seed starts unlocked. First toggle of
  the Locked switch in the designer header locks:
  ports gone, `svg.flow-canvas` has
  `flow-canvas-locked`, node `<rect>` and
  edge vis-path `stroke` attributes are
  `hsl(var(--accent-text))`. Do not look for a
  CSS keyword `gold`. PASS: connection ports
  disappear from all middle nodes, the Delete
  toolbar button becomes disabled, and opening a
  properties panel shows panel controls as
  read-only (inputs `disabled`, every checkbox in
  the Members fieldset also `disabled` and
  unresponsive to clicks). Auto Layout remains
  enabled because it only repositions nodes
  without changing structure. Visual confirmation:
  locked strokes apply regardless of type (Create,
  Archive, Regular); edges use the same stroke
  (cycles remain dashed); edge-label backgrounds
  gain the same stroke; the dot-grid background
  renders unchanged from its unlocked appearance.
  Untoggle Locked: ports return, the Delete
  button re-enables, panel controls become
  editable, the human Members checkboxes become
  interactive again (an AI member's is display-only
  and stays disabled), and per-type colors return
  (Create green, Archive red, Regular blue,
  Cycle amber).
  Pin: tests/flow-graph-locked.test.ts 'a locked canvas
       paints node and edge strokes as accent-text, not
       type colors' (decides `flow-canvas-locked` on the
       svg, the accent-text stroke, and that no per-type
       stroke survives); tests/flow-graph-locked.test.ts
       'an unlocked canvas keeps per-type strokes' (decides
       the untoggle restores them);
       tests/presenter-misc.test.ts 'buildNodePanel
       disables inputs when the flow is locked' (decides
       `#prop-node-name` and every `data-member-id`
       checkbox carry `disabled`);
       tests/flow-operations.test.ts
       'performDeleteSelectedNodes: locked flow fails'
       (decides a locked flow refuses the delete);
       exploratory — the per-type colours the untoggle
       restores (the locked tests decide only that the
       three tokens are present or absent as a set, never
       which kind wears which, and "Cycle amber" — the
       `WARN` token — is asserted nowhere); the ports
       disappearing; the Delete button's own disabled
       attribute; the edge-label backgrounds; and the dot
       grid
- [ ] **F45** Open Layout Test. The 11-step walk is
  required, not optional. Rename 11 nodes one at a time; after
  each name, wait for that flow's `PUT /api/
  organizations/:id/flows/:id` in the network log
  (the save fires `SAVE_DELAY_MS` = 800 ms after
  the last keystroke) before selecting the next
  node. Then click Undo 11 times. After each Undo
  click, wait for the **canvas name/graph to
  change**, not merely HTTP 200 (exhaustion 200
  with no canvas change is F36). PASS: every one
  of the 11 renames reverts in order — undo walks
  the flow's own full document-message-pair
  history (`FLOW_VERSION_CAP` and `flow_versions`
  are retired; there is no 10-edit bound). A
  further Undo that answers 200 with no canvas
  change, Undo still enabled, is F36 exhaustion
  (the head, and nothing stored), not a missed step.
  Pin: tests/flow-undo-cursor.test.ts 'undo cursor: eleven
       saves walk eleven undos — N10 back to genesis, no
       cap' (decides eleven saves are reachable by eleven
       undos, each landing on the preceding name, with the
       twelfth reaching genesis — the no-cap covenant);
       exploratory — the live rename drive and the
       per-undo canvas change
- [ ] **F46** Edit a flow (rename a state), let
  auto-save complete. Navigate away from the
  designer to `flows/index.html`. Re-open the
  same flow. Click Undo. PASS: after the list
  round-trip, Undo must revert the rename the
  same way (wait for the canvas name/graph to
  change, not merely the undo POST's 200). The
  undo history survived navigation because it is
  the flow's own message-pair history, persisted
  to the schema, not held in memory. Unlike before
  Phase 14, this persistence has no 10-edit
  bound (see F45). Graph and name are undo
  content; Locked, Auto Layout, and Auto Fit
  are guards that undo never flips and never
  counts. Opening a flow writes nothing.
  Pin: tests/flow-undo-cursor.test.ts 'undo after lock
       toggles reverts name not lock' (decides an undo
       across lock toggles reverts the flow name and leaves
       isLocked alone); tests/flow-undo-cursor.test.ts
       'undo cursor: a flag-only pair is not a step'
       (decides a flag-only save is skipped by the cursor
       and its flag value is carried forward, never
       restored); tests/flow-designer-open.test.ts 'opening
       a flow does not append pairs' (decides opening
       writes nothing); tests/api-flow-document.test.ts
       'e2e: POST organizations/:id/flows/:id/undo forms a
       document message pair with graph matching the
       post-undo reassembly' (decides the undo POST
       answers 200); exploratory — the
       navigate-away/back round-trip and the live canvas
       revert

### Flow Designer — Flow Tags (API-only, no UI this phase)

(No manual browser case — Step 0 (Phase 14 Task 9) elected
API-ONLY: no designer affordance lands this phase. The
automated suite (`tests/api-flow-tags.test.ts`,
`tests/api-organization-isolation.test.ts`'s "nested
flows/:id/tags" fence case) is the sole coverage: PUT/GET/
DELETE lifecycle, ETag pinning survives further flow
saves, marked delete, member-tier authorization, two-tag
concurrency, and the org fence. A designer "tag current" action is tracked in
`TODO.md`.)

### Space Toggle (Pan Mode)

Pan mode is a toggle with no on-screen label: read it as the
`flow-pan-cursor` class on `.flow-canvas-wrap`, and set it as
each case requires before driving. F51–F53 need it OFF, or the
gesture pans instead of dragging, marquee-ing, or connecting.

- [ ] **F47** Toggle Auto-Fit **off** before
  F47–F49 pan (F29 left it on). After
  touching Auto-Fit (or any header switch), do
  **not** leave focus on that `button`: Space
  would activate it. Focus `svg.flow-canvas`
  (`tabindex="0"`) per `### Driving notes`, then
  send Space. PASS: a
  primary-colored outline appears around the
  canvas; the cursor becomes `grab` over canvas,
  nodes, and edges.
  Pin: tests/flow-fsm-reduce.test.ts 'space-toggle from off
       enables pan mode and emits cursor-on action'
       (decides Space with Auto Fit off sets `isPanMode`
       true and emits set-pan-cursor on);
       tests/flow-graph-locked.test.ts 'the canvas svg is a
       tab stop for Space pan' (decides the canvas carries
       `tabindex="0"` so it can take the focus this case
       needs); tests/browser/canvas-pan.test.ts 'Space
       toggles pan mode and a drag pans the viewBox'
       (decides a real Space keypress puts
       `flow-pan-cursor` on the canvas wrap); exploratory —
       the primary-coloured outline
- [ ] **F48** With pan mode on, tap the spacebar a second time.
  PASS: the outline disappears and the cursor returns to its
  default state.
  Pin: tests/flow-fsm-reduce.test.ts 'space-toggle from on
       disables pan mode and emits cursor-off action'
       (decides the second Space clears `isPanMode` and
       emits set-pan-cursor off);
       tests/browser/canvas-pan.test.ts 'Space toggles pan
       mode and a drag pans the viewBox' (its closing step
       decides the wrap loses `flow-pan-cursor` on the
       second Space); exploratory — the outline
       disappearing
- [ ] **F49** With pan mode on, drag the canvas, release, then
  drag again. PASS: both drags pan the viewport — pan mode
  persists across multiple drags until toggled off.
  Pin: tests/browser/canvas-pan.test.ts 'Space toggles pan
       mode and a drag pans the viewBox' (decides the first
       drag changes the canvas `viewBox` while pan mode is
       on); exploratory — the SECOND drag; no test drives
       two pans inside one pan-mode session
- [ ] **F50** Hold the spacebar down for two seconds without
  releasing. The first Space `keydown` must have
  `repeat: false`; hold may auto-repeat after that.
  PASS: pan mode toggles on exactly once; browser
  auto-repeat does not chatter the toggle.
  Pin: exploratory — the interaction layer's
       `if (ke.repeat) return` guard carries no CLI or
       browser test, and the FSM never sees the repeats
- [ ] **F51** Begin dragging a node — require an
  in-flight `dragging` gesture. While the drag is
  in flight, tap the spacebar. PASS: the drag
  completes unchanged; pan mode state is unchanged
  when the drag ends. Space mid-gesture must not
  toggle pan.
  Pin: tests/flow-fsm-reduce.test.ts 'space-toggle while
       dragging is ignored' (decides the reducer returns
       the identical state object and zero actions while a
       drag is in flight); exploratory — the live mid-drag
       keypress
- [ ] **F52** Begin a marquee selection on empty
  canvas — require an in-flight marquee. While the
  marquee is in flight, tap the spacebar. PASS:
  the marquee continues; pan mode state is
  unchanged when pointer-up resolves. Space
  mid-gesture must not toggle pan.
  Pin: tests/flow-fsm-reduce.test.ts 'space-toggle while
       marquee selecting is ignored' (decides the reducer
       returns the identical state object and zero actions
       while a marquee is in flight);
       tests/flow-fsm-scenarios.test.ts 'marquee drag
       covers two nodes → selection contains both
       (marquee)' (decides the marquee still resolves its
       selection at pointer-up); exploratory — the live
       mid-marquee keypress
- [ ] **F53** The flow must be unlocked (ports
  visible); do not start from a locked canvas.
  Shift-drag from a node port to begin a connect
  gesture. While connecting, tap the spacebar.
  PASS: the connect gesture continues; pan mode
  state is unchanged at pointer-up. Space
  mid-gesture must not toggle pan.
  Pin: tests/flow-fsm-reduce.test.ts 'space-toggle while
       connecting is ignored' (decides the reducer returns
       the identical state object and zero actions while a
       connect gesture is in flight); exploratory — the
       live mid-connect keypress
- [ ] **F54** With pan mode on and a pan drag in flight, tap the
  spacebar mid-drag. PASS: the pan drag continues; pan mode
  state is unchanged until the drag ends.
  Pin: tests/flow-fsm-reduce.test.ts 'space-toggle while
       panning is ignored' (decides the reducer returns the
       identical state object and zero actions while a pan
       is in flight); exploratory — the live mid-pan
       keypress
- [ ] **F55** Pan must be
  off first (F48 if pan is on), and Auto-Fit must
  be on — toggle it **on** if F47–F49
  turned it off. After touching the Auto-Fit
  button, move focus off it: focus
  `svg.flow-canvas` (`tabindex="0"`) per
  `### Driving notes`. If F29 just
  toasted the same Auto-Fit message, wait out
  `WHEEL_TOAST_COOLDOWN_MS` (2000) before the
  Space that must toast again. Then send Space
  once. PASS: an error
  toast appears ("Disable Auto-Fit to change
  the view"); pan stays off.
  Pin: tests/flow-fsm-reduce.test.ts 'space-toggle from off
       with autofit shows toast and stays off' (decides
       `isPanMode` stays false and an error-tone toast
       action is emitted); tests/browser/canvas-pan.test.ts
       'Space under Auto-Fit toasts and does not enter pan'
       (decides the real toast text appears and the wrap
       never gains `flow-pan-cursor`);
       tests/browser/canvas-pan.test.ts 'Space toggles pan
       after a node body drag' (decides that with Auto-Fit
       off, once a body drag's position is stored, Space
       on the canvas gives the wrap `flow-pan-cursor`);
       tests/browser/canvas-pan.test.ts 'Space after a node
       body drag still toasts under Auto-Fit' (decides
       that once a body drag's position is stored, Space
       on the canvas still shows the real toast text and
       the wrap lacks `flow-pan-cursor`);
       tests/browser/canvas-gestures.test.ts 'a marquee
       after a node body drag moves no node' (decides that
       once a body drag's position is stored, a marquee
       over the canvas selects every node and the dragged
       node's stored position holds for 600 ms after);
       exploratory — the 2000 ms cooldown
- [ ] **F56** Pan mode cannot be entered while Auto Fit is
  on — that is the covenant F55 just proved — so build the
  starting state in this order: Auto Fit **off**, focus
  `svg.flow-canvas`, Space (pan **on**), Auto Fit **on**,
  and only then tap Space again. F55 leaves Auto Fit on and
  pan off, so skipping the first two steps gets the
  Auto-Fit toast and pan never turns on. Focus the canvas
  per `### Driving notes` (its F56 entry is this case's own
  trap: a canvas click starts a pan gesture, Space is then
  ignored by `isGestureActive`, and a leftover Auto-Fit
  toast reads like a fail). Send Space with no in-flight
  gesture. PASS:
  pan mode turns off cleanly with no toast —
  exiting pan mode is always permitted.
  Pin: tests/flow-fsm-reduce.test.ts 'space-toggle from on
       with autofit still toggles off' (decides `isPanMode`
       goes false and set-pan-cursor off fires even under
       Auto Fit); tests/flow-fsm-reduce.test.ts
       'space-toggle off under autofit still
       request-updates' (decides no show-toast action is
       emitted on that path);
       tests/flow-fsm-reduce.test.ts 'space-toggle while
       panning is ignored' (decides the very trap this case
       names — a pan gesture in flight swallows the Space);
       exploratory — the live focus drive
- [ ] **F57** Open a regular node's panel first — F56 left
  the focus on the canvas, and `#prop-node-name` exists
  only while a regular-node panel is open. Focus that input
  (not a node) and tap the spacebar. PASS: a literal
  space character is inserted into the input;
  pan mode state is unchanged.
  Pin: tests/flow-fsm-reduce.test.ts 'space-toggle while
       form-focused is ignored' (decides the reducer
       returns the identical state object and zero actions
       when a form field holds focus);
       tests/flows-detail-shortcuts.test.ts 'texty inputs,
       textarea, and select are editable targets' (decides
       a text input is the editable target that suppresses
       the canvas chord); exploratory — the space character
       landing in the input
- [ ] **F57a** Tab to a regular node (not Create or
  Archive — those panels have no `#prop-node-name`).
  Tap Enter. PASS: the node's panel opens
  (`#prop-node-name` exists); pan mode stays off.
  Space on a focused node toggles pan and does not
  open the panel — that is F12, not this case.
  Pin: tests/browser/canvas-keyboard.test.ts
       'Tab from the canvas enters the ring and
       marks the node' (drives Tab then Enter and
       waits for `#prop-node-name`);
       tests/flow-fsm-reduce.test.ts
       'canvas-key-activate on a node single-selects
       it, opens the panel, and requests an update'
       (decides Enter's activation path);
       tests/browser/canvas-pan.test.ts
       'Space on a focused node toggles pan off
       and does not open the panel (F12)'

### Members Selector (Node Panel)

- [ ] **F58** Open a regular-node properties panel on
  Layout Test. PASS:
  the Members fieldset is the first body block, with a
  "Members" legend, a HUMANS group containing one
  labeled `<input type="checkbox" data-member-id="<id>">`
  per active human (alphabetized by full name), and an
  AIs group containing one checkbox per AI member
  (alphabetized by name). When the checkbox list overflows
  the panel height, the fieldset scrolls inside its own
  region.
  Pin: tests/presenter-misc.test.ts 'buildNodePanel for a
       regular node lists the member checkboxes grouped
       Humans / AIs' (decides the `#prop-node-members`
       fieldset, the HUMANS and AIs group labels, and one
       `data-member-id` / `data-ai-member-id` checkbox per
       member, each carrying its name); exploratory — the
       `<legend>Members</legend>` text, which that test
       does not assert; the alphabetical order; the
       fieldset's position as the first body block; and the
       overflow scroll
- [ ] **F59** Tick one human checkbox. Reload the page
  and reopen the same node panel. PASS: that human
  checkbox is still ticked, and the flow's own
  `GET /api/organizations/:id/flows/:id` in the network
  log carries `memberIds: [<humanId>]` on that node. AI
  checkboxes are display-only (`data-ai-member-id`): they
  reflect stored `agentIds` and never write. The seed puts
  `agentIds` on Lead-to-Close alone, so Layout Test has no
  stored list to preserve here — that half of the covenant
  is a Layer 1 assertion, not a walk observation.
  Pin: tests/flow-designer-actions.test.ts
       'applyUpdateNode patches memberIds' (decides the
       tick patches memberIds on that node and leaves its
       siblings empty); tests/flow-graph-relations.test.ts
       'an added member with no later removal is current'
       (decides the added member is current on reassembly);
       tests/flow-designer-presenter.test.ts
       'buildFlowSaveShape keeps stored agentIds and person
       memberIds' (decides the save keeps stored agentIds
       while writing the human memberIds); exploratory —
       the reload-and-reopen round trip
- [ ] **F60** Untick the human checkbox. Reload the page
  and reopen the panel. PASS: the checkbox is unticked and
  the flow GET no longer carries that id in `memberIds`.
  Pin: tests/flow-graph-relations.test.ts 'a later removal
       drops the member' (decides the untick's removal
       event wins over the earlier add on reassembly);
       tests/adapters-flow-save-events.test.ts 'remove a
       member emits one removed event' (decides the save
       delta carries exactly one removed member event);
       tests/flow-designer-presenter.test.ts
       'buildFlowSaveShape keeps stored agentIds and person
       memberIds'; exploratory — the reload-and-reopen
       round trip
- [ ] **F61** Untick all human checkboxes so `memberIds`
  is `[]`. Reload the page. PASS: every human checkbox
  in the panel is unticked. The node now displays the
  danger badge per F73 if no humans remain.
  Pin: tests/presenter-misc.test.ts 'buildNodePanel marks
       currently assigned member checkboxes as checked'
       (decides the ticked state is drawn from `memberIds`,
       so an empty list ticks none);
       tests/flow-graph-hazard.test.ts 'zero members on a
       regular node renders danger' (decides the emptied
       node earns the danger level); exploratory — the
       reload round trip
- [ ] **F62** Lock the flow via the designer-header Locked switch.
  Open a regular-node panel. PASS: every checkbox in the
  Members fieldset is rendered with the `disabled`
  attribute; clicking does nothing. Untoggle Locked before
  moving on.
  Pin: tests/presenter-misc.test.ts 'buildNodePanel
       disables inputs when the flow is locked' (decides
       every `data-member-id` checkbox carries `disabled`);
       exploratory — the click doing nothing
- [ ] **F63** Open a Start-node panel. PASS: the header
  shows the "Create" title and close button — no
  Members fieldset (Create nodes never assign members).
  Pin: tests/presenter-misc.test.ts 'buildNodePanel renders
       the start node with its display label, not its
       stored name' (decides the start node's panel renders
       its own name and NOT the "State Properties" heading
       — and it is that heading's branch that carries the
       Members fieldset); exploratory — the close button
- [ ] **F64** Open an End-node panel. PASS: the header
  shows the "Archive" title and close button — no
  Members fieldset.
  Pin: exploratory — the sibling test 'buildNodePanel
       renders the complete node as Archive' asserts only
       that the string "Archive" appears somewhere in the
       output, which the regular-node branch satisfies from
       its own name input; nothing decides the Archive
       panel's shape
- [ ] **F65** Open an edge panel. PASS: the header shows
  "Transition Properties" title and close button — no
  Members fieldset.
  Pin: tests/presenter-misc.test.ts 'buildEdgePanel shows
       the transition name plus resolved From and To node
       names' (decides the panel renders "Transition
       Properties" plus the from and to names); exploratory
       — the close button and the absent fieldset
- [ ] **F66** MOOT (Phase Final). The `flow_versions` table
  is DELETED; there is nothing to inspect. Member
  assignment is captured only in the flow's own
  document-message-pair history (`message_pairs`) — F67
  confirms a `memberIds` change is still undoable through
  it. Record PASS (MOOT). Do not score DRIFT: the
  document already names the deleted table.
  Pin: tests/api-flows-versions-retired.test.ts 'pair-chain
       GET flow versions; table-backed vid 404' (decides
       the retired route 404s rather than serving a version
       row); exploratory — nothing left to drive
- [ ] **F67** Tick one checkbox in the Members fieldset,
  then wait for the `memberIds` PUT (`SAVE_DELAY_MS`
  800 ms) before Cmd+Z (Mac) / Ctrl+Z (Win/Linux).
  PASS: the panel stays open on that node and the
  checkbox unticks — `memberIds` changes are undoable
  like name changes.
  Pin: tests/api-flows-undo-redo-relations.test.ts 'MEMBER
       add + undo: the member is gone after undo' (decides
       the undo drops the added member from the
       message-plane graph); tests/flow-operations.test.ts
       'performUndo: keeps the panel open on a surviving
       node and restores memberIds' (decides `isPanelOpen`
       stays true, the selection stays on that node, and
       its memberIds revert);
       tests/flows-detail-shortcuts.test.ts 'a Members
       checkbox is not an editable target' (decides the
       chord is not suppressed by the just-clicked
       checkbox); exploratory — the live checkbox repaint

### Attribute Editor (Node Panel)

- [ ] **F68** On Customer Onboarding, double-click the
  **Review** node. In the
  "Attributes" fieldset, click the "+ Add Attribute…"
  dropdown. PASS: the picker lists the Customer Profile
  attributes Review does not already reference, sorted
  alphabetically — Annual Revenue, Company Logo, Contact
  Phone, Founded On, Industry, Number of Employees,
  Supporting Documents — loaded
  via `getRecordAttributesByRecord` from the nested
  `record-types/:id/attributes` collection on the message
  plane.
  (Regression for the captured-presenter bug in the
  attribute-picker handler: this exact click used to do
  nothing because the handler closed over a presenter
  captured at init time, which had no selection.)
  Pin: tests/adapters-flow-records.test.ts
       'getRecordForFlow returns the bound record id, or
       null if unbound' (decides which record the designer
       resolves for this flow);
       tests/adapters-record-attributes.test.ts
       'getRecordAttributesByRecord returns only the
       attributes for the given recordId' (decides the
       picker's source list is that record's own
       attributes); exploratory — the unreferenced-only
       filter and the click landing on the current
       presenter
- [ ] **F69** Continuing from F68, select **Industry**
  from the picker. PASS: the row "Industry" appears
  in the list with mode (Editable / Read-only) and
  required toggles. The dropdown remains available so
  additional attributes can be added.
  Pin: tests/flow-operations.test.ts
       'performAddAttributeRef: appends a ref to the single
       selected node' (decides the picked attribute is
       appended to that node and persisted);
       tests/flow-designer-actions.test.ts
       'applyAddAttributeRef appends to the matching node'
       (decides only the selected node gains the ref);
       exploratory — the row's mode and Required controls
       and the dropdown staying available
- [ ] **F70** Continuing from F69, click the remove ("×")
  control on the "Industry" attribute row. If the
  Industry row is absent, DEFERRED on F69. PASS: the row
  disappears from the attributes list, leaving Review as
  the seed had it.
  Pin: tests/flow-operations.test.ts
       'performRemoveAttributeRef: removes the ref from the
       single selected node' (decides the ref leaves the
       persisted node); tests/adapters-flow-save-events.test.ts
       'remove an attribute emits one removed event';
       tests/flow-graph-relations.test.ts 'a later removal
       drops the attribute' (decides the removal is current
       on reassembly); exploratory — the "×" control and
       the row disappearing
- [ ] **F71** Lock Customer Onboarding via the
  designer-header Locked switch.
  Reopen Review's panel and click the disabled
  "+ Add Attribute…" dropdown in the Attributes
  fieldset. PASS: nothing happens — no panel change,
  no toast, no attribute row appended (a disabled
  `<select>` does not fire `change`). Untoggle Locked
  before moving on; FS and F2 read this flow later.
  Pin: tests/flow-operations.test.ts
       'performAddAttributeRef: locked flow fails' (decides
       that even were a change to fire, a locked flow
       appends nothing); exploratory — the `<select>`'s own
       `disabled` attribute, which no test asserts, and the
       absent toast
- [ ] **F72** Reopen Review's panel. Tick one unticked
  human in the Members fieldset, then click the
  "+ Add Attribute…" dropdown in the same panel. PASS:
  the dropdown remains functional and lists Review's
  unreferenced record attributes. Untick that human
  again so Review returns to its two seeded members.
  (Regression: a `memberIds` commit
  replaces the presenter, so a click handler that
  captured a stale presenter would have acted on the
  pre-commit snapshot — this case proves the handler
  reads the current presenter at click time.)
  Pin: tests/flow-designer-presenter.test.ts 'a presenter
       built from withInteractionState reports the selected
       node, and the source presenter remains unchanged'
       (decides a commit yields a NEW presenter carrying
       the selection while the stale one is left untouched
       — the seam this regression rides);
       tests/flow-designer-actions.test.ts 'applyUpdateNode
       patches memberIds' (decides the tick and untick);
       exploratory — the picker still working after the
       member commit
- [ ] **F73 — Hazard severity rendering.** Back on Layout
  Test, on a regular
  (non-start, non-complete) node, vary the member count
  and outgoing-edge count and confirm the bottom-left
  badge:
    - **0 members** → red no-entry sign (`iconNoEntry`,
      `.flow-node-danger`). Hover → tooltip
      "Members required".
    - **0 outgoing edges** (regardless of member count) →
      red no-entry sign, tooltip "Dead end (no outgoing edges)"
      when `memberIds.length > 0`.
    - **1 member AND ≥1 outgoing edge** → yellow triangle
      (`iconAlertTriangle`, `.flow-node-warning`). Hover →
      tooltip "Single member assigned (no backup)".
    - **≥2 members AND ≥1 outgoing edge** → no badge.
  Confirm the start node and the complete node never
  display a badge regardless of state.
  Pin: tests/flow-graph-hazard.test.ts 'zero members on a
       regular node renders danger';
       tests/flow-graph-hazard.test.ts 'one member with no
       outgoing edges (dead-end) renders danger (precedence
       over warning)'; tests/flow-graph-hazard.test.ts 'one
       member on a regular node with outgoing edges renders
       warning'; tests/flow-graph-hazard.test.ts 'two or
       more members with outgoing edges renders no hazard';
       tests/flow-graph-hazard.test.ts 'a start node never
       renders hazard regardless of member count';
       tests/flow-graph-hazard.test.ts 'a complete node
       never renders hazard regardless of member count';
       tests/flow-graph-hazard.test.ts 'multiple members
       but no outgoing edges still renders danger (dead-end
       takes precedence)' (decides the "regardless of
       member count" half of the dead-end rung, which the
       one-member test alone does not reach:
       `shouldShowMemberHazard(buildNode('n1', ['hw_1',
       'hw_2', 'hw_3']), []) === 'danger'`) — the seven
       together decide every rung of the precedence ladder
       this case walks; exploratory — the painted icons,
       their bottom-left slot, and the hover tooltips
- [ ] **F74** With the Properties panel closed,
  confirm the flow canvas fills the content area
  to the right of the global sidebar (panel-aware
  fit honors `PANEL_WIDTH_PX`). Open the panel,
  pan the canvas (Auto Fit off and pan mode on, per
  F47), then close the panel via the X.
  PASS: pan/zoom/auto-fit/panel-toggle interactions
  read the *content-area* clientWidth, not the
  full viewport — the global sidebar does not
  steal canvas space.
  Pin: tests/flow-zoom-to-fit.test.ts 'fitBoxToCanvas with
       panelOffsetPx=0 reproduces today's full-canvas
       centered fit' (decides the panel-closed fit centres
       on the whole canvas width);
       tests/flow-zoom-to-fit.test.ts 'fitBoxToCanvas panel
       offset shifts content pixel position from
       full-canvas center to right-visible center (panel on
       left)' (decides the panel-open fit excludes the
       panel strip and nothing else);
       tests/flow-detail-toast-overflow.test.ts
       'flow-detail page-root clips the designer, not the
       viewport' (decides the designer is bounded by the
       content area, not the viewport); exploratory — the
       live content-area measurement
- [ ] **F75** Open the seeded "Layout Test: Proposal Review
  Cycle" with Auto Fit on — this seed's edges sit inside the
  nodes' bounding box and do not arc past the outermost nodes. PASS:
  the whole drawn graph, including the edge curves and waypoints,
  sits inside the canvas
  with margin; nothing clips at any edge (the prior bug
  sliced the bottom routing). Then toggle Auto Fit off then
  on, add then delete an edge, and undo. PASS: every re-fit
  re-frames the full *drawn* content (curves included),
  never just the node rectangles — the camera measures the
  rendered SVG (`.flow-content` `getBBox`), not node
  positions.
  Pin: tests/flow-zoom-to-fit.test.ts 'fitBoxToCanvas
       viewBox contains a box that extends far beyond the
       node cluster' (decides a fitted viewBox contains the
       whole measured box, not merely the node rectangles);
       tests/flow-designer-presenter.test.ts 'withFitToBox
       frames a box that extends far below the nodes
       (edge/waypoint geometry)' (decides the presenter's
       own re-fit covers a deep dip on both top and bottom
       edges); tests/flow-designer-presenter.test.ts
       'withFitToBox re-fits the viewBox but does NOT move
       nodes (viewport op contract)' (decides the re-fit is
       a camera op, never an auto-layout); exploratory —
       the `getBBox` measurement itself and the painted
       margins
- [ ] **F77 — Node focus.** Open Layout Test and hover
  Deep Review. PASS: Deep Review, Triage and the four
  panels stay bright with the five transitions between
  them; every other state and transition fades, the
  Create state's transition among them. Move off the
  states. PASS: everything returns. Click Deep Review,
  then move the pointer off the canvas. PASS: the fade
  stays while it is the one state selected. Tab to a
  state. PASS: the fade follows keyboard focus.
  Pin: tests/browser/flows.test.ts 'hovering a state in
       the designer fades what it does not touch';
       tests/browser/flows.test.ts 'a focused state fades
       every other state and transition, the Create
       state's among them'; tests/browser/flows.test.ts 'a
       lone selected state keeps the fade once the pointer
       leaves the canvas'; tests/browser/flows.test.ts
       'the fade follows keyboard focus';
       tests/flow-focus.test.ts 'a focused state lights
       itself, its transitions in and out, and the states
       at their other ends'; tests/flow-focus.test.ts 'the
       pointer wins, then keyboard focus, then a lone
       selected state'; exploratory — the fade's easing

---

## F2. Workbox

### Workbox Source Flow

- [ ] **AA-WB-SETUP** Verify Customer Onboarding is
  READY in Create work order — its Review node names
  Sarah Chen and Emily Rodriguez. Workbox's Create Work
  Order draws only on flows the mock seed already
  publishes; it does not depend on any AA or F case
  creating one live.
  Pin: tests/mock-flow-readiness.test.ts 'mock admin sees
       Customer Onboarding and Lead-to-Close' (decides
       Customer Onboarding is READY); exploratory — the
       live dropdown listing and the Review node's member
       names

### Workbox Inbox (`workbox/`)

- [ ] **WB1** Navigate to `workbox/`. PASS: the page
  shows the "Workbox" title, no subtitle, and a
  "Create work order" button
  (plus icon + label; mobile short label "Create").
  Under the header sits the "Search
  work orders…" box, and below it a pill group labelled "Filter work
  orders" holds "Claimed by Me", "Archived by Me", a
  thin divider, then one pill per flow by name. The left
  box lists "Work Orders claimed by me" above "Work
  Orders available to me"; the right box holds the
  first row's work order.
  There is no Active / Archived by Me segmented control.
  The user-facing word is the past participle Archived,
  never Archive.
  Pin: tests/presenter-workbox-inbox.test.ts 'workbox
       index.html holds the pills, the lists, and the
       box, no subtitle';
       tests/presenter-workbox-pills.test.ts 'the pills
       run Claimed by Me, Archived by Me, a divider, then
       flows by name';
       tests/browser/workbox-box.test.ts 'arriving opens
       the first row and leaves the address';
       tests/browser/workbox-transition.test.ts 'the
       workbox shows the pills and the claimed list above
       the available list'
- [ ] **WB2** With no work orders claimed by or
  available to the current member, the left box keeps
  both headings and says "No work orders claimed by me"
  and "No work orders available to me".
  Pin: tests/presenter-workbox-inbox.test.ts 'each list
       keeps its heading when empty';
       tests/presenter-workbox-inbox.test.ts 'available
       empty copy is No work orders available to me';
       tests/presenter-workbox-inbox.test.ts 'claimed
       empty copy is No work orders claimed by me'
- [ ] **WB3** Press "Archived by Me". PASS: it is pressed
  (`aria-pressed="true"`, primary) and every other pill
  is dimmed; the left box holds one list, "Work Orders
  archived by me", most recently archived first, in
  place of the other two. Press it again. PASS: both
  lists return and no pill is dimmed. The right box moves
  only if the pill takes its row away (WB35).
  Pin: tests/presenter-workbox-inbox.test.ts 'Archived
       by Me draws one list in place of the two';
       tests/workbox-inbox.test.ts 'this member's archive
       transition is archived-by-me';
       tests/workbox-inbox.test.ts 'buildInboxItems still
       sorts' (decides newest first);
       tests/presenter-workbox-pills.test.ts 'a pressed
       pill is primary and dims the rest';
       tests/browser/former-member.test.ts 'workbox
       Archived by Me still loads after B28 (WB3)'
- [ ] **WB24 — Flow pills.** Read the flow pills. PASS:
  one per flow name among the work orders in the two
  lists, by name, each ending in `claimed/total` — of
  that flow's listed work orders, how many are claimed
  by me and how many there are; "Claimed by Me" and
  "Archived by Me" each end in one count. Each pill's
  accessible name says what its numbers mean
  ("Customer Onboarding: 2 claimed by me of 4", "5 work
  orders claimed by me"). Press Customer Onboarding.
  PASS: both lists narrow to that flow — the claimed
  list holds `claimed` rows and the two hold `total` —
  and an emptied list says "… in Customer Onboarding".
  Press it again. PASS: today's lists return.
  Pin: tests/presenter-workbox-pills.test.ts 'a flow
       pill counts claimed of total';
       tests/presenter-workbox-pills.test.ts 'each pill's
       name says what its numbers mean';
       tests/presenter-workbox-inbox.test.ts 'a flow pill
       narrows both lists to its flow';
       tests/presenter-workbox-inbox.test.ts 'an empty
       list under a flow pill names the flow';
       tests/browser/workbox-pills.test.ts 'pressing a
       flow pill narrows both lists and pressing it again
       restores them'
- [ ] **WB25 — Claimed by Me.** Press "Claimed by Me".
  PASS: the left box holds only "Work Orders claimed by
  me", as many rows as the pill counts.
  Pin: tests/presenter-workbox-inbox.test.ts 'Claimed by
       Me draws only the claimed list';
       tests/presenter-workbox-pills.test.ts 'the by-me
       pills count their lists'
- [ ] **WB26 — Pills under a search.** Type a term in the
  search box. PASS: every pill keeps its place; the
  counts follow the matches, a flow with none reading
  `0/0`; a pressed pill narrows the matches; an emptied
  list reads "No work orders match “<term>”". Clear the
  box. PASS: the counts return.
  Pin: tests/presenter-workbox-pills.test.ts 'a search's
       answer counts while the full read's flows keep
       their pills'; tests/presenter-workbox-inbox.test.ts
       'a search's empty line wins over the flow';
       exploratory — the live counts while typing

### Workbox — Create Work Order

- [ ] **WB4** Click "+ Create work order". PASS: a
  dropdown opens with up to two labeled sections — READY
  (clickable rows, one per publishable flow) includes at
  least Customer Onboarding and Lead-to-Close. It may
  hold more by now: E7, earlier in this walk,
  unconditionally creates a flow whose bare start+complete
  graph has zero non-exempt nodes, so
  `validateFlowForCreation` reports it `ready` with zero
  problems — a live third READY row — and F's own Flow
  Designer edits may add further flows still. NOT READY
  includes Fusion Angle Flow and Layout Test: Proposal
  Review Cycle — disabled rows for any flow with
  zero-member or dead-end nodes, each carrying a red
  no-entry icon and a subtitle "1 node needs attention"
  or "N nodes need attention". Their exact problem counts
  (16 and 15 in the untouched seed) may also have drifted:
  F's Flow Designer cases (F19, F32–F39) edit Layout
  Test's own graph earlier in this walk. Hover a NOT
  READY row. PASS: cursor stays default (no `pointer`),
  `aria-disabled="true"` is present, no `data-flow-id`
  attribute.
  Pin: tests/mock-flow-readiness.test.ts 'mock admin sees
       Customer Onboarding and Lead-to-Close' (decides the
       untouched seed's exact READY pair and NOT READY
       problem counts — a fact about the seed alone, not
       a live guarantee once E7 and F have run);
       exploratory — the live dropdown's exact contents
       by the time F2 is reached, the NOT-READY subtitle
       text and its node-count wording (the adapter test
       pins `problemCount`; whether the page glue's
       subtitle string reflects that exact number live is
       unverified by any test), `aria-disabled="true"`,
       the no-entry icon, and the hover cursor
- [ ] **WB4a** Click a `NOT READY` row. PASS: nothing
  happens — the dropdown stays open, no navigation occurs
  (the click handler ignores rows without
  `data-flow-id`).
  Pin: exploratory — the live no-op click; the handler's
       `data-flow-id` guard carries no CLI or browser
       test
- [ ] **WB5** Click Customer Onboarding from the READY
  section. PASS: the work order is created and opens in
  the right box at the first post-start state ("Data
  Capture") without leaving the page: the address gains
  `?id=<id>`, the label `Work order <id>` is in the box's
  header, and the claim place reads "Claimed by <you>"
  beside "Release" — a create birth-claims.
  Pin: tests/adapters-work-orders.test.ts
       'postWorkOrderCreation seeds work order, flow
       link, and three state events in one call' (decides
       creation lands the work order at the flow's
       post-start node, not the Create node itself);
       tests/browser/workbox-transition.test.ts 'fill and
       submit moves the box to my next work (WB11)'
       (creates through the page and finds the new work
       order in the box and the address); exploratory —
       the claim place's live label
- [ ] **WB5a** Click the Data Capture → Review `submit`
  edge to select it, then click the Delete (trash)
  toolbar button — F28's own gesture. Reload Workbox and
  open Create work order. PASS: the subject sits in
  `NOT READY` with subtitle "1 node needs attention".
  Restore the edge the same way (or via Undo), reload.
  PASS: the subject returns to `READY`.
  Pin: tests/adapters-flow-publish.test.ts
       'validateFlowForCreation flags dead_end on a
       non-End node with zero outgoing edges' (decides
       the dead-end detection this edge removal
       exercises); exploratory — the live edge-select +
       delete gesture and the reload/dropdown re-check
- [ ] **WB5b — Server-side gate.** No manual browser
  verification is needed — the production IIFE bundle
  does not expose `postWorkOrderCreation` on the console,
  so a DevTools-driven check is not available against the
  deployed build. This case PASSES by virtue of automated
  coverage alone.
  Pin: tests/adapters-flow-publish.test.ts
       'validateFlowForCreation reports ready when every
       regular node has a member and an outgoing edge';
       tests/adapters-flow-publish.test.ts
       'getFlowsForCreation partitions ready and notReady
       flows'

### Workbox — Work Order Box

- [ ] **WB6** Open a work order. PASS: the right box
  shows a title row — the flow name, then at its right
  end the claim place — then the work order id
  badge, the current state badge, and attributes
  rendered from the current node's attribute
  references. There is no close or back button.
  Pin: tests/presenter-workbox-detail.test.ts
       'WorkboxDetailPresenter exposes id and flow name
       from the work order';
       tests/presenter-workbox-detail.test.ts
       'renderableAttributes are the current node refs
       and buildPage renders a labeled input per required
       attribute with a marker';
       tests/presenter-workbox-detail.test.ts 'the box has
       no close or back control'; exploratory —
       the live state badge
- [ ] **WB7** Attribute types render correctly: text
  inputs, selects, number inputs, date inputs,
  checkboxes, and radio buttons as appropriate for each
  attribute type in the flow definition.
  Pin: tests/presenter-workbox-detail.test.ts
       'buildAttributeInputHtml renders a text input
       carrying the attribute id';
       tests/presenter-workbox-detail.test.ts
       'buildAttributeInputHtml renders a number input for
       the number attribute type';
       tests/presenter-workbox-detail.test.ts
       'buildAttributeInputHtml renders a date input for
       the date attribute type';
       tests/presenter-workbox-detail.test.ts
       'buildAttributeInputHtml renders a select with one
       option per choice plus a placeholder';
       tests/presenter-workbox-detail.test.ts
       'buildAttributeInputHtml renders a radio group with
       one collectable input per option';
       tests/presenter-workbox-detail.test.ts
       'buildAttributeInputHtml renders a bare checkbox
       input for the checkbox type'
- [ ] **WB8** Transition buttons appear below the
  attributes, one per outgoing edge from the current
  node, labeled with the edge name, enabled only under
  my live claim.
  Pin: tests/presenter-workbox-detail.test.ts
       'buildPage claimed-by-me enables transitions';
       tests/presenter-workbox-detail.test.ts 'buildPage
       unclaimed shows disabled fields with values and
       disabled transitions'
- [ ] **WB9** One claim button, "Claim" or "Release".
  Pressing "Release" releases (WB13). Open a work order
  another member holds, with `?id=`. PASS: an
  organization admin sees the holder's name and
  "Release", and pressing it releases that claim; a
  plain member sees the name with no button.
  Pin: tests/browser/workbox-box.test.ts 'the claim
       button claims and releases';
       tests/browser/workbox-box.test.ts 'the admin
       releases another member's claim';
       tests/presenter-workbox-detail.test.ts 'an admin
       sees another member's claim with Release';
       tests/presenter-workbox-detail.test.ts 'a member
       sees another member's claim with no button'
- [ ] **WB10** Open a work order. PASS: below the badges
  are "Review" and "History" tabs, Review showing the
  attributes and transitions (an archived work order
  reads "This work order is complete"). Press History.
  PASS: all transitions with from/to state names, user
  name, and relative timestamp. Type a value, look at
  History, and come back. PASS: the value is still there.
  Open another row. PASS: the same tab shows. A newly
  created work order shows Review. Left and Right move
  between the tabs.
  Pin: tests/presenter-workbox-detail.test.ts 'buildPage
       shows a single Created -> Triage history row for a
       freshly created work order';
       tests/presenter-workbox-detail.test.ts 'buildPage
       history lists transitions newest first with their
       attribute values';
       tests/presenter-workbox-detail.test.ts 'the box
       shows one of its two views';
       tests/presenter-workbox-detail.test.ts 'a complete
       work order's Review view says so';
       tests/browser/workbox-box.test.ts 'the History tab
       keeps typed values and stays through rows';
       exploratory — the relative-timestamp formatting, a
       new work order's tab, and the Left and Right keys
- [ ] **WB10a — No bind chrome.** Open a work order on a
  flow that has a record-type join. PASS: there is no
  "Bind instance" button, no bind-instance dialog, and
  no bind-prompt title. A bound instance may still show
  an Instance badge that identifies the record; the
  badge is a link (`?instance=<id>`) to its record on
  the Records page, which opens with that instance's row
  scrolled into view.
  Pin: tests/presenter-workbox-detail.test.ts
       'buildPage claimed-by-me enables fields and omits
       bind chrome'; tests/presenter-workbox-detail.test.ts
       'the binding badge links to its instance' (decides
       the link); tests/browser/record-instance-link.test.ts
       'an instance link brings its row into view'
       (decides the scroll)
- [ ] **WB10b — Unclaimed fields disabled with values.**
  Open an unclaimed (or lapsed) work order that has
  instance values. PASS: attribute inputs are disabled
  and still show those values; transition buttons are
  shown and disabled; the claim button reads "Claim".
  To work it, press it.
  Pin: tests/presenter-workbox-detail.test.ts
       'buildPage unclaimed shows disabled fields with
       values and disabled transitions';
       tests/presenter-workbox-detail.test.ts 'an
       unclaimed work order offers Claim'
- [ ] **WB27 — Open and the address.** Click an
  available row. PASS: its work order fills the right
  box, the row is outlined (`aria-current="true"`), the
  address gains `?id=<id>` beside `organization=`, and
  the page does not navigate. Reload with `?id=<id>`.
  PASS: that work order opens. Cmd/Ctrl-click a row's
  title. PASS: a new tab opens
  `workbox/index.html?id=<id>` with it open. From
  Customer Profile on the Records page, open the Work
  orders tab and click a work order. The tab shows while
  the record is open for reading, not in its edit form:
  `scrollIntoView` the work order (`block: "center"`)
  before the click. PASS: the workbox
  opens it in the box.
  Pin: tests/browser/workbox-box.test.ts 'opening a row
       fills the box, marks the row, and sets the id';
       tests/browser/workbox-box.test.ts 'loading the page
       with an id opens that work order';
       tests/browser/workbox-box.test.ts 'the Records
       page's work order link opens it in the workbox';
       tests/item-address.test.ts 'closing removes the id
       and keeps the rest';
       tests/presenter-workbox-inbox.test.ts 'a row's
       title links to the workbox with its id';
       exploratory — the modified click's new tab
- [ ] **WB35 — One row stays open.** Navigate to
  `workbox/`. PASS: the first row's work order is open
  and outlined, and the address names none. Open an
  available row, then press "Claimed by Me" while holding
  a claim. PASS: the box moves to the first claim. Search
  for text nothing matches. PASS: the box reads "No work
  order is open"; clear the search and a row opens. Under
  "Claimed by Me" press "Release". PASS: the next claim
  opens. Claim a work order, type a value, and search it
  away. PASS: the box keeps it and the value. Open a row,
  and let another member claim it. PASS: the box keeps it
  and names them. An organization admin also sees
  "Release" (WB9); a plain member sees no button.
  Pin: tests/browser/workbox-box.test.ts 'arriving opens
       the first row and leaves the address';
       tests/browser/workbox-box.test.ts 'a pill that takes
       the open row opens the first one drawn';
       tests/browser/workbox-box.test.ts 'a search with no
       match empties the box until a row is back';
       tests/browser/workbox-box.test.ts 'releasing under
       Claimed by Me opens the next claim';
       tests/browser/workbox-box.test.ts 'typed values keep
       their work order through a search';
       tests/browser/workbox-box.test.ts 'a claim another
       member took offers the admin Release';
       tests/workbox-next.test.ts 'the first drawn row that
       opens is the box's';
       tests/workbox-next.test.ts 'a first row that was
       sent on is passed over'
- [ ] **WB36 — Select several.** Shift-click a range of
  work orders. PASS: each is outlined over its age color,
  and a bar offers Claim and Release, each counting the
  rows it allows, with no move buttons. Press Claim. PASS:
  the allowed rows are claimed and the toast counts them,
  and one another member claimed first is skipped by
  name. Type in the search box, then select and Release
  mine. PASS: the rows update at once.
  Pin: tests/list-selection.test.ts 'a plain click selects
       one, Shift a range, Cmd or Ctrl toggles' (the
       gestures); tests/browser/workbox-box.test.ts 'a bulk
       claim skips a row another member took first';
       exploratory — the live Release mine

- [ ] **WB28 — The claim place.** Open, in turn, an
  unclaimed work order, one I claim, one another member
  claims, an archived one, and an unclaimed one not
  assigned to me. PASS: a "Claim" button; the words
  "Claimed by <me>" and a "Release" button; the words
  "Claimed by <them>" with "Release" for an organization
  admin (WB9) and no button for a plain member; nothing;
  the words "Not assigned to you" and no button. A
  lapsed claim reads as no claim.
  Pin: tests/presenter-workbox-detail.test.ts 'an
       unclaimed work order offers Claim';
       tests/presenter-workbox-detail.test.ts 'an
       unclaimed work order I may not claim shows Not
       assigned to you and no Claim';
       tests/presenter-workbox-detail.test.ts 'my claim
       shows my name and Release';
       tests/presenter-workbox-detail.test.ts 'a member
       sees another member's claim with no button';
       tests/presenter-workbox-detail.test.ts 'an admin
       sees another member's claim with Release';
       tests/presenter-workbox-detail.test.ts 'an archived
       work order has no claim place'
- [ ] **WB29 — Phones.** At 375×800, open a row. PASS:
  the page scrolls the box into view below the mobile
  header; arriving, before any tap, it stays at the top.
  Submit the only row drawn on to a step that is not
  yours (WB30 c). PASS: the box empties and the page
  returns to the lists.
  At 1280×800 with a long list, scroll the
  lists. PASS: the open work order stays in view. At
  375×800 claim the open work order. PASS: the flow name
  keeps its line, the claim controls below it.
  No window reaches 375 wide: for each 375×800 part set
  `Emulation.setDeviceMetricsOverride` to 375×800 with
  `deviceScaleFactor: 1` and `mobile: true`, as its pins
  do, send `Emulation.clearDeviceMetricsOverride` before
  the 1280×800 part, and end the case with it.
  Pin: tests/browser/workbox-box.test.ts 'on a phone only
       the person's open scrolls to the box';
       tests/browser/workbox-box.test.ts 'on a phone a
       claim leaves the title its width'; exploratory —
       the sticky box at desktop width, and the return to
       the lists (the emptied page is too short to scroll,
       so no test can tell the return from the clamp)

### Workbox — Transitions

- [ ] **WB11** With a claimed-by-me work order open in
  the box (a live create on Customer Onboarding binds a
  fresh instance, birth-claims, and opens it there),
  fill Company Name and Contact Email, scroll to
  `submit`, and click it → Review. PASS: the transition
  POSTs `work-orders/:id/transition` (200) and the
  "Transition complete" toast shows. Review does not list
  Tony Stark, so the box moves on: once the lists
  refresh — the row gone from my lists, since Review is
  not my step — it opens the topmost claimed
  work order or, with none, the topmost available one,
  never this one, and the address's `?id=` follows. The
  page does not navigate, and no "Work order detail
  refresh failed" toast shows.
  Pin: tests/browser/workbox-transition.test.ts 'fill
       and submit moves the box to my next work (WB11)'
- [ ] **WB30 — After a transition.** (a) In the flow
  designer, add Tony Stark to Customer Onboarding's
  Review members and save. A work order keeps the graph
  it was born with, so create a Customer Onboarding
  work order, submit it to Review, and claim it there.
  Fill Reviewer Notes, scroll to "needs revision", and
  click it. PASS: Data Capture lists Tony, so the box
  stays on the work order, now at Data Capture, its
  claim place offering "Claim". Then remove Tony from
  Review's members again, so the seeded roster stands
  for the cases after. (b) Claim
  one work order, then submit a Data Capture one. PASS:
  the box opens the topmost claimed work order. (c)
  Press "Claimed by Me" while holding one claim, and
  submit it. PASS: the box empties — no available list is
  drawn to fall back to. (d) Search for one work order's
  id and submit it. PASS: it leaves my lists,
  and the box empties rather than reopen it. The step's
  list decides both the lists and where the box goes.
  Pin: tests/step-claimants.test.ts 'a current member
       the step names in memberIds may claim';
       tests/step-claimants.test.ts 'no one may claim at
       an archive step';
       tests/workbox-next.test.ts 'the work order sent on
       never opens'; tests/workbox-next.test.ts 'under
       Claimed by Me there is no available row to fall
       back to'; tests/browser/workbox-transition.test.ts
       'a transition to a step that lists me keeps the box
       on the work order';
       tests/browser/workbox-transition.test.ts 'a
       transition to a step that is not mine opens my
       topmost claimed work order';
       tests/browser/workbox-transition.test.ts 'with only
       the claimed list drawn and none left the box
       closes'; tests/browser/workbox-transition.test.ts
       'the box never reopens the work order it sent on'
- [ ] **WB16** Read the network log across WB11's
  transition (never `js()` fetch — the bearer is
  memory-only, per the explorer prompt). Drive WB16
  in WB11's turn, on the workbox document, with the
  read armed before `submit`: CDP `Network` enabled
  before `submit`, or
  `performance.getEntriesByType('resource')` read on
  the same document once the "Transition complete"
  toast shows — the transition no longer navigates, so
  the document keeps its buffer (Driving notes,
  WB11/WB16). There is no submit-time binding PUT.
  PASS:
  the transition POST is `work-orders/:id/transition`
  (200) whose body
  is the **instance shape** (`targetState`, `instance_id`,
  `record_type_id`, `set`/`clear` delta, `release`,
  `transitionAt` — no `fieldValues` bag) and carries a
  strong `If-Match` naming the work order's etag and the
  instance's; a pure move omits
  `set`/`clear`/`instance_id`/`record_type_id` and sends
  the work order's etag alone (without it the POST is
  428); a sibling instance revision pair
  advances the head when the transition was value-bearing.
  Derived WO history is chain order, oldest first
  (`versions/`), with one non-claim event per transition
  (`state` = target node id, `member_id` = actor,
  `at` = RFC-3339 Zulu). Live form
  values come from the instance head, not a history fold.
  Pin: tests/api-work-order-binding.test.ts 'fresh bind →
       200; detail + list embed; unbound omits keys';
       tests/api-work-order-transition-instance.test.ts
       'value-bearing fresh If-Match → 200; head advances'
       (its own assertion checks
       `instancePairCount === before + 1` — decides the
       sibling revision pair advancing the head);
       tests/api-work-order-transition-instance.test.ts
       'a value-bearing transition names both heads';
       tests/api-work-order-transition-instance.test.ts
       'a pure move sends the work order's tag' (decides
       a pure move without a tag is 428 and with the
       work order's tag is 200);
       tests/api-work-order-transition-instance.test.ts
       'pure move carrying instance_id → 400';
       tests/api-work-order-transition-instance.test.ts
       'pure move carrying record_type_id → 400' (both
       decide a pure move must omit them);
       tests/api-work-order-versions.test.ts 'a work order
       lists its versions oldest first, each part the
       version its tag serves';
       exploratory — the live network-log read itself
- [ ] **WB12** Click a work order row. PASS: the box
  opens it and the page does not PUT
  `work-orders/:id/claim`; the button still reads
  "Claim".
  Pin: tests/browser/workbox-box.test.ts 'opening a row
       fills the box, marks the row, and sets the id'
       (decides the head is still unclaimed after
       opening)
- [ ] **WB13** On a claimed-by-me work order, press
  "Release". PASS: DELETE `work-orders/:id/claim`
  (200); the button is disabled while the DELETE is in
  flight and reads "Claim" only when it answers; the row
  moves to available-to-me; the form and the transition
  buttons disable.
  Pin: tests/browser/workbox-box.test.ts 'the claim
       button claims and releases';
       tests/adapters-work-orders.test.ts
       'deleteWorkOrderClaim DELETEs claim and derives
       claim_released'
- [ ] **WB13a — Claim → release → reclaim.** Open an
  available row and press "Claim", "Release", and
  "Claim" again. PASS: the message
  plane carries `claimed` → `claim_released` →
  `claimed`. On a seeded work order born claimed —
  `pJ3ifccWP7aUR3G66Wv8Dg`, at Negotiation, claimed as
  Sarah Chen in a second jar, since Negotiation lists
  her — its first claim records `claim_expired` for Lisa
  Wang's lapsed birth claim, then `claimed`. The seeded
  rows in Tony's lists are born unclaimed.
  Pin: tests/browser/workbox-box.test.ts 'the claim
       button claims and releases';
       tests/api-work-order-claim.test.ts 'a released
       claim allows a fresh claim';
       tests/mock-data-pairs.test.ts 'claiming a seeded
       work order expires its birth claim'
- [ ] **WB19** Subject: the bound WO from WB11–WB13
  (WB14 archives it later; history is still readable
  after archive). After transitioning a work order
  through at least two states, read the derived history
  (`GET work-orders/:id/versions/` or the matching pairs
  in `message_pairs`) for this work order's id. PASS:
  versions are in chain order, oldest first (the last is
  current); each non-claim event, in the `events` of the
  version that recorded it, has the immutable shape
  `{id, state, member_id, at, field_values}`,
  with `state` carrying the target node's identifier;
  and `GET work-orders/:id/history` answers 404.
  Live values live on the instance head; history
  `field_values` may be empty for new-shape transitions.
  Pin: tests/api-work-order-versions.test.ts 'a work order
       lists its versions oldest first, each part the
       version its tag serves';
       tests/api-work-order-history.test.ts 'a work order's
       /history is a router 404' (decides the retired
       route answers 404); exploratory — that no app code path
       ever mutates an existing pair (an architectural
       invariant, not a single assertion)
- [ ] **WB19a — Two-tab 412 in the box.**
  Subject: the same bound Active WO from WB11–WB13,
  now at Review, driven as Sarah Chen in her second jar,
  claimed by "Claim" (or already claimed-by-me). Drive
  before WB14. If the WO is already archived,
  DEFERRED on WB14 — not FAIL. Open it in the box
  in two tabs of her jar.
  In tab 1, type a value into a field first and leave
  it unsent: a shown tab repaints on the bell and a
  hidden one reads once when shown, so a value typed
  only after tab 2's save meets the fresh head, and
  its submit answering 200 is not a FAIL.
  In tab 2, open the bound record on the Records page.
  The Instances section sits below the fold at
  1280×800 — `scrollIntoView` the row's
  `[data-action="edit-instance"]` (`block:
  "center"`), then click it. Do not click the
  record-type header Edit (that opens the type form).
  Change an instance value and Save so the head etag
  advances (or drive a second transition). Back in
  tab 1, the typed value stays; transition. PASS: tab 1
  receives 412, re-GETs the instance, re-presents
  the box with a conflict notice and a
  warning toast ("This instance changed
  underneath you — values refreshed; re-apply your
  edit"), and does **not** auto-retry the
  transition. A targeting miss on header Edit is
  BLOCKED, not FAIL.
  Pin: tests/api-work-order-transition-instance.test.ts
       'value-bearing stale If-Match → 412' (decides the
       server 412 when a transition's held etag is
       stale); tests/browser/workbox-box.test.ts 'a write
       behind typed values meets the conflict notice on
       submit (WB19a)' (decides a bell leaves typed
       values alone, and the stale submit's 412
       re-presents the box with the notice and its toast
       and retries nothing); exploratory — the live
       two-tab drive
- [ ] **WB19b — Direct instance PATCH vs transition 412
  convergence.** Subject: the same bound Active WO from
  WB11–WB13, now at Review, driven as Sarah Chen in her
  second jar. Drive before WB14. If the WO is already
  archived, DEFERRED on WB14 — not FAIL. With a bound
  WO open in the box and a value typed in it, unsent
  (WB19a's order), PATCH the same
  instance from the Records page (her save) so the
  head advances; then attempt a value-bearing
  transition in the stale box. PASS: same 412
  recovery shape as WB19a. Conversely, after a successful
  **value-bearing** transition (set/clear + If-Match —
  Review fills Reviewer Notes), a stale instance Save on
  the Records page 412s and recovers — drive the converse
  as a plain instance Save from that page, never as a WO
  transition: Review has two outgoing edges, and its
  `approve` edge archives the WO — exactly the transition
  WB14 still needs to drive later (value-bearing, with
  Reviewer Notes), so do not pre-empt it here. Open the
  instance Edit form on the Records page BEFORE the
  transition and keep it open: a record panel in reading
  state reloads on a ring, and an Edit opened
  after the transition reads the fresh head, so that Save
  is 200 — not a FAIL. A **pure move** (no set/clear,
  no If-Match) does not advance the instance etag; a
  Save with the held etag is 200, not a FAIL.
  Pin: tests/adapters-work-orders.test.ts
       'postWorkOrderTransition 412s when the snapshot etag
       is stale against a concurrent PATCH' (decides the
       forward direction: an instance PATCH advances the
       etag, so a stale-etag transition afterward 412s);
       tests/api-work-order-transition-instance.test.ts
       'value-bearing transition then stale instance PATCH
       is 412' (the converse direction);
       tests/api-work-order-transition-instance.test.ts
       'pure move does not advance instance etag; held
       If-Match PATCH is 200';
       tests/presenter-record-instances.test.ts 'edit form
       surfaces 412 conflict notice' (the record panel's own
       conflict-notice render); exploratory — the live
       re-present and warning toast in the workbox's box
       specifically

### Workbox — Completion

- [ ] **WB14** Drive WB14 only after WB19a and WB19b
  have scored lines in the checkpoint: this case
  archives their subject. If either has no line yet,
  drive it now, then come back. Its subject is WB11's
  work order, now at Review, driven as Sarah Chen in her
  second jar. If the work order is
  not claimed-by-me, first press "Claim"
  (WB13a): without a live claim its transition buttons
  are disabled (WB10b). Transition it to the completion
  (Archive) node (its `isArchive` is true) — on Review
  fill Reviewer Notes and click `approve`. PASS: an
  archive node is no one's step, so the box moves on to
  the topmost claimed or available work order, or
  closes; the row leaves both lists, and "Archived by
  Me" lists it, its count one higher.
  Pin: tests/workbox-inbox.test.ts 'this member's archive
       transition is archived-by-me';
       tests/step-claimants.test.ts 'no one may claim at
       an archive step'; exploratory — the live transition and
       the box's move
- [ ] **WB15** Press "Archived by Me" and click a
  completed row. PASS: the box shows the read-only view
  — its badges, "This work order is complete" under
  Review, and its history under History; no attributes,
  transition buttons, or claim place.
  Pin: tests/presenter-workbox-detail.test.ts 'buildPage
       on a complete work order hides the attributes
       card, transition buttons, and release button';
       tests/presenter-workbox-detail.test.ts 'a complete
       work order's Review view says so';
       tests/presenter-workbox-detail.test.ts 'an archived
       work order has no claim place'; exploratory — the
       live read-only render

### Workbox — Data Integrity

- [ ] **WB17** With a work order open in the box,
  navigate away and come back with Back. PASS: all data
  persists, and the address's `?id=` reopens the same
  work order.
  Pin: tests/browser/workbox-box.test.ts 'loading the page
       with an id opens that work order' (decides the
       reopen); exploratory — page-navigation data
       persistence

### Workbox — Concurrency & Integrity

- [ ] **WB18** Open the same unclaimed work order in the
  box as two members in two cookie jars: Tony Stark in
  the walk's tab, and Marcus Johnson in a second jar
  minted as SV6 does (Driving notes, SV6/SV7/SV10), at
  a work order at Data Capture, which lists both. In
  Tony's tab, press "Claim". Opening inspects. In
  Marcus's, still offering "Claim", press it.
  PASS: Marcus's claim is refused — his box latched the
  head from before Tony's claim, so `PUT
  work-orders/:id/claim` answers 412 — a toast carries
  "Failed to claim work order", his box never offers
  "Release", and it re-reads to the holder's name with
  no button: "Claimed by Tony Stark". A plain member's
  page shows the holder's name and no button. An
  organization admin who does not hold the claim sees
  that holder's name and Release (WB9);
  the row is in neither of his lists.
  (A claim the server refuses with 409 `work order is
  already claimed` toasts "Someone else holds that work
  order"; a box that read after Tony's claim shows no
  button to try.) This work order's version chain
  carries one live `'claimed'` event, Tony's (a stale
  prior claim is superseded by a `'claim_expired'`
  event, never overwritten in place). Inspect via
  derived `GET work-orders/:id/versions/` (oldest
  first; claim events carry `field_values: []`). Two
  tabs of one jar are one member: the second opens on
  the holder's "Release" and appends no claim (WB23's claim
  half).
  Pin: tests/api-work-order-claim.test.ts 'a live claim by
       another member is a 409';
       tests/api-work-order-claim.test.ts 'a foreign
       live claim is 409 from the head' (decides the
       409 body and that nothing is stored);
       tests/api-work-order-claim.test.ts 'two-actor
       contention: the second claim on a stale tag is
       412 and exactly one claimed event lands';
       tests/api-work-order-claim.test.ts 'an expired claim
       is superseded atomically' (the general
       never-overwritten-in-place invariant, though this
       specific live drive is unlikely to trigger an
       actual expiry);
       tests/browser/workbox-box.test.ts 'a claim another
       member took offers the admin Release';
       tests/browser/workbox-box.test.ts 'a plain member's
       refused claim names the organization admin who holds
       it' (Marcus's page reads "Claimed by Tony Stark");
       tests/presenter-workbox-detail.test.ts 'a member
       sees another member's claim with no button';
       exploratory — Marcus's live toast and lists

### Workbox — Personal inbox

The inbox is personal. Available-to-me is the work at
a step where I may claim (`mayClaim`,
`shared/step-claimants.ts`): every unclaimed or
released active work order whose step names me, or,
for an organization admin, names no current person.

- [ ] **WB20** As the demo user, navigate to `workbox/`.
  PASS: the left box lists this member's live claims
  under "Work Orders claimed by me" and, below them,
  available-to-me (unclaimed or released, not
  `isArchive`, at a step where I may claim), each
  oldest last transition first. Another member's live
  claim is omitted. No row draws in both lists. Rows do
  not name a claimant.
  Pin: tests/workbox-inbox.test.ts 'an unclaimed active
       work order is available';
       tests/workbox-inbox.test.ts 'this member's live
       claim is claimed';
       tests/workbox-inbox.test.ts 'another member's
       live claim is omitted';
       tests/workbox-inbox.test.ts 'buildInboxItems still
       sorts';
       tests/workbox-inbox.test.ts 'a step listing only
       Sarah is in her Available, not in an organization
       admin's';
       tests/workbox-inbox.test.ts 'a step that lists
       nobody is in an organization admin's Available,
       not in a member's';
       tests/workbox-inbox.test.ts 'where a step lists
       only a person who has left, an organization admin
       sees the row and a member does not';
       tests/workbox-inbox.test.ts 'a departed person and
       a current AI seat: an organization admin sees the
       row, the AI seat sees it, a member does not';
       tests/workbox-inbox.test.ts 'work under a lapsed
       claim at a step that lists me is available to me';
       tests/workbox-inbox.test.ts 'a work order born with
       two births at a step that lists LISTED is in their
       Available';
       tests/workbox-inbox.test.ts 'a search answer's
       rows split by the rule, with the current members
       of the last full read: a matched row at a step
       that does not admit me is in no list'
- [ ] **WB21** Press "Archived by Me". PASS: only work
  this member last transitioned onto an `isArchive`
  node is listed. Another member's archive is omitted.
  Pin: tests/workbox-inbox.test.ts 'this member's
       archive transition is archived-by-me';
       tests/workbox-inbox.test.ts 'another member's
       archive is omitted'
- [ ] **WB22** Inspect
  `web-app/app/presenters/workbox-inbox.ts`. PASS:
  `buildInboxItems` takes four parameters —
  `(workOrders, activeClaimsByWo, currentMemberIds,
  claimant)` — and returns
  `{ available, claimed, archivedByMe }`.
  Its exports include `InboxItem`, `InboxListKind`,
  `InboxLists`, `ActiveClaim`, `InboxSection`,
  `buildInboxItems`, `inboxSectionsOf`, and
  `buildInboxLists`. There is no `InboxMode`, no
  `WorkboxInboxPresenter`, and no item `position`.
  Pin: tests/workbox-inbox.test.ts calls
       `buildInboxItems` with exactly these four
       arguments, so AT1's `deno check` rejects any
       further required parameter
- [ ] **WB23** Open the holder's work order in the box in
  two tabs of one cookie jar. PASS: the second tab shows
  the holder's "Release" and the form editable, and
  appends no claim. Release is the claim button, not
  `#unclaim-btn`.
  Pin: tests/browser/workbox-box.test.ts 'opening a row
       fills the box, marks the row, and sets the id'
       (decides opening never claims);
       tests/presenter-workbox-detail.test.ts 'the work
       order box has no bind or unclaim chrome';
       tests/api-work-order-release.test.ts 'a release
       with no live claim answers the head'
- [ ] **WB34 — Waiting legend.** Navigate to
  `workbox/`. PASS: above the lists one legend shows a
  red swatch, "Much slower than usual", an amber swatch,
  "Slower than usual", in the same tints as the waiting
  rows, on one line at 1280×800; hovering it says rows
  are compared with each step's usual time over the last
  90 days, and that a step with under 10 visits uses 14
  and 30 days; the lists have no group headings and the
  rows keep their oldest-first order. Type in the search
  box. PASS: the legend stays and the matches keep their
  best-match order.
  Pin: tests/presenter-workbox-inbox.test.ts 'one legend
       above the lists explains the row tints';
       tests/presenter-workbox-inbox.test.ts 'the legend
       stays when no row is waiting';
       tests/presenter-workbox-inbox.test.ts 'a search
       keeps its order under the legend'; exploratory —
       the painted swatches
- [ ] **WB33 — Arrow keys.** Open a row, then press
  Down and Up. PASS: focus and the open work order move
  one row at a time through the lists as drawn, and stop
  at either end. Type into a claimed work order's field,
  or pick an option in one, focus its row, and press
  Down. PASS: focus moves, the box keeps the work order
  and the typed or picked value, and Enter opens the
  focused row. At 375×800 the arrows move focus only.
  No window reaches 375 wide: for that part set
  `Emulation.setDeviceMetricsOverride` to 375×800 with
  `deviceScaleFactor: 1` and `mobile: true`, as WB29
  does, and end the case with
  `Emulation.clearDeviceMetricsOverride`.
  Pin: tests/browser/workbox-box.test.ts 'the arrow keys
       walk the rows and open them';
       tests/browser/workbox-box.test.ts 'the arrow keys
       keep typed values';
       tests/browser/workbox-box.test.ts 'the arrow keys
       keep a picked option'; exploratory — Enter and the
       phone width
- [ ] **WB32 — The queue.** At 1280×800, read the
  lists. PASS: each list's heading starts with a dot in
  the list's tone and ends with how many rows it draws;
  each row has a left edge in that tone, the flow name
  with the age at its right, and the state badge beside
  the work order id below; the lists' column is narrower
  than the work order box.
  Pin: tests/presenter-workbox-inbox.test.ts 'a heading
       counts the rows it draws'; exploratory — the
       painted tones and column widths
- [ ] **WB31 — Waiting rows.** Navigate to
  `workbox/` and wait for the lists to settle. PASS: an
  open row whose step has 10 or more visits in the last
  90 days is tinted in the warning tone once it has
  waited longer than that step's mean time plus one
  standard deviation, and in the error tone past two;
  hovering its age shows "Usual time at <step>: <time>".
  A row whose step has fewer visits is tinted from 14 and
  30 days instead, and its age's tooltip says there is
  too little history to compare. Each tinted row's age is
  bold in the same tone, and a screen reader hears
  "Slower than usual" or "Much slower than usual". Rows
  under "Archived by Me" are never tinted, nor is a row
  with no move on record. Where a history cannot be
  read, every row is tinted from 14 and 30 days, and its
  age's tooltip reads "Marked after 14 and 30 days
  without a move".
  Pin: tests/presenter-workbox-inbox.test.ts 'a row is
       slower than usual past one standard deviation over
       its step's mean and much slower past two';
       tests/presenter-workbox-inbox.test.ts 'a row with
       history is compared with its step's usual time, and
       says so';
       tests/presenter-workbox-inbox.test.ts 'a step with
       under 10 visits falls back to fixed days and says
       why';
       tests/presenter-workbox-inbox.test.ts 'with too
       little history a row waits from 14 days and is late
       from 30';
       tests/presenter-workbox-inbox.test.ts 'a stalled
       open row is marked and a completed one is not';
       tests/presenter-workbox-inbox.test.ts 'a row with no
       move on record is not marked';
       tests/presenter-workbox-inbox.test.ts 'before step
       times land a row is marked by fixed days';
       tests/workbox-step-times.test.ts 'a step's usual
       time is the mean and spread of its visits';
       tests/workbox-step-times.test.ts 'a step nobody has
       visited has no usual time';
       tests/workbox-step-times.test.ts 'visits older than
       the stats window do not count';
       tests/workbox-step-times.test.ts 'usual times read
       one history for each work order in the named steps'
       flows, and none beyond';
       tests/workbox-step-times.test.ts 'one unreadable
       history fails the usual times';
       tests/browser/workbox-box.test.ts 'an unreadable
       history leaves rows marked by fixed days';
       tests/browser/workbox-box.test.ts 'a row's text
       holds 4.5:1 at every level' (decides each level
       wears a fill of its own and every text on it holds
       4.5:1); exploratory — the hues of the painted tints

### Workbox — Chat

- [ ] **WB37 — The chat follows the box.** Open a work
  order. PASS: under it a Chat section reads "No
  messages yet." and offers a box and Send. Open
  another. PASS: its own chat shows. Empty the box.
  PASS: no chat shows.
  Pin: tests/browser/workbox-chat.test.ts 'the chat follows
       the box'; tests/presenter-workbox-chat.test.ts 'the
       empty list reads No messages yet.'
- [ ] **WB38 — Send.** Type two lines and press Send.
  PASS: the message shows at once with my name, "just
  now", and both lines; the composer empties.
  Pin: tests/browser/workbox-chat.test.ts 'send, edit, and
       delete paint at once'; tests/browser/workbox-chat.test.ts
       'two typed lines show as two lines';
       tests/relative-time.test.ts 'relativeTime names each
       band of the past' ("just now")
- [ ] **WB39 — Edit and delete my own.** As a member, edit
  my message and save. PASS: the new text and
  "edited". Delete it and confirm. PASS: it is gone;
  another member's message carries neither button.
  Pin: tests/browser/workbox-chat.test.ts 'send, edit, and
       delete paint at once'; tests/presenter-workbox-chat.test.ts
       'a member sees Edit and Delete on their own alone'
- [ ] **WB40 — Live, while I type.** Type a value in a
  field and a draft in the chat, then have another
  member send a message to this work order. PASS: it
  appears; the value and the draft are as typed. It
  reads the sender's name, on an organization admin's
  page and on a plain member's, which names another
  person by the name the roster serves any member.
  Pin: tests/browser/workbox-chat.test.ts 'a ring keeps the
       typed values and the draft, focus and selection
       included' (an organization admin's page);
       tests/browser/workbox-chat.test.ts 'an organization
       admin edits another member's message' (a plain
       member's page names another person)
- [ ] **WB41 — Who wrote it.** A message sent under an AI
  seat's token, and one from a member since removed.
  PASS: the seat's name; "Former member".
  Pin: tests/presenter-workbox-chat.test.ts 'an AI seat's
       message names the seat';
       tests/presenter-workbox-chat.test.ts 'a former
       member's message reads Former member'; exploratory —
       the live page
- [ ] **WB42 — An organization admin puts a chat right.**
  As an organization admin, edit a member's message
  and save. PASS: the new text under my name, with
  "edited"; on that member's page it reads my name too.
  Delete another member's message and confirm. PASS:
  it is gone.
  Pin: tests/browser/workbox-chat.test.ts 'an organization
       admin edits another member's message';
       tests/browser/workbox-chat.test.ts 'a ring while the
       delete dialog asks waits for its close' (the delete);
       tests/api-chat.test.ts 'work orders: an organization
       admin deletes a member's message'
- [ ] **WB43 — Markdown renders.** Send a message holding
  `**bold**`, a two-item list, a table, a link, and
  `<b>x</b>`. PASS: bold text, a list, a table, and a
  link that opens in a new tab; `<b>x</b>` shows as
  typed.
  Pin: tests/markdown.test.ts 'emphasis renders';
       tests/browser/workbox-chat.test.ts 'the chat's list
       shows no numbers and no indent, and a message's lists
       keep theirs'; tests/markdown.test.ts 'a table,
       strikethrough, and a bare URL render';
       tests/browser/workbox-chat.test.ts 'a link opens in a
       new tab and the draft stays'; tests/markdown.test.ts
       'raw HTML shows as text'

(The chat routes on the other five kinds, records, ideas,
projects, objectives, and flows, are API-only this unit:
no manual browser case. The automated suite
(`tests/api-chat.test.ts`, which drives the chat at the API
for all six kinds, and `tests/api-organization-isolation.test.ts`'s
"a chat on another organization's path is 403" fence case)
is the sole coverage for them.)

---

## FS. Flow Statistics

**Mock-data blast radius:** the mock seed adds ~38 work
orders to "Customer Onboarding" and ~6 to a second flow,
plus their flow-work-order join rows and transition
chains — Workbox cases (WB1–WB35) and dashboard counts
elsewhere in the walk are lower bounds, not equalities,
because of this.

Hover/click on SVG `<g>` is compositor-mouse
driveable on this page (no pointer-capture
FSM, unlike `flows/detail`).

### Flow Statistics Page (`flows/stats.html`)

- [ ] **FS1** From `flows/index`, click a flow card's chart
  icon → lands on `flows/stats.html?flowId=<id>`. The page
  renders the heat-tinted SVG canvas, and in the header, after
  the back button, title, and window badge, one bar holding a
  path stepper and a legend gradient captioned `share of flow
  time`. A blank gutter stands where the designer's tool
  column stands (the zoom buttons appear in it only with Auto
  Fit off). No left toolbar, no slide-in props panel, no
  connection ports, no marquee. The cursor over a node is
  `pointer` (clicking is allowed); no port-drag affordance
  appears.
  Pin: tests/navigation.test.ts 'buildPageUrl appends
       flowId param for flow-stats';
       tests/presenter-flow-stats.test.ts 'emits an
       svg with role=img and no editor affordances';
       tests/presenter-flow-stats.test.ts 'the bar's
       legend: end labels, caption, no inline gradient';
       tests/presenter-flow-stats.test.ts 'buildBar on
       the first path: label, hover text, prev disabled';
       tests/presenter-flow-stats.test.ts 'Auto Fit on
       leaves the gutter blank';
       tests/browser/flow-canvas-box.test.ts 'the stats
       canvas measures what the designer canvas
       measures'; exploratory — the left toolbar,
       props panel, and marquee absent from the page
       shell, and the pointer cursor over a node
- [ ] **FS2** From `flows/detail`, click the Stats button in
  the header → same stats page. The "Designer" / back button
  returns to `flows/detail.html?flowId=<id>` (and preserves
  `projectId` if set).
  Pin: exploratory — the live Stats/back navigation
       and the preserved `projectId`
- [ ] **FS3** Node borders and tints span the ramp on the flagship
  flow ("Customer Onboarding"): a regular node wears its heat
  as its border and a 22% tint of it as its fill. Data
  Capture is yellow/red (hot), Review (heat 0.24) is cool
  teal — `pages-flow-stats.css` mixes `--heat-stop-low`
  toward `--heat-stop-mid` across heat-t 0..0.5, and 0.24 is
  48% of that segment. Create and Archive hold no time and
  wear no heat: the designer's green and red borders on the
  plain canvas. The name is light (`--foreground`) on the tint, and a regular
  node's second line reads a value like `8.5m` / `2.1d`.
  Create and Archive show their name alone, with no `—`
  second line.
  Pin: tests/presenter-flow-stats.test.ts 'each node
       carries style="--heat-t:..." and no data-heat';
       tests/presenter-flow-stats.test.ts 'regular
       nodes show avg sojourn; special nodes show no
       second line'; tests/presenter-flow-stats.test.ts
       'the renderer emits no paint';
       tests/browser/flow-stats-paint.test.ts 'node text
       holds 4.5:1 across the ramp'; exploratory — the
       painted border and tint ramp (yellow/red hot,
       cool teal) and the plain Create and Archive
       borders
- [ ] **FS4** Hover a node → a read-only stat card pops near
  it with: % of flow time, avg/median/p90 durations, visits /
  distinct WOs / Here now, ~N/wk throughput, loop-back rate, clan
  size + active producers, top producer (name + % of clan avg
  + % of node's work, with "(not in current clan)" iff
  applicable). For a branch node, `next` shows the per-edge
  split. The card has NO inputs and NO Save button.
  Mouse-out → card hides. Review's card subtitle names
  the two reviewers. At 1280×800 each card lies whole
  inside the canvas and the window, its last line read
  even for a state low in the view.
  Pin: tests/presenter-flow-stats.test.ts 'rich card
       renders all stat blocks for a regular node';
       tests/presenter-flow-stats.test.ts 'top producer
       not in clan is flagged';
       tests/browser/flow-stats.test.ts 'a hovered stats
       node keeps its card open' (decides the card shows
       and stays open while the pointer rests on the
       node, and that the node, not the card, takes the
       hit); tests/browser/flow-stats.test.ts 'every
       state's hover card lies whole in the window'
       (decides each state's card on the flagship lies
       inside the canvas and the window at 1280×800);
       exploratory — the mouse-out hide, and the
       card's lack of inputs and a Save button
- [ ] **FS5** Click a node → the card pins (stays open on
  mouse-out). Click empty canvas → unpins. Click another
  node → re-pins to it.
  Pin: exploratory — the live click-to-pin,
       click-to-unpin, and re-pin interactions
- [ ] **FS6 — Hazard severity rendering on the stats
  canvas.** The stats renderer reads `n.memberHazard`
  emitted by `flow-stats-aggregate.ts`: `danger` for a
  zero-member node or a dead end (no outgoing edges,
  which takes precedence over a bare headcount),
  `warning` for exactly one member with an outgoing
  edge, and no badge for two or more members or for a
  Create/Archive node. On "Customer Onboarding" in the
  mock seed, Data Capture and Review each carry two
  members with an outgoing edge. Confirm: none of the
  four nodes (Create, Data Capture, Review, Archive)
  shows a hazard triangle. Zero-member danger, dead-end
  danger, and single-member warning are the CLI
  covenants in `tests/flow-stats-aggregate.test.ts` and
  `tests/flow-graph-hazard.test.ts`; this flow does not
  exhibit those shapes, and that is not a FAIL.
  Pin: tests/flow-stats-aggregate.test.ts 'memberHazard
       is danger on zero-member regular nodes (per
       shouldShowMemberHazard)';
       tests/flow-stats-aggregate.test.ts 'memberHazard
       is warning on single-member regular nodes with
       outgoing edges';
       tests/flow-stats-aggregate.test.ts 'memberHazard
       is null on multi-member regular nodes with
       outgoing edges';
       tests/flow-graph-hazard.test.ts 'one member with
       no outgoing edges (dead-end) renders danger
       (precedence over warning)';
       tests/flow-graph-hazard.test.ts 'a start node
       never renders hazard regardless of member count';
       tests/flow-graph-hazard.test.ts 'a complete node
       never renders hazard regardless of member count';
       tests/presenter-flow-stats.test.ts 'warning
       hazard glyph appears when memberHazard is
       warning';
       tests/presenter-flow-stats.test.ts 'danger
       hazard glyph appears when memberHazard is
       danger'; exploratory — the absence of any
       triangle glyph on the four painted nodes
- [ ] **FS7** On the flagship flow ("Customer Onboarding"),
  the bar in the header reads `Path 1 of M · X%` with
  prev/next controls, and hovering the bar shows `X% of N
  completed work orders` (plus `· K in flight` when any are
  in flight); the same text is read to assistive technology.
  Clicking next advances, and the hover text follows. The
  selected path's nodes and edges keep their normal paint,
  with no accent stroke; off-path elements dim to ~30%
  opacity and desaturate, so the lit path is the only colour
  on the canvas. The highlight does NOT pulse or animate
  (deliberately distinct from the editor's selection glow).
  At the last visible path, next is disabled (or, if there's
  a rest bucket, advances to "+ N rarer paths · Z%" which
  highlights nothing).
  Pin: tests/presenter-flow-stats.test.ts 'buildBar on the
       first path: label, hover text, prev disabled';
       tests/presenter-flow-stats.test.ts 'buildBar idx 1:
       prev not disabled';
       tests/presenter-flow-stats.test.ts 'buildBar on the
       rest: label, next disabled';
       tests/presenter-flow-stats.test.ts 'the rest label
       counts paths, not work orders';
       tests/presenter-flow-stats.test.ts 'the stepper
       group carries the accessible name';
       tests/presenter-flow-stats.test.ts 'highlight set
       marks on-path and dims off-path nodes/edges';
       tests/presenter-flow-stats.test.ts 'emits an svg
       with role=img and no editor affordances';
       tests/browser/flow-stats.test.ts 'the bar's hover
       text follows the selected path'; exploratory — the
       live click advancing the stepper, the lit path's
       normal paint, and the dimmed opacity's painted
       value
- [ ] **FS8** On the stats page the heat tints and the card
  remain legible. The face number text contrasts adequately
  at all heat levels.
  Pin: tests/browser/flow-stats-paint.test.ts 'node text
       holds 4.5:1 across the ramp' (the name and second
       line on a regular node's tint, at every eighth of
       the ramp); exploratory — the hover card's text
       contrast
- [ ] **FS9** Data-shape regression: heat fractions sum to
  ~100% across non-special nodes on the flagship flow. WIP
  counts in the card match the WOs currently sitting in each
  node (cross-check against `GET
  organizations/:id/work-orders/`, which serves every
  work order to every member; the Workbox lists only the
  work each member may claim). Direct navigation
  to `flows/stats.html` with no `flowId` redirects to
  `flows/index.html`.
  Pin: tests/flow-stats-aggregate.test.ts 'attributes
       sojourns and computes heatPct + heatT';
       exploratory — the cross-check of the card's
       WIP count against `GET
       organizations/:id/work-orders/`, and the redirect
       when `flowId` is absent

---

## G. Admin Pages

### Organization (`organization/index.html`)

- [ ] **G9** Navigate to `organization/index.html`. PASS:
  page wears the standard sidebar + top-bar layout. Shows
  the page header "Organization" with an Edit button, then
  an Overview strip holding the org identity (read-only
  Organization Name and Domain, joined by "·"; an
  organization with no domain shows its name alone)
  beside four stat cells (Active People, Projects, Ideas,
  Next Billing — no health badge). Next Billing shows the
  date, or "—" for an organization with none, as one made
  by sign-up has. At 1024px and wider the Objectives box then sits
  in a left column beside the Usage Overview card and the
  Sent invitations card, and the two columns end on the
  same line; narrower, the three stack in that order.
  Active objective rows carry Edit and Archive as icon
  buttons. There is no separate General
  Information card — the read-only Name/Domain live in the
  Overview card and Edit lives in the page header — and no
  longer a Security & Administration card; Members and
  Billing are reached from the sidebar. (Overview/usage
  values are placeholders — verify the page renders
  without error; numeric accuracy arrives when wired to
  live tables.)
  Pin: tests/browser/organization-layout.test.ts
       'the Organization columns end on the same line'
       (decides the two columns at 1280px);
       tests/browser/organization-layout.test.ts 'the
       Organization cards stack on a narrow screen';
       tests/presenter-organization-objectives.test.ts
       'edit and archive are icon buttons named for their
       row';
       tests/presenter-projects-organization.test.ts
       'OrganizationPresenter.buildPage renders the org
       name, domain, and an Edit action' (decides the
       Overview card's Name/Domain and the header Edit
       action);
       tests/presenter-projects-organization.test.ts
       'OrganizationPresenter.buildPage renders overview
       stats and usage bars with
       current/limit values' (decides the
       Active People stat cell and a "current / limit"
       Usage Overview bar; "Projects" and "Ideas" each
       render twice — a stat cell AND a usage-bar label —
       so this same assertion is satisfied by the usage
       bars alone and decides nothing about the
       Projects/Ideas stat CELLS specifically);
       tests/presenter-projects-organization.test.ts 'no
       domain shows the name alone';
       tests/presenter-projects-organization.test.ts 'no
       billing date shows the dash' (decides the Next
       Billing cell's date and its dash); exploratory —
       the sidebar + top-bar layout, the Objectives box
       placement, and the Projects/Ideas stat cells
       distinct from their usage-bar labels
- [ ] **G10** In the page header, click Edit.
  PASS: page header swaps Edit for Save/Cancel; the
  Overview card's identity region switches the read-only
  Name/Domain to two inputs prefilled with the current
  Organization Name and Domain.
  (There is no health score — the retired 92/"excellent"
  badge has been removed.)
  V8 (Sent invitations + Revoke) and V9 (admin-only)
  run in the invitation walk after V5, beside V7.
  Pin: tests/presenter-projects-organization.test.ts
       'OrganizationEditPresenter.buildPage renders
       editable name/domain inputs and Save/Cancel
       actions' (decides the edit form's Name/Domain
       inputs and Save/Cancel actions exist, and that no
       Edit action renders while editing; the test never
       asserts a `value=` attribute, so it decides
       nothing about the inputs being PREFILLED — see
       Unpinned but pinnable); exploratory — the live
       header Edit→Save/Cancel swap and the prefilled
       values themselves

### Members list (`members/index.html`)

> **Session role.** G11–G14 and V* Invite cases run as
> an **org admin** (Tony Stark after mock seed). The
> Members list names and addresses each seat from the
> `pii` the roster joins (`humanMemberName`,
> `humanMemberEmail`), with no PII request, and
> reads each seat's title and department from the
> `profile` the roster joins. A
> non-admin Ideas list must paint without
> `GET /identities` or `GET /identity-pii`
> (`getMemberMap` reads the accepted memberships, the
> removed view, the organization's `ai-agents/` and
> `services/`, and the system member; a missing
> name may read `MEMBER_WITHOUT_PII_NAME`). Invite
> stays admin-gated: `postInvitation`
> posts the organization nest, and a non-admin is 403.

- [ ] **G11** Navigate to `members/index.html` (reachable
  via the "Members" sidebar entry). PASS: page header reads
  "Members" with a static subtitle "Manage humans, AIs, and
  services in your organization" (no count display — header text is
  static, populated counts live in the sidebar header and
  the table grouping). A `+ Add member` button
  on the right opens the kind-picker dialog. Below the
  header sit a search input, four kind chips (All /
  Humans / AIs / Services, with All pressed by default),
  and a members state selector (Members / Former members,
  Members pressed). Both are segmented controls: one
  `aria-pressed` in each group. The list
  table groups members under YOU (the signed-in human),
  then HUMANS, then AIs, then SERVICES, beside the panel that
  holds the first row's member, each group
  showing avatar/name, title (humans) or the model name
  (AIs), and department (humans only); a service row
  shows its avatar and name. The YOU group is a separate header, not
  a row inside HUMANS.
  Pin: tests/presenter-members.test.ts 'ManagedMembersPresenter
       renders three sections with YOU above
       HUMANS above AIs' (decides the YOU/HUMANS/AIs
       group order); tests/presenter-members.test.ts
       'ManagedMembersPresenter renders a SERVICES section
       below AIs' (decides SERVICES follows AIs);
       tests/presenter-members.test.ts
       'YOU section contains only the current member'
       (decides the YOU block excludes other humans);
       tests/presenter-members.test.ts 'HUMANS section
       excludes the current member' (decides the HUMANS
       block itself excludes the signed-in human —
       together with the prior pin, the "third header,
       not a row inside HUMANS" claim);
       tests/adapters-members-union.test.ts
       'getMembers carries each human seat's profile as
       the roster read it' (decides the list row's
       title badge and department come from the
       profile the roster joined, and a seat with none
       reads `{ present: false }`); exploratory — the
       live page header
       text, the Add Member button, the search input,
       and the filter chips
- [ ] **G12** Click the sidebar member chip (lower-left:
  name/avatar in the sidebar footer). PASS: navigates to
  Identities with the signed-in identity open
  (`identities/index.html?id=<id>`). (The old
  header greeting that also linked to the profile has
  been removed — the sidebar member chip is now the only
  "click → profile" affordance. Source:
  `web-app/app/sidebar-member.ts`.)
  Pin: tests/browser/sign-in.test.ts 'sign-in lands on
       the dashboard as the seeded admin' (decides the
       chip renders the signed-in member's name —
       `#sidebar-member-name` reads "Tony Stark");
       tests/browser/two-jars.test.ts 'two contexts hold
       two identities on one origin' (decides the chip
       renders the correct name per signed-in identity
       across two contexts);
       tests/sidebar-member.test.ts 'the identity chip
       opens its identity on identities';
       tests/sidebar-member.test.ts 'the chip no longer
       opens member-detail'; exploratory — the live chip
       click
- [ ] **G13** Type in the search input. PASS: filters the
  list in real-time — the members QUERY matches each word
  as a substring or within its typo tolerance (one edit
  up to four letters, two beyond) — humans on their
  member PII's name and address (a plain member matches
  no pending-era address) and on title and department
  (every reader's join carries the profile); AI members
  on name, description, skill focus, and model id;
  services on name and description.
  A near word matches: "OpenAI" finds Grok 4.3 through
  "open-ended". Click the
  Humans filter chip. PASS: only the YOU and HUMANS
  groups are visible (the AIs and SERVICES groups are
  hidden — `#buildSelfSection` only hides itself under
  kind=ai and kind=service, not kind=human). Click AIs.
  PASS: only the AIs group is visible. Click Services.
  PASS: only the SERVICES group is visible. Click All.
  PASS: all four groups return.
  Pin: tests/presenter-members.test.ts 'a matched search
       filters and orders all three sections' (decides a
       search term narrows YOU/HUMANS/AIs alike);
       tests/presenter-members.test.ts 'kind=human filter
       hides AIs but keeps YOU';
       tests/presenter-members.test.ts 'kind=ai filter
       hides YOU and HUMANS'; tests/presenter-members.test.ts
       'kind=service filter shows only SERVICES' (together
       decide the Humans/AIs/Services/All chip behavior —
       the second test is also why the corrected Humans-chip PASS line above
       names YOU explicitly);
       tests/api-memberships-query.test.ts 'matches a
       human by a typo in the name';
       tests/api-memberships-query.test.ts 'matches an AI
       by description'; tests/api-memberships-query.test.ts
       'ranks exact above typo'; exploratory — the live
       keystroke-by-keystroke filtering and the
       name/email/title/department match fields (Layer-1
       pinnable via `HumanMember.matchesSearch`; see
       Unpinned but pinnable)
- [ ] **G43** Navigate to `identities/index.html` (or
  click "Identities" in the sidebar). PASS: the header
  reads "Identities" with no create button
  (G44); `#identity-list` renders one
  `.list-detail-row[data-identity-id]` per identity, beside
  the panel that holds the first — a person row
  shows an initials avatar + name + email sub-line + a
  "Person" badge; a service row shows a shield avatar
  plus "Service account" + "—", then a "Service"
  badge. For Stark organization admin Tony, the list is
  one row for each identity that holds an accepted
  Stark membership, read in one request of the accepted
  roster and shown in the seats' grant order; a person
  row's name and email are the seat's member PII. The
  person rows are Emily Rodriguez, Sarah Chen, Lisa
  Wang, Marcus Johnson, Tony Stark, and Jessica Park.
  Jordan Rivera is added if AA5's invitation was
  accepted, and any seat an earlier case removed drops
  out (B28 removes Marcus Johnson). Riley Okafor holds
  no membership and the Wayne-only members hold no Stark
  seat, so the roster lists neither, and no "Member
  without PII" row stands in for them. The service rows
  are the four seeded AIs (Claude Opus 4.8, Claude
  Sonnet 4.6, GPT-5.5, and Grok 4.3), plus a fifth for
  AA7a's "Ops Assistant" if that case held, each a
  `service` identity unnamed on this page. The system
  identity holds no seat and never lists. An empty
  roster renders "No identities yet."
  Source: `web-app/identities/index.ts`,
  `web-app/app/presenters/identity-list.ts`
  (`IdentityRosterPresenter`).
  Pin: tests/presenter-identity-list.test.ts 'person row
       shows name, email, and Person badge';
       tests/presenter-identity-list.test.ts 'unnamed
       service redacts to a label, not the id' (decides
       the "Service account" label —
       `UNNAMED_SERVICE_NAME` — for each AI's
       service row);
       tests/presenter-identity-list.test.ts 'renders an
       empty state when no identities';
       tests/api-identity-fence.test.ts 'GET identities/
       lists only the claim organization' (decides the
       API's identity list is the claim organization's
       accepted seats; the page reads the roster);
       tests/adapters-identity-roster.test.ts 'the roster
       names each person by their seat's member PII and
       sends no identity PII request' (decides the one
       request and the names);
       tests/adapters-identity-roster.test.ts
       'getIdentityRoster omits a membership-less person'
       (decides Riley's absence);
       tests/adapters-identity-roster.test.ts
       'getIdentityRoster omits a membership-less service'
       (decides an unseated service has no row);
       exploratory — the live named-row census and the
       shield-avatar/service-badge styling
- [ ] **G14** Return to `members/index.html` (G43 left
  the explorer on Identities). Click `+ Add member`. PASS:
  dialog opens with the Kind toggle, AI and Service,
  defaulting to AI: the AI form visible, with a Model
  pulldown and a Skill Focus textarea, and the Service
  form hidden; no Human choice, no Auth Token field, and
  no security warning. Switch the toggle to Service.
  PASS: the AI form hides and the Service form appears.
  The members statement creates an AI or a service
  member; a person joins only by "Invite member" (V1,
  AA5), for any address, a new one included.
  Pin: tests/api-organization-memberships.test.ts 'a
       human member statement is 400 and stores nothing';
       tests/api-organization-memberships.test.ts 'an
       organization admin lands an address on a new
       identity only by invitation';
       tests/browser/member-create.test.ts 'adding a
       service member toasts success and lists it'
       (decides the switch to Service shows its form);
       exploratory — the live Kind-toggle default and
       the AI form's hide
- [ ] **G14a** With Kind=AI selected, leave every field
  empty and click Create. PASS: a toast "Name is
  required" fires and no POST happens. Fill Name, leave
  the Model pulldown on its placeholder, and click
  Create. PASS: a toast "Model is required" fires and no
  POST happens.
  Pick a Model (Driving notes: native `<select>`),
  fill the other AI fields, click Create.
  PASS: toast confirms and the AI is created by the
  memberships statement (one POST
  `organizations/:id/memberships/` with `kind: 'ai'`); it
  appears in the AIs group, a seated member of the
  organization.
  Pin: tests/adapters-ai-members.test.ts
       'postAIMemberCreation posts the memberships
       statement' (decides the one POST this Create
       triggers); exploratory — the live "Name is
       required" and "Model is required" toasts and the
       no-POST gate until a name and a model are given
- [ ] **G14b** With Kind=Service selected, leave Name
  and Description empty and click Create. PASS: a toast
  "Name and description are required" fires and no POST
  happens. Fill both ("CI bot" and a description) and
  click Create. PASS: toast "Service member added", and
  the row appears under SERVICES. Click the row. PASS: the
  panel shows its name and description and
  links its identity, whose registration card is G47.
  Click Edit, change the description, and Save. PASS:
  toast "Service member saved" and the new description
  shows. Click Remove and confirm. PASS: the membership
  ends and the row leaves SERVICES.
  Pin: tests/browser/member-create.test.ts 'adding a
       service member toasts success and lists it'
       (decides the Create and the SERVICES row);
       tests/adapters-service-members.test.ts 'a service
       member save latches its read and answers the new
       head' (decides the Edit save);
       tests/browser/member-save-conflict.test.ts 'a
       service save from a superseded read is refused and
       stores nothing' (decides the Edit save latches its
       read);
       tests/browser/member-save-conflict.test.ts 'Cancel
       after a refused save shows what is stored, and the
       next save lands, for a service' (decides Cancel
       after a refused Edit save reads the service again,
       and the next save lands);
       tests/browser/member-create.test.ts 'removing a
       service member drops it from the roster' (decides
       Remove); tests/presenter-service-member-detail.test.ts
       'service member detail shows its name, description,
       identity link, Edit, and Remove' (decides the
       detail page); exploratory — the live empty-form
       toast

### Membership invitations (V) — Members "Invite member"

> "Add Member" creates an AI or a service member at the
> active organization (AA4/G14). Invite grants a
> pending membership to any address: one no identity
> holds makes a new person, mailed a link that asks
> their name and sets a password (AA5); a person who
> already signs in with a password is mailed a notice
> with the sign-in link instead, and one who does not
> a link that sets one. The invitee reads it on
> `invitations/` (reached via the top-bar bell) and
> Accepts (the membership becomes `accepted`; it does
> not write a seat) or Declines; an organization admin
> can Resend or Revoke an outstanding one from the
> Organization page. Every mail lands in the outbox
> directory the origin prints as `Outbox:` (B30's
> note), so every send on the walk is `sent`; the
> mail provider's refusals reach the pages only
> through their pins.
> Sources:
> `web-app/members/index.ts` (`handleInviteSubmit`),
> `web-app/organization/index.ts` (`resendInvitation`),
> `web-app/app/presenters/invitation-list.ts`
> (`buildInviteReport`, `SentInvitationsPresenter`),
> `client/invitations.ts` (`postInvitation`,
> `postInvitationDelivery`,
> `postInvitationAcceptance`, `postInvitationDecline`,
> `postInvitationRevocation`),
> `api/invitations-domain.ts`
> (`postOrganizationInvitation`,
> `postInvitationDelivery`,
> `putInvitationOnIdentityNest`,
> `putInvitationOnOrganizationNest`),
> `web-app/invitations/`,
> `web-app/app/invitations-indicator.ts`.

- [ ] **V1 — Invite by email grants a pending
  invitation** On `members/index.html` as Tony Stark
  (Stark's admin), click `+ Invite member` (`#invite-
  member-btn`, mail icon). PASS: the `invite-member`
  dialog opens with a single Email input (`#invite-
  email`), helper text "Invite a person to this
  organization by email. They decide whether to accept
  or decline.", a "Close" button and a "Send
  invitation" submit (`#invite-member-submit`), and an
  empty report (`#invite-member-report`). Enter the
  email of an EXISTING identity who is NOT yet a member
  of the inviting organization and signs in with a
  password: `seed-data+david.martinez@fusionangle.com` (Wayne-only).
  This grant is invitation A. Click "Send invitation".
  PASS: the report reads "The invitation is sent.", no
  toast fires, the dialog stays open, and the Email
  field is cleared and holds the focus. One new outbox
  file's `To` is that address, and its text holds no
  `set-password` link but the sign-in link,
  `<origin>/auth/`. Inviting is idempotent — sending
  the same email again while still pending reports the
  same sentence, lands no second invitation, and mails
  nothing (no new outbox file). Close the dialog.
  Source: `handleInviteSubmit`, `postInvitation`,
  `postOrganizationInvitation`. The POST body is
  { email, at, expiresAt }.
  Pin: tests/adapters-invitations.test.ts 'grant by email
       appends a pending invitation';
       tests/adapters-invitations.test.ts 'grant stamps the
       org from the verified token' (decides the invitation
       lands in Stark, the org Tony's token is scoped to);
       tests/adapters-invitations.test.ts 'granting the
       same email twice is idempotent';
       tests/api-invitation-address.test.ts 'an existing
       identity with a password gets a notice and no
       ticket'; tests/api-invitation-address.test.ts 'a
       resent POST lands nothing, sends nothing, and spends
       no cap'; tests/browser/invite-address.test.ts 'the
       dialog reports a new address and a person with a
       password alike' (decides the report, its
       `role="status"`, and that the two read the same);
       exploratory — the live outbox file and the
       field-clear and focus
- [ ] **V2 — Invite refuses empty / malformed /
  already-member** Open the Invite dialog. Submit with
  the Email blank → an "Email is required" toast and no
  POST. Submit the email of someone ALREADY a member of
  Stark (e.g. `seed-data+sarah.chen@fusionangle.com`) → an inline
  email-field error "Already a member of this
  organization." (the 409 whose error is
  `ALREADY_MEMBER_REFUSAL` maps to an 'already-member'
  outcome) and no report. Submit `not-an-address` (the
  field's own `type="email"` does not stop a submit
  through the button) → a "Failed to invite: email is
  not a mailbox address (…)" toast (400), the request's
  URL in the parentheses. Three answers are scored from
  their pins, since the walk provokes none: the
  invitation counter, past five invitations of one
  address from Stark within the hour (a pending one sent
  again counts none), is 429, a warning toast "The
  invitation limit is reached for now. Try again
  later." and no error toast; any other 409
  (`the invitation contended; retry`) is a warning toast
  "The invitation was not sent: it changed while it was
  being made. Send it again.", the address kept in the
  field; and a 500 is an error toast "The invitation
  could not be confirmed: <message>. Check the
  Organization page.", since the invitation may stand.
  In each, the dialog stays usable and, but for the 500,
  no pending invitation or outbox file is created. An address no
  identity holds is not refused: it is invited, as AA5
  showed. Leftover: does not consume invitation A (V1).
  Source: `setInviteEmailError` in
  `web-app/members/index.ts`;
  `postOrganizationInvitation`. The POST body is
  { email, at, expiresAt }.
  Pin: tests/adapters-invitations.test.ts 'grant for an
       existing member returns already-member';
       tests/adapters-invitations.test.ts 'grant by an
       address no identity holds is sent, to an identity
       it makes'; tests/address-shape.test.ts 'an
       invitation to an address that is no mailbox is 400
       and stores nothing';
       tests/api-invitation-address.test.ts 'the
       invitation counter answers 429 per organization
       and address, on both paths alike, and a forgot
       flood does not move it';
       tests/adapters-invitations.test.ts 'a contended
       invitation is an outcome of its own, never
       already-member'; tests/adapters-invitations.test.ts
       'an invitation past its counter is an outcome of
       its own'; tests/browser/invite-address.test.ts 'a
       contended invitation says so and keeps the address
       to send again'; tests/browser/invite-address.test.ts
       'an invitation past its counter says the limit, as
       Resend does, and is no fault';
       tests/browser/invite-address.test.ts 'an invitation
       answered 500 says it could not be confirmed and
       where to look'; exploratory — the live
       toast/inline-error text mapping
       (`setInviteEmailError` carries no CLI or browser
       test) and the dialog staying open in each case
- [ ] **V6 — Org fence: a pending invite is invisible
  until accepted** While the V1 invitation is still
  PENDING (before V4), confirm the org fence holds: the
  invitee is NOT in the inviting org's Members roster
  (the roster is the accepted view, and this
  membership is still `pending`), and the inviting
  organization is NOT reachable by the invitee — it
  does not appear in their header organization
  `<select>` and boot will not scope a token to it (a
  pending membership grants no role). Do not Accept —
  V4 owns the accepted half. PASS: pending means not
  in the roster, and not reachable. Source:
  `putInvitationOnIdentityNest`.
  Pin: tests/api-invitations-fence.test.ts 'a pending
       invite writes no membership';
       tests/api-invitations-fence.test.ts 'a pending
       invitee is absent from the roster'; exploratory —
       the live header org `<select>` reachability check
- [ ] **V3 — Top-bar pending-invitations bell →
  invitations page** As the V1 invitee (David Martinez,
  signed in with ≥1 pending invitation), confirm the top
  bar shows a bell (`#invitations-bell`) with a count
  badge (`#invitations-badge`) equal to the number of
  pending invitations. PASS: the bell is VISIBLE only
  when pending ≥ 1 — an identity with zero pending
  invitations shows NO bell (the host carries `hidden`;
  it is never an empty bell). Click the bell. PASS:
  navigates to `invitations/index.html`. The read is
  identity-scoped (the invitation facade fences by the
  verified caller), so the bell works even for a member
  with no admin role. Source:
  `web-app/app/invitations-indicator.ts`
  (`mutateInvitationsBell`), `component-top-bar.html`.
  The wire path is `identities/:id/invitations/` (never
  a root `/api/invitations`).
  Pin: tests/adapters-invitations.test.ts 'the invitee
       reads their own pending invitation' (decides the
       identity-scoped read the bell's count derives
       from); tests/api-invitations-fence.test.ts 'a
       role-less invitee may read their invitations'
       (decides the read succeeds with no admin role);
       exploratory — the live bell/badge visibility and
       count rendering, and the click navigation
       (`web-app/app/invitations-indicator.ts` carries
       no CLI or browser test)
- [ ] **V4 — Accept writes the membership accepted;
  invitee becomes multi-organization** On
  `invitations/index.html` (page header
  "Invitations", subtitle "Organizations inviting you to
  join"), confirm `#invitations-list` shows one card per
  PENDING invitation — the organization's name
  ("Stark Industries"), "Invited by Tony Stark" (the V1
  inviter), a date sub-line, a state badge, and Accept
  / Decline buttons. Click Accept
  on the V1 invitation. PASS: a form opens in the card with
  Name, Email, Phone, and Bio filled from David Martinez's
  details, and a line naming who reads them. Click Accept
  invitation. PASS: an "Invitation accepted"
  toast fires and the row leaves the pending list. The
  membership is now `accepted` in the invitation's
  organization (Stark). It does not write a seat.
  David Martinez becomes multi-organization: reload
  any sidebar-layout page and the header's stat strip
  now leads with the organization `<select>` (G36),
  listing both
  Wayne and Stark. A second accept latched on the
  accepted head is 409 and stores nothing. Source:
  `postInvitationAcceptance`,
  `putInvitationOnIdentityNest`.
  Pin: tests/presenter-invitation-list.test.ts 'a pending
       invitation shows the absence marker and Accept /
       Decline' (decides the card with no names, the
       Pending badge, and Accept / Decline);
       tests/presenter-invitation-list.test.ts 'a pending
       invitation names its organization and inviter'
       (decides the organization's name as the title and
       the "Invited by" prefix on the date line);
       tests/mock-data-unaffiliated-identity.test.ts
       'the membership wire carries neither name'
       (decides the list read carries no name);
       tests/adapters-invitations.test.ts
       'accept writes a membership in the invitation org'
       (decides the accepted membership lands in the
       invitation's organization);
       tests/api-invitation-nests.test.ts 'a second
       accept latched on the accepted head is 409 and
       stores nothing';
       tests/adapters-organization-session-exchange.test.ts
       'shouldShowOrganizationSwitcher only at two or
       more orgs' (decides the sidebar `<select>`
       at a second organization); exploratory —
       the live "Invitation accepted" toast, the row
       leaving the pending list, and the reload showing
       the `<select>`; tests/browser/invitation-accept-form.test.ts
       'the accept form fills from identity PII, sends what is typed,
       refuses an empty name in the page, and keeps what is typed
       across a repaint'; tests/api-invitation-accept-pii.test.ts
       'an accept lands the seat and the member PII in one
       statement'
- [ ] **V5 — Decline records declined and accepts no
  membership**
  Grant invitation B first (V4 consumed A). On
  `members/index.html` as Tony Stark, Invite member with
  a fresh EXISTING identity who is not a member of
  Stark: `seed-data+alex.kim@fusionangle.com` (Wayne-only). PASS:
  the report reads "The invitation is sent.". Sign in
  as Alex Kim. On
  `invitations/` click Decline. PASS: an "Invitation
  declined" toast fires, the row leaves the pending
  list, and no membership is accepted (Stark does
  NOT appear in the sidebar switcher and stays
  unreachable). With no pending invitations remaining,
  the list shows the empty state "No invitations." and
  the top-bar bell disappears (V3). A second decline
  latched on the declined head is 409 and stores
  nothing. Source: `postInvitationDecline`,
  `putInvitationOnIdentityNest`.
  Pin: tests/adapters-invitations.test.ts 'decline records
       declined and writes no membership';
       tests/api-invitations-fence.test.ts 'decline: a
       replay latched on the declined head is 409 (two
       events total)';
       tests/presenter-invitation-list.test.ts 'an
       empty invitee list shows the empty state' (decides
       the "No invitations." copy); exploratory — the live
       report, the "Invitation declined" toast, and
       the sidebar switcher staying absent for the
       declined organization
- [ ] **V8 — Organization "Sent invitations" section +
  Revoke (admin)** Grant invitation C (V4 consumed A; V5
  declined B). On
  `members/index.html` as Tony Stark, Invite member:
  `seed-data+mike.thompson@fusionangle.com` (Wayne-only). PASS:
  the report reads "The invitation is sent.". Then on
  `organization/index.html` confirm a "Sent
  invitations" section (`#sent-invitations-box`, h3
  "Sent invitations" in a `.card.card-hover.p-6`)
  appears below the cards. State-badge chips
  (`data-invitation-state`, `data-dimmed`) offer
  Pending, Declined, and Revoked, one `aria-pressed`.
  Pending is pressed on load. The list (`#sent-
  invitations-list`) shows one row per invitation in
  that state — the invitee's address, `pii.email`, and
  no name (the view's `pii` holds an empty name), an
  "Invited {calendar
  date}" sub-line that adds " · expires in N days" on a
  pending row, on a pending row a delivery line (V12),
  a state badge, and, on a pending row, Resend and
  Revoke buttons. A declined or revoked row shows the
  address, the date, and the badge alone. Expired
  pending invitations do not show.
  TWO rows are pending here: invitation C and the SEEDED
  pending invitation to `seed-data+riley.okafor@fusionangle.com`
  (present from boot — B25–B29's fixture; do NOT revoke
  it).
  PASS: the section is VISIBLE only when
  the admin read succeeds (it boots hidden and reveals on
  success). Click Revoke on C. PASS: an "Invitation
  revoked" toast fires and the row leaves the pending
  list (a 'revoked' event supersedes the pending; the
  invitation row persists as audit, and the invitee's
  pending list — V3/V4 — no longer shows it).
  Riley's seeded row remains pending after C is revoked,
  so the live empty state is not reachable on this walk;
  tests/presenter-invitation-list.test.ts 'an empty sent
  list shows the empty state' alone decides the "No
  pending invitations." copy.
  A second revoke latched on the revoked head is
  409 and stores nothing.
  Source: `web-app/organization/index.ts`
  (`renderSentInvitations` / `onSentInvitationClick`),
  `SentInvitationsPresenter`,
  `putInvitationOnOrganizationNest`.
  Pin: tests/adapters-invitations.test.ts 'sent invitations
       list the active org pending only';
       tests/adapters-invitations.test.ts 'revoke records
       revoked (admin only)';
       tests/api-invitation-document.test.ts 'a resent
       revoke latched on the revoked head is 409 and
       stores nothing';
       tests/presenter-invitation-list.test.ts 'a
       sent invitation shows the absence marker and
       Revoke';
       tests/presenter-invitation-list.test.ts 'a
       sent invitation shows the invitee address'
       (decides the address as the row's title, once,
       Invited, and expires in N days);
       tests/presenter-invitation-list.test.ts 'a
       declined sent invitation shows its badge and no
       Revoke'; tests/presenter-invitation-list.test.ts
       'a revoked sent invitation shows its badge and no
       Revoke' (each decides no Resend and no delivery
       line);
       tests/invitation-surfaces.test.ts 'every surface an
       organization admin reads says the same of a new
       address as of a person with a password' (decides
       the views join the pending-era document, whose
       name is empty);
       tests/presenter-invitation-list.test.ts 'an
       expired sent pending invitation does not
       show';
       tests/adapters-invitations.test.ts
       'getSentInvitations omits an expired pending
       invitation';
       tests/presenter-invitation-list.test.ts 'an empty
       sent list shows the empty state' (decides the "No
       pending invitations." copy); exploratory — the
       live report, the "Invitation revoked" toast, the
       section's hidden-until-success reveal, and a
       pending row's own Pending badge (see Unpinned but
       pinnable)
- [ ] **V7 — Authz: non-admin grant/revoke rejected;
  invitee may still read & accept** Sign in as a
  non-admin Stark member (e.g. Sarah Chen,
  `seed-data+sarah.chen@fusionangle.com`, stdout password). Open the
  Invite dialog (`#invite-member-btn`) and submit a
  grant. Read the 403 from the **network log** on this
  load — never `js()` `fetch` (the bearer is
  memory-only). PASS: the grant POST is rejected with
  "forbidden: POST /organizations/<orgId>/invitations/
  requires a role this principal lacks" (403). The
  Organization page's Sent-invitations admin read fails
  and the section stays hidden (V9), so no Revoke is
  offered. YET the SAME identity, when it is the INVITEE
  elsewhere, CAN read its own invitations (the bell +
  `invitations/` work — the read is identity-scoped, not
  admin-gated) and CAN Accept/Decline its own invitation,
  as V4/V5 already showed for David Martinez and Alex
  Kim, neither an admin anywhere. PASS: grant/revoke
  require admin; read/accept/decline require only being
  the invitee. Source: the absent `MEMBER_VERBS` row for
  the org invitation nest (`api/authorization.ts`) and
  `authorizeRequest` (`api/request-auth.ts`), which 403s
  before any handler; the invitee read/accept/decline
  paths ride the identity nest.
  Pin: tests/api-invitations-fence.test.ts 'a non-admin is
       forbidden from granting' (decides the exact 403
       body: "forbidden: POST /organizations/…
       /invitations/ requires a role this principal
       lacks"); tests/api-invitations-fence.test.ts 'a
       non-admin is forbidden from revoking' (decides the
       same shape for PUT revoke);
       tests/api-invitations-fence.test.ts 'a role-less
       invitee may read their invitations';
       tests/adapters-invitations.test.ts 'accept writes a
       membership in the invitation org' (decides a
       non-admin invitee can accept);
       tests/adapters-invitations.test.ts 'decline records
       declined and writes no membership' (decides a
       role-less invitee can decline); exploratory — the
       live grant-dialog submission as a non-admin and the
       Organization page's hidden Sent-invitations section
- [ ] **V9 — Sent-invitations section is admin-only**
  Sign in as a non-admin Stark member (e.g. Sarah Chen) and open
  `organization/index.html`. PASS: `GET /organizations/:id` is on
  the member tier (`api/authorization.ts`), so `getOrganization`
  succeeds. The sent box starts `hidden`
  (`web-app/organization/index.html`). The default sent state is
  `pending`. A member's read of the organization's
  invitations is 403 at the route policy, whatever the
  `state` — `api/authorization.ts` grants a member no
  `/organizations/:id/invitations` row — with the body
  `forbidden: GET /organizations/:id/invitations/
  requires a role this principal lacks` (the real
  organization id in place of `:id`). The rejection is
  logged and `paintSentInvitations` does not run, so the
  box stays hidden and no Revoke is offered.
  "Admin access required" paints only
  when the organization pair itself rejects 403
  (`web-app/organization/index.ts`), which this member's
  organization GET does not. (Pairs with V7's grant/revoke 403s.)
  Pin: tests/api-memberships.test.ts 'a member reads
       accepted and removed, and a pending item is 404'
       (decides a member's read of the sent list answers
       403 with that route-policy body under every
       `state`, the member's `accepted` and `removed`
       membership reads answer 200, and a member's GET of
       a pending invitation item or its versions is 404);
       exploratory — the section staying hidden
- [ ] **V10 — Accept an invitation revoked in another
  tab** Do not touch Riley Okafor's seeded row: V12
  reads it "Not delivered" and V13 resends it. Wait a
  minute after the last sign-in; this case sends four
  counted requests, two sign-ins. Sign in as the admin
  (`seed-data+tony.stark@fusionangle.com`, the password B36 set) and, on
  `members/index.html`, invite
  `seed-data+james.miller@fusionangle.com` (James Miller, Wayne-only, whom
  no other case invites or signs in as). Open the
  Organization page's Sent invitations in that tab; as
  James Miller (stdout password), in a second cookie
  jar, open `invitations/index.html`. Revoke James
  Miller's pending invitation in the first tab, then
  click Accept on it in the second without reloading, then
  Accept invitation in the form that opens. PASS: the
  accept refuses (PUT 412); the page re-reads the
  invitation and repaints its row in place with the
  Revoked badge and no Accept or Decline, and a
  warning toast reads "This invitation changed — your
  answer did not land". The open form closes and what
  was typed in it is gone. The list asks for pending
  invitations only, so a reload drops the row.
  Pin: tests/api-invitation-document.test.ts 'a stale
       invitation tag is 412' (decides that an accept
       latched on the head before a revoke answers 412
       and stores nothing);
       tests/adapters-invitations.test.ts 'a stale
       accept refuses with the invitation as it stands'
       (decides the refusal carries the re-read revoked
       invitation at its fresh tag);
       tests/browser/invitations.test.ts 'an accept
       over a revoke paints the row revoked (V10)'
       (decides the repaint and the toast);
       exploratory — the two-jar drive itself
- [ ] **V11 — The invite dialog reports the delivery**
  The report (`#invite-member-report`, `role="status"`)
  says what the sent list reads for the invitation the
  POST answered, the same words for a new address and
  for a person with a password. On the walk every send
  is "The invitation is sent." (V1, V5, V8, V10, AA5), with no
  link after it. The other answers are scored from their
  pins: "The invitation is refused by the mail
  provider.", "The invitation could not reach the mail
  provider.", and "The invitation is not delivered
  yet.", each followed by "Resend it from the
  Organization page.", whose link opens
  `organization/index.html`; "The invitation is no
  longer pending." when the answered row is no longer
  among the pending ones; and, when the read after the
  POST fails, a "Failed to read the delivery: <message>"
  toast and no report. No "Invitation sent" toast fires
  in any of them. PASS: each live invite on the walk
  showed the sent sentence alone and no toast.
  Pin: tests/presenter-invitation-list.test.ts 'the
       invite report says the delivery and, unless sent,
       where to resend' (decides every sentence, the
       link, and that the report names no address and no
       moment); tests/browser/invite-address.test.ts 'the
       dialog reports a new address and a person with a
       password alike'; tests/browser/invite-address.test.ts
       'a refused mail is reported refused by the dialog
       and by Resend' (decides the report is read from the
       list, under a sender that refuses every message);
       exploratory — the "Failed to read the delivery"
       toast, which no test provokes
- [ ] **V12 — A pending sent row shows its latest
  delivery** On `organization/index.html` as Tony
  Stark, with Pending pressed, each pending row's
  delivery line (`[data-delivery]`) sits under its
  "Invited … · expires in N days" sub-line. PASS: the
  SEEDED invitation to `seed-data+riley.okafor@fusionangle.com` reads
  "Not delivered" (the seed lands no delivery event, so
  none was ever sent), and an invitation sent on this
  walk reads "Sent · {local date and time}". The
  provider's two refusals read "Refused by the mail
  provider · {local date and time}" and "Could not
  reach the mail provider · {local date and time}", and
  are scored from their pin: the outbox never refuses.
  The line names the latest delivery event; no row
  shows a name.
  Pin: tests/presenter-invitation-list.test.ts 'a
       pending sent invitation shows its latest delivery
       and Resend beside Revoke' (decides the four lines);
       tests/invitation-surfaces.test.ts 'latest_delivery
       is the latest event by (response_at, id) and holds
       its at and outcome alone';
       tests/browser/invite-address.test.ts 'a Resend on an
       invitation revoked under the page says so and
       refreshes the list' (decides Riley's seeded row
       reads "Not delivered"); exploratory — the live
       local date and time
- [ ] **V13 — Resend mails a pending invitation again**
  As Tony Stark on `organization/index.html`, click
  Resend on Riley Okafor's pending row (do NOT revoke
  it; B25–B29's fixture stays pending). PASS: the button
  is disabled while the request is in flight; then a
  toast reads "The invitation is sent.", the list
  repaints, the focus returns to that row's Resend, the
  row's delivery line now reads "Sent · {local date and
  time}", and one new outbox file's `To` is Riley's
  address, a notice holding the sign-in link (Riley
  signs in with a password). The row stays pending.
  Click Resend on that row twice more. PASS: the same
  toast each time. Click it a fourth time within the
  hour. PASS: a warning toast reads "The resend limit
  is reached for now. Try again later.", no outbox file
  lands, and the button is enabled again and holds the
  focus (three Resends an hour per invitation). Then invite a new address
  from Members, `resend.walk@example.com` (invitation
  D), and open `organization/index.html`. The rest
  needs a second cookie jar, since a tab of the same
  browser repaints on the first one's writes: in a
  second browser, or a private window, sign in as Tony
  Stark (two requests the edge counts; wait a minute if
  the last sign-in was under one ago). There, Revoke D;
  then, on Members, invite `resend.walk@example.com`
  again (a revoked invitation lands pending anew). In
  the first browser, without reloading, click Resend on
  D's row. PASS: a warning toast reads "This invitation
  changed. The list is refreshed." (412), the list
  repaints, and the Resend lands no outbox file. In the
  second browser Revoke D again; in the first, click
  Resend on D's repainted row. PASS: a warning toast
  reads "This invitation can no longer be resent. The
  list is refreshed." (409), D's row leaves the pending
  list, the focus rests on the list
  (`#sent-invitations-list`), and the Resend lands no
  outbox file. Any other fault toasts
  "Failed to resend: <message>" and gives the focus
  back to the enabled button; where the list cannot be
  read after a Resend that landed, or another state was
  pressed while it was in flight, the toast still says
  the delivery, from the Resend's own answer; the walk
  provokes none of these. Source: `resendInvitation`,
  `sayResent`, and `refuseResend`
  (`web-app/organization/index.ts`),
  `postInvitationDelivery` (`client/invitations.ts`,
  `api/invitations-domain.ts`).
  Pin: tests/browser/invite-address.test.ts 'an address
       invited on the Members page sets a password, is
       resent, accepts, and is a member' (decides the
       disabled button in flight, the limit's toast and
       the button enabled after it, the sent toast, the
       focus on the row's Resend, and the notice mailed
       to a person with a password);
       tests/browser/invite-address.test.ts 'a Resend on an
       invitation revoked under the page says so and
       refreshes the list' (decides the 409's toast, the
       row gone, the focus on the list, and no mail);
       tests/api-invitation-resend.test.ts 'the Resend
       counter answers 429 per invitation, on both paths
       alike, and a 412 spends none of it';
       tests/api-invitation-resend.test.ts 'a stale
       If-Match is 412 and sends nothing';
       tests/api-invitation-resend.test.ts 'a revoked
       invitation is 409'; tests/api-invitation-resend.test.ts
       'Resend to an identity with a password sends a
       notice and mints none';
       tests/api-invitation-resend.test.ts 'Resend answers
       and rings alike whatever the invitee\'s identity PII
       holds'; tests/api-invitation-resend.test.ts 'an
       accept between Resend\'s two reads is the seat\'s 409
       and sends nothing';
       tests/browser/invite-address.test.ts 'Resend says
       its outcome and gives its button back on every
       path' (decides the fault's toast and focus, and the
       outcome said from the answer when the list cannot
       say it); tests/browser/invite-address.test.ts 'a
       refused mail is reported refused by the dialog and
       by Resend'; exploratory — the 412's
       toast, which no test provokes on the page, and the
       two-jar drive
- [ ] **V14 — The accept form asks for details** As the
  seeded invitee Riley Okafor (sign in with the password
  the server prints with the seeded sign-ins), open
  Invitations and click Accept. PASS: the form holds Riley's name and
  address. Clear Name and click Accept invitation.
  PASS: the name's refusal shows under it and nothing
  is sent. Type a name and a phone, click Cancel. PASS:
  the card shows Accept and Decline again.
  Pin: tests/browser/invitation-accept-form.test.ts 'the
       accept form fills from identity PII, sends what is
       typed, refuses an empty name in the page, and keeps
       what is typed across a repaint'; exploratory — the
       live form's focus and the line's words

### Member panel — Human (`members/index.html?id=<hw_*>`)

- [ ] **G19** Be signed in as Tony Stark
  (`seed-data+tony.stark@fusionangle.com`); sign in again if the session is
  another's. V13 ends in his session, but V7 and V9 ran
  a non-admin one, and `MEMBER_VERBS` grants a member no
  route the cases that run as him, G19 through G23a and
  G24 through G26, need (no row for `/identities`,
  `/identities/:id`,
  `PUT organizations/:id/invitations/:membership-id/profile`,
  `/identities/:id/tokens` GET, `/identities/:id/
  providers`, `/identities/:id/registration`, or `PUT
  organizations/:id/ai-agents/:id`); a 403 here is a
  real fault the page
  re-throws rather than the AI-fallback path. From
  `members/index.html`, click any human
  member's row. PASS: the panel holds that member and the
  address names them. Read
  mode shows avatar (initials), name,
  title • department subtitle, Personal Information card
  (Name, Email, Phone, Title, Department,
  Bio, read from the seat's member PII on
  `organizations/:id/invitations/:membership-id/pii`
  beside its profile; `—` where a field is empty), and
  Strengths card.
  Pin: tests/presenter-member-detail.test.ts
       'HumanMemberDetailPresenter renders the name,
       title, department, and personal-info card'
       (decides the read-mode card renders name,
       department, email, and a strength; blanking the
       fixture's `title` leaves this same test green
       because `/Engineer/` is also satisfied by the
       department "Engineering", so title itself is not
       decided here); exploratory — the live avatar and
       the title field
- [ ] **G20** Click Edit. PASS: header swaps Edit for
  Cancel/Save; Personal Information card switches to
  inputs (Name text, Email email, Phone text, Title text,
  Department select, Bio textarea); Email holds the
  seat's address, empty where the seat holds none;
  Strengths card switches to a tag picker. The Department
  select opens with "(none)", where the member holds no
  department (Jordan Rivera from AA5), and a save
  keeps none; choosing "(none)" for a member who holds
  one clears it, and read mode shows `—`.
  Pin: tests/browser/membership-profile.test.ts 'a
       seat with no department shows none and keeps
       none' and 'choosing no department clears the one
       held' (decide the blank option shows absence, a
       save that touches the select writes none, and
       choosing it stores none);
       tests/presenter-member-detail.test.ts
       'HumanMemberDetailEditPresenter renders no State
       select' (decides the edit-mode Save action
       renders and no State field/select or "Active"
       option appears);
       tests/browser/member-address.test.ts 'an
       organization admin edits a co-member's address, and
       the save lands in member PII' and 'a member whose
       member PII holds no address saves one' (decide
       that Email is an input holding the seat's address,
       empty where there is none, and that a save sends
       it);
       tests/browser/member-strengths.test.ts 'chip
       toggles persist on save and reload (AA9)'
       (decides Edit swaps the Strengths card for the
       `[data-strength]` tag picker and Save returns it
       to read mode); exploratory — the live header
       Edit→Cancel/Save swap and the six Personal
       Information input types
- [ ] **G21** On any **seeded** human member's row (not
  Jordan Rivera — AA5's invitation writes no profile,
  so that row starts with no strengths to toggle off),
  edit Phone
  and Bio, toggle one strength on and one off, click
  Save. PASS: toast "Member saved"
  appears. PASS: the page returns to read mode showing
  the edits. Reload; all edits persist. The save is a
  `PUT organizations/:id/invitations/:membership-id/
  profile`, latched on the `If-Match` of the read it was
  formed from; the Phone and Bio land in a `PUT
  organizations/:id/invitations/:membership-id/pii`, the
  seat's member PII.
  Pin: tests/api-membership-profile.test.ts 'a PUT with
       If-Match replaces the profile' (decides a save
       latched on the held head replaces the profile's
       whole body, strengths included);
       tests/browser/member-strengths.test.ts 'chip
       toggles persist on save and reload (AA9)'
       (decides toggling one strength off and another on
       in one save persists across a reload);
       exploratory — the live toast, read-mode return,
       the Phone/Bio edit (a separate member PII PUT
       these tests never call), and reload persistence
- [ ] **G21a** At Stark, as Tony Stark (the seeded
  organization admin, who holds a seat at Stark and a
  second at Wayne): open his own member panel, click
  Edit, change Title, click Save. PASS: toast "Member
  saved"; read mode shows the new title. Switch to the
  second organization (Wayne) and open the same
  member's panel. PASS: Wayne's title is unchanged ("Contractor"),
  and Stark's reads the edited title: the title belongs
  to each seat's profile, and an edit at one
  organization never reaches the other.
  Pin: tests/browser/membership-profile.test.ts 'an
       edit at one organization leaves the other's
       profile' (decides a Title edit at Stark changes
       Stark's profile and leaves Wayne's);
       tests/api-membership-profile.test.ts 'one identity
       reads a different profile at each organization'
       (decides the same at the API)
- [ ] **G22** Click Edit, change a field, press `Escape`.
  PASS: edits discarded, view returns to read mode.
  Pin: tests/browser/member-save-conflict.test.ts
       'Escape after a refused save shows what is stored'
       (decides, for an AI after a refused save, that
       Escape reaches the page's keydown handler, drops
       the draft, and returns to read mode showing what is
       stored); exploratory — Escape on a human page with
       no failed save, which restores the read the page
       holds and reads nothing again
- [ ] **G23** Click Edit, change a text field, press
  `Enter` while focused on the input. PASS: save fires
  (toast "Member saved") and the page returns to read
  mode.
  Pin: exploratory — the live Enter-triggers-save
       keydown handler, the toast, and the read-mode
       return (`web-app/members/member-panel.ts`'s keydown
       handling carries no CLI or browser test)
- [ ] **G23a** With a member open for reading, click
  another row. PASS: the panel holds that member and the
  address names them. Press Edit, then click a third row.
  PASS: a toast reads "Save or cancel your changes first"
  and the form stays. With the form open, open "Add
  member" and press Escape. PASS: the dialog closes and
  the form stays; Escape again cancels it. On a phone,
  follow the sidebar's member chip. PASS: the page lands
  on your own panel.
  Pin: exploratory — the live pick, the held form, the
       two Escapes, and the phone landing
- [ ] **G50** A plain member reads a co-member. Sign in
  as Sarah Chen and open Members. PASS: rows show title
  badges and departments. Open Jessica Park's row.
  PASS: the panel shows the person's name, email,
  phone, title, department, bio, and strengths; no Edit,
  no Remove.
  Pin: tests/browser/membership-profile.test.ts 'a
       plain member opens a co-member and themselves';
       tests/presenter-member-detail.test.ts 'a plain
       member's panel offers no Edit and no Remove; an
       organization admin's offers both' and 'every
       reader's panel draws a member's Phone and Bio'
- [ ] **G51** A plain member reads themselves. Still as
  Sarah Chen, open her own row. PASS: her email, phone,
  and bio show; no Edit, no Remove. Open the palette
  with an empty query. PASS: it features people with
  their title and department.
  Pin: tests/browser/membership-profile.test.ts 'a
       plain member opens a co-member and themselves';
       tests/adapters-members.test.ts 'a plain
       member's palette features six members';
       tests/command-palette-search.test.ts
       'membershipToSearchItem shows a matched member's
       title and department'
- [ ] **G52** Sign in as Riley Okafor; open Invitations,
  click Accept, type a name of their own, and click
  Accept invitation. Then sign in as Tony Stark and open
  Members. PASS: Members lists Riley by it.
  Pin: tests/api-invitation-accept-pii.test.ts 'the
       accepted details are stored in the seat's member
       PII and in no other response'
- [ ] **G53** As Tony Stark, open Members at Stark
  Industries, then at Wayne Enterprises, and open Tony at
  each. PASS: the phones differ.
  Pin: tests/adapters-members.test.ts 'getHumanMember
       reads the session organization's member PII'
- [ ] **G54** As Tony, edit Lisa Wang's Email on Members
  and save. PASS: the row and the panel show the new
  address; her row on Identities shows the new one too,
  from the same member PII. Her identity PII keeps the
  old one, which she alone reads.
  Pin: tests/browser/member-address.test.ts 'an
       organization admin edits a co-member's address, and
       the save lands in member PII'
- [ ] **G55** Lisa removes her own details on her
  door (a request; no page offers it). PASS: Members
  reads "Member without PII". Tony opens her Edit form,
  finds four empty fields, types a name, and saves.
  PASS: Members names her by it.
  Pin: tests/browser/member-address.test.ts 'a member who
       removed their details opens empty, and a save lands
       and names them'; tests/api-member-pii-own.test.ts
       'an organization admin's PUT over a member's own
       removal lands, and the member may remove again'
- [ ] **G56** As Tony, open Lisa Wang's row on Members,
  named by the name G55 saved, and click "Remove details"
  (`#member-remove-details-btn`). PASS: the dialog reads
  "Remove this member's details?" and "Their name, email,
  phone, and bio are removed from this organization.
  Their membership and their own account stay." Confirm
  with its "Remove details"
  (`data-member-action="confirm-remove-details"`). PASS:
  a "Details removed" toast; her row and her panel read
  "Member without PII", and her panel offers no Remove
  details. Then sign in as Sarah Chen and open any
  member on Members. PASS: a plain member's panel offers
  no Remove details.
  Pin: tests/presenter-member-detail.test.ts 'an
       organization admin is offered Remove details on a
       member whose member PII stands, and no one else is'
       and 'Remove details speaks to an organization admin
       on their own seat'; tests/browser/member-panel.test.ts
       'an organization admin removes a member's details,
       and the member reads Member without PII' and 'a
       removal under the open confirm reads as removed, and
       sends no second DELETE'; exploratory — the live
       dialog and toast

### Member panel — AI (`members/index.html?id=<ai_*>`)

- [ ] **G24** Be signed in as Tony Stark
  (`seed-data+tony.stark@fusionangle.com`); sign in again
  if the session is another's: G52 signs in as Riley
  Okafor, G55 sends a request as Lisa Wang, and G56 ends
  as Sarah Chen. From `members/index.html`, click any AI
  member's row. PASS: the panel holds that AI. Read mode
  shows the AI Member card (Name, Model as
  "{name} — {provider}", Description, Skill Focus), a
  link to the AI's identity, and a Remove button; there
  is no Auth Token section.
  Pin: tests/presenter-member-detail.test.ts
       'AIMemberDetailPresenter renders the model name,
       provider, and skill focus' (decides the Skill
       Focus text and the Model row's provider half
       render, and confirms no "Auth Token" text
       appears; the fixture's AI member name is
       'Claude Opus 4.8', identical to
       `firstProviderModel().name`, so this same
       assertion's model-NAME half passes from the
       identity's own Name heading alone and decides
       nothing about the Model row's name);
       tests/presenter-member-detail.test.ts 'AI member
       detail links its identity and offers Remove'
       (decides the identity link and the Remove
       button); exploratory — the live avatar and
       Description text
- [ ] **G24a** Click Edit. PASS: identity fields become
  inputs (Name text, Model pulldown grouped by provider
  with the current model pre-selected, Description
  textarea, Skill Focus textarea); there is no Auth
  Token field.
  Change Description and Skill Focus, click Save. PASS:
  toast "AI member saved"; the page returns to read mode
  showing the edits; reload and they persist.
  Pin: tests/presenter-member-detail.test.ts
       'AIMemberDetailEditPresenter renders no State
       select' (decides the edit-mode Model select with
       optgroups and the current model pre-selected
       renders, alongside Save, with no State select);
       tests/adapters-ai-members.test.ts 'putAIMember
       updates the agent document' (decides a Skill
       Focus edit persists via a fresh read; the
       fixture's description is `''` before and after,
       so this same call decides nothing about
       Description);
       tests/browser/member-save-conflict.test.ts 'Cancel
       after a refused save shows what is stored, and the
       next save lands, for an AI' (decides the toast "AI
       member saved" and the read-mode return showing the
       edited Description); exploratory — the Skill Focus
       edit's read-mode return and the Description reload
       persistence
- [ ] **G24b** Click Edit again, pick a different Model
  from the pulldown (Driving notes: native `<select>`;
  `g` picks GPT-5.5), click Save. PASS: toast "AI member
  saved"; the page returns to read mode showing the new
  model; reload and it persists as
  "{name} — {provider}".
  Pin: tests/browser/member-save-conflict.test.ts 'an AI
       save that changes only the model stores it'
       (decides a Model change to another catalog model
       shows the toast "AI member saved", returns to read
       mode, and stores the new model with every other
       field unchanged); exploratory — the native
       pulldown click, the read-mode text showing the new
       model, and the "{name} — {provider}" reload
       rendering.
       `tests/adapters-ai-members.test.ts`'s `'putAIMember
       updates the agent document'` cannot stand in for
       this case: its own draft never changes `model`
       (`aiDraft()` and `seedAIMember`'s `aiDetail()`
       both fix it to `firstProviderModel().id` in both
       the seed and the update call), so it decides
       nothing about this case's entire PASS line — a
       Model change persisting, which
       tests/api-ai-agents.test.ts 'an AI PUT rewrites
       the four fields; GET returns them' decides

### Identities (list and panel) (`identities/`)

- [ ] **G44** Navigate to `identities/index.html`. PASS:
  the page lists identities and offers no create: no
  "Add Identity" button and no `add-identity` dialog.
  People join through the members page's statement;
  services and AIs are created there too (G14b).
  Source: `web-app/identities/index.ts`.
  Pin: tests/browser/dialogs.test.ts 'the identities
       page offers no create'.
- [ ] **G45** As Tony, from the roster, click your own
  row (`.list-detail-row[data-identity-id]`). PASS: the
  panel beside the list holds that identity, the address
  gains `?id=<id>`, and the panel renders the name + a
  kind badge, a "Personal Information" card
  (Name/Email/Phone/Bio from your own identity PII — each
  empty field rendered as "—" via `DISPLAY_ABSENT`), a
  "Connections" card (Identity providers / Tokens
  buttons), and a "Remove PII" button
  (`#identity-remove-btn`). Click a person row other than
  your own. PASS: the panel renders the name, by the
  seat's member PII, the kind badge, and Connections,
  and no Personal Information card and no Remove PII:
  another person's identity PII is theirs alone. A
  service identity shows neither; it shows a "Client
  registration" card and Connections. Back on your own
  row, click "Remove PII" to open the native
  `<dialog id="confirm-remove-dialog">`
  (`role="alertdialog"`, title "Remove personal
  information?", body "The identity itself survives;
  only its personal information is removed from the
  application."), then Cancel
  (`data-dialog-cancel="confirm-remove"`). PASS: the
  dialog closes and the card is unchanged. Do not
  confirm: it ends Tony's sign-in for the rest of the
  walk. Source: `web-app/identities/index.ts`,
  `web-app/identities/identity-panel.ts`,
  `web-app/app/presenters/identity-detail.ts`.
  Pin: tests/presenter-identity-detail.test.ts 'person
       detail renders the Person badge and personal-info
       fields' (decides the Personal
       Information card, and the Providers/Tokens links for
       a person); tests/presenter-identity-detail.test.ts
       'the caller's own person offers Remove PII, never
       erase' (decides the remove button's presence on
       your own, by `data-identity-action="remove"`);
       tests/presenter-identity-detail.test.ts 'another
       person's detail draws no Personal Information card
       and no Remove PII' (decides another person's title
       by member PII, their Connections, no card, and no
       button, and a service's `#identity-remove-btn`
       absent); tests/presenter-identity-detail.test.ts
       'named service detail shows its name and Service
       badge, never the secret' (decides a service
       instead shows no Credentials card and no Personal
       Information card, and never the secret);
       tests/identity-detail-remove-wording.test.ts 'the
       remove dialog asks to remove personal
       information' and 'the remove dialog confirms with
       Remove' (decide the dialog's title, body, and
       confirm label); exploratory — the live
       click-through navigation and the dialog's Cancel
- [ ] **G46** Jessica Park erases her own identity PII by
  a request on her own door; no page offers it to a
  plain member, whose own Identities panel never draws:
  `GET identities/:id` is an organization admin's alone,
  and G45's Remove PII is Tony's own, which the walk
  keeps. No later case signs Jessica in or reads her
  identity PII. In C2b's shell, sign in as
  Jessica Park by C2b's lines, with `USERNAME` and
  `PASSWORD` her line among the seeded sign-ins the
  deploy printed (`seed-data+jessica.park@fusionangle.com`),
  which set `$TOKEN`. Run C2b's `OPERATION_ID` line,
  then send `DELETE
  /api/identities/zyGBRshxOnKHUfcyFRqowg/pii` to the walk
  origin with `Authorization: Bearer $TOKEN` and
  `Operation-ID: $OPERATION_ID`, and no precondition (the
  route's is optional). PASS: the DELETE answers 204.
  Sign in as Jessica again by the same lines. PASS: the
  first curl answers sign-in's 401
  `{"error":"invalid_grant"}`. The removal writes a
  DELETE head at `identities/:id/pii` only, leaving the
  identity and every `member_id` reference intact: the
  surviving pair at the document is the bodyless DELETE
  tombstone (head), the removed name remains in
  superseded pairs in the owner-only ledger, and derived
  reads and sign-in show none. Then, in the browser as
  Tony Stark (sign in again if the session is another's),
  load Identities, Members, Ideas, and Workbox, open
  Jessica Park on Identities and on Members, and open
  the command palette. PASS: Members and Identities at
  Stark Industries name her "Jessica Park", by her
  seat's member PII, which the erasure leaves as it was;
  no request on any of them answers 410, since no page
  asks for another person's identity PII. Source:
  `client/identities.ts` (`deleteIdentityPii`, the
  caller's own), `api/api.ts`
  (`PATH_IDENTITY_ONLY_ROUTES`).
  Pin: tests/api-pii-tombstone.test.ts 'a removed
       identity PII leaves its identity, and the roster
       still names its person' (decides her own DELETE is
       204, her read of it 410, her identity served as
       stored, and the roster's member PII for her as
       seeded); tests/browser/removed-pii.test.ts 'no
       page load asks for PII that was removed (G46)'
       and 'the palette asks for no PII that was removed
       (G46)' (decide no page sends the read that answers
       410, and the Identities and Members panels name
       her "Jessica Park"); tests/api-identities.test.ts
       'deleting pii on the subtree leaves the identity'
       (decides the PII read answers 410 while the
       identity survives); tests/api-member-pii.test.ts
       'erasing identity PII leaves every member PII as it
       was' (decides the DELETE of a person's identity PII
       leaves the seat's member PII served as written,
       in its one pair);
       tests/api-pii-tombstone.test.ts 'PUT-DELETE leaves
       a bodyless DELETE head and an absent derive'
       (decides the tombstone head);
       tests/api-pii-tombstone.test.ts 'deleted PII
       remains in superseded pairs; login is 401'
       (decides the superseded pairs keep the name and
       sign-in's 401); tests/head-reads-identity.test.ts
       'a deleted PII answers 410';
       tests/api-identity-pii-gate.test.ts 'the person is
       served in every state' (decides the person's own
       DELETE is served); exploratory — the shell's
       DELETE and second sign-in against a real origin,
       and `getIdentityPii`'s mapping of 404 and 410 to
       `{ deleted: true }` for the caller's own identity
       PII (`client/identities.ts`; only the Identities
       page's own card and the accept form call it),
       which no Layer 1 test pins
- [ ] **G47** On the members page (organization admin
  session), add a new Service member "CI bot" as in
  G14b, open it, follow
  its Identity link → Identities with it open, where a
  "Client registration" card renders showing "Not
  registered." and a "Register client" button
  (`data-identity-action="registration"`). Click it →
  the `client-registration-dialog` opens; fill Grant
  types `client_credentials`, Audience `fusion-angle`,
  JWKS `{"keys":[]}`, leave Status Active, Save
  (`#client-registration-submit`) → "Client registration
  saved" toast, dialog closes, the card shows an
  `active` pill (`data-tone="success"`) plus Grant
  types / Redirect URIs / Audience / JWKS fields, and
  the button reads "Manage registration". Re-open,
  change JWKS, Save → the card reflects the new JWKS
  (rotate = same PUT-overwrite). Re-open, set Status
  Disabled, Save → `disabled` pill
  (`data-tone="warning"`). Re-open → a "Deregister"
  button (`#client-registration-deregister`, hidden
  while unregistered) is visible; click it → "Client
  registration removed" toast and the card returns to
  "Not registered." Empty Grant types / Audience / JWKS
  shows "Grant types, audience, and JWKS are required"
  and keeps the dialog open. Cancel
  (`data-dialog-cancel="client-registration"`) discards
  edits. Source: `web-app/identities/identity-panel.ts`
  (`saveRegistration` / `deregisterClient`),
  `web-app/app/presenters/identity-detail.ts`
  (`buildRegistrationCard`). Wire:
  PUT|GET|DELETE `identities/:id/registration` (admin
  realm; kind gate 404/400).
  Pin: tests/api-service-members.test.ts 'an organization
       admin reaches a service member identity (G47)';
       tests/adapters-client-registration.test.ts 'an
       unregistered service reads as registered: false';
       tests/adapters-client-registration.test.ts 'put then
       get round-trips through the camelCase domain shape';
       tests/adapters-client-registration.test.ts 'delete
       deregisters back to registered: false' (together
       decide the PUT/GET/DELETE round trip);
       tests/presenter-identity-detail.test.ts 'a service
       identity renders an unregistered registration card';
       tests/presenter-identity-detail.test.ts 'a
       registered service renders status tone and fields';
       exploratory — the live dialog fill/save/re-open
       cycle, the toasts, the Disabled warning-tone pill,
       and the "Grant types, audience, and JWKS are
       required" validation

### Identity tokens & providers (`identity-tokens/`, `identity-providers/`)

- [ ] **G25** Open `identities/`, click an identity,
  then its "Tokens" link
  (`data-identity-link="tokens"`). PASS: the page title
  is "Tokens" with muted subtitle "Refresh-token chains
  for this identity"; the page renders one card per
  chain, each showing the chain id, the event jti as
  `Token <jti>`, `Parent token —` for a root event (or
  `Parent token <jti>` for a rotated one), an
  `issued`/`rotated`/`revoked` badge, and a LOCAL-time
  stamp; an identity with no tokens shows "No tokens."
  The tokens collection returns one row per jti —
  its head — and every version of a jti keeps the
  `parent_jti` it was issued with (`parentOf`,
  `shared/identity-tokens.ts`), so a successor's
  `Parent token <jti>` line stays after it is itself
  rotated or revoked; only a chain's root reads
  `Parent token —` (spec 2026-09-25 state-by-put § 6).
  The presenter consumes the adapter's
  camelCase `TokenEvent` domain shape (`jti`,
  `parentJti`, `action`, `at`) — a snake_case storage
  leak would render `Parent token undefined` instead of
  `Parent token —`. A non-canonical `identityId` (any
  value that is not a 22-character identifier) 400s at
  the route gate; an absent one bounces to
  `identities/`. A `Parent token <jti>` whose parent
  row is on the page is a link (`#token-<jti>`):
  clicking it jumps to that token's first row, which
  lands below the sticky header, not under it; a
  parent absent from the page stays plain text.
  Source: `GET identities/:id/tokens` via
  `client/identity-tokens.ts` (`TokenEvent`),
  `web-app/app/presenters/identity-tokens.ts`.
  Pin: tests/presenter-identity-tokens.test.ts 'renders a
       card per chain with each jti event' (decides the
       chain id, `Token <jti>` for each event,
       `Parent token —` for the root event,
       `Parent token <jti>` for the rotated one, that no
       `parent:` text survives, and the issued/rotated
       badges); tests/presenter-identity-tokens.test.ts
       'renders an empty state when no chains' (decides "No
       tokens."); tests/adapters-identity-roster.test.ts
       'getTokenChainsFor groups one identity\'s tokens'
       (decides tokens group by chain id and each chain's
       event count — the mechanism behind multiple chains,
       and not the `parentJti` field either);
       tests/presenter-identity-tokens.test.ts 'a parent
       token on the page is a link to its row' and 'a
       parent token absent from the page is not a link'
       (decide which parents link);
       tests/presenter-identity-tokens.test.ts 'the first
       row of each token carries its anchor' (decides the
       jump target); tests/presenter-identity-tokens.test.ts
       'an anchored row clears the sticky header' and 'a
       token row keeps a header-high scroll margin'
       (decide the landing below the header);
       tests/api-identity-token-rotation.test.ts 'a
       rotated token\'s head keeps its parent' and
       tests/identity-tokens-reduce.test.ts 'a rotation
       plan carries the parent forward' (decide that a
       rotated head keeps its parent; no pin decides a
       revoked head's, which `revocationAppends` carries);
       exploratory — the live page title/subtitle, the
       local-time stamp, a rotated or revoked successor
       keeping its parent line, the live jump, and the
       non-canonical/absent identityId route-gate
       behavior
- [ ] **G26** From the same detail, click its
  "Providers" link (`data-identity-link="providers"`).
  PASS: the page title is "Identity Providers" with
  muted subtitle "External sign-in links for this
  identity"; the page renders one card per link/unlink
  event (provider name + `Account <providerSubject>` + a
  `linked`/`unlinked` badge + local-time stamp), or "No
  linked providers." for an identity with none (the
  seeded Tony Stark logs in by password, so its
  providers list is empty). The presenter consumes the
  adapter's camelCase `ProviderEvent` shape (`provider`,
  `providerSubject`, `action`, `at`). Source: `GET
  identities/:id/providers` via
  `client/identity-providers.ts`
  (`ProviderEvent`),
  `web-app/app/presenters/identity-providers.ts`.
  Pin: tests/presenter-identity-providers.test.ts 'renders
       a row per provider event' (decides the provider and
       `Account <providerSubject>` render, and that an `unlinked` badge
       renders; `assert.match(out, /linked/)` is satisfied
       by the SAME "unlinked" string as a substring, so
       this test alone does not independently decide that a
       plain `linked` badge — distinct from `unlinked` —
       renders too);
       tests/presenter-identity-providers.test.ts 'renders
       an empty state when no events' (decides "No linked
       providers."); tests/adapters-identity-roster.test.ts
       'getProviderEvents returns one identity\'s link log'
       (decides events are scoped to the target identity —
       the mechanism behind Tony's empty list);
       tests/presenter-identity-providers.test.ts 'a
       linked event wears the success badge' and 'an
       unlinked event wears the default badge' (decide
       the `linked` badge distinct from `unlinked`, each
       by its exact `<span class="badge …">` — the walk
       cannot drive it: no seeded provider event and no
       linking UI, so the `linked` badge is pin-decided);
       exploratory — the live page title/subtitle and the
       local-time stamp rendering

### Header org-switcher

- [ ] **G36 — Header org-switcher (multi-org user)**
  The mock seed gives Tony Stark two organizations
  (Stark, Wayne). Sign in as Tony. The top bar's stat
  strip (`#header-stats`; under the mobile header,
  `#mobile-header-organization`) leads with an inline
  native `<select class="org-switcher"
  aria-label="Switch organization">` — it appears ONLY
  because the user can reach ≥2 orgs
  (`shouldShowOrganizationSwitcher`). PASS: the select
  lists "Stark Industries" and "Wayne Enterprises" with
  Stark active; there is no "Set as default" control
  (the default lives on identity detail — G48); the
  sidebar chip names only the signed-in person. Note the Ideas
  and Members lists for Stark. Select "Wayne
  Enterprises" → the page lands on Wayne's
  Dashboard; open Ideas and Members: Ideas shows Wayne's ideas and Members shows
  Wayne's humans and Wayne's AI members — none in the
  mock seed, which seats every AI at Stark; Stark's
  humans, Stark's AIs, and Stark's ideas are gone (AI
  agents are organization documents, fenced like the
  rest); and the switch paints no
  `Something went wrong` card. Reload the page again WITHOUT
  changing the select → Wayne stays active (the choice
  is stored under `fusion-angle:active-organization-id`
  and boot re-exchanges a scoped token from it). A
  Wayne-only member, such as
  `seed-data+mike.thompson@fusionangle.com`, sees NO `<select>`: the
  strip's first `header-stat-label` reads "Wayne
  Enterprises" as plain text, beside the
  pending-invitations bell (V3). No greeting renders.
  Source of truth:
  `web-app/app/organization-switcher.ts`,
  `web-app/app/sidebar-member.ts`,
  `web-app/app/header-info.ts`,
  `client/organization-session.ts`,
  `web-app/app/app-boot.ts::scopeBootToActiveOrganization`.
  Pin: tests/adapters-organization-session-exchange.test.ts
       'shouldShowOrganizationSwitcher only at two or
       more orgs' (decides the ≥2-orgs visibility gate);
       tests/organization-switcher.test.ts 'the switcher
       module does not set a default';
       tests/header-organization.test.ts 'two
       organizations render the switcher';
       tests/header-organization.test.ts 'one
       organization renders the name as text';
       tests/organization-switcher.test.ts
       'organizationSwitcherHtml renders an option per
       org'; tests/organization-switcher.test.ts
       'organizationSwitcherHtml is empty below two
       orgs' (together decide the rendered `<select>`'s
       options and its absence below two orgs);
       tests/sp6-organization-switch-e2e.test.ts
       'switching the active org re-scopes members and
       ideas' (decides Members/Ideas re-scope on switch
       and org-1 rows are fenced from org-2);
       tests/member-list-scope.test.ts 'an A-scoped
       context lists none of B's members' (decides an
       AI member, like a human or a service, lists only
       under its own organization);
       tests/adapters-organization-session-exchange.test.ts
       'a saved choice that is a seat is where a session
       lands' (decides the persisted-choice-wins mechanism
       behind the reload-persistence clause); tests/browser/organization-in-page-url.test.ts
       'an organization switch from the header surfaces no
       fault' (decides that picking Wayne in the header's
       select on Stark's Ideas lands on Wayne's Dashboard
       with Wayne selected, and that the tab raises no
       uncaught exception and shows no toast naming
       `InvalidStateError` or an aborted transition on the
       way); tests/browser/organization-in-page-url.test.ts
       'a switch made while the page is hidden surfaces no
       fault' (decides the same with the tab reading
       `hidden` as the key goes and after the switch);
       exploratory — the live full-page reload,
       the plain-text-vs-select rendering for a
       Wayne-only member, and the top bar carrying no
       greeting
- [ ] **G48** As Tony Stark, switch the default
  organization from Stark to Wayne: open your identity
  detail (the sidebar chip, G12) and choose "Wayne
  Enterprises" in the Default organization select
  (`#default-organization`). PASS:
  `PUT identities/:id/default-organization` answers 200
  and the toast reads `Set as your default
  organization.` Remove
  `fusion-angle:active-organization-id` from
  localStorage — a persisted header choice outranks the
  default — then sign out and sign back in. PASS: the
  next login lands in Wayne.
  Pin: tests/api-identity-default-organization.test.ts
       'a default organization naming another one lands'
       (decides that a default-organization PUT naming
       another organization lands, 200 with a new etag,
       and the GET reads it back);
       tests/identity-detail-default-organization.test.ts
       'identity detail reads and commits the default';
       tests/adapters-organization-session-exchange.test.ts
       'a saved choice that is a seat is where a session
       lands';
       tests/adapters-organization-session-exchange.test.ts
       'with no saved choice, a session lands in the chosen
       default'; exploratory — the toast and the
       login landing in Wayne
- [ ] **G49 — Search identities.** Type a name, an email,
  or "service" in "Search identities…". PASS: the list
  narrows to the matches and the open identity stays open.
  Pin: tests/search-match.test.ts 'rankedBySearch keeps
       hits, fewest edits first' (the ranking);
       exploratory — the live box

- [ ] **G41** Person and agent writes land on the message
  plane. In a human's member panel, click Edit,
  change Title or Bio, and Save. PASS: `PUT
  organizations/:id/invitations/:membership-id/profile`
  (and `PUT organizations/:id/invitations/
  :membership-id/pii`, the seat's member PII, when
  contact fields change) persists the profile; reload shows the new
  values. In an AI's
  panel, change Description or Skill Focus and
  Save. PASS: `PUT organizations/:id/ai-agents/:id`
  persists, latched on the `If-Match` of the read it came
  from; reload shows the new values. No composing POST writes
  three pairs.
  Pin: tests/adapters-members.test.ts
       'putMembershipProfile updates the membership
       profile' (decides a Title edit persists via the
       profile's PUT, whose answer is the head a read
       then finds);
       tests/human-save-words.test.ts 'each changed field
       is named in its own document' (decides a Bio edit
       is a contact change, which fires the PII PUT, and a
       Title-only save is none, which omits it);
       tests/browser/member-save-conflict.test.ts 'Cancel
       after a refused contact hop shows the stored phone,
       and the next save lands' (decides what a save that
       lands in half says);
       tests/adapters-ai-members.test.ts 'putAIMember
       updates the agent document' (decides a Skill
       Focus edit persists via
       `PUT organizations/:id/ai-agents/:id`);
       tests/adapters-members.test.ts 'a member save
       latches the profile read it was formed from' and
       tests/adapters-ai-members.test.ts 'an AI member
       save latches its read and answers the new head'
       (record every request a save sends and find
       exactly `[['PUT', profile etag], ['PUT', PII
       etag]]` and `[['PUT', held etag]]` — together they
       decide no composing POST and the AI `If-Match`
       latch);
       tests/browser/member-save-conflict.test.ts 'an AI
       save from a superseded read is refused and stores
       nothing' (decides the AI `If-Match` latch on the
       read the page came from, which the adapter pin
       decides only for `putAIMember`);
       tests/browser/member-save-conflict.test.ts 'Cancel
       after a refused save shows what is stored, and the
       next save lands, for a person', 'Cancel shows what
       another person saved meanwhile', and 'Cancel after
       a refused contact hop shows the stored phone, and
       the next save lands' (decide a human page whose
       read a refused save or another person's write
       superseded reads the profile and the PII again on
       Cancel, and its next save lands);
       tests/browser/member-save-conflict.test.ts 'a
       refusal after Cancel reads the member again'
       (decides a save refused after Cancel has closed the
       form reads the member again at the refusal, and
       read mode shows what is stored); exploratory —
       the live reload showing the new values

### Billing (`billing/`) — STUB

Billing is a placeholder page. `init()` is empty and
the body is hand-written static HTML. These tests
verify the page loads and the sidebar nav link
works; functional billing is tracked in `TODO.md`.

- [ ] **G42** Click "Billing" in the sidebar. PASS:
  browser navigates to `billing/index.html`. The page
  renders without console errors. Sidebar highlights
  the Billing link as active. No runtime JS errors
  from the empty `init()`.
  Pin: exploratory — the live navigation, the console
       staying clear, and the sidebar active-link
       highlight (the stub page carries no CLI or
       browser test)

### Organization Edit Cycle

- [ ] **G38** On `organization/index.html`, click
  Edit in the page header. Modify the
  Domain to a new value. Click Cancel. PASS: card
  returns to read mode, Domain shows the original
  (unmodified) value, no toast fires.
  Pin: exploratory — the live Edit→Cancel discard toggle
       (`web-app/organization/index.ts`'s click handler
       carries no CLI or browser test)
- [ ] **G39** Click Edit again. Modify Domain.
  Press `Escape`. PASS: card returns to read mode,
  Domain shows the original value (Escape behaves
  identically to Cancel; same code path as the
  Member Detail edit cycle).
  Pin: exploratory — the live Escape-to-discard toggle
       (mirrors G22's keydown handling; no CLI or
       browser test)
- [ ] **G40** Click Edit. Modify both Organization
  Name and Domain. Click Save. PASS: toast
  "Organization saved" fires at top-center,
  card returns to read mode showing the new
  values. Reload the page. PASS: new values
  persist (round-tripped through
  `PUT /organizations/<id>`). Inspect the
  `organizations/:id` document message pairs on the message
  plane (`message_pairs`): the latest head
  body carries the updated `name` and `domain`
  alongside the unchanged `seats`,
  `projects_limit`, `ideas_limit`, and
  `next_billing` fields (no `organizations` entity
  store remains after Phase Final).
  Pin: tests/adapters-organizations.test.ts
       'putOrganization then getOrganization
       round-trips' (decides a Name edit persists via a
       fresh read; this fixture never varies `domain`,
       so it decides nothing about Domain specifically);
       tests/drift-organizations.test.ts 'leg 4: PUT
       /organizations/:id then wire + derive agree on
       the updated entity' (decides the Domain half too
       — its `updatedFields` carries `domain`, and its
       `assert.deepEqual(stored, expected)` fails if any
       field, Domain included, does not round-trip — and
       decides the message-plane head body carries every
       field with `id` last); exploratory — the live
       toast and read-mode return

---

## H. Reference & System

- [ ] **H1** Navigate to `design-system/`. PASS: component gallery renders showing buttons, badges, cards, form elements, toasts, and other UI components from the design system.
  Pin: tests/design-system-render.test.ts
       'design-system render is byte-stable';
       exploratory — the browser-painted gallery
- [ ] **H2** Navigate to `not-found/`. PASS: 404 page renders with a message and a link back to the dashboard or landing page.
  Pin: exploratory — the rendered 404 message and link

---

## I. Cross-Cutting Concerns

### Sidebar

- [ ] **I7** Click the sidebar collapse button. PASS: sidebar collapses to icon-only view, main content area expands.
  Drive `#sidebar-toggle` by selector, not
  screenshot-xy on the brand (Apple menu).
  Pin: tests/browser/sidebar.test.ts 'collapse and
       expand transition the sidebar width' (its
       collapse half: width to 64px, the
       `sidebar-collapsed` class, nav-text hidden);
       exploratory — the main content area expanding
- [ ] **I8** Navigate to another page. PASS:
  collapsed state persists (stored in
  `localStorage` key
  `fusion-angle:sidebar-collapsed`).
  Pin: tests/fusion-angle-identifiers.test.ts
       'storage keys use the fusion-angle prefix'
       (decides the exact key name); exploratory —
       the live cross-page persistence; `initState`
       hydrating a valid stored sidebar-collapsed
       value carries no CLI test today — only the
       corrupt-value rejection is (a sibling test in
       `tests/state-init.test.ts`)
- [ ] **I9** Click the expand button. PASS: sidebar returns to full width with labels.
  Drive `#sidebar-toggle` by selector, not
  screenshot-xy on the collapsed brand (Apple menu).
  Pin: tests/browser/sidebar.test.ts 'collapse and
       expand transition the sidebar width' (its
       expand half: width back to 256px, nav-text
       visible again); exploratory — the live click
       and paint of the expand

### Mobile Responsive

Set a real CSS viewport ≤767px for I10–I15
(browser-use device metrics / CDP
`Emulation.setDeviceMetricsOverride`). Do
not source-verify in lieu of the live
layout.
I11 through I15 set it again and end, after I15, with
`Emulation.clearDeviceMetricsOverride`, not with an
override to 1280×800. These cases, I33, C6, and the
widths no window reaches in E14, R25, WB29, and WB33 are the
only ones that override; a case that names another
size a window can reach sets the window to it with
Setup's arithmetic and puts 1280×800 back before the
next case.

- [ ] **I10 — Mobile breakpoint** Set CSS
  viewport ≤767px. PASS: desktop `.sidebar`
  is not visible; `.mobile-header` is
  visible (`display: flex`). Send
  `Emulation.clearDeviceMetricsOverride`; the window is 1280
  wide.
  PASS: sidebar visible, mobile header
  hidden.
  Pin: tests/browser/viewport.test.ts 'below 768px
       the drawer replaces the desktop sidebar'
       (checks both elements at ≤767px, but after
       restoring to ≥768px re-checks only
       `#desktop-sidebar`, not that `.mobile-header`
       hides again); exploratory — that
       `.mobile-header`'s computed `display` is
       specifically `flex` rather than merely
       visible, and that it goes hidden again after
       the restore
- [ ] **I11** Tap/click the hamburger menu. PASS: mobile sidebar sheet slides in from the left with navigation links.
  Drive `#mobile-sidebar-open` by selector, not
  screenshot-xy on the hamburger (Apple menu).
  Pin: tests/browser/viewport.test.ts 'the menu button
       keeps its size at 320px'; 'the menu button keeps
       its size at 375px'; 'a phone shows the organization
       menu in place of the name'; exploratory — the live drawer
       slide-in; `initMobileDrawer` carries no CLI or
       browser test today
- [ ] **I12** Tap/click the backdrop or a nav link. PASS: mobile sidebar closes.
  Pin: exploratory — the live backdrop/nav-link close
- [ ] **I13** Tap a navigation link in the mobile sidebar. PASS: navigates to the target page and mobile sidebar closes. (Note: the drawer closes implicitly via page navigation — the next page loads in default-hidden state. No explicit close-on-link-click handler is required; navigation is the close trigger.)
  Pin: exploratory — the live navigation and the
       drawer's default-hidden state on the next page
- [ ] **I14** Open the mobile sidebar, press `Escape`. PASS: sidebar closes.
  Open via `#mobile-sidebar-open` by selector
  (Apple menu), then Escape.
  Pin: exploratory — the live Escape-close
- [ ] **I15** Open the mobile sidebar, press `Tab` repeatedly. PASS: focus cycles through focusable elements inside the sidebar without escaping to the page behind it. `Shift+Tab` at the first element wraps to the last.
  Open via `#mobile-sidebar-open` by selector
  (Apple menu), then Tab.
  Pin: exploratory — the live focus cycle and wrap;
       no focus-trap test exists today
- [ ] **I31 — A panel under its list.** At 900×600, on
  Records, Flows, Ideas, and Projects in turn, the list
  sits above the open item. Scroll to a card and click
  it. PASS: the page scrolls to the panel, its top at its
  scroll margin, just below the top bar. Focus a card
  and press Down. PASS: focus
  moves, the open item and the address stay, and Enter
  opens the focused card. On the Workbox at 900 wide the
  box stays beside the lists, and Down opens the next
  row. The page asks the layout, not a width, so the
  same holds at every width that stacks the two.
  Pin: tests/card-picker.test.ts 'a panel that starts
       where its list does is under it';
       tests/browser/list-fit.test.ts 'under the list a
       pick rests the panel at its scroll margin';
       tests/browser/records.test.ts 'under the list
       picking a card scrolls to its record' and 'under
       the list the arrow keys move focus only';
       tests/browser/flows.test.ts 'under the list a card
       click scrolls to the open flow' and 'under the
       list the arrow keys move focus only';
       tests/browser/ideas.test.ts 'under the list a card
       click scrolls to the panel' and 'under the list
       the arrow keys move focus only';
       tests/browser/projects.test.ts 'under the list,
       picking a card scrolls to its project' and 'under
       the list the arrow keys move focus and Enter
       opens'; exploratory — the Workbox at 900 wide
- [ ] **I33 — A large window.** Set a real CSS viewport
  of 3056×1650 and open Projects. PASS: text and
  spacing are larger than at 1280 wide, the list and
  its panel are wider than 1536 pixels together, and
  the header's search box reads "Search ideas,
  projects, members..." with no gap. Open a flow's
  statistics. PASS: each state's two lines stay inside
  its box. At 3440×900 PASS: Projects is the size it is
  at 1280 wide. Send
  `Emulation.clearDeviceMetricsOverride`.
  Pin: tests/browser/viewport.test.ts 'a large window
       scales the page up; others do not' and 'canvas
       text keeps its drawn size in a large window';
       exploratory — the search box's words and the
       states' lines inside their boxes

### Command Palette

- [ ] **I16** Press `Cmd+K` (Mac) or `Ctrl+K` (Windows/Linux). PASS: command palette overlay appears with search input focused.
  Pin: exploratory — the live keybinding, overlay,
       and input focus
- [ ] **I17** Type a search term (e.g. "ideas"). PASS: filtered results appear. Select a result — navigates to the corresponding page.
  Pin: tests/command-palette-search.test.ts
       'matchedSearchItems groups in category order'
       (decides the list a typed term's answer paints);
       tests/command-palette-search.test.ts
       'projectToSearchItem opens the Projects page on its
       project' (decides where a project result leads);
       exploratory — the live open, the typed search,
       and the result-click navigation
- [ ] **I18** Press `Escape`. PASS: command palette closes.
  Pin: exploratory — the live Escape-close
- [ ] **I19** Open command palette, type a search term. Use `Down Arrow` and `Up Arrow` to navigate results. PASS: active result highlight moves with arrow keys. Press `Enter`. PASS: navigates to the highlighted result.
  Pin: exploratory — the live arrow-key highlight and
       Enter navigation; the palette's keyboard-index
       logic is unexported DOM glue with no CLI test
       today
- [ ] **I20** Open command palette with an empty search field. PASS: results list shows up to 12 items from the combined index, grouped by category (Ideas, Projects, Members, Pages) with category headers — when the dataset is sparse enough for multiple categories to fit in 12 items, multiple groups appear; otherwise a single group is shown. Type a multi-category term (e.g. "a", which matches across Pages / Ideas / Projects / Members) that matches across groups. PASS: results regroup under multiple category headers. Type a term that matches no results. PASS: result list is empty or shows a no-results message.
  Pin: tests/command-palette-search.test.ts
       'defaultSearchItems caps at default count' (an
       empty query over 50 items returns exactly 12);
       tests/command-palette-search.test.ts
       'matchedSearchItems no match returns empty';
       exploratory — the live category grouping,
       headers, and the regroup across categories

### Loading States

- [ ] **I21** Navigate to a data-dependent page
  with mock data loaded (members or ideas).
  Localhost GETs settle in 0–1 ms, so a poll
  after `wait_for_load` never sees the skeleton.
  Before the navigation, `Fetch.enable` pausing
  `*://localhost:*/api/organizations/*` — never
  `/api/authentication/*`. Do not `wait_for_load`.
  On the first `Fetch.requestPaused`, query
  `.skeleton-card` or `.skeleton-grid`. PASS: the
  skeleton is in the container, then continue
  every paused request, `Fetch.disable`, and
  content replaces it. A miss without the pause
  is BLOCKED. A miss with the pause in place is
  FAIL of the exploratory half.
  Pin: tests/members-pending-skeleton.test.ts 'members
       paints the table skeleton while its GETs are held
       (I21)' (decides that the members boot paints
       `.skeleton-card` into `#member-list` before its
       first read settles, and that the settled roster
       replaces it); exploratory — the live Fetch-paused
       skeleton
- [ ] **I22** Force a `loadInto()` fault on `ideas/`.
  Before navigating, `Fetch.enable` with one pattern,
  `*://localhost:*/api/organizations/*/ideas/` — the
  collection GET `getIdeas` makes inside `loadInto`.
  The header's `loadHeaderStats` (`getDashboardStats`)
  sends a second GET on the same pattern about a
  millisecond later; continue it with
  `Fetch.continueRequest`.
  Never `/api/authentication/*`, and never a 401: a
  401 drives refresh, not the error state. Do not
  `wait_for_load` before answering. Answer the first
  `Fetch.requestPaused` with `Fetch.fulfillRequest`:
  `responseCode` 500, `responseHeaders`
  `[{name: 'content-type', value: 'application/json'}]`,
  `body` `eyJlcnJvciI6IndhbGstZm9yY2VkIGZhdWx0In0=`
  (base64 of `{"error":"walk-forced fault"}`). PASS:
  `#ideas-list` shows "Something went wrong", text
  containing "walk-forced fault", and a "Try Again"
  `[data-retry-btn]` that is `document.activeElement`.
  Read `document.activeElement` before any click: the
  focusing click (Driving notes) blurs the button.
  Then `Fetch.disable`, make that click on
  `.page-header`, not at the viewport center, which
  may land on Try Again, and click Try Again at its
  box-model center. PASS: `[data-idea-card]` cards
  replace the error state, and then a second GET of
  `…/ideas/` answers 200 (the last
  `performance.getEntriesByType('resource')` entry
  whose name ends `/ideas/` has `responseStatus` 200).
  BLOCKED only if `Fetch.enable` or
  `Fetch.fulfillRequest` itself is refused.
  Pin: tests/loading-states.test.ts 'a rejecting
       fetch renders the error state and calls
       neither hook' (decides a rejected fetch
       renders "Try Again" and calls neither
       `onEmpty` nor `onData`); exploratory — the
       live forced fault, the button's focus, and
       the retry's re-fetch

### Toasts

- [ ] **I23** Trigger a toast (e.g. save an idea). PASS: toast appears at top-center of the viewport (fixed to `top: var(--space-4); left: 50%; translateX(-50%)`), auto-dismisses after ~6 seconds with fade-out. Hover the toast before it dismisses: it stays while the pointer rests on it and resumes the remaining time on leave; Tab into its close button and it stays the same way. (Toast position was migrated from bottom-right to top-center.)
  Pin: tests/toast-pause.test.ts 'a toast pauses its
       auto-dismiss under the pointer and resumes with
       the remainder on leave' and 'a toast pauses
       under focus and resumes on focusout' (decide the
       pause and the remainder); exploratory — the live
       position, the ~6-second auto-dismiss, and the
       fade
- [ ] **I24** While a toast is visible, click its close button (×). PASS: toast dismisses immediately without waiting for auto-dismiss timer.
  Pin: tests/browser/toasts.test.ts 'the close button
       detaches a toast inside its fade' (the toast
       detaches within 1.5s of the close click, well
       inside the 6s auto-dismiss window); exploratory
       — the live fade-out visual
- [ ] **I25** Trigger multiple toasts in rapid succession (e.g. save an idea repeatedly). PASS: toasts stack visibly with the *newest at the top*, older ones flowing downward (`prepend` ordering, not `appendChild`). Up to 5 visible. When a 6th toast arrives, the *oldest* — at the bottom of the stack — is removed.
  Pin: tests/browser/toasts.test.ts 'the stack caps
       at five toasts' (decides the cap only — every
       toast in the test carries identical text, so
       it cannot decide which one is evicted or that
       new ones render on top); exploratory — the
       newest-on-top ordering and that the toast
       removed is specifically the oldest

### General

- [ ] **I26** Confirm Snapshots is gone: sidebar
  has no Snapshots item; `snapshots/` is not a
  PAGE_REGISTRY page (unsigned load is the
  not-found page, not a restore UI). Historical
  I26 (download → wipe → upload) retired with
  the snapshots page.
  Pin: tests/page-registry.test.ts 'sidebar has no
       Snapshots item'; tests/page-registry.test.ts
       'PAGE_REGISTRY has no snapshots page';
       tests/page-registry.test.ts 'retired snapshots
       is a missing page' (an unsigned `snapshots/`
       load resolves as the not-found page);
       exploratory — the live sidebar and the live
       not-found render
- [ ] **I27** Check DevTools Console after navigating through 5+ different pages. PASS: no unhandled JavaScript errors (warnings and info messages from browser extensions are acceptable).
  Pin: exploratory — the live DevTools console across
       5+ navigations

### Sidebar Cross-Tab Sync

- [ ] **I28** Open the app in two tabs. In tab 1 collapse the
  sidebar. PASS: tab 2 reflects the collapsed state without manual
  reload (cross-tab sync via StorageEvent on
  `fusion-angle:sidebar-collapsed`).
  Drive `#sidebar-toggle` by selector in tab 1,
  not screenshot-xy on the brand (Apple menu).
  Pin: exploratory — the live cross-tab sync;
       `state.ts`'s storage-event listener carries no
       CLI test today

### Accessibility

- [ ] **I29 — Skip link & `<main>` landmark**
  From a fresh load of any sidebar-layout
  page, press `Tab` once. PASS: the first
  focusable element is a "Skip to main
  content" link (visually hidden until
  focused via the `.skip-link` translateY
  rule in `base.css`); pressing `Enter`
  moves focus past the sidebar and top-bar
  into the page body. Then confirm via
  `js()` that the content wrapper is a
  `<main id="main-content">` landmark (not
  a bare `<div class="page-content">`) and
  that the composed shell
  (`web-app/app/components-layout.html`)
  contains exactly one `<main>`. Guards
  WCAG 2.4.1 Bypass Blocks (Level A).
  Pin: exploratory — the live tab order, the focus
       move on Enter, and the single `<main>` landmark
- [ ] **I30 — Reduced-motion view-transition
  guard** Emulate `prefers-reduced-motion:
  reduce` (see Driving notes). PASS: the
  `@media (prefers-reduced-motion: reduce)`
  rule in `base.css` sets
  `::view-transition-group(*)` /
  `::view-transition-old/new(*)` and the
  named `::view-transition-old/new(page-content)`
  to `animation: none` (the named rule
  otherwise beats `*`). Navigating does
  not play `fade-in-up`'s `translateY`
  slide (`utilities.css`). The universal
  `*, *::before, *::after` reset does NOT
  reach view-transition pseudo-elements.
  Guards WCAG 2.3.3 Animation from
  Interactions (AAA).
  Pin: tests/base-css-motion.test.ts 'reduced motion
       names page-content view transitions so
       fade-in-up cannot win' (decides the block
       names the `page-content` pair with
       `animation: none`; it does not check for the
       `::view-transition-group(*)` or wildcard
       `::view-transition-old/new(*)` selectors this
       case's PASS line also names); exploratory —
       the live navigation not playing the slide, and
       that the wildcard selectors themselves carry
       `animation: none`. A neighboring browser test
       clamps a different CSS mechanism (the
       universal `transition-duration` reset on
       `#desktop-sidebar`), not the named
       view-transition override this case guards, so
       that test is not cited here
- [ ] **I32 — Focus through a repaint.** On Records,
  Ideas, and Projects in turn, Tab to the open item's
  Edit and press Enter. PASS: the form opens and focus
  rests on the panel, so the next Tab reaches the
  form's first control; Cancel returns it to the panel
  the same way. Focus Edit, or on Flows the panel's
  "Open in designer", or on the Workbox the box's
  Claim, then change that item in another tab. PASS:
  the panel repaints and focus rests on the same
  control. Focus never falls to the top of the page, and
  focus held on a list card or outside the panel stays
  where it was.
  Pin: tests/browser/records.test.ts 'Edit and Cancel
       leave focus on the panel, and a bell on its
       control'; the same name in
       tests/browser/ideas.test.ts and
       tests/browser/projects.test.ts;
       tests/browser/flows.test.ts 'a repaint keeps
       focus on the panel's control';
       tests/browser/workbox-box.test.ts 'a bell's
       repaint leaves focus on its control' and 'a bell
       that shows a failed box again takes no focus';
       exploratory — the next Tab's landing place

---

## K. Objectives & Scoring

Select Stark Industries in the header's stat strip
`.org-switcher` before K1: G36 leaves another organization active and
G40 renames it, so no leftover name identifies it. Every
case below assumes the active organization is Stark
Industries. K8 is the master's: it wipes and reseeds after
the explorer returns (`## The walk` step 5), not in
document order with the rest of this section.

### K1–K6 — Organization Objectives box

- [ ] **K1** Open Organization page; confirm Objectives
  box renders between the Overview and Usage cards with
  4 seeded active objectives in position order. PASS if
  all 4 names display.
  Pin: tests/mock-data-objectives.test.ts 'seeds every
       objective seed plus the org-2 objective' (pins the
       seeded count at exactly `OBJECTIVE_SEEDS.length`,
       4); tests/presenter-organization-objectives.test.ts
       'renders active section with each active
       objective' (renders each objective's name and id);
       exploratory — the live position-ordered placement
       between Overview and Usage
- [ ] **K2** Click `+ Add objective`; confirm modal
  opens. Enter name "Test Objective" and description
  "Test desc"; click Add. PASS if the new objective
  appears at the bottom of the active list.
  Pin: tests/presenter-organization-objectives.test.ts
       'renders add-objective affordance';
       tests/drag-reorder.test.ts 'nextPosition appends one
       POSITION_GAP past the last integer entry' (decides a
       new objective's position lands after every existing
       one); tests/adapters-objectives.test.ts
       'postObjectiveCreation writes via GET the objective
       and its first revision through POST /objectives';
       exploratory — the live modal and the visual
       bottom-of-list placement
- [ ] **K3** Click `Edit` on "Lower expenses"; confirm
  modal opens pre-filled. Select the whole name
  (`Input.dispatchKeyEvent` `keyDown` `a` with
  modifiers 4 and `commands: ["selectAll"]`, or a
  triple-click in the field), type
  "Cut costs", and click Save once. PASS if the list
  re-renders with exactly "Cut costs". Every Save
  writes a revision row K30 shows verbatim: a smashed
  or repeated name is a driver artifact — note it,
  re-seed, and re-drive K3 before K30/K7. K30 and K7
  later confirm this rename resolves temporally.
  Pin: exploratory — the live modal, pre-fill, and
       re-render; `postObjectiveRevision` in
       client/objectives.ts (the write this Save
       triggers) carries no test today
- [ ] **K4** Click `Archive` on "Test Objective" (K2);
  confirm dialog opens. Confirm. PASS if the objective
  moves from active to the Archived sub-section, with
  strikethrough.
  Pin: tests/adapters-objectives.test.ts
       'postObjectiveArchival PUTs the document with the
       archived state and the current position';
       tests/presenter-organization-objectives.test.ts
       'renders archived section under active' (its own
       assertions are unscoped `.includes()` calls that
       confirm an "Archived" section and the objective's
       name both render, not their relative order);
       exploratory — the live confirm dialog, the
       strikethrough style, and the Archived
       sub-section's position under Active
- [ ] **K5** Click `Reactivate` on "Test Objective"; PASS
  if it returns to the active list.
  Pin: tests/adapters-objectives.test.ts
       'getObjectiveLifecycleEvents streams dated
       transitions oldest-first' (drives
       postObjectiveReactivation and confirms the
       lifecycle records it); exploratory — the live
       return to the active list
- [ ] **K31 — Select several objectives.** On
  Organization, Shift-click two active objectives. PASS: a
  bar offers Move to top, Move to bottom, and Clear. Move
  them to the bottom. PASS: both move and the order
  survives a reload.
  Pin: tests/browser/list-selection.test.ts 'two
       Shift-clicks select a range where nothing is open';
       exploratory — the live bar and move

- [ ] **K6** Drag "Test Objective" to a new position.
  Drive with compositor mouse: `pointerdown` on
  `.drag-handle` (pointer capture), `pointermove`,
  `pointerup` — not HTML5 `drop`. PASS if the new
  position persists across a page reload.
  Pin: tests/adapters-objectives.test.ts 'computeNewPosition
       + putObjectivePosition wedge an item into the
       middle without renumbering anyone';
       tests/adapters-objectives.test.ts
       'putObjectivePosition preserves adjacent
       fractional values across sequential reorders';
       exploratory — the live compositor-mouse drag and
       the reload-persistence observation (no browser
       test drags an objective row;
       tests/browser/list-reorder.test.ts drags projects,
       a different list)
- [ ] **K8** Empty state: stop the A3 task with the
  harness-native task stop. Wait for its output to
  show the server, postgres, and network `Removed`.
  Launch `./bin/deploy --local 8080 --postgres bootstrap`
  as a new owned task, under step 2's rules. Sign in
  with the one admin line from its seed reveal. Open
  Organization. PASS: the empty-state copy "No
  objectives yet. Add one to get started." renders
  (bootstrap seeds org 1 with no objectives).
  Restore the mock garden: harness-stop that task,
  wait for `Removed` in the same way, then launch
  `./bin/deploy --local 8080 --postgres mock-data` as the
  next owned task and record its id. This is the one
  case that seeds `--bootstrap` rather than
  `--mock-data`; do not skip it. A K8 stop that
  reports the task already exited is J1's failure
  arriving early: score J1 FAIL then, and do not
  continue K8 by hand.
  Pin: tests/presenter-organization-objectives.test.ts
       'empty state when no objectives'; exploratory —
       the live wipe/bootstrap/restore ceremony

### K9–K18 — The open project: inline scoring + Approve

The sliders sit on the panel's Objectives tab.

The Score and Log-measurement MODALS are retired.
Baseline and actual scores are edited INLINE in
`#project-objectives-section`: each
`.project-objective-row` carries EITHER a
`.baseline-slider` (before approval) OR an
`.actual-slider` (once approved) — mutually exclusive,
selected by project state — with one shared `Save`
(`data-action="save-objectives"`) button that enables
only when a slider moves off its `data-initial-value`. A
project converted through the UI arrives at `submitted`
ALREADY baseline-scored (convert requires a baseline per
active objective), so exercising the
unscored-then-score-then-approve path needs a project
seeded directly, never converted.

Subject: Smart Inventory Optimization
(`OXxlaOFaAWfVofOqOHeTrQ`), seeded `sent_back` — the
only unreserved Stark project still carrying an unscored
objective. The sole seeded `submitted` project, Market
Sentiment Analyzer, is not available here: AA24a's
surviving text drives it all the way to `approved`
earlier in this same document-order walk. K26's three
`under_review` titles (Workforce Capacity Forecasting,
Predictive Maintenance System, Employee Training
Assistant) are reserved — do not Approve or Archive
them; K18 below only reads one, and does not save.
Smart Inventory Optimization's "Lower expenses" baseline
is already seeded; "Increase incomes", "Raise customer
NPS", and "Improve employee morale" are not.

- [ ] **K9** Open Smart Inventory Optimization. PASS if
  the header actions slot shows Edit
  (`#project-edit-btn` in `.project-actions-slot`), the
  review action bar (`#project-review-actions` /
  `.action-bar`) shows Approve / Decline / Send back and
  no View history, and the objective rows' baseline
  sliders are editable inline.
  Pin: tests/presenter-project-action-bar.test.ts
       'sent_back project: Score button hidden, other
       review actions shown' (decides only the Score
       button's absence and Approve's presence on
       `sent_back` — Decline and Send back are pinned for
       `submitted` in that file's sibling test, not for
       `sent_back` itself); exploratory —
       Decline/Send-back's presence and View history's
       absence on `sent_back` specifically (the nearest
       real decider, 'lifecycle actions empty on
       under_review', tests a different state —
       `under_review`, not `sent_back` — and a different
       presenter method, `buildLifecycleActions`); the live
       header actions slot and the inline sliders on a
       `sent_back` project (the presenter's
       editable-baseline branch is exercised only for
       `under_review` in
       tests/presenter-project-objectives.test.ts;
       `sent_back` shares the same code but carries no
       direct test)
- [ ] **K10** Transition status to `under_review` via the
  edit form (resubmitting after being sent back). PASS if
  the baseline sliders remain editable inline — there is
  NO Score button and NO modal.
  Pin: tests/presenter-project-objectives.test.ts
       'baseline sliders enabled while under_review';
       exploratory — the live edit-form transition and
       the absent Score button/modal specifically at
       `under_review` (only `submitted` and `sent_back`
       have a direct Score-button-hidden test)
- [ ] **K11** With every objective but "Cut costs"
  (K3's rename) still unscored — Increase incomes, Raise
  customer NPS, Improve employee morale, and Test
  Objective if K2's creation and K5's reactivation both
  held — the `Approve` button is disabled with a tooltip
  prefixed "Set a baseline score before approving:"
  followed by the comma-joined names of every
  still-unscored objective. The convert-time gating
  STILL HOLDS even though the modal is gone.
  Pin: tests/adapters-project-publish.test.ts 'validator:
       not ready when objectives unscored' (decides the
       gate itself returns `ready: false` while any active
       objective lacks a baseline);
       tests/presenter-project-action-bar.test.ts
       'under_review with no scores: Approve disabled'
       (decides the rendered `disabled` attribute follows
       from `ready: false`);
       tests/presenter-project-action-bar.test.ts 'Approve
       tooltip enumerates unscored objective names'
       (decides the exact tooltip prefix and comma-joined
       format — proven there with two names, not however
       many are live here); exploratory — the live
       enumeration's exact membership
- [ ] **K12** Inspect the objective rows; PASS if
  "Cut costs" (K3's rename of "Lower expenses") shows
  its seeded baseline value and every other active
  objective — Increase incomes, Raise customer NPS,
  Improve employee morale, and Test Objective if it is
  still active — shows an inline slider at its unset
  position (no modal opens).
  Pin: tests/presenter-project-objectives.test.ts
       'renders one row per active objective'; exploratory
       — the live seeded-vs-unset row states and the row
       count (four or five, depending on K5)
- [ ] **K13** Drag the "Increase incomes" and "Raise
  customer NPS" sliders to non-zero values — send "Raise
  customer NPS" to the far left (−100); Save. Drive
  each slider as `.project-objective-row` (name cell
  matches) → `.baseline-slider`. A bare
  `input[type=range]` selector is the first row twice.
  PASS if the
  shared `Save` button enables (dirty-tracked), the rows
  show the saved baselines including the signed −100, and
  Approve is **still** disabled because at least "Improve
  employee morale" (and Test Objective, if K2/K5 left it
  active) remains unscored.
  Pin: tests/presenter-project-objectives.test.ts
       'renders Save button when any slider is editable'
       (decides the button is present in the markup, not
       that it dynamically enables on drag — that is
       exploratory); tests/validators-objectives.test.ts
       'validateBaselineScoreEntity accepts -100 and
       +100' (decides −100 is a legal, persistable signed
       score); tests/adapters-project-publish.test.ts
       'validator: not ready when objectives unscored'
       (decides the gate returns `ready: false` while any
       active objective lacks a baseline);
       tests/presenter-project-action-bar.test.ts
       'under_review with no scores: Approve disabled'
       (decides the rendered `disabled` attribute follows
       from `ready: false`); exploratory — the live drag,
       the dirty-tracked enable, and the signed −100
       display on this screen (its post-save persistence
       is K14's; its history-modal rendering is K17's)
- [ ] **K14** After save, PASS if the moved sliders'
  `Save` button disables again (each slider's
  `data-initial-value` resets to the saved value) and
  saved values persist on re-render.
  Pin: exploratory — dirty-tracking has no CLI or browser
       test; only the presenter's initial render is tested
       (tests/presenter-project-objectives.test.ts), never
       a save-then-rerender cycle
- [ ] **K15** Drag every still-unscored slider —
  "Improve employee morale", and Test Objective if K2's
  creation and K5's reactivation both held; Save. PASS if
  the Approve button enables now that every active
  objective has a baseline.
  Pin: tests/adapters-project-publish.test.ts
       'validator: ready when all scored' (decides the
       gate itself: ready once every active objective
       carries a baseline, independent of count);
       tests/presenter-project-action-bar.test.ts
       'under_review with full scoring: Approve enabled'
       (decides the button renders enabled once the gate
       says ready — fed `{ready: true}` directly, so it
       does not itself decide the gate); exploratory — the
       live drag and the enable transition
- [ ] **K16** Click Approve; confirm dialog opens.
  Confirm. PASS if status flips to `approved` and the
  action bar re-renders with `Archive` / `View history`;
  the row `.actual-slider`s become editable inline.
  Pin: tests/adapters-project-publish.test.ts
       'postProjectApproval moves state to approved'
       (decides the write itself lands `approved`);
       tests/presenter-project-objectives.test.ts
       'baseline slider hidden after approval' (decides
       the slider swap this transition produces);
       exploratory — the live confirm dialog and the
       `View history` button (`data-action="view-history"`
       in web-app/app/presenters/project-action-bar.ts
       carries no test today)
- [ ] **K17** Negative-score path: recall K13's −100 for
  "Raise customer NPS". PASS if the row still shows the
  saved value as a signed −100, and View history (K30)
  lists it with the negative-score tone.
  Pin: tests/presenter-project-score-history.test.ts
       'negative score TD carries data-tone="error"';
       tests/presenter-project-objectives.test.ts
       'approved row with no actual reads its signed
       baseline (K17)' (decides the approved row's
       readout shows the saved baseline as a signed −100
       until an actual lands); exploratory — the live
       persistence of the signed value across K13's save
       and K16's approval
- [ ] **K18** "No-payload" save: open Workforce Capacity
  Forecasting (K26's reserved trio; read-only here — do
  not drag any slider) with no slider moved off its
  `data-initial-value`. PASS if the `Save` button stays
  disabled and no new baseline-score pairs are written
  under `projects/.../objective-baseline-scores` (pair
  count unchanged via console).
  Pin: exploratory — the no-payload guard has no CLI or
       browser test; `postProjectBaselineScoring` is
       tested only with a non-empty payload
       (tests/adapters-project-scoring.test.ts)

### K19–K23 — Inline actual measurement + Archive

- [ ] **K19** Open Smart Inventory Optimization (now
  `approved`, K16). PASS if the objective rows'
  `.actual-slider`s are editable inline (there is no Log
  measurement modal), pre-filled from each objective's
  baseline (none has an actual yet — the seed scores
  actuals only for projects it seeds `approved` or
  `archived`, and this one was seeded `sent_back`).
  Pin: tests/presenter-project-objectives.test.ts
       'actual sliders enabled while approved for
       baseline-scored objectives'; exploratory — the
       live prefill from the baseline specifically
- [ ] **K20** Drag the "Cut costs" actual slider (K3's
  rename of "Lower expenses"); click `Save`. PASS if the
  row's actual value updates (persisted via
  `postProjectActualMeasurement`) and the Save button
  re-disables. This mints the FIRST live score event for
  this objective since K3's rename — K30 reads it back.
  Pin: tests/adapters-project-scoring.test.ts
       'postProjectActualMeasurement appends via GET
       scores'; exploratory — the live drag and the
       re-disable
- [ ] **K21** Re-render the page; PASS if the moved
  actual slider pre-fills with its latest actual value.
  Then score every remaining unscored actual slider and
  Save so every active objective carries an actual (K22
  needs full actual coverage to enable Archive).
  Pin: tests/adapters-project-publish.test.ts
       'archival validator: not ready when actuals
       missing' (decides full-actual coverage gates
       Archive — the reason this step scores the rest,
       not the PASS line itself); exploratory — the live
       re-render prefill onto the slider's `value`
       attribute specifically ('shows latest actual with
       sign' does not decide this: its assertion,
       `html.includes('−10') || html.includes('-10')`,
       is unscoped over the whole blob — the U+2212 form
       renders only in `.slider-value`/the gauge tooltip,
       never in the ASCII `value="${actValue}"` attribute
       the slider itself uses, and the ASCII form is a
       tautology against the static `min="-100"` every
       slider carries regardless of any data; mutation-
       checked)
- [ ] **K22** The terminal action is `Archive`, not
  "Complete", and the terminal state is `archived`, not
  `completed` — there is no `completed` value in
  `PROJECT_STATES`. Click Archive; PASS if a confirmation
  dialog opens.
  Pin: tests/presenter-project-action-bar.test.ts
       'approved with full actuals: Archive enabled';
       exploratory — the live confirmation dialog
- [ ] **K23** Confirm the archive. PASS if status flips
  to `archived` and the action bar reflects the archived
  project.
  Pin: tests/adapters-project-publish.test.ts
       'postProjectArchival moves state to archived';
       exploratory — the live action-bar reflect

### K24–K26 — Projects list Projected Impact column

- [ ] **K24** Open Projects list; PASS if the Projected
  Impact column renders a value for each row — Employee
  Training Assistant (zero baselines, still reserved for
  K26) shows "—"; scored projects show a signed value.
  NOTE: the column header carries no visible text label
  (the "Projected Impact" name is not rendered in the
  header row), so identify the column by its
  position/content, not header text.
  Pin: tests/presenter-projects-list-column.test.ts
       'projected impact column renders for each
       project'; tests/presenter-projects-list-column.test.ts
       'missing score renders absent and sorts last';
       exploratory — the live header's absent text label
- [ ] **K25** Sort by Projected Impact descending; PASS
  if rows re-order accordingly (most-positive first).
  Pin: tests/presenter-projects-list-column.test.ts
       'applyProjectSortToggle orders by projected impact
       descending with no-score last'; exploratory — the
       live sort-control click and re-order
- [ ] **K26** Filter to `under_review` status + sort by
  Projected Impact descending. These rows render: the
  three seeded `under_review` projects — Workforce
  Capacity Forecasting (+79), Predictive Maintenance
  System (+1), and Employee Training Assistant (no
  baselines, "—") — plus AA22a's converted project
  where it is still `under_review`. PASS if the three
  seeded titles rank high-to-low in that order with
  Employee Training Assistant last, and the converted
  row sits wherever its own projected impact places it.
  That value comes from the baselines this walk dragged
  in AA22 and AA22a, so its slot varies by walk: on
  29 Sep it read +55, between Workforce Capacity
  Forecasting and Predictive Maintenance System. This
  is the "review queue ranked by impact" workflow we
  designed.
  Pin: tests/presenter-projects-list-column.test.ts
       'applyProjectSortToggle orders by projected impact
       descending with no-score last' (decides the
       descending-with-absent-last ordering mechanism);
       exploratory — the live filter-to-`under_review`,
       that these three seeded projects rank in this
       order (a seed-data fact, not a product covenant a
       unit test should pin), and where AA22a's converted
       row lands among them

### K27–K29 — Dashboard Impact + Aggregates

- [ ] **K27** Open dashboard; PASS if four surfaces
  render: three goal-gauge cards sharing one card
  shell, stacked in a narrow left column, and an
  Objectives box beside them filling the remaining width
  at matching height (card title "Objectives").
  Pin: tests/adapters-dashboard.test.ts
       'getDashboardGauges returns the three sibling
       gauges'; tests/adapters-dashboard.test.ts
       'getDashboardGauges marks Time and Cost as ratio';
       tests/adapters-dashboard.test.ts
       'getDashboardGauges marks Impact as bipolar';
       tests/presenter-dashboard-objective-aggregates.test.ts
       'card chassis matches Time/Cost/Impact pattern';
       tests/presenter-dashboard-objective-aggregates.test.ts
       'heading reads "Objectives"';
       tests/objectives-card-width.test.ts 'the
       Objectives card fills its grid column';
       exploratory — the live grid placement beside the
       three gauge cards
- [ ] **K28** Inspect the Impact gauge. PASS: one half
  circle fills to the current value on a track tinted bad
  below the baseline, on track around it, and good above
  it; a tick marks the baseline; the words under it name
  the baseline and say how far over or under it the value
  is.
  Pin: tests/adapters-dashboard-mock-seed.test.ts 'mock
       seed produces portfolio Impact baseline +50';
       tests/presenter-misc.test.ts 'GaugePresenter reads
       over the baseline as good when higher is better';
       'GaugePresenter fills the arc to the actual value on
       a scale a quarter past the larger'; exploratory —
       the painted zones and tick
- [ ] **K29** By this point Smart Inventory Optimization
  is `archived` (K23) and its Save button is gone — use
  Market Sentiment Analyzer instead (approved by AA24a
  earlier in this walk, baseline-scored, no actual yet).
  From another tab (same cookie jar), drag one of its
  actual sliders and Save, then activate the dashboard
  tab. PASS if the Objectives box updates within ~1
  second of the tab being shown (the read it makes when
  shown, or the ring its stream hears while shown,
  through `subscribeProjectScoreChanges`); the three
  gauge cards refresh only on full page load.
  The box paints each objective's MEAN over approved
  projects' latest actuals and adds one sparkline dot
  per save; read the dot count or the mean, never the
  score just saved.
  Pin: tests/adapters-project-scoring.test.ts 'a new
       actual on a newly approved project moves the
       objective aggregate and its trendline (K29)'
       (decides the mean and the trend point);
       tests/browser/dashboard-objectives.test.ts 'a
       Save in another same-jar tab adds a point to
       the dashboard Objectives box without a reload
       (K29)' (decides the cross-tab repaint);
       exploratory — the ~1 second

### K30 + K7 — Project history modal & temporal name resolution

K7 runs last, after K30, so it can name the SAME rename
K30 only describes.

- [ ] **K30** Open Smart Inventory Optimization's View
  history modal (archived since K23 — View history stays
  available once archived). PASS if:
  - Events render in chronological order
  - Each row shows date, event kind, objective name (as
    it was at the event's moment), and detail
  - The seed's original "Lower expenses" baseline (dated
    before K3's rename) still displays "Lower expenses";
    K20's live actual (dated after K3's rename) displays
    "Cut costs"
  - Baseline revisions appear as their own event rows
    (not collapsed)
  - Each "Objective revised" row dated after K3 reads
    exactly "Cut costs" (the seed's own first
    revision, dated before K3, reads "Lower
    expenses"); a smashed name there is K3's typing,
    stored verbatim — re-seed and re-drive K3, not
    FAIL
  Pin: tests/presenter-project-score-history.test.ts
       'merges all four streams chronologically';
       tests/presenter-project-score-history.test.ts
       'resolves historical objective name at each event'
       (decides the presenter places each score under the
       name correct for its own timestamp, GIVEN a
       resolver — the production resolver is inline,
       unexported glue in web-app/projects/project-panel.ts and
       carries no test of its own);
       tests/presenter-project-score-history.test.ts
       'revision event row shows the new objective
       name' (decides a revision row prints that
       revision's own name);
       exploratory — the live pre-/post-rename split on
       this specific project
- [ ] **K7** Reopen Smart Inventory Optimization's
  history modal (same as K30). PASS if events dated
  before K3's edit display the OLD objective name
  ("Lower expenses"), not "Cut costs" — decided directly,
  since K3 already ran earlier in this same document-order
  walk (no cross-agent wait). If K3's rename did not land
  (e.g., K3 itself FAILed as driven), mark K7 DEFERRED —
  its prerequisite did not produce what this case needs.
  Pin: tests/presenter-project-score-history.test.ts
       'resolves historical objective name at each event';
       exploratory — the live confirmation against K3's
       own edit

---

## R. Records

The open record shows four tabs: Attributes (shown
first), Instances, Bound flows, and Work orders. A case
that reads a section opens its tab.

- [ ] **R1** Sidebar shows a Records entry; click navigates
  to `records/`. PASS: under the active org (Stark, org 1)
  the list renders Customer Profile; Project Brief is
  seeded under org 2 and is correctly hidden here. The
  first listed record is open in the panel beside the
  list, its card outlined (`aria-current="true"`).
  Pin: exploratory — the sidebar entry, the live
       navigation, and the org-scoped list contents
- [ ] **R2** Click "Add record" (desktop) / "Add"
  (mobile) → navigates to a create page
  (`records/create.html`) with Name and Description
  fields (not a dialog). Type values, click "Create record".
  PASS: new Record appears at the bottom of the list and the
  app opens it on the Records page.
  Pin: tests/adapters-records.test.ts 'postRecordChange
       create writes the row and the initial state
       event'; tests/adapters-refresh-mutex.test.ts 'a
       boot refresh asked for Stark keeps Stark when a
       Wayne tab broadcasts' (decides the Records page
       boots in the organization the create wrote
       under, even when a same-jar tab in another
       organization refreshes during the navigation);
       tests/adapters-refresh-mutex.test.ts 'a 401
       recovery that adopts a Wayne peer token
       exchanges it back to Stark'; exploratory — the
       create page's fields, the live navigation, and
       the new card's position at the bottom of the
       list; tests/browser/records.test.ts 'creating a
       record opens it'
- [ ] **R3** Open Customer Profile. PASS: read mode
  shows name and description above the tabs; Attributes
  lists them by sort_order; Bound flows lists Customer
  Onboarding and Lead-to-Close; Work orders lists those
  using this record.
  Pin: tests/adapters-record-attributes.test.ts
       'getRecordAttributesByRecord returns rows in
       sortOrder ascending';
       tests/adapters-flow-records.test.ts
       'getFlowSummariesForRecord returns id and name
       for every flow bound to a record';
       tests/adapters-flow-records.test.ts
       'getWorkOrdersForRecord walks flow_records →
       flow_work_orders → work_orders correctly for a
       record bound to multiple flows';
       tests/mock-data-records.test.ts 'at least one
       seeded Record is bound to multiple flows via
       flow_records'; exploratory — the rendered
       read-mode layout
- [ ] **R4** Click Edit. PASS: edit mode renders name input,
  description textarea, and one editable row per attribute
  with name input, type picker, options textarea (for
  select-typed), and constraint editor.
  Pin: exploratory — the whole edit-mode form;
       `RecordDetailEditPresenter` carries no CLI test
       today
- [ ] **R5** Type a name into the pending-attribute input,
  then click "+ Add attribute". PASS: a row is appended with
  default type `text`; an empty-name click is a no-op.
  Pin: exploratory — the live add-attribute interaction
       and the empty-name no-op
- [ ] **R6** Change a text attribute to `select`. PASS: the
  options textarea appears; the constraint picker offers
  only kinds applicable to `select` (i.e. nothing in the
  toy).
  Pin: exploratory — the live type-change reveal and
       the constraint picker's filtered options
- [ ] **R6a** Add an attribute and change its type to
  `radio`. PASS: the type picker offers `radio` alongside
  text/number/select/date/checkbox, and selecting it
  reveals the same "Options (one per line)" textarea that
  `select` shows; `checkbox` and the scalar types show no
  options field.
  Pin: exploratory — the type picker's live options and
       the textarea reveal
- [ ] **R6b** Give a `select` or `radio` attribute zero
  options and click Save. PASS: the save is rejected — a
  "Failed to save Record" toast appears and the editor
  stays open, because the API validator requires at least
  one option for choice fields (the gate, not merely a
  disabled button). Add one or more options and Save;
  PASS: it persists and read mode shows the attribute's
  type.
  Pin: tests/validators.test.ts
       'validateRecordAttributeEntity rejects a select
       with zero options'; tests/validators.test.ts
       'validateRecordAttributeEntity rejects a radio
       with zero options'; exploratory — the toast text,
       the editor staying open, and the live persisted
       save
- [ ] **R7** Add a `regex` constraint on a text attribute,
  set the pattern. PASS: constraint row appears with the
  pattern editable; the picker no longer offers `regex`
  for that attribute (toy implementation may always offer
  it — accept).
  Pin: exploratory — the constraint editor's row and
       the picker's post-add filtering
- [ ] **R8** Open record edit. PASS: each
  `.record-attribute-edit-row` has no
  `.drag-handle`. Attribute drag-reorder is
  later work (TODO.md), not a driver limit.
  Do not score BLOCKED. Do not attempt a
  synthetic DataTransfer here.
  Pin: exploratory — the absence of a drag-handle on
       each attribute row
- [ ] **R9** Remove an attribute via its trash button.
  PASS: row removed from the editor; not persisted until
  Save.
  Pin: exploratory — the live remove interaction and
       the unsaved-editor state
- [ ] **R10** Click Save. PASS: returns to read mode; the
  list reflects the new attribute set and constraint
  summaries.
  Pin: tests/adapters-records.test.ts 'postRecordChange
       edit replaces removed attributes with new ones';
       tests/adapters-records.test.ts 'putRecord
       overwrites an existing row';
       tests/browser/records.test.ts 'saving in the panel
       renames the card'; exploratory — the
       live return to read mode and the rendered
       constraint summaries
- [ ] **R10a** Save a Record edit and watch the toast.
  PASS: exactly one "Record saved" toast appears — never
  a stack — and re-entrant saves are guarded (clicking
  Save repeatedly does not fire multiple saves or stack
  toasts). NOTE: the original 5-stacked-toast defect
  needed a slow save to open the race; the multi-attribute
  write is now a single batched table write, so the window
  is effectively closed and exercising the race
  deterministically may require artificially throttling
  storage.
  Pin: exploratory — the live toast count and the
       re-entrant-save guard
- [ ] **R11** Open a flow (Customer Onboarding). PASS: flow
  header shows `Record: Customer Profile` dropdown
  selected.
  Pin: tests/adapters-flow-records.test.ts 'putFlowRecord
       then getRecordForFlow round-trips the binding';
       exploratory — the painted header dropdown and its
       selection
- [ ] **R12** Open the Data Capture node panel. PASS: each
  ref row shows attribute name + Editable/Read-only picker
  + Required checkbox + remove (×) button; picker dropdown
  lists unreferenced attributes only.
  Pin: tests/presenter-misc.test.ts
       'buildAttributeRefRow renders name, mode,
       required, and remove (R12)';
       tests/presenter-misc.test.ts
       'buildAttributeRefRow disables controls
       when the flow is locked (R12)';
       tests/presenter-misc.test.ts
       'buildNodePanel picker lists only
       unreferenced attributes (R12)';
       exploratory — the live node-panel paint
- [ ] **R13** From workbox, open the gate-violation work
  order (`eOlNZpGQfmCdpSFWXGkzFQ`) at Data
  Capture, unbound. Opening inspects; it does not claim.
  PASS: current node is Data Capture; attribute inputs
  are disabled and empty — unbound, it
  has no instance to read; transition
  buttons are shown and disabled; there is no bind
  prompt (WB10b). The typed gate
  (`validateRecordTransition` on CURRENT-node refs) is
  the durable covenant; CLI pins it; constraint
  failures still surface via
  `WorkboxDetailPresenter.buildViolations` banner. WO01
  (`xqcXYHXBJJXcLkRYkRngKA`) is instance-bound, and so
  are the five other seeded work orders waiting at
  Data Capture or Review, each to an empty instance
  of its own — `eOlNZpGQfmCdpSFWXGkzFQ` alone
  stays unbound here (WO01's seeded Customer
  Profile instance, Acme, already has values
  set).
  Pin: tests/adapters-record-transitions.test.ts
       'validateRecordTransition returns a required
       violation when the CURRENT node has a required
       attribute with no stored value';
       tests/presenter-workbox-detail.test.ts
       'buildViolations names each failed attribute,
       phrasing range bounds by attribute type';
       tests/mock-data-records.test.ts 'the
       gate-violation work order has a current node
       with at least one required attribute with a
       null stored value';
       tests/mock-data-records.test.ts 'seeded work
       orders are created before their flow's record
       join, so the gate-violation work order stays
       unbound';
       tests/mock-data-work-order-bindings.test.ts
       'every seeded work order waiting at a step that
       takes values is bound, but the gate-violation
       work order'; exploratory — the work order
       box's disabled inputs; no bind prompt
- [ ] **R14** Create a work order on Customer
  Onboarding from the Workbox. The create binds a
  fresh, empty Customer Profile instance and
  birth-claims. The work order box has no instance
  picker; do not invent one. In the box, claimed by me
  at Data Capture, fill Company Name + Contact Email and click
  submit. PASS: transition succeeds; work order
  advances to Review (does NOT demand Reviewer Notes
  — that is current-node only when leaving Review).
  `eOlNZpGQfmCdpSFWXGkzFQ` stays unbound: a
  value-bearing transition on an unbound work order
  is refused with 400 (`ValidationError` →
  `HTTP_BAD_REQUEST`), not 409; 409 is rebind.
  Pin: tests/adapters-record-transitions.test.ts
       'validateRecordTransition does not require
       TARGET-node attributes when the current node is
       clean';
       tests/api-work-orders-create-instance.test.ts
       'a create carrying the instance is born bound
       and submits';
       tests/api-work-order-transition-instance.test.ts
       'value-bearing on UNBOUND WO → 400';
       exploratory — the live create, fill, and submit
- [ ] **R14a** When a node references a `radio`-typed
  Record attribute, the workbox's work order box renders
  it as a radio group — one `<input type="radio">` per
  option, all sharing the attribute name so only one is
  selectable — rather than a dropdown; selecting an option
  and transitioning records that value. NOTE: seeded mock
  data predates `radio`, so add a radio attribute,
  reference it Editable on a working node, and create a
  work order to exercise this.
  Pin: tests/presenter-workbox-detail.test.ts
       'buildAttributeInputHtml renders a radio group
       with one collectable input per option';
       exploratory — the live selection and the
       transition that records the value
- [ ] **R15** Open the R2-created Record — never
  Customer Profile (R16–R20 read it).
  Click Archive; confirm in the house dialog
  (`data-dialog-open="confirm-archive"`). PASS: a
  "Record archived" toast appears, the header badge
  reads Archived, and the Archive button is gone. On
  `records/` the card reads Archived, an Archived
  chip appears beside Active, and toggling the
  Active chip hides the card. Each chip is a switch
  of its own: pressing Archived beside Active lists
  both cards with both chips pressed, pressing
  Active again leaves Archived alone pressed and the
  card alone listed, and releasing Archived lists
  every record with no chip pressed. There are no
  numeric counts on the chips.
  Pin: tests/presenter-record-detail.test.ts 'an
       archived record hides Archive and reads
       Archived'; tests/adapters-records.test.ts
       'postRecordStateChange records a new event
       without changing non-lifecycle entity fields
       on GET'; tests/browser/records.test.ts 'a record
       is archived from the panel' (the toast, the badge,
       and the button gone); tests/browser/records.test.ts
       'the Active and Archived chips each switch on
       their own (R15)' (the chips' presses and the
       cards each leaves listed); exploratory — the
       records/ card and chip rendering
- [ ] **R16** Open Customer Profile. PASS: the
  Instances tab lists at least one
  instance (id + readable values) and a "New instance"
  control. The genesis Company Name is "Acme Corp";
  WB19a may have renamed it to "Walk Co B". Either
  name is this walk's instance, not a missing seed.
  Five more seeded instances hold no values yet: each
  belongs to a seeded work order waiting at a step.
  The empty "No instances yet" state is a
  real UI branch the CLI pin below decides; Customer
  Profile is never empty on this seed, so the
  explorer will not see it live.
  Pin: tests/presenter-record-instances.test.ts
       'empty instances section shows empty state';
       tests/presenter-record-instances.test.ts
       'list renders instance id and projected
       values'; exploratory — the live section's
       rendering on Customer Profile
- [ ] **R17** Click "New instance". PASS: an identifier is
  minted, PATCH creates an empty instance (201, etag
  consumed; the adapter is `putRecordInstance`, the wire
  verb is PATCH), and the section enters edit mode with
  writable attribute inputs (readable non-writable
  attributes render read-only; unreadable omitted).
  Pin: tests/adapters-record-instances.test.ts 'instance
       create → list → patch → 412 → retry → delete →
       history'; tests/presenter-record-instances.test.ts
       'edit form: writable input, readonly text,
       unreadable omitted' (the writable/readonly
       halves); tests/presenter-record-instances.test.ts
       'projectInstanceFields drops unreadable and
       marks write vs read' (the omission itself — the
       edit-form test's own "unreadable omitted"
       assertion never supplies an unreadable field, so
       it cannot fail); exploratory — the live click
       and the minted identifier
- [ ] **R18** Fill a writable field and click Save. PASS:
  `patchRecordInstance` succeeds with the held etag; the
  section returns to list mode and the new value appears.
  Pin: tests/adapters-record-instances.test.ts 'instance
       create → list → patch → 412 → retry → delete →
       history'; exploratory — the live return to list
       mode and the rendered new value
- [ ] **R19** Concurrent-tab 412 recovery: open the same
  instance editor in two tabs; save a different value in
  tab B; then save in tab A. PASS: tab A surfaces "This
  instance changed underneath you — values refreshed;
  re-apply your edit", re-GETs fresh values + etag, and
  stays in edit so the operator can re-apply.
  Pin: tests/adapters-record-instances.test.ts 'instance
       create → list → patch → 412 → retry → delete →
       history'; tests/presenter-record-instances.test.ts
       'edit form surfaces 412 conflict notice' (decides
       that a supplied notice renders with warning tone
       while staying in edit — the test hardcodes its
       own literal rather than importing
       `INSTANCE_CONFLICT_NOTICE`, so it does not decide
       the exact wording); exploratory — the live
       two-tab race, the re-apply flow, and the notice's
       exact production text
- [ ] **R20** Click Delete on an instance; confirm in the
  house dialog (`data-dialog-open` /
  `confirm-delete-instance`). PASS: instance disappears
  from the list; reopening the address is not available
  (spent id).
  Pin: tests/adapters-record-instances.test.ts 'instance
       create → list → patch → 412 → retry → delete →
       history'; tests/browser/records.test.ts 'an
       instance is saved and deleted in the panel';
       exploratory — the live confirm dialog and the
       list's removal
- [ ] **R21** ACL projection (member vs admin). The New
  instance form's per-attribute access
  (`data-access="writable"` / `"readonly"` / omitted)
  follows each attribute's `read_roles`/`write_roles`,
  with admin bypassing both. Default half (Customer
  Profile, Stark — every attribute keeps the default
  `['member','admin']` ACL): as the demo admin, click New
  instance on Customer Profile — every field renders
  `data-access="writable"`; sign in as Sarah Chen
  (`seed-data+sarah.chen@fusionangle.com`, a Stark member) and open New
  instance — every field still renders
  `data-access="writable"`. Restricted half (Project
  Brief, Wayne — the seed sets Priority to
  `read_roles: ['admin']` / `write_roles: ['admin']` and
  Approved to `write_roles: ['admin']`): as the demo
  admin switched to Wayne Enterprises, click New instance
  on Project Brief — every field, Priority and Approved
  included, renders `data-access="writable"` (admin
  bypass); sign in as Mike Thompson
  (`seed-data+mike.thompson@fusionangle.com`, a Wayne-only member) and
  open New instance on Project Brief — Approved renders
  `data-access="readonly"`, Priority is ABSENT from the
  form, and Project Name / Description stay writable.
  If the Wayne halves are not driven, BLOCKED
  naming throttle or time. Do not FAIL a half
  that was not opened.
  Setting an ACL remains `PUT …/attributes/:id` only — no
  UI reaches it; the seed, not the walk, produced the
  restricted state (TODO.md names the ACL-editing UI).
  Pin: tests/presenter-record-instances.test.ts
       'projectInstanceFields drops unreadable and
       marks write vs read';
       tests/presenter-record-instances.test.ts
       'projectInstanceFields: admin bypasses ACL';
       tests/mock-data-records.test.ts 'Project Brief
       Priority and Approved carry the restricted seed
       ACLs; the rest keep the default' (decides the
       seeded ACL world this case walks);
       tests/adapters-record-attributes.test.ts
       'getRecordAttributesByRecord maps storage rows
       to the camelCase domain shape'; exploratory —
       the live four-way comparison across the two
       record types and the two sign-ins
- [ ] **R22** Save a new instance, then open it in two
  tabs and edit it in both: change one field in the
  first tab and save, then change a different field
  in the second and save. PASS: the first save
  answers 200 and the list shows its edit over the
  stored values; the second tab, still in edit (a ring
  reloads only a reading page), saves
  to 412, stays in edit, and refreshes every field to
  the stored values with the "This instance changed
  underneath you — values refreshed; re-apply your
  edit" notice and a warning toast. The second tab's
  edit is not merged in: the form sends every
  non-empty writable value, and a stale tag never
  rebases onto a newer head.
  Pin: tests/api-instances-patch.test.ts 'two
       writers, same If-Match → first 200, second
       412'; tests/api-instances-patch.test.ts 'R9:
       stale formed pair after head advance → 412 (no
       silent rebase onto newer head)';
       tests/api-instances-patch.test.ts 'PATCH stale
       If-Match → 412; re-GET + retry → 200';
       tests/presenter-record-instances.test.ts 'edit
       form surfaces 412 conflict notice';
       exploratory — the two live tabs, the re-GET
       repaint, and the toast

- [ ] **R23 — One page.** Click another record's card.
  PASS: the panel holds that record, its card is the one
  outlined, the address gains `?id=<id>` beside
  `organization=`, and the page does not navigate. Reload.
  PASS: the same record opens. Cmd/Ctrl-click a card's
  title. PASS: a new tab opens the Records page on it.
  Arrive by a work order's Instance badge
  (`?id=<id>&instance=<id>`) and click another card.
  PASS: `instance` leaves the address.
  Load `?id=` naming no record. PASS: the panel reads
  "Something went wrong" with Try Again, the list stays,
  and no card is outlined.
  With no record, "No Records Yet" has the page's width
  and there is no panel; Stark is never empty on this
  seed, so the pin alone decides that.
  Pin: tests/browser/records.test.ts 'the records page
       opens the first record beside the list';
       tests/browser/records.test.ts 'picking a record
       fills the panel and names it in the address';
       tests/item-address.test.ts 'opening names the item
       beside the organization'; tests/item-address.test.ts
       'naming another record drops the linked instance';
       tests/browser/records.test.ts 'with no records the
       empty state takes the page';
       tests/browser/records.test.ts 'a card's title links
       to the Records page with its id' (decides where the
       link leads); tests/browser/records.test.ts 'an
       unknown record id fails in the panel beside the
       list'; exploratory — the modified click's new tab
- [ ] **R24 — An open form keeps its record.** Press
  Edit, then click another record's card. PASS: a toast
  reads "Save or cancel your changes first" and the form
  stays with its typed values. Cancel, then click the
  card. PASS: it opens. The same holds while an instance
  is being edited. A record picked while New instance is
  still writing opens with no failure toast; the walk
  cannot hold that write open, so its pin alone decides
  it.
  Pin: tests/browser/records.test.ts 'an open record form
       keeps its record'; tests/browser/records.test.ts
       'after switching records one press adds one
       attribute'; tests/browser/records.test.ts 'an open
       instance form keeps its record';
       tests/browser/records.test.ts 'picking a record
       while an instance is created reports no failure';
       exploratory — the pick after Cancel
- [ ] **R25 — Heading and widths.** At 1280×500 scroll
  the panel. PASS: the record's name, state, and buttons
  stay put. At 1024, 900, and 320 pixels wide, reading
  and editing, nothing scrolls sideways; below 1024 the
  list sits above the record, and there picking a card
  scrolls to the record, clear of the page's header, at
  900 wide as on a phone.
  Press Edit with the sidebar collapsed at 1152 wide, and
  on a phone. PASS: each attribute's editor stacks its
  fields two to a row. Collapsed at 900 and 1440 wide,
  PASS: each editor lies on one row. With the sidebar
  open it stacks at every width.
  No window reaches 320 wide or a phone's 375: for each
  of those alone set `Emulation.setDeviceMetricsOverride`
  to that width by 800 with `deviceScaleFactor: 1`,
  `mobile: false` at 320 and `mobile: true` on the phone,
  as their pins do, and send
  `Emulation.clearDeviceMetricsOverride` before you size
  the window for any other width. End the case with no
  override.
  Pin: tests/browser/records.test.ts 'the record heading
       stays while the panel scrolls';
       tests/browser/records.test.ts 'the records page
       fits a 1024px viewport', 'the records page fits a
       900px viewport', and 'the records page fits a 320px
       viewport'; tests/browser/records.test.ts 'on a
       phone picking a card scrolls to its record';
       tests/browser/records.test.ts 'under the list
       picking a card scrolls to its record';
       tests/browser/records.test.ts 'an attribute's
       editor stacks in a narrow panel beside the list',
       'an attribute's editor stacks on a phone', 'an
       attribute's editor keeps one row in a wide panel'
       (1440 wide), and 'with the sidebar open an
       attribute's editor stacks in a wide panel' (1440
       wide); exploratory — the list above the record
       below 1024, and the editor at 900 collapsed

- [ ] **R26 — Arrow keys.** Click a card, then press
  Down and Up. PASS: focus and the open record move one
  card at a time and stop at either end. Press Edit,
  focus a card, and press Down. PASS: focus moves and the
  form stays. Below 1024 wide, where the list sits above
  the record, the arrows move focus only, and Enter opens
  the focused card.
  Focus a card's reorder handle and press Down. PASS: the
  card moves down one slot and the open record stays.
  With focus on a card, change a record in another tab.
  PASS: the list repaints and focus stays on that card.
  Pin: tests/browser/records.test.ts 'the arrow keys walk
       the cards and open them';
       tests/browser/records.test.ts 'the arrow keys leave
       an open form alone'; tests/browser/records.test.ts
       'the arrow keys on a reorder handle move its card
       and open nothing'; tests/browser/records.test.ts
       'on a phone the arrow keys move focus only';
       tests/browser/records.test.ts 'under the list the
       arrow keys move focus only';
       tests/browser/records.test.ts 'a list repaint keeps
       focus on its card'
- [ ] **R27 — Search.** Type part of a record's name in
  "Search records…". PASS: the list narrows to the
  matches and the open record stays open; the reorder
  handles hide until the box is cleared.
  Pin: tests/search-match.test.ts 'rankedBySearch keeps
       hits, fewest edits first' (the ranking);
       exploratory — the live box and the handles
- [ ] **R28 — Select several.** Shift-click a range of
  records. PASS: a bar offers Move to top, Move to bottom,
  and Clear (no moves while a search or state pill
  narrows the list). Move them to the bottom. PASS: they
  move and the order survives a reload.
  Pin: exploratory — the live bar and move


## J. Teardown

J1–J3 are the master's: `## The walk` step 5 runs
them after K8, once the explorer has returned.

- [ ] **J1** Stop the live `./bin/deploy` task (K8's
  restore, or A3's when K8 did not run) with the
  harness-native task stop. No shell signal of any
  kind. PASS: the harness reports the task stopped,
  not already-exited; its output ends with
  `Terminated: 15`, then server, postgres, and
  network `Removed`. Already-exited is FAIL, and its
  cause is a detached launch (A3). Sandbox EPERM on
  the stop is FAIL if the harness stop itself
  fails; do not score BLOCKED.
  Pin: exploratory — the live task actually
       terminating under the harness stop
- [ ] **J2** After J1 PASS, verify there is no
  leftover compose project and no `.env`.
  There is no temp bundle — there is no host
  `--no-zip` dir. PASS: no leftover compose
  project, no `.env`. DEFERRED when J1 is not PASS:
  the master tears the stack down out of band and
  records that in J1's FAIL detail. J2 is never
  scored against a hand teardown.
  Pin: exploratory — no leftover compose
       project and no `.env` after teardown
- [ ] **J3** Verify the ZIP file remains on
  `~/Desktop` for archival. PASS:
  `fusion-angle-<short SHA>.zip` exists.
  Pin: exploratory — the ZIP file's presence on disk

## SV. Server (Deno + Postgres)

This is the default origin, not a second ceremony —
A3 **is** SV1, on the same deploy process every other
section already walked. B15 / B18 / B19 / B23 pin the
same cookie-session covenants on this process.

Operator prerequisites:

- A3 is deploy; the explorer skips SV1 and does not
  re-seed.
- Credentials print once on **stdout**, never HTTP.

The bell: the backend emits
`pg_notify('fa_events', …)` inside the write
transaction, the server holds one LISTEN connection,
and every shown, signed-in tab holds a notification
stream rung for its identity and its organization. A
write therefore repaints a shown page in any tab or
browser context with no navigation, and a hidden tab
reads once when it is shown (SV8b, SV10). A page that
stays stale once shown, until it navigates, is
**FAIL**.

### Browser against the real server

- [ ] **SV1** Satisfied by A3 — do not re-run.
  PASS if A3 passed (listen + stdout seed reveal).
  Pin: tests/pg-seed.test.ts 'mock-data seed
       prints every human sign-in' (the same event
       A3 cites); exploratory — confirming A3
       already passed
- [ ] **SV2** Open `http://localhost:8080/auth/index.html`
  (or follow the unsigned root hop to landing,
  then Sign In). Sign in as `seed-data+tony.stark@fusionangle.com`
  with the password B36 set. PASS: the dashboard
  loads from this Deno origin — pages and API are
  one process.
  Pin: tests/browser/sign-in.test.ts 'sign-in
       lands on the dashboard as the seeded
       admin'; exploratory — the one-process
       nature of pages plus API sharing this origin
- [ ] **SV3** After SV2, inspect DevTools. PASS:
  Application → Cookies shows `refresh_token` as
  HttpOnly, `Path=/api/authentication`,
  `SameSite=Strict`, `Secure` (always, including
  `http://localhost` and `http://127.0.0.1`);
  `localStorage` has no `fusion-angle:authorization`
  key and no `refresh_token`; the sign-in token
  response JSON carries `token_type` and
  `expires_in` and neither `access_token` nor
  `refresh_token`; the access token rides the
  `Authentication-Info` response header as
  `access_token="…"`. Access is memory-only;
  refresh is the cookie.
  Pin: tests/api-authentication-token.test.ts 'token
       JSON has no refresh_token; Set-Cookie is
       HttpOnly' (also decides the JSON carries no
       `access_token` and `Authentication-Info`
       does); exploratory — the `Secure`
       attribute over plain `http://`, and the
       DevTools `localStorage` inspection
- [ ] **SV4** On the signed-in dashboard, reload
  (Cmd-R). PASS: stays authenticated — no bounce
  to `auth`. Boot cookie-refreshes via
  `POST /api/authentication/token`
  (`grant_type=refresh`, `credentials: 'same-origin'`).
  Pin: tests/api-authentication-token.test.ts
       'refresh grant rotates from the Cookie, not
       the body'; exploratory — the live reload
       staying authenticated; `bootAuthGate`'s
       cookie-session branch carries no CLI test
       today

### Two identities, one database, one origin

Both SV6 and SV7 need two identities signed in at
once, not two tabs of one identity. A second
cookie jar is CDP `Target.createBrowserContext`,
then `Target.createTarget` with that
`browserContextId` and `Target.attachToTarget`
(`flatten: true`) — the same sequence Layer 2
`tests/browser/fixtures.ts` `newPage()` uses
against one Chrome. `new_tab()` shares the
default jar (that is SV8, not this section). One
Chrome is the setup, not a BLOCKED reason.
BLOCKED only if `createBrowserContext` itself
fails; an honest BLOCKED costs nothing. SV7 then
DEFERRED on SV6.

- [ ] **SV6** Two browser contexts against the one
  crank origin (two cookie jars, one Chrome, one
  Postgres). Mint context B with
  `Target.createBrowserContext` (do not
  `new_tab()`). In context A, sign in as
  `seed-data+tony.stark@fusionangle.com`. In context B, sign in as
  `seed-data+sarah.chen@fusionangle.com` (stdout password; Sarah
  is Stark, same organization as the admin). PASS:
  both dashboards load; the sidebar member chips
  name different people; one Postgres, two
  sessions. Proof that B is a fresh jar: before
  B signs in, a gated URL on B bounces to `auth`
  even while A is signed in.
  Pin: tests/browser/two-jars.test.ts 'two contexts
       hold two identities on one origin';
       exploratory — the live two-context sign-in
       and the painted chip names
- [ ] **SV7** Continuing SV6's two contexts: in
  context A, create an idea with a unique title
  (Ideas → Create idea → required fields → Submit
  Idea). In context B, navigate to `ideas/` (or
  reload if already there). PASS: Sarah's list
  includes A's new idea — two identities, one
  database. If SV6 did not produce a second jar,
  DEFERRED on SV6, not FAIL. Two tabs of one jar
  is the wrong setup: one identity in both proves
  nothing about two identities sharing the
  database (that jar's repaint is SV8b).
  Pin: tests/browser/two-jars.test.ts 'two contexts
       hold two identities on one origin';
       exploratory — the live UI-driven create, as
       opposed to the pin's direct write

### Two tabs share the refresh cookie

Same origin, same browser context — one cookie jar,
two tabs — is ordinary explorer driving; no BLOCKED
applies here.

- [ ] **SV8** Same signed-in session, two tabs of
  the one browser context (they share its cookie).
  In tab A, stay signed in. Open
  `dashboard/index.html` in a new tab B of that
  context. PASS: tab B stays authenticated with no
  second sign-in — both tabs share the
  `refresh_token` cookie; boot cookie-refreshes.
  Pin: tests/browser/two-jars.test.ts 'two tabs
       share the cookie; sign-out in one bounces
       the other'; exploratory — the live open and
       the painted chip in tab B
- [ ] **SV8b** Two tabs of the one browser context,
  both on `ideas/`. Create an idea in tab A, then
  activate tab B. PASS: tab B's list gains the card
  without a reload as it is shown: hidden, it held no
  stream, and shown, it reads once.
  Pin: tests/browser/live-updates.test.ts 'a hidden
       tab holds no stream; shown, it repaints'
       (decides a hidden tab hears nothing and
       repaints once shown);
       tests/browser/ideas.test.ts 'another tab's
       write leaves an open edit form as typed'
       (decides a populated list gains the new card
       when a write behind the page rings it —
       `onIdeasLoaded`'s populated-list subscription,
       `web-app/ideas/index.ts`'s direct
       `subscribeIdeaChanges` call);
       tests/ideas-empty-subscribe.test.ts 'an empty
       initial ideas load still subscribes to idea
       changes' (decides the empty-list re-init
       branch; neither branch's test covers the
       other); exploratory — a second tab's own
       create, read as the tab is shown
- [ ] **SV9** In tab A, click Sign out. In tab B,
  navigate (sidebar click or reload). PASS: tab B
  lands on `auth` — logout cleared the shared
  cookie (`Set-Cookie` `Max-Age=0`); boot refresh
  cannot mint. (An already-painted tab B may still
  hold a live access token in memory until that
  navigation — that is the access-TTL covenant, not
  a failed cookie clear.)
  The stamp is the identity's, not the jar's: a second
  cookie jar signed in as the same identity is refused at
  its next refresh too. A jar that still holds a live
  access token keeps it until that refresh or the token's
  expiry.
  Pin: tests/browser/two-jars.test.ts 'two tabs
       share the cookie; sign-out in one bounces
       the other';
       tests/api-token-exchange-revocation.test.ts 'a
       sign-out in one jar refuses the same
       identity's refresh in another' (decides a
       second jar's refresh is refused by the
       identity's stamp);
       tests/api-token-gate.test.ts 'a
       logout-everywhere does not kill a live access
       token' (decides a live access token is still
       admitted to a read after the identity's stamp);
       exploratory — the live
       in-memory-access-token nuance before
       navigation

### Another identity's write

SV8b showed one identity's write reaching another tab
of its own jar. This case shows another identity's
write reaching a page in a separate browser context,
as SV6/SV7 set it up. Mint the second jar the same
way as SV6 (`Target.createBrowserContext`). BLOCKED
only if that call fails, not because the daemon is
"one Chrome". A case driven as two tabs of one jar is
one identity, not two — that is BLOCKED targeting,
not FAIL.

- [ ] **SV10** Context B (Sarah Chen, from SV6/SV7)
  is still signed in and already sitting on
  `ideas/` — do not reload it. Context A was signed
  out in SV9; re-sign it as `seed-data+tony.stark@fusionangle.com`
  first (or open two fresh contexts if neither
  survived). In context A, create a distinctly
  titled idea, then activate context B's tab and
  confirm `document.visibilityState === 'visible'`.
  PASS: B's open list gains the new card without a
  navigation or reload, within about a second of B
  being shown. A list that gains it only after B
  navigates or reloads is **FAIL**. If SV6 did not
  produce a second jar, DEFERRED on SV6.
  Pin: tests/browser/live-updates.test.ts 'a write
       behind a page repaints it with no navigation'
       (decides another identity's write repaints a
       shown page with no navigation);
       tests/browser/live-updates.test.ts 'a hidden
       tab holds no stream; shown, it repaints'
       (decides the read once shown); exploratory —
       the live two-context create, as opposed to the
       pins' direct write

---

## Summary Format

The run produces a single conversational summary in the
following format. This is the contract `## The walk`
references. The doc itself is NOT mutated by the run.

```
# Test Plan Run — <ISO-8601 timestamp, Zulu>

Build SHA: <git rev-parse --short HEAD>  (clean)
Rig: RIG viewport clean | <each RIG override left or RIG window left line>

## Automated (AT)
- AT1 deno check: PASS (0 diagnostics)
- AT2 ./bin/test: PASS (N/N, 0 fail, Xs)
- AT3 ./bin/test validate: PASS (lint clean)
- AT4 ./bin/test postgres: PASS (0 fail)
- AT5 ./bin/test browser: PASS (0 fail)

## Manual Browser Regression
Total: <N> cases — PASS X · FAIL Y · BLOCKED Z · DEFERRED D · DRIFT R

| Section | Cases | Pass | Fail | Blocked | Deferred | Drift |
|---------|------:|-----:|-----:|--------:|---------:|------:|
| AT | 5 | | | | | |
| A | 5 | | | | | |
| AA | 46 | | | | | |
| B | 30 | | | | | |
| C | 9 | | | | | |
| D | 45 | | | | | |
| E | 18 | | | | | |
| F | 76 | | | | | |
| F2 | 52 | | | | | |
| FS | 9 | | | | | |
| G | 42 | | | | | |
| H | 2 | | | | | |
| I | 27 | | | | | |
| K | 30 (skip K8) | | | | | |
| R | 32 | | | | | |
| SV | 9 (A3=SV1) | | | | | |
| K8 | 1 | | | | | |
| J | 3 | | | | | |

## BLOCKED detail
- <case ID>: <the reason outside the product> | (none)

## FAIL detail
(none) | <case ID>: <one-line symptom>

Mitigation specs:
- <path> | (none)

## Drift Candidates
| Case | Symptom | Likely cause |
|------|---------|--------------|
(none) | ... | ...
```

The summary reports counts after the checkpoint is
complete. FAIL rows become stubs; there is no
arithmetic to satisfy and no run is "fully green".
`BLOCKED` names an attempted driver or environment
limit; `DRIFT` names a document that must change.
Neither is a regression, and neither blocks. An
unlisted case is not BLOCKED — it is unfinished.

### Mitigation specs

After the walk, one markdown file per FAIL cluster under
`docs/superpowers/test-plan-mitigations/`. Product design
specs stay in `docs/superpowers/specs/`. Do not create the
directory until the first cluster exists. The master lists
paths in the summary. Dated stubs stay frozen. Implementing
those specs is tracked in `TODO.md`.

File name:
`YYYY-MM-DD-{section}-{first-case}.md`

```
# TEST-PLAN mitigation — {section}

- Section: {id}
- Cases: {comma-separated ids}
- Pin: {the case's Pin clause, copied}
- Expected: {from the case PASS line}
- Observed: {explorer note}
- Suspected layer:
  UI | adapter | API | seed | driver | doc
- Reproduced by:
  tests/{file}.test.ts '{test name}' red at {SHA}
  | not reproduced — {driver or environment reason}
  | doc — {the DRIFT correction}
```

**A product commit may cite a stub only when
`Reproduced by` names a red test.** The test sits at the
lowest layer that can express the covenant — a reducer,
presenter, or adapter pin at Layer 1, a CDP test at
Layer 2.
