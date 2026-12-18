import { assert, assertStrictEquals } from '@std/assert';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import {
    SEED_INSTANCE_ID,
    SEED_RECORD_TYPE_ID,
    mockWorkOrderInstances,
} from '../../api/mock-data/seed-message-pairs.ts';
import {
    getRecord,
    postRecordChange,
    postRecordStateChange,
} from '../../client/index.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';
import { inPageContext } from '../in-page-facade.ts';
import {
    adminToken,
    countNavigations,
    navigationsCounted,
    rewriteBehind,
    stays,
    useBrowser,
    withAdminPage,
    withHeldRequests,
    writeBehindPages,
    type Origin,
    type Page,
    type PausedRequest,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { RING_FOLD_MS } from '../../client/notification-keeper.ts';

const browser = useBrowser();
// Time enough for a read or a repaint that should not come.
const HELD_MS = 400;
const SECOND_NAME = 'Zebra Intake';
const PANEL_NAME = `document.querySelector(`
    + `'#record-panel h2')?.textContent.trim()`;
const ATTRIBUTE_ROWS = `document.querySelectorAll(`
    + `'.record-attribute-edit-row').length`;

function card(id: string): string {
    return `[data-record-card="${id}"]`;
}

function addressId(page: Page): Promise<string | null> {
    return page.evaluate<string | null>(
        `new URLSearchParams(location.search).get('id')`,
    );
}

// A second record after the seeded one, so there is
// somewhere else to go.
async function secondRecord(origin: Origin): Promise<string> {
    const id = generateIdentifier();
    await postRecordChange(
        inPageContext(origin.db, await adminToken()), id, {
            kind: 'create',
            record: {
                name: SECOND_NAME,
                description: 'A second shape',
                position: 1_000_000,
            },
            attributes: [],
            initialState: 'active',
        },
    );
    return id;
}

async function openRecords(
    page: Page, origin: Origin, query = '',
): Promise<void> {
    await page.navigate(
        registryUrl(origin.baseUrl, 'records', query),
    );
    await page.ready('records');
    await page.until(
        `${PANEL_NAME} !== undefined`, 'a record in the panel',
    );
}

async function untilPanelNames(
    page: Page, name: string,
): Promise<void> {
    await page.until(
        `${PANEL_NAME} === ${JSON.stringify(name)}`,
        'the panel holds ' + name,
    );
}

Deno.test(
    'the records page opens the first record beside the list',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await secondRecord(origin);
            await openRecords(page, origin);
            await untilPanelNames(page, 'Customer Profile');
            assert(await page.evaluate<boolean>(
                `document.querySelector(${
                    JSON.stringify(card(SEED_RECORD_TYPE_ID))
                }).getAttribute('aria-current') === 'true'`,
            ));
        });
    },
);

