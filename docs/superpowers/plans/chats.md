# Chats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended)
> or superpowers:executing-plans to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** A chat of Markdown messages at every idea, project, flow,
objective, work order, and record instance, at the API. The Workbox
shows the open work order's chat, live, under the box. A message is a
child document under its parent. Its writer or an organization admin
edits or deletes it, and a deleted message never comes back.

**Architecture:** A message is a stateless document at
`…/:id/chat/:message-id`. The gate forms its pair as for every wired
PUT. A send also carries the never-written latch, which this unit lets
reach the gate's pair. One route builder in `api/document-family.ts`
takes a chat parent and returns four routes: the chat, a message, and a
message's versions and version. It serves the five wired families
through their `DocumentFamilyWiring`, and the record instance through a
parent written beside the instance routes. Each handler checks, in this
order:

1. its parent (404 or 410);
2. a tombstone at the message (410);
3. whose the message is (403).

It then leaves the latch to the statement. The client adds the work
order's three verbs and one channel. The Workbox panel splits into the
box's child and a chat section. The section reads on its own
subscription through a `RingReader`, and renders Markdown through one
adapter over micromark.

**Tech Stack:**
- Deno 2.9.8, TypeScript under `deno.json`
- the message-pair ledger, the memory and Postgres backends
- micromark 4.0.3 with three GFM extensions, the browser's first `npm:`
  code
- `@std/assert`; the CDP browser fixtures in `tests/browser/fixtures.ts`

**Spec:** `docs/superpowers/specs/chats-design.md` (approved
2026-12-18). Its decisions 1–7 and calls a–x are settled. This plan
makes every "Left to the builder" choice, once, in the task that owns
it.

## Global Constraints

- Work only in `.worktrees/chats`, branch `chats`. Never create another
  worktree. Never touch master.
- Under the sandbox, before any `deno` or `./bin/test`:

  ```bash
  export DENO_DIR="$TMPDIR/deno-dir"
  export FA_SHA_RESULT_CACHE_ROOT="$TMPDIR/fusion-angle-sha-result-cache"
  ```

- `git commit` runs outside the sandbox. A here-document writes
  `sh-thd-*` into the tree root, so run one script at a time.
- **The edit loop** for one memory test file is AGENTS.md's command.
  Below, "run `NAME`" means:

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

- **The browser loop** for one browser file is `bin/test-browser`'s
  `browser_suite`, narrowed to one file. "Run browser `NAME`" means:

  ```bash
  export FA_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  SITE="$(mktemp -d "$TMPDIR/chat-site.XXXXXX")"
  bash -c 'source bin/build-lib && bundle_client "$1"' _ "$SITE/site" >/dev/null
  FA_STATIC_ROOT="$SITE/site" TZ=UTC deno test --frozen --no-check \
      --sanitize-resources \
      --allow-env --allow-read --allow-write --allow-net --allow-run \
      --preload ./tests/hmac-test-key.ts \
      --preload ./tests/local-storage-stub.ts \
      --preload ./tests/worker-name-prefix.ts \
      tests/browser/NAME.test.ts
  rm -rf "$SITE"
  ```

  A file run alone lands its own seed.
- Test first. Each task's pin is written, run alone, and seen red for
  the reason it names before the change. Then it is seen green.
- Commit before any `./bin/test`. After each commit, run `./bin/test
  validate --syntax`.
- One concern per commit. The subject is about 50 characters,
  imperative, with no body; the session adds its own trailers. Never
  rename and change content in one commit.
- A test changes its subject, never its assertion. Where a count pins a
  surface this unit grows, the count is the subject; the task names each
  one.
- A task that changes an API route regenerates the documentation with
  `./bin/generate-api-documentation` and commits
  `web-app/api-documentation/`.
- 78-character lines in code and scripts, and 4-space indent. No inline
  styles: classes and design tokens only (DESIGN-SYSTEM.md).
- Prose says "organization admin", never bare "admin". The role string
  `'admin'` stays.
- Codebase patterns, in every task: `RequestContext` comes first; a
  client verb answers an `HttpMessage`, or an array of them; a presenter
  returns `SafeHtml`; storage is snake_case and the domain camelCase;
  validators run at the gate; no untyped `any`; a transaction body
  awaits only row ops, and this unit opens no transaction of its own.
- Commandments to watch: I, the parent probe and the never-written
  latch; II, the 403, the text rule, and the adapter's safe defaults;
  III, one builder in the versions' voice; VI, edits are versions and a
  delete is a tombstone; VII, a resend is a 412 that stores nothing;
  VIII, no seed, toolbar, or preview; IX, the builder over six kinds and
  the third relative time lifted.
- Do not plan, and do not build: an `edited_at` or any null field; a
  cache; polling; a seeded chat; a composer toolbar or preview; a
  versions verb on the client; client verbs for the other five kinds; a
  check the gate already made, repeated inside; a second importer of
  micromark.

## Review Focus

Each line names the test its task adds.

1. **A deleted message never comes back, whoever asks.** A tombstone is
   410 before the 403 and before any latch. Task 5 adds
   `tests/api-chat.test.ts` "over a tombstone, each write is 410 Gone
   for writer, member, and organization admin".
2. **403 sits between the tombstone's 410 and every 412.** A member who
   is not the head's requester is 403 even with a stale `If-Match`. Task
   5 adds `tests/api-chat.test.ts` "a stale If-Match from another member
   is 403, not 412".
3. **No string from micromark escapes the adapter unchecked.** Character
   references show as typed, unsafe targets are emptied, and nothing
   else imports the library. Task 8 adds `tests/markdown.test.ts` "a
   character reference shows as typed" and
   `tests/markdown-import-graph.test.ts`.
4. **The box's paint never takes the composer.** Focus, clicks, and
   values are asked of the box's child, and the chat survives the box's
   repaints. Task 13 adds `tests/browser/workbox-chat.test.ts` "a ring
   keeps the typed values and the draft, focus and selection included".
5. **A draft is typed input through every page move but the person's own
   two.** Task 14 adds `tests/browser/workbox-chat.test.ts` "a refresh,
   a release, and a send-on keep the box and the draft".

## Decisions this plan makes

From the spec's "Left to the builder", each made once:

| Choice | Made | Task |
|---|---|---|
| Text rule | `chatTextOf`, `CHAT_TEXT_MAX_LENGTH`, `CHAT_TEXT_REFUSED` in `shared/text-rules.ts` | 1 |
| Body validator | `validateChatMessageEntity` in `api/validators.ts` | 2 |
| The 404/410 table | `CHAT_MESSAGES_TABLE = 'chat_messages'` | 5 |
| Never-written set | `NEVER_WRITTEN_ROUTE_PATTERNS`, `api/message-pair.ts` | 5 |
| Route builder | `chatRoutes(parent)` with `documentChatParent(wiring)`, `api/document-family.ts` | 5 |
| Record instances | a second entry: the instance's `ChatParent`, built in `api/routes.ts` beside its siblings | 5 |
| Chat GET sample | a 200 holding one message: `planRead` sends one before a chat's list, since an empty 204 shows a reader nothing | 6 |
| Adapter | `markdownHtmlOf(text): SafeHtml`, `web-app/app/markdown.ts` | 8 |
| Relative time | lifted as `relativeTime(iso: string): string`, `web-app/app/relative-time.ts`, today's signature, no `now` parameter | 9 |
| Presenter | `web-app/app/presenters/workbox-chat.ts` | 11 |
| Panel split | `WorkOrderBox` takes the panel and its child as two arguments | 12 |
| Section | `#work-order-chat`, class `workbox-chat`; retry `data-chat-retry` | 13 |
| Markdown selectors | `.chat-message-text` and its descendants | 15 |

The text rule splits on tab and line feed and judges each piece against
`REFUSED`. That is why it splits rather than deleting the tab: a tab
between two halves of a surrogate pair must not join them into a pass,
as the Bio rule's comment warns (`shared/text-rules.ts:65-68`).

---

### Task 1: The chat text rule

**Files:**
- Modify: `shared/text-rules.ts` (header `:1-4`; new rule after `bioOf`,
  `:69-76`)
- Test: `tests/text-rules.test.ts`

**Interfaces:**
- Consumes: `REFUSED` and `VISIBLE` (module-private, `:34-35`,
  `:41-42`).
- Produces:
  - `export const CHAT_TEXT_MAX_LENGTH = 3000`
  - `export const CHAT_TEXT_REFUSED: string`, which reads "a chat
    message is 1 to 3,000 characters that show something, with no
    formatting characters but a tab and a line feed"
  - `export function chatTextOf(text: string): string | undefined`. It
    returns `text` unchanged (not trimmed) when the rule passes, and
    `undefined` otherwise.

- [ ] **Step 1: Write the failing tests.** Add to
  `tests/text-rules.test.ts`:
  - "a chat text comes back as sent". Each of these is returned `===`
    its input:
    - `'  four\n'`
    - `'\tcode'`
    - `'a\nb'`
    - a family emoji (ZWJ sequence)
    - `'日本語'`
    - `'<b>x</b>'`
    - `'x'.repeat(3000)`
  - "a chat text is refused". Each of these is `undefined`:
    - `''`, `'   '`, `'\n\t'`
    - `'\u200d'`, `'\u3164'`
    - `'x'.repeat(3001)`
    - `'a\r\nb'`
    - `'a\u200bb'`, `'a\u00adb'`, `'a\ufeffb'`, `'a\u200eb'`,
      `'a\u0600b'`
    - the Scotland subdivision flag
    - `'a\u2028b'`
    - `'a\ud83d\t\ude00'`: a tab must not join the halves of a lone
      surrogate. The `a` makes the text visible, so only a split refuses
      it; a rule that deleted the tab would pass `'a😀'`.
  - "the chat cap counts code points": `'😀'.repeat(3000)` passes, and
    `'😀'.repeat(3001)` is refused.
