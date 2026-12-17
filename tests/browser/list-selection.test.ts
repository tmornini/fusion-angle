import {
    assert, assertEquals, assertStrictEquals, assertStringIncludes,
} from '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';
import { apiRequest } from '../http-fixtures.ts';
import {
    adminToken,
    META,
    SHIFT,
    stays,
    useBrowser,
    withAdminPage,
    withHeldRequests,
    type Origin,
    type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';

const browser = useBrowser();
const IDEA = 'data-idea-card';
const PROJECT = 'data-project-card';
const BAR = '.list-selection-bar';

function orderOf(attribute: string): string {
    return `[...document.querySelectorAll('[${attribute}]')]`
        + `.map(c => c.getAttribute('${attribute}'))`;
}

function selectedOf(attribute: string): string {
    return `[...document.querySelectorAll(`
        + `'[data-selecting] [${attribute}][data-selected]')]`
        + `.map(c => c.getAttribute('${attribute}'))`;
}

const BAR_TEXT = `document.querySelector('${BAR}')`
    + `?.closest('.list-selection:not([hidden])')`
    + `?.querySelector('.list-selection-count')`
    + `?.textContent.trim() ?? null`;

// A card's body, beside its title link.
function cardBody(attribute: string, id: string): string {
    return `[${attribute}="${id}"] .list-detail-row-meta`;
}

// The bar slides up as it arrives; a press lands on it once
// it has.
async function clickBar(page: Page, control: string): Promise<void> {
    await page.until(
        `document.querySelector('${BAR}')`
        + `?.getAnimations().length === 0`,
        'the bar has arrived',
    );
    await page.click(`${BAR} ${control}`);
}

async function clickCard(
    page: Page, attribute: string, id: string, modifiers = 0,
): Promise<void> {
    const at = await page.center(cardBody(attribute, id));
    await page.press(at, modifiers);
    await page.release(at, modifiers);
}

async function putIdeaInState(
    origin: Origin, title: string, state: string,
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
            state,
        },
    }));
    assertStrictEquals(res.status, 201);
    return ideaId;
}

async function ideaState(origin: Origin, id: string): Promise<string> {
    const res = await handleRequest(origin.db, apiRequest({
        method: 'GET',
        path: `/organizations/${STARK_ORGANIZATION}/ideas/${id}`,
        token: await adminToken(),
    }));
    assertStrictEquals(res.status, 200);
    return (await res.json()).state;
}

async function openList(
    page: Page, origin: Origin, name: string, attribute: string,
): Promise<string[]> {
    await page.navigate(registryUrl(origin.baseUrl, name));
    await page.ready(name);
    await page.waitFor(`[${attribute}] .drag-handle`);
    const order = await page.evaluate<string[]>(orderOf(attribute));
    assert(order.length >= 4, 'four or more cards');
    return order;
}

Deno.test(
    'Shift-click selects a range, Cmd-click toggles, Esc clears',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const order = await openList(page, origin, 'ideas', IDEA);
            await clickCard(page, IDEA, order[0]!);
            await clickCard(page, IDEA, order[2]!, SHIFT);
            assertEquals(
                await page.evaluate<string[]>(selectedOf(IDEA)),
                order.slice(0, 3),
            );
            assertStrictEquals(
                await page.evaluate<string>(BAR_TEXT),
                '3 ideas selected',
            );
            // The open idea stays the first: a selecting click
            // opens nothing.
            assertStrictEquals(
                await page.evaluate<string | null>(
                    `document.querySelector('[aria-current="true"]')`
                    + `?.getAttribute('${IDEA}') ?? null`,
                ),
                order[0],
            );
            await clickCard(page, IDEA, order[1]!, META);
            assertEquals(
                await page.evaluate<string[]>(selectedOf(IDEA)),
                [order[0], order[2]],
            );
            await page.key('Escape');
            await page.until(`${BAR_TEXT} === null`, 'the bar goes');
            assertEquals(
                await page.evaluate<string[]>(selectedOf(IDEA)), [],
            );
        });
    },
);

