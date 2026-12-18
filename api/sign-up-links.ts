import type { DbAdapter } from './db.ts';
import { hmacSigningKeyMaterial } from './access-token.ts';
import { headDocumentOf } from './derive-documents.ts';
import {
    deriveCredentialHeadsFor,
    deriveIdentityKind,
    deriveIdentityPiiRows,
    holderOf,
    identityPrefixFor,
    latestPasswordCredential,
    piiEntityOf,
} from './derive-identity-spine.ts';
import { membershipsOfIdentity } from './memberships.ts';
import {
    PII_DOCUMENT_NAME,
    type StateSibling,
} from './message-pair.ts';
import {
    base64UrlEncode,
    base64UrlToBytes,
    bytesToBase64Url,
} from '../shared/base64url.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    decodeSignUpClaims,
    isSignUpAddress,
    SIGN_UP_AUDIENCE,
    type SignUpClaims,
} from '../shared/sign-up-token-decode.ts';
import {
    MS_PER_SECOND,
    SECONDS_PER_DAY,
    type Id,
    type IdentityPiiEntity,
} from '../shared/types.ts';

// The sign-up link's token: a JWT (RFC 7519), HS256, mailed
// to an address and stored nowhere. Its signature is all
// that stands between that address and an account, so:
//   - its key is derived from FA_JWT_HMAC_SIGNING_KEY and
//     signs nothing else, so it never verifies as an access
//     token, nor an access token as it;
//   - the verifier compares the header segment with the one
//     constant minted here and never reads `alg` from a
//     token (RFC 8725 §3.1);
//   - shape, then signature, then claims, then expiry, and
//     no database read before the signature holds.
// The "used" document, named by the token's jti, makes a
// link redeem once. It holds { exp } and no address.

export const SIGN_UP_LINKS_PATH =
    '/authentication/sign-up-links/';
export const SIGN_UP_LINK_LIFETIME_SECONDS = SECONDS_PER_DAY;

// HKDF's info (RFC 5869 §3.2): what the derived key is for.
const SIGN_UP_KEY_INFO = 'fusion-angle sign-up link';

// The one header minted, compared as its encoded segment.
// `typ` says what `aud` says again (RFC 8725 §3.11).
const HEADER_SEGMENT = base64UrlEncode(
    JSON.stringify({ alg: 'HS256', typ: 'sign-up+jwt' }),
);

// The derived key handle, memoized as a one-time Promise as
// access-token.ts memoizes its own. The secret is read
// before the Promise is made, so its absence throws and is
// never memoized.
let signUpKeyHandle: Promise<CryptoKey> | undefined;

function signUpKey(): Promise<CryptoKey> {
    if (signUpKeyHandle === undefined) {
        signUpKeyHandle = derivedSignUpKey(hmacSigningKeyMaterial());
    }
    return signUpKeyHandle;
}

// HKDF (RFC 5869) over the server's one secret, so this
// key signs sign-up links and nothing else. `salt` is
// empty: the input is already a uniform secret (§3.1).
async function derivedSignUpKey(material: string): Promise<CryptoKey> {
    const base = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(material),
        'HKDF', false, ['deriveKey'],
    );
    return crypto.subtle.deriveKey(
        {
            name: 'HKDF', hash: 'SHA-256',
            salt: new Uint8Array(),
            info: new TextEncoder().encode(SIGN_UP_KEY_INFO),
        },
        base,
        { name: 'HMAC', hash: 'SHA-256', length: 256 },
        false, ['sign', 'verify'],
    );
}

function epochSecondsOf(at: string): number {
    return Math.floor(Date.parse(at) / MS_PER_SECOND);
}

// `email` is already normalized and a mailbox: the door
// judges the address it normalized at its gate. Mint refuses
// any other rather than normalize it, since normalizing can
// lengthen a mailbox past what a mailbox may be, and a token
// that verify would refuse is a caller's fault. The refusal
// repeats nothing of the address.
export const SIGN_UP_ADDRESS_UNNORMALIZED =
    'a sign-up link names a normalized mailbox';

// A stamp that names no instant gives a link no expiry,
// which verify refuses: a caller's fault, refused alike.
export const SIGN_UP_STAMP_UNREADABLE =
    'a sign-up link is minted at a readable stamp';

export async function mintSignUpToken(
    email: string,
    requestAt: string,
): Promise<string> {
    if (!isSignUpAddress(email)) {
        throw new Error(SIGN_UP_ADDRESS_UNNORMALIZED);
    }
    const exp = epochSecondsOf(requestAt) + SIGN_UP_LINK_LIFETIME_SECONDS;
    if (!Number.isInteger(exp)) {
        throw new Error(SIGN_UP_STAMP_UNREADABLE);
    }
    const claims: SignUpClaims = {
        aud: SIGN_UP_AUDIENCE,
        email,
        exp,
        jti: generateIdentifier(),
    };
    const signingInput = HEADER_SEGMENT + '.'
        + base64UrlEncode(JSON.stringify(claims));
    const mac = await crypto.subtle.sign(
        'HMAC', await signUpKey(),
        new TextEncoder().encode(signingInput),
    );
    return signingInput + '.' + bytesToBase64Url(new Uint8Array(mac));
}

