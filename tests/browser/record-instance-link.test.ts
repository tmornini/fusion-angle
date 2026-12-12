import { assert } from '@std/assert';
import {
    SEED_INSTANCE_ID,
    SEED_RECORD_TYPE_ID,
} from '../../api/mock-data/seed-message-pairs.ts';
import { getRecord, putRecord } from '../../client/index.ts';
import { documentFieldsOf } from '../../shared/types.ts';
import { inPageContext } from '../in-page-facade.ts';
import {
    adminToken,
    useBrowser,
    withAdminPage,
    type Origin,
    type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';

const browser = useBrowser();
const ROW = `.record-instance-row[data-instance-id="${
    SEED_INSTANCE_ID
}"]`;

async function openRecordDetail(
    page: Page, baseUrl: string, query: string,
): Promise<void> {
    await page.navigate(
        registryUrl(baseUrl, 'records', query),
    );
    await page.ready('records');
    await page.waitFor(ROW);
}

function rowTopFromViewport(page: Page): Promise<number> {
    return page.evaluate<number>(
        `document.querySelector(${JSON.stringify(ROW)})`
        + `.getBoundingClientRect().top`,
    );
}

// A short viewport puts the row well below the fold, so
// scrolling it into view is something a repaint can undo.
async function shortViewport(page: Page): Promise<number> {
    await page.setViewport(1280, 400, false);
    return page.evaluate<number>('innerHeight');
}

async function assertRowInView(
    page: Page, viewportHeight: number,
): Promise<void> {
    const top = await rowTopFromViewport(page);
    assert(
        top >= 0 && top < viewportHeight,
        `the linked row is in view (${top} vs ${viewportHeight})`,
    );
}

const RENAMED = 'Renamed behind the page';

// The record renamed behind the page, as another tab or
// another organization admin would: the page hears it only
// by its ring. Only an organization admin writes a record
// type, and the seed's Stark has one.
async function renameBehindThePage(origin: Origin): Promise<void> {
    const ctx = inPageContext(origin.db, await adminToken());
    const held = await getRecord(ctx, SEED_RECORD_TYPE_ID);
    await putRecord(ctx, held, {
        ...documentFieldsOf(held), name: RENAMED,
    });
}

Deno.test(
    'an instance link scrolls its row into view',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                // A short viewport puts the row well below
                // the fold, so the precondition holds with
                // room to spare.
                await page.setViewport(1280, 400, false);
                const viewportHeight =
                    await page.evaluate<number>(
                        'innerHeight',
                    );
                await openRecordDetail(
                    page, origin.baseUrl,
                    'id=' + SEED_RECORD_TYPE_ID,
                );
                const unlinkedTop =
                    await rowTopFromViewport(page);
                assert(
                    unlinkedTop >= viewportHeight,
                    `the row starts below the fold`
                    + ` (${unlinkedTop} vs`
                    + ` ${viewportHeight})`,
                );
                await openRecordDetail(
                    page, origin.baseUrl,
                    'id=' + SEED_RECORD_TYPE_ID
                    + '&instance=' + SEED_INSTANCE_ID,
                );
                const linkedTop =
                    await rowTopFromViewport(page);
                assert(
                    linkedTop >= 0
                    && linkedTop < viewportHeight,
                    `the linked row is in view`
                    + ` (${linkedTop} vs`
                    + ` ${viewportHeight})`,
                );
            },
        );
    },
);

Deno.test(
    'a write behind the page keeps the linked row in view',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const viewportHeight = await shortViewport(page);
                await openRecordDetail(
                    page, origin.baseUrl,
                    'id=' + SEED_RECORD_TYPE_ID
                    + '&instance=' + SEED_INSTANCE_ID,
                );
                await assertRowInView(page, viewportHeight);
                await renameBehindThePage(origin);
                await page.until(
                    `document.querySelector('#record-panel h2')`
                    + `?.textContent.trim() === ${
                        JSON.stringify(RENAMED)
                    }`,
                    'the panel repainted with the new name',
                );
                await assertRowInView(page, viewportHeight);
            },
        );
    },
);
