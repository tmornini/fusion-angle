import { assert, assertStrictEquals } from '@std/assert';
import { useBrowser, withAdminPage } from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';

const browser = useBrowser();
const CARD = (box: string) =>
    `document.querySelector('${box} > .card')`;
const PAINTED = `!!${CARD('#objectives-box')}`
    + ` && !!${CARD('#sent-invitations-box')}`;
const RECTS = `(() => {`
    + ` const r = (el) => el.getBoundingClientRect();`
    + ` const o = r(${CARD('#objectives-box')});`
    + ` const u = r(${CARD('.organization-usage')});`
    + ` const s = r(${CARD('#sent-invitations-box')});`
    + ` const wide = document.documentElement.scrollWidth`
    + ` > document.documentElement.clientWidth;`
    + ` const cut = [...document.querySelectorAll(`
    + `'#sent-invitations-list p')]`
    + `.some((p) => p.scrollWidth > p.clientWidth);`
    + ` return { o: o.toJSON(), u: u.toJSON(),`
    + ` s: s.toJSON(), wide, cut }; })()`;

type Rects = {
    readonly o: DOMRect;
    readonly u: DOMRect;
    readonly s: DOMRect;
    readonly wide: boolean;
    readonly cut: boolean;
};

Deno.test('the Organization columns end on the same line',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(1280, 800, false);
        await page.navigate(
            registryUrl(origin.baseUrl, 'organization'));
        await page.ready('organization');
        await page.until(PAINTED, 'both columns painted');
        const { o, u, s, wide, cut } =
            await page.evaluate<Rects>(RECTS);
        assertStrictEquals(cut, false);
        assert(o.right <= u.left, 'objectives sit left');
        assertStrictEquals(u.top, o.top);
        assert(s.top >= u.bottom, 'invitations under usage');
        assert(Math.abs(o.bottom - s.bottom) <= 1);
        assertStrictEquals(wide, false);
    });
});

Deno.test('the Organization cards stack on a narrow screen',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(390, 844, true);
        await page.navigate(
            registryUrl(origin.baseUrl, 'organization'));
        await page.ready('organization');
        await page.until(PAINTED, 'all cards painted');
        const { o, u, s, wide } =
            await page.evaluate<Rects>(RECTS);
        assert(u.top >= o.bottom, 'usage under objectives');
        assert(s.top >= u.bottom, 'invitations under usage');
        assertStrictEquals(wide, false);
    });
});

// The seeded pending invitation's address, and the most lines
// it may stand on in its row. It is wider than its column at
// 1280 and at 320 px, and breaks once after `seed-` and once
// where the line ends.
const INVITEE = seedAddress('riley.okafor');
const ADDRESS_LINES_MAX = 3;

// The address's text and the lines its text stands on: one
// line box per distinct top among the text's own rectangles.
const ADDRESS_SEEN = `(() => {
    const address = [...document.querySelectorAll(
        '#sent-invitations-list [data-invitation-id]'
        + ' p.font-medium')]
        .find((p) => p.textContent.trim() === ${
            JSON.stringify(INVITEE)});
    if (address === undefined) return null;
    const range = document.createRange();
    range.selectNodeContents(address);
    const tops = [...range.getClientRects()]
        .map((each) => Math.round(each.top));
    return {
        text: address.textContent.trim(),
        lines: new Set(tops).size,
    };
})()`;

for (const width of [1280, 320]) {
    Deno.test(
        `a sent invitation's address stands on few lines at ${
            width} px`,
        async () => {
            await withAdminPage(browser.get(), async (page, origin) => {
                await page.setViewport(width, 800, false);
                await page.navigate(
                    registryUrl(origin.baseUrl, 'organization'));
                await page.ready('organization');
                const seen = await page.until<{
                    text: string; lines: number;
                }>(ADDRESS_SEEN, 'the invitee\'s row');
                assertStrictEquals(seen.text, INVITEE);
                assert(
                    seen.lines >= 1
                        && seen.lines <= ADDRESS_LINES_MAX,
                    `the address stands on ${seen.lines} lines`,
                );
            });
        },
    );
}
