// The invitee's details at accept. Accept opens a form in the
// invitation's card, filled from the person's own identity
// PII; Accept invitation sends what the form holds, and Cancel
// sends nothing.

import { assert, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { alwaysSent } from '../../api/mail-memory.ts';
import {
    ORGANIZATION_TWO,
    STARK_ORGANIZATION,
} from '../../api/mock-data/seed-constants.ts';
import { buildUnaffiliatedIdentity } from
    '../../api/mock-data/members.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';
import {
    HTTP_CONFLICT, HTTP_CREATED, HTTP_OK,
} from '../../shared/http-errors.ts';
import { membershipNameOf } from
    '../../shared/membership-name.ts';
import {
    PERSON_NAME_REFUSED,
    PHONE_MAX_LENGTH,
    PHONE_REFUSED,
} from '../../shared/text-rules.ts';
import { nowUtc } from '../../shared/types.ts';
import { apiRequest } from '../http-fixtures.ts';
import { mailHandler } from '../fixtures/mail-handler.ts';
import { organizationToken } from '../token-fixtures.ts';
import {
    ACTIVE_ID,
    adminToken,
    fill,
    type Origin,
    type Page,
    recordRequests,
    type SentRequest,
    TEXT_OF,
    useBrowser,
    withHeldRequests,
    withMemberPage,
} from './fixtures.ts';
import { registryUrl } from '../../web-app/app/browser-drive.ts';

const browser = useBrowser();
// The seeded zero-membership identity, whose one pending
// invitation Tony Stark sent from Stark.
const RILEY = buildUnaffiliatedIdentity();
// A seeded Wayne-only human: Stark can invite him.
const DAVID_EMAIL = seedAddress('david.martinez');
const INVITATIONS =
    `/organizations/${STARK_ORGANIZATION}/invitations/`;
const RILEY_NAME = membershipNameOf(STARK_ORGANIZATION, RILEY.id);
const RILEY_INVITATION = INVITATIONS + RILEY_NAME;

// The seed's organization admin, seated at Stark and at the
// seed's second organization.
const ORGANIZATION_ADMIN_ID = 'XXZruirZyAOoRpNxaDnpSA';
// An expiry no test reaches.
const OPEN = '2099-12-31T00:00:00.000000Z';

const ACCEPT = '[data-invitation-action="accept"]';
const SEND_ACCEPT = '[data-invitation-action="send-accept"]';
const CANCEL_ACCEPT = '[data-invitation-action="cancel-accept"]';
const FORM = '[data-accept-form]';
const TYPED_PHONE = '+44 20 7946 0958';
// How long the invitation the expiry test makes stands: room
// to ring the page and open the form, and no more.
const EXPIRY_WINDOW_MS = 6_000;

const VALUE_OF = (selector: string): string =>
    `document.querySelector(${JSON.stringify(selector)}).value`;

const TEXT_IS = (selector: string, words: string): string =>
    `${TEXT_OF(selector)} === ${JSON.stringify(words)}`;

const TOAST_SAYS = (words: string): string =>
    `[...document.querySelectorAll('.toast')].some(t =>`
    + ` t.textContent.includes(${JSON.stringify(words)}))`;

function putsIn(sent: readonly SentRequest[]): number {
    return sent.filter((request) => request.method === 'PUT').length;
}

async function openAcceptForm(
    page: Page,
    origin: Origin,
): Promise<void> {
    await page.navigate(registryUrl(origin.baseUrl, 'invitations'));
    await page.ready('invitations');
    await page.waitFor(ACCEPT);
    await page.click(ACCEPT);
    await page.waitFor(FORM);
}

// Tony's Resend of Riley's invitation: it rings Riley's seat
// and lands only a delivery event, so the membership head the
// accept latches does not move.
async function resendAsTony(origin: Origin): Promise<void> {
    const head = await origin.db.messagePairs.getHeadPair(
        '/invitations/', RILEY_NAME,
    );
    assert(head !== null);
    const handler = mailHandler(alwaysSent);
    const resent = await handler.handle(origin.db, apiRequest({
        method: 'POST',
        path: RILEY_INVITATION + '/deliveries/',
        token: await adminToken(),
        body: { at: nowUtc() },
        headers: { 'If-Match': '"' + head.id + '"' },
    }));
    assertStrictEquals(resent.status, HTTP_CREATED);
    await resent.body?.cancel();
    await handler.mail.supervisor.settled();
}

Deno.test('the accept form fills from identity PII, sends what is'
    + ' typed, refuses an empty name in the page, and keeps what is'
    + ' typed across a repaint', async () => {
    await withMemberPage(browser.get(), RILEY.email,
        async (page, origin) => {
            await openAcceptForm(page, origin);
            assertStrictEquals(
                await page.evaluate<string>(VALUE_OF('#accept-name')),
                'Riley Okafor',
            );
            assertStrictEquals(
                await page.evaluate<string>(VALUE_OF('#accept-email')),
                RILEY.email,
            );
            assertStrictEquals(
                await page.evaluate<string>(ACTIVE_ID), 'accept-name',
            );
            const requests = recordRequests(page);
            try {
                await fill(page, '#accept-name', '');
                await page.click(SEND_ACCEPT);
                await page.until(
                    TEXT_IS('#accept-name-error', PERSON_NAME_REFUSED),
                    'the empty name refused',
                );
                assertStrictEquals(putsIn(requests.sent), 0);
                await fill(page, '#accept-phone', TYPED_PHONE);
                // The marker goes with the form a repaint replaces.
                await page.evaluate(
                    `document.querySelector(${JSON.stringify(FORM)})`
                    + `.dataset.beforeRing = ''`,
                );
                await resendAsTony(origin);
                await page.until(
                    `(() => { const form = document.querySelector(${
                        JSON.stringify(FORM)});`
                    + ` return !!form`
                    + ` && !('beforeRing' in form.dataset); })()`,
                    'the ring repaints the open form',
                );
                assertStrictEquals(
                    await page.evaluate<string>(
                        VALUE_OF('#accept-phone'),
                    ),
                    TYPED_PHONE,
                );
                await fill(page, '#accept-name', 'Riley O.');
                await page.click(SEND_ACCEPT);
                await page.until(
                    TOAST_SAYS('Invitation accepted'), 'accepted',
                );
                assertStrictEquals(putsIn(requests.sent), 1);
            } finally {
                requests.off();
            }
            const pii = await handleRequest(origin.db, apiRequest({
                method: 'GET',
                path: RILEY_INVITATION + '/pii',
                token: await adminToken(),
            }));
            assertStrictEquals(pii.status, HTTP_OK);
            const served = await pii.json() as {
                readonly name: string;
                readonly phone: string;
            };
            assertStrictEquals(served.name, 'Riley O.');
            assertStrictEquals(served.phone, TYPED_PHONE);
        });
});

Deno.test('two submits in a row send one accept', async () => {
    await withMemberPage(browser.get(), RILEY.email,
        async (page, origin) => {
            await openAcceptForm(page, origin);
            const requests = recordRequests(page);
            try {
                await withHeldRequests(
                    page, '*/api/*',
                    (request) => request.method === 'PUT',
                    async (hold) => {
                        // Each submit asks the form the page
                        // shows at that moment.
                        await page.evaluate(`(() => {
                            const form = () => document
                                .querySelector(${JSON.stringify(FORM)});
                            form().requestSubmit();
                            form().requestSubmit();
                        })()`);
                        const first = await hold.next();
                        const disabledInFlight =
                            await page.evaluate<boolean>(
                                `document.querySelector(${
                                    JSON.stringify(SEND_ACCEPT)
                                }).disabled`,
                            );
                        hold.stopHolding();
                        await hold.release(first);
                        await hold.releaseHeld();
                        await page.until(
                            TOAST_SAYS('Invitation accepted'),
                            'accepted',
                        );
                        assertStrictEquals(putsIn(requests.sent), 1);
                        assert(disabledInFlight, 'submit enabled');
                    },
                );
            } finally {
                requests.off();
            }
            assert(!(await page.evaluate<boolean>(
                TOAST_SAYS('This invitation changed'),
            )));
        });
});

// The organization admin's seat at the seed's second
// organization invites Riley too, so Riley holds two pending
// invitations, one card each.
async function inviteRileyAtOrganizationTwo(origin: Origin): Promise<void> {
    const handler = mailHandler(alwaysSent);
    const invited = await handler.handle(origin.db, apiRequest({
        method: 'POST',
        path: `/organizations/${ORGANIZATION_TWO}/invitations/`,
        token: await organizationToken(
            ORGANIZATION_ADMIN_ID, ORGANIZATION_TWO,
        ),
        body: { email: RILEY.email, at: nowUtc(), expiresAt: OPEN },
    }));
    assertStrictEquals(invited.status, HTTP_CREATED);
    await invited.body?.cancel();
    await handler.mail.supervisor.settled();
}

const acceptOn = (id: string): string =>
    `[data-invitation-id=${JSON.stringify(id)}] ${ACCEPT}`;

// The invitation whose card holds the open form, or '': one
// expression, so a comparison after it reads the whole.
const FORM_ROW = `(document.querySelector(${JSON.stringify(FORM)})`
    + `?.closest('[data-invitation-id]')?.dataset.invitationId ?? '')`;

// Counts, in the page, each fill read whose body has settled.
// The client reads a body by arrayBuffer, and what follows its
// settling (the message, the GET, the fill, and the press's
// own continuation) runs in microtasks, in the same turn as
// the count: an evaluate that reads the count runs after them.
const COUNT_FILL_READS = `(() => {
    window.fillReadsSettled = 0;
    const read = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = function () {
        const body = read.call(this);
        if (new URL(this.url).pathname.endsWith(${
            JSON.stringify(`/identities/${RILEY.id}/pii`)})) {
            const settled = () => { window.fillReadsSettled += 1; };
            body.then(settled, settled);
        }
        return body;
    };
})()`;

// One turn of the page's task queue.
const NEXT_TASK = 'new Promise((settle) => setTimeout(settle, 0))';

// The invitations page with Riley's two cards drawn: their
// invitations' ids, first card first.
async function openTwoInvitations(
    page: Page,
    origin: Origin,
): Promise<readonly [string, string]> {
    await inviteRileyAtOrganizationTwo(origin);
    await page.navigate(registryUrl(origin.baseUrl, 'invitations'));
    await page.ready('invitations');
    await page.until(
        `document.querySelectorAll(${
            JSON.stringify(ACCEPT)}).length === 2`,
        'two invitations',
    );
    const [first, last] = await page.evaluate<string[]>(
        `[...document.querySelectorAll('[data-invitation-id]')]`
        + `.map(row => row.dataset.invitationId)`,
    );
    assert(first !== undefined && last !== undefined);
    return [first, last];
}

Deno.test('the accept form opens on the latest Accept pressed',
async () => {
    await withMemberPage(browser.get(), RILEY.email,
        async (page, origin) => {
            const [pressedFirst, pressedLast] =
                await openTwoInvitations(page, origin);
            await page.evaluate(COUNT_FILL_READS);
            await withHeldRequests(
                page, '*/api/*',
                (request) => request.method === 'GET'
                    && new URL(request.url).pathname.endsWith('/pii'),
                async (hold) => {
                    await page.click(acceptOn(pressedFirst));
                    const firstFill = await hold.next();
                    hold.stopHolding();
                    await page.click(acceptOn(pressedLast));
                    await page.until(
                        `${FORM_ROW} === ${JSON.stringify(pressedLast)}`,
                        'the form open on the last pressed',
                    );
                    await hold.release(firstFill);
                    await page.until(
                        'window.fillReadsSettled === 2',
                        'the first fill read',
                    );
                    await page.evaluate(NEXT_TASK);
                    assertStrictEquals(
                        await page.evaluate<string>(FORM_ROW), pressedLast,
                    );
                },
            );
        });
});

Deno.test('a form opened while another accept is in flight draws its'
    + ' submit disabled until that accept answers', async () => {
    await withMemberPage(browser.get(), RILEY.email,
        async (page, origin) => {
            const [sentFirst, openedLast] =
                await openTwoInvitations(page, origin);
            await page.click(acceptOn(sentFirst));
            await page.until(
                `${FORM_ROW} === ${JSON.stringify(sentFirst)}`,
                'the form open on the first card',
            );
            await withHeldRequests(
                page, '*/api/*',
                (request) => request.method === 'PUT',
                async (hold) => {
                    await page.evaluate(
                        `document.querySelector(${JSON.stringify(FORM)})`
                        + '.requestSubmit()',
                    );
                    const sent = await hold.next();
                    hold.stopHolding();
                    await page.click(acceptOn(openedLast));
                    await page.until(
                        `${FORM_ROW} === ${JSON.stringify(openedLast)}`,
                        'the form open on the last card',
                    );
                    assert(await page.evaluate<boolean>(
                        `document.querySelector(${
                            JSON.stringify(SEND_ACCEPT)}).disabled`,
                    ), 'the submit is disabled while an accept is held');
                    await hold.release(sent);
                    await page.until(
                        TOAST_SAYS('Invitation accepted'), 'accepted',
                    );
                },
            );
            assertStrictEquals(
                await page.evaluate<string>(FORM_ROW), openedLast,
            );
            assert(!(await page.evaluate<boolean>(
                `document.querySelector(${
                    JSON.stringify(SEND_ACCEPT)}).disabled`,
            )), 'the submit is enabled once the held accept answers');
        });
});

Deno.test('a field the API refuses shows its words under it, and'
    + ' Cancel sends nothing', async () => {
    await withMemberPage(browser.get(), RILEY.email,
        async (page, origin) => {
            await openAcceptForm(page, origin);
            const tooLong = '5'.repeat(PHONE_MAX_LENGTH + 1);
            const requests = recordRequests(page);
            try {
                await fill(page, '#accept-phone', tooLong);
                await page.click(SEND_ACCEPT);
                await page.until(
                    TEXT_IS('#accept-phone-error', PHONE_REFUSED),
                    'the phone refused',
                );
                assertStrictEquals(putsIn(requests.sent), 1);
                assertStrictEquals(
                    await page.evaluate<string | null>(
                        `document.querySelector('#accept-phone')`
                        + `.getAttribute('aria-invalid')`,
                    ),
                    'true',
                );
                assert(!(await page.evaluate<boolean>(
                    `document.querySelector(${
                        JSON.stringify(SEND_ACCEPT)}).disabled`,
                )), 'the submit is enabled once the 400 answers');
                assertStrictEquals(
                    await page.evaluate<string>(ACTIVE_ID),
                    'accept-phone',
                );
                assertStrictEquals(
                    await page.evaluate<string>(
                        VALUE_OF('#accept-phone'),
                    ),
                    tooLong,
                );
                await page.click(CANCEL_ACCEPT);
                await page.until(
                    `!document.querySelector(${JSON.stringify(FORM)})`,
                    'the form closed',
                );
                assert(await page.evaluate<boolean>(
                    `document.activeElement?.matches(${
                        JSON.stringify(ACCEPT)})`,
                ));
                assertStrictEquals(putsIn(requests.sent), 1);
            } finally {
                requests.off();
            }
        });
});

Deno.test('a failed send keeps focus on the submit that sent it',
async () => {
    await withMemberPage(browser.get(), RILEY.email,
        async (page, origin) => {
            await openAcceptForm(page, origin);
            await fill(page, '#accept-phone', TYPED_PHONE);
            await withHeldRequests(
                page, '*/api/*',
                (request) => request.method === 'PUT',
                async (hold) => {
                    await page.click(SEND_ACCEPT);
                    await hold.answer(await hold.next(), HTTP_CONFLICT);
                    await page.until(TOAST_SAYS('Failed:'), 'failed');
                },
            );
            assertStrictEquals(
                await page.evaluate<string>(VALUE_OF('#accept-phone')),
                TYPED_PHONE,
            );
            assert(!(await page.evaluate<boolean>(
                `document.querySelector(${
                    JSON.stringify(SEND_ACCEPT)}).disabled`,
            )), 'the submit is enabled once the 409 answers');
            assert(await page.evaluate<boolean>(
                `document.activeElement === document.querySelector(${
                    JSON.stringify(SEND_ACCEPT)})`,
            ), 'focus is on '
                + await page.evaluate<string>(
                    'document.activeElement?.tagName ?? ""',
                ));
            // A send begun in a field, as Enter there begins it,
            // keeps that field.
            await withHeldRequests(
                page, '*/api/*',
                (request) => request.method === 'PUT',
                async (hold) => {
                    await page.evaluate(`(() => {
                        document.querySelector('#accept-phone').focus();
                        document.querySelector(${JSON.stringify(FORM)})
                            .requestSubmit();
                    })()`);
                    await hold.answer(await hold.next(), HTTP_CONFLICT);
                    // Drawn disabled before the PUT left, the
                    // submit is enabled once its answer is shown.
                    await page.until(
                        `!document.querySelector(${
                            JSON.stringify(SEND_ACCEPT)}).disabled`,
                        'the second send answered',
                    );
                },
            );
            assertStrictEquals(
                await page.evaluate<string>(ACTIVE_ID), 'accept-phone',
            );
        });
});

Deno.test('an invitation that expires while its form is open'
    + ' closes the form and sends nothing', async () => {
    await withMemberPage(browser.get(), DAVID_EMAIL,
        async (page, origin) => {
            await page.navigate(
                registryUrl(origin.baseUrl, 'invitations'),
            );
            await page.ready('invitations');
            await page.until(
                TEXT_IS('#invitations-list', 'No invitations.'),
                'no invitations',
            );
            const expiresMs = Date.now() + EXPIRY_WINDOW_MS;
            const handler = mailHandler(alwaysSent);
            const invited = await handler.handle(
                origin.db, apiRequest({
                    method: 'POST',
                    path: INVITATIONS,
                    token: await adminToken(),
                    body: {
                        email: DAVID_EMAIL,
                        at: nowUtc(),
                        expiresAt: new Date(expiresMs).toISOString()
                            .replace(/Z$/, '000Z'),
                    },
                }),
            );
            assertStrictEquals(invited.status, HTTP_CREATED);
            await invited.body?.cancel();
            await handler.mail.supervisor.settled();
            // The invitation rings the page, which draws it.
            await page.waitFor(ACCEPT);
            await page.click(ACCEPT);
            await page.waitFor(FORM);
            const requests = recordRequests(page);
            try {
                await page.until(
                    `Date.now() > ${expiresMs}`,
                    'the invitation expires',
                    EXPIRY_WINDOW_MS + 5_000,
                );
                await page.click(SEND_ACCEPT);
                await page.until(
                    TOAST_SAYS('the invitation expired at'), 'expired',
                );
                assert(!(await page.evaluate<boolean>(
                    `!!document.querySelector(${JSON.stringify(FORM)})`,
                )));
                assertStrictEquals(
                    await page.evaluate<string>(
                        TEXT_OF('#invitations-list'),
                    ),
                    'No invitations.',
                );
                assertStrictEquals(putsIn(requests.sent), 0);
            } finally {
                requests.off();
            }
        });
});
