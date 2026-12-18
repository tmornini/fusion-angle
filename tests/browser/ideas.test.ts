import {
    assert, assertEquals, assertFalse, assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';
import { apiRequest } from '../http-fixtures.ts';
import {
    adminToken,
    blank,
    rewriteBehind,
    stays,
    stored,
    useBrowser,
    valuesSeen,
    VIEWPORT,
    watchValues,
    withAdminPage,
    withHeldRequests,
    writeBehindPages,
    type Origin,
    type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { pollUntil } from '../../web-app/app/cdp-client.ts';
import { RING_FOLD_MS } from '../../client/notification-keeper.ts';

const browser = useBrowser();
const PANEL_TITLE = `document.querySelector(`
    + `'#idea-panel h2')?.textContent.trim()`;
// A mark on the document, which a navigation would take
// with it.
const MARK_DOCUMENT =
    `(() => { window.ideasDocument = 'kept'; return true; })()`;
const DOCUMENT_KEPT = `window.ideasDocument === 'kept'`;
// How long a save's requests are watched for one more.
const SAVE_SETTLED_MS = 1_000;
// How long an open form is watched after a bell's list
// repaint, for the read that would replace it.
const FORM_KEPT_MS = 1_000;
// DESIGN-SYSTEM.md's lg, where the panel moves beside the
// list.
const BESIDE_WIDTH = 1024;
const PHONE_WIDTH = 375;
// A window shorter than an open idea, so its panel, or the
// page under it, has somewhere to scroll.
const SHORT_HEIGHT = 300;
// Where the panel sits against the list.
const PANEL_PLACE = `(() => {
    const box = (id) => document.getElementById(id)
        .getBoundingClientRect();
    const list = box('ideas-list');
    const panel = box('idea-panel');
    if (panel.left >= list.right && panel.top === list.top) {
        return 'beside';
    }
    if (panel.top >= list.bottom && panel.left === list.left) {
        return 'under';
    }
    return 'neither';
})()`;

// An idea of the given title, waiting for review.
async function putIdeaInReview(
    origin: Origin, title: string,
): Promise<string> {
    const ideaId = generateIdentifier();
    const res = await handleRequest(origin.db, apiRequest({
        method: 'PUT',
        path: `/organizations/${STARK_ORGANIZATION}`
            + `/ideas/${ideaId}`,
        token: await adminToken(),
        body: {
            title,
            position: 0,
            problem_statement: 'p',
            target_users: 't',
            proposed_solution: 's',
            expected_outcome: 'o',
            success_metrics: 'm',
            state: 'in_review',
        },
    }));
    assertStrictEquals(res.status, 201);
    return ideaId;
}

function addressId(page: Page): Promise<string | null> {
    return page.evaluate<string | null>(
        `new URLSearchParams(location.search).get('id')`,
    );
}

async function openIdeas(
    page: Page, origin: Origin, query?: string,
): Promise<void> {
    await page.navigate(
        registryUrl(origin.baseUrl, 'ideas', query),
    );
    await page.ready('ideas');
    await page.waitFor('#idea-edit-btn');
}

function untilPanelNames(page: Page, title: string): Promise<unknown> {
    return page.until(
        `${PANEL_TITLE} === ${JSON.stringify(title)}`,
        'the panel holds ' + title,
    );
}

function isCurrent(page: Page, id: string): Promise<boolean> {
    return page.evaluate<boolean>(
        `document.querySelector('[data-idea-card="${id}"]')`
        + `.getAttribute('aria-current') === 'true'`,
    );
}

// The requests the page has finished for one idea's own
// document, its PUT and its GETs, since the resource
// timings were last cleared.
function ideaRequests(id: string): string {
    return `performance.getEntriesByType('resource')`
        + `.filter(e => new URL(e.name).pathname`
        + `.endsWith('/ideas/${id}')).length`;
}

Deno.test(
    'the ideas page opens the first idea beside the list',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openIdeas(page, origin);
            const first = await page.evaluate<string>(
                `document.querySelector('[data-idea-card] h3')
                    .textContent.trim()`,
            );
            await untilPanelNames(page, first);
            assert(await page.evaluate<boolean>(
                `document.querySelector('[data-idea-card]')
                    .getAttribute('aria-current') === 'true'`,
            ));
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll(
                        '[data-idea-card][aria-current]').length`,
                ),
                1,
            );
        });
    },
);

Deno.test(
    'a card click opens its idea in the panel and names it'
    + ' in the address',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openIdeas(page, origin);
            // The second card: the first is already open.
            const [id, title] = await page.evaluate<[string, string]>(
                `(c => [c.getAttribute('data-idea-card'),
                    c.querySelector('h3').textContent.trim()])(
                    document.querySelectorAll('[data-idea-card]')[1])`,
            );
            await page.click(`[data-idea-card="${id}"] .flex-fill`);
            await untilPanelNames(page, title);
            assertStrictEquals(await addressId(page), id);
            assert(await page.evaluate<boolean>(
                `location.pathname.endsWith('/ideas/index.html')`,
            ));
            assert(await isCurrent(page, id));
        });
    },
);

Deno.test(
    'a card\'s title opens its idea in place, by click and by'
    + ' Enter',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openIdeas(page, origin);
            // The first card is already open.
            const [byClick, byEnter] = await page.evaluate<
                [[string, string], [string, string]]
            >(
                `[1, 2].map(i => document.querySelectorAll(
                    '[data-idea-card]')[i]).map(c => [
                    c.getAttribute('data-idea-card'),
                    c.querySelector('h3').textContent.trim()])`,
            );
            const link = (id: string) =>
                `[data-idea-card="${id}"] h3 a`;
            await page.evaluate(MARK_DOCUMENT);
            await page.click(link(byClick[0]));
            await untilPanelNames(page, byClick[1]);
            await page.evaluate(
                `document.querySelector('${link(byEnter[0])}')`
                + `.focus()`,
            );
            await page.key('Enter');
            await untilPanelNames(page, byEnter[1]);
            assertStrictEquals(await addressId(page), byEnter[0]);
            assert(await isCurrent(page, byEnter[0]));
            assert(
                await page.evaluate<boolean>(
                    `document.activeElement === document`
                    + `.querySelector('${link(byEnter[0])}')`,
                ),
                'focus stays on the title',
            );
            assert(
                await page.evaluate<boolean>(DOCUMENT_KEPT),
                'neither followed the link',
            );
        });
    },
);

Deno.test(
    'a modified click on a card\'s title is left to the link',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openIdeas(page, origin);
            const open = await page.evaluate<string>(PANEL_TITLE);
            // The list's handler has run by the time the click
            // reaches the document: what it left stands there,
            // and the document then stops the link itself.
            assert(
                await page.evaluate<boolean>(`(() => {
                    let prevented = null;
                    document.addEventListener('click', (e) => {
                        prevented = e.defaultPrevented;
                        e.preventDefault();
                    }, { once: true });
                    document.querySelectorAll(
                        '[data-idea-card] h3 a')[1].dispatchEvent(
                        new MouseEvent('click', {
                            bubbles: true, cancelable: true,
                            metaKey: true,
                        }));
                    return prevented === false;
                })()`),
                'the click is the link\'s to follow',
            );
            assertStrictEquals(
                await page.evaluate<string>(PANEL_TITLE), open,
            );
            assertStrictEquals(await addressId(page), null);
        });
    },
);

Deno.test(
    'an open edit form keeps its idea when another card'
    + ' is clicked',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await putIdeaInReview(origin, 'Keep me');
            await openIdeas(page, origin, 'id=' + id);
            await page.waitFor('#idea-edit-btn');
            await page.click('#idea-edit-btn');
            await page.waitFor('#idea-save-btn');
            const other = await page.evaluate<string>(
                `[...document.querySelectorAll('[data-idea-card]')]
                    .map(c => c.getAttribute('data-idea-card'))
                    .find(c => c !== ${JSON.stringify(id)})`,
            );
            await page.click(
                `[data-idea-card="${other}"] .flex-fill`,
            );
            await page.until(
                `[...document.querySelectorAll('.toast')]
                    .some(t => t.textContent.includes(
                        'Save or cancel your changes first'))`,
                'the notice',
            );
            assertStrictEquals(
                await page.evaluate<string>(
                    `document.querySelector('#idea-edit-title')
                        .value`,
                ),
                'Keep me',
            );
            assertStrictEquals(await addressId(page), id);
            assert(await isCurrent(page, id));
        });
    },
);

Deno.test(
    'approving keeps the idea open in its new state',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await putIdeaInReview(origin, 'Approve me');
            await openIdeas(page, origin, 'id=' + id);
            await untilPanelNames(page, 'Approve me');
            await page.click('#approval-approve-btn');
            await page.until(
                `!!document.querySelector('#idea-convert-btn')`,
                'the approved idea',
            );
            await untilPanelNames(page, 'Approve me');
            assert(await page.evaluate<boolean>(
                `document.querySelector('[data-idea-convert=`
                + `"${id}"]') !== null`,
            ));
            assertStrictEquals(await addressId(page), id);
            assert(await page.evaluate<boolean>(
                `location.pathname.endsWith('/ideas/index.html')`,
            ));
        });
    },
);

