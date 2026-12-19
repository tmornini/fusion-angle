// Tier 2 fixtures: an in-process origin on the memory
// backend, one mock seed per run, one Chrome per file,
// one browser context per test, compositor input,
// condition waits. Runs only under ./test-browser
// (FA_STATIC_ROOT).

import { assert } from '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { seedAddress } from
    '../../api/mock-data/seed-address.ts';
import { MemoryStorageBackend } from
    '../../api/backend-memory.ts';
import {
    type ServedDbAdapter,
    servedDbAdapter,
} from '../../api/db-backed.ts';
import { memoryDbAdapterOver } from '../../api/db-memory.ts';
import {
    mailOf,
    type Mail,
    type MailMessage,
    type MailOutcome,
} from '../../api/mail.ts';
import {
    alwaysSent,
    MemoryMailSender,
} from '../../api/mail-memory.ts';
import {
    postMockDataLoad,
    type SeededCredentials,
} from '../../api/mock-data.ts';
import { buildMembers } from
    '../../api/mock-data/members.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import type { NotificationLimits } from
    '../../api/notification-hub.ts';
import {
    type HttpListenOptions,
    listenHttp,
} from '../../server/http-server.ts';
import {
    type Bell,
    type BellHearer,
    lostEach,
    type StorageBackend,
} from '../../api/db.ts';
import type { MessagePairEntity } from
    '../../shared/types.ts';
import { HTTP_CREATED } from '../../shared/http-errors.ts';
import { generateIdentifier } from
    '../../shared/identifier.ts';
import { apiRequest } from '../http-fixtures.ts';
import { GET, PUT } from '../in-page-facade.ts';
import { testHashPassword } from '../mock-seed.ts';
import { operationIdHeader } from '../operation-id-header.ts';
import { MAIL_TEST_ORIGIN } from '../fixtures/mail-handler.ts';
import { TEST_COMMIT } from '../fixtures/running-commit.ts';
import { organizationToken } from
    '../token-fixtures.ts';
import {
    CHROME_READY_MS,
    CdpClient,
    CdpSession,
    browserWsUrl,
    killProcessTree,
    launchChrome,
    pollUntil,
    sleep,
    waitDevtoolsPort,
} from '../../web-app/app/cdp-client.ts';
import {
    ELEMENT_TIMEOUT_MS,
    LOGIN_TIMEOUT_MS,
    login,
    waitPageReady,
} from '../../web-app/app/browser-drive.ts';

export const ADMIN_EMAIL = seedAddress('tony.stark');
export const SECOND_EMAIL = seedAddress('sarah.chen');
export const VIEWPORT = { width: 1280, height: 800 };
const CONDITION_TIMEOUT_MS = 10_000;
const DRAG_STEPS = 8;
const STAY_SAMPLE_MS = 50;
const HELD_TIMEOUT_MS = 5_000;
// A killed Chrome exits in milliseconds. Past this bound
// the wait fails by name; its profile is removed anyway.
const CHROME_EXIT_TIMEOUT_MS = 10_000;
const PROFILE_REMOVAL_ATTEMPTS = 3;
const PROFILE_REMOVAL_BACKOFF_MS = 100;
const DIRECTORY_NOT_EMPTY = 'ENOTEMPTY';

// Caps no browser test reaches.
const ORIGIN_NOTIFICATION_LIMITS: NotificationLimits = {
    streamsPerIdentity: 16,
    streamsPerProcess: 1024,
    heartbeatSeconds: 20,
};

// `sender` records every message the origin's doors send.
// Await mail.supervisor.settled() before reading it: a
// door may send after its response. A recorded link names
// MAIL_TEST_ORIGIN, so a test follows it on the origin's
// own baseUrl, by the link's path and fragment.
export type Origin = {
    readonly baseUrl: string;
    readonly db: ServedDbAdapter;
    readonly credentials: SeededCredentials;
    // Runs body with the bell muted: no commit on this
    // origin rings a page while it runs. It refuses a body
    // inside another.
    withBellMuted<T>(body: () => Promise<T>): Promise<T>;
    // Loses the bell, as a LISTEN connection that drops
    // loses it: every stream the origin serves ends, and
    // the next open subscribes anew.
    loseBell(): void;
    readonly sender: MemoryMailSender;
    readonly mail: Mail;
    close(): Promise<void>;
};

type FileSeed = {
    readonly backend: MemoryStorageBackend;
    readonly credentials: SeededCredentials;
};

// ./test-browser lands one mock seed for the run before
// any file starts and names its file here. A file run
// alone with deno test has none named and seeds its own.
export const RUN_SEED_ENV = 'FA_BROWSER_SEED';
// Read-only for everyone: written once, then only read.
const RUN_SEED_MODE = 0o444;

type RunSeed = {
    readonly rows: readonly MessagePairEntity[];
    readonly credentials: SeededCredentials;
};

// A stored row's columns. The compiler holds the list to
// the row's type, so a column added there is added here.
const PAIR_COLUMNS = Object.keys({
    id: true, operation_id: true, path: true, name: true,
    supersedes: true, requester_identity_id: true,
    method: true, response_at: true, request: true,
    request_salt: true, request_hash: true,
    request_secrets: true, request_secrets_hash: true,
    response: true, response_salt: true, response_hash: true,
    response_secrets: true, response_secrets_hash: true,
    pair_hash: true,
} satisfies Record<keyof MessagePairEntity, true>);

