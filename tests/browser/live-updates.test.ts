// What a page that hears the bell does, in real Chrome
// against a real origin: it holds its identity's
// notification stream while it is shown, reads again when
// the stream rings, and reads nothing it would not have
// read without one.

import {
    assert, assertEquals, assertStrictEquals,
} from '@std/assert';
import { handleRequest } from '../../api/api.ts';
import { STARK_ORGANIZATION } from
    '../../api/mock-data/seed-constants.ts';
import {
    FAILED_OPENS_BEFORE_STOP, REOPEN_BACKOFF_MS, REOPEN_JITTER_MS,
} from '../../client/notification-keeper.ts';
import type { RequestLog } from '../../server/http-server.ts';
import {
    HTTP_CREATED, HTTP_FORBIDDEN, HTTP_OK,
    HTTP_SERVICE_UNAVAILABLE, HTTP_UNAUTHORIZED,
} from '../../shared/http-errors.ts';
import { generateIdentifier } from '../../shared/identifier.ts';
import { decodeReturnTarget } from
    '../../web-app/app/auth-redirect.ts';
import { registryUrl, waitPageReady } from
    '../../web-app/app/browser-drive.ts';
import { NOTIFICATION_HEAD_TIMEOUT_MS } from
    '../../web-app/app/live-updates.ts';
import {
    HEARTBEAT_FRAME, OPEN_FRAME,
} from '../../shared/notification-frames.ts';
import { TEST_COMMIT } from '../fixtures/running-commit.ts';
import { apiRequest } from '../http-fixtures.ts';
import {
    ADMIN_EMAIL, SECOND_EMAIL, adminToken, signIn, startOrigin,
    stays, useBrowser, withHeldRequests, withTimeout,
    type Origin, type Page, type PausedRequest, type RequestHold,
} from './fixtures.ts';

const browser = useBrowser();

const NOTIFICATIONS_PATH =
    /^\/api\/identities\/[^/]+\/notifications$/;
const TOKEN_PATH = '/api/authentication/token';
// What CDP's Fetch pauses, for a hold to pick from.
const STREAM_URL = '*/api/identities/*/notifications';
const REVOCATION_URL = '*/api/identities/*/token-revocations/*';
const API_URL = '*/api/*';

const STOPPED_TOAST = 'Live updates have stopped.'
    + ' Reload the page to resume them.';
const REFUSED_TOAST =
    'Live updates are not available to this session.';

// How long a held stream head is watched for a request:
// under the keeper's bound, at which boot goes on.
const HEAD_HELD_MS = 2_000;
// What boot may take to reach ready once the bound passes.
const BOOT_PAST_BOUND_MS = 3_000;
// How long a stream's end may take to reach the log.
const STREAM_END_TIMEOUT_MS = 5_000;
// How long a page is watched for what it must not do once
// its stream is refused: move, or toast again. Also how long
// the origin must have served no read for a load to have
// made its reads.
const QUIET_MS = 2_000;
// How long a hidden tab is watched for a stream it must not
// open: past the longest wait the keeper makes before it
// reopens one that ended.
const HIDDEN_MS = REOPEN_BACKOFF_MS + REOPEN_JITTER_MS + 1_000;
// How long a load is watched for a stream it must not open.
const NO_STREAM_MS = 1_000;
// How long a load may take to make its reads and stop.
const READS_TIMEOUT_MS = 10_000;
// The heartbeat of an origin whose test waits on one, and
// how long the first may take to reach the page.
const FAST_HEARTBEAT_SECONDS = 1;
const HEARTBEAT_TIMEOUT_MS = 5_000;

const VISIBILITY = 'document.visibilityState';
const PATHNAME = 'location.pathname';
const ACTIVE_ORGANIZATION_KEY =
    'fusion-angle:active-organization-id';

type LogRecord = Readonly<Record<string, unknown>>;

function pathOf(record: LogRecord): string {
    const path = record['path'];
    if (typeof path !== 'string') {
        throw new Error('a log record with no path');
    }
    return path;
}

// A record as a failure names it: its request, and for a
// stream's end record how the stream ended.
function lineOf(record: LogRecord): string {
    const line = `${String(record['method'])} ${pathOf(record)}`;
    const reason = record['reason'];
    return typeof reason === 'string'
        ? `${line} ended, ${reason}`
        : line;
}

function statusOf(record: LogRecord): unknown {
    return record['status'];
}

// A request's record carries its status. A stream's end
// record carries its reason and no status.
function isRequest(record: LogRecord): boolean {
    return typeof statusOf(record) === 'number';
}

// A record about the API: a request, or a stream's end.
function isApiRecord(record: LogRecord): boolean {
    return pathOf(record).startsWith('/api/');
}

function isApiRequest(record: LogRecord): boolean {
    return isRequest(record) && isApiRecord(record);
}

function isStream(record: LogRecord): boolean {
    return NOTIFICATIONS_PATH.test(pathOf(record));
}