Deno.test(
    'the convert page\'s back button reopens the list on'
    + ' its idea',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await putIdeaInReview(origin, 'Return here');
            await page.navigate(registryUrl(
                origin.baseUrl, 'idea-convert', 'ideaId=' + id,
            ));
            await page.ready('idea-convert');
            await page.click('#convert-back-to-ideas');
            await page.ready('ideas');
            await untilPanelNames(page, 'Return here');
            assertStrictEquals(await addressId(page), id);
        });
    },
);

// The convert page for an idea, its read of `ending` failing
// once; then Try Again, which stays on the page for that idea.
// The idea's write rings the dashboard the sign-in left
// shown, which reads its objectives and scores again, so the
// page is blanked first: only the convert page reads under
// the hold.
async function convertRetried(
    origin: Origin,
    page: Page,
    title: string,
    ending: (id: string) => string,
): Promise<string> {
    const id = await putIdeaInReview(origin, title);
    await blank(page);
    const retry = `document.querySelector(`
        + `'#convert-content [data-retry-btn]') !== null`;
    await withHeldRequests(
        page,
        '*/api/*',
        (request) => request.method === 'GET'
            && request.url.endsWith(ending(id)),
        async (hold) => {
            await page.navigate(registryUrl(
                origin.baseUrl, 'idea-convert', 'ideaId=' + id,
            ));
            // next() throws when no request arrives within its
            // bound, so the loop ends.
            while (!(await page.evaluate<boolean>(retry))) {
                await hold.fail(await hold.next());
            }
            hold.stopHolding();
            await page.click('#convert-content [data-retry-btn]');
            await page.waitFor('#convert-content .convert-grid');
        },
    );
    return id;
}