Deno.test(
    'picking a record fills the panel and names it in the'
    + ' address',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const second = await secondRecord(origin);
            await openRecords(page, origin);
            await page.click(card(second));
            await untilPanelNames(page, SECOND_NAME);
            assertStrictEquals(await addressId(page), second);
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll(`
                    + `'[data-record-card][aria-current]')`
                    + `.length`,
                ),
                1,
            );
            assert(await page.evaluate<boolean>(
                `location.pathname`
                + `.endsWith('/records/index.html')`,
            ));
            await openRecords(page, origin, 'id=' + second);
            await untilPanelNames(page, SECOND_NAME);
        });
    },
);

Deno.test('an open record form keeps its record', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const second = await secondRecord(origin);
        await openRecords(page, origin);
        await page.click('#record-edit-btn');
        await page.waitFor('#record-edit-name');
        await page.click(card(second));
        await page.until(
            `[...document.querySelectorAll('.toast')]`
            + `.some(t => t.textContent.includes(`
            + `'Save or cancel your changes first'))`,
            'the notice',
        );
        assertStrictEquals(
            await page.evaluate<string>(
                `document.getElementById(`
                + `'record-edit-name').value`,
            ),
            'Customer Profile',
        );
    });
});

// The panel binds its events once: after several records,
// one press still does one thing.
Deno.test(
    'after switching records one press adds one attribute',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const second = await secondRecord(origin);
            await openRecords(page, origin);
            await page.click(card(second));
            await untilPanelNames(page, SECOND_NAME);
            await page.click(card(SEED_RECORD_TYPE_ID));
            await untilPanelNames(page, 'Customer Profile');
            await page.click('#record-edit-btn');
            await page.waitFor('#record-pending-attribute-name');
            const before = await page.evaluate<number>(
                ATTRIBUTE_ROWS,
            );
            await page.evaluate(
                `(() => { const i = document.getElementById(`
                + `'record-pending-attribute-name');`
                + ` i.value = 'Region';`
                + ` i.dispatchEvent(new Event('input',`
                + ` { bubbles: true }));`
                + ` document.getElementById(`
                + `'record-add-attribute-btn').click(); })()`,
            );
            assertStrictEquals(
                await page.evaluate<number>(ATTRIBUTE_ROWS),
                before + 1,
            );
        });
    },
);

Deno.test(
    'the record heading stays while the panel scrolls',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(1280, 500, false);
            await openRecords(page, origin);
            const headTop = `document.querySelector(`
                + `'.list-detail-head')`
                + `.getBoundingClientRect().top`;
            await page.evaluate(
                `document.getElementById('record-panel')`
                + `.scrollTop = 40`,
            );
            const held = await page.evaluate<number>(headTop);
            await page.evaluate(
                `document.getElementById('record-panel')`
                + `.scrollTop = 400`,
            );
            assert(await page.evaluate<boolean>(
                `document.getElementById('record-panel')`
                + `.scrollTop > 40`,
            ));
            assertStrictEquals(
                await page.evaluate<number>(headTop), held,
            );
        });
    },
);

for (const width of [1024, 900, 320]) {
    Deno.test(
        `the records page fits a ${width}px viewport`,
        async () => {
            await withAdminPage(
                browser.get(),
                async (page, origin) => {
                    // Desktop emulation at every width, as the
                    // workbox width test explains.
                    await page.setViewport(width, 800, false);
                    await openRecords(page, origin);
                    const overflow = `Math.max(`
                        + `document.documentElement.scrollWidth`
                        + ` - innerWidth, (() => { const p =`
                        + ` document.getElementById(`
                        + `'record-panel'); return p.scrollWidth`
                        + ` - p.clientWidth; })())`;
                    assert(
                        await page.evaluate<number>(overflow)
                            <= 0,
                        'reading overflows',
                    );
                    await page.evaluate(
                        `document.getElementById(`
                        + `'record-edit-btn').click()`,
                    );
                    await page.waitFor('#record-edit-name');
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

Deno.test('creating a record opens it', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(
            registryUrl(origin.baseUrl, 'record-create'),
        );
        await page.ready('record-create');
        await page.evaluate(
            `document.getElementById('record-create-name')`
            + `.value = 'Fresh Shape'`,
        );
        await page.click('#record-create-submit');
        await page.until(
            `location.pathname`
            + `.endsWith('/records/index.html')`,
            'the records page',
        );
        await page.ready('records');
        await untilPanelNames(page, 'Fresh Shape');
    });
});

function cardFocused(id: string): string {
    return `document.activeElement?.closest(`
        + `'[data-record-card]')`
        + `?.dataset.recordCard === ${JSON.stringify(id)}`;
}

Deno.test('the arrow keys walk the cards and open them',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const second = await secondRecord(origin);
        await openRecords(page, origin);
        await page.click(card(SEED_RECORD_TYPE_ID));
        await page.key('ArrowDown');
        await untilPanelNames(page, SECOND_NAME);
        assert(await page.evaluate<boolean>(cardFocused(second)));
        assertStrictEquals(await addressId(page), second);
        // The last card is where down stops.
        await page.key('ArrowDown');
        assert(await page.evaluate<boolean>(cardFocused(second)));
        await page.key('ArrowUp');
        await untilPanelNames(page, 'Customer Profile');
    });
});

Deno.test('the arrow keys leave an open form alone', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const second = await secondRecord(origin);
        await openRecords(page, origin);
        await page.click('#record-edit-btn');
        await page.waitFor('#record-edit-name');
        await page.evaluate(
            `document.querySelector('${card(SEED_RECORD_TYPE_ID)}`
            + ` a[href]').focus()`,
        );
        await page.key('ArrowDown');
        assert(await page.evaluate<boolean>(cardFocused(second)));
        assert(await page.evaluate<boolean>(
            `document.getElementById('record-edit-name')`
            + ` !== null`,
        ));
    });
});

