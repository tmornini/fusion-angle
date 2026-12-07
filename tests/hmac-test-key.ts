// Mint/verify require FA_JWT_HMAC_SIGNING_KEY. Tests that
// import token-fixtures or this module get a deterministic
// key so a bare `deno test` run — skipping ./bin/test's own
// export — still signs.
// Registers the suite's hasher, scrypt at a test's cost
// (tests/scrypt-test-hash.ts), so seed/login paths that
// call hashPassword() do not throw, and the derive that
// verifies what it writes.
import {
    setPasswordHasher,
    setScryptDerive,
} from '../shared/password-hash.ts';
import { scryptDerive } from '../server/scrypt-hash.ts';
import { testScryptHash } from './scrypt-test-hash.ts';

if (
    Deno.env.get('FA_JWT_HMAC_SIGNING_KEY') === undefined
    || Deno.env.get('FA_JWT_HMAC_SIGNING_KEY') === ''
) {
    Deno.env.set(
        'FA_JWT_HMAC_SIGNING_KEY', 'test-hmac-signing-key',
    );
}
setPasswordHasher(testScryptHash);
setScryptDerive(scryptDerive);
