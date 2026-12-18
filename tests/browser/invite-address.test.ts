// An organization admin invites an address on the Members page.
// The dialog reports the invitation's delivery as the sent
// list reads it, the same words for a new address and for a
// person who already has a password. The mailed link names
// the newcomer and sets a password; the Organization page's
// sent list shows the address, no name, the latest delivery,
// and a Resend that mails again.
//
// The auth throttle admits five sign-in requests a minute
// from one address, and one origin is one address. The
// organization admin signs in once and keeps that browser;
// the invitee works in a browser of their own that was never
// signed in, so a test spends four.

import { assert, assertEquals, assertStrictEquals } from
    '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import { buildUnaffiliatedIdentity } from
    '../../api/mock-data/members.ts';
import {
    HTTP_CONFLICT,
    HTTP_INTERNAL_ERROR,
    HTTP_OK,
    HTTP_TOO_MANY_REQUESTS,
} from '../../shared/http-errors.ts';
import { nowUtc } from '../../shared/types.ts';
import { apiRequest, invitationLatched } from '../http-fixtures.ts';
import {
    adminToken,
    type Origin,
    type Page,
    useBrowser,
    withAdminPage,
    withHeldRequests,
} from './fixtures.ts';
import { registryUrl } from '../../web-app/app/browser-drive.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';

const browser = useBrowser();

// The page's words.
const SENT_REPORT = 'The invitation is sent.';
const REFUSED = 'The invitation is refused by the mail provider.';
const REFUSED_REPORT = REFUSED
    + ' Resend it from the Organization page.';
const SENT_LINE = /^Sent · \S/;
const NOT_DELIVERED = 'Not delivered';
const RESEND_LIMIT = 'The resend limit is reached for now.'
    + ' Try again later.';
const NOT_RESENT = 'This invitation can no longer be resent.'
    + ' The list is refreshed.';
const RESEND_FAILED = 'Failed to resend: internal error';
const LIST_FAILED = 'Failed to load invitations: internal error';
const CONTENDED = 'The invitation was not sent: it changed while'
    + ' it was being made. Send it again.';
const INVITE_LIMIT = 'The invitation limit for this address is'
    + ' reached for now. Try again later.';
// A 500 may leave the invitation standing or not: the words
// say neither, and send the organization admin to look.
const UNCONFIRMED = new RegExp(
    String.raw`^The invitation could not be confirmed:`
    + String.raw` internal error \(\S+\)\.`
    + String.raw` Check the Organization page\.$`,
);

const NEW_EMAIL = 'ann.newcomer@example.com';
const NEW_NAME = 'Ann Newcomer';
const NEW_PASSWORD = 'correct horse battery staple';
// A seeded person with a password and no seat at Stark.
const DAVID_EMAIL = seedAddress('david.martinez');
const RILEY = buildUnaffiliatedIdentity();

const MAILED_LINK = new RegExp(
    String.raw`\S+/auth/set-password\.html`
    + String.raw`#token=[A-Za-z0-9_-]{43}(?:&name)?`,
);
const MEMBER_NAME = `document.querySelector('#sidebar-member-name')`
    + `?.textContent?.trim() || null`;
const ACTIVE_ID = `document.activeElement?.id ?? ''`;
const REPORT = '#invite-member-report';
const ACCEPT = '[data-invitation-action="accept"]';
const DELIVERIES = '/deliveries/';
const INVITATIONS = '/invitations/';

const TEXT_OF = (selector: string): string =>
    `(document.querySelector(${JSON.stringify(selector)})`
    + `?.textContent?.trim() ?? '')`;

const TOAST_SAYS = (words: string): string =>
    `[...document.querySelectorAll('.toast')].some(t =>`
    + ` t.textContent.includes(${JSON.stringify(words)}))`;

const FOCUS_ON = (selector: string): string =>
    `document.activeElement?.matches(${JSON.stringify(selector)})`;

// Takes every toast off the page, so the next one a step
// waits for is that step's.
async function clearToasts(page: Page): Promise<void> {
    await page.evaluate(
        `document.querySelectorAll('.toast').forEach(t => t.remove())`,
    );
}

