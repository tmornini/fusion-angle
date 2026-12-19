import {
    assert,
    assertAlmostEquals,
    assertEquals,
    assertNotStrictEquals,
    assertStrictEquals,
} from '@std/assert';
import { buildMembers } from '../../api/mock-data/members.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import {
    deleteWorkOrderChatMessage,
    deleteWorkOrderClaim,
    getWorkOrderChat,
    getWorkOrders,
    putWorkOrderChatMessage,
    putWorkOrderClaim,
    toChatMessage,
    type ChatMessage,
    type RequestContext,
} from '../../client/index.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';
import {
    HTTP_CREATED,
    HTTP_FORBIDDEN,
    HTTP_GONE,
    HTTP_NO_CONTENT,
    HTTP_OK,
    HTTP_PRECONDITION_FAILED,
    HTTP_SERVICE_UNAVAILABLE,
} from '../../shared/http-errors.ts';
import { nowUtc, type Id } from '../../shared/types.ts';
import { inPageContext } from '../in-page-facade.ts';
import { organizationToken } from '../token-fixtures.ts';
import { TEST_COMMIT } from '../fixtures/running-commit.ts';
import {
    ADMIN_EMAIL,
    SECOND_EMAIL,
    VIEWPORT,
    adminToken,
    fill,
    recordRequests,
    signIn,
    startOrigin,
    stays,
    useBrowser,
    withAdminPage,
    withHeldRequests,
    withMemberPage,
    withTimeout,
    type Origin,
    type Page,
    type PausedRequest,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { pollUntil } from '../../web-app/app/cdp-client.ts';

// The chat under the open work order. No chat is seeded, so
// each case starts from an empty one and writes its own:
// through the page, or through the API as the member a case
// names.

const browser = useBrowser();

// A seeded Customer Onboarding work order at Data Capture,
// available to the organization admin.
const DATA_CAPTURE = 'gButmqAicxcpsNuiTYQNKA';
// Marcus Johnson, the member besides the organization
// admin whom Data Capture lists.
const DATA_CAPTURE_MEMBER_EMAIL = seedAddress('marcus.johnson');
const COMPANY_NAME_ID = 'CPJmMPXRaBIiNdGBofUPVg';

const CHAT = '#work-order-chat';
const COMPOSER = '#chat-composer';
const SEND = '#chat-send-btn';
const EDIT_FIELD = `${CHAT} [data-chat-edit]`;
const SAVE = `${CHAT} [data-chat-save]`;
const CANCEL = `${CHAT} [data-chat-cancel]`;
const RETRY = `${CHAT} [data-chat-retry]`;
const DIALOG = '#confirm-delete-chat-message-dialog';
const CONFIRM = '[data-action="confirm-delete-chat-message"]';
const DIALOG_CANCEL =
    '[data-dialog-cancel="confirm-delete-chat-message"]';
const EDIT_OPEN = '[data-chat-edit-open]';
const DELETE_OPEN =
    '[data-dialog-open="confirm-delete-chat-message"]';
// The chat's requests on the wire, its read and its writes.
const CHAT_REQUESTS = '*/chat/*';
// The member map's, which every chat read reads beside the
// chat.
const MEMBERSHIPS_REQUESTS = '*/memberships/*';
// How long a ring is given to reach the page and paint.
const BELL_SETTLE_MS = 1500;
// How long a click is given to repaint what it would.
const SETTLE_MS = 600;
const ANSWER_TIMEOUT_MS = 10_000;

function memberOf(email: string): { id: string; name: string } {
    const member = buildMembers().find((m) => m.email === email);
    assert(member !== undefined, email);
    return { id: member.id, name: member.name };
}

// The second identity's token: a plain member's.
function memberToken(): Promise<string> {
    return organizationToken(
        memberOf(SECOND_EMAIL).id, STARK_ORGANIZATION,
    );
}

async function adminContext(
    origin: Origin,
): Promise<RequestContext> {
    return inPageContext(origin.db, await adminToken());
}

async function memberContext(
    origin: Origin,
): Promise<RequestContext> {
    return inPageContext(origin.db, await memberToken());
}

// Through the API: a message sent to the work order's chat.
async function sendMessage(
    ctx: RequestContext, text: string,
): Promise<Id> {
    const id = generateIdentifier();
    const at = nowUtc();
    await putWorkOrderChatMessage(
        ctx, DATA_CAPTURE, id, { text, sent_at: at, at }, 'creates',
    );
    return id;
}

// Through the API: the chat as it is stored now.
async function storedChat(
    ctx: RequestContext,
): Promise<ChatMessage[]> {
    return (await getWorkOrderChat(ctx, DATA_CAPTURE))
        .map(toChatMessage);
}

async function storedMessage(
    ctx: RequestContext, id: Id,
): Promise<ChatMessage> {
    const found = (await storedChat(ctx)).find((m) => m.id === id);
    assert(found !== undefined, id);
    return found;
}

// Through the API: an edit of the message as it stands now,
// its sent_at kept and its at moved.
async function editMessage(
    ctx: RequestContext, id: Id, text: string,
): Promise<void> {
    const held = await storedMessage(ctx, id);
    await putWorkOrderChatMessage(
        ctx, DATA_CAPTURE, id,
        { text, sent_at: held.sentAt, at: nowUtc() },
        held.message,
    );
}

async function deleteMessage(
    ctx: RequestContext, id: Id,
): Promise<void> {
    const held = await storedMessage(ctx, id);
    await deleteWorkOrderChatMessage(
        ctx, DATA_CAPTURE, held.message,
    );
}

// Pages signed in as each email, in a context apiece, on one
// origin.
async function withPages(
    emails: readonly string[],
    fn: (pages: readonly Page[], origin: Origin) => Promise<void>,
): Promise<void> {
    await withTimeout((async () => {
        const origin = await startOrigin({ commit: TEST_COMMIT });
        const pages: Page[] = [];
        try {
            for (const email of emails) {
                const page = await browser.get().newPage();
                pages.push(page);
                await signIn(page, origin, email);
            }
            await fn(pages, origin);
        } finally {
            try {
                for (const page of pages) {
                    await browser.get().disposeContext(
                        page.contextId,
                    );
                }
            } finally {
                await origin.close();
            }
        }
    })(), 'withPages');
}

// A chat request the page sent, with the status the origin
// answered it: none while it is unanswered, and none ever
// for one that failed on the wire.
type ChatRequest = {
    readonly method: string;
    // The message the request names, or none for the chat.
    readonly id: string;
    status: number | undefined;
};

// Every chat write the page sends while fn runs, in order.
function recordingChatWrites(
    page: Page,
    fn: (writes: readonly ChatRequest[]) => Promise<void>,
): Promise<void> {
    return recordingChatRequests(
        page, (method) => method !== 'GET', fn,
    );
}

// Every chat read the page sends while fn runs, in order.
function recordingChatReads(
    page: Page,
    fn: (reads: readonly ChatRequest[]) => Promise<void>,
): Promise<void> {
    return recordingChatRequests(
        page, (method) => method === 'GET', fn,
    );
}

async function recordingChatRequests(
    page: Page,
    records: (method: string) => boolean,
    fn: (requests: readonly ChatRequest[]) => Promise<void>,
): Promise<void> {
    const writes: ChatRequest[] = [];
    const byRequest = new Map<string, ChatRequest>();
    const offSent = page.session.client.on(
        'Network.requestWillBeSent',
        (params, sessionId) => {
            if (sessionId !== page.session.sessionId) return;
            const event = params as {
                readonly requestId: string;
                readonly request: {
                    readonly method: string;
                    readonly url: string;
                };
            };
            const path = new URL(event.request.url).pathname;
            const at = path.indexOf('/chat/');
            if (at === -1 || !records(event.request.method)) {
                return;
            }
            const write: ChatRequest = {
                method: event.request.method,
                id: path.slice(at + '/chat/'.length),
                status: undefined,
            };
            byRequest.set(event.requestId, write);
            writes.push(write);
        },
    );
    const offAnswered = page.session.client.on(
        'Network.responseReceived',
        (params, sessionId) => {
            if (sessionId !== page.session.sessionId) return;
            const event = params as {
                readonly requestId: string;
                readonly response: { readonly status: number };
            };
            const write = byRequest.get(event.requestId);
            if (write !== undefined) {
                write.status = event.response.status;
            }
        },
    );
    try {
        await fn(writes);
    } finally {
        offSent();
        offAnswered();
    }
}

// The page's chat write at `index`, once the origin has
// answered it.
function answerTo(
    writes: readonly ChatRequest[], index: number,
): Promise<ChatRequest> {
    return pollUntil<ChatRequest>(
        `the answer to chat write ${index}`,
        ANSWER_TIMEOUT_MS,
        () => Promise.resolve(
            writes[index]?.status === undefined
                ? null
                : writes[index],
        ),
    );
}

// How many of the recorded requests the origin has answered.
function answered(requests: readonly ChatRequest[]): number {
    return requests
        .filter((request) => request.status !== undefined).length;
}

async function untilAnswered(
    requests: readonly ChatRequest[], count: number,
): Promise<void> {
    await pollUntil<true>(
        `${count} chat requests answered`,
        ANSWER_TIMEOUT_MS,
        () => Promise.resolve(answered(requests) >= count || null),
    );
}

function q(selector: string): string {
    return `document.querySelector(${JSON.stringify(selector)})`;
}

function rowOf(id: string): string {
    return `${CHAT} [data-chat-message-id="${id}"]`;
}

// The name a message shows over its text.
function nameOn(id: string): string {
    return `${q(rowOf(id) + ' .chat-message-meta .font-semibold')}`
        + `?.textContent`;
}

function textOn(id: string): string {
    return `${q(rowOf(id) + ' .chat-message-text')}`
        + `?.textContent.trim()`;
}

function markedEdited(id: string): string {
    return `${q(rowOf(id) + ' .chat-message-meta')}`
        + `?.textContent.includes('edited') === true`;
}

// Whether a message shows Edit and Delete: both, or neither.
function offersWrites(id: string, offered: boolean): string {
    const shown = offered ? '!==' : '===';
    return `${q(rowOf(id))} !== null`
        + ` && ${q(rowOf(id) + ' ' + EDIT_OPEN)} ${shown} null`
        + ` && ${q(rowOf(id) + ' ' + DELETE_OPEN)} ${shown} null`;
}

const ROW_IDS = `[...document.querySelectorAll(`
    + `'${CHAT} [data-chat-message-id]')]`
    + `.map((row) => row.dataset.chatMessageId)`;

// Each message's text as the chat shows it, oldest first. A
// message open in its edit shows none.
const TEXTS = `[...document.querySelectorAll(`
    + `'${CHAT} [data-chat-message-id]')].map((row) => `
    + `row.querySelector('.chat-message-text')`
    + `?.textContent.trim() ?? null)`;

function chatShows(texts: readonly (string | null)[]): string {
    return `JSON.stringify(${TEXTS}) === `
        + JSON.stringify(JSON.stringify(texts));
}

const CHAT_EMPTY = `${q(CHAT)}?.textContent`
    + `.includes('No messages yet.') === true`
    + ` && ${q(`${CHAT} [data-chat-message-id]`)} === null`;

function toastSays(text: string): string {
    return `[...document.querySelectorAll('.toast')]`
        + `.some((t) => t.textContent.includes(`
        + `${JSON.stringify(text)}))`;
}

function boxHolds(id: string): string {
    return `document.querySelector(`
        + `'#work-order-box #work-order-header .badge-neutral')`
        + `?.textContent.includes(${JSON.stringify(id)}) === true`;
}

// The open work order's chat has been read and painted: its
// list holds a row, a message's or the empty note's.
async function untilChatRead(page: Page): Promise<void> {
    await page.until(
        `${q(`${CHAT} [data-chat-messages] > li`)} !== null`,
        `the chat read in ${CHAT}`,
    );
}

// The Workbox with the work order open by its address, as a
// link opens it: any member reads it there, on its step's
// roster or not.
async function openChat(page: Page, origin: Origin): Promise<void> {
    await page.navigate(registryUrl(
        origin.baseUrl, 'workbox', 'id=' + DATA_CAPTURE,
    ));
    await page.ready('workbox');
    await page.until(boxHolds(DATA_CAPTURE), 'the box holds it');
    await untilChatRead(page);
}

// The chat sits under the box, below the panel's fold: a
// person scrolls a control into view, then clicks it.
async function press(page: Page, selector: string): Promise<void> {
    await page.evaluate(
        `${q(selector)}.scrollIntoView({ block: 'center' })`,
    );
    await page.click(selector);
}

// Whether focus sits on the control a selector names.
function holdsFocus(selector: string): string {
    return `(document.activeElement !== null`
        + ` && document.activeElement === ${q(selector)})`;
}

// A keyboard's press of a control: focus on it, then Space.
async function activate(page: Page, selector: string): Promise<void> {
    await page.evaluate(`${q(selector)}.focus()`);
    assert(
        await page.evaluate<boolean>(holdsFocus(selector)),
        'focus on ' + selector,
    );
    await page.key(' ');
}

// A press that moves no focus, as a click is in Safari and
// an activation by assistive technology anywhere: focus
// stays where the person left it.
function pressKeepingFocus(
    page: Page, selector: string,
): Promise<unknown> {
    return page.evaluate(`${q(selector)}.click()`);
}

// Types a draft into the empty composer.
async function draft(page: Page, text: string): Promise<void> {
    await press(page, COMPOSER);
    await page.type(text);
    await page.until(
        `${q(COMPOSER)}.value === ${JSON.stringify(text)}`,
        'the draft typed',
    );
}

function composerHolds(page: Page): Promise<string> {
    return page.evaluate<string>(`${q(COMPOSER)}.value`);
}

// Send is enabled: the composer holds a draft that is not
// blank, no edit is open, and no write is in flight.
async function untilSendEnabled(page: Page): Promise<void> {
    await page.until(
        `${q(SEND)}?.disabled === false`, 'Send enabled',
    );
}

// A send the server stored and the page never heard of. The
// page's PUT is held before it leaves; the same request goes
// to the origin as the page's own identity, which stores it;
// then the held one fails. Answers the message's id.
async function loseSendAnswer(
    page: Page, token: string,
): Promise<Id> {
    const sent: PausedRequest[] = [];
    await withHeldRequests(
        page, CHAT_REQUESTS,
        (request) => {
            if (request.method !== 'PUT') return false;
            sent.push(request);
            return true;
        },
        async (hold) => {
            await press(page, SEND);
            const held = await hold.next();
            const request = sent[0];
            assert(
                request !== undefined
                && request.postData !== undefined,
            );
            const stored = await fetch(request.url, {
                method: 'PUT',
                headers: {
                    'authorization': 'Bearer ' + token,
                    'content-type': 'application/json',
                    'if-none-match': '*',
                    'operation-id': generateIdentifier(),
                },
                body: request.postData,
            });
            await stored.body?.cancel();
            assertStrictEquals(stored.status, HTTP_CREATED);
            await hold.fail(held);
        },
    );
    const id = new URL(sent[0]!.url).pathname.split('/').at(-1);
    assert(id !== undefined && id !== '');
    // The page tells the failed send and lets go of it.
    await page.until(
        toastSays('Failed to send message'), 'the failed send told',
    );
    await untilSendEnabled(page);
    return id;
}

function cardSelector(id: string): string {
    return `[data-work-order-card="${id}"]`;
}

async function openRow(page: Page, id: string): Promise<void> {
    await page.evaluate(
        `${q(cardSelector(id))}.scrollIntoView({ block: 'center' })`,
    );
    await page.click(cardSelector(id));
    await page.until(boxHolds(id), 'the box holds ' + id);
}

function search(page: Page, text: string): Promise<unknown> {
    return page.evaluate(
        `(() => { const box = document.getElementById(`
        + `'workbox-search');`
        + ` box.value = ${JSON.stringify(text)};`
        + ` box.dispatchEvent(new Event('input',`
        + ` { bubbles: true })); })()`,
    );
}

Deno.test('the chat follows the box', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const ctx = await adminContext(origin);
        await sendMessage(ctx, 'Only here');
        await page.navigate(registryUrl(origin.baseUrl, 'workbox'));
        await page.ready('workbox');
        await page.until(
            `${q(cardSelector(DATA_CAPTURE))} !== null`,
            'the work order listed',
        );
        await openRow(page, DATA_CAPTURE);
        await page.until(
            chatShows(['Only here']), 'the open work order\'s chat',
        );
        assert(await page.evaluate<boolean>(
            `${q(CHAT)}.checkVisibility()`,
        ));
        // A click on the open row opens nothing new: the
        // draft stays. Another row is the person's own move.
        await draft(page, 'Typed here');
        await openRow(page, DATA_CAPTURE);
        await stays(page, `${q(COMPOSER)}?.value`, SETTLE_MS);
        assertStrictEquals(await composerHolds(page), 'Typed here');
        const other = await page.evaluate<string>(
            `[...document.querySelectorAll(`
            + `'#work-order-lists [data-work-order-card]')]`
            + `.map((card) => card.dataset.workOrderCard)`
            + `.find((id) => id !== ${JSON.stringify(DATA_CAPTURE)})`,
        );
        await openRow(page, other);
        await page.until(CHAT_EMPTY, 'the other work order\'s chat');
        assert(await page.evaluate<boolean>(
            `${q(CHAT)}.checkVisibility()`,
        ));
        assertStrictEquals(await composerHolds(page), '');
        await search(page, 'no such work order');
        await page.until(
            `document.getElementById('work-order-box')`
            + `.textContent.includes('No work order is open')`,
            'the empty box',
        );
        await page.until(
            `${q(CHAT)}.hidden === true`
            + ` && !${q(CHAT)}.checkVisibility()`,
            'the chat hidden',
        );
        // No rule of the section's own outranks its hidden.
        assertStrictEquals(
            await page.evaluate<string>(
                `getComputedStyle(${q(CHAT)}).display`,
            ),
            'none',
        );
    });
});