- [ ] **Step 2: Run `text-rules`.** Expect a red import of `chatTextOf`.
- [ ] **Step 3: Write the rule.** In order:
  1. `[...text].length <= CHAT_TEXT_MAX_LENGTH`
  2. `VISIBLE.test(text)`
  3. `!text.split(/[\t\n]/).some((piece) => REFUSED.test(piece))`

  Amend the header so it says every door but a chat message's stores the
  trimmed text, and a chat message is stored as sent.
- [ ] **Step 4: Run `text-rules`.** Expect green.
- [ ] **Step 5: Commit.**

  ```bash
  git add shared/text-rules.ts tests/text-rules.test.ts
  git commit  # Add the chat text rule
  ```

---

### Task 2: The chat message body

**Files:**
- Modify: `shared/types.ts`: `ChatMessageEntity` after
  `IdeaSubmissionEntity` (`:1477`).
- Modify: `api/validators.ts`: after `validateIdeaSubmissionEntity`
  (`:1950`).
- Test: `tests/validators.test.ts`

**Interfaces:**
- Consumes: `chatTextOf` and `CHAT_TEXT_REFUSED` from Task 1,
  `assertOnlyKeys` (`:431`), `validateTimestampField` (`:344`), and
  `pickString`.
- Produces:
  - `export interface ChatMessageEntity { id: Id; text: string; sent_at:
    string; at: string }`
  - `export function validateChatMessageEntity(body: Record<string,
    unknown>): Omit<ChatMessageEntity, 'id'>`. It throws
    `ValidationError(CHAT_TEXT_REFUSED)` for a text the rule refuses.

- [ ] **Step 1: Write the failing tests.** Add to
  `tests/validators.test.ts`, under "validateChatMessageEntity":
  - Missing `text`, missing `sent_at`, or an extra `author_id` throws
    `ValidationError`.
  - A `text` of `''`, `'\u200d'`, or 3,001 code points throws with
    `CHAT_TEXT_REFUSED`.
  - A `text` that is not a string throws.
  - A `sent_at` or `at` of `'2026-12-18T10:00:00Z'` (no fraction) throws
    `invalid timestamp`.
  - `{ text: '  hi\n', sent_at: T, at: U }` with two different six-digit
    zulu times returns those three values unchanged. The times are not
    compared.
- [ ] **Step 2: Run `validators`.** Expect red: the name is not
  exported.
- [ ] **Step 3: Write it.**
  - `CHAT_MESSAGE_BODY_KEYS = ['text', 'sent_at', 'at']`
  - `assertOnlyKeys(body, keys, 'ChatMessageEntity')`
  - `pickString(body, 'text')`, then `chatTextOf(...) ?? throw`
  - `validateTimestampField` for each time field, labelled
    `'ChatMessageEntity'`

  Mirror `validateIdeaSubmissionEntity`.
- [ ] **Step 4: Run `validators`.** Expect green.
- [ ] **Step 5: Commit.**

  ```bash
  git add shared/types.ts api/validators.ts tests/validators.test.ts
  git commit  # Validate a chat message body
  ```

---

### Task 3: The never-written input

**Files:**
- Modify: `api/message-pair.ts`: `WriteMessagePairInput` (`:170-213`),
  and the spread in `formWriteMessagePair` (`:465-470`).
- Test: `tests/message-pair.test.ts`

**Interfaces:**
- Produces: `WriteMessagePairInput.neverWritten?: true`, carried onto
  `MessagePair.neverWritten` (`:128-130`) as `genesis` is.

- [ ] **Step 1: Write the failing tests.** In
  `tests/message-pair.test.ts`, beside the `formWriteMessagePair` tests
  over `INPUT`:
  - "formWriteMessagePair carries neverWritten": `{ ...INPUT, genesis:
    'client', neverWritten: true }` forms a pair whose `neverWritten ===
    true`.
  - "a pair formed without it has none": `'neverWritten' in pair` is
    false.
- [ ] **Step 2: Run `message-pair`.** Expect red: a type error under
  `--no-check` does not stop the run, so the first assertion fails.
- [ ] **Step 3: Add the field.** Add it, with a comment: "the
  never-written latch; set by the gate for the routes
  `NEVER_WRITTEN_ROUTE_PATTERNS` names". Spread it beside `genesis`.
- [ ] **Step 4: Run `message-pair`.** Expect green. Then run
  `ledger-statement` (the never-written answers, unchanged) to see
  nothing moved.
- [ ] **Step 5: Commit.**

  ```bash
  git add api/message-pair.ts tests/message-pair.test.ts
  git commit  # Carry the never-written latch into a pair
  ```

---

### Task 4: A member's delete in each chat

**Files:**
- Modify: `api/authorization.ts`, `MEMBER_VERBS` (`:104-174`)
- Test: `tests/authorization.test.ts`

**Interfaces:**
- Produces: four rows, spec "Permissions":
  - `'/organizations/:id/ideas/:id/chat': ['DELETE']`
  - `'/organizations/:id/projects/:id/chat': ['DELETE']`
  - `'/organizations/:id/flows/:id/chat': ['DELETE']`
  - `'/organizations/:id/objectives/:id/chat': ['DELETE']`

- [ ] **Step 1: Write the failing test.** Add the table-driven test "a
  member deletes in a chat, never the parent", over ideas, projects,
  flows, and objectives. For each:
  - `isPermitted('DELETE', '/organizations/O/<kind>/I', ['member'])` is
    false.
  - `isPermitted('DELETE', '/organizations/O/<kind>/I/chat/M',
    ['member'])` is true.
  - `isPermitted('DELETE', '/organizations/O/<kind>/I/chatter',
    ['member'])` is false. This is the segment boundary.

  For work orders and instances, assert the chat DELETE is already
  admitted. Those are green before; keep them so the table is whole.
- [ ] **Step 2: Run `authorization`.** Expect red on the four chat
  DELETEs.
- [ ] **Step 3: Add the four rows**, each after its family's row.
- [ ] **Step 4: Run `authorization`.** Expect green.
- [ ] **Step 5: Commit.**

  ```bash
  git add api/authorization.ts tests/authorization.test.ts
  git commit  # Admit a member's delete in each chat
  ```

---

### Task 5: The chat routes under six kinds

The largest task. Its pin is one table-driven file. It lands the
patterns, the builder, the six registrations, the pair wiring, the
response specs, and the gate's never-written set together: none answers
alone.

**Files:**
- Modify: `api/family-registry.ts`: the patterns, after the instance
  patterns (`:136-143`).
- Modify: `api/document-family.ts`: `ChatParent`, `documentChatParent`,
  and `chatRoutes`, after `documentVersionSelectRoute` (`:426`).
- Modify: `api/message-pair.ts`:
  - `NEVER_WRITTEN_ROUTE_PATTERNS`, beside
    `MESSAGE_PAIR_WIRED_ROUTE_PATTERNS`
  - the six message patterns spread into that list (`:1889-1941`)
- Modify: `api/api.ts`: the pair's `neverWritten` (`:1107-1112`).
- Modify: `api/routes.ts`:
  - `WRITE_RESPONSE_SPECS` (`:3056`): six entries, shaped as
    `PROFILE_ROUTE_PATTERN` (`:3303-3314`)
  - the instance `ChatParent`, beside the instance routes (`:5178-5363`)
  - the registrations: `...chatRoutes(...)` after each family's
    `documentVersionsSelectRoute` registration (`:4672`, `:4789`,
    `:5608`, `:5615`, `:5694`) and after the instance version route
- Create: `tests/api-chat.test.ts`
- Modify (tests):
  - `tests/api-organization-isolation.test.ts`
  - `tests/api-notifications.test.ts`
  - `tests/write-budget.test.ts`
  - `tests/api-documentation-tier.test.ts`: the member count, `:45`
  - `tests/write-response-spec-shape.test.ts`: six `DUMMY_BODIES`
    entries (`:43`)

**Interfaces:**
- Consumes:
  - Tasks 2–4
  - `entitySegments` and `entityIdParam` (`document-family.ts:267-283`)
  - `throwDocumentMiss` (`:205-220`)
  - `canonicalPath`
  - `getHeadPair` (`api/db.ts:147`)
  - `isDeletedHead`, `wholeHeadSelection`, `selectHeadsAtPath`,
    `selectVersionsAt`, `selectVersionAt` (`api/head-reads.ts`)
  - `EntityNotFoundError`, `RetiredEntityError` (`api/db.ts:29-42`)
  - `requirePair`, `runWrite`, `attemptFor` (`api/message-pair.ts`)
  - `ApiError`, `HTTP_FORBIDDEN`
  - `requireRecordTypeExists`, `instancesUriPrefix`, `missedReadError`
- Produces, in `api/family-registry.ts`:
  - `CHAT_PARENT_PATTERNS: readonly string[]`. It holds:
    - `organizations/:id/ideas/:id`
    - `…/projects/:id`
    - `…/flows/:id`
    - `…/objectives/:id`
    - `…/work-orders/:id`
    - `INSTANCE_DETAIL_PATTERN`
  - `CHAT_COLLECTION_PATTERNS`: each parent + `'/chat/'`.
  - `CHAT_MESSAGE_PATTERNS`: each parent + `'/chat/:message-id'`.
  - `CHAT_MESSAGES_TABLE = 'chat_messages'`.

  The patterns live here, not in routes.ts: `message-pair.ts` already
  imports this module, and `document-family.ts` may not take a value
  import of routes.ts (`:35-49`).