function isStreamOpen(record: LogRecord): boolean {
    return isRequest(record) && record['method'] === 'GET'
        && isStream(record);
}

function isStreamEnd(record: LogRecord): boolean {
    return typeof record['reason'] === 'string'
        && isStream(record);
}

function isTokenPost(record: LogRecord): boolean {
    return isRequest(record) && record['method'] === 'POST'
        && pathOf(record) === TOKEN_PATH;
}

// Every request to the API but a stream's own.
function isRead(record: LogRecord): boolean {
    return isApiRequest(record) && !isStream(record);
}

type ReadCounts = Readonly<Record<string, number>>;

// How many reads the origin served, by method and path.
function readCounts(records: readonly LogRecord[]): ReadCounts {
    const counts: Record<string, number> = {};
    for (const record of records.filter(isRead)) {
        const line = lineOf(record);
        counts[line] = (counts[line] ?? 0) + 1;
    }
    return counts;
}

// The origin's request log as it is written: every record
// in order, and waits that settle on the record itself.
type RecordedLog = {
    readonly write: RequestLog;
    records(): readonly LogRecord[];
    // What `read` makes of the records, asked now and as
    // each record is written, or a failure naming `awaited`
    // once timeoutMs pass.
    when<T>(
        read: (records: readonly LogRecord[]) => T | undefined,
        awaited: string,
        timeoutMs: number,
    ): Promise<T>;
    // Fails naming `refused` the moment a record from
    // `from` on matches; resolves once windowMs pass with
    // none.
    none(
        from: number,
        matches: (record: LogRecord) => boolean,
        refused: string,
        windowMs: number,
    ): Promise<void>;
    // Resolves once windowMs have passed since the last
    // record that matches was written; fails naming
    // `awaited` if timeoutMs pass first.
    quiet(
        matches: (record: LogRecord) => boolean,
        awaited: string,
        windowMs: number,
        timeoutMs: number,
    ): Promise<void>;
};

function recordedLog(): RecordedLog {
    const records: LogRecord[] = [];
    // When each record was written, by performance.now().
    const writtenAt: number[] = [];
    // Who waits on the next record. The origin writes a
    // record inside the request it is about, so a hearer
    // settles its own wait and never throws.
    const hearers = new Set<() => void>();
    function watch<T>(
        read: (records: readonly LogRecord[]) => T | undefined,
        ms: number,
        made: (value: T) => void,
        passed: () => void,
        failed: (error: unknown) => void,
    ): void {
        const settle = (): void => {
            clearTimeout(timer);
            hearers.delete(hear);
        };
        const hear = (): void => {
            let value: T | undefined;
            try {
                value = read(records);
            } catch (error) {
                settle();
                failed(error);
                return;
            }
            if (value === undefined) return;
            settle();
            made(value);
        };
        const timer = setTimeout(() => {
            settle();
            passed();
        }, ms);
        hearers.add(hear);
        hear();
    }
    return {
        write: (fields) => {
            records.push(fields);
            writtenAt.push(performance.now());
            for (const hear of [...hearers]) {
                hear();
            }
        },
        records: () => records,
        when: (read, awaited, timeoutMs) => new Promise(
            (resolve, reject) => {
                watch(read, timeoutMs, resolve, () => {
                    reject(new Error(
                        `no ${awaited} within ${timeoutMs}ms`,
                    ));
                }, reject);
            },
        ),
        none: (from, matches, refused, windowMs) => new Promise(
            (resolve, reject) => {
                watch(
                    (written) => written.slice(from).find(matches),
                    windowMs,
                    (found) => {
                        reject(new Error(
                            `${refused}: ${lineOf(found)}`,
                        ));
                    },
                    resolve,
                    reject,
                );
            },
        ),
        quiet: (matches, awaited, windowMs, timeoutMs) => new Promise(
            (resolve, reject) => {
                let window: ReturnType<typeof setTimeout> | undefined;
                const settle = (): void => {
                    clearTimeout(window);
                    clearTimeout(bound);
                    hearers.delete(hear);
                };
                // Asked now and at each record: the window
                // runs from the last record that matches,
                // and has passed already where none does.
                const hear = (): void => {
                    let last: number;
                    try {
                        last = records.findLastIndex(matches);
                    } catch (error) {
                        settle();
                        reject(error);
                        return;
                    }
                    const written = writtenAt[last];
                    clearTimeout(window);
                    window = setTimeout(() => {
                        settle();
                        resolve();
                    }, written === undefined ? 0 : Math.max(
                        0, written + windowMs - performance.now(),
                    ));
                };
                const bound = setTimeout(() => {
                    settle();
                    reject(new Error(
                        `no ${awaited} within ${timeoutMs}ms`,
                    ));
                }, timeoutMs);
                hearers.add(hear);
                hear();
            },
        ),
    };
}