Deno.test(
    'a ring keeps the typed values and the draft, focus and'
    + ' selection included',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const sarah = memberOf(SECOND_EMAIL);
            const sarahCtx = await memberContext(origin);
            await openChat(page, origin);
            await page.click('#work-order-claim-btn');
            const fieldAt = `#work-order-box [data-attribute-id="${
                COMPANY_NAME_ID}"]`;
            const field = q(fieldAt);
            await page.until(
                `document.getElementById('work-order-claim-btn')`
                + `?.dataset.claim === 'release'`
                + ` && ${field}?.disabled === false`,
                'claimed, its fields open',
            );
            // Focus in the box: the chat's own paint of a
            // message rung in leaves it, and the field, alone.
            await press(page, fieldAt);
            await page.evaluate(
                `(() => { const field = ${field};`
                + ` field.value = 'Typed Co';`
                + ` field.setSelectionRange(1, 5);`
                + ` field.dataset.held = 'before'; })()`,
            );
            const fieldKept = `JSON.stringify([`
                + `document.activeElement?.dataset.attributeId,`
                + ` document.activeElement?.dataset.held,`
                + ` document.activeElement?.value,`
                + ` document.activeElement?.selectionStart,`
                + ` document.activeElement?.selectionEnd])`;
            const fieldBefore =
                await page.evaluate<string>(fieldKept);
            assertEquals(JSON.parse(fieldBefore), [
                COMPANY_NAME_ID, 'before', 'Typed Co', 1, 5,
            ]);
            const first = await sendMessage(sarahCtx, 'From Sarah');
            await page.until(
                chatShows(['From Sarah']), 'the message rung in',
            );
            assertStrictEquals(
                await page.evaluate<string>(nameOn(first)),
                sarah.name,
            );
            await stays(page, fieldKept, BELL_SETTLE_MS);
            assertStrictEquals(
                await page.evaluate<string>(fieldKept), fieldBefore,
            );
            // Focus in the composer: the next one leaves the
            // draft, its selection, and the field's value.
            await draft(page, 'A draft kept whole');
            await page.evaluate(
                `${q(COMPOSER)}.setSelectionRange(2, 7)`,
            );
            const kept = `JSON.stringify([`
                + `${field}?.value, ${q(COMPOSER)}?.value,`
                + ` document.activeElement?.id,`
                + ` ${q(COMPOSER)}?.selectionStart,`
                + ` ${q(COMPOSER)}?.selectionEnd])`;
            const before = await page.evaluate<string>(kept);
            assertEquals(JSON.parse(before), [
                'Typed Co', 'A draft kept whole', 'chat-composer',
                2, 7,
            ]);
            await sendMessage(sarahCtx, 'And again');
            await page.until(
                chatShows(['From Sarah', 'And again']),
                'the second message rung in',
            );
            await stays(page, kept, BELL_SETTLE_MS);
            assertStrictEquals(
                await page.evaluate<string>(kept), before,
            );
        });
    },
);

Deno.test(
    'a box repaint leaves the chat\'s focus, selection, and'
    + ' typed text alone',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            const marcus = memberOf(DATA_CAPTURE_MEMBER_EMAIL);
            const marcusCtx = inPageContext(
                origin.db,
                await organizationToken(
                    marcus.id, STARK_ORGANIZATION,
                ),
            );
            const id = await sendMessage(ctx, 'Mine');
            await openChat(page, origin);
            await draft(page, 'A draft kept whole');
            await press(page, rowOf(id) + ' ' + EDIT_OPEN);
            await page.waitFor(EDIT_FIELD);
            await fill(page, EDIT_FIELD, 'Mine, half typed');
            await page.evaluate(
                `(() => { const edit = ${q(EDIT_FIELD)};`
                + ` edit.setSelectionRange(1, 4);`
                + ` edit.dataset.held = 'before'; })()`,
            );
            // The focused control is the one marked before the
            // box repainted, never one drawn in its place.
            const editKept = `JSON.stringify([`
                + `document.activeElement?.dataset.held,`
                + ` document.activeElement?.value,`
                + ` document.activeElement?.selectionStart,`
                + ` document.activeElement?.selectionEnd,`
                + ` ${q(COMPOSER)}?.value])`;
            const editBefore = await page.evaluate<string>(editKept);
            assertEquals(JSON.parse(editBefore), [
                'before', 'Mine, half typed', 1, 4,
                'A draft kept whole',
            ]);
            // Another member's claim rings the work order: the
            // box reads it again and repaints.
            const claimed = (await getWorkOrders(marcusCtx)).find(
                (wo) => wo.id === DATA_CAPTURE,
            );
            assert(claimed !== undefined);
            const held = await putWorkOrderClaim(marcusCtx, claimed);
            await page.until(
                `document.getElementById('work-order-claim')`
                + `?.textContent.includes(${
                    JSON.stringify('Claimed by ' + marcus.name)
                }) === true`,
                'the box repainted with his claim',
            );
            await stays(page, editKept, BELL_SETTLE_MS);
            assertStrictEquals(
                await page.evaluate<string>(editKept), editBefore,
            );
            await press(page, CANCEL);
            await page.until(
                `${q(EDIT_FIELD)} === null`, 'the edit closed',
            );
            await press(page, COMPOSER);
            await page.evaluate(
                `(() => { const composer = ${q(COMPOSER)};`
                + ` composer.setSelectionRange(2, 7);`
                + ` composer.dataset.held = 'before'; })()`,
            );
            const draftKept = `JSON.stringify([`
                + `document.activeElement?.id,`
                + ` document.activeElement?.dataset.held,`
                + ` document.activeElement?.value,`
                + ` document.activeElement?.selectionStart,`
                + ` document.activeElement?.selectionEnd])`;
            const draftBefore =
                await page.evaluate<string>(draftKept);
            assertEquals(JSON.parse(draftBefore), [
                'chat-composer', 'before', 'A draft kept whole',
                2, 7,
            ]);
            await deleteWorkOrderClaim(marcusCtx, held);
            await page.until(
                `document.getElementById('work-order-claim-btn')`
                + `?.dataset.claim === 'claim'`,
                'the box repainted with his release',
            );
            await stays(page, draftKept, BELL_SETTLE_MS);
            assertStrictEquals(
                await page.evaluate<string>(draftKept), draftBefore,
            );
        });
    },
);

Deno.test('send, edit, and delete paint at once', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await recordingChatWrites(page, async (writes) => {
            const admin = memberOf(ADMIN_EMAIL);
            await openChat(page, origin);
            await page.until(CHAT_EMPTY, 'an empty chat');
            assert(await page.evaluate<boolean>(
                `${q(SEND)}.disabled`,
            ));
            await draft(page, 'First');
            await untilSendEnabled(page);
            await press(page, SEND);
            const sent = await answerTo(writes, 0);
            assertEquals(
                [sent.method, sent.status], ['PUT', HTTP_CREATED],
            );
            await page.until(chatShows(['First']), 'the sent message');
            assertEquals(
                await page.evaluate<string[]>(ROW_IDS), [sent.id],
            );
            assertStrictEquals(
                await page.evaluate<string>(nameOn(sent.id)),
                admin.name,
            );
            assert(!await page.evaluate<boolean>(
                markedEdited(sent.id),
            ));
            await page.until(
                `${q(COMPOSER)}.value === ''`
                + ` && ${q(SEND)}.disabled`,
                'the composer cleared, Send disabled',
            );
            // A draft waits in the composer through an edit.
            await draft(page, 'A draft');
            await untilSendEnabled(page);
            await press(page, rowOf(sent.id) + ' ' + EDIT_OPEN);
            await page.until(
                `${q(EDIT_FIELD)}?.value === 'First'`
                + ` && ${q(SEND)}.disabled`,
                'the edit open on its text, Send disabled',
            );
            await fill(page, EDIT_FIELD, 'First, edited');
            await press(page, SAVE);
            const saved = await answerTo(writes, 1);
            assertEquals(
                [saved.method, saved.id, saved.status],
                ['PUT', sent.id, HTTP_OK],
            );
            await page.until(
                chatShows(['First, edited'])
                + ` && ${markedEdited(sent.id)}`,
                'the edit shown, marked edited',
            );
            await untilSendEnabled(page);
            assertStrictEquals(await composerHolds(page), 'A draft');
            await press(page, rowOf(sent.id) + ' ' + DELETE_OPEN);
            await page.until(
                `${q(DIALOG)}.open === true`, 'the delete dialog',
            );
            await page.click(CONFIRM);
            const removed = await answerTo(writes, 2);
            assertEquals(
                [removed.method, removed.id, removed.status],
                ['DELETE', sent.id, HTTP_NO_CONTENT],
            );
            await page.until(CHAT_EMPTY, 'the message gone');
            assert(!await page.evaluate<boolean>(
                `${q(DIALOG)}.open`,
            ));
            assertStrictEquals(await composerHolds(page), 'A draft');
        });
    });
});

Deno.test(
    'a write\'s answer paints before the chat is read again',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const admin = memberOf(ADMIN_EMAIL);
            await recordingChatReads(page, async (reads) => {
                await recordingChatWrites(page, async (writes) => {
                    await openChat(page, origin);
                    await draft(page, 'First');
                    // Every chat read from here is held: what
                    // the page shows next it learned from its
                    // own writes' answers.
                    await withHeldRequests(
                        page, CHAT_REQUESTS,
                        (request) => request.method === 'GET',
                        async (hold) => {
                            const read = answered(reads);
                            await press(page, SEND);
                            const sent = await answerTo(writes, 0);
                            assertEquals(
                                [sent.method, sent.status],
                                ['PUT', HTTP_CREATED],
                            );
                            await page.until(
                                chatShows(['First']),
                                'the sent message, from its 201',
                            );
                            assertStrictEquals(
                                await page.evaluate<string>(
                                    nameOn(sent.id),
                                ),
                                admin.name,
                            );
                            const edit = rowOf(sent.id) + ' '
                                + EDIT_OPEN;
                            await press(page, edit);
                            await page.waitFor(EDIT_FIELD);
                            await fill(page, EDIT_FIELD, 'Second');
                            await press(page, SAVE);
                            const saved = await answerTo(writes, 1);
                            assertEquals(
                                [saved.method, saved.status],
                                ['PUT', HTTP_OK],
                            );
                            await page.until(
                                chatShows(['Second'])
                                + ` && ${markedEdited(sent.id)}`,
                                'the saved text, from its 200',
                            );
                            // The next save latches that 200's
                            // answer: a stale latch would be 412.
                            await press(page, edit);
                            await page.waitFor(EDIT_FIELD);
                            await fill(page, EDIT_FIELD, 'Third');
                            await press(page, SAVE);
                            const again = await answerTo(writes, 2);
                            assertEquals(
                                [again.method, again.status],
                                ['PUT', HTTP_OK],
                            );
                            await page.until(
                                chatShows(['Third']),
                                'the second save, from its 200',
                            );
                            await press(
                                page, rowOf(sent.id) + ' ' + DELETE_OPEN,
                            );
                            await page.until(
                                `${q(DIALOG)}.open === true`,
                                'the delete dialog',
                            );
                            await page.click(CONFIRM);
                            const removed = await answerTo(writes, 3);
                            assertEquals(
                                [removed.method, removed.status],
                                ['DELETE', HTTP_NO_CONTENT],
                            );
                            await page.until(
                                CHAT_EMPTY, 'the row gone, from its 204',
                            );
                            // No chat read was answered meanwhile.
                            assertStrictEquals(answered(reads), read);
                            assert(hold.heldCount() >= 1);
                            hold.stopHolding();
                            await hold.releaseHeld();
                        },
                    );
                    // The reread still runs, and paints the same.
                    await untilAnswered(reads, reads.length);
                    await stays(page, CHAT_EMPTY, SETTLE_MS);
                    assert(await page.evaluate<boolean>(CHAT_EMPTY));
                });
            });
        });
    },
);

