// The links a mail carries. Each is absolute, formed from
// the configured public origin and never from a request's
// Host. A link that holds a token is a live secret until
// the token is used or expires: it is never logged, whole
// or in part.

import type { MailMessage } from './mail.ts';
import { FORGOT_TICKET_LIFETIME_SECONDS } from
    './password-tickets.ts';

const SECONDS_PER_MINUTE = 60;
const SET_PASSWORD_PATH = '/auth/set-password.html';
const SIGN_IN_PATH = '/auth/';

// <origin>/auth/set-password.html#token=<token>[&name].
// The token rides the fragment, which a browser sends to no
// server. A token is base64url and needs no escaping.
// `&name` hints that the page should ask for a name; the
// server decides from the PII it reads.
export function setPasswordLinkOf(
    publicOrigin: string,
    token: string,
    nameBlank: boolean,
): string {
    return publicOrigin + SET_PASSWORD_PATH + '#token=' + token
        + (nameBlank ? '&name' : '');
}

// <origin>/auth/
export function signInLinkOf(publicOrigin: string): string {
    return publicOrigin + SIGN_IN_PATH;
}

// The mail forgot password sends: the link, how long it
// lives, and that nothing changes unless it is followed.
// It names no account and no name: the address is all the
// asker gave, and all the mail repeats.
export function forgotPasswordMessage(
    to: string,
    link: string,
): MailMessage {
    const minutes =
        FORGOT_TICKET_LIFETIME_SECONDS / SECONDS_PER_MINUTE;
    return {
        to,
        subject: 'Set your Fusion Angle password',
        text: 'Someone asked for a link to set the password of'
            + ' the Fusion Angle account at this address.\n'
            + '\n'
            + 'To set it, open this link within ' + minutes
            + ' minutes:\n'
            + '\n'
            + link + '\n'
            + '\n'
            + 'If you did not ask, ignore this mail. Nothing'
            + ' changes unless the link is followed.\n',
    };
}
