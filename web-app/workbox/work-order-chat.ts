import { $button, $required, $textarea } from '../app/dom.ts';
import {
    html, setHtml, type SafeHtml,
} from '../app/safe-html.ts';
import { RingReader } from '../app/ring-reader.ts';
import {
    closeDialog,
    handleDialogClick,
    holdsOpenDialog,
} from '../app/dialog.ts';
import { repaintInPlace } from '../app/card-picker.ts';
import {
    refusalSentenceOf,
    reportFault,
} from '../app/error-helpers.ts';
import {
    buildChatFailed,
    buildChatMessages,
    buildChatSection,
} from '../app/presenters/workbox-chat.ts';
import { sessionContext } from '../app/client.ts';
import {
    activeOrganization,
    deleteWorkOrderChatMessage,
    getMemberMap,
    getWorkOrderChat,
    putWorkOrderChatMessage,
    subscribeWorkOrderChatChanges,
    toChatMessage,
    type ChatMessage,
    type RequestContext,
} from '../../client/index.ts';
import { projectClaimRolesForOrganization } from
    '../../api/authorization.ts';
import { generateIdentifier } from '../../shared/identifier.ts';
import { nowUtc } from '../../shared/types.ts';
import type { Id, Member, MemberId } from '../../shared/types.ts';
import {
    RequestError,
    HTTP_CONFLICT,
    HTTP_FORBIDDEN,
    HTTP_GONE,
    HTTP_PRECONDITION_FAILED,
} from '../../shared/http-errors.ts';

// What the presenter names in the section it draws.
const LIST = '[data-chat-messages]';
const COMPOSER = '#chat-composer';
const SEND = '#chat-send-btn';
const EDIT = '[data-chat-edit]';
const MESSAGE_ID = 'data-chat-message-id';
const DELETE_DIALOG = 'confirm-delete-chat-message';

// What a chat read answered: its messages by id, and the
// members who may have written them.
type ChatRead = {
    readonly messages: ReadonlyMap<Id, ChatMessage>;
    readonly members: Map<MemberId, Member>;
};

// An edit open in place: the message its save latches, the
// text as typed so far, and whether a refusal no Save can
// undo has closed it to Save.
type Edit = {
    readonly message: ChatMessage;
    readonly text: string;
    readonly locked: boolean;
};

// Whether an edit's typed text is no longer its message's.
function changed(edit: Edit): boolean {
    return edit.text !== edit.message.text;
}

// Every chat read reads the member map beside it, so a
// writer seated since the open has a name. The map names
// the accepted and the removed seats: a writer whose seat
// is in neither, invited again after a removal, has none.
async function readChat(
    ctx: RequestContext,
    workOrderId: Id,
): Promise<ChatRead> {
    const [chat, members] = await Promise.all([
        getWorkOrderChat(ctx, workOrderId),
        getMemberMap(ctx),
    ]);
    return {
        messages: new Map(
            chat.map(toChatMessage).map((m) => [m.id, m]),
        ),
        members,
    };
}

// A refused write, said. The server's reason is a sentence
// a person can read, but for a 412, whose words name a
// header and a path: reportFault's own tell that one.
function tell(
    ctx: RequestContext,
    gesture: string,
    err: unknown,
): void {
    reportFault(
        ctx, gesture, err,
        err instanceof RequestError
            && err.status !== HTTP_PRECONDITION_FAILED
            ? refusalSentenceOf(err)
            : undefined,
    );
}

// Where a person is typing in an open edit: the selection
// and the scroll its textarea holds.
type Caret = {
    readonly start: number;
    readonly end: number;
    readonly direction: 'forward' | 'backward' | 'none';
    readonly scrolled: number;
};

// What the delete dialog asks about: a message, and the
// control in the section that held focus as the dialog
// opened. The dialog holds focus itself from then on, so
// its confirm cannot tell where focus was.
type Deleting = {
    readonly id: Id;
    readonly focused: Element | null;
};

function editFocused(): HTMLTextAreaElement | null {
    const active = document.activeElement;
    return active instanceof HTMLTextAreaElement
        && active.matches(EDIT)
        ? active
        : null;
}

function messageIdAt(control: Element): Id | null {
    return control.closest(`[${MESSAGE_ID}]`)
        ?.getAttribute(MESSAGE_ID) ?? null;
}

