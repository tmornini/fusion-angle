// The mail seam: everything a door needs to send mail, and
// nothing of how mail is sent. No sender of any kind lives
// here, so no boot path imports a memory one, and a vendor's
// names stay in its adapter under server/.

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
}

// One counter a door, so no door spends another's. Each is
// keyed by what its door counts and nothing more: `forgot`
// by the normalized address, `invitation` by the path
// organization and the normalized address, `resend` by the
// invitation's membership name.
export interface MailCaps {
    readonly forgot: MailCounter;
    readonly invitation: MailCounter;
    readonly resend: MailCounter;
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
): readonly number[] {
    return stamps.filter(
        (stamp) => at - stamp <= MAIL_CAP_WINDOW_MS,
    );
}

function mailCounterOf(
    limit: number,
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
            const live = liveStamps(stamps, at);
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

    return {
        admits(key) {
            const at = now();
            const held = stampsByKey.get(key);
            const live = held === undefined
                ? []
                : liveStamps(held, at);
            if (live.length >= limit) return false;
            stampsByKey.delete(key);
            if (stampsByKey.size >= MAIL_COUNTER_MAX_KEYS) {
                makeRoom(at);
            }
            stampsByKey.set(key, [...live, at]);
            return true;
        },
    };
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
    return {
        sender: guardedSender(sender),
        publicOrigin,
        caps: {
            forgot: mailCounterOf(FORGOT_MAIL_LIMIT, now),
            invitation: mailCounterOf(INVITATION_MAIL_LIMIT, now),
            resend: mailCounterOf(RESEND_MAIL_LIMIT, now),
        },
        supervisor: supervisorOf(),
    };
}
