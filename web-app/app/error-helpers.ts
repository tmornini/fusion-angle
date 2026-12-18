import { log } from './logger.ts';
import { showToast } from './toast.ts';
import {
    HTTP_GONE,
    HTTP_NOT_FOUND,
    HTTP_PRECONDITION_FAILED,
    RequestError,
} from '../../shared/http-errors.ts';
import type {
    RequestContext,
} from '../../client/request-context.ts';

// A write refused because what it would replace is no longer
// the latest, whoever changed it. The server's own words name
// a header and a path.
const CHANGED = 'this changed since you opened it';

// The human-readable message of a thrown value: an Error's
// `message`, else the optional `fallback`, else String(value).
// The lone home of the `instanceof Error` extraction the web-app
// layer repeats. A sibling copy lives in api/ so neither imports
// across the boundary — the api tier stays standalone.
export function extractErrorMessage(
    err: unknown,
    fallback?: string,
): string {
    if (
        err instanceof RequestError
        && err.status === HTTP_PRECONDITION_FAILED
    ) return CHANGED;
    if (err instanceof Error) return err.message;
    return fallback ?? String(err);
}

// The words a refusal's answer carries as its `error`, or
// undefined where it carries none: no body, a body that is not
// JSON, or no `error` in it. The ask is the transport's
// (client/http-facade.ts), lenient, so it never throws.
export function refusalWordOf(err: RequestError): string | undefined {
    const error = err.response.query('body.error');
    return error.exists() ? error.toText() : undefined;
}

// Words the server says, said to a person as a sentence.
// They end with no stop of their own: one that did would
// read with two, and no server reason does today.
export function sentenceOf(words: string): string {
    return words.charAt(0).toUpperCase() + words.slice(1) + '.';
}

// The server's reason for a refusal, as a sentence, or
// undefined where it gives none, an empty `error` among them.
export function refusalSentenceOf(
    err: RequestError,
): string | undefined {
    const words = refusalWordOf(err);
    return words === undefined || words === ''
        ? undefined
        : sentenceOf(words);
}

// A read refused because what it reads is not there: never
// was, or was deleted. Reading it again finds the same.
export function readIsGone(err: unknown): boolean {
    return err instanceof RequestError
        && (err.status === HTTP_NOT_FOUND
            || err.status === HTTP_GONE);
}

// Navigation abort is teardown, not a fault. Name,
// not message: "Failed to fetch" is a live TypeError
// until pagehide latches.
export function isAbortFault(err: unknown): boolean {
    return typeof err === 'object'
        && err !== null
        && 'name' in err
        && err.name === 'AbortError';
}

const SKIPPED_TRANSITION =
    'Transition was aborted because of invalid state';

export function isSkippedViewTransition(
    err: unknown,
): boolean {
    if (typeof err === 'string') {
        return err.startsWith(SKIPPED_TRANSITION);
    }
    return typeof err === 'object'
        && err !== null
        && 'name' in err
        && err.name === 'InvalidStateError'
        && 'message' in err
        && typeof err.message === 'string'
        && err.message.startsWith(SKIPPED_TRANSITION);
}

export function shouldSurfaceFault(
    err: unknown,
    pageUnloading: boolean,
): boolean {
    if (pageUnloading) return false;
    if (isAbortFault(err)) return false;
    return !isSkippedViewTransition(err);
}

// One latch for the floor and for caught reportFault.
// Production boots once; tests pageshow in finally.
let pageUnloading = false;

// Our own navigation latches before pagehide: Safari
// cancels in-flight fetches as the navigation starts,
// rejecting them with a live TypeError('Load failed').
export function latchPageLeaving(): void {
    pageUnloading = true;
}

// One voice for a failed gesture: log the fault bound to the
// operation, then toast the gesture's name with the fault's
// message. `message` names the WHOLE gesture ('Failed to
// save member'), never just the first call inside it. A
// gesture whose outcome takes words of its own toasts them.
export function reportFault(
    ctx: RequestContext,
    message: string,
    err: unknown,
    words = `${message}: ${extractErrorMessage(err)}`,
): void {
    if (!shouldSurfaceFault(err, pageUnloading)) {
        return;
    }
    log.with(ctx.operationId)
        .error(message, undefined, err);
    showToast(words, 'error');
}

// The surfacing floor under every fault no caller handles:
// uncaught errors and unhandled rejections log AND toast, so a
// failed fire-and-forget handler degrades visibly instead of
// vanishing to the console while the UI proceeds. Aborted
// fetches, a skipped view transition, and pagehide
// teardown do not toast.
export function initErrorSurfacing(): void {
    window.addEventListener('pagehide', () => {
        pageUnloading = true;
    });
    window.addEventListener('pageshow', () => {
        pageUnloading = false;
    });
    window.addEventListener('error', (event) => {
        const fault = event.error ?? event.message;
        if (!shouldSurfaceFault(fault, pageUnloading)) {
            return;
        }
        log.error('uncaught error', 'core', fault);
        showToast(extractErrorMessage(fault), 'error');
    });
    window.addEventListener(
        'unhandledrejection',
        (event) => {
            if (!shouldSurfaceFault(
                event.reason, pageUnloading,
            )) {
                return;
            }
            log.error(
                'unhandled rejection', 'core',
                event.reason,
            );
            showToast(
                extractErrorMessage(event.reason),
                'error',
            );
        },
    );
}
