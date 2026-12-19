import { html, trusted } from '../safe-html.ts';
import type { SafeHtml } from '../safe-html.ts';
import { markdownHtmlOf } from '../markdown.ts';
import { relativeTime } from '../relative-time.ts';
import {
    memberName,
    type ChatMessage,
} from '../../../client/index.ts';
import type {
    Id,
    Member,
    MemberId,
} from '../../../shared/types.ts';
import { compareIdentifiers } from '../../../shared/identifier.ts';
import { mutedEmptyNote } from './empty-note.ts';

// A work order's chat as the Workbox shows it: the frame,
// painted once per open; the list, which every paint
// replaces; and the failed first read. A message's text
// reaches HTML only through the Markdown adapter.

type ChatView = {
    readonly messages: readonly ChatMessage[];
    readonly members: Map<MemberId, Member>;
    readonly me: Id;
    readonly isAdmin: boolean;
    readonly editing: {
        readonly id: Id;
        readonly text: string;
        readonly locked: boolean;
    } | null;
    readonly busy: boolean;
};

// Every stored sent_at is zulu at one fixed width, so string
// order is instant order; a tie falls to the id.
export function chatMessagesInOrder(
    messages: readonly ChatMessage[],
): ChatMessage[] {
    return messages.toSorted(
        (a, b) => a.sentAt < b.sentAt ? -1
            : a.sentAt > b.sentAt ? 1
                : compareIdentifiers(a.id, b.id),
    );
}

export function buildChatMessages(view: ChatView): SafeHtml {
    if (view.messages.length === 0) {
        return html`<li>${mutedEmptyNote('No messages yet.')}</li>`;
    }
    return html`${chatMessagesInOrder(view.messages).map(
        message => buildChatMessage(message, view),
    )}`;
}

function buildChatMessage(
    message: ChatMessage,
    view: ChatView,
): SafeHtml {
    const edited = message.at !== message.sentAt
        ? html` · <span>edited</span>`
        : html``;
    const editing = view.editing;
    const open = editing !== null && editing.id === message.id;
    const body = open
        ? buildChatEdit(editing, view.busy)
        : html`<div class="chat-message-text">${
            markdownHtmlOf(message.text)
        }</div>`;
    const controls = open ? html`` : buildChatControls(message, view);
    return html`<li class="chat-message py-3 border-b"
        data-chat-message-id="${message.id}">
        <div class="chat-message-meta flex flex-wrap items-center
            gap-2 text-sm text-muted"
            ><span><span class="font-semibold">${
                memberName(view.members, message.writerId)
            }</span> · <span>${
                relativeTime(message.sentAt)
            }</span>${edited}</span>${controls}</div>
        ${body}
    </li>`;
}

// Edit and Delete on the messages I wrote, and on every
// message when I am an organization admin, at the right of
// the name's line, or under it where the line is too narrow.
// Both wait while a write is in flight, and while an edit is
// open on another row: an open edit is typed input, which no
// other row's button drops, and it holds the chat's reads,
// so a row deleted beside it would stay shown.
function buildChatControls(
    message: ChatMessage,
    view: ChatView,
): SafeHtml {
    if (message.writerId !== view.me && !view.isAdmin) {
        return html``;
    }
    const disabledAttr = view.busy || view.editing !== null
        ? trusted('disabled')
        : html``;
    return html`<div class="flex gap-3 ml-auto">
        <button type="button"
            class="btn btn-ghost btn-xs"
            data-chat-edit-open
            ${disabledAttr}>Edit</button>
        <button type="button"
            class="btn btn-ghost btn-xs"
            data-dialog-open="confirm-delete-chat-message"
            ${disabledAttr}>Delete</button>
    </div>`;
}

// HTML drops the first line feed after <textarea>, so one
// more leads the text: a text that starts with one keeps it.
function buildChatEdit(
    editing: { readonly text: string; readonly locked: boolean },
    busy: boolean,
): SafeHtml {
    const saveDisabled = editing.locked || busy
        ? trusted('disabled')
        : html``;
    return html`<textarea data-chat-edit
        class="textarea mt-2"
        rows="3"
        aria-label="Edit message">${'\n' + editing.text}</textarea>
    <div class="flex justify-end gap-3 mt-2">
        <button type="button"
            class="btn btn-outline btn-sm"
            data-chat-cancel>Cancel</button>
        <button type="button"
            class="btn btn-primary btn-sm"
            data-chat-save
            ${saveDisabled}>Save</button>
    </div>`;
}

export function buildChatSection(): SafeHtml {
    return html`<h3 class="text-lg font-semibold mb-4">Chat</h3>
    <ol data-chat-messages></ol>
    <div class="chat-composer">
        <textarea id="chat-composer"
            class="textarea"
            rows="3"
            aria-label="Message"
            placeholder="Write a message…"></textarea>
        <div class="flex justify-end mt-2">
            <button type="button"
                id="chat-send-btn"
                class="btn btn-primary"
                disabled>Send</button>
        </div>
    </div>
    <dialog id="confirm-delete-chat-message-dialog"
        class="dialog dialog-narrow"
        role="alertdialog"
        aria-labelledby="confirm-delete-chat-message-title"
        aria-describedby="confirm-delete-chat-message-message">
        <div class="dialog-header">
            <h3 id="confirm-delete-chat-message-title"
                class="dialog-title">
                Delete message?</h3>
        </div>
        <p id="confirm-delete-chat-message-message"
            class="text-sm text-muted">
            This removes the message and its edits from the chat.
        </p>
        <div class="dialog-footer">
            <button class="btn btn-outline"
                data-dialog-cancel="confirm-delete-chat-message">
                Cancel
            </button>
            <button class="btn btn-destructive"
                data-action="confirm-delete-chat-message">
                Delete
            </button>
        </div>
    </dialog>`;
}

// The first read failed. Not the page's error state: its
// data-retry-btn is what the box's own Try Again answers to.
export function buildChatFailed(): SafeHtml {
    return html`<p class="text-sm text-muted">The chat could not load.</p>
    <button type="button"
        class="btn btn-outline btn-sm"
        data-chat-retry>Try Again</button>`;
}
