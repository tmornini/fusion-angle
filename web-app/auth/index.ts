import {
    $, $input, $required,
} from '../app/dom.ts';
import {
    html,
    setHtml,
} from '../app/safe-html.ts';
import { showToast } from '../app/toast.ts';
import {
    ICON_SIZE,
    iconLogo,
    iconArrowRight,
    iconLoader,
} from '../app/icons.ts';
import { navigateTo } from '../app/navigation.ts';
import { log } from '../app/logger.ts';
import { getClient, signedOutContext } from '../app/client.ts';
import {
    postPasswordLogin,
    postPasswordTicketRequest,
    postSignUpRequest,
} from '../../client/authentication.ts';
import type {
    SessionCredentials,
} from '../../client/session-credentials.ts';
import type { RequestContext } from '../../client/request-context.ts';
import type { HttpMessage } from
    '../../shared/http-message/http-message.ts';
import {
    AUTH_MODE_PARAM,
    FORGOT_MODE,
    SIGN_UP_MODE,
    decodeReturnTarget,
} from '../app/auth-redirect.ts';
import { getUrlParam } from '../app/adapters/url-params.ts';
import { isMailbox } from '../../shared/mailbox.ts';
import {
    RequestError,
    HTTP_BAD_REQUEST,
    HTTP_TOO_MANY_REQUESTS,
    HTTP_SERVICE_UNAVAILABLE,
} from '../../shared/http-errors.ts';

// Sign in, or ask for a link: one that creates an account,
// or one that sets a forgotten password.
type AuthMode = 'sign-in' | 'sign-up' | 'forgot';
type LinkMode = Exclude<AuthMode, 'sign-in'>;

// The mode the page opens in, by the value of its mode
// parameter: a link opens forgot password or sign-up, and
// any other value, or none, opens sign-in.
function modeOfParam(asked: string | null): AuthMode {
    if (asked === FORGOT_MODE) {
        return 'forgot';
    }
    if (asked === SIGN_UP_MODE) {
        return 'sign-up';
    }
    return 'sign-in';
}

// The design's words (Pages): the same whatever the address,
// so the page says nothing of whether an account uses it.
// Forgot password mails an account alone, so the notice tells
// a person invited who has set no password where their link
// comes from.
const FORGOT_NOTICE = 'If an account uses that address, a link'
    + ' to set a password is on its way. If you were invited and'
    + ' have not yet set a password, ask your organization admin'
    + ' to send the invitation again.';
const SIGN_UP_NOTICE = 'Check your email. We have sent a'
    + ' message to that address with what to do next.';
const INVALID_EMAIL = 'Please enter a valid email address';

// A link mode's request to its door: 202 whatever the
// address, and a refusal thrown.
type LinkAsk = (
    ctx: RequestContext,
    email: string,
) => Promise<HttpMessage>;

// What a link mode asks of its door, what the page says once
// the door has answered 202, and the refusals that read as
// too many requests: forgot's door counts requests and
// answers 429, and sign-up's counts them too, and answers
// 503 once sign-up mail is spent for everyone.
const LINK_REQUESTS: Readonly<Record<LinkMode, {
    readonly ask: LinkAsk;
    readonly notice: string;
    readonly tooMany: readonly number[];
}>> = {
    'sign-up': {
        ask: postSignUpRequest,
        notice: SIGN_UP_NOTICE,
        tooMany: [HTTP_TOO_MANY_REQUESTS, HTTP_SERVICE_UNAVAILABLE],
    },
    forgot: {
        ask: postPasswordTicketRequest,
        notice: FORGOT_NOTICE,
        tooMany: [HTTP_TOO_MANY_REQUESTS],
    },
};

// The link modes' address check: the shape their doors judge
// once they have trimmed the address (shared/mailbox.ts), so
// the page refuses only what a door would.
function validateMailbox(
    email: string,
): string | null {
    const trimmed = email.trim();
    if (!trimmed) {
        return 'Email is required';
    }
    return isMailbox(trimmed) ? null : INVALID_EMAIL;
}