async function assertStillConverting(
    page: Page, id: string,
): Promise<void> {
    assertStrictEquals(
        await page.evaluate<string>(
            `location.pathname + '|'`
            + ` + new URLSearchParams(location.search).get('ideaId')`,
        ),
        '/ideas/convert.html|' + id,
    );
}

Deno.test(
    'Try Again on a failed idea read stays on the convert page',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await convertRetried(
                origin, page, 'Convert again',
                (id) => '/ideas/' + id,
            );
            await assertStillConverting(page, id);
        });
    },
);

Deno.test(
    'Try Again on a failed objectives read stays on the'
    + ' convert page',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await convertRetried(
                origin, page, 'Convert objectives',
                () => '/objectives/',
            );
            await assertStillConverting(page, id);
        });
    },
);

Deno.test(
    'a save returns the panel to reading and reads its'
    + ' idea for the save and for its echo',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openIdeas(page, origin);
            const id = await page.evaluate<string>(
                `document.querySelector('[data-idea-card]')`
                + `.getAttribute('data-idea-card')`,
            );
            await page.click('#idea-edit-btn');
            await page.waitFor('#idea-save-btn');
            await page.evaluate(`(() => {
                const title = document.querySelector(
                    '#idea-edit-title');
                title.value = 'Saved title';
                title.dispatchEvent(
                    new Event('input', { bubbles: true }));
                performance.clearResourceTimings();
                return true;
            })()`);
            await page.click('#idea-save-btn');
            await page.waitFor('#idea-edit-btn');
            await untilPanelNames(page, 'Saved title');
            // The save's PUT, the read its change notice
            // starts, and the read its echo from the stream
            // starts.
            await page.until(
                `${ideaRequests(id)} === 3`,
                'the save, its read, and its echo\'s read',
            );
            // An echo the ring fold owes is paid up to a fold
            // later.
            await stays(
                page, ideaRequests(id),
                RING_FOLD_MS + SAVE_SETTLED_MS,
            );
        });
    },
);

