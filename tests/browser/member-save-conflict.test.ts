import { assert, assertEquals } from '@std/assert';
import {
    adminToken, type Origin, type Page, type PausedRequest,
    useBrowser, withAdminPage, withHeldRequests,
} from './fixtures.ts';
import { registryUrl } from
    '../../web-app/app/browser-drive.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import { getModelsByProvider } from
    '../../api/provider-models.ts';
import { nowUtc } from '../../shared/types.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';
import { GET, POST, PUT } from '../in-page-facade.ts';
import { operationIdHeader } from '../operation-id-header.ts';

// A member detail page saves the draft latched on the read
// the page came from: a save over another organization
// admin's newer write is refused, never lost.
const browser = useBrowser();
// Claude Opus 4.8, seeded at Stark.
const AI_ID = 'wUkEhqRIJPaecPaeCOKZUg';
// The signed-in organization admin.
const PERSON_ID = 'XXZruirZyAOoRpNxaDnpSA';
const REFUSAL = 'If-Match does not match';

type Stored = Readonly<Record<string, unknown>>;

// One member kind as these cases drive it.
type Kind = {
    // Opens the member's detail page; answers the member id.
    readonly open: (page: Page, origin: Origin) => Promise<string>;
    readonly documentPath: (id: string) => string;
    // The document field the cases edit, and its form field.
    readonly field: string;
    readonly input: string;
    // The field's value as read mode shows it.
    readonly shown: string;
    readonly savedToast: string;
    readonly failedToast: string;
};

// The text read mode shows beside the label that reads
// `label`.
function shownBeside(label: string): string {
    return `[...document.querySelectorAll(`
        + `'#member-detail-content p.label')]`
        + `.find(p => p.textContent.trim() === `
        + `${JSON.stringify(label)})`
        + `?.nextElementSibling?.textContent.trim()`;
}

async function openDetail(
    page: Page, origin: Origin, id: string,
): Promise<string> {
    await page.navigate(registryUrl(
        origin.baseUrl, 'member-detail', `memberId=${id}`,
    ));
    await page.ready('member-detail');
    await page.waitFor('#member-edit-btn');
    return id;
}

function organizationPath(rest: string): string {
    return `organizations/${STARK_ORGANIZATION}/${rest}`;
}

function membershipPath(id: string): string {
    return organizationPath(
        `invitations/${STARK_ORGANIZATION}:${id}`,
    );
}

// A service member seated at Stark before the page opens.
async function createService(origin: Origin): Promise<string> {
    const id = generateIdentifier();
    await POST(
        origin.db,
        organizationPath('memberships/'),
        {
            id,
            kind: 'service',
            membership: { type: 'member', at: nowUtc() },
            service: { name: 'CI bot', description: 'Builds' },
        },
        await adminToken(),
        operationIdHeader(),
    );
    return id;
}

const KINDS = {
    ai: {
        open: (page, origin) => openDetail(page, origin, AI_ID),
        documentPath: (id) => organizationPath(`ai-agents/${id}`),
        field: 'description',
        input: '[data-member-field="description"]',
        shown: shownBeside('Description'),
        savedToast: 'AI member saved',
        failedToast: 'Failed to save AI member',
    },
    service: {
        open: async (page, origin) => openDetail(
            page, origin, await createService(origin),
        ),
        documentPath: (id) => organizationPath(`services/${id}`),
        field: 'description',
        input: '[data-member-field="description"]',
        shown: shownBeside('Description'),
        savedToast: 'Service member saved',
        failedToast: 'Failed to save service member',
    },
    person: {
        open: (page, origin) => openDetail(page, origin, PERSON_ID),
        documentPath: (id) => `${membershipPath(id)}/profile`,
        field: 'title',
        input: '#member-title',
        shown: shownBeside('Title'),
        savedToast: 'Member saved',
        failedToast: 'Failed to save member',
    },
} as const satisfies Record<string, Kind>;

async function stored(origin: Origin, path: string): Promise<Stored> {
    return (await GET<Stored>(
        origin.db, path, await adminToken(), operationIdHeader(),
    )).body().toValue();
}

