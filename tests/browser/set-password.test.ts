// Forgot password on the sign-in page, and the page a mailed
// link opens. The link's token is a live secret held by the
// browser alone: it leaves the address bar before the page's
// own request (boot's probe and the module's fetch come
// first) and is never stored, sent in a URL, or written to
// the page or a log.

import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    type Origin,
    type Page,
    type PausedRequest,
    passwordOf,
    SECOND_EMAIL,
    signIn,
    startOrigin,
    stays,
    useBrowser,
    withAdminPage,
    withHeldRequests,
    withTimeout,
} from './fixtures.ts';
import {
    ELEMENT_TIMEOUT_MS,
    login,
    registryUrl,
} from '../../web-app/app/browser-drive.ts';
import { pollUntil } from '../../web-app/app/cdp-client.ts';
import { TEST_COMMIT } from '../fixtures/running-commit.ts';
import { seedPersonIdentity } from '../identity-fixtures.ts';
import { generateIdentifier } from '../../shared/identifier.ts';
import {
    HTTP_ACCEPTED,
    HTTP_CONFLICT,
    HTTP_INTERNAL_ERROR,
    HTTP_TOO_MANY_REQUESTS,
    HTTP_UNAUTHORIZED,
} from '../../shared/http-errors.ts';
import { STORAGE_KEY_ACTIVE_ORGANIZATION_ID } from
    '../../client/session-storage-keys.ts';

const browser = useBrowser();

// The design's words (Pages).
const NOTICE = 'If an account uses that address, a link to set'
    + ' a password is on its way.';
const REFUSAL = 'This link is no longer valid. Ask for a new one.';
// The page's words where the password is set and the sign-in
// after it did not finish, and for a contended or throttled
// redemption and an address asked for too often.
const UNFINISHED = 'Your password was set, but sign-in did not'
    + ' finish. Sign in to continue.';
const CONTENDED = 'Your password was not set. Please try again.';
const THROTTLED = 'Too many attempts. Wait a minute, then try again.';
const ASKED_TOO_OFTEN = 'Too many requests. Wait a while, then try'
    + ' again.';
const MEMBER_NAME = `document.querySelector('#sidebar-member-name')`
    + `?.textContent?.trim() || null`;
const ADMIN_NAME = 'Tony Stark';
const SECOND_NAME = 'Sarah Chen';

const NEW_PASSWORD = 'correct horse battery staple';
const UNKNOWN_EMAIL = 'nobody.here@example.com';
const NEWCOMER_EMAIL = 'ann.newcomer@example.com';
// The forgot counter's allowance per address in an hour.
const FORGOT_MAIL_LIMIT = 3;
// Long enough for a request the page sends to reach CDP.
const QUIET_MS = 500;

const AUTHORIZE_PATH = '/api/authentication/authorize';
const TOKEN_PATH = '/api/authentication/token';
const TICKETS_PATH = '/api/authentication/password-tickets/';
const MAILED_LINK = new RegExp(
    String.raw`\S+/auth/set-password\.html`
    + String.raw`#token=[A-Za-z0-9_-]{43}(?:&name)?`,
);

const NOT_HIDDEN = (selector: string): string =>
    `(() => {
        const el = document.querySelector(${
            JSON.stringify(selector)});
        return !!el && !el.classList.contains('hidden');
    })()`;

const ACTIVE_ID = `document.activeElement?.id ?? ''`;

const TEXT_OF = (selector: string): string =>
    `(document.querySelector(${JSON.stringify(selector)})`
    + `?.textContent?.trim() ?? '')`;

// One origin and one signed-out page, released whatever the
// body does.
async function withSignedOutPage(
    name: string,
    fn: (page: Page, origin: Origin) => Promise<void>,
): Promise<void> {
    await withTimeout((async () => {
        const origin = await startOrigin({ commit: TEST_COMMIT });
        try {
            const page = await browser.get().newPage();
            try {
                await fn(page, origin);
            } finally {
                await browser.get().disposeContext(
                    page.contextId,
                );
            }
        } finally {
            await origin.close();
        }
    })(), name);
}

// A request the page sent, as CDP saw it leave.
type SentRequest = {
    readonly method: string;
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly postData: string;
};

// Every request the page sends while recording.
function recordRequests(page: Page): {
    readonly sent: SentRequest[];
    off(): void;
} {
    const sent: SentRequest[] = [];
    const off = page.session.client.on(
        'Network.requestWillBeSent',
        (params, sessionId) => {
            if (sessionId !== page.session.sessionId) return;
            const event = params as {
                readonly request: {
                    readonly method: string;
                    readonly url: string;
                    readonly headers: Record<string, string>;
                    readonly postData?: string;
                };
            };
            sent.push({
                method: event.request.method,
                url: event.request.url,
                headers: event.request.headers,
                postData: event.request.postData ?? '',
            });
        },
    );
    return { sent, off };
}

// The text of every console call the page makes while
// recording.
function recordConsole(page: Page): {
    readonly lines: string[];
    off(): void;
} {
    const lines: string[] = [];
    const off = page.session.client.on(
        'Runtime.consoleAPICalled',
        (params, sessionId) => {
            if (sessionId !== page.session.sessionId) return;
            lines.push(JSON.stringify(params));
        },
    );
    return { lines, off };
}