Deno.test(
    'a read sent before a write\'s answer does not undo it',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const sarahCtx = await memberContext(origin);
            await recordingChatReads(page, async (reads) => {
                await recordingChatWrites(page, async (writes) => {
                    await openChat(page, origin);
                    await draft(page, 'Mine');
                    // A chat read is the chat and the member
                    // map together: with the map's GETs held, a
                    // read whose chat GET was answered stays
                    // out.
                    await withHeldRequests(
                        page, MEMBERSHIPS_REQUESTS, () => true,
                        async (hold) => {
                            const read = answered(reads);
                            // Her ring's read: its chat GET is
                            // answered before the page's send,
                            // and so lacks it.
                            await sendMessage(sarahCtx, 'Hers');
                            await untilAnswered(reads, read + 1);
                            await hold.heldAtLeast(1);
                            await press(page, SEND);
                            const sent = await answerTo(writes, 0);
                            assertEquals(
                                [sent.method, sent.status],
                                ['PUT', HTTP_CREATED],
                            );
                            await page.until(
                                chatShows(['Mine']),
                                'the sent message, from its 201',
                            );
                            // The older read lands whole. The
                            // read owed after it goes out, and
                            // waits on its own member map.
                            await hold.releaseHeld();
                            await untilAnswered(reads, read + 2);
                            await stays(
                                page, chatShows(['Mine']), SETTLE_MS,
                            );
                            assert(
                                await page.evaluate<boolean>(
                                    chatShows(['Mine']),
                                ),
                                'the older read undid the send',
                            );
                            hold.stopHolding();
                            await hold.releaseHeld();
                        },
                    );
                    await page.until(
                        chatShows(['Hers', 'Mine']),
                        'both messages, read again',
                    );
                });
            });
        });
    },
);

Deno.test(
    'an open edit holds Edit and Delete on every other row',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            const first = await sendMessage(ctx, 'One');
            const second = await sendMessage(ctx, 'Two');
            await openChat(page, origin);
            const others = [
                rowOf(second) + ' ' + EDIT_OPEN,
                rowOf(second) + ' ' + DELETE_OPEN,
            ];
            const held = (disabled: boolean): string => others
                .map((other) => `${q(other)}?.disabled === ${disabled}`)
                .join(' && ');
            assert(await page.evaluate<boolean>(held(false)));
            await press(page, rowOf(first) + ' ' + EDIT_OPEN);
            await page.waitFor(EDIT_FIELD);
            await fill(page, EDIT_FIELD, 'One, half typed');
            await page.until(
                held(true), 'Edit and Delete held on the other row',
            );
            // A press on either changes nothing: the edit, its
            // row, and its typed text stay, and no dialog opens.
            const kept = `JSON.stringify([`
                + `${q(EDIT_FIELD)}?.value,`
                + ` ${q(EDIT_FIELD)}?.closest('[data-chat-message-id]')`
                + `?.dataset.chatMessageId,`
                + ` document.querySelectorAll(`
                + `${JSON.stringify(EDIT_FIELD)}).length,`
                + ` ${q(DIALOG)}.open])`;
            const before = await page.evaluate<string>(kept);
            assertEquals(JSON.parse(before), [
                'One, half typed', first, 1, false,
            ]);
            for (const other of others) await press(page, other);
            await stays(page, kept, SETTLE_MS);
            assertStrictEquals(
                await page.evaluate<string>(kept), before,
            );
            await press(page, CANCEL);
            await page.until(
                `${q(EDIT_FIELD)} === null && ${held(false)}`
                + ` && ${offersWrites(first, true)}`,
                'the edit closed, Edit and Delete offered again',
            );
        });
    },
);

Deno.test(
    'a write in flight holds Send, Edit, Delete, and Save',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            const first = await sendMessage(ctx, 'One');
            const second = await sendMessage(ctx, 'Two');
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                const rows = [first, second].flatMap((id) => [
                    rowOf(id) + ' ' + EDIT_OPEN,
                    rowOf(id) + ' ' + DELETE_OPEN,
                ]);
                const held = (
                    controls: readonly string[], disabled: boolean,
                ): string => controls
                    .map((each) => `${q(each)}?.disabled === ${disabled}`)
                    .join(' && ');
                // A send out. Its draft is still typed and no
                // edit is open: the write alone holds them.
                await draft(page, 'Three');
                await untilSendEnabled(page);
                await withHeldRequests(
                    page, CHAT_REQUESTS,
                    (request) => request.method === 'PUT',
                    async (hold) => {
                        await press(page, SEND);
                        const out = await hold.next();
                        assert(
                            await page.evaluate<boolean>(
                                held([SEND, ...rows], true),
                            ),
                            'a send out: Send, Edit, and Delete held',
                        );
                        assertStrictEquals(
                            await composerHolds(page), 'Three',
                        );
                        await hold.release(out);
                    },
                );
                const sent = await answerTo(writes, 0);
                assertEquals(
                    [sent.method, sent.status], ['PUT', HTTP_CREATED],
                );
                await page.until(
                    held(rows, false),
                    'the 201: Edit and Delete offered again',
                );
                // A save out. The open edit holds Send and the
                // other rows already: the write holds Save.
                await press(page, rowOf(first) + ' ' + EDIT_OPEN);
                await page.waitFor(EDIT_FIELD);
                await fill(page, EDIT_FIELD, 'One, edited');
                await withHeldRequests(
                    page, CHAT_REQUESTS,
                    (request) => request.method === 'PUT',
                    async (hold) => {
                        await press(page, SAVE);
                        const out = await hold.next();
                        assert(
                            await page.evaluate<boolean>(
                                held([SAVE], true),
                            ),
                            'a save out: Save held',
                        );
                        await hold.release(out);
                    },
                );
                const saved = await answerTo(writes, 1);
                assertEquals(
                    [saved.method, saved.status], ['PUT', HTTP_OK],
                );
                await page.until(
                    `${q(EDIT_FIELD)} === null && ${held(rows, false)}`,
                    'the 200: Edit and Delete offered again',
                );
                // A delete out, beside a draft Send would take.
                await draft(page, 'A draft');
                await untilSendEnabled(page);
                await press(page, rowOf(second) + ' ' + DELETE_OPEN);
                await page.until(
                    `${q(DIALOG)}.open === true`, 'the delete dialog',
                );
                await withHeldRequests(
                    page, CHAT_REQUESTS,
                    (request) => request.method === 'DELETE',
                    async (hold) => {
                        await page.click(CONFIRM);
                        const out = await hold.next();
                        assert(
                            await page.evaluate<boolean>(
                                held([SEND, ...rows], true),
                            ),
                            'a delete out: Send, Edit, and Delete held',
                        );
                        await hold.release(out);
                    },
                );
                const removed = await answerTo(writes, 2);
                assertEquals(
                    [removed.method, removed.status],
                    ['DELETE', HTTP_NO_CONTENT],
                );
                await page.until(
                    `${chatShows(['One, edited', 'Three'])} && `
                    + held([SEND, ...rows.slice(0, 2)], false),
                    'the 204: Send, Edit, and Delete offered again',
                );
                assertStrictEquals(writes.length, 3);
            });
        });
    },
);

Deno.test(
    'a write that fails as it paints leaves the chat usable',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const sarahCtx = await memberContext(origin);
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                await page.until(CHAT_EMPTY, 'an empty chat');
                await draft(page, 'Mine');
                await untilSendEnabled(page);
                // A read whose member map is older than its
                // chat lacks a writer seated since. Her ring's
                // read has its roster answered empty, so it
                // lacks every writer: its paint throws, and so
                // does the next write's.
                const readLackingWriters = (text: string): Promise<void> =>
                    withHeldRequests(
                        page, MEMBERSHIPS_REQUESTS,
                        (request) => request.url.includes(
                            '/memberships/?state=accepted',
                        ),
                        async (hold) => {
                            await sendMessage(sarahCtx, text);
                            const roster = await hold.next();
                            hold.stopHolding();
                            await hold.answer(roster, HTTP_NO_CONTENT);
                        },
                    );
                await readLackingWriters('Hers');
                await stays(page, CHAT_EMPTY, SETTLE_MS);
                assert(
                    await page.evaluate<boolean>(CHAT_EMPTY),
                    'the read that lacks its writer painted',
                );
                await press(page, SEND);
                await stays(page, `${q(COMPOSER)}.value`, SETTLE_MS);
                assertStrictEquals(await composerHolds(page), 'Mine');
                assertStrictEquals(writes.length, 0);
                // The next read names every writer, and the
                // chat paints with no write held as in flight.
                const hers = await sendMessage(sarahCtx, 'Hers again');
                await page.until(
                    chatShows(['Hers', 'Hers again']),
                    'the chat, read whole',
                );
                await untilSendEnabled(page);
                assert(
                    await page.evaluate<boolean>(
                        `${q(rowOf(hers) + ' ' + EDIT_OPEN)}`
                        + `?.disabled === false`,
                    ),
                    'Edit held after the failed send',
                );
                assert(
                    await page.evaluate<boolean>(
                        toastSays('Failed to send message'),
                    ),
                    'the failed send told',
                );
                await press(page, SEND);
                const sent = await answerTo(writes, 0);
                assertEquals(
                    [sent.method, sent.status], ['PUT', HTTP_CREATED],
                );
                const whole = ['Hers', 'Hers again', 'Mine'];
                await page.until(
                    chatShows(whole), 'the next send landed',
                );
                // The same under a delete: nothing is sent, it
                // is told, and the read its failure owes
                // paints every row offered again.
                await readLackingWriters('Hers, once more');
                await stays(page, chatShows(whole), SETTLE_MS);
                assert(
                    await page.evaluate<boolean>(chatShows(whole)),
                    'the read that lacks its writers painted',
                );
                const remove = rowOf(sent.id) + ' ' + DELETE_OPEN;
                await press(page, remove);
                await page.until(
                    `${q(DIALOG)}.open === true`, 'the delete dialog',
                );
                await page.click(CONFIRM);
                await page.until(
                    toastSays('Failed to delete message'),
                    'the failed delete told',
                );
                await page.until(
                    `${chatShows([...whole, 'Hers, once more'])}`
                    + ` && ${q(remove)}?.disabled === false`,
                    'the chat read whole, Delete offered again',
                );
                assertStrictEquals(writes.length, 1);
                await press(page, remove);
                await page.until(
                    `${q(DIALOG)}.open === true`,
                    'the delete dialog again',
                );
                await page.click(CONFIRM);
                const removed = await answerTo(writes, 1);
                assertEquals(
                    [removed.method, removed.id, removed.status],
                    ['DELETE', sent.id, HTTP_NO_CONTENT],
                );
                await page.until(
                    chatShows(['Hers', 'Hers again', 'Hers, once more']),
                    'the next delete landed',
                );
            });
        });
    },
);

Deno.test(
    'a send keeps what was typed while it was out',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                await draft(page, 'First thought');
                await withHeldRequests(
                    page, CHAT_REQUESTS,
                    (request) => request.method === 'PUT',
                    async (hold) => {
                        await press(page, SEND);
                        const held = await hold.next();
                        await press(page, COMPOSER);
                        await page.evaluate(
                            `${q(COMPOSER)}.setSelectionRange(`
                            + `'First thought'.length,`
                            + ` 'First thought'.length)`,
                        );
                        await page.type(', and a second');
                        await page.until(
                            `${q(COMPOSER)}.value`
                            + ` === 'First thought, and a second'`,
                            'the revision typed',
                        );
                        await hold.release(held);
                    },
                );
                const sent = await answerTo(writes, 0);
                assertEquals(
                    [sent.method, sent.status], ['PUT', HTTP_CREATED],
                );
                await page.until(
                    chatShows(['First thought']), 'the sent message',
                );
                await untilSendEnabled(page);
                assertStrictEquals(
                    await composerHolds(page),
                    'First thought, and a second',
                );
                // The revision is a new draft, under a new id.
                await press(page, SEND);
                const next = await answerTo(writes, 1);
                assertEquals(
                    [next.method, next.status], ['PUT', HTTP_CREATED],
                );
                assertNotStrictEquals(next.id, sent.id);
                await page.until(
                    chatShows([
                        'First thought',
                        'First thought, and a second',
                    ]),
                    'both messages',
                );
                assertStrictEquals(await composerHolds(page), '');
            });
        });
    },
);

Deno.test(
    'a send answered after another work order opened changes'
    + ' nothing there',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                const other = await page.evaluate<string>(
                    `[...document.querySelectorAll(`
                    + `'#work-order-lists [data-work-order-card]')]`
                    + `.map((card) => card.dataset.workOrderCard)`
                    + `.find((id) => id !== `
                    + `${JSON.stringify(DATA_CAPTURE)})`,
                );
                // The chat now open: its work order, its empty
                // list, its draft, and focus in its composer.
                const there = `JSON.stringify([`
                    + `(${boxHolds(other)}), (${CHAT_EMPTY}),`
                    + ` ${q(COMPOSER)}?.value,`
                    + ` ${holdsFocus(COMPOSER)}])`;
                // The same words go to both chats: an answer
                // that took the open chat for its own would
                // find its text in the composer there.
                const asTyped = [true, true, 'On it', true];
                await draft(page, 'On it');
                await untilSendEnabled(page);
                await withHeldRequests(
                    page, CHAT_REQUESTS,
                    (request) => request.method === 'PUT',
                    async (hold) => {
                        await press(page, SEND);
                        const out = await hold.next();
                        await openRow(page, other);
                        await page.until(
                            CHAT_EMPTY, 'the other work order\'s chat',
                        );
                        await draft(page, 'On it');
                        assertEquals(
                            JSON.parse(
                                await page.evaluate<string>(there),
                            ),
                            asTyped,
                        );
                        await hold.release(out);
                    },
                );
                const sent = await answerTo(writes, 0);
                assertEquals(
                    [sent.method, sent.status], ['PUT', HTTP_CREATED],
                );
                // The answer, its ring, and the read the ring
                // owes change nothing in the chat now open.
                await stays(page, there, BELL_SETTLE_MS);
                assertEquals(
                    JSON.parse(await page.evaluate<string>(there)),
                    asTyped,
                );
                assertEquals(await getWorkOrderChat(ctx, other), []);
                // The message is in the chat it was sent to.
                assertEquals(
                    (await storedChat(ctx)).map((m) => [m.id, m.text]),
                    [[sent.id, 'On it']],
                );
                await openRow(page, DATA_CAPTURE);
                await page.until(
                    chatShows(['On it']),
                    'the first work order\'s chat holds the message',
                );
                assertStrictEquals(writes.length, 1);
            });
        });
    },
);