// Another organization admin's save: the document as it is
// read now, with `change`, latched on that read.
async function rewriteBehind(
    origin: Origin, path: string, change: Stored,
): Promise<void> {
    const token = await adminToken();
    const read = await GET<Stored>(
        origin.db, path, token, operationIdHeader(),
    );
    const { id: _id, ...body } = read.body().toValue();
    await PUT(
        origin.db, path, { ...body, ...change }, token,
        operationIdHeader([
            ['If-Match', read.query('header.etag').toText()],
        ]),
    );
}

// Ends the member's seat, latched on its read.
async function removeMembership(
    origin: Origin, id: string,
): Promise<void> {
    const token = await adminToken();
    const read = await GET<Stored>(
        origin.db, membershipPath(id), token, operationIdHeader(),
    );
    await PUT(
        origin.db, membershipPath(id),
        { state: 'removed', at: nowUtc() }, token,
        operationIdHeader([
            ['If-Match', read.query('header.etag').toText()],
        ]),
    );
}

// Each step is one task in the page, so a bell's repaint
// between two of them drops neither the click nor the
// value.
async function beginEdit(page: Page, kind: Kind): Promise<void> {
    await page.evaluate(
        `document.querySelector('#member-edit-btn').click()`,
    );
    await page.waitFor(kind.input);
}

// Each field as [selector, value].
async function fillEach(
    page: Page, fields: readonly (readonly [string, string])[],
): Promise<void> {
    await page.evaluate(`(() => {
        for (const [selector, value] of ${JSON.stringify(fields)}) {
            const field = document.querySelector(selector);
            field.value = value;
            field.dispatchEvent(
                new Event('input', { bubbles: true }));
        }
    })()`);
}

function fill(
    page: Page, selector: string, value: string,
): Promise<void> {
    return fillEach(page, [[selector, value]]);
}

async function clickSave(page: Page): Promise<void> {
    await page.evaluate(
        `document.querySelector('#member-save-btn').click()`,
    );
}

async function clickCancel(page: Page): Promise<void> {
    await page.evaluate(
        `document.querySelector('#member-cancel-btn').click()`,
    );
}

function fieldValue(page: Page, kind: Kind): Promise<string | null> {
    return page.evaluate<string | null>(
        `document.querySelector(${JSON.stringify(kind.input)})`
        + `?.value ?? null`,
    );
}

// Marks every toast shown now, so a later wait finds only
// the toasts that come after.
async function markToastsSeen(page: Page): Promise<void> {
    await page.evaluate(`document.querySelectorAll('.toast')`
        + `.forEach(t => { t.dataset.seen = 'yes'; })`);
}

function unseenToasts(selector: string): string {
    return `[...document.querySelectorAll(`
        + `${JSON.stringify(selector + ':not([data-seen])')})]`
        + `.map(t => t.textContent)`;
}

async function toastAppears(
    page: Page, selector: string, text: string,
): Promise<void> {
    await page.until(
        `${unseenToasts(selector)}.some(t => t.includes(`
        + `${JSON.stringify(text)}))`,
        `a toast saying ${text}`,
    );
}

// The texts of the error toasts not yet seen, once the
// save has toasted its outcome either way.
async function errorsOnceSettled(
    page: Page, kind: Kind,
): Promise<readonly string[]> {
    await page.until(
        `${unseenToasts('.toast')}.some(t => t.includes(`
        + `${JSON.stringify(kind.savedToast)}) || t.includes(`
        + `${JSON.stringify(kind.failedToast)}))`,
        `a ${kind.savedToast} or ${kind.failedToast} toast`,
    );
    return page.evaluate<string[]>(unseenToasts('.toast-error'));
}

async function readModeShows(
    page: Page, kind: Kind, value: string,
): Promise<void> {
    await page.until(
        `document.querySelector(${JSON.stringify(kind.input)})`
        + ` === null && (${kind.shown}) === `
        + JSON.stringify(value),
        `read mode showing ${value}`,
    );
}

// Opens the member, edits it, and saves 'Mine' over
// 'Theirs', which another organization admin wrote behind
// the page with the bell muted: only the save can find the
// page's read superseded. Answers the document's path.
async function saveOverTheirs(
    page: Page, origin: Origin, kind: Kind,
): Promise<string> {
    const path = kind.documentPath(await kind.open(page, origin));
    await beginEdit(page, kind);
    await origin.withBellMuted(() => rewriteBehind(
        origin, path, { [kind.field]: 'Theirs' },
    ));
    await fill(page, kind.input, 'Mine');
    await markToastsSeen(page);
    await clickSave(page);
    return path;
}