// Where the page load begun at `mark` starts in the log:
// its boot's token POST, which every page asks for first.
// Whatever the document before it left in flight is served
// while this one loads, and so falls before it. -1 until
// the load has asked.
function bootOf(log: RecordedLog, mark: number): number {
    return log.records().findIndex(
        (record, index) => index >= mark && isTokenPost(record),
    );
}

// The records of the page load begun at `mark`, from its
// boot's token POST on.
function loadRecords(
    log: RecordedLog, mark: number,
): readonly LogRecord[] {
    const boot = bootOf(log, mark);
    return boot === -1 ? [] : log.records().slice(boot);
}

// The streams opened since `mark`: each notifications GET
// the origin answered, in order.
function streamsSince(
    log: RecordedLog, mark: number,
): readonly LogRecord[] {
    return log.records().slice(mark).filter(isStreamOpen);
}

// The one stream the load begun at `mark` holds: its
// notifications GET, answered 200.
function streamOf(log: RecordedLog, mark: number): LogRecord {
    const opened = streamsSince(log, mark);
    assertEquals(
        opened.map(statusOf), [HTTP_OK],
        'the streams the load opened',
    );
    return opened[0]!;
}

// A stream's end record, which the origin pairs to its
// request record by requestId.
function endOf(
    log: RecordedLog, stream: LogRecord,
): Promise<LogRecord> {
    const requestId = stream['requestId'];
    if (typeof requestId !== 'string') {
        throw new Error('a stream record with no requestId');
    }
    return log.when(
        (records) => records.find(
            (record) => isStreamEnd(record)
                && record['requestId'] === requestId,
        ),
        'end record of the stream', STREAM_END_TIMEOUT_MS,
    );
}

function pausedPath(request: PausedRequest): string {
    return new URL(request.url).pathname;
}

function holdsStream(request: PausedRequest): boolean {
    return request.method === 'GET'
        && NOTIFICATIONS_PATH.test(pausedPath(request));
}

// Takes the second notifications GET it is asked about and
// no other: the one a walking load's hand-over opens.
function holdsSecondStream(
): (request: PausedRequest) => boolean {
    let streams = 0;
    return (request) => {
        if (!holdsStream(request)) return false;
        streams += 1;
        return streams === 2;
    };
}

// Takes each notifications GET, and the one token POST that
// follows the first: the refresh a refused stream starts.
// Boot's own refresh POST comes before that GET and passes.
function holdsStreamThenRefresh(
): (request: PausedRequest) => boolean {
    let taken: 'neither' | 'stream' | 'both' = 'neither';
    return (request) => {
        if (holdsStream(request)) {
            if (taken === 'neither') taken = 'stream';
            return true;
        }
        if (taken === 'stream' && request.method === 'POST'
            && pausedPath(request) === TOKEN_PATH) {
            taken = 'both';
            return true;
        }
        return false;
    };
}

// The same, and every request after that refresh POST: for
// a page that leaves once its refresh is refused. Chrome
// refuses to continue a request whose document a
// navigation has ended, and a hold fails on a continue that
// is refused; held, none of them is continued.
function holdsAllAfterRefresh(
): (request: PausedRequest) => boolean {
    const takes = holdsStreamThenRefresh();
    let refreshed = false;
    return (request) => {
        if (refreshed) return true;
        const taken = takes(request);
        // The refresh is the one token request it takes.
        refreshed = taken && pausedPath(request) === TOKEN_PATH;
        return taken;
    };
}

// The next request a hold took, or a failure naming the
// request the page never made.
async function heldRequest(
    hold: RequestHold, awaited: string,
): Promise<string> {
    try {
        return await hold.next();
    } catch (error) {
        throw new Error(
            `the page made no ${awaited}`, { cause: error },
        );
    }
}

// An origin whose request log is recorded, and one page
// signed in, in a context of its own. One try per
// acquisition, so a later failure still releases the
// earlier resource; disposing the context closes its pages
// and the streams they hold. A test that waits on a
// heartbeat names the origin's.
async function withSignedInPage(
    email: string,
    fn: (
        page: Page, origin: Origin, log: RecordedLog,
    ) => Promise<void>,
    beat?: { readonly heartbeatSeconds: number },
): Promise<void> {
    await withTimeout((async () => {
        const log = recordedLog();
        const origin = await startOrigin({
            commit: TEST_COMMIT, log: log.write, ...beat,
        });
        try {
            const page = await browser.get().newPage();
            try {
                await signIn(page, origin, email);
                await fn(page, origin, log);
            } finally {
                await browser.get().disposeContext(
                    page.contextId,
                );
            }
        } finally {
            await origin.close();
        }
    })(), 'withSignedInPage');
}

