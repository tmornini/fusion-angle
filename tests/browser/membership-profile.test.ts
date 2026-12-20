import {
    assert, assertEquals, assertNotEquals,
} from '@std/assert';
import {
    type Origin, type Page, type PausedRequest, rewriteBehind,
    SECOND_EMAIL, stays, useBrowser, valuesSeen, watchValues,
    withAdminPage, withHeldRequests, withMemberPage,
    writeBehindPages,
} from './fixtures.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import {
    ORGANIZATION_TWO,
    STARK_ORGANIZATION,
} from '../../api/mock-data/seed-constants.ts';
import type {
    MemberPiiBody,
    MembershipProfileEntity,
} from '../../shared/types.ts';
import { DISPLAY_ABSENT } from '../../web-app/app/format.ts';
import { DELETE, GET } from '../in-page-facade.ts';
import { operationIdHeader } from '../operation-id-header.ts';
import { organizationToken } from '../token-fixtures.ts';

const browser = useBrowser();
const ADMIN_MEMBER_ID = 'XXZruirZyAOoRpNxaDnpSA';
const EDITED_TITLE = 'Chief Operating Officer';
const TITLE_AT_ORGANIZATION_TWO = 'Contractor';
// The read-mode Title field's value: the text beside the
// label that reads Title.
const PAGE_TITLE = `[...document.querySelectorAll(`
    + `'.member-cards-slot p.label')]`
    + `.find(p => p.textContent.trim() === 'Title')`
    + `?.nextElementSibling?.textContent.trim()`;

function profilePath(organization: string): string {
    return `organizations/${organization}`
        + `/invitations/${organization}:${ADMIN_MEMBER_ID}`
        + '/profile';
}

function memberPiiPath(organization: string): string {
    return `organizations/${organization}`
        + `/invitations/${organization}:${ADMIN_MEMBER_ID}`
        + '/pii';
}

// The profile as the organization admin reads it at one
// organization, through the origin's own adapter.
async function profileAt(
    origin: Origin, organization: string,
): Promise<MembershipProfileEntity> {
    return (await GET<MembershipProfileEntity>(
        origin.db,
        profilePath(organization),
        await organizationToken(ADMIN_MEMBER_ID, organization),
        operationIdHeader(),
    )).body().toValue();
}

async function profileTitleAt(
    origin: Origin, organization: string,
): Promise<string> {
    return (await profileAt(origin, organization)).title;
}

Deno.test(
    'an edit at one organization leaves the other\'s profile',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const before = await profileAt(
                    origin, STARK_ORGANIZATION,
                );
                await page.navigate(registryUrl(
                    origin.baseUrl,
                    'members',
                    `id=${ADMIN_MEMBER_ID}`,
                ));
                await page.ready('members');
                await page.waitFor('#member-edit-btn');
                await page.click('#member-edit-btn');
                await page.waitFor('#member-title');
                await page.evaluate(`(() => {
                    const title =
                        document.querySelector('#member-title');
                    title.focus();
                    title.select();
                })()`);
                await page.type(EDITED_TITLE);
                // A save that changes no contact detail sends
                // the profile alone.
                let piiPuts = 0;
                await withHeldRequests(
                    page, '*/api/*',
                    (request) => {
                        if (isPiiPut(request)) piiPuts += 1;
                        return false;
                    },
                    async () => {
                        await page.click('#member-save-btn');
                        await page.until(
                            `[...document.querySelectorAll(`
                            + `'.toast')].some(t => t.textContent`
                            + `.includes('Member saved'))`,
                            'Member saved toast',
                        );
                        await page.until(
                            `document.querySelector(`
                            + `'#member-title') === null`,
                            'read mode',
                        );
                    },
                );
                assertEquals(piiPuts, 0);
                assertEquals(
                    await page.evaluate<string | undefined>(
                        PAGE_TITLE,
                    ),
                    EDITED_TITLE,
                );
                assertEquals(
                    await profileAt(origin, STARK_ORGANIZATION),
                    { ...before, title: EDITED_TITLE },
                );
                assertEquals(
                    Object.keys(await profileAt(
                        origin, STARK_ORGANIZATION,
                    )).sort(),
                    ['department', 'id', 'strengths', 'title'],
                );
                assertEquals(
                    await profileTitleAt(
                        origin, ORGANIZATION_TWO,
                    ),
                    TITLE_AT_ORGANIZATION_TWO,
                );
            },
        );
    },
);

