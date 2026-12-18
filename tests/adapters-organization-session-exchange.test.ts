import {
    assert,
    assertEquals,
    assertRejects,
    assertStrictEquals,
} from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { inPageContext } from './in-page-facade.ts';
import { devToken, reachableToken } from './token-fixtures.ts';
import { principalFromToken } from '../api/access-token.ts';
import {
    postActiveOrganizationExchange,
    postOrganizationSessionExchange,
    shouldShowOrganizationSwitcher,
} from '../client/organization-session.ts';
import {
    putIdentityDefaultOrganization,
} from '../client/identity-default-organization.ts';
import { compareIdentifiers } from '../shared/identifier.ts';
import { seedOrganizationDocument } from './test-fixtures.ts';
import { seedSeat } from './root-admin-fixture.ts';
import { seedFixtureCredential } from './identity-fixtures.ts';
import { RequestError } from '../shared/http-errors.ts';

const AT = '2026-06-04T00:00:00.000000Z';
// A membership body requires a 22-character
// organization id. The exchange fence reads it.
const SEATED = 'AjdvjuECVZEgZoFajaIEkg';
const OTHER = 'BBjWJsjYIDkTRKIIPrzWRw';

// Below-facade pair formation (the member-fixtures.ts idiom):
// postOrganizationSessionExchange's membership-fence check derives
// from the message plane once memberships flips, so a raw row here
// would go derivation-invisible. Every id/field value stays
// IDENTICAL to the raw put this replaces — only the write
// mechanism changes.
async function seedMembershipPair(
    db: MemoryDbAdapter,
    _id: string,
    organization: string,
    identityId: string,
): Promise<void> {
    // A real organizations/:id document (Phase 13 Task 3's
    // fixture prerequisite; seedOrganizationDocument is idempotent
    // — a no-op on a repeat organization id) — a membership pair
    // with no document for its own org stays derivation-invisible
    // to deriveMembershipsForIdentity's own enumerate-then-probe
    // (via deriveOrganizations).
    await seedOrganizationDocument(db, organization, organization);
    const body = {
        organization_id: organization,
        identity_id: identityId,
        type: 'member',
        at: AT,
    };
    await seedSeat(
        db,
        String(body['organization_id'] ?? body.organization_id),
        String(body['identity_id'] ?? body.identity_id),
        (body['type'] ?? body.type) as 'admin' | 'member',
        String(body['at'] ?? body.at),
    );

}

async function memberOf(organizations: string[]) {
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    // The exchange door honors the token for the credential
    // it names.
    await seedFixtureCredential(db, 'XXZruirZyAOoRpNxaDnpSA');
    for (const [i, organization] of organizations.entries()) {
        await seedMembershipPair(
            db, 'm-' + i, organization, 'XXZruirZyAOoRpNxaDnpSA',
        );
    }
    return db;
}

Deno.test('exchanges a member token for an org-scoped token',
async () => {
    const db = await memberOf([SEATED]);
    const token = await devToken('XXZruirZyAOoRpNxaDnpSA');
    const ctx = inPageContext(db, token);
    const scoped = await postOrganizationSessionExchange(
        ctx, token, SEATED);
    const principal = principalFromToken(scoped);
    assertStrictEquals(principal.organization, SEATED);
    assertStrictEquals(principal.id, 'XXZruirZyAOoRpNxaDnpSA');
});

Deno.test('a non-member org exchange is rejected', async () => {
    const db = await memberOf([SEATED]);
    const token = await devToken('XXZruirZyAOoRpNxaDnpSA');
    const ctx = inPageContext(db, token);
    const error = await assertRejects(
        () => postOrganizationSessionExchange(
            ctx, token, OTHER,
        ),
        RequestError,
    );
    assertStrictEquals(error.status, 403);
    assertStrictEquals(
        error.message,
        'subject is not a member of the organization ()',
    );
});

Deno.test('shouldShowOrganizationSwitcher only at two or more orgs', () => {
    assertStrictEquals(shouldShowOrganizationSwitcher([]), false);
    assertStrictEquals(
        shouldShowOrganizationSwitcher([{ id: 'A' }]), false);
    assertStrictEquals(
        shouldShowOrganizationSwitcher([{ id: 'A' }, { id: 'B' }]),
        true);
});

// The person seated first at the higher organization id, so
// an order by id would land them in the later seat; GONE is
// no seat of theirs.
const EARLIER_SEAT = '0AAAAAAAAAAAAAAAAAAAAA';
const LATER_SEAT = 'BAAAAAAAAAAAAAAAAAAAAA';
const GONE_SEAT = 'CAAAAAAAAAAAAAAAAAAAAA';
const PERSON = 'XXZruirZyAOoRpNxaDnpSA';

async function seatedTwice(): Promise<MemoryDbAdapter> {
    assert(compareIdentifiers(LATER_SEAT, EARLIER_SEAT) < 0);
    const db = memoryDbAdapter();
    await db.postSchemaCreation();
    await seedFixtureCredential(db, PERSON);
    for (const [organization, at] of [
        [EARLIER_SEAT, '2026-06-04T00:00:00.000000Z'],
        [LATER_SEAT, '2026-06-05T00:00:00.000000Z'],
    ] as const) {
        await seedOrganizationDocument(db, organization, organization);
        await seedSeat(db, organization, PERSON, 'member', at);
    }
    return db;
}

// Scope a signed-in person's flat session as boot does, with
// the browser's saved choice; answer where the token landed.
async function bootLandsIn(
    db: MemoryDbAdapter,
    saved: string | null,
): Promise<string> {
    const flat = await reachableToken(
        PERSON, [EARLIER_SEAT, LATER_SEAT],
    );
    const scoped = await postActiveOrganizationExchange(
        inPageContext(db, flat), flat, saved,
    );
    assert(scoped !== null);
    assertStrictEquals(
        principalFromToken(scoped.token).organization,
        scoped.organization,
    );
    assertEquals(
        scoped.organizations.map((o) => o.body().toValue().id),
        [LATER_SEAT, EARLIER_SEAT],
    );
    return scoped.organization;
}

Deno.test('with no saved choice, a session lands in the earliest'
    + ' seat, though its id is higher', async () => {
    assertStrictEquals(
        await bootLandsIn(await seatedTwice(), null), EARLIER_SEAT,
    );
});

Deno.test('a saved choice that is a seat is where a session lands',
async () => {
    assertStrictEquals(
        await bootLandsIn(await seatedTwice(), LATER_SEAT),
        LATER_SEAT,
    );
});

Deno.test('a saved choice that is no seat lands where the server'
    + ' says', async () => {
    assertStrictEquals(
        await bootLandsIn(await seatedTwice(), GONE_SEAT),
        EARLIER_SEAT,
    );
});

Deno.test('with no saved choice, a session lands in the chosen'
    + ' default', async () => {
    const db = await seatedTwice();
    const flat = await reachableToken(
        PERSON, [EARLIER_SEAT, LATER_SEAT],
    );
    await putIdentityDefaultOrganization(
        inPageContext(db, flat), LATER_SEAT,
    );
    assertStrictEquals(await bootLandsIn(db, null), LATER_SEAT);
});

Deno.test('a person with no seat exchanges nothing', async () => {
    const db = await memberOf([]);
    const flat = await reachableToken(PERSON, []);
    assertStrictEquals(
        await postActiveOrganizationExchange(
            inPageContext(db, flat), flat, null,
        ),
        null,
    );
});
