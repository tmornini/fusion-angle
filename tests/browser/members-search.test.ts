import { assert, assertStrictEquals } from '@std/assert';
import { buildMembers } from
    '../../api/mock-data/members.ts';
import {
    postServiceMemberCreation,
    queryMembershipEntities,
} from '../../client/index.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';
import { inPageContext } from '../in-page-facade.ts';
import {
    adminToken,
    useBrowser,
    withAdminPage,
    type Origin,
    type Page,
    type RequestHold,
    withHeldRequests,
    writeBehindPages,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { sleep } from '../../web-app/app/cdp-client.ts';

const browser = useBrowser();

// One edit short of Emily Rodriguez's surname: the box
// forgives a typo the old substring filter could not.
const TYPO = 'Rodrigez';
// A service member the seed does not carry, written after
// the page painted its roster.
const NEWCOMER = 'Quillfeather';
// One ring wakes the human, AI, and service channels at
// once, and the list hears all three with one handler: one
// read of the roster. The member open beside it, a person,
// hears them with one handler too, and reads the admin
// seats at the roster's own address: one read more.
const BELL_READS = 2;
// Long enough for a surplus read to be sent and held.
const STAY_MS = 1500;

function seededId(name: string): string {
    const member = buildMembers().find((m) => m.name === name);
    assert(member !== undefined, name);
    return member.id;
}

const ROW_IDS = `JSON.stringify([...document.querySelectorAll(`
    + `'#member-list [data-member-id]')]`
    + `.map(row => row.getAttribute('data-member-id')))`;

async function rowIds(page: Page): Promise<string[]> {
    return JSON.parse(await page.evaluate<string>(ROW_IDS));
}

async function openMembers(
    page: Page, origin: Origin,
): Promise<string[]> {
    await page.navigate(registryUrl(origin.baseUrl, 'members'));
    await page.ready('members');
    await page.until(
        `document.querySelectorAll(`
        + `'#member-list [data-member-id]').length > 1`,
        'member rows',
    );
    return await rowIds(page);
}

async function typeInBox(
    page: Page, text: string,
): Promise<void> {
    await page.evaluate(`(() => {
        const box = document.getElementById('member-search');
        box.value = ${JSON.stringify(text)};
        box.dispatchEvent(
            new Event('input', { bubbles: true }));
    })()`);
}

async function answerIds(
    origin: Origin, text: string,
): Promise<Set<string>> {
    const ctx = inPageContext(origin.db, await adminToken());
    const answer = await queryMembershipEntities(
        ctx, text, 'accepted',
    );
    return new Set(
        answer.map((part) => part.body().toValue().identity_id),
    );
}

async function untilRows(
    page: Page,
    expected: readonly string[],
    label: string,
): Promise<void> {
    await page.until(
        `(() => {
            const expected = ${JSON.stringify([...expected])};
            const ids = ${ROW_IDS};
            return ids === JSON.stringify(expected);
        })()`,
        label,
    );
}

Deno.test(
    'the box narrows the roster',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const emily = seededId('Emily Rodriguez');
                const sarah = seededId('Sarah Chen');
                const roster = await openMembers(page, origin);
                assert(roster.includes(emily));
                assert(roster.includes(sarah));
                const matched = await answerIds(origin, TYPO);
                assert(matched.has(emily), 'the typo matches');
                assert(!matched.has(sarah));
                await typeInBox(page, TYPO);
                await page.until(
                    `(() => {
                        const ids = JSON.parse(${ROW_IDS});
                        return ids.includes(${
                            JSON.stringify(emily)
                        }) && !ids.includes(${
                            JSON.stringify(sarah)
                        });
                    })()`,
                    'the roster narrowed to the answer',
                );
                const narrowed = await rowIds(page);
                assert(
                    narrowed.every((id) => matched.has(id)),
                    'every row is in the answer',
                );
                assert(narrowed.length < roster.length);
            },
        );
    },
);

Deno.test(
    'clearing restores the roster',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const roster = await openMembers(page, origin);
                await typeInBox(page, TYPO);
                await page.until(
                    `JSON.parse(${ROW_IDS}).length < ${
                        roster.length
                    }`,
                    'the roster narrowed',
                );
                await typeInBox(page, '');
                await untilRows(
                    page, roster, 'the whole roster again',
                );
            },
        );
    },
);

// The page's GETs of the accepted roster, held at the
// browser's network layer while holding is on; every
// other request passes.
function holdRosterReads(
    page: Page, fn: (hold: RequestHold) => Promise<void>,
): Promise<void> {
    return withHeldRequests(
        page,
        '*/memberships/*',
        (request) => request.method === 'GET'
            && request.url.includes('state=accepted'),
        fn,
    );
}

function hasRow(id: string): string {
    return `JSON.parse(${ROW_IDS}).includes(${
        JSON.stringify(id)
    })`;
}

Deno.test(
    'a keystroke during a bell\'s read keeps the fresh'
    + ' roster',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const roster = await openMembers(page, origin);
                const ctx = inPageContext(
                    origin.db, await adminToken(),
                );
                const newcomer = generateIdentifier();
                // The painted roster stays stale until the
                // write below: this one rings no page.
                await origin.withBellMuted(() =>
                    postServiceMemberCreation(ctx, newcomer, {
                        name: NEWCOMER + ' relay',
                        description: 'Relays the nightly build.',
                    }));
                assert(
                    (await answerIds(origin, NEWCOMER))
                        .has(newcomer),
                    'the QUERY names the newcomer',
                );
                await holdRosterReads(page, async (hold) => {
                    await writeBehindPages(origin);
                    await hold.heldAtLeast(BELL_READS);
                    // A surplus read would be held in this
                    // window too, and counted.
                    await sleep(STAY_MS);
                    hold.stopHolding();
                    assertStrictEquals(
                        hold.heldCount(), BELL_READS,
                    );
                    await typeInBox(page, NEWCOMER);
                    await page.until(
                        hasRow(newcomer),
                        'the newcomer under its search',
                    );
                    await hold.releaseHeld();
                    await typeInBox(page, '');
                    await page.until(
                        `${hasRow(newcomer)} && JSON.parse(${
                            ROW_IDS
                        }).length === ${roster.length + 1}`,
                        'the fresh roster, cleared',
                    );
                });
            },
        );
    },
);

Deno.test(
    'text in the box before the roster lands narrows it',
    async () => {
        await withAdminPage(
            browser.get(),
            async (page, origin) => {
                const emily = seededId('Emily Rodriguez');
                const sarah = seededId('Sarah Chen');
                await holdRosterReads(page, async (hold) => {
                    await page.navigate(
                        registryUrl(origin.baseUrl, 'members'),
                    );
                    await hold.heldAtLeast(1);
                    await page.until(
                        `document.getElementById(`
                        + `'member-search') !== null`,
                        'the members box',
                    );
                    // As the browser restores a box: a value
                    // with no input event.
                    await page.evaluate(`(() => {
                        document.getElementById(
                            'member-search').value =
                            ${JSON.stringify(TYPO)};
                    })()`);
                    hold.stopHolding();
                    await hold.releaseHeld();
                    await page.until(
                        `${hasRow(emily)} && !${hasRow(sarah)}`,
                        'the roster narrowed on landing',
                    );
                });
            },
        );
    },
);
