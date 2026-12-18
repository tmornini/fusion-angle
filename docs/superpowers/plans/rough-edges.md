# Rough edges Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A live change never disturbs the person working; a member save that
lands in half says so; no page scrolls sideways on a phone; every seeded
address is one the product owns.

**Architecture:** `RingReader` tells a held read from a held paint, and
`repaintInPlace` paints without moving scroll or focus. Six panels hand the
reader what they hold. The other parts are local: words, stylesheets, and one
address function.

**Tech Stack:** Deno, TypeScript under `deno.json`, `@std/assert`, the
memory adapter, Chrome over CDP for `tests/browser/`.

**Spec:** `docs/superpowers/specs/rough-edges-design.md`. Its decisions are
made; do not reopen them.

**All of the code is in this file and has run.** The tasks are the first part.
`# The code` after them holds one patch for each task's tests and one for its
change. The conductor need not read the patches; coders and reviewers do.

## How to conduct it

Everything runs in `/Users/tmornini/code/fusion-angle/.worktrees/rough-edges`,
branch `rough-edges`, on master `573bd1363`. Nobody creates a worktree,
passes the Agent tool `isolation`, merges, pushes, stashes, or runs
`./bin/deploy` or `./bin/render-*` in any form.

The **conductor** alone commits, runs suites, and squashes. A **coder**
applies its task's patches, checks them against the spec, and runs its Layer 1
files. A **reviewer** is an agent that wrote none of the task.

One wave at a time:

- [ ] 1. Each coder applies its tests and stops. Coders of a wave work at
  the same time, since their files do not meet.
- [ ] 2. The conductor runs the wave's test files once and keeps the output.
  Every test under **Red** fails, for what the spec's Problem says of it.
  Every test under **Guards** passes.
- [ ] 3. Each coder applies its code and runs its Layer 1 files and
  `deno check`. Nobody runs Chrome yet: the browser files bundle the whole
  working tree, so a half-applied change breaks another's run.
- [ ] 4. When all have stopped, the conductor runs the wave's browser files.
  All pass.
- [ ] 5. The conductor commits each task by path, one at a time, each after
  `./bin/test validate --syntax`. A feature's first commit carries its final
  subject; the rest use `git commit --fixup=<that sha>`.
- [ ] 6. A reviewer reads each task. What it finds is fixed, fixed up, and
  read again until it approves.

A patch is applied by its name:

```bash
patch_of() {
    awk -v open="\`\`\`diff $1" \
        '$0 == open { on = 1; next } on && $0 == "```" { exit } on' \
        docs/superpowers/plans/rough-edges.md
}
patch_of A2-tests | git apply
```

This plan was carried out on a clone, wave by wave, with these commands: each
test was red and green where its task says. The patches of one wave apply in
any order. Where the code and the spec
disagree, the coder stops and says so; a test is never weakened to pass.

### What runs where

- In the sandbox, first `export DENO_DIR="$TMPDIR/deno-dir"` and
  `export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"`.
- Chrome, Docker, and `npm:postgres` fail inside the sandbox, and so does
  every `git commit` in this worktree. `./bin/test validate --syntax` needs
  `npm:postgres`. The conductor runs all of these with the sandbox disabled
  and `DENO_DIR` unset.
- A full suite runs only while port 5432 is free and no other suite runs.
- **`tests/mail-provider.test.ts` is red at random, on master too:** 4 of 12
  runs of it alone, on an untouched copy of `573bd1363`. Its sender gives up
  after 50 real milliseconds (`:42`), and a busy machine takes longer to
  answer. This unit does not touch it. Where it alone is red, run the gate
  again.

One Layer 1 file runs with the command in AGENTS.md, "That is the edit loop".
One browser file runs with this script, kept in `$TMPDIR` and never
committed:

```bash
#!/bin/bash
# usage: browser-one.sh tests/browser/NAME.test.ts ...
set -euo pipefail
cd /Users/tmornini/code/fusion-angle/.worktrees/rough-edges
export FA_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
export FA_JWT_HMAC_SIGNING_KEY=test-hmac-signing-key
RUN="$(mktemp -d "$TMPDIR/rough-edges.XXXXXX")"
trap 'rm -rf "$RUN"' EXIT
source bin/build-lib
bundle_client "$RUN/site" > /dev/null
export FA_STATIC_ROOT="$RUN/site"
mkdir "$RUN/tmp"
TMPDIR="$RUN/tmp" TZ=UTC deno test --frozen --no-check \
    --sanitize-resources --allow-env --allow-read --allow-write \
    --allow-net --allow-run --preload ./tests/hmac-test-key.ts \
    --preload ./tests/local-storage-stub.ts \
    --preload ./tests/worker-name-prefix.ts "$@"
```

### Every dispatch prompt begins

```text
Go to Medium Church!

You are the CODER | REVIEWER of one task of
docs/superpowers/plans/rough-edges.md in
/Users/tmornini/code/fusion-angle/.worktrees/rough-edges. Read the spec it
names, "How to conduct it", your task, and your task's patches. Do not
commit, stash, create a worktree, dispatch agents, or run any ./bin/test
form. A reviewer edits nothing.

Local patterns: 78 characters a line outside .md; 4-space indent; no inline
styles; presenters return SafeHtml; indexed access may be undefined; prose
says "organization admin" or "operator", never bare "admin"; `grant` is a
verb. Comments say what is true now, not what changed.
Commandments: Uniformity (one reader, one repaint helper, no page's own
copy); tests first, seen red.
Abominations this risks: a test weakened to pass; a swallowed failure; code
nobody asked for.

Report: files changed, each test's red or green output, and anything in the
plan that the code or the spec contradicts.
```

## The graph

```text
wave 0   A0 reader, helper      A1 words for 412      M main column
               |                        |                   |
wave 1   A2 ideas     A3 projects       |                C1 phones
         A4 records   A5 flows          |                   |
         A6 organization  A7 members    |                   |
         A8 identities     |            |                   |
                           +------+-----+                   |
wave 2                        B1 member save            D1 addresses
wave 3   documents, one after another: A9, C2, B2, D2
last     squash, gates
```

A2 to A8 need A0. B1 needs A1 and A7. C1 needs M. D1 needs C1, because its
longer addresses overflow the members page without it. Tasks of one wave
share no file.

| Feature commit, in final order | Tasks |
|---|---|
| `Hold a ring while the person works` | A0 to A9 |
| `Let the main column shrink below its content` | M |
| `Fit every page to a phone` | C1, C2 |
| `Say which half of a member save landed` | B1, B2 |
| `Give seeded people an address we own` | D1, D2 |

Commit in that order within a wave too, and no commit ever has to be moved by
hand: the squash was rehearsed, and gave these five with no conflict.

**Agents.** Coders: `coder` for every task, since the code is here. Reviewers:
`planner` for each task, and `architect` for the whole branch at the end.

---

## Wave 0

### A0: the reader, the helper, and their two first callers

**Files:** `web-app/app/ring-reader.ts` (new), `web-app/app/card-picker.ts`,
`web-app/app/dialog.ts`, `web-app/flows/stats.ts`,
`web-app/workbox/work-order-box.ts`; `tests/ring-reader.test.ts` (new),
`tests/card-picker.test.ts`, `tests/browser/workbox-box.test.ts`,
`tests/browser/fixtures.ts`.

`RingReader` is spec A1 and A3. `repaintInPlace` and `controlName` are A4,
and replace `repaintStats`, `focusedControlOf`, and the box's `heldTab`.
`fixtures.ts` gains `stored` and `rewriteBehind`, which later tasks share.

- **Red:** both Layer 1 files, for names that do not exist yet;
  `workbox-box` 'a bell's repaint leaves focus on its control' (focus is on
  the box).
- **Guards:** every other test of `workbox-box`, and
  `tests/browser/flow-stats*.test.ts`, whose repaint moves to the helper.
- **Review:** can a ring be lost, or read twice? Does a failed read still let
  the next ring in? Does the paint that waited check that its item is still
  open?

### A1: words for a 412

**Files:** `web-app/app/error-helpers.ts`; `tests/error-helpers.test.ts`,
`tests/browser/member-save-conflict.test.ts` (its one constant for a 412).

- **Red:** 'a write over a newer one is told without a header' and
  'reportFault logs the words it does not toast'; every test of
  `member-save-conflict` that reads a 412's toast.
- **Review:** the server's own message still reaches the log.

### M: the main column

**Files:** `web-app/app/styles/layout.css`;
`tests/browser/window-width.test.ts` (new).

- **Red:** 'a wide part scrolls inside its page' (795 px wide at 768).

---

## Wave 1

A2 to A5, A7, and A8 follow one shape:

1. The panel makes one `RingReader` where it binds its listeners, with the
   page's signal, `closes: document`, and what it holds (spec A2).
2. The page's change handler reads and repaints the list, then rings the
   panel; or the panel subscribes for itself, and the page's handler touches
   the list alone (spec A9). Never both.
3. The reread checks that the same item is still open, then `mayTake()`, then
   takes the new read, then paints through `paint(...)` and
   `repaintInPlace`. The paint checks the item once more, since it may have
   waited.
4. A first open, and a save's own reload, run inside `reading(...)`.
5. Everything that lets go calls `release()`.
6. Try Again and `subscribeOnce` call a `load` that binds nothing.
7. The panel keeps no `stale` flag and no read numbers.

Review each against those seven, and ask: does a confirm after a colleague's
write still land, and does every refused one read again?

### A2: ideas

**Files:** `web-app/ideas/index.ts`, `web-app/ideas/idea-panel.ts`;
`tests/browser/ideas.test.ts`.

- **Red:** 'Edit and Cancel leave focus on the panel, and a bell on its
  control' (renamed: the old title would be false); 'a typed send-back reason
  outlives another person's write'; 'an idea changed behind its open dialog
  is sent back at once'; 'a refused send-back keeps its reason, and the next
  one lands'; 'Cancel shows what another person saved meanwhile'.

### A3: projects

**Files:** `web-app/projects/index.ts`, `web-app/projects/project-panel.ts`;
`tests/browser/projects.test.ts`.

- **Red:** the renamed focus test; 'a moved slider outlives another person's
  write'; 'saving scores shows what another person wrote meanwhile'; 'a
  refused archive is told once' (two toasts on the base); and 'Cancel shows
  what another tab saved meanwhile', which now asks that nothing behind the
  form is repainted until then.
- **Guards:** 'archiving after another person's write lands'.

### A4: records

**Files:** `web-app/records/record-panel.ts`;
`tests/browser/records.test.ts`.

- **Red:** the renamed focus test; 'a repaint keeps the record where it is
  scrolled'; 'Cancel reads the record another person saved meanwhile';
  'Cancel on an instance reads the record another person saved'.
- **Guards:** 'one ring reads the open record once'.

### A5: flows

**Files:** `web-app/flows/index.ts`,
`web-app/app/presenters/flow-panel.ts`; `tests/browser/flows.test.ts`.

- **Red:** 'a repaint keeps focus on the panel's control' (renamed); 'a
  repaint keeps a drawing where the person put it'; 'a drag across the
  drawing outlives another person's write'.
- **Guards:** 'a repaint fits a drawing nobody moved'.

### A6: organization

**Files:** `web-app/organization/index.ts`,
`web-app/app/presenters/organization-objectives.ts`,
`web-app/app/presenters/organization.ts`;
`tests/browser/organization-objectives.test.ts` (new),
`tests/organization-sent-invitations.test.ts` (its page stub loses the
objectives box, which it never asked about).

No reader here (spec A6). What binds twice is `bindStableListeners`, so the
test counts PUTs after Try Again, Edit, and Save.

- **Red:** 'a selected group outlives another person's write'; 'a focused
  objective's Edit keeps focus through another person's write'; 'after Try
  Again one Save sends one PUT' (two on the base).
- **Review:** the first paint with no active objective, then one with some,
  and back.

### A7: members

**Files:** `web-app/members/index.ts`, `web-app/members/member-panel.ts`;
`tests/browser/member-panel.test.ts` (new),
`tests/browser/member-save-conflict.test.ts`,
`tests/browser/membership-profile.test.ts`.

The reader takes over from `readsSent`, `readLanded`, and `stale`. One
`showSaved` replaces the three copies of a save's reload.

- **Red:** in `member-panel`, 'a focused control keeps focus through another
  person's write', 'a pressed strength keeps focus', 'an open Remove dialog
  outlives another person's write, and removes the member', 'a write during
  the first read is read after it', and 'after Try Again one invitation posts
  once' (two on the base); in `member-save-conflict`, 'Cancel shows what
  another person saved meanwhile'.
- **Guards:** 'one ring reads the open member once'; in `membership-profile`,
  'a refresh sent before the edit never undoes the save' (renamed), which
  keeps the promise the read numbers made.

### A8: identities

**Files:** `web-app/identities/identity-panel.ts`;
`tests/browser/identities.test.ts` (new).

- **Red:** 'a focused control keeps focus through another person's write'; 'a
  write during the first read is read after it'; 'a registration is never
  saved over another person's' (the base saves it, and loses theirs).
- **Guards:** 'one ring reads the open identity once', and the Layer 1 files
  `tests/identity-detail-*.test.ts`, which read this file's source.

### C1: phones

**Files:** `pages-dashboard.css`, `responsive.css`,
`pages-design-system.css`, and `pages-flow-detail.css` under
`web-app/app/styles/`; `web-app/app/presenters/flow-designer.ts`,
`web-app/app/presenters/detail-field.ts`, `web-app/design-system/index.ts`;
`index.html` of ideas, members, projects, and records;
`tests/browser/window-width.test.ts`,
`tests/browser/flow-canvas-box.test.ts`,
`tests/objectives-card-width.test.ts`,
`tests/design-system-render.test.ts` (its fingerprint), and
`tests/presenter-detail-field.test.ts` (new).

- **Red:** 'no page outgrows a 390 px phone' and '… 320 px phone'; 'the
  designer header keeps its controls whole in a narrow window'; the last three
  tests of `objectives-card-width`; 'a read-only value breaks where its line
  runs out'; 'design-system render is byte-stable'.
- **Guards:** 'below lg the stats header holds two rows in the designer's
  height', which now asks that the designer fits an 800 px window and that
  its canvas is as wide as the stats canvas. It was red on master (835 px)
  and green from M on.
- **Review:** no rule for the dashboard grid is left in `responsive.css`, and
  no width test resizes a page.

---

## Wave 2

### B1: a member save that lands in half

**Files:** `web-app/app/human-save-words.ts` (new),
`web-app/app/error-helpers.ts`, `web-app/members/member-panel.ts`;
`tests/human-save-words.test.ts` (new), `tests/error-helpers.test.ts`,
`tests/members-detail-reduce.test.ts`,
`tests/browser/member-save-conflict.test.ts`,
`tests/browser/membership-profile.test.ts`.

The words live in `human-save-words.ts`, with `changedFields`, which says
what they name and whether the second write is sent. It replaces
`humanMemberPiiPatchIfDirty`, and its four tests move with it.

- **Red:** all of `human-save-words`; 'reportFault toasts a gesture's own
  words and logs the fault' (renamed from A1's); in `member-save-conflict`,
  'Cancel after a refused contact hop shows the stored phone, and the next
  save lands', 'Cancel after a refused save shows what is stored, and the next
  save lands, for a person', and 'a refusal after Cancel reads the member
  again'; in `membership-profile`, 'a retry after a lost contact hop saves the
  member'.
- **Review:** every row of the spec's table against the test table.

### D1: addresses

**Files:** `api/mock-data/seed-address.ts` (new), `api/mock-data/members.ts`,
`api/mock-data/seed-message-pairs.ts`, `web-app/app/measure-cli.ts`; thirteen
samples under `web-app/api-documentation/samples/`;
`tests/seed-address.test.ts` (new), `tests/browser/fixtures.ts`, and the
fifteen other test files in its patch.

`tests/browser/fixtures.ts` is in the code patch: in the other, it would name
a module that does not exist yet, and no browser file would load to show B1
red. The samples have no patch. After the code, run
`./bin/generate-api-documentation`; it changes exactly thirteen.

- **Red, once the code is in and the old tests are not yet changed:** twelve
  Layer 1 files: `api-organization-member-seat`, `credential-surfacing`,
  `derive-invitation-lifecycle-for`, `derive-invitation-op-state`,
  `drift-roster`, `head-reads-documents`, `measure-cli`,
  `mock-data-unaffiliated-identity`, `pg-seed` (its first part needs no
  Postgres), `pin-invitation-client-rehome-parity`,
  `pin-invitation-write-path-parity`, and `work-order-history-oracle`. With
  the tests applied first, as here, the same files are red until the code
  lands, and `seed-address` with them.
- **Green also:** browser `invitations`, `invite-address`,
  `organization-in-page-url`, `sign-in`, `two-jars`, and `window-width`; and
  `./bin/test postgres`, once the commit is made, since `pg-seed` names two
  seeded sign-ins.
- **Review:** the addresses that `pg-message-plane`, `develop-cli`, and
  `pg-seed` (:237, :242) invent have not changed.

---

## Wave 3: documents, one task at a time

Each is one patch, applied, read, and fixed up into its feature. The reviewer
checks every sentence against the code as it now stands.

- [ ] **A9** (`A9-docs`). ARCHITECTURE.md `## How a change reaches a page`:
  what a ring waits for. TEST-PLAN.md I32 and DESIGN-SYSTEM.md: focus rests
  on the same control, under the tests' new names. TODO.md: five entries
  still true in part say what is left.
- [ ] **C2** (`C2-docs`). DESIGN-SYSTEM.md: the designer header, and how a
  page fits a phone. FLOW-CANVAS.md: what the stats canvas shares with the
  designer's below 900 px. TEST-PLAN.md C4 and K27: the renamed pins.
  TODO.md: "The Flow Designer page overflows sideways at 800x700" leaves,
  its oracle met; the dashboard from 768 to 1148 px enters.
- [ ] **B2** (`B2-docs`). TEST-PLAN.md: two member cases cite the tests that
  now decide them.
- [ ] **D2** (`D2-docs`). TEST-PLAN.md: each seeded address, and the walk's
  own Jordan Rivera at `example.com`. TODO.md: the entry of the last wipe,
  satisfied on 2026-12-17, gives way to this one's.

Then no document names a removed thing:

```bash
git grep -nE "focusedControlOf|humanMemberPiiPatchIfDirty|readLanded" \
    -- '*.md' ':!docs'
git grep -nE "demo@example|@company\.com|@acmecorp\.com" -- TEST-PLAN.md
```

Both print nothing.

---

## Last

- [ ] Squash. `git log --oneline 573bd1363..` shows the design, the plan, and
  the features with their fixups. With the sandbox disabled:

```bash
GIT_SEQUENCE_EDITOR=true git rebase -i --autosquash 573bd1363
```

- [ ] Layer 1 at each of the five, with the sandbox disabled:

```bash
git rebase --exec './bin/test validate' HEAD~5
```

  It stops where a commit is red. If only `mail-provider` is, run
  `git rebase --continue`, then `./bin/test validate` on that commit again.
- [ ] At the tip, with port 5432 free and no other suite running:
  `./bin/test validate browser`, then `./bin/test postgres`.
- [ ] An `architect` that wrote none of it reads the whole branch against the
  spec. Fix, squash, and run the gates again until it approves.
- [ ] Report the branch, its commits, and each gate's result. Do not merge.

---

# The code

## A0-tests

```diff A0-tests
diff --git a/tests/browser/fixtures.ts b/tests/browser/fixtures.ts
index 6a6e4b6bc..b102058a1 100644
--- a/tests/browser/fixtures.ts
+++ b/tests/browser/fixtures.ts
@@ -48,7 +48,9 @@ import { HTTP_CREATED } from '../../shared/http-errors.ts';
 import { generateIdentifier } from
     '../../shared/identifier.ts';
 import { apiRequest } from '../http-fixtures.ts';
+import { GET, PUT } from '../in-page-facade.ts';
 import { testHashPassword } from '../mock-seed.ts';
+import { operationIdHeader } from '../operation-id-header.ts';
 import { MAIL_TEST_ORIGIN } from '../fixtures/mail-handler.ts';
 import { TEST_COMMIT } from '../fixtures/running-commit.ts';
 import { organizationToken } from
@@ -509,6 +511,35 @@ export async function writeBehindPages(
     }
 }
 
+type Stored = Readonly<Record<string, unknown>>;
+
+// What a document holds now, as the demo admin reads it.
+export async function stored(
+    origin: Origin, path: string,
+): Promise<Stored> {
+    return (await GET<Stored>(
+        origin.db, path, await adminToken(), operationIdHeader(),
+    )).body().toValue();
+}
+
+// Another person's save: the document as it is read now,
+// with `change`, latched on that read.
+export async function rewriteBehind(
+    origin: Origin, path: string, change: Stored,
+): Promise<void> {
+    const token = await adminToken();
+    const read = await GET<Stored>(
+        origin.db, path, token, operationIdHeader(),
+    );
+    const { id: _id, ...body } = read.body().toValue();
+    await PUT(
+        origin.db, path, { ...body, ...change }, token,
+        operationIdHeader([
+            ['If-Match', read.query('header.etag').toText()],
+        ]),
+    );
+}
+
 export type Point = { readonly x: number; readonly y: number };
 export type Rect = Point & {
     readonly width: number;
diff --git a/tests/browser/workbox-box.test.ts b/tests/browser/workbox-box.test.ts
index f5cbc2b2a..b708f0270 100644
--- a/tests/browser/workbox-box.test.ts
+++ b/tests/browser/workbox-box.test.ts
@@ -1034,7 +1034,7 @@ Deno.test(
     },
 );
 
-Deno.test('a bell\'s repaint leaves focus in the box', async () => {
+Deno.test('a bell\'s repaint leaves focus on its control', async () => {
     await withAdminPage(browser.get(), async (page, origin) => {
         await openWorkbox(page, origin);
         await openRow(page, DATA_CAPTURE);
@@ -1052,7 +1052,7 @@ Deno.test('a bell\'s repaint leaves focus in the box', async () => {
         );
         assertStrictEquals(
             await page.evaluate<string>(FOCUSED_ID),
-            'work-order-box',
+            'work-order-claim-btn',
         );
     });
 });
diff --git a/tests/card-picker.test.ts b/tests/card-picker.test.ts
index 6ea6c4773..83efd3fc7 100644
--- a/tests/card-picker.test.ts
+++ b/tests/card-picker.test.ts
@@ -1,5 +1,7 @@
-import { assertStrictEquals } from '@std/assert';
-import { isUnder } from '../web-app/app/card-picker.ts';
+import {
+    assertNotStrictEquals, assertStrictEquals,
+} from '@std/assert';
+import { controlName, isUnder } from '../web-app/app/card-picker.ts';
 
 // A 24px gap parts the two sides.
 const LIST = { left: 288, right: 555 };
@@ -22,3 +24,64 @@ Deno.test('a panel flush against its list is beside it', () => {
         isUnder(LIST, { left: 555, right: 992 }), false,
     );
 });
+
+// A control as a panel holds one: its attributes, in a row
+// that may name an item.
+function control(
+    attributes: Record<string, string>,
+    row?: Record<string, string>,
+): Element {
+    const named = (of: Record<string, string>) => Object
+        .entries(of).map(([name, value]) => ({ name, value }));
+    return {
+        id: attributes['id'] ?? '',
+        attributes: named(attributes),
+        parentElement: row === undefined
+            ? null
+            : { attributes: named(row), parentElement: null },
+    } as unknown as Element;
+}
+
+const PANEL = {} as Element;
+
+Deno.test('a control\'s id names it before its attributes', () => {
+    assertStrictEquals(
+        controlName(
+            control({ 'id': 'idea-edit-btn', 'data-action': 'edit' }),
+            PANEL,
+        ),
+        '#idea-edit-btn',
+    );
+});
+
+Deno.test('a row\'s item tells its controls from another row\'s', () => {
+    const edit = { 'data-action': 'edit', 'aria-label': 'Edit' };
+    const one = controlName(
+        control(edit, { 'data-objective-id': 'one' }), PANEL,
+    );
+    const two = controlName(
+        control(edit, { 'data-objective-id': 'two' }), PANEL,
+    );
+    assertNotStrictEquals(one, two);
+    assertStrictEquals(
+        one,
+        controlName(
+            control(edit, { 'data-objective-id': 'one' }), PANEL,
+        ),
+    );
+});
+
+Deno.test('a control that carries no name has none', () => {
+    assertStrictEquals(
+        controlName(control({ 'class': 'btn btn-primary' }), PANEL),
+        null,
+    );
+});
+
+Deno.test('a name that only ends in the letters is no item\'s', () => {
+    const edit = { 'data-action': 'edit' };
+    assertStrictEquals(
+        controlName(control(edit, { 'data-valid': 'yes' }), PANEL),
+        controlName(control(edit), PANEL),
+    );
+});
diff --git a/tests/ring-reader.test.ts b/tests/ring-reader.test.ts
new file mode 100644
index 000000000..263d7f00f
--- /dev/null
+++ b/tests/ring-reader.test.ts
@@ -0,0 +1,180 @@
+import { assertRejects, assertStrictEquals } from '@std/assert';
+import { RingReader } from '../web-app/app/ring-reader.ts';
+
+// A panel whose reads the test lands one at a time.
+function panel() {
+    const landings: (() => void)[] = [];
+    const closes = new EventTarget();
+    const page = { form: false, dialog: false, reads: 0 };
+    const read = (): Promise<void> => {
+        page.reads += 1;
+        return new Promise((resolve) => landings.push(resolve));
+    };
+    const rings = new RingReader({
+        holdsRead: () => page.form,
+        holdsPaint: () => page.dialog,
+        reread: read,
+        closes,
+    }, new AbortController().signal);
+    return {
+        page, rings, closes, read,
+        // Lands the read at `index`, and lets what waits on
+        // it run.
+        land: async (index: number): Promise<void> => {
+            landings[index]!();
+            await new Promise((resolve) => setTimeout(resolve, 0));
+        },
+    };
+}
+
+Deno.test('a ring reads at once when nothing is held', async () => {
+    const { page, rings, land } = panel();
+    rings.ring();
+    assertStrictEquals(page.reads, 1);
+    await land(0);
+    assertStrictEquals(page.reads, 1);
+});
+
+Deno.test('rings while a form is open read once, on release',
+async () => {
+    const { page, rings, land } = panel();
+    page.form = true;
+    rings.ring();
+    rings.ring();
+    rings.release();
+    assertStrictEquals(page.reads, 0);
+    page.form = false;
+    rings.release();
+    assertStrictEquals(page.reads, 1);
+    await land(0);
+    rings.release();
+    assertStrictEquals(page.reads, 1);
+});
+
+Deno.test('a release with nothing owed reads nothing', () => {
+    const { page, rings } = panel();
+    rings.release();
+    assertStrictEquals(page.reads, 0);
+});
+
+Deno.test('a ring during a read reads once more after it',
+async () => {
+    const { page, rings, land } = panel();
+    rings.ring();
+    rings.ring();
+    assertStrictEquals(page.reads, 1);
+    await land(0);
+    assertStrictEquals(page.reads, 2);
+    await land(1);
+    assertStrictEquals(page.reads, 2);
+});
+
+Deno.test('a ring during the panel\'s own load is heard after it',
+async () => {
+    const { page, rings, read, land } = panel();
+    void rings.reading(read);
+    rings.ring();
+    assertStrictEquals(page.reads, 1);
+    await land(0);
+    assertStrictEquals(page.reads, 2);
+    await land(1);
+});
+
+Deno.test('a read sent beside another leaves the ring owed',
+async () => {
+    const { page, rings, read, land } = panel();
+    void rings.reading(read);
+    rings.ring();
+    void rings.reading(read);
+    // The later read lands first; the earlier, older one
+    // lands last.
+    await land(1);
+    assertStrictEquals(page.reads, 2);
+    await land(0);
+    assertStrictEquals(page.reads, 3);
+    await land(2);
+});
+
+Deno.test('an answer an open form refuses is owed again',
+async () => {
+    const { page, rings, land } = panel();
+    rings.ring();
+    page.form = true;
+    assertStrictEquals(rings.mayTake(), false);
+    await land(0);
+    assertStrictEquals(page.reads, 1);
+    page.form = false;
+    assertStrictEquals(rings.mayTake(), true);
+    rings.release();
+    assertStrictEquals(page.reads, 2);
+    await land(1);
+});
+
+Deno.test('a reread a later read overtook is dropped and owed',
+async () => {
+    const { page, rings, read, land } = panel();
+    rings.ring();
+    void rings.reading(read);
+    await land(1);
+    assertStrictEquals(rings.mayTake(), false);
+    await land(0);
+    assertStrictEquals(page.reads, 3);
+    assertStrictEquals(rings.mayTake(), true);
+    await land(2);
+    assertStrictEquals(page.reads, 3);
+});
+
+Deno.test('a form\'s closing dialog releases', async () => {
+    const { page, rings, closes, land } = panel();
+    page.form = true;
+    rings.ring();
+    page.form = false;
+    closes.dispatchEvent(new Event('close'));
+    assertStrictEquals(page.reads, 1);
+    await land(0);
+});
+
+Deno.test('an open dialog holds the paint and not the read',
+async () => {
+    const { page, rings, closes, land } = panel();
+    const painted: string[] = [];
+    page.dialog = true;
+    rings.ring();
+    assertStrictEquals(page.reads, 1);
+    assertStrictEquals(rings.mayTake(), true);
+    rings.paint(() => painted.push('first'));
+    await land(0);
+    rings.paint(() => painted.push('second'));
+    assertStrictEquals(painted.join(), '');
+    page.dialog = false;
+    closes.dispatchEvent(new Event('close'));
+    assertStrictEquals(painted.join(), 'second');
+    rings.release();
+    assertStrictEquals(painted.join(), 'second');
+    // The paint was owed, not a read.
+    assertStrictEquals(page.reads, 1);
+});
+
+Deno.test('a paint with nothing held drops one still waiting',
+() => {
+    const { page, rings } = panel();
+    const painted: string[] = [];
+    page.dialog = true;
+    rings.paint(() => painted.push('held'));
+    page.dialog = false;
+    rings.paint(() => painted.push('fresh'));
+    rings.release();
+    assertStrictEquals(painted.join(), 'fresh');
+});
+
+Deno.test('a read that fails still lets a later ring read',
+async () => {
+    const { page, rings } = panel();
+    const failed = rings.reading(
+        () => Promise.reject(new Error('no answer')),
+    );
+    rings.ring();
+    assertStrictEquals(page.reads, 0);
+    await assertRejects(() => failed, Error, 'no answer');
+    assertStrictEquals(page.reads, 1);
+});
```

## A0-code

