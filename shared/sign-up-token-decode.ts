import { base64UrlDecode } from './base64url.ts';
import { isIdentifier } from './identifier.ts';
import { isMailbox, normalizedEmail } from './mailbox.ts';
import type { Id } from './types.ts';

export const SIGN_UP_AUDIENCE = 'fusion-angle-sign-up';

export type SignUpClaims = {
    readonly aud: typeof SIGN_UP_AUDIENCE;
    readonly email: string;
    readonly exp: number;
    readonly jti: Id;
};

const CLAIM_NAMES = ['aud', 'email', 'exp', 'jti'];

// The address a link may carry: a mailbox already
// normalized, so what is signed is what is stored and
// matched. It is judged as it stands, not normalized first:
// lowercasing can lengthen a text past what a mailbox may
// be.
export function isSignUpAddress(email: string): boolean {
    return isMailbox(email) && email === normalizedEmail(email);
}

function claimsOf(value: unknown): SignUpClaims | null {
    if (typeof value !== 'object' || value === null) {
        return null;
    }
    if (Object.keys(value).length !== CLAIM_NAMES.length) {
        return null;
    }
    const { aud, email, exp, jti } =
        value as Record<string, unknown>;
    return aud === SIGN_UP_AUDIENCE
            && typeof email === 'string' && isSignUpAddress(email)
            && typeof exp === 'number' && Number.isInteger(exp)
            && typeof jti === 'string' && isIdentifier(jti)
        ? { aud, email, exp, jti }
        : null;
}

// The claims a sign-up token states, or null when it
// states none. The signature is not judged here: the page
// reads the address to show it, and the server trusts
// nothing until api/sign-up-links.ts has verified it.
export function decodeSignUpClaims(
    token: string,
): SignUpClaims | null {
    const parts = token.split('.');
    if (parts.length !== 3) {
        return null;
    }
    try {
        return claimsOf(JSON.parse(base64UrlDecode(parts[1]!)));
    } catch (error) {
        if (error instanceof DOMException
            || error instanceof SyntaxError) {
            return null;
        }
        throw error;
    }
}
