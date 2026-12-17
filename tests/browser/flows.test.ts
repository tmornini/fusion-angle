import {
    assert, assertAlmostEquals, assertStrictEquals,
} from '@std/assert';
import {
    getRecord,
    getRecordEntities,
    putRecord,
} from '../../client/index.ts';
import { documentFieldsOf } from '../../shared/types.ts';
import { inPageContext } from '../in-page-facade.ts';
import {
    adminToken,
    stays,
    useBrowser,
    withAdminPage,
    withHeldRequests,
    writeBehindPages,
    type Origin,
    type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { pollUntil } from '../../web-app/app/cdp-client.ts';
import {
    CANVAS,
    LAYOUT_TEST,
    NODE,
    ONBOARDING,
    edgeCount,
    flowIdNamed,
    nodeCount,
    nodeIdNamed,
    nodeSelector,
    openFlow as openDesigner,
} from './canvas.ts';

const browser = useBrowser();
// Time enough for a repaint that should not come.
const HELD_MS = 400;
const LEAD_TO_CLOSE = 'Lead-to-Close';
// The record the seed binds Lead-to-Close to.
const BOUND_RECORD = 'Customer Profile';
const PANEL_NAME = `document.querySelector(`
    + `'#flow-panel h2')?.textContent.trim()`;

// The id on the card whose title reads `name`.
function cardIdOf(page: Page, name: string): Promise<string> {
    return page.until<string>(
        `[...document.querySelectorAll('[data-flow-card]')]
            .find(c => c.querySelector('h3')?.textContent.trim()
                === ${JSON.stringify(name)})
            ?.getAttribute('data-flow-card') ?? false`,
        'a card for ' + name,
    );
}

function addressId(page: Page): Promise<string | null> {
    return page.evaluate<string | null>(
        `new URLSearchParams(location.search).get('id')`,
    );
}

async function openFlows(
    page: Page, origin: Origin, query = '',
): Promise<void> {
    await page.navigate(
        registryUrl(origin.baseUrl, 'flows', query),
    );
    await page.ready('flows');
    await page.until(
        `${PANEL_NAME} !== undefined`, 'a flow in the panel',
    );
}

function untilPanelNames(page: Page, name: string): Promise<unknown> {
    return page.until(
        `${PANEL_NAME} === ${JSON.stringify(name)}`,
        'the panel holds ' + name,
    );
}

function untilDrawn(page: Page): Promise<unknown> {
    return page.waitFor('#flow-preview svg .flow-node');
}

Deno.test(
    'the flows page opens the first flow beside the list',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const first = await page.evaluate<string>(
                `document.querySelector('[data-flow-card] h3')
                    .textContent.trim()`,
            );
            await untilPanelNames(page, first);
            await untilDrawn(page);
            assert(await page.evaluate<boolean>(
                `document.querySelector('[data-flow-card]')
                    .getAttribute('aria-current') === 'true'`,
            ));
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll(
                        '[data-flow-card][aria-current]').length`,
                ),
                1,
            );
        });
    },
);

Deno.test(
    'the address names the flow the panel opens, drawn'
    + ' read-only with its readiness',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const id = await cardIdOf(page, LAYOUT_TEST);
            await openFlows(page, origin, 'id=' + id);
            await untilPanelNames(page, LAYOUT_TEST);
            await untilDrawn(page);
            assertStrictEquals(
                await page.evaluate<string>(
                    `document.querySelector('[data-flow-readiness]')
                        .getAttribute('data-flow-readiness')`,
                ),
                'not-ready',
            );
            // The drawing takes no focus and has no ports.
            assertStrictEquals(
                await page.evaluate<boolean>(
                    `document.querySelector('.flow-preview-canvas')
                        .inert`,
                ),
                true,
            );
            assertStrictEquals(
                await page.evaluate<number>(
                    `[...document.querySelectorAll(
                        '#flow-preview [data-connect-port]')]
                        .filter(p => p.getBoundingClientRect()
                            .width > 0).length`,
                ),
                0,
            );
            assert(
                (await page.evaluate<string>(
                    `document.querySelector('#flow-panel a.btn-primary')
                        .getAttribute('href')`,
                )).endsWith('flows/detail.html?flowId=' + id),
            );
        });
    },
);

Deno.test(
    'the drawing opens showing the whole flow, and the zoom'
    + ' bar steps it and fits it again',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const id = await cardIdOf(page, LAYOUT_TEST);
            await openFlows(page, origin, 'id=' + id);
            await untilPanelNames(page, LAYOUT_TEST);
            await untilDrawn(page);
            const view = `document.querySelector('#flow-preview')`;
            const whole = `${view}.scrollWidth <= ${view}.clientWidth`
                + ` && ${view}.scrollHeight <= ${view}.clientHeight`;
            const level = () => page.evaluate<string>(
                `document.querySelector('[data-flow-zoom-level]')
                    .textContent`,
            );
            const zoom = (step: string) => page.click(
                `[data-flow-zoom="${step}"]`,
            );
            assert(await page.evaluate<boolean>(whole));
            const fit = await level();
            assert(parseInt(fit) < 100, fit);
            assert(await page.evaluate<boolean>(
                `document.querySelector('[data-flow-zoom="out"]')
                    .disabled`,
            ));
            // Layout Test is larger than its box at full size.
            await zoom('actual');
            assertStrictEquals(await level(), '100%');
            assert(!await page.evaluate<boolean>(whole));
            await zoom('in');
            assertStrictEquals(await level(), '110%');
            await zoom('fit');
            assertStrictEquals(await level(), fit);
            assert(await page.evaluate<boolean>(whole));
        });
    },
);

// The colour each of the drawing's hazard glyphs of one
// tone paints with, and the colour the tone's token names.
function hazardColors(
    page: Page, tone: 'danger' | 'warning',
): Promise<{ token: string; glyphs: string[] }> {
    return page.evaluate(
        `(() => {
            const probe = document.createElement('span');
            probe.style.color = 'hsl(var(--${tone}))';
            document.body.append(probe);
            const token = getComputedStyle(probe).color;
            probe.remove();
            return {
                token,
                glyphs: [...document.querySelectorAll(
                    '#flow-preview .flow-node-${tone}')]
                    .map(g => getComputedStyle(g).color),
            };
        })()`,
    );
}

Deno.test(
    'the drawing wears the designer\'s hazard tones',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            // Layout Test has states with no members; two of
            // Lead-to-Close's have one member each.
            for (const [name, tone] of [
                [LAYOUT_TEST, 'danger'],
                [LEAD_TO_CLOSE, 'warning'],
            ] as const) {
                const id = await cardIdOf(page, name);
                await openFlows(page, origin, 'id=' + id);
                await untilPanelNames(page, name);
                await untilDrawn(page);
                const { token, glyphs } =
                    await hazardColors(page, tone);
                assert(glyphs.length > 0, `no ${tone} in ${name}`);
                for (const glyph of glyphs) {
                    assertStrictEquals(glyph, token);
                }
            }
        });
    },
);

const PANEL_TEXT =
    `document.querySelector('#flow-panel').textContent`;

Deno.test(
    'the panel names the record its flow is bound to',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const bound = await cardIdOf(page, LEAD_TO_CLOSE);
            const unbound = await cardIdOf(page, LAYOUT_TEST);
            await openFlows(page, origin, 'id=' + bound);
            await untilPanelNames(page, LEAD_TO_CLOSE);
            assert(await page.evaluate<boolean>(
                `${PANEL_TEXT}.includes('Record: ${BOUND_RECORD}')`,
            ));
            await page.click(
                `[data-flow-card="${unbound}"] .flex-fill`,
            );
            await untilPanelNames(page, LAYOUT_TEST);
            assert(await page.evaluate<boolean>(
                `${PANEL_TEXT}.includes('No record bound')`,
            ));
        });
    },
);

Deno.test(
    'a flow whose record names cannot be read says so, and'
    + ' Try Again reads them',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const id = await cardIdOf(page, LEAD_TO_CLOSE);
            await withHeldRequests(
                page,
                '*/record-types/*',
                (request) => request.method === 'GET',
                async (hold) => {
                    await page.navigate(registryUrl(
                        origin.baseUrl, 'flows', 'id=' + id,
                    ));
                    await hold.fail(await hold.next());
                    const retry = '#flow-panel [data-retry-btn]';
                    await page.waitFor(retry);
                    assertStrictEquals(
                        await page.evaluate<boolean>(
                            `${PANEL_TEXT}.includes('No record bound')`,
                        ),
                        false,
                    );
                    hold.stopHolding();
                    await page.click(retry);
                    await untilPanelNames(page, LEAD_TO_CLOSE);
                    assert(await page.evaluate<boolean>(
                        `${PANEL_TEXT}.includes(`
                        + `'Record: ${BOUND_RECORD}')`,
                    ));
                },
            );
        });
    },
);

Deno.test(
    'a card click opens its flow in the panel and names it'
    + ' in the address',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const target = await cardIdOf(page, ONBOARDING);
            const other = await cardIdOf(page, LAYOUT_TEST);
            await openFlows(page, origin, 'id=' + other);
            await untilPanelNames(page, LAYOUT_TEST);
            await page.click(
                `[data-flow-card="${target}"] .flex-fill`,
            );
            await untilPanelNames(page, ONBOARDING);
            assertStrictEquals(await addressId(page), target);
            assert(await page.evaluate<boolean>(
                `location.pathname.endsWith('/flows/index.html')`,
            ));
            assert(await page.evaluate<boolean>(
                `document.querySelector('[data-flow-card="${target}"]')
                    .getAttribute('aria-current') === 'true'`,
            ));
        });
    },
);

Deno.test(
    'an address naming no listed flow opens the first one',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin, 'id=no-such-flow');
            await untilPanelNames(page, await page.evaluate<string>(
                `document.querySelector('[data-flow-card] h3')
                    .textContent.trim()`,
            ));
        });
    },
);

Deno.test(
    'the panel\'s Statistics button opens the flow\'s statistics',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const id = await cardIdOf(page, ONBOARDING);
            await openFlows(page, origin, 'id=' + id);
            await untilPanelNames(page, ONBOARDING);
            await page.click('#flow-panel [data-flow-stats]');
            await page.ready('flow-stats');
            assertStrictEquals(
                await page.evaluate<string>(
                    `location.pathname.split('/').slice(-2).join('/')
                        + '?flowId=' + new URLSearchParams(
                            location.search).get('flowId')`,
                ),
                'flows/stats.html?flowId=' + id,
            );
        });
    },
);

const EMPTY_STATE_TIMEOUT_MS = 10_000;

Deno.test(
    'with no flows the empty state takes the row and no'
    + ' panel shows',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await withHeldRequests(
                page,
                '*/flows/',
                (request) => request.method === 'GET',
                async (hold) => {
                    await page.navigate(
                        registryUrl(origin.baseUrl, 'flows', ''),
                    );
                    // The header's count and the page each
                    // read the flows: answer every read as an
                    // organization with none is answered.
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
                                + `'#flow-list .state-container')`
                                + ` !== null`,
                            );
                        },
                    );
                },
            );
            assertStrictEquals(
                await page.evaluate<string>(
                    `getComputedStyle(document.querySelector(`
                    + `'#flow-panel')).display`,
                ),
                'none',
            );
            assertStrictEquals(
                (await page.rect('#flow-list')).width,
                (await page.rect('.list-detail')).width,
            );
        });
    },
);

// The first two cards as listed: each one's id and name.
const FIRST_CARDS = `[...document.querySelectorAll(`
    + `'[data-flow-card]')].slice(0, 2).map(c => [`
    + `c.getAttribute('data-flow-card'),`
    + ` c.querySelector('h3').textContent.trim()])`;
type Card = [id: string, name: string];

function cardFocused(id: string): string {
    return `document.activeElement?.closest('[data-flow-card]')`
        + `?.getAttribute('data-flow-card')`
        + ` === ${JSON.stringify(id)}`;
}

function isCurrent(page: Page, id: string): Promise<boolean> {
    return page.evaluate<boolean>(
        `document.querySelector('[data-flow-card="${id}"]')`
        + `.getAttribute('aria-current') === 'true'`,
    );
}

Deno.test('the arrow keys walk the cards and open them', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openFlows(page, origin);
        const [first, second] = await page.evaluate<[Card, Card]>(
            FIRST_CARDS,
        );
        await page.click(`[data-flow-card="${first[0]}"] .flex-fill`);
        await page.key('ArrowDown');
        await untilPanelNames(page, second[1]);
        assert(await page.evaluate<boolean>(cardFocused(second[0])));
        assertStrictEquals(await addressId(page), second[0]);
        assert(await isCurrent(page, second[0]));
        await page.key('ArrowUp');
        await untilPanelNames(page, first[1]);
        // The top card is where up stops.
        await page.key('ArrowUp');
        assert(await page.evaluate<boolean>(cardFocused(first[0])));
        assertStrictEquals(await addressId(page), first[0]);
    });
});

Deno.test(
    'a card\'s Statistics button opens statistics, not the card',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const [first, second] = await page.evaluate<[Card, Card]>(
                FIRST_CARDS,
            );
            await untilPanelNames(page, first[1]);
            await page.click(
                `[data-flow-card="${second[0]}"] [data-flow-stats]`,
            );
            await page.ready('flow-stats');
            assertStrictEquals(
                await page.evaluate<string | null>(
                    `new URLSearchParams(location.search)`
                    + `.get('flowId')`,
                ),
                second[0],
            );
        });
    },
);

const PHONE = { width: 375, height: 600 };
// Short enough that the four seeded flows' compact rows
// push the open flow below the fold.
const SHORT_PHONE = { width: PHONE.width, height: 480 };

// An element's edge, as the viewport sees it.
function edgeOf(selector: string, edge: 'top' | 'bottom'): string {
    return `document.querySelector(${JSON.stringify(selector)})`
        + `.getBoundingClientRect().${edge}`;
}

Deno.test(
    'the list stands beside the open flow from 1024px and'
    + ' above it below that',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(1024, 768, false);
            await openFlows(page, origin);
            const list = await page.rect('#flow-list');
            const beside = await page.rect('#flow-panel');
            assertStrictEquals(beside.y, list.y);
            assert(beside.x >= list.x + list.width);
            await page.setViewport(1023, 768, false);
            await page.until(
                `${edgeOf('#flow-panel', 'top')}`
                + ` >= ${edgeOf('#flow-list', 'bottom')}`,
                'the open flow under the list',
            );
            assertStrictEquals(
                (await page.rect('#flow-panel')).x,
                (await page.rect('#flow-list')).x,
            );
        });
    },
);

Deno.test(
    'on a phone a card click scrolls to the open flow',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(
                SHORT_PHONE.width, SHORT_PHONE.height, true,
            );
            await openFlows(page, origin);
            const top = edgeOf('#flow-panel', 'top');
            assert(
                await page.evaluate<boolean>(`${top} >= innerHeight`),
                'the open flow starts below the fold',
            );
            await page.click(
                '#flow-list > [data-flow-card]:nth-child(2) .flex-fill',
            );
            assert(await page.until<boolean>(
                `(() => { const t = ${top};`
                + ` return t >= 0 && t < innerHeight; })()`,
                'the open flow in view',
            ));
        });
    },
);

// Between md and lg the panel sits under the list, beside
// the sidebar.
const UNDER = { width: 900, height: 600 };
// As SHORT_PHONE, under the list.
const SHORT_UNDER = { width: UNDER.width, height: 450 };
// layout.css's .top-header: 4rem at a 16px root.
const TOP_HEADER_PX = 64;

Deno.test(
    'under the list a card click scrolls to the open flow',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(
                SHORT_UNDER.width, SHORT_UNDER.height, false,
            );
            await openFlows(page, origin);
            const top = edgeOf('#flow-panel', 'top');
            assert(
                await page.evaluate<boolean>(`${top} >= innerHeight`),
                'the open flow starts below the fold',
            );
            await page.click(
                '#flow-list > [data-flow-card]:nth-child(2) .flex-fill',
            );
            // In view, and clear of the sticky top header.
            assert(await page.until<boolean>(
                `(() => { const t = ${top};`
                + ` return t >= ${TOP_HEADER_PX}`
                + ` && t < innerHeight; })()`,
                'the open flow in view under the header',
            ));
        });
    },
);

Deno.test(
    'under the list the arrow keys move focus only',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(UNDER.width, UNDER.height, false);
            await openFlows(page, origin);
            const [first, second] = await page.evaluate<[Card, Card]>(
                FIRST_CARDS,
            );
            await untilPanelNames(page, first[1]);
            await page.evaluate(
                `document.querySelector('[data-flow-card=`
                + `"${first[0]}"] h3 a').focus()`,
            );
            await page.key('ArrowDown');
            assert(await page.evaluate<boolean>(cardFocused(second[0])));
            assertStrictEquals(await addressId(page), null);
            assertStrictEquals(
                await page.evaluate<string>(PANEL_NAME), first[1],
            );
            await page.key('Enter');
            await untilPanelNames(page, second[1]);
            assertStrictEquals(await addressId(page), second[0]);
        });
    },
);

