import {
    assert, assertEquals, assertStrictEquals,
} from '@std/assert';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import {
    rewriteBehind, stays, stored, useBrowser, valuesSeen,
    watchValues, withAdminPage, withHeldRequests, writeBehindPages,
    type Origin, type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { pollUntil, sleep } from '../../web-app/app/cdp-client.ts';

const browser = useBrowser();
// A seeded approved, baseline-scored Stark project: its
// actual sliders are live on first paint.
const CUSTOMER_SEGMENTATION = 'wqGTTFdYUGnmBxWCppmkOQ';
const PANEL_NAME = `document.querySelector(`
    + `'#project-panel h2')?.textContent.trim()`;
const CARD_IDS = `[...document.querySelectorAll(`
    + `'#projects-list [data-project-card]')]`
    + `.map(c => c.dataset.projectCard)`;
const OPEN_CARDS = `[...document.querySelectorAll(`
    + `'[data-project-card][aria-current]')]`
    + `.map(c => c.dataset.projectCard)`;
const TITLE_INPUT = `document.getElementById(`
    + `'project-edit-title')`;
const SAVE_SCORES = `document.querySelector(`
    + `'#project-panel [data-action="save-objectives"]')`;
// Time enough for a repaint that should not come.
const HELD_MS = 400;
// layout.css's .mobile-header: 3.5rem at a 16px root.
const PHONE_HEADER_PX = 56;

function card(id: string): string {
    return `[data-project-card="${id}"]`;
}

function nameOnCard(id: string): string {
    return `document.querySelector('${card(id)} h3')`
        + `?.textContent.trim()`;
}

function addressId(page: Page): Promise<string | null> {
    return page.evaluate<string | null>(
        `new URLSearchParams(location.search).get('id')`,
    );
}

async function openProjects(
    page: Page, origin: Origin, query = '',
): Promise<void> {
    await page.navigate(
        registryUrl(origin.baseUrl, 'projects', query),
    );
    await page.ready('projects');
    await page.until(
        `${PANEL_NAME} !== undefined`, 'a project in the panel',
    );
}

async function untilPanelHolds(
    page: Page, id: string,
): Promise<void> {
    await page.until(
        `${PANEL_NAME} !== undefined`
        + ` && ${PANEL_NAME} === ${nameOnCard(id)}`,
        'the panel holds ' + id,
    );
}

// A long list puts most cards below the fold: scroll the
// card into view, then click its middle.
async function pick(page: Page, id: string): Promise<void> {
    await page.evaluate(
        `document.querySelector('${card(id)}')`
        + `.scrollIntoView({ block: 'center' })`,
    );
    await page.click(card(id));
}

// The panel's own buttons, wherever its scroll left them.
function press(page: Page, selector: string): Promise<unknown> {
    return page.evaluate(
        `document.querySelector(${JSON.stringify(selector)})`
        + `.click()`,
    );
}

function type(
    page: Page, selector: string, value: string,
): Promise<unknown> {
    return page.evaluate(
        `(() => { const i = document.querySelector(`
        + `${JSON.stringify(selector)});`
        + ` i.value = ${JSON.stringify(value)};`
        + ` i.dispatchEvent(new Event('input',`
        + ` { bubbles: true })); })()`,
    );
}

async function untilToast(page: Page, text: string): Promise<void> {
    await page.until(
        `[...document.querySelectorAll('.toast')]`
        + `.some(t => t.textContent.includes(`
        + `${JSON.stringify(text)}))`,
        'the toast ' + text,
    );
}

Deno.test(
    'the projects page opens the first card beside the list',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(page, origin);
            const [first] = await page.evaluate<string[]>(CARD_IDS);
            assert(first !== undefined);
            await untilPanelHolds(page, first);
            assertStrictEquals(
                await page.evaluate<string>(`${OPEN_CARDS}.join()`),
                first,
            );
            assertStrictEquals(await addressId(page), null);
        });
    },
);

Deno.test(
    'picking a project fills the panel and names it in the'
    + ' address',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(page, origin);
            const [, second] = await page.evaluate<string[]>(
                CARD_IDS,
            );
            assert(second !== undefined);
            await pick(page, second);
            await untilPanelHolds(page, second);
            assertStrictEquals(await addressId(page), second);
            assertStrictEquals(
                await page.evaluate<string>(`${OPEN_CARDS}.join()`),
                second,
            );
            assert(await page.evaluate<boolean>(
                `location.pathname`
                + `.endsWith('/projects/index.html')`,
            ));
            await openProjects(page, origin, 'id=' + second);
            await untilPanelHolds(page, second);
        });
    },
);

