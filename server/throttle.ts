// Auth-path throttle keyed by client: the network
// server/client-address.ts names a request's caller by. And
// sign-up's day, kept by the client's network and its site.

import { fullAsk, mailCounterOf } from '../api/mail.ts';
import { pathSegmentsOf } from '../api/path-segments.ts';
import { SIGN_UPS_ROUTE } from '../api/request-auth.ts';
import { MS_PER_DAY } from '../shared/types.ts';
import type { ClientNetwork } from './client-address.ts';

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
            || segments[1] === 'password-tickets'
            || segments[1] === 'sign-ups');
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

// How many sign-ups one client's network, and one site, may
// ask for in a day.
export const SIGN_UP_CLIENT_LIMIT = 10;
export const SIGN_UP_SITE_LIMIT = 30;

// Whether the API's router takes `pathname` to sign-up's
// door: judged as the router judges it, so every spelling
// that reaches the door is counted and no other is.
export function isSignUpPath(pathname: string): boolean {
    return pathSegmentsOf(pathname).join('/') === SIGN_UPS_ROUTE;
}

// What one client may ask of sign-up in a day, by its
// network and by its site. An ask reserves its place in both
// before the API sees it, in one step with no wait between the
// look and the count, so asks in flight together never pass
// a limit; and the place is given back unless the ask is
// answered 202, so a refusal spends nothing.
export type SignUpLimits = {
    // True, and the ask counted in both; or false, and
    // counted in neither, when either has no room.
    reserve(client: ClientNetwork): boolean;
    // Frees the place a reservation took in both.
    giveBack(client: ClientNetwork): void;
};

// Two day counters, each bounded as mailCounterOf bounds one.
export function signUpLimitsOf(now: () => number): SignUpLimits {
    const networks = mailCounterOf(
        SIGN_UP_CLIENT_LIMIT, MS_PER_DAY, now,
    );
    const sites = mailCounterOf(SIGN_UP_SITE_LIMIT, MS_PER_DAY, now);
    return {
        reserve(client) {
            return fullAsk([
                { counter: networks, key: client.network },
                { counter: sites, key: client.site },
            ]) === undefined;
        },
        giveBack(client) {
            networks.giveBack(client.network);
            sites.giveBack(client.site);
        },
    };
}