Deno.test(
    'beside the list the drawing runs to the panel\'s bottom,'
    + ' one size for every flow; stacked, the heading stays'
    + ' in view',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const id = await cardIdOf(page, LAYOUT_TEST);
            await openFlows(page, origin, 'id=' + id);
            await untilDrawn(page);
            const headTop = edgeOf('.list-detail-head', 'top');
            const panelTop = edgeOf('#flow-panel', 'top');
            // Beside the list nothing under the drawing waits
            // to be scrolled to, and a flow with problems
            // (Layout Test) draws in the same box as one
            // without (Customer Onboarding), in a window where
            // their headings take the same lines.
            await page.setViewport(1440, 801, false);
            await page.until(
                `document.querySelector('#flow-preview')`
                + `.offsetWidth > 600`,
                'the drawing in the wider window',
            );
            const body = `document.querySelector(`
                + `'#flow-panel .list-detail-body')`;
            assert(await page.evaluate<boolean>(
                `${body}.scrollHeight <= ${body}.clientHeight`,
            ));
            const size = `(() => { const r = document`
                + `.querySelector('#flow-preview')`
                + `.getBoundingClientRect();`
                + ` return r.width + 'x' + r.height; })()`;
            const withProblems = await page.evaluate<string>(size);
            const other = await cardIdOf(page, ONBOARDING);
            await page.click(`[data-flow-card="${other}"] .flex-fill`);
            await untilPanelNames(page, ONBOARDING);
            await untilDrawn(page);
            assertStrictEquals(
                await page.evaluate<string>(size), withProblems,
            );
            assertStrictEquals(
                await page.evaluate<number>(headTop),
                await page.evaluate<number>(panelTop),
            );
            // Stacked, the page scrolls, and the heading stops
            // under the header: the top one, then the phone's.
            for (const [width, height, mobile, header] of [
                [900, 500, false, '.top-header'],
                [PHONE.width, PHONE.height, true, '.mobile-header'],
            ] as const) {
                await page.setViewport(width, height, mobile);
                await page.evaluate(
                    `scrollTo(0, document.documentElement`
                    + `.scrollHeight)`,
                );
                await page.until(
                    `${panelTop} < ${headTop} && Math.abs(${headTop}`
                    + ` - ${edgeOf(header, 'bottom')}) < 1`,
                    'the heading under ' + header,
                );
            }
        });
    },
);

