// A brand-new organization holds nothing but its one
// organization admin. Every page that person can reach is
// read here, as they see it: each is ready, throws nothing,
// logs no error, shows no error state, is answered no 5xx,
// and fits a phone. The design's four fixes for an empty
// organization (Pages in an empty organization) show.

import { assert, assertEquals, assertStrictEquals } from '@std/assert';
import { requestHandlerFor } from '../../api/api.ts';
import { basicAuthorization } from '../../api/authentication.ts';
import {
    login,
    registryUrl,
} from '../../web-app/app/browser-drive.ts';
import { PAGE_REGISTRY } from '../../web-app/app/page-registry.ts';
import { decodeAccessToken } from
    '../../shared/access-token-decode.ts';
import { bytesToBase64Url } from '../../shared/base64url.ts';
import { sha256Bytes } from '../../shared/digest.ts';
import { HTTP_ACCEPTED, HTTP_OK } from '../../shared/http-errors.ts';
import type { Id } from '../../shared/types.ts';
import { apiRequest } from '../http-fixtures.ts';
import { TEST_COMMIT } from '../fixtures/running-commit.ts';
import {
    type Origin,
    type Page,
    startOrigin,
    stays,
    useBrowser,
    withTimeout,
} from './fixtures.ts';

const browser = useBrowser();

const EMAIL = 'grace.hopper@example.com';
const NAME = 'Grace Hopper';
const ORGANIZATION_NAME = 'Compiler Works';
const PASSWORD = 'correct horse battery staple';
const CLIENT = 'web-app';
const VERIFIER = 'pkce-verifier-empty-organization';

// How long a ready page is watched for a late fault.
const QUIET_MS = 500;

const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 800;

// The design's words.
const NO_OBJECTIVES = 'No objectives yet. Add one on the'
    + ' Organization page.';
const NO_FLOWS = 'No flows available';
const ABSENT = '—';

const SIGN_UP_LINK =
    /#sign-up=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/;

// Every page a signed-in person reaches, and the two public
// pages a signed-in person is shown in the sidebar.
const WALKED: readonly string[] = [
    ...Object.keys(PAGE_REGISTRY).filter(
        (key) => PAGE_REGISTRY[key]!.requiresAuth !== false,
    ),
    'api-documentation',
    'design-system',
];

// A page that shows one idea or one flow goes to its list
// when the organization has none to show.
const LANDS_ON: Readonly<Record<string, string>> = {
    'idea-convert': 'ideas',
    'flow-detail': 'flows',
    'flow-stats': 'flows',
};

// Pages that draw an error state and an error toast as
// samples of their own.
const SAMPLES_ERRORS: readonly string[] = ['design-system'];

// The new person's id, where a page needs one to load.
function queryOf(key: string, person: Id): string | undefined {
    return key === 'identity-tokens' || key === 'identity-providers'
        ? 'identityId=' + person
        : undefined;
}

function authParamOf(response: Response, name: string): string {
    const info = response.headers.get('authentication-info');
    const match = info === null
        ? null
        : new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(info);
    if (match === null || match[1] === undefined) {
        throw new Error('authentication-info lacks ' + name);
    }
    return match[1];
}

// A stranger signs up over the API, on the origin's own
// ledger and mail: asks, follows the link, and spends the
// code. Answers the new person's id. No request passes the
// origin's listener, so none counts against its throttle.
async function signedUp(origin: Origin): Promise<Id> {
    const handle = requestHandlerFor(TEST_COMMIT, origin.mail);
    const asked = await handle(origin.db, apiRequest({
        method: 'POST',
        path: '/authentication/sign-ups/',
        body: { email: EMAIL },
    }));
    await asked.body?.cancel();
    assertStrictEquals(asked.status, HTTP_ACCEPTED);
    await origin.mail.supervisor.settled();
    const mailed = origin.sender.messages.find(
        (message) => message.to === EMAIL,
    );
    const token = mailed === undefined
        ? undefined
        : SIGN_UP_LINK.exec(mailed.text)?.[1];
    if (token === undefined) throw new Error('no sign-up link');

    const authorized = await handle(origin.db, apiRequest({
        method: 'POST',
        path: '/authentication/authorize',
        headers: { authorization: basicAuthorization(token, PASSWORD) },
        body: {
            method: 'sign-up',
            client_id: CLIENT,
            code_challenge: bytesToBase64Url(
                await sha256Bytes(VERIFIER),
            ),
            code_challenge_method: 'S256',
            name: NAME,
            organization_name: ORGANIZATION_NAME,
        },
    }));
    await authorized.body?.cancel();
    assertStrictEquals(authorized.status, HTTP_OK);

    const granted = await handle(origin.db, apiRequest({
        method: 'POST',
        path: '/authentication/token',
        headers: {
            authorization: basicAuthorization(
                authParamOf(authorized, 'code'), VERIFIER,
            ),
        },
        body: { grant_type: 'authorization_code', client_id: CLIENT },
    }));
    await granted.body?.cancel();
    assertStrictEquals(granted.status, HTTP_OK);
    return decodeAccessToken(authParamOf(granted, 'access_token')).sub;
}

