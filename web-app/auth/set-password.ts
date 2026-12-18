// The page a set-password link or a sign-up link opens.
// Either link's token is a live secret: it leaves the
// address bar before the page's own request (boot's session
// probe and the fetch of this module run first, and no
// request carries a fragment), rests in this module's
// memory alone, and is never written to storage, the page,
// a title, or a log.

import { $required, $inputRequired } from '../app/dom.ts';
import {
    html,
    setHtml,
    trusted,
    type SafeHtml,
} from '../app/safe-html.ts';
import { showToast } from '../app/toast.ts';
import {
    ICON_SIZE,
    iconLogo,
    iconArrowRight,
    iconLoader,
} from '../app/icons.ts';
import { buildPageUrl, navigateTo } from '../app/navigation.ts';
import { log } from '../app/logger.ts';
import { getClient, signedOutContext } from '../app/client.ts';
import {
    getFragment,
    getHref,
    putAddress,
    subscribeFragmentChanges,
} from '../app/adapters/location.ts';
import {
    AUTH_MODE_PARAM,
    DEFAULT_POST_LOGIN_PAGE,
    FORGOT_MODE,
    SIGN_UP_MODE,
} from '../app/auth-redirect.ts';
import {
    postPasswordSetting,
    postSignUp,
    SignInUnfinishedError,
} from '../../client/authentication.ts';
import type {
    SessionCredentials,
} from '../../client/session-credentials.ts';
import {
    NAME_ALREADY_SET,
    NEW_PASSWORD_MIN_LENGTH,
    NEW_PASSWORD_TOO_SHORT,
} from '../../shared/password-hash.ts';
import {
    displayNameOf,
    ORGANIZATION_NAME_REFUSED,
    PERSON_NAME_REFUSED,
} from '../../shared/text-rules.ts';
import {
    decodeSignUpClaims,
} from '../../shared/sign-up-token-decode.ts';
import {
    refusalWordOf,
    sentenceOf,
} from '../app/error-helpers.ts';
import {
    RequestError,
    HTTP_BAD_REQUEST,
    HTTP_CONFLICT,
    HTTP_TOO_MANY_REQUESTS,
} from '../../shared/http-errors.ts';

// A ticket's token: 32 random bytes in unpadded base64url.
// Nothing else is sent: a colon could not ride the
// Authorization line, and no other shape names a ticket.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const TOKEN_KEY = 'token';
const NAME_HINT_KEY = 'name';

// A sign-up link's token: a JWT, three base64url segments.
// No colon, so it rides the Authorization line too.
const SIGN_UP_TOKEN_SHAPE =
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const SIGN_UP_KEY = 'sign-up';

const PASSWORD_TOO_SHORT = 'Password must be at least '
    + NEW_PASSWORD_MIN_LENGTH + ' characters';

// A name the page asks for: its field, and the words the
// server refuses it with.
type NameRule = {
    readonly id: string;
    readonly label: string;
    readonly autocomplete: string;
    readonly missing: string;
    readonly refused: string;
};

const PERSON_NAME: NameRule = {
    id: 'name',
    label: 'Your name',
    autocomplete: 'name',
    missing: 'Name is required',
    refused: PERSON_NAME_REFUSED,
};

const ORGANIZATION_NAME: NameRule = {
    id: 'organization-name',
    label: 'Organization name',
    autocomplete: 'organization',
    missing: 'Organization name is required',
    refused: ORGANIZATION_NAME_REFUSED,
};

const NAME_RULES: readonly NameRule[] = [
    PERSON_NAME, ORGANIZATION_NAME,
];

// The words for a name the rule refuses: a blank one is
// missing, as a blank password is; any other is told the
// rule, in the sentence the member form says it in.
function nameRefusalOf(rule: NameRule, typed: string): string {
    return typed.trim() === ''
        ? rule.missing
        : sentenceOf(rule.refused);
}

type SetPasswordLink = {
    readonly kind: 'set-password';
    readonly token: string;
    readonly nameHinted: boolean;
};

type SignUpLink = {
    readonly kind: 'sign-up';
    readonly token: string;
    readonly address: string;
};

type Link = SetPasswordLink | SignUpLink;
type LinkKind = Link['kind'];

