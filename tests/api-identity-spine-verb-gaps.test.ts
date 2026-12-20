import {
    assert,
    assertEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { organizationToken, devToken } from './token-fixtures.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { seedOrganizationMember } from './root-admin-fixture.ts';
import {
    apiRequest,
    partBodiesOf,
} from './http-fixtures.ts';
import { seedIdentityProvider } from './identity-fixtures.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';

// Pins the CURRENT status of every deliberate identity-spine
// verb gap, through handleRequest, so Task 4's document-wiring
// registration (identities/:id onto the generic
// documentPutHandler) cannot silently move one — a wrong-verb
// combo shifting from 405/403 to something else would be an
// accidental route or authz change, not a wiring change. THREE
// regimes (finding 20), each dispatched a different way:
//
// (1) the route-table regime — 36 combos across the
// identity-spine route() patterns (identities, identities/:id,
// identities/:id/pii, identities/:id/credentials,
// identities/:id/credentials/:cid, identities/:id/token-
// revocations/:rid, role-grants, role-grants/:id,
// identities/:id/tokens,
// identities/:id/tokens/:jti, identities/:id/tokens/:jti/
// rotation, identities/:id/tokens/:jti/revocation,
// identities/:id/providers, identities/:id/providers/:eid):
// a matched pattern with no handler for the request's verb
// 405s via handleRequest's own per-method branch ("Method X
// not allowed on <path>"). Flat identity-tokens patterns are
// retired and assert 404. Every live pattern here is
// admin-only for any verb this suite exercises (none of their
// prefixes appear in authorization.ts's MEMBER_VERBS, aside
// from '/identities/:id/tokens/' POST and
// '/identities/:id/token-revocations' PUT, neither of
// which this regime's POST/DELETE combos exercise), so an
// admin token is required to reach the 405 branch rather
// than an earlier 403.
//
// (2) the default-organization side channel regime — 2
// combos on /identities/:id/default-organization
// (api/organization-requests.ts's
// identityDefaultOrganizationRequest): this side channel never
// calls matchRoute — it dispatches off ctx.method directly
// (GET, PUT, else) — so a POST or DELETE falls through its own
// if-chain to its OWN inline terminal: 405 "Method X not
// allowed" (no path in the message, UNLIKE the route-table
// regime's own wording). Authorized by tree ownership (the
// caller's own identity id), not the admin role policy, so a
// bare identity token reaches the 405 branch.
//
// (3) the identity-tokens authz-tier regime — GET
// /identities/:id/tokens is admin-only (absent from
// MEMBER_VERBS' '/identities/:id/tokens' entry, which lists
// only POST), so a member-tier token 403s at the authz
// layer, BEFORE matchRoute even runs. Flat GET
// /identity-tokens is RETIRED (router 404). POST
// /identities/:id/tokens/:jti/rotation and .../revocation
// DO match MEMBER_VERBS' POST entry (segment-boundary
// prefix) — a member-tier token clears that coarse policy
// check, but api/api.ts's Region B self-only guard (Task
// 12a) then 403s BEFORE any read when the path identity is
// not the actor. Naming its OWN identity still answers on
// domain terms (409 reuse for an unknown rotation jti; 404
// for an unknown revocation jti). Flat POST
// /identity-tokens/:jti/rotation is RETIRED (router 404).
// Path identity must match the jti's identity or 403; an
// absent jti GET 404s.
//
// (4) the identity-token-revocations authz-tier regime —
// 1 combo: GET identities/:id/token-revocations/:rid stays
// admin-only. PUT matches MEMBER_VERBS'
// '/identities/:id/token-revocations' PUT, so a member-tier
// token clears authz and reaches the route handler — which
// then answers on api/api.ts's Region B self-only fence
// (path identity vs actor). Flat
// /identity-token-revocations/:rid is RETIRED (router 404).
// A foreign target's 403 lives in
// tests/api-identity-token-revocations-self.test.ts.
//
// 36 + 2 + 3 + 1 = 42 combos (the brief's own estimate was ~19
// per route-table-style regime; this is the actual, execution-
// time enumeration, verified by a temporary observed-value probe
// before every assertion below was pinned, per Step 0/Step 1 of
// the task brief).

function req(
    method: string,
    path: string,
    token: string,
    body?: unknown,
): Request {
    return apiRequest({
        method,
        path,
        token,
        body,
    });
}

async function freshDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return db;
}

const OUTSIDER = 'fndCYAsXazdzMUlEGMNIZw';

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