// Sign-in's address check. Its door judges no shape: it
// finds a person by the address stored, and an address
// stored before the mailbox shape may hold a mark the shape
// refuses. So at sign-in the page refuses only what it
// refused before that shape, less the dot it asked of a
// domain.
const SIGN_IN_ADDRESS = /^[^\s@]+@[^\s@]+$/;

function validateSignInAddress(
    email: string,
): string | null {
    const trimmed = email.trim();
    if (!trimmed) {
        return 'Email is required';
    }
    return SIGN_IN_ADDRESS.test(trimmed) ? null : INVALID_EMAIL;
}

function validatePassword(
    password: string,
): string | null {
    if (!password) {
        return 'Password is required';
    }
    if (password.length < 6) {
        return 'Password must be at least'
            + ' 6 characters';
    }
    return null;
}

// What each mode says, in the order a person reads it.
const MODE_WORDS: Readonly<Record<AuthMode, {
    readonly title: string;
    readonly subtitle: string;
    readonly prompt: string;
    readonly toggle: string;
    readonly submit: string;
}>> = {
    'sign-in': {
        title: 'Welcome back',
        subtitle: 'Sign in to your account to continue',
        prompt: "Don't have an account?",
        toggle: 'Sign up',
        submit: 'Sign in',
    },
    'sign-up': {
        title: 'Get started',
        subtitle: 'Enter your email to get a link that creates'
            + ' your account.',
        prompt: 'Already have an account?',
        toggle: 'Sign in',
        submit: 'Send link',
    },
    forgot: {
        title: 'Forgot your password?',
        subtitle: 'Enter your email to get a link that sets'
            + ' a new one.',
        prompt: 'Remembered it?',
        toggle: 'Sign in',
        submit: 'Send link',
    },
};