```diff A0-code
diff --git a/web-app/app/card-picker.ts b/web-app/app/card-picker.ts
index 0fa61e147..046de7769 100644
--- a/web-app/app/card-picker.ts
+++ b/web-app/app/card-picker.ts
@@ -38,6 +38,69 @@ export function repaintPanel<T>(
     return painted;
 }
 
+// The part of a panel that scrolls under its heading
+// (components-list-detail.css).
+const PANEL_BODY = '.list-detail-body';
+// An attribute that names the item a row or a card holds.
+const NAMES_ITEM = /^data-(?:[a-z-]+-)?id$/;
+
+// What names a control across a repaint: its id, or the data
+// attributes and the label it carries, within the row or
+// card that names its item. Null where it carries none.
+export function controlName(
+    control: Element, panel: Element,
+): string | null {
+    if (control.id !== '') return '#' + control.id;
+    const names = [...control.attributes]
+        .filter((a) => a.name.startsWith('data-')
+            || a.name === 'aria-label')
+        .map((a) => `${a.name}=${a.value}`);
+    if (names.length === 0) return null;
+    let at = control.parentElement;
+    while (at !== null && at !== panel) {
+        const item = [...at.attributes]
+            .find((a) => NAMES_ITEM.test(a.name));
+        if (item !== undefined) {
+            return [item.value, ...names].join('\n');
+        }
+        at = at.parentElement;
+    }
+    return names.join('\n');
+}
+
+// The one control of a kind a name fits in a panel, or null:
+// a name that fits two tells neither apart.
+function controlNamed(
+    panel: HTMLElement, kind: string, name: string,
+): HTMLElement | null {
+    const fits = $$(kind, panel)
+        .filter((each) => controlName(each, panel) === name);
+    return fits.length === 1 ? fits[0]! : null;
+}
+
+// A painted panel, read again and painted over in place: its
+// body stays scrolled where it was, and focus on a control
+// goes to the one the repaint draws in its place. Where it
+// draws none, or one disabled, the panel takes focus, as
+// repaintPanel gives it.
+export function repaintInPlace(
+    panel: HTMLElement, repaint: () => void,
+): void {
+    const scrolled = $(PANEL_BODY, panel)?.scrollTop ?? 0;
+    const active = document.activeElement;
+    const held = active !== null && active !== panel
+        && panel.contains(active)
+        ? active
+        : null;
+    const name = held === null ? null : controlName(held, panel);
+    repaintPanel(panel, repaint);
+    const body = $(PANEL_BODY, panel);
+    if (body !== null) body.scrollTop = scrolled;
+    if (held === null || name === null || held.isConnected) return;
+    controlNamed(panel, held.localName, name)
+        ?.focus({ preventScroll: true });
+}
+
 // What binds a picker to a page: its two sides, and what
 // only the page knows of the item its panel holds.
 export type CardPicking = {
diff --git a/web-app/app/dialog.ts b/web-app/app/dialog.ts
index 2c9451030..108c719d4 100644
--- a/web-app/app/dialog.ts
+++ b/web-app/app/dialog.ts
@@ -41,6 +41,12 @@ function isDialogOpen(): boolean {
     return document.querySelector('dialog[open]') !== null;
 }
 
+// Whether a dialog a panel draws is open: a repaint of the
+// panel would close it, and drop what was typed in it.
+function holdsOpenDialog(panel: HTMLElement): boolean {
+    return panel.querySelector('dialog[open]') !== null;
+}
+
 function initTabs(
     tabSelector: string,
     panelSelector: string,
@@ -191,6 +197,7 @@ export {
     openDialog,
     closeDialog,
     clickedOutside,
+    holdsOpenDialog,
     initTabs,
     isDialogOpen,
 };
diff --git a/web-app/app/ring-reader.ts b/web-app/app/ring-reader.ts
new file mode 100644
index 000000000..9a29b118b
--- /dev/null
+++ b/web-app/app/ring-reader.ts
@@ -0,0 +1,92 @@
+// When a live change reaches a panel the person is working
+// in. A form open over the held read holds the next read: the
+// save must name the head the form was filled from, or it
+// would replace a newer one unseen. A dialog open in the
+// panel, or a control moved and not saved, holds the paint
+// alone: the panel takes the fresh read, so a confirm names
+// the newest head, and shows it when the person lets go.
+export class RingReader {
+    readonly #holdsRead: () => boolean;
+    readonly #holdsPaint: () => boolean;
+    readonly #reread: () => Promise<void>;
+    // A change no read has answered yet.
+    #owed = false;
+    #inFlight = 0;
+    // Another read was sent while one was in flight: either
+    // may be the older.
+    #overtaken = false;
+    // The paint the person is holding up, the newest alone.
+    #waiting: (() => void) | null = null;
+
+    // closes hears the dialogs' close events: the document,
+    // which a close event reaches only in its capture phase,
+    // since it does not bubble.
+    constructor(
+        panel: {
+            readonly holdsRead: () => boolean;
+            readonly holdsPaint: () => boolean;
+            readonly reread: () => Promise<void>;
+            readonly closes: EventTarget;
+        },
+        signal: AbortSignal,
+    ) {
+        this.#holdsRead = panel.holdsRead;
+        this.#holdsPaint = panel.holdsPaint;
+        this.#reread = panel.reread;
+        panel.closes.addEventListener(
+            'close', () => this.release(), { capture: true, signal },
+        );
+    }
+
+    // Something the panel shows changed. Rings heard while a
+    // read is held or in flight are one read.
+    ring(): void {
+        this.#owed = true;
+        this.release();
+    }
+
+    // The person let go of something: a form or a dialog
+    // closed, a slider went back, a drag ended.
+    release(): void {
+        if (this.#waiting !== null) this.paint(this.#waiting);
+        if (!this.#owed || this.#inFlight > 0) return;
+        if (this.#holdsRead()) return;
+        void this.reading(this.#reread);
+    }
+
+    // Runs a read of the panel's own: an open, a save's
+    // reload, or a reread. It pays what is owed, unless
+    // another read is in flight, whose older answer could
+    // land last.
+    async reading<T>(read: () => Promise<T>): Promise<T> {
+        this.#overtaken = this.#inFlight > 0;
+        if (!this.#overtaken) this.#owed = false;
+        this.#inFlight += 1;
+        try {
+            return await read();
+        } finally {
+            this.#inFlight -= 1;
+            this.release();
+        }
+    }
+
+    // Whether the panel may take a reread's answer. A form
+    // may have opened since it was sent, or a save's reload
+    // been sent after it: the answer is dropped then, and the
+    // read is owed again.
+    mayTake(): boolean {
+        if (!this.#holdsRead() && !this.#overtaken) return true;
+        this.#owed = true;
+        return false;
+    }
+
+    // Paints now, or when the person lets go.
+    paint(repaint: () => void): void {
+        this.#waiting = null;
+        if (this.#holdsPaint()) {
+            this.#waiting = repaint;
+            return;
+        }
+        repaint();
+    }
+}
diff --git a/web-app/flows/stats.ts b/web-app/flows/stats.ts
index ce0cb7063..8ea8c61bb 100644
--- a/web-app/flows/stats.ts
+++ b/web-app/flows/stats.ts
@@ -2,7 +2,7 @@ import {
     $, $required, getRequiredAttribute,
 } from '../app/dom.ts';
 import { navigateTo } from '../app/navigation.ts';
-import { repaintPanel } from '../app/card-picker.ts';
+import { repaintInPlace } from '../app/card-picker.ts';
 import {
     buildSkeleton,
     loadInto,
@@ -198,41 +198,6 @@ async function load(host: HTMLElement): Promise<void> {
     });
 }
 
-// The name of the control the person is on, so a repaint
-// can hand focus to the one it draws in its place: the path
-// stepper by its direction, a zoom button by its action, any
-// other by its id. Null where focus is outside the stats or
-// on nothing so named.
-function focusedControlOf(host: HTMLElement): string | null {
-    const held = document.activeElement;
-    if (!(held instanceof HTMLElement) || !host.contains(held)) {
-        return null;
-    }
-    const stepper = held.getAttribute('data-stepper');
-    if (stepper !== null) {
-        return `[data-stepper="${CSS.escape(stepper)}"]`;
-    }
-    const action = held.getAttribute('data-action');
-    if (action !== null) {
-        return `[data-action="${CSS.escape(action)}"]`;
-    }
-    return held.id === '' ? null : '#' + CSS.escape(held.id);
-}
-
-// A repaint of the stats leaves the person where they were:
-// focus on a control goes to the one the repaint draws in
-// its place. Where it draws none, or one disabled, the stats
-// take focus, as any panel's repaint gives it (repaintPanel).
-function repaintStats(host: HTMLElement, repaint: () => void): void {
-    const control = focusedControlOf(host);
-    repaintPanel(host, repaint);
-    if (control === null) return;
-    const successor = host.querySelector<HTMLElement>(control);
-    if (successor !== null && !successor.matches(':disabled')) {
-        successor.focus({ preventScroll: true });
-    }
-}
-
 // The painted stats, read again and painted over in place.
 // A flow gone since reads as a first load of it would; any
 // other failed read keeps what is painted and says so.
@@ -245,7 +210,7 @@ async function reload(host: HTMLElement): Promise<void> {
         if (readIsGone(err)) {
             renderListeners?.abort();
             renderListeners = null;
-            repaintStats(host, () => {
+            repaintInPlace(host, () => {
                 paintLoadFailure(
                     host, err, () => void load(host),
                 );
@@ -263,7 +228,7 @@ async function reload(host: HTMLElement): Promise<void> {
     }
     const selected =
         now.model.pathEntries[now.ui.selectedPathIndex];
-    repaintStats(host, () => {
+    repaintInPlace(host, () => {
         paintStats(host, stats, {
             selectedPath: selected === undefined
                 ? null
diff --git a/web-app/workbox/work-order-box.ts b/web-app/workbox/work-order-box.ts
index 9b8edd4b5..97c7db6da 100644
--- a/web-app/workbox/work-order-box.ts
+++ b/web-app/workbox/work-order-box.ts
@@ -14,7 +14,8 @@ import {
     type WorkOrderTab,
 } from '../app/presenters/index.ts';
 import { initTabs } from '../app/dialog.ts';
-import { repaintPanel } from '../app/card-picker.ts';
+import { repaintInPlace, repaintPanel } from
+    '../app/card-picker.ts';
 import {
     INSTANCE_CONFLICT_NOTICE,
 } from '../app/presenters/record-detail.ts';
@@ -342,20 +343,9 @@ export class WorkOrderBox {
     // so a gesture never latches a read it could not show.
     #paint(read: WorkOrderRead, page: SafeHtml): void {
         this.#read = read;
-        const focused = document.activeElement;
-        const heldTab = focused instanceof HTMLElement
-            && this.#el.contains(focused)
-            ? focused.dataset['tab']
-            : undefined;
-        // A tab that held focus hands it to the tab painted
-        // in its place; any other control, to the box.
-        repaintPanel(this.#el, () => {
+        repaintInPlace(this.#el, () => {
             setHtml(this.#el, page);
             initTabs('[data-tab]', '.tab-panel', 'active');
-            if (heldTab !== undefined) {
-                $(`[data-tab="${heldTab}"]`, this.#el)
-                    ?.focus({ preventScroll: true });
-            }
         });
     }
 
```

## A1-tests

```diff A1-tests
diff --git a/tests/browser/member-save-conflict.test.ts b/tests/browser/member-save-conflict.test.ts
index 03ca3fc7c..ac816b48a 100644
--- a/tests/browser/member-save-conflict.test.ts
+++ b/tests/browser/member-save-conflict.test.ts
@@ -23,7 +23,7 @@ const browser = useBrowser();
 const AI_ID = 'wUkEhqRIJPaecPaeCOKZUg';
 // The signed-in organization admin.
 const PERSON_ID = 'XXZruirZyAOoRpNxaDnpSA';
-const REFUSAL = 'If-Match does not match';
+const REFUSAL = 'this changed since you opened it';
 
 type Stored = Readonly<Record<string, unknown>>;
 
diff --git a/tests/error-helpers.test.ts b/tests/error-helpers.test.ts
index 5f433c52c..663aaadd1 100644
--- a/tests/error-helpers.test.ts
+++ b/tests/error-helpers.test.ts
@@ -1,4 +1,5 @@
-import { assert, assertStrictEquals } from '@std/assert';
+import { assert, assertEquals, assertStrictEquals } from
+    '@std/assert';
 import {
     extractErrorMessage as apiExtract,
 } from '../shared/error-helpers.ts';
@@ -13,8 +14,10 @@ import { putLocation } from
     '../web-app/app/adapters/location.ts';
 import type { RequestContext } from
     '../client/request-context.ts';
+import { RequestError } from '../shared/http-errors.ts';
 import { captureConsole } from
     './fixtures/console-capture.ts';
+import { responseMessage } from './fixtures/response-message.ts';
 
 const layers = [
     ['api', apiExtract] as const,
@@ -303,3 +306,43 @@ Deno.test(
         }
     },
 );
+
+const SUPERSEDED = new RequestError(
+    'If-Match does not match the current document at /x',
+    412, responseMessage({ error: 'refused' }),
+);
+
+Deno.test('a write over a newer one is told without a header', () => {
+    assertStrictEquals(
+        webExtract(SUPERSEDED), 'this changed since you opened it',
+    );
+    assertStrictEquals(
+        webExtract(new RequestError(
+            'already claimed', 409, responseMessage({}),
+        )),
+        'already claimed',
+    );
+});
+
+Deno.test(
+    'reportFault logs the words it does not toast',
+    async () => {
+        const { messages, restore } = installFaultDom();
+        try {
+            initErrorSurfacing();
+            const { calls } = await captureConsole('error', () => {
+                reportFault(
+                    faultCtx, 'Failed to save member', SUPERSEDED,
+                );
+            });
+            assertEquals(messages, [
+                'Failed to save member: this changed since you'
+                + ' opened it',
+            ]);
+            assertStrictEquals(calls.length, 1);
+            assert(Deno.inspect(calls[0]).includes('If-Match'));
+        } finally {
+            restore();
+        }
+    },
+);
```

## A1-code

```diff A1-code
diff --git a/web-app/app/error-helpers.ts b/web-app/app/error-helpers.ts
index e9a172d58..565c8886d 100644
--- a/web-app/app/error-helpers.ts
+++ b/web-app/app/error-helpers.ts
@@ -3,12 +3,18 @@ import { showToast } from './toast.ts';
 import {
     HTTP_GONE,
     HTTP_NOT_FOUND,
+    HTTP_PRECONDITION_FAILED,
     RequestError,
 } from '../../shared/http-errors.ts';
 import type {
     RequestContext,
 } from '../../client/request-context.ts';
 
+// A write refused because what it would replace is no longer
+// the latest, whoever changed it. The server's own words name
+// a header and a path.
+const CHANGED = 'this changed since you opened it';
+
 // The human-readable message of a thrown value: an Error's
 // `message`, else the optional `fallback`, else String(value).
 // The lone home of the `instanceof Error` extraction the web-app
@@ -18,6 +24,10 @@ export function extractErrorMessage(
     err: unknown,
     fallback?: string,
 ): string {
+    if (
+        err instanceof RequestError
+        && err.status === HTTP_PRECONDITION_FAILED
+    ) return CHANGED;
     if (err instanceof Error) return err.message;
     return fallback ?? String(err);
 }
```

## M-tests

```diff M-tests
diff --git a/tests/browser/window-width.test.ts b/tests/browser/window-width.test.ts
new file mode 100644
index 000000000..c94011ad0
--- /dev/null
+++ b/tests/browser/window-width.test.ts
@@ -0,0 +1,59 @@
+// No page scrolls sideways. A wide part scrolls inside its
+// own box, and on a phone every page the sidebar leads to,
+// and the flow designer, fits the window.
+import { assertEquals } from '@std/assert';
+import { registryUrl } from '../../web-app/app/browser-drive.ts';
+import {
+    type Page, useBrowser, withAdminPage,
+} from './fixtures.ts';
+
+const browser = useBrowser();
+
+// The page's own width, and the innermost elements that run
+// past the window, which a failure names.
+const WIDTH_OF = `(() => {
+    const root = document.documentElement;
+    const past = [...document.querySelectorAll('body *')]
+        .filter((each) => each.checkVisibility()
+            && each.getBoundingClientRect().right
+                > root.clientWidth + 1);
+    return {
+        width: root.scrollWidth,
+        past: past
+            .filter((each) => !past.some((other) =>
+                other !== each && each.contains(other)))
+            .slice(0, 5)
+            .map((each) => each.localName + ' '
+                + (each.getAttribute('class') ?? '')),
+    };
+})()`;
+
+async function tooWide(
+    page: Page, name: string, width: number,
+): Promise<string[]> {
+    const seen = await page.evaluate<{
+        width: number; past: readonly string[];
+    }>(WIDTH_OF);
+    if (seen.width <= width) return [];
+    return [`${name} is ${seen.width} wide: ${
+        seen.past.join(', ')}`];
+}
+
+// Each page is loaded at its width. A page resized across
+// 768px slides its column over, and would be measured
+// mid-slide.
+
+// The narrowest window that keeps the sidebar beside the
+// page, on the page with the widest parts.
+Deno.test('a wide part scrolls inside its page', async () => {
+    await withAdminPage(browser.get(), async (page, origin) => {
+        await page.setViewport(768, 800, false);
+        await page.navigate(
+            registryUrl(origin.baseUrl, 'design-system'),
+        );
+        await page.ready('design-system');
+        assertEquals(
+            await tooWide(page, 'design-system', 768), [],
+        );
+    });
+});
```

## M-code

```diff M-code
diff --git a/web-app/app/styles/layout.css b/web-app/app/styles/layout.css
index 5403c7a34..728d8ee47 100644
--- a/web-app/app/styles/layout.css
+++ b/web-app/app/styles/layout.css
@@ -159,6 +159,7 @@ html.sidebar-collapsed .sidebar {
 /* Main content area */
 .main-content {
     flex: 1;
+    min-width: 0;
     display: flex;
     flex-direction: column;
     margin-left: 16rem;
```

## A2-tests

```diff A2-tests
diff --git a/tests/browser/ideas.test.ts b/tests/browser/ideas.test.ts
index 288d34d59..7b6ee45bf 100644
--- a/tests/browser/ideas.test.ts
+++ b/tests/browser/ideas.test.ts
@@ -9,7 +9,9 @@ import { generateIdentifier } from
 import { apiRequest } from '../http-fixtures.ts';
 import {
     adminToken,
+    rewriteBehind,
     stays,
+    stored,
     useBrowser,
     VIEWPORT,
     withAdminPage,
@@ -783,8 +785,8 @@ function pressFocused(page: Page, id: string): Promise<unknown> {
 }
 
 Deno.test(
-    'a repaint that takes the focused control leaves focus on'
-    + ' the panel',
+    'Edit and Cancel leave focus on the panel, and a bell on its'
+    + ' control',
     async () => {
         await withAdminPage(browser.get(), async (page, origin) => {
             await openIdeas(page, origin);
@@ -814,8 +816,11 @@ Deno.test(
                 + ` && b.dataset.painted === undefined; })()`,
                 'the panel repainted',
             );
-            assert(
-                await page.evaluate<boolean>(FOCUS_ON_PANEL),
+            assertStrictEquals(
+                await page.evaluate<string>(
+                    'document.activeElement.id',
+                ),
+                'idea-edit-btn',
                 'after the bell',
             );
         });
@@ -918,3 +923,141 @@ async () => {
         );
     });
 });
+
+const REASON = '#approval-send-back-feedback';
+const TYPED_REASON =
+    `document.querySelector('${REASON}')?.value ?? null`;
+const REASON_OPEN = `document.querySelector(`
+    + `'#approval-send-back-dialog[open]') !== null`;
+// Time enough for a repaint that should not come.
+const HELD_MS = 400;
+
+function ideaPath(id: string): string {
+    return `organizations/${STARK_ORGANIZATION}/ideas/${id}`;
+}
+
+// Opens an idea in review and types a reason to send it
+// back. Answers its id.
+async function typeReason(
+    page: Page, origin: Origin,
+): Promise<string> {
+    const id = await putIdeaInReview(origin, 'Under review');
+    await openIdeas(page, origin, 'id=' + id);
+    await page.click('#approval-send-back-btn');
+    await page.waitFor('#approval-send-back-dialog[open]');
+    await page.evaluate(
+        `document.querySelector('${REASON}').value`
+        + ` = 'Name the metric'`,
+    );
+    return id;
+}
+
+Deno.test(
+    'a typed send-back reason outlives another person\'s write',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            const id = await typeReason(page, origin);
+            await rewriteBehind(
+                origin, ideaPath(id), { title: 'Renamed behind' },
+            );
+            await page.until(
+                `document.querySelector('[data-idea-card="${id}"]')`
+                + `.textContent.includes('Renamed behind')`,
+                'the list repainted',
+            );
+            await stays(page, TYPED_REASON, HELD_MS);
+            assertStrictEquals(
+                await page.evaluate<string | null>(TYPED_REASON),
+                'Name the metric',
+            );
+            // Closing the dialog lets the paint through.
+            await page.click(
+                '[data-dialog-cancel="approval-send-back"]',
+            );
+            await untilPanelNames(page, 'Renamed behind');
+        });
+    },
+);
+
+Deno.test(
+    'an idea changed behind its open dialog is sent back at once',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            const id = await typeReason(page, origin);
+            await rewriteBehind(
+                origin, ideaPath(id), { title: 'Renamed behind' },
+            );
+            await page.until(
+                `document.querySelector('[data-idea-card="${id}"]')`
+                + `.textContent.includes('Renamed behind')`,
+                'the list repainted',
+            );
+            await stays(page, REASON_OPEN, HELD_MS);
+            assert(await page.evaluate<boolean>(REASON_OPEN));
+            await page.evaluate(
+                `document.querySelector(`
+                + `'#approval-send-back-confirm').click()`,
+            );
+            await page.until(
+                `!(${REASON_OPEN})`, 'the dialog closed',
+            );
+            const now = await stored(origin, ideaPath(id));
+            assertStrictEquals(now.state, 'sent_back');
+            assertStrictEquals(now.title, 'Renamed behind');
+        });
+    },
+);
+
+Deno.test(
+    'a refused send-back keeps its reason, and the next one lands',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            const id = await typeReason(page, origin);
+            await origin.withBellMuted(() => rewriteBehind(
+                origin, ideaPath(id), { title: 'Renamed behind' },
+            ));
+            const confirm = `document.querySelector(`
+                + `'#approval-send-back-confirm').click()`;
+            await page.evaluate(confirm);
+            await page.until(
+                `document.querySelector('.toast-error') !== null`,
+                'the refusal',
+            );
+            await stays(page, TYPED_REASON, HELD_MS);
+            assertStrictEquals(
+                await page.evaluate<string | null>(TYPED_REASON),
+                'Name the metric',
+            );
+            assert(await page.evaluate<boolean>(REASON_OPEN));
+            await page.evaluate(confirm);
+            await page.until(
+                `!(${REASON_OPEN})`, 'the dialog closed',
+            );
+            const now = await stored(origin, ideaPath(id));
+            assertStrictEquals(now.state, 'sent_back');
+            assertStrictEquals(now.title, 'Renamed behind');
+        });
+    },
+);
+
+Deno.test(
+    'Cancel shows what another person saved meanwhile',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            const id = await putIdeaInReview(origin, 'Under review');
+            await openIdeas(page, origin, 'id=' + id);
+            await page.click('#idea-edit-btn');
+            await page.waitFor('#idea-save-btn');
+            await rewriteBehind(
+                origin, ideaPath(id), { title: 'Renamed behind' },
+            );
+            await page.until(
+                `document.querySelector('[data-idea-card="${id}"]')`
+                + `.textContent.includes('Renamed behind')`,
+                'the list repainted',
+            );
+            await page.click('#idea-cancel-btn');
+            await untilPanelNames(page, 'Renamed behind');
+        });
+    },
+);
```

## A2-code

```diff A2-code
diff --git a/web-app/ideas/idea-panel.ts b/web-app/ideas/idea-panel.ts
index 4be32fc43..5b310bfea 100644
--- a/web-app/ideas/idea-panel.ts
+++ b/web-app/ideas/idea-panel.ts
@@ -10,7 +10,9 @@ import {
     type IdeaDraftFields,
 } from '../app/presenters/index.ts';
 import { showToast } from '../app/toast.ts';
-import { repaintPanel } from '../app/card-picker.ts';
+import { repaintInPlace, repaintPanel } from
+    '../app/card-picker.ts';
+import { RingReader } from '../app/ring-reader.ts';
 import { bindPageListeners } from '../app/page-lifecycle.ts';
 import { reportFault } from '../app/error-helpers.ts';
 import { log } from '../app/logger.ts';
@@ -23,6 +25,7 @@ import { trimStrings } from '../app/format.ts';
 import {
     closeDialog,
     handleDialogClick,
+    holdsOpenDialog,
     isDialogOpen,
 } from '../app/dialog.ts';
 import {
@@ -59,6 +62,7 @@ let state: PanelState | null = null;
 let ideaId: string | null = null;
 let panelEl: HTMLElement | null = null;
 let host: HTMLElement | null = null;
+let rings: RingReader | null = null;
 
 const FIELDS: ReadonlySet<IdeaFieldKey> =
     new Set([
@@ -114,11 +118,20 @@ const TRANSITION_CONFIG:
 };
 
 // The events are bound once, to the panel no repaint
-// replaces.
+// replaces. reread is the page's: it reads the open idea
+// again, or opens another where that one left the list.
 export function initIdeaPanel(
-    panel: HTMLElement, signal: AbortSignal,
+    panel: HTMLElement,
+    reread: () => Promise<void>,
+    signal: AbortSignal,
 ): void {
     panelEl = panel;
+    rings = new RingReader({
+        holdsRead: ideaIsEditing,
+        holdsPaint: () => holdsOpenDialog(panel),
+        reread,
+        closes: document,
+    }, signal);
     host = null;
     ideaId = null;
     state = null;
@@ -138,15 +151,28 @@ export function openIdeaId(): string | null {
     return ideaId;
 }
 
-// Whether the edit form is open, whose typed values opening
-// another idea would drop.
+// Whether a form is open whose typed values opening another
+// idea would drop.
 export function ideaIsEditing(): boolean {
     return state?.kind === 'editing';
 }
 
+// The ideas changed: the panel reads again, now or when the
+// form closes.
+export function ringIdeaPanel(): void {
+    rings?.ring();
+}
+
+// Gives the panel to something other than the open idea, once
+// no dialog of that idea's is open in it.
+export function leaveIdea(leave: () => void): void {
+    rings?.paint(leave);
+}
+
 export async function openIdea(id: string): Promise<void> {
     const panel = panelEl;
-    if (panel === null) {
+    const reader = rings;
+    if (panel === null || reader === null) {
         throw new Error('ideas: an idea opened before the panel');
     }
     ideaId = id;
@@ -161,7 +187,7 @@ export async function openIdea(id: string): Promise<void> {
     // scroll left the last one.
     panel.scrollTop = 0;
     const ctx = sessionContext();
-    await loadInto({
+    await reader.reading(() => loadInto({
         container: next,
         skeleton: buildSkeleton('detail', 1),
         fetch: () => getIdea(ctx, id),
@@ -171,31 +197,45 @@ export async function openIdea(id: string): Promise<void> {
             state = { kind: 'reading', view };
             buildPresenter().renderShell(next);
         },
-    });
+    }));
 }
 
-// A write changed the open idea: read it again and repaint,
-// unless its edit form is open.
+// The open idea, read again and painted over in place.
 export async function reloadIdea(): Promise<void> {
     const id = ideaId;
     const at = host;
+    const panel = panelEl;
     if (
-        id === null || at === null
-        || state?.kind !== 'reading'
+        id === null || at === null || panel === null
+        || state === null
     ) return;
     const fresh = await getIdea(sessionContext(), id);
-    if (host !== at || state?.kind !== 'reading') return;
+    if (host !== at || !rings?.mayTake()) return;
     state = { kind: 'reading', view: fresh };
+    rings.paint(() => {
+        // Another idea opened while this paint waited.
+        if (host !== at) return;
+        repaintInPlace(
+            panel, () => buildPresenter().renderUpdate(at),
+        );
+    });
+}
+
+// The form closes: the idea as last read shows again, and a
+// change that rang meanwhile is read now.
+function closeForm(view: IdeaWithSubmission): void {
+    state = { kind: 'reading', view };
     rerender();
+    rings?.release();
 }
 
-// The idea stays open in its new state: the list and the
-// panel repaint from the change notice the write sends.
+// Whether the transition landed. The idea stays open in its
+// new state: the list and the panel repaint from the change
+// notice the write sends.
 async function transitionIdea(
     held: HttpMessage<IdeaEntity>,
     toState: IdeaTransition,
-): Promise<void> {
-    if (!state) return;
+): Promise<boolean> {
     const ctx = sessionContext();
     const cfg = TRANSITION_CONFIG[toState]!;
     try {
@@ -204,12 +244,15 @@ async function transitionIdea(
         );
     } catch (err) {
         reportFault(ctx, cfg.failureToast, err);
-        return;
+        // Read again, so the next try names the newest head.
+        ringIdeaPanel();
+        return false;
     }
     showToast(
         cfg.successToast,
         cfg.successVariant,
     );
+    return true;
 }
 
 function buildPresenter():
@@ -280,11 +323,7 @@ function handleIdeaActions(
             if (state.kind !== 'editing') {
                 return true;
             }
-            state = {
-                kind: 'reading',
-                view: state.view,
-            };
-            rerender();
+            closeForm(state.view);
             return true;
         case 'save':
             void handleSave();
@@ -311,6 +350,7 @@ function handleIdeaActions(
         case 'send-back-confirm':
             void handleSendBackConfirm(
                 state.view.idea.message,
+                actionEl?.closest('dialog') ?? null,
             );
             return true;
         default:
@@ -318,13 +358,23 @@ function handleIdeaActions(
     }
 }
 
+let sendingBack = false;
+
+// The dialog closes once the idea is sent back: a refusal
+// leaves it open with the reason typed in it.
 async function handleSendBackConfirm(
     held: HttpMessage<IdeaEntity>,
+    dialog: HTMLDialogElement | null,
 ): Promise<void> {
-    closeDialog('approval-send-back');
-    await transitionIdea(
-        held, 'sent_back',
-    );
+    if (sendingBack) return;
+    sendingBack = true;
+    try {
+        if (await transitionIdea(held, 'sent_back')) {
+            dialog?.close();
+        }
+    } finally {
+        sendingBack = false;
+    }
 }
 
 function onInput(
@@ -367,11 +417,7 @@ function onDocumentKeydown(
         return;
     }
     e.preventDefault();
-    state = {
-        kind: 'reading',
-        view: state.view,
-    };
-    rerender();
+    closeForm(state.view);
 }
 
 async function handleSave(): Promise<void> {
@@ -420,9 +466,5 @@ async function handleSave(): Promise<void> {
     // the change notice the save sent reads the idea again,
     // with any submission the save recorded.
     if (!state || host !== at) return;
-    state = {
-        kind: 'reading',
-        view: { ...state.view, idea: ideaOf(saved) },
-    };
-    rerender();
+    closeForm({ ...state.view, idea: ideaOf(saved) });
 }
diff --git a/web-app/ideas/index.ts b/web-app/ideas/index.ts
index 664912328..22074e9bf 100644
--- a/web-app/ideas/index.ts
+++ b/web-app/ideas/index.ts
@@ -26,7 +26,9 @@ import {
     openIdea,
     openIdeaId,
     ideaIsEditing,
+    leaveIdea,
     reloadIdea,
+    ringIdeaPanel,
 } from './idea-panel.ts';
 import {
     getIdeas,
@@ -70,6 +72,23 @@ let picker: CardPicker | null = null;
 
 export async function init(
     params?: Record<string, string>,
+): Promise<void> {
+    populateIcons([
+        ['#create-btn-icon', iconPlus(ICON_SIZE.base, '')],
+    ]);
+    $('#create-idea-btn', document)
+        ?.addEventListener(
+            'click',
+            () => navigateTo('idea-create'),
+            { signal },
+        );
+    await load(params);
+}
+
+// The page's reads, which Try Again and the first idea of an
+// empty list run again; what init binds stays bound once.
+async function load(
+    params?: Record<string, string>,
 ): Promise<void> {
     const teamListEl = $required(
         '#ideas-list', document,
@@ -84,7 +103,7 @@ export async function init(
         container: teamListEl,
         skeleton: buildSkeleton('card-list', 4),
         fetch: () => getIdeas(ctx),
-        retry: () => init(params),
+        retry: () => load(params),
         emptyState: {
             icon: iconLightbulb(ICON_SIZE['2xl'], ''),
             title: 'No Ideas Yet',
@@ -104,7 +123,7 @@ export async function init(
                 // The first idea change, this tab's
                 // write or a ring, reads the list again.
                 subscribeOnce(
-                    subscribeIdeaChanges, init,
+                    subscribeIdeaChanges, () => load(),
                     err => handlePageLoadError(
                         'ideas', err,
                     ),
@@ -118,16 +137,6 @@ export async function init(
         },
     });
 
-    populateIcons([
-        ['#create-btn-icon', iconPlus(ICON_SIZE.base, '')],
-    ]);
-
-    $('#create-idea-btn', document)
-        ?.addEventListener(
-            'click',
-            () => navigateTo('idea-create'),
-            { signal },
-        );
     await opened;
 }
 
@@ -206,7 +215,7 @@ function onIdeasLoaded(
     );
     panelEl = panel;
     panel.classList.remove('hidden');
-    initIdeaPanel(panel, signal);
+    initIdeaPanel(panel, rereadPanel, signal);
     const cards: CardPicker = new CardPicker({
         list: teamListEl,
         panel,
@@ -356,9 +365,8 @@ function isListed(ideas: readonly Idea[], id: string): boolean {
     return ideas.some(idea => idea.idForLink() === id);
 }
 
-// A write here or in another tab: list again, then read the
-// open idea again. An idea that has left the list, archived,
-// gives way to the first card, unless its form is open.
+// A write here or in another tab: list again, then ring the
+// panel, which reads now or when its form closes.
 async function refresh(): Promise<void> {
     if (!ideaState || !listEl || !picker) return;
     const updated = await getIdeas(
@@ -369,12 +377,23 @@ async function refresh(): Promise<void> {
     );
     rerenderIdeas();
     fillSubmissions(updated);
+    ringIdeaPanel();
+}
+
+// The open idea again. One that has left the list, archived,
+// gives way to the first card.
+async function rereadPanel(): Promise<void> {
+    if (!ideaState) return;
     const open = openIdeaId();
-    if (open !== null && isListed(updated, open)) {
+    if (open !== null && isListed(ideaState.ideas, open)) {
         await reloadIdea();
         return;
     }
-    if (ideaIsEditing()) return;
+    leaveIdea(openFirstIdea);
+}
+
+function openFirstIdea(): void {
+    if (!picker) return;
     const first = picker.firstId();
     if (first === null) {
         const panel = panelEl;
@@ -382,9 +401,8 @@ async function refresh(): Promise<void> {
         return;
     }
     putAddress(itemAddress(getHref(), first));
-    const opened = openIdea(first);
+    void openIdea(first);
     picker.markOpen();
-    await opened;
 }
 
 function rerenderIdeas(): void {
```

## A3-tests

```diff A3-tests
diff --git a/tests/browser/projects.test.ts b/tests/browser/projects.test.ts
index 5de03de42..8679f3388 100644
--- a/tests/browser/projects.test.ts
+++ b/tests/browser/projects.test.ts
@@ -1,7 +1,9 @@
 import { assert, assertStrictEquals } from '@std/assert';
+import { STARK_ORGANIZATION } from
+    '../../api/mock-data/seed-constants.ts';
 import {
-    useBrowser, withAdminPage, withHeldRequests,
-    writeBehindPages,
+    rewriteBehind, stays, stored, useBrowser, withAdminPage,
+    withHeldRequests, writeBehindPages,
     type Origin, type Page,
 } from './fixtures.ts';
 import { registryUrl } from
@@ -24,6 +26,8 @@ const TITLE_INPUT = `document.getElementById(`
     + `'project-edit-title')`;
 const SAVE_SCORES = `document.querySelector(`
     + `'#project-panel [data-action="save-objectives"]')`;
+// Time enough for a repaint that should not come.
+const HELD_MS = 400;
 // layout.css's .mobile-header: 3.5rem at a 16px root.
 const PHONE_HEADER_PX = 56;
 
@@ -266,15 +270,17 @@ Deno.test(
             );
             await press(other, '#project-save-btn');
             await untilToast(other, 'Project saved');
-            // The first tab has read the project again, behind
-            // its open form.
             await page.until(
                 `${nameOnCard(CUSTOMER_SEGMENTATION)}`
-                + ` === 'Renamed Elsewhere'`
-                + ` && document.querySelector(`
-                + `'${objectives} [data-painted]') === null`,
-                'the card renamed and the objectives repainted',
+                + ` === 'Renamed Elsewhere'`,
+                'the card renamed',
             );
+            // The first tab reads the project when its form
+            // closes: the objectives stay as painted.
+            const painted = `document.querySelector(`
+                + `'${objectives} [data-painted]') !== null`;
+            await stays(page, painted, HELD_MS);
+            assert(await page.evaluate<boolean>(painted));
             assertStrictEquals(
                 await page.evaluate<string>(`${TITLE_INPUT}.value`),
                 'Half typed',
@@ -970,8 +976,8 @@ function pressFocused(page: Page, id: string): Promise<unknown> {
 }
 
 Deno.test(
-    'a repaint that takes the focused control leaves focus on'
-    + ' the panel',
+    'Edit and Cancel leave focus on the panel, and a bell on its'
+    + ' control',
     async () => {
         await withAdminPage(browser.get(), async (page, origin) => {
             await openProjects(page, origin);
@@ -1001,8 +1007,11 @@ Deno.test(
                 + ` && b.dataset.painted === undefined; })()`,
                 'the panel repainted',
             );
-            assert(
-                await page.evaluate<boolean>(FOCUS_ON_PANEL),
+            assertStrictEquals(
+                await page.evaluate<string>(
+                    'document.activeElement.id',
+                ),
+                'project-edit-btn',
                 'after the bell',
             );
         });
@@ -1085,3 +1094,148 @@ async () => {
         );
     });
 });
+
+const SEGMENTATION_PATH = `organizations/${STARK_ORGANIZATION}`
+    + `/projects/${CUSTOMER_SEGMENTATION}`;
+const LIVE_SLIDER = '#project-panel .actual-slider'
+    + ':not([disabled])';
+const SLIDER_VALUE =
+    `document.querySelector('${LIVE_SLIDER}').value`;
+
+// Moves a slider as a key press does.
+function slide(page: Page, value: string): Promise<unknown> {
+    return page.evaluate(
+        `(() => { const s = document.querySelector(`
+        + `'${LIVE_SLIDER}'); s.value = ${JSON.stringify(value)};`
+        + ` for (const type of ['input', 'change']) {`
+        + ` s.dispatchEvent(new Event(type, { bubbles: true }));`
+        + ` } })()`,
+    );
+}
+
+// Another person's rename, once the list has shown it.
+async function renameBehind(
+    page: Page, origin: Origin, title: string,
+): Promise<void> {
+    await rewriteBehind(origin, SEGMENTATION_PATH, { title });
+    await page.until(
+        `${nameOnCard(CUSTOMER_SEGMENTATION)}`
+        + ` === ${JSON.stringify(title)}`,
+        'the card renamed',
+    );
+}
+
+Deno.test(
+    'a moved slider outlives another person\'s write',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openProjects(
+                page, origin, 'id=' + CUSTOMER_SEGMENTATION,
+            );
+            await page.waitFor(LIVE_SLIDER);
+            const painted = await page.evaluate<string>(
+                SLIDER_VALUE,
+            );
+            await slide(page, '-44');
+            await renameBehind(page, origin, 'Renamed Behind');
+            await stays(page, SLIDER_VALUE, HELD_MS);
+            assertStrictEquals(
+                await page.evaluate<string>(SLIDER_VALUE), '-44',
+            );
+            // Put back, it lets the paint through.
+            await slide(page, painted);
+            await page.until(
+                `${PANEL_NAME} === 'Renamed Behind'`,
+                'the panel renamed',
+            );
+        });
+    },
+);
+
+Deno.test(
+    'saving scores shows what another person wrote meanwhile',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openProjects(
+                page, origin, 'id=' + CUSTOMER_SEGMENTATION,
+            );
+            await page.waitFor(LIVE_SLIDER);
+            await slide(page, '-44');
+            await renameBehind(page, origin, 'Renamed Behind');
+            await stays(page, SLIDER_VALUE, HELD_MS);
+            await press(
+                page, '#project-panel '
+                + '[data-action="save-objectives"]',
+            );
+            await page.until(
+                `${PANEL_NAME} === 'Renamed Behind'`
+                + ` && ${SLIDER_VALUE} === '-44'`
+                + ` && ${SAVE_SCORES}.disabled`,
+                'the panel renamed and the score saved',
+            );
+        });
+    },
+);
+
+// The confirm names the newest head, whoever wrote it while
+// the dialog was open.
+Deno.test(
+    'archiving after another person\'s write lands',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openProjects(
+                page, origin, 'id=' + CUSTOMER_SEGMENTATION,
+            );
+            await page.waitFor(LIVE_SLIDER);
+            await slide(page, '-44');
+            await press(
+                page, '#project-panel [data-action="archive"]',
+            );
+            await page.waitFor('#archive-dialog[open]');
+            await renameBehind(page, origin, 'Renamed Behind');
+            await sleep(HELD_MS);
+            await press(page, '[data-action="confirm-archive"]');
+            await page.until(
+                `document.querySelector('#archive-dialog[open]')`
+                + ` === null`,
+                'the dialog closed',
+            );
+            const now = await stored(origin, SEGMENTATION_PATH);
+            assertStrictEquals(now.state, 'archived');
+            assertStrictEquals(now.title, 'Renamed Behind');
+        });
+    },
+);
+
+Deno.test('a refused archive is told once', async () => {
+    await withAdminPage(browser.get(), async (page, origin) => {
+        await openProjects(
+            page, origin, 'id=' + CUSTOMER_SEGMENTATION,
+        );
+        await press(page, '#project-panel [data-action="archive"]');
+        await page.waitFor('#archive-dialog[open]');
+        await origin.withBellMuted(() => rewriteBehind(
+            origin, SEGMENTATION_PATH, { title: 'Renamed Behind' },
+        ));
+        await press(page, '[data-action="confirm-archive"]');
+        const toasts =
+            `document.querySelectorAll('.toast-error').length`;
+        await page.until(`${toasts} > 0`, 'the refusal');
+        await stays(page, toasts, HELD_MS);
+        assertStrictEquals(await page.evaluate<number>(toasts), 1);
+        // The refusal read the project again: the next try
+        // names the newest head.
+        await page.until(
+            `${PANEL_NAME} === 'Renamed Behind'`,
+            'the panel renamed',
+        );
+        await press(page, '#project-panel [data-action="archive"]');
+        await page.waitFor('#archive-dialog[open]');
+        await press(page, '[data-action="confirm-archive"]');
+        await pollUntil(
+            'the project archived', EMPTY_STATE_TIMEOUT_MS,
+            async () => (await stored(origin, SEGMENTATION_PATH))
+                .state === 'archived' || null,
+        );
+    });
+});
```

