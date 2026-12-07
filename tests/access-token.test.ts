import {
    assertEquals, assertStrictEquals, assertThrows,
} from '@std/assert';
import './hmac-test-key.ts';
import {
    mintAccessToken,
    TOKEN_AUDIENCE,
    verifyAccessToken,
    latestRevocationAt,
    revokedThroughSeconds,
} from '../api/access-token.ts';
import {
    principalFromToken,
    principalFromClaims,
    decodeAccessToken,
} from '../shared/access-token-decode.ts';
import { base64UrlEncode } from '../shared/base64url.ts';
import { generateIdentifier } from '../shared/identifier.ts';

async function token(over: Partial<{
    sub: string; iat: number; ttlSeconds: number;
    organization: string; organizations: readonly string[];
    credential: string;
}> = {}): Promise<string> {
    return mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub: over.sub ?? 'XXZruirZyAOoRpNxaDnpSA',
        roles: [],
        name: 'Demo',
        iat: over.iat ?? 1_700_000_000,
        ttlSeconds: over.ttlSeconds ?? 10_000_000_000,
        jti: 'jti-test',
        ...(over.organization ? { organization: over.organization } : {}),
        ...(over.organizations ? { organizations: over.organizations } : {}),
        ...(over.credential ? { credential: over.credential } : {}),
    });
}

Deno.test('verifies a well-formed unexpired token', async () => {
    const r = await verifyAccessToken(
        await token(), 1_700_000_100);
    assertStrictEquals(r.valid, true);
    assertStrictEquals(r.valid && r.claims.sub, 'XXZruirZyAOoRpNxaDnpSA');
});

Deno.test('rejects an expired token', async () => {
    const t = await token({ iat: 1_600_000_000, ttlSeconds: 1 });
    const r = await verifyAccessToken(t, 1_700_000_000);
    assertStrictEquals(r.valid, false);
});

Deno.test('rejects a not-yet-valid token', async () => {
    const t = await token({ iat: 4_000_000_000 });
    const r = await verifyAccessToken(t, 1_700_000_000);
    assertStrictEquals(r.valid, false);
});

Deno.test('rejects a malformed token', async () => {
    assertStrictEquals(
        (await verifyAccessToken('a.b', 1_700_000_000)).valid,
        false);
});

Deno.test('rejects a tampered signature', async () => {
    const t = await token();
    const bad = t.slice(0, t.lastIndexOf('.') + 1) + 'XXXX';
    assertStrictEquals(
        (await verifyAccessToken(bad, 1_700_000_100)).valid,
        false);
});

Deno.test('decodeAccessToken does not verify the signature',
async () => {
    const t = await token();
    const cut = t.lastIndexOf('.') + 1;
    const unsigned = t.slice(0, cut) + 'XXXX';
    const claims = decodeAccessToken(unsigned);
    assertStrictEquals(claims.sub, 'XXZruirZyAOoRpNxaDnpSA');
    const r = await verifyAccessToken(
        unsigned, 1_700_000_100);
    assertStrictEquals(r.valid, false);
    assertStrictEquals(!r.valid && r.reason, 'bad signature');
});

Deno.test('rejects a tampered body — the real MAC binds it',
async () => {
    const t = await token();
    const [head, , sig] = t.split('.');
    // Re-encode escalated claims but reuse the original
    // signature: a real HMAC over the original body no longer
    // matches the forged body, so verification fails on the
    // signature (a placeholder ignoring the body would pass).
    const forgedBody = base64UrlEncode(JSON.stringify({
        sub: 'attacker', roles: ['admin'], name: 'X',
        aud: 'fusion-angle', iat: 1_700_000_000,
        nbf: 1_700_000_000, exp: 9_999_999_999, jti: 'x',
    }));
    const forged = head + '.' + forgedBody + '.' + sig;
    const r = await verifyAccessToken(forged, 1_700_000_100);
    assertStrictEquals(r.valid, false);
    assertStrictEquals(!r.valid && r.reason, 'bad signature');
});