Deno.test(
    'a save keeps what was typed while it was out',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            const id = await sendMessage(ctx, 'First');
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                await press(page, rowOf(id) + ' ' + EDIT_OPEN);
                await page.waitFor(EDIT_FIELD);
                await fill(page, EDIT_FIELD, 'First, saved');
                const editHolds = `${q(EDIT_FIELD)}?.value`;
                await withHeldRequests(
                    page, CHAT_REQUESTS,
                    (request) => request.method === 'PUT',
                    async (hold) => {
                        await press(page, SAVE);
                        const held = await hold.next();
                        await press(page, EDIT_FIELD);
                        await page.evaluate(
                            `${q(EDIT_FIELD)}.setSelectionRange(`
                            + `'First, saved'.length,`
                            + ` 'First, saved'.length)`,
                        );
                        await page.type(', and more');
                        await page.until(
                            `${editHolds} === 'First, saved, and more'`,
                            'the revision typed',
                        );
                        await hold.release(held);
                    },
                );
                const saved = await answerTo(writes, 0);
                assertEquals(
                    [saved.method, saved.id, saved.status],
                    ['PUT', id, HTTP_OK],
                );
                // The edit stays open on the revision, and the
                // row behind it is the head that save stored.
                await page.until(
                    `${q(SAVE)}?.disabled === false`,
                    'the edit still open, Save offered again',
                );
                assertStrictEquals(
                    await page.evaluate<string>(editHolds),
                    'First, saved, and more',
                );
                assertStrictEquals(
                    (await storedMessage(ctx, id)).text, 'First, saved',
                );
                // The caret is where the person left it: what
                // they type next goes on from there, unclicked.
                await page.type(', still');
                await page.until(
                    `${editHolds}`
                    + ` === 'First, saved, and more, still'`,
                    'typing goes on in place',
                );
                // The next Save latches that 200's answer.
                await press(page, SAVE);
                const next = await answerTo(writes, 1);
                assertEquals(
                    [next.method, next.id, next.status],
                    ['PUT', id, HTTP_OK],
                );
                await page.until(
                    `${q(EDIT_FIELD)} === null && `
                    + chatShows(['First, saved, and more, still']),
                    'the revision saved, the edit closed',
                );
                assertStrictEquals(
                    (await storedMessage(ctx, id)).text,
                    'First, saved, and more, still',
                );
                assertStrictEquals(writes.length, 2);
            });
        });
    },
);

Deno.test(
    'Send waits for a draft that is not blank, and sends it as'
    + ' typed',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const adminCtx = await adminContext(origin);
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                const sendDisabled = `${q(SEND)}.disabled`;
                assertStrictEquals(
                    await page.evaluate<boolean>(sendDisabled), true,
                );
                // Blanks and a line feed show nothing, which
                // the server refuses: Send stays closed.
                await draft(page, '  \n ');
                assertStrictEquals(
                    await page.evaluate<boolean>(sendDisabled), true,
                );
                await press(page, SEND);
                await press(page, COMPOSER);
                await page.evaluate(
                    `${q(COMPOSER)}.setSelectionRange(4, 4)`,
                );
                await page.type('Now it shows');
                await page.until(
                    `${q(COMPOSER)}.value === '  \\n Now it shows'`,
                    'the draft, its leading blanks kept',
                );
                await untilSendEnabled(page);
                await press(page, SEND);
                // The first write is the one Send made once
                // the draft showed something.
                const sent = await answerTo(writes, 0);
                assertEquals(
                    [sent.method, sent.status], ['PUT', HTTP_CREATED],
                );
                await page.until(
                    chatShows(['Now it shows']), 'the sent message',
                );
                assertStrictEquals(
                    (await storedMessage(adminCtx, sent.id)).text,
                    '  \n Now it shows',
                );
                assertStrictEquals(writes.length, 1);
            });
        });
    },
);

Deno.test(
    'an edit over a newer version is told and lands next',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await recordingChatWrites(page, async (writes) => {
                const ctx = await adminContext(origin);
                const id = await sendMessage(ctx, 'Original');
                await openChat(page, origin);
                await press(page, rowOf(id) + ' ' + EDIT_OPEN);
                await page.waitFor(EDIT_FIELD);
                await fill(page, EDIT_FIELD, 'Mine');
                // Another tab of mine edits it first.
                await editMessage(ctx, id, 'Theirs');
                await press(page, SAVE);
                const refused = await answerTo(writes, 0);
                assertEquals(
                    [refused.method, refused.id, refused.status],
                    ['PUT', id, HTTP_PRECONDITION_FAILED],
                );
                await page.until(
                    toastSays('this changed since you opened it'),
                    'the newer version told',
                );
                // The edit is latched on the head the refusal
                // read once Save offers itself again.
                await page.until(
                    `${q(SAVE)}?.disabled === false`,
                    'Save offered again',
                );
                assertStrictEquals(
                    await page.evaluate<string>(
                        `${q(EDIT_FIELD)}.value`,
                    ),
                    'Mine',
                );
                await press(page, SAVE);
                const landed = await answerTo(writes, 1);
                assertEquals(
                    [landed.method, landed.id, landed.status],
                    ['PUT', id, HTTP_OK],
                );
                await page.until(
                    chatShows(['Mine']), 'the edit landed',
                );
                assertStrictEquals(
                    (await storedMessage(ctx, id)).text, 'Mine',
                );
            });
        });
    },
);

Deno.test(
    'an edit refused 412 and cancelled shows the newer version',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await recordingChatWrites(page, async (writes) => {
                const ctx = await adminContext(origin);
                const id = await sendMessage(ctx, 'Original');
                await openChat(page, origin);
                await press(page, rowOf(id) + ' ' + EDIT_OPEN);
                await page.waitFor(EDIT_FIELD);
                await fill(page, EDIT_FIELD, 'Mine');
                // Edited elsewhere, unheard: the refusal alone
                // tells the page of the newer version.
                await origin.withBellMuted(async () => {
                    await editMessage(ctx, id, 'Theirs');
                });
                await press(page, SAVE);
                const refused = await answerTo(writes, 0);
                assertEquals(
                    [refused.method, refused.id, refused.status],
                    ['PUT', id, HTTP_PRECONDITION_FAILED],
                );
                await page.until(
                    `${q(SAVE)}?.disabled === false`,
                    'Save offered again',
                );
                await press(page, CANCEL);
                await page.until(
                    `${q(EDIT_FIELD)} === null`
                    + ` && ${chatShows(['Theirs'])}`,
                    'the newer version shown',
                );
                assertStrictEquals(writes.length, 1);
            });
        });
    },
);

Deno.test(
    'an organization admin edits another member\'s message',
    async () => {
        await withPages(
            [ADMIN_EMAIL, SECOND_EMAIL],
            async (pages, origin) => {
                const adminPage = pages[0]!;
                const memberPage = pages[1]!;
                const admin = memberOf(ADMIN_EMAIL);
                const sarah = memberOf(SECOND_EMAIL);
                const sarahCtx = await memberContext(origin);
                const id = await sendMessage(
                    sarahCtx, 'Sarah wrote this',
                );
                await openChat(adminPage, origin);
                await openChat(memberPage, origin);
                await adminPage.until(
                    offersWrites(id, true),
                    'Edit and Delete for the organization admin',
                );
                assertStrictEquals(
                    await adminPage.evaluate<string>(nameOn(id)),
                    sarah.name,
                );
                await memberPage.until(
                    offersWrites(id, true),
                    'Edit and Delete on its writer\'s page',
                );
                assertStrictEquals(
                    await memberPage.evaluate<string>(nameOn(id)),
                    sarah.name,
                );
                await recordingChatWrites(
                    adminPage, async (writes) => {
                        await press(
                            adminPage, rowOf(id) + ' ' + EDIT_OPEN,
                        );
                        await adminPage.waitFor(EDIT_FIELD);
                        await fill(
                            adminPage, EDIT_FIELD, 'Kind words',
                        );
                        await press(adminPage, SAVE);
                        const saved = await answerTo(writes, 0);
                        assertEquals(
                            [saved.method, saved.id, saved.status],
                            ['PUT', id, HTTP_OK],
                        );
                    },
                );
                await adminPage.until(
                    `${nameOn(id)} === ${JSON.stringify(admin.name)}`
                    + ` && ${textOn(id)} === 'Kind words'`
                    + ` && ${markedEdited(id)}`,
                    'the edit under its new writer\'s name, edited',
                );
                await memberPage.until(
                    `${nameOn(id)} === ${JSON.stringify(admin.name)}`
                    + ` && ${textOn(id)} === 'Kind words'`
                    + ` && ${offersWrites(id, false)}`,
                    'neither button on the member\'s page',
                );
            },
        );
    },
);

Deno.test(
    'a Save with nothing changed sends nothing and closes the edit',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const sarah = memberOf(SECOND_EMAIL);
            const sarahCtx = await memberContext(origin);
            const id = await sendMessage(sarahCtx, 'Sarah wrote this');
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                const edit = rowOf(id) + ' ' + EDIT_OPEN;
                await activate(page, edit);
                await page.until(
                    holdsFocus(EDIT_FIELD), 'the edit open, focus in it',
                );
                // Save on the text the edit opened on closes it
                // as Cancel does.
                await activate(page, SAVE);
                await page.until(
                    `${q(EDIT_FIELD)} === null && ${holdsFocus(edit)}`,
                    'the edit closed, focus on the row\'s Edit',
                );
                assertStrictEquals(writes.length, 0);
            });
            assertEquals(
                JSON.parse(await page.evaluate<string>(
                    `JSON.stringify([${nameOn(id)}, ${textOn(id)},`
                    + ` ${markedEdited(id)}])`,
                )),
                [sarah.name, 'Sarah wrote this', false],
            );
            const stored = await storedMessage(sarahCtx, id);
            assertStrictEquals(stored.at, stored.sentAt);
        });
    },
);

Deno.test('a ring while editing waits', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const ctx = await adminContext(origin);
        const id = await sendMessage(ctx, 'Mine');
        await openChat(page, origin);
        await page.until(
            `${q('[data-work-order-card]')} !== null`, 'the lists',
        );
        await press(page, rowOf(id) + ' ' + EDIT_OPEN);
        await page.waitFor(EDIT_FIELD);
        await fill(page, EDIT_FIELD, 'Mine, half typed');
        // The lists repaint on every ring: a card that lost
        // its mark says this one was heard.
        await page.evaluate(
            `document.querySelectorAll('[data-work-order-card]')`
            + `.forEach((card) => card.dataset.painted = 'before')`,
        );
        await sendMessage(
            await memberContext(origin), 'From Sarah',
        );
        await page.until(
            `${q('[data-work-order-card][data-painted]')} === null`,
            'the ring heard',
        );
        const held = `JSON.stringify([${TEXTS},`
            + ` ${q(EDIT_FIELD)}?.value])`;
        assertEquals(
            JSON.parse(await page.evaluate<string>(held)),
            [[null], 'Mine, half typed'],
        );
        await stays(page, held, BELL_SETTLE_MS);
        await press(page, CANCEL);
        await page.until(
            chatShows(['Mine', 'From Sarah']),
            'the message read once the edit closed',
        );
    });
});

Deno.test(
    'a ring while the delete dialog asks waits for its close',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const sarahCtx = await memberContext(origin);
            const id = await sendMessage(sarahCtx, 'Hers');
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                const remove = rowOf(id) + ' ' + DELETE_OPEN;
                const shows = (text: string): string =>
                    `${textOn(id)} === ${JSON.stringify(text)}`;
                await press(page, remove);
                await page.until(
                    `${q(DIALOG)}.open === true`, 'the delete dialog',
                );
                // She edits her message while the dialog asks
                // about it: the row behind the dialog stays.
                await editMessage(sarahCtx, id, 'Hers, edited');
                await stays(page, shows('Hers'), BELL_SETTLE_MS);
                assert(
                    await page.evaluate<boolean>(shows('Hers')),
                    'the row repainted under the dialog',
                );
                // The dialog's Cancel lets the fresh read paint.
                await page.click(DIALOG_CANCEL);
                await page.until(
                    `${q(DIALOG)}.open === false`
                    + ` && ${shows('Hers, edited')}`,
                    'the row repainted as the dialog closed',
                );
                // Asked again and confirmed: the delete latches
                // the head read under the dialog, the newest.
                await press(page, remove);
                await page.until(
                    `${q(DIALOG)}.open === true`,
                    'the delete dialog again',
                );
                await recordingChatReads(page, async (reads) => {
                    await editMessage(sarahCtx, id, 'Hers, twice');
                    await untilAnswered(reads, 1);
                });
                assert(
                    await page.evaluate<boolean>(shows('Hers, edited')),
                    'the row repainted under the dialog',
                );
                await page.click(CONFIRM);
                const removed = await answerTo(writes, 0);
                assertEquals(
                    [removed.method, removed.id, removed.status],
                    ['DELETE', id, HTTP_NO_CONTENT],
                );
                await page.until(CHAT_EMPTY, 'the message gone');
                assertStrictEquals(writes.length, 1);
            });
        });
    },
);

