import { assert, assertEquals, assertNotEquals } from '@std/assert';
import {
    type Origin, type Page, type PausedRequest, stays, useBrowser,
    withAdminPage, withHeldRequests,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { sleep } from '../../web-app/app/cdp-client.ts';
import {
    ORGANIZATION_TWO,
    STARK_ORGANIZATION,
} from '../../api/mock-data/seed-constants.ts';
import type {
    IdentityPiiEntity,
    MembershipProfileEntity,
} from '../../shared/types.ts';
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
                // The seeded profile carries dimensions, which
                // the save's whole-body replace must keep.
                const before = await profileAt(
                    origin, STARK_ORGANIZATION,
                );
                assertNotEquals(before.team_dimensions, {});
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
        team_dimensions: {},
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

const EDITED_PHONE = '+1 (555) 987-6543';

function isPiiPut(request: PausedRequest): boolean {
    return request.method === 'PUT'
        && request.url.endsWith('/pii');
}

// The organization admin's detail page in edit mode, its
// title and phone edited: the title rides the profile hop,
// the phone the contact hop. Both are set in one task, so a
// bell's repaint drops neither.
async function editTitleAndPhone(
    page: Page, origin: Origin,
): Promise<void> {
    await page.navigate(registryUrl(
        origin.baseUrl,
        'members',
        `id=${ADMIN_MEMBER_ID}`,
    ));
    await page.ready('members');
    await page.waitFor('#member-edit-btn');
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
                await editTitleAndPhone(page, origin);
                await withHeldRequests(
                    page, '*/identities/*', isPiiPut,
                    async (hold) => {
                        await page.evaluate(`document.querySelector(`
                            + `'#member-save-btn').click()`);
                        await hold.fail(await hold.next());
                        await page.until(
                            `[...document.querySelectorAll(`
                            + `'.toast-error')].some(t => t`
                            + `.textContent.includes(`
                            + `'Failed to save member'))`,
                            'Failed to save member toast',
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
                    (await GET<IdentityPiiEntity>(
                        origin.db,
                        `identities/${ADMIN_MEMBER_ID}/pii`,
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
// member read has answered.
function isSeatsRead(request: PausedRequest): boolean {
    return request.method === 'GET'
        && request.url.includes('/memberships/?state=accepted');
}

// The refreshes the profile's write starts before the
// contact hop lands: one by the local send, and one when the
// stream rings the writer's tab for that same write (bell
// reaches the browser, Decision 11). The page hears every
// member channel with one handler, so the ring, which
// wakes them all at once, is one refresh.
const REFRESHES_BEFORE_CONTACT_HOP = 2;
// The members list beside the panel hears those same two
// with one handler of its own, and reads its roster at the
// seats read's own address once for each.
const LIST_READS_BEFORE_CONTACT_HOP = 2;

// The profile's bell starts refreshes whose member reads
// answer before the contact hop lands. Held at their next
// read, they resolve after the save's reload: none may bring
// back the phone the page's own write replaced.
Deno.test(
    'a refresh sent before the contact hop never undoes the save',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                await editTitleAndPhone(page, origin);
                // Which request each held one is, in order.
                const kinds: string[] = [];
                await withHeldRequests(
                    page, '*/api/*',
                    (request) => {
                        const kind = isPiiPut(request)
                            ? 'pii'
                            : isSeatsRead(request)
                            ? 'seats'
                            : undefined;
                        if (kind !== undefined) kinds.push(kind);
                        return kind !== undefined;
                    },
                    async (hold) => {
                        await page.evaluate(`document.querySelector(`
                            + `'#member-save-btn').click()`);
                        // A seats read is sent only once its
                        // refresh's member read has answered,
                        // which the held contact hop precedes.
                        await hold.heldAtLeast(
                            1 + REFRESHES_BEFORE_CONTACT_HOP
                            + LIST_READS_BEFORE_CONTACT_HOP,
                        );
                        // A surplus refresh would be held in
                        // this window too, and counted.
                        await sleep(STAY_MS);
                        hold.stopHolding();
                        // The list's reads go out at once, so
                        // they may come before the contact hop.
                        assertEquals([...kinds].sort(), [
                            'pii',
                            ...Array(
                                REFRESHES_BEFORE_CONTACT_HOP
                                + LIST_READS_BEFORE_CONTACT_HOP,
                            ).fill('seats'),
                        ]);
                        // Each held request, in the order it
                        // was held: the contact hop goes on
                        // now, and the seats reads once the
                        // save has landed.
                        const seats: string[] = [];
                        let pii: string | undefined;
                        for (const kind of kinds) {
                            const id = await hold.next();
                            if (kind === 'pii') pii = id;
                            else seats.push(id);
                        }
                        assert(pii !== undefined, 'the contact hop');
                        await hold.release(pii);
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
                        for (const id of seats) {
                            await hold.release(id);
                        }
                        await stays(page, PAGE_PHONE, STAY_MS);
                    },
                );
                assertEquals(
                    await page.evaluate<string | undefined>(
                        PAGE_PHONE,
                    ),
                    EDITED_PHONE,
                );
            },
        );
    },
);