async function untilToast(page: Page, text: string): Promise<void> {
    await page.until(
        `[...document.querySelectorAll('.toast')]`
        + `.some(t => t.textContent.includes(`
        + `${JSON.stringify(text)}))`,
        'the toast ' + text,
    );
}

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

Deno.test('saving in the panel renames the card', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openRecords(page, origin);
        await press(page, '#record-edit-btn');
        await page.waitFor('#record-edit-name');
        await type(page, '#record-edit-name', 'Client Profile');
        await press(page, '#record-save-btn');
        await untilToast(page, 'Record saved');
        await untilPanelNames(page, 'Client Profile');
        await page.until(
            `document.querySelector('${card(SEED_RECORD_TYPE_ID)}`
            + ` a[href]')?.textContent.trim()`
            + ` === 'Client Profile'`,
            'the card renamed',
        );
    });
});

// A row the seed did not make: the one a test saves.
const NEW_ROW = '.record-instance-row' + [
    SEED_INSTANCE_ID,
    ...mockWorkOrderInstances.map((row) => row.instance_id),
].map((id) => `:not([data-instance-id="${id}"])`).join('');

Deno.test('an instance is saved and deleted in the panel',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openRecords(page, origin);
        await press(page, '#record-new-instance-btn');
        await page.waitFor('#record-instance-save-btn');
        await type(
            page, 'input[data-action="instance-field-value"]',
            'Typed value',
        );
        await press(page, '#record-instance-save-btn');
        await untilToast(page, 'Instance saved');
        await page.waitFor(NEW_ROW);
        await press(
            page,
            NEW_ROW + ' [data-dialog-open='
            + '"confirm-delete-instance"]',
        );
        await press(
            page, '[data-action="confirm-delete-instance"]',
        );
        await untilToast(page, 'Instance deleted');
        await page.until(
            `document.querySelector(${JSON.stringify(NEW_ROW)})`
            + ` === null`,
            'the row gone',
        );
    });
});

Deno.test('a record is archived from the panel', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const second = await secondRecord(origin);
        await openRecords(page, origin, 'id=' + second);
        await untilPanelNames(page, SECOND_NAME);
        await press(page, '#record-archive-btn');
        await press(page, '[data-action="confirm-archive"]');
        await untilToast(page, 'Record archived');
        await page.until(
            `document.querySelector('#record-archive-btn')`
            + ` === null`
            + ` && document.querySelector(`
            + `'.list-detail-head .badge')`
            + `?.textContent.trim() === 'Archived'`,
            'the panel reads Archived',
        );
    });
});

const PRESSED_CHIPS = `[...document.querySelectorAll(`
    + `'#status-badges [aria-pressed="true"]')]`
    + `.map(b => b.dataset.state).join()`;
const LISTED_CARDS = `[...document.querySelectorAll(`
    + `'[data-record-card]')]`
    + `.map(c => c.dataset.recordCard).join()`;

async function untilChips(
    page: Page, pressed: string, cards: readonly string[],
): Promise<void> {
    await page.until(
        `${PRESSED_CHIPS} === ${JSON.stringify(pressed)}`
        + ` && ${LISTED_CARDS} === ${
            JSON.stringify(cards.join())
        }`,
        `pressed [${pressed}] listing ${cards.join()}`,
    );
}

Deno.test(
    'the Active and Archived chips each switch on their own'
    + ' (R15)',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const archived = await secondRecord(origin);
            const ctx = inPageContext(origin.db, await adminToken());
            await postRecordStateChange(
                ctx, await getRecord(ctx, archived), 'archived',
            );
            await openRecords(page, origin);
            const active = '#status-badges [data-state="active"]';
            const shelved = '#status-badges [data-state="archived"]';
            const both = [SEED_RECORD_TYPE_ID, archived];
            await untilChips(page, '', both);
            await page.click(active);
            await untilChips(page, 'active', [SEED_RECORD_TYPE_ID]);
            await page.click(shelved);
            await untilChips(page, 'active,archived', both);
            await page.click(active);
            await untilChips(page, 'archived', [archived]);
            await page.click(shelved);
            await untilChips(page, '', both);
        });
    },
);

