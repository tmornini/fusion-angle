import { assert, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { alwaysSent } from '../../api/mail-memory.ts';
import { nowUtc } from '../../shared/types.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import { membershipNameOf } from
    '../../shared/membership-name.ts';
import { apiRequest } from '../http-fixtures.ts';
import { mailHandler } from '../fixtures/mail-handler.ts';
import {
    adminToken, signIn, startOrigin, useBrowser,
    withTimeout,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { TEST_COMMIT } from '../fixtures/running-commit.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';

const browser = useBrowser();
// A seeded Wayne-only human: Stark can invite him.
const DAVID_EMAIL = seedAddress('david.martinez');
const DAVID = 'DAjUkaBUIZbXSQeoLDZEXQ';
// The seeded zero-membership identity, whose one pending
// invitation Tony Stark sent from Stark.
const RILEY_EMAIL = seedAddress('riley.okafor');
const INVITATIONS =
    `/organizations/${STARK_ORGANIZATION}/invitations/`;
const ACCEPT = '[data-invitation-action="accept"]';
const SEND_ACCEPT = '[data-invitation-action="send-accept"]';

Deno.test('an accept over a revoke paints the row'
+ ' revoked (V10)', async () => {
    await withTimeout((async () => {
        // One try per acquisition, so a later failure
        // still releases the earlier resource.
        const origin = await startOrigin({ commit: TEST_COMMIT });
        try {
            const at = nowUtc();
            const granted = await mailHandler(alwaysSent).handle(
                origin.db, apiRequest({
                    method: 'POST',
                    path: INVITATIONS,
                    token: await adminToken(),
                    body: {
                        email: DAVID_EMAIL,
                        at,
                        expiresAt:
                            '2099-12-31T00:00:00.000000Z',
                    },
                }),
            );
            assertStrictEquals(granted.status, 201);
            await granted.body?.cancel();
            const etag = granted.headers.get('etag');
            assert(etag !== null);
            const page = await browser.get().newPage();
            try {
                await signIn(page, origin, DAVID_EMAIL);
                await page.navigate(registryUrl(
                    origin.baseUrl, 'invitations',
                ));
                await page.ready('invitations');
                await page.waitFor(ACCEPT);
                // The admin revokes while the invitee's
                // page still holds the pending head; the
                // revoke rings no page, or it would re-read.
                const revoked = await origin.withBellMuted(
                    async () => handleRequest(
                        origin.db, apiRequest({
                            method: 'PUT',
                            path: INVITATIONS
                                + membershipNameOf(
                                    STARK_ORGANIZATION, DAVID,
                                ),
                            token: await adminToken(),
                            body: {
                                state: 'revoked',
                                at: nowUtc(),
                            },
                            headers: { 'If-Match': etag },
                        }),
                    ),
                );
                assertStrictEquals(revoked.status, 200);
                await revoked.body?.cancel();
                await page.click(ACCEPT);
                await page.waitFor(SEND_ACCEPT);
                await page.click(SEND_ACCEPT);
                await page.until(
                    `document.querySelector(`
                    + `'#invitations-list').textContent`
                    + `.includes('Revoked')`,
                    'row painted revoked',
                );
                assertStrictEquals(
                    await page.evaluate<number>(
                        `document.querySelectorAll(`
                        + `'[data-invitation-action]')`
                        + `.length`,
                    ),
                    0,
                );
                assert(
                    await page.until<boolean>(
                        `[...document.querySelectorAll(`
                        + `'.toast')].some(t =>`
                        + ` t.textContent.includes(`
                        + `'This invitation changed'))`,
                        'changed toast',
                    ),
                );
            } finally {
                await browser.get()
                    .disposeContext(page.contextId);
            }
        } finally {
            await origin.close();
        }
    })(), 'V10 revoked accept');
});

Deno.test('the seeded invitee sees who invites them (B27)',
async () => {
    await withTimeout((async () => {
        const origin = await startOrigin({ commit: TEST_COMMIT });
        try {
            const page = await browser.get().newPage();
            try {
                await signIn(page, origin, RILEY_EMAIL);
                await page.navigate(registryUrl(
                    origin.baseUrl, 'invitations',
                ));
                await page.ready('invitations');
                await page.until(
                    `(() => {`
                    + ` const text = document.querySelector(`
                    + `'#invitations-list').textContent;`
                    + ` return text.includes('Stark Industries')`
                    + ` && text.includes('Invited by Tony Stark');`
                    + ` })()`,
                    'card names the organization and inviter',
                );
            } finally {
                await browser.get()
                    .disposeContext(page.contextId);
            }
        } finally {
            await origin.close();
        }
    })(), 'B27 inviter named');
});
