import type { RequestContext } from './request-context.ts';
import {
    RequestError,
    UnauthorizedError,
} from '../shared/http-errors.ts';
import type {
    SessionCredentials,
} from './session-credentials.ts';
import { generateSecret } from
    '../shared/secret.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { bytesToBase64Url } from
    '../shared/base64url.ts';
import { HttpMessage } from
    '../shared/http-message/http-message.ts';

export function basicAuthorization(
    userId: string,
    password: string,
): string {
    if (userId.includes(':')) {
        throw new Error('user-id contains a colon');
    }
    const bytes = new TextEncoder().encode(
        userId + ':' + password,
    );
    let binary = '';
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return 'Basic ' + btoa(binary);
}

// The named parameter of an authentication-info line, or
// null when the parameter is absent. The recovery layer
// hands the raw line it read from a response; a verb hands
// the message it was answered, whose absent line answers
// null the same way.
export function authParam(
    source: HttpMessage | string | null,
    name: string,
): string | null {
    if (source instanceof HttpMessage) {
        const line = source.query('header.authentication-info');
        return authParam(line.exists() ? line.toText() : null, name);
    }
    if (source === null) return null;
    const prefix = name + '="';
    const at = source.indexOf(prefix);
    if (at < 0) return null;
    const end = source.indexOf(
        '"', at + prefix.length,
    );
    if (end < 0) return null;
    return source.slice(at + prefix.length, end);
}

// The refresh cookie the door set, from the answer's
// set-cookie lines (one per cookie, joined as a query
// reads them), or '' when it set none.
export function refreshFromHeaders(
    answered: HttpMessage,
): string {
    const cookies = answered.query('header.set-cookie');
    const raw = cookies.exists() ? cookies.toText() : '';
    const match = /(?:^|[\n,])\s*refresh_token=([^;\n]+)/
        .exec(raw);
    const value = match?.[1];
    return value === undefined ? '' : value.trim();
}

export function refusedDoor(
    answered: HttpMessage,
): Error | null {
    const status = answered.query('status').toNumber();
    if (status >= 200 && status < 300) {
        return null;
    }
    let error = 'request failed';
    if (answered.body().exists()) {
        const content = answered.body().toValue() as {
            error?: unknown,
        };
        if (typeof content.error === 'string') {
            error = content.error;
        }
    }
    if (status === 401) {
        return new UnauthorizedError(error, answered);
    }
    return new RequestError(
        error + ' ()', status, answered,
    );
}

// The password was set, or the sign-up landed, then the
// sign-in that follows it did not finish: the token door
// refused or failed the code authorize answered. The link is
// spent, so the person signs in to continue: with this
// password, or with a later one where a second link was
// redeemed at once. The cause is the token
// door's own error.
export class SignInUnfinishedError extends Error {
    constructor(cause: unknown) {
        super('sign-in did not finish after the password was set',
            { cause });
        this.name = 'SignInUnfinishedError';
    }
}

// The OAuth client id this web app authenticates as.
const WEB_CLIENT_ID = 'web-app';

// Drive the real OAuth front doors: the interactive password
// loop (/authentication/authorize) yields an authorization code,
// which /authentication/token exchanges for a signed access +
// refresh pair. Returns the credential pair, or null when the
// credentials are bad (a 401 from either door). A non-401 fault
// (a 500, a network error) is a BUG, not a wrong password — it
// propagates. The caller persists and installs the result,
// keeping this free of the global session side effect so it is
// testable.
//
// The HMAC key lives on the server. This adapter only
// drives authorize + token over the fetch facade.
export async function postPasswordLogin(
    ctx: RequestContext,
    username: string,
    password: string,
): Promise<SessionCredentials | null> {
    const authorized = await postAuthorizationCode(
        ctx,
        { method: 'password' },
        basicAuthorization(username, password),
    );
    if (authorized === null) return null;
    return await postCodeExchange(ctx, authorized);
}

// The code authorize answered, and the S256 verifier it is
// bound to.
type AuthorizedCode = {
    readonly code: string;
    readonly verifier: string;
};

// Authorize with the body fields that name a method, whose
// credentials ride `authorization` alone, under a fresh S256
// verifier. The code, or null on a 401; any other refusal
// throws through refusedDoor.
async function postAuthorizationCode(
    ctx: RequestContext,
    methodFields: Record<string, unknown>,
    authorization: string,
): Promise<AuthorizedCode | null> {
    const verifier = generateSecret();
    const challenge = bytesToBase64Url(
        await sha256Bytes(verifier),
    );
    const authorized = await ctx.POSTUnauthenticated(
        'authentication/authorize', {
            ...methodFields,
            client_id: WEB_CLIENT_ID,
            code_challenge: challenge,
            code_challenge_method: 'S256',
        },
        [['authorization', authorization]],
    );
    const authorizeRefusal = refusedDoor(authorized);
    if (authorizeRefusal instanceof UnauthorizedError) {
        return null;
    }
    if (authorizeRefusal !== null) throw authorizeRefusal;
    const code = authParam(authorized, 'code');
    if (code === null) {
        throw new Error(
            'authentication-info lacks code',
        );
    }
    return { code, verifier };
}

