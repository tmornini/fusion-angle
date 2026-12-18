// The mail seam: everything a door needs to send mail, and
// nothing of how mail is sent. No sender of any kind lives
// here, so no boot path imports a memory one, and a vendor's
// names stay in its adapter under server/.

import { MS_PER_DAY } from '../shared/types.ts';

// What a mail is for, in our words. The adapter alone
// knows what its vendor makes of one.
export type MailPurpose =
    'sign-up' | 'invitation' | 'password-reset';

// Plain text, written in our code. `to` is an address and
// `text` holds a link that is a live secret until it is used
// or expires, so a message is never logged, whole or in part.
export type MailMessage = {
    readonly to: string;
    readonly purpose: MailPurpose;
    readonly subject: string;
    readonly text: string;
};

// `sent` means the transport took the message, not that it
// reached an inbox. `reason` is ours, formed in the sender;
// it never holds the address or the text.
export type MailOutcome =
    | { readonly kind: 'sent' }
    | { readonly kind: 'refused'; readonly reason: string }
    | { readonly kind: 'unreachable'; readonly reason: string };

// A sender answers an outcome for every failure it expects.
// One that throws has a defect, and nothing reads the throw
// as an outcome: it fails the work that sent, as any defect
// does. What it threw goes no further than mailOf's guard.
export interface MailSender {
    postMailMessage(message: MailMessage): Promise<MailOutcome>;
}

// Counts each request it admits under `key`; false, and
// nothing counted, once `limit` were admitted within the
// window. Bounded: see MAIL_COUNTER_MAX_KEYS.
export interface MailCounter {
    admits(key: string): boolean;
    // Whether admits(key) would say true; counts nothing.
    hasRoom(key: string): boolean;
    // Takes back the newest count `key` holds, so a place
    // held for an ask that came to nothing is free again; the
    // older stamps stay, and expire as they would have. Where
    // the key holds none, never counted, expired, or evicted,
    // it does nothing.
    giveBack(key: string): void;
}

// One counter a door, so no door spends another's. Each is
// keyed by what its door counts and nothing more: `forgot`
// by the normalized address, `invitation` by the path
// organization and the normalized address, `resend` by the
// invitation's membership name. `organization` and
// `youngOrganization` are keyed by the path organization and
// count invitations and Resends together, a day at a time;
// `youngTotal` is keyed by one key for all young
// organizations. `signUp` is keyed by the normalized
// address and `signUpTotal` by one key for all, a day at a
// time.
export interface MailCaps {
    readonly forgot: MailCounter;
    readonly invitation: MailCounter;
    readonly resend: MailCounter;
    readonly organization: MailCounter;
    readonly youngOrganization: MailCounter;
    readonly youngTotal: MailCounter;
    readonly signUp: MailCounter;
    readonly signUpTotal: MailCounter;
}

// Work that outlives its response. A failure is logged
// with the label and the request id, never with an
// address, and never swallowed silent.
export interface Supervisor {
    run(
        label: string,
        requestId: string,
        work: () => Promise<void>,
    ): void;
    // Resolves when every work run so far has settled.
    settled(): Promise<void>;
}

export interface Mail {
    // The sender mailOf was given, behind its guard.
    readonly sender: MailSender;
    // The origin a mailed link names: never the request's Host.
    readonly publicOrigin: string;
    readonly caps: MailCaps;
    readonly supervisor: Supervisor;
}

export const FORGOT_MAIL_LIMIT = 3;
export const INVITATION_MAIL_LIMIT = 5;
export const RESEND_MAIL_LIMIT = 3;
export const ORGANIZATION_MAIL_LIMIT = 50;
export const YOUNG_ORGANIZATION_MAIL_LIMIT = 20;
export const YOUNG_TOTAL_MAIL_LIMIT = 100;
export const SIGN_UP_MAIL_LIMIT = 3;
export const SIGN_UP_TOTAL_MAIL_LIMIT = 100;
export const MAIL_CAP_WINDOW_MS = 60 * 60 * 1000;
// The most keys one counter holds. A full counter evicts and
// never refuses a new key: refusing would let a flood of new
// keys turn a door off for everyone else.
export const MAIL_COUNTER_MAX_KEYS = 10_000;
// What a door that needs mail throws when its handler was
// built without one.
export const NO_MAIL = 'this handler holds no mail';
// All that a Mail's sender says when the sender it wraps
// threw.
export const MAIL_SENDER_THREW = 'the mail sender threw';

function liveStamps(
    stamps: readonly number[],
    at: number,
    windowMs: number,
): readonly number[] {
    return stamps.filter((stamp) => at - stamp <= windowMs);
}

