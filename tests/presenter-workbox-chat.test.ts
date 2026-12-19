import {
    assert,
    assertEquals,
    assertMatch,
    assertStringIncludes,
} from '@std/assert';
import {
    FormerMember,
    type ChatMessageEntity,
    type Id,
    type Member,
    type MemberId,
} from '../shared/types.ts';
import type { ChatMessage } from '../client/work-orders-chat.ts';
import {
    compareIdentifiers,
    generateIdentifier,
} from '../shared/identifier.ts';
import { membershipNameOf } from '../shared/membership-name.ts';
import {
    buildChatFailed,
    buildChatMessages,
    buildChatSection,
    chatMessagesInOrder,
} from '../web-app/app/presenters/workbox-chat.ts';
import { makeAIMember, makeHumanMember } from './member-fixtures.ts';
import { responseMessage } from './fixtures/response-message.ts';

// The chat presenter is pure: messages, the member map, who
// I am, and the section's view state in; SafeHtml out.

const ORGANIZATION: Id = 'AjdvjuECVZEgZoFajaIEkg';
const LISA: Id = 'pjQzgITAPDQVyvCVpzpIfQ';
const TONY: Id = 'XXZruirZyAOoRpNxaDnpSA';
const CLAUDE: Id = 'bwucHkonTVuOMXyaLxC21A';
const LEAVER: Id = 'Qe3kYwTnB0aZ8mRrLx5vPg';

const DELETE_OPEN =
    'data-dialog-open="confirm-delete-chat-message"';
const EDIT_OPEN = 'data-chat-edit-open';

function minutesAgo(minutes: number): string {
    return new Date(Date.now() - minutes * 60_000).toISOString();
}

function memberMapOf(
    members: readonly Member[],
): Map<MemberId, Member> {
    return new Map(
        members.map(
            member => [member.idForLink(), member],
        ),
    );
}

function formerMember(identityId: Id): FormerMember {
    return new FormerMember({
        id: membershipNameOf(ORGANIZATION, identityId),
        organization_id: ORGANIZATION,
        identity_id: identityId,
        type: 'member',
        state: 'removed',
        at: minutesAgo(60),
    });
}

const MEMBERS = memberMapOf([
    makeHumanMember(LISA, 'Lisa Chen'),
    makeHumanMember(TONY, 'Tony Stark'),
    makeAIMember(CLAUDE, 'Claude'),
    formerMember(LEAVER),
]);

function chatMessage(
    fields: {
        writerId: Id;
        text: string;
        sentAt: string;
        at: string;
        id: Id;
    },
): ChatMessage {
    return {
        message: responseMessage<ChatMessageEntity>({
            id: fields.id,
            text: fields.text,
            sent_at: fields.sentAt,
            at: fields.at,
        }),
        ...fields,
    };
}

function sent(writerId: Id, text: string): ChatMessage {
    const sentAt = minutesAgo(5);
    return chatMessage({
        writerId, text, sentAt, at: sentAt,
        id: generateIdentifier(),
    });
}

function listOf(
    messages: readonly ChatMessage[],
    me: Id,
    isAdmin: boolean,
): string {
    return buildChatMessages({
        messages,
        members: MEMBERS,
        me,
        isAdmin,
        editing: null,
        busy: false,
    }).toString();
}

// One message's row, from its opening tag to its close.
function rowOf(list: string, id: Id): string {
    const start = list.indexOf(`data-chat-message-id="${id}"`);
    assert(start >= 0, 'no row for ' + id);
    const end = list.indexOf('</li>', start);
    assert(end >= 0, 'unclosed row for ' + id);
    return list.slice(start, end);
}

Deno.test('a message renders its Markdown, its HTML escaped', () => {
    const script = sent(LISA, '<script>alert(1)</script>');
    const bold = sent(LISA, '**bold**');
    const list = listOf([script, bold], LISA, false);
    assert(!list.includes('<script>'), list);
    assertStringIncludes(
        rowOf(list, script.id), '&lt;script&gt;',
    );
    assertStringIncludes(
        rowOf(list, bold.id), '<strong>bold</strong>',
    );
    assertMatch(
        rowOf(list, bold.id),
        /<div class="chat-message-text">\s*<p><strong>/,
    );
});

Deno.test('an AI seat\'s message names the seat', () => {
    const message = sent(CLAUDE, 'Amount confirmed.');
    const list = listOf([message], LISA, false);
    assertStringIncludes(rowOf(list, message.id), 'Claude');
});

Deno.test('a former member\'s message reads Former member', () => {
    const message = sent(LEAVER, 'Handing this over.');
    const list = listOf([message], LISA, false);
    assertStringIncludes(
        rowOf(list, message.id), 'Former member',
    );
});