// An idea written behind every page, as an organization
// admin of Stark: no tab makes the write, so nothing but
// the stream can tell a page of it.
async function putIdea(
    origin: Origin, title: string,
): Promise<void> {
    const response = await handleRequest(origin.db, apiRequest({
        method: 'PUT',
        path: `/organizations/${STARK_ORGANIZATION}`
            + `/ideas/${generateIdentifier()}`,
        token: await adminToken(),
        body: {
            title,
            position: 1,
            problem_statement: 'p',
            target_users: 't',
            proposed_solution: 's',
            expected_outcome: 'o',
            success_metrics: 'm',
            state: 'active',
        },
    }));
    assertStrictEquals(response.status, HTTP_CREATED);
}

// Watches the page's notifications GETs: `heard` resolves
// once one has taken a heartbeat, that is once Chrome has
// received the open frame and a heartbeat's bytes past it.
// Nothing writes while it waits, so no ring frame is among
// them. Begun before the page asks for the stream, so its
// request is seen.
function heartbeatOn(
    page: Page, timeoutMs: number,
): { heard(): Promise<void>; off(): void } {
    const established = OPEN_FRAME.length + HEARTBEAT_FRAME.length;
    const streams = new Set<string>();
    const received = new Map<string, number>();
    const heard = Promise.withResolvers<void>();
    const offSent = page.session.client.on(
        'Network.requestWillBeSent',
        (params, sessionId) => {
            if (sessionId !== page.session.sessionId) return;
            const event = params as {
                readonly requestId: string;
                readonly request: {
                    readonly method: string;
                    readonly url: string;
                };
            };
            if (event.request.method === 'GET'
                && NOTIFICATIONS_PATH.test(
                    new URL(event.request.url).pathname,
                )) {
                streams.add(event.requestId);
            }
        },
    );
    const offData = page.session.client.on(
        'Network.dataReceived',
        (params, sessionId) => {
            if (sessionId !== page.session.sessionId) return;
            const event = params as {
                readonly requestId: string;
                readonly dataLength: number;
            };
            if (!streams.has(event.requestId)) return;
            const total = (received.get(event.requestId) ?? 0)
                + event.dataLength;
            received.set(event.requestId, total);
            if (total >= established) {
                heard.resolve();
            }
        },
    );
    return {
        heard: () => withTimeout(
            heard.promise, 'a heartbeat on the stream', timeoutMs,
        ),
        off: () => {
            offSent();
            offData();
        },
    };
}

// How many idea cards show `title`.
function ideaCards(title: string): string {
    return `[...document.querySelectorAll('[data-idea-card]')]`
        + `.filter(c => c.textContent.includes(`
        + `${JSON.stringify(title)})).length`;
}

// How many warning toasts read `message`, whole.
function toasts(message: string): string {
    return `[...document.querySelectorAll(`
        + `'.toast-warning .toast-message')]`
        + `.filter(m => m.textContent === `
        + `${JSON.stringify(message)}).length`;
}

// Covers `page` with a page of its own context while fn
// runs, then shows it again. Focus emulation keeps a page
// visible behind the page in front of it, so it is off
// while the page is covered.
async function whileHidden(
    page: Page, fn: () => Promise<void>,
): Promise<void> {
    const cover = await browser.get().newPageIn(page.contextId);
    try {
        await page.session.send(
            'Emulation.setFocusEmulationEnabled',
            { enabled: false },
        );
        await page.until<boolean>(
            `${VISIBILITY} === 'hidden'`, 'the page hidden',
        );
        await fn();
    } finally {
        await cover.close();
    }
    await page.session.send(
        'Emulation.setFocusEmulationEnabled', { enabled: true },
    );
    await page.until<boolean>(
        `${VISIBILITY} === 'visible'`, 'the page shown again',
    );
}

// Leaves the page on a blank document. What the page
// before it had in flight ends with it, so a hold begun
// next pauses no request of a document that is gone, which
// Chrome would refuse to continue.
async function blank(page: Page): Promise<void> {
    await page.navigate('about:blank');
    await page.until<boolean>(
        `location.href === 'about:blank'`, 'a blank page',
    );
}

// With no active organization kept, the next boot
// refreshes to a flat token, walks the identity's
// organizations, and exchanges into one.
function forgetActiveOrganization(page: Page): Promise<void> {
    return page.evaluate<void>(
        `localStorage.removeItem(`
        + `${JSON.stringify(ACTIVE_ORGANIZATION_KEY)})`,
    );
}

// The records of the ideas load begun at `mark`, once it
// has made its reads: it is ready, and QUIET_MS have passed
// since the origin last served a read. One rule for a load
// with its stream and for one without, so neither is
// counted while the other would still be reading.
async function settledLoad(
    page: Page, log: RecordedLog, mark: number,
): Promise<readonly LogRecord[]> {
    await page.ready('ideas');
    await log.quiet(
        isRead, `${QUIET_MS}ms pause in the load's reads`,
        QUIET_MS, READS_TIMEOUT_MS,
    );
    return loadRecords(log, mark);
}