const FIRST_TITLE = 'Field Engineer';
const SECOND_TITLE = 'Principal Engineer';

// What the page saves for a seat that had no profile: the
// title typed, and nothing the form did not collect.
function createdProfile(title: string): MembershipProfileEntity {
    return {
        id: `${STARK_ORGANIZATION}:${ADMIN_MEMBER_ID}`,
        title,
        department: '',
        strengths: [],
    };
}

Deno.test(
    'two saves in a row land on a seat that had no profile',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const token = await organizationToken(
                    ADMIN_MEMBER_ID, STARK_ORGANIZATION,
                );
                const stored = async () =>
                    (await GET<MembershipProfileEntity>(
                        origin.db,
                        profilePath(STARK_ORGANIZATION),
                        token,
                        operationIdHeader(),
                    )).body().toValue();
                // Each step is one task in the page, so a
                // bell's repaint between two of them drops
                // neither the click nor the typed value.
                const saveTitle = async (title: string) => {
                    await page.waitFor('#member-edit-btn');
                    await page.evaluate(`document.querySelector(`
                        + `'#member-edit-btn').click()`);
                    await page.waitFor('#member-title');
                    await page.evaluate(`(() => {
                        const title = document.querySelector(
                            '#member-title');
                        title.value = ${JSON.stringify(title)};
                        title.dispatchEvent(new Event(
                            'input', { bubbles: true }));
                    })()`);
                    await page.evaluate(`document.querySelector(`
                        + `'#member-save-btn').click()`);
                    await page.until(
                        `document.querySelector(`
                        + `'#member-title') === null && (`
                        + PAGE_TITLE
                        + `) === ${JSON.stringify(title)}`,
                        `read mode showing ${title}`,
                    );
                };
                // Every seeded seat has a profile; this one
                // is removed before the page reads it.
                await DELETE(
                    origin.db,
                    profilePath(STARK_ORGANIZATION),
                    token,
                    operationIdHeader(),
                );
                await page.navigate(registryUrl(
                    origin.baseUrl,
                    'members',
                    `id=${ADMIN_MEMBER_ID}`,
                ));
                await page.ready('members');
                await saveTitle(FIRST_TITLE);
                assertEquals(
                    await stored(), createdProfile(FIRST_TITLE),
                );
                await saveTitle(SECOND_TITLE);
                assertEquals(
                    await stored(), createdProfile(SECOND_TITLE),
                );
            },
        );
    },
);

// The department select's chosen option, as the form shows it.
const FORM_DEPARTMENT = `(() => {
    const select = document.querySelector('#member-department');
    return {
        value: select.value,
        shown: select.selectedOptions[0]?.textContent.trim(),
    };
})()`;
const NO_DEPARTMENT = { value: '', shown: '(none)' };
// The read-mode Department field's value.
const PAGE_DEPARTMENT = `[...document.querySelectorAll(`
    + `'.member-cards-slot p.label')]`
    + `.find(p => p.textContent.trim() === 'Department')`
    + `?.nextElementSibling?.textContent.trim()`;

