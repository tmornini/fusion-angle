// The provider adapter: mail through a vendor's HTTPS API by
// platform fetch, with no SDK. Each vendor the adapter knows
// is one entry here, with its endpoint, its key header, its
// body, and what its answers mean, and no vendor's name or
// vocabulary goes past this file. FA_MAIL_API_KEY rides one
// header of each request and nothing else: nothing here
// logs, and no outcome holds the key, the address, the text,
// or a word of the vendor's answer, which can echo the
// address.

import type {
    MailMessage,
    MailOutcome,
    MailSender,
} from '../api/mail.ts';
import {
    HTTP_ACCEPTED,
    HTTP_CONFLICT,
    HTTP_INTERNAL_ERROR,
    HTTP_OK,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';
import { generateIdentifier } from '../shared/identifier.ts';

export const MAIL_ATTEMPTS = 3;
export const MAIL_ATTEMPT_TIMEOUT_MS = 10_000;
export const MAIL_BACKOFF_BASE_MS = 250;
export const MAIL_BACKOFF_CAP_MS = 2_000;

// Names the product to the vendor, which may refuse a
// request that names nothing (Resend does), and says
// nothing of its version or its host.
export const MAIL_USER_AGENT = 'fusion-angle';

// The vendors FA_MAIL_TRANSPORT may name, as
// provider:<vendor>.
export const MAIL_VENDOR_NAMES = [
    'postmark',
    'resend',
    'sendgrid',
    'sendgrid-eu',
] as const;

export type MailVendorName = typeof MAIL_VENDOR_NAMES[number];

const VENDOR_NAME_SET: ReadonlySet<string> = new Set(
    MAIL_VENDOR_NAMES,
);

export function isMailVendorName(
    value: string,
): value is MailVendorName {
    return VENDOR_NAME_SET.has(value);
}

// Each vendor's documented send endpoint.
export const MAIL_VENDOR_ENDPOINTS: Readonly<
    Record<MailVendorName, string>
> = {
    'postmark': 'https://api.postmarkapp.com/email',
    'resend': 'https://api.resend.com/emails',
    'sendgrid': 'https://api.sendgrid.com/v3/mail/send',
    'sendgrid-eu': 'https://api.eu.sendgrid.com/v3/mail/send',
};

const JSON_MEDIA_TYPE = 'application/json';

// What one answer means. 'retry' is worth another attempt.
// 'spent' is a sending quota the vendor says is used up,
// which no backoff clears, so no attempt follows it.
type Verdict = 'sent' | 'refused' | 'retry' | 'spent';

type HeaderValues = Record<string, string>;

interface MailVendor {
    // The header the key rides, and its value.
    readonly keyHeaderOf: (apiKey: string) => HeaderValues;
    // The header formed once per message, if any, the same on
    // each attempt of it.
    readonly messageHeaderOf: () => HeaderValues;
    readonly bodyOf: (
        from: string,
        message: MailMessage,
    ) => unknown;
    readonly verdictOf: (status: number, body: string) => Verdict;
}

// Past each vendor's own success: throttling and the
// vendor's own faults are worth another attempt; anything
// else, a redirect included, is a refusal no attempt
// changes.
function commonVerdictOf(status: number): Verdict {
    return status === HTTP_TOO_MANY_REQUESTS
        || status >= HTTP_INTERNAL_ERROR
        ? 'retry'
        : 'refused';
}

// The one field an answer is read for, when the body is a
// JSON object; nothing else of it is kept.
function jsonFieldOf(body: string, field: string): unknown {
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch (error) {
        if (error instanceof SyntaxError) return undefined;
        throw error;
    }
    return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)[field]
        : undefined;
}

// Postmark answers 200 for some refusals and says so in
// ErrorCode: only ErrorCode 0 is a message taken.
const POSTMARK_ACCEPTED_ERROR_CODE = 0;

const postmark: MailVendor = {
    keyHeaderOf: (apiKey) => ({
        'X-Postmark-Server-Token': apiKey,
    }),
    messageHeaderOf: () => ({}),
    // MessageStream is left out: it defaults to the
    // transactional stream.
    bodyOf: (from, message) => ({
        From: from,
        To: message.to,
        Subject: message.subject,
        TextBody: message.text,
    }),
    verdictOf: (status, body) => {
        if (status !== HTTP_OK) return commonVerdictOf(status);
        return jsonFieldOf(body, 'ErrorCode')
            === POSTMARK_ACCEPTED_ERROR_CODE
            ? 'sent'
            : 'refused';
    },
};

// Resend's error names that its 409 and 429 turn on.
const RESEND_CONCURRENT = 'concurrent_idempotent_requests';
const RESEND_SPENT_QUOTAS: ReadonlySet<unknown> = new Set([
    'daily_quota_exceeded',
    'monthly_quota_exceeded',
]);

// One Idempotency-Key per message, so Resend sends a message
// once however many of its attempts arrive: a retry after a
// timeout delivers nothing twice.
const resend: MailVendor = {
    keyHeaderOf: (apiKey) => ({
        'Authorization': 'Bearer ' + apiKey,
    }),
    messageHeaderOf: () => ({
        'Idempotency-Key': generateIdentifier(),
    }),
    bodyOf: (from, message) => ({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
    }),
    verdictOf: (status, body) => {
        if (status === HTTP_OK) return 'sent';
        const name = jsonFieldOf(body, 'name');
        if (status === HTTP_CONFLICT) {
            return name === RESEND_CONCURRENT ? 'retry' : 'refused';
        }
        if (status === HTTP_TOO_MANY_REQUESTS
            && RESEND_SPENT_QUOTAS.has(name)) {
            return 'spent';
        }
        return commonVerdictOf(status);
    },
};

