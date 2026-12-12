import {
    createNotificationKeeper,
    type Bound,
    type KeeperHands,
    type NotificationKeeper,
} from '../../client/notification-keeper.ts';
import type { HttpStream } from '../../client/http-facade.ts';
import { getNotifications } from '../../client/notifications.ts';
import { ringSubscriptionChannels } from '../../client/channels.ts';
import { getClient, sessionContext } from './client.ts';
import { getPageName } from './navigation.ts';
import { PAGE_REGISTRY, pageAuthMode } from './page-registry.ts';
import { redirectToLogin } from './auth-redirect.ts';
import { showToast } from './toast.ts';
import { log } from './logger.ts';

// The page's live updates: the tab holds one notification
// stream while it is shown, through one keeper, and the
// keeper rings the page's channels when the stream says
// "read again". Boot starts it once a signed-in session's
// token is settled, an organization exchange hands it over
// to the new token, and logout ends it.

// How long boot, or an exchange, waits for a stream's head
// before it reads on without one.
export const NOTIFICATION_HEAD_TIMEOUT_MS = 5_000;

const STOPPED_COPY = 'Live updates have stopped.'
    + ' Reload the page to resume them.';
const UNAVAILABLE_COPY =
    'Live updates are not available to this session.';

const LOG_CONTEXT = 'live-updates';

// The tab's live updates. `unstarted` until boot settles its
// session; then `held` by one keeper where the page opens a
// stream, or `none` where it opens none; `ended` by logout,
// or by a stop that is final for the page.
type Live =
    | { readonly kind: 'unstarted' }
    | { readonly kind: 'none' }
    | {
        readonly kind: 'held';
        readonly keeper: NotificationKeeper;
        readonly unbind: () => void;
    }
    | { readonly kind: 'ended' };

let live: Live = { kind: 'unstarted' };

function documentHidden(): boolean {
    return document.visibilityState === 'hidden';
}

// Who opens a stream: a signed-in session, on a page that
// requires one or that renders the sidebar. The auth,
// landing, and not-found pages open none.
function pageOpensStream(): boolean {
    const page = getPageName();
    const entry = PAGE_REGISTRY[page];
    if (entry === undefined) {
        throw new Error('live updates on an unregistered page');
    }
    return getClient().sessionIsAuthenticated()
        && (entry.requiresAuth !== false
            || entry.layout === 'sidebar');
}

// The stream, opened under the session's current token, so
// a hand-over opens under the token the exchange put. A
// rejection is reported here, where its reason is known,
// and handed on for the keeper to count; the keeper's own
// abort is no failure and says nothing.
async function openStream(
    signal: AbortSignal,
): Promise<HttpStream> {
    try {
        return await getNotifications(sessionContext(), signal);
    } catch (error) {
        if (!signal.aborted) {
            log.warn(
                'notification stream open failed',
                LOG_CONTEXT,
                error,
            );
        }
        throw error;
    }
}

// Each wait owns its timer: the keeper waits on a ring's
// fold beside a reopen's backoff.
function wait(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        if (signal.aborted) {
            resolve();
            return;
        }
        const abandon = (): void => {
            clearTimeout(timer);
            resolve();
        };
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', abandon);
            resolve();
        }, ms);
        signal.addEventListener('abort', abandon, { once: true });
    });
}

// Aborts at `ms`, unless released first: a bound released
// never fires.
function bound(ms: number): Bound {
    const controller = new AbortController();
    let released = false;
    const timer = setTimeout(() => {
        if (!released) {
            controller.abort();
        }
    }, ms);
    return {
        signal: controller.signal,
        release: () => {
            released = true;
            clearTimeout(timer);
        },
    };
}