Deno.test(
    'an address naming no listed idea opens the first card',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openIdeas(page, origin, 'id=999');
            const first = await page.evaluate<string>(
                `document.querySelector('[data-idea-card] h3')
                    .textContent.trim()`,
            );
            await untilPanelNames(page, first);
            assert(await page.evaluate<boolean>(
                `document.querySelector('[data-idea-card]')
                    .getAttribute('aria-current') === 'true'`,
            ));
            assertFalse(await page.evaluate<boolean>(
                `document.querySelector('[data-retry-btn]')
                    !== null`,
            ));
        });
    },
);

Deno.test(
    'an idea whose read fails offers Try Again in the panel',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await putIdeaInReview(origin, 'Read again');
            const retry = `document.querySelector(`
                + `'#idea-panel [data-retry-btn]') !== null`;
            await withHeldRequests(
                page,
                '*/ideas/' + id,
                (request) => request.method === 'GET',
                async (hold) => {
                    await page.navigate(registryUrl(
                        origin.baseUrl, 'ideas', 'id=' + id,
                    ));
                    // next() throws when no request arrives
                    // within its bound, so the loop ends.
                    while (!(await page.evaluate<boolean>(retry))) {
                        await hold.fail(await hold.next());
                    }
                    // The list beside the failed panel is whole.
                    assert(await isCurrent(page, id));
                    hold.stopHolding();
                    await page.click('#idea-panel [data-retry-btn]');
                    await untilPanelNames(page, 'Read again');
                },
            );
        });
    },
);