export function mailCounterOf(
    limit: number,
    windowMs: number,
    now: () => number,
): MailCounter {
    // Each key's admitted stamps. An admitted key is deleted
    // and set again, so the map's first key is the least
    // recently admitted.
    const stampsByKey = new Map<string, readonly number[]>();

    // The map is full and the key asked for is new: drop
    // every expired stamp, and if no key emptied, the least
    // recently admitted key.
    function makeRoom(at: number): void {
        for (const [key, stamps] of stampsByKey) {
            const live = liveStamps(stamps, at, windowMs);
            if (live.length === 0) {
                stampsByKey.delete(key);
            } else {
                stampsByKey.set(key, live);
            }
        }
        if (stampsByKey.size < MAIL_COUNTER_MAX_KEYS) return;
        const stalest = stampsByKey.keys().next();
        if (!stalest.done) stampsByKey.delete(stalest.value);
    }

    function liveOf(key: string, at: number): readonly number[] {
        const held = stampsByKey.get(key);
        return held === undefined
            ? []
            : liveStamps(held, at, windowMs);
    }

    return {
        hasRoom(key) {
            return liveOf(key, now()).length < limit;
        },
        admits(key) {
            const at = now();
            const live = liveOf(key, at);
            if (live.length >= limit) return false;
            stampsByKey.delete(key);
            if (stampsByKey.size >= MAIL_COUNTER_MAX_KEYS) {
                makeRoom(at);
            }
            stampsByKey.set(key, [...live, at]);
            return true;
        },
        giveBack(key) {
            const live = liveOf(key, now());
            if (live.length === 0) return;
            stampsByKey.set(key, live.slice(0, -1));
        },
    };
}

export type MailAsk = {
    readonly counter: MailCounter;
    readonly key: string;
};

// One mail asked of several counters: the first with no
// room, and nothing counted; or undefined, and every one
// counted. It awaits nothing, so no other request's ask
// comes between the look and the count.
export function fullAsk(
    asks: readonly MailAsk[],
): MailAsk | undefined {
    const full = asks.find(
        ({ counter, key }) => !counter.hasRoom(key),
    );
    if (full === undefined) {
        for (const { counter, key } of asks) counter.admits(key);
    }
    return full;
}

// All that is kept of what was thrown: an error's name,
// never its message, which may hold an address or a link.
function thrownNameOf(thrown: unknown): string {
    return thrown instanceof Error ? thrown.name : typeof thrown;
}

// The one gate every send passes. An outcome passes as it
// is. A throw or a rejection is the sender's defect: it is
// never read as an outcome, and it is thrown on as an error
// of ours, MAIL_SENDER_THREW under the thrown error's name,
// with no cause. So whatever catches it may log it whole.
function guardedSender(sender: MailSender): MailSender {
    return {
        async postMailMessage(message) {
            try {
                return await sender.postMailMessage(message);
            } catch (thrown) {
                const failure = new Error(MAIL_SENDER_THREW);
                failure.name = thrownNameOf(thrown);
                throw failure;
            }
        },
    };
}

function supervisorOf(): Supervisor {
    const unsettled = new Set<Promise<void>>();
    return {
        run(label, requestId, work) {
            // Called from a then, so work that throws before
            // it returns a promise fails here too.
            const settling: Promise<void> = Promise.resolve()
                .then(work)
                .catch((thrown: unknown) => {
                    console.error('supervised work failed', {
                        label,
                        requestId,
                        error: thrownNameOf(thrown),
                    });
                })
                .finally(() => {
                    unsettled.delete(settling);
                });
            unsettled.add(settling);
        },
        async settled() {
            await Promise.all(unsettled);
        },
    };
}

// Fresh caps and a fresh supervisor around one sender;
// `now` is the caps' clock, passed by every caller. The
// Mail's sender is `sender` behind the guard.
export function mailOf(
    sender: MailSender,
    publicOrigin: string,
    now: () => number,
): Mail {
    const hourly = (limit: number) =>
        mailCounterOf(limit, MAIL_CAP_WINDOW_MS, now);
    const daily = (limit: number) =>
        mailCounterOf(limit, MS_PER_DAY, now);
    return {
        sender: guardedSender(sender),
        publicOrigin,
        caps: {
            forgot: hourly(FORGOT_MAIL_LIMIT),
            invitation: hourly(INVITATION_MAIL_LIMIT),
            resend: hourly(RESEND_MAIL_LIMIT),
            organization: daily(ORGANIZATION_MAIL_LIMIT),
            youngOrganization: daily(YOUNG_ORGANIZATION_MAIL_LIMIT),
            youngTotal: daily(YOUNG_TOTAL_MAIL_LIMIT),
            signUp: daily(SIGN_UP_MAIL_LIMIT),
            signUpTotal: daily(SIGN_UP_TOTAL_MAIL_LIMIT),
        },
        supervisor: supervisorOf(),
    };
}
