import {
    assert, assertEquals, assertFalse, assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { apiRequest } from '../http-fixtures.ts';
import { organizationToken } from '../token-fixtures.ts';
import { HTTP_GONE, HTTP_OK } from '../../shared/http-errors.ts';
import { MEMBER_WITHOUT_PII_NAME } from
    '../../client/members-union.ts';
import {
    adminToken, recordRequests, rewriteBehind, stays, TEXT_OF,
    useBrowser, withAdminPage, withHeldRequests,
    type Origin, type Page, type PausedRequest,
} from './fixtures.ts';
import { DELETE, GET, PUT } from '../in-page-facade.ts';
import { operationIdHeader } from '../operation-id-header.ts';
import type { MembershipEntity } from '../../shared/types.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import { memberLisa } from '../../api/mock-data/lead-to-close-flow.ts';

const browser = useBrowser();
// Marcus Johnson, seeded at Stark as a member.
const PERSON_ID = 'SsVAZghfSzMZRZmxNKIizw';
const PROFILE_PATH = `organizations/${STARK_ORGANIZATION}`
    + `/invitations/${STARK_ORGANIZATION}:${PERSON_ID}/profile`;
const THEIRS = 'Titled Behind';
// Time enough for a read or a repaint that should not come.
const HELD_MS = 400;
const PAGE_TITLE = `[...document.querySelectorAll(`
    + `'.member-cards-slot p.label')]`
    + `.find(p => p.textContent.trim() === 'Title')`
    + `?.nextElementSibling?.textContent.trim()`;

async function openPerson(page: Page, origin: Origin): Promise<void> {
    await page.navigate(registryUrl(
        origin.baseUrl, 'members', 'id=' + PERSON_ID,
    ));
    await page.ready('members');
    await page.waitFor('#member-edit-btn');
}

// The organization admin's change to the open member, as
// from another tab.
function retitleBehind(origin: Origin): Promise<void> {
    return rewriteBehind(origin, PROFILE_PATH, { title: THEIRS });
}

function untilRetitled(page: Page): Promise<unknown> {
    return page.until(
        `(${PAGE_TITLE}) === ${JSON.stringify(THEIRS)}`,
        'the panel shows their title',
    );
}

async function untilListRepaints(
    page: Page, write: () => Promise<void>,
): Promise<void> {
    await page.evaluate(
        `document.querySelector('[data-member-id]')`
        + `.dataset.painted = 'before'`,
    );
    await write();
    await page.until(
        `document.querySelector(`
        + `'[data-member-id][data-painted]') === null`,
        'the list repainted',
    );
}

Deno.test(
    'a focused control keeps focus through another person\'s write',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openPerson(page, origin);
            await page.evaluate(
                `document.getElementById('member-edit-btn').focus()`,
            );
            await retitleBehind(origin);
            await untilRetitled(page);
            assertStrictEquals(
                await page.evaluate<string>(
                    'document.activeElement.id',
                ),
                'member-edit-btn',
            );
        });
    },
);

Deno.test('a pressed strength keeps focus', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openPerson(page, origin);
        await page.evaluate(
            `document.getElementById('member-edit-btn').click()`,
        );
        await page.waitFor('.strength-chip');
        const pressed = await page.evaluate<string>(
            `(() => { const c = document.querySelector(`
            + `'.strength-chip'); c.focus(); c.click();`
            + ` return c.dataset.strength; })()`,
        );
        assertStrictEquals(
            await page.evaluate<string | undefined>(
                'document.activeElement.dataset.strength',
            ),
            pressed,
        );
    });
});

const REMOVE_OPEN = `document.querySelector(`
    + `'#confirm-remove-dialog[open]') !== null`;

Deno.test(
    'an open Remove dialog outlives another person\'s write, and'
    + ' removes the member',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openPerson(page, origin);
            await page.evaluate(
                `document.getElementById('member-remove-btn')`
                + `.click()`,
            );
            await page.waitFor('#confirm-remove-dialog[open]');
            await untilListRepaints(
                page, () => retitleBehind(origin),
            );
            await stays(page, REMOVE_OPEN, HELD_MS);
            assert(await page.evaluate<boolean>(REMOVE_OPEN));
            await page.evaluate(
                `document.querySelector(`
                + `'[data-member-action="confirm-remove"]').click()`,
            );
            await page.until(
                `document.querySelector('[data-member-id]') !== null`
                + ` && document.querySelector(`
                + `'[data-member-id="${PERSON_ID}"]') === null`,
                'the member left the list',
            );
        });
    },
);

