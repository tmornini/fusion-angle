// The page a set-password link opens. The link's token is a
// live secret: it leaves the address bar before the page's
// own request (boot's session probe and the fetch of this
// module run first, and no request carries a fragment),
// rests in this module's memory alone, and is never written
// to storage, the page, a title, or a log.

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
} from '../app/adapters/location.ts';
import {
    AUTH_MODE_PARAM,
    DEFAULT_POST_LOGIN_PAGE,
    FORGOT_MODE,
} from '../app/auth-redirect.ts';
import {
    postPasswordSetting,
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
    PERSON_NAME_REFUSED,
} from '../../shared/display-name.ts';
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

const PASSWORD_TOO_SHORT = 'Password must be at least '
    + NEW_PASSWORD_MIN_LENGTH + ' characters';

// The words for a name the rule refuses: a blank one is
// missing, as a blank password is; any other is told the
// rule, in the sentence the member form says it in.
function nameRefusalOf(typed: string): string {
    return typed.trim() === ''
        ? 'Name is required'
        : sentenceOf(PERSON_NAME_REFUSED);
}

type SetPasswordLink = {
    readonly token: string;
    readonly nameHinted: boolean;
};

// The link's token and name hint, from the fragment a mailed
// link carries (`#token=<token>[&name]`), or null when the
// fragment holds no token of a ticket's shape.
function linkOf(fragment: string): SetPasswordLink | null {
    const fields = new URLSearchParams(fragment.replace(/^#/, ''));
    const token = fields.get(TOKEN_KEY);
    if (token === null || !TOKEN_SHAPE.test(token)) return null;
    return { token, nameHinted: fields.has(NAME_HINT_KEY) };
}

function withoutFragment(href: string): string {
    const url = new URL(href);
    url.hash = '';
    return url.href;
}

function cardOf(body: SafeHtml): SafeHtml {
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
                }">Set your password</h2>
                <div id="set-password-body">${body}</div>
            </div>
        </div>
    </div>`;
}

// The design's refusal (Pages), and the way to ask again.
function refusalOf(): SafeHtml {
    const ask = buildPageUrl(
        'auth', { [AUTH_MODE_PARAM]: FORGOT_MODE },
    );
    return html`<p class="auth-refusal"
        id="set-password-refusal" role="alert">${
            'This link is no longer valid.'
        } <a class="text-primary font-medium" id="ask-again"
            href="${ask}">Ask for a new one.</a></p>`;
}

// The password is set and the link spent, but the sign-in
// that follows did not finish: the person signs in to
// continue. Which password stands is not this page's to
// say: a second link redeemed at once may have set a later
// one.
function unfinishedOf(): SafeHtml {
    return html`<p class="auth-notice"
        id="set-password-unfinished" role="alert">${
            'Your password was set, but sign-in did not finish.'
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

function formOf(nameShown: boolean): SafeHtml {
    return html`
    <p class="text-muted text-center mb-6">${
        'Choose a password of at least '
        + NEW_PASSWORD_MIN_LENGTH + ' characters.'
    }</p>
    <p class="auth-form-alert mb-5" id="form-error"
        role="alert"></p>
    <form id="set-password-form" class="flex flex-col gap-5"
        novalidate>
        <div id="name-field" class="${
            nameShown ? '' : 'hidden'
        }">${fieldOf('name', 'Your name', 'text', 'name')}</div>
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
        }">${submitLabelOf()}</button>
    </form>`;
}

function submitLabelOf(): SafeHtml {
    return html`Set password ${
        iconArrowRight(ICON_SIZE.xl, '')
    }`;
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

export function init(): void {
    const link = linkOf(getFragment());
    putAddress(withoutFragment(getHref()));
    const root = $required('#page-root', document);
    if (link === null) {
        setHtml(root, cardOf(refusalOf()));
        return;
    }
    setHtml(root, cardOf(formOf(link.nameHinted)));
    let token: string | null = link.token;

    const body = $required('#set-password-body', document);
    const form = $required('#set-password-form', document);
    const formError = $required('#form-error', document);
    const nameField = $required('#name-field', document);
    const name = fieldNamed('name', document);
    const password = fieldNamed('new-password', document);
    const confirmation = fieldNamed('confirm-password', document);
    const submitBtn = $required('#submit-btn', document);
    const fields = [name, password, confirmation];

    const showNameField = (shown: boolean): void => {
        nameField.classList.toggle('hidden', !shown);
        if (!shown) name.input.value = '';
    };

    // A refusal the page cannot answer is a fault, said as
    // sign-in says one.
    const fault = (err: unknown): void => {
        log.error('set password failed', 'auth',
            faultFieldsOf(err));
        showToast(
            'Something went wrong setting your password.'
            + ' Please try again.',
            'error',
        );
    };

    const answerRefusal = (err: unknown): void => {
        if (!(err instanceof RequestError)) {
            fault(err);
            return;
        }
        const word = refusalWordOf(err);
        if (err.status === HTTP_BAD_REQUEST
            && word === PERSON_NAME_REFUSED) {
            showNameField(true);
            refuse(name, nameRefusalOf(name.input.value));
            name.input.focus();
            return;
        }
        if (err.status === HTTP_BAD_REQUEST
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
            formError.textContent = 'Your password was not set.'
                + ' Please try again.';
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
        // A name blank after trimming is no name: the door
        // then decides whether one is needed. Any other is
        // judged as the door judges it.
        const typed = name.input.value;
        const named = displayNameOf(typed);
        if (typed.trim() !== '' && named === undefined) {
            refuse(name, nameRefusalOf(typed));
            refused = true;
        }
        if (refused) return;

        const savedBtn = submitBtn.innerHTML;
        setHtml(
            submitBtn,
            iconLoader(ICON_SIZE.xl, 'animate-spin-slow'),
        );
        submitBtn.setAttribute('disabled', '');
        let creds: SessionCredentials | null;
        try {
            creds = await postPasswordSetting(
                signedOutContext(), token, chosen, named,
            );
        } catch (err) {
            if (err instanceof SignInUnfinishedError) {
                token = null;
                log.warn('set password sign-in unfinished', 'auth',
                    faultFieldsOf(err.cause));
                setHtml(body, unfinishedOf());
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
            setHtml(body, refusalOf());
            // The form and its focused button are gone: the
            // way to ask again takes the focus.
            $required('#ask-again', body).focus();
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
