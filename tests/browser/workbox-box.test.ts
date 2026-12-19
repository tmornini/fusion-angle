import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import { buildMembers } from '../../api/mock-data/members.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import { SEED_RECORD_TYPE_ID } from
    '../../api/mock-data/seed-message-pairs.ts';
import {
    deleteWorkOrderClaim,
    getRecordInstance,
    getWorkOrders,
    isClaimedAndUnlapsed,
    patchRecordInstance,
    postWorkOrderTransition,
    putWorkOrderClaim,
    type RequestContext,
    type WorkOrder,
} from '../../client/index.ts';
import { createWorkOrderFromFlow } from
    '../../web-app/app/work-order-creation.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';
import { inPageContext } from '../in-page-facade.ts';
import { organizationToken } from '../token-fixtures.ts';
import { TEST_COMMIT } from '../fixtures/running-commit.ts';
import {
    ADMIN_EMAIL,
    SHIFT,
    adminToken,
    signIn,
    startOrigin,
    stays,
    useBrowser,
    withAdminPage,
    withHeldRequests,
    withTimeout,
    writeBehindPages,
    type Origin,
    type Page,
    type RequestHold,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';

const browser = useBrowser();

// A seeded Customer Onboarding work order at Data Capture,
// available to the admin; its submit edge leaves the node.
const DATA_CAPTURE = 'gButmqAicxcpsNuiTYQNKA';
const SUBMIT_EDGE_ID = 'JZJrLAteZStrqAvzZiamtA';
const ONBOARDING_FLOW_ID = 'esKujtyQFYUJaVSXWwavzA';
const COMPANY_NAME_ID = 'CPJmMPXRaBIiNdGBofUPVg';
const CONTACT_EMAIL_ID = 'oeqelDVElwxHYWkWRVTCYw';
// Marcus Johnson, the member besides the organization
// admin whom Data Capture lists.
const DATA_CAPTURE_MEMBER_EMAIL = seedAddress('marcus.johnson');
const PHONE_WIDTH = 375;
const PHONE_HEIGHT = 800;
const BULK_CLAIM =
    '.list-selection-bar [data-selection-action="claim"]';

function memberOf(email: string): { id: string; name: string } {
    const member = buildMembers().find((m) => m.email === email);
    assert(member !== undefined, email);
    return { id: member.id, name: member.name };
}

async function adminContext(
    origin: Origin,
): Promise<RequestContext> {
    return inPageContext(origin.db, await adminToken());
}

// Marcus's page: a plain member's.
async function withMemberPage(
    fn: (page: Page, origin: Origin) => Promise<void>,
): Promise<void> {
    await withTimeout((async () => {
        const origin = await startOrigin({ commit: TEST_COMMIT });
        try {
            const page = await browser.get().newPage();
            try {
                await signIn(page, origin, DATA_CAPTURE_MEMBER_EMAIL);
                await fn(page, origin);
            } finally {
                await browser.get().disposeContext(page.contextId);
            }
        } finally {
            await origin.close();
        }
    })(), 'withMemberPage');
}

async function workOrderOf(
    ctx: RequestContext,
    workOrderId: string,
): Promise<WorkOrder> {
    const found = (await getWorkOrders(ctx)).find(
        (wo) => wo.id === workOrderId,
    );
    assert(found !== undefined, workOrderId);
    return found;
}

// Through the API: a work order whose head names a node its
// own flow graph does not hold. No gate refuses the move
// (TODO.md, "The work-order gates check no node and no
// edge"): its submit goes along an edge added to this
// test's copy of the graph, to a node that does not exist.
async function unplacedWorkOrder(
    ctx: RequestContext,
): Promise<string> {
    const workOrderId = generateIdentifier();
    await createWorkOrderFromFlow(ctx, {
        workOrderId,
        flowLinkId: generateIdentifier(),
        flowId: ONBOARDING_FLOW_ID,
    });
    const created = await workOrderOf(ctx, workOrderId);
    assert(
        created.instanceId !== undefined
        && created.recordTypeId !== undefined,
    );
    const instance = await getRecordInstance(
        ctx, created.recordTypeId, created.instanceId,
    );
    const submit = created.flowGraph.edges.find(
        (e) => e.id === SUBMIT_EDGE_ID,
    );
    assert(submit !== undefined);
    const nowhere = {
        ...submit,
        id: generateIdentifier(),
        toNodeId: generateIdentifier(),
    };
    await postWorkOrderTransition(ctx, {
        workOrder: {
            ...created,
            flowGraph: {
                ...created.flowGraph,
                edges: [...created.flowGraph.edges, nowhere],
            },
        },
        edgeId: nowhere.id,
        values: {
            [COMPANY_NAME_ID]: 'Acme Corp',
            [CONTACT_EMAIL_ID]: 'ops@acme.example',
        },
        instance: instance.message,
    });
    return workOrderId;
}

function cardSelector(id: string): string {
    return `[data-work-order-card="${id}"]`;
}

function addressId(page: Page): Promise<string | null> {
    return page.evaluate<string | null>(
        `new URLSearchParams(location.search).get('id')`,
    );
}

async function openWorkbox(
    page: Page, origin: Origin,
): Promise<void> {
    await page.navigate(registryUrl(origin.baseUrl, 'workbox'));
    await page.ready('workbox');
    await page.until(
        `document.querySelectorAll(`
        + `'#available-list [data-work-order-card]')`
        + `.length > 0`,
        'available cards',
    );
    // The step times read every history once; holds on a
    // versions GET wait until they have.
    await page.until(
        `document.querySelector('[data-step-times="known"]')`
        + ` !== null`,
        'the step times',
    );
}

async function untilBoxHolds(
    page: Page, id: string,
): Promise<void> {
    await page.until(
        `document.querySelector(`
        + `'#work-order-box #work-order-header .badge-neutral')`
        + `?.textContent.includes(${JSON.stringify(id)})`,
        'the box holds ' + id,
    );
}

// A long list puts most rows below the fold: scroll the row
// into view, click it, and wait for the box to hold it.
async function openRow(page: Page, id: string): Promise<void> {
    const selector = JSON.stringify(cardSelector(id));
    await page.evaluate(
        `document.querySelector(${selector})`
        + `.scrollIntoView({ block: 'center' })`,
    );
    await page.click(cardSelector(id));
    await untilBoxHolds(page, id);
}

function claimOffers(action: 'claim' | 'release'): string {
    return `document.getElementById('work-order-claim-btn')`
        + `?.dataset.claim === '${action}'`;
}

function submitDisabled(disabled: boolean): string {
    return `document.querySelector(`
        + `'[data-edge-id="${SUBMIT_EDGE_ID}"]')`
        + `?.disabled === ${disabled}`;
}

Deno.test(
    'opening a row fills the box, marks the row, and sets'
    + ' the id',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            assert(await page.until<boolean>(
                `document.querySelector(${
                    JSON.stringify(cardSelector(DATA_CAPTURE))
                })?.getAttribute('aria-current') === 'true'`,
                'the open row marked',
            ));
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll(`
                    + `'[data-work-order-card][aria-current]')`
                    + `.length`,
                ),
                1,
            );
            assertStrictEquals(
                await addressId(page), DATA_CAPTURE,
            );
            assert(await page.evaluate<boolean>(
                `location.pathname`
                + `.endsWith('/workbox/index.html')`,
            ));
            assert(await page.evaluate<boolean>(
                claimOffers('claim'),
            ));
            // Opening inspects: it never claims.
            const opened = await workOrderOf(ctx, DATA_CAPTURE);
            assert(!isClaimedAndUnlapsed(opened.claim));
        });
    },
);

const FIRST_ROW = `document.querySelector(`
    + `'#work-order-lists [data-work-order-card]')`
    + `?.dataset.workOrderCard`;

const OPEN_ROWS = `[...document.querySelectorAll(`
    + `'[data-work-order-card][aria-current]')]`
    + `.map(c => c.dataset.workOrderCard)`;

const NOTHING_OPEN = `document.getElementById('work-order-box')`
    + `.textContent.includes('No work order is open')`;

function search(page: Page, text: string): Promise<unknown> {
    return page.evaluate(
        `(() => { const box = document.getElementById(`
        + `'workbox-search');`
        + ` box.value = ${JSON.stringify(text)};`
        + ` box.dispatchEvent(new Event('input',`
        + ` { bubbles: true })); })()`,
    );
}

async function untilRows(page: Page, count: number): Promise<void> {
    await page.until(
        `document.querySelectorAll(`
        + `'#work-order-lists [data-work-order-card]')`
        + `.length === ${count}`,
        `${count} rows drawn`,
    );
}

async function pressClaimedByMe(page: Page): Promise<void> {
    await page.click('[data-workbox-pill="claimed"]');
    await page.until(
        `document.querySelector(`
        + `'[data-workbox-pill="claimed"]')`
        + `?.getAttribute('aria-pressed') === 'true'`,
        'Claimed by Me pressed',
    );
}

Deno.test(
    'arriving opens the first row and leaves the address',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openWorkbox(page, origin);
            const first = await page.evaluate<string>(FIRST_ROW);
            await untilBoxHolds(page, first);
            assertEquals(
                await page.evaluate<string[]>(OPEN_ROWS), [first],
            );
            assertStrictEquals(await addressId(page), null);
        });
    },
);

Deno.test(
    'a pill that takes the open row opens the first one'
    + ' drawn',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            await putWorkOrderClaim(
                ctx, await workOrderOf(ctx, DATA_CAPTURE),
            );
            await openWorkbox(page, origin);
            const other = await page.evaluate<string>(
                `document.querySelector(`
                + `'#available-list [data-work-order-card]')`
                + `.dataset.workOrderCard`,
            );
            await openRow(page, other);
            await pressClaimedByMe(page);
            await untilBoxHolds(page, DATA_CAPTURE);
            assertEquals(
                await page.evaluate<string[]>(OPEN_ROWS),
                [DATA_CAPTURE],
            );
            assertStrictEquals(await addressId(page), null);
        });
    },
);

Deno.test(
    'a search with no match empties the box until a row is'
    + ' back',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openWorkbox(page, origin);
            const first = await page.evaluate<string>(FIRST_ROW);
            await search(page, 'no such work order');
            await page.until(NOTHING_OPEN, 'the empty box');
            await search(page, '');
            await untilBoxHolds(page, first);
        });
    },
);

Deno.test(
    'typed values keep their work order through a search',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            await putWorkOrderClaim(
                ctx, await workOrderOf(ctx, DATA_CAPTURE),
            );
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            const input = `document.querySelector(`
                + `'[data-attribute-id="${COMPANY_NAME_ID}"]')`;
            await page.until(
                `${input}?.disabled === false`, 'the field',
            );
            await page.evaluate(`${input}.value = 'Typed Co'`);
            await search(page, 'no such work order');
            await untilRows(page, 0);
            await untilBoxHolds(page, DATA_CAPTURE);
            assertStrictEquals(
                await page.evaluate<string>(`${input}.value`),
                'Typed Co',
            );
        });
    },
);

Deno.test(
    'releasing under Claimed by Me opens the next claim',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            await openWorkbox(page, origin);
            const rows = await page.evaluate<string[]>(
                `[...document.querySelectorAll(`
                + `'#available-list [data-work-order-card]')]`
                + `.slice(0, 2)`
                + `.map(c => c.dataset.workOrderCard)`,
            );
            for (const id of rows) {
                await putWorkOrderClaim(
                    ctx, await workOrderOf(ctx, id),
                );
            }
            await openWorkbox(page, origin);
            await pressClaimedByMe(page);
            await untilRows(page, 2);
            const [released, next] = await page.evaluate<
                [string, string]
            >(FIRST_ROWS);
            await openRow(page, released);
            await page.click('#work-order-claim-btn');
            await untilBoxHolds(page, next);
            await untilRows(page, 1);
            assert(await page.until<boolean>(
                `document.activeElement?.id === 'work-order-box'`,
                'the box focused',
            ));
        });
    },
);

Deno.test(
    'loading the page with an id opens that work order',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(registryUrl(
                origin.baseUrl, 'workbox', 'id=' + DATA_CAPTURE,
            ));
            await page.ready('workbox');
            await untilBoxHolds(page, DATA_CAPTURE);
            assert(await page.until<boolean>(
                `document.querySelector(${
                    JSON.stringify(cardSelector(DATA_CAPTURE))
                })?.getAttribute('aria-current') === 'true'`,
                'the open row marked',
            ));
        });
    },
);

Deno.test('the claim button claims and releases', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        const ctx = await adminContext(origin);
        const admin = memberOf(ADMIN_EMAIL);
        await openWorkbox(page, origin);
        await openRow(page, DATA_CAPTURE);
        assert(await page.evaluate<boolean>(
            submitDisabled(true),
        ));
        await page.click('#work-order-claim-btn');
        await page.waitFor(
            '#claimed-list ' + cardSelector(DATA_CAPTURE),
        );
        assert(await page.until<boolean>(
            claimOffers('release')
            + ` && document.getElementById('work-order-claim')`
            + `.textContent.includes(${
                JSON.stringify('Claimed by ' + admin.name)
            })`,
            'Release, named for the admin',
        ));
        assert(await page.until<boolean>(
            submitDisabled(false), 'the transition enabled',
        ));
        const claimed = await workOrderOf(ctx, DATA_CAPTURE);
        assert(
            isClaimedAndUnlapsed(claimed.claim)
            && claimed.claim.memberId === admin.id,
        );
        await page.click('#work-order-claim-btn');
        await page.waitFor(
            '#available-list ' + cardSelector(DATA_CAPTURE),
        );
        assert(await page.until<boolean>(
            claimOffers('claim') + ' && '
            + submitDisabled(true),
            'Claim, the transition disabled',
        ));
        const released = await workOrderOf(ctx, DATA_CAPTURE);
        assert(!isClaimedAndUnlapsed(released.claim));
    });
});

Deno.test(
    'a bulk claim skips a row another member took first',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const marcus = memberOf(DATA_CAPTURE_MEMBER_EMAIL);
            const marcusCtx = inPageContext(
                origin.db,
                await organizationToken(
                    marcus.id, STARK_ORGANIZATION,
                ),
            );
            await openWorkbox(page, origin);
            const read = await page.evaluate<{
                cards: string[], atDataCapture: string[],
            }>(
                `(() => {`
                + `const all = [...document.querySelectorAll(`
                + `'#available-list [data-work-order-card]')];`
                + `return {`
                + `cards: all.map(c => c.dataset.workOrderCard),`
                + `atDataCapture: all.filter(c =>`
                + ` c.querySelector('.badge-info')`
                + `?.textContent.trim() === 'Data Capture')`
                + `.map(c => c.dataset.workOrderCard)};})()`,
            );
            // A row Marcus may claim, and the row drawn just
            // above it, so the range the bar holds is two.
            const taken = read.atDataCapture[1];
            assert(taken !== undefined, 'a second Data Capture row');
            const above = read.cards.indexOf(taken) - 1;
            assert(above >= 0, 'a card above the taken row');
            const first = read.cards[above];
            assert(first !== undefined, 'the card above');
            await openRow(page, first);
            const at = await page.center(
                `${cardSelector(taken)} .list-detail-row-meta`,
            );
            await page.press(at, SHIFT);
            await page.release(at, SHIFT);
            await page.waitFor(BULK_CLAIM);
            await page.until(
                `document.querySelector('.list-selection-bar')`
                + `.getAnimations().length === 0`,
                'the bar has arrived',
            );
            // The lists were read before Marcus's claim, so
            // the bar's PUT names a stale tag: 412.
            await putWorkOrderClaim(
                marcusCtx, await workOrderOf(marcusCtx, taken),
            );
            await page.click(BULK_CLAIM);
            assert(await page.until<boolean>(
                `[...document.querySelectorAll('.toast')]`
                + `.some(t => t.textContent.includes(`
                + `'Claimed 1 of 2 work orders; skipped')`
                + ` && t.textContent.includes(`
                + `'(someone else holds it)'))`,
                'the taken row skipped by name',
            ));
        });
    },
);

Deno.test(
    'a claim another member took offers the admin Release',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const marcus = memberOf(DATA_CAPTURE_MEMBER_EMAIL);
            const marcusCtx = inPageContext(
                origin.db,
                await organizationToken(
                    marcus.id, STARK_ORGANIZATION,
                ),
            );
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            // The box latched the head from before Marcus's
            // claim, so its PUT names a stale tag: 412. His
            // claim rings no page, or the box would re-read.
            await origin.withBellMuted(async () => {
                await putWorkOrderClaim(
                    marcusCtx,
                    await workOrderOf(marcusCtx, DATA_CAPTURE),
                );
            });
            await page.click('#work-order-claim-btn');
            assert(await page.until<boolean>(
                `[...document.querySelectorAll('.toast')]`
                + `.some(t => t.textContent.includes(`
                + `'Failed to claim work order'))`,
                'the refusal toast',
            ));
            assert(await page.until<boolean>(
                `document.getElementById('work-order-claim')`
                + `?.textContent.includes(${
                    JSON.stringify('Claimed by ' + marcus.name)
                }) === true`
                + ` && ${claimOffers('release')}`,
                'the holder named, Release offered',
            ));
            await page.until(
                `document.querySelector(${
                    JSON.stringify(cardSelector(DATA_CAPTURE))
                }) === null`,
                'the row gone from the admin\'s lists',
            );
            await untilBoxHolds(page, DATA_CAPTURE);
        });
    },
);

Deno.test(
    'a plain member\'s refused claim names the organization'
    + ' admin who holds it',
    async () => {
        await withMemberPage(async (page, origin) => {
            const admin = memberOf(ADMIN_EMAIL);
            const adminCtx = await adminContext(origin);
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            // The box latched the head from before Tony's
            // claim, so its PUT names a stale tag: 412. His
            // claim rings no page, or the box would re-read.
            await origin.withBellMuted(async () => {
                await putWorkOrderClaim(
                    adminCtx,
                    await workOrderOf(adminCtx, DATA_CAPTURE),
                );
            });
            await page.click('#work-order-claim-btn');
            assert(await page.until<boolean>(
                `[...document.querySelectorAll('.toast')]`
                + `.some(t => t.textContent.includes(`
                + `'Failed to claim work order'))`,
                'the refusal toast',
            ));
            assert(await page.until<boolean>(
                `document.getElementById('work-order-claim')`
                + `?.textContent.includes(${
                    JSON.stringify('Claimed by ' + admin.name)
                }) === true`
                + ` && document.getElementById(`
                + `'work-order-claim-btn') === null`,
                'the holder named, no button',
            ));
        });
    },
);

Deno.test(
    'the admin releases another member\'s claim',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            const marcus = memberOf(DATA_CAPTURE_MEMBER_EMAIL);
            const marcusCtx = inPageContext(
                origin.db,
                await organizationToken(
                    marcus.id, STARK_ORGANIZATION,
                ),
            );
            await putWorkOrderClaim(
                marcusCtx,
                await workOrderOf(marcusCtx, DATA_CAPTURE),
            );
            await page.navigate(registryUrl(
                origin.baseUrl, 'workbox', `id=${DATA_CAPTURE}`,
            ));
            await page.ready('workbox');
            await untilBoxHolds(page, DATA_CAPTURE);
            assert(await page.until<boolean>(
                `document.getElementById('work-order-claim')`
                + `?.textContent.includes(${
                    JSON.stringify('Claimed by ' + marcus.name)
                }) === true`
                + ` && ${claimOffers('release')}`,
                'Marcus named, Release offered',
            ));
            await page.click('#work-order-claim-btn');
            await page.waitFor(
                '#available-list ' + cardSelector(DATA_CAPTURE),
            );
            assert(await page.until<boolean>(
                claimOffers('claim'), 'Claim offered',
            ));
            const released = await workOrderOf(ctx, DATA_CAPTURE);
            assert(!isClaimedAndUnlapsed(released.claim));
        });
    },
);

Deno.test(
    'on a phone only the person\'s open scrolls to the box',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.setViewport(
                PHONE_WIDTH, PHONE_HEIGHT, true,
            );
            await openWorkbox(page, origin);
            const first = await page.evaluate<string>(FIRST_ROW);
            await untilBoxHolds(page, first);
            const top = `document`
                + `.getElementById('work-order-box')`
                + `.getBoundingClientRect().top`;
            assertStrictEquals(
                await page.evaluate<number>('scrollY'), 0,
            );
            assert(
                await page.evaluate<boolean>(
                    `${top} >= innerHeight`,
                ),
                'the box starts below the fold',
            );
            // The row is already open: the tap still shows it.
            await openRow(page, first);
            assert(await page.until<boolean>(
                `(() => { const t = ${top};`
                + ` return t >= 0 && t < innerHeight; })()`,
                'the box in view',
            ));
            assertStrictEquals(await addressId(page), first);
        });
    },
);

Deno.test(
    'the Records page\'s work order link opens it in the'
    + ' workbox',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(registryUrl(
                origin.baseUrl, 'records',
                'id=' + SEED_RECORD_TYPE_ID,
            ));
            await page.ready('records');
            // The links live on the record's Work orders tab.
            await page.click('[data-tab="record-work-orders"]');
            await page.waitFor('.record-wo-link');
            const id = await page.evaluate<string>(
                `document.querySelector('.record-wo-link')`
                + `.getAttribute('data-work-order-id')`,
            );
            await page.evaluate(
                `document.querySelector('.record-wo-link')`
                + `.scrollIntoView({ block: 'center' })`,
            );
            await page.click('.record-wo-link');
            await page.until(
                `location.pathname`
                + `.endsWith('/workbox/index.html')`,
                'the workbox',
            );
            await page.ready('workbox');
            await untilBoxHolds(page, id);
            assertStrictEquals(await addressId(page), id);
        });
    },
);

// Far past any flow's lock timeout (8 hours by default).
const LAPSE_MS = 30 * 24 * 60 * 60 * 1000;

Deno.test(
    'Release releases a claim that lapsed on this clock',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            await putWorkOrderClaim(
                ctx, await workOrderOf(ctx, DATA_CAPTURE),
            );
            await page.navigate(registryUrl(
                origin.baseUrl, 'workbox', 'id=' + DATA_CAPTURE,
            ));
            await page.ready('workbox');
            await untilBoxHolds(page, DATA_CAPTURE);
            await page.waitFor(
                '#claimed-list ' + cardSelector(DATA_CAPTURE),
            );
            assert(await page.until<boolean>(
                claimOffers('release'), 'Release offered',
            ));
            // Painted while the claim was live; the page's
            // clock now runs past its expiry, the server's
            // does not.
            await page.evaluate(`(() => {
                const now = Date.now;
                Date.now = () => now.call(Date) + ${LAPSE_MS};
            })()`);
            await page.click('#work-order-claim-btn');
            await page.waitFor(
                '#available-list ' + cardSelector(DATA_CAPTURE),
            );
            const released = await workOrderOf(ctx, DATA_CAPTURE);
            assert(!isClaimedAndUnlapsed(released.claim));
        });
    },
);

Deno.test(
    'a work order the box cannot draw shows the failed'
    + ' state',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await unplacedWorkOrder(
                await adminContext(origin),
            );
            await page.navigate(registryUrl(
                origin.baseUrl, 'workbox', 'id=' + id,
            ));
            await page.ready('workbox');
            assert(await page.until<boolean>(
                `document.querySelector(`
                + `'#work-order-box [data-retry-btn]') !== null`,
                'the failed state, with Try Again',
            ));
            assertStrictEquals(await addressId(page), id);
        });
    },
);

// How far below the panel's content edge, inside its own
// padding, an element in the box starts.
function belowPanel(selector: string): string {
    return `(() => {
        const panel = document.getElementById('work-order-box');
        const edge = panel.getBoundingClientRect().top
            + panel.clientTop
            + parseFloat(getComputedStyle(panel).paddingTop);
        return document.querySelector(${JSON.stringify(selector)})
            .getBoundingClientRect().top - edge;
    })()`;
}

// The --space-6 token, resolved to pixels by the page.
const SPACE_6 = `(() => {
    const probe = document.createElement('div');
    probe.style.paddingTop = 'var(--space-6)';
    document.body.append(probe);
    const px = parseFloat(getComputedStyle(probe).paddingTop);
    probe.remove();
    return px;
})()`;

// Beside the list, the box's content starts one --space-6
// below the panel's padding, whatever it paints first
// (components-list-detail.css): the content's box holds
// still as one state replaces another.
Deno.test(
    'the failed state starts where the box\'s content does',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await unplacedWorkOrder(
                await adminContext(origin),
            );
            await page.navigate(registryUrl(
                origin.baseUrl, 'workbox', 'id=' + id,
            ));
            await page.ready('workbox');
            await page.waitFor('#work-order-box [data-retry-btn]');
            assertStrictEquals(
                await page.evaluate<number>(belowPanel(
                    '#work-order-box .state-container > *',
                )),
                await page.evaluate<number>(SPACE_6),
            );
        });
    },
);

Deno.test(
    'the loading placeholder starts where the box\'s content'
    + ' does',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openWorkbox(page, origin);
            const first = await page.evaluate<string>(FIRST_ROW);
            await untilBoxHolds(page, first);
            const other = await page.evaluate<string>(
                `[...document.querySelectorAll(`
                + `'#work-order-lists [data-work-order-card]')]`
                + `.map(c => c.dataset.workOrderCard)`
                + `.find(id => id !== ${JSON.stringify(first)})`,
            );
            await withHeldRequests(
                page,
                `*/work-orders/${other}/versions/*`,
                (request) => request.method === 'GET',
                async (hold) => {
                    await page.evaluate(
                        `document.querySelector(${
                            JSON.stringify(cardSelector(other))
                        }).scrollIntoView({ block: 'center' })`,
                    );
                    await page.click(cardSelector(other));
                    const read = await hold.next();
                    await page.waitFor(
                        '#work-order-box .skeleton-heading',
                    );
                    assertStrictEquals(
                        await page.evaluate<number>(belowPanel(
                            '#work-order-box .skeleton-heading',
                        )),
                        await page.evaluate<number>(SPACE_6),
                    );
                    await hold.release(read);
                },
            );
            await untilBoxHolds(page, other);
        });
    },
);

Deno.test(
    'an open work order starts where the box\'s content does',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            assertStrictEquals(
                await page.evaluate<number>(
                    belowPanel('#work-order-header'),
                ),
                await page.evaluate<number>(SPACE_6),
            );
        });
    },
);

const FOCUSED_ID = `document.activeElement?.id ?? ''`;

Deno.test(
    'a refused claim hands focus back to the button',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const marcus = memberOf(DATA_CAPTURE_MEMBER_EMAIL);
            const marcusCtx = inPageContext(
                origin.db,
                await organizationToken(
                    marcus.id, STARK_ORGANIZATION,
                ),
            );
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            // Marcus claims and releases after the box read:
            // the head it latches is stale, so its PUT
            // answers 412, and the re-read offers the
            // button again. His writes ring no page, or the
            // box would re-read before the click.
            await origin.withBellMuted(async () => {
                const held = await putWorkOrderClaim(
                    marcusCtx,
                    await workOrderOf(marcusCtx, DATA_CAPTURE),
                );
                await deleteWorkOrderClaim(marcusCtx, held);
            });
            await page.evaluate(
                `document.getElementById(`
                + `'work-order-claim-btn')`
                + `.dataset.painted = 'before'`,
            );
            await page.click('#work-order-claim-btn');
            assert(await page.until<boolean>(
                `[...document.querySelectorAll('.toast')]`
                + `.some(t => t.textContent.includes(`
                + `'Failed to claim work order'))`,
                'the refusal toast',
            ));
            assert(await page.until<boolean>(
                `(() => {
                    const s = document.getElementById(
                        'work-order-claim-btn');
                    return s !== null
                        && s.dataset.painted === undefined
                        && document.activeElement === s;
                })()`,
                'the re-read button focused',
            ));
        });
    },
);

Deno.test('a lists repaint keeps focus on its row', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openWorkbox(page, origin);
        const link = JSON.stringify(
            cardSelector(DATA_CAPTURE) + ' a[href]',
        );
        await page.evaluate(
            `document.querySelector(${link}).focus();`
            + `document.querySelectorAll(`
            + `'[data-work-order-card]')`
            + `.forEach(c => c.dataset.painted = 'before')`,
        );
        await writeBehindPages(origin);
        assert(await page.until<boolean>(
            `document.querySelector(`
            + `'[data-work-order-card][data-painted]') === null`
            + ` && document.querySelector(${link}) !== null`
            + ` && document.activeElement`
            + ` === document.querySelector(${link})`,
            'the repainted row focused',
        ));
    });
});

Deno.test(
    'a bell that shows a failed box again takes no focus',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await unplacedWorkOrder(
                await adminContext(origin),
            );
            await page.navigate(registryUrl(
                origin.baseUrl, 'workbox', 'id=' + id,
            ));
            await page.ready('workbox');
            const retry = `document.querySelector(`
                + `'#work-order-box [data-retry-btn]')`;
            await page.until(`${retry} !== null`, 'Try Again');
            await page.evaluate(
                `document.getElementById('workbox-search')`
                + `.focus();`
                + `${retry}.dataset.painted = 'before'`,
            );
            await writeBehindPages(origin);
            assert(await page.until<boolean>(
                `${retry} !== null`
                + ` && ${retry}.dataset.painted === undefined`,
                'the box shown again',
            ));
            assertStrictEquals(
                await page.evaluate<string>(FOCUSED_ID),
                'workbox-search',
            );
        });
    },
);

Deno.test('a lists repaint keeps the page where it is', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openWorkbox(page, origin);
        // The last row sits below the fold; its link holds
        // focus without the page moving to it.
        const last = await page.evaluate<string>(
            `[...document.querySelectorAll(`
            + `'#work-order-lists [data-work-order-card]')]`
            + `.at(-1).getAttribute('data-work-order-card')`,
        );
        const link = JSON.stringify(
            cardSelector(last) + ' a[href]',
        );
        await page.evaluate(
            `document.querySelector(${link})`
            + `.focus({ preventScroll: true });`
            + `document.querySelectorAll(`
            + `'[data-work-order-card]')`
            + `.forEach(c => c.dataset.painted = 'before')`,
        );
        const top = `document.querySelector(${link})`
            + `.getBoundingClientRect().top`;
        const before = await page.evaluate<number>(top);
        assert(
            before >= await page.evaluate<number>('innerHeight'),
            'the focused row starts below the fold',
        );
        await writeBehindPages(origin);
        assert(await page.until<boolean>(
            `document.querySelector(`
            + `'[data-work-order-card][data-painted]') === null`
            + ` && document.activeElement`
            + ` === document.querySelector(${link})`,
            'the repainted row focused',
        ));
        assertStrictEquals(await page.evaluate<number>(top), before);
    });
});

Deno.test('a pills repaint keeps the page where it is', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        // Under 600px tall the list and box no longer fit the
        // window, so the page scrolls as a whole.
        await page.setViewport(1280, 500, false);
        await openWorkbox(page, origin);
        // Scrolled to the bottom, the pills sit above the
        // window; one holds focus without the page moving.
        const pill = `document.querySelector(`
            + `'[data-workbox-pill="claimed"]')`;
        await page.evaluate(
            `scrollTo(0, document.documentElement.scrollHeight);`
            + `${pill}.focus({ preventScroll: true });`
            + `${pill}.dataset.painted = 'before'`,
        );
        const before = await page.evaluate<number>('scrollY');
        assert(
            await page.evaluate<number>(
                `${pill}.getBoundingClientRect().bottom`,
            ) < 0,
            'the focused pill starts above the window',
        );
        await writeBehindPages(origin);
        assert(await page.until<boolean>(
            `${pill}.dataset.painted === undefined`
            + ` && document.activeElement === ${pill}`,
            'the repainted pill focused',
        ));
        assertStrictEquals(
            await page.evaluate<number>('scrollY'), before,
        );
    });
});

// Marcus claims and releases after the box read: the head
// the box latches is stale, so its claim answers 412. His
// writes ring no page, or the box would re-read.
async function staleTheBoxHead(origin: Origin): Promise<void> {
    const marcus = memberOf(DATA_CAPTURE_MEMBER_EMAIL);
    const marcusCtx = inPageContext(
        origin.db,
        await organizationToken(marcus.id, STARK_ORGANIZATION),
    );
    await origin.withBellMuted(async () => {
        const held = await putWorkOrderClaim(
            marcusCtx, await workOrderOf(marcusCtx, DATA_CAPTURE),
        );
        await deleteWorkOrderClaim(marcusCtx, held);
    });
}

// The box's re-reads of DATA_CAPTURE start with its
// versions GET; past openWorkbox nothing else on the page
// asks for one.
function holdBoxReads(
    page: Page, fn: (hold: RequestHold) => Promise<void>,
): Promise<void> {
    return withHeldRequests(
        page,
        `*/work-orders/${DATA_CAPTURE}/versions/*`,
        (request) => request.method === 'GET',
        fn,
    );
}

Deno.test(
    'a refused claim whose re-read fails keeps focus on the'
    + ' button',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            await staleTheBoxHead(origin);
            await holdBoxReads(page, async (hold) => {
                await page.click('#work-order-claim-btn');
                await hold.fail(await hold.next());
                assert(await page.until<boolean>(
                    `[...document.querySelectorAll('.toast')]`
                    + `.some(t => t.textContent.includes(`
                    + `'refresh failed'))`,
                    'the failed re-read toast',
                ));
            });
            assertStrictEquals(
                await page.evaluate<string>(FOCUSED_ID),
                'work-order-claim-btn',
            );
        });
    },
);

Deno.test(
    'a refused claim\'s re-read leaves focus where the'
    + ' person put it',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            await staleTheBoxHead(origin);
            await page.evaluate(
                `document.getElementById(`
                + `'work-order-claim-btn')`
                + `.dataset.painted = 'before'`,
            );
            await holdBoxReads(page, async (hold) => {
                await page.click('#work-order-claim-btn');
                const reread = await hold.next();
                // Opening the row scrolled the search box
                // off the top: a click there lands on
                // nothing.
                await page.evaluate(
                    `document.getElementById('workbox-search')`
                    + `.scrollIntoView({ block: 'center' })`,
                );
                await page.click('#workbox-search');
                await hold.release(reread);
            });
            assert(await page.until<boolean>(
                `(() => {
                    const s = document.getElementById(
                        'work-order-claim-btn');
                    return s !== null
                        && s.dataset.painted === undefined;
                })()`,
                'the re-read button painted',
            ));
            assertStrictEquals(
                await page.evaluate<string>(FOCUSED_ID),
                'workbox-search',
            );
        });
    },
);

Deno.test(
    'a claim\'s answer leaves focus where the person put it',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            await withHeldRequests(
                page,
                `*/work-orders/${DATA_CAPTURE}/claim`,
                (request) => request.method === 'PUT',
                async (hold) => {
                    await page.click('#work-order-claim-btn');
                    const claim = await hold.next();
                    // Opening the row scrolled the search box
                    // off the top: a click there lands on
                    // nothing.
                    await page.evaluate(
                        `document.getElementById(`
                        + `'workbox-search')`
                        + `.scrollIntoView({ block: 'center' })`,
                    );
                    await page.click('#workbox-search');
                    await hold.release(claim);
                },
            );
            assert(await page.until<boolean>(
                claimOffers('release'), 'Release offered',
            ));
            assertStrictEquals(
                await page.evaluate<string>(FOCUSED_ID),
                'workbox-search',
            );
        });
    },
);

Deno.test(
    'a bell that shows a failed box again keeps focus on'
    + ' Try Again',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const id = await unplacedWorkOrder(
                await adminContext(origin),
            );
            await page.navigate(registryUrl(
                origin.baseUrl, 'workbox', 'id=' + id,
            ));
            await page.ready('workbox');
            const retry = `document.querySelector(`
                + `'#work-order-box [data-retry-btn]')`;
            // The person's own open focuses Try Again.
            await page.until(
                `${retry} !== null`
                + ` && document.activeElement === ${retry}`,
                'Try Again focused',
            );
            await page.evaluate(
                `${retry}.dataset.painted = 'before'`,
            );
            await writeBehindPages(origin);
            assert(await page.until<boolean>(
                `${retry} !== null`
                + ` && ${retry}.dataset.painted === undefined`,
                'the box shown again',
            ));
            assert(await page.evaluate<boolean>(
                `document.activeElement === ${retry}`,
            ));
        });
    },
);

Deno.test('a bell\'s repaint leaves focus on its control', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openWorkbox(page, origin);
        await openRow(page, DATA_CAPTURE);
        const claim = `document.getElementById(`
            + `'work-order-claim-btn')`;
        await page.evaluate(
            `(() => { const b = ${claim}; b.focus();`
            + ` b.dataset.painted = 'before'; })()`,
        );
        await writeBehindPages(origin);
        await page.until(
            `(() => { const b = ${claim}; return b !== null`
            + ` && b.dataset.painted === undefined; })()`,
            'the box repainted',
        );
        assertStrictEquals(
            await page.evaluate<string>(FOCUSED_ID),
            'work-order-claim-btn',
        );
    });
});

const FIRST_ROWS = `[...document.querySelectorAll(`
    + `'[data-work-order-card]')].slice(0, 2)`
    + `.map(c => c.dataset.workOrderCard)`;

function rowFocused(id: string): string {
    return `document.activeElement?.closest(`
        + `'[data-work-order-card]')`
        + `?.dataset.workOrderCard === ${JSON.stringify(id)}`;
}

Deno.test('the arrow keys walk the rows and open them', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openWorkbox(page, origin);
        const [first, second] = await page.evaluate<
            [string, string]
        >(FIRST_ROWS);
        await openRow(page, first);
        await page.key('ArrowDown');
        await untilBoxHolds(page, second);
        assert(await page.evaluate<boolean>(rowFocused(second)));
        assertStrictEquals(await addressId(page), second);
        await page.key('ArrowUp');
        await untilBoxHolds(page, first);
        // The top row is where up stops.
        await page.key('ArrowUp');
        assert(await page.evaluate<boolean>(rowFocused(first)));
        assertStrictEquals(await addressId(page), first);
    });
});

Deno.test('the arrow keys keep typed values', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openWorkbox(page, origin);
        await openRow(page, DATA_CAPTURE);
        await page.click('#work-order-claim-btn');
        await page.until(
            claimOffers('release') + ' && ' + submitDisabled(false),
            'claimed',
        );
        const input = `document.querySelector(`
            + `'[data-attribute-id="${COMPANY_NAME_ID}"]')`;
        await page.evaluate(`${input}.value = 'Typed Co'`);
        const link = JSON.stringify(
            cardSelector(DATA_CAPTURE) + ' a[href]',
        );
        await page.evaluate(
            `document.querySelector(${link}).focus()`,
        );
        await page.key('ArrowDown');
        assert(await page.evaluate<boolean>(
            `!(${rowFocused(DATA_CAPTURE)})`,
        ));
        assertStrictEquals(await addressId(page), DATA_CAPTURE);
        assertStrictEquals(
            await page.evaluate<string>(`${input}.value`),
            'Typed Co',
        );
    });
});

// Data Capture's Industry, a select.
const INDUSTRY_ID = 'QHzHnEAmqGSgiEfkXoWMTw';

Deno.test('the arrow keys keep a picked option', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openWorkbox(page, origin);
        await openRow(page, DATA_CAPTURE);
        await page.click('#work-order-claim-btn');
        await page.until(
            claimOffers('release') + ' && ' + submitDisabled(false),
            'claimed',
        );
        const select = `document.querySelector(`
            + `'[data-attribute-id="${INDUSTRY_ID}"]')`;
        // Any option but the one painted and the placeholder.
        const picked = await page.evaluate<string>(
            `(() => { const s = ${select};`
            + ` s.value = [...s.options].find(`
            + `(o) => !o.selected && o.value !== '').value;`
            + ` return s.value; })()`,
        );
        const link = JSON.stringify(
            cardSelector(DATA_CAPTURE) + ' a[href]',
        );
        await page.evaluate(
            `document.querySelector(${link}).focus()`,
        );
        await page.key('ArrowDown');
        assert(await page.evaluate<boolean>(
            `!(${rowFocused(DATA_CAPTURE)})`,
        ));
        assertStrictEquals(await addressId(page), DATA_CAPTURE);
        assertStrictEquals(
            await page.evaluate<string>(`${select}.value`), picked,
        );
    });
});

// 12rem, the title's floor before the controls wrap.
const TITLE_MIN_WIDTH = 192;

Deno.test('on a phone a claim leaves the title its width', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await page.setViewport(PHONE_WIDTH, PHONE_HEIGHT, true);
        await openWorkbox(page, origin);
        await openRow(page, DATA_CAPTURE);
        await page.click('#work-order-claim-btn');
        await page.until(claimOffers('release'), 'claimed');
        const width = await page.evaluate<number>(
            `document.querySelector('.work-order-title')`
            + `.getBoundingClientRect().width`,
        );
        assert(
            width >= TITLE_MIN_WIDTH,
            `the title is ${width}px wide`,
        );
    });
});

const SHOWN_PANEL = `[...document.querySelectorAll(`
    + `'#work-order-box .tab-panel:not(.hidden)')]`
    + `.map(p => p.id).join()`;

function untilShown(page: Page, panel: string): Promise<unknown> {
    return page.until(
        `${SHOWN_PANEL} === ${JSON.stringify(panel)}`,
        panel + ' shown',
    );
}

Deno.test(
    'the History tab keeps typed values and stays through'
    + ' rows',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            await page.click('#work-order-claim-btn');
            const input = `document.querySelector(`
                + `'[data-attribute-id="${COMPANY_NAME_ID}"]')`;
            await page.until(
                `${input}?.disabled === false`, 'the field',
            );
            await page.evaluate(`${input}.value = 'Typed Co'`);
            await page.click('[data-tab="history"]');
            await untilShown(page, 'tab-history');
            await page.click('[data-tab="review"]');
            await untilShown(page, 'tab-review');
            assertStrictEquals(
                await page.evaluate<string>(`${input}.value`),
                'Typed Co',
            );
            await page.click('[data-tab="history"]');
            const other = await page.evaluate<string>(
                `[...document.querySelectorAll(`
                + `'#available-list [data-work-order-card]')]`
                + `[0].dataset.workOrderCard`,
            );
            await openRow(page, other);
            await untilShown(page, 'tab-history');
            // A repaint keeps the view and its focus.
            await page.evaluate(
                `(() => { const t = document.querySelector(`
                + `'[data-tab="history"]'); t.focus();`
                + ` t.dataset.painted = 'before'; })()`,
            );
            await writeBehindPages(origin);
            assert(await page.until<boolean>(
                `(() => { const t = document.querySelector(`
                + `'[data-tab="history"]');`
                + ` return t !== null`
                + ` && t.dataset.painted === undefined`
                + ` && document.activeElement === t; })()`,
                'the repainted tab focused',
            ));
            await untilShown(page, 'tab-history');
        });
    },
);

// WCAG 2.x AA for normal-size text.
const AA_CONTRAST = 4.5;
const LEVELS = ['normal', 'warning', 'danger'];

type Rgb = [number, number, number];
type PaintedText = { what: string; text: Rgb; ground: Rgb };
type PaintedRow = { fill: Rgb; texts: PaintedText[] };

// Give the first row a level, then paint its fill, each
// text's own ground over it, and each text's colour into a
// 1x1 canvas and read them back as sRGB: the browser, not
// this test, resolves the tokens and their alpha.
function rowPaintedAt(level: string): string {
    return `JSON.stringify((() => {
        const row = document.querySelector(
            '#work-order-lists [data-work-order-card]');
        row.dataset.level = ${JSON.stringify(level)};
        const ctx = document.createElement('canvas')
            .getContext('2d');
        const over = (...colours) => {
            ctx.clearRect(0, 0, 1, 1);
            for (const colour of colours) {
                ctx.fillStyle = colour;
                ctx.fillRect(0, 0, 1, 1);
            }
            return [...ctx.getImageData(0, 0, 1, 1).data]
                .slice(0, 3);
        };
        const fill = getComputedStyle(row).backgroundColor;
        return {
            fill: over(fill),
            texts: [...row.querySelectorAll(
                'a, .inbox-age, .badge, .displayed-id',
            )].map((el) => {
                const style = getComputedStyle(el);
                return {
                    what: el.className,
                    text: over(style.color),
                    ground: over(fill, style.backgroundColor),
                };
            }),
        };
    })())`;
}

function luminance([r, g, b]: Rgb): number {
    const [lr, lg, lb] = [r, g, b].map((channel) => {
        const c = channel / 255;
        return c <= 0.04045
            ? c / 12.92
            : ((c + 0.055) / 1.055) ** 2.4;
    }) as Rgb;
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(a: Rgb, b: Rgb): number {
    const [hi, lo] = [luminance(a), luminance(b)]
        .sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
}

Deno.test('a row\'s text holds 4.5:1 at every level', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openWorkbox(page, origin);
        const fills: string[] = [];
        for (const level of LEVELS) {
            const painted = JSON.parse(
                await page.evaluate<string>(rowPaintedAt(level)),
            ) as PaintedRow;
            fills.push(painted.fill.join());
            // Title, age, state, and id.
            assertStrictEquals(painted.texts.length, 4, level);
            for (const { what, text, ground } of painted.texts) {
                const ratio = contrast(text, ground);
                assert(
                    ratio >= AA_CONTRAST,
                    `${what} at ${level}: ${ratio.toFixed(2)}:1`
                    + ` (${text} on ${ground})`,
                );
            }
        }
        // Each level wears a fill of its own.
        assertStrictEquals(new Set(fills).size, LEVELS.length);
    });
});

const FIXED_DAYS_STAND = `document.querySelector(`
    + `'[data-step-times]')?.dataset.stepTimes === 'unknown'`
    + ` && document.querySelector(${JSON.stringify(
        cardSelector(DATA_CAPTURE) + ' .inbox-age',
    )})?.title`
    + ` === 'Marked after 14 and 30 days without a move'`;

const SETTLE_MS = 600;

Deno.test(
    'an unreadable history leaves rows marked by fixed days',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            // The address opens another work order, so the
            // usual times alone read this one's history.
            const other = (
                await getWorkOrders(await adminContext(origin))
            ).find((wo) => wo.id !== DATA_CAPTURE);
            assert(other !== undefined);
            await withHeldRequests(
                page,
                `*/work-orders/${DATA_CAPTURE}/versions/*`,
                (request) => request.method === 'GET',
                async (hold) => {
                    await page.navigate(registryUrl(
                        origin.baseUrl, 'workbox', 'id=' + other.id,
                    ));
                    await hold.fail(await hold.next());
                    await page.ready('workbox');
                    await page.until(
                        FIXED_DAYS_STAND, 'the fixed days',
                    );
                    await stays(page, FIXED_DAYS_STAND, SETTLE_MS);
                },
            );
        });
    },
);

// A bell rings the box while it holds what the person
// typed: the values stay, unannounced changes never
// replace them.
const BELL_SETTLE_MS = 1500;

function typedField(attributeId: string): string {
    return `document.querySelector(`
        + `'#work-order-box [data-attribute-id="${attributeId}"]')`;
}

function cardsMarked(): string {
    return `document.querySelectorAll(`
        + `'[data-work-order-card]')`
        + `.forEach(c => c.dataset.painted = 'before')`;
}

const CARDS_REPAINTED = `document.querySelector(`
    + `'[data-work-order-card][data-painted]') === null`;

Deno.test(
    'a bell leaves the values typed in the box alone'
    + ' (WB19a)',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openWorkbox(page, origin);
            await openRow(page, DATA_CAPTURE);
            await page.click('#work-order-claim-btn');
            await page.until(
                claimOffers('release') + ' && '
                + submitDisabled(false),
                'claimed',
            );
            const input = typedField(COMPANY_NAME_ID);
            await page.evaluate(`${input}.value = 'Typed Co'`);
            await page.evaluate(cardsMarked());
            await writeBehindPages(origin);
            await page.until(CARDS_REPAINTED, 'the bell heard');
            await stays(page, `${input}?.value`, BELL_SETTLE_MS);
            assertStrictEquals(
                await page.evaluate<string>(`${input}.value`),
                'Typed Co',
            );
        });
    },
);

Deno.test(
    'a write behind typed values meets the conflict'
    + ' notice on submit (WB19a)',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const ctx = await adminContext(origin);
            const workOrderId = generateIdentifier();
            await createWorkOrderFromFlow(ctx, {
                workOrderId,
                flowLinkId: generateIdentifier(),
                flowId: ONBOARDING_FLOW_ID,
            });
            const created = await workOrderOf(ctx, workOrderId);
            assert(
                created.instanceId !== undefined
                && created.recordTypeId !== undefined,
            );
            await openWorkbox(page, origin);
            await page.until(
                `document.querySelector(`
                + `${JSON.stringify(cardSelector(workOrderId))})`
                + ` !== null`,
                'the new work order card',
            );
            await openRow(page, workOrderId);
            if (await page.evaluate<boolean>(claimOffers('claim'))) {
                await page.click('#work-order-claim-btn');
            }
            await page.until(
                claimOffers('release') + ' && '
                + submitDisabled(false),
                'claimed',
            );
            const name = typedField(COMPANY_NAME_ID);
            const email = typedField(CONTACT_EMAIL_ID);
            await page.evaluate(
                `${name}.value = 'Typed Co';`
                + ` ${email}.value = 'typed@walk.example'`,
            );
            await page.evaluate(cardsMarked());
            // Another tab saves the bound instance: the
            // box's latched instance is now stale.
            const instance = await getRecordInstance(
                ctx, created.recordTypeId, created.instanceId,
            );
            await patchRecordInstance(
                ctx, created.recordTypeId, created.instanceId,
                instance.message,
                {
                    set: [{
                        attributeId: COMPANY_NAME_ID,
                        value: 'Behind Co',
                    }],
                },
            );
            await page.until(CARDS_REPAINTED, 'the bell heard');
            await stays(page, `${name}?.value`, BELL_SETTLE_MS);
            assertStrictEquals(
                await page.evaluate<string>(`${name}.value`),
                'Typed Co',
            );
            // The button sits below the box's fold: scroll it
            // into view, as a person would, then click it.
            const submit = `[data-edge-id="${SUBMIT_EDGE_ID}"]`;
            await page.evaluate(
                `document.querySelector(${JSON.stringify(submit)})`
                + `.scrollIntoView({ block: 'center' })`,
            );
            await page.click(submit);
            assert(await page.until<boolean>(
                `[...document.querySelectorAll('.toast')]`
                + `.some(t => t.textContent.includes(`
                + `'This instance changed underneath you'))`
                + ` && document.querySelector(`
                + `'#work-order-box .work-order-conflict')`
                + `?.textContent.includes(`
                + `'This instance changed underneath you')`
                + ` === true`,
                'the conflict notice and its toast',
            ));
            await stays(
                page,
                `document.querySelector(`
                + `'#work-order-box .work-order-conflict')`
                + ` !== null`,
                SETTLE_MS,
            );
            assertStrictEquals(
                (await workOrderOf(ctx, workOrderId)).nodeId,
                created.nodeId,
                'no transition retried',
            );
        });
    },
);