// Whether an error toast's message matches `pattern`.
const ERROR_TOAST_MATCHES = (pattern: RegExp): string =>
    `[...document.querySelectorAll('.toast-error .toast-message')]`
    + `.some(t => ${pattern.toString()}.test(t.textContent))`;

// Answers a held request with `status` and a JSON `{ error }`,
// for an answer the origin gives only under a race, a
// flood, or a fault.
async function answerHeld(
    page: Page,
    requestId: string,
    status: number,
    error: string,
): Promise<void> {
    await page.session.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: status,
        responseHeaders: [{
            name: 'content-type',
            value: 'application/json',
        }],
        body: btoa(JSON.stringify({ error })),
    });
}

// Submits `email` from the open dialog while the invitation
// POST is held, and answers it `status` and `{ error }`.
async function inviteAnswered(
    page: Page,
    email: string,
    status: number,
    error: string,
): Promise<void> {
    await withHeldRequests(
        page, '*' + INVITATIONS,
        (request) => request.method === 'POST',
        async (hold) => {
            await fill(page, '#invite-email', email);
            await page.click('#invite-member-submit');
            await answerHeld(page, await hold.next(), status, error);
            hold.stopHolding();
            await page.until(
                `!document.querySelector('#invite-member-submit')`
                + `.disabled`,
                'Invite enabled',
            );
        },
    );
}

// The sent list's row for an address, as a selector.
async function sentRowOf(page: Page, email: string): Promise<string> {
    const id = await page.until<string>(
        `[...document.querySelectorAll(`
        + `'#sent-invitations-list [data-invitation-id]')]`
        + `.find(row => row.textContent.includes(`
        + `${JSON.stringify(email)}))`
        + `?.getAttribute('data-invitation-id') ?? null`,
        `the sent row for ${email}`,
    );
    return `#sent-invitations-list [data-invitation-id="${id}"]`;
}

async function fill(
    page: Page,
    selector: string,
    value: string,
): Promise<void> {
    const filled = await page.evaluate<boolean>(`(() => {
        const input = document.querySelector(${
            JSON.stringify(selector)});
        if (!input) return false;
        input.focus();
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(
            new Event('input', { bubbles: true }));
        return true;
    })()`);
    assert(filled, `no field ${selector}`);
}

async function scrolledClick(page: Page, selector: string):
    Promise<void> {
    await page.evaluate(`document.querySelector(${
        JSON.stringify(selector)
    }).scrollIntoView({ block: 'center' })`);
    await page.click(selector);
}

async function openInviteDialog(page: Page): Promise<void> {
    await page.click('[data-dialog-open="invite-member"]');
    await page.waitFor('#invite-member-dialog[open]');
}

// Invites `email` from the open dialog and answers its
// report once one shows.
async function invite(page: Page, email: string): Promise<string> {
    await fill(page, '#invite-email', email);
    await page.click('#invite-member-submit');
    return await page.until<string>(
        `${TEXT_OF(REPORT)} || null`, 'the delivery report',
    );
}

// The one message mailed to `email` since `before`.
async function messageTo(
    origin: Origin,
    email: string,
    before: number,
): Promise<string> {
    await origin.mail.supervisor.settled();
    const mailed = origin.sender.messages.slice(before)
        .filter((sent) => sent.to === email);
    assertStrictEquals(mailed.length, 1, `one message to ${email}`);
    return mailed[0]!.text;
}

function linkIn(text: string): URL {
    const found = MAILED_LINK.exec(text);
    if (found === null) {
        throw new Error('the mail holds no set-password link');
    }
    return new URL(found[0]);
}