async function assertOutside(
    res: Response, method: string, path: string,
): Promise<void> {
    assertStrictEquals(res.status, 403);
    assertEquals(await res.json(), {
        error: outside(method, path),
    });
}

function refusal(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' answers its own identity alone';
}

// ── regime 1: the route-table 405s (15 patterns, 36 combos) ──

// Task 10: PATCH alphabet — no identity-spine patch yet.
Deno.test('PATCH identities/:id on an outsider is forbidden',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const path = '/identities/' + OUTSIDER;
    const res = await handleRequest(db, req(
        'PATCH', path, token, {},
    ));
    await assertOutside(res, 'PATCH', path);
});

Deno.test('PUT identities 405s (no put handler wired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('PUT', '/identities/', token, {}),
    );
    assertStrictEquals(res.status, 405);
});

Deno.test('DELETE identities 405s (no delete handler wired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('DELETE', '/identities/', token),
    );
    assertStrictEquals(res.status, 405);
});

Deno.test('POST identities/:id on an outsider is forbidden',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const path = '/identities/' + OUTSIDER;
    const res = await handleRequest(
        db, req('POST', path, token, {}),
    );
    await assertOutside(res, 'POST', path);
});

Deno.test('DELETE identities/:id on an outsider is forbidden',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const path = '/identities/' + OUTSIDER;
    const res = await handleRequest(
        db, req('DELETE', path, token),
    );
    await assertOutside(res, 'DELETE', path);
});

Deno.test('an organization admin\'s POST of another identity\'s PII is'
    + ' the self-only 403',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const path = '/identities/' + OUTSIDER + '/pii';
    const res = await handleRequest(
        db, req('POST', path, token, {}),
    );
    assertStrictEquals(res.status, 403);
    assertEquals(await res.json(), { error: refusal('POST', path) });
});

Deno.test('PUT identity-pii 404s (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('PUT', '/identity-pii', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('POST identity-pii 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('POST', '/identity-pii', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE identity-pii 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('DELETE', '/identity-pii', token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('PUT identities/:id/credentials on an outsider'
+ ' is forbidden', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const path = '/identities/' + OUTSIDER + '/credentials/';
    const res = await handleRequest(
        db, req('PUT', path, token, {}),
    );
    await assertOutside(res, 'PUT', path);
});

Deno.test('POST identities/:id/credentials on an outsider'
+ ' is forbidden', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const path = '/identities/' + OUTSIDER + '/credentials/';
    const res = await handleRequest(
        db, req('POST', path, token, {}),
    );
    await assertOutside(res, 'POST', path);
});

Deno.test('DELETE identities/:id/credentials on an outsider'
+ ' is forbidden', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const path = '/identities/' + OUTSIDER + '/credentials/';
    const res = await handleRequest(
        db, req('DELETE', path, token),
    );
    await assertOutside(res, 'DELETE', path);
});

Deno.test('POST identities/:id/credentials/:cid on an'
+ ' outsider is forbidden', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const path = '/identities/' + OUTSIDER + '/credentials/'
        + 'WeXjAaAxGSpLpamfEuvcww';
    const res = await handleRequest(
        db, req('POST', path, token, {}),
    );
    await assertOutside(res, 'POST', path);
});

Deno.test('DELETE identities/:id/credentials/:cid on an'
+ ' outsider is forbidden', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const path = '/identities/' + OUTSIDER + '/credentials/'
        + 'WeXjAaAxGSpLpamfEuvcww';
    const res = await handleRequest(
        db, req('DELETE', path, token),
    );
    await assertOutside(res, 'DELETE', path);
});

Deno.test('POST identity-token-revocations/:id 404s'
+ ' (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'POST',
            '/identity-token-revocations/'
                + 'rOEPOcVMQdJiiiMuiiEhlg',
            token, {},
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE identity-token-revocations/:id 404s'
+ ' (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'DELETE',
            '/identity-token-revocations/'
                + 'rOEPOcVMQdJiiiMuiiEhlg',
            token,
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('PUT identity-token-revocations/:id 404s'
+ ' (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'PUT',
            '/identity-token-revocations/'
                + 'rOEPOcVMQdJiiiMuiiEhlg',
            token, {
                identity_id: 'XXZruirZyAOoRpNxaDnpSA',
                at: '2026-01-01T00:00:00.000000Z',
            },
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('GET identity-token-revocations/:id 404s'
+ ' (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('GET', '/identity-token-revocations/rOEPOcVMQdJiiiMuiiEhlg'
            , token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('POST identities/:id/token-revocations/:rid 405s'
+ ' (no post handler wired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'POST',
            '/identities/XXZruirZyAOoRpNxaDnpSA/token-revocations/'
                + 'rOEPOcVMQdJiiiMuiiEhlg',
            token, {},
        ),
    );
    assertStrictEquals(res.status, 405);
});

