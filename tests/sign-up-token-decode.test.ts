import { assertEquals } from '@std/assert';
import { base64UrlEncode } from '../shared/base64url.ts';
import { NIL_IDENTIFIER } from '../shared/identifier.ts';
import {
    decodeSignUpClaims,
    SIGN_UP_AUDIENCE,
} from '../shared/sign-up-token-decode.ts';

const CLAIMS = {
    aud: SIGN_UP_AUDIENCE,
    email: 'walk@example.com',
    exp: 1_900_000_000,
    jti: NIL_IDENTIFIER,
};

function tokenOf(middle: string): string {
    return 'header.' + middle + '.signature';
}

function tokenWith(claims: unknown): string {
    return tokenOf(base64UrlEncode(JSON.stringify(claims)));
}

Deno.test('a well-formed token yields its claims', () => {
    assertEquals(decodeSignUpClaims(tokenWith(CLAIMS)), CLAIMS);
});

Deno.test('a token with two parts states none', () => {
    assertEquals(decodeSignUpClaims(
            'header.' + base64UrlEncode(JSON.stringify(CLAIMS))),
        null,
    );
});

Deno.test('a middle that is not base64url states none', () => {
    assertEquals(decodeSignUpClaims(tokenOf('***')), null);
});

Deno.test('a middle that is not JSON states none', () => {
    assertEquals(
        decodeSignUpClaims(tokenOf(base64UrlEncode('nope'))),
        null,
    );
});

Deno.test('a JSON array states none', () => {
    assertEquals(decodeSignUpClaims(tokenWith([CLAIMS])), null);
});

Deno.test('a payload that is no object states none', () => {
    for (const payload of [null, 7, 'text']) {
        assertEquals(decodeSignUpClaims(tokenWith(payload)), null);
    }
});

Deno.test('a missing claim states none', () => {
    for (const key of Object.keys(CLAIMS)) {
        const { [key as keyof typeof CLAIMS]: _, ...rest } =
            CLAIMS;
        assertEquals(decodeSignUpClaims(tokenWith(rest)), null);
    }
});

Deno.test('an extra claim states none', () => {
    assertEquals(
        decodeSignUpClaims(tokenWith({ ...CLAIMS, sub: 'x' })),
        null,
    );
});

Deno.test('a wrong audience states none', () => {
    assertEquals(
        decodeSignUpClaims(
            tokenWith({ ...CLAIMS, aud: 'fusion-angle' })),
        null,
    );
});

Deno.test('an email that is no mailbox states none', () => {
    assertEquals(
        decodeSignUpClaims(
            tokenWith({ ...CLAIMS, email: 'nobody' })),
        null,
    );
});

Deno.test('an exp that is no integer states none', () => {
    for (const exp of [1.5, '1900000000', null]) {
        assertEquals(
            decodeSignUpClaims(tokenWith({ ...CLAIMS, exp })),
            null,
        );
    }
});

Deno.test('a jti that is no identifier states none', () => {
    for (const jti of ['short', 7, null]) {
        assertEquals(
            decodeSignUpClaims(tokenWith({ ...CLAIMS, jti })),
            null,
        );
    }
});
