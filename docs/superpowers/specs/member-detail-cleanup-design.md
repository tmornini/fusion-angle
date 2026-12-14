# The member detail page holds what it edits

- Date: 2026-12-12
- Status: approved by the operator, 2026-12-13
- Worktree: `.worktrees/member-detail-cleanup`, branch `member-detail-cleanup`
- Base: `master` at `9644760db`
- Lands: on the operator's word, second of three, after
  `seat-needs-acceptance`. It needs nothing from it.
- Item: TODO.md "`buildShell` and the action-button builders are
  byte-identical"; part of "Unify the three member kinds"
- Ships: one member detail chrome; AI and service saves that latch the read
  they came from; dead AI and roster code gone; one false comment corrected
- Defers: to `seat-names-its-member`, the service facet and "Roster map mints
  `{ deleted: true }`…". No wire or storage change here.

## Problem

1. **A lost update.** `saveAIMember` (`web-app/members/detail.ts:702`) and
   `saveServiceMember` (`:759`) read the document again at save time (`:712`,
   `:779`) and latch that read, so `If-Match` names whatever is newest. The
   draft holds every field. Two organization admins open one AI; the second
   save erases the first and toasts success. The human save latches the read
   the page was formed from (`profileLatch`, `:647`; `client/members.ts:224`).
   TEST-PLAN G41 already promises that for an AI.
2. **Three copies.** `buildShell` (36 lines), `buildReadonlyActionButtons`
   (14) and `buildEditableActionButtons` (20) hash the same in `human-`, `ai-`
   and `service-member-detail.ts`.
3. **Dead code**, 200 lines, reached only by tests: `api/derive-members.ts`
   (61), `validateAIMemberEntity` and `validateAiMemberDocumentBody` with
   their key lists (`api/validators.ts:776-863`), `postAiMemberDocumentOp`
   (`api/routes.ts:2632-2655`) and its twin `postMemberDocumentOp`
   (`:2604-2630`). A grep of the whole tree finds tests alone; no wiring row
   names them (`api/routes.ts:393-593`), `api/` has no barrel, and the seed
   writes through `postAiAgentDocumentOp` (`api/mock-data.ts:1037`).
4. **A false comment.** `shared/types.ts:737-738` calls an AI agent "not a
   member, not an identity. Agents do not log in." Its id is a `service`
   identity's, its accepted membership makes it a member, and it may sign in
   by client credentials.
5. **A needless read.** The page lists every accepted seat to find the last
   organization admin (`detail.ts:263`, `:356`), on load and on each bell. No
   AI or service can be one: the create refuses it (`api/validators.ts:1915`,
   `:1943`), and so does the item PUT (`api/invitations-domain.ts:1777`).

## Decisions

Each is our call; the operator approved the scope.

1. `getAIMember` answers `AIMemberDetail`, `{ kind, member, document }`, and
   `getServiceMember` its twin. `document` is the `HttpMessage` the member was
   built from. The page state carries it in both modes.
2. **The held-message rule.** The shown values and the held message are one
   read, and a draft is formed from that read. In edit mode only the page's
   own save replaces the message: its answer, then its reload. A bell's
   refresh does so in read mode alone; `reduceRefresh` (`:314`) already keeps
   the whole state during an edit, so only the save's pre-read broke the rule.
3. A save sends the draft and the held `document`, with no pre-read and no
   merge: each draft names every field its gate accepts, so
   `aiMemberPatchFromDraft` tightens from `Partial<AIMemberDraft>`
   (`ai-member-detail.ts:66`) to `AIMemberDraft`. Then it follows the human
   save. The PUT's answer becomes the held document at once, in either mode,
   as `reduceProfileSave` does (`:327`): the member is rebuilt from it with
   the `membership` already held, and the draft stays. So a retry after a
   failed reload replaces the page's own head. The page then reloads and
   leaves edit mode.
4. The reload takes its ticket after the PUT answers, under the human reload's
   guard (`:677-697`). It therefore reads the saved head or a newer one, and
   once it lands, no read sent before it can replace it. A refresh sent while
   the PUT is in flight may land an older document before the reload does, but
   only where the page has already left edit mode, and the reload replaces it.