Deno.test(
    'a seat with no department shows none and keeps none',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const token = await organizationToken(
                    ADMIN_MEMBER_ID, STARK_ORGANIZATION,
                );
                await DELETE(
                    origin.db,
                    profilePath(STARK_ORGANIZATION),
                    token,
                    operationIdHeader(),
                );
                await openAdmin(page, origin);
                await page.evaluate(`document.querySelector(`
                    + `'#member-edit-btn').click()`);
                await page.waitFor('#member-department');
                assertEquals(
                    await page.evaluate(FORM_DEPARTMENT),
                    NO_DEPARTMENT,
                );
                // The select changes, as a picker closed on
                // what it shows does, and the title is typed.
                await page.evaluate(`(() => {
                    document.querySelector('#member-department')
                        .dispatchEvent(new Event(
                            'change', { bubbles: true }));
                    const title =
                        document.querySelector('#member-title');
                    title.value = ${JSON.stringify(FIRST_TITLE)};
                    title.dispatchEvent(new Event(
                        'input', { bubbles: true }));
                    document.querySelector('#member-save-btn')
                        .click();
                })()`);
                await page.until(
                    `document.querySelector(`
                    + `'#member-title') === null`,
                    'read mode',
                );
                assertEquals(
                    await profileAt(origin, STARK_ORGANIZATION),
                    createdProfile(FIRST_TITLE),
                );
            },
        );
    },
);

Deno.test(
    'choosing no department clears the one held',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const before = await profileAt(
                    origin, STARK_ORGANIZATION,
                );
                assertNotEquals(before.department, '');
                await openAdmin(page, origin);
                await page.evaluate(`document.querySelector(`
                    + `'#member-edit-btn').click()`);
                await page.waitFor('#member-department');
                await page.evaluate(`(() => {
                    const select =
                        document.querySelector('#member-department');
                    const none = [...select.options].find(
                        o => o.textContent.trim() === '(none)');
                    if (none === undefined) {
                        throw new Error('no (none) option');
                    }
                    none.selected = true;
                    select.dispatchEvent(new Event(
                        'change', { bubbles: true }));
                    document.querySelector('#member-save-btn')
                        .click();
                })()`);
                await page.until(
                    `document.querySelector(`
                    + `'#member-department') === null`
                    + ` && (${PAGE_DEPARTMENT}) === `
                    + JSON.stringify(DISPLAY_ABSENT),
                    'read mode showing no department',
                );
                assertEquals(
                    await profileAt(origin, STARK_ORGANIZATION),
                    { ...before, department: '' },
                );
            },
        );
    },
);

const EDITED_PHONE = '+1 (555) 987-6543';

function isPiiPut(request: PausedRequest): boolean {
    return request.method === 'PUT'
        && request.url.endsWith('/pii');
}

async function openAdmin(page: Page, origin: Origin): Promise<void> {
    await page.navigate(registryUrl(
        origin.baseUrl,
        'members',
        `id=${ADMIN_MEMBER_ID}`,
    ));
    await page.ready('members');
    await page.waitFor('#member-edit-btn');
}

// Opens the form and edits the title and the phone: the
// title rides the profile hop, the phone the contact hop.
// Both are set in one task, so a bell's repaint drops
// neither.
async function editTitleAndPhone(page: Page): Promise<void> {
    await page.evaluate(`document.querySelector(`
        + `'#member-edit-btn').click()`);
    await page.waitFor('#member-title');
    await page.evaluate(`(() => {
        for (const [id, value] of [
            ['#member-title', ${JSON.stringify(EDITED_TITLE)}],
            ['#member-phone', ${JSON.stringify(EDITED_PHONE)}],
        ]) {
            const field = document.querySelector(id);
            field.value = value;
            field.dispatchEvent(new Event(
                'input', { bubbles: true }));
        }
    })()`);
}