function sentTo(
    sent: readonly SentRequest[],
    path: string,
): SentRequest[] {
    return sent.filter(
        (request) => new URL(request.url).pathname === path,
    );
}

// The set-password link the forgot door mailed to `email`
// since `before` messages.
function linkMailedTo(
    origin: Origin,
    email: string,
    before: number,
): URL {
    const message = origin.sender.messages.slice(before).find(
        (sent) => sent.to === email,
    );
    if (message === undefined) {
        throw new Error(`no link mailed to ${email}`);
    }
    const found = MAILED_LINK.exec(message.text);
    if (found === null) {
        throw new Error('the mail holds no set-password link');
    }
    return new URL(found[0]);
}

// Asks the forgot door for `email` the way the page does,
// and answers the link it mailed.
async function mailedLink(
    origin: Origin,
    email: string,
): Promise<URL> {
    const before = origin.sender.messages.length;
    const answered = await fetch(
        origin.baseUrl + TICKETS_PATH, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'operation-id': generateIdentifier(),
            },
            body: JSON.stringify({ email }),
        },
    );
    await answered.body?.cancel();
    assertStrictEquals(answered.status, HTTP_ACCEPTED);
    await origin.mail.supervisor.settled();
    return linkMailedTo(origin, email, before);
}

function tokenOf(link: URL): string {
    const token = new URLSearchParams(link.hash.slice(1))
        .get('token');
    if (token === null) throw new Error('the link holds no token');
    return token;
}

// A mailed link names the public origin; the test follows it
// on its own origin, by the link's path and fragment.
function pageAddressOf(
    origin: Origin,
    path: string,
    fragment: string,
): string {
    return origin.baseUrl + path + fragment;
}

async function fill(
    page: Page,
    selector: string,
    value: string,
): Promise<void> {
    const filled = await page.evaluate<boolean>(`(() => {
        const input = document.querySelector(${
            JSON.stringify(selector)});
        if (!input) return false;
        input.focus();
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(
            new Event('input', { bubbles: true }));
        return true;
    })()`);
    assert(filled, `no field ${selector}`);
}

// Whether the token rests anywhere the page can reach: the
// address, both storages, the cookies script can read, the
// title, and the document.
async function tokenAtRest(
    page: Page,
    token: string,
): Promise<boolean> {
    return await page.evaluate<boolean>(`(() => {
        const token = ${JSON.stringify(token)};
        const stored = (storage) => {
            const parts = [];
            for (let i = 0; i < storage.length; i += 1) {
                const key = storage.key(i);
                parts.push(key, storage.getItem(key));
            }
            return parts.join('\\n');
        };
        return [
            location.href,
            stored(localStorage),
            stored(sessionStorage),
            document.cookie,
            document.title,
            document.documentElement.outerHTML,
        ].some((place) => place.includes(token));
    })()`);
}

async function historyHolds(
    page: Page,
    token: string,
): Promise<boolean> {
    const history = await page.session.send(
        'Page.getNavigationHistory',
    ) as { readonly entries: ReadonlyArray<{ url: string }> };
    return history.entries.some(
        (entry) => entry.url.includes(token),
    );
}

async function setPassword(
    page: Page,
    password: string,
    confirmation: string,
): Promise<void> {
    await fill(page, '#new-password', password);
    await fill(page, '#confirm-password', confirmation);
    await page.click('#submit-btn');
}

// The page's submit button is enabled again: the answer to
// the last submission has been shown.
async function answered(page: Page): Promise<void> {
    await page.until(
        `!document.querySelector('#submit-btn')`
        + `?.hasAttribute('disabled')`,
        'submit enabled',
    );
}

async function forgotMode(page: Page): Promise<void> {
    await page.until(
        NOT_HIDDEN('#email')
        + ` && !!document.querySelector('#password-field')`
        + ` && !(${NOT_HIDDEN('#password-field')})`,
        'forgot mode',
    );
}