Deno.test('an address invited on the Members page sets a password,'
    + ' is resent, accepts, and is a member', async () => {
    await withAdminPage(browser.get(), async (admin, origin) => {
        await admin.navigate(registryUrl(origin.baseUrl, 'members'));
        await admin.ready('members');
        // Invite stands beside Add Member, which opens on AI.
        assert(await admin.evaluate<boolean>(
            `!!document.querySelector('#invite-member-btn')`
            + `?.checkVisibility()`,
        ));
        await openInviteDialog(admin);
        const before = origin.sender.messages.length;
        assertStrictEquals(await invite(admin, NEW_EMAIL), SENT_REPORT);
        assertStrictEquals(
            await admin.evaluate<string>(
                `document.querySelector(${JSON.stringify(REPORT)})`
                + `.getAttribute('role')`,
            ),
            'status',
        );
        assertStrictEquals(
            await admin.evaluate<string>(ACTIVE_ID), 'invite-email',
        );
        assertStrictEquals(
            await admin.evaluate<number>(
                `document.querySelectorAll('.toast-error').length`,
            ),
            0,
        );
        const link = linkIn(await messageTo(origin, NEW_EMAIL, before));
        assert(link.hash.endsWith('&name'), 'the link asks a name');

        // The invitee, in a browser never signed in.
        const invitee = await browser.get().newPage();
        try {
            await invitee.navigate(
                origin.baseUrl + link.pathname + link.hash,
            );
            await invitee.waitFor('#new-password');
            await fill(invitee, '#name', NEW_NAME);
            await fill(invitee, '#new-password', NEW_PASSWORD);
            await fill(invitee, '#confirm-password', NEW_PASSWORD);
            await invitee.click('#submit-btn');
            await invitee.until(
                `location.pathname.includes('/invitations/')`,
                'the invitations',
            );
            await invitee.ready('invitations');
            await invitee.waitFor(ACCEPT);

            // The sent list names the address and not the
            // name the invitee has now given.
            await admin.navigate(
                registryUrl(origin.baseUrl, 'organization'),
            );
            await admin.ready('organization');
            const row = await sentRowOf(admin, NEW_EMAIL);
            const box = '#sent-invitations-box';
            assert(!(await admin.evaluate<string>(TEXT_OF(box)))
                .includes(NEW_NAME));
            const delivery = row + ' [data-delivery]';
            assert(SENT_LINE.test(
                await admin.evaluate<string>(TEXT_OF(delivery)),
            ));
            const resend = row + ' [data-invitation-action="resend"]';
            const resent = origin.sender.messages.length;
            await withHeldRequests(
                admin, '*' + DELIVERIES,
                (request) => request.method === 'POST',
                async (hold) => {
                    await scrolledClick(admin, resend);
                    const held = await hold.next();
                    assert(await admin.evaluate<boolean>(
                        `document.querySelector(${
                            JSON.stringify(resend)}).disabled`,
                    ));
                    await answerHeld(
                        admin, held, HTTP_TOO_MANY_REQUESTS,
                        'too many requests',
                    );
                    await admin.until(
                        TOAST_SAYS(RESEND_LIMIT), 'the limit',
                    );
                    await admin.until(
                        `!document.querySelector(${
                            JSON.stringify(resend)}).disabled`,
                        'Resend enabled',
                    );
                    await admin.until(
                        FOCUS_ON(resend), 'focus on Resend',
                    );
                    hold.stopHolding();
                },
            );
            await scrolledClick(admin, resend);
            await admin.until(TOAST_SAYS(SENT_REPORT), 'resent');
            await admin.until(
                `document.activeElement?.matches(${
                    JSON.stringify(resend)})`,
                'focus on the row\'s Resend',
            );
            // She has a password now: the second message is a
            // notice, and the first link stays hers alone.
            assert(!MAILED_LINK.test(
                await messageTo(origin, NEW_EMAIL, resent),
            ));
            assert(SENT_LINE.test(
                await admin.evaluate<string>(TEXT_OF(delivery)),
            ));

            await invitee.click(ACCEPT);
            await invitee.until(
                TOAST_SAYS('Invitation accepted'), 'accepted',
            );
            await invitee.navigate(
                registryUrl(origin.baseUrl, 'dashboard'),
            );
            await invitee.ready('dashboard');
            assertStrictEquals(
                await invitee.until<string>(MEMBER_NAME, 'the name'),
                NEW_NAME,
            );
        } finally {
            await browser.get().disposeContext(invitee.contextId);
        }
    });
});

