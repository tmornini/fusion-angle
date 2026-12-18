import type { DbAdapter } from '../api/db.ts';
import {
    nowUtc, SYSTEM_MEMBER_ID, type Id,
    type OrganizationEntity,
} from '../shared/types.ts';
import { WRITE_RESPONSE_SPECS } from '../api/routes.ts';
import { putInvitationOnOrganizationNest } from
    '../api/invitations-domain.ts';
import {
    formSeedMessagePair,
    MEMBERSHIP_ITEM_ROUTE,
    membershipSeedBody,
} from '../api/mock-data/seed-message-pairs.ts';
import { membershipNameOf } from
    '../shared/membership-name.ts';
import {
    runWrite,
    attemptFor,
    formWriteMessagePair,
} from '../api/message-pair.ts';
import { EVENT_FOR_NOBODY } from '../shared/notifications.ts';
import { deriveOrganizations } from '../api/derive-organizations.ts';
import { deriveIdentityKind } from
    '../api/derive-identity-spine.ts';
import { generateIdentifier } from
    '../shared/identifier.ts';
import { seedIdentityDocument } from './identity-fixtures.ts';

// Below-facade pair formation for the membership write below:
// every row rides the SAME exported api/routes.ts op a live PUT
// would, with a pair formed from the SAME WRITE_RESPONSE_SPECS
// entry. Role grants retired — membership `type` is the
// privilege; tokens bake claim roles at mint.
const ROOT_ADMIN_ORGANIZATION: Id = 'AjdvjuECVZEgZoFajaIEkg';

// A complete organization row (minus id) for tests needing a
// tenant root. `name` varies; the rest are fixed demo values.
// Relocated from tests/test-fixtures.ts (Phase 13 Task 3's
// fixture prerequisite) so seedRootAdmin below can call
// seedOrganizationDocument without a test-fixtures.ts <->
// root-admin-fixture.ts import cycle (test-fixtures.ts already
// imports seedRootAdmin from here); test-fixtures.ts re-exports
// both names so its existing importers see no path change.
export function organizationRow(
    name: string,
): Omit<OrganizationEntity, 'id'> {
    return {
        name,
        domain: 'x.com',
        next_billing: '2026-01-01T00:00:00.000000Z',
        seats: 10,
        projects_limit: 10,
        ideas_limit: 10,
    };
}

// Below-facade pair formation for an organization document (the
// identity-fixtures.ts precedent, applied to organizations):
// every reader of deriveOrganization(s) — and
// deriveMembershipsForIdentity (which enumerates via
// deriveOrganizations before probing each org's own membership
// prefix) — sees ONLY the message ledger, so a raw
// db.organizations.put, or a membership pair whose
// organization was never itself given a document, leaves the
// identity's membership derivation-invisible. Phase Final Task
// 2: organizations ROW half stripped — pure message-plane
// write, mirroring the live PUT organizations/:id route body.
// GLOBAL plane (organizationNested: false) — `organization`
// stays undefined throughout. IDEMPOTENT on the MESSAGE PLANE
// (deriveOrganizations): seedRootAdmin/seedOrganizationMember
// still avoid a duplicate pair when both run against the same
// db.
export async function seedOrganizationDocument(
    db: DbAdapter,
    id: Id,
    name: string,
): Promise<void> {
    const live = await deriveOrganizations(db);
    if (live.some((organization) => organization.id === id)) {
        return;
    }
    await putOrganizationDocument(
        db, id, name, SYSTEM_MEMBER_ID, nowUtc(),
    );
}

// One PUT of an organization's document, asked for by
// `requester` and stamped `at`, as the live route would land
// it. Its first row says who made the organization and
// when: the system identity for the seed's, a person for a
// sign-up's.
export async function putOrganizationDocument(
    db: DbAdapter,
    id: Id,
    name: string,
    requester: Id,
    at: string,
): Promise<void> {
    const body = organizationRow(name);
    const spec = WRITE_RESPONSE_SPECS['organizations/:id'];
    if (spec === undefined || !('conditional' in spec)) {
        throw new Error(
            'no per-write response spec for organizations/:id',
        );
    }
    const messagePair = await formWriteMessagePair({
        method: 'PUT',
        pathname: `/organizations/${id}`,
        routePattern: 'organizations/:id',
        routeSegments: ['organizations', ':id'],
        pathSegments: ['organizations', id],
        headerFields: [],
        body,
        requesterIdentityId: requester,
        requestAt: at,
        organization: undefined,
        event: EVENT_FOR_NOBODY,
        responseBody: spec.successBody?.(
            [id], body, requester, undefined,
        ),
        operationId: generateIdentifier(),
        requestId: generateIdentifier(),
    });
    // Phase Final Task 2: organizations ROW half stripped.
    const answer = await runWrite(
        db, attemptFor([messagePair]), [messagePair], at,
    );
    if (answer.outcome !== 'land') {
        throw new Error(
            'an organization document did not land: '
                + answer.outcome,
        );
    }
}

// The product seats no identity without its document
// (memberGeneses and postBootstrapIn write both), and a
// membership read refuses a seat whose identity has none.
// A seat seeded bare is a person's; one whose identity
// already has a document keeps that document's kind. Nor
// does the ledger seat anyone in an organization without
// its document, so one lands first when it is absent.
export async function seedSeat(
    db: DbAdapter,
    organization: Id,
    identityId: Id,
    type: 'admin' | 'member',
    at: string = '2020-01-01T00:00:00.000000Z',
): Promise<void> {
    if (await deriveIdentityKind(db, identityId) === undefined) {
        await seedIdentityDocument(db, identityId, 'person');
    }
    await seedOrganizationDocument(
        db, organization, 'Organization ' + organization,
    );
    const requestAt = nowUtc();
    const name = membershipNameOf(organization, identityId);
    const body = membershipSeedBody(
        organization, identityId, type, at,
    );
    const operationId = generateIdentifier();
    const messagePair = await formSeedMessagePair(
        {
            key: operationId,
            routePattern: MEMBERSHIP_ITEM_ROUTE,
            idParams: [organization, name],
            organization,
            requesterIdentityId: SYSTEM_MEMBER_ID,
            body,
            operation: operationId,
        },
        requestAt,
        operationId,
    );
    await putInvitationOnOrganizationNest(
        db,
        [organization, name],
        body,
        SYSTEM_MEMBER_ID,
        messagePair,
        organization,
        ['admin'],
        requestAt,
        operationId,
    );
}

// Seed the demo `current` identity as a root admin directly
// below the gate: an accepted membership in organization
// 'AjdvjuECVZEgZoFajaIEkg', which lands the seat sibling.
// Tokens bake claim roles from that type at mint
// (tests/token-fixtures.ts).
export async function seedRootAdmin(
    db: DbAdapter,
): Promise<void> {
    await seedOrganizationDocument(
        db, ROOT_ADMIN_ORGANIZATION, 'Root Admin Org',
    );
    await seedSeat(
        db, ROOT_ADMIN_ORGANIZATION, 'XXZruirZyAOoRpNxaDnpSA', 'admin',
    );
}

// Seed an identity as a plain content-tier member of org
// 'AjdvjuECVZEgZoFajaIEkg':
// seat with type:"member". The member-tier counterpart of
// seedRootAdmin above.
export async function seedOrganizationMember(
    db: DbAdapter,
    identityId: string,
): Promise<void> {
    await seedOrganizationDocument(
        db, ROOT_ADMIN_ORGANIZATION, 'Root Admin Org',
    );
    await seedSeat(
        db, ROOT_ADMIN_ORGANIZATION, identityId, 'member',
    );
}