Deno.test('forgot, the link, a new password, the dashboard',
async () => {
    await withSignedOutPage('forgot and set', async (page, origin) => {
        const wire = recordRequests(page);
        const logged = recordConsole(page);
        try {
            await page.navigate(registryUrl(origin.baseUrl, 'auth'));
            await page.waitFor('#forgot-mode');
            await page.click('#forgot-mode');
            await forgotMode(page);
            const before = origin.sender.messages.length;
            await fill(page, '#email', SECOND_EMAIL);
            await page.click('#submit-btn');
            assertStrictEquals(
                await page.until<string>(
                    `${TEXT_OF('#link-notice')} || null`,
                    'the notice',
                ),
                NOTICE,
            );
            await origin.mail.supervisor.settled();
            const link = linkMailedTo(origin, SECOND_EMAIL, before);
            const token = tokenOf(link);

            await page.navigate(
                pageAddressOf(origin, link.pathname, link.hash),
            );
            await page.waitFor('#new-password');
            assertStrictEquals(
                await page.evaluate<string>('location.hash'), '',
            );
            assertStrictEquals(await tokenAtRest(page, token), false);
            assertStrictEquals(await historyHolds(page, token), false);

            await setPassword(page, NEW_PASSWORD, NEW_PASSWORD);
            await page.until(
                `location.pathname.includes('/dashboard/')`,
                'the dashboard',
            );
            await page.ready('dashboard');
            assertStrictEquals(
                await page.evaluate<string>('location.hash'), '',
            );
            assertStrictEquals(await tokenAtRest(page, token), false);
            assertStrictEquals(await historyHolds(page, token), false);

            assertStrictEquals(
                sentTo(wire.sent, AUTHORIZE_PATH).length, 1,
            );
            for (const request of wire.sent) {
                assert(!request.url.includes(token), request.url);
                assert(!request.postData.includes(token));
                for (const value of Object.values(request.headers)) {
                    assert(!value.includes(token));
                }
            }
            assert(logged.lines.every(
                (line) => !line.includes(token),
            ));
        } finally {
            wire.off();
            logged.off();
        }

        // A browser with no session signs in with the new
        // password.
        const fresh = await browser.get().newPage();
        try {
            await login(
                fresh.session.client, origin.baseUrl, SECOND_EMAIL,
                NEW_PASSWORD, fresh.session.sessionId,
            );
            const path = await fresh.evaluate<string>(
                'location.pathname',
            );
            assert(path.includes('/dashboard/'), path);
        } finally {
            await browser.get().disposeContext(fresh.contextId);
        }
    });
});

Deno.test('a link pasted into its refused tab opens again',
async () => {
    await withSignedOutPage('pasted again', async (page, origin) => {
        const link = await mailedLink(origin, SECOND_EMAIL);
        const token = tokenOf(link);
        const address = pageAddressOf(
            origin, link.pathname, link.hash,
        );
        await page.navigate(address);
        await page.waitFor('#new-password');
        await page.session.send('Page.reload');
        assertStrictEquals(
            await page.until<string>(
                `${TEXT_OF('#set-password-refusal')} || null`,
                'the refusal',
            ),
            REFUSAL,
        );
        const wire = recordRequests(page);
        try {
            // The same link, into the same tab: only the
            // fragment changes, so no document loads.
            await page.navigate(address);
            await page.waitFor('#new-password');
            assertStrictEquals(
                await page.evaluate<string>(TEXT_OF('h2')),
                'Set your password',
            );
            assertStrictEquals(
                await page.evaluate<string>('location.hash'), '',
            );
            assertStrictEquals(await tokenAtRest(page, token), false);
            assertStrictEquals(await historyHolds(page, token), false);
            // The paste made an entry of its own, which the
            // page rewrote in place.
            const opened = origin.baseUrl + link.pathname;
            const history = await page.session.send(
                'Page.getNavigationHistory',
            ) as { readonly entries: ReadonlyArray<{ url: string }> };
            assertEquals(
                history.entries.slice(-2).map((entry) => entry.url),
                [opened, opened],
            );

            await setPassword(page, NEW_PASSWORD, NEW_PASSWORD);
            await page.until(
                `location.pathname.includes('/dashboard/')`,
                'the dashboard',
            );
            await page.ready('dashboard');
            assertStrictEquals(await tokenAtRest(page, token), false);
            assertStrictEquals(await historyHolds(page, token), false);
            assertStrictEquals(
                sentTo(wire.sent, AUTHORIZE_PATH).length, 1,
            );
        } finally {
            wire.off();
        }
    });
});

Deno.test('a spent link shows the refusal and the way to ask again',
async () => {
    await withSignedOutPage('spent link', async (page, origin) => {
        const link = await mailedLink(origin, SECOND_EMAIL);
        const address = pageAddressOf(
            origin, link.pathname, link.hash,
        );
        await page.navigate(address);
        await page.waitFor('#new-password');
        await setPassword(page, NEW_PASSWORD, NEW_PASSWORD);
        await page.until(
            `location.pathname.includes('/dashboard/')`,
            'the dashboard',
        );

        const again = await browser.get().newPage();
        try {
            await again.navigate(address);
            await again.waitFor('#new-password');
            await setPassword(again, NEW_PASSWORD, NEW_PASSWORD);
            assertStrictEquals(
                await again.until<string>(
                    `${TEXT_OF('#set-password-refusal')} || null`,
                    'the refusal',
                ),
                REFUSAL,
            );
            assertStrictEquals(
                await again.evaluate<boolean>(
                    `!!document.querySelector('#new-password')`,
                ),
                false,
            );
            assertStrictEquals(
                await again.evaluate<string>(ACTIVE_ID),
                'ask-again',
            );
            const asked = new URL(await again.evaluate<string>(
                `document.querySelector('#ask-again').href`,
            ));
            assertStrictEquals(asked.pathname, '/auth/index.html');
            assertStrictEquals(asked.search, '?mode=forgot');
            await again.click('#ask-again');
            await again.until(
                `location.pathname === '/auth/index.html'`,
                'the sign-in page',
            );
            await forgotMode(again);
        } finally {
            await browser.get().disposeContext(again.contextId);
        }
    });
});

// Each fragment is no link a ticket mints: none, an empty
// token, the hint alone, a short token, a long one, and one
// of the right length holding a colon, which the
// Authorization line cannot carry.
const NO_LINK_FRAGMENTS = [
    '',
    '#',
    '#name',
    '#token=',
    '#token=abc',
    '#token=' + 'a'.repeat(44),
    '#token=' + 'a'.repeat(42) + ':',
    '#token=' + 'a'.repeat(42) + '%3A&name',
];