- Produces, in `api/document-family.ts`:
  - `export interface ChatParent`, with three members:
    - `readonly segments: readonly string[]`: the parent's route
      segments.
    - `probe(db: DbAdapter, params: string[], organization: Id):
      Promise<void>`: throws 404 or 410.
    - `chatPathOf(params: string[], organization: Id): string`: the
      stored path, ending `/chat/`.
  - `export function documentChatParent(wiring: DocumentFamilyWiring):
    ChatParent`
  - `export function chatRoutes(parent: ChatParent): Route[]`, in order:
    chat, message, versions, version.
- Produces, in `api/message-pair.ts`: `export const
  NEVER_WRITTEN_ROUTE_PATTERNS: ReadonlySet<string>`, equal to `new
  Set(CHAT_MESSAGE_PATTERNS)`.
- The 403 body is `'forbidden: a message is its writer\'s or an
  organization admin\'s'`, exported as `CHAT_MESSAGE_FORBIDDEN` from
  `document-family.ts`.

- [ ] **Step 1: Write `tests/api-chat.test.ts`.** Model it on
  `tests/api-entity-history-routes.test.ts`: `seededMockDb()` per test,
  `handleRequest` with `organizationToken`, and `ADMIN =
  'XXZruirZyAOoRpNxaDnpSA'`. The file writes its own local
  `membersOf(organization: Id): readonly Id[]`, as the unexported one in
  `tests/api-notifications.test.ts:84-90` does: `buildMembers()` less
  `ADMIN`, filtered by `assignOrganization(index) === organization`.
  `MEMBER` and `BYSTANDER` are `membersOf(STARK_ORGANIZATION)[0]!` and
  `[1]!`.

  `KINDS` is a table of six rows. Each row has:
  - `name`
  - `parentPath(org): Promise<string>`, the URL of a live parent, as
    follows:
    - ideas, projects, flows, objectives: a fresh document PUT as its
      own suite writes one (`ideaDocument` and `projectDocument`,
      `tests/api-organization-query.test.ts:152-184`; `documentFields`,
      `tests/api-objective-document.test.ts:77`; a flow as
      `tests/api-flow-document.test.ts` creates one)
    - work orders: the story's `WO01_ID`
    - instances: `SEED_RECORD_TYPE_ID` with `SEED_INSTANCE_ID`
  - `deleteParent(db, path): Promise<void> | null`. For the four state
    families this lands a state-`deleted` head below the facade, with
    `formWriteMessagePair` and `runWrite`, as
    `tests/api-entity-history-routes.test.ts:1455-1500` does. For
    instances it is the API DELETE. For work orders it is `null`.

  Helpers:
  - `send(token, chat, id, text)`: PUT with `If-None-Match: *` and body
    `{ text, sent_at: T0, at: T0 }`
  - `edit(token, url, etag, text)`: PUT with `If-Match` and body `at:
    T1`
  - `remove(token, url, etag?)`

  For each kind, `Deno.test('<kind>: …')` asserts every pin-1 row of the
  spec's Verification. Assert status, body, and what is stored:
  `pairIdOf`, and a GET after.
  1. Send is 201. The chat GET is 200 `multipart/mixed`, one part with
     `MEMBER`'s `requester-identity-id` (`partsOf`).
  2. The same send again is 412 `Document already exists at`. The chat
     still has one part, with the same pair id.
  3. Its writer's edit is 200. `versions/` lists two parts, oldest
     first, and `versions/<first etag>` serves the first text.
  4. `BYSTANDER`'s PUT (`If-Match`, head etag) and DELETE are 403
     `CHAT_MESSAGE_FORBIDDEN`. The head is unchanged.
  5. `ADMIN` edits `MEMBER`'s message: 200.
     - The chat part's requester is `ADMIN`.
     - `versions/` gives three parts, the last `ADMIN`'s and the others
       `MEMBER`'s.
     - `MEMBER`'s PUT and DELETE are then 403.
  6. `ADMIN` deletes a member's message: 204.
  7. A PUT with neither header is 428.
  8. After the writer's delete (204):
     - The message, `versions/`, and `versions/:etag` are 410.
     - The chat omits it: 204 when it was the only one.
     - A second DELETE is 204, and the head pair id is unchanged.
  9. "over a tombstone, each write is 410 Gone for writer, member, and
     organization admin". For each of `MEMBER`, `BYSTANDER`, and
     `ADMIN`:
     - A send is 410 `Gone: chat_messages/<id>`.
     - An `If-Match` naming the tombstone's own pair id (`pairIdOf` of
       the DELETE's answer) is 410.
     - A DELETE is 204, and a GET is 410.
  10. "a stale If-Match from another member is 403, not 412". The
      message was edited, and `BYSTANDER` sends the first etag: 403.
  11. A parent never written (a fresh id), and a parent id from the
      seed's Wayne organization under my path, give:
      - 404 on the chat GET, the message GET, both version GETs, and a
        send;
      - 404 from the gate's table on a DELETE of a message never
        written.
  12. Where `deleteParent` is not null, with a message sent before the
      parent's delete:
      - The chat GET, a send, and the DELETE of that live message are
        410.
      - A DELETE of a message never written is 404.
      - A DELETE of one already deleted is 204.
  13. Work orders only: a complete work order (the seed has one; find it
      as `tests/api-work-order-history.test.ts` does) takes a send, 201.
  14. A chat with no message is 204.
  15. A malformed `:message-id` (`'short'`) is 400 `message-id must be a
      22-character identifier`.
  16. An `If-Match` of `W/"x"` is 400.
  17. Both headers together are 412.
  18. A body with `text: ''` is 400 with `CHAT_TEXT_REFUSED`, before the
      probe: under a parent never written it is still 400.
  19. A text of leading and trailing blanks is stored as sent. The GET
      body's `text` is `===` what was sent.
  20. "the chat routes are the registry's": `routes.map(routePatternOf)`
      holds every `CHAT_COLLECTION_PATTERNS` and `CHAT_MESSAGE_PATTERNS`
      entry. Each message pattern's PUT is in
      `NEVER_WRITTEN_ROUTE_PATTERNS`.
- [ ] **Step 2: Add the ring, the 429, and the foreign path pins.**
  - In `tests/api-notifications.test.ts`: "a chat send rings its
    organization". Follow the `putIdea` ring test, with `frameAtBeat`
    and `RING_FRAME`: a send under a work order rings a stream of the
    same organization, and none in the Wayne organization's.
  - In `tests/write-budget.test.ts`, with `onClock`, `withNoonClock`,
    `spendWith`, and `assertRefused`: "a spent day refuses a chat send
    429 with Retry-After".
  - In `tests/api-organization-isolation.test.ts`: "a chat on another
    organization's path is 403", for the chat GET and a send.
- [ ] **Step 3: Run each pin file.**
  - `api-chat` is red: 404 on every route, unmatched.
  - The notification, budget, and isolation pins are red likewise.
  - `pair-write-coverage` is still green: no route yet.
- [ ] **Step 4: Add the patterns and the never-written set.**
  - Write the family-registry constants.
  - Spread `CHAT_MESSAGE_PATTERNS` into
    `MESSAGE_PAIR_WIRED_ROUTE_PATTERNS`.
  - Define `NEVER_WRITTEN_ROUTE_PATTERNS`.
  - In `api/api.ts`, beside `genesis: 'client'`, spread `{ neverWritten:
    true as const }` when `If-None-Match` is present and
    `NEVER_WRITTEN_ROUTE_PATTERNS.has(routePattern)`.