Deno.test('an id that is not listed opens the first card', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjects(page, origin, 'id=nothing-here');
        const [first] = await page.evaluate<string[]>(CARD_IDS);
        assert(first !== undefined);
        await untilPanelHolds(page, first);
    });
});

Deno.test(
    'a filter that hides the open project leaves it open',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(
                page, origin, 'id=' + CUSTOMER_SEGMENTATION,
            );
            await untilPanelHolds(page, CUSTOMER_SEGMENTATION);
            const name = await page.evaluate<string>(PANEL_NAME);
            // The open project is approved, so this hides it.
            const filter = '#status-badges'
                + ' [data-state="under_review"]';
            await press(page, filter);
            const listed = await page.evaluate<string[]>(CARD_IDS);
            assert(listed.length > 0);
            assert(!listed.includes(CUSTOMER_SEGMENTATION));
            assertStrictEquals(
                await page.evaluate<string>(PANEL_NAME), name,
            );
            assertStrictEquals(
                await addressId(page), CUSTOMER_SEGMENTATION,
            );
            await press(page, filter);
            assertStrictEquals(
                await page.evaluate<string>(`${OPEN_CARDS}.join()`),
                CUSTOMER_SEGMENTATION,
            );
        });
    },
);

Deno.test('an open edit form keeps its project', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjects(page, origin);
        const [first, second] = await page.evaluate<string[]>(
            CARD_IDS,
        );
        assert(first !== undefined && second !== undefined);
        await press(page, '#project-edit-btn');
        await page.waitFor('#project-edit-title');
        await type(page, '#project-edit-title', 'Half typed');
        await pick(page, second);
        await untilToast(page, 'Save or cancel your changes first');
        assertStrictEquals(
            await page.evaluate<string>(`${TITLE_INPUT}.value`),
            'Half typed',
        );
        assertStrictEquals(
            await page.evaluate<string>(`${OPEN_CARDS}.join()`),
            first,
        );
    });
});

Deno.test(
    'a change elsewhere leaves the edit form open',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(page, origin);
            await press(page, '#project-edit-btn');
            await page.waitFor('#project-edit-title');
            await type(page, '#project-edit-title', 'Half typed');
            await page.evaluate(
                `document.querySelector('[data-project-card]')`
                + `.dataset.painted = 'before'`,
            );
            await writeBehindPages(origin);
            await page.until(
                `document.querySelector(`
                + `'[data-project-card][data-painted]') === null`,
                'the list repainted',
            );
            assertStrictEquals(
                await page.evaluate<string>(`${TITLE_INPUT}.value`),
                'Half typed',
            );
            await press(page, '#project-cancel-btn');
            await page.waitFor('#project-edit-btn');
        });
    },
);

Deno.test(
    'Cancel shows what another tab saved meanwhile',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const named = 'id=' + CUSTOMER_SEGMENTATION;
            await openProjects(page, origin, named);
            const objectives = '#project-objectives-section';
            await page.waitFor(`${objectives} > *`);
            await press(page, '#project-edit-btn');
            await page.waitFor('#project-edit-title');
            await type(page, '#project-edit-title', 'Half typed');
            await page.evaluate(
                `document.querySelector('${objectives} > *')`
                + `.dataset.painted = 'before'`,
            );
            // Same browser context — same cookie jar and same
            // bell — as the first tab; disposed with it.
            const other = await browser.get().newPageIn(
                page.contextId,
            );
            await openProjects(other, origin, named);
            await press(other, '#project-edit-btn');
            await other.waitFor('#project-edit-title');
            await type(
                other, '#project-edit-title', 'Renamed Elsewhere',
            );
            await press(other, '#project-save-btn');
            await untilToast(other, 'Project saved');
            await page.until(
                `${nameOnCard(CUSTOMER_SEGMENTATION)}`
                + ` === 'Renamed Elsewhere'`,
                'the card renamed',
            );
            // The first tab reads the project when its form
            // closes: the objectives stay as painted.
            const painted = `document.querySelector(`
                + `'${objectives} [data-painted]') !== null`;
            await stays(page, painted, HELD_MS);
            assert(await page.evaluate<boolean>(painted));
            assertStrictEquals(
                await page.evaluate<string>(`${TITLE_INPUT}.value`),
                'Half typed',
            );
            await press(page, '#project-cancel-btn');
            await page.until(
                `${PANEL_NAME} === 'Renamed Elsewhere'`,
                'the panel reads the saved name',
            );
        });
    },
);

