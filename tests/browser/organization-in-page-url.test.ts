import {
    assert, assertEquals, assertFalse, assertStrictEquals,
} from '@std/assert';
import {
    ORGANIZATION_TWO, STARK_ORGANIZATION,
} from '../../api/mock-data/seed-constants.ts';
import {
    signIn, startOrigin, stays, useBrowser, withAdminPage,
    withHeldRequests, withTimeout, type Origin, type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { TEST_COMMIT } from '../fixtures/running-commit.ts';
import { pollUntil } from '../../web-app/app/cdp-client.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';

const browser = useBrowser();
// Seed index 0, so a Stark idea.
const STARK_IDEA = 'YvOylAxOjQcgmNmsSoVBPQ';
// The second idea on Wayne's list. The panel opens the first
// card unasked, so only a later one shows the address chose.
const WAYNE_IDEA = 'pYmalQFqpoXdbpYAJfOswA';
const WAYNE_IDEA_TITLE = 'Real-time Analytics Dashboard';
const WAYNE_IDEA_QUERY = 'id=' + WAYNE_IDEA
    + '&organization=' + ORGANIZATION_TWO;
// A Wayne-only member of the seed.
const WAYNE_MEMBER_EMAIL = seedAddress('mike.thompson');
const ACTIVE_ORGANIZATION =
    `localStorage.getItem(`
    + `'fusion-angle:active-organization-id')`;
const ADDRESS_ORGANIZATION =
    `new URLSearchParams(location.search)`
    + `.get('organization')`;
const CONTENT_TEXT =
    `document.querySelector('.page-content').textContent`;
const SWITCH_BUTTON =
    `document.querySelector('[data-switch-organization-btn]')`
    + ` !== null`;
const RETRY_BUTTON =
    `document.querySelector('[data-retry-btn]') !== null`;
// How long the first organization lookup stays held while
// the content must show no error state.
const LOOKUP_HELD_MS = 1_000;
// A rejection the test raises unhandled in the page, to
// prove the exception collector hears it.
const LIVENESS_PROBE = 'collector liveness probe';
const PROBE_COLLECTED_MS = 5_000;
const isProbe = (description: string): boolean =>
    description.startsWith('Error: ' + LIVENESS_PROBE);
const ORGANIZATION_SWITCHER = '.org-switcher';
const VISIBILITY = 'document.visibilityState';
// The key that picks Wayne Enterprises by type-ahead.
const WAYNE_KEY = { key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 };

// withAdminPage, signed in as another seeded member.
async function withPageAs(
    email: string,
    fn: (page: Page, origin: Origin) => Promise<void>,
): Promise<void> {
    await withTimeout((async () => {
        const origin = await startOrigin({ commit: TEST_COMMIT });
        try {
            const page = await browser.get().newPage();
            try {
                await signIn(page, origin, email);
                await fn(page, origin);
            } finally {
                await browser.get().disposeContext(
                    page.contextId,
                );
            }
        } finally {
            await origin.close();
        }
    })(), 'withPageAs');
}

// From Stark's ideas page, a person chooses Wayne in the
// header's organization switcher by keyboard: a click
// focuses the select and opens its list, Escape closes the
// list, and W picks the option it begins. Headless Chrome's
// list takes no input of its own. The page must read
// `visibility` as W goes. The switch passes through '/' to
// the Dashboard, and no document on the way may surface a
// fault: no toast naming a skipped view transition, and no
// uncaught exception.
async function assertHeaderSwitchSurfacesNoFault(
    page: Page,
    visibility: DocumentVisibilityState,
): Promise<void> {
    const exceptions: string[] = [];
    const off = page.session.client.on(
        'Runtime.exceptionThrown',
        (params, sessionId) => {
            if (sessionId !== page.session.sessionId) return;
            const { exceptionDetails } = params as {
                readonly exceptionDetails: {
                    readonly text: string;
                    readonly exception?: {
                        readonly description?: string;
                    };
                };
            };
            exceptions.push(
                exceptionDetails.exception?.description
                    ?? exceptionDetails.text,
            );
        },
    );
    try {
        await page.click(ORGANIZATION_SWITCHER);
        await page.key('Escape');
        assertStrictEquals(
            await page.evaluate<string>(VISIBILITY), visibility,
        );
        await page.session.send(
            'Input.dispatchKeyEvent',
            { type: 'keyDown', text: WAYNE_KEY.key, ...WAYNE_KEY },
        );
        await page.session.send(
            'Input.dispatchKeyEvent', { type: 'keyUp', ...WAYNE_KEY },
        );
        // The address gains the organization only once the
        // Dashboard boots, so this waits past the old page.
        await page.until<boolean>(
            `${ADDRESS_ORGANIZATION} === ${
                JSON.stringify(ORGANIZATION_TWO)}`,
            'the address in Wayne',
        );
        await page.ready('dashboard');
        assertStrictEquals(
            await page.evaluate<string>(
                `document.querySelector(${
                    JSON.stringify(ORGANIZATION_SWITCHER)}).value`,
            ),
            ORGANIZATION_TWO,
        );
        assertEquals(
            await page.evaluate<string[]>(
                `[...document.querySelectorAll('.toast')]`
                + `.map(t => t.textContent)`
                + `.filter(t => /InvalidStateError`
                + `|Transition was aborted/.test(t))`,
            ),
            [],
        );
        // Events arrive in order, so once the probe's
        // rejection is in, any fault the switch raised before
        // it is too; and it proves the collector hears the
        // page the switch landed on.
        await page.evaluate<unknown>(
            `void Promise.reject(new Error(${
                JSON.stringify(LIVENESS_PROBE)}))`,
        );
        await pollUntil(
            'the liveness probe collected',
            PROBE_COLLECTED_MS,
            () => Promise.resolve(exceptions.some(isProbe) || null),
        );
        assertEquals(exceptions.filter((e) => !isProbe(e)), []);
    } finally {
        off();
    }
}

Deno.test(
    'an organization-scoped page gains its organization'
    + ' in the address',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
            await page.ready('ideas');
            assertStrictEquals(
                await page.evaluate<string>(ACTIVE_ORGANIZATION),
                STARK_ORGANIZATION,
            );
            assertStrictEquals(
                await page.evaluate<string>(ADDRESS_ORGANIZATION),
                STARK_ORGANIZATION,
            );
            await page.navigate(registryUrl(
                origin.baseUrl, 'ideas', 'id=' + STARK_IDEA,
            ));
            await page.ready('ideas');
            assertStrictEquals(
                await page.evaluate<string>(
                    `new URLSearchParams(location.search)`
                    + `.get('id')`,
                ),
                STARK_IDEA,
            );
            assertStrictEquals(
                await page.evaluate<string>(ADDRESS_ORGANIZATION),
                STARK_ORGANIZATION,
            );
        });
    },
);

