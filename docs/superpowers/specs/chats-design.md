# Chats

Branch and worktree `chats`. TODO.md, `## Critical
product path`, "Chats".

## Intent

A work order, a record, an idea has no place for the
people and the AI seats who work on it to talk. The
TODO entry (TODO.md:106-122) asks for a conversation
on any document at `/…/:collection/:id/chat/`, with
as little ceremony as the plane allows, authored by
`requester_identity_id` so an AI seat's messages need
no field of their own, read through the fenced
organization, and kept fresh by the notification
stream. Two items consume it: "Processes" (a chat on
every record and work order, TODO.md:136-137) and
"Headless AI worker" (the channel a person uses to
instruct and correct a worker, TODO.md:192, :207).

This unit lands the chat as documents under the six
kinds of work, at the API for all six and on the
Workbox page for one: the open work order.

## The operator's decisions

Made in the brainstorm, 2026-12-14 to 2026-12-18.

1. **A message may be edited and deleted**, "using the
   standard document versioning and `…/versions/`".
2. **Every versioned kind of work gets the routes at
   the API**: ideas, projects, flows, objectives, work
   orders, and record instances
   (`…/record-types/:id/instances/:id`). Only the
   Workbox gets a page in this unit.
3. **On the page the chat is its own section under the
   open work order**, not a third tab.
4. **Body timestamps are the sender's.** The server
   adds and derives no time: "If someone sets the wrong
   time via the API, that's on them." This is the
   codebase's standing rule: body timestamps belong to
   the message's creator, never `pair.requestAt`
   (`api/validators.ts:3280-3290`, above `FlowUndoBody`;
   `MessagePair.requestAt`, `api/message-pair.ts:103-110`),
   and `validateTimestampField` checks the form alone
   (`api/validators.ts:344-356`).
5. **An organization admin edits and deletes any
   message.** Admins "must be able to do whatever is
   required" to put right any situation an organization
   finds itself in. Made 2026-12-18, on reading this
   document's first hand-off, which refused them.
6. **A message is Markdown, rendered as Markdown**, by a
   pinned library behind one adapter, chosen over a
   renderer of our own (Approaches). Made 2026-12-18.
7. **A message is at most 3,000 code points**, for
   people and AI seats alike: 2,000 "is a bit short"
   for Markdown. Made 2026-12-18.

### Calls for the operator to confirm

Made by the master session and this document after the
brainstorm, each with its reason, each argued where it
is specified below. The operator approved the design,
these calls with it, on 2026-12-18.

- **a. A message is a document of its own** under its
  parent, at `…/:id/chat/:message-id`, named by an id
  the client mints (`generateIdentifier`,
  `shared/identifier.ts:81`). Not a POST pair at the
  parent, as the TODO's wording has it. A POST at the
  parent's own (path, name) lands where the parent's
  create POST already sits: "the create's received
  POST is not a version" (`api/routes.ts:4785-4787`),
  and a history read keeps PUTs and DELETEs and drops a
  POST ("A POST is neither",
  `api/head-reads.ts:157-184`), so "history filtered to
  POST" would show a work order's creation as its first
  message. A POST is also not idempotent: Idempotency
  (VII) outranks Simplicity (VIII). The nested
  document is the existing shape:
  `organizations/:id/ideas/:id/submissions/:sid`
  (`api/routes.ts:4561-4575`) and
  `organizations/:id/objectives/:id/revisions/:rid`.
- **b. Four routes per kind**, one builder for the
  five wired families, beside
  `documentVersionsSelectRoute`
  (`api/document-family.ts:393-424`, registered eight
  times: `api/routes.ts:4074`, `:4672`, `:4789`,
  `:5608`, `:5615`, `:5694`, `:5703`, `:5712`).
  Identities, AI agents, and services carry versions
  through it but get no chat. Excluded kinds:
  identities, organizations, memberships, invitations,
  AI agents, services, record types, record attributes
  — people and structure, not work.
- **c. Send is a PUT with `If-None-Match: *`, judged by
  the never-written latch**, so a deleted message id
  never comes back; the handler also answers 410 on a
  tombstone, whatever the conditional. Edit is a PUT
  with `If-Match`. Delete is a DELETE, a tombstone,
  whose conditional is `optional` as every DELETE's but
  the release's is; the page sends `If-Match`. A send
  refused 403, 412, 409, or 410 is resolved by the page as
  The model says.
- **d. The body is `{ text, sent_at, at }`**, exactly
  those keys; `text` is Markdown source.
- **e. A message is its writer's**: it names whoever
  wrote its current text, the head's requester, and
  that one or an organization admin (decision 5)
  writes over it. An admin's edit therefore reads as
  the admin's from then on, and its first writer is
  then refused like any other member. No `author_id`
  field. Any other member's write is 403, after the
  tombstone's 410 and before every 412.
- **f. Any member who may read the parent reads and
  writes its chat**, by the route policy alone, and
  chat text is served whole.
- **g. Every chat route probes its parent**, reads and
  writes alike, except where the gate's DELETE table
  answers first: a foreign or absent parent is 404, a
  deleted one 410. The probe is not latched to the
  write.
- **h. One `DELETE` row per kind that lacks one**,
  scoped to `…/:id/chat`.
- **i. The bell is the one every write rings.**
- **j. The client gains the work order's chat alone**:
  three verbs and one subscription channel, named for
  the work order. A second kind's verbs come with its
  page.
- **k. The Workbox section** reads and repaints on its
  own subscription, outside what the box repaints; the
  panel splits into the box's child and the chat's.
- **l. Editing does not hide earlier text**; deleting
  does. The operator was told this plan and has not
  objected.
- **m. No seed change.**
- **n. The text rule and its cap.** `text` is stored
  as sent, never blank, at most 3,000 code points
  (decision 7), one cap for people and AI seats alike.
  It refuses control characters other than a tab and a
  line feed, and invisible and directional characters,
  as the name and Bio rules do. No text is refused for
  its Markdown: every text is valid CommonMark. The
  reason to start tight: loosening a rule later
  strands no stored message; tightening one does.
- **o. An open edit holds the chat's read**, and the
  delete dialog its paint (`RingReader`).
- **p. A draft is typed input.** Every move the page
  makes keeps the box, and its draft: a release that
  takes the row, a send-on, and a failed lists read
  after one included. The exceptions are the person's
  own two moves: a click on another row, and creating a
  work order, each of which opens another work order
  and drops the draft, as it drops typed field values
  today.
- **q. The page shows the "edited" mark only.** A
  message's earlier versions are read at the API in
  this unit.
- **r. Thirty-six documentation samples.** Every chat
  endpoint gets a replay plan in the API
  documentation's story, about two commits of the
  size.
- **s. One proposed TODO entry**, "A deleted chat
  message hides from the API login" (TODO.md, below).
- **t. One write at a time in the section.** An open
  edit disables Send, and a write in flight disables
  Send, Edit, and Delete until it answers.
- **u. What Markdown renders**: CommonMark whole, and
  tables, strikethrough, and bare-URL links. Raw HTML
  shows as text; an image shows as its link; task-list
  boxes show as typed, and footnotes are not rendered.
  A character reference (`&amp;`, `&#x202E;`) shows as
  typed, so none can render a character the text rule
  refuses.
- **v. A single line break shows as a line break**, by
  the stylesheet, as people type in chat.
- **w. A link in a message opens in a new tab**, with
  no opener and no referrer, so a click never costs a
  draft.
- **x. The library's weight.** Four pinned packages,
  32 in the lock with what they depend on, 20.7 kB
  gzipped: the first third-party code the browser
  runs.

### Calls made during the build

Made by the master session on 2026-12-19 where the page
passage was silent, each argued in `## Page` below. The
operator has not yet confirmed these.

- **b1. A write's answer is what the page holds.** The
  paint after a send, a save, or a delete shows the
  server's answer at once, and the next write latches
  it, before the chat is read again.
- **b2. One edit at a time.** An open edit disables
  Edit and Delete on every other row, so no typed edit
  is dropped unasked.
- **b3. A save keeps what was typed while it was out**,
  as a send does.
- **b4. The chat's own gestures never leave focus on
  the page**, and never move focus that was outside the
  section.
- **b5. The chat's failed first read is one row of the
  message list**, so the composer stays usable.
- **b6. A save's 412 owes a read**, as its 403 and 410
  do, so an edit cancelled after it shows the newer
  head.
- **b7. A send-on's reopen on a held draft is the
  person's open**, so the address keeps naming the
  work order the box shows.
- **b8. An unchanged Save writes nothing** and closes
  the edit, as Cancel does: a version with the same
  words would mark the message "edited" and, pressed
  by an organization admin on a member's message, show
  the member's words under the organization admin's
  name, which the anti-goals forbid.

## The model