- [ ] **Step 5: Write the builder.** In `api/document-family.ts`:
  - **`documentChatParent(wiring)`:**
    - `segments: entitySegments(wiring)`.
    - `chatPathOf`: `canonicalPath(org, '/' + wiring.family + '/' + id +
      '/chat/')`, where `id = entityIdParam(wiring, params)`.
    - `probe`, in order:
      1. Read `getHeadPair(canonicalPath(org, '/' + family + '/'), id)`.
      2. A null head is `throw await throwDocumentMiss(...)`.
      3. `isDeletedHead(head, wiring.lifecycle)` throws `new
         RetiredEntityError(wiring.notFoundTable, id)`.
  - **`chatRoutes(parent)`.**
    - Count the parent's params: `n` = `parent.segments.filter((s) =>
      s.startsWith(':')).length`. The message id is `param(params, n)`.
    - The routes and their segments:
      - Chat: `[...parent.segments, 'chat', '']`. `select` probes, then
        `selectHeadsAtPath(db, chatPathOf, 'stateless')`.
      - Message: `[..., 'chat', ':message-id']`.
        - `select` probes, then reads `getHeadPair`. A null head throws
          `EntityNotFoundError(CHAT_MESSAGES_TABLE, id)`. Otherwise it
          returns `wholeHeadSelection(head, 'stateless',
          CHAT_MESSAGES_TABLE, id)`, and the gate's `servedSelection`
          410s a DELETE head.
        - `put` and `delete` share one guard, `guardChatWrite(db,
          params, organization, roles, pair)`:
          1. `parent.probe`.
          2. `head = getHeadPair(pair.path, pair.name)`.
          3. `head?.method === 'DELETE'` is a PUT's
             `RetiredEntityError(CHAT_MESSAGES_TABLE, id)`. A DELETE
             never meets one, since the gate's table answered it.
          4. A head whose `requester_identity_id` is not
             `pair.requesterIdentityId`, with
             `!roles.includes('admin')`, is
             `ApiError(CHAT_MESSAGE_FORBIDDEN, HTTP_FORBIDDEN)`.

          Then `runWrite(db, attemptFor([pair]), [pair])`. No
          `staleAnswerAhead`: the latch is the statement's.
      - Versions: `[..., ':message-id', 'versions', '']`, and version
        `[..., 'versions', ':etag']`. Each probes, then calls
        `selectVersionsAt` / `selectVersionAt(db, chatPathOf, id, [tag,]
        'stateless', CHAT_MESSAGES_TABLE, { sees: 'whole' }, miss)`,
        where `miss` throws the `EntityNotFoundError` above.
  - Comment the builder with the probe's reason: no inherited probe, and
    spec "The parent probe".
- [ ] **Step 6: Wire the routes.**
  - In `api/routes.ts`, add a `WRITE_RESPONSE_SPECS` entry per
    `CHAT_MESSAGE_PATTERNS` pattern:
    - `put: { conditional: 'required', successBody }`. `successBody` is
      `(params, body) => ({ id: params[params.length - 1]!,
      ...validateChatMessageEntity(withoutId(body ?? {})) })`, written
      with `param(params, params.length - 1)`.
    - `delete: { conditional: 'optional' }`.

    Build the six entries with
    `Object.fromEntries(CHAT_MESSAGE_PATTERNS.map(...))`, spread into
    the table.
  - Write `instanceChatParent: ChatParent`:
    - `segments` from `INSTANCE_DETAIL_PATTERN.split('/')`
    - `chatPathOf`: `instancesUriPrefix(org, typeId) + instanceId +
      '/chat/'`. Check against `pathAndNameOf` with pin 20's send: the
      GET must see what the PUT stored.
    - `probe`, in order:
      1. `requireRecordTypeExists`.
      2. The instance head at `instancesUriPrefix`.
      3. A null head is `throw await missedReadError(db, instanceId,
         org, 'record_instances')`.
      4. A DELETE head is `RetiredEntityError('record_instances',
         instanceId)`.
  - Register: `...chatRoutes(documentChatParent(WIRING))` after each
    family's versions route, and `...chatRoutes(instanceChatParent)`
    after the instance version route.
- [ ] **Step 7: Bump the tier count.** In
  `tests/api-documentation-tier.test.ts:45`, the `member` count goes
  from 101 to 137: the 36 chat endpoints. Read the true figure from
  `countOf` and change the subject only if `tierOf` answers otherwise.
- [ ] **Step 8: Give the spec-shape test its bodies.**
  `tests/write-response-spec-shape.test.ts:176` calls each `successBody`
  with `DUMMY_BODIES[pattern] ?? { id }`, so each chat entry throws
  `missing required key "text"`. Add one entry per
  `CHAT_MESSAGE_PATTERNS` pattern, `{ text: 'T', sent_at: AT, at: AT }`,
  spread in with `Object.fromEntries`. Run `write-response-spec-shape`
  before the entries (red, six patterns) and after (green).
- [ ] **Step 9: Run the pins.**
  - **Green after this task:**
    - `api-chat`, `api-notifications`, `write-budget`,
      `api-organization-isolation`, `pair-write-coverage`,
      `authorization`, `message-pair`, `ledger-statement`,
      `api-entity-history-routes`, and `write-response-spec-shape`,
      whole;
    - in `api-documentation-tier`, "each tier counts its endpoints", "a
      member reaches its own PII", and "the PII facet is the one tier
      exception".
  - **Red until Task 6:** in `api-documentation-tier`, "each tier agrees
    with who gets past authorization", since `noSampleOf` throws for a
    chat endpoint with no plan, and "each grid link is named by its
    endpoint and its tier", since the routes name 176 links and the
    committed rooms 140. Also each test that plans or generates in
    another `tests/api-documentation-*.test.ts` file,
    `api-documentation-generator` and `-determinism` among them. Task 6
    Step 5 runs them all.
  Run `api-documentation-tier` and expect exactly those two red.
- [ ] **Step 10: Commit.**

  ```bash
  git add api/ tests/api-chat.test.ts tests/api-notifications.test.ts \
      tests/write-budget.test.ts tests/api-organization-isolation.test.ts \
      tests/api-documentation-tier.test.ts \
      tests/write-response-spec-shape.test.ts
  git commit  # Add chat routes under six kinds
  ```

  The documentation's story lands in the next commit: the spec's "the
  documentation's story with the routes it plans". `./bin/test` stays
  red on `api-documentation-*` between the two. Run neither `./bin/test`
  nor `--check` here.

---

### Task 6: The chat routes in the API documentation

**Files:**
- Modify: `web-app/app/api-documentation-answers.ts`
- Modify: `web-app/app/api-documentation-story.ts`
- Generate:
  - `web-app/api-documentation/`: the 36 samples, the rooms, and the
    catalog
- Test:
  - `tests/api-documentation-answers.test.ts`
  - `tests/api-documentation-story.test.ts`
  - `tests/api-documentation-samples.test.ts`
  - `tests/api-documentation-catalog.test.ts`

**Interfaces:**
- Consumes: `CHAT_COLLECTION_PATTERNS`, `CHAT_MESSAGE_PATTERNS`, and
  `CHAT_MESSAGE_FORBIDDEN` from Task 5.
- Produces:
  - Six `RECIPES` entries, one per chat collection. Each has `writes` =
    its message pattern, `verb: 'put'`, and `create: (scene) =>
    createdAt(scene, chatBodyOf())`.
  - `chatBodyOf()` returns `{ text: STORY_CHAT_TEXT, sent_at: nowUtc(),
    at: same }`, with `STORY_CHAT_TEXT = 'Can you confirm the amount?'`.
  - Twelve `WRITE_RECIPES` entries:
    - `'PUT <message>'` is `creatingPut((_scene) => chatBodyOf())`.
    - `'DELETE <message>'` is `setupDocumentDelete`.

    Both are built by mapping over `CHAT_MESSAGE_PATTERNS`.
  - A chat's list shows a message. A recipe's setup runs only where a
    path id is filled (`fillOf`, `:680`), and `…/chat/` has none after
    it, so its replay would read an empty chat and record 204. In
    `planRead` (`:504-540`), where `CHAT_COLLECTION_PATTERNS` holds the
    endpoint's pattern, the plan's `setup` is `[...path.setup,
    chatSendAt(path.values, caller)]`. `chatSendAt(values: readonly
    string[], caller: SignedIn): ReplayRequest`, local, is
    `writeRequestOf('PUT', targetOf([...values.slice(0, -1),
    generateIdentifier()]), caller, [[IF_NONE_MATCH,
    ANY_REPRESENTATION]], chatBodyOf())`: the send `createdAt` (`:396`)
    makes, under the chat the read names.
  - Answer rules, applied when the pattern is a chat pattern
    (`isChatPattern(pattern)`, local):
    - `PARENT_PROBED_COLLECTIONS` (`:280-285`) gains the six
      `CHAT_COLLECTION_PATTERNS`.
    - `notFoundOf` (`:699`): a chat route's 404 says "No such parent
      here, or no message at this id." It replaces the "No record type"
      line for the instance chat.
    - `forbiddenOf` (`:631`): a chat message PUT or DELETE adds "A
      member who did not write the message, and is no organization
      admin."
    - `goneOf` (`:911`): a chat route's 410 comes before the general
      lines. It says "The parent is deleted, or the message is: a
      deleted message is never written again." It never says
      `writtenAgain`'s "A PUT with If-None-Match: * writes it again."
    - `conflictOf` (`:835`): a chat send's 409 says "A send refused
      twice whose message id is spent."
    - `preconditionFailedOf` (`:977`): a chat PUT's 412 also names
      "If-None-Match: * over a message that exists."

    `PUT_NEVER_CREATES` is unchanged: a send creates.

- [ ] **Step 1: Write the failing pins.**
  - In `tests/api-documentation-story.test.ts`: "every chat endpoint has
    a plan and no NO_SAMPLE entry". For each of the 36 chat endpoints
    (`endpointsOf`, filtered by the registry's patterns), `planOf`
    answers a plan, and `noSampleOf` answers `undefined`.
  - There too: "a chat's list shows a message". For each
    `CHAT_COLLECTION_PATTERNS` pattern's GET, `storyRead(stage, cast,
    hash)` (`:88`) answers an exchange whose `response.status` is 200,
    and `partFieldsOf(exchange, 'text')` (`:115`) equals
    `[STORY_CHAT_TEXT]`. Red before Step 3 for no plan, and red for a
    204 where the plan sends nothing first.
  - In `tests/api-documentation-answers.test.ts`, beside `goneLineOf`
    (`:246-256`, a GET's 410 line only), add `answerLineOf(pattern:
    string, verb: 'put' | 'delete', code: number): string | undefined`.
    It finds the endpoint with that verb at that pattern, throws when
    there is none, and reads `answersFor(endpoint,
    undefined).find((rule) => rule.code === code)?.line`.
    - "a chat 410 never says it is written again": for each
      `CHAT_MESSAGE_PATTERNS` pattern, neither `goneLineOf(pattern)` nor
      `answerLineOf(pattern, 'put', HTTP_GONE)` contains "writes it
      again".
    - "a chat message lists 403 for another member": for each pattern,
      `answerLineOf(pattern, 'put', HTTP_FORBIDDEN)` and
      `answerLineOf(pattern, 'delete', HTTP_FORBIDDEN)` each contain
      "did not write the message". "each listed status is the gate's,
    in both directions" already replays every plan, so it covers the
    chat's answers once the plans exist.
- [ ] **Step 2: Run `api-documentation-story` and
  `api-documentation-answers`.** Expect red: no plan, and the gate's 403
  unlisted.
- [ ] **Step 3: Write the recipes and the answer rules.** Ideas and
  objectives take their parent from the organization admin's listing
  (`fillOf`, `:680`), as their nested routes do. A chat's list takes
  its message from `chatSendAt` in `planRead`, and no seeded chat.
- [ ] **Step 4: Generate.** Run `./bin/generate-api-documentation`. `git
  status` shows 36 new sample files and the rooms changed. Read one
  sample per verb to see a send's 201, a version's 200, and a chat
  list's 200 with its one message.
- [ ] **Step 5: Run the pins.** Run the edit loop over every
  `tests/api-documentation-*.test.ts` (the glob in place of one file).
  All green, the two `api-documentation-tier` tests Task 5 left red
  among them.
- [ ] **Step 6: Commit.**

  ```bash
  git add web-app/app/api-documentation-answers.ts \
      web-app/app/api-documentation-story.ts web-app/api-documentation/ \
      tests/api-documentation-*.test.ts
  git commit  # Document the chat routes
  ```

- [ ] **Step 7: Run `./bin/test`.** The first green memory run since
  Task 5. Fix by `git commit --fixup` on the commit that owns the fault.

---

### Task 7: Pin micromark

**Files:**
- Modify: `deno.json`: four import-map entries, on the lines after
  `"postgres"`.
- Modify: `deno.lock`, written by `deno install`.
- Modify: `AGENTS.md`: the dependency paragraph ("`deno.json` and
  `deno.lock` are the whole dependency surface…").

**Interfaces:**
- Produces the import-map names:
  - `"micromark": "npm:micromark@4.0.3"`
  - `"micromark-extension-gfm-table":
    "npm:micromark-extension-gfm-table@2.1.2"`
  - `"micromark-extension-gfm-strikethrough":
    "npm:micromark-extension-gfm-strikethrough@2.1.0"`
  - `"micromark-extension-gfm-autolink-literal":
    "npm:micromark-extension-gfm-autolink-literal@2.1.0"`

- [ ] **Step 1: Add the four entries** to `deno.json`'s `imports`, in
  the four lines after `"postgres"`. The map is not sorted, so they sit
  beside the one other `npm:` pin.
- [ ] **Step 2: Lock them.** This needs network to `registry.npmjs.org`:

  ```bash
  deno install
  git diff --stat deno.lock
  ```

  Expect the four packages and what they depend on: 32 npm entries added
  (spec call x), 33 with `postgres`. `nodeModulesDir` stays `none`, and
  no `node_modules/` appears.
- [ ] **Step 3: Check that nothing runs `node`.** Run
  `operator-scripts-exec-deno`. Expect green: the lock names no `node`,
  `npm`, or `npx` invocation.
- [ ] **Step 4: Amend AGENTS.md.** After the sentence about
  `npm:postgres@4.1.1`, add: the browser's four `npm:` pins (micromark
  4.0.3 and its three GFM extensions) and their one importer,
  `web-app/app/markdown.ts`. Keep the paragraph's voice.
- [ ] **Step 5: Commit.**

  ```bash
  git add deno.json deno.lock AGENTS.md
  git commit  # Pin micromark for chat messages
  ```

---

### Task 8: The Markdown adapter

**Files:**
- Create: `web-app/app/markdown.ts`
- Create: `tests/markdown.test.ts`
- Create: `tests/markdown-import-graph.test.ts`

**Interfaces:**
- Consumes: Task 7's import-map names; `trusted` and `SafeHtml`
  (`web-app/app/safe-html.ts:13-15`).
- Produces: `export function markdownHtmlOf(text: string): SafeHtml`. It
  calls `micromark(text, { extensions: [gfmTable(), gfmStrikethrough(),
  gfmAutolinkLiteral(), { disable: { null: ['labelStartImage',
  'characterReference'] } }], htmlExtensions: [gfmTableHtml(),
  gfmStrikethroughHtml(), gfmAutolinkLiteralHtml()] })`. It never sets
  `allowDangerousHtml` or `allowDangerousProtocol`. Its one `trusted()`
  call is the only place the library's string becomes `SafeHtml`.

- [ ] **Step 1: Write `tests/markdown.test.ts`.** Read each result with
  `.toString()`. These outputs were run at the pinned versions:
  - `'<script>alert(1)</script>'` gives
    `'&lt;script&gt;alert(1)&lt;/script&gt;'`.
  - `'a<!-- c -->b <img src=x onerror=alert(1)>'` contains `&lt;!-- c
    --&gt;` and `&lt;img`, and no `<img`.
  - `'[x](javascript:alert(1)) [y](data:text/html,hi)'` gives `<a
    href="">x</a>` and `<a href="">y</a>`.
  - `'[ref]\n\n[ref]: javascript:alert(1)'` gives `<a href="">ref</a>`.
  - `'[d][r]\n\n[r]: data:text/html,hi'` gives `<a href="">d</a>`.
  - `'[z](https://example.com) [m](mailto:a@example.com)
    [r](/members/)'` keeps all three `href`s.
  - `'![alt](https://example.com/x.png)'` gives `<p>!<a
    href="https://example.com/x.png">alt</a></p>`, with no `<img`.
  - `'| a | b |\n|---|:-:|\n| 1 | 2 |'` gives a `<table>`, with `<th
    align="center">b</th>`.
  - `'~~gone~~ and www.example.com'` gives `<del>gone</del>` and `<a
    href="http://www.example.com">`.
  - `'- [ ] task'` gives `<li>[ ] task</li>`.
  - "a character reference shows as typed": `'&copy; &#x202E; &rlm;'`
    gives `<p>&amp;copy; &amp;#x202E; &amp;rlm;</p>`.
  - `'**bold**'` gives `<p><strong>bold</strong></p>`.
  - The result is `instanceof SafeHtml`.
