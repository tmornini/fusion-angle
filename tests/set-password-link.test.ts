import { assert, assertEquals } from '@std/assert';
import { base64UrlEncode } from '../shared/base64url.ts';
import { NIL_IDENTIFIER } from '../shared/identifier.ts';
import { SIGN_UP_AUDIENCE } from '../shared/sign-up-token-decode.ts';
import {
    ORGANIZATION_NAME_REFUSED,
    PERSON_NAME_REFUSED,
} from '../shared/text-rules.ts';
import {
    HTTP_BAD_REQUEST,
    HTTP_CONFLICT,
    RequestError,
} from '../shared/http-errors.ts';
import { responseMessage } from './fixtures/response-message.ts';
import {
    carriesToken,
    kindOf,
    LINK_WORDS,
    linkOf,
    nameFieldRefusedBy,
    withoutToken,
} from '../web-app/auth/set-password.ts';

const TICKET = 'a'.repeat(43);
const ADDRESS = 'stranger@example.com';

function signUpTokenWith(claims: unknown): string {
    return 'eyJhbGciOiJIUzI1NiJ9.'
        + base64UrlEncode(JSON.stringify(claims))
        + '.c2lnbmF0dXJl';
}

const SIGN_UP_TOKEN = signUpTokenWith({
    aud: SIGN_UP_AUDIENCE,
    email: ADDRESS,
    exp: 1_900_000_000,
    jti: NIL_IDENTIFIER,
});

function refusalOf(status: number, error: string): RequestError {
    return new RequestError(
        error, status, responseMessage({ error }, {}, status),
    );
}

Deno.test('a ticket link reads as it does today', () => {
    assertEquals(linkOf('#token=' + TICKET), {
        kind: 'set-password', token: TICKET, nameHinted: false,
    });
    assertEquals(linkOf('#token=' + TICKET + '&name'), {
        kind: 'set-password', token: TICKET, nameHinted: true,
    });
});

Deno.test('a sign-up link reads its token and address', () => {
    assertEquals(linkOf('#sign-up=' + SIGN_UP_TOKEN), {
        kind: 'sign-up', token: SIGN_UP_TOKEN, address: ADDRESS,
    });
});

Deno.test('a sign-up link with damaged claims reads null', () => {
    assertEquals(
        linkOf('#sign-up=' + signUpTokenWith({ email: ADDRESS })),
        null,
    );
    assertEquals(linkOf('#sign-up=not.a-token'), null);
});

Deno.test('a sign-up token no credential line carries reads null',
() => {
    const [header, claims, signature] = SIGN_UP_TOKEN.split('.');
    assertEquals(
        linkOf('#sign-up=' + header + ':.' + claims + '.'
            + signature),
        null,
    );
});

Deno.test('an empty sign-up token reads null', () => {
    assertEquals(linkOf('#sign-up='), null);
});

Deno.test('a link naming both kinds reads null', () => {
    assertEquals(
        linkOf('#token=' + TICKET + '&sign-up=' + SIGN_UP_TOKEN),
        null,
    );
});

Deno.test('an empty fragment reads null', () => {
    assertEquals(linkOf(''), null);
    assertEquals(linkOf('#'), null);
});

Deno.test('a damaged link is refused in its own kind', () => {
    assertEquals(kindOf('#sign-up=not.a-token'), 'sign-up');
    assertEquals(kindOf('#sign-up='), 'sign-up');
    assertEquals(kindOf('#token=abc'), 'set-password');
    assertEquals(kindOf(''), 'set-password');
});

Deno.test('a sign-up key without its token is a spent sign-up',
() => {
    for (const fragment of ['#sign-up', '#sign-up=']) {
        assertEquals(kindOf(fragment), 'sign-up');
        assertEquals(linkOf(fragment), null);
    }
});

Deno.test('a fragment carrying either token starts the page over',
() => {
    for (const fragment of [
        '#token=' + TICKET,
        '#token=' + TICKET + '&name',
        '#token=abc',
        '#sign-up=' + SIGN_UP_TOKEN,
        '#sign-up=not.a-token',
        '#token=' + TICKET + '&sign-up=' + SIGN_UP_TOKEN,
    ]) {
        assertEquals(carriesToken(fragment), true, fragment);
    }
});

Deno.test('a fragment carrying no token leaves the page be', () => {
    for (const fragment of [
        '', '#', '#elsewhere', '#name', '#token', '#token=',
        '#sign-up', '#sign-up=', '#token=&sign-up=',
    ]) {
        assertEquals(carriesToken(fragment), false, fragment);
    }
});

const PAGE = 'https://fusionangle.com/auth/set-password.html';

Deno.test('a sign-up link leaves only its key in the address',
() => {
    assertEquals(
        withoutToken(
            PAGE + '?from=mail#sign-up=' + SIGN_UP_TOKEN, 'sign-up',
        ),
        PAGE + '?from=mail#sign-up',
    );
});

Deno.test('a ticket link leaves no fragment in the address', () => {
    assertEquals(
        withoutToken(
            PAGE + '?from=mail#token=' + TICKET + '&name',
            'set-password',
        ),
        PAGE + '?from=mail',
    );
});

Deno.test('each link kind titles its own form', () => {
    assertEquals(LINK_WORDS['set-password'].heading,
        'Set your password');
    assertEquals(LINK_WORDS['sign-up'].heading,
        'Finish signing up');
    assertEquals(LINK_WORDS['sign-up'].unfinished,
        'Your account was created, but sign-in did not finish.');
});

Deno.test('a spent ticket link offers to ask again alone', () => {
    const refusal = String(LINK_WORDS['set-password'].refusal);
    assert(refusal.includes('This link is no longer valid.'));
    assert(refusal.includes('id="ask-again"'));
    assert(refusal.includes('mode=forgot'));
    assert(!refusal.includes('id="sign-in"'));
});

Deno.test('a spent sign-up link offers sign in, then ask again',
() => {
    const refusal = String(LINK_WORDS['sign-up'].refusal);
    assert(refusal.includes('This link is no longer valid.'));
    const signIn = refusal.indexOf('id="sign-in"');
    const askAgain = refusal.indexOf('id="ask-again"');
    assert(signIn !== -1 && askAgain > signIn);
    assert(refusal.includes('mode=sign-up'));
});

Deno.test('a refused name marks the field it names', () => {
    assertEquals(
        nameFieldRefusedBy(
            refusalOf(HTTP_BAD_REQUEST, PERSON_NAME_REFUSED),
        )?.id,
        'name',
    );
    assertEquals(
        nameFieldRefusedBy(
            refusalOf(HTTP_BAD_REQUEST, ORGANIZATION_NAME_REFUSED),
        )?.id,
        'organization-name',
    );
});

Deno.test('no other refusal marks a name field', () => {
    assertEquals(
        nameFieldRefusedBy(
            refusalOf(HTTP_CONFLICT, PERSON_NAME_REFUSED),
        ),
        undefined,
    );
    assertEquals(
        nameFieldRefusedBy(
            refusalOf(HTTP_BAD_REQUEST, 'something else'),
        ),
        undefined,
    );
});