**Where a message lives.** A message is a stateless
document under its parent's own path: the route
`organizations/:id/work-orders/:id/chat/:message-id`
stores at path `/organizations/<o>/work-orders/<w>/chat/`
and name `<message-id>`, by the one splitter every
wired route uses (`pathAndNameOf`,
`api/path-and-name.ts:14-45`; `storedPathAndNameOf`,
`api/message-pair.ts:296-327`).
A parent's own collection read is the exact path
(`getCollectionHeadPairs`, `api/db.ts:151-152`), so no
parent list ever meets a message. The chat is the live
heads at that path; a deleted message is no part of it
(API.md:283-289).

**The body.** Exactly three keys (`assertOnlyKeys`,
`api/validators.ts:431-455`):

| Key | Rule |
|---|---|
| `text` | Markdown source; stored as sent; not blank; at most `CHAT_TEXT_MAX_LENGTH`, 3,000 code points; no control character but a tab and a line feed, and no invisible or directional character |
| `sent_at` | RFC-3339 zulu, six fraction digits (`validateTimestampField`): when the message was first sent; the sender keeps it unchanged through every edit |
| `at` | the same form: when this version was written |

**The text rule** (call n). `text` is Markdown source
(decision 6). Any sequence of characters is a valid
CommonMark document (the CommonMark spec, §2.1), so the
server judges no Markdown and refuses no text for its
syntax. It stores the text as sent, untrimmed: leading
blanks mean something in Markdown, where four make a
code block. It refuses:

- **a text with nothing that shows**: none of its
  characters passes the module's own test, `VISIBLE`
  (`shared/text-rules.ts:41-42`), as a name must. So
  white space alone, a lone joiner, and a Hangul
  filler are each refused. One text still renders
  nothing, a link definition alone (`[r]: https://x`);
  its row shows its writer, its time, and its buttons;
- **more than 3,000 code points** (decision 7), so a
  text of 3,001 is 400. The product's one other capped
  free text is a person's Bio on the Members page, at
  2,000 (`BIO_MAX_LENGTH`, `shared/text-rules.ts:19`);
  Markdown's marks take room a Bio's plain text does
  not. One cap serves people and AI seats alike: a
  seat needs no more room to comment than a person;
- **the characters the name and Bio rules refuse**
  (`REFUSED`, `shared/text-rules.ts:34-35`), a tab
  excepted: a carriage return, so an API client's CRLF
  line ending, and every other control character; a
  lone surrogate; the line and paragraph separators;
  and the invisible and directional characters: a
  zero-width space, a soft hyphen, U+FEFF, the marks
  LRM, RLM, and ALM, the Arabic marks U+0600 to
  U+0605, U+180E, and tag characters, so a
  subdivision-flag emoji.

It admits a tab, which Markdown code uses, a line
feed, ZWNJ and ZWJ, every other emoji, and the letters,
marks, digits, punctuation, and symbols of every
script. The rule joins the others in
`shared/text-rules.ts`: the Bio's (`bioOf`, `:65-76`)
with a tab admitted, a blank refused, a cap of its
own, and nothing trimmed. The module's header says
every door stores the trimmed text (`:1-4`); it is
amended, since this door stores what was sent. A
directional character can
make code read as other than what it is, so those stay
refused where code is shown (Security, II). The cap
and the refusals start tight on purpose: a rule
loosened later strands no stored message, and one tightened strands every
message it would now refuse.

The stored and served body is the nested-document
voice: `{ id, text, sent_at, at }`, `text` as sent, the
id stamped from the path, as `ideaSubmissionEntityOf`
does (`api/derive-ideas.ts:62-71`).