// The reads of an ideas load that holds no stream: every
// notifications GET is answered 503. Each refusal is a
// failed open, and the last stops the keeper.
async function readsWithoutStream(
    page: Page, origin: Origin, log: RecordedLog,
): Promise<ReadCounts> {
    const mark = log.records().length;
    let records: readonly LogRecord[] = [];
    await withHeldRequests(
        page, STREAM_URL, holdsStream,
        async (hold) => {
            await page.navigate(
                registryUrl(origin.baseUrl, 'ideas'),
            );
            for (
                let open = 1;
                open <= FAILED_OPENS_BEFORE_STOP;
                open += 1
            ) {
                await hold.answer(
                    await heldRequest(
                        hold, `notifications GET ${open} of `
                            + `${FAILED_OPENS_BEFORE_STOP}`
                            + ' to refuse',
                    ),
                    HTTP_SERVICE_UNAVAILABLE,
                );
            }
            records = await settledLoad(page, log, mark);
        },
    );
    return readCounts(records);
}

Deno.test(
    'a write behind a page repaints it with no navigation',
    async () => {
        await withSignedInPage(SECOND_EMAIL, async (b, origin) => {
            await b.navigate(registryUrl(origin.baseUrl, 'ideas'));
            await b.ready('ideas');
            await b.evaluate<number>('window.__marker = 1');
            const title = 'Live ' + generateIdentifier();
            // Another identity's write, in no page.
            await putIdea(origin, title);
            await b.until<boolean>(
                `${ideaCards(title)} === 1`,
                'the idea painted in B with no navigation',
            );
            assertStrictEquals(
                await b.evaluate<number>('window.__marker'), 1,
            );
        });
    },
);

Deno.test('a hidden tab holds no stream; shown, it repaints',
async () => {
    await withSignedInPage(SECOND_EMAIL, async (b, origin, log) => {
        const mark = log.records().length;
        await b.navigate(registryUrl(origin.baseUrl, 'ideas'));
        await b.ready('ideas');
        const stream = streamOf(log, mark);
        const title = 'Live ' + generateIdentifier();
        await whileHidden(b, async () => {
            const end = await endOf(log, stream);
            assertStrictEquals(end['reason'], 'client');
            await putIdea(origin, title);
            // Past the keeper's longest wait before a
            // reopen, the tab has asked for no stream, and
            // so has heard of no write.
            await log.none(
                log.records().indexOf(end) + 1, isStreamOpen,
                'a stream asked for by a hidden tab', HIDDEN_MS,
            );
            assertStrictEquals(
                await b.evaluate<number>(ideaCards(title)), 0,
                'cards of the idea in the hidden tab',
            );
        });
        await b.until<boolean>(
            `${ideaCards(title)} === 1`,
            'the idea painted in B once it is shown',
        );
    });
});

Deno.test('a page load reads nothing before the stream head',
async () => {
    await withSignedInPage(ADMIN_EMAIL, async (page, origin, log) => {
        await withHeldRequests(
            page, STREAM_URL, holdsStream,
            async (hold) => {
                const mark = log.records().length;
                await page.navigate(
                    registryUrl(origin.baseUrl, 'ideas'),
                );
                const head = await heldRequest(
                    hold, 'notifications GET',
                );
                // Boot's token POST, and then nothing while
                // the head is held.
                const boot = bootOf(log, mark);
                assert(boot !== -1, 'no token POST before the GET');
                await log.none(
                    boot + 1, isApiRequest,
                    'a request before the stream head',
                    HEAD_HELD_MS,
                );
                await hold.release(head);
                await page.ready('ideas');
            },
        );
    });
});

Deno.test('a load reads no more with the stream than without',
async () => {
    await withSignedInPage(ADMIN_EMAIL, async (page, origin, log) => {
        // An ideas load reads some collections twice, so the
        // two loads are held equal, not to one read a path.
        const without = await readsWithoutStream(page, origin, log);
        const mark = log.records().length;
        await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
        assertEquals(
            readCounts(await settledLoad(page, log, mark)),
            without,
            'reads by path, with the stream and without',
        );
    });
});

Deno.test('a held stream head lets boot go on at the bound',
async () => {
    await withSignedInPage(ADMIN_EMAIL, async (page, origin) => {
        await withHeldRequests(
            page, STREAM_URL, holdsStream,
            async (hold) => {
                await page.navigate(
                    registryUrl(origin.baseUrl, 'ideas'),
                );
                // Held, and never released.
                await heldRequest(hold, 'notifications GET');
                await waitPageReady(
                    page.session.client,
                    'ideas past a stream head that never comes',
                    NOTIFICATION_HEAD_TIMEOUT_MS
                        + BOOT_PAST_BOUND_MS,
                    page.session.sessionId,
                );
            },
        );
    });
});