// The last read of an open, sent once the person's own have
// answered.
function isSeatsRead(request: PausedRequest): boolean {
    return request.method === 'GET'
        && request.url.includes('/memberships/?state=accepted');
}

Deno.test(
    'a write during the first read is read after it',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openPerson(page, origin);
            const other = await page.evaluate<string>(
                `[...document.querySelectorAll('[data-member-id]')]`
                + `.map(c => c.dataset.memberId)`
                + `.find(id => id !== ${JSON.stringify(PERSON_ID)})`,
            );
            await page.evaluate(
                `document.querySelector('[data-member-id="${other}"]')`
                + `.click()`,
            );
            await page.until(
                `document.querySelector('[aria-current="true"]')`
                + `?.dataset.memberId === ${JSON.stringify(other)}`
                + ` && document.getElementById('member-edit-btn')`
                + ` !== null`,
                'another member open',
            );
            await withHeldRequests(
                page, '*/api/*', isSeatsRead,
                async (hold) => {
                    await page.evaluate(
                        `document.querySelector(`
                        + `'[data-member-id="${PERSON_ID}"]').click()`,
                    );
                    // The title it read is from before the
                    // write: only a later read can show theirs.
                    const first = await hold.next();
                    hold.stopHolding();
                    await untilListRepaints(
                        page, () => retitleBehind(origin),
                    );
                    await hold.release(first);
                    await untilRetitled(page);
                },
            );
        });
    },
);

Deno.test('one ring reads the open member once', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openPerson(page, origin);
        await page.evaluate('performance.clearResourceTimings()');
        await retitleBehind(origin);
        await untilRetitled(page);
        // The list reads the roster, and never this.
        const reads = `performance.getEntriesByType('resource')`
            + `.filter(e => decodeURIComponent(`
            + `new URL(e.name).pathname).endsWith(`
            + `'/invitations/${STARK_ORGANIZATION}:${PERSON_ID}'`
            + `)).length`;
        await stays(page, reads, HELD_MS);
        assertStrictEquals(await page.evaluate<number>(reads), 1);
    });
});

Deno.test('after Try Again one invitation posts once', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await withHeldRequests(
            page, '*/api/*',
            (request) => request.method === 'GET'
                && request.url.includes('/memberships/'),
            async (hold) => {
                await page.navigate(
                    registryUrl(origin.baseUrl, 'members'),
                );
                await hold.answer(await hold.next(), 500);
                await page.waitFor('#member-list [data-retry-btn]');
                hold.stopHolding();
                await hold.releaseHeld();
                await page.evaluate(
                    `document.querySelector(`
                    + `'#member-list [data-retry-btn]').click()`,
                );
                await page.waitFor('#member-edit-btn');
            },
        );
        let posts = 0;
        await withHeldRequests(
            page, '*/invitations/',
            (request) => {
                if (request.method === 'POST') posts += 1;
                return false;
            },
            async () => {
                await page.evaluate(
                    `(() => {`
                    + ` const at = (id) => document`
                    + `.getElementById(id);`
                    + ` at('invite-member-btn').click();`
                    + ` at('invite-email').value`
                    + ` = 'new.person@example.com';`
                    + ` at('invite-member-submit').click(); })()`,
                );
                await page.until(
                    `document.getElementById(`
                    + `'invite-member-report').textContent.trim()`
                    + ` !== ''`,
                    'the report',
                );
            },
        );
        assertStrictEquals(posts, 1);
    });
});

// The viewer, Stark's one organization admin, whose seat
// therefore offers no Remove.
const ADMIN_MEMBER_ID = 'XXZruirZyAOoRpNxaDnpSA';
const REMOVE_OFFERED = `document.getElementById(`
    + `'member-remove-btn') !== null`;

