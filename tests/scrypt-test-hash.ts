import { scryptDerive } from '../server/scrypt-hash.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import { SCRYPT_P, SCRYPT_R } from '../shared/password-hash.ts';

// The suite's hasher for a NEW verifier: scrypt, the
// algorithm production writes, at a cost a test can pay. A
// fixture's seeded verifier stays the throwaway pbkdf2
// (testHashPassword), so a sign-in rehashes it once, as
// production rehashes a pbkdf2 secret once, and never
// rehashes what that wrote. A hasher that wrote pbkdf2
// would have every sign-in rehash, and a rehash replaces
// the credential the person's other sessions name: each
// sign-in would end them, which production never does.
const TEST_SCRYPT_LOG_N = 1;
const SALT_BYTES = 16;
const DIGEST_BYTES = 32;

export async function testScryptHash(
    plaintext: string,
): Promise<string> {
    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const digest = await scryptDerive(
        plaintext, salt, TEST_SCRYPT_LOG_N, SCRYPT_R, SCRYPT_P,
        DIGEST_BYTES,
    );
    return '$scrypt$ln=' + TEST_SCRYPT_LOG_N
        + ',r=' + SCRYPT_R
        + ',p=' + SCRYPT_P
        + '$' + bytesToBase64Url(salt)
        + '$' + bytesToBase64Url(digest);
}