// What went wrong on the page while recording, each named by
// the page it was on.
type Faults = {
    readonly seen: string[];
    on(key: string): void;
    off(): void;
};

function recordFaults(page: Page): Faults {
    const seen: string[] = [];
    let on = '';
    const mine = (sessionId: string | undefined): boolean =>
        sessionId === page.session.sessionId;
    const offs = [
        page.session.client.on(
            'Runtime.exceptionThrown',
            (params, sessionId) => {
                if (!mine(sessionId)) return;
                const { exceptionDetails } = params as {
                    readonly exceptionDetails: {
                        readonly text: string;
                        readonly exception?: {
                            readonly description?: string;
                        };
                    };
                };
                seen.push(`${on}: exception ${
                    exceptionDetails.exception?.description
                        ?? exceptionDetails.text}`);
            },
        ),
        page.session.client.on(
            'Runtime.consoleAPICalled',
            (params, sessionId) => {
                if (!mine(sessionId)) return;
                const call = params as { readonly type: string };
                if (call.type === 'error') {
                    seen.push(`${on}: console ${JSON.stringify(params)}`);
                }
            },
        ),
        page.session.client.on(
            'Network.responseReceived',
            (params, sessionId) => {
                if (!mine(sessionId)) return;
                const { response } = params as {
                    readonly response: {
                        readonly status: number;
                        readonly url: string;
                    };
                };
                if (response.status >= 500) {
                    seen.push(`${on}: ${response.status} ${
                        new URL(response.url).pathname}`);
                }
            },
        ),
    ];
    return {
        seen,
        on: (key) => {
            on = key;
        },
        off: () => {
            for (const off of offs) off();
        },
    };
}

// An error state or an error toast the page shows.
const ERROR_SHOWN = `[...document.querySelectorAll(
    '.state-icon-error, [data-retry-btn], .toast-error')].length`;

// Opens `key` and waits until the page it lands on is ready.
async function opened(
    page: Page,
    origin: Origin,
    key: string,
    person: Id,
): Promise<void> {
    await page.navigate(
        registryUrl(origin.baseUrl, key, queryOf(key, person)),
    );
    const landed = LANDS_ON[key] ?? key;
    const path = new URL(registryUrl(origin.baseUrl, landed)).pathname;
    await page.until(
        `location.pathname === ${JSON.stringify(path)}`,
        `${key} on ${landed}`,
    );
    await page.ready(landed);
}

// The new organization admin, signed in on a page of their
// own, on an origin whose ledger holds their sign-up.
async function withNewOrganization(
    name: string,
    fn: (page: Page, origin: Origin, person: Id) => Promise<void>,
): Promise<void> {
    await withTimeout((async () => {
        const origin = await startOrigin({ commit: TEST_COMMIT });
        try {
            const person = await signedUp(origin);
            const page = await browser.get().newPage();
            try {
                await fn(page, origin, person);
            } finally {
                await browser.get().disposeContext(page.contextId);
            }
        } finally {
            await origin.close();
        }
    })(), name);
}

async function signInAsNew(page: Page, origin: Origin): Promise<void> {
    await login(
        page.session.client, origin.baseUrl, EMAIL, PASSWORD,
        page.session.sessionId,
    );
}

Deno.test('every page of a new organization is ready and clean',
async () => {
    await withNewOrganization('every page', async (page, origin, person) => {
        const faults = recordFaults(page);
        try {
            faults.on('sign-in');
            await signInAsNew(page, origin);
            const shown: string[] = [];
            for (const key of WALKED) {
                faults.on(key);
                await opened(page, origin, key, person);
                // A page may fail a read after it is ready: it
                // is kept a while, so a late error state,
                // exception, or console error is its own. A
                // page that samples errors keeps its address.
                const samples = SAMPLES_ERRORS.includes(key);
                await stays(
                    page, samples ? 'location.href' : ERROR_SHOWN,
                    QUIET_MS,
                ).catch((e: Error) => {
                    throw new Error(`${key}: ${e.message}`);
                });
                if (samples) continue;
                const errors = await page.evaluate<number>(ERROR_SHOWN);
                if (errors > 0) shown.push(`${key}: ${errors} errors`);
            }
            assertEquals(faults.seen, []);
            assertEquals(shown, []);
        } finally {
            faults.off();
        }
    });
});