// The organization admin seats Marcus as a second one, as
// from another tab.
async function seatAsAdminBehind(origin: Origin): Promise<void> {
    const path = `organizations/${STARK_ORGANIZATION}`
        + `/invitations/${STARK_ORGANIZATION}:${PERSON_ID}`;
    const token = await adminToken();
    const read = await GET<MembershipEntity>(
        origin.db, path, token, operationIdHeader(),
    );
    const { state, at } = read.body().toValue();
    await PUT(
        origin.db, path, { state, at, type: 'admin' }, token,
        operationIdHeader([
            ['If-Match', read.query('header.etag').toText()],
        ]),
    );
}

// A seat that changed while the form was open: the save's
// reload shows what is stored, the seats too. The bell is
// muted, so no later read repairs what the reload drew.
Deno.test(
    'a save shows Remove as the seats stand now',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(registryUrl(
                origin.baseUrl, 'members', 'id=' + ADMIN_MEMBER_ID,
            ));
            await page.ready('members');
            await page.waitFor('#member-edit-btn');
            assertFalse(await page.evaluate<boolean>(REMOVE_OFFERED));
            await page.evaluate(
                `document.getElementById('member-edit-btn').click()`,
            );
            await page.waitFor('#member-title');
            await origin.withBellMuted(async () => {
                await seatAsAdminBehind(origin);
                await page.evaluate(`(() => {
                    const title = document.getElementById(
                        'member-title');
                    title.value = 'Retitled';
                    title.dispatchEvent(
                        new Event('input', { bubbles: true }));
                    document.getElementById('member-save-btn')
                        .click();
                })()`);
                await page.until(
                    `document.getElementById('member-title') === null`
                    + ` && (${PAGE_TITLE}) === 'Retitled'`,
                    'read mode, saved',
                );
            });
            assert(await page.evaluate<boolean>(REMOVE_OFFERED));
        });
    },
);

// The seed's Lisa Wang, a Stark member, whose details the
// organization admin removes.
const LISA_WANG = memberLisa;
const LISA_MEMBER_PII = '/organizations/' + STARK_ORGANIZATION
    + '/invitations/' + STARK_ORGANIZATION + ':' + LISA_WANG
    + '/pii';
const LISA_IDENTITY_PII = '/identities/' + LISA_WANG + '/pii';

// An answer as a test compares two: its status, its etag,
// and its body.
async function answerAt(
    origin: Origin, path: string, token: string,
): Promise<[number, string | null, string]> {
    const res = await handleRequest(origin.db, apiRequest({
        method: 'GET', path, token,
    }));
    return [res.status, res.headers.get('etag'), await res.text()];
}

Deno.test(
    'an organization admin removes a member\'s details, and the'
    + ' member reads Member without PII',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const lisaToken = await organizationToken(
                LISA_WANG, STARK_ORGANIZATION,
            );
            const identityPiiBefore = await answerAt(
                origin, LISA_IDENTITY_PII, lisaToken,
            );
            assertStrictEquals(identityPiiBefore[0], HTTP_OK);
            await page.navigate(registryUrl(
                origin.baseUrl, 'members', 'id=' + LISA_WANG,
            ));
            await page.ready('members');
            await page.waitFor('#member-remove-details-btn');
            await page.evaluate(
                `document.getElementById(`
                + `'member-remove-details-btn').click()`,
            );
            await page.waitFor('#confirm-remove-details-dialog[open]');
            await page.evaluate(
                `document.querySelector('[data-member-action=`
                + `"confirm-remove-details"]').click()`,
            );
            await page.until(
                `[...document.querySelectorAll('.toast')]`
                + `.some((t) => t.textContent.includes(`
                + `'Details removed'))`,
                'the removal told',
            );
            const row = `[data-member-id="${LISA_WANG}"]`
                + ` .list-detail-row-title`;
            await page.until(
                `${TEXT_OF('#member-panel h2')} === `
                + `${JSON.stringify(MEMBER_WITHOUT_PII_NAME)}`
                + ` && ${TEXT_OF(row)} === `
                + `${JSON.stringify(MEMBER_WITHOUT_PII_NAME)}`,
                'the panel and her row read Member without PII',
            );
            assertStrictEquals(
                (await answerAt(
                    origin, LISA_MEMBER_PII, await adminToken(),
                ))[0],
                HTTP_GONE,
            );
            assertEquals(
                await answerAt(origin, LISA_IDENTITY_PII, lisaToken),
                identityPiiBefore,
            );
        });
    },
);