async function refusesSupersededSave(kind: Kind): Promise<void> {
    await withAdminPage(browser.get(), async (page, origin) => {
        const path = await saveOverTheirs(page, origin, kind);
        const errors = await errorsOnceSettled(page, kind);
        assert(
            errors.some((text) => text.includes(
                `${kind.failedToast}: ${REFUSAL}`,
            )),
            `no refusal among ${JSON.stringify(errors)}`,
        );
        assertEquals(await fieldValue(page, kind), 'Mine');
        assertEquals(
            (await stored(origin, path))[kind.field], 'Theirs',
        );
    });
}

Deno.test(
    'an AI save from a superseded read is refused and stores'
    + ' nothing',
    () => refusesSupersededSave(KINDS.ai),
);

Deno.test(
    'a service save from a superseded read is refused and'
    + ' stores nothing',
    () => refusesSupersededSave(KINDS.service),
);

const TYPED = 'Typed on this page';

Deno.test(
    'saving an AI removed during the edit says the reload'
    + ' failed',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const kind = KINDS.ai;
            const path = kind.documentPath(
                await kind.open(page, origin),
            );
            await beginEdit(page, kind);
            await origin.withBellMuted(
                () => removeMembership(origin, AI_ID),
            );
            await fill(page, kind.input, TYPED);
            await markToastsSeen(page);
            await clickSave(page);
            await toastAppears(
                page, '.toast-error', 'Failed to reload AI member',
            );
            assertEquals((await stored(origin, path))[kind.field], TYPED);
        });
    },
);

function isAgentPut(request: PausedRequest): boolean {
    return request.method === 'PUT'
        && new URL(request.url).pathname
            .endsWith(`/ai-agents/${AI_ID}`);
}

function isAgentRead(request: PausedRequest): boolean {
    return request.method === 'GET'
        && new URL(request.url).pathname
            .endsWith(`/ai-agents/${AI_ID}`);
}

Deno.test(
    'a second AI save sent before the first answers is refused',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const kind = KINDS.ai;
            const path = kind.documentPath(
                await kind.open(page, origin),
            );
            await beginEdit(page, kind);
            await fill(page, kind.input, TYPED);
            await markToastsSeen(page);
            await withHeldRequests(
                page, '*/ai-agents/*', isAgentPut,
                async (hold) => {
                    await clickSave(page);
                    await clickSave(page);
                    await hold.heldAtLeast(2);
                    await hold.release(await hold.next());
                    await toastAppears(page, '.toast', kind.savedToast);
                    await hold.release(await hold.next());
                    await toastAppears(
                        page, '.toast-error',
                        `${kind.failedToast}: ${REFUSAL}`,
                    );
                },
            );
            await readModeShows(page, kind, TYPED);
            assertEquals((await stored(origin, path))[kind.field], TYPED);
        });
    },
);

// The bell is muted, so no ring starts a refresh while the
// PUT is in flight. The PUT's own local send starts one as
// it answers, but that refresh reads the human seat first
// and the agent only once that read has answered; the
// save's reload reads the agent at once. So the first read
// of the agent after the PUT is the reload's.
Deno.test(
    'a retry after a lost AI reload saves again',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const kind = KINDS.ai;
            const path = kind.documentPath(
                await kind.open(page, origin),
            );
            await beginEdit(page, kind);
            await fill(page, kind.input, TYPED);
            let putSent = false;
            let reloadHeld = false;
            const holdsTheReload = (request: PausedRequest) => {
                if (isAgentPut(request)) putSent = true;
                if (!putSent || reloadHeld || !isAgentRead(request)) {
                    return false;
                }
                reloadHeld = true;
                return true;
            };
            await origin.withBellMuted(() => withHeldRequests(
                page, '*/api/*', holdsTheReload,
                async (hold) => {
                    await markToastsSeen(page);
                    await clickSave(page);
                    await hold.fail(await hold.next());
                    await toastAppears(
                        page, '.toast-error',
                        'Failed to reload AI member',
                    );
                    assertEquals(await fieldValue(page, kind), TYPED);
                    await markToastsSeen(page);
                    await clickSave(page);
                    await toastAppears(page, '.toast', kind.savedToast);
                    await readModeShows(page, kind, TYPED);
                    assertEquals(
                        await page.evaluate<string[]>(
                            unseenToasts('.toast-error'),
                        ),
                        [],
                    );
                },
            ));
            assertEquals((await stored(origin, path))[kind.field], TYPED);
        });
    },
);