// Every stored row of a memory ledger, whole and in the
// order it landed: the owner's view. A read through the
// fence answers the visible columns of the visible rows,
// and a backend rebuilt from those would be another ledger.
export function storedRowsOf(
    backend: StorageBackend,
): Promise<readonly MessagePairEntity[]> {
    return backend.read((tx) => Promise.resolve(
        tx.ledgerBuffer!() as MessagePairEntity[],
    ));
}

async function seedMockData(): Promise<FileSeed> {
    const backend = new MemoryStorageBackend();
    const credentials = await postMockDataLoad(
        memoryDbAdapterOver(backend),
        { hashPassword: testHashPassword },
    );
    return { backend, credentials };
}

// Writes a seed's rows and sign-ins to a file that must not
// exist yet, read-only once written.
export async function writeRunSeed(
    path: string,
    seed: FileSeed,
): Promise<void> {
    const runSeed: RunSeed = {
        rows: await storedRowsOf(seed.backend),
        credentials: seed.credentials,
    };
    await Deno.writeTextFile(path, JSON.stringify(runSeed), {
        createNew: true, mode: RUN_SEED_MODE,
    });
}

// Seeds once and writes what landed.
export async function landRunSeed(
    path: string,
): Promise<FileSeed> {
    const seed = await seedMockData();
    await writeRunSeed(path, seed);
    return seed;
}

function isStringRecord(
    value: unknown,
): value is Readonly<Record<string, string>> {
    return typeof value === 'object' && value !== null
        && !Array.isArray(value)
        && Object.values(value).every(
            (field) => typeof field === 'string',
        );
}

// A whole row: every column, each a string.
function isSeedRow(
    value: unknown,
): value is MessagePairEntity {
    return isStringRecord(value)
        && PAIR_COLUMNS.every((column) => column in value);
}

function isCredential(value: unknown): boolean {
    return isStringRecord(value)
        && typeof value['identityId'] === 'string'
        && typeof value['username'] === 'string'
        && typeof value['password'] === 'string';
}

// The file was written by this run, but it crosses a
// process boundary, so it is read at the gate.
function runSeedOf(path: string, text: string): RunSeed {
    const refused = new Error(`${path} is not a run seed`);
    // The parser's message quotes the text around a bad
    // token, and the file holds sign-ins: none of it goes
    // into the refusal.
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        throw refused;
    }
    if (typeof parsed !== 'object' || parsed === null) {
        throw refused;
    }
    const { rows, credentials } =
        parsed as Record<string, unknown>;
    if (
        !Array.isArray(rows) || !rows.every(isSeedRow)
        || typeof credentials !== 'object'
        || credentials === null
    ) {
        throw refused;
    }
    const { identities } =
        credentials as Record<string, unknown>;
    if (
        !Array.isArray(identities)
        || !identities.every(isCredential)
    ) {
        throw refused;
    }
    return {
        rows,
        credentials: credentials as SeededCredentials,
    };
}

// The landed rows, appended in the order they landed to a
// backend that has no table yet: the rows the seed left,
// in a backend of this file's own.
async function rebuiltFrom(
    path: string,
    rows: RunSeed['rows'],
): Promise<MemoryStorageBackend> {
    const backend = new MemoryStorageBackend();
    await backend.seedTransaction(async (tx) => {
        for (const row of rows) {
            if (!await tx.append(row)) {
                throw new Error(
                    `${path} repeats row ${row.id}`,
                );
            }
        }
    });
    return backend;
}

// No path named: seed. A path named: rebuild from it, and
// a file that cannot be read fails rather than seeds.
export async function fileSeedFrom(
    path: string | undefined,
): Promise<FileSeed> {
    if (path === undefined) {
        return seedMockData();
    }
    if (path === '') {
        throw new Error(`${RUN_SEED_ENV} names no file`);
    }
    const runSeed = runSeedOf(
        path, await Deno.readTextFile(path),
    );
    return {
        backend: await rebuiltFrom(path, runSeed.rows),
        credentials: runSeed.credentials,
    };
}

// A file takes its seed once and never serves or writes
// it again. Rows are appended and never changed in place,
// so each origin takes them under a backend of its own.
let fileSeed: Promise<FileSeed> | undefined;

function seededOnce(): Promise<FileSeed> {
    fileSeed ??= fileSeedFrom(Deno.env.get(RUN_SEED_ENV));
    return fileSeed;
}

type MutedBell = {
    readonly bell: Bell;
    withBellMuted<T>(body: () => Promise<T>): Promise<T>;
};

type LosableBell = {
    readonly bell: Bell;
    loseBell(): void;
};

// The memory backend's bell, which a test can lose. Memory
// has no connection to lose, so the loss is the one
// PostgresBell makes when its LISTEN connection closes:
// every hearer is released, then told, and a later
// subscribe hears the backend again.
function bellToLose(bell: Bell): LosableBell {
    const held = new Map<BellHearer, () => void>();
    return {
        bell: {
            subscribeBell: async (hearer) => {
                const release = await bell.subscribeBell(hearer);
                held.set(hearer, release);
                return () => {
                    held.delete(hearer);
                    release();
                };
            },
        },
        loseBell: () => {
            const lost = [...held];
            held.clear();
            for (const [, release] of lost) {
                release();
            }
            lostEach(lost.map(([hearer]) => hearer));
        },
    };
}

