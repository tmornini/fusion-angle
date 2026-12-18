import {
    assertNotStrictEquals,
    assertStrictEquals,
} from '@std/assert';
import './hmac-test-key.ts';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { PUT } from './in-page-facade.ts';
import {
    postToken,
    type TokenResult,
} from '../api/authentication.ts';
import type { AuthMessagePairSeed } from '../api/message-pair.ts';
import {
    mintAccessToken,
    TOKEN_AUDIENCE,
} from '../api/access-token.ts';
import { nowEpochSeconds, nowUtc } from '../shared/types.ts';
import { SESSION_TTL_SECONDS } from '../api/token-lifetimes.ts';
import { claimToken, FIXTURE_CREDENTIAL } from './token-fixtures.ts';
import { seedFixtureCredential } from './identity-fixtures.ts';
import { seedRootAdmin } from './root-admin-fixture.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { seedOrganizationDocument } from
    './test-fixtures.ts';
import { operationIdHeader } from
    './operation-id-header.ts';


const USER_1 = generateIdentifier();
const USER_2 = generateIdentifier();
const ORGANIZATION_A = generateIdentifier();
const LIVE_JTI = generateIdentifier();
const LIVE_JTI_ISSUED_AT = '2019-01-01T00:00:00.000000Z';
const JAR_A_JTI = generateIdentifier();
const JAR_B_JTI = generateIdentifier();

// A revoked-but-unexpired token must not be launderable into a
// fresh valid pair by the token-exchange or refresh grants —
// 'sign out everywhere' is enforced at the gate AND on every
// mint path, not just on direct gate traffic.

// USER_1 is seated in ORGANIZATION_A alone, so its
// organization admin writes her token documents.
function adminOfA(): Promise<string> {
    return claimToken({
        organization: ORGANIZATION_A,
        organizations: [ORGANIZATION_A],
        roles: ['admin:' + ORGANIZATION_A],
    });
}

async function tokenFor(sub: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000) - 10;
    return mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub, roles: [], name: 'X',
        iat: now, ttlSeconds: 900,
        jti: generateIdentifier(),
        credential: FIXTURE_CREDENTIAL,
    });
}

// postToken is called BELOW the HTTP gate here (no handleRequest
// in this file), so this seed stands in for the one api.ts forms
// at the dedicated authentication arm for a real POST
// /authentication/token — same route fields, matching the
// seedAuthorizationCodeMessagePair idiom (api-shadow-ledger-
// tokens.test.ts). Every test below fails on revocation before
// any grant reaches formAuthMessagePair(seed, ...), so the
// fields never surface in a stored pair — this just satisfies
// postToken's own required seed parameter honestly.
function grantRequest(
    authorization?: string,
    cookie?: string,
): Request {
    const headers = new Headers();
    if (authorization !== undefined) {
        headers.set('authorization', authorization);
    }
    if (cookie !== undefined) {
        headers.set('cookie', cookie);
    }
    return new Request(
        'http://localhost/authentication/token',
        { method: 'POST', headers },
    );
}

function tokenRequestSeed(): AuthMessagePairSeed {
    return {
        requestAt: nowUtc(),
        headerFields: [],
        method: 'POST',
        pathname: '/authentication/token',
        routePattern: 'authentication/token',
        routeSegments: ['authentication', 'token'],
        pathSegments: ['authentication', 'token'],
        bodyBytes: new Uint8Array(),
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    };
}

// Below-facade pair formation (the member-fixtures.ts idiom): the
// token-exchange grant's own membership check derives from the
// message plane once memberships flips, so a raw row here would
// go derivation-invisible. Every id/field value stays IDENTICAL
// to the raw put this replaces — only the write mechanism
// changes.
async function seedMembershipPair(
    db: MemoryDbAdapter,
    _id: string,
    organization: string,
    identityId: string,
    at: string,
): Promise<void> {
    const body = {
        organization_id: organization,
        identity_id: identityId,
        type: identityId === 'XXZruirZyAOoRpNxaDnpSA' ? 'admin' : 'member',
        at,
    };
    await seedSeat(
        db,
        String(body['organization_id'] ?? body.organization_id),
        String(body['identity_id'] ?? body.identity_id),
        (body['type'] ?? body.type) as 'admin' | 'member',
        String(body['at'] ?? body.at),
    );

}