Deno.test('rejects a token minted for a different audience', async () => {
    const header = base64UrlEncode(JSON.stringify(
        { alg: 'HS256', typ: 'JWT', kid: 'dev-co-located' }));
    const claims = base64UrlEncode(JSON.stringify({
        sub: 'XXZruirZyAOoRpNxaDnpSA', roles: [], name: 'Demo',
        aud: 'evil-site', iat: 1_700_000_000,
        nbf: 1_700_000_000, exp: 9_999_999_999,
        jti: 'x',
    }));
    const sig = base64UrlEncode('dev-co-located');
    const token = header + '.' + claims + '.' + sig;
    assertStrictEquals(
        (await verifyAccessToken(token, 1_700_000_100)).valid,
        false);
});

Deno.test('a real-signed token for a foreign audience is rejected'
    + ' at the audience gate', async () => {
    const t = await mintAccessToken({
        sub: 'XXZruirZyAOoRpNxaDnpSA', roles: [], name: 'Demo',
        iat: 1_700_000_000, ttlSeconds: 10_000_000_000,
        jti: 'jti-test', aud: 'evil-site',
    });
    const r = await verifyAccessToken(t, 1_700_000_100);
    assertStrictEquals(r.valid, false);
    assertStrictEquals(!r.valid && r.reason, 'wrong audience');
});

Deno.test('principalFromToken reads sub/roles/name', async () => {
    const p = principalFromToken(await token());
    assertStrictEquals(p.id, 'XXZruirZyAOoRpNxaDnpSA');
    assertEquals(p.roles, []);
});

Deno.test('mints and verifies an org-scoped token', async () => {
    const r = await verifyAccessToken(
        await token({ organization: '7' }), 1_700_000_100);
    assertStrictEquals(r.valid, true);
    assertStrictEquals(r.valid && r.claims.organization, '7');
});

Deno.test('a flat token carries no org claim', async () => {
    const r = await verifyAccessToken(
        await token(), 1_700_000_100);
    assertStrictEquals(r.valid && r.claims.organization, undefined);
});

Deno.test('principalFromToken reads the org claim', async () => {
    const p = principalFromToken(await token({ organization: '7' }));
    assertStrictEquals(p.organization, '7');
});

Deno.test('principalFromToken leaves org undefined when absent',
async () => {
    const p = principalFromToken(await token());
    assertStrictEquals(p.organization, undefined);
});

Deno.test('decodeAccessToken rejects a non-string org claim', () => {
    const body = base64UrlEncode(JSON.stringify({
        sub: 'XXZruirZyAOoRpNxaDnpSA', roles: [], name: 'Demo',
        aud: 'fusion-angle', organization: 7, iat: 1_700_000_000,
        nbf: 1_700_000_000, exp: 9_999_999_999, jti: 'x',
    }));
    assertThrows(
        () => decodeAccessToken('h.' + body + '.s'),
        Error, 'bad claim shape',
    );
});

Deno.test('mints and verifies an orgs-list token', async () => {
    const r = await verifyAccessToken(
        await token({ organizations: ['AjdvjuECVZEgZoFajaIEkg', '7'] })
            , 1_700_000_100);
    assertStrictEquals(r.valid, true);
    assertEquals(r.valid && r.claims.organizations
        , ['AjdvjuECVZEgZoFajaIEkg', '7']);
});

Deno.test('principalFromToken reads the orgs list', async () => {
    const p = principalFromToken(
        await token({ organizations: ['AjdvjuECVZEgZoFajaIEkg', '7'] }));
    assertEquals(p.organizations, ['AjdvjuECVZEgZoFajaIEkg', '7']);
});

Deno.test('a flat token carries no orgs list', async () => {
    const p = principalFromToken(await token());
    assertStrictEquals(p.organizations, undefined);
});

Deno.test('principalFromClaims matches principalFromToken on the'
    + ' same token', async () => {
    const variants = [
        await token(),
        await token({ organization: '7' }),
        await token({ organizations: ['AjdvjuECVZEgZoFajaIEkg', '7'] }),
        await token({ organization: '7'
            , organizations: ['AjdvjuECVZEgZoFajaIEkg', '7'] }),
    ];
    for (const t of variants) {
        const r = await verifyAccessToken(t, 1_700_000_100);
        assertStrictEquals(r.valid, true);
        assertEquals(
            r.valid && principalFromClaims(r.claims),
            principalFromToken(t),
        );
    }
});

