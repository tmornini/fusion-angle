// The provider adapter: mail through Postmark's HTTPS API
// by platform fetch, with no SDK. Its endpoint, its key
// header, its body, and what its answers mean are here,
// and no word of Postmark's vocabulary goes past this
// file. FA_MAIL_API_KEY rides one header of each request
// and nothing else: nothing here logs, and no outcome
// holds the key, the address, the text, or a word of
// Postmark's answer, which can echo the address.

import type {
    MailMessage,
    MailOutcome,
    MailPurpose,
    MailSender,
} from '../api/mail.ts';
import {
    HTTP_INTERNAL_ERROR,
    HTTP_OK,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';

export const MAIL_ATTEMPTS = 3;
export const MAIL_ATTEMPT_TIMEOUT_MS = 10_000;
export const MAIL_BACKOFF_BASE_MS = 250;
export const MAIL_BACKOFF_CAP_MS = 2_000;

// Names the product to Postmark, and says nothing of its
// version or its host.
export const MAIL_USER_AGENT = 'fusion-angle';

// The vendor FA_MAIL_TRANSPORT names, as provider:postmark,
// and each reason names.
export const MAIL_VENDOR_NAME = 'postmark';

// Postmark's documented send endpoint.
export const MAIL_ENDPOINT = 'https://api.postmarkapp.com/email';

const JSON_MEDIA_TYPE = 'application/json';

// What one answer means. 'retry' is worth another attempt.
type Verdict = 'sent' | 'refused' | 'retry';

// The one header the key rides, as its whole value.
const KEY_HEADER = 'X-Postmark-Server-Token';

// Every request names its purpose's stream, so Postmark's
// default stream, which cannot be deleted, is sent nothing,
// and one stream paused stops one purpose alone.
function bodyOf(
    from: string,
    streams: Readonly<Record<MailPurpose, string>>,
    message: MailMessage,
): unknown {
    return {
        From: from,
        To: message.to,
        Subject: message.subject,
        TextBody: message.text,
        MessageStream: streams[message.purpose],
    };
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

// Past a 200: throttling and Postmark's own faults are
// worth another attempt; anything else, a redirect
// included, is a refusal no attempt changes.
function verdictOf(status: number, body: string): Verdict {
    if (status === HTTP_OK) {
        return jsonFieldOf(body, 'ErrorCode')
            === POSTMARK_ACCEPTED_ERROR_CODE
            ? 'sent'
            : 'refused';
    }
    return status === HTTP_TOO_MANY_REQUESTS
        || status >= HTTP_INTERNAL_ERROR
        ? 'retry'
        : 'refused';
}

// A header value as the request carries it: Headers trims
// HTTP whitespace from its ends, and what is left is
// printable ASCII, the alphabet Postmark writes its key
// in. Headers itself is no judge: it throws on a line break
// within a value, with the value in its message, and
// empties one that also ends in whitespace, without a word.
const HEADER_VALUE = /^[\t\n\r ]*[\x20-\x7e]*[\t\n\r ]*$/;

// Whether the header that carries `apiKey` holds it whole.
// Boot refuses a key that fails before it listens, so no
// send meets one.
export function isMailApiKeyHeaderable(apiKey: string): boolean {
    return HEADER_VALUE.test(apiKey);
}

// One exchange: Postmark's status and body, or the name of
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

// Postmark's HTTP API through platform fetch. Every
// attempt carries AbortSignal.timeout(attemptTimeoutMs);
// a retryable answer (timeout, network error, 429, 5xx)
// waits a full-jitter backoff capped at backoffCapMs. Any
// other answer short of success is 'refused', and attempts
// spent are 'unreachable'. Each reason is ours and names
// the vendor, the status or the fault, and the attempt
// count; none holds the address, the text, the key, or
// Postmark's words. A redirect is never followed, since
// the key would follow it. Each message leaves on the
// stream `streams` names for its purpose.
export function providerMailSender(input: {
    readonly apiKey: string;
    readonly from: string;
    readonly streams: Readonly<Record<MailPurpose, string>>;
    readonly endpoint: string;
    readonly attempts: number;
    readonly attemptTimeoutMs: number;
    readonly backoffCapMs: number;
    readonly fetch: typeof fetch;
    readonly sleep: (ms: number) => Promise<void>;
}): MailSender {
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
                    [KEY_HEADER]: input.apiKey,
                }),
                body: JSON.stringify(
                    bodyOf(input.from, input.streams, message),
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
                const verdict = verdictOf(answer.status, answer.body);
                if (verdict === 'sent') return { kind: 'sent' };
                if (verdict === 'refused') {
                    return {
                        kind: 'refused',
                        reason: MAIL_VENDOR_NAME
                            + ' refused the message: ' + at,
                    };
                }
                last = String(answer.status);
            }
            return {
                kind: 'unreachable',
                reason: MAIL_VENDOR_NAME + ' unreachable after '
                    + input.attempts + ' attempts: ' + last,
            };
        },
    };
}
