import {
    $, $input, $required,
} from '../app/dom.ts';
import {
    html,
    setHtml,
    trusted,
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
} from '../../client/authentication.ts';
import type {
    SessionCredentials,
} from '../../client/session-credentials.ts';
import {
    AUTH_MODE_PARAM,
    FORGOT_MODE,
    decodeReturnTarget,
} from '../app/auth-redirect.ts';
import { getUrlParam } from '../app/adapters/url-params.ts';
import { isMailbox } from '../../shared/mailbox.ts';
import {
    RequestError,
    HTTP_BAD_REQUEST,
    HTTP_TOO_MANY_REQUESTS,
} from '../../shared/http-errors.ts';

// Sign in, sign up (SP-6: not yet), or ask for a link that
// sets a forgotten password.
type AuthMode = 'sign-in' | 'sign-up' | 'forgot';

// The design's words (Pages): the same whatever the address,
// so the page says nothing of whether an account uses it.
const FORGOT_NOTICE = 'If an account uses that address, a link'
    + ' to set a password is on its way.';
const INVALID_EMAIL = 'Please enter a valid email address';

// Forgot mode's address check, and sign-up's: the shape
// forgot's door judges once it has trimmed the address
// (shared/mailbox.ts), so the page refuses only what the
// door would. Sign-up has no door yet; the PII write it
// will make judges the same shape.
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
        subtitle: 'Create your account and start your journey',
        prompt: 'Already have an account?',
        toggle: 'Sign in',
        submit: 'Create account',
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

                    <p class="${
                        'auth-signup-notice'
                        + ' hidden'
                    }" id="signup-notice"
                        role="status">${
                        'Sign-up is not available'
                        + ' yet in this demo.'
                        + ' Sign in with the'
                        + ' credentials revealed'
                        + ' when the data was'
                        + ' seeded.'
                    }</p>

                    <p class="auth-notice"
                        id="forgot-notice"
                        role="status"></p>

                    <p class="auth-form-alert mb-5"
                        id="forgot-alert"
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

                        <div id="${
                            'company-field'
                        }"
                            class="${
                                'hidden '
                                + 'animate-fade-in'
                            }">
                            <label class="${
                                'label mb-2 '
                                + 'block'
                            }" for="${
                                'companyName'
                            }">
                                Company name
                                <span class="${
                                    'text-muted'
                                }">${
                                    '(optional)'
                                }</span>
                            </label>
                            <input class="input"
                                id="${
                                    'companyName'
                                }"
                                name="${
                                    'companyName'
                                }"
                                type="text"
                                placeholder="${
                                    'Acme Inc.'
                                }"
                                autocomplete="${
                                    'organization'
                                }" />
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

    let mode: AuthMode =
        getUrlParam(AUTH_MODE_PARAM) === FORGOT_MODE
            ? 'forgot'
            : 'sign-in';

    const form = $('#auth-form', document);
    const emailInput = $input('#email', document);
    const passwordInput =
        $input('#password', document);
    const emailError = $('#email-error', document);
    const passwordError =
        $('#password-error', document);
    const passwordField =
        $('#password-field', document);
    const companyField =
        $('#company-field', document);
    const toggleMode = $('#toggle-mode', document);
    const togglePrompt =
        $('#toggle-prompt', document);
    const forgotToggle = $('#forgot-mode', document);
    const authTitle = $('#auth-title', document);
    const authSubtitle =
        $('#auth-subtitle', document);
    const submitBtn = $('#submit-btn', document);
    const signupNotice =
        $('#signup-notice', document);
    const forgotNotice =
        $('#forgot-notice', document);
    const forgotAlert =
        $('#forgot-alert', document);

    if (
        !form
        || !emailInput
        || !passwordInput
        || !emailError
        || !passwordError
        || !passwordField
        || !companyField
        || !toggleMode
        || !togglePrompt
        || !forgotToggle
        || !authTitle
        || !authSubtitle
        || !submitBtn
        || !signupNotice
        || !forgotNotice
        || !forgotAlert
    ) {
        return;
    }

    const updateMode = (): void => {
        const words = MODE_WORDS[mode];
        authTitle.textContent = words.title;
        authSubtitle.textContent = words.subtitle;
        companyField.classList.toggle(
            'hidden',
            mode !== 'sign-up',
        );
        signupNotice.classList.toggle(
            'hidden',
            mode !== 'sign-up',
        );
        passwordField.classList.toggle(
            'hidden',
            mode === 'forgot',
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
        passwordInput.setAttribute(
            'autocomplete',
            mode === 'sign-up'
                ? 'new-password'
                : 'current-password',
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
        forgotNotice.textContent = '';
        forgotAlert.textContent = '';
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

    // Forgot password: the door answers 202 whatever the
    // address, and the page then shows the one notice.
    const askForLink = async (): Promise<void> => {
        forgotNotice.textContent = '';
        forgotAlert.textContent = '';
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
        const savedBtn = submitBtn.innerHTML;
        setHtml(
            submitBtn,
            iconLoader(ICON_SIZE.xl, 'animate-spin-slow'),
        );
        submitBtn.setAttribute('disabled', '');
        try {
            await postPasswordTicketRequest(
                signedOutContext(), email,
            );
        } catch (err) {
            setHtml(submitBtn, trusted(savedBtn));
            submitBtn.removeAttribute('disabled');
            answerLinkRefusal(err);
            return;
        }
        setHtml(submitBtn, trusted(savedBtn));
        submitBtn.removeAttribute('disabled');
        forgotNotice.textContent = FORGOT_NOTICE;
    };

    // A refusal names no account: a 429 counts requests
    // whatever the address, and a 400 judges only its form.
    const answerLinkRefusal = (err: unknown): void => {
        // The form's alert, not the address's: nothing is
        // wrong with what was typed.
        if (err instanceof RequestError
            && err.status === HTTP_TOO_MANY_REQUESTS) {
            forgotAlert.textContent = 'Too many requests. Wait a'
                + ' while, then try again.';
            return;
        }
        if (err instanceof RequestError
            && err.status === HTTP_BAD_REQUEST) {
            refuseEmail(INVALID_EMAIL);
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
        if (mode === 'forgot') {
            await askForLink();
            return;
        }
        emailError.classList.add('hidden');
        passwordError.classList.add(
            'hidden',
        );

        const email = emailInput.value;
        const password =
            passwordInput.value;

        const emailErr = mode === 'sign-in'
            ? validateSignInAddress(email)
            : validateMailbox(email);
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

        const savedBtn = submitBtn.innerHTML;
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

        if (mode === 'sign-in') {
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
                setHtml(submitBtn, trusted(savedBtn));
                submitBtn.removeAttribute('disabled');
                showToast(
                    'Something went wrong signing in.'
                    + ' Please try again.',
                    'error',
                );
                return;
            }
            if (creds === null) {
                setHtml(submitBtn, trusted(savedBtn));
                submitBtn.removeAttribute('disabled');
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
            return;
        }
        // Real sign-up (identity + credential creation) is
        // SP-6. Until then DO NOT mock-establish a session:
        // a bare mock with no refresh token bounces on
        // reload and would admit anyone to the seeded
        // admin's data. Nudge to sign-in instead.
        submitBtn.removeAttribute('disabled');
        showToast(
            'Sign-up is coming soon — sign in with a'
            + ' seeded account.',
            'info',
        );
        mode = 'sign-in';
        updateMode();
    });
}