Deno.test('saving in the panel renames the card', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjects(page, origin);
        const [first] = await page.evaluate<string[]>(CARD_IDS);
        assert(first !== undefined);
        await press(page, '#project-edit-btn');
        await page.waitFor('#project-edit-title');
        await type(page, '#project-edit-title', 'Renamed Here');
        await press(page, '#project-save-btn');
        await untilToast(page, 'Project saved');
        await page.until(
            `${PANEL_NAME} === 'Renamed Here'`
            + ` && ${nameOnCard(first)} === 'Renamed Here'`,
            'the panel and card renamed',
        );
    });
});

Deno.test(
    'scores saved in the panel repaint it in place',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(
                page, origin, 'id=' + CUSTOMER_SEGMENTATION,
            );
            const slider = '#project-panel .actual-slider'
                + ':not([disabled])';
            await page.waitFor(slider);
            assert(await page.evaluate<boolean>(
                `${SAVE_SCORES}.disabled`,
            ));
            await type(page, slider, '-44');
            await page.until(
                `!${SAVE_SCORES}.disabled`, 'Save enabled',
            );
            await press(
                page, '#project-panel '
                + '[data-action="save-objectives"]',
            );
            await page.until(
                `${SAVE_SCORES}?.disabled === true`
                + ` && document.querySelector(`
                + `${JSON.stringify(slider)}).value === '-44'`,
                'the saved score painted',
            );
            await untilPanelHolds(page, CUSTOMER_SEGMENTATION);
        });
    },
);

// A seeded project the next test leaves closed, so only
// the list's score column reads its baseline scores.
const COMPLIANCE_AUDIT = 'OjDbHdsCibzUBZCSRSqucw';
// One ring wakes the project, score, and objective channels
// at once, and the page hears all three with one handler:
// one read of the score column.
const SCORE_COLUMN_READS = 1;
// Long enough for a surplus read to be sent and held.
const STAY_MS = 1500;

Deno.test('one ring reads the score column once', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjects(
            page, origin, 'id=' + CUSTOMER_SEGMENTATION,
        );
        await untilPanelHolds(page, CUSTOMER_SEGMENTATION);
        await withHeldRequests(
            page,
            `*/projects/${COMPLIANCE_AUDIT}/*`,
            (request) => request.method === 'GET'
                && new URL(request.url).pathname.endsWith(
                    '/objective-baseline-scores/',
                ),
            async (hold) => {
                await writeBehindPages(origin);
                await hold.heldAtLeast(SCORE_COLUMN_READS);
                // A surplus read would be held in this window
                // too, and counted.
                await sleep(STAY_MS);
                hold.stopHolding();
                assertStrictEquals(
                    hold.heldCount(), SCORE_COLUMN_READS,
                );
                await hold.releaseHeld();
            },
        );
    });
});

// Under the heading and the tabs, only the body scrolls.
const PANEL_BODY = JSON.stringify(
    '#project-panel .list-detail-body',
);

Deno.test(
    'the project heading stays while its body scrolls',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(1280, 600, false);
            await openProjects(page, origin);
            const headTop = `document.querySelector(`
                + `'.list-detail-head')`
                + `.getBoundingClientRect().top`;
            await page.evaluate(
                `document.querySelector(${PANEL_BODY})`
                + `.scrollTop = 40`,
            );
            const held = await page.evaluate<number>(headTop);
            await page.evaluate(
                `document.querySelector(${PANEL_BODY})`
                + `.scrollTop = 400`,
            );
            assert(await page.evaluate<boolean>(
                `document.querySelector(${PANEL_BODY})`
                + `.scrollTop > 40`,
            ));
            assertStrictEquals(
                await page.evaluate<number>(headTop), held,
            );
        });
    },
);

for (const width of [1280, 1024, 900, 320]) {
    Deno.test(
        `the projects page fits a ${width}px viewport`,
        async () => {
            await withAdminPage(
                browser.get(),
                async (page, origin) => {
                    // Desktop emulation at every width, as the
                    // workbox width test explains.
                    await page.setViewport(width, 800, false);
                    await openProjects(page, origin);
                    const overflow = `Math.max(`
                        + `document.documentElement.scrollWidth`
                        + ` - innerWidth, ...['project-panel',`
                        + ` 'projects-list'].map(id => { const e`
                        + ` = document.getElementById(id);`
                        + ` return e.scrollWidth - e.clientWidth;`
                        + ` }))`;
                    assert(
                        await page.evaluate<number>(overflow)
                            <= 0,
                        'reading overflows',
                    );
                    await press(page, '#project-edit-btn');
                    await page.waitFor('#project-edit-title');
                    assert(
                        await page.evaluate<number>(overflow)
                            <= 0,
                        'editing overflows',
                    );
                },
            );
        },
    );
}

