import {
    assert,
    assertEquals,
    assertExists,
    assertNotEquals,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import {
    handleRequest,
    MEMBER_DETAIL_WRITES,
} from '../api/api.ts';
import { matchRoute, routes } from '../api/routes.ts';
import { routePatternOf } from '../api/route-surface.ts';
import { pathSegmentsOf } from '../api/path-segments.ts';
import { wholeAnswerOf } from './fixtures/whole-answer.ts';
import { alwaysSent } from '../api/mail-memory.ts';
import { mailHandler } from './fixtures/mail-handler.ts';
import { canonicalPath } from '../api/message-pair.ts';
import { credentialsPrefixFor } from
    '../api/derive-identity-spine.ts';
import {
    claimToken,
    organizationToken,
} from './token-fixtures.ts';
import { seedOrganizationDocument } from
    './test-fixtures.ts';
import {
    seedPersonIdentity,
    seedServiceIdentity,
} from './identity-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { acceptBodyOf } from './membership-fixtures.ts';
import {
    apiRequest,
    invitationLatched,
    partBodiesOf,
    presentedFields,
    withoutCredentialFields,
} from './http-fixtures.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';

const ADMIN_B = 'XXZruirZyAOoRpNxaDnpSA';
const AT = '2026-01-01T00:00:00.000000Z';
const SECRET = 'fence-secret';
const SELF_TREE =
    'forbidden: an identity may act only'
    + ' within its own tree';
const SERVICE_KIND =
    'client registration requires a'
    + " kind-'service' identity";
const INVITEE_ONLY = 'forbidden: only the invitee may accept';
const REGISTRATION = {
    grant_types: 'client_credentials',
    redirect_uris: '',
    jwks: '{"keys":[]}',
    aud: 'fusion-angle',
    status: 'active',
};

type World = {
    readonly db: MemoryDbAdapter;
    readonly organizationA: string;
    readonly organizationB: string;
    readonly adminA: string;
    readonly memberA: string;
    readonly adminB: string;
    readonly memberB: string;
    readonly memberAEmail: string;
    readonly memberBEmail: string;
};

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

function seatedElsewhere(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity seated in another'
        + ' organization, which it alone may change';
}

async function pairCount(
    db: MemoryDbAdapter,
): Promise<number> {
    return (await db.messagePairs.getAll()).length;
}

// The whole ledger, which an erasure changes without
// changing its count.
async function ledger(db: MemoryDbAdapter): Promise<string> {
    return JSON.stringify(await db.messagePairs.getAll());
}

async function adminToken(org: string): Promise<string> {
    return organizationToken(ADMIN_B, org);
}

async function memberToken(
    id: string, org: string,
): Promise<string> {
    return organizationToken(id, org);
}

function adminAToken(fx: World): Promise<string> {
    return claimToken({
        sub: fx.adminA,
        organization: fx.organizationA,
        organizations: [fx.organizationA],
        roles: ['admin:' + fx.organizationA],
    });
}

async function world(): Promise<World> {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    const organizationA = generateIdentifier();
    const organizationB = generateIdentifier();
    const adminA = generateIdentifier();
    const memberA = generateIdentifier();
    const memberB = generateIdentifier();
    const memberAEmail = 'member-a@a.test';
    const memberBEmail = 'member-b@b.test';
    await seedOrganizationDocument(db, organizationA, 'Alpha');
    await seedOrganizationDocument(db, organizationB, 'Beta');
    await seedPersonIdentity(db, adminA, {
        name: 'Admin A', email: 'admin-a@a.test',
        phone: '', bio: '',
    });
    await seedPersonIdentity(db, memberA, {
        name: 'Member A', email: memberAEmail,
        phone: '', bio: '',
    });
    await seedPersonIdentity(db, ADMIN_B, {
        name: 'Admin B', email: 'admin-b@b.test',
        phone: '', bio: '',
    });
    await seedPersonIdentity(db, memberB, {
        name: 'Member B', email: memberBEmail,
        phone: '', bio: '',
    });
    await seedSeat(db, organizationA, adminA, 'admin', AT);
    await seedSeat(db, organizationA, memberA, 'member', AT);
    await seedSeat(db, organizationB, ADMIN_B, 'admin', AT);
    await seedSeat(db, organizationB, memberB, 'member', AT);
    return {
        db, organizationA, organizationB, adminA, memberA,
        adminB: ADMIN_B, memberB,
        memberAEmail, memberBEmail,
    };
}

async function call(
    db: MemoryDbAdapter,
    method: string,
    path: string,
    token: string,
    body?: unknown,
    headers?: Readonly<Record<string, string>>,
): Promise<{ status: number; error: string }> {
    const response = await handleRequest(
        db, apiRequest({
            method, path, token, body,
            ...(headers !== undefined ? { headers } : {}),
        }),
    );
    const status = response.status;
    const text = await response.text();
    if (status < 400 || text === '') {
        return { status, error: '' };
    }
    const parsed = JSON.parse(text) as { error?: string };
    return { status, error: parsed.error ?? '' };
}

// An answer whole: its status and its body, parsed when it
// is JSON.
type Answer = { readonly status: number; readonly body: unknown };

async function answer(
    db: MemoryDbAdapter,
    method: string,
    path: string,
    token: string,
    body?: unknown,
): Promise<Answer> {
    return answerOf(await handleRequest(
        db, apiRequest({ method, path, token, body }),
    ));
}

async function answerOf(response: Response): Promise<Answer> {
    const text = await response.text();
    const type = response.headers.get('content-type');
    const json = type !== null && type.includes('json');
    return {
        status: response.status,
        body: json ? JSON.parse(text) : text,
    };
}

Deno.test('an organization admin cannot revoke a password'
    + ' on another organization', async () => {
    const fx = await world();
    const cid = generateIdentifier();
    const path = '/identities/' + fx.memberA
        + '/credentials/' + cid;
    const before = (await fx.db.messagePairs
        .getCollectionPairs(
            credentialsPrefixFor(fx.memberA),
        )).length;
    const put = await call(
        fx.db, 'PUT', path,
        await adminToken(fx.organizationB),
        {
            identity_id: fx.memberA,
            kind: 'password',
            status: 'revoked',
            at: AT,
        },
    );
    assertStrictEquals(put.status, 403);
    assertStrictEquals(put.error, outside('PUT', path));
    assertStrictEquals(
        (await fx.db.messagePairs.getCollectionPairs(
            credentialsPrefixFor(fx.memberA),
        )).length,
        before,
    );
    const lifted = withoutCredentialFields({
        method: 'password',
        username: fx.memberAEmail,
        password: SECRET,
        client_id: 'web',
        code_challenge: 'challenge',
        code_challenge_method: 'S256',
    });
    const login = await handleRequest(fx.db, apiRequest({
        method: 'POST',
        path: '/authentication/authorize',
        body: lifted.body,
        headers: lifted.headers,
    }));
    assertStrictEquals(login.status, 401);
    const fields = await presentedFields(login);
    assertEquals(fields.code, undefined);
    assertEquals(fields.error, 'invalid_grant');
    const codes = await fx.db.messagePairs
        .getCollectionPairs(canonicalPath(
            undefined, '/authentication/authorize/',
        ));
    assertStrictEquals(codes.length, 0);
});

// B's organization admin seats an identity of A's in B: a
// PUT on a membership never written, which no PUT creates.
async function seatInB(
    fx: World,
    identity: string,
): Promise<{ status: number; error: string }> {
    const name = membershipNameOf(fx.organizationB, identity);
    return call(
        fx.db, 'PUT',
        '/organizations/' + fx.organizationB
            + '/invitations/' + name,
        await adminToken(fx.organizationB),
        { state: 'accepted', type: 'member', at: AT },
        { 'If-None-Match': '*' },
    );
}

Deno.test('an organization admin cannot seat a person to'
    + ' reach her PII', async () => {
    const fx = await world();
    const token = await adminToken(fx.organizationB);
    const piiPath = '/identities/' + fx.memberA + '/pii';
    const before = await pairCount(fx.db);
    const seat = await seatInB(fx, fx.memberA);
    assertEquals(seat, {
        status: 404,
        error: 'Not found: invitations/'
            + membershipNameOf(fx.organizationB, fx.memberA),
    });
    const read = await call(fx.db, 'GET', piiPath, token);
    assertEquals(read, {
        status: 403, error: outside('GET', piiPath),
    });
    const erase = await call(fx.db, 'DELETE', piiPath, token);
    assertEquals(erase, {
        status: 403, error: outside('DELETE', piiPath),
    });
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test('an invitation revoked cannot be seated to reach'
    + ' PII', async () => {
    const fx = await world();
    const token = await adminToken(fx.organizationB);
    const name = membershipNameOf(fx.organizationB, fx.memberA);
    const path = '/organizations/' + fx.organizationB
        + '/invitations/' + name;
    const invited = await mailHandler(alwaysSent).handle(
        fx.db, apiRequest({
            method: 'POST',
            path: '/organizations/' + fx.organizationB
                + '/invitations/',
            token,
            body: {
                email: fx.memberAEmail,
                at: AT,
                expiresAt: '2099-12-31T00:00:00.000000Z',
            },
        }),
    );
    assertStrictEquals(invited.status, 201);
    const created = await invited.json() as {
        identity_id?: string;
    };
    assertStrictEquals(created.identity_id, fx.memberA);
    const revoked = await handleRequest(
        fx.db, await invitationLatched(
            fx.db, apiRequest({
                method: 'PUT', path, token,
                body: { state: 'revoked', at: AT },
            }),
        ),
    );
    assertStrictEquals(revoked.status, 200);
    await revoked.body?.cancel();
    const before = await pairCount(fx.db);
    const accepted = await handleRequest(
        fx.db, await invitationLatched(
            fx.db, apiRequest({
                method: 'PUT', path, token,
                body: {
                    state: 'accepted', type: 'member', at: AT,
                },
            }),
        ),
    );
    const seat = {
        status: accepted.status,
        error: (await accepted.json() as {
            error?: string;
        }).error ?? '',
    };
    assertEquals(seat, {
        status: 409,
        error: 'no transition from revoked to accepted'
            + ' for the admin',
    });
    const piiPath = '/identities/' + fx.memberA + '/pii';
    const credentialsPath = '/identities/' + fx.memberA
        + '/credentials/';
    assertEquals(
        await call(fx.db, 'GET', piiPath, token),
        { status: 403, error: outside('GET', piiPath) },
    );
    assertEquals(
        await call(fx.db, 'GET', credentialsPath, token),
        {
            status: 403,
            error: outside('GET', credentialsPath),
        },
    );
    assertEquals(
        await call(fx.db, 'DELETE', piiPath, token),
        { status: 403, error: outside('DELETE', piiPath) },
    );
    assertStrictEquals(await pairCount(fx.db), before);
});

Deno.test("B's organization admin cannot write A's service"
    + ' registration', async () => {
    const fx = await world();
    const service = generateIdentifier();
    await seedServiceIdentity(fx.db, service);
    await seedSeat(
        fx.db, fx.organizationA, service, 'member', AT,
    );
    const registrationPath = '/identities/' + service
        + '/registration';
    const before = await pairCount(fx.db);
    const seat = await seatInB(fx, service);
    assertEquals(seat, {
        status: 404,
        error: 'Not found: invitations/'
            + membershipNameOf(fx.organizationB, service),
    });
    const write = await call(
        fx.db, 'PUT', registrationPath,
        await adminToken(fx.organizationB), REGISTRATION,
    );
    assertEquals(write, {
        status: 403, error: outside('PUT', registrationPath),
    });
    assertStrictEquals(await pairCount(fx.db), before);
});

type Hop = {
    readonly label: string;
    readonly method: string;
    readonly pathOf: (id: string) => string;
    readonly bodyOf?: (id: string) => Record<string, unknown>;
    // An invitation's answer names the head it changes.
    readonly latched?: true;
    readonly coMember: number;
    readonly coMemberError?: string;
    // The 403 every caller but the path's identity is
    // answered on a route the identity fence keeps for that
    // identity alone, before it reads anything of it.
    readonly selfOnly?: true;
};

// The 403 a caller who is not the path's identity is
// answered on a self-only route.
function selfOnly(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' answers its own identity alone';
}

// The ids the hops name below an identity.
type HopIds = {
    readonly cred: string;
    readonly rid: string;
    readonly jti: string;
    readonly rotate: string;
    readonly revoke: string;
    readonly provider: string;
    readonly chain: string;
    readonly etag: string;
};

function hopIds(): HopIds {
    return {
        cred: generateIdentifier(),
        rid: generateIdentifier(),
        jti: generateIdentifier(),
        rotate: generateIdentifier(),
        revoke: generateIdentifier(),
        provider: generateIdentifier(),
        chain: generateIdentifier(),
        etag: generateIdentifier(),
    };
}

// A request on each route and verb under identities/:id of
// memberA or memberB, with a body that lands, and what B's
// organization admin is answered for memberB. The erasure
// is last, since it ends the PII the hops before it read.
function identityHops(fx: World, ids: HopIds): readonly Hop[] {
    const ownSeat = (id: string): string =>
        id === fx.memberA
            ? membershipNameOf(fx.organizationA, fx.memberA)
            : membershipNameOf(fx.organizationB, id);
    const ownEmail = (id: string): string =>
        id === fx.memberA ? fx.memberAEmail : fx.memberBEmail;
    return [
        {
            label: 'GET identity',
            method: 'GET',
            pathOf: (id) => '/identities/' + id,
            coMember: 200,
        },
        {
            label: 'PUT identity',
            method: 'PUT',
            pathOf: (id) => '/identities/' + id,
            bodyOf: () => ({ kind: 'person' }),
            coMember: 200,
        },
        {
            label: 'GET pii',
            method: 'GET',
            pathOf: (id) => '/identities/' + id + '/pii',
            coMember: 200,
        },
        {
            label: 'PUT pii',
            method: 'PUT',
            pathOf: (id) => '/identities/' + id + '/pii',
            bodyOf: (id) => ({
                name: 'Renamed',
                email: ownEmail(id),
                phone: '',
                bio: '',
            }),
            coMember: 200,
        },
        {
            label: 'GET credentials',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/credentials/',
            coMember: 204,
        },
        {
            label: 'PUT credential',
            method: 'PUT',
            pathOf: (id) =>
                '/identities/' + id + '/credentials/'
                + ids.cred,
            bodyOf: (id) => ({
                identity_id: id,
                kind: 'password',
                status: 'revoked',
                at: AT,
            }),
            coMember: 201,
        },
        {
            label: 'GET registration',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/registration',
            coMember: 400,
            coMemberError: SERVICE_KIND,
        },
        {
            label: 'PUT registration',
            method: 'PUT',
            pathOf: (id) =>
                '/identities/' + id + '/registration',
            bodyOf: () => REGISTRATION,
            coMember: 400,
            coMemberError: SERVICE_KIND,
        },
        {
            label: 'DELETE registration',
            method: 'DELETE',
            pathOf: (id) =>
                '/identities/' + id + '/registration',
            coMember: 404,
        },
        {
            label: 'PUT token revocation',
            method: 'PUT',
            pathOf: (id) =>
                '/identities/' + id
                + '/token-revocations/' + ids.rid,
            bodyOf: () => ({ at: AT }),
            coMember: 201,
        },
        {
            label: 'GET tokens',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/tokens/',
            coMember: 204,
        },
        {
            label: 'PUT token',
            method: 'PUT',
            pathOf: (id) =>
                '/identities/' + id + '/tokens/' + ids.jti,
            bodyOf: () => ({
                action: 'issued',
                chain_id: ids.chain,
                at: AT,
            }),
            coMember: 201,
        },
        {
            label: 'POST rotation',
            method: 'POST',
            pathOf: (id) =>
                '/identities/' + id + '/tokens/'
                + ids.rotate + '/rotation',
            bodyOf: () => ({}),
            coMember: 409,
        },
        {
            label: 'POST revocation',
            method: 'POST',
            pathOf: (id) =>
                '/identities/' + id + '/tokens/'
                + ids.revoke + '/revocation',
            bodyOf: () => ({}),
            coMember: 404,
        },
        {
            label: 'GET providers',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/providers/',
            coMember: 204,
        },
        {
            label: 'PUT provider',
            method: 'PUT',
            pathOf: (id) =>
                '/identities/' + id + '/providers/'
                + ids.provider,
            bodyOf: () => ({
                provider: 'local',
                provider_subject: 'subject',
                action: 'linked',
                at: AT,
            }),
            coMember: 201,
        },
        {
            label: 'GET default organization',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id
                + '/default-organization',
            coMember: 403,
            coMemberError: SELF_TREE,
        },
        {
            label: 'PUT default organization',
            method: 'PUT',
            pathOf: (id) =>
                '/identities/' + id
                + '/default-organization',
            bodyOf: () => ({
                organization_id: fx.organizationB,
            }),
            coMember: 403,
            coMemberError: SELF_TREE,
        },
        {
            label: 'GET organizations',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/organizations/',
            coMember: 403,
        },
        {
            label: 'GET invitations',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/invitations/',
            coMember: 403,
        },
        {
            label: 'GET invitation',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/invitations/'
                + ownSeat(id),
            coMember: 403,
        },
        {
            label: 'PUT invitation',
            method: 'PUT',
            pathOf: (id) =>
                '/identities/' + id + '/invitations/'
                + ownSeat(id),
            bodyOf: () => acceptBodyOf(AT),
            latched: true,
            coMember: 403,
            coMemberError: INVITEE_ONLY,
        },
        {
            label: 'GET identity versions',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/versions/',
            coMember: 200,
        },
        {
            label: 'GET identity version',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/versions/' + ids.etag,
            coMember: 404,
        },
        {
            label: 'GET invitation versions',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/invitations/'
                + ownSeat(id) + '/versions/',
            coMember: 403,
        },
        {
            label: 'GET invitation version',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/invitations/'
                + ownSeat(id) + '/versions/' + ids.etag,
            coMember: 403,
        },
        {
            label: 'GET member PII',
            method: 'GET',
            pathOf: (id) =>
                '/identities/' + id + '/invitations/'
                + ownSeat(id) + '/pii',
            coMember: 403,
            selfOnly: true,
        },
        {
            label: 'PUT member PII',
            method: 'PUT',
            pathOf: (id) =>
                '/identities/' + id + '/invitations/'
                + ownSeat(id) + '/pii',
            bodyOf: (id) => ({
                name: 'Renamed',
                email: ownEmail(id),
                phone: '',
                bio: '',
            }),
            coMember: 403,
            selfOnly: true,
        },
        {
            label: 'DELETE member PII',
            method: 'DELETE',
            pathOf: (id) =>
                '/identities/' + id + '/invitations/'
                + ownSeat(id) + '/pii',
            coMember: 403,
            selfOnly: true,
        },
        {
            label: 'DELETE pii',
            method: 'DELETE',
            pathOf: (id) => '/identities/' + id + '/pii',
            coMember: 204,
        },
    ];
}

async function hopResponse(
    db: MemoryDbAdapter,
    hop: Hop,
    id: string,
    token: string,
): Promise<Response> {
    const request = apiRequest({
        method: hop.method,
        path: hop.pathOf(id),
        token,
        body: hop.bodyOf?.(id),
    });
    return handleRequest(
        db,
        hop.latched === true
            ? await invitationLatched(db, request)
            : request,
    );
}

async function hopAnswer(
    db: MemoryDbAdapter,
    hop: Hop,
    id: string,
    token: string,
): Promise<Answer> {
    return answerOf(await hopResponse(db, hop, id, token));
}

Deno.test('an admin names only co-members on identity'
    + ' routes', async () => {
    const fx = await world();
    const token = await adminToken(fx.organizationB);
    for (const hop of identityHops(fx, hopIds())) {
        const foreignPath = hop.pathOf(fx.memberA);
        const before = await pairCount(fx.db);
        const foreign = await hopAnswer(
            fx.db, hop, fx.memberA, token,
        );
        assertEquals(
            foreign,
            {
                status: 403,
                body: {
                    error: hop.selfOnly === true
                        ? selfOnly(hop.method, foreignPath)
                        : outside(hop.method, foreignPath),
                },
            },
            hop.label + ' foreign',
        );
        assertStrictEquals(
            await pairCount(fx.db), before,
            hop.label + ' stored',
        );
        const home = await hopAnswer(
            fx.db, hop, fx.memberB, token,
        );
        assertStrictEquals(
            home.status, hop.coMember,
            hop.label + ' co-member',
        );
        if (hop.coMemberError !== undefined) {
            assertEquals(
                home.body, { error: hop.coMemberError },
                hop.label,
            );
        }
        if (hop.selfOnly === true) {
            assertEquals(
                home.body,
                { error: selfOnly(hop.method, hop.pathOf(fx.memberB)) },
                hop.label,
            );
        }
    }
});

// Each write `routes` offers under identities/:id, as
// `<METHOD> <pattern>`, the shape of MEMBER_DETAIL_WRITES.
function identityWrites(): readonly string[] {
    const verbs = [
        ['put', 'PUT'],
        ['patch', 'PATCH'],
        ['delete', 'DELETE'],
        ['post', 'POST'],
    ] as const;
    return routes
        .filter((row) =>
            row.segments[0] === 'identities'
            && row.segments[1] === ':id')
        .flatMap((row) => verbs
            .filter(([handler]) => row[handler] !== undefined)
            .map(([, method]) =>
                method + ' ' + routePatternOf(row)));
}

function writeOf(hop: Hop, id: string): string | undefined {
    const match = matchRoute(
        routes, pathSegmentsOf(hop.pathOf(id)),
    );
    return match === null
        ? undefined
        : hop.method + ' ' + routePatternOf(match.route);
}

// The hop that makes each write, in the table's order. A
// write the table lacks fails by name.
function writeHops(
    hops: readonly Hop[],
    id: string,
): readonly { readonly write: string; readonly hop: Hop }[] {
    const writes = identityWrites();
    assert(writes.length > 0, 'routes offer no identity write');
    for (const write of writes) {
        assertExists(
            hops.find((hop) => writeOf(hop, id) === write),
            'the hop table makes no ' + write,
        );
    }
    return hops.flatMap((hop) => {
        const write = writeOf(hop, id);
        return write !== undefined && writes.includes(write)
            ? [{ write, hop }]
            : [];
    });
}

// A live session of memberA's, which her organization admin
// writes while she is seated in A alone.
async function seedLiveJti(fx: World, jti: string): Promise<void> {
    const seeded = await answer(
        fx.db, 'PUT',
        '/identities/' + fx.memberA + '/tokens/' + jti,
        await adminAToken(fx),
        { action: 'issued', chain_id: generateIdentifier(), at: AT },
    );
    assertStrictEquals(seeded.status, 201, 'seed ' + jti);
}

type Standing =
    | 'never'
    | 'accepted'
    | 'pending'
    | 'declined'
    | 'revoked'
    | 'removed';

// B's organization admin moves memberA's invitation to B.
async function moveInB(
    fx: World,
    path: string,
    token: string,
    state: string,
): Promise<void> {
    const moved = await handleRequest(
        fx.db, await invitationLatched(
            fx.db, apiRequest({
                method: 'PUT', path, token,
                body: { state, at: AT },
            }),
        ),
    );
    assertStrictEquals(moved.status, 200, state);
    await moved.body?.cancel();
}

async function inviteToB(fx: World): Promise<void> {
    const mailed = mailHandler(alwaysSent);
    const invited = await mailed.handle(fx.db, apiRequest({
        method: 'POST',
        path: '/organizations/' + fx.organizationB
            + '/invitations/',
        token: await adminToken(fx.organizationB),
        body: {
            email: fx.memberAEmail,
            at: AT,
            expiresAt: '2099-12-31T00:00:00.000000Z',
        },
    }));
    assertStrictEquals(invited.status, 201, 'invite');
    await invited.body?.cancel();
    await mailed.mail.supervisor.settled();
}

// memberA, seated in A with two live sessions, and the
// standing in B that `standing` names.
async function memberAWorld(
    standing: Standing,
): Promise<{ readonly fx: World; readonly ids: HopIds }> {
    const fx = await world();
    const ids = hopIds();
    await seedLiveJti(fx, ids.rotate);
    await seedLiveJti(fx, ids.revoke);
    const name = membershipNameOf(fx.organizationB, fx.memberA);
    const adminPath = '/organizations/' + fx.organizationB
        + '/invitations/' + name;
    const admin = await adminToken(fx.organizationB);
    if (standing === 'accepted' || standing === 'removed') {
        await seedSeat(
            fx.db, fx.organizationB, fx.memberA, 'member', AT,
        );
    }
    if (
        standing === 'pending' || standing === 'declined'
        || standing === 'revoked'
    ) {
        await inviteToB(fx);
    }
    if (standing === 'declined') {
        await moveInB(
            fx,
            '/identities/' + fx.memberA + '/invitations/' + name,
            await memberToken(fx.memberA, fx.organizationA),
            'declined',
        );
    }
    if (standing === 'revoked') {
        await moveInB(fx, adminPath, admin, 'revoked');
    }
    if (standing === 'removed') {
        await moveInB(fx, adminPath, admin, 'removed');
    }
    return { fx, ids };
}

type WriteAnswer = Answer & {
    readonly write: string;
    readonly admin: string;
    readonly stored: number;
    readonly changed: boolean;
};

async function writeAs(
    fx: World,
    admin: string,
    token: string,
    write: string,
    hop: Hop,
): Promise<WriteAnswer> {
    const count = await pairCount(fx.db);
    const held = await ledger(fx.db);
    const got = await hopAnswer(fx.db, hop, fx.memberA, token);
    return {
        write, admin, ...got,
        stored: await pairCount(fx.db) - count,
        changed: await ledger(fx.db) !== held,
    };
}

Deno.test('an organization admin writes no other document'
    + ' of a shared member', async () => {
    const { fx, ids } = await memberAWorld('accepted');
    const admins = [
        ['A', await adminAToken(fx)],
        ['B', await adminToken(fx.organizationB)],
    ] as const;
    for (const write of MEMBER_DETAIL_WRITES) {
        assert(
            identityWrites().includes(write),
            write + ' is no route',
        );
    }
    const refused = writeHops(identityHops(fx, ids), fx.memberA)
        .filter(({ write }) => !MEMBER_DETAIL_WRITES.has(write));
    assert(refused.length > 0, 'nothing is refused');
    const answers: WriteAnswer[] = [];
    const expected: WriteAnswer[] = [];
    for (const { write, hop } of refused) {
        for (const [admin, token] of admins) {
            answers.push(
                await writeAs(fx, admin, token, write, hop),
            );
            const path = hop.pathOf(fx.memberA);
            expected.push({
                write, admin,
                status: 403,
                body: {
                    error: hop.selfOnly === true
                        ? selfOnly(hop.method, path)
                        : seatedElsewhere(hop.method, path),
                },
                stored: 0,
                changed: false,
            });
        }
    }
    assertEquals(answers, expected);
});

Deno.test('an organization admin makes each member detail'
    + ' write of a shared member', async () => {
    for (const admin of ['A', 'B']) {
        for (const write of MEMBER_DETAIL_WRITES) {
            const { fx, ids } = await memberAWorld('accepted');
            const token = admin === 'A'
                ? await adminAToken(fx)
                : await adminToken(fx.organizationB);
            const found = writeHops(
                identityHops(fx, ids), fx.memberA,
            ).find((row) => row.write === write);
            assertExists(found, write);
            const made = await writeAs(
                fx, admin, token, write, found.hop,
            );
            assert(
                made.status >= 200 && made.status < 300,
                write + ' by ' + admin + ': '
                    + JSON.stringify(made),
            );
            assert(made.changed, write + ' changed nothing');
        }
    }
});

Deno.test("an organization admin edits a shared member's"
    + ' details', async () => {
    const { fx } = await memberAWorld('accepted');
    const path = '/identities/' + fx.memberA + '/pii';
    const tokenA = await adminAToken(fx);
    const tokenB = await adminToken(fx.organizationB);
    const turns = [
        ['A', tokenA, tokenB],
        ['B', tokenB, tokenA],
    ] as const;
    for (const [admin, writer, reader] of turns) {
        const details = {
            name: 'Named by ' + admin,
            phone: '555-010' + admin,
            bio: 'Written by ' + admin,
        };
        const put = await answer(fx.db, 'PUT', path, writer, {
            ...details, email: fx.memberAEmail,
        });
        assertStrictEquals(put.status, 200, admin);
        const read = await answer(fx.db, 'GET', path, reader);
        assertStrictEquals(read.status, 200, admin);
        const held = read.body as Record<string, unknown>;
        assertEquals(
            {
                name: held['name'],
                phone: held['phone'],
                bio: held['bio'],
                email: held['email'],
            },
            { ...details, email: fx.memberAEmail },
        );
        const before = await pairCount(fx.db);
        const moved = await answer(fx.db, 'PUT', path, writer, {
            ...details, email: 'elsewhere@b.test',
        });
        assertEquals(moved, {
            status: 409,
            body: { error: 'the address cannot be changed here' },
        });
        assertStrictEquals(await pairCount(fx.db), before);
    }
});

Deno.test('she still writes them herself', async () => {
    const { fx } = await memberAWorld('accepted');
    const own = await memberToken(fx.memberA, fx.organizationA);
    const pii = await answer(
        fx.db, 'PUT', '/identities/' + fx.memberA + '/pii', own,
        {
            name: 'Her own name', email: fx.memberAEmail,
            phone: '', bio: '',
        },
    );
    assertStrictEquals(pii.status, 200);
    const signOut = await answer(
        fx.db, 'PUT',
        '/identities/' + fx.memberA + '/token-revocations/'
            + generateIdentifier(),
        own, { at: AT },
    );
    assertStrictEquals(signOut.status, 201);
});

Deno.test('reads do not change', async () => {
    const { fx } = await memberAWorld('accepted');
    for (
        const token of [
            await adminAToken(fx),
            await adminToken(fx.organizationB),
        ]
    ) {
        const pii = await answer(
            fx.db, 'GET', '/identities/' + fx.memberA + '/pii',
            token,
        );
        assertStrictEquals(pii.status, 200);
        assertStrictEquals(
            (pii.body as { email: string }).email,
            fx.memberAEmail,
        );
        const tokens = await handleRequest(fx.db, apiRequest({
            method: 'GET',
            path: '/identities/' + fx.memberA + '/tokens/',
            token,
        }));
        assertStrictEquals(tokens.status, 200);
        assertStrictEquals(
            (await partBodiesOf(tokens)).length, 2,
        );
    }
});

// None of the operator's three open choices (signing a
// member out everywhere, revoking their password, erasing
// their PII) opens these: each hands one organization a way
// to sign in as a person, or to end their session, in
// another.
Deno.test('a shared member\'s tokens and providers stay'
    + ' closed', () => {
    for (
        const write of [
            'PUT identities/:id/tokens/:jti',
            'POST identities/:id/tokens/:jti/rotation',
            'PUT identities/:id/providers/:eid',
        ]
    ) {
        assert(identityWrites().includes(write), write);
        assert(!MEMBER_DETAIL_WRITES.has(write), write);
    }
});

Deno.test('a member learns nothing of where else a co-member'
    + ' is seated', async () => {
    const { fx, ids } = await memberAWorld('accepted');
    const alone = generateIdentifier();
    await seedPersonIdentity(fx.db, alone, {
        name: 'Seated Once', email: 'seated-once@b.test',
        phone: '', bio: '',
    });
    await seedSeat(fx.db, fx.organizationB, alone, 'member', AT);
    const member = await memberToken(
        fx.memberB, fx.organizationB,
    );
    const hops = identityHops(fx, ids);
    // The identity and organization ids, each named by one
    // stand-in as long as an id, so two paths compare.
    const identity = 'I'.repeat(fx.memberA.length);
    const organization = 'O'.repeat(fx.organizationA.length);
    const named = new Map([
        [fx.memberA, identity],
        [alone, identity],
        [fx.organizationA, organization],
        [fx.organizationB, organization],
    ]);
    const refused = writeHops(hops, fx.memberA)
        .filter(({ write }) => !MEMBER_DETAIL_WRITES.has(write));
    assert(refused.length > 0, 'nothing is refused');
    for (const { write, hop } of refused) {
        const held = await ledger(fx.db);
        const shared = await wholeAnswerOf(
            await hopResponse(fx.db, hop, fx.memberA, member),
            named,
        );
        const once = await wholeAnswerOf(
            await hopResponse(fx.db, hop, alone, member),
            named,
        );
        assertEquals(shared, once, write);
        assert(
            shared.status >= 400,
            write + ' landed: ' + JSON.stringify(shared),
        );
        assertStrictEquals(
            await ledger(fx.db), held, write + ' stored',
        );
    }
});

Deno.test('a pending invitation is no seat', async () => {
    // What A's organization admin is answered for each write
    // of memberA's, in a world where B never invited her.
    async function writesOfAdminA(
        standing: Standing,
    ): Promise<readonly WriteAnswer[]> {
        const { fx, ids } = await memberAWorld(standing);
        const token = await adminAToken(fx);
        const answers: WriteAnswer[] = [];
        for (
            const { write, hop } of writeHops(
                identityHops(fx, ids), fx.memberA,
            )
        ) {
            const made = await writeAs(fx, 'A', token, write, hop);
            assertNotEquals(
                made.body,
                {
                    error: seatedElsewhere(
                        hop.method, hop.pathOf(fx.memberA),
                    ),
                },
                standing + ' ' + write,
            );
            answers.push(made);
        }
        return answers;
    }
    const statuses = (answers: readonly WriteAnswer[]) =>
        answers.map(({ write, status, stored, changed }) =>
            ({ write, status, stored, changed }));
    const alone = statuses(await writesOfAdminA('never'));
    for (
        const standing of [
            'pending', 'declined', 'revoked', 'removed',
        ] as const
    ) {
        assertEquals(
            statuses(await writesOfAdminA(standing)), alone,
            standing,
        );
    }
});

Deno.test("a service seated once is still its organization"
    + " admin's", async () => {
    const fx = await world();
    const service = generateIdentifier();
    await seedServiceIdentity(fx.db, service);
    await seedSeat(
        fx.db, fx.organizationA, service, 'member', AT,
    );
    const path = '/identities/' + service + '/registration';
    const token = await adminAToken(fx);
    const put = await answer(
        fx.db, 'PUT', path, token, REGISTRATION,
    );
    assertStrictEquals(put.status, 201);
    const before = await pairCount(fx.db);
    const removed = await answer(fx.db, 'DELETE', path, token);
    assertStrictEquals(removed.status, 204);
    assert(await pairCount(fx.db) > before, 'stored nothing');
});

Deno.test('the identity nest is self-only', async () => {
    const fx = await world();
    const admin = await adminToken(fx.organizationB);
    const member = await memberToken(
        fx.memberB, fx.organizationB,
    );
    const invitations = '/identities/' + fx.memberB
        + '/invitations/';
    const organizations = '/identities/' + fx.memberB
        + '/organizations/';
    const adminInvitations = await call(
        fx.db, 'GET', invitations, admin,
    );
    assertStrictEquals(adminInvitations.status, 403);
    const ownInvitations = await call(
        fx.db, 'GET', invitations, member,
    );
    assertStrictEquals(ownInvitations.status, 200);
    const adminOrganizations = await call(
        fx.db, 'GET', organizations, admin,
    );
    assertStrictEquals(adminOrganizations.status, 403);
    const ownOrganizations = await call(
        fx.db, 'GET', organizations, member,
    );
    assertStrictEquals(ownOrganizations.status, 200);
});

Deno.test('GET identities/ lists only the claim'
    + ' organization', async () => {
    const fx = await world();
    const response = await handleRequest(fx.db, apiRequest({
        method: 'GET',
        path: '/identities/',
        token: await adminToken(fx.organizationB),
    }));
    assertStrictEquals(response.status, 200);
    const ids = (await partBodiesOf<{ id: string }>(
        response,
    )).map((row) => row.id).sort();
    assertEquals(ids, [fx.adminB, fx.memberB].sort());
});

Deno.test('an absent identity is forbidden, not missing',
async () => {
    const fx = await world();
    const absent = generateIdentifier();
    const path = '/identities/' + absent;
    const got = await call(
        fx.db, 'GET', path, await adminToken(fx.organizationB),
    );
    assertStrictEquals(got.status, 403);
    assertStrictEquals(got.error, outside('GET', path));
});

Deno.test('a member reads its own pii', async () => {
    const fx = await world();
    const response = await handleRequest(fx.db, apiRequest({
        method: 'GET',
        path: '/identities/' + fx.memberB + '/pii',
        token: await memberToken(fx.memberB, fx.organizationB),
    }));
    assertStrictEquals(response.status, 200);
    const body = await response.json() as { email: string };
    assertStrictEquals(body.email, fx.memberBEmail);
});

Deno.test('POST identities/ is 405', async () => {
    const fx = await world();
    const id = generateIdentifier();
    const response = await handleRequest(fx.db, apiRequest({
        method: 'POST',
        path: '/identities/',
        token: await adminToken(fx.organizationB),
        body: { id, kind: 'person' },
    }));
    assertStrictEquals(response.status, 405);
    await response.body?.cancel();
});