Deno.test('an exchange hands over before any read under its token',
async () => {
    await withSignedInPage(ADMIN_EMAIL, async (page, origin, log) => {
        // A walk reads what a scoped load never does, so the
        // load this one is held equal to walks too.
        await forgetActiveOrganization(page);
        const without = await readsWithoutStream(page, origin, log);
        await forgetActiveOrganization(page);
        const mark = log.records().length;
        await withHeldRequests(
            page, STREAM_URL, holdsSecondStream(),
            async (hold) => {
                await page.navigate(
                    registryUrl(origin.baseUrl, 'ideas'),
                );
                const head = await heldRequest(
                    hold, 'second notifications GET,'
                        + ' under the exchanged token',
                );
                // Boot's refresh, then the exchange: the
                // second stream is asked for after both, so
                // the last token POST is the exchange.
                const tokens = loadRecords(log, mark)
                    .filter(isTokenPost);
                assertStrictEquals(
                    tokens.length, 2,
                    'token POSTs before the second stream is'
                    + ' asked for',
                );
                // The exchange, and then nothing while the
                // second head is held: no read under the new
                // token, and the first stream still open.
                await log.none(
                    log.records().indexOf(tokens[1]!) + 1,
                    isApiRecord,
                    'a record after the exchange and before'
                    + ' the second stream head',
                    HEAD_HELD_MS,
                );
                await hold.release(head);
            },
        );
        const records = await settledLoad(page, log, mark);
        assertEquals(
            readCounts(records), without,
            'reads by path, with the streams and without',
        );
        const streams = records.filter(isStreamOpen);
        assertEquals(
            streams.map(statusOf), [HTTP_OK, HTTP_OK],
            'the streams a walking load opens',
        );
        const [first, second] = streams;
        // The first stream is let go only once the second is
        // open.
        const end = await endOf(log, first!);
        assertStrictEquals(end['reason'], 'client');
        assert(
            log.records().indexOf(second!)
                < log.records().indexOf(end),
            'the first stream ended before the second opened',
        );
    });
});

Deno.test('logout ends the stream before it signs out',
async () => {
    await withSignedInPage(ADMIN_EMAIL, async (page, origin, log) => {
        const mark = log.records().length;
        await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
        await page.ready('ideas');
        const stream = streamOf(log, mark);
        await withHeldRequests(
            page, REVOCATION_URL,
            (request) => request.method === 'PUT',
            async (hold) => {
                await page.click('[data-signout]');
                const revocation = await heldRequest(
                    hold, "logout's token-revocations PUT",
                );
                // The origin has not heard the sign-out, and
                // the stream is already over.
                assertStrictEquals(
                    (await endOf(log, stream))['reason'], 'client',
                );
                await hold.release(revocation);
                await page.until<boolean>(
                    `${PATHNAME}.includes('/auth/')`,
                    'the signed-out page on auth',
                );
            },
        );
    });
});

Deno.test('three failed opens show the toast', async () => {
    await withSignedInPage(ADMIN_EMAIL, async (page, origin) => {
        await withHeldRequests(
            page, STREAM_URL, holdsStream,
            async (hold) => {
                await page.navigate(
                    registryUrl(origin.baseUrl, 'ideas'),
                );
                // A failed request carries no Retry-After,
                // so the keeper backs off 1 s, then 2 s,
                // each with up to 1 s of jitter.
                for (
                    let open = 1;
                    open <= FAILED_OPENS_BEFORE_STOP;
                    open += 1
                ) {
                    await hold.fail(await heldRequest(
                        hold, `notifications GET ${open} of `
                            + `${FAILED_OPENS_BEFORE_STOP} to fail`,
                    ));
                }
                await page.until<boolean>(
                    `${toasts(STOPPED_TOAST)} === 1`,
                    'the toast that live updates have stopped',
                );
            },
        );
    });
});

Deno.test(
    'a signed-in design-system load opens one stream;'
    + ' an anonymous one opens none',
    async () => {
        await withSignedInPage(
            ADMIN_EMAIL,
            async (page, origin, log) => {
                const designSystem = registryUrl(
                    origin.baseUrl, 'design-system',
                );
                const signedIn = log.records().length;
                await page.navigate(designSystem);
                await page.ready('design-system');
                assertEquals(
                    streamsSince(log, signedIn).map(statusOf),
                    [HTTP_OK],
                    'the streams a signed-in load opened',
                );
                const anonymous = await browser.get().newPage();
                try {
                    const mark = log.records().length;
                    await anonymous.navigate(designSystem);
                    await anonymous.ready('design-system');
                    await log.none(
                        mark, isStreamOpen,
                        'a stream opened with no session',
                        NO_STREAM_MS,
                    );
                } finally {
                    await browser.get().disposeContext(
                        anonymous.contextId,
                    );
                }
            },
        );
    },
);

Deno.test(
    'a signed-in auth, landing, or not-found load opens no stream',
    async () => {
        await withSignedInPage(
            ADMIN_EMAIL,
            async (page, origin, log) => {
                for (const key of ['auth', 'landing', 'not-found']) {
                    const mark = log.records().length;
                    await page.navigate(
                        registryUrl(origin.baseUrl, key),
                    );
                    await page.ready(key);
                    await log.none(
                        mark, isStreamOpen,
                        `a stream opened by the ${key} page`,
                        NO_STREAM_MS,
                    );
                }
            },
        );
    },
);

