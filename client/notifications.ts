import type { HttpStream } from './http-facade.ts';
import type { RequestContext } from './request-context.ts';

// The context identity's notification stream, answered at
// its response head: open, refused, or a session that has
// ended. Ending it is the caller's: nothing here navigates.
// An open stream's body is the caller's to read and to
// cancel; `signal` aborts the open and, after it, the body.
export function getNotifications(
    ctx: RequestContext,
    signal: AbortSignal,
): Promise<HttpStream> {
    return ctx.GETStream(
        'identities/' + ctx.identity.id + '/notifications',
        signal,
    );
}