Deno.test(
    'hovering a state in the designer fades what it does'
    + ' not touch',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const id = await cardIdOf(page, LAYOUT_TEST);
            await page.navigate(registryUrl(
                origin.baseUrl, 'flow-detail', 'flowId=' + id,
            ));
            await page.ready('flow-detail');
            const deep = '.flow-canvas [data-node-id][aria-label='
                + '"Deep Review"]';
            await page.waitFor(deep);
            await page.hover(await page.center(deep));
            await page.until(
                `document.querySelector('svg.flow-canvas')
                    .classList.contains('flow-focusing')`,
                'the canvas focusing',
            );
            // Deep Review, Triage before it, the four panels
            // after it; the five transitions between them.
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll(
                        '.flow-canvas .flow-node.flow-lit').length`,
                ),
                6,
            );
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll(
                        '.flow-canvas .flow-edge.flow-lit').length`,
                ),
                5,
            );
            const wrap = await page.rect('.flow-canvas-wrap');
            await page.hover({ x: wrap.x + 4, y: wrap.y + 4 });
            await page.hover({ x: 4, y: 4 });
            await page.until(
                `!document.querySelector('svg.flow-canvas')
                    .classList.contains('flow-focusing')`,
                'the focus cleared',
            );
        });
    },
);

