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

// Shown and inside the window: a row on a tab not shown, or
// below the fold, is out of view.
function rowInView(page: Page): Promise<boolean> {
    return page.evaluate<boolean>(`(() => {
        const box = document.querySelector(${
            JSON.stringify(ROW)
        }).getBoundingClientRect();
        return box.height > 0 && box.top >= 0
            && box.top < innerHeight;
    })()`);
}

// A short viewport puts the row well below the fold, so
// scrolling it into view is something a repaint can undo.
async function shortViewport(page: Page): Promise<void> {
    await page.setViewport(1280, 400, false);
}

async function assertRowInView(page: Page): Promise<void> {
    assert(await rowInView(page), 'the linked row is in view');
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
    'an instance link brings its row into view',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                // A short viewport, and a record that opens on
                // its attributes, keep the row out of view
                // until the link asks for it.
                await page.setViewport(1280, 400, false);
                await openRecordDetail(
                    page, origin.baseUrl,
                    'id=' + SEED_RECORD_TYPE_ID,
                );
                assert(
                    !await rowInView(page),
                    'the row starts out of view',
                );
                await openRecordDetail(
                    page, origin.baseUrl,
                    'id=' + SEED_RECORD_TYPE_ID
                    + '&instance=' + SEED_INSTANCE_ID,
                );
                assert(
                    await rowInView(page),
                    'the linked row is in view',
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
                await shortViewport(page);
                await openRecordDetail(
                    page, origin.baseUrl,
                    'id=' + SEED_RECORD_TYPE_ID
                    + '&instance=' + SEED_INSTANCE_ID,
                );
                await assertRowInView(page);
                await renameBehindThePage(origin);
                await page.until(
                    `document.querySelector('#record-panel h2')`
                    + `?.textContent.trim() === ${
                        JSON.stringify(RENAMED)
                    }`,
                    'the panel repainted with the new name',
                );
                await assertRowInView(page);
            },
        );
    },
);
