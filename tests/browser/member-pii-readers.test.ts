import { assertEquals } from '@std/assert';
import {
    recordRequests, SECOND_EMAIL, useBrowser, withAdminPage,
    withMemberPage, withTimeout, type Page, type SentRequest,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { flowIdNamed, ONBOARDING } from './canvas.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';

// Every page that names people names them by the roster's
// member PII, so no page asks for another person's
// identity PII: an organization admin's pages and a plain
// member's alike.
const browser = useBrowser();
// The seed's Tony Stark, the organization admin; Sarah
// Chen, a plain member at Stark; and Jessica Park, the
// co-member whose detail page each opens.
const TONY_STARK = 'XXZruirZyAOoRpNxaDnpSA';
const SARAH_CHEN = 'MQFcPtrZPIGjMCRAXtZUnA';
const JESSICA_PARK = 'zyGBRshxOnKHUfcyFRqowg';
const IDENTITY_PII = /^\/api\/identities\/([^/]+)\/pii$/;
const ORGANIZATION = '/api/organizations/' + STARK_ORGANIZATION;
// The roster, which names the people on every page that
// reads them, and the palette.
const ROSTER = ORGANIZATION + '/memberships/?state=accepted';
// The objectives, which the dashboard and Projects read.
const OBJECTIVES = ORGANIZATION + '/objectives/';
// How long a page that read its people waits for a read
// it should not send.
const QUIET_MS = 500;

// Each page, the read that shows it ran, and how many
// answers there show the page's own. Invitations waits for
// two: the top bar's pending-invitations indicator sends
// one copy of that read on every page, and the page sends
// its own.
type Load = {
    readonly key: string;
    readonly query?: string;
    readonly waitsOn: string;
    readonly answers: number;
    readonly panel?: { readonly name: string; readonly says: string };
};

// Identities, which the organization admin alone opens.
const IDENTITIES_LOADS: readonly Load[] = [
    { key: 'identities', waitsOn: ROSTER, answers: 1 },
    {
        key: 'identities', query: 'id=' + JESSICA_PARK,
        waitsOn: ROSTER, answers: 1,
        panel: { name: '#identity-panel h2', says: 'Jessica Park' },
    },
];

function loads(flowId: string, reader: string): readonly Load[] {
    return [
        ...(reader === TONY_STARK ? IDENTITIES_LOADS : []),
        { key: 'dashboard', waitsOn: OBJECTIVES, answers: 1 },
        { key: 'members', waitsOn: ROSTER, answers: 1 },
        {
            key: 'members', query: 'id=' + JESSICA_PARK,
            waitsOn: ROSTER, answers: 1,
            panel: { name: '#member-panel h2', says: 'Jessica Park' },
        },
        {
            key: 'invitations',
            waitsOn: '/api/identities/' + reader
                + '/invitations/?state=pending',
            answers: 2,
        },
        { key: 'ideas', waitsOn: ROSTER, answers: 1 },
        { key: 'projects', waitsOn: OBJECTIVES, answers: 1 },
        { key: 'workbox', waitsOn: ROSTER, answers: 1 },
        {
            key: 'flow-detail', query: 'flowId=' + flowId,
            waitsOn: ROSTER, answers: 1,
        },
        {
            key: 'flow-stats', query: 'flowId=' + flowId,
            waitsOn: ROSTER, answers: 1,
        },
    ];
}

// Resolves once the page is answered `answers` times at
// `read`, its path and query.
function answeredTimesAt(
    page: Page,
    read: string,
    answers: number,
): Promise<void> {
    let off = (): void => {};
    let seen = 0;
    const answered = new Promise<void>((resolve) => {
        off = page.session.client.on(
            'Network.responseReceived',
            (params, sessionId) => {
                if (sessionId !== page.session.sessionId) return;
                const { response } = params as {
                    readonly response: { readonly url: string };
                };
                const url = new URL(response.url);
                if (url.pathname + url.search !== read) return;
                seen += 1;
                if (seen === answers) resolve();
            },
        );
    });
    return withTimeout(
        answered, answers + ' answers at ' + read, 30_000,
    ).finally(() => off());
}

// Each identity PII request sent for someone other than
// the reader, named by the load that sent it.
function othersAsked(
    label: string,
    sent: readonly SentRequest[],
    reader: string,
): string[] {
    return sent.flatMap((request) => {
        const named = IDENTITY_PII.exec(new URL(request.url).pathname);
        return named === null || named[1] === reader
            ? []
            : [label + ' asks for ' + named[1]];
    });
}

function quiet(): Promise<void> {
    return new Promise((done) => setTimeout(done, QUIET_MS));
}

async function openPalette(page: Page): Promise<void> {
    await page.evaluate(
        `document.dispatchEvent(new KeyboardEvent('keydown',`
        + ` { key: 'k', ctrlKey: true, bubbles: true }))`,
    );
    await page.until(
        `document.querySelectorAll(`
        + `'#command-palette-listbox .command-palette-item')`
        + `.length > 0`,
        "the palette's index",
    );
}

// Each load, then the palette opened on the dashboard, as
// the reader signed in on `page` sends them.
async function askedOnEveryPage(
    page: Page,
    baseUrl: string,
    flowId: string,
    reader: string,
): Promise<string[]> {
    const asked: string[] = [];
    for (const load of loads(flowId, reader)) {
        const label = load.query === undefined
            ? load.key
            : load.key + '?' + load.query;
        const requests = recordRequests(page);
        try {
            const read = answeredTimesAt(page, load.waitsOn, load.answers);
            await page.navigate(
                registryUrl(baseUrl, load.key, load.query),
            );
            await page.ready(load.key);
            await read;
            if (load.panel !== undefined) {
                await page.until(
                    `document.querySelector(${
                        JSON.stringify(load.panel.name)
                    })?.textContent.trim() === ${
                        JSON.stringify(load.panel.says)
                    }`,
                    label + ' names her ' + load.panel.says,
                );
            }
            await quiet();
        } finally {
            requests.off();
        }
        asked.push(...othersAsked(label, requests.sent, reader));
    }
    await page.navigate(registryUrl(baseUrl, 'dashboard'));
    await page.ready('dashboard');
    const requests = recordRequests(page);
    try {
        const read = answeredTimesAt(page, ROSTER, 1);
        await openPalette(page);
        await read;
        await quiet();
    } finally {
        requests.off();
    }
    asked.push(...othersAsked('the palette', requests.sent, reader));
    return asked;
}

Deno.test(
    'no page asks for another person\'s identity PII',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            assertEquals(
                await askedOnEveryPage(
                    page, origin.baseUrl,
                    await flowIdNamed(origin, ONBOARDING),
                    TONY_STARK,
                ),
                [],
            );
        });
        await withMemberPage(
            browser.get(), SECOND_EMAIL, async (page, origin) => {
                assertEquals(
                    await askedOnEveryPage(
                        page, origin.baseUrl,
                        await flowIdNamed(origin, ONBOARDING),
                        SARAH_CHEN,
                    ),
                    [],
                );
            },
        );
    },
);