// What a stopped keeper tells the page. Three failed opens
// leave the keeper able to start afresh when the tab is
// shown again. A refusal, or the session's end, is final for
// the page: the keeper is ended first, so being shown opens
// nothing and no ring it owed starts a read under a session
// that has ended. A gated page then ends the session through
// sign-in, carrying itself as the return; a public page
// never navigates, and says live updates are unavailable.
function stopped(
    why: Parameters<KeeperHands['stopped']>[0],
): void {
    if (why === 'failed') {
        showToast(STOPPED_COPY, 'warning');
        return;
    }
    endLiveUpdates();
    if (why === 'session-ended'
        && pageAuthMode(getPageName()) === 'gated') {
        redirectToLogin();
        return;
    }
    log.error('live updates unavailable', LOG_CONTEXT, { why });
    showToast(UNAVAILABLE_COPY, 'warning');
}

const HANDS: KeeperHands = {
    open: openStream,
    hidden: documentHidden,
    ring: ringSubscriptionChannels,
    wait,
    bound,
    random: Math.random,
    stopped,
};

// The targets a tab's visibility is heard on: the page's
// own document and window, or a pin's.
export interface PageTargets {
    readonly document: EventTarget & {
        readonly visibilityState: DocumentVisibilityState;
    };
    readonly window: EventTarget;
}

// Hidden closes the stream and shown opens it, ringing for
// what the gap missed. A page going away hides as hiding
// does, and one the back-forward cache restores is shown,
// as its `persisted` pageshow says, whether or not a
// visibilitychange says so too. Only a page hidden since
// it was last shown opens, so a restore that says both
// opens once; a load's pageshow is not `persisted`, and
// boot opens for it. Returns what unbinds all three.
export function bindVisibility(
    keeper: Pick<NotificationKeeper, 'open' | 'hide'>,
    page: PageTargets,
): () => void {
    const hidden = (): boolean =>
        page.document.visibilityState === 'hidden';
    let shown = !hidden();
    const hide = (): void => {
        shown = false;
        keeper.hide();
    };
    const show = (): void => {
        if (shown || hidden()) return;
        shown = true;
        // Its outcome is the keeper's to act on; an open
        // never rejects.
        void keeper.open('shown');
    };
    const onVisibility = (): void => {
        if (hidden()) {
            hide();
            return;
        }
        show();
    };
    const onPageShow = (event: Event): void => {
        if ((event as PageTransitionEvent).persisted) {
            show();
        }
    };
    page.document.addEventListener('visibilitychange', onVisibility);
    page.window.addEventListener('pagehide', hide);
    page.window.addEventListener('pageshow', onPageShow);
    return () => {
        page.document.removeEventListener(
            'visibilitychange', onVisibility,
        );
        page.window.removeEventListener('pagehide', hide);
        page.window.removeEventListener('pageshow', onPageShow);
    };
}

// Start the tab's live updates, once, after boot has put a
// session's token and before it reads under it. Where the
// page opens a stream and is shown, it resolves at the
// stream's head, a refusal, or the bound, so the page's
// first reads follow the stream's open.
export async function startLiveUpdates(): Promise<void> {
    if (live.kind !== 'unstarted') {
        throw new Error('live updates start once a tab');
    }
    if (!pageOpensStream()) {
        live = { kind: 'none' };
        return;
    }
    const keeper = createNotificationKeeper(
        HANDS, NOTIFICATION_HEAD_TIMEOUT_MS,
    );
    live = {
        kind: 'held',
        keeper,
        unbind: bindVisibility(keeper, { document, window }),
    };
    if (!documentHidden()) {
        await keeper.open('boot');
    }
}

// Hand the stream over to the token an exchange has just
// put: resolves at the second stream's head, so no read
// under that token goes before it. With no keeper it opens
// nothing.
export async function handOverLiveUpdates(): Promise<void> {
    if (live.kind !== 'held') return;
    await live.keeper.handOver();
}

// Close the stream for good, and stop hearing the page's
// visibility.
export function endLiveUpdates(): void {
    const held = live;
    if (held.kind !== 'held') return;
    live = { kind: 'ended' };
    held.unbind();
    held.keeper.end();
}
