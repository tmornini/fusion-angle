import { assert, assertEquals } from '@std/assert';
import { handleRequest } from '../api/api.ts';
import { writeEventFor } from '../api/write-events.ts';
import { BackedDbAdapter } from '../api/db-backed.ts';
import type { MemoryStorageBackend } from
    '../api/backend-memory.ts';
import {
    assignOrganization,
    ORGANIZATION_TWO,
    STARK_ORGANIZATION,
} from '../api/mock-data/seed-constants.ts';
import {
    buildMembers,
    buildUnaffiliatedIdentity,
} from '../api/mock-data/members.ts';
import { basicAuthorization } from '../api/authentication.ts';
import { generateIdentifier } from '../shared/identifier.ts';
import {
    base64UrlDecode,
    bytesToBase64Url,
} from '../shared/base64url.ts';
import { sha256Bytes } from '../shared/digest.ts';
import { nowUtc } from '../shared/types.ts';
import { addUtcSeconds } from '../shared/work-order-claims.ts';
import { seededMockDb, testHashPassword } from './mock-seed.ts';
import { seedIdentityCredential } from './identity-fixtures.ts';
import {
    apiRequest,
    framedRequest,
    invitationLatched,
    presentedFields,
    refreshTokenFromSetCookie,
} from './http-fixtures.ts';
import { organizationToken } from './token-fixtures.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import {
    recordingBackend,
    rungOf,
    type RecordedStatement,
} from './fixtures/recording-backend.ts';

// Every row an operation lands carries one bell, named by
// the operation: its organization, the identities it
// concerns, and its actor. A sign-in, a refresh, and an
// exchange ring nobody.

const BASE = 'http://localhost';
const ADMIN = 'XXZruirZyAOoRpNxaDnpSA';
const ADMIN_EMAIL = buildMembers().find(
    (member) => member.id === ADMIN,
)!.email;
const PASSWORD = 'hunter2-s3cret';
const PKCE_VERIFIER = 'pkce-verifier-operation-bell';
const STARK = STARK_ORGANIZATION;
const INVITEE = buildUnaffiliatedIdentity().id;
const MEMBER_SEEDED = buildMembers().find(
    (member, index) => member.id !== ADMIN
        && assignOrganization(index) === STARK,
)!;
const MEMBER = MEMBER_SEEDED.id;
// A member of the seed's other organization, and of no
// other.
const WAYNE_MEMBER = buildMembers().find(
    (member, index) => member.id !== ADMIN
        && assignOrganization(index) === ORGANIZATION_TWO,
)!.id;
const WEEK_SECONDS = 7 * 24 * 60 * 60;
const NOBODY = '{"kind":"scoped","organizationIds":[],'
    + '"identityIds":[]}';

function scoped(
    organizationIds: readonly string[],
    identityIds: readonly string[],
): string {
    return JSON.stringify({
        kind: 'scoped', organizationIds, identityIds,
    });
}

type World = {
    readonly db: BackedDbAdapter;
    statements(): readonly RecordedStatement[];
};

async function recordedWorld(): Promise<World> {
    const seeded = await seededMockDb();
    const recording = recordingBackend(
        seeded.backend as MemoryStorageBackend,
    );
    return {
        db: new BackedDbAdapter(
            recording.backend, async () => {},
        ),
        statements: recording.statements,
    };
}

// The statements `body` ran, and only those.
async function stepOf(
    world: World,
    body: () => Promise<void>,
): Promise<readonly RecordedStatement[]> {
    const mark = world.statements().length;
    await body();
    return world.statements().slice(mark);
}

async function answered(
    response: Response,
    status: number,
): Promise<void> {
    const text = await response.text();
    assertEquals(response.status, status, text);
}

// What the rows `step` inserted under `path` rang, row by
// row.
function rungAt(
    step: readonly RecordedStatement[],
    path: string,
): readonly string[] {
    return step.flatMap((statement) =>
        statement.binds
            .filter((bind, i) => bind.path === path
                && statement.answers[i]!.inserted)
            .map((bind) => bind.notify));
}