## A3-code

```diff A3-code
diff --git a/web-app/projects/index.ts b/web-app/projects/index.ts
index 3c868c2f2..1097f4eb0 100644
--- a/web-app/projects/index.ts
+++ b/web-app/projects/index.ts
@@ -19,11 +19,13 @@ import { CardPicker, repaintPanel } from
     '../app/card-picker.ts';
 import {
     initProjectPanel,
+    leaveProject,
     openProject,
     openProjectId,
     projectIsEditing,
     projectHoldsInput,
     reloadProject,
+    ringProjectPanel,
 } from './project-panel.ts';
 import {
     getProjects,
@@ -152,7 +154,7 @@ function onProjectsLoaded(
 ): Promise<void> {
     // scoreMap already filled by the boot fetch wave.
     panel.classList.remove('hidden');
-    initProjectPanel(panel, signal);
+    initProjectPanel(panel, rereadPanel, signal);
 
     projectState =
         buildInitialProjectListState(projects);
@@ -312,9 +314,8 @@ function isListed(id: string): boolean {
     );
 }
 
-// A write here or in another tab: list again, then read the
-// open project again. One that is gone gives way to the
-// first card, unless its form is open.
+// A write here or in another tab: list again, then ring the
+// panel, which reads now or when its form closes.
 async function refresh(): Promise<void> {
     const ctx = sessionContext();
     const [projects, scores] = await Promise.all([
@@ -326,21 +327,29 @@ async function refresh(): Promise<void> {
     );
     scoreMap = scores;
     rerenderProjects();
+    ringProjectPanel();
+}
+
+// The open project again. One that is gone gives way to the
+// first card.
+async function rereadPanel(): Promise<void> {
     const open = openProjectId();
     if (open !== null && isListed(open)) {
         await reloadProject();
         return;
     }
-    if (projectIsEditing()) return;
+    leaveProject(openFirstProject);
+}
+
+function openFirstProject(): void {
     const first = picker!.firstId();
     if (first === null) {
         repaintPanel(panelEl!, () => panelEl!.replaceChildren());
         return;
     }
     putAddress(itemAddress(getHref(), first));
-    const opened = openProject(first);
+    void openProject(first);
     picker!.markOpen();
-    await opened;
 }
 
 function rerenderProjects(): void {
diff --git a/web-app/projects/project-panel.ts b/web-app/projects/project-panel.ts
index ec5d76c9b..6b845d2bf 100644
--- a/web-app/projects/project-panel.ts
+++ b/web-app/projects/project-panel.ts
@@ -4,13 +4,12 @@ import {
     createElement, isFormField,
 } from '../app/dom.ts';
 import { showToast } from '../app/toast.ts';
-import { repaintPanel } from '../app/card-picker.ts';
+import { repaintInPlace, repaintPanel } from
+    '../app/card-picker.ts';
+import { RingReader } from '../app/ring-reader.ts';
 import { bindPageListeners } from
     '../app/page-lifecycle.ts';
-import {
-    extractErrorMessage,
-    reportFault,
-} from '../app/error-helpers.ts';
+import { reportFault } from '../app/error-helpers.ts';
 import {
     makeFieldKeyValidator,
 } from '../app/field-key-validator.ts';
@@ -98,9 +97,7 @@ let state: PageState | null = null;
 let projectId: string | null = null;
 let panelEl: HTMLElement | null = null;
 let host: HTMLElement | null = null;
-// A change landed while the edit form was open: the form
-// stays, and closing it reads the project again.
-let stale = false;
+let rings: RingReader | null = null;
 
 const FIELDS: ReadonlySet<ProjectFieldKey> =
     new Set([
@@ -191,15 +188,24 @@ function holdProject(
 }
 
 // The events are bound once, to the panel and the dialogs
-// no repaint replaces.
+// no repaint replaces. reread is the page's: it reads the
+// open project again, or opens another where that one left
+// the list.
 export function initProjectPanel(
-    panel: HTMLElement, signal: AbortSignal,
+    panel: HTMLElement,
+    reread: () => Promise<void>,
+    signal: AbortSignal,
 ): void {
     panelEl = panel;
+    rings = new RingReader({
+        holdsRead: projectIsEditing,
+        holdsPaint: scoresMoved,
+        reread,
+        closes: document,
+    }, signal);
     host = null;
     projectId = null;
     state = null;
-    stale = false;
     bindPageListeners(panel, {
         click: e => onClick(e),
         input: e => onInput(e),
@@ -249,20 +255,35 @@ export function projectIsEditing(): boolean {
 
 // Whether anything typed or dragged here is unsaved.
 export function projectHoldsInput(): boolean {
-    return projectIsEditing()
-        || (host !== null && slidersMoved(host));
+    return projectIsEditing() || scoresMoved();
+}
+
+function scoresMoved(): boolean {
+    return host !== null && slidersMoved(host);
+}
+
+// What the panel shows changed: it reads again, now or when
+// its form closes.
+export function ringProjectPanel(): void {
+    rings?.ring();
+}
+
+// Gives the panel to something other than the open project,
+// once the person lets go of it.
+export function leaveProject(leave: () => void): void {
+    rings?.paint(leave);
 }
 
 export async function openProject(id: string): Promise<void> {
     const panel = panelEl;
-    if (panel === null) {
+    const reader = rings;
+    if (panel === null || reader === null) {
         throw new Error(
             'projects: a project opened before the panel',
         );
     }
     projectId = id;
     state = null;
-    stale = false;
     const next = createElement('div');
     // The id names this load's phases in the page's
     // measurements.
@@ -276,55 +297,50 @@ export async function openProject(id: string): Promise<void> {
     // The objectives' definitions load before the first
     // paint, so the buttons they decide arrive with the
     // card and nothing below them jumps.
-    await loadInto({
+    await reader.reading(() => loadInto({
         container: next,
         skeleton: buildSkeleton('detail', 4),
-        fetch: async () => {
-            const data = await loadProjectDetailData(id, ctx);
-            return {
-                data,
-                defs: await readObjectiveDefinitions(data),
-            };
-        },
+        fetch: () => readProject(id, ctx),
         retry: () => void openProject(id),
-        onData: ({ data, defs }) => {
+        onData: (read) => {
             if (host !== next) return;
-            state = {
-                kind: 'reading',
-                view: data.view,
-                message: data.message,
-                flows: data.flows,
-            };
+            state = reduceProjectSave(read.data);
             buildPresenter().renderShell(next);
             initTabs('[data-tab]', '.tab-panel', 'active');
-            paintActionBar(next, data, defs);
+            paintActionBar(next, read);
         },
-    });
+    }));
 }
 
-// A write changed the open project: read it again and
-// repaint. An open edit form keeps its fields and the head
-// they were read from; the actions and objectives repaint.
+// Everything the panel paints of one project.
+async function readProject(
+    id: string, ctx: RequestContext,
+): Promise<ProjectRead> {
+    const data = await loadProjectDetailData(id, ctx);
+    return { data, defs: await readObjectiveDefinitions(data) };
+}
+
+// The open project, read again and painted over in place.
 export async function reloadProject(): Promise<void> {
     const id = projectId;
     const at = host;
-    if (id === null || at === null || state === null) return;
-    const data = await loadProjectDetailData(
-        id, sessionContext(),
-    );
-    if (host !== at || state === null) return;
-    if (state.kind === 'editing') {
-        stale = true;
-    } else {
-        state = {
-            kind: 'reading',
-            view: data.view,
-            message: data.message,
-            flows: data.flows,
-        };
-        rerender();
-    }
-    await paintActionBarAndObjectives(at, data);
+    const panel = panelEl;
+    if (
+        id === null || at === null || panel === null
+        || state === null
+    ) return;
+    const read = await readProject(id, sessionContext());
+    if (host !== at || !rings?.mayTake()) return;
+    state = reduceProjectSave(read.data);
+    rings.paint(() => {
+        // Another project opened while this paint waited.
+        if (host !== at) return;
+        repaintInPlace(panel, () => {
+            buildPresenter().renderUpdate(at);
+            paintActionBar(at, read);
+        });
+        reconcileActionBarVisibility();
+    });
 }
 
 function buildPresenter():
@@ -376,12 +392,14 @@ function closeEditForm(): void {
         flows: state.flows,
     };
     rerender();
-    if (stale) {
-        stale = false;
-        void reloadProject();
-    }
+    rings?.release();
 }
 
+const CONFIRM_FAILED = {
+    approve: 'Failed to approve project',
+    archive: 'Failed to archive project',
+} as const;
+
 async function onConfirmClick(
     e: Event,
     dialog: 'approve' | 'archive',
@@ -397,13 +415,12 @@ async function onConfirmClick(
     const ctx = sessionContext();
     try {
         holdProject(await write(ctx, state.message));
-        closeDialog(dialog);
     } catch (err) {
-        const message = extractErrorMessage(err);
-        showToast(message, 'error');
-        closeDialog(dialog);
-        throw err;
+        reportFault(ctx, CONFIRM_FAILED[dialog], err);
+        // Read again, so the next try names the newest head.
+        ringProjectPanel();
     }
+    closeDialog(dialog);
 }
 
 function onClick(
@@ -528,6 +545,9 @@ function onInput(
     if (!(target instanceof Element)) return;
     if (target.matches('input[type="range"]')) {
         onSliderInput(target as HTMLInputElement);
+        // Not mid-drag: a paint would take the slider from
+        // under the pointer.
+        if (e.type === 'change') rings?.release();
         return;
     }
     if (!state || state.kind !== 'editing') {
@@ -547,9 +567,7 @@ function onInput(
     };
 }
 
-// A dragged objective slider reads out its signed value, and
-// Save enables while any slider sits off the value it was
-// painted with.
+// A dragged objective slider reads out its signed value.
 function onSliderInput(slider: HTMLInputElement): void {
     const row = slider.closest('.project-objective-row');
     if (!row || !host) return;
@@ -564,12 +582,16 @@ function onSliderInput(slider: HTMLInputElement): void {
         const sign = v > 0 ? '+' : '';
         valueEl.textContent = sign + String(v);
     }
+    judgeScoreSave(host);
+}
+
+// Save enables while any slider sits off the value it was
+// painted with.
+function judgeScoreSave(at: HTMLElement): void {
     const saveBtn = $button(
-        '[data-action="save-objectives"]', host,
+        '[data-action="save-objectives"]', at,
     );
-    if (saveBtn) {
-        saveBtn.disabled = !slidersMoved(host);
-    }
+    if (saveBtn) saveBtn.disabled = !slidersMoved(at);
 }
 
 function slidersMoved(container: HTMLElement): boolean {
@@ -666,11 +688,21 @@ async function handleSave(): Promise<void> {
         }
     }
     showToast('Project saved', 'success');
-    let data;
+    await rings?.reading(
+        () => showSaved(at, projectId, ctx),
+    );
+}
+
+// A save's reload closes its form. Moved scores stay as
+// they are: the objectives paint when they are let go.
+async function showSaved(
+    at: HTMLElement | null,
+    projectId: string,
+    ctx: RequestContext,
+): Promise<void> {
+    let read: ProjectRead;
     try {
-        data = await loadProjectDetailData(
-            projectId, ctx,
-        );
+        read = await readProject(projectId, ctx);
     } catch (err) {
         reportFault(
             ctx, 'Failed to reload project', err,
@@ -678,10 +710,11 @@ async function handleSave(): Promise<void> {
         return;
     }
     if (host !== at || at === null) return;
-    stale = false;
-    state = reduceProjectSave(data);
+    state = reduceProjectSave(read.data);
     rerender();
-    await paintActionBarAndObjectives(at, data);
+    rings?.paint(() => {
+        if (host === at) paintActionBar(at, read);
+    });
 }
 
 async function handleNewFlowSubmit(
@@ -724,18 +757,6 @@ async function handleNewFlowSubmit(
     });
 }
 
-// Paint the action bar + objectives section from already-
-// held rows. Only getCurrentObjectiveDefinitions is a
-// dependent follow-up fetch (needs active objective ids).
-async function paintActionBarAndObjectives(
-    at: HTMLElement,
-    data: ActionBarData,
-): Promise<void> {
-    const defs = await readObjectiveDefinitions(data);
-    if (host !== at) return;
-    paintActionBar(at, data, defs);
-}
-
 type ActionBarData = Pick<
     ProjectDetailData,
     'view' | 'active' | 'scoring'
@@ -745,6 +766,11 @@ type ObjectiveDefinitions = Awaited<
     ReturnType<typeof getCurrentObjectiveDefinitions>
 >;
 
+type ProjectRead = {
+    readonly data: ProjectDetailData;
+    readonly defs: ObjectiveDefinitions;
+};
+
 function readObjectiveDefinitions(
     data: ActionBarData,
 ): Promise<ObjectiveDefinitions> {
@@ -756,8 +782,7 @@ function readObjectiveDefinitions(
 
 function paintActionBar(
     at: HTMLElement,
-    data: ActionBarData,
-    defs: ObjectiveDefinitions,
+    { data, defs }: ProjectRead,
 ): void {
     const pid = projectId;
     if (!pid || !panelEl) return;
@@ -816,6 +841,15 @@ function paintActionBar(
     });
 }
 
+// A slider moved off its score, and what it would save.
+type ScoreMove = {
+    readonly slider: HTMLInputElement;
+    readonly move: {
+        readonly objectiveId: string;
+        readonly score: number;
+    };
+};
+
 async function handleSaveObjectives(
     projectId: string,
 ): Promise<void> {
@@ -826,14 +860,8 @@ async function handleSaveObjectives(
     const rows = $$(
         '.project-objective-row', section,
     );
-    const baselineMoves: {
-        objectiveId: string;
-        score: number;
-    }[] = [];
-    const actualMoves: {
-        objectiveId: string;
-        score: number;
-    }[] = [];
+    const baselineMoves: ScoreMove[] = [];
+    const actualMoves: ScoreMove[] = [];
     rows.forEach(row => {
         const objectiveId = row.getAttribute(
             'data-objective-id',
@@ -852,7 +880,8 @@ async function handleSaveObjectives(
             const value = Number(baseSlider.value);
             if (value !== initial) {
                 baselineMoves.push({
-                    objectiveId, score: value,
+                    slider: baseSlider,
+                    move: { objectiveId, score: value },
                 });
             }
         }
@@ -863,7 +892,8 @@ async function handleSaveObjectives(
             const value = Number(actSlider.value);
             if (value !== initial) {
                 actualMoves.push({
-                    objectiveId, score: value,
+                    slider: actSlider,
+                    move: { objectiveId, score: value },
                 });
             }
         }
@@ -873,19 +903,30 @@ async function handleSaveObjectives(
     // actualAt via the same-ms sequence counter when both
     // fire in the same tick.
     await Promise.all([
-        baselineMoves.length > 0
-            ? postProjectBaselineScoring(
-                ctx, projectId, baselineMoves,
-            )
-            : Promise.resolve(),
-        actualMoves.length > 0
-            ? postProjectActualMeasurement(
-                ctx, projectId, actualMoves,
-            )
-            : Promise.resolve(),
+        saveMoves(baselineMoves, moves =>
+            postProjectBaselineScoring(ctx, projectId, moves)),
+        saveMoves(actualMoves, moves =>
+            postProjectActualMeasurement(ctx, projectId, moves)),
     ]);
 }
 
+// A saved score is moved no longer: its slider starts from
+// it, and the paint that waited on it goes ahead.
+async function saveMoves(
+    scores: readonly ScoreMove[],
+    post: (
+        moves: { objectiveId: string; score: number }[],
+    ) => Promise<unknown>,
+): Promise<void> {
+    if (scores.length === 0) return;
+    await post(scores.map(({ move }) => move));
+    for (const { slider, move } of scores) {
+        slider.dataset['initialValue'] = String(move.score);
+    }
+    if (host) judgeScoreSave(host);
+    rings?.release();
+}
+
 function openApproveConfirmation(): void {
     const msgEl =
         $('#approve-message', document);
```

## A4-tests

```diff A4-tests
diff --git a/tests/browser/records.test.ts b/tests/browser/records.test.ts
index ea14aebe9..d858ac9c9 100644
--- a/tests/browser/records.test.ts
+++ b/tests/browser/records.test.ts
@@ -1,4 +1,6 @@
 import { assert, assertStrictEquals } from '@std/assert';
+import { STARK_ORGANIZATION } from
+    '../../api/mock-data/seed-constants.ts';
 import {
     SEED_INSTANCE_ID,
     SEED_RECORD_TYPE_ID,
@@ -13,6 +15,7 @@ import { generateIdentifier } from
 import { inPageContext } from '../in-page-facade.ts';
 import {
     adminToken,
+    rewriteBehind,
     stays,
     useBrowser,
     withAdminPage,
@@ -27,6 +30,8 @@ import { registryUrl } from
 import { RING_FOLD_MS } from '../../client/notification-keeper.ts';
 
 const browser = useBrowser();
+// Time enough for a read or a repaint that should not come.
+const HELD_MS = 400;
 const SECOND_NAME = 'Zebra Intake';
 const PANEL_NAME = `document.querySelector(`
     + `'#record-panel h2')?.textContent.trim()`;
@@ -823,8 +828,8 @@ function pressFocused(page: Page, id: string): Promise<unknown> {
 }
 
 Deno.test(
-    'a repaint that takes the focused control leaves focus on'
-    + ' the panel',
+    'Edit and Cancel leave focus on the panel, and a bell on its'
+    + ' control',
     async () => {
         await withAdminPage(browser.get(), async (page, origin) => {
             await openRecords(page, origin);
@@ -854,8 +859,11 @@ Deno.test(
                 + ` && b.dataset.painted === undefined; })()`,
                 'the panel repainted',
             );
-            assert(
-                await page.evaluate<boolean>(FOCUS_ON_PANEL),
+            assertStrictEquals(
+                await page.evaluate<string>(
+                    'document.activeElement.id',
+                ),
+                'record-edit-btn',
                 'after the bell',
             );
         });
@@ -962,3 +970,117 @@ Deno.test('a reload keeps the record\'s shown tab', async () => {
         ));
     });
 });
+
+const RENAMED = 'Renamed Behind';
+const FIRST_PATH = `organizations/${STARK_ORGANIZATION}`
+    + `/record-types/${SEED_RECORD_TYPE_ID}`;
+
+// Another person's rename of the open record, once the list
+// has shown it.
+async function renameBehind(
+    page: Page, origin: Origin,
+): Promise<void> {
+    await rewriteBehind(origin, FIRST_PATH, { name: RENAMED });
+    await page.until(
+        `document.querySelector('${card(SEED_RECORD_TYPE_ID)}')`
+        + `.textContent.includes(${JSON.stringify(RENAMED)})`,
+        'the card renamed',
+    );
+}
+
+Deno.test(
+    'a repaint keeps the record where it is scrolled',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await page.setViewport(1280, 600, false);
+            await openRecords(page, origin);
+            const at = `document.querySelector(`
+                + `'#record-panel .list-detail-body').scrollTop`;
+            await page.evaluate(`void (${at} = 120)`);
+            assertStrictEquals(await page.evaluate<number>(at), 120);
+            await renameBehind(page, origin);
+            await untilPanelNames(page, RENAMED);
+            assertStrictEquals(await page.evaluate<number>(at), 120);
+        });
+    },
+);
+
+// One ring is one read of the open record, held until the
+// form closes.
+const RECORD_READS = `performance.getEntriesByType('resource')`
+    + `.filter(e => new URL(e.name).pathname.endsWith(`
+    + `'/record-types/${SEED_RECORD_TYPE_ID}')).length`;
+
+async function cancelReadsAgain(
+    page: Page, origin: Origin,
+    form: {
+        readonly open: () => Promise<unknown>;
+        readonly field: string;
+        readonly cancel: string;
+    },
+): Promise<void> {
+    await form.open();
+    await page.waitFor(form.field);
+    await page.evaluate('performance.clearResourceTimings()');
+    await renameBehind(page, origin);
+    await stays(page, RECORD_READS, HELD_MS);
+    assertStrictEquals(await page.evaluate<number>(RECORD_READS), 0);
+    await page.evaluate(
+        `document.querySelector('${form.cancel}').click()`,
+    );
+    await untilPanelNames(page, RENAMED);
+    await stays(page, RECORD_READS, HELD_MS);
+    assertStrictEquals(await page.evaluate<number>(RECORD_READS), 1);
+}
+
+Deno.test(
+    'Cancel reads the record another person saved meanwhile',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openRecords(page, origin);
+            await cancelReadsAgain(page, origin, {
+                open: () => page.evaluate(
+                    `document.getElementById('record-edit-btn')`
+                    + `.click()`,
+                ),
+                field: '#record-edit-name',
+                cancel: '#record-cancel-btn',
+            });
+        });
+    },
+);
+
+Deno.test(
+    'Cancel on an instance reads the record another person saved',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openRecords(
+                page, origin, 'id=' + SEED_RECORD_TYPE_ID
+                    + '&instance=' + SEED_INSTANCE_ID,
+            );
+            const edit = `[data-action="edit-instance"]`
+                + `[data-instance-id="${SEED_INSTANCE_ID}"]`;
+            await page.waitFor(edit);
+            await cancelReadsAgain(page, origin, {
+                open: () => page.evaluate(
+                    `document.querySelector('${edit}').click()`,
+                ),
+                field: '#record-instance-cancel-btn',
+                cancel: '#record-instance-cancel-btn',
+            });
+        });
+    },
+);
+
+Deno.test('one ring reads the open record once', async () => {
+    await withAdminPage(browser.get(), async (page, origin) => {
+        await openRecords(page, origin);
+        await page.evaluate('performance.clearResourceTimings()');
+        await renameBehind(page, origin);
+        await untilPanelNames(page, RENAMED);
+        await stays(page, RECORD_READS, HELD_MS);
+        assertStrictEquals(
+            await page.evaluate<number>(RECORD_READS), 1,
+        );
+    });
+});
```

## A4-code

```diff A4-code
diff --git a/web-app/records/record-panel.ts b/web-app/records/record-panel.ts
index 66120ab7c..f5bb28ee0 100644
--- a/web-app/records/record-panel.ts
+++ b/web-app/records/record-panel.ts
@@ -1,6 +1,8 @@
 import { $, createElement } from '../app/dom.ts';
 import { setHtml, type SafeHtml } from '../app/safe-html.ts';
-import { repaintPanel } from '../app/card-picker.ts';
+import { repaintInPlace, repaintPanel } from
+    '../app/card-picker.ts';
+import { RingReader } from '../app/ring-reader.ts';
 import { showToast } from '../app/toast.ts';
 import {
     readIsGone,
@@ -103,6 +105,7 @@ let loadedInstances: RecordInstance[] = [];
 
 let panelEl: HTMLElement | null = null;
 let host: HTMLElement | null = null;
+let rings: RingReader | null = null;
 
 const REFRESH_FAILED = 'Record refresh failed';
 
@@ -115,17 +118,22 @@ export function initRecordPanel(
     host = null;
     recordId = null;
     bindActions(panel, signal);
-    // A change repaints a painted record in place, so the
-    // panel keeps its height and whatever was scrolled into
-    // view; one not yet painted loads.
-    subscribeRecordChanges(() => {
-        if (pageState.kind !== 'reading' || host === null) return;
-        if (currentView === null) {
-            void load(host);
-            return;
-        }
-        void reloadRecord(host);
-    });
+    const reader = new RingReader({
+        holdsRead: recordIsEditing,
+        // The confirm dialogs live outside the panel.
+        holdsPaint: () => false,
+        reread,
+        closes: document,
+    }, signal);
+    rings = reader;
+    subscribeRecordChanges(() => reader.ring());
+}
+
+// A painted record repaints in place; one not painted yet
+// loads.
+async function reread(): Promise<void> {
+    if (host === null) return;
+    await (currentView === null ? load(host) : reloadRecord(host));
 }
 
 export function openRecordId(): string | null {
@@ -287,16 +295,18 @@ async function load(
     if (!id) return;
     // Before the skeleton takes the tabs' place.
     rememberTab(root);
-    await repaintPanel(requirePanel(), () => loadInto({
-        container: root,
-        skeleton: buildSkeleton('detail', 1),
-        fetch: () => readRecord(sessionContext(), id),
-        retry: () => load(root),
-        onData: loaded => {
-            if (root !== host) return;
-            paintRead(root, loaded);
-        },
-    }));
+    await rings?.reading(() => repaintPanel(
+        requirePanel(), () => loadInto({
+            container: root,
+            skeleton: buildSkeleton('detail', 1),
+            fetch: () => readRecord(sessionContext(), id),
+            retry: () => load(root),
+            onData: loaded => {
+                if (root !== host) return;
+                paintRead(root, loaded);
+            },
+        }),
+    ));
 }
 
 // A painted record, read again and painted over in place,
@@ -311,8 +321,8 @@ async function reloadRecord(root: HTMLElement): Promise<void> {
     try {
         loaded = await readRecord(ctx, id);
     } catch (err) {
-        if (root !== host) return;
-        if (readIsGone(err) && pageState.kind === 'reading') {
+        if (root !== host || !rings?.mayTake()) return;
+        if (readIsGone(err)) {
             repaintPanel(requirePanel(), () => paintLoadFailure(
                 root, err, () => load(root),
             ));
@@ -321,8 +331,18 @@ async function reloadRecord(root: HTMLElement): Promise<void> {
         reportFault(ctx, REFRESH_FAILED, err);
         return;
     }
-    if (root !== host || pageState.kind !== 'reading') return;
-    paintRead(root, loaded);
+    if (root !== host || !rings?.mayTake()) return;
+    repaintInPlace(
+        requirePanel(), () => paintRead(root, loaded),
+    );
+}
+
+// A form closes: the record as last read shows again, and a
+// change that rang meanwhile is read now.
+function closeForm(root: HTMLElement): void {
+    pageState = { kind: 'reading' };
+    render(root);
+    rings?.release();
 }
 
 function render(root: HTMLElement): void {
@@ -516,8 +536,7 @@ function onClick(
         return;
     }
     if (btn.id === 'record-cancel-btn') {
-        pageState = { kind: 'reading' };
-        render(root);
+        closeForm(root);
         return;
     }
     if (btn.id === 'record-edit-btn') {
@@ -563,8 +582,7 @@ function onClick(
     if (
         btn.id === 'record-instance-cancel-btn'
     ) {
-        pageState = { kind: 'reading' };
-        render(root);
+        closeForm(root);
         return;
     }
     const action = btn.getAttribute(
@@ -860,6 +878,7 @@ async function handleDeleteInstance(
         reportFault(
             ctx, 'Failed to delete instance', err,
         );
+        rings?.ring();
     } finally {
         saveInProgress = false;
     }
@@ -877,6 +896,8 @@ async function handleArchive(): Promise<void> {
         reportFault(
             ctx, 'Failed to archive Record', err,
         );
+        // Read again, so the next try names the newest head.
+        rings?.ring();
         return;
     }
     showToast('Record archived', 'success');
@@ -1211,8 +1232,7 @@ async function handleSave(
         || originalRecord.descriptionText()
             !== recordFields.description;
     if (!attributesChanged && !recordChanged) {
-        pageState = { kind: 'reading' };
-        render(root);
+        closeForm(root);
         return;
     }
     const ctx = sessionContext();
```

## A5-tests

```diff A5-tests
diff --git a/tests/browser/flows.test.ts b/tests/browser/flows.test.ts
index e24afb808..0f0a85ea5 100644
--- a/tests/browser/flows.test.ts
+++ b/tests/browser/flows.test.ts
@@ -1,4 +1,6 @@
-import { assert, assertStrictEquals } from '@std/assert';
+import {
+    assert, assertAlmostEquals, assertStrictEquals,
+} from '@std/assert';
 import {
     getRecord,
     getRecordEntities,
@@ -33,6 +35,8 @@ import {
 } from './canvas.ts';
 
 const browser = useBrowser();
+// Time enough for a repaint that should not come.
+const HELD_MS = 400;
 const LEAD_TO_CLOSE = 'Lead-to-Close';
 // The record the seed binds Lead-to-Close to.
 const BOUND_RECORD = 'Customer Profile';
@@ -836,11 +840,8 @@ Deno.test(
     },
 );
 
-// The flow's panel holds no form: another tab's write is the
-// repaint that takes a focused control.
 Deno.test(
-    'a repaint that takes the focused control leaves focus on'
-    + ' the panel',
+    'a repaint keeps focus on the panel\'s control',
     async () => {
         await withAdminPage(browser.get(), async (page, origin) => {
             await openFlows(page, origin);
@@ -857,8 +858,7 @@ Deno.test(
                 'the panel repainted',
             );
             assert(await page.evaluate<boolean>(
-                `document.activeElement`
-                + ` === document.getElementById('flow-panel')`,
+                `document.activeElement === ${link}`,
             ));
         });
     },
@@ -965,3 +965,129 @@ Deno.test(
         });
     },
 );
+
+const PREVIEW = `document.querySelector('#flow-preview')`;
+const ZOOM_LEVEL = `document.querySelector(`
+    + `'[data-flow-zoom-level]').textContent`;
+// The point of the drawing at the middle of its box, in the
+// drawing's own units.
+const PREVIEW_CENTER = `(() => {
+    const preview = ${PREVIEW};
+    const svg = preview.querySelector('svg');
+    const box = preview.getBoundingClientRect();
+    const at = svg.getBoundingClientRect();
+    const view = svg.viewBox.baseVal;
+    const scale = at.width / view.width;
+    return [
+        view.x + (box.left + preview.clientWidth / 2 - at.left)
+            / scale,
+        view.y + (box.top + preview.clientHeight / 2 - at.top)
+            / scale,
+    ];
+})()`;
+
+async function openLayoutTest(
+    page: Page, origin: Origin,
+): Promise<void> {
+    await openFlows(page, origin);
+    const id = await cardIdOf(page, LAYOUT_TEST);
+    await openFlows(page, origin, 'id=' + id);
+    await untilPanelNames(page, LAYOUT_TEST);
+    await untilDrawn(page);
+}
+
+// Another person's write, until it has repainted what
+// `selector` names.
+async function ringBehind(
+    page: Page, origin: Origin, selector: string,
+): Promise<void> {
+    await page.evaluate(
+        `document.querySelector('${selector}')`
+        + `.dataset.painted = 'before'`,
+    );
+    await writeBehindPages(origin);
+    await page.until(
+        `(() => { const at = document.querySelector('${selector}');`
+        + ` return at !== null`
+        + ` && at.dataset.painted === undefined; })()`,
+        selector + ' repainted',
+    );
+}
+
+Deno.test(
+    'a repaint keeps a drawing where the person put it',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openLayoutTest(page, origin);
+            await page.click('[data-flow-zoom="actual"]');
+            await page.evaluate(
+                `(() => { const p = ${PREVIEW};`
+                + ` p.scrollLeft = 130; p.scrollTop = 70; })()`,
+            );
+            const [x, y] = await page.evaluate<[number, number]>(
+                PREVIEW_CENTER,
+            );
+            await ringBehind(page, origin, '#flow-preview');
+            await untilDrawn(page);
+            assertStrictEquals(
+                await page.evaluate<string>(ZOOM_LEVEL), '100%',
+            );
+            const [atX, atY] = await page.evaluate<
+                [number, number]
+            >(PREVIEW_CENTER);
+            assertAlmostEquals(atX, x, 2);
+            assertAlmostEquals(atY, y, 2);
+        });
+    },
+);
+
+Deno.test(
+    'a repaint fits a drawing nobody moved',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openLayoutTest(page, origin);
+            const fit = await page.evaluate<string>(ZOOM_LEVEL);
+            await ringBehind(page, origin, '#flow-preview');
+            await untilDrawn(page);
+            assertStrictEquals(
+                await page.evaluate<string>(ZOOM_LEVEL), fit,
+            );
+            assert(await page.evaluate<boolean>(
+                `${PREVIEW}.scrollWidth <= ${PREVIEW}.clientWidth`
+                + ` && ${PREVIEW}.scrollHeight`
+                + ` <= ${PREVIEW}.clientHeight`,
+            ));
+        });
+    },
+);
+
+Deno.test(
+    'a drag across the drawing outlives another person\'s write',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openLayoutTest(page, origin);
+            await page.click('[data-flow-zoom="actual"]');
+            const { x, y } = await page.center('#flow-preview');
+            await page.press({ x, y });
+            await page.move({ x: x - 20, y });
+            await ringBehind(page, origin, '[data-flow-card]');
+            await stays(page, `${PREVIEW}.scrollLeft`, HELD_MS);
+            const held = await page.evaluate<number>(
+                `${PREVIEW}.scrollLeft`,
+            );
+            await page.evaluate(
+                `${PREVIEW}.dataset.painted = 'before'`,
+            );
+            await page.move({ x: x - 60, y });
+            await page.until(
+                `${PREVIEW}.scrollLeft === ${held + 40}`,
+                'the drag moved the drawing',
+            );
+            await page.release({ x: x - 60, y });
+            await page.until(
+                `${PREVIEW}.dataset.painted === undefined`,
+                'the panel repainted',
+            );
+        });
+    },
+);
```

## A5-code