5. On 412 the page does what the human save does: toast "Failed to save AI
   member: If-Match does not match…", stay in edit mode, and keep the draft.
6. Today Cancel after a refused human save restores the superseded member and
   its stale latch, so the next save refuses too, until a bell or a reload
   ("API retries, unified" names it). AI and service saves would inherit that.
   So all three kinds take the project panel's `stale` flag
   (`web-app/projects/project-panel.ts:99-101`):
   - Set while the form is open: by a refresh the form ignored, sent after the
     last read to land, and by a save that fails at any of its requests.
   - Read by Cancel and Escape: when set, they clear it and read again, as
     `:369-372` does. A reload that lands clears it too, as `:661` does.
   - A save that fails after Cancel finds the page in read mode, where no
     later Cancel will look. It reads again at once and sets nothing.
7. `getAIMemberEntity` and `getServiceMemberEntity` lose their last product
   caller, and go. So does `postMemberDocumentOp`, which the survey missed.
8. The admin-seat read is **in**. One exported loader, given the context and
   the id, serves `init` and `refresh`. It answers the read with the admin
   seat ids: the seats for a human, an empty list, unread, for an AI or a
   service. `seatRemovalOf` over an empty list answers `removable: true`,
   which is right for both. For an absent member it answers null and reads no
   seats: `init` redirects as today, and `refresh` keeps the state and the
   `removal` it holds.
9. The service facet is **out**. `getServiceFacet`
   (`client/identities.ts:155`) always answers unnamed. A fix here would probe
   `ai-agents/`, then `services/`, per row; unit 3's membership read answers
   the name and would delete it. Its false comment (`:150-153`) waits too.

## Approaches

How the held message reaches the save:
- **A, chosen: a detail value beside the member**, as `HumanMemberDetail` is.
  Only `detail.ts` calls either getter. Cost: one more type each.
- B: a `document` on `AIMember` and `ServiceMember`, as `membership` is. One
  object, but every roster build must then supply one, and unit 3 builds
  rosters from membership reads, which have none.
- C: the page also calls `getAIMemberEntity` on load. No type changes, but
  values and latch are two reads, and a write between them is lost again.

What follows the PUT's answer:
- **A, chosen: the human save's reload.** One read more than the answer needs.
- B: no reload, since the answer is the new head. But the document PUT lands
  (200) on an AI or service whose membership was removed during the edit,
  while the getter answers 404: the page would toast plain success where today
  the reload says "Failed to reload AI member".

Where the shared chrome lives:
- **A, chosen:** `presenters/member-detail-chrome.ts`, taking `SeatRemoval`,
  `seatRemovalOf` and `buildRemoveAffordance` too, which the buttons need.
- B: export the human's copies. Less to move; two pages import from a third.

## Non-goals

- No merge, notice or automatic retry on 412; that is "API retries, unified".
- A second Save pressed before the first answers is refused with a toast. The
  human save does that today; an AI or service save now does too.
- `buildIdentityLink` and `buildReadonlyDescription` stay two copies each, and
  `AIMemberEntity` and `AIAgentEntity` two names.

## Verification

Red first, each at the lowest layer that sees its fault. The save and Cancel
are page code, so Layer 2 sees them, in a new
`tests/browser/member-save-conflict.test.ts`:
- 'an AI save from a superseded read is refused and stores nothing', and the
  service twin. Red: both land today.
- 'Cancel after a refused save shows what is stored, and the next save lands',
  for all three kinds, the other person's write made inside
  `origin.withBellMuted` (`tests/browser/fixtures.ts:107`). No bell arrives,
  so only the refused save can set `stale`. Red for all three.
- 'Cancel shows what another person saved meanwhile', for the human, with the
  bell and no Save: the ignored refresh alone sets `stale`. Cancel is pressed
  only after that refresh's seats read, its last request, has answered; a
  Cancel that beat it would pass on today's code. Red.
