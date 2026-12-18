// Auth-path throttle keyed by client: the network
// server/client-address.ts names a request's caller by.

export const AUTH_THROTTLE_LIMIT = 5;
export const AUTH_THROTTLE_WINDOW_MS = 60_000;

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
    // How many clients the table holds.
    readonly size: number;
};

export function createAuthThrottle(
    now: () => number,
): AuthThrottle {
    const hits = new Map<string, number[]>();
    // A hit counts while it is after its window's start. The
    // first request a window after the last sweep drops every
    // client with no hit that counts, so the table is walked
    // at most once a window, and while requests arrive a
    // client leaves at most a window after its last hit stops
    // counting.
    let sweptAt = now();
    return {
        get size() {
            return hits.size;
        },
        limited(client) {
            const at = now();
            const start = at - AUTH_THROTTLE_WINDOW_MS;
            if (sweptAt <= start) {
                for (const [key, times] of hits) {
                    if (times.every((hit) => hit <= start)) {
                        hits.delete(key);
                    }
                }
                sweptAt = at;
            }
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