```diff A5-code
diff --git a/web-app/app/presenters/flow-panel.ts b/web-app/app/presenters/flow-panel.ts
index 49dc11341..3243d1082 100644
--- a/web-app/app/presenters/flow-panel.ts
+++ b/web-app/app/presenters/flow-panel.ts
@@ -124,7 +124,7 @@ export function buildFlowPanel(v: FlowPanelView): SafeHtml {
                 >${
                 iconBarChart(ICON_SIZE.base, '')
             } Statistics</button>
-            <a class="btn btn-primary"
+            <a id="flow-designer-link" class="btn btn-primary"
                 href="${buildPageUrl(
                     'flow-detail', { flowId: v.id },
                 )}">Open in designer</a>
diff --git a/web-app/flows/index.ts b/web-app/flows/index.ts
index 99b1bd743..fea6a6d20 100644
--- a/web-app/flows/index.ts
+++ b/web-app/flows/index.ts
@@ -18,8 +18,10 @@ import {
 } from '../app/icons.ts';
 import { navigateTo } from '../app/navigation.ts';
 import { subscribeResize } from '../app/adapters/index.ts';
-import { CardPicker, repaintPanel } from
-    '../app/card-picker.ts';
+import {
+    CardPicker, repaintInPlace, repaintPanel,
+} from '../app/card-picker.ts';
+import { RingReader } from '../app/ring-reader.ts';
 import { createPageAbort } from '../app/page-lifecycle.ts';
 import { reportFault } from '../app/error-helpers.ts';
 import {
@@ -73,6 +75,7 @@ let listEl: HTMLElement | null = null;
 let panelEl: HTMLElement | null = null;
 let picker: CardPicker | null = null;
 let stopPreviewResize: (() => void) | null = null;
+let rings: RingReader | null = null;
 // The open drawing's zoom: it opens showing the whole flow
 // (its fit), never larger than the designer draws it, and
 // the zoom bar steps it by the designer's step between its
@@ -171,6 +174,14 @@ async function onFlowsLoaded(
     panel.addEventListener(
         'pointerdown', onPreviewPress, { signal },
     );
+    rings = new RingReader({
+        // The panel holds no form.
+        holdsRead: () => false,
+        holdsPaint: () =>
+            panel.querySelector('[data-panning]') !== null,
+        reread: rereadPanel,
+        closes: document,
+    }, signal);
     subscribeFlowChanges(() => void refresh());
 
     const named = params?.id;
@@ -225,7 +236,7 @@ async function openFlow(id: string): Promise<void> {
     const listed = flows.find(f => f.summary.id === id);
     if (!listed) return;
     const ctx = sessionContext();
-    await repaintPanel(panel, () => loadInto({
+    await rings?.reading(() => repaintPanel(panel, () => loadInto({
         container: panel,
         skeleton: buildSkeleton('detail', 1),
         fetch: () => readFlow(ctx, id),
@@ -234,7 +245,7 @@ async function openFlow(id: string): Promise<void> {
             if (openId !== id) return;
             paintFlow(panel, id, listed, read);
         },
-    }));
+    })));
 }
 
 // What the panel paints of one flow.
@@ -299,7 +310,15 @@ async function reloadFlow(id: string): Promise<void> {
     }
     const listed = flows.find(f => f.summary.id === id);
     if (openId !== id || listed === undefined) return;
-    repaintPanel(panel, () => paintFlow(panel, id, listed, read));
+    rings?.paint(() => {
+        // Another flow opened while this paint waited.
+        if (openId !== id) return;
+        const camera = previewCamera(panel);
+        repaintInPlace(
+            panel, () => paintFlow(panel, id, listed, read),
+        );
+        if (camera !== null) keepCamera(panel, camera);
+    });
 }
 
 // A bound record is one of the organization's: a record a
@@ -460,6 +479,67 @@ function zoomPreview(preview: HTMLElement, zoom: number): void {
     }
 }
 
+// Where the person has the drawing: its zoom, and the point
+// of it, in its own units, at the middle of the box.
+type PreviewCamera = {
+    readonly zoom: number;
+    readonly x: number;
+    readonly y: number;
+};
+
+// Where the box's middle is, and how far it sits into the
+// drawing, on the screen.
+function previewMiddle(
+    preview: HTMLElement, svg: SVGSVGElement,
+): { readonly x: number; readonly y: number } {
+    const box = preview.getBoundingClientRect();
+    const drawing = svg.getBoundingClientRect();
+    return {
+        x: box.left + preview.clientWidth / 2 - drawing.left,
+        y: box.top + preview.clientHeight / 2 - drawing.top,
+    };
+}
+
+function previewParts(panel: HTMLElement) {
+    const preview = panel.querySelector<HTMLElement>(
+        '#flow-preview',
+    );
+    const svg = preview?.querySelector('svg');
+    return preview && svg instanceof SVGSVGElement
+        ? { preview, svg }
+        : null;
+}
+
+// Null at the fit, which shows the whole drawing: nobody
+// moved it, and a repaint fits it again.
+function previewCamera(panel: HTMLElement): PreviewCamera | null {
+    const parts = previewParts(panel);
+    if (parts === null || previewZoom === previewFit) return null;
+    const { preview, svg } = parts;
+    const view = svg.viewBox.baseVal;
+    const middle = previewMiddle(preview, svg);
+    return {
+        zoom: previewZoom,
+        x: view.x + middle.x / previewZoom,
+        y: view.y + middle.y / previewZoom,
+    };
+}
+
+function keepCamera(
+    panel: HTMLElement, camera: PreviewCamera,
+): void {
+    const parts = previewParts(panel);
+    if (parts === null) return;
+    const { preview, svg } = parts;
+    zoomPreview(preview, Math.max(previewFit, camera.zoom));
+    const view = svg.viewBox.baseVal;
+    const middle = previewMiddle(preview, svg);
+    preview.scrollLeft +=
+        (camera.x - view.x) * previewZoom - middle.x;
+    preview.scrollTop +=
+        (camera.y - view.y) * previewZoom - middle.y;
+}
+
 // A zoom bar button: a step out or in, the whole flow, or
 // the designer's size.
 function onZoomClick(e: MouseEvent): void {
@@ -509,6 +589,7 @@ function onPreviewPress(e: PointerEvent): void {
         preview.addEventListener(type, () => {
             delete preview.dataset.panning;
             press.abort();
+            rings?.release();
         }, { signal: press.signal });
     }
 }
@@ -524,13 +605,18 @@ function onStatsClick(e: MouseEvent): void {
     });
 }
 
-// A write changed what the page shows: list again. The
-// painted flow, still listed, repaints in place; one not yet
-// painted opens; with the open one gone, the first listed
-// opens, or with none the panel empties.
+// A write changed what the page shows: list again, then
+// ring the panel.
 async function refresh(): Promise<void> {
     flows = await getFlowsWithProjectNames(sessionContext());
     renderList();
+    rings?.ring();
+}
+
+// The painted flow, still listed, repaints in place; one not
+// yet painted opens; with the open one gone, the first
+// listed opens, or with none the panel empties.
+async function rereadPanel(): Promise<void> {
     if (openId !== null && isListed(openId) && openGraph !== null) {
         await reloadFlow(openId);
         return;
```

## A6-tests

```diff A6-tests
diff --git a/tests/browser/organization-objectives.test.ts b/tests/browser/organization-objectives.test.ts
new file mode 100644
index 000000000..505d30d38
--- /dev/null
+++ b/tests/browser/organization-objectives.test.ts
@@ -0,0 +1,140 @@
+import { assertEquals, assertStrictEquals } from '@std/assert';
+import {
+    rewriteBehind, SHIFT, useBrowser, withAdminPage,
+    withHeldRequests,
+    type Origin, type Page,
+} from './fixtures.ts';
+import { registryUrl } from
+    '../../web-app/app/browser-drive.ts';
+import { STARK_ORGANIZATION } from
+    '../../api/mock-data/seed-constants.ts';
+
+const browser = useBrowser();
+const ROW = 'data-objective-id';
+
+function idsOf(selector: string): string {
+    return `[...document.querySelectorAll('${selector}')]`
+        + `.map(row => row.getAttribute('${ROW}'))`;
+}
+
+async function openOrganization(
+    page: Page, origin: Origin,
+): Promise<string[]> {
+    await page.navigate(
+        registryUrl(origin.baseUrl, 'organization'));
+    await page.ready('organization');
+    await page.waitFor(`[${ROW}] .drag-handle`);
+    return await page.evaluate<string[]>(idsOf(`[${ROW}]`));
+}
+
+// Another organization admin moves the last objective first.
+async function moveLastFirst(
+    page: Page, origin: Origin, order: readonly string[],
+): Promise<void> {
+    const last = order.at(-1)!;
+    await rewriteBehind(
+        origin,
+        `organizations/${STARK_ORGANIZATION}/objectives/${last}`,
+        { position: 0 },
+    );
+    await page.until(
+        `${idsOf(`[${ROW}]`)}[0] === ${JSON.stringify(last)}`,
+        'the last objective drawn first',
+    );
+}
+
+Deno.test(
+    'a selected group outlives another person\'s write',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            const order = await openOrganization(page, origin);
+            const group = order.slice(0, 2);
+            for (const id of group) {
+                const at = await page.center(
+                    `[${ROW}="${id}"] .objective-text`);
+                await page.press(at, SHIFT);
+                await page.release(at, SHIFT);
+            }
+            const selected =
+                idsOf(`[data-selecting] [${ROW}][data-selected]`);
+            assertEquals(
+                await page.evaluate<string[]>(selected), group);
+            await moveLastFirst(page, origin, order);
+            assertEquals(
+                await page.evaluate<string[]>(selected), group);
+            // The bar still moves them.
+            await page.click('[data-selection-move="bottom"]');
+            await page.until(
+                `${idsOf(`[${ROW}]`)}.slice(-2).join()`
+                + ` === ${JSON.stringify(group.join())}`,
+                'the group moved to the bottom',
+            );
+        });
+    },
+);
+
+Deno.test(
+    'a focused objective\'s Edit keeps focus through another'
+    + ' person\'s write',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            const order = await openOrganization(page, origin);
+            await page.evaluate(
+                `document.querySelector('[${ROW}="${order[1]}"]`
+                + ` [data-action="edit"]').focus()`,
+            );
+            await moveLastFirst(page, origin, order);
+            assertEquals(
+                await page.evaluate<unknown>(
+                    `[document.activeElement.dataset.action,`
+                    + ` document.activeElement.closest('[${ROW}]')`
+                    + `?.getAttribute('${ROW}')]`,
+                ),
+                ['edit', order[1]],
+            );
+        });
+    },
+);
+
+Deno.test('after Try Again one Save sends one PUT', async () => {
+    await withAdminPage(browser.get(), async (page, origin) => {
+        await withHeldRequests(
+            page, '*/api/*',
+            (request) => request.method === 'GET'
+                && request.url.endsWith(
+                    '/organizations/' + STARK_ORGANIZATION),
+            async (hold) => {
+                await page.navigate(
+                    registryUrl(origin.baseUrl, 'organization'));
+                const retry =
+                    '#organization-content [data-retry-btn]';
+                await hold.answer(await hold.next(), 500);
+                await page.waitFor(retry);
+                hold.stopHolding();
+                await hold.releaseHeld();
+                await page.click(retry);
+                await page.waitFor('[data-org-action="edit"]');
+            },
+        );
+        let puts = 0;
+        await withHeldRequests(
+            page, '*/organizations/' + STARK_ORGANIZATION,
+            (request) => {
+                if (request.method === 'PUT') puts += 1;
+                return false;
+            },
+            async () => {
+                await page.click('[data-org-action="edit"]');
+                await page.waitFor('[data-org-action="save"]');
+                await page.click('[data-org-action="save"]');
+                await page.until(
+                    `document.querySelector('.toast') !== null`
+                    + ` && document.querySelector(`
+                    + `'[data-org-action="edit"]') !== null`,
+                    'the save told',
+                );
+            },
+        );
+        assertStrictEquals(puts, 1);
+    });
+});
diff --git a/tests/organization-sent-invitations.test.ts b/tests/organization-sent-invitations.test.ts
index 1bf2cd374..0fe1c9af3 100644
--- a/tests/organization-sent-invitations.test.ts
+++ b/tests/organization-sent-invitations.test.ts
@@ -132,9 +132,6 @@ Deno.test(
                 if (selector === '#organization-content') {
                     return shell;
                 }
-                if (selector === '#objectives-box') {
-                    return shell;
-                }
                 if (selector === '#sent-invitations-box') {
                     return sentBox;
                 }
```

## A6-code

```diff A6-code
diff --git a/web-app/app/presenters/organization-objectives.ts b/web-app/app/presenters/organization-objectives.ts
index 1c790bc13..465f9339c 100644
--- a/web-app/app/presenters/organization-objectives.ts
+++ b/web-app/app/presenters/organization-objectives.ts
@@ -76,12 +76,14 @@ export class OrganizationObjectivesPresenter {
             `;
         }
         return html`
-            <ul class="objective-list"
-                data-list="active">
-                ${this.#active.map(
-                    o => this.#row(o, false),
-                )}
-            </ul>
+            <div data-active-objectives>
+                <ul class="objective-list"
+                    data-list="active">
+                    ${this.#active.map(
+                        o => this.#row(o, false),
+                    )}
+                </ul>
+            </div>
         `;
     }
 
diff --git a/web-app/app/presenters/organization.ts b/web-app/app/presenters/organization.ts
index 10f0152a7..32c834e1a 100644
--- a/web-app/app/presenters/organization.ts
+++ b/web-app/app/presenters/organization.ts
@@ -263,7 +263,7 @@ function buildPage(
     <div class="organization-overview">
         ${buildPageHeader(headerActions)}
         ${buildOverviewCard(organization, stats, identity)}
-        <div id="objectives-box"></div>
+        <div id="objectives-box" tabindex="-1"></div>
         <div class="organization-usage">
             ${buildUsageCard(organization, stats)}
         </div>
diff --git a/web-app/organization/index.ts b/web-app/organization/index.ts
index 48bc63e60..3cb5af071 100644
--- a/web-app/organization/index.ts
+++ b/web-app/organization/index.ts
@@ -1,4 +1,4 @@
-import { $ } from '../app/dom.ts';
+import { $, $required } from '../app/dom.ts';
 import {
     createPageAbort,
     bindPageListeners,
@@ -67,6 +67,7 @@ import {
 } from '../app/page-performance.ts';
 import { initDragReorder } from '../app/drag-reorder.ts';
 import { ListSelection } from '../app/list-selection.ts';
+import { repaintInPlace } from '../app/card-picker.ts';
 import {
     nextPosition,
 } from '../app/drag-reorder-positions.ts';
@@ -237,6 +238,18 @@ function organizationAndStats(
     ]);
 }
 
+// The active objectives as first drawn: the list, which the
+// reorder and the selection are bound to, and the announcer
+// beside it.
+type ActiveObjectives = {
+    readonly frame: HTMLElement;
+    readonly list: HTMLElement;
+};
+
+let activeObjectives: ActiveObjectives | null = null;
+
+// A later paint gives the first one's list its rows, so the
+// group selected in it stays selected.
 function paintObjectives(
     data: ObjectivesData,
 ): void {
@@ -250,24 +263,33 @@ function paintObjectives(
         );
     const box = $('#objectives-box', document);
     if (!box) return;
-    setHtml(box, presenter.buildBox());
+    repaintInPlace(box, () => {
+        setHtml(box, presenter.buildBox());
+        const frame = $('[data-active-objectives]', box);
+        if (activeObjectives === null) {
+            if (frame !== null) activeObjectives = bindActive(frame);
+            return;
+        }
+        const { frame: kept, list } = activeObjectives;
+        if (frame === null) {
+            list.replaceChildren();
+            return;
+        }
+        list.replaceChildren(
+            ...$required('[data-list="active"]', frame).children,
+        );
+        frame.replaceWith(kept);
+    });
+}
 
-    const activeList = $(
-        '[data-list="active"]', box,
-    );
-    if (!activeList) return;
-    // Each paint draws a new list: the last one's
-    // selection goes with it.
-    objectivesPaint?.abort();
-    const paint = new AbortController();
-    objectivesPaint = paint;
-    const painted = AbortSignal.any([signal, paint.signal]);
+function bindActive(frame: HTMLElement): ActiveObjectives {
+    const list = $required('[data-list="active"]', frame);
     // Objectives open nothing, and have no action that runs
     // on many: a group only moves.
     const selection = new ListSelection<
         HttpMessage<ObjectiveEntity>
     >({
-        list: activeList,
+        list,
         cardAttribute: 'data-objective-id',
         noun: { one: 'objective', many: 'objectives' },
         openId: () => null,
@@ -275,30 +297,27 @@ function paintObjectives(
             const held = heldObjective(id);
             return held === undefined ? [] : [held];
         }),
-        nameOf: m => objectiveName(data, m),
+        nameOf: objectiveName,
         actions: [],
         save: saveObjectivePosition,
         reread: () => void renderObjectives(),
-    }, painted);
+    }, signal);
     initDragReorder(
-        activeList,
+        list,
         '[data-objective-id]',
         'data-objective-id',
         (id, newPosition) =>
             void saveObjectivePosition(id, newPosition),
         selection,
     );
+    return { frame, list };
 }
 
-// The selection on the objectives list last painted.
-let objectivesPaint: AbortController | null = null;
-
 function objectiveName(
-    data: ObjectivesData,
     message: HttpMessage<ObjectiveEntity>,
 ): string {
     const id = message.body().toValue().id;
-    const def = data.defs.get(id);
+    const def = heldObjectives?.defs.get(id);
     if (!def) {
         throw new Error(`objective definition missing for ${id}`);
     }
@@ -392,7 +411,12 @@ export async function init(): Promise<void> {
     if (!container) return;
     pageContainer = container;
     bindStableListeners(container);
+    await load(container);
+}
 
+// The page's reads, which Try Again runs again; what init
+// binds stays bound once.
+async function load(container: HTMLElement): Promise<void> {
     setHtml(
         container,
         buildSkeleton('detail', 4),
@@ -448,7 +472,7 @@ export async function init(): Promise<void> {
         );
         $('[data-retry-btn]', container)
             ?.addEventListener(
-                'click', () => init(),
+                'click', () => void load(container),
                 { signal },
             );
         return;
```

## A7-tests