Deno.test('the dialog reports a new address and a person with a'
    + ' password alike', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'members'));
        await page.ready('members');
        const reports: string[] = [];
        for (const email of [NEW_EMAIL, DAVID_EMAIL]) {
            await openInviteDialog(page);
            assertStrictEquals(
                await page.evaluate<string>(TEXT_OF(REPORT)), '',
            );
            assertStrictEquals(await invite(page, email), SENT_REPORT);
            reports.push(await page.evaluate<string>(
                `document.querySelector(${JSON.stringify(REPORT)})`
                + `.outerHTML`,
            ));
            await page.key('Escape');
            await page.until(
                `!document.querySelector('#invite-member-dialog[open]')`,
                'dialog closed',
            );
        }
        assertEquals(reports[0], reports[1]);
    });
});

Deno.test('a Resend on an invitation revoked under the page says'
    + ' so and refreshes the list', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(
            registryUrl(origin.baseUrl, 'organization'),
        );
        await page.ready('organization');
        const row = await sentRowOf(page, RILEY.email);
        // The seeded invitation was never mailed.
        assertStrictEquals(
            await page.evaluate<string>(
                TEXT_OF(row + ' [data-delivery]'),
            ),
            NOT_DELIVERED,
        );
        const name = await page.evaluate<string>(
            `document.querySelector(${JSON.stringify(row)})`
            + `.getAttribute('data-invitation-id')`,
        );
        // The page still holds the sent row: the revoke rings
        // no page, or it would re-read and drop the row.
        const revoked = await origin.withBellMuted(
            async () => handleRequest(
                origin.db,
                await invitationLatched(origin.db, apiRequest({
                    method: 'PUT',
                    path: `/organizations/${STARK_ORGANIZATION}`
                        + `/invitations/${name}`,
                    token: await adminToken(),
                    body: { state: 'revoked', at: nowUtc() },
                })),
            ),
        );
        assertStrictEquals(revoked.status, HTTP_OK);
        await revoked.body?.cancel();
        const before = origin.sender.messages.length;
        await scrolledClick(
            page, row + ' [data-invitation-action="resend"]',
        );
        await page.until(TOAST_SAYS(NOT_RESENT), 'not resent');
        await page.until(
            `!document.querySelector(${JSON.stringify(row)})`,
            'the row gone',
        );
        assertStrictEquals(
            await page.evaluate<string>(ACTIVE_ID),
            'sent-invitations-list',
        );
        await origin.mail.supervisor.settled();
        assertStrictEquals(origin.sender.messages.length, before);
    });
});

Deno.test('a contended invitation says so and keeps the address to'
    + ' send again', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'members'));
        await page.ready('members');
        await openInviteDialog(page);
        await inviteAnswered(
            page, NEW_EMAIL, HTTP_CONFLICT,
            'the invitation contended; retry',
        );
        await page.until(TOAST_SAYS(CONTENDED), 'contended');
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF('#invite-email-error')),
            '',
        );
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF(REPORT)), '',
        );
        assertStrictEquals(
            await page.evaluate<string>(
                `document.querySelector('#invite-email').value`,
            ),
            NEW_EMAIL,
        );
        assertStrictEquals(
            await page.evaluate<number>(
                `document.querySelectorAll('.toast-error').length`,
            ),
            0,
        );
        assertStrictEquals(
            await page.evaluate<string>(ACTIVE_ID), 'invite-email',
        );
    });
});

Deno.test('an invitation past its counter says the limit, as Resend'
    + ' does, and is no fault', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'members'));
        await page.ready('members');
        await openInviteDialog(page);
        await inviteAnswered(
            page, NEW_EMAIL, HTTP_TOO_MANY_REQUESTS,
            'too many invitations to that address',
        );
        await page.until(TOAST_SAYS(INVITE_LIMIT), 'the limit');
        assertStrictEquals(
            await page.evaluate<number>(
                `document.querySelectorAll('.toast-error').length`,
            ),
            0,
        );
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF(REPORT)), '',
        );
        assertStrictEquals(
            await page.evaluate<string>(ACTIVE_ID), 'invite-email',
        );
    });
});

Deno.test('an invitation answered 500 says it could not be confirmed'
    + ' and where to look', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'members'));
        await page.ready('members');
        await openInviteDialog(page);
        await inviteAnswered(
            page, NEW_EMAIL, HTTP_INTERNAL_ERROR, 'internal error',
        );
        await page.until(
            ERROR_TOAST_MATCHES(UNCONFIRMED), 'unconfirmed',
        );
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF(REPORT)), '',
        );
    });
});