// The bell an origin's hub hears: the backend's, through a
// mute. A test that stales a page on purpose writes behind
// it inside withBellMuted. While the body runs, every
// commit on the origin lands and its ring is dropped,
// never owed: the body's writes, a page's, and a write
// begun before the body that commits inside it. The
// keeper's own ring, as a stream reopens or a tab is
// shown, is no commit: a mute leaves it ringing.
function bellWithMute(bell: Bell): MutedBell {
    let muted = false;
    return {
        bell: {
            subscribeBell: (hearer) => bell.subscribeBell({
                ring: (payload) => {
                    if (!muted) {
                        hearer.ring(payload);
                    }
                },
                lost: () => {
                    hearer.lost();
                },
            }),
        },
        // A nested body would unmute as it ended, inside
        // the outer one: refused instead.
        withBellMuted: async (body) => {
            if (muted) {
                throw new Error('the bell is already muted');
            }
            muted = true;
            try {
                return await body();
            } finally {
                muted = false;
            }
        },
    };
}

// What an origin's sender answers each message: every one
// sent, unless a test names another answer.
export type MailAnswer = (message: MailMessage) => MailOutcome;

// Every origin names its build, and holds a mail of its
// own over a recording sender, which answers `answer`. A
// status test also widens the API's wait past a loaded
// machine's, and a test that reads the request log takes
// its records.
export async function startOrigin(
    listen: Pick<
        HttpListenOptions, 'commit' | 'apiStatusWaitMs' | 'log'
    > & {
        // A test that waits on a heartbeat beats faster
        // than ORIGIN_NOTIFICATION_LIMITS do.
        readonly heartbeatSeconds?: number;
    },
    answer: MailAnswer = alwaysSent,
): Promise<Origin> {
    const { heartbeatSeconds, ...http } = listen;
    const staticRoot =
        Deno.env.get('FA_STATIC_ROOT');
    if (staticRoot === undefined || staticRoot === '') {
        throw new Error(
            'FA_STATIC_ROOT is required'
            + ' (run ./test-browser)',
        );
    }
    const seed = await seededOnce();
    const backend = seed.backend.copy();
    const losing = bellToLose(backend);
    const muting = bellWithMute(losing.bell);
    const db = servedDbAdapter(
        backend,
        () => Promise.resolve(),
        heartbeatSeconds === undefined
            ? ORIGIN_NOTIFICATION_LIMITS
            : { ...ORIGIN_NOTIFICATION_LIMITS, heartbeatSeconds },
        muting.bell,
    );
    const sender = new MemoryMailSender(answer);
    const mail = mailOf(sender, MAIL_TEST_ORIGIN, Date.now);
    const listener = await listenHttp({
        adapter: db,
        staticRoot,
        port: 0,
        host: '127.0.0.1',
        clientAddress: 'socket',
        mail,
        ...http,
    });
    return {
        baseUrl: `http://127.0.0.1:${listener.port}`,
        db,
        credentials: seed.credentials,
        withBellMuted: muting.withBellMuted,
        loseBell: losing.loseBell,
        sender,
        mail,
        // Streams end first, so the listener's close waits
        // on none of them; the listener closes even if the
        // hub's release throws.
        close: async () => {
            try {
                db.notifications.release();
            } finally {
                await listener.close();
            }
        },
    };
}

export function passwordOf(
    credentials: SeededCredentials,
    email: string,
): string {
    const row = credentials.identities.find(
        (i) => i.username === email,
    );
    if (row === undefined) {
        throw new Error(
            `no seeded credential for ${email}`,
        );
    }
    return row.password;
}

export async function adminToken(): Promise<string> {
    const admin = buildMembers().find(
        (m) => m.email === ADMIN_EMAIL,
    );
    if (admin === undefined) {
        throw new Error('mock seed has no demo admin');
    }
    return organizationToken(
        admin.id, STARK_ORGANIZATION,
    );
}

// Another tab's write: an idea the demo admin puts through
// the origin's API. No page makes it, so the stream's ring
// is all a page hears of it.
export async function writeBehindPages(
    origin: Origin,
): Promise<void> {
    const response = await handleRequest(origin.db, apiRequest({
        method: 'PUT',
        path: `/organizations/${STARK_ORGANIZATION}`
            + `/ideas/${generateIdentifier()}`,
        token: await adminToken(),
        body: {
            title: 'Written behind the page',
            position: 1,
            problem_statement: 'p',
            target_users: 't',
            proposed_solution: 's',
            expected_outcome: 'o',
            success_metrics: 'm',
            state: 'active',
        },
    }));
    if (response.status !== HTTP_CREATED) {
        throw new Error(
            'the write behind the pages answered '
                + response.status,
        );
    }
}

type Stored = Readonly<Record<string, unknown>>;

// What a document holds now, as the demo admin reads it.
export async function stored(
    origin: Origin, path: string,
): Promise<Stored> {
    return (await GET<Stored>(
        origin.db, path, await adminToken(), operationIdHeader(),
    )).body().toValue();
}