Deno.test(
    'a filter that hides the open card keeps its idea open',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await putIdeaInReview(origin, 'Stay open');
            await openIdeas(page, origin, 'id=' + id);
            await untilPanelNames(page, 'Stay open');
            await page.click('#status-badges [data-state="active"]');
            await page.until(
                `!document.querySelector(`
                + `'[data-idea-card="${id}"]')`
                + ` && !!document.querySelector('[data-idea-card]')`,
                'the list without the open card',
            );
            assertStrictEquals(
                await page.evaluate<string>(PANEL_TITLE), 'Stay open',
            );
            assertStrictEquals(await addressId(page), id);
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll(
                        '[data-idea-card][aria-current]').length`,
                ),
                0,
            );
        });
    },
);

Deno.test(
    'another tab\'s write leaves an open edit form as typed',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await putIdeaInReview(origin, 'Keep typing');
            await openIdeas(page, origin, 'id=' + id);
            await page.click('#idea-edit-btn');
            await page.waitFor('#idea-save-btn');
            const typed = `document.querySelector(`
                + `'#idea-edit-title')?.value`;
            await page.evaluate(`(() => {
                const title = document.querySelector(
                    '#idea-edit-title');
                title.value = 'Typed so far';
                title.dispatchEvent(
                    new Event('input', { bubbles: true }));
                return true;
            })()`);
            // Another tab's write, as this tab hears it.
            const arrived = await putIdeaInReview(origin, 'Arrived');
            await page.waitFor(`[data-idea-card="${arrived}"]`);
            await stays(page, typed, FORM_KEPT_MS);
            assertStrictEquals(
                await page.evaluate<string>(typed), 'Typed so far',
            );
            assert(await isCurrent(page, id));
        });
    },
);

Deno.test(
    'the open idea sits beside the list from 1024px and'
    + ' under it below',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(
                BESIDE_WIDTH, VIEWPORT.height, false,
            );
            await openIdeas(page, origin);
            assertStrictEquals(
                await page.evaluate<string>(PANEL_PLACE), 'beside',
            );
            await page.setViewport(
                BESIDE_WIDTH - 1, VIEWPORT.height, false,
            );
            await openIdeas(page, origin);
            assertStrictEquals(
                await page.evaluate<string>(PANEL_PLACE), 'under',
            );
        });
    },
);

Deno.test(
    'the open idea\'s heading stays in view while its fields'
    + ' scroll',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(
                VIEWPORT.width, SHORT_HEIGHT, false,
            );
            await openIdeas(page, origin);
            // The heading's distance below the panel's top, the
            // fields' place in the window, and how far the
            // panel and the page have scrolled.
            const places = `(() => {
                const panel = document.getElementById('idea-panel');
                const top = (el) => Math.round(
                    el.getBoundingClientRect().top);
                return [
                    top(panel.querySelector('.list-detail-head'))
                        - top(panel),
                    top(panel.querySelector('.idea-cards-slot')),
                    panel.scrollTop,
                    scrollY,
                ];
            })()`;
            type Places = [number, number, number, number];
            const [, fieldsBefore] =
                await page.evaluate<Places>(places);
            await page.evaluate(`(() => {
                const panel = document.getElementById('idea-panel');
                panel.scrollTop = panel.scrollHeight;
                return true;
            })()`);
            const [heading, fields, panelScroll, pageScroll] =
                await page.evaluate<Places>(places);
            assert(panelScroll > 0, 'the panel scrolls on its own');
            assertStrictEquals(pageScroll, 0);
            assertStrictEquals(heading, 0);
            assert(
                fields < fieldsBefore,
                'the fields move under the heading',
            );
        });
    },
);

Deno.test(
    'under the list the open idea\'s heading sticks below the'
    + ' page\'s header',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            for (const [width, mobile, header] of [
                [BESIDE_WIDTH - 1, false, '.top-header'],
                [PHONE_WIDTH, true, '.mobile-header'],
            ] as const) {
                await page.setViewport(width, SHORT_HEIGHT, mobile);
                await openIdeas(page, origin);
                // Past the place the heading would scroll away
                // from.
                await page.evaluate(`(() => {
                    scrollTo(0, scrollY + document.querySelector(
                        '.list-detail-head')
                        .getBoundingClientRect().bottom);
                    return true;
                })()`);
                const [heading, headerBottom] =
                    await page.evaluate<[number, number]>(
                        `[document.querySelector('.list-detail-head')
                            .getBoundingClientRect().top,
                        document.querySelector('${header}')
                            .getBoundingClientRect().bottom]
                            .map(Math.round)`,
                    );
                assertStrictEquals(heading, headerBottom);
            }
        });
    },
);

Deno.test(
    'on a phone a card click scrolls to the panel',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(
                PHONE_WIDTH, VIEWPORT.height, true,
            );
            await openIdeas(page, origin);
            const top = `document.getElementById('idea-panel')`
                + `.getBoundingClientRect().top`;
            assert(
                await page.evaluate<boolean>(
                    `${top} >= innerHeight`,
                ),
                'the panel starts below the fold',
            );
            const id = await page.evaluate<string>(
                `document.querySelectorAll('[data-idea-card]')[1]`
                + `.getAttribute('data-idea-card')`,
            );
            await page.click(`[data-idea-card="${id}"] .flex-fill`);
            assert(await page.until<boolean>(
                `(() => { const t = ${top};`
                + ` return t >= 0 && t < innerHeight; })()`,
                'the panel in view',
            ));
            assert(await isCurrent(page, id));
        });
    },
);

// The first two cards as listed: each one's id and title.
const FIRST_CARDS = `[...document.querySelectorAll(`
    + `'[data-idea-card]')].slice(0, 2).map(c => [`
    + `c.getAttribute('data-idea-card'),`
    + ` c.querySelector('h3').textContent.trim()])`;
type Card = [id: string, title: string];

function cardFocused(id: string): string {
    return `document.activeElement?.closest('[data-idea-card]')`
        + `?.getAttribute('data-idea-card')`
        + ` === ${JSON.stringify(id)}`;
}

Deno.test('the arrow keys walk the cards and open them', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openIdeas(page, origin);
        const [first, second] = await page.evaluate<[Card, Card]>(
            FIRST_CARDS,
        );
        await page.click(`[data-idea-card="${first[0]}"] .flex-fill`);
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

Deno.test('the arrow keys leave an open edit form alone', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openIdeas(page, origin);
        const [first, second] = await page.evaluate<[Card, Card]>(
            FIRST_CARDS,
        );
        await page.click('#idea-edit-btn');
        await page.waitFor('#idea-save-btn');
        await page.evaluate(
            `document.querySelector(`
            + `'[data-idea-card="${first[0]}"] h3 a').focus()`,
        );
        await page.key('ArrowDown');
        assert(await page.evaluate<boolean>(cardFocused(second[0])));
        assert(await isCurrent(page, first[0]));
        assertStrictEquals(
            await page.evaluate<string>(
                `document.querySelector('#idea-edit-title').value`,
            ),
            first[1],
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

const CARD_ORDER = `[...document.querySelectorAll(`
    + `'[data-idea-card]')]`
    + `.map(c => c.getAttribute('data-idea-card'))`;

// A handle's arrows reorder, as
// tests/browser/list-reorder.test.ts pins for projects;
// they are not the walk.
Deno.test('the reorder handle keeps its arrow keys', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openIdeas(page, origin);
        const [first] = await page.evaluate<[Card, Card]>(
            FIRST_CARDS,
        );
        await page.evaluate(
            `document.querySelector('[data-idea-card=`
            + `"${first[0]}"] .drag-handle').focus()`,
        );
        await page.key('ArrowDown');
        await page.until(
            `(${CARD_ORDER})[1] === ${JSON.stringify(first[0])}`,
            'the card moved down one slot',
        );
        assert(await isCurrent(page, first[0]));
        assertStrictEquals(await addressId(page), null);
        assertStrictEquals(
            await page.evaluate<string>(PANEL_TITLE), first[1],
        );
    });
});

