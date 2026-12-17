import { assertStrictEquals } from '@std/assert';
import {
    useBrowser,
    withAdminPage,
    withHeldRequests,
    writeBehindPages,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { sleep } from '../../web-app/app/cdp-client.ts';

const browser = useBrowser();
// A seeded approved, baseline-scored Stark project: its
// actual sliders are live on first paint.
const CUSTOMER_SEGMENTATION = 'wqGTTFdYUGnmBxWCppmkOQ';
const LOWER_EXPENSES = 'JobGWBxUTEBusPcVhYEKtA';
const ROW = `.score-row[data-objective-id="${LOWER_EXPENSES}"]`;
const DOTS =
    `document.querySelectorAll('${ROW} .spark-dot').length`;
const SLIDER = `#objective-slider-${LOWER_EXPENSES}`;
const SAVE = '[data-action="save-objectives"]';

Deno.test(
    'a Save in another same-jar tab adds a point to the'
    + ' dashboard Objectives box without a reload (K29)',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(
                registryUrl(origin.baseUrl, 'dashboard'),
            );
            await page.ready('dashboard');
            await page.waitFor(`${ROW} .spark-dot`);
            const before = await page.evaluate<number>(DOTS);
            // Same browser context — same cookie jar — as
            // the dashboard tab; disposed with it.
            const other = await browser.get().newPageIn(
                page.contextId,
            );
            await other.navigate(registryUrl(
                origin.baseUrl, 'projects',
                'id=' + CUSTOMER_SEGMENTATION,
            ));
            await other.ready('projects');
            await other.waitFor(
                `${SLIDER}.actual-slider:not([disabled])`,
            );
            // The sliders live on the project's Objectives tab.
            await other.click('[data-tab="project-objectives"]');
            await other.evaluate(`(() => {
                const slider = document.querySelector(${
                    JSON.stringify(SLIDER)
                });
                slider.value = '-44';
                slider.dispatchEvent(
                    new Event('input', { bubbles: true }),
                );
                return true;
            })()`);
            await other.until(
                `!document.querySelector(${
                    JSON.stringify(SAVE)
                }).disabled`,
                'Save enabled',
            );
            // Compositor click uses viewport coords; Save
            // sits below the 800px fold on this page.
            await other.evaluate(`document.querySelector(${
                JSON.stringify(SAVE)
            }).scrollIntoView({block: 'center'})`);
            await other.click(SAVE);
            await page.until(
                `${DOTS} === ${before + 1}`,
                'one more trend point',
            );
            assertStrictEquals(
                await page.evaluate<number>(DOTS), before + 1,
            );
        });
    },
);

// One ring wakes the score, objective, and project channels
// at once, and the Objectives box hears all three with one
// handler: one read of the objectives.
const BELL_READS = 1;
// Long enough for a surplus read to be sent and held.
const STAY_MS = 1500;

Deno.test(
    'one ring reads the dashboard Objectives box once',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(
                registryUrl(origin.baseUrl, 'dashboard'),
            );
            await page.ready('dashboard');
            await page.waitFor(`${ROW} .spark-dot`);
            await withHeldRequests(
                page,
                '*/objectives/*',
                (request) => request.method === 'GET'
                    && new URL(request.url).pathname
                        .endsWith('/objectives/'),
                async (hold) => {
                    await writeBehindPages(origin);
                    await hold.heldAtLeast(BELL_READS);
                    // A surplus read would be held in this
                    // window too, and counted.
                    await sleep(STAY_MS);
                    hold.stopHolding();
                    assertStrictEquals(
                        hold.heldCount(), BELL_READS,
                    );
                    await hold.releaseHeld();
                },
            );
        });
    },
);
