import {
    isAbortFault,
    latchPageLeaving,
} from '../error-helpers.ts';
import {
    subscribeEventListener,
} from '../../../client/event-listener.ts';

export function getQueryString(): string {
    return window.location.search;
}

export function putLocation(url: string): void {
    latchPageLeaving();
    window.location.href = url;
}

function isRootPage(url: string): boolean {
    return new URL(url).pathname === '/';
}

function rethrowUnlessAbort(fault: unknown): void {
    if (!isAbortFault(fault)) throw fault;
}

// The root page takes no part in view transitions: it
// links no stylesheet, so it never opts in. Every app
// page does (base.css), so a move into the root page
// opens a transition that cannot run there. Chrome
// carries it over, aborts it at the root page's first
// render, and rejects its `ready` there, where no script
// holds it and none need have run yet. So the page being
// left skips it. The skip rejects this page's `ready`
// with an AbortError, the skip's own doing; any other
// rejection stays unhandled.
export function skipViewTransitionsIntoRoot(): void {
    window.addEventListener('pageswap', (event) => {
        const transition = event.viewTransition;
        const activation = event.activation;
        if (transition === null || activation === null) return;
        const destination = activation.entry.url;
        if (destination === null || !isRootPage(destination)) {
            return;
        }
        void transition.ready.catch(rethrowUnlessAbort);
        transition.skipTransition();
    });
}

export function getHref(): string {
    return window.location.href;
}

// The address's fragment, `#` and all, or '' when it has none.
export function getFragment(): string {
    return window.location.hash;
}

// Hands `listener` the fragment each fragment change leaves
// in the address bar, as getFragment reads one, and answers
// the unsubscribe. A fragment navigation changes it, and so
// does Back or Forward between entries whose fragments
// differ; a rewrite by putAddress is neither, so it hands
// over nothing.
export function subscribeFragmentChanges(
    listener: (fragment: string) => void,
): () => void {
    return subscribeEventListener<HashChangeEvent>(
        window, 'hashchange',
        (event) => listener(new URL(event.newURL).hash),
    );
}

// Rewrites the address bar without a reload or a history
// entry.
export function putAddress(url: string): void {
    history.replaceState(history.state, '', url);
}