Deno.test('a page with no token sends no ticket request',
async () => {
    await withSignedOutPage('no token', async (page, origin) => {
        const wire = recordRequests(page);
        try {
            for (const fragment of NO_LINK_FRAGMENTS) {
                await page.navigate('about:blank');
                await page.navigate(
                    registryUrl(origin.baseUrl, 'set-password')
                    + fragment,
                );
                await page.ready('set-password');
                assertStrictEquals(
                    await page.evaluate<string>(
                        TEXT_OF('#set-password-refusal'),
                    ),
                    REFUSAL,
                    fragment,
                );
                assertStrictEquals(
                    await page.evaluate<boolean>(
                        `!!document.querySelector('form')`,
                    ),
                    false,
                    fragment,
                );
                assertStrictEquals(
                    await page.evaluate<string>('location.hash'),
                    '',
                    fragment,
                );
            }
            await stays(page, 'location.href', QUIET_MS);
            assertEquals(sentTo(wire.sent, AUTHORIZE_PATH), []);
            assertEquals(sentTo(wire.sent, TICKETS_PATH), []);
        } finally {
            wire.off();
        }
    });
});

// Fourteen code points in fifteen UTF-16 units: the page
// counts as the server does.
const FOURTEEN_CODE_POINTS = 'abcdefghijklm\u{1F511}';

Deno.test('a short or mismatched password is refused before sending',
async () => {
    await withSignedOutPage('refused before', async (page, origin) => {
        const link = await mailedLink(origin, SECOND_EMAIL);
        await page.navigate(
            pageAddressOf(origin, link.pathname, link.hash),
        );
        await page.waitFor('#new-password');
        const wire = recordRequests(page);
        try {
            assertStrictEquals(FOURTEEN_CODE_POINTS.length, 15);
            await setPassword(
                page, FOURTEEN_CODE_POINTS, FOURTEEN_CODE_POINTS,
            );
            await page.until(
                NOT_HIDDEN('#new-password-error'),
                'the short refusal',
            );
            await setPassword(
                page, NEW_PASSWORD, NEW_PASSWORD + '!',
            );
            await page.until(
                NOT_HIDDEN('#confirm-password-error'),
                'the mismatch refusal',
            );
            await stays(page, 'location.href', QUIET_MS);
            assertEquals(sentTo(wire.sent, AUTHORIZE_PATH), []);
        } finally {
            wire.off();
        }
    });
});

// Waits until the page has sent `count` authorize requests.
async function authorizeSent(
    sent: readonly SentRequest[],
    count: number,
): Promise<void> {
    await pollUntil(
        `${count} authorize requests`, ELEMENT_TIMEOUT_MS,
        () => Promise.resolve(
            sentTo(sent, AUTHORIZE_PATH).length >= count,
        ),
    );
}

function sentName(request: SentRequest | undefined): unknown {
    if (request === undefined) throw new Error('nothing sent');
    const body = JSON.parse(request.postData) as Record<
        string, unknown
    >;
    return 'name' in body ? body['name'] : undefined;
}

Deno.test('the server asks for a name; a blank one is no name',
async () => {
    await withSignedOutPage('a name', async (page, origin) => {
        await seedPersonIdentity(origin.db, generateIdentifier(), {
            name: '', email: NEWCOMER_EMAIL, phone: '', bio: '',
        });
        const link = await mailedLink(origin, NEWCOMER_EMAIL);
        assert(link.hash.endsWith('&name'), 'the link hints a name');
        // The hint is advisory: without it the page asks for
        // no name, and the server's rule shows the field.
        await page.navigate(pageAddressOf(
            origin, link.pathname, link.hash.replace('&name', ''),
        ));
        await page.waitFor('#new-password');
        assertStrictEquals(
            await page.evaluate<boolean>(NOT_HIDDEN('#name-field')),
            false,
        );
        const wire = recordRequests(page);
        try {
            await setPassword(page, NEW_PASSWORD, NEW_PASSWORD);
            await page.until(
                NOT_HIDDEN('#name-field') + ' && '
                + NOT_HIDDEN('#name-error'),
                'the name asked for',
            );
            await answered(page);

            await fill(page, '#name', '   ');
            await page.click('#submit-btn');
            await authorizeSent(wire.sent, 2);
            await answered(page);
            const blank = sentTo(wire.sent, AUTHORIZE_PATH)[1];
            assertStrictEquals(sentName(blank), undefined);
            assert(await page.evaluate<boolean>(
                NOT_HIDDEN('#name-error'),
            ));

            await fill(page, '#name', '  Ann Newcomer  ');
            await page.click('#submit-btn');
            await page.until(
                `location.pathname.includes('/invitations/')`,
                'the invitations',
            );
            const named = sentTo(wire.sent, AUTHORIZE_PATH)[2];
            assertStrictEquals(sentName(named), 'Ann Newcomer');
        } finally {
            wire.off();
        }
    });
});