Deno.test('decodeAccessToken rejects a non-array orgs claim',
() => {
    const body = base64UrlEncode(JSON.stringify({
        sub: 'XXZruirZyAOoRpNxaDnpSA', roles: [], name: 'Demo',
        aud: 'fusion-angle', organizations: 'nope',
        iat: 1_700_000_000, nbf: 1_700_000_000,
        exp: 9_999_999_999, jti: 'x',
    }));
    assertThrows(
        () => decodeAccessToken('h.' + body + '.s'),
        Error, 'bad claim shape',
    );
});

Deno.test('decodeAccessToken rejects non-string orgs elements',
() => {
    const body = base64UrlEncode(JSON.stringify({
        sub: 'XXZruirZyAOoRpNxaDnpSA', roles: [], name: 'Demo',
        aud: 'fusion-angle', organizations: ['AjdvjuECVZEgZoFajaIEkg', 7],
        iat: 1_700_000_000, nbf: 1_700_000_000,
        exp: 9_999_999_999, jti: 'x',
    }));
    assertThrows(
        () => decodeAccessToken('h.' + body + '.s'),
        Error, 'bad claim shape',
    );
});

Deno.test('decodeAccessToken rejects non-string roles elements',
() => {
    const body = base64UrlEncode(JSON.stringify({
        sub: 'XXZruirZyAOoRpNxaDnpSA', roles: ['admin', 7], name: 'Demo',
        aud: 'fusion-angle', iat: 1_700_000_000,
        nbf: 1_700_000_000, exp: 9_999_999_999, jti: 'x',
    }));
    assertThrows(
        () => decodeAccessToken('h.' + body + '.s'),
        Error, 'bad claim shape',
    );
});

// The credential a session was born from rides as a signed
// claim; a service's token carries none.
Deno.test('mints and verifies a token that names its credential',
async () => {
    const credential = generateIdentifier();
    const r = await verifyAccessToken(
        await token({ credential }), 1_700_000_100,
    );
    assertStrictEquals(r.valid && r.claims.credential, credential);
});

Deno.test('a token minted with no credential carries no claim',
async () => {
    const r = await verifyAccessToken(await token(), 1_700_000_100);
    assertStrictEquals(r.valid, true);
    assertStrictEquals(
        r.valid && 'credential' in r.claims, false,
    );
});

Deno.test('decodeAccessToken rejects a credential claim that is'
    + ' no non-empty string', () => {
    for (const credential of [7, '', null, ['x'], { id: 'x' }]) {
        const body = base64UrlEncode(JSON.stringify({
            sub: 'XXZruirZyAOoRpNxaDnpSA', roles: [], name: 'Demo',
            aud: 'fusion-angle', credential,
            iat: 1_700_000_000, nbf: 1_700_000_000,
            exp: 9_999_999_999, jti: 'x',
        }));
        assertThrows(
            () => decodeAccessToken('h.' + body + '.s'),
            Error, 'bad claim shape',
            JSON.stringify(credential),
        );
    }
});

Deno.test('latestRevocationAt returns the most recent stamp', () => {
    const rows = [
        { id: generateIdentifier(), identity_id: 'a',
          at: '2021-01-01T00:00:00.000000Z' },
        { id: generateIdentifier(), identity_id: 'a',
          at: '2023-06-01T00:00:00.000000Z' },
        { id: generateIdentifier(), identity_id: 'a',
          at: '2022-01-01T00:00:00.000000Z' },
    ];
    assertStrictEquals(
        latestRevocationAt(rows, 'a'),
        '2023-06-01T00:00:00.000000Z',
    );
});

Deno.test('latestRevocationAt isolates identities; null when none', () => {
    const rows = [
        { id: generateIdentifier(), identity_id: 'a',
          at: '2023-06-01T00:00:00.000000Z' },
    ];
    assertStrictEquals(latestRevocationAt(rows, 'b'), null);
});

Deno.test('revokedThroughSeconds converts the latest stamp', () => {
    const rows = [
        { id: generateIdentifier(), identity_id: 'a',
          at: '2021-01-01T00:00:00.000000Z' },
        { id: generateIdentifier(), identity_id: 'a',
          at: '2023-06-01T00:00:00.000000Z' },
    ];
    assertStrictEquals(
        revokedThroughSeconds(rows, 'a'),
        Math.floor(
            Date.parse('2023-06-01T00:00:00.000000Z') / 1000),
    );
});