Deno.test('a refused refresh on a public page does not navigate',
async () => {
    await withSignedInPage(ADMIN_EMAIL, async (page, origin) => {
        const designSystem = registryUrl(
            origin.baseUrl, 'design-system',
        );
        await blank(page);
        await withHeldRequests(
            page, API_URL, holdsStreamThenRefresh(),
            async (hold) => {
                await page.navigate(designSystem);
                await hold.answer(
                    await heldRequest(hold, 'notifications GET'),
                    HTTP_UNAUTHORIZED,
                );
                await hold.answer(
                    await heldRequest(
                        hold, 'refresh POST for the refused stream',
                    ),
                    HTTP_UNAUTHORIZED,
                );
                await page.until<boolean>(
                    `${toasts(REFUSED_TOAST)} === 1`,
                    'the toast that live updates are'
                    + ' not available',
                );
                await stays(page, PATHNAME, QUIET_MS);
                assertStrictEquals(
                    await page.evaluate<string>(PATHNAME),
                    new URL(designSystem).pathname,
                    'where a refused refresh left the public page',
                );
            },
        );
    });
});

Deno.test(
    'a refused refresh on a gated page navigates to auth'
    + ' with its return',
    async () => {
        await withSignedInPage(ADMIN_EMAIL, async (page, origin) => {
            await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
            await page.ready('ideas');
            // The address boot left: the page, in its
            // organization.
            const address = await page.evaluate<string>(
                'location.href',
            );
            await blank(page);
            await withHeldRequests(
                page, API_URL, holdsAllAfterRefresh(),
                async (hold) => {
                    await page.navigate(address);
                    await hold.answer(
                        await heldRequest(hold, 'notifications GET'),
                        HTTP_UNAUTHORIZED,
                    );
                    await hold.answer(
                        await heldRequest(
                            hold,
                            'refresh POST for the refused stream',
                        ),
                        HTTP_UNAUTHORIZED,
                    );
                    await page.until<boolean>(
                        `${PATHNAME}.includes('/auth/')`,
                        'the page on auth once its session ended',
                    );
                    // Sign-in reads the target back with
                    // this decode; a bare auth address
                    // decodes to the dashboard.
                    assertEquals(
                        decodeReturnTarget(
                            await page.evaluate<string | null>(
                                `new URLSearchParams(`
                                + `location.search).get('return')`,
                            ),
                        ),
                        {
                            page: 'ideas',
                            params: {
                                organization: STARK_ORGANIZATION,
                            },
                        },
                    );
                },
            );
        });
    },
);

// R24's own case: a tab left open past its session's end,
// whose reopen when shown again is the first request to meet
// it.
Deno.test(
    'an idle gated tab whose reopen meets a refused refresh'
    + ' lands on sign-in with its return',
    async () => {
        await withSignedInPage(
            ADMIN_EMAIL,
            async (page, origin, log) => {
                const mark = log.records().length;
                await page.navigate(
                    registryUrl(origin.baseUrl, 'ideas'),
                );
                await page.ready('ideas');
                const stream = streamOf(log, mark);
                await withHeldRequests(
                    page, API_URL, holdsAllAfterRefresh(),
                    async (hold) => {
                        await whileHidden(page, async () => {
                            assertStrictEquals(
                                (await endOf(log, stream))['reason'],
                                'client',
                            );
                        });
                        await hold.answer(
                            await heldRequest(
                                hold, 'notifications GET of'
                                    + ' the reopen',
                            ),
                            HTTP_UNAUTHORIZED,
                        );
                        await hold.answer(
                            await heldRequest(
                                hold,
                                'refresh POST for the refused'
                                    + ' stream',
                            ),
                            HTTP_UNAUTHORIZED,
                        );
                        await page.until<boolean>(
                            `${PATHNAME}.includes('/auth/')`,
                            'the page on auth once its session'
                                + ' ended',
                        );
                        assertEquals(
                            decodeReturnTarget(
                                await page.evaluate<
                                    string | null
                                >(
                                    `new URLSearchParams(`
                                    + `location.search)`
                                    + `.get('return')`,
                                ),
                            ),
                            {
                                page: 'ideas',
                                params: {
                                    organization:
                                        STARK_ORGANIZATION,
                                },
                            },
                        );
                    },
                );
            },
        );
    },
);