Deno.test('Shift with an arrow key extends the selection', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const order = await openList(page, origin, 'ideas', IDEA);
        await clickCard(page, IDEA, order[0]!);
        await page.key('ArrowDown', SHIFT);
        await page.key('ArrowDown', SHIFT);
        assertEquals(
            await page.evaluate<string[]>(selectedOf(IDEA)),
            order.slice(0, 3),
        );
        // A plain arrow ends the group and walks on.
        await page.key('ArrowDown');
        await page.until(`${BAR_TEXT} === null`, 'the bar goes');
    });
});

Deno.test('Shift with an arrow key extends after a Cmd-click',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const order = await openList(page, origin, 'ideas', IDEA);
        await clickCard(page, IDEA, order[0]!);
        await clickCard(page, IDEA, order[2]!, SHIFT);
        await clickCard(page, IDEA, order[1]!, META);
        await page.key('ArrowDown', SHIFT);
        assertEquals(
            await page.evaluate<string[]>(selectedOf(IDEA)),
            order.slice(0, 3),
        );
    });
});

Deno.test('a click off the list clears the group', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const order = await openList(page, origin, 'ideas', IDEA);
        await clickCard(page, IDEA, order[0]!);
        await clickCard(page, IDEA, order[1]!, SHIFT);
        await page.until(`${BAR_TEXT} !== null`, 'the bar shows');
        await page.click('.page-header');
        await page.until(`${BAR_TEXT} === null`, 'the bar goes');
    });
});

Deno.test(
    'an action runs on those it allows and names the rest',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const first = await putIdeaInState(
                origin, 'Review one', 'in_review',
            );
            const second = await putIdeaInState(
                origin, 'Review two', 'in_review',
            );
            const active = await putIdeaInState(
                origin, 'Still active', 'active',
            );
            await openList(page, origin, 'ideas', IDEA);
            await clickCard(page, IDEA, first);
            await clickCard(page, IDEA, second, META);
            await clickCard(page, IDEA, active, META);
            const approve = '[data-selection-action="approve"]';
            assertStrictEquals(
                await page.evaluate<string>(
                    `document.querySelector('${BAR} ${approve}')`
                    + `.textContent.trim()`,
                ),
                'Approve 2 of 3',
            );
            await clickBar(page, approve);
            await page.until(
                `[...document.querySelectorAll('.toast')]`
                + `.some(t => t.textContent.includes('Approved 2 ideas'))`,
                'the toast counts the approved',
            );
            assertStrictEquals(await ideaState(origin, first), 'approved');
            assertStrictEquals(await ideaState(origin, second), 'approved');
            assertStrictEquals(await ideaState(origin, active), 'active');
        });
    },
);

Deno.test('Move to bottom moves the group and persists', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const before = await openList(page, origin, 'projects', PROJECT);
        await clickCard(page, PROJECT, before[0]!);
        await clickCard(page, PROJECT, before[1]!, SHIFT);
        await clickBar(page, '[data-selection-move="bottom"]');
        const moved = [...before.slice(2), before[0], before[1]];
        await page.until(
            `JSON.stringify(${orderOf(PROJECT)})`
            + ` === ${JSON.stringify(JSON.stringify(moved))}`,
            'the two land at the bottom',
        );
        const after = await openList(page, origin, 'projects', PROJECT);
        assertEquals(after, moved);
    });
});

Deno.test('dragging a selected card moves the whole group', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const before = await openList(page, origin, 'projects', PROJECT);
        await clickCard(page, PROJECT, before[0]!);
        await clickCard(page, PROJECT, before[1]!, SHIFT);
        const handle = await page.center(
            `[${PROJECT}="${before[0]}"] .drag-handle`,
        );
        const fourth = await page.rect(`[${PROJECT}]`, 3);
        await page.drag(handle, {
            x: handle.x,
            y: fourth.y + fourth.height * 0.8,
        });
        const moved = [
            before[2], before[3], before[0], before[1],
            ...before.slice(4),
        ];
        await page.until(
            `JSON.stringify(${orderOf(PROJECT)})`
            + ` === ${JSON.stringify(JSON.stringify(moved))}`,
            'the two land after the fourth',
        );
    });
});