// How many of the elements paint under half opacity. A
// hovered state paints at 0.85, so it is never one of them.
function fadedCount(selector: string): string {
    return `[...document.querySelectorAll(`
        + `${JSON.stringify(selector)})].filter(el => `
        + `Number(getComputedStyle(el).opacity) < 0.5).length`;
}

Deno.test(
    'a focused state fades every other state and transition,'
    + ' the Create state\'s among them',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openDesigner(page, origin, LAYOUT_TEST);
            const states = await nodeCount(page);
            // The Create state's transition is drawn with no
            // .flow-edge; data-edge-ref marks every one.
            const transitions = await page.evaluate<number>(
                `document.querySelectorAll(
                    '${CANVAS} [data-edge-ref]').length`,
            );
            await page.hover(await page.center(nodeSelector(
                await nodeIdNamed(page, 'Deep Review'),
            )));
            // Six states and five transitions stay lit.
            await page.until(
                `${fadedCount(`${CANVAS} ${NODE}`)} === ${states - 6}`,
                'every other state faded',
            );
            await page.until(
                `${fadedCount(`${CANVAS} [data-edge-ref]`)}`
                + ` === ${transitions - 5}`,
                'every other transition faded',
            );
        });
    },
);

const FOCUSING = `document.querySelector('${CANVAS}')`
    + `.classList.contains('flow-focusing')`;