const CARD_ORDER = `[...document.querySelectorAll(`
    + `'[data-record-card]')]`
    + `.map(c => c.dataset.recordCard).join()`;

// A handle's arrows reorder, as
// tests/browser/list-reorder.test.ts pins for projects;
// they are not the walk.
Deno.test(
    'the arrow keys on a reorder handle move its card and'
    + ' open nothing',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const second = await secondRecord(origin);
            await openRecords(page, origin);
            await page.evaluate(
                `document.querySelector(`
                + `'${card(SEED_RECORD_TYPE_ID)} .drag-handle')`
                + `.focus()`,
            );
            await page.key('ArrowDown');
            await page.until(
                `${CARD_ORDER} === ${JSON.stringify(
                    [second, SEED_RECORD_TYPE_ID].join(),
                )}`,
                'the card moved down',
            );
            assertStrictEquals(await addressId(page), null);
            await untilPanelNames(page, 'Customer Profile');
        });
    },
);

const ERROR_TOASTS = `document.querySelectorAll(`
    + `'.toast-error').length`;
const STAY_MS = 600;

function isInstanceRequest(request: PausedRequest): boolean {
    return request.url.includes('/instances/');
}

// The create answers while the record picked after it is
// still being read: it has no form left to open, and
// nothing has failed.
Deno.test(
    'picking a record while an instance is created reports'
    + ' no failure',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const second = await secondRecord(origin);
            await openRecords(page, origin);
            await withHeldRequests(
                page, '*/instances/*', isInstanceRequest,
                async (hold) => {
                    await press(page, '#record-new-instance-btn');
                    const create = await hold.next();
                    await press(page, card(second));
                    const read = await hold.next();
                    await hold.release(create);
                    await stays(page, ERROR_TOASTS, STAY_MS);
                    await hold.release(read);
                    await untilPanelNames(page, SECOND_NAME);
                },
            );
            assertStrictEquals(
                await page.evaluate<number>(ERROR_TOASTS), 0,
            );
        });
    },
);

function width(selector: string): string {
    return `document.querySelector(${JSON.stringify(selector)})`
        + `.getBoundingClientRect().width`;
}

// With no record there is nothing for a panel to hold.
Deno.test('with no records the empty state takes the page',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const ctx = inPageContext(origin.db, await adminToken());
        await postRecordStateChange(
            ctx, await getRecord(ctx, SEED_RECORD_TYPE_ID),
            'deleted',
        );
        await page.navigate(registryUrl(origin.baseUrl, 'records'));
        await page.ready('records');
        await page.until(
            `document.getElementById('records-list')`
            + `.textContent.includes('No Records Yet')`,
            'the empty state',
        );
        assertStrictEquals(
            await page.evaluate<string>(
                `getComputedStyle(document.getElementById(`
                + `'record-panel')).display`,
            ),
            'none',
        );
        assertStrictEquals(
            await page.evaluate<number>(width('#records-list')),
            await page.evaluate<number>(width('.list-detail')),
        );
    });
});

const INSTANCE_FIELD = 'input[data-action="instance-field-value"]';

Deno.test('an open instance form keeps its record', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const second = await secondRecord(origin);
        await openRecords(page, origin);
        await press(page, '#record-new-instance-btn');
        await page.waitFor('#record-instance-save-btn');
        await type(page, INSTANCE_FIELD, 'Typed value');
        await press(page, card(second));
        await untilToast(page, 'Save or cancel your changes first');
        assertStrictEquals(
            await page.evaluate<string>(
                `document.querySelector(${
                    JSON.stringify(INSTANCE_FIELD)
                }).value`,
            ),
            'Typed value',
        );
        assertStrictEquals(await addressId(page), null);
    });
});