Deno.test('a refused stream stays stopped when shown again',
async () => {
    await withSignedInPage(ADMIN_EMAIL, async (page, origin) => {
        await withHeldRequests(
            page, STREAM_URL, holdsStream,
            async (hold) => {
                await page.navigate(
                    registryUrl(origin.baseUrl, 'ideas'),
                );
                await hold.answer(
                    await heldRequest(hold, 'notifications GET'),
                    HTTP_FORBIDDEN,
                );
                await page.ready('ideas');
                await page.until<boolean>(
                    `${toasts(REFUSED_TOAST)} === 1`,
                    'the toast that live updates are'
                    + ' not available',
                );
                // Closed, so a toast shown again is a count
                // of one again and the first one's own end
                // is not a change.
                await page.click('.toast-warning .toast-close');
                await page.until<boolean>(
                    `${toasts(REFUSED_TOAST)} === 0`,
                    'the toast closed',
                );
                await whileHidden(page, () => Promise.resolve());
                // A stream opened again is a GET this hold
                // takes and never answers, so no toast can
                // follow it: the held count is what shows a
                // reopen. The toast watch shows a page that
                // toasts again without asking, and gives a
                // reopen its time to ask.
                await stays(page, toasts(REFUSED_TOAST), QUIET_MS);
                assertStrictEquals(
                    hold.heldCount(), 0,
                    'notifications GETs asked for once the'
                    + ' stream was refused and the page shown'
                    + ' again',
                );
            },
        );
    });
});

// Decision 10's "the stream ends, for any reason → one
// reopen; an open rings", which every shown tab runs about
// once a token lifetime. The stream is established, and
// the server ends it as a lost bell does. The write lands
// while no stream is open, so only the reopen's own ring
// can paint it. The reopen's first GET is answered 401, as
// the gate answers a stream reopened past its token's
// `exp`, so the reopen refreshes through the origin, as
// every 15-minute reopen does, and opens under the new
// token.
Deno.test('a stream the server ends reopens, refreshes, and repaints',
async () => {
    await withSignedInPage(SECOND_EMAIL, async (page, origin, log) => {
        const beat = heartbeatOn(page, HEARTBEAT_TIMEOUT_MS);
        try {
            const mark = log.records().length;
            await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
            await page.ready('ideas');
            const stream = streamOf(log, mark);
            await beat.heard();
            await page.evaluate<number>('window.__marker = 1');
            const title = 'Live ' + generateIdentifier();
            await withHeldRequests(
                page, STREAM_URL, holdsStream,
                async (hold) => {
                    origin.loseBell();
                    assertStrictEquals(
                        (await endOf(log, stream))['reason'],
                        'bell-lost',
                    );
                    // Another member's write, heard by no
                    // stream.
                    await putIdea(origin, title);
                    const ended = log.records().length;
                    await hold.answer(
                        await heldRequest(
                            hold, 'notifications GET of the reopen',
                        ),
                        HTTP_UNAUTHORIZED,
                    );
                    await hold.release(await heldRequest(
                        hold,
                        'notifications GET after the refresh',
                    ));
                    await page.until<boolean>(
                        `${ideaCards(title)} === 1`,
                        'the idea painted by the reopen',
                    );
                    // The refresh, then the exchange back into
                    // the organization the dead token named.
                    assertEquals(
                        log.records().slice(ended)
                            .filter(isTokenPost).map(statusOf),
                        [HTTP_OK, HTTP_OK],
                        'the token POSTs the reopen made',
                    );
                    assertEquals(
                        streamsSince(log, ended).map(statusOf),
                        [HTTP_OK],
                        'the stream the reopen opened',
                    );
                },
            );
            assertStrictEquals(
                await page.evaluate<number>('window.__marker'), 1,
                'the page the reopen repainted, not reloaded',
            );
        } finally {
            beat.off();
        }
    }, { heartbeatSeconds: FAST_HEARTBEAT_SECONDS });
});

// A refresh that fails without refusing the grant is no
// session's end: the reopen it served is a failed open,
// which the keeper counts and waits out before it opens
// again, and the gated page stays where it is.
Deno.test('a gated page whose refresh fails stays and reopens',
async () => {
    await withSignedInPage(ADMIN_EMAIL, async (page, origin) => {
        await page.navigate(registryUrl(origin.baseUrl, 'ideas'));
        await page.ready('ideas');
        const address = await page.evaluate<string>('location.href');
        await blank(page);
        await withHeldRequests(
            page, API_URL, holdsStreamThenRefresh(),
            async (hold) => {
                await page.navigate(address);
                await hold.answer(
                    await heldRequest(hold, 'notifications GET'),
                    HTTP_UNAUTHORIZED,
                );
                await hold.answer(
                    await heldRequest(
                        hold, 'refresh POST for the refused stream',
                    ),
                    HTTP_SERVICE_UNAVAILABLE,
                );
                await hold.release(await heldRequest(
                    hold,
                    'notifications GET of the reopen after the'
                        + ' failed open',
                ));
                await page.ready('ideas');
                await stays(page, PATHNAME, QUIET_MS);
                assertStrictEquals(
                    await page.evaluate<string>(PATHNAME),
                    new URL(address).pathname,
                    'where a failed refresh left the gated page',
                );
            },
        );
    });
});