const LIT_STATES = `document.querySelectorAll(`
    + `'${CANVAS} ${NODE}.flow-lit').length`;
// Over the page's own corner, off the canvas.
const OFF_CANVAS = { x: 4, y: 4 };
const STAY_MS = 600;

Deno.test(
    'a lone selected state keeps the fade once the pointer'
    + ' leaves the canvas',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openDesigner(page, origin, LAYOUT_TEST);
            await page.click(nodeSelector(
                await nodeIdNamed(page, 'Deep Review'),
            ));
            await page.hover(OFF_CANVAS);
            await page.until(
                `${FOCUSING} && ${LIT_STATES} === 6`,
                'Deep Review and its five neighbours lit',
            );
            await stays(page, FOCUSING, STAY_MS);
        });
    },
);

// Tab from the canvas until the state holds keyboard focus.
// Every transition precedes every state in the ring.
async function tabToState(
    page: Page, nodeId: string,
): Promise<void> {
    await page.evaluate(
        `document.querySelector('${CANVAS}').focus()`,
    );
    const ring = await nodeCount(page) + await edgeCount(page);
    for (let i = 0; i < ring; i += 1) {
        await page.key('Tab');
        const reached = await page.evaluate<boolean>(
            `document.activeElement?.getAttribute('data-node-id')`
            + ` === ${JSON.stringify(nodeId)}`,
        );
        if (reached) return;
    }
    throw new Error(`Tab never reached state ${nodeId}`);
}