Deno.test('Archive asks first, and Cancel runs nothing', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const first = await putIdeaInState(origin, 'Old one', 'active');
        const second = await putIdeaInState(origin, 'Old two', 'active');
        await openList(page, origin, 'ideas', IDEA);
        await clickCard(page, IDEA, first);
        await clickCard(page, IDEA, second, META);
        const dialog = '#list-selection-confirm-dialog';
        await clickBar(page, '[data-selection-action="archive"]');
        await page.until(
            `document.querySelector('${dialog}').open`, 'it asks',
        );
        assertStringIncludes(
            await page.evaluate<string>(
                `document.querySelector('${dialog}').textContent`,
            ),
            'restored from the app',
        );
        await page.click(`${dialog} [data-dialog-cancel]`);
        await page.until(
            `!document.querySelector('${dialog}').open`, 'it closes',
        );
        assertStrictEquals(await ideaState(origin, first), 'active');
        await clickBar(page, '[data-selection-action="archive"]');
        await page.until(
            `document.querySelector('${dialog}').open`, 'it asks again',
        );
        await page.click(`${dialog} [data-selection-confirm]`);
        await page.until(
            `[...document.querySelectorAll('.toast')]`
            + `.some(t => t.textContent.includes('Archived 2 ideas'))`,
            'the toast counts the archived',
        );
        assertStrictEquals(await ideaState(origin, first), 'archived');
        assertStrictEquals(await ideaState(origin, second), 'archived');
    });
});

Deno.test('a searched list offers a group no moves', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await putIdeaInState(origin, 'Zephyr one', 'active');
        await putIdeaInState(origin, 'Zephyr two', 'active');
        await openList(page, origin, 'ideas', IDEA);
        await page.evaluate(
            `(() => { const box = document`
            + `.querySelector('#idea-search');`
            + ` box.value = 'Zephyr';`
            + ` box.dispatchEvent(new Event('input')); })()`,
        );
        await page.until(
            `document.querySelectorAll('[${IDEA}]').length === 2`,
            'the search narrows the list',
        );
        const found = await page.evaluate<string[]>(orderOf(IDEA));
        await clickCard(page, IDEA, found[0]!);
        await clickCard(page, IDEA, found[1]!, SHIFT);
        await page.until(`${BAR_TEXT} !== null`, 'the bar shows');
        assertStrictEquals(
            await page.evaluate<number>(
                `document.querySelectorAll(`
                + `'${BAR} [data-selection-move]').length`,
            ),
            0,
        );
    });
});

Deno.test(
    'two Shift-clicks select a range where nothing is open',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const attribute = 'data-objective-id';
            await page.navigate(
                registryUrl(origin.baseUrl, 'organization'),
            );
            await page.ready('organization');
            await page.waitFor(`[${attribute}] .drag-handle`);
            const order = await page.evaluate<string[]>(
                orderOf(attribute),
            );
            const text = (id: string) =>
                `[${attribute}="${id}"] .objective-text`;
            for (const id of [order[0]!, order[1]!]) {
                const at = await page.center(text(id));
                await page.press(at, SHIFT);
                await page.release(at, SHIFT);
            }
            assertEquals(
                await page.evaluate<string[]>(selectedOf(attribute)),
                order.slice(0, 2),
            );
        });
    },
);

// An objective no project has scored leaves every one
// unready.
async function addObjective(origin: Origin): Promise<void> {
    const id = generateIdentifier();
    const res = await handleRequest(origin.db, apiRequest({
        method: 'POST',
        path: `/organizations/${STARK_ORGANIZATION}/objectives/`,
        token: await adminToken(),
        body: {
            id,
            objective: { position: 99 },
            revisionId: generateIdentifier(),
            revision: {
                objective_id: id,
                name: 'Unscored',
                description: 'd',
                member_id: 'XXZruirZyAOoRpNxaDnpSA',
                at: '2026-05-14T00:00:00.000000Z',
            },
            initialState: 'active',
        },
    }));
    assertStrictEquals(res.status, 201);
}