// Between md and lg the panel sits under the list, beside
// the sidebar.
const UNDER = { width: 900, height: 600 };
// layout.css's .top-header: 4rem at a 16px root.
const TOP_HEADER_PX = 64;

Deno.test(
    'under the list a card click scrolls to the panel',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(UNDER.width, UNDER.height, false);
            await openIdeas(page, origin);
            const top = `document.getElementById('idea-panel')`
                + `.getBoundingClientRect().top`;
            assert(
                await page.evaluate<boolean>(
                    `${top} >= innerHeight`,
                ),
                'the panel starts below the fold',
            );
            const [, second] = await page.evaluate<[Card, Card]>(
                FIRST_CARDS,
            );
            await page.click(
                `[data-idea-card="${second[0]}"] .flex-fill`,
            );
            // In view, and clear of the sticky top header.
            assert(await page.until<boolean>(
                `(() => { const t = ${top};`
                + ` return t >= ${TOP_HEADER_PX}`
                + ` && t < innerHeight; })()`,
                'the panel in view under the header',
            ));
            assert(await isCurrent(page, second[0]));
        });
    },
);

Deno.test(
    'under the list the arrow keys move focus only',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(UNDER.width, UNDER.height, false);
            await openIdeas(page, origin);
            const [first, second] = await page.evaluate<[Card, Card]>(
                FIRST_CARDS,
            );
            await page.evaluate(
                `document.querySelector(`
                + `'[data-idea-card="${first[0]}"] h3 a').focus()`,
            );
            await page.key('ArrowDown');
            assert(await page.evaluate<boolean>(cardFocused(second[0])));
            assertStrictEquals(await addressId(page), null);
            assertStrictEquals(
                await page.evaluate<string>(PANEL_TITLE), first[1],
            );
            await page.key('Enter');
            await untilPanelNames(page, second[1]);
            assertStrictEquals(await addressId(page), second[0]);
        });
    },
);

