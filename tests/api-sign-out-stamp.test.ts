import {
    assertEquals,
    assertMatch,
    assertStrictEquals,
} from '@std/assert';
import type { MemoryDbAdapter } from '../api/db-memory.ts';
import { handleRequest } from '../api/api.ts';
import { basicAuthorization } from '../api/authentication.ts';
import {
    deriveTokenRevocation,
    SIGN_OUT_CLOCK_ALLOWANCE_SECONDS,
    deriveTokenRevocationsFor,
} from '../api/derive-identity-spine.ts';
import {
    apiRequest,
    framedRequest,
    presentedFields,
    refreshTokenFromSetCookie,
    withoutCredentialFields,
} from './http-fixtures.ts';
import {
    seededMockDb,
    testHashPassword,
} from './mock-seed.ts';
import {
    seedIdentityCredential,
    seedPersonIdentity,
} from './identity-fixtures.ts';
import { organizationToken } from './token-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { bytesToBase64Url } from '../shared/base64url.ts';
import {
    nowUtc,
    resetClock,
    setClockForTest,
} from '../shared/types.ts';

// "Sign out everywhere" stores a stamp whose `at` its writer
// chooses; every token minted up to that time is refused. A
// stamp counts no later than the moment it landed, so a date
// ahead ends what the person held and nothing after.

const BASE = 'http://localhost';
const PERSON = 'dtmZgnDBlVcoyjxKzlaKgA';
const CREDENTIAL = 'CYr8sAaDTpCQEUSZUqUxOg';
const EMAIL = 'stamped@example.com';
const PASSWORD = 'stamped-s3cret';
const STARK = 'AjdvjuECVZEgZoFajaIEkg';
const STARK_ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const AHEAD = '2099-01-01T00:00:00.000000Z';

type Session = {
    readonly access: string;
    readonly refresh: string;
};

async function personDb(): Promise<MemoryDbAdapter> {
    const db = await seededMockDb();
    await seedPersonIdentity(db, PERSON, {
        name: 'Stamped Person',
        email: EMAIL,
        phone: '+1 (555) 000-0000',
        bio: 'Signs out everywhere.',
    });
    await seedIdentityCredential(
        db, PERSON, CREDENTIAL, {
            identity_id: PERSON,
            kind: 'password',
            status: 'set',
            at: '2026-06-03T00:00:00.000000Z',
        },
        await testHashPassword(PASSWORD),
    );
    return db;
}

function tokenRequest(
    body: Record<string, unknown>,
    cookie?: string,
): Request {
    const lifted = withoutCredentialFields(body);
    return framedRequest(BASE + '/authentication/token', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...lifted.headers,
            ...(cookie === undefined ? {} : { Cookie: cookie }),
        },
        body: JSON.stringify(lifted.body),
    });
}

// A real sign-in: authorize with the password, then exchange
// the code. Returns what the exchange answered, unjudged.
async function signIn(
    db: MemoryDbAdapter,
): Promise<Response> {
    const verifier = 'verifier-' + generateIdentifier();
    const challenge = bytesToBase64Url(
        await sha256Bytes(verifier),
    );
    const authorized = await handleRequest(db, framedRequest(
        BASE + '/authentication/authorize', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                authorization: basicAuthorization(
                    EMAIL, PASSWORD,
                ),
            },
            body: JSON.stringify({
                method: 'password',
                client_id: 'web',
                code_challenge: challenge,
                code_challenge_method: 'S256',
            }),
        },
    ));
    assertStrictEquals(authorized.status, 200);
    const { code } = await presentedFields(authorized) as {
        code: string;
    };
    return await handleRequest(db, tokenRequest({
        grant_type: 'authorization_code',
        code,
        client_id: 'web',
        code_verifier: verifier,
    }));
}

async function sessionOf(
    db: MemoryDbAdapter,
): Promise<Session> {
    const exchanged = await signIn(db);
    assertStrictEquals(exchanged.status, 200);
    const body = await presentedFields(exchanged) as {
        access_token: string;
    };
    return {
        access: body.access_token,
        refresh: refreshTokenFromSetCookie(exchanged),
    };
}

async function refresh(
    db: MemoryDbAdapter,
    session: Session,
): Promise<Response> {
    return await handleRequest(db, tokenRequest(
        { grant_type: 'refresh' },
        'refresh_token=' + session.refresh,
    ));
}

function stampPath(rid: string): string {
    return '/identities/' + PERSON + '/token-revocations/' + rid;
}

async function exchange(
    db: MemoryDbAdapter,
    bearer: string,
): Promise<Response> {
    return await handleRequest(db, framedRequest(
        BASE + '/authentication/token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer ' + bearer,
            },
            body: JSON.stringify({
                grant_type: 'token-exchange',
            }),
        },
    ));
}

async function stamp(
    db: MemoryDbAdapter,
    session: Session,
    rid: string,
    at: string,
): Promise<Response> {
    return await handleRequest(db, apiRequest({
        method: 'PUT',
        path: stampPath(rid),
        token: session.access,
        body: { at },
    }));
}

// The clock the stamp and the sign-ins read, set by hand so
// no test sleeps past the stamp's own second.
function clockAt(offsetSeconds: number): void {
    const base = Date.now();
    setClockForTest(() => base + offsetSeconds * 1000);
}