Deno.test(
    'the list sits beside the project from 1024 wide, above'
    + ' it below',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(1024, 800, false);
            await openProjects(page, origin);
            const beside = await page.rect('#projects-list');
            assert(
                beside.x + beside.width
                    <= (await page.rect('#project-panel')).x,
                'the project is not beside the list',
            );
            await page.setViewport(1023, 800, false);
            const above = await page.rect('#projects-list');
            assert(
                above.y + above.height
                    <= (await page.rect('#project-panel')).y,
                'the project is not under the list',
            );
        });
    },
);

Deno.test(
    'on a phone, picking a card scrolls to its project',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(320, 800, false);
            await openProjects(page, origin);
            const [, second] = await page.evaluate<string[]>(
                CARD_IDS,
            );
            assert(second !== undefined);
            const panelTop = `document.getElementById(`
                + `'project-panel').getBoundingClientRect().top`;
            await page.evaluate(
                `document.querySelector('${card(second)}')`
                + `.scrollIntoView({ block: 'center' })`,
            );
            assert(await page.evaluate<boolean>(
                `${panelTop} > innerHeight`,
            ));
            await page.click(card(second));
            await untilPanelHolds(page, second);
            // In view, and clear of the phone's fixed header.
            assert(
                await page.evaluate<boolean>(
                    `${panelTop} >= ${PHONE_HEADER_PX}`
                    + ` && ${panelTop} < innerHeight`,
                ),
                'the project is out of view',
            );
        });
    },
);

Deno.test(
    'a narrow panel stacks each objective row',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(1024, 800, false);
            await openProjects(
                page, origin, 'id=' + CUSTOMER_SEGMENTATION,
            );
            const row = '#project-panel .project-objective-row';
            await page.waitFor(row);
            const name = await page.rect(
                `${row} .project-objective-header`,
            );
            const gauge = await page.rect(
                `${row} .project-objective-gauge`,
            );
            const slider = await page.rect(
                `${row} .project-objective-slider`,
            );
            assert(
                name.y + name.height <= gauge.y,
                'the gauge is not under the name',
            );
            assert(
                gauge.y + gauge.height <= slider.y,
                'the slider is not under the gauge',
            );
        });
    },
);

// How the open project lays out its first two metrics, its
// two dates, and its first objective's name, gauge, and
// slider: each 'stacked', 'beside', or 'other'.
const PANEL_PARTS = `(() => {
    const panel = document.getElementById('project-panel');
    const layout = (parts) => {
        const boxes = parts.map(p => p.getBoundingClientRect());
        const each = (holds) => boxes.slice(1)
            .every((b, i) => holds(boxes[i], b));
        return each((a, b) => a.bottom <= b.top) ? 'stacked'
            : each((a, b) => a.right <= b.left) ? 'beside'
            : 'other';
    };
    const children = (selector) => [
        ...panel.querySelector(selector).children,
    ].slice(0, 2);
    const metrics = layout(children('.score-grid'));
    const dates = layout(children(
        '.project-summary-slot .grid-cols-2',
    ));
    // The objectives live on their own tab.
    panel.querySelector('[data-tab="project-objectives"]').click();
    const row = panel.querySelector('.project-objective-row');
    return {
        metrics,
        dates,
        objective: layout([
            '.project-objective-header',
            '.project-objective-gauge',
            '.project-objective-slider',
        ].map(s => row.querySelector(s))),
    };
})()`;
const PANEL_WIDTH = `document.getElementById('project-panel')`
    + `.clientWidth`;
// The stacking rule's threshold: 34rem at a 16px root.
const NARROW_PANEL_PX = 544;

type PanelParts = {
    metrics: string; dates: string; objective: string;
};

async function openPanelAt(
    page: Page, origin: Origin, width: number, collapsed: boolean,
): Promise<void> {
    await page.setViewport(width, 800, false);
    if (collapsed) {
        await openProjects(page, origin);
        await page.click('#sidebar-toggle');
        await page.until(
            `document.documentElement.classList`
            + `.contains('sidebar-collapsed')`,
            'the sidebar collapsed',
        );
    }
    // A fresh load, so the sidebar's slide has no part in
    // the widths.
    await openProjects(page, origin, 'id=' + CUSTOMER_SEGMENTATION);
    await page.waitFor('#project-panel .project-objective-row');
    assertStrictEquals(
        await page.evaluate<boolean>(
            `document.documentElement.classList`
            + `.contains('sidebar-collapsed')`,
        ),
        collapsed,
        'the sidebar state',
    );
}

function assertPanelParts(
    parts: PanelParts, layout: string,
): void {
    assertStrictEquals(parts.metrics, layout, 'the metrics');
    assertStrictEquals(parts.dates, layout, 'the dates');
    assertStrictEquals(parts.objective, layout, 'the objective');
}