// Another person's save: the document as it is read now,
// with `change`, latched on that read.
export async function rewriteBehind(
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

export type Point = { readonly x: number; readonly y: number };
export type Rect = Point & {
    readonly width: number;
    readonly height: number;
};

const KEY_CODES: Record<string, [string, number]> = {
    Tab: ['Tab', 9],
    Enter: ['Enter', 13],
    Escape: ['Escape', 27],
    Backspace: ['Backspace', 8],
    Delete: ['Delete', 46],
    ArrowUp: ['ArrowUp', 38],
    ArrowDown: ['ArrowDown', 40],
    ArrowLeft: ['ArrowLeft', 37],
    ArrowRight: ['ArrowRight', 39],
    '+': ['Equal', 187],
    '=': ['Equal', 187],
    '-': ['Minus', 189],
    Shift: ['ShiftLeft', 16],
    ' ': ['Space', 32],
    '/': ['Slash', 191],
};

// Input.dispatch*Event's modifier bits.
export const ALT = 1;
export const CTRL = 2;
export const META = 4;
export const SHIFT = 8;

export class Page {
    private readonly client: CdpClient;
    readonly session: CdpSession;
    readonly targetId: string;
    readonly contextId: string;

    constructor(
        client: CdpClient,
        session: CdpSession,
        targetId: string,
        contextId: string,
    ) {
        this.client = client;
        this.session = session;
        this.targetId = targetId;
        this.contextId = contextId;
    }

    evaluate<T>(expression: string): Promise<T> {
        return this.session.evaluate<T>(expression);
    }

    async navigate(url: string): Promise<void> {
        await this.session.send('Page.navigate', { url });
    }

    ready(label: string): Promise<unknown> {
        return waitPageReady(
            this.client, label, LOGIN_TIMEOUT_MS,
            this.session.sessionId,
        );
    }

    waitFor(
        selector: string,
        timeoutMs = ELEMENT_TIMEOUT_MS,
    ): Promise<boolean> {
        return this.until(
            `!!document.querySelector(${
                JSON.stringify(selector)})`,
            `selector ${selector}`, timeoutMs,
        );
    }

    until<T>(
        expression: string,
        label: string,
        timeoutMs = CONDITION_TIMEOUT_MS,
    ): Promise<T> {
        return pollUntil<T>(
            label, timeoutMs,
            () => this.evaluate<T | false | null>(
                expression,
            ),
        );
    }

    async rect(selector: string, index = 0): Promise<Rect> {
        const r = await this.evaluate<Rect | null>(
            `(() => {
                const el = [...document.querySelectorAll(${
                    JSON.stringify(selector)})][${index}];
                if (!el) return null;
                const b = el.getBoundingClientRect();
                return { x: b.x, y: b.y,
                    width: b.width, height: b.height };
            })()`,
        );
        if (r === null) {
            throw new Error(
                `no element ${selector}[${index}]`,
            );
        }
        return r;
    }

    async center(
        selector: string, index = 0,
    ): Promise<Point> {
        const r = await this.rect(selector, index);
        return {
            x: r.x + r.width / 2,
            y: r.y + r.height / 2,
        };
    }

    // The press lands on the middle of the element's first
    // box, as a person's would: a link that wraps onto two
    // lines has a whole box whose middle may be no part of it.
    // An element on one line has one box, its whole; one that
    // draws none is aimed at as its whole box.
    async click(selector: string): Promise<void> {
        const first = await this.evaluate<Rect | null>(
            `(() => {
                const el = document.querySelector(${
                    JSON.stringify(selector)});
                if (!el) return null;
                const b = el.getClientRects()[0]
                    ?? el.getBoundingClientRect();
                return { x: b.x, y: b.y,
                    width: b.width, height: b.height };
            })()`,
        );
        if (first === null) {
            throw new Error(`no element ${selector}[0]`);
        }
        const p = {
            x: first.x + first.width / 2,
            y: first.y + first.height / 2,
        };
        await this.press(p);
        await this.release(p);
    }

    // A same-origin navigation the page starts itself (the
    // login's location.assign) opens with a cross-document
    // view transition (base.css @view-transition), and
    // page:ready does not wait for it. Until it ends,
    // Chrome hit-tests every pointer event to <html>, so a
    // press, hover, or wheel sent then misses its target.
    // Those three wait for it here. `finished` rejects only
    // when the transition's DOM update failed, which ends
    // the transition too, so either outcome lets the input
    // go. Keys and inserted text go to the focused element
    // and are never hit-tested; move and release follow a
    // press that has already waited.
    private async viewTransitionSettled(): Promise<void> {
        await this.evaluate<true>(
            'document.activeViewTransition?.finished'
            + '.then(() => true, () => true) ?? true',
        );
    }

    async press(pt: Point, modifiers = 0): Promise<unknown> {
        await this.viewTransitionSettled();
        return this.session.send(
            'Input.dispatchMouseEvent', {
                type: 'mousePressed', x: pt.x, y: pt.y,
                button: 'left', clickCount: 1,
                modifiers,
            },
        );
    }

    move(pt: Point, modifiers = 0): Promise<unknown> {
        return this.session.send(
            'Input.dispatchMouseEvent', {
                type: 'mouseMoved', x: pt.x, y: pt.y,
                button: 'left', buttons: 1, modifiers,
            },
        );
    }

    async hover(pt: Point): Promise<unknown> {
        await this.viewTransitionSettled();
        return this.session.send(
            'Input.dispatchMouseEvent', {
                type: 'mouseMoved', x: pt.x, y: pt.y,
                button: 'none', buttons: 0, modifiers: 0,
            },
        );
    }

    release(pt: Point, modifiers = 0): Promise<unknown> {
        return this.session.send(
            'Input.dispatchMouseEvent', {
                type: 'mouseReleased', x: pt.x, y: pt.y,
                button: 'left', clickCount: 1,
                modifiers,
            },
        );
    }

    async wheel(pt: Point, deltaY: number): Promise<unknown> {
        await this.viewTransitionSettled();
        return this.session.send(
            'Input.dispatchMouseEvent', {
                type: 'mouseWheel', x: pt.x, y: pt.y,
                deltaX: 0, deltaY,
            },
        );
    }

    async drag(
        from: Point,
        to: Point,
        options: { steps?: number; modifiers?: number }
            = {},
    ): Promise<void> {
        const steps = options.steps ?? DRAG_STEPS;
        const modifiers = options.modifiers ?? 0;
        await this.press(from, modifiers);
        for (let i = 1; i <= steps; i += 1) {
            await this.move({
                x: from.x + (to.x - from.x) * i / steps,
                y: from.y + (to.y - from.y) * i / steps,
            }, modifiers);
        }
        await this.release(to, modifiers);
    }

    async keyDown(name: string, modifiers = 0):
    Promise<void> {
        const [code, vk] = keyCodeOf(name);
        const printable = name.length === 1;
        await this.session.send(
            'Input.dispatchKeyEvent', {
                type: printable ? 'keyDown' : 'rawKeyDown',
                key: name, code,
                windowsVirtualKeyCode: vk, modifiers,
                ...(printable ? { text: name } : {}),
            },
        );
    }

    async keyUp(name: string, modifiers = 0):
    Promise<void> {
        const [code, vk] = keyCodeOf(name);
        await this.session.send(
            'Input.dispatchKeyEvent', {
                type: 'keyUp', key: name, code,
                windowsVirtualKeyCode: vk, modifiers,
            },
        );
    }

    async key(name: string, modifiers = 0):
    Promise<void> {
        await this.keyDown(name, modifiers);
        await this.keyUp(name, modifiers);
    }

    // Text into the focused field, at its caret, as an
    // input method commits it: `input` fires, no key
    // event does.
    type(text: string): Promise<unknown> {
        return this.session.send(
            'Input.insertText', { text },
        );
    }

    setViewport(
        width: number, height: number, mobile: boolean,
    ): Promise<unknown> {
        return this.session.send(
            'Emulation.setDeviceMetricsOverride', {
                width, height, deviceScaleFactor: 1,
                mobile,
            },
        );
    }

    emulateMedia(
        features: ReadonlyArray<{
            name: string; value: string;
        }>,
    ): Promise<unknown> {
        return this.session.send(
            'Emulation.setEmulatedMedia', { features },
        );
    }

    async close(): Promise<void> {
        await this.client.send(
            'Target.closeTarget', { targetId: this.targetId },
        );
    }
}

function keyCodeOf(name: string): [string, number] {
    const entry = KEY_CODES[name];
    if (entry === undefined) {
        throw new Error(`no key code for ${name}`);
    }
    return entry;
}

// A helper Chrome started after the kill's ps snapshot can
// still write into the profile while it is removed, and
// the removal then answers not empty. That is transient:
// try again, backing off, a bounded number of times.
async function removeProfile(userDataDir: string):
Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
        try {
            Deno.removeSync(userDataDir, { recursive: true });
            return;
        } catch (error) {
            const code = (error as { code?: unknown }).code;
            if (
                attempt === PROFILE_REMOVAL_ATTEMPTS
                || code !== DIRECTORY_NOT_EMPTY
            ) {
                throw error;
            }
        }
        await sleep(
            PROFILE_REMOVAL_BACKOFF_MS * 2 ** (attempt - 1)
                * (1 + Math.random()),
        );
    }
}