const FOCUS_ON_PANEL = `document.activeElement`
    + ` === document.getElementById('idea-panel')`;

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
            await openIdeas(page, origin);
            // Edit gives way to the form, and Cancel to Edit.
            await pressFocused(page, 'idea-edit-btn');
            await page.waitFor('#idea-save-btn');
            assert(
                await page.evaluate<boolean>(FOCUS_ON_PANEL),
                'after Edit',
            );
            await pressFocused(page, 'idea-cancel-btn');
            await page.waitFor('#idea-edit-btn');
            assert(
                await page.evaluate<boolean>(FOCUS_ON_PANEL),
                'after Cancel',
            );
            // Another tab's write reads the open item again.
            await page.evaluate(
                `(() => { const b = document.getElementById(`
                + `'idea-edit-btn'); b.focus();`
                + ` b.dataset.painted = 'before'; })()`,
            );
            await writeBehindPages(origin);
            await page.until(
                `(() => { const b = document.getElementById(`
                + `'idea-edit-btn'); return b !== null`
                + ` && b.dataset.painted === undefined; })()`,
                'the panel repainted',
            );
            assertStrictEquals(
                await page.evaluate<string>(
                    'document.activeElement.id',
                ),
                'idea-edit-btn',
                'after the bell',
            );
        });
    },
);

Deno.test('a list repaint keeps focus on its card', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openIdeas(page, origin);
        const second = (await page.evaluate<[Card, Card]>(FIRST_CARDS))[1][0];
        await page.evaluate(
            `document.querySelector('[data-idea-card="${second}"]`
            + ` a[href]').focus();`
            + `document.querySelector('[data-idea-card]')`
            + `.dataset.painted = 'before'`,
        );
        await writeBehindPages(origin);
        await page.until(
            `document.querySelector(`
            + `'[data-idea-card][data-painted]') === null`,
            'the list repainted',
        );
        assert(await page.evaluate<boolean>(cardFocused(second)));
    });
});

const EMPTY_STATE_TIMEOUT_MS = 10_000;

function widthOf(element: string): string {
    return `${element}.getBoundingClientRect().width`;
}

// With no item there is nothing for a panel to hold.
Deno.test(
    'with no ideas the empty state takes the row and no'
    + ' panel shows',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await withHeldRequests(
                page,
                '*/ideas/',
                (request) => request.method === 'GET',
                async (hold) => {
                    await page.navigate(
                        registryUrl(origin.baseUrl, 'ideas'),
                    );
                    // The header's count and the page each
                    // read the ideas: answer every read as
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
                                + `'#ideas-list .state-container')`
                                + ` !== null`,
                            );
                        },
                    );
                },
            );
            const list = `document.getElementById('ideas-list')`;
            assertStrictEquals(
                await page.evaluate<string>(
                    `getComputedStyle(document.getElementById(`
                    + `'idea-panel')).display`,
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

Deno.test('the open idea loads under its panel\'s name',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
        await page.ready('ideas');
        assertStrictEquals(
            await page.evaluate<number>(
                `performance.getEntriesByName(`
                + `'fetch:idea-panel-content', 'measure').length`,
            ),
            1,
        );
    });
});

const REASON = '#approval-send-back-feedback';
const TYPED_REASON =
    `document.querySelector('${REASON}')?.value ?? null`;
const REASON_OPEN = `document.querySelector(`
    + `'#approval-send-back-dialog[open]') !== null`;
// Time enough for a repaint that should not come.
const HELD_MS = 400;

function ideaPath(id: string): string {
    return `organizations/${STARK_ORGANIZATION}/ideas/${id}`;
}

// Opens an idea in review and types a reason to send it
// back. Answers its id.
async function typeReason(
    page: Page, origin: Origin,
): Promise<string> {
    const id = await putIdeaInReview(origin, 'Under review');
    await openIdeas(page, origin, 'id=' + id);
    await page.click('#approval-send-back-btn');
    await page.waitFor('#approval-send-back-dialog[open]');
    await page.evaluate(
        `document.querySelector('${REASON}').value`
        + ` = 'Name the metric'`,
    );
    return id;
}

Deno.test(
    'a typed send-back reason outlives another person\'s write',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await typeReason(page, origin);
            await rewriteBehind(
                origin, ideaPath(id), { title: 'Renamed behind' },
            );
            await page.until(
                `document.querySelector('[data-idea-card="${id}"]')`
                + `.textContent.includes('Renamed behind')`,
                'the list repainted',
            );
            await stays(page, TYPED_REASON, HELD_MS);
            assertStrictEquals(
                await page.evaluate<string | null>(TYPED_REASON),
                'Name the metric',
            );
            // Closing the dialog lets the paint through.
            await page.click(
                '[data-dialog-cancel="approval-send-back"]',
            );
            await untilPanelNames(page, 'Renamed behind');
        });
    },
);