Deno.test('a named person told to name themself is asked again'
    + ' without the field', async () => {
    await withSignedOutPage('a hint', async (page, origin) => {
        const link = await mailedLink(origin, SECOND_EMAIL);
        assert(!link.hash.endsWith('&name'), 'no hint for Sarah');
        await page.navigate(pageAddressOf(
            origin, link.pathname, link.hash + '&name',
        ));
        await page.waitFor('#new-password');
        assert(await page.evaluate<boolean>(NOT_HIDDEN('#name-field')));
        const wire = recordRequests(page);
        try {
            await fill(page, '#name', 'Someone Else');
            await setPassword(page, NEW_PASSWORD, NEW_PASSWORD);
            await page.until(
                `!(${NOT_HIDDEN('#name-field')})`
                + ` && ${TEXT_OF('#form-error')} !== ''`,
                'the field hidden',
            );
            await answered(page);
            await page.click('#submit-btn');
            await page.until(
                `location.pathname.includes('/dashboard/')`,
                'the dashboard',
            );
            const sent = sentTo(wire.sent, AUTHORIZE_PATH);
            assertStrictEquals(sentName(sent[0]), 'Someone Else');
            assertStrictEquals(sentName(sent[1]), undefined);
        } finally {
            wire.off();
        }
    });
});

function jsonBody(value: unknown): string {
    return btoa(JSON.stringify(value));
}

Deno.test('a contended, throttled, or failed redemption lets the'
    + ' person try again', async () => {
    await withSignedOutPage('try again', async (page, origin) => {
        const link = await mailedLink(origin, SECOND_EMAIL);
        const token = tokenOf(link);
        await page.navigate(
            pageAddressOf(origin, link.pathname, link.hash),
        );
        await page.waitFor('#new-password');
        await withHeldRequests(
            page, '*' + AUTHORIZE_PATH,
            (request) => request.method === 'POST',
            async (hold) => {
                const fulfill = async (
                    status: number, error: string,
                ): Promise<void> => {
                    await page.session.send('Fetch.fulfillRequest', {
                        requestId: await hold.next(),
                        responseCode: status,
                        responseHeaders: [{
                            name: 'content-type',
                            value: 'application/json',
                        }],
                        body: jsonBody({ error }),
                    });
                };
                await setPassword(page, NEW_PASSWORD, NEW_PASSWORD);
                await fulfill(HTTP_CONFLICT, 'set-password contended');
                assertStrictEquals(
                    await page.until<string>(
                        `${TEXT_OF('#form-error')} || null`,
                        'the contended answer',
                    ),
                    CONTENDED,
                );
                await answered(page);

                await page.click('#submit-btn');
                await fulfill(
                    HTTP_TOO_MANY_REQUESTS, 'too many requests',
                );
                await page.until(
                    `${TEXT_OF('#form-error')} === `
                    + JSON.stringify(THROTTLED),
                    'the throttled answer',
                );
                await answered(page);

                await page.click('#submit-btn');
                await hold.fail(await hold.next());
                await page.until(
                    `document.querySelectorAll('.toast').length > 0`,
                    'the fault toast',
                );
                await answered(page);
                for (const said of [CONTENDED, THROTTLED]) {
                    assert(!said.includes(token));
                }

                hold.stopHolding();
                await page.click('#submit-btn');
                await page.until(
                    `location.pathname.includes('/dashboard/')`,
                    'the dashboard',
                );
            },
        );
    });
});

// The forgot form's card, as a person or a script sees it.
const FORGOT_CARD =
    `document.querySelector('#auth-form-wrapper').outerHTML`;

async function askForLink(
    page: Page,
    origin: Origin,
    email: string,
): Promise<string> {
    await page.navigate(
        registryUrl(origin.baseUrl, 'auth', 'mode=forgot'),
    );
    await forgotMode(page);
    await fill(page, '#email', email);
    await page.click('#submit-btn');
    assertStrictEquals(
        await page.until<string>(
            `${TEXT_OF('#link-notice')} || null`,
            'the notice',
        ),
        NOTICE,
    );
    await answered(page);
    return await page.evaluate<string>(FORGOT_CARD);
}

Deno.test('forgot shows the same page for a known address and an'
    + ' unknown one', async () => {
    await withSignedOutPage('forgot', async (page, origin) => {
        await page.navigate(
            registryUrl(origin.baseUrl, 'auth', 'mode=forgot'),
        );
        await forgotMode(page);
        const wire = recordRequests(page);
        try {
            for (const blank of ['', '   ']) {
                await fill(page, '#email', blank);
                await page.click('#submit-btn');
                await page.until(
                    NOT_HIDDEN('#email-error'), 'the email refusal',
                );
            }
            await stays(page, 'location.href', QUIET_MS);
            assertEquals(sentTo(wire.sent, TICKETS_PATH), []);
        } finally {
            wire.off();
        }

        const known = await askForLink(page, origin, SECOND_EMAIL);
        const unknown = await askForLink(page, origin, UNKNOWN_EMAIL);
        assertStrictEquals(known, unknown);
        await origin.mail.supervisor.settled();
        assertEquals(
            origin.sender.messages.map((message) => message.to),
            [SECOND_EMAIL],
        );
    });
});

