import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    rewriteBehind, SHIFT, stays, useBrowser, withAdminPage,
    withHeldRequests,
    type Origin, type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';

const browser = useBrowser();
const ROW = 'data-objective-id';

function idsOf(selector: string): string {
    return `[...document.querySelectorAll('${selector}')]`
        + `.map(row => row.getAttribute('${ROW}'))`;
}

async function openOrganization(
    page: Page, origin: Origin,
): Promise<string[]> {
    await page.navigate(
        registryUrl(origin.baseUrl, 'organization'));
    await page.ready('organization');
    await page.waitFor(`[${ROW}] .drag-handle`);
    return await page.evaluate<string[]>(idsOf(`[${ROW}]`));
}

// Another organization admin moves the last objective first.
async function moveLastFirst(
    page: Page, origin: Origin, order: readonly string[],
): Promise<void> {
    const last = order.at(-1)!;
    await rewriteBehind(
        origin,
        `organizations/${STARK_ORGANIZATION}/objectives/${last}`,
        { position: 0 },
    );
    await page.until(
        `${idsOf(`[${ROW}]`)}[0] === ${JSON.stringify(last)}`,
        'the last objective drawn first',
    );
}

Deno.test(
    'a selected group outlives another person\'s write',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const order = await openOrganization(page, origin);
            const group = order.slice(0, 2);
            for (const id of group) {
                const at = await page.center(
                    `[${ROW}="${id}"] .objective-text`);
                await page.press(at, SHIFT);
                await page.release(at, SHIFT);
            }
            const selected =
                idsOf(`[data-selecting] [${ROW}][data-selected]`);
            assertEquals(
                await page.evaluate<string[]>(selected), group);
            await moveLastFirst(page, origin, order);
            assertEquals(
                await page.evaluate<string[]>(selected), group);
            // The bar still moves them.
            await page.click('[data-selection-move="bottom"]');
            await page.until(
                `${idsOf(`[${ROW}]`)}.slice(-2).join()`
                + ` === ${JSON.stringify(group.join())}`,
                'the group moved to the bottom',
            );
        });
    },
);

Deno.test(
    'a focused objective\'s Edit keeps focus through another'
    + ' person\'s write',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const order = await openOrganization(page, origin);
            await page.evaluate(
                `document.querySelector('[${ROW}="${order[1]}"]`
                + ` [data-action="edit"]').focus()`,
            );
            await moveLastFirst(page, origin, order);
            assertEquals(
                await page.evaluate<unknown>(
                    `[document.activeElement.dataset.action,`
                    + ` document.activeElement.closest('[${ROW}]')`
                    + `?.getAttribute('${ROW}')]`,
                ),
                ['edit', order[1]],
            );
        });
    },
);

Deno.test('after Try Again one Save sends one PUT', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await withHeldRequests(
            page, '*/api/*',
            (request) => request.method === 'GET'
                && request.url.endsWith(
                    '/organizations/' + STARK_ORGANIZATION),
            async (hold) => {
                await page.navigate(
                    registryUrl(origin.baseUrl, 'organization'));
                const retry =
                    '#organization-content [data-retry-btn]';
                await hold.answer(await hold.next(), 500);
                await page.waitFor(retry);
                hold.stopHolding();
                await hold.releaseHeld();
                await page.click(retry);
                await page.waitFor('[data-org-action="edit"]');
            },
        );
        let puts = 0;
        await withHeldRequests(
            page, '*/organizations/' + STARK_ORGANIZATION,
            (request) => {
                if (request.method === 'PUT') puts += 1;
                return false;
            },
            async () => {
                await page.click('[data-org-action="edit"]');
                await page.waitFor('[data-org-action="save"]');
                await page.click('[data-org-action="save"]');
                await page.until(
                    `document.querySelector('.toast') !== null`
                    + ` && document.querySelector(`
                    + `'[data-org-action="edit"]') !== null`,
                    'the save told',
                );
            },
        );
        assertStrictEquals(puts, 1);
    });
});

const ACTIVE = `[data-list="active"] [${ROW}]`;
// Time enough for a write that should not come.
const HELD_MS = 400;

function countOf(selector: string): string {
    return `document.querySelectorAll('${selector}').length`;
}

// Each objective named, archived or made active again by
// another organization admin, one write at a time.
async function setStatesBehind(
    page: Page, origin: Origin, ids: readonly string[],
    state: 'active' | 'archived',
): Promise<void> {
    for (const id of ids) {
        await rewriteBehind(
            origin,
            `organizations/${STARK_ORGANIZATION}/objectives/${id}`,
            { state },
        );
    }
    const shown = state === 'active' ? ids.length : 0;
    await page.until(
        `${countOf(ACTIVE)} === ${shown}`, `${shown} active`,
    );
}

Deno.test(
    'a list emptied and filled again keeps one frame, one bar,'
    + ' and one PUT a key',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openOrganization(page, origin);
            const active = await page.evaluate<string[]>(idsOf(ACTIVE));
            await setStatesBehind(page, origin, active, 'archived');
            await page.navigate(
                registryUrl(origin.baseUrl, 'organization'));
            await page.ready('organization');
            await page.waitFor('[data-active-objectives]');
            assertStrictEquals(
                await page.evaluate<number>(countOf(ACTIVE)), 0);
            await setStatesBehind(page, origin, active, 'active');
            await setStatesBehind(page, origin, active, 'archived');
            await setStatesBehind(page, origin, active, 'active');
            assertStrictEquals(await page.evaluate<number>(
                countOf('[data-active-objectives]')), 1);
            assertStrictEquals(
                await page.evaluate<number>(countOf('.list-selection')),
                1,
            );
            const [first] = await page.evaluate<string[]>(idsOf(ACTIVE));
            let puts = 0;
            await withHeldRequests(
                page, '*/objectives/*',
                (request) => {
                    if (request.method === 'PUT') puts += 1;
                    return false;
                },
                async () => {
                    await page.evaluate(
                        `document.querySelector('${ACTIVE}`
                        + ` .drag-handle').focus()`,
                    );
                    await page.key('ArrowDown');
                    await page.until(
                        `${idsOf(ACTIVE)}[1] === ${JSON.stringify(first)}`,
                        'the objective moved down one slot',
                    );
                    await stays(page, `${idsOf(ACTIVE)}.join()`, HELD_MS);
                },
            );
            assertStrictEquals(puts, 1);
        });
    },
);
