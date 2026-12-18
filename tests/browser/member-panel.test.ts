import { assert, assertFalse, assertStrictEquals } from '@std/assert';
import {
    adminToken, rewriteBehind, stays, useBrowser, withAdminPage,
    withHeldRequests,
    type Origin, type Page, type PausedRequest,
} from './fixtures.ts';
import { GET, PUT } from '../in-page-facade.ts';
import { operationIdHeader } from '../operation-id-header.ts';
import type { MembershipEntity } from '../../shared/types.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';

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

// Another organization admin's change to the open member.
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

// Another organization admin seats Marcus as a second one.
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