**Times are the sender's** (decision 4). The server
compares `sent_at` and `at` to nothing, not even to
each other. Readers order a chat by `sent_at`, then by
id (`byAtThenIdAscending`, `shared/identifier.ts:108`,
is the codebase's tie-break); the collection's own
order is the store's, `response_at, id`. A version is
"edited" when its `at` differs from its `sent_at`. No
`edited_at` field: a first version simply has
`at = sent_at`, so absence needs no null.

**The latches.** The conditional classes
(API.md:462-540) fix each write:

| Write | Header | Latch | Outcome |
|---|---|---|---|
| Send | `If-None-Match: *` | never-written | 201 on a fresh id; 412 `Document already exists at <path><name>` over the live message, nothing stored; 409 with the same words when the statement is refused twice and states no head; 410 over a tombstone |
| Edit | `If-Match: "<etag>"` | in-order | 200 on the head; 412 `If-Match does not match the current document at <path><name>` |
| Delete | `If-Match: "<etag>"` from the page; the route takes one or none | in-order, or blind | 204 tombstone; 204 again, nothing stored |
| Any PUT | neither | — | 428 |

The never-written latch is stale over any head, live or
tombstone, so "a retired name never comes back"
(API.md:501-510). The plain declared genesis, the nil
latch, lands over a tombstone (`isStaleLatch`,
`shared/ledger-statement.ts:195-210`), so a late resend
of a deleted message would bring it back: the reason
this unit takes the instance create's latch, not the
document PUT's. Its refusals are `refusalOfRow`'s
(`api/message-pair.ts:930-969`): 412 over a live head
the client declared; 409 when the statement was refused
twice and states no head, since it cannot know the name
is retired (the `spent` case); 410 `Document is gone at
<path><name>` over a stated tombstone.

**Two 410s.** A PUT over a tombstone is 410 from the
handler first (Server, step 7), whoever sends it, with
`RetiredEntityError`'s words, `Gone: <table>/<id>`
(`api/db.ts:29-42`), the table the chat's message miss
names. The statement's `Document is gone at …` answers
only a tombstone that a race laid between the handler's
read and the statement.

**A refused send, on the page.** The composer mints one
id per draft. On a 412, a 409, or a 403 the page reads
the chat again: a send's 403 is a send that landed and
that an organization admin has rewritten since. If the
chat holds the draft's id, that send landed: the page
mints a new id for the composer, and clears the
composer only when the stored text equals the draft; a
draft revised since keeps its text as a new draft
under the new id. If the chat does
not hold the id, the draft and its id are kept and the
refusal is told. A 410 says the id is spent, a send
that landed and was since deleted, by this person
elsewhere or by an organization admin: the page mints
a new id and keeps the draft.

**Whose a message is** (call e): whoever wrote its
current text, the head's `requester_identity_id`,
which every read already serves as the
`requester-identity-id` line
(`api/served-response.ts:131-132`; API.md:236-240,
:264-270), on each part of a collection too. That one
writes over it, and so does an organization admin
(decision 5); any other member is refused. So the name
on a message is always the name of the one who wrote
the words shown. An organization admin who rewrites a
member's message has written those words, and the
message reads as the admin's from then on, marked
"edited", at the place its `sent_at` gave it. Its
first writer is then refused like any other member:
the admin has taken it over. The earlier text stays
under its own writer's name in `versions/`, each
version served with its own requester.

No `author_id` field carries a first writer. A field
the sender writes would let one member speak as
another unless the server judged it against the token
at the send and against the head at every edit, and
the page would then show a member's name over an
admin's words. A join of the first version's requester
is a value no read derives today. Neither is needed to
tell who wrote what is shown.

**Who reads and writes a chat**: any member who may
read the parent, by the route policy (call f). No
field projection applies: the reader is
`{ sees: 'whole' }`. Work orders and instances hide
field values by role (`withWorkOrderValueReader`,
`api/routes.ts:3668`; `instanceReader`, `:3622`), but
the only roles are `admin` and `member`
(`MembershipType`, `shared/types.ts:1384`), and "A
service or an AI is never an organization admin"
(ARCHITECTURE.md:1002-1003), so an AI seat reads
nothing a member does not. The one disclosure path is
an organization admin typing a restricted value into a
chat, which is that admin's choice. Restricting a chat
to readers of every field would shut AI seats out of
any record with one restricted field, the readers the
item exists for.

## Server

### Routes

Four per kind, at each of the six:

| Route | Verbs |
|---|---|
| `…/:id/chat/` | GET: the live messages |
| `…/:id/chat/:message-id` | GET, PUT, DELETE |
| `…/:id/chat/:message-id/versions/` | GET: every PUT, oldest first |
| `…/:id/chat/:message-id/versions/:etag` | GET: the PUT the tag names |

where `…/:id` is `organizations/:id/ideas/:id`,
`…/projects/:id`, `…/flows/:id`, `…/objectives/:id`,
`…/work-orders/:id`, and
`organizations/:organization-id/record-types/:record-type-id/instances/:instance-id`.
`:message-id` is an identifier, so a malformed one is
400 at the gate before any read
(`rejectMalformedIdentifierParams`,
`api/api.ts:346-381`, run at `:618-624`).

**One builder** in `api/document-family.ts`, beside
`documentVersionsSelectRoute`, takes a
`DocumentFamilyWiring` and returns the four routes for
the five wired families. It speaks the versions
builder's voice: `entitySegments` (`:267-277`) for the
parent, `selectVersionsAt` and `selectVersionAt`
(`api/head-reads.ts:186-239`) for a message's versions,
`selectHeadsAtPath` (`:146-155`) for the chat. Record
instances are hand-written today
(`INSTANCE_*_PATTERN`, `api/family-registry.ts:136-143`;
`api/routes.ts:5178-5363`) and have no wiring; whether
the builder takes them through a second entry or they
are written beside their siblings is the builder's
(Left to the builder). The builder is Generality (IX)
at work: the versions builder already has eight sites,
and the chat routes are its sixth family's worth of
the same shape.

### The parent probe

Every chat route reads its parent before anything of
the chat's, reads and writes alike (call g): a foreign
or absent parent is 404, a deleted one 410. A foreign
id under the caller's own path is absent there, so no
answer tells one organization of another's documents
(AGENTS.md, "Foreign ids 404; foreign paths 403";
Security, II). It is not inherited: the submissions
collection does not probe its idea
(`api/routes.ts:4561-4571`), and the API documentation
names only two parent-probed collections
(`PARENT_PROBED_COLLECTIONS`,
`web-app/app/api-documentation-answers.ts:278-285`).
A chat with no probe would answer 204 for an idea that
never existed and take a message for it (Reliability,
I).

| Parent | No head | Deleted |
|---|---|---|
| ideas, projects, flows, objectives | `getHeadPair` at the family's prefix, then `throwDocumentMiss` (`api/document-family.ts:205-220`): 404 | `isDeletedHead(head, 'state')` (`api/head-reads.ts:241-248`): a state-`deleted` head, 410 `Gone: <table>/<id>` |
| work orders | the same, `'stateless'`: 404 | never: a work order has no DELETE (`api/routes.ts:4777-4784`) |
| record instances | `requireRecordTypeExists` (`api/derive-record-types.ts:87-93`), 404 for a type absent or deleted (`recordTypeHeadFor`, `:52-72`); then the instance head, `missedReadError` (`api/derive-states.ts:431-445`): 404 | a DELETE head: `RetiredEntityError` (`api/db.ts:29-42`), 410, as the instance's own routes answer (`api/routes.ts:5239-5246`) |

`documentSelect` (`api/document-family.ts:304-327`)
reads the same head; the probe is that read with the
410 decided where the chat needs it, since the gate
only answers 410 for the head a selection serves
(`servedSelection`, `api/head-reads.ts:298-312`). A
complete or archived work order is not deleted: its
chat stays readable and writable.

**Where the DELETE table answers first.** A DELETE
meets the gate's DELETE table before any handler
(`api/api.ts:1062-1089`). Under a parent deleted or
never written, a message id never written is 404 there
and a message already deleted is 204, with no probe;
only a live message reaches the probe, and its 410.
A live message under a deleted parent is one sent
before the parent's delete, since the probe refuses
every send after it.

**Anyone over a deleted message**: a DELETE is 204
(the gate's table, before any handler), a PUT 410
(Server, step 7), a GET 410, the same for the one who
wrote it, another member, and an organization admin. A
tombstone's requester is whoever deleted the message,
its writer or an organization admin, so no rule asks
whose it was. That is no oracle. Each answer goes to a
member of the parent's organization, who may read that
chat, and says only that the id was written there and
deleted, which the same member could read while it was
live. A foreign parent's id under the
caller's path holds no message, since the probe refuses
every write there, so nothing crosses an organization.

**Not latched to the write, on purpose.** The probe is
a read before the statement; the statement does not
latch the parent. A parent deleted after the probe and
before the statement leaves a message stored under a
deleted parent. That is the state "send, then delete
the parent" leaves in serial order: unreadable, 410,
either way, and the sender's 201 is what that order
answers. So no parent sibling and no composed statement
(Logic, IV; Atomicity, X: not needed).

### The answers, in order

**GET** a chat, a message, or a message's versions:
the malformed id, the fence, the policy, the parent
probe, then the selection, which the gate serves
(`servedSelection`). A chat that selects none is 204. A
message never written is 404 (`EntityNotFoundError`,
its table the chat's). A deleted message is 410 on
itself and on both version routes; a tag naming no PUT
of a live message is 404.

**PUT** a message, as `handleRequest` orders it:

| Order | Answer | Where |
|---|---|---|
| 1 | 400 | a malformed `:message-id` (`api/api.ts:618-624`) |
| 2 | 403 | a foreign path (`:707-729`); the route policy (`:730-740`) |
| 3 | 400 | bad JSON (`:921-941`) |
| 4 | 412, 400, 428 | the precondition's form (`preconditionRefusal`, `:235-311`, run at `:957-967`): both headers at once, 412; an `If-None-Match` other than `*`, or an `If-Match` that is not one strong validator, 400; neither, 428 |
| 5 | 400 | the body (the spec's `successBody`, formed with the pair, `:1090-1115`) |
| 6 | 404, 410 | the parent probe (the handler) |
| 7 | **410** | a tombstone, whoever sends and whatever the conditional: `Gone: <table>/<id>` |
| 8 | **403** | a live head whose `requester_identity_id` is not the caller, the caller no organization admin |
| 9 | 429 | the day's write budget, before the first statement runs (`api/write-budget.ts:380-395`) |
| 10 | 412, 409, 410 | the statement: a stale latch; a never-written latch refused twice; `Document is gone at …` over a tombstone a race laid after 7 |
| 11 | 201, 200 | landed: a fresh message; an edit |

**DELETE** a message: 400 and 403 as rows 1 and 2;
the precondition's form, 400 for an `If-Match` that is
not one strong validator and 412 for both headers
(`preconditionRefusal`; none is not refused, the route
being `optional`);
the gate's DELETE table, 404 for a message never
written and 204 for one already deleted, before any
handler (`api/api.ts:1062-1089`); the parent probe,
404 or 410; 403 for a member who did not write the
head and is no organization admin; 429 for a spent
day; the statement, 412 for a stale If-Match; 204.

**The 429.** Every statement is charged to its
requester's day of writes and to an organization's
(`accountsOf`, `api/write-budget.ts:283-334`): a
person's write that rings an organization charges that
organization and the person's own count, 10,000 rows a
day (`SMALL_WRITE_BUDGET`, `:51-55`); a service's
charges its own count and the organization it was made
in, whatever it writes (`:284-288`). An AI seat is a
`service` identity (`api/invitations-domain.ts:1747-1756`),
so a busy seat answering in many chats can meet 429
`too much was written today, try again tomorrow`, with
`Retry-After` (`api/api.ts:1575-1587`).

Step 8's 403 precedes every 412 because RFC 9110
§13.2.1 has a server ignore preconditions where the
request without them would fail (AGENTS.md, "Follow the
RFCs"); the assigned workbox pool's claim 403 took the
same place (`docs/superpowers/specs/assigned-workbox-pool-design.md`,
Server). Step 7 comes first for the same reason, and
closes a hole the latch alone leaves: an `If-Match`
naming the DELETE pair itself is not stale
(`isStaleLatch`), so without it anyone holding the
tombstone's ETag could write the message back. A
deleted message never comes back, whoever asks, an
organization admin included. The
instance PATCH checks the same way, tombstone first
(`api/routes.ts:5294-5312`).

### Where each refusal lives

**Whose it is, in the handler.** The judgment needs the
message's head, so it cannot live in Region B, which
refuses by form "before any read" (API.md:125-137;
`SELF_ONLY_TOKEN_ROUTES`, `api/api.ts:436-440`,
`:969-1004`), though Region B lets an organization
admin past its own self-only rule the same way
(`callerIsAdmin`, `:785-786`, `:992`). The handler
reads the head for step 7 anyway; the same read
answers step 8, with the fenced roles every handler
type is handed (`PutHandler`, `DeleteHandler`,
`api/routes.ts:698-734`): `roles.includes('admin')`,
as `requireAdmin` asks
(`api/invitations-domain.ts:167-174`). The precedent
for a handler's 403 of its own is the
notification stream's (`openNotificationStream`,
`api/routes.ts:3927-3950`). The body follows its
wording:

```
forbidden: a message is its writer's or an organization admin's
```

**A head that changes under the judgment.** An
organization admin's edit changes whose a message is,
so the head the handler judged may not be the head the
statement meets. A PUT is latched (`If-Match`), so it
is 412 over any newer head. A DELETE sent with no
`If-Match`, which the route takes, can land over an
admin's edit made after the handler's read. The
message is then deleted, the state "delete, then edit"
leaves; only the admin's answer differs, 200 where
that order answers 410, and the next read tells it.
The page sends `If-Match` on every delete. So no
second check and no composed statement (Atomicity, X:
not needed).

**The handler does not pre-judge the latch.** The
identity document and PII handlers answer a stale
latch ahead of the statement (`isStalePairLatch` and
`staleAnswerAhead`, `api/routes.ts:2678-2680`,
`:2786-2788`). `staleAnswerAhead` throws on a
never-written pair, whose answer turns on the head the
statement states (`api/message-pair.ts:822-833`), so
the chat handler leaves every latch to the statement.

**The never-written latch, at the gate.** Today only a
sibling formed through `runStateWrite` can carry it
(`SiblingCondition`, `api/message-pair.ts:1003-1013`,
`:1396-1403`; the instance create,
`api/routes.ts:3705-3752`). The gate forms a PUT's pair
itself and sets `genesis: 'client'` for an
`If-None-Match` (`api/api.ts:1107-1112`), the nil
latch. `MessagePair` already has the slot
(`neverWritten`, `api/message-pair.ts:128-130`), and the
statement already answers it (`ifMatchOf`,
`api/message-pair.ts:1753`, at `:1771-1773`;
`refusalOfRow`). This
unit adds the input that reaches it:
`WriteMessagePairInput` gains `neverWritten`, which
`formWriteMessagePair` passes on as it passes
`genesis` (`api/message-pair.ts:170-213`, `:465-467`),
and the gate sets it beside `genesis: 'client'` for
the chat message routes alone, named in one set.
API.md's "The instance create alone uses the
never-written latch" (API.md:506-508) then names both.

### The conditional

`WRITE_RESPONSE_SPECS` (`api/routes.ts:3056-3436`)
takes one per-verb entry per message route, the
membership profile's shape (`:3303-3314`): `put`
`required`, with a `successBody` that validates the
body and stamps the id; `delete`
`optional`, as every DELETE but the release is
(`api/routes.ts:3005-3008`; API.md:478). The page sends
`If-Match` on its delete, so a delete over a newer edit
is 412. `conditionalOf`, which reads that table, is in
`api/routes.ts:3441-3463`; `preconditionRefusal` judges
the form in `api/api.ts:235-311`.

### Permissions

`isPermitted` (`api/authorization.ts:203-238`) admits a
request when any row matches its path on segment
boundaries (`matchesOnSegmentBoundary`, `:61-80`), so a
row reaches every path beneath it. Today, under
`MEMBER_VERBS` (`:104-174`):

| Kind | Row | GET | PUT | DELETE |
|---|---|---|---|---|
| ideas | `/organizations/:id/ideas` (`:107`) | yes | yes | **no** |
| projects | `/organizations/:id/projects` (`:110`) | yes | yes | **no** |
| objectives | `/organizations/:id/objectives` (`:117-118`) | yes | yes | **no** |
| flows | `/organizations/:id/flows` (`:121`) | yes | yes | **no** |
| work orders | `/organizations/:id/work-orders` (`:144-145`) | yes | yes | yes |
| instances | `/organizations/:id/record-types/:tid/instances` (`:140-141`) | yes | yes | yes |

GET also rides `/organizations/:id` (`:153`). Four
rows are added, each scoped to the chat so it never
reaches the parent:

```
'/organizations/:id/ideas/:id/chat': ['DELETE'],
'/organizations/:id/projects/:id/chat': ['DELETE'],
'/organizations/:id/flows/:id/chat': ['DELETE'],
'/organizations/:id/objectives/:id/chat': ['DELETE'],
```

A row matches only a path at least as deep
(`:75`), so a member's DELETE of the idea, project,
flow, or objective itself stays 403, as today; none of
the four has a DELETE handler, so an organization
admin's stays 405. A member's DELETE of a work order
stays 405 (no handler), and of an instance stays what
it is, a tombstone.

### The bell

A chat write rings as every wired write does: its pair
carries `writeEventFor(routePattern, params,
organization, actor)` (`api/api.ts:1102-1104`), which
names the fenced organization and the actor
(`api/write-events.ts:15-34`). No new mechanism, no
polling: a page hears "read again" on its stream and
reads through the subscriptions it holds
(ARCHITECTURE.md:1624-1747).

### What a new wired route touches

- `MESSAGE_PAIR_WIRED_ROUTE_PATTERNS`
  (`api/message-pair.ts:1889-1941`): the six message
  routes. `tests/pair-write-coverage.test.ts` fails a
  write route left out.
- `WRITE_RESPONSE_SPECS` (`api/routes.ts:3056`): the
  six entries above.
- The never-written set at the gate.
- The API documentation's answer rules
  (`web-app/app/api-documentation-answers.ts`): the six
  chat collections join `PARENT_PROBED_COLLECTIONS`
  (`:280-285`; the instance one is already under
  `isUnderProbedParent`'s prefix, `:767-771`, but
  `unknownIdIsNotFound` asks the set exactly,
  `:784-790`); a message PUT may create, so it stays
  out of `PUT_NEVER_CREATES` (`:291-298`); the 403 for
  a member who did not write the message, the 410 for
  a deleted parent, and the send's 412, 409, and 410
  each need their answer. The message's 410 takes a
  line of its own: `goneOf`'s "A PUT with
  If-None-Match: * writes it again" (`:948`) is false
  of a message, which nobody writes again.
- The member tier's endpoint count
  (`tests/api-documentation-tier.test.ts:45`): 101
  becomes 137, the 36 chat endpoints each a member's.
- The API documentation's story
  (`web-app/app/api-documentation-story.ts`). Every
  endpoint needs a replay plan or a `NO_SAMPLE` entry,
  or generation throws (`noSampleOf`, `:637-648`);
  `NO_SAMPLE` holds one entry, the notification
  stream, which cannot be replayed (`:136-145`). The
  six kinds add 36 endpoints (six each: the chat GET,
  the message's GET, PUT, and DELETE, and the two
  version GETs), each replayable, so each gets a plan
  and none a `NO_SAMPLE` entry (call r): a recipe,
  written once over the six kinds, that sends a
  message under the story parent, or a listed one, in
  its setup, as the story tag is written and deleted
  (`storyTagPut`, `:2118-2141`; `setupDocumentDelete`,
  `:2142-2158`; `WRITE_RECIPES`, `:2281`). The writes
  reuse `creatingPut` and `setupDocumentDelete`. The
  reads of a message and of its versions need an entry
  each in the read planner's `RECIPES`, keyed by the
  chat collection, whose setup is the send. Ideas and
  objectives have no story document: their parent is
  filled from the organization admin's listing
  (`fillOf`), as their nested routes are today. The 36
  generated samples under
  `web-app/api-documentation/samples/` are committed
  with the routes; `tests/api-documentation-samples.test.ts`
  reads one per endpoint outside `NO_SAMPLE`.

## Client

The work order's chat alone (call j): its page is the
only one this unit draws, and a second kind's verbs
come with that kind's page, not before (premature
generalization). A new `client/work-orders-chat.ts`,
beside `work-orders-queries.ts`,
`work-orders-mutations.ts`, and
`work-orders-deletions.ts`, exported through
`client/index.ts`, in their voice
(`getWorkOrderVersions`,
`client/work-orders-queries.ts:252-260`;
`putWorkOrderClaim` and `deleteWorkOrderClaim`;
`subscribeWorkOrderChanges`,
`client/work-orders-mutations.ts:52-65`):

- `getWorkOrderChat`: `RequestContext` first, the work
  order's id, answers `HttpMessage<ChatMessageEntity>[]`
  through `ctx.GETCollection`, each part carrying its
  ETag and its requester line;
- `putWorkOrderChatMessage`: a send latches
  `'creates'`, an edit the held message (`latchFields`,
  `client/request-context.ts:104-118`); answers the
  `HttpMessage` the PUT returned;
- `deleteWorkOrderChatMessage`: latches the held
  message;
- `subscribeWorkOrderChatChanges` and
  `notifyWorkOrderChatChanges` over one
  `createSubscriptionChannel()`
  (`client/channels.ts:55-72`). Each write notifies, so
  this tab paints at once whether or not its stream is
  up; the ring reaches every channel
  (`ringSubscriptionChannels`, `:52-54`).

No verb reads a message's versions: no page calls one
in this unit, and the route stands for the API's
callers. `ChatMessageEntity` (`id`, `text`, `sent_at`,
`at`) joins `shared/types.ts` beside the server's
validator, which judges all six kinds; the page's
domain value is camelCase (`sentAt`), its writer's id
read from the message's `requester-identity-id` line.

## Page

Workbox only (decision 2). The chat is its own section
under the open work order (decision 3), inside the
panel that scrolls, outside what the box repaints.

**Where it sits.** The panel is `#work-order-box`
(`web-app/workbox/index.html:70-77`), which scrolls on
its own beside the list
(`.list-detail-from-md > .list-detail-panel`,
`web-app/app/styles/components-list-detail.css:243-252`).
Today the box paints that element whole: the page hands
it to `WorkOrderBox` (`web-app/workbox/index.ts:154`,
`:171`), whose `#paint` does `setHtml(this.#el, page)`
(`web-app/workbox/work-order-box.ts:344-350`). So the
panel gains two children: the box's own, which the box
paints, and the chat section after it, which the chat
paints.

**The split, element by element.** `this.#el` is more
than the box's paint target today, so each use is
placed:

- **Focus goes to the panel**, as today, wherever the
  box gives it to itself (`work-order-box.ts:445`,
  `:490`, `:568`) or a repaint falls back to it
  (`repaintPanel`, `web-app/app/card-picker.ts:28-39`).
  `tests/browser/workbox-box.test.ts:386` pins the
  panel's id as the focused element.
- **Whether focus is the box's** (`#mayTakeFocus`,
  `:463-468`; the `contains(document.activeElement)`
  asks at `:282`, `:481`) is asked of the box's own
  child and of the panel itself, never of the chat, so
  a person typing in the composer keeps focus through
  the box's claims and repaints.
- **Clicks are heard on the box's child**
  (`:140-142`): the box's delegate would otherwise
  catch a chat button.
- **Values are read from the box's child**
  (`collectAttributeValues`, `:503`), and
  `holdsEdits()` asks of it (`:149-153`).
- **The scroll to the top on open** (`:257-259`) moves
  the panel, as today.
- **The chat hears its own clicks** on its section.

**The chat's failed read.** Not `buildErrorState`: its
`data-retry-btn` (`web-app/app/loading-states.ts:146-163`)
is what the box's Try Again and its tests find under
`#work-order-box` (`workbox-box.test.ts:674`, `:771`,
`:1014`). The chat's first read, failed, paints a line
of its own, "The chat could not load.", with a Try
Again button carrying an attribute of the chat's own.
The line is the one row of the message list (call b5),
so the composer stays in place: a draft typed while the
read was out is kept, and a send from there lands.
A failed read after a painted one keeps what is painted
and reports the fault (`reportFault`), as the box's
refresh does (`work-order-box.ts:291-321`).

**Why a section of its own.** The box's `reload()`
returns early while `holdsEdits()` is true
(`work-order-box.ts:196-217`, commit "Keep typed values
in the box through a bell"). A chat that rode the box's
refresh would go silent exactly while a person fills in
fields. The section reads and repaints on its own
subscription, so a message from a colleague or an AI
seat arrives whatever the fields hold.

**What it follows.** The box's `opened` event
(`work-order-box.ts:93-95`): a new id opens that work
order's chat, `null` hides the section. An `opened` for
the id already shown, which the box sends for the
person's click on the open row (`:160-163`) and for a
sent-on row reopened while `#movingOn` (`:160-171`,
`#moveOn`, `:583-591`), keeps the composer and any open
edit. Every chat read reads the member map beside it,
in parallel, so a writer seated since the open still
paints: `memberName` throws on an unknown id
(`client/members-union.ts:131-141`). A read that lands
after another open paints nothing, as the box's
sequence guards its own (`:120-122`).

**What a bell repaints** (call o). The section holds a
`RingReader` (`web-app/app/ring-reader.ts`), as the
record, idea, and member panels do
(`web-app/records/record-panel.ts:121-128`;
`web-app/ideas/idea-panel.ts:129-131`):

- `holdsRead`: an in-place edit is open. An edit form
  over the held read holds the next read
  (`ring-reader.ts:1-7`; ARCHITECTURE.md:1721-1723), so
  its save names the message it was opened on. Save and
  Cancel close the edit and call `release()`, as a
  record's form does when it closes
  (`record-panel.ts:344-350`); a ring heard meanwhile
  is read then.
- `holdsPaint`: the delete dialog is open
  (`holdsOpenDialog`, `web-app/app/dialog.ts:44-48`).
  The fresh read is taken and painted when the dialog
  closes, which releases by itself (`ring-reader.ts:21-39`),
  so the confirm latches the message's newest head.
- The composer holds neither. It sits outside the
  message list, which is all a paint replaces, so its
  text, selection, and focus survive every ring.

While an edit is open the chat therefore reads nothing
new; it catches up the moment the edit closes. So the
section makes one write at a time (call t): an open
edit disables Send, whose paint would replace the edit,
and the draft in the composer stays as typed; a write
in flight disables Send, Edit, and Delete until it
answers, as the box's `#writeInFlight` holds its own
(`work-order-box.ts:394-437`). The chat's own writes
notify its channel and paint at once: a send is made
only with no edit open, and a save closes its edit;
the ring that follows paints again
(ARCHITECTURE.md:1736-1747). A ring also wakes the box
and the lists, whose reads already run on every ring
today (`subscribeWorkOrderChanges`, `index.ts:232-239`).

An open edit also disables Edit and Delete on every
other row (call b2): a second edit would drop the
first one's typed text unasked, and a row deleted
elsewhere would stay shown until the edit closed,
since the edit holds reads.

"Paint at once" shows the write's own answer (call
b1). The section takes a 201's or a 200's message into
its held read and drops a 204's, so the paint after a
write shows what the server stored and the next write
latches it, with no older text shown meanwhile and no
412 from a stale latch. A read sent before a write's
answer may be older than it: the section drops that
read and reads again.

**A message** shows:

- the name of whoever wrote its current text, the
  head's requester, through the member map
  (`memberName`, `client/members-union.ts:129-149`),
  which names the accepted and the removed seats: a
  person's name, "Member without PII" for removed PII
  or PII the reader may not read, an AI seat's or a
  service's name, "Former member"
  (`FORMER_MEMBER_NAME`, `shared/types.ts:890`) for a
  removed seat; a message an organization admin
  rewrote names the organization admin. A writer whose
  seat is in neither, invited again after a removal,
  has no name there (TODO.md, "A removed member
  invited again leaves their chat messages unnamed");
- its time as the History tab shows a transition's,
  relative ("2h ago", `#relativeTime`,
  `web-app/app/presenters/workbox-detail.ts:679-690`),
  from `sent_at`;
- "edited" where `at` differs from `sent_at`;
- its text, rendered as Markdown ("Markdown,
  rendered", below);
- Edit and Delete on the messages I wrote, and on
  every message when I am an organization admin
  (my claims projected for the organization, as the
  record panel's `heldRoles` does,
  `web-app/records/record-panel.ts:188-194`).

Messages are ordered by `sent_at`, then id, oldest at
the top, the composer below. Empty: "No messages yet."
(DESIGN-SYSTEM.md:388-394).

**Markdown, rendered** (decision 6). One adapter, a new
`web-app/app/markdown.ts`, is the library's only
importer. It exports one function, Markdown text in and
`SafeHtml` out, and the presenter interpolates what it
returns. Every dependency gets an adapter (the
scripture, "On the Sin of Coupling"), and this is the
first third-party code the browser runs: no file under
`web-app/`, `client/`, or `shared/` names an `npm:`
package today.

- **The library** is `micromark` 4.0.3 with
  `micromark-extension-gfm-table` 2.1.2,
  `micromark-extension-gfm-strikethrough` 2.1.0, and
  `micromark-extension-gfm-autolink-literal` 2.1.0:
  four exact pins in `deno.json`, 32 packages in
  `deno.lock` with what they depend on, each held to
  its integrity hash by `--frozen`. Bundled as the
  build bundles (`deno bundle --platform browser
  --minify --keep-names`, `bin/build-lib:31-40`) they
  are 66 modules, 70.6 kB, 20.7 kB gzipped, with no
  `node:` import. `--code-splitting` leaves them to the
  pages that import the adapter, and `deno compile
  --exclude-unused-npm` (`bin/build:167`) leaves out
  what the server never imports.
- **It renders** CommonMark whole, and GFM's tables,
  strikethrough, and bare-URL links. A task-list box
  shows as typed. A footnote is not rendered: its mark
  shows as typed, except that a note of one bare URL
  (`[^1]: https://…`) is a CommonMark link definition,
  so its mark becomes a link and its note line is
  consumed.
- **A character reference shows as typed.** The adapter
  disables the `characterReference` construct beside
  the image's. Left on, `&#x202E;`, `&rlm;`, and
  `&#8203;` render the directional and invisible
  characters the text rule refuses, in text and in a
  link's text (run at these versions), which would
  undo the rule (Security, II). So `&copy;` and `&amp;`
  show as typed too: a person types the character
  itself, and a bare `&` or `<` needs no escape. It
  also leaves uncalled the browser build of
  `decode-named-character-reference`, which decodes
  through a detached element's `innerHTML`. TODO.md's
  "A chat message takes as much of Unicode as is safe"
  loosens this, and the text rule with it.
- **Raw HTML shows as text.** micromark escapes it
  unless `allowDangerousHtml` is set, and the adapter
  never sets it.
- **A link keeps only a safe target.** micromark's own
  list stays: `http`, `https`, `irc`, `ircs`, `mailto`,
  `xmpp`, and relative targets; a `javascript:`
  or `data:` target renders `href=""`, inline or by
  reference. The adapter never sets
  `allowDangerousProtocol`.
- **An image shows as its link.** The adapter disables
  the image construct (`disable: { null:
  ['labelStartImage'] }`), so `![alt](url)` renders `!`
  and a link named `alt`. A remote image is a tracker
  (Security, II), and the content policy blocks one
  anyway (`img-src 'self' data:`,
  `server/http-server.ts:95-101`).

Each was run at those versions. The adapter's
`trusted()` (`web-app/app/safe-html.ts:13-15`) is the
one place the library's string becomes `SafeHtml`, and
the content policy's `script-src 'self'` stands behind
it.

**A link opens in a new tab** (call w). The library's
anchors carry no `target` and no `rel`, and the adapter
does not rewrite its HTML. The section, which hears its
own clicks, prevents a click on a link inside a message
and opens it with `window.open(href, '_blank',
'noopener,noreferrer')`; a link with an empty target
does nothing. So no link navigates the page away from a
draft, and the page it opens gets no handle on this one
and no referrer.

**A line break shows** (call v). A single line break in
a paragraph is CommonMark's soft break, which micromark
emits as a line feed. The message's stylesheet shows it
as a break, `white-space: pre-line` on a message's
paragraphs, as people type in chat and as GitHub shows
a comment's. Two typed lines read as two lines; a blank
line still parts two paragraphs. Two limits, each read
from the library's output at these versions:

- A hard break (two trailing blanks, or a backslash)
  renders `<br />` and then a line feed, which
  `pre-line` would show as two breaks. A `br` inside a
  message's paragraph is therefore not displayed, and
  the line feed after it is the break.
- The rule is the paragraph's alone. micromark writes a
  line feed around a list item's nested blocks
  (`<li>\n<p>`, `</ul>\n</li>`), which `pre-line` on an
  item would show as blank lines. So a soft break in a
  tight list item reads as a space, as CommonMark has
  it.

**The Workbox's budget.** `measurements/budgets.json:68`
holds the Workbox to a median 58 ms ready under
`./bin/measure --check`, and the page gains about
70 kB of script. The builder measures before and after
with a static import. If the median breaks the budget,
the section loads the adapter by a dynamic import at
its first open, which `--code-splitting` makes a chunk
of its own. This unit does not raise the budget.

**Styles.** New classes in `pages-workbox.css` for what
a message's Markdown emits: paragraphs, headings sized
as text and not as the page's, lists, block quotes,
`pre` and `code` in the monospace token, tables, rules,
`del`, and links, each from the design tokens. A wide
table or code line scrolls inside its message, never
the panel. A cell's `align` is an attribute the library
emits, not a style.

**Send.** The composer is a `textarea` of Markdown
source and a Send button, disabled while the text is
blank; no toolbar and no preview. It holds one minted
id per draft and keeps it through every retry, until
The model's refused-send rule mints the next: after a 201, after a read that
finds the id, or after a 410. The body is the text as
typed, which the server stores as sent, with `sent_at`
and `at` both the sender's `nowUtc()`
(`shared/types.ts:375`). A 201 clears the composer
when its text still equals what was sent, and
otherwise keeps the revision as a new draft. A refused
send keeps the draft and says why (`reportFault`,
`refusalSentenceOf`, `web-app/app/error-helpers.ts`).

**Edit** opens the message in place, its Markdown
source in a `textarea`, with Save and Cancel. Save
sends the text with the version's `sent_at` and a new
`at`, latched on the message it was opened on. A Save
on the text of the message the edit is latched on
sends nothing and closes the edit as Cancel does
(call b8). A 412 (someone who may write it did so
since: me in another tab, or, to an organization
admin, its writer or another organization admin) says
"this changed since you opened it", as `reportFault`
tells a 412, and keeps the edit open with its text.
The held read cannot bring the newer head, since
`release()` reads nothing while the edit holds it
(`ring-reader.ts:55-59`), so the save's own refusal
reads that message again and latches the open edit on
the head it finds, as the record form's save does
(`web-app/records/record-panel.ts:776-812`); the next
Save then lands. The 412 rings the section's reader
too (call b6), so an edit cancelled after it reads
the newer head. A 200 closes the edit when its text
still equals what was sent, and otherwise keeps it
open with the text as typed, latched on the answer
(call b3), as a send keeps a revision. A 403 (an
organization admin rewrote my message since, so it is
no longer mine) and a 410 (deleted since, by me in
another tab or by an organization admin) tell the
refusal and keep the edit open with its text, which
is typed input. No Save of it can land, so Save is
disabled. The refusal rings the section's reader, so
a read is owed whether or not a ring was heard:
`release()` reads only what is owed
(`ring-reader.ts:55-59`). Cancel closes the edit, and
that read paints what the chat now holds.

The edit's `textarea` is given its text so that a
leading line feed survives: HTML drops one after the
opening tag, and an edit that opened without it would
read as a draft.

**Delete** asks first, by the page's confirm pattern: a
button carrying `data-dialog-open`, a native `<dialog>`
with Cancel and a `btn-destructive` Delete, routed
through `handleDialogClick` (DESIGN-SYSTEM.md:86-97;
the record instance's, `web-app/records/index.html:57-80`,
`web-app/app/presenters/record-detail.ts:230-240`,
`web-app/records/record-panel.ts:446-468`). The dialog
is drawn in the chat section, outside its message
list, so `holdsOpenDialog` sees it. Its words: "Delete
message?" and "This removes the message and its edits
from the chat." A confirm refused 403 (an organization
admin rewrote my message since) or 412 (it was edited
since) tells the refusal and paints the fresh read; the
person may ask again. A message already deleted
answers 204 and is simply gone.

**Focus after the chat's own gestures** (call b4). A
gesture's paint may remove or disable the control that
held focus. Focus then moves within the section and
never falls to the page: after a send, landed or
refused, to the composer; after an edit closes, to
that row's Edit, or to the composer where the row
offers none; after a save refused or kept open on a
revision, to Save, or to the edit's text where Save is
disabled; after a confirmed delete, to the composer.
Focus that was outside the section when the gesture
began is never moved, and a ring's paint moves none.

**A draft is typed input, like a field value** (call
p). A draft is a non-empty composer, or an open edit
whose text differs from its message. The rule for each
move:

- **The picker's arrow keys** (`holdsInput`,
  `index.ts:193`; `card-picker.ts:255-257`): a held
  draft holds the pick, as typed values do; focus
  alone moves.
- **`keepOneOpen`** (`index.ts:643-666`), after a pill,
  a search, a refresh, or a release: it keeps the box
  on typed values only when no release took the row,
  `!released && box.holdsEdits()` (`:655`), since a
  release drops typed field values anyway. A draft
  belongs to no claim, so a held draft keeps the box
  even after a release.
- **A send-on** (`openAfterSendOn`, `:685-695`): with a
  draft held the page does not open the next work
  order; it reopens the one just sent on, which reads
  afresh at its new step, and the box stays there
  until the person moves it. The reopen is the
  person's, as the open of the next one is, so the
  address keeps naming the work order the box shows
  (call b7).
- **A failed lists read after a send-on**
  (`closeAfterSendOn`, `:698-703`, which closes the box
  through `closeSentOn`, `:706-709`): with a draft held
  the page reopens the sent-on work order instead of
  closing the box.
- **An `opened` for the id already shown** keeps the
  composer and any open edit (What it follows).
- **The exceptions are the person's own two moves.** A
  click on another row opens it and drops the draft, as
  it drops typed field values today (`index.ts:194-197`,
  `work-order-box.ts:160-171`). Creating a work order
  opens the new one (`box.openNew`, `index.ts:886`) and
  drops it the same way.

**A message's earlier versions** are read at the API in
this unit; the page shows the "edited" mark alone
(call q).

**Sketch:**

```
Lead to Close                              Claim
[Work order 3fQ…] [Data Capture]
Review   History
  Amount  [ 12,000    ]
  [Send to Review]
─────────────────────────────────────────────────
Chat
Lisa Chen · 2h ago
  Can you confirm the amount?
Claude · 1h ago · edited
  Amount confirmed against the
  signed quote: 12,000.
Tony Stark · just now                Edit Delete
  Thanks, sending it on.
┌───────────────────────────────────────────────┐
│ Write a message…                              │
└───────────────────────────────────────────────┘
                                          [Send]
```

## Seed

None (call m). The mock seed lands no chat message, so
`EXPECTED_MESSAGE_PAIR_COUNT` (2585,
`tests/mock-data-pairs.test.ts:181`) and API.md's count
(API.md:1163) stand. Tests, the documentation's story,
and the walk write their own. A seeded chat would be
unbidden helper code: no pin needs one, and every
seeded pair is a count to keep.

## Goals

- A chat at every work order, record instance, idea,
  project, flow, and objective, at the API.
- A message is Markdown, rendered: a list, a table, or
  code that a person or an AI seat writes shows as one.
- Send by any member; edit and delete by the one who
  wrote the message, or by an organization admin, who
  can put any chat right; each a document write the
  ledger keeps as versions.
- A deleted message never comes back.
- The Workbox shows the open work order's chat, live,
  while fields and a draft hold what was typed.
- An AI seat's message names the seat, with no field
  of its own.

## Non-goals

- Attachments.
- A Markdown toolbar, a preview, or syntax colouring in
  code blocks.
- Images, task-list boxes, and footnotes in a message.
- Markdown anywhere but a chat message.
- Short references to the product's own documents, as
  GitHub's `#12` names a pull request. The library
  takes them: a syntax extension of some fifty lines,
  run at these versions, turned `#name` into a link and
  left headings, code, links, and `a#b` alone (its
  token names must not be micromark's own, `reference`
  among them). What is left is the design: an
  identifier is sixteen random bytes
  (`generateIdentifier`, `shared/identifier.ts:81`),
  not a short number, so what a person types after the
  `#`, and how it names its kind, is a unit of its own
  (TODO.md, "A chat message names a document by a
  short reference").
- Search over chat text (`api/organization-search.ts`).
- Unread counts or marks.
- Pagination: no collection has it.
- A mark on the page naming who first wrote a message
  an organization admin rewrote: `versions/` holds it.
- A chat section on the other five kinds' pages
  ("Processes" adds the record panel's), and client
  verbs for them.
- A page view of a message's earlier versions, and a
  client verb to read them.
- Hiding one version of a message.
- Physical erasure of a message's bytes (TODO.md's
  "Physical PII erasure").
- Typing indicators.
- A chat on people or structure: identities,
  organizations, memberships, invitations, AI agents,
  services, record types, record attributes.

## Anti-goals

- Polling.
- A count or a last message stored on the parent: the
  chat is derived from its own heads (a cache).
- A client-side store of messages beyond the page's
  last read.
- Words shown under the name of someone who did not
  write them.
- An organization admin refused a write that would put
  a chat right, a deleted message's return excepted.
- A chat that goes silent while fields hold edits.
- A draft lost to a bell, a list refresh, a release, a
  send-on, or any other move the page makes.
- A deleted message that returns.
- A shared chat component for pages that do not exist:
  the Workbox section is the first instance and is not
  generalized (IX).
- An optional `edited_at`, or any null.
- Raw HTML from a message reaching the page, or a
  remote image loaded by reading a chat.
- A second importer of the Markdown library: the
  adapter is the only one.
- A link in a message that navigates the page away
  from a draft.

## Approaches

1. **Child documents (chosen).** A message is a PUT
   document at `…/:id/chat/:message-id`, its id minted
   by the client. Edit and delete are the document
   verbs; versions are the versions routes every
   document has (Uniformity, III; Immutability, VI); a
   resend is a 412 that stores nothing (VII). Costs a
   parent probe, a writer check, and one input to the
   gate's pair.
2. **POST pairs at an operation path `…/:id/chat/`**,
   name `''`. Append-only: an edit or a delete needs a
   fold shape the plane does not have, a resend lands
   a duplicate, and reading the chat needs a new
   selection kind, since the history read drops POSTs
   (`api/head-reads.ts:157-184`).
3. **A POST at the parent itself**, the TODO's literal
   wording. The parent's (path, name) already holds its
   create POST (`api/routes.ts:4785-4787`), so the
   creation reads as the chat's first message, and
   every objection to 2 holds as well.

Three smaller forks:

- **A library behind one adapter, not a renderer of
  our own** (decision 6). `micromark` renders
  CommonMark whole and is safe by default, for about
  three commits; its cost is the first third-party
  code in the browser, 32 packages in the lock. A
  renderer of our own for a stated subset needs no
  dependency and builds `SafeHtml` by construction,
  for about seven commits, and drifts from the spec in
  lists and nesting. A whole CommonMark renderer of
  our own, pinned to the spec's 652 examples, is a
  unit by itself. The scripture has every dependency
  behind an adapter, and `npm:postgres` is the
  precedent for taking a standard's implementation
  over writing one.

- **A section, not a third tab** (decision 3). A tab
  would hide the chat behind Review while a person
  fills in fields, the moment the chat matters.
- **The sender's `sent_at`, not a first-sent time the
  server joins.** A `joined` reader exists
  (`Reader`, `api/served-response.ts:58-67`;
  `identityKindJoin`, `api/invitations-domain.ts:623`;
  `identityPiiJoin`, `api/routes.ts:3955`) and could
  serve the first version's `response_at` beside each
  head. Decision 4 rejects it: the server adds and
  derives no time.

## Verification

Layer 1. Every pin below is red before its change.

1. One table-driven API test over all six kinds
   (pattern: `tests/api-entity-history-routes.test.ts`,
   `tests/api-work-order-history.test.ts`):
   - a send is 201, and the chat GET serves it with its
     `requester-identity-id`;
   - the same send again is 412, and nothing is stored;
   - its writer's edit is 200, and `versions/` lists
     both PUTs, oldest first; `versions/:etag` serves
     the first;
   - a member who did not write the message is 403 on
     PUT and on DELETE, and nothing is stored;
   - an organization admin who did not write it edits
     it, 200: the chat GET then serves it with the
     admin's `requester-identity-id`, `versions/` lists
     both PUTs each with its own requester, and its
     first writer's PUT and DELETE are 403;
   - an organization admin deletes a member's message,
     204;
   - a PUT with neither precondition is 428;
   - after its writer's delete (204): the message, its
     `versions/`, and `versions/:etag` are 410; the
     chat omits it; a second DELETE is 204 and stores
     nothing;
   - over the tombstone, a send and an `If-Match`
     naming the tombstone's ETag are each 410
     `Gone: <table>/<id>`, from its writer, another
     member, and an organization admin alike; a DELETE
     is 204 and a GET 410;
   - a parent never written, and another organization's
     parent id under my path, are 404 on every route
     but a DELETE, where the gate's table answers 404
     for a message never written;
   - a deleted parent (five kinds: a work order cannot
     be deleted) is 410 on the chat GET, on a send, and
     on the DELETE of a live message sent before the
     parent's delete; under it a DELETE of a message
     never written is 404 and of one already deleted
     204;
   - a complete work order's chat takes a send, 201;
   - a chat with no message is 204;
   - another organization's path is 403
     (`tests/api-organization-isolation.test.ts`).
2. A member's DELETE of an idea, a project, a flow,
   and an objective is still 403, and a member's DELETE
   in each one's chat is admitted
   (`tests/authorization.test.ts`).
3. The validator: a missing key, an extra key, an empty
   or blank `text`, a `text` of a lone ZWJ or of
   U+3164 alone, a `text` of 3,001 code points, and
   a `sent_at` or `at` not six-digit zulu are 400; so is
   a `text` holding, anywhere in it, a CRLF, a
   zero-width space, a soft hyphen, U+FEFF, LRM, an
   Arabic mark U+0600, a subdivision flag, or a line
   separator. A tab, a line feed, ZWJ in an emoji
   sequence, non-Latin text, raw HTML, and 3,000 code
   points pass, and the text is stored as sent, its
   leading and trailing blanks included. A malformed
   `:message-id` is 400; so is an `If-Match` that is not
   one strong validator, and both headers at once are
   412.
4. A chat write rings the fenced organization
   (`tests/api-notifications.test.ts`); a spent day is
   429 on a chat send.
5. Every chat write route is pair-wired
   (`tests/pair-write-coverage.test.ts`, unchanged; it
   fails until the patterns are added).
6. The client verbs: each sends the path, the latch,
   and the body the API takes, and each write notifies
   the chat channel (pattern:
   `tests/adapters-record-instances.test.ts`, with
   `tests/fixtures/recording-fetch.ts`).
7. The presenter (pattern:
   `tests/presenter-workbox-detail.test.ts`): a text of
   `<script>` renders escaped and one of `**bold**`
   renders bold; an AI seat's message
   names the seat; a former member's reads "Former
   member"; "edited" shows where `at` differs from
   `sent_at` and not otherwise; Edit and Delete appear
   on my messages alone for a member, and on every
   message for an organization admin; a message an
   organization admin rewrote names the admin; the
   empty chat reads "No
   messages yet."; order is by `sent_at`, then id; the
   failed read carries no `data-retry-btn`; an edit of
   a text that starts with a line feed is painted so
   that the line feed survives.
8. The API documentation: `./bin/test api-docs` holds
   the chat routes and their answers, and generation
   plans all 36 chat endpoints with no `NO_SAMPLE`
   entry (`tests/api-documentation-story.test.ts`,
   `tests/api-documentation-replay.test.ts`), and each
   has its committed sample
   (`tests/api-documentation-samples.test.ts`).
9. The Markdown adapter, a new `tests/markdown.test.ts`:
   `<script>`, an `<img onerror>`, and an HTML comment
   render escaped; a `javascript:` and a `data:` target
   render an empty `href`, inline and by reference; an
   `https`, a `mailto`, and a relative target keep
   theirs; an image renders no `img`; a table,
   strikethrough, and a bare URL render; a task-list
   box and a character reference (`&copy;`, `&#x202E;`)
   show as typed; the result is `SafeHtml`. And an
   import-graph pin (pattern:
   `tests/client-import-graph.test.ts`): no file under
   `api/`, `client/`, `server/`, `shared/`, or
   `web-app/` but the adapter names the library, in any
   spelling of the specifier. The browser bundle reaches
   `api/` too (`api/authorization.ts`,
   `api/provider-models.ts`), so the walk reads every
   product root, not the browser's three.

Layer 2 (`./bin/test browser`), a new
`tests/browser/workbox-chat.test.ts`, patterned on
`tests/browser/workbox-box.test.ts`,
`tests/browser/live-updates.test.ts`, and
`tests/browser/two-jars.test.ts` for the second
identity:

- with a work order open, typed field values, and a
  chat draft, a message another member sends through
  the API appears, and the field values and the draft
  are unchanged, focus and selection included;
- send, edit (the mark appears), and delete through
  the confirm, each painted at once; Send is disabled
  while an edit is open, and the composer's draft is
  unchanged when the edit closes;
- an edit saved over a newer version from another tab
  is told, stays open with its text, and lands on the
  next Save;
- signed in as an organization admin, another member's
  message carries Edit and Delete; an edit saved shows
  the new text under the admin's name, marked "edited",
  and that member's own page then shows it with
  neither button;
- a ring while an edit is open leaves the edit's text,
  and the new message shows once the edit closes;
- a list refresh, a release of the open row, and a
  send-on each keep the box and the draft;
- a resend after a lost answer (the composer's id
  already stored) clears the composer and stores one
  message;
- two typed lines show as two lines, and two paragraphs
  show no blank line beyond their margin;
- a link in a message opens in a new tab and the draft
  stays; an image in a message loads nothing;
- a hard break shows one break, not two, and a soft
  break in a tight list item adds no line;
- an edit refused 403 or 410 keeps its text with Save
  disabled, and Cancel paints the chat as it now is;
- a send refused 403, its message rewritten by an
  organization admin after a lost answer, is not
  refused again: the composer takes a new id.

Before the unit rests, `./bin/measure --check` holds the
Workbox's budget (The Workbox's budget, above); it is
no part of `./bin/test validate`.

The walk, TEST-PLAN.md `## F2. Workbox`, a new
`### Workbox — Chat` after the Personal inbox cases,
in that file's form:

- **WB37 — The chat follows the box.** Open a work
  order. PASS: under it a Chat section reads "No
  messages yet." and offers a box and Send. Open
  another. PASS: its own chat shows. Empty the box.
  PASS: no chat shows.
- **WB38 — Send.** Type two lines and press Send.
  PASS: the message shows at once with my name, "just
  now", and both lines; the composer empties.
- **WB39 — Edit and delete my own.** As a member, edit
  my message and save. PASS: the new text and
  "edited". Delete it and confirm. PASS: it is gone;
  another member's message carries neither button.
- **WB40 — Live, while I type.** Type a value in a
  field and a draft in the chat, then have another
  member send a message to this work order. PASS: it
  appears; the value and the draft are as typed. On an
  organization admin's page it reads the sender's
  name; on a plain member's page, "Member without
  PII", since a plain member may not read another
  person's personal details.
- **WB41 — Who wrote it.** A message sent under an AI
  seat's token, and one from a member since removed.
  PASS: the seat's name; "Former member".
- **WB42 — An organization admin puts a chat right.**
  As an organization admin, edit a member's message
  and save. PASS: the new text under my name, with
  "edited"; on that member's page it reads "Member
  without PII", since a plain member may not read my
  personal details. Delete another member's message
  and confirm. PASS: it is gone.
- **WB43 — Markdown renders.** Send a message holding
  `**bold**`, a two-item list, a table, a link, and
  `<b>x</b>`. PASS: bold text, a list, a table, and a
  link that opens in a new tab; `<b>x</b>` shows as
  typed.

F2's count in `## Summary` grows by seven, and the total
with it. The chat routes on the other five kinds are
API-only this unit, covered by pin 1 as the flow tags
are by their suite (TEST-PLAN.md:4650-4660).

## Documents this unit changes

- API.md: the chat routes, their answers in order, and
  the parent probe, under `## Compositions worth
  knowing`; the never-written sentence (`:506-508`) and
  the 410 rung (`:352-362`) name the chat send; and a
  403 rung, new to the status ladder (`:306-380`, which
  has none today), for a handler's refusal of a write
  that is not the caller's.
- ARCHITECTURE.md: a paragraph on chats under
  `## Work orders` or beside `## Records`: a message is
  its parent's child document, named for whoever wrote
  its current text, written over by that one or an
  organization admin, never-written; and a line in
  `## How a change reaches a page` for the chat
  section's own channel and its held read and paint;
  and the Markdown adapter among the seams it names.
- SCHEMA.md `## PII removal is a tombstone`: a deleted
  message is a tombstone too, its bytes kept, and its
  superseded pairs readable by `fa_api` (the fence
  hides only `pii` and `profile`, `:292-299`).
- AGENTS.md: the dependency paragraph names the
  browser's four pins beside `npm:postgres`, and
  `web-app/app/markdown.ts` as their one importer.
- TEST-PLAN.md: WB37–WB43, the Summary counts, and an
  API-only note.
- DESIGN-SYSTEM.md: nothing. The chat's classes are
  one page's (`pages-workbox.css`, the "One page" row,
  `:419-431`); the confirm is the dialog pattern
  already named.
- The generated API documentation
  (`./bin/test api-docs`), its story's 36 replay
  plans (`web-app/app/api-documentation-story.ts`), and
  their 36 committed samples
  (`web-app/api-documentation/samples/`).

## TODO.md

By the close protocol (TODO.md:5338-5344) the "Chats"
bullet (`:106-122`) goes at ship. Then:

- "Processes" (`:136-137`): "Each record and work order
  carries a chat (consumes "Chats")" becomes: the
  record panel's chat section, and its client verbs,
  are this item's to add, over the routes "Chats"
  shipped; a work order's already shows in the
  Workbox.
- "Headless AI worker" (`:192`, `:207`): the chat it
  assembles is `…/work-orders/:id/chat/`, read under the
  seat's service token, and its replies are sends; it
  consumes "Processes" alone.
- `## Sequencing` (`:5322-5324`): "Chats → Processes"
  and "Chats and Processes → Headless AI worker" go;
  "Processes → Headless AI worker" stays.

One gap is left on purpose and is proposed as an entry
for the operator to accept (call s):

- **A deleted chat message hides from the API login.**
  A deleted message's versions answer 410, but its
  pairs stay readable to `fa_api`, which the fence
  denies only for removed PII and profiles
  (SCHEMA.md:292-299). Chat text may hold what a person
  meant to retract. Oracle: after a message's DELETE,
  `fa_api` selects none of its PUT pairs; the
  tombstone stays visible. Rank proposed `1L · II · C1`.

Two entries are already in TODO.md, added on this
branch at the operator's word on 2026-12-18: "A chat
message names a document by a short reference", in
`## Next`, and "A chat message takes as much of Unicode
as is safe", in `## Eventually`, each with its line in
`## Sequencing`, "Chats →" it. Those lines go when
"Chats" ships; the entries stay.

## Left to the builder

- Names: the route builder, the body validator and its
  text rule, the never-written route set, the
  presenter, the section's class and its retry
  attribute, the 404 table the message miss names.
- Whether the route builder serves record instances
  through a second entry or they are written by hand
  beside their siblings.
- Whether `#relativeTime` is lifted to a function both
  presenters call, or the chat presenter calls the
  box's.
- The adapter's function name, and the stylesheet's
  selectors for a message's Markdown and its line
  breaks.
- How `WorkOrderBox` takes the panel and its child:
  two constructor arguments, or the child found in the
  panel.
- Whether the chat GET's documentation sample shows a
  message, by a setup that sends one, or the empty
  204 the read planner gives a collection with no
  setup.
- Commit order, within: a red Layer 1 pin before each
  change of behaviour; the gate's never-written input
  and the routes first; the documentation's story with
  the routes it plans; the client before the page.

## Size

One spec, one plan: about eighteen commits, the
documentation's 36 replay plans and the Markdown
adapter among them. The TODO entry's `C2` stands.