// Where a modified click, which the page leaves to the
// browser, leads.
Deno.test(
    'a card\'s title links to the Records page with its id',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const second = await secondRecord(origin);
            await openRecords(page, origin);
            const link = new URL(await page.evaluate<string>(
                `document.querySelector(`
                + `'${card(second)} a[href]').href`,
            ));
            assert(link.pathname.endsWith('/records/index.html'));
            assertStrictEquals(link.searchParams.get('id'), second);
        });
    },
);

Deno.test(
    'an unknown record id fails in the panel beside the list',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(registryUrl(
                origin.baseUrl, 'records',
                'id=' + generateIdentifier(),
            ));
            await page.ready('records');
            await page.waitFor('#record-panel [data-retry-btn]');
            await page.waitFor(card(SEED_RECORD_TYPE_ID));
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll(`
                    + `'[data-record-card][aria-current]')`
                    + `.length`,
                ),
                0,
            );
        });
    },
);

const PHONE_WIDTH = 375;
const PHONE_HEIGHT = 800;
const PANEL_TOP = `document.getElementById('record-panel')`
    + `.getBoundingClientRect().top`;
// Cards enough to put the panel below a phone's fold.
const FOLD_FILLING_NAMES = [
    'Shape One', 'Shape Two', 'Shape Three', 'Shape Four',
    'Shape Five', 'Shape Six', 'Shape Seven', 'Shape Eight',
];

async function recordNamed(
    origin: Origin, name: string, position: number,
): Promise<string> {
    const id = generateIdentifier();
    await postRecordChange(
        inPageContext(origin.db, await adminToken()), id, {
            kind: 'create',
            record: {
                name, description: 'One more shape', position,
            },
            attributes: [],
            initialState: 'active',
        },
    );
    return id;
}

Deno.test('on a phone picking a card scrolls to its record',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        let last = '';
        for (const [at, name] of FOLD_FILLING_NAMES.entries()) {
            last = await recordNamed(
                origin, name, 1_000_000 + at,
            );
        }
        await page.setViewport(PHONE_WIDTH, PHONE_HEIGHT, true);
        await openRecords(page, origin);
        assert(
            await page.evaluate<boolean>(
                `${PANEL_TOP} >= innerHeight`,
            ),
            'the panel starts below the fold',
        );
        await press(page, card(last));
        await untilPanelNames(page, 'Shape Eight');
        assert(await page.until<boolean>(
            `(() => { const t = ${PANEL_TOP};`
            + ` return t >= 0 && t < innerHeight; })()`,
            'the panel in view',
        ));
    });
});

Deno.test('on a phone the arrow keys move focus only',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const second = await secondRecord(origin);
        await page.setViewport(PHONE_WIDTH, PHONE_HEIGHT, true);
        await openRecords(page, origin);
        await page.evaluate(
            `document.querySelector('${card(SEED_RECORD_TYPE_ID)}`
            + ` a[href]').focus()`,
        );
        await page.key('ArrowDown');
        assert(await page.evaluate<boolean>(cardFocused(second)));
        assertStrictEquals(await addressId(page), null);
        assertStrictEquals(
            await page.evaluate<string>(PANEL_NAME),
            'Customer Profile',
        );
        await page.key('Enter');
        await untilPanelNames(page, SECOND_NAME);
    });
});

// Between md and lg the panel sits under the list, beside
// the sidebar.
const UNDER_WIDTH = 900;
const UNDER_HEIGHT = 600;
// layout.css's .top-header: 4rem at a 16px root.
const TOP_HEADER_PX = 64;

Deno.test('under the list picking a card scrolls to its record',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        let last = '';
        for (const [at, name] of FOLD_FILLING_NAMES.entries()) {
            last = await recordNamed(
                origin, name, 1_000_000 + at,
            );
        }
        await page.setViewport(UNDER_WIDTH, UNDER_HEIGHT, false);
        await openRecords(page, origin);
        assert(
            await page.evaluate<boolean>(
                `${PANEL_TOP} >= innerHeight`,
            ),
            'the panel starts below the fold',
        );
        await press(page, card(last));
        await untilPanelNames(page, 'Shape Eight');
        // In view, and clear of the sticky top header.
        assert(await page.until<boolean>(
            `(() => { const t = ${PANEL_TOP};`
            + ` return t >= ${TOP_HEADER_PX}`
            + ` && t < innerHeight; })()`,
            'the panel in view under the header',
        ));
    });
});