Deno.test('DELETE identities/:id/token-revocations/:rid 405s'
+ ' (no delete handler wired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'DELETE',
            '/identities/XXZruirZyAOoRpNxaDnpSA/token-revocations/'
                + 'rOEPOcVMQdJiiiMuiiEhlg',
            token,
        ),
    );
    assertStrictEquals(res.status, 405);
});

Deno.test('PUT role-grants 404s (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('PUT', '/role-grants', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('POST role-grants 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('POST', '/role-grants', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE role-grants 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('DELETE', '/role-grants', token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('POST role-grants/:id 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('POST', '/role-grants/sbGBwBHGVUqXkSLISjksUg', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE role-grants/:id 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('DELETE', '/role-grants/sbGBwBHGVUqXkSLISjksUg', token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('PUT identity-tokens 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('PUT', '/identity-tokens', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('POST identity-tokens 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('POST', '/identity-tokens', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE identity-tokens 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('DELETE', '/identity-tokens', token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('POST identity-tokens/:id 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('POST', '/identity-tokens/jSajolWDMnlgnKMObjGMqA', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE identity-tokens/:id 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('DELETE', '/identity-tokens/jSajolWDMnlgnKMObjGMqA', token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('GET identity-tokens/:jti/rotation 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'GET', '/identity-tokens/kMxUUYCSpGsfuBpyHiIZqA/rotation', token,
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('PUT identity-tokens/:jti/rotation 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'PUT', '/identity-tokens/kMxUUYCSpGsfuBpyHiIZqA/rotation', token
                , {},
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE identity-tokens/:jti/rotation 404s'
+ ' (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'DELETE', '/identity-tokens/kMxUUYCSpGsfuBpyHiIZqA/rotation'
                , token,
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('GET identity-tokens/:jti/revocation 404s'
+ ' (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'GET', '/identity-tokens/kMxUUYCSpGsfuBpyHiIZqA/revocation'
                , token,
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('PUT identity-tokens/:jti/revocation 404s'
+ ' (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'PUT', '/identity-tokens/kMxUUYCSpGsfuBpyHiIZqA/revocation'
                , token, {},
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE identity-tokens/:jti/revocation 404s'
+ ' (route retired)', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'DELETE', '/identity-tokens/kMxUUYCSpGsfuBpyHiIZqA/revocation'
                , token,
        ),
    );
    assertStrictEquals(res.status, 404);
});

const SARAH_PROVIDER = {
    identity_id: 'toccYYkLEABmlbpHJalgtQ',
    provider: 'google',
    provider_subject: 'sub-sarah',
    action: 'linked',
    at: '2026-01-01T00:00:00.000000Z',
};

Deno.test('GET providers of an unseated identity is forbidden',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    await seedIdentityProvider(
        db, 'toccYYkLEABmlbpHJalgtQ', generateIdentifier(),
        SARAH_PROVIDER,
    );
    const path = '/identities/toccYYkLEABmlbpHJalgtQ/providers/';
    const res = await handleRequest(
        db, req('GET', path, token),
    );
    await assertOutside(res, 'GET', path);
});

Deno.test('GET /identities/:id/providers 403s for a member'
+ ' naming another identity (absent from MEMBER_VERBS)',
async () => {
    const db = await freshDb();
    await seedOrganizationMember(db, 'toccYYkLEABmlbpHJalgtQ');
    const token = await devToken('toccYYkLEABmlbpHJalgtQ');
    const res = await handleRequest(
        db, req(
            'GET', '/identities/XXZruirZyAOoRpNxaDnpSA/providers/', token,
        ),
    );
    assertStrictEquals(res.status, 403);
});

Deno.test('GET /identity-providers is retired (router 404)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('GET', '/identity-providers', token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('GET /identity-providers/:id is retired (router 404)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    await seedIdentityProvider(
        db, 'toccYYkLEABmlbpHJalgtQ', 'jQHkoHmSUDmFPStSQgYTdA'
            , SARAH_PROVIDER,
    );
    const res = await handleRequest(
        db, req('GET', '/identity-providers/jQHkoHmSUDmFPStSQgYTdA', token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('PUT /identity-providers/:id is retired (router 404)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req(
            'PUT', '/identity-providers/jQHkoHmSUDmFPStSQgYTdA', token,
            SARAH_PROVIDER,
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('PUT identity-providers 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('PUT', '/identity-providers', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('POST identity-providers 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('POST', '/identity-providers', token, {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE identity-providers 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('DELETE', '/identity-providers', token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('POST identity-providers/:id 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('POST', '/identity-providers/jQHkoHmSUDmFPStSQgYTdA', token
            , {}),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('DELETE identity-providers/:id 404s (route retired)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('DELETE', '/identity-providers/jQHkoHmSUDmFPStSQgYTdA'
            , token),
    );
    assertStrictEquals(res.status, 404);
});

// ── regime 2: the default-organization side channel's own
// inline 405 terminal (2 combos) ──

Deno.test('POST identities/:id/default-organization 405s (side'
+ ' channel never matches routes)', async () => {
    const db = await freshDb();
    const token = await devToken('XXZruirZyAOoRpNxaDnpSA');
    const res = await handleRequest(
        db, req(
            'POST',
            '/identities/XXZruirZyAOoRpNxaDnpSA/default-organization',
            token, {},
        ),
    );
    assertStrictEquals(res.status, 405);
});

Deno.test('DELETE identities/:id/default-organization 405s (side'
+ ' channel never matches routes)', async () => {
    const db = await freshDb();
    const token = await devToken('XXZruirZyAOoRpNxaDnpSA');
    const res = await handleRequest(
        db, req(
            'DELETE',
            '/identities/XXZruirZyAOoRpNxaDnpSA/default-organization',
            token,
        ),
    );
    assertStrictEquals(res.status, 405);
});

// ── regime 3: the identity-tokens GET-admin/POST-member authz
// asymmetry (nested under the identity; flat RETIRED) ──

const TOKEN_AT = '2026-01-01T00:00:00.000000Z';
const TOKEN_JTI = generateIdentifier();
const TOKEN_CHAIN = generateIdentifier();

Deno.test('GET /identities/:id/tokens lists that identity',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const put = await handleRequest(db, req(
        'PUT', '/identities/XXZruirZyAOoRpNxaDnpSA/tokens/'
            + TOKEN_JTI,
        token, {
            jti: TOKEN_JTI, identity_id: 'XXZruirZyAOoRpNxaDnpSA',
            action: 'issued', chain_id: TOKEN_CHAIN,
            at: TOKEN_AT,
        },
    ));
    assert(put.status === 200 || put.status === 201);
    const res = await handleRequest(
        db, req('GET', '/identities/XXZruirZyAOoRpNxaDnpSA/tokens/', token),
    );
    assertStrictEquals(res.status, 200);
    const rows = await partBodiesOf<{
        readonly jti: string;
        readonly identity_id: string;
        readonly action: string;
    }>(res);
    assertStrictEquals(rows.length, 1);
    assertStrictEquals(rows[0]!.jti, TOKEN_JTI);
    assertStrictEquals(rows[0]!.identity_id, 'XXZruirZyAOoRpNxaDnpSA');
    assertStrictEquals(rows[0]!.action, 'issued');
});

Deno.test('GET /identity-tokens is retired (router 404)',
async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(
        db, req('GET', '/identity-tokens', token),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('GET /identities/:id/tokens 403s for a member-tier'
+ ' token (admin-only; absent from MEMBER_VERBS GET)',
async () => {
    const db = await freshDb();
    await seedOrganizationMember(db, 'nkgaOHZISTQrILTfPThWCA');
    const token = await organizationToken('nkgaOHZISTQrILTfPThWCA');
    const res = await handleRequest(
        db, req('GET', '/identities/XXZruirZyAOoRpNxaDnpSA/tokens/', token),
    );
    assertStrictEquals(res.status, 403);
});

Deno.test('POST /identities/:id/tokens/:jti/rotation clears'
+ ' the coarse policy check for a member-tier token'
+ ' (MEMBER_VERBS widens /identities/:id/tokens POST), and'
+ " Region B's self-only guard 403s naming another identity,"
+ ' even an unknown jti', async () => {
    const db = await freshDb();
    await seedOrganizationMember(db, 'nkgaOHZISTQrILTfPThWCA');
    const token = await organizationToken('nkgaOHZISTQrILTfPThWCA');
    const res = await handleRequest(
        db, req(
            'POST',
            '/identities/XXZruirZyAOoRpNxaDnpSA/'
                + 'tokens/WXubsOcLOMVSdMBzlNkAxQ/'
                + 'rotation',
            token, {},
        ),
    );
    assertStrictEquals(res.status, 403);
});

Deno.test('POST /identity-tokens/:jti/rotation is retired'
+ ' (router 404)', async () => {
    const db = await freshDb();
    await seedOrganizationMember(db, 'nkgaOHZISTQrILTfPThWCA');
    const token = await organizationToken('nkgaOHZISTQrILTfPThWCA');
    const res = await handleRequest(
        db, req(
            'POST', '/identity-tokens/WXubsOcLOMVSdMBzlNkAxQ/rotation',
            token, {},
        ),
    );
    assertStrictEquals(res.status, 404);
});

Deno.test('POST /identities/:id/tokens/:jti/revocation clears'
+ ' the coarse policy check for a member-tier token'
+ ' (MEMBER_VERBS widens /identities/:id/tokens POST), and'
+ " Region B's self-only guard 403s naming another identity,"
+ ' even an unknown jti', async () => {
    const db = await freshDb();
    await seedOrganizationMember(db, 'nkgaOHZISTQrILTfPThWCA');
    const token = await organizationToken('nkgaOHZISTQrILTfPThWCA');
    const res = await handleRequest(
        db, req(
            'POST',
            '/identities/XXZruirZyAOoRpNxaDnpSA/'
                + 'tokens/WXubsOcLOMVSdMBzlNkAxQ/'
                + 'revocation',
            token, {},
        ),
    );
    assertStrictEquals(res.status, 403);
});

Deno.test('POST /identity-tokens/:jti/revocation is retired'
+ ' (router 404)', async () => {
    const db = await freshDb();
    await seedOrganizationMember(db, 'nkgaOHZISTQrILTfPThWCA');
    const token = await organizationToken('nkgaOHZISTQrILTfPThWCA');
    const res = await handleRequest(
        db, req(
            'POST', '/identity-tokens/WXubsOcLOMVSdMBzlNkAxQ/revocation',
            token, {},
        ),
    );
    assertStrictEquals(res.status, 404);
});

// The caller's own token lands. Rotating it through an
// unseated path identity is the fence, before the
// unknown-jti status.
Deno.test('POST rotation of an unseated path identity'
+ ' is forbidden', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const put = await handleRequest(db, req(
        'PUT', '/identities/XXZruirZyAOoRpNxaDnpSA/tokens/'
            + 'kGolXBkfDPCBVKcZzZIHnQ',
        token, {
            jti: 'kGolXBkfDPCBVKcZzZIHnQ'
                , identity_id: 'XXZruirZyAOoRpNxaDnpSA',
            action: 'issued', chain_id: generateIdentifier(),
            at: TOKEN_AT,
        },
    ));
    assert(put.status === 200 || put.status === 201);
    await put.body?.cancel();
    const path = '/identities/toccYYkLEABmlbpHJalgtQ/tokens/'
        + 'kGolXBkfDPCBVKcZzZIHnQ/rotation';
    const res = await handleRequest(db, req(
        'POST', path, token, {},
    ));
    await assertOutside(res, 'POST', path);
});

Deno.test('GET /identities/:id/tokens/:jti 404s for an absent'
+ ' jti', async () => {
    const db = await freshDb();
    const token = await organizationToken();
    const res = await handleRequest(db, req(
        'GET',
        '/identities/XXZruirZyAOoRpNxaDnpSA/tokens/oSBUDvuXylWVkqvrVHkJtA',
        token,
    ));
    assertStrictEquals(res.status, 404);
    const body = await res.json() as { error: string };
    assertStrictEquals(
        body.error,
        'Not found: identity_tokens/oSBUDvuXylWVkqvrVHkJtA',
    );
});

// ── regime 4: the identity-token-revocations PUT-member/
// GET-admin authz asymmetry (WP8, Phase 13 Task 8; 1 combo) ──

Deno.test('PUT identities/:id/token-revocations/:rid clears'
+ ' authz for a member-tier token naming itself'
+ " (MEMBER_VERBS widens '/identities/:id/token-revocations'"
+ ' PUT) and succeeds 2xx — the path-level self/foreign'
+ ' fence lives in'
+ ' tests/api-identity-token-revocations-self.test.ts, not'
+ ' here', async () => {
    const db = await freshDb();
    await seedOrganizationMember(db, 'nkgaOHZISTQrILTfPThWCA');
    const token = await organizationToken('nkgaOHZISTQrILTfPThWCA');
    const res = await handleRequest(
        db, req(
            'PUT',
            '/identities/nkgaOHZISTQrILTfPThWCA/token-revocations/'
                + 'sUfNoilqdwesUzYTfjCaDA',
            token,
            {
                identity_id: 'nkgaOHZISTQrILTfPThWCA',
                at: '2026-01-01T00:00:00.000000Z',
            },
        ),
    );
    assertStrictEquals(res.status, 201);
});
