import { assert, assertEquals, assertStrictEquals } from
    '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { apiRequest } from '../http-fixtures.ts';
import {
    ADMIN_EMAIL, adminToken, fill, TEXT_OF, useBrowser,
    withAdminPage, type Origin, type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { memberLisa } from '../../api/mock-data/lead-to-close-flow.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import { DISPLAY_ABSENT } from '../../web-app/app/format.ts';
import { MEMBER_WITHOUT_PII_NAME } from
    '../../client/members-union.ts';
import { organizationToken } from '../token-fixtures.ts';

// The detail page shows a member's address as text while
// reading, and the Edit form's Email is an input holding it,
// which a save sends with the other three fields to the
// seat's member PII.
const browser = useBrowser();
// The seed's Lisa Wang: a Stark co-member of the demo
// organization admin.
const LISA_WANG = memberLisa;
const LISA_SEAT = STARK_ORGANIZATION + ':' + LISA_WANG;
const ADMIN_MEMBER_ID = 'XXZruirZyAOoRpNxaDnpSA';
const NEW_NAME = 'Lisa W. Wang';
const NEW_ADDRESS = 'lisa.w.wang@example.com';

type Pii = {
    readonly name: string;
    readonly email: string;
    readonly phone: string;
    readonly bio: string;
};

// Lisa's member PII on the organization's door.
const PII_PATH = '/organizations/' + STARK_ORGANIZATION
    + '/invitations/' + LISA_SEAT + '/pii';
// The same document on her own door.
const OWN_PII_PATH = '/identities/' + LISA_WANG
    + '/invitations/' + LISA_SEAT + '/pii';
const IDENTITY_PII_PATH = '/identities/' + LISA_WANG + '/pii';

async function readPii(
    path: string, origin: Origin, token: string,
): Promise<{ pii: Pii; etag: string }> {
    const res = await handleRequest(origin.db, apiRequest({
        method: 'GET', path, token,
    }));
    assertStrictEquals(res.status, 200);
    const etag = res.headers.get('etag');
    assert(etag !== null);
    const { name, email, phone, bio } = await res.json() as Pii;
    return { pii: { name, email, phone, bio }, etag };
}

async function memberPiiOf(origin: Origin): Promise<Pii> {
    return (await readPii(PII_PATH, origin, await adminToken()))
        .pii;
}

// Her identity PII, as she alone reads it.
async function identityPiiOf(origin: Origin): Promise<Pii> {
    return (await readPii(
        IDENTITY_PII_PATH, origin,
        await organizationToken(LISA_WANG, STARK_ORGANIZATION),
    )).pii;
}

// Her member PII as it is, with no address.
async function putMemberPiiWithoutAddress(
    origin: Origin,
): Promise<void> {
    const token = await adminToken();
    const { pii, etag } = await readPii(PII_PATH, origin, token);
    const res = await handleRequest(origin.db, apiRequest({
        method: 'PUT',
        path: PII_PATH,
        token,
        body: { ...pii, email: '' },
        headers: { 'If-Match': etag },
    }));
    assertStrictEquals(res.status, 200);
    await res.body?.cancel();
}

// Lisa removes her details on her own door.
async function removeOwnMemberPii(origin: Origin): Promise<void> {
    const token = await organizationToken(
        LISA_WANG, STARK_ORGANIZATION,
    );
    const { etag } = await readPii(OWN_PII_PATH, origin, token);
    const res = await handleRequest(origin.db, apiRequest({
        method: 'DELETE',
        path: OWN_PII_PATH,
        token,
        headers: { 'If-Match': etag },
    }));
    assertStrictEquals(res.status, 204);
    await res.body?.cancel();
}

async function openDetail(
    page: Page, baseUrl: string, memberId: string,
): Promise<void> {
    await page.navigate(registryUrl(
        baseUrl, 'members', `id=${memberId}`,
    ));
    await page.ready('members');
    await page.waitFor('#member-edit-btn');
}

// The text under the Personal Information card's Email
// label, or null where no such text field exists.
const SHOWN_ADDRESS = `(() => {
    const label = [...document.querySelectorAll(
        '.member-cards-slot p.label',
    )].find(p => p.textContent.trim() === 'Email');
    const value = label?.nextElementSibling;
    return value?.tagName === 'P'
        ? value.textContent.trim()
        : null;
})()`;

const NO_ADDRESS_CONTROL =
    `document.querySelector(`
    + `'[data-member-field="email"], #member-email') === null`;

function noControlCarries(address: string): string {
    return `[...document.querySelectorAll(`
        + `'input, textarea, [contenteditable]')]`
        + `.every(el => !(el.isContentEditable`
        + ` ? el.textContent : el.value)`
        + `.includes(${JSON.stringify(address)}))`;
}

// Read mode: the address as text, and no control holding it.
async function assertReadOnlyAddress(
    page: Page, shown: string, held: string,
): Promise<void> {
    assertStrictEquals(
        await page.evaluate<boolean>(NO_ADDRESS_CONTROL),
        true,
        'an editable address input',
    );
    assertStrictEquals(
        await page.evaluate<string | null>(SHOWN_ADDRESS),
        shown,
        'the address is shown as text',
    );
    if (held !== '') {
        assertStrictEquals(
            await page.evaluate<boolean>(noControlCarries(held)),
            true,
            'a control carries the address',
        );
    }
}

function valueOf(selector: string): string {
    return `document.querySelector(${JSON.stringify(selector)})`
        + '.value';
}

async function beginEdit(page: Page): Promise<void> {
    await page.click('#member-edit-btn');
    await page.waitFor('#member-save-btn');
}

async function saveFields(
    page: Page,
    fields: readonly (readonly [string, string])[],
): Promise<void> {
    for (const [selector, value] of fields) {
        await fill(page, selector, value);
    }
    await page.click('#member-save-btn');
    await page.until(
        `[...document.querySelectorAll('.toast')]`
        + `.some(t => t.textContent.includes('Member saved'))`,
        'Member saved toast',
    );
    await page.waitFor('#member-edit-btn');
    assertStrictEquals(
        await page.evaluate<number>(
            `document.querySelectorAll('.toast-error').length`,
        ),
        0,
    );
}

// The status of each PUT the page is answered at `path`.
function putAnswersAt(page: Page, path: string): {
    readonly statuses: number[];
    off(): void;
} {
    const puts = new Set<string>();
    const statuses: number[] = [];
    const client = page.session.client;
    const offSent = client.on(
        'Network.requestWillBeSent',
        (params, sessionId) => {
            if (sessionId !== page.session.sessionId) return;
            const { requestId, request } = params as {
                readonly requestId: string;
                readonly request: {
                    readonly method: string;
                    readonly url: string;
                };
            };
            if (
                request.method === 'PUT'
                && new URL(request.url).pathname === path
            ) {
                puts.add(requestId);
            }
        },
    );
    const offAnswered = client.on(
        'Network.responseReceived',
        (params, sessionId) => {
            if (sessionId !== page.session.sessionId) return;
            const { requestId, response } = params as {
                readonly requestId: string;
                readonly response: { readonly status: number };
            };
            if (puts.has(requestId)) statuses.push(response.status);
        },
    );
    return {
        statuses,
        off: () => {
            offSent();
            offAnswered();
        },
    };
}

Deno.test(
    'an organization admin edits a co-member\'s address, and'
    + ' the save lands in member PII',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const before = await memberPiiOf(origin);
                const identityBefore = await identityPiiOf(origin);
                assert(before.email !== '');
                await openDetail(page, origin.baseUrl, LISA_WANG);
                await assertReadOnlyAddress(
                    page, before.email, before.email,
                );
                await beginEdit(page);
                assertStrictEquals(
                    await page.evaluate<string>(
                        valueOf('#member-email'),
                    ),
                    before.email,
                );
                await saveFields(page, [
                    ['#member-email', NEW_ADDRESS],
                ]);
                await assertReadOnlyAddress(
                    page, NEW_ADDRESS, NEW_ADDRESS,
                );
                assertEquals(
                    await memberPiiOf(origin),
                    { ...before, email: NEW_ADDRESS },
                );
                assertEquals(
                    await identityPiiOf(origin), identityBefore,
                );
            },
        );
    },
);