Deno.test('under the list the arrow keys move focus only',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const second = await secondRecord(origin);
        await page.setViewport(UNDER_WIDTH, UNDER_HEIGHT, false);
        await openRecords(page, origin);
        await page.evaluate(
            `document.querySelector('${card(SEED_RECORD_TYPE_ID)}`
            + ` a[href]').focus()`,
        );
        await page.key('ArrowDown');
        assert(await page.evaluate<boolean>(cardFocused(second)));
        assertStrictEquals(await addressId(page), null);
        assertStrictEquals(
            await page.evaluate<string>(PANEL_NAME),
            'Customer Profile',
        );
        await page.key('Enter');
        await untilPanelNames(page, SECOND_NAME);
    });
});

const SM = 640;
const PANEL_WIDTH = width('#record-panel');
const COLUMN_TRACKS = `getComputedStyle(document.querySelector(`
    + `'.list-detail')).gridTemplateColumns.split(' ').length`;
const EDIT_ROW_TRACKS = `getComputedStyle(document.querySelector(`
    + `'.record-attribute-edit-row')).gridTemplateColumns`
    + `.split(' ').length`;
const STACKED_TRACKS = 2;
const ONE_ROW_TRACKS = 5;

async function editWithSidebarCollapsed(
    page: Page, origin: Origin, viewportWidth: number,
): Promise<void> {
    await page.setViewport(viewportWidth, 800, false);
    await openRecords(page, origin);
    await page.click('#sidebar-toggle');
    await page.until(
        `document.documentElement.classList`
        + `.contains('sidebar-collapsed')`,
        'the sidebar collapsed',
    );
    await press(page, '#record-edit-btn');
    await page.waitFor('.record-attribute-edit-row');
}

Deno.test(
    'an attribute\'s editor stacks in a narrow panel beside'
    + ' the list',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await editWithSidebarCollapsed(page, origin, 1152);
            await page.until(
                `${PANEL_WIDTH} < ${SM}`, 'a panel under sm',
            );
            assertStrictEquals(
                await page.evaluate<number>(COLUMN_TRACKS), 2,
            );
            assertStrictEquals(
                await page.evaluate<number>(EDIT_ROW_TRACKS),
                STACKED_TRACKS,
            );
        });
    },
);

Deno.test('an attribute\'s editor stacks on a phone', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(PHONE_WIDTH, PHONE_HEIGHT, true);
        await openRecords(page, origin);
        await press(page, '#record-edit-btn');
        await page.waitFor('.record-attribute-edit-row');
        assertStrictEquals(
            await page.evaluate<number>(EDIT_ROW_TRACKS),
            STACKED_TRACKS,
        );
    });
});

Deno.test(
    'an attribute\'s editor keeps one row in a wide panel',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await editWithSidebarCollapsed(page, origin, 1440);
            await page.until(
                `${PANEL_WIDTH} >= ${SM}`, 'a panel of sm or more',
            );
            assertStrictEquals(
                await page.evaluate<number>(EDIT_ROW_TRACKS),
                ONE_ROW_TRACKS,
            );
        });
    },
);

Deno.test(
    'with the sidebar open an attribute\'s editor stacks in a'
    + ' wide panel',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(1440, 800, false);
            await openRecords(page, origin);
            await press(page, '#record-edit-btn');
            await page.waitFor('.record-attribute-edit-row');
            await page.until(
                `${PANEL_WIDTH} >= ${SM}`, 'a panel of sm or more',
            );
            assertStrictEquals(
                await page.evaluate<number>(EDIT_ROW_TRACKS),
                STACKED_TRACKS,
            );
        });
    },
);

