import { assertStrictEquals, assertStringIncludes } from
    '@std/assert';
import {
    adminToken, countNavigations, navigationsCounted, rewriteBehind,
    stays, stored, useBrowser, withAdminPage, withHeldRequests,
    type Origin, type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { PUT } from '../in-page-facade.ts';
import { operationIdHeader } from '../operation-id-header.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';

const browser = useBrowser();
// Marcus Johnson, and the service account GPT-5.5 acts as.
const PERSON_ID = 'SsVAZghfSzMZRZmxNKIizw';
const SERVICE_ID = 'TUEVODaACdRpdCoetLSzZg';
// Marcus Johnson's member PII on Stark's door, which names
// him on the panel.
const PII_PATH = `organizations/${STARK_ORGANIZATION}/invitations/`
    + `${STARK_ORGANIZATION}:${PERSON_ID}/pii`;
// Tony Stark, the signed-in organization admin: his own
// panel reads his default organization beside his name,
// and names him by his seat's member PII.
const SELF_ID = 'XXZruirZyAOoRpNxaDnpSA';
const SELF_SEAT_PII_PATH = `organizations/${STARK_ORGANIZATION}`
    + `/invitations/${STARK_ORGANIZATION}:${SELF_ID}/pii`;
const REGISTRATION_PATH = `identities/${SERVICE_ID}/registration`;
const RENAMED = 'Renamed Behind';
// Time enough for a read or a repaint that should not come.
const HELD_MS = 400;
const PANEL_NAME = `document.querySelector(`
    + `'#identity-panel h2')?.textContent.trim()`;

async function openIdentity(
    page: Page, origin: Origin, id: string,
): Promise<void> {
    await page.navigate(
        registryUrl(origin.baseUrl, 'identities', 'id=' + id),
    );
    await page.ready('identities');
    await page.waitFor('#identity-panel h2');
}

function untilRenamed(page: Page): Promise<unknown> {
    return page.until(
        `${PANEL_NAME} === ${JSON.stringify(RENAMED)}`,
        'the panel renamed',
    );
}

Deno.test(
    'a focused control keeps focus through another person\'s write',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openIdentity(page, origin, PERSON_ID);
            const providers = `document.querySelector(`
                + `'#identity-panel [data-identity-link="providers"]')`;
            await page.evaluate(`${providers}.focus()`);
            await rewriteBehind(origin, PII_PATH, { name: RENAMED });
            await untilRenamed(page);
            assertStrictEquals(
                await page.evaluate<boolean>(
                    `document.activeElement === ${providers}`,
                ),
                true,
            );
        });
    },
);

Deno.test(
    'a write during the first read is read after it',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await openIdentity(page, origin, SERVICE_ID);
            await page.evaluate(
                'performance.clearResourceTimings()',
            );
            // The PII is read after the identity, so the
            // read held is the one beside them both.
            await withHeldRequests(
                page, '*/api/*',
                (request) => request.method === 'GET'
                    && new URL(request.url).pathname
                        .endsWith(
                            '/identities/' + SELF_ID
                                + '/default-organization',
                        ),
                async (hold) => {
                    await page.evaluate(
                        `document.querySelector(`
                        + `'[data-identity-id="${SELF_ID}"]')`
                        + `.click()`,
                    );
                    const first = await hold.next();
                    hold.stopHolding();
                    // Its other read, of the name, is from
                    // before the write: only a later read can
                    // show the new one.
                    await page.until(
                        `performance.getEntriesByType('resource')`
                        + `.some(e => new URL(e.name).pathname`
                        + `.endsWith(${JSON.stringify(
                            '/' + SELF_SEAT_PII_PATH,
                        )}))`,
                        'the old name read',
                    );
                    await page.evaluate(
                        `document.querySelector(`
                        + `'[data-identity-id]')`
                        + `.dataset.painted = 'before'`,
                    );
                    await rewriteBehind(
                        origin, SELF_SEAT_PII_PATH, { name: RENAMED },
                    );
                    await page.until(
                        `document.querySelector(`
                        + `'[data-identity-id][data-painted]')`
                        + ` === null`,
                        'the list repainted',
                    );
                    await hold.release(first);
                    await untilRenamed(page);
                },
            );
        });
    },
);

function type(
    page: Page, selector: string, value: string,
): Promise<unknown> {
    return page.evaluate(
        `document.querySelector('${selector}').value`
        + ` = ${JSON.stringify(value)}`,
    );
}