// The password sign-in as ADMIN, through the product's own
// formers. The authorize verifies a `$pbkdf2-sha256$`
// credential seeded here, so it lands the rehash beside the
// code; the token mint then spends that code. Each has its
// own statements; the mint hands back its access token and
// the refresh token its cookie carries.
async function signIn(world: World): Promise<{
    readonly authorizeStep: readonly RecordedStatement[];
    readonly step: readonly RecordedStatement[];
    readonly access: string;
    readonly refresh: string;
}> {
    await seedIdentityCredential(
        world.db, ADMIN, generateIdentifier(),
        {
            identity_id: ADMIN,
            kind: 'password',
            status: 'set',
            at: nowUtc(),
        },
        await testHashPassword(PASSWORD),
    );
    let code = '';
    const authorizeStep = await stepOf(world, async () => {
        const response = await handleRequest(
            world.db,
            framedRequest(BASE + '/authentication/authorize', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    authorization: basicAuthorization(
                        ADMIN_EMAIL, PASSWORD,
                    ),
                },
                body: JSON.stringify({
                    method: 'password',
                    client_id: 'web',
                    code_challenge: bytesToBase64Url(
                        await sha256Bytes(PKCE_VERIFIER),
                    ),
                    code_challenge_method: 'S256',
                }),
            }),
        );
        const fields = await presentedFields(response);
        assertEquals(
            response.status, 200, JSON.stringify(fields),
        );
        code = String(fields.code);
    });
    let access = '';
    let refresh = '';
    const step = await stepOf(world, async () => {
        const response = await handleRequest(
            world.db,
            framedRequest(BASE + '/authentication/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    authorization: basicAuthorization(
                        code, PKCE_VERIFIER,
                    ),
                },
                body: JSON.stringify({
                    grant_type: 'authorization_code',
                    client_id: 'web',
                }),
            }),
        );
        const fields = await presentedFields(response);
        assertEquals(
            response.status, 200, JSON.stringify(fields),
        );
        refresh = refreshTokenFromSetCookie(response);
        access = String(fields.access_token);
    });
    return { authorizeStep, step, access, refresh };
}

// A signed JWT's `jti` claim, read without verification:
// which refresh token the sign-in handed back.
function jtiOf(token: string): string {
    const payload = token.split('.')[1]!;
    return (
        JSON.parse(base64UrlDecode(payload)) as { jti: string }
    ).jti;
}

Deno.test('a route write names its organization and actor',
async () => {
    const world = await recordedWorld();
    const token = await organizationToken(ADMIN, STARK);
    const step = await stepOf(world, async () => {
        await answered(await handleRequest(world.db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + STARK + '/ideas/'
                + generateIdentifier(),
            token,
            body: {
                title: 'Rung',
                position: 1,
                problem_statement: 'p',
                target_users: 't',
                proposed_solution: 's',
                expected_outcome: 'o',
                success_metrics: 'm',
                state: 'active',
            },
        })), 201);
    });
    assertEquals(rungOf(step), [scoped([STARK], [ADMIN])]);
});

Deno.test('an organization admin edit rings that organization',
async () => {
    const world = await recordedWorld();
    const token = await organizationToken(ADMIN, STARK);
    const step = await stepOf(world, async () => {
        const response = await handleRequest(
            world.db,
            apiRequest({
                method: 'PUT',
                path: '/identities/' + MEMBER + '/pii',
                token,
                // The member's own address: an edit cannot
                // change it.
                body: {
                    name: 'Ada',
                    email: MEMBER_SEEDED.email,
                    phone: '',
                    bio: '',
                },
            }),
        );
        await response.text();
        assert(
            response.status === 200 || response.status === 201,
            String(response.status),
        );
    });
    assertEquals(
        rungOf(step), [scoped([STARK], [MEMBER, ADMIN])],
    );
});

Deno.test('an invitation rings its organization, invitee, and'
    + ' actor',
async () => {
    const world = await recordedWorld();
    const token = await organizationToken(ADMIN, STARK);
    // The seed holds the invitee's pending Stark invitation,
    // whose repeat lands nothing: revoke it, so the
    // invitation lands a row.
    await answered(await handleRequest(
        world.db,
        await invitationLatched(world.db, apiRequest({
            method: 'PUT',
            path: '/organizations/' + STARK + '/invitations/'
                + STARK + ':' + INVITEE,
            token,
            body: { state: 'revoked', at: nowUtc() },
        })),
    ), 200);
    // An invitation mails its invitee: the door holds a sender.
    const door = mailHandler(alwaysSent);
    const at = nowUtc();
    const step = await stepOf(world, async () => {
        await answered(await door.handle(world.db, apiRequest({
            method: 'POST',
            path: '/organizations/' + STARK + '/invitations/',
            token,
            body: {
                email: buildUnaffiliatedIdentity().email,
                at,
                expiresAt: addUtcSeconds(at, WEEK_SECONDS),
            },
        })), 201);
    });
    assertEquals(
        rungOf(step), [scoped([STARK], [INVITEE, ADMIN])],
    );
});

Deno.test('every row of a membership create carries one bell',
async () => {
    const world = await recordedWorld();
    const token = await organizationToken(ADMIN, STARK);
    const NEW = generateIdentifier();
    const step = await stepOf(world, async () => {
        await answered(await handleRequest(world.db, apiRequest({
            method: 'POST',
            path: '/organizations/' + STARK + '/memberships/',
            token,
            // A person joins only by invitation: the
            // statement seats a service.
            body: {
                id: NEW,
                kind: 'service',
                membership: { type: 'member', at: nowUtc() },
                service: {
                    name: 'Nightly import',
                    description: 'Loads the ledger export',
                },
            },
        })), 201);
    });
    assert(step.flatMap((s) => s.binds).length > 1);
    assertEquals(new Set(step.flatMap((s) =>
        s.binds.map((b) => b.notify))).size, 1);
    assertEquals(rungOf(step), [scoped([STARK], [NEW, ADMIN])]);
});