for (const [width, collapsed] of [[1264, false], [1072, true]] as const) {
    const sidebar = collapsed ? 'collapsed' : 'expanded';
    Deno.test(
        `beside the list and the ${sidebar} sidebar at ${width}`
        + ' wide, a narrow panel stacks its parts',
        async () => {
            await withAdminPage(
                browser.get(),
                async (page, origin) => {
                    await openPanelAt(page, origin, width, collapsed);
                    assert(
                        await page.evaluate<number>(PANEL_WIDTH)
                            < NARROW_PANEL_PX,
                        'the panel is not narrow',
                    );
                    assertPanelParts(
                        await page.evaluate<PanelParts>(PANEL_PARTS),
                        'stacked',
                    );
                },
            );
        },
    );
}

Deno.test('on a 560px phone the panel stacks its parts', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openPanelAt(page, origin, 560, false);
        assert(
            await page.evaluate<number>(PANEL_WIDTH)
                < NARROW_PANEL_PX,
            'the panel is not narrow',
        );
        assertPanelParts(
            await page.evaluate<PanelParts>(PANEL_PARTS),
            'stacked',
        );
    });
});

Deno.test(
    'at 1280 wide the panel sets its parts side by side',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openPanelAt(page, origin, 1280, false);
            assert(
                await page.evaluate<number>(PANEL_WIDTH)
                    >= NARROW_PANEL_PX,
                'the panel is narrow',
            );
            assertPanelParts(
                await page.evaluate<PanelParts>(PANEL_PARTS),
                'beside',
            );
        });
    },
);

function cardFocused(id: string): string {
    return `document.activeElement?.closest(`
        + `'[data-project-card]')`
        + `?.dataset.projectCard === ${JSON.stringify(id)}`;
}

// As Tab would leave it: focus on the card's title link.
function focusCard(page: Page, id: string): Promise<unknown> {
    return page.evaluate(
        `document.querySelector('${card(id)} a[href]').focus()`,
    );
}

Deno.test('the arrow keys walk the cards and open them', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjects(page, origin);
        const [first, second] = await page.evaluate<string[]>(
            CARD_IDS,
        );
        assert(first !== undefined && second !== undefined);
        await pick(page, first);
        await page.key('ArrowDown');
        await untilPanelHolds(page, second);
        assert(await page.evaluate<boolean>(cardFocused(second)));
        assertStrictEquals(await addressId(page), second);
        await page.key('ArrowUp');
        await untilPanelHolds(page, first);
        // The top card is where up stops.
        await page.key('ArrowUp');
        assert(await page.evaluate<boolean>(cardFocused(first)));
    });
});

Deno.test('the arrow keys keep an unsaved slider', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjects(
            page, origin, 'id=' + CUSTOMER_SEGMENTATION,
        );
        const slider = '#project-panel .actual-slider'
            + ':not([disabled])';
        await page.waitFor(slider);
        await type(page, slider, '-44');
        await page.evaluate(
            `document.querySelector(`
            + `'${card(CUSTOMER_SEGMENTATION)} a[href]')`
            + `.focus()`,
        );
        const ids = await page.evaluate<string[]>(CARD_IDS);
        assert(ids.length > 1);
        const key = ids.indexOf(CUSTOMER_SEGMENTATION) === 0
            ? 'ArrowDown'
            : 'ArrowUp';
        await page.key(key);
        assert(await page.evaluate<boolean>(
            `!(${cardFocused(CUSTOMER_SEGMENTATION)})`,
        ));
        assertStrictEquals(
            await page.evaluate<string>(`${OPEN_CARDS}.join()`),
            CUSTOMER_SEGMENTATION,
        );
        assertStrictEquals(
            await page.evaluate<string>(
                `document.querySelector(`
                + `${JSON.stringify(slider)}).value`,
            ),
            '-44',
        );
    });
});

Deno.test('the arrow keys keep an open form', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjects(page, origin);
        const [first, second] = await page.evaluate<string[]>(
            CARD_IDS,
        );
        assert(first !== undefined && second !== undefined);
        await press(page, '#project-edit-btn');
        await page.waitFor('#project-edit-title');
        await type(page, '#project-edit-title', 'Half typed');
        await focusCard(page, first);
        await page.key('ArrowDown');
        assert(await page.evaluate<boolean>(cardFocused(second)));
        assertStrictEquals(
            await page.evaluate<string>(`${OPEN_CARDS}.join()`),
            first,
        );
        assertStrictEquals(
            await page.evaluate<string>(`${TITLE_INPUT}.value`),
            'Half typed',
        );
        // Only focus moved: no notice asks to save first.
        assertStrictEquals(
            await page.evaluate<number>(
                `document.querySelectorAll('.toast').length`,
            ),
            0,
        );
    });
});

