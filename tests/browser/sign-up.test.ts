// A stranger signs up: the landing page's Sign Up, the
// sign-in page's sign-up mode, the mailed link opening the
// set-password page as "Finish signing up", and the new
// person landing on the dashboard as the organization they
// named. The link's token is a live secret, kept as the
// set-password link's is (set-password.test.ts).

import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    ADMIN_EMAIL,
    blank,
    type Origin,
    type Page,
    type PausedRequest,
    type Rect,
    type RequestHold,
    SECOND_EMAIL,
    startOrigin,
    stays,
    useBrowser,
    withAdminPage,
    withHeldRequests,
    withTimeout,
} from './fixtures.ts';
import {
    login,
    registryUrl,
} from '../../web-app/app/browser-drive.ts';
import { TEST_COMMIT } from '../fixtures/running-commit.ts';
import { MAIL_TEST_ORIGIN } from '../fixtures/mail-handler.ts';
import { generateIdentifier } from '../../shared/identifier.ts';
import {
    ORGANIZATION_NAME_REFUSED,
    PERSON_NAME_REFUSED,
} from '../../shared/text-rules.ts';
import {
    HTTP_ACCEPTED,
    HTTP_BAD_REQUEST,
    HTTP_INTERNAL_ERROR,
    HTTP_SERVICE_UNAVAILABLE,
} from '../../shared/http-errors.ts';

const browser = useBrowser();

// The design's words (Pages).
const SIGN_UP_NOTICE = 'Check your email. We have sent a message'
    + ' to that address with what to do next.';
const SIGN_UP_REFUSAL = 'This link is no longer valid. Sign in.'
    + ' Ask for a new one.';
const SET_PASSWORD_REFUSAL = 'This link is no longer valid. Ask'
    + ' for a new one.';
const UNFINISHED = 'Your account was created, but sign-in did not'
    + ' finish. Sign in to continue.';
const ASKED_TOO_OFTEN = 'Too many requests. Wait a while, then try'
    + ' again.';
const NAME_MISSING = 'Name is required';
const ORGANIZATION_MISSING = 'Organization name is required';
const MISMATCH = 'Passwords do not match';
// The rule's words, as the page says them: a sentence.
const PERSON_NAME_SENTENCE = 'A name is 1 to 100 characters on one'
    + ' line, with no formatting characters.';
const ORGANIZATION_NAME_SENTENCE = 'An organization name is 1 to 100'
    + ' characters on one line, with no formatting characters.';

// The design's order: the address, the two names, then the
// password twice.
const SIGN_UP_FIELDS = [
    'email', 'name', 'organization-name',
    'new-password', 'confirm-password',
];

const NEW_EMAIL = 'ada.lovelace@example.com';
const NEW_NAME = 'Ada Lovelace';
const NEW_ORGANIZATION = 'Analytical Engines';
const NEW_PASSWORD = 'correct horse battery staple';
// A right-to-left override, which no name may hold.
const OVERRIDE = '\u202E';
// The address counter's allowance per address in a day.
const SIGN_UP_MAIL_LIMIT = 3;
// Long enough for a request the page sends to reach CDP.
const QUIET_MS = 500;