// The profile lands and the contact hop is lost. The page
// holds the head the profile landed, so the retry replaces
// it: a page still holding the head it read would send a
// stale If-Match, and the retry would answer 412.
Deno.test(
    'a retry after a lost contact hop saves the member',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const token = await organizationToken(
                    ADMIN_MEMBER_ID, STARK_ORGANIZATION,
                );
                await openAdmin(page, origin);
                await editTitleAndPhone(page);
                await withHeldRequests(
                    page, '*/invitations/*', isPiiPut,
                    async (hold) => {
                        await page.evaluate(`document.querySelector(`
                            + `'#member-save-btn').click()`);
                        await hold.fail(await hold.next());
                        await page.until(
                            `[...document.querySelectorAll(`
                            + `'.toast-error')].some(t => t`
                            + `.textContent.includes(`
                            + `'Saved: title. Might not have been'`
                            + ` + ' saved: phone. Try again.'))`,
                            'which half was lost',
                        );
                        assertEquals(
                            await page.evaluate<boolean>(
                                `document.querySelector(`
                                + `'#member-title') !== null`,
                            ),
                            true,
                        );
                        hold.stopHolding();
                        await page.evaluate(`document.querySelector(`
                            + `'#member-save-btn').click()`);
                        await page.until(
                            `[...document.querySelectorAll(`
                            + `'.toast')].some(t => t.textContent`
                            + `.includes('Member saved'))`
                            + ` && document.querySelector(`
                            + `'#member-title') === null`,
                            'Member saved in read mode',
                        );
                    },
                );
                assertEquals(
                    await profileTitleAt(
                        origin, STARK_ORGANIZATION,
                    ),
                    EDITED_TITLE,
                );
                assertEquals(
                    (await GET<MemberPiiBody>(
                        origin.db,
                        memberPiiPath(STARK_ORGANIZATION),
                        token,
                        operationIdHeader(),
                    )).body().toValue().phone,
                    EDITED_PHONE,
                );
            },
        );
    },
);

// The read-mode Phone field's value.
const PAGE_PHONE = `[...document.querySelectorAll(`
    + `'.member-cards-slot p.label')]`
    + `.find(p => p.textContent.trim() === 'Phone')`
    + `?.nextElementSibling?.textContent.trim()`;
// Long enough for a released read to land and repaint.
const STAY_MS = 1500;

// The refresh's admin-seat read, which it sends after its
// member read has answered. The list beside the panel reads
// its roster at the same address.
function isSeatsRead(request: PausedRequest): boolean {
    return request.method === 'GET'
        && request.url.includes('/memberships/?state=accepted');
}

// One ring, read by the panel and by the list.
const SEATS_READS_OF_A_RING = 2;

// A bell's refresh whose member read answered before the
// edit began, held at its next read until the save has
// landed: it may not bring back the phone the save replaced.
Deno.test(
    'a refresh sent before the edit never undoes the save',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                await openAdmin(page, origin);
                await withHeldRequests(
                    page, '*/api/*', isSeatsRead,
                    async (hold) => {
                        await writeBehindPages(origin);
                        await hold.heldAtLeast(
                            SEATS_READS_OF_A_RING,
                        );
                        hold.stopHolding();
                        await editTitleAndPhone(page);
                        await page.evaluate(`document.querySelector(`
                            + `'#member-save-btn').click()`);
                        await page.until(
                            `[...document.querySelectorAll(`
                            + `'.toast')].some(t => t.textContent`
                            + `.includes('Member saved'))`
                            + ` && document.querySelector(`
                            + `'#member-title') === null`
                            + ` && (${PAGE_PHONE}) === `
                            + JSON.stringify(EDITED_PHONE),
                            'saved, in read mode, with the new phone',
                        );
                        await watchValues(
                            page, '#member-panel', PAGE_PHONE,
                        );
                        await hold.releaseHeld();
                        await stays(page, PAGE_PHONE, STAY_MS);
                    },
                );
                // The old phone was never painted, not even
                // for a moment before a later read repaired it.
                assertEquals(await valuesSeen(page), [EDITED_PHONE]);
            },
        );
    },
);

