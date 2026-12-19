import { assert, assertStrictEquals } from '@std/assert';
import { useBrowser, withAdminPage } from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import {
    ONBOARDING, STATS_CANVAS, flowIdNamed, openStats,
} from './canvas.ts';

const browser = useBrowser();
const MOBILE = { width: 375, height: 800 };
const NARROW = { width: 320, height: 800 };
// .btn-icon's own width.
const TAP_WIDTH = 40;
// Between the sm and md breakpoints.
const TABLET = { width: 700, height: 800 };
const LAPTOP = { width: 1512, height: 801 };
const LARGE = { width: 3056, height: 1650 };
const WIDE_SHORT = { width: 3440, height: 900 };
const BASE_ROOT_PX = 16;
// The workspace's 96rem at the base root size.
const BASE_WORKSPACE_PX = 1536;
// flow-graph.ts's NODE_META_FONT, in drawing units.
const NODE_META_PX = '11px';

const ROOT_PX = `parseFloat(getComputedStyle(`
    + `document.documentElement).fontSize)`;

Deno.test('below 768px the drawer replaces the desktop sidebar',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(MOBILE.width, MOBILE.height, true);
        await page.navigate(registryUrl(origin.baseUrl, 'dashboard'));
        await page.ready('dashboard');
        assertStrictEquals(await page.evaluate<boolean>(
            `document.querySelector('#desktop-sidebar')`
            + `.checkVisibility()`,
        ), false);
        assertStrictEquals(await page.evaluate<boolean>(
            `document.querySelector('.mobile-header')`
            + `.checkVisibility()`,
        ), true);
        await page.setViewport(1280, 800, false);
        await page.until(
            `document.querySelector('#desktop-sidebar')`
            + `.checkVisibility()`,
            'desktop sidebar back',
        );
    });
});

Deno.test('a narrow phone still gets a sparkline track',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(
            NARROW.width, NARROW.height, true,
        );
        await page.navigate(registryUrl(origin.baseUrl, 'dashboard'));
        await page.ready('dashboard');
        await page.waitFor('.score-row-sparkline');
        const track = await page.rect('.score-row-sparkline');
        assert(
            track.width > 0,
            `sparkline track collapsed to ${track.width}px`,
        );
    });
});

for (const phone of [NARROW, MOBILE]) {
    Deno.test(
        `the menu button keeps its size at ${phone.width}px`,
        async () => {
            await withAdminPage(browser.get(), async (page, origin) => {
                await page.setViewport(
                    phone.width, phone.height, true,
                );
                await page.navigate(
                    registryUrl(origin.baseUrl, 'ideas'),
                );
                await page.ready('ideas');
                await page.waitFor(
                    '#mobile-header-organization .org-switcher',
                );
                const menu = await page.rect('#mobile-sidebar-open');
                assert(
                    menu.width >= TAP_WIDTH,
                    `menu button squeezed to ${menu.width}px`,
                );
                const signOut = await page.rect(
                    '.mobile-header [data-signout]',
                );
                assert(
                    signOut.x + signOut.width <= phone.width,
                    'the header runs past the window',
                );
            });
        },
    );
}

Deno.test('a phone shows the organization menu in place of the name',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(MOBILE.width, MOBILE.height, true);
        await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
        await page.ready('ideas');
        await page.waitFor(
            '#mobile-header-organization .org-switcher',
        );
        assertStrictEquals(await page.evaluate<boolean>(
            `document.querySelector('.mobile-header-title')`
            + `.checkVisibility()`,
        ), false);
        await page.setViewport(TABLET.width, TABLET.height, true);
        await page.until(
            `document.querySelector('.mobile-header-title')`
            + `.checkVisibility()`,
            'the name back from 640px',
        );
    });
});

Deno.test('a large window scales the page up; others do not',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(LARGE.width, LARGE.height, false);
        await page.navigate(registryUrl(origin.baseUrl, 'projects'));
        await page.ready('projects');
        const large = await page.evaluate<number>(ROOT_PX);
        assert(large > BASE_ROOT_PX, `root stayed ${large}px`);
        await page.waitFor('.workspace');
        const workspace = await page.rect('.workspace');
        assert(
            workspace.width > BASE_WORKSPACE_PX,
            `workspace stayed ${workspace.width}px`,
        );
        for (const size of [LAPTOP, WIDE_SHORT]) {
            await page.setViewport(size.width, size.height, false);
            await page.until(
                `${ROOT_PX} === ${BASE_ROOT_PX}`,
                `base root at ${size.width}x${size.height}`,
            );
        }
    });
});

Deno.test('canvas text keeps its drawn size in a large window',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(LARGE.width, LARGE.height, false);
        const flowId = await flowIdNamed(origin, ONBOARDING);
        await openStats(page, origin, flowId);
        await page.waitFor(`${STATS_CANVAS} .flow-stats-node-face`);
        assertStrictEquals(await page.evaluate<string>(
            `getComputedStyle(document.querySelector(`
            + `'${STATS_CANVAS} .flow-stats-node-face')).fontSize`,
        ), NODE_META_PX);
    });
});
