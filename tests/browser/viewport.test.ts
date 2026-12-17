import { assert, assertStrictEquals } from '@std/assert';
import { useBrowser, withAdminPage } from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';

const browser = useBrowser();
const MOBILE = { width: 375, height: 800 };
const NARROW = { width: 320, height: 800 };
// .btn-icon's own width.
const TAP_WIDTH = 40;
// Between the sm and md breakpoints.
const TABLET = { width: 700, height: 800 };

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

