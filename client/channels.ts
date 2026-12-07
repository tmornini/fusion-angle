type Listener<T> = (value: T) => void;

export interface Channel<T> {
    send(value: T): void;
    subscribe(
        fn: Listener<T>,
    ): () => void;
}

export function createChannel<T>(
): Channel<T> {
    const subs = new Set<Listener<T>>();
    return {
        // Each subscriber in a `try` of its own, as the
        // server's bell rings each hearer: one that throws
        // is reported where an uncaught error goes, and
        // neither silences a later one nor fails the send,
        // whose sender has nothing to do with its fault.
        send(value: T): void {
            for (const fn of subs) {
                try {
                    fn(value);
                } catch (error) {
                    reportError(error);
                }
            }
        },
        subscribe(
            fn: Listener<T>,
        ): () => void {
            subs.add(fn);
            return () => {
                subs.delete(fn);
            };
        },
    };
}

export interface SubscriptionChannel {
    notify(): void;
    subscribe(
        fn: () => void,
    ): () => void;
}

// The notification stream's ring, one channel for the tab.
// The server rings a stream only for its own identity and
// organization and says nothing but "read again", so a
// ring is for every subscription channel alike.
const rings = createChannel<void>();

export function ringSubscriptionChannels(): void {
    rings.send();
}

export function createSubscriptionChannel(
): SubscriptionChannel {
    const channel = createChannel<void>();
    // Two inputs: this tab's own write, through notify(),
    // and the stream's ring, through which every write the
    // server rings reaches the tab, its own too (D11).
    rings.subscribe(() => {
        channel.send();
    });
    return {
        notify: () => {
            channel.send();
        },
        subscribe: (fn) =>
            channel.subscribe(fn),
    };
}

// One-shot subscription: the first event tears the
// subscription down, then runs fn. Serves the empty
// list pages (SV8b): an empty initial load wires no
// steady-state subscriber, so the first change bell
// re-runs init — which either wires the steady state
// (data now) or re-renders empty and re-arms. Teardown
// precedes fn, so the steady-state subscription fn
// wires never coexists with the one-shot. fn runs
// synchronously inside the bell; a throw or a rejection
// reaches onError — the caller decides what a failed
// re-init looks like, never the global handler's toast.
export function subscribeOnce(
    subscribe: (fn: () => void) => () => void,
    fn: () => void | Promise<void>,
    onError: (err: unknown) => void,
): void {
    const unsubscribe = subscribe(() => {
        unsubscribe();
        new Promise<void>((resolve) => {
            resolve(fn());
        }).catch(onError);
    });
}