function fieldsOf(fragment: string): URLSearchParams {
    return new URLSearchParams(fragment.replace(/^#/, ''));
}

// The link a mailed fragment carries: a ticket's
// (`#token=<token>[&name]`) or a sign-up link's
// (`#sign-up=<token>`), or null when it holds neither
// whole, or both. A sign-up link's address is read from
// its claims for display alone: the server trusts only
// the link it verifies.
export function linkOf(fragment: string): Link | null {
    const fields = fieldsOf(fragment);
    const ticket = fields.get(TOKEN_KEY);
    const signUp = fields.get(SIGN_UP_KEY);
    if (ticket !== null && signUp === null) {
        return TOKEN_SHAPE.test(ticket)
            ? {
                kind: 'set-password',
                token: ticket,
                nameHinted: fields.has(NAME_HINT_KEY),
            }
            : null;
    }
    if (signUp === null || ticket !== null
        || !SIGN_UP_TOKEN_SHAPE.test(signUp)) {
        return null;
    }
    const claims = decodeSignUpClaims(signUp);
    return claims === null
        ? null
        : { kind: 'sign-up', token: signUp, address: claims.email };
}

// The kind of link a fragment names, whole or not: the
// page refuses a damaged sign-up link in sign-up's words.
export function kindOf(fragment: string): LinkKind {
    return fieldsOf(fragment).has(SIGN_UP_KEY)
        ? 'sign-up'
        : 'set-password';
}

// Whether a fragment carries a token of either kind, whole
// or not: one that does names a link the page opens.
export function carriesToken(fragment: string): boolean {
    const fields = fieldsOf(fragment);
    return [TOKEN_KEY, SIGN_UP_KEY].some((key) => {
        const token = fields.get(key);
        return token !== null && token !== '';
    });
}

// The name field a refusal marks: a 400 whose words are a
// name rule's.
export function nameFieldRefusedBy(
    err: RequestError,
): NameRule | undefined {
    if (err.status !== HTTP_BAD_REQUEST) return undefined;
    const word = refusalWordOf(err);
    return NAME_RULES.find((rule) => rule.refused === word);
}

const NO_LONGER_VALID = 'This link is no longer valid.';

function askAgainOf(mode: string): SafeHtml {
    const ask = buildPageUrl('auth', { [AUTH_MODE_PARAM]: mode });
    return html`<a class="text-primary font-medium" id="ask-again"
        href="${ask}">Ask for a new one.</a>`;
}

// The design's refusal (Pages): the way on is the refusal's
// first link, which takes the focus.
function refusalOf(ways: SafeHtml): SafeHtml {
    return html`<p class="auth-refusal"
        id="set-password-refusal" role="alert">${
            NO_LONGER_VALID
        } ${ways}</p>`;
}

const SIGN_IN_WAY = html`<a class="text-primary font-medium"
    id="sign-in" href="${buildPageUrl('auth')}">Sign in.</a>`;

// Each kind's words, as the sign-in page's MODE_WORDS.
export const LINK_WORDS: Readonly<Record<LinkKind, {
    readonly heading: string;
    readonly submit: string;
    readonly notDone: string;
    readonly unfinished: string;
    readonly fault: string;
    readonly refusal: SafeHtml;
    readonly faultLog: string;
    readonly unfinishedLog: string;
}>> = {
    'set-password': {
        heading: 'Set your password',
        submit: 'Set password',
        notDone: 'Your password was not set. Please try again.',
        unfinished:
            'Your password was set, but sign-in did not finish.',
        fault: 'Something went wrong setting your password.'
            + ' Please try again.',
        refusal: refusalOf(askAgainOf(FORGOT_MODE)),
        faultLog: 'set password failed',
        unfinishedLog: 'set password sign-in unfinished',
    },
    'sign-up': {
        heading: 'Finish signing up',
        submit: 'Create account',
        notDone: 'Your account was not created. Please try again.',
        unfinished:
            'Your account was created, but sign-in did not finish.',
        fault: 'Something went wrong creating your account.'
            + ' Please try again.',
        refusal: refusalOf(
            html`${SIGN_IN_WAY} ${askAgainOf(SIGN_UP_MODE)}`,
        ),
        faultLog: 'sign up failed',
        unfinishedLog: 'sign up sign-in unfinished',
    },
};

// The address with no token in it: a sign-up link keeps its
// key, so a reload or Back refuses it in sign-up's words; a
// ticket link keeps no fragment.
export function withoutToken(href: string, kind: LinkKind): string {
    const url = new URL(href);
    url.hash = kind === 'sign-up' ? SIGN_UP_KEY : '';
    return url.href;
}

function cardOf(heading: string, body: SafeHtml): SafeHtml {
    return html`
    <div class="${
        'min-h-screen flex items-center'
        + ' justify-center bg-background p-8'
    }">
        <div class="auth-form-card">
            <div class="mb-8 flex justify-center">${
                iconLogo(ICON_SIZE['6xl'], '')
            }</div>
            <div class="card p-8">
                <h2 class="${
                    'text-2xl font-display font-bold'
                    + ' text-foreground text-center mb-6'
                }">${heading}</h2>
                <div id="set-password-body">${body}</div>
            </div>
        </div>
    </div>`;
}

// The link is spent, but the sign-in that follows did not
// finish: the person signs in to continue. Which password
// stands is not this page's to say: a second link redeemed
// at once may have set a later one.
function unfinishedOf(words: string): SafeHtml {
    return html`<p class="auth-notice"
        id="set-password-unfinished" role="alert">${
            words
        } <a class="text-primary font-medium" id="sign-in"
            href="${buildPageUrl('auth')}">${
                'Sign in to continue.'
            }</a></p>`;
}

function fieldOf(
    id: string,
    label: string,
    type: string,
    autocomplete: string,
): SafeHtml {
    return html`
        <label class="label mb-2 block" for="${id}">${label}</label>
        <input class="input" id="${id}" name="${id}"
            type="${type}" autocomplete="${autocomplete}"
            aria-describedby="${id}-error" />
        <p class="text-sm text-error mt-1 hidden"
            id="${id}-error" role="alert"></p>`;
}

function nameFieldOf(rule: NameRule): SafeHtml {
    return fieldOf(rule.id, rule.label, 'text', rule.autocomplete);
}

// The address the link was mailed to, shown so the person
// sees whose account they make, and offered to a password
// manager as the account's username. Nothing reads it back.
function addressFieldOf(address: string): SafeHtml {
    return html`<div>
        <label class="label mb-2 block" for="email">Email</label>
        <input class="input" id="email" name="email" type="email"
            autocomplete="username" readonly
            value="${address}" />
    </div>`;
}

// The fields only one kind of link asks for, ahead of the
// password: a ticket's optional name, or sign-up's address
// and two names.
function leadingFieldsOf(link: Link): SafeHtml {
    if (link.kind === 'set-password') {
        return html`<div id="name-field" class="${
            link.nameHinted ? '' : 'hidden'
        }">${nameFieldOf(PERSON_NAME)}</div>`;
    }
    return html`${addressFieldOf(link.address)}
        <div id="name-field">${nameFieldOf(PERSON_NAME)}</div>
        <div>${nameFieldOf(ORGANIZATION_NAME)}</div>`;
}

function formOf(link: Link): SafeHtml {
    return html`
    <p class="text-muted text-center mb-6">${
        'Choose a password of at least '
        + NEW_PASSWORD_MIN_LENGTH + ' characters.'
    }</p>
    <p class="auth-form-alert mb-5" id="form-error"
        role="alert"></p>
    <form id="set-password-form" class="flex flex-col gap-5"
        novalidate>
        ${leadingFieldsOf(link)}
        <div>${fieldOf(
            'new-password', 'New password', 'password',
            'new-password',
        )}</div>
        <div>${fieldOf(
            'confirm-password', 'Confirm password', 'password',
            'new-password',
        )}</div>
        <button type="submit" id="submit-btn" class="${
            'btn btn-primary w-full auth-submit-btn'
        }">${LINK_WORDS[link.kind].submit} ${
            iconArrowRight(ICON_SIZE.xl, '')
        }</button>
    </form>`;
}

// One field and the line that names what is wrong with it.
type Field = {
    readonly input: HTMLInputElement;
    readonly error: HTMLElement;
};

function fieldNamed(id: string, root: ParentNode): Field {
    return {
        input: $inputRequired('#' + id, root),
        error: $required('#' + id + '-error', root),
    };
}

function refuse(field: Field, message: string): void {
    field.error.textContent = message;
    field.error.classList.remove('hidden');
    field.input.classList.add('input-error');
    field.input.setAttribute('aria-invalid', 'true');
}

function clear(field: Field): void {
    field.error.textContent = '';
    field.error.classList.add('hidden');
    field.input.classList.remove('input-error');
    field.input.removeAttribute('aria-invalid');
}

// A fault is logged by kind alone: an error's words could
// quote what was sent.
function faultFieldsOf(err: unknown): Record<string, unknown> {
    if (err instanceof RequestError) {
        return { fault: err.name, status: err.status };
    }
    return { fault: err instanceof Error ? err.name : typeof err };
}

// A name the link asks for, judged as the door judges it:
// the name, or undefined with its field marked.
function judgedNameOf(rule: NameRule, field: Field): string | undefined {
    const typed = field.input.value;
    const named = displayNameOf(typed);
    if (named === undefined) refuse(field, nameRefusalOf(rule, typed));
    return named;
}

type Redemption = () => Promise<SessionCredentials | null>;

// The name fields a link's form shows, by the rule each
// keeps, and the redemption a submit sends with `chosen`
// and the held token, or null when a name it needs was
// refused (and marked).
type NamedForm = {
    readonly named: ReadonlyMap<NameRule, Field>;
    readonly redemptionOf: (
        chosen: string, held: string,
    ) => Redemption | null;
};

// A ticket's name is optional: one blank after trimming is
// no name, and the door then decides whether one is needed.
// Any other is judged as the door judges it.
function setPasswordFormOf(person: Field): NamedForm {
    return {
        named: new Map([[PERSON_NAME, person]]),
        redemptionOf: (chosen, held) => {
            const blank = person.input.value.trim() === '';
            const name = blank
                ? undefined
                : judgedNameOf(PERSON_NAME, person);
            if (!blank && name === undefined) return null;
            return () => postPasswordSetting(
                signedOutContext(), held, chosen, name,
            );
        },
    };
}

// Sign-up needs both names.
function signUpFormOf(person: Field, organization: Field): NamedForm {
    return {
        named: new Map([
            [PERSON_NAME, person],
            [ORGANIZATION_NAME, organization],
        ]),
        redemptionOf: (chosen, held) => {
            const name = judgedNameOf(PERSON_NAME, person);
            const organizationName =
                judgedNameOf(ORGANIZATION_NAME, organization);
            if (name === undefined || organizationName === undefined) {
                return null;
            }
            return () => postSignUp(
                signedOutContext(), held, chosen, name,
                organizationName,
            );
        },
    };
}

// The page opens the link the address names, and opens
// again whenever a fragment change brings a token: a mailed
// link pasted into this tab changes the fragment alone, and
// no document loads. A change that brings none, as Back or
// Forward to an entry this page rewrote does, leaves the
// page as it is. The subscription is bound once; each open
// binds to the form it paints alone, so the form a later
// open paints over takes its listener with it.
export function init(): void {
    const root = $required('#page-root', document);
    subscribeFragmentChanges((fragment) => {
        if (carriesToken(fragment)) openLink(root, fragment);
    });
    openLink(root, getFragment());
}

// Opens the link `fragment` names over whatever the page
// shows: the token leaves the address bar first, then the
// link's form or its refusal is painted.
function openLink(root: HTMLElement, fragment: string): void {
    putAddress(withoutToken(getHref(), kindOf(fragment)));
    const link = linkOf(fragment);
    if (link === null) {
        const words = LINK_WORDS[kindOf(fragment)];
        setHtml(root, cardOf(words.heading, words.refusal));
        // As after a refused submit, the first way on takes
        // the focus.
        $required('#set-password-refusal a', root).focus();
        return;
    }
    const kind = link.kind;
    const words = LINK_WORDS[kind];
    setHtml(root, cardOf(words.heading, formOf(link)));
    let token: string | null = link.token;

    const body = $required('#set-password-body', document);
    const form = $required('#set-password-form', document);
    const formError = $required('#form-error', document);
    const nameField = $required('#name-field', document);
    const person = fieldNamed(PERSON_NAME.id, document);
    const password = fieldNamed('new-password', document);
    const confirmation = fieldNamed('confirm-password', document);
    const submitBtn = $required('#submit-btn', document);
    const { named, redemptionOf } = kind === 'set-password'
        ? setPasswordFormOf(person)
        : signUpFormOf(
            person, fieldNamed(ORGANIZATION_NAME.id, document),
        );
    const fields = [...named.values(), password, confirmation];

    const showNameField = (shown: boolean): void => {
        nameField.classList.toggle('hidden', !shown);
        if (!shown) person.input.value = '';
    };

    // A refusal the page cannot answer is a fault, said as
    // sign-in says one.
    const fault = (err: unknown): void => {
        log.error(words.faultLog, 'auth', faultFieldsOf(err));
        showToast(words.fault, 'error');
    };

    const answerRefusal = (err: unknown): void => {
        if (!(err instanceof RequestError)) {
            fault(err);
            return;
        }
        const rule = nameFieldRefusedBy(err);
        const marked = rule === undefined ? undefined : named.get(rule);
        if (rule !== undefined && marked !== undefined) {
            showNameField(true);
            refuse(marked, nameRefusalOf(rule, marked.input.value));
            marked.input.focus();
            return;
        }
        const word = refusalWordOf(err);
        if (kind === 'set-password'
            && err.status === HTTP_BAD_REQUEST
            && word === NAME_ALREADY_SET) {
            showNameField(false);
            formError.textContent = 'This account already has a'
                + ' name. Set your password to continue.';
            return;
        }
        if (err.status === HTTP_BAD_REQUEST
            && word === NEW_PASSWORD_TOO_SHORT) {
            refuse(password, PASSWORD_TOO_SHORT);
            return;
        }
        if (err.status === HTTP_CONFLICT) {
            formError.textContent = words.notDone;
            return;
        }
        if (err.status === HTTP_TOO_MANY_REQUESTS) {
            formError.textContent = 'Too many attempts. Wait a'
                + ' minute, then try again.';
            return;
        }
        fault(err);
    };

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (token === null) return;
        formError.textContent = '';
        for (const field of fields) clear(field);

        const chosen = password.input.value;
        let refused = false;
        if (chosen === '') {
            refuse(password, 'Password is required');
            refused = true;
        } else if (
            [...chosen].length < NEW_PASSWORD_MIN_LENGTH
        ) {
            refuse(password, PASSWORD_TOO_SHORT);
            refused = true;
        }
        if (confirmation.input.value !== chosen) {
            refuse(confirmation, 'Passwords do not match');
            refused = true;
        }
        const redemption = redemptionOf(chosen, token);
        if (refused || redemption === null) return;

        const savedBtn = submitBtn.innerHTML;
        setHtml(
            submitBtn,
            iconLoader(ICON_SIZE.xl, 'animate-spin-slow'),
        );
        submitBtn.setAttribute('disabled', '');
        let creds: SessionCredentials | null;
        try {
            creds = await redemption();
        } catch (err) {
            // A form a later link has painted over says nothing
            // of its refusal or fault; its success still lands.
            if (!form.isConnected) return;
            if (err instanceof SignInUnfinishedError) {
                token = null;
                log.warn(words.unfinishedLog, 'auth',
                    faultFieldsOf(err.cause));
                setHtml(body, unfinishedOf(words.unfinished));
                $required('#sign-in', body).focus();
                return;
            }
            setHtml(submitBtn, trusted(savedBtn));
            submitBtn.removeAttribute('disabled');
            answerRefusal(err);
            return;
        }
        if (creds === null) {
            token = null;
            setHtml(body, words.refusal);
            // The form and its focused button are gone: the
            // refusal's first way on takes the focus.
            $required('#set-password-refusal a', body).focus();
            return;
        }
        token = null;
        // Persist before navigating, as sign-in does:
        // navigateTo reloads, and only the persisted session
        // survives it.
        getClient().putSessionCredentials(creds);
        getClient().putSessionToken(creds.accessToken);
        if (!getClient().sessionHasReachableOrganization()) {
            navigateTo('invitations');
            return;
        }
        navigateTo(DEFAULT_POST_LOGIN_PAGE);
    });
}
