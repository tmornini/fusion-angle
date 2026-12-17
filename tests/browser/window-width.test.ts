// No page scrolls sideways. A wide part scrolls inside its
// own box, and on a phone every page the sidebar leads to,
// and the flow designer, fits the window.
import { assertEquals } from '@std/assert';
import { registryUrl } from '../../web-app/app/browser-drive.ts';
import {
    type Page, useBrowser, withAdminPage,
} from './fixtures.ts';

const browser = useBrowser();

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
