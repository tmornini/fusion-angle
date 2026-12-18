import type { DbAdapter } from './db.ts';
import { fullAsk, type Mail, type MailOutcome } from './mail.ts';
import {
    ADDRESS_REQUEST_REFUSED,
    requestedAddressOf,
    TOO_MANY_REQUESTS,
} from './forgot-password.ts';
import {
    addressStandingOf,
    mintSignUpToken,
} from './sign-up-links.ts';
import {
    accountExistsMessage,
    forgotLinkOf,
    signInLinkOf,
    signUpLinkOf,
    signUpMessage,
} from './mail-messages.ts';
import {
    errorJson,
    HTTP_ACCEPTED,
    HTTP_BAD_REQUEST,
    HTTP_SERVICE_UNAVAILABLE,
    HTTP_TOO_MANY_REQUESTS,
} from '../shared/http-errors.ts';

// Sign-up: POST authentication/sign-ups/ { email }. Anyone
// may ask, so the answer must say nothing: a well-formed
// request is answered 202 {} before anything is read, and
// the work that mails runs after it, supervised. Only the
// caller's own input, or a shared total, can be refused: a
// malformed body (400, forgot password's words), an address
// asked for three times in 24 hours (429, whether or not it
// has an account), or every ask sign-up takes in 24 hours
// taken (503, whatever the address). The two counters are asked
// together, so a refusal spends neither.
//
// The work, after the answer: read what the address is to
// sign-up, and send exactly one mail. An address free or
// unclaimed gets a sign-up link; one with an account gets
// the notice, with the sign-in and forgot-password links
// and no token. Neither writes a row. Its outcome is logged
// with the request id, which mail went, and the sender's
// outcome. No log line, error, or outcome holds the address,
// the token, or the link: the one place a link exists is the
// message handed to the sender.

// One counter for every sign-up mail: one key.
const EVERY_ADDRESS = 'every address';

// The refusal once every ask sign-up takes in 24 hours is
// taken, and the warning it logs, with the request id alone.
const SIGN_UP_UNAVAILABLE = 'sign-up is unavailable, try again later';
const SIGN_UP_CAP_LOGGED = 'sign-up mail cap reached';

// The supervisor's label for the work, and the line it logs:
// one text.
const SIGN_UP_REQUEST = 'sign-up request';

// What the work came to: which mail it sent, and the
// sender's outcome for it.
type SignUpMailOutcome = {
    readonly mailed: 'link' | 'notice';
    readonly outcome: MailOutcome['kind'];
};

// The door. Validates the body (400), asks the address's
// counter and sign-up's total together (429, 503), schedules
// the work, and answers 202 {}. It awaits nothing, so it
// reads nothing before it answers.
export function receiveSignUpRequest(
    adapter: DbAdapter,
    mail: Mail,
    body: Record<string, unknown>,
    request: {
        readonly requestAt: string;
        readonly requestId: string;
    },
): Response {
    const address = requestedAddressOf(body);
    if (address === undefined) {
        return errorJson(
            ADDRESS_REQUEST_REFUSED, HTTP_BAD_REQUEST,
        );
    }
    const { signUp, signUpTotal } = mail.caps;
    const full = fullAsk([
        { counter: signUp, key: address },
        { counter: signUpTotal, key: EVERY_ADDRESS },
    ]);
    if (full?.counter === signUp) {
        return errorJson(
            TOO_MANY_REQUESTS, HTTP_TOO_MANY_REQUESTS,
        );
    }
    if (full !== undefined) {
        console.warn(SIGN_UP_CAP_LOGGED, {
            requestId: request.requestId,
        });
        return errorJson(
            SIGN_UP_UNAVAILABLE, HTTP_SERVICE_UNAVAILABLE,
        );
    }
    mail.supervisor.run(
        SIGN_UP_REQUEST, request.requestId,
        async () => {
            console.info(SIGN_UP_REQUEST, {
                requestId: request.requestId,
                ...await signUpMailOutcome(
                    adapter, mail, address, request.requestAt,
                ),
            });
        },
    );
    return Response.json({}, { status: HTTP_ACCEPTED });
}

// Reads what the address is to sign-up and sends it one
// mail: the notice, with the sign-in and forgot-password
// links and no token, where it has an account; else a link
// whose token names it. Answers which mail went and the
// sender's outcome. The address is the door's normalized
// one, which a link may name (requestedAddressOf), and the
// text an account holds, since sign-in matches it exactly.
async function signUpMailOutcome(
    adapter: DbAdapter,
    mail: Mail,
    address: string,
    requestAt: string,
): Promise<SignUpMailOutcome> {
    const standing = await addressStandingOf(adapter, address);
    if (standing.kind === 'account') {
        const sent = await mail.sender.postMailMessage(
            accountExistsMessage(
                address,
                signInLinkOf(mail.publicOrigin),
                forgotLinkOf(mail.publicOrigin),
            ),
        );
        return { mailed: 'notice', outcome: sent.kind };
    }
    const token = await mintSignUpToken(address, requestAt);
    const sent = await mail.sender.postMailMessage(signUpMessage(
        address, signUpLinkOf(mail.publicOrigin, token),
    ));
    return { mailed: 'link', outcome: sent.kind };
}