// Kills Chrome, waits for it to exit, then removes its
// profile. A Chrome still exiting writes into its
// profile: removed first, the directory either answers
// not empty or keeps what the late write puts back.
// killProcessTree walks a ps snapshot and can throw, and
// the wait can time out, so the removal is their finally.
export async function releaseChrome(
    chrome: Deno.ChildProcess | null,
    userDataDir: string,
): Promise<void> {
    try {
        killProcessTree(chrome);
        if (chrome !== null) {
            await withTimeout(
                chrome.status, 'Chrome exit',
                CHROME_EXIT_TIMEOUT_MS,
            );
        }
    } finally {
        await removeProfile(userDataDir);
    }
}

export class Browser {
    readonly client: CdpClient;
    private readonly chrome: Deno.ChildProcess | null;
    private readonly userDataDir: string | null;

    private constructor(
        client: CdpClient,
        chrome: Deno.ChildProcess | null,
        userDataDir: string | null,
    ) {
        this.client = client;
        this.chrome = chrome;
        this.userDataDir = userDataDir;
    }

    static async launch(): Promise<Browser> {
        const attach = Deno.env.get('FA_CHROME_DEBUG_URL');
        if (attach !== undefined && attach !== '') {
            return new Browser(
                await CdpClient.connect(attach), null, null,
            );
        }
        // makeTempDirSync honours TMPDIR itself.
        const userDataDir = Deno.makeTempDirSync({
            prefix: 'fusion-browser-',
        });
        // launchChrome spawns detached and unrefs, so an
        // orphan outlives this process and holds its
        // profile. Release both on every failure path,
        // then rethrow — the caller must still see why.
        let chrome: Deno.ChildProcess | null = null;
        try {
            chrome = launchChrome({
                userDataDir,
                windowSize:
                    `${VIEWPORT.width},${VIEWPORT.height}`,
            });
            const port = await waitDevtoolsPort(
                userDataDir, CHROME_READY_MS,
            );
            const client = await CdpClient.connect(
                await browserWsUrl(port),
            );
            return new Browser(
                client, chrome, userDataDir,
            );
        } catch (error) {
            await releaseChrome(chrome, userDataDir);
            throw error;
        }
    }