// Redeem an authorized code at the token door. The session,
// or null on a 401; any other refusal throws through
// refusedDoor.
async function postCodeExchange(
    ctx: RequestContext,
    authorized: AuthorizedCode,
): Promise<SessionCredentials | null> {
    const granted = await ctx.POSTUnauthenticated(
        'authentication/token', {
            grant_type: 'authorization_code',
            client_id: WEB_CLIENT_ID,
        },
        [[
            'authorization',
            basicAuthorization(
                authorized.code, authorized.verifier,
            ),
        ]],
    );
    const grantRefusal = refusedDoor(granted);
    if (grantRefusal instanceof UnauthorizedError) {
        return null;
    }
    if (grantRefusal !== null) throw grantRefusal;
    const accessToken = authParam(granted, 'access_token');
    if (accessToken === null) {
        throw new Error(
            'authentication-info lacks access_token',
        );
    }
    return {
        accessToken,
        refreshToken: ctx.session.isCookieSession()
            ? ''
            : refreshFromHeaders(granted),
    };
}

// Forgot password: ask the door to mail a link that sets the
// password of the account at `email`. The door's message
// answers, 202 whatever the address, so the answer says
// nothing about whether an account uses it. A refusal (400,
// a malformed address; 429, asked too often) throws through
// refusedDoor.
export async function postPasswordTicketRequest(
    ctx: RequestContext,
    email: string,
): Promise<HttpMessage> {
    const answered = await ctx.POSTUnauthenticated(
        'authentication/password-tickets/', { email },
    );
    const refusal = refusedDoor(answered);
    if (refusal !== null) throw refusal;
    return answered;
}

// The holder of a set-password link: authorize with method
// 'set-password', the link's token and the new password on
// the authorization line alone, then the code grant, as
// sign-in does. Null on a 401 at authorize: the link is no
// longer valid. Any other refusal there throws RequestError,
// whose status and words the page reads: 400 for the name
// rules and the minimum, 409 when the redemption was
// contended (the link stays live), 429 when throttled. Once
// authorize answers, the password is set, so a refusal or a
// fault at the token door throws SignInUnfinishedError.
// `name` is sent only when it names someone: an absent or
// empty name sends no `name` key, which the door reads as no
// name given. The caller persists the session, as for
// sign-in.
export async function postPasswordSetting(
    ctx: RequestContext,
    token: string,
    password: string,
    name: string | undefined,
): Promise<SessionCredentials | null> {
    return await postRedemption(
        ctx,
        {
            method: 'set-password',
            ...(name === undefined || name === ''
                ? {}
                : { name }),
        },
        token,
        password,
    );
}

// Sign-up, asked: the door mails a link to `email`, 202
// whatever the address, so the answer says nothing about
// whether an account uses it. A refusal (400, 429, 503)
// throws through refusedDoor.
export async function postSignUpRequest(
    ctx: RequestContext,
    email: string,
): Promise<HttpMessage> {
    const answered = await ctx.POSTUnauthenticated(
        'authentication/sign-ups/', { email },
    );
    const refusal = refusedDoor(answered);
    if (refusal !== null) throw refusal;
    return answered;
}

// Sign-up, finished: authorize with method 'sign-up', the
// link's token and the chosen password on the authorization
// line alone, and the two names in the body. Null on a 401:
// the link is no longer valid. Refusals and the unfinished
// sign-in answer as for postPasswordSetting.
export async function postSignUp(
    ctx: RequestContext,
    token: string,
    password: string,
    name: string,
    organizationName: string,
): Promise<SessionCredentials | null> {
    return await postRedemption(
        ctx,
        {
            method: 'sign-up',
            name,
            organization_name: organizationName,
        },
        token,
        password,
    );
}

// What both redemptions share once their fields are built:
// authorize with the token and password on the credential
// line, then the code grant. Null on a 401 at authorize. Once
// authorize answers, the link is spent, so a refusal or a
// fault at the token door throws SignInUnfinishedError.
async function postRedemption(
    ctx: RequestContext,
    methodFields: Record<string, unknown>,
    token: string,
    password: string,
): Promise<SessionCredentials | null> {
    const authorized = await postAuthorizationCode(
        ctx, methodFields, basicAuthorization(token, password),
    );
    if (authorized === null) return null;
    let session: SessionCredentials | null;
    try {
        session = await postCodeExchange(ctx, authorized);
    } catch (err) {
        throw new SignInUnfinishedError(err);
    }
    if (session === null) {
        throw new SignInUnfinishedError(
            new Error('the token door refused the code'),
        );
    }
    return session;
}
