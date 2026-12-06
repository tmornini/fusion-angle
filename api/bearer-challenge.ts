import {
    HTTP_UNAUTHORIZED,
} from '../shared/http-errors.ts';

// Wire body is the named class. The specific reason is
// logged only — never returned.
export function unauthorizedBearerResponse(
    reason: string,
): Response {
    console.warn('authentication failed', { reason });
    return Response.json(
        { error: 'invalid_token' },
        { status: HTTP_UNAUTHORIZED },
    );
}