Deno.test(
    'a lost answer\'s resend stores one message',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await recordingChatWrites(page, async (writes) => {
                const ctx = await adminContext(origin);
                await openChat(page, origin);
                await draft(page, 'Sent once');
                const id = await loseSendAnswer(
                    page, await adminToken(),
                );
                assertStrictEquals(
                    await composerHolds(page), 'Sent once',
                );
                assertEquals(
                    [writes[0]!.id, writes[0]!.status],
                    [id, undefined],
                );
                // The stored send rings this page too. Its row
                // moves Send down as it paints, so the press
                // waits for it.
                await page.until(
                    chatShows(['Sent once']),
                    'the stored send rung in',
                );
                await press(page, SEND);
                const resent = await answerTo(writes, 1);
                assertEquals(
                    [resent.method, resent.id, resent.status],
                    ['PUT', id, HTTP_PRECONDITION_FAILED],
                );
                await page.until(
                    `${q(COMPOSER)}.value === ''`,
                    'the composer cleared',
                );
                await page.until(
                    chatShows(['Sent once']), 'the one message',
                );
                assertEquals(
                    await page.evaluate<string[]>(ROW_IDS), [id],
                );
                assertEquals(
                    (await storedChat(ctx)).map((m) => m.id), [id],
                );
                assertStrictEquals(writes.length, 2);
            });
        });
    },
);

Deno.test(
    'an edit refused 403 or 410 keeps its text with Save'
    + ' disabled',
    async () => {
        await withMemberPage(
            browser.get(), SECOND_EMAIL,
            async (page, origin) => {
                await recordingChatWrites(page, async (writes) => {
                    const adminCtx = await adminContext(origin);
                    const sarahCtx = await memberContext(origin);
                    const adminName = memberOf(ADMIN_EMAIL).name;
                    const rewritten = await sendMessage(
                        sarahCtx, 'To be rewritten',
                    );
                    const removed = await sendMessage(
                        sarahCtx, 'To be deleted',
                    );
                    await openChat(page, origin);
                    // 403: an organization admin rewrote it since.
                    // Her page hears no ring of it, so the read
                    // Cancel paints is the one the refusal owes.
                    await press(page, rowOf(rewritten) + ' ' + EDIT_OPEN);
                    await page.waitFor(EDIT_FIELD);
                    await fill(page, EDIT_FIELD, 'My second thoughts');
                    await origin.withBellMuted(async () => {
                        await editMessage(
                            adminCtx, rewritten, 'Rewritten',
                        );
                    });
                    await press(page, SAVE);
                    const forbidden = await answerTo(writes, 0);
                    assertEquals(
                        [forbidden.id, forbidden.status],
                        [rewritten, HTTP_FORBIDDEN],
                    );
                    await page.until(
                        toastSays('Forbidden'), 'the 403 told',
                    );
                    await page.until(
                        `${q(SAVE)}?.disabled === true`
                        + ` && ${q(CANCEL)}?.disabled === false`,
                        'Save disabled, Cancel offered',
                    );
                    const editHolds = `${q(EDIT_FIELD)}?.value`;
                    assertStrictEquals(
                        await page.evaluate<string>(editHolds),
                        'My second thoughts',
                    );
                    await stays(page, editHolds, BELL_SETTLE_MS);
                    assert(await page.evaluate<boolean>(
                        `${q(SAVE)}.disabled`,
                    ));
                    await press(page, CANCEL);
                    await page.until(
                        `${nameOn(rewritten)} === ${
                            JSON.stringify(adminName)}`
                        + ` && ${textOn(rewritten)} === 'Rewritten'`
                        + ` && ${offersWrites(rewritten, false)}`,
                        'the chat as it now is, after the 403',
                    );
                    // 410: an organization admin deleted it since.
                    await press(page, rowOf(removed) + ' ' + EDIT_OPEN);
                    await page.waitFor(EDIT_FIELD);
                    await fill(page, EDIT_FIELD, 'Too late');
                    await origin.withBellMuted(async () => {
                        await deleteMessage(adminCtx, removed);
                    });
                    await press(page, SAVE);
                    const gone = await answerTo(writes, 1);
                    assertEquals(
                        [gone.id, gone.status], [removed, HTTP_GONE],
                    );
                    await page.until(toastSays('Gone'), 'the 410 told');
                    await page.until(
                        `${q(SAVE)}?.disabled === true`
                        + ` && ${q(CANCEL)}?.disabled === false`,
                        'Save disabled, Cancel offered',
                    );
                    assertStrictEquals(
                        await page.evaluate<string>(editHolds),
                        'Too late',
                    );
                    await stays(page, editHolds, BELL_SETTLE_MS);
                    assert(await page.evaluate<boolean>(
                        `${q(SAVE)}.disabled`,
                    ));
                    await press(page, CANCEL);
                    await page.until(
                        chatShows(['Rewritten']),
                        'the chat as it now is, after the 410',
                    );
                    assertStrictEquals(writes.length, 2);
                });
            },
        );
    },
);

// A member's send is stored, its answer lost, and an
// organization admin rewrites the stored message; then the
// member presses Send again. Answers once the resend's 403 is
// handled, with the page's writes so far.
async function resendAfterRewrite(
    rewrite: 'other text' | 'the same text',
    then: (
        page: Page,
        sarahCtx: RequestContext,
        id: Id,
        writes: readonly ChatRequest[],
    ) => Promise<void>,
): Promise<void> {
    await withMemberPage(
        browser.get(), SECOND_EMAIL,
        async (page, origin) => {
            await recordingChatWrites(page, async (writes) => {
                const adminCtx = await adminContext(origin);
                await openChat(page, origin);
                await draft(page, 'Draft of mine');
                const id = await loseSendAnswer(
                    page, await memberToken(),
                );
                await editMessage(
                    adminCtx, id,
                    rewrite === 'other text'
                        ? 'Rewritten since'
                        : 'Draft of mine',
                );
                await page.until(
                    offersWrites(id, false),
                    'the rewrite rung in, no longer hers',
                );
                await press(page, SEND);
                const resent = await answerTo(writes, 1);
                assertEquals(
                    [resent.method, resent.id, resent.status],
                    ['PUT', id, HTTP_FORBIDDEN],
                );
                await then(
                    page, await memberContext(origin), id, writes,
                );
            });
        },
    );
}

Deno.test(
    'a send refused 403 after a lost answer takes a new id',
    async () => {
        // Rewritten with other text: the draft is not what
        // the chat holds, so it stays, under a new id.
        await resendAfterRewrite(
            'other text',
            async (page, sarahCtx, id, writes) => {
                await untilSendEnabled(page);
                assertStrictEquals(
                    await composerHolds(page), 'Draft of mine',
                );
                await press(page, SEND);
                const landed = await answerTo(writes, 2);
                assertEquals(
                    [landed.method, landed.status],
                    ['PUT', HTTP_CREATED],
                );
                assertNotStrictEquals(landed.id, id);
                await page.until(
                    `${q(COMPOSER)}.value === ''`,
                    'the composer cleared',
                );
                await page.until(
                    chatShows([
                        'Rewritten since', 'Draft of mine',
                    ]),
                    'two messages',
                );
                assertEquals(
                    (await storedChat(sarahCtx)).map((m) => m.id)
                        .toSorted(),
                    [id, landed.id].toSorted(),
                );
            },
        );
        // Rewritten with the same text, its `at` moved: the
        // chat holds the draft, so the composer clears.
        await resendAfterRewrite(
            'the same text',
            async (page, sarahCtx, id, writes) => {
                await page.until(
                    `${q(COMPOSER)}.value === ''`,
                    'the composer cleared',
                );
                await page.until(
                    chatShows(['Draft of mine'])
                    + ` && ${markedEdited(id)}`,
                    'the one message, as rewritten',
                );
                assertEquals(
                    (await storedChat(sarahCtx)).map((m) => m.id),
                    [id],
                );
                assertStrictEquals(writes.length, 2);
            },
        );
    },
);

Deno.test(
    'a send whose id is spent keeps the draft under a new id',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await recordingChatWrites(page, async (writes) => {
                const ctx = await adminContext(origin);
                await openChat(page, origin);
                await draft(page, 'Draft kept');
                const id = await loseSendAnswer(
                    page, await adminToken(),
                );
                await page.until(
                    chatShows(['Draft kept']),
                    'the stored send rung in',
                );
                await deleteMessage(ctx, id);
                await page.until(CHAT_EMPTY, 'the delete rung in');
                await press(page, SEND);
                const spent = await answerTo(writes, 1);
                assertEquals(
                    [spent.method, spent.id, spent.status],
                    ['PUT', id, HTTP_GONE],
                );
                await page.until(toastSays('Gone'), 'the 410 told');
                await untilSendEnabled(page);
                assertStrictEquals(
                    await composerHolds(page), 'Draft kept',
                );
                assert(await page.evaluate<boolean>(CHAT_EMPTY));
                await press(page, SEND);
                const landed = await answerTo(writes, 2);
                assertEquals(
                    [landed.method, landed.status],
                    ['PUT', HTTP_CREATED],
                );
                assertNotStrictEquals(landed.id, id);
                await page.until(
                    chatShows(['Draft kept']), 'the one message',
                );
                assertEquals(
                    await page.evaluate<string[]>(ROW_IDS),
                    [landed.id],
                );
                assertEquals(
                    (await storedChat(ctx)).map((m) => m.id),
                    [landed.id],
                );
            });
        });
    },
);

Deno.test(
    'a delete refused 403 tells it and paints the fresh read',
    async () => {
        await withMemberPage(
            browser.get(), SECOND_EMAIL,
            async (page, origin) => {
                await recordingChatWrites(page, async (writes) => {
                    const sarah = memberOf(SECOND_EMAIL);
                    const adminCtx = await adminContext(origin);
                    const sarahCtx = await memberContext(origin);
                    const adminName = memberOf(ADMIN_EMAIL).name;
                    const id = await sendMessage(
                        sarahCtx, 'Mine to delete',
                    );
                    await openChat(page, origin);
                    assertStrictEquals(
                        await page.evaluate<string>(nameOn(id)),
                        sarah.name,
                    );
                    await press(page, rowOf(id) + ' ' + DELETE_OPEN);
                    await page.until(
                        `${q(DIALOG)}.open === true`, 'the delete dialog',
                    );
                    await withHeldRequests(
                        page, CHAT_REQUESTS,
                        (request) => request.method === 'GET',
                        async (hold) => {
                            await editMessage(
                                adminCtx, id, 'Rewritten since',
                            );
                            // The ring's read is held, so the
                            // confirm latches the head she opened
                            // the dialog on.
                            await hold.heldAtLeast(1);
                            await page.click(CONFIRM);
                            const refused = await answerTo(writes, 0);
                            assertEquals(
                                [
                                    refused.method, refused.id,
                                    refused.status,
                                ],
                                ['DELETE', id, HTTP_FORBIDDEN],
                            );
                            await page.until(
                                toastSays('Forbidden'), 'the 403 told',
                            );
                            assert(!await page.evaluate<boolean>(
                                `${q(DIALOG)}.open`,
                            ));
                            assertStrictEquals(
                                await page.evaluate<string>(textOn(id)),
                                'Mine to delete',
                            );
                            hold.stopHolding();
                            await hold.releaseHeld();
                            await page.until(
                                `${nameOn(id)} === ${
                                    JSON.stringify(adminName)}`
                                + ` && ${textOn(id)}`
                                + ` === 'Rewritten since'`
                                + ` && ${offersWrites(id, false)}`,
                                'the fresh read painted',
                            );
                        },
                    );
                    assertStrictEquals(
                        (await storedMessage(adminCtx, id)).text,
                        'Rewritten since',
                    );
                });
            },
        );
    },
);

Deno.test(
    'a delete refused 412 tells it, paints the fresh read, and'
    + ' lands when asked again',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await recordingChatWrites(page, async (writes) => {
                const ctx = await adminContext(origin);
                const id = await sendMessage(ctx, 'As first sent');
                await openChat(page, origin);
                // Another tab of mine edits it, and this page
                // hears no ring of it: its latch is stale, and
                // the read that follows is the refusal's own.
                await origin.withBellMuted(async () => {
                    await editMessage(ctx, id, 'As edited since');
                });
                await press(page, rowOf(id) + ' ' + DELETE_OPEN);
                await page.until(
                    `${q(DIALOG)}.open === true`, 'the delete dialog',
                );
                await page.click(CONFIRM);
                const refused = await answerTo(writes, 0);
                assertEquals(
                    [refused.method, refused.id, refused.status],
                    ['DELETE', id, HTTP_PRECONDITION_FAILED],
                );
                await page.until(
                    toastSays('this changed since you opened it'),
                    'the newer version told',
                );
                assert(!await page.evaluate<boolean>(
                    `${q(DIALOG)}.open`,
                ));
                await page.until(
                    `${textOn(id)} === 'As edited since'`
                    + ` && ${q(rowOf(id) + ' ' + DELETE_OPEN)}`
                    + `?.disabled === false`,
                    'the fresh read painted, Delete offered',
                );
                await press(page, rowOf(id) + ' ' + DELETE_OPEN);
                await page.until(
                    `${q(DIALOG)}.open === true`,
                    'the delete dialog again',
                );
                await page.click(CONFIRM);
                const removed = await answerTo(writes, 1);
                assertEquals(
                    [removed.method, removed.id, removed.status],
                    ['DELETE', id, HTTP_NO_CONTENT],
                );
                await page.until(CHAT_EMPTY, 'the message gone');
                assertEquals(await storedChat(ctx), []);
            });
        });
    },
);

// Focus that a gesture of the chat's own began with is never
// left on the page: each case presses by the keyboard, focus on
// the control and then Space.
const SEARCH = '#workbox-search';

Deno.test(
    'a send leaves focus in the composer, landed or refused',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                await draft(page, 'One');
                await activate(page, SEND);
                const sent = await answerTo(writes, 0);
                assertEquals(
                    [sent.method, sent.status], ['PUT', HTTP_CREATED],
                );
                await page.until(
                    `${holdsFocus(COMPOSER)}`
                    + ` && ${q(COMPOSER)}.value === ''`,
                    'a 201: focus in the cleared composer',
                );
                // What is typed next goes where focus is.
                await page.type('Two');
                await page.until(
                    `${q(COMPOSER)}.value === 'Two'`,
                    'the next draft typed, unclicked',
                );
                // A send that fails on the wire keeps its draft,
                // and focus goes to it.
                await withHeldRequests(
                    page, CHAT_REQUESTS,
                    (request) => request.method === 'PUT',
                    async (hold) => {
                        await activate(page, SEND);
                        await hold.fail(await hold.next());
                    },
                );
                await page.until(
                    toastSays('Failed to send message'),
                    'the failed send told',
                );
                await page.until(
                    `${holdsFocus(COMPOSER)}`
                    + ` && ${q(COMPOSER)}.value === 'Two'`,
                    'a failed send: focus on the kept draft',
                );
                assertStrictEquals(writes[1]?.status, undefined);
                // Focus the person has put elsewhere since
                // stays there.
                await withHeldRequests(
                    page, CHAT_REQUESTS,
                    (request) => request.method === 'PUT',
                    async (hold) => {
                        await activate(page, SEND);
                        const held = await hold.next();
                        await page.evaluate(`${q(SEARCH)}.focus()`);
                        await hold.release(held);
                    },
                );
                const again = await answerTo(writes, 2);
                assertEquals(
                    [again.method, again.status],
                    ['PUT', HTTP_CREATED],
                );
                await page.until(
                    chatShows(['One', 'Two']), 'both messages',
                );
                await stays(page, holdsFocus(SEARCH), SETTLE_MS);
                assert(
                    await page.evaluate<boolean>(holdsFocus(SEARCH)),
                    'focus left the search box',
                );
            });
        });
    },
);