Deno.test('a new organization shows its four empty fixes',
async () => {
    await withNewOrganization('four fixes', async (page, origin, person) => {
        await signInAsNew(page, origin);

        // Dashboard: the Objectives card says there are none,
        // and where to add one.
        await opened(page, origin, 'dashboard', person);
        const note = await page.until<{
            text: string; href: string;
        }>(`(() => {
            const link = [...document.querySelectorAll('a')].find(
                (a) => a.textContent.trim()
                    === 'Add one on the Organization page.');
            return link === undefined ? null : {
                text: link.parentElement.textContent
                    .replace(/\\s+/g, ' ').trim(),
                href: link.href,
            };
        })()`, 'the objectives note');
        assertStrictEquals(note.text, NO_OBJECTIVES);
        assertStrictEquals(
            new URL(note.href).pathname, '/organization/index.html',
        );

        // Members: the row draws no empty pill, and the detail
        // no lone dot under the name.
        await opened(page, origin, 'members', person);
        const row = `[data-member-id="${person}"]`;
        await page.waitFor(`#member-list ${row}`);
        assertStrictEquals(
            await page.evaluate<number>(
                `document.querySelector('#member-list ${row}'`
                + ` + ' .list-detail-row-badges').childElementCount`,
            ),
            0,
        );
        await page.until(
            `[...document.querySelectorAll('#member-panel h2')]`
            + `.some((h) => h.textContent.trim() === ${
                JSON.stringify(NAME)})`,
            'the member detail',
        );
        assert(!(await page.evaluate<string>(
            `document.querySelector('#member-panel').textContent`,
        )).includes('•'), 'a dot in the member detail');

        // Organization: the name alone, and a dash for the
        // billing date.
        await opened(page, origin, 'organization', person);
        assertStrictEquals(
            await page.until<string>(
                `[...document.querySelectorAll('h2')].map(`
                + `(h) => h.textContent.replace(/\\s+/g, ' ').trim())`
                + `.find((text) => text.startsWith(${
                    JSON.stringify(ORGANIZATION_NAME)})) ?? null`,
                'the organization name',
            ),
            ORGANIZATION_NAME,
        );
        assertStrictEquals(
            await page.until<string>(`(() => {
                const cell = [...document.querySelectorAll(
                    '.stat-cell')].find((each) => each.textContent
                        .includes('Next Billing'));
                return cell?.querySelector('p')
                    ?.textContent.trim() ?? null;
            })()`, 'the billing date'),
            ABSENT,
        );

        // Workbox: no flow to start a work order from.
        await opened(page, origin, 'workbox', person);
        await page.click('#create-work-order-btn');
        assertStrictEquals(
            await page.until<string>(
                `(() => {
                    const menu = document.querySelector(
                        '#create-work-order-dropdown');
                    return menu && !menu.classList.contains('hidden')
                        ? menu.textContent.trim() : null;
                })()`,
                'the create menu',
            ),
            NO_FLOWS,
        );
    });
});

// The page's own width, and the innermost elements that run
// past the window, which a failure names.
const WIDTH_OF = `(() => {
    const root = document.documentElement;
    const past = [...document.querySelectorAll('body *')]
        .filter((each) => each.checkVisibility()
            && each.getBoundingClientRect().right
                > root.clientWidth + 1);
    return {
        width: root.scrollWidth,
        past: past
            .filter((each) => !past.some((other) =>
                other !== each && each.contains(other)))
            .slice(0, 5)
            .map((each) => each.localName + ' '
                + (each.getAttribute('class') ?? '')),
    };
})()`;

// The window is a phone's before the first page loads: a page
// resized across 768px slides its column over, and would be
// measured mid-slide.
Deno.test(`no page of a new organization outgrows a ${PHONE_WIDTH}`
    + ' px phone', async () => {
    await withNewOrganization('phone', async (page, origin, person) => {
        await page.setViewport(PHONE_WIDTH, PHONE_HEIGHT, false);
        await signInAsNew(page, origin);
        const wide: string[] = [];
        for (const key of WALKED) {
            await opened(page, origin, key, person);
            const seen = await page.evaluate<{
                width: number; past: readonly string[];
            }>(WIDTH_OF);
            if (seen.width > PHONE_WIDTH) {
                wide.push(`${key} is ${seen.width} wide: ${
                    seen.past.join(', ')}`);
            }
        }
        assertEquals(wide, []);
    });
});
