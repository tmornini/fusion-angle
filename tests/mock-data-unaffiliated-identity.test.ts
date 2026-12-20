import {
    assert,
    assertEquals,
    assertStrictEquals,
    assertStringIncludes,
} from '@std/assert';
import { handleRequest } from '../api/api.ts';
import type { MemoryDbAdapter } from '../api/db-memory.ts';
import {
    membershipsOfIdentity,
} from '../api/memberships.ts';
import {
    deriveCredentialsFor,
    deriveIdentityPiiRows,
} from '../api/derive-identity-spine.ts';
import {
    deriveInvitations,
} from '../api/derive-invitations.ts';
import { bodyOf } from '../api/derive-documents.ts';
import {
    getIdentityInvitations,
    getInvitationOnIdentityNest,
} from '../api/invitations-domain.ts';
import {
    buildUnaffiliatedIdentity,
} from '../api/mock-data/members.ts';
import {
    MOCK_SEED_INVITATION_LIFETIME_DAYS,
    ORGANIZATION_TWO,
    STARK_ORGANIZATION,
} from '../api/mock-data/seed-constants.ts';
import { ORGANIZATIONS_PATH } from '../api/organization-hold.ts';
import { now as seedDay } from '../api/mock-data/seed-kit.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    MS_PER_DAY,
    nowUtc,
    resetClock,
    setClockForTest,
} from '../shared/types.ts';
import { apiRequest, invitationLatched } from './http-fixtures.ts';
import { seededMockDb, sharedMockDb } from './mock-seed.ts';
import { acceptBodyOf } from './membership-fixtures.ts';
import {
    organizationToken,
    reachableToken,
} from './token-fixtures.ts';
import { seedAddress } from
    '../api/mock-data/seed-address.ts';

// The zero-membership identity: TEST-PLAN B25–B29's
// fixture. These pin the WORLD the seed creates — the
// projection/gate logic is pinned elsewhere
// (boot-organization-gate, presenter-invitation-list,
// api-invitations-fence).

Deno.test('the seed yields a login-capable identity whose'
+ ' derived membership ledger is empty', async () => {
    const db = await sharedMockDb();
    const unaffiliated = buildUnaffiliatedIdentity();
    assertEquals(
        await membershipsOfIdentity(
            db, unaffiliated.id,
        ),
        [],
    );
    const credentials = await deriveCredentialsFor(
        db, unaffiliated.id,
    );
    assertStrictEquals(credentials.length, 1);
    assertStrictEquals(credentials[0]!.kind, 'password');
    const pii = (await deriveIdentityPiiRows(db)).find(
        (row) => row.id === unaffiliated.id,
    );
    assert(pii, 'unaffiliated identity has a PII row');
    assertStrictEquals(pii.email, seedAddress('riley.okafor'));
});

Deno.test('the unaffiliated identity holds no profile: its'
+ ' one seat is pending', async () => {
    const db = await sharedMockDb();
    const unaffiliated = buildUnaffiliatedIdentity();
    const profiles = (await db.messagePairs.getAll()).filter(
        (row) => row.name === 'profile',
    );
    assert(profiles.length > 0, 'the seed lands no profile');
    assertEquals(
        profiles.filter((row) => row.path.includes(unaffiliated.id)),
        [],
    );
});

Deno.test('the unaffiliated identity holds exactly one'
+ ' pending Stark invitation', async () => {
    const db = await sharedMockDb();
    const unaffiliated = buildUnaffiliatedIdentity();
    const mine = (await deriveInvitations(db)).filter(
        (row) => row.identity_id === unaffiliated.id,
    );
    assertStrictEquals(mine.length, 1);
    const invitation = mine[0]!;
    assertStrictEquals(
        invitation.organization_id, STARK_ORGANIZATION,
    );
    assertStrictEquals(invitation.state, 'pending');
    // The invitee's own read of the invitation's head agrees.
    const read = await getInvitationOnIdentityNest(
        db, [unaffiliated.id, invitation.id], unaffiliated.id,
        undefined, [],
    );
    assert(read.kind === 'document');
    assertStrictEquals(bodyOf(read.head.response)['state'], 'pending');
});