// The chat under the open work order: its own section of the
// panel, read and repainted on its own subscription, so a
// message arrives whatever the box's fields hold. A paint
// replaces the message list alone; the composer beside it
// keeps its text, selection, and focus through every ring.
export class WorkOrderChat {
    readonly #el: HTMLElement;
    readonly #memberId: Id;
    readonly #reader: RingReader;
    #openId: Id | null = null;
    // Bumped at each open: a read or a write's answer under
    // an older number belongs to a chat no longer shown.
    #sequence = 0;
    // The id the composer's draft is sent under, kept
    // through every resend.
    #draftId: Id = generateIdentifier();
    #editing: Edit | null = null;
    #deleting: Deleting | null = null;
    // A write is in flight: the section makes one at a time.
    // Each lowers it in a finally, so nothing a write
    // throws, its own paints included, holds the buttons.
    #busy = false;
    // The last chat read, or null before the open's first,
    // with what each write's answer has said since.
    #held: ChatRead | null = null;
    // Rings heard while a write was out. Its answer is one
    // of them, so a read sent before the newest may be
    // older than what the page then holds.
    #writeRings = 0;

    constructor(el: HTMLElement, memberId: Id, signal: AbortSignal) {
        this.#el = el;
        this.#memberId = memberId;
        this.#reader = new RingReader({
            holdsRead: () => this.#editing !== null,
            holdsPaint: () => holdsOpenDialog(el),
            reread: async () => {
                await this.#read();
            },
            closes: document,
        }, signal);
        subscribeWorkOrderChatChanges(() => {
            if (this.#busy) this.#writeRings += 1;
            this.#reader.ring();
        });
        el.addEventListener(
            'click', (e) => this.#onClick(e), { signal },
        );
        el.addEventListener(
            'input', (e) => this.#onInput(e), { signal },
        );
    }

    // The box opened a work order, or closed. An open of
    // the one already shown keeps the composer and any open
    // edit.
    follow(id: Id | null): void {
        if (id === this.#openId) return;
        this.#openId = id;
        this.#sequence += 1;
        this.#draftId = generateIdentifier();
        this.#editing = null;
        this.#deleting = null;
        this.#held = null;
        this.#el.hidden = id === null;
        if (id === null) {
            this.#el.replaceChildren();
            return;
        }
        // The frame is painted once per open; every later
        // paint replaces its message list alone.
        setHtml(this.#el, buildChatSection());
        void this.#reader.reading(() => this.#read());
    }

    // Whether the section holds typed input another open
    // would drop: a composer that is not empty, as typed,
    // or an open edit whose text is no longer its message's.
    holdsDraft(): boolean {
        const editing = this.#editing;
        return this.#draft() !== ''
            || (editing !== null && changed(editing));
    }

    // The composer's text as typed, which is what a send
    // stores: the page never trims it.
    #draft(): string {
        return this.#composer()?.value ?? '';
    }

    #composer(): HTMLTextAreaElement | null {
        return $textarea(COMPOSER, this.#el);
    }

    // The control in the section that holds focus as a
    // gesture begins, or null: focus held anywhere else is
    // not the chat's to move.
    #focused(): Element | null {
        const active = document.activeElement;
        return active !== null && this.#el.contains(active)
            ? active
            : null;
    }

    // A gesture's paints disable or remove the control that
    // held focus, and focus falls to the page. The first of
    // these that can take it does. Focus the person has put
    // elsewhere since stays there, and so does focus on a
    // control that holds it still and can. A ring's paint
    // moves none.
    #refocus(
        held: Element | null,
        targets: readonly (HTMLElement | null)[],
    ): void {
        if (held === null) return;
        const active = document.activeElement;
        const lost = active === null || active === document.body
            || (active === held && held.matches(':disabled'));
        if (!lost) return;
        targets
            .find((each) => each !== null && !each.matches(':disabled'))
            ?.focus({ preventScroll: true });
    }

    // Try Again, after a first read that failed: the list
    // empties, as at an open, and the chat is read. Focus
    // goes to the Try Again a second failure draws, or to
    // the composer under the chat it read.
    async #retry(): Promise<void> {
        const held = this.#focused();
        const sequence = this.#sequence;
        $required(LIST, this.#el).replaceChildren();
        await this.#reader.reading(() => this.#read());
        if (sequence !== this.#sequence) return;
        this.#refocus(held, [
            $button('[data-chat-retry]', this.#el),
            this.#composer(),
        ]);
    }

    // Reads the open chat and paints it, unless another open
    // or the reader refuses the answer. Answers what it
    // read, or null where the read failed.
    async #read(): Promise<ChatRead | null> {
        const id = this.#openId;
        if (id === null) return null;
        const sequence = this.#sequence;
        const writeRings = this.#writeRings;
        const ctx = sessionContext();
        let read: ChatRead;
        try {
            read = await readChat(ctx, id);
        } catch (err) {
            if (sequence !== this.#sequence) return null;
            // The first read paints a line of the chat's
            // own, in the list's place, so a draft typed
            // meanwhile stays. A later one keeps what is
            // painted.
            if (this.#held === null) {
                this.#paintList(html`<li>${buildChatFailed()}</li>`);
            } else {
                reportFault(ctx, 'Failed to refresh chat', err);
            }
            return null;
        }
        // A read a write's answer overtook is dropped: the
        // ring that brought the answer owes the next.
        if (
            sequence === this.#sequence
            && writeRings === this.#writeRings
            && this.#reader.mayTake()
        ) {
            this.#held = read;
            this.#reader.paint(() => {
                // Another work order opened while this
                // paint waited on the delete dialog.
                if (sequence === this.#sequence) this.#paint();
            });
        }
        return read;
    }

    // A write's answer is the newest the page knows of its
    // message: the held read takes it, so the paint that
    // follows shows it and the next write latches it,
    // before the chat is read again.
    #learn(change: (messages: Map<Id, ChatMessage>) => void): void {
        const held = this.#held;
        if (held === null) return;
        const messages = new Map(held.messages);
        change(messages);
        this.#held = { ...held, messages };
    }

    // Paints the message list from the held read and the
    // section's own state, and Send beside it.
    #paint(): void {
        const held = this.#held;
        if (held !== null) {
            const ctx = sessionContext();
            const editing = this.#editing;
            this.#paintList(buildChatMessages({
                messages: [...held.messages.values()],
                members: held.members,
                me: this.#memberId,
                isAdmin: projectClaimRolesForOrganization(
                    ctx.identity.roles, activeOrganization(ctx),
                ).includes('admin'),
                editing: editing === null ? null : {
                    id: editing.message.id,
                    text: editing.text,
                    locked: editing.locked,
                },
                busy: this.#busy,
            }));
        }
        this.#offerSend();
    }

    // The list is all a paint replaces. Focus on a control
    // it replaces goes to the one drawn in its place, and
    // an edit being typed in keeps its caret there, so a
    // save that answers mid-word does not move the typing.
    #paintList(content: SafeHtml): void {
        const typedIn = editFocused();
        const caret: Caret | null = typedIn === null ? null : {
            start: typedIn.selectionStart,
            end: typedIn.selectionEnd,
            direction: typedIn.selectionDirection,
            scrolled: typedIn.scrollTop,
        };
        repaintInPlace(this.#el, () => {
            setHtml($required(LIST, this.#el), content);
        });
        const drawn = editFocused();
        if (caret === null || drawn === null) return;
        drawn.setSelectionRange(
            caret.start, caret.end, caret.direction,
        );
        drawn.scrollTop = caret.scrolled;
    }

    // Send takes a draft that is not blank, which the
    // server would refuse, while no edit is open, whose
    // form its paint would replace, and no write is in
    // flight. Every other judgement of the text is the
    // server's, told as its refusal.
    #offerSend(): void {
        const send = $button(SEND, this.#el);
        if (send === null) return;
        send.disabled = this.#busy || this.#editing !== null
            || this.#draft().trim() === '';
    }

    #onInput(e: Event): void {
        const target = e.target;
        if (
            this.#editing !== null
            && target instanceof HTMLTextAreaElement
            && target.matches(EDIT)
        ) {
            this.#editing = { ...this.#editing, text: target.value };
        }
        this.#offerSend();
    }

    // The section hears its own clicks, and no others.
    #onClick(e: MouseEvent): void {
        const target = e.target;
        if (!(target instanceof Element)) return;
        const link = target.closest('.chat-message-text a');
        if (link !== null) {
            // No link navigates the page away from a draft,
            // and the page it opens gets no handle on this
            // one and no referrer.
            e.preventDefault();
            const href = link.getAttribute('href');
            if (href !== null && href !== '') {
                window.open(href, '_blank', 'noopener,noreferrer');
            }
            return;
        }
        if (target.closest('[data-dialog-open]') !== null) {
            const id = messageIdAt(target);
            this.#deleting = id === null
                ? null
                : { id, focused: this.#focused() };
        }
        if (handleDialogClick(target, e)) return;
        if (
            target.closest(`[data-action="${DELETE_DIALOG}"]`)
                !== null
        ) {
            closeDialog(DELETE_DIALOG);
            void this.#delete();
        } else if (target.closest('[data-chat-edit-open]') !== null) {
            this.#openEdit(messageIdAt(target));
        } else if (target.closest('[data-chat-save]') !== null) {
            void this.#save();
        } else if (target.closest('[data-chat-cancel]') !== null) {
            this.#closeEdit(this.#focused());
        } else if (target.closest(SEND) !== null) {
            void this.#send();
        } else if (target.closest('[data-chat-retry]') !== null) {
            void this.#retry();
        }
    }

    // One id per draft. A 201 mints the next; so does a
    // refusal that finds the draft already stored, or its id
    // spent. Any other refusal keeps the draft and its id.
    async #send(): Promise<void> {
        const id = this.#openId;
        if (id === null) return;
        const sequence = this.#sequence;
        const draftId = this.#draftId;
        const text = this.#draft();
        const now = nowUtc();
        const ctx = sessionContext();
        const held = this.#focused();
        this.#busy = true;
        try {
            this.#paint();
            const sent = toChatMessage(await putWorkOrderChatMessage(
                ctx, id, draftId,
                { text, sent_at: now, at: now }, 'creates',
            ));
            if (sequence === this.#sequence) {
                this.#learn((messages) => messages.set(sent.id, sent));
                this.#sendLanded(text);
            }
        } catch (err) {
            const landed = sequence === this.#sequence
                && await this.#sentBefore(sequence, draftId, err);
            if (!landed) tell(ctx, 'Failed to send message', err);
        } finally {
            this.#busy = false;
        }
        this.#paint();
        // Landed or refused, the composer is where the next
        // word goes.
        if (sequence === this.#sequence) {
            this.#refocus(held, [this.#composer()]);
        }
    }

    // The draft is stored: the next takes a new id, and the
    // composer clears unless its text has moved on from what
    // is stored, a revision kept as a new draft.
    #sendLanded(stored: string): void {
        this.#draftId = generateIdentifier();
        const composer = this.#composer();
        if (composer !== null && composer.value === stored) {
            composer.value = '';
        }
    }

    // Whether a refused send's draft is stored already. A
    // 412, a 409, or a 403 says its id names a message: an
    // earlier send landed, its answer lost, and an
    // organization admin may have rewritten it since. The
    // chat, read again, says whether it still does. A 410
    // says the id is spent, sent and since deleted: the
    // draft stays, for a new id.
    async #sentBefore(
        sequence: number,
        draftId: Id,
        err: unknown,
    ): Promise<boolean> {
        if (!(err instanceof RequestError)) return false;
        if (err.status === HTTP_GONE) {
            this.#draftId = generateIdentifier();
            return false;
        }
        if (
            err.status !== HTTP_PRECONDITION_FAILED
            && err.status !== HTTP_CONFLICT
            && err.status !== HTTP_FORBIDDEN
        ) return false;
        const read = await this.#reader.reading(() => this.#read());
        const stored = read?.messages.get(draftId);
        if (stored === undefined || sequence !== this.#sequence) {
            return false;
        }
        this.#sendLanded(stored.text);
        return true;
    }

    // Opens a message in place, on the head last read. One
    // edit at a time: the presenter holds every other row's
    // Edit and Delete while one is open, so its typed text
    // leaves only by its own Save or Cancel.
    #openEdit(id: Id | null): void {
        const message = id === null
            ? undefined
            : this.#held?.messages.get(id);
        if (message === undefined) return;
        this.#editing = { message, text: message.text, locked: false };
        this.#paint();
        $textarea(EDIT, this.#el)?.focus({ preventScroll: true });
    }

    // Save landed, or Cancel: the message shows again, and a
    // ring heard while the edit held the read is read now.
    // Focus the edit's own controls held goes to the row's
    // Edit, or to the composer where a refusal has said the
    // message is no longer this member's to edit, or gone.
    #closeEdit(held: Element | null): void {
        const closed = this.#editing;
        this.#editing = null;
        this.#paint();
        this.#refocus(held, [
            closed === null || closed.locked
                ? null
                : $button(
                    `[${MESSAGE_ID}="${closed.message.id}"]`
                    + ' [data-chat-edit-open]',
                    this.#el,
                ),
            this.#composer(),
        ]);
        this.#reader.release();
    }

    // A save sends the text as it stands when Save is
    // pressed. Its 200 closes the edit when that is still
    // its text. Text typed while the save was out is a
    // revision: the edit stays open on it, latched on the
    // head the 200 answered, and Save sends it next. A Save
    // on the text of the message the edit is latched on is a
    // Cancel: a version of the same words would mark the
    // message edited, and put them under the name of whoever
    // pressed it.
    async #save(): Promise<void> {
        const id = this.#openId;
        const editing = this.#editing;
        if (id === null || editing === null) return;
        if (!changed(editing)) {
            this.#closeEdit(this.#focused());
            return;
        }
        const sequence = this.#sequence;
        const ctx = sessionContext();
        const held = this.#focused();
        this.#busy = true;
        let head: ChatMessage | null = null;
        try {
            this.#paint();
            head = toChatMessage(await putWorkOrderChatMessage(
                ctx, id, editing.message.id,
                {
                    text: editing.text,
                    sent_at: editing.message.sentAt,
                    at: nowUtc(),
                },
                editing.message.message,
            ));
        } catch (err) {
            tell(ctx, 'Failed to save message', err);
            if (sequence === this.#sequence) {
                await this.#saveRefused(ctx, id, editing.message.id, err);
            }
        } finally {
            this.#busy = false;
        }
        if (sequence !== this.#sequence) {
            this.#paint();
            return;
        }
        if (head !== null) {
            const saved = head;
            this.#learn((messages) => messages.set(saved.id, saved));
            if (
                this.#editing === null
                || this.#editing.text === editing.text
            ) {
                this.#closeEdit(held);
                return;
            }
            this.#moveEdit(saved.id, { message: saved });
        }
        // The edit stays open, refused or revised: Save takes
        // focus back where it may be pressed again, and the
        // typed text where it may not.
        this.#paint();
        this.#refocus(held, [
            $button('[data-chat-save]', this.#el),
            $textarea(EDIT, this.#el),
        ]);
    }

    // A refused save keeps the edit open with its text. A
    // 403, a 410, or a 412 met a head the held read lacks,
    // so the read the edit's close paints is owed, a ring
    // heard or not. A 403 or a 410 no Save can undo, and
    // Save closes. A 412 met a newer head: the held read
    // cannot bring it while the edit holds reads, so the
    // refusal reads the message itself and moves the edit's
    // latch alone, painting nothing; the next Save lands.
    async #saveRefused(
        ctx: RequestContext,
        workOrderId: Id,
        messageId: Id,
        err: unknown,
    ): Promise<void> {
        if (!(err instanceof RequestError)) return;
        if (
            err.status === HTTP_FORBIDDEN || err.status === HTTP_GONE
        ) {
            this.#moveEdit(messageId, { locked: true });
            this.#reader.ring();
            return;
        }
        if (err.status !== HTTP_PRECONDITION_FAILED) return;
        this.#reader.ring();
        let head: ChatMessage | undefined;
        try {
            head = (await getWorkOrderChat(ctx, workOrderId))
                .map(toChatMessage)
                .find((m) => m.id === messageId);
        } catch (readErr) {
            reportFault(ctx, 'Failed to refresh chat', readErr);
            return;
        }
        if (head !== undefined) {
            this.#moveEdit(messageId, { message: head });
        }
    }

    // Changes the edit open on a message, if it still is:
    // Cancel may have closed it while its save was out.
    #moveEdit(messageId: Id, change: Partial<Edit>): void {
        const editing = this.#editing;
        if (editing === null || editing.message.id !== messageId) {
            return;
        }
        this.#editing = { ...editing, ...change };
    }

    // The confirm latches the head last read: the reader
    // takes a fresh read while the dialog holds its paint.
    // A message that read no longer holds is deleted
    // already, and nothing is sent. Either way the paint
    // holds the row's buttons or removes them, whatever
    // the answer: focus one of them held as the dialog
    // opened goes to the composer.
    async #delete(): Promise<void> {
        const id = this.#openId;
        const deleting = this.#deleting;
        if (id === null || deleting === null) return;
        const head = this.#held?.messages.get(deleting.id);
        const sequence = this.#sequence;
        const ctx = sessionContext();
        this.#busy = head !== undefined;
        try {
            this.#paint();
            this.#refocus(deleting.focused, [this.#composer()]);
            if (head === undefined) return;
            await deleteWorkOrderChatMessage(ctx, id, head.message);
            if (sequence === this.#sequence) {
                this.#learn((messages) => messages.delete(head.id));
            }
        } catch (err) {
            tell(ctx, 'Failed to delete message', err);
            // The fresh read shows what the refusal met.
            this.#reader.ring();
        } finally {
            this.#busy = false;
        }
        this.#paint();
    }
}