const FOCUS_ON_PANEL = `document.activeElement`
    + ` === document.getElementById('record-panel')`;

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
            await openRecords(page, origin);
            // Edit gives way to the form, and Cancel to Edit.
            await pressFocused(page, 'record-edit-btn');
            await page.waitFor('#record-edit-name');
            assert(
                await page.evaluate<boolean>(FOCUS_ON_PANEL),
                'after Edit',
            );
            await pressFocused(page, 'record-cancel-btn');
            await page.waitFor('#record-edit-btn');
            assert(
                await page.evaluate<boolean>(FOCUS_ON_PANEL),
                'after Cancel',
            );
            // Another tab's write reads the open item again.
            await page.evaluate(
                `(() => { const b = document.getElementById(`
                + `'record-edit-btn'); b.focus();`
                + ` b.dataset.painted = 'before'; })()`,
            );
            await writeBehindPages(origin);
            await page.until(
                `(() => { const b = document.getElementById(`
                + `'record-edit-btn'); return b !== null`
                + ` && b.dataset.painted === undefined; })()`,
                'the panel repainted',
            );
            assertStrictEquals(
                await page.evaluate<string>(
                    'document.activeElement.id',
                ),
                'record-edit-btn',
                'after the bell',
            );
        });
    },
);

Deno.test('a list repaint keeps focus on its card', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const second = await secondRecord(origin);
        await openRecords(page, origin);
        await page.evaluate(
            `document.querySelector('[data-record-card="${second}"]`
            + ` a[href]').focus();`
            + `document.querySelector('[data-record-card]')`
            + `.dataset.painted = 'before'`,
        );
        await writeBehindPages(origin);
        await page.until(
            `document.querySelector(`
            + `'[data-record-card][data-painted]') === null`,
            'the list repainted',
        );
        assert(await page.evaluate<boolean>(cardFocused(second)));
    });
});

Deno.test('the open record loads under its panel\'s name',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'records'));
        await page.ready('records');
        assertStrictEquals(
            await page.evaluate<number>(
                `performance.getEntriesByName(`
                + `'fetch:record-panel-content', 'measure').length`,
            ),
            1,
        );
    });
});

const PANEL_RETRY = '#record-panel [data-retry-btn]';

// A record deleted behind the page reads as gone in its
// panel, as a first load of it would, and the rings after
// it say nothing more.
Deno.test('a ring after the open record is deleted shows it gone',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const id = await secondRecord(origin);
        await openRecords(page, origin, 'id=' + id);
        await untilPanelNames(page, SECOND_NAME);
        const ctx = inPageContext(origin.db, await adminToken());
        await postRecordStateChange(
            ctx, await getRecord(ctx, id), 'deleted',
        );
        await page.waitFor(PANEL_RETRY);
        assertStrictEquals(
            await page.evaluate<number>(ERROR_TOASTS), 0,
            'error toasts',
        );
        await postRecordChange(ctx, generateIdentifier(), {
            kind: 'create',
            record: {
                name: 'A third shape',
                description: 'Rings the page again',
                position: 2_000_000,
            },
            attributes: [],
            initialState: 'active',
        });
        await stays(page, ERROR_TOASTS, RING_FOLD_MS + STAY_MS);
        assert(
            await page.evaluate<boolean>(
                `document.querySelector(${
                    JSON.stringify(PANEL_RETRY)
                }) !== null`,
            ),
            'the record still reads as gone',
        );
    });
});

Deno.test('a reload keeps the record\'s shown tab', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openRecords(page, origin);
        const tab = '[data-tab="record-instances"]';
        await page.waitFor(`#record-panel ${tab}`);
        await page.click(`#record-panel ${tab}`);
        await page.evaluate(
            `document.querySelector('#record-panel .tab-panel')`
            + `.dataset.before = 'true'`,
        );
        await writeBehindPages(origin);
        await page.until(
            `document.querySelector('#record-panel .tab-panel')`
            + ` !== null && !document.querySelector(`
            + `'#record-panel [data-before]')`,
            'the panel read again',
        );
        assert(await page.evaluate<boolean>(
            `document.querySelector('#record-panel ${tab}')`
            + `.classList.contains('active')`,
        ));
    });
});

const RENAMED = 'Renamed Behind';
const FIRST_PATH = `organizations/${STARK_ORGANIZATION}`
    + `/record-types/${SEED_RECORD_TYPE_ID}`;