Deno.test(
    'the fade follows keyboard focus',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openDesigner(page, origin, LAYOUT_TEST);
            await page.hover(OFF_CANVAS);
            await tabToState(
                page, await nodeIdNamed(page, 'Deep Review'),
            );
            await page.until(
                `${FOCUSING} && ${LIT_STATES} === 6`,
                'Deep Review and its five neighbours lit',
            );
        });
    },
);

Deno.test(
    'the designer\'s back button reopens the list on its flow',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const id = await cardIdOf(page, LAYOUT_TEST);
            await page.navigate(registryUrl(
                origin.baseUrl, 'flow-detail', 'flowId=' + id,
            ));
            await page.ready('flow-detail');
            await page.click('#flow-back-btn');
            await page.ready('flows');
            await untilPanelNames(page, LAYOUT_TEST);
            assertStrictEquals(await addressId(page), id);
        });
    },
);

Deno.test(
    'a repaint keeps focus on the panel\'s control',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openFlows(page, origin);
            const link = `document.querySelector(`
                + `'#flow-panel a.btn-primary')`;
            await page.evaluate(
                `(() => { const a = ${link}; a.focus();`
                + ` a.dataset.painted = 'before'; })()`,
            );
            await writeBehindPages(origin);
            await page.until(
                `(() => { const a = ${link}; return a !== null`
                + ` && a.dataset.painted === undefined; })()`,
                'the panel repainted',
            );
            assert(await page.evaluate<boolean>(
                `document.activeElement === ${link}`,
            ));
        });
    },
);