- [ ] **Step 2: Write `tests/markdown-import-graph.test.ts`.** Model it
  on `tests/client-import-graph.test.ts`'s walk. Every `.ts` under
  `web-app/`, `client/`, and `shared/` but `web-app/app/markdown.ts` is
  read. None names `micromark` in a specifier, neither the bare name nor
  `npm:micromark`. The adapter itself does.
- [ ] **Step 3: Run `markdown` and `markdown-import-graph`.** Expect
  red: no module, and the adapter's own assertion fails.
- [ ] **Step 4: Write the adapter.** Comment it with the four safety
  choices the spec names, each a line:
  - raw HTML escaped;
  - the protocol list;
  - images off;
  - character references off, and why.
- [ ] **Step 5: Run both pins.** Expect green. Then run `deno check
  --frozen web-app` to see the bare names resolve.
- [ ] **Step 6: Commit.**

  ```bash
  git add web-app/app/markdown.ts tests/markdown.test.ts \
      tests/markdown-import-graph.test.ts
  git commit  # Render Markdown through one adapter
  ```

---

### Task 9: Lift relative time

The chat is the third relative time (IX). It is lifted before the chat
presenter uses it.

**Files:**
- Create: `web-app/app/relative-time.ts`
- Modify:
  - `web-app/app/presenters/workbox-detail.ts`: drop `#relativeTime`
    (`:679-690`), and call the function at `:628`.
  - `web-app/app/presenters/workbox-inbox.ts`: drop `relativeTime`
    (`:24-35`).
- Test: `tests/relative-time.test.ts`. The two presenters' tests stay as
  they are.

**Interfaces:**
- Produces: `export function relativeTime(iso: string): string`, the
  inbox's name and today's signature. There is no `now` parameter: no
  later test needs a fixed clock, since every pin builds its times from
  `Date.now()`.