// The refusal names no account and is no fault of the
// address typed, so it is the form's alert, and the address
// field is not marked invalid.
Deno.test('forgot says so when an address is asked for too often',
async () => {
    await withSignedOutPage('too often', async (page, origin) => {
        for (let ask = 0; ask < FORGOT_MAIL_LIMIT; ask += 1) {
            await askForLink(page, origin, SECOND_EMAIL);
        }
        await page.navigate(
            registryUrl(origin.baseUrl, 'auth', 'mode=forgot'),
        );
        await forgotMode(page);
        await fill(page, '#email', SECOND_EMAIL);
        await page.click('#submit-btn');
        assertStrictEquals(
            await page.until<string>(
                `${TEXT_OF('#link-alert')} || null`,
                'the throttled refusal',
            ),
            ASKED_TOO_OFTEN,
        );
        await answered(page);
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF('#link-notice')),
            '',
        );
        assertStrictEquals(
            await page.evaluate<boolean>(NOT_HIDDEN('#email-error')),
            false,
        );
        assertStrictEquals(
            await page.evaluate<string | null>(
                `document.querySelector('#email')`
                + `.getAttribute('aria-invalid')`,
            ),
            null,
        );
    });
});

// The answer belongs to the mode that asked. A person who
// leaves forgot password while its link is asked for is in
// sign-in when the answer lands, and sign-in is what the
// page shows: its own button, and no notice of a link.
Deno.test('a link answered after leaving forgot leaves sign-in'
    + ' as it is', async () => {
    await withSignedOutPage('left forgot', async (page, origin) => {
        await page.navigate(
            registryUrl(origin.baseUrl, 'auth', 'mode=forgot'),
        );
        await forgotMode(page);
        await fill(page, '#email', SECOND_EMAIL);
        await withHeldRequests(
            page, '*' + TICKETS_PATH,
            (request) => request.method === 'POST',
            async (hold) => {
                await page.click('#submit-btn');
                const asked = await hold.next();
                await page.click('#toggle-mode');
                await page.until(
                    NOT_HIDDEN('#password-field'), 'sign-in mode',
                );
                await hold.release(asked);
                await answered(page);
            },
        );
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF('#submit-btn')),
            'Sign in',
        );
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF('#link-notice')),
            '',
        );
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF('#link-alert')),
            '',
        );
    });
});

Deno.test('an address typed before forgot password is kept',
async () => {
    await withSignedOutPage('kept', async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'auth'));
        await page.waitFor('#forgot-mode');
        await fill(page, '#email', SECOND_EMAIL);
        await page.click('#forgot-mode');
        await forgotMode(page);
        assertStrictEquals(
            await page.evaluate<string>(
                `document.querySelector('#email').value`,
            ),
            SECOND_EMAIL,
        );
        assertStrictEquals(
            await page.evaluate<string>(ACTIVE_ID), 'email',
        );
    });
});

// A mailbox need not have a dot in its domain
// (shared/mailbox.ts), so forgot mode takes one.
Deno.test('forgot asks for a mailbox whose domain has no dot',
async () => {
    await withSignedOutPage('no dot', async (page, origin) => {
        const wire = recordRequests(page);
        try {
            await askForLink(page, origin, 'ann@intranet');
            assertStrictEquals(
                sentTo(wire.sent, TICKETS_PATH).length, 1,
            );
        } finally {
            wire.off();
        }
    });
});

// The same shape holds at sign-in: an address whose domain has
// no dot is sent to the door, which answers for the credentials.
Deno.test('sign-in sends a mailbox whose domain has no dot',
async () => {
    await withSignedOutPage('no dot sign-in', async (page, origin) => {
        const wire = recordRequests(page);
        try {
            await page.navigate(
                registryUrl(origin.baseUrl, 'auth'),
            );
            await page.waitFor('#email');
            await fill(page, '#email', 'ann@intranet');
            await fill(page, '#password', NEW_PASSWORD);
            await page.click('#submit-btn');
            assertStrictEquals(
                await page.until<string>(
                    `${TEXT_OF('#password-error')} || null`,
                    'the wrong-credentials answer',
                ),
                'Invalid email or password.',
            );
            assertStrictEquals(
                sentTo(wire.sent, AUTHORIZE_PATH).length, 1,
            );
            assertStrictEquals(
                await page.evaluate<string>(
                    TEXT_OF('#email-error'),
                ),
                '',
            );
        } finally {
            wire.off();
        }
    });
});

// Sign-in's door judges no shape: it finds a person by the
// address stored, and one stored before the shape rule may
// hold a comma. The page sends it, as it did before.
Deno.test('sign-in sends a stored address the mailbox shape'
    + ' refuses', async () => {
    await withSignedOutPage('stored shape', async (page, origin) => {
        const wire = recordRequests(page);
        try {
            await page.navigate(
                registryUrl(origin.baseUrl, 'auth'),
            );
            await page.waitFor('#email');
            await fill(page, '#email', 'ann,lee@example.com');
            await fill(page, '#password', NEW_PASSWORD);
            await page.click('#submit-btn');
            assertStrictEquals(
                await page.until<string>(
                    `${TEXT_OF('#password-error')} || null`,
                    'the wrong-credentials answer',
                ),
                'Invalid email or password.',
            );
            assertStrictEquals(
                sentTo(wire.sent, AUTHORIZE_PATH).length, 1,
            );
            assertStrictEquals(
                await page.evaluate<string>(
                    TEXT_OF('#email-error'),
                ),
                '',
            );
        } finally {
            wire.off();
        }
    });
});