Deno.test(
    'an edit that closes leaves focus on its row\'s Edit',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            const id = await sendMessage(ctx, 'Mine');
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                const edit = rowOf(id) + ' ' + EDIT_OPEN;
                const closedOnEdit = `${q(EDIT_FIELD)} === null`
                    + ` && ${holdsFocus(edit)}`;
                await activate(page, edit);
                await page.until(
                    holdsFocus(EDIT_FIELD), 'the edit open, focus in it',
                );
                await activate(page, CANCEL);
                await page.until(
                    closedOnEdit, 'Cancel: focus on the row\'s Edit',
                );
                // Focus is really there: Space opens the edit.
                await page.key(' ');
                await page.until(
                    holdsFocus(EDIT_FIELD), 'the edit open again',
                );
                await fill(page, EDIT_FIELD, 'Mine, edited');
                await activate(page, SAVE);
                const saved = await answerTo(writes, 0);
                assertEquals(
                    [saved.method, saved.status], ['PUT', HTTP_OK],
                );
                await page.until(
                    closedOnEdit, 'a 200: focus on the row\'s Edit',
                );
                // A save refused 412 keeps the edit open: Save
                // takes focus back, and lands when pressed again.
                await page.key(' ');
                await page.until(
                    holdsFocus(EDIT_FIELD), 'the edit open a third time',
                );
                await fill(page, EDIT_FIELD, 'Mine, twice');
                await origin.withBellMuted(async () => {
                    await editMessage(ctx, id, 'Edited elsewhere');
                });
                await activate(page, SAVE);
                const refused = await answerTo(writes, 1);
                assertEquals(
                    [refused.method, refused.status],
                    ['PUT', HTTP_PRECONDITION_FAILED],
                );
                await page.until(
                    `${holdsFocus(SAVE)}`
                    + ` && ${q(SAVE)}.disabled === false`,
                    'a 412: focus back on Save',
                );
                await page.key(' ');
                const landed = await answerTo(writes, 2);
                assertEquals(
                    [landed.method, landed.status], ['PUT', HTTP_OK],
                );
                await page.until(
                    closedOnEdit + ` && ${chatShows(['Mine, twice'])}`,
                    'the second 200: focus on the row\'s Edit',
                );
            });
        });
    },
);

Deno.test(
    'an edit closed on a message no longer mine leaves focus in'
    + ' the composer',
    async () => {
        await withMemberPage(
            browser.get(), SECOND_EMAIL,
            async (page, origin) => {
                await recordingChatWrites(page, async (writes) => {
                    const adminCtx = await adminContext(origin);
                    const sarahCtx = await memberContext(origin);
                    const id = await sendMessage(sarahCtx, 'Hers');
                    await openChat(page, origin);
                    await activate(page, rowOf(id) + ' ' + EDIT_OPEN);
                    await page.until(
                        holdsFocus(EDIT_FIELD), 'the edit open, focus in it',
                    );
                    await fill(page, EDIT_FIELD, 'Second thoughts');
                    await origin.withBellMuted(async () => {
                        await editMessage(adminCtx, id, 'Rewritten');
                    });
                    await activate(page, SAVE);
                    const forbidden = await answerTo(writes, 0);
                    assertEquals(
                        [forbidden.method, forbidden.status],
                        ['PUT', HTTP_FORBIDDEN],
                    );
                    // Save is closed for good: focus rests on the
                    // typed text, which the edit keeps.
                    await page.until(
                        `${q(SAVE)}?.disabled === true`
                        + ` && ${holdsFocus(EDIT_FIELD)}`,
                        'a 403: focus on the edit\'s text',
                    );
                    assertStrictEquals(
                        await page.evaluate<string>(
                            `${q(EDIT_FIELD)}.value`,
                        ),
                        'Second thoughts',
                    );
                    await activate(page, CANCEL);
                    await page.until(
                        `${q(EDIT_FIELD)} === null`
                        + ` && ${holdsFocus(COMPOSER)}`,
                        'Cancel: focus in the composer',
                    );
                    // The read the refusal owed paints the row as
                    // it now is, and focus stays.
                    await page.until(
                        `${textOn(id)} === 'Rewritten'`
                        + ` && ${offersWrites(id, false)}`,
                        'the row, no longer hers',
                    );
                    await stays(page, holdsFocus(COMPOSER), SETTLE_MS);
                    assert(
                        await page.evaluate<boolean>(holdsFocus(COMPOSER)),
                        'focus left the composer',
                    );
                });
            },
        );
    },
);

Deno.test(
    'an edit cancelled with focus in the composer leaves it'
    + ' there',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await sendMessage(
                await adminContext(origin), 'Mine',
            );
            await openChat(page, origin);
            await activate(page, rowOf(id) + ' ' + EDIT_OPEN);
            await page.until(
                holdsFocus(EDIT_FIELD), 'the edit open, focus in it',
            );
            // The composer holds focus through the press, and
            // no paint takes it: it is not the chat's to move.
            await page.evaluate(`${q(COMPOSER)}.focus()`);
            await pressKeepingFocus(page, CANCEL);
            await page.until(
                `${q(EDIT_FIELD)} === null`, 'the edit closed',
            );
            await stays(page, holdsFocus(COMPOSER), SETTLE_MS);
            assert(
                await page.evaluate<boolean>(holdsFocus(COMPOSER)),
                'focus left the composer',
            );
        });
    },
);

Deno.test(
    'a confirmed delete leaves focus in the composer, whatever'
    + ' its answer',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            const gone = await sendMessage(ctx, 'To go');
            const kept = await sendMessage(ctx, 'To stay');
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                await activate(page, rowOf(gone) + ' ' + DELETE_OPEN);
                await page.until(
                    `${q(DIALOG)}.open === true`, 'the delete dialog',
                );
                await activate(page, CONFIRM);
                const removed = await answerTo(writes, 0);
                assertEquals(
                    [removed.method, removed.status],
                    ['DELETE', HTTP_NO_CONTENT],
                );
                await page.until(
                    `${chatShows(['To stay'])}`
                    + ` && ${holdsFocus(COMPOSER)}`,
                    'a 204: focus in the composer',
                );
                // A delete refused 412: the message was edited
                // since, unheard.
                await origin.withBellMuted(async () => {
                    await editMessage(ctx, kept, 'Edited since');
                });
                await activate(page, rowOf(kept) + ' ' + DELETE_OPEN);
                await page.until(
                    `${q(DIALOG)}.open === true`,
                    'the delete dialog again',
                );
                await activate(page, CONFIRM);
                const refused = await answerTo(writes, 1);
                assertEquals(
                    [refused.method, refused.status],
                    ['DELETE', HTTP_PRECONDITION_FAILED],
                );
                await page.until(
                    `${textOn(kept)} === 'Edited since'`
                    + ` && ${holdsFocus(COMPOSER)}`,
                    'a 412: the fresh read, focus in the composer',
                );
                await stays(page, holdsFocus(COMPOSER), SETTLE_MS);
                assert(
                    await page.evaluate<boolean>(holdsFocus(COMPOSER)),
                    'focus left the composer',
                );
                // A message deleted elsewhere while the dialog
                // asks: the read under the dialog says so, the
                // confirm sends nothing, and the row goes.
                await activate(page, rowOf(kept) + ' ' + DELETE_OPEN);
                await page.until(
                    `${q(DIALOG)}.open === true`,
                    'the delete dialog a third time',
                );
                await recordingChatReads(page, async (reads) => {
                    await deleteMessage(ctx, kept);
                    await untilAnswered(reads, 1);
                });
                const behind = `${textOn(kept)} === 'Edited since'`;
                assert(
                    await page.evaluate<boolean>(behind),
                    'the list repainted under the dialog',
                );
                await activate(page, CONFIRM);
                await page.until(
                    `${CHAT_EMPTY} && ${holdsFocus(COMPOSER)}`,
                    'gone already: focus in the composer',
                );
                await stays(page, holdsFocus(COMPOSER), SETTLE_MS);
                assert(
                    await page.evaluate<boolean>(holdsFocus(COMPOSER)),
                    'focus left the composer',
                );
                assertStrictEquals(writes.length, 2);
            });
        });
    },
);

Deno.test(
    'a delete pressed with focus outside the chat leaves it'
    + ' there',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            const gone = await sendMessage(ctx, 'To go');
            await recordingChatWrites(page, async (writes) => {
                await openChat(page, origin);
                await page.evaluate(`${q(SEARCH)}.focus()`);
                await pressKeepingFocus(
                    page, rowOf(gone) + ' ' + DELETE_OPEN,
                );
                await page.until(
                    `${q(DIALOG)}.open === true`, 'the delete dialog',
                );
                await pressKeepingFocus(page, CONFIRM);
                const removed = await answerTo(writes, 0);
                assertEquals(
                    [removed.method, removed.status],
                    ['DELETE', HTTP_NO_CONTENT],
                );
                await page.until(CHAT_EMPTY, 'the message gone');
                await stays(page, holdsFocus(SEARCH), SETTLE_MS);
                assert(
                    await page.evaluate<boolean>(holdsFocus(SEARCH)),
                    'focus left the search box',
                );
            });
        });
    },
);

Deno.test(
    'Try Again keeps focus in the chat',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await sendMessage(
                await adminContext(origin), 'Here after all',
            );
            await withHeldRequests(
                page, CHAT_REQUESTS,
                (request) => request.method === 'GET',
                async (hold) => {
                    await page.navigate(registryUrl(
                        origin.baseUrl, 'workbox',
                        'id=' + DATA_CAPTURE,
                    ));
                    await page.ready('workbox');
                    await hold.fail(await hold.next());
                    await page.until(
                        `${q(RETRY)} !== null`, 'the failed line',
                    );
                    // A retry that fails again draws the line
                    // again: its Try Again takes focus back.
                    await page.evaluate(
                        `${q(RETRY)}.dataset.held = 'before'`,
                    );
                    await activate(page, RETRY);
                    await hold.fail(await hold.next());
                    await page.until(
                        `${q(RETRY)} !== null`
                        + ` && ${q(RETRY)}.dataset.held === undefined`
                        + ` && ${holdsFocus(RETRY)}`,
                        'failed again: focus on the new Try Again',
                    );
                    // A retry that reads the chat removes the
                    // line: the composer takes focus.
                    hold.stopHolding();
                    await page.key(' ');
                    await page.until(
                        `${chatShows(['Here after all'])}`
                        + ` && ${holdsFocus(COMPOSER)}`,
                        'read: focus in the composer',
                    );
                },
            );
        });
    },
);

Deno.test(
    'a link opens in a new tab and the draft stays',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await sendMessage(
                await adminContext(origin),
                'See [the docs](https://example.com/docs),'
                + ' not [this](javascript:alert(1)).',
            );
            await openChat(page, origin);
            await draft(page, 'A draft');
            await page.evaluate(
                `(() => { window.faOpened = [];`
                + ` window.open = (...asked) => {`
                + ` window.faOpened.push(asked); return null; };`
                + ` })()`,
            );
            const address = await page.evaluate<string>(
                'location.href',
            );
            const links = rowOf(id) + ' .chat-message-text a';
            await press(
                page, links + '[href="https://example.com/docs"]',
            );
            await page.until(
                'window.faOpened.length === 1', 'the link opened',
            );
            // A target the adapter emptied opens nothing, and
            // does not load this page again.
            await press(page, links + '[href=""]');
            const opened = 'JSON.stringify(window.faOpened)';
            await stays(page, opened, BELL_SETTLE_MS);
            assertEquals(
                JSON.parse(await page.evaluate<string>(opened)),
                [[
                    'https://example.com/docs', '_blank',
                    'noopener,noreferrer',
                ]],
            );
            assertStrictEquals(
                await page.evaluate<string>('location.href'),
                address,
            );
            assertStrictEquals(await composerHolds(page), 'A draft');
        });
    },
);