// Another person's rename of the open record, once the list
// has shown it.
async function renameBehind(
    page: Page, origin: Origin,
): Promise<void> {
    await rewriteBehind(origin, FIRST_PATH, { name: RENAMED });
    await page.until(
        `document.querySelector('${card(SEED_RECORD_TYPE_ID)}')`
        + `.textContent.includes(${JSON.stringify(RENAMED)})`,
        'the card renamed',
    );
}

Deno.test(
    'a repaint keeps the record where it is scrolled',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(1280, 600, false);
            await openRecords(page, origin);
            const at = `document.querySelector(`
                + `'#record-panel .list-detail-body').scrollTop`;
            await page.evaluate(`void (${at} = 120)`);
            assertStrictEquals(await page.evaluate<number>(at), 120);
            await renameBehind(page, origin);
            await untilPanelNames(page, RENAMED);
            assertStrictEquals(await page.evaluate<number>(at), 120);
        });
    },
);

// One ring is one read of the open record, held until the
// form closes.
const RECORD_READS = `performance.getEntriesByType('resource')`
    + `.filter(e => new URL(e.name).pathname.endsWith(`
    + `'/record-types/${SEED_RECORD_TYPE_ID}')).length`;

async function cancelReadsAgain(
    page: Page, origin: Origin,
    form: {
        readonly open: () => Promise<unknown>;
        readonly field: string;
        readonly cancel: string;
    },
): Promise<void> {
    await form.open();
    await page.waitFor(form.field);
    await page.evaluate('performance.clearResourceTimings()');
    await renameBehind(page, origin);
    await stays(page, RECORD_READS, HELD_MS);
    assertStrictEquals(await page.evaluate<number>(RECORD_READS), 0);
    await page.evaluate(
        `document.querySelector('${form.cancel}').click()`,
    );
    await untilPanelNames(page, RENAMED);
    await stays(page, RECORD_READS, HELD_MS);
    assertStrictEquals(await page.evaluate<number>(RECORD_READS), 1);
}

Deno.test(
    'Cancel reads the record another person saved meanwhile',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openRecords(page, origin);
            await cancelReadsAgain(page, origin, {
                open: () => page.evaluate(
                    `document.getElementById('record-edit-btn')`
                    + `.click()`,
                ),
                field: '#record-edit-name',
                cancel: '#record-cancel-btn',
            });
        });
    },
);

Deno.test(
    'Cancel on an instance reads the record another person saved',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openRecords(
                page, origin, 'id=' + SEED_RECORD_TYPE_ID
                    + '&instance=' + SEED_INSTANCE_ID,
            );
            const edit = `[data-action="edit-instance"]`
                + `[data-instance-id="${SEED_INSTANCE_ID}"]`;
            await page.waitFor(edit);
            await cancelReadsAgain(page, origin, {
                open: () => page.evaluate(
                    `document.querySelector('${edit}').click()`,
                ),
                field: '#record-instance-cancel-btn',
                cancel: '#record-instance-cancel-btn',
            });
        });
    },
);

Deno.test('one ring reads the open record once', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openRecords(page, origin);
        await page.evaluate('performance.clearResourceTimings()');
        await renameBehind(page, origin);
        await untilPanelNames(page, RENAMED);
        await stays(page, RECORD_READS, HELD_MS);
        assertStrictEquals(
            await page.evaluate<number>(RECORD_READS), 1,
        );
    });
});

Deno.test('after Try Again one click on New Record acts once',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await withHeldRequests(
            page, '*/api/*',
            (request) => request.method === 'GET'
                && request.url.endsWith('/record-types/'),
            async (hold) => {
                await page.navigate(
                    registryUrl(origin.baseUrl, 'records'),
                );
                await hold.answer(await hold.next(), 500);
                await page.waitFor('#records-list [data-retry-btn]');
                hold.stopHolding();
                await hold.releaseHeld();
                await page.evaluate(
                    `document.querySelector(`
                    + `'#records-list [data-retry-btn]').click()`,
                );
                await page.waitFor('[data-record-card]');
            },
        );
        await countNavigations(page);
        await page.evaluate(
            `document.getElementById('create-record-btn').click()`,
        );
        await page.ready('record-create');
        assertStrictEquals(await navigationsCounted(page), '1');
    });
});
