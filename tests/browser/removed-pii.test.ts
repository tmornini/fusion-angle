import { assertEquals, assertStrictEquals } from '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { HTTP_NO_CONTENT } from '../../shared/http-errors.ts';
import { apiRequest } from '../http-fixtures.ts';
import {
    recordRequests, sentTo, useBrowser, withAdminPage,
    withTimeout, type Origin, type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { flowIdNamed, ONBOARDING } from './canvas.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import { organizationToken } from '../token-fixtures.ts';

const browser = useBrowser();
// The seed's Jessica Park, whose PII G46 removes, and Tony
// Stark, the organization admin who reads every page here.
const JESSICA_PARK = 'zyGBRshxOnKHUfcyFRqowg';
const TONY_STARK = 'XXZruirZyAOoRpNxaDnpSA';
const REMOVED = '/api/identities/' + JESSICA_PARK + '/pii';
const HELD = '/api/identities/' + TONY_STARK + '/pii';
// The roster, which names the people on every page.
const ROSTER = '/api/organizations/' + STARK_ORGANIZATION
    + '/memberships/';
// How long a page that read its people waits for a read
// it should not send.
const QUIET_MS = 500;

// G46 through the API on the test origin, by her own
// token: the pages under test read, and none of them
// removes.
async function removeJessicaParkPii(origin: Origin): Promise<void> {
    const removed = await handleRequest(origin.db, apiRequest({
        method: 'DELETE',
        path: '/identities/' + JESSICA_PARK + '/pii',
        token: await organizationToken(
            JESSICA_PARK, STARK_ORGANIZATION,
        ),
    }));
    assertStrictEquals(removed.status, HTTP_NO_CONTENT);
}

// Resolves once the page is first answered at `path`, under
// any query.
function answeredAtPath(page: Page, path: string): Promise<void> {
    let off = (): void => {};
    const answered = new Promise<void>((resolve) => {
        off = page.session.client.on(
            'Network.responseReceived',
            (params, sessionId) => {
                if (sessionId !== page.session.sessionId) return;
                const { response } = params as {
                    readonly response: { readonly url: string };
                };
                if (new URL(response.url).pathname === path) {
                    resolve();
                }
            },
        );
    });
    return withTimeout(answered, 'answered at ' + path, 30_000)
        .finally(() => off());
}

// Each page that names people, the read that names them,
// the panel it opens on the person, and what that panel
// calls her once her PII is gone.
type Load = {
    readonly key: string;
    readonly query?: string;
    readonly waitsOn: string;
    readonly panel?: { readonly name: string; readonly says: string };
};

function loads(flowId: string): readonly Load[] {
    return [
        { key: 'identities', waitsOn: ROSTER },
        {
            key: 'identities', query: 'id=' + JESSICA_PARK,
            waitsOn: ROSTER,
            panel: {
                name: '#identity-panel h2',
                says: 'Jessica Park',
            },
        },
        { key: 'members', waitsOn: ROSTER },
        {
            key: 'members', query: 'id=' + JESSICA_PARK,
            waitsOn: ROSTER,
            panel: {
                name: '#member-panel h2',
                says: 'Jessica Park',
            },
        },
        { key: 'ideas', waitsOn: ROSTER },
        { key: 'workbox', waitsOn: ROSTER },
        {
            key: 'flow-detail', query: 'flowId=' + flowId,
            waitsOn: ROSTER,
        },
        {
            key: 'flow-stats', query: 'flowId=' + flowId,
            waitsOn: ROSTER,
        },
    ];
}

Deno.test('no page load asks for PII that was removed (G46)',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await removeJessicaParkPii(origin);
        const flowId = await flowIdNamed(origin, ONBOARDING);
        const asked: string[] = [];
        for (const load of loads(flowId)) {
            const label = load.query === undefined
                ? load.key
                : load.key + '?' + load.query;
            const requests = recordRequests(page);
            try {
                const read = answeredAtPath(page, load.waitsOn);
                await page.navigate(registryUrl(
                    origin.baseUrl, load.key, load.query,
                ));
                await page.ready(load.key);
                await read;
                if (load.panel !== undefined) {
                    await page.until(
                        `document.querySelector(${
                            JSON.stringify(load.panel.name)
                        })?.textContent.trim() === ${
                            JSON.stringify(load.panel.says)
                        }`,
                        label + ' names her ' + load.panel.says,
                    );
                }
                await new Promise((done) =>
                    setTimeout(done, QUIET_MS));
            } finally {
                requests.off();
            }
            if (sentTo(requests.sent, REMOVED).length > 0) {
                asked.push(label);
            }
        }
        assertEquals(asked, []);
    });
});

Deno.test('the palette asks for no PII that was removed (G46)',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        await removeJessicaParkPii(origin);
        await page.navigate(registryUrl(origin.baseUrl, 'dashboard'));
        await page.ready('dashboard');
        const requests = recordRequests(page);
        try {
            await page.evaluate(
                `document.dispatchEvent(new KeyboardEvent('keydown',`
                + ` { key: 'k', ctrlKey: true, bubbles: true }))`,
            );
            await page.until(
                `document.querySelectorAll(`
                + `'#command-palette-listbox .command-palette-item')`
                + `.length > 0`,
                "the palette's index",
            );
        } finally {
            requests.off();
        }
        assertStrictEquals(sentTo(requests.sent, ROSTER).length, 1);
        assertStrictEquals(sentTo(requests.sent, HELD).length, 0);
        assertStrictEquals(sentTo(requests.sent, REMOVED).length, 0);
    });
});