```diff A7-tests
diff --git a/tests/browser/member-panel.test.ts b/tests/browser/member-panel.test.ts
new file mode 100644
index 000000000..81792062c
--- /dev/null
+++ b/tests/browser/member-panel.test.ts
@@ -0,0 +1,249 @@
+import { assert, assertStrictEquals } from '@std/assert';
+import {
+    rewriteBehind, stays, useBrowser, withAdminPage,
+    withHeldRequests,
+    type Origin, type Page, type PausedRequest,
+} from './fixtures.ts';
+import { registryUrl } from
+    '../../web-app/app/browser-drive.ts';
+import { STARK_ORGANIZATION } from
+    '../../api/mock-data/seed-constants.ts';
+
+const browser = useBrowser();
+// Marcus Johnson, seeded at Stark as a member.
+const PERSON_ID = 'SsVAZghfSzMZRZmxNKIizw';
+const PROFILE_PATH = `organizations/${STARK_ORGANIZATION}`
+    + `/invitations/${STARK_ORGANIZATION}:${PERSON_ID}/profile`;
+const THEIRS = 'Titled Behind';
+// Time enough for a read or a repaint that should not come.
+const HELD_MS = 400;
+const PAGE_TITLE = `[...document.querySelectorAll(`
+    + `'.member-cards-slot p.label')]`
+    + `.find(p => p.textContent.trim() === 'Title')`
+    + `?.nextElementSibling?.textContent.trim()`;
+
+async function openPerson(page: Page, origin: Origin): Promise<void> {
+    await page.navigate(registryUrl(
+        origin.baseUrl, 'members', 'id=' + PERSON_ID,
+    ));
+    await page.ready('members');
+    await page.waitFor('#member-edit-btn');
+}
+
+// Another organization admin's change to the open member.
+function retitleBehind(origin: Origin): Promise<void> {
+    return rewriteBehind(origin, PROFILE_PATH, { title: THEIRS });
+}
+
+function untilRetitled(page: Page): Promise<unknown> {
+    return page.until(
+        `(${PAGE_TITLE}) === ${JSON.stringify(THEIRS)}`,
+        'the panel shows their title',
+    );
+}
+
+async function untilListRepaints(
+    page: Page, write: () => Promise<void>,
+): Promise<void> {
+    await page.evaluate(
+        `document.querySelector('[data-member-id]')`
+        + `.dataset.painted = 'before'`,
+    );
+    await write();
+    await page.until(
+        `document.querySelector(`
+        + `'[data-member-id][data-painted]') === null`,
+        'the list repainted',
+    );
+}
+
+Deno.test(
+    'a focused control keeps focus through another person\'s write',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openPerson(page, origin);
+            await page.evaluate(
+                `document.getElementById('member-edit-btn').focus()`,
+            );
+            await retitleBehind(origin);
+            await untilRetitled(page);
+            assertStrictEquals(
+                await page.evaluate<string>(
+                    'document.activeElement.id',
+                ),
+                'member-edit-btn',
+            );
+        });
+    },
+);
+
+Deno.test('a pressed strength keeps focus', async () => {
+    await withAdminPage(browser.get(), async (page, origin) => {
+        await openPerson(page, origin);
+        await page.evaluate(
+            `document.getElementById('member-edit-btn').click()`,
+        );
+        await page.waitFor('.strength-chip');
+        const pressed = await page.evaluate<string>(
+            `(() => { const c = document.querySelector(`
+            + `'.strength-chip'); c.focus(); c.click();`
+            + ` return c.dataset.strength; })()`,
+        );
+        assertStrictEquals(
+            await page.evaluate<string | undefined>(
+                'document.activeElement.dataset.strength',
+            ),
+            pressed,
+        );
+    });
+});
+
+const REMOVE_OPEN = `document.querySelector(`
+    + `'#confirm-remove-dialog[open]') !== null`;
+
+Deno.test(
+    'an open Remove dialog outlives another person\'s write, and'
+    + ' removes the member',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openPerson(page, origin);
+            await page.evaluate(
+                `document.getElementById('member-remove-btn')`
+                + `.click()`,
+            );
+            await page.waitFor('#confirm-remove-dialog[open]');
+            await untilListRepaints(
+                page, () => retitleBehind(origin),
+            );
+            await stays(page, REMOVE_OPEN, HELD_MS);
+            assert(await page.evaluate<boolean>(REMOVE_OPEN));
+            await page.evaluate(
+                `document.querySelector(`
+                + `'[data-member-action="confirm-remove"]').click()`,
+            );
+            await page.until(
+                `document.querySelector('[data-member-id]') !== null`
+                + ` && document.querySelector(`
+                + `'[data-member-id="${PERSON_ID}"]') === null`,
+                'the member left the list',
+            );
+        });
+    },
+);
+
+// The last read of an open, sent once the person's own have
+// answered.
+function isSeatsRead(request: PausedRequest): boolean {
+    return request.method === 'GET'
+        && request.url.includes('/memberships/?state=accepted');
+}
+
+Deno.test(
+    'a write during the first read is read after it',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openPerson(page, origin);
+            const other = await page.evaluate<string>(
+                `[...document.querySelectorAll('[data-member-id]')]`
+                + `.map(c => c.dataset.memberId)`
+                + `.find(id => id !== ${JSON.stringify(PERSON_ID)})`,
+            );
+            await page.evaluate(
+                `document.querySelector('[data-member-id="${other}"]')`
+                + `.click()`,
+            );
+            await page.until(
+                `document.querySelector('[aria-current="true"]')`
+                + `?.dataset.memberId === ${JSON.stringify(other)}`
+                + ` && document.getElementById('member-edit-btn')`
+                + ` !== null`,
+                'another member open',
+            );
+            await withHeldRequests(
+                page, '*/api/*', isSeatsRead,
+                async (hold) => {
+                    await page.evaluate(
+                        `document.querySelector(`
+                        + `'[data-member-id="${PERSON_ID}"]').click()`,
+                    );
+                    // The title it read is from before the
+                    // write: only a later read can show theirs.
+                    const first = await hold.next();
+                    hold.stopHolding();
+                    await untilListRepaints(
+                        page, () => retitleBehind(origin),
+                    );
+                    await hold.release(first);
+                    await untilRetitled(page);
+                },
+            );
+        });
+    },
+);
+
+Deno.test('one ring reads the open member once', async () => {
+    await withAdminPage(browser.get(), async (page, origin) => {
+        await openPerson(page, origin);
+        await page.evaluate('performance.clearResourceTimings()');
+        await retitleBehind(origin);
+        await untilRetitled(page);
+        // The list reads the roster, and never this.
+        const reads = `performance.getEntriesByType('resource')`
+            + `.filter(e => decodeURIComponent(`
+            + `new URL(e.name).pathname).endsWith(`
+            + `'/invitations/${STARK_ORGANIZATION}:${PERSON_ID}'`
+            + `)).length`;
+        await stays(page, reads, HELD_MS);
+        assertStrictEquals(await page.evaluate<number>(reads), 1);
+    });
+});
+
+Deno.test('after Try Again one invitation posts once', async () => {
+    await withAdminPage(browser.get(), async (page, origin) => {
+        await withHeldRequests(
+            page, '*/api/*',
+            (request) => request.method === 'GET'
+                && request.url.includes('/memberships/'),
+            async (hold) => {
+                await page.navigate(
+                    registryUrl(origin.baseUrl, 'members'),
+                );
+                await hold.answer(await hold.next(), 500);
+                await page.waitFor('#member-list [data-retry-btn]');
+                hold.stopHolding();
+                await hold.releaseHeld();
+                await page.evaluate(
+                    `document.querySelector(`
+                    + `'#member-list [data-retry-btn]').click()`,
+                );
+                await page.waitFor('#member-edit-btn');
+            },
+        );
+        let posts = 0;
+        await withHeldRequests(
+            page, '*/invitations/',
+            (request) => {
+                if (request.method === 'POST') posts += 1;
+                return false;
+            },
+            async () => {
+                await page.evaluate(
+                    `(() => {`
+                    + ` const at = (id) => document`
+                    + `.getElementById(id);`
+                    + ` at('invite-member-btn').click();`
+                    + ` at('invite-email').value`
+                    + ` = 'new.person@example.com';`
+                    + ` at('invite-member-submit').click(); })()`,
+                );
+                await page.until(
+                    `document.getElementById(`
+                    + `'invite-member-report').textContent.trim()`
+                    + ` !== ''`,
+                    'the report',
+                );
+            },
+        );
+        assertStrictEquals(posts, 1);
+    });
+});
diff --git a/tests/browser/member-save-conflict.test.ts b/tests/browser/member-save-conflict.test.ts
index ac816b48a..2aa1803d6 100644
--- a/tests/browser/member-save-conflict.test.ts
+++ b/tests/browser/member-save-conflict.test.ts
@@ -1,7 +1,8 @@
 import { assert, assertEquals } from '@std/assert';
 import {
     adminToken, type Origin, type Page, type PausedRequest,
-    useBrowser, withAdminPage, withHeldRequests,
+    rewriteBehind, stays, stored, useBrowser, withAdminPage,
+    withHeldRequests,
 } from './fixtures.ts';
 import { registryUrl } from
     '../../web-app/app/browser-drive.ts';
@@ -19,6 +20,8 @@ import { operationIdHeader } from '../operation-id-header.ts';
 // the page came from: a save over another organization
 // admin's newer write is refused, never lost.
 const browser = useBrowser();
+// Time enough for a read that should not come.
+const HELD_MS = 400;
 // Claude Opus 4.8, seeded at Stark.
 const AI_ID = 'wUkEhqRIJPaecPaeCOKZUg';
 // The signed-in organization admin.
@@ -122,30 +125,6 @@ const KINDS = {
     },
 } as const satisfies Record<string, Kind>;
 
-async function stored(origin: Origin, path: string): Promise<Stored> {
-    return (await GET<Stored>(
-        origin.db, path, await adminToken(), operationIdHeader(),
-    )).body().toValue();
-}
-
-// Another organization admin's save: the document as it is
-// read now, with `change`, latched on that read.
-async function rewriteBehind(
-    origin: Origin, path: string, change: Stored,
-): Promise<void> {
-    const token = await adminToken();
-    const read = await GET<Stored>(
-        origin.db, path, token, operationIdHeader(),
-    );
-    const { id: _id, ...body } = read.body().toValue();
-    await PUT(
-        origin.db, path, { ...body, ...change }, token,
-        operationIdHeader([
-            ['If-Match', read.query('header.etag').toText()],
-        ]),
-    );
-}
-
 // Ends the member's seat, latched on its read.
 async function removeMembership(
     origin: Origin, id: string,
@@ -543,18 +522,6 @@ function personReadsAfter(mark: number): string {
         + `${JSON.stringify(PERSON_READ)}) && r.sent > ${mark})`;
 }
 
-// A refresh's last request is its seats read, sent once its
-// person read has answered: true once a refresh sent after
-// `mark` has had that answered.
-function refreshAnsweredAfter(mark: number): string {
-    return `(() => {
-        const read = ${personReadsAfter(mark)}[0];
-        return read !== undefined && ${REQUESTS}.some(r =>
-            r.path.endsWith('/memberships/')
-            && r.sent > read.ended && r.ended > 0);
-    })()`;
-}
-
 Deno.test(
     'Cancel shows what another person saved meanwhile',
     async () => {
@@ -571,19 +538,20 @@ Deno.test(
             const mark = await page.evaluate<number>(
                 'performance.now()',
             );
+            await page.evaluate(
+                `document.querySelector('[data-member-id]')`
+                + `.dataset.painted = 'before'`,
+            );
             await rewriteBehind(origin, path, { [kind.field]: 'Theirs' });
             await page.until(
-                refreshAnsweredAfter(mark),
-                'the bell\'s refresh answered',
-            );
-            // A second would be a refresh no write here began,
-            // which could read the title before theirs.
-            assertEquals(
-                await page.evaluate<number>(
-                    `${personReadsAfter(mark)}.length`,
-                ),
-                1,
+                `document.querySelector(`
+                + `'[data-member-id][data-painted]') === null`,
+                'the list repainted',
             );
+            // The open form holds the panel's read.
+            const reads = `${personReadsAfter(mark)}.length`;
+            await stays(page, reads, HELD_MS);
+            assertEquals(await page.evaluate<number>(reads), 0);
             await clickCancel(page);
             await readModeShows(page, kind, 'Theirs');
         });
@@ -632,9 +600,8 @@ const TITLE_SAVED = 'Chief Operating Officer';
 const PHONE_THEIRS = '+1 (555) 000-1111';
 const PHONE_MINE = '+1 (555) 987-6543';
 
-// The profile PUT's own notify also starts a refresh that
-// supersedes the read, so this case pins the behavior but
-// does not isolate the PII-hop failure path.
+// The title lands and the phone does not. The page holds the
+// head the title landed, and Cancel reads the phone again.
 Deno.test(
     'Cancel after a refused contact hop shows the stored phone,'
     + ' and the next save lands',
diff --git a/tests/browser/membership-profile.test.ts b/tests/browser/membership-profile.test.ts
index 821807a98..f67762228 100644
--- a/tests/browser/membership-profile.test.ts
+++ b/tests/browser/membership-profile.test.ts
@@ -1,11 +1,10 @@
-import { assert, assertEquals, assertNotEquals } from '@std/assert';
+import { assertEquals, assertNotEquals } from '@std/assert';
 import {
     type Origin, type Page, type PausedRequest, stays, useBrowser,
-    withAdminPage, withHeldRequests,
+    withAdminPage, withHeldRequests, writeBehindPages,
 } from './fixtures.ts';
 import { registryUrl } from
     '../../web-app/app/browser-drive.ts';
-import { sleep } from '../../web-app/app/cdp-client.ts';
 import {
     ORGANIZATION_TWO,
     STARK_ORGANIZATION,
@@ -205,13 +204,7 @@ function isPiiPut(request: PausedRequest): boolean {
         && request.url.endsWith('/pii');
 }
 
-// The organization admin's detail page in edit mode, its
-// title and phone edited: the title rides the profile hop,
-// the phone the contact hop. Both are set in one task, so a
-// bell's repaint drops neither.
-async function editTitleAndPhone(
-    page: Page, origin: Origin,
-): Promise<void> {
+async function openAdmin(page: Page, origin: Origin): Promise<void> {
     await page.navigate(registryUrl(
         origin.baseUrl,
         'members',
@@ -219,6 +212,13 @@ async function editTitleAndPhone(
     ));
     await page.ready('members');
     await page.waitFor('#member-edit-btn');
+}
+
+// Opens the form and edits the title and the phone: the
+// title rides the profile hop, the phone the contact hop.
+// Both are set in one task, so a bell's repaint drops
+// neither.
+async function editTitleAndPhone(page: Page): Promise<void> {
     await page.evaluate(`document.querySelector(`
         + `'#member-edit-btn').click()`);
     await page.waitFor('#member-title');
@@ -248,7 +248,8 @@ Deno.test(
                 const token = await organizationToken(
                     ADMIN_MEMBER_ID, STARK_ORGANIZATION,
                 );
-                await editTitleAndPhone(page, origin);
+                await openAdmin(page, origin);
+                await editTitleAndPhone(page);
                 await withHeldRequests(
                     page, '*/identities/*', isPiiPut,
                     async (hold) => {
@@ -311,84 +312,37 @@ const PAGE_PHONE = `[...document.querySelectorAll(`
 const STAY_MS = 1500;
 
 // The refresh's admin-seat read, which it sends after its
-// member read has answered.
+// member read has answered. The list beside the panel reads
+// its roster at the same address.
 function isSeatsRead(request: PausedRequest): boolean {
     return request.method === 'GET'
         && request.url.includes('/memberships/?state=accepted');
 }
 
-// The refreshes the profile's write starts before the
-// contact hop lands: one by the local send, and one when the
-// stream rings the writer's tab for that same write (bell
-// reaches the browser, Decision 11). The page hears every
-// member channel with one handler, so the ring, which
-// wakes them all at once, is one refresh.
-const REFRESHES_BEFORE_CONTACT_HOP = 2;
-// The members list beside the panel hears those same two
-// with one handler of its own, and reads its roster at the
-// seats read's own address once for each.
-const LIST_READS_BEFORE_CONTACT_HOP = 2;
+// One ring, read by the panel and by the list.
+const SEATS_READS_OF_A_RING = 2;
 
-// The profile's bell starts refreshes whose member reads
-// answer before the contact hop lands. Held at their next
-// read, they resolve after the save's reload: none may bring
-// back the phone the page's own write replaced.
+// A bell's refresh whose member read answered before the
+// edit began, held at its next read until the save has
+// landed: it may not bring back the phone the save replaced.
 Deno.test(
-    'a refresh sent before the contact hop never undoes the save',
+    'a refresh sent before the edit never undoes the save',
     async () => {
         await withAdminPage(
             browser.get(),
             async (page, origin) => {
-                await editTitleAndPhone(page, origin);
-                // Which request each held one is, in order.
-                const kinds: string[] = [];
+                await openAdmin(page, origin);
                 await withHeldRequests(
-                    page, '*/api/*',
-                    (request) => {
-                        const kind = isPiiPut(request)
-                            ? 'pii'
-                            : isSeatsRead(request)
-                            ? 'seats'
-                            : undefined;
-                        if (kind !== undefined) kinds.push(kind);
-                        return kind !== undefined;
-                    },
+                    page, '*/api/*', isSeatsRead,
                     async (hold) => {
-                        await page.evaluate(`document.querySelector(`
-                            + `'#member-save-btn').click()`);
-                        // A seats read is sent only once its
-                        // refresh's member read has answered,
-                        // which the held contact hop precedes.
+                        await writeBehindPages(origin);
                         await hold.heldAtLeast(
-                            1 + REFRESHES_BEFORE_CONTACT_HOP
-                            + LIST_READS_BEFORE_CONTACT_HOP,
+                            SEATS_READS_OF_A_RING,
                         );
-                        // A surplus refresh would be held in
-                        // this window too, and counted.
-                        await sleep(STAY_MS);
                         hold.stopHolding();
-                        // The list's reads go out at once, so
-                        // they may come before the contact hop.
-                        assertEquals([...kinds].sort(), [
-                            'pii',
-                            ...Array(
-                                REFRESHES_BEFORE_CONTACT_HOP
-                                + LIST_READS_BEFORE_CONTACT_HOP,
-                            ).fill('seats'),
-                        ]);
-                        // Each held request, in the order it
-                        // was held: the contact hop goes on
-                        // now, and the seats reads once the
-                        // save has landed.
-                        const seats: string[] = [];
-                        let pii: string | undefined;
-                        for (const kind of kinds) {
-                            const id = await hold.next();
-                            if (kind === 'pii') pii = id;
-                            else seats.push(id);
-                        }
-                        assert(pii !== undefined, 'the contact hop');
-                        await hold.release(pii);
+                        await editTitleAndPhone(page);
+                        await page.evaluate(`document.querySelector(`
+                            + `'#member-save-btn').click()`);
                         await page.until(
                             `[...document.querySelectorAll(`
                             + `'.toast')].some(t => t.textContent`
@@ -399,9 +353,7 @@ Deno.test(
                             + JSON.stringify(EDITED_PHONE),
                             'saved, in read mode, with the new phone',
                         );
-                        for (const id of seats) {
-                            await hold.release(id);
-                        }
+                        await hold.releaseHeld();
                         await stays(page, PAGE_PHONE, STAY_MS);
                     },
                 );
```

## A7-code

```diff A7-code
diff --git a/web-app/members/index.ts b/web-app/members/index.ts
index f231dc7a2..1e9931b18 100644
--- a/web-app/members/index.ts
+++ b/web-app/members/index.ts
@@ -120,14 +120,6 @@ function currentMemberId(): string {
 export async function init(
     params?: Record<string, string>,
 ): Promise<void> {
-    const memberList = $required(
-        '#member-list', document,
-    );
-    const panel = $required('#member-panel', document);
-    // The named member's read, so the page is ready once
-    // both sides have painted.
-    let opened: Promise<void> = Promise.resolve();
-
     populateIcons([
         ['#add-member-btn-icon', iconPersonPlus(ICON_SIZE.base, '')],
         ['#member-search-icon', iconSearch(ICON_SIZE.base, '')],
@@ -164,12 +156,27 @@ export async function init(
         );
     }
 
+    await load(params);
+}
+
+// The page's reads, which Try Again runs again; what init
+// binds stays bound once.
+async function load(
+    params: Record<string, string> | undefined,
+): Promise<void> {
+    const memberList = $required(
+        '#member-list', document,
+    );
+    const panel = $required('#member-panel', document);
+    // The named member's read, so the page is ready once
+    // both sides have painted.
+    let opened: Promise<void> = Promise.resolve();
     const ctx = sessionContext();
     await loadInto({
         container: memberList,
         skeleton: buildSkeleton('table', 5),
         fetch: async () => ({ members: await getMembers(ctx) }),
-        retry: () => init(params),
+        retry: () => load(params),
         onData: loaded => {
             membersState =
                 buildInitialManagedMembersState(
diff --git a/web-app/members/member-panel.ts b/web-app/members/member-panel.ts
index 9c3c01512..bfc2f51a9 100644
--- a/web-app/members/member-panel.ts
+++ b/web-app/members/member-panel.ts
@@ -4,7 +4,9 @@ import {
     $required,
 } from '../app/dom.ts';
 import { setHtml } from '../app/safe-html.ts';
-import { repaintPanel } from '../app/card-picker.ts';
+import { repaintInPlace, repaintPanel } from
+    '../app/card-picker.ts';
+import { RingReader } from '../app/ring-reader.ts';
 import {
     HumanMemberDetailPresenter,
     HumanMemberDetailEditPresenter,
@@ -39,6 +41,7 @@ import { trimStrings } from '../app/format.ts';
 import {
     closeDialog,
     handleDialogClick,
+    holdsOpenDialog,
     isDialogOpen,
 } from '../app/dialog.ts';
 import {
@@ -146,17 +149,7 @@ type MemberRead =
 let state: PageState | null = null;
 let pageContainer: HTMLElement | null = null;
 let removal: SeatRemoval | null = null;
-// Each read of the member takes a ticket as it is sent, and
-// lands only if no read sent after it has landed: a bell's
-// read sent before the page's own write never replaces the
-// save's reload, or a later bell's read. A refresh that edit
-// mode ignores lands nothing.
-let readsSent = 0;
-let readLanded = 0;
-// A read the edit form ignored, or a save that failed,
-// left the member stale: the form stays, and closing it
-// reads the member again.
-let stale = false;
+let rings: RingReader | null = null;
 let panelEl: HTMLElement | null = null;
 let memberId: string | null = null;
 
@@ -215,9 +208,11 @@ function buildPresenter():
 }
 
 function rerender(): void {
-    if (!pageContainer) return;
-    buildPresenter()
-        .renderUpdate(pageContainer);
+    const at = pageContainer;
+    if (!at) return;
+    repaintInPlace(
+        requirePanel(), () => buildPresenter().renderUpdate(at),
+    );
 }
 
 // Try human, then AI, then service. A null human read, a
@@ -299,13 +294,19 @@ export function initMemberPanel(
     pageContainer = null;
     memberId = null;
     state = null;
-    stale = false;
     bindStableListeners(panel, signal);
+    const reader = new RingReader({
+        holdsRead: memberIsEditing,
+        holdsPaint: () => holdsOpenDialog(panel),
+        reread: reloadMember,
+        closes: document,
+    }, signal);
+    rings = reader;
     subscribeToAny([
         subscribeHumanMemberChanges,
         subscribeAIMemberChanges,
         subscribeServiceMemberChanges,
-    ], () => void refresh());
+    ], () => reader.ring());
 }
 
 export function openMemberId(): string | null {
@@ -330,9 +331,8 @@ export async function openMember(id: string): Promise<void> {
     // A member opens at its top, wherever the panel's own
     // scroll left the last one.
     panel.scrollTop = 0;
-    stale = false;
     const ctx = sessionContext();
-    await repaintPanel(panel, () => loadInto({
+    await rings?.reading(() => repaintPanel(panel, () => loadInto({
         container: next,
         skeleton: buildSkeleton('detail', 4),
         fetch: () => loadMemberDetail(ctx, id),
@@ -352,7 +352,7 @@ export async function openMember(id: string): Promise<void> {
             state = reduceSave(load.read);
             buildPresenter().renderShell(next);
         },
-    }));
+    })));
 }
 
 function showMemberGone(at: HTMLElement): void {
@@ -454,38 +454,29 @@ export function reduceServiceMemberSave(
     };
 }
 
-async function refresh(): Promise<void> {
+// The open member, read again and painted over in place.
+async function reloadMember(): Promise<void> {
     const id = memberId;
     const container = pageContainer;
     if (!container || !state || id === null) return;
     const ctx = sessionContext();
-    const ticket = ++readsSent;
     const load = await loadMemberDetail(ctx, id);
     // Another member opened while this one was read.
     if (pageContainer !== container || !state) return;
-    if (load !== null) {
-        removal = seatRemovalOf(
-            load.adminSeatIds, id, ctx.identity.id,
-        );
-    }
-    if (ticket > readLanded) {
-        const next = reduceRefresh(
-            state, load === null ? null : load.read,
-        );
-        if (next !== state) {
-            readLanded = ticket;
-            stale = false;
-        } else if (state.kind === 'editing') {
-            stale = true;
-        }
-        state = next;
-    }
-    rerender();
+    if (load === null || !rings?.mayTake()) return;
+    removal = seatRemovalOf(
+        load.adminSeatIds, id, ctx.identity.id,
+    );
+    state = reduceRefresh(state, load.read);
+    rings.paint(() => {
+        // Another member opened while this paint waited.
+        if (pageContainer === container) rerender();
+    });
 }
 
 // A save's request failed, so the page may hold a head that
-// is no longer stored. An open form stays, and Cancel reads
-// again; a form Cancel has already closed reads again now.
+// is no longer stored and is owed a read: an open form
+// stays, and closing it reads again.
 function reportSaveFault(
     ctx: RequestContext,
     container: HTMLElement | null,
@@ -494,12 +485,29 @@ function reportSaveFault(
 ): void {
     reportFault(ctx, title, err);
     // Another member opened while this one saved.
-    if (pageContainer !== container) return;
-    if (state?.kind === 'editing') {
-        stale = true;
-        return;
-    }
-    void refresh();
+    if (pageContainer === container) rings?.ring();
+}
+
+// A save's reload closes its form on what is stored now.
+async function showSaved(
+    ctx: RequestContext,
+    container: HTMLElement | null,
+    failure: string,
+    read: () => Promise<MemberRead>,
+): Promise<void> {
+    await rings?.reading(async () => {
+        let fresh: MemberRead;
+        try {
+            fresh = await read();
+        } catch (err) {
+            reportSaveFault(ctx, container, failure, err);
+            return;
+        }
+        // Another member opened while this one saved.
+        if (pageContainer !== container) return;
+        state = reduceSave(fresh);
+        rerender();
+    });
 }
 
 function bindStableListeners(
@@ -630,10 +638,7 @@ function cancelEdit(): void {
     const { draft: _draft, ...held } = state;
     state = { ...held, kind: 'reading' };
     rerender();
-    if (stale) {
-        stale = false;
-        void refresh();
-    }
+    rings?.release();
 }
 
 function onInput(e: Event): void {
@@ -719,6 +724,8 @@ async function performRemove(): Promise<void> {
         await postMembershipRemoval(ctx, state.member);
     } catch (err) {
         reportFault(ctx, 'Failed to remove member', err);
+        // Read again, so the next try names the newest head.
+        rings?.ring();
         return;
     }
     showToast('Member removed', 'success');
@@ -800,7 +807,7 @@ async function saveHumanMember(
             throw new Error('state not initialized');
         }
         state = reduceProfileSave(state, saved);
-        rerender();
+        if (state.kind === 'reading') rerender();
     }
     if (piiPatch !== undefined) {
         try {
@@ -816,32 +823,18 @@ async function saveHumanMember(
         }
     }
     showToast('Member saved', 'success');
-    const ticket = ++readsSent;
-    let fresh;
-    try {
-        fresh = await getHumanMember(ctx, memberId);
-    } catch (err) {
-        reportSaveFault(
-            ctx, container, 'Failed to reload member', err,
-        );
-        return;
-    }
-    if (fresh === null) {
-        reportSaveFault(
-            ctx, container, 'Failed to reload member',
-            new Error('the member read returned nothing'),
-        );
-        return;
-    }
-    // Another member opened while this one saved.
-    if (pageContainer !== container) return;
-    // A later read has landed, which only a page in read
-    // mode takes: it is newer than this one.
-    if (ticket < readLanded) return;
-    readLanded = ticket;
-    stale = false;
-    state = reduceSave(fresh);
-    rerender();
+    await showSaved(
+        ctx, container, 'Failed to reload member',
+        async () => {
+            const fresh = await getHumanMember(ctx, memberId);
+            if (fresh === null) {
+                throw new Error(
+                    'the member read returned nothing',
+                );
+            }
+            return fresh;
+        },
+    );
 }
 
 async function saveAIMember(
@@ -875,30 +868,15 @@ async function saveAIMember(
             throw new Error('state not initialized');
         }
         state = reduceAIMemberSave(state, saved);
-        rerender();
+        if (state.kind === 'reading') rerender();
     }
     showToast(
         'AI member saved', 'success',
     );
-    const ticket = ++readsSent;
-    let fresh;
-    try {
-        fresh = await getAIMember(ctx, memberId);
-    } catch (err) {
-        reportSaveFault(
-            ctx, container, 'Failed to reload AI member', err,
-        );
-        return;
-    }
-    // Another member opened while this one saved.
-    if (pageContainer !== container) return;
-    // A later read has landed, which only a page in read
-    // mode takes: it is newer than this one.
-    if (ticket < readLanded) return;
-    readLanded = ticket;
-    stale = false;
-    state = reduceSave(fresh);
-    rerender();
+    await showSaved(
+        ctx, container, 'Failed to reload AI member',
+        () => getAIMember(ctx, memberId),
+    );
 }
 
 async function saveServiceMember(
@@ -941,29 +919,13 @@ async function saveServiceMember(
             throw new Error('state not initialized');
         }
         state = reduceServiceMemberSave(state, saved);
-        rerender();
+        if (state.kind === 'reading') rerender();
     }
     showToast(
         'Service member saved', 'success',
     );
-    const ticket = ++readsSent;
-    let fresh;
-    try {
-        fresh = await getServiceMember(ctx, memberId);
-    } catch (err) {
-        reportSaveFault(
-            ctx, container,
-            'Failed to reload service member', err,
-        );
-        return;
-    }
-    // Another member opened while this one saved.
-    if (pageContainer !== container) return;
-    // A later read has landed, which only a page in read
-    // mode takes: it is newer than this one.
-    if (ticket < readLanded) return;
-    readLanded = ticket;
-    stale = false;
-    state = reduceSave(fresh);
-    rerender();
+    await showSaved(
+        ctx, container, 'Failed to reload service member',
+        () => getServiceMember(ctx, memberId),
+    );
 }
```

## A8-tests

```diff A8-tests
diff --git a/tests/browser/identities.test.ts b/tests/browser/identities.test.ts
new file mode 100644
index 000000000..b171b92d8
--- /dev/null
+++ b/tests/browser/identities.test.ts
@@ -0,0 +1,215 @@
+import { assertStrictEquals, assertStringIncludes } from
+    '@std/assert';
+import {
+    adminToken, rewriteBehind, stays, stored, useBrowser,
+    withAdminPage, withHeldRequests,
+    type Origin, type Page,
+} from './fixtures.ts';
+import { registryUrl } from
+    '../../web-app/app/browser-drive.ts';
+import { PUT } from '../in-page-facade.ts';
+import { operationIdHeader } from '../operation-id-header.ts';
+
+const browser = useBrowser();
+// Marcus Johnson, and the service account GPT-5.5 acts as.
+const PERSON_ID = 'SsVAZghfSzMZRZmxNKIizw';
+const SERVICE_ID = 'TUEVODaACdRpdCoetLSzZg';
+const PII_PATH = `identities/${PERSON_ID}/pii`;
+const REGISTRATION_PATH = `identities/${SERVICE_ID}/registration`;
+const RENAMED = 'Renamed Behind';
+// Time enough for a read or a repaint that should not come.
+const HELD_MS = 400;
+const PANEL_NAME = `document.querySelector(`
+    + `'#identity-panel h2')?.textContent.trim()`;
+
+async function openIdentity(
+    page: Page, origin: Origin, id: string,
+): Promise<void> {
+    await page.navigate(
+        registryUrl(origin.baseUrl, 'identities', 'id=' + id),
+    );
+    await page.ready('identities');
+    await page.waitFor('#identity-panel h2');
+}
+
+function untilRenamed(page: Page): Promise<unknown> {
+    return page.until(
+        `${PANEL_NAME} === ${JSON.stringify(RENAMED)}`,
+        'the panel renamed',
+    );
+}
+
+Deno.test(
+    'a focused control keeps focus through another person\'s write',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openIdentity(page, origin, PERSON_ID);
+            const providers = `document.querySelector(`
+                + `'#identity-panel [data-identity-link="providers"]')`;
+            await page.evaluate(`${providers}.focus()`);
+            await rewriteBehind(origin, PII_PATH, { name: RENAMED });
+            await untilRenamed(page);
+            assertStrictEquals(
+                await page.evaluate<boolean>(
+                    `document.activeElement === ${providers}`,
+                ),
+                true,
+            );
+        });
+    },
+);
+
+Deno.test(
+    'a write during the first read is read after it',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await openIdentity(page, origin, SERVICE_ID);
+            await page.evaluate(
+                'performance.clearResourceTimings()',
+            );
+            await withHeldRequests(
+                page, '*/api/*',
+                (request) => request.method === 'GET'
+                    && new URL(request.url).pathname
+                        .endsWith('/identities/' + PERSON_ID),
+                async (hold) => {
+                    await page.evaluate(
+                        `document.querySelector(`
+                        + `'[data-identity-id="${PERSON_ID}"]')`
+                        + `.click()`,
+                    );
+                    const first = await hold.next();
+                    hold.stopHolding();
+                    // Its other read, of the name, is from
+                    // before the write: only a later read can
+                    // show the new one.
+                    await page.until(
+                        `performance.getEntriesByType('resource')`
+                        + `.some(e => new URL(e.name).pathname`
+                        + `.endsWith(${JSON.stringify(
+                            '/' + PII_PATH,
+                        )}))`,
+                        'the old name read',
+                    );
+                    await page.evaluate(
+                        `document.querySelector(`
+                        + `'[data-identity-id]')`
+                        + `.dataset.painted = 'before'`,
+                    );
+                    await rewriteBehind(
+                        origin, PII_PATH, { name: RENAMED },
+                    );
+                    await page.until(
+                        `document.querySelector(`
+                        + `'[data-identity-id][data-painted]')`
+                        + ` === null`,
+                        'the list repainted',
+                    );
+                    await hold.release(first);
+                    await untilRenamed(page);
+                },
+            );
+        });
+    },
+);
+
+function type(
+    page: Page, selector: string, value: string,
+): Promise<unknown> {
+    return page.evaluate(
+        `document.querySelector('${selector}').value`
+        + ` = ${JSON.stringify(value)}`,
+    );
+}
+
+// The form is filled from the registration the panel holds:
+// a save over a newer one is refused, not a newer one lost.
+Deno.test(
+    'a registration is never saved over another person\'s',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await PUT(
+                origin.db, REGISTRATION_PATH, {
+                    grant_types: 'client_credentials',
+                    redirect_uris: '',
+                    jwks: '{"keys":[]}',
+                    aud: 'first',
+                    status: 'active',
+                },
+                await adminToken(), operationIdHeader(),
+            );
+            await openIdentity(page, origin, SERVICE_ID);
+            const open = `document.querySelector(`
+                + `'[data-identity-action="registration"]').click()`;
+            await page.evaluate(open);
+            await page.waitFor('#client-registration-dialog[open]');
+            await type(page, '#reg-aud', 'mine');
+            await page.evaluate(
+                `document.querySelector('[data-identity-id]')`
+                + `.dataset.painted = 'before'`,
+            );
+            await rewriteBehind(
+                origin, REGISTRATION_PATH,
+                { aud: 'theirs', grant_types: 'refresh_token' },
+            );
+            await page.until(
+                `document.querySelector(`
+                + `'[data-identity-id][data-painted]') === null`,
+                'the list repainted',
+            );
+            const aud = `document.querySelector('#reg-aud').value`;
+            await stays(page, aud, HELD_MS);
+            await page.evaluate(
+                `document.querySelector(`
+                + `'#client-registration-submit').click()`,
+            );
+            await page.until(
+                `document.querySelector('.toast') !== null`,
+                'the outcome',
+            );
+            assertStringIncludes(
+                await page.evaluate<string>(
+                    `document.querySelector('.toast').textContent`,
+                ),
+                'this changed since you opened it',
+            );
+            assertStrictEquals(
+                (await stored(origin, REGISTRATION_PATH)).aud,
+                'theirs',
+            );
+            assertStrictEquals(
+                await page.evaluate<string>(aud), 'mine',
+            );
+            // Closed, the panel reads theirs, and the form
+            // opens on it.
+            await page.evaluate(
+                `document.querySelector(`
+                + `'[data-dialog-cancel="client-registration"]')`
+                + `.click()`,
+            );
+            await page.until(
+                `document.querySelector('#identity-panel')`
+                + `.textContent.includes('refresh_token')`,
+                'the panel shows theirs',
+            );
+            await page.evaluate(open);
+            assertStrictEquals(
+                await page.evaluate<string>(aud), 'theirs',
+            );
+        });
+    },
+);
+
+Deno.test('one ring reads the open identity once', async () => {
+    await withAdminPage(browser.get(), async (page, origin) => {
+        await openIdentity(page, origin, PERSON_ID);
+        await page.evaluate('performance.clearResourceTimings()');
+        await rewriteBehind(origin, PII_PATH, { name: RENAMED });
+        await untilRenamed(page);
+        const reads = `performance.getEntriesByType('resource')`
+            + `.filter(e => new URL(e.name).pathname`
+            + `.endsWith('/identities/${PERSON_ID}')).length`;
+        await stays(page, reads, HELD_MS);
+        assertStrictEquals(await page.evaluate<number>(reads), 1);
+    });
+});
```

## A8-code

```diff A8-code
diff --git a/web-app/identities/identity-panel.ts b/web-app/identities/identity-panel.ts
index aaad22308..faed8987b 100644
--- a/web-app/identities/identity-panel.ts
+++ b/web-app/identities/identity-panel.ts
@@ -1,5 +1,8 @@
 import { $required, createElement } from '../app/dom.ts';
-import { repaintPanel } from '../app/card-picker.ts';
+import { repaintInPlace, repaintPanel } from
+    '../app/card-picker.ts';
+import { RingReader } from '../app/ring-reader.ts';
+import { reportFault } from '../app/error-helpers.ts';
 import { showToast } from '../app/toast.ts';
 import { log } from '../app/logger.ts';
 import {
@@ -35,7 +38,6 @@ import {
 } from '../../shared/types.ts';
 import {
     IdentityDetailPresenter,
-    type IdentityDetailView,
 } from '../app/presenters/index.ts';
 
 // The panel the identities page opens an identity in, and
@@ -44,6 +46,7 @@ let panelEl: HTMLElement | null = null;
 let pageContainer: HTMLElement | null = null;
 let currentId: string | null = null;
 let lastLoaded: LoadedIdentity | null = null;
+let rings: RingReader | null = null;
 
 function requirePanel(): HTMLElement {
     if (panelEl === null) {
@@ -90,15 +93,28 @@ async function loadIdentity(
     };
 }
 
-function buildView(
-    loaded: LoadedIdentity,
-): IdentityDetailView {
-    return {
-        identity: loaded.identity,
-        pii: loaded.pii,
-        service: loaded.service,
-        registration: loaded.registration,
-    };
+type IdentityRead = {
+    readonly loaded: LoadedIdentity;
+    readonly defaultOrganization: Awaited<
+        ReturnType<typeof defaultOrganizationHtml>
+    >;
+};
+
+// Everything the panel paints of one identity.
+async function readIdentity(id: string): Promise<IdentityRead> {
+    const [loaded, defaultOrganization] = await Promise.all([
+        loadIdentity(id),
+        defaultOrganizationHtml(id),
+    ]);
+    return { loaded, defaultOrganization };
+}
+
+function presenterOf(read: IdentityRead): IdentityDetailPresenter {
+    const { identity, pii, service, registration } = read.loaded;
+    return new IdentityDetailPresenter({
+        identity, pii, service, registration,
+        defaultOrganization: read.defaultOrganization,
+    });
 }
 
 async function defaultOrganizationHtml(
@@ -140,7 +156,18 @@ export function initIdentityPanel(
     currentId = null;
     lastLoaded = null;
     bindListeners(panel, signal);
-    subscribeIdentityChanges(() => void refresh());
+    const reader = new RingReader({
+        // Filled from the held registration.
+        holdsRead: () => document.querySelector(
+            '#client-registration-dialog[open]',
+        ) !== null,
+        // The panel draws no dialog.
+        holdsPaint: () => false,
+        reread: rereadIdentity,
+        closes: document,
+    }, signal);
+    rings = reader;
+    subscribeIdentityChanges(() => reader.ring());
 }
 
 export function openIdentityId(): string | null {
@@ -158,41 +185,33 @@ export async function openIdentity(id: string): Promise<void> {
     // An identity opens at its top, wherever the panel's
     // own scroll left the last one.
     panel.scrollTop = 0;
-    await repaintPanel(panel, () => loadInto({
+    await rings?.reading(() => repaintPanel(panel, () => loadInto({
         container: next,
         skeleton: buildSkeleton('detail', 4),
-        fetch: () => loadIdentity(id),
+        fetch: () => readIdentity(id),
         retry: () => openIdentity(id),
-        onData: async loaded => {
-            const defaultOrganization =
-                await defaultOrganizationHtml(
-                    loaded.identity.idForLink(),
-                );
+        onData: read => {
             // A later pick has opened another identity.
             if (pageContainer !== next) return;
-            lastLoaded = loaded;
-            new IdentityDetailPresenter({
-                ...buildView(loaded),
-                defaultOrganization,
-            }).renderShell(next);
+            lastLoaded = read.loaded;
+            presenterOf(read).renderShell(next);
         },
-    }));
+    })));
 }
 
-async function refresh(): Promise<void> {
+// The open identity, read again and painted over in place.
+async function rereadIdentity(): Promise<void> {
     const id = currentId;
     const container = pageContainer;
     if (id === null || !container || !lastLoaded) return;
-    const loaded = await loadIdentity(id);
-    const defaultOrganization =
-        await defaultOrganizationHtml(id);
+    const read = await readIdentity(id);
     // Another identity opened while this one was read.
-    if (pageContainer !== container) return;
-    lastLoaded = loaded;
-    new IdentityDetailPresenter({
-        ...buildView(loaded),
-        defaultOrganization,
-    }).renderUpdate(container);
+    if (pageContainer !== container || !rings?.mayTake()) return;
+    lastLoaded = read.loaded;
+    repaintInPlace(
+        requirePanel(),
+        () => presenterOf(read).renderUpdate(container),
+    );
 }
 
 function bindListeners(
@@ -312,10 +331,11 @@ async function performRemove(): Promise<void> {
             'identities', err,
         );
         showToast('Failed to remove PII', 'error');
+        // The next try names the newest head.
+        rings?.ring();
         return;
     }
     showToast('Personal information removed', 'success');
-    await refresh();
 }
 
 function registrationField(
@@ -359,9 +379,10 @@ async function saveRegistration(): Promise<void> {
         );
         return;
     }
+    const ctx = sessionContext();
     try {
         await putClientRegistration(
-            sessionContext(), currentId, {
+            ctx, currentId, {
                 grantTypes,
                 redirectUris: registrationField(
                     '#reg-redirect-uris',
@@ -374,34 +395,27 @@ async function saveRegistration(): Promise<void> {
             lastLoaded.registration,
         );
     } catch (err) {
-        log.error(
-            'putClientRegistration failed',
-            'identities', err,
-        );
-        showToast('Failed to save registration', 'error');
+        reportFault(ctx, 'Failed to save registration', err);
+        // Closing the form reads what is stored now.
+        rings?.ring();
         return;
     }
     showToast('Client registration saved', 'success');
     closeDialog('client-registration');
-    await refresh();
 }
 
 async function deregisterClient(): Promise<void> {
     if (!currentId || !lastLoaded) return;
+    const ctx = sessionContext();
     try {
         await deleteClientRegistration(
-            sessionContext(), currentId,
-            lastLoaded.registration,
+            ctx, currentId, lastLoaded.registration,
         );
     } catch (err) {
-        log.error(
-            'deleteClientRegistration failed',
-            'identities', err,
-        );
-        showToast('Failed to deregister client', 'error');
+        reportFault(ctx, 'Failed to deregister client', err);
+        rings?.ring();
         return;
     }
     showToast('Client registration removed', 'success');
     closeDialog('client-registration');
-    await refresh();
 }
```

## C1-tests

```diff C1-tests
diff --git a/tests/browser/flow-canvas-box.test.ts b/tests/browser/flow-canvas-box.test.ts
index 8342efb61..e7b4b18e4 100644
--- a/tests/browser/flow-canvas-box.test.ts
+++ b/tests/browser/flow-canvas-box.test.ts
@@ -144,19 +144,19 @@ Deno.test(
 
 // Below lg the stats bar takes a second row inside the
 // header, which keeps the designer's height. At 800 the
-// designer's own header outgrows its page (the page scrolls
-// sideways and its canvas runs past the window), so the
-// canvases are compared where the designer fits.
+// designer's own header wraps and grows, so the canvases
+// stand as wide as each other there and not as high.
 const TWO_ROW_WINDOWS: ReadonlyArray<{
-    size: Size; designerFits: boolean;
+    size: Size; designerWraps: boolean;
 }> = [
-    { size: { width: 800, height: 700 }, designerFits: false },
-    { size: { width: 900, height: 700 }, designerFits: true },
+    { size: { width: 800, height: 700 }, designerWraps: true },
+    { size: { width: 900, height: 700 }, designerWraps: false },
 ];
 type Rows = {
     back: number; badge: number; titleWidth: number;
     barTop: number; wrapRight: number; pageWidth: number;
 };
+const PAGE_WIDTH = 'document.documentElement.scrollWidth';
 const ROWS_OF = `JSON.stringify((() => {
     const box = (selector) => document.querySelector(selector)
         .getBoundingClientRect();
@@ -166,7 +166,7 @@ const ROWS_OF = `JSON.stringify((() => {
         titleWidth: box('.flow-stats-title-block').width,
         barTop: box('.flow-stats-bar').top,
         wrapRight: box('${STATS_WRAP}').right,
-        pageWidth: document.documentElement.scrollWidth,
+        pageWidth: ${PAGE_WIDTH},
     };
 })())`;
 
@@ -174,7 +174,7 @@ Deno.test(
     'below lg the stats header holds two rows in the designer\'s'
     + ' height',
     async () => {
-        for (const { size, designerFits } of TWO_ROW_WINDOWS) {
+        for (const { size, designerWraps } of TWO_ROW_WINDOWS) {
             await withAdminPage(
                 browser.get(), async (page, origin) => {
                     await page.setViewport(
@@ -186,11 +186,16 @@ Deno.test(
                     const designer = JSON.parse(
                         await page.evaluate<string>(BOX_OF),
                     ) as Box;
+                    const at = `${size.width}x${size.height}`;
+                    assertStrictEquals(
+                        await page.evaluate<number>(PAGE_WIDTH),
+                        size.width,
+                        `designer page width ${at}`,
+                    );
                     await openStats(page, origin, flowId);
                     const stats = JSON.parse(
                         await page.evaluate<string>(STATS_BOX_OF),
                     ) as StatsBox;
-                    const at = `${size.width}x${size.height}`;
                     // The header token's height, as every
                     // pinned window measures it.
                     for (const { box } of PINNED) {
@@ -199,10 +204,6 @@ Deno.test(
                             `header ${at}`,
                         );
                     }
-                    assertStrictEquals(
-                        stats.header, designer.header,
-                        `header ${at}`,
-                    );
                     assert(
                         stats.headerScrollHeight
                             <= stats.headerClientHeight,
@@ -231,11 +232,15 @@ Deno.test(
                         rows.wrapRight <= size.width,
                         `canvas ends at ${rows.wrapRight} ${at}`,
                     );
-                    if (designerFits) {
+                    assertStrictEquals(
+                        stats.canvasWidth,
+                        designer.canvasWidth,
+                        `canvas width ${at}`,
+                    );
+                    if (!designerWraps) {
                         assertStrictEquals(
-                            stats.canvasWidth,
-                            designer.canvasWidth,
-                            `canvas width ${at}`,
+                            stats.header, designer.header,
+                            `header ${at}`,
                         );
                         assertStrictEquals(
                             stats.canvasHeight,
@@ -392,3 +397,40 @@ Deno.test(
         );
     },
 );
+
+// Where the row does not fit it wraps, and no control is cut
+// off or squeezed: the page clips what outgrows it, so its
+// own width cannot say so.
+const ICON_BUTTON_PX = 40;
+const HEADER_CONTROLS = `(() => {
+    const header = document.querySelector('.flow-designer-header');
+    const each = [...header.querySelectorAll('button, select')];
+    return {
+        right: Math.round(Math.max(...each.map(
+            (control) => control.getBoundingClientRect().right))),
+        back: header.querySelector('#flow-back-btn').offsetWidth,
+    };
+})()`;
+
+Deno.test(
+    'the designer header keeps its controls whole in a narrow'
+    + ' window',
+    async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            for (const width of [320, 390, 768, 800]) {
+                await page.setViewport(width, 700, false);
+                await openFlow(page, origin, ONBOARDING);
+                const seen = await page.evaluate<{
+                    right: number; back: number;
+                }>(HEADER_CONTROLS);
+                assert(
+                    seen.right <= width,
+                    `a control ends at ${seen.right} of ${width}`,
+                );
+                assertStrictEquals(
+                    seen.back, ICON_BUTTON_PX, `Back at ${width}`,
+                );
+            }
+        });
+    },
+);
diff --git a/tests/browser/window-width.test.ts b/tests/browser/window-width.test.ts
index c94011ad0..99575ae80 100644
--- a/tests/browser/window-width.test.ts
+++ b/tests/browser/window-width.test.ts
@@ -3,12 +3,21 @@
 // and the flow designer, fits the window.
 import { assertEquals } from '@std/assert';
 import { registryUrl } from '../../web-app/app/browser-drive.ts';
+import { PAGE_REGISTRY } from '../../web-app/app/page-registry.ts';
+import { ONBOARDING, openFlow } from './canvas.ts';
 import {
     type Page, useBrowser, withAdminPage,
 } from './fixtures.ts';
 
 const browser = useBrowser();
 
+const PHONE_WIDTHS: readonly number[] = [390, 320];
+const PHONE_HEIGHT = 800;
+
+const NAVIGATED = Object.entries(PAGE_REGISTRY)
+    .filter(([, entry]) => entry.inSidebarNav === true)
+    .map(([key]) => key);
+
 // The page's own width, and the innermost elements that run
 // past the window, which a failure names.
 const WIDTH_OF = `(() => {
@@ -57,3 +66,22 @@ Deno.test('a wide part scrolls inside its page', async () => {
         );
     });
 });
+
+for (const width of PHONE_WIDTHS) {
+    Deno.test(`no page outgrows a ${width} px phone`, async () => {
+        await withAdminPage(browser.get(), async (page, origin) => {
+            await page.setViewport(width, PHONE_HEIGHT, false);
+            const wide: string[] = [];
+            for (const key of NAVIGATED) {
+                await page.navigate(
+                    registryUrl(origin.baseUrl, key),
+                );
+                await page.ready(key);
+                wide.push(...await tooWide(page, key, width));
+            }
+            await openFlow(page, origin, ONBOARDING);
+            wide.push(...await tooWide(page, 'designer', width));
+            assertEquals(wide, []);
+        });
+    });
+}
diff --git a/tests/design-system-render.test.ts b/tests/design-system-render.test.ts
index a9cf70b4b..ab4517ecf 100644
--- a/tests/design-system-render.test.ts
+++ b/tests/design-system-render.test.ts
@@ -14,11 +14,11 @@ Deno.test('design-system render is byte-stable',
 async () => {
     const rendered = buildDesignSystemPage().toString();
     const digest = await sha256Hex(rendered);
-    assertStrictEquals(rendered.length, 58343);
+    assertStrictEquals(rendered.length, 58778);
     assertStrictEquals(
         digest,
-        '9301907addaf5cdbf9a3e170af0cff54e396fa56'
-        + '516a90e748ed601b040d8482',
+        '120a3a55a7e99ad11efb111bc9e48f64dcf2d79c'
+        + '98c306298488c9513405f9b1',
     );
 });
 
diff --git a/tests/objectives-card-width.test.ts b/tests/objectives-card-width.test.ts
index 866c4014c..456864a71 100644
--- a/tests/objectives-card-width.test.ts
+++ b/tests/objectives-card-width.test.ts
@@ -1,60 +1,49 @@
-import { assert, assertEquals } from '@std/assert';
+import { assertEquals, assertStrictEquals } from '@std/assert';
 import { cssDeclaration } from './fixtures/css-declaration.ts';
 
-// C4 / K27 covenant: the Objectives box fills the
-// remaining width beside the stacked gauge column on
-// desktop, at matching height, and the two stack full
-// width only under 768px. The TEST-PLAN copy states it;
-// this pin keeps the CSS honest.
+// C4 / K27 covenant: from 768px the Objectives box fills the
+// remaining width beside the stacked gauge column, at
+// matching height; under it the two stack full width. The
+// page's own sheet loads after responsive.css and wins over
+// it, so both layouts live in the page's sheet.
 
 const dashboardSrc = Deno.readTextFileSync(
     'web-app/app/styles/pages-dashboard.css',
 );
+const FROM_MD = '\n@media (min-width: 768px) {';
+const [anyWidth = '', fromMd = ''] = dashboardSrc.split(FROM_MD);
+// The block's rules, at the margin cssDeclaration reads.
+const wideRules = fromMd.replaceAll('\n    ', '\n');
 
-Deno.test(
-    'the Objectives card fills the overview grid column',
-    () => {
-        assertEquals(
-            cssDeclaration(
-                dashboardSrc,
-                '.dashboard-overview-objectives'
-                + ' .objective-aggregates-card',
-                'width',
-            ),
-            '100%',
-        );
-    },
-);
+const GRID = '.dashboard-overview-grid';
+const CARD = '.dashboard-overview-objectives'
+    + ' .objective-aggregates-card';
 
-Deno.test(
-    'the Objectives card matches the gauge column height',
-    () => {
-        assertEquals(
-            cssDeclaration(
-                dashboardSrc,
-                '.dashboard-overview-objectives'
-                + ' .objective-aggregates-card',
-                'height',
-            ),
-            '100%',
-        );
-    },
-);
+Deno.test('the Objectives card fills its grid column', () => {
+    assertEquals(cssDeclaration(anyWidth, CARD, 'width'), '100%');
+});
 
-Deno.test('the overview grid stacks full-width under 768px',
-() => {
-    const src = Deno.readTextFileSync(
-        'web-app/app/styles/responsive.css',
+Deno.test('the overview stands in one column on a phone', () => {
+    assertEquals(
+        cssDeclaration(anyWidth, GRID, 'grid-template-columns'),
+        'minmax(0, 1fr)',
+    );
+    assertEquals(
+        cssDeclaration(anyWidth, CARD, 'height'), undefined,
     );
-    const media = src.indexOf(
-        '@media (max-width: 767px) {',
+});
+
+Deno.test('from 768px the card stands beside the gauges', () => {
+    assertEquals(
+        cssDeclaration(wideRules, GRID, 'grid-template-columns'),
+        'minmax(260px, 320px) 1fr',
     );
-    const stacked = src.indexOf(
-        '.dashboard-overview-grid'
-        + ' { grid-template-columns: 1fr; }',
+    assertEquals(cssDeclaration(wideRules, CARD, 'height'), '100%');
+});
+
+Deno.test('no other sheet lays the overview grid out', () => {
+    const responsive = Deno.readTextFileSync(
+        'web-app/app/styles/responsive.css',
     );
-    const close = src.indexOf('\n}', media);
-    assert(media >= 0);
-    assert(stacked > media);
-    assert(stacked < close);
+    assertStrictEquals(responsive.includes(GRID), false);
 });
diff --git a/tests/presenter-detail-field.test.ts b/tests/presenter-detail-field.test.ts
new file mode 100644
index 000000000..046f20f9c
--- /dev/null
+++ b/tests/presenter-detail-field.test.ts
@@ -0,0 +1,11 @@
+import { assertMatch } from '@std/assert';
+import { buildReadonlyField } from
+    '../web-app/app/presenters/detail-field.ts';
+
+// An address is one long word, and a phone is narrower.
+Deno.test('a read-only value breaks where its line runs out', () => {
+    assertMatch(
+        buildReadonlyField('Email', 'someone@example.com').toString(),
+        /<p class="text-sm break-anywhere">\s*someone@example\.com/,
+    );
+});
```

## C1-code

```diff C1-code
diff --git a/web-app/app/presenters/detail-field.ts b/web-app/app/presenters/detail-field.ts
index e73558075..4627d3387 100644
--- a/web-app/app/presenters/detail-field.ts
+++ b/web-app/app/presenters/detail-field.ts
@@ -17,7 +17,7 @@ export function buildReadonlyField(
                 'label mb-2 flex'
                 + ' items-center gap-2'
             }">${icon ?? html``} ${label}</p>
-            <p class="text-sm">
+            <p class="text-sm break-anywhere">
                 ${displayText(value)}
             </p>
         </div>`;
diff --git a/web-app/app/presenters/flow-designer.ts b/web-app/app/presenters/flow-designer.ts
index 3c54c7abf..b36dbdeb9 100644
--- a/web-app/app/presenters/flow-designer.ts
+++ b/web-app/app/presenters/flow-designer.ts
@@ -526,7 +526,7 @@ export class FlowDesignerPresenter {
 class="flow-designer">
 <div class="flow-designer-header">
 <div class="${
-    'flex items-center gap-4'
+    'flow-designer-header-row flex items-center gap-4'
 }">
 <button
     class="btn btn-ghost btn-icon"
diff --git a/web-app/app/styles/pages-dashboard.css b/web-app/app/styles/pages-dashboard.css
index 1dc5fc4fc..4cf09d929 100644
--- a/web-app/app/styles/pages-dashboard.css
+++ b/web-app/app/styles/pages-dashboard.css
@@ -1,10 +1,11 @@
-/* Dashboard overview: gauges stacked in a narrow left
-    column, Objectives filling the remaining width at
-    matching height. Full width only under 768px. */
+/* Dashboard overview: the gauges above the Objectives on a
+    phone; from 768px the gauges stack in a narrow left
+    column and Objectives fill the remaining width at
+    matching height. */
 
 .dashboard-overview-grid {
     display: grid;
-    grid-template-columns: minmax(260px, 320px) 1fr;
+    grid-template-columns: minmax(0, 1fr);
     gap: var(--space-6);
     align-items: stretch;
 }
@@ -36,7 +37,6 @@
     instead of a fraction of a three-column gauge row. */
 .dashboard-overview-objectives .objective-aggregates-card {
     width: 100%;
-    height: 100%;
     display: flex;
     flex-direction: column;
 }
@@ -47,3 +47,12 @@
     flex-direction: column;
     justify-content: space-between;
 }
+
+@media (min-width: 768px) {
+    .dashboard-overview-grid {
+        grid-template-columns: minmax(260px, 320px) 1fr;
+    }
+    .dashboard-overview-objectives .objective-aggregates-card {
+        height: 100%;
+    }
+}
diff --git a/web-app/app/styles/pages-design-system.css b/web-app/app/styles/pages-design-system.css
index 41d18c660..779442dd1 100644
--- a/web-app/app/styles/pages-design-system.css
+++ b/web-app/app/styles/pages-design-system.css
@@ -43,6 +43,16 @@
     gap: var(--space-6);
 }
 
+/* On a phone every grid of three or more stands two across. */
+@media (max-width: 767px) {
+    .ds-grid-3,
+    .ds-grid-4,
+    .ds-grid-5,
+    .ds-grid-6 {
+        grid-template-columns: repeat(2, minmax(0, 1fr));
+    }
+}
+
 .ds-stack {
     display: flex;
     flex-direction: column;
diff --git a/web-app/app/styles/pages-flow-detail.css b/web-app/app/styles/pages-flow-detail.css
index 169597a2b..fcc1f62ca 100644
--- a/web-app/app/styles/pages-flow-detail.css
+++ b/web-app/app/styles/pages-flow-detail.css
@@ -34,6 +34,12 @@
     padding: var(--space-4) var(--space-6);
 }
 
+/* From 900px the row fits beside the sidebar, and the header
+    keeps the stats header's height; below, it may wrap. */
+@media (max-width: 899px) {
+    .flow-designer-header-row { flex-wrap: wrap; }
+}
+
 html[data-page="flow-detail"],
 html[data-page="flow-detail"] body {
     height: 100vh;
diff --git a/web-app/app/styles/responsive.css b/web-app/app/styles/responsive.css
index 3b4ad8ba0..289b89e4b 100644
--- a/web-app/app/styles/responsive.css
+++ b/web-app/app/styles/responsive.css
@@ -22,10 +22,6 @@
     .score-grid { grid-template-columns: 1fr !important; }
     .convert-grid { grid-template-columns: 1fr !important; }
     .gauge-grid { grid-template-columns: 1fr; }
-    .dashboard-overview-grid { grid-template-columns: 1fr; }
-    .dashboard-overview-objectives { min-height: 0; }
-    .dashboard-overview-objectives
-    .objective-aggregates-card { height: auto; }
     /* The aggregates row's two fixed columns outgrow a
         narrow phone; put label and gauge on one line and
         the sparkline full-width beneath. */
diff --git a/web-app/design-system/index.ts b/web-app/design-system/index.ts
index 6455fe331..5c1cc3ddf 100644
--- a/web-app/design-system/index.ts
+++ b/web-app/design-system/index.ts
@@ -45,7 +45,7 @@ function buildColorSwatch(
     }"></div>
     <div class="text-sm font-medium">${
         name}</div>
-    <code class="text-xs text-muted">${
+    <code class="text-xs text-muted break-anywhere">${
         variable}</code>
     </div>`;
 }
diff --git a/web-app/ideas/index.html b/web-app/ideas/index.html
index c50271f17..cef74e5ae 100644
--- a/web-app/ideas/index.html
+++ b/web-app/ideas/index.html
@@ -37,7 +37,7 @@
             />
         </div>
         <div
-            class="badge-row flex items-center gap-2"
+            class="badge-row flex flex-wrap items-center gap-2"
             id="status-badges"
         >
         </div>
diff --git a/web-app/members/index.html b/web-app/members/index.html
index bc04b6483..1e4bf996b 100644
--- a/web-app/members/index.html
+++ b/web-app/members/index.html
@@ -44,7 +44,7 @@
             />
         </div>
         <div
-            class="badge-row flex items-center gap-2"
+            class="badge-row flex flex-wrap items-center gap-2"
             role="group"
             aria-label="Filter by kind"
         >
@@ -78,7 +78,7 @@
             >Services</button>
         </div>
         <div
-            class="badge-row flex items-center gap-2"
+            class="badge-row flex flex-wrap items-center gap-2"
             role="group"
             aria-label="Members or former members"
         >
diff --git a/web-app/projects/index.html b/web-app/projects/index.html
index 67d5f13e3..17870de71 100644
--- a/web-app/projects/index.html
+++ b/web-app/projects/index.html
@@ -26,7 +26,7 @@
             />
         </div>
         <div
-            class="badge-row flex items-center gap-2"
+            class="badge-row flex flex-wrap items-center gap-2"
             id="sort-controls"
         >
         </div>
diff --git a/web-app/records/index.html b/web-app/records/index.html
index c4bbd99fe..9439f0db8 100644
--- a/web-app/records/index.html
+++ b/web-app/records/index.html
@@ -35,7 +35,7 @@
             />
         </div>
         <div
-            class="badge-row flex items-center gap-2"
+            class="badge-row flex flex-wrap items-center gap-2"
             id="status-badges"
         ></div>
     </div>
```

## B1-tests

```diff B1-tests
diff --git a/tests/browser/member-save-conflict.test.ts b/tests/browser/member-save-conflict.test.ts
index 2aa1803d6..8481511dd 100644
--- a/tests/browser/member-save-conflict.test.ts
+++ b/tests/browser/member-save-conflict.test.ts
@@ -26,7 +26,6 @@ const HELD_MS = 400;
 const AI_ID = 'wUkEhqRIJPaecPaeCOKZUg';
 // The signed-in organization admin.
 const PERSON_ID = 'XXZruirZyAOoRpNxaDnpSA';
-const REFUSAL = 'this changed since you opened it';
 
 type Stored = Readonly<Record<string, unknown>>;
 
@@ -42,6 +41,8 @@ type Kind = {
     readonly shown: string;
     readonly savedToast: string;
     readonly failedToast: string;
+    // What a save over a newer write says.
+    readonly refusal: string;
 };
 
 // The text read mode shows beside the label that reads
@@ -102,6 +103,8 @@ const KINDS = {
         shown: shownBeside('Description'),
         savedToast: 'AI member saved',
         failedToast: 'Failed to save AI member',
+        refusal: 'Failed to save AI member: this changed since'
+            + ' you opened it',
     },
     service: {
         open: async (page, origin) => openDetail(
@@ -113,6 +116,8 @@ const KINDS = {
         shown: shownBeside('Description'),
         savedToast: 'Service member saved',
         failedToast: 'Failed to save service member',
+        refusal: 'Failed to save service member: this changed'
+            + ' since you opened it',
     },
     person: {
         open: (page, origin) => openDetail(page, origin, PERSON_ID),
@@ -121,7 +126,9 @@ const KINDS = {
         input: '#member-title',
         shown: shownBeside('Title'),
         savedToast: 'Member saved',
-        failedToast: 'Failed to save member',
+        failedToast: 'Nothing was saved',
+        refusal: 'Nothing was saved. This changed since you'
+            + ' opened it. Cancel, then edit again.',
     },
 } as const satisfies Record<string, Kind>;
 
@@ -262,9 +269,7 @@ async function refusesSupersededSave(kind: Kind): Promise<void> {
         const path = await saveOverTheirs(page, origin, kind);
         const errors = await errorsOnceSettled(page, kind);
         assert(
-            errors.some((text) => text.includes(
-                `${kind.failedToast}: ${REFUSAL}`,
-            )),
+            errors.some((text) => text.includes(kind.refusal)),
             `no refusal among ${JSON.stringify(errors)}`,
         );
         assertEquals(await fieldValue(page, kind), 'Mine');
@@ -345,8 +350,7 @@ Deno.test(
                     await toastAppears(page, '.toast', kind.savedToast);
                     await hold.release(await hold.next());
                     await toastAppears(
-                        page, '.toast-error',
-                        `${kind.failedToast}: ${REFUSAL}`,
+                        page, '.toast-error', kind.refusal,
                     );
                 },
             );
@@ -448,9 +452,7 @@ async function closesAfterRefusal(
     close: (page: Page) => Promise<void>,
 ): Promise<string> {
     const path = await saveOverTheirs(page, origin, kind);
-    await toastAppears(
-        page, '.toast-error', `${kind.failedToast}: ${REFUSAL}`,
-    );
+    await toastAppears(page, '.toast-error', kind.refusal);
     await close(page);
     await readModeShows(page, kind, 'Theirs');
     return path;
@@ -586,10 +588,7 @@ Deno.test(
                     await hold.release(put);
                 },
             );
-            await toastAppears(
-                page, '.toast-error',
-                `${kind.failedToast}: ${REFUSAL}`,
-            );
+            await toastAppears(page, '.toast-error', kind.refusal);
             await readModeShows(page, kind, 'Theirs');
         });
     },
@@ -600,8 +599,8 @@ const TITLE_SAVED = 'Chief Operating Officer';
 const PHONE_THEIRS = '+1 (555) 000-1111';
 const PHONE_MINE = '+1 (555) 987-6543';
 
-// The title lands and the phone does not. The page holds the
-// head the title landed, and Cancel reads the phone again.
+// The title lands and the phone does not: the form stays open
+// on what was typed, and says which is which.
 Deno.test(
     'Cancel after a refused contact hop shows the stored phone,'
     + ' and the next save lands',
@@ -624,7 +623,14 @@ Deno.test(
             await clickSave(page);
             await toastAppears(
                 page, '.toast-error',
-                `${kind.failedToast}: ${REFUSAL}`,
+                'Saved: title. Not saved: phone. This changed since'
+                + ' you opened it. Cancel, then edit again.',
+            );
+            assertEquals(
+                await page.evaluate<string>(
+                    `document.querySelector('${PHONE_INPUT}').value`,
+                ),
+                PHONE_MINE,
             );
             await clickCancel(page);
             await readModeShows(page, kind, TITLE_SAVED);
diff --git a/tests/browser/membership-profile.test.ts b/tests/browser/membership-profile.test.ts
index f67762228..cb7a6ca58 100644
--- a/tests/browser/membership-profile.test.ts
+++ b/tests/browser/membership-profile.test.ts
@@ -260,8 +260,9 @@ Deno.test(
                             `[...document.querySelectorAll(`
                             + `'.toast-error')].some(t => t`
                             + `.textContent.includes(`
-                            + `'Failed to save member'))`,
-                            'Failed to save member toast',
+                            + `'Saved: title. May not be saved:'`
+                            + ` + ' phone. Try again.'))`,
+                            'which half was lost',
                         );
                         assertEquals(
                             await page.evaluate<boolean>(
diff --git a/tests/error-helpers.test.ts b/tests/error-helpers.test.ts
index 663aaadd1..ef30582da 100644
--- a/tests/error-helpers.test.ts
+++ b/tests/error-helpers.test.ts
@@ -325,7 +325,7 @@ Deno.test('a write over a newer one is told without a header', () => {
 });
 
 Deno.test(
-    'reportFault logs the words it does not toast',
+    'reportFault toasts a gesture\'s own words and logs the fault',
     async () => {
         const { messages, restore } = installFaultDom();
         try {
@@ -334,13 +334,18 @@ Deno.test(
                 reportFault(
                     faultCtx, 'Failed to save member', SUPERSEDED,
                 );
+                reportFault(
+                    faultCtx, 'Failed to save member', SUPERSEDED,
+                    'Nothing was saved.',
+                );
             });
             assertEquals(messages, [
                 'Failed to save member: this changed since you'
                 + ' opened it',
+                'Nothing was saved.',
             ]);
-            assertStrictEquals(calls.length, 1);
-            assert(Deno.inspect(calls[0]).includes('If-Match'));
+            assertStrictEquals(calls.length, 2);
+            assert(Deno.inspect(calls[1]).includes('If-Match'));
         } finally {
             restore();
         }
diff --git a/tests/human-save-words.test.ts b/tests/human-save-words.test.ts
new file mode 100644
index 000000000..eb03e45a0
--- /dev/null
+++ b/tests/human-save-words.test.ts
@@ -0,0 +1,107 @@
+import { assertEquals, assertStrictEquals } from '@std/assert';
+import {
+    changedFields, contactFailedWords, profileFailedWords,
+} from '../web-app/app/human-save-words.ts';
+import { HumanMember } from '../shared/types.ts';
+import { RequestError } from '../shared/http-errors.ts';
+import { makeHumanMember } from './member-fixtures.ts';
+import { responseMessage } from './fixtures/response-message.ts';
+
+const MEMBER = makeHumanMember('hw_1', 'Sarah Chen');
+const PROFILE = MEMBER.profile();
+if (!PROFILE.present) throw new Error('the fixture has a profile');
+// The form as it opens, with nothing typed.
+const UNTOUCHED = {
+    title: PROFILE.title,
+    department: PROFILE.department,
+    strengths: [...PROFILE.strengths],
+    name: 'Sarah Chen',
+    phone: '',
+    bio: '',
+};
+
+Deno.test('an untouched form changes no field', () => {
+    assertEquals(
+        changedFields(UNTOUCHED, MEMBER), { profile: [], contact: [] },
+    );
+});
+
+Deno.test('each changed field is named in its own document', () => {
+    assertEquals(
+        changedFields({
+            ...UNTOUCHED,
+            title: 'Chief',
+            strengths: [...UNTOUCHED.strengths, 'Listening'],
+            phone: '+1 (555) 987-6543',
+        }, MEMBER),
+        { profile: ['title', 'strengths'], contact: ['phone'] },
+    );
+});
+
+Deno.test('a member with neither document is held as blank', () => {
+    const bare = new HumanMember(
+        { id: MEMBER.idForLink(), type: 'human' },
+        { present: false }, { deleted: true }, MEMBER.membership,
+    );
+    const blank = {
+        title: '', department: '', strengths: [],
+        name: '', phone: '', bio: '',
+    };
+    assertEquals(
+        changedFields(blank, bare), { profile: [], contact: [] },
+    );
+    assertEquals(
+        changedFields({ ...blank, name: 'New Name' }, bare),
+        { profile: [], contact: ['name'] },
+    );
+});
+
+function refused(status: number): RequestError {
+    return new RequestError(
+        'If-Match does not match the current document at /x',
+        status, responseMessage({ error: 'refused' }),
+    );
+}
+
+const PHONE = { profile: [], contact: ['phone'] };
+const TITLE_AND_PHONE = { profile: ['title'], contact: ['phone'] };
+const CHANGED = 'This changed since you opened it.'
+    + ' Cancel, then edit again.';
+
+const PROFILE_WORDS: readonly (readonly [string, unknown, string])[] = [
+    ['412', refused(412), `Nothing was saved. ${CHANGED}`],
+    ['403', refused(403),
+        'Nothing was saved. You may not change this member.'],
+    ['404', refused(404), 'Nothing was saved. It is no longer there.'],
+    ['410', refused(410), 'Nothing was saved. It is no longer there.'],
+    ['500', refused(500), 'Nothing was saved. Try again.'],
+    ['no answer', new TypeError('Failed to fetch'),
+        'The member may not be saved. Try again.'],
+];
+
+for (const [name, err, words] of PROFILE_WORDS) {
+    Deno.test(`a profile that met ${name} says so`, () => {
+        assertStrictEquals(profileFailedWords(err), words);
+    });
+}
+
+const CONTACT_WORDS: readonly (readonly [string, unknown, string])[] = [
+    ['412', refused(412), `Not saved: phone. ${CHANGED}`],
+    ['403', refused(403), 'Not saved: phone. You may not change'
+        + ' this person\'s contact details.'],
+    ['404', refused(404), 'Not saved: phone. It is no longer there.'],
+    ['410', refused(410), 'Not saved: phone. It is no longer there.'],
+    ['500', refused(500), 'Not saved: phone. Try again.'],
+    ['no answer', new TypeError('Failed to fetch'),
+        'May not be saved: phone. Try again.'],
+];
+
+for (const [name, err, words] of CONTACT_WORDS) {
+    Deno.test(`contact details that met ${name} say what landed`, () => {
+        assertStrictEquals(contactFailedWords(PHONE, err), words);
+        assertStrictEquals(
+            contactFailedWords(TITLE_AND_PHONE, err),
+            `Saved: title. ${words}`,
+        );
+    });
+}
diff --git a/tests/members-detail-reduce.test.ts b/tests/members-detail-reduce.test.ts
index 92aca1939..3cc88c6b3 100644
--- a/tests/members-detail-reduce.test.ts
+++ b/tests/members-detail-reduce.test.ts
@@ -13,7 +13,7 @@ import {
 import {
     reduceAIMemberSave, reduceProfileSave, reduceRefresh,
     reduceSave, reduceServiceMemberSave,
-    humanMemberPiiPatchIfDirty, isAbsentMember,
+    isAbsentMember,
     loadMemberDetail,
 } from '../web-app/members/member-panel.ts';
 import type { HttpMessage } from
@@ -468,88 +468,6 @@ Deno.test(
     },
 );
 
-// ── humanMemberPiiPatchIfDirty (Phase 10 Task 2, delta 4): the
-// detail save's dirty check — a detail-only save must omit the
-// PUT identities/:id/pii second hop.
-
-const ORIGINAL_PII_FIELDS = {
-    name: 'Sarah Chen',
-    email: 'sarah@example.com',
-    phone: '555-0100',
-    bio: 'Builds things.',
-};
-
-const ORIGINAL_PII = {
-    deleted: false as const,
-    ...ORIGINAL_PII_FIELDS,
-    message: responseMessage<IdentityPiiEntity>({
-        id: 'hw_1', ...ORIGINAL_PII_FIELDS,
-    }),
-};
-
-Deno.test(
-    'an unchanged draft returns undefined — a detail-only save'
-    + ' omits the PUT identities/:id/pii call',
-    () => {
-        const patch = humanMemberPiiPatchIfDirty(
-            {
-                name: ORIGINAL_PII.name,
-                phone: ORIGINAL_PII.phone,
-                bio: ORIGINAL_PII.bio,
-            },
-            ORIGINAL_PII,
-        );
-        assertStrictEquals(patch, undefined);
-    },
-);
-
-// The address is frozen, so the patch names none:
-// putHumanMember sends back the held one.
-Deno.test(
-    'a changed field returns the three editable fields and'
-    + ' no address',
-    () => {
-        const patch = humanMemberPiiPatchIfDirty(
-            {
-                name: 'Sarah C. Chen',
-                phone: ORIGINAL_PII.phone,
-                bio: ORIGINAL_PII.bio,
-            },
-            ORIGINAL_PII,
-        );
-        assertEquals(patch, {
-            name: 'Sarah C. Chen',
-            phone: ORIGINAL_PII.phone,
-            bio: ORIGINAL_PII.bio,
-        });
-    },
-);
-
-Deno.test(
-    'a deleted original baselines against blank fields — an'
-    + ' untouched deleted member never fires a spurious PUT',
-    () => {
-        const patch = humanMemberPiiPatchIfDirty(
-            { name: '', phone: '', bio: '' },
-            { deleted: true },
-        );
-        assertStrictEquals(patch, undefined);
-    },
-);
-
-Deno.test(
-    'a deleted original with a newly entered name IS dirty',
-    () => {
-        const patch = humanMemberPiiPatchIfDirty(
-            { name: 'New Name', phone: '', bio: '' },
-            { deleted: true },
-        );
-        assertEquals(patch, {
-            name: 'New Name', phone: '', bio: '',
-        });
-    },
-);
-
 function makeRecordingContainer(): {
     container: HTMLElement;
     allHtml: () => string;
```

## B1-code

```diff B1-code
diff --git a/web-app/app/error-helpers.ts b/web-app/app/error-helpers.ts
index 565c8886d..084ed814c 100644
--- a/web-app/app/error-helpers.ts
+++ b/web-app/app/error-helpers.ts
@@ -91,21 +91,20 @@ export function latchPageLeaving(): void {
 // One voice for a failed gesture: log the fault bound to the
 // operation, then toast the gesture's name with the fault's
 // message. `message` names the WHOLE gesture ('Failed to
-// save member'), never just the first call inside it.
+// save member'), never just the first call inside it. A
+// gesture whose outcome takes words of its own toasts them.
 export function reportFault(
     ctx: RequestContext,
     message: string,
     err: unknown,
+    words = `${message}: ${extractErrorMessage(err)}`,
 ): void {
     if (!shouldSurfaceFault(err, pageUnloading)) {
         return;
     }
     log.with(ctx.operationId)
         .error(message, undefined, err);
-    showToast(
-        `${message}: ${extractErrorMessage(err)}`,
-        'error',
-    );
+    showToast(words, 'error');
 }
 
 // The surfacing floor under every fault no caller handles:
diff --git a/web-app/app/human-save-words.ts b/web-app/app/human-save-words.ts
new file mode 100644
index 000000000..6dbc4aeaf
--- /dev/null
+++ b/web-app/app/human-save-words.ts
@@ -0,0 +1,96 @@
+import type { HumanMember } from '../../shared/types.ts';
+import type { HumanMemberDraft } from '../../client/index.ts';
+import {
+    HTTP_FORBIDDEN,
+    HTTP_GONE,
+    HTTP_NOT_FOUND,
+    HTTP_PRECONDITION_FAILED,
+    RequestError,
+} from '../../shared/http-errors.ts';
+
+// A person's form saves as two documents: the profile this
+// organization keeps, then the contact details every
+// organization shares. One can land without the other.
+
+type Patch = Omit<HumanMemberDraft, 'team_dimensions' | 'email'>;
+
+const PROFILE_FIELDS = ['title', 'department', 'strengths'] as const;
+const CONTACT_FIELDS = ['name', 'phone', 'bio'] as const;
+
+// The fields of each document that a save changes, by the
+// name the form gives them.
+export type ChangedFields = {
+    readonly profile: readonly string[];
+    readonly contact: readonly string[];
+};
+
+// A member with no profile, or whose details were removed,
+// is held as blank, which is how the form shows them.
+export function changedFields(
+    patch: Patch, member: HumanMember,
+): ChangedFields {
+    const profile = member.profile();
+    const pii = member.pii();
+    const held: Readonly<
+        Record<keyof Patch, string | readonly string[]>
+    > = {
+        title: profile.present ? profile.title : '',
+        department: profile.present ? profile.department : '',
+        strengths: profile.present ? profile.strengths : [],
+        name: pii.deleted ? '' : pii.name,
+        phone: pii.deleted ? '' : pii.phone,
+        bio: pii.deleted ? '' : pii.bio,
+    };
+    const changed = (field: keyof Patch): boolean =>
+        String(patch[field]) !== String(held[field]);
+    return {
+        profile: PROFILE_FIELDS.filter(changed),
+        contact: CONTACT_FIELDS.filter(changed),
+    };
+}
+
+// Whether the server answered. Where it did not, the write
+// may have landed and only its answer was lost.
+function isAnswered(err: unknown): err is RequestError {
+    return err instanceof RequestError;
+}
+
+// Why a write failed, and what helps: a second try only
+// where one may land.
+function whyFailed(err: unknown, what: string): string {
+    if (!isAnswered(err)) return 'Try again.';
+    switch (err.status) {
+        case HTTP_PRECONDITION_FAILED:
+            return 'This changed since you opened it.'
+                + ' Cancel, then edit again.';
+        case HTTP_FORBIDDEN:
+            return `You may not change ${what}.`;
+        case HTTP_NOT_FOUND:
+        case HTTP_GONE:
+            return 'It is no longer there.';
+        default:
+            return 'Try again.';
+    }
+}
+
+// What a save came to whose profile failed: the contact
+// details were never sent.
+export function profileFailedWords(err: unknown): string {
+    const outcome = isAnswered(err)
+        ? 'Nothing was saved.'
+        : 'The member may not be saved.';
+    return `${outcome} ${whyFailed(err, 'this member')}`;
+}
+
+// What a save came to whose contact details failed: the
+// profile had landed.
+export function contactFailedWords(
+    fields: ChangedFields, err: unknown,
+): string {
+    const saved = fields.profile.length === 0
+        ? ''
+        : `Saved: ${fields.profile.join(', ')}. `;
+    const outcome = isAnswered(err) ? 'Not saved' : 'May not be saved';
+    return `${saved}${outcome}: ${fields.contact.join(', ')}. ${
+        whyFailed(err, 'this person\'s contact details')}`;
+}
diff --git a/web-app/members/member-panel.ts b/web-app/members/member-panel.ts
index bfc2f51a9..d8f296fbd 100644
--- a/web-app/members/member-panel.ts
+++ b/web-app/members/member-panel.ts
@@ -31,6 +31,9 @@ import {
 import { showToast } from '../app/toast.ts';
 import { bindPageListeners } from '../app/page-lifecycle.ts';
 import { reportFault } from '../app/error-helpers.ts';
+import {
+    changedFields, contactFailedWords, profileFailedWords,
+} from '../app/human-save-words.ts';
 import {
     buildSkeleton,
     loadInto,
@@ -78,8 +81,6 @@ import {
     ServiceMember,
     type AIAgentEntity,
     type MemberId,
-    type MemberPii,
-    type IdentityPiiEntity,
     type MembershipProfileEntity,
     type ServiceEntity,
 } from '../../shared/types.ts';
@@ -482,8 +483,9 @@ function reportSaveFault(
     container: HTMLElement | null,
     title: string,
     err: unknown,
+    words?: string,
 ): void {
-    reportFault(ctx, title, err);
+    reportFault(ctx, title, err, words);
     // Another member opened while this one saved.
     if (pageContainer === container) rings?.ring();
 }
@@ -732,31 +734,9 @@ async function performRemove(): Promise<void> {
     navigateTo('members');
 }
 
-// The detail save's dirty check for the PII second hop (Phase
-// 10 Task 2, delta 4): compares the draft's three editable
-// contact fields — already normalized by the SAME trimStrings
-// the save applies — against the member's FETCHED pii. The
-// address is frozen, so no draft holds one and putHumanMember
-// sends back the held one. A deleted original has no stored
-// fields to compare, so it baselines against blank strings —
-// the SAME fallback humanMemberDraftFromMember uses to seed
-// the draft in the first place, so an untouched deleted
-// member never fires a spurious PUT. Returns the pii patch to
-// send, or undefined when nothing differs — the detail-only
-// save stays ONE hop.
-export function humanMemberPiiPatchIfDirty(
-    patch: { name: string; phone: string; bio: string },
-    original: MemberPii,
-): Omit<IdentityPiiEntity, 'id' | 'email'> | undefined {
-    const baseline = original.deleted
-        ? { name: '', phone: '', bio: '' }
-        : original;
-    const dirty =
-        patch.name !== baseline.name
-        || patch.phone !== baseline.phone
-        || patch.bio !== baseline.bio;
-    return dirty ? { ...patch } : undefined;
-}
+// How the log names either half of a person's save that
+// failed; the toast says which half.
+const SAVE_FAILED = 'Failed to save member';
 
 async function saveHumanMember(
     s: Extract<
@@ -782,9 +762,7 @@ async function saveHumanMember(
             ? { ...profile.team_dimensions }
             : {},
     };
-    const piiPatch = humanMemberPiiPatchIfDirty(
-        { name, phone, bio }, s.member.pii(),
-    );
+    const changed = changedFields(patch, s.member);
     let saved;
     try {
         saved = await putMembershipProfile(
@@ -793,7 +771,8 @@ async function saveHumanMember(
         );
     } catch (err) {
         reportSaveFault(
-            ctx, container, 'Failed to save member', err,
+            ctx, container, SAVE_FAILED, err,
+            profileFailedWords(err),
         );
         return;
     }
@@ -809,15 +788,17 @@ async function saveHumanMember(
         state = reduceProfileSave(state, saved);
         if (state.kind === 'reading') rerender();
     }
-    if (piiPatch !== undefined) {
+    // A save that changes none of them sends one write.
+    if (changed.contact.length > 0) {
         try {
-            await putMemberPii(
-                ctx, memberId,
-                { current: s.member.pii(), body: piiPatch },
-            );
+            await putMemberPii(ctx, memberId, {
+                current: s.member.pii(),
+                body: { name, phone, bio },
+            });
         } catch (err) {
             reportSaveFault(
-                ctx, container, 'Failed to save member', err,
+                ctx, container, SAVE_FAILED, err,
+                contactFailedWords(changed, err),
             );
             return;
         }
```

## D1-tests

```diff D1-tests
diff --git a/tests/api-organization-member-seat.test.ts b/tests/api-organization-member-seat.test.ts
index 69dcad8e7..07ce33c2a 100644
--- a/tests/api-organization-member-seat.test.ts
+++ b/tests/api-organization-member-seat.test.ts
@@ -30,6 +30,8 @@ import { membershipNameOf } from
     '../shared/membership-name.ts';
 import { generateIdentifier } from
     '../shared/identifier.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 // Accept lands an accepted membership and no seat.
 // Mint bakes {type}:{organization_id} from that
@@ -82,7 +84,7 @@ Deno.test('accept writes the seat at the invitation'
     const grant = await mailHandler(alwaysSent).handle(db, req(
         'POST', '/organizations/' + ORGANIZATION_TWO
             + '/invitations/', admin, {
-            email: 'sarah.chen@company.com',
+            email: seedAddress('sarah.chen'),
             at: '2026-06-05T00:00:00.000000Z',
             expiresAt: '2099-12-31T00:00:00.000000Z',
         },
diff --git a/tests/browser/invitations.test.ts b/tests/browser/invitations.test.ts
index b96737e90..8f7bab727 100644
--- a/tests/browser/invitations.test.ts
+++ b/tests/browser/invitations.test.ts
@@ -15,14 +15,16 @@ import {
 import { registryUrl } from
     '../../web-app/app/browser-drive.ts';
 import { TEST_COMMIT } from '../fixtures/running-commit.ts';
+import { seedAddress } from
+    '../../api/mock-data/seed-address.ts';
 
 const browser = useBrowser();
 // A seeded Wayne-only human: Stark can invite him.
-const DAVID_EMAIL = 'david.martinez@company.com';
+const DAVID_EMAIL = seedAddress('david.martinez');
 const DAVID = 'DAjUkaBUIZbXSQeoLDZEXQ';
 // The seeded zero-membership identity, whose one pending
 // invitation Tony Stark sent from Stark.
-const RILEY_EMAIL = 'riley.okafor@example.net';
+const RILEY_EMAIL = seedAddress('riley.okafor');
 const INVITATIONS =
     `/organizations/${STARK_ORGANIZATION}/invitations/`;
 const ACCEPT = '[data-invitation-action="accept"]';
diff --git a/tests/browser/invite-address.test.ts b/tests/browser/invite-address.test.ts
index 186fdc3fc..4702ceded 100644
--- a/tests/browser/invite-address.test.ts
+++ b/tests/browser/invite-address.test.ts
@@ -36,6 +36,8 @@ import {
     withHeldRequests,
 } from './fixtures.ts';
 import { registryUrl } from '../../web-app/app/browser-drive.ts';
+import { seedAddress } from
+    '../../api/mock-data/seed-address.ts';
 
 const browser = useBrowser();
 
@@ -68,7 +70,7 @@ const NEW_EMAIL = 'ann.newcomer@example.com';
 const NEW_NAME = 'Ann Newcomer';
 const NEW_PASSWORD = 'correct horse battery staple';
 // A seeded person with a password and no seat at Stark.
-const DAVID_EMAIL = 'david.martinez@company.com';
+const DAVID_EMAIL = seedAddress('david.martinez');
 const RILEY = buildUnaffiliatedIdentity();
 
 const MAILED_LINK = new RegExp(
diff --git a/tests/browser/organization-in-page-url.test.ts b/tests/browser/organization-in-page-url.test.ts
index 602fb8204..c984d37ae 100644
--- a/tests/browser/organization-in-page-url.test.ts
+++ b/tests/browser/organization-in-page-url.test.ts
@@ -12,6 +12,8 @@ import { registryUrl } from
     '../../web-app/app/browser-drive.ts';
 import { TEST_COMMIT } from '../fixtures/running-commit.ts';
 import { pollUntil } from '../../web-app/app/cdp-client.ts';
+import { seedAddress } from
+    '../../api/mock-data/seed-address.ts';
 
 const browser = useBrowser();
 // Seed index 0, so a Stark idea.
@@ -23,7 +25,7 @@ const WAYNE_IDEA_TITLE = 'Real-time Analytics Dashboard';
 const WAYNE_IDEA_QUERY = 'id=' + WAYNE_IDEA
     + '&organization=' + ORGANIZATION_TWO;
 // A Wayne-only member of the seed.
-const WAYNE_MEMBER_EMAIL = 'mike.thompson@company.com';
+const WAYNE_MEMBER_EMAIL = seedAddress('mike.thompson');
 const ACTIVE_ORGANIZATION =
     `localStorage.getItem(`
     + `'fusion-angle:active-organization-id')`;
diff --git a/tests/credential-surfacing.test.ts b/tests/credential-surfacing.test.ts
index a272cec0f..3d37ff443 100644
--- a/tests/credential-surfacing.test.ts
+++ b/tests/credential-surfacing.test.ts
@@ -17,6 +17,8 @@ import { verifyPassword } from '../shared/password-hash.ts';
 import { deriveCredentialsFor } from
     '../api/derive-identity-spine.ts';
 import { credentialVerifierOf } from './identity-fixtures.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
 const SEED_PASSWORD_ALPHABET = /^[A-Za-z0-9_-]{22}$/;
@@ -48,7 +50,7 @@ async () => {
     const reveal = currentReveal(
         await postBootstrap(db));
     assert(reveal, 'current credential surfaced');
-    assertStrictEquals(reveal.username, 'demo@example.com');
+    assertStrictEquals(reveal.username, seedAddress('tony.stark'));
     assertSeedPassword(reveal.password);
     const verifier = await adminVerifier(db);
     // the line holds a hash, the suite's hasher's, never the
diff --git a/tests/derive-invitation-lifecycle-for.test.ts b/tests/derive-invitation-lifecycle-for.test.ts
index 55e6e7fcb..7e4b73193 100644
--- a/tests/derive-invitation-lifecycle-for.test.ts
+++ b/tests/derive-invitation-lifecycle-for.test.ts
@@ -23,6 +23,8 @@ import {
 import { membershipNameOf } from
     '../shared/membership-name.ts';
 import type { MembershipEntity } from '../shared/types.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 // An invitation's version list reads ONE document's own PUT
 // history, oldest first. The parts are the stored bodies.
@@ -73,9 +75,9 @@ async function invite(
     ));
     assertStrictEquals(res.status, 201);
     await res.body?.cancel();
-    const identity = email === 'sarah.chen@company.com'
+    const identity = email === seedAddress('sarah.chen')
         ? SARAH
-        : email === 'jessica.park@company.com'
+        : email === seedAddress('jessica.park')
             ? JESSICA
             : EMILY;
     return nameOf(identity);
@@ -116,7 +118,7 @@ Deno.test('the version list: pending-only (granted,'
 + ' unanswered) matches deriveInvitationStates\'s own subset',
 async () => {
     const db = await seededDb();
-    const id = await invite(db, 'sarah.chen@company.com');
+    const id = await invite(db, seedAddress('sarah.chen'));
 
     const scoped = await versionStates(db, id);
     assertStrictEquals(scoped?.length, 1);
@@ -134,7 +136,7 @@ Deno.test('the version list: accepted carries both the'
 + ' pending and accepted rows, matching the bulk subset',
 async () => {
     const db = await seededDb();
-    const id = await invite(db, 'sarah.chen@company.com');
+    const id = await invite(db, seedAddress('sarah.chen'));
 
     const accept = await handleRequest(
         db, await invitationLatched(db, req(
@@ -160,7 +162,7 @@ Deno.test('the version list: declined carries both the'
 + ' pending and declined rows, matching the bulk subset',
 async () => {
     const db = await seededDb();
-    const id = await invite(db, 'jessica.park@company.com');
+    const id = await invite(db, seedAddress('jessica.park'));
 
     const decline = await handleRequest(
         db, await invitationLatched(db, req(
@@ -186,7 +188,7 @@ Deno.test('the version list: revoked carries both the'
 + ' pending and revoked rows, matching the bulk subset',
 async () => {
     const db = await seededDb();
-    const id = await invite(db, 'emily.rodriguez@company.com');
+    const id = await invite(db, seedAddress('emily.rodriguez'));
 
     const revoke = await handleRequest(
         db, await invitationLatched(db, req(
diff --git a/tests/derive-invitation-op-state.test.ts b/tests/derive-invitation-op-state.test.ts
index 94dd9e186..4b8e36f54 100644
--- a/tests/derive-invitation-op-state.test.ts
+++ b/tests/derive-invitation-op-state.test.ts
@@ -18,6 +18,8 @@ import { generateIdentifier } from
     '../shared/identifier.ts';
 import { membershipNameOf } from
     '../shared/membership-name.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 // The document-head oracle: an invitation GET is ONE document
 // read whose head carries `state`. This file proves it agrees
@@ -119,7 +121,7 @@ Deno.test('an invitation GET: pending (granted, unanswered)'
 + ' reads \'pending\', matching its newest version',
 async () => {
     const db = await seededDb();
-    await invite(db, 'sarah.chen@company.com');
+    await invite(db, seedAddress('sarah.chen'));
     const id = nameOf(SARAH);
 
     assertStrictEquals(
@@ -135,7 +137,7 @@ Deno.test('an invitation GET: accepted reads \'accepted\','
 + ' matching its newest version', async () => {
     const db = await seededDb();
     const id = nameOf(SARAH);
-    await invite(db, 'sarah.chen@company.com');
+    await invite(db, seedAddress('sarah.chen'));
 
     const accept = await handleRequest(
         db, await invitationLatched(db, req(
@@ -164,7 +166,7 @@ Deno.test('an invitation GET: declined reads \'declined\','
 + ' matching its newest version', async () => {
     const db = await seededDb();
     const id = nameOf(JESSICA);
-    await invite(db, 'jessica.park@company.com');
+    await invite(db, seedAddress('jessica.park'));
 
     const decline = await handleRequest(
         db, await invitationLatched(db, req(
@@ -193,7 +195,7 @@ Deno.test('an invitation GET: revoked reads \'revoked\','
 + ' matching its newest version', async () => {
     const db = await seededDb();
     const id = nameOf(EMILY);
-    await invite(db, 'emily.rodriguez@company.com');
+    await invite(db, seedAddress('emily.rodriguez'));
 
     const revoke = await handleRequest(
         db, await invitationLatched(db, req(
diff --git a/tests/drift-roster.test.ts b/tests/drift-roster.test.ts
index 000ec7e6d..42f429363 100644
--- a/tests/drift-roster.test.ts
+++ b/tests/drift-roster.test.ts
@@ -45,6 +45,8 @@ import { generateIdentifier } from
     '../shared/identifier.ts';
 import { membershipNameOf } from
     '../shared/membership-name.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 const AI_DRIFT_METHOD_FILTER_1 = generateIdentifier();
 const HUMAN_DRIFT_METHOD_FILTER_1 = generateIdentifier();
@@ -531,7 +533,7 @@ async () => {
 
     // A: fresh grant — pending, named by the pair.
     const sarahGrant = await inviteTo(
-        'sarah.chen@company.com',
+        seedAddress('sarah.chen'),
         '2026-06-01T00:00:00.000000Z',
     );
     assertStrictEquals(sarahGrant.status, 201);
@@ -543,7 +545,7 @@ async () => {
 
     // B: accept — accepted + the membership on the message plane.
     const jessicaGrant = await inviteTo(
-        'jessica.park@company.com',
+        seedAddress('jessica.park'),
         '2026-06-01T00:00:01.000000Z',
     );
     assertStrictEquals(jessicaGrant.status, 201);
@@ -592,7 +594,7 @@ async () => {
 
     // C: decline.
     const emilyGrant = await inviteTo(
-        'emily.rodriguez@company.com',
+        seedAddress('emily.rodriguez'),
         '2026-06-01T00:00:03.000000Z',
     );
     assertStrictEquals(emilyGrant.status, 201);
@@ -607,7 +609,7 @@ async () => {
 
     // D: revoke.
     const marcusGrant = await inviteTo(
-        'marcus@acmecorp.com',
+        seedAddress('marcus.johnson'),
         '2026-06-01T00:00:05.000000Z',
     );
     assertStrictEquals(marcusGrant.status, 201);
@@ -624,7 +626,7 @@ async () => {
     // nothing and does not open another document.
     const beforeDerived = (await deriveInvitations(db)).length;
     const sarahDuplicate = await inviteTo(
-        'sarah.chen@company.com',
+        seedAddress('sarah.chen'),
         '2026-06-01T00:00:07.000000Z',
     );
     assertStrictEquals(sarahDuplicate.status, 200);
diff --git a/tests/fixtures/work-order-histories.json b/tests/fixtures/work-order-histories.json
index 2a650c0be..ebd69d46c 100644
--- a/tests/fixtures/work-order-histories.json
+++ b/tests/fixtures/work-order-histories.json
@@ -51,7 +51,7 @@
      {
       "id": "oeqelDVElwxHYWkWRVTCYw",
       "attribute_id": "oeqelDVElwxHYWkWRVTCYw",
-      "value": "onboard@acme.com"
+      "value": "seed-data+onboard@fusionangle.com"
      }
     ]
    },
diff --git a/tests/head-reads-documents.test.ts b/tests/head-reads-documents.test.ts
index 9474b2c1d..7b6073b55 100644
--- a/tests/head-reads-documents.test.ts
+++ b/tests/head-reads-documents.test.ts
@@ -34,6 +34,8 @@ import { imfFixdate } from '../shared/pair-root.ts';
 import { membershipNameOf } from
     '../shared/membership-name.ts';
 import { captureConsole } from './fixtures/console-capture.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 const STARK = 'AjdvjuECVZEgZoFajaIEkg';
 const ME = 'XXZruirZyAOoRpNxaDnpSA';
@@ -237,7 +239,7 @@ Deno.test('a grant\'s 201 carries its own pair\'s three'
             + '/invitations/',
         token,
         body: {
-            email: 'sarah.chen@company.com',
+            email: seedAddress('sarah.chen'),
             at: '2026-06-04T00:00:00.000000Z',
             expiresAt: '2099-12-31T00:00:00.000000Z',
         },
diff --git a/tests/measure-cli.test.ts b/tests/measure-cli.test.ts
index f3fe10937..aa546d08c 100644
--- a/tests/measure-cli.test.ts
+++ b/tests/measure-cli.test.ts
@@ -25,6 +25,8 @@ import {
     readMeasureServeEnv,
     type MeasureCliFlags,
 } from '../web-app/app/measure-cli.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 function baseFlags(
     over: Partial<MeasureCliFlags> = {},
@@ -349,8 +351,8 @@ Deno.test('passwordFromSeedReveal reads tab lines', () => {
     const text = [
         'Save your demo sign-ins — shown once;',
         '',
-        'sarah.chen@company.com\talice-secret',
-        'demo@example.com\tdemo-secret',
+        seedAddress('sarah.chen') + '\talice-secret',
+        MEASURE_DEMO_EMAIL + '\tdemo-secret',
     ].join('\n');
     assertStrictEquals(
         passwordFromSeedReveal(
@@ -364,7 +366,7 @@ Deno.test('passwordFromSeedReveal reads tab lines', () => {
 Deno.test('passwordFromSeedReveal misses empty secret', () => {
     assertStrictEquals(
         passwordFromSeedReveal(
-            'demo@example.com\t',
+            MEASURE_DEMO_EMAIL + '\t',
             MEASURE_DEMO_EMAIL,
         ),
         null,
diff --git a/tests/mock-data-unaffiliated-identity.test.ts b/tests/mock-data-unaffiliated-identity.test.ts
index 919458354..880811e4d 100644
--- a/tests/mock-data-unaffiliated-identity.test.ts
+++ b/tests/mock-data-unaffiliated-identity.test.ts
@@ -45,6 +45,8 @@ import {
     organizationToken,
     reachableToken,
 } from './token-fixtures.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 // The zero-membership identity: TEST-PLAN B25–B29's
 // fixture. These pin the WORLD the seed creates — the
@@ -71,7 +73,7 @@ Deno.test('the seed yields a login-capable identity whose'
         (row) => row.id === unaffiliated.id,
     );
     assert(pii, 'unaffiliated identity has a PII row');
-    assertStrictEquals(pii.email, 'riley.okafor@example.net');
+    assertStrictEquals(pii.email, seedAddress('riley.okafor'));
 });
 
 Deno.test('the unaffiliated identity holds no profile: its'
diff --git a/tests/pg-seed.test.ts b/tests/pg-seed.test.ts
index 2765231ba..d53bbe421 100644
--- a/tests/pg-seed.test.ts
+++ b/tests/pg-seed.test.ts
@@ -69,6 +69,8 @@ function fakeClient(
 }
 
 const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
+// The seeded organization admin's line of the reveal.
+const SIGN_IN = /^seed-data\+tony\.stark@fusionangle\.com\t/m;
 
 function schemaName(): string {
     const base = Deno.env.get('FA_SCHEMA_NAME')
@@ -303,7 +305,7 @@ async () => {
         },
     );
     const printed = chunks.join('');
-    assertMatch(printed, /demo@example.com\t/);
+    assertMatch(printed, SIGN_IN);
     assert(printed.includes(SEED_REVEAL_HEADER));
     assertStrictEquals(await db.hasSchema(), true);
     assertStrictEquals(chunks.length, 1);
@@ -325,7 +327,7 @@ async () => {
         },
     );
     const printed = chunks.join('');
-    assertMatch(printed, /demo@example.com\t/);
+    assertMatch(printed, SIGN_IN);
     assert(printed.includes(SEED_REVEAL_HEADER));
     assertStrictEquals(await db.hasSchema(), true);
     assertStrictEquals(chunks.length, 1);
@@ -398,10 +400,7 @@ if (OWNER_URL === undefined || OWNER_URL === '') {
         });
         await assertLedgerRoot(sql);
         assertStrictEquals(await isDatabaseEmpty(sql), false);
-        assertMatch(
-            chunks.join(''),
-            /demo@example.com\t/,
-        );
+        assertMatch(chunks.join(''), SIGN_IN);
         const error = await assertRejects(
             () => seedPostgres(
                 sql, adapter, 'bootstrap', {
diff --git a/tests/pin-invitation-client-rehome-parity.test.ts b/tests/pin-invitation-client-rehome-parity.test.ts
index 68860b18b..a22e55fe3 100644
--- a/tests/pin-invitation-client-rehome-parity.test.ts
+++ b/tests/pin-invitation-client-rehome-parity.test.ts
@@ -3,6 +3,8 @@ import type { MemoryDbAdapter } from '../api/db-memory.ts';
 import { deriveIdentityPiiRows } from
     '../api/derive-identity-spine.ts';
 import { seededMockDb } from './mock-seed.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 // Phase 15 gate 6 parity pins: the re-homes that close
 // Author gate 6 for the exit census.
@@ -26,7 +28,7 @@ Deno.test('deriveIdentityPiiRows resolves grantInvitation email'
 + ' message plane is sole oracle)',
 async () => {
     const db = await seededDb();
-    const email = 'sarah.chen@company.com';
+    const email = seedAddress('sarah.chen');
     const fromPairs = (await deriveIdentityPiiRows(db))
         .find(p => p.email === email);
     assert(fromPairs !== undefined);
diff --git a/tests/pin-invitation-write-path-parity.test.ts b/tests/pin-invitation-write-path-parity.test.ts
index 35c09877f..cfecd54b4 100644
--- a/tests/pin-invitation-write-path-parity.test.ts
+++ b/tests/pin-invitation-write-path-parity.test.ts
@@ -15,6 +15,8 @@ import { generateIdentifier } from
     '../shared/identifier.ts';
 import { membershipNameOf } from
     '../shared/membership-name.ts';
+import { seedAddress } from
+    '../api/mock-data/seed-address.ts';
 
 // Phase 14 Task 2 commit 3: the write-path pre-tx-vs-in-tx
 // parity pin. grantInvitation calls pendingInvitationFor (via
@@ -94,7 +96,7 @@ Deno.test('membershipOf: pre-tx vs in-tx agree before and'
     const grant = await mailHandler(alwaysSent).handle(db, req(
         'POST', '/organizations/' + ORGANIZATION_TWO
             + '/invitations/', admin, {
-            email: 'sarah.chen@company.com',
+            email: seedAddress('sarah.chen'),
             at: '2026-06-04T00:00:00.000000Z',
             expiresAt: '2099-12-31T00:00:00.000000Z',
         },
diff --git a/tests/seed-address.test.ts b/tests/seed-address.test.ts
new file mode 100644
index 000000000..c160347d1
--- /dev/null
+++ b/tests/seed-address.test.ts
@@ -0,0 +1,24 @@
+import { assertEquals, assertStrictEquals } from '@std/assert';
+import { seedAddress } from '../api/mock-data/seed-address.ts';
+import {
+    buildMembers, buildUnaffiliatedIdentity,
+} from '../api/mock-data/members.ts';
+
+Deno.test('a seeded address is ours, tagged with its name', () => {
+    assertStrictEquals(
+        seedAddress('onboard'), 'seed-data+onboard@fusionangle.com',
+    );
+});
+
+Deno.test('every seeded person has the address of their name', () => {
+    const people = [...buildMembers(), buildUnaffiliatedIdentity()];
+    assertEquals(
+        people.map((person) => person.email),
+        people.map((person) => seedAddress(
+            person.name.toLowerCase().replace(' ', '.'),
+        )),
+    );
+    assertStrictEquals(
+        new Set(people.map((person) => person.email)).size, 12,
+    );
+});
```

## D1-code

```diff D1-code
diff --git a/api/mock-data/members.ts b/api/mock-data/members.ts
index 1ecfa9264..ff33b5f57 100644
--- a/api/mock-data/members.ts
+++ b/api/mock-data/members.ts
@@ -7,6 +7,7 @@ import {
     ORGANIZATION_TWO,
     STARK_ORGANIZATION,
 } from './seed-constants.ts';
+import { seedAddress } from './seed-address.ts';
 
 // The organization admin's title at each organization it
 // holds a seat at: one person, two seats, two profiles
@@ -53,7 +54,7 @@ export function buildMembers():
         {
             id: 'MQFcPtrZPIGjMCRAXtZUnA',
             name: 'Sarah Chen',
-            email: 'sarah.chen@company.com',
+            email: seedAddress('sarah.chen'),
             title: 'Project Lead',
             department: 'Operations',
             strengths: [
@@ -76,7 +77,7 @@ export function buildMembers():
         {
             id: 'VvzFEpfYONDAsCCwNlIFCQ',
             name: 'Mike Thompson',
-            email: 'mike.thompson@company.com',
+            email: seedAddress('mike.thompson'),
             title: 'ML Engineer',
             department: 'Engineering',
             strengths: [
@@ -99,7 +100,7 @@ export function buildMembers():
         {
             id: 'zyGBRshxOnKHUfcyFRqowg',
             name: 'Jessica Park',
-            email: 'jessica.park@company.com',
+            email: seedAddress('jessica.park'),
             title: 'Data Scientist',
             department: 'Analytics',
             strengths: [
@@ -122,7 +123,7 @@ export function buildMembers():
         {
             id: 'DAjUkaBUIZbXSQeoLDZEXQ',
             name: 'David Martinez',
-            email: 'david.martinez@company.com',
+            email: seedAddress('david.martinez'),
             title: 'Backend Developer',
             department: 'Engineering',
             strengths: [
@@ -145,7 +146,7 @@ export function buildMembers():
         {
             id: 'CJrglMsNBxOWWfbihHQSeg',
             name: 'Emily Rodriguez',
-            email: 'emily.rodriguez@company.com',
+            email: seedAddress('emily.rodriguez'),
             title: 'UX Designer',
             department: 'Design',
             strengths: [
@@ -168,7 +169,7 @@ export function buildMembers():
         {
             id: 'IzdIgJaTTfIZQUudGcmdtA',
             name: 'Alex Kim',
-            email: 'alex.kim@company.com',
+            email: seedAddress('alex.kim'),
             title: 'Product Manager',
             department: 'Product',
             strengths: [
@@ -191,7 +192,7 @@ export function buildMembers():
         {
             id: 'SsVAZghfSzMZRZmxNKIizw',
             name: 'Marcus Johnson',
-            email: 'marcus@acmecorp.com',
+            email: seedAddress('marcus.johnson'),
             title: 'manager',
             department: 'Product',
             strengths: [
@@ -213,7 +214,7 @@ export function buildMembers():
         {
             id: 'jrMOZzVdWXvLgMpcHoyBTw',
             name: 'David Kim',
-            email: 'david.kim@company.com',
+            email: seedAddress('david.kim'),
             title: 'member',
             department: 'Engineering',
             strengths: [
@@ -236,7 +237,7 @@ export function buildMembers():
         {
             id: 'RPzLGrWcstxLaHoBcViPLQ',
             name: 'Lisa Wang',
-            email: 'lisa@acmecorp.com',
+            email: seedAddress('lisa.wang'),
             title: 'viewer',
             department: 'Sales',
             strengths: [
@@ -258,7 +259,7 @@ export function buildMembers():
         {
             id: 'ovKCDVqguNMVIiAyjSYeIg',
             name: 'James Miller',
-            email: 'james@acmecorp.com',
+            email: seedAddress('james.miller'),
             title: 'member',
             department: 'Engineering',
             strengths: [
@@ -280,7 +281,7 @@ export function buildMembers():
         {
             id: 'XXZruirZyAOoRpNxaDnpSA',
             name: 'Tony Stark',
-            email: 'demo@example.com',
+            email: seedAddress('tony.stark'),
             title: 'Admin',
             department: 'Product',
             strengths: [
@@ -310,14 +311,12 @@ export function buildMembers():
 // buildMembers(): that loop seeds a membership per entry
 // and assignOrganization is index-sensitive; this
 // identity's whole point is the empty membership ledger.
-// Outside email domain — every @company.com identity is a
-// seeded member.
 export function buildUnaffiliatedIdentity():
     SeedHumanMember {
     return {
         id: '_CgIO8a_dKa_WNNUSWlA2A',
         name: 'Riley Okafor',
-        email: 'riley.okafor@example.net',
+        email: seedAddress('riley.okafor'),
         title: 'Consultant',
         department: 'Advisory',
         strengths: [
diff --git a/api/mock-data/seed-address.ts b/api/mock-data/seed-address.ts
new file mode 100644
index 000000000..e708ca123
--- /dev/null
+++ b/api/mock-data/seed-address.ts
@@ -0,0 +1,8 @@
+// Every seeded person's address is one mailbox the product's
+// own domain receives, tagged with who the person is, so a
+// mail sent to a seeded person reaches no stranger.
+export const SEED_MAILBOX = 'seed-data@fusionangle.com';
+
+export function seedAddress(tag: string): string {
+    return SEED_MAILBOX.replace('@', `+${tag}@`);
+}
diff --git a/api/mock-data/seed-message-pairs.ts b/api/mock-data/seed-message-pairs.ts
index f799265d3..6ff6a1eb6 100644
--- a/api/mock-data/seed-message-pairs.ts
+++ b/api/mock-data/seed-message-pairs.ts
@@ -97,6 +97,7 @@ import {
     TIER_PROJECTS_LIMIT,
     TIER_IDEAS_LIMIT,
 } from './seed-constants.ts';
+import { seedAddress } from './seed-address.ts';
 import {
     daysFromNow,
     humanMemberPoolsByOrganization,
@@ -409,7 +410,7 @@ export const mockStateFieldValues: StateFieldValueEntity[] = [
         id: 'NgDFoYnvUQUoXHdTgLHqVA',
         state_event_id: WO01_REVIEW_EVENT_ID,
         attribute_id: fEmail,
-        value: 'onboard@acme.com',
+        value: seedAddress('onboard'),
     },
     {
         id: 'lZYDJpDRuccNsrUiAPLxSA',
@@ -1238,7 +1239,7 @@ export function bootstrapCurrentMemberPiiBody():
     Record<string, unknown> {
     return {
         name: 'Tony Stark',
-        email: 'demo@example.com',
+        email: seedAddress('tony.stark'),
         phone: '+1 (555) 123-4567',
         bio: 'Passionate about building'
             + ' products that solve'
diff --git a/tests/browser/fixtures.ts b/tests/browser/fixtures.ts
index b102058a1..1ef38c021 100644
--- a/tests/browser/fixtures.ts
+++ b/tests/browser/fixtures.ts
@@ -5,6 +5,8 @@
 // (FA_STATIC_ROOT).
 
 import { handleRequest } from '../../api/api.ts';
+import { seedAddress } from
+    '../../api/mock-data/seed-address.ts';
 import { MemoryStorageBackend } from
     '../../api/backend-memory.ts';
 import {
@@ -73,8 +75,8 @@ import {
     waitPageReady,
 } from '../../web-app/app/browser-drive.ts';
 
-export const ADMIN_EMAIL = 'demo@example.com';
-export const SECOND_EMAIL = 'sarah.chen@company.com';
+export const ADMIN_EMAIL = seedAddress('tony.stark');
+export const SECOND_EMAIL = seedAddress('sarah.chen');
 export const VIEWPORT = { width: 1280, height: 800 };
 const CONDITION_TIMEOUT_MS = 10_000;
 const DRAG_STEPS = 8;
diff --git a/web-app/app/measure-cli.ts b/web-app/app/measure-cli.ts
index 47b67a466..aa8a36c6e 100644
--- a/web-app/app/measure-cli.ts
+++ b/web-app/app/measure-cli.ts
@@ -3,10 +3,12 @@
 
 import { DEFAULT_PROFILE_PAGES } from
     './measure-profile-core.ts';
+import { seedAddress } from
+    '../../api/mock-data/seed-address.ts';
 
 export const DEFAULT_RUNS = 25;
 export const DEFAULT_BUDGET_SIGMAS = 1.5;
-export const MEASURE_DEMO_EMAIL = 'demo@example.com';
+export const MEASURE_DEMO_EMAIL = seedAddress('tony.stark');
 export const MEASURE_SERVER_ENTRY = './fusion-angle';
 export const MEASURE_SEED_COMMAND = './bin/postgres-seed';
 
```

## A9-docs

```diff A9-docs
diff --git a/ARCHITECTURE.md b/ARCHITECTURE.md
index 0b86d8ef5..b026c2294 100644
--- a/ARCHITECTURE.md
+++ b/ARCHITECTURE.md
@@ -1460,7 +1460,14 @@ subscriber that throws is reported (`reportError`), and
 every other still hears the ring. A painted panel
 reads again in place and keeps what the person chose
 while the new read still has it; a first load keeps its
-loading state. A channel has two inputs: this tab's own
+loading state. What the person has open can hold a ring
+(`RingReader`, `web-app/app/ring-reader.ts`). A form
+filled from the held read holds the next read until it
+closes, so its save names the head it was filled from. A
+dialog drawn in the panel, or a control moved and not
+saved, holds the paint alone, so a confirm names the
+newest head. A save that a 412 refuses says "this changed
+since you opened it". A channel has two inputs: this tab's own
 write, through `notify()`, which paints whether or not a
 stream is up, and the ring, which carries every write the
 server rings, this tab's own too, so the writer's tab
diff --git a/DESIGN-SYSTEM.md b/DESIGN-SYSTEM.md
index 9cc7df744..a4ea6a496 100644
--- a/DESIGN-SYSTEM.md
+++ b/DESIGN-SYSTEM.md
@@ -244,9 +244,12 @@ Whether the panel is under the list is asked of the
 layout (`isUnder`), never of a breakpoint named again in
 script, and a pick then scrolls to the panel. A repaint
 never drops focus to `<body>`: a card that held focus
-hands it to its item's card (`repaintCards`), and a panel
-that loses the control holding focus takes it itself
-(`repaintPanel`), so each panel carries `tabindex="-1"`.
+hands it to its item's card (`repaintCards`), a panel read
+again in place hands it to the control drawn in the old
+one's place and stays scrolled where it was
+(`repaintInPlace`), and a panel that draws no such control
+takes it itself (`repaintPanel`), so each panel carries
+`tabindex="-1"`.
 The address names the open item through `itemAddress`
 (`web-app/app/item-address.ts`).
 
@@ -256,14 +259,14 @@ its list does is under it'; tests/item-address.test.ts
 tests/browser/ideas.test.ts 'the arrow keys walk the cards
 and open them', 'under the list the arrow keys move focus
 only', 'under the list a card click scrolls to the panel',
-'a repaint that takes the focused control leaves focus on
-the panel', and 'a list repaint keeps focus on its card';
+'Edit and Cancel leave focus on the panel, and a bell on
+its control', and 'a list repaint keeps focus on its card';
 tests/browser/flows.test.ts 'the arrow keys walk the cards
 and open them'; tests/browser/records.test.ts 'the arrow
 keys on a reorder handle move its card and open nothing';
 tests/browser/workbox-box.test.ts 'the arrow keys walk the
-rows and open them' and 'a bell's repaint leaves focus in
-the box'.
+rows and open them' and 'a bell's repaint leaves focus on
+its control'.
 
 When groups exist, use native `<optgroup label>` —
 introducing case: AI-member model picker
diff --git a/TEST-PLAN.md b/TEST-PLAN.md
index 38145d192..aab4429af 100644
--- a/TEST-PLAN.md
+++ b/TEST-PLAN.md
@@ -8140,18 +8140,20 @@ next case.
   the same way. Focus Edit, or on Flows the panel's
   "Open in designer", or on the Workbox the box's
   Claim, then change that item in another tab. PASS:
-  the panel repaints and focus rests on it. Focus never
-  falls to the top of the page, and focus held on a
-  list card or outside the panel stays where it was.
-  Pin: tests/browser/records.test.ts 'a repaint that
-       takes the focused control leaves focus on the
-       panel'; the same name in
-       tests/browser/ideas.test.ts,
-       tests/browser/projects.test.ts, and
-       tests/browser/flows.test.ts;
+  the panel repaints and focus rests on the same
+  control. Focus never falls to the top of the page, and
+  focus held on a list card or outside the panel stays
+  where it was.
+  Pin: tests/browser/records.test.ts 'Edit and Cancel
+       leave focus on the panel, and a bell on its
+       control'; the same name in
+       tests/browser/ideas.test.ts and
+       tests/browser/projects.test.ts;
+       tests/browser/flows.test.ts 'a repaint keeps
+       focus on the panel's control';
        tests/browser/workbox-box.test.ts 'a bell's
-       repaint leaves focus in the box' and 'a bell that
-       shows a failed box again takes no focus';
+       repaint leaves focus on its control' and 'a bell
+       that shows a failed box again takes no focus';
        exploratory — the next Tab's landing place
 
 ---
diff --git a/TODO.md b/TODO.md
index eadadc037..7fe407c99 100644
--- a/TODO.md
+++ b/TODO.md
@@ -1027,37 +1027,24 @@ Each entry carries its oracle.
   outcome is never resent. A latched save answers 412,
   and an error carries its response
   (`RequestError.response`, `shared/http-errors.ts`),
-  yet a page that holds a message
-  and is refused keeps the stale head
-  (`web-app/ideas/idea-panel.ts`, `web-app/ideas/index.ts`,
+  yet an edit form that is refused keeps the stale head
+  (`web-app/ideas/idea-panel.ts`,
   `web-app/projects/project-panel.ts`,
-  `web-app/projects/index.ts`,
-  `web-app/records/record-panel.ts`,
-  `web-app/records/index.ts`, and
-  `web-app/organization/index.ts`),
-  so every
-  retry refuses until a bell refetch or a reload; the
-  members page reads the member again on Cancel after an
-  ignored refresh or a failed save, which brings back
-  the profile head and the PII head together, though
-  `stale` can be cleared under a newer ignored refresh:
-  a save's reload, ticketed before a later refresh, can
-  land after that refresh was ignored while the form
-  was open, and it then clears `stale`, so read mode
-  shows the page's own head while a newer one is
-  stored, until the next bell (spec Decision 6, which
-  has a reload that lands clear it, allows this; the fix
-  idea records the highest ignored ticket and reads
-  again when a reload lands below it), `cancelEdit`
-  clears `stale` before its re-read lands, so a failed
-  re-read leaves no flag, and the members page's `void
-  refresh(…)` calls (the bell subscription,
-  `reportSaveFault` in read mode, and `cancelEdit`)
-  surface a failed read through the unhandled-rejection
-  floor (`initErrorSurfacing`,
-  `web-app/app/error-helpers.ts`), not `reportFault`:
-  the toast appears, but without the gesture's name; the
-  drag reorders surface nothing on a refusal (ideas,
+  `web-app/records/record-panel.ts`, and
+  `web-app/organization/index.ts`), so where no ring came
+  every retry refuses until a reload; the members page
+  reads the member again when its form closes after a
+  failed save (`reportSaveFault`,
+  `web-app/members/member-panel.ts`), and a refused
+  confirm on a panel reads that panel again at once; a
+  read that a ring starts and that fails surfaces through
+  the unhandled-rejection floor (`initErrorSurfacing`,
+  `web-app/app/error-helpers.ts`), not `reportFault`
+  (ideas, projects, members, and identities): the toast
+  appears, but without the gesture's name, and the panel
+  keeps its last paint until the next ring; the
+  drag reorders keep the stale head too, and surface
+  nothing on a refusal (ideas,
   projects, records, organization); the
   flow save's per-attempt read and `postFlowUndo`'s
   read-on-412 are the model; and a held-item miss also
@@ -1475,15 +1462,16 @@ measurement, and internal work.
   beside it, and one read follows the first
   Rank: 2 · I · C1
 - A subscriber guards no read in flight. A ring starts
-  a read in every subscriber whatever is already in
-  flight (`reloadRecord`,
-  `web-app/records/record-panel.ts:297`; `reloadIdea`,
-  `web-app/ideas/idea-panel.ts:178`; the members page's
-  `rereadMembers`), so two rings a fold apart can
-  overlap, and the last answer to land paints last, even
-  where it was read first. The subscription API is void
-  callbacks across every page, so the guard is one rule
-  for all of them. Oracle: a ring that arrives while a
+  a read of every page's list whatever is already in
+  flight (`refresh`, `web-app/ideas/index.ts`; the
+  members page's `rereadMembers`), so two rings a fold
+  apart can overlap, and the last answer to land paints
+  last, even where it was read first. The six panels
+  `RingReader` (`web-app/app/ring-reader.ts`) reads for
+  are guarded; the lists, and the pages with no panel,
+  are not. The subscription API is void callbacks across
+  every page, so the guard is one rule for all of them.
+  Oracle: a ring that arrives while a
   subscriber's read is in flight starts no second read
   beside it; one read follows the first
   Rank: 2 · I · C2
@@ -1903,7 +1891,7 @@ measurement, and internal work.
   (`web-app/app/presenters/flow-stats.ts:307`), so Enter
   or a click on Next leaves the keyboard user on the
   body. A ring keeps focus on the stepper
-  (`focusedControlOf`, `web-app/flows/stats.ts:206`); the
+  (`repaintInPlace`, `web-app/app/card-picker.ts`); the
   person's own step does not. It predates the bell.
   Oracle: Enter on Next, and a click on it, leave focus
   on Next while it is enabled
@@ -1911,18 +1899,13 @@ measurement, and internal work.
 - A ring's in-place repaint drops what the person
   selected inside a panel. A painted panel reads again
   and paints over itself on every ring
-  (`reloadRecord`, `web-app/records/record-panel.ts:297`;
-  `reloadIdea`, `web-app/ideas/idea-panel.ts:178`), so
-  a text selection in it is lost, and focus on a control
-  the repaint replaces moves to the panel, even when the
-  read changed nothing the panel shows; any writer in
-  the organization now rings it. The flow stats bar
-  already keeps the focused control across a ring
-  (`focusedControlOf`, `web-app/flows/stats.ts:206`):
-  the records and ideas panels want the same principle.
+  (`repaintInPlace`, `web-app/app/card-picker.ts`), which
+  keeps its scroll and its focused control, but a text
+  selection in it is lost, even when the read changed
+  nothing the panel shows; any writer in the organization
+  rings it.
   Oracle: a ring whose read changes nothing in the open
-  panel leaves its nodes, the selection, and focus as
-  they were
+  panel leaves its nodes and the selection as they were
   Rank: 2 · V · C1
 - The stopped toast at the identity's stream cap says to
   reload, and a reload meets the same cap. An identity
@@ -2392,7 +2375,7 @@ measurement, and internal work.
   `page failed to init`. The empty ideas list arms
   `subscribeOnce` (`client/channels.ts:114-118`), whose
   next wake, a ring or a same-tab idea write, re-runs
-  `init` (`web-app/ideas/index.ts:65`). A same-tab idea
+  `load` (`web-app/ideas/index.ts`). A same-tab idea
   write waking the empty list is accepted: the bell
   reaches the browser spec, R11. Where no
   `#ideas-list` remains, `$required` throws and
@@ -4360,15 +4343,10 @@ measurement, and internal work.
   (name lie —
   `tests/adapters-record-instances.test.ts`,
   `tests/api-instances-create.test.ts`); member
-  detail's redundant reads (`refresh` on every member
-  bell, `web-app/members/member-panel.ts:304-308`,
-  `:457-484`, beside the save's own re-read at
-  `:822`; the reload landing rule, with its ticket
-  guard, `readLanded`, `stale = false`, state, and
-  rerender, now appears three times, in
-  `saveHumanMember`, `saveAIMember`, and
-  `saveServiceMember`, where one `landReload` would hold
-  it); `#noteMutation` / `history()` beside
+  detail's redundant reads (`reloadMember` on every
+  member bell, `web-app/members/member-panel.ts`, beside
+  the save's own re-read in `showSaved`);
+  `#noteMutation` / `history()` beside
   `advanceHistory`
   (`web-app/app/presenters/flow-designer.ts:200-206`);
   the shell's hand-kept copy of the reveal header
```

## C2-docs

```diff C2-docs
diff --git a/DESIGN-SYSTEM.md b/DESIGN-SYSTEM.md
index a4ea6a496..a057e2a9d 100644
--- a/DESIGN-SYSTEM.md
+++ b/DESIGN-SYSTEM.md
@@ -41,9 +41,10 @@ wherever the designer's header keeps its natural height:
   16 px root. The designer's header is padding 2 × 1rem, three
   1.5rem switches, two 0.5rem gaps, and a 1 px rule, in
   `border-box`: 32 + 72 + 16 + 1. That is the designer's
-  natural height and its `min-height`, not a cap: below about
-  860 px a long flow name wraps and grows the designer's
-  header, so there the two canvases are not promised equal.
+  natural height and its `min-height`, not a cap: below
+  900 px its controls wrap onto a second row where they do
+  not fit and grow the header, so there the two canvases
+  are promised equally wide and not equally high.
   The stats header takes the token as its fixed `height` from
   md up, and as its `min-height` on phones.
 - `--width-flow-tools: 3rem` — the designer's tool column: a
@@ -358,7 +359,19 @@ Stroke 2px; color inherits. `ICON_SIZE` extends
 Named: `sm` 640px, `md` 768px, `lg` 1024px, `xl`
 1280px. `layout.css` shows and hides chrome;
 `responsive.css` carries grid-column, visibility, and
-reduced-motion.
+reduced-motion. A page's own sheet loads after it and
+wins, so `pages-dashboard.css` lays the dashboard out at
+every width. 900px is the flow designer header's alone.
+
+No page scrolls sideways at 390 or 320 px. A row of chips
+or buttons wraps (`flex-wrap`), a read-only value breaks
+(`break-anywhere`), and a part that must be wide scrolls
+in its own box, which `.main-content`'s `min-width: 0`
+lets it do.
+
+Pin: tests/browser/window-width.test.ts 'no page outgrows
+a 390 px phone', 'no page outgrows a 320 px phone', and 'a
+wide part scrolls inside its page'.
 
 ## Motion and elevation
 
diff --git a/FLOW-CANVAS.md b/FLOW-CANVAS.md
index 190ff87f6..34bcd7d35 100644
--- a/FLOW-CANVAS.md
+++ b/FLOW-CANVAS.md
@@ -428,10 +428,11 @@ one bar in the header, after the back button, the title, and
 the window badge. The header is `--height-flow-header` high
 (DESIGN-SYSTEM.md `## Tokens`), and the gutter is
 `--width-flow-tools` wide, so the canvas measures what the
-designer's measures. That parity is promised where the
-designer's header and page fit: the parity tests run at
-900x700 and up, and at 800x700 the designer itself overflows
-its page sideways. The bar changes with width:
+designer's measures. Below 900 px the designer's header
+wraps and grows, so there the canvases are as wide as each
+other and not as high: the parity tests compare both from
+900x700 up, and the width alone at 800x700. The bar changes
+with width:
 
 - at `xl` (1280 px) and above, one row, with the legend
   caption `share of flow time` seen;
diff --git a/TEST-PLAN.md b/TEST-PLAN.md
index aab4429af..91ea0e7a7 100644
--- a/TEST-PLAN.md
+++ b/TEST-PLAN.md
@@ -2242,11 +2242,11 @@ Flows tab; open the tab a case reads.
        tests/presenter-dashboard-objective-aggregates.test.ts
        'heading reads "Objectives"';
        tests/objectives-card-width.test.ts 'the
-       Objectives card fills the overview grid column';
-       tests/objectives-card-width.test.ts 'the
-       Objectives card matches the gauge column height';
+       Objectives card fills its grid column';
+       tests/objectives-card-width.test.ts 'from 768px the
+       card stands beside the gauges';
        tests/objectives-card-width.test.ts 'the overview
-       grid stacks full-width under 768px';
+       stands in one column on a phone';
        exploratory — the visual order/layout of the 4
        surfaces and the painted arcs and zones
 - [ ] **C5** Sidebar navigation links all function correctly. PASS: clicking a sidebar link navigates to the expected page.
@@ -8602,7 +8602,7 @@ NPS", and "Improve employee morale" are not.
        tests/presenter-dashboard-objective-aggregates.test.ts
        'heading reads "Objectives"';
        tests/objectives-card-width.test.ts 'the
-       Objectives card fills the overview grid column';
+       Objectives card fills its grid column';
        exploratory — the live grid placement beside the
        three gauge cards
 - [ ] **K28** Inspect the Impact gauge. PASS: one half
diff --git a/TODO.md b/TODO.md
index 7fe407c99..d25201e32 100644
--- a/TODO.md
+++ b/TODO.md
@@ -903,6 +903,21 @@ Each entry carries its oracle.
   reads every inbox card one line tall at 1280×800 and
   `scrollWidth <= innerWidth` at 320px
   Rank: 2 · V · C2
+- The dashboard scrolls sideways from 768 to 1148 px.
+  Its page is 1149 px wide there, sidebar included, and
+  one column is not enough: at 768 that is 805. Three
+  rules change together, and the widths are measured
+  again: the two-column gate at 768
+  (`web-app/app/styles/pages-dashboard.css`); the restack
+  of the score row, which stops at 767
+  (`.objective-aggregates-card .score-row`,
+  `web-app/app/styles/responsive.css`); and the drill
+  row's fixed tracks from 768 up, `16.5rem 110px
+  minmax(0, 1fr) 9.5rem` (`.objective-drill .score-row`,
+  `web-app/app/styles/components-metrics.css`). Oracle:
+  `tests/browser/window-width.test.ts` finds the
+  dashboard no wider than its window at 768 and 1024
+  Rank: 2 · V · C2
 - A latched write aligned to RFC 9110 §13.1.1. When
   its `If-Match` fails, the RFC lets the origin answer
   2xx if it can verify that the requested state change
@@ -1334,19 +1349,6 @@ measurement, and internal work.
   and click empty canvas — each keeping the zoomed
   camera
   Rank: 2 · I · C1
-- The Flow Designer page overflows sideways at 800x700.
-  Its header outgrows the window, the page's
-  `scrollWidth` is 835, and its canvas runs 465 px wide
-  against the stats page's 430, so the stats page's
-  canvas parity with the designer is promised only
-  where the designer's header and page fit
-  (FLOW-CANVAS.md `## Stats variant`; the parity tests
-  run at 900x700 and up). A designer change of its own.
-  Oracle: a Layer 2 test in
-  `tests/browser/flow-canvas-box.test.ts` finds the
-  designer's `scrollWidth` 800 at 800x700 and its canvas
-  as wide as the stats canvas
-  Rank: 2 · I · C1
 - The top-bar bell keeps its invitation count after a
   refused accept until the next navigation: notifying
   would re-run the page's pending-only refresh and drop
```

## B2-docs

```diff B2-docs
diff --git a/TEST-PLAN.md b/TEST-PLAN.md
index 91ea0e7a7..3007fa0ab 100644
--- a/TEST-PLAN.md
+++ b/TEST-PLAN.md
@@ -1713,10 +1713,10 @@ Flows tab; open the tab a case reads.
   number, Save. Navigate away, return. PASS: changed
   phone persists, and the address the invitation landed
   is unchanged.
-  Pin: tests/members-detail-reduce.test.ts 'a changed
-       field returns the three editable fields and no
-       address' (decides an edited field produces a PII
-       patch carrying the new value and no address);
+  Pin: tests/human-save-words.test.ts 'each changed field
+       is named in its own document' (decides an edited
+       phone is a contact change, which alone sends the
+       PII PUT);
        tests/browser/member-address.test.ts 'an
        organization admin sees a co-member address as
        text and a name save keeps it' (decides a save
@@ -7693,17 +7693,14 @@ FSM, unlike `flows/detail`).
        profile' (decides a Title edit persists via the
        profile's PUT, whose answer is the head a read
        then finds);
-       tests/members-detail-reduce.test.ts 'a changed
-       field returns the three editable fields and no
-       address' (decides a changed PII field — the
-       fixture changes `name`, and
-       `humanMemberPiiPatchIfDirty` ORs name, phone, and
-       bio, so a Bio edit takes the same path — fires the
-       PII PUT, which carries the address it read);
-       tests/members-detail-reduce.test.ts 'an unchanged
-       draft returns undefined — a detail-only save
-       omits the PUT identities/:id/pii call' (decides a
-       Title-only save omits the PII PUT);
+       tests/human-save-words.test.ts 'each changed field
+       is named in its own document' (decides a Bio edit
+       is a contact change, which fires the PII PUT, and a
+       Title-only save is none, which omits it);
+       tests/browser/member-save-conflict.test.ts 'Cancel
+       after a refused contact hop shows the stored phone,
+       and the next save lands' (decides what a save that
+       lands in half says);
        tests/adapters-ai-members.test.ts 'putAIMember
        updates the agent document' (decides a Skill
        Focus edit persists via
```

## D2-docs

```diff D2-docs
diff --git a/TEST-PLAN.md b/TEST-PLAN.md
index 3007fa0ab..567932d8c 100644
--- a/TEST-PLAN.md
+++ b/TEST-PLAN.md
@@ -819,8 +819,8 @@ under `FA_SHA_RESULT_CACHE_ROOT`.
   your demo sign-ins — shown once; copy them
   now.` plus one `username<TAB>password` line
   per seeded human (including
-  `demo@example.com` and
-  `sarah.chen@company.com`); listen stdout has
+  `seed-data+tony.stark@fusionangle.com` and
+  `seed-data+sarah.chen@fusionangle.com`); listen stdout has
   no passwords; seed does not travel over
   HTTP; the harness lists the A3 task as
   running after the listen. A3 is SV1.
@@ -829,8 +829,8 @@ under `FA_SHA_RESULT_CACHE_ROOT`.
        — the live process listening, the A3
        task running under the harness, the
        stdout/HTTP boundary, and that
-       `demo@example.com` and
-       `sarah.chen@company.com` are specifically
+       `seed-data+tony.stark@fusionangle.com` and
+       `seed-data+sarah.chen@fusionangle.com` are specifically
        among the 12 printed lines, including
        Riley Okafor (the test counts lines, not
        names)
@@ -849,7 +849,7 @@ under `FA_SHA_RESULT_CACHE_ROOT`.
 
 ## AA. Data Entry Workflow
 
-Sign in as `demo@example.com` (Tony Stark), the seed
+Sign in as `seed-data+tony.stark@fusionangle.com` (Tony Stark), the seed
 reveal's admin credential. Stark Industries is the
 active organization throughout — AA never switches to
 the second organization.
@@ -888,7 +888,7 @@ the second organization.
        the AI and Service fields are the dialog's
        fields); exploratory — the live dialog affordance
        and its AI default
-- [ ] **AA5** Sarah Chen (`sarah.chen@company.com`,
+- [ ] **AA5** Sarah Chen (`seed-data+sarah.chen@fusionangle.com`,
   Title: Project Lead, Department: Operations) is
   already seated on Stark — do not invite her; she is a
   member, and the dialog says so (V2). Instead invite a
@@ -900,7 +900,7 @@ the second organization.
   exchange; if AA3's sign-in was less than a minute
   ago, wait a minute first (the B30 note says why).
   Click "Invite member", type
-  `jordan.rivera@company.com`, and click "Send
+  `jordan.rivera@example.com`, and click "Send
   invitation". PASS: the dialog stays open, the Email
   field is cleared and holds the focus, no toast fires,
   and the report under it (`#invite-member-report`,
@@ -1805,7 +1805,7 @@ Flows tab; open the tab a case reads.
   Pin: exploratory — the live validation
 - [ ] **B8** Enter `test@example.com`, password `123`. PASS: "Password must be at least 6 characters" error on password.
   Pin: exploratory — the live validation
-- [ ] **B9** Enter the seeded admin credentials (`demo@example.com` + the password revealed at seed time), click "Sign in". PASS: button shows spinner briefly, then navigates to `dashboard/index.html`. Auto-login is retired, so an unseeded credential is rejected with "Invalid email or password.".
+- [ ] **B9** Enter the seeded admin credentials (`seed-data+tony.stark@fusionangle.com` + the password revealed at seed time), click "Sign in". PASS: button shows spinner briefly, then navigates to `dashboard/index.html`. Auto-login is retired, so an unseeded credential is rejected with "Invalid email or password.".
   Pin: tests/browser/sign-in.test.ts 'sign-in lands on
        the dashboard as the seeded admin';
        tests/browser/sign-in.test.ts 'a wrong password
@@ -1945,7 +1945,7 @@ Flows tab; open the tab a case reads.
 
 ### Zero-membership landing (org gate)
 
-> Setup for B25–B29: these exercise the boot/login org gate that lands a ZERO-membership identity on its pending invitations (accepting one grants the first membership and unblocks every org-scoped route). The mock seed provides that identity: Riley Okafor, `riley.okafor@example.net` — login-capable (its `username<TAB>password` line prints on crank stdout with the other demo sign-ins), holder of ZERO membership rows, with one seeded PENDING invitation from Stark Industries. Sign in as Riley with the stdout credentials to enter the zero-membership state. The member panel's Remove, `postMembershipRemoval`, puts an accepted membership to `removed` but not the last accepted admin, so a zero-membership identity can also be MADE: remove a seeded member's accepted membership, then sign in as them. Do NOT accept (or decline) the pending invitation while B25–B29 are in flight — accepting grants the first membership and breaks B26/B29 on the same pass — and leave it pending for the rest of the walk (V8). `getOrganizations` is fenced to the derived membership ledger, so an identity that truly reaches no org lands here regardless of how it got there.
+> Setup for B25–B29: these exercise the boot/login org gate that lands a ZERO-membership identity on its pending invitations (accepting one grants the first membership and unblocks every org-scoped route). The mock seed provides that identity: Riley Okafor, `seed-data+riley.okafor@fusionangle.com` — login-capable (its `username<TAB>password` line prints on crank stdout with the other demo sign-ins), holder of ZERO membership rows, with one seeded PENDING invitation from Stark Industries. Sign in as Riley with the stdout credentials to enter the zero-membership state. The member panel's Remove, `postMembershipRemoval`, puts an accepted membership to `removed` but not the last accepted admin, so a zero-membership identity can also be MADE: remove a seeded member's accepted membership, then sign in as them. Do NOT accept (or decline) the pending invitation while B25–B29 are in flight — accepting grants the first membership and breaks B26/B29 on the same pass — and leave it pending for the rest of the walk (V8). `getOrganizations` is fenced to the derived membership ledger, so an identity that truly reaches no org lands here regardless of how it got there.
 
 - [ ] **B25** From the zero-membership state (Riley Okafor before B28; Marcus Johnson after it — either drives the same gate), click "Sign out", then sign in again with that member's credentials. PASS: the `refresh_token` cookie is cleared (`Set-Cookie` `Max-Age=0`) — sign-out is not org-fenced; a zero-membership identity must still revoke. Lands directly on `invitations/index.html` — NOT the `?return=` target and NOT the dashboard "Something went wrong" card; no flash of the dashboard shell (the auth-page short-circuit decides before the first navigation). Sidebar renders the member chip from token claims with NO org switcher. Navigating Back after sign-out does not boot into the account.
   Pin: tests/api-identity-token-revocations-self.test.ts
@@ -2009,7 +2009,7 @@ Flows tab; open the tab a case reads.
        after the card renders) and the rest of the
        rendered seeded card: its date line, Pending
        badge, and Accept / Decline buttons