const PERSON_MEMBER_PII = `organizations/${STARK_ORGANIZATION}`
    + `/invitations/${STARK_ORGANIZATION}:${PERSON_ID}/pii`;
// The accepted seats, which the panel reads for its admin
// seats and the list for its roster.
const SEATS = `organizations/${STARK_ORGANIZATION}/memberships/`;
const REMOVE_DETAILS_OPEN = `document.querySelector(`
    + `'#confirm-remove-details-dialog[open]') !== null`;
// Each toast shown, its kind and its words.
const TOASTS = `JSON.stringify([...document.querySelectorAll(`
    + `'.toast')].map((t) => [t.className, `
    + `t.querySelector('.toast-message').textContent]))`;

// The organization admin removes Marcus's details, as from
// another tab: the viewer's own token.
async function removeDetailsBehind(origin: Origin): Promise<void> {
    await DELETE(
        origin.db, PERSON_MEMBER_PII, await adminToken(),
        operationIdHeader(),
    );
}

Deno.test(
    'a removal under the open confirm reads as removed, and sends'
    + ' no second DELETE',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openPerson(page, origin);
            await page.evaluate(
                `document.getElementById(`
                + `'member-remove-details-btn').click()`,
            );
            await page.waitFor('#confirm-remove-details-dialog[open]');
            assertStrictEquals(await page.evaluate<string>(TOASTS), '[]');
            const recorded = recordRequests(page);
            try {
                await page.evaluate('performance.clearResourceTimings()');
                await removeDetailsBehind(origin);
                // The panel's read again finds the details gone.
                await page.until(
                    `performance.getEntriesByType('resource')`
                    + `.some((e) => decodeURIComponent(`
                    + `new URL(e.name).pathname) === `
                    + `${JSON.stringify('/api/' + PERSON_MEMBER_PII)}`
                    + ` && e.responseStatus === ${HTTP_GONE})`,
                    'the panel read the removal',
                );
                // The read again ends with the seats, read
                // once the member's own reads are in.
                await page.until(
                    `(() => {`
                    + ` const at = (e) => decodeURIComponent(`
                    + `new URL(e.name).pathname);`
                    + ` const all = performance`
                    + `.getEntriesByType('resource');`
                    + ` const gone = all.find((e) => at(e) === `
                    + `${JSON.stringify('/api/' + PERSON_MEMBER_PII)});`
                    + ` return all.some((e) => at(e) === `
                    + `${JSON.stringify('/api/' + SEATS)}`
                    + ` && e.startTime >= gone.responseEnd); })()`,
                    'the panel read the seats',
                );
                assert(await page.evaluate<boolean>(REMOVE_DETAILS_OPEN));
                await page.evaluate(
                    `document.querySelector('[data-member-action=`
                    + `"confirm-remove-details"]').click()`,
                );
                await page.until(
                    `document.querySelector('.toast') !== null`,
                    'a toast',
                );
                await stays(page, TOASTS, HELD_MS);
                assertEquals(
                    JSON.parse(await page.evaluate<string>(TOASTS)),
                    [['toast toast-success', 'Details removed']],
                );
                await page.until(
                    `${TEXT_OF('#member-panel h2')} === `
                    + `${JSON.stringify(MEMBER_WITHOUT_PII_NAME)}`,
                    'the panel reads Member without PII',
                );
                assertStrictEquals(
                    await page.evaluate<boolean>(
                        `document.querySelector('#member-panel`
                        + ` #member-remove-details-btn') === null`,
                    ),
                    true,
                );
            } finally {
                recorded.off();
            }
            const toDetails = (method: string): number =>
                recorded.sent.filter((request) =>
                    request.method === method
                    && decodeURIComponent(
                        new URL(request.url).pathname,
                    ) === '/api/' + PERSON_MEMBER_PII
                ).length;
            assertStrictEquals(toDetails('GET'), 1);
            assertStrictEquals(toDetails('DELETE'), 0);
        });
    },
);