Deno.test('the membership wire carries neither name', async () => {
    const db = await sharedMockDb();
    const unaffiliated = buildUnaffiliatedIdentity();
    const views = await getIdentityInvitations(
        db, [unaffiliated.id], unaffiliated.id,
        undefined, [],
    );
    assert(views.kind === 'collection');
    assertStrictEquals(views.heads.length, 1);
    const view = bodyOf(views.heads[0]!.response);
    assertStrictEquals(view['organization_name'], undefined);
    assertStrictEquals(view['invited_by_name'], undefined);
    assertStrictEquals(view['state'], 'pending');
});

// The seeded invitation follows the seed's day, as the
// rest of the seed does, and never a calendar date. It
// once expired at 2027-01-01: every seed made on a day
// less than a year before that held an invitation its
// invitee could not accept from that instant on, and
// every seed made after it held one already expired. The
// clock below sits most of a year past the seed's day,
// so past that date for any seed made from 2026 on.
const INVITEE = buildUnaffiliatedIdentity().id;
const INVITATION_PATH = '/identities/' + INVITEE + '/invitations/'
    + membershipNameOf(STARK_ORGANIZATION, INVITEE);
const LIFETIME_MS = MOCK_SEED_INVITATION_LIFETIME_DAYS * MS_PER_DAY;

// The invitee's accept of the seeded invitation, with the
// product clock at AT_MS. The clock steps on every read:
// a frozen one would spin nowUtc's same-millisecond
// sequence forever.
async function acceptedAt(
    db: MemoryDbAdapter,
    atMs: number,
): Promise<number> {
    let nextMs = atMs;
    setClockForTest(() => nextMs++);
    try {
        const response = await handleRequest(
            db,
            await invitationLatched(db, apiRequest({
                method: 'PUT',
                path: INVITATION_PATH,
                token: await organizationToken(
                    INVITEE, STARK_ORGANIZATION,
                ),
                body: acceptBodyOf(nowUtc()),
            })),
        );
        await response.body?.cancel();
        return response.status;
    } finally {
        resetClock();
    }
}

Deno.test('the seeded invitation is open until the lifetime'
+ ' the seed names has passed since the seed\'s day',
async () => {
    const day = seedDay.getTime();
    assertStrictEquals(
        await acceptedAt(
            await seededMockDb(), day + LIFETIME_MS - MS_PER_DAY,
        ),
        200,
    );
    assertStrictEquals(
        await acceptedAt(await seededMockDb(), day + LIFETIME_MS),
        409,
    );
});

function nameRead(
    db: MemoryDbAdapter,
    token: string,
    name: string,
    noun: 'organization' | 'inviter',
): Promise<Response> {
    return handleRequest(db, apiRequest({
        method: 'GET',
        path: '/identities/' + INVITEE + '/invitations/' + name + '/'
            + noun,
        token,
    }));
}

Deno.test('the seeded invitee reads Stark and Tony Stark',
async () => {
    const db = await sharedMockDb();
    const token = await reachableToken(INVITEE, []);
    const name = membershipNameOf(STARK_ORGANIZATION, INVITEE);
    const stark = await db.messagePairs.getHeadPair(
        ORGANIZATIONS_PATH, STARK_ORGANIZATION,
    );
    assert(stark);
    const organization = await nameRead(db, token, name, 'organization');
    assertStrictEquals(organization.status, 200);
    assertStrictEquals(
        organization.headers.get('etag'), '"' + stark.id + '"',
    );
    assertEquals(
        await organization.json(),
        { id: STARK_ORGANIZATION, name: 'Stark Industries' },
    );
    const inviter = await nameRead(db, token, name, 'inviter');
    assertStrictEquals(inviter.status, 200);
    assertEquals(
        await inviter.json(),
        { id: 'XXZruirZyAOoRpNxaDnpSA', name: 'Tony Stark' },
    );
});

Deno.test('an identity with no invitation from an organization'
+ ' reads neither name', async () => {
    const db = await sharedMockDb();
    const token = await reachableToken(INVITEE, []);
    const name = membershipNameOf(ORGANIZATION_TWO, INVITEE);
    for (const noun of ['organization', 'inviter'] as const) {
        const res = await nameRead(db, token, name, noun);
        assertStrictEquals(res.status, 404, noun);
        assertStringIncludes(
            await res.text(), 'Not found: invitations/' + name,
        );
    }
});
