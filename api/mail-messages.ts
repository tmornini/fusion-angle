// The links a mail carries. Each is absolute, formed from
// the configured public origin and never from a request's
// Host. A link that holds a token is a live secret until
// the token is used or expires: it is never logged, whole
// or in part.

import { SECONDS_PER_HOUR } from '../shared/types.ts';
import type { MailMessage } from './mail.ts';
import { SIGN_UP_LINK_LIFETIME_SECONDS } from './sign-up-links.ts';
import { FORGOT_TICKET_LIFETIME_SECONDS } from
    './password-tickets.ts';

const SECONDS_PER_MINUTE = 60;
const SET_PASSWORD_PATH = '/auth/set-password.html';
const SIGN_IN_PATH = '/auth/';
const FORGOT_PATH = '/auth/?mode=forgot';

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
        purpose: 'password-reset',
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

// Both invitation mails open alike. They name no
// organization and no inviter: the address is all the
// organization admin gave, and all a mail repeats.
const INVITATION_SUBJECT =
    'You are invited to an organization on Fusion Angle';
const INVITATION_OPENING =
    'An organization on Fusion Angle has invited this address'
    + ' to join it.\n';

// The mail an invitation sends a person who has no password
// to sign in with: a link that sets one, after which the
// person answers the invitation. The link's ticket expires
// with the invitation.
export function invitationMessage(
    to: string,
    link: string,
): MailMessage {
    return {
        to,
        purpose: 'invitation',
        subject: INVITATION_SUBJECT,
        text: INVITATION_OPENING
            + '\n'
            + 'To answer, first set a password by opening this'
            + ' link:\n'
            + '\n'
            + link + '\n'
            + '\n'
            + 'The link works once, until the invitation expires.'
            + ' If you were not expecting it, ignore this mail.'
            + ' Nothing changes unless the link is followed.\n',
    };
}

// The mail an invitation sends a person who signs in with a
// password: a notice and the sign-in link. It holds no
// token.
export function invitationNoticeMessage(
    to: string,
    link: string,
): MailMessage {
    return {
        to,
        purpose: 'invitation',
        subject: INVITATION_SUBJECT,
        text: INVITATION_OPENING
            + '\n'
            + 'To answer, sign in:\n'
            + '\n'
            + link + '\n'
            + '\n'
            + 'If you were not expecting it, ignore this mail.'
            + ' Nothing changes unless you accept.\n',
    };
}

// <origin>/auth/set-password.html#sign-up=<token>. Like the
// set-password link, the token rides the fragment.
export function signUpLinkOf(
    publicOrigin: string,
    token: string,
): string {
    return publicOrigin + SET_PASSWORD_PATH + '#sign-up=' + token;
}

// <origin>/auth/?mode=forgot
export function forgotLinkOf(publicOrigin: string): string {
    return publicOrigin + FORGOT_PATH;
}

// The mail a sign-up request sends an address that has no
// account: the link, how long it lives, and that nothing is
// created unless it is followed.
export function signUpMessage(
    to: string,
    link: string,
): MailMessage {
    const hours = SIGN_UP_LINK_LIFETIME_SECONDS / SECONDS_PER_HOUR;
    return {
        to,
        purpose: 'sign-up',
        subject: 'Finish signing up for Fusion Angle',
        text: 'Someone asked to sign up for Fusion Angle with'
            + ' this address.\n'
            + '\n'
            + 'To choose a password and name your organization,'
            + ' open this link within ' + hours + ' hours:\n'
            + '\n'
            + link + '\n'
            + '\n'
            + 'If you did not ask, ignore this mail. Nothing is'
            + ' created unless the link is followed.\n',
    };
}

// The mail a sign-up request sends an address that already
// has an account: where to sign in and where to set a new
// password. It holds no token.
export function accountExistsMessage(
    to: string,
    signInLink: string,
    forgotLink: string,
): MailMessage {
    return {
        to,
        purpose: 'sign-up',
        subject: 'You already have a Fusion Angle account',
        text: 'Someone asked to sign up for Fusion Angle with'
            + ' this address, which already has an account.\n'
            + '\n'
            + 'To sign in:\n'
            + '\n'
            + signInLink + '\n'
            + '\n'
            + 'To set a new password:\n'
            + '\n'
            + forgotLink + '\n'
            + '\n'
            + 'If you did not ask, ignore this mail. Nothing has'
            + ' changed.\n',
    };
}
