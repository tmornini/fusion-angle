import { assertEquals } from '@std/assert';
import { handleRequest } from '../api/api.ts';
import {
    mintAccessToken,
    ANONYMOUS_ID,
    TOKEN_AUDIENCE,
} from '../api/access-token.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import { seededMockDb } from './mock-seed.ts';
import { framedRequest } from './http-fixtures.ts';
import { captureConsole } from './fixtures/console-capture.ts';
import {
    expiredToken,
    organizationToken,
} from './token-fixtures.ts';

const BASE = 'http://localhost';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';

// The gate answers before any route is matched, so the
// stream's path answers the same 401 as a routed one.
const PATHS: readonly string[] = [
    '/identities/' + ADMIN + '/notifications',
    '/organizations/' + STARK + '/ideas/',
];

const BASE64URL_ALPHABET =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    + 'abcdefghijklmnopqrstuvwxyz'
    + '0123456789-_';

// The signature's last character carries two padding bits
// a decoder may ignore, so the swap flips its top bit, which
// always lands in the signature's bytes.
function forged(token: string): string {
    const last = token.at(-1)!;
    const index = BASE64URL_ALPHABET.indexOf(last);
    const swapped = BASE64URL_ALPHABET[(index + 32) % 64]!;
    return token.slice(0, -1) + swapped;
}

async function anonymousToken(): Promise<string> {
    return mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub: ANONYMOUS_ID, roles: [], name: 'Anonymous',
        iat: 1_700_000_000, ttlSeconds: 10_000_000_000,
        jti: generateIdentifier(),
    });
}

// Each refusal logs its reason, and only the log says why:
// the pin on the reason proves each case reaches the
// refusal it names.
async function assertChallenged(
    authorization: string | undefined,
    challenge: string,
    reason: string,
): Promise<void> {
    const db = await seededMockDb();
    for (const path of PATHS) {
        const headers: Record<string, string> =
            authorization === undefined
                ? {}
                : { Authorization: authorization };
        const { result: res, calls } = await captureConsole(
            'warn',
            () => handleRequest(
                db, framedRequest(BASE + path, { headers }),
            ),
        );
        await res.body?.cancel();
        assertEquals(res.status, 401, path);
        assertEquals(
            res.headers.get('www-authenticate'),
            challenge,
            path,
        );
        assertEquals(
            calls,
            [['authentication failed', { reason }]],
            path,
        );
    }
}

Deno.test('no bearer is 401 with a Bearer challenge',
async () => {
    await assertChallenged(
        undefined,
        'Bearer realm="api"',
        'missing bearer token',
    );
});

Deno.test('an expired bearer is 401 with invalid_token',
async () => {
    await assertChallenged(
        'Bearer ' + await expiredToken(),
        'Bearer realm="api", error="invalid_token"',
        'expired',
    );
});

Deno.test('an anonymous bearer is 401 with invalid_token',
async () => {
    await assertChallenged(
        'Bearer ' + await anonymousToken(),
        'Bearer realm="api", error="invalid_token"',
        'anonymous principal not authenticated',
    );
});

Deno.test('a forged bearer is 401 with invalid_token',
async () => {
    await assertChallenged(
        'Bearer ' + forged(await organizationToken()),
        'Bearer realm="api", error="invalid_token"',
        'bad signature',
    );
});

Deno.test('a bearer that is no token is 401 with invalid_token',
async () => {
    await assertChallenged(
        'Bearer reminted-access',
        'Bearer realm="api", error="invalid_token"',
        'malformed token',
    );
});

Deno.test('a non-Bearer scheme is 401 with a Bearer challenge',
async () => {
    await assertChallenged(
        'Basic ' + btoa(ADMIN + ':secret'),
        'Bearer realm="api"',
        'missing bearer token',
    );
});