Deno.test(
    'an idea changed behind its open dialog is sent back at once',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await typeReason(page, origin);
            await rewriteBehind(
                origin, ideaPath(id), { title: 'Renamed behind' },
            );
            await page.until(
                `document.querySelector('[data-idea-card="${id}"]')`
                + `.textContent.includes('Renamed behind')`,
                'the list repainted',
            );
            await stays(page, REASON_OPEN, HELD_MS);
            assert(await page.evaluate<boolean>(REASON_OPEN));
            await page.evaluate(
                `document.querySelector(`
                + `'#approval-send-back-confirm').click()`,
            );
            await page.until(
                `!(${REASON_OPEN})`, 'the dialog closed',
            );
            const now = await stored(origin, ideaPath(id));
            assertStrictEquals(now.state, 'sent_back');
            assertStrictEquals(now.title, 'Renamed behind');
        });
    },
);

Deno.test(
    'a refused send-back keeps its reason, and the next one lands',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await typeReason(page, origin);
            await origin.withBellMuted(() => rewriteBehind(
                origin, ideaPath(id), { title: 'Renamed behind' },
            ));
            const confirm = `document.querySelector(`
                + `'#approval-send-back-confirm').click()`;
            await page.evaluate(confirm);
            await page.until(
                `document.querySelector('.toast-error') !== null`,
                'the refusal',
            );
            await stays(page, TYPED_REASON, HELD_MS);
            assertStrictEquals(
                await page.evaluate<string | null>(TYPED_REASON),
                'Name the metric',
            );
            assert(await page.evaluate<boolean>(REASON_OPEN));
            await page.evaluate(confirm);
            await page.until(
                `!(${REASON_OPEN})`, 'the dialog closed',
            );
            const now = await stored(origin, ideaPath(id));
            assertStrictEquals(now.state, 'sent_back');
            assertStrictEquals(now.title, 'Renamed behind');
        });
    },
);

Deno.test(
    'Cancel shows what another person saved meanwhile',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await putIdeaInReview(origin, 'Under review');
            await openIdeas(page, origin, 'id=' + id);
            await page.click('#idea-edit-btn');
            await page.waitFor('#idea-save-btn');
            await rewriteBehind(
                origin, ideaPath(id), { title: 'Renamed behind' },
            );
            await page.until(
                `document.querySelector('[data-idea-card="${id}"]')`
                + `.textContent.includes('Renamed behind')`,
                'the list repainted',
            );
            await page.click('#idea-cancel-btn');
            await untilPanelNames(page, 'Renamed behind');
        });
    },
);

// A bell's read of the open idea, its document answered
// before the edit began, held at its submissions until the
// save has landed: it may not bring back the title the save
// replaced.
Deno.test(
    'a read sent before the edit never undoes the save',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openIdeas(page, origin);
            const id = await page.evaluate<string>(
                `document.querySelector('[data-idea-card]')`
                + `.getAttribute('data-idea-card')`,
            );
            await withHeldRequests(
                page, '*/api/*',
                (request) => request.method === 'GET'
                    && request.url.endsWith(
                        `/ideas/${id}/submissions/`,
                    ),
                async (hold) => {
                    await writeBehindPages(origin);
                    await hold.heldAtLeast(1);
                    hold.stopHolding();
                    await page.click('#idea-edit-btn');
                    await page.waitFor('#idea-save-btn');
                    await page.evaluate(`(() => {
                        const title = document.querySelector(
                            '#idea-edit-title');
                        title.value = 'Saved title';
                        title.dispatchEvent(
                            new Event('input', { bubbles: true }));
                    })()`);
                    await page.click('#idea-save-btn');
                    await page.waitFor('#idea-edit-btn');
                    await untilPanelNames(page, 'Saved title');
                    await watchValues(page, '#idea-panel', PANEL_TITLE);
                    await hold.releaseHeld();
                    await stays(page, PANEL_TITLE, SAVE_SETTLED_MS);
                },
            );
            assertEquals(await valuesSeen(page), ['Saved title']);
        });
    },
);
