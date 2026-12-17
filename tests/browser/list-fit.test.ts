import { assert } from '@std/assert';
import {
    useBrowser,
    withAdminPage,
    type Origin,
    type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';

const browser = useBrowser();
const PAGE_FITS = `document.documentElement.scrollHeight`
    + ` <= innerHeight`;
// Both sides end inside the window, a gap above its bottom.
const SIDES_FIT = `['.list-detail-list', '.list-detail-panel']`
    + `.every(s => document.querySelector(s)`
    + `.getBoundingClientRect().bottom <= innerHeight)`;
const LIST_SCROLLS = `(() => { const l = document`
    + `.querySelector('.list-detail-list');`
    + ` return l.scrollHeight > l.clientHeight`
    + ` && getComputedStyle(l).overflowY === 'auto'; })()`;

const LIST_UNFILLED = `getComputedStyle(document`
    + `.querySelector('.list-detail-list')).backgroundColor`
    + ` === 'rgba(0, 0, 0, 0)'`;
const NO_SCROLLBARS = `['html', '.list-detail-list',`
    + ` '.list-detail-panel'].every(s => getComputedStyle(`
    + `document.querySelector(s)).scrollbarWidth === 'none')`;

// Each list's card, and one of its rows.
const OTHER_LISTS = [
    ['organization', '#objectives-box > .card',
        '.objective-list-item'],
    ['organization', '#sent-invitations-box > .card',
        '#sent-invitations-list > [data-invitation-id]'],
] as const;

async function openProjectsAt(
    page: Page, origin: Origin, height: number,
): Promise<void> {
    await page.setViewport(1512, height, false);
    await page.navigate(registryUrl(origin.baseUrl, 'projects'));
    await page.ready('projects');
    await page.waitFor('#project-edit-btn');
}

Deno.test(
    'in a tall window the list and the panel scroll on their'
    + ' own, and nothing waits below the fold',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjectsAt(page, origin, 801);
            assert(await page.evaluate<boolean>(PAGE_FITS));
            assert(await page.evaluate<boolean>(SIDES_FIT));
            assert(await page.evaluate<boolean>(LIST_SCROLLS));
        });
    },
);

Deno.test(
    'the list takes no fill and neither side draws a scrollbar',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjectsAt(page, origin, 801);
            assert(await page.evaluate<boolean>(LIST_UNFILLED));
            assert(await page.evaluate<boolean>(NO_SCROLLBARS));
        });
    },
);

Deno.test('in a short window the page scrolls', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjectsAt(page, origin, 560);
        assert(!await page.evaluate<boolean>(PAGE_FITS));
        assert(!await page.evaluate<boolean>(LIST_SCROLLS));
    });
});

Deno.test(
    'the other lists draw outlined rows with no card around'
    + ' them',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            for (const [key, card, row] of OTHER_LISTS) {
                await page.navigate(registryUrl(origin.baseUrl, key));
                await page.ready(key);
                await page.waitFor(row);
                assert(await page.evaluate<boolean>(
                    `(() => { const style = (s) => getComputedStyle(`
                    + `document.querySelector(s));`
                    + ` const c = style(${JSON.stringify(card)});`
                    + ` const r = style(${JSON.stringify(row)});`
                    + ` return c.borderTopWidth === '0px'`
                    + ` && c.backgroundColor === 'rgba(0, 0, 0, 0)'`
                    + ` && r.borderTopWidth === '1px'`
                    + ` && r.backgroundColor === 'rgba(0, 0, 0, 0)';`
                    + ` })()`,
                ), card);
            }
        });
    },
);

Deno.test(
    'a project\'s overview shows whole beside the list',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjectsAt(page, origin, 801);
            await page.waitFor('#project-panel .score-grid');
            assert(await page.evaluate<boolean>(
                `(() => { const b = document.querySelector(`
                + `'#project-panel .list-detail-body');`
                + ` return b.scrollHeight <= b.clientHeight; })()`,
            ));
        });
    },
);