-- [ ] **B28** As the demo admin, open Marcus Johnson in the member panel (`marcus@acmecorp.com` — a seeded single-seat Stark member no later case needs; remove no one else), click Remove, confirm in the alertdialog (its copy says access ends at the next token refresh). PASS: a "Member removed" toast, the roster no longer lists them. The write is `postMembershipRemoval`: the held membership, `accepted` → `removed`. Sign in as that member. PASS: lands on `invitations/index.html` — the gate fires for a made orphan exactly as for the seeded one. Then sign in as an untouched seeded member (e.g. the demo admin) and load a gated page. PASS: lands on the `?return=` target / dashboard as before — the org gate does not fire for an identity that reaches an org (B16/B18 unaffected). Also confirm the demo admin's own panel shows no Remove — it is Stark's only accepted admin. After PASS, sign back in as Riley for B29.
+- [ ] **B28** As the demo admin, open Marcus Johnson in the member panel (`seed-data+marcus.johnson@fusionangle.com` — a seeded single-seat Stark member no later case needs; remove no one else), click Remove, confirm in the alertdialog (its copy says access ends at the next token refresh). PASS: a "Member removed" toast, the roster no longer lists them. The write is `postMembershipRemoval`: the held membership, `accepted` → `removed`. Sign in as that member. PASS: lands on `invitations/index.html` — the gate fires for a made orphan exactly as for the seeded one. Then sign in as an untouched seeded member (e.g. the demo admin) and load a gated page. PASS: lands on the `?return=` target / dashboard as before — the org gate does not fire for an identity that reaches an org (B16/B18 unaffected). Also confirm the demo admin's own panel shows no Remove — it is Stark's only accepted admin. After PASS, sign back in as Riley for B29.
   Pin: tests/api-organization-member-seat.test.ts
        'the last admin seat refuses removal' (decides
        the guard) and 'an admin seat beside another