// SendGrid's EU region speaks the same API at its own
// endpoint.
const sendgrid: MailVendor = {
    keyHeaderOf: (apiKey) => ({
        'Authorization': 'Bearer ' + apiKey,
    }),
    messageHeaderOf: () => ({}),
    bodyOf: (from, message) => ({
        personalizations: [{ to: [{ email: message.to }] }],
        from: { email: from },
        subject: message.subject,
        content: [{ type: 'text/plain', value: message.text }],
    }),
    verdictOf: (status) => status === HTTP_ACCEPTED
        ? 'sent'
        : commonVerdictOf(status),
};

const VENDORS: Readonly<Record<MailVendorName, MailVendor>> = {
    'postmark': postmark,
    'resend': resend,
    'sendgrid': sendgrid,
    'sendgrid-eu': sendgrid,
};

// A header value as the request carries it: Headers trims
// HTTP whitespace from its ends, and what is left is
// printable ASCII, the alphabet every vendor writes its key
// in. Headers itself is no judge: it throws on a line break
// within a value, with the value in its message, and
// empties one that also ends in whitespace, without a word.
const HEADER_VALUE = /^[\t\n\r ]*[\x20-\x7e]*[\t\n\r ]*$/;

// Whether every header that carries `apiKey` to `vendor`
// holds it whole. Boot refuses a key that fails before it
// listens, so no send meets one.
export function isMailApiKeyHeaderable(
    vendor: MailVendorName,
    apiKey: string,
): boolean {
    return Object.values(VENDORS[vendor].keyHeaderOf(apiKey))
        .every((value) => HEADER_VALUE.test(value));
}

// One exchange: the vendor's status and body, or the name of
// the fault that ended it (a timeout, a refused connection),
// never its message, which may name the host.
type Answer =
    | { readonly status: number; readonly body: string }
    | { readonly fault: string };

async function answerOf(
    fetcher: typeof fetch,
    endpoint: string,
    init: RequestInit,
    timeoutMs: number,
): Promise<Answer> {
    // The bound covers the body as well as the headers, and
    // the body is read whole, so no answer is left open.
    const signal = AbortSignal.timeout(timeoutMs);
    try {
        const response = await fetcher(
            endpoint, { ...init, signal },
        );
        return {
            status: response.status,
            body: await response.text(),
        };
    } catch (fault) {
        return {
            fault: fault instanceof Error
                ? fault.name
                : typeof fault,
        };
    }
}

// Full jitter: anywhere from nothing to the doubling bound,
// capped.
function backoffOf(retry: number, capMs: number): number {
    return Math.floor(Math.random() * Math.min(
        capMs, MAIL_BACKOFF_BASE_MS * 2 ** (retry - 1),
    ));
}

// The vendor's HTTP API through platform fetch. Every
// attempt carries AbortSignal.timeout(attemptTimeoutMs);
// a retryable answer (timeout, network error, 429, 5xx, and
// a vendor's own transient answer) waits a full-jitter
// backoff capped at backoffCapMs. Any other answer short of
// success is 'refused'; a spent sending quota, which no
// backoff clears, is 'unreachable' at once, and attempts
// spent are 'unreachable'. Each reason is ours and names the vendor,
// the status or the fault, and the attempt count; none
// holds the address, the text, the key, or the vendor's
// words. A redirect is never followed, since the key would
// follow it.
export function providerMailSender(input: {
    readonly vendor: MailVendorName;
    readonly apiKey: string;
    readonly from: string;
    readonly endpoint: string;
    readonly attempts: number;
    readonly attemptTimeoutMs: number;
    readonly backoffCapMs: number;
    readonly fetch: typeof fetch;
    readonly sleep: (ms: number) => Promise<void>;
}): MailSender {
    const vendor = VENDORS[input.vendor];
    return {
        async postMailMessage(message): Promise<MailOutcome> {
            // Formed before any attempt, so a key no header can
            // hold, which boot refuses, is a defect thrown
            // here, never a retry.
            const init: RequestInit = {
                method: 'POST',
                headers: new Headers({
                    'Content-Type': JSON_MEDIA_TYPE,
                    'Accept': JSON_MEDIA_TYPE,
                    'User-Agent': MAIL_USER_AGENT,
                    ...vendor.keyHeaderOf(input.apiKey),
                    ...vendor.messageHeaderOf(),
                }),
                body: JSON.stringify(
                    vendor.bodyOf(input.from, message),
                ),
                redirect: 'manual',
            };
            let last = '';
            const { attempts } = input;
            for (let attempt = 1; attempt <= attempts; attempt++) {
                if (attempt > 1) {
                    await input.sleep(
                        backoffOf(attempt - 1, input.backoffCapMs),
                    );
                }
                const answer = await answerOf(
                    input.fetch,
                    input.endpoint,
                    init,
                    input.attemptTimeoutMs,
                );
                if ('fault' in answer) {
                    last = answer.fault;
                    continue;
                }
                const at = answer.status + ' on attempt ' + attempt
                    + ' of ' + input.attempts;
                const verdict = vendor.verdictOf(
                    answer.status, answer.body,
                );
                if (verdict === 'sent') return { kind: 'sent' };
                if (verdict === 'refused') {
                    return {
                        kind: 'refused',
                        reason: input.vendor
                            + ' refused the message: ' + at,
                    };
                }
                if (verdict === 'spent') {
                    return {
                        kind: 'unreachable',
                        reason: input.vendor + ' answered ' + at
                            + ': its sending quota is spent',
                    };
                }
                last = String(answer.status);
            }
            return {
                kind: 'unreachable',
                reason: input.vendor + ' unreachable after '
                    + input.attempts + ' attempts: ' + last,
            };
        },
    };
}