Deno.test('a sign-in, a refresh, and an exchange ring nobody',
async () => {
    const world = await recordedWorld();
    const session = await signIn(world);
    assertEquals(
        rungAt(
            session.authorizeStep,
            '/authentication/authorization-codes/',
        ),
        [NOBODY],
    );
    assertEquals(
        rungAt(
            session.authorizeStep,
            '/identities/' + ADMIN + '/credentials/',
        ),
        [NOBODY],
    );
    assertEquals(rungOf(session.authorizeStep), [NOBODY]);
    assertEquals(rungOf(session.step), [NOBODY]);
    let access = '';
    const refreshStep = await stepOf(world, async () => {
        const response = await handleRequest(world.db, framedRequest(
            BASE + '/authentication/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    cookie: 'refresh_token=' + session.refresh,
                },
                body: JSON.stringify({ grant_type: 'refresh' }),
            },
        ));
        const fields = await presentedFields(response);
        assertEquals(
            response.status, 200, JSON.stringify(fields),
        );
        access = String(fields.access_token);
    });
    assertEquals(rungOf(refreshStep), [NOBODY]);
    const exchangeStep = await stepOf(world, async () => {
        await answered(await handleRequest(world.db, framedRequest(
            BASE + '/authentication/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    authorization: 'Bearer ' + access,
                },
                body: JSON.stringify({
                    grant_type: 'token-exchange',
                    organization: STARK,
                }),
            },
        )), 200);
    });
    assertEquals(rungOf(exchangeStep), [NOBODY]);
});

// A body's identity_id names no bell: a write rings its
// fenced organization, its route's identity, and its actor.

// A credential's body names its own identity_id: one that is
// not the path's is refused before anything lands, so an
// organization admin cannot ring a member of another
// organization through it.
Deno.test('a credential body identity_id names no bell',
async () => {
    const world = await recordedWorld();
    const token = await organizationToken(ADMIN, STARK);
    const step = await stepOf(world, async () => {
        const response = await handleRequest(world.db, apiRequest({
            method: 'PUT',
            path: '/identities/' + ADMIN + '/credentials/'
                + generateIdentifier(),
            token,
            // A credential over the wire is a revocation.
            body: {
                identity_id: WAYNE_MEMBER,
                kind: 'password',
                status: 'revoked',
                at: nowUtc(),
            },
        }));
        assertEquals(response.status, 400);
        assertEquals(await response.json(), {
            error: 'identity_id does not match path identity',
        });
    });
    assertEquals(rungOf(step), []);
});

// A rule that read the raw request body would carry this
// identity_id past the 8000-byte payload bound and ring
// `full`.
Deno.test('a 9000-byte body identity_id names no bell',
async () => {
    const world = await recordedWorld();
    const session = await signIn(world);
    const jti = jtiOf(session.refresh);
    const step = await stepOf(world, async () => {
        const response = await handleRequest(world.db, apiRequest({
            method: 'POST',
            path: '/identities/' + ADMIN + '/tokens/' + jti
                + '/rotation',
            token: session.access,
            body: { identity_id: 'A'.repeat(9000) },
        }));
        const text = await response.text();
        assert(
            response.status >= 200 && response.status < 300,
            response.status + ' ' + text,
        );
    });
    assertEquals(rungOf(step), [scoped([STARK], [ADMIN])]);
});

// A rule that read the raw request body through an
// identifier check would ring the member this one names.
Deno.test('a request body identity_id names no bell',
async () => {
    const world = await recordedWorld();
    const session = await signIn(world);
    const jti = jtiOf(session.refresh);
    const step = await stepOf(world, async () => {
        const response = await handleRequest(world.db, apiRequest({
            method: 'POST',
            path: '/identities/' + ADMIN + '/tokens/' + jti
                + '/rotation',
            token: session.access,
            body: { identity_id: MEMBER },
        }));
        const text = await response.text();
        assert(
            response.status >= 200 && response.status < 300,
            response.status + ' ' + text,
        );
    });
    assertEquals(rungOf(step), [scoped([STARK], [ADMIN])]);
});

Deno.test('writeEventFor names the route identity and the actor',
() => {
    assertEquals(
        writeEventFor('identities/:id/pii', [MEMBER], STARK, ADMIN),
        {
            kind: 'scoped',
            organizationIds: [STARK],
            identityIds: [MEMBER, ADMIN],
        },
    );
});
