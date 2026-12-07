import { assertRejects, assertStrictEquals } from '@std/assert';
import {
    memoryDbAdapter,
    type MemoryDbAdapter,
} from '../api/db-memory.ts';
import { inPageContext } from './in-page-facade.ts';
import { devToken } from './token-fixtures.ts';
import { principalFromToken } from '../api/access-token.ts';
import {
    postOrganizationSessionExchange,
    shouldShowOrganizationSwitcher,
    resolveActiveOrganization,
} from '../client/organization-session.ts';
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

Deno.test('resolveActiveOrganization prefers a reachable persisted choice',
() => {
    assertStrictEquals(
        resolveActiveOrganization(['AjdvjuECVZEgZoFajaIEkg'
            , 'BBjWJsjYIDkTRKIIPrzWRw'], 'BBjWJsjYIDkTRKIIPrzWRw', null)
            , 'BBjWJsjYIDkTRKIIPrzWRw');
});

Deno.test('resolveActiveOrganization prefers a reachable identity default',
() => {
    assertStrictEquals(
        resolveActiveOrganization(['AjdvjuECVZEgZoFajaIEkg'
            , 'BBjWJsjYIDkTRKIIPrzWRw'], null, 'BBjWJsjYIDkTRKIIPrzWRw')
            , 'BBjWJsjYIDkTRKIIPrzWRw');
});

Deno.test('resolveActiveOrganization falls back to the first reachable',
() => {
    assertStrictEquals(
        resolveActiveOrganization(['AjdvjuECVZEgZoFajaIEkg'
            , 'BBjWJsjYIDkTRKIIPrzWRw'], null, null)
            , 'AjdvjuECVZEgZoFajaIEkg');
    assertStrictEquals(
        resolveActiveOrganization(['AjdvjuECVZEgZoFajaIEkg'
            , 'BBjWJsjYIDkTRKIIPrzWRw'], 'stale', '9')
            , 'AjdvjuECVZEgZoFajaIEkg');
});

Deno.test('resolveActiveOrganization returns a single membership directly',
() => {
    assertStrictEquals(
        resolveActiveOrganization(
            ['BBjWJsjYIDkTRKIIPrzWRw'], null, null,
        ),
        'BBjWJsjYIDkTRKIIPrzWRw',
    );
    assertStrictEquals(resolveActiveOrganization(['BBjWJsjYIDkTRKIIPrzWRw']
        , 'AjdvjuECVZEgZoFajaIEkg', null), 'BBjWJsjYIDkTRKIIPrzWRw');
});