@@ -2036,9 +2036,9 @@ Flows tab; open the tab a case reads.
 
 ### Forgot password and set-password (`auth/index.html?mode=forgot`, `auth/set-password.html`)
 
-> Note: the origin's mail lands in the outbox directory the origin prints as `Outbox:` — one `<id>.txt` file per message, holding `From`, `To`, `Subject`, a blank line, and the text, whose link names `FA_PUBLIC_ORIGIN`. Start B30 signed out, in one browser; B33 ends signed in as `demo@example.com`, B34 runs on in that browser, and B36 and B37 sign in and out as they say. The edge refuses a client address's sixth request within a minute to `authentication/authorize`, `authentication/password-tickets/`, and the token door's code exchange (a refresh and an exchange are not counted), and every browser on one machine is one client address: a case that says to wait a minute waits for that.
+> Note: the origin's mail lands in the outbox directory the origin prints as `Outbox:` — one `<id>.txt` file per message, holding `From`, `To`, `Subject`, a blank line, and the text, whose link names `FA_PUBLIC_ORIGIN`. Start B30 signed out, in one browser; B33 ends signed in as `seed-data+tony.stark@fusionangle.com`, B34 runs on in that browser, and B36 and B37 sign in and out as they say. The edge refuses a client address's sixth request within a minute to `authentication/authorize`, `authentication/password-tickets/`, and the token door's code exchange (a refresh and an exchange are not counted), and every browser on one machine is one client address: a case that says to wait a minute waits for that.
 