Deno.test(
    'on a phone the arrow keys move focus and Enter opens',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(320, 800, false);
            await openProjects(page, origin);
            const [first, second] = await page.evaluate<string[]>(
                CARD_IDS,
            );
            assert(first !== undefined && second !== undefined);
            await focusCard(page, first);
            await page.key('ArrowDown');
            assert(await page.evaluate<boolean>(cardFocused(second)));
            assertStrictEquals(
                await page.evaluate<string>(`${OPEN_CARDS}.join()`),
                first,
            );
            assertStrictEquals(await addressId(page), null);
            await page.key('Enter');
            await untilPanelHolds(page, second);
            assertStrictEquals(await addressId(page), second);
        });
    },
);

// Between md and lg the panel sits under the list, beside
// the sidebar.
const UNDER = { width: 900, height: 600 };
// layout.css's .top-header: 4rem at a 16px root.
const TOP_HEADER_PX = 64;

Deno.test(
    'under the list, picking a card scrolls to its project',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(UNDER.width, UNDER.height, false);
            await openProjects(page, origin);
            const [, second] = await page.evaluate<string[]>(
                CARD_IDS,
            );
            assert(second !== undefined);
            const panelTop = `document.getElementById(`
                + `'project-panel').getBoundingClientRect().top`;
            await page.evaluate(
                `document.querySelector('${card(second)}')`
                + `.scrollIntoView({ block: 'center' })`,
            );
            assert(await page.evaluate<boolean>(
                `${panelTop} > innerHeight`,
            ));
            await page.click(card(second));
            await untilPanelHolds(page, second);
            // In view, and clear of the sticky top header.
            assert(
                await page.until<boolean>(
                    `${panelTop} >= ${TOP_HEADER_PX}`
                    + ` && ${panelTop} < innerHeight`,
                    'the project in view under the header',
                ),
            );
        });
    },
);

Deno.test(
    'under the list the arrow keys move focus and Enter opens',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(UNDER.width, UNDER.height, false);
            await openProjects(page, origin);
            const [first, second] = await page.evaluate<string[]>(
                CARD_IDS,
            );
            assert(first !== undefined && second !== undefined);
            await focusCard(page, first);
            await page.key('ArrowDown');
            assert(await page.evaluate<boolean>(cardFocused(second)));
            assertStrictEquals(
                await page.evaluate<string>(`${OPEN_CARDS}.join()`),
                first,
            );
            assertStrictEquals(await addressId(page), null);
            await page.key('Enter');
            await untilPanelHolds(page, second);
            assertStrictEquals(await addressId(page), second);
        });
    },
);

Deno.test('a repaint keeps focus on its card', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjects(page, origin);
        const [, second] = await page.evaluate<string[]>(CARD_IDS);
        assert(second !== undefined);
        await focusCard(page, second);
        await page.evaluate(
            `document.querySelector('[data-project-card]')`
            + `.dataset.painted = 'before'`,
        );
        await writeBehindPages(origin);
        await page.until(
            `document.querySelector(`
            + `'[data-project-card][data-painted]') === null`,
            'the list repainted',
        );
        assert(await page.evaluate<boolean>(cardFocused(second)));
    });
});

Deno.test(
    'the reorder handle keeps its arrow keys',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(page, origin);
            const [first] = await page.evaluate<string[]>(CARD_IDS);
            assert(first !== undefined);
            await page.evaluate(
                `document.querySelector(`
                + `'${card(first)} .drag-handle').focus()`,
            );
            await page.key('ArrowDown');
            await page.until(
                `(${CARD_IDS})[1] === ${JSON.stringify(first)}`,
                'the card moved down one slot',
            );
            assertStrictEquals(
                await page.evaluate<string>(`${OPEN_CARDS}.join()`),
                first,
            );
            assertStrictEquals(await addressId(page), null);
            await untilPanelHolds(page, first);
        });
    },
);

Deno.test('the list shows each project title whole', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(1024, 800, false);
        await openProjects(page, origin);
        assertStrictEquals(
            await page.evaluate<number>(
                `[...document.querySelectorAll(`
                + `'#projects-list [data-project-card] h3')]`
                + `.filter(h => h.scrollWidth > h.clientWidth)`
                + `.length`,
            ),
            0,
        );
    });
});