// Resend's three paths besides the plain one: a fault on the
// POST, a list that cannot be read again after it, and a
// list of another state pressed while it was in flight. Each
// gives the button back; a fault, or a list that cannot be
// read again, returns focus to it; and a Resend that landed
// says its outcome from its own answer when the list cannot.
Deno.test('Resend says its outcome and gives its button back on'
    + ' every path', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(
            registryUrl(origin.baseUrl, 'organization'),
        );
        await page.ready('organization');
        const row = await sentRowOf(page, RILEY.email);
        const resend = row + ' [data-invitation-action="resend"]';
        const enabled = `!document.querySelector(${
            JSON.stringify(resend)})?.disabled`;

        // A fault on the POST.
        await withHeldRequests(
            page, '*' + DELIVERIES,
            (request) => request.method === 'POST',
            async (hold) => {
                await scrolledClick(page, resend);
                await answerHeld(
                    page, await hold.next(), HTTP_INTERNAL_ERROR,
                    'internal error',
                );
                hold.stopHolding();
                await page.until(TOAST_SAYS(RESEND_FAILED), 'fault');
                await page.until(enabled, 'Resend enabled');
                await page.until(FOCUS_ON(resend), 'focus on Resend');
            },
        );

        // The list cannot be read again: the bell's read and
        // Resend's own both fail.
        await clearToasts(page);
        await withHeldRequests(
            page, '*' + INVITATIONS + '*',
            (request) => request.method === 'GET'
                && request.url.includes(INVITATIONS + '?state='),
            async (hold) => {
                await scrolledClick(page, resend);
                await hold.heldAtLeast(2);
                hold.stopHolding();
                for (let i = hold.heldCount(); i > 0; i--) {
                    await answerHeld(
                        page, await hold.next(), HTTP_INTERNAL_ERROR,
                        'internal error',
                    );
                }
                await page.until(TOAST_SAYS(LIST_FAILED), 'no list');
                await page.until(TOAST_SAYS(SENT_REPORT), 'outcome');
                await page.until(enabled, 'Resend enabled');
                await page.until(FOCUS_ON(resend), 'focus on Resend');
            },
        );

        // Another state pressed while Resend is in flight.
        await clearToasts(page);
        const declined = '[data-invitation-state="declined"]';
        await withHeldRequests(
            page, '*' + DELIVERIES,
            (request) => request.method === 'POST',
            async (hold) => {
                await scrolledClick(page, resend);
                const held = await hold.next();
                hold.stopHolding();
                await page.click(declined);
                await page.until(
                    `document.querySelector(${JSON.stringify(declined)})`
                    + `?.getAttribute('aria-pressed') === 'true'`,
                    'declined painted',
                );
                await hold.release(held);
                await page.until(TOAST_SAYS(SENT_REPORT), 'outcome');
            },
        );
        await origin.mail.supervisor.settled();
        assertStrictEquals(
            origin.sender.messages.filter(
                (sent) => sent.to === RILEY.email,
            ).length,
            2,
        );
    });
});

// The dialog's report and Resend's answer are read from the
// list, never composed from the POST: a sender that refuses
// every message is told as refused on both.
Deno.test('a refused mail is reported refused by the dialog and by'
    + ' Resend', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'members'));
        await page.ready('members');
        await openInviteDialog(page);
        assertStrictEquals(
            await invite(page, NEW_EMAIL), REFUSED_REPORT,
        );
        await page.navigate(
            registryUrl(origin.baseUrl, 'organization'),
        );
        await page.ready('organization');
        const row = await sentRowOf(page, NEW_EMAIL);
        await scrolledClick(
            page, row + ' [data-invitation-action="resend"]',
        );
        await page.until(TOAST_SAYS(REFUSED), 'refused');
        assert(!(await page.evaluate<boolean>(
            TOAST_SAYS(SENT_REPORT),
        )));
        await origin.mail.supervisor.settled();
        assertStrictEquals(
            origin.sender.messages.filter(
                (sent) => sent.to === NEW_EMAIL,
            ).length,
            2,
        );
    }, () => ({ kind: 'refused', reason: 'no such mailbox' }));
});