// The live regions stay in the page while empty, so a screen
// reader hears their words when they arrive, and take no
// room until then.
const EMPTY_REGION = (selector: string): string => `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return 'absent';
    return [
        el.getAttribute('role'),
        el.textContent,
        getComputedStyle(el).display === 'none',
        el.getBoundingClientRect().height,
    ].join('|');
})()`;

Deno.test('an empty live region stays in the page and takes no'
    + ' room', async () => {
    await withSignedOutPage('regions', async (page, origin) => {
        await page.navigate(
            registryUrl(origin.baseUrl, 'auth', 'mode=forgot'),
        );
        await forgotMode(page);
        assertStrictEquals(
            await page.evaluate<string>(EMPTY_REGION('#link-notice')),
            'status||false|0',
        );
        assertStrictEquals(
            await page.evaluate<string>(EMPTY_REGION('#link-alert')),
            'alert||false|0',
        );
        const link = await mailedLink(origin, SECOND_EMAIL);
        await page.navigate(
            pageAddressOf(origin, link.pathname, link.hash),
        );
        await page.waitFor('#new-password');
        assertStrictEquals(
            await page.evaluate<string>(EMPTY_REGION('#form-error')),
            'alert||false|0',
        );
    });
});

// Authorize answered, so the password is set and the link
// spent; the code it answered was then refused, or failed,
// at the token door. The page says the password is set and
// sends the person to sign in to continue.
for (const [what, status, error] of [
    ['a refusal', HTTP_UNAUTHORIZED, 'invalid_grant'],
    ['a fault', HTTP_INTERNAL_ERROR, 'internal'],
] as const) {
    Deno.test(what + ' at the token door after the set sends the'
        + ' person to sign in', async () => {
        await withSignedOutPage('unfinished', async (page, origin) => {
            const link = await mailedLink(origin, SECOND_EMAIL);
            const token = tokenOf(link);
            await page.navigate(
                pageAddressOf(origin, link.pathname, link.hash),
            );
            await page.waitFor('#new-password');
            await withHeldRequests(
                page, '*' + TOKEN_PATH,
                (request) => request.method === 'POST',
                async (hold) => {
                    await setPassword(page, NEW_PASSWORD, NEW_PASSWORD);
                    await page.session.send('Fetch.fulfillRequest', {
                        requestId: await hold.next(),
                        responseCode: status,
                        responseHeaders: [{
                            name: 'content-type',
                            value: 'application/json',
                        }],
                        body: jsonBody({ error }),
                    });
                    assertStrictEquals(
                        await page.until<string>(
                            `${TEXT_OF('#set-password-unfinished')}`
                            + ' || null',
                            'the unfinished answer',
                        ),
                        UNFINISHED,
                    );
                },
            );
            assertStrictEquals(
                await page.evaluate<boolean>(
                    `!!document.querySelector('form')`,
                ),
                false,
            );
            const signInAt = new URL(await page.evaluate<string>(
                `document.querySelector('#sign-in').href`,
            ));
            assertStrictEquals(signInAt.pathname, '/auth/index.html');
            assertStrictEquals(signInAt.search, '');
            assertStrictEquals(
                await page.evaluate<string>(ACTIVE_ID), 'sign-in',
            );
            assertStrictEquals(
                await page.evaluate<number>(
                    `document.querySelectorAll('.toast').length`,
                ),
                0,
            );
            assertStrictEquals(await tokenAtRest(page, token), false);

            const fresh = await browser.get().newPage();
            try {
                await login(
                    fresh.session.client, origin.baseUrl,
                    SECOND_EMAIL, NEW_PASSWORD,
                    fresh.session.sessionId,
                );
            } finally {
                await browser.get().disposeContext(fresh.contextId);
            }
        });
    });
}

// The design leaves this open; as built, the redemption's
// session replaces the one the browser held, as a second
// sign-in does.
Deno.test('a link opened while signed in as another replaces'
    + ' that session', async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        assertStrictEquals(
            await page.until<string>(MEMBER_NAME, 'the admin'),
            ADMIN_NAME,
        );
        const link = await mailedLink(origin, SECOND_EMAIL);
        await page.navigate(
            pageAddressOf(origin, link.pathname, link.hash),
        );
        await page.waitFor('#new-password');
        await setPassword(page, NEW_PASSWORD, NEW_PASSWORD);
        await page.until(
            `location.pathname.includes('/dashboard/')`,
            'the dashboard',
        );
        await page.ready('dashboard');
        assertStrictEquals(
            await page.until<string>(MEMBER_NAME, 'the person'),
            SECOND_NAME,
        );
    });
});

// What a signed-out browser shows: the sign-in page, its
// form, and no toast. A cookie session stores nothing the
// page can read, so what shows it ended is where the next
// gated page lands.
async function signedOutOnSignIn(page: Page): Promise<void> {
    await page.until(
        `location.pathname === '/auth/index.html'`
        + ` && !!document.querySelector('#email')`,
        'the sign-in page',
    );
    await stays(page, 'location.href', QUIET_MS);
    assertStrictEquals(
        await page.evaluate<number>(
            `document.querySelectorAll('.toast').length`,
        ),
        0,
    );
}