const SIGN_UPS_PATH = '/api/authentication/sign-ups/';
const AUTHORIZE_PATH = '/api/authentication/authorize';
const TOKEN_PATH = '/api/authentication/token';
const SIGN_UP_LINK = new RegExp(
    String.raw`\S+/auth/set-password\.html#sign-up=`
    + String.raw`[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+`,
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

const MEMBER_NAME = `document.querySelector('#sidebar-member-name')`
    + `?.textContent?.trim() || null`;
// The one organization a person reaches, named in the header.
const ORGANIZATION_SHOWN =
    `document.querySelector('#header-stats .header-stat-label')`
    + `?.textContent?.trim() || null`;
const HAS_FORM = `!!document.querySelector('form')`;

// One origin and one signed-out page, released whatever the
// body does. Each origin counts its own asks.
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

// A second signed-out page on the same origin, released
// whatever the body does.
async function withAnotherPage(
    fn: (page: Page) => Promise<void>,
): Promise<void> {
    const page = await browser.get().newPage();
    try {
        await fn(page);
    } finally {
        await browser.get().disposeContext(page.contextId);
    }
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

// The sign-up link mailed to `email` since `before` messages.
function signUpLinkMailedTo(
    origin: Origin,
    email: string,
    before: number,
): URL {
    const message = origin.sender.messages.slice(before).find(
        (sent) => sent.to === email,
    );
    if (message === undefined) {
        throw new Error(`no mail to ${email}`);
    }
    const found = SIGN_UP_LINK.exec(message.text);
    if (found === null) {
        throw new Error('the mail holds no sign-up link');
    }
    return new URL(found[0]);
}

// Asks the sign-up door for `email` as the page does, and
// answers the link it mailed.
async function mailedSignUpLink(
    origin: Origin,
    email: string,
): Promise<URL> {
    const before = origin.sender.messages.length;
    const answered = await fetch(
        origin.baseUrl + SIGN_UPS_PATH, {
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
    return signUpLinkMailedTo(origin, email, before);
}

function tokenOf(link: URL): string {
    const token = new URLSearchParams(link.hash.slice(1))
        .get('sign-up');
    if (token === null) throw new Error('the link holds no token');
    return token;
}

// A mailed link names the public origin; the test follows it
// on its own origin, by the link's path, query, and fragment.
function onOrigin(origin: Origin, link: URL): string {
    return origin.baseUrl + link.pathname + link.search + link.hash;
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

type Account = {
    readonly name: string;
    readonly organization: string;
    readonly password: string;
};

const ADA: Account = {
    name: NEW_NAME,
    organization: NEW_ORGANIZATION,
    password: NEW_PASSWORD,
};

async function finish(
    page: Page,
    account: Account,
    confirmation = account.password,
): Promise<void> {
    await fill(page, '#name', account.name);
    await fill(page, '#organization-name', account.organization);
    await fill(page, '#new-password', account.password);
    await fill(page, '#confirm-password', confirmation);
    await page.click('#submit-btn');
}

async function onDashboard(page: Page): Promise<void> {
    await page.until(
        `location.pathname.includes('/dashboard/')`,
        'the dashboard',
    );
    await page.ready('dashboard');
}

// The dashboard, as the person and organization named.
async function landedAs(page: Page, account: Account): Promise<void> {
    await onDashboard(page);
    assertStrictEquals(
        await page.until<string>(MEMBER_NAME, 'the person'),
        account.name,
    );
    assertStrictEquals(
        await page.until<string>(
            ORGANIZATION_SHOWN, 'the organization',
        ),
        account.organization,
    );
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

// The sign-in page asks for an address alone.
async function signUpMode(page: Page): Promise<void> {
    await page.until(
        NOT_HIDDEN('#email')
        + ` && !!document.querySelector('#password-field')`
        + ` && !(${NOT_HIDDEN('#password-field')})`
        + ` && ${TEXT_OF('#auth-title')} === 'Get started'`,
        'sign-up mode',
    );
}

// The sign-in page's sign-up mode asks, and says the notice.
async function askOnPage(
    page: Page,
    origin: Origin,
    email: string,
): Promise<void> {
    await page.navigate(
        registryUrl(origin.baseUrl, 'auth', 'mode=sign-up'),
    );
    await signUpMode(page);
    await fill(page, '#email', email);
    await page.click('#submit-btn');
    assertStrictEquals(
        await page.until<string>(
            `${TEXT_OF('#link-notice')} || null`,
            'the notice',
        ),
        SIGN_UP_NOTICE,
    );
    await answered(page);
}

// A link that wraps has a box whose middle may be no part of
// it: the press lands on its first line, as a person's would.
async function clickFirstLine(
    page: Page,
    selector: string,
): Promise<void> {
    const line = await page.evaluate<Rect | null>(`(() => {
        const box = document.querySelector(${
            JSON.stringify(selector)})?.getClientRects()[0];
        return box === undefined ? null : {
            x: box.x, y: box.y,
            width: box.width, height: box.height,
        };
    })()`);
    if (line === null) throw new Error(`no element ${selector}`);
    const at = {
        x: line.x + line.width / 2,
        y: line.y + line.height / 2,
    };
    await page.press(at);
    await page.release(at);
}

// The refusal a sign-up link earns: its words, no form, and
// both ways on, the first focused.
async function refusedAsSignUp(page: Page): Promise<void> {
    assertStrictEquals(
        await page.until<string>(
            `${TEXT_OF('#set-password-refusal')} || null`,
            'the refusal',
        ),
        SIGN_UP_REFUSAL,
    );
    assertStrictEquals(await page.evaluate<boolean>(HAS_FORM), false);
    assertStrictEquals(await page.evaluate<string>(ACTIVE_ID), 'sign-in');
    const signInAt = new URL(await page.evaluate<string>(
        `document.querySelector('#sign-in').href`,
    ));
    assertStrictEquals(signInAt.pathname, '/auth/index.html');
    assertStrictEquals(signInAt.search, '');
    const askAt = new URL(await page.evaluate<string>(
        `document.querySelector('#ask-again').href`,
    ));
    assertStrictEquals(askAt.pathname, '/auth/index.html');
    assertStrictEquals(askAt.search, '?mode=sign-up');
}

Deno.test('a stranger signs up from the landing page', async () => {
    await withSignedOutPage('sign up', async (page, origin) => {
        await page.navigate(origin.baseUrl + '/landing/index.html');
        await page.waitFor('a[href*="mode=sign-up"]');
        await page.click('a[href*="mode=sign-up"]');
        await page.until(
            `location.pathname === '/auth/index.html'`
            + ` && location.search === '?mode=sign-up'`,
            'the sign-in page in sign-up mode',
        );
        await signUpMode(page);
        // The address alone is asked for.
        assertEquals(
            await page.evaluate<string[]>(
                `[...document.querySelectorAll('#auth-form input')]`
                + `.filter((input) => input.checkVisibility())`
                + `.map((input) => input.id)`,
            ),
            ['email'],
        );
        await fill(page, '#email', NEW_EMAIL);
        await page.click('#submit-btn');
        assertStrictEquals(
            await page.until<string>(
                `${TEXT_OF('#link-notice')} || null`,
                'the notice',
            ),
            SIGN_UP_NOTICE,
        );
        await origin.mail.supervisor.settled();
        assertEquals(
            origin.sender.messages.map(
                (message) => [message.to, message.purpose],
            ),
            [[NEW_EMAIL, 'sign-up']],
        );
        const link = signUpLinkMailedTo(origin, NEW_EMAIL, 0);
        assertStrictEquals(link.origin, MAIL_TEST_ORIGIN);

        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF('h2')),
            'Finish signing up',
        );
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF('#submit-btn')),
            'Create account',
        );
        assertEquals(
            await page.evaluate<string[]>(
                `[...document.querySelectorAll(`
                + `'#set-password-form input')]`
                + `.map((input) => input.id)`,
            ),
            SIGN_UP_FIELDS,
        );
        assertEquals(
            await page.evaluate<[string, boolean]>(
                `[document.querySelector('#email').value,`
                + ` document.querySelector('#email').readOnly]`,
            ),
            [NEW_EMAIL, true],
        );
        await finish(page, ADA);
        await landedAs(page, ADA);
        assertStrictEquals(origin.sender.messages.length, 1);
    });
});

Deno.test('a registered address sees the same page and gets the'
    + ' other mail', async () => {
    await withSignedOutPage('registered', async (page, origin) => {
        const card =
            `document.querySelector('#auth-form-wrapper').outerHTML`;
        await askOnPage(page, origin, NEW_EMAIL);
        const fresh = await page.evaluate<string>(card);
        await askOnPage(page, origin, SECOND_EMAIL);
        const registered = await page.evaluate<string>(card);
        assertStrictEquals(registered, fresh);

        await origin.mail.supervisor.settled();
        const mail = origin.sender.messages.find(
            (message) => message.to === SECOND_EMAIL,
        );
        assert(mail !== undefined, 'a mail to the registered address');
        assertStrictEquals(mail.purpose, 'sign-up');
        assertStrictEquals(
            mail.subject, 'You already have a Fusion Angle account',
        );
        assert(!mail.text.includes('#sign-up'), mail.text);
        const links = mail.text.split('\n')
            .filter((line) => line.startsWith(MAIL_TEST_ORIGIN))
            .map((line) => new URL(line));
        assertEquals(
            links.map((link) => link.pathname + link.search),
            ['/auth/', '/auth/?mode=forgot'],
        );
        const [signInLink, forgotLink] = links;

        await page.navigate(onOrigin(origin, signInLink!));
        await page.until(
            NOT_HIDDEN('#password-field')
            + ` && ${TEXT_OF('#auth-title')} === 'Welcome back'`,
            'sign-in mode',
        );
        await page.navigate(onOrigin(origin, forgotLink!));
        await page.until(
            NOT_HIDDEN('#email')
            + ` && !(${NOT_HIDDEN('#password-field')})`
            + ` && ${TEXT_OF('#auth-title')}`
            + ` === 'Forgot your password?'`,
            'forgot mode',
        );
    });
});

// A cut fragment is refused as the page opens, in its kind's
// words, its first way on focused, and nothing is sent.
const BARE_SIGN_UP_FRAGMENTS = [
    '#sign-up',
    '#sign-up=',
    '#sign-up=abc',
];

Deno.test('a used, a damaged, and a bare link each refuse and'
    + ' offer both ways on', async () => {
    await withSignedOutPage('refused links', async (page, origin) => {
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        const token = tokenOf(link);
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await finish(page, ADA);
        await onDashboard(page);

        // Used: the server refuses it.
        await withAnotherPage(async (again) => {
            await again.navigate(onOrigin(origin, link));
            await again.waitFor('#new-password');
            await finish(again, ADA);
            await refusedAsSignUp(again);
            await clickFirstLine(again, '#ask-again');
            await again.until(
                `location.pathname === '/auth/index.html'`
                + ` && location.search === '?mode=sign-up'`,
                'the sign-in page in sign-up mode',
            );
            await signUpMode(again);
        });

        // Damaged in its signature: whole in shape, so the
        // form shows, and the server refuses it.
        const [header, claims, signature] = token.split('.');
        const flipped = signature!.startsWith('A') ? 'B' : 'A';
        const damaged = new URL(link);
        damaged.hash = 'sign-up=' + [
            header, claims, flipped + signature!.slice(1),
        ].join('.');
        await withAnotherPage(async (again) => {
            await again.navigate(onOrigin(origin, damaged));
            await again.waitFor('#new-password');
            await finish(again, ADA);
            await refusedAsSignUp(again);
        });

        // Cut short, or bare: refused as the page opens.
        await withAnotherPage(async (again) => {
            const wire = recordRequests(again);
            try {
                const cut = token.split('.').slice(0, 2).join('.');
                for (const fragment of [
                    ...BARE_SIGN_UP_FRAGMENTS, '#sign-up=' + cut,
                ]) {
                    await blank(again);
                    await again.navigate(
                        registryUrl(origin.baseUrl, 'set-password')
                        + fragment,
                    );
                    await again.ready('set-password');
                    await refusedAsSignUp(again);
                    assertStrictEquals(
                        await again.evaluate<string>('location.hash'),
                        '#sign-up',
                        fragment,
                    );
                }
                await stays(again, 'location.href', QUIET_MS);
                assertEquals(sentTo(wire.sent, AUTHORIZE_PATH), []);
            } finally {
                wire.off();
            }
        });
    });
});

// A set-password link that is not whole is refused in its own
// words, its one way on focused.
Deno.test('a broken set-password link is refused with its way on'
    + ' focused', async () => {
    await withSignedOutPage('broken ticket', async (page, origin) => {
        await page.navigate(
            registryUrl(origin.baseUrl, 'set-password') + '#token=abc',
        );
        await page.ready('set-password');
        assertStrictEquals(
            await page.evaluate<string>(TEXT_OF('#set-password-refusal')),
            SET_PASSWORD_REFUSAL,
        );
        assertStrictEquals(await page.evaluate<boolean>(HAS_FORM), false);
        assertStrictEquals(
            await page.evaluate<string>(ACTIVE_ID), 'ask-again',
        );
        const askAt = new URL(await page.evaluate<string>(
            `document.querySelector('#ask-again').href`,
        ));
        assertStrictEquals(askAt.search, '?mode=forgot');
    });
});

Deno.test('the back button after signing up shows no form',
async () => {
    await withSignedOutPage('back after', async (page, origin) => {
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        await page.navigate(origin.baseUrl + '/landing/index.html');
        await page.ready('landing');
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await finish(page, ADA);
        await onDashboard(page);
        await page.evaluate('history.back()');
        await page.until(
            `location.pathname === '/auth/set-password.html'`,
            'the link page again',
        );
        await refusedAsSignUp(page);
    });
});

Deno.test('a reload or Back on an opened sign-up link refuses it'
    + ' in sign-up words, and the link still works', async () => {
    await withSignedOutPage('reload and back', async (page, origin) => {
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await page.session.send('Page.reload');
        await refusedAsSignUp(page);

        // A mailed link opens a document of its own; from the
        // refusal's address it would only change the fragment.
        await blank(page);
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await page.navigate(origin.baseUrl + '/landing/index.html');
        await page.ready('landing');
        await page.evaluate('history.back()');
        await page.until(
            `location.pathname === '/auth/set-password.html'`,
            'the link page again',
        );
        await refusedAsSignUp(page);

        await blank(page);
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await finish(page, ADA);
        await landedAs(page, ADA);
    });
});

Deno.test('the form refuses a blank name, a blank organization,'
    + ' and mismatched passwords', async () => {
    await withSignedOutPage('refused before', async (page, origin) => {
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        const wire = recordRequests(page);
        try {
            await finish(
                page, { ...ADA, name: '   ', organization: '' },
                ADA.password + '!',
            );
            await page.until(
                NOT_HIDDEN('#name-error')
                + ` && ${NOT_HIDDEN('#organization-name-error')}`
                + ` && ${NOT_HIDDEN('#confirm-password-error')}`,
                'the three refusals',
            );
            assertEquals(
                await page.evaluate<string[]>(`[
                    ${TEXT_OF('#name-error')},
                    ${TEXT_OF('#organization-name-error')},
                    ${TEXT_OF('#confirm-password-error')},
                ]`),
                [NAME_MISSING, ORGANIZATION_MISSING, MISMATCH],
            );

            // Names the rule refuses, the organization's too,
            // are judged in the page.
            await finish(page, {
                ...ADA,
                name: OVERRIDE + NEW_NAME,
                organization: OVERRIDE + NEW_ORGANIZATION,
            });
            await page.until(
                `${TEXT_OF('#name-error')} === `
                + JSON.stringify(PERSON_NAME_SENTENCE)
                + ` && ${TEXT_OF('#organization-name-error')} === `
                + JSON.stringify(ORGANIZATION_NAME_SENTENCE),
                'the names refused',
            );
            assertStrictEquals(
                await page.evaluate<boolean>(
                    NOT_HIDDEN('#confirm-password-error'),
                ),
                false,
            );
            await stays(page, 'location.href', QUIET_MS);
            assertEquals(sentTo(wire.sent, AUTHORIZE_PATH), []);
        } finally {
            wire.off();
        }
    });
});

function jsonBody(value: unknown): string {
    return btoa(JSON.stringify(value));
}

// The door judges both names too: a 400 in a name rule's words
// marks that field and gives it the focus.
Deno.test('a name the door refuses marks and focuses its field',
async () => {
    await withSignedOutPage('door names', async (page, origin) => {
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await withHeldRequests(
            page, '*' + AUTHORIZE_PATH,
            (request) => request.method === 'POST',
            async (hold) => {
                for (const [refused, field, sentence] of [
                    [PERSON_NAME_REFUSED, 'name', PERSON_NAME_SENTENCE],
                    [
                        ORGANIZATION_NAME_REFUSED, 'organization-name',
                        ORGANIZATION_NAME_SENTENCE,
                    ],
                ] as const) {
                    await finish(page, ADA);
                    await page.session.send('Fetch.fulfillRequest', {
                        requestId: await hold.next(),
                        responseCode: HTTP_BAD_REQUEST,
                        responseHeaders: [{
                            name: 'content-type',
                            value: 'application/json',
                        }],
                        body: jsonBody({ error: refused }),
                    });
                    await answered(page);
                    assertStrictEquals(
                        await page.until<string>(
                            `${TEXT_OF('#' + field + '-error')}`
                            + ' || null',
                            `the ${field} refusal`,
                        ),
                        sentence,
                    );
                    assertStrictEquals(
                        await page.evaluate<string>(ACTIVE_ID), field,
                    );
                    assertStrictEquals(
                        await page.evaluate<string | null>(
                            `document.querySelector('#${field}')`
                            + `.getAttribute('aria-invalid')`,
                        ),
                        'true',
                    );
                }
            },
        );
    });
});

// Authorize answered, so the account exists and the link is
// spent; the code grant after it never came back. The page
// says the account is made and sends the person to sign in.
Deno.test('an answer that never arrives after the account is made'
    + ' sends the person to sign in', async () => {
    await withSignedOutPage('unfinished', async (page, origin) => {
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        const token = tokenOf(link);
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await withHeldRequests(
            page, '*' + TOKEN_PATH,
            (request) => request.method === 'POST'
                && (request.postData ?? '')
                    .includes('authorization_code'),
            async (hold) => {
                await finish(page, ADA);
                await hold.fail(await hold.next());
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
        assertStrictEquals(await page.evaluate<boolean>(HAS_FORM), false);
        assertStrictEquals(
            await page.evaluate<string>(ACTIVE_ID), 'sign-in',
        );
        const signInAt = new URL(await page.evaluate<string>(
            `document.querySelector('#sign-in').href`,
        ));
        assertStrictEquals(signInAt.pathname, '/auth/index.html');
        assertStrictEquals(signInAt.search, '');
        assertStrictEquals(
            await page.evaluate<number>(
                `document.querySelectorAll('.toast').length`,
            ),
            0,
        );
        assertStrictEquals(await tokenAtRest(page, token), false);

        await withAnotherPage(async (fresh) => {
            await login(
                fresh.session.client, origin.baseUrl, NEW_EMAIL,
                NEW_PASSWORD, fresh.session.sessionId,
            );
            await landedAs(fresh, ADA);
        });
    });
});

// The design leaves the browser's session to the redemption,
// as a second sign-in replaces the first.
Deno.test('a signed-in visitor can sign up as someone else',
async () => {
    await withAdminPage(browser.get(), async (page, origin) => {
        assertStrictEquals(
            await page.until<string>(MEMBER_NAME, 'the admin'),
            'Tony Stark',
        );
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await finish(page, ADA);
        await landedAs(page, ADA);
        await page.navigate(registryUrl(origin.baseUrl, 'members'));
        await page.ready('members');
        assertStrictEquals(
            await page.until<string>(MEMBER_NAME, 'the person'),
            NEW_NAME,
        );
        assert(!(await page.evaluate<string>(
            `document.body.textContent`,
        )).includes(ADMIN_EMAIL));
    });
});

// Every address the page puts in its bar, with what the page
// had drawn when it put it: installed before the document's
// own script runs.
const ADDRESSES_PUT = `(() => {
    const put = [];
    window.faAddressesPut = put;
    const replace = history.replaceState.bind(history);
    history.replaceState = (state, unused, url) => {
        put.push({
            from: location.href,
            to: String(url),
            drawn: document.querySelector('#page-root')
                ?.childElementCount ?? 0,
            refused: !!document.querySelector(
                '#set-password-refusal'),
            address: document.querySelector('#email')?.value
                ?? null,
        });
        replace(state, unused, url);
    };
})()`;

type AddressPut = {
    readonly from: string;
    readonly to: string;
    readonly drawn: number;
    // What the page showed as it put the address: its refusal,
    // and the address a form named.
    readonly refused: boolean;
    readonly address: string | null;
};

Deno.test('the token is nowhere the page can be read', async () => {
    await withSignedOutPage('the token', async (page, origin) => {
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        const token = tokenOf(link);
        await page.session.send(
            'Page.addScriptToEvaluateOnNewDocument',
            { source: ADDRESSES_PUT },
        );
        const wire = recordRequests(page);
        const logged = recordConsole(page);
        try {
            await page.navigate(onOrigin(origin, link));
            await page.waitFor('#new-password');
            const put = await page.evaluate<AddressPut[]>(
                'window.faAddressesPut',
            );
            const first = put[0];
            assert(first !== undefined, 'the page put an address');
            assert(first.from.includes(token), 'opened with the token');
            assert(!first.to.includes(token), first.to);
            assertStrictEquals(first.drawn, 0);
            assertStrictEquals(
                await page.evaluate<string>('location.hash'), '#sign-up',
            );
            assertStrictEquals(await tokenAtRest(page, token), false);
            assertStrictEquals(await historyHolds(page, token), false);

            await finish(page, ADA);
            await onDashboard(page);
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
    });
});

const OTHER_EMAIL = 'grace.hopper@example.com';
const THIRD_EMAIL = 'alan.turing@example.com';

const GRACE: Account = {
    name: 'Grace Hopper',
    organization: 'Compilers',
    password: NEW_PASSWORD,
};

const ADDRESS_SHOWN = `(document.querySelector('#email')?.value`
    + ` ?? null)`;

// The token a redemption carried on its credential line.
function redeemedToken(request: SentRequest): string | null {
    const line = Object.entries(request.headers).find(
        ([name]) => name.toLowerCase() === 'authorization',
    )?.[1];
    const basic = 'Basic ';
    if (line === undefined || !line.startsWith(basic)) return null;
    return atob(line.slice(basic.length)).split(':')[0] ?? null;
}

// The addresses the tab's history holds, oldest first.
async function historyOf(page: Page): Promise<string[]> {
    const history = await page.session.send(
        'Page.getNavigationHistory',
    ) as { readonly entries: ReadonlyArray<{ url: string }> };
    return history.entries.map((entry) => entry.url);
}

// The addresses the page put since it loaded.
function addressesPut(page: Page): Promise<AddressPut[]> {
    return page.evaluate<AddressPut[]>('window.faAddressesPut');
}

Deno.test('a sign-up link pasted into its refused tab opens again',
async () => {
    await withSignedOutPage('pasted again', async (page, origin) => {
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        const token = tokenOf(link);
        await page.session.send(
            'Page.addScriptToEvaluateOnNewDocument',
            { source: ADDRESSES_PUT },
        );
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await page.session.send('Page.reload');
        await refusedAsSignUp(page);
        const wire = recordRequests(page);
        try {
            // The same link, into the same tab: only the
            // fragment changes, so no document loads.
            await page.navigate(onOrigin(origin, link));
            await page.waitFor('#new-password');
            assertStrictEquals(
                await page.evaluate<string>(TEXT_OF('h2')),
                'Finish signing up',
            );
            assertStrictEquals(
                await page.evaluate<string>(ADDRESS_SHOWN), NEW_EMAIL,
            );
            // The reload's put, then the start-over's, made
            // while the refusal still showed.
            const put = await addressesPut(page);
            assertStrictEquals(put.length, 2);
            const again = put[1]!;
            assert(again.from.includes(token), 'opened with the token');
            assert(!again.to.includes(token), again.to);
            assertStrictEquals(again.refused, true);
            assertStrictEquals(
                await page.evaluate<string>('location.hash'), '#sign-up',
            );
            assertStrictEquals(await tokenAtRest(page, token), false);
            assertStrictEquals(await historyHolds(page, token), false);
            // The paste made an entry of its own, which the
            // page rewrote in place.
            const opened = origin.baseUrl + link.pathname + link.search
                + '#sign-up';
            assertEquals(
                (await historyOf(page)).slice(-2), [opened, opened],
            );

            await finish(page, ADA);
            await landedAs(page, ADA);
            assertStrictEquals(await tokenAtRest(page, token), false);
            assertStrictEquals(await historyHolds(page, token), false);
            assertEquals(
                sentTo(wire.sent, AUTHORIZE_PATH).map(redeemedToken),
                [token],
            );
        } finally {
            wire.off();
        }
    });
});

// The first link's form, whole and not yet sent.
const FILLED: ReadonlyArray<readonly [string, string]> = [
    ['#name', ADA.name],
    ['#organization-name', ADA.organization],
    ['#new-password', ADA.password],
    ['#confirm-password', ADA.password],
];

Deno.test('a second link pasted over an open form redeems the'
    + ' second alone', async () => {
    await withSignedOutPage('second link', async (page, origin) => {
        const first = await mailedSignUpLink(origin, NEW_EMAIL);
        const second = await mailedSignUpLink(origin, OTHER_EMAIL);
        const third = await mailedSignUpLink(origin, THIRD_EMAIL);
        await page.session.send(
            'Page.addScriptToEvaluateOnNewDocument',
            { source: ADDRESSES_PUT },
        );
        await page.navigate(onOrigin(origin, first));
        await page.waitFor('#new-password');
        for (const [selector, value] of FILLED) {
            await fill(page, selector, value);
        }
        const wire = recordRequests(page);
        try {
            await page.navigate(onOrigin(origin, second));
            await page.until(
                `${ADDRESS_SHOWN} === ${JSON.stringify(OTHER_EMAIL)}`,
                'the second link',
            );
            // What was typed belonged to the first link.
            assertEquals(
                await page.evaluate<string[]>(`${JSON.stringify(
                    FILLED.map(([selector]) => selector),
                )}.map((selector) =>
                    document.querySelector(selector).value)`),
                FILLED.map(() => ''),
            );
            const put = await addressesPut(page);
            assertStrictEquals(put.length, 2);
            const again = put[1]!;
            assert(again.from.includes(tokenOf(second)));
            assert(!again.to.includes(tokenOf(second)), again.to);
            assertStrictEquals(again.address, NEW_EMAIL);
            for (const link of [first, second]) {
                assertStrictEquals(
                    await tokenAtRest(page, tokenOf(link)), false,
                );
                assertStrictEquals(
                    await historyHolds(page, tokenOf(link)), false,
                );
            }

            // A third link, then the second again: each paste
            // opens once.
            await page.navigate(onOrigin(origin, third));
            await page.until(
                `${ADDRESS_SHOWN} === ${JSON.stringify(THIRD_EMAIL)}`,
                'the third link',
            );
            await page.navigate(onOrigin(origin, second));
            await page.until(
                `${ADDRESS_SHOWN} === ${JSON.stringify(OTHER_EMAIL)}`,
                'the second link again',
            );
            await stays(page, 'window.faAddressesPut.length', QUIET_MS);
            assertStrictEquals((await addressesPut(page)).length, 4);

            await finish(page, GRACE);
            await landedAs(page, GRACE);
            assertEquals(
                sentTo(wire.sent, AUTHORIZE_PATH).map(redeemedToken),
                [tokenOf(second)],
            );
        } finally {
            wire.off();
        }
    });
});

const TOAST_COUNT = `document.querySelectorAll('.toast').length`;

// Opens `first` and sends its form, holding the redemption;
// pastes `second` over it; then answers the held redemption
// as `answer` says, the second link's form showing.
async function answeredUnderSecond(
    page: Page,
    hold: RequestHold,
    origin: Origin,
    [first, second]: readonly [URL, URL],
    answer: (requestId: string) => Promise<unknown>,
): Promise<void> {
    await page.navigate(onOrigin(origin, first));
    await page.until(
        `${ADDRESS_SHOWN} === ${JSON.stringify(NEW_EMAIL)}`,
        'the first link',
    );
    await finish(page, ADA);
    const held = await hold.next();
    await page.navigate(onOrigin(origin, second));
    await page.until(
        `${ADDRESS_SHOWN} === ${JSON.stringify(OTHER_EMAIL)}`,
        'the second link',
    );
    await answer(held);
}

const HOLDS_REDEMPTION = (request: PausedRequest): boolean =>
    request.method === 'POST';

Deno.test('a failed answer for a link pasted over says nothing',
async () => {
    await withSignedOutPage('failed under', async (page, origin) => {
        const links = [
            await mailedSignUpLink(origin, NEW_EMAIL),
            await mailedSignUpLink(origin, OTHER_EMAIL),
        ] as const;
        await withHeldRequests(
            page, '*' + AUTHORIZE_PATH, HOLDS_REDEMPTION,
            async (hold) => {
                for (const answer of [
                    (held: string) => hold.fail(held),
                    (held: string) =>
                        hold.answer(held, HTTP_INTERNAL_ERROR),
                ]) {
                    await answeredUnderSecond(
                        page, hold, origin, links, answer,
                    );
                    await stays(page, TOAST_COUNT, QUIET_MS);
                    assertStrictEquals(
                        await page.evaluate<number>(TOAST_COUNT), 0,
                    );
                    assertStrictEquals(
                        await page.evaluate<string>(ADDRESS_SHOWN),
                        OTHER_EMAIL,
                    );
                }
            },
        );
    });
});

// The first link is spent and its account made: signing in
// is what its answer buys, whatever the page shows since.
Deno.test('a made account for a link pasted over still signs in',
async () => {
    await withSignedOutPage('made under', async (page, origin) => {
        const links = [
            await mailedSignUpLink(origin, NEW_EMAIL),
            await mailedSignUpLink(origin, OTHER_EMAIL),
        ] as const;
        await withHeldRequests(
            page, '*' + AUTHORIZE_PATH, HOLDS_REDEMPTION,
            async (hold) => {
                await answeredUnderSecond(
                    page, hold, origin, links,
                    (held) => hold.release(held),
                );
                await landedAs(page, ADA);
            },
        );
    });
});

// What the page shows: its heading, its refusal, and the
// address and name a form holds.
const SHOWN = `[${TEXT_OF('h2')}, ${TEXT_OF('#set-password-refusal')},`
    + ` document.querySelector('#email')?.value ?? '',`
    + ` document.querySelector('#name')?.value ?? ''].join('|')`;

// Fragments that carry no token, each unlike the one before.
const TOKENLESS = ['#elsewhere', '#sign-up=', '#', '#sign-up'];

// Each tokenless fragment in turn, the page showing the same
// throughout.
async function tokenlessKeepsShown(
    page: Page,
    at: string,
): Promise<void> {
    const shown = await page.evaluate<string>(SHOWN);
    for (const fragment of TOKENLESS) {
        await page.navigate(at + fragment);
        await page.until(
            `location.href === ${JSON.stringify(at + fragment)}`,
            fragment,
        );
        await stays(page, SHOWN, QUIET_MS);
        assertStrictEquals(await page.evaluate<string>(SHOWN), shown);
    }
}

Deno.test('a fragment with no token changes nothing shown',
async () => {
    await withSignedOutPage('no token', async (page, origin) => {
        const link = await mailedSignUpLink(origin, NEW_EMAIL);
        const at = origin.baseUrl + link.pathname + link.search;
        await page.navigate(onOrigin(origin, link));
        await page.waitFor('#new-password');
        await fill(page, '#name', NEW_NAME);
        await tokenlessKeepsShown(page, at);
        assertStrictEquals(await page.evaluate<boolean>(HAS_FORM), true);

        await page.session.send('Page.reload');
        await refusedAsSignUp(page);
        await tokenlessKeepsShown(page, at);
        assertStrictEquals(await page.evaluate<boolean>(HAS_FORM), false);
    });
});

// The refusal names no account and is no fault of the address
// typed, so it is the form's alert, and the address field is
// not marked invalid.
async function saidTooOften(page: Page): Promise<void> {
    assertStrictEquals(
        await page.until<string>(
            `${TEXT_OF('#link-alert')} || null`,
            'the throttled refusal',
        ),
        ASKED_TOO_OFTEN,
    );
    await answered(page);
    assertStrictEquals(
        await page.evaluate<string>(TEXT_OF('#link-notice')), '',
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
}

Deno.test('sign-up says so when an address is asked for too often',
async () => {
    await withSignedOutPage('too often', async (page, origin) => {
        for (let ask = 0; ask < SIGN_UP_MAIL_LIMIT; ask += 1) {
            await askOnPage(page, origin, NEW_EMAIL);
        }
        await page.navigate(
            registryUrl(origin.baseUrl, 'auth', 'mode=sign-up'),
        );
        await signUpMode(page);
        await fill(page, '#email', NEW_EMAIL);
        await page.click('#submit-btn');
        await saidTooOften(page);
        await origin.mail.supervisor.settled();
        assertStrictEquals(
            origin.sender.messages.length, SIGN_UP_MAIL_LIMIT,
        );

        // Sign-up mail spent for everyone reads the same.
        await withHeldRequests(
            page, '*' + SIGN_UPS_PATH,
            (request) => request.method === 'POST',
            async (hold) => {
                await fill(page, '#email', 'someone.else@example.com');
                await page.click('#submit-btn');
                await hold.answer(
                    await hold.next(), HTTP_SERVICE_UNAVAILABLE,
                );
                await saidTooOften(page);
            },
        );
    });
});