    async newPage(): Promise<Page> {
        const created = await this.client.send(
            'Target.createBrowserContext',
        ) as { browserContextId: string };
        // The caller disposes the context through the id
        // the Page carries, so a newPageIn reject would
        // strand a Chrome-side context nobody can name.
        // Dispose it here, then rethrow the real failure.
        try {
            return await this.newPageIn(
                created.browserContextId,
            );
        } catch (error) {
            // disposeContext can reject too, and a failed
            // cleanup must not replace the failure that
            // caused it: report it, then throw the real one.
            try {
                await this.disposeContext(
                    created.browserContextId,
                );
            } catch (disposeError) {
                console.error(
                    'disposeContext failed after'
                    + ' newPageIn rejected',
                    disposeError,
                );
            }
            throw error;
        }
    }

    async newPageIn(contextId: string): Promise<Page> {
        const target = await this.client.send(
            'Target.createTarget', {
                url: 'about:blank',
                browserContextId: contextId,
            },
        ) as { targetId: string };
        const attached = await this.client.send(
            'Target.attachToTarget', {
                targetId: target.targetId, flatten: true,
            },
        ) as { sessionId: string };
        const session = new CdpSession(
            this.client, attached.sessionId,
        );
        await session.send('Page.enable');
        await session.send('Runtime.enable');
        await session.send('Network.enable');
        await session.send(
            'Emulation.setDeviceMetricsOverride', {
                width: VIEWPORT.width,
                height: VIEWPORT.height,
                deviceScaleFactor: 1, mobile: false,
            },
        );
        await session.send(
            'Emulation.setFocusEmulationEnabled',
            { enabled: true },
        );
        await session.send('Page.bringToFront');
        return new Page(
            this.client, session, target.targetId,
            contextId,
        );
    }

    async disposeContext(contextId: string):
    Promise<void> {
        await this.client.send(
            'Target.disposeBrowserContext',
            { browserContextId: contextId },
        );
    }

    // The Chrome is released even if closing the socket
    // throws: a throw between the socket and the profile
    // would leave a detached Chrome holding a directory
    // nothing later removes. An attached Chrome is not
    // this fixture's to release.
    async close(): Promise<void> {
        try {
            this.client.close();
        } finally {
            if (this.userDataDir !== null) {
                await releaseChrome(
                    this.chrome, this.userDataDir,
                );
            }
        }
    }
}

export function useBrowser(): { get(): Browser } {
    let browser: Browser | null = null;
    Deno.test.beforeAll(async () => {
        browser = await Browser.launch();
    });
    Deno.test.afterAll(async () => {
        await browser?.close();
    });
    return {
        get: () => {
            if (browser === null) {
                throw new Error('browser not launched');
            }
            return browser;
        },
    };
}

export async function signIn(
    page: Page, origin: Origin, email: string,
): Promise<void> {
    await login(
        page.session.client, origin.baseUrl, email,
        passwordOf(origin.credentials, email),
        page.session.sessionId,
    );
}

// A CDP send has no deadline of its own: a socket that
// closes rejects it, but a live one that never replies
// strands it.
// ./test-browser gates ./crank, where a hang is
// strictly worse than a failure: a failure names the
// test, a hang names nothing and takes the whole
// checkpoint with it. 120s clears the largest single
// legitimate wait (the 60s page:ready) twice over, so
// an internal timeout fires first and reports itself
// by name. deno test has no per-test timeout flag.
// The race wraps startOrigin, newPage, signIn, the
// body, and cleanup: dispose on a dead socket must
// not pin withAdminPage's await.
const TEST_BODY_TIMEOUT_MS = 120_000;

export async function withTimeout<T>(
    work: Promise<T>,
    name: string,
    timeoutMs = TEST_BODY_TIMEOUT_MS,
): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            reject(new Error(
                `${name} timed out after ${timeoutMs}ms`,
            ));
        }, timeoutMs);
    });
    try {
        return await Promise.race([work, bound]);
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}