Deno.test('edited shows where at differs from sent_at', () => {
    const sentAt = minutesAgo(5);
    const edited = chatMessage({
        writerId: LISA, text: 'Rewritten.', sentAt,
        at: minutesAgo(1), id: generateIdentifier(),
    });
    const plain = sent(LISA, 'As sent.');
    const list = listOf([edited, plain], LISA, false);
    const editedRow = rowOf(list, edited.id);
    assertStringIncludes(editedRow, 'edited');
    assertStringIncludes(editedRow, '5m ago');
    assert(!editedRow.includes('1m ago'), editedRow);
    assert(!rowOf(list, plain.id).includes('edited'));
});

Deno.test('a member sees Edit and Delete on their own alone', () => {
    const mine = sent(TONY, 'Thanks, sending it on.');
    const theirs = sent(LISA, 'Can you confirm the amount?');
    const seat = sent(CLAUDE, 'Confirmed.');
    const list = listOf([mine, theirs, seat], TONY, false);
    const mineRow = rowOf(list, mine.id);
    assertStringIncludes(mineRow, EDIT_OPEN);
    assertStringIncludes(mineRow, DELETE_OPEN);
    for (const other of [theirs, seat]) {
        const row = rowOf(list, other.id);
        assert(!row.includes(EDIT_OPEN), row);
        assert(!row.includes(DELETE_OPEN), row);
    }
});

Deno.test('an organization admin sees them on every message', () => {
    const messages = [
        sent(TONY, 'Mine.'),
        sent(LISA, 'Hers.'),
        sent(CLAUDE, 'The seat\'s.'),
        sent(LEAVER, 'A former member\'s.'),
    ];
    const list = listOf(messages, TONY, true);
    for (const message of messages) {
        const row = rowOf(list, message.id);
        assertStringIncludes(row, EDIT_OPEN);
        assertStringIncludes(row, DELETE_OPEN);
    }
});

Deno.test('a message an organization admin rewrote names them', () => {
    const sentAt = minutesAgo(30);
    const rewritten = chatMessage({
        writerId: TONY, text: 'Rewritten by Tony.', sentAt,
        at: minutesAgo(2), id: generateIdentifier(),
    });
    const list = listOf([rewritten], LISA, false);
    const row = rowOf(list, rewritten.id);
    assertStringIncludes(row, 'Tony Stark');
    assert(!row.includes('Lisa Chen'), row);
    assert(!row.includes(EDIT_OPEN), row);
    assert(!row.includes(DELETE_OPEN), row);
});

Deno.test('the empty list reads No messages yet.', () => {
    assertStringIncludes(
        listOf([], LISA, false), 'No messages yet.',
    );
});

Deno.test('messages order by sent_at, then by id', () => {
    const [low, high] = [generateIdentifier(), generateIdentifier()]
        .toSorted(compareIdentifiers);
    const sentAt = minutesAgo(10);
    const tieHigh = chatMessage({
        writerId: LISA, text: 'b', sentAt, at: sentAt, id: high!,
    });
    const tieLow = chatMessage({
        writerId: LISA, text: 'a', sentAt, at: sentAt, id: low!,
    });
    // The higher id, sent earlier: sent_at decides first.
    const earlierAt = minutesAgo(20);
    const earlier = chatMessage({
        writerId: LISA, text: 'first', sentAt: earlierAt,
        at: earlierAt, id: high!,
    });
    const given = [tieHigh, tieLow, earlier];
    assertEquals(
        chatMessagesInOrder(given).map(m => m.text),
        ['first', 'a', 'b'],
    );
    assertEquals(given.map(m => m.text), ['b', 'a', 'first']);
});

Deno.test('the failed chat retries through its own button', () => {
    const failed = buildChatFailed().toString();
    assertStringIncludes(failed, 'The chat could not load.');
    assertMatch(failed, /<button[^>]*data-chat-retry[^>]*>Try Again/);
    assert(!failed.includes('data-retry-btn'), failed);
});

Deno.test('an edit keeps its text\'s leading line feed', () => {
    const message = sent(LISA, '\nfirst');
    const list = buildChatMessages({
        messages: [message],
        members: MEMBERS,
        me: LISA,
        isAdmin: false,
        editing: { id: message.id, text: '\nfirst', locked: false },
        busy: false,
    }).toString();
    assertMatch(
        list,
        /<textarea data-chat-edit[^>]*>\n\nfirst<\/textarea>/,
    );
});

// Whether a row's button carrying the attribute is disabled.
function disabledIn(row: string, attribute: string): boolean {
    return new RegExp(`<button[^>]*${attribute}[^>]*disabled`)
        .test(row);
}