- The two bodies differ in text and agree in output. The detail's
  computes days as `Math.floor(hr / 24)`; the inbox's as `Math.floor(ms
  / DAY_MS)`. For an integer `ms`, nested floors of positive divisors
  equal one floor of their product, so both give the same day count. The
  detail's body is kept, verbatim: it needs no `DAY_MS`, which stays in
  the inbox for its other use (`:67`).

- [ ] **Step 1: Write `tests/relative-time.test.ts`.** This is the test
  that shows the two agree. It builds each `iso` from `Date.now()` less
  an offset, through `toISOString()`, with offsets clear of a band's
  edge: 30 s is "just now", 5 min "5m ago", 90 min "1h ago", and 23 h 30
  min "23h ago". It adds 24 h 30 min, 47 h 30 min, and 48 h 30 min ("1d
  ago", "1d ago", "2d ago"): the day line, where the two texts differ.
- [ ] **Step 2: Run `relative-time`.** Expect red: no module.
- [ ] **Step 3: Move the function.** Move the detail's body verbatim
  into `web-app/app/relative-time.ts` as `relativeTime`. The detail
  calls it at `:628`; the inbox imports it and deletes its own copy, and
  its call sites (`:284`, `:320`) do not change.
- [ ] **Step 4: Run.** Run `relative-time`, `presenter-workbox-detail`,
  `presenter-workbox-inbox`, and `workbox-inbox`. Expect green, with no
  assertion changed.
- [ ] **Step 5: Commit.**

  ```bash
  git add web-app/app/relative-time.ts web-app/app/presenters/workbox-detail.ts \
      web-app/app/presenters/workbox-inbox.ts tests/relative-time.test.ts
  git commit  # Lift relative time to one function
  ```

---

### Task 10: The work order chat's client verbs

**Files:**
- Create: `client/work-orders-chat.ts`
- Modify: `client/index.ts`: export it beside the work-orders modules
  (`:46-48`).
- Create: `tests/adapters-work-order-chat.test.ts`

**Interfaces:**
- Consumes:
  - `ChatMessageEntity` (Task 2)
  - `organizationItem`
  - `Latch` (`client/request-context.ts`)
  - `createSubscriptionChannel` (`client/channels.ts:55-72`)
- Produces:
  - `export interface ChatMessage`, with `readonly` fields:
    - `message: HttpMessage<ChatMessageEntity>`
    - `id: Id`
    - `text: string`
    - `sentAt: string`
    - `at: string`
    - `writerId: Id`
  - `export function toChatMessage(message:
    HttpMessage<ChatMessageEntity>): ChatMessage`. `writerId` is
    `message.query('header.requester-identity-id').toText()`, as
    `client/ideas.ts:316` reads it.
  - `export async function getWorkOrderChat(ctx: RequestContext,
    workOrderId: Id): Promise<HttpMessage<ChatMessageEntity>[]>`. It
    calls `ctx.GETCollection(organizationItem(ctx, 'work-orders',
    workOrderId) + '/chat/')`.
  - `export async function putWorkOrderChatMessage(ctx, workOrderId: Id,
    messageId: Id, body: { text: string; sent_at: string; at: string },
    latch: 'creates' | HttpMessage<ChatMessageEntity>):
    Promise<HttpMessage<ChatMessageEntity>>`. `'creates'` sends
    `If-None-Match: *`, and a held message its `If-Match`. It notifies.
  - `export async function deleteWorkOrderChatMessage(ctx, workOrderId:
    Id, held: HttpMessage<ChatMessageEntity>): Promise<HttpMessage>`. It
    latches `[held]` and notifies.
  - `export function subscribeWorkOrderChatChanges(listener: () =>
    void): () => void` and `export function
    notifyWorkOrderChatChanges(): void`, over one
    `createSubscriptionChannel()`. They match
    `subscribeWorkOrderChanges`
    (`client/work-orders-mutations.ts:52-65`).

- [ ] **Step 1: Write the pins.** Model them on
  `tests/adapters-record-instances.test.ts`, with `recordedContext`:
  - The get sends `GET …/work-orders/W/chat/`.
  - A send sends `PUT …/chat/M` with `ifNoneMatch: '*'`, no `ifMatch`,
    and the body as given, its text untrimmed.
  - An edit sends `ifMatch` = the held message's ETag.
  - A delete sends `DELETE …/chat/M` with the held ETag.
  - A subscriber counts one call per write.
  - `toChatMessage` reads `writerId` from the requester line and
    `sentAt` from `sent_at`. Build the input with
    `tests/fixtures/response-message.ts`.
- [ ] **Step 2: Run `adapters-work-order-chat`.** Expect red: no module.
- [ ] **Step 3: Write the module.** Export it, and run
  `client-import-graph`: the client imports only itself and `shared/`.
- [ ] **Step 4: Run both.** Expect green.
- [ ] **Step 5: Commit.**

  ```bash
  git add client/work-orders-chat.ts client/index.ts \
      tests/adapters-work-order-chat.test.ts
  git commit  # Add the work order chat's client verbs
  ```

---

### Task 11: The chat presenter

**Files:**
- Create: `web-app/app/presenters/workbox-chat.ts`
- Create: `tests/presenter-workbox-chat.test.ts`

**Interfaces:**
- Consumes:
  - `ChatMessage` (Task 10)
  - `markdownHtmlOf` (Task 8)
  - `relativeTime` (Task 9)
  - `memberName` and the member map (`client/members-union.ts:114-149`)
  - `html`, `SafeHtml`, and `escapeForHtml`
  - `byAtThenIdAscending`'s tie-break, through `compareIdentifiers`
- Produces:
  - `export function chatMessagesInOrder(messages: readonly
    ChatMessage[]): ChatMessage[]`. It sorts by `sentAt`, then by
    `compareIdentifiers` on `id`.
  - `export function buildChatMessages(view: { messages: readonly
    ChatMessage[]; members: ReadonlyMap<Id, Member>; me: Id; isAdmin:
    boolean; editing: { id: Id; text: string; locked: boolean } | null;
    busy: boolean }): SafeHtml`. This is the list, which a paint
    replaces:
    - Empty, it reads "No messages yet." (the empty-state voice,
      DESIGN-SYSTEM.md:388-394).
    - Each row is `<li data-chat-message-id>`. It holds:
      - the writer's name;
      - the relative time from `sentAt`;
      - "edited" where `at !== sentAt`;
      - `<div class="chat-message-text">` holding
        `markdownHtmlOf(text)`;
      - Edit and Delete where `writerId === me || isAdmin`. Delete
        carries `data-dialog-open="confirm-delete-chat-message"`. Both
        are disabled while `busy`.
    - The row being edited holds instead `<textarea data-chat-edit>`,
      with Save (`data-chat-save`, disabled when `locked` or `busy`) and
      Cancel (`data-chat-cancel`).
  - `export function buildChatSection(): SafeHtml`. This is the
    section's frame, painted once per open:
    - the heading "Chat";
    - `<ol data-chat-messages>`;
    - the composer, `<textarea id="chat-composer">` and `<button
      id="chat-send-btn" disabled>Send</button>`;
    - the delete dialog `#confirm-delete-chat-message-dialog`. It reads
      "Delete message?" and "This removes the message and its edits from
      the chat.", with Cancel (`data-dialog-cancel`) and a
      `btn-destructive` Delete
      (`data-action="confirm-delete-chat-message"`). It follows
      `web-app/records/index.html:57-80`.
  - `export function buildChatFailed(): SafeHtml`. It reads "The chat
    could not load.", with `<button data-chat-retry>Try Again</button>`,
    and has no `data-retry-btn`.
- The edit's leading line feed: the `textarea` is painted with an extra
  `'\n'` before its text. HTML drops the first line feed after
  `<textarea>`, so a text that starts with one keeps it.

- [ ] **Step 1: Write the pins.** Model them on
  `tests/presenter-workbox-detail.test.ts`, with `makeHumanMember` and
  `makeAIMember` (`tests/member-fixtures.ts`) and a `FormerMember`. The
  file writes its own local `memberMapOf(members: readonly Member[]):
  Map<Id, Member>`, keyed by `idForLink()`, as that file's unexported
  `makeMemberMap` does (`:206-214`). Times come from `Date.now()`:
  - A text of `<script>` renders escaped, and `**bold**` renders
    `<strong>`.
  - An AI seat's message names the seat.
  - A former member's message reads "Former member".
  - "edited" shows where `at` differs from `sentAt`, and not otherwise.
  - For a member, Edit and Delete appear on their own messages alone.
    For an organization admin they appear on every message.
  - A message whose head requester is the admin names the admin.
  - The empty list reads "No messages yet.".
  - `chatMessagesInOrder` orders by `sentAt`, then by id: two with equal
    `sentAt` follow `compareIdentifiers`.
  - `buildChatFailed()` contains `data-chat-retry`, and not
    `data-retry-btn`.
  - An edit of `'\nfirst'` paints `<textarea data-chat-edit
    …>\n\nfirst</textarea>`.
- [ ] **Step 2: Run `presenter-workbox-chat`.** Expect red: no module.
- [ ] **Step 3: Write the presenter.**
- [ ] **Step 4: Run.** Expect green.
- [ ] **Step 5: Commit.**

  ```bash
  git add web-app/app/presenters/workbox-chat.ts \
      tests/presenter-workbox-chat.test.ts
  git commit  # Present a work order's chat
  ```

---

### Task 12: Split the work order panel

A refactor with no change in behaviour. The existing browser suite is
its pin.

**Files:**
- Modify: `web-app/workbox/index.html` (`:70-77`): the panel gains `<div
  id="work-order-box-content"></div>`.
- Modify: `web-app/workbox/work-order-box.ts`
- Modify: `web-app/workbox/index.ts` (`:154`, `:171`)

**Interfaces:**
- Produces: `constructor(panel: HTMLElement, el: HTMLElement, memberId,
  events, signal)`.
  - `#panel` takes:
    - focus to itself (`:445`, `:490`, `:568`);
    - `repaintPanel` and `repaintInPlace`, which keep focus and scroll
      on the panel;
    - the scroll to top on open (`:259`).
  - `#el` takes:
    - `setHtml` (`:139`, `:191`, `:255`, `:283`, `:347`, `:589`);
    - the click listener (`:140-142`);
    - `holdsEdits` (`:152`);
    - `collectAttributeValues` (`:503`);
    - every `$`/`$$` query (`:287`, `:355`, `:455`, `:485`, `:516`).
  - The focus asks (`:282`, `:467`, `:481`) become `active ===
    this.#panel || this.#el.contains(active)`. They are never asked of
    the panel's whole subtree.

- [ ] **Step 1: Make the split** as listed, one use at a time. Read
  every `this.#el` hit (`grep -n "this.#el"
  web-app/workbox/work-order-box.ts`): each goes to one of the two
  lists.
- [ ] **Step 2: Wire the page.** The page passes `boxEl` and
  `$('#work-order-box-content', boxEl)`. The box's `null` guard gains
  the child.
- [ ] **Step 3: Check.** Run `deno check --frozen web-app`.
- [ ] **Step 4: Commit.**

  ```bash
  git add web-app/workbox/
  git commit  # Split the work order panel from its box
  ```

- [ ] **Step 5: Run the browser loop on `workbox-box`.** Expect it
  unchanged and green. `:386`'s focus on `#work-order-box` and `:674`'s
  `#work-order-box [data-retry-btn]` hold as before.