Deno.test('a list repaint keeps focus on its card', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openFlows(page, origin);
        const second = (await page.evaluate<[Card, Card]>(FIRST_CARDS))[1][0];
        await page.evaluate(
            `document.querySelector('[data-flow-card="${second}"]`
            + ` a[href]').focus();`
            + `document.querySelector('[data-flow-card]')`
            + `.dataset.painted = 'before'`,
        );
        await writeBehindPages(origin);
        await page.until(
            `document.querySelector(`
            + `'[data-flow-card][data-painted]') === null`,
            'the list repainted',
        );
        assert(await page.evaluate<boolean>(cardFocused(second)));
    });
});

// Whether anything painted into an element since it was
// watched was a loading state: a MutationObserver keeps the
// answer on the element, so no moment of the repaint is
// missed between two samples.
function watchForSkeleton(selector: string): string {
    return `(() => {
        const watched = document.querySelector(${
            JSON.stringify(selector)
        });
        watched.dataset.skeletonSeen = 'no';
        new MutationObserver(() => {
            if (watched.querySelector('.skeleton-shimmer')) {
                watched.dataset.skeletonSeen = 'yes';
            }
        }).observe(watched, { childList: true, subtree: true });
        return true;
    })()`;
}

const RENAMED_RECORD = 'Renamed behind the page';

// The open flow's bound record, renamed behind the page as
// another tab would: the page hears it only by its ring.
async function renameBoundRecord(origin: Origin): Promise<void> {
    const ctx = inPageContext(origin.db, await adminToken());
    const bound = (await getRecordEntities(ctx)).find(
        (m) => m.body().toValue().name === BOUND_RECORD,
    );
    assert(bound !== undefined, BOUND_RECORD);
    const held = await getRecord(ctx, bound.body().toValue().id);
    await putRecord(ctx, held, {
        ...documentFieldsOf(held), name: RENAMED_RECORD,
    });
}

// The panel holds no form and nothing typed: what the person
// set in it is where they scrolled it to, which a short
// viewport makes a real scroll. A ring must keep that, and
// paint no loading state over the flow on its way: every
// write in the organization rings.
Deno.test(
    'a ring repaints the open flow in place, where it was'
    + ' scrolled',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(1280, 400, false);
            const id = await flowIdNamed(origin, LEAD_TO_CLOSE);
            await openFlows(page, origin, 'id=' + id);
            await untilPanelNames(page, LEAD_TO_CLOSE);
            await untilDrawn(page);
            await page.evaluate(
                `document.getElementById('flow-preview')`
                + `.scrollIntoView({ block: 'end' })`,
            );
            const scrolled = await page.evaluate<number>('scrollY');
            assert(scrolled > 0, 'the drawing was below the fold');
            await page.evaluate(watchForSkeleton('#flow-panel'));
            await renameBoundRecord(origin);
            await page.until(
                `document.getElementById('flow-panel')`
                + `.textContent.includes(${
                    JSON.stringify('Record: ' + RENAMED_RECORD)
                })`,
                'the panel repainted with the renamed record',
            );
            assertStrictEquals(
                await page.evaluate<string>(
                    `document.getElementById('flow-panel')`
                    + `.dataset.skeletonSeen`,
                ),
                'no',
                'a loading state painted over the open flow',
            );
            await untilDrawn(page);
            assertStrictEquals(
                await page.evaluate<number>('scrollY'), scrolled,
                'where the person had scrolled the panel',
            );
        });
    },
);