Deno.test(
    'the flow designer goes back to the project it left',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(page, origin);
            // Seeded with the Lead-to-Close flow.
            const id = await page.evaluate<string>(
                `[...document.querySelectorAll(`
                + `'[data-project-card]')].find(c => c`
                + `.querySelector('h3').textContent.trim()`
                + ` === 'Sales Pipeline Modernization')`
                + `.dataset.projectCard`,
            );
            await pick(page, id);
            await untilPanelHolds(page, id);
            await page.waitFor('#project-panel [data-flow-id]');
            await press(page, '#project-panel [data-flow-id]');
            await page.until(
                `location.pathname.endsWith('/flows/detail.html')`,
                'the flow designer',
            );
            await page.ready('flow-detail');
            await page.waitFor('#flow-back-btn');
            await press(page, '#flow-back-btn');
            await page.until(
                `location.pathname`
                + `.endsWith('/projects/index.html')`,
                'the projects page',
            );
            await page.ready('projects');
            await untilPanelHolds(page, id);
            assertStrictEquals(await addressId(page), id);
        });
    },
);

const FOCUS_ON_PANEL = `document.activeElement`
    + ` === document.getElementById('project-panel')`;

// Focus a control in the panel as Tab would, then press it.
function pressFocused(page: Page, id: string): Promise<unknown> {
    return page.evaluate(
        `(() => { const b = document.getElementById(`
        + `${JSON.stringify(id)}); b.focus(); b.click(); })()`,
    );
}

Deno.test(
    'Edit and Cancel leave focus on the panel, and a bell on its'
    + ' control',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(page, origin);
            // Edit gives way to the form, and Cancel to Edit.
            await pressFocused(page, 'project-edit-btn');
            await page.waitFor('#project-edit-title');
            assert(
                await page.evaluate<boolean>(FOCUS_ON_PANEL),
                'after Edit',
            );
            await pressFocused(page, 'project-cancel-btn');
            await page.waitFor('#project-edit-btn');
            assert(
                await page.evaluate<boolean>(FOCUS_ON_PANEL),
                'after Cancel',
            );
            // Another tab's write reads the open item again.
            await page.evaluate(
                `(() => { const b = document.getElementById(`
                + `'project-edit-btn'); b.focus();`
                + ` b.dataset.painted = 'before'; })()`,
            );
            await writeBehindPages(origin);
            await page.until(
                `(() => { const b = document.getElementById(`
                + `'project-edit-btn'); return b !== null`
                + ` && b.dataset.painted === undefined; })()`,
                'the panel repainted',
            );
            assertStrictEquals(
                await page.evaluate<string>(
                    'document.activeElement.id',
                ),
                'project-edit-btn',
                'after the bell',
            );
        });
    },
);

const EMPTY_STATE_TIMEOUT_MS = 10_000;

function widthOf(element: string): string {
    return `${element}.getBoundingClientRect().width`;
}

// With no item there is nothing for a panel to hold.
Deno.test(
    'with no projects the empty state takes the row and no'
    + ' panel shows',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await withHeldRequests(
                page,
                '*/projects/',
                (request) => request.method === 'GET',
                async (hold) => {
                    await page.navigate(
                        registryUrl(origin.baseUrl, 'projects'),
                    );
                    // The header's count and the page each
                    // read the projects: answer every read as
                    // an organization with none is answered.
                    await pollUntil(
                        'the empty state',
                        EMPTY_STATE_TIMEOUT_MS,
                        async () => {
                            while (hold.heldCount() > 0) {
                                await page.session.send(
                                    'Fetch.fulfillRequest', {
                                        requestId: await hold.next(),
                                        responseCode: 204,
                                    },
                                );
                            }
                            return page.evaluate<boolean>(
                                `document.querySelector(`
                                + `'#projects-list .state-container')`
                                + ` !== null`,
                            );
                        },
                    );
                },
            );
            const list = `document.getElementById('projects-list')`;
            assertStrictEquals(
                await page.evaluate<string>(
                    `getComputedStyle(document.getElementById(`
                    + `'project-panel')).display`,
                ),
                'none',
            );
            assertStrictEquals(
                await page.evaluate<number>(widthOf(list)),
                await page.evaluate<number>(
                    widthOf(`${list}.parentElement`),
                ),
            );
        });
    },
);

Deno.test('the open project loads under its panel\'s name',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'projects'));
        await page.ready('projects');
        assertStrictEquals(
            await page.evaluate<number>(
                `performance.getEntriesByName(`
                + `'fetch:project-panel-content', 'measure').length`,
            ),
            1,
        );
    });
});

const SEGMENTATION_PATH = `organizations/${STARK_ORGANIZATION}`
    + `/projects/${CUSTOMER_SEGMENTATION}`;
const LIVE_SLIDER = '#project-panel .actual-slider'
    + ':not([disabled])';
const SLIDER_VALUE =
    `document.querySelector('${LIVE_SLIDER}')?.value`;