Deno.test('an image loads nothing', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const id = await sendMessage(
            await adminContext(origin),
            '![a tracker](https://example.com/pixel.png)',
        );
        const recorded = recordRequests(page);
        try {
            await openChat(page, origin);
            await page.until(
                `${q(rowOf(id) + ' .chat-message-text a')}`
                + `?.textContent === 'a tracker'`,
                'the image shown as its link',
            );
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll('${CHAT} img').length`,
                ),
                0,
            );
            assertEquals(
                recorded.sent
                    .map((request) => new URL(request.url).hostname)
                    .filter((host) => host === 'example.com'),
                [],
            );
        } finally {
            recorded.off();
        }
    });
});

// A block's line boxes, read from its text: a block's own
// client rects are its one box, so the rects are a range's
// over its contents, one per line a text runs on. Each line
// box is the block's line-height tall.
type Lines = {
    readonly tops: readonly number[];
    readonly lineHeight: number;
    readonly height: number;
};

function linesOf(selector: string): string {
    return `(() => { const block = ${q(selector)};`
        + ` const range = document.createRange();`
        + ` range.selectNodeContents(block);`
        + ` const tops = [...new Set([...range.getClientRects()]`
        + `.filter((r) => r.width > 0)`
        + `.map((r) => Math.round(r.top)))].sort((a, b) => a - b);`
        + ` return JSON.stringify({ tops,`
        + ` lineHeight: parseFloat(getComputedStyle(block)`
        + `.lineHeight),`
        + ` height: block.getBoundingClientRect().height }); })()`;
}

// The block shows `count` lines, each directly under the
// last: no empty line between, before, or after them.
async function assertLines(
    page: Page, selector: string, count: number,
): Promise<void> {
    const lines: Lines = JSON.parse(
        await page.evaluate<string>(linesOf(selector)),
    );
    assertStrictEquals(lines.tops.length, count, selector);
    lines.tops.slice(1).forEach((top, index) => {
        assertAlmostEquals(
            top - lines.tops[index]!, lines.lineHeight, 1,
            'line ' + (index + 2) + ' directly under',
        );
    });
    assertAlmostEquals(
        lines.height, count * lines.lineHeight, 1, 'its height',
    );
}

// The open work order's chat, holding the message sent
// through the API before it opened.
async function openWith(
    page: Page, origin: Origin, text: string,
): Promise<string> {
    const id = await sendMessage(await adminContext(origin), text);
    await openChat(page, origin);
    await page.until(`${q(rowOf(id))} !== null`, 'the message');
    return id;
}

Deno.test('two typed lines show as two lines', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const id = await openWith(
            page, origin, 'First line\nSecond line',
        );
        await assertLines(page, rowOf(id) + ' .chat-message-text p', 2);
    });
});

Deno.test(
    'two paragraphs show no blank line beyond their margin',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await openWith(
                page, origin, 'One paragraph\n\nAnother',
            );
            const paragraphs = rowOf(id) + ' .chat-message-text p';
            await assertLines(page, paragraphs, 1);
            const parted = JSON.parse(await page.evaluate<string>(
                `(() => { const [first, second] =`
                + ` document.querySelectorAll(`
                + `${JSON.stringify(paragraphs)});`
                + ` return JSON.stringify([`
                + ` second.getBoundingClientRect().top`
                + ` - first.getBoundingClientRect().bottom,`
                + ` Math.max(`
                + ` parseFloat(getComputedStyle(first).marginBottom),`
                + ` parseFloat(getComputedStyle(second).marginTop))`
                + `]); })()`,
            )) as [number, number];
            // Margins collapse: the gap is the larger of the
            // two, and nothing drawn between them adds to it.
            assertAlmostEquals(parted[0], parted[1], 1, 'the gap');
        });
    },
);

Deno.test('a hard break shows one break, not two', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const blanks = await openWith(
            page, origin, 'Two blanks  \nend it',
        );
        await assertLines(
            page, rowOf(blanks) + ' .chat-message-text p', 2,
        );
        const backslash = await openWith(
            page, origin, 'A backslash\\\nends it',
        );
        await assertLines(
            page, rowOf(backslash) + ' .chat-message-text p', 2,
        );
    });
});

Deno.test(
    'a soft break in a tight list item adds no line',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await openWith(
                page, origin, '- one\n  more\n- two',
            );
            await assertLines(
                page, rowOf(id) + ' .chat-message-text li', 1,
            );
        });
    },
);

Deno.test(
    'the chat\'s list shows no numbers and no indent, and a'
    + ' message\'s lists keep theirs',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await openWith(
                page, origin, '- a point\n\n1. a step',
            );
            const shown = JSON.parse(await page.evaluate<string>(
                `(() => { const style = (selector) =>`
                + ` getComputedStyle(document.querySelector(`
                + `selector));`
                + ` const left = (selector) => document`
                + `.querySelector(selector)`
                + `.getBoundingClientRect().left;`
                + ` const chat = ${JSON.stringify(CHAT)};`
                + ` const text = ${JSON.stringify(
                    rowOf(id) + ' .chat-message-text')};`
                + ` return JSON.stringify([`
                + ` style(chat + ' [data-chat-messages]')`
                + `.listStyleType,`
                + ` left(chat + ' [data-chat-message-id]')`
                + ` - left(chat)`
                + ` - parseFloat(style(chat).paddingLeft)`
                + ` - parseFloat(style(chat).borderLeftWidth),`
                + ` style(text + ' ul').listStyleType,`
                + ` style(text + ' ol').listStyleType,`
                + ` left(text + ' ul > li') - left(text),`
                + ` left(text + ' ol > li') - left(text),`
                + ` ]); })()`,
            )) as [string, number, string, string, number, number];
            assertEquals(
                shown.slice(0, 4), ['none', 0, 'disc', 'decimal'],
            );
            assert(shown[4] > 0, 'the bullet list indented');
            assert(shown[5] > 0, 'the numbered list indented');
        });
    },
);

Deno.test('a heading in a message has the text\'s face', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const id = await openWith(
            page, origin, '# A heading\n\nA paragraph',
        );
        const faceOf = (tag: string): Promise<string> =>
            page.evaluate<string>(
                `(() => { const style = getComputedStyle(${
                    q(rowOf(id) + ' .chat-message-text ' + tag)});`
                + ` return JSON.stringify([style.fontFamily,`
                + ` style.letterSpacing]); })()`,
            );
        assertEquals(
            JSON.parse(await faceOf('h1')),
            JSON.parse(await faceOf('p')),
        );
    });
});

// The panel's width against what it would scroll: equal
// when nothing in it is wider than the panel.
const PANEL_WIDTHS = `JSON.stringify([`
    + `document.getElementById('work-order-box').scrollWidth,`
    + ` document.getElementById('work-order-box').clientWidth])`;

async function assertPanelFits(page: Page, what: string): Promise<void> {
    const [scroll, client] = JSON.parse(
        await page.evaluate<string>(PANEL_WIDTHS),
    ) as [number, number];
    assertStrictEquals(scroll, client, what + ' widens the panel');
}

Deno.test('a wide table scrolls inside its message', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const columns = Array.from(
            { length: 12 }, (_, n) => 'Column heading ' + (n + 1),
        );
        const id = await openWith(page, origin, [
            '| ' + columns.join(' | ') + ' |',
            '|' + columns.map(() => ' --- |').join(''),
            '|' + columns.map(() => ' a value |').join(''),
        ].join('\n'));
        await assertPanelFits(page, 'the table');
        const table = q(rowOf(id) + ' .chat-message-text table');
        assert(
            await page.evaluate<boolean>(
                `${table}.scrollWidth > ${table}.clientWidth`,
            ),
            'the table scrolls in its own box',
        );
    });
});

Deno.test(
    'a long code line, a long word, and a deep quote keep the'
    + ' panel\'s width',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const code = await openWith(
                page, origin,
                '```\n' + 'const line = 1; '.repeat(25) + '\n```',
            );
            await assertPanelFits(page, 'a code line');
            // The code block scrolls, not the message around it.
            const codeText = q(rowOf(code) + ' .chat-message-text');
            const pre = q(rowOf(code) + ' .chat-message-text pre');
            assert(
                await page.evaluate<boolean>(
                    `${pre}.scrollWidth > ${pre}.clientWidth`,
                ),
                'the code block scrolls in its own box',
            );
            assert(
                await page.evaluate<boolean>(
                    `${codeText}.scrollWidth === ${codeText}.clientWidth`,
                ),
                'the message text does not scroll',
            );
            const word = await openWith(page, origin, 'w'.repeat(300));
            await assertPanelFits(page, 'a word');
            // The word breaks onto lines of the message's width.
            const text = q(rowOf(word) + ' .chat-message-text');
            assert(
                await page.evaluate<boolean>(
                    `${text}.scrollWidth === ${text}.clientWidth`,
                ),
                'the word wraps',
            );
            // 3,000 characters, the most a message holds, each
            // a quote nested in the last. Empty, the quotes
            // draw nothing wider than the panel; with a word at
            // their depth, they would.
            const deep = await openWith(page, origin, '>'.repeat(3000));
            assert(
                await page.evaluate<boolean>(
                    `${q(rowOf(deep) + ' blockquote')} !== null`,
                ),
                'the quote painted',
            );
            await assertPanelFits(page, 'a deep quote');
            const deepest = await openWith(
                page, origin, '>'.repeat(2996) + ' end',
            );
            assertStrictEquals(
                await page.evaluate<string>(textOn(deepest)), 'end',
            );
            await assertPanelFits(page, 'a word in a deep quote');
            await draft(page, 'Still typing');
            assertStrictEquals(await composerHolds(page), 'Still typing');
        });
    },
);

// A message's row, its meta line, the name's part of that
// line, its text, and its Edit and Delete, each as its box on
// the page.
type Box = {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
};

type ActionBoxes = {
    readonly row: Box;
    readonly rowContentRight: number;
    readonly meta: Box;
    readonly name: Box;
    readonly text: Box;
    readonly edit: Box;
    readonly delete: Box;
};

function actionBoxesOf(id: string): string {
    return `(() => { const row = ${q(rowOf(id))};`
        + ` const box = (el) => { const b = el`
        + `.getBoundingClientRect(); return { top: b.top,`
        + ` bottom: b.bottom, left: b.left, right: b.right }; };`
        + ` const style = getComputedStyle(row);`
        + ` return JSON.stringify({ row: box(row),`
        + ` rowContentRight: row.getBoundingClientRect().right`
        + ` - parseFloat(style.paddingRight)`
        + ` - parseFloat(style.borderRightWidth),`
        + ` meta: box(row.querySelector('.chat-message-meta')),`
        + ` name: box(row.querySelector(`
        + `'.chat-message-meta > span')),`
        + ` text: box(row.querySelector('.chat-message-text')),`
        + ` edit: box(row.querySelector(${JSON.stringify(EDIT_OPEN)})),`
        + ` delete: box(row.querySelector(`
        + `${JSON.stringify(DELETE_OPEN)})) }); })()`;
}

Deno.test('a message\'s actions sit on its name\'s line', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const id = await openWith(page, origin, 'Thanks, sending it on.');
        const wide: ActionBoxes = JSON.parse(
            await page.evaluate<string>(actionBoxesOf(id)),
        );
        for (const [name, button] of [
            ['Edit', wide.edit], ['Delete', wide.delete],
        ] as const) {
            assert(
                button.top >= wide.meta.top
                && button.bottom <= wide.meta.bottom,
                name + ' within the meta line',
            );
        }
        assertAlmostEquals(
            wide.delete.right, wide.rowContentRight, 1,
            'Delete at the row\'s right',
        );
        assert(wide.text.top >= wide.meta.bottom, 'the text below');
        // A phone too narrow for the line: the page lays out
        // afresh at its width, and the buttons wrap under the
        // name, still at the right.
        await page.setViewport(300, VIEWPORT.height, false);
        await openChat(page, origin);
        await assertPanelFits(page, 'the actions');
        const narrow: ActionBoxes = JSON.parse(
            await page.evaluate<string>(actionBoxesOf(id)),
        );
        for (const [name, button] of [
            ['Edit', narrow.edit], ['Delete', narrow.delete],
        ] as const) {
            assert(
                button.left >= narrow.row.left
                && button.right <= narrow.row.right
                && button.top >= narrow.row.top
                && button.bottom <= narrow.row.bottom,
                name + ' inside the row',
            );
            assert(
                button.top >= narrow.name.bottom,
                name + ' under the name',
            );
        }
        assertAlmostEquals(
            narrow.delete.right, narrow.rowContentRight, 1,
            'Delete at the row\'s right, wrapped',
        );
    });
});

// The focused element's ring, as its box grown by the
// outline's offset and width on each side, beside the client
// box of the message text that holds it.
const FOCUS_RING = `(() => { const el = document.activeElement;`
    + ` const text = el.closest('.chat-message-text');`
    + ` const style = getComputedStyle(el);`
    + ` const grow = parseFloat(style.outlineOffset)`
    + ` + parseFloat(style.outlineWidth);`
    + ` const r = el.getBoundingClientRect();`
    + ` const t = text.getBoundingClientRect();`
    + ` const left = t.left + text.clientLeft;`
    + ` const top = t.top + text.clientTop;`
    + ` return JSON.stringify({ outline: style.outlineStyle,`
    + ` visible: el.matches(':focus-visible'),`
    + ` ring: [r.left - grow, r.top - grow,`
    + ` r.right + grow, r.bottom + grow],`
    + ` box: [left, top, left + text.clientWidth,`
    + ` top + text.clientHeight] }); })()`;

type FocusRing = {
    readonly outline: string;
    readonly visible: boolean;
    readonly ring: readonly [number, number, number, number];
    readonly box: readonly [number, number, number, number];
};

Deno.test('focus shows inside a message', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const ctx = await adminContext(origin);
        const code = await sendMessage(
            ctx, '```\n' + 'const line = 1; '.repeat(25) + '\n```',
        );
        const columns = Array.from(
            { length: 12 }, (_, n) => 'Column heading ' + (n + 1),
        );
        const table = await sendMessage(ctx, [
            '| ' + columns.join(' | ') + ' |',
            '|' + columns.map(() => ' --- |').join(''),
        ].join('\n'));
        const link = await sendMessage(
            ctx, '[the docs](https://example.com/docs) say so',
        );
        await openChat(page, origin);
        for (const [id, target] of [
            [code, 'pre'], [table, 'table'], [link, 'a'],
        ] as const) {
            // The keyboard's way in: Tab from the row's own
            // Delete, the control before its text.
            await page.evaluate(
                `${q(rowOf(id) + ' ' + DELETE_OPEN)}.focus()`,
            );
            await page.key('Tab');
            await page.until(
                holdsFocus(rowOf(id) + ' .chat-message-text ' + target),
                'focus on the ' + target,
            );
            const shown: FocusRing = JSON.parse(
                await page.evaluate<string>(FOCUS_RING),
            );
            assert(shown.visible, target + ' matches :focus-visible');
            assertNotStrictEquals(shown.outline, 'none');
            const [left, top, right, bottom] = shown.ring;
            const [boxLeft, boxTop, boxRight, boxBottom] = shown.box;
            assert(
                left >= boxLeft - 0.5 && top >= boxTop - 0.5
                && right <= boxRight + 0.5
                && bottom <= boxBottom + 0.5,
                `the ${target}'s ring ${JSON.stringify(shown.ring)}`
                + ` inside ${JSON.stringify(shown.box)}`,
            );
        }
    });
});

// What a failed first read paints, as counts: the list's
// rows, those of them that hold a Try Again, and every Try
// Again in the section. One of each is the failure painted
// as the list's only row, and nowhere beside it.
const FAILED_ROWS = `${CHAT} [data-chat-messages] > li`;
const FAILED_LINE = `JSON.stringify([`
    + `'${FAILED_ROWS}', '${FAILED_ROWS} [data-chat-retry]',`
    + ` '${RETRY}',`
    + `].map((each) => document.querySelectorAll(each).length))`;