-- [ ] **B30** Open `auth/index.html`, type `demo@example.com` in Email, and click "Forgot password?". PASS: the page switches to forgot mode with the address still typed — title "Forgot your password?", the subtitle "Enter your email to get a link that sets a new one.", and a submit button reading "Send link". Submit. PASS: the one notice "If an account uses that address, a link to set a password is on its way." appears, and one new file lands in the outbox whose `To` is that address and whose text holds a link of the form `<origin>/auth/set-password.html#token=<43 characters>`.
+- [ ] **B30** Open `auth/index.html`, type `seed-data+tony.stark@fusionangle.com` in Email, and click "Forgot password?". PASS: the page switches to forgot mode with the address still typed — title "Forgot your password?", the subtitle "Enter your email to get a link that sets a new one.", and a submit button reading "Send link". Submit. PASS: the one notice "If an account uses that address, a link to set a password is on its way." appears, and one new file lands in the outbox whose `To` is that address and whose text holds a link of the form `<origin>/auth/set-password.html#token=<43 characters>`.
   Pin: tests/browser/set-password.test.ts 'forgot,
        the link, a new password, the dashboard';
        tests/browser/set-password.test.ts 'an address typed
@@ -2078,13 +2078,13 @@ Flows tab; open the tab a case reads.
   Pin: tests/browser/set-password.test.ts 'the server asks
        for a name; a blank one is no name' (a person with
        no seat, landing on `invitations/index.html`)
-- [ ] **B36** Wait a minute after B34. This case sends at most five counted requests, the most a minute allows: a sign-in and its code exchange where one is needed, then the ask, the set, and its code exchange. In the first browser, where B33 left `demo@example.com` signed in (sign in with the password B33 set if it is not), stay signed in. In a second browser, or a private window, ask for a link for that address, open it, and set another password; from here on that password stands. Back in the first browser, load `dashboard/index.html`. PASS: it lands on `auth/index.html`, signed out, with no error toast, and stays there; `ideas/index.html` lands there too.
+- [ ] **B36** Wait a minute after B34. This case sends at most five counted requests, the most a minute allows: a sign-in and its code exchange where one is needed, then the ask, the set, and its code exchange. In the first browser, where B33 left `seed-data+tony.stark@fusionangle.com` signed in (sign in with the password B33 set if it is not), stay signed in. In a second browser, or a private window, ask for a link for that address, open it, and set another password; from here on that password stands. Back in the first browser, load `dashboard/index.html`. PASS: it lands on `auth/index.html`, signed out, with no error toast, and stays there; `ideas/index.html` lands there too.
   Pin: tests/browser/set-password.test.ts 'a reset in one
        browser signs the other out at its next page'; 'an
        exchange refused at boot lands signed out on sign-in'
        (Layer 2 alone: the session ends between boot's
        refresh and its exchange)
-- [ ] **B37** Wait a minute after B36. This case also sends five counted requests before its PASS, and two more after a wait. In the first browser, signed out by B36, sign in as `demo@example.com` with the password B36 set. Still signed in, ask for a link for David Kim's address, `david.kim@company.com` (a seeded Wayne-only member no later case signs in as, so his seeded password may stop working), open it in that same browser, and set a password. PASS: it lands on `dashboard/index.html` signed in as David Kim, whom the sidebar names, not as demo. Then wait a minute and sign in as the demo admin, `demo@example.com`, with the password B36 set, before section C.
+- [ ] **B37** Wait a minute after B36. This case also sends five counted requests before its PASS, and two more after a wait. In the first browser, signed out by B36, sign in as `seed-data+tony.stark@fusionangle.com` with the password B36 set. Still signed in, ask for a link for David Kim's address, `seed-data+david.kim@fusionangle.com` (a seeded Wayne-only member no later case signs in as, so his seeded password may stop working), open it in that same browser, and set a password. PASS: it lands on `dashboard/index.html` signed in as David Kim, whom the sidebar names, not as demo. Then wait a minute and sign in as the demo admin, `seed-data+tony.stark@fusionangle.com`, with the password B36 set, before section C.
   Pin: tests/browser/set-password.test.ts 'a link opened
        while signed in as another replaces that session'
 
@@ -2219,7 +2219,7 @@ Flows tab; open the tab a case reads.
   .objective-aggregates-card`, `width: 100%`,
   `height: 100%`); the two stack full width only under
   768px; card title "Objectives". Sign in as
-  the demo admin (`demo@example.com`, Tony Stark) with
+  the demo admin (`seed-data+tony.stark@fusionangle.com`, Tony Stark) with
   Stark Industries active — surfaces carry seeded scores,
   not zeros. PASS: all 4 render with baseline and current
   values; each card shows its arc,
@@ -3416,7 +3416,7 @@ version, whoever saves it — tests/adapters-ideas.test.ts
 
 ## F. Tools
 
-Sign in as `demo@example.com` (Tony Stark); Stark
+Sign in as `seed-data+tony.stark@fusionangle.com` (Tony Stark); Stark
 Industries is the active organization throughout. F's
 working flow is the seeded "Layout Test: Proposal Review
 Cycle" — a long branching graph with back-edges, no
@@ -6568,7 +6568,7 @@ FSM, unlike `flows/detail`).
   empty report (`#invite-member-report`). Enter the
   email of an EXISTING identity who is NOT yet a member
   of the inviting organization and signs in with a
-  password: `david.martinez@company.com` (Wayne-only).
+  password: `seed-data+david.martinez@fusionangle.com` (Wayne-only).
   This grant is invitation A. Click "Send invitation".
   PASS: the report reads "The invitation is sent.", no
   toast fires, the dialog stays open, and the Email
@@ -6603,7 +6603,7 @@ FSM, unlike `flows/detail`).
   already-member** Open the Invite dialog. Submit with
   the Email blank → an "Email is required" toast and no
   POST. Submit the email of someone ALREADY a member of
-  Stark (e.g. `sarah.chen@company.com`) → an inline
+  Stark (e.g. `seed-data+sarah.chen@fusionangle.com`) → an inline
   email-field error "Already a member of this
   organization." (the 409 whose error is
   `ALREADY_MEMBER_REFUSAL` maps to an 'already-member'
@@ -6754,7 +6754,7 @@ FSM, unlike `flows/detail`).
   Grant invitation B first (V4 consumed A). On
   `members/index.html` as Tony Stark, Invite member with
   a fresh EXISTING identity who is not a member of
-  Stark: `alex.kim@company.com` (Wayne-only). PASS:
+  Stark: `seed-data+alex.kim@fusionangle.com` (Wayne-only). PASS:
   the report reads "The invitation is sent.". Sign in
   as Alex Kim. On
   `invitations/` click Decline. PASS: an "Invitation
@@ -6782,7 +6782,7 @@ FSM, unlike `flows/detail`).
   Revoke (admin)** Grant invitation C (V4 consumed A; V5
   declined B). On
   `members/index.html` as Tony Stark, Invite member:
-  `mike.thompson@company.com` (Wayne-only). PASS:
+  `seed-data+mike.thompson@fusionangle.com` (Wayne-only). PASS:
   the report reads "The invitation is sent.". Then on
   `organization/index.html` confirm a "Sent
   invitations" section (`#sent-invitations-box`, h3
@@ -6802,7 +6802,7 @@ FSM, unlike `flows/detail`).
   address, the date, and the badge alone. Expired
   pending invitations do not show.
   TWO rows are pending here: invitation C and the SEEDED
-  pending invitation to `riley.okafor@example.net`
+  pending invitation to `seed-data+riley.okafor@fusionangle.com`
   (present from boot — B25–B29's fixture; do NOT revoke
   it).
   PASS: the section is VISIBLE only when
@@ -6863,7 +6863,7 @@ FSM, unlike `flows/detail`).
 - [ ] **V7 — Authz: non-admin grant/revoke rejected;
   invitee may still read & accept** Sign in as a
   non-admin Stark member (e.g. Sarah Chen,
-  `sarah.chen@company.com`, stdout password). Open the
+  `seed-data+sarah.chen@fusionangle.com`, stdout password). Open the
   Invite dialog (`#invite-member-btn`) and submit a
   grant. Read the 403 from the **network log** on this
   load — never `js()` `fetch` (the bearer is
@@ -6933,9 +6933,9 @@ FSM, unlike `flows/detail`).
   reads it "Not delivered" and V13 resends it. Wait a
   minute after the last sign-in; this case sends four
   counted requests, two sign-ins. Sign in as the admin
-  (`demo@example.com`, the password B36 set) and, on
+  (`seed-data+tony.stark@fusionangle.com`, the password B36 set) and, on
   `members/index.html`, invite
-  `james@acmecorp.com` (James Miller, Wayne-only, whom
+  `seed-data+james.miller@fusionangle.com` (James Miller, Wayne-only, whom
   no other case invites or signs in as). Open the
   Organization page's Sent invitations in that tab; as
   James Miller (stdout password), in a second cookie
@@ -6996,7 +6996,7 @@ FSM, unlike `flows/detail`).
   Stark, with Pending pressed, each pending row's
   delivery line (`[data-delivery]`) sits under its
   "Invited … · expires in N days" sub-line. PASS: the
-  SEEDED invitation to `riley.okafor@example.net` reads
+  SEEDED invitation to `seed-data+riley.okafor@fusionangle.com` reads
   "Not delivered" (the seed lands no delivery event, so
   none was ever sent), and an invitation sent on this
   walk reads "Sent · {local date and time}". The
@@ -7097,7 +7097,7 @@ FSM, unlike `flows/detail`).
 ### Member panel — Human (`members/index.html?id=<hw_*>`)
 
 - [ ] **G19** Be signed in as Tony Stark
-  (`demo@example.com`); sign in again if the session is
+  (`seed-data+tony.stark@fusionangle.com`); sign in again if the session is
   another's. V13 ends in his session, but V7 and V9 ran
   a non-admin one, and `MEMBER_VERBS` grants a member no
   route this
@@ -7346,7 +7346,7 @@ FSM, unlike `flows/detail`).
 - [ ] **G46** On Jessica Park's identity detail (any
   Stark-visible person row other than the signed-in admin
   works, but never Sarah Chen — R21 and SV6/SV7/SV10
-  sign in as `sarah.chen@company.com` later in the walk,
+  sign in as `seed-data+sarah.chen@fusionangle.com` later in the walk,
   and login resolves that email to her identity by
   scanning the live `identity_pii` rows
   (`identityByEmail`, `api/authentication.ts`); removing
@@ -7591,7 +7591,7 @@ FSM, unlike `flows/detail`).
   is stored under `fusion-angle:active-organization-id`
   and boot re-exchanges a scoped token from it). A
   Wayne-only member, such as
-  `mike.thompson@company.com`, sees NO `<select>`: the
+  `seed-data+mike.thompson@fusionangle.com`, sees NO `<select>`: the
   strip's first `header-stat-label` reads "Wayne
   Enterprises" as plain text, beside the
   pending-invitations bell (V3). No greeting renders.
@@ -9020,7 +9020,7 @@ that reads a section opens its tab.
   `['member','admin']` ACL): as the demo admin, click New
   instance on Customer Profile — every field renders
   `data-access="writable"`; sign in as Sarah Chen
-  (`sarah.chen@company.com`, a Stark member) and open New
+  (`seed-data+sarah.chen@fusionangle.com`, a Stark member) and open New
   instance — every field still renders
   `data-access="writable"`. Restricted half (Project
   Brief, Wayne — the seed sets Priority to
@@ -9030,7 +9030,7 @@ that reads a section opens its tab.
   on Project Brief — every field, Priority and Approved
   included, renders `data-access="writable"` (admin
   bypass); sign in as Mike Thompson
-  (`mike.thompson@company.com`, a Wayne-only member) and
+  (`seed-data+mike.thompson@fusionangle.com`, a Wayne-only member) and
   open New instance on Project Brief — Approved renders
   `data-access="readonly"`, Priority is ABSENT from the
   form, and Project Name / Description stay writable.
@@ -9267,7 +9267,7 @@ stays stale once shown, until it navigates, is
        already passed
 - [ ] **SV2** Open `http://localhost:8080/auth/index.html`
   (or follow the unsigned root hop to landing,
-  then Sign In). Sign in as `demo@example.com`
+  then Sign In). Sign in as `seed-data+tony.stark@fusionangle.com`
   with the password B36 set. PASS: the dashboard
   loads from this Deno origin — pages and API are
   one process.
@@ -9328,8 +9328,8 @@ DEFERRED on SV6.
   Postgres). Mint context B with
   `Target.createBrowserContext` (do not
   `new_tab()`). In context A, sign in as
-  `demo@example.com`. In context B, sign in as
-  `sarah.chen@company.com` (stdout password; Sarah
+  `seed-data+tony.stark@fusionangle.com`. In context B, sign in as
+  `seed-data+sarah.chen@fusionangle.com` (stdout password; Sarah
   is Stark, same organization as the admin). PASS:
   both dashboards load; the sidebar member chips
   name different people; one Postgres, two
@@ -9439,7 +9439,7 @@ not FAIL.
 - [ ] **SV10** Context B (Sarah Chen, from SV6/SV7)
   is still signed in and already sitting on
   `ideas/` — do not reload it. Context A was signed
-  out in SV9; re-sign it as `demo@example.com`
+  out in SV9; re-sign it as `seed-data+tony.stark@fusionangle.com`
   first (or open two fresh contexts if neither
   survived). In context A, create a distinctly
   titled idea, then activate context B's tab and
diff --git a/TODO.md b/TODO.md
index d25201e32..4ef67aec1 100644
--- a/TODO.md
+++ b/TODO.md
@@ -594,15 +594,14 @@ Each entry carries its oracle.
   the head's `state`, or a PUT whose `flow_graph` drops the
   head's `state`, is refused at the gate.
   Rank: 1L · I · C2
-- The next deploy wipes and reseeds. A seat stored
-  before this branch, by an organization admin's
-  direct seat or revoked → accepted, keeps its head.
-  Its body does not tell it apart, and nothing in the
-  product reads its history. The deploy that ships
-  this branch saves a new FA_JWT_HMAC_SIGNING_KEY in
-  the web service, then runs ./bin/deploy --render
-  TOKEN --commit SHA --postgres mock-data|bootstrap
-  (operator's approval, 2026-12-13).
+- The deploy that ships the seeded addresses wipes and
+  reseeds. Stored seeds keep the old addresses, so the
+  documented sign-ins would answer 401, and mail to a
+  seeded person would go to a domain the product does
+  not own. The operator saves a new
+  FA_JWT_HMAC_SIGNING_KEY in the web service, then runs
+  ./bin/deploy --render TOKEN --commit SHA --postgres
+  mock-data|bootstrap.
   Oracle: the operator confirms that the deploy of a
   master SHA at or past this branch's merge ran with
   --postgres; the master session then removes this
@@ -3551,8 +3550,9 @@ measurement, and internal work.
     the registry alone (`tests/page-registry.test.ts`), and
     `tests/server-zip-metafile.test.ts` regex-checks the
     build scripts and walks one `deno info` graph
-  - The mock-data reveal's 12 printed lines carry
-    `demo@example.com` and `sarah.chen@company.com` by
+  - The mock-data reveal's 12 printed lines carry the
+    addresses of Tony Stark and Sarah Chen
+    (`seedAddress`, `api/mock-data/seed-address.ts`) by
     name, not merely a count of 12 (A3) — Layer 1,
     `tests/pg-seed.test.ts` `'mock-data seed prints every
     human sign-in'`; every `demo@example.com` assertion
```