// Pair-wired the same way seedMembershipPair is above, but
// through handleRequest itself (api-token-gate.test.ts's own
// 'a logout-everywhere revokes earlier tokens' precedent) —
// Phase 13 Task 4: a raw store write would leave this
// revocation invisible to deriveTokenRevocationsFor once the
// coarse gate reads it, silently admitting a signed-out
// session. Nested PUT is admin-or-self (ROUTE_POLICY +
// Region B); the writer is ORGANIZATION_A's organization
// admin (adminOfA).
async function seedTokenRevocationPair(
    db: MemoryDbAdapter,
    id: string,
    identityId: string,
    at: string,
): Promise<void> {
    await PUT(
        db,
        'identities/' + identityId + '/token-revocations/' + id,
        { identity_id: identityId, at },
        await adminOfA(),
        operationIdHeader());
}

async function memberDb(): Promise<MemoryDbAdapter> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedRootAdmin(db);
    await seedOrganizationDocument(db, ORGANIZATION_A, 'Acme');
    await seedMembershipPair(
        db, generateIdentifier(), ORGANIZATION_A, USER_1,
        '2020-01-01T00:00:00.000000Z',
    );
    // The credential USER_1's tokens name, so only a
    // revocation refuses one here.
    await seedFixtureCredential(db, USER_1);
    return db;
}

async function revokedDb(): Promise<MemoryDbAdapter> {
    const db = await memberDb();
    // logout-everywhere as of now: every USER_1 token minted
    // before this stamp is dead.
    await seedTokenRevocationPair(
        db, 'rOEPOcVMQdJiiiMuiiEhlg', USER_1
        , nowUtc(),
    );
    return db;
}

// A live issued jti of USER_1's in the ledger, in `chainId`'s
// refresh chain. Seeded via the PUT route (not a raw store
// write, Phase 13 Task 9: the row plane no longer receives
// writes at all) — by ORGANIZATION_A's organization admin,
// the role this route needs.
async function seedLiveJti(
    db: MemoryDbAdapter,
    jti: string,
    chainId: string,
): Promise<void> {
    await PUT(db, 'identities/' + USER_1 + '/tokens/' + jti, {
        jti, identity_id: USER_1,
        action: 'issued', chain_id: chainId,
        at: LIVE_JTI_ISSUED_AT,
    }, await adminOfA(),
        operationIdHeader());
}

// The refresh grant on the cookie a jar holding `jti` sends:
// a token signed a minute ago, to its session's end.
async function refreshWith(
    db: MemoryDbAdapter,
    jti: string,
): Promise<TokenResult> {
    const token = await mintAccessToken({
        aud: TOKEN_AUDIENCE,
        sub: USER_1, roles: [], name: 'X',
        iat: nowEpochSeconds() - 60,
        ttlSeconds: SESSION_TTL_SECONDS, jti,
        credential: FIXTURE_CREDENTIAL,
    });
    return postToken(db, {
        grant_type: 'refresh',
    }, tokenRequestSeed(), grantRequest(
        undefined, 'refresh_token=' + token,
    ));
}

Deno.test('token-exchange rejects a logged-out subject token',
async () => {
    const db = await revokedDb();
    const token = await tokenFor(USER_1);
    const res = await postToken(db, {
        grant_type: 'token-exchange',
        organization: ORGANIZATION_A,
    }, tokenRequestSeed(), grantRequest(
        'Bearer ' + token,
    ));
    assertStrictEquals(res.ok, false);
    if (!res.ok) {
        assertStrictEquals(res.status, 401);
        assertStrictEquals(res.error, 'token revoked');
    }
});

Deno.test('token-exchange rejects a logged-out actor token',
async () => {
    const db = await revokedDb();
    // Distinct subject and actor: Decision 4 checks
    // subject === actor before any revocation check, so
    // a revoked actor in a cross-party exchange 403s
    // self-delegation rather than 401 token revoked.
    await seedMembershipPair(
        db, generateIdentifier(), ORGANIZATION_A, USER_2,
        '2020-01-01T00:00:00.000000Z',
    );
    const actor = await tokenFor(USER_1);
    const res = await postToken(db, {
        grant_type: 'token-exchange',
        organization: ORGANIZATION_A,
    }, tokenRequestSeed(), grantRequest(
        'Bearer ' + actor,
    ));
    assertStrictEquals(res.ok, false);
    if (!res.ok) {
        assertStrictEquals(res.status, 401);
        assertStrictEquals(res.error, 'token revoked');
    }
});

