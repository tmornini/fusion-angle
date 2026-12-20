import { assertEquals, assertStrictEquals } from '@std/assert';
import {
    skipViewTransitionsIntoRoot,
    subscribeFragmentChanges,
} from '../web-app/app/adapters/location.ts';
import { withinDeadline } from './fixtures/notification-stream.ts';
import {
    REJECTION_REPORT_WAIT_MS,
    timerDueAtFirstPoll,
} from './fixtures/rejection-report.ts';

const ORIGIN = 'http://fusion-angle.test';
const ROOT_PAGE = ORIGIN + '/';
const APP_PAGE = ORIGIN + '/dashboard/index.html';

// What the browser hands a pageswap listener, as far as the
// adapter reads it.
type PageSwap = {
    readonly viewTransition: {
        readonly ready: Promise<undefined>;
        skipTransition(): void;
    } | null;
    readonly activation: {
        readonly entry: { readonly url: string | null };
    } | null;
};

// The rejection a browser gives a skipped transition's
// `ready`.
function skipAbort(): DOMException {
    return new DOMException(
        'Transition was skipped. skipTransition() called',
        'AbortError',
    );
}

// A view transition whose `ready` rejects with `fault` once
// the page skips it, as a browser's does, and the count of
// its skips.
function transitionRejecting(fault: unknown): {
    readonly transition: NonNullable<PageSwap['viewTransition']>;
    skips(): number;
} {
    const ready = Promise.withResolvers<undefined>();
    let skips = 0;
    return {
        transition: {
            ready: ready.promise,
            skipTransition(): void {
                skips += 1;
                ready.reject(fault);
            },
        },
        skips: () => skips,
    };
}

// Runs one body against a window that takes the adapter's
// pageswap listener, and returns every rejection the body
// left unhandled. The body's rejections are all made in
// microtasks, which have run once a timer has; the
// runtime, as measured on Deno 2.9, reports rejections
// none handled in the order they were made, and later
// than a timer already due. So the helper makes a
// rejection of its own once that timer has run, and when
// the listener takes it, it has taken every one the body
// made.
async function withPageSwap(
    body: (swap: (event: PageSwap) => void) => void,
): Promise<unknown[]> {
    const g = globalThis as Record<string, unknown>;
    const previousWindow = g.window;
    const listeners: ((event: PageSwap) => void)[] = [];
    g.window = {
        addEventListener(
            type: string,
            listener: (event: PageSwap) => void,
        ): void {
            if (type === 'pageswap') listeners.push(listener);
        },
    };
    const last = new Error('the page swap is over');
    const lastTaken = Promise.withResolvers<void>();
    const unhandled: unknown[] = [];
    const collect = (event: PromiseRejectionEvent): void => {
        event.preventDefault();
        if (event.reason === last) {
            lastTaken.resolve();
        } else {
            unhandled.push(event.reason);
        }
    };
    globalThis.addEventListener('unhandledrejection', collect);
    try {
        skipViewTransitionsIntoRoot();
        body((event) => {
            for (const listener of listeners) listener(event);
        });
        await timerDueAtFirstPoll();
        void Promise.reject(last);
        await withinDeadline(
            lastTaken.promise,
            "the helper's own rejection unreported",
            REJECTION_REPORT_WAIT_MS,
        );
    } finally {
        globalThis.removeEventListener(
            'unhandledrejection', collect,
        );
        g.window = previousWindow;
    }
    return unhandled;
}

Deno.test(
    'a move into the root page skips its view transition',
    async () => {
        const move = transitionRejecting(skipAbort());
        await withPageSwap((swap) => {
            swap({
                viewTransition: move.transition,
                activation: { entry: { url: ROOT_PAGE } },
            });
        });
        assertStrictEquals(move.skips(), 1);
    },
);

Deno.test(
    "the skip's own abort is no unhandled rejection",
    async () => {
        const move = transitionRejecting(skipAbort());
        const unhandled = await withPageSwap((swap) => {
            swap({
                viewTransition: move.transition,
                activation: { entry: { url: ROOT_PAGE } },
            });
        });
        assertEquals(unhandled, []);
    },
);

Deno.test(
    'another fault on the skipped transition still surfaces',
    async () => {
        const fault = new DOMException(
            'Transition was aborted because of invalid state',
            'InvalidStateError',
        );
        const move = transitionRejecting(fault);
        const unhandled = await withPageSwap((swap) => {
            swap({
                viewTransition: move.transition,
                activation: { entry: { url: ROOT_PAGE } },
            });
        });
        assertStrictEquals(unhandled.length, 1);
        assertStrictEquals(unhandled[0], fault);
    },
);

Deno.test(
    'a move to an app page keeps its view transition',
    async () => {
        const move = transitionRejecting(skipAbort());
        const unhandled = await withPageSwap((swap) => {
            swap({
                viewTransition: move.transition,
                activation: { entry: { url: APP_PAGE } },
            });
        });
        assertStrictEquals(move.skips(), 0);
        assertEquals(unhandled, []);
    },
);

Deno.test(
    'a move that names no destination keeps its view'
    + ' transition',
    async () => {
        const unnamed = transitionRejecting(skipAbort());
        const withheld = transitionRejecting(skipAbort());
        const unhandled = await withPageSwap((swap) => {
            swap({
                viewTransition: unnamed.transition,
                activation: null,
            });
            swap({
                viewTransition: withheld.transition,
                activation: { entry: { url: null } },
            });
        });
        assertStrictEquals(unnamed.skips(), 0);
        assertStrictEquals(withheld.skips(), 0);
        assertEquals(unhandled, []);
    },
);

Deno.test(
    'a move into the root page with no view transition'
    + ' raises nothing',
    async () => {
        const unhandled = await withPageSwap((swap) => {
            swap({
                viewTransition: null,
                activation: { entry: { url: ROOT_PAGE } },
            });
        });
        assertEquals(unhandled, []);
    },
);

// A fragment navigation to `url`, as the browser tells the
// window of one.
function hashChangeTo(url: string): Event {
    return Object.assign(new Event('hashchange'), {
        oldURL: APP_PAGE,
        newURL: url,
    });
}

Deno.test(
    'each fragment change hands over its fragment until'
    + ' unsubscribed',
    () => {
        const g = globalThis as Record<string, unknown>;
        const previousWindow = g.window;
        const shown = new EventTarget();
        g.window = shown;
        try {
            const heard: string[] = [];
            const unsubscribe = subscribeFragmentChanges(
                (fragment) => heard.push(fragment),
            );
            shown.dispatchEvent(
                hashChangeTo(APP_PAGE + '#sign-up=a.b.c'),
            );
            shown.dispatchEvent(hashChangeTo(APP_PAGE + '#'));
            shown.dispatchEvent(hashChangeTo(APP_PAGE + '#x'));
            unsubscribe();
            shown.dispatchEvent(hashChangeTo(APP_PAGE + '#y'));
            assertEquals(heard, ['#sign-up=a.b.c', '', '#x']);
        } finally {
            g.window = previousWindow;
        }
    },
);