- [ ] **Step 6: Take the budget's baseline.** Run `./bin/measure
  --check` on this commit. It needs a clean tree and Chrome. Note the
  Workbox median for Task 13 Step 7.

---

### Task 13: Show the chat under the open work order

**Files:**
- Create: `web-app/workbox/work-order-chat.ts`
- Modify: `web-app/workbox/index.html`: after the box's child, `<section
  id="work-order-chat" class="workbox-chat" aria-label="Chat"
  hidden></section>`.
- Modify: `web-app/workbox/index.ts`: construct the chat, and feed it
  the box's `opened`.
- Create: `tests/browser/workbox-chat.test.ts`

**Interfaces:**
- Consumes:
  - Tasks 10 and 11
  - `RingReader`
  - `holdsOpenDialog`, `handleDialogClick`, and `closeDialog`
  - `reportFault`, `refusalSentenceOf`, and `extractErrorMessage`
    (`web-app/app/error-helpers.ts:23-33`), which answers "this changed
    since you opened it" for a 412. `CHANGED` stays private.
  - `getMemberMap`
  - `projectClaimRolesForOrganization`, as `record-panel.ts:188-194`
    uses it
  - `generateIdentifier` and `nowUtc`
- Produces:
  - `export class WorkOrderChat`, with `constructor(el: HTMLElement,
    memberId: Id, signal: AbortSignal)` and these members:
    - `follow(id: Id | null): void`. A new id paints the frame and
      reads. The same id keeps everything. `null` hides the section.
    - `holdsDraft(): boolean`. True for a composer whose text is not
      empty, as typed and untrimmed, or an open edit whose text differs
      from its message's.
  - The reader: `new RingReader({ holdsRead: () => editing !== null,
    holdsPaint: () => holdsOpenDialog(el), reread, closes: document },
    signal)`, and `subscribeWorkOrderChatChanges(() => reader.ring())`.
  - State: `#openId`, `#sequence` (a read under an older number paints
    nothing), `#draftId`, `#editing`, `#busy`, and `#held` (the last
    chat read, by id).

- [ ] **Step 1: Write the Layer 2 cases.** In
  `tests/browser/workbox-chat.test.ts`, use the fixtures of
  `tests/browser/workbox-box.test.ts` (`useBrowser`, `withAdminPage`,
  `adminToken`, `withHeldRequests`) and of `two-jars.test.ts` for the
  second identity. Send through the API with that member's token.

  **A lost answer**, in three cases below, is a send the server stored
  and the page never heard of. `withHeldRequests` holds at the request
  stage (`fixtures.ts:1482`) and `fail` is `Fetch.failRequest`
  (`:1497-1500`), so a held PUT that is failed never reaches the
  server. Make one so, in a local `loseSendAnswer(page, token):
  Promise<Id>` that answers the message's id:
  1. hold the send's PUT, keeping its `url` and `postData` from the
     hold's predicate (`PausedRequest`, `:1368-1373`);
  2. send that `url` and `postData` through the API with `token`, the
     page's own identity's, and `If-None-Match: *`; expect 201;
  3. `fail` the held request. The page tells a failed send and keeps
     the draft and its id.

  - "the chat follows the box": open, then another, then empty.
  - "a ring keeps the typed values and the draft, focus and selection
    included". With a field value typed, a draft with a selection, and
    focus in the composer, another member sends through the API. The
    message appears, and the value, the draft, the focus, and
    `selectionStart`/`selectionEnd` are unchanged.
  - "send, edit, and delete paint at once". Send is disabled while an
    edit is open. The composer's draft is unchanged when the edit
    closes. The "edited" mark appears.
  - "an edit over a newer version is told and lands next". Another tab
    edits first. Save shows "this changed since you opened it", keeps
    the text, and the next Save lands.
  - "an organization admin edits another member's message". The admin's
    page shows Edit and Delete on it. The saved edit shows under the
    admin's name, "edited". The member's page then shows neither button.
  - "a ring while editing waits". The edit's text stays. The new message
    shows once Cancel closes it.
  - "a lost answer's resend stores one message". Lose a send's answer
    (`loseSendAnswer`, with `adminToken()` on the admin's page). Press
    Send again: the answer is 412. The composer clears, and the chat
    has one message, under the id `loseSendAnswer` answered.
  - "an edit refused 403 or 410 keeps its text with Save disabled".
    Cancel paints the chat as it now is.
  - "a send refused 403 after a lost answer takes a new id". On the
    second identity's page, a member's, lose a send's answer with that
    member's token. The organization admin rewrites that message
    through the API, with other text. Press Send again: the answer is
    403. Assert the composer still holds the draft. Press Send a third
    time: it lands 201 under a new id, and the chat holds two messages.
    Run it again with the admin's rewrite keeping the text and moving
    `at`: the 403 clears the composer, and the chat holds one message.
  - "a send whose id is spent keeps the draft under a new id". Lose a
    send's answer. As the organization admin, delete that message
    through the API, by the id `loseSendAnswer` answered. Press Send
    again: the answer is 410. Assert that a refusal is told, the
    composer still holds the draft, and the chat shows no message. Press
    Send a third time: it lands 201, and the one message's id differs
    from the deleted one's.
  - "a delete refused 403 tells it and paints the fresh read". As a
    member, open the delete dialog on my own message. Hold this page's
    chat GETs. The organization admin edits the message through the API.
    Confirm: the answer is 403. Assert that a refusal is told and the
    dialog is closed. Release the held GETs: the row shows the admin's
    name, the new text, and neither Edit nor Delete.
  - "a link opens in a new tab and the draft stays". Stub `window.open`
    and record its arguments: `'_blank'` and `'noopener,noreferrer'`.
    The location is unchanged.
  - "an image loads nothing": no `img` in the message.
  - "the chat's failed read paints its own retry". Fail the first chat
    GET: `[data-chat-retry]` shows, and `#work-order-box-content
    [data-retry-btn]` is absent.
- [ ] **Step 2: See it red.** Run the browser loop on `workbox-chat`.
  Each case fails for a missing `#work-order-chat`. The loop needs no
  clean tree, so the file stays uncommitted until Step 6.
- [ ] **Step 3: Write `WorkOrderChat`.**
  - **Read:** `Promise.all([getWorkOrderChat(ctx, id),
    getMemberMap(ctx)])`. It drops a read that `#sequence` or
    `reader.mayTake()` refuses, and paints the list through
    `reader.paint`. A first read that fails paints `buildChatFailed()`.
    A later one keeps the paint and calls `reportFault`.
  - **Send:**
    1. `putWorkOrderChatMessage(…, #draftId, { text, sent_at: now, at:
       now }, 'creates')`, with `now = nowUtc()`.
    2. A 201 mints a new `#draftId`. It clears the composer when the
       text still equals what was sent, and otherwise keeps the
       revision.
    3. A 412, 409, or 403 reads the chat. If the chat holds `#draftId`,
       the send landed: apply the 201 rule against the stored text.
       Otherwise keep the draft and id, and tell the refusal.
    4. A 410 mints a new id and keeps the draft.
  - **Edit:**
    - Open sets `#editing` and paints.
    - Save: `putWorkOrderChatMessage(…, held message)` with `sent_at`
      kept and `at: nowUtc()`. A 200 closes the edit and calls
      `reader.release()`.
    - A 412 tells `extractErrorMessage(err)` and keeps the edit open. It
      calls `getWorkOrderChat` directly, not through the reader, which
      holds reads while the edit is open. The answer moves only the
      edit's latch to the head it finds, and paints nothing. This
      follows `record-panel.ts:776-812`.
    - A 403 or 410 tells the refusal, sets `locked` (Save disabled), and
      calls `reader.ring()`.
    - Cancel clears `#editing` and calls `reader.release()`.
  - **Delete:**
    - The open button records the message id.
    - The confirm calls `closeDialog`, then
      `deleteWorkOrderChatMessage(…, held)`.
    - A 403 or 412 tells the refusal and rings. A 204 is done.
  - **One write at a time:** `#busy` disables Send, Edit, and Delete
    until the answer. An open edit disables Send.
  - **Links:** a click on `.chat-message-text a` prevents the default. A
    non-empty `href` goes to `window.open(href, '_blank',
    'noopener,noreferrer')`.
  - **Clicks:** heard on the section alone.
- [ ] **Step 4: Wire the page.**
  - Construct the chat after the box, on `$('#work-order-chat',
    document)`.
  - In `onWorkOrderOpened` (`index.ts:772`), call `chat.follow(id)`.
    `WorkboxPage` gains `chat: WorkOrderChat`.
- [ ] **Step 5: Run the browser loop on `workbox-chat` and
  `workbox-box`.** Expect green. The style cases of Task 15 are not
  written yet.
- [ ] **Step 6: Commit.**

  ```bash
  git add web-app/workbox/ tests/browser/workbox-chat.test.ts
  git commit  # Show the chat under the open work order
  ```

- [ ] **Step 7: Measure the Workbox.** Run `./bin/measure --check` on
  this commit, and compare it with the baseline from Task 12 Step 6.
  - If the median breaks 58 ms, the section loads the adapter by `await
    import('../app/markdown.ts')` at its first open, and the presenter
    takes the render function as a parameter.
  - Land that as `git commit --fixup` on this commit, then measure
    again.
  - The budget is not raised.

---

### Task 14: Keep a chat draft through the page's moves

**Files:**
- Modify: `web-app/workbox/index.ts`:
  - the picker's `holdsInput` (`:193`)
  - `keepOneOpen` (`:643-666`, condition `:655`)
  - `openAfterSendOn` (`:685-695`)
  - `closeAfterSendOn` (`:698-703`)
- Modify: `tests/browser/workbox-chat.test.ts`

**Interfaces:**
- Consumes: `WorkOrderChat.holdsDraft()` (Task 13).
- Produces:
  - `holdsInput: () => workOrderBox.holdsEdits() || chat.holdsDraft()`.
  - `keepOneOpen` keeps the box when `(!released && box.holdsEdits()) ||
    chat.holdsDraft()`.
  - `openAfterSendOn`: with a draft held, reopen the sent-on id
    (`box.open(sent, 'page')`) and open no next.
  - `closeAfterSendOn`: with a draft held, reopen the sent-on id in
    place of `closeSentOn`.
  - A click on another row and `box.openNew` still drop the draft:
    neither is touched.

- [ ] **Step 1: Add the Layer 2 cases.**
  - "a refresh, a release, and a send-on keep the box and the draft".
    This covers:
    - a pill change;
    - a release of the open row;
    - a send-on.

    Each time the box shows the same work order, and the composer holds
    the draft.
  - "a failed lists read after a send-on keeps the box and the draft".
    With a draft, send the open work order on. Hold the lists GET that
    follows, and answer it 503 (`answer(requestId, 503)`). Assert that
    the box shows the sent-on work order, not the empty box, and the
    composer holds the draft. A second run with no draft asserts that
    the box empties, as today.
  - "the arrow keys hold on a draft". Focus moves, and the box stays.
  - "a click on another row drops the draft".
- [ ] **Step 2: Run the browser loop on `workbox-chat`.** Expect red:
  the refresh, release, and send-on case (`keepOneOpen`,
  `openAfterSendOn`); the arrow keys case (`holdsInput`); and the failed
  read case (`closeAfterSendOn`). The row click case, and the failed
  read case's run with no draft, are green before and after.
- [ ] **Step 3: Make the four changes.**
- [ ] **Step 4: Run the browser loop on `workbox-chat` and
  `workbox-box`.** Expect green.
- [ ] **Step 5: Commit.**

  ```bash
  git add web-app/workbox/index.ts tests/browser/workbox-chat.test.ts
  git commit  # Keep a chat draft through the page's moves
  ```

---

### Task 15: Style a chat message's Markdown

**Files:**
- Modify: `web-app/app/styles/pages-workbox.css`
- Modify: `tests/browser/workbox-chat.test.ts`
- Test: `tests/workbox-chat-styles.test.ts`, with
  `tests/fixtures/css-declaration.ts`.

**Interfaces:**
- Produces:
  - `.workbox-chat`: the section, with a top border and `--space-4`
    above.
  - `.chat-message`, `.chat-message-meta`, and `.chat-composer`.
  - `.chat-message-text p { white-space: pre-line; }`.
  - `.chat-message-text p br { display: none; }`.
  - `.chat-message-text h1` … `h6`: `--text-base` and
    `--font-weight-semibold`.
  - `.chat-message-text pre` and `code`: `font-family:
    var(--font-mono)`.
  - `.chat-message-text pre` and `table`: `display: block; overflow-x:
    auto; max-width: 100%`.
  - Also styled: `blockquote`, `ul`, `ol`, `hr`, `del`, and `a`.

  Every value is a token.

- [ ] **Step 1: Write the pins.**
  - In `tests/workbox-chat-styles.test.ts`, `cssDeclaration`:
    - `.chat-message-text p` has `white-space: pre-line`;
    - `.chat-message-text p br` has `display: none`;
    - `.chat-message-text pre` has `overflow-x: auto`.
  - Browser cases:
    - "two typed lines show as two lines". The paragraph's client rects
      show two line boxes.
    - "two paragraphs show no blank line beyond their margin".
    - "a hard break shows one break, not two".
    - "a soft break in a tight list item adds no line".
    - "a wide table scrolls inside its message": the panel's
      `scrollWidth` equals its `clientWidth`.
- [ ] **Step 2: Run `workbox-chat-styles` and the browser loop on
  `workbox-chat`.** Expect red.
- [ ] **Step 3: Write the rules.**
- [ ] **Step 4: Run both.** Expect green.
- [ ] **Step 5: Commit.**

  ```bash
  git add web-app/app/styles/pages-workbox.css \
      tests/workbox-chat-styles.test.ts tests/browser/workbox-chat.test.ts
  git commit  # Style a chat message's Markdown
  ```

---

### Task 16: Describe chats in the reference documents

**Files:**
- Modify: `API.md`:
  - the 410 rung (`:352-362`)
  - a new 403 rung in the status ladder (`:306-380`)
  - the never-written sentence (`:506-508`)
  - a new **Chats.** paragraph under `## Compositions worth knowing`
    (`:542`), after **Membership profile.** (`:718`)
- Modify: `ARCHITECTURE.md`:
  - a paragraph under `## Work orders` (`:1498`)
  - a line in `## How a change reaches a page` (`:1624`)
  - the Markdown adapter where seams are named, beside
    `api/postgres-client.ts`
- Modify: `SCHEMA.md`, `## PII removal is a tombstone` (`:335`)

- [ ] **Step 1: Write API.md.**
  - The **Chats.** paragraph covers:
    - the four routes at six parents;
    - the body, and the text rule;
    - the answers in the spec's order (PUT steps 1–11, and DELETE's);
    - the parent probe;
    - the writer's-or-admin 403;
    - the never-written send, and why a deleted message never comes
      back.

    Write it in **Membership profile.**'s voice.
  - The never-written sentence names both the instance create and the
    chat send.
  - The 410 rung adds a chat send over a tombstone, and a chat route
    under a deleted parent.
  - The status ladder has no 403 rung today. Add one naming:
    - the organization fence;
    - the route policy;
    - the two handler refusals: a notification stream not one's own, and
      a chat message neither one's own nor an organization admin's.