Deno.test('a stamp dated ahead ends what it found and nothing'
    + ' after', async () => {
    const db = await personDb();
    try {
        await seedSeat(db, STARK, PERSON, 'member');
        clockAt(0);
        const before = await sessionOf(db);
        const put = await stamp(
            db, before, generateIdentifier(), AHEAD,
        );
        assertStrictEquals(put.status, 201);
        await put.body?.cancel();
        const old = await refresh(db, before);
        assertStrictEquals(old.status, 401);
        assertEquals(await presentedFields(old), {
            error: 'token revoked',
        });
        const oldExchange = await exchange(db, before.access);
        assertStrictEquals(oldExchange.status, 401);
        assertEquals(await presentedFields(oldExchange), {
            error: 'token revoked',
        });
        // Inside the allowance the stamp still counts: the
        // bound's cost, pinned on purpose.
        clockAt(1);
        const inside = await sessionOf(db);
        const insideRefresh = await refresh(db, inside);
        assertStrictEquals(insideRefresh.status, 401);
        assertEquals(await presentedFields(insideRefresh), {
            error: 'token revoked',
        });
        // A second past the allowance, the person is back.
        clockAt(SIGN_OUT_CLOCK_ALLOWANCE_SECONDS + 1);
        const after = await signIn(db);
        assertStrictEquals(after.status, 200);
        const fresh = await presentedFields(after) as {
            access_token: string;
        };
        const swapped = await exchange(db, fresh.access_token);
        assertStrictEquals(swapped.status, 200);
        await swapped.body?.cancel();
        const again = await refresh(db, {
            access: fresh.access_token,
            refresh: refreshTokenFromSetCookie(after),
        });
        assertStrictEquals(again.status, 200);
        await again.body?.cancel();
    } finally {
        resetClock();
    }
});

// The ledger's clock a second behind the app's: an honest
// stamp, dated the app's now, must still end a session minted
// in its last second, and its row must say the honest time.
Deno.test('an honest stamp still ends a token minted in its'
    + ' last second', async () => {
    const db = await personDb();
    try {
        const base = Date.now();
        setClockForTest(() => base - 10_000);
        const writer = await sessionOf(db);
        setClockForTest(() => base + 1_000);
        const session = await sessionOf(db);
        // A fresh clock, so the ledger's mint steps back to
        // the second before the app's.
        resetClock();
        setClockForTest(() => base);
        const honest = new Date(base + 1_000).toISOString()
            .replace('Z', '000Z');
        const put = await stamp(
            db, writer, generateIdentifier(), honest,
        );
        assertStrictEquals(put.status, 201);
        await put.body?.cancel();
        const rows = await deriveTokenRevocationsFor(db, PERSON);
        assertEquals(rows.map((row) => row.at), [honest]);
        setClockForTest(() => base + 1_000);
        const refused = await refresh(db, session);
        assertStrictEquals(refused.status, 401);
        assertEquals(await presentedFields(refused), {
            error: 'token revoked',
        });
    } finally {
        resetClock();
    }
});

Deno.test('the document reads as it was written', async () => {
    const db = await personDb();
    try {
        clockAt(0);
        const session = await sessionOf(db);
        const rid = generateIdentifier();
        const put = await stamp(db, session, rid, AHEAD);
        assertStrictEquals(put.status, 201);
        await put.body?.cancel();
        await seedSeat(db, STARK, PERSON, 'member');
        const get = await handleRequest(db, apiRequest({
            method: 'GET',
            path: stampPath(rid),
            token: await organizationToken(STARK_ADMIN, STARK),
        }));
        assertStrictEquals(get.status, 200);
        assertEquals(await get.json(), {
            id: rid, identity_id: PERSON, at: AHEAD,
        });
        assertEquals(
            await deriveTokenRevocation(db, PERSON, rid),
            { id: rid, identity_id: PERSON, at: AHEAD },
        );
    } finally {
        resetClock();
    }
});

Deno.test('a stamp dated behind is unchanged', async () => {
    const db = await personDb();
    try {
        clockAt(0);
        const session = await sessionOf(db);
        const behind = new Date(Date.now() - 86_400_000)
            .toISOString().replace('Z', '000Z');
        const put = await stamp(
            db, session, generateIdentifier(), behind,
        );
        assertStrictEquals(put.status, 201);
        await put.body?.cancel();
        const again = await refresh(db, session);
        assertStrictEquals(again.status, 200);
        await again.body?.cancel();
        const rows = await deriveTokenRevocationsFor(db, PERSON);
        assertEquals(rows.map((row) => row.at), [behind]);
    } finally {
        resetClock();
    }
});

// The gate refuses any width of `at` but six-digit zulu, and
// a capped `at` is rendered in that width too, so the reduce
// that orders rows by string still orders them by time.
Deno.test('a capped time keeps the one fixed width zulu'
    + ' form', async () => {
    const db = await personDb();
    const zulu = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
    try {
        clockAt(0);
        const session = await sessionOf(db);
        const shortWidth = await stamp(
            db, session, generateIdentifier(),
            '2099-01-01T00:00:00.000Z',
        );
        assertStrictEquals(shortWidth.status, 400);
        await shortWidth.body?.cancel();
        // Frozen, so the stamp lands in this one millisecond.
        const frozen = Date.now() + 5_000;
        setClockForTest(() => frozen);
        const put = await stamp(
            db, session, generateIdentifier(), AHEAD,
        );
        assertStrictEquals(put.status, 201);
        await put.body?.cancel();
        const rows = await deriveTokenRevocationsFor(db, PERSON);
        assertStrictEquals(rows.length, 1);
        const at = rows[0]!.at;
        assertMatch(at, zulu);
        assertStrictEquals(at, new Date(
            frozen + SIGN_OUT_CLOCK_ALLOWANCE_SECONDS * 1000,
        ).toISOString().replace('Z', '000Z'));
        assertMatch(nowUtc(), zulu);
    } finally {
        resetClock();
    }
});