// The form is filled from the registration the panel holds:
// a save over a newer one is refused, not a newer one lost.
Deno.test(
    'a registration is never saved over another person\'s',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await PUT(
                origin.db, REGISTRATION_PATH, {
                    grant_types: 'client_credentials',
                    redirect_uris: '',
                    jwks: '{"keys":[]}',
                    aud: 'first',
                    status: 'active',
                },
                await adminToken(), operationIdHeader(),
            );
            await openIdentity(page, origin, SERVICE_ID);
            const open = `document.querySelector(`
                + `'[data-identity-action="registration"]').click()`;
            await page.evaluate(open);
            await page.waitFor('#client-registration-dialog[open]');
            await type(page, '#reg-aud', 'mine');
            await page.evaluate(
                `document.querySelector('[data-identity-id]')`
                + `.dataset.painted = 'before'`,
            );
            await rewriteBehind(
                origin, REGISTRATION_PATH,
                { aud: 'theirs', grant_types: 'refresh_token' },
            );
            await page.until(
                `document.querySelector(`
                + `'[data-identity-id][data-painted]') === null`,
                'the list repainted',
            );
            const aud = `document.querySelector('#reg-aud').value`;
            await stays(page, aud, HELD_MS);
            await page.evaluate(
                `document.querySelector(`
                + `'#client-registration-submit').click()`,
            );
            await page.until(
                `document.querySelector('.toast') !== null`,
                'the outcome',
            );
            assertStringIncludes(
                await page.evaluate<string>(
                    `document.querySelector('.toast').textContent`,
                ),
                'this changed since you opened it',
            );
            assertStrictEquals(
                (await stored(origin, REGISTRATION_PATH)).aud,
                'theirs',
            );
            assertStrictEquals(
                await page.evaluate<string>(aud), 'mine',
            );
            // Closed, the panel reads theirs, and the form
            // opens on it.
            await page.evaluate(
                `document.querySelector(`
                + `'[data-dialog-cancel="client-registration"]')`
                + `.click()`,
            );
            await page.until(
                `document.querySelector('#identity-panel')`
                + `.textContent.includes('refresh_token')`,
                'the panel shows theirs',
            );
            await page.evaluate(open);
            assertStrictEquals(
                await page.evaluate<string>(aud), 'theirs',
            );
        });
    },
);

Deno.test('one ring reads the open identity once', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await openIdentity(page, origin, PERSON_ID);
        await page.evaluate('performance.clearResourceTimings()');
        await rewriteBehind(origin, PII_PATH, { name: RENAMED });
        await untilRenamed(page);
        const reads = `performance.getEntriesByType('resource')`
            + `.filter(e => new URL(e.name).pathname`
            + `.endsWith('/identities/${PERSON_ID}')).length`;
        await stays(page, reads, HELD_MS);
        assertStrictEquals(await page.evaluate<number>(reads), 1);
    });
});

// An identity's tokens and providers pages: the collection
// each reads, and its Back button.
const HISTORY_PAGES = [
    ['identity-tokens', 'tokens'],
    ['identity-providers', 'providers'],
] as const;

for (const [name, collection] of HISTORY_PAGES) {
    Deno.test(`after Try Again ${name} goes Back once`, async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await withHeldRequests(
                page, '*/api/*',
                (request) => request.method === 'GET'
                    && request.url.endsWith(
                        `/identities/${PERSON_ID}/${collection}/`,
                    ),
                async (hold) => {
                    await page.navigate(registryUrl(
                        origin.baseUrl, name, 'identityId=' + PERSON_ID,
                    ));
                    await hold.answer(await hold.next(), 500);
                    await page.waitFor(`#${name}-list [data-retry-btn]`);
                    hold.stopHolding();
                    await hold.releaseHeld();
                    await page.evaluate(
                        `document.querySelector(`
                        + `'#${name}-list [data-retry-btn]').click()`,
                    );
                    await page.until(
                        `document.querySelector(`
                        + `'#${name}-list [data-retry-btn]') === null`,
                        'the list read again',
                    );
                },
            );
            await countNavigations(page);
            await page.evaluate(
                `document.getElementById('${name}-back').click()`,
            );
            await page.ready('identities');
            assertStrictEquals(await navigationsCounted(page), '1');
        });
    });
}