Deno.test(
    'the chat\'s failed read paints its own retry',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await sendMessage(
                await adminContext(origin), 'Here after all',
            );
            await withHeldRequests(
                page, CHAT_REQUESTS,
                (request) => request.method === 'GET',
                async (hold) => {
                    await page.navigate(registryUrl(
                        origin.baseUrl, 'workbox',
                        'id=' + DATA_CAPTURE,
                    ));
                    await page.ready('workbox');
                    const first = await hold.next();
                    await draft(page, 'Typed while it loaded');
                    hold.stopHolding();
                    await hold.fail(first);
                    await page.until(
                        `${q(RETRY)} !== null`,
                        'the chat\'s own Try Again',
                    );
                    assertEquals(
                        JSON.parse(
                            await page.evaluate<string>(FAILED_LINE),
                        ),
                        [1, 1, 1],
                    );
                    assertStrictEquals(
                        await composerHolds(page),
                        'Typed while it loaded',
                    );
                    assert(await page.evaluate<boolean>(
                        `${q(FAILED_ROWS)}.textContent`
                        + `.includes('The chat could not load.')`,
                    ));
                    // The box read its work order: the failure
                    // is the chat's alone.
                    assert(await page.evaluate<boolean>(
                        boxHolds(DATA_CAPTURE),
                    ));
                    assertStrictEquals(
                        await page.evaluate<boolean>(
                            `${q(
                                '#work-order-box-content'
                                + ' [data-retry-btn]',
                            )} === null`,
                        ),
                        true,
                    );
                    await press(page, RETRY);
                    await page.until(
                        chatShows(['Here after all']),
                        'the chat read on Try Again',
                    );
                    assertStrictEquals(
                        await page.evaluate<boolean>(
                            `${q(RETRY)} === null`,
                        ),
                        true,
                    );
                    assertStrictEquals(
                        await composerHolds(page),
                        'Typed while it loaded',
                    );
                },
            );
        });
    },
);

Deno.test(
    'a chat that could not load still takes a send',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await sendMessage(
                await adminContext(origin), 'Here after all',
            );
            const whole = 'Typed while it loaded, and more';
            await recordingChatWrites(page, async (writes) => {
                // Every chat read is held from the open on: the
                // send goes out with no read ever landed.
                await withHeldRequests(
                    page, CHAT_REQUESTS,
                    (request) => request.method === 'GET',
                    async (hold) => {
                        await page.navigate(registryUrl(
                            origin.baseUrl, 'workbox',
                            'id=' + DATA_CAPTURE,
                        ));
                        await page.ready('workbox');
                        const first = await hold.next();
                        await draft(page, 'Typed while it loaded');
                        await hold.fail(first);
                        await page.until(
                            `${q(RETRY)} !== null`, 'the failed line',
                        );
                        await page.type(', and more');
                        await page.until(
                            `${q(COMPOSER)}.value`
                            + ` === ${JSON.stringify(whole)}`,
                            'more typed after the failure',
                        );
                        await untilSendEnabled(page);
                        await press(page, SEND);
                        const sent = await answerTo(writes, 0);
                        assertEquals(
                            [sent.method, sent.status],
                            ['PUT', HTTP_CREATED],
                        );
                        await page.until(
                            `${q(COMPOSER)}.value === ''`,
                            'the composer cleared by the 201',
                        );
                        // The send's ring reads the chat, once
                        // its read may land.
                        hold.stopHolding();
                        await hold.releaseHeld();
                    },
                );
                await page.until(
                    chatShows(['Here after all', whole]),
                    'the chat, read on the send\'s ring',
                );
                assertStrictEquals(
                    await page.evaluate<boolean>(`${q(RETRY)} === null`),
                    true,
                );
            });
        });
    },
);

// A draft is typed input: every move the page makes keeps
// the box on its work order, and the chat's draft with it.
// The person's own two moves, a click on another row and
// creating a work order, drop both.

const CONTACT_EMAIL_ID = 'oeqelDVElwxHYWkWRVTCYw';
// Data Capture's Submit, to Review, whose roster does not
// list the organization admin: a send-on.
const SUBMIT_EDGE_ID = 'JZJrLAteZStrqAvzZiamtA';
const ARCHIVED_PILL = '[data-workbox-pill="archivedByMe"]';
const CLAIMED_PILL = '[data-workbox-pill="claimed"]';
const CLAIM_BUTTON = '#work-order-claim-btn';
const BOX_EMPTY = `document.getElementById('work-order-box')`
    + `.textContent.includes('No work order is open')`;
// The lists' read: the organization's own collection, not a
// flow's work-orders/ under it, which a transition reads
// before it posts.
const ORGANIZATION_WORK_ORDERS =
    /\/organizations\/[^/]+\/work-orders\/$/;

function claimOffers(action: 'claim' | 'release'): string {
    return `${q(CLAIM_BUTTON)}?.dataset.claim === '${action}'`;
}

function boxAtStep(step: string): string {
    return `${q('#work-order-header .badge-info')}`
        + `?.textContent.trim() === ${JSON.stringify(step)}`;
}

function addressId(page: Page): Promise<string | null> {
    return page.evaluate<string | null>(
        `new URLSearchParams(location.search).get('id')`,
    );
}

// Through the API: Data Capture claimed by the organization
// admin, so its fields are open when the box shows it.
async function claimDataCapture(origin: Origin): Promise<void> {
    const ctx = await adminContext(origin);
    const held = (await getWorkOrders(ctx)).find(
        (wo) => wo.id === DATA_CAPTURE,
    );
    assert(held !== undefined);
    await putWorkOrderClaim(ctx, held);
}

// The Workbox with Data Capture open by its address, once
// the lists have drawn its row.
async function openChatListed(
    page: Page, origin: Origin,
): Promise<void> {
    await openChat(page, origin);
    await page.until(
        `${q(cardSelector(DATA_CAPTURE))} !== null`,
        'the work order listed',
    );
}

async function pressPill(
    page: Page, pill: string, pressed: boolean,
): Promise<void> {
    await press(page, pill);
    await page.until(
        `${q(pill)}?.getAttribute('aria-pressed') === '${pressed}'`,
        `${pill} pressed ${pressed}`,
    );
}

// Marks the control a selector names, so a control drawn in
// its place reads as another.
async function mark(page: Page, selector: string): Promise<void> {
    await page.evaluate(`${q(selector)}.dataset.held = 'before'`);
}

// The box on Data Capture, and the marked control the
// selector names with its value.
function keptIn(selector: string): string {
    return `JSON.stringify([${boxHolds(DATA_CAPTURE)},`
        + ` ${q(selector)}?.dataset.held ?? null,`
        + ` ${q(selector)}?.value ?? null])`;
}

// The box still holds Data Capture and the marked control
// its text, and both stay so while a ring could land.
async function assertKept(
    page: Page, selector: string, text: string,
): Promise<void> {
    const kept = keptIn(selector);
    assertEquals(
        JSON.parse(await page.evaluate<string>(kept)),
        [true, 'before', text],
    );
    await stays(page, kept, BELL_SETTLE_MS);
}

// Fills what leaving Data Capture requires.
async function fillRequired(page: Page): Promise<void> {
    const company = q(`#wo-attr-${COMPANY_NAME_ID}`);
    await page.until(
        `${company}?.disabled === false`, 'Company Name enabled',
    );
    await page.evaluate(
        `${company}.value = 'Acme Corp';`
        + ` ${q(`#wo-attr-${CONTACT_EMAIL_ID}`)}.value`
        + ` = 'ops@acme.example';`,
    );
}

Deno.test(
    'a pill, a search, a release, and a send-on keep the box'
    + ' and the draft',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const mine = await sendMessage(
                await adminContext(origin), 'Mine',
            );
            await claimDataCapture(origin);
            await openChatListed(page, origin);
            // An open edit whose text changed, the composer
            // empty: a pill that takes the row keeps both.
            await press(page, rowOf(mine) + ' ' + EDIT_OPEN);
            await page.waitFor(EDIT_FIELD);
            await fill(page, EDIT_FIELD, 'Mine, changed');
            await mark(page, EDIT_FIELD);
            assertStrictEquals(await composerHolds(page), '');
            await pressPill(page, ARCHIVED_PILL, true);
            await assertKept(page, EDIT_FIELD, 'Mine, changed');
            await pressPill(page, ARCHIVED_PILL, false);
            await press(page, CANCEL);
            await page.until(
                `${q(EDIT_FIELD)} === null`, 'the edit closed',
            );
            // A draft in the composer: the same pill.
            const text = 'A draft kept whole';
            await draft(page, text);
            await mark(page, COMPOSER);
            await pressPill(page, ARCHIVED_PILL, true);
            await assertKept(page, COMPOSER, text);
            await pressPill(page, ARCHIVED_PILL, false);
            // A search that matches no row takes it too.
            await search(page, 'no such work order');
            await page.until(
                `${q('#work-order-lists [data-work-order-card]')}`
                + ` === null`,
                'the search draws no row',
            );
            await assertKept(page, COMPOSER, text);
            await search(page, '');
            await page.until(
                `${q(cardSelector(DATA_CAPTURE))} !== null`,
                'the row back with the search cleared',
            );
            // A release under Claimed by Me takes the row.
            await pressPill(page, CLAIMED_PILL, true);
            await press(page, CLAIM_BUTTON);
            await page.until(
                `${q(cardSelector(DATA_CAPTURE))} === null`,
                'the released row gone from Claimed by Me',
            );
            await assertKept(page, COMPOSER, text);
            await page.until(claimOffers('claim'), 'released');
            await pressPill(page, CLAIMED_PILL, false);
            // A send-on to a step that does not list me.
            await press(page, CLAIM_BUTTON);
            await page.until(claimOffers('release'), 'claimed');
            await fillRequired(page);
            await press(page, `[data-edge-id="${SUBMIT_EDGE_ID}"]`);
            await page.until(
                toastSays('Transition complete'), 'sent on',
            );
            await page.until(
                `${boxHolds(DATA_CAPTURE)} && ${boxAtStep('Review')}`,
                'the box on the sent-on work order, read afresh',
            );
            assertStrictEquals(await addressId(page), DATA_CAPTURE);
            await assertKept(page, COMPOSER, text);
        });
    },
);

// Sends Data Capture on while every lists read after it is
// held and answered 503, then the box as that leaves it. With
// a draft the box stays on the sent-on work order, and the
// draft in the composer; with none the box empties.
async function sendOnFailingTheLists(
    page: Page, origin: Origin, typed: string | null,
): Promise<void> {
    await claimDataCapture(origin);
    await openChatListed(page, origin);
    if (typed !== null) {
        await draft(page, typed);
        await mark(page, COMPOSER);
    }
    await fillRequired(page);
    await withHeldRequests(
        page,
        '*/work-orders/*',
        (request) => request.method === 'GET'
            && ORGANIZATION_WORK_ORDERS.test(
                new URL(request.url).pathname,
            ),
        async (hold) => {
            await press(page, `[data-edge-id="${SUBMIT_EDGE_ID}"]`);
            await page.until(
                toastSays('Transition complete'), 'sent on',
            );
            // Each read the send-on's rings start fails; the
            // newest is the one the page hears.
            await pollUntil(
                'the lists\' failure painted', ANSWER_TIMEOUT_MS,
                async () => {
                    while (hold.heldCount() > 0) {
                        await hold.answer(
                            await hold.next(), HTTP_SERVICE_UNAVAILABLE,
                        );
                    }
                    return await page.evaluate<boolean>(
                        `${q('#work-order-lists [data-retry-btn]')}`
                        + ` !== null`,
                    ) || null;
                },
            );
            if (typed === null) {
                await page.until(BOX_EMPTY, 'the box emptied');
                await stays(page, BOX_EMPTY, BELL_SETTLE_MS);
                return;
            }
            await page.until(
                `${boxHolds(DATA_CAPTURE)} && ${boxAtStep('Review')}`,
                'the box on the sent-on work order, read afresh',
            );
            assertStrictEquals(await addressId(page), DATA_CAPTURE);
            await assertKept(page, COMPOSER, typed);
        },
    );
}

Deno.test(
    'a failed lists read after a send-on keeps the box and the'
    + ' draft',
    async () => {
        await withAdminPage(browser.get(), (page, origin) =>
            sendOnFailingTheLists(page, origin, 'A draft kept'));
        await withAdminPage(browser.get(), (page, origin) =>
            sendOnFailingTheLists(page, origin, null));
    },
);

Deno.test('the arrow keys hold on a draft', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        // Claimed, Data Capture sits in the claimed list,
        // above the available one: a row follows it.
        await claimDataCapture(origin);
        await openChatListed(page, origin);
        const text = 'A draft kept whole';
        await draft(page, text);
        await mark(page, COMPOSER);
        await page.evaluate(
            `${q(cardSelector(DATA_CAPTURE) + ' a[href]')}.focus()`,
        );
        await page.key('ArrowDown');
        const focused = await page.evaluate<string | null>(
            `document.activeElement?.closest(`
            + `'[data-work-order-card]')?.dataset.workOrderCard`
            + ` ?? null`,
        );
        assert(
            focused !== null && focused !== DATA_CAPTURE,
            'focus on the next row',
        );
        assertStrictEquals(await addressId(page), DATA_CAPTURE);
        await assertKept(page, COMPOSER, text);
    });
});

Deno.test('a click on another row drops the draft', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openChatListed(page, origin);
        await draft(page, 'A draft dropped');
        const other = await page.evaluate<string>(
            `[...document.querySelectorAll(`
            + `'#work-order-lists [data-work-order-card]')]`
            + `.map((card) => card.dataset.workOrderCard)`
            + `.find((id) => id !== ${JSON.stringify(DATA_CAPTURE)})`,
        );
        await openRow(page, other);
        assertStrictEquals(await addressId(page), other);
        assertStrictEquals(await composerHolds(page), '');
        // Dropped, not set aside: the row it was typed on
        // opens with none.
        await openRow(page, DATA_CAPTURE);
        await untilChatRead(page);
        assertStrictEquals(await composerHolds(page), '');
    });
});

// Customer Onboarding, which the create dropdown offers ready.
const ONBOARDING_FLOW_ID = 'esKujtyQFYUJaVSXWwavzA';

Deno.test('creating a work order drops the draft', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openChatListed(page, origin);
        await draft(page, 'A draft dropped');
        await press(page, '#create-work-order-btn');
        const ready = `[data-flow-id="${ONBOARDING_FLOW_ID}"]`;
        await page.until(
            `${q(ready)}?.checkVisibility() === true`,
            'READY Customer Onboarding',
        );
        await page.click(ready);
        const created = await page.until<string>(
            `(() => { const id = new URLSearchParams(location.search)`
            + `.get('id'); return id !== ${JSON.stringify(DATA_CAPTURE)}`
            + ` ? id : null; })()`,
            'the new work order in the address',
        );
        await page.until(boxHolds(created), 'the new work order');
        await page.until(CHAT_EMPTY, 'the new work order\'s chat');
        assertStrictEquals(await composerHolds(page), '');
    });
});