Deno.test('busy disables Edit, Delete, and Save; locked, Save', () => {
    const open = sent(LISA, 'Open for edit.');
    const other = sent(LISA, 'Shown.');
    const paint = (
        editing: { readonly locked: boolean } | null,
        busy: boolean,
    ): string => buildChatMessages({
        messages: [open, other],
        members: MEMBERS,
        me: LISA,
        isAdmin: false,
        editing: editing === null ? null : {
            id: open.id, text: 'Draft', locked: editing.locked,
        },
        busy,
    }).toString();
    // With no edit open, a write in flight alone decides
    // Edit and Delete.
    const idle = paint(null, false);
    assert(!disabledIn(rowOf(idle, other.id), EDIT_OPEN));
    assert(!disabledIn(rowOf(idle, other.id), DELETE_OPEN));
    const writing = paint(null, true);
    assert(disabledIn(rowOf(writing, other.id), EDIT_OPEN));
    assert(disabledIn(rowOf(writing, other.id), DELETE_OPEN));
    assert(!disabledIn(
        rowOf(paint({ locked: false }, false), open.id),
        'data-chat-save',
    ));
    assert(disabledIn(
        rowOf(paint({ locked: true }, false), open.id),
        'data-chat-save',
    ));
    const saving = paint({ locked: false }, true);
    assert(disabledIn(rowOf(saving, open.id), 'data-chat-save'));
    assert(!disabledIn(rowOf(saving, open.id), 'data-chat-cancel'));
});

Deno.test(
    'an open edit disables Edit and Delete on every other row',
    () => {
        const open = sent(TONY, 'Open for edit.');
        const others = [
            sent(TONY, 'Mine too.'),
            sent(LISA, 'Hers.'),
            sent(CLAUDE, 'The seat\'s.'),
        ];
        const paint = (editing: boolean): string =>
            buildChatMessages({
                messages: [open, ...others],
                members: MEMBERS,
                me: TONY,
                isAdmin: true,
                editing: editing
                    ? { id: open.id, text: 'Half typed', locked: false }
                    : null,
                busy: false,
            }).toString();
        const closed = paint(false);
        const edited = paint(true);
        for (const other of others) {
            for (const attribute of [EDIT_OPEN, DELETE_OPEN]) {
                assert(
                    !disabledIn(rowOf(closed, other.id), attribute),
                    `${other.text} ${attribute}, no edit open`,
                );
                assert(
                    disabledIn(rowOf(edited, other.id), attribute),
                    `${other.text} ${attribute}, an edit open`,
                );
            }
        }
        // The row being edited keeps its own way out.
        const row = rowOf(edited, open.id);
        assert(!disabledIn(row, 'data-chat-save'), row);
        assert(!disabledIn(row, 'data-chat-cancel'), row);
        assert(!row.includes(EDIT_OPEN), row);
        assert(!row.includes(DELETE_OPEN), row);
    },
);

// A row's meta line, from its opening tag through the close
// that matches it.
function metaOf(row: string): string {
    const start = row.indexOf('<div class="chat-message-meta');
    assert(start >= 0, 'no meta line in ' + row);
    const rest = row.slice(start);
    let depth = 0;
    for (const tag of rest.matchAll(/<div\b|<\/div>/g)) {
        depth += tag[0] === '</div>' ? -1 : 1;
        if (depth === 0) {
            return rest.slice(0, tag.index + tag[0].length);
        }
    }
    throw new Error('unclosed meta line in ' + row);
}

Deno.test('a message\'s actions sit on its name\'s line', () => {
    const open = sent(TONY, 'Open for edit.');
    const shown = sent(TONY, 'Shown.');
    const list = buildChatMessages({
        messages: [open, shown],
        members: MEMBERS,
        me: TONY,
        isAdmin: false,
        editing: { id: open.id, text: 'Half typed', locked: false },
        busy: false,
    }).toString();
    const meta = metaOf(rowOf(list, shown.id));
    assertStringIncludes(meta, 'Tony Stark');
    assertStringIncludes(meta, EDIT_OPEN);
    assertStringIncludes(meta, DELETE_OPEN);
    const editedRow = rowOf(list, open.id);
    assert(!editedRow.includes(EDIT_OPEN), editedRow);
    assert(!editedRow.includes(DELETE_OPEN), editedRow);
});

Deno.test('the section frames the list, composer, and dialog', () => {
    const section = buildChatSection().toString();
    assertMatch(section, /<h3[^>]*>Chat<\/h3>/);
    assertMatch(section, /<ol[^>]*data-chat-messages[^>]*><\/ol>/);
    assertMatch(section, /<textarea[^>]*id="chat-composer"/);
    assertMatch(
        section,
        /<button[^>]*id="chat-send-btn"[^>]*disabled[^>]*>Send/,
    );
    assertMatch(
        section,
        /<dialog id="confirm-delete-chat-message-dialog"/,
    );
    assertStringIncludes(section, 'Delete message?');
    assertStringIncludes(
        section,
        'This removes the message and its edits from the chat.',
    );
    assertStringIncludes(
        section,
        'data-dialog-cancel="confirm-delete-chat-message"',
    );
    assertMatch(
        section,
        new RegExp(
            'class="btn btn-destructive"\\s+'
            + 'data-action="confirm-delete-chat-message"',
        ),
    );
});