- 'a refusal after Cancel reads the member again', for the human, the PUT held
  by `withHeldRequests` until Cancel is pressed, the other write's bell muted
  too. Red.
- 'saving an AI removed during the edit says the reload failed'. Green today;
  it keeps approach B out.

Layer 1, each landing with its code and seen red first, since it names an
export or a field the code brings:
- `tests/adapters-ai-members.test.ts` and
  `tests/adapters-service-members.test.ts`: the getter 'answers the
  document it read'. `putAIMember` over a newer head gets no pin: it latches
  already, so a pin could not fail.
- `tests/members-detail-reduce.test.ts`: 'a landed document save advances the
  held document and keeps the draft and the membership', in both modes; 'the
  AI and service states keep their document through refresh and reload'; 'only
  a human reads the admin seats' (the loader over `recordedContext`).

Existing tests:
- The six `validateAIMemberEntity` cases (`tests/validators.test.ts:214-298`)
  move to `validateAiAgentDocumentBody`, the live gate, which no test calls
  directly. They take over what the four twin cases in
  `tests/api-member-documents.test.ts:149-237` assert before those go: the
  four-key body answered whole, each of the four keys missing in turn, and the
  whole message, `unexpected key "surprise" for AIAgentEntity`, `missing
  required key "<key>" for AIAgentEntity`, and `model must be a known provider
  model id on AIAgentEntity`. The file's two op cases (`:241-305`) go too; its
  retired-route 404s stay.
- The five `deriveMembers` cases (`tests/derive-states-union.test.ts:592-740`)
  go with `leftoverMemberParent`. `tests/memberships.test.ts` (`:643`, `:787`)
  pins the accepted view over every state and a removed head;
  `tests/adapters-members.test.ts:658` pins people only. The live read fails
  loudly on a seat with no identity
  (`tests/api-organization-memberships.test.ts:749`); the dead one skipped it.
- The getters' callers read `.member` or `.document`:
  `tests/adapters-ai-members.test.ts:84`, `:100`, `:104`, `:121`;
  `tests/adapters-service-members.test.ts:103`, `:144`;
  `tests/adapters-members.test.ts:749`, `:767`. Its `:757` and `:777` read a
  removed member's document, which the getter refuses: plain GETs.
- `tests/members-detail-reduce.test.ts`: the AI states (`:205`, `:220`) and
  the two fresh AI reads (`:222`, `:269`) gain a document.
- `SeatRemoval` is imported from the human module by that file (`:31`),
  `tests/presenter-member-detail.test.ts:19` and
  `tests/presenter-service-member-detail.test.ts:8`; they follow it to the
  chrome module.
- TEST-PLAN.md: G14b, G24a and G41 gain the Layer 2 pins. No new case.

Gate: `./bin/test validate browser`.

## Docs and TODO

- Delete the `buildShell` entry. Its oracle, read as a grep, cannot pass:
  `idea.ts`, `project-detail.ts` and `identity-detail.ts` hold different
  shells of that name. It is met for the three member files.
- "Unify the three member kinds": drop the `buildShell` clause. "Genericity —
  DRY, even once" stands: the re-read it names is the reload, which stays.
- "API retries, unified": the member page recovers on Cancel, for the profile
  head and for the PII head the entry names apart, since the read brings both.
- "Comments name absent code": one `MEMBERS_WIRING` site fewer.
- `api/derive-identity-spine.ts:60-61` drops its `derive-members.ts` mention.

## Commit order

1. Move the seat removal affordance to a chrome module
2. Share the member shell and action buttons there
3. Point the AI document pins at the live gate
4. Remove the dead AI document validators and op
5. Remove the dead roster derive and member op
6. Pin the superseded member save (red, Layer 2 alone)
7. Latch the AI and service saves to the page's read (Decision 7's getters go
   here)
8. Read a superseded member again on Cancel
9. Read the admin seats for a human alone
10. Say what an AI agent is (`shared/types.ts`)
11. Update the test plan's pins and the TODO entries

## Left to the builder

Names in the chrome module; whether the two saves share one body; which seeded
AI the Layer 2 cases edit, and how they create the service.