export async function withAdminPage(
    browser: Browser,
    fn: (page: Page, origin: Origin) => Promise<void>,
    answer: MailAnswer = alwaysSent,
): Promise<void> {
    await withTimeout((async () => {
        // One try per acquisition, so a later failure
        // still releases the earlier resource. Disposing
        // the context closes its targets, so page.close()
        // is redundant — and a redundant reject would
        // strand the listener.
        const origin = await startOrigin(
            { commit: TEST_COMMIT }, answer,
        );
        try {
            const page = await browser.newPage();
            try {
                await signIn(page, origin, ADMIN_EMAIL);
                await fn(page, origin);
            } finally {
                await browser.disposeContext(
                    page.contextId,
                );
            }
        } finally {
            await origin.close();
        }
    })(), 'withAdminPage');
}

// A plain member's page: one origin, one page signed in
// as email, each released as withAdminPage releases it.
export async function withMemberPage(
    browser: Browser,
    email: string,
    fn: (page: Page, origin: Origin) => Promise<void>,
): Promise<void> {
    await withTimeout((async () => {
        const origin = await startOrigin({ commit: TEST_COMMIT });
        try {
            const page = await browser.newPage();
            try {
                await signIn(page, origin, email);
                await fn(page, origin);
            } finally {
                await browser.disposeContext(
                    page.contextId,
                );
            }
        } finally {
            await origin.close();
        }
    })(), 'withMemberPage');
}

// A bounded negative assertion: the expression keeps
// its first value for windowMs (a navigation would
// change it or kill the context).
export async function stays(
    page: Page, expression: string, windowMs: number,
): Promise<void> {
    const first = await page.evaluate<unknown>(expression);
    const deadline = Date.now() + windowMs;
    while (Date.now() < deadline) {
        await sleep(STAY_SAMPLE_MS);
        const now = await page.evaluate<unknown>(expression);
        if (now !== first) {
            throw new Error(
                `${expression} changed: ${String(first)}`
                + ` -> ${String(now)}`,
            );
        }
    }
}

// Each value the expression shows from now on, kept in the
// page: a MutationObserver under `root` reads it again at
// every change, so a paint repaired before the next sample
// is seen. One watch to a page; valuesSeen reads it.
export async function watchValues(
    page: Page, root: string, expression: string,
): Promise<void> {
    await page.evaluate(`(() => {
        const shown = () => (${expression});
        const seen = [shown()];
        window.faValuesSeen = seen;
        new MutationObserver(() => {
            const now = shown();
            if (now !== seen.at(-1)) seen.push(now);
        }).observe(document.querySelector(${JSON.stringify(root)}), {
            childList: true, subtree: true, characterData: true,
        });
    })()`);
}

export function valuesSeen(page: Page): Promise<unknown[]> {
    return page.evaluate<unknown[]>('window.faValuesSeen');
}

// Counts each navigation the page begins from now on, in
// the tab's session storage, which outlives the document:
// one click bound twice begins two.
export async function countNavigations(page: Page): Promise<void> {
    await page.evaluate(`(() => {
        sessionStorage.faNavigations = '0';
        navigation.addEventListener('navigate', () => {
            sessionStorage.faNavigations = String(
                Number(sessionStorage.faNavigations) + 1);
        });
    })()`);
}

export function navigationsCounted(page: Page): Promise<string> {
    return page.evaluate<string>('sessionStorage.faNavigations');
}

export const NOT_HIDDEN = (selector: string): string =>
    `(() => {
        const el = document.querySelector(${
            JSON.stringify(selector)});
        return !!el && !el.classList.contains('hidden');
    })()`;

export const ACTIVE_ID = `document.activeElement?.id ?? ''`;

export const TEXT_OF = (selector: string): string =>
    `(document.querySelector(${JSON.stringify(selector)})`
    + `?.textContent?.trim() ?? '')`;

export const MEMBER_NAME =
    `document.querySelector('#sidebar-member-name')`
    + `?.textContent?.trim() || null`;

