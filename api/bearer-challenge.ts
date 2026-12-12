import {
    HTTP_UNAUTHORIZED,
} from '../shared/http-errors.ts';

// The reason a request that holds no bearer is refused.
export const MISSING_BEARER_TOKEN = 'missing bearer token';

// Set here alone, so it stays out of RESPONSE_HEADERS: no
// replayed sample holds a 401.
const WWW_AUTHENTICATE_HEADER = 'www-authenticate';

// RFC 6750 §3 requires the scheme be followed by an
// auth-param: every challenge names the API's one
// protection space.
const BEARER_REALM_CHALLENGE = 'Bearer realm="api"';

// RFC 6750 §3.1: a request with no bearer gets no error
// information; any bearer refused gets invalid_token and
// nothing more, so the challenge never says why.
function bearerChallengeFor(reason: string): string {
    return reason === MISSING_BEARER_TOKEN
        ? BEARER_REALM_CHALLENGE
        : BEARER_REALM_CHALLENGE + ', error="invalid_token"';
}

// Wire body is the named class. The specific reason is
// logged only — never returned.
export function unauthorizedBearerResponse(
    reason: string,
): Response {
    console.warn('authentication failed', { reason });
    return Response.json(
        { error: 'invalid_token' },
        {
            status: HTTP_UNAUTHORIZED,
            headers: {
                [WWW_AUTHENTICATE_HEADER]:
                    bearerChallengeFor(reason),
            },
        },
    );
}
