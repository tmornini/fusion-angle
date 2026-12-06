import { assertEquals, assertNotEquals } from '@std/assert';
import {
    type Origin, useBrowser, withAdminPage,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import {
    ORGANIZATION_TWO,
    STARK_ORGANIZATION,
} from '../../api/mock-data/seed-constants.ts';
import type { MembershipProfileEntity } from
    '../../shared/types.ts';
import { GET } from '../in-page-facade.ts';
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
                    'member-detail',
                    `memberId=${ADMIN_MEMBER_ID}`,
                ));
                await page.ready('member-detail');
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
