// No page scrolls sideways. A wide part scrolls inside its
// own box, and on a phone every page fits the window.
import { assertEquals } from '@std/assert';
import { registryUrl } from '../../web-app/app/browser-drive.ts';
import { PAGE_REGISTRY } from '../../web-app/app/page-registry.ts';
import { ONBOARDING, openFlow, openStats } from './canvas.ts';
import {
    type Page, useBrowser, withAdminPage,
} from './fixtures.ts';

const browser = useBrowser();

const PHONE_WIDTHS: readonly number[] = [390, 320];
const PHONE_HEIGHT = 800;

// Seed index 0, so a Stark idea.
const STARK_IDEA = 'YvOylAxOjQcgmNmsSoVBPQ';
// Marcus Johnson.
const PERSON_ID = 'SsVAZghfSzMZRZmxNKIizw';

// What a page's address names, where it needs one to load.
const QUERY_OF: Readonly<Record<string, string>> = {
    'idea-convert': 'ideaId=' + STARK_IDEA,
    'identity-tokens': 'identityId=' + PERSON_ID,
    'identity-providers': 'identityId=' + PERSON_ID,
};

// A flow's two pages, which open once their drawing does.
const FLOW_PAGES: readonly string[] = ['flow-detail', 'flow-stats'];

const LOADED = Object.keys(PAGE_REGISTRY)
    .filter((key) => !FLOW_PAGES.includes(key));

// The page's own width, and the innermost elements that run
// past the window, which a failure names.
const WIDTH_OF = `(() => {
    const root = document.documentElement;
    const past = [...document.querySelectorAll('body *')]
        .filter((each) => each.checkVisibility()
            && each.getBoundingClientRect().right
                > root.clientWidth + 1);
    return {
        width: root.scrollWidth,
        past: past
            .filter((each) => !past.some((other) =>
                other !== each && each.contains(other)))
            .slice(0, 5)
            .map((each) => each.localName + ' '
                + (each.getAttribute('class') ?? '')),
    };
})()`;

async function tooWide(
    page: Page, name: string, width: number,
): Promise<string[]> {
    const seen = await page.evaluate<{
        width: number; past: readonly string[];
    }>(WIDTH_OF);
    if (seen.width <= width) return [];
    return [`${name} is ${seen.width} wide: ${
        seen.past.join(', ')}`];
}

// Each page is loaded at its width. A page resized across
// 768px slides its column over, and would be measured
// mid-slide.

// The narrowest window that keeps the sidebar beside the
// page, on the page with the widest parts.
Deno.test('a wide part scrolls inside its page', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(768, 800, false);
        await page.navigate(
            registryUrl(origin.baseUrl, 'design-system'),
        );
        await page.ready('design-system');
        assertEquals(
            await tooWide(page, 'design-system', 768), [],
        );
    });
});

for (const width of PHONE_WIDTHS) {
    Deno.test(`no page outgrows a ${width} px phone`, async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(width, PHONE_HEIGHT, false);
            const wide: string[] = [];
            for (const key of LOADED) {
                await page.navigate(registryUrl(
                    origin.baseUrl, key, QUERY_OF[key],
                ));
                await page.ready(key);
                wide.push(...await tooWide(page, key, width));
            }
            const flowId = await openFlow(page, origin, ONBOARDING);
            wide.push(...await tooWide(page, 'flow-detail', width));
            await openStats(page, origin, flowId);
            wide.push(...await tooWide(page, 'flow-stats', width));
            assertEquals(wide, []);
        });
    });
}