Deno.test(
    'an AI save that changes only the model stores it',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const kind = KINDS.ai;
            const path = kind.documentPath(
                await kind.open(page, origin),
            );
            const before = await stored(origin, path);
            const model = [...getModelsByProvider().values()].flat()
                .find((candidate) => candidate.id !== before['model']);
            assert(model !== undefined, 'the catalog has another model');
            await beginEdit(page, kind);
            await fill(page, '[data-member-field="model"]', model.id);
            await markToastsSeen(page);
            await clickSave(page);
            await toastAppears(page, '.toast', kind.savedToast);
            await page.until(
                `document.querySelector(${JSON.stringify(kind.input)})`
                + ' === null',
                'read mode',
            );
            const after = await stored(origin, path);
            assertEquals(after, { ...before, model: model.id });
        });
    },
);

// A refused save, then the form closed by `close`: read
// mode shows what is stored, never the read the refused
// save was latched on. Answers the document's path.
async function closesAfterRefusal(
    page: Page,
    origin: Origin,
    kind: Kind,
    close: (page: Page) => Promise<void>,
): Promise<string> {
    const path = await saveOverTheirs(page, origin, kind);
    await toastAppears(
        page, '.toast-error', `${kind.failedToast}: ${REFUSAL}`,
    );
    await close(page);
    await readModeShows(page, kind, 'Theirs');
    return path;
}

const MINE_AGAIN = 'Mine again';

async function cancelsRefusedSaveThenSaves(kind: Kind): Promise<void> {
    await withAdminPage(browser.get(), async (page, origin) => {
        const path = await closesAfterRefusal(
            page, origin, kind, clickCancel,
        );
        await beginEdit(page, kind);
        await fill(page, kind.input, MINE_AGAIN);
        await markToastsSeen(page);
        await clickSave(page);
        await toastAppears(page, '.toast', kind.savedToast);
        await readModeShows(page, kind, MINE_AGAIN);
        assertEquals(
            (await stored(origin, path))[kind.field], MINE_AGAIN,
        );
    });
}

Deno.test(
    'Cancel after a refused save shows what is stored, and the'
    + ' next save lands, for an AI',
    () => cancelsRefusedSaveThenSaves(KINDS.ai),
);

Deno.test(
    'Cancel after a refused save shows what is stored, and the'
    + ' next save lands, for a service',
    () => cancelsRefusedSaveThenSaves(KINDS.service),
);

Deno.test(
    'Cancel after a refused save shows what is stored, and the'
    + ' next save lands, for a person',
    () => cancelsRefusedSaveThenSaves(KINDS.person),
);

Deno.test(
    'Escape after a refused save shows what is stored',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            await closesAfterRefusal(
                page, origin, KINDS.ai,
                (escaped) => escaped.key('Escape'),
            );
        });
    },
);

// The person's membership read, the first read a refresh
// sends, as a resource timing's decoded path ends.
const PERSON_READ = `/invitations/${STARK_ORGANIZATION}:${PERSON_ID}`;

// The page's requests since the resource timings were last
// cleared: each one's decoded path, when it was sent, and
// when its answer ended.
const REQUESTS = `performance.getEntriesByType('resource')`
    + `.map(e => ({ path: decodeURIComponent(new URL(e.name)`
    + `.pathname), sent: e.startTime, ended: e.responseEnd }))`;

// The person's reads sent after `mark`.
function personReadsAfter(mark: number): string {
    return `${REQUESTS}.filter(r => r.path.endsWith(`
        + `${JSON.stringify(PERSON_READ)}) && r.sent > ${mark})`;
}