// Why a link does not redeem. The token alone says the
// first three; the ledger says the last two. A door answers
// every one alike and logs the reason.
export type SignUpRefusal =
    | 'malformed' | 'bad-signature' | 'expired'
    | 'used' | 'has-account';

export type SignUpToken =
    | { readonly kind: 'refused';
        readonly reason: SignUpRefusal }
    | { readonly kind: 'live'; readonly email: string;
        readonly jti: Id; readonly exp: number };

function refused(reason: SignUpRefusal): SignUpToken {
    return { kind: 'refused', reason };
}

// subtle.verify is the constant-time compare. A signature
// atob cannot decode is no signature of ours.
async function signatureHolds(
    signingInput: string,
    signature: string,
): Promise<boolean> {
    let signatureBytes: Uint8Array<ArrayBuffer>;
    try {
        signatureBytes = base64UrlToBytes(signature);
    } catch (error) {
        if (!(error instanceof DOMException)) throw error;
        return false;
    }
    return crypto.subtle.verify(
        'HMAC', await signUpKey(), signatureBytes,
        new TextEncoder().encode(signingInput),
    );
}

// Reads no database. `expired` is judged against the
// request's own stamp.
export async function verifySignUpToken(
    token: string,
    requestAt: string,
): Promise<SignUpToken> {
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== HEADER_SEGMENT) {
        return refused('malformed');
    }
    const signed = await signatureHolds(
        HEADER_SEGMENT + '.' + parts[1]!, parts[2]!,
    );
    if (!signed) return refused('bad-signature');
    const claims = decodeSignUpClaims(token);
    if (claims === null) return refused('malformed');
    // Only a proved "before" is live: an unreadable stamp is
    // NaN, which is before nothing.
    const live = epochSecondsOf(requestAt) < claims.exp;
    if (!live) return refused('expired');
    return {
        kind: 'live',
        email: claims.email,
        jti: claims.jti,
        exp: claims.exp,
    };
}

// What an address is to sign-up (the design's Words):
//   free       no live PII holds it;
//   unclaimed  a person holds it who has never had a
//              password credential and holds no accepted
//              seat: an invitation made them;
//   account    anyone else holds it, a service included.
export type AddressStanding =
    | { readonly kind: 'free' }
    | { readonly kind: 'unclaimed'; readonly identityId: Id;
        readonly piiHeadId: Id;
        readonly pii: IdentityPiiEntity }
    | { readonly kind: 'account' };

const FREE: AddressStanding = { kind: 'free' };
const ACCOUNT: AddressStanding = { kind: 'account' };

// Whether a person has an account: a password credential of
// any status, or an accepted seat. A person with neither was
// made by an invitation and has proved nothing. The one
// statement of who has an account: addressStandingOf asks it
// of the person holding an address, and forgot password of
// the person it would mail.
export async function personHasAccount(
    db: DbAdapter,
    identityId: Id,
): Promise<boolean> {
    const password = latestPasswordCredential(
        await deriveCredentialHeadsFor(db, identityId),
    );
    if (password !== null) return true;
    return (await membershipsOfIdentity(db, identityId)).length > 0;
}

// Reads the live PII and its holder, then the holder's
// kind, password credentials of any status, accepted seats,
// and PII head, each only while every condition before it
// holds. The reads are not one snapshot: a redemption reads
// again under the identity-creation hold, and latches the
// PII head an unclaimed standing names. A holder whose kind
// is not person, or no longer reads, has an account: an
// address no redemption may complete.
export async function addressStandingOf(
    db: DbAdapter,
    email: string,
): Promise<AddressStanding> {
    const holder = holderOf(await deriveIdentityPiiRows(db), email);
    if (holder === undefined) return FREE;
    const identityId = holder.id;
    if (await deriveIdentityKind(db, identityId) !== 'person') {
        return ACCOUNT;
    }
    if (await personHasAccount(db, identityId)) return ACCOUNT;
    const piiHead = await db.messagePairs.getHeadPair(
        identityPrefixFor(identityId), PII_DOCUMENT_NAME,
    );
    if (piiHead === null || piiHead.method !== 'PUT') return FREE;
    return {
        kind: 'unclaimed',
        identityId,
        piiHeadId: piiHead.id,
        pii: piiEntityOf(identityId, headDocumentOf(piiHead)),
    };
}

export async function signUpLinkIsUsed(
    db: DbAdapter,
    jti: Id,
): Promise<boolean> {
    return await db.messagePairs.getHeadPair(
        SIGN_UP_LINKS_PATH, jti,
    ) !== null;
}

// { exp } under a handler genesis, as a spent assertion's
// document is (ASSERTION_JTIS_PATH): a second redemption of
// one link finds its name taken, and its statement answers
// stale.
export function usedSignUpLinkSibling(
    jti: Id,
    exp: number,
): StateSibling {
    return {
        method: 'PUT',
        path: SIGN_UP_LINKS_PATH,
        name: jti,
        state: { exp },
        condition: { kind: 'genesis', declarer: 'handler' },
    };
}
