// What a test that listens for an unhandled rejection's
// report shares. On Deno 2.9, as measured, the runtime
// reports a rejection none handled from its event loop,
// later than a timer already due at that poll, so such a
// test ends its wait on the report, never on a timer.

// The bound on the report of a rejection none handled.
export const REJECTION_REPORT_WAIT_MS = 5_000;

// Longer than the 1 ms a timer of 0 ms waits before the
// event loop's poll runs it, as measured on Deno 2.9.
const STALL_MS = 2;

// A timer of 0 ms, set and then outwaited before the event
// loop first polls, so that poll runs it ahead of the
// report of a rejection none handled, the order a loaded
// worker gives at random. A wait that ends with a timer
// fails here on every run, on the runtime measured.
export function timerDueAtFirstPoll(): Promise<void> {
    const due = new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
    });
    const until = performance.now() + STALL_MS;
    while (performance.now() < until) {
        // outwait the timer
    }
    return due;
}