const PREVIEW = `document.querySelector('#flow-preview')`;
const ZOOM_LEVEL = `document.querySelector(`
    + `'[data-flow-zoom-level]').textContent`;
// The point of the drawing at the middle of its box, in the
// drawing's own units.
const PREVIEW_CENTER = `(() => {
    const preview = ${PREVIEW};
    const svg = preview.querySelector('svg');
    const box = preview.getBoundingClientRect();
    const at = svg.getBoundingClientRect();
    const view = svg.viewBox.baseVal;
    const scale = at.width / view.width;
    return [
        view.x + (box.left + preview.clientWidth / 2 - at.left)
            / scale,
        view.y + (box.top + preview.clientHeight / 2 - at.top)
            / scale,
    ];
})()`;

async function openLayoutTest(
    page: Page, origin: Origin,
): Promise<void> {
    await openFlows(page, origin);
    const id = await cardIdOf(page, LAYOUT_TEST);
    await openFlows(page, origin, 'id=' + id);
    await untilPanelNames(page, LAYOUT_TEST);
    await untilDrawn(page);
}

// Another person's write, until it has repainted what
// `selector` names.
async function ringBehind(
    page: Page, origin: Origin, selector: string,
): Promise<void> {
    await page.evaluate(
        `document.querySelector('${selector}')`
        + `.dataset.painted = 'before'`,
    );
    await writeBehindPages(origin);
    await page.until(
        `(() => { const at = document.querySelector('${selector}');`
        + ` return at !== null`
        + ` && at.dataset.painted === undefined; })()`,
        selector + ' repainted',
    );
}

Deno.test(
    'a repaint keeps a drawing where the person put it',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openLayoutTest(page, origin);
            await page.click('[data-flow-zoom="actual"]');
            await page.evaluate(
                `(() => { const p = ${PREVIEW};`
                + ` p.scrollLeft = 130; p.scrollTop = 70; })()`,
            );
            const [x, y] = await page.evaluate<[number, number]>(
                PREVIEW_CENTER,
            );
            await ringBehind(page, origin, '#flow-preview');
            await untilDrawn(page);
            assertStrictEquals(
                await page.evaluate<string>(ZOOM_LEVEL), '100%',
            );
            const [atX, atY] = await page.evaluate<
                [number, number]
            >(PREVIEW_CENTER);
            assertAlmostEquals(atX, x, 2);
            assertAlmostEquals(atY, y, 2);
        });
    },
);

Deno.test(
    'a repaint fits a drawing nobody moved',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openLayoutTest(page, origin);
            const fit = await page.evaluate<string>(ZOOM_LEVEL);
            await ringBehind(page, origin, '#flow-preview');
            await untilDrawn(page);
            assertStrictEquals(
                await page.evaluate<string>(ZOOM_LEVEL), fit,
            );
            assert(await page.evaluate<boolean>(
                `${PREVIEW}.scrollWidth <= ${PREVIEW}.clientWidth`
                + ` && ${PREVIEW}.scrollHeight`
                + ` <= ${PREVIEW}.clientHeight`,
            ));
        });
    },
);

Deno.test(
    'a drag across the drawing outlives another person\'s write',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openLayoutTest(page, origin);
            await page.click('[data-flow-zoom="actual"]');
            const { x, y } = await page.center('#flow-preview');
            await page.press({ x, y });
            await page.move({ x: x - 20, y });
            await ringBehind(page, origin, '[data-flow-card]');
            await stays(page, `${PREVIEW}.scrollLeft`, HELD_MS);
            const held = await page.evaluate<number>(
                `${PREVIEW}.scrollLeft`,
            );
            await page.evaluate(
                `${PREVIEW}.dataset.painted = 'before'`,
            );
            await page.move({ x: x - 60, y });
            await page.until(
                `${PREVIEW}.scrollLeft === ${held + 40}`,
                'the drag moved the drawing',
            );
            await page.release({ x: x - 60, y });
            await page.until(
                `${PREVIEW}.dataset.painted === undefined`,
                'the panel repainted',
            );
        });
    },
);
