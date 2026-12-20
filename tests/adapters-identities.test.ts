import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import { memoryDbAdapter } from '../api/db-memory.ts';
import { inPageContext, recordedContext } from './in-page-facade.ts';
import { devToken, organizationToken } from './token-fixtures.ts';
import { sharedMockDb } from './mock-seed.ts';
import { getIdentity } from '../client/identities.ts';
import { seedPersonIdentity } from './identity-fixtures.ts';
import { seedAdminSchema } from './test-fixtures.ts';
import { RequestError } from '../shared/http-errors.ts';
import type {
    IdentityPiiEntity,
    MemberPiiBody,
} from '../shared/types.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import { STARK_ORGANIZATION } from
    '../api/mock-data/seed-constants.ts';

const ORPHAN = 'pnXmXrxOWayANgDLdCjuBw';
// The seed's Tony Stark, the organization admin who reads,
// and Jessica Park, a co-member he opens.
const TONY_STARK = 'XXZruirZyAOoRpNxaDnpSA';
const JESSICA_PARK = 'zyGBRshxOnKHUfcyFRqowg';
const IDENTITY_PII = /^\/api\/identities\/[^/]+\/pii$/;

function outside(method: string, path: string): string {
    return 'forbidden: ' + method + ' ' + path
        + ' names an identity outside this'
        + ' organization';
}

async function setup() {
    const db = memoryDbAdapter();
    await seedAdminSchema(db);
    return { db, ctx: inPageContext(db, await devToken()) };
}

async function assertOutside(
    fn: () => Promise<unknown>,
    method: string,
    path: string,
): Promise<void> {
    const err = await assertRejects(fn, RequestError);
    assertStrictEquals(err.status, 403);
    assertStrictEquals(
        err.message, outside(method, path) + ' ()',
    );
}

Deno.test('getIdentity refuses a membership-less person',
async () => {
    const { db, ctx } = await setup();
    await seedPersonIdentity(db, ORPHAN, {
        name: 'P', email: 'p@x.io',
        phone: 'AjdvjuECVZEgZoFajaIEkg', bio: 'b',
    });
    const before = (await db.messagePairs.getAll()).length;
    await assertOutside(
        () => getIdentity(ctx, ORPHAN),
        'GET', '/identities/' + ORPHAN,
    );
    assertStrictEquals(
        (await db.messagePairs.getAll()).length, before,
    );
});

Deno.test('getIdentity reads the caller\'s own identity PII alone',
async () => {
    const db = await sharedMockDb();
    const token = await organizationToken();
    const reader = inPageContext(db, token);
    const seatPii = (await reader.GET<MemberPiiBody>(
        'organizations/' + STARK_ORGANIZATION + '/invitations/'
            + membershipNameOf(STARK_ORGANIZATION, JESSICA_PARK)
            + '/pii',
    )).body().toValue();
    const { id: _id, ...ownPii } = (await reader.GET<
        IdentityPiiEntity
    >('identities/' + TONY_STARK + '/pii')).body().toValue();
    const { ctx, sent } = recordedContext(db, token);
    const hers = await getIdentity(ctx, JESSICA_PARK);
    assertStrictEquals(hers.identity.idForLink(), JESSICA_PARK);
    assertEquals(hers.own, { mine: false });
    assertEquals(hers.memberPii, { present: true, ...seatPii });
    assertEquals(
        sent.filter((request) => IDENTITY_PII.test(request.path)),
        [],
    );
    assertEquals(sent.map((request) => request.path), [
        '/api/identities/' + JESSICA_PARK,
        '/api/organizations/' + STARK_ORGANIZATION
            + '/invitations/'
            + membershipNameOf(STARK_ORGANIZATION, JESSICA_PARK)
            + '/pii',
    ]);
    const his = await getIdentity(ctx, TONY_STARK);
    assert(his.own.mine && !his.own.pii.deleted);
    const { name, email, phone, bio } = his.own.pii;
    assertEquals({ name, email, phone, bio }, ownPii);
});
