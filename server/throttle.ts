// Auth-path throttle keyed by client: the network
// server/client-address.ts names a request's caller by.

const AUTH_THROTTLE_LIMIT = 5;
const AUTH_THROTTLE_WINDOW_MS = 60_000;

// Any route under authentication/, throttled or not.
export function isAuthenticationPath(pathname: string): boolean {
    return pathname.split('/').filter(Boolean)[0]
        === 'authentication';
}

export function isAuthThrottlePath(pathname: string): boolean {
    const segments = pathname.split('/').filter(Boolean);
    return segments.length === 2
        && segments[0] === 'authentication'
        && (segments[1] === 'token'
            || segments[1] === 'authorize'
            || segments[1] === 'password-tickets');
}

export function isAuthTokenPath(pathname: string): boolean {
    const segments = pathname.split('/').filter(Boolean);
    return segments.length === 2
        && segments[0] === 'authentication'
        && segments[1] === 'token';
}

export type AuthThrottle = {
    limited(client: string): boolean;
};

export function createAuthThrottle(
    now: () => number,
): AuthThrottle {
    const hits = new Map<string, number[]>();
    return {
        limited(client) {
            const at = now();
            const start = at - AUTH_THROTTLE_WINDOW_MS;
            const prior = hits.get(client) ?? [];
            const recent = prior.filter((hit) => hit > start);
            if (recent.length >= AUTH_THROTTLE_LIMIT) {
                hits.set(client, recent);
                return true;
            }
            recent.push(at);
            hits.set(client, recent);
            return false;
        },
    };
}