// A reset ends every other session of the person at its next
// refresh (ARCHITECTURE.md ## Tenancy): the browser that
// held one lands signed out on the next page it loads.
Deno.test('a reset in one browser signs the other out at its'
    + ' next page', async () => {
    await withSignedOutPage('reset elsewhere', async (page, origin) => {
        await signIn(page, origin, SECOND_EMAIL);
        const link = await mailedLink(origin, SECOND_EMAIL);
        const other = await browser.get().newPage();
        try {
            await other.navigate(
                pageAddressOf(origin, link.pathname, link.hash),
            );
            await other.waitFor('#new-password');
            await setPassword(other, NEW_PASSWORD, NEW_PASSWORD);
            await other.until(
                `location.pathname.includes('/dashboard/')`,
                'the dashboard',
            );
        } finally {
            await browser.get().disposeContext(other.contextId);
        }
        await page.navigate(registryUrl(origin.baseUrl, 'dashboard'));
        await signedOutOnSignIn(page);
        await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
        await signedOutOnSignIn(page);
    });
});

// Signs in on the sign-in page and answers boot's exchange on
// the gated page it lands on with `status` and `error`.
async function signInAnsweringExchange(
    page: Page,
    origin: Origin,
    status: number,
    error: string,
): Promise<void> {
    await page.navigate(registryUrl(origin.baseUrl, 'auth'));
    await page.waitFor('#password');
    await fill(page, '#email', SECOND_EMAIL);
    await fill(
        page, '#password',
        passwordOf(origin.credentials, SECOND_EMAIL),
    );
    await withHeldRequests(
        page, '*' + TOKEN_PATH, IS_EXCHANGE,
        async (hold) => {
            await page.click('#submit-btn');
            await page.session.send('Fetch.fulfillRequest', {
                requestId: await hold.next(),
                responseCode: status,
                responseHeaders: [{
                    name: 'content-type',
                    value: 'application/json',
                }],
                body: jsonBody({ error }),
            });
        },
    );
}

// A session can end between boot's refresh and its exchange,
// as when a reset lands between them: the exchange answers a
// revoked chain's 401, and the page lands signed out. The
// 401 is answered by hand: the real server gives it there
// only to a race between the refresh and the exchange,
// which no browser test can stage. The refresh cookie the
// sign-in set stays live, so no later page is asked about.
Deno.test('an exchange refused at boot lands signed out on'
    + ' sign-in', async () => {
    await withSignedOutPage('exchange refused', async (page, origin) => {
        await signInAnsweringExchange(
            page, origin, HTTP_UNAUTHORIZED, 'token chain revoked',
        );
        await page.until(
            `location.search.includes('return=')`,
            'the bounce to sign-in',
        );
        await signedOutOnSignIn(page);
    });
});

// Only a 401 ends the session at boot's exchange: any other
// failure is a fault, shown as one, and the page stays.
Deno.test('an exchange that fails at boot is a fault, not a'
    + ' sign-out', async () => {
    await withSignedOutPage('exchange failed', async (page, origin) => {
        await signInAnsweringExchange(
            page, origin, HTTP_INTERNAL_ERROR, 'internal',
        );
        await page.until(
            `document.querySelectorAll('.toast-error').length > 0`,
            'the fault toast',
        );
        await stays(page, 'location.href', QUIET_MS);
        const at = new URL(
            await page.evaluate<string>('location.href'),
        );
        assert(at.pathname.includes('/dashboard/'), at.pathname);
        assertStrictEquals(at.searchParams.has('return'), false);
    });
});

// A page with no organization chosen walks to one, and its
// exchange is the boot's last token request.
const IS_EXCHANGE = (request: PausedRequest): boolean =>
    request.method === 'POST'
    && (request.postData ?? '').includes('token-exchange');

// A public page whose exchange is refused renders as a
// signed-out visitor sees it: no member chip, though the
// refresh before it had installed a token.
Deno.test('a public page whose exchange is refused renders'
    + ' signed out', async () => {
    await withSignedOutPage('public refused', async (page, origin) => {
        await signIn(page, origin, SECOND_EMAIL);
        await page.evaluate<boolean>(`(localStorage.removeItem(${
            JSON.stringify(STORAGE_KEY_ACTIVE_ORGANIZATION_ID)
        }), true)`);
        await withHeldRequests(
            page, '*' + TOKEN_PATH, IS_EXCHANGE,
            async (hold) => {
                await page.navigate(
                    registryUrl(origin.baseUrl, 'design-system'),
                );
                await page.session.send('Fetch.fulfillRequest', {
                    requestId: await hold.next(),
                    responseCode: HTTP_UNAUTHORIZED,
                    responseHeaders: [{
                        name: 'content-type',
                        value: 'application/json',
                    }],
                    body: jsonBody({ error: 'token chain revoked' }),
                });
                await page.ready('design-system');
            },
        );
        // The design system's page shows sample toasts of its
        // own, so no toast count is asked of it.
        assertStrictEquals(
            await page.evaluate<string | null>(MEMBER_NAME), null,
        );
    });
});