- [ ] **Step 2: Write ARCHITECTURE.md**, as the spec's "Documents this
  unit changes" lists.
- [ ] **Step 3: Write SCHEMA.md.** A deleted message is a tombstone too,
  its bytes kept. Its superseded pairs stay readable to `fa_api`, since
  the fence hides only `pii` and `profile` (`:292-299`).
- [ ] **Step 4: Run the tests that read these files.** Find them with
  `grep -ln "API.md\|ARCHITECTURE.md\|SCHEMA.md" tests/*.ts`, and run
  each one. Expect green.
- [ ] **Step 5: Commit.**

  ```bash
  git add API.md ARCHITECTURE.md SCHEMA.md
  git commit  # Describe chats in the reference documents
  ```

---

### Task 17: The chat walk cases

**Files:**
- Modify: `TEST-PLAN.md`:
  - `## Summary`: F2 goes from 45 to 52 (`:617`), and Total from 445 to
    452 (`:626`)
  - the "445 distinct" sentence, to 452 (`:634`)
  - a new `### Workbox — Chat` after Personal inbox, before `## FS`
    (`:6084`)

- [ ] **Step 1: Write WB37–WB43** word for word from the spec's
  Verification, in the file's `- [ ] **WBnn — …**` form. Add the
  API-only note for the other five kinds, in the flow tags' voice
  (`:4650-4660`). It names `tests/api-chat.test.ts` and the isolation
  case.
- [ ] **Step 2: Update the three counts.**
- [ ] **Step 3: Commit.**

  ```bash
  git add TEST-PLAN.md
  git commit  # Add the chat walk cases
  ```

---

### Task 18: Ship Chats in TODO

**Files:**
- Modify: `TODO.md`

- [ ] **Step 1: Make the edits**, by the close protocol (`:5338`):
  - Delete the "Chats" bullet (`:106-122`).
  - "Processes": replace "Each record and work order carries a chat
    (consumes "Chats")" with the spec's wording. The record panel's chat
    section and its client verbs are this item's to add, over the routes
    "Chats" shipped. A work order's chat already shows in the Workbox.
  - "Headless AI worker": the chat it assembles is
    `…/work-orders/:id/chat/`, read under the seat's service token, and
    its replies are sends. "Consumes "Chats" and "Processes"" becomes
    "Consumes "Processes"".
  - `## Sequencing`:
    - Drop "Chats → Processes".
    - Change "Chats and Processes → Headless AI worker" to "Processes →
      Headless AI worker".
    - Drop the two "Chats → …" lines (`:5325-5330`). Their entries stay.
  - `## Next`: add "A deleted chat message hides from the API login",
    the spec's text with its oracle and `Rank: 1L · II · C1`. Place it
    after the last `1L · II · C1` entry (`:777`).
- [ ] **Step 2: Commit.**

  ```bash
  git add TODO.md
  git commit  # Ship Chats in TODO
  ```

---

### Task 19: The gates

- [ ] **Step 1: Rebase.**

  ```bash
  git rebase master
  ```

- [ ] **Step 2: Layer 1.**

  ```bash
  ./bin/test validate
  ```

  Fix each red with `git commit --fixup <owning sha>`, then `git rebase
  --autosquash master`. Run again until green. The branch's 18 commits
  are its features: no further squash.
- [ ] **Step 3: Layer 2.**

  ```bash
  ./bin/test validate browser
  ```

- [ ] **Step 4: The budget.** Run `./bin/measure --check`. The Workbox
  holds a median of 58 ms (`measurements/budgets.json:68-70`). If it
  fails, take Task 13 Step 7's dynamic import as a fixup on that commit,
  and run Steps 2–4 again.
- [ ] **Step 5: Report** the branch name, its commit count, the medians
  before and after, and whether the adapter loads statically or
  dynamically.

---

## Self-review

- **Spec coverage.** Every spec section maps to a task. The model is
  Tasks 1, 2, and 5. Routes, the probe, the answers, the refusals, the
  conditional, and the bell are Task 5, and permissions Task 4. What a
  new wired route touches is Tasks 5 and 6, the client Task 10, and the
  page Tasks 12–15. The seed is none, by call m. Pins 1–9 are Tasks 5,
  4, 2 and 5, 5, 5, 10, 11, 6, and 8. Layer 2 is Tasks 13–15, the walk
  Task 17, the documents Tasks 7, 16, and 17, and TODO Task 18.

- **Interfaces.** These names are the same in every task that uses
  them: `ChatMessageEntity`, `ChatMessage`, `CHAT_MESSAGE_PATTERNS`,
  `NEVER_WRITTEN_ROUTE_PATTERNS`, `CHAT_MESSAGE_FORBIDDEN`,
  `markdownHtmlOf`, `relativeTime`, `answerLineOf`, and
  `WorkOrderChat.holdsDraft`.
- **Proportion.** 18 commits against the spec's eighteen.