// Moves a slider as a key press does.
function slide(page: Page, value: string): Promise<unknown> {
    return page.evaluate(
        `(() => { const s = document.querySelector(`
        + `'${LIVE_SLIDER}'); s.value = ${JSON.stringify(value)};`
        + ` for (const type of ['input', 'change']) {`
        + ` s.dispatchEvent(new Event(type, { bubbles: true }));`
        + ` } })()`,
    );
}

// Another person's rename, once the list has shown it.
async function renameBehind(
    page: Page, origin: Origin, title: string,
): Promise<void> {
    await rewriteBehind(origin, SEGMENTATION_PATH, { title });
    await page.until(
        `${nameOnCard(CUSTOMER_SEGMENTATION)}`
        + ` === ${JSON.stringify(title)}`,
        'the card renamed',
    );
}

Deno.test(
    'a moved slider outlives another person\'s write',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(
                page, origin, 'id=' + CUSTOMER_SEGMENTATION,
            );
            await page.waitFor(LIVE_SLIDER);
            const painted = await page.evaluate<string>(
                SLIDER_VALUE,
            );
            await slide(page, '-44');
            await renameBehind(page, origin, 'Renamed Behind');
            await stays(page, SLIDER_VALUE, HELD_MS);
            assertStrictEquals(
                await page.evaluate<string>(SLIDER_VALUE), '-44',
            );
            // Put back, it lets the paint through.
            await slide(page, painted);
            await page.until(
                `${PANEL_NAME} === 'Renamed Behind'`,
                'the panel renamed',
            );
        });
    },
);

Deno.test(
    'saving scores shows what another person wrote meanwhile',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(
                page, origin, 'id=' + CUSTOMER_SEGMENTATION,
            );
            await page.waitFor(LIVE_SLIDER);
            await slide(page, '-44');
            await renameBehind(page, origin, 'Renamed Behind');
            await stays(page, SLIDER_VALUE, HELD_MS);
            await watchValues(page, '#project-panel', SLIDER_VALUE);
            await press(
                page, '#project-panel '
                + '[data-action="save-objectives"]',
            );
            await page.until(
                `${PANEL_NAME} === 'Renamed Behind'`
                + ` && ${SLIDER_VALUE} === '-44'`
                + ` && ${SAVE_SCORES}.disabled`,
                'the panel renamed and the score saved',
            );
            await stays(page, SLIDER_VALUE, HELD_MS);
            // The paint read before the save never showed.
            assertEquals(await valuesSeen(page), ['-44']);
        });
    },
);

// The confirm names the newest head, whoever wrote it while
// the dialog was open.
Deno.test(
    'archiving after another person\'s write lands',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openProjects(
                page, origin, 'id=' + CUSTOMER_SEGMENTATION,
            );
            await page.waitFor(LIVE_SLIDER);
            await slide(page, '-44');
            await press(
                page, '#project-panel [data-action="archive"]',
            );
            await page.waitFor('#archive-dialog[open]');
            await renameBehind(page, origin, 'Renamed Behind');
            await sleep(HELD_MS);
            await press(page, '[data-action="confirm-archive"]');
            await page.until(
                `document.querySelector('#archive-dialog[open]')`
                + ` === null`,
                'the dialog closed',
            );
            const now = await stored(origin, SEGMENTATION_PATH);
            assertStrictEquals(now.state, 'archived');
            assertStrictEquals(now.title, 'Renamed Behind');
        });
    },
);

Deno.test('a refused archive is told once', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openProjects(
            page, origin, 'id=' + CUSTOMER_SEGMENTATION,
        );
        await press(page, '#project-panel [data-action="archive"]');
        await page.waitFor('#archive-dialog[open]');
        await origin.withBellMuted(() => rewriteBehind(
            origin, SEGMENTATION_PATH, { title: 'Renamed Behind' },
        ));
        await press(page, '[data-action="confirm-archive"]');
        const toasts =
            `document.querySelectorAll('.toast-error').length`;
        await page.until(`${toasts} > 0`, 'the refusal');
        await stays(page, toasts, HELD_MS);
        assertStrictEquals(await page.evaluate<number>(toasts), 1);
        // The refusal read the project again: the next try
        // names the newest head.
        await page.until(
            `${PANEL_NAME} === 'Renamed Behind'`,
            'the panel renamed',
        );
        await press(page, '#project-panel [data-action="archive"]');
        await page.waitFor('#archive-dialog[open]');
        await press(page, '[data-action="confirm-archive"]');
        await pollUntil(
            'the project archived', EMPTY_STATE_TIMEOUT_MS,
            async () => (await stored(origin, SEGMENTATION_PATH))
                .state === 'archived' || null,
        );
    });
});