Deno.test(
    'a project not ready is passed over, and the toast says why',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await addObjective(origin);
            const order = await openList(
                page, origin, 'projects', PROJECT,
            );
            await clickCard(page, PROJECT, order[0]!);
            await clickCard(page, PROJECT, order[3]!, SHIFT);
            await clickBar(page, '[data-selection-action="approve"]');
            await page.click(
                '#list-selection-confirm-dialog'
                + ' [data-selection-confirm]',
            );
            await page.until(
                `[...document.querySelectorAll('.toast')]`
                + `.some(t => /Approved 0 of \\d+ projects?; skipped`
                + `.*no baseline score/s.test(t.textContent))`,
                'the unready project is named',
            );
        });
    },
);

const STAY_MS = 600;
const SUCCESS_TOAST = (text: string) =>
    `[...document.querySelectorAll('.toast')]`
    + `.some(t => t.textContent.includes('${text}'))`;

Deno.test('a bar button keeps the group while it writes', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const order = await openList(page, origin, 'projects', PROJECT);
        await clickCard(page, PROJECT, order[0]!);
        await clickCard(page, PROJECT, order[1]!, SHIFT);
        await clickBar(page, '[data-selection-move="bottom"]');
        await page.until(
            SUCCESS_TOAST('Moved 2 projects'), 'the two have moved',
        );
        assertStrictEquals(
            await page.evaluate<string>(BAR_TEXT),
            '2 projects selected',
        );
    });
});

Deno.test('after a plain arrow a range starts where it is', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const order = await openList(page, origin, 'ideas', IDEA);
        await clickCard(page, IDEA, order[0]!);
        for (const id of order.slice(1, 4)) {
            await page.key('ArrowDown');
            await page.until(
                `document.querySelector('[${IDEA}="${id}"]`
                + `[aria-current="true"]') !== null`,
                'the next idea opens',
            );
        }
        await page.key('ArrowDown', SHIFT);
        assertEquals(
            await page.evaluate<string[]>(selectedOf(IDEA)),
            order.slice(3, 5),
        );
    });
});

Deno.test('pressing a selected card\'s handle moves nothing', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const before = await openList(page, origin, 'projects', PROJECT);
        await clickCard(page, PROJECT, before[0]!);
        await clickCard(page, PROJECT, before[2]!, META);
        await page.click(`[${PROJECT}="${before[2]}"] .drag-handle`);
        await stays(page, SUCCESS_TOAST('Moved'), STAY_MS);
        assert(!await page.evaluate<boolean>(SUCCESS_TOAST('Moved')));
        const after = await openList(page, origin, 'projects', PROJECT);
        assertEquals(after, before);
    });
});

Deno.test('Escape ends a group and leaves an open edit', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const order = await openList(page, origin, 'projects', PROJECT);
        await page.waitFor('#project-edit-btn');
        await page.click('#project-edit-btn');
        await page.waitFor('#project-edit-description');
        await clickCard(page, PROJECT, order[1]!, SHIFT);
        await page.until(`${BAR_TEXT} !== null`, 'the bar shows');
        await page.key('Escape');
        await page.until(`${BAR_TEXT} === null`, 'the bar goes');
        assert(await page.evaluate<boolean>(
            `!!document.querySelector('#project-edit-description')`,
        ));
    });
});

Deno.test('a drag waits while a group is still saving', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const order = await openList(page, origin, 'projects', PROJECT);
        await clickCard(page, PROJECT, order[0]!);
        await clickCard(page, PROJECT, order[1]!, SHIFT);
        await withHeldRequests(
            page, '*/projects/*',
            (request) => request.method !== 'GET',
            async (hold) => {
                await clickBar(page, '[data-selection-move="bottom"]');
                const first = await hold.next();
                await page.drag(
                    await page.center(
                        `[${PROJECT}="${order[0]}"] .drag-handle`,
                    ),
                    await page.center(
                        `[${PROJECT}="${order[3]}"] .drag-handle`,
                    ),
                );
                await stays(page, '1', STAY_MS);
                assertStrictEquals(hold.heldCount(), 0);
                await hold.release(first);
                await hold.release(await hold.next());
            },
        );
    });
});