// A refresh's last request is its seats read, sent once its
// person read has answered: true once a refresh sent after
// `mark` has had that answered.
function refreshAnsweredAfter(mark: number): string {
    return `(() => {
        const read = ${personReadsAfter(mark)}[0];
        return read !== undefined && ${REQUESTS}.some(r =>
            r.path.endsWith('/memberships/')
            && r.sent > read.ended && r.ended > 0);
    })()`;
}

Deno.test(
    'Cancel shows what another person saved meanwhile',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const kind = KINDS.person;
            const path = kind.documentPath(
                await kind.open(page, origin),
            );
            await page.evaluate(`(() => {
                performance.clearResourceTimings();
                document.querySelector('#member-edit-btn').click();
            })()`);
            await page.waitFor(kind.input);
            const mark = await page.evaluate<number>(
                'performance.now()',
            );
            await rewriteBehind(origin, path, { [kind.field]: 'Theirs' });
            await page.until(
                refreshAnsweredAfter(mark),
                'the bell\'s refresh answered',
            );
            // A second would be a refresh no write here began,
            // which could read the title before theirs.
            assertEquals(
                await page.evaluate<number>(
                    `${personReadsAfter(mark)}.length`,
                ),
                1,
            );
            await clickCancel(page);
            await readModeShows(page, kind, 'Theirs');
        });
    },
);

function isProfilePut(request: PausedRequest): boolean {
    return request.method === 'PUT'
        && new URL(request.url).pathname.endsWith('/profile');
}

Deno.test(
    'a refusal after Cancel reads the member again',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const kind = KINDS.person;
            const path = kind.documentPath(
                await kind.open(page, origin),
            );
            await beginEdit(page, kind);
            await fill(page, kind.input, 'Mine');
            await origin.withBellMuted(() => rewriteBehind(
                origin, path, { [kind.field]: 'Theirs' },
            ));
            await markToastsSeen(page);
            await withHeldRequests(
                page, '*/api/*', isProfilePut,
                async (hold) => {
                    await clickSave(page);
                    const put = await hold.next();
                    await clickCancel(page);
                    await hold.release(put);
                },
            );
            await toastAppears(
                page, '.toast-error',
                `${kind.failedToast}: ${REFUSAL}`,
            );
            await readModeShows(page, kind, 'Theirs');
        });
    },
);

const PHONE_INPUT = '#member-phone';
const TITLE_SAVED = 'Chief Operating Officer';
const PHONE_THEIRS = '+1 (555) 000-1111';
const PHONE_MINE = '+1 (555) 987-6543';

// The profile PUT's own notify also starts a refresh that
// supersedes the read, so this case pins the behavior but
// does not isolate the PII-hop failure path.
Deno.test(
    'Cancel after a refused contact hop shows the stored phone,'
    + ' and the next save lands',
    async () => {
        await withAdminPage(browser.get(), async (page, origin) => {
            const kind = KINDS.person;
            const path = kind.documentPath(
                await kind.open(page, origin),
            );
            const piiPath = `identities/${PERSON_ID}/pii`;
            await beginEdit(page, kind);
            await fillEach(page, [
                [kind.input, TITLE_SAVED],
                [PHONE_INPUT, PHONE_MINE],
            ]);
            await origin.withBellMuted(() => rewriteBehind(
                origin, piiPath, { phone: PHONE_THEIRS },
            ));
            await markToastsSeen(page);
            await clickSave(page);
            await toastAppears(
                page, '.toast-error',
                `${kind.failedToast}: ${REFUSAL}`,
            );
            await clickCancel(page);
            await readModeShows(page, kind, TITLE_SAVED);
            await page.until(
                `(${shownBeside('Phone')}) === `
                + JSON.stringify(PHONE_THEIRS),
                `read mode showing ${PHONE_THEIRS}`,
            );
            await beginEdit(page, kind);
            await fill(page, PHONE_INPUT, PHONE_MINE);
            await markToastsSeen(page);
            await clickSave(page);
            await toastAppears(page, '.toast', kind.savedToast);
            await readModeShows(page, kind, TITLE_SAVED);
            assertEquals((await stored(origin, path))['title'], TITLE_SAVED);
            assertEquals(
                (await stored(origin, piiPath))['phone'], PHONE_MINE,
            );
        });
    },
);