Deno.test(
    "another of the viewer's organizations offers the switch",
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
            await page.ready('ideas');
            assertStrictEquals(
                await page.evaluate<string>(ACTIVE_ORGANIZATION),
                STARK_ORGANIZATION,
            );
            await page.navigate(registryUrl(
                origin.baseUrl, 'ideas', WAYNE_IDEA_QUERY,
            ));
            await page.waitFor('[data-switch-organization-btn]');
            assert(await page.evaluate<boolean>(
                `${CONTENT_TEXT}.includes(${JSON.stringify(
                    'This page is in Wayne Enterprises',
                )})`,
            ));
            assert(await page.evaluate<boolean>(
                `${CONTENT_TEXT}.includes(${JSON.stringify(
                    "You're currently viewing Stark Industries.",
                )})`,
            ));
            assertFalse(await page.evaluate<boolean>(RETRY_BUTTON));
            assertStrictEquals(
                await page.evaluate<string>('location.search'),
                '?' + WAYNE_IDEA_QUERY,
            );
            assertStrictEquals(
                await page.evaluate<string>(ACTIVE_ORGANIZATION),
                STARK_ORGANIZATION,
            );
            await page.click('[data-switch-organization-btn]');
            await page.ready('ideas');
            assertStrictEquals(
                await page.evaluate<string>(ACTIVE_ORGANIZATION),
                ORGANIZATION_TWO,
            );
            await page.until<boolean>(
                `document.querySelector('#idea-panel h2')`
                + `?.textContent.trim() === ${
                    JSON.stringify(WAYNE_IDEA_TITLE)
                }`,
                'the Wayne idea open',
            );
            assertStrictEquals(
                await page.evaluate<string>(ADDRESS_ORGANIZATION),
                ORGANIZATION_TWO,
            );
        });
    },
);

