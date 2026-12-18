# Rough edges

- Date: 2026-12-17, second round
- Status: approved by the conductor
- Worktree: `.worktrees/rough-edges`, branch `rough-edges`, base `master` at
  `03d92112d`
- Plan: `docs/superpowers/plans/rough-edges.md`
- Ships: six commits (A, the main column, C, B, D, and "Point TODO.md at the
  code as it stands"), and **the deploy that ships them wipes and reseeds**
  (part D)
- Lands first. `stranger-sign-up` rebases onto it.

"Settled" marks a decision the dispatch or the review made. "Ours" marks one
made here.

## Problem

**A. A live change disturbs the person working.** ARCHITECTURE.md promises
that a painted panel "reads again in place and keeps what the person chose".
It does not. Every line below was seen in Chrome on the base:

| Page | What another person's write does today |
|---|---|
| projects | puts unsaved score sliders back |
| records | scrolls the record to its top |
| flows | drops the preview's zoom and place |
| organization | clears the selected group of objectives |
| members | closes an open Remove dialog, and is missed when it arrives during a load |
| ideas | closes the send-back dialog and loses its typed reason |
| ideas, records | Cancel then shows the old item |
| identities | is missed when it arrives during a load; an open client-registration form then saves over it |
| all of them, and the workbox | takes focus from the control it was on |

On members and organization, Try Again also binds the page's listeners a
second time: one invitation posts twice, and one Save sends two PUTs.
Records, an identity's tokens, and its providers bind theirs a second time
too, and the convert page's Try Again forgets which idea it was converting.

**B. A member save can land in half** and say only that it failed, with
`If-Match` and a URL in the words.

**C. Four screens outgrow a phone.** Each page was loaded in Chrome at its
width, on the mock seed. The other nine navigation pages fit. The
whole-branch review found a fifth outside the navigation: Convert Idea is
414 px wide at 390 and at 320, because its confirm card's two buttons stay
on one line. The ten other pages outside the navigation fit.

| Document width in a window of | 390 px | 320 px |
|---|---|---|
| dashboard | 553 | 497 |
| members | 440 | 440 |
| design system | 507 | 507 |
| flow designer | 547 | 547 |

**D. Seeded people hold addresses at domains the product does not own**
(`company.com`, `acmecorp.com`, `acme.com`). The server sends mail now, so a
mail to a seeded person can reach a stranger.

## Decisions

### A. One rule for a ring

1. **Two things can wait: the read, and the paint.** *Settled in kind by the
   review; the table is ours.*

   | What the person has open | The read | The paint |
   |---|---|---|
   | a form filled from what the page read | waits | waits |
   | a dialog drawn inside the panel, or a slider moved and not saved | goes ahead | waits |
   | any other dialog, or nothing | goes ahead | goes ahead |

   A form must keep the version it was filled from, or its save would go
   over an edit the person never saw. A dialog that only asks must not: its
   confirm should name the newest version, so that it succeeds. When the
   person lets go, what waited happens once. Nothing on the page says that
   something waits. *Settled.*
2. Who holds what:

   | Page | The read waits for | The paint waits for |
   |---|---|---|
   | ideas | the edit form | the send-back and archive dialogs |
   | projects | the edit form | moved sliders |
   | records | the edit form, the instance form | nothing |
   | flows | nothing | a drag across the preview |
   | members | the edit form | the Remove dialog |
   | identities | the client-registration dialog, by name | nothing |

   The other dialogs sit outside every panel. A ring refreshes what their
   confirm will name, as today, so approving, archiving, and deleting go on
   landing after a colleague's write.
3. The rule is one class, `RingReader`, in `web-app/app/ring-reader.ts`.
   *Ours.* Six panels follow it, and most faults above are a hand-written
   copy of it that forgot a case. It also counts reads in flight: a ring
   during a read is read after it, and an answer that an open form or a
   later read has overtaken is dropped and read again. The members page's
   own read numbers do that job today, and they go. *Settled, since its
   save reloads do run inside the reader.*
4. `repaintInPlace`, beside `repaintPanel`, keeps the panel's scroll, and
   gives focus to the control drawn in place of the one that held it. It
   replaces the copies in `flows/stats.ts` (*settled*) and
   `workbox/work-order-box.ts`. Edit and Cancel still leave focus on the
   panel.
5. A refused send-back keeps its dialog and its reason, and the next press
   lands. *Settled.* So the dialog closes once the write has landed, not
   before it is sent. Every other refused confirm on these panels makes the
   panel read again.
6. The organization page needs no reader, because it holds no form that a
   ring paints over. *Ours.* The active objectives keep one list element
   for the life of the page, and a repaint gives it new rows. So the group,
   the reorder, and the bar survive, and nothing waits.
7. The flow preview keeps its zoom and its place only if the person moved
   it: its zoom is then not the fitted one. *Settled;* no flag needed.
8. Try Again runs the load again and never the binding. *Settled.* Ideas,
   members, organization, records, an identity's tokens, and its providers.
   The convert page binds nothing before its reads, so its Try Again runs
   the page again, for the same idea.
9. One ring is one read of the open item. On members, records, and
   identities the panel subscribes for itself, and the page's handler
   repaints the list alone. The base already divides them so; a test on
   each now pins the count.
10. A write refused with 412 says "this changed since you opened it",
    wherever `reportFault` tells the fault in its own words. *Settled.*
    The server's own words name `If-Match` and a URL. The member form's
    save has words of its own (B2).
11. The projects panel tells a refused archive once, not twice. *Settled if
    it has a red test; it does.*

### B. A save that lands in half

1. The two writes stay, since the two documents have different owners.
   *Settled.* The profile goes first, as today.
2. The form stays open with everything typed. *Settled.* The toast names
   only the fields the person changed. Here they are title and phone:

   | What happened | Words |
   |---|---|
   | profile, 412 | This member changed since you opened it. Cancel to see what is stored, then edit again. |
   | profile refused, 403 | Nothing was saved. You may not change this member. |
   | profile refused, 404 or 410 | Nothing was saved. It is no longer there. |
   | profile refused, any other 4xx | Nothing was saved. Try again. |
   | profile, 5xx or no answer | The changes might not have been saved. Try again. |
   | contact, 412 | Saved: title. This person's contact details changed since you opened them. Cancel to see what is stored, then edit again. |
   | contact refused, 403 | Saved: title. Not saved: phone. You may not change this person's contact details. |
   | contact refused, 404 or 410 | Saved: title. Not saved: phone. It is no longer there. |
   | contact refused, any other 4xx | Saved: title. Not saved: phone. Try again. |
   | contact, 5xx or no answer | Saved: title. Might not have been saved: phone. Try again. |

   A save's answer can be lost after it lands; the person saves again, the
   held version is old, and the 412 answers a retry of a write that is
   stored. A 5xx does not tell the outcome either. So neither row claims
   what is stored.

   "Saved: …" is left out when nothing in the profile changed. The 403 row
   is true of `stranger-sign-up`'s coming rule on who may write another
   person's contact details.
3. After a 412 the form does not take the newer version by itself. *Ours.* A
   second Save would then go over what someone wrote, unseen. Cancel reads
   the member again.

### C. Phones

1. The dashboard's two columns start at 768 px. *Settled.* Its own sheet
   loads after `responsive.css` and beats it, so both layouts move into the
   page's sheet.
2. Every chip row wraps. *Settled.* Only the members row outgrows a phone;
   the rest follow so that all chip rows read alike.
3. The designer header may wrap below **900 px**. *Ours.* With the main
   column fixed (5), the row fits a 768 px window only by squeezing Back to
   6 px wide. Wrapping at every width is no better: at 900 px it grows the
   header from 121 to 201 px, and FLOW-CANVAS.md promises the stats page's
   height from 900 up. The designer then fits an 800 px window too, which a
   TODO.md entry asks for.
4. The design-system page stands two across on a phone, and a read-only
   value may break. The first is the fourth screen in the table; without the
   second, part D's longer addresses make members 334 px wide at 320.
5. `.main-content` gets `min-width: 0` in its own commit. *Settled.* It
   lands before C, with its own red test: the design-system page is 795 px
   wide in a 768 px window.
6. One Layer 2 test loads every page in the registry at both widths.
   *Settled.* A page that needs an address names a seeded one: an idea to
   convert, an identity's tokens and providers, and a flow's designer and
   statistics. It loads each page at its width, because a page resized
   across 768 px is still sliding when it is measured. The designer also
   gets a test of its header's controls, because its page clips what
   outgrows it and so always measures as fitting. The set-password page is
   measured without a link, where it shows its refusal, since its form
   needs a ticket from a mail.
7. Convert Idea's confirm buttons wrap, as every row of buttons does
   (*settled* by the review). The test above was red on it at both widths.
8. A sent invitation's row on the Organization page wraps, and the words of
   the invitation ask for 12rem. *Settled* by the review. Part D's longer
   addresses left the address a 102 px column at 1280 px, on four lines,
   and 12 px at 320, on 37, which no width test sees. A Layer 2 test counts
   the lines the seeded invitee's address stands on, at 1280 and at 320: at
   most three, since it is wider than its column at both and breaks once
   after `seed-`.

### D. Seeded addresses

1. `api/mock-data/seed-address.ts` holds one mailbox,
   `seed-data@fusionangle.com`, and one function, `seedAddress(tag)`, which
   answers `seed-data+<tag>@fusionangle.com`. All twelve people are tagged
   `first.last`; the onboarding record's address is tagged `onboard`.
   *Settled.*
2. `acmecorp.com` stays as an organization's domain. It is not an address.
3. Tests keep the people they invent. Tests that name a seeded person call
   `seedAddress`. *Settled.* The walk's own invented person,
   `jordan.rivera@company.com`, moves to `example.com`: the walk sends him
   mail too.

## Approaches

**A.** *Patch each page where it fails.* Smallest diff, but it is how the
pages drifted apart. *Hold everything while any dialog is open* (round one).
Simple to say, and wrong: most dialogs sit outside their panel, and each
confirm after a colleague's write would have been refused. *Compare old and
new DOM and change only what differs.* Saves focus and scroll everywhere,
but still overwrites a slider or a typed reason, and adds an engine to own.
***One reader that tells the read from the paint, and one helper that
repaints.*** Chosen.

**B.** *One write for both documents.* Needs a route that writes across two
owners. *Contact first.* The half that lands is then the global one, which
every organization sees. ***Two writes, told truly.*** Chosen.

**C.** *Hide sideways overflow on the body.* Passes a width test and cuts
controls off. ***Fix each cause.*** Chosen.

**D.** *Addresses at `example.com`.* Reserved and safe, but a mail sent to
a seeded person is then never seen. ***One owned mailbox, tagged.*** Chosen.

## What was tried

All of it, on scratch copies outside the worktree. Each new test ran on the
base and on the change. The plan holds that code, and says test by test
which were red on the base and which only guard what already held.

Trying the six pages changed the design in four places:

- Flows does not lose its scroll at any of six window sizes, and projects
  and ideas do not either. Only records does.
- The new-flow dialog of projects sits outside the panel, and a typed flow
  name survives a ring today. It needs nothing.
- A strength chip on the members form loses focus when pressed. The same
  helper fixes it.
- Part D turns twelve Layer 1 files red on its own. One of them,
  `pin-invitation-client-rehome-parity`, was in nobody's list;
  `browser-origin` was, and goes green with the shared fixture.

The plan was then carried out on a clone, down to the squash: five commits,
Layer 1 green at each, and the browser and Postgres suites at the last. The
sixth, "Point TODO.md at the code as it stands", and C7 and C8 came from the
reviews of the branch.

## Left alone

- **The dashboard from 768 to 1148 px** is 1149 px wide, as today. It needs
  three rules changed together and measured again: the two-column gate; the
  restack of the score row, which stops at 767 px (`responsive.css:28-34`);
  and the fixed tracks of the drill rows from 768 up
  (`components-metrics.css:211`). At 768 px even one column is 805 px wide.
  It gets a TODO.md entry.
- A refused *save* on ideas, projects, records, and the organization's own
  form keeps the version it held until the next ring or a reload, as today.
  TODO.md already carries it.
- A ring during a pointer drag of a card redraws the card, and the drop
  still lands. A ring before a page's first list read lands is missed.
  Picking another card drops moved sliders. A repaint drops a text
  selection. All are so today.
- A toast told while a dialog is open shows behind the dialog's backdrop, as
  it does today for every dialog that stays open on a refusal.

## Risks

- Focus after a ring now rests on the same control, not on the panel. Five
  tests change what they expect, and their names change with them.
- A held form can be behind for as long as it stays open. Decision A10 is
  what the person sees when that matters.
- D changes the documented sign-ins. Until the deploy that ships it wipes
  and reseeds, production keeps the old ones.
