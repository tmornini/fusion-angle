import { assert, assertEquals, assertStrictEquals } from
    '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { apiRequest } from '../http-fixtures.ts';
import {
    ADMIN_EMAIL, adminToken, useBrowser, withAdminPage,
    type Origin, type Page,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { DISPLAY_ABSENT } from '../../web-app/app/format.ts';

// The address is frozen at the PII PUT, so the Members
// detail page shows it as text and a save sends back the
// address it read: the one it holds, or '' for none.
const browser = useBrowser();
// The seed's Lisa Wang: a Stark co-member of the demo
// organization admin.
const LISA_WANG = 'RPzLGrWcstxLaHoBcViPLQ';
const ADMIN_MEMBER_ID = 'XXZruirZyAOoRpNxaDnpSA';
const NEW_NAME = 'Lisa W. Wang';

type Pii = {
    readonly name: string;
    readonly email: string;
    readonly phone: string;
    readonly bio: string;
};

function piiPath(id: string): string {
    return '/identities/' + id + '/pii';
}

async function readPii(
    origin: Origin, id: string,
): Promise<{ pii: Pii; etag: string }> {
    const res = await handleRequest(origin.db, apiRequest({
        method: 'GET',
        path: piiPath(id),
        token: await adminToken(),
    }));
    assertStrictEquals(res.status, 200);
    const etag = res.headers.get('etag');
    assert(etag !== null);
    const { name, email, phone, bio } = await res.json() as Pii;
    return { pii: { name, email, phone, bio }, etag };
}

async function deletePii(
    origin: Origin, id: string,
): Promise<void> {
    const { etag } = await readPii(origin, id);
    const res = await handleRequest(origin.db, apiRequest({
        method: 'DELETE',
        path: piiPath(id),
        token: await adminToken(),
        headers: { 'If-Match': etag },
    }));
    assertStrictEquals(res.status, 204);
    await res.body?.cancel();
}

// A slot emptied by a DELETE admits only '': the way a
// person comes to hold PII with no address.
async function putPiiWithoutAddress(
    origin: Origin, id: string,
): Promise<void> {
    await deletePii(origin, id);
    const res = await handleRequest(origin.db, apiRequest({
        method: 'PUT',
        path: piiPath(id),
        token: await adminToken(),
        body: { name: 'Lisa Wang', email: '', phone: '', bio: '' },
    }));
    assertStrictEquals(res.status, 201);
    await res.body?.cancel();
}

async function openDetail(
    page: Page, baseUrl: string, memberId: string,
): Promise<void> {
    await page.navigate(registryUrl(
        baseUrl, 'member-detail', `memberId=${memberId}`,
    ));
    await page.ready('member-detail');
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

async function beginEdit(page: Page): Promise<void> {
    await page.click('#member-edit-btn');
    await page.waitFor('#member-save-btn');
}

async function saveName(page: Page, name: string): Promise<void> {
    await page.evaluate(`(() => {
        const input = document.querySelector('#member-name');
        input.value = ${JSON.stringify(name)};
        input.dispatchEvent(
            new Event('input', { bubbles: true }),
        );
        return true;
    })()`);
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

Deno.test(
    'an organization admin sees a co-member address as text'
    + ' and a name save keeps it',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const before = (await readPii(origin, LISA_WANG))
                    .pii;
                assert(before.email !== '');
                await openDetail(page, origin.baseUrl, LISA_WANG);
                await assertReadOnlyAddress(
                    page, before.email, before.email,
                );
                await beginEdit(page);
                await assertReadOnlyAddress(
                    page, before.email, before.email,
                );
                await saveName(page, NEW_NAME);
                await assertReadOnlyAddress(
                    page, before.email, before.email,
                );
                const after = (await readPii(origin, LISA_WANG))
                    .pii;
                assertEquals(after, { ...before, name: NEW_NAME });
            },
        );
    },
);

Deno.test(
    'a member whose PII holds no address shows none and'
    + ' saves with an empty address',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                await putPiiWithoutAddress(origin, LISA_WANG);
                await openDetail(page, origin.baseUrl, LISA_WANG);
                await assertReadOnlyAddress(
                    page, DISPLAY_ABSENT, '',
                );
                await beginEdit(page);
                await assertReadOnlyAddress(
                    page, DISPLAY_ABSENT, '',
                );
                await saveName(page, NEW_NAME);
                const after = (await readPii(origin, LISA_WANG))
                    .pii;
                assertEquals(after, {
                    name: NEW_NAME, email: '', phone: '', bio: '',
                });
            },
        );
    },
);

Deno.test(
    'a member whose PII was removed shows no address and'
    + ' saves with an empty address',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                await deletePii(origin, LISA_WANG);
                await openDetail(page, origin.baseUrl, LISA_WANG);
                await assertReadOnlyAddress(
                    page, DISPLAY_ABSENT, '',
                );
                await beginEdit(page);
                await assertReadOnlyAddress(
                    page, DISPLAY_ABSENT, '',
                );
                await saveName(page, NEW_NAME);
                const after = (await readPii(origin, LISA_WANG))
                    .pii;
                assertEquals(after, {
                    name: NEW_NAME, email: '', phone: '', bio: '',
                });
            },
        );
    },
);

Deno.test(
    'a person on their own detail page sees their address'
    + ' as text',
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
                await assertReadOnlyAddress(
                    page, ADMIN_EMAIL, ADMIN_EMAIL,
                );
            },
        );
    },
);