Deno.test(
    'an organization switch from the header surfaces no fault',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
            await page.ready('ideas');
            await page.waitFor(ORGANIZATION_SWITCHER);
            await assertHeaderSwitchSurfacesNoFault(page, 'visible');
        });
    },
);

Deno.test(
    'a switch made while the page is hidden surfaces no fault',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
            await page.ready('ideas');
            await page.waitFor(ORGANIZATION_SWITCHER);
            const cover = await browser.get().newPageIn(
                page.contextId,
            );
            try {
                // Focus emulation keeps a page visible behind
                // the page in front of it.
                await page.session.send(
                    'Emulation.setFocusEmulationEnabled',
                    { enabled: false },
                );
                await page.until<boolean>(
                    `${VISIBILITY} === 'hidden'`,
                    'the page hidden',
                );
                await assertHeaderSwitchSurfacesNoFault(
                    page, 'hidden',
                );
                assertStrictEquals(
                    await page.evaluate<string>(VISIBILITY),
                    'hidden',
                );
            } finally {
                await cover.close();
            }
        });
    },
);

Deno.test(
    "a foreign organization's page shows no access and no name",
    async () => {
        await withPageAs(WAYNE_MEMBER_EMAIL, async (page, origin) => {
            await page.navigate(registryUrl(
                origin.baseUrl, 'ideas',
                'organization=' + STARK_ORGANIZATION,
            ));
            await page.until<boolean>(
                `[...document.querySelectorAll('.page-content a')]`
                + `.some(a => a.textContent.trim()`
                + ` === 'Go to Dashboard')`,
                'the Go to Dashboard link',
            );
            assert(await page.evaluate<boolean>(
                `${CONTENT_TEXT}.includes(${JSON.stringify(
                    "You don't have access to this page",
                )})`,
            ));
            assertFalse(await page.evaluate<boolean>(
                `${CONTENT_TEXT}.includes(${JSON.stringify(
                    'Stark Industries',
                )})`,
            ));
            assertFalse(await page.evaluate<boolean>(
                `${CONTENT_TEXT}.includes(${JSON.stringify(
                    STARK_ORGANIZATION,
                )})`,
            ));
            assertFalse(await page.evaluate<boolean>(SWITCH_BUTTON));
        });
    },
);

Deno.test(
    'a failed organization lookup shows the error state',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
            await page.ready('ideas');
            assertStrictEquals(
                await page.evaluate<string>(ACTIVE_ORGANIZATION),
                STARK_ORGANIZATION,
            );
            await withHeldRequests(
                page,
                '*/identities/*/organizations/*',
                () => true,
                async (hold) => {
                    await page.navigate(registryUrl(
                        origin.baseUrl, 'ideas',
                        WAYNE_IDEA_QUERY,
                    ));
                    // The boot waits on the lookup, so while it
                    // is held no error state may show.
                    const lookup = await hold.next();
                    assertFalse(
                        await page.evaluate<boolean>(RETRY_BUTTON),
                    );
                    await stays(page, RETRY_BUTTON, LOOKUP_HELD_MS);
                    await hold.fail(lookup);
                    // next() throws when no request arrives
                    // within its bound, so the loop ends.
                    while (
                        !(await page.evaluate<boolean>(RETRY_BUTTON))
                    ) {
                        await hold.fail(await hold.next());
                    }
                },
            );
            assertFalse(await page.evaluate<boolean>(SWITCH_BUTTON));
        });
    },
);