const JESSICA_PARK_ID = 'zyGBRshxOnKHUfcyFRqowg';
const SARAH_CHEN_ID = 'MQFcPtrZPIGjMCRAXtZUnA';
// The open panel as a plain member reads it: its text, the
// labels its cards draw, and the actions and retry it holds.
const PANEL_READ = `(() => {
    const panel = document.querySelector('#member-panel');
    return {
        text: panel.textContent,
        labels: [...panel.querySelectorAll(
            '.member-cards-slot p.label')]
            .map(p => p.textContent.trim()),
        edit: document.querySelector('#member-edit-btn') !== null,
        remove:
            document.querySelector('#member-remove-btn') !== null,
        retry: panel.querySelector('[data-retry-btn]') !== null,
    };
})()`;

type PanelRead = {
    readonly text: string;
    readonly labels: readonly string[];
    readonly edit: boolean;
    readonly remove: boolean;
    readonly retry: boolean;
};

Deno.test(
    'a plain member opens a co-member and themselves',
    async () => {
        await withMemberPage(
            browser.get(),
            SECOND_EMAIL,
            async (page, origin) => {
                const coMemberReads = async (): Promise<PanelRead> => {
                    const read =
                        await page.evaluate<PanelRead>(PANEL_READ);
                    assertEquals(read.edit, false);
                    assertEquals(read.remove, false);
                    assert(
                        read.labels.includes('Email'),
                        'a co-member\'s panel draws its labels',
                    );
                    assert(
                        read.labels.includes('Phone'),
                        'a co-member\'s panel draws the Phone label',
                    );
                    assert(
                        read.labels.includes('Bio'),
                        'a co-member\'s panel draws the Bio label',
                    );
                    return read;
                };
                await page.navigate(registryUrl(
                    origin.baseUrl,
                    'members',
                    `id=${JESSICA_PARK_ID}`,
                ));
                await page.ready('members');
                await page.until(
                    `document.querySelector('.member-cards-slot')`
                    + `?.textContent.includes('Jessica Park')`,
                    'the panel showing Jessica Park',
                );
                const read = await coMemberReads();
                assertEquals(read.retry, false);
                for (
                    const shown of [
                        seedAddress('jessica.park'),
                        'Data Scientist',
                        'Analytics',
                        'Statistical Analysis',
                        '+1 (555) 429-0153',
                        'Data scientist passionate about turning'
                        + ' complex datasets into actionable'
                        + ' business insights.',
                    ]
                ) {
                    assert(read.text.includes(shown), shown);
                }
                assert(
                    await page.evaluate<boolean>(
                        `[...document.querySelectorAll(`
                        + `'#member-list .list-detail-row-badges'`
                        + `)].some(b => b.textContent.trim() !== '')`,
                    ),
                    'a list row draws a badge',
                );
                await rewriteBehind(
                    origin,
                    `organizations/${STARK_ORGANIZATION}`
                    + `/invitations/${STARK_ORGANIZATION}`
                    + `:${JESSICA_PARK_ID}/profile`,
                    { title: 'Staff Data Scientist' },
                );
                await page.until(
                    `document.querySelector('.member-cards-slot')`
                    + `?.textContent.includes('Staff Data Scientist')`,
                    'the panel showing the rewritten title',
                );
                await coMemberReads();
                await page.navigate(registryUrl(
                    origin.baseUrl,
                    'members',
                    `id=${SARAH_CHEN_ID}`,
                ));
                await page.ready('members');
                await page.until(
                    `document.querySelector('.member-cards-slot')`
                    + `?.textContent.includes('Sarah Chen')`,
                    'the panel showing Sarah Chen',
                );
                const own = await page.evaluate<PanelRead>(PANEL_READ);
                assert(
                    own.text.includes('+1 (555) 201-3847'),
                    'her own panel shows her phone',
                );
                assert(
                    own.labels.includes('Phone'),
                    'her own panel draws the Phone label',
                );
                assert(
                    own.labels.includes('Bio'),
                    'her own panel draws the Bio label',
                );
                assertEquals(own.edit, false);
                assertEquals(own.remove, false);
            },
        );
    },
);