Deno.test(
    'a member whose member PII holds no address saves one',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                await putMemberPiiWithoutAddress(origin);
                const before = await memberPiiOf(origin);
                await openDetail(page, origin.baseUrl, LISA_WANG);
                await assertReadOnlyAddress(
                    page, DISPLAY_ABSENT, '',
                );
                await beginEdit(page);
                assertStrictEquals(
                    await page.evaluate<string>(
                        valueOf('#member-email'),
                    ),
                    '',
                );
                await saveFields(page, [
                    ['#member-email', NEW_ADDRESS],
                ]);
                assertEquals(
                    await memberPiiOf(origin),
                    { ...before, email: NEW_ADDRESS },
                );
            },
        );
    },
);

Deno.test(
    'a member who removed their details opens empty, and a'
    + ' save lands and names them',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                await removeOwnMemberPii(origin);
                await openDetail(page, origin.baseUrl, LISA_WANG);
                await assertReadOnlyAddress(
                    page, DISPLAY_ABSENT, '',
                );
                assertStrictEquals(
                    await page.evaluate<string>(
                        TEXT_OF('#member-panel h2'),
                    ),
                    MEMBER_WITHOUT_PII_NAME,
                );
                await beginEdit(page);
                assertEquals(
                    await page.evaluate<string[]>(`[${[
                        '#member-name', '#member-email',
                        '#member-phone', '#member-bio',
                    ].map(valueOf).join(', ')}]`),
                    ['', '', '', ''],
                );
                const answers = putAnswersAt(page, '/api' + PII_PATH);
                try {
                    await saveFields(page, [
                        ['#member-name', NEW_NAME],
                        ['#member-email', NEW_ADDRESS],
                    ]);
                } finally {
                    answers.off();
                }
                assertEquals(answers.statuses, [201]);
                assertStrictEquals(
                    await page.evaluate<string>(
                        TEXT_OF('#member-panel h2'),
                    ),
                    NEW_NAME,
                );
                assertEquals(await memberPiiOf(origin), {
                    name: NEW_NAME,
                    email: NEW_ADDRESS,
                    phone: '',
                    bio: '',
                });
            },
        );
    },
);

Deno.test(
    'a person on their own detail page sees their address'
    + ' as text, and an input holding it when editing',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                await openDetail(
                    page, origin.baseUrl, ADMIN_MEMBER_ID,
                );
                await assertReadOnlyAddress(
                    page, ADMIN_EMAIL, ADMIN_EMAIL,
                );
                await beginEdit(page);
                assertStrictEquals(
                    await page.evaluate<string>(
                        valueOf('#member-email'),
                    ),
                    ADMIN_EMAIL,
                );
            },
        );
    },
);