export async function fill(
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

// The page's submit button is enabled again: the answer to
// the last submission has been shown.
export async function answered(page: Page): Promise<void> {
    await page.until(
        `!document.querySelector('#submit-btn')`
        + `?.hasAttribute('disabled')`,
        'submit enabled',
    );
}

// A request the page sent, as CDP saw it leave.
export type SentRequest = {
    readonly method: string;
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly postData: string;
};

// Every request the page sends while recording.
export function recordRequests(page: Page): {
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
export function recordConsole(page: Page): {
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

export function sentTo(
    sent: readonly SentRequest[],
    path: string,
): SentRequest[] {
    return sent.filter(
        (request) => new URL(request.url).pathname === path,
    );
}

export function jsonBody(value: unknown): string {
    return btoa(JSON.stringify(value));
}

// Whether the token rests anywhere the page can reach: the
// address, both storages, the cookies script can read, the
// title, and the document.
export async function tokenAtRest(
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

export async function historyHolds(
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

// Leaves the page on a blank document. What the page
// before it had in flight ends with it, so a hold begun
// next pauses no request of a document that is gone, which
// Chrome would refuse to continue.
export async function blank(page: Page): Promise<void> {
    await page.navigate('about:blank');
    await page.until<boolean>(
        `location.href === 'about:blank'`, 'a blank page',
    );
}

// A request the page sends, as a hold's predicate sees it.
export type PausedRequest = {
    readonly method: string;
    readonly url: string;
    // The body, where the request carries one.
    readonly postData?: string;
};

// The requests a hold keeps at the browser's network layer
// (CDP Fetch) until the test releases or fails each one.
export type RequestHold = {
    // The next held request, taken from the held list.
    next(): Promise<string>;
    heldCount(): number;
    heldAtLeast(count: number): Promise<unknown>;
    release(requestId: string): Promise<unknown>;
    fail(requestId: string): Promise<unknown>;
    // Answers a held request `status` with no header and no
    // body; the origin never sees it.
    answer(requestId: string, status: number): Promise<unknown>;
    // Later requests pass; the held ones stay held.
    stopHolding(): void;
    // Releases every request still on the held list.
    releaseHeld(): Promise<void>;
};

// A request Chrome paused, as its event names it.
type Paused = {
    readonly requestId: string;
    readonly request: PausedRequest;
};

// One way a hold failed, and where.
type HoldFailure = {
    readonly where: string;
    readonly thrown: unknown;
};

// What a hold rejects with. One failure is thrown as it is.
// More ride together, gravest first and none written to:
// the body's, which is the test's own; then a continue
// Chrome refused, often why the body failed; then the
// disable's, the hold's own teardown, which hides neither.
function failureOf(failures: readonly HoldFailure[]): unknown {
    if (failures.length === 1) {
        return failures[0]!.thrown;
    }
    return new AggregateError(
        failures.map((failure) => failure.thrown),
        'a hold failed in '
            + failures.map((failure) => failure.where)
                .join(', then '),
    );
}

// Holds the page's requests under urlPattern that `holds`
// picks, while fn runs; every other request goes on at
// once. The interception detaches when fn settles, which
// lets any request still paused go on.
//
// No test awaits the continue of a request that is not
// held, so the hold does. One that Chrome refuses, because
// the document that asked has ended or the page gave the
// request up, fails the hold once fn has settled, by the
// first such request; left alone, its rejection fails the
// whole file as an uncaught error and names no test. None
// is excused as the hold's own teardown, because none can
// be: detached, the hold starts no continue, and it waits
// for each it started, all sent before the disable and
// some answered after it, so none is in flight when its
// caller disposes of the page. The disable failing hides
// nothing either: it fails the hold too, after the body's
// failure and a refused continue (failureOf).
export async function withHeldRequests(
    page: Page,
    urlPattern: string,
    holds: (request: PausedRequest) => boolean,
    fn: (hold: RequestHold) => Promise<void>,
): Promise<void> {
    const session = page.session;
    const held: string[] = [];
    let holding = true;
    // Each continue the hold started, as what it came to:
    // nothing, or the refusal.
    const continues: Promise<Error | undefined>[] = [];
    const release = (requestId: string) => session.send(
        'Fetch.continueRequest', { requestId },
    );
    const pass = (paused: Paused): void => {
        continues.push(release(paused.requestId).then(
            () => undefined,
            (error: unknown) => new Error(
                'a hold could not continue '
                + `${paused.request.method} `
                + new URL(paused.request.url).pathname
                + `: ${String(error)}`,
                { cause: error },
            ),
        ));
    };
    const off = session.client.on(
        'Fetch.requestPaused',
        (params, sessionId) => {
            if (sessionId !== session.sessionId) return;
            const paused = params as Paused;
            if (holding && holds(paused.request)) {
                held.push(paused.requestId);
                return;
            }
            pass(paused);
        },
    );
    const failures: HoldFailure[] = [];
    try {
        await session.send('Fetch.enable', {
            patterns: [{ urlPattern, requestStage: 'Request' }],
        });
        await fn({
            next: () => pollUntil(
                'a held request', HELD_TIMEOUT_MS,
                () => Promise.resolve(held.shift()),
            ),
            heldCount: () => held.length,
            heldAtLeast: (count) => pollUntil(
                'held requests', HELD_TIMEOUT_MS,
                () => Promise.resolve(
                    held.length >= count || null,
                ),
            ),
            release,
            fail: (requestId) => session.send(
                'Fetch.failRequest',
                { requestId, errorReason: 'Failed' },
            ),
            answer: (requestId, status) => session.send(
                'Fetch.fulfillRequest',
                { requestId, responseCode: status },
            ),
            stopHolding: () => {
                holding = false;
            },
            releaseHeld: async () => {
                await Promise.all(held.splice(0).map(release));
            },
        });
    } catch (thrown) {
        // Kept, not handled: it is thrown below, once the
        // hold has let go and its continues have answered.
        failures.push({ where: 'its body', thrown });
    }
    off();
    const disabled = await session.send('Fetch.disable').then(
        () => undefined,
        (error: unknown) => new Error(
            'a hold could not disable its interception: '
            + String(error),
            { cause: error },
        ),
    );
    const refused = (await Promise.all(continues))
        .find((refusal) => refusal !== undefined);
    if (refused !== undefined) {
        failures.push({ where: 'a continue', thrown: refused });
    }
    if (disabled !== undefined) {
        failures.push({ where: 'its disable', thrown: disabled });
    }
    if (failures.length > 0) {
        throw failureOf(failures);
    }
}