export async function init(): Promise<void> {
    const root = $required(
        '#page-root', document,
    );

    setHtml(root, html`
    <div class="${
        'min-h-screen flex bg-background'
    }">
        <div class="auth-branding"
            id="auth-branding">
            <div class="${
                'auth-branding-content'
            }">
                <div class="auth-lockup">
                    <div class="auth-mark">${
                        iconLogo(ICON_SIZE['6xl'], '')
                    }</div>
                    <h1 class="${
                        'font-display font-bold '
                        + 'auth-headline'
                    }">
                    ${
                        'Strategy to Change Engine'
                    }
                    </h1>
                </div>
                <p class="auth-subhead">
                    ${
                        'Join zero companies'
                        + ' currently using'
                        + ' Fusion Angle to'
                        + ' streamline operations,'
                        + ' boost productivity,'
                        + ' and unlock new'
                        + ' possibilities.'
                    }
                </p>
                <div class="${
                    'auth-stats flex gap-8'
                }">
                    <div>
                        <div class="${
                            'text-3xl '
                            + 'font-display '
                            + 'font-bold '
                            + 'auth-stat-value'
                        }">0k+</div>
                        <div class="${
                            'text-sm '
                            + 'auth-stat-label'
                        }">Active Users</div>
                    </div>
                    <div>
                        <div class="${
                            'text-3xl '
                            + 'font-display '
                            + 'font-bold '
                            + 'auth-stat-value'
                        }">0%</div>
                        <div class="${
                            'text-sm '
                            + 'auth-stat-label'
                        }">Dissatisfaction</div>
                    </div>
                    <div>
                        <div class="${
                            'text-3xl '
                            + 'font-display '
                            + 'font-bold '
                            + 'auth-stat-value'
                        }">0+</div>
                        <div class="${
                            'text-sm '
                            + 'auth-stat-label'
                        }">Integrations</div>
                    </div>
                </div>
            </div>
        </div>

        <div class="auth-form-wrapper"
            id="auth-form-wrapper">
            <div class="auth-form-card">
                <div class="${
                    'mb-8 flex justify-center'
                }" id="mobile-logo">
                    <div class="auth-mark">${
                        iconLogo(ICON_SIZE['6xl'], '')
                    }</div>
                </div>

                <div class="card p-8">
                    <div class="${
                        'text-center mb-8'
                    }">
                        <h2 class="${
                            'text-2xl '
                            + 'font-display '
                            + 'font-bold '
                            + 'text-foreground '
                            + 'mb-2'
                        }" id="auth-title">${
                            'Welcome back'
                        }</h2>
                        <p class="text-muted"
                            id="${
                                'auth-subtitle'
                            }">${
                                'Sign in to your'
                                + ' account to'
                                + ' continue'
                        }</p>
                    </div>

                    <p class="auth-notice"
                        id="link-notice"
                        role="status"></p>

                    <p class="auth-form-alert mb-5"
                        id="link-alert"
                        role="alert"></p>

                    <form id="auth-form"
                        class="${
                            'flex flex-col '
                            + 'gap-5'
                        }"
                        novalidate>
                        <div>
                            <label class="${
                                'label mb-2 '
                                + 'block'
                            }" for="email">${
                                'Email'
                            }</label>
                            <input class="input"
                                id="email"
                                name="username"
                                type="email"
                                placeholder="${
                                    'you@company'
                                    + '.com'
                                }"
                                autocomplete="${
                                    'username'
                                }"
                                aria-describedby="${
                                    'email-error'
                                }" />
                            <p class="${
                                'text-sm '
                                + 'text-error '
                                + 'mt-1 hidden'
                            }" id="${
                                'email-error'
                            }" role="alert"></p>
                        </div>

                        <div id="${
                            'password-field'
                        }">
                            <label class="${
                                'label mb-2 '
                                + 'block'
                            }" for="password">${
                                'Password'
                            }</label>
                            <input class="input"
                                id="password"
                                name="password"
                                type="password"
                                placeholder="${
                                    '••'
                                    + '••'
                                    + '••'
                                    + '••'
                                }"
                                autocomplete="${
                                    'current-'
                                    + 'password'
                                }"
                                aria-describedby="${
                                    'password-error'
                                }" />
                            <p class="${
                                'text-sm '
                                + 'text-error '
                                + 'mt-1 hidden'
                            }" id="${
                                'password-error'
                            }" role="alert"></p>
                            <div class="${
                                'flex justify-end mt-2'
                            }">
                                <button type="button"
                                    class="${
                                        'text-primary'
                                        + ' text-sm'
                                        + ' font-medium'
                                        + ' btn-link'
                                    }"
                                    id="forgot-mode">${
                                        'Forgot password?'
                                }</button>
                            </div>
                        </div>

                        <button type="submit"
                            class="${
                                'btn btn-primary'
                                + ' w-full'
                                + ' auth-submit-btn'
                            }" id="submit-btn">
                            Sign in ${
                                iconArrowRight(ICON_SIZE.xl, '')
                            }
                        </button>
                    </form>

                    <div class="${
                        'mt-6 text-center'
                    }">
                        <p class="text-muted">
                            <span id="${
                                'toggle-prompt'
                            }">${
                                "Don't have"
                                + ' an account?'
                            }</span>
                            <button type="button"
                                class="${
                                    'text-primary'
                                    + ' font-'
                                    + 'medium ml-2'
                                    + ' btn-link'
                                }"
                                id="${
                                    'toggle-mode'
                                }">${
                                    'Sign up'
                            }</button>
                        </p>
                    </div>
                </div>

                <p class="${
                    'mt-6 text-center '
                    + 'text-sm text-muted'
                }">
                    ${
                        'By continuing, you'
                        + ' agree to our'
                    }<br>${
                        'Terms of Service and'
                        + ' Privacy Policy.'
                    }
                </p>
            </div>
        </div>
    </div>`);

    let mode: AuthMode = modeOfParam(
        getUrlParam(AUTH_MODE_PARAM),
    );

    const form = $('#auth-form', document);
    const emailInput = $input('#email', document);
    const passwordInput =
        $input('#password', document);
    const emailError = $('#email-error', document);
    const passwordError =
        $('#password-error', document);
    const passwordField =
        $('#password-field', document);
    const toggleMode = $('#toggle-mode', document);
    const togglePrompt =
        $('#toggle-prompt', document);
    const forgotToggle = $('#forgot-mode', document);
    const authTitle = $('#auth-title', document);
    const authSubtitle =
        $('#auth-subtitle', document);
    const submitBtn = $('#submit-btn', document);
    const linkNotice =
        $('#link-notice', document);
    const linkAlert =
        $('#link-alert', document);

    if (
        !form
        || !emailInput
        || !passwordInput
        || !emailError
        || !passwordError
        || !passwordField
        || !toggleMode
        || !togglePrompt
        || !forgotToggle
        || !authTitle
        || !authSubtitle
        || !submitBtn
        || !linkNotice
        || !linkAlert
    ) {
        return;
    }

    const updateMode = (): void => {
        const words = MODE_WORDS[mode];
        authTitle.textContent = words.title;
        authSubtitle.textContent = words.subtitle;
        passwordField.classList.toggle(
            'hidden',
            mode !== 'sign-in',
        );
        togglePrompt.textContent = words.prompt;
        toggleMode.textContent = words.toggle;
        setHtml(
            submitBtn,
            html`${words.submit} ${
                iconArrowRight(ICON_SIZE.xl, '')
            }`,
        );
        emailInput.setAttribute(
            'autocomplete',
            mode === 'sign-in' ? 'username' : 'email',
        );
    };

    const enterMode = (next: AuthMode): void => {
        mode = next;
        if (form instanceof HTMLFormElement) {
            form.reset();
        }
        emailInput.classList.remove(
            'input-error',
        );
        passwordInput.classList.remove(
            'input-error',
        );
        emailInput.removeAttribute(
            'aria-invalid',
        );
        passwordInput.removeAttribute(
            'aria-invalid',
        );
        emailError.textContent = '';
        emailError.classList.add(
            'hidden',
        );
        passwordError.textContent = '';
        passwordError.classList.add(
            'hidden',
        );
        linkNotice.textContent = '';
        linkAlert.textContent = '';
        updateMode();
    };

    toggleMode.addEventListener(
        'click',
        () => enterMode(
            mode === 'sign-in' ? 'sign-up' : 'sign-in',
        ),
    );

    // An address typed before the person asked is the one
    // they mean: forgot mode keeps it.
    forgotToggle.addEventListener('click', () => {
        const typed = emailInput.value;
        enterMode('forgot');
        emailInput.value = typed;
        emailInput.focus();
    });

    updateMode();

    const refuseEmail = (message: string): void => {
        emailError.textContent = message;
        emailError.classList.remove('hidden');
        emailInput.classList.add('input-error');
        emailInput.setAttribute('aria-invalid', 'true');
    };

    // Sign-up and forgot password: the door answers 202
    // whatever the address, and the page then shows the
    // mode's one notice. The answer is the asking mode's: a
    // person who has left it meanwhile sees the mode they are
    // in, its button and no word of the link.
    const askForLink = async (asking: LinkMode): Promise<void> => {
        const link = LINK_REQUESTS[asking];
        linkNotice.textContent = '';
        linkAlert.textContent = '';
        emailError.textContent = '';
        emailError.classList.add('hidden');
        emailInput.classList.remove('input-error');
        emailInput.removeAttribute('aria-invalid');
        const email = emailInput.value;
        const emailErr = validateMailbox(email);
        if (emailErr) {
            refuseEmail(emailErr);
            return;
        }
        setHtml(
            submitBtn,
            iconLoader(ICON_SIZE.xl, 'animate-spin-slow'),
        );
        submitBtn.setAttribute('disabled', '');
        try {
            await link.ask(signedOutContext(), email);
        } catch (err) {
            restoreSubmit();
            answerLinkRefusal(asking, err);
            return;
        }
        restoreSubmit();
        if (mode === asking) {
            linkNotice.textContent = link.notice;
        }
    };

    // The submit button as the mode the page is in now draws
    // it, which need not be the mode that asked.
    const restoreSubmit = (): void => {
        updateMode();
        submitBtn.removeAttribute('disabled');
    };

    // A refusal names no account: a too-many status counts
    // requests whatever the address (the asking mode's
    // `tooMany`), and a 400 judges only the address's form.
    // Each is said only in the mode that asked, whose form
    // still holds the address. A fault is said in any mode.
    const answerLinkRefusal = (
        asking: LinkMode,
        err: unknown,
    ): void => {
        const status = err instanceof RequestError
            ? err.status
            : null;
        const tooMany = status !== null
            && LINK_REQUESTS[asking].tooMany.includes(status);
        if (tooMany || status === HTTP_BAD_REQUEST) {
            if (mode !== asking) {
                return;
            }
            if (tooMany) {
                // The form's alert, not the address's:
                // nothing is wrong with what was typed.
                linkAlert.textContent = 'Too many requests.'
                    + ' Wait a while, then try again.';
            } else {
                refuseEmail(INVALID_EMAIL);
            }
            return;
        }
        // Logged by kind alone: the address is the asker's.
        log.error('link request failed', 'auth', {
            fault: err instanceof Error ? err.name : typeof err,
        });
        showToast(
            'Something went wrong asking for a link.'
            + ' Please try again.',
            'error',
        );
    };

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (mode !== 'sign-in') {
            await askForLink(mode);
            return;
        }
        emailError.classList.add('hidden');
        passwordError.classList.add(
            'hidden',
        );

        const email = emailInput.value;
        const password =
            passwordInput.value;

        const emailErr = validateSignInAddress(email);
        const passErr =
            validatePassword(password);

        if (emailErr) {
            emailError.textContent =
                emailErr;
            emailError.classList.remove(
                'hidden',
            );
            emailInput.classList.add(
                'input-error',
            );
            emailInput.setAttribute(
                'aria-invalid', 'true',
            );
        } else {
            emailInput.classList.remove(
                'input-error',
            );
            emailInput.removeAttribute(
                'aria-invalid',
            );
        }

        if (passErr) {
            passwordError.textContent =
                passErr;
            passwordError.classList.remove(
                'hidden',
            );
            passwordInput.classList.add(
                'input-error',
            );
            passwordInput.setAttribute(
                'aria-invalid', 'true',
            );
        } else {
            passwordInput.classList.remove(
                'input-error',
            );
            passwordInput.removeAttribute(
                'aria-invalid',
            );
        }

        if (emailErr || passErr) return;

        setHtml(
            submitBtn,
            iconLoader(
                ICON_SIZE.xl,
                'animate-spin-slow',
            ),
        );
        submitBtn.setAttribute(
            'disabled',
            '',
        );

        // A recovery-free context: login establishes a
        // NEW session and must not refresh-recover the
        // OLD one on a 401 (a wrong password).
        let creds: SessionCredentials | null;
        try {
            creds = await postPasswordLogin(
                signedOutContext(), email, password,
            );
        } catch (err) {
            // A THROWN login is a fault (DB/crypto), not
            // a wrong password — which returns null. Do
            // not leave the button spinning: restore it
            // and surface the failure visibly.
            log.error('login failed', 'auth', err);
            restoreSubmit();
            showToast(
                'Something went wrong signing in.'
                + ' Please try again.',
                'error',
            );
            return;
        }
        if (creds === null) {
            restoreSubmit();
            passwordError.textContent =
                'Invalid email or password.';
            passwordError.classList.remove(
                'hidden',
            );
            passwordInput.classList.add(
                'input-error',
            );
            passwordInput.setAttribute(
                'aria-invalid', 'true',
            );
            return;
        }
        // Persist BEFORE navigating: navigateTo hard-
        // reloads, wiping the in-memory token holder —
        // only the persisted blob survives to re-
        // establish the session at boot.
        getClient().putSessionCredentials(creds);
        getClient().putSessionToken(creds.accessToken);
        // A zero-membership identity reaches no org and
        // would 403 every org-scoped route; land it on
        // its pending invitations instead of the return
        // target's dead end.
        if (!getClient().sessionHasReachableOrganization()) {
            navigateTo('invitations');
            return;
        }
        const dest = decodeReturnTarget(
            getUrlParam('return'),
        );
        navigateTo(dest.page, dest.params);
    });
}
