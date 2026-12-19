import { assertEquals, assertStrictEquals } from '@std/assert';
import { STARK_ORGANIZATION } from
    '../api/mock-data/seed-constants.ts';
import { WO01_ID } from '../api/mock-data/seed-message-pairs.ts';
import {
    deleteWorkOrderChatMessage,
    getWorkOrderChat,
    putWorkOrderChatMessage,
    subscribeWorkOrderChatChanges,
    toChatMessage,
} from '../client/work-orders-chat.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { responseMessage } from './fixtures/response-message.ts';
import { recordedContext } from './in-page-facade.ts';
import { seededMockDb } from './mock-seed.ts';
import { organizationToken } from './token-fixtures.ts';

// The work order's chat through the client: each verb's
// request as the transport sent it, against a copy of the
// seed, whose organization admin writes in its work order.

const CHAT = '/api/organizations/' + STARK_ORGANIZATION
    + '/work-orders/' + WO01_ID + '/chat/';
const T0 = '2026-01-01T00:00:00.000000Z';
const T1 = '2026-01-01T00:05:00.000000Z';
const UNTRIMMED = '  - first\n  - second\n\n';

async function recorded() {
    return recordedContext(
        await seededMockDb(), await organizationToken(),
    );
}

Deno.test('the chat read sends GET on the chat', async () => {
    const { ctx, sent } = await recorded();
    await getWorkOrderChat(ctx, WO01_ID);
    assertEquals(
        sent.map((r) => [r.method, r.path, r.ifMatch, r.body]),
        [['GET', CHAT, null, null]],
    );
});

Deno.test('a send latches creates and sends its text untrimmed',
async () => {
    const { ctx, sent } = await recorded();
    const id = generateIdentifier();
    const body = { text: UNTRIMMED, sent_at: T0, at: T0 };
    await putWorkOrderChatMessage(ctx, WO01_ID, id, body, 'creates');
    assertEquals(
        sent.map((r) => [r.method, r.path, r.ifMatch, r.ifNoneMatch]),
        [['PUT', CHAT + id, null, '*']],
    );
    assertEquals(JSON.parse(sent[0]!.body!), body);
    const [stored] = await getWorkOrderChat(ctx, WO01_ID);
    assertStrictEquals(stored!.body().toValue().text, UNTRIMMED);
});

Deno.test('an edit latches the held message', async () => {
    const { ctx, sent } = await recorded();
    const id = generateIdentifier();
    const held = await putWorkOrderChatMessage(
        ctx, WO01_ID, id, { text: 'Once', sent_at: T0, at: T0 },
        'creates',
    );
    sent.length = 0;
    const body = { text: UNTRIMMED, sent_at: T0, at: T1 };
    await putWorkOrderChatMessage(ctx, WO01_ID, id, body, held);
    assertEquals(
        sent.map((r) => [r.method, r.path, r.ifMatch, r.ifNoneMatch]),
        [['PUT', CHAT + id, held.query('header.etag').toText(), null]],
    );
    assertEquals(JSON.parse(sent[0]!.body!), body);
});

Deno.test('a delete latches the held message', async () => {
    const { ctx, sent } = await recorded();
    const id = generateIdentifier();
    const held = await putWorkOrderChatMessage(
        ctx, WO01_ID, id, { text: 'Gone', sent_at: T0, at: T0 },
        'creates',
    );
    sent.length = 0;
    await deleteWorkOrderChatMessage(ctx, WO01_ID, held);
    assertEquals(
        sent.map((r) => [r.method, r.path, r.ifMatch, r.body]),
        [['DELETE', CHAT + id, held.query('header.etag').toText(),
            null]],
    );
});

Deno.test('each write notifies the chat once', async () => {
    const { ctx } = await recorded();
    let heard = 0;
    const unsubscribe = subscribeWorkOrderChatChanges(() => {
        heard += 1;
    });
    try {
        const id = generateIdentifier();
        const sent = await putWorkOrderChatMessage(
            ctx, WO01_ID, id, { text: 'One', sent_at: T0, at: T0 },
            'creates',
        );
        assertStrictEquals(heard, 1);
        const edited = await putWorkOrderChatMessage(
            ctx, WO01_ID, id, { text: 'Two', sent_at: T0, at: T1 },
            sent,
        );
        assertStrictEquals(heard, 2);
        await deleteWorkOrderChatMessage(ctx, WO01_ID, edited);
        assertStrictEquals(heard, 3);
        await getWorkOrderChat(ctx, WO01_ID);
        assertStrictEquals(heard, 3);
    } finally {
        unsubscribe();
    }
});

Deno.test('a chat message reads its writer from the requester line',
() => {
    const id = generateIdentifier();
    const writer = generateIdentifier();
    const message = responseMessage(
        { id, text: UNTRIMMED, sent_at: T0, at: T1 },
        { 'requester-identity-id': writer },
    );
    const { message: kept, ...fields } = toChatMessage(message);
    assertStrictEquals(kept, message);
    assertEquals(fields, {
        id, text: UNTRIMMED, sentAt: T0, at: T1, writerId: writer,
    });
});