Deno.test(
    'token-exchange rejects a revoked actor jti'
        + ' with a live same-subject token',
    async () => {
        const db = memoryDbAdapter();
        await db.postSchemaCreation();
        await seedRootAdmin(db);
        await seedOrganizationDocument(
            db, ORGANIZATION_A, 'Acme',
        );
        await seedMembershipPair(
            db, generateIdentifier(), ORGANIZATION_A,
            USER_1, '2020-01-01T00:00:00.000000Z',
        );
        const actorJti = generateIdentifier();
        const iat = Math.floor(Date.now() / 1000) - 10;
        const subject = await tokenFor(USER_1);
        const actor = await mintAccessToken({
            aud: TOKEN_AUDIENCE,
            sub: USER_1, roles: [], name: 'X',
            iat, ttlSeconds: 900, jti: actorJti,
        });
        assertNotStrictEquals(subject, actor);
        // Per-jti revoke of the actor document only —
        // logout-everywhere is per-identity and would
        // 401 subjectRev first.
        await PUT(db, 'identities/' + USER_1
            + '/tokens/' + actorJti, {
            jti: actorJti, identity_id: USER_1,
            action: 'revoked',
            chain_id: generateIdentifier(),
            at: nowUtc(),
        }, await adminOfA(),
            operationIdHeader());
        const res = await postToken(db, {
            grant_type: 'token-exchange',
            organization: ORGANIZATION_A,
        }, tokenRequestSeed(), grantRequest(
            'Bearer ' + actor,
        ));
        assertStrictEquals(res.ok, false);
        if (!res.ok) {
            assertStrictEquals(res.status, 401);
            assertStrictEquals(
                res.error, 'token chain revoked',
            );
        }
    },
);

Deno.test('refresh rejects a logged-out token', async () => {
    const db = await revokedDb();
    const token = await tokenFor(USER_1);
    const res = await postToken(db, {
        grant_type: 'refresh',
    }, tokenRequestSeed(), grantRequest(
        undefined, 'refresh_token=' + token,
    ));
    assertStrictEquals(res.ok, false);
    if (!res.ok) assertStrictEquals(res.status, 401);
});

Deno.test('refresh on a logged-out but live jti is the'
    + ' revocation, not reuse', async () => {
    const db = await revokedDb();
    // A LIVE issued jti in the ledger: without the
    // logout-everywhere stamp this would rotate cleanly, so
    // the ONLY thing that can reject it is the revoked-through
    // branch — pinning that branch, not the reuse path.
    await seedLiveJti(db, LIVE_JTI, 'WeXjAaAxGSpLpamfEuvcww');
    const res = await refreshWith(db, LIVE_JTI);
    assertStrictEquals(res.ok, false);
    if (!res.ok) {
        assertStrictEquals(res.status, 401);
        assertStrictEquals(res.error, 'token revoked');
    }
});

// Two jars are two sign-ins: each holds its own jti in its own
// refresh chain, so nothing jar A's sign-out could do to a
// chain reaches jar B. Only the identity-wide stamp does.
Deno.test("a sign-out in one jar refuses the same"
    + " identity's refresh in another", async () => {
    // Control: unrevoked, jar B's token refreshes.
    const live = await memberDb();
    await seedLiveJti(live, JAR_B_JTI, generateIdentifier());
    assertStrictEquals(
        (await refreshWith(live, JAR_B_JTI)).ok, true);

    const db = await memberDb();
    await seedLiveJti(db, JAR_A_JTI, generateIdentifier());
    await seedLiveJti(db, JAR_B_JTI, generateIdentifier());
    // Jar A signs out: one stamp, for the identity.
    await seedTokenRevocationPair(
        db, generateIdentifier(), USER_1, nowUtc());
    const refused = await refreshWith(db, JAR_B_JTI);
    assertStrictEquals(refused.ok, false);
    if (!refused.ok) {
        assertStrictEquals(refused.status, 401);
        assertStrictEquals(refused.error, 'token revoked');
    }
});
